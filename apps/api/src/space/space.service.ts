import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ArticleStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateArticleCommentDto, CreateArticleDto, UpdateArticleDto } from './dto/space.dto';

const MEDIA_PATTERN = /<(img|video|audio|iframe)\b|!\[[^\]]*\]\([^)]*\)|data:image\//i;

const authorSelect = {
  id: true,
  email: true,
  profile: { select: { name: true } },
} satisfies Prisma.UserSelect;

type AuthorRow = { id: string; email: string; profile: { name: string | null } | null };

function authorName(author: AuthorRow) {
  return author.profile?.name?.trim() || author.email.split('@')[0];
}

@Injectable()
export class SpaceService {
  constructor(private readonly prisma: PrismaService) {}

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
    const articles = await this.prisma.article.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: this.articleInclude(viewerId),
    });
    return articles.map((article) => this.toArticleView(article, viewerId));
  }

  async getArticle(viewerId: string, id: string) {
    const article = await this.prisma.article.findUnique({
      where: { id },
      include: this.articleInclude(viewerId),
    });
    if (!article || (article.status === 'DRAFT' && article.authorId !== viewerId)) {
      throw new NotFoundException('Article not found');
    }
    return this.toArticleView(article, viewerId);
  }

  async createArticle(viewerId: string, dto: CreateArticleDto) {
    const title = dto.title.trim();
    const body = dto.body.trim();
    if (!title || !body) throw new BadRequestException('Title and body are required');
    const article = await this.prisma.article.create({
      data: {
        authorId: viewerId,
        title,
        subtitle: dto.subtitle?.trim() ?? '',
        category: dto.category?.trim() || 'Your writing',
        body: dto.body,
        status: (dto.status ?? 'PUBLISHED') as ArticleStatus,
      },
      include: this.articleInclude(viewerId),
    });
    return this.toArticleView(article, viewerId);
  }

  async updateArticle(viewerId: string, id: string, dto: UpdateArticleDto) {
    const existing = await this.prisma.article.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Article not found');
    if (existing.authorId !== viewerId) throw new ForbiddenException('You can only edit your own articles');
    const data: Prisma.ArticleUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.subtitle !== undefined) data.subtitle = dto.subtitle.trim();
    if (dto.category !== undefined) data.category = dto.category.trim() || 'Your writing';
    if (dto.body !== undefined) data.body = dto.body;
    if (dto.status !== undefined) data.status = dto.status as ArticleStatus;
    const article = await this.prisma.article.update({
      where: { id },
      data,
      include: this.articleInclude(viewerId),
    });
    return this.toArticleView(article, viewerId);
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

    return {
      posts: articles.map((article) => this.toArticleView(article, viewerId)),
      liked: liked.map((article) => this.toArticleView(article, viewerId)),
      comments,
      followers,
      following,
    };
  }

  private articleInclude(viewerId: string) {
    return {
      author: { select: authorSelect },
      likes: { where: { userId: viewerId }, select: { id: true }, take: 1 },
      _count: { select: { likes: true, comments: true } },
    } satisfies Prisma.ArticleInclude;
  }

  private toArticleView(
    article: {
      id: string;
      authorId: string;
      title: string;
      subtitle: string;
      category: string;
      body: string;
      status: ArticleStatus;
      createdAt: Date;
      updatedAt: Date;
      author: AuthorRow;
      likes: { id: string }[];
      _count: { likes: number; comments: number };
    },
    viewerId: string,
  ) {
    return {
      id: article.id,
      title: article.title,
      subtitle: article.subtitle,
      category: article.category,
      body: article.body,
      status: article.status,
      createdAt: article.createdAt,
      updatedAt: article.updatedAt,
      author: { id: article.author.id, name: authorName(article.author) },
      likeCount: article._count.likes,
      commentCount: article._count.comments,
      liked: article.likes.length > 0,
      mine: article.authorId === viewerId,
    };
  }
}
