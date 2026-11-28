/**
 * PRODUCT KNOWLEDGE - what the FlexiFunnels app has (modules, routes, screens with their tabs / buttons / fields) and
 * which existing flows test each module. Built from a read-only discovery crawl (discover.mts) + flows.json, saved in
 * qa-data/knowledge.json, and updated when the app is discovered again (old screens are kept, marked with when they were
 * last seen). Bug analysis and test-case generation read it, so they talk about real modules and real flows.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mts';
import { QA_DIR } from './store.mts';

export interface Screen { route: string; title: string; headings: string[]; tabs: string[]; buttons: string[]; fields: string[]; seenAt: number; how?: string }
export interface Module { name: string; routes: string[]; screens: Screen[]; flows: string[]; coverage: 'covered' | 'partial' | 'none'; notes: string[] }
export interface Knowledge { app: string; profile: string; builtAt: number; verifiedAt: number; modules: Module[]; flows: { name: string; title: string; category: string; tags: string[]; needs: string[] }[] }

/** route / heading words -> module; first match wins (order matters: specific before general) */
const MODULES: [string, RegExp][] = [
  ['Authentication', /\/(login|register|signup|forgot|reset|logout)\b/i],
  ['Page builder (editor)', /\/editor\b|page builder/i],
  ['Coupons', /coupon/i],
  ['Order bumps', /bump/i],
  ['Products & checkout', /\/products?\b|product reports|checkout|payment & pricing|sales\/checkout/i],
  ['Funnels (upsell / downsell)', /\/funnels?\b|funnel list|funnel steps/i],
  ['Split testing', /split/i],
  ['Quiz funnels', /quiz/i],
  ['Projects & pages', /\/projects?\b|project reports/i],
  ['Membership (courses / communities)', /member|course|communit|flexi ?membership/i],
  ['Affiliates', /affiliat|payout|customer-mapping/i],
  ['Leads & contacts', /lead|contact|crm|subscriber/i],
  ['AI tools (AI Builder / Genie / agents)', /ai-builder|genie|ai-marketing|\bai\b/i],
  ['Source tracking / analytics', /source-tracking|roi|analytics|reports?\b|overview/i],
  ['Cookie consent', /cookie/i],
  ['Apps & add-ons', /\/apps?\b|addon|flexiproof|flexiviral|website cloner/i],
  ['Integrations & webhooks', /integration|webhook|autorespond|zapier|api key/i],
  ['Domains & URLs', /domain/i],
  ['Account, billing & team', /settings|profile|billing|subscription|plan|team|account/i],
  ['Dashboard', /\/dashboard\b|^\/$/i],
];
/** module -> npm-script prefixes / names that test it */
const COVERAGE: Record<string, RegExp> = {
  'Authentication': /^(wl:access)$/,
  'Page builder (editor)': /^(single:|funnel:|optin:|split:)/,
  'Coupons': /^(coupon:|single:coupon)/,
  'Order bumps': /^(single:bump|membership:.*bump)|bump/,
  'Products & checkout': /^(single:|purchase:|inspect:product|coupon:checkout)/,
  'Funnels (upsell / downsell)': /^funnel:/,
  'Split testing': /^split:/,
  'Projects & pages': /^(single:|funnel:|inspect:project|optin:)/,
  'Membership (courses / communities)': /^membership(-inr)?:/,
  'Affiliates': /^affiliate:/,
  'Leads & contacts': /^optin:/,
  'AI tools (AI Builder / Genie / agents)': /^(app:ai|app:genie|custom:ai|custom:flexi-geine)/,
  'Apps & add-ons': /^app:/,
  'Account, billing & team': /^trial:/,
  'Dashboard': /^(wl:dashboard|wl:access)$/,
};

export function loadFlows(): Knowledge['flows'] {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    const f = JSON.parse(fs.readFileSync(path.join(ROOT, 'dashboard', 'flows.json'), 'utf8')) as { flows: Record<string, { t?: string; tags?: string[]; fields?: { key: string; required?: boolean }[] }>; hidden?: string[]; prefixes?: string[] };
    const hidden = new Set(f.hidden || []);
    return Object.keys(pkg.scripts).filter((n) => f.flows[n] && !hidden.has(n)).map((n) => ({ name: n, title: f.flows[n].t || n, category: n.split(':')[0], tags: f.flows[n].tags || [], needs: (f.flows[n].fields || []).filter((x) => x.required).map((x) => x.key) }));
  } catch { return []; }
}
export const moduleOf = (text: string): string => (MODULES.find(([, re]) => re.test(text)) || ['Other'])[0];

const FILE = () => path.join(QA_DIR, 'knowledge.json');
export function loadKnowledge(): Knowledge | null { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Knowledge; } catch { return null; } }

/** Merge newly discovered screens into the saved knowledge (old screens stay, with their last-seen time). */
export function buildKnowledge(found: Screen[], app: string, profile: string): Knowledge {
  const old = loadKnowledge();
  const flows = loadFlows();
  const byName = new Map<string, Module>();
  for (const m of old?.modules || []) byName.set(m.name, { ...m, flows: [], notes: [] });
  for (const s of found) {
    const name = moduleOf(`${s.route} ${s.headings.slice(0, 3).join(' ')} ${s.title}`);
    const m = byName.get(name) || { name, routes: [], screens: [], flows: [], coverage: 'none' as const, notes: [] };
    const key = `${s.route}|${s.how || ''}`;
    const i = m.screens.findIndex((x) => `${x.route}|${x.how || ''}` === key);
    if (i >= 0) m.screens[i] = s; else m.screens.push(s);
    if (!m.routes.includes(s.route)) m.routes.push(s.route);
    byName.set(name, m);
  }
  for (const m of byName.values()) {
    const re = COVERAGE[m.name];
    m.flows = re ? flows.filter((f) => re.test(f.name)).map((f) => f.name) : [];
    m.coverage = !m.flows.length ? 'none' : m.flows.length >= 3 ? 'covered' : 'partial';
    m.screens = m.screens.slice(-40);
    const stale = m.screens.filter((s) => s.seenAt < Date.now() - 30 * 864e5).length;
    if (stale) m.notes.push(`${stale} screen(s) not seen for 30+ days - discover again to verify`);
  }
  const k: Knowledge = { app, profile, builtAt: old?.builtAt || Date.now(), verifiedAt: Date.now(), modules: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)), flows };
  fs.mkdirSync(QA_DIR, { recursive: true }); fs.writeFileSync(FILE(), JSON.stringify(k, null, 1));
  return k;
}

/** A compact text of the knowledge for AI prompts (module -> main screens / tabs -> flows that cover it). */
export function knowledgeSummary(maxChars = 5000): string {
  const k = loadKnowledge(); const flows = k?.flows || loadFlows();
  const mods = k ? k.modules.map((m) => `- ${m.name} [${m.coverage}${m.flows.length ? `: ${m.flows.slice(0, 6).join(', ')}${m.flows.length > 6 ? '…' : ''}` : ''}] routes ${m.routes.slice(0, 5).join(' ')}; tabs/buttons: ${[...new Set(m.screens.flatMap((s) => [...s.tabs, ...s.buttons]))].slice(0, 12).join(', ')}`).join('\n')
    : '(no product knowledge yet - run "Discover the app" in QA Lab)';
  const fl = flows.map((f) => `${f.name}${f.tags.some((t) => /creates (a|2) project/i.test(t)) ? '*' : ''}${f.needs.length ? `(needs ${f.needs.join(',')})` : ''}`).join(', ');
  const out = `PRODUCT MODULES (discovered${k ? ` ${new Date(k.verifiedAt).toISOString().slice(0, 10)}` : ''}):\n${mods}\n\nEXISTING AUTOMATED FLOWS (npm scripts; * = creates its own project):\n${fl}`;
  return out.length > maxChars ? `${out.slice(0, maxChars)}\n…` : out;
}
