import { test, expect, Page, BrowserContext } from '@playwright/test';
import { spawnSync } from 'child_process';

/**
 * META PIXEL + CAPI CHECK (live pages, read-only by default).
 * Watches the events the page really fires (not just the tags in the HTML - that is agent/qa/tagcheck.mts):
 *   - Pixel id(s), PageView count, FlexiFunnels CAPI mode (ft_capi / FF_CAPI_MODE), the opt-in event name
 *   - the form: native FlexiFunnels form (ft-control.js) or a hand-built one (e.g. posting to Google Apps Script),
 *     which sends NO Lead
 *   - the Thank You page opened the way the native form opens it (?event=lead&ff_lead_mode=1): exactly ONE Lead with an
 *     event id "<uuid>-ld-<page id>" (the id the server's CAPI event shares, so Meta keeps one), same id after a reload
 * EVERY request to Meta (facebook.com/tr) is recorded and then BLOCKED, so the customer's dataset gets no test events.
 *
 *   CHECK_URL="<form page>, <thank-you page>"  npm run check:tracking
 *   LEAD_SUBMIT=1   ALSO fill + submit the form with a qa+...@example.com lead (ONLY on our own test pages) and follow
 *                   the real redirect; then the lead is looked up in FlexiFunnels (agent/qa/backendcheck.mts, read-only)
 */
type Hit = { pixel: string; ev: string; eid: string; url: string };
const report: { s: '✅' | '⚠️' | '❌'; t: string }[] = [];
const say = (s: '✅' | '⚠️' | '❌', t: string) => { report.push({ s, t }); console.log(`>>> CHECK ${s} ${t}`); };

async function watchMeta(ctx: BrowserContext, hits: Hit[]) {
  await ctx.route(/facebook\.com\/tr/, async (route) => {
    const req = route.request();
    const q = new URLSearchParams(req.url().split('?')[1] || '');
    const body = new URLSearchParams(req.postData() || '');
    const g = (k: string) => q.get(k) || body.get(k) || '';
    if (g('ev')) hits.push({ pixel: g('id'), ev: g('ev'), eid: g('eid'), url: g('dl') });
    await route.fulfill({ status: 204, body: '' }); // never reaches Meta
  });
}

async function pageFacts(p: Page) {
  return p.evaluate(() => {
    const w = window as any;
    const scripts = [...document.scripts];
    const inline = scripts.map((s) => s.textContent || '').join('\n');
    return {
      capi: !!(w.ft_capi && w.ft_capi.mode), ffCapiMode: w.FF_CAPI_MODE ?? null,
      optinEvent: (w.ft_capi && w.ft_capi.optin_event) || '',
      ftControl: scripts.some((s) => /ft-control/i.test(s.src)),
      forms: document.querySelectorAll('form').length,
      appsScript: /script\.google\.com\/macros/i.test(inline),
      customFfEvent: /new CustomEvent\(\s*['"]ff:event/.test(inline),
    };
  });
}

const settle = async (p: Page) => { await p.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(3000); };
const count = (h: Hit[], ev: string) => h.filter((x) => x.ev === ev);

test('Meta Pixel + CAPI: events, deduplication ids, form type', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  const urls = (process.env.CHECK_URL || '').split(',').map((s) => s.trim()).filter(Boolean);
  expect(urls.length, 'CHECK_URL = "<form page>, <thank-you page>"').toBeGreaterThan(0);
  const [formUrl, tyUrl] = urls;
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const hits: Hit[] = [];
  await watchMeta(ctx, hits);
  const p = await ctx.newPage();

  // 1. form page
  await p.goto(formUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await settle(p);
  const f = await pageFacts(p);
  const pixels = [...new Set(hits.map((h) => h.pixel).filter(Boolean))];
  say(pixels.length === 1 ? '✅' : pixels.length ? '⚠️' : '❌', `Form page: Pixel id(s) ${pixels.join(', ') || 'none fired'}`);
  const pv = count(hits, 'PageView');
  say(pv.length === pixels.length && pv.length > 0 ? '✅' : '⚠️', `Form page: PageView fired ${pv.length}x${pv[0]?.eid ? ' (with event id)' : ''}`);
  say(f.capi ? '✅' : '⚠️', `FlexiFunnels CAPI mode ${f.capi ? 'ON' : 'OFF'} (FF_CAPI_MODE=${f.ffCapiMode}), opt-in event "${f.optinEvent || '-'}"`);
  if (f.ftControl && !f.appsScript) say('✅', 'Form: native FlexiFunnels form (ft-control.js) - submit sends the Lead through CAPI');
  else if (f.appsScript) say('❌', 'Form: hand-built form posting to Google Apps Script - FlexiFunnels never gets the lead, NO Lead event (browser or CAPI)');
  else say('⚠️', `Form: ${f.forms} form(s), ft-control.js ${f.ftControl ? 'loaded' : 'NOT loaded'}`);
  if (f.customFfEvent && !f.ftControl) say('⚠️', 'Page dispatches a custom "ff:event" nobody listens to - it sends nothing to Meta');
  const early = count(hits, 'Lead');
  if (early.length) say('⚠️', `A Lead fired on page load (before any submit): ${early.length}x`);

  // 2. optional real submit (own test pages only)
  let leadEmail = '';
  if (process.env.LEAD_SUBMIT === '1') {
    leadEmail = `qa+trk${Date.now().toString(36)}@example.com`;
    const fill = async (sel: string, v: string) => { const l = p.locator(sel).first(); if (await l.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false)) await l.fill(v); };
    await fill('input[type="email"], input[name*="email" i]', leadEmail);
    await fill('input[name*="name" i]:not([type="email"]), input[placeholder*="name" i]', 'QA BH Tracking');
    await fill('input[type="tel"], input[name*="phone" i]', '9999999999');
    const before = hits.length;
    await p.locator('form button[type="submit"], form input[type="submit"], form button, button:has-text("Submit")').first().click({ timeout: 10000 });
    await p.waitForURL((u) => u.href !== formUrl, { timeout: 30000 }).catch(() => {});
    await settle(p);
    const u = new URL(p.url());
    say(u.searchParams.get('event') === 'lead' ? '✅' : '❌', `After submit: ${u.origin}${u.pathname} event=${u.searchParams.get('event') || 'missing'} ff_lead_mode=${u.searchParams.get('ff_lead_mode') || 'missing'}`);
    const leads = count(hits.slice(before), 'Lead');
    say(leads.length === 1 && /-ld-/.test(leads[0].eid) ? '✅' : '❌', `After submit: Lead fired ${leads.length}x, event id ${leads[0]?.eid ? 'shared with CAPI (-ld-)' : 'missing'}`);
    const r = spawnSync(process.execPath, ['agent/qa/backendcheck.mts', '--lead', leadEmail, '--page', formUrl, '--account', process.env.BACKEND_CHECK_ACCOUNT || 'test'], { encoding: 'utf8', timeout: 180000 });
    say(r.status === 0 ? '✅' : '⚠️', `FlexiFunnels backend: ${(r.stdout || r.stderr || '').trim().split('\n').pop()}`);
  }

  // 3. Thank You page the way the native form opens it
  if (tyUrl) {
    const t = new URL(tyUrl); t.searchParams.set('event', 'lead'); t.searchParams.set('ff_lead_mode', '1');
    const before = hits.length;
    await p.goto(t.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await settle(p);
    const leads = count(hits.slice(before), 'Lead');
    say(leads.length === 1 ? '✅' : '❌', `Thank You (?event=lead): Lead fired ${leads.length}x`);
    if (leads[0]) say(/-ld-/.test(leads[0].eid) ? '✅' : '⚠️', `Lead event id ${/-ld-/.test(leads[0].eid) ? 'is the CAPI-shared "-ld-<page>" id -> Meta keeps one' : `"${leads[0].eid || 'none'}" - not the shared id, may double count`}`);
    const plain = hits.length;
    await p.goto(tyUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await settle(p);
    const noEvent = count(hits.slice(plain), 'Lead').length;
    say(noEvent ? '⚠️' : '✅', `Thank You without ?event=lead (as a hand-built form opens it): Lead fired ${noEvent}x`);
    const again = hits.length;
    await p.goto(t.href, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await settle(p);
    const re = count(hits.slice(again), 'Lead');
    if (leads[0] && re[0]) say(re[0].eid === leads[0].eid ? '✅' : '⚠️', `Reload: Lead event id ${re[0].eid === leads[0].eid ? 'unchanged -> Meta drops the repeat' : 'CHANGED -> a reload counts as a 2nd Lead'}`);
  }

  console.log(`>>> SUMMARY ${report.filter((r) => r.s === '✅').length} ok / ${report.filter((r) => r.s === '⚠️').length} warn / ${report.filter((r) => r.s === '❌').length} problem. Meta was never contacted (all hits blocked).`);
  await ctx.close();
});
