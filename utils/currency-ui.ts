import { Locator, Page } from '@playwright/test';
import { Logger } from './logger';
import { waitForManualStep } from './manual-assist';
import { seen } from './wait';
import { softFail } from './soft';
import { currenciesAtLeastMin } from './min-charge';

/**
 * Other-currency prices (product price AND bump pricing). Each currency is a ROW holding a currency dropdown
 * (e.g. "UAE Dirham (AED)", or empty for a new row) + a price box. For the i-th currency: use row i if it exists,
 * else "+ Add currency"; open that row's dropdown -> Search -> "usd" -> option "USD ($)" -> fill the row's price.
 * Every action has a time limit; a currency that can't be set -> you are asked, then it carries on.
 */
const T = 8000;
/** a price box: a text input that is not the dropdown's Search box (nor a checkbox / radio) */
const PRICE_INPUT = 'input:not([type="checkbox"]):not([type="radio"]):not([aria-label="Search"]):not([placeholder*="Search" i])';
const DROPDOWN = 'button, [role="listbox"], [role="combobox"], select';
/** currency rows: blocks holding a currency dropdown and (manual) a price box - not the whole section */
const rows = (p: Page, needPrice: boolean) => {
  let l = p.locator('div').filter({ has: p.locator(DROPDOWN).filter({ hasText: /\([A-Z]{3}\)|\b[A-Z]{3} \(|select|choose|currency/i }) });
  if (needPrice) l = l.filter({ has: p.locator(PRICE_INPUT) });
  return l.filter({ hasNot: p.getByRole('button', { name: /\+\s*Add currency/i }) }).filter({ hasNot: p.getByRole('radio') });
};

async function rowList(p: Page, needPrice = true): Promise<Locator[]> {
  const found = await rawRows(p, needPrice);
  const out: Locator[] = [];
  for (const [k, r] of found.entries()) {
    let id = await r.getAttribute('data-ff-currency-row').catch(() => null);
    if (!id) { id = `r${Date.now().toString(36)}${k}`; await r.evaluate((el, v) => el.setAttribute('data-ff-currency-row', v), id).catch(() => {}); }
    out.push(p.locator(`[data-ff-currency-row="${id}"]`));
  }
  // rows found earlier (now showing their chosen currency) stay in the list, in page order
  const marked = p.locator('[data-ff-currency-row]'); const m = await marked.count(); const ordered: Locator[] = [];
  for (let i = 0; i < m; i++) { const id = await marked.nth(i).getAttribute('data-ff-currency-row'); if (id) ordered.push(p.locator(`[data-ff-currency-row="${id}"]`)); }
  return ordered.length >= out.length ? ordered : out;
}
async function rawRows(p: Page, needPrice = true): Promise<Locator[]> {
  // keep only the innermost blocks (one per currency row): no smaller matching block inside them
  const all = rows(p, needPrice); const n = await all.count(); const out: Locator[] = [];
  for (let i = 0; i < n; i++) {
    const r = all.nth(i);
    let inner = r.locator('div').filter({ has: p.locator(DROPDOWN) });
    if (needPrice) inner = inner.filter({ has: p.locator(PRICE_INPUT) });
    if ((await inner.count()) === 0) out.push(r);
  }
  return out;
}

/** The "Sell in other currencies" section = the block around "+ Add currency" that also holds the option radios. */
function currencySection(p: Page): Locator {
  return p.getByRole('button', { name: /\+\s*Add currency/i }).first()
    .locator('xpath=ancestor::*[.//input[@type="radio"] or .//*[@role="radio"]][1]');
}
/** One price box per currency row (inside the section only - never the base price or the preview). */
const priceBoxes = (sec: Locator) => sec.locator(PRICE_INPUT);
/** The row of a price box = the nearest block around it that also holds a dropdown. */
const rowOf = (box: Locator) => box.locator('xpath=ancestor::*[.//button[not(contains(normalize-space(.),"Add currency"))] or .//select or .//*[@role="combobox"] or .//*[@role="listbox"]][1]');

async function pickInRow(p: Page, row: Locator, code: string) {
  const native = row.locator('select').first();
  if (await native.count()) {
    const label = (await native.locator('option').allTextContents()).map((t) => t.trim()).find((t) => new RegExp(`^${code}\\b|\\(${code}\\)`).test(t));
    if (!label) throw new Error(`${code} is not in the currency list`);
    await native.selectOption({ label }, { timeout: T }); return;
  }
  await row.locator('button, [role="listbox"], [role="combobox"]').first().click({ timeout: T });
  await p.waitForTimeout(700);
  const search = p.getByRole('textbox', { name: 'Search', exact: true }).last();
  if (await search.isVisible().catch(() => false)) await search.fill(code.toLowerCase(), { timeout: T });
  const opt = p.getByRole('option', { name: new RegExp(`^${code} \\(|\\(${code}\\)`) }).first();
  if (!(await seen(opt, 10000))) throw new Error(`${code} not offered in the currency list`);
  await opt.click({ timeout: T }); await p.waitForTimeout(800);
}

export async function setManualCurrencyPrices(p: Page, list: { code: string; price: string }[], afterEach?: (code: string) => Promise<void>) {
  const add = p.getByRole('button', { name: /\+\s*Add currency/i }).first();
  if (!(await seen(add, 10000))) {
    await waitForManualStep(p, 'Add the other currencies', `Add ${list.map((c) => `${c.code} ${c.price}`).join(', ')} under "Sell in other currencies", then press Continue.`);
    return;
  }
  const sec = currencySection(p);
  list = currenciesAtLeastMin(list, 'Other-currency price'); // below the card gateway minimum -> raised; others unchanged
  for (const [i, c] of list.entries()) {
    const code = c.code.toUpperCase();
    try {
      // row i: use it if it exists (e.g. the product's pre-added AED row), else "+ Add currency" and wait for the new row
      let n = await priceBoxes(sec).count();
      if (n <= i) {
        await add.click({ timeout: T });
        const end = Date.now() + 8000;
        while (Date.now() < end && (await priceBoxes(sec).count()) <= n) await p.waitForTimeout(300);
        n = await priceBoxes(sec).count();
        if (n <= i) throw new Error('"+ Add currency" did not add a row');
      }
      await pickInRow(p, rowOf(priceBoxes(sec).nth(i)), code);
      await priceBoxes(sec).nth(i).fill(c.price, { timeout: T }); // read again: the row re-draws after a currency change
      Logger.info('CURRENCY', `${code}: ${c.price} (row ${i + 1})`);
      if (afterEach) await afterEach(code);
    } catch (e) {
      Logger.warn('CURRENCY', `Could not set ${code} automatically (${String((e as Error).message).split('\n')[0]})`);
      await waitForManualStep(p, `Add ${code} ${c.price}`, `Under "Sell in other currencies", add ${code} with the price ${c.price}${afterEach ? ' (and tick its gateway)' : ''}, then press Continue.`);
    }
  }
}

/**
 * The pricing option of "Sell in other currencies": Manual | Automatic: choose currencies | Automatic: visitor's currency.
 * For "choose currencies", each currency is picked the same way as a Manual row (no price - it is converted).
 */
export type CurrencyMode = 'manual' | 'auto-choose' | 'auto-visitor';
export async function chooseCurrencyMode(p: Page, mode: CurrencyMode) {
  const name = mode === 'manual' ? /^Manual/ : mode === 'auto-choose' ? /^Automatic: choose currencies/ : /^Automatic: visitor/;
  const r = p.getByRole('radio', { name }).first();
  const text = p.getByText(mode === 'manual' ? /^\s*Manual\s*$/ : mode === 'auto-choose' ? /^\s*Automatic: choose currencies\s*$/ : /^\s*Automatic: visitor'?s currency\s*$/).first();
  if (!(await seen(r.or(text).first(), 10000))) { await waitForManualStep(p, 'Choose the pricing option', `Under "Sell in other currencies", choose "${mode}", then press Continue.`); return; }
  // the options are cards: tick the radio, CHECK it got selected; if not, click the card's text; then check again
  const isOn = () => r.isChecked().catch(() => false);
  if (!(await isOn())) await r.check({ force: true, timeout: T }).catch(softFail('currency-ui.ts:117 check { force: true, timeout: T }'));
  await p.waitForTimeout(600);
  if (!(await isOn())) { await text.click({ timeout: T }).catch(softFail('currency-ui.ts:119 click { timeout: T }')); await p.waitForTimeout(800); }
  if (!(await isOn())) { await r.locator('xpath=ancestor::*[self::label or @role="radio" or contains(@class,"card") or contains(@class,"border")][1]').click({ timeout: T }).catch(softFail('currency-ui.ts:120 click { timeout: T }')); await p.waitForTimeout(800); }
  if (!(await isOn())) await waitForManualStep(p, 'Choose the pricing option', `Under "Sell in other currencies", click "${mode === 'auto-choose' ? 'Automatic: choose currencies' : mode === 'auto-visitor' ? "Automatic: visitor's currency" : 'Manual'}", then press Continue.`, isOn);
  await p.waitForTimeout(800);
  Logger.info('CURRENCY', `Pricing option: ${mode === 'manual' ? 'Manual' : mode === 'auto-choose' ? 'Automatic: choose currencies' : "Automatic: visitor's currency"}`);
}
/**
 * "Automatic: choose currencies": one currency dropdown per row, no price (it is converted). The first row is often
 * pre-added (e.g. "AUD ($)") - it is changed, then "+ Add currency" for each next one.
 */
export async function chooseAutoCurrencies(p: Page, codes: string[]) {
  const add = p.getByRole('button', { name: /\+\s*Add currency/i }).first();
  if (!(await seen(add, 10000))) { await waitForManualStep(p, 'Choose the currencies', `Add ${codes.join(', ')} under "Automatic: choose currencies", then press Continue.`); return; }
  const sec = currencySection(p);
  // the currency dropdowns of the rows (not "+ Add currency", not the delete icon, not Back / Next)
  const dds = () => sec.locator('button, [role="combobox"], [role="listbox"], select')
    .filter({ hasText: /\b[A-Z]{3}\b|select|choose/i }).filter({ hasNotText: /add currency|^\s*(next|back)\b/i });
  for (const [i, code] of codes.entries()) {
    const C = code.toUpperCase();
    try {
      // a ticked list of currencies (if the screen uses checkboxes)
      const tick = sec.getByRole('checkbox', { name: new RegExp(`\\b${C}\\b`) }).first();
      if (await tick.isVisible().catch(() => false)) { if (!(await tick.isChecked())) await tick.check({ timeout: T }); Logger.info('CURRENCY', `Automatic currency: ${C}`); continue; }
      let n = await dds().count();
      if (n <= i) {
        await add.click({ timeout: T });
        const end = Date.now() + 8000;
        while (Date.now() < end && (await dds().count()) <= n) await p.waitForTimeout(300);
        n = await dds().count();
        if (n <= i) throw new Error('"+ Add currency" did not add a row');
      }
      const dd = dds().nth(i);
      if ((await dd.evaluate((e) => e.tagName).catch(() => '')) === 'SELECT') {
        const label = (await dd.locator('option').allTextContents()).map((t) => t.trim()).find((t) => new RegExp(`^${C}\\b|\\(${C}\\)`).test(t));
        if (!label) throw new Error(`${C} not offered`);
        await dd.selectOption({ label }, { timeout: T });
      } else {
        await dd.click({ timeout: T }); await p.waitForTimeout(700);
        const search = p.getByRole('textbox', { name: 'Search', exact: true }).last();
        if (await search.isVisible().catch(() => false)) await search.fill(C.toLowerCase(), { timeout: T });
        const opt = p.getByRole('option', { name: new RegExp(`^${C} \\(|\\(${C}\\)`) }).first();
        if (!(await seen(opt, 10000))) throw new Error(`${C} not offered`);
        await opt.click({ timeout: T }); await p.waitForTimeout(800);
      }
      Logger.info('CURRENCY', `Automatic currency: ${C} (row ${i + 1})`);
    } catch (e) {
      Logger.warn('CURRENCY', `Could not add ${C} automatically (${String((e as Error).message).split('\n')[0]})`);
      await waitForManualStep(p, `Add ${C}`, `Under "Automatic: choose currencies", add ${C}, then press Continue.`);
    }
  }
}

/** "USD:1,EUR:1" -> [{code:'USD',price:'1'},...] (used to pass the product's other currencies to the bump step). */
export function parseCurrencies(s?: string): { code: string; price: string }[] {
  return String(s || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [code, price] = x.split(':'); return { code: code.toUpperCase(), price: price || '1' }; });
}
