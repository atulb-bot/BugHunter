/**
 * FEATURE GUIDES - what BugHunter knows about one FlexiFunnels feature: how it works, the real screens and locators,
 * the business rules, the MCP tools, bugs found before and HOW THIS TEAM WRITES TEST CASES for it. One markdown file
 * per feature in agent/knowledge/<feature>.md (committed: no personal data, no logins).
 *
 * Frontmatter:  ---\n feature: Affiliate\n keywords: affiliat|commission|payout|...\n ---
 * Sections start with "## "; a section whose title ends with "(short)" is the part sent where space is tight (chat).
 * guideFor(text) returns the guides whose keywords match the text - every AI step adds it to its prompt
 * (chat, QA Lab analysis + test cases, spec generator, customer questions).
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './env.mts';

export interface Guide { file: string; feature: string; keywords: RegExp; sections: { title: string; body: string }[] }
const DIR = path.join(ROOT, 'agent', 'knowledge');
let cache: { at: number; guides: Guide[] } | null = null;

export function loadGuides(): Guide[] {
  if (cache && Date.now() - cache.at < 10000) return cache.guides;
  const guides: Guide[] = [];
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.md')) : [];
  for (const f of files) {
    const raw = fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\r\n/g, '\n');
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
    const meta: Record<string, string> = {};
    for (const l of (fm?.[1] || '').split('\n')) { const m = l.match(/^\s*(\w+)\s*:\s*(.*)$/); if (m) meta[m[1]] = m[2].trim(); }
    let kw: RegExp; try { kw = new RegExp(meta.keywords || path.basename(f, '.md'), 'i'); } catch { kw = new RegExp(path.basename(f, '.md'), 'i'); }
    const body = (fm ? raw.slice(fm[0].length) : raw).replace(/<!--[\s\S]*?-->/g, '');
    const sections = body.split(/\n(?=## )/).map((s) => { const t = s.match(/^## (.*)/); return { title: t ? t[1].trim() : '', body: s.trim() }; }).filter((s) => s.body);
    guides.push({ file: f, feature: meta.feature || path.basename(f, '.md'), keywords: kw, sections });
  }
  cache = { at: Date.now(), guides };
  return guides;
}

/**
 * The guides that fit this text. short = only the "(short)" sections (chat); otherwise the whole guide up to maxChars
 * (sections in file order, so put the most important first).
 */
export function guideFor(text: string, opts: { short?: boolean; maxChars?: number } = {}): string {
  const max = opts.maxChars ?? (opts.short ? 6500 : 20000);
  const hits = loadGuides().filter((g) => g.keywords.test(text || ''));
  if (!hits.length) return '';
  const out: string[] = [];
  let left = max;
  for (const g of hits) {
    const head = `FEATURE GUIDE - ${g.feature} (verified on the live app; trust it over older test code or your own assumptions):`;
    const parts = [head];
    for (const s of g.sections) {
      if (opts.short && !/\(short\)\s*$/i.test(s.title)) continue;
      if (s.body.length > left - head.length) { if (!opts.short) parts.push(s.body.slice(0, Math.max(0, left - head.length - 20)) + '\n…'); break; }
      parts.push(s.body); left -= s.body.length;
    }
    out.push(parts.join('\n\n'));
    if (left < 500) break;
  }
  return out.join('\n\n');
}

export function guideList(): { feature: string; file: string; sections: string[] }[] {
  return loadGuides().map((g) => ({ feature: g.feature, file: g.file, sections: g.sections.map((s) => s.title).filter(Boolean) }));
}
