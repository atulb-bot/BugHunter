/**
 * FAILURE TRIAGE - why did a run fail, and is it an app bug?
 *
 *   npm run agent:triage                        the latest failed run
 *   npm run agent:triage -- --run <id>          one run (ids are in the dashboard / agent:summary)
 *   npm run agent:triage -- --all --since 24h   every failed run in a period
 *
 * Collects the error, steps, log, Playwright error details + page snapshot, screenshots, history and MCP state
 * (agent/lib/failure.mts), then gives a likely cause - app bug, flaky selector, test data, environment - with evidence
 * and a suggested fix. Built-in rules always run; the model(s) from AGENT_LLM (Claude and/or Ollama) add their own reading.
 *
 * Output (all for HUMAN REVIEW - nothing is filed anywhere automatically):
 *   agent-reports/triage/<run id>.md                 the analysis
 *   agent-reports/bug-drafts/<run id>.md             suspected app bug: a draft bug entry
 *   agent-reports/bug-drafts/bug-drafts.csv          the same drafts as rows (status "Needs review")
 */
import fs from 'node:fs';
import path from 'node:path';
import { args, reportPath, REPORTS_DIR, ROOT } from './lib/env.mts';
import { parseSince, when } from './lib/runs.mts';
import { gatherFailure, failedRuns, contextText, type FailureContext } from './lib/failure.mts';
import { ask, parseJson, describeAnswer, type Answer } from './lib/llm.mts';

type Category = 'app bug' | 'flaky selector' | 'test data' | 'environment' | 'unclear';
interface Verdict {
  category: Category; confidence: 'low' | 'medium' | 'high'; likely_cause: string; evidence: string[]; suggested_fix: string[];
  app_bug_suspected: boolean;
  bug?: { title: string; product: string; steps: string[]; expected: string; actual: string; severity: 'Critical' | 'High' | 'Medium' | 'Low' };
  source: string;
}

// ---------- built-in rules (always available, no model) ----------
const RULES: { cat: Category; re: RegExp; why: string; fix: string }[] = [
  { cat: 'environment', re: /net::ERR_|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up|Target page, context or browser has been closed|browser has been closed|Executable doesn't exist|tools-missing|HTTP 50[234]|Bad Gateway|Service Unavailable|rate limit/i,
    why: 'The browser, the network or the server was not available while the step ran.', fix: 'Check the internet / VPN and that the app is up, then run the flow again. If the browser was closed by hand, ignore this run.' },
  { cat: 'test data', re: /is not on this account|not (found )?in (the )?(list|"Course products"|Payment Integrations)|No \w+ provider named|account name is set|QA_PROJECT_NAME|MEMBERSHIP_COURSE|already exists|duplicate|no product|Needs a .* name|could not be read - it is needed/i,
    why: 'Something the flow expects to exist (an account name, project, course, gateway or product) is missing or named differently.', fix: 'Check the names in Settings (Product setup -> Gateway accounts, project / course names) against the account, then re-run.' },
  { cat: 'app bug', re: /HTTP [45]\d\d|Internal Server Error|Something went wrong|did not load within|should land on the thank-you page|error page|stayed disabled|was not created|is still not on the project page|did not finish setting up|Stripe card details did not load/i,
    why: 'The app did not do what it should (a page, payment form or saved item never appeared) even though the test reached the right place.', fix: 'Repeat the step by hand on the same account. If it fails the same way, it is an app bug - file it with the screenshot.' },
  { cat: 'flaky selector', re: /strict mode violation|resolved to \d+ elements|intercepts pointer events|element is not (visible|enabled|stable)|locator\.(click|fill|check|waitFor|selectOption)|toBeVisible\(\) failed|getByRole|getByText|Timeout \d+ms exceeded/i,
    why: 'A button or field was not found / not clickable in time - usually a changed label, a cover (pop-up, loading layer) in the way, or a slow page.', fix: 'Look at the page snapshot / screenshot at the failure: if the label changed, update the locator (see agent:heal); if a cover was in the way, wait for it to go.' },
];
function builtinVerdict(c: FailureContext): Verdict {
  const text = [c.reason, c.errorDetails, c.logLines.join('\n')].join('\n');
  if (c.run.status === 'stopped') return { category: 'unclear', confidence: 'high', likely_cause: 'The run was stopped before it finished (by hand or by the queue) - not a test failure.', evidence: [c.reason || 'status: stopped'], suggested_fix: ['Run the flow again if it should have finished.'], app_bug_suspected: false, source: 'built-in rules' };
  const hit = RULES.find((r) => r.re.test(text));
  if (!hit) return { category: 'unclear', confidence: 'low', likely_cause: 'The failure does not match a known pattern.', evidence: [c.reason || 'no reason recorded'], suggested_fix: ['Open the screenshot and the log of the failed step.'], app_bug_suspected: false, source: 'built-in rules' };
  const evidence = [c.reason, (text.match(hit.re) || [''])[0] && `matches "${(text.match(hit.re) || [''])[0]}"`].filter(Boolean) as string[];
  if (c.sameErrorElsewhere.length) evidence.push(`the same error also happened in: ${c.sameErrorElsewhere.join('; ')}`);
  return { category: hit.cat, confidence: hit.cat === 'flaky selector' ? 'low' : 'medium', likely_cause: hit.why, evidence, suggested_fix: [hit.fix], app_bug_suspected: hit.cat === 'app bug', source: 'built-in rules' };
}

/** Which bug-sheet product a failure belongs to - decided by code, not by the model (models guess this badly). */
function productOf(c: FailureContext): string {
  if (/membership|course|community/i.test(c.run.script + ' ' + c.failedStep) || /fleximembership|courses/i.test(c.lastScreenUrl)) return 'FlexiMembership Issues';
  if (/"mismatch"|"missing"/i.test(c.mcpState)) return 'MCP Issues'; // the backend check (agent:verify) disagreed with the UI
  return 'other';
}
/** Steps to reproduce from what the run really did (the steps it finished, then the one that failed). */
function stepsOf(c: FailureContext): string[] {
  const flowOfFailure = c.steps.find((s) => s.state !== 'done')?.flow;
  const done = c.steps.filter((s) => s.state === 'done' && (!flowOfFailure || s.flow === flowOfFailure)).map((s) => s.title);
  return [`Log in to ${c.appUrl} (${c.environment})`, ...[...new Set(done)].slice(0, 10), c.failedStep ? `${c.failedStep} <- fails here` : ''].filter(Boolean);
}
const severityOf = (c: FailureContext): 'Critical' | 'High' | 'Medium' | 'Low' =>
  /buy|purchase|checkout|stripe|payment|thank/i.test(c.failedStep + ' ' + c.reason) ? 'Critical' : /create|publish|build/i.test(c.failedStep) ? 'High' : 'Medium';

const SYSTEM = `You triage failed Playwright end-to-end test runs of the FlexiFunnels web app (funnels, products, checkout, FlexiMembership courses and communities, split tests, white-label client apps).
Classify the most likely cause as exactly one of:
- "app bug": the app misbehaved (error page, payment form or saved item never appears, wrong result) while the test did the right thing
- "flaky selector": the test's locator no longer matches (label changed, element covered, duplicate matches, timing)
- "test data": expected data is missing or named differently (account names, projects, courses, gateways, leftovers)
- "environment": network, browser, server availability, credentials, machine problems
- "unclear": not enough evidence
Base everything on the evidence given; quote it. Never invent steps or errors that are not in the input.`;
const SHAPE = `Return JSON exactly in this shape:
{"category":"app bug|flaky selector|test data|environment|unclear","confidence":"low|medium|high","likely_cause":"one or two sentences",
 "evidence":["short quotes from the input"],"suggested_fix":["1-3 concrete steps"],"app_bug_suspected":true|false,
 "bug":{"title":"short bug title","product":"MCP Issues|FlexiMembership Issues|other","steps":["steps to reproduce, in the app's words"],"expected":"...","actual":"...","severity":"Critical|High|Medium|Low"}}
Include "bug" only when app_bug_suspected is true. Product: FlexiMembership Issues for the membership app (courses, communities, members); MCP Issues for problems with the FlexiFunnels MCP tools/data; otherwise other.`;

function normalise(v: Partial<Verdict> | null, source: string): Verdict | null {
  if (!v || !v.category) return null;
  const cats: Category[] = ['app bug', 'flaky selector', 'test data', 'environment', 'unclear'];
  const category = (cats.find((x) => x === String(v.category).toLowerCase().replace(/_/g, ' ')) || 'unclear') as Category;
  return { category, confidence: (['low', 'medium', 'high'].includes(String(v.confidence)) ? v.confidence : 'low') as Verdict['confidence'],
    likely_cause: String(v.likely_cause || ''), evidence: (v.evidence || []).map(String).slice(0, 6), suggested_fix: (v.suggested_fix || []).map(String).slice(0, 4),
    app_bug_suspected: !!v.app_bug_suspected || category === 'app bug', bug: v.bug, source };
}

async function triage(id: string): Promise<string> {
  const c = gatherFailure(id);
  if (!c) throw new Error(`Run "${id}" is not in the history (dashboard/runs).`);
  const builtin = builtinVerdict(c);
  const answers: Answer[] = c.run.status === 'passed' ? [] : await ask(`${contextText(c)}\n\n${SHAPE}`, { system: SYSTEM, json: true, effort: 'medium', maxTokens: 8000 });
  const modelVerdicts = answers.map((a) => ({ a, v: a.error ? null : normalise(parseJson<Partial<Verdict>>(a.text), describeAnswer(a)) }));
  // the verdict used for the bug draft: Claude if it answered, else Ollama, else the built-in rules
  const main = modelVerdicts.find((m) => m.v && m.a.provider === 'claude')?.v || modelVerdicts.find((m) => m.v)?.v || builtin;

  const L: string[] = [];
  L.push(`# Triage: ${c.title}`, '',
    `**Run:** \`${c.run.id}\` (${when(c.run.started)}, ${c.run.status}, ${c.run.seconds ?? '?'}s) · **Environment:** ${c.environment} · **App:** ${c.appUrl}  `,
    `**Failed at:** ${c.failedStep || 'unknown'}  `, `**Reason:** ${c.reason || 'none recorded'}  `,
    `**This flow's last runs (old → new):** ${c.history || 'n/a'}${c.sameErrorElsewhere.length ? `  \n**Same error elsewhere:** ${c.sameErrorElsewhere.join('; ')}` : ''}`, '',
    `## Likely cause: **${main.category}** (${main.confidence} confidence)`, '', main.likely_cause, '');
  if (main.evidence.length) L.push('**Evidence**', '', ...main.evidence.map((e) => `- ${e}`), '');
  if (main.suggested_fix.length) L.push('**Suggested fix**', '', ...main.suggested_fix.map((e, i) => `${i + 1}. ${e}`), '');
  L.push(`<sub>Main verdict: ${main.source}</sub>`, '');

  const others = [builtin, ...modelVerdicts.map((m) => m.v).filter((v): v is Verdict => !!v)].filter((v) => v !== main);
  if (others.length) {
    L.push('## Other readings', '', '| Source | Cause | Confidence | Note |', '|---|---|---|---|');
    for (const o of others) L.push(`| ${o.source} | ${o.category} | ${o.confidence} | ${o.likely_cause.replace(/\|/g, '/').slice(0, 160)} |`);
    L.push('');
  }
  for (const m of modelVerdicts.filter((x) => !x.v)) L.push(`> ${describeAnswer(m.a)}${m.a.error ? '' : ' - answer could not be read as JSON'}`, '');
  if (main.category === 'flaky selector') L.push(`Locator suggestions: \`npm run agent:heal -- --run ${c.run.id}\``, '');

  L.push('## Evidence collected', '',
    `- Screenshots: ${c.screenshots.length ? c.screenshots.map((s) => `\`${s}\``).join(', ') : 'none kept'}`,
    `- Playwright error details / page snapshot: ${c.errorContextFile ? `\`${c.errorContextFile}\`` : 'not available any more (overwritten by a later run)'}`,
    `- Trace: ${((c.run.summary as { media?: { traces?: string[] } } | undefined)?.media?.traces || []).filter((t) => fs.existsSync(path.join(ROOT, t))).map((t) => `\`${t}\` (open: \`npx playwright show-trace ${t}\` - only valid until a later run overwrites it)`).join(', ') || 'not kept'}`,
    `- Backend state (MCP): ${c.mcpState ? 'collected - see agent-reports/mcp-state' : 'not collected for this run (run agent:verify with the flow)'}`,
    `- Full log: \`dashboard/runs/${c.run.id}.log\``, '');
  if (c.errorDetails) L.push('<details><summary>Playwright error details</summary>', '', '```', c.errorDetails, '```', '</details>', '');

  // ---------- draft bug for suspected app bugs ----------
  if (main.app_bug_suspected) {
    const b = main.bug || { title: '', product: '', steps: [], expected: '', actual: '', severity: severityOf(c) };
    const draft = {
      id: c.run.id, status: 'Needs review', title: b.title ? `${b.title} (${c.title})` : `${c.title}: ${c.reason.slice(0, 80)}`, product: productOf(c),
      steps: stepsOf(c), expected: b.expected || `"${c.failedStep}" completes and the flow goes on.`, actual: [b.actual, `Test reason: ${c.reason}`].filter(Boolean).join(' - '),
      severity: severityOf(c),
      screenshot: c.screenshots[0] || '', flow: `${c.title} (npm run ${c.run.script})`, environment: `${c.environment} - ${c.appUrl}`, source: main.source,
    };
    const md = [`# Draft bug (needs review): ${draft.title}`, '',
      `> Written by the triage agent (${draft.source}). Verify it by repeating the steps by hand before it goes into the bug sheet.`, '',
      `| | |`, `|---|---|`, `| **Product** | ${draft.product} |`, `| **Severity** | ${draft.severity} |`, `| **Environment** | ${draft.environment} |`, `| **Flow** | ${draft.flow} |`, `| **Run** | \`${draft.id}\` |`, `| **Screenshot** | ${draft.screenshot ? `\`${draft.screenshot}\`` : 'none'} |`, '',
      '## Steps to reproduce', '', ...draft.steps.map((s, i) => `${i + 1}. ${s}`), '', '## Expected', '', draft.expected, '', '## Actual', '', draft.actual, ''].join('\n');
    fs.writeFileSync(reportPath('bug-drafts', `${c.run.id}.md`), md);
    const csvFile = path.join(REPORTS_DIR, 'bug-drafts', 'bug-drafts.csv');
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' | ')}"`;
    const header = 'run_id,status,title,product,steps_to_reproduce,expected,actual,severity,screenshot,flow,environment,created,source';
    const rows = fs.existsSync(csvFile) ? fs.readFileSync(csvFile, 'utf8').split(/\r?\n/).filter((r) => r && !r.startsWith('run_id,') && !r.startsWith(`"${c.run.id}"`)) : [];
    rows.push([draft.id, draft.status, draft.title, draft.product, draft.steps.map((s, i) => `${i + 1}. ${s}`).join(' '), draft.expected, draft.actual, draft.severity, draft.screenshot, draft.flow, draft.environment, new Date().toISOString(), draft.source].map(cell).join(','));
    fs.writeFileSync(csvFile, [header, ...rows].join('\n') + '\n');
    L.push('## Draft bug', '', `Suspected app bug - a draft is in \`agent-reports/bug-drafts/${c.run.id}.md\` and \`bug-drafts.csv\` (status "Needs review"). A person must repeat the steps and confirm it before it goes into the bug sheet.`, '');
  }
  L.push('---', `<sub>Generated ${new Date().toLocaleString('en-GB')} by \`npm run agent:triage\`. AI output - verify before acting on it.</sub>`);
  const out = L.join('\n');
  fs.writeFileSync(reportPath('triage', `${c.run.id}.md`), out);
  return out;
}

const a = args();
const ids = failedRuns({ run: typeof a.run === 'string' ? a.run : undefined, all: !!a.all, since: parseSince(a.since) });
if (!ids.length) { console.log('No failed runs to triage.'); process.exit(0); }
for (const id of ids) {
  try { const out = await triage(id); console.log(out + `\n\nSaved: agent-reports/triage/${id}.md\n`); }
  catch (e) { console.error(`Triage of ${id} failed: ${(e as Error).message}`); }
}
