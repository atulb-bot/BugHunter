import * as fs from 'fs';
import * as path from 'path';
import { Page, ConsoleMessage, Request } from '@playwright/test';

/**
 * WHITE LABEL AUDIT - the page scanner, finding store and progress tracker (used by tests/whitelabel-audit.spec.ts).
 * Read-only: it only looks at pages. Evidence goes to WhiteLabel_Audit/ (git-ignored: client screenshots).
 *
 * A "finding" is what a CLIENT can see or reach: visible text, tooltips, titles, meta tags, images, favicons, links,
 * iframes, redirects, banners / popups. Background scripts / styles from platform hosts are recorded as TECHNICAL
 * observations (not bugs) because the client never sees them.
 */
export const AUDIT_DIR = path.resolve(__dirname, '..', 'WhiteLabel_Audit');
export const DIRS = ['Screenshots/Website', 'Screenshots/Dashboard', 'Screenshots/Applications', 'Screenshots/Emails', 'Screenshots/Banners', 'Screenshots/Domains', 'Screenshots/Mobile', 'Screenshots/Leaks', 'Videos', 'Bug_Reports', 'Test_Results', 'Logs', 'Summary'];
export function ensureDirs() { for (const d of DIRS) fs.mkdirSync(path.join(AUDIT_DIR, d), { recursive: true }); }

/** core platform name (High) and the platform's "Flexi ..." product names (Medium) */
export const BRAND_RE = /flexi\s?-?funnels?|flexifunnel/i;
export const SUBBRAND_RE = /\bFlexi\s?(Genie|Proof|Viral|Memberships?|Blogs?|Quiz|Tickets?|Affiliate|Split|Cookie|AI|Source|Website|Agent|Builder|Cloner)\b/;
export const PLATFORM_HOST_RE = /(^|\.)flexifunnels\.(com|link|in|io|net|co)$/i;

export type LeakType = 'FlexiFunnels name' | 'Platform product name' | 'FlexiFunnels logo' | 'Incorrect favicon' | 'Platform domain' | 'Platform redirect' | 'Default banner' | 'Copyright leak' | 'Meta / title leak' | 'Responsive' | 'Broken asset';
export interface Finding {
  id: string; at: string; phase: string; module: string; app?: string; url: string; viewport: string; browser: string;
  type: LeakType; severity: 'Critical' | 'High' | 'Medium' | 'Low'; text: string; detail: string; where: string; shot?: string; elementShot?: string; signature: string;
}
export interface PageRecord {
  url: string; finalUrl: string; title: string; module: string; app?: string; phase: string; viewport: string; browser: string; at: string;
  status: 'PASS' | 'FAIL' | 'BLOCKED'; findings: number; technical: string[]; consoleErrors: string[]; failedRequests: string[]; banners: string[]; shot?: string; note?: string;
}

const jsonFile = (n: string) => path.join(AUDIT_DIR, 'Logs', n);
const read = <T>(n: string, d: T): T => { try { return JSON.parse(fs.readFileSync(jsonFile(n), 'utf8')); } catch { return d; } };
const write = (n: string, v: unknown) => fs.writeFileSync(jsonFile(n), JSON.stringify(v, null, 1));

export const store = {
  findings: () => read<Finding[]>('findings.json', []),
  pages: () => read<PageRecord[]>('pages.json', []),
  addFinding(f: Finding) { const all = store.findings(); all.push(f); write('findings.json', all); },
  addPage(p: PageRecord) { const all = store.pages().filter((x) => !(x.url === p.url && x.viewport === p.viewport && x.browser === p.browser && x.phase === p.phase)); all.push(p); write('pages.json', all); store.progress(); },
  done(url: string, phase: string, viewport = 'desktop', browser = 'chromium') { return store.pages().some((x) => x.url === url && x.phase === phase && x.viewport === viewport && x.browser === browser); },
  /** live progress tracker: Summary/PROGRESS.md */
  progress() {
    const pages = store.pages(), f = store.findings();
    const byPhase = new Map<string, PageRecord[]>(); for (const p of pages) byPhase.set(p.phase, [...(byPhase.get(p.phase) || []), p]);
    const lines = [`# White label audit - live progress`, `Updated ${new Date().toISOString()}`, '', `Screens inspected: ${pages.length} · findings: ${f.length}`, '', '| Phase | Screens | Pass | Fail | Blocked |', '|---|---|---|---|---|'];
    for (const [ph, ps] of byPhase) lines.push(`| ${ph} | ${ps.length} | ${ps.filter((x) => x.status === 'PASS').length} | ${ps.filter((x) => x.status === 'FAIL').length} | ${ps.filter((x) => x.status === 'BLOCKED').length} |`);
    fs.writeFileSync(path.join(AUDIT_DIR, 'Summary', 'PROGRESS.md'), lines.join('\n') + '\n');
  },
  blocked(phase: string, what: string, why: string) { store.addPage({ url: what, finalUrl: '', title: '', module: phase, phase, viewport: '-', browser: '-', at: new Date().toISOString(), status: 'BLOCKED', findings: 0, technical: [], consoleErrors: [], failedRequests: [], banners: [], note: why }); },
};

export const hostOf = (u: string) => { try { return new URL(u).host; } catch { return ''; } };
const slug = (s: string) => s.replace(/https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 60);
/** module name from the URL ("/products/edit/12?section=email" -> "Products") */
export function moduleOf(url: string, app?: string): string {
  if (app) return app;
  try { const u = new URL(url); const seg = u.pathname.split('/').filter(Boolean)[0] || 'Home'; return seg.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); } catch { return 'Unknown'; }
}

/** watch one page's console errors, failed requests and platform-host requests while it loads */
export function watch(page: Page) {
  const consoleErrors: string[] = [], failed: string[] = [], platform: { url: string; type: string }[] = [];
  const onConsole = (m: ConsoleMessage) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); };
  const onFailed = (r: Request) => failed.push(`${r.failure()?.errorText || 'failed'} ${r.url().slice(0, 140)}`);
  const onReq = (r: Request) => { if (PLATFORM_HOST_RE.test(hostOf(r.url()))) platform.push({ url: r.url().slice(0, 160), type: r.resourceType() }); };
  page.on('console', onConsole); page.on('requestfailed', onFailed); page.on('request', onReq);
  return { consoleErrors, failed, platform, stop: () => { page.off('console', onConsole); page.off('requestfailed', onFailed); page.off('request', onReq); } };
}

interface RawLeak { kind: string; text: string; detail: string; where: string; mark?: number }

/** what the client can see on the page right now (marks each leaking element with data-wl-leak=N for its screenshot) */
async function inspect(page: Page): Promise<{ leaks: RawLeak[]; banners: { text: string; mark: number; links: string[] }[]; overflow: number; title: string; favicons: string[]; meta: Record<string, string>; links: string[] }> {
  return page.evaluate(({ brand, sub, platformHost }) => {
    const B = new RegExp(brand, 'i'), S = new RegExp(sub), PH = new RegExp(platformHost, 'i');
    const host = (u: string) => { try { return new URL(u, location.href).host; } catch { return ''; } };
    const vis = (el: Element | null): boolean => { if (!el) return false; const e = el as HTMLElement; if (typeof (e as any).checkVisibility === 'function') return (e as any).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const where = (el: Element) => { const parts: string[] = []; for (let x: Element | null = el; x && parts.length < 4 && x !== document.body; x = x.parentElement) parts.unshift(x.tagName.toLowerCase() + (x.id ? '#' + x.id : '') + (typeof x.className === 'string' && x.className ? '.' + x.className.trim().split(/\s+/).slice(0, 2).join('.') : '')); return parts.join(' > '); };
    let mark = 0; const tag = (el: Element) => { const m = ++mark; el.setAttribute('data-wl-leak', String(m)); return m; };
    const leaks: any[] = [];
    // 1. visible text
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n: Node | null; const seen = new Set<Element>();
    while ((n = w.nextNode())) {
      const t = (n.textContent || '').trim(); if (!t) continue;
      const el = n.parentElement; if (!el || seen.has(el) || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName) || !vis(el)) continue;
      // an email address on its own (the signed-in user's login) is their data, not app branding
      if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(t)) continue;
      const core = B.test(t), sb = S.test(t);
      if (core || sb) { seen.add(el); leaks.push({ kind: /©|copyright|all rights reserved/i.test(t) ? 'copyright' : core ? 'name' : 'subname', text: t.slice(0, 160), detail: '', where: where(el), mark: tag(el) }); }
    }
    // 2. tooltips / labels / placeholders / values of visible elements
    for (const el of Array.from(document.querySelectorAll('[title],[aria-label],[placeholder],input[value],[alt]'))) {
      if (!vis(el)) continue;
      // the signed-in user's own email address is their data, not app branding
      if (/^[^@\s]+@[^@\s]+$/.test(((el as HTMLInputElement).value || el.getAttribute('value') || '').trim())) continue;
      for (const a of ['title', 'aria-label', 'placeholder', 'value', 'alt']) { const v = el.getAttribute(a) || ''; if (v && (B.test(v) || S.test(v))) leaks.push({ kind: B.test(v) ? 'name' : 'subname', text: v.slice(0, 160), detail: `attribute ${a}`, where: where(el), mark: tag(el) }); }
    }
    // 3. images / logos (img + inline background images) from the platform or named after it
    for (const img of Array.from(document.images)) { if (!vis(img)) continue; const s = img.currentSrc || img.src; if (PH.test(host(s)) || B.test(s) || B.test(img.alt || '')) leaks.push({ kind: /logo/i.test(s + img.alt + img.className) ? 'logo' : 'image', text: img.alt || '', detail: s.slice(0, 200), where: where(img), mark: tag(img) }); if (img.complete && img.naturalWidth === 0 && s) leaks.push({ kind: 'broken', text: img.alt || '', detail: s.slice(0, 200), where: where(img), mark: tag(img) }); }
    for (const el of Array.from(document.querySelectorAll('[style*="background"]'))) { const bg = (el as HTMLElement).style.backgroundImage || ''; const m = bg.match(/url\(["']?([^"')]+)/); if (m && vis(el) && (PH.test(host(m[1])) || B.test(m[1]))) leaks.push({ kind: 'image', text: '', detail: m[1].slice(0, 200), where: where(el), mark: tag(el) }); }
    // 4. links + iframes to platform hosts (visible only)
    const links: string[] = [];
    for (const a of Array.from(document.querySelectorAll('a[href]'))) { const h = (a as HTMLAnchorElement).href; if (/^https?:/.test(h)) links.push(h); if (vis(a) && PH.test(host(h))) leaks.push({ kind: 'link', text: ((a as HTMLElement).innerText || a.getAttribute('aria-label') || '').trim().slice(0, 100), detail: h.slice(0, 200), where: where(a), mark: tag(a) }); }
    for (const f of Array.from(document.querySelectorAll('iframe[src]'))) { const s = (f as HTMLIFrameElement).src; if (vis(f) && PH.test(host(s))) leaks.push({ kind: 'iframe', text: f.getAttribute('title') || '', detail: s.slice(0, 200), where: where(f), mark: tag(f) }); }
    // 5. banners / popups: fixed or sticky boxes, dialogs, alerts, role=banner with a short text
    const banners: any[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const cs = getComputedStyle(el); const role = el.getAttribute('role') || '';
      if (!(cs.position === 'fixed' || cs.position === 'sticky' || /^(dialog|alertdialog|alert|banner|status)$/.test(role))) continue;
      if (!vis(el)) continue; const r = (el as HTMLElement).getBoundingClientRect(); if (r.width < 120 || r.height < 24) continue;
      const t = ((el as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim(); if (t.length < 12 || t.length > 600) continue;
      if (banners.some((b) => b.text === t || t.includes(b.text) || b.text.includes(t))) continue;
      const ls = Array.from(el.querySelectorAll('a[href]')).map((a) => (a as HTMLAnchorElement).href).slice(0, 5);
      banners.push({ text: t.slice(0, 300), mark: tag(el), links: ls });
    }
    // announcement / promo bars that are not fixed: the box around a "Close announcement" / dismiss button
    for (const btn of Array.from(document.querySelectorAll('button[aria-label], button[title]'))) {
      const lab = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '');
      if (!/announcement|banner|promo|dismiss|close notice|hide notice/i.test(lab) || !vis(btn)) continue;
      // only the button's OWN box (an empty bar = no announcement shown)
      const box: Element | null = btn.parentElement;
      if (!box || !vis(box) || (box as HTMLElement).getBoundingClientRect().height < 8) continue;
      const t = ((box as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim();
      if (t.length < 12 || t.length > 400 || banners.some((b: any) => b.text === t)) continue;
      banners.push({ text: t.slice(0, 300), mark: tag(box), links: Array.from(box.querySelectorAll('a[href]')).map((a) => (a as HTMLAnchorElement).href).slice(0, 5), announcement: true });
    }
    const meta: Record<string, string> = {};
    for (const m of Array.from(document.querySelectorAll('meta[name], meta[property]'))) { const k = m.getAttribute('name') || m.getAttribute('property') || ''; if (/description|title|site_name|author|application-name|generator|og:image|twitter/i.test(k)) meta[k] = (m.getAttribute('content') || '').slice(0, 200); }
    const favicons = Array.from(document.querySelectorAll('link[rel*="icon"]')).map((l) => (l as HTMLLinkElement).href);
    return { leaks, banners, overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth), title: document.title, favicons, meta, links: [...new Set(links)] };
  }, { brand: BRAND_RE.source, sub: SUBBRAND_RE.source, platformHost: PLATFORM_HOST_RE.source });
}

export interface ScanCtx { phase: string; module?: string; app?: string; viewport?: string; browser?: string; clientHost: string; shotDir: string; startUrl?: string }

/**
 * Scans the page as it is now: findings (with element screenshots), banners, technical notes, full-page screenshot.
 * Returns the page record + the same-host links found (for crawling).
 */
export async function scan(page: Page, c: ScanCtx, w?: ReturnType<typeof watch>): Promise<{ record: PageRecord; links: string[]; findings: Finding[] }> {
  const viewport = c.viewport || `${page.viewportSize()?.width}x${page.viewportSize()?.height}`;
  const browser = c.browser || 'chromium';
  const url = page.url();
  const module = c.module || moduleOf(url, c.app);
  await page.waitForTimeout(800);
  const r = await inspect(page).catch((e) => ({ leaks: [] as RawLeak[], banners: [] as any[], overflow: 0, title: '', favicons: [] as string[], meta: {} as Record<string, string>, links: [] as string[], err: String(e) }));
  const base = `${slug(module)}_${slug(new URL(url).pathname + new URL(url).search)}_${viewport}_${browser}`.slice(0, 150);
  const shot = path.join(c.shotDir, `${base}.png`);
  await page.screenshot({ path: shot, fullPage: true, timeout: 30000 }).catch(() => page.screenshot({ path: shot, timeout: 15000 }).catch(() => {}));
  const findings: Finding[] = [];
  const add = async (type: LeakType, severity: Finding['severity'], text: string, detail: string, where: string, mark?: number) => {
    const sig = `${type}|${(detail || text).replace(/\?.*$/, '').replace(/\d+/g, '#').slice(0, 120).toLowerCase()}`;
    const f: Finding = { id: `F${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: new Date().toISOString(), phase: c.phase, module, app: c.app, url, viewport, browser, type, severity, text, detail, where, shot: path.relative(AUDIT_DIR, shot), signature: sig };
    if (mark) { const es = path.join(AUDIT_DIR, 'Screenshots', 'Leaks', `${f.id}_${slug(type)}_${slug(module)}.png`); const ok = await page.locator(`[data-wl-leak="${mark}"]`).first().screenshot({ path: es, timeout: 8000 }).then(() => true).catch(() => false); if (ok) f.elementShot = path.relative(AUDIT_DIR, es); }
    findings.push(f); store.addFinding(f);
  };
  // redirect off the client's domain
  if (c.clientHost && hostOf(url) !== c.clientHost && PLATFORM_HOST_RE.test(hostOf(url))) await add('Platform redirect', 'High', `Opened on ${hostOf(url)}`, `${c.startUrl || ''} -> ${url}`, 'address bar');
  // title / meta
  if (BRAND_RE.test(r.title)) await add('Meta / title leak', 'High', r.title, 'document title (browser tab)', '<title>');
  for (const [k, v] of Object.entries(r.meta)) if (BRAND_RE.test(v) || (/og:image|twitter:image/i.test(k) && PLATFORM_HOST_RE.test(hostOf(v)))) await add('Meta / title leak', 'Medium', v, `<meta ${k}>`, '<head>');
  for (const fv of r.favicons) if (PLATFORM_HOST_RE.test(hostOf(fv)) || BRAND_RE.test(fv)) await add('Incorrect favicon', 'High', fv, 'favicon from the platform', '<link rel=icon>');
  if (!r.favicons.length) await add('Incorrect favicon', 'Low', '(none)', 'no favicon declared - the browser shows its default or a cached icon', '<head>');
  for (const l of r.leaks) {
    const map: Record<string, [LeakType, Finding['severity']]> = { name: ['FlexiFunnels name', 'High'], subname: ['Platform product name', 'Medium'], copyright: ['Copyright leak', 'High'], logo: ['FlexiFunnels logo', 'Critical'], image: ['FlexiFunnels logo', 'High'], link: ['Platform domain', 'Medium'], iframe: ['Platform domain', 'Medium'], broken: ['Broken asset', 'Low'] };
    const [t, s] = map[l.kind] || ['FlexiFunnels name', 'High'];
    await add(t, s, l.text, l.detail, l.where, l.mark);
  }
  for (const b of r.banners) {
    const brandLeak = BRAND_RE.test(b.text) || b.links.some((x: string) => PLATFORM_HOST_RE.test(hostOf(x)));
    const promo = /watch (the )?replay|register now|join (us|now|the)|limited (time|offer|seats)|\d+% off|discount|tickets?\b|upgrade now|new features?\b|unveil|early bird|book your seat/i.test(b.text);
    if (brandLeak || promo || (b as any).announcement) await add('Default banner', brandLeak ? 'High' : 'Medium', b.text, `${brandLeak ? 'platform-branded' : (b as any).announcement ? 'platform announcement bar' : 'platform promotion'}${b.links.length ? ` · links: ${b.links.join(' ')}` : ''}`, 'banner / popup', b.mark);
  }
  if (r.overflow > 4) await add('Responsive', 'Low', `${r.overflow}px horizontal overflow`, `page is ${r.overflow}px wider than the ${viewport} screen`, '<html>');
  const technical = w ? [...new Set(w.platform.map((x) => `${x.type} ${x.url.replace(/\?.*$/, '')}`))].slice(0, 25) : [];
  const record: PageRecord = { url: c.startUrl || url, finalUrl: url, title: r.title, module, app: c.app, phase: c.phase, viewport, browser, at: new Date().toISOString(),
    status: findings.some((f) => f.severity !== 'Low' || f.type === 'Broken asset') ? 'FAIL' : 'PASS', findings: findings.length, technical,
    consoleErrors: w ? [...new Set(w.consoleErrors)].slice(0, 10) : [], failedRequests: w ? [...new Set(w.failed)].slice(0, 10) : [], banners: r.banners.map((b) => b.text), shot: path.relative(AUDIT_DIR, shot) };
  store.addPage(record);
  const links = r.links.filter((l) => hostOf(l) === hostOf(url));
  return { record, links, findings };
}

/** links that must never be opened by the audit (they change data or end the session) */
export const UNSAFE_LINK = /logout|log-out|signout|sign-out|delete|remove|destroy|trash|unpublish|publish|archive|cancel|refund|export|download|unsubscribe|impersonat|billing\/pay|checkout|purchase|\/api\/|mailto:|tel:|javascript:/i;
/** one URL per page TYPE (ids / long numbers collapsed) so 50 product pages are not all crawled */
export const pageKey = (u: string) => { try { const x = new URL(u); return x.host + x.pathname.replace(/\/[0-9a-f-]{6,}|\/\d+/gi, '/:id') + (x.searchParams.get('section') ? `?section=${x.searchParams.get('section')}` : x.searchParams.get('tab') ? `?tab=${x.searchParams.get('tab')}` : ''); } catch { return u; } };
