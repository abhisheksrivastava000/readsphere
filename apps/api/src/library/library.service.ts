import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PassageKind } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildGoalWeek, buildReadingStats, computeStreak, utcDay } from './goal-progress';
import { AI_TOKEN_PACK_LIST, SUBSCRIPTION_PLAN_LIST } from '../payments/pricing';
import {
  CreateBookCommentDto,
  CreateBookRequestDto,
  BOOK_LIST_KINDS,
  CreatePassageDto,
  LogSessionDto,
  SaveNoteDto,
  SaveProgressDto,
  UpdateGoalDto,
  UpdateProfileDto,
  UpsertRatingDto,
} from './dto/library.dto';

const DEFAULT_GOAL = { target: 12, unit: 'books', period: 'year' };
const MEDIA_PATTERN = /<(img|video|audio|iframe)\b|!\[[^\]]*\]\([^)]*\)|data:image\//i;

@Injectable()
export class LibraryService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private notify(input: { userId: string; type: 'COMMENT' | 'FOLLOW' | 'REPORT' | 'REFUND' | 'PAYOUT'; title: string; body: string; link: string }) {
    return this.notifications ? this.notifications.create(input) : this.prisma.notification.create({ data: input });
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        emailVerifiedAt: true,
        totpEnabledAt: true,
        passwordHash: true,
        profile: {
          select: {
            name: true,
            bio: true,
            avatarUrl: true,
            razorpayAccountId: true,
            stripeAccountId: true,
          },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    const { emailVerifiedAt, totpEnabledAt, passwordHash, ...profile } = user;
    return {
      ...profile,
      emailVerified: Boolean(emailVerifiedAt),
      twoFactorEnabled: Boolean(totpEnabledAt),
      hasPassword: Boolean(passwordHash),
    };
  }

  async exportAccount(userId: string) {
    const account = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        createdAt: true,
        emailVerifiedAt: true,
        totpEnabledAt: true,
        profile: {
          select: {
            name: true,
            bio: true,
            avatarUrl: true,
            reminderEnabled: true,
            reminderHour: true,
            reminderUtcOffset: true,
            razorpayAccountId: true,
            stripeAccountId: true,
            stripeOnboardingComplete: true,
            razorpayKeyId: true,
            stripePublishableKey: true,
          },
        },
      },
    });
    if (!account) throw new NotFoundException('User not found');
    const [
      libraryItems, rentals, subscription, progress, passages, notes, bookLists, goal, sessions,
      bookRequests, bookRatings, bookComments, articles, likes, comments, following, followers,
      purchases, orders, sentMessages, receivedMessages, blocks, reports, whiteboards,
      podcasts, stories, studioProjects, chatMessages, pushDevices,
    ] = await Promise.all([
      this.prisma.libraryItem.findMany({ where: { userId } }),
      this.prisma.rental.findMany({ where: { userId } }),
      this.prisma.subscription.findUnique({ where: { userId } }),
      this.prisma.readingProgress.findMany({ where: { userId } }),
      this.prisma.passage.findMany({ where: { userId } }),
      this.prisma.note.findMany({ where: { userId } }),
      this.prisma.bookListEntry.findMany({ where: { userId } }),
      this.prisma.readingGoal.findUnique({ where: { userId } }),
      this.prisma.readingSession.findMany({ where: { userId } }),
      this.prisma.bookRequest.findMany({ where: { userId } }),
      this.prisma.bookRating.findMany({ where: { userId } }),
      this.prisma.bookComment.findMany({ where: { userId } }),
      this.prisma.article.findMany({ where: { authorId: userId } }),
      this.prisma.articleLike.findMany({ where: { userId } }),
      this.prisma.articleComment.findMany({ where: { userId } }),
      this.prisma.authorFollow.findMany({ where: { followerId: userId } }),
      this.prisma.authorFollow.findMany({ where: { authorId: userId } }),
      this.prisma.articlePurchase.findMany({ where: { userId } }),
      this.prisma.paymentOrder.findMany({ where: { userId } }),
      this.prisma.directMessage.findMany({ where: { senderId: userId } }),
      this.prisma.directMessage.findMany({ where: { recipientId: userId } }),
      this.prisma.userBlock.findMany({ where: { blockerId: userId } }),
      this.prisma.userReport.findMany({ where: { reporterId: userId } }),
      this.prisma.whiteboard.findMany({ where: { userId } }),
      this.prisma.podcast.findMany({
        where: { ownerId: userId },
        include: {
          episodes: { select: { id: true, title: true, description: true, kind: true, mimeType: true, sizeBytes: true, createdAt: true } },
        },
      }),
      this.prisma.story.findMany({
        where: { userId },
        select: { id: true, kind: true, text: true, mimeType: true, sizeBytes: true, createdAt: true, expiresAt: true },
      }),
      this.prisma.studioProject.findMany({ where: { userId } }),
      this.prisma.bookChatMessage.findMany({ where: { userId } }),
      this.prisma.pushDevice.findMany({ where: { userId }, select: { platform: true, createdAt: true, updatedAt: true } }),
    ]);
    const { profile, ...accountData } = account;
    return {
      exportedAt: new Date().toISOString(),
      account: {
        ...accountData,
        emailVerified: Boolean(account.emailVerifiedAt),
        twoFactorEnabled: Boolean(account.totpEnabledAt),
      },
      profile,
      libraryItems,
      rentals,
      subscription,
      reading: { progress, passages, bookLists, goal, sessions, bookRequests, bookRatings, bookComments },
      writing: {
        articles,
        likes,
        comments,
        following,
        followers,
        purchases,
        orders,
        whiteboards,
        podcasts,
        stories,
        studioProjects,
        chatMessages,
      },
      messages: { sent: sentMessages, received: receivedMessages },
      safety: { blocks, reports },
      devices: { pushDevices },
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const data = {
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.bio !== undefined ? { bio: dto.bio } : {}),
      ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl.trim() || null } : {}),
      ...(dto.razorpayAccountId !== undefined ? { razorpayAccountId: this.normalizePayoutAccountId(dto.razorpayAccountId, 'Razorpay', /^acc_[A-Za-z0-9]{4,}$/, 'acc_') } : {}),
      ...(dto.stripeAccountId !== undefined ? { stripeAccountId: this.normalizePayoutAccountId(dto.stripeAccountId, 'Stripe', /^acct_[A-Za-z0-9]{4,}$/, 'acct_') } : {}),
    };
    await this.prisma.userProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return this.getProfile(userId);
  }

  private normalizePayoutAccountId(value: string | null, label: string, pattern: RegExp, prefix: string) {
    const trimmed = value?.trim() ?? '';
    if (!trimmed) return null;
    if (!pattern.test(trimmed)) {
      throw new BadRequestException(`${label} account ID must start with ${prefix}.`);
    }
    return trimmed;
  }

  async getBookLists(userId: string) {
    const rows = await this.prisma.bookListEntry.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { kind: true, bookId: true },
    });
    const byKind = (kind: string) => rows.filter((row) => row.kind === kind).map((row) => row.bookId);
    return { shelf: byKind('SHELF'), wishlist: byKind('WISHLIST'), bookmark: byKind('BOOKMARK') };
  }

  async addBookListEntry(userId: string, kind: string, bookId: string) {
    if (!BOOK_LIST_KINDS.includes(kind as (typeof BOOK_LIST_KINDS)[number])) {
      throw new BadRequestException('Unknown book list');
    }
    await this.prisma.bookListEntry.upsert({
      where: { userId_kind_bookId: { userId, kind, bookId } },
      create: { userId, kind, bookId },
      update: {},
    });
    return { kind, bookId, saved: true };
  }

  async removeBookListEntry(userId: string, kind: string, bookId: string) {
    if (!BOOK_LIST_KINDS.includes(kind as (typeof BOOK_LIST_KINDS)[number])) {
      throw new BadRequestException('Unknown book list');
    }
    await this.prisma.bookListEntry.deleteMany({ where: { userId, kind, bookId } });
    return { kind, bookId, saved: false };
  }

  async searchAccount(userId: string, rawQuery: string) {
    const query = rawQuery.trim();
    if (!query) return { query, books: [], passages: [], notes: [] };
    const contains = { contains: query, mode: 'insensitive' as const };
    const [libraryItems, rentals, passages, notes] = await Promise.all([
      this.prisma.libraryItem.findMany({
        where: { userId },
        select: { bookId: true, book: { select: { id: true, title: true, author: true, genre: true } } },
      }),
      this.prisma.rental.findMany({
        where: { userId, expiresAt: { gt: new Date() } },
        select: { book: { select: { id: true, title: true, author: true, genre: true } } },
      }),
      this.prisma.passage.findMany({
        where: {
          userId,
          OR: [{ text: contains }, { bookTitle: contains }, { author: contains }, { chapter: contains }],
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      this.prisma.note.findMany({
        where: {
          userId,
          OR: [{ title: contains }, { subtitle: contains }, { body: contains }, { bookTitle: contains }],
        },
        orderBy: { updatedAt: 'desc' },
        take: 25,
      }),
    ]);
    const needle = query.toLowerCase();
    const seen = new Set<string>();
    const books: { id: string; title: string; author: string; genre: string; access: 'owned' | 'rental' }[] = [];
    const addBook = (book: { id: string; title: string; author: string; genre: string }, access: 'owned' | 'rental') => {
      if (seen.has(book.id)) return;
      const matches = [book.title, book.author, book.genre].some((value) => value.toLowerCase().includes(needle));
      if (!matches) return;
      seen.add(book.id);
      books.push({ ...book, access });
    };
    for (const item of libraryItems) addBook(item.book, 'owned');
    for (const rental of rentals) addBook(rental.book, 'rental');
    return { query, books, passages, notes };
  }

  async listPassages(userId: string, kind?: string) {
    const where: { userId: string; kind?: PassageKind } = { userId };
    if (kind) {
      if (kind !== 'HIGHLIGHT' && kind !== 'QUOTE') throw new BadRequestException('Unknown passage kind');
      where.kind = kind;
    }
    return this.prisma.passage.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async createPassage(userId: string, dto: CreatePassageDto) {
    return this.prisma.passage.create({
      data: {
        userId,
        kind: dto.kind,
        bookId: dto.bookId,
        bookTitle: dto.bookTitle,
        author: dto.author ?? '',
        chapter: dto.chapter ?? '',
        color: dto.color ?? 'sage',
        text: dto.text,
      },
    });
  }

  async deletePassage(userId: string, id: string) {
    const result = await this.prisma.passage.deleteMany({ where: { id, userId } });
    if (!result.count) throw new NotFoundException('Passage not found');
    return { success: true };
  }

  async listNotes(userId: string) {
    return this.prisma.note.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take: 200 });
  }

  async saveNote(userId: string, dto: SaveNoteDto) {
    const data = {
      title: dto.title.trim(),
      subtitle: dto.subtitle ?? '',
      body: dto.body ?? '',
      authors: dto.authors ?? [],
      bookId: dto.bookId ?? null,
      bookTitle: dto.bookTitle ?? null,
    };
    if (dto.id) {
      const existing = await this.prisma.note.findFirst({ where: { id: dto.id, userId } });
      if (!existing) throw new NotFoundException('Note not found');
      return this.prisma.note.update({ where: { id: existing.id }, data });
    }
    return this.prisma.note.create({ data: { userId, ...data } });
  }

  async deleteNote(userId: string, id: string) {
    const result = await this.prisma.note.deleteMany({ where: { id, userId } });
    if (!result.count) throw new NotFoundException('Note not found');
    return { success: true };
  }

  async getGoal(userId: string) {
    const goal = await this.prisma.readingGoal.findUnique({ where: { userId } });
    const current = goal
      ? { target: goal.target, unit: goal.unit, period: goal.period }
      : DEFAULT_GOAL;
    const start = this.periodStart(current.period);
    const sessions = await this.prisma.readingSession.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 2000,
      select: { amount: true, unit: true, createdAt: true },
    });
    const completed = sessions
      .filter((session) => session.unit === current.unit && session.createdAt >= start)
      .reduce((sum, session) => sum + session.amount, 0);
    const days = new Set(sessions.map((session) => utcDay(session.createdAt)));
    return {
      ...current,
      completed,
      streak: computeStreak(days),
      week: buildGoalWeek(days),
    };
  }

  async getStats(userId: string) {
    const sessions = await this.prisma.readingSession.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 5000,
      select: { amount: true, unit: true, createdAt: true },
    });
    const [booksStarted, booksFinished, libraryCount] = await Promise.all([
      this.prisma.readingProgress.count({ where: { userId } }),
      this.prisma.readingProgress.count({ where: { userId, percent: { gte: 99.5 } } }),
      this.prisma.libraryItem.count({ where: { userId } }),
    ]);
    return {
      ...buildReadingStats(sessions),
      booksStarted,
      booksFinished,
      libraryCount,
      recentSessions: sessions.slice(0, 10),
    };
  }

  async setGoal(userId: string, dto: UpdateGoalDto) {
    await this.prisma.readingGoal.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
    });
    return this.getGoal(userId);
  }

  async logSession(userId: string, dto: LogSessionDto) {
    const goal = await this.prisma.readingGoal.findUnique({ where: { userId } });
    const unit = dto.unit ?? goal?.unit ?? DEFAULT_GOAL.unit;
    await this.prisma.readingSession.create({
      data: { userId, amount: dto.amount ?? 1, unit },
    });
    return this.getGoal(userId);
  }

  async listRequests(userId: string) {
    return this.prisma.bookRequest.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  async createRequest(userId: string, dto: CreateBookRequestDto) {
    return this.prisma.bookRequest.create({
      data: { userId, title: dto.title.trim(), author: dto.author?.trim() ?? '' },
    });
  }

  async listRentals(userId: string) {
    const rentals = await this.prisma.rental.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const bookIds = [...new Set(rentals.map((rental) => rental.bookId))];
    const books = bookIds.length
      ? await this.prisma.book.findMany({
          where: { id: { in: bookIds } },
          select: {
            id: true,
            title: true,
            author: true,
            genre: true,
            description: true,
            tagline: true,
            priceCents: true,
            audiobookPriceCents: true,
            currency: true,
            files: { select: { format: true } },
          },
        })
      : [];
    const now = Date.now();
    return rentals.map((rental) => ({
      ...rental,
      active: rental.expiresAt.getTime() > now,
      book: books.find((book) => book.id === rental.bookId) ?? null,
    }));
  }

  async getSubscription(userId: string) {
    const subscription = await this.prisma.subscription.findUnique({ where: { userId } });
    const active = Boolean(
      subscription && subscription.status === 'ACTIVE' && subscription.periodEnd > new Date(),
    );
    return {
      subscription: subscription ? { ...subscription, active } : null,
      plans: SUBSCRIPTION_PLAN_LIST,
      aiTokenPacks: AI_TOKEN_PACK_LIST,
    };
  }

  async listProgress(userId: string) {
    return this.prisma.readingProgress.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' } });
  }

  async getProgress(userId: string, bookId: string) {
    return this.prisma.readingProgress.findUnique({
      where: { userId_bookId: { userId, bookId } },
    });
  }

  async saveProgress(userId: string, bookId: string, dto: SaveProgressDto) {
    return this.prisma.readingProgress.upsert({
      where: { userId_bookId: { userId, bookId } },
      create: { userId, bookId, position: dto.position, percent: dto.percent },
      update: { position: dto.position, percent: dto.percent },
    });
  }

  async getRatings(userId: string, bookId: string) {
    const [summary, mine] = await Promise.all([
      this.prisma.bookRating.aggregate({
        where: { bookId },
        _avg: { rating: true },
        _count: { rating: true },
      }),
      this.prisma.bookRating.findUnique({
        where: { userId_bookId: { userId, bookId } },
      }),
    ]);
    return {
      average: summary._avg.rating ?? 0,
      count: summary._count.rating,
      mine: mine?.rating ?? null,
    };
  }

  async upsertRating(userId: string, bookId: string, dto: UpsertRatingDto) {
    await this.prisma.bookRating.upsert({
      where: { userId_bookId: { userId, bookId } },
      create: { userId, bookId, rating: dto.rating },
      update: { rating: dto.rating },
    });
    return this.getRatings(userId, bookId);
  }

  async listBookComments(userId: string, bookId: string) {
    const comments = await this.prisma.bookComment.findMany({
      where: { bookId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { user: { select: { id: true, email: true, profile: { select: { name: true } } } } },
    });
    return comments.map((comment) => this.toCommentView(comment, userId));
  }

  async createBookComment(userId: string, bookId: string, dto: CreateBookCommentDto) {
    const body = dto.body.trim();
    if (!body) throw new BadRequestException('Comment text is required');
    if (MEDIA_PATTERN.test(body)) {
      throw new BadRequestException('Comments are text only. Images, GIFs and media are not allowed.');
    }
    const comment = await this.prisma.bookComment.create({
      data: { userId, bookId, body },
      include: { user: { select: { id: true, email: true, profile: { select: { name: true } } } } },
    });
    const project = await this.prisma.studioProject.findFirst({
      where: { bookId },
      select: { userId: true, title: true },
    });
    if (project && project.userId !== userId) {
      const name = comment.user.profile?.name?.trim() || comment.user.email.split('@')[0];
      const preview = body.length > 140 ? `${body.slice(0, 140)}…` : body;
      await this.notify({
        userId: project.userId,
        type: 'COMMENT',
        title: 'New comment on your book',
        body: `${name} commented on “${project.title || 'your book'}”: ${preview}`,
        link: `/book/${bookId}`,
      });
    }
    return this.toCommentView(comment, userId);
  }

  async deleteBookComment(userId: string, role: string, bookId: string, commentId: string) {
    const comment = await this.prisma.bookComment.findUnique({ where: { id: commentId } });
    if (!comment || comment.bookId !== bookId) throw new NotFoundException('Comment not found');
    const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
    if (comment.userId !== userId && !isAdmin) {
      throw new ForbiddenException('You can only delete your own comments');
    }
    await this.prisma.bookComment.delete({ where: { id: comment.id } });
    return { success: true };
  }

  private toCommentView(
    comment: {
      id: string;
      userId: string;
      body: string;
      createdAt: Date;
      user: { id: string; email: string; profile: { name: string | null } | null };
    },
    viewerId: string,
  ) {
    return {
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt,
      author: {
        id: comment.user.id,
        name: comment.user.profile?.name?.trim() || comment.user.email.split('@')[0],
      },
      mine: comment.userId === viewerId,
    };
  }

  private periodStart(period: string) {
    const now = new Date();
    if (period === 'day') return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (period === 'month') return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  }
}
