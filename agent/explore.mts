/**
 * EXPLORE THE LIVE APP (read-only) - opens a page of the FlexiFunnels app with the profile's saved login, optionally
 * clicks through to a form, and reports what is really there: headings, fields (with their labels / placeholders /
 * dropdown options), buttons, tabs and links, each with a ready Playwright locator. Used by the dashboard Assistant
 * (tool explore_app) and by agent:generate (--explore <notes>) so new tests use real locators, not guesses.
 *
 *   npm run agent:explore -- --profile test --path /coupons --steps "click: Create Coupon" --name coupons
 *
 * READ-ONLY: it never saves. Clicks on anything that would save / publish / delete / pay are refused, and a
 * "create / add / new" button may only be clicked before any field was typed in (opening a form, not submitting it).
 * Typing into a field is allowed (nothing is submitted); the browser is closed without saving.
 * Output: agent-reports/explore/<name>.md (+ a screenshot per step).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { args, ROOT, REPORTS_DIR } from './lib/env.mts';
import { appUrlFor, savedSession, logIn as appLogIn } from './lib/applogin.mts';

const a = args();
const profile = (['user', 'test', 'whitelabel'].includes(String(a.profile)) ? String(a.profile) : 'test') as 'user' | 'test' | 'whitelabel';
// "/products" (Git Bash may turn it into "C:/Program Files/Git/products" - undo that); a full app URL also works
const target = (() => {
  const t = String(a.path || a._ || '/').trim().replace(/^[a-z]:[\\/].*?[\\/]Git(?=[\\/])/i, '').replace(/\\/g, '/');
  return /^https?:/i.test(t) || t.startsWith('/') ? t : `/${t}`;
})();
const steps = String(a.steps || '').split(/\r?\n|\s*;\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
const name = (typeof a.name === 'string' ? a.name : target).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'page';
const OUT = path.join(REPORTS_DIR, 'explore');

// login, address and saved session: shared with discover.mts and the test runs (agent/lib/applogin.mts)
const appUrl = () => appUrlFor(profile);
const sessionFile = () => savedSession(profile);

// ---------- safety ----------
const NEVER = /\b(save|submit|publish|delete|remove|trash|pay|buy|purchase|checkout now|place order|confirm|update|send|apply|activate|deactivate|enable|disable|duplicate|clone|copy|import|upload|log ?out|sign ?out|archive|refund|cancel subscription|connect|disconnect|install|uninstall)\b/i;
const OPENER = /\b(create|add|new)\b/i;
// Some "Create ..." buttons save an empty draft straight away (Create Coupon makes "Unnamed Coupon N"), so they are
// clicked only on the profile the agent may write test data to (AGENT_WRITE_PROFILE, default test).
const WRITE_PROFILE = (process.env.AGENT_WRITE_PROFILE || 'test').trim();
let typed = false;
const drafts: string[] = [];

interface Seen { kind: string; locator: string; extra?: string }
async function describe(page: Page): Promise<{ url: string; title: string; headings: string[]; items: Seen[]; aria: string }> {
  const data = await page.evaluate(() => {
    const vis = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); const s = getComputedStyle(e as HTMLElement); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const txt = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    /** real = linked to the field (getByLabel works); otherwise a text shown right above it (getByLabel does NOT work) */
    const labelOf = (e: Element): { text: string; real: boolean } => {
      const id = e.getAttribute('id');
      const byFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      const wrap = e.closest('label');
      const aria = e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') ? document.getElementById(e.getAttribute('aria-labelledby')!)?.textContent : '');
      const real = txt(aria || byFor?.textContent || (wrap ? wrap.textContent : ''));
      if (real) return { text: real, real: true };
      // a short label-like text right before the field (a plain <label>/<p>/<span> without children)
      let n: Element | null = e;
      for (let i = 0; i < 3 && n; i++) {
        const p: Element | null = n.previousElementSibling;
        const t = p ? txt(p.textContent) : '';
        if (p && t && t.length <= 40 && p.querySelectorAll('*').length <= 2 && !p.querySelector('input,select,textarea,button')) return { text: t, real: false };
        n = n.parentElement;
      }
      return { text: '', real: false };
    };
    const out: { kind: string; role: string; name: string; label?: string; realLabel?: boolean; placeholder?: string; type?: string; options?: string[]; nameAttr?: string }[] = [];
    document.querySelectorAll('input, select, textarea, [contenteditable="true"]').forEach((e) => {
      if (!vis(e)) return; const t = (e.getAttribute('type') || '').toLowerCase(); if (['hidden', 'submit', 'button'].includes(t)) return;
      const lb = labelOf(e);
      out.push({ kind: e.tagName === 'SELECT' ? 'dropdown' : t === 'checkbox' ? 'checkbox' : t === 'radio' ? 'radio' : 'field', role: e.tagName.toLowerCase(),
        name: '', label: lb.text, realLabel: lb.real, placeholder: txt(e.getAttribute('placeholder')), type: t, nameAttr: e.getAttribute('name') || '',
        options: e.tagName === 'SELECT' ? [...(e as HTMLSelectElement).options].map((o) => txt(o.textContent)).slice(0, 15) : undefined });
    });
    document.querySelectorAll('button, [role="button"], a[href], [role="tab"], [role="menuitem"], input[type="submit"], input[type="button"]').forEach((e) => {
      if (!vis(e)) return;
      const name = txt(e.getAttribute('aria-label') || (e as HTMLElement).innerText || (e as HTMLInputElement).value || e.getAttribute('title'));
      if (!name) return;
      const role = e.getAttribute('role') || (e.tagName === 'A' ? 'link' : 'button');
      out.push({ kind: role, role, name });
    });
    const headings = [...document.querySelectorAll('h1,h2,h3,h4,[role="heading"]')].filter(vis).map((h) => txt(h.textContent)).filter(Boolean).slice(0, 15);
    return { headings, out };
  });
  const items: Seen[] = []; const seen = new Set<string>();
  const q = (s: string) => `'${s.replace(/'/g, "\\'")}'`;
  for (const e of data.out) {
    let locator = '';
    if (e.kind === 'field' || e.kind === 'dropdown' || e.kind === 'checkbox' || e.kind === 'radio') {
      if (e.label && e.realLabel) locator = `page.getByLabel(${q(e.label)})`;
      else if (e.placeholder) locator = `page.getByPlaceholder(${q(e.placeholder)})`;
      else if (e.nameAttr) locator = `page.locator('${e.role}[name="${e.nameAttr}"]')`;
      else if (e.label) locator = `page.getByText(${q(e.label)}, { exact: true }).locator('xpath=following::${e.role}[1]')`;
      else locator = `page.locator('${e.role}') /* no label - check by hand */`;
      const extra = [e.label && !e.realLabel ? `shown label "${e.label}" (not linked: getByLabel will NOT find it)` : '', e.label && e.realLabel && e.placeholder ? `placeholder "${e.placeholder}"` : '', e.type && e.type !== 'text' ? `type ${e.type}` : '', e.nameAttr ? `name="${e.nameAttr}"` : '', e.options ? `options: ${e.options.join(' | ')}` : ''].filter(Boolean).join(', ');
      items.push({ kind: e.kind, locator, extra });
    } else {
      locator = `page.getByRole('${e.role}', { name: ${q(e.name)} })`;
      if (seen.has(locator)) continue; seen.add(locator);
      items.push({ kind: e.kind, locator });
    }
  }
  const aria = await page.locator('body').ariaSnapshot({ timeout: 10000 }).catch(() => '');
  return { url: page.url(), title: await page.title().catch(() => ''), headings: data.headings, items: items.slice(0, 120), aria };
}

async function doStep(page: Page, step: string): Promise<string> {
  const m = step.match(/^(click|fill|select|open|goto)\s*:?\s*(.+)$/i);
  if (!m) return `skipped "${step}" (write "click: <text>", "fill: <label> = <value>", "select: <label> = <option>" or "open: /path")`;
  const verb = m[1].toLowerCase(); const rest = m[2].trim();
  if (verb === 'open' || verb === 'goto') { await page.goto(new URL(rest, appUrl()).href, { waitUntil: 'domcontentloaded', timeout: 45000 }); await page.waitForTimeout(3000); return `opened ${rest}`; }
  if (verb === 'click') {
    if (NEVER.test(rest)) return `REFUSED click "${rest}" - exploring never saves, publishes, deletes or pays`;
    if (OPENER.test(rest) && typed) return `REFUSED click "${rest}" - fields were already typed in, so this could submit the form`;
    if (OPENER.test(rest) && profile !== WRITE_PROFILE) return `REFUSED click "${rest}" - a create / add button can save an empty draft, so it is only clicked on the "${WRITE_PROFILE}" profile (explore with profile "${WRITE_PROFILE}")`;
    const re = new RegExp(rest.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const target = page.getByRole('button', { name: re }).or(page.getByRole('link', { name: re })).or(page.getByRole('tab', { name: re })).or(page.getByRole('menuitem', { name: re })).filter({ visible: true }).first();
    const fallback = page.getByText(re).filter({ visible: true }).first();
    const el = (await target.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) ? target
      : (await fallback.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false)) ? fallback : null;
    if (!el) return `not found: "${rest}"`;
    const label = ((await el.innerText().catch(() => '')) || rest).replace(/\s+/g, ' ').trim().slice(0, 60);
    if (NEVER.test(label)) return `REFUSED click "${label}" - exploring never saves, publishes, deletes or pays`;
    if (OPENER.test(label) && profile !== WRITE_PROFILE) return `REFUSED click "${label}" - create / add buttons are only clicked on the "${WRITE_PROFILE}" profile`;
    await el.click({ timeout: 8000 }).catch(() => {}); await page.waitForTimeout(2500);
    if (OPENER.test(label)) drafts.push(label);
    return `clicked "${label}"`;
  }
  const [lbl, ...val] = rest.split('='); const label = lbl.trim(); const value = val.join('=').trim();
  const re = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  // a real <label>, a placeholder, or (forms without linked labels) the first field after the label text
  const box = page.getByLabel(re).or(page.getByPlaceholder(re)).filter({ visible: true }).first();
  const after = page.getByText(re).filter({ visible: true }).first().locator('xpath=following::*[self::input or self::textarea or self::select][1]');
  const field = (await box.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false)) ? box
    : (await after.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false)) ? after : null;
  if (!field) return `field not found: "${label}"`;
  const box2 = field;
  if (verb === 'select') { const ok = await box2.selectOption({ label: value }).then(() => true).catch(() => false); typed = true; await page.waitForTimeout(1500); return ok ? `selected "${value}" in "${label}"` : `could not select "${value}" in "${label}"`; }
  await box2.fill(value).catch(() => {}); typed = true; await page.waitForTimeout(800);
  return `typed "${value}" in "${label}"`;
}

// ---------- go ----------
fs.mkdirSync(OUT, { recursive: true });
const base = appUrl();
const browser = await chromium.launch();
// a saved session of this profile, or log in now (and save it for the test runs too)
let state = sessionFile();
if (!state) { state = await appLogIn(browser, profile); if (state) console.log(`(no saved "${profile}" login - logged in and saved the session)`); }
if (!state) { await browser.close(); console.log(`Could not log in on the "${profile}" profile (no login saved in Settings, or the app asked for an OTP / captcha). Run any flow once on that profile, then explore again.`); process.exit(1); }
const md: string[] = [`# Explore: ${target} (${profile} profile)`, '', `App: ${base} · ${new Date().toLocaleString('en-GB')} · read-only (nothing saved)`, ''];
try {
  let ctx = await browser.newContext({ storageState: state, viewport: { width: 1440, height: 900 } });
  let page = await ctx.newPage();
  await page.goto(new URL(target, base).href, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500);
  if (/\/(new-)?login\b/i.test(page.url())) {
    // the saved session expired: log in again once
    await ctx.close(); const fresh = await appLogIn(browser, profile);
    if (!fresh) { console.log(`The saved "${profile}" login has expired and logging in again did not work (OTP / captcha?). Run any flow once on that profile, then explore again.`); process.exit(1); }
    ctx = await browser.newContext({ storageState: fresh, viewport: { width: 1440, height: 900 } }); page = await ctx.newPage();
    await page.goto(new URL(target, base).href, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(2500);
  }
  const snap = async (title: string, i: number) => {
    const d = await describe(page);
    const shot = path.join(OUT, `${name}-${i}.png`); await page.screenshot({ path: shot }).catch(() => {});
    md.push(`## ${title}`, '', `URL: ${d.url.replace(base, '') || '/'}  ·  title: ${d.title}`, d.headings.length ? `Headings: ${d.headings.join(' | ')}` : '', '',
      '| kind | locator | details |', '|---|---|---|', ...d.items.map((x) => `| ${x.kind} | \`${x.locator.replace(/\|/g, '\\|')}\` | ${(x.extra || '').replace(/\|/g, '/')} |`), '',
      `Screenshot: ${path.relative(ROOT, shot).replace(/\\/g, '/')}`, '');
    return d;
  };
  await snap('Page opened', 0);
  for (let i = 0; i < steps.length; i++) {
    const r = await doStep(page, steps[i]);
    md.push(`> step ${i + 1}: ${r}`, '');
    if (!/^(REFUSED|not found|field not found|skipped)/.test(r)) await snap(`After step ${i + 1}: ${steps[i]}`, i + 1);
  }
  const last = await page.locator('body').ariaSnapshot({ timeout: 10000 }).catch(() => '');
  md.push('## Accessibility tree at the end (trimmed)', '', '```yaml', last.split('\n').filter((l) => !/^\s*- (img|generic)\s*$/.test(l)).join('\n').slice(0, 6000), '```');
  if (drafts.length) md.splice(3, 0, `NOTE: clicked ${drafts.map((d) => `"${d}"`).join(', ')} - on some screens that saves an empty draft right away (e.g. "Unnamed Coupon N"), check the list on the ${profile} account.`, '');
  await ctx.close();
} finally { await browser.close(); }
const file = path.join(OUT, `${name}.md`);
fs.writeFileSync(file, md.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n'));
console.log(md.join('\n').slice(0, 7000));
console.log(`\nSaved: ${path.relative(ROOT, file).replace(/\\/g, '/')} (pass --explore ${name} to agent:generate)`);
