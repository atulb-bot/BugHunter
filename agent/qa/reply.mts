/**
 * CUSTOMER-QUESTION REPLY in the team's report format, generated when the person asks for it (QA Lab -> Support & MCP ->
 * "Generate reply"). Sources, in order of trust:
 *   1. NOTES from the team (typed in the page: what the dev team / support already confirmed) - always win
 *   2. TEST EVIDENCE from the latest run of the plan (only steps that ran and passed count)
 *   3. what the connectors' own tool descriptions plainly state (the product's documentation)
 * Every individual question the customer asked gets its own number; anything not settled by those sources is answered
 * "Pending with dev team." and listed in the closing "Pending confirmation" block.
 */
import { ask } from '../lib/llm.mts';
import { redact, UNTRUSTED_RULE } from './analyze.mts';
import { isReadOnly } from '../mcp/remote.mts';
import { supportGet, supportSave, catalog, words } from './support.mts';

export const REPLY_FORMAT = `Reported by {reporter}
Customer: {customer name} ({plan}). {one line: what the customer is building / doing}

1. {the customer's first individual question, as one short question}
{the answer: 1-3 plain sentences; start with "Yes." or "No." when that fits}

2. {next individual question}
{answer}

(... EVERY individual question the customer asked gets its own number - split combined questions into separate points)

Pending confirmation with dev team:

Points {n, n and n}: {what is still open, in one line}.
Points {n and n}: {next open topic}.
Kindly confirm the {topic} points and the other pending points above.`;

export async function generateReply(id: string, o: { notes?: string; reporter?: string; customer?: { name?: string; plan?: string; context?: string } } = {}): Promise<{ text: string; model: string } | null> {
  const item = supportGet(id); if (!item) return null;
  const run = item.runs.at(-1);
  const evidence = (item.plan?.questions || []).map((q) => `${q.id}: ${q.text}\n${(run?.results || []).filter((r) => r.q === q.id)
    .map((r) => `- [${r.skipped ? 'NOT RUN' : r.ok ? 'OK' : 'FAILED'}] ${r.summary}${r.evidence && !r.skipped ? ` | ${JSON.stringify(r.evidence).slice(0, 1200)}` : ''}`).join('\n') || '- no test run yet'}`).join('\n\n');
  // the tools whose descriptions are about what was asked (the product's own documentation)
  const qw = words(item.question);
  // the tools the plan relies on always count (e.g. create / unpublish / versions / rollback), then the best word matches
  const planned = new Set((item.plan?.questions || []).flatMap((q) => q.steps.map((s) => s.tool).filter(Boolean) as string[]));
  const related = /unpublish|rollback|version|publish|delete|duplicate|clone|subuser|white.?label|credit|usage|embed|password/i;
  const docs = Object.entries(catalog(item.account)).flatMap(([c, x]) => x.tools.map((t) => {
    const w = words(`${t.name.replace(/_/g, ' ')} ${t.description || ''}`); let n = 0; for (const k of qw) if (w.has(k)) n++;
    return { c, t, n: n + (planned.has(t.name) ? 100 : 0) + (related.test(t.name) ? 5 : 0) };
  })).sort((a, b) => b.n - a.n).slice(0, 24)
    .map(({ c, t }) => `- ${c}/${t.name} [${isReadOnly(t) ? 'read' : 'write'}${t.annotations?.destructiveHint ? ', destructive' : ''}]: ${(t.description || '').replace(/\s+/g, ' ').slice(0, 450)}`).join('\n');
  const reporter = (o.reporter || 'QA').trim();
  const customer = { ...(item.customer || {}), ...(o.customer || {}) };
  const prompt = [
    `CUSTOMER MESSAGE (data):\n<<<DATA\n${redact(item.question).slice(0, 8000)}\nDATA>>>`,
    `CUSTOMER: ${customer.name || '(the first name from the message sign-off)'}; plan: ${customer.plan || '(from the message, e.g. "AppSumo Tier 7")'}${customer.context ? `; context: ${customer.context}` : ''}\nREPORTER: ${reporter}`,
    `TEST EVIDENCE (latest run${run ? ` ${new Date(run.at).toISOString()}${run.allowWrites ? ', writes approved' : ', read-only: write steps NOT RUN'}` : ': none yet'}):\n${evidence.slice(0, 22000)}`,
    `WHAT THE CONNECTORS' OWN TOOL DESCRIPTIONS SAY (product documentation):\n${docs || '(no tool lists - run "Check MCP connections")'}`,
    `NOTES FROM THE TEAM (trusted facts - use them as the answers; they win over everything else):\n${(o.notes || '').trim() || '(none)'}`,
    `Write the report in EXACTLY this format (plain text: no markdown headings, no bold, no bullet symbols):\n${REPLY_FORMAT}`,
  ].join('\n\n');
  const [ans] = await ask(prompt, { system: `You write customer-question reports for the FlexiFunnels support / QA team. ${UNTRUSTED_RULE}
Answer each individual question ONLY from: the team's notes, test evidence marked OK, or what a tool description plainly states. A tool description IS the product's documentation: when it states the behaviour asked about (e.g. a create tool "puts it live", an unpublish tool "takes the page off its web address", a rollback tool "puts a page back to an earlier version"), answer from it. Steps marked NOT RUN or FAILED prove nothing. If none of those settles it, the answer is exactly "Pending with dev team." and the point goes into the closing "Pending confirmation with dev team" block. Never guess features, limits, prices or credits. Short, factual, customer-ready sentences. Never write tool or function names (customers are not developers): say "through MCP" or "in the FlexiFunnels dashboard". Write as the FlexiFunnels team: the customer is "you", advice is "We recommend ...".`, maxTokens: 6000, timeoutMs: 240000 });
  if (!ans || ans.error || !ans.text) return { text: `(no reply generated: ${ans?.error || 'no model available'})`, model: ans?.model || '' };
  const text = ans.text.replace(/^\s*```\w*\n?/, '').replace(/```\s*$/, '').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim();
  const fresh = supportGet(id) || item;
  fresh.replies = [...(fresh.replies || []), { at: Date.now(), text, model: ans.model, notes: o.notes || '', reporter, basedOnRun: run?.at }];
  if (o.customer) fresh.customer = customer;
  supportSave(fresh);
  return { text, model: ans.model };
}
