import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';
import { promptOr } from '../../utils/ai-prompts';

test('Flexi Genie - Open AI Agent', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);

  const ctx = new TestContext('regular');
  const login = new LoginPage(page, ctx);

  const prompt = await promptOr('genie', // your fixed prompt (Settings -> AI prompts: Random / Ollama for fresh ones)
    'Create a modern fitness coaching landing page for health-conscious people. Include a premium hero section, strong headline, CTA, benefits, trainer introduction, testimonials, pricing section, FAQ and final CTA. Use a modern professional design with smooth animations.');

  console.log('======================================');
  console.log('STARTING FLEXI GENIE TEST');
  console.log('======================================');

  // Login
  await login.openLogin();
  await login.login(
    TEST_CREDENTIALS.email,
    TEST_CREDENTIALS.password
  );

  await page.waitForTimeout(5000);

  // Accept cookies if visible
  const acceptAll = page.getByRole('button', { name: 'Accept All' });

  if (await acceptAll.isVisible({ timeout: 5000 }).catch(() => false)) {
    await acceptAll.click();
  }

  // Open Flexi Genie
  await expect(
    page.getByRole('link', { name: 'Flexi Genie — your AI' })
  ).toBeVisible({ timeout: 60_000 });

  await page.getByRole('link', { name: 'Flexi Genie — your AI' }).click();

  await page.waitForTimeout(5000);

  // Close notification inside widget
  const notificationFrame = page
    .locator('iframe[name="fc_widget"]')
    .contentFrame();

  const closeNotification = notificationFrame.getByRole('button', {
    name: 'Close Notifications',
  });

  if (
    await closeNotification.isVisible({ timeout: 5000 }).catch(() => false)
  ) {
    await closeNotification.click();
  }

  // Flexi Genie iframe
  const genieFrame = page
    .locator('iframe[title="Flexi Genie"]')
    .contentFrame();

  const messageBox = genieFrame.getByRole('textbox', {
    name: 'Message the agent',
  });

  await expect(messageBox).toBeVisible({ timeout: 60_000 });
  await expect(messageBox).toBeEditable({ timeout: 30_000 });

  await messageBox.click();
  await messageBox.fill('');
  await messageBox.fill(prompt);

  await expect(messageBox).toHaveValue(prompt);

  console.log('');
  console.log('Flexi Genie prompt entered successfully.');
  console.log('Prompt:');
  console.log(prompt);
  console.log('');
  console.log('FLEXI GENIE TEST IS WORKING');
  console.log('Check the Flexi Genie agent for the response.');

  await keepBrowserOpenIfSingleRun(page);
});