import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';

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

  async getPurchasedFile(
    bookId: string,
    userId: string,
    options: { forDownload?: boolean } = {},
  ) {
    const item = await this.prisma.libraryItem.findUnique({
      where: { userId_bookId: { userId, bookId } },
      include: { book: { include: { files: true } } },
    });
    if (!item) throw new NotFoundException('Purchase not found in your library.');
    const file = item.book.files.find((candidate) => options.forDownload
      ? candidate.format === 'EPUB'
      : ['PDF', 'EPUB'].includes(candidate.format));
    if (!file && options.forDownload && item.book.files.some((candidate) => candidate.format === 'PDF')) {
      throw new ForbiddenException('PDF downloads are disabled. Open this book in the reader instead.');
    }
    if (!file) throw new NotFoundException('The ebook file is unavailable.');
    const content = await this.bookStorage.read(file.storageKey);
    return {
      title: item.book.title,
      format: file.format,
      content,
    };
  }
}
