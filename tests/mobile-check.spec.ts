import { test, expect, devices, Browser } from '@playwright/test';

/**
 * MOBILE CHECK (read-only): opens live pages as an iPhone, an Android phone and an iPad and checks that the
 * layout fits, the call-to-action is visible and tappable, and forms are usable. Nothing is submitted or bought.
 *   CHECK_URL="https://a.flexi-funnels.com/x, https://a.flexi-funnels.com/y"  npm run check:mobile
 *   MOBILE_DEVICES="iPhone 13,Pixel 7,iPad Mini"   (any Playwright device names)
 */
const CTA = /get access|buy|order|join|enrol|enroll|click here|add to cart|purchase|sign ?up|submit|start|claim|yes/i;
const report: { s: '✅' | '⚠️' | '❌'; t: string }[] = [];
const say = (s: '✅' | '⚠️' | '❌', t: string) => { report.push({ s, t }); console.log(`>>> CHECK ${s} ${t}`); };

async function checkOn(browser: Browser, url: string, deviceName: string, attach: (n: string, b: Buffer) => Promise<void>) {
  const { defaultBrowserType, ...dev } = (devices as any)[deviceName] || devices['Pixel 7'];
  const ctx = await browser.newContext({ ...dev });
  const p = await ctx.newPage();
  const tag = `${deviceName}`;
  try {
    const res = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await p.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(1500);
    const st = res ? res.status() : 0;
    if (!st || st >= 400) { say('❌', `${tag}: HTTP ${st || 'error'} at ${url}`); return; }
    // the phone's real screen width: a mobile browser zooms OUT to fit an over-wide page, so innerWidth can't be trusted
    const screenW = (dev.viewport && dev.viewport.width) || 412;
    const r = await p.evaluate(([ctaSrc, SW]) => {
      const W = SW as number, H = innerHeight, cta = new RegExp(ctaSrc as string, 'i');
      const vis = (el: Element) => { const b = el.getBoundingClientRect(), s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      const overflow = document.documentElement.scrollWidth - W;
      const wide = [...document.querySelectorAll('body *')].filter((el) => vis(el) && el.getBoundingClientRect().right > W + 2 && !el.closest('[style*="overflow"]'))
        .slice(0, 3).map((el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} (${Math.round(el.getBoundingClientRect().width)}px)`);
      const h = [...document.querySelectorAll('h1, h2')].find(vis);
      const ctas = [...document.querySelectorAll('a, button, [role="button"]')].filter((el) => vis(el) && cta.test((el.textContent || '').trim()) && !/no,?\s*thanks/i.test(el.textContent || ''))
        .map((el) => { const b = el.getBoundingClientRect(); return { text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40), w: Math.round(b.width), h: Math.round(b.height), inside: b.left >= -1 && b.right <= W + 1 }; });
      const inputs = [...document.querySelectorAll('input, textarea, select')].filter((el) => vis(el) && !['hidden', 'checkbox', 'radio', 'submit', 'button'].includes((el as HTMLInputElement).type))
        .map((el) => { const b = el.getBoundingClientRect(); return { name: el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || 'field', font: parseFloat(getComputedStyle(el).fontSize), inside: b.left >= -1 && b.right <= W + 1, h: Math.round(b.height) }; });
      const tiny = [...document.querySelectorAll('p, span, li, a, label')].filter((el) => vis(el) && (el.textContent || '').trim().length > 20 && parseFloat(getComputedStyle(el).fontSize) < 12).length;
      return { W, H, overflow, wide, headline: h ? (h.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60) : '', ctas, inputs, tiny };
    }, [CTA.source, screenW] as const);
    const where = `${tag} (${r.W}px wide)`;
    r.overflow > 1 ? say('❌', `${where}: the page is ${r.overflow}px wider than the screen - sideways scrolling${r.wide.length ? ` (e.g. ${r.wide.join(', ')})` : ''}`) : say('✅', `${where}: layout fits the screen`);
    r.headline ? say('✅', `${where}: headline "${r.headline}"`) : say('⚠️', `${where}: no visible headline (h1/h2)`);
    if (r.ctas.length) {
      const c = r.ctas[0];
      if (!c.inside) say('❌', `${where}: CTA "${c.text}" sticks out of the screen`);
      else if (c.h < 40 || c.w < 40) say('⚠️', `${where}: CTA "${c.text}" is small to tap (${c.w}x${c.h}px; 44px+ is comfortable)`);
      else say('✅', `${where}: CTA "${c.text}" visible and tappable (${c.w}x${c.h}px)`);
    } else if (!r.inputs.length) say('⚠️', `${where}: no call-to-action or form visible`);
    if (r.inputs.length) {
      const out = r.inputs.filter((i) => !i.inside), small = r.inputs.filter((i) => i.font < 16), short = r.inputs.filter((i) => i.h < 36);
      out.length ? say('❌', `${where}: form field(s) stick out of the screen: ${out.map((i) => i.name).join(', ')}`) : say('✅', `${where}: form with ${r.inputs.length} field(s) fits the screen`);
      if (small.length && /iPhone|iPad/.test(deviceName)) say('⚠️', `${where}: field text under 16px (${small.map((i) => i.name).slice(0, 3).join(', ')}) - iPhones zoom in when you tap them`);
      if (short.length) say('⚠️', `${where}: field(s) under 36px tall are fiddly to tap: ${short.map((i) => i.name).slice(0, 3).join(', ')}`);
    }
    if (r.tiny) say('⚠️', `${where}: ${r.tiny} block(s) of text smaller than 12px`);
    await attach(`${deviceName} - screen`, await p.screenshot());
    await attach(`${deviceName} - whole page`, await p.screenshot({ fullPage: true }));
  } catch (e) { say('❌', `${tag}: ${String((e as Error).message).split('\n')[0]}`); }
  finally { await ctx.close().catch(() => {}); }
}

test('Mobile check: live pages on iPhone, Android and iPad (read-only)', async ({ browser }, info) => {
  test.setTimeout(20 * 60 * 1000);
  const urls = (process.env.CHECK_URL || '').split(/[\s,]+/).map((u) => u.trim()).filter((u) => /^https?:\/\//.test(u));
  expect(urls.length, 'Give the page(s) to check: CHECK_URL="https://..." (several: separate with commas)').toBeGreaterThan(0);
  const list = (process.env.MOBILE_DEVICES || 'iPhone 13,Pixel 7,iPad Mini').split(',').map((d) => d.trim()).filter(Boolean);
  console.log('='.repeat(64)); console.log('>>> FLOW STARTED: Mobile check (read-only)'); console.log('='.repeat(64));
  let n = 0;
  for (const url of urls) for (const d of list) {
    n++; console.log(`>>> [STEP ${n}/${urls.length * list.length}] ${d}: ${url} ...`);
    await checkOn(browser, url, d, async (name, body) => { await info.attach(name, { body, contentType: 'image/png' }); });
    console.log(`>>> [STEP ${n}/${urls.length * list.length}] ${d}: ${url} ✔ done`);
  }
  const bad = report.filter((r) => r.s === '❌').length, warn = report.filter((r) => r.s === '⚠️').length;
  console.log('#'.repeat(64)); console.log(`>>> ${bad ? '❌ CHECK FINISHED WITH PROBLEMS' : '✅ FLOW COMPLETED SUCCESSFULLY: Mobile check'}`);
  console.log(`    Result: ${report.length - bad - warn} ok, ${warn} warning(s), ${bad} problem(s)`); console.log('#'.repeat(64));
  expect(bad, report.filter((r) => r.s === '❌').map((r) => r.t).join('\n')).toBe(0);
});
