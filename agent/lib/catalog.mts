/**
 * What the project already offers a test (read straight from the source, so it never goes stale):
 * page objects (class, constructor, public methods + their first doc line) and the shared helpers in utils/.
 * The generator shows the model only the relevant part (by keywords) so it also fits a small local model.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './env.mts';

export interface Method { name: string; signature: string; doc: string }
export interface TypeDef { name: string; text: string }
export interface Unit { kind: 'page' | 'util'; file: string; importPath: string; name: string; ctor: string; methods: Method[]; exports: string[]; types: TypeDef[] }

/** exported interfaces / types with their fields, so the model knows e.g. CouponSpec = { name, code, type, value, ... } */
function readTypes(text: string): TypeDef[] {
  const out: TypeDef[] = [];
  for (const m of text.matchAll(/^export\s+(interface|type)\s+(\w+)[^\n]*/gm)) {
    const start = m.index!;
    let end: number;
    if (m[1] === 'interface' || /=\s*\{\s*$/.test(m[0])) { const close = text.indexOf('\n}', start); end = close < 0 ? start + m[0].length : close + 2; }
    else { const semi = text.indexOf(';', start); end = semi < 0 ? start + m[0].length : semi + 1; }
    const body = text.slice(start, end).replace(/^export\s+/, '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim()).join('\n');
    out.push({ name: m[2], text: body.length > 900 ? `${body.slice(0, 900)}\n  ...` : body });
  }
  return out;
}

const docBefore = (lines: string[], i: number): string => {
  // the nearest /** ... */ or // comment right above line i (first sentence only)
  let j = i - 1; const out: string[] = [];
  while (j >= 0 && /^\s*(\*|\/\*\*|\*\/|\/\/)/.test(lines[j])) { out.unshift(lines[j]); j--; }
  return out.join(' ').replace(/\/\*\*|\*\/|\*|\/\//g, ' ').replace(/\s+/g, ' ').trim().split(/(?<=\.)\s/)[0].slice(0, 160);
};

function readUnit(file: string, kind: Unit['kind']): Unit[] {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const importPath = `../${rel.replace(/\.ts$/, '')}`;
  const units: Unit[] = [];
  const exportsList = [...text.matchAll(/^export\s+(?:async\s+)?(?:function|const|class|interface|type)\s+(\w+)/gm)].map((m) => m[1]);
  const types = readTypes(text);
  // classes (page objects, or classes in utils)
  for (const m of text.matchAll(/^export\s+class\s+(\w+)/gm)) {
    const start = text.slice(0, m.index).split(/\r?\n/).length - 1;
    const methods: Method[] = [];
    let ctor = '';
    for (let i = start + 1; i < lines.length; i++) {
      const l = lines[i];
      if (/^}/.test(l)) break; // end of class
      const c = l.match(/^\s{2}constructor\s*\((.*)\)/);
      if (c) ctor = `new ${m[1]}(${c[1].replace(/\b(private|public|readonly|protected)\s+/g, '')})`;
      // methods: "  async name(...)", "  name(...): T {", "  name(...) {" (two-space indent = a class member)
      const mm = l.match(/^\s{2}(?:public\s+)?(?:static\s+)?async\s+(\w+)\s*(\([^)]*\))?(?::\s*([^{]+))?\s*\{?/)
        || l.match(/^\s{2}(?:public\s+)?(?:static\s+)?(\w+)\s*(<[^>]*>)?\s*(\([^)]*\))\s*(?::\s*([^{]+))?\{/)?.filter((_, k) => k !== 2) as RegExpMatchArray | undefined;
      if (mm && !/^\s{2}private|^\s{2}protected/.test(l) && !/^(constructor|if|for|while|switch|catch|return|function)$/.test(mm[1])) {
        const isStatic = /\bstatic\b/.test(l);
        methods.push({ name: mm[1], signature: `${isStatic ? `${m[1]}.` : ''}${mm[1]}${mm[2] || '(...)'}${mm[3] ? `: ${mm[3].trim()}` : ''}`.replace(/\s+/g, ' '), doc: docBefore(lines, i) });
      }
    }
    units.push({ kind, file: rel, importPath, name: m[1], ctor, methods, exports: exportsList, types });
  }
  // exported functions / constants (utils)
  if (kind === 'util') {
    const fns: Method[] = [];
    lines.forEach((l, i) => {
      const f = l.match(/^export\s+(async\s+)?function\s+(\w+)\s*(<[^>]*>)?\s*(\([^)]*\))?(?::\s*([^{]+))?/);
      const c = l.match(/^export\s+const\s+(\w+)\s*(?::\s*[^=]+)?=\s*(.{0,80})/);
      if (f) fns.push({ name: f[2], signature: `${f[1] ? 'async ' : ''}${f[2]}${f[4] || '(...)'}${f[5] ? `: ${f[5].trim()}` : ''}`.replace(/\s+/g, ' '), doc: docBefore(lines, i) });
      else if (c) fns.push({ name: c[1], signature: `const ${c[1]}`, doc: docBefore(lines, i) });
    });
    if (fns.length && !units.length) units.push({ kind, file: rel, importPath, name: path.basename(file, '.ts'), ctor: '', methods: fns, exports: exportsList, types });
    else if (fns.length) units[0].methods.push(...fns);
  }
  return units;
}

let cache: Unit[] | null = null;
export function catalog(): Unit[] {
  if (cache) return cache;
  const out: Unit[] = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'pages')).filter((x) => x.endsWith('.ts'))) out.push(...readUnit(path.join(ROOT, 'pages', f), 'page'));
  for (const f of fs.readdirSync(path.join(ROOT, 'utils')).filter((x) => x.endsWith('.ts'))) out.push(...readUnit(path.join(ROOT, 'utils', f), 'util'));
  return (cache = out);
}

/** Units worth showing for a scenario: always login + steps reporting; the rest by keywords. */
const TOPICS: [RegExp, RegExp][] = [
  [/free.?trial|sign ?up|signup|otp|plan|launchpad|paddle/i, /FreeTrial|free-trial/],
  [/course|lesson|module|member|community|membership|quiz|certificate/i, /Membership|MemberArea/],
  [/funnel|oto|upsell|downsell|one.?click|regular/i, /Funnel|Sales|Checkout|Payment/],
  [/product|price|pricing|bump|gateway|stripe|checkout|buy|purchase|order/i, /Products|Bumps|Payment|Checkout|stripe-checkout|product-setup/],
  [/coupon|discount/i, /Coupons/], [/opt.?in|lead|form|subscribe/i, /Optin/], [/split|a\/b|variant/i, /SplitTest/],
  [/project|page|publish|template|editor/i, /Projects|FunnelBuilder/], [/affiliate/i, /Affiliate/],
  [/proof|viral|apps?\b/i, /Apps|FlexiProof|FlexiViral/],
];
const ALWAYS = /LoginPage|flow-reporter|manual-assist|account-profile|test-context|my-details|helpers/;
export function relevantUnits(scenario: string): Unit[] {
  const want = TOPICS.filter(([re]) => re.test(scenario)).map(([, unit]) => unit);
  return catalog().filter((u) => ALWAYS.test(u.file) || want.some((w) => w.test(u.name) || w.test(u.file)));
}

export function catalogText(units: Unit[], maxChars = 9000): string {
  const parts: string[] = [];
  for (const u of units) {
    const head = u.kind === 'page' ? `${u.name}  (import { ${u.name} } from '${u.importPath}')  ${u.ctor}` : `${u.file}  (import { ... } from '${u.importPath}')`;
    const body = u.methods.slice(0, 40).map((m) => `  - ${m.signature}${m.doc ? `  // ${m.doc}` : ''}`).join('\n');
    // the option types its methods take / return (exact field names - never guess them)
    const sigs = u.methods.map((m) => m.signature).join(' ');
    const used = u.types.filter((t) => new RegExp(`\\b${t.name}\\b`).test(sigs) || new RegExp(`\\b${t.name}\\b`).test(u.ctor));
    const types = used.length ? `\n  types (exact fields - pass every required one):\n${used.map((t) => t.text.split('\n').map((l) => `    ${l}`).join('\n')).join('\n')}` : '';
    parts.push(`${head}\n${body}${types}`);
  }
  let text = parts.join('\n\n');
  if (text.length > maxChars) text = text.slice(0, maxChars) + '\n  ... (more methods exist)';
  return text;
}
