import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';
import { BookStorageService } from '../storage/book-storage.service';
import { StudioService } from '../studio/studio.service';

describe('AdminService', () => {
  const prismaMock = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    book: {
      create: jest.fn(),
    },
  };
  const storageMock = {
    store: jest.fn(),
    remove: jest.fn(),
  };
  const studioMock = {
    listForReview: jest.fn(),
    approveProject: jest.fn(),
    rejectProject: jest.fn(),
  };
  const service = new AdminService(
    prismaMock as unknown as PrismaService,
    storageMock as unknown as BookStorageService,
    studioMock as unknown as StudioService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('prevents an administrator from blocking their own account', async () => {
    await expect(
      service.setUserBlocked('admin-id', true, 'admin-id', Role.ADMIN),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('prevents a non-super-admin from blocking a super-admin', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'root-id', role: Role.SUPER_ADMIN });

    await expect(
      service.setUserBlocked('root-id', true, 'admin-id', Role.ADMIN),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('allows an administrator to block a reader account', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'reader-id', role: Role.CUSTOMER });
    prismaMock.user.update.mockResolvedValue({
      id: 'reader-id',
      email: 'reader@example.com',
      role: Role.CUSTOMER,
      isBlocked: true,
    });

    await expect(
      service.setUserBlocked('reader-id', true, 'admin-id', Role.ADMIN),
    ).resolves.toMatchObject({ id: 'reader-id', isBlocked: true });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'reader-id' },
      data: { isBlocked: true },
      select: { id: true, email: true, role: true, isBlocked: true },
    });
  });

  it('passes admin price overrides to the studio review flow', async () => {
    studioMock.approveProject.mockResolvedValue({
      bookId: 'book-1',
      priceCents: 1299,
      priceInrCents: 107900,
    });

    const result = await service.approveStudioProject('project-1', { priceCents: 1299, priceInrCents: 107900 });

    expect(studioMock.approveProject).toHaveBeenCalledWith('project-1', { priceCents: 1299, priceInrCents: 107900 });
    expect(result).toMatchObject({ bookId: 'book-1', priceCents: 1299 });
  });

  it('saves catalog details and prices as integer cents', async () => {
    storageMock.store.mockResolvedValue({
      storageKey: 'books/book.epub',
      format: 'EPUB',
      checksum: 'checksum',
    });
    prismaMock.book.create.mockResolvedValue({ id: 'book-id', priceCents: 1299 });

    await service.createBook(
      {
        title: '  A Story  ',
        author: '  An Author ',
        genre: ' Fantasy ',
        price: '12.99',
        priceInr: '1079.00',
        audiobookPrice: '18.50',
        audiobookPriceInr: '1535.50',
      },
      {
        originalname: 'story.epub',
        size: 12,
      } as Express.Multer.File,
    );

    expect(prismaMock.book.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: 'A Story',
          author: 'An Author',
          genre: 'Fantasy',
          priceCents: 1299,
          priceInrCents: 107900,
          audiobookPriceCents: 1850,
          audiobookPriceInrCents: 153550,
          currency: 'USD',
        }),
      }),
    );
  });
});
