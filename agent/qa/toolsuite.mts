/**
 * MCP TOOL TEST SUITE - a feature list (one per line, e.g. "Page Creation", "coupon creation", "pause subscription")
 * -> each feature mapped to the connector tool(s) that do it -> tested for real on an MCP account -> a report sheet in
 * the team's format (# | Tool name | Area | Read or write | Description | Status | Note | Dev Explanation).
 *
 *   npm run qa:toolsuite -- --file features.txt [--account tier7] [--connectors flexiagent,membership] [--prefix FF]
 *
 * SAFETY (enforced here in code, not only asked of the model):
 *  - only accounts in MCP_WRITE_ACCOUNTS (default tier7,test) may be changed at all;
 *  - create / add / clone / duplicate: names get "QA BH" in them; emails must be @example.com;
 *  - update / set / assign / delete / refund / cancel / pause ...: allowed only on ids THIS run created
 *    (account-level settings without an id are allowed and must be put back - the report lists every write);
 *  - delete / refund / cancel / remove / ban / withdraw on anything not created by this run: refused.
 * Data: qa-data/toolsuite/<id>.json; report: qa-data/toolsuite/<id>.xlsx.
 */
import fs from 'node:fs';
import path from 'node:path';
import { QA_DIR } from './store.mts';
import { ask, parseJson, geminiGenerate, hasGeminiKey } from '../lib/llm.mts';
import { mcpConfig } from '../mcp/oauth.mts';
import { RemoteMcp, isReadOnly, type Tool } from '../mcp/remote.mts';
import { TOOLS_DIR } from '../mcp/check.mts';

export type Status = 'Working' | 'Not working' | 'Partially working' | 'No tool' | 'Needs data' | 'Manual check' | 'Not tested';
export const STATUSES: Status[] = ['Working', 'Not working', 'Partially working', 'No tool', 'Needs data', 'Manual check', 'Not tested'];
export interface Call { connector: string; tool: string; args: Record<string, unknown>; ok: boolean; refused?: string; ms: number; excerpt: string; at: number; feature?: string }
export interface Row { id: string; feature: string; connector: string; tools: string[]; area: string; rw: 'Read only' | 'Makes changes' | ''; description: string; status: Status; note: string; dev: string }
export interface Suite { id: string; at: number; account: string; connectors: string[]; prefix: string; rows: Row[]; calls: Call[]; created: { connector: string; tool: string; ids: string[]; name: string }[]; state: 'planned' | 'running' | 'done' | 'failed'; error?: string; finishedAt?: number }

const DIR = () => path.join(QA_DIR, 'toolsuite');
const file = (id: string) => path.join(DIR(), `${id.replace(/[^\w-]/g, '')}.json`);
export const loadSuite = (id: string): Suite | null => { try { return JSON.parse(fs.readFileSync(file(id), 'utf8')); } catch { return null; } };
export const saveSuite = (s: Suite) => { fs.mkdirSync(DIR(), { recursive: true }); const f = file(s.id); fs.writeFileSync(`${f}.tmp`, JSON.stringify(s, null, 1)); fs.renameSync(`${f}.tmp`, f); };
export const listSuites = () => (fs.existsSync(DIR()) ? fs.readdirSync(DIR()).filter((f) => f.endsWith('.json')).map((f) => loadSuite(f.replace(/\.json$/, ''))).filter(Boolean) as Suite[] : []).sort((a, b) => b.at - a.at);

// ---------- catalog ----------
interface Cat { connector: string; tools: Tool[] }
function catalog(connectors: string[], account: string): Cat[] {
  return connectors.map((c) => { try { return { connector: c, tools: (JSON.parse(fs.readFileSync(path.join(TOOLS_DIR(), `${c}-${account}.json`), 'utf8')).tools || []) as Tool[] }; } catch { return { connector: c, tools: [] }; } }).filter((x) => x.tools.length);
}
const short = (s: unknown, n: number) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const catLines = (cats: Cat[]) => cats.flatMap((c) => c.tools.map((t) => `${c.connector}.${t.name} [${isReadOnly(t) ? 'read' : 'write'}] ${short(t.description, 110)}`)).join('\n');
const findTool = (cats: Cat[], conn: string, name: string) => cats.find((c) => c.connector === conn)?.tools.find((t) => t.name === name);

// ---------- 1. plan: feature -> tools ----------
export async function planSuite(features: string[], opts: { account?: string; connectors?: string[]; prefix?: string } = {}, log: (s: string) => void = () => {}): Promise<Suite> {
  const account = opts.account || 'tier7';
  const cfg = mcpConfig();
  const connectors = (opts.connectors?.length ? opts.connectors : cfg.connectors.filter((c) => !c.accounts?.length || c.accounts.includes(account)).map((c) => c.id)).filter((c) => fs.existsSync(path.join(TOOLS_DIR(), `${c}-${account}.json`)));
  if (!connectors.length) throw new Error(`No tool list for account ${account} yet: run the MCP check first (QA Lab -> Support & MCP, or npm run qa:mcp-check).`);
  const cats = catalog(connectors, account);
  const list = features.map((f) => f.replace(/^\s*[-*\d.)]+\s*/, '').trim()).filter((f) => f && !/^feature$/i.test(f));
  const prefix = (opts.prefix || 'FF').replace(/[^A-Za-z]/g, '').slice(0, 4) || 'FF';
  const suite: Suite = { id: `ts${Date.now().toString(36)}`, at: Date.now(), account, connectors, prefix, rows: [], calls: [], created: [], state: 'planned' };
  const cl = catLines(cats);
  for (let i = 0; i < list.length; i += 25) {
    const batch = list.slice(i, i + 25);
    log(`mapping features ${i + 1}-${i + batch.length} of ${list.length} to tools`);
    const prompt = `TOOLS (connector.tool [read|write] description):\n${cl}\n\nFEATURES TO TEST (one per line):\n${batch.map((f, k) => `${k + 1}. ${f}`).join('\n')}\n\n` +
      `For EACH feature give the tool(s) that do it, in the order a test would call them (e.g. a read to find an id, then the write). ` +
      `Use ONLY tool names from the list, as "connector.tool". When no tool does it, tools = []. Answer JSON: {"rows":[{"n":1,"tools":["connector.tool"],` +
      `"area":"short area like Pages / Projects / Products / Split test / Coupons / Courses / Bundles / Emails / Domains / Account / Subscriptions / Digital assets / Bumps / Funnels / Integrations / CAPI / Sub-users / Forms",` +
      `"rw":"Read only|Makes changes","description":"what it does, 3-8 plain words, like: Copy an existing contest"}]}`;
    const ans = (await ask(prompt, { json: true, effort: 'low', only: hasGeminiKey() ? 'gemini' : undefined, maxTokens: 6000 }))[0];
    const j = parseJson<{ rows?: { n: number; tools?: string[]; area?: string; rw?: string; description?: string }[] }>(ans?.text || '') || {};
    const rows = Array.isArray(j) ? j as never : j.rows || [];
    batch.forEach((feature, k) => {
      const r = (rows as { n: number; tools?: string[]; area?: string; rw?: string; description?: string }[]).find((x) => Number(x.n) === k + 1) || {} as { tools?: string[]; area?: string; rw?: string; description?: string };
      const tools = (r.tools || []).map((t) => String(t)).filter((t) => { const [c, n] = t.split('.'); return !!findTool(cats, c, n); });
      const writes = tools.some((t) => { const [c, n] = t.split('.'); const tl = findTool(cats, c, n)!; return !isReadOnly(tl); });
      suite.rows.push({ id: `${prefix}${suite.rows.length + 1}`, feature, connector: tools[0]?.split('.')[0] || '', tools, area: short(r.area, 30) || 'Other',
        rw: tools.length ? (writes ? 'Makes changes' : 'Read only') : '', description: short(r.description, 70) || feature,
        status: tools.length ? 'Not tested' : 'No tool', note: tools.length ? '' : 'No MCP tool does this (checked the connector tool lists).', dev: '' });
    });
  }
  saveSuite(suite);
  return suite;
}

// ---------- 2. run ----------
const WRITE_ACCOUNTS = () => (process.env.MCP_WRITE_ACCOUNTS || 'tier7,test').split(',').map((s) => s.trim());
const DANGER = /(delete|remove|destroy|refund|cancel|ban|withdraw|revoke|unpublish|rollback|reset|disconnect|uninstall)/i;
export const CREATE = /^(create|add|clone|duplicate|invite|import|build|generate|register|request)/i;
const RESTORABLE = new RegExp(`^(${(process.env.TOOLSUITE_RESTORABLE || 'set_payment_integration_status|rename_payment_integration|rename_autoresponder|update_account_regional').split(/[,|]/).map((x) => x.trim()).filter(Boolean).join('|')})$`);
/** The ids of the record a create tool made - ONLY its own id (top level, or inside data / result / item / <entity>),
 *  never foreign keys of other records (a created coupon's product_id is NOT ours to change or delete). */
export const idKeys = (o: unknown, tool = '', out = new Set<string>(), depth = 0): Set<string> => {
  if (!o || typeof o !== 'object' || depth > 3) return out;
  if (Array.isArray(o)) { o.slice(0, 20).forEach((v) => idKeys(v, tool, out, depth + 1)); return out; }
  const ent = tool.replace(CREATE, '').replace(/^[_-]+/, '').split(/[_-]/)[0].toLowerCase().replace(/[^a-z0-9]/g, '');
  const own = new RegExp(`^(id|uuid|slug|code${ent ? `|${ent}s?[_-]?(id|uuid|slug|code)` : ''})$`, 'i');
  const box = new RegExp(`^(data|result|results|item|items|record|records|created${ent ? `|${ent}s?` : ''})$`, 'i');
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (own.test(k) && (typeof v === 'string' || typeof v === 'number') && String(v).length) out.add(String(v));
    else if (v && typeof v === 'object' && box.test(k)) idKeys(v, tool, out, depth + 1);
  }
  return out;
};
const idArgs = (args: Record<string, unknown>) => Object.entries(args).filter(([k, v]) => /(^id$|_id$|Id$|_ids$|uuid$|_code$|_codes$)/.test(k) && v !== '' && v != null).flatMap(([, v]) => (Array.isArray(v) ? v : [v]).map(String));

function guard(s: Suite, own: Set<string>, tool: Tool, args: Record<string, unknown>): string | null { return writeGuard(s.account, own, tool, args, 'the suite'); }
/** The write rules (shared with the customer-question runner, support.mts): null = allowed, else why it is refused. */
export function writeGuard(account: string, own: Set<string>, tool: Tool, args: Record<string, unknown>, who = 'this run'): string | null {
  if (isReadOnly(tool)) return null;
  if (!WRITE_ACCOUNTS().includes(account)) return `account ${account} is read-only for ${who} (MCP_WRITE_ACCOUNTS)`;
  for (const [k, v] of Object.entries(args)) if (/email/i.test(k) && typeof v === 'string' && v.includes('@') && !/@example\.com$/i.test(v.trim())) return `use an @example.com address for ${k}`;
  const ids = idArgs(args);
  if (DANGER.test(tool.name) || tool.annotations?.destructiveHint) {
    if (!ids.length || !ids.every((x) => own.has(x))) return `${tool.name} is only allowed on items this test run created (ids: ${[...own].slice(-8).join(', ') || 'none yet'})`;
    return null;
  }
  if (CREATE.test(tool.name)) return null; // new things (named QA BH, see fixArgs); clone of an existing source is fine
  // toggles / renames of existing account integrations the feature list asks to test: allowed, the tester must restore them
  if (RESTORABLE.test(tool.name)) return null;
  // update / set / assign / publish / connect / link ...: the target must be ours; account-level settings (no id) are allowed
  if (ids.length && !ids.some((x) => own.has(x))) return `${tool.name} would change an item this run did not create - create a QA BH one first (own ids: ${[...own].slice(-8).join(', ') || 'none yet'})`;
  return null;
}
export function fixArgs(tool: Tool, args: Record<string, unknown>, tag: string): Record<string, unknown> {
  if (!CREATE.test(tool.name)) return args;
  const out = { ...args };
  for (const k of Object.keys(out)) if (/^(name|title|project_name|page_name|product_name|course_name|bundle_name|coupon_name|funnel_name|template_name|asset_name|label|.*_title)$/i.test(k) && typeof out[k] === 'string' && !/QA BH/i.test(String(out[k]))) out[k] = `QA BH ${tag} ${out[k]}`.slice(0, 120);
  return out;
}

const RULES = (s: Suite, tag: string) => `You are BugHunter's MCP tester. You test FlexiFunnels connector tools for real on a TEST account (${s.account}) and record a result for every feature.
- Call tools with call_tool. Read first (list/get) to learn real ids and fields; use get_tool_schema when unsure of a tool's arguments.
- Everything you create must have "QA BH ${tag}" in its name (the code adds it when missing). Emails: qa+<anything>@example.com.
- Change, publish, delete, pause, refund or cancel ONLY things you created in this run (the code refuses anything else). When a
  feature needs data that does not exist and cannot be created by a tool (e.g. a real customer's subscription, a paid order),
  record it as "Needs data" with what is missing. Account-level settings and existing integrations you change (regional settings, payment integration on/off or name,
  autoresponder name): read the old value first and PUT IT BACK right after the check - the report lists every change.
- Judge each feature: Working = the tool did it and a read confirms it (or the response clearly shows it);
  Not working = error / wrong result (quote the error); Partially working = part of it works (say which part);
  No tool = no tool does it; Manual check = it is about the UI (looks / positioning) and needs a person.
- After testing a feature call record(id, status, note). note = one short line of evidence: what you created / read (ids, names,
  values) or the exact error. Record EVERY feature in your list, then answer "done".`;

// ---------- shared steps (the Gemini loop and the Claude Code command both use these) ----------
export interface SuiteCtx { s: Suite; own: Set<string>; cats: Cat[]; tag: string; client: (c: string) => Promise<RemoteMcp> }
export function suiteCtx(s: Suite): SuiteCtx {
  const cfg = mcpConfig();
  const acc = cfg.accounts.find((a) => a.id === s.account); if (!acc) throw new Error(`no MCP account ${s.account}`);
  const clients = new Map<string, RemoteMcp>();
  const client = async (c: string) => { if (!clients.has(c)) { const conn = cfg.connectors.find((x) => x.id === c); if (!conn) throw new Error(`no connector ${c}`); const m = new RemoteMcp(conn, acc); await m.init(); clients.set(c, m); } return clients.get(c)!; };
  return { s, own: new Set<string>(s.created.flatMap((x) => x.ids)), cats: catalog(s.connectors, s.account), tag: s.id.slice(-4).toUpperCase(), client };
}
export function suiteRecord(x: SuiteCtx, id: string, status: string, note: string, tool?: string): string {
  const row = x.s.rows.find((r) => r.id === id);
  if (!row) return `unknown feature id ${id}`;
  if (!STATUSES.includes(status as Status)) return `unknown status "${status}" - use one of: ${STATUSES.filter((v) => v !== 'Not tested').join(', ')}`;
  row.status = status as Status; row.note = short(note, 400);
  if (tool && !row.tools.some((t) => t.endsWith(`.${tool}`))) row.tools.unshift(`${row.connector || x.s.connectors[0]}.${tool}`);
  return 'recorded';
}
export function suiteSchema(x: SuiteCtx, conn: string, tool: string): string {
  const tl = findTool(x.cats, conn, tool);
  return tl ? JSON.stringify({ description: tl.description, readOnly: isReadOnly(tl), inputSchema: tl.inputSchema }).slice(0, 8000) : `no tool ${conn}.${tool}`;
}
export async function suiteCall(x: SuiteCtx, conn: string, name: string, rawArgs: unknown, feature = ''): Promise<string> {
  const tl = findTool(x.cats, conn, name);
  if (!tl) return `no tool ${conn}.${name} (connectors: ${x.s.connectors.join(', ')})`;
  let args: Record<string, unknown> = {};
  try { args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs as Record<string, unknown>) || {}; } catch { return 'the arguments are not valid JSON'; }
  args = fixArgs(tl, args, x.tag);
  const refused = guard(x.s, x.own, tl, args);
  if (refused) { x.s.calls.push({ connector: conn, tool: name, args, ok: false, refused, ms: 0, excerpt: '', at: Date.now(), feature }); return `REFUSED by BugHunter: ${refused}`; }
  const t0 = Date.now();
  try {
    const m = await x.client(conn); const res = await m.call(name, args);
    x.s.calls.push({ connector: conn, tool: name, args, ok: !res.isError, ms: Date.now() - t0, excerpt: short(res.text, 600), at: Date.now(), feature });
    if (!res.isError && !isReadOnly(tl) && CREATE.test(name)) {
      let parsed: unknown = null; try { parsed = JSON.parse(res.text); } catch { /* text */ }
      const ids = [...idKeys(parsed ?? res.structured ?? {}, name)].slice(0, 12);
      const nm = String(Object.entries(args).find(([k]) => /name|title/i.test(k))?.[1] || name);
      if (ids.length) { ids.forEach((v) => x.own.add(v)); x.s.created.push({ connector: conn, tool: name, ids, name: nm }); }
    }
    return `${res.isError ? 'TOOL ERROR: ' : ''}${res.text.slice(0, 7000)}`;
  } catch (e) {
    x.s.calls.push({ connector: conn, tool: name, args, ok: false, ms: Date.now() - t0, excerpt: short((e as Error).message, 400), at: Date.now(), feature });
    return `error: ${(e as Error).message}`;
  }
}
const schemaText = (x: SuiteCtx, part: Row[]) => [...new Set(part.flatMap((r) => r.tools))].map((t) => { const [c, n] = t.split('.'); const tl = findTool(x.cats, c, n); return tl ? `### ${t} [${isReadOnly(tl) ? 'read' : 'write'}]\n${short(tl.description, 600)}\nargs: ${JSON.stringify(tl.inputSchema?.properties || {}).slice(0, 1500)}\nrequired: ${(tl.inputSchema?.required || []).join(', ') || '-'}` : ''; }).join('\n\n');
const createdText = (s: Suite) => s.created.slice(-30).map((c) => `${c.connector}.${c.tool} -> ${c.name} (ids ${c.ids.slice(0, 4).join(', ')})`).join('\n') || '(nothing yet)';

/** The tester engine: Claude Code (this PC, no quota) when installed, else Gemini. TOOLSUITE_ENGINE=gemini|claudecode forces one. */
async function pickEngine(): Promise<'claudecode' | 'gemini'> {
  const want = (process.env.TOOLSUITE_ENGINE || '').toLowerCase();
  if (want === 'gemini' || want === 'claudecode') return want;
  const { claudeCodeVersion } = await import('../chat/claudecode.mts');
  return claudeCodeVersion() ? 'claudecode' : 'gemini';
}

export async function runSuite(id: string, log: (s: string) => void = () => {}): Promise<Suite> {
  let s = loadSuite(id); if (!s) throw new Error(`no suite ${id}`);
  const engine = await pickEngine();
  if (engine === 'gemini' && !hasGeminiKey()) throw new Error('No tester engine: install Claude Code or add GEMINI_API_KEY to .env');
  s.state = 'running'; saveSuite(s);
  log(`tester: ${engine === 'claudecode' ? 'Claude Code (this PC)' : 'Gemini'}`);
  const MAX_CALLS = Number(process.env.TOOLSUITE_MAX_CALLS || 600);
  const groups = new Map<string, Row[]>();
  for (const r of s.rows) if (r.tools.length && r.status === 'Not tested') { const g = groups.get(r.area) || []; g.push(r); groups.set(r.area, g); }
  let gi = 0;
  for (const [area, rows] of groups) {
    gi++;
    const size = engine === 'claudecode' ? 10 : 6;
    for (let i = 0; i < rows.length; i += size) {
      s = loadSuite(id)!; // the Claude Code command writes the suite file itself
      const part = rows.slice(i, i + size).map((r) => s!.rows.find((x) => x.id === r.id)!).filter((r) => r.status === 'Not tested');
      if (!part.length) continue;
      if (s.calls.length >= MAX_CALLS) { log(`call limit (${MAX_CALLS}) reached`); break; }
      log(`[${gi}/${groups.size}] ${area}: ${part.map((r) => r.id).join(', ')}`);
      if (engine === 'claudecode') await batchClaudeCode(s, part, log);
      else await batchGemini(s, part, log, MAX_CALLS);
      s = loadSuite(id)!;
      for (const r of part) { const row = s.rows.find((x) => x.id === r.id)!; if (row.status === 'Not tested' && !row.note) row.note = 'Not finished by the tester (stopped or call limit) - run again to retry.'; }
      saveSuite(s);
    }
  }
  s = loadSuite(id)!; s.state = 'done'; s.finishedAt = Date.now(); saveSuite(s);
  return s;
}

async function batchGemini(s: Suite, part: Row[], log: (m: string) => void, MAX_CALLS: number) {
  const x = suiteCtx(s);
  const decl = [{ functionDeclarations: [
    { name: 'call_tool', description: 'Call one connector tool for real.', parameters: { type: 'object', properties: { connector: { type: 'string' }, tool: { type: 'string' }, args_json: { type: 'string', description: 'the arguments as a JSON object written as text, e.g. {"project_id":123}' }, feature_id: { type: 'string', description: 'the feature this call tests' } }, required: ['connector', 'tool', 'args_json'] } },
    { name: 'get_tool_schema', description: 'The full description and argument schema of one tool.', parameters: { type: 'object', properties: { connector: { type: 'string' }, tool: { type: 'string' } }, required: ['connector', 'tool'] } },
    { name: 'record', description: 'Record the result of one feature.', parameters: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string', enum: STATUSES.filter((v) => v !== 'Not tested') }, note: { type: 'string' }, tool: { type: 'string', description: 'the main tool name that was tested' } }, required: ['id', 'status', 'note'] } },
  ] }];
  const contents: { role: string; parts: Record<string, unknown>[] }[] = [{ role: 'user', parts: [{ text:
    `FEATURES TO TEST NOW:\n${part.map((r) => `${r.id}: ${r.feature} -> tools ${r.tools.join(', ')} (${r.rw})`).join('\n')}\n\nCREATED EARLIER IN THIS RUN (reuse these ids):\n${createdText(s)}\n\nTOOLS:\n${schemaText(x, part)}` }] }];
  const pending = new Set(part.map((r) => r.id));
  for (let round = 0; round < 24 && pending.size && s.calls.length < MAX_CALLS; round++) {
    const r = await geminiGenerate({ systemInstruction: { parts: [{ text: RULES(s, x.tag) }] }, contents, tools: decl, generationConfig: { temperature: 0.1, maxOutputTokens: 4096 } }, 120000);
    if (r.error || !r.content) { log(`  model: ${short(r.error || 'no answer', 160)}`); break; }
    contents.push(r.content);
    const calls = (r.content.parts || []).filter((p) => p.functionCall).map((p) => p.functionCall as { name: string; args?: Record<string, unknown> });
    if (!calls.length) break;
    const out: Record<string, unknown>[] = [];
    for (const fc of calls) {
      const a = fc.args || {};
      let result = '';
      if (fc.name === 'record') { result = suiteRecord(x, String(a.id), String(a.status), String(a.note || ''), a.tool ? String(a.tool) : undefined); if (result === 'recorded') { pending.delete(String(a.id)); log(`  ${a.id} ${a.status}: ${short(a.note, 90)}`); } }
      else if (fc.name === 'get_tool_schema') result = suiteSchema(x, String(a.connector), String(a.tool));
      else if (fc.name === 'call_tool') { result = await suiteCall(x, String(a.connector), String(a.tool), a.args_json, String(a.feature_id || '')); log(`  ${/^REFUSED/.test(result) ? '⛔' : '·'} ${a.connector}.${a.tool}${/^REFUSED/.test(result) ? ` ${short(result, 90)}` : ''}`); }
      else result = 'unknown function';
      out.push({ functionResponse: { name: fc.name, response: { result } } });
    }
    contents.push({ role: 'user', parts: out });
    saveSuite(s);
  }
  saveSuite(s);
}

/** One batch through the local Claude Code CLI: it may ONLY run agent/qa/toolsuite-call.mts (same guards as above). */
async function batchClaudeCode(s: Suite, part: Row[], log: (m: string) => void) {
  const { runClaudeCode } = await import('../chat/claudecode.mts');
  const x = suiteCtx(s);
  const cmd = `node agent/qa/toolsuite-call.mts ${s.id}`;
  const prompt = `${RULES(s, x.tag).replace(/call_tool|get_tool_schema|record\(/g, (m) => ({ call_tool: 'the call command', get_tool_schema: 'the schema command', 'record(': 'the record command (' } as Record<string, string>)[m])}

YOU HAVE EXACTLY THREE COMMANDS (run them with Bash, one at a time, from the project folder, no "cd"):
  ${cmd} call <connector> <tool> '<arguments as JSON>' <feature id>
  ${cmd} schema <connector> <tool>
  ${cmd} record <feature id> "<status>" "<one-line note>" [tool name]
Status is one of: ${STATUSES.filter((v) => v !== 'Not tested').join(' | ')}. Put JSON in single quotes. Nothing else is allowed.

FEATURES TO TEST NOW:
${part.map((r) => `${r.id}: ${r.feature} -> tools ${r.tools.join(', ')} (${r.rw})`).join('\n')}

CREATED EARLIER IN THIS RUN (reuse these ids instead of creating new ones):
${createdText(s)}

TOOLS:
${schemaText(x, part)}

Test every feature above, record every one of them, then answer with one line: done.`;
  const r = await runClaudeCode({ prompt, mode: 'ask', model: process.env.TOOLSUITE_CC_MODEL || 'sonnet', tools: [`Bash(${cmd}:*)`], system: 'You are a careful QA tester. Use only the commands given in the task.', timeoutMs: 30 * 60 * 1000, maxTurns: 120,
    onProgress: (p) => { const m = p.match(/running node agent\/qa\/toolsuite-call\.mts \S+ (call|record|schema) (\S+)(?: (\S+))?/); if (m) log(`  ${m[1] === 'record' ? '✎' : '·'} ${m[1] === 'record' ? `record ${m[2]}` : `${m[2]}.${m[3] || ''}`}`); } });
  if (r.isError) log(`  Claude Code: ${short(r.text, 200)}`);
  const after = loadSuite(s.id)!;
  for (const row of part) { const now = after.rows.find((v) => v.id === row.id)!; if (now.status !== 'Not tested') log(`  ${now.id} ${now.status}: ${short(now.note, 90)}`); }
}

// ---------- 3. report (the team's sheet format) ----------
const FILL: Record<Status, [string, string]> = { 'Working': ['FF15803D', 'FFFFFFFF'], 'Not working': ['FFDC2626', 'FFFFFFFF'], 'Partially working': ['FFF59E0B', 'FF111111'], 'No tool': ['FF9CA3AF', 'FFFFFFFF'], 'Needs data': ['FFFDE68A', 'FF111111'], 'Manual check': ['FFBFDBFE', 'FF111111'], 'Not tested': ['FFE5E7EB', 'FF111111'] };
export async function suiteXlsx(id: string): Promise<{ file: string; buffer: Buffer }> {
  const s = loadSuite(id); if (!s) throw new Error(`no suite ${id}`);
  const Excel = (await import('exceljs')).default;
  const wb = new Excel.Workbook(); wb.creator = 'Flexi BugHunter'; wb.created = new Date();
  const ws = wb.addWorksheet('Tool test results', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [{ header: '#', key: 'id', width: 8 }, { header: 'Tool name', key: 'tool', width: 32 }, { header: 'Area', key: 'area', width: 18 }, { header: 'Read or write', key: 'rw', width: 15 },
    { header: 'Description', key: 'desc', width: 42 }, { header: 'Status', key: 'status', width: 18 }, { header: 'Note', key: 'note', width: 60 }, { header: 'Dev Explanation', key: 'dev', width: 34 }, { header: 'Feature (from the list)', key: 'feature', width: 34 }];
  const head = ws.getRow(1); head.font = { bold: true, color: { argb: 'FFFFFFFF' } }; head.height = 20;
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF9900' } }; c.alignment = { vertical: 'middle' }; });
  for (const r of s.rows) {
    const toolName = r.tools.map((t) => t.split('.').slice(1).join('.')).filter(Boolean).join(', ') || '—';
    const row = ws.addRow({ id: r.id, tool: toolName, area: r.area, rw: r.rw || '—', desc: r.description, status: r.status, note: r.note, dev: r.dev, feature: r.feature });
    row.alignment = { vertical: 'top', wrapText: true };
    row.getCell('tool').font = { bold: true }; row.getCell('id').alignment = { horizontal: 'right', vertical: 'top' };
    const st = row.getCell('status'); const [bg, fg] = FILL[r.status] || FILL['Not tested'];
    st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } }; st.font = { bold: true, color: { argb: fg } }; st.alignment = { horizontal: 'center', vertical: 'top' };
    st.dataValidation = { type: 'list', allowBlank: false, formulae: [`"${[...STATUSES, 'Updated to working status'].join(',')}"`] };
  }
  ws.autoFilter = { from: 'A1', to: 'I1' };
  // summary
  const sum = wb.addWorksheet('Summary');
  sum.addRow(['Flexi BugHunter - MCP tool test']).font = { bold: true, size: 14 };
  sum.addRow(['Account', s.account]); sum.addRow(['Connectors', s.connectors.join(', ')]); sum.addRow(['Started', new Date(s.at).toLocaleString()]); sum.addRow(['Finished', s.finishedAt ? new Date(s.finishedAt).toLocaleString() : s.state]);
  sum.addRow(['Tool calls', String(s.calls.length)]); sum.addRow([]);
  for (const st of STATUSES) { const n = s.rows.filter((r) => r.status === st).length; if (n) { const rr = sum.addRow([st, n]); rr.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[st][0] } }; rr.getCell(1).font = { color: { argb: FILL[st][1] }, bold: true }; } }
  sum.getColumn(1).width = 22; sum.getColumn(2).width = 40;
  // calls (evidence)
  const cw = wb.addWorksheet('Calls (evidence)');
  cw.columns = [{ header: 'Time', key: 't', width: 20 }, { header: 'Feature', key: 'f', width: 8 }, { header: 'Connector', key: 'c', width: 12 }, { header: 'Tool', key: 'tool', width: 28 }, { header: 'Arguments', key: 'a', width: 50 }, { header: 'OK', key: 'ok', width: 6 }, { header: 'ms', key: 'ms', width: 7 }, { header: 'Response (start) / refusal', key: 'r', width: 90 }];
  cw.getRow(1).font = { bold: true };
  for (const c of s.calls) cw.addRow({ t: new Date(c.at).toLocaleString(), f: c.feature || '', c: c.connector, tool: c.tool, a: JSON.stringify(c.args).slice(0, 500), ok: c.refused ? 'refused' : c.ok ? 'yes' : 'no', ms: c.ms, r: c.refused ? `REFUSED: ${c.refused}` : c.excerpt }).alignment = { vertical: 'top', wrapText: true };
  // created test data
  const dw = wb.addWorksheet('Created test data');
  dw.columns = [{ header: 'Connector', key: 'c', width: 12 }, { header: 'Created by', key: 't', width: 28 }, { header: 'Name', key: 'n', width: 40 }, { header: 'Ids', key: 'i', width: 50 }];
  dw.getRow(1).font = { bold: true };
  for (const x of s.created) dw.addRow({ c: x.connector, t: x.tool, n: x.name, i: x.ids.join(', ') });
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  const out = path.join(DIR(), `${s.id}.xlsx`); fs.writeFileSync(out, buffer);
  return { file: out, buffer };
}

// ---------- CLI ----------
if (process.argv[1] && /toolsuite\.mts$/.test(process.argv[1])) {
  const argv = process.argv.slice(2); const arg = (n: string) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
  const log = (x: string) => console.log(x);
  (async () => {
    let s: Suite | null = arg('resume') ? loadSuite(String(arg('resume'))) : null;
    if (!s) {
      const f = arg('file'); if (!f) throw new Error('--file <features.txt> (one feature per line) or --resume <suite id>');
      s = await planSuite(fs.readFileSync(f, 'utf8').split(/\r?\n/), { account: arg('account'), connectors: arg('connectors')?.split(','), prefix: arg('prefix') }, log);
      console.log(`planned ${s.rows.length} features (${s.rows.filter((r) => r.status === 'No tool').length} without a tool) - suite ${s.id}`);
    }
    if (!argv.includes('--plan-only')) s = await runSuite(s.id, log);
    const x = await suiteXlsx(s.id);
    console.log(`\nREPORT: ${x.file}`);
    for (const st of STATUSES) { const n = s.rows.filter((r) => r.status === st).length; if (n) console.log(`  ${st}: ${n}`); }
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
