/**
 * TEST DATA through MCP - create what a flow needs before it runs; list it afterwards for cleanup.
 *
 *   npm run agent:setup -- --list                 the plans (agent/mcp/plans.mts)
 *   npm run agent:setup -- --plan project         create the data (Test account only)
 *   npm run agent:teardown                        what was created + how it gets removed
 *
 * WRITES ARE GUARDED: only the profile in AGENT_WRITE_PROFILE (default "test" = the Test account) may be changed, and
 * the MCP connection must be signed in to that same account (its email is compared before anything is created).
 * Every name starts with "QA MCP <time>" so the existing cleanup flow finds it: the MCP servers have NO delete tools,
 * so teardown = npm run maint:cleanup-find (lists) -> maint:cleanup-delete (deletes in the UI, after you confirm).
 * Client mode (FF_MCP_URL + FF_MCP_TOKEN) runs it here; otherwise a request file for /mcp-setup in Claude Code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { args, reportPath, ROOT, REPORTS_DIR, stamp } from './lib/env.mts';
import { SETUP_PLANS } from './mcp/plans.mts';
import { McpClient, clientConfigured, type Server } from './mcp/client.mts';

const a = args();
const CREATED = path.join(REPORTS_DIR, 'mcp-state', 'created.json');
const readCreated = (): { at: string; plan: string; what: string; server: string; tool: string; output?: unknown }[] => { try { return JSON.parse(fs.readFileSync(CREATED, 'utf8')); } catch { return []; } };

// ---------- teardown ----------
if (a.teardown || process.argv[1].endsWith('teardown')) {
  const items = readCreated();
  console.log(items.length ? `Created through MCP (${items.length}):\n${items.map((i) => `- ${i.at.slice(0, 16)} ${i.plan}: ${i.what}`).join('\n')}` : 'Nothing was created through MCP.');
  console.log('\nThe FlexiFunnels MCP has no delete tools. Every item is named "QA MCP ...", so:\n  npm run maint:cleanup-find     lists all test data (including these)\n  npm run maint:cleanup-delete   deletes it in the UI after you confirm (CLEANUP_CONFIRM=DELETE)');
  process.exit(0);
}

if (a.list || !a.plan) {
  console.log('Setup plans (npm run agent:setup -- --plan <id>):\n' + SETUP_PLANS.map((p) => `  ${p.id.padEnd(8)} ${p.title}  [for: ${p.forFlows.join(', ')}]`).join('\n'));
  process.exit(0);
}
const plan = SETUP_PLANS.find((p) => p.id === a.plan);
if (!plan) { console.error(`No plan "${a.plan}". Plans: ${SETUP_PLANS.map((p) => p.id).join(', ')}`); process.exit(1); }

// ---------- the write guard ----------
const writeProfile = (process.env.AGENT_WRITE_PROFILE || 'test').toLowerCase();
const accountFile = writeProfile === 'test' ? 'affiliate-accounts.json' : writeProfile === 'whitelabel' ? 'whitelabel-account.json' : 'my-details.json';
let expectedEmail = '';
try {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, accountFile), 'utf8'));
  expectedEmail = String((writeProfile === 'test' ? j.vendor?.email : writeProfile === 'whitelabel' ? j.email : j.loginEmail) || '').trim();
} catch { /* missing file */ }
if (!expectedEmail) { console.error(`The ${writeProfile} account's login is not set (${accountFile}) - set it on the dashboard first. Nothing was created.`); process.exit(1); }
if (writeProfile === 'user') console.warn('⚠️  AGENT_WRITE_PROFILE=user: test data will be created on YOUR OWN account.');

const name = `QA MCP ${stamp().slice(5, 16).replace('T', ' ')}`;
const steps = plan.steps(name);
const servers = [...new Set(steps.map((s) => s.server))] as Server[];

if (servers.every((s) => clientConfigured(s))) {
  // ---------- client mode ----------
  const ff = new McpClient('flexifunnels');
  const account = await ff.call('get_account_settings', {}).catch((e) => `ERROR ${(e as Error).message}`);
  if (!account.toLowerCase().includes(expectedEmail.toLowerCase())) {
    console.error(`The MCP connection is NOT signed in to the ${writeProfile} account (${expectedEmail}) - nothing was created.`); process.exit(1);
  }
  const outputs: Record<string, string> = {};
  const created = readCreated();
  for (const s of steps) {
    try {
      const answer = await new McpClient(s.server).call(s.tool, s.args);
      if (s.output) outputs[s.output.env] = s.output.value;
      created.push({ at: new Date().toISOString(), plan: plan.id, what: s.what, server: s.server, tool: s.tool, output: answer.slice(0, 300) });
      console.log(`✅ ${s.what}`);
    } catch (e) { console.error(`❌ ${s.what}: ${(e as Error).message}`); break; }
  }
  fs.mkdirSync(path.dirname(CREATED), { recursive: true });
  fs.writeFileSync(CREATED, JSON.stringify(created, null, 2));
  fs.writeFileSync(reportPath('mcp-state', `fixture-${plan.id}.json`), JSON.stringify({ plan: plan.id, name, outputs, at: new Date().toISOString() }, null, 2));
  console.log(`\nFor the flow: ${Object.entries(outputs).map(([k, v]) => `${k}="${v}"`).join(' ') || '(no outputs)'}  - dashboard field or env var.`);
} else {
  // ---------- agent mode ----------
  const request = { plan: plan.id, title: plan.title, name, writeProfile, expectedAccountEmail: expectedEmail, steps,
    rules: ['First call get_account_settings: continue ONLY if it is the expectedAccountEmail account; otherwise stop and create nothing.',
      'Create exactly these items with these names (they start with "QA MCP" so the cleanup flow can remove them). Nothing else.',
      'Tool argument names may differ from the ones shown: read each tool\'s input schema and map the values.'],
    resultFile: `agent-reports/mcp-state/fixture-${plan.id}.json`, createdLog: 'agent-reports/mcp-state/created.json' };
  fs.writeFileSync(reportPath('mcp-state', `setup-${plan.id}.request.json`), JSON.stringify(request, null, 2));
  console.log(`Setup "${plan.title}" (writes, ${writeProfile} account ${expectedEmail.replace(/^(.).*(@.*)$/, '$1***$2')}):\n${steps.map((s) => `  - ${s.what}  [${s.server} ${s.tool}]`).join('\n')}`);
  console.log(`\nNo MCP address/token in .env -> run it through Claude: in Claude Code (FlexiFunnels connector signed in to that account) type  /mcp-setup ${plan.id}`);
  console.log(`Saved: agent-reports/mcp-state/setup-${plan.id}.request.json`);
}
