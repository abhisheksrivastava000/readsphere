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

  it('tracks each user and category separately', () => {
    const service = new UsageService(config);
    service.consume('user-1', 'ai');
    service.consume('user-1', 'ai');
    expect(() => service.consume('user-2', 'ai')).not.toThrow();
    expect(() => service.consume('user-1', 'audio')).not.toThrow();
  });
});
