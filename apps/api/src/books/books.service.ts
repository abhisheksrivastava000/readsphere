import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { RENTAL_DAYS, estimateWordCount, rentalQuoteCents } from '../payments/pricing';

@Injectable()
export class BooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookStorage: BookStorageService,
  ) {}

  async findOne(id: string) {
    const book = await this.prisma.book.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        author: true,
        genre: true,
        subtitle: true,
        description: true,
        tagline: true,
        isbn: true,
        publishedAt: true,
        priceCents: true,
        audiobookPriceCents: true,
        currency: true,
        createdAt: true,
        files: { select: { id: true, format: true, sizeBytes: true } },
      },
    });
    if (!book) {
      throw new NotFoundException('Book not found');
    }
    return book;
  }

  async findAll(skip = 0, take = 50) {
    return this.prisma.book.findMany({
      skip: Math.max(0, skip),
      take: Math.min(100, Math.max(1, take)),
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        author: true,
        genre: true,
        subtitle: true,
        description: true,
        tagline: true,
        isbn: true,
        publishedAt: true,
        priceCents: true,
        audiobookPriceCents: true,
        currency: true,
        createdAt: true,
        files: { select: { id: true, format: true, sizeBytes: true } },
      },
    });
  }

  async getRentalQuote(bookId: string, kindRaw?: string, daysRaw?: string) {
    if (kindRaw && kindRaw !== 'EBOOK' && kindRaw !== 'AUDIO') {
      throw new BadRequestException('Rental kind must be EBOOK or AUDIO.');
    }
    const kind = kindRaw === 'AUDIO' ? 'AUDIO' : 'EBOOK';
    const days = Number(daysRaw ?? 7);
    if (!RENTAL_DAYS.includes(days as (typeof RENTAL_DAYS)[number])) {
      throw new BadRequestException('Rental period must be 7, 14 or 30 days.');
    }
    const book = await this.prisma.book.findUnique({
      where: { id: bookId },
      include: { files: { select: { format: true, sizeBytes: true } } },
    });
    if (!book || !book.files.some((file) => ['PDF', 'EPUB'].includes(file.format))) {
      throw new NotFoundException('This book is not available to rent.');
    }
    const fullPrice = kind === 'AUDIO' ? book.audiobookPriceCents : book.priceCents;
    if (!fullPrice || fullPrice <= 0) {
      throw new BadRequestException(
        kind === 'AUDIO' ? 'This audiobook is not available to rent.' : 'This book does not have a valid rental price.',
      );
    }
    if (!['USD', 'INR'].includes(book.currency)) {
      throw new BadRequestException('This book uses an unsupported payment currency.');
    }
    const estimatedWords = estimateWordCount(
      book.files.reduce((sum, file) => sum + file.sizeBytes, 0),
    );
    return {
      bookId: book.id,
      kind,
      days,
      priceCents: rentalQuoteCents(fullPrice, estimatedWords, days),
      currency: book.currency,
      estimatedWords,
      capCents: Math.round(fullPrice * 0.6),
    };
  }

  async getPurchasedFile(
    bookId: string,
    userId: string,
    options: { forDownload?: boolean } = {},
  ) {
    const item = await this.prisma.libraryItem.findUnique({
      where: { userId_bookId: { userId, bookId } },
      include: { book: { include: { files: true } } },
    });
    const ownsEbook = Boolean(item && item.hasEbook !== false);
    const ownsAudio = Boolean(item?.hasAudio);
    if (options.forDownload) {
      if (!item || !ownsEbook) {
        if (item && item.book.files.some((candidate) => candidate.format === 'PDF')) {
          throw new ForbiddenException('PDF downloads are disabled. Open this book in the reader instead.');
        }
        throw new NotFoundException('Purchase not found in your library.');
      }
      const file = item.book.files.find((candidate) => candidate.format === 'EPUB');
      if (!file && item.book.files.some((candidate) => candidate.format === 'PDF')) {
        throw new ForbiddenException('PDF downloads are disabled. Open this book in the reader instead.');
      }
      if (!file) throw new NotFoundException('The ebook file is unavailable.');
      const content = await this.bookStorage.read(file.storageKey);
      return { title: item.book.title, format: file.format, content };
    }

    type EntitledBook = NonNullable<typeof item>['book'];
    let book: EntitledBook | null = item?.book ?? null;
    let entitled = ownsEbook || ownsAudio;
    if (!entitled) {
      const now = new Date();
      const [rental, subscription] = await Promise.all([
        this.prisma.rental.findFirst({
          where: { userId, bookId, expiresAt: { gt: now } },
          select: { id: true },
        }),
        this.prisma.subscription.findUnique({ where: { userId } }),
      ]);
      const activeSubscription = Boolean(
        subscription && subscription.status === 'ACTIVE' && subscription.periodEnd > now,
      );
      if (rental || activeSubscription) {
        entitled = true;
        if (!book) {
          book = await this.prisma.book.findUnique({
            where: { id: bookId },
            include: { files: true },
          });
        }
      }
    }
    if (!entitled && !book) {
      book = await this.prisma.book.findUnique({
        where: { id: bookId },
        include: { files: true },
      });
    }
    if (!entitled && book && book.priceCents === 0 && book.files.length > 0) {
      entitled = true;
    }
    if (!entitled || !book) {
      throw new NotFoundException('Purchase or active rental not found in your library.');
    }
    const file = book.files.find((candidate) => ['PDF', 'EPUB'].includes(candidate.format));
    if (!file) throw new NotFoundException('The ebook file is unavailable.');
    const content = await this.bookStorage.read(file.storageKey);
    return {
      title: book.title,
      format: file.format,
      content,
    };
  }
}
