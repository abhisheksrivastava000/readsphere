import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';
import { BookStorageService } from '../storage/book-storage.service';
import { StudioService } from '../studio/studio.service';

describe('AdminService', () => {
  const tx = {
    comment: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    post: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    articlePurchase: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    paymentOrder: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    libraryItem: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    session: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    device: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    refreshToken: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    userProfile: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    user: { delete: jest.fn().mockResolvedValue({}) },
  };
  const prismaMock = {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
    },
    paymentOrder: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    book: {
      create: jest.fn(),
    },
    studioProject: { count: jest.fn().mockResolvedValue(0) },
    articleMedia: { findMany: jest.fn().mockResolvedValue([]) },
    story: { findMany: jest.fn().mockResolvedValue([]) },
    podcastEpisode: { findMany: jest.fn().mockResolvedValue([]) },
    audioJob: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(async (operations: unknown) => {
      if (typeof operations === 'function') return (operations as (client: typeof tx) => unknown)(tx);
      return undefined;
    }),
  };
  const auditMock = { record: jest.fn().mockResolvedValue(undefined) };
  const storageMock = {
    store: jest.fn(),
    remove: jest.fn().mockResolvedValue(undefined),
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
    auditMock as never,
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

  it('deletes a reader, removes stored files and writes an audit entry', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'reader-id', role: Role.CUSTOMER, email: 'reader@example.com' });
    prismaMock.studioProject.count.mockResolvedValue(0);
    prismaMock.articleMedia.findMany.mockResolvedValue([{ storageKey: 'space/a.png' }]);
    prismaMock.story.findMany.mockResolvedValue([{ storageKey: 'stories/s.jpg' }]);
    prismaMock.podcastEpisode.findMany.mockResolvedValue([{ storageKey: 'podcasts/e.mp3' }]);
    prismaMock.audioJob.findMany.mockResolvedValue([{ storageKey: 'audio/articles/j.mp3' }]);

    await expect(service.deleteUser('reader-id', 'admin-id', Role.ADMIN, { id: 'admin-id', email: 'admin@example.com' }))
      .resolves.toEqual({ success: true, deletedUserId: 'reader-id' });

    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'reader-id' } });
    expect(storageMock.remove).toHaveBeenCalledWith('space/a.png');
    expect(storageMock.remove).toHaveBeenCalledWith('podcasts/e.mp3');
    expect(auditMock.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'user.delete', targetId: 'reader-id' }));
  });

  it('blocks deleting a writer with published Store books', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'writer-id', role: Role.CUSTOMER, email: 'writer@example.com' });
    prismaMock.studioProject.count.mockResolvedValue(1);
    prismaMock.articleMedia.findMany.mockResolvedValue([]);
    prismaMock.story.findMany.mockResolvedValue([]);
    prismaMock.podcastEpisode.findMany.mockResolvedValue([]);
    prismaMock.audioJob.findMany.mockResolvedValue([]);

    await expect(service.deleteUser('writer-id', 'admin-id', Role.ADMIN))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.user.delete).not.toHaveBeenCalled();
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

  it('lists platform payouts with seller details and pending status', async () => {
    prismaMock.paymentOrder.findMany.mockResolvedValue([
      {
        id: 'order-1',
        sellerId: 'seller-1',
        kind: 'EBOOK',
        bookId: 'book-1',
        articleId: null,
        amountCents: 1000,
        authorEarningsCents: 900,
        platformFeeCents: 100,
        currency: 'USD',
        createdAt: new Date('2026-12-03T00:00:00Z'),
        paidAt: new Date('2026-12-03T00:05:00Z'),
        payoutMode: 'PLATFORM',
        payoutStatus: null,
        payoutMarkedAt: null,
        payoutMarkedBy: null,
        payoutNote: null,
        book: { title: 'My Book' },
        article: null,
      },
    ]);
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'seller-1', email: 'writer@example.com', profile: { name: 'Writer' } },
    ]);

    const rows = await service.listPayouts('pending');

    expect(prismaMock.paymentOrder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PAID',
          payoutMode: 'PLATFORM',
          payoutStatus: null,
        }),
      }),
    );
    expect(rows[0]).toMatchObject({
      sellerName: 'Writer',
      sellerEmail: 'writer@example.com',
      title: 'My Book',
      payoutStatus: 'PENDING',
      authorEarningsCents: 900,
    });
  });

  it('rejects an unknown payout status filter', async () => {
    await expect(service.listPayouts('nope')).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.paymentOrder.findMany).not.toHaveBeenCalled();
  });

  it('marks a platform payout as sent and records an audit event', async () => {
    prismaMock.paymentOrder.findUnique.mockResolvedValue({
      id: 'order-1',
      status: 'PAID',
      payoutMode: 'PLATFORM',
      payoutStatus: null,
      sellerId: 'seller-1',
      authorEarningsCents: 900,
      currency: 'USD',
    });
    prismaMock.paymentOrder.update.mockResolvedValue({
      id: 'order-1',
      payoutStatus: 'SENT',
      payoutNote: 'UTR 123',
    });

    const result = await service.markPayoutSent(
      'order-1',
      { note: ' UTR 123 ' },
      { id: 'admin-1', email: 'admin@example.com', ip: '1.2.3.4' },
    );

    expect(prismaMock.paymentOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-1' },
        data: expect.objectContaining({
          payoutStatus: 'SENT',
          payoutNote: 'UTR 123',
          payoutMarkedBy: 'admin@example.com',
        }),
      }),
    );
    expect(auditMock.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payout.sent',
        targetType: 'PaymentOrder',
        targetId: 'order-1',
        metadata: expect.objectContaining({ sellerId: 'seller-1', note: 'UTR 123' }),
      }),
    );
    expect(result).toMatchObject({ payoutStatus: 'SENT' });
  });

  it('blocks direct payouts and already sent payouts', async () => {
    prismaMock.paymentOrder.findUnique.mockResolvedValueOnce({
      id: 'order-2',
      status: 'PAID',
      payoutMode: 'DIRECT',
      payoutStatus: null,
      sellerId: 'seller-1',
      authorEarningsCents: 900,
      currency: 'USD',
    });
    await expect(service.markPayoutSent('order-2', {}, {})).rejects.toBeInstanceOf(BadRequestException);

    prismaMock.paymentOrder.findUnique.mockResolvedValueOnce({
      id: 'order-1',
      status: 'PAID',
      payoutMode: 'PLATFORM',
      payoutStatus: 'SENT',
      sellerId: 'seller-1',
      authorEarningsCents: 900,
      currency: 'USD',
    });
    await expect(service.markPayoutSent('order-1', {}, {})).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.paymentOrder.update).not.toHaveBeenCalled();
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
