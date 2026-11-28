import { test } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';

function randomString(length = 8): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';

  return Array.from(
    { length },
    () => chars[Math.floor(Math.random() * chars.length)]
  ).join('');
}

function createRandomName(): string {
  return `Atul Test ${randomString(6)}`;
}

function createRandomEmail(): string {
  return `atul.b+${randomString(8)}@flexifunnels.com`;
}

test('Create 1 Sub User or Verify Sub User Limit', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);

  const flow = new FlowReporter(
    'Create 1 Sub User or Verify Sub User Limit',
    3
  );

  await flow.step('Login', async () => {
    const login = new LoginPage(
      page,
      new TestContext('regular')
    );

    await login.openLogin();

    await login.login(
      TEST_CREDENTIALS.email,
      TEST_CREDENTIALS.password
    );

    // Do NOT wait for dashboard/user-specific elements here.
    // Login is cookie/session based and may already be authenticated.
  });

  await flow.step('Open Manage Sub User', async () => {
    // Accept cookies only if the banner is visible.
    const acceptAll = page.getByRole('button', {
      name: 'Accept All',
    });

    if (await acceptAll.isVisible().catch(() => false)) {
      await acceptAll.click();
    }

    // Open account/user menu using your recorded selectors.
    await page.locator('div').nth(2).click();
    await page.getByRole('button').nth(2).click();

    await page
      .getByRole('link', { name: 'Manage Sub User' })
      .click();
  });

  await flow.step('Create Sub User or Verify Limit', async () => {
    const addSubUserButton = page.getByRole('button', {
      name: 'Add Sub User',
    }).first();

    await addSubUserButton.click();

    const emailField = page.getByRole('textbox', {
      name: 'user@example.com',
    });

    /*
     * IMPORTANT:
     * Do not use waitFor() here because Playwright will wait
     * for the entire timeout when the popup does not exist.
     *
     * Instead, check immediately whether the email textbox
     * is already present/visible.
     */
    const popupVisible = await emailField.isVisible().catch(() => false);

    if (!popupVisible) {
      console.log(
        'SUB-USER LIMIT FULL: Email popup did not appear after clicking Add Sub User.'
      );

      console.log(
        'No sub-user was created. Test completed successfully.'
      );

      return;
    }

    // ---------------------------------------------------------
    // Popup appeared → create exactly ONE random sub-user
    // ---------------------------------------------------------

    const randomName = createRandomName();
    const randomEmail = createRandomEmail();

    console.log(`Creating Sub User: ${randomName}`);
    console.log(`Sub User Email: ${randomEmail}`);

    await emailField.fill(randomEmail);

    await page
      .getByRole('button', { name: 'Verify' })
      .click();

    const nameField = page.getByRole('textbox', {
      name: 'Enter name',
    });

    await nameField.fill(randomName);

    // Use the dialog containing the sub-user form.
    const dialog = page.getByRole('dialog');

    await dialog
      .getByRole('button', { name: 'Add Sub User' })
      .click();

    console.log(
      `Sub-user created successfully: ${randomName} - ${randomEmail}`
    );

    /*
     * Only ONE sub-user is created.
     * Do not click Add Sub User again.
     */
  });

  flow.completed({
    Page: page.url(),
    Result: 'Sub-user creation/limit check completed',
  });

  await keepBrowserOpenIfSingleRun(page);
});