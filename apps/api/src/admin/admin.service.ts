import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { convertCents } from '../payments/pricing';
import { CreateBookDto } from './dto/create-book.dto';
import { ReviewStudioProjectDto } from './dto/review-studio.dto';
import { ResolveReportDto } from './dto/resolve-report.dto';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StudioService } from '../studio/studio.service';
import { Express } from 'express';

type AuditActor = { id?: string; email?: string; ip?: string };

function payoutTitle(order: { kind: string; book?: { title: string } | null; article?: { title: string } | null }) {
  const base = order.book?.title || order.article?.title || 'Sale';
  if (order.kind === 'AUDIOBOOK') return `Audiobook · ${base}`;
  if (order.kind === 'RENT_EBOOK') return `Ebook rental · ${base}`;
  if (order.kind === 'RENT_AUDIO') return `Audiobook rental · ${base}`;
  return base;
}

function orderTitle(order: { kind: string; subscriptionPlan?: string | null; book?: { title: string } | null; article?: { title: string } | null }) {
  if (order.kind === 'SUBSCRIPTION') {
    return order.subscriptionPlan ? `Membership · ${order.subscriptionPlan}` : 'Membership';
  }
  if (!order.book && !order.article) return order.kind === 'ARTICLE' ? 'Article' : 'Sale';
  return payoutTitle(order);
}

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookStorage: BookStorageService,
    private readonly studio: StudioService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private notify(input: { userId: string; type: 'COMMENT' | 'FOLLOW' | 'REPORT' | 'REFUND' | 'PAYOUT'; title: string; body: string; link: string }) {
    return this.notifications ? this.notifications.create(input) : this.prisma.notification.create({ data: input });
  }

  async getStats() {
    const [books, users, posts, comments] = await Promise.all([
      this.prisma.book.count(),
      this.prisma.user.count(),
      this.prisma.post.count(),
      this.prisma.comment.count(),
    ]);
    return { books, users, posts, comments };
  }

  async getOverview() {
    const now = new Date();
    const [users, books, activeMemberships, activeRentals, openReports, studioPending, payoutsPending, tokens, revenue] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.book.count(),
      this.prisma.subscription.count({ where: { status: 'ACTIVE', periodEnd: { gt: now } } }),
      this.prisma.rental.count({ where: { expiresAt: { gt: now } } }),
      this.prisma.userReport.count({ where: { status: 'OPEN' } }),
      this.prisma.studioProject.count({ where: { status: 'IN_REVIEW' } }),
      this.prisma.paymentOrder.count({
        where: { status: 'PAID', refundStatus: { not: 'REFUNDED' }, payoutMode: 'PLATFORM', sellerId: { not: null }, authorEarningsCents: { gt: 0 }, payoutStatus: null },
      }),
      this.prisma.subscription.aggregate({ _sum: { aiTokensUsed: true } }),
      this.prisma.paymentOrder.groupBy({
        by: ['currency'],
        where: { status: 'PAID', refundStatus: { not: 'REFUNDED' } },
        _sum: { amountCents: true },
        _count: { _all: true },
      }),
    ]);
    const paidOrders = revenue.reduce((sum, row) => sum + row._count._all, 0);
    return {
      users,
      books,
      activeMemberships,
      activeRentals,
      paidOrders,
      revenue: revenue.map((row) => ({ currency: row.currency, orders: row._count._all, amountCents: row._sum.amountCents ?? 0 })),
      aiTokensUsed: tokens._sum.aiTokensUsed ?? 0,
      openReports,
      studioPending,
      payoutsPending,
    };
  }

  listBooks() {
    return this.prisma.book.findMany({
      include: { files: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createBook(dto: CreateBookDto, file: Express.Multer.File | undefined) {
    if (!file) {
      throw new BadRequestException('Upload a PDF or EPUB file');
    }
    const title = dto.title.trim();
    const author = dto.author.trim();
    const genre = dto.genre.trim();
    if (!title || !author || !genre) {
      throw new BadRequestException('Title, author, and genre cannot be empty');
    }
    const storedFile = await this.bookStorage.store(file);
    const priceCents = Math.round(Number(dto.price) * 100);
    const priceInrCents = dto.priceInr
      ? Math.round(Number(dto.priceInr) * 100)
      : convertCents(priceCents, 'USD', 'INR');
    const hasAudiobook = dto.audiobookPrice !== undefined || dto.audiobookPriceInr !== undefined;
    const audiobookPriceCents = dto.audiobookPrice !== undefined
      ? Math.round(Number(dto.audiobookPrice) * 100)
      : dto.audiobookPriceInr !== undefined
        ? convertCents(Math.round(Number(dto.audiobookPriceInr) * 100), 'INR', 'USD')
        : null;
    const audiobookPriceInrCents = dto.audiobookPriceInr !== undefined
      ? Math.round(Number(dto.audiobookPriceInr) * 100)
      : audiobookPriceCents !== null
        ? convertCents(audiobookPriceCents, 'USD', 'INR')
        : null;
    try {
      return await this.prisma.book.create({
        data: {
          title,
          author,
          genre,
          subtitle: dto.subtitle?.trim() || undefined,
          description: dto.description?.trim() || undefined,
          tagline: dto.tagline?.trim() || undefined,
          isbn: dto.isbn?.trim() || undefined,
          publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : undefined,
          priceCents,
          priceInrCents,
          audiobookPriceCents,
          audiobookPriceInrCents: hasAudiobook ? audiobookPriceInrCents : null,
          currency: 'USD',
          files: {
            create: {
              format: storedFile.format,
              storageKey: storedFile.storageKey,
              sizeBytes: file.size,
              checksum: storedFile.checksum,
            },
          },
        },
        include: { files: true },
      });
    } catch (error) {
      await this.bookStorage.remove(storedFile.storageKey);
      throw error;
    }
  }

  async deleteBook(id: string, actor?: AuditActor) {
    const book = await this.prisma.book.findUnique({
      where: { id },
      include: { files: true },
    });
    if (!book) throw new NotFoundException('Book not found');

    if (book.files.length) this.bookStorage.assertConfigured();

    await this.prisma.$transaction(async (transaction) => {
      await transaction.libraryItem.deleteMany({ where: { bookId: id } });
      await transaction.bookFile.deleteMany({ where: { bookId: id } });
      await transaction.book.delete({ where: { id } });
    });

    try {
      await Promise.all(book.files.map((file) => this.bookStorage.remove(file.storageKey)));
    } catch (error) {
      throw new ServiceUnavailableException(
        'The book was deleted, but one or more files could not be removed from storage',
        { cause: error },
      );
    }
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: 'book.delete',
      targetType: 'Book',
      targetId: id,
      metadata: { title: book.title },
      ip: actor?.ip,
    });
    return { success: true };
  }

  listUsers() {
    return this.prisma.user.findMany({
      select: {
        id: true,
        email: true,
        role: true,
        isBlocked: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async setUserBlocked(
    id: string,
    blocked: boolean,
    actorId: string,
    actorRole: Role,
    actor?: AuditActor,
  ) {
    if (id === actorId && blocked) {
      throw new ForbiddenException('You cannot block your own account');
    }
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.role === Role.SUPER_ADMIN && actorRole !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only a super admin can block a super admin');
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: { isBlocked: blocked },
      select: { id: true, email: true, role: true, isBlocked: true },
    });
    await this.audit?.record({
      actorId: actor?.id ?? actorId,
      actorEmail: actor?.email,
      action: blocked ? 'user.block' : 'user.unblock',
      targetType: 'User',
      targetId: id,
      ip: actor?.ip,
    });
    return updated;
  }

  async deleteUser(id: string, actorId: string, actorRole: Role, actor?: AuditActor) {
    if (id === actorId) {
      throw new ForbiddenException('You cannot delete your own profile');
    }
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, role: true, email: true },
    });
    if (!user) throw new NotFoundException('Profile not found');
    if (user.role === Role.SUPER_ADMIN && actorRole !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Only a super admin can delete a super admin');
    }
    const [publishedBooks, media, stories, episodes, audioJobs] = await Promise.all([
      this.prisma.studioProject.count({ where: { userId: id, status: 'PUBLISHED' } }),
      this.prisma.articleMedia.findMany({ where: { ownerId: id }, select: { storageKey: true } }),
      this.prisma.story.findMany({ where: { userId: id, storageKey: { not: null } }, select: { storageKey: true } }),
      this.prisma.podcastEpisode.findMany({ where: { podcast: { ownerId: id } }, select: { storageKey: true } }),
      this.prisma.audioJob.findMany({
        where: { article: { is: { authorId: id } }, storageKey: { not: null } },
        select: { storageKey: true },
      }),
    ]);
    if (publishedBooks > 0) {
      throw new ConflictException('This writer has books published in the Store. Delete or unpublish the books first, then delete the profile.');
    }
    await this.prisma.$transaction(async (transaction) => {
      await transaction.comment.deleteMany({ where: { userId: id } });
      await transaction.post.deleteMany({ where: { userId: id } });
      await transaction.articlePurchase.deleteMany({ where: { userId: id } });
      await transaction.paymentOrder.deleteMany({ where: { userId: id } });
      await transaction.libraryItem.deleteMany({ where: { userId: id } });
      await transaction.session.deleteMany({ where: { userId: id } });
      await transaction.device.deleteMany({ where: { userId: id } });
      await transaction.refreshToken.deleteMany({ where: { userId: id } });
      await transaction.userProfile.deleteMany({ where: { userId: id } });
      await transaction.user.delete({ where: { id } });
    });
    await this.audit?.record({
      actorId: actor?.id ?? actorId,
      actorEmail: actor?.email,
      action: 'user.delete',
      targetType: 'User',
      targetId: id,
      metadata: { email: user.email, role: user.role },
      ip: actor?.ip,
    });
    const keys = [...new Set([
      ...media.map((item) => item.storageKey),
      ...stories.map((item) => item.storageKey),
      ...episodes.map((item) => item.storageKey),
      ...audioJobs.map((item) => item.storageKey),
    ].filter((key): key is string => Boolean(key)))];
    await Promise.all(keys.map((key) => this.bookStorage.remove(key).catch((error: unknown) => {
      this.logger.warn(`Could not remove account file ${key}: ${error instanceof Error ? error.message : 'unknown'}`);
    })));
    return { success: true, deletedUserId: id };
  }

  listPosts() {
    return this.prisma.post.findMany({
      include: {
        user: { select: { id: true, email: true } },
        _count: { select: { comments: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async deletePost(id: string, actor?: AuditActor) {
    const result = await this.prisma.post.deleteMany({ where: { id } });
    if (!result.count) throw new NotFoundException('Post not found');
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: 'post.delete',
      targetType: 'Post',
      targetId: id,
      ip: actor?.ip,
    });
    return { success: true };
  }

  listComments() {
    return this.prisma.comment.findMany({
      include: {
        user: { select: { id: true, email: true } },
        post: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async deleteComment(id: string, actor?: AuditActor) {
    const result = await this.prisma.comment.deleteMany({ where: { id } });
    if (!result.count) throw new NotFoundException('Comment not found');
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: 'comment.delete',
      targetType: 'Comment',
      targetId: id,
      ip: actor?.ip,
    });
    return { success: true };
  }

  listRequests() {
    return this.prisma.bookRequest.findMany({
      include: {
        user: {
          select: { id: true, email: true, profile: { select: { name: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async deleteRequest(id: string, actor?: AuditActor) {
    const result = await this.prisma.bookRequest.deleteMany({ where: { id } });
    if (!result.count) throw new NotFoundException('Book request not found');
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: 'request.delete',
      targetType: 'BookRequest',
      targetId: id,
      ip: actor?.ip,
    });
    return { success: true };
  }

  listStudioProjects() {
    return this.studio.listForReview();
  }

  async approveStudioProject(id: string, dto: ReviewStudioProjectDto, actor?: AuditActor) {
    const project = await this.studio.approveProject(id, dto);
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: 'studio.approve',
      targetType: 'StudioProject',
      targetId: id,
      metadata: {
        bookId: project.bookId,
        priceCents: project.priceCents,
        priceInrCents: project.priceInrCents,
      },
      ip: actor?.ip,
    });
    return project;
  }

  async rejectStudioProject(id: string, note: string | undefined, actor?: AuditActor) {
    const project = await this.studio.rejectProject(id, note);
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: 'studio.reject',
      targetType: 'StudioProject',
      targetId: id,
      metadata: { note: project.reviewNote },
      ip: actor?.ip,
    });
    return project;
  }

  listAuditLogs() {
    return this.audit?.list() ?? [];
  }

  async listOrders(status?: string) {
    const normalized = status?.trim().toLowerCase();
    if (normalized && !['paid', 'refunded', 'all'].includes(normalized)) {
      throw new BadRequestException('Unknown order status');
    }
    const where = normalized === 'refunded'
      ? { refundStatus: 'REFUNDED' }
      : normalized === 'all'
        ? {}
        : { status: 'PAID', refundStatus: { not: 'REFUNDED' } };
    const orders = await this.prisma.paymentOrder.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        userId: true,
        kind: true,
        subscriptionPlan: true,
        amountCents: true,
        currency: true,
        status: true,
        provider: true,
        providerPaymentId: true,
        createdAt: true,
        paidAt: true,
        refundStatus: true,
        refundedAt: true,
        refundedBy: true,
        refundNote: true,
        book: { select: { title: true } },
        article: { select: { title: true } },
        user: { select: { email: true, profile: { select: { name: true } } } },
      },
    });
    return orders.map((order) => ({
      id: order.id,
      buyerName: order.user.profile?.name?.trim() || order.user.email,
      buyerEmail: order.user.email,
      title: orderTitle(order),
      kind: order.kind,
      amountCents: order.amountCents,
      currency: order.currency,
      status: order.status,
      provider: order.provider,
      providerPaymentId: order.providerPaymentId,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
      refundStatus: order.refundStatus === 'REFUNDED' ? 'REFUNDED' : 'NONE',
      refundedAt: order.refundedAt,
      refundedBy: order.refundedBy,
      refundNote: order.refundNote,
    }));
  }

  async refundOrder(id: string, dto: { note?: string }, actor?: AuditActor) {
    const order = await this.prisma.paymentOrder.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        kind: true,
        bookId: true,
        articleId: true,
        amountCents: true,
        currency: true,
        status: true,
        refundStatus: true,
        subscriptionPlan: true,
        book: { select: { title: true } },
        article: { select: { title: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'PAID') throw new BadRequestException('Only paid orders can be refunded');
    if (order.refundStatus === 'REFUNDED') throw new ConflictException('This order is already refunded');
    const note = dto.note?.trim() || null;
    const updated = await this.prisma.$transaction(async (transaction) => {
      const saved = await transaction.paymentOrder.update({
        where: { id },
        data: {
          refundStatus: 'REFUNDED',
          refundedAt: new Date(),
          refundedBy: actor?.email ?? actor?.id ?? 'admin',
          refundNote: note,
        },
        select: {
          id: true,
          refundStatus: true,
          refundedAt: true,
          refundedBy: true,
          refundNote: true,
        },
      });
      await this.removeOrderAccess(transaction, order);
      return saved;
    });
    await this.notify({
      userId: order.userId,
      type: 'REFUND',
      title: 'Refund recorded',
      body: `Your order for “${orderTitle(order)}” was refunded and its access was removed.${note ? ` Note: ${note}` : ''}`,
      link: '/profile',
    });
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: 'order.refund',
      targetType: 'PaymentOrder',
      targetId: id,
      metadata: {
        userId: order.userId,
        kind: order.kind,
        amountCents: order.amountCents,
        currency: order.currency,
        note,
      },
      ip: actor?.ip,
    });
    return updated;
  }

  private async removeOrderAccess(
    transaction: Prisma.TransactionClient,
    order: { userId: string; kind: string; bookId: string | null; articleId: string | null },
  ) {
    if ((order.kind === 'EBOOK' || order.kind === 'AUDIOBOOK') && order.bookId) {
      const item = await transaction.libraryItem.findUnique({
        where: { userId_bookId: { userId: order.userId, bookId: order.bookId } },
        select: { hasEbook: true, hasAudio: true },
      });
      if (item) {
        const hasEbook = order.kind === 'EBOOK' ? false : item.hasEbook;
        const hasAudio = order.kind === 'AUDIOBOOK' ? false : item.hasAudio;
        if (!hasEbook && !hasAudio) {
          await transaction.libraryItem.deleteMany({ where: { userId: order.userId, bookId: order.bookId } });
        } else {
          await transaction.libraryItem.update({
            where: { userId_bookId: { userId: order.userId, bookId: order.bookId } },
            data: { hasEbook, hasAudio },
          });
        }
      }
      return;
    }
    if ((order.kind === 'RENT_EBOOK' || order.kind === 'RENT_AUDIO') && order.bookId) {
      await transaction.rental.deleteMany({
        where: { userId: order.userId, bookId: order.bookId, kind: order.kind === 'RENT_AUDIO' ? 'AUDIO' : 'EBOOK' },
      });
      return;
    }
    if (order.kind === 'ARTICLE' && order.articleId) {
      await transaction.articlePurchase.deleteMany({ where: { userId: order.userId, articleId: order.articleId } });
      return;
    }
    if (order.kind === 'SUBSCRIPTION') {
      await transaction.subscription.updateMany({ where: { userId: order.userId }, data: { status: 'CANCELLED' } });
    }
  }

  async listPayouts(status?: string) {
    const normalized = status?.trim().toLowerCase();
    if (normalized && !['pending', 'sent', 'all'].includes(normalized)) {
      throw new BadRequestException('Unknown payout status');
    }
    const where = {
      status: 'PAID',
      refundStatus: { not: 'REFUNDED' },
      payoutMode: 'PLATFORM',
      sellerId: { not: null },
      authorEarningsCents: { gt: 0 },
      ...(normalized === 'pending' ? { payoutStatus: null } : normalized === 'sent' ? { payoutStatus: 'SENT' } : {}),
    };
    const orders = await this.prisma.paymentOrder.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        sellerId: true,
        kind: true,
        amountCents: true,
        authorEarningsCents: true,
        currency: true,
        createdAt: true,
        paidAt: true,
        payoutStatus: true,
        payoutMarkedAt: true,
        payoutMarkedBy: true,
        payoutNote: true,
        book: { select: { title: true } },
        article: { select: { title: true } },
      },
    });
    const sellerIds = [...new Set(orders.map((order) => order.sellerId).filter((id): id is string => Boolean(id)))];
    const sellers = sellerIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: sellerIds } },
          select: { id: true, email: true, profile: { select: { name: true } } },
        })
      : [];
    const sellerById = new Map(sellers.map((seller) => [seller.id, seller]));
    return orders.map((order) => {
      const seller = order.sellerId ? sellerById.get(order.sellerId) : undefined;
      return {
        id: order.id,
        sellerName: seller?.profile?.name || seller?.email || order.sellerId,
        sellerEmail: seller?.email ?? null,
        title: payoutTitle(order),
        kind: order.kind,
        amountCents: order.amountCents,
        authorEarningsCents: order.authorEarningsCents,
        currency: order.currency,
        createdAt: order.createdAt,
        paidAt: order.paidAt,
        payoutStatus: order.payoutStatus === 'SENT' ? 'SENT' : 'PENDING',
        payoutMarkedAt: order.payoutMarkedAt,
        payoutMarkedBy: order.payoutMarkedBy,
        payoutNote: order.payoutNote,
      };
    });
  }

  async markPayoutSent(id: string, dto: { note?: string }, actor?: AuditActor) {
    const order = await this.prisma.paymentOrder.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        payoutMode: true,
        payoutStatus: true,
        sellerId: true,
        kind: true,
        authorEarningsCents: true,
        currency: true,
        book: { select: { title: true } },
        article: { select: { title: true } },
      },
    });
    if (!order) throw new NotFoundException('Payout order not found');
    if (order.status !== 'PAID' || !order.sellerId || order.authorEarningsCents <= 0) {
      throw new BadRequestException('Only paid creator sales can be marked as sent');
    }
    if (order.payoutMode !== 'PLATFORM') {
      throw new BadRequestException('This sale was paid directly to the writer and needs no platform payout');
    }
    if (order.payoutStatus === 'SENT') {
      throw new ConflictException('This payout is already marked as sent');
    }
    const updated = await this.prisma.paymentOrder.update({
      where: { id },
      data: {
        payoutStatus: 'SENT',
        payoutMarkedAt: new Date(),
        payoutMarkedBy: actor?.email ?? actor?.id ?? 'admin',
        payoutNote: dto.note?.trim() || null,
      },
      select: {
        id: true,
        sellerId: true,
        authorEarningsCents: true,
        currency: true,
        payoutStatus: true,
        payoutMarkedAt: true,
        payoutMarkedBy: true,
        payoutNote: true,
      },
    });
    if (order.sellerId) {
      const amount = `${(order.authorEarningsCents / 100).toFixed(2)} ${order.currency}`;
      await this.notify({
        userId: order.sellerId,
        type: 'PAYOUT',
        title: 'Payout sent',
        body: `Your payout of ${amount} for “${payoutTitle(order)}” was marked as sent.${updated.payoutNote ? ` Note: ${updated.payoutNote}` : ''}`,
        link: '/studio',
      });
    }
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: 'payout.sent',
      targetType: 'PaymentOrder',
      targetId: id,
      metadata: {
        sellerId: order.sellerId,
        authorEarningsCents: order.authorEarningsCents,
        currency: order.currency,
        note: updated.payoutNote,
      },
      ip: actor?.ip,
    });
    return updated;
  }

  listReports(status?: string) {
    if (status && !['OPEN', 'RESOLVED', 'DISMISSED'].includes(status)) {
      throw new BadRequestException('Unknown report status');
    }
    return this.prisma.userReport.findMany({
      where: status ? { status: status as 'OPEN' | 'RESOLVED' | 'DISMISSED' } : {},
      include: {
        reporter: { select: { id: true, email: true, profile: { select: { name: true } } } },
        reportedUser: { select: { id: true, email: true, profile: { select: { name: true } } } },
        message: { select: { id: true, body: true, createdAt: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async resolveReport(id: string, dto: ResolveReportDto, actor?: AuditActor) {
    const report = await this.prisma.userReport.findUnique({
      where: { id },
      select: { id: true, reporterId: true, targetTitle: true, targetType: true },
    });
    if (!report) throw new NotFoundException('Report not found');
    const updated = await this.prisma.userReport.update({
      where: { id },
      data: {
        status: dto.status,
        resolutionNote: dto.note?.trim() ?? '',
        resolvedAt: new Date(),
      },
    });
    const targetLabel = report.targetTitle || report.targetType.toLowerCase();
    const outcome = dto.status === 'RESOLVED' ? 'resolved' : 'dismissed';
    await this.notify({
      userId: report.reporterId,
      type: 'REPORT',
      title: 'Report update',
      body: `Your report about “${targetLabel}” was ${outcome}.${updated.resolutionNote ? ` Note: ${updated.resolutionNote}` : ''}`,
      link: '/support',
    });
    await this.audit?.record({
      actorId: actor?.id,
      actorEmail: actor?.email,
      action: dto.status === 'RESOLVED' ? 'report.resolve' : 'report.dismiss',
      targetType: 'UserReport',
      targetId: id,
      metadata: { note: updated.resolutionNote },
      ip: actor?.ip,
    });
    return updated;
  }
}
