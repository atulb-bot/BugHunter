import { test, expect, Page, Locator } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { LoginPage } from '../pages/LoginPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { ME } from '../utils/my-details';
import { APP_URL, PROFILE, loginAccount } from '../utils/account-profile';
import { softFail } from '../utils/soft';

/**
 * TEST-DATA CLEANUP
 *   Find (read-only):  npm run maint:cleanup-find     -> lists projects / products / funnels the tests made
 *   Delete:            CLEANUP_CONFIRM=DELETE npm run maint:cleanup-delete   -> deletes exactly that list
 * Only names that look like test data are ever touched (CLEANUP_PATTERN to change the pattern).
 * Each deletion is checked; if something can't be deleted safely, the run stops and says so.
 */
// case-sensitive, "QA" + a space only: the old /QA[A-Za-z]*\s/i also matched real names like "Qatar Trip" or "Quality ..."
const DEFAULT_PATTERN = `^(QA\\s|${ME.firstName}\\s+(Split Optin|Email Optin|Proof|Contest|Campaign)|Split Test\\s|Proof\\s|Imported demo\\s)`;
const PATTERN = new RegExp(process.env.CLEANUP_PATTERN || DEFAULT_PATTERN);
/** The list belongs to ONE account: found on Test, it must never be deleted on the user's live account. */
const OWNER = () => ({ profile: PROFILE, login: (loginAccount().email || '').toLowerCase(), app: APP_URL });
const LIST_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const LIST_FILE = path.resolve(process.cwd(), 'state', 'cleanup-list.json');
const AREAS = [
  { kind: 'project', url: `${APP_URL}/projects`, label: 'Projects' },
  { kind: 'product', url: `${APP_URL}/products`, label: 'Products' },
  { kind: 'funnel', url: `${APP_URL}/funnels`, label: 'Funnels' },
] as const;
type Item = { kind: string; name: string };

async function namesOn(p: Page, url: string): Promise<string[]> {
  await p.goto(url, { waitUntil: 'domcontentloaded' });
  await p.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
  await p.waitForTimeout(2500);
  // load everything: scroll, and press "Load more" / next page while there is one
  for (let i = 0; i < 30; i++) {
    const before = await p.evaluate(() => document.body.innerText.length);
    await p.mouse.wheel(0, 4000); await p.waitForTimeout(700);
    const more = p.getByRole('button', { name: /load more|show more/i }).first();
    if (await more.isVisible().catch(() => false)) { await more.click().catch(softFail('cleanup-test-data.spec.ts:37 click')); await p.waitForTimeout(1500); }
    if ((await p.evaluate(() => document.body.innerText.length)) === before) break;
  }
  const texts = await p.locator('h1,h2,h3,h4,h5,h6,td,a,span,p,div').evaluateAll((els) =>
    els.filter((e) => e.children.length === 0).map((e) => (e.textContent || '').trim()).filter((t) => t.length > 3 && t.length < 120));
  return [...new Set(texts)];
}

/** The row / card that holds exactly this name and some buttons. */
function holder(p: Page, name: string): Locator {
  return p.locator('tr, li, [class*="card" i], [class*="row" i], div').filter({ has: p.getByText(name, { exact: true }) }).filter({ has: p.locator('button, [role="button"], svg') }).last();
}

async function deleteOne(p: Page, url: string, item: Item): Promise<'deleted' | 'gone' | string> {
  await p.goto(url, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  const nameEl = p.getByText(item.name, { exact: true }).first();
  if (!(await nameEl.isVisible().catch(() => false))) return 'gone';
  const box = holder(p, item.name);
  // 1. a Delete button / icon right in the row, or 2. its "more / actions / ⋮" menu, then Delete
  let del = box.getByRole('button', { name: /delete|remove|trash/i }).or(box.locator('[title*="delete" i], [aria-label*="delete" i], [title*="trash" i]')).first();
  if (!(await del.isVisible().catch(() => false))) {
    const menu = box.getByRole('button', { name: /more|options|actions|menu/i }).or(box.locator('[aria-haspopup], [class*="dropdown" i] button, [class*="more" i], [class*="dots" i]')).last();
    if (await menu.isVisible().catch(() => false)) { await menu.click().catch(softFail('cleanup-test-data.spec.ts:59 click')); await p.waitForTimeout(800); }
    // only inside the menu that just opened (a page-wide "Delete" can belong to another row)
    const opened = p.getByRole('menu').or(p.locator('.dropdown-menu.show, [class*="dropdown-menu" i][class*="show" i], [class*="popover" i]')).filter({ visible: true }).last();
    if (!(await opened.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false))) return 'no delete option found (no menu opened for this row)';
    del = opened.getByRole('menuitem', { name: /delete|remove/i }).or(opened.getByRole('button', { name: /^\s*(delete|remove)( (project|product|funnel))?\s*$/i })).or(opened.getByText(/^\s*(Delete|Remove)( (project|product|funnel))?\s*$/i)).first();
  }
  if (!(await del.isVisible().catch(() => false))) return 'no delete option found';
  await del.click();
  await p.waitForTimeout(1000);
  // confirm dialogs: sometimes the name / DELETE has to be typed
  const typeBox = p.getByRole('dialog').getByRole('textbox').first();
  if (await typeBox.isVisible().catch(() => false)) {
    const hint = ((await p.getByRole('dialog').innerText().catch(() => '')) || '');
    await typeBox.fill(/type\s+["']?delete/i.test(hint) ? 'DELETE' : item.name).catch(softFail('cleanup-test-data.spec.ts:69 fill /types+[""]?delete/i.test(hint) ? "DELE'));
  }
  const ok = p.getByRole('button', { name: /^\s*(yes|delete|confirm|ok|remove|yes,? delete( it)?)\s*$/i }).last();
  if (await ok.isVisible().catch(() => false)) await ok.click().catch(softFail('cleanup-test-data.spec.ts:72 click'));
  await p.waitForTimeout(2500);
  await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); await p.waitForTimeout(2500);
  return (await p.getByText(item.name, { exact: true }).first().isVisible().catch(() => false)) ? 'still there after deleting' : 'deleted';
}

test('Test-data cleanup', async ({ page }) => {
  test.setTimeout(60 * 60 * 1000);
  const mode = process.env.CLEANUP_MODE === 'delete' ? 'delete' : 'find';
  console.log('='.repeat(64)); console.log(`>>> FLOW STARTED: Test-data cleanup (${mode === 'find' ? 'find - read-only' : 'DELETE'})`); console.log('='.repeat(64));
  if (mode === 'delete') expect(process.env.CLEANUP_CONFIRM, 'To delete, confirm with CLEANUP_CONFIRM=DELETE (dashboard: type DELETE)').toBe('DELETE');
  const login = new LoginPage(page, new TestContext('regular'));
  await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);

  if (mode === 'find') {
    const found: Item[] = [];
    let n = 0;
    for (const a of AREAS) {
      n++; console.log(`>>> [STEP ${n}/3] ${a.label} ...`);
      const names = (await namesOn(page, a.url)).filter((t) => PATTERN.test(t));
      for (const name of names) { found.push({ kind: a.kind, name }); console.log(`>>> CHECK ⚠️ ${a.kind}: ${name}`); }
      console.log(`>>> [STEP ${n}/3] ${a.label} ✔ done (${names.length} found)`);
    }
    fs.mkdirSync(path.dirname(LIST_FILE), { recursive: true });
    fs.writeFileSync(LIST_FILE, JSON.stringify({ at: Date.now(), owner: OWNER(), pattern: PATTERN.source, items: found }, null, 2));
    console.log('#'.repeat(64)); console.log('>>> ✅ FLOW COMPLETED SUCCESSFULLY: Test-data cleanup (find)');
    console.log(`    Found ${found.length} test item(s): ${AREAS.map((a) => `${found.filter((f) => f.kind === a.kind).length} ${a.kind}s`).join(', ')}. Nothing was deleted.`);
    console.log(`    To delete exactly these: run "Delete test data" (type DELETE).`); console.log('#'.repeat(64));
    return;
  }

  const saved = fs.existsSync(LIST_FILE) ? JSON.parse(fs.readFileSync(LIST_FILE, 'utf8')) : null;
  expect(saved && saved.items && saved.items.length, 'Run "Find test data" first - deleting only removes what it listed').toBeTruthy();
  // the list must come from THIS account (profile + login + app address) and be recent
  const owner = OWNER(); const from = saved.owner || {};
  expect(from.profile === owner.profile && from.login === owner.login && from.app === owner.app,
    `This list was made on another account (${from.profile || '?'} / ${from.app || '?'}); this run is ${owner.profile} / ${owner.app}. Run "Find test data" again on this account.`).toBeTruthy();
  expect(Date.now() - Number(saved.at || 0) < LIST_MAX_AGE_MS, 'The list is older than 24 hours - run "Find test data" again first').toBeTruthy();
  const items: Item[] = saved.items.filter((i: Item) => PATTERN.test(i.name)); // double-check every name again
  // funnels first, then products, then projects (things inside go before their container)
  const order = ['funnel', 'product', 'project'];
  items.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  let deleted = 0, gone = 0, i = 0;
  for (const it of items) {
    i++; console.log(`>>> [STEP ${i}/${items.length}] Delete ${it.kind} "${it.name}" ...`);
    const area = AREAS.find((a) => a.kind === it.kind)!;
    const r = await deleteOne(page, area.url, it);
    if (r === 'deleted' || r === 'gone') { deleted++; if (r === 'gone') gone++; console.log(`>>> CHECK ✅ ${it.kind} "${it.name}": ${r === 'gone' ? 'already gone' : 'deleted'}`); }
    else {
      console.log(`>>> CHECK ❌ ${it.kind} "${it.name}": ${r} - stopped here so nothing else is touched.`);
      console.log(`    Send a short recording of deleting one ${it.kind} in FlexiFunnels, and the delete step will follow it exactly.`);
      break;
    }
    console.log(`>>> [STEP ${i}/${items.length}] Delete ${it.kind} "${it.name}" ✔ done`);
  }
  console.log('#'.repeat(64)); console.log(`>>> ${deleted === items.length ? '✅ FLOW COMPLETED SUCCESSFULLY: Test-data cleanup (delete)' : '❌ CLEANUP STOPPED'}`);
  console.log(`    Deleted ${deleted - gone} of ${items.length}${gone ? ` (${gone} were already gone)` : ''}.`); console.log('#'.repeat(64));
  if (deleted === items.length) fs.rmSync(LIST_FILE, { force: true });
  expect(deleted, 'Some items could not be deleted safely (see above)').toBe(items.length);
});
