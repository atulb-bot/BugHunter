import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { CouponsPage } from '../pages/CouponsPage';
import { FunnelBuilderPage } from '../pages/FunnelBuilderPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { FlowReporter } from '../utils/flow-reporter';
import { openProjectByName } from '../utils/open-by-name';
import { saveEditorPage } from '../utils/editor-save';
import { payOnStripeCheckout, newBuyer } from '../utils/stripe-checkout';
import { keepBrowserOpenIfSingleRun } from '../utils/free-trial-runner';

/**
 * COUPON ON A CHECKOUT + PURCHASE (from the recordings):
 *   coupon created -> project's checkout page (FE Checkout) -> Edit Page -> order form -> Components -> Others -> "Coupon code"
 *   -> Save + Publish -> Actions -> Published URL -> type the coupon -> Apply -> Stripe purchase -> Thank You.
 *   QA_PROJECT_NAME="..."  CHECKOUT_PAGE="FE Checkout"  npm run coupon:checkout
 */
test('Coupon on a checkout page, then a purchase with it', async ({ page }) => {
  test.setTimeout(30 * 60 * 1000);
  const project = (process.env.QA_PROJECT_NAME || '').trim();
  expect(project, 'Give the project: QA_PROJECT_NAME="..." (dashboard: Project name)').not.toBe('');
  const checkoutPage = process.env.CHECKOUT_PAGE || 'FE Checkout';
  const stamp = `${Date.now()}`.slice(-7);
  const coupon = { name: `Checkout Coupon ${stamp}`, code: `CHK50${stamp}`, type: 'percentage' as const, value: '50', appliesToBump: true };
  const ctx = new TestContext('regular');
  const flow = new FlowReporter('Coupon on checkout + purchase', 6, { Project: project, Coupon: `${coupon.name} / ${coupon.code}` });
  const builder = new FunnelBuilderPage(page, ctx);

  await flow.step('Log in', async () => { const l = new LoginPage(page, ctx); await l.openLogin(); await l.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
  await flow.step('Create the coupon (50%)', async () => { const c = new CouponsPage(page); await c.open(); await c.create(coupon); });
  await flow.step(`Add "Coupon code" to the ${checkoutPage} order form`, async () => {
    await openProjectByName(page, ctx, project);
    expect(await builder.openPageInEditor(checkoutPage), `Could not open "${checkoutPage}" in the editor`).toBe(true);
    const frame = page.locator('iframe').first().contentFrame();
    const form = frame.locator('[id^="flexiOrderForm_"]').first();
    await expect(form).toBeVisible({ timeout: 45000 });
    await form.click();
    await page.getByRole('button', { name: 'Components' }).click();
    await page.getByRole('button', { name: 'Others' }).click();
    await page.getByTitle('Coupon code').click();
    await page.waitForTimeout(2500);
    await saveEditorPage(page, checkoutPage);
    await page.getByRole('button', { name: 'Publish Publish the page live.' }).click();
    const asCheckout = page.getByRole('button', { name: /^Publish as/i }).first();
    if (await asCheckout.waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false)) await asCheckout.click();
    await page.waitForTimeout(4000);
  });
  const live = await flow.step('Open the live checkout (Actions -> Published URL)', async () => {
    await page.getByRole('button', { name: 'Actions' }).click();
    const popup = page.waitForEvent('popup', { timeout: 30000 });
    await page.getByRole('link', { name: 'Published URL' }).click();
    const p = await popup; await p.waitForLoadState('domcontentloaded'); return p;
  });
  await flow.step(`Apply the coupon ${coupon.code}`, async () => {
    const box = live.getByRole('textbox', { name: 'Coupon code' });
    await expect(box).toBeVisible({ timeout: 30000 });
    const before = (await live.locator('body').innerText()).match(/(?:₹|\$)\s?[\d,.]+/g) || [];
    await box.fill(coupon.code);
    await live.getByRole('link', { name: 'Apply' }).or(live.getByRole('button', { name: 'Apply' })).first().click();
    await live.waitForTimeout(3000);
    const after = (await live.locator('body').innerText()).match(/(?:₹|\$)\s?[\d,.]+/g) || [];
    const invalid = await live.getByText(/invalid|expired|not valid|not applicable/i).first().isVisible().catch(() => false);
    expect(invalid, `The checkout says the coupon ${coupon.code} is not valid`).toBe(false);
    console.log(`>>> CHECK ${JSON.stringify(before) !== JSON.stringify(after) ? '✅' : '⚠️'} Coupon applied - prices before: ${before.slice(0, 4).join(' ')} | after: ${after.slice(0, 4).join(' ')}`);
  });
  const thanks = await flow.step('Purchase with the coupon -> Thank You', async () => {
    await payOnStripeCheckout(live, newBuyer());
    await live.waitForTimeout(3000);
    return live.url();
  });
  flow.completed({ Coupon: coupon.code, 'Checkout page': checkoutPage, 'Thank-you URL': thanks });
  await keepBrowserOpenIfSingleRun(live);
});
