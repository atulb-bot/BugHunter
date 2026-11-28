/**
 * Settings for the AI-agent layer: reads .env (no dotenv package needed) and gives the project's folders.
 * Secrets stay in .env (git-ignored); .env.example lists every setting.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RUNS_DIR = path.join(ROOT, 'dashboard', 'runs');
export const FLOWS_FILE = path.join(ROOT, 'dashboard', 'flows.json');
export const TEST_RESULTS = path.join(ROOT, 'test-results');

/** .env -> process.env (values already set in the environment win). */
function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}
loadDotEnv();

/** Where every AI-written report goes (git-ignored). Each tool writes into its own sub-folder. */
export const REPORTS_DIR = path.resolve(ROOT, process.env.AGENT_REPORTS_DIR || 'agent-reports');
/** Generated specs for human review - never part of the main suite (outside tests/). */
export const GENERATED_DIR = path.join(ROOT, 'generated');

export function reportPath(kind: string, file: string): string {
  const dir = path.join(REPORTS_DIR, kind);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, file);
}

/** Command-line flags: --run <id>, --since 24h, --env wl, --ai ... -> { run: '...', since: '24h', env: 'wl', ai: true } */
export function args(argv = process.argv.slice(2)): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { (out._ as string) = out._ ? `${out._} ${a}` : a; continue; }
    const key = a.slice(2), next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[key] = next; i++; } else out[key] = true;
  }
  return out;
}

export const stamp = (d = new Date()) => d.toISOString().replace(/[:.]/g, '-').slice(0, 19);
