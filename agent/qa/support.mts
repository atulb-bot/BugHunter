/**
 * SUPPORT QUESTION -> TEST PLAN -> RUN -> EVIDENCE-BASED ANSWER
 * Paste a customer question (e.g. "does an MCP custom HTML page go live at once? can platform scripts read my checkbox
 * data?"). The AI splits it into separate questions and writes, for each, a test plan in a FIXED step language (no code):
 *   mcp_tools     what a connector offers (tool names + descriptions, matching a pattern)        read
 *   mcp_call      call a connector tool (read tools run; write tools only when the run is approved) read / WRITE
 *   http_get      fetch a page (FlexiFunnels domains, or pages this test created)                 read
 *   check_html    assertions on fetched HTML: contains / not_contains / regex / meta_robots      read
 *   list_scripts  the scripts on a fetched page (+ known trackers: pixel, gtag, CAPI, consent...)  read
 *   browser_probe open a page in a browser, tick checkboxes, type a unique marker into text areas,
 *                 record every outgoing request (does the marker leave the browser?), localStorage, clipboard,
 *                 <dialog> support, console errors                                                 read
 *   note          something only FlexiFunnels staff can answer (licensing, billing...)              -
 * Values from earlier steps are used with {{name.path}} (e.g. {{page.url}}). Each step's result is evidence; the answer
 * is drafted ONLY from that evidence and says what still needs a human answer.
 * Safety: the question is untrusted (redacted, wrapped); write tools never run without approval; cleanup steps (unpublish /
 * delete what the test created) run at the end of an approved run even when a step failed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ask, parseJson } from '../lib/llm.mts';
import { QA_DIR, newId } from './store.mts';
import { redact, UNTRUSTED_RULE } from './analyze.mts';
import { mcpConfig, type Account } from '../mcp/oauth.mts';
import { RemoteMcp, isReadOnly, type Tool } from '../mcp/remote.mts';
import { TOOLS_DIR } from '../mcp/check.mts';
import { writeGuard, fixArgs, idKeys, CREATE } from './toolsuite.mts';
import { learnedText } from './learn.mts';
import { guideFor } from '../lib/guides.mts';

export interface Step { do: 'mcp_tools' | 'mcp_call' | 'http_get' | 'check_html' | 'list_scripts' | 'browser_probe' | 'note'; label?: string; connector?: string; tool?: string; args?: Record<string, unknown>;
  match?: string; url?: string; from?: string; save?: string; expect?: { type: 'contains' | 'not_contains' | 'regex' | 'meta_robots'; value: string }[]; actions?: string[]; text?: string; cleanup?: boolean; write?: boolean }
export interface PlannedQuestion { id: string; text: string; category: string; testable: boolean; scenario: string; expected: string; steps: Step[]; needsWrite: boolean; humanOnly?: string }
export interface StepResult { i: number; q: string; step: Step; ok: boolean; skipped?: string; ms: number; summary: string; evidence?: unknown }
export interface SupportItem { id: string; at: number; title: string; question: string; account: string; plan?: { questions: PlannedQuestion[]; model: string; warnings: string[] }; runs: { at: number; allowWrites: boolean; results: StepResult[]; answer?: string; answerModel?: string; created: string[] }[];
  customer?: { name?: string; plan?: string; context?: string }; replies?: { at: number; text: string; model: string; notes: string; reporter: string; basedOnRun?: number }[] }

const DIR = () => path.join(QA_DIR, 'support');
const file = (id: string) => path.join(DIR(), `${id.replace(/[^\w-]/g, '')}.json`);
export const supportList = (): SupportItem[] => { try { return fs.readdirSync(DIR()).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(DIR(), f), 'utf8'))).sort((a, b) => b.at - a.at); } catch { return []; } };
export const supportGet = (id: string): SupportItem | null => { try { return JSON.parse(fs.readFileSync(file(id), 'utf8')); } catch { return null; } };
export const supportSave = (s: SupportItem) => save(s);
const save = (s: SupportItem) => { fs.mkdirSync(DIR(), { recursive: true }); fs.writeFileSync(file(s.id), JSON.stringify(s, null, 1)); };
export const supportDelete = (id: string) => fs.rmSync(file(id), { force: true });

/** connector tool catalogs from the last connection check (qa-data/mcp/tools/<connector>-<account>.json) */
export function catalog(account: string): Record<string, { tools: Tool[]; instructions: string }> {
  const out: Record<string, { tools: Tool[]; instructions: string }> = {};
  for (const c of mcpConfig().connectors) { try { const j = JSON.parse(fs.readFileSync(path.join(TOOLS_DIR(), `${c.id}-${account}.json`), 'utf8')); out[c.id] = { tools: j.tools || [], instructions: j.instructions || '' }; } catch { /* not checked yet */ } }
  return out;
}
export const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) || []);
/** the tools most related to the question (by shared words in name + description), compact for the prompt */
function relevantTools(cat: ReturnType<typeof catalog>, question: string, perConnector = 28): string {
  const q = words(question);
  return Object.entries(cat).map(([id, c]) => {
    const scored = c.tools.map((t) => { const w = words(`${t.name.replace(/_/g, ' ')} ${t.description || ''}`); let n = 0; for (const x of q) if (w.has(x)) n++; return { t, n }; }).sort((a, b) => b.n - a.n).slice(0, perConnector);
    return `CONNECTOR ${id} (${c.tools.length} tools; server instructions: ${c.instructions.replace(/\s+/g, ' ').slice(0, 500)}):\n${scored.map(({ t }) => `- ${t.name} [${isReadOnly(t) ? 'read' : 'WRITE'}] ${(t.description || '').replace(/\s+/g, ' ').slice(0, 260)} | args: ${Object.keys(t.inputSchema?.properties || {}).slice(0, 10).join(', ')}${t.inputSchema?.required?.length ? ` (required: ${t.inputSchema.required.join(', ')})` : ''}`).join('\n')}`;
  }).join('\n\n');
}

const STEP_SPEC = `Steps (JSON objects) you may use - nothing else:
{"do":"mcp_tools","connector":"<id>","match":"<regex on tool name/description>","label":""}  -> what the connector offers (evidence from tool descriptions)
{"do":"mcp_call","connector":"<id>","tool":"<exact tool name>","args":{...},"save":"<name>","label":""}  -> call a tool; WRITE tools only run if the person approves; mark undo steps with "cleanup":true (they run at the end)
{"do":"http_get","url":"<https url or {{name.path}}>","save":"<name>"}  -> fetch a page (status, headers incl. X-Robots-Tag, HTML)
{"do":"check_html","from":"<saved name>","expect":[{"type":"contains|not_contains|regex|meta_robots","value":"..."}]}
{"do":"list_scripts","from":"<saved name>","save":"<name>"}  -> scripts on the page, known trackers detected
{"do":"browser_probe","url":"<url or {{name.path}}>","actions":["check_all","type_textareas","click:<visible text>"],"save":"<name>"}  -> does typed / ticked data leave the browser? localStorage, clipboard, <dialog>, console errors
{"do":"note","text":"<what only FlexiFunnels staff can answer, e.g. licensing, billing>"}
Use {{name.field}} to reuse saved results (e.g. {{page.url}} after saving a create result as "page"; look at the tool description for the field names).`;

/** Question -> plan (AI), validated by code. */
export async function planSupport(question: string, account?: string): Promise<SupportItem> {
  const cfg = mcpConfig(); const acc = cfg.accounts.find((a) => a.id === account) || cfg.accounts[0];
  const cat = catalog(acc?.id || '');
  const item: SupportItem = { id: newId('SUP'), at: Date.now(), title: question.replace(/\s+/g, ' ').trim().slice(0, 90), question, account: acc?.id || '', runs: [] };
  const warnings: string[] = [];
  if (!Object.keys(cat).length) warnings.push('No connector tool lists yet - run "Check MCP connections" first so plans can use real tools.');
  const system = `You are a senior QA engineer at FlexiFunnels turning a CUSTOMER QUESTION into tests that produce evidence. ${UNTRUSTED_RULE}
Split the message into its separate questions. For each: can a test answer it (MCP tool calls, fetching / probing a live page), or only FlexiFunnels staff (pricing, licensing, roadmap)? Write the shortest plan that produces real evidence.
Rules: use only tools listed below (exact names, real argument names). Prefer read tools; a WRITE step is fine when it is the only way to prove the answer (e.g. create a TEST page named "QA BH support test - delete me"), and then ALWAYS add a cleanup step (unpublish / delete) with "cleanup": true. Change / publish / unpublish / delete steps may ONLY target what this plan creates (the code refuses anything else); emails must be @example.com. Never touch customer data, never pay, never send emails. Test HTML must be tiny and contain <meta name="robots" content="noindex,nofollow">, a checkbox, a textarea, a <dialog> and a button using the Clipboard API when the question is about those.
Evidence recipes (use the ones that fit):
- "Does it go live / is it public?" -> create ONE test page (WRITE, save as "test_page") -> http_get {{test_page.url}} (status 200 = public).
- "Can I take it down / unpublish / remove it?" -> the unpublish (or delete) tool on that page, then http_get the same URL again: mark BOTH steps "cleanup": true (they run last, in order).
- "Is a meta tag / my code kept?" -> check_html on the fetched page (meta_robots / contains).
- "Which scripts are added? Can they read or send my visitors' data?" -> list_scripts on the fetched page AND browser_probe {{test_page.url}} with ["check_all","type_textareas"] (it reports whether typed / ticked data leaves the browser and to which hosts).
- "Does localStorage / clipboard / <dialog> / custom JS work?" -> browser_probe on the test page.
- "Versions / undo / restore?" -> the versions tool (read) on the test page, mcp_tools for rollback tools.
- "Credits / usage / limits?" -> mcp_tools matching credit|usage|balance|limit|quota, plus a note for staff.
- Plan permissions / tiers / white label -> mcp_tools for related tools, plus a note for staff.
Create the test page only ONCE (in the first question that needs it) and reuse {{test_page...}} in later questions.`;
  const fg = guideFor(question, { maxChars: 6000 });
  const prompt = `${relevantTools(cat, question)}\n\n${learnedText()}${fg ? `\n\n${fg}` : ''}\n\n${STEP_SPEC}\n\nCUSTOMER MESSAGE:\n<<<DATA\n${redact(question).slice(0, 8000)}\nDATA>>>\n\nAnswer JSON: {"questions":[{"id":"Q1","text":"the question in one line","category":"publishing|privacy|scripts|custom-code|versions|white-label|credits|other","testable":true,"scenario":"what the test does","expected":"what result answers it","steps":[...],"humanOnly":"what still needs a staff answer, or empty"}]}`;
  const [ans] = await ask(prompt, { system, json: true, maxTokens: 16000, timeoutMs: 300000 });
  // the model may answer {"questions":[...]} or just the list [...]
  const listOrObj = (t: string): { questions?: Record<string, unknown>[] } | null => {
    const s = t.replace(/```(?:json)?/gi, '').trim();
    if (s.startsWith('[')) { try { return { questions: JSON.parse(s.slice(0, s.lastIndexOf(']') + 1)) }; } catch { /* fall through */ } }
    return parseJson<{ questions?: Record<string, unknown>[] }>(s);
  };
  const parsed = ans && !ans.error ? listOrObj(ans.text) : null;
  if (process.env.QA_DEBUG) console.log('PLAN RAW', ans?.model, ans?.error, (ans?.text || '').length, JSON.stringify((ans?.text || '').slice(0, 300)), '...', JSON.stringify((ans?.text || '').slice(-300)));
  if (!parsed?.questions?.length) { warnings.push(`No plan: ${ans?.error || 'the model gave no usable answer'}`); item.plan = { questions: [], model: ans?.model || '', warnings }; save(item); return item; }
  const toolOf = (c?: string, t?: string) => (c && t ? cat[c]?.tools.find((x) => x.name === t) : undefined);
  const questions: PlannedQuestion[] = parsed.questions.slice(0, 20).map((q, qi) => {
    const steps: Step[] = (Array.isArray(q.steps) ? q.steps : []).slice(0, 15).map((s) => s as Step).filter((s) => s && typeof s === 'object' && ['mcp_tools', 'mcp_call', 'http_get', 'check_html', 'list_scripts', 'browser_probe', 'note'].includes(s.do));
    for (const s of steps) {
      if (s.do === 'mcp_call') {
        const t = toolOf(s.connector, s.tool);
        if (!t) { warnings.push(`Q${qi + 1}: tool ${s.connector}/${s.tool} does not exist - step will be skipped`); s.write = false; continue; }
        s.write = !isReadOnly(t);
      }
    }
    return { id: String(q.id || `Q${qi + 1}`), text: String(q.text || '').slice(0, 400), category: String(q.category || 'other'), testable: q.testable !== false && steps.some((s) => s.do !== 'note'),
      scenario: String(q.scenario || '').slice(0, 600), expected: String(q.expected || '').slice(0, 400), steps, needsWrite: steps.some((s) => s.write), humanOnly: String(q.humanOnly || '').slice(0, 400) || undefined };
  });
  item.plan = { questions, model: ans!.model, warnings };
  save(item); return item;
}

// ---------- running a plan ----------
const get = (vars: Record<string, unknown>, p: string): unknown => p.split('.').reduce((o: unknown, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), vars);
/** {{name.path}} -> value; also finds a URL anywhere in a saved result when asked for <name>.url and it is nested */
function fill(v: unknown, vars: Record<string, unknown>): unknown {
  if (typeof v === 'string') return v.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p) => { let x = get(vars, p); if (x === undefined && /\.url$/.test(p)) x = findUrl(get(vars, p.split('.')[0])); return x === undefined ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x); });
  if (Array.isArray(v)) return v.map((x) => fill(x, vars));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, vars)]));
  return v;
}
function findUrl(o: unknown): string | undefined {
  if (typeof o === 'string') return /^https?:\/\//.test(o) ? o : undefined;
  if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) if (/url|link|address/i.test(k) && typeof v === 'string' && /^https?:\/\//.test(v)) return v; for (const v of Object.values(o)) { const u = findUrl(v); if (u) return u; } }
  return undefined;
}
const TRACKERS: [string, RegExp][] = [['jQuery', /jquery/i], ['Meta Pixel', /fbevents|connect\.facebook\.net|fbq\(/i], ['Meta CAPI / server events', /capi|conversions?[-_]?api/i], ['Google tag / Analytics', /googletagmanager|gtag\(|google-analytics/i],
  ['Cookie consent', /cookie[-_ ]?consent|cookieconsent|consent\.js/i], ['FlexiFunnels checkout / forms', /ft-checkout|checkout\.js|ff-form|flexifunnels.*form/i], ['Stripe', /js\.stripe\.com/i], ['Hotjar / session replay', /hotjar|clarity\.ms|fullstory|logrocket/i]];

export async function runSupport(id: string, opts: { allowWrites: boolean; onProgress?: (done: number, total: number, note: string) => void }): Promise<SupportItem | null> {
  const item = supportGet(id); if (!item?.plan) return null;
  const cfg = mcpConfig(); const acc: Account | undefined = cfg.accounts.find((a) => a.id === item.account) || cfg.accounts[0];
  const clients = new Map<string, RemoteMcp>();
  const client = (c: string) => { if (!clients.has(c)) { const conn = cfg.connectors.find((x) => x.id === c); if (!conn || !acc) throw new Error(`connector ${c} / account not configured`); clients.set(c, new RemoteMcp(conn, acc)); } return clients.get(c)!; };
  const vars: Record<string, unknown> = {}; const results: StepResult[] = []; const created: string[] = [];
  const own = new Set<string>(); // ids of records this run created (the only ones a change / delete step may touch)
  const allowedHosts = new Set(['flexifunnels.com']);
  const hostOk = (u: string) => { try { const h = new URL(u).host; return [...allowedHosts].some((a) => h === a || h.endsWith(`.${a}`)) || created.some((c) => { try { return new URL(c).host === h; } catch { return false; } }); } catch { return false; } };
  const all = item.plan.questions.flatMap((q) => q.steps.map((s) => ({ q, s })));
  const ordered = [...all.filter((x) => !x.s.cleanup), ...all.filter((x) => x.s.cleanup)]; // undo steps last
  let n = 0;
  for (const { q, s } of ordered) {
    n++; opts.onProgress?.(n - 1, ordered.length, `${q.id}: ${s.label || s.do}${s.tool ? ` ${s.tool}` : ''}`);
    const t0 = Date.now(); const r: StepResult = { i: n, q: q.id, step: s, ok: false, ms: 0, summary: '' };
    try {
      if (s.do === 'note') { r.ok = true; r.summary = `needs a FlexiFunnels answer: ${s.text}`; }
      else if (s.do === 'mcp_tools') {
        const c = client(String(s.connector)); const tools = await c.tools(); const re = new RegExp(String(s.match || '.'), 'i');
        const hit = tools.filter((t) => re.test(`${t.name} ${t.description || ''}`));
        r.ok = true; r.summary = `${hit.length} of ${tools.length} tools match /${s.match}/: ${hit.slice(0, 12).map((t) => t.name).join(', ')}`;
        r.evidence = hit.slice(0, 12).map((t) => ({ name: t.name, readOnly: isReadOnly(t), destructive: !!t.annotations?.destructiveHint, description: (t.description || '').slice(0, 700) }));
      } else if (s.do === 'mcp_call') {
        if (s.write && !opts.allowWrites) { r.skipped = 'write step - run again with writes approved'; r.ok = true; r.summary = `skipped (writes not approved): ${s.connector}/${s.tool}`; }
        else {
          let args = fill(s.args || {}, vars) as Record<string, unknown>;
          // the same write rules as the MCP tool suite (in code): writes only on MCP_WRITE_ACCOUNTS, @example.com emails,
          // created things named "QA BH ...", change / delete / unpublish only ids THIS run created
          const tl = (await client(String(s.connector)).tools()).find((t) => t.name === s.tool);
          if (!tl) throw new Error(`tool ${s.connector}/${s.tool} does not exist on the connector`);
          const write = !isReadOnly(tl);
          if (write && !opts.allowWrites) { r.skipped = 'write step - run again with writes approved'; r.ok = true; r.summary = `skipped (writes not approved): ${s.connector}/${s.tool}`; r.ms = Date.now() - t0; results.push(r); continue; }
          if (write) {
            args = fixArgs(tl, args, 'support');
            const refused = writeGuard(acc?.id || '', own, tl, args, 'customer-question tests');
            if (refused) { r.ok = false; r.skipped = `REFUSED by BugHunter: ${refused}`; r.summary = r.skipped; r.ms = Date.now() - t0; results.push(r); continue; }
          }
          const out = await client(String(s.connector)).call(String(s.tool), args);
          let data: unknown = out.structured; if (data === undefined) { try { data = JSON.parse(out.text); } catch { data = out.text; } }
          if (write && !out.isError && CREATE.test(tl.name)) idKeys(data, tl.name).forEach((v) => own.add(v));
          if (s.save) vars[s.save] = data;
          const u = findUrl(data); if (s.write && u && !s.cleanup) created.push(u);
          r.ok = !out.isError; r.summary = `${s.connector}/${s.tool} -> ${out.isError ? 'tool error: ' : ''}${out.text.replace(/\s+/g, ' ').slice(0, 300)}`; r.evidence = typeof data === 'string' ? data.slice(0, 3000) : data;
        }
      } else if (s.do === 'http_get') {
        const url = String(fill(s.url || '', vars));
        if (!url || !hostOk(url)) { r.skipped = `URL not allowed or empty (${url || 'none'}) - only FlexiFunnels domains or pages this test created`; r.ok = false; r.summary = r.skipped; }
        else {
          const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Mozilla/5.0 (FlexiBugHunter QA)' } });
          const html = await res.text();
          const v = { url, status: res.status, finalUrl: res.url, xRobotsTag: res.headers.get('x-robots-tag') || '', contentType: res.headers.get('content-type') || '', html: html.slice(0, 400000) };
          if (s.save) vars[s.save] = v;
          r.ok = res.status < 500; r.summary = `GET ${url} -> HTTP ${res.status}${res.url !== url ? ` (ended at ${res.url})` : ''}${v.xRobotsTag ? `, X-Robots-Tag: ${v.xRobotsTag}` : ''}, ${html.length} bytes`;
          r.evidence = { status: res.status, finalUrl: res.url, xRobotsTag: v.xRobotsTag, title: (/<title>([^<]*)/i.exec(html) || [])[1] || '', bodyStart: html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400) };
        }
      } else if (s.do === 'check_html') {
        const v = vars[String(s.from)] as { html?: string; xRobotsTag?: string } | undefined; const html = v?.html || '';
        if (!html) { r.skipped = `nothing was fetched as "${s.from}" (an earlier step did not run)`; r.summary = r.skipped; }
        else {
          const robots = (/<meta[^>]+name=["']robots["'][^>]*content=["']([^"']+)["']/i.exec(html) || /<meta[^>]+content=["']([^"']+)["'][^>]*name=["']robots["']/i.exec(html) || [])[1] || '';
          const checks = (s.expect || []).map((e) => {
            const ok = e.type === 'contains' ? html.includes(e.value) : e.type === 'not_contains' ? !html.includes(e.value) : e.type === 'regex' ? new RegExp(e.value, 'i').test(html) : robots.replace(/\s/g, '').toLowerCase().includes(String(e.value).replace(/\s/g, '').toLowerCase());
            return { ...e, ok };
          });
          r.ok = checks.every((c) => c.ok); r.summary = `${checks.filter((c) => c.ok).length}/${checks.length} checks passed; robots meta: "${robots || 'none'}"${v?.xRobotsTag ? `; X-Robots-Tag "${v.xRobotsTag}"` : ''}`; r.evidence = { checks, robotsMeta: robots, xRobotsTag: v?.xRobotsTag || '' };
        }
      } else if (s.do === 'list_scripts') {
        const v = vars[String(s.from)] as { html?: string } | undefined; const html = v?.html || '';
        if (!html) { r.ok = false; r.skipped = `nothing was fetched as "${s.from}" (an earlier step did not run)`; r.summary = r.skipped; r.ms = Date.now() - t0; results.push(r); continue; }
        const srcs = [...html.matchAll(/<script[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1]);
        const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
        const found = TRACKERS.filter(([, re]) => srcs.some((x) => re.test(x)) || inline.some((x) => re.test(x))).map(([n]) => n);
        const out = { external: srcs, inlineCount: inline.length, detected: found };
        if (s.save) vars[s.save] = out;
        r.ok = true; r.summary = `${srcs.length} external + ${inline.length} inline scripts; detected: ${found.join(', ') || 'none of the known trackers'}`; r.evidence = out;
      } else if (s.do === 'browser_probe') {
        const url = String(fill(s.url || '', vars));
        if (!url || !hostOk(url)) { r.skipped = `URL not allowed or empty (${url || 'none'})`; r.summary = r.skipped; }
        else { const ev = await browserProbe(url, s.actions || ['check_all', 'type_textareas']); if (s.save) vars[s.save] = ev; r.ok = ev.loaded; r.evidence = ev;
          r.summary = `${ev.loaded ? 'loaded' : 'did not load'}; ${ev.checkboxes} checkbox(es) ticked, ${ev.textareas} text area(s) typed; marker left the browser in ${ev.markerLeaks.length} request(s)${ev.markerLeaks.length ? ` (${ev.markerLeaks.map((x) => x.host).join(', ')})` : ''}; ${ev.requestsAfterInteraction} request(s) after interacting (hosts: ${ev.hostsAfterInteraction.join(', ') || 'none'}); localStorage keys: ${ev.localStorageKeys.join(', ') || 'none'}; <dialog> ${ev.dialogSupported ? 'supported' : 'NOT supported'}; clipboard ${ev.clipboard}; console errors ${ev.consoleErrors.length}`; }
      }
    } catch (e) { r.ok = false; r.summary = `error: ${(e as Error).message.slice(0, 300)}`; }
    r.ms = Date.now() - t0; results.push(r);
  }
  const run = { at: Date.now(), allowWrites: opts.allowWrites, results, created } as SupportItem['runs'][number];
  // (the customer reply is generated on demand: reply.mts generateReply)
  opts.onProgress?.(ordered.length, ordered.length, 'done');
  const fresh = supportGet(id) || item; fresh.runs.push(run); save(fresh);
  return fresh;
}

/** A page in a real browser: interact, and watch whether typed / ticked data leaves the browser. */
export async function browserProbe(url: string, actions: string[]) {
  const { chromium } = await import('@playwright/test');
  const marker = `QAMARK${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const reqs: { url: string; method: string; post: string; at: number }[] = []; const consoleErrors: string[] = [];
  page.on('request', (rq) => reqs.push({ url: rq.url(), method: rq.method(), post: (rq.postData() || '').slice(0, 20000), at: Date.now() }));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  const out = { url, marker, loaded: false, status: 0, checkboxes: 0, textareas: 0, requestsTotal: 0, requestsAfterInteraction: 0, hostsAfterInteraction: [] as string[], markerLeaks: [] as { host: string; method: string; where: string }[],
    thirdPartyHosts: [] as string[], localStorageKeys: [] as string[], markerInLocalStorage: false, dialogSupported: false, clipboard: 'not tried', consoleErrors };
  try {
    const res = await page.goto(url, { waitUntil: 'load', timeout: 45000 }); out.status = res?.status() || 0; out.loaded = !!res && res.status() < 400;
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    const before = Date.now();
    if (actions.includes('check_all')) { const boxes = page.locator('input[type="checkbox"]'); out.checkboxes = await boxes.count(); for (let i = 0; i < Math.min(out.checkboxes, 50); i++) await boxes.nth(i).check({ timeout: 3000, force: true }).catch(() => {}); }
    if (actions.includes('type_textareas')) { const tas = page.locator('textarea, input[type="text"]:not([name*="email" i])'); out.textareas = await tas.count(); for (let i = 0; i < Math.min(out.textareas, 20); i++) await tas.nth(i).fill(`${marker} private note`, { timeout: 3000 }).catch(() => {}); }
    for (const a of actions.filter((x) => x.startsWith('click:'))) { await page.getByText(a.slice(6), { exact: false }).first().click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(800); }
    await page.waitForTimeout(6000); // give any tracker time to send
    const pageHost = new URL(page.url()).host;
    out.requestsTotal = reqs.length;
    const after = reqs.filter((r) => r.at >= before); out.requestsAfterInteraction = after.length;
    out.hostsAfterInteraction = [...new Set(after.map((r) => { try { return new URL(r.url).host; } catch { return '?'; } }))];
    out.thirdPartyHosts = [...new Set(reqs.map((r) => { try { return new URL(r.url).host; } catch { return ''; } }).filter((h) => h && h !== pageHost))];
    out.markerLeaks = reqs.filter((r) => r.url.includes(marker) || r.post.includes(marker) || decodeURIComponent(r.post).includes(marker)).map((r) => ({ host: new URL(r.url).host, method: r.method, where: r.url.includes(marker) ? 'url' : 'body' }));
    const ls = await page.evaluate(() => { const o: Record<string, string> = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; o[k] = (localStorage.getItem(k) || '').slice(0, 500); } return o; }).catch(() => ({} as Record<string, string>));
    out.localStorageKeys = Object.keys(ls); out.markerInLocalStorage = Object.values(ls).some((v) => v.includes(marker));
    out.dialogSupported = await page.evaluate(() => typeof (window as unknown as { HTMLDialogElement?: unknown }).HTMLDialogElement === 'function' && !!document.createElement('dialog').showModal).catch(() => false);
    out.clipboard = await page.evaluate(async () => { try { await navigator.clipboard.writeText('qa-clipboard-check'); return (await navigator.clipboard.readText()) === 'qa-clipboard-check' ? 'works' : 'write ok, read differs'; } catch (e) { return `blocked: ${(e as Error).message}`; } }).catch(() => 'error');
  } finally { await b.close(); }
  return out;
}
