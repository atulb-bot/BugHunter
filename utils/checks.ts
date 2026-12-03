import { expect, Page } from '@playwright/test';
import { lastCheckoutCurrency } from './stripe-checkout';
import { PopupHandler } from './popup-handler';
import { APP_URL } from './account-profile';

/**
 * End-of-flow assertions shared by the specs: a flow must FAIL when its result is wrong, not only when something throws.
 */

/** The purchase ended on a page address (completeFunnelPurchase / buySingleProduct already reject blank, error and checkout pages). */
export function expectThankYouUrl(url: unknown, what = 'Purchase'): void {
  expect(String(url || ''), `${what}: must end on the Thank You page (an address)`).toMatch(/^https?:\/\//);
}

/** The buyer paid in this currency (read from the checkout's prices just before Complete Order). */
export function expectCheckoutCurrency(code: string): void {
  expect(lastCheckoutCurrency(), `The buyer must have paid in ${code.toUpperCase()} on the checkout`).toBe(code.toUpperCase());
}

/** The checkout showed prices in SOME currency (visitor's-currency mode, where the expected one depends on the visitor). */
export function expectSomeCheckoutCurrency(): string {
  const c = lastCheckoutCurrency();
  expect(c, 'The checkout must show its prices in a currency').toMatch(/^[A-Z]{3}$/);
  return c;
}

/** Every page name is in the project (searched with "Search pages…" so lazily rendered lists are covered). */
export async function expectPagesInProject(page: Page, projectUrl: string, names: string[]): Promise<void> {
  expect(projectUrl, 'The project address must be known').toMatch(/^https?:\/\/.+\/projects\/[^/?#]+/);
  await page.goto(projectUrl, { waitUntil: 'domcontentloaded' });
  await PopupHandler.dismissKnownPopups(page);
  const search = page.getByRole('textbox', { name: /search pages/i }).first();
  const hasSearch = await search.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false);
  for (const name of names) {
    if (hasSearch) await search.fill(name);
    await expect(page.getByText(name, { exact: true }).first(), `Page "${name}" must be in the project`).toBeVisible({ timeout: 15000 });
  }
  if (hasSearch) await search.fill('');
}

/** A record (product / funnel) with exactly this name is on its list page (Products, Funnels). */
export async function expectListed(page: Page, path: '/products' | '/funnels', names: string[]): Promise<void> {
  for (const name of names) {
    await page.goto(`${APP_URL}${path}`, { waitUntil: 'domcontentloaded' });
    await PopupHandler.dismissKnownPopups(page);
    const search = page.getByRole('textbox', { name: /search/i }).or(page.getByPlaceholder(/search/i)).first();
    if (await search.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) {
      await search.fill(name);
      await page.keyboard.press('Enter').catch(() => {});
    }
    await expect(page.getByText(name, { exact: true }).first(), `"${name}" must be listed on ${path}`).toBeVisible({ timeout: 20000 });
  }
}
