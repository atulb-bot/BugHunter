import * as fs from 'fs';
import * as path from 'path';

/**
 * Affiliate testing setup (PRODUCTION only): affiliate-accounts.json in the project folder
 * (Settings -> Affiliate testing on the dashboard). Never shared through zips / git.
 */
export interface AffAccount { name: string; email: string; password: string }
export interface AffiliateConfig {
  vendor: AffAccount;                 // the FlexiFunnels account that has affiliate enabled
  affiliates: AffAccount[];           // 2-3 affiliate accounts (A1, A2, A3)
  productId: string;                  // the test product (e.g. 134125)
  productName: string;                // as shown on the cards (e.g. "Ritika test")
  commissionType: 'fixed' | 'percentage';
  commission: string;                 // "100" (fixed) or "50" (%)
  price: string;                      // product price, to work out the expected commission
  cookieDuration: string;             // "1 day" | "7 days" | ...
  hardCodingExpiry: string;           // "1 day" | "7 days" | "14 days" | ...
}
export const AFF_FILE = path.resolve(__dirname, '..', 'affiliate-accounts.json');
export const AFF_STATE = path.resolve(__dirname, '..', 'state', 'affiliate-links.json');
// the vendor account that has affiliate testing enabled (Settings -> Affiliate testing overrides it)
const DEFAULT_VENDOR: AffAccount = { name: 'Vendor', email: '', password: '' }; // the login lives in affiliate-accounts.json (Settings -> Affiliate testing)
const DEFAULTS: AffiliateConfig = { vendor: { ...DEFAULT_VENDOR }, affiliates: [], productId: '', productName: '',
  commissionType: 'percentage', commission: '50', price: '1', cookieDuration: '1 day', hardCodingExpiry: '1 day' };

export function loadAffiliateConfig(): AffiliateConfig {
  let f: Partial<AffiliateConfig> = {};
  try { f = JSON.parse(fs.readFileSync(AFF_FILE, 'utf8')); } catch {}
  const fv = f.vendor && f.vendor.email && f.vendor.password ? f.vendor : DEFAULT_VENDOR; // empty in Settings -> the default vendor
  const c: AffiliateConfig = { ...DEFAULTS, ...f, vendor: { ...fv }, affiliates: (f.affiliates || []).filter((a) => a && a.email) };
  if (process.env.AFF_PRODUCT_ID) c.productId = process.env.AFF_PRODUCT_ID;
  return c;
}

/** Each affiliate's link for the product (collected by affiliate:join). */
export function loadAffiliateLinks(): Record<string, string> { try { return JSON.parse(fs.readFileSync(AFF_STATE, 'utf8')).links || {}; } catch { return {}; } }
export function saveAffiliateLinks(links: Record<string, string>, extra: Record<string, unknown> = {}) {
  fs.mkdirSync(path.dirname(AFF_STATE), { recursive: true });
  const prev = (() => { try { return JSON.parse(fs.readFileSync(AFF_STATE, 'utf8')); } catch { return {}; } })();
  fs.writeFileSync(AFF_STATE, JSON.stringify({ ...prev, ...extra, links: { ...(prev.links || {}), ...links }, at: Date.now() }, null, 2));
}

/** The commission the affiliate should get for one sale. */
export function expectedCommission(c: AffiliateConfig): number {
  const v = Number(c.commission) || 0, price = Number(c.price) || 0;
  return c.commissionType === 'fixed' ? Math.min(v, price || v) : Math.round(price * v) / 100;
}
