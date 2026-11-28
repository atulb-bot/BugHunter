/**
 * DISCOVER THE APP (read-only) - logs in with the profile's account (saved session reused), follows the app's own links
 * and clicks only tabs and "Edit / Open / View" buttons, recording every screen's headings, tabs, buttons and fields.
 * It never clicks save / create / delete / pay / publish / log out, and never opens the page editor. The result is merged
 * into qa-data/knowledge.json (knowledge.mts).
 *
 *   npm run qa:discover -- --profile test [--limit 120] [--minutes 15]
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { args } from '../lib/env.mts';
import { appUrlFor, savedSession, logIn, type Profile } from '../lib/applogin.mts';
import { buildKnowledge, type Screen } from './knowledge.mts';
import { QA_DIR } from './store.mts';

const a = args();
const profile = (['user', 'test', 'whitelabel'].includes(String(a.profile)) ? String(a.profile) : 'test') as Profile;
const LIMIT = Number(a.limit || 120), TIME = Number(a.minutes || 15) * 60e3;
const NEVER = /\b(log ?out|sign ?out|delete|remove|trash|destroy|cancel|unsubscribe|save|submit|publish|pay|buy|purchase|checkout now|confirm|update|send|apply|activate|deactivate|enable|disable|duplicate|clone|copy|import|upload|archive|refund|connect|disconnect|install|uninstall|create|add|new|generate|launch|start|reset|clear|download|export)\b/i;
const NOISE = /^(messages|close replay bar|quick setup|accept all|refresh( data)?|filters?|today|yesterday|this week|this month|currency|search|previous|next|firstpage|lastpage|\d+|all|close|×|help|notifications?|what's new)$/i;
const SAFE_BTN = /^(edit|open( project)?|view|manage|details|settings)$/i;
const SKIP_URL = /logout|signout|delete|remove|destroy|unsubscribe|cancel|\/editor\/|download|export|\.(pdf|zip|csv)(\?|$)/i;
const START = ['/dashboard', '/projects', '/products', '/products?activeTab=coupons', '/products?activeTab=bumps', '/funnels', '/split-test', '/affiliates', '/apps', '/ai-builder', '/quiz-funnel', '/lead-agent', '/source-tracking-app', '/cookie-consent', '/settings', '/profile'];

const base = appUrlFor(profile), host = new URL(base).host;
/** a route pattern: ids (digits, or mixed-case random strings) become :id; only tab parameters are kept */
const norm = (u: string): string | null => { try { const x = new URL(u, base); if (x.host !== host) return null; const p = x.pathname.split('/').map((s) => (/^\d+$/.test(s) || (/^[A-Za-z0-9_-]{6,}$/.test(s) && (/\d/.test(s) || (/[A-Z]/.test(s) && /[a-z]/.test(s))))) ? ':id' : s).join('/'); const tab = x.searchParams.get('activeTab') || x.searchParams.get('tab'); return p + (tab ? `?tab=${tab}` : ''); } catch { return null; } };

async function snapshot(p: Page, how: string): Promise<Screen & { links: string[] }> {
  await p.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {}); await p.waitForTimeout(1200);
  const d = await p.evaluate(() => {
    const vis = (e: Element) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const t = (s: string | null) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const uniq = (x: string[]) => [...new Set(x.filter(Boolean))];
    return {
      title: document.title,
      headings: uniq([...document.querySelectorAll('h1,h2,h3,h4,[role=heading]')].filter(vis).map((e) => t(e.textContent))).filter((h) => !/value your privacy/i.test(h)).slice(0, 20),
      tabs: uniq([...document.querySelectorAll('[role=tab]')].filter(vis).map((e) => t(e.textContent))).slice(0, 20),
      buttons: uniq([...document.querySelectorAll('button,[role=button],input[type=submit]')].filter(vis).map((e) => t(e.getAttribute('aria-label') || (e as HTMLElement).innerText || (e as HTMLInputElement).value))).slice(0, 40),
      fields: uniq([...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(vis).map((e) => { const l = e.id ? document.querySelector(`label[for="${CSS.escape(e.id)}"]`) : null; return t((l && l.textContent) || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.getAttribute('name') || (e as HTMLInputElement).type); })).slice(0, 30),
      links: uniq([...document.querySelectorAll('a[href]')].filter(vis).map((x) => (x as HTMLAnchorElement).href)).slice(0, 150),
    };
  });
  return { route: norm(p.url()) || p.url(), how, seenAt: Date.now(), ...d };
}

const browser = await chromium.launch();
let state = savedSession(profile);
const ctxFor = async (s: string | null) => browser.newContext({ viewport: { width: 1440, height: 900 }, ...(s ? { storageState: s } : {}) });
let ctx = await ctxFor(state); let page = await ctx.newPage();
await page.goto(`${base}/projects`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
if (!state || /\/login/.test(page.url())) {
  await ctx.close(); state = await logIn(browser, profile);
  if (!state) { console.log(`Could not log in on the "${profile}" profile (login not saved, or OTP / captcha).`); await browser.close(); process.exit(1); }
  ctx = await ctxFor(state); page = await ctx.newPage();
}
console.log(`discovering ${base} (${profile} profile, read-only, up to ${LIMIT} screens / ${TIME / 60e3} min)`);
const screens: Screen[] = []; const seen = new Set<string>(); const t0 = Date.now();
const queue: { url: string; how: string; depth: number }[] = START.map((u) => ({ url: base + u, how: 'start', depth: 0 }));
const more = () => screens.length < LIMIT && Date.now() - t0 < TIME;
while (queue.length && more()) {
  const it = queue.shift()!; const key = norm(it.url); if (!key || seen.has(key)) continue; seen.add(key);
  try {
    await page.goto(it.url, { waitUntil: 'domcontentloaded', timeout: 40000 });
    if (/\/login/.test(page.url())) { console.log('session lost - stopping'); break; }
    const s = await snapshot(page, it.how); const { links, ...screen } = s; screens.push(screen);
    console.log(`${screens.length}. ${screen.route}  ${screen.headings.slice(0, 2).join(' | ')}`);
    if (it.depth < 2) for (const l of links) { const k = norm(l); if (k && !seen.has(k) && !SKIP_URL.test(l) && !queue.some((q) => norm(q.url) === k)) queue.push({ url: l, how: `link on ${key}`, depth: it.depth + 1 }); }
    if (it.depth > 1) continue;
    // tabs + one Edit / Open: click, record, come back
    const names = [...screen.tabs, ...screen.buttons.filter((n) => n.length < 28 && !NEVER.test(n) && !NOISE.test(n))].slice(0, 12); let opened = 0;
    for (const n of names) {
      if (!more()) break;
      const isEdit = SAFE_BTN.test(n); if (isEdit && opened) continue;
      const el = page.getByRole('tab', { name: n, exact: true }).or(page.getByRole('button', { name: n, exact: true })).first();
      if (!(await el.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false))) continue;
      await el.click({ timeout: 5000 }).catch(() => {}); await page.waitForTimeout(1500);
      const k2 = `${norm(page.url())} [${n}]`;
      if (!seen.has(k2) && (isEdit || norm(page.url()) !== key || screen.tabs.includes(n)) && !SKIP_URL.test(page.url())) {
        seen.add(k2); const s2 = await snapshot(page, `clicked "${n}" on ${key}`); const { links: l2, ...sc2 } = s2; screens.push(sc2);
        console.log(`${screens.length}.   ${sc2.route} [${n}]`);
        if (isEdit) { opened++; for (const l of l2) { const k = norm(l); if (k && !seen.has(k) && !SKIP_URL.test(l)) queue.push({ url: l, how: `link on ${sc2.route}`, depth: it.depth + 1 }); } }
      }
      if (norm(page.url()) !== key || isEdit) await page.goto(it.url, { waitUntil: 'domcontentloaded', timeout: 40000 }).catch(() => {});
      await page.keyboard.press('Escape').catch(() => {});
    }
  } catch (e) { console.log(`skipped ${it.url}: ${(e as Error).message.split('\n')[0]}`); }
}
await browser.close();
fs.mkdirSync(path.join(QA_DIR, 'discovery'), { recursive: true });
fs.writeFileSync(path.join(QA_DIR, 'discovery', `${new Date().toISOString().replace(/[:.]/g, '-')}-${profile}.json`), JSON.stringify(screens, null, 1));
const k = buildKnowledge(screens, base, profile);
console.log(`\nDone: ${screens.length} screens in ${Math.round((Date.now() - t0) / 1000)} s -> ${k.modules.length} modules:`);
for (const m of k.modules) console.log(`  ${m.name}: ${m.routes.length} route(s), coverage ${m.coverage}${m.flows.length ? ` (${m.flows.length} flows)` : ''}`);
