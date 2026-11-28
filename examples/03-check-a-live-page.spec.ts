// EXAMPLE 3 - no login, read-only: open any live page and check what should be on it.
// Change PAGE_URL (or set CHECK_URL), then import it. Nothing is submitted or bought.
import { test, expect } from '@playwright/test';

const PAGE_URL = process.env.CHECK_URL || 'https://2jexp3.flexi-funnels.com/krff6bv3';

test('Live page has a headline and a call-to-action', async ({ page }) => {
  const res = await page.goto(PAGE_URL, { waitUntil: 'domcontentloaded' });
  console.log('>>> [STEP 1/2] Page loads ...');
  expect(res && res.status(), 'HTTP status').toBeLessThan(400);
  console.log('>>> [STEP 1/2] Page loads ✔ done');
  console.log('>>> [STEP 2/2] Headline + CTA ...');
  await expect(page.locator('h1, h2').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /get access|buy|order|join/i }).first()).toBeVisible();
  console.log('>>> [STEP 2/2] Headline + CTA ✔ done');
  console.log(`>>> CHECK ✅ ${PAGE_URL} has a headline and a call-to-action`);
});
