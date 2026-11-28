import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';
import { promptOr } from '../../utils/ai-prompts';

test('Flexi Genie - Create 3 Page Types', async ({ page }) => {
  test.setTimeout(20 * 60 * 1000);

  const ctx = new TestContext('regular');
  const login = new LoginPage(page, ctx);

  // ============================================================
  // PROMPTS
  // ============================================================

  const singlePrompt = await promptOr('website', // your fixed prompt (Settings -> AI prompts: Random / Ollama for fresh ones)
    'Create a modern fitness coaching website with a premium hero section, strong headline, CTA button, fitness program benefits, trainer introduction, transformation testimonials, pricing plans, FAQ section and a final Join Now CTA. Use a modern professional design with smooth animations.');

  const salesPrompt = await promptOr('sales-page', // your fixed prompt (Settings -> AI prompts: Random / Ollama for fresh ones)
    'Create a high-converting sales page for an AI productivity course. Include a powerful hero section, course benefits, key features, what customers will learn, testimonials, pricing plans, FAQ section and a strong Buy Now CTA. Use a premium modern design with attractive animations.');

  const webinarPrompt = await promptOr('webinar-page', // your fixed prompt (Settings -> AI prompts: Random / Ollama for fresh ones)
    'Create a professional webinar registration page for an AI marketing masterclass. Include the webinar title, speaker introduction, date and time, key learning outcomes, webinar benefits, registration form, testimonials, FAQ section and a strong Reserve My Seat CTA. Use a clean modern professional design.');

  // ============================================================
  // LOGIN
  // ============================================================

  console.log('======================================');
  console.log('STARTING FLEXI GENIE TEST');
  console.log('======================================');

  await login.openLogin();

  await login.login(
    TEST_CREDENTIALS.email,
    TEST_CREDENTIALS.password
  );

  await page.waitForTimeout(5000);

  // ============================================================
  // ACCEPT COOKIES
  // ============================================================

  const acceptAll = page.getByRole('button', {
    name: 'Accept All',
  });

  if (
    await acceptAll
      .isVisible({ timeout: 5000 })
      .catch(() => false)
  ) {
    await acceptAll.click();
  }

  // ============================================================
  // PROJECTS
  // ============================================================

  await expect(
    page.getByRole('link', {
      name: 'Projects',
    })
  ).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole('link', {
    name: 'Projects',
  }).click();

  await page.waitForTimeout(2000);

  // ============================================================
  // APPS
  // ============================================================

  await expect(
    page.getByRole('link', {
      name: 'Apps',
    })
  ).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole('link', {
    name: 'Apps',
  }).click();

  await page.waitForTimeout(3000);

  // ============================================================
  // FLEXI GENIE
  // Exact selector from your working recording
  // ============================================================

  const launch = page
    .getByRole('link', {
      name: 'Launch',
    })
    .nth(2);

  await expect(launch).toBeVisible({
    timeout: 60_000,
  });

  await launch.click();

  await page.waitForTimeout(5000);

  // ============================================================
  // 1. SINGLE PROMPT WEBSITE
  // ============================================================

  console.log('\n[1/3] Creating Single Prompt Website...');

  await expect(
    page.getByText('Single Prompt WebsiteJust')
  ).toBeVisible({
    timeout: 60_000,
  });

  await page
    .getByText('Single Prompt WebsiteJust')
    .click();

  const singlePromptBox = page.getByRole('textbox', {
    name: "Tell us what you'd like on",
  });

  await expect(singlePromptBox).toBeVisible({
    timeout: 60_000,
  });

  await expect(singlePromptBox).toBeEditable({
    timeout: 30_000,
  });

  await singlePromptBox.click();
  await singlePromptBox.fill('');
  await singlePromptBox.fill(singlePrompt);

  // Verify prompt
  await expect(singlePromptBox).toHaveValue(singlePrompt);

  console.log('[1/3] Single Prompt Website prompt added.');

  await page.getByRole('button', {
    name: 'Close panel',
  }).click();

  await page.getByRole('button', {
    name: 'Create',
  }).click();

  console.log('[1/3] Single Prompt Website generation started.');

  // Wait for generation to start
  await page.waitForTimeout(8000);

  // ============================================================
  // START NEW PAGE
  // ============================================================

  await page
    .locator('.text-\\[\\#48567e\\] > svg')
    .first()
    .click();

  await page.getByRole('button', {
    name: 'Start New Page',
  }).click();

  // ============================================================
  // 2. SALES PAGE
  // ============================================================

  console.log('\n[2/3] Creating Sales Page...');

  await expect(
    page.getByText('Sales Page Design')
  ).toBeVisible({
    timeout: 60_000,
  });

  await page
    .getByText('Sales Page Design')
    .click();

  const salesPromptBox = page.getByRole('textbox', {
    name: 'Describe what you want on',
  });

  await expect(salesPromptBox).toBeVisible({
    timeout: 60_000,
  });

  await expect(salesPromptBox).toBeEditable({
    timeout: 30_000,
  });

  await salesPromptBox.click();
  await salesPromptBox.fill('');
  await salesPromptBox.fill(salesPrompt);

  await expect(salesPromptBox).toHaveValue(salesPrompt);

  console.log('[2/3] Sales Page prompt added.');

  await page.getByRole('button', {
    name: 'Create',
  }).click();

  console.log('[2/3] Sales Page generation started.');

  await page.waitForTimeout(8000);

  // ============================================================
  // START NEW PAGE
  // ============================================================

  await page
    .locator('.text-\\[\\#48567e\\] > svg')
    .first()
    .click();

  await page.getByRole('button', {
    name: 'Start New Page',
  }).click();

  // ============================================================
  // 3. WEBINAR PAGE
  // ============================================================

  console.log('\n[3/3] Creating Webinar Page...');

  // Exact selector from your Codegen recording
  await page
    .locator('article:nth-child(3) > .flex > .inline-flex')
    .click();

  const webinarPromptBox = page.getByRole('textbox', {
    name: 'Share details for your',
  });

  await expect(webinarPromptBox).toBeVisible({
    timeout: 60_000,
  });

  await expect(webinarPromptBox).toBeEditable({
    timeout: 30_000,
  });

  await webinarPromptBox.click();
  await webinarPromptBox.fill('');
  await webinarPromptBox.fill(webinarPrompt);

  await expect(webinarPromptBox).toHaveValue(webinarPrompt);

  console.log('[3/3] Webinar Page prompt added.');

  await page.getByRole('button', {
    name: 'Create',
  }).click();

  console.log('[3/3] Webinar Page generation started.');

  // ============================================================
  // TEST COMPLETE
  // ============================================================

  await page.waitForTimeout(5000);

  console.log('\n');
  console.log('==============================================');
  console.log('       FLEXI GENIE TEST IS WORKING');
  console.log('==============================================');
  console.log('');
  console.log('3 page generation requests have been started:');
  console.log('');
  console.log('1. Single Prompt Website');
  console.log('2. Sales Page');
  console.log('3. Webinar Page');
  console.log('');
  console.log('Pages are being created.');
  console.log('Please check the Dashboard/Projects section');
  console.log('to verify that all 3 pages are generated correctly.');
  console.log('');
  console.log('==============================================');

  await keepBrowserOpenIfSingleRun(page);
});