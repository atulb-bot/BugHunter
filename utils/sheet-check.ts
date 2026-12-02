import { Logger } from './logger';

/**
 * Reads the Google Sheet the webhooks write to (Settings -> Product setup -> "Sheet link (checks)"). The sheet must be
 * shared "anyone with the link can view"; it is read through Google's public query endpoint (no login, read-only).
 */
export type SheetRow = string[];

function gvizUrl(sheetUrl: string): string | null {
  const id = sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1];
  if (!id) return null;
  const gid = sheetUrl.match(/[?#&]gid=(\d+)/)?.[1];
  return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:json${gid ? `&gid=${gid}` : ''}&_=${Date.now()}`;
}

/** Every row of the sheet tab (header labels first when Google detects them), as text cells. */
export async function readSheet(sheetUrl: string): Promise<SheetRow[]> {
  const url = gvizUrl(sheetUrl);
  if (!url) throw new Error(`Not a Google Sheet link: ${sheetUrl.slice(0, 80)}`);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    const body = await res.text();
    const json = body.slice(body.indexOf('(') + 1, body.lastIndexOf(')'));
    const data = JSON.parse(json);
    if (data.status !== 'ok') throw new Error(`sheet query: ${data.status} ${(data.errors || []).map((e: any) => e.detailed_message || e.message).join('; ')}`);
    const cols: any[] = data.table?.cols || [];
    const rows: SheetRow[] = [];
    if (cols.some((c) => c.label)) rows.push(cols.map((c) => String(c.label || '')));
    for (const r of data.table?.rows || []) rows.push((r.c || []).map((c: any) => (c == null ? '' : String(c.f ?? c.v ?? ''))));
    return rows;
  } finally { clearTimeout(t); }
}

/**
 * Waits (polling every 10 s, up to `timeoutMs`) for a row that contains ALL of `must` (text = case-insensitive contains,
 * RegExp = test) and was not in the sheet before (`skip` = row count read before the action). Returns the row or null.
 */
export async function waitForSheetRow(sheetUrl: string, must: (string | RegExp)[], opts: { timeoutMs?: number; skip?: number; what?: string } = {}): Promise<SheetRow | null> {
  const end = Date.now() + (opts.timeoutMs ?? 180000);
  const hit = (row: SheetRow) => { const s = row.join(' | '); return must.every((m) => (typeof m === 'string' ? s.toLowerCase().includes(m.toLowerCase()) : m.test(s))); };
  let last = 0;
  while (Date.now() < end) {
    const rows = await readSheet(sheetUrl).catch((e) => { Logger.warn('SHEET', `Could not read the sheet: ${e.message}`); return [] as SheetRow[]; });
    last = rows.length;
    const found = rows.slice(opts.skip ?? 0).find(hit);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 10000));
  }
  Logger.warn('SHEET', `${opts.what || 'Row'} not in the sheet after ${Math.round((opts.timeoutMs ?? 180000) / 1000)}s (${last} rows; looked for ${must.map(String).join(' + ')})`);
  return null;
}

/** Row count now (to look only at rows added after an action). */
export async function sheetRowCount(sheetUrl: string): Promise<number> {
  return (await readSheet(sheetUrl).catch(() => [] as SheetRow[])).length;
}
