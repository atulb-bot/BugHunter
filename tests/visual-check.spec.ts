import { test, expect, Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

/**
 * VISUAL CHECK (read-only): screenshots of live pages compared with a saved "known good" picture.
 * The first run saves the pictures (baselines) in visual-baselines/; later runs show what changed in red.
 *   CHECK_URL="https://a.flexi-funnels.com/x, https://..."  npm run check:visual
 *   VISUAL_UPDATE=1         accept the current look as the new "known good"
 *   VISUAL_THRESHOLD=0.5    % of pixels allowed to change before it counts as a problem
 *   VISUAL_MASK=".timer,#countdown"   parts of the page to ignore (changing content)
 */
const BASE = path.resolve(__dirname, '..', 'visual-baselines');
const report: { s: '✅' | '⚠️' | '❌'; t: string }[] = [];
const say = (s: '✅' | '⚠️' | '❌', t: string) => { report.push({ s, t }); console.log(`>>> CHECK ${s} ${t}`); };
const slug = (u: string) => u.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 80).toLowerCase();
const VIEWS = [{ name: 'desktop', viewport: { width: 1440, height: 900 }, mobile: false }, { name: 'mobile', viewport: { width: 412, height: 915 }, mobile: true }];

async function shoot(page: Page, url: string): Promise<Buffer> {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' }).catch(() => {});
  for (const sel of (process.env.VISUAL_MASK || '').split(',').map((x) => x.trim()).filter(Boolean)) await page.locator(sel).evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.visibility = 'hidden'))).catch(() => {});
  await page.waitForTimeout(1500);
  const h = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 6000));
  return page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: page.viewportSize()!.width, height: h } });
}

/** Compares two PNGs in the browser (no extra packages): % of changed pixels + a diff picture (changes in red). */
async function compare(page: Page, a: Buffer, b: Buffer) {
  return page.evaluate(async ([A, B]) => {
    const load = (src: string) => new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
    const [ia, ib] = await Promise.all([load(A), load(B)]);
    const w = Math.max(ia.width, ib.width), h = Math.max(ia.height, ib.height);
    const get = (img: HTMLImageElement) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h); };
    const da = get(ia), db = get(ib);
    const out = document.createElement('canvas'); out.width = w; out.height = h; const go = out.getContext('2d')!; const od = go.createImageData(w, h);
    let diff = 0;
    for (let i = 0; i < da.data.length; i += 4) {
      const d = Math.abs(da.data[i] - db.data[i]) + Math.abs(da.data[i + 1] - db.data[i + 1]) + Math.abs(da.data[i + 2] - db.data[i + 2]);
      if (d > 60) { diff++; od.data[i] = 255; od.data[i + 1] = 40; od.data[i + 2] = 40; od.data[i + 3] = 255; }
      else { const gray = (db.data[i] + db.data[i + 1] + db.data[i + 2]) / 3; od.data[i] = od.data[i + 1] = od.data[i + 2] = 200 + gray / 5; od.data[i + 3] = 255; }
    }
    go.putImageData(od, 0, 0);
    return { pct: (diff / (w * h)) * 100, size: `${ia.width}x${ia.height} -> ${ib.width}x${ib.height}`, sizeChanged: ia.width !== ib.width || ia.height !== ib.height, png: out.toDataURL('image/png') };
  }, [`data:image/png;base64,${a.toString('base64')}`, `data:image/png;base64,${b.toString('base64')}`]);
}

test('Visual check: live pages vs their known-good look (read-only)', async ({ browser }, info) => {
  test.setTimeout(20 * 60 * 1000);
  const urls = (process.env.CHECK_URL || '').split(/[\s,]+/).map((u) => u.trim()).filter((u) => /^https?:\/\//.test(u));
  expect(urls.length, 'Give the page(s) to check: CHECK_URL="https://..." (several: separate with commas)').toBeGreaterThan(0);
  const update = process.env.VISUAL_UPDATE === '1', limit = Number(process.env.VISUAL_THRESHOLD || 0.5);
  console.log('='.repeat(64)); console.log('>>> FLOW STARTED: Visual check (read-only)'); console.log('='.repeat(64));
  let n = 0; const total = urls.length * VIEWS.length;
  const scratch = await (await browser.newContext()).newPage();
  for (const url of urls) for (const v of VIEWS) {
    n++; console.log(`>>> [STEP ${n}/${total}] ${v.name}: ${url} ...`);
    const ctx = await browser.newContext({ viewport: v.viewport, isMobile: v.mobile, hasTouch: v.mobile, deviceScaleFactor: 1 });
    try {
      const now = await shoot(await ctx.newPage(), url);
      const file = path.join(BASE, slug(url), `${v.name}.png`);
      await info.attach(`${v.name} now`, { body: now, contentType: 'image/png' });
      if (update || !fs.existsSync(file)) {
        fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, now);
        say('✅', `${v.name}: ${update ? 'new known-good picture saved' : 'first run - known-good picture saved'} for ${url}`);
      } else {
        const r = await compare(scratch, fs.readFileSync(file), now);
        const diff = Buffer.from(r.png.split(',')[1], 'base64');
        const out = info.outputPath(`${slug(url)}-${v.name}-diff.png`); fs.writeFileSync(out, diff);
        await info.attach(`${v.name} changes (red)`, { body: diff, contentType: 'image/png' });
        const pct = Math.round(r.pct * 100) / 100;
        if (pct > limit) say('❌', `${v.name}: ${pct}% of the page changed${r.sizeChanged ? ` (size ${r.size})` : ''} - see the red areas: ${path.relative(process.cwd(), out)}`);
        else if (pct > 0.05) say('⚠️', `${v.name}: small change (${pct}%) on ${url}`);
        else say('✅', `${v.name}: looks the same as the known-good picture (${pct}% changed)`);
      }
    } catch (e) { say('❌', `${v.name}: ${url} - ${String((e as Error).message).split('\n')[0]}`); }
    finally { await ctx.close().catch(() => {}); }
    console.log(`>>> [STEP ${n}/${total}] ${v.name}: ${url} ✔ done`);
  }
  const bad = report.filter((r) => r.s === '❌').length, warn = report.filter((r) => r.s === '⚠️').length;
  console.log('#'.repeat(64)); console.log(`>>> ${bad ? '❌ CHECK FINISHED WITH PROBLEMS' : '✅ FLOW COMPLETED SUCCESSFULLY: Visual check'}`);
  console.log(`    Result: ${report.length - bad - warn} ok, ${warn} warning(s), ${bad} problem(s). Accept a changed look as the new known-good: VISUAL_UPDATE=1`); console.log('#'.repeat(64));
  expect(bad, report.filter((r) => r.s === '❌').map((r) => r.t).join('\n')).toBe(0);
});
