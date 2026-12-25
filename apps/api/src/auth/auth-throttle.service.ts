import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

@Injectable()
export class AuthThrottleService {
  private readonly buckets = new Map<string, number[]>();

  consume(key: string, limit: number, windowMs: number) {
    const now = Date.now();
    const recent = (this.buckets.get(key) ?? []).filter((time) => now - time < windowMs);
    if (recent.length >= limit) {
      this.buckets.set(key, recent);
      const retryAfter = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
      throw new HttpException(
        `Too many attempts. Try again in ${retryAfter} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now);
    this.buckets.set(key, recent);
    if (this.buckets.size > 5000) this.prune(now, windowMs);
  }

  reset() {
    this.buckets.clear();
  }

  private prune(now: number, windowMs: number) {
    for (const [key, times] of this.buckets) {
      if (!times.some((time) => now - time < windowMs)) this.buckets.delete(key);
    }
  }
}
