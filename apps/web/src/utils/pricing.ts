export type SupportedCurrency = 'USD' | 'INR';

export const CURRENCIES: SupportedCurrency[] = ['USD', 'INR'];
export const USD_TO_INR_RATE = 83;

export function normalizeCurrency(value?: string | null): SupportedCurrency {
  return value === 'INR' ? 'INR' : 'USD';
}

export function convertCents(amountCents: number, from: SupportedCurrency, to: SupportedCurrency) {
  const safe = Number.isFinite(amountCents) ? Math.max(0, Math.round(amountCents)) : 0;
  if (from === to) return safe;
  return from === 'USD' ? Math.round(safe * USD_TO_INR_RATE) : Math.round(safe / USD_TO_INR_RATE);
}

export type DualCents = { USD: number; INR: number };

/** Return both USD and INR prices. Missing INR falls back to legacy currency or the fixed rate. */
export function dualCents(
  usdCents?: number | null,
  inrCents?: number | null,
  legacyCurrency?: string | null,
): DualCents {
  const safeUsd = Number.isFinite(usdCents ?? 0) ? Math.max(0, Math.round(usdCents ?? 0)) : 0;
  if (legacyCurrency === 'INR' && (inrCents === null || inrCents === undefined)) {
    return { USD: convertCents(safeUsd, 'INR', 'USD'), INR: safeUsd };
  }
  const hasInr = typeof inrCents === 'number' && Number.isFinite(inrCents) && inrCents > 0;
  return {
    USD: safeUsd,
    INR: hasInr ? Math.round(inrCents as number) : convertCents(safeUsd, 'USD', 'INR'),
  };
}

export function formatMoney(priceCents: number, currency?: string | null) {
  const code = normalizeCurrency(currency);
  const safe = Number.isFinite(priceCents) ? priceCents : 0;
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: code,
    maximumFractionDigits: safe % 100 === 0 ? 0 : 2,
  }).format(safe / 100);
}

export function formatDualMoney(usdCents: number, inrCents?: number | null, legacyCurrency?: string | null) {
  const prices = dualCents(usdCents, inrCents, legacyCurrency);
  return `${formatMoney(prices.USD, 'USD')} · ${formatMoney(prices.INR, 'INR')}`;
}
