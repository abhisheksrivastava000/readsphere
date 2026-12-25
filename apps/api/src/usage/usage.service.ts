import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type UsageCategory = 'ai' | 'audio';

const DEFAULTS: Record<UsageCategory, { minute: number; day: number }> = {
  ai: { minute: 10, day: 100 },
  audio: { minute: 3, day: 20 },
};

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_BUCKETS = 5_000;

type Bucket = { count: number; resetAt: number };

@Injectable()
export class UsageService {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly config: ConfigService) {}

  consume(userId: string, category: UsageCategory): void {
    const now = Date.now();
    const limits = this.limits(category);
    const minuteIndex = Math.floor(now / MINUTE_MS);
    const dayStart = new Date(now).setUTCHours(0, 0, 0, 0);
    const dayIndex = Math.floor(dayStart / DAY_MS);
    const checks = [
      {
        key: `${category}:${userId}:minute:${minuteIndex}`,
        limit: limits.minute,
        resetAt: (minuteIndex + 1) * MINUTE_MS,
        label: `${limits.minute} requests per minute`,
      },
      {
        key: `${category}:${userId}:day:${dayIndex}`,
        limit: limits.day,
        resetAt: dayStart + DAY_MS,
        label: `${limits.day} requests per day`,
      },
    ];

    for (const check of checks) {
      const bucket = this.buckets.get(check.key);
      if (bucket && bucket.count >= check.limit) {
        const retryAfter = Math.max(1, Math.ceil((check.resetAt - now) / 1000));
        const label = category === 'ai' ? 'AI' : 'Audio generation';
        throw new HttpException(
          `${label} usage limit reached (${check.label}). Try again in ${retryAfter} seconds.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    for (const check of checks) {
      const bucket = this.buckets.get(check.key);
      this.buckets.set(check.key, {
        count: (bucket?.count ?? 0) + 1,
        resetAt: check.resetAt,
      });
    }
    if (this.buckets.size > MAX_BUCKETS) this.prune(now);
  }

  private limits(category: UsageCategory): { minute: number; day: number } {
    const minuteKey = category === 'ai' ? 'AI_RATE_LIMIT_PER_MINUTE' : 'AUDIO_RATE_LIMIT_PER_MINUTE';
    const dayKey = category === 'ai' ? 'AI_DAILY_LIMIT' : 'AUDIO_DAILY_LIMIT';
    return {
      minute: this.positiveInt(minuteKey, DEFAULTS[category].minute),
      day: this.positiveInt(dayKey, DEFAULTS[category].day),
    };
  }

  private positiveInt(key: string, fallback: number): number {
    const parsed = Number(this.config.get<string>(key));
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }

  private prune(now: number) {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}
