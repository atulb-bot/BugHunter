import { Browser, BrowserContext, Locator, Page, expect } from '@playwright/test';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { waitForManualStep } from '../utils/manual-assist';
import { payOnStripeCheckout, payWithGateway, checkoutFormBox } from '../utils/stripe-checkout';
import { AffAccount, AffiliateConfig } from '../utils/affiliate-config';
import { APP_URL } from '../utils/account-profile';
import { softFail } from '../utils/soft';

export type CookieType = 'absolute' | 'regular' | 'last';
const COOKIE_OPTION: Record<CookieType, RegExp> = { absolute: /^Absolute Hard Coding/i, regular: /^Regular Hard Coding/i, last: /^Last Cookie/i };
const APP = `${APP_URL}`;
/** AFF_SIGNUPS=auto (npm run affiliate:full-auto): new sign-ups are approved automatically, the vendor clicks nothing. */
export const AUTO_SIGNUPS = () => /^auto/i.test(process.env.AFF_SIGNUPS || '');
/** A browser with NOTHING carried over (not even the project's saved login session). */
const CLEAN = { viewport: { width: 1440, height: 900 }, storageState: { cookies: [], origins: [] } };

/** A logged-in browser for one account (vendor or affiliate) - its own clean browser, nothing saved. */
export async function loginFresh(browser: Browser, acc: AffAccount): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext(CLEAN); // no saved session, no cookies
  const page = await ctx.newPage();
  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded' });
  // already logged in as someone else? log out first
  const emailBox = page.getByRole('textbox', { name: 'Email ID' });
  if (!(await emailBox.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false))) {
    Logger.warn('AFFILIATE', 'A different account was logged in - logging out first');
    await page.getByRole('menu').first().click({ timeout: 10000 }).catch(softFail('AffiliatePage.ts:27 click { timeout: 10000 }'));
    await page.getByRole('menuitem', { name: 'Log Out' }).click({ timeout: 10000 }).catch(softFail('AffiliatePage.ts:28 click { timeout: 10000 }'));
    await ctx.clearCookies().catch(() => {});
    await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded' });
    await emailBox.waitFor({ state: 'visible', timeout: 30000 });
  }
  await emailBox.fill(acc.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(acc.password);
  await page.getByRole('button', { name: 'Login Now' }).click();
  const ok = await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 45000 }).then(() => true).catch(() => false);
  if (!ok) throw new Error(`Login failed for ${acc.email} (check affiliate-accounts.json / Settings -> Affiliate testing)`);
  const cookies = (await ctx.cookies()).length;
  Logger.info('AFFILIATE', `Clean browser for ${acc.email} (${cookies} cookies after login)`);
  await PopupHandler.dismissKnownPopups(page);
  Logger.info('AFFILIATE', `Logged in: ${acc.name} (${acc.email})`);
  return { ctx, page };
}

/** The app's own dropdown (role=listbox named by its current value) -> pick an option. */
async function pickList(page: Page, current: Locator, option: RegExp, what: string) {
  await current.click({ timeout: 10000 });
  const opt = page.getByRole('option', { name: option }).first();
  await opt.waitFor({ state: 'visible', timeout: 8000 });
  const t = ((await opt.innerText().catch(() => '')) || '').trim();
  await opt.click();
  Logger.info('AFFILIATE', `${what}: ${t}`);
  await page.waitForTimeout(500);
}
/** The dropdown that sits under a field label, e.g. "Cookie Type". */
const listUnder = (scope: Page | Locator, label: string) =>
  (scope as Page).getByRole('listbox', { name: new RegExp(label, 'i') }).or(
    (scope as Page).locator(`xpath=//*[normalize-space(text())="${label}"]/following::*[@role="listbox"][1]`)).first();

export class AffiliateVendor {
  constructor(public page: Page, private cfg: AffiliateConfig) {}

  // ---------- the current screens (each tab shows a summary + "Edit" that opens a dialog) ----------
  /** The tab's "Edit" -> the dialog with this heading. false = the older screen (no Edit button). */
  private async openEdit(heading: RegExp): Promise<boolean> {
    const p = this.page;
    const edit = p.getByRole('main').getByRole('button', { name: 'Edit', exact: true }).first();
    if (!(await edit.waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false))) return false;
    await edit.click();
    await p.getByRole('dialog').getByRole('heading', { name: heading }).first().waitFor({ state: 'visible', timeout: 15000 });
    return true;
  }
  /** The dialog's own dropdown (a button showing its value) -> pick an option. */
  private async pickInDialog(button: string, option: RegExp, what: string) {
    const p = this.page; const dlg = p.getByRole('dialog').last();
    const btn = dlg.getByRole('button', { name: button, exact: true });
    await btn.waitFor({ state: 'visible', timeout: 10000 });
    const now = ((await btn.innerText().catch(() => '')) || '').trim();
    if (option.test(now)) { Logger.info('AFFILIATE', `${what}: ${now} (already)`); return; }
    await btn.click();
    const opt = p.getByRole('option', { name: option }).first();
    await opt.waitFor({ state: 'visible', timeout: 8000 });
    const t = ((await opt.innerText().catch(() => '')) || '').trim();
    await opt.click(); await p.waitForTimeout(400);
    Logger.info('AFFILIATE', `${what}: ${t}`);
  }
  /** "1 day" / "7 days" / "365 days" / "1 year" / "0" / "never" -> the option the app shows. */
  private static duration(v: string): RegExp {
    const t = String(v || '').trim().toLowerCase();
    if (!t || /^(0|never|no expiry|none)$/.test(t)) return /^No Expiry$/i;
    const n = Number((t.match(/\d+/) || ['1'])[0]);
    if (/year/.test(t) || n === 365) return /^1 year$/i;
    return new RegExp(`^${n} days?$`, 'i');
  }
  private async saveDialog(heading: RegExp) {
    const p = this.page; const dlg = p.getByRole('dialog').last();
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(p.getByRole('dialog').getByRole('heading', { name: heading }), 'The dialog did not close after Save (a field may be invalid)').toHaveCount(0, { timeout: 20000 });
    await p.waitForTimeout(1200);
  }
  private async setCommissionDialog() {
    const p = this.page; const dlg = p.getByRole('dialog').last(); const fixed = this.cfg.commissionType === 'fixed';
    await this.pickInDialog('Commission type', fixed ? /^Fixed fee$/i : /^Percentage of the sale$/i, 'Commission type');
    const rate = dlg.getByRole('spinbutton', { name: /Commission (rate|amount)|amount|percentage/i }).first();
    await rate.waitFor({ state: 'visible', timeout: 10000 });
    await rate.fill(this.cfg.commission);
    Logger.info('AFFILIATE', `Commission: ${this.cfg.commission}${fixed ? ' (fixed)' : '%'}`);
    const renew = dlg.getByRole('button', { name: /renewal/i }).first();
    if (await renew.waitFor({ state: 'visible', timeout: 1500 }).then(() => true).catch(() => false)) {
      await renew.click(); const same = p.getByRole('option', { name: /same/i }).first();
      if (await same.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false)) await same.click(); else await p.keyboard.press('Escape');
    }
    await this.saveDialog(/^Affiliate commissions$/i);
    const summary = await p.getByRole('main').innerText().catch(() => '');
    console.log(`>>> CHECK ${summary.includes(this.cfg.commission) ? '✅' : '⚠️'} Commission saved: ${this.cfg.commission}${fixed ? ' fixed' : '%'}`);
  }
  private async setOptionsDialog(cookie: CookieType) {
    const p = this.page; const dlg = p.getByRole('dialog').last();
    await this.pickInDialog('New sign-ups', AUTO_SIGNUPS() ? /automatic/i : /^I approve each affiliate$/i, 'New sign-ups');
    const radio = { last: /^Last click/i, absolute: /^First referral, hard coded/i, regular: /^Last referral, hard coded/i }[cookie];
    await dlg.getByRole('radio', { name: radio }).check({ force: true });
    await p.waitForTimeout(600);
    const cookieDur = process.env.AFF_COOKIE_DURATION || this.cfg.cookieDuration;
    await this.pickInDialog('Cookie duration', AffiliateVendor.duration(cookieDur), 'Cookie duration');
    let expiry = '';
    if (cookie !== 'last') {
      expiry = process.env.AFF_HARDCODE_EXPIRY || this.cfg.hardCodingExpiry;
      await this.pickInDialog('Hard coding expires', AffiliateVendor.duration(expiry), 'Hard coding expires');
    }
    await this.saveDialog(/^Affiliate options$/i);
    // read the summary back: the saved setting is what the test relies on
    const summary = (await p.getByRole('main').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const label = { last: /Last click/i, absolute: /First referral/i, regular: /Last referral/i }[cookie];
    const ok = label.test(summary);
    console.log(`>>> CHECK ${ok ? '✅' : '❌'} Sale credited to: ${cookie} (${label.source}), cookie duration ${cookieDur}${expiry ? `, hard coding expires ${expiry}` : ''}`);
    expect(ok, `Affiliate options summary should say "${label.source}" after saving`).toBe(true);
    Logger.info('AFFILIATE', `✅ Options saved: ${cookie}, cookie ${cookieDur}${expiry ? `, hard coding ${expiry}` : ''}`);
  }

  /** Product -> Affiliates section (the product's left menu). */
  async openProductAffiliates() {
    const p = this.page;
    await p.goto(`${APP}/products/edit/${this.cfg.productId}?section=affiliates`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(2500);
    await PopupHandler.closeFreshChatNotifications(p).catch(() => {});
    const menu = p.getByRole('button', { name: /^\s*Affiliates\s*$/ }).first();
    if (!(await p.getByRole('button', { name: 'Affiliate Options', exact: true }).isVisible().catch(() => false)) && (await menu.isVisible().catch(() => false))) { await menu.click(); await p.waitForTimeout(2000); }
    const setup = p.getByRole('checkbox', { name: /Setup your Affiliate/i }).or(p.locator('div').filter({ hasText: /^\s*Setup your Affiliate/ }).locator('input[type="checkbox"]')).first();
    if (await setup.isVisible().catch(() => false) && !(await setup.isChecked().catch(() => true))) { await setup.check({ force: true }).catch(() => setup.click({ force: true })); await p.waitForTimeout(1500); Logger.info('AFFILIATE', 'Affiliate enabled on the product ("Setup your Affiliate")'); }
    await expect(p.getByRole('button', { name: 'Affiliate Options', exact: true })).toBeVisible({ timeout: 30000 });
  }

  /** Affiliate Commissions: type, amount (+ renewals / payout timing on the old screen) -> Save. Works on the current
   *  screen (summary + Edit -> dialog "Affiliate commissions") and on the older "Setup affiliate Commissions" one. */
  async setCommission() {
    const p = this.page;
    await p.getByRole('button', { name: 'Affiliate Commissions', exact: true }).click(); await p.waitForTimeout(1200);
    if (await this.openEdit(/^Affiliate commissions$/i)) return this.setCommissionDialog();
    // New product (no commission yet): "Set Affiliate Commission" inside main - never a broad /Setup/ match ("Quick Setup" opens onboarding)
    const setBtn = p.getByRole('main').getByRole('button', { name: 'Set Affiliate Commission', exact: true });
    if (await setBtn.waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false)) {
      await setBtn.click();
      const dlg = p.getByRole('dialog').getByRole('heading', { name: /^Affiliate commissions$/i }).first();
      if (await dlg.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) return this.setCommissionDialog();
    } else {
      await p.locator('.flex.items-start > svg').first().click().catch(softFail('AffiliatePage.ts:166 click')); // older screen
    }
    await p.getByText(/Setup affiliate Commissions/i).first().waitFor({ state: 'visible', timeout: 15000 });
    const type = this.cfg.commissionType === 'fixed' ? /^Fixed Fee$/ : /^Percentage$/;
    await pickList(p, p.getByRole('listbox', { name: /^(Fixed Fee|Percentage)$/ }).first(), type, 'Commission type');
    const amount = p.getByRole('spinbutton', { name: this.cfg.commissionType === 'fixed' ? 'Enter amount' : 'Enter percentage' }).first();
    const amountAny = p.getByRole('spinbutton', { name: /Enter (amount|percentage)/ }).first();
    await ((await amount.isVisible().catch(() => false)) ? amount : amountAny).fill(this.cfg.commission);
    Logger.info('AFFILIATE', `Commission: ${this.cfg.commission}${this.cfg.commissionType === 'fixed' ? ' (fixed)' : '%'}`);
    const renew = p.getByRole('listbox', { name: /Pay (the same|a different|no commission)/ }).first();
    if (await renew.isVisible().catch(() => false)) await pickList(p, renew, /Pay no commission on renewals/, 'Renewals');
    const paid = p.getByRole('listbox', { name: /^Instantly$/ }).first();
    if (!(await paid.isVisible().catch(() => false))) {
      const other = listUnder(p, 'How should affiliates get paid?');
      if (await other.isVisible().catch(() => false)) await pickList(p, other, /^Instantly$/, 'Paid');
    }
    const msg = p.getByRole('textbox', { name: 'Your message here' });
    if (await msg.isVisible().catch(() => false) && !(await msg.inputValue().catch(() => ''))) await msg.fill('Automation test');
    await p.getByRole('button', { name: /^\s*Save\s*$/ }).last().click();
    await p.waitForTimeout(2000);
    await expect(p.getByText(/Setup affiliate Commissions/i).first()).toBeHidden({ timeout: 15000 });
  }

  /** Affiliate Options: sign-ups (you approve), how a sale is credited, cookie duration, hard-coding expiry -> Save.
   *  Works on the current screen (summary + Edit -> dialog "Affiliate options") and on the older one. */
  async setOptions(cookie: CookieType) {
    const p = this.page;
    await p.getByRole('button', { name: 'Affiliate Options', exact: true }).click(); await p.waitForTimeout(1200);
    if (await this.openEdit(/^Affiliate options$/i)) return this.setOptionsDialog(cookie);
    const set = p.getByRole('main').getByRole('button', { name: 'Set Affiliate Options', exact: true });
    if (await set.waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false)) {
      await set.click();
      const dlg = p.getByRole('dialog').getByRole('heading', { name: /^Affiliate options$/i }).first();
      if (await dlg.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) return this.setOptionsDialog(cookie);
    } else {
      await p.locator('.flex.items-start > svg').first().click().catch(softFail('AffiliatePage.ts:201 click')); // older screen
    }
    await p.getByText(/Choose your affiliate options/i).first().waitFor({ state: 'visible', timeout: 15000 });
    const signups = p.getByRole('listbox', { name: /Allow New Sign-ups|^Manually$|^Automatically$/i }).first();
    if (await signups.isVisible().catch(() => false)) await pickList(p, signups, AUTO_SIGNUPS() ? /^Automatically$/ : /^Manually$/, 'Allow new sign-ups');
    await pickList(p, p.getByRole('listbox', { name: /Cookie Type|Hard Coding \(|^Last Cookie$/i }).first(), COOKIE_OPTION[cookie], 'Cookie type');
    const dur = listUnder(p, 'Cookie Duration');
    if (await dur.isVisible().catch(() => false)) await pickList(p, dur, new RegExp(`^${this.cfg.cookieDuration}$`), 'Cookie duration');
    if (cookie !== 'last') {
      const exp = p.getByRole('listbox', { name: /Hard Coding Expiry/i }).or(listUnder(p, 'Hard Coding Expiry')).first();
      if (await exp.isVisible().catch(() => false)) await pickList(p, exp, new RegExp(`^${this.cfg.hardCodingExpiry}$`), 'Hard coding expiry');
    }
    await p.getByRole('button', { name: /^\s*Save\s*$/ }).last().click();
    await p.waitForTimeout(2000);
    await expect(p.getByText(/Choose your affiliate options/i).first()).toBeHidden({ timeout: 15000 });
    Logger.info('AFFILIATE', `✅ Options saved: cookie = ${cookie}`);
  }

  /** Buyers Can Promote: "Pay no commission when a past buyer buys again" -> Save, then Next. */
  async setBuyersCanPromote(payNoCommissionToPastBuyers = true) {
    const p = this.page;
    await p.getByRole('button', { name: 'Buyers Can Promote', exact: true }).click(); await p.waitForTimeout(1000);
    const cb = p.getByRole('checkbox', { name: /Pay no commission when a past/i });
    if (await cb.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) {
      if ((await cb.isChecked()) !== payNoCommissionToPastBuyers) { await cb.click({ force: true }); await p.waitForTimeout(800); }
      console.log(`>>> CHECK ${(await cb.isChecked().catch(() => !payNoCommissionToPastBuyers)) === payNoCommissionToPastBuyers ? '✅' : '❌'} Repeat buyers ${payNoCommissionToPastBuyers ? 'earn NO commission' : 'earn commission'}`);
    }
    // the older screen had a Save here; the current one saves the tick by itself
    const save = p.getByRole('main').getByRole('button', { name: /^\s*Save\s*$/ }).last();
    if (await save.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false)) await save.click({ timeout: 10000 }).catch(softFail('AffiliatePage.ts:230 click { timeout: 10000 }'));
    await p.waitForTimeout(1500);
  }
  async next() { await this.page.getByRole('button', { name: /^\s*Next\s*$/ }).last().click().catch(softFail('AffiliatePage.ts:233 click')); await this.page.waitForTimeout(2000); }

  /** Affiliates -> Products -> "Get signup URL" for the test product. */
  async signupUrl(): Promise<string> {
    const p = this.page;
    await p.goto(`${APP}/affiliate/partners?activeTab=affiproducts`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
    const card = p.locator('div').filter({ hasText: new RegExp(`ID - ${this.cfg.productId}\\b`) }).filter({ has: p.getByRole('button', { name: 'Get signup URL' }) }).last();
    const btn = (await card.count()) ? card.getByRole('button', { name: 'Get signup URL' }).first() : p.getByRole('button', { name: 'Get signup URL' }).first();
    await btn.click();
    const box = p.getByRole('dialog').getByRole('textbox').or(p.locator('div').filter({ hasText: /^Affiliate Signup URL/ }).locator('input')).first();
    await box.waitFor({ state: 'visible', timeout: 15000 });
    const url = (await box.inputValue()).trim();
    await p.getByRole('button', { name: 'Close', exact: true }).click().catch(softFail('AffiliatePage.ts:245 click'));
    Logger.info('AFFILIATE', `Signup URL: ${url}`);
    return url;
  }

  private async openMyAffiliates(search: string) {
    const p = this.page;
    await p.goto(`${APP}/affiliate/partners?activeTab=myaffiliate`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
    // the box was renamed "Name, email, phone or id"; keep the old name for older screens
    const q = p.getByRole('textbox', { name: /Search by name, email, or|Name, email, phone or id/i })
      .or(p.getByPlaceholder(/Name, email, phone or id/i)).first();
    await q.waitFor({ state: 'visible', timeout: 15000 });
    // Enter applies the search (a hidden sr-only "Filter" button also exists - never click it)
    await q.fill(search); await q.press('Enter');
    await p.waitForTimeout(2500);
  }
  // partial match: long emails are shown cut short in the list
  private row(email: string) { return this.page.locator('div, tr').filter({ hasText: email }).filter({ has: this.page.getByRole('button', { name: 'Manage' }) }).last(); }

  /** The affiliate's row in My Affiliates (searched by email) and whether it still waits on the vendor. */
  private async findRow(aff: AffAccount): Promise<{ row: Locator; waiting: boolean; text: string }> {
    await this.openMyAffiliates(aff.email);
    const row = this.row(aff.email);
    await expect(row, `${aff.email} is not in My Affiliates (did the signup request go through?)`).toBeVisible({ timeout: 20000 });
    const text = ((await row.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    return { row, waiting: /\bwaiting\b/i.test(text), text };
  }

  /** My Affiliates -> the affiliate's row: "waiting" -> green ✓ -> dialog "Approve or deny this affiliate" -> tick the
   *  product -> Approve -> the row shows Approved. "Approved" already -> nothing to do. */
  async approve(aff: AffAccount): Promise<boolean> {
    const p = this.page;
    const { row, waiting } = await this.findRow(aff);
    if (!waiting) { Logger.info('AFFILIATE', `${aff.name}: nothing to approve (already approved)`); return false; }
    const tick = row.getByRole('button', { name: /^\s*(✓|✔|Approve)\s*$/i })
      .or(row.locator('[title="Approve" i], [aria-label="Approve" i], .bg-emerald-500')).first();
    await tick.waitFor({ state: 'visible', timeout: 10000 });
    await tick.click({ timeout: 10000 });
    // wait for the dialog's heading: a div/.or() match can resolve to Headless UI's hidden portal wrapper
    const dlg = p.getByRole('heading', { name: /Approve or deny this affiliate|Approve Affiliate and Products/i }).first();
    await dlg.waitFor({ state: 'visible', timeout: 15000 });
    const cb = p.getByRole('checkbox', { name: new RegExp(this.cfg.productName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first();
    if (await cb.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false) && !(await cb.isChecked().catch(() => true))) await cb.check();
    const approveBtn = p.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true })
      .or(p.getByRole('button', { name: /^\s*Approve\s*$/ })).last();
    await approveBtn.click({ timeout: 10000 });
    // the dialog can stay open after Approve ("No products to show" + Close): close it ourselves
    const heading = p.getByRole('heading', { name: /Approve or deny this affiliate|Approve Affiliate and Products/i });
    const closed = await heading.first().waitFor({ state: 'hidden', timeout: 8000 }).then(() => true).catch(() => false);
    if (!closed) await p.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click({ timeout: 10000 })
      .catch(softFail('AffiliatePage.ts approve: Close after Approve'));
    await expect(heading, 'The approve dialog did not close').toHaveCount(0, { timeout: 20000 });
    await p.waitForTimeout(1500);
    const after = await this.findRow(aff);
    expect(after.waiting, `${aff.name} still shows "waiting" after Approve (${after.text})`).toBe(false);
    Logger.info('AFFILIATE', `✅ ${aff.name} approved for "${this.cfg.productName}"`);
    return true;
  }

  /** Auto-approve products: the vendor clicks nothing - the row must already show Approved. */
  async expectAutoApproved(aff: AffAccount) {
    const { waiting, text } = await this.findRow(aff);
    expect(waiting, `auto-approve did not approve ${aff.name} (row: ${text})`).toBe(false);
    expect(/Approved/i.test(text), `auto-approve: ${aff.name}'s row does not show Approved (row: ${text})`).toBe(true);
    Logger.info('AFFILIATE', `✅ ${aff.name} approved automatically for "${this.cfg.productName}"`);
  }

  /** My Affiliates -> Manage -> the product card -> Affiliate Link (the link this affiliate shares). */
  async affiliateLink(aff: AffAccount): Promise<string> {
    const p = this.page;
    await this.openMyAffiliates(aff.email);
    await this.row(aff.email).getByRole('button', { name: 'Manage' }).click();
    await p.getByText(/Manage Products/i).first().waitFor({ state: 'visible', timeout: 15000 });
    const card = p.locator('div').filter({ hasText: new RegExp(`ID - ${this.cfg.productId}\\b`) }).last();
    await card.click({ timeout: 15000 });
    await p.getByRole('button', { name: /Affiliate Link/i }).first().click().catch(softFail('AffiliatePage.ts:315 click'));
    const box = p.locator('input[value*="ai="], input[value*="http"]').first();
    await box.waitFor({ state: 'visible', timeout: 15000 });
    const link = (await box.inputValue()).trim();
    await p.getByRole('button', { name: 'Close', exact: true }).click().catch(softFail('AffiliatePage.ts:319 click'));
    Logger.info('AFFILIATE', `${aff.name} link: ${link}`);
    return link;
  }
}

/** Affiliate side: request to promote via the signup URL, and read "My Affiliate Sales". */
export class AffiliateUser {
  constructor(public page: Page, public acc: AffAccount) {}

  /** Signup URL -> (log in) -> message + "I have clearly understood" -> Send Affiliate Request. */
  async requestToPromote(signupUrl: string): Promise<'sent' | 'already'> {
    const p = this.page;
    await p.goto(signupUrl, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
    const email = p.getByRole('textbox', { name: 'Email ID' });
    if (await email.isVisible().catch(() => false)) {
      await email.fill(this.acc.email); await p.getByRole('textbox', { name: 'Password' }).fill(this.acc.password);
      await p.getByRole('button', { name: 'Login Now' }).click(); await p.waitForTimeout(3000);
    }
    const msg = p.getByRole('textbox', { name: 'Message' });
    if (!(await msg.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false))) { Logger.info('AFFILIATE', `${this.acc.name}: no request form (already requested / approved)`); return 'already'; }
    await msg.fill('Automation test - please approve');
    await p.getByRole('checkbox', { name: /I have clearly understood/i }).check();
    await p.getByRole('button', { name: 'Send Affiliate Request' }).click(); await p.waitForTimeout(2500);
    Logger.info('AFFILIATE', `${this.acc.name}: affiliate request sent`);
    return 'sent';
  }

  /** Affiliate dashboard -> My Affiliate Sales: the row for this customer email (searching the product id). */
  async saleFor(customerEmail: string, productId: string): Promise<{ amount: string; commission: string; product: string; count: number } | null> {
    const p = this.page;
    await p.goto(`${APP}/affiliate?activeTab=affiSales`, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
    const q = p.getByRole('searchbox', { name: /Product name or id, order id/i }).or(p.getByPlaceholder(/Product name or id, order id/i)).first();
    if (productId && await q.isVisible().catch(() => false)) { await q.fill(productId); await p.getByRole('button', { name: /^\s*Search\s*$/ }).click().catch(softFail('AffiliatePage.ts:352 click')); await p.waitForTimeout(2500); }
    const rows = p.getByRole('row').filter({ has: p.getByRole('cell', { name: customerEmail, exact: true }) });
    const row = rows.first();
    if (!(await row.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false))) return null;
    const count = await rows.count().catch(() => 1);
    const cells = (await row.getByRole('cell').allInnerTexts()).map((t) => t.trim());
    const head = (await p.getByRole('columnheader').allInnerTexts().catch(() => [] as string[])).map((t) => t.trim().toLowerCase());
    const col = (re: RegExp, fb: number) => { const i = head.findIndex((h) => re.test(h)); return cells[i >= 0 ? i : fb] || ''; };
    return { product: col(/product/, 2), amount: col(/sales amount/, 3), commission: col(/commission/, 4), count };
  }
}

/**
 * A BUYER: a brand-new browser (no cookies) that clicks the affiliate links in order, then buys with a unique email.
 * The purchase is made from the last page visited. Stripe is paid automatically; Cashfree / Razorpay by you.
 */
export async function buyThroughLinks(browser: Browser, links: string[], buyer: { name: string; email: string }, keepCtx?: BrowserContext): Promise<{ ctx: BrowserContext; thanks: string }> {
  const ctx = keepCtx || await browser.newContext(CLEAN); // a brand-new customer: no cookies at all
  const page = ctx.pages()[0] || await ctx.newPage();
  for (const l of links) { await page.goto(l, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500); Logger.info('BUYER', `Visited ${l}`); }
  const cta = page.getByRole('link', { name: /enroll now|click here to get access|buy now|get access|order now|join now|get instant access/i })
    .or(page.getByRole('button', { name: /enroll now|click here to get access|buy now|get access|order now|join now/i })).first();
  if (await cta.isVisible().catch(() => false)) { await cta.click(); await page.waitForTimeout(3000); }
  const first = checkoutFormBox(page);
  if (!(await first.waitFor({ state: 'visible', timeout: 30000 }).then(() => true).catch(() => false))) {
    const ok = await waitForManualStep(page, 'Open the checkout', 'Click the buy / enroll button on this page to reach the checkout.', async () => first.isVisible());
    expect(ok, 'The checkout did not open from the affiliate page').toBe(true);
  }
  let thanks = '';
  if (await page.locator('#stripe-ref-0').count().catch(() => 0)) {
    await payOnStripeCheckout(page, buyer);
    await page.waitForTimeout(4000); thanks = page.url();
  } else {
    const gw = (await page.locator('#razorpay-ref-0').count().catch(() => 0)) ? 'razorpay' : 'cashfree';
    thanks = await payWithGateway(page, buyer, gw);
  }
  Logger.info('BUYER', `🎉 Bought as ${buyer.email} -> ${thanks}`);
  return { ctx, thanks };
}
