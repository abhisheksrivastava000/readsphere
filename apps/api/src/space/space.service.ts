import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationsService } from '../notifications/notifications.service';
import { ArticleStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { detectImageType, detectMediaType } from '../storage/media-types';
import { CreateArticleCommentDto, CreateArticleDto, UpdateArticleDto } from './dto/space.dto';
import { articleRequiresPayment, firewallPreview, hasFirewall } from './article-access';
import { buildFeedSignals, rankFeedArticles } from './space-feed';
import { AUTHOR_SHARE_PERCENT, convertCents, mergeDualCents, normalizeCurrency, pricePair } from '../payments/pricing';

const MEDIA_PATTERN = /<(img|video|audio|iframe)\b|!\[[^\]]*\]\([^)]*\)|data:image\//i;

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

const authorSelect = {
  id: true,
  email: true,
  profile: { select: { name: true } },
} satisfies Prisma.UserSelect;

type AuthorRow = {
  id: string;
  email: string;
  profile: { name: string | null } | null;
  followers?: { id: string }[];
};

function authorName(author: AuthorRow) {
  return author.profile?.name?.trim() || author.email.split('@')[0];
}

const SHORT_CATEGORIES = ['One-liner', 'Two-liner', 'Paragraph', 'Article'];

function deriveTitle(body: string) {
  const line = body.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (!line) return 'Untitled';
  return line.length > 70 ? `${line.slice(0, 67).trimEnd()}…` : line;
}

type WriterPayoutStatus = 'PENDING' | 'SENT' | 'DIRECT' | 'SELLER_KEYS';

function writerPayoutStatus(order?: { payoutMode?: string | null; payoutStatus?: string | null } | null): WriterPayoutStatus {
  if (order?.payoutMode === 'DIRECT') return 'DIRECT';
  if (order?.payoutMode === 'SELLER_KEYS') return 'SELLER_KEYS';
  return order?.payoutStatus === 'SENT' ? 'SENT' : 'PENDING';
}

function saleTitle(kind: string, title: string) {
  if (kind === 'AUDIOBOOK') return `${title} audiobook`;
  if (kind === 'RENT_EBOOK') return `Rental · ${title}`;
  if (kind === 'RENT_AUDIO') return `Audiobook rental · ${title}`;
  return title;
}

function sanitizeTags(tags: string[] | undefined) {
  if (!tags) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/^#/, '').trim();
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    cleaned.push(tag);
    if (cleaned.length >= 20) break;
  }
  return cleaned;
}

@Injectable()
export class SpaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: BookStorageService,
    private readonly config: ConfigService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private notify(input: { userId: string; type: 'COMMENT' | 'FOLLOW' | 'REPORT' | 'REFUND' | 'PAYOUT'; title: string; body: string; link: string }) {
    return this.notifications ? this.notifications.create(input) : this.prisma.notification.create({ data: input });
  }

  async listArticles(viewerId: string, scope?: string) {
    let where: Prisma.ArticleWhereInput;
    if (scope === 'mine') {
      where = { authorId: viewerId };
    } else if (scope === 'liked') {
      where = { status: 'PUBLISHED', likes: { some: { userId: viewerId } } };
    } else if (scope === 'following') {
      where = {
        status: 'PUBLISHED',
        author: { followers: { some: { followerId: viewerId } } },
      };
    } else {
      where = { OR: [{ status: 'PUBLISHED' }, { authorId: viewerId }] };
    }
    const rankedFeed = scope !== 'mine' && scope !== 'liked';
    const articles = await this.prisma.article.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: rankedFeed ? 300 : 100,
      include: this.articleInclude(viewerId),
    });

    let ordered = articles;
    if (rankedFeed && articles.length > 1) {
      const [likedRows, commentRows, followRows] = await Promise.all([
        this.prisma.articleLike.findMany({
          where: { userId: viewerId },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: {
            article: { select: { id: true, category: true, tags: true, authorId: true } },
          },
        }),
        this.prisma.articleComment.findMany({
          where: { userId: viewerId },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: {
            article: { select: { id: true, category: true, tags: true, authorId: true } },
          },
        }),
        this.prisma.authorFollow.findMany({
          where: { followerId: viewerId },
          select: { authorId: true },
        }),
      ]);
      const signals = buildFeedSignals({
        likedArticles: likedRows.map((row) => row.article),
        commentedArticles: commentRows.map((row) => row.article),
        followedAuthorIds: followRows.map((row) => row.authorId),
      });
      const followedOnly = scope === 'following';
      const candidates = (followedOnly
        ? articles.filter((article) => signals.followedAuthorIds.has(article.authorId))
        : articles
      ).map((article) => ({
        article,
        id: article.id,
        authorId: article.authorId,
        category: article.category,
        tags: article.tags,
        createdAt: article.createdAt,
        likeCount: article._count.likes,
        commentCount: article._count.comments,
        mine: article.authorId === viewerId,
      }));
      ordered = rankFeedArticles(candidates, signals).slice(0, 100).map((item) => item.article);
    } else if (scope === 'following') {
      ordered = articles.slice(0, 100);
    }

    const access = await this.viewerAccess(viewerId, ordered.map((article) => article.id));
    return ordered.map((article) => this.toArticleView(article, viewerId, access));
  }

  async getArticle(viewerId: string, id: string) {
    const article = await this.prisma.article.findUnique({
      where: { id },
      include: this.articleInclude(viewerId),
    });
    if (!article || (article.status === 'DRAFT' && article.authorId !== viewerId)) {
      throw new NotFoundException('Article not found');
    }
    const access = await this.viewerAccess(viewerId, [article.id]);
    return this.toArticleView(article, viewerId, access);
  }

  async createArticle(viewerId: string, dto: CreateArticleDto) {
    const status = (dto.status ?? 'PUBLISHED') as ArticleStatus;
    const rawBody = dto.body ?? '';
    const body = rawBody.trim();
    if (status !== 'DRAFT' && !body) {
      throw new BadRequestException('Write something before posting');
    }
    const title = dto.title?.trim() || (status === 'DRAFT' ? '' : deriveTitle(body));
    const category = dto.category?.trim() || 'Article';
    if (!SHORT_CATEGORIES.includes(category) && category.length > 100) {
      throw new BadRequestException('Category is too long');
    }
    const visibility = dto.visibility ?? 'everyone';
    const prices = this.resolveArticlePrices(dto);
    this.assertPaidSettings(status, visibility, body, prices.priceCents, prices.priceInrCents);
    const article = await this.prisma.article.create({
      data: {
        authorId: viewerId,
        title,
        subtitle: dto.subtitle?.trim() ?? '',
        category,
        body: rawBody,
        status,
        visibility,
        priceCents: prices.priceCents,
        priceInrCents: prices.priceInrCents,
        currency: 'USD',
        commentPermission: dto.commentPermission ?? 'everyone',
        commentOrder: dto.commentOrder ?? 'newest',
        tags: sanitizeTags(dto.tags),
        draftToken: dto.draftToken?.trim() || randomUUID(),
        socialTitle: dto.socialTitle?.trim() ?? '',
        socialDescription: dto.socialDescription?.trim() ?? '',
        seoTitle: dto.seoTitle?.trim() ?? '',
        seoDescription: dto.seoDescription?.trim() ?? '',
      },
      include: this.articleInclude(viewerId),
    });
    const access = await this.viewerAccess(viewerId, [article.id]);
    return this.toArticleView(article, viewerId, access);
  }

  async updateArticle(viewerId: string, id: string, dto: UpdateArticleDto) {
    const existing = await this.prisma.article.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Article not found');
    if (existing.authorId !== viewerId) throw new ForbiddenException('You can only edit your own articles');
    const nextStatus = (dto.status ?? existing.status) as ArticleStatus;
    const nextBody = dto.body ?? existing.body;
    if (nextStatus === 'PUBLISHED' && !nextBody.trim()) {
      throw new BadRequestException('Write something before publishing');
    }
    const nextVisibility = dto.visibility ?? existing.visibility;
    const prices = this.resolveArticlePrices(dto, existing);
    this.assertPaidSettings(nextStatus, nextVisibility, nextBody, prices.priceCents, prices.priceInrCents);
    const data: Prisma.ArticleUpdateInput = {};
    if (dto.title !== undefined) {
      data.title = dto.title.trim() || (nextStatus === 'PUBLISHED' ? deriveTitle(nextBody) : '');
    } else if (nextStatus === 'PUBLISHED' && existing.status !== 'PUBLISHED' && !existing.title.trim()) {
      data.title = deriveTitle(nextBody);
    }
    if (dto.subtitle !== undefined) data.subtitle = dto.subtitle.trim();
    if (dto.category !== undefined) data.category = dto.category.trim() || 'Article';
    if (dto.body !== undefined) data.body = dto.body;
    if (dto.status !== undefined) data.status = nextStatus;
    if (dto.visibility !== undefined) data.visibility = dto.visibility;
    if (dto.commentPermission !== undefined) data.commentPermission = dto.commentPermission;
    if (dto.commentOrder !== undefined) data.commentOrder = dto.commentOrder;
    if (dto.tags !== undefined) data.tags = sanitizeTags(dto.tags);
    if (dto.draftToken !== undefined && dto.draftToken.trim()) data.draftToken = dto.draftToken.trim();
    if (dto.socialTitle !== undefined) data.socialTitle = dto.socialTitle.trim();
    if (dto.socialDescription !== undefined) data.socialDescription = dto.socialDescription.trim();
    if (dto.seoTitle !== undefined) data.seoTitle = dto.seoTitle.trim();
    if (dto.seoDescription !== undefined) data.seoDescription = dto.seoDescription.trim();
    if (dto.priceCents !== undefined || dto.priceInrCents !== undefined || dto.currency !== undefined) {
      data.priceCents = prices.priceCents;
      data.priceInrCents = prices.priceInrCents;
      data.currency = 'USD';
    }
    const article = await this.prisma.article.update({
      where: { id },
      data,
      include: this.articleInclude(viewerId),
    });
    const access = await this.viewerAccess(viewerId, [article.id]);
    return this.toArticleView(article, viewerId, access);
  }

  async uploadMedia(viewerId: string, file: Express.Multer.File) {
    if (!file.buffer?.length) {
      throw new BadRequestException('Choose a file to upload');
    }
    const size = file.buffer.length;
    const image = detectImageType(file.buffer);
    if (image) {
      if (file.size > MAX_IMAGE_BYTES || size > MAX_IMAGE_BYTES) {
        throw new BadRequestException('Images must be 5 MB or smaller.');
      }
      return this.storeSpaceMedia(viewerId, file.buffer, image.extension, image.mimeType);
    }
    const media = detectMediaType(file.mimetype, file.buffer);
    if (!media) {
      throw new BadRequestException('Use a PNG, JPEG, GIF, WebP, AVIF, MP3, M4A, OGG, WAV, WebM, MP4 or MOV file.');
    }
    if (file.size > MAX_MEDIA_BYTES || size > MAX_MEDIA_BYTES) {
      throw new BadRequestException('Audio and video files must be 25 MB or smaller.');
    }
    return this.storeSpaceMedia(viewerId, file.buffer, media.ext, media.mimeType);
  }

  private async storeSpaceMedia(viewerId: string, buffer: Buffer, extension: string, mimeType: string) {
    const storageKey = `space/${randomUUID()}.${extension}`;
    await this.storage.putMedia(storageKey, buffer, mimeType);
    const media = await this.prisma.articleMedia.create({
      data: { ownerId: viewerId, storageKey, mimeType, size: buffer.length },
      select: { id: true, mimeType: true, size: true, createdAt: true },
    });
    const apiBaseUrl = (this.config.get<string>('API_BASE_URL') || 'http://localhost:3000').replace(/\/+$/, '');
    return {
      id: media.id,
      url: `${apiBaseUrl}/space/media/${media.id}`,
      mimeType: media.mimeType,
      size: media.size,
      createdAt: media.createdAt,
    };
  }

  async getMedia(id: string) {
    const media = await this.prisma.articleMedia.findUnique({
      where: { id },
      select: { storageKey: true, mimeType: true },
    });
    if (!media) throw new NotFoundException('Media not found');
    const buffer = await this.storage.readMedia(media.storageKey);
    return { mimeType: media.mimeType, buffer };
  }

  async getPublicDraft(token: string) {
    const trimmed = token.trim();
    if (!trimmed) throw new NotFoundException('Draft not found');
    const article = await this.prisma.article.findUnique({
      where: { draftToken: trimmed },
      include: { author: { select: authorSelect } },
    });
    if (!article) throw new NotFoundException('Draft not found');
    return {
      title: article.title,
      subtitle: article.subtitle,
      body: article.body,
      status: article.status,
      updatedAt: article.updatedAt,
      author: { name: authorName(article.author) },
    };
  }

  async deleteArticle(viewerId: string, role: string, id: string) {
    const existing = await this.prisma.article.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Article not found');
    const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
    if (existing.authorId !== viewerId && !isAdmin) {
      throw new ForbiddenException('You can only delete your own articles');
    }
    await this.prisma.article.delete({ where: { id } });
    return { success: true };
  }

  async toggleLike(viewerId: string, id: string) {
    const article = await this.prisma.article.findUnique({ where: { id } });
    if (!article || (article.status === 'DRAFT' && article.authorId !== viewerId)) {
      throw new NotFoundException('Article not found');
    }
    const existing = await this.prisma.articleLike.findUnique({
      where: { articleId_userId: { articleId: id, userId: viewerId } },
    });
    if (existing) await this.prisma.articleLike.delete({ where: { id: existing.id } });
    else await this.prisma.articleLike.create({ data: { articleId: id, userId: viewerId } });
    const likeCount = await this.prisma.articleLike.count({ where: { articleId: id } });
    return { liked: !existing, likeCount };
  }

  async listComments(viewerId: string, articleId: string) {
    const article = await this.prisma.article.findUnique({ where: { id: articleId } });
    if (!article || (article.status === 'DRAFT' && article.authorId !== viewerId)) {
      throw new NotFoundException('Article not found');
    }
    const comments = await this.prisma.articleComment.findMany({
      where: { articleId },
      orderBy: { createdAt: 'asc' },
      take: 300,
      include: { user: { select: authorSelect } },
    });
    return comments.map((comment) => ({
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt,
      author: { id: comment.user.id, name: authorName(comment.user) },
      mine: comment.userId === viewerId,
    }));
  }

  async createComment(viewerId: string, articleId: string, dto: CreateArticleCommentDto) {
    const article = await this.prisma.article.findUnique({ where: { id: articleId } });
    if (!article || (article.status === 'DRAFT' && article.authorId !== viewerId)) {
      throw new NotFoundException('Article not found');
    }
    const body = dto.body.trim();
    if (!body) throw new BadRequestException('Comment text is required');
    if (MEDIA_PATTERN.test(body)) {
      throw new BadRequestException('Comments are text only. Images, GIFs and media are not allowed.');
    }
    const comment = await this.prisma.articleComment.create({
      data: { articleId, userId: viewerId, body },
      include: { user: { select: authorSelect } },
    });
    if (article.authorId !== viewerId) {
      const name = authorName(comment.user);
      const preview = body.length > 140 ? `${body.slice(0, 140)}…` : body;
      await this.notify({
        userId: article.authorId,
        type: 'COMMENT',
        title: 'New comment on your post',
        body: `${name} commented on “${article.title || 'Untitled'}”: ${preview}`,
        link: '/space',
      });
    }
    return {
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt,
      author: { id: comment.user.id, name: authorName(comment.user) },
      mine: true,
    };
  }

  async deleteComment(viewerId: string, role: string, articleId: string, commentId: string) {
    const comment = await this.prisma.articleComment.findUnique({ where: { id: commentId } });
    if (!comment || comment.articleId !== articleId) throw new NotFoundException('Comment not found');
    const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
    if (comment.userId !== viewerId && !isAdmin) {
      throw new ForbiddenException('You can only delete your own comments');
    }
    await this.prisma.articleComment.delete({ where: { id: comment.id } });
    return { success: true };
  }

  async listAuthors(viewerId: string) {
    const users = await this.prisma.user.findMany({
      where: {
        id: { not: viewerId },
        isBlocked: false,
      },
      select: {
        id: true,
        email: true,
        profile: { select: { name: true } },
        followers: { where: { followerId: viewerId }, select: { id: true }, take: 1 },
        _count: { select: { followers: true, articles: { where: { status: 'PUBLISHED' } } } },
      },
      take: 50,
    });
    return users
      .map((user) => ({
        id: user.id,
        name: authorName(user),
        postCount: user._count.articles,
        followerCount: user._count.followers,
        following: user.followers.length > 0,
      }))
      .sort((left, right) => right.followerCount - left.followerCount || right.postCount - left.postCount)
      .slice(0, 6);
  }

  async toggleFollow(viewerId: string, authorId: string) {
    if (viewerId === authorId) {
      throw new BadRequestException('You cannot follow yourself');
    }
    const author = await this.prisma.user.findUnique({ where: { id: authorId }, select: { id: true } });
    if (!author) throw new NotFoundException('Author not found');
    const existing = await this.prisma.authorFollow.findUnique({
      where: { followerId_authorId: { followerId: viewerId, authorId } },
    });
    if (existing) {
      await this.prisma.authorFollow.delete({ where: { id: existing.id } });
    } else {
      await this.prisma.authorFollow.create({ data: { followerId: viewerId, authorId } });
      const follower = await this.prisma.user.findUnique({ where: { id: viewerId }, select: authorSelect });
      await this.notify({
        userId: authorId,
        type: 'FOLLOW',
        title: 'New follower',
        body: `${follower ? authorName(follower) : 'A reader'} started following you`,
        link: '/space',
      });
    }
    const followerCount = await this.prisma.authorFollow.count({ where: { authorId } });
    return { following: !existing, followerCount };
  }

  async getMyActivity(viewerId: string) {
    const [articles, liked, articleComments, bookComments, followers, following] = await Promise.all([
      this.prisma.article.findMany({
        where: { authorId: viewerId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: this.articleInclude(viewerId),
      }),
      this.prisma.article.findMany({
        where: { status: 'PUBLISHED', likes: { some: { userId: viewerId } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: this.articleInclude(viewerId),
      }),
      this.prisma.articleComment.findMany({
        where: { userId: viewerId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { article: { select: { id: true, title: true } } },
      }),
      this.prisma.bookComment.findMany({
        where: { userId: viewerId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.authorFollow.count({ where: { authorId: viewerId } }),
      this.prisma.authorFollow.count({ where: { followerId: viewerId } }),
    ]);

    const comments = [
      ...articleComments.map((comment) => ({
        id: comment.id,
        kind: 'ARTICLE' as const,
        body: comment.body,
        createdAt: comment.createdAt,
        article: comment.article,
      })),
      ...bookComments.map((comment) => ({
        id: comment.id,
        kind: 'BOOK' as const,
        body: comment.body,
        createdAt: comment.createdAt,
        bookId: comment.bookId,
      })),
    ].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());

    const access = await this.viewerAccess(viewerId, [
      ...articles.map((article) => article.id),
      ...liked.map((article) => article.id),
    ]);
    return {
      posts: articles.map((article) => this.toArticleView(article, viewerId, access)),
      liked: liked.map((article) => this.toArticleView(article, viewerId, access)),
      comments,
      followers,
      following,
    };
  }

  async getMyEarnings(viewerId: string) {
    const [purchases, orders] = await Promise.all([
      this.prisma.articlePurchase.findMany({
        where: { article: { authorId: viewerId } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          amountCents: true,
          authorEarningsCents: true,
          currency: true,
          createdAt: true,
          article: { select: { id: true, title: true } },
          paymentOrder: {
            select: { payoutMode: true, payoutStatus: true, payoutMarkedAt: true, payoutNote: true },
          },
        },
      }),
      this.prisma.paymentOrder.findMany({
        where: {
          sellerId: viewerId,
          status: 'PAID',
          refundStatus: { not: 'REFUNDED' },
          kind: { in: ['EBOOK', 'AUDIOBOOK', 'RENT_EBOOK', 'RENT_AUDIO'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          kind: true,
          amountCents: true,
          authorEarningsCents: true,
          currency: true,
          createdAt: true,
          paidAt: true,
          payoutMode: true,
          payoutStatus: true,
          payoutMarkedAt: true,
          payoutNote: true,
          book: { select: { title: true } },
        },
      }),
    ]);
    const sales = [
      ...purchases.map((purchase) => ({
        id: purchase.id,
        kind: 'ARTICLE',
        articleId: purchase.article.id as string | null,
        title: purchase.article.title || 'Untitled article',
        amountCents: purchase.amountCents,
        authorEarningsCents: purchase.authorEarningsCents,
        currency: normalizeCurrency(purchase.currency),
        createdAt: purchase.createdAt,
        payoutStatus: writerPayoutStatus(purchase.paymentOrder),
        payoutMarkedAt: purchase.paymentOrder?.payoutMarkedAt ?? null,
        payoutNote: purchase.paymentOrder?.payoutNote ?? null,
      })),
      ...orders.map((order) => ({
        id: order.id,
        kind: order.kind,
        articleId: null as string | null,
        title: saleTitle(order.kind, order.book?.title || 'Book'),
        amountCents: order.amountCents,
        authorEarningsCents: order.authorEarningsCents,
        currency: normalizeCurrency(order.currency),
        createdAt: order.paidAt ?? order.createdAt,
        payoutStatus: writerPayoutStatus(order),
        payoutMarkedAt: order.payoutMarkedAt ?? null,
        payoutNote: order.payoutNote ?? null,
      })),
    ].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
    const sumBy = (
      rows: typeof sales,
      key: 'amountCents' | 'authorEarningsCents',
    ) => rows.reduce((sum, sale) => sum + sale[key], 0);
    const usd = sales.filter((sale) => sale.currency === 'USD');
    const inr = sales.filter((sale) => sale.currency === 'INR');
    const sumByStatus = (currency: string, status: 'PENDING' | 'SENT') =>
      sales
        .filter((sale) => sale.currency === currency && sale.payoutStatus === status)
        .reduce((sum, sale) => sum + sale.authorEarningsCents, 0);
    return {
      usd: { totalCents: sumBy(usd, 'authorEarningsCents'), grossCents: sumBy(usd, 'amountCents'), sales: usd.length },
      inr: { totalCents: sumBy(inr, 'authorEarningsCents'), grossCents: sumBy(inr, 'amountCents'), sales: inr.length },
      totalCents: sumBy(usd, 'authorEarningsCents'),
      grossCents: sumBy(usd, 'amountCents'),
      sales: sales.length,
      currency: 'USD',
      sharePercent: AUTHOR_SHARE_PERCENT,
      recent: sales.slice(0, 5),
      payouts: {
        pendingUsdCents: sumByStatus('USD', 'PENDING'),
        pendingInrCents: sumByStatus('INR', 'PENDING'),
        sentUsdCents: sumByStatus('USD', 'SENT'),
        sentInrCents: sumByStatus('INR', 'SENT'),
        history: sales.slice(0, 50).map((sale) => ({
          id: sale.id,
          kind: sale.kind,
          title: sale.title,
          authorEarningsCents: sale.authorEarningsCents,
          currency: sale.currency,
          status: sale.payoutStatus,
          payoutMarkedAt: sale.payoutMarkedAt,
          payoutNote: sale.payoutNote,
          createdAt: sale.createdAt,
        })),
      },
    };
  }

  private resolveArticlePrices(
    dto: { priceCents?: number; priceInrCents?: number; currency?: string },
    existing?: { priceCents: number; priceInrCents: number; currency: string },
  ) {
    if (dto.currency === 'INR' && dto.priceInrCents === undefined && dto.priceCents !== undefined) {
      const inr = Math.max(0, Math.round(dto.priceCents));
      return { priceCents: convertCents(inr, 'INR', 'USD'), priceInrCents: inr };
    }
    const merged = mergeDualCents({
      usdCents: dto.priceCents,
      inrCents: dto.priceInrCents,
      existingUsdCents: existing?.priceCents ?? 0,
      existingInrCents: existing?.priceInrCents,
      legacyCurrency: existing?.currency ?? dto.currency ?? 'USD',
    });
    return { priceCents: merged.usdCents, priceInrCents: merged.inrCents };
  }

  private assertPaidSettings(status: string, visibility: string, body: string, priceCents: number, priceInrCents: number) {
    if (!Number.isInteger(priceCents) || priceCents < 0 || priceCents > 50000) {
      throw new BadRequestException('Article price in USD must be between $0 and $500.');
    }
    if (!Number.isInteger(priceInrCents) || priceInrCents < 0 || priceInrCents > 5000000) {
      throw new BadRequestException('Article price in INR must be between ₹0 and ₹50,000.');
    }
    if (status !== 'PUBLISHED') return;
    const needsPrice = visibility === 'paid' || (visibility === 'everyone' && hasFirewall(body));
    if (needsPrice && (priceCents < 1 || priceInrCents < 1)) {
      throw new BadRequestException('Set article prices in USD and INR before publishing this paid article.');
    }
  }

  private async viewerAccess(viewerId: string, articleIds: string[]) {
    const [subscription, purchases] = await Promise.all([
      this.prisma.subscription.findUnique({
        where: { userId: viewerId },
        select: { status: true, periodEnd: true },
      }),
      articleIds.length
        ? this.prisma.articlePurchase.findMany({
            where: { userId: viewerId, articleId: { in: articleIds } },
            select: { articleId: true },
          })
        : Promise.resolve([]),
    ]);
    return {
      subscribed: Boolean(subscription && subscription.status === 'ACTIVE' && subscription.periodEnd > new Date()),
      purchased: new Set(purchases.map((purchase) => purchase.articleId)),
    };
  }

  private articleInclude(viewerId: string) {
    return {
      author: {
        select: {
          ...authorSelect,
          followers: { where: { followerId: viewerId }, select: { id: true }, take: 1 },
        },
      },
      likes: { where: { userId: viewerId }, select: { id: true }, take: 1 },
      _count: { select: { likes: true, comments: true } },
    } satisfies Prisma.ArticleInclude;
  }

  private toArticleView(
    article:     {
      id: string;
      authorId: string;
      title: string;
      subtitle: string;
      category: string;
      body: string;
      status: ArticleStatus;
      visibility: string;
      commentPermission: string;
      commentOrder: string;
      tags: string[];
      draftToken: string;
      socialTitle: string;
      socialDescription: string;
      seoTitle: string;
      seoDescription: string;
      priceCents: number;
      priceInrCents: number;
      currency: string;
      createdAt: Date;
      updatedAt: Date;
      author: AuthorRow;
      likes: { id: string }[];
      _count: { likes: number; comments: number };
    },
    viewerId: string,
    access: { subscribed: boolean; purchased: Set<string> },
  ) {
    const firewall = hasFirewall(article.body);
    const prices = pricePair(article.priceCents, article.priceInrCents, article.currency);
    const lockKind = articleRequiresPayment(article);
    const entitled = article.authorId === viewerId || !lockKind
      || (lockKind === 'subscription' ? access.subscribed : access.purchased.has(article.id));
    const locked = !entitled;
    return {
      id: article.id,
      title: article.title,
      subtitle: article.subtitle,
      category: article.category,
      body: locked ? (firewall ? firewallPreview(article.body) : '') : article.body,
      status: article.status,
      locked,
      lockReason: locked ? lockKind : null,
      hasFirewall: firewall,
      priceCents: prices.usdCents,
      priceInrCents: prices.inrCents,
      currency: 'USD',
      visibility: article.visibility,
      commentPermission: article.commentPermission,
      commentOrder: article.commentOrder,
      tags: article.tags,
      draftToken: article.draftToken,
      socialTitle: article.socialTitle,
      socialDescription: article.socialDescription,
      seoTitle: article.seoTitle,
      seoDescription: article.seoDescription,
      createdAt: article.createdAt,
      updatedAt: article.updatedAt,
      author: {
        id: article.author.id,
        name: authorName(article.author),
        following: (article.author.followers?.length ?? 0) > 0,
      },
      likeCount: article._count.likes,
      commentCount: article._count.comments,
      liked: article.likes.length > 0,
      mine: article.authorId === viewerId,
    };
  }
}
