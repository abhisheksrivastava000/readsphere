import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { BookTextService } from '../ai/book-text.service';
import {
  RENTAL_DAYS,
  amountForCurrency,
  estimateWordCount,
  normalizeCurrency,
  pricePair,
  rentalQuoteCents,
} from '../payments/pricing';

const PREVIEW_CHAR_LIMIT = 4000;

@Injectable()
export class BooksService {
  private readonly logger = new Logger(BooksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bookStorage: BookStorageService,
    private readonly bookText: BookTextService,
  ) {}

  async getPreview(bookId: string) {
    const book = await this.prisma.book.findUnique({
      where: { id: bookId },
      select: {
        id: true,
        title: true,
        isPublished: true,
        files: { select: { format: true, storageKey: true } },
      },
    });
    if (!book || book.isPublished === false) throw new NotFoundException('Book not found');
    const file = book.files.find((candidate) => ['PDF', 'EPUB'].includes(candidate.format));
    if (!file) throw new NotFoundException('This book has no preview.');
    const content = await this.bookStorage.read(file.storageKey);
    let sections: { label: string; text: string }[];
    try {
      sections = await this.bookText.extract(file.format, content, { maxPages: 2, maxSections: 1 });
    } catch (error) {
      this.logger.warn(`Could not extract preview for book ${bookId}: ${error instanceof Error ? error.message : 'unknown'}`);
      throw new BadRequestException('This book preview is not available right now.');
    }
    const full = sections.map((section) => section.text).join('\n\n').trim();
    if (!full) throw new NotFoundException('This book has no preview text.');
    const clipped = full.length > PREVIEW_CHAR_LIMIT;
    const text = clipped
      ? `${full.slice(0, PREVIEW_CHAR_LIMIT).replace(/\s+\S*$/, '').trimEnd()}…`
      : full;
    return {
      bookId: book.id,
      title: book.title,
      format: file.format,
      label: sections[0]?.label ?? '',
      text,
      clipped,
    };
  }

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
        priceInrCents: true,
        audiobookPriceCents: true,
        audiobookPriceInrCents: true,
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
      where: { isPublished: true },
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
        priceInrCents: true,
        audiobookPriceCents: true,
        audiobookPriceInrCents: true,
        currency: true,
        createdAt: true,
        files: { select: { id: true, format: true, sizeBytes: true } },
      },
    });
  }

  async getRentalQuote(bookId: string, kindRaw?: string, daysRaw?: string, currencyRaw?: string) {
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
    if (!book || book.isPublished === false || !book.files.some((file) => ['PDF', 'EPUB'].includes(file.format))) {
      throw new NotFoundException('This book is not available to rent.');
    }
    if (!['USD', 'INR'].includes(book.currency)) {
      throw new BadRequestException('This book uses an unsupported payment currency.');
    }
    const isAudio = kind === 'AUDIO';
    if (isAudio && !book.audiobookPriceCents) {
      throw new BadRequestException('This audiobook is not available to rent.');
    }
    const prices = isAudio
      ? pricePair(book.audiobookPriceCents ?? 0, book.audiobookPriceInrCents, book.currency)
      : pricePair(book.priceCents, book.priceInrCents, book.currency);
    if (prices.usdCents <= 0 || prices.inrCents <= 0) {
      throw new BadRequestException(
        isAudio ? 'This audiobook is not available to rent.' : 'This book does not have a valid rental price.',
      );
    }
    const currency = normalizeCurrency(currencyRaw ?? book.currency);
    const estimatedWords = estimateWordCount(
      book.files.reduce((sum, file) => sum + file.sizeBytes, 0),
    );
    const usdQuote = rentalQuoteCents(prices.usdCents, estimatedWords, days);
    const inrQuote = rentalQuoteCents(prices.inrCents, estimatedWords, days);
    return {
      bookId: book.id,
      kind,
      days,
      priceCents: usdQuote,
      priceInrCents: inrQuote,
      selectedPriceCents: currency === 'INR' ? inrQuote : usdQuote,
      currency,
      estimatedWords,
      capCents: Math.round(amountForCurrency(prices, currency) * 0.6),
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
        if (!book) {
          book = await this.prisma.book.findUnique({
            where: { id: bookId },
            include: { files: true },
          });
        }
        if (rental) entitled = true;
        else if (activeSubscription && book?.isPublished !== false) entitled = true;
      }
    }
    if (!entitled && !book) {
      book = await this.prisma.book.findUnique({
        where: { id: bookId },
        include: { files: true },
      });
    }
    if (!entitled && book && book.isPublished !== false && book.priceCents === 0 && book.files.length > 0) {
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
