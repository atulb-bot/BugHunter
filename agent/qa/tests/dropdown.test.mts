/**
 * utils/dropdown.ts against plain local HTML pages (a real browser, nothing on FlexiFunnels):
 * slow lists, lists that only fill on the second opening, exact vs similar names, native <select>, missing option / trigger.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, type Browser, type Page } from '@playwright/test';
import { pickOption, matchOption, DropdownError } from '../../../utils/dropdown.ts';

let browser: Browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

/** The app's kind of dropdown: a trigger div; clicking it shows an absolute menu whose options arrive after `delay` ms. */
const appDropdown = (opts: { items: string[]; delay?: number; emptyFirstOpen?: boolean }) => `<!doctype html><body>
<div id="trig" style="border:1px solid #999;padding:6px;width:260px">Select a sales page</div>
<div id="menu" class="absolute z-10" style="display:none;position:absolute;background:#fff"></div>
<script>
  const items = ${JSON.stringify(opts.items)}; let opens = 0;
  const trig = document.getElementById('trig'), menu = document.getElementById('menu');
  trig.onclick = () => {
    opens++; menu.innerHTML = ''; menu.style.display = 'block';
    if (${!!opts.emptyFirstOpen} && opens === 1) return;           // first opening: the list never loads
    setTimeout(() => { for (const t of items) { const li = document.createElement('li'); li.textContent = t;
      li.onclick = () => { trig.textContent = t; menu.style.display = 'none'; }; menu.appendChild(li); } }, ${opts.delay ?? 0});
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.style.display = 'none'; });
</script></body>`;
async function page(html: string): Promise<Page> { const p = await browser.newPage(); await p.setContent(html); return p; }

test('matchOption: exact first, contains only when allowed, RegExp as given', () => {
  const list = ['FE Sales', 'OTO1 Sales (Published)', 'OTO1 Sales copy', 'OTO1 Sales'];
  assert.equal(matchOption(list, 'oto1 sales'), 3);                  // exact wins over the earlier similar ones
  assert.equal(matchOption(['OTO1 Sales (Published)'], 'OTO1 Sales'), -1); // exact required by default
  assert.equal(matchOption(['OTO1 Sales (Published)'], 'OTO1 Sales', false), 0);
  assert.equal(matchOption(list, /^FE /), 0);
  assert.equal(matchOption([], 'x'), -1);
});

test('waits for a list that loads late and picks the exact option (not a similar one)', async () => {
  const p = await page(appDropdown({ items: ['FE Sales', 'OTO1 Sales copy', 'OTO1 Sales'], delay: 1500 }));
  const got = await pickOption(p, p.locator('#trig'), { option: 'OTO1 Sales', what: 'sales page', waitMs: 5000 });
  assert.equal(got, 'OTO1 Sales');
  assert.equal(await p.locator('#trig').innerText(), 'OTO1 Sales');
  await p.close();
});

test('opens the dropdown again when the first opening shows nothing', async () => {
  const p = await page(appDropdown({ items: ['QA Project A', 'QA Project B'], emptyFirstOpen: true }));
  const lines: string[] = [];
  const got = await pickOption(p, p.locator('#trig'), { option: 'QA Project B', what: 'project', waitMs: 1500, log: (m) => lines.push(m) });
  assert.equal(got, 'QA Project B');
  assert.ok(lines.some((l) => /opening it again/.test(l)), lines.join('\n'));
  await p.close();
});

test('missing option: DropdownError listing what was offered, and nothing is picked', async () => {
  const p = await page(appDropdown({ items: ['FE Sales', 'DS1 Sales'] }));
  await assert.rejects(pickOption(p, p.locator('#trig'), { option: 'OTO2 Sales', what: 'sales page', waitMs: 800, attempts: 2 }),
    (e: unknown) => e instanceof DropdownError && /OTO2 Sales/.test(e.message) && e.offered.includes('FE Sales'));
  assert.equal(await p.locator('#trig').innerText(), 'Select a sales page'); // never fell back to another option
  await p.close();
});

test('exact by default: a longer similar name is NOT picked; contains only with exact: false', async () => {
  const p = await page(appDropdown({ items: ['OTO1 Sales (Published)'] }));
  await assert.rejects(pickOption(p, p.locator('#trig'), { option: 'OTO1 Sales', what: 'sales page', waitMs: 600, attempts: 1 }), DropdownError);
  const got = await pickOption(p, p.locator('#trig'), { option: 'OTO1 Sales', what: 'sales page', exact: false, waitMs: 2000 });
  assert.equal(got, 'OTO1 Sales (Published)');
  await p.close();
});

test('native <select>: picks by label and checks the value', async () => {
  const p = await page('<select id="s"><option>Percentage</option><option>Fixed fee</option></select>');
  assert.equal(await pickOption(p, p.locator('#s'), { option: 'Fixed fee', what: 'commission type' }), 'Fixed fee');
  assert.equal(await p.locator('#s').evaluate((e) => (e as HTMLSelectElement).value), 'Fixed fee');
  await assert.rejects(pickOption(p, p.locator('#s'), { option: 'Free', what: 'commission type' }), DropdownError);
  await p.close();
});

test('optional trigger that is not on the screen returns null; a required one throws', async () => {
  const p = await page('<p>nothing here</p>');
  assert.equal(await pickOption(p, p.locator('#nope'), { option: 'x', what: 'project', optional: true, triggerMs: 300 }), null);
  await assert.rejects(pickOption(p, p.locator('#nope'), { option: 'x', what: 'project', triggerMs: 300 }), DropdownError);
  await p.close();
});
