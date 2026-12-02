import * as fs from 'fs';
import * as path from 'path';

/**
 * Complete product setup, done for every product the tests create (Settings -> Product setup, or product-setup.json):
 *   bumps (Digital Asset + No Delivery) -> rules (your webhook for purchase / cart abandonment / opt-ins) -> cart abandonment ON.
 * PRODUCT_FULL_SETUP=0 turns it off for one run.
 */
export interface ProductSetup {
  enabled: boolean;
  bumps: boolean;
  bumpPrice: string;
  rules: boolean;
  webhookUrl: string;          // default webhook (Google Sheets / Pabbly / Zapier) for events without their own URL
  /** a different URL per event (empty = use webhookUrl) */
  webhooks: { purchase: string; cartAbandon: string; optin: string; subscription?: string };
  /** the Google Sheet the webhooks write to (view link; readable by anyone with the link) - subscription tests read it to check events */
  sheetUrl?: string;
  /** which ACCOUNT to use per gateway (by its exact name on Payment Integrations); empty = that gateway is not used */
  gatewayAccounts: { stripe: string; razorpay: string; cashfree: string; paddle: string };
  /** for later: membership events (product purchase, manual access given, monthly subscription...) */
  membershipWebhooks?: Record<string, string>;
  triggers: { purchase: boolean; cartAbandon: boolean; optin: boolean; subscription?: boolean };
  cartAbandonment: boolean;
  /** membership courses: lessons per module (0 = what the flow asks for) and their video URLs (used in turn) */
  lessons: { count: number; urls: string[] };
}
export const SETUP_DEFAULTS: ProductSetup = { enabled: true, bumps: true, bumpPrice: '1', rules: true, webhookUrl: '', webhooks: { purchase: '', cartAbandon: '', optin: '' }, gatewayAccounts: { stripe: 'Atul_testing', razorpay: '', cashfree: 'SB Cashfree', paddle: '' },
  triggers: { purchase: true, cartAbandon: true, optin: true }, cartAbandonment: true, lessons: { count: 0, urls: [] } };

export function loadProductSetup(): ProductSetup {
  let file: Partial<ProductSetup> = {};
  try { file = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'product-setup.json'), 'utf8')); } catch {}
  const s: ProductSetup = { ...SETUP_DEFAULTS, ...file, triggers: { ...SETUP_DEFAULTS.triggers, ...(file.triggers || {}) }, webhooks: { ...SETUP_DEFAULTS.webhooks, ...(file.webhooks || {}) },
    lessons: { count: Math.max(0, Math.min(50, Number((file.lessons || {} as any).count) || 0)), urls: (((file.lessons || {} as any).urls || []) as unknown[]).map((u) => String(u).trim()).filter((u) => /^https?:\/\//.test(u)) },
    // saved once -> the saved names exactly as they are (empty = gateway NOT used); never saved -> the defaults
    gatewayAccounts: { ...SETUP_DEFAULTS.gatewayAccounts, ...((file as any).gatewayAccounts ? Object.fromEntries(Object.entries((file as any).gatewayAccounts).map(([k, v]) => [k, String(v || '').trim()])) : {}) } };
  if (process.env.PRODUCT_FULL_SETUP === '0') s.enabled = false;
  if (process.env.PRODUCT_WEBHOOK_URL) s.webhookUrl = process.env.PRODUCT_WEBHOOK_URL;
  return s;
}

/** The webhook URL for one event: its own URL, or the default one. */
export function webhookFor(s: ProductSetup, event: 'purchase' | 'cartAbandon' | 'optin' | 'subscription'): string {
  return (s.webhooks && s.webhooks[event]) || s.webhookUrl || '';
}
