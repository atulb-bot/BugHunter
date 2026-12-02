import { test, expect, Browser, BrowserContext, Page, chromium, firefox, webkit } from '@playwright/test';
import * as path from 'path';
import { LoginPage } from '../pages/LoginPage';
import { FunnelBuilderPage } from '../pages/FunnelBuilderPage';
import { TestContext } from '../utils/test-context';
import { APP_URL, APP_HOST, isWhiteLabel, whiteLabelAccount } from '../utils/account-profile';
import { AUDIT_DIR, ensureDirs, scan, watch, store, hostOf, UNSAFE_LINK, pageKey, PLATFORM_HOST_RE } from '../utils/wl-audit';
import { writeReports } from '../utils/wl-report';

/**
 * WHITE LABEL END-TO-END AUDIT (read-only): the client's whole experience must show the CLIENT's brand only.
 *   P1 logged-out website (root, login, forgot / reset password, signup, 404) · P2 real login · P3 every dashboard page
 *   type + header menus (profile, notifications, what's new) · P4 every app on the Apps page · P5 a page editor +
 *   templates + published / checkout pages (no purchase) · P6 email templates and settings (no email is sent) ·
 *   P7 4 screen sizes · P8 Firefox + WebKit · P9 log out / log in again.
 * Never: saves, publishes, deletes, buys, sends emails or changes settings - links that could do that are skipped.
 * Evidence + reports: WhiteLabel_Audit/ (git-ignored). Resume: a phase skips the screens already in Logs/pages.json.
 *   npm run wl:audit   (White label profile; WL_MAX_PAGES=90 crawl limit, WL_FRESH=1 starts a new audit)
 */
test.describe.configure({ mode: 'serial' });
const MAX = Number(process.env.WL_MAX_PAGES || 90);
const shots = (d: string) => path.join(AUDIT_DIR, 'Screenshots', d);
let ctx: BrowserContext; let page: Page;
const client = () => ({ clientHost: APP_HOST });
const open = async (p: Page, url: string) => { const w = watch(p); const r = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null); await p.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => { /* busy page */ }); await p.waitForTimeout(1500); return { w, status: r?.status() || 0 }; };

test.beforeAll(async ({ browser }) => {
  expect(isWhiteLabel(), 'Run with the White label profile (FF_ACCOUNT=whitelabel)').toBe(true);
  ensureDirs();
  if (process.env.WL_FRESH === '1') for (const f of ['findings.json', 'pages.json']) { try { require('fs').unlinkSync(path.join(AUDIT_DIR, 'Logs', f)); } catch { /* none */ } }
  ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 1366, height: 768 }, recordVideo: { dir: path.join(AUDIT_DIR, 'Videos'), size: { width: 1366, height: 768 } } });
  page = await ctx.newPage();
});
test.afterAll(async () => { await ctx?.close().catch(() => { /* closed */ }); writeReports(APP_URL); });

test('P1 logged-out website: root, login, forgot / reset password, signup, 404', async ({ browser }) => {
  test.setTimeout(15 * 60 * 1000);
  const out = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 1366, height: 768 } });
  const p = await out.newPage();
  const urls = [`${APP_URL}/`, `${APP_URL}/login`];
  const { w } = await open(p, `${APP_URL}/login`);
  // links offered on the login page (forgot password, signup, terms, support...)
  const extra = await p.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  w.stop();
  for (const l of extra) if (!urls.includes(l) && !/^mailto|^tel/.test(l)) urls.push(l);
  urls.push(`${APP_URL}/forgot-password`, `${APP_URL}/register`, `${APP_URL}/signup`, `${APP_URL}/reset-password/qa-audit-invalid-token`, `${APP_URL}/qa-audit-page-that-does-not-exist`, `${APP_URL}/dashboard`);
  for (const u of [...new Set(urls)]) {
    if (store.done(u, 'P1 Website', '1366x768')) continue;
    if (UNSAFE_LINK.test(u) && !/forgot|reset/.test(u)) continue;
    const o = await open(p, u);
    const s = await scan(p, { ...client(), phase: 'P1 Website', module: 'Website', viewport: '1366x768', shotDir: shots(PLATFORM_HOST_RE.test(hostOf(p.url())) ? 'Domains' : 'Website'), startUrl: u }, o.w);
    o.w.stop();
    console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [website] ${u} -> ${p.url()} (HTTP ${o.status}) "${s.record.title}" findings ${s.findings.length}`);
  }
  await out.close();
});

test('P2 real login on the client login page', async () => {
  test.setTimeout(5 * 60 * 1000);
  const wl = whiteLabelAccount();
  const login = new LoginPage(page, new TestContext('regular'));
  await login.openLogin();
  await login.login(wl.email, wl.password);
  await page.waitForTimeout(4000);
  const w = watch(page);
  const s = await scan(page, { ...client(), phase: 'P2 Login', module: 'Dashboard', viewport: '1366x768', shotDir: shots('Dashboard'), startUrl: 'after login' }, w);
  w.stop();
  console.log(`>>> CHECK ${hostOf(page.url()) === APP_HOST ? '✅' : '❌'} Logged in and stayed on the client domain (${page.url()})`);
  expect(page.url(), 'Login did not leave the login page').not.toMatch(/\/login(\?|$)/);
  void s;
});

test('P3 dashboard: every page type + header menus', async () => {
  test.setTimeout(90 * 60 * 1000);
  const seeds = ['/dashboard', '/projects', '/products', '/funnels', '/apps', '/settings', '/affiliate/partners', '/flexigenie', '/customers', '/products/bumps', '/coupons', '/leads', '/orders', '/reports', '/profile', '/notifications', '/integrations', '/domains', '/team', '/billing', '/help'].map((s) => APP_URL + s);
  const queue = [...seeds]; const keys = new Set<string>(); let n = 0;
  while (queue.length && n < MAX) {
    const u = queue.shift()!; const k = pageKey(u);
    if (keys.has(k) || UNSAFE_LINK.test(u) || hostOf(u) !== APP_HOST) continue;
    keys.add(k);
    if (store.done(u, 'P3 Dashboard', '1366x768')) continue;
    const o = await open(page, u); n++;
    const s = await scan(page, { ...client(), phase: 'P3 Dashboard', viewport: '1366x768', shotDir: shots('Dashboard'), startUrl: u }, o.w);
    o.w.stop();
    console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [dashboard ${n}] ${u} -> ${new URL(page.url()).pathname} "${s.record.title}" findings ${s.findings.length}${s.record.banners.length ? ` banners ${s.record.banners.length}` : ''}`);
    for (const l of s.links) if (!keys.has(pageKey(l)) && !UNSAFE_LINK.test(l)) queue.push(l);
  }
  // header menus: profile / account menu, notifications, what's new, help (opened, scanned, closed - nothing chosen)
  await open(page, `${APP_URL}/dashboard`);
  // every unlabelled / icon button in the top navigation (avatar, menu, messages) - opened, scanned, closed
  const navBtns = page.locator('nav').first().getByRole('button');
  const nb = Math.min(await navBtns.count().catch(() => 0), 6);
  for (let i = 0; i < nb; i++) {
    const lab = ((await navBtns.nth(i).getAttribute('aria-label').catch(() => '')) || (await navBtns.nth(i).innerText().catch(() => '')) || `nav button ${i + 1}`).trim().slice(0, 30) || `nav button ${i + 1}`;
    await navBtns.nth(i).click({ timeout: 5000 }).catch(() => { /* not clickable */ }); await page.waitForTimeout(1800);
    const w = watch(page);
    const s = await scan(page, { ...client(), phase: 'P3 Dashboard', module: `Header: ${lab}`, viewport: '1366x768', shotDir: shots('Banners'), startUrl: `${APP_URL}/dashboard#nav-${i + 1}` }, w); w.stop();
    console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [nav button] ${lab}: findings ${s.findings.length}`);
    await page.keyboard.press('Escape').catch(() => { /* closed */ }); await page.waitForTimeout(600);
  }
  for (const [name, re] of [['Profile menu', /^(T|[A-Z])$|profile|account|user menu|open user/i], ['Notifications', /notification|bell/i], ["What's new", /what.?s new/i], ['Help', /^help|support|knowledge/i], ['Main menu', /open main menu|menu/i]] as [string, RegExp][]) {
    const b = page.locator('header, nav, [role="banner"], body').getByRole('button', { name: re }).first();
    if (!(await b.isVisible().catch(() => false))) { console.log(`>>> CHECK ⚠️ [menu] ${name}: no button found`); continue; }
    await b.click({ timeout: 5000 }).catch(() => { /* not clickable */ });
    await page.waitForTimeout(1500);
    const w = watch(page);
    const s = await scan(page, { ...client(), phase: 'P3 Dashboard', module: `Header: ${name}`, viewport: '1366x768', shotDir: shots('Banners'), startUrl: `${APP_URL}/dashboard#${name.replace(/\W+/g, '-')}` }, w);
    w.stop();
    console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [menu] ${name}: findings ${s.findings.length}`);
    await page.keyboard.press('Escape').catch(() => { /* closed */ });
    await page.waitForTimeout(600);
  }
});

test('P4 every app on the Apps page', async () => {
  test.setTimeout(90 * 60 * 1000);
  await open(page, `${APP_URL}/apps`);
  // each app card: its heading, then its own "Launch" (a link = an address; a button = an SSO hand-off, often another site)
  const names = (await page.locator('main').getByRole('heading', { level: 3 }).allInnerTexts()).map((t) => t.trim()).filter((t) => t && !/privacy|value your/i.test(t));
  const cards: { name: string; href: string; button: boolean }[] = [];
  for (const name of names) {
    const ctl = page.getByRole('heading', { name, exact: true }).first().locator('xpath=following::*[(self::a or self::button) and normalize-space(.)="Launch"][1]');
    const tagName = await ctl.evaluate((e) => e.tagName).catch(() => '');
    if (!tagName) continue;
    cards.push({ name, href: tagName === 'A' ? ((await ctl.getAttribute('href')) || '') : '', button: tagName === 'BUTTON' });
  }
  console.log(`>>> Apps on the Apps page: ${cards.map((c) => c.name).join(', ')}`);
  for (const c of cards) {
    const key = `app:${c.name}`;
    if (store.done(key, 'P4 Applications', '1366x768')) continue;
    let appPage: Page = page; let w = watch(page);
    try {
      if (c.href) { appPage = await ctx.newPage(); w.stop(); w = watch(appPage); await appPage.goto(c.href, { waitUntil: 'domcontentloaded', timeout: 60000 }); }
      else {
        await open(page, `${APP_URL}/apps`);
        const pop = ctx.waitForEvent('page', { timeout: 12000 }).catch(() => null);
        await page.getByRole('heading', { name: c.name, exact: true }).first().locator('xpath=following::*[(self::a or self::button) and normalize-space(.)="Launch"][1]').click({ timeout: 10000 });
        const np = await pop; if (np) { appPage = np; w.stop(); w = watch(appPage); }
      }
      for (let i = 0; i < 45 && /\/login|\/auth\//.test(appPage.url()); i++) await appPage.waitForTimeout(1000);
      await appPage.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => { /* busy */ }); await appPage.waitForTimeout(4000);
      const s = await scan(appPage, { ...client(), phase: 'P4 Applications', app: c.name, viewport: '1366x768', shotDir: shots('Applications'), startUrl: key }, w);
      console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [app] ${c.name} -> ${appPage.url()} "${s.record.title}" findings ${s.findings.length}`);
      // a few pages inside the app (same host, safe links)
      // pages INSIDE the app only (its own site, or below its own path) - not the dashboard's global menu
      const appPath = new URL(appPage.url()).pathname.split('/').filter(Boolean)[0] || '';
      const inner = [...new Set(s.links.filter((l) => !UNSAFE_LINK.test(l) && l !== appPage.url() && (hostOf(l) !== APP_HOST || (appPath && new URL(l).pathname.startsWith('/' + appPath)))))].slice(0, 8);
      for (const l of inner) {
        const o = await open(appPage, l);
        const si = await scan(appPage, { ...client(), phase: 'P4 Applications', app: c.name, viewport: '1366x768', shotDir: shots('Applications'), startUrl: l }, o.w);
        o.w.stop();
        console.log(`>>> CHECK ${si.findings.length ? '❌' : '✅'} [app ${c.name}] ${new URL(l).pathname} findings ${si.findings.length}`);
      }
    } catch (e) { store.blocked('P4 Applications', key, `could not open: ${String((e as Error).message).slice(0, 160)}`); console.log(`>>> CHECK ⚠️ [app] ${c.name}: BLOCKED (${String((e as Error).message).slice(0, 100)})`); }
    finally { w.stop(); if (appPage !== page) await appPage.close().catch(() => { /* closed */ }); }
  }
});

test('P5 page editor, templates, published / checkout pages (no purchase)', async ({ browser }) => {
  test.setTimeout(45 * 60 * 1000);
  await open(page, `${APP_URL}/projects`);
  // projects open with "Open Project" buttons: open the first two and remember where they land
  const proj: string[] = [];
  for (let i = 0; i < 2; i++) {
    await open(page, `${APP_URL}/projects`);
    const b = page.getByRole('button', { name: 'Open Project' }).nth(i);
    if (!(await b.isVisible().catch(() => false))) break;
    const pop = ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null);
    await b.click({ timeout: 8000 }).catch(() => { /* not clickable */ });
    const np = await pop; const landed = np || page;
    await landed.waitForLoadState('domcontentloaded').catch(() => { /* loading */ }); await landed.waitForTimeout(4000);
    if (landed.url() !== `${APP_URL}/projects`) proj.push(landed.url());
    if (np) await np.close().catch(() => { /* closed */ });
  }
  if (!proj.length) { store.blocked('P5 Editor + public', 'projects', 'no project on the account to open'); return; }
  const publicUrls = new Set<string>();
  for (const pr of proj.slice(0, 2)) {
    const o = await open(page, pr);
    const s = await scan(page, { ...client(), phase: 'P5 Editor + public', module: 'Project', viewport: '1366x768', shotDir: shots('Applications'), startUrl: pr }, o.w); o.w.stop();
    console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [project] ${pr} findings ${s.findings.length}`);
    // public page addresses shown on the project (preview / visit / live links on another host)
    const ext = await page.locator('a[href]').evaluateAll((as, appHost) => as.map((a) => (a as HTMLAnchorElement).href).filter((h) => /^https?:/.test(h) && new URL(h).host !== appHost), APP_HOST);
    for (const e of ext) if (!/facebook|twitter|youtube|instagram|linkedin|google/i.test(e)) publicUrls.add(e);
    // the project's page list ("Search pages…"): the first page's published address + its editor (look only, nothing saved)
    const tctx = new TestContext('regular'); (tctx as any).projectUrl = pr;
    const fb = new FunnelBuilderPage(page, tctx);
    const pageName = (await page.getByRole('textbox', { name: 'Search pages…' }).locator('xpath=following::*[self::button or self::div or self::li][string-length(normalize-space(.)) > 2][1]').innerText({ timeout: 8000 }).catch(() => '')).split('\n')[0].trim();
    const names = [...new Set([pageName, 'FE Sales', 'Sales Page', 'FE Checkout', 'Thank You'].filter(Boolean))];
    for (const nm of names) {
      try { const live = await fb.openPublishedUrl(nm); publicUrls.add(live.url()); if (live !== page) await live.close().catch(() => { /* closed */ }); console.log(`>>> [published] ${nm}: ${live.url()}`); break; }
      catch { await open(page, pr); }
    }
    let opened = false; let usedName = '';
    for (const nm of names) { await open(page, pr); if (await (fb as any).openPageInProjectEditor(nm).catch(() => false)) { opened = true; usedName = nm; break; } }
    if (opened) {
      const ed = page;
      await ed.waitForTimeout(6000);
      console.log(`>>> [editor] opened "${usedName}"`);
      const w = watch(ed);
      const se = await scan(ed, { ...client(), phase: 'P5 Editor + public', module: 'Page editor', viewport: '1366x768', shotDir: shots('Applications'), startUrl: `editor:${pr}` }, w);
      console.log(`>>> CHECK ${se.findings.length ? '❌' : '✅'} [editor] ${ed.url()} findings ${se.findings.length}`);
      // template library / add-section panels (opened, scanned, closed)
      for (const re of [/templates?/i, /add (section|element|block)|elements|sections/i, /preview/i, /settings/i]) {
        const b = ed.getByRole('button', { name: re }).first();
        if (!(await b.isVisible().catch(() => false))) continue;
        await b.click({ timeout: 5000 }).catch(() => { /* not clickable */ }); await ed.waitForTimeout(3000);
        const sp = await scan(ed, { ...client(), phase: 'P5 Editor + public', module: `Page editor: ${re.source.split('|')[0].replace(/\W/g, '')}`, viewport: '1366x768', shotDir: shots('Applications'), startUrl: `editor-panel:${re.source}:${pr}` }, w);
        console.log(`>>> CHECK ${sp.findings.length ? '❌' : '✅'} [editor panel ${re.source.slice(0, 20)}] findings ${sp.findings.length}`);
        await ed.keyboard.press('Escape').catch(() => { /* closed */ }); await ed.waitForTimeout(800);
      }
      w.stop();
      if (ed !== page) await ed.close().catch(() => { /* closed */ });
    } else store.blocked('P5 Editor + public', `editor:${pr}`, 'no page of the project could be opened in the editor');
  }
  // published pages as a VISITOR (fresh browser) + the checkout behind their buy button (opened, not paid)
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 1366, height: 768 } });
  const vp = await visitor.newPage();
  const list = [...publicUrls].slice(0, 6);
  if (!list.length) store.blocked('P5 Editor + public', 'published pages', 'no published page address found on the projects');
  for (const u of list) {
    const o = await open(vp, u);
    const s = await scan(vp, { ...client(), phase: 'P5 Editor + public', module: 'Published page', viewport: '1366x768', shotDir: shots(PLATFORM_HOST_RE.test(hostOf(u)) ? 'Domains' : 'Website'), startUrl: u }, o.w); o.w.stop();
    console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [public] ${u} (${hostOf(vp.url())}) findings ${s.findings.length}`);
    const cta = await vp.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href).filter((h) => /checkout|order|buy|#product/i.test(h))).catch(() => [] as string[]);
    const co = cta.find((h) => /^https?:/.test(h) && !/#product/.test(h));
    if (co) { const oc = await open(vp, co); const sc = await scan(vp, { ...client(), phase: 'P5 Editor + public', module: 'Checkout page', viewport: '1366x768', shotDir: shots('Website'), startUrl: co }, oc.w); oc.w.stop(); console.log(`>>> CHECK ${sc.findings.length ? '❌' : '✅'} [checkout] ${co} findings ${sc.findings.length}`); }
  }
  await visitor.close();
});

test('P6 email templates and email settings (no email is sent)', async () => {
  test.setTimeout(30 * 60 * 1000);
  const targets: string[] = [];
  await open(page, `${APP_URL}/products`);
  const edit = await page.locator('a[href*="/products/edit/"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href)).catch(() => [] as string[]);
  let pid = (edit[0] || '').match(/edit\/(\d+)/)?.[1];
  if (!pid) { const b = page.getByRole('button', { name: 'Edit' }).first(); if (await b.isVisible().catch(() => false)) { await b.click().catch(() => { /* none */ }); await page.waitForTimeout(4000); pid = page.url().match(/edit\/(\d+)/)?.[1]; } }
  if (pid) targets.push(`${APP_URL}/products/edit/${pid}?section=email`);
  else store.blocked('P6 Emails', 'product email templates', 'no product on the account to open its Email section');
  targets.push(`${APP_URL}/settings`, `${APP_URL}/settings?tab=email`, `${APP_URL}/settings/email`, `${APP_URL}/settings/smtp`, `${APP_URL}/email-templates`, `${APP_URL}/settings/notifications`);
  for (const u of targets) {
    const o = await open(page, u);
    if (/404|not found/i.test(await page.title()) ) { o.w.stop(); continue; }
    const s = await scan(page, { ...client(), phase: 'P6 Emails', module: 'Email templates', viewport: '1366x768', shotDir: shots('Emails'), startUrl: u }, o.w); o.w.stop();
    // open each email template / preview on the screen (look only)
    const prev = page.getByRole('button', { name: /preview|view template|edit template|customi[sz]e/i });
    const k = Math.min(await prev.count().catch(() => 0), 6);
    for (let i = 0; i < k; i++) {
      await prev.nth(i).click({ timeout: 5000 }).catch(() => { /* not clickable */ }); await page.waitForTimeout(2500);
      const w = watch(page); const sp = await scan(page, { ...client(), phase: 'P6 Emails', module: 'Email template preview', viewport: '1366x768', shotDir: shots('Emails'), startUrl: `${u}#template-${i + 1}` }, w); w.stop();
      console.log(`>>> CHECK ${sp.findings.length ? '❌' : '✅'} [email template ${i + 1}] findings ${sp.findings.length}`);
      await page.keyboard.press('Escape').catch(() => { /* closed */ }); await page.waitForTimeout(800);
    }
    console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [emails] ${u} findings ${s.findings.length}`);
  }
  store.blocked('P6 Emails', 'sent emails (welcome, reset, purchase, membership, affiliate...)', 'not triggered: sending real emails needs explicit approval and a safe inbox - templates on screen were inspected instead');
});

test('P7 responsive: 1920x1080, 1366x768, tablet, mobile', async ({ browser }) => {
  test.setTimeout(30 * 60 * 1000);
  const state = await ctx.storageState();
  const sizes: [string, { width: number; height: number }, boolean][] = [['1920x1080', { width: 1920, height: 1080 }, false], ['1366x768', { width: 1366, height: 768 }, false], ['768x1024', { width: 768, height: 1024 }, true], ['390x844', { width: 390, height: 844 }, true]];
  for (const [label, vpSize, mobile] of sizes) {
    const c = await browser.newContext({ storageState: state, viewport: vpSize, isMobile: mobile, hasTouch: mobile });
    const p = await c.newPage();
    for (const path_ of ['/dashboard', '/apps', '/projects', '/products', '/settings']) {
      const u = APP_URL + path_;
      if (store.done(u, 'P7 Responsive', label)) continue;
      const o = await open(p, u);
      const s = await scan(p, { ...client(), phase: 'P7 Responsive', viewport: label, shotDir: shots('Mobile'), startUrl: u }, o.w); o.w.stop();
      console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [${label}] ${path_} findings ${s.findings.length}`);
    }
    await c.close();
    const lo = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: vpSize, isMobile: mobile, hasTouch: mobile });
    const lp = await lo.newPage();
    if (!store.done(`${APP_URL}/login`, 'P7 Responsive', label)) { const o = await open(lp, `${APP_URL}/login`); const s = await scan(lp, { ...client(), phase: 'P7 Responsive', module: 'Website', viewport: label, shotDir: shots('Mobile'), startUrl: `${APP_URL}/login` }, o.w); o.w.stop(); console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [${label}] /login findings ${s.findings.length}`); }
    await lo.close();
  }
});

test('P8 cross-browser: Firefox and WebKit (login page + dashboard)', async () => {
  test.setTimeout(20 * 60 * 1000);
  const state = await ctx.storageState();
  for (const [name, bt] of [['firefox', firefox], ['webkit', webkit]] as const) {
    let b: Browser | null = null;
    try { b = await bt.launch({ headless: true }); }
    catch (e) { store.blocked('P8 Cross-browser', name, `browser not installed (npx playwright install ${name}): ${String((e as Error).message).split('\n')[0].slice(0, 120)}`); console.log(`>>> CHECK ⚠️ [${name}] BLOCKED - not installed`); continue; }
    try {
      for (const [u, st] of [[`${APP_URL}/login`, { cookies: [], origins: [] }], [`${APP_URL}/dashboard`, state], [`${APP_URL}/apps`, state]] as const) {
        const c = await b.newContext({ storageState: st as any, viewport: { width: 1366, height: 768 } }); const p = await c.newPage();
        const o = await open(p, u);
        const s = await scan(p, { ...client(), phase: 'P8 Cross-browser', viewport: '1366x768', browser: name, shotDir: shots('Dashboard'), startUrl: u }, o.w); o.w.stop();
        console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} [${name}] ${new URL(u).pathname} findings ${s.findings.length}`);
        await c.close();
      }
    } finally { await b.close(); }
  }
  void chromium;
});

test('P9 log out, login page after logout, log in again', async () => {
  test.setTimeout(10 * 60 * 1000);
  await open(page, `${APP_URL}/dashboard`);
  let out = false;
  for (const re of [/profile|account|user|^[A-Z]$/i]) {
    const m = page.locator('header, nav').getByRole('button', { name: re }).first();
    if (await m.isVisible().catch(() => false)) { await m.click().catch(() => { /* no menu */ }); await page.waitForTimeout(1200); }
    const lo = page.getByRole('menuitem', { name: /log ?out|sign ?out/i }).or(page.getByRole('link', { name: /log ?out|sign ?out/i })).or(page.getByRole('button', { name: /log ?out|sign ?out/i })).first();
    if (await lo.isVisible().catch(() => false)) { await lo.click(); out = true; }
  }
  if (!out) await open(page, `${APP_URL}/logout`);
  await page.waitForTimeout(4000);
  const w = watch(page);
  const s = await scan(page, { ...client(), phase: 'P9 Logout / login', module: 'Website', viewport: '1366x768', shotDir: shots('Website'), startUrl: 'after logout' }, w); w.stop();
  console.log(`>>> CHECK ${s.findings.length ? '❌' : '✅'} After logout: ${page.url()} "${s.record.title}" findings ${s.findings.length}`);
  const wl = whiteLabelAccount();
  const login = new LoginPage(page, new TestContext('regular'));
  await login.openLogin(); await login.login(wl.email, wl.password); await page.waitForTimeout(4000);
  const w2 = watch(page);
  const s2 = await scan(page, { ...client(), phase: 'P9 Logout / login', module: 'Dashboard', viewport: '1366x768', shotDir: shots('Dashboard'), startUrl: 'after re-login' }, w2); w2.stop();
  console.log(`>>> CHECK ${hostOf(page.url()) === APP_HOST && !s2.findings.length ? '✅' : '❌'} Logged in again: ${page.url()} findings ${s2.findings.length}`);
});
