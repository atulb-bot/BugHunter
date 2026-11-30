/**
 * Written by Claude Code (BugHunter) on 2026-11-30 for ticket 42496 - NOT REVIEWED YET.
 * Scenario: the Constant Contact reconnect fix. Connect a new Constant Contact account, then do Add New -> ConstantContact
 * -> Connect again with the SAME account: we must land back on Settings with no error, the original connection keeps its
 * name + Connected status, no second working connection appears, and the form stays connected. Then: a test lead reaches
 * the list, the AI connector shows the lists with no "expired" message, Mailchimp / GetResponse still reconnect.
 *
 * Profile: Test only (FF_ACCOUNT=test). The Constant Contact / Mailchimp sign-ins are done BY A PERSON in the test browser
 * (waitForManualStep) - no third-party logins are stored or typed by this script.
 * The Autoresponder Integrations screen was never recorded, so its locators are best guesses (marked TODO(review));
 * wherever a guess fails, the step asks for a manual check instead of hanging.
 * Optional: CC_FORM_URL = the published page with the form linked to Constant Contact (the lead step fills it by itself).
 *
 * Run: dashboard -> gen:constant-contact-reconnect.spec.ts with Profile = Test, or
 *   $env:FF_ACCOUNT="test"; npx playwright test -c generated/playwright.config.ts generated/constant-contact-reconnect.spec.ts --headed
 * Only after review: move it to tests/ (plus an npm script and a dashboard card).
 */
import { test, expect, Page, Locator } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { TestContext } from '../utils/test-context';
import { FlowReporter } from '../utils/flow-reporter';
import { APP_URL, PROFILE, isAppUrl, loginAccount } from '../utils/account-profile';
import { waitForManualStep } from '../utils/manual-assist';
import { Helpers } from '../utils/helpers';

const CC = /constant\s*contact/i;
const ERROR_TEXT = /something went wrong|went wrong|\berror\b|failed to connect|already (exists|connected)|invalid (state|token|grant)/i;
const NOT_WORKING = /not connected|disconnected|inactive|expired|unnamed/i;

type Row = { text: string; working: boolean };

const visible = (l: Locator, timeout = 15000) => l.waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false);

async function shot(page: Page, name: string) {
  const body = await page.screenshot({ fullPage: true }).catch(() => null);
  if (body) await test.info().attach(name, { body, contentType: 'image/png' });
}

/** A manual check: the person looks and presses "I've done it - continue" only if it is OK. Timeout = the check failed. */
async function manualCheck(page: Page, step: string, what: string, minutes = 10) {
  const ok = await waitForManualStep(page, step, `${what} Press continue ONLY if it is correct; if not, let it time out or stop the run.`, undefined, minutes);
  expect(ok, `Manual check not confirmed: ${step}`).toBe(true);
}

function onIntegrationsPage(page: Page) {
  return isAppUrl(page.url()) && /integrat|autorespond|setting/i.test(page.url());
}

async function openIntegrations(page: Page) {
  // TODO(review): record the real path (Settings -> Autoresponder Integrations) and replace these guesses
  await page.goto('/settings', { waitUntil: 'domcontentloaded' }).catch(() => {});
  const tab = page.getByRole('link', { name: /autoresponder/i }).or(page.getByRole('tab', { name: /autoresponder/i })).or(page.getByText(/autoresponder integrations?/i)).first();
  if (await visible(tab)) await tab.click();
  const ready = await visible(page.getByRole('button', { name: /add new/i }).first(), 20000);
  if (!ready) {
    const ok = await waitForManualStep(page, 'Open Autoresponder Integrations',
      'Open Settings -> Autoresponder Integrations in the test browser.',
      () => visible(page.getByRole('button', { name: /add new/i }).first(), 1000));
    expect(ok, 'Could not open Settings -> Autoresponder Integrations').toBe(true);
  }
  await Helpers.waitForAppReady(page).catch(() => {});
}

/** The rows for one provider on the integrations list. TODO(review): adjust if the list is cards, not a table. */
async function providerRows(page: Page, provider: RegExp): Promise<Row[]> {
  await page.waitForTimeout(1500);
  const rows = page.locator('table tbody tr').filter({ hasText: provider });
  const texts = (await rows.allInnerTexts().catch(() => [] as string[])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return texts.map((text) => ({ text, working: /\bconnected\b/i.test(text) && !NOT_WORKING.test(text) }));
}

const working = (rows: Row[]) => rows.filter((r) => r.working);

/** Add New -> <provider> -> Connect, then a PERSON signs in to the provider; returns when we are back in the app. */
async function connectThroughAddNew(page: Page, provider: RegExp, providerName: string, signInWhat: string) {
  const addNew = page.getByRole('button', { name: /add new/i }).first();
  await expect(addNew, 'Add New button not found').toBeVisible({ timeout: 15000 });
  await addNew.click();

  // TODO(review): the provider picker + Connect button locators are guesses
  const dialog = page.locator('[role="dialog"], .modal.show, .modal-content').last();
  const scope = (await visible(dialog, 5000)) ? dialog : page;
  const option = scope.getByRole('option', { name: provider }).or(scope.getByRole('button', { name: provider })).or(scope.getByText(provider)).first();
  if (await visible(option, 10000)) await option.click();
  else await waitForManualStep(page, `Choose ${providerName}`, `In the Add New window, choose ${providerName}.`, undefined, 3);

  const popupP = page.context().waitForEvent('page', { timeout: 20000 }).catch(() => null);
  const connect = scope.getByRole('button', { name: /^\s*connect\b/i }).first();
  if (await visible(connect, 10000)) await connect.click();
  else await waitForManualStep(page, `Click Connect (${providerName})`, `Click Connect for ${providerName}.`, undefined, 3);
  const popup = await popupP;

  const backInApp = async () => (popup ? popup.isClosed() : true) && isAppUrl(page.url()) && !/oauth|authorize|login\.|signin/i.test(page.url());
  const ok = await waitForManualStep(popup || page, `Sign in to ${providerName}`, signInWhat,
    async () => { await page.waitForTimeout(1000); return (await backInApp()) && onIntegrationsPage(page); }, 10);
  expect(ok, `Did not come back to Settings after signing in to ${providerName}`).toBe(true);
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForTimeout(3000);
}

async function expectNoError(page: Page, what: string) {
  const err = page.locator('.toast, .alert-danger, .swal2-popup, [role="alert"], .error, .invalid-feedback').filter({ hasText: ERROR_TEXT }).first();
  const shown = await visible(err, 4000);
  const msg = shown ? (await err.innerText().catch(() => '')).trim() : '';
  expect(shown, `${what}: an error was shown - "${msg}"`).toBe(false);
  expect(onIntegrationsPage(page), `${what}: did not return to Settings (now on ${page.url()})`).toBe(true);
}

test('Ticket 42496: Constant Contact reconnect keeps one working connection', async ({ page, browser }) => {
  test.skip(PROFILE !== 'test', 'Ticket 42496 is checked on the Test profile only (FF_ACCOUNT=test).');
  test.setTimeout(90 * 60 * 1000);
  const flow = new FlowReporter('Ticket 42496 - Constant Contact reconnect', 11, { App: APP_URL, Profile: PROFILE });
  const ctx = flow.bind({ originalName: '', workingAfterFirst: 0 });

  await flow.step('Log in', async () => {
    const login = new LoginPage(page, new TestContext('regular'));
    await login.openLogin();
    const acc = loginAccount();
    await login.login(acc.email, acc.password);
    await Helpers.waitForAppReady(page);
  });

  await flow.step('Open Autoresponder Integrations', async () => {
    await openIntegrations(page);
    await shot(page, '01-integrations-before');
  });

  await flow.step('Connect a new Constant Contact account', async () => {
    const before = await providerRows(page, CC);
    await connectThroughAddNew(page, CC, 'Constant Contact',
      'Sign in to a Constant Contact account that is NOT connected yet and allow access. The test continues when you are back on Settings.');
    await expectNoError(page, 'First connect');
    await openIntegrations(page);
    const after = await providerRows(page, CC);
    await shot(page, '02-after-first-connect');
    const fresh = working(after).find((r) => !before.some((b) => b.text === r.text));
    if (fresh) {
      ctx.originalName = fresh.text;
      ctx.workingAfterFirst = working(after).length;
      console.log(`    New Constant Contact connection: "${fresh.text}" (working connections: ${ctx.workingAfterFirst})`);
    } else {
      // TODO(review): the row reader found nothing new (list layout?) - fall back to a person
      await manualCheck(page, 'New connection shows Connected', 'Check that the new Constant Contact connection shows Connected. Note its name.');
      ctx.workingAfterFirst = working(after).length;
    }
  });

  await flow.step('Lists load for the new connection', async () => {
    // TODO(review): automate once the lists UI is recorded
    await manualCheck(page, 'Constant Contact lists load', 'Open the new Constant Contact connection and check that its lists load (no error, not empty).');
  });

  await flow.step('Connect a page form to Constant Contact', async () => {
    await manualCheck(page, 'Form connected to Constant Contact',
      'In a funnel page, connect one form to the new Constant Contact connection (pick a list), save and publish. Then come back to Settings -> Autoresponder Integrations.', 15);
    await openIntegrations(page);
  });

  await flow.step('Reconnect with the SAME Constant Contact account', async () => {
    await connectThroughAddNew(page, CC, 'Constant Contact',
      'Sign in with the SAME Constant Contact account as before and allow access. The test continues when you are back on Settings.');
    await shot(page, '03-after-reconnect');
    await expectNoError(page, 'Reconnect');
  });

  await flow.step('Original connection kept, no second working connection', async () => {
    await openIntegrations(page);
    const rows = await providerRows(page, CC);
    await shot(page, '04-integrations-after-reconnect');
    const unnamed = rows.filter((r) => /unnamed/i.test(r.text) && !r.working);
    if (unnamed.length) console.log(`    Leftover inactive "Unnamed" entries (expected, can be deleted): ${unnamed.length}`);
    if (ctx.originalName) {
      const original = rows.find((r) => r.text === ctx.originalName);
      expect(original, `The original connection "${ctx.originalName}" changed or disappeared. Rows now: ${rows.map((r) => r.text).join(' | ')}`).toBeTruthy();
      expect(original!.working, `The original connection is no longer Connected: "${original!.text}"`).toBe(true);
      expect(working(rows).length, `A second working Constant Contact connection appeared: ${working(rows).map((r) => r.text).join(' | ')}`).toBe(ctx.workingAfterFirst);
    } else {
      await manualCheck(page, 'Original kept, no duplicate',
        'Check: the original Constant Contact connection has the SAME name and is Connected, and there is NO second Connected Constant Contact entry (an inactive "Unnamed" one is fine).');
    }
  });

  await flow.step('Form is still connected', async () => {
    await manualCheck(page, 'Form still connected', 'Open the page form from step 5: it must still be linked to the original Constant Contact connection and list.');
  });

  await flow.step('Test lead reaches the Constant Contact list', async () => {
    const email = `qa-bh-cc-${Date.now()}@example.com`;
    const formUrl = (process.env.CC_FORM_URL || '').trim();
    if (formUrl) {
      // the visitor is a brand-new browser, never the logged-in session
      const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      try {
        const p = await visitor.newPage();
        await p.goto(formUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
        const emailBox = p.locator('input[type="email"], input[name*="email" i]').first();
        await expect(emailBox, 'No email field on the form page').toBeVisible({ timeout: 20000 });
        const nameBox = p.locator('input[name*="name" i]:not([type="email"])').first();
        if (await visible(nameBox, 2000)) await nameBox.fill('QA BH Lead');
        await emailBox.fill(email);
        await p.locator('button[type="submit"], input[type="submit"], button:has-text("Submit")').first().click();
        await p.waitForTimeout(5000);
        await shot(p, '05-lead-submitted');
        console.log(`    Test lead submitted: ${email}`);
      } finally { await visitor.close(); }
    } else {
      await manualCheck(page, 'Submit a test lead', `Open the published page with the form and submit a lead with the email ${email}.`, 10);
    }
    await manualCheck(page, 'Lead in Constant Contact', `In Constant Contact, open the list linked to the form and check that ${email} is there (it can take a minute).`, 15);
  });

  await flow.step('AI connector shows the lists, no "expired"', async () => {
    await manualCheck(page, 'AI connector lists',
      'In ChatGPT or Claude connected to the Test account, ask "show my Constant Contact lists". Lists must come back with NO "expired" message.', 15);
  });

  await flow.step('Mailchimp or GetResponse still reconnects', async () => {
    await openIntegrations(page);
    const other = /mailchimp|get\s*response/i;
    const before = working(await providerRows(page, other)).length;
    await connectThroughAddNew(page, other, 'Mailchimp or GetResponse',
      'Pick Mailchimp OR GetResponse, sign in with the account that is already connected and allow access. The test continues when you are back on Settings.');
    await expectNoError(page, 'Mailchimp / GetResponse reconnect');
    await openIntegrations(page);
    const after = working(await providerRows(page, other)).length;
    await shot(page, '06-other-provider-reconnect');
    if (before) expect(after, 'Mailchimp / GetResponse: the working connection count changed after a reconnect').toBe(before);
    else await manualCheck(page, 'Mailchimp / GetResponse connected', 'Check that the Mailchimp / GetResponse connection shows Connected and its lists load.');
  });

  flow.completed({ 'Original connection': ctx.originalName || '(checked by hand)' });
});
