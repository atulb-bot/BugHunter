/**
 * One way for every agent tool to ask a model: Claude (Anthropic SDK, paid), Gemini (Google, free tier) and/or
 * Ollama (local, free).
 *
 *   AGENT_LLM=auto    the first that is set up: Claude (ANTHROPIC_API_KEY) -> Gemini (GEMINI_API_KEY) -> Ollama  (default)
 *   AGENT_LLM=claude | gemini | ollama   only that one
 *   AGENT_LLM=both    ask every one that is set up, keep all answers (compare them in the report)
 *   AGENT_LLM=off     no model: the tools use their built-in rules only
 *
 * Claude: model AGENT_CLAUDE_MODEL (default claude-opus-5-5), effort per call. Server-side refusal fallbacks are on
 * (fallbacks: "default"), so a declined request is retried on a fallback model inside the same call.
 * Gemini: GEMINI_API_KEY (free key from Google AI Studio), GEMINI_MODEL (default gemini-flash-latest), plain REST - no package.
 * Ollama: OLLAMA_URL (default http://127.0.0.1:11434), OLLAMA_MODEL (default: a qwen2.5 model if installed, else the first).
 */
import type Anthropic from '@anthropic-ai/sdk';
/** the Claude SDK is loaded only when Claude is used (it takes long to load the first time) */
let Sdk: typeof Anthropic | null = null;
export const loadClaudeSdk = async () => (Sdk ??= (await import('@anthropic-ai/sdk')).default);
import fs from 'node:fs';
import path from 'node:path';
import { REPORTS_DIR } from './env.mts';

export type Provider = 'claude' | 'gemini' | 'ollama' | 'ergo';
export const GEMINI_MODEL = () => process.env.GEMINI_MODEL || 'gemini-flash-latest';
export const hasGeminiKey = () => !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
const geminiKey = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';

/** Free-tier Flash models tried in turn when one is busy ("high demand" / rate limit). */
const GEMINI_FALLBACKS = ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite'];
/** The fast model chat starts with (answers in ~1 s); GEMINI_CHAT_MODEL overrides. */
const GEMINI_FAST = () => process.env.GEMINI_CHAT_MODEL || 'gemini-flash-lite-latest';
type GeminiResult = { content?: { role: string; parts: Record<string, unknown>[] }; finishReason?: string; error?: string; model: string; busy?: boolean };

/** Model health, kept across restarts: the model that answered last (reused so a turn stays on one model) and models
 *  that were busy / hung recently (skipped for 10 minutes instead of waiting on them again). */
const HEALTH_FILE = path.join(REPORTS_DIR, 'gemini-health.json');
const health: { sticky?: { model: string; until: number }; cool: Record<string, number> } = (() => { try { return { cool: {}, ...JSON.parse(fs.readFileSync(HEALTH_FILE, 'utf8')) }; } catch { return { cool: {} }; } })();
const saveHealth = () => { try { fs.mkdirSync(REPORTS_DIR, { recursive: true }); fs.writeFileSync(HEALTH_FILE, JSON.stringify(health)); } catch { /* not important */ } };
const cooled = (m: string) => (health.cool[m] || 0) > Date.now();
function markOk(model: string) { health.sticky = { model, until: Date.now() + 30 * 60000 }; delete health.cool[model]; saveHealth(); }
function markBusy(model: string) { health.cool[model] = Date.now() + 10 * 60000; if (health.sticky?.model === model) delete health.sticky; saveHealth(); }

async function geminiOnce(model: string, body: Record<string, unknown>, timeoutMs: number, outer?: AbortSignal): Promise<GeminiResult> {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), timeoutMs);
  const stop = () => c.abort(); outer?.addEventListener('abort', stop);
  // Gemini 2.5 models think by default and the thinking counts against maxOutputTokens: a modest budget keeps room for the answer
  const gc = body.generationConfig as Record<string, unknown> | undefined;
  if (/gemini-2\.5/i.test(model) && gc && !gc.thinkingConfig) body = { ...body, generationConfig: { ...gc, thinkingConfig: { thinkingBudget: Number(process.env.GEMINI_THINKING_BUDGET) || 1024 } } };
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', signal: c.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey() }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})) as { candidates?: { content?: { role: string; parts: Record<string, unknown>[] }; finishReason?: string }[]; error?: { message?: string; status?: string } };
    if (!r.ok || j.error) {
      const busy = [429, 500, 503, 504].includes(r.status) || (r.status === 404 && /no longer available|not found/i.test(j.error?.message || ''));
      return { error: `Gemini ${r.status}: ${j.error?.message || j.error?.status || 'error'}`.slice(0, 300), model, busy };
    }
    const cand = j.candidates?.[0];
    return { content: cand?.content, finishReason: cand?.finishReason, model };
  } catch (e) { return { error: (e as Error).name === 'AbortError' ? (outer?.aborted ? 'cancelled (another model answered first)' : 'Gemini timed out') : (e as Error).message, model, busy: !outer?.aborted }; }
  finally { clearTimeout(t); outer?.removeEventListener('abort', stop); }
}

/** One Gemini generateContent call (REST). `contents` / `tools` in Gemini's own shape. Returns the first candidate.
 *  Busy / hung models are skipped for 10 minutes (remembered across restarts) and the next free Flash model is used.
 *  fast (chat): starts with the fast model, waits at most 15 s per model, and when the first model has not answered
 *  after `hedgeMs` it also asks the next one - whichever answers first wins (a hung free-tier model no longer costs 30 s). */
export async function geminiGenerate(body: Record<string, unknown>, timeoutMs = 120000, opts: { fast?: boolean; hedgeMs?: number } = {}): Promise<GeminiResult> {
  const sticky = health.sticky && health.sticky.until > Date.now() ? health.sticky.model : '';
  const base = opts.fast ? [sticky, GEMINI_FAST(), GEMINI_MODEL(), ...GEMINI_FALLBACKS] : [sticky, GEMINI_MODEL(), ...GEMINI_FALLBACKS];
  const all = base.filter((m, i, a) => m && a.indexOf(m) === i);
  if (!hasGeminiKey()) return { error: 'no GEMINI_API_KEY in .env (free key: aistudio.google.com)', model: all[0] };
  const order = all.filter((m) => !cooled(m)).length ? all.filter((m) => !cooled(m)) : all; // all cooled: try them anyway
  const perTry = opts.fast ? 15000 : 30000;
  const end = Date.now() + timeoutMs; let last: GeminiResult = { error: 'Gemini: no answer', model: order[0] };
  let i = 0;
  while (i < order.length && end - Date.now() > 3000) {
    // hedged pair (fast mode): the next model joins if the current one is slow; the first good answer wins
    const pair = opts.fast ? order.slice(i, i + 2) : [order[i]];
    const ctl = new AbortController();
    const attempt = (m: string, delay: number) => new Promise<GeminiResult>((resolve) => {
      const go = () => (ctl.signal.aborted ? resolve({ error: 'cancelled', model: m }) : geminiOnce(m, body, Math.min(end - Date.now(), perTry), ctl.signal).then(resolve));
      if (delay) { const t = setTimeout(go, delay); ctl.signal.addEventListener('abort', () => { clearTimeout(t); resolve({ error: 'cancelled', model: m }); }); } else go();
    });
    const tries = pair.map((m, k) => attempt(m, k ? (opts.hedgeMs ?? 4000) : 0).then((r) => { if (!r.error) { ctl.abort(); } return r; }));
    // first success wins (the others are cancelled through ctl); null when every try failed
    const winner = await Promise.any(tries.map((p) => p.then((r) => (r.error ? Promise.reject(r) : r)))).catch(() => null);
    const results = await Promise.all(tries);
    for (const r of results) if (r.error && r.busy) markBusy(r.model);
    if (winner) { markOk(winner.model); return winner; }
    last = results.find((r) => r.error && r.error !== 'cancelled') || results[0];
    if (results.some((r) => r.error && !r.busy && r.error !== 'cancelled' && !/cancelled/.test(r.error))) return last; // bad key / bad request: another model will not help
    i += pair.length;
  }
  return { ...last, error: `${last.error} (all free Gemini models are busy right now - try again in a minute, or pick Ollama)` };
}
export interface AskOptions {
  system?: string;
  /** JSON answers: Ollama is put in JSON mode; Claude is told to answer with JSON only. Parse with parseJson(). */
  json?: boolean;
  /** Claude effort: low (simple), medium, high (code generation / careful analysis). */
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  maxTokens?: number;
  /** time limit (ms): Ollama (default 240 s), Gemini (180 s) and Claude (120 s) */
  timeoutMs?: number;
  /** ask only this provider (e.g. a follow-up to the one that wrote the first answer) */
  only?: Provider;
}
export interface Answer { provider: Provider; model: string; text: string; error?: string }

const CLAUDE_MODEL = () => process.env.AGENT_CLAUDE_MODEL || 'claude-opus-5-5';
const OLLAMA_URL = () => process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const hasClaudeKey = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

/** Ollama context window (tokens): the chat's system prompt + tools + context need far more than Ollama's small default. */
export const OLLAMA_NUM_CTX = () => Number(process.env.OLLAMA_NUM_CTX) || 32768;
const ollamaToolsCache = new Map<string, boolean>();
/** Does this Ollama model support tool calls? (/api/show "capabilities"; an Ollama too old to say is assumed yes). Cached per model. */
export async function ollamaSupportsTools(model: string): Promise<boolean> {
  if (ollamaToolsCache.has(model)) return ollamaToolsCache.get(model)!;
  let ok = true;
  try {
    const r = await fetch(`${OLLAMA_URL()}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }), signal: AbortSignal.timeout(5000) });
    const j = await r.json() as { capabilities?: string[] };
    if (r.ok && Array.isArray(j.capabilities)) ok = j.capabilities.includes('tools');
    if (r.ok) ollamaToolsCache.set(model, ok); // a failed lookup is asked again next time
  } catch { /* unknown: try with tools */ }
  return ok;
}

let ollamaModelCache: string | null | undefined;
/** The Ollama model to use, or null when Ollama is not running / has no model. */
export async function ollamaModel(): Promise<string | null> {
  if (ollamaModelCache) return ollamaModelCache; // only a FOUND model is remembered: Ollama started later is picked up
  try {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 2500);
    const tags = await (await fetch(`${OLLAMA_URL()}/api/tags`, { signal: c.signal })).json() as { models?: { name: string }[] };
    clearTimeout(t);
    const names = (tags.models || []).map((m) => m.name);
    ollamaModelCache = process.env.OLLAMA_MODEL || names.find((m) => /qwen2\.5/.test(m)) || names[0] || null;
  } catch { ollamaModelCache = null; }
  return ollamaModelCache;
}

/** Which providers this run will use (in order). */
export async function providers(): Promise<Provider[]> {
  const mode = (process.env.AGENT_LLM || 'auto').toLowerCase();
  if (mode === 'off') return [];
  if (mode === 'claude') return ['claude'];
  if (mode === 'gemini') return ['gemini'];
  if (mode === 'ergo') return ['ergo']; // coarena.ai (ERGO_* in .env) - only when chosen, never in auto
  if (mode === 'ollama') return (await ollamaModel()) ? ['ollama'] : [];
  if (mode === 'both') return [...(hasClaudeKey() ? ['claude' as const] : []), ...(hasGeminiKey() ? ['gemini' as const] : []), ...((await ollamaModel()) ? ['ollama' as const] : [])];
  // auto: the first one that is set up - Claude (paid) -> Gemini (free tier) -> Ollama (local), else Claude anyway (an `ant auth login` profile may exist)
  if (hasClaudeKey()) return ['claude'];
  if (hasGeminiKey()) return ['gemini'];
  if (await ollamaModel()) return ['ollama'];
  return ['claude'];
}

let client: Anthropic | null = null, ergoClient: Anthropic | null = null;
/** Ergo (coarena.ai, Anthropic-compatible): the plain Messages API with its own key - see agent/chat/agent.mts. */
async function askErgo(prompt: string, o: AskOptions): Promise<Answer> {
  const model = process.env.ERGO_MODEL || 'ergo-1-0';
  if (!process.env.ERGO_BASE_URL || !process.env.ERGO_AUTH_TOKEN) return { provider: 'ergo', model, text: '', error: 'Ergo needs ERGO_BASE_URL and ERGO_AUTH_TOKEN in .env' };
  try {
    const A = await loadClaudeSdk(); ergoClient ??= new A({ baseURL: process.env.ERGO_BASE_URL, authToken: process.env.ERGO_AUTH_TOKEN, apiKey: null });
    const system = [o.system, o.json ? 'Answer with one JSON object only - no prose before or after it, no code fences.' : ''].filter(Boolean).join(String.fromCharCode(10, 10));
    const r = await ergoClient.messages.create({ model, max_tokens: o.maxTokens ?? 8000, ...(system ? { system } : {}), messages: [{ role: 'user', content: prompt }] }, { timeout: o.timeoutMs ?? 120000 });
    const text = r.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    return { provider: 'ergo', model: r.model || model, text, ...(r.stop_reason === 'max_tokens' ? { error: 'answer cut off (max_tokens)' } : {}) };
  } catch (e) {
    const st = (e as { status?: number }).status;
    return { provider: 'ergo', model, text: '', error: st === 401 ? 'Ergo key not valid (ERGO_AUTH_TOKEN in .env)' : String((e as Error).message).split(String.fromCharCode(10))[0] };
  }
}
async function askClaude(prompt: string, o: AskOptions): Promise<Answer> {
  const model = CLAUDE_MODEL();
  try {
    const A = await loadClaudeSdk(); client ??= new A(); // credentials from ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / an `ant auth login` profile
    const system = [o.system, o.json ? 'Answer with one JSON object only - no prose before or after it, no code fences.' : ''].filter(Boolean).join('\n\n');
    const response = await client.beta.messages.create({
      model,
      max_tokens: o.maxTokens ?? 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // a declined request is re-run on a fallback model inside the same call
      output_config: { effort: o.effort ?? 'medium' },
      // the system prompt is the same across calls of one tool (QA cases, analysis...): cached
      ...(system ? { system: [{ type: 'text' as const, text: system, cache_control: { type: 'ephemeral' as const } }] } : {}),
      messages: [{ role: 'user', content: prompt }],
    }, { timeout: o.timeoutMs ?? 120000 });
    if (response.stop_reason === 'refusal') {
      return { provider: 'claude', model: response.model, text: '', error: `declined (${response.stop_details?.category ?? 'no category'})` };
    }
    const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    return { provider: 'claude', model: response.model, text, ...(response.stop_reason === 'max_tokens' ? { error: 'answer cut off (max_tokens)' } : {}) };
  } catch (e) {
    let why = (e as Error).message;
    const A = Sdk; if (A && e instanceof A.AuthenticationError) why = 'no valid Claude credentials (set ANTHROPIC_API_KEY in .env, or run `ant auth login`)';
    else if (A && e instanceof A.RateLimitError) why = 'Claude rate limit - try again later';
    else if (A && e instanceof A.APIError) why = `Claude API error ${e.status}: ${e.message}`;
    return { provider: 'claude', model, text: '', error: why.split('\n')[0] };
  }
}

async function askGemini(prompt: string, o: AskOptions): Promise<Answer> {
  const system = [o.system, o.json ? 'Answer with one JSON object only - no prose before or after it, no code fences.' : ''].filter(Boolean).join('\n\n');
  const r = await geminiGenerate({
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: o.maxTokens ?? 8192, ...(o.json ? { responseMimeType: 'application/json' } : {}) },
  }, o.timeoutMs ?? 180000);
  if (r.error) return { provider: 'gemini', model: r.model, text: '', error: r.error };
  const text = (r.content?.parts || []).map((p) => (typeof p.text === 'string' && !p.thought ? p.text : '')).join('').trim();
  return { provider: 'gemini', model: r.model, text, ...(r.finishReason === 'MAX_TOKENS' ? { error: 'answer cut off (max tokens)' } : !text ? { error: `no text (${r.finishReason || 'empty'})` } : {}) };
}

async function askOllama(prompt: string, o: AskOptions): Promise<Answer> {
  const model = (await ollamaModel()) || 'none';
  if (model === 'none') return { provider: 'ollama', model, text: '', error: 'Ollama is not running (or has no model)' };
  try {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), o.timeoutMs ?? 240000);
    const r = await (await fetch(`${OLLAMA_URL()}/api/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: c.signal,
      body: JSON.stringify({ model, system: o.system, prompt, stream: false, ...(o.json ? { format: 'json' } : {}), options: { temperature: 0.2, num_ctx: OLLAMA_NUM_CTX() } }),
    })).json() as { response?: string; error?: string };
    clearTimeout(t);
    if (r.error) return { provider: 'ollama', model, text: '', error: r.error };
    return { provider: 'ollama', model, text: String(r.response || '').trim() };
  } catch (e) {
    return { provider: 'ollama', model, text: '', error: (e as Error).name === 'AbortError' ? 'Ollama timed out' : (e as Error).message };
  }
}

/** Ask every configured provider (AGENT_LLM). Returns one answer per provider; an empty list means "no model". */
export async function ask(prompt: string, o: AskOptions = {}): Promise<Answer[]> {
  const list = o.only ? [o.only] : await providers();
  return Promise.all(list.map((p) => (p === 'claude' ? askClaude(prompt, o) : p === 'gemini' ? askGemini(prompt, o) : p === 'ergo' ? askErgo(prompt, o) : askOllama(prompt, o))));
}

/** First JSON object in a model answer (tolerates code fences / text around it). */
export function parseJson<T = Record<string, unknown>>(text: string): T | null {
  const s = text.replace(/```(?:json)?/gi, '');
  const start = s.indexOf('{'), end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(s.slice(start, end + 1)) as T; } catch { return null; }
}

export const describeAnswer = (a: Answer) => `${a.provider === 'claude' ? 'Claude' : a.provider === 'gemini' ? 'Gemini' : a.provider === 'ergo' ? 'Ergo' : 'Ollama'} (${a.model})${a.error ? ` - ${a.error}` : ''}`;
