import type { Locator, Page } from '@playwright/test';

/**
 * ONE way to pick an option in a dropdown - native <select> or the app's own lists (click a trigger, a menu appears).
 *   1. find the trigger (optional: return null when it is not there)   2. open it
 *   3. WAIT until the wanted option is in the list (lists load after opening: 600+ projects, page pickers...)
 *   4. click the exact option                                          5. check the pick took (menu closed / value shown)
 *   6. not there yet -> close, wait, open again (up to `attempts`)      7. still not there -> DropdownError listing what WAS offered
 * It never falls back to "the first / second option": a wrong pick wires the wrong page or project and every later step fails.
 * No runtime imports on purpose (unit-tested against plain HTML in agent/qa/tests/dropdown.test.mts).
 */
export interface PickOptions {
  /** the option: a string = whole text, case-insensitive, trimmed (contains-match only with exact: false); a RegExp = as given */
  option: string | RegExp;
  /** for messages: "sales page", "project", "cookie duration" */
  what: string;
  /** string options: allow "contains" when no option is exactly this text (e.g. "OTO1 Sales (Published)"). Default false. */
  exact?: boolean;
  /** where the options are: CSS of the menu container(s). Default: listbox / the app's absolute menus. */
  menu?: string;
  /** CSS of one option inside the menu. Default: li, [role=option], clickable rows, p. */
  optionSelector?: string;
  /** how long to wait for the option after each opening. Default 15000. */
  waitMs?: number;
  /** how many times to open the dropdown. Default 3. */
  attempts?: number;
  /** the trigger may be missing (step already done / not on this screen): return null instead of throwing. Default false. */
  optional?: boolean;
  /** how long to wait for the trigger to be visible. Default 8000. */
  triggerMs?: number;
  /** optional progress lines */
  log?: (msg: string) => void;
}
export class DropdownError extends Error {
  what: string; wanted: string; offered: string[];
  constructor(what: string, wanted: string, offered: string[]) {
    super(`${what}: "${wanted}" is not in the list (${offered.length} option(s)${offered.length ? `: ${offered.slice(0, 12).join(' | ')}${offered.length > 12 ? ' | …' : ''}` : ''})`);
    this.name = 'DropdownError'; this.what = what; this.wanted = wanted; this.offered = offered;
  }
}

const DEFAULT_MENU = '[role="listbox"], .absolute.z-10';
const DEFAULT_OPTION = 'li, [role="option"], div[class*="cursor-pointer"], p';
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const visible = (l: Locator, ms: number) => l.waitFor({ state: 'visible', timeout: ms }).then(() => true).catch(() => false);

/** Index of the wanted option in `texts`: exact text first; "contains" only when allowed. -1 = not there. */
export function matchOption(texts: string[], option: string | RegExp, exact = true): number {
  if (option instanceof RegExp) return texts.findIndex((t) => option.test(t.trim()));
  const want = norm(option);
  const i = texts.findIndex((t) => norm(t) === want);
  if (i >= 0 || exact) return i;
  return texts.findIndex((t) => norm(t).includes(want));
}

/** Picks the option; returns the text that was picked (null only with optional: true and no trigger). Throws DropdownError. */
export async function pickOption(page: Page, trigger: Locator, o: PickOptions): Promise<string | null> {
  const log = o.log || (() => {});
  const wanted = String(o.option);
  if (!(await visible(trigger, o.triggerMs ?? 8000))) {
    if (o.optional) return null;
    throw new DropdownError(o.what, wanted, []);
  }
  // a real <select>: choose by its label
  const tag = await trigger.evaluate((e) => e.tagName.toLowerCase()).catch(() => '');
  if (tag === 'select') {
    const labels = (await trigger.locator('option').allTextContents()).map((t) => t.trim());
    const i = matchOption(labels, o.option, o.exact ?? true);
    if (i < 0) throw new DropdownError(o.what, wanted, labels);
    await trigger.selectOption({ label: labels[i] });
    const now = await trigger.evaluate((e) => { const s = e as HTMLSelectElement; return s.options[s.selectedIndex]?.text || ''; });
    if (norm(now) !== norm(labels[i])) throw new Error(`${o.what}: chose "${labels[i]}" but the list shows "${now}"`);
    log(`${o.what}: ${labels[i]}`);
    return labels[i];
  }
  // the app's own list
  const menus = page.locator(o.menu || DEFAULT_MENU).filter({ visible: true });
  const rows = page.locator(o.menu || DEFAULT_MENU).filter({ visible: true }).locator(o.optionSelector || DEFAULT_OPTION).or(page.getByRole('option').filter({ visible: true }));
  let offered: string[] = [];
  const attempts = Math.max(1, o.attempts ?? 3);
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (!(await visible(trigger, 3000))) { if (o.optional) return null; break; }
    await trigger.scrollIntoViewIfNeeded().catch(() => { /* off-screen is fine for force-click */ });
    await trigger.click({ force: true, timeout: 10000 });
    let idx = -1;
    for (const until = Date.now() + (o.waitMs ?? 15000); Date.now() < until;) {
      offered = (await rows.allInnerTexts().catch(() => [] as string[])).map((t) => t.trim()).filter(Boolean);
      idx = matchOption(offered, o.option, o.exact ?? true);
      if (idx >= 0) break;
      await page.waitForTimeout(400); // polling interval while the list loads (bounded by waitMs)
    }
    if (idx >= 0) {
      // the row with EXACTLY that text ("contains" would hit "OTO1 Sales copy" for "OTO1 Sales"); else the same position
      const esc = offered[idx].replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const target = rows.filter({ hasText: new RegExp(`^\\s*${esc}\\s*$`) }).first();
      const exactTarget = (await target.count()) ? target : rows.nth(idx);
      await exactTarget.click({ force: true, timeout: 10000 });
      // the pick took: the menu closed, or the trigger now shows the option
      const shown = async () => norm((await trigger.innerText().catch(() => '')) || '').includes(norm(offered[idx]));
      const closed = await menus.first().waitFor({ state: 'hidden', timeout: 4000 }).then(() => true).catch(() => false);
      if (closed || (await shown())) { log(`${o.what}: ${offered[idx]}`); return offered[idx]; }
      log(`${o.what}: clicked "${offered[idx]}" but the list stayed open - trying again`);
    } else {
      log(`${o.what}: "${wanted}" not in the list yet (${offered.length} option(s), try ${attempt}/${attempts}) - opening it again`);
    }
    await page.keyboard.press('Escape').catch(() => { /* menu may already be closed */ });
    await page.waitForTimeout(800); // let the menu close before re-opening
  }
  throw new DropdownError(o.what, wanted, offered);
}
