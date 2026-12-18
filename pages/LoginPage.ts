import { Page, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { TestContext } from '../utils/test-context';

// Where the logged-in session (cookies/localStorage) gets saved after a
// successful login, and where playwright.config.ts loads it back from for
// the NEXT run. Keeps every run "already logged in" without needing to keep
// any browser window open in the background -- see playwright.config.ts for
// how this file gets loaded into the browser context before the test starts.
// each account profile (user / test) has its own saved session
export { STORAGE_STATE_FILE as STORAGE_STATE_PATH } from '../utils/account-profile';
import { STORAGE_STATE_FILE as STORAGE_STATE_PATH, ONE_OFF_LOGIN, loginAccount, isWhiteLabel, whiteLabelAccount, APP_URL } from '../utils/account-profile';
import { softFail } from '../utils/soft';

export class LoginPage {
  private skippedLogin = false;

  constructor(private page: Page, private context: TestContext) {}

  public async openLogin(): Promise<void> {
    this.context.recordStep('Open Login Page');
    if (isWhiteLabel()) {
      const wl = whiteLabelAccount();
      if (!wl.url || !wl.email || !wl.password) throw new Error('White label: the address, email or password is missing - fill them in on the dashboard (Settings -> White label).');
      Logger.info('LOGIN', `White label app: ${APP_URL} (login ${wl.email})`);
    }
    await PopupHandler.keepChatOutOfTheWay(this.page); // the chat widget can cover buttons later in the flow

    // A saved session may already be loaded into this browser context (see
    // playwright.config.ts's storageState). Check whether we're already
    // authenticated BEFORE loading the login form at all -- if the saved
    // cookies are still valid, this lets the whole login step become a
    // fast no-op instead of re-submitting credentials every single run.
    await this.page.goto('/projects', { waitUntil: 'domcontentloaded' }).catch(softFail('LoginPage.ts:37 goto "/projects", { waitUntil: "domcontentloa'));
    // wait for EITHER the app (logged in) or the login form (no / expired session), then make sure the app did not
    // bounce to /login a moment later (an expired session shows "Projects" for an instant first)
    const projects = this.page.getByRole('link', { name: 'Projects' });
    const emailBox = this.page.getByRole('textbox', { name: 'Email ID' });
    const state = await Promise.race([
      projects.waitFor({ state: 'visible', timeout: 20000 }).then(() => 'in' as const),
      emailBox.waitFor({ state: 'visible', timeout: 20000 }).then(() => 'out' as const),
    ]).catch(() => 'out' as const);
    let alreadyLoggedIn = state === 'in';
    if (alreadyLoggedIn) {
      await this.page.waitForTimeout(2500);
      alreadyLoggedIn = !this.onLoginPage() && (await projects.isVisible().catch(() => false));
    }

    if (alreadyLoggedIn) {
      Logger.info('LOGIN', `✅ Reusing the saved session of ${loginAccount().email} — already logged in, skipping the login form.`);
      this.skippedLogin = true;
      await PopupHandler.dismissKnownPopups(this.page);
      return;
    }

    Logger.info('LOGIN', 'No valid saved session — opening login page...');
    await this.page.goto('/login', { waitUntil: 'domcontentloaded' }).catch((e) => Logger.warn('LOGIN', `Opening the login page: ${String(e.message).split('\n')[0]}`));
    await PopupHandler.dismissKnownPopups(this.page);
  }

  private onLoginPage(): boolean {
    try { return /\/login/i.test(new URL(this.page.url()).pathname); } catch { return false; }
  }

  public async login(email: string, pass: string): Promise<void> {
    if (this.skippedLogin) {
      const formShown = await this.page.getByRole('textbox', { name: 'Email ID' }).isVisible().catch(() => false);
      if (!this.onLoginPage() && !formShown) {
        Logger.info('LOGIN', 'Already logged in via saved session — nothing to submit.');
        return;
      }
      // the saved session expired after all: log in for real (and save a fresh session below)
      Logger.info('LOGIN', 'The saved session has expired — logging in.');
      this.skippedLogin = false;
      if (!this.onLoginPage()) await this.page.goto('/login', { waitUntil: 'domcontentloaded' }).catch(softFail('LoginPage.ts:78 goto "/login", { waitUntil: "domcontentloaded'));
    }

    this.context.recordStep('Submit Login Credentials');
    Logger.info('LOGIN', `Logging in as: ${email}`);

    const emailInput = this.page.getByRole('textbox', { name: 'Email ID' });
    // the login form may not load when the internet drops for a moment: reload it (up to ~3 min) before giving up
    for (let i = 1; i <= 6; i++) {
      // wait for EITHER the login form OR the app (when /login redirects into the app) - no 20 s wait for a form that never comes
      const seen = await Promise.race([
        emailInput.waitFor({ state: 'visible', timeout: 20000 }).then(() => 'form' as const),
        this.page.getByRole('link', { name: 'Projects' }).waitFor({ state: 'visible', timeout: 20000 }).then(() => 'app' as const),
      ]).catch(() => 'none' as const);
      if (seen === 'form') break;
      // /login sent us into the app: the session is valid after all
      if (seen === 'app' && !this.onLoginPage()) {
        Logger.info('LOGIN', 'Already logged in (the login page opened the app) - nothing to submit.');
        return;
      }
      if (i === 6) break;
      Logger.warn('LOGIN', `The login page did not load (try ${i}/5, internet or site slow?) - loading it again`);
      await this.page.goto('/login', { waitUntil: 'domcontentloaded' }).catch(softFail('LoginPage.ts:95 goto "/login", { waitUntil: "domcontentloaded'));
      await this.page.waitForTimeout(5000);
    }
    await expect(emailInput, 'The login page did not load - check the internet connection').toBeVisible({ timeout: 10000 });
    await emailInput.fill(email);

    const passInput = this.page.getByRole('textbox', { name: 'Password' });
    await expect(passInput).toBeVisible({ timeout: 20000 });
    await passInput.fill(pass);

    await PopupHandler.dismissKnownPopups(this.page);

    const submitBtn = this.page.getByRole('button', { name: 'Login Now' });
    await expect(submitBtn).toBeVisible({ timeout: 15000 });
    await submitBtn.click();

    await PopupHandler.dismissKnownPopups(this.page);
    await expect(this.page.getByRole('link', { name: 'Projects' })).toBeVisible({ timeout: 35000 });
    Logger.info('LOGIN', 'Login successful. Projects link verified.');

    // Save this freshly authenticated session so the NEXT run (even a
    // completely different flow/spec) can skip the login form entirely.
    if (ONE_OFF_LOGIN) { Logger.info('LOGIN', 'One-off login for this run - session not saved.'); return; }
    try {
      fs.mkdirSync(path.dirname(STORAGE_STATE_PATH), { recursive: true });
      await this.page.context().storageState({ path: STORAGE_STATE_PATH });
      Logger.info('LOGIN', '💾 Session saved — future runs will skip login automatically.');
    } catch (e) {
      Logger.warn('LOGIN', `Could not save session for reuse: ${(e as Error).message}`);
    }
  }
}
