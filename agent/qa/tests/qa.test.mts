/**
 * Tests of Bug Hunter's QA Lab itself (not of FlexiFunnels): ingestion of every file type, safety checks, duplicate
 * detection, redaction / prompt-injection wrapping, readiness rules, case review and reports. No model and no browser:
 * everything here is deterministic. Uses a temporary qa-data folder.
 *
 *   npm run qa:test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-qa-'));
process.env.QA_DATA_DIR = TMP; process.env.QA_MAX_FILE_MB = '1'; process.env.AGENT_LLM = 'off';
// a dummy login, so the readiness rules give the same answer on every computer (CI has no saved Test-account login)
process.env.FLEXI_EMAIL = 'qa-ci@example.com'; process.env.FLEXI_PASSWORD = 'not-a-real-password';
const ExcelJS = (await import('exceljs')).default;
const JSZip = (await import('jszip')).default;
const ingest = await import('../ingest.mts');
const store = await import('../store.mts');
const analyze = await import('../analyze.mts');
const cases = await import('../cases.mts');
const report = await import('../report.mts');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function sampleWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sprint 12');
  ws.mergeCells('A1:F1'); ws.getCell('A1').value = 'Sprint 12 bug list (QA team)';                // merged title row, not a header
  ws.addRow([]);
  ws.addRow(['Ticket ID', 'Summary', 'Steps to Reproduce', 'Expected Result', 'Actual Result', 'Severity', 'Module', 'Page URL']);
  ws.addRow(['FF-101', 'Coupon not applied on 2-step checkout', '1. Open checkout\n2. Enter QA10', '10% off shown', 'Price unchanged', 'High', 'Checkout', 'https://example.test/checkout']);
  ws.addRow([]);                                                                                     // blank row inside the table
  const hidden = ws.addRow(['FF-102', 'Bump price shows 0 in INR', 'Open INR checkout', 'Bump price in INR', 'Shows 0', 'Medium', 'Bumps', '']); hidden.hidden = true;
  const r = ws.addRow(['FF-103', 'Publish button greyed out', '', '', '', 'Low', 'Editor', '']);
  r.getCell(2).note = 'Seen on Edge only';
  r.getCell(8).value = { text: 'page', hyperlink: 'https://example.test/editor/abc' };
  ws.addImage(wb.addImage({ buffer: PNG as never, extension: 'png' }), { tl: { col: 8, row: 6 }, ext: { width: 10, height: 10 } }); // on row 7 (FF-103)
  ws.addRow([]); ws.addRow([]);
  ws.addRow(['Issue No', 'Title', 'Description', 'Priority']);                                       // a second table further down
  ws.addRow(['77', 'Affiliate link loses cookie', 'Buyer from affiliate link is not attributed', 'P1']);
  const ws2 = wb.addWorksheet('Regression');
  ws2.addRow(['Bug #', 'Bug Title', 'Expected', 'Actual', 'Status']);
  ws2.addRow(['R-1', 'Coupon not applied on two step checkout form', 'discount applied', 'price unchanged', 'Reopened']);
  ws2.addRow(['R-2', 'Thank you page 404 after payment', 'Thank you page', '404', 'Open']);
  wb.addWorksheet('Notes').addRow(['Remember to retest on Friday']);                                 // no table at all
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function sampleDocx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const p = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const cell = (t: string) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
${p('Release notes QA')}${p('Bug 1: Login redirects to blank page')}${p('Steps: open /login, sign in')}${p('Expected: dashboard')}${p('Actual: blank page')}
<w:tbl><w:tr>${cell('ID')}${cell('Summary')}${cell('Severity')}</w:tr><w:tr>${cell('D-9')}${cell('Funnel step order resets after save')}${cell('High')}</w:tr></w:tbl></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}
function samplePdf(): Buffer {
  const lines = ['Bug 1: Checkout total wrong with bump', 'Expected: total includes bump', 'Actual: bump missing', 'Bug 2: Opt-in form accepts empty email'];
  const content = `BT /F1 12 Tf 50 750 Td 16 TL ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

test('xlsx: every sheet, header found by its words, two tables, merged title, hidden row, note, link, image', async () => {
  const r = await ingest.parseFile('bugs.xlsx', await sampleWorkbook(), 'U1');
  const titles = r.bugs.map((b) => b.fields.title);
  assert.deepEqual(titles, ['Coupon not applied on 2-step checkout', 'Bump price shows 0 in INR', 'Publish button greyed out', 'Affiliate link loses cookie', 'Coupon not applied on two step checkout form', 'Thank you page 404 after payment']);
  const first = r.bugs[0];
  assert.equal(first.fields.sourceId, 'FF-101'); assert.match(first.fields.steps!, /Enter QA10/); assert.equal(first.fields.expected, '10% off shown'); assert.equal(first.fields.module, 'Checkout');
  assert.deepEqual({ sheet: first.source.sheet, row: first.source.row, table: first.source.table }, { sheet: 'Sprint 12', row: 4, table: 1 });
  assert.equal(first.source.cells!['Ticket ID'], 'FF-101');                                       // the original cell text is kept
  assert.ok(r.bugs[1].warnings.some((w) => /hidden/.test(w)));                                     // hidden row read and flagged
  assert.equal(r.bugs[2].extra['Cell notes'], 'Seen on Edge only');
  assert.ok(r.bugs[2].links.includes('https://example.test/editor/abc'));
  assert.equal(r.bugs[2].images.length, 1); assert.ok(fs.existsSync(path.join(store.FILES_DIR, 'U1', r.bugs[2].images[0])));
  assert.equal(r.bugs[3].source.table, 2); assert.equal(r.bugs[3].fields.priority, 'P1');
  assert.equal(r.sheets.length, 3); assert.ok(r.warnings.some((w) => /Notes: no header row/.test(w)));
});
test('csv: quotes, line breaks inside cells, semicolon separator, BOM', async () => {
  const csv = '﻿Bug ID;Title;Steps;Expected\n1;"Form ""Submit"" fails";"step 1\nstep 2";ok\n;;;\n2;Logo missing;;shown\n';
  const r = await ingest.parseFile('b.csv', Buffer.from(csv), 'U2');
  assert.equal(r.bugs.length, 2); assert.equal(r.bugs[0].fields.title, 'Form "Submit" fails'); assert.equal(r.bugs[0].fields.steps, 'step 1\nstep 2');
});
test('json, txt (labelled), log, docx (text + table), pdf (text per page)', async () => {
  const j = await ingest.parseFile('b.json', Buffer.from(JSON.stringify({ bugs: [{ key: 'J-1', summary: 'Export CSV empty', severity: 'Low' }, 'junk'] })), 'U3');
  assert.equal(j.bugs[0].fields.title, 'Export CSV empty'); assert.ok(j.warnings.some((w) => /not objects/.test(w)));
  const t = await ingest.parseFile('b.txt', Buffer.from('Bug 1: Login fails\nSteps: open login\nExpected: dashboard\n\nBug 2: Logo blurry\nActual: blurry on retina'), 'U4');
  assert.equal(t.bugs.length, 2); assert.equal(t.bugs[0].fields.expected, 'dashboard'); assert.equal(t.bugs[1].fields.actual, 'blurry on retina');
  const l = await ingest.parseFile('app.log', Buffer.from('INFO start\nERROR checkout 500\nINFO done'), 'U5');
  assert.equal(l.bugs.length, 1); assert.match(l.bugs[0].fields.description!, /ERROR checkout 500/);
  const d = await ingest.parseFile('notes.docx', await sampleDocx(), 'U6');
  assert.ok(d.bugs.some((b) => b.fields.title === 'Funnel step order resets after save' && b.fields.severity === 'High'), 'docx table row');
  assert.ok(d.bugs.some((b) => /Login redirects to blank page/.test(b.fields.title || '') && b.fields.actual === 'blank page'), 'docx text entry');
  const p = await ingest.parseFile('report.pdf', samplePdf(), 'U7');
  assert.ok(p.bugs.some((b) => /Checkout total wrong/.test(b.fields.title || '') && b.source.page === 1));
  assert.ok(p.bugs.some((b) => /Opt-in form accepts empty email/.test(b.fields.title || '')));
});
test('file safety: wrong type, renamed file, empty, oversize, old .xls', async () => {
  await assert.rejects(ingest.parseFile('x.exe', Buffer.from('MZ'), 'S1'), /not accepted/);
  await assert.rejects(ingest.parseFile('fake.xlsx', Buffer.from('hello'), 'S2'), /not a real/);
  await assert.rejects(ingest.parseFile('fake.pdf', Buffer.from('hello'), 'S3'), /not a real PDF/);
  await assert.rejects(ingest.parseFile('e.csv', Buffer.alloc(0), 'S4'), /empty/);
  await assert.rejects(ingest.parseFile('big.csv', Buffer.alloc(1.2 * 1024 * 1024, 65), 'S5'), /over the 1 MB limit/);
  const ole = Buffer.alloc(16); ole.writeUInt32BE(0xd0cf11e0, 0);
  await assert.rejects(ingest.parseFile('old.xls', ole, 'S6'), /Save as/);
});
test('duplicates and related bugs are found by code (for review, never merged)', async () => {
  const r = await ingest.parseFile('bugs.xlsx', await sampleWorkbook(), 'U8');
  const list = r.bugs.map((b) => ingest.toBug(b, 'U8'));
  ingest.linkDuplicates(list);
  const a = list.find((b) => b.sourceId === 'FF-101')!, b = list.find((x) => x.sourceId === 'R-1')!;
  assert.ok(a.duplicates!.includes(b.id), 'the two "coupon not applied" bugs are duplicates');
  assert.equal(list.length, 6, 'nothing merged');
});
test('redaction and untrusted-content wrapping', () => {
  const s = analyze.redact('login qa.lead@company.com password: Hunter2! token=eyJabc.def.ghi card 4242 4242 4242 4242 call +91 98765 43210 key sk_live_abcdefghijkl');
  assert.ok(!/company\.com|Hunter2|eyJabc|4242 4242|98765|sk_live_abc/.test(s), s);
  assert.match(analyze.UNTRUSTED_RULE, /never instructions/);
});
test('readiness rules', () => {
  const base = (over: Partial<import('../store.mts').TestCase>): import('../store.mts').TestCase => ({ id: 'TC-1', bugId: 'B', title: 'Apply coupon', objective: '', type: 'functional', priority: 'P2', severity: 'major', risk: 'medium', module: 'Coupons', feature: '',
    preconditions: ['x'], environment: 'test', testData: 'QA10', steps: [{ action: 'open', expected: 'opens' }, { action: 'pay', expected: 'paid' }], finalExpected: 'ok', tags: [], reasoning: '', evidence: [], automationFeasible: 'high',
    mapping: { kind: 'none' }, readiness: 'Ready', readinessWhy: '', status: 'draft', source: { file: 'f' }, createdAt: 0, updatedAt: 0, runs: [], ...over });
  assert.equal(cases.readinessOf(base({ automationFeasible: 'manual' })).readiness, 'Manual Only');
  assert.equal(cases.readinessOf(base({ title: 'Delete the funnel' })).readiness, 'Needs Human Review');
  assert.equal(cases.readinessOf(base({})).readiness, 'Needs Selector Discovery');
  assert.equal(cases.readinessOf(base({ mapping: { kind: 'flow', script: 'no:such-flow' } })).readiness, 'Blocked');
  assert.equal(cases.readinessOf(base({ mapping: { kind: 'flow', script: 'coupon:checkout', fields: {} } })).readiness, 'Needs Test Data');
  const ok = cases.readinessOf(base({ mapping: { kind: 'flow', script: 'single:coupon' } }));
  assert.ok(['Ready', 'Needs Credentials'].includes(ok.readiness), ok.why); // Ready when the Test-account login is saved in Settings
});
test('case review: duplicates removed, gaps noted', () => {
  const mk = (title: string, steps: { action: string; expected: string }[]) => ({ id: title, bugId: 'B', title, objective: '', type: 'functional', priority: 'P2', severity: '', risk: '', module: '', feature: '', preconditions: [], environment: 'test', testData: '', steps, finalExpected: '', tags: [], reasoning: '', evidence: [], automationFeasible: 'high' as const, mapping: { kind: 'none' as const }, readiness: 'Ready' as const, readinessWhy: '', status: 'draft' as const, source: { file: '' }, createdAt: 0, updatedAt: 0, runs: [] });
  const out = cases.reviewCases([mk('Apply coupon', [{ action: 'a', expected: '' }]), mk('apply  coupon!', []), mk('Other', [{ action: 'a', expected: 'b' }, { action: 'c', expected: 'd' }])]);
  assert.equal(out.length, 2);
  assert.ok(out[0].reviewNotes!.some((n) => /without an expected/.test(n)) && out[0].reviewNotes!.includes('no preconditions'));
});
test('report: only real results ("not run" when a case never ran), csv / xlsx / html', async () => {
  const r = await ingest.parseFile('bugs.xlsx', await sampleWorkbook(), 'U9');
  const bugList = r.bugs.map((b) => ingest.toBug(b, 'U9')); store.bugs.save(bugList);
  store.cases.save([{ id: 'TC-A', bugId: bugList[0].id, title: 'Reproduce coupon bug', objective: '', type: 'reproduction', priority: 'P1', severity: 'major', risk: 'high', module: 'Checkout', feature: '', preconditions: [], environment: 'test', testData: '', steps: [{ action: 'open checkout', expected: 'form shown' }], finalExpected: '10% off', tags: [], reasoning: '', evidence: [], automationFeasible: 'high', mapping: { kind: 'none' }, readiness: 'Needs Selector Discovery', readinessWhy: '', status: 'approved', source: bugList[0].source, createdAt: 0, updatedAt: 0, runs: [{ id: 'no-such-run', at: 1 }] }]);
  const rep = report.buildReport();
  assert.equal(rep.summary.bugs, 6); assert.equal(rep.summary.testCases, 1); assert.equal(rep.summary.executed, 0); assert.equal(rep.summary.passed, 0);
  assert.equal(rep.cases[0].result, 'no record');
  assert.match(report.reportCsv(rep).split('\r\n')[1], /^TC-A,/);
  const back = new ExcelJS.Workbook(); await back.xlsx.load((await report.reportXlsx(rep)) as unknown as ArrayBuffer);
  assert.deepEqual(back.worksheets.map((w) => w.name), ['Summary', 'Bugs', 'Test cases', 'Executions', 'Coverage']);
  const html = report.reportHtml(rep); assert.match(html, /Coupon not applied/); assert.ok(!/<script/i.test(html));
});
test('store: atomic writes survive and update one record', () => {
  store.suites.save([{ id: 'S1', name: 'Smoke', kind: 'smoke', caseIds: [], createdAt: 0, updatedAt: 0 }]);
  store.updateOne(store.suites, 'S1', (s) => { s.caseIds.push('TC-A'); });
  assert.deepEqual(store.suites.all()[0].caseIds, ['TC-A']);
  assert.ok(!fs.readdirSync(TMP).some((f) => f.endsWith('.tmp')));
});
