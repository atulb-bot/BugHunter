/**
 * QA REPORT - built only from saved data: bugs, their analysis, test cases, and the REAL runs of those cases
 * (dashboard/runs/<id>.json). A case that never ran is "not run" - nothing is invented.
 *   json  -> the report data          csv  -> one row per test case
 *   xlsx  -> Summary / Bugs / Test cases / Executions / Coverage sheets (exceljs)
 *   html  -> a printable page (the browser's "Save as PDF" makes the PDF)
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mts';
import { bugs as bugTable, cases as caseTable, type TestCase } from './store.mts';
import { loadKnowledge } from './knowledge.mts';

const RUNS = path.join(ROOT, 'dashboard', 'runs');
interface RunRec { id: string; script: string; status: string; started: number; ended?: number; seconds?: number; options?: { profile?: string; browsers?: string[] }; summary?: { failures?: { at?: string; reason?: string }[]; media?: { shots?: string[] } }; report?: string }
const runOf = (id: string): RunRec | null => { try { return JSON.parse(fs.readFileSync(path.join(RUNS, `${id.replace(/[^\w-]/g, '')}.json`), 'utf8')); } catch { return null; } };
/** A case's latest real result: passed / failed / stopped / running / not run */
export function lastResult(tc: TestCase): { status: string; run?: RunRec } {
  for (const r of [...tc.runs].reverse()) { const rec = runOf(r.id); if (rec) return { status: rec.status, run: rec }; }
  return { status: tc.runs.length ? 'no record' : 'not run' };
}

export function buildReport(filter: { bugIds?: string[] } = {}) {
  const bugs = bugTable.all().filter((b) => !filter.bugIds || filter.bugIds.includes(b.id));
  const ids = new Set(bugs.map((b) => b.id));
  const cases = caseTable.all().filter((c) => ids.has(c.bugId));
  const rows = cases.map((c) => ({ c, r: lastResult(c) }));
  const count = (s: string) => rows.filter((x) => x.r.status === s).length;
  const executed = rows.filter((x) => !['not run', 'no record'].includes(x.r.status)).length;
  const k = loadKnowledge();
  const modules = [...new Set([...bugs.map((b) => b.analysis?.module || b.module || 'Unassigned'), ...cases.map((c) => c.module || 'Unassigned')])].map((m) => {
    const mc = rows.filter((x) => (x.c.module || 'Unassigned') === m);
    return { module: m, bugs: bugs.filter((b) => (b.analysis?.module || b.module || 'Unassigned') === m).length, cases: mc.length, approved: mc.filter((x) => x.c.status === 'approved').length,
      automated: mc.filter((x) => x.c.mapping.kind !== 'none').length, passed: mc.filter((x) => x.r.status === 'passed').length, failed: mc.filter((x) => x.r.status === 'failed').length,
      flows: k?.modules.find((x) => x.name === m)?.flows.length || 0 };
  });
  return {
    generatedAt: new Date().toISOString(),
    summary: { bugs: bugs.length, analysed: bugs.filter((b) => b.analysis && b.analysis.model !== 'rules').length, testCases: cases.length, approved: cases.filter((c) => c.status === 'approved').length,
      rejected: cases.filter((c) => c.status === 'rejected').length, automated: cases.filter((c) => c.mapping.kind !== 'none').length, ready: cases.filter((c) => c.readiness === 'Ready').length,
      executed, passed: count('passed'), failed: count('failed'), stopped: count('stopped'), notRun: count('not run') + count('no record'),
      blocked: cases.filter((c) => c.readiness === 'Blocked').length, bugCoverage: bugs.length ? Math.round((bugs.filter((b) => cases.some((c) => c.bugId === b.id && c.status !== 'rejected')).length / bugs.length) * 100) : 0,
      automationCoverage: cases.length ? Math.round((cases.filter((c) => c.mapping.kind !== 'none').length / cases.length) * 100) : 0 },
    keyFindings: rows.filter((x) => x.r.status === 'failed').slice(0, 10).map((x) => `${x.c.id} "${x.c.title}" failed${x.r.run?.summary?.failures?.[0]?.reason ? `: ${x.r.run.summary.failures[0].reason.slice(0, 160)}` : ''}`),
    bugs: bugs.map((b) => ({ id: b.id, sourceId: b.sourceId, title: b.title, module: b.analysis?.module || b.module, risk: b.analysis?.risk || '', severity: b.severity, priority: b.priority, status: b.status,
      source: `${b.source.file}${b.source.sheet ? ` / ${b.source.sheet}` : ''}${b.source.row ? ` row ${b.source.row}` : ''}${b.source.page ? ` page ${b.source.page}` : ''}`,
      rootCause: b.analysis?.rootCause || '', confidence: b.analysis?.confidence || '', missing: (b.analysis?.missing || []).join('; '), duplicates: (b.duplicates || []).join(', '),
      cases: cases.filter((c) => c.bugId === b.id).map((c) => c.id) })),
    cases: rows.map(({ c, r }) => ({ id: c.id, bugId: c.bugId, title: c.title, type: c.type, priority: c.priority, module: c.module, status: c.status, readiness: c.readiness,
      automation: c.mapping.kind === 'flow' ? `flow ${c.mapping.script}` : c.mapping.kind === 'generated' ? `generated ${c.mapping.file}` : 'none',
      steps: c.steps.map((s, i) => `${i + 1}. ${s.action} => ${s.expected}`).join('\n'), expected: c.finalExpected, result: r.status,
      actual: r.run ? (r.run.summary?.failures?.[0]?.reason || (r.run.status === 'passed' ? 'as expected' : '')) : '', run: r.run?.id || '',
      environment: r.run?.options?.profile || c.environment, browser: (r.run?.options?.browsers || ['chromium']).join('+'), when: r.run ? new Date(r.run.started).toISOString() : '',
      seconds: r.run ? r.run.seconds || (r.run.ended ? Math.round((r.run.ended - r.run.started) / 1000) : 0) : 0, log: r.run ? `dashboard/runs/${r.run.id}.log` : '',
      screenshots: (r.run?.summary?.media?.shots || []).join(' '), report: r.run?.report || '' })),
    coverage: modules,
  };
}
export type Report = ReturnType<typeof buildReport>;

const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function reportCsv(r: Report): string {
  const cols = ['id', 'bugId', 'title', 'type', 'priority', 'module', 'status', 'readiness', 'automation', 'steps', 'expected', 'result', 'actual', 'run', 'environment', 'browser', 'when', 'seconds', 'log'] as const;
  return [cols.join(','), ...r.cases.map((c) => cols.map((k) => csvCell(c[k])).join(','))].join('\r\n');
}
export async function reportXlsx(r: Report): Promise<Buffer> {
  const Excel = (await import('exceljs')).default; // loaded only when an Excel report is downloaded
  const wb = new Excel.Workbook(); wb.creator = 'Flexi BugHunter'; wb.created = new Date();
  const sheet = (name: string, rows: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(name); const keys = rows.length ? Object.keys(rows[0]) : ['(empty)'];
    ws.columns = keys.map((k) => ({ header: k, key: k, width: Math.min(60, Math.max(12, k.length + 4)) }));
    rows.forEach((x) => ws.addRow(x)); ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.eachRow((row) => row.eachCell((c) => { c.alignment = { wrapText: true, vertical: 'top' }; }));
  };
  sheet('Summary', [...Object.entries(r.summary).map(([k, v]) => ({ item: k, value: v })), { item: 'generated', value: r.generatedAt }, ...r.keyFindings.map((f) => ({ item: 'finding', value: f }))]);
  sheet('Bugs', r.bugs.map((b) => ({ ...b, cases: b.cases.join(', ') })));
  sheet('Test cases', r.cases);
  sheet('Executions', r.cases.filter((c) => c.run).map((c) => ({ case: c.id, run: c.run, result: c.result, environment: c.environment, browser: c.browser, when: c.when, seconds: c.seconds, actual: c.actual, log: c.log, screenshots: c.screenshots })));
  sheet('Coverage', r.coverage);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
export function reportHtml(r: Report): string {
  const s = r.summary;
  const kpi = (l: string, v: unknown) => `<div class="k"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>QA report ${esc(r.generatedAt.slice(0, 10))}</title><style>
body{font:13px/1.45 system-ui,Segoe UI,Arial,sans-serif;color:#111;margin:28px}h1{margin:0 0 4px}h2{margin:26px 0 8px;border-bottom:2px solid #111;padding-bottom:4px}
.kp{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}.k{border:1px solid #ccc;border-radius:8px;padding:8px}.k b{display:block;font-size:20px}.k span{color:#555;font-size:11px}
table{border-collapse:collapse;width:100%;margin-top:6px}th,td{border:1px solid #ccc;padding:5px 6px;vertical-align:top;text-align:left;font-size:12px}th{background:#f2f2f2}
.passed{color:#15803d;font-weight:600}.failed{color:#b91c1c;font-weight:600}.stopped{color:#b45309}pre{white-space:pre-wrap;margin:0;font:inherit}@media print{body{margin:10mm}}</style></head><body>
<h1>QA report</h1><div>Generated ${esc(new Date(r.generatedAt).toLocaleString('en-GB'))} by Flexi BugHunter · results are from real runs only</div>
<h2>Executive summary</h2><div class="kp">${kpi('Bugs', s.bugs)}${kpi('Test cases', s.testCases)}${kpi('Approved', s.approved)}${kpi('Executed', s.executed)}${kpi('Passed', s.passed)}${kpi('Failed', s.failed)}${kpi('Blocked', s.blocked)}${kpi('Not run', s.notRun)}${kpi('Bug coverage', `${s.bugCoverage}%`)}${kpi('Automation coverage', `${s.automationCoverage}%`)}${kpi('Ready to run', s.ready)}${kpi('Analysed by AI', s.analysed)}</div>
${r.keyFindings.length ? `<h3>Key findings</h3><ul>${r.keyFindings.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : '<p>No failed runs among these test cases.</p>'}
<h2>Bugs and their test cases</h2><table><tr><th>Bug</th><th>Title</th><th>Module</th><th>Risk</th><th>Root-cause hypothesis</th><th>Missing info</th><th>Source</th><th>Cases</th></tr>
${r.bugs.map((b) => `<tr><td>${esc(b.sourceId || b.id)}</td><td>${esc(b.title)}</td><td>${esc(b.module)}</td><td>${esc(b.risk)}</td><td>${esc(b.rootCause)}${b.confidence ? ` <i>(${esc(b.confidence)} confidence)</i>` : ''}</td><td>${esc(b.missing)}</td><td>${esc(b.source)}</td><td>${esc(b.cases.join(', '))}</td></tr>`).join('')}</table>
<h2>Test cases and results</h2><table><tr><th>Case</th><th>Title / steps</th><th>Expected</th><th>Status</th><th>Automation</th><th>Result</th><th>Run</th></tr>
${r.cases.map((c) => `<tr><td>${esc(c.id)}<br><small>${esc(c.type)} · ${esc(c.priority)}</small></td><td><b>${esc(c.title)}</b><pre>${esc(c.steps)}</pre></td><td>${esc(c.expected)}</td><td>${esc(c.status)}<br><small>${esc(c.readiness)}</small></td><td>${esc(c.automation)}</td><td class="${esc(c.result)}">${esc(c.result)}${c.actual ? `<br><small>${esc(c.actual)}</small>` : ''}</td><td>${esc(c.run)}${c.when ? `<br><small>${esc(c.environment)} · ${esc(c.browser)} · ${esc(c.seconds)} s</small>` : ''}</td></tr>`).join('')}</table>
<h2>Coverage by module</h2><table><tr><th>Module</th><th>Bugs</th><th>Cases</th><th>Approved</th><th>Automated</th><th>Passed</th><th>Failed</th><th>Existing flows</th></tr>
${r.coverage.map((m) => `<tr><td>${esc(m.module)}</td><td>${m.bugs}</td><td>${m.cases}</td><td>${m.approved}</td><td>${m.automated}</td><td>${m.passed}</td><td>${m.failed}</td><td>${m.flows}</td></tr>`).join('')}</table>
</body></html>`;
}
