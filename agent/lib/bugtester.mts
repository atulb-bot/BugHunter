// Bug tester + strategist: the team's review procedure, shared by every AI part of BugHunter
// (chat, Claude Code bridge, QA Lab test cases, spec generator) and by `npm run agent:review`.
// The procedure text is the person's standing instruction: "a bug tester which is also a strategist ...
// step back, apply self-consistency checks, break the task into smaller checkpoints".
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './env.mts';

/** Full procedure: used for a review turn (chat / Claude Code / agent:review). */
export const BUG_TESTER_PROCEDURE = `BUG TESTER + STRATEGIST PROCEDURE (follow it for any "test / review / check what we did" request)
1. STEP BACK first: list every change in scope (git status / the runs / the request) and what each one must achieve.
   Decide what could go wrong for the business (wrong charge, lost data, false PASS, broken existing flow) before looking at code.
2. CHECKPOINTS: split the work into small checkpoints, run them in order, and report each one (PASS / FAIL / NOT RUN + evidence):
   a) build + load: tsc, playwright --list, JSON files parse, every npm script / dashboard card points at a real file;
   b) safety rules: no personal files tracked, no deletes in suites that must keep data, no hard-coded app URL, gateways by name;
   c) code read of the diff: correctness, edge cases, waits without a time limit, state that leaks between tests (process.env),
      silent passes (a check that returns instead of failing), double payments on resume, shared code that changes other flows;
   d) live proof: run the changed flow AND the base flow it shares code with (regression), on the right profile;
   e) negative paths: wrong input / missing element / second gateway / 2-step form - what happens there?
3. SELF-CONSISTENCY: check every claim twice in two different ways (e.g. a unit check + a live run, a log line + a screenshot,
   re-run once for flakiness). Where the two disagree, say so - never pick the nicer answer.
4. EVIDENCE ONLY: never mark something passed that was not executed; "not run" and "could not check" are valid answers.
5. REPORT: findings sorted by severity (Critical / Important / Minor / Note) with file:line, what breaks, how it was found,
   fixed or not; then what is still untested and the risk of leaving it; then the next step. Short and plain.`;

/** Short version: added to prompts that write test cases / specs. */
export const BUG_TESTER_SHORT = `Think as a bug tester + strategist: cover the happy path AND negative paths (wrong input, missing element,
other gateway / currency, 2-step form), make every check fail loudly (no silent pass), never leak state between tests,
never pay twice on resume, and keep the base flow unchanged when the new option is off.`;

/** Does the message ask for this kind of review? */
export function wantsBugReview(text: string): boolean {
  return /\b(bug ?test\w*|bug tester|strategist|review (what|the work|today|my|our)|check (what|everything) we (did|worked)|self[- ]consisten\w*|checkpoints?|verify (the|our|today)\w* work|detailed (bug|test)\w*)\b/i.test(text || '');
}

export interface Checkpoint { id: string; title: string; status: 'PASS' | 'FAIL' | 'WARN' | 'NOT RUN'; detail: string }

const sh = (cmd: string, ms = 240000) => {
  try { return { ok: true, out: execSync(cmd, { cwd: ROOT, encoding: 'utf8', timeout: ms, stdio: ['ignore', 'pipe', 'pipe'] }) }; }
  catch (e) { const x = e as { stdout?: string; stderr?: string; message: string }; return { ok: false, out: `${x.stdout || ''}${x.stderr || ''}` || x.message }; }
};

const PERSONAL = ['my-details.json', 'affiliate-accounts.json', 'product-setup.json', 'whitelabel-account.json', 'mcp-accounts.json',
  'helpdesk-customer.json', 'notify-email.json', 'edition.json', 'dashboard/team-sync.json', 'dashboard/subscriptions.json', 'created_accounts.csv'];
const PERSONAL_DIRS = ['WhiteLabel_Audit/', 'dashboard/team-data/', 'dashboard/outbox/', 'dist/', 'dashboard/.auth/', 'dashboard/runs/', 'dashboard/bugs/', 'qa-data/', 'state/'];

/** Risky patterns in ADDED lines of the diff (rules from CLAUDE.md + bugs found in earlier reviews). */
const DIFF_RULES: { re: RegExp; why: string }[] = [
  { re: /\.isVisible\(\s*\{\s*timeout/, why: 'isVisible({ timeout }) does not wait - use waitFor({ state: "visible", timeout })' },
  { re: /process\.env\.[A-Z_]+\s*=(?!=)/, why: 'sets process.env in a test - reset it (afterEach) or it leaks into the next test of the worker' },
  { re: /app\.flexifunnels\.com/, why: 'hard-coded app address - use APP_URL (the profile decides it)' },
  { re: /(getBy\w+|locator)\([^)]*(gateway|provider)[^)]*\)[^;]*\.first\(\)/i, why: 'gateway picked with .first() - find it by account name or logo' },
  { re: /waitForTimeout\(\s*(\d{6,}|[3-9]\d{4})\s*\)/, why: 'very long fixed wait - wait for a state instead' },
  { re: /\bopen\([^)]*,\s*['"]w['"]\s*\)/, why: 'file opened for writing before the new content is ready (a failure empties the file)' },
  { re: /(writeFile\w*|open|Edit|Write)\([^)]*tests\/imported\//, why: 'writes into tests/imported/ - never change the user\'s own scripts' },
];

/** Runs the automatic checkpoints a) + b) + the diff scan of c). Live runs (d, e) stay with the person / the dashboard. */
export function runReviewCheckpoints(opts: { skipSlow?: boolean } = {}): Checkpoint[] {
  const out: Checkpoint[] = [];
  const add = (id: string, title: string, status: Checkpoint['status'], detail: string) => out.push({ id, title, status, detail: detail.trim().slice(0, 1500) });

  const status = sh('git status --short', 30000);
  const changed = status.out.split('\n').filter(Boolean);
  add('scope', 'Changes in scope', 'PASS', changed.length ? changed.join('\n') : 'no uncommitted changes');

  if (opts.skipSlow) add('tsc', 'TypeScript compiles', 'NOT RUN', 'skipped (--fast)');
  else {
    const t = sh('npx tsc --noEmit', 300000);
    const errs = t.out.split('\n').filter((l) => /error TS/.test(l) && !/free-trial-flow/.test(l));
    add('tsc', 'TypeScript compiles', errs.length ? 'FAIL' : 'PASS', errs.length ? errs.slice(0, 15).join('\n') : 'no errors (known free-trial-flow errors ignored)');
    const l = sh('npx playwright test --list', 300000);
    const total = (l.out.match(/Total: .*/) || [''])[0];
    add('list', 'Every test loads', l.ok && total ? 'PASS' : 'FAIL', total || l.out.slice(-800));
  }

  const bad: string[] = [];
  for (const f of ['package.json', 'dashboard/flows.json']) { try { JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { bad.push(`${f}: ${(e as Error).message}`); } }
  add('json', 'JSON files parse', bad.length ? 'FAIL' : 'PASS', bad.join('\n') || 'package.json, dashboard/flows.json');

  try {
    const scripts: Record<string, string> = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts || {};
    const missing: string[] = [];
    for (const [k, v] of Object.entries(scripts)) for (const f of v.match(/tests\/[^\s"']+\.spec\.ts/g) || []) if (!fs.existsSync(path.join(ROOT, f))) missing.push(`${k} -> ${f}`);
    const flows = JSON.parse(fs.readFileSync(path.join(ROOT, 'dashboard/flows.json'), 'utf8'));
    const cards = Object.keys(flows.flows || {}).filter((k) => !k.startsWith('_') && !scripts[k]);
    add('wiring', 'npm scripts + dashboard cards point at real files', missing.length || cards.length ? 'FAIL' : 'PASS',
      [...missing.map((m) => `script file missing: ${m}`), ...cards.map((c) => `card without npm script: ${c}`)].join('\n') || 'all scripts and cards resolve');
  } catch (e) { add('wiring', 'npm scripts + dashboard cards point at real files', 'FAIL', (e as Error).message); }

  const tracked0 = sh(`git ls-files -- ${[...PERSONAL, ...PERSONAL_DIRS].join(' ')}`, 30000).out.split('\n').filter(Boolean);
  const tracked = tracked0.filter((f) => !/README(\.\w+)?$/i.test(f)); // placeholder readmes are meant to be in git
  const staged = sh('git diff --cached --name-only', 30000).out.split('\n').filter((f) => f && (PERSONAL.includes(f) || PERSONAL_DIRS.some((d) => f.startsWith(d))));
  add('personal', 'Personal files stay out of git', tracked.length || staged.length ? 'FAIL' : 'PASS', [...tracked, ...staged].join('\n') || 'none tracked or staged');

  // diff scan: tracked changes + new (untracked) files, added lines only
  const diff = sh('git diff -U0', 60000).out;
  const untracked = changed.filter((l) => l.startsWith('??')).map((l) => l.slice(3).trim()).filter((f) => /\.(m?ts|js|mjs)$/.test(f) && !f.startsWith('generated/'));
  const hits: string[] = [];
  let file = '';
  const scan = (f: string, line: string, n?: number) => { for (const r of DIFF_RULES) if (r.re.test(line)) hits.push(`${f}${n ? `:${n}` : ''} - ${r.why}\n    ${line.trim().slice(0, 140)}`); };
  let n = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ b/')) { file = l.slice(6); continue; }
    const h = l.match(/^@@ .*\+(\d+)/); if (h) { n = Number(h[1]); continue; }
    if (l.startsWith('+') && !l.startsWith('+++')) { scan(file, l.slice(1), n); n++; }
  }
  for (const f of untracked) { try { fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((l, i) => scan(f, l, i + 1)); } catch { /* gone */ } }
  // not findings: the rules file itself; an env flag the same file deletes again (reset in afterEach / finally)
  const resets = (f: string) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } };
  const real = hits.filter((h) => {
    if (h.startsWith('agent/lib/bugtester.mts')) return false;
    const m = h.match(/^([^:\s]+)(?::\d+)? - sets process\.env[\s\S]*process\.env\.([A-Z_]+)/);
    return !(m && new RegExp(`delete process\\.env\\.${m[2]}\\b`).test(resets(m[1])));
  });
  add('diff', 'Risky patterns in the changed code', real.length ? 'WARN' : 'PASS', real.slice(0, 25).join('\n') || 'none found');

  add('live', 'Live proof: changed flow + the base flow it shares code with', 'NOT RUN', 'Run them from the dashboard (Run cards) and read their reports - a review is not finished without it.');
  return out;
}

export function checkpointsText(cps: Checkpoint[]): string {
  const icon = { PASS: '✅', FAIL: '❌', WARN: '⚠️', 'NOT RUN': '⏸' } as const;
  return cps.map((c, i) => `${i + 1}. ${icon[c.status]} ${c.title} - ${c.status}\n${c.detail.split('\n').map((l) => `   ${l}`).join('\n')}`).join('\n');
}
