import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { AppsPage } from '../../pages/AppsPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';                 // steps + results on the dashboard
import { waitForManualStep } from '../../utils/manual-assist';            // "do it by hand, then Continue"
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';
import { aiPrompt } from '../../utils/ai-prompts';                         // fresh prompts (Ollama or random)
import { ME, testEmail } from '../../utils/my-details';                    // your name / test email (+aliases)

/**
 * My scenario - what it checks, in one line.
 * Tip: use "Insert snippet" above the editor for ready-made blocks (open an app, buy, check text...).
 */
test('My new scenario', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);
  const flow = new FlowReporter('My new scenario', 4);   // 4 = how many steps below

  await flow.step('Log in', async () => {
    const login = new LoginPage(page, new TestContext('regular'));
    await login.openLogin();
    await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); // your login from my-details.json
  });

  await flow.step('Open the page to test', async () => {
    await page.getByRole('link', { name: 'Projects' }).click();
    await expect(page.getByRole('button', { name: 'Create Project' }).first()).toBeVisible({ timeout: 30000 });
  });

  await flow.step('Do the thing being tested', async () => {
    // paste codegen lines here (npx playwright codegen https://app.flexifunnels.com/login)
    // const prompt = await aiPrompt('sales-page');   // for AI Builder / Flexi Genie
  });

  await flow.step('Check the result', async () => {
    // await expect(page.getByText('Saved')).toBeVisible({ timeout: 20000 });
  });

  flow.completed({ Page: page.url() });
  await keepBrowserOpenIfSingleRun(page);
});
