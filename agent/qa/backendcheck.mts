/**
 * BACKEND CHECK (read-only): did FlexiFunnels really RECORD what a test did? Looks it up through the FlexiFunnels MCP
 * (connector "flexiagent") instead of trusting the Thank You page.
 *   node agent/qa/backendcheck.mts --lead <email> --page <form page url> [--account test]
 *       -> the lead is in the page's leads exactly ONCE (0 = not saved, 2+ = duplicate)
 *   node agent/qa/backendcheck.mts --order <buyer email> [--status completed] [--account test]
 *       -> the buyer has an order with that status; prints amount / currency / product
 *   npm run check:backend -- --lead qa+x@example.com --page https://...
 * Only the two read tools below can be called (allow-list). Exit code 0 = as expected, 1 = problem, 2 = could not check.
 */
import { mcpConfig } from '../mcp/oauth.mts';
import { RemoteMcp } from '../mcp/remote.mts';

const ALLOWED = new Set(['get_page_subscribers', 'get_orders']);
const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] || '' : ''; };
const mask = (e: string) => e.replace(/^(.{3}).*(@.*)$/, '$1***$2');

async function main(): Promise<number> {
  const cfg = mcpConfig();
  const conn = cfg.connectors.find((c) => c.id === 'flexiagent');
  const acc = cfg.accounts.find((a) => a.id === (arg('account') || 'test'));
  if (!conn || !acc) { console.log(`could not check: connector flexiagent / account ${arg('account') || 'test'} not set up in mcp-accounts.json`); return 2; }
  const mcp = new RemoteMcp(conn, acc);
  const call = async (name: string, a: Record<string, unknown>) => {
    if (!ALLOWED.has(name)) throw new Error(`${name} is not an allowed read tool`);
    const r = await mcp.call(name, a);
    if (r.isError) throw new Error(r.text.slice(0, 200));
    return (r.structured ?? JSON.parse(r.text || '{}')) as Record<string, unknown>;
  };
  const rows = (o: Record<string, unknown>): Record<string, unknown>[] => {
    for (const k of ['subscribers', 'leads', 'orders', 'data', 'items', 'rows']) if (Array.isArray(o[k])) return o[k] as Record<string, unknown>[];
    return Array.isArray(o) ? o as Record<string, unknown>[] : [];
  };

  const lead = arg('lead'), order = arg('order');
  if (lead) {
    const page = arg('page');
    if (!page) { console.log('could not check: --page <form page url> is needed with --lead'); return 2; }
    let found: Record<string, unknown>[] = [];
    for (let i = 0; i < 6; i++) { // leads can take a few seconds to land
      found = rows(await call('get_page_subscribers', { step_url: page, search: lead, sync_latest: true, per_page: 100 }))
        .filter((r) => String(r.email || r.customer_email || r.subscriber_email || r.Email || '').toLowerCase() === lead.toLowerCase());
      if (found.length) break;
      await new Promise((r) => setTimeout(r, 10000));
    }
    const ok = found.length === 1;
    console.log(`lead ${mask(lead)}: saved ${found.length}x on the page ${ok ? '(as expected)' : found.length ? '(DUPLICATE)' : '(NOT SAVED)'}`);
    return ok ? 0 : 1;
  }
  if (order) {
    const status = arg('status') || 'completed';
    const list = rows(await call('get_orders', { email: order, status, per_page: 20 }));
    if (!list.length) { console.log(`order for ${mask(order)}: none with status ${status}`); return 1; }
    const o = list[0];
    console.log(`order for ${mask(order)}: ${list.length} ${status}; newest ${o.price ?? o.amount ?? o.total ?? '?'} ${o.currency ?? ''} ${o.product_name ?? o.product ?? ''}`.trim());
    return 0;
  }
  console.log('usage: --lead <email> --page <url>  |  --order <email> [--status completed]');
  return 2;
}

main().then((c) => process.exit(c), (e) => { console.log(`could not check: ${(e as Error).message.slice(0, 200)}`); process.exit(2); });
