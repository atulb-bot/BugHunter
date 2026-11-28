import { test, expect, Page } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from '../utils/test-context';
import { openProductByName } from '../utils/open-by-name';
import { softFail } from '../utils/soft';

/**
 * INSPECT A PRODUCT (read-only): what is set in each section of the product's left menu.
 *   INSPECT_PRODUCT="QA Ib6o8e FE"  npm run inspect:product
 * Nothing is changed (no Next / Save is pressed).
 */
const say = (s: '✅' | '⚠️' | '❌', t: string) => console.log(`>>> CHECK ${s} ${t}`);
const SECTIONS = ['General Settings', 'Payment & Pricing', 'Sales/Checkout Page', 'After Purchase', 'Bump', 'Set Rules', 'Email', 'Conversion API'];

async function paneText(p: Page) {
  const next = p.getByRole('button', { name: /^\s*Next\s*$/ }).first();
  const pane = (await next.count()) ? next.locator('xpath=ancestor::*[not(.//*[normalize-space(.)="General Settings"])][last()]') : p.locator('main');
  return ((await pane.innerText().catch(() => '')) || '').replace(/\s+\n/g, '\n');
}

test('Inspect a product: what is set in each section', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);
  const name = (process.env.INSPECT_PRODUCT || '').trim();
  expect(name, 'Give the product name: INSPECT_PRODUCT="..." (dashboard: Product name)').not.toBe('');
  console.log('='.repeat(64)); console.log(`>>> FLOW STARTED: Inspect product "${name}" (read-only)`); console.log('='.repeat(64));
  const login = new LoginPage(page, new TestContext('regular'));
  await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
  await openProductByName(page, name);
  say('✅', `Product found: ${page.url()}`);
  // which sections have the green "done" tick in the menu
  const ticks: Record<string, boolean> = {};
  for (const sec of SECTIONS) {
    const item = page.getByText(new RegExp(`^\\s*${sec.replace(/[/&]/g, (m) => '\\' + m)}\\s*$`)).first();
    ticks[sec] = await item.locator('xpath=ancestor::*[self::a or self::button or self::li or self::div][1]').locator('svg[class*="green" i], [class*="check" i], [class*="success" i]').count().then((n) => n > 0).catch(() => false);
  }
  let n = 0;
  for (const sec of SECTIONS) {
    n++; console.log(`>>> [STEP ${n}/${SECTIONS.length}] ${sec} ...`);
    const item = page.getByText(new RegExp(`^\\s*${sec.replace(/[/&]/g, (m) => '\\' + m)}\\s*$`)).first();
    if (!(await item.isVisible().catch(() => false))) { say('⚠️', `${sec}: not in the menu`); console.log(`>>> [STEP ${n}/${SECTIONS.length}] ${sec} ✔ done`); continue; }
    await item.click().catch(softFail('inspect-product.spec.ts:42 click')); await page.waitForTimeout(2500);
    if (sec === 'Payment & Pricing') {
      const prov = page.getByRole('button', { name: 'Payment Providers' });
      if (await prov.isVisible().catch(() => false)) { await prov.click().catch(softFail('inspect-product.spec.ts:45 click')); await page.waitForTimeout(1500); }
    }
    const t = await paneText(page);
    const has = (re: RegExp) => re.test(t);
    if (sec === 'Payment & Pricing') {
      const active = [...t.matchAll(/([A-Z][^\n]{2,60}?)\s*\n?\s*Active/g)].map((m) => m[1].trim()).filter((x) => !/inactive/i.test(x));
      const inactive = [...t.matchAll(/([A-Z][^\n]{2,60}?)\s*\n?\s*Inactive/g)].map((m) => m[1].trim());
      const price = (t.match(/(?:₹|\$|INR|USD)\s?[\d,.]+/) || [''])[0];
      say(active.length ? '✅' : '❌', `Payment & Pricing: active gateway(s): ${active.join(', ') || 'none'}${inactive.length ? ` | inactive: ${inactive.join(', ')}` : ''}${price ? ` | price ${price}` : ''}`);
    } else if (sec === 'Sales/Checkout Page') {
      const pages = (t.match(/[^\n]*(Sales|Checkout)[^\n]*/g) || []).filter((l) => l.length < 80).slice(0, 6);
      say(ticks[sec] ? '✅' : '⚠️', `Sales/Checkout Page: ${pages.join(' | ') || 'no page names found'}`);
    } else if (sec === 'Bump') {
      const enabled = await page.getByRole('checkbox', { name: /Enable Bump Offers/i }).isChecked().catch(() => null);
      const empty = has(/No bump products yet/i);
      const bumps = (t.match(/[^\n]*bump[^\n]*/gi) || []).filter((l) => !/enable bump|configure|bump products|no bump|add bump|tip/i.test(l)).slice(0, 5);
      say(empty ? '⚠️' : '✅', `Bump: offers ${enabled === null ? '?' : enabled ? 'enabled' : 'disabled'}; ${empty ? 'no bump products' : `bumps: ${bumps.join(' | ') || 'listed'}`}`);
    } else if (sec === 'Set Rules') {
      const none = has(/No rules set yet/i);
      const rules = (t.match(/[^\n]*(webhook|purchased|abandon|autorespond)[^\n]*/gi) || []).slice(0, 6);
      say(none ? '⚠️' : '✅', `Set Rules: ${none ? 'no rules' : rules.join(' | ') || 'rules listed'}`);
    } else if (sec === 'Email') {
      const on = await page.getByRole('checkbox', { name: /Enable Cart Abandonment/i }).isChecked()
        .catch(async () => page.locator('div').filter({ hasText: /^\s*Enable Cart Abandonment/ }).locator('input[type="checkbox"]').first().isChecked().catch(() => null));
      say(on ? '✅' : '⚠️', `Email: cart abandonment ${on === null ? 'unknown' : on ? 'ON' : 'OFF'}`);
    } else {
      say(ticks[sec] ? '✅' : '⚠️', `${sec}: ${ticks[sec] ? 'completed (ticked in the menu)' : 'not ticked'} - ${t.split('\n').filter(Boolean).slice(1, 3).join(' / ').slice(0, 140)}`);
    }
    console.log(`>>> [STEP ${n}/${SECTIONS.length}] ${sec} ✔ done`);
  }
  console.log('#'.repeat(64)); console.log(`>>> ✅ FLOW COMPLETED SUCCESSFULLY: Inspect product "${name}" (nothing was changed)`); console.log('#'.repeat(64));
});
