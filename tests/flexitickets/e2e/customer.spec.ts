import { test } from '@playwright/test';
import { QaCases, must } from '../../../utils/qa-cases';
import { HelpdeskPortalPage, loadPortalCustomer } from '../../../pages/HelpdeskPortalPage';
import { customer, nextName, recordTicket } from './_e2e';

/**
 * FlexiTickets E2E - A. Customer portal: login / logout / session, search, articles (drafts hidden), ticket form
 * validation, long / emoji / Hindi / HTML text, attachments, double submit, My tickets, dark mode, mobile, keyboard.
 * About 6 tickets (QA-AUTO-<date>-<n>). Nothing is deleted.   npm run tickets:e2e:customer
 */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n%%EOF');
const DRAFTS = ['How to create a support ticket', 'How to submit a support ticket', 'E2E Test Article'];

test('FlexiTickets E2E: customer portal', async ({ browser }, info) => {
  test.setTimeout(60 * 60 * 1000);
  const cfg = loadPortalCustomer();
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const c = new HelpdeskPortalPage(await ctx.newPage(), cfg.portalUrl);
  c.page.setDefaultTimeout(20000);
  const qa = new QaCases('flexitickets-e2e', 'Customer portal', () => c.page, info);
  const submitted = async () => { await c.page.waitForURL(/#\/tickets\/\d+/, { timeout: 30000 }); return c.shownNumber(); };

  await qa.case('C-01', 'Sign in with a wrong password', 'Login', async () => {
    await c.go('login');
    await c.page.getByPlaceholder('you@company.com').fill(cfg.email);
    await c.page.locator('input[type=password]').first().fill('wrong-password-qa');
    await c.page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
    must(await c.seen(c.page.getByText('These credentials do not match our records.'), 10000), 'no error message');
    must(/#\/login/.test(c.page.url()), 'left the sign-in page');
  });

  await qa.case('C-02', 'Sign in; session survives refresh and browser Back', 'Login', async () => {
    await c.signIn(cfg.email, cfg.password);
    await c.go('tickets'); await c.page.reload(); await c.page.waitForLoadState('networkidle').catch(() => {});
    must(await c.isSignedIn(), 'signed out after refresh');
    await c.page.goBack().catch(() => {}); await c.page.waitForTimeout(1500);
    must(await c.isSignedIn(), 'signed out after Back');
  });

  // ---------- search / articles ----------
  for (const [id, q, expectHit] of [['C-04a', 'ssss', true], ['C-04b', 'zzqqxx-no-such-article', false], ['C-04c', '', null], ['C-04d', `<b>"%'&`, false]] as const) {
    await qa.case(id, `Search "${q || '(blank)'}"`, 'Search', async () => {
      await c.go('');
      const box = c.page.getByPlaceholder('Search for answers…');
      await box.fill(q); await box.press('Enter');
      await c.page.waitForLoadState('networkidle').catch(() => {}); await c.page.waitForTimeout(1500);
      const txt = await c.text();
      must(!/error|exception|went wrong/i.test(txt.slice(0, 3000)), 'error shown');
      const hit = /sssssssssssss/i.test(txt) && /search/i.test(c.page.url());
      if (expectHit === true) must(hit, 'the published article was not found');
      if (expectHit === false) must(!/sssssssssssss\s*\n.*\d+ (view|min)/i.test(txt) || !hit, 'unexpected results');
      return c.page.url().replace(cfg.portalUrl, '');
    });
  }

  await qa.case('C-05', 'Popular search, category and article page open; Helpful feedback', 'Articles', async () => {
    await c.go('');
    await c.page.getByRole('link', { name: 'sssssssssssss' }).first().click();
    await c.page.waitForLoadState('networkidle').catch(() => {});
    must(/#\/articles\//.test(c.page.url()), 'article did not open');
    const yes = c.page.getByRole('button', { name: /^(Yes|👍|Helpful)/i }).first();
    if (await c.seen(yes, 4000)) { await yes.click(); await c.page.waitForTimeout(1500); return `feedback: ${(await c.text()).match(/thank[^\n]*/i)?.[0] || 'clicked'}`; }
    return 'no Helpful buttons on the article';
  });

  await qa.case('C-06', 'Draft articles are not visible to customers (search + category)', 'Articles', async () => {
    const found: string[] = [];
    for (const d of DRAFTS) {
      await c.go(`search?q=${encodeURIComponent(d)}`);
      const box = c.page.getByPlaceholder(/Search/).first();
      if (await c.seen(box, 3000)) { await box.fill(d); await box.press('Enter'); await c.page.waitForTimeout(1500); }
      if (await c.seen(c.page.getByRole('link', { name: new RegExp(d, 'i') }).first(), 2000)) found.push(d);
    }
    await c.go('kb/categories/1');
    for (const d of DRAFTS) if (await c.seen(c.page.getByText(new RegExp(d, 'i')).first(), 1500)) found.push(`${d} (category)`);
    must(!found.length, `drafts visible: ${found.join(', ')}`);
  });

  // ---------- ticket form ----------
  await qa.case('C-07', 'Submit stays disabled until Subject, "Joined before 2026?" and Description are filled', 'Mandatory fields', async () => {
    await c.go('tickets/new');
    const submit = c.page.getByRole('button', { name: 'Submit ticket' });
    const subj = c.page.getByPlaceholder('A short summary of your issue');
    const joined = c.page.getByRole('checkbox', { name: /Joined before 2026/ });
    must(await submit.isDisabled(), 'enabled on an empty form');
    await subj.fill('QA-AUTO validation (not submitted)'); await joined.check();
    must(await submit.isDisabled(), 'enabled without a description');
    await c.typeIn(c.editor(), 'Validation only.');
    await joined.uncheck();
    must(await submit.isDisabled(), 'enabled without "Joined before 2026?"');
    await joined.check(); await subj.fill('');
    must(await submit.isDisabled(), 'enabled without a subject');
    const hint = (await c.page.getByText(/Still needed|required/i).first().innerText().catch(() => '')).trim();
    return hint ? `hint: ${hint}` : 'Submit disabled (no hint naming the field)';
  });

  await qa.case('C-08a', 'Very long subject (300 chars) and body (5,000 chars)', 'Boundary', async () => {
    const base = nextName('Long text');
    const subject = (base + ' ' + 'L'.repeat(300)).slice(0, 300);
    await c.fillTicket({ type: 'Question', subject, description: 'Long body. ' + 'x'.repeat(4990) });
    await c.page.getByRole('button', { name: 'Submit ticket' }).click();
    const ok = await c.page.waitForURL(/#\/tickets\/\d+/, { timeout: 20000 }).then(() => true).catch(() => false);
    if (!ok) { const msg = (await c.page.getByText(/too long|maximum|characters/i).first().innerText().catch(() => '')).trim(); must(msg, 'not submitted and no message'); return `refused: ${msg}`; }
    const n = await c.shownNumber(); recordTicket('C-08a', base, n);
    const shown = (await c.text()).includes(subject) ? 'full subject shown' : 'subject CUT (not the full 300 characters)';
    must(shown === 'full subject shown', `#${n}: ${shown}`);
    return `#${n}`;
  });

  await qa.case('C-08b', 'Emoji and Hindi text are kept exactly', 'Input', async () => {
    const subject = nextName('Emoji हिंदी टिकट 🎉✅');
    const body = 'नमस्ते, मेरा भुगतान नहीं हुआ 😟 — please help. ñ ü 中文';
    await c.fillTicket({ type: 'Question', subject, description: body });
    await c.page.getByRole('button', { name: 'Submit ticket' }).click();
    const n = await submitted(); recordTicket('C-08b', subject, n);
    const txt = await c.text();
    must(txt.includes(subject), 'subject changed'); must(txt.includes(body), 'description changed');
    return `#${n}`;
  });

  await qa.case('C-09', 'HTML / script text shows as plain text and does not run', 'Security', async () => {
    let dialog = false; c.page.on('dialog', (d) => { dialog = true; d.dismiss().catch(() => {}); });
    const subject = nextName('<img src=x onerror=alert(1)> <b>bold</b>');
    await c.fillTicket({ type: 'Question', subject, description: '<script>alert("qa")</script> plain text check' });
    await c.page.getByRole('button', { name: 'Submit ticket' }).click();
    const n = await submitted(); recordTicket('C-09', subject, n);
    await c.page.waitForTimeout(2000);
    must(!dialog, 'a script ran (alert dialog)');
    must((await c.text()).includes('<b>bold</b>'), 'HTML was rendered instead of shown as text');
    return `#${n}`;
  });

  await qa.case('C-10', 'Attach PNG + PDF + a third file, remove the third before submitting -> exactly 2 files', 'Attachments', async () => {
    const subject = nextName('Attachments PNG + PDF');
    await c.fillTicket({ type: 'Incident', subject, description: 'Two files attached, a third one removed before submit.' });
    await c.page.locator('input[type=file]').first().setInputFiles([
      { name: 'qa-auto-a.png', mimeType: 'image/png', buffer: PNG }, { name: 'qa-auto-b.pdf', mimeType: 'application/pdf', buffer: PDF }, { name: 'qa-auto-remove.png', mimeType: 'image/png', buffer: PNG }]);
    await c.page.waitForTimeout(1500);
    const row = c.page.locator('li, div').filter({ hasText: /^qa-auto-remove\.png/ }).last();
    await row.getByRole('button').last().click();
    must(!(await c.seen(c.page.getByText('qa-auto-remove.png'), 2000)), 'could not remove the third file');
    await c.page.getByRole('button', { name: 'Submit ticket' }).click();
    const n = await submitted(); recordTicket('C-10', subject, n);
    const txt = await c.text();
    must(txt.includes('qa-auto-a.png') && txt.includes('qa-auto-b.pdf'), 'attachments missing on the ticket');
    must(!txt.includes('qa-auto-remove.png'), 'the removed file was submitted');
    return `#${n}`;
  });

  await qa.case('C-11', 'Unsupported file (.exe) and a file over 50 MB are refused before submitting', 'Attachments', async () => {
    await c.go('tickets/new');
    const input = c.page.locator('input[type=file]').first();
    await input.setInputFiles({ name: 'qa-auto-bad.exe', mimeType: 'application/x-msdownload', buffer: Buffer.from('MZ') });
    await c.page.waitForTimeout(1500);
    const exeKept = await c.seen(c.page.getByText('qa-auto-bad.exe'), 1500);
    const exeMsg = (await c.page.getByText(/not (allowed|supported)|file type|can.t upload/i).first().innerText().catch(() => '')).trim();
    await input.setInputFiles({ name: 'qa-auto-big.png', mimeType: 'image/png', buffer: Buffer.alloc(51 * 1024 * 1024) });
    await c.page.waitForTimeout(2500);
    const bigKept = await c.seen(c.page.getByText('qa-auto-big.png'), 1500);
    const bigMsg = (await c.page.getByText(/too (large|big)|50 ?MB|exceeds/i).first().innerText().catch(() => '')).trim();
    must(!exeKept || exeMsg, '.exe accepted with no message');
    must(!bigKept || bigMsg, '51 MB file accepted with no message');
    return `exe: ${exeMsg || 'not added'}; 51MB: ${bigMsg || 'not added'}`;
  });

  await qa.case('C-12', 'Double-click Submit creates only one ticket', 'Duplicate', async () => {
    const subject = nextName('Double click submit');
    await c.fillTicket({ type: 'Question', subject, description: 'Double-click check.' });
    await c.page.getByRole('button', { name: 'Submit ticket' }).dblclick();
    const n = await submitted(); recordTicket('C-12', subject, n);
    await c.go('tickets'); await c.page.waitForTimeout(2000);
    const count = await c.page.getByText(subject.split(' ')[0] + ' ', { exact: false }).count();
    must(count <= 1, `${count} tickets with this subject`);
    return `#${n}, ${count} in My tickets`;
  });

  await qa.case('C-13', 'Confirmation: ticket number, in My tickets, home count goes up', 'Positive', async () => {
    await c.go('');
    const before = Number(((await c.text()).match(/(\d+) open request/) || [])[1] || 0);
    const subject = nextName('Count check');
    await c.fillTicket({ type: 'Question', subject, description: 'Home count check.' });
    await c.page.getByRole('button', { name: 'Submit ticket' }).click();
    const n = await submitted(); recordTicket('C-13', subject, n);
    must(n > 0, 'no ticket number');
    await c.go('');
    const after = Number(((await c.text()).match(/(\d+) open request/) || [])[1] || 0);
    must(after === before + 1, `home open count ${before} -> ${after}`);
    await c.go('tickets');
    must(await c.seen(c.page.getByText(`#${n}`, { exact: true }).first(), 10000), 'not in My tickets');
    return `#${n}, open ${before} -> ${after}`;
  });

  await qa.case('C-14', 'My tickets: Open / Resolved / All filters', 'My tickets', async () => {
    await c.go('tickets');
    const out: string[] = [];
    for (const f of ['Open', 'Resolved', 'All tickets']) {
      const b = c.page.getByRole('button', { name: new RegExp(f) }).or(c.page.getByRole('tab', { name: new RegExp(f) })).first();
      if (await c.seen(b, 3000)) { await b.click(); await c.page.waitForTimeout(1000); out.push(`${f}: ${await c.page.getByText(/^#\d+$/).count()}`); }
    }
    must(out.length >= 2, 'filters not found');
    return out.join(', ');
  });

  await qa.case('C-17a', 'Dark mode toggle', 'UI', async () => {
    await c.go('');
    await c.page.getByRole('button', { name: /dark mode/i }).click();
    await c.page.waitForTimeout(800);
    const dark = await c.page.evaluate(() => document.documentElement.classList.contains('dark') || getComputedStyle(document.body).backgroundColor);
    await c.page.screenshot({ path: 'agent-reports/qa-suites/flexitickets-e2e/shots/C-17a-dark.png', fullPage: false });
    await c.page.getByRole('button', { name: /light mode|dark mode/i }).click().catch(() => {});
    return `dark: ${dark}`;
  });

  await qa.case('C-17b', 'Mobile 390 px, tablet 820 px, desktop: no horizontal scroll on home / form / My tickets', 'UI', async () => {
    const bad: string[] = [];
    for (const [w, h] of [[390, 844], [820, 1180], [1440, 900]]) {
      await c.page.setViewportSize({ width: w, height: h });
      for (const r of ['', 'tickets/new', 'tickets']) {
        await c.go(r);
        const over = await c.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (over > 4) bad.push(`${w}px ${r || 'home'} +${over}px`);
        await c.page.screenshot({ path: `agent-reports/qa-suites/flexitickets-e2e/shots/C-17b-${w}-${r.replace(/\W/g, '') || 'home'}.png` });
      }
    }
    await c.page.setViewportSize({ width: 1440, height: 900 });
    must(!bad.length, `content wider than the screen: ${bad.join('; ')}`);
  });

  await qa.case('C-17c', 'Keyboard only: fill and submit a ticket with Tab / Space / Enter', 'Accessibility', async () => {
    const subject = nextName('Keyboard only');
    await c.go('tickets/new');
    await c.page.getByPlaceholder('A short summary of your issue').focus();
    await c.page.keyboard.type(subject);
    await c.page.keyboard.press('Tab'); // Type
    await c.page.keyboard.press('Enter'); await c.page.keyboard.press('ArrowDown'); await c.page.keyboard.press('Enter');
    await c.page.keyboard.press('Tab'); await c.page.keyboard.press('Space'); // Joined before
    let guard = 0;
    while (guard++ < 25 && !(await c.page.evaluate(() => (document.activeElement as HTMLElement)?.isContentEditable))) await c.page.keyboard.press('Tab');
    must(guard < 25, 'could not reach the description with Tab');
    await c.page.keyboard.type('Typed with the keyboard only.');
    guard = 0;
    while (guard++ < 40 && !(await c.page.evaluate(() => (document.activeElement as HTMLElement)?.innerText?.trim() === 'Submit ticket'))) await c.page.keyboard.press('Tab');
    must(guard < 40, 'could not reach Submit with Tab');
    await c.page.keyboard.press('Enter');
    const n = await submitted(); recordTicket('C-17c', subject, n);
    return `#${n}`;
  });

  await qa.case('C-03', 'Sign out; My tickets and a ticket URL then ask to sign in', 'Login', async () => {
    await c.signOut();
    await c.go('tickets'); await c.page.waitForTimeout(2000);
    const t1 = await c.text();
    must(/sign in/i.test(t1) && !/Hi \w+, here are your tickets/.test(t1), 'My tickets still shown after sign out');
    await c.go('tickets/1055'); await c.page.waitForTimeout(2000);
    must(!(await c.text()).includes('QA-AUTO-'), 'a ticket is visible after sign out');
  });

  qa.blocked('C-18', 'Guest (signed-out) ticket with the picture code', 'Guest', 'needs a person to type the picture code - run tickets:portal and type it when asked', 'Manual');
  qa.blocked('C-15', 'Customer close + reopen', 'My tickets', 'covered in the Round trip suite (RT-*-6)', 'Skipped');
  await ctx.close();
  qa.finish();
});
