/**
 * BUG SHEET INGESTION - reads uploaded files and turns them into normalized bugs, keeping where every value came from
 * (file, sheet, table, row, original column -> cell text). Nothing is dropped silently: rows that are not bugs are counted,
 * rows with content but no title are kept with a warning, and every problem is reported in `warnings`.
 *
 *   .xlsx  every worksheet; header row found by its words (not fixed column names); several tables per sheet; merged
 *          cells (value of the master cell); hidden rows / columns (kept, counted); notes; hyperlinks; embedded images
 *   .csv / .tsv   RFC-4180 quotes          .json  [ {...} ] or { bugs: [...] }        .txt / .log / .md  split into entries
 *   .docx  tables (as sheets) + text (split into bug entries) + embedded images       .pdf  text per page (split)
 *   images (.png .jpg .jpeg .webp .gif)  kept as evidence; with a Gemini key, read by a vision model into a draft bug
 *   .xls (old Excel 97)  not readable here - reported, with "save as .xlsx"
 *
 * Uploaded content is UNTRUSTED data: it is never executed, and the AI steps wrap it as data (see analyze.mts).
 */
import fs from 'node:fs';
import path from 'node:path';
import type ExcelJS from 'exceljs';
import { FILES_DIR, newId, type Bug, type SourceRef } from './store.mts';

export const MAX_FILE_BYTES = Number(process.env.QA_MAX_FILE_MB || 15) * 1024 * 1024;
export const ALLOWED = ['.xlsx', '.xls', '.csv', '.tsv', '.json', '.txt', '.log', '.md', '.docx', '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif'];
const MAX_ROWS_PER_SHEET = 5000, MAX_BUGS_PER_FILE = 2000;

// ---------- column names -> fields (many spellings) ----------
type Field = 'sourceId' | 'title' | 'description' | 'steps' | 'expected' | 'actual' | 'severity' | 'priority' | 'status' | 'environment' | 'module' | 'url' | 'browser' | 'attachments' | 'comments';
const FIELDS: [Field, RegExp][] = [
  ['sourceId', /^(s\.?\s*no\.?|sr\.?\s*no\.?|#|no\.?|key|id|(bug|ticket|issue|defect|case|jira|task)\s*(id|no\.?|number|#|key|ref)?)$/i],
  ['title', /^(summary|title|subject|bug|issue|defect|bug title|issue title|bug summary|short description|name|headline|problem)$/i],
  ['description', /^(description|details?|bug description|issue description|long description|observation|problem description|what happened)$/i],
  ['steps', /(steps|reproduc|repro|how to reproduce|str\b|test steps)/i],
  ['expected', /^(expected( result| behaviou?r| outcome)?|should)$/i],
  ['actual', /^(actual( result| behaviou?r| outcome)?|current behaviou?r|observed|result)$/i],
  ['severity', /^(severity|sev|impact)$/i],
  ['priority', /^(priority|prio|p)$/i],
  ['status', /^(status|state|bug status|resolution)$/i],
  ['environment', /^(env|environment|server|stage|build|version|release)$/i],
  ['module', /^(module|feature|component|area|section|functionality|page|screen|product area)$/i],
  ['url', /^(url|link|page url|page link|test url|website)$/i],
  ['browser', /^(browser|platform|device|os|operating system|browser\s*\/\s*device)$/i],
  ['attachments', /(screenshot|attachment|evidence|video|recording|image|proof)/i],
  ['comments', /(comment|remark|note|dev(eloper)?\s*(response|comment)|qa\s*comment|feedback)/i],
];
const fieldOf = (header: string): Field | null => { const h = header.replace(/[*:]+$/, '').replace(/\s+/g, ' ').trim(); for (const [f, re] of FIELDS) if (re.test(h)) return f; return null; };
const headerScore = (cells: string[]) => cells.filter((c) => c && c.length < 60 && fieldOf(c)).length;

export interface RawBug { fields: Partial<Record<Field, string>>; extra: Record<string, string>; links: string[]; images: string[]; source: SourceRef; warnings: string[] }
export interface ParseResult { kind: string; bugs: RawBug[]; warnings: string[]; sheets: { name: string; rows: number; bugs: number; headerRow?: number; hiddenRows?: number; tables?: number }[]; images: string[]; preview: string }

// ---------- a grid of text (any table) -> bugs ----------
interface Grid { name: string; rows: { n: number; cells: string[]; links: string[]; notes: string[]; hidden: boolean }[]; images: Map<number, string[]> }
function gridToBugs(file: string, g: Grid, out: ParseResult) {
  let header: string[] | null = null, headerRow = 0, table = 0, blank = 0, notBug = 0, made = 0, hidden = 0;
  for (const r of g.rows.slice(0, MAX_ROWS_PER_SHEET)) {
    const filled = r.cells.filter((c) => c.trim()).length;
    if (!filled) { blank++; continue; }
    if (r.hidden) hidden++;
    // a header row: several cells that read like column names (also starts a new table further down the sheet)
    if (headerScore(r.cells) >= 2 && filled <= 40 && (!header || headerScore(r.cells) >= 3)) { header = r.cells.map((c) => c.trim()); headerRow = r.n; table++; continue; }
    if (!header) { notBug++; continue; } // text above the first table (titles, notes) - counted, reported below
    const raw: RawBug = { fields: {}, extra: {}, links: [...r.links], images: [...(g.images.get(r.n) || [])], source: { file, sheet: g.name, row: r.n, table, cells: {} }, warnings: [] };
    header.forEach((h, i) => {
      const v = (r.cells[i] || '').trim(); if (!v) return;
      const col = h || `Column ${i + 1}`; raw.source.cells![col] = v.slice(0, 2000);
      const f = h ? fieldOf(h) : null;
      if (f && !raw.fields[f]) raw.fields[f] = v; else if (f) raw.fields[f] += `\n${v}`; else raw.extra[col] = v;
    });
    if (r.notes.length) raw.extra['Cell notes'] = r.notes.join(' | ');
    if (r.hidden) raw.warnings.push('this row is hidden in the sheet');
    if (!raw.fields.title && !raw.fields.description) {
      // never drop it: use the longest cell as the title, and say so
      const longest = Object.values(raw.source.cells!).sort((a, b) => b.length - a.length)[0] || '';
      if (Object.keys(raw.source.cells!).length < 2 && longest.length < 15) { notBug++; continue; }
      raw.fields.title = longest.slice(0, 140); raw.warnings.push('no title / description column - the longest cell is used as the title');
    }
    out.bugs.push(raw); made++;
    if (out.bugs.length >= MAX_BUGS_PER_FILE) { out.warnings.push(`${file}: stopped at ${MAX_BUGS_PER_FILE} bugs (file limit)`); break; }
  }
  if (g.rows.length > MAX_ROWS_PER_SHEET) out.warnings.push(`${file} / ${g.name}: only the first ${MAX_ROWS_PER_SHEET} rows were read`);
  if (!header && g.rows.some((r) => r.cells.some((c) => c.trim()))) out.warnings.push(`${file} / ${g.name}: no header row found (columns like Title / Summary, Steps, Expected) - nothing extracted from this sheet`);
  if (notBug) out.warnings.push(`${file} / ${g.name}: ${notBug} non-empty row(s) were not bugs (titles / notes above a table, or near-empty rows)`);
  out.sheets.push({ name: g.name, rows: g.rows.length, bugs: made, headerRow: headerRow || undefined, hiddenRows: hidden || undefined, tables: table || undefined });
  void blank;
}

// ---------- XLSX ----------
const cellText = (c: ExcelJS.Cell): string => {
  const v = (c.isMerged && c.master ? c.master : c).value as unknown;
  if (v == null) return '';
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o && 'hyperlink' in o) return String(o.text ?? o.hyperlink);
    if ('result' in o) return String(o.result ?? '');
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if ('error' in o) return String(o.error);
  }
  return String(v);
};
async function readXlsx(file: string, buf: Buffer, saveDir: string, out: ParseResult) {
  const Excel = (await import('exceljs')).default; // loaded only for Excel files (slow to load the first time)
  const wb = new Excel.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const media = (wb.model as unknown as { media?: { index: number; name: string; extension: string; buffer: Buffer }[] }).media || [];
  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== 'visible') out.warnings.push(`${file} / ${ws.name}: this worksheet is hidden in Excel - it was read anyway`);
    const hiddenCols = new Set<number>(); for (let c = 1; c <= ws.columnCount; c++) if (ws.getColumn(c).hidden) hiddenCols.add(c);
    if (hiddenCols.size) out.warnings.push(`${file} / ${ws.name}: ${hiddenCols.size} hidden column(s) - read anyway`);
    const g: Grid = { name: ws.name, rows: [], images: new Map() };
    // embedded images -> files, attached to the row they sit on
    for (const img of ws.getImages()) {
      const m = media.find((x) => x.index === Number(img.imageId)); if (!m) continue;
      const row = Math.floor(Number(img.range.tl.nativeRow ?? img.range.tl.row ?? 0)) + 1;
      const name = `img-${ws.name.replace(/[^\w-]/g, '_')}-r${row}-${m.index}.${m.extension || 'png'}`;
      fs.writeFileSync(path.join(saveDir, name), m.buffer); out.images.push(name);
      g.images.set(row, [...(g.images.get(row) || []), name]);
    }
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const cells: string[] = [], links: string[] = [], notes: string[] = [];
      for (let c = 1; c <= Math.max(ws.columnCount, row.cellCount); c++) {
        const cell = row.getCell(c); cells.push(cellText(cell).replace(/\r/g, ''));
        const h = (cell.value as { hyperlink?: string } | null)?.hyperlink || (cell as unknown as { hyperlink?: string }).hyperlink; if (h) links.push(String(h));
        const note = cell.note as unknown; if (note) notes.push(typeof note === 'string' ? note : ((note as { texts?: { text: string }[] }).texts || []).map((t) => t.text).join(''));
      }
      g.rows.push({ n, cells, links, notes, hidden: !!row.hidden });
    });
    gridToBugs(file, g, out);
  }
}

// ---------- CSV ----------
export function parseCsv(text: string, sep = ','): string[][] {
  const rows: string[][] = []; let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; } else cur += ch;
  }
  if (cur || row.length) { row.push(cur.replace(/\r$/, '')); rows.push(row); }
  return rows;
}
const gridFromRows = (name: string, rows: string[][]): Grid => ({ name, rows: rows.map((cells, i) => ({ n: i + 1, cells, links: cells.flatMap((c) => c.match(/https?:\/\/\S+/g) || []), notes: [], hidden: false })), images: new Map() });

// ---------- free text (txt / log / docx text / pdf text) -> entries ----------
const ENTRY_START = /^\s*(?:(?:bug|issue|defect|ticket)\s*(?:id|#|no\.?)?\s*[:#-]?\s*[A-Z]*-?\d+|[A-Z]{2,10}-\d+\b|#\d+\b|\d+[.)]\s+\S|(?:bug|issue|defect)\s*\d*\s*:)/i;
const LABEL = /^\s*(title|summary|description|steps(?: to reproduce)?|expected(?: result)?|actual(?: result)?|severity|priority|status|module|environment|url|browser)\s*[:-]\s*(.*)$/i;
function textToBugs(file: string, text: string, kind: string, out: ParseResult, pageOf?: (offset: number) => number) {
  const lines = text.replace(/\r/g, '').split('\n'); const entries: { start: number; offset: number; lines: string[] }[] = [];
  let offset = 0;
  lines.forEach((l, i) => { if (ENTRY_START.test(l) || (!entries.length && l.trim())) entries.push({ start: i + 1, offset, lines: [] }); if (entries.length) entries.at(-1)!.lines.push(l); offset += l.length + 1; });
  if (kind === 'log') {
    // a log: one entry with its error lines (it is evidence, not a list of bugs)
    const errs = lines.filter((l) => /\b(error|exception|failed|fatal|uncaught|timeout|5\d\d)\b/i.test(l)).slice(0, 40);
    out.bugs.push({ fields: { title: `Log: ${path.basename(file)}`, description: errs.join('\n') || lines.slice(-30).join('\n') }, extra: { 'Log lines': String(lines.length) }, links: [], images: [], source: { file }, warnings: ['a log file - its error lines are kept as one entry'] });
    return;
  }
  for (const e of entries) {
    const raw: RawBug = { fields: {}, extra: {}, links: e.lines.join('\n').match(/https?:\/\/\S+/g) || [], images: [], source: { file, row: e.start, page: pageOf ? pageOf(e.offset) : undefined }, warnings: [] };
    let current: Field | null = null; const free: string[] = [];
    for (const l of e.lines) {
      const m = l.match(LABEL);
      if (m) { const f = fieldOf(m[1]) || (/steps/i.test(m[1]) ? 'steps' : null); current = f; if (f) raw.fields[f] = (raw.fields[f] ? `${raw.fields[f]}\n` : '') + m[2]; continue; }
      if (current && l.trim()) { raw.fields[current] += `\n${l}`; continue; }
      if (l.trim()) free.push(l.trim());
    }
    const idm = e.lines[0].match(/([A-Z]{2,10}-\d+|#\d+|\b\d+\b)/); if (idm) raw.fields.sourceId = idm[1];
    if (!raw.fields.title) raw.fields.title = (free[0] || e.lines[0]).replace(ENTRY_START, '').replace(/^[\s:#.)-]+/, '').slice(0, 140) || e.lines[0].slice(0, 140);
    if (!raw.fields.description && free.length > 1) raw.fields.description = free.slice(1).join('\n').slice(0, 4000);
    if (!raw.fields.steps && !raw.fields.expected) raw.warnings.push('free text - no "Steps" / "Expected" labels found');
    if (Object.values(raw.fields).join('').trim().length < 8) continue;
    out.bugs.push(raw);
    if (out.bugs.length >= MAX_BUGS_PER_FILE) break;
  }
}

// ---------- the entry point ----------
export async function parseFile(name: string, buf: Buffer, uploadId: string): Promise<ParseResult> {
  const ext = path.extname(name).toLowerCase();
  const out: ParseResult = { kind: ext.slice(1), bugs: [], warnings: [], sheets: [], images: [], preview: '' };
  if (!ALLOWED.includes(ext)) throw new Error(`${name}: file type ${ext || '(none)'} is not accepted (allowed: ${ALLOWED.join(' ')})`);
  if (buf.length > MAX_FILE_BYTES) throw new Error(`${name}: ${Math.round(buf.length / 1048576)} MB is over the ${Math.round(MAX_FILE_BYTES / 1048576)} MB limit`);
  if (!buf.length) throw new Error(`${name}: the file is empty`);
  const saveDir = path.join(FILES_DIR, uploadId); fs.mkdirSync(saveDir, { recursive: true });
  // the content must match the extension (a renamed file is refused)
  const zip = buf[0] === 0x50 && buf[1] === 0x4b, pdf = buf.subarray(0, 5).toString() === '%PDF-', ole = buf.readUInt32BE(0) === 0xd0cf11e0;
  if ((ext === '.xlsx' || ext === '.docx') && !zip) throw new Error(`${name}: not a real ${ext} file (the content does not match the extension)`);
  if (ext === '.pdf' && !pdf) throw new Error(`${name}: not a real PDF file`);
  if (ext === '.xls') { if (ole) throw new Error(`${name}: old Excel 97-2003 format (.xls) can't be read - open it in Excel and "Save as" .xlsx, then upload that`); if (zip) { await readXlsx(name, buf, saveDir, out); return out; } }
  if (ext === '.xlsx') { await readXlsx(name, buf, saveDir, out); out.preview = out.sheets.map((s) => `${s.name}: ${s.bugs} bug(s) of ${s.rows} rows`).join(' · '); return out; }
  if (ext === '.csv' || ext === '.tsv') { const text = buf.toString('utf8').replace(/^﻿/, ''); gridToBugs(name, gridFromRows(path.basename(name), parseCsv(text, ext === '.tsv' ? '\t' : (text.split('\n')[0].split(';').length > text.split('\n')[0].split(',').length ? ';' : ','))), out); out.preview = text.slice(0, 600); return out; }
  if (ext === '.json') {
    let data: unknown; try { data = JSON.parse(buf.toString('utf8')); } catch (e) { throw new Error(`${name}: not valid JSON (${(e as Error).message})`); }
    const list = Array.isArray(data) ? data : Array.isArray((data as Record<string, unknown>)?.bugs) ? (data as { bugs: unknown[] }).bugs : Array.isArray((data as Record<string, unknown>)?.issues) ? (data as { issues: unknown[] }).issues : null;
    if (!list) throw new Error(`${name}: expected a list of bugs ([ {...} ] or { "bugs": [...] })`);
    const objs = list.filter((x) => x && typeof x === 'object') as Record<string, unknown>[];
    const keys = [...new Set(objs.flatMap((o) => Object.keys(o)))];
    gridToBugs(name, gridFromRows(path.basename(name), [keys, ...objs.map((o) => keys.map((k) => (o[k] == null ? '' : typeof o[k] === 'object' ? JSON.stringify(o[k]) : String(o[k]))))]), out);
    if (list.length !== objs.length) out.warnings.push(`${name}: ${list.length - objs.length} item(s) were not objects - skipped`);
    return out;
  }
  if (ext === '.txt' || ext === '.md' || ext === '.log') { const text = buf.toString('utf8'); textToBugs(name, text, ext === '.log' || /\.log$/i.test(name) ? 'log' : 'text', out); out.preview = text.slice(0, 600); return out; }
  if (ext === '.docx') {
    const mammoth = (await import('mammoth')).default;
    let imgN = 0;
    const html = (await mammoth.convertToHtml({ buffer: buf }, { convertImage: mammoth.images.imgElement(async (image: { read: (enc: string) => Promise<string>; contentType: string }) => {
      const b64 = await image.read('base64'); const fileName = `img-docx-${++imgN}.${(image.contentType.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
      fs.writeFileSync(path.join(saveDir, fileName), Buffer.from(b64, 'base64')); out.images.push(fileName); return { src: fileName };
    }) })).value;
    const strip = (s: string) => s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
    // tables -> like sheets
    let t = 0; for (const tm of html.matchAll(/<table[\s\S]*?<\/table>/gi)) {
      const rows = [...tm[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((r) => [...r[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => strip(c[1])));
      gridToBugs(name, gridFromRows(`Table ${++t}`, rows), out);
    }
    const text = strip(html.replace(/<table[\s\S]*?<\/table>/gi, '\n'));
    if (text.trim()) textToBugs(name, text, 'text', out);
    out.preview = text.slice(0, 600);
    return out;
  }
  if (ext === '.pdf') {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useSystemFonts: true }).promise;
    let text = ''; const starts: number[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, 200); p++) {
      const page = await doc.getPage(p); const c = await page.getTextContent();
      starts.push(text.length);
      let lastY: number | null = null;
      for (const it of c.items as { str: string; transform: number[] }[]) { const y = it.transform[5]; if (lastY !== null && Math.abs(y - lastY) > 2) text += '\n'; text += it.str; lastY = y; }
      text += '\n\n';
    }
    if (doc.numPages > 200) out.warnings.push(`${name}: only the first 200 pages were read`);
    if (!text.trim()) out.warnings.push(`${name}: no text in this PDF (a scanned image?) - OCR is not available here; upload the screenshots / an Excel export instead`);
    textToBugs(name, text, 'text', out, (off) => { let p = 1; starts.forEach((s, i) => { if (off >= s) p = i + 1; }); return p; });
    out.preview = text.slice(0, 600);
    return out;
  }
  // images: evidence (and, with a vision model, a draft bug - see analyze.mts readScreenshot)
  const fileName = `screenshot${ext}`; fs.writeFileSync(path.join(saveDir, fileName), buf); out.images.push(fileName);
  out.warnings.push(`${name}: a screenshot - kept as evidence${process.env.GEMINI_API_KEY ? ' and read by the vision model' : ' (add GEMINI_API_KEY to read it automatically)'}`);
  return out;
}

/** RawBug -> Bug (ids, defaults). */
export function toBug(r: RawBug, uploadId: string): Bug {
  const f = r.fields;
  return { id: newId('BUG'), uploadId, sourceId: (f.sourceId || '').trim().slice(0, 60), title: (f.title || '').trim().slice(0, 300), description: (f.description || '').trim(),
    steps: (f.steps || '').trim(), expected: (f.expected || '').trim(), actual: (f.actual || '').trim(), severity: (f.severity || '').trim(), priority: (f.priority || '').trim(),
    status: (f.status || '').trim(), environment: (f.environment || '').trim(), module: (f.module || '').trim(), url: (f.url || '').trim(), browser: (f.browser || '').trim(),
    comments: (f.comments || '').trim(), extra: { ...r.extra, ...(f.attachments ? { Attachments: f.attachments } : {}) }, links: [...new Set(r.links)], images: r.images, source: r.source,
    warnings: r.warnings, createdAt: Date.now() };
}

// ---------- duplicates / related (by code, for review - never merged automatically) ----------
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !/^(the|and|for|not|when|with|from|this|that|are|was|page|user|should|does|after|into|while|button)$/.test(w)));
/** 0..1: how alike two bugs are - the best of title overlap (shorter title inside the longer one) and word overlap incl. the actual result */
export function similarity(a: Bug, b: Bug): number {
  const inter = (A: Set<string>, B: Set<string>) => { let n = 0; for (const w of A) if (B.has(w)) n++; return n; };
  const TA = words(a.title.replace(/\btwo\b/gi, '2').replace(/\b2[- ]?step\b/gi, 'twostep')), TB = words(b.title.replace(/\btwo\b/gi, '2').replace(/\b2[- ]?step\b/gi, 'twostep'));
  const titleOverlap = Math.min(TA.size, TB.size) >= 3 ? (inter(TA, TB) / Math.min(TA.size, TB.size)) * 0.9 : 0;
  const A = words(`${a.title} ${a.actual}`), B = words(`${b.title} ${b.actual}`);
  const j = A.size && B.size ? inter(A, B) / (A.size + B.size - inter(A, B)) : 0;
  const s = Math.max(titleOverlap, j);
  return a.url && a.url === b.url ? Math.min(1, s + 0.15) : s;
}
export function linkDuplicates(list: Bug[]) {
  for (const b of list) { b.duplicates = []; b.related = []; }
  for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) {
    const a = list[i], b = list[k], s = similarity(a, b);
    const modA = (a.analysis?.module || a.module).toLowerCase(), modB = (b.analysis?.module || b.module).toLowerCase();
    if (s >= 0.6) { a.duplicates!.push(b.id); b.duplicates!.push(a.id); }
    else if (s >= 0.3 || (modA && modA === modB)) { a.related!.push(b.id); b.related!.push(a.id); }
  }
  for (const b of list) b.related = b.related!.slice(0, 12);
}
