// Builds the FlexiTickets test-case sheet + report from the last suite runs.
//   npm run tickets:sheet        -> agent-reports/qa-suites/flexitickets/FlexiTickets-QA.xlsx + REPORT.md
// Input: agent-reports/qa-suites/flexitickets/<module>.json (written by utils/qa-cases.ts) and, when present,
// bugs.json (verified app bugs: [{id, module, feature, title, steps, expected, actual, severity, priority, repro, ref, screenshot}]).
import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';

const DIR = path.join(process.cwd(), 'agent-reports', 'qa-suites', 'flexitickets');
const SPEC = { Navigation: 'navigation.spec.ts', Tickets: 'tickets.spec.ts', 'Ticket list': 'list.spec.ts', Admin: 'admin.spec.ts', Reports: 'reports.spec.ts' };
const PRE = {
  Navigation: 'Test account signed in; FlexiTickets enabled on the Apps page.',
  Tickets: 'Test account signed in; FlexiTickets open; requester addresses on @example.com.',
  'Ticket list': 'Test account signed in; FlexiTickets has existing tickets.',
  Admin: 'Test account signed in as Account Admin; FlexiTickets open.',
  Reports: 'Test account signed in; FlexiTickets has tickets and notifications.',
};
const ORDER = ['Navigation', 'Tickets', 'Ticket list', 'Admin', 'Reports'];

const mods = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.json') && f !== 'bugs.json').map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))) : [];
if (!mods.length) { console.log('No results yet: run npm run tickets:all first.'); process.exit(1); }
mods.sort((a, b) => ORDER.indexOf(a.module) - ORDER.indexOf(b.module));
const bugs = fs.existsSync(path.join(DIR, 'bugs.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'bugs.json'), 'utf8')) : [];
const bugFor = (id) => bugs.filter((b) => (b.ref || '').split(/[,\s]+/).includes(id));

const rows = mods.flatMap((m) => m.results.map((r) => ({ ...r, module: m.module, ranAt: m.ranAt })));
const count = (f) => rows.filter(f).length;
const total = rows.length;
const automated = count((r) => r.status !== 'Manual' && !/^Blocked$/.test(r.status) ? true : false);
const manual = count((r) => r.status === 'Manual' || r.status === 'Blocked');
const pass = count((r) => r.status === 'Pass'), fail = count((r) => r.status === 'Fail'), blocked = count((r) => r.status === 'Blocked'), skipped = count((r) => r.status === 'Skipped'), man = count((r) => r.status === 'Manual');
const coverage = total ? Math.round((automated / total) * 100) : 0;
const dur = rows.reduce((s, r) => s + (r.ms || 0), 0);

const wb = new ExcelJS.Workbook();
const head = (ws, cols) => {
  ws.columns = cols;
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F7A4D' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
};
const colour = { Pass: 'FFD8F5E3', Fail: 'FFFDE0E0', Blocked: 'FFFFF1CC', Manual: 'FFE8EEFF', Skipped: 'FFEDEDED' };

// Summary
const sum = wb.addWorksheet('Summary');
head(sum, [{ header: 'Metric', key: 'k', width: 34 }, { header: 'Value', key: 'v', width: 60 }]);
[
  ['Application', 'FlexiTickets (Apps -> Flexi Ticket), flexitickets.flexifunnels.com'],
  ['Account / profile', [...new Set(mods.map((m) => m.profile))].join(', ')],
  ['Last run', mods.map((m) => `${m.module}: ${new Date(m.ranAt).toLocaleString('en-IN')}`).join('\n')],
  ['Total test cases', total], ['Automated', automated], ['Manual / blocked (not automated)', manual], ['Automation coverage', `${coverage}%`],
  ['Passed', pass], ['Failed', fail], ['  of which app bugs', count((r) => r.status === 'Fail' && r.kind === 'app-bug')], ['  of which script / automation', count((r) => r.status === 'Fail' && r.kind !== 'app-bug')],
  ['Blocked', blocked], ['Manual', man], ['Skipped', skipped], ['Execution time (sum of cases)', `${(dur / 60000).toFixed(1)} min`], ['Verified bugs', bugs.length],
].forEach(([k, v]) => sum.addRow({ k, v }));
sum.addRow({}); sum.addRow({ k: 'Module', v: 'Pass / Fail / Blocked / Manual / Skipped  ·  bugs' }).font = { bold: true };
for (const m of mods) {
  const c = (s) => m.results.filter((r) => r.status === s).length;
  sum.addRow({ k: m.module, v: `${c('Pass')} / ${c('Fail')} / ${c('Blocked')} / ${c('Manual')} / ${c('Skipped')}  ·  ${bugs.filter((b) => b.module === m.module).length} bug(s)` });
}
sum.getColumn('v').alignment = { wrapText: true, vertical: 'top' };

// Test cases
const tc = wb.addWorksheet('Test cases');
head(tc, [
  { header: 'Test Case ID', key: 'id', width: 14 }, { header: 'Module', key: 'module', width: 13 }, { header: 'Feature', key: 'feature', width: 18 },
  { header: 'Test Scenario', key: 'title', width: 60 }, { header: 'Preconditions', key: 'pre', width: 34 }, { header: 'Test Steps', key: 'steps', width: 46 },
  { header: 'Expected Result', key: 'expected', width: 44 }, { header: 'Actual Result', key: 'actual', width: 52 }, { header: 'Status', key: 'status', width: 10 },
  { header: 'Automation Status', key: 'auto', width: 22 }, { header: 'Bug Description', key: 'bug', width: 46 },
]);
for (const r of rows) {
  const b = bugFor(r.id);
  const row = tc.addRow({
    id: r.id, module: r.module, feature: r.category, title: r.title, pre: PRE[r.module] || '',
    steps: r.steps || (r.status === 'Manual' || r.status === 'Blocked' ? r.actual : `Automated: tests/flexitickets/${SPEC[r.module]} (case ${r.id})`),
    expected: r.expected || r.title, actual: r.actual, status: r.status,
    auto: r.status === 'Manual' ? 'Manual' : r.status === 'Blocked' ? 'Not automatable (blocked)' : r.status === 'Skipped' ? 'Automatable, not run' : 'Automated',
    bug: b.length ? b.map((x) => `${x.id}: ${x.title}`).join('\n') : (r.status === 'Fail' ? (r.kind === 'app-bug' ? 'App bug (see Bugs)' : 'Automation issue - rechecked, see Bugs / notes') : ''),
  });
  row.alignment = { wrapText: true, vertical: 'top' };
  row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colour[r.status] || 'FFFFFFFF' } };
}

// Bugs
const bs = wb.addWorksheet('Bugs');
head(bs, [
  { header: 'Bug ID', key: 'id', width: 10 }, { header: 'Module', key: 'module', width: 13 }, { header: 'Feature', key: 'feature', width: 18 }, { header: 'Bug Title', key: 'title', width: 48 },
  { header: 'Steps to Reproduce', key: 'steps', width: 52 }, { header: 'Expected Behaviour', key: 'expected', width: 40 }, { header: 'Actual Behaviour', key: 'actual', width: 40 },
  { header: 'Severity', key: 'severity', width: 10 }, { header: 'Priority', key: 'priority', width: 10 }, { header: 'Screenshot', key: 'screenshot', width: 40 },
  { header: 'Reproducibility', key: 'repro', width: 16 }, { header: 'Test Case Reference', key: 'ref', width: 18 },
]);
for (const b of bugs) bs.addRow(b).alignment = { wrapText: true, vertical: 'top' };

// Automation issues (failures that are the script, kept apart from app bugs)
const ai = wb.addWorksheet('Automation issues');
head(ai, [{ header: 'Test Case ID', key: 'id', width: 14 }, { header: 'Scenario', key: 'title', width: 60 }, { header: 'Error', key: 'actual', width: 80 }, { header: 'Screenshot', key: 'screenshot', width: 50 }]);
for (const r of rows.filter((x) => x.status === 'Fail' && x.kind !== 'app-bug' && !bugFor(x.id).length)) ai.addRow(r).alignment = { wrapText: true, vertical: 'top' };

// Not automated
const na = wb.addWorksheet('Not automated');
head(na, [{ header: 'Test Case ID', key: 'id', width: 14 }, { header: 'Scenario', key: 'title', width: 50 }, { header: 'Status', key: 'status', width: 10 }, { header: 'Why / manual steps', key: 'actual', width: 90 }]);
for (const r of rows.filter((x) => ['Blocked', 'Manual', 'Skipped'].includes(x.status))) na.addRow(r).alignment = { wrapText: true, vertical: 'top' };

const out = path.join(DIR, 'FlexiTickets-QA.xlsx');
await wb.xlsx.writeFile(out);

// Markdown report
const md = [
  `# FlexiTickets QA report`, '',
  `Runs: ${mods.map((m) => `${m.module} ${new Date(m.ranAt).toLocaleString('en-IN')}`).join(' · ')}`, '',
  `| Total | Automated | Manual/blocked | Coverage | Pass | Fail | Blocked | Manual | Skipped | Bugs |`, `|---|---|---|---|---|---|---|---|---|---|`,
  `| ${total} | ${automated} | ${manual} | ${coverage}% | ${pass} | ${fail} | ${blocked} | ${man} | ${skipped} | ${bugs.length} |`, '',
  '## Bugs', '', ...(bugs.length ? bugs.map((b) => `- **${b.id}** (${b.severity}) ${b.title} - ${b.ref}`) : ['None verified yet.']), '',
  '## Failed cases', '', ...rows.filter((r) => r.status === 'Fail').map((r) => `- ${r.id} ${r.title}: ${r.actual}${r.kind === 'app-bug' ? ' **[app]**' : ' [script]'}`), '',
  '## Not automated', '', ...rows.filter((r) => ['Blocked', 'Manual', 'Skipped'].includes(r.status)).map((r) => `- ${r.id} ${r.title} (${r.status}): ${r.actual}`), '',
].join('\n');
fs.writeFileSync(path.join(DIR, 'REPORT.md'), md);
console.log(`>>> CHECK ✅ Sheet: ${path.relative(process.cwd(), out)} (${total} cases, ${coverage}% automated, ${pass} pass, ${fail} fail, ${bugs.length} bugs)`);
