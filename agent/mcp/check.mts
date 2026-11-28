/**
 * MCP CONNECTION CHECK - for every connector x account in mcp-accounts.json: OAuth discovery, sign-in (saved / refreshed /
 * new), initialize (server name, version, protocol), ping, the tool list (read vs write, by readOnlyHint / name), and up
 * to N read-only calls that need no arguments (never a write). Saved to qa-data/mcp/checks/<stamp>.json.
 *   npm run qa:mcp-check [-- --connector flexiagent] [--account tier7] [--calls 3]
 */
import fs from 'node:fs';
import path from 'node:path';
import { args } from '../lib/env.mts';
import { QA_DIR } from '../qa/store.mts';
import { discover, mcpConfig, type Account, type Connector } from './oauth.mts';
import { RemoteMcp, isReadOnly, type Tool } from './remote.mts';

export interface ConnectorResult {
  connector: string; label: string; url: string; account: string; tier?: number; ok: boolean; at: number;
  steps: { step: string; ok: boolean; ms?: number; detail: string }[];
  server?: { name?: string; version?: string; protocolVersion?: string; capabilities?: string[] };
  tools?: { total: number; read: number; write: number; destructive: number; names: string[] };
  sampleCalls?: { tool: string; ok: boolean; ms: number; detail: string }[]; error?: string;
}
export const CHECK_DIR = () => path.join(QA_DIR, 'mcp', 'checks');
export const TOOLS_DIR = () => path.join(QA_DIR, 'mcp', 'tools');

/** No required arguments -> callable as a smoke test (only read-only tools are ever called here). */
const noArgs = (t: Tool) => !(t.inputSchema?.required || []).length;
const PREFERRED = /^(get_projects|get_products|list_courses|list_ai_pages|list_product_bumps|get_account|whoami|me|get_campaigns|list_campaigns|get_contests|list_contests|list_|get_)/;

export async function checkOne(conn: Connector, acc: Account, opts: { calls?: number; log?: (s: string) => void } = {}): Promise<ConnectorResult> {
  const log = opts.log || (() => {});
  const res: ConnectorResult = { connector: conn.id, label: conn.label, url: conn.url, account: acc.id, tier: acc.tier, ok: false, at: Date.now(), steps: [] };
  const step = async <T,>(name: string, fn: () => Promise<T>, detail: (v: T) => string): Promise<T | null> => {
    const t0 = Date.now();
    try { const v = await fn(); res.steps.push({ step: name, ok: true, ms: Date.now() - t0, detail: detail(v) }); log(`${conn.id}/${acc.id}: ${name} ok`); return v; }
    catch (e) { res.steps.push({ step: name, ok: false, ms: Date.now() - t0, detail: (e as Error).message.slice(0, 300) }); log(`${conn.id}/${acc.id}: ${name} FAILED`); return null; }
  };
  const d = await step('OAuth discovery', () => discover(conn.url), (v) => `unauthenticated call -> HTTP ${v.status} (${v.ms} ms); sign-in server ${String(v.as.issuer)}; PKCE ${String(v.as.code_challenge_methods_supported || '?')}; registration ${v.as.registration_endpoint ? 'yes' : 'no'}`);
  if (!d) { res.error = 'discovery failed'; return res; }
  const m = new RemoteMcp(conn, acc, log);
  const server = await step('Sign-in + initialize', () => m.init(), (v) => `${v.name || '?'} ${v.version || ''} · protocol ${v.protocolVersion} · token ${m.authHow}`);
  if (!server) { res.error = res.steps.at(-1)!.detail; return res; }
  res.server = { name: server.name, version: server.version, protocolVersion: server.protocolVersion, capabilities: Object.keys(server.capabilities || {}) };
  await step('Ping', () => m.ping(), (ms) => `${ms} ms`);
  const tools = await step('List tools', () => m.tools(), (v) => `${v.length} tools`);
  if (tools) {
    res.tools = { total: tools.length, read: tools.filter(isReadOnly).length, write: tools.filter((t) => !isReadOnly(t)).length, destructive: tools.filter((t) => t.annotations?.destructiveHint).length, names: tools.map((t) => t.name).sort() };
    fs.mkdirSync(TOOLS_DIR(), { recursive: true });
    fs.writeFileSync(path.join(TOOLS_DIR(), `${conn.id}-${acc.id}.json`), JSON.stringify({ at: Date.now(), server: res.server, instructions: server.instructions || '', tools }, null, 1));
    // smoke calls: read-only, no required arguments
    const pick = tools.filter((t) => isReadOnly(t) && noArgs(t)).sort((a, b) => Number(PREFERRED.test(b.name)) - Number(PREFERRED.test(a.name))).slice(0, opts.calls ?? 3);
    res.sampleCalls = [];
    for (const t of pick) {
      const t0 = Date.now();
      try { const r = await m.call(t.name, {}); const needsInput = r.isError && /invalid_argument|"fault":"caller"/.test(r.text); res.sampleCalls.push({ tool: t.name, ok: !r.isError || needsInput, ms: Date.now() - t0, detail: (needsInput ? "needs input (its schema lists no required field): " : r.isError ? "tool error: " : "") + r.text.replace(/\s+/g, ' ').slice(0, 160) }); }
      catch (e) { res.sampleCalls.push({ tool: t.name, ok: false, ms: Date.now() - t0, detail: (e as Error).message.slice(0, 200) }); }
    }
  }
  res.ok = res.steps.every((s) => s.ok) && (res.sampleCalls || []).every((c) => c.ok);
  return res;
}

export async function checkAll(opts: { connector?: string; account?: string; calls?: number; log?: (s: string) => void } = {}) {
  const cfg = mcpConfig();
  const conns = cfg.connectors.filter((c) => !opts.connector || c.id === opts.connector);
  const accs = cfg.accounts.filter((a) => !opts.account || a.id === opts.account);
  if (!conns.length || !accs.length) throw new Error('No MCP connectors / accounts configured (mcp-accounts.json, or QA Lab -> MCP)');
  const results: ConnectorResult[] = [];
  for (const a of accs) for (const c of conns) { if (c.accounts?.length && !c.accounts.includes(a.id)) continue; results.push(await checkOne(c, a, opts)); }
  // tier comparison: tools one account has and another does not (per connector)
  const compare = conns.map((c) => {
    const per = results.filter((r) => r.connector === c.id && r.tools);
    const all = [...new Set(per.flatMap((r) => r.tools!.names))];
    return { connector: c.id, accounts: per.map((r) => ({ account: r.account, tier: r.tier, tools: r.tools!.total, missing: all.filter((n) => !r.tools!.names.includes(n)) })) };
  });
  const report = { at: Date.now(), results, compare };
  fs.mkdirSync(CHECK_DIR(), { recursive: true });
  fs.writeFileSync(path.join(CHECK_DIR(), `${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(report, null, 1));
  return report;
}
export function lastCheck(): { at: number; results: ConnectorResult[]; compare: unknown[] } | null {
  try { const f = fs.readdirSync(CHECK_DIR()).filter((x) => x.endsWith('.json')).sort().pop(); return f ? JSON.parse(fs.readFileSync(path.join(CHECK_DIR(), f), 'utf8')) : null; } catch { return null; }
}

// CLI
if (process.argv[1] && /check\.mts$/.test(process.argv[1])) {
  const a = args();
  const r = await checkAll({ connector: typeof a.connector === 'string' ? a.connector : undefined, account: typeof a.account === 'string' ? a.account : undefined, calls: a.calls ? Number(a.calls) : 3, log: (s) => console.log(`  · ${s}`) });
  for (const x of r.results) {
    console.log(`\n${x.ok ? '✅' : '❌'} ${x.label} (${x.account}${x.tier ? `, tier ${x.tier}` : ''})${x.server ? ` - ${x.server.name} ${x.server.version || ''}` : ''}`);
    for (const s of x.steps) console.log(`   ${s.ok ? '✓' : '✗'} ${s.step}${s.ms !== undefined ? ` (${s.ms} ms)` : ''}: ${s.detail}`);
    if (x.tools) console.log(`   tools: ${x.tools.total} (${x.tools.read} read, ${x.tools.write} write, ${x.tools.destructive} marked destructive)`);
    for (const c of x.sampleCalls || []) console.log(`   ${c.ok ? '✓' : '✗'} call ${c.tool} (${c.ms} ms): ${c.detail}`);
  }
}
