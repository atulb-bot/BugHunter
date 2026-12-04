/**
 * MORNING DIGEST - every failed run of a period in ONE message, grouped by cause and sorted into
 * App bug / Test needs a fix / Account setup / Browser or network / Unclear / Stopped.
 *
 *   npm run agent:digest                         last 24 h (built-in rules + an AI headline when a model is set)
 *   npm run agent:digest -- --since 12h --no-ai  rules only
 *   npm run agent:digest -- --triage             first runs agent:triage on each group's newest run (max 5) - its
 *                                                verdict (agent-reports/triage/<id>.json) then beats the built-in rules
 *
 * Output: agent-reports/digest/latest.json + latest.md + digest-<date>.md. The dashboard builds it at the digest time
 * (Results -> Morning digest), emails it when run emails are set up, and BugHunter answers "what failed overnight?" from it.
 * Read-only: nothing is filed or changed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { args, reportPath, REPORTS_DIR, ROOT } from './lib/env.mts';
import { loadIndex, loadLog, titleOf, when, parseSince, envOf, type RunIndexEntry } from './lib/runs.mts';
import { classifyText, causeKey, CATEGORY_LABEL, type Category } from './lib/verdict.mts';
import { ask } from './lib/llm.mts';

export type Kind = Category | 'stopped';
export interface DigestRun { id: string; script: string; title: string; started: number; status: string; profile: string }
export interface DigestGroup {
  key: string; category: Kind; label: string; reason: string; failedStep: string; count: number; runs: DigestRun[]; flows: string[];
  newCause: boolean; likely_cause: string; fix: string; triaged: boolean; lastId: string; bug?: { title?: string; expected?: string; actual?: string; severity?: string } | null;
}
export interface Digest {
  at: number; from: number; to: number; sinceMs: number; total: number; passed: number; failed: number; stopped: number;
  groups: DigestGroup[]; headline: string; headlineSource: string; passedFlows: string[]; speak: string; md: string;
}

const ORDER: Kind[] = ['app bug', 'flaky selector', 'test data', 'environment', 'unclear', 'stopped'];
const KEY_LINE = /error|fail|timeout|exceeded|not found|❌|could not|did not|expected|locator|reason/i;
const triageFile = (id: string) => path.join(REPORTS_DIR, 'triage', `${id.replace(/[^\w-]/g, '')}.json`);
function readTriage(id: string): { category?: Category; likely_cause?: string; suggested_fix?: string[]; bug?: DigestGroup['bug'] } | null {
  try { return JSON.parse(fs.readFileSync(triageFile(id), 'utf8')); } catch { return null; }
}

export async function buildDigest(o: { sinceMs?: number; ai?: boolean; now?: number } = {}): Promise<Digest> {
  const to = o.now || Date.now(), sinceMs = o.sinceMs || 24 * 3600e3, from = to - sinceMs;
  const all = loadIndex();
  const inWin = all.filter((r) => r.started >= from && r.started <= to && r.status !== 'running');
  const before = all.filter((r) => r.started < from && r.status !== 'passed');
  const oldKeys = new Set(before.map((r) => causeKey(r.reason || '')));
  const bad = inWin.filter((r) => r.status !== 'passed');
  const map = new Map<string, DigestGroup>();
  for (const r of bad) {
    const reason = r.reason || (r.problem ? `Setup problem: ${r.problem}` : r.status === 'stopped' ? 'Stopped before it finished' : 'No reason recorded');
    const key = `${r.status === 'stopped' ? 'stopped|' : ''}${causeKey(reason)}`;
    const run: DigestRun = { id: r.id, script: r.script, title: titleOf(r.script), started: r.started, status: r.status, profile: envOf(r) };
    const g = map.get(key) || { key, category: 'unclear' as Kind, label: '', reason, failedStep: r.at || '', count: 0, runs: [], flows: [], newCause: !oldKeys.has(causeKey(reason)), likely_cause: '', fix: '', triaged: false, lastId: r.id };
    g.count++; g.runs.push(run); if (!g.flows.includes(run.title)) g.flows.push(run.title);
    if (r.started >= (g.runs.find((x) => x.id === g.lastId)?.started || 0)) { g.lastId = r.id; g.reason = reason; g.failedStep = r.at || g.failedStep; }
    map.set(key, g);
  }
  for (const g of map.values()) {
    const last = bad.find((r) => r.id === g.lastId) as RunIndexEntry;
    const t = readTriage(g.lastId);
    if (t && t.category && last.status !== 'stopped') {
      g.category = t.category; g.likely_cause = t.likely_cause || ''; g.fix = (t.suggested_fix || [])[0] || ''; g.triaged = true; g.bug = t.bug || null;
    } else {
      const keyLines = loadLog(g.lastId).split(/\r?\n/).filter((l) => KEY_LINE.test(l)).slice(-30).join('\n');
      const first = classifyText([g.reason, g.failedStep].join('\n'), last.status);
      const k = first.category !== 'unclear' ? first : classifyText([g.reason, g.failedStep, keyLines].join('\n'), last.status);
      g.category = k.category; g.likely_cause = k.why; g.fix = k.fix;
    }
    g.label = CATEGORY_LABEL[g.category];
  }
  const groups = [...map.values()].sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category) || b.count - a.count);
  const passedFlows = [...new Set(inWin.filter((r) => r.status === 'passed').map((r) => titleOf(r.script)))];
  const d: Digest = {
    at: Date.now(), from, to, sinceMs, total: inWin.length, passed: inWin.filter((r) => r.status === 'passed').length,
    failed: inWin.filter((r) => r.status === 'failed').length, stopped: inWin.filter((r) => r.status === 'stopped').length,
    groups, headline: '', headlineSource: 'rules', passedFlows, speak: '', md: '',
  };
  d.headline = ruleHeadline(d);
  if (o.ai !== false && groups.some((g) => g.category !== 'stopped')) {
    try {
      const facts = groups.filter((g) => g.category !== 'stopped').slice(0, 8).map((g) => `- ${g.label} x${g.count} (${g.flows.slice(0, 3).join(', ')}): ${g.reason.slice(0, 200)}${g.failedStep ? ` [at ${g.failedStep.slice(0, 80)}]` : ''}`).join('\n');
      const ans = await ask(`Failed test runs of the last ${Math.round(sinceMs / 3600e3)} h, already grouped by cause:\n${facts}\n\nWrite 2 short sentences for the QA tester: what to do FIRST and why (most money-critical / most runs first). Plain words, no markdown, no lists.`,
        { system: 'You summarise automated test failures of the FlexiFunnels app for a busy QA tester. Only use the facts given.', effort: 'low', maxTokens: 400, timeoutMs: 60000 });
      const a = ans.find((x) => !x.error && x.text.trim());
      if (a) { d.headline = a.text.trim().replace(/\s+/g, ' ').slice(0, 400); d.headlineSource = `${a.provider} (${a.model})`; }
    } catch { /* the rule headline stays */ }
  }
  d.speak = speakText(d); d.md = markdown(d);
  return d;
}

function ruleHeadline(d: Digest): string {
  if (!d.total) return 'No runs in this period.';
  if (!d.groups.length) return `All ${d.total} runs passed.`;
  const real = d.groups.filter((g) => g.category !== 'stopped');
  if (!real.length) return `No real failures - ${d.stopped} run${d.stopped === 1 ? ' was' : 's were'} stopped by hand.`;
  const g = real[0];
  const what = g.category === 'app bug' ? 'looks like an app bug - repeat it by hand and report it'
    : g.category === 'flaky selector' ? 'needs a test fix (a changed label or slow page)'
    : g.category === 'test data' ? 'is an account setup problem - fix the names in Settings, no code change'
    : g.category === 'environment' ? 'was the browser or network - just run it again' : 'needs a look at its screenshot and log';
  return `Start with "${g.reason.slice(0, 120)}" (${g.count} run${g.count === 1 ? '' : 's'}: ${g.flows.slice(0, 2).join(', ')}) - it ${what}.`;
}
function speakText(d: Digest): string {
  const hrs = Math.round(d.sinceMs / 3600e3);
  if (!d.total) return `No runs in the last ${hrs} hours.`;
  if (!d.groups.length) return `All ${d.total} runs in the last ${hrs} hours passed.`;
  const counts = ORDER.map((k) => [k, d.groups.filter((g) => g.category === k).reduce((n, g) => n + g.count, 0)] as const).filter(([, n]) => n);
  return `In the last ${hrs} hours: ${d.total} runs, ${d.passed} passed, ${d.failed} failed${d.stopped ? `, ${d.stopped} stopped` : ''}. `
    + `${counts.map(([k, n]) => `${n} ${CATEGORY_LABEL[k].toLowerCase()}`).join(', ')}. ${d.headline}`;
}
function markdown(d: Digest): string {
  const L = [`# Morning digest - ${when(d.to)}`, '', `**${d.total} runs** in the last ${Math.round(d.sinceMs / 3600e3)} h: ${d.passed} passed, ${d.failed} failed, ${d.stopped} stopped.`, '', `**First:** ${d.headline}`, ''];
  for (const k of ORDER) {
    const gs = d.groups.filter((g) => g.category === k); if (!gs.length) continue;
    L.push(`## ${CATEGORY_LABEL[k]} (${gs.reduce((n, g) => n + g.count, 0)})`, '');
    for (const g of gs) {
      L.push(`- **${g.count}×** ${g.reason}${g.newCause ? ' _(new)_' : ''}`, `  - flows: ${g.flows.join(', ')}${g.failedStep ? ` · at: ${g.failedStep}` : ''}`,
        `  - ${g.triaged ? 'triage' : 'rules'}: ${g.likely_cause}${g.fix ? ` → ${g.fix}` : ''}`, `  - latest run: \`${g.lastId}\``);
    }
    L.push('');
  }
  if (d.passedFlows.length) L.push(`## Passed`, '', d.passedFlows.join(' · '), '');
  L.push('---', `<sub>agent:digest · headline: ${d.headlineSource} · read-only, verify before acting.</sub>`);
  return L.join('\n');
}

/** Email body (simple inline-styled HTML). */
export function digestHtml(d: Digest, link = ''): string {
  const e = (x: unknown) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const col: Record<string, string> = { 'app bug': '#d64545', 'flaky selector': '#c98a00', 'test data': '#2c6fd6', environment: '#6b7280', unclear: '#6b7280', stopped: '#9ca3af' };
  const rows = d.groups.map((g) => `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee"><span style="background:${col[g.category]};color:#fff;border-radius:10px;padding:2px 8px;font-size:12px">${e(g.label)}</span></td>
    <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center"><b>${g.count}</b></td>
    <td style="padding:6px 8px;border-bottom:1px solid #eee">${e(g.reason)}${g.newCause ? ' <i style="color:#d64545">(new)</i>' : ''}<br><small style="color:#666">${e(g.flows.join(', '))}${g.failedStep ? ` · at ${e(g.failedStep)}` : ''}</small><br><small>${e(g.fix || g.likely_cause)}</small></td></tr>`).join('');
  return `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:760px">
    <h2 style="margin:0 0 6px">BugHunter morning digest</h2>
    <p style="margin:0 0 10px;color:#444">${d.total} runs in the last ${Math.round(d.sinceMs / 3600e3)} h: <b style="color:#1a8f5a">${d.passed} passed</b>, <b style="color:#d64545">${d.failed} failed</b>, ${d.stopped} stopped.</p>
    <p style="background:#f4f7fb;border-left:4px solid #2c6fd6;padding:8px 12px;margin:0 0 12px"><b>First:</b> ${e(d.headline)}</p>
    ${d.groups.length ? `<table style="border-collapse:collapse;width:100%;font-size:14px"><tr><th align="left">Kind</th><th>Runs</th><th align="left">Cause</th></tr>${rows}</table>` : ''}
    ${d.passedFlows.length ? `<p style="color:#1a8f5a;font-size:13px">Passed: ${e(d.passedFlows.join(' · '))}</p>` : ''}
    ${link ? `<p><a href="${e(link)}">Open the dashboard</a></p>` : ''}</div>`;
}

export function saveDigest(d: Digest): void {
  fs.writeFileSync(reportPath('digest', 'latest.json'), JSON.stringify(d, null, 2));
  fs.writeFileSync(reportPath('digest', 'latest.md'), d.md);
  fs.writeFileSync(reportPath('digest', `digest-${new Date(d.to).toISOString().slice(0, 10)}.md`), d.md);
}
export function loadLatestDigest(): Digest | null {
  try { return JSON.parse(fs.readFileSync(path.join(REPORTS_DIR, 'digest', 'latest.json'), 'utf8')); } catch { return null; }
}

/** Newest run of each real group that has no triage verdict yet (the expensive model look goes only where it helps). */
export function triageCandidates(d: Digest, max = 5): string[] {
  return d.groups.filter((g) => g.category !== 'stopped' && !g.triaged && g.category !== 'environment').slice(0, max).map((g) => g.lastId);
}
/** Runs agent:triage for these runs one after another (each at most 4 min). */
export async function runTriage(ids: string[], log: (s: string) => void = () => {}): Promise<void> {
  for (const id of ids) {
    log(`triage ${id}…`);
    await new Promise<void>((resolve) => {
      const p = spawn(process.execPath, [path.join(ROOT, 'agent', 'triage.mts'), '--run', id], { cwd: ROOT, stdio: 'ignore', windowsHide: true });
      const t = setTimeout(() => { try { p.kill(); } catch { /* gone */ } resolve(); }, 4 * 60e3);
      p.on('exit', () => { clearTimeout(t); resolve(); }); p.on('error', () => { clearTimeout(t); resolve(); });
    });
  }
}

// ---------- command line ----------
if ((import.meta as { main?: boolean }).main || /[\/]digest.mts$/.test(process.argv[1] || '')) {
  const a = args();
  const sinceMs = parseSince(a.since) || 24 * 3600e3;
  if (a.triage) { const first = await buildDigest({ sinceMs, ai: false }); await runTriage(triageCandidates(first), (s) => console.log(s)); }
  const d = await buildDigest({ sinceMs, ai: !a['no-ai'] });
  saveDigest(d);
  console.log(d.md + '\n\nSaved: agent-reports/digest/latest.md');
}
