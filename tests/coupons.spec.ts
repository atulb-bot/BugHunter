import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { CouponsPage, CouponSpec } from '../pages/CouponsPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { FlowReporter } from '../utils/flow-reporter';

/**
 * COUPONS (Products -> Coupons): create coupons and check each is listed.
 *   npm run coupon:all        (or coupon:percent / coupon:fixed / coupon:disabled)
 */
const stamp = () => `${Date.now()}`.slice(-7);
const SCENARIOS: Record<string, (s: string) => CouponSpec> = {
  percent: (s) => ({ name: `Automation Coupon ${s} 50%`, code: `AUTO50P${s}`, type: 'percentage', value: '50', appliesToBump: true }),
  fixed: (s) => ({ name: `Automation Coupon ${s} fixed`, code: `AUTOFIX${s}`, type: 'fixed', value: '1' }),
  disabled: (s) => ({ name: `Automation Coupon ${s} disabled`, code: `AUTOOFF${s}`, type: 'percentage', value: '10', enabled: false }),
};
for (const [key, make] of Object.entries(SCENARIOS)) {
  test(`Coupon: ${key}`, async ({ page }) => {
    test.setTimeout(15 * 60 * 1000);
    const c = make(stamp());
    const flow = new FlowReporter(`Coupon (${key})`, 4, { Coupon: `${c.name} / ${c.code}` });
    const coupons = new CouponsPage(page);
    await flow.step('Login', async () => { const l = new LoginPage(page, new TestContext('regular')); await l.openLogin(); await l.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
    await flow.step('Open Products -> Coupons', () => coupons.open());
    await flow.step(`Create the ${key} coupon`, () => coupons.create(c));
    const listed = await flow.step('It is in the Coupons list', () => coupons.isListed(c));
    expect(listed, `Coupon ${c.code} is not in the Coupons list`).toBe(true);
    flow.completed({ Coupon: c.code, Type: `${c.type} ${c.value}${c.type === 'percentage' ? '%' : ''}`, Status: c.enabled === false ? 'Disabled' : 'Enabled' });
  });
}
