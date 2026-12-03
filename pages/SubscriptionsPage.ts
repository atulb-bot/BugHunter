import { Page, Locator, expect } from '@playwright/test';
import { Logger } from '../utils/logger';
import { APP_URL } from '../utils/account-profile';
import { seen } from '../utils/wait';

/**
 * A product's Subscriptions section (product edit -> Subscriptions) and its "Manage Subscription" dialog, as on the app:
 *   list: counters (Active / Past due / Paused / Cancelled), table Subscriber | Billing Cycle | Status | Next Payment | Started | Manage
 *   Manage -> subscriber page (Plan, Cycles Billed, Next Invoice, Payments, Reference, Current Period) -> "Manage Subscription":
 *   Pause / Resume ("Resume on" date, up to 90 days) · Extend billing (N days) · Payment link (?renew=) · Cancel subscription.
 */
export interface SubRow { text: string; status: string; nextPayment: string; billing: string; started: string }
export interface SubDetail { status: string; plan: string; cycles: string; nextInvoice: string; period: string; subscriptionId: string; payments: string[] }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "02 Dec 2026" for a date (the app's format, India time). */
export function appDate(d: Date): string {
  const p = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value || '';
  return `${g('day')} ${g('month').slice(0, 3)} ${g('year')}`;
}
/** "02 Dec 2026" -> Date (midday, so time zones don't move the day). */
export function parseAppDate(s: string): Date | null {
  const m = s.match(/(\d{1,2})\s+([A-Z][a-z]{2})\w*\s+(\d{4})/);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[2]); if (mi < 0) return null;
  return new Date(Date.UTC(Number(m[3]), mi, Number(m[1]), 6, 30));
}
/** One billing cycle after `d` for the screen's frequency ("2 Days", "Weekly", "Monthly", ...). */
export function addCycle(d: Date, frequency: string, n = 1): Date {
  const x = new Date(d); const f = frequency.toLowerCase();
  const days = f.match(/(\d+)\s*day/)?.[1];
  if (days) x.setUTCDate(x.getUTCDate() + Number(days) * n);
  else if (/week/.test(f)) x.setUTCDate(x.getUTCDate() + 7 * n);
  else if (/quarter/.test(f)) x.setUTCMonth(x.getUTCMonth() + 3 * n);
  else if (/6 months|half/.test(f)) x.setUTCMonth(x.getUTCMonth() + 6 * n);
  else if (/year|annual/.test(f)) x.setUTCFullYear(x.getUTCFullYear() + n);
  else x.setUTCMonth(x.getUTCMonth() + n); // monthly
  return x;
}
export function addDays(d: Date, n: number): Date { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; }

export class SubscriptionsPage {
  readonly page: Page;
  constructor(page: Page) { this.page = page; }
  /** the dialog's panel: the nearest box around the "Subscription Management" heading that also holds its Close button */
  private heading(): Locator { return this.page.getByRole('heading', { name: 'Subscription Management' }).last(); }
  private dialog(): Locator { return this.heading().locator('xpath=ancestor::*[.//button[normalize-space(.)="Close"]][1]'); }

  /** Opens product `productId` -> Subscriptions. */
  async open(productId: string) {
    const p = this.page;
    await p.goto(`${APP_URL}/products/edit/${productId}?section=subscriptions`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await p.getByRole('button', { name: 'Reject All' }).click({ timeout: 3000 }).catch(() => { /* no cookie banner */ });
    await expect(p.getByRole('heading', { name: 'Subscribers' }), 'The product\'s Subscriptions section did not open').toBeVisible({ timeout: 60000 });
  }

  /** Counter on top, e.g. counter('Paused') -> 1. */
  async counter(name: 'Active subscriptions' | 'Past due' | 'Paused' | 'Cancelled'): Promise<number> {
    const b = this.page.getByRole('button', { name: new RegExp(`^\\d+\\s+${name}`) }).first();
    if (!(await seen(b, 10000))) return -1;
    return Number(((await b.innerText().catch(() => '')) || '').match(/\d+/)?.[0] ?? -1);
  }

  /** The buyer's row in the table (waits up to `ms` for it). */
  async row(email: string, ms = 60000): Promise<SubRow | null> {
    const p = this.page;
    const search = p.getByRole('textbox', { name: 'Search email or name' });
    if (await seen(search, 5000)) { await search.fill(email); await p.waitForTimeout(2000); }
    const row = p.getByRole('row').filter({ hasText: email }).first();
    if (!(await seen(row, ms))) return null;
    const cells = (await row.getByRole('cell').allInnerTexts().catch(() => [] as string[])).map((c) => c.replace(/\s+/g, ' ').trim());
    return { text: cells.join(' | '), billing: cells[1] || '', status: cells[2] || '', nextPayment: cells[3] || '', started: cells[4] || '' };
  }

  /** Manage on the buyer's row -> the subscriber page; returns what it shows. */
  async openSubscriber(email: string): Promise<SubDetail> {
    const p = this.page;
    const row = p.getByRole('row').filter({ hasText: email }).first();
    if (!(await seen(row, 5000))) await this.row(email);
    const page = p.getByRole('button', { name: 'Manage Subscription' });
    // the table re-renders after a search: let it settle, and click Manage once more if the first click was lost
    await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await p.waitForTimeout(800);
    await row.getByRole('button', { name: 'Manage' }).click({ timeout: 15000 });
    if (!(await page.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false))) {
      console.log('>>> Subscriber page not open after Manage - finding the row again and clicking once more');
      await this.row(email, 30000);
      await row.getByRole('button', { name: 'Manage' }).click({ timeout: 15000 }).catch(() => {});
    }
    await expect(page, 'The subscriber page did not open').toBeVisible({ timeout: 30000 });
    return this.detail();
  }

  /** The subscriber page: status, plan, cycles, next invoice, period, subscription id, payments. */
  async detail(): Promise<SubDetail> {
    const p = this.page; const main = p.locator('main');
    await p.waitForTimeout(1200);
    const valueAfter = async (label: string) => ((await main.getByText(label, { exact: true }).first().locator('xpath=following-sibling::*[1]').innerText({ timeout: 5000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    const status = ((await p.getByRole('button', { name: 'Manage Subscription' }).locator('xpath=preceding::*[normalize-space(.)="active" or normalize-space(.)="paused" or normalize-space(.)="cancelled" or normalize-space(.)="canceled" or normalize-space(.)="past_due" or normalize-space(.)="past due" or normalize-space(.)="trialing" or normalize-space(.)="expired"][1]').innerText({ timeout: 5000 }).catch(() => '')) || '').trim();
    const payments = (await main.getByRole('table').last().getByRole('row').allInnerTexts().catch(() => [] as string[])).slice(1).map((r) => r.replace(/\s+/g, ' ').trim());
    return { status, plan: await valueAfter('Plan'), cycles: await valueAfter('Cycles Billed'), nextInvoice: await valueAfter('Next Invoice'), period: await valueAfter('Current Period'), subscriptionId: await valueAfter('Subscription ID'), payments };
  }

  /** Opens the "Manage Subscription" dialog (from the subscriber page). */
  async openDialog() {
    const p = this.page;
    if (await this.heading().isVisible().catch(() => false)) return;
    await p.getByRole('button', { name: 'Manage Subscription' }).click({ timeout: 15000 });
    await expect(this.heading(), 'The "Subscription Management" dialog did not open').toBeVisible({ timeout: 15000 });
  }
  async closeDialog() {
    const d = this.dialog();
    if (!(await d.isVisible().catch(() => false))) return;
    await d.getByRole('button', { name: /^\s*Close\s*$/ }).last().click({ timeout: 8000 }).catch(() => this.page.keyboard.press('Escape'));
    await d.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => { /* already closed */ });
  }
  /** Clicks a dialog button and returns the app's message (and the API answer when it comes). */
  private async act(btn: Locator, apiPath: RegExp, what: string): Promise<{ ok: boolean; message: string }> {
    const p = this.page;
    const api = p.waitForResponse((r) => apiPath.test(r.url()) && r.request().method() === 'POST', { timeout: 30000 }).catch(() => null);
    await btn.click({ timeout: 10000 });
    const confirm = p.getByRole('button', { name: /^\s*(Confirm|Yes[^a-z]*)/i }).last();
    if (await seen(confirm, 1500)) await confirm.click({ timeout: 8000 });
    const res = await api;
    let message = '', ok = false;
    if (res) { const j = await res.json().catch(() => ({} as any)); ok = res.ok() && j.success !== false; message = j.message || `HTTP ${res.status()}`; }
    else message = ((await this.dialog().getByText(/paused|resumed|extended|cancel|updated|sent|error|failed/i).first().innerText({ timeout: 4000 }).catch(() => '')) || '').trim();
    Logger.info('SUBSCRIPTION', `${what}: ${ok ? '✓' : '✗'} ${message}`);
    await p.waitForTimeout(1500);
    return { ok, message };
  }

  /** Pause until `resumeOn` (date picker; the app allows tomorrow .. +90 days). */
  async pause(resumeOn: Date) {
    await this.openDialog();
    const d = this.dialog();
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(resumeOn); // yyyy-mm-dd
    await d.getByRole('textbox', { name: 'Resume on' }).fill(iso); // (no Escape here: it closes the dialog)
    const btn = d.getByRole('button', { name: 'Pause subscription' });
    await expect(btn, '"Pause subscription" stays disabled after choosing the resume date').toBeEnabled({ timeout: 5000 });
    return this.act(btn, /\/subscription\/pause/, `Pause until ${iso}`);
  }
  async resume() {
    await this.openDialog();
    return this.act(this.dialog().getByRole('button', { name: /Resume subscription/i }), /\/subscription\/resume/, 'Resume');
  }
  async extend(days: number) {
    await this.openDialog();
    const d = this.dialog();
    await d.getByRole('spinbutton').first().fill(String(days));
    return this.act(d.getByRole('button', { name: /^\s*Extend\s*$/ }), /\/subscription\/(extend|update|billing)/, `Extend billing by ${days} day(s)`);
  }
  /** The renewal checkout link (manual renewal: "Payment link"), or '' when the plan has none. */
  async renewLink(): Promise<string> {
    await this.openDialog();
    const t = ((await this.dialog().getByText(/[?&]renew=/).first().innerText({ timeout: 5000 }).catch(() => '')) || '').trim();
    return t.match(/https?:\/\/\S+/)?.[0] || '';
  }
  async cancel(reason: string, immediately = false) {
    await this.openDialog();
    const d = this.dialog();
    await d.getByRole('textbox', { name: /Reason/i }).fill(reason).catch(() => { /* optional field */ });
    if (immediately) await d.getByRole('checkbox', { name: /Revoke access immediately/i }).check({ timeout: 5000 }).catch(() => { /* not offered */ });
    return this.act(d.getByRole('button', { name: /^\s*Cancel subscription\s*$/ }), /\/subscription\/cancel/, `Cancel (${immediately ? 'now' : 'at period end'})`);
  }
  /** Back to the subscriber list. */
  async backToList() {
    await this.closeDialog();
    const back = this.page.getByRole('button', { name: 'Back to Subscribers' });
    if (await seen(back, 4000)) await back.click({ timeout: 8000 });
    await this.page.waitForTimeout(1500);
  }
}
