import { test, expect, Page } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { FlowReporter } from '../utils/flow-reporter';
import { APP_URL, APP_HOST, DEFAULT_APP_URL, isWhiteLabel, whiteLabelAccount } from '../utils/account-profile';
import { softFail } from '../utils/soft';

/**
 * WHITE LABEL ACCESS CHECK (read-only, nothing is created):
 *   1. a real login on the client's login page (a fresh browser, no saved session)
 *   2. the client dashboard pages open: Dashboard, Projects, Products, Funnel, Apps
 *   3. domain + branding: every page stays on the client's domain, and the page titles do not say "FlexiFunnels"
 * Runs on the White label profile only (dashboard: White label tab, or FF_ACCOUNT=whitelabel).
 */
const PAGES: [string, string, RegExp][] = [
  ['Dashboard', '/dashboard', /dashboard/i],
  ['Projects', '/projects', /projects?/i],
  ['Products', '/products', /products?/i],
  ['Funnel', '/funnels', /funnels?/i],
  ['Apps', '/apps', /apps/i],
];
const report: { s: '✅' | '⚠️' | '❌'; t: string }[] = [];
const say = (s: '✅' | '⚠️' | '❌', t: string) => { report.push({ s, t }); console.log(`>>> CHECK ${s} ${t}`); };
const hostOf = (u: string) => { try { return new URL(u).host; } catch { return ''; } };

test('White label: login, client dashboard, domain and branding', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  expect(isWhiteLabel(), 'This check is for the White label profile - run it from the dashboard\'s White label tab (or FF_ACCOUNT=whitelabel).').toBe(true);
  const wl = whiteLabelAccount();
  const flow = new FlowReporter('White label access check', 3, { App: APP_URL, Login: wl.email.replace(/^(.).*(@.*)$/, '$1***$2') });

  // a brand-new browser: no saved session, so the login form is really used
  const context = await browser.newContext({ baseURL: APP_URL, storageState: { cookies: [], origins: [] } });
  const page: Page = await context.newPage();
  try {
    await flow.step('Log in on the client\'s login page', async () => {
      expect(APP_HOST, 'The white-label address is still the FlexiFunnels app - set it in Settings -> White label').not.toBe(hostOf(DEFAULT_APP_URL));
      const login = new LoginPage(page, new TestContext('regular'));
      await login.openLogin();
      expect(hostOf(page.url()), `The login page opened on ${page.url()}, not on the client's domain`).toBe(APP_HOST);
      await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
      say('✅', `Logged in as ${wl.email.replace(/^(.).*(@.*)$/, '$1***$2')} on ${APP_HOST}`);
    });

    await flow.step('Open the client dashboard pages', async () => {
      for (const [name, path, urlRe] of PAGES) {
        const t0 = Date.now();
        const resp = await page.goto(`${APP_URL}${path}`, { waitUntil: 'domcontentloaded' }).catch(() => null);
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
        const url = page.url(), status = resp ? resp.status() : 0;
        const bounced = /\/login\b/i.test(new URL(url).pathname);
        const navOk = await page.getByRole('link', { name: 'Projects' }).first().waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false);
        if (status >= 400) say('❌', `${name}: HTTP ${status} at ${url}`);
        else if (bounced) say('❌', `${name}: sent back to the login page (session not kept)`);
        else if (!urlRe.test(new URL(url).pathname)) say('⚠️', `${name}: opened ${url} instead of ${path}`);
        else if (!navOk) say('⚠️', `${name}: opened, but the top menu did not show`);
        else say('✅', `${name}: opens (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      }
    });

    await flow.step('Check the domain and branding', async () => {
      const titles: string[] = [];
      for (const [name, path] of PAGES) {
        await page.goto(`${APP_URL}${path}`, { waitUntil: 'domcontentloaded' }).catch(softFail('whitelabel-access.spec.ts:65 goto "${APP_URL}${path}", { waitUntil: "domco'));
        await page.waitForTimeout(1500);
        const host = hostOf(page.url()), title = (await page.title().catch(() => '')) || '';
        titles.push(title);
        if (host !== APP_HOST) say('❌', `${name}: left the client's domain (${host})`);
        if (/flexi\s*funnels/i.test(title)) say('❌', `${name}: the page title says FlexiFunnels ("${title}")`);
      }
      // links on the pages that lead to the FlexiFunnels app instead of the client's domain
      const foreign = await page.locator('a[href*="app.flexifunnels.com"]').count().catch(() => 0);
      if (foreign) say('⚠️', `Apps page: ${foreign} link(s) still point to app.flexifunnels.com`);
      const brand = [...new Set(titles.map((t) => t.split(/\s[-|–]\s/).pop() || '').filter(Boolean))];
      say('✅', `Domain: every page stayed on ${APP_HOST}${brand.length ? ` · brand in titles: ${brand.join(', ')}` : ''}`);
      const apps = (await page.locator('h1, h2, h3, h4').allInnerTexts().catch(() => [] as string[])).map((x) => x.trim()).filter((x) => x && !/^all apps$/i.test(x));
      if (apps.length) say('✅', `Apps on this account: ${apps.join(', ')}`);
    });
  } finally {
    await context.close().catch(() => {});
  }

  const bad = report.filter((r) => r.s === '❌'), warn = report.filter((r) => r.s === '⚠️').length;
  const result = `${report.length - bad.length - warn} ok, ${warn} warning(s), ${bad.length} problem(s)`;
  if (bad.length) {
    console.log('#'.repeat(64)); console.log('>>> ❌ CHECK FINISHED WITH PROBLEMS'); console.log(`    Result: ${result}`); console.log('#'.repeat(64));
  } else flow.completed({ Domain: APP_HOST, Result: result });
  expect(bad.length, bad.map((r) => r.t).join('\n')).toBe(0);
});
