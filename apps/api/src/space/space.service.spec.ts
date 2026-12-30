import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { SpaceService } from './space.service';

describe('SpaceService earnings', () => {
  const prisma = {
    articlePurchase: { findMany: jest.fn() },
    paymentOrder: { findMany: jest.fn() },
  };
  const service = new SpaceService(
    prisma as unknown as PrismaService,
    {} as BookStorageService,
    {} as ConfigService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('adds paid book, audiobook and rental sales to paid post sales', async () => {
    prisma.articlePurchase.findMany.mockResolvedValue([
      {
        id: 'purchase-1',
        amountCents: 500,
        authorEarningsCents: 450,
        currency: 'USD',
        createdAt: new Date('2026-12-01T00:00:00Z'),
        article: { id: 'article-1', title: 'Paid post' },
      },
    ]);
    prisma.paymentOrder.findMany.mockResolvedValue([
      {
        id: 'order-1',
        kind: 'EBOOK',
        amountCents: 1000,
        authorEarningsCents: 900,
        currency: 'USD',
        createdAt: new Date('2026-12-03T00:00:00Z'),
        paidAt: new Date('2026-12-03T01:00:00Z'),
        book: { title: 'My Book' },
      },
      {
        id: 'order-2',
        kind: 'RENT_AUDIO',
        amountCents: 19900,
        authorEarningsCents: 17910,
        currency: 'INR',
        createdAt: new Date('2026-12-02T00:00:00Z'),
        paidAt: new Date('2026-12-02T01:00:00Z'),
        book: { title: 'Other Book' },
      },
    ]);

    const result = await service.getMyEarnings('writer-1');

    expect(prisma.paymentOrder.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        sellerId: 'writer-1',
        status: 'PAID',
        kind: { in: ['EBOOK', 'AUDIOBOOK', 'RENT_EBOOK', 'RENT_AUDIO'] },
      },
    }));
    expect(result.usd).toEqual({ totalCents: 1350, grossCents: 1500, sales: 2 });
    expect(result.inr).toEqual({ totalCents: 17910, grossCents: 19900, sales: 1 });
    expect(result.sales).toBe(3);
    expect(result.sharePercent).toBe(90);
    expect(result.recent.map((sale) => ({ title: sale.title, currency: sale.currency }))).toEqual([
      { title: 'My Book', currency: 'USD' },
      { title: 'Audiobook rental · Other Book', currency: 'INR' },
      { title: 'Paid post', currency: 'USD' },
    ]);
  });
});
