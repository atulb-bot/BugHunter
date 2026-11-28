/**
 * The dashboard's run history (dashboard/runs/index.json + one <id>.json and <id>.log per run), read-only.
 * Every run records its environment ("profile": user / test / whitelabel), so the main suite and the
 * White label module are kept apart here too.
 */
import fs from 'node:fs';
import path from 'node:path';
import { RUNS_DIR, FLOWS_FILE } from './env.mts';

export interface RunIndexEntry {
  id: string; script: string; status: string; started: number; seconds?: number;
  passed?: number; failed?: number; profile?: string; reason?: string; at?: string; problem?: string | null;
}
export interface Step { flow?: string; n: number; total?: number; title: string; state: string; }
export interface RunRecord extends RunIndexEntry {
  command?: string; options?: Record<string, unknown>; ended?: number; exitCode?: number; log?: string;
  screens?: { n: number; file: string; url?: string; title?: string; page?: string }[];
  summary?: { steps?: Step[]; failures?: { flow?: string; at?: string; reason?: string }[]; screenshots?: string[]; tests?: { title: string; status: string }[] };
}

const readJson = <T,>(file: string, fallback: T): T => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return fallback; } };

/** Newest first (as the dashboard keeps them). */
export function loadIndex(): RunIndexEntry[] {
  return readJson<RunIndexEntry[]>(path.join(RUNS_DIR, 'index.json'), []).filter((r) => r && r.id && r.script && r.script !== '__setup');
}
export function loadRun(id: string): RunRecord | null {
  const safe = id.replace(/[^\w-]/g, '');
  const rec = readJson<RunRecord | null>(path.join(RUNS_DIR, `${safe}.json`), null);
  if (!rec) return null;
  const idx = loadIndex().find((r) => r.id === safe);
  return { ...idx, ...rec, profile: rec.profile || (rec.options?.profile as string) || idx?.profile || 'user' };
}
export function loadLog(id: string): string {
  try { return fs.readFileSync(path.join(RUNS_DIR, `${id.replace(/[^\w-]/g, '')}.log`), 'utf8'); } catch { return ''; }
}

export const envOf = (r: { profile?: string }) => r.profile || 'user';
export const ENV_LABEL: Record<string, string> = { user: 'Main suite', test: 'Main suite (Test account)', whitelabel: 'White label' };

/** Feature (category) of a flow, from its npm-script prefix - the same names as the dashboard's categories. */
const FEATURES: [RegExp, string][] = [
  [/^funnel:(only|oneclick-path\d|regular-path\d)$/, 'Continue after a failure'], [/^funnel:/, 'Funnel'],
  [/^membership-inr:/, 'Membership INR'], [/^membership:/, 'Membership USD'], [/^single:/, 'Single product'],
  [/^optin:/, 'Email opt-in'], [/^split:/, 'Split test'], [/^trial:/, 'Free trial'], [/^app:/, 'Apps'],
  [/^combo:/, 'Combined flows'], [/^affiliate:/, 'Affiliate'], [/^purchase:/, 'Purchases'], [/^inspect:/, 'Inspect'],
  [/^coupon:/, 'Coupons'], [/^maint:/, 'Maintenance'], [/^check:/, 'Check existing'], [/^custom:/, 'Imported'], [/^wl:/, 'White label'],
];
export const featureOf = (script: string) => (FEATURES.find(([re]) => re.test(script)) || [null, 'Other'])[1];

let flowsCache: Record<string, { t?: string; short?: string; d?: string }> | null = null;
/** The flow's readable title from dashboard/flows.json (falls back to the script name). */
export function titleOf(script: string): string {
  if (!flowsCache) flowsCache = readJson<{ flows?: Record<string, { t?: string }> }>(FLOWS_FILE, {}).flows || {};
  return flowsCache[script]?.t || script;
}

export const isFail = (s: string) => s === 'failed' || s === 'stopped';
export const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
export const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

/** "24h" / "7d" / "90m" -> milliseconds (0 = no limit). */
export function parseSince(s: string | boolean | undefined): number {
  if (!s || s === true) return 0;
  const m = String(s).match(/^(\d+)\s*([mhd])$/i);
  if (!m) return 0;
  return Number(m[1]) * ({ m: 60e3, h: 3600e3, d: 86400e3 } as Record<string, number>)[m[2].toLowerCase()];
}
