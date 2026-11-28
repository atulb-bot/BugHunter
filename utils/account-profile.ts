import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { ME } from './my-details';

/**
 * ACCOUNT PROFILE - which FlexiFunnels account (and so which version of the app) the tests run on.
 *   user : your own account (my-details.json) - live features, OLD UI (old bumps, old gateway toggles, old coupons)
 *   test : the Test account (Settings -> Test account / affiliate-accounts.json "vendor") - NEW features:
 *          gateway search, new bump system, multi-currency, new coupon steps, affiliate testing.
 * Chosen on the dashboard (run bar: Profile) -> FF_ACCOUNT=user|test. Affiliate tests always use "test".
 */
//   whitelabel : an agency's white-label copy of FlexiFunnels on its own address (Settings -> White label /
//                whitelabel-account.json, git-ignored). Same scripts, same steps - only the address and the login differ.
export type Profile = 'user' | 'test' | 'whitelabel';
export const PROFILE: Profile = process.env.FF_ACCOUNT === 'test' ? 'test' : process.env.FF_ACCOUNT === 'whitelabel' ? 'whitelabel' : 'user';
export const isTestAccount = () => PROFILE === 'test';
export const isWhiteLabel = () => PROFILE === 'whitelabel';

const ROOT = path.resolve(__dirname, '..');
const readJson = (f: string): any => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { return {}; } };

/** The white-label app: its address (e.g. https://app.your-agency.com - "/login" is cut off) and its login. */
export function whiteLabelAccount(): { url: string; email: string; password: string } {
  const w = readJson('whitelabel-account.json');
  const url = String(process.env.WL_URL || w.url || '').trim().replace(/\/+$/, '').replace(/\/(new-)?login$/i, '');
  return { url, email: String(process.env.WL_EMAIL || w.email || '').trim(), password: String(process.env.WL_PASSWORD || w.password || '') };
}

/**
 * The address of the FlexiFunnels app this run uses - every page object opens pages from here (never a fixed address):
 * app.flexifunnels.com, or the white-label address on the White label profile.
 */
export const DEFAULT_APP_URL = 'https://app.flexifunnels.com';
export const APP_URL: string = (isWhiteLabel() && whiteLabelAccount().url) || DEFAULT_APP_URL;
export const APP_HOST: string = (() => { try { return new URL(APP_URL).host; } catch { return 'app.flexifunnels.com'; } })();
/** True for an address inside the app (not a published page, not FlexiMembership). */
export const isAppUrl = (u: string): boolean => { try { return new URL(u).host === APP_HOST; } catch { return false; } };


/** The Test account login (Settings -> Test account; the same as the affiliate "vendor"). */
export function testAccountLogin(): { email: string; password: string } | null {
  const v = (readJson('affiliate-accounts.json').vendor || {}) as { email?: string; password?: string };
  const email = process.env.TEST_ACCOUNT_EMAIL || v.email || '', password = process.env.TEST_ACCOUNT_PASSWORD || v.password || '';
  return email && password ? { email, password } : null;
}

/**
 * THE login a run uses - one place for playwright.config.ts, LoginPage and config/test-credentials.ts:
 * a one-off login from the run panel (FLEXI_EMAIL / FLEXI_PASSWORD) > the Test account login (Test profile) > my-details.json.
 */
export function loginAccount(): { email: string; password: string } {
  if (isWhiteLabel()) {
    const w = whiteLabelAccount(); // the client's login on the white-label app - never your own FlexiFunnels login
    return { email: process.env.FLEXI_EMAIL || w.email, password: process.env.FLEXI_PASSWORD || w.password };
  }
  const t = isTestAccount() ? testAccountLogin() : null;
  return {
    email: process.env.FLEXI_EMAIL || t?.email || ME.loginEmail || '',
    password: process.env.FLEXI_PASSWORD || t?.password || ME.loginPassword || '',
  };
}

/**
 * The saved login session (cookies) belongs to ONE account: its file is named after the profile + the login email.
 * Change the login in Settings -> no session for the new email -> the run logs in and saves one for it; the old account's
 * session is never loaded for the new one. Same login -> the session is reused and the login form is skipped.
 */
export function sessionFileFor(email: string): string {
  const id = crypto.createHash('sha1').update(email.trim().toLowerCase()).digest('hex').slice(0, 12);
  return path.join(ROOT, 'dashboard', '.auth', `state-${PROFILE}-${id}.json`);
}
export const STORAGE_STATE_FILE = sessionFileFor(loginAccount().email);
/** A login typed in the run panel for this run only: used, but its session is not saved. */
export const ONE_OFF_LOGIN = process.env.FF_ONE_OFF_LOGIN === '1';

/** The account (as named on Payment Integrations) to use for a gateway on the Test account. */
export type GatewayKind = 'stripe' | 'razorpay' | 'cashfree' | 'paddle';
/**
 * Gateway accounts (Settings -> Product setup -> Gateway accounts): a gateway is USED only when its account name is
 * filled in; an empty name = never searched for or switched on. Never saved yet -> Stripe "Atul_testing" + Cashfree "SB Cashfree".
 */
export function gatewayAccountName(kind: GatewayKind): string {
  if (process.env.PRODUCT_GATEWAY_ACCOUNT && (process.env.PRODUCT_GATEWAY || 'stripe').toLowerCase() === kind) return process.env.PRODUCT_GATEWAY_ACCOUNT;
  const saved = readJson('product-setup.json').gatewayAccounts as Record<string, string> | undefined;
  if (!saved) return ({ stripe: 'Atul_testing', cashfree: 'SB Cashfree', razorpay: '', paddle: '' } as Record<GatewayKind, string>)[kind];
  return String(saved[kind] || '').trim();
}
export function gatewayEnabled(kind: GatewayKind): boolean { return !!gatewayAccountName(kind); }
