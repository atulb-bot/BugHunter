// EXAMPLE 1 - a small smoke test: log in, open Projects, check the Create Project button.
// Import it: Dashboard -> Custom Scripts -> drop this file (or paste it) -> Check -> Save & run.
import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials'; // your login from my-details.json
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';             // shows the steps on the dashboard
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';

test('Smoke: login and Projects page', async ({ page }) => {
  test.setTimeout(5 * 60 * 1000);
  const ctx = new TestContext('regular');
  const flow = new FlowReporter('Smoke: login + Projects', 3);

  await flow.step('Log in', async () => {
    const login = new LoginPage(page, ctx);
    await login.openLogin();
    await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
  });

  await flow.step('Open Projects', async () => {
    await page.getByRole('link', { name: 'Projects' }).click();
    await page.waitForURL(/\/projects/);
  });

  await flow.step('Create Project button is there', async () => {
    await expect(page.getByRole('button', { name: 'Create Project' }).first()).toBeVisible({ timeout: 20000 });
  });

  flow.completed({ Page: page.url() });
  await keepBrowserOpenIfSingleRun(page); // leaves the browser open on a single run (Finish run ends it)
});
