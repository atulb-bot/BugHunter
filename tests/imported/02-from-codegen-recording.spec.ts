// EXAMPLE 2 - a Playwright codegen recording turned into a dashboard script.
// How it was made:
//   1. npx playwright codegen https://app.flexifunnels.com/login     (click through the steps; copy the code)
//   2. replaced the recorded login (typed email/password) with LoginPage + TEST_CREDENTIALS
//   3. grouped the clicks into flow.step(...) so the dashboard shows each step
//   4. removed duplicate / accidental clicks from the recording
import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';
import { waitForManualStep } from '../../utils/manual-assist';         // "do it by hand, then Continue"
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';
import { generateRandomLetters } from '../../utils/helpers';

test('Recording: create a project', async ({ page }) => {
  test.setTimeout(10 * 60 * 1000);
  const ctx = new TestContext('regular');
  const name = `Imported demo ${generateRandomLetters(5)}`;
  const flow = new FlowReporter('Recording: create a project', 3, { Project: name });

  await flow.step('Log in', async () => {
    const login = new LoginPage(page, ctx);
    await login.openLogin();
    await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
  });

  await flow.step('Create the project (recorded clicks)', async () => {
    await page.getByRole('link', { name: 'Projects' }).click();
    await page.getByRole('button', { name: 'Create Project' }).first().click();
    await page.getByRole('textbox', { name: 'Project Name' }).fill(name);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
  });

  await flow.step('The project page opened', async () => {
    const opened = await page.waitForURL(/\/projects\/[^/]+$/, { timeout: 30000 }).then(() => true).catch(() => false);
    if (!opened) {
      // if something is in the way, ask the person running it, then carry on
      const ok = await waitForManualStep(page, 'Open the new project', `Open "${name}" in Projects, then press Continue.`, async () => /\/projects\/[^/]+$/.test(page.url()));
      expect(ok, 'The project page did not open').toBe(true);
    }
  });

  flow.completed({ Project: name, URL: page.url() });
  await keepBrowserOpenIfSingleRun(page);
});
