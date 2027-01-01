export const RENTAL_DAYS = [7, 14, 30] as const;
export const RENTAL_KINDS = ['EBOOK', 'AUDIO'] as const;
export const SUPPORTED_CURRENCIES = ['USD', 'INR'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];
export const USD_TO_INR_RATE = 83;

export function normalizeCurrency(value?: string | null): SupportedCurrency {
  return value === 'INR' ? 'INR' : 'USD';
}

/** Convert cents between USD and INR using the fixed catalogue rate. */
export function convertCents(amountCents: number, from: SupportedCurrency, to: SupportedCurrency) {
  const safe = Number.isFinite(amountCents) ? Math.max(0, Math.round(amountCents)) : 0;
  if (from === to) return safe;
  return from === 'USD' ? Math.round(safe * USD_TO_INR_RATE) : Math.round(safe / USD_TO_INR_RATE);
}

export type DualCents = { usdCents: number; inrCents: number };

/** Return both USD and INR prices. Missing INR falls back to the legacy currency or the fixed rate. */
export function pricePair(
  usdCents: number,
  inrCents: number | null | undefined,
  legacyCurrency?: string | null,
): DualCents {
  const safeUsd = Number.isFinite(usdCents) ? Math.max(0, Math.round(usdCents)) : 0;
  if (legacyCurrency === 'INR' && (inrCents === null || inrCents === undefined)) {
    return { usdCents: convertCents(safeUsd, 'INR', 'USD'), inrCents: safeUsd };
  }
  const hasInr = typeof inrCents === 'number' && Number.isFinite(inrCents) && inrCents > 0;
  return {
    usdCents: safeUsd,
    inrCents: hasInr ? Math.round(inrCents as number) : convertCents(safeUsd, 'USD', 'INR'),
  };
}

export function amountForCurrency(prices: DualCents, currency?: string | null) {
  return normalizeCurrency(currency) === 'INR' ? prices.inrCents : prices.usdCents;
}

/** Merge a partial USD/INR price update with existing values. */
export function mergeDualCents(input: {
  usdCents?: number;
  inrCents?: number | null;
  existingUsdCents?: number;
  existingInrCents?: number | null;
  legacyCurrency?: string | null;
}): DualCents {
  const existing = pricePair(
    input.existingUsdCents ?? 0,
    input.existingInrCents,
    input.legacyCurrency,
  );
  const hasUsd = input.usdCents !== undefined;
  const hasInr = input.inrCents !== undefined && input.inrCents !== null;
  if (!hasUsd && !hasInr) return existing;
  if (hasUsd && !hasInr) {
    const usd = Math.max(0, Math.round(input.usdCents as number));
    if (input.legacyCurrency === 'INR' && existing.inrCents === usd) return existing;
    return { usdCents: usd, inrCents: convertCents(usd, 'USD', 'INR') };
  }
  if (!hasUsd && hasInr) {
    const inr = Math.max(0, Math.round(input.inrCents as number));
    return {
      usdCents: existing.usdCents > 0 ? existing.usdCents : convertCents(inr, 'INR', 'USD'),
      inrCents: inr,
    };
  }
  return {
    usdCents: Math.max(0, Math.round(input.usdCents as number)),
    inrCents: Math.max(0, Math.round(input.inrCents as number)),
  };
}

export type SubscriptionPlanId = 'MONTHLY' | 'YEARLY';

export const SUBSCRIPTION_PLANS: Record<
  SubscriptionPlanId,
  { id: SubscriptionPlanId; name: string; priceCents: number; priceInrCents: number; currency: string; days: number; aiTokens: number }
> = {
  MONTHLY: { id: 'MONTHLY', name: 'Unlimited reading — Monthly', priceCents: 999, priceInrCents: 29900, currency: 'USD', days: 30, aiTokens: 100 },
  YEARLY: { id: 'YEARLY', name: 'Unlimited reading — Yearly', priceCents: 7999, priceInrCents: 199900, currency: 'USD', days: 365, aiTokens: 1500 },
};

/** AI tokens a membership plan allows in one membership period. */
export function aiTokensForPlan(plan: string) {
  return SUBSCRIPTION_PLANS[plan as SubscriptionPlanId]?.aiTokens ?? SUBSCRIPTION_PLANS.MONTHLY.aiTokens;
}

export const SUBSCRIPTION_PLAN_LIST = Object.values(SUBSCRIPTION_PLANS);

export type AiTokenPackId = 'TOKENS_50' | 'TOKENS_250';

export const AI_TOKEN_PACKS: Record<
  AiTokenPackId,
  { id: AiTokenPackId; name: string; aiTokens: number; priceCents: number; priceInrCents: number; currency: string }
> = {
  TOKENS_50: { id: 'TOKENS_50', name: '50 AI tokens', aiTokens: 50, priceCents: 299, priceInrCents: 14900, currency: 'USD' },
  TOKENS_250: { id: 'TOKENS_250', name: '250 AI tokens', aiTokens: 250, priceCents: 999, priceInrCents: 49900, currency: 'USD' },
};

export const AI_TOKEN_PACK_LIST = Object.values(AI_TOKEN_PACKS);

export const AUTHOR_SHARE_PERCENT = 90;
export const PLATFORM_FEE_PERCENT = 100 - AUTHOR_SHARE_PERCENT;

/** Writer share of each paid article or book sale, rounded to the nearest cent. */
export function authorEarningsCents(amountCents: number) {
  return Math.round((Math.max(0, amountCents) * AUTHOR_SHARE_PERCENT) / 100);
}

/** App cut of each sale. */
export function platformFeeCents(amountCents: number) {
  return Math.max(0, amountCents) - authorEarningsCents(amountCents);
}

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
