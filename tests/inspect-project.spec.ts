import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { openProjectByName } from '../utils/open-by-name';

/**
 * INSPECT A PROJECT (read-only): which pages it has.
 *   QA_PROJECT_NAME="QAmULOmG bpPs3l Split Project"  npm run inspect:project   (a project URL works too)
 */
test('Inspect a project: which pages it has', async ({ page }) => {
  test.setTimeout(10 * 60 * 1000);
  const name = (process.env.QA_PROJECT_NAME || '').trim();
  expect(name, 'Give the project: QA_PROJECT_NAME="..." (dashboard: Project name)').not.toBe('');
  console.log('='.repeat(64)); console.log(`>>> FLOW STARTED: Inspect project "${name}" (read-only)`); console.log('='.repeat(64));
  console.log('>>> [STEP 1/2] Open the project ...');
  const login = new LoginPage(page, new TestContext('regular'));
  await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
  const ctx = new TestContext('regular');
  await openProjectByName(page, ctx, name);
  console.log('>>> [STEP 1/2] Open the project ✔ done');
  console.log('>>> [STEP 2/2] List its pages ...');
  // the project's page list: entries with an "ED" / "AI" badge in front of the name (e.g. "EDFE Sales")
  const raw = await page.locator('li, [class*="page" i]').allInnerTexts().catch(() => [] as string[]);
  const names = [...new Set(raw.map((t) => t.split('\n')[0].trim()).map((t) => t.replace(/^(ED|AI)(?=[A-Z])/, '')).filter((t) => t && t.length < 70 && !/^(projects?|pages?|search|add new page|settings)$/i.test(t)))];
  if (!names.length) console.log('>>> CHECK ⚠️ No pages found in this project');
  else {
    console.log(`>>> CHECK ✅ ${names.length} page(s): ${names.join(', ')}`);
    for (const want of ['Sales', 'Checkout', 'Thank You', 'Optin', 'Upsell', 'Downsell']) {
      const n = names.filter((x) => new RegExp(want, 'i').test(x)).length;
      if (n) console.log(`>>> CHECK ✅ ${want}: ${n} page(s)`);
    }
  }
  console.log('>>> [STEP 2/2] List its pages ✔ done');
  console.log('#'.repeat(64)); console.log(`>>> ✅ FLOW COMPLETED SUCCESSFULLY: Inspect project "${name}" - ${names.length} page(s)`); console.log(`    URL: ${ctx.projectUrl}`); console.log('#'.repeat(64));
});
