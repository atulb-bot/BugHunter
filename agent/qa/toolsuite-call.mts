/**
 * The ONLY command Claude Code may run while it tests a tool suite (agent/qa/toolsuite.mts, engine "claudecode").
 * Same guards as the Gemini tester: QA BH names, @example.com emails, changes / deletes only on ids this run created.
 *   node agent/qa/toolsuite-call.mts <suite> call <connector> <tool> '<json args>' [feature id]
 *   node agent/qa/toolsuite-call.mts <suite> schema <connector> <tool>
 *   node agent/qa/toolsuite-call.mts <suite> record <feature id> "<status>" "<note>" [tool]
 */
import { loadSuite, saveSuite, suiteCtx, suiteCall, suiteSchema, suiteRecord } from './toolsuite.mts';

const [, , id, cmd, ...rest] = process.argv;
const s = id ? loadSuite(id) : null;
if (!s) { console.log(`no suite "${id}"`); process.exit(1); }
const x = suiteCtx(s);
let out = '';
if (cmd === 'call') {
  const [conn, tool, json, feature] = rest;
  if (!conn || !tool) out = 'usage: call <connector> <tool> \'<json args>\' [feature id]';
  else out = await suiteCall(x, conn, tool, json || '{}', feature || '');
} else if (cmd === 'schema') {
  out = suiteSchema(x, rest[0] || '', rest[1] || '');
} else if (cmd === 'record') {
  const [fid, status, note, tool] = rest;
  out = suiteRecord(x, fid || '', status || '', note || '', tool);
} else out = 'commands: call | schema | record';
// another call may have written the suite meanwhile: merge our new calls / created items / recorded rows into the latest file
const latest = loadSuite(s.id)!;
const known = new Set(latest.calls.map((c) => `${c.at}|${c.tool}`));
for (const c of s.calls) if (!known.has(`${c.at}|${c.tool}`)) latest.calls.push(c);
const knownC = new Set(latest.created.map((c) => c.ids.join(',')));
for (const c of s.created) if (!knownC.has(c.ids.join(','))) latest.created.push(c);
if (cmd === 'record') { const r = s.rows.find((v) => v.id === rest[0]); const l = latest.rows.find((v) => v.id === rest[0]); if (r && l) Object.assign(l, r); }
saveSuite(latest);
console.log(out);
