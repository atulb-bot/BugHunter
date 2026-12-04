import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { AppsPage, AppName } from '../pages/AppsPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { APP_URL, PROFILE, isWhiteLabel, whiteLabelAccount, gatewayAccountName, GatewayKind } from '../utils/account-profile';

/**
 * PRE-FLIGHT CHECK (read-only, about 20-40 s): is this account ready for the flows about to run?
 *   npm run preflight                                   login + app home + gateway names
 *   PREFLIGHT_APPS="FlexiViral,Flexi Membership" npm run preflight     + those apps must be on the Apps page
 *   PREFLIGHT_GATEWAYS=stripe,cashfree                  which gateway account names must be filled in (default: stripe)
 * The dashboard runs it before a scheduled batch: if it fails, the batch is skipped and the result says
 * "account setup" instead of every flow failing 10 minutes in. Nothing is created, changed or switched on.
 * Gateways: only the account NAMES in Settings -> Product setup -> Gateway accounts are checked here - their row on
 * Payment Integrations is inside the product wizard, which would create a draft product.
 */
const say = (ok: boolean | 'warn', t: string) => console.log(`>>> CHECK ${ok === 'warn' ? '⚠️' : ok ? '✅' : '❌'} ${t}`);

test('Pre-flight: account ready for the run', async ({ page }) => {
  test.setTimeout(3 * 60 * 1000);
  const apps = (process.env.PREFLIGHT_APPS || '').split(',').map((a) => a.trim()).filter(Boolean) as AppName[];
  const gateways = (process.env.PREFLIGHT_GATEWAYS ?? 'stripe').split(',').map((g) => g.trim().toLowerCase()).filter((g) => /^(stripe|razorpay|cashfree|paddle)$/.test(g)) as GatewayKind[];
  const total = 3 + (apps.length ? 1 : 0);
  const problems: string[] = [];
  let n = 0;
  const step = (t: string) => console.log(`>>> [STEP ${++n}/${total}] ${t} ...`);
  const done = (t: string) => console.log(`>>> [STEP ${n}/${total}] ${t} ✔ done`);
  console.log('='.repeat(64)); console.log(`>>> FLOW STARTED: Pre-flight check (${PROFILE} account, ${APP_URL})`); console.log('='.repeat(64));

  // 1. settings that every flow needs (no browser)
  step('Settings for this account');
  if (isWhiteLabel() && !whiteLabelAccount().url) problems.push('White label: no app address in Settings -> White label.');
  if (!TEST_CREDENTIALS.email || !TEST_CREDENTIALS.password) problems.push(`No login for the ${PROFILE} account (Settings -> account / run-panel login).`);
  for (const g of gateways) {
    const name = gatewayAccountName(g);
    if (name) say(true, `${g} account name set: "${name}"`);
    else problems.push(`No ${g} account name in Settings -> Product setup -> Gateway accounts (flows that pay with ${g} will stop at the payment step).`);
  }
  if (problems.length) problems.forEach((p) => say(false, p));
  else say(true, 'Login and gateway names are set');
  done('Settings for this account');

  // 2. login (saved session or a real login)
  step('Log in');
  const t0 = Date.now();
  try {
    const login = new LoginPage(page, new TestContext('regular'));
    await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
    say(true, `Logged in (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (e) {
    const msg = String((e as Error).message).split('\n')[0];
    problems.push(`Login failed: ${msg}`); say(false, `Login failed: ${msg}`);
  }
  done('Log in');

  // 3. the app answers (no error page) - only when logged in
  step('App home loads');
  if (!problems.some((p) => p.startsWith('Login failed'))) {
    let status = 0;
    const resp = await page.goto(`${APP_URL}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((e) => { problems.push(`App home did not open: ${String(e.message).split('\n')[0]}`); return null; });
    if (resp) status = resp.status();
    const err = await page.getByText(/^\s*(404|page not found|something went wrong|internal server error|access denied|unauthori[sz]ed)\b/i).first()
      .waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
    if (status >= 400 || err) { problems.push(`App home shows an error${status >= 400 ? ` (HTTP ${status})` : ''} at ${page.url()}`); say(false, problems[problems.length - 1]); }
    else if (/\/login(\?|$)/.test(page.url())) { problems.push('Still on the login page after logging in (session not accepted).'); say(false, problems[problems.length - 1]); }
    else if (resp) say(true, `App home opened (${page.url()})`);
  } else say('warn', 'Skipped - not logged in');
  done('App home loads');

  // 4. the apps the coming flows need are on this account
  if (apps.length) {
    step(`Apps on this account: ${apps.join(', ')}`);
    if (!problems.some((p) => /^Login failed|^Still on the login/.test(p))) {
      const ap = new AppsPage(page);
      await ap.openAppsList();
      for (const app of apps) {
        const launch = await ap.findLaunch(app, 12000);
        if (launch) say(true, `${app} is on the Apps page`);
        else { problems.push(`"${app}" is not on this account's Apps page - flows that use it cannot run here.`); say(false, problems[problems.length - 1]); }
      }
    } else say('warn', 'Skipped - not logged in');
    done(`Apps on this account: ${apps.join(', ')}`);
  }

  console.log('#'.repeat(64));
  console.log(problems.length ? '>>> ❌ PRE-FLIGHT FOUND ACCOUNT SETUP PROBLEMS' : '>>> ✅ FLOW COMPLETED SUCCESSFULLY: Pre-flight check');
  for (const p of problems) console.log(`    - ${p}`);
  console.log('#'.repeat(64));
  expect(problems, `Account setup: ${problems.join(' | ')}`).toEqual([]);
});
