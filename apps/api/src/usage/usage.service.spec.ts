import { HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UsageService } from './usage.service';

describe('UsageService', () => {
  const config = {
    get: jest.fn((key: string) => ({
      AI_RATE_LIMIT_PER_MINUTE: '2',
      AI_DAILY_LIMIT: '3',
    })[key]),
  } as unknown as ConfigService;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-25T10:00:00Z'));
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('enforces the per-minute cap and resets in a new minute', () => {
    const service = new UsageService(config);
    service.consume('user-1', 'ai');
    service.consume('user-1', 'ai');

    expect(() => service.consume('user-1', 'ai')).toThrow(HttpException);
    try {
      service.consume('user-1', 'ai');
    } catch (error) {
      expect((error as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }

    jest.setSystemTime(new Date('2026-12-25T10:01:01Z'));
    expect(() => service.consume('user-1', 'ai')).not.toThrow();
  });

  it('enforces the daily cap across minutes', () => {
    const service = new UsageService(config);
    service.consume('user-1', 'ai');
    service.consume('user-1', 'ai');
    jest.setSystemTime(new Date('2026-12-25T10:01:01Z'));
    service.consume('user-1', 'ai');

    jest.setSystemTime(new Date('2026-12-25T10:02:01Z'));
    expect(() => service.consume('user-1', 'ai')).toThrow(HttpException);
  });

  it('requires an active membership to use AI tokens', async () => {
    const prisma = { subscription: { findUnique: jest.fn().mockResolvedValue(null), updateMany: jest.fn() } };
    const service = new UsageService(config, prisma as never);

    await expect(service.consumeAiTokens('user-1')).rejects.toMatchObject({
      status: HttpStatus.PAYMENT_REQUIRED,
      message: expect.stringContaining('active membership'),
    });
    expect(prisma.subscription.updateMany).not.toHaveBeenCalled();
  });

  it('consumes one AI token on an active membership and refuses after the plan limit', async () => {
    const prisma = {
      subscription: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sub-1',
          plan: 'MONTHLY',
          status: 'ACTIVE',
          periodEnd: new Date('2027-02-01T00:00:00Z'),
          aiTokensUsed: 10,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = new UsageService(config, prisma as never);

    const result = await service.consumeAiTokens('user-1');
    expect(result).toEqual({ plan: 'MONTHLY', limit: 100, used: 11, remaining: 89 });
    expect(prisma.subscription.updateMany).toHaveBeenCalledWith({
      where: { id: 'sub-1', status: 'ACTIVE', periodEnd: { gt: expect.any(Date) }, aiTokensUsed: { lt: 100 } },
      data: { aiTokensUsed: { increment: 1 } },
    });

    prisma.subscription.findUnique.mockResolvedValueOnce({
      id: 'sub-1',
      plan: 'MONTHLY',
      status: 'ACTIVE',
      periodEnd: new Date('2027-02-01T00:00:00Z'),
      aiTokensUsed: 100,
    });
    await expect(service.consumeAiTokens('user-1')).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
      message: expect.stringContaining('used all your subscription tokens'),
    });
  });

  it('adds bought token packs to the plan limit', async () => {
    const prisma = {
      subscription: {
        findUnique: jest.fn().mockResolvedValue({
          plan: 'MONTHLY',
          status: 'ACTIVE',
          periodEnd: new Date('2027-02-01T00:00:00Z'),
          aiTokensUsed: 100,
          aiTokensBonus: 50,
        }),
      },
    };
    const service = new UsageService(config, prisma as never);
    const quota = await service.aiQuota('user-1');
    expect(quota).toMatchObject({ active: true, limit: 150, used: 100, remaining: 50 });
  });

  it('reports AI quota for a yearly membership', async () => {
    const prisma = {
      subscription: {
        findUnique: jest.fn().mockResolvedValue({
          plan: 'YEARLY',
          status: 'ACTIVE',
          periodEnd: new Date('2027-06-01T00:00:00Z'),
          aiTokensUsed: 25,
        }),
      },
    };
    const service = new UsageService(config, prisma as never);
    const quota = await service.aiQuota('user-1');
    expect(quota).toMatchObject({ active: true, plan: 'YEARLY', limit: 1500, used: 25, remaining: 1475 });
  });

  it('tracks each user and category separately', () => {
    const service = new UsageService(config);
    service.consume('user-1', 'ai');
    service.consume('user-1', 'ai');
    expect(() => service.consume('user-2', 'ai')).not.toThrow();
    expect(() => service.consume('user-1', 'audio')).not.toThrow();
  });
});
