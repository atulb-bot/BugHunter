/**
 * LEARNING FROM YOUR WORK (admin edition) - the agent adapts to how YOU test. No model is re-trained (that is not
 * possible with Gemini / Claude from a laptop); instead a profile is learned from your own data and added to every AI
 * step (test-case writing, bug analysis, customer-question plans, BugHunter chats, the spec generator):
 *   - test cases you APPROVED (types, account, length, style; two recent ones become examples to imitate)
 *   - test cases you REJECTED (titles / types to avoid)
 *   - the options you pick in BugHunter's cards (your usual account, gateway, checkout type, start-from-scratch ...)
 *   - your run history (flows you run most, flows that keep flipping = flaky, the most common failure points)
 *   - your bug sheets (the modules you focus on) and the product knowledge (modules no flow covers yet)
 * Saved in qa-data/learned.json; rebuilt automatically (server.js scheduleLearn) after approvals / edits / runs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mts';
import { QA_DIR, bugs as bugTable, cases as caseTable, type TestCase } from './store.mts';
import { loadKnowledge } from './knowledge.mts';

const FILE = () => path.join(QA_DIR, 'learned.json');
const SETTINGS = () => path.join(QA_DIR, 'learn-settings.json');
export interface LearnSettings { enabled: boolean; autoKnowledgeDays: number; profile: 'user' | 'test' | 'whitelabel' }
export function learnSettings(): LearnSettings { try { return { enabled: true, autoKnowledgeDays: 7, profile: 'test', ...JSON.parse(fs.readFileSync(SETTINGS(), 'utf8')) }; } catch { return { enabled: true, autoKnowledgeDays: 7, profile: 'test' }; } }
export function saveLearnSettings(p: Partial<LearnSettings>) { fs.mkdirSync(QA_DIR, { recursive: true }); const next = { ...learnSettings(), ...p }; fs.writeFileSync(SETTINGS(), JSON.stringify(next, null, 1)); return next; }

export interface Learned {
  builtAt: number; counts: { approved: number; rejected: number; edited: number; chats: number; runs: number; bugs: number };
  preferences: { types: string[]; avoidTypes: string[]; account?: string; avgSteps: number; priorities: string[]; choices: Record<string, string>; focusModules: string[] };
  runs: { mostRun: string[]; flaky: string[]; failurePoints: string[] }; gaps: string[]; avoidTitles: string[]; examples: string[]; text: string;
}
const tally = (xs: string[]) => Object.entries(xs.filter(Boolean).reduce((m: Record<string, number>, x) => ((m[x] = (m[x] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
const readJson = <T,>(f: string, d: T): T => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) as T; } catch { return d; } };

export function buildProfile(): Learned {
  const all = caseTable.all();
  const approved = all.filter((c) => c.status === 'approved'), rejected = all.filter((c) => c.status === 'rejected');
  const edited = approved.filter((c) => c.manual || c.updatedAt - c.createdAt > 10000);
  const typeA = tally(approved.map((c) => c.type)), typeR = tally(rejected.map((c) => c.type));
  const types = typeA.slice(0, 4).map(([t]) => t);
  const avoidTypes = typeR.filter(([t, n]) => n >= 2 && !types.includes(t)).map(([t]) => t);
  const account = tally(approved.map((c) => c.environment))[0]?.[0];
  const avgSteps = approved.length ? Math.round(approved.reduce((s, c) => s + c.steps.length, 0) / approved.length) : 0;
  const priorities = tally(approved.map((c) => c.priority)).slice(0, 3).map(([p]) => p);
  // examples: the most recently edited / approved cases, compact
  const ex = (c: TestCase) => JSON.stringify({ title: c.title, type: c.type, priority: c.priority, preconditions: c.preconditions.slice(0, 3), testData: c.testData.slice(0, 160), steps: c.steps.slice(0, 8).map((s) => ({ action: s.action.slice(0, 140), expected: s.expected.slice(0, 140) })), finalExpected: c.finalExpected.slice(0, 200) });
  const examples = [...edited, ...approved.filter((c) => !edited.includes(c))].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 2).map(ex);
  // BugHunter: the options picked in "A few details first" cards
  const chatsDir = path.join(ROOT, 'agent-reports', 'chats');
  const picks: Record<string, string[]> = {}; let chats = 0;
  if (fs.existsSync(chatsDir)) for (const f of fs.readdirSync(chatsDir).filter((x) => x.endsWith('.json'))) {
    const c = readJson<{ actions?: { kind: string; status: string; result?: string }[] }>(path.join(chatsDir, f), {}); chats++;
    for (const a of (c.actions || []).filter((x) => x.kind === 'choice' && x.status === 'done' && x.result)) {
      for (const line of a.result!.split('\n')) {
        const m = line.match(/^(.+?)\s*→\s*(.+)$/); if (!m) continue;
        const q = m[1].toLowerCase(), v = m[2].trim();
        const key = /account/.test(q) ? 'account' : /gateway|payment|pay/.test(q) ? 'payment' : /checkout|step/.test(q) ? 'checkout' : /scratch|existing|project|start/.test(q) ? 'start' : /currenc/.test(q) ? 'currency' : /coupon|discount/.test(q) ? 'coupon' : '';
        if (key) (picks[key] ||= []).push(v);
      }
    }
  }
  const choices = Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, tally(v)[0][0]]));
  // runs: most run, flaky (flips between pass and fail), where failures happen most
  const idx = readJson<{ script: string; status: string; started: number; failures?: { at?: string }[] }[]>(path.join(ROOT, 'dashboard', 'runs', 'index.json'), []);
  const done = idx.filter((r) => ['passed', 'failed'].includes(r.status));
  const mostRun = tally(done.map((r) => r.script)).slice(0, 6).map(([s]) => s);
  const flaky = [...new Set(done.map((r) => r.script))].filter((s) => { const l = done.filter((r) => r.script === s).slice(0, 10).map((r) => r.status); let flips = 0; for (let i = 1; i < l.length; i++) if (l[i] !== l[i - 1]) flips++; return l.length >= 4 && flips >= 3; }).slice(0, 6);
  const failurePoints = tally(done.filter((r) => r.status === 'failed').flatMap((r) => (r.failures || []).map((f) => String(f.at || '').replace(/^Step \d+\/\d+:\s*/, '').slice(0, 60)))).slice(0, 5).map(([s, n]) => `${s} (${n}x)`);
  // bug sheets + product knowledge
  const bl = bugTable.all();
  const focusModules = tally(bl.map((b) => b.analysis?.module || b.module)).slice(0, 5).map(([m]) => m);
  const k = loadKnowledge(); const gaps = (k?.modules || []).filter((m) => m.coverage === 'none').map((m) => m.name);
  const avoidTitles = rejected.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8).map((c) => c.title);

  const lines = [
    approved.length ? `- Test cases this tester approves: mostly ${types.join(', ') || '-'}; about ${avgSteps} steps each; priorities ${priorities.join(', ') || '-'}${account ? `; account "${account}"` : ''}.` : '',
    avoidTypes.length ? `- Types this tester usually rejects: ${avoidTypes.join(', ')} - write fewer of these.` : '',
    avoidTitles.length ? `- Rejected before (do not write similar ones): ${avoidTitles.map((t) => `"${t.slice(0, 70)}"`).join('; ')}.` : '',
    Object.keys(choices).length ? `- Usual choices: ${Object.entries(choices).map(([kk, v]) => `${kk}: ${v}`).join('; ')} (offer these first; do not ask again when they obviously apply).` : '',
    focusModules.length ? `- Focus areas from the bug sheets: ${focusModules.join(', ')}.` : '',
    mostRun.length ? `- Flows run most: ${mostRun.join(', ')}.` : '', flaky.length ? `- Flaky flows (keep flipping pass/fail): ${flaky.join(', ')}.` : '',
    failurePoints.length ? `- Where runs fail most: ${failurePoints.join('; ')}.` : '', gaps.length ? `- Product areas with no automated flow yet: ${gaps.join(', ')}.` : '',
  ].filter(Boolean);
  const learned: Learned = { builtAt: Date.now(), counts: { approved: approved.length, rejected: rejected.length, edited: edited.length, chats, runs: done.length, bugs: bl.length },
    preferences: { types, avoidTypes, account, avgSteps, priorities, choices, focusModules }, runs: { mostRun, flaky, failurePoints }, gaps, avoidTitles, examples,
    text: lines.length ? `LEARNED FROM THIS TESTER'S WORK (follow it unless the request says otherwise):\n${lines.join('\n')}` : '' };
  fs.mkdirSync(QA_DIR, { recursive: true }); fs.writeFileSync(FILE(), JSON.stringify(learned, null, 1));
  return learned;
}
export function loadLearned(): Learned | null { return readJson<Learned | null>(FILE(), null); }
/** For prompts: the learned block (+ approved examples when asked); '' when learning is off or nothing is learned yet. */
export function learnedText(withExamples = false): string {
  if (!learnSettings().enabled) return '';
  const l = loadLearned(); if (!l || !l.text) return '';
  return `${l.text}${withExamples && l.examples.length ? `\nTest cases this tester approved (imitate their style and detail):\n${l.examples.join('\n')}` : ''}`;
}
