import { Page, expect } from '@playwright/test';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { setManualCurrencyPrices, chooseCurrencyMode, chooseAutoCurrencies, CurrencyMode } from '../utils/currency-ui';
import { APP_URL } from '../utils/account-profile';
import { softFail } from '../utils/soft';
import { atLeastMinCharge } from '../utils/min-charge';
import { STARTING_BUMP_TEMPLATE, bumpTemplateSetting, nextBumpTemplate, recordBumpTemplate, markBumpTemplateMissing, bumpTemplateProgress } from '../utils/bump-templates';

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface BumpSpec {
  name: string;
  delivery: 'digital' | 'none';
  price: string;
  /** multi-currency products with Manual prices: the bump's price in each of those currencies (Manual) */
  otherCurrencies?: { code: string; price: string }[];
  /** the same "Sell in other currencies" option as the product (manual / auto-choose / auto-visitor) */
  currencyMode?: CurrencyMode;
  /** Design step template: "auto" (default) = the next unused one of the rotation (utils/bump-templates.ts),
   *  "off" = keep the app's default design, or an exact template card name. Env BUMP_TEMPLATE overrides "auto". */
  template?: 'auto' | 'off' | string;
}

/**
 * NEW bump system (recorded): Products -> Bumps -> Add Bump -> name -> "Yes, ticked" -> delivery -> Next: Pricing
 * -> price (+ other currencies for multi-currency products) -> Next: Design -> a bump template (rotating, so every
 * bump looks different) -> "Create bump" (top right). Bumps are created once, then attached to products in the
 * product's "Bump" section.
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
    // Design: a bump template (after name + price, so the template puts them into its text). Never blocks the bump:
    // if the template can't be applied the bump is created with the default design ("Create bump" is on every step).
    const template = await this.applyTemplate(b.template).catch((e) => { Logger.warn('BUMP', `Template not applied (${String(e?.message || e).split('\n')[0]}) - the bump keeps the default design`); return ''; });
    this.lastTemplate = template;
    await this.saveBump();
    if (template) recordBumpTemplate(template, b.name);
    Logger.info('BUMP', `✅ Bump created: "${b.name}" (${b.delivery === 'digital' ? 'digital asset' : 'no delivery'}, ${b.price}${b.otherCurrencies?.length ? ` + ${b.otherCurrencies.map((c) => c.code).join(', ')}` : ''}${template ? `, template "${template}"` : ''})`);
  }

  /** Products -> Bumps: is a bump with this name listed? (uses the list's search box when there is one) */
  async isListed(name: string): Promise<boolean> {
    const p = this.page;
    await p.goto(`${APP_URL}/products`, { waitUntil: 'domcontentloaded' });
    await PopupHandler.dismissKnownPopups(p);
    const tab = p.getByRole('button', { name: 'Bumps', exact: true });
    if (await tab.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) { await tab.click(); await p.waitForTimeout(1500); }
    const search = p.getByPlaceholder(/search/i).first();
    if (await search.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false)) { await search.fill(name).catch(() => {}); await p.waitForTimeout(1500); }
    return p.getByText(name, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false);
  }

  /** The template the last create() applied ('' = default design). */
  lastTemplate = '';

  /** The template card on step 3 (exact name + its type: Default / Preset / My Template). */
  private templateCard(name: string) {
    // the card's accessible name also holds its preview text, so match the exact title text inside a pressable card
    const p = this.page;
    return p.locator('button[aria-pressed]').filter({ has: p.getByText(name, { exact: true }) })
      .filter({ hasText: /(Default|Preset|My Template)\s*$/ }).first();
  }

  /**
   * Step 3 "Design": search the template, select its card, "Apply design" (or "Re-apply design" when it is already
   * the starting one), then check "Applied the <template> design". Returns the applied name ('' = skipped).
   */
  async applyTemplate(want: BumpSpec['template'] = 'auto'): Promise<string> {
    const p = this.page;
    const setting = want && want !== 'auto' ? want : bumpTemplateSetting();
    if (setting === 'off') return '';
    // the starting design: applying it freezes the page, and the bump already has it
    if (setting.toLowerCase() === STARTING_BUMP_TEMPLATE.toLowerCase()) { Logger.info('BUMP', `🎨 Template "${STARTING_BUMP_TEMPLATE}" (the starting design, kept as it is)`); return STARTING_BUMP_TEMPLATE; }
    const fixed = setting !== 'auto';
    // open the Design step ("Next: Design" on Pricing, or the "3 Design" stepper button)
    const next = p.getByRole('button', { name: 'Next: Design' });
    if (await next.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) await next.click({ timeout: 8000 });
    else await p.getByRole('button', { name: /^\s*3\s*Design\s*$/ }).first().click({ timeout: 8000 });
    const search = p.getByPlaceholder('Search templates');
    await search.waitFor({ state: 'visible', timeout: 15000 });
    const all = p.getByRole('button', { name: 'All', exact: true });
    if (await all.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false)) await all.click({ timeout: 5000 }).catch(() => {});
    const tried: string[] = [];
    for (let attempt = 0; attempt < (fixed ? 1 : 3); attempt++) {
      const name = fixed ? setting : nextBumpTemplate(tried);
      tried.push(name);
      await search.fill(name, { timeout: 5000 });
      const card = this.templateCard(name);
      if (!(await card.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false))) {
        // only "missing" when the app itself says the search found nothing (a broken locator must not empty the rotation)
        const none = await p.getByText(/\b0 templates\b|no templates|nothing found|no results/i).first().waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false);
        Logger.warn('BUMP', `Template "${name}" ${none ? 'is not on this account' : 'card not found (the search shows other cards - check the locator)'}`);
        if (!fixed && none) markBumpTemplateMissing(name);
        continue;
      }
      // the result list re-renders while the search settles: click until the card is selected and the
      // "Use <template>?" bar shows (the starting template shows no bar: it gets "Re-apply design" instead)
      // a second click on a selected card de-selects it, so click ONLY while it is not selected (aria-pressed)
      const isPressed = async () => (await card.getAttribute('aria-pressed', { timeout: 2000 }).catch(() => null)) === 'true';
      const applyBtn = p.getByRole('button', { name: /^\s*Apply design\s*$/ });
      const startedFrom = p.getByText(new RegExp(`Started from\\s+${escRe(name)}(?![\\w-])`)).first();
      let selected = false;
      await p.waitForTimeout(800); // let the filtered list settle
      for (let c = 0; c < 4 && !selected; c++) {
        if (!(await isPressed())) await card.click({ timeout: 8000 }).catch(() => {});
        for (let w = 0; w < 6 && !selected; w++) { await p.waitForTimeout(500); selected = await isPressed(); }
      }
      // templates with an image ask "Use <template> with which image?" -> "Choose from Gallery" / "Add image later"
      // instead of "Apply design": "Add image later" applies it with the template's placeholder image
      const imageLater = p.getByRole('button', { name: /^\s*Add image later\s*$/ }).or(p.getByText(/^\s*Add image later\s*$/)).first();
      const applyOrLater = applyBtn.or(imageLater).first();
      const barShown = selected && (await applyOrLater.waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false));
      const isStart = !barShown && (await startedFrom.waitFor({ state: 'visible', timeout: 1000 }).then(() => true).catch(() => false));
      // after Apply the app says "Applied the <template> design." ("Started from ..." keeps the FIRST template)
      const started = p.getByText(new RegExp(`Applied the\\s+${escRe(name)}\\s+design`)).first();
      const answerImage = async () => { if (await imageLater.waitFor({ state: 'visible', timeout: 2500 }).then(() => true).catch(() => false)) await imageLater.click({ timeout: 8000 }); };
      if (barShown) { await applyOrLater.click({ timeout: 8000 }); await answerImage(); }
      else if (isStart) {
        // already the starting template: re-apply so the bump's name + price go into its text
        await p.getByRole('button', { name: /^\s*Re-apply design\s*$/ }).click({ timeout: 8000 });
        await answerImage();
        if (!(await started.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false))) {
          await search.fill('').catch(() => {});
          // never leave a question open: it would block "Create bump"
          if (await imageLater.waitFor({ state: 'visible', timeout: 1000 }).then(() => true).catch(() => false)) throw new Error('the image question is still open after Re-apply design');
          Logger.info('BUMP', `🎨 Template "${name}" re-applied`); return name;
        }
      }
      const ok = await started.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
      const pressed = await isPressed();
      if (!ok) {
        const shot = `agent-reports/explore/bump/not-applied-${Date.now()}.png`;
        await p.screenshot({ path: shot, fullPage: true, timeout: 10000 }).catch(() => {});
        Logger.warn('BUMP', `Template step screenshot: ${shot} (selected ${selected}, Apply bar ${barShown}, starting template ${isStart})`);
      }
      await search.fill('', { timeout: 5000 }).catch(() => {});
      if (!ok) throw new Error(`"${name}" was selected${pressed ? '' : ' (card not marked selected)'} but "Applied the ${name} design" did not appear after Apply design`);
      const prog = fixed ? null : bumpTemplateProgress();
      Logger.info('BUMP', `🎨 Template "${name}" applied${prog ? ` (rotation ${prog.used}/${prog.total})` : ''}`);
      return name;
    }
    throw new Error(`no template card found (tried ${tried.join(', ')})`);
  }
}
