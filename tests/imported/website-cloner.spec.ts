import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';

test('Flexi Website Cloner', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);

  const ctx = new TestContext('regular');
  const login = new LoginPage(page, ctx);

  const websiteUrl = 'https://example.com';

  console.log('======================================');
  console.log('STARTING WEBSITE CLONER TEST');
  console.log('======================================');

  await login.openLogin();

  await login.login(
    TEST_CREDENTIALS.email,
    TEST_CREDENTIALS.password
  );

  await page.waitForTimeout(5000);

  const acceptAll = page.getByRole('button', { name: 'Accept All' });

  if (await acceptAll.isVisible({ timeout: 5000 }).catch(() => false)) {
    await acceptAll.click();
  }

  // Open Apps
  await page.getByRole('link', { name: 'Apps' }).click();

  await page.waitForTimeout(3000);

  // Website Cloner card
  await page
    .locator('div')
    .filter({ hasText: /^Flexi Website Cloner$/ })
    .click();

  // Launch
  const page1Promise = page.waitForEvent('popup');

  await page.getByRole('button', { name: 'Launch' }).nth(1).click();

  const page1 = await page1Promise;

  await expect(
    page1.getByRole('textbox', { name: 'Website URL' })
  ).toBeVisible({ timeout: 60_000 });

  const websiteInput = page1.getByRole('textbox', {
    name: 'Website URL',
  });

  await websiteInput.fill(websiteUrl);

  await page1
    .getByRole('checkbox', {
      name: 'I confirm that I own this',
    })
    .click();

  console.log('Website URL entered.');
  console.log('Ownership confirmation selected.');

  await page1
    .getByRole('button', { name: 'Clone Website' })
    .click();

  console.log('');
  console.log('WEBSITE CLONER TEST IS WORKING');
  console.log('Clone request has been started.');
  console.log('Check the dashboard for the result.');

  await keepBrowserOpenIfSingleRun(page);
});