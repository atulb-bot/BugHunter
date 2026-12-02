import { Page, expect } from '@playwright/test';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { setManualCurrencyPrices, chooseCurrencyMode, chooseAutoCurrencies, CurrencyMode } from '../utils/currency-ui';
import { APP_URL } from '../utils/account-profile';
import { softFail } from '../utils/soft';
import { atLeastMinCharge } from '../utils/min-charge';

export interface BumpSpec {
  name: string;
  delivery: 'digital' | 'none';
  price: string;
  /** multi-currency products with Manual prices: the bump's price in each of those currencies (Manual) */
  otherCurrencies?: { code: string; price: string }[];
  /** the same "Sell in other currencies" option as the product (manual / auto-choose / auto-visitor) */
  currencyMode?: CurrencyMode;
}

/**
 * NEW bump system (recorded): Products -> Bumps -> Add Bump -> name -> "Yes, ticked" -> delivery -> Next: Pricing
 * -> price (+ other currencies for multi-currency products) -> "Create bump" (top right; no design / content needed).
 * Bumps are created once, then attached to products in the product's "Bump" section.
 */
export class BumpsPage {
  constructor(private page: Page) {}

  /** "Create bump" (top right) -> confirm it was created (the page leaves "Add bump"); otherwise ask you. */
  private async saveBump(): Promise<void> {
    const p = this.page;
    const btn = p.getByRole('button', { name: /^\s*(Create bump|Save bump)\s*$/ }).first();
    await btn.waitFor({ state: 'visible', timeout: 15000 });
    await btn.click({ timeout: 8000 });
    const left = await p.waitForURL((u) => !/\/bumps\/create/.test(u.pathname), { timeout: 20000 }).then(() => true).catch(() => false);
    if (!left) {
      const err = ((await p.locator('[class*="error" i], [role="alert"]').first().innerText().catch(() => '')) || '').trim();
      Logger.warn('BUMP', `The bump was not created yet${err ? `: ${err}` : ''}`);
      const { waitForManualStep } = await import('../utils/manual-assist');
      await waitForManualStep(p, 'Create the bump', `The bump could not be created automatically${err ? ` (${err})` : ''}. Fix it on this screen and press "Create bump", then press Continue.`,
        async () => !/\/bumps\/create/.test(new URL(p.url()).pathname));
    }
  }

  async create(b: BumpSpec): Promise<void> {
    const p = this.page;
    await p.goto(`${APP_URL}/products`, { waitUntil: 'domcontentloaded' });
    await PopupHandler.dismissKnownPopups(p);
    const tab = p.getByRole('button', { name: 'Bumps', exact: true });
    if (await tab.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) { await tab.click(); await p.waitForTimeout(1500); }
    const add = p.getByRole('link', { name: 'Add Bump' }).or(p.getByRole('button', { name: 'Add Bump' })).first();
    if (await add.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) await add.click();
    else await p.goto(`${APP_URL}/products/bumps/create`, { waitUntil: 'domcontentloaded' });
    const name = p.getByRole('textbox', { name: 'Bump name' });
    await expect(name).toBeVisible({ timeout: 30000 });
    await name.fill(b.name, { timeout: 8000 });
    await p.getByRole('button', { name: /^Yes, ticked/ }).click({ timeout: 8000 }).catch(softFail('BumpsPage.ts:54 click { timeout: 8000 }'));
    if (b.delivery === 'digital') {
      await p.getByRole('button', { name: /^Digital asset/ }).click({ timeout: 10000 });
      await p.waitForTimeout(1500);
      // the asset dropdown (recorded: "Search" box -> an asset option). Open it if its search box isn't showing yet.
      let search = p.getByRole('textbox', { name: 'Search' }).last();
      if (!(await search.isVisible().catch(() => false))) {
        const trig = p.getByRole('combobox').or(p.getByRole('listbox')).or(p.getByRole('button', { name: /select.*asset|choose.*asset|digital asset\b(?!.*send)/i })).or(p.getByText(/select (a |your )?(digital )?asset/i)).last();
        if (await trig.isVisible().catch(() => false)) { await trig.click(); await p.waitForTimeout(800); }
        search = p.getByRole('textbox', { name: 'Search' }).last();
      }
      if (await search.isVisible().catch(() => false)) await search.click();
      const opts = p.getByRole('option').filter({ hasNotText: /^\s*(select|search|no (results|assets))/i });
      let ready = await opts.first().waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
      if (!ready && (await search.isVisible().catch(() => false))) { await search.fill('a'); ready = await opts.first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false); }
      if (!ready) {
        const { waitForManualStep } = await import('../utils/manual-assist');
        await waitForManualStep(p, 'Choose a digital asset', 'Pick a digital asset for this bump in the dropdown, then press Continue.');
      } else {
        const n = await opts.count();
        const pick = opts.nth(n > 1 ? 1 : 0);
        const name = ((await pick.innerText().catch(() => '')) || '').trim();
        await pick.click();
        await p.waitForTimeout(1000);
        const shown = await p.getByText(name, { exact: false }).first().isVisible().catch(() => false);
        Logger.info('BUMP', `Digital asset: ${name}${shown ? '' : ' (could not confirm it is selected)'}`);
      }
    } else {
      await p.getByRole('button', { name: /^No delivery/ }).click({ timeout: 10000 });
    }
    await p.getByRole('button', { name: 'Next: Pricing' }).click({ timeout: 10000 });
    const price = p.getByRole('spinbutton', { name: 'Price' }).or(p.getByRole('textbox', { name: /^Price$/ })).first();
    await expect(price).toBeVisible({ timeout: 15000 });
    // with a free trial the first payment is only the bumps: each must clear the card gateway minimum by itself
    b = { ...b, price: atLeastMinCharge(b.price, process.env.PRODUCT_BASE_CURRENCY || 'INR', `Bump "${b.name}" price`) };
    await price.fill(b.price, { timeout: 8000 });
    // "Sell in other currencies" of the bump: the same option as its product (only for multi-currency products)
    if (b.currencyMode && b.currencyMode !== 'manual' && (process.env.PRODUCT_BASE_CURRENCY || 'INR').toUpperCase() !== 'USD') {
      Logger.warn('BUMP', 'Automatic conversion only applies to USD products - this bump uses Manual prices');
      b = { ...b, currencyMode: 'manual' };
    }
    if (b.currencyMode === 'auto-visitor') await chooseCurrencyMode(p, 'auto-visitor');
    else if (b.currencyMode === 'auto-choose') { await chooseCurrencyMode(p, 'auto-choose'); await chooseAutoCurrencies(p, (b.otherCurrencies || []).map((c) => c.code)); }
    else if (b.otherCurrencies?.length) { await chooseCurrencyMode(p, 'manual'); await setManualCurrencyPrices(p, b.otherCurrencies); }
    // no design / content needed: "Create bump" (top right, there on every step)
    await this.saveBump();
    Logger.info('BUMP', `✅ Bump created: "${b.name}" (${b.delivery === 'digital' ? 'digital asset' : 'no delivery'}, ${b.price}${b.otherCurrencies?.length ? ` + ${b.otherCurrencies.map((c) => c.code).join(', ')}` : ''})`);
  }
}
