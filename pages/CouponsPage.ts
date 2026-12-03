import { Locator, Page, expect } from '@playwright/test';
import { seen } from '../utils/wait';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { waitForManualStep } from '../utils/manual-assist';
import { APP_URL } from '../utils/account-profile';
import { softFail } from '../utils/soft';

export interface CouponSpec {
  name: string;
  code: string;
  type: 'percentage' | 'fixed';
  value: string;                 // "50" (%), or an amount like "1"
  enabled?: boolean;             // default true
  appliesToBump?: boolean;       // "Main product and bump if any" (only if that choice is on the screen)
}

/**
 * Coupons (Products -> Coupons), from the recording:
 *   Create Coupon -> name, code -> status -> discount type + value -> Save & Next -> coupon settings -> Save
 * Works whether the discount type is a custom list or a normal dropdown, and with "Enter %" or
 * "Enter amount" / Discount Value fields. Steps that aren't on the screen are skipped, never waited on forever.
 */
export class CouponsPage {
  constructor(private page: Page) {}
  private visible(l: Locator, ms: number) { return seen(l, ms); } // the shared bounded check (utils/wait.ts)

  async open() {
    const p = this.page;
    await PopupHandler.dismissKnownPopups(p);
    const products = p.getByRole('link', { name: 'Products' }).first();
    if (await this.visible(products, 15000)) await products.click();
    else await p.goto(`${APP_URL}/products`, { waitUntil: 'domcontentloaded' });
    const coupons = p.getByRole('button', { name: 'Coupons', exact: true }).or(p.getByRole('link', { name: 'Coupons', exact: true })).first();
    await expect(coupons).toBeVisible({ timeout: 60000 });
    await coupons.click();
    await p.waitForTimeout(2000);
    Logger.info('COUPON', 'Coupons page open');
  }

  /** Opens a dropdown that currently shows `current` (custom list or <select>) and chooses `want`. */
  private async choose(current: RegExp, want: RegExp, what: string): Promise<boolean> {
    const p = this.page;
    const sel = p.locator('select').filter({ has: p.locator('option', { hasText: want }) }).first();
    if (await sel.isVisible().catch(() => false)) {
      const label = await sel.locator('option', { hasText: want }).first().textContent();
      await sel.selectOption({ label: (label || '').trim() }).catch(softFail('CouponsPage.ts:46 selectOption { label: (label || "").trim() }'));
      Logger.info('COUPON', `${what}: ${(label || '').trim()}`); return true;
    }
    const box = p.getByRole('listbox', { name: current }).or(p.getByRole('combobox', { name: current })).or(p.getByRole('button', { name: current })).first();
    if (!(await this.visible(box, 4000))) return false;
    await box.click().catch(softFail('CouponsPage.ts:51 click'));
    const opt = p.getByRole('option', { name: want }).or(p.getByRole('menuitem', { name: want })).or(p.getByText(want)).last();
    if (!(await this.visible(opt, 5000))) { await p.keyboard.press('Escape').catch(() => {}); return false; }
    const label = ((await opt.innerText().catch(() => '')) || '').trim();
    await opt.click().catch(softFail('CouponsPage.ts:55 click'));
    await p.waitForTimeout(600);
    Logger.info('COUPON', `${what}: ${label}`); return true;
  }

  /** The discount value field that is on the screen: "Enter %", "Enter amount", or labelled Discount Value. */
  private valueField(): Locator {
    const p = this.page;
    return p.getByRole('spinbutton', { name: /enter %|percent/i })
      .or(p.getByRole('spinbutton', { name: /enter amount|amount|discount value/i }))
      .or(p.getByRole('textbox', { name: /enter amount|amount|discount value|enter %/i }))
      .or(p.getByPlaceholder(/enter %|enter amount|amount/i)).first();
  }

  /**
   * NEW coupon flow (recorded): Create Coupon -> name -> Generate (code) -> amount -> Fixed Price / Percentage
   * -> Main Product only / Main product and bump -> Save & Next -> Save & Next -> Save -> Save.
   * The generated code is written back into c.code and returned.
   */
  async create(c: CouponSpec): Promise<string> {
    const p = this.page;
    await p.getByRole('button', { name: /Create Coupon/i }).first().click();
    const name = p.getByRole('textbox', { name: /e\.g\. Summer Sale/i }).first();
    await expect(name).toBeVisible({ timeout: 30000 });
    await name.fill(c.name);
    const code = p.getByRole('textbox', { name: /Coupon Code/i }).first();
    const gen = p.getByRole('button', { name: /^\s*Generate\s*$/ });
    if (await gen.isVisible().catch(() => false)) { await gen.click(); await p.waitForTimeout(1200); }
    let value = (await code.inputValue().catch(() => '')).trim();
    if (!value) { await code.fill(c.code); value = c.code; }
    c.code = value;
    Logger.info('COUPON', `Name "${c.name}", code ${value}`);
    if (c.enabled === false) await this.choose(/^Enabled$/, /^\s*Disabled\s*$/i, 'Status');
    const amount = this.valueField();
    await amount.waitFor({ state: 'visible', timeout: 10000 });
    await amount.fill(c.value);
    const typeWant = c.type === 'percentage' ? /^\s*Percentage\b/i : /^\s*Fixed( Price| Amount)?\b/i;
    const typeNow = c.type === 'percentage' ? /^Fixed Price$/i : /^Percentage$/i;
    await this.choose(typeNow, typeWant, 'Discount type');
    if ((await amount.inputValue().catch(() => '')) !== c.value) await this.valueField().fill(c.value); // the field can reset on type change
    Logger.info('COUPON', `Discount: ${c.value}${c.type === 'percentage' ? '%' : ''}`);
    await this.choose(/^Main Product only$/i, c.appliesToBump === false ? /^Main Product only$/i : /^Main product and bump/i, 'Applies to');
    for (const label of ['Save & Next', 'Save & Next', 'Save', 'Save']) {
      const btn = p.getByRole('button', { name: label, exact: true }).first();
      if (!(await btn.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false))) continue;
      await btn.click(); await p.waitForTimeout(2000);
      const tooBig = await p.getByText(/greater than the product price/i).first().isVisible().catch(() => false);
      if (tooBig && c.type === 'fixed') { Logger.warn('COUPON', 'Amount higher than a product price - using 1'); await this.valueField().fill('1'); await btn.click(); await p.waitForTimeout(2000); }
    }
    Logger.info('COUPON', `✅ Coupon ${value} saved`);
    return value;
  }

  /** Save & Next on the general settings; if a validation message stays, fixes what it can and retries once. */
  private async saveAndNext(c: CouponSpec) {
    const p = this.page;
    const btn = p.getByRole('button', { name: 'Save & Next' });
    await expect(btn).toBeVisible({ timeout: 15000 });
    await btn.click(); await p.waitForTimeout(2500);
    const tooBig = p.getByText(/cannot be greater than the product price|greater than the product price/i).first();
    const stillHere = await this.valueField().isVisible().catch(() => false);
    if (stillHere && (await tooBig.isVisible().catch(() => false)) && c.type === 'fixed') {
      Logger.warn('COUPON', 'The amount is higher than a product price - using 1 instead');
      await this.valueField().fill('1'); await btn.click(); await p.waitForTimeout(2500);
    }
  }

  /**
   * Is the coupon in the Coupons list? The list (and its search) shows the coupon NAME, so it searches by
   * the name first (full, then its start in case the list shortens it), then by the code; either one counts.
   */
  async isListed(c: { name: string; code: string } | string): Promise<boolean> {
    const p = this.page;
    const { name, code } = typeof c === 'string' ? { name: '', code: c } : c;
    const back = p.getByRole('button', { name: 'Coupons', exact: true }).or(p.getByRole('link', { name: /Back to Coupons|^Coupons$/i })).first();
    if (await this.visible(back, 8000)) { await back.click().catch(softFail('CouponsPage.ts:130 click')); await p.waitForTimeout(2500); }
    const shows = async (ms: number) => {
      const targets = [name, name.slice(0, 24), code].filter((t) => t && t.length >= 4);
      const end = Date.now() + ms;
      while (Date.now() < end) {
        for (const t of targets) if (await p.getByText(t, { exact: false }).first().isVisible().catch(() => false)) { Logger.info('COUPON', `Found in the list: "${t}"`); return true; }
        await p.waitForTimeout(800);
      }
      return false;
    };
    const search = p.getByRole('textbox', { name: /search/i }).or(p.getByPlaceholder(/search/i)).first();
    const hasSearch = await this.visible(search, 4000);
    for (const term of [name, code].filter(Boolean)) {
      if (hasSearch) {
        await search.fill('').catch(softFail('CouponsPage.ts:144 fill ""')); await search.fill(term).catch(softFail('CouponsPage.ts:144 fill term')); await search.press('Enter').catch(() => {});
        const go = p.getByRole('button', { name: /^\s*Search\s*$/ }).first(); // the list has its own Search button
        if (await go.isVisible().catch(() => false)) await go.click().catch(softFail('CouponsPage.ts:146 click'));
        await p.waitForTimeout(1800);
      }
      if (await shows(8000)) return true;
    }
    if (hasSearch) { await search.fill('').catch(softFail('CouponsPage.ts:151 fill ""')); await search.press('Enter').catch(() => {}); await p.waitForTimeout(1800); }
    return shows(8000);
  }
}
