import { spawnSync } from 'child_process';
import * as path from 'path';
import { lastBuyer } from './stripe-checkout';

/**
 * Optional "was it really saved?" check at the end of a flow, through the FlexiFunnels MCP (agent/qa/backendcheck.mts,
 * read-only). OFF unless BACKEND_CHECK=1, so normal runs are unchanged. A problem is logged as ">>> CHECK ❌" and only
 * FAILS the test with BACKEND_CHECK=strict.
 */
const MODE = process.env.BACKEND_CHECK || '';
/** mcp-accounts.json account: BACKEND_CHECK_ACCOUNT, else 'test' on the Test profile; other profiles are skipped */
const account = () => process.env.BACKEND_CHECK_ACCOUNT || (process.env.FF_ACCOUNT === 'test' ? 'test' : '');

function run(args: string[]): void {
  if (!MODE || MODE === '0' || MODE === 'off') return;
  if (!account()) { console.log('>>> CHECK ⚠️ FlexiFunnels backend: skipped - set BACKEND_CHECK_ACCOUNT for this profile'); return; }
  const cli = path.resolve(__dirname, '..', 'agent', 'qa', 'backendcheck.mts');
  const r = spawnSync(process.execPath, [cli, ...args, '--account', account()], { encoding: 'utf8', timeout: 180000 });
  const line = (r.stdout || r.stderr || 'no answer').trim().split('\n').pop();
  const mark = r.status === 0 ? '✅' : r.status === 1 ? '❌' : '⚠️';
  console.log(`>>> CHECK ${mark} FlexiFunnels backend: ${line}`);
  if (MODE === 'strict' && r.status === 1) throw new Error(`APP BUG (backend): ${line}`);
}

/** the opt-in lead is saved exactly once on the form page */
export function checkLeadSaved(email: string, formPageUrl: string): void { run(['--lead', email, '--page', formPageUrl]); }

/** the last buyer of this run has a completed order */
export function checkOrderSaved(email = lastBuyer?.email): void {
  if (!email) { if (MODE) console.log('>>> CHECK ⚠️ FlexiFunnels backend: no buyer recorded in this run'); return; }
  run(['--order', email]);
}
