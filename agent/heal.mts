/**
 * SELF-HEALING LOCATOR SUGGESTIONS - when a selector breaks, propose a better one, with reasoning.
 * Suggestions only: nothing in pages/ or tests/ is changed. A person decides and edits the page object.
 *
 *   npm run agent:heal                          the latest failed run
 *   npm run agent:heal -- --run <id>            one run
 *   npm run agent:heal -- --file <path/to/error-context.md>   any Playwright error-context file
 *
 * Reads the failing locator + call log (Playwright's "Error details"), the page as it was at the failure
 * (the accessibility snapshot in error-context.md, kept per run by the dashboard) and the line of code that used
 * the locator. Built-in matching proposes candidates from the snapshot; the model(s) from AGENT_LLM add ranked
 * suggestions. Output: agent-reports/heal/<run id or file name>.md
 */
import fs from 'node:fs';
import path from 'node:path';
import { args, reportPath, ROOT } from './lib/env.mts';
import { gatherFailure, failedRuns } from './lib/failure.mts';
import { ask, parseJson, describeAnswer } from './lib/llm.mts';

interface Candidate { role: string; name: string; score: number; locator: string }
interface Suggestion { locator: string; why: string; confidence: string; source: string }

// ---------- what broke ----------
function failingLocator(details: string): string {
  const m = details.match(/Locator:\s*(.+)/) || details.match(/waiting for (getBy\w+\(.+?\)(?:\.\w+\([^)]*\))*|locator\(.+?\)(?:\.\w+\([^)]*\))*)/);
  return m ? m[1].trim() : '';
}
/** role + name the broken locator looked for, e.g. getByRole('button', { name: 'Create Course' }) -> button / Create Course */
function wanted(loc: string): { role: string; name: string } {
  const role = (loc.match(/getByRole\(\s*'(\w+)'/) || [])[1] || (/getByPlaceholder|textbox/i.test(loc) ? 'textbox' : '');
  const name = (loc.match(/name:\s*(?:'([^']*)'|"([^"]*)"|\/([^/]+)\/)/) || []).slice(1).find(Boolean)
    || (loc.match(/getBy(?:Text|Label|Placeholder)\(\s*(?:'([^']*)'|"([^"]*)"|\/([^/]+)\/)/) || []).slice(1).find(Boolean) || '';
  return { role, name: name.replace(/\\s\*|\\b|\^|\$/g, ' ').replace(/\s+/g, ' ').trim() };
}
/** The page object line that used the locator (from the stack trace in the error details / log). */
function sourceLine(text: string): { file: string; line: number; code: string } | null {
  const m = text.match(/(pages|tests|utils)[\\/][\w./\\-]+\.ts:(\d+)/);
  if (!m) return null;
  const file = path.join(ROOT, m[0].split(':')[0].replace(/\\/g, '/'));
  const line = Number(m[2]);
  try {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    const code = lines.slice(Math.max(0, line - 4), line + 2).map((l, i) => `${Math.max(1, line - 3) + i}${Math.max(1, line - 3) + i === line ? ' >' : '  '} ${l}`).join('\n');
    return { file: path.relative(ROOT, file).replace(/\\/g, '/'), line, code };
  } catch { return null; }
}

// ---------- built-in matching against the page snapshot ----------
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((t) => t.length > 1);
function similarity(a: string, b: string): number {
  const ta = new Set(tokens(a)), tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  let common = 0; for (const t of ta) if (tb.has(t)) common++;
  const jaccard = common / new Set([...ta, ...tb]).size;
  const contains = b.toLowerCase().includes(a.toLowerCase()) || a.toLowerCase().includes(b.toLowerCase()) ? 0.35 : 0;
  return Math.min(1, jaccard + contains);
}
function candidates(snapshot: string, want: { role: string; name: string }): Candidate[] {
  const out: Candidate[] = [];
  const re = /-\s+(button|link|textbox|combobox|checkbox|radio|switch|tab|option|menuitem|heading|spinbutton|searchbox)\s+"([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(snapshot))) {
    const [, role, name] = m;
    let score = similarity(want.name, name);
    if (want.role && role === want.role) score += 0.25;
    if (score < 0.3) continue;
    const exact = out.some((c) => c.role === role && c.name === name);
    if (!exact) out.push({ role, name, score, locator: `page.getByRole('${role}', { name: '${name.replace(/'/g, "\\'")}'${name.length < 30 ? ', exact: true' : ''} })` });
  }
  return out.sort((x, y) => y.score - x.score).slice(0, 5);
}
/** Failures that are not a locator problem at all - say so instead of proposing a new selector. */
function notALocatorProblem(details: string): string {
  if (/intercepts pointer events/.test(details)) {
    const cover = (details.match(/<(\w+)[^>]*class="([^"]+)"[^>]*>…<\/\1> intercepts pointer events/) || details.match(/<[^>]+> intercepts pointer events/) || [''])[0];
    return `The element was found, but something covered it (${cover.slice(0, 160)}). Keep the locator; wait for the cover to go first (e.g. its "hidden" state) before clicking.`;
  }
  if (/element is not enabled/.test(details)) return 'The element was found but is disabled - the page is waiting for something earlier (a required field or step). Keep the locator; complete what the form still needs first.';
  if (/resolved to (\d+) elements/.test(details)) return `The locator matches several elements (${(details.match(/resolved to (\d+) elements/) || [])[1]}). Make it unique: add exact: true, scope it to its dialog / section, or pick the right one by its surroundings.`;
  return '';
}

async function heal(label: string, details: string, snapshot: string, extraText: string): Promise<string> {
  const loc = failingLocator(details);
  const want = wanted(loc);
  const src = sourceLine(`${details}\n${extraText}`);
  const notLocator = notALocatorProblem(details);
  const cands = snapshot ? candidates(snapshot, want) : [];

  const L: string[] = [`# Locator suggestions: ${label}`, '', '> Suggestions only - nothing has been changed. Check each one against the page, then edit the page object yourself.', ''];
  L.push(`**Broken locator:** \`${loc || 'not found in the error details'}\`  `, `**Looking for:** ${want.role || 'any element'}${want.name ? ` named "${want.name}"` : ''}  `);
  if (src) L.push(`**Used in:** \`${src.file}:${src.line}\``, '', '```ts', src.code, '```');
  L.push('');
  if (notLocator) L.push('## Probably not a locator problem', '', notLocator, '');
  if (!snapshot) L.push('> No page snapshot was kept for this run, so the page cannot be compared. Runs from now on keep it (dashboard/runs/<id>-media/*-error-context.md).', '');

  L.push('## Built-in matches from the page at the failure', '');
  if (cands.length) {
    L.push('| Candidate | Role | Name on the page | Match |', '|---|---|---|---|');
    for (const c of cands) L.push(`| \`${c.locator}\` | ${c.role} | ${c.name} | ${Math.round(c.score * 100)}% |`);
  } else L.push(snapshot ? 'Nothing on the page looks like the element the locator wanted.' : 'n/a (no snapshot)');
  L.push('');

  // ---------- the model(s) ----------
  if (snapshot || details) {
    const prompt = [
      `A Playwright locator failed in an end-to-end test of the FlexiFunnels web app.`,
      `BROKEN LOCATOR: ${loc || 'unknown'}`, `PLAYWRIGHT ERROR + CALL LOG:\n${details.slice(0, 2500)}`,
      src ? `CODE (${src.file}):\n${src.code}` : '',
      snapshot ? `PAGE ACCESSIBILITY SNAPSHOT AT THE FAILURE (trimmed):\n${snapshot.slice(0, 5000)}` : 'No page snapshot available.',
      cands.length ? `TEXT-SIMILAR ELEMENTS ON THE PAGE: ${cands.map((c) => `${c.role} "${c.name}"`).join('; ')}` : '',
      `Propose up to 3 replacement locators in Playwright TypeScript (prefer getByRole with the exact accessible name from the snapshot; scope to a dialog when the page has one). ` +
      `Only use names that appear in the snapshot. If the element exists but is covered, disabled or duplicated, say that instead of inventing a selector.\n` +
      `Return JSON: {"not_a_locator_problem":"empty, or why the locator is fine","suggestions":[{"locator":"page.getByRole(...)","why":"one sentence","confidence":"low|medium|high"}]}`,
    ].filter(Boolean).join('\n\n');
    const answers = await ask(prompt, { system: 'You fix broken Playwright locators. You never invent elements that are not in the page snapshot.', json: true, effort: 'medium', maxTokens: 4000 });
    const all: Suggestion[] = [];
    const notes: string[] = [];
    for (const a of answers) {
      if (a.error) { notes.push(`> ${describeAnswer(a)}`); continue; }
      const j = parseJson<{ not_a_locator_problem?: string; suggestions?: { locator: string; why: string; confidence: string }[] }>(a.text);
      if (!j) { notes.push(`> ${describeAnswer(a)} - answer could not be read as JSON`); continue; }
      if (j.not_a_locator_problem) notes.push(`**${describeAnswer(a)}:** ${j.not_a_locator_problem}`);
      // a suggestion must use a name that is really on the page (no invented selectors)
      for (const s of j.suggestions || []) {
        const name = (s.locator.match(/name:\s*['"]([^'"]+)['"]/) || [])[1];
        if (snapshot && name && !snapshot.includes(`"${name}"`)) { notes.push(`> Dropped a ${describeAnswer(a)} suggestion naming "${name}" - that name is not on the page.`); continue; }
        all.push({ ...s, source: describeAnswer(a) });
      }
    }
    if (all.length || notes.length) {
      L.push('## Model suggestions', '');
      if (all.length) { L.push('| Locator | Why | Confidence | From |', '|---|---|---|---|'); for (const s of all) L.push(`| \`${s.locator.replace(/\|/g, '\\|')}\` | ${s.why.replace(/\|/g, '/')} | ${s.confidence} | ${s.source} |`); L.push(''); }
      L.push(...notes, '');
    }
  }
  L.push('---', `<sub>Generated ${new Date().toLocaleString('en-GB')} by \`npm run agent:heal\`. Not applied - review and edit the page object yourself.</sub>`);
  return L.join('\n');
}

// ---------- main ----------
const a = args();
const parseEc = (text: string) => ({
  details: ((text.match(/# Error details\s*([\s\S]*?)(?=\n# |$)/) || [])[1] || '').replace(/```/g, '').trim(),
  snapshot: ((text.match(/# Page snapshot\s*([\s\S]*?)(?=\n# |$)/) || [])[1] || '').replace(/```(yaml)?/g, '').trim(),
  source: ((text.match(/# Test source\s*([\s\S]*?)(?=\n# |$)/) || [])[1] || ''),
});
if (typeof a.file === 'string') {
  const file = path.resolve(a.file);
  const ec = parseEc(fs.readFileSync(file, 'utf8'));
  const out = await heal(path.basename(path.dirname(file)), ec.details, ec.snapshot, ec.source);
  const save = reportPath('heal', `${path.basename(path.dirname(file)).slice(0, 60)}.md`);
  fs.writeFileSync(save, out); console.log(out + `\n\nSaved: ${path.relative(ROOT, save)}`);
} else {
  const ids = failedRuns({ run: typeof a.run === 'string' ? a.run : undefined });
  if (!ids.length) { console.log('No failed runs.'); process.exit(0); }
  for (const id of ids) {
    const c = gatherFailure(id);
    if (!c) { console.error(`Run "${id}" is not in the history.`); continue; }
    const details = c.errorDetails || c.logLines.filter((l) => /locator|waiting for|intercepts|resolved to|Timeout/i.test(l)).join('\n');
    const out = await heal(`${c.title} (${id})`, details, c.pageSnapshot, c.logLines.join('\n'));
    fs.writeFileSync(reportPath('heal', `${id}.md`), out); console.log(out + `\n\nSaved: agent-reports/heal/${id}.md`);
  }
}
