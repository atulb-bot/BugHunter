import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { BumpsPage } from '../pages/BumpsPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { FlowReporter } from '../utils/flow-reporter';
import { BUMP_TEMPLATES } from '../utils/bump-templates';

/**
 * BUMP TEMPLATES (Products -> Bumps -> Add Bump -> step 3 Design).
 *   npm run bump:templates   - one bump per template (all 72, or BUMP_TEMPLATES_COUNT / BUMP_TEMPLATES_ONLY="A|B")
 *   npm run bump:rotation    - 3 bumps with the automatic rotation: each must get a different template
 * Bumps are named "QA BT <stamp> <n> <template>" (price 50, no delivery) and must be in the Bumps list.
 * The same template step runs in EVERY flow that creates bumps (BumpsPage.create): see utils/bump-templates.ts.
 */
const stamp = () => `${Date.now()}`.slice(-6);

function selectedTemplates(): string[] {
  const only = (process.env.BUMP_TEMPLATES_ONLY || '').split('|').map((s) => s.trim()).filter(Boolean);
  if (only.length) return only;
  const n = Number(process.env.BUMP_TEMPLATES_COUNT || 0);
  return n > 0 ? BUMP_TEMPLATES.slice(0, n) : [...BUMP_TEMPLATES];
}

test('Bump templates: one bump per template', async ({ page }) => {
  const list = selectedTemplates();
  test.setTimeout((10 + list.length * 3) * 60 * 1000);
  const s = FlowReporter.keep('bumpTemplatesStamp', stamp);
  const flow = new FlowReporter('Bump templates', list.length + 2, { Templates: `${list.length}`, Names: `QA BT ${s} <n> <template>` });
  const bumps = new BumpsPage(page);
  await flow.step('Login', async () => { const l = new LoginPage(page, new TestContext('regular')); await l.openLogin(); await l.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
  const failed: string[] = [];
  const made: string[] = [];
  for (const [i, t] of list.entries()) {
    const name = `QA BT ${s} ${i + 1} ${t}`;
    await flow.step(`Bump with template "${t}"`, async () => {
      await bumps.create({ name, delivery: 'none', price: '50', template: t });
      if (bumps.lastTemplate !== t) { failed.push(t); console.log(`>>> ⚠ "${t}" was NOT applied - "${name}" kept the default design`); }
      else made.push(name);
    });
  }
  const missing = await flow.step('Bumps are in the Bumps list', async () => {
    const last = made.slice(-3); // the newest ones (checking all 72 would take as long as creating them)
    const out: string[] = [];
    for (const n of last) if (!(await bumps.isListed(n))) out.push(n);
    return out;
  });
  expect(failed, `Templates that could not be applied: ${failed.join(', ')}`).toEqual([]);
  expect(missing, `Bumps not in the Bumps list: ${missing.join(', ')}`).toEqual([]);
  flow.completed({ 'Templates applied': `${made.length}/${list.length}` });
});

test('Bump templates: rotation gives each bump a new template', async ({ page }) => {
  test.setTimeout(20 * 60 * 1000);
  const s = FlowReporter.keep('bumpRotationStamp', stamp);
  const flow = new FlowReporter('Bump template rotation', 5, { Names: `QA BT ${s} rot <n>` });
  const bumps = new BumpsPage(page);
  await flow.step('Login', async () => { const l = new LoginPage(page, new TestContext('regular')); await l.openLogin(); await l.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
  const used: string[] = [];
  for (let i = 1; i <= 3; i++) {
    const t = await flow.step(`Bump ${i} (next template of the rotation)`, async () => {
      await bumps.create({ name: `QA BT ${s} rot ${i}`, delivery: 'none', price: '50' });
      return bumps.lastTemplate;
    });
    console.log(`>>> Bump ${i}: template "${t || '(default design - not applied)'}"`);
    used.push(t);
  }
  const listed = await flow.step('The last bump is in the Bumps list', () => bumps.isListed(`QA BT ${s} rot 3`));
  expect(used.every(Boolean), `A bump kept the default design: ${used.join(' / ')}`).toBe(true);
  expect(new Set(used).size, `Templates repeated: ${used.join(' / ')}`).toBe(3);
  expect(listed, 'The bump is not in the Bumps list').toBe(true);
  flow.completed({ Templates: used.join(' / ') });
});
