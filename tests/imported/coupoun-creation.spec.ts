// Coupon creation - uses the project's CouponsPage (pages/CouponsPage.ts): handles the "Percentage / Enter %" and
// "Fixed Price / Discount Value" screens, uses "Apply coupon to" only when shown, and finds the coupon by its name.
// More coupon scenarios: Run Tests -> Coupons (npm run coupon:all).
import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { CouponsPage } from '../../pages/CouponsPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';

test('Coupons - Create Automation Coupon', async ({ page }) => {
  test.setTimeout(20 * 60 * 1000);
  const timestamp = Date.now();
  const coupon = { name: `Automation Coupon ${timestamp}`, code: `AUTO${timestamp}`, type: 'percentage' as const, value: '50', appliesToBump: true };
  const flow = new FlowReporter('Coupon creation', 4, { Coupon: `${coupon.name} / ${coupon.code}` });
  const coupons = new CouponsPage(page);
  await flow.step('Log in', async () => { const login = new LoginPage(page, new TestContext('regular')); await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
  await flow.step('Open Products -> Coupons', () => coupons.open());
  await flow.step('Create the coupon', () => coupons.create(coupon));
  const listed = await flow.step('It is in the Coupons list (by name)', () => coupons.isListed(coupon));
  expect(listed, `Coupon "${coupon.name}" (${coupon.code}) is not in the Coupons list`).toBe(true);
  flow.completed({ Coupon: coupon.name, Code: coupon.code });
  await keepBrowserOpenIfSingleRun(page);
});
