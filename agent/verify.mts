/**
 * BACKEND VERIFICATION through MCP - after a UI run, check the backend agrees with what the UI showed.
 *
 *   npm run agent:verify -- --run <id>       (default: the latest run)
 *
 * Playwright already drove the UI; this only READS the backend with the FlexiFunnels / FlexiMembership MCP tools
 * (plans in agent/mcp/plans.mts). Two ways to run:
 *   - client mode: FF_MCP_URL + FF_MCP_TOKEN in .env -> the checks run right here
 *   - agent mode (default): writes agent-reports/mcp-state/<id>.request.md; in Claude Code (MCP connectors signed in)
 *     run /mcp-verify <id> and Claude does the calls and saves agent-reports/mcp-state/<id>.json
 * The result file is picked up by agent:triage (a backend mismatch makes a draft bug "MCP Issues").
 */
import fs from 'node:fs';
import { args, reportPath, ROOT } from './lib/env.mts';
import { loadIndex, loadRun, loadLog, titleOf } from './lib/runs.mts';
import { factsFromRun, verifyPlan } from './mcp/plans.mts';
import { McpClient, clientConfigured, type Server } from './mcp/client.mts';

const a = args();
const id = typeof a.run === 'string' ? a.run : loadIndex()[0]?.id;
const rec = id ? loadRun(id) : null;
if (!rec) { console.error(id ? `Run "${id}" is not in the history.` : 'No runs yet.'); process.exit(1); }
const facts = factsFromRun(rec, loadLog(rec.id));
const { checks, notPossible } = verifyPlan(rec, facts);

const header = [`# Backend check (MCP): ${titleOf(rec.script)}`, '', `**Run:** \`${rec.id}\` (${rec.status}, profile ${rec.profile})  `,
  `**Facts from the run:** ${[facts.orderId && `order ${facts.orderId}`, facts.productId && `product id ${facts.productId}`, facts.amount && `${facts.amount} ${facts.currency || ''}`, facts.project && `project "${facts.project}"`,
    facts.courses.length && `courses ${facts.courses.map((c) => `"${c}"`).join(', ')}`, facts.communities.length && `communities ${facts.communities.map((c) => `"${c}"`).join(', ')}`,
    facts.products.length && `products ${facts.products.map((c) => `"${c}"`).join(', ')}`].filter(Boolean).join(' · ') || 'nothing the backend could be asked about'}`, ''];
const notPossibleMd = notPossible.length ? ['## Cannot be checked through MCP', '', ...notPossible.map((n) => `- ${n.what}: ${n.why}`), ''] : [];

if (!checks.length) {
  const md = [...header, 'No backend checks apply to this run.', '', ...notPossibleMd].join('\n');
  fs.writeFileSync(reportPath('mcp-state', `${rec.id}.md`), md); console.log(md); process.exit(0);
}

const servers = [...new Set(checks.map((c) => c.server))] as Server[];
if (servers.every((s) => clientConfigured(s))) {
  // ---------- client mode: run the checks here ----------
  const clients = new Map(servers.map((s) => [s, new McpClient(s)]));
  const cache = new Map<string, string>();
  const results = [];
  for (const c of checks) {
    const key = `${c.server}:${c.tool}:${JSON.stringify(c.args)}`;
    try {
      if (!cache.has(key)) cache.set(key, await clients.get(c.server)!.call(c.tool, c.args));
      const answer = cache.get(key)!;
      const missing = c.expect.filter((e) => !answer.includes(e));
      results.push({ ...c, status: missing.length === 0 ? 'ok' : missing.length === c.expect.length ? 'missing' : 'mismatch', detail: missing.length ? `not found in ${c.tool}: ${missing.join(', ')}` : 'found' });
    } catch (e) { results.push({ ...c, status: 'error', detail: (e as Error).message.slice(0, 200) }); }
  }
  const state = { run: rec.id, mode: 'client', at: new Date().toISOString(), facts, results, notPossible };
  fs.writeFileSync(reportPath('mcp-state', `${rec.id}.json`), JSON.stringify(state, null, 2));
  const icon = (s: string) => (s === 'ok' ? '✅' : s === 'error' ? '⚠️' : '❌');
  const md = [...header, '## Checks', '', ...results.map((r) => `- ${icon(r.status)} ${r.what} - ${r.status}: ${r.detail}`), '', ...notPossibleMd].join('\n');
  fs.writeFileSync(reportPath('mcp-state', `${rec.id}.md`), md); console.log(md);
} else {
  // ---------- agent mode: write the request for Claude (Claude Code with the MCP connectors signed in) ----------
  // the account the run used: the connector must be signed in to the same one, or "missing" would be a false alarm
  const accountFile = rec.profile === 'test' ? 'affiliate-accounts.json' : rec.profile === 'whitelabel' ? 'whitelabel-account.json' : 'my-details.json';
  let expectedAccountEmail = '';
  try { const j = JSON.parse(fs.readFileSync(`${ROOT}/${accountFile}`, 'utf8')); expectedAccountEmail = String((rec.profile === 'test' ? j.vendor?.email : rec.profile === 'whitelabel' ? j.email : j.loginEmail) || ''); } catch { /* not set */ }
  const request = { run: rec.id, flow: rec.script, profile: rec.profile, expectedAccountEmail, facts, checks, notPossible,
    resultFile: `agent-reports/mcp-state/${rec.id}.json`,
    resultShape: { run: rec.id, mode: 'agent', at: 'ISO time', results: [{ id: 'check id', what: '...', tool: '...', status: 'ok|missing|mismatch|error', detail: 'what was found' }], notPossible } };
  fs.writeFileSync(reportPath('mcp-state', `${rec.id}.request.json`), JSON.stringify(request, null, 2));
  const md = [...header, '## Checks to run (agent mode)', '', ...checks.map((c) => `- [ ] ${c.what} - \`${c.server}\` tool \`${c.tool}\`, expect: ${c.expect.map((e) => `"${e}"`).join(', ')}`), '', ...notPossibleMd,
    '## How to run them', '', `No MCP address/token in .env, so the checks run through Claude: in Claude Code (FlexiFunnels connector signed in) type \`/mcp-verify ${rec.id}\`.`,
    `Claude calls the tools read-only and saves \`agent-reports/mcp-state/${rec.id}.json\` - agent:triage then uses it.`, ''].join('\n');
  fs.writeFileSync(reportPath('mcp-state', `${rec.id}.request.md`), md); console.log(md + `\nSaved: agent-reports/mcp-state/${rec.id}.request.md (+ .request.json)`);
}
