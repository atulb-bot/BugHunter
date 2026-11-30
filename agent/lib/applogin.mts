/**
 * Logging in to the FlexiFunnels app for read-only agent tools (explore, discover) - the same account and the same saved
 * session file as the test runs (utils/account-profile.ts), so a login here is reused by the next run and vice versa.
 * The login itself is never printed or sent to a model.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Browser } from '@playwright/test';
import { ROOT } from './env.mts';

export type Profile = 'user' | 'test' | 'whitelabel';
const readJson = (f: string): Record<string, unknown> => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch { return {}; } };

export function appUrlFor(profile: Profile): string {
  if (profile === 'whitelabel') {
    const u = String(process.env.WL_URL || readJson('whitelabel-account.json').url || '').trim().replace(/\/+$/, '').replace(/\/(new-)?login$/i, '');
    if (!u) throw new Error('No white-label address saved (Settings -> White label).');
    return u;
  }
  return 'https://app.flexifunnels.com';
}
/** The login this profile uses (same order as loginAccount()). */
export function loginFor(profile: Profile): { email: string; password: string } | null {
  // the same override the test runs use (utils/account-profile.ts): CI, one-off runs
  if (process.env.FLEXI_EMAIL && process.env.FLEXI_PASSWORD) return { email: process.env.FLEXI_EMAIL, password: process.env.FLEXI_PASSWORD };
  if (profile === 'whitelabel') { const w = readJson('whitelabel-account.json'); return w.email && w.password ? { email: String(w.email), password: String(w.password) } : null; }
  if (profile === 'test') { const v = (readJson('affiliate-accounts.json').vendor || {}) as Record<string, string>; if (v.email && v.password) return { email: v.email, password: v.password }; }
  const m = readJson('my-details.json'); return m.loginEmail && m.loginPassword ? { email: String(m.loginEmail), password: String(m.loginPassword) } : null;
}
export function sessionFileFor(profile: Profile, email: string): string {
  const id = crypto.createHash('sha1').update(email.trim().toLowerCase()).digest('hex').slice(0, 12);
  return path.join(ROOT, 'dashboard', '.auth', `state-${profile}-${id}.json`);
}
/** The saved session of this profile's current login (or the newest one of the profile). */
export function savedSession(profile: Profile): string | null {
  const acc = loginFor(profile); const own = acc ? sessionFileFor(profile, acc.email) : '';
  if (own && fs.existsSync(own)) return own;
  const dir = path.join(ROOT, 'dashboard', '.auth');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith(`state-${profile}-`) && f.endsWith('.json')) : [];
  files.sort((x, y) => fs.statSync(path.join(dir, y)).mtimeMs - fs.statSync(path.join(dir, x)).mtimeMs);
  return files[0] ? path.join(dir, files[0]) : null;
}
/** Log in on the app's login page and save the session where the test runs look for it. Returns the session file or null. */
export async function logIn(browser: Browser, profile: Profile): Promise<string | null> {
  const acc = loginFor(profile); if (!acc) return null;
  const base = appUrlFor(profile);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage();
  try {
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.getByRole('textbox', { name: 'Email ID' }).fill(acc.email, { timeout: 15000 });
    await page.getByRole('textbox', { name: 'Password' }).fill(acc.password, { timeout: 10000 });
    await page.getByRole('button', { name: 'Login Now' }).click({ timeout: 10000 });
    const ok = await page.getByRole('link', { name: 'Projects' }).first().waitFor({ state: 'visible', timeout: 40000 }).then(() => true).catch(() => false);
    if (!ok) return null;
    const file = sessionFileFor(profile, acc.email); fs.mkdirSync(path.dirname(file), { recursive: true });
    await ctx.storageState({ path: file });
    return file;
  } catch { return null; } finally { await ctx.close(); }
}
