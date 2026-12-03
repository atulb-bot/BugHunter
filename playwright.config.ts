import { defineConfig, devices } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { STORAGE_STATE_FILE, APP_URL } from './utils/account-profile';

// If a previous run saved a logged-in session (see pages/LoginPage.ts), load
// it into every new browser context so runs start already authenticated --
// no separate browser window needs to stay open, and no spec files needed
// to change. Simply absent on a fresh checkout / after it expires, in which
// case LoginPage falls back to a normal login and saves a fresh one.
// the saved session of THIS login (profile + email, see utils/account-profile.ts): after changing the login in Settings
// there is none yet, so the run logs in for real instead of reusing the previous account's cookies
const savedStorageState = fs.existsSync(STORAGE_STATE_FILE) ? STORAGE_STATE_FILE : undefined;

/** Which browsers to run: BROWSERS=chromium,firefox,edge (default: chromium only). */
function wantedBrowsers(): string[] {
  const list = (process.env.BROWSERS || 'chromium').split(',').map((b) => b.trim().toLowerCase()).filter(Boolean);
  return list.length ? list : ['chromium'];
}

/**
 * Only when started from the dashboard (npm run dashboard): lets it show a live view of the browser.
 * Each parallel worker gets its own port (9333, 9334, ...). Chromium and Edge only - Firefox has no such port.
 */
// Keep the page running at full speed even when its window is MINIMISED or covered by other windows
// (otherwise Chrome / Edge pause timers and animations, and steps like the funnel builder look "stuck").
const KEEP_RUNNING = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
function cdpArgs(): string[] {
  if (!process.env.PW_CDP_PORT) return [...KEEP_RUNNING];
  return [...KEEP_RUNNING, `--remote-debugging-port=${Number(process.env.PW_CDP_PORT) + Number(process.env.TEST_PARALLEL_INDEX || 0)}`, '--remote-allow-origins=*'];
}

// headless runs nobody watches: no per-action pause (faster); headed keeps 150ms so the run is watchable. SLOW_MO=n overrides
const SLOW_MO = process.env.SLOW_MO !== undefined ? Number(process.env.SLOW_MO) || 0 : process.env.HEADLESS === '1' ? 0 : 150;

export default defineConfig({
  testDir: './tests',
  timeout: 180000,
  expect: {
    timeout: 15000,
  },
  fullyParallel: false,
  workers: 1,
  // 'list' = same console output as before. run-mode-reporter decides whether a
  // single-test run keeps the browser open at the end (see utils/run-mode-reporter.ts).
  // 'html' also writes playwright-report/ (opened from the dashboard's "Playwright report" link)
  reporter: [['list'], ['html', { open: 'never' }], ['./utils/run-mode-reporter.ts']],
  use: {
    baseURL: APP_URL, // app.flexifunnels.com, or the white-label address (Profile = White label)
    // Every click / fill / page load without its own timeout gives up after this, instead of blocking for the
    // whole test timeout (which specs raise to 12-180 min). 2 minutes: the app's own pop-ups / loaders can cover a
    // button for well over 30s (30s made the funnel builds fail). Manual steps (waitForManualStep) are not affected.
    actionTimeout: Number(process.env.ACTION_TIMEOUT_MS) || 120000, // ACTION_TIMEOUT_MS to try a shorter one
    navigationTimeout: 120000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    // Injects a CSS rule into EVERY page before any script runs
    extraHTTPHeaders: {},
    // Loads the saved logged-in session (if any) — see the comment above and
    // pages/LoginPage.ts. process.env.FF_FRESH_LOGIN=1 bypasses it for a run
    // that should force a real, fresh login (e.g. testing the login flow
    // itself, or switching test accounts).
    storageState: process.env.FF_FRESH_LOGIN === '1' ? undefined : savedStorageState,
    // Always show the actual browser window — without this, `npx playwright
    // test` defaults to headless and nothing visibly pops up even though
    // the run is happening. This removes the need to remember `--headed`.
    headless: process.env.HEADLESS === '1', // dashboard "Mode: Headless" sets HEADLESS=1; default shows the browser
    launchOptions: {
      slowMo: SLOW_MO, // small per-action pause so the run is actually watchable, not just a flash
    },
  },
  // Browsers. Only Chromium runs unless BROWSERS says otherwise, so every existing command behaves as before.
  //   BROWSERS=chromium,firefox,edge   (the dashboard sets this from its "Browsers" choice)
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions: { slowMo: SLOW_MO, args: cdpArgs() } },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 }, launchOptions: { slowMo: SLOW_MO } },
    },
    {
      name: 'edge', // the Microsoft Edge installed on this computer
      use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: { width: 1440, height: 900 }, launchOptions: { slowMo: SLOW_MO, args: cdpArgs() } },
    },
  ].filter((p) => wantedBrowsers().includes(p.name)),
});