import { test, expect } from '@playwright/test';
import { buyThroughLinks } from '../pages/AffiliatePage';
import { FlowReporter } from '../utils/flow-reporter';
import { testEmail, ME } from '../utils/my-details';

/**
 * SEVERAL PURCHASES ON THE SAME CHECKOUT (or sales) PAGE - each one a brand-new browser (no cookies) and a new buyer.
 * Stripe -> paid with the test card automatically. Cashfree / Razorpay -> you pay in its window, then it carries on.
 *   PURCHASE_URL="https://xyz.flexi-funnels.com/abcd?id=133922"  PURCHASE_COUNT=3  npm run purchase:multi
 */
test('Several purchases on the same checkout page', async ({ browser }) => {
  const url = (process.env.PURCHASE_URL || '').trim();
  const count = Math.max(1, Math.min(50, Number(process.env.PURCHASE_COUNT || 3)));
  expect(url, 'Give the checkout / sales page link: PURCHASE_URL="https://..." (dashboard: Page link)').toMatch(/^https?:\/\//);
  test.setTimeout(count * 20 * 60 * 1000);
  const flow = new FlowReporter(`${count} purchases on one checkout`, count, { Page: url });
  const results: string[] = [];
  for (let i = 1; i <= count; i++) {
    await flow.step(`Purchase ${i} of ${count} (fresh browser)`, async () => {
      const buyer = { name: `${ME.firstName} Buyer${i}`, email: testEmail(`multi${i}${Date.now().toString(36)}`) };
      try {
        const { ctx, thanks } = await buyThroughLinks(browser, [url], buyer);
        await ctx.close();
        results.push(`✅ ${i}: ${buyer.email} -> ${thanks}`);
        console.log(`>>> CHECK ✅ Purchase ${i}: ${buyer.email} -> ${thanks}`);
      } catch (e) {
        const why = String((e as Error).message).split('\n')[0];
        results.push(`❌ ${i}: ${buyer.email} - ${why}`);
        console.log(`>>> CHECK ❌ Purchase ${i}: ${buyer.email} - ${why}`);
      }
    }, { always: true });
  }
  const ok = results.filter((r) => r.startsWith('✅')).length;
  flow.completed({ Purchases: `${ok} of ${count} completed` });
  expect(ok, results.join('\n')).toBe(count);
});
