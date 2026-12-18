/**
 * SCENARIO -> TEST GENERATOR - turns one plain-language scenario (a row from the testing sheet) into a Playwright spec
 * that follows this project's conventions (page objects, FlowReporter steps, login, time-limited waits).
 *
 *   npm run agent:generate -- "User signs up for free trial and opens a course"
 *   npm run agent:generate -- --sheet my-sheet.csv --row 4      (columns like Scenario / Steps / Expected are picked up)
 *   npm run agent:generate -- "..." --name trial-open-course
 *
 * The spec goes to generated/ - NEVER into tests/. Each spec gets a .review.md with the automatic checks (methods and
 * imports exist, project rules, TypeScript, Playwright can load it) and a review checklist. A person reviews, fixes,
 * runs it (npx playwright test -c generated/playwright.config.ts generated/<file>), then moves it to tests/ by hand.
 * Existing files are never overwritten (a -2, -3 ... suffix is added).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { args, ROOT, GENERATED_DIR } from './lib/env.mts';
import { relevantUnits, catalogText, catalog, type Unit } from './lib/catalog.mts';
import { ask, describeAnswer } from './lib/llm.mts';
import { learnedText } from './qa/learn.mts';
import { BUG_TESTER_SHORT } from './lib/bugtester.mts';
import { guideFor } from './lib/guides.mts';

// ---------- the scenario ----------
const a = args();
function fromSheet(file: string, row: number): string {
  const text = fs.readFileSync(path.resolve(file), 'utf8');
  const parseLine = (l: string) => { const out: string[] = []; let cur = '', q = false;
    for (let i = 0; i < l.length; i++) { const ch = l[i]; if (ch === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; }
    out.push(cur); return out.map((x) => x.trim()); };
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const head = parseLine(lines[0]).map((h) => h.toLowerCase());
  const cells = parseLine(lines[row] || '');
  if (!lines[row]) throw new Error(`Row ${row} is not in ${file} (it has ${lines.length - 1} data rows).`);
  const pick = (re: RegExp) => head.map((h, i) => (re.test(h) ? cells[i] : '')).filter(Boolean).join(' | ');
  const scenario = [pick(/scenario|test ?case|title|summary|name/), pick(/step/) && `Steps: ${pick(/step/)}`, pick(/expect/) && `Expected: ${pick(/expect/)}`, pick(/pre.?cond|data/) && `Preconditions: ${pick(/pre.?cond|data/)}`].filter(Boolean).join('\n');
  return scenario || cells.join(' | ');
}
const scenario = (typeof a.sheet === 'string' ? fromSheet(a.sheet, Number(a.row || 1)) : String(a.scenario || a._ || '')).trim();
if (!scenario && typeof a.check !== 'string') { console.error('Give a scenario: npm run agent:generate -- "User signs up for free trial and opens a course"  (or --sheet file.csv --row N)'); process.exit(1); }
const slug = (typeof a.name === 'string' ? a.name : scenario.split('\n')[0]).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'scenario';

// ---------- what the model is given ----------
const units = relevantUnits(scenario);

/** The existing test closest to the scenario (by shared words) - the model copies its real calls instead of guessing. */
function closestSpec(): { file: string; code: string } | null {
  const STOP = new Set(['the', 'and', 'with', 'then', 'that', 'this', 'from', 'test', 'user', 'buyer', 'page', 'into', 'when', 'should', 'write', 'their', 'have']);
  const words = [...new Set(scenario.toLowerCase().match(/[a-z]{4,}/g) || [])].filter((w) => !STOP.has(w));
  if (!words.length) return null;
  const dir = path.join(ROOT, 'tests');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.spec.ts')).map((f) => path.join(dir, f));
  let best: { file: string; code: string; score: number } | null = null;
  // "from scratch": the model must come from a test that builds its own project (not one that needs QA_PROJECT_NAME)
  const scratch = /from scratch|create (?:a |the )?(?:new )?project|creates its own project|full flow|from (?:the )?start|end.to.end/i.test(scenario);
  for (const f of files) {
    const code = fs.readFileSync(f, 'utf8'); const name = path.basename(f).toLowerCase(); const head = code.slice(0, 4000).toLowerCase();
    if (scratch && /QA_PROJECT_NAME/.test(code)) continue;
    const score = words.reduce((s, w) => s + (name.includes(w.slice(0, 5)) ? 3 : 0) + (head.includes(w) ? 1 : 0), 0);
    if (!best || score > best.score) best = { file: path.relative(ROOT, f).replace(/\\/g, '/'), code, score };
  }
  return best && best.score >= 3 ? { file: best.file, code: best.code.length > 7000 ? `${best.code.slice(0, 7000)}\n// ... (rest of the file cut)` : best.code } : null;
}
const ref = closestSpec();

/** Notes from agent:explore (real locators seen on the live app): --explore coupons-create[,other] */
const exploreNotes = String(typeof a.explore === 'string' ? a.explore : '').split(',').map((s) => s.trim()).filter(Boolean).map((n) => {
  const p = path.join(ROOT, 'agent-reports', 'explore', `${path.basename(n).replace(/\.md$/, '')}.md`);
  if (!fs.existsSync(p)) return '';
  // the locator tables + steps are what matter; the accessibility tree is long
  const t = fs.readFileSync(p, 'utf8').replace(/## Accessibility tree[\s\S]*$/, '');
  return t.length > 5000 ? `${t.slice(0, 5000)}\n…(cut)` : t;
}).filter(Boolean).join('\n\n');
const RULES = `Project conventions (follow all of them):
- File: one Playwright spec in TypeScript. import { test, expect } from '@playwright/test'. The file lives in generated/, so project imports start with '../' (e.g. '../pages/LoginPage').
- Reuse the page objects and helpers listed below; call ONLY methods that are listed. Do not write a raw selector when a listed method does the job.
- Steps: const flow = new FlowReporter('<flow title>', <number of steps>, { <detail>: <value> }); every step is await flow.step('<Step title>', async () => { ... }); end with flow.completed().
- Login: const login = new LoginPage(page, new TestContext('regular')); await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); with import { TEST_CREDENTIALS } from '../config/test-credentials'.
  (A free-trial sign-up does NOT log in - it registers a new account.)
- App addresses: use APP_URL from '../utils/account-profile' - never write app.flexifunnels.com.
- Never hard-code emails, names or passwords: use testEmail(...) and ME from '../utils/my-details', generateRandomLetters(n) from '../utils/helpers'.
- Every wait has a time limit: locator.waitFor({ state: 'visible', timeout: 15000 }) or expect(locator).toBeVisible({ timeout: 15000 }). Never use isVisible({ timeout }) (it does not wait). No page.waitForTimeout longer than 3000.
- Steps a person must do (an emailed OTP, paying by hand): use the listed page-object method for it, or waitForManualStep(page, 'title', 'what to do') from '../utils/manual-assist'.
- Call test.setTimeout(...) with enough minutes for the whole flow.
- Methods that take an options object: use EXACTLY the field names of the listed type (e.g. CouponSpec) and pass every required field. Never invent a field.
- "From scratch" / "creates its own project": the test creates the project, product and pages itself (as the existing test
  shown does) and must NOT read QA_PROJECT_NAME or need any existing project. Honour every choice in the scenario
  (account, payment gateway, 1-step or 2-step checkout, currency, coupon type and value).
- If an EXISTING TEST is shown, it already does most of this on the real app: reuse its calls, setup and order of steps, and change only what the scenario changes.
- Where the listed methods do not cover a step: use the LIVE PAGE FINDINGS locators when given (they were seen on the real app); otherwise getByRole / getByText. Put a comment above such a step starting with "// TODO(review):" saying what must be checked. Never invent a page-object method.
- Answer with the complete spec in ONE \`\`\`ts code block, nothing else.`;
const featureGuide = guideFor(`${scenario} ${exploreNotes}`);
const prompt = `SCENARIO (from the testing sheet):\n${scenario}\n\n${BUG_TESTER_SHORT}\n\n${learnedText() ? `${learnedText()}\n\n` : ''}${featureGuide ? `${featureGuide}\n\n` : ''}AVAILABLE PAGE OBJECTS AND HELPERS (signatures, read from the project source):\n${catalogText(units, 14000)}\n\n` +
  (ref ? `EXISTING TEST closest to this scenario (${ref.file}) - it works on the real app; reuse its calls (imports there start with '../' too):\n\`\`\`ts\n${ref.code}\n\`\`\`\n\n` : '') +
  (exploreNotes ? `LIVE PAGE FINDINGS (read-only exploration of the real app - real fields, buttons and locators):\n${exploreNotes}\n\n` : '') +
  `EXAMPLE of the project's style:\n\`\`\`ts\nimport { test } from '@playwright/test';\nimport { LoginPage } from '../pages/LoginPage';\nimport { TestContext } from '../utils/test-context';\nimport { FlowReporter } from '../utils/flow-reporter';\nimport { TEST_CREDENTIALS } from '../config/test-credentials';\n\ntest('Example: log in and open Projects', async ({ page }) => {\n  test.setTimeout(10 * 60 * 1000);\n  const flow = new FlowReporter('Example', 2);\n  await flow.step('Log in', async () => { const login = new LoginPage(page, new TestContext('regular')); await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });\n  await flow.step('Open Projects', async () => { await page.getByRole('link', { name: 'Projects' }).click(); });\n  flow.completed();\n});\n\`\`\``;

// ---------- checks on what comes back ----------
interface Check { ok: boolean | 'warn'; what: string }
function extractCode(text: string): string {
  const m = text.match(/```(?:ts|typescript)?\s*\n([\s\S]*?)```/);
  return (m ? m[1] : text).trim() + '\n';
}
function staticChecks(code: string): Check[] {
  const checks: Check[] = [];
  const all = catalog();
  // imports: the file exists and exports the names
  for (const m of code.matchAll(/import\s*\{([^}]+)\}\s*from\s*'(\.\.\/[^']+)'/g)) {
    const names = m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, '')).filter(Boolean);
    const file = path.join(ROOT, m[2].replace(/^\.\.\//, '') + '.ts');
    if (!fs.existsSync(file)) { checks.push({ ok: false, what: `import from '${m[2]}': that file does not exist` }); continue; }
    const src = fs.readFileSync(file, 'utf8');
    const missing = names.filter((n) => !new RegExp(`export\\s+(?:async\\s+)?(?:function|const|class|interface|type|let)\\s+${n}\\b|export\\s*\\{[^}]*\\b${n}\\b`).test(src));
    checks.push(missing.length ? { ok: false, what: `'${m[2]}' does not export: ${missing.join(', ')}` } : { ok: true, what: `imports from '${m[2]}' exist (${names.join(', ')})` });
  }
  // page-object methods that are called really exist
  const vars = new Map<string, Unit>();
  for (const m of code.matchAll(/(?:const|let)\s+(\w+)\s*=\s*new\s+(\w+)\s*\(/g)) { const u = all.find((x) => x.name === m[2]); if (u) vars.set(m[1], u); }
  const bad: string[] = [], good: string[] = [];
  for (const [v, u] of vars) for (const m of code.matchAll(new RegExp(`\\b${v}\\.(\\w+)\\s*\\(`, 'g'))) {
    (u.methods.some((x) => x.name === m[1]) ? good : bad).push(`${u.name}.${m[1]}()`);
  }
  for (const m of code.matchAll(/\b([A-Z]\w+)\.(\w+)\s*\(/g)) {
    const u = all.find((x) => x.name === m[1] && x.kind === 'page');
    if (u) (u.methods.some((x) => x.name === m[2]) ? good : bad).push(`${m[1]}.${m[2]}()`);
  }
  if (bad.length) checks.push({ ok: false, what: `methods that do not exist: ${[...new Set(bad)].join(', ')}` });
  if (good.length) checks.push({ ok: true, what: `page-object methods used exist: ${[...new Set(good)].join(', ')}` });
  // project rules
  const rule = (re: RegExp, okText: string, badText: string, level: false | 'warn' = false) => checks.push(re.test(code) ? { ok: level, what: badText } : { ok: true, what: okText });
  rule(/isVisible\(\s*\{\s*timeout/, 'no isVisible({ timeout })', 'uses isVisible({ timeout }) - it does not wait; use waitFor({ state, timeout })');
  rule(/https?:\/\/app\.flexifunnels\.com/i, 'no hard-coded app address', 'hard-codes app.flexifunnels.com - use APP_URL');
  rule(/['"`][\w.+-]+@[\w-]+\.(com|in|io|net|org)['"`]/i, 'no hard-coded email address', 'hard-codes an email address - use testEmail() / TEST_CREDENTIALS');
  rule(/password\s*[:=]\s*['"`][^'"`]{3,}['"`]/i, 'no hard-coded password', 'hard-codes a password');
  rule(/waitForTimeout\(\s*([4-9]\d{3}|\d{5,})\s*\)/, 'no long fixed waits', 'has a fixed wait over 3 s - wait for something specific instead', 'warn');
  rule(/@[\w-]+\.(com|in|io|net|org)\b/i, 'no email address built in the code', 'builds an email address itself (e.g. "@example.com") - use testEmail() from ../utils/my-details so test mail reaches your inbox');
  // a project helper re-written inside the spec (e.g. its own testEmail())
  const helpers = all.filter((u) => u.kind === 'util').flatMap((u) => u.methods.map((m) => m.name));
  const shadowed = [...code.matchAll(/(?:function\s+(\w+)\s*\(|const\s+(\w+)\s*=\s*(?:async\s*)?\()/g)].map((m) => m[1] || m[2]).filter((n) => helpers.includes(n));
  checks.push(shadowed.length ? { ok: false, what: `re-defines project helper(s) instead of importing them: ${[...new Set(shadowed)].join(', ')}` } : { ok: true, what: 'does not re-define project helpers' });
  // the declared step count matches the steps
  const declared = Number((code.match(/new FlowReporter\([^,]+,\s*(\d+)/) || [])[1] || 0), steps = (code.match(/flow\.step\(/g) || []).length;
  if (declared) checks.push(declared === steps ? { ok: true, what: `step count matches (${steps})` } : { ok: 'warn', what: `FlowReporter says ${declared} steps but there are ${steps} flow.step() calls` });
  // fixed names passed to page-object methods (courses, projects, products...) - may not exist on the account
  const literals = [...vars.entries()].filter(([, u]) => u.kind === 'page').map(([v]) => v).flatMap((v) => [...code.matchAll(new RegExp(`\\b${v}\\.(\\w+)\\(\\s*['"\`]([^'"\`$]{3,})['"\`]`, 'g'))].map((m) => `${m[1]}('${m[2]}')`));
  if (literals.length) checks.push({ ok: 'warn', what: `fixed names passed to page objects - check they exist on the test account, or create them in the test: ${literals.join(', ')}` });
  const unused = [...code.matchAll(/import\s*\{([^}]+)\}/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+as\s+/).pop()!.replace(/^type\s+/, ''))).filter((n) => n && (code.match(new RegExp(`\\b${n}\\b`, 'g')) || []).length < 2);
  if (unused.length) checks.push({ ok: 'warn', what: `imported but not used: ${unused.join(', ')}` });
  checks.push(/new FlowReporter\(/.test(code) && /flow\.step\(/.test(code) ? { ok: true, what: 'uses FlowReporter steps' } : { ok: 'warn', what: 'does not use FlowReporter steps (the dashboard shows no steps)' });
  checks.push(/test\.setTimeout\(/.test(code) ? { ok: true, what: 'sets a test timeout' } : { ok: 'warn', what: 'no test.setTimeout - long flows will hit the default limit' });
  const todos = (code.match(/TODO\(review\)/g) || []).length;
  checks.push(todos ? { ok: 'warn', what: `${todos} TODO(review) step(s) - written without a page-object method, check them by hand` } : { ok: true, what: 'every step uses an existing page-object method or helper' });
  return checks;
}
function typeCheck(file: string): Check {
  const cfg = path.join(GENERATED_DIR, '.tsconfig.check.json');
  fs.writeFileSync(cfg, JSON.stringify({ extends: '../tsconfig.json', compilerOptions: { noEmit: true }, include: [path.basename(file), '../config/**/*.ts', '../pages/**/*.ts', '../utils/**/*.ts'] }, null, 2));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', cfg], { cwd: ROOT, encoding: 'utf8' });
  fs.rmSync(cfg, { force: true });
  const errs = (r.stdout || '').split(/\r?\n/).filter((l) => l.includes(path.basename(file)) && /error TS/.test(l));
  return errs.length ? { ok: false, what: `TypeScript errors:\n${errs.map((e) => `    ${e.replace(/^.*?\(/, '(')}`).join('\n')}` } : { ok: true, what: 'TypeScript: compiles' };
}
/** AI-written code is EXECUTED by `playwright test --list` (it imports the spec): refuse code that could do harm on this PC first. */
function unsafeCode(code: string): string[] {
  const why: string[] = [];
  const bad: [RegExp, string][] = [
    [/child_process|\bworker_threads\b|['"`](node:)?(vm|net|dgram|cluster)['"`]/, 'imports a process / VM / network module'],
    [/\brequire\s*\(/, 'uses require()'],
    // import('@playwright/test').Type and the project's own files (./ ../) are fine
    [/\bimport\s*\(\s*(?!['"`](\.\.?\/|@playwright\/test['"`]))/, 'uses a dynamic import() of a package'],
    [/\b(fs|fsp|promises)\s*\.\s*(write\w*|append\w*|unlink\w*|rm\w*|rename\w*|copy\w*|cp\w*|mkdir\w*|chmod\w*|chown\w*|symlink\w*|link\w*|truncate\w*|createWriteStream|open\w*)\s*\(/, 'writes / deletes files (fs.)'],
    [/(?<![.\w])(writeFileSync|writeFile|appendFileSync|appendFile|unlinkSync|unlink|rmSync|rmdirSync|renameSync|copyFileSync|createWriteStream)\s*\(/, 'writes / deletes files'],
    [/process\.env(\.\w+|\[[^\]]+\])\s*(=(?!=)|\+=|\|\|=|\?\?=)|delete\s+process\.env|Object\.assign\(\s*process\.env/, 'changes process.env'],
    [/\beval\s*\(/, 'uses eval()'],
    [/\bnew\s+Function\b|(?<![.\w])Function\s*\(/, 'builds code with new Function'],
    [/(?<![.\w])(exec|execSync|execFile|execFileSync|spawn|spawnSync|fork)\s*\(|\.\s*(execSync|execFile\w*|spawn\w*|fork)\s*\(/, 'starts a process (exec / spawn)'],
    [/process\.(binding|dlopen|mainModule|kill|exit)\b/, 'uses low-level process functions'],
  ];
  for (const [re, w] of bad) if (re.test(code)) why.push(w);
  // fetch() only to the app (APP_URL or a flexifunnels.com address)
  for (const m of code.matchAll(/\bfetch\s*\(\s*([^,)]*)/g)) {
    const arg = m[1].trim();
    if (!/APP_URL/.test(arg) && !/^['"`]https?:\/\/([\w-]+\.)*flexifunnels\.com([/:'"`?]|$)/i.test(arg)) { why.push(`fetch() to an address that is not the app (${arg.slice(0, 60) || '?'})`); break; }
  }
  return why;
}
function listCheck(file: string): Check {
  const unsafe = unsafeCode(fs.readFileSync(file, 'utf8'));
  if (unsafe.length) return { ok: false, what: `Playwright load NOT tried - the code is not allowed to run here: ${unsafe.join('; ')}. Use the page objects and helpers instead.` };
  const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '-c', 'generated/playwright.config.ts', '--list', path.relative(ROOT, file).replace(/\\/g, '/')], { cwd: ROOT, encoding: 'utf8' });
  const out = `${r.stdout}\n${r.stderr}`;
  const n = Number((out.match(/Total:\s*(\d+)\s*test/) || [])[1] || 0);
  return n > 0 ? { ok: true, what: `Playwright loads it (${n} test${n === 1 ? '' : 's'})` } : { ok: false, what: `Playwright could not load it: ${out.split(/\r?\n/).find((l) => /error/i.test(l)) || 'no tests found'}` };
}
const free = (base: string) => { let p = path.join(GENERATED_DIR, `${base}.spec.ts`), i = 2; while (fs.existsSync(p)) p = path.join(GENERATED_DIR, `${base}-${i++}.spec.ts`); return p; };

const icon = (c: Check) => (c.ok === true ? '✅' : c.ok === 'warn' ? '⚠️' : '❌');

// ---------- re-check a spec after editing it:  npm run agent:generate -- --check generated/<file>.spec.ts ----------
if (typeof a.check === 'string') {
  const file = path.resolve(a.check);
  const code = fs.readFileSync(file, 'utf8');
  const checks = [...staticChecks(code), typeCheck(file), listCheck(file)];
  console.log(`${path.relative(ROOT, file)}\n${checks.map((c) => `${icon(c)} ${c.what}`).join('\n')}`);
  process.exit(checks.some((c) => c.ok === false) ? 1 : 0);
}

// ---------- go ----------
fs.mkdirSync(GENERATED_DIR, { recursive: true });
console.log(`Scenario: ${scenario}\nPage objects / helpers shown to the model: ${units.map((u) => u.name).join(', ')}` +
  `${ref ? `\nClosest existing test used as the model: ${ref.file}` : ''}${exploreNotes ? `\nLive page findings: ${String(a.explore)}` : ''}\nGenerating...`);
const answers = await ask(prompt, { system: `You write Playwright end-to-end tests for the FlexiFunnels web app in this project's exact style.\n\n${RULES}`, effort: 'high', maxTokens: 16000, timeoutMs: 400000 });
if (!answers.length) { console.error('No model available (AGENT_LLM=off, Ollama not running and no Claude credentials). Set ANTHROPIC_API_KEY in .env or start Ollama.'); process.exit(1); }
for (const ans of answers) {
  if (ans.error || !ans.text) { console.error(`${describeAnswer(ans)} - nothing generated`); continue; }
  const file = free(answers.length > 1 ? `${slug}.${ans.provider}` : slug);
  const header = `/**\n * GENERATED by \`npm run agent:generate\` (${describeAnswer(ans)}) on ${new Date().toISOString().slice(0, 10)} - NOT REVIEWED YET.\n * Scenario: ${scenario.replace(/\*\//g, '* /').split('\n').join('\n *   ')}\n * Review checklist: ${path.basename(file).replace(/\.spec\.ts$/, '.review.md')}. Run: npx playwright test -c generated/playwright.config.ts ${path.relative(ROOT, file).replace(/\\/g, '/')} --headed\n * Only after review: move it to tests/ (plus an npm script and a dashboard card).\n */\n`;
  const runChecks = (code: string) => { fs.writeFileSync(file, header + code); return [...staticChecks(code), typeCheck(file), listCheck(file)]; };
  let code = extractCode(ans.text);
  let checks = runChecks(code);
  // one repair round: the problems found go back to the same model ("fix exactly these"), the result is checked again
  const rounds: string[] = [];
  const maxFix = Math.max(0, Number(process.env.AGENT_GENERATE_FIX_ROUNDS ?? 2));
  for (let round = 1; round <= maxFix && checks.some((c) => c.ok === false); round++) {
    const problems = checks.filter((c) => c.ok !== true).map((c) => `- ${c.what}`).join('\n');
    console.log(`Round ${round}: ${checks.filter((c) => c.ok === false).length} problem(s) found - asking ${describeAnswer(ans)} to fix them...`);
    const [fix] = await ask(`${prompt}\n\nYOUR PREVIOUS SPEC:\n\`\`\`ts\n${code}\`\`\`\n\nTHE PROJECT'S CHECKS FOUND THESE PROBLEMS - fix exactly these, keep everything else:\n${problems}\n\nAnswer with the complete corrected spec in ONE \`\`\`ts code block.`,
      { system: `You write Playwright end-to-end tests for the FlexiFunnels web app in this project's exact style.\n\n${RULES}`, effort: 'high', maxTokens: 16000, timeoutMs: 400000, only: ans.provider });
    if (!fix || fix.error || !fix.text) { rounds.push(`Round ${round}: the model did not answer (${fix ? describeAnswer(fix) : 'no answer'}) - first version kept.`); break; }
    const fixedCode = extractCode(fix.text);
    const fixedChecks = runChecks(fixedCode);
    const bad = (cs: Check[]) => cs.filter((c) => c.ok === false).length;
    if (bad(fixedChecks) <= bad(checks)) { rounds.push(`Round ${round}: ${bad(checks)} -> ${bad(fixedChecks)} problem(s) - fixed version kept.`); code = fixedCode; checks = fixedChecks; }
    else { rounds.push(`Round ${round}: the fix made it worse (${bad(checks)} -> ${bad(fixedChecks)}) - first version kept.`); checks = runChecks(code); }
  }
  const failed = checks.filter((c) => c.ok === false).length, warned = checks.filter((c) => c.ok === 'warn').length;
  const review = [`# Review: ${path.basename(file)}`, '', `**Scenario:** ${scenario.replace(/\n/g, '  \n')}  `, `**Written by:** ${describeAnswer(ans)} · ${new Date().toLocaleString('en-GB')}  `,
    `**Automatic checks:** ${checks.length - failed - warned} passed, ${warned} warning(s), ${failed} problem(s)`, ...(rounds.length ? ['', `**Repair:** ${rounds.join(' ')}`] : []), '', '## Automatic checks', '', ...checks.map((c) => `- ${icon(c)} ${c.what}`), '',
    '## Human review checklist', '', '- [ ] The steps match the scenario (nothing missing, nothing extra)', '- [ ] Every `TODO(review)` step checked against the real page (locators, wording)',
    '- [ ] Uses the right account / profile, creates only test data (names start with QA / the run id)', '- [ ] Manual steps (OTP, paying by hand) are clearly marked',
    '- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts ' + path.relative(ROOT, file).replace(/\\/g, '/') + ' --headed`', '- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`', '',
    '<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>'].join('\n');
  fs.writeFileSync(file.replace(/\.spec\.ts$/, '.review.md'), review);
  console.log(`\n=== ${path.relative(ROOT, file)} (${describeAnswer(ans)})\n${checks.map((c) => `${icon(c)} ${c.what}`).join('\n')}\nReview: ${path.relative(ROOT, file.replace(/\.spec\.ts$/, '.review.md'))}`);
}
