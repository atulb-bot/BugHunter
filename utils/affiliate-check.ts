import { Browser, BrowserContext, expect } from '@playwright/test';
import { Logger } from './logger';
import { AffiliateConfig, expectedCommission } from './affiliate-config';
import { AffiliateUser, loginFresh } from '../pages/AffiliatePage';

/** Logged-in affiliate dashboards, one clean browser each (re-used across checks in one test). */
export class AffiliateBoards {
  private users: AffiliateUser[] = [];
  private ctxs: BrowserContext[] = [];
  constructor(private browser: Browser, private cfg: AffiliateConfig) {}
  async open() {
    for (const a of this.cfg.affiliates) { const { ctx, page } = await loginFresh(this.browser, a); this.ctxs.push(ctx); this.users.push(new AffiliateUser(page, a)); }
    return this;
  }
  async close() { for (const c of this.ctxs) await c.close().catch(() => {}); }

  /**
   * After a purchase: the expected affiliate (index, or null = nobody) must show this customer's sale with the right
   * commission, and no other affiliate may show it. Refreshes for up to 3 minutes (sales can take a moment to appear).
   */
  async verify(customerEmail: string, expected: number | null, label: string, minSales = 1) {
    const want = expectedCommission(this.cfg);
    const end = Date.now() + (Number(process.env.AFF_WAIT_SEC || 180) * 1000);
    let seen: (Awaited<ReturnType<AffiliateUser['saleFor']>>)[] = [];
    while (Date.now() < end) {
      seen = [];
      for (const u of this.users) seen.push(await u.saleFor(customerEmail, this.cfg.productId).catch(() => null));
      if (expected === null || (seen[expected] && seen[expected]!.count >= minSales)) break;
      await this.users[0].page.waitForTimeout(20000);
    }
    const who = seen.map((s, i) => (s ? this.cfg.affiliates[i].name : null)).filter(Boolean);
    const msg = `${label}: sale by ${customerEmail} credited to ${who.join(', ') || 'nobody'}`;
    if (expected === null) {
      console.log(`>>> CHECK ${who.length ? '❌' : '✅'} ${msg} (expected: nobody)`);
      expect(who, `${label}: no affiliate should get this sale`).toEqual([]);
      return;
    }
    const name = this.cfg.affiliates[expected].name;
    const others = seen.map((s, i) => (s && i !== expected ? this.cfg.affiliates[i].name : null)).filter(Boolean);
    const row = seen[expected];
    const got = row ? Number(String(row.commission).replace(/[^\d.]/g, '')) : NaN;
    const commissionOk = row ? Math.abs(got - want) < 0.011 : false;
    console.log(`>>> CHECK ${row && !others.length && commissionOk ? '✅' : '❌'} ${msg} (expected: ${name}, commission ${want})${row ? ` - commission shown: ${row.commission}` : ''}`);
    Logger.info('AFFILIATE', msg);
    if (minSales > 1) {
      const n = row ? row.count : 0;
      console.log(`>>> CHECK ${n >= minSales ? '✅' : '❌'} ${label}: ${name} has ${n} sale(s) of ${customerEmail} (expected ${minSales})`);
      expect(n, `${label}: ${name} should have ${minSales} sales of ${customerEmail}`).toBeGreaterThanOrEqual(minSales);
    }
    expect(row, `${label}: ${name} should have the sale of ${customerEmail}`).toBeTruthy();
    expect(others, `${label}: only ${name} should have this sale`).toEqual([]);
    expect(got, `${label}: commission for ${name}`).toBeCloseTo(want, 2);
  }
}
