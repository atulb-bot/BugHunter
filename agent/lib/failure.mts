/**
 * Everything known about one failed run, gathered once for triage and locator suggestions:
 * run details + steps, the failed step and reason, key log lines, Playwright's error details + page snapshot
 * (test-results/.../error-context.md, only when it belongs to THIS run), screenshots, the flow's history,
 * the same error in other flows, and MCP state if agent:verify saved any for this run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, TEST_RESULTS, REPORTS_DIR } from './env.mts';
import { loadIndex, loadRun, loadLog, featureOf, titleOf, envOf, isFail, ENV_LABEL, type RunRecord, type Step } from './runs.mts';

export interface FailureContext {
  run: RunRecord;
  title: string; feature: string; environment: string; appUrl: string;
  failedStep: string; reason: string; steps: Step[];
  logLines: string[]; errorDetails: string; pageSnapshot: string; errorContextFile: string;
  screenshots: string[]; lastScreenUrl: string;
  history: string; previousStatus: string; sameErrorElsewhere: string[];
  mcpState: string;
}

const KEY_LINE = /error|fail|timeout|exceeded|not found|❌|⚠️|warn|manual step|could not|did not|expected|received|locator|stopped|reason|http \d{3}/i;
const NOISE = /^\s*(at |─|attachment #|Usage:|npx playwright show-trace|\(node:\d+\)|DeprecationWarning|\(Use `node)/;

/** Playwright's error-context.md for this run: written by the failing test, and only if it is newer than the run's start. */
function errorContextFor(rec: RunRecord): string {
  // 1. the copy the dashboard keeps with the run (dashboard/runs/<id>-media/*-error-context.md)
  const kept = (rec.summary as { media?: { contexts?: string[] } } | undefined)?.media?.contexts || [];
  for (const k of kept) { const p = path.join(ROOT, 'dashboard', k); if (fs.existsSync(p)) return p; }
  // 2. test-results/, only if it was written during this run (a later run overwrites it)
  const from = rec.started - 60e3, to = (rec.ended || Date.now()) + 10 * 60e3;
  const candidates: string[] = [];
  for (const shot of rec.summary?.screenshots || []) candidates.push(path.join(ROOT, path.dirname(shot.replace(/\\/g, '/')), 'error-context.md'));
  const fromLog = loadLog(rec.id).match(/test-results[\\/][^\s'"<>]+?error-context\.md/g) || [];
  for (const m of fromLog) candidates.push(path.join(ROOT, m.replace(/\\/g, '/')));
  for (const c of [...new Set(candidates)]) {
    try { const st = fs.statSync(c); if (st.mtimeMs >= from && st.mtimeMs <= to) return c; } catch { /* not there any more */ }
  }
  return '';
}

export function gatherFailure(id: string): FailureContext | null {
  const rec = loadRun(id);
  if (!rec) return null;
  const log = loadLog(rec.id);
  const failures = rec.summary?.failures || [];
  const f = failures[0] || {};
  const reasonFromLog = (log.match(/Reason:\s*(.+)/) || [])[1] || '';
  const stepFromLog = (log.match(/Failed at:\s*(.+)/) || [])[1] || '';
  const lines = log.split(/\r?\n/).filter((l) => l.trim() && !NOISE.test(l));
  const keyLines = lines.filter((l) => KEY_LINE.test(l)).slice(-40);
  const tail = lines.slice(-25);
  const logLines = [...new Set([...keyLines, ...tail])].slice(-55).map((l) => l.slice(0, 300));

  const ecFile = errorContextFor(rec);
  let errorDetails = '', pageSnapshot = '';
  if (ecFile) {
    const ec = fs.readFileSync(ecFile, 'utf8');
    errorDetails = ((ec.match(/# Error details\s*([\s\S]*?)(?=\n# |$)/) || [])[1] || '').replace(/```/g, '').trim().slice(0, 2500);
    pageSnapshot = ((ec.match(/# Page snapshot\s*([\s\S]*?)(?=\n# |$)/) || [])[1] || '').replace(/```(yaml)?/g, '').trim();
  }
  const media = (rec.summary as { media?: { shots?: string[] } } | undefined)?.media?.shots || [];
  const screenshots = [...media.map((m) => `dashboard/${m}`),...(rec.summary?.screenshots || []).map((s) => s.replace(/\\/g, '/'))]
    .filter((p, i, a) => a.indexOf(p) === i && fs.existsSync(path.join(ROOT, p)));
  const lastScreen = (rec.screens || []).slice(-1)[0];

  const all = loadIndex();
  const env = envOf(rec) === 'whitelabel' ? 'whitelabel' : 'main';
  const same = all.filter((x) => x.script === rec.script && (envOf(x) === 'whitelabel' ? 'whitelabel' : 'main') === env && x.started <= rec.started).slice(0, 10).reverse();
  const prev = all.filter((x) => x.script === rec.script && x.started < rec.started && (envOf(x) === 'whitelabel' ? 'whitelabel' : 'main') === env)[0];
  const reasonKey = (r: string) => r.replace(/\d+(ms|s)?/g, '#').replace(/"[^"]*"/g, '"…"').slice(0, 80);
  const reason = f.reason || rec.reason || reasonFromLog || (rec.status === 'stopped' ? 'Stopped before it finished' : '');
  const sameErrorElsewhere = reason ? all.filter((x) => x.id !== rec.id && x.reason && reasonKey(x.reason) === reasonKey(reason)).map((x) => `${titleOf(x.script)} (${x.id})`).slice(0, 6) : [];

  const mcpFile = path.join(REPORTS_DIR, 'mcp-state', `${rec.id}.json`);
  const mcpState = fs.existsSync(mcpFile) ? fs.readFileSync(mcpFile, 'utf8').slice(0, 3000) : '';
  const appUrl = (log.match(/White label app:\s*(\S+)/) || [])[1] || (lastScreen?.url ? new URL(lastScreen.url).origin : 'https://app.flexifunnels.com');

  return {
    run: rec, title: titleOf(rec.script), feature: featureOf(rec.script), environment: ENV_LABEL[envOf(rec)] || envOf(rec), appUrl,
    failedStep: (f.at || stepFromLog || rec.at || '').replace(/^\[STEP \d+\/\d+\]\s*/, ''), reason, steps: rec.summary?.steps || [],
    logLines, errorDetails, pageSnapshot, errorContextFile: ecFile ? path.relative(ROOT, ecFile) : '',
    screenshots, lastScreenUrl: lastScreen?.url || '',
    history: same.map((x) => (isFail(x.status) ? '✗' : '✓')).join(''), previousStatus: prev ? prev.status : 'none',
    sameErrorElsewhere, mcpState,
  };
}

/** The failed runs to look at: one id, or every failed run in a period. Newest first. */
export function failedRuns(opts: { run?: string; since?: number; all?: boolean }): string[] {
  const idx = loadIndex();
  if (opts.run) return [opts.run];
  const failed = idx.filter((r) => r.status === 'failed');
  if (opts.all) return failed.filter((r) => !opts.since || r.started >= Date.now() - opts.since).map((r) => r.id);
  return failed.slice(0, 1).map((r) => r.id);
}

/** Compact text of the context for a model prompt (kept small enough for a local model). */
export function contextText(c: FailureContext, maxSnapshot = 3500): string {
  const steps = c.steps.filter((s) => !c.steps.some((t) => t !== s && t.n === s.n && t.flow === s.flow && t.state === 'done' && s.state !== 'done'))
    .map((s) => `${s.n}. ${s.title} [${s.state}]`).slice(0, 30).join('\n');
  return [
    `FLOW: ${c.title} (npm run ${c.run.script}) - feature: ${c.feature} - environment: ${c.environment} - app: ${c.appUrl}`,
    `RESULT: ${c.run.status} after ${c.run.seconds || '?'}s - failed at: ${c.failedStep || 'unknown'}`,
    `REASON: ${c.reason || 'none recorded'}`,
    `HISTORY of this flow (old -> new): ${c.history || 'n/a'} - previous run: ${c.previousStatus}`,
    c.sameErrorElsewhere.length ? `SAME ERROR IN OTHER RUNS: ${c.sameErrorElsewhere.join('; ')}` : 'SAME ERROR IN OTHER RUNS: none',
    `STEPS:\n${steps || 'n/a'}`,
    c.errorDetails ? `PLAYWRIGHT ERROR DETAILS:\n${c.errorDetails}` : '',
    `KEY LOG LINES:\n${c.logLines.join('\n')}`,
    c.pageSnapshot ? `PAGE SNAPSHOT AT THE FAILURE (accessibility tree, trimmed):\n${c.pageSnapshot.slice(0, maxSnapshot)}` : '',
    c.lastScreenUrl ? `LAST PAGE URL: ${c.lastScreenUrl}` : '',
    c.mcpState ? `BACKEND STATE FROM MCP (agent:verify):\n${c.mcpState}` : 'BACKEND STATE FROM MCP: not collected for this run',
  ].filter(Boolean).join('\n\n');
}
