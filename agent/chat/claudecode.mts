/**
 * CLAUDE CODE (this PC) inside BugHunter - the local `claude` CLI, headless (`claude -p`), signed in with the admin's own
 * Claude Code account (no API key). Admin edition only: the team build has no agent/ folder.
 *
 *  ask   = answers in the chat. READ-ONLY: Read / Grep / Glob + a few safe commands (git status/diff, tsc, test --list).
 *          A code change is only PROPOSED (marker line PROPOSE_CHANGES:), a live test only PROPOSED (PROPOSE_RUN:).
 *  apply = after the person clicks "Apply changes": the same Claude Code session (resumed) may edit files in this
 *          project - never tests/imported/, never commits, never runs tests on the live app - and checks its work with
 *          `npx tsc --noEmit` + `npx playwright test --list`.
 * Every call has a time limit and is killed (whole process tree) when it runs over.
 */
import { spawn, spawnSync } from 'node:child_process';
import { ROOT } from '../lib/env.mts';

export const CC_MODEL = () => process.env.AGENT_CLAUDECODE_MODEL || 'opus';
const CC_FALLBACK = () => process.env.AGENT_CLAUDECODE_FALLBACK || 'sonnet';
const CC_BIN = () => process.env.CLAUDE_CODE_BIN || 'claude';

let versionCache: { at: number; v: string | null } | null = null;
/** The installed Claude Code version, or null when the CLI is not there. */
export function claudeCodeVersion(): string | null {
  if (versionCache && Date.now() - versionCache.at < 60000) return versionCache.v;
  let v: string | null = null;
  try { const r = spawnSync(CC_BIN(), ['--version'], { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] }); if (r.status === 0) v = (r.stdout || '').trim().split(/\s+/)[0] || 'installed'; } catch { v = null; }
  versionCache = { at: Date.now(), v };
  return v;
}

const SAFE_BASH = ['Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(npx tsc:*)', 'Bash(npx playwright test --list:*)', 'Bash(npm run agent:review:*)'];
const READ_TOOLS = ['Read', 'Grep', 'Glob', ...SAFE_BASH];
/** BugHunter may only write into its OWN area: tests/saved/ (its tests, listed under "BugHunter tests" on the dashboard) and
 *  generated/ (drafts). The main suite (pages/, utils/, tests/*, config/, dashboard/, agent/ ...) is never changed by BugHunter:
 *  a fix for a main-suite test becomes a NEW test in tests/saved/. Enforced by the allow-list + dontAsk (anything else is refused). */
export const BH_WRITABLE = ['tests/saved/', 'generated/'];
const EDIT_TOOLS = [...READ_TOOLS, ...BH_WRITABLE.flatMap((d) => [`Edit(${d}**)`, `Write(${d}**)`, `MultiEdit(${d}**)`])];
/** personal / secret files (CLAUDE.md "never commit or share"): Claude Code may not read, search or change them in any mode.
 *  Read(...) deny rules also apply to Grep and Glob. */
const PRIVATE = ['./my-details.json', './affiliate-accounts.json', './product-setup.json', './whitelabel-account.json', './mcp-accounts.json', './notify-email.json',
  './edition.json', './.env', './.env.*', './dashboard/.auth/**', './dashboard/team-sync.json', './dashboard/subscriptions.json', './qa-data/**', './state/**', './created_accounts.csv'];
const PRIVATE_DENY = PRIVATE.flatMap((p) => [`Read(${p})`, `Edit(${p})`, `Write(${p})`]);
const NEVER = ['Edit(tests/imported/**)', 'Write(tests/imported/**)', 'MultiEdit(tests/imported/**)', 'Bash(git commit:*)', 'Bash(git push:*)', 'Bash(git reset:*)', 'Bash(git checkout:*)', 'WebFetch', 'WebSearch', ...PRIVATE_DENY];
// anything else (npm run, npx playwright test without --list = a live run) is not on the allowed list, so headless Claude Code refuses it

export const BRIDGE_RULES = `You are running INSIDE "Flexi BugHunter", the chat of this project's QA dashboard (the person types in a web page,
not a terminal). Follow CLAUDE.md. Answer in short, plain sentences with markdown; name files as path:line.
Commands run in the project folder already: never prefix them with "cd ... &&" (such commands are refused).
SPEED: answer straight away when the question does not need the code (results and runs in the context below, which flow to
run, general questions, greetings). Open files only for code questions (a failing test, a page object, a new spec).
RIGHT NOW YOU MAY ONLY READ: you have Read / Grep / Glob and a few safe commands (git status/diff/log, npx tsc, npx playwright test --list).
- When code should change (fix a failing test, update a page object, write a new spec...), first read what you need, then explain
  exactly what you would change (files and why, a short diff sketch is fine) and END the answer with ONE line:
  PROPOSE_CHANGES: <one-line summary of the change>
  The dashboard shows an "Apply changes" card; when the person clicks it you continue in this same session with edit rights.
- Never run tests against the live FlexiFunnels app yourself. When a run would help, END the answer with ONE line:
  PROPOSE_RUN: <npm script name, e.g. affiliate:regular>   (add " --resume" to continue a failed run from its stuck step, " --account test|user|whitelabel" for its account)
  (the person clicks Run in the dashboard; the run's result comes back to you as a message).
- BugHunter NEVER changes the main test suite (pages/, utils/, config/, tests/ outside tests/saved/, dashboard/, agent/). A new test,
  or a fixed / changed version of an existing test, is written as a NEW file in tests/saved/<name>.spec.ts (it may import the page
  objects and helpers but not change them; put any changed helper code inside the new spec). Say so in the proposal.
- Never commit, never touch tests/imported/, never print or copy logins / keys from the git-ignored settings files.
- "Bug test / review / check what we did": follow the BUG TESTER + STRATEGIST procedure in agent/lib/bugtester.mts - step back,
  run \`npm run agent:review\` (automatic checkpoints, read-only), read git diff, check each claim two ways (self-consistency),
  report findings by severity with file:line and what is still untested; live proof = PROPOSE_RUN of the changed flow and of the
  base flow it shares code with. Never mark anything passed that did not run.`;

export const APPLY_PROMPT = `The person clicked "Apply changes": make exactly the change you proposed above, nothing more.
Rules: edit only files in this project; never tests/imported/; never commit; never run tests on the live app.
Generated specs go to generated/, never tests/ (unless the proposal was to change an existing test).
When done, check your work: run \`npx tsc --noEmit\` (ignore the known errors in tests/free-trial-flow.spec.ts) and
\`npx playwright test --list\`, fix what you broke, then answer with: what you changed (file:line), the check results,
and what the person should run to verify it (an npm script name).`;

export interface CcResult { text: string; sessionId: string; isError: boolean; denials: string[]; model: string; turns: number; seconds: number; tools: string[] }

/** Runs Claude Code once. onProgress gets short lines ("reading pages/X.ts", "editing ...") while it works. */
export function runClaudeCode(opts: { prompt: string; mode: 'ask' | 'apply'; resume?: string; timeoutMs?: number; onProgress?: (s: string) => void; maxTurns?: number; model?: string; tools?: string[]; system?: string }): Promise<CcResult> {
  const t0 = Date.now();
  const args = ['-p', opts.prompt, '--output-format', 'stream-json', '--verbose', '--model', opts.model || CC_MODEL(), '--fallback-model', CC_FALLBACK(),
    '--max-turns', String(opts.maxTurns ?? (opts.mode === 'apply' ? 60 : 30)), '--append-system-prompt', opts.system || BRIDGE_RULES];
  if (opts.resume) args.push('--resume', opts.resume);
  if (opts.mode === 'apply') args.push('--permission-mode', 'dontAsk', '--allowedTools', ...EDIT_TOOLS);
  else args.push('--permission-mode', 'dontAsk', '--allowedTools', ...(opts.tools || READ_TOOLS));
  args.push('--disallowedTools', ...NEVER, ...(opts.mode === 'ask' ? ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] : []), ...(opts.tools ? ['Read', 'Grep', 'Glob'] : []));

  return new Promise((resolve) => {
    const p = spawn(CC_BIN(), args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'bughunter' }, windowsHide: true });
    const res: CcResult = { text: '', sessionId: opts.resume || '', isError: false, denials: [], model: CC_MODEL(), turns: 0, seconds: 0, tools: [] };
    let buf = '', err = '', done = false, lastText = '';
    const finish = (extra?: Partial<CcResult>) => {
      if (done) return; done = true; clearTimeout(timer);
      Object.assign(res, extra || {}); res.seconds = Math.round((Date.now() - t0) / 1000);
      if (!res.text) res.text = lastText || (err.trim() ? `Claude Code stopped: ${err.trim().split('\n').slice(-3).join(' ')}` : 'Claude Code gave no answer.');
      resolve(res);
    };
    const kill = () => { try { if (process.platform === 'win32' && p.pid) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); else p.kill('SIGKILL'); } catch { /* gone */ } };
    const timer = setTimeout(() => { kill(); finish({ isError: true, text: `${lastText ? `${lastText}\n\n` : ''}⏱ Claude Code took longer than ${Math.round((opts.timeoutMs ?? 600000) / 60000)} min and was stopped.` }); }, opts.timeoutMs ?? (opts.mode === 'apply' ? 1200000 : 600000));
    const rel = (f: unknown) => String(f || '').replace(/\\/g, '/').replace(ROOT.replace(/\\/g, '/') + '/', '');
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let j: Record<string, any>; try { j = JSON.parse(line); } catch { continue; }
        if (j.type === 'system' && j.subtype === 'init' && j.session_id) res.sessionId = j.session_id;
        if (j.type === 'assistant' && Array.isArray(j.message?.content)) {
          for (const c of j.message.content) {
            if (c.type === 'tool_use') {
              const inp = c.input || {}; res.tools.push(c.name);
              const what = c.name === 'Read' ? `reading ${rel(inp.file_path)}` : c.name === 'Grep' ? `searching "${String(inp.pattern || '').slice(0, 40)}"` : c.name === 'Glob' ? `listing ${inp.pattern}`
                : /Edit|Write/.test(c.name) ? `editing ${rel(inp.file_path)}` : c.name === 'Bash' ? `running ${String(inp.command || '').slice(0, 60)}` : c.name;
              opts.onProgress?.(`Claude Code: ${what}`);
            } else if (c.type === 'text' && c.text?.trim()) lastText = c.text.trim();
          }
        }
        if (j.type === 'result') {
          finish({ text: String(j.result || '').trim(), sessionId: j.session_id || res.sessionId, isError: !!j.is_error, turns: j.num_turns || 0,
            denials: (j.permission_denials || []).map((x: any) => `${x.tool_name}${x.tool_input?.file_path ? ` ${rel(x.tool_input.file_path)}` : x.tool_input?.command ? ` ${String(x.tool_input.command).slice(0, 60)}` : ''}`),
            model: Object.keys(j.modelUsage || {}).find((m) => !/haiku/.test(m)) || CC_MODEL() });
        }
      }
    });
    p.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-10000); });
    p.on('error', (e) => finish({ isError: true, text: `Claude Code could not start (${e.message}). Is it installed? (winget install Anthropic.ClaudeCode)` }));
    p.on('close', () => finish());
  });
}

/** Markers at the end of an answer -> what the dashboard should offer. Returns the text without the marker lines. */
export function readMarkers(text: string): { text: string; change?: string; run?: string; resume?: boolean; account?: string } {
  let change: string | undefined, run: string | undefined, resume = false, account: string | undefined;
  const out = text.split(/\r?\n/).filter((l) => {
    const c = l.match(/^\s*\**PROPOSE_CHANGES:\**\s*(.+)$/i); if (c) { change = c[1].trim().slice(0, 200); return false; }
    const r = l.match(/^\s*\**PROPOSE_RUN:\**\s*`?([\w:.-]+)`?/i); if (r) { run = r[1]; resume = /--resume\b/i.test(l); account = (l.match(/--account\s+(user|test|whitelabel)\b/i) || [])[1]?.toLowerCase(); return false; }
    return true;
  }).join('\n').trim();
  return { text: out, change, run, resume, account };
}

/** Files changed in the working tree since `before` (git status --porcelain snapshots). */
export function gitSnapshot(): Map<string, string> {
  const r = spawnSync('git', ['status', '--porcelain', '-uall'], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  const m = new Map<string, string>();
  for (const l of (r.stdout || '').split(/\r?\n/)) if (l.trim()) { const f = l.slice(3).trim(); const h = spawnSync('git', ['hash-object', f], { cwd: ROOT, encoding: 'utf8', timeout: 10000 }); m.set(f, `${l.slice(0, 2)} ${(h.stdout || '').trim()}`); }
  return m;
}
export function changedSince(before: Map<string, string>): string[] {
  const after = gitSnapshot(); const out: string[] = [];
  for (const [f, v] of after) if (before.get(f) !== v) out.push(`${v.slice(0, 2).trim() || 'M'} ${f}`);
  for (const f of before.keys()) if (!after.has(f)) out.push(`reverted ${f}`);
  return out;
}
