/**
 * TEST CASES - from an analysed bug: a few risk-based test cases (reproduction, functional, negative, boundary, regression,
 * UI / responsive, workflow ... only the types that fit the bug), each with preconditions, test data, actionable steps
 * with an expected result per step, a final expected result, tags, reasoning and evidence. Then, by code:
 *   - a review (every step has an expected result, preconditions present, no duplicates, flow names exist)
 *   - the automation mapping: an EXISTING flow (npm script) when one does exactly this, else "needs a generated test"
 *   - a readiness state (Ready / Needs Credentials / Needs Test Data / Needs Selector Discovery / Needs Human Review /
 *     Manual Only / Blocked / Needs Configuration) with the reason.
 * Nothing runs here. A test runs only after a person approves it and presses Run (server.js /api/qa/run).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ask, parseJson } from '../lib/llm.mts';
import { ROOT } from '../lib/env.mts';
import { loginFor, type Profile } from '../lib/applogin.mts';
import { bugs as bugTable, cases as caseTable, newId, type Bug, type Readiness, type TestCase } from './store.mts';
import { knowledgeSummary, loadFlows } from './knowledge.mts';
import { redact, ruleAnalysis, UNTRUSTED_RULE } from './analyze.mts';
import { learnedText } from './learn.mts';
import { BUG_TESTER_SHORT } from '../lib/bugtester.mts';
import { guideFor } from '../lib/guides.mts';

const TYPES = ['reproduction', 'functional', 'positive', 'negative', 'boundary', 'regression', 'ui', 'responsive', 'cross-browser', 'api', 'integration', 'security', 'workflow', 'exploratory', 'data-integrity'];
const DESTRUCTIVE = /\b(delete|remove|refund|cancel (the )?subscription|real (card|payment)|live payment|send (an )?email to (all|customers)|change (the )?(account|password|billing)|publish (to|on) (the )?live)\b/i;

/** Readiness of a test case, with the reason (by code - no model). */
export function readinessOf(tc: TestCase): { readiness: Readiness; why: string } {
  const flows = loadFlows(); const env = (['user', 'test', 'whitelabel'].includes(tc.environment) ? tc.environment : 'test') as Profile;
  if (tc.automationFeasible === 'manual') return { readiness: 'Manual Only', why: 'judged manual-only (visual judgement, emails, real payment, ...)' };
  if (DESTRUCTIVE.test(`${tc.title} ${tc.steps.map((s) => s.action).join(' ')}`)) return { readiness: 'Needs Human Review', why: 'has a destructive / real-money / account-changing step' };
  if (!loginFor(env)) return { readiness: 'Needs Credentials', why: `no login saved for the ${env} account (Settings)` };
  if (env === 'whitelabel') { try { const w = JSON.parse(fs.readFileSync(path.join(ROOT, 'whitelabel-account.json'), 'utf8')); if (!w.url) return { readiness: 'Needs Configuration', why: 'no white-label address (Settings -> White label)' }; } catch { return { readiness: 'Needs Configuration', why: 'white label not set up' }; } }
  if (tc.mapping.kind === 'flow') {
    const f = flows.find((x) => x.name === tc.mapping.script);
    if (!f) return { readiness: 'Blocked', why: `flow ${tc.mapping.script} no longer exists` };
    const missing = f.needs.filter((k) => !String(tc.mapping.fields?.[k] || '').trim());
    if (missing.length) return { readiness: 'Needs Test Data', why: `the flow needs: ${missing.join(', ')}` };
    return { readiness: 'Ready', why: `runs the existing flow ${f.name}` };
  }
  if (tc.mapping.kind === 'generated') {
    const review = path.join(ROOT, 'generated', String(tc.mapping.file || '').replace(/\.spec\.ts$/, '.review.md'));
    if (!tc.mapping.file || !fs.existsSync(path.join(ROOT, 'generated', tc.mapping.file))) return { readiness: 'Needs Selector Discovery', why: 'its generated test is missing - generate it again' };
    const bad = fs.existsSync(review) ? fs.readFileSync(review, 'utf8').split(/\r?\n/).filter((l) => /^- ❌/.test(l)).length : 0;
    if (bad) return { readiness: 'Blocked', why: `its generated test has ${bad} failed check(s) - regenerate or fix it` };
    const needs = /process\.env\.QA_PROJECT_NAME/.test(fs.readFileSync(path.join(ROOT, 'generated', tc.mapping.file), 'utf8')) && !tc.mapping.fields?.projectName;
    if (needs) return { readiness: 'Needs Test Data', why: 'its generated test needs an existing project name (projectName)' };
    return { readiness: 'Ready', why: `generated test ${tc.mapping.file} passed its checks (review it before relying on it)` };
  }
  return { readiness: 'Needs Selector Discovery', why: 'no existing flow does this - press "Automate" to explore the app and generate a test' };
}

/** Code review of generated cases: notes per case (and duplicates removed). */
export function reviewCases(list: TestCase[], existing: TestCase[] = []): TestCase[] {
  const seen = new Set(existing.map((c) => c.title.toLowerCase().replace(/\W+/g, ' ').trim()));
  const out: TestCase[] = [];
  for (const c of list) {
    const key = c.title.toLowerCase().replace(/\W+/g, ' ').trim(); if (!key || seen.has(key)) continue; seen.add(key);
    const notes: string[] = [];
    if (!c.preconditions.length) notes.push('no preconditions');
    if (c.steps.some((s) => !s.expected)) notes.push(`${c.steps.filter((s) => !s.expected).length} step(s) without an expected result`);
    if (c.steps.length < 2) notes.push('only one step');
    if (!c.finalExpected) notes.push('no final expected result');
    if (!c.testData) notes.push('no test data');
    c.reviewNotes = notes; out.push(c);
  }
  return out;
}

const clean = (v: unknown, n = 400) => String(v ?? '').trim().slice(0, n);
const arr = (v: unknown, n = 10) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => clean(x, 300)).filter(Boolean).slice(0, n);

/** Generate test cases for one bug (adds to existing ones, never duplicates). Returns the new cases. */
export async function generateCases(bugId: string, opts: { environment?: string; max?: number } = {}): Promise<{ added: TestCase[]; model: string; error?: string }> {
  const bug = bugTable.all().find((b) => b.id === bugId); if (!bug) return { added: [], model: '', error: `no bug ${bugId}` };
  const an = bug.analysis || ruleAnalysis(bug);
  const flows = loadFlows(); const flowNames = new Set(flows.map((f) => f.name));
  const env = opts.environment || (/white.?label/i.test(bug.environment) ? 'whitelabel' : /prod|live|user/i.test(bug.environment) ? 'user' : 'test');
  const max = Math.min(8, opts.max || (an.risk === 'critical' || an.risk === 'high' ? 6 : 4));
  const system = `You are a senior QA engineer writing test cases for the FlexiFunnels web app. ${UNTRUSTED_RULE}
Write only USEFUL, non-duplicate test cases for THIS bug: always one exact reproduction, then the types that fit (functional, negative, boundary, regression of what a fix could break, ui, responsive, workflow, security, data-integrity...). Never pad.
Steps must be actionable on the real app (menus, buttons, fields by their visible names), each with a specific expected result. Test data must be synthetic (QA names, the Stripe test card), never real customer data.
"flow": the name of an EXISTING automated flow ONLY if it performs exactly this test end to end (else "").`;
  const fg = guideFor([bug.title, bug.description, bug.steps, bug.expected, bug.actual, an.module, an.feature].filter(Boolean).join(' '), { maxChars: 20000 });
  const prompt = `${knowledgeSummary(4000)}\n\n${BUG_TESTER_SHORT}\n\n${learnedText(true)}${fg ? `\n\n${fg}` : ''}\n\nBUG (analysis: module ${an.module}; risk ${an.risk}; journey ${an.journey}; missing ${an.missing.join(', ') || 'nothing'}):\n<<<DATA\n${redact([`title: ${bug.title}`, bug.description && `description: ${bug.description}`, bug.steps && `steps: ${bug.steps}`, bug.expected && `expected: ${bug.expected}`, bug.actual && `actual: ${bug.actual}`, bug.url && `url: ${bug.url}`, bug.environment && `environment: ${bug.environment}`].filter(Boolean).join('\n')).slice(0, 3000)}\nDATA>>>
Root-cause hypothesis: ${an.rootCause}\nAccount to use: ${env}\n\nAnswer JSON: {"cases":[{"title": "", "objective": "", "type": "one of ${TYPES.join('|')}", "priority": "P1|P2|P3", "severity": "critical|major|minor", "risk": "high|medium|low",
"preconditions": [], "testData": "", "steps": [{"action": "", "expected": ""}], "finalExpected": "", "automation": "high|medium|low|manual", "flow": "", "flowFields": {}, "tags": [], "reasoning": "why this test", "evidence": ["what to capture"]}]}  (at most ${max} cases)`;
  let [ans] = await ask(prompt, { system, json: true, maxTokens: 8000, timeoutMs: 300000 });
  let parsed = ans && !ans.error ? parseJson<{ cases?: Record<string, unknown>[] }>(ans.text) : null;
  if (!parsed?.cases?.length) {
    // one retry with fewer cases (a busy model sometimes returns a cut-off or empty answer)
    [ans] = await ask(prompt.replace(`(at most ${max} cases)`, '(at most 3 cases, short steps)'), { system, json: true, maxTokens: 6000, timeoutMs: 300000 });
    parsed = ans && !ans.error ? parseJson<{ cases?: Record<string, unknown>[] }>(ans.text) : null;
  }
  if (!parsed?.cases?.length) return { added: [], model: ans?.model || '', error: ans?.error || 'the model gave no usable test cases' };
  const now = Date.now();
  const made: TestCase[] = parsed.cases.slice(0, max).map((r) => {
    const flow = clean(r.flow, 80); const fields = (r.flowFields && typeof r.flowFields === 'object' ? r.flowFields : {}) as Record<string, string>;
    const tc: TestCase = { id: newId('TC'), bugId: bug.id, title: clean(r.title, 200), objective: clean(r.objective), type: TYPES.includes(String(r.type)) ? String(r.type) : 'functional',
      priority: clean(r.priority, 10) || 'P2', severity: clean(r.severity, 20) || 'major', risk: clean(r.risk, 10) || an.risk, module: an.module, feature: an.feature,
      preconditions: arr(r.preconditions), environment: env, testData: clean(r.testData, 600), steps: (Array.isArray(r.steps) ? r.steps : []).slice(0, 25).map((s) => ({ action: clean((s as Record<string, unknown>).action, 400), expected: clean((s as Record<string, unknown>).expected, 400) })).filter((s) => s.action),
      finalExpected: clean(r.finalExpected, 600), tags: arr(r.tags, 8), reasoning: clean(r.reasoning, 600), evidence: arr(r.evidence, 6), automationFeasible: (['high', 'medium', 'low', 'manual'].includes(String(r.automation)) ? r.automation : 'medium') as TestCase['automationFeasible'],
      mapping: flow && flowNames.has(flow) ? { kind: 'flow', script: flow, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, String(v)])) } : { kind: 'none', note: flow ? `the model named "${flow}", which is not an existing flow` : undefined },
      readiness: 'Needs Selector Discovery', readinessWhy: '', status: 'draft', source: bug.source, createdAt: now, updatedAt: now, runs: [] };
    const r2 = readinessOf(tc); tc.readiness = r2.readiness; tc.readinessWhy = r2.why; return tc;
  }).filter((c) => c.title && c.steps.length);
  const existing = caseTable.all();
  const added = reviewCases(made, existing.filter((c) => c.bugId === bug.id));
  caseTable.save([...existing, ...added]);
  return { added, model: ans!.model };
}

/** A test case -> a scenario text for the spec generator (agent/generate.mts). */
export function scenarioOf(tc: TestCase): string {
  return [`${tc.title} (${tc.type} test for bug ${tc.bugId})`, `Objective: ${tc.objective}`, `Account: ${tc.environment}`,
    tc.preconditions.length ? `Preconditions: ${tc.preconditions.join('; ')} - if a precondition needs a project / product, the test creates its own (from scratch).` : 'The test creates its own project / product if it needs one (from scratch).',
    `Test data: ${tc.testData}`, 'Steps:', ...tc.steps.map((s, i) => `${i + 1}. ${s.action} -> expected: ${s.expected}`), `Final expected result: ${tc.finalExpected}`].join('\n');
}

/** "Automate": generate a Playwright spec for a case (explore notes optional), then map it and recompute readiness. */
export function automateCase(caseId: string, explore = '', onLine: (l: string) => void = () => {}): Promise<TestCase | null> {
  const tc = caseTable.all().find((c) => c.id === caseId); if (!tc) return Promise.resolve(null);
  const name = `qa-${tc.id.toLowerCase()}`;
  const args = [path.join(ROOT, 'agent', 'generate.mts'), scenarioOf(tc), '--name', name, ...(explore ? ['--explore', explore] : [])];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, env: process.env, windowsHide: true });
    let out = '';
    const timer = setTimeout(() => child.kill(), 15 * 60e3);
    child.stdout.on('data', (d) => { out += d; String(d).split('\n').filter(Boolean).forEach(onLine); }); child.stderr.on('data', (d) => { out += d; });
    child.on('close', () => {
      clearTimeout(timer);
      const m = out.match(/=== generated[\\/]([\w.-]+\.spec\.ts)/);
      const updated = caseUpdate(caseId, (c) => {
        c.mapping = m ? { kind: 'generated', file: m[1], fields: c.mapping.fields } : { ...c.mapping, note: `generation failed: ${out.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300)}` };
        const r = readinessOf(c); c.readiness = r.readiness; c.readinessWhy = r.why;
      });
      resolve(updated);
    });
  });
}

export function caseUpdate(id: string, change: (c: TestCase) => void): TestCase | null {
  const list = caseTable.all(); const c = list.find((x) => x.id === id); if (!c) return null;
  change(c); c.updatedAt = Date.now(); caseTable.save(list); return c;
}
/** Recompute readiness of every case (after settings / flows / generated tests changed). */
export function refreshReadiness(): number { const list = caseTable.all(); for (const c of list) { const r = readinessOf(c); c.readiness = r.readiness; c.readinessWhy = r.why; } caseTable.save(list); return list.length; }

/** Regression set for a bug: its own cases + cases of the same / related modules + flows that touch it. */
export function regressionFor(bugId: string): { caseIds: string[]; flows: string[] } {
  const all = bugTable.all(); const bug = all.find((b) => b.id === bugId); if (!bug) return { caseIds: [], flows: [] };
  const mods = new Set([bug.analysis?.module || bug.module, ...(bug.analysis?.relatedModules || [])].filter(Boolean).map((m) => m.toLowerCase()));
  const related = new Set([bug.id, ...(bug.duplicates || []), ...(bug.related || [])]);
  const caseIds = caseTable.all().filter((c) => c.status !== 'rejected' && (related.has(c.bugId) || mods.has(c.module.toLowerCase()))).map((c) => c.id);
  return { caseIds, flows: bug.analysis?.relatedFlows || [] };
}
export type { Bug };
