/**
 * The assistant's tools. Each one does ONE thing through the dashboard server (the "host"), so the assistant runs
 * flows exactly like the dashboard buttons do. Anything that starts a run, saves or deletes is only PROPOSED here:
 * it becomes a card with a button in the chat, and nothing happens until the person clicks it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { guideFor, guideList } from '../lib/guides.mts';

export interface FlowCard { t?: string; short?: string; d?: string; s?: string[]; tags?: string[]; section?: string; profile?: string;
  fields?: { key: string; label: string; hint?: string; required?: boolean; options?: [string, string][] }[]; preset?: { base: string; options: Record<string, unknown> } }
export interface Flow { name: string; command: string; card: FlowCard; category: string }
export interface RunEntry { id: string; script: string; status: string; started: number; seconds?: number; profile?: string; reason?: string; at?: string; passed?: number; failed?: number }
export interface Host {
  root: string;
  flows(): Flow[];
  status(): { running: null | { id: string; script: string; started: number; step?: string; manual?: string }; queue: { script: string; label: string }[] };
  runs(limit: number): RunEntry[];
  run(id: string): (RunEntry & { summary?: { steps?: { n: number; title: string; state: string; flow?: string }[]; failures?: { at?: string; reason?: string }[] } }) | null;
  log(id: string): string;
}
export interface Action { id: string; kind: 'run' | 'save' | 'delete' | 'choice' | 'code' | 'suite'; title: string; detail: string; status: 'proposed' | 'done' | 'cancelled' | 'failed'; data: Record<string, unknown>; result?: string; at: number }

/** JSON-schema tool definitions (shared by Claude and Ollama). */
export const TOOL_DEFS = [
  { name: 'find_flows', description: 'Search the automation flows (tests) that exist: by words in the title / description / category. Returns up to 25 with their script name. Use first, before proposing a run or writing a new test.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'words to search for, e.g. "two step checkout", "membership subscription", "white label funnel"; empty = every category with counts' } }, required: [] } },
  { name: 'flow_details', description: 'Everything about one flow: what it does, its steps, the values it asks for before a run (fields), which account it uses, tags such as "Buys with test card".',
    input_schema: { type: 'object', properties: { script: { type: 'string', description: 'the script name, e.g. single:two-step' } }, required: ['script'] } },
  { name: 'propose_run', description: 'ONLY when the person\'s latest message asks to run / check / test something: propose running a flow (or a generated test "gen:<file>"). Never for a question about results. Shows a card with a Run button - the run starts ONLY when the person clicks it. Fill every required field. account: user = their own account, test = the Test account, whitelabel = the client app.',
    input_schema: { type: 'object', properties: { script: { type: 'string' }, account: { type: 'string', enum: ['user', 'test', 'whitelabel'] }, force: { type: 'boolean', description: 'only when the person insists on running a generated test whose checks failed' }, resume: { type: 'boolean', description: 'continue a failed run of this flow from its stuck step (saved progress) instead of starting over' }, fields: { type: 'object', description: 'values for the flow\'s fields, by key (e.g. {"projectName":"QA ..."})' }, why: { type: 'string', description: 'one sentence: what this run will check, and what it creates or buys' } }, required: ['script', 'why'] } },
  { name: 'ask_choices', description: 'Ask the person to PICK options (a card with buttons; they can also type their own). Use it BEFORE writing a new test, and before a run whenever a decision is missing: which account, start from scratch (create project + product) or use an existing project, payment gateway, 1-step or 2-step checkout, currency, coupon type... One card, 1-4 questions, 2-6 short options each (multi: true when several can be picked). After calling it STOP: no more tools in this answer - the answers come as the next message.',
    input_schema: { type: 'object', properties: { intro: { type: 'string', description: 'one short line above the questions' }, questions: { type: 'array', description: '1-4 questions', items: { type: 'object', properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' }, description: '2-6 short options' }, multi: { type: 'boolean', description: 'true = several options can be picked' } }, required: ['question', 'options'] } } }, required: ['questions'] } },
  { name: 'run_status', description: 'What is running right now (flow, current step, waiting for a manual step?) and what is queued.', input_schema: { type: 'object', properties: {}, required: [] } },
  { name: 'bug_review', description: 'Bug tester + strategist review of the current (uncommitted) work: automatic checkpoints - TypeScript compiles, every test loads, JSON files parse, npm scripts / dashboard cards point at real files, personal files stay out of git, risky patterns in the changed lines (waits without limits, process.env leaks, hard-coded app URL, gateway by .first(), tests/imported). Use for "bug test / review / check what we did today", then follow the procedure (live proof = propose runs of the changed flow + its base flow). Read-only; takes 1-3 minutes (fast: true skips tsc + test list).',
    input_schema: { type: 'object', properties: { fast: { type: 'boolean', description: 'skip tsc and playwright --list' } }, required: [] } },
  { name: 'failure_digest', description: 'What failed recently, grouped by cause and sorted into App bug / Test needs a fix / Account setup / Browser or network / Stopped, with what to do first. Use for "what failed overnight / today / this week", "morning summary", "anything broken?". Read-only.',
    input_schema: { type: 'object', properties: { hours: { type: 'number', description: 'period in hours, default 24 (max 720)' } }, required: [] } },
  { name: 'recent_runs', description: 'The latest runs with their result, newest first. Optional filter by script or status.',
    input_schema: { type: 'object', properties: { limit: { type: 'number' }, script: { type: 'string' }, status: { type: 'string', enum: ['passed', 'failed', 'stopped'] } }, required: [] } },
  { name: 'run_details', description: 'One run: its steps and their state, the failure (step + reason), and the last lines of its log.',
    input_schema: { type: 'object', properties: { run_id: { type: 'string' } }, required: ['run_id'] } },
  { name: 'triage_run', description: 'Analyse why a run failed (app bug / flaky selector / test data / environment), with evidence and a suggested fix; writes a draft bug for suspected app bugs. Takes up to a few minutes.',
    input_schema: { type: 'object', properties: { run_id: { type: 'string' } }, required: ['run_id'] } },
  { name: 'propose_tool_suite', description: 'When the person gives a LIST of features to test through the FlexiFunnels MCP connectors (tools) and wants a report sheet (# / Tool name / Area / Read or write / Description / Status / Note): propose the MCP tool test suite. Shows a card; when clicked BugHunter maps each feature to the connector tools, tests them for real on the account (creates "QA BH" test data, never changes other data) and makes the .xlsx report.',
    input_schema: { type: 'object', properties: { features: { type: 'string', description: 'the features, one per line, exactly as the person wrote them' }, account: { type: 'string', description: 'MCP account id (default tier7)' }, prefix: { type: 'string', description: 'id prefix for the sheet, default FF' } }, required: ['features'] } },
  { name: 'page_check', description: 'LIVE PAGE CHECK (read-only, 1-2 min) of PUBLISHED pages for a ticket: (1) speed / caching / CDN / first load / Meta Pixel timing; (2) verification / crawler tickets (Google Ads phone-number or text mismatch, call / WhatsApp asset disapproved, "can Google see X", noindex) - put the text or phone numbers in find; (3) conversion-tracking tickets (fixed purchase value / same transaction id / missing currency / Enhanced Conversions, GTM / gtag / dataLayer) - pass the ticket or tags=true. Writes the team-format report (Reported by / Issue / Observation / testing side / escalate) with the exact fix. Pass the ticket text when there is one. Only GETs public URLs; never changes anything.',
    input_schema: { type: 'object', properties: { urls: { type: 'string', description: 'the page links to test, separated by spaces or new lines (max 5); not the app.flexifunnels.com editor links' }, ticket: { type: 'string', description: 'the ticket / customer text, as the person pasted it (optional; personal data is removed automatically)' }, reporter: { type: 'string', description: 'name for "Reported by" (default: the tester\'s first name)' }, tags: { type: 'boolean', description: 'tracking tag check (conversion / purchase events, GTM containers) - on by itself for a conversion-tracking ticket' }, find: { type: 'string', description: 'verification / crawler check: the exact text or phone numbers that must be on the page (comma separated), e.g. "+91 80000 00000" (optional)' } }, required: ['urls'] } },
  { name: 'feature_guide', description: 'What BugHunter knows about one FlexiFunnels feature (verified on the live app): how it works, business rules, real screens + locators, MCP tools, bugs found before and the team TEST-CASE CATALOGUE with how they write cases. Call it FIRST whenever the person asks for test cases, scenarios or a script on that feature (e.g. affiliate), and base the answer on it. Empty feature = list the guides.',
    input_schema: { type: 'object', properties: { feature: { type: 'string', description: 'e.g. "affiliate", "affiliate custom commission", "customer mapping"' } }, required: [] } },
  { name: 'explore_app', description: 'Look at the LIVE FlexiFunnels app (read-only, with the saved login of an account) and report what is really on a page: fields with their labels / placeholders / dropdown options, buttons, tabs, links - each with a ready Playwright locator. Can click through to a form first. Never saves, publishes, deletes or pays; "Create / Add" buttons are only clicked on the test account (they can save an empty draft). Use it before generate_test for any screen no page object covers, or when a test failed on a locator. Takes ~30 s. Pass the returned notes name to generate_test.',
    input_schema: { type: 'object', properties: { path: { type: 'string', description: 'app page to open, e.g. /products, /products?activeTab=coupons, /funnels, /projects' }, steps: { type: 'string', description: 'optional, one per line: "click: Coupons", "click: Create Coupon", "fill: Coupon Name = QA test", "select: Discount Type = Percentage", "open: /path"' }, account: { type: 'string', enum: ['user', 'test', 'whitelabel'], description: 'default test' }, name: { type: 'string', description: 'short name for the notes, e.g. coupon-form' }, fresh: { type: 'boolean', description: 'look again even if the same page was explored in the last 24 h' } }, required: ['path'] } },
  { name: 'generate_test', description: 'Write a NEW Playwright test for a scenario when no existing flow fits. Uses the project\'s page objects (with their exact option fields), the closest existing test as a model, and live page findings from explore_app. The spec goes to generated/ with automatic checks (TypeScript etc.). Takes a few minutes. Afterwards read_generated to see it and the check results.',
    input_schema: { type: 'object', properties: { scenario: { type: 'string', description: 'the scenario in plain words: what the user does and what should happen (include values, e.g. 10% coupon)' }, name: { type: 'string', description: 'short file name, e.g. trial-open-course' }, explore: { type: 'string', description: 'notes name(s) from explore_app, comma separated' } }, required: ['scenario'] } },
  { name: 'read_generated', description: 'A generated test: its code and its automatic check results (problems, warnings, TODO(review) steps).',
    input_schema: { type: 'object', properties: { file: { type: 'string', description: 'file name in generated/, e.g. trial-open-course.spec.ts' } }, required: ['file'] } },
  { name: 'list_generated', description: 'The generated tests waiting in generated/ (not saved yet).', input_schema: { type: 'object', properties: {}, required: [] } },
  { name: 'propose_save', description: 'Propose saving a test for later (shows a Save button). kind "generated": a generated spec becomes a saved test. kind "preset": an existing flow plus its account / field values saved under a new name. Saved tests show in the dashboard under "Saved tests".',
    input_schema: { type: 'object', properties: { kind: { type: 'string', enum: ['generated', 'preset'] }, name: { type: 'string', description: 'a short title for the saved test' }, description: { type: 'string' }, file: { type: 'string', description: 'generated: the spec file name' }, script: { type: 'string', description: 'preset: the flow script' }, account: { type: 'string', enum: ['user', 'test', 'whitelabel'] }, fields: { type: 'object' } }, required: ['kind', 'name'] } },
  { name: 'propose_delete_saved', description: 'Propose deleting a saved test (shows a Delete button).', input_schema: { type: 'object', properties: { script: { type: 'string', description: 'saved:<name>' } }, required: ['script'] } },
  { name: 'qa_overview', description: 'QA Lab (uploaded bug sheets): uploads, bugs (with module / risk / analysed / duplicates), test cases by status and readiness, and their REAL run results. Use for "analyze my bug sheet", "which tests are blocked", "what failed", "uncovered areas".',
    input_schema: { type: 'object', properties: { module: { type: 'string', description: 'optional: only this module' } }, required: [] } },
  { name: 'qa_bug', description: 'One QA Lab bug by its id or its sheet id (e.g. DEMO-2): all fields, source (file / sheet / row), the AI analysis (root-cause hypothesis + confidence, missing info, strategy, related flows), duplicates and its test cases with readiness and results.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'qa_write_cases', description: 'Write test cases for a QA Lab bug (by id or sheet id) - they are DRAFTS the person reviews and approves in QA Lab -> Test cases. Takes ~30-60 s.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, account: { type: 'string', enum: ['test', 'user', 'whitelabel'] } }, required: ['id'] } },
  { name: 'run_summary', description: 'Facts about recent runs: pass/fail per feature and environment, new failures, fixed, flaky.', input_schema: { type: 'object', properties: { since: { type: 'string', description: 'e.g. 24h, 7d' } }, required: [] } },
] as const;

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n…(cut)` : s);
/** Runs an agent script WITHOUT blocking the dashboard server (spawnSync froze every page while a test was generated). */
const nodeScript = (host: Host, file: string, args: string[], timeoutMs: number): Promise<string> => new Promise((resolve) => {
  let out = '', done = false;
  const child = spawn(process.execPath, [path.join(host.root, 'agent', file), ...args], { cwd: host.root, env: process.env, windowsHide: true });
  const finish = (extra = '') => { if (done) return; done = true; clearTimeout(timer); resolve((out.trim() + extra).trim() || '(no output)'); };
  const timer = setTimeout(() => { child.kill(); finish(`\n(stopped after ${Math.round(timeoutMs / 60000)} min)`); }, timeoutMs);
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  child.on('error', (e) => finish(`\n${e.message}`)); child.on('close', () => finish());
});
const ACCOUNTS = new Set(['user', 'test', 'whitelabel']);

/** Runs one tool. Proposals return { action } for the chat to show as a card. */
export async function runTool(host: Host, name: string, input: Record<string, unknown>, propose: (a: Omit<Action, 'id' | 'status' | 'at'>) => Action): Promise<string> {
  // some models (Gemini) send an object field as JSON text: read it back as an object
  if (typeof input.fields === 'string') { try { input = { ...input, fields: JSON.parse(input.fields as string) }; } catch { input = { ...input, fields: {} }; } }
  // the flow list only for the tools that need it (loading it for run_status / recent_runs cost time)
  let flowsCache: ReturnType<Host['flows']> | null = null;
  const flowsList = () => (flowsCache ??= host.flows());
  const find = (s: unknown) => flowsList().find((f) => f.name === String(s || '').trim());
  switch (name) {
    case 'find_flows': {
      const q = String(input.query || '').toLowerCase().trim();
      if (!q) {
        const cats: Record<string, number> = {}; for (const f of flowsList()) cats[f.category] = (cats[f.category] || 0) + 1;
        return `Categories (flows): ${Object.entries(cats).map(([c, n]) => `${c} ${n}`).join(', ')}. Search with words to list flows.`;
      }
      const words = q.split(/\s+/).filter((w) => w.length > 1);
      const scored = flowsList().map((f) => {
        const hay = `${f.name} ${f.card.t || ''} ${f.card.short || ''} ${f.card.d || ''} ${f.category} ${(f.card.tags || []).join(' ')}`.toLowerCase();
        return { f, score: words.reduce((s, w) => s + (hay.includes(w) ? (f.name.includes(w) || (f.card.t || '').toLowerCase().includes(w) ? 2 : 1) : 0), 0) };
      }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 25);
      if (!scored.length) return `No flow matches "${q}". Try other words, or generate_test for a new scenario.`;
      return scored.map(({ f }) => `- ${f.name} [${f.category}] ${f.card.t || ''}${(f.card.tags || []).length ? ` {${(f.card.tags || []).join(', ')}}` : ''}${(f.card.fields || []).some((x) => x.required) ? ` (needs: ${(f.card.fields || []).filter((x) => x.required).map((x) => x.key).join(', ')})` : ''}${f.card.profile ? ` (always ${f.card.profile} account)` : ''}`).join('\n');
    }
    case 'flow_details': {
      const f = find(input.script);
      if (!f) return `No flow "${input.script}". Use find_flows.`;
      return [`${f.name} - ${f.card.t || ''}`, `Category: ${f.category}`, f.card.d ? `What it does: ${f.card.d}` : '', f.card.s?.length ? `Steps: ${f.card.s.join(' -> ')}` : '',
        f.card.tags?.length ? `Tags: ${f.card.tags.join(', ')}` : '', f.card.profile ? `Account: always the ${f.card.profile} profile` : 'Account: the one chosen for the run (user / test / whitelabel)',
        f.card.fields?.length ? `Fields:\n${f.card.fields.map((x) => `  - ${x.key}${x.required ? ' (required)' : ''}: ${x.label}${x.hint ? ` - ${x.hint}` : ''}${x.options ? ` [${x.options.map((o) => o[0]).join('|')}]` : ''}`).join('\n')}` : 'Fields: none',
        f.card.preset ? `Saved preset of ${f.card.preset.base} with ${JSON.stringify(f.card.preset.options)}` : '', `Command: ${f.command}`].filter(Boolean).join('\n');
    }
    case 'ask_choices': {
      let qs = input.questions as unknown;
      if (typeof qs === 'string') { try { qs = JSON.parse(qs); } catch { qs = []; } }
      const questions = (Array.isArray(qs) ? qs : []).map((q) => {
        const o = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>;
        let opts = o.options as unknown; if (typeof opts === 'string') { try { opts = JSON.parse(opts); } catch { opts = String(opts).split(/\s*[|,;]\s*/); } }
        return { question: String(o.question || '').trim().slice(0, 160), options: (Array.isArray(opts) ? opts : []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 6), multi: !!o.multi };
      }).filter((q) => q.question && q.options.length >= 2).slice(0, 4);
      if (!questions.length) return 'No valid question: give 1-4 questions, each with 2-6 options.';
      const a = propose({ kind: 'choice', title: String(input.intro || 'A few details first').slice(0, 160), detail: '', data: { questions } });
      return `Card ${a.id} shown with ${questions.length} question(s). STOP now: no more tools; the person's answers arrive as the next message.`;
    }
    case 'propose_run': {
      const script = String(input.script || '').trim();
      const gen = script.startsWith('gen:') ? script.slice(4) : '';
      const f = find(script);
      // a project field means an EXISTING project: words like "new project" are not a name
      const pf = (input.fields && typeof input.fields === 'object' ? input.fields : {}) as Record<string, unknown>;
      const proj = String(pf.projectName ?? '').trim();
      if (proj && /^(?:(?:a|an|any|my|the|some|test|qa)\s+)?(?:new|fresh|another|random|existing)?\s*project(?:\s+name)?$|^new\b|from scratch/i.test(proj)) {
        const creators = flowsList().filter((x) => (x.card.tags || []).some((t) => /creates (a|2) project/i.test(t))).slice(0, 8).map((x) => `${x.name} (${x.card.t || ''})`).join('; ');
        return `Not proposed: "${proj}" is not a project name. The projectName field needs an EXISTING project on the account. If the person wants everything created from scratch, use a flow that creates its own project (${creators}) or generate a test that creates it; otherwise ask_choices / ask for the real project name.`;
      }
      if (gen && !fs.existsSync(path.join(host.root, 'generated', path.basename(gen)))) return `No generated test "${gen}". Use list_generated.`;
      if (gen) {
        // a generated test whose automatic checks still fail (TypeScript errors, missing methods) would only fail on the app
        const review = path.join(host.root, 'generated', path.basename(gen).replace(/\.spec\.ts$/, '.review.md'));
        const problems = fs.existsSync(review) ? fs.readFileSync(review, 'utf8').split(/\r?\n/).filter((l) => /^- ❌/.test(l)) : [];
        if (problems.length && !input.force) return `Not proposed: ${path.basename(gen)} still has ${problems.length} problem(s) from its automatic checks:\n${problems.join('\n')}\nTell the person, then fix it: explore_app the screens involved and generate_test again with those notes. (Only if the person insists on running it anyway: propose_run again with force: true.)`;
      }
      if (!gen && !f) return `No flow "${script}". Use find_flows.`;
      const fields = (input.fields && typeof input.fields === 'object' ? input.fields : {}) as Record<string, unknown>;
      const missing = (f?.card.fields || []).filter((x) => x.required && !String(fields[x.key] ?? '').trim()).map((x) => `${x.key} (${x.label})`);
      if (missing.length) return `Cannot propose yet - required values missing: ${missing.join(', ')}. Ask the person for them.`;
      const account = ACCOUNTS.has(String(input.account)) ? String(input.account) : '';
      const a = propose({ kind: 'run', title: `Run: ${f?.card.t || gen}`, detail: [String(input.why || ''), f?.card.tags?.length ? `(${f.card.tags.join(', ')})` : '',
        account || f?.card.profile ? `Account: ${f?.card.profile || account}` : 'Account: the dashboard default', Object.keys(fields).length ? `Values: ${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join(', ')}` : '', input.resume ? 'Resumes from the stuck step (saved progress)' : ''].filter(Boolean).join(' · '),
        data: { script, account, fields, ...(input.resume ? { resume: true } : {}) } });
      return `Proposed (card ${a.id}). The person must click Run on the card - say so; do not claim it is running.`;
    }
    case 'run_status': {
      const s = host.status();
      return [s.running ? `Running: ${s.running.script} (run ${s.running.id}), started ${Math.round((Date.now() - s.running.started) / 60000)} min ago${s.running.step ? `, now at: ${s.running.step}` : ''}${s.running.manual ? `, WAITING FOR A MANUAL STEP: ${s.running.manual}` : ''}` : 'Nothing is running.',
        s.queue.length ? `Queued: ${s.queue.map((q) => q.label || q.script).join(', ')}` : 'Queue empty.'].join('\n');
    }
    case 'bug_review': {
      const B = await import('../lib/bugtester.mts');
      const cps = B.runReviewCheckpoints({ skipSlow: !!input.fast });
      return `${B.checkpointsText(cps)}\n\n${B.BUG_TESTER_PROCEDURE}`.slice(0, 9000);
    }
    case 'failure_digest': {
      const hours = Math.max(1, Math.min(720, Number(input.hours) || 24));
      const D = await import('../digest.mts');
      const d = await D.buildDigest({ sinceMs: hours * 3600e3, ai: false });
      return `${d.speak}

${d.md}`.slice(0, 7000);
    }
    case 'recent_runs': {
      let list = host.runs(200);
      if (input.script) list = list.filter((r) => r.script === input.script);
      if (input.status) list = list.filter((r) => r.status === input.status);
      list = list.slice(0, Math.max(1, Math.min(30, Number(input.limit) || 10)));
      return list.length ? list.map((r) => `- ${r.id} ${r.script} ${r.status}${r.seconds ? ` ${Math.round(r.seconds / 60)} min` : ''} [${r.profile || 'user'}]${r.reason ? ` - ${r.reason.slice(0, 120)}` : ''}`).join('\n') : 'No runs match.';
    }
    case 'run_details': {
      const r = host.run(String(input.run_id || ''));
      if (!r) return `No run "${input.run_id}".`;
      const steps = (r.summary?.steps || []).map((s) => `${s.n}. ${s.title} [${s.state}]`).slice(0, 25).join('\n');
      const fail = (r.summary?.failures || []).map((f) => `${f.at || ''}: ${f.reason || ''}`).join('\n');
      const tail = host.log(r.id).split(/\r?\n/).filter((l) => l.trim() && !/^\s*at |──|DEP0190/.test(l)).slice(-30).join('\n');
      return short([`Run ${r.id}: ${r.script} ${r.status} [${r.profile || 'user'}]`, steps && `Steps:\n${steps}`, fail && `Failure:\n${fail}`, `Last log lines:\n${tail}`].filter(Boolean).join('\n\n'), 6000);
    }
    case 'triage_run': return short(await nodeScript(host, 'triage.mts', ['--run', String(input.run_id || '')], 10 * 60e3), 5000);
    case 'run_summary': return short(await nodeScript(host, 'summary.mts', ['--since', String(input.since || '24h'), '--no-ai', '--quiet'], 60e3) + '\n' + (() => { try { return fs.readFileSync(path.join(host.root, 'agent-reports', 'summary', 'latest.md'), 'utf8'); } catch { return ''; } })(), 5000);
    case 'qa_overview': case 'qa_bug': case 'qa_write_cases': {
      const st = await import('../qa/store.mts'); const rep = await import('../qa/report.mts');
      const bugs = st.bugs.all(); const all = st.cases.all();
      const findBug = (x: unknown) => { const k = String(x || '').trim().toLowerCase(); return bugs.find((b) => b.id.toLowerCase() === k || b.sourceId.toLowerCase() === k); };
      if (name === 'qa_overview') {
        const mod = String(input.module || '').toLowerCase();
        const bl = bugs.filter((b) => !mod || (b.analysis?.module || b.module).toLowerCase().includes(mod));
        const cl = all.filter((c) => bl.some((b) => b.id === c.bugId)).map((c) => ({ c, r: rep.lastResult(c).status }));
        const tally = (xs: string[]) => Object.entries(xs.reduce((m: Record<string, number>, x) => ((m[x] = (m[x] || 0) + 1), m), {})).map(([k, v]) => `${k} ${v}`).join(', ');
        if (!bugs.length) return 'QA Lab is empty: no bug sheet uploaded yet (QA Lab -> Bugs -> drop a file).';
        return [`Uploads: ${st.uploads.all().map((u) => `${u.name} (${u.status === 'failed' ? `failed: ${u.error}` : `${u.bugs} bugs`})`).join('; ')}`,
          `Bugs${mod ? ` in "${mod}"` : ''}: ${bl.length} (analysed ${bl.filter((b) => b.analysis && b.analysis.model !== 'rules').length}); by module: ${tally(bl.map((b) => b.analysis?.module || b.module || '?'))}; by risk: ${tally(bl.map((b) => b.analysis?.risk || '?'))}`,
          `Possible duplicates: ${bl.filter((b) => b.duplicates?.length).map((b) => b.sourceId || b.id).join(', ') || 'none'}`,
          `Test cases: ${cl.length}; status: ${tally(cl.map((x) => x.c.status)) || '-'}; readiness: ${tally(cl.map((x) => x.c.readiness)) || '-'}; results (real runs): ${tally(cl.map((x) => x.r)) || '-'}`,
          `Bugs without test cases: ${bl.filter((b) => !all.some((c) => c.bugId === b.id)).map((b) => b.sourceId || b.id).join(', ') || 'none'}`,
          ...bl.slice(0, 25).map((b) => `- ${b.sourceId || b.id}: ${b.title.slice(0, 90)} [${b.analysis?.module || b.module || '?'}, ${b.analysis?.risk || 'not analysed'}] cases ${all.filter((c) => c.bugId === b.id).length}`)].join('\n');
      }
      const b = findBug(input.id); if (!b) return `No QA Lab bug "${input.id}". Use qa_overview.`;
      if (name === 'qa_write_cases') {
        const cs = await import('../qa/cases.mts');
        const r = await cs.generateCases(b.id, { environment: ACCOUNTS.has(String(input.account)) ? String(input.account) : undefined });
        return r.error ? `Could not write test cases: ${r.error}` : `Wrote ${r.added.length} DRAFT test case(s) for ${b.sourceId || b.id} (${r.model}): ${r.added.map((c) => `${c.id} [${c.type}] ${c.title} - ${c.readiness}`).join('; ')}. The person reviews / approves them in QA Lab -> Test cases.`;
      }
      const a = b.analysis; const mine = all.filter((c) => c.bugId === b.id);
      return short([`${b.sourceId || b.id} (${b.id}): ${b.title}`, `Source: ${b.source.file}${b.source.sheet ? ` / ${b.source.sheet}` : ''}${b.source.row ? ` row ${b.source.row}` : ''}`,
        b.steps && `Steps: ${b.steps}`, b.expected && `Expected: ${b.expected}`, b.actual && `Actual: ${b.actual}`, `Severity ${b.severity || '-'}, priority ${b.priority || '-'}, environment ${b.environment || '-'}`,
        a ? `Analysis (${a.model}): module ${a.module}; risk ${a.risk}; root-cause hypothesis (${a.confidence} confidence): ${a.rootCause}; missing: ${a.missing.join(', ') || 'nothing'}; strategy: ${a.strategy}; related flows: ${a.relatedFlows.join(', ') || 'none'}` : 'Not analysed yet.',
        b.duplicates?.length ? `Possible duplicates: ${b.duplicates.map((d) => bugs.find((x) => x.id === d)?.sourceId || d).join(', ')}` : '',
        `Test cases (${mine.length}): ${mine.map((c) => `${c.id} ${c.title} [${c.status}, ${c.readiness}, last result ${rep.lastResult(c).status}]`).join('; ') || 'none'}`].filter(Boolean).join('\n'), 5000);
    }
    case 'propose_tool_suite': {
      const list = String(input.features || '').split(/\r?\n|;/).map((x) => x.replace(/^\s*[-*\d.)]+\s*/, '').trim()).filter((x) => x && !/^feature$/i.test(x));
      if (!list.length) return 'No features given: ask for the list (one per line).';
      const account = String(input.account || 'tier7').replace(/[^\w-]/g, '');
      const a = propose({ kind: 'suite', title: `Test ${list.length} features through the MCP tools (${account})`, detail: `${list.slice(0, 6).join(' · ')}${list.length > 6 ? ` … +${list.length - 6} more` : ''}. Creates "QA BH" test data on the account; changes, deletes, refunds or cancels only what it created. Report: .xlsx in the team format (QA Lab -> Support & MCP).`, data: { features: list, account, prefix: String(input.prefix || 'FF') } });
      return `Proposed (card ${a.id}). The person must click Start tests; the report link comes into this chat when it is done (it can take 20-60 min for a long list).`;
    }
    case 'page_check': {
      const pcMod = await import('../qa/pagecheck.mts');
      const urls = String(input.urls || '').split(/[\s,]+/).filter((u) => /^https?:\/\//i.test(u) && !/app\.flexifunnels\.com\/(projects|products|funnels)/i.test(u));
      if (!urls.length) return 'No page link to test: give the published page URLs (https://...).';
      // the person's own first name (Settings -> My details) unless they named someone; never the assistant itself
      let reporter = String(input.reporter || '').trim(); if (/^(bug ?hunter|flexi bughunter|qa|assistant|ai|tester)$/i.test(reporter)) reporter = '';
      if (!reporter) { try { reporter = String(JSON.parse(fs.readFileSync(path.join(host.root, 'my-details.json'), 'utf8')).firstName || '').trim(); } catch { /* none */ } }
      const find = String(input.find || '').split(',').map((x) => x.trim()).filter(Boolean);
      const pc = await pcMod.checkPages(urls, { ticket: input.ticket ? String(input.ticket) : undefined, find: find.length ? find : undefined, tags: input.tags === true ? true : undefined });
      const rep = await pcMod.pageReport(pc, reporter || 'QA');
      return `REPORT (saved as qa-data/pagecheck/${pc.id}.md) - show it to the person exactly as written, then say in one line what needs the devs:\n\n${rep.text}\n\n---\nMEASURED FACTS (for follow-up questions):\n${pcMod.factsText(pc)}`;
    }
    case 'feature_guide': {
      const q = String(input.feature || '').trim();
      if (!q) return guideList().map((g) => `- ${g.feature} (${g.file}): ${g.sections.join(' | ')}`).join(String.fromCharCode(10)) || 'No feature guides yet (agent/knowledge/*.md).';
      return guideFor(q, { maxChars: 24000 }) || `No guide matches "${q}". Guides: ${guideList().map((g) => g.feature).join(', ') || 'none'}`;
    }
    case 'explore_app': {
      const account = ACCOUNTS.has(String(input.account)) ? String(input.account) : 'test';
      const name = String(input.name || input.path || 'page').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'page';
      const args = ['--profile', account, '--path', String(input.path || '/'), '--name', name];
      if (input.steps) args.push('--steps', String(input.steps));
      // same page + steps + account explored in the last 24 h: reuse it (faster, and no second empty draft from a Create button)
      const dir = path.join(host.root, 'agent-reports', 'explore');
      const key = JSON.stringify({ account, path: String(input.path || '/').trim(), steps: String(input.steps || '').trim().replace(/\s*\n\s*/g, '\n') });
      if (!input.fresh && fs.existsSync(dir)) {
        for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.key.json'))) {
          try {
            const k = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as { key: string; at: number; name: string };
            const md = path.join(dir, `${k.name}.md`);
            if (k.key === key && Date.now() - k.at < 24 * 3600e3 && fs.existsSync(md)) {
              return short(fs.readFileSync(md, 'utf8').replace(/## Accessibility tree[\s\S]*$/, ''), 6000) + `\n\n(Explored ${Math.round((Date.now() - k.at) / 60000)} min ago - reused; pass fresh: true for a new look.) Notes name: ${k.name} - pass explore: "${k.name}" to generate_test.`;
            }
          } catch { /* ignore a broken key file */ }
        }
      }
      const out = await nodeScript(host, 'explore.mts', args, 3 * 60e3);
      if (/^Saved: /m.test(out)) fs.writeFileSync(path.join(dir, `${name}.key.json`), JSON.stringify({ key, at: Date.now(), name }));
      // the locator tables matter; the accessibility tree is long
      return short(out.replace(/## Accessibility tree[\s\S]*?(?=\nSaved:)/, ''), 6000) + `\n\nNotes name: ${name} - pass explore: "${name}" to generate_test. Tell the person briefly what you found (fields / buttons that matter).`;
    }
    case 'generate_test': {
      const args = [String(input.scenario || '')]; if (input.name) args.push('--name', String(input.name));
      if (input.explore) args.push('--explore', String(input.explore));
      const out = await nodeScript(host, 'generate.mts', args, 15 * 60e3);
      return short(out, 4000) + '\n\nNext: read_generated with the file name above, tell the person what it does and what the checks found. If a check failed (❌), say so and do NOT offer a run - offer to explore the screens involved and generate again. Otherwise offer propose_run (script "gen:<file>") and propose_save.';
    }
    case 'read_generated': {
      const file = path.basename(String(input.file || '').replace(/^gen:/, ''));
      const p = path.join(host.root, 'generated', file);
      if (!fs.existsSync(p)) return `No generated test "${file}".`;
      const review = p.replace(/\.spec\.ts$/, '.review.md');
      const code = fs.readFileSync(p, 'utf8');
      // values the test reads from the environment = fields to pass with propose_run
      const FIELD_OF: Record<string, string> = { QA_PROJECT_NAME: 'projectName', MEMBERSHIP_COURSE: 'membershipCourse', CHECK_URL: 'checkUrl', FE_URL: 'feUrl', PRODUCT_GATEWAY: 'productGateway', CHECKOUT_CURRENCY: 'checkoutCurrency', INR_GATEWAY: 'gateway', PURCHASE_URL: 'purchaseUrl' };
      const envs = [...new Set([...code.matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => m[1]).filter((e) => !/^(FF_ACCOUNT|RESUME|CI|HEADLESS)$/.test(e)))];
      const needs = envs.length ? `VALUES IT READS: ${envs.map((e) => FIELD_OF[e] ? `${e} -> pass fields {"${FIELD_OF[e]}": "..."} in propose_run` : `${e} (no run field for it - it uses its default)`).join('; ')}. Ask the person for required ones (e.g. an existing project name) before proposing the run.\n\n` : '';
      const reviewText = fs.existsSync(review) ? fs.readFileSync(review, 'utf8').replace(/## Human review checklist[\s\S]*$/, '') : '(no review file)';
      // checks + needed values first: the code is long and may be cut
      return short(`${needs}REVIEW:\n${reviewText}\n\nCODE (${file}):\n${code}`, 9000);
    }
    case 'list_generated': {
      const dir = path.join(host.root, 'generated');
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.spec.ts')) : [];
      return files.length ? files.map((f) => `- ${f}`).join('\n') : 'No generated tests yet.';
    }
    case 'propose_save': {
      const kind = input.kind === 'preset' ? 'preset' : 'generated';
      const name = String(input.name || '').trim();
      if (!name) return 'A name is needed.';
      if (kind === 'generated') {
        const file = path.basename(String(input.file || '').replace(/^gen:/, ''));
        if (!fs.existsSync(path.join(host.root, 'generated', file))) return `No generated test "${file}". Use list_generated.`;
        const a = propose({ kind: 'save', title: `Save test: ${name}`, detail: `${file} becomes a saved test (tests/saved/), listed under "Saved tests". ${String(input.description || '')}`, data: { kind, file, name, description: input.description || '' } });
        return `Proposed (card ${a.id}). The person must click Save.`;
      }
      const f = find(input.script);
      if (!f) return `No flow "${input.script}".`;
      const account = ACCOUNTS.has(String(input.account)) ? String(input.account) : '';
      const fields = (input.fields && typeof input.fields === 'object' ? input.fields : {}) as Record<string, unknown>;
      const a = propose({ kind: 'save', title: `Save preset: ${name}`, detail: `${f.card.t || f.name}${account ? `, ${account} account` : ''}${Object.keys(fields).length ? `, ${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join(', ')}` : ''}. ${String(input.description || '')}`,
        data: { kind, script: f.name, account, fields, name, description: input.description || '' } });
      return `Proposed (card ${a.id}). The person must click Save.`;
    }
    case 'propose_delete_saved': {
      const f = find(input.script);
      if (!f || !f.name.startsWith('saved:')) return `"${input.script}" is not a saved test.`;
      const a = propose({ kind: 'delete', title: `Delete saved test: ${f.card.t || f.name}`, detail: 'Removes it from Saved tests (its run history stays).', data: { script: f.name } });
      return `Proposed (card ${a.id}). The person must click Delete.`;
    }
    default: return `Unknown tool ${name}.`;
  }
}
