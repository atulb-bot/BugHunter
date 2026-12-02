import { Logger } from './logger';

/**
 * Card gateways (Stripe / Paddle) refuse a charge below their minimum: "Amount must convert to at least 50 cents".
 * ₹2 is about $0.02, so the Stripe card form never loads (validation_error "amount is lower than the currency minimum")
 * and the checkout hangs. With a FREE TRIAL the first payment is only the pre-ticked bumps, so EVERY price a test types
 * (product, subscription, bump, other-currency row, course) must clear the minimum on its own.
 *
 * Minimums (Stripe settles in USD, so each is >= $0.50 after conversion, with a margin for the exchange rate).
 * A price at or above its minimum (e.g. 50 or 100 INR, 1 USD) is NEVER changed; only a lower one is raised.
 * Cashfree / Razorpay (INR) take ₹1, so INR prices paid through them are left as they are.
 * MIN_CHARGE=off -> no change at all (a test that wants to check the low-price behaviour itself).
 */
export const MIN_CHARGE: Record<string, number> = {
  USD: 0.5, EUR: 0.5, GBP: 0.5, CAD: 1, AUD: 1, NZD: 1, SGD: 1, CHF: 0.5,
  INR: 50, AED: 2, SAR: 2, MYR: 3, BRL: 3, MXN: 10, ZAR: 10, PHP: 30, IDR: 10000, THB: 20, JPY: 100, HKD: 4,
};

/** Can this currency be charged by Stripe / Paddle in the current run? (INR through Cashfree / Razorpay: no) */
export function cardGatewayCharges(currency: string, gateway?: string): boolean {
  if ((process.env.MIN_CHARGE || '').toLowerCase() === 'off') return false;
  const c = (currency || 'INR').toUpperCase();
  const g = (gateway || '').toLowerCase();
  if (g) return /stripe|paddle/.test(g);
  // multi-currency products: INR -> Cashfree / Razorpay, the other currencies -> Stripe / Paddle
  if (process.env.PRODUCT_MULTICURRENCY === '1') return c !== 'INR';
  const kind = (process.env.PRODUCT_GATEWAY || 'stripe').toLowerCase();
  return /stripe|paddle/.test(kind) || c !== 'INR';
}

/** The price raised to the gateway minimum when it is below it; any other price comes back unchanged. */
export function atLeastMinCharge(price: string | number, currency: string, what: string, gateway?: string): string {
  const s = String(price ?? '').trim();
  const c = (currency || 'INR').toUpperCase();
  const n = Number(s);
  const min = MIN_CHARGE[c];
  if (!s || !Number.isFinite(n) || min === undefined || n >= min || !cardGatewayCharges(c, gateway)) return s;
  const raised = String(min);
  Logger.warn('PRICE', `${what}: ${c} ${s} is below the card gateway minimum (about $0.50) - using ${c} ${raised} so the Stripe form can load`);
  return raised;
}

/** Same for a list of other-currency rows. */
export function currenciesAtLeastMin<T extends { code: string; price: string }>(list: T[], what: string, gateway?: string): T[] {
  return list.map((c) => ({ ...c, price: atLeastMinCharge(c.price, c.code, `${what} (${c.code})`, gateway) }));
}
