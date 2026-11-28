/**
 * RUN SUMMARY - plain-language report of a period of runs (from the dashboard's run history, read-only).
 *
 *   npm run agent:summary                       the last 24 hours (or the latest day with runs)
 *   npm run agent:summary -- --since 7d         a longer period          --env main | wl   one environment only
 *   npm run agent:summary -- --run <id>         centred on one run (used after each dashboard run)
 *   npm run agent:summary -- --no-ai            facts only, no model paragraph (free; the after-each-run summary uses this)
 *
 * Facts (pass/fail per feature, new failures vs each flow's previous run, fixed, flaky) are computed by code; a model
 * (AGENT_LLM: Claude and/or Ollama) only writes the short "In short" paragraph on top of them.
 * Output: agent-reports/summary/<time>.md and agent-reports/summary/latest.md
 */
import fs from 'node:fs';
import { args, reportPath, stamp } from './lib/env.mts';
import { loadIndex, envOf, featureOf, titleOf, isFail, when, ago, parseSince, ENV_LABEL, type RunIndexEntry } from './lib/runs.mts';
import { ask, describeAnswer } from './lib/llm.mts';

const a = args();
const all = loadIndex(); // newest first
if (!all.length) { console.log('No runs in the dashboard history yet (dashboard/runs/index.json).'); process.exit(0); }

// ---------- the period ----------
const anchor = a.run ? all.find((r) => r.id === a.run) : all[0];
if (a.run && !anchor) { console.error(`Run "${a.run}" is not in the history.`); process.exit(1); }
const sinceMs = parseSince(a.since) || 24 * 3600e3;
let windowRuns = all.filter((r) => r.started >= (anchor!.started - sinceMs) && r.started <= anchor!.started + 1000);
if (a.run) windowRuns = windowRuns.filter((r) => r.started <= anchor!.started + 1000);
const envFilter = a.env === 'wl' ? 'whitelabel' : a.env === 'main' ? 'main' : 'all';
const envKey = (r: RunIndexEntry) => (envOf(r) === 'whitelabel' ? 'whitelabel' : 'main');
if (envFilter !== 'all') windowRuns = windowRuns.filter((r) => envKey(r) === envFilter);

// ---------- facts ----------
interface FlowFact {
  script: string; title: string; feature: string; env: string; status: string; run: RunIndexEntry;
  previous?: RunIndexEntry; change: 'new failure' | 'still failing' | 'fixed' | 'passing' | 'first run failed' | 'first run passed';
  flaky: boolean; history: string;
}
const facts: FlowFact[] = [];
const seen = new Set<string>();
for (const r of windowRuns) { // newest first -> the first one per flow+env is its latest run in the period
  const key = `${envKey(r)}|${r.script}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const sameFlow = all.filter((x) => x.script === r.script && envKey(x) === envKey(r) && x.status !== 'running');
  const previous = sameFlow.find((x) => x.started < r.started);
  const failed = isFail(r.status);
  const change: FlowFact['change'] = !previous ? (failed ? 'first run failed' : 'first run passed')
    : failed ? (isFail(previous.status) ? 'still failing' : 'new failure') : (isFail(previous.status) ? 'fixed' : 'passing');
  const last = sameFlow.filter((x) => x.started <= r.started).slice(0, 10).reverse();
  let flips = 0; for (let i = 1; i < last.length; i++) if (isFail(last[i].status) !== isFail(last[i - 1].status)) flips++;
  facts.push({ script: r.script, title: titleOf(r.script), feature: featureOf(r.script), env: envKey(r), status: r.status, run: r, previous, change,
    flaky: last.length >= 4 && flips >= 3, history: last.map((x) => (isFail(x.status) ? '✗' : '✓')).join('') });
}

// ---------- report ----------
const envs = ['main', 'whitelabel'].filter((e) => facts.some((f) => f.env === e));
const count = (list: FlowFact[]) => ({ total: list.length, passed: list.filter((f) => !isFail(f.status)).length, failed: list.filter((f) => isFail(f.status)).length });
const c = count(facts);
const newFails = facts.filter((f) => f.change === 'new failure' || f.change === 'first run failed');
const fixed = facts.filter((f) => f.change === 'fixed');
const flaky = facts.filter((f) => f.flaky);
const period = `${when(windowRuns[windowRuns.length - 1]?.started ?? anchor!.started)} – ${when(anchor!.started)}`;
const reasonOf = (r: RunIndexEntry) => [r.at ? `at "${r.at.replace(/\s+/g, ' ').slice(0, 90)}"` : '', r.reason ? r.reason.replace(/\s+/g, ' ').slice(0, 160) : r.status === 'stopped' ? 'stopped before it finished' : ''].filter(Boolean).join(' - ');

const lines: string[] = [];
lines.push(`# Run summary`, '', `**Period:** ${period}${a.run ? ` (up to run ${anchor!.id})` : ''}  `,
  `**Flows run:** ${c.total} - ${c.passed} passed, ${c.failed} failed${newFails.length ? ` (${newFails.length} new)` : ''}${fixed.length ? `, ${fixed.length} fixed` : ''}${flaky.length ? `, ${flaky.length} flaky` : ''}`, '');

const facts4ai = {
  period, flows: c, environments: envs.map((e) => ({ environment: ENV_LABEL[e === 'main' ? 'user' : e], ...count(facts.filter((f) => f.env === e)) })),
  newFailures: newFails.map((f) => ({ flow: f.title, environment: ENV_LABEL[f.env === 'main' ? 'user' : f.env], why: reasonOf(f.run) })),
  stillFailing: facts.filter((f) => f.change === 'still failing').map((f) => ({ flow: f.title, why: reasonOf(f.run) })),
  fixed: fixed.map((f) => f.title), flaky: flaky.map((f) => `${f.title} (${f.history})`),
};

// "In short" paragraph by the model(s) - from the facts only
if (!a['no-ai']) {
  const answers = await ask(
    `Facts about the latest automated test runs of the FlexiFunnels app (JSON):\n${JSON.stringify(facts4ai, null, 2)}\n\n` +
    'Write 3-5 plain sentences for a QA lead: overall health, what is newly broken and the likely area, what got fixed, and what to look at first. ' +
    'Use only these facts - do not invent flows, numbers or causes. No headings, no bullet points.',
    { system: 'You write short, factual QA status notes.', effort: 'low', maxTokens: 2000, timeoutMs: 120000 });
  const good = answers.filter((x) => x.text && !x.error);
  if (good.length) {
    lines.push('## In short', '');
    for (const ans of good) lines.push(...(good.length > 1 ? [`*${describeAnswer(ans)}:*`, ''] : []), ans.text, '');
    if (good.length === 1) lines.push(`<sub>Written by ${describeAnswer(good[0])} from the facts below.</sub>`, '');
  }
  for (const bad of answers.filter((x) => x.error)) lines.push(`> Model not used: ${describeAnswer(bad)}`, '');
}

if (newFails.length) {
  lines.push('## New failures (passed last time, or first run)', '');
  for (const f of newFails) lines.push(`- **${f.title}** - ${ENV_LABEL[f.env === 'main' ? 'user' : f.env]}, ${when(f.run.started)}${f.previous ? ` (passed ${ago(f.previous.started)})` : ' (first run)'}  \n  ${reasonOf(f.run) || 'no reason recorded'}  \n  Run: \`${f.run.id}\` - triage: \`npm run agent:triage -- --run ${f.run.id}\``);
  lines.push('');
}
for (const e of envs) {
  const list = facts.filter((f) => f.env === e);
  const k = count(list);
  lines.push(`## ${ENV_LABEL[e === 'main' ? 'user' : e]} - ${k.passed}/${k.total} passed`, '', '| Feature | Flow | Result | Compared with last run | Last runs (old → new) |', '|---|---|---|---|---|');
  const features = [...new Set(list.map((f) => f.feature))].sort();
  for (const feat of features) for (const f of list.filter((x) => x.feature === feat)) {
    lines.push(`| ${feat} | ${f.title} | ${isFail(f.status) ? `❌ ${f.status}` : '✅ passed'} | ${f.change}${f.flaky ? ' · **flaky**' : ''} | ${f.history} |`);
  }
  lines.push('');
  const perFeature = features.map((feat) => { const kk = count(list.filter((f) => f.feature === feat)); return `${feat} ${kk.passed}/${kk.total}`; });
  lines.push(`Per feature: ${perFeature.join(' · ')}`, '');
}
if (fixed.length) lines.push('## Fixed since the previous run', '', ...fixed.map((f) => `- ${f.title} (${ENV_LABEL[f.env === 'main' ? 'user' : f.env]})`), '');
if (flaky.length) lines.push('## Flaky (keeps flipping between pass and fail)', '', ...flaky.map((f) => `- ${f.title}: ${f.history}`), '');
lines.push('---', `<sub>Generated ${new Date().toLocaleString('en-GB')} by \`npm run agent:summary\` from dashboard/runs/index.json. Facts are computed from the run history; review before sharing.</sub>`);

const md = lines.join('\n');
const file = reportPath('summary', `${stamp()}.md`);
fs.writeFileSync(file, md);
fs.writeFileSync(reportPath('summary', 'latest.md'), md);
if (!a.quiet) console.log(md + `\n\nSaved: ${file}`);
