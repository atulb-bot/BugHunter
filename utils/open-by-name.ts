import { Page, expect } from '@playwright/test';
import { Logger } from './logger';
import { PopupHandler } from './popup-handler';
import { TestContext } from './test-context';
import { APP_URL } from './account-profile';
import { softFail } from './soft';

/** Opens a project by its name (Projects -> its card -> Open Project) or by its URL. Sets ctx.projectUrl. */
export async function openProjectByName(page: Page, ctx: TestContext, nameOrUrl: string): Promise<string> {
  if (/^https?:\/\//.test(nameOrUrl)) { await page.goto(nameOrUrl, { waitUntil: 'domcontentloaded' }); }
  else {
    await page.goto(`${APP_URL}/projects`, { waitUntil: 'domcontentloaded' });
    await PopupHandler.dismissKnownPopups(page);
    const search = page.getByRole('textbox', { name: /search/i }).or(page.getByPlaceholder(/search/i)).first();
    if (await search.isVisible().catch(() => false)) { await search.fill(nameOrUrl).catch(softFail('open-by-name.ts:15 fill nameOrUrl')); await page.waitForTimeout(1500); }
    const open = page.getByRole('button', { name: 'Open Project' });
    const card = page.locator('div').filter({ has: page.getByText(nameOrUrl, { exact: true }) }).filter({ has: open }).last();
    await expect(card, `Project "${nameOrUrl}" was not found in Projects`).toBeVisible({ timeout: 30000 });
    await card.getByRole('button', { name: 'Open Project' }).first().click();
  }
  await page.waitForURL(/\/projects\/[^/?#]+/, { timeout: 30000 });
  ctx.projectUrl = page.url();
  await page.waitForTimeout(2500);
  Logger.info('PROJECT', `Opened ${ctx.projectUrl}`);
  return ctx.projectUrl;
}

/** Opens a product's editor by its name (Products -> its row -> Edit). */
export async function openProductByName(page: Page, name: string) {
  await page.goto(`${APP_URL}/products`, { waitUntil: 'domcontentloaded' });
  await PopupHandler.dismissKnownPopups(page);
  const search = page.getByRole('textbox', { name: /search/i }).or(page.getByPlaceholder(/search/i)).first();
  if (await search.isVisible().catch(() => false)) { await search.fill(name).catch(softFail('open-by-name.ts:33 fill name')); await page.waitForTimeout(1500); }
  const edit = page.getByRole('button', { name: 'Edit' });
  const row = page.locator('tr, li, div').filter({ has: page.getByText(name, { exact: true }) }).filter({ has: edit }).last();
  await expect(row, `Product "${name}" was not found in Products`).toBeVisible({ timeout: 30000 });
  await row.getByRole('button', { name: 'Edit' }).first().click();
  await page.waitForURL(/\/products\/edit\//, { timeout: 30000 });
  await page.waitForTimeout(2500);
  Logger.info('PRODUCT', `Editing "${name}": ${page.url()}`);
}
