export const RENTAL_DAYS = [7, 14, 30] as const;
export const RENTAL_KINDS = ['EBOOK', 'AUDIO'] as const;

export type SubscriptionPlanId = 'MONTHLY' | 'YEARLY';

export const SUBSCRIPTION_PLANS: Record<
  SubscriptionPlanId,
  { id: SubscriptionPlanId; name: string; priceCents: number; currency: string; days: number }
> = {
  MONTHLY: { id: 'MONTHLY', name: 'Unlimited reading — Monthly', priceCents: 999, currency: 'USD', days: 30 },
  YEARLY: { id: 'YEARLY', name: 'Unlimited reading — Yearly', priceCents: 7999, currency: 'USD', days: 365 },
};

export const SUBSCRIPTION_PLAN_LIST = Object.values(SUBSCRIPTION_PLANS);

/** Estimate the word count from uploaded file size when the catalog has no word count. */
export function estimateWordCount(sizeBytes: number) {
  return Math.max(1000, Math.round(Math.max(0, sizeBytes) / 6));
}

/**
 * Length-based rental price in cents.
 * The price is capped at 60% of the full price and starts at $1.49.
 */
export function rentalQuoteCents(fullPriceCents: number, wordCount: number, days: number) {
  const multiplier = days === 7 ? 1 : days === 14 ? 1.6 : 2.5;
  const lengthPrice = Math.max(149, Math.round((wordCount / 1000) * 7 * multiplier));
  return Math.max(1, Math.min(Math.round(fullPriceCents * 0.6), lengthPrice));
}
