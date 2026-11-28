import { test, expect } from '@playwright/test';
import { AffiliateVendor, AffiliateUser, CookieType, buyThroughLinks, loginFresh } from '../pages/AffiliatePage';
import { loadAffiliateConfig, loadAffiliateLinks, saveAffiliateLinks, AffiliateConfig } from '../utils/affiliate-config';
import { AffiliateBoards } from '../utils/affiliate-check';
import { ensureAffiliateProduct } from '../utils/affiliate-setup';
import { FlowReporter } from '../utils/flow-reporter';
import { testEmail, ME } from '../utils/my-details';
import { APP_URL } from '../utils/account-profile';

/**
 * AFFILIATE TESTING (production). Accounts + product: affiliate-accounts.json (dashboard: Settings -> Affiliate testing).
 * Every buyer is a brand-new browser with no cookies; attribution is checked in every affiliate's "My Affiliate Sales".
 *   npm run affiliate:enable | affiliate:join | affiliate:absolute | affiliate:regular | affiliate:last-cookie | affiliate:invalid-link | affiliate:dashboard
 */
test.describe.configure({ mode: 'serial' });
const cfg: AffiliateConfig = loadAffiliateConfig();
function needSetup(n = 2) {
  expect(cfg.vendor.email && cfg.vendor.password, 'Add the vendor login in Settings -> Affiliate testing (affiliate-accounts.json)').toBeTruthy();
  expect(cfg.productId, 'Add the test product ID in Settings -> Affiliate testing').toBeTruthy();
  expect(cfg.affiliates.length, `Add at least ${n} affiliate accounts in Settings -> Affiliate testing`).toBeGreaterThanOrEqual(n);
}
const COOKIE: CookieType = (['absolute', 'regular', 'last'] as const).find((c) => c === process.env.AFF_COOKIE) || 'last';

test('Affiliate: enable on the product (commission, options, buyers can promote)', async ({ browser }) => {
  test.setTimeout(15 * 60 * 1000); needSetup(0);
  const flow = new FlowReporter('Affiliate: enable on the product', 5, { Product: `${cfg.productName} (${cfg.productId})`, Cookie: COOKIE });
  const { ctx, page } = await flow.step('Log in as the vendor', () => loginFresh(browser, cfg.vendor));
  const v = new AffiliateVendor(page, cfg);
  await flow.step('Product -> Affiliates ("Setup your Affiliate" on)', () => v.openProductAffiliates());
  await flow.step(`Commission: ${cfg.commission}${cfg.commissionType === 'fixed' ? ' fixed' : '%'}, paid instantly`, () => v.setCommission());
  await flow.step(`Options: sign-ups manual, cookie ${COOKIE}, ${cfg.cookieDuration}`, () => v.setOptions(COOKIE));
  await flow.step('Buyers Can Promote -> Save -> Next', async () => { await v.setBuyersCanPromote(true); await v.next(); });
  flow.completed({ Cookie: COOKIE }); await ctx.close();
});

test('Affiliate: affiliates join the product (signup URL, request, approve, links)', async ({ browser }) => {
  test.setTimeout(20 * 60 * 1000); needSetup(1);
  const flow = new FlowReporter('Affiliate: affiliates join the product', 4, { Affiliates: cfg.affiliates.map((a) => a.name).join(', ') });
  const { ctx, page } = await flow.step('Log in as the vendor', () => loginFresh(browser, cfg.vendor));
  const v = new AffiliateVendor(page, cfg);
  const signup = await flow.step('Products -> Get signup URL', () => v.signupUrl());
  await flow.step('Each affiliate sends a request (own browser)', async () => {
    for (const a of cfg.affiliates) { const s = await loginFresh(browser, a); await new AffiliateUser(s.page, a).requestToPromote(signup); await s.ctx.close(); }
  });
  const links: Record<string, string> = {};
  await flow.step('Vendor approves each affiliate and collects their links', async () => {
    for (const a of cfg.affiliates) { await v.approve(a); links[a.email] = await v.affiliateLink(a); }
  });
  saveAffiliateLinks(links, { productId: cfg.productId, signupUrl: signup });
  for (const a of cfg.affiliates) console.log(`>>> CHECK ${links[a.email] ? '✅' : '❌'} ${a.name}: ${links[a.email] || 'no link'}`);
  flow.completed(Object.fromEntries(cfg.affiliates.map((a) => [a.name, links[a.email]])));
  await ctx.close();
});

/** Cookie scenarios: [visit order (affiliate indexes)] -> expected affiliate index. */
const SCENARIOS: Record<CookieType, { order: number[]; expect: number; label: string }[]> = {
  absolute: [{ order: [0, 1], expect: 0, label: 'A1 -> A2 -> buy (first referral keeps it)' }, { order: [0, 1, 2], expect: 0, label: 'A1 -> A2 -> A3 -> buy (later clicks cannot overwrite)' }],
  regular: [{ order: [0, 1], expect: 1, label: 'A1 -> A2 -> buy (most recent is tied)' }, { order: [0, 1, 2], expect: 2, label: 'A1 -> A2 -> A3 -> buy (most recent)' }],
  last: [{ order: [0, 1], expect: 1, label: 'A1 -> A2 -> buy (last click wins)' }, { order: [0, 1, 0], expect: 0, label: 'A1 -> A2 -> A1 -> buy (overwritten back to A1)' }, { order: [0, 1, 2], expect: 2, label: 'A1 -> A2 -> A3 -> buy (last click wins)' }],
};
for (const cookie of ['absolute', 'regular', 'last'] as CookieType[]) {
  test(`Affiliate cookie: ${cookie}`, async ({ browser }) => {
    test.setTimeout(150 * 60 * 1000);
    expect(cfg.vendor.email && cfg.vendor.password, 'Add the vendor login in Settings -> Affiliate testing (affiliate-accounts.json)').toBeTruthy();
    expect(cfg.affiliates.length, 'Add at least 2 affiliate accounts in Settings -> Affiliate testing').toBeGreaterThanOrEqual(2);
    const hard = cookie !== 'last';
    const flow = new FlowReporter(`Affiliate cookie: ${cookie}`, SCENARIOS[cookie].length + (hard ? 4 : 3), { Cookie: cookie, Product: cfg.productId ? `${cfg.productName} (${cfg.productId})` : 'built today or new' });
    // no product in Settings: re-use the one built today, else build one (project + pages + product + affiliates)
    const { vendor, links } = await ensureAffiliateProduct(browser, cfg, flow, { cookie, pastBuyersEarn: true, affiliates: Math.min(3, cfg.affiliates.length) });
    await vendor.ctx.close();
    const affLinks = cfg.affiliates.map((a) => links[a.email]);
    const scen = SCENARIOS[cookie].filter((s) => s.order.every((i) => affLinks[i]));
    const boards = await new AffiliateBoards(browser, cfg).open();
    let n = 0;
    let tied: { ctx: import('@playwright/test').BrowserContext; email: string; name: string; expect: number } | null = null;
    for (const s of scen) {
      n++;
      await flow.step(`${s.label} -> ${cfg.affiliates[s.expect].name}`, async () => {
        const buyer = { name: `${ME.firstName} ${cookie}${n}`, email: testEmail(`aff${cookie}${n}${Date.now().toString(36)}`) };
        const { ctx } = await buyThroughLinks(browser, s.order.map((i) => affLinks[i]), buyer); // a brand-new browser, no cookies
        await boards.verify(buyer.email, s.expect, s.label);
        if (hard && !tied) tied = { ctx, email: buyer.email, name: buyer.name, expect: s.expect }; else await ctx.close();
      });
    }
    // HARD CODING: the customer stays with the affiliate who got the first sale - a later purchase through ANOTHER
    // affiliate's link (within the hard-coding expiry) is still credited to the tied affiliate.
    if (hard && tied) {
      const t = tied as { ctx: import('@playwright/test').BrowserContext; email: string; name: string; expect: number };
      const other = t.expect === 0 ? 1 : 0;
      await flow.step(`Hard coding: the same customer buys again via ${cfg.affiliates[other].name}'s link -> still ${cfg.affiliates[t.expect].name}`, async () => {
        const { ctx } = await buyThroughLinks(browser, [affLinks[other]], { name: t.name, email: t.email }, t.ctx);
        await boards.verify(t.email, t.expect, `repeat purchase via ${cfg.affiliates[other].name} (hard coded to ${cfg.affiliates[t.expect].name})`, 2);
        await ctx.close();
      });
    }
    await boards.close();
    flow.completed({ Cookie: cookie, Product: `${cfg.productName} (${cfg.productId})`, Scenarios: String(scen.length + (hard ? 1 : 0)) });
  });
}

test('Affiliate: invalid or missing affiliate link credits nobody', async ({ browser }) => {
  test.setTimeout(45 * 60 * 1000); needSetup(1);
  const link = loadAffiliateLinks()[cfg.affiliates[0].email];
  expect(link, 'Run "Affiliate: affiliates join the product" first').toBeTruthy();
  const u = new URL(link);
  const noAff = new URL(link); noAff.searchParams.delete('ai');
  const badAff = new URL(link); badAff.searchParams.set('ai', '99999999');
  const flow = new FlowReporter('Affiliate: invalid / missing affiliate', 2, { Link: u.toString() });
  const boards = await new AffiliateBoards(browser, cfg).open();
  for (const [label, url] of [['No affiliate parameter', noAff.toString()], ['Unknown affiliate id', badAff.toString()]] as [string, string][]) {
    await flow.step(`${label} -> buy -> nobody credited`, async () => {
      const buyer = { name: `${ME.firstName} noaff`, email: testEmail(`affnone${Date.now().toString(36)}`) };
      const { ctx } = await buyThroughLinks(browser, [url], buyer); await ctx.close();
      await boards.verify(buyer.email, null, label);
    });
  }
  await boards.close(); flow.completed({});
});

test('Affiliate: dashboard (login, overview, transactions, sales, currency)', async ({ browser }) => {
  test.setTimeout(20 * 60 * 1000); needSetup(1);
  const flow = new FlowReporter('Affiliate dashboard', cfg.affiliates.length, {});
  for (const a of cfg.affiliates) {
    await flow.step(`${a.name}: login + dashboard data`, async () => {
      const t0 = Date.now(); const { ctx, page } = await loginFresh(browser, a);
      await page.goto(`${APP_URL}/affiliate`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('button', { name: 'Overview' })).toBeVisible({ timeout: 60000 });
      const secs = (Date.now() - t0) / 1000;
      console.log(`>>> CHECK ${secs < 30 ? '✅' : '⚠️'} ${a.name}: affiliate login + dashboard in ${secs.toFixed(1)}s`);
      for (const tab of ['Your Transaction', 'My Affiliate Sales']) {
        const t1 = Date.now(); await page.getByRole('button', { name: tab }).click(); await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        const rows = await page.getByRole('row').count().catch(() => 0);
        console.log(`>>> CHECK ✅ ${a.name}: "${tab}" opened in ${((Date.now() - t1) / 1000).toFixed(1)}s, ${Math.max(0, rows - 1)} row(s)`);
      }
      const heads = (await page.getByRole('columnheader').allInnerTexts().catch(() => [] as string[])).map((h) => h.replace(/\s+/g, ' ').trim());
      const needed = ['Product Name', 'Sales Amount', 'My Commission', 'Customer Email'];
      const missing = needed.filter((n) => !heads.some((h) => h.includes(n)));
      console.log(`>>> CHECK ${missing.length ? '❌' : '✅'} ${a.name}: sales columns ${missing.length ? `missing ${missing.join(', ')}` : 'present'} (${heads.join(' | ')})`);
      expect(missing, 'My Affiliate Sales columns').toEqual([]);
      const cur = heads.find((h) => /Sales Amount/.test(h)) || '';
      console.log(`>>> CHECK ✅ ${a.name}: currency shown: ${(cur.match(/\((\w+)\)/) || ['', '?'])[1]}`);
      await ctx.close();
    });
  }
  flow.completed({});
});
