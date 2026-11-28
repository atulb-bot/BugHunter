import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { AppsPage, AppName } from '../pages/AppsPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { isAppUrl, isWhiteLabel } from '../utils/account-profile';

/**
 * APP SMOKE TESTS: each app on the Apps page launches and loads properly (nothing is created).
 *   npm run app:smoke            SMOKE_APPS="Leads Navigator,Flexi Cookie Consent"  to pick some
 */
const APPS: AppName[] = ['Flexi AI Site Builder', 'Flexi Website Cloner', 'Leads Navigator', 'Flexi Cookie Consent', 'Flexi AI Marketing Agent', 'Timeline Domination'];
const report: { s: '✅' | '⚠️' | '❌'; t: string }[] = [];
const say = (s: '✅' | '⚠️' | '❌', t: string) => { report.push({ s, t }); console.log(`>>> CHECK ${s} ${t}`); };

test('App smoke tests: each app launches and loads', async ({ page }, info) => {
  test.setTimeout(30 * 60 * 1000);
  const apps = process.env.SMOKE_APPS ? (process.env.SMOKE_APPS.split(',').map((a) => a.trim()) as AppName[]) : APPS;
  console.log('='.repeat(64)); console.log('>>> FLOW STARTED: App smoke tests'); console.log('='.repeat(64));
  console.log(`>>> [STEP 1/${apps.length + 1}] Login ...`);
  const login = new LoginPage(page, new TestContext('regular'));
  await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
  console.log(`>>> [STEP 1/${apps.length + 1}] Login ✔ done`);
  let i = 1;
  for (const app of apps) {
    i++; console.log(`>>> [STEP ${i}/${apps.length + 1}] ${app} ...`);
    let status = 0; const t0 = Date.now();
    const onResp = (r: import('@playwright/test').Response) => { if (r.request().isNavigationRequest() && r.frame().parentFrame() === null) status = r.status(); };
    page.context().on('response', onResp);
    try {
      const appPage = await new AppsPage(page).launchApp(app);
      await appPage.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await appPage.waitForTimeout(2500);
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      const err = await appPage.getByText(/^\s*(404|page not found|not found|something went wrong|internal server error|access denied|unauthori[sz]ed)\b/i).first().isVisible().catch(() => false);
      const ui = (await appPage.locator('h1:visible, h2:visible, nav:visible, button:visible, a:visible').count().catch(() => 0));
      const title = (await appPage.title().catch(() => '')) || '';
      await info.attach(`${app}`, { body: await appPage.screenshot(), contentType: 'image/png' });
      if (status >= 400 || err) say('❌', `${app}: opened an error page${status >= 400 ? ` (HTTP ${status})` : ''} at ${appPage.url()}`);
      else if (isAppUrl(appPage.url()) && /\/apps\/?$/.test(new URL(appPage.url()).pathname) && appPage === page) say('❌', `${app}: Launch did not open the app`);
      else if (ui < 3) say('⚠️', `${app}: opened ${appPage.url()} but the page looks empty`);
      else say('✅', `${app}: launches and loads (${secs}s) - "${title.slice(0, 60)}" at ${appPage.url()}`);
      if (appPage !== page) await appPage.close().catch(() => {});
    } catch (e) {
      const msg = String((e as Error).message).split('\n')[0];
      // a white-label account only has some of the apps: a missing one is not a failure there
      say(isWhiteLabel() && /is not on this account's Apps page/.test(msg) ? '⚠️' : '❌', `${app}: ${msg}`);
    }
    finally { page.context().off('response', onResp); }
    console.log(`>>> [STEP ${i}/${apps.length + 1}] ${app} ✔ done`);
  }
  const bad = report.filter((r) => r.s === '❌').length, warn = report.filter((r) => r.s === '⚠️').length;
  console.log('#'.repeat(64)); console.log(`>>> ${bad ? '❌ CHECK FINISHED WITH PROBLEMS' : '✅ FLOW COMPLETED SUCCESSFULLY: App smoke tests'}`);
  console.log(`    Result: ${report.length - bad - warn} ok, ${warn} warning(s), ${bad} problem(s)`); console.log('#'.repeat(64));
  expect(bad, report.filter((r) => r.s === '❌').map((r) => r.t).join('\n')).toBe(0);
});
