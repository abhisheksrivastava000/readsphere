import { BooksService } from './books.service';
import { PrismaService } from '../prisma/prisma.service';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BookStorageService } from '../storage/book-storage.service';
import { BookTextService } from '../ai/book-text.service';

describe('BooksService', () => {
  let service: BooksService;

  const mockBook = {
    id: 'book-123',
    title: 'Test Book',
    author: 'Test Author',
    genre: 'Mystery',
    subtitle: null,
    description: 'A test book',
    tagline: null,
    isbn: '1234567890',
    publishedAt: null,
    priceCents: 999,
    priceInrCents: 82917,
    audiobookPriceCents: null,
    audiobookPriceInrCents: null,
    currency: 'USD',
    createdAt: new Date(),
    updatedAt: new Date(),
    files: [],
  } as any;

  const prismaMock = {
    book: {
      findUnique: jest.fn().mockImplementation(({ where: { id } }: { where: { id: string } }) => {
        if (id === mockBook.id) return Promise.resolve(mockBook);
        return Promise.resolve(null);
      }),
      findMany: jest.fn().mockImplementation((args) => {
        const result = [mockBook];
        return Promise.resolve(result);
      }),
    },
    libraryItem: {
      findUnique: jest.fn(),
    },
    rental: {
      findFirst: jest.fn(),
    },
    subscription: {
      findUnique: jest.fn(),
    },
  };
  const storageMock = {
    read: jest.fn().mockResolvedValue(Buffer.from('book file')),
  };
  const bookTextMock = {
    extract: jest.fn().mockResolvedValue([{ label: 'Chapter 1', text: 'Once upon a time there was a reader.' }]),
  };

  const prisma = prismaMock as unknown as PrismaService;

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.book.findUnique.mockImplementation(({ where: { id } }: { where: { id: string } }) => {
      if (id === mockBook.id) return Promise.resolve(mockBook);
      return Promise.resolve(null);
    });
    prismaMock.book.findMany.mockResolvedValue([mockBook]);
    prismaMock.libraryItem.findUnique.mockReset();
    prismaMock.rental.findFirst.mockReset();
    prismaMock.rental.findFirst.mockResolvedValue(null);
    prismaMock.subscription.findUnique.mockReset();
    prismaMock.subscription.findUnique.mockResolvedValue(null);
    storageMock.read.mockClear();
    bookTextMock.extract.mockReset();
    bookTextMock.extract.mockResolvedValue([{ label: 'Chapter 1', text: 'Once upon a time there was a reader.' }]);
    service = new BooksService(prisma, storageMock as unknown as BookStorageService, bookTextMock as unknown as BookTextService);
  });

  it('returns a free preview without a library entitlement', async () => {
    prismaMock.book.findUnique.mockResolvedValueOnce({
      id: mockBook.id,
      title: 'Test Book',
      files: [{ format: 'EPUB', storageKey: 'private/book.epub' }],
    });

    const preview = await service.getPreview(mockBook.id);

    expect(preview).toMatchObject({
      bookId: mockBook.id,
      title: 'Test Book',
      format: 'EPUB',
      label: 'Chapter 1',
      text: 'Once upon a time there was a reader.',
      clipped: false,
    });
    expect(storageMock.read).toHaveBeenCalledWith('private/book.epub');
    expect(bookTextMock.extract).toHaveBeenCalledWith('EPUB', expect.any(Buffer), { maxPages: 2, maxSections: 1 });
    expect(prismaMock.libraryItem.findUnique).not.toHaveBeenCalled();
  });

  it('clips a long preview at the character limit', async () => {
    prismaMock.book.findUnique.mockResolvedValueOnce({
      id: mockBook.id,
      title: 'Long Book',
      files: [{ format: 'PDF', storageKey: 'private/book.pdf' }],
    });
    bookTextMock.extract.mockResolvedValueOnce([{ label: 'Page 1', text: 'word '.repeat(2000) }]);

    const preview = await service.getPreview(mockBook.id);

    expect(preview.clipped).toBe(true);
    expect(preview.text.endsWith('…')).toBe(true);
    expect(preview.text.length).toBeLessThanOrEqual(4001);
  });

  it('rejects a book with no readable file for preview', async () => {
    prismaMock.book.findUnique.mockResolvedValueOnce({ id: mockBook.id, title: 'No File', files: [] });
    await expect(service.getPreview(mockBook.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(storageMock.read).not.toHaveBeenCalled();
  });

  it('returns a clear error when preview text cannot be extracted', async () => {
    prismaMock.book.findUnique.mockResolvedValueOnce({
      id: mockBook.id,
      title: 'Broken Book',
      files: [{ format: 'PDF', storageKey: 'private/book.pdf' }],
    });
    bookTextMock.extract.mockRejectedValueOnce(new Error('bad pdf'));
    await expect(service.getPreview(mockBook.id)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('should return a book when it exists', async () => {
    const result = await service.findOne(mockBook.id);
    expect(result).toEqual(mockBook);
    expect(prisma.book.findUnique).toHaveBeenCalledWith({
      where: { id: mockBook.id },
      select: expect.objectContaining({
        files: { select: { id: true, format: true, sizeBytes: true } },
      }),
    });
  });

  it('should throw NotFoundException when book does not exist', async () => {
    await expect(service.findOne('non-existent')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists public catalog metadata without exposing storage keys', async () => {
    await service.findAll(0, 100);

    expect(prisma.book.findMany).toHaveBeenCalledWith({
      where: { isPublished: true },
      skip: 0,
      take: 100,
      orderBy: { createdAt: 'desc' },
      select: expect.objectContaining({
        priceCents: true,
        priceInrCents: true,
        audiobookPriceCents: true,
        audiobookPriceInrCents: true,
        files: { select: { id: true, format: true, sizeBytes: true } },
      }),
    });
  });

  it('only serves a book file to a user with a library entitlement', async () => {
    prismaMock.libraryItem.findUnique.mockResolvedValue(null);
    await expect(service.getPurchasedFile(mockBook.id, 'user-1'))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(storageMock.read).not.toHaveBeenCalled();

    prismaMock.libraryItem.findUnique.mockResolvedValue({
      book: {
        title: 'Test Book',
        files: [{ format: 'PDF', storageKey: 'private/book.pdf' }],
      },
    });
    const file = await service.getPurchasedFile(mockBook.id, 'user-1');
    expect(file).toMatchObject({
      title: 'Test Book',
      format: 'PDF',
      content: Buffer.from('book file'),
    });
    expect(storageMock.read).toHaveBeenCalledWith('private/book.pdf');
  });

  it('allows reading an entitled PDF but rejects downloading it', async () => {
    prismaMock.libraryItem.findUnique.mockResolvedValue({
      book: {
        title: 'PDF Book',
        files: [{ format: 'PDF', storageKey: 'private/book.pdf' }],
      },
    });

    await expect(service.getPurchasedFile(mockBook.id, 'user-1'))
      .resolves.toMatchObject({ format: 'PDF' });
    await expect(service.getPurchasedFile(mockBook.id, 'user-1', { forDownload: true }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(storageMock.read).toHaveBeenCalledTimes(1);
  });

  it('keeps an unpublished book readable for a reader who bought it', async () => {
    prismaMock.libraryItem.findUnique.mockResolvedValue({
      book: {
        title: 'Unpublished Book',
        isPublished: false,
        files: [{ format: 'EPUB', storageKey: 'private/unpublished.epub' }],
      },
    });

    await expect(service.getPurchasedFile(mockBook.id, 'user-1'))
      .resolves.toMatchObject({ title: 'Unpublished Book', format: 'EPUB' });
    await expect(service.getPurchasedFile(mockBook.id, 'user-1', { forDownload: true }))
      .resolves.toMatchObject({ title: 'Unpublished Book', format: 'EPUB' });
  });

  it('does not give membership access to an unpublished book', async () => {
    prismaMock.libraryItem.findUnique.mockResolvedValue(null);
    prismaMock.rental.findFirst.mockResolvedValue(null);
    prismaMock.subscription.findUnique.mockResolvedValue({
      status: 'ACTIVE',
      periodEnd: new Date(Date.now() + 60_000),
    });
    prismaMock.book.findUnique.mockResolvedValue({
      ...mockBook,
      isPublished: false,
      files: [{ format: 'EPUB', storageKey: 'private/unpublished.epub' }],
    });

    await expect(service.getPurchasedFile(mockBook.id, 'user-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(storageMock.read).not.toHaveBeenCalled();
  });

  it('downloads the EPUB edition when a book has both EPUB and PDF files', async () => {
    prismaMock.libraryItem.findUnique.mockResolvedValue({
      book: {
        title: 'Multiple Formats',
        files: [
          { format: 'PDF', storageKey: 'private/book.pdf' },
          { format: 'EPUB', storageKey: 'private/book.epub' },
        ],
      },
    });

    await expect(service.getPurchasedFile(mockBook.id, 'user-1', { forDownload: true }))
      .resolves.toMatchObject({ format: 'EPUB' });
    expect(storageMock.read).toHaveBeenCalledWith('private/book.epub');
  });
});
