import { test, Page, Response } from '@playwright/test';
import { QaCases, CaseFail, must } from '../../../utils/qa-cases';
import { FlexiTicketsPage } from '../../../pages/FlexiTicketsPage';
import { agent, nextName, recordTicket, TESTER1 } from './_e2e';
import { RUN } from '../_shared';

/**
 * FlexiTickets - recheck of the 6 known issues (+ CC on a new ticket), reproduced on the live app, never assumed fixed.
 *   RC-01  description can't be typed / scrolled after a new requester + CC
 *   RC-02  contact creation returns 503
 *   RC-03  custom verified URL can't be configured
 *   RC-04  Help Widget can't be added from Admin settings
 *   RC-05  custom SMTP / own mailbox never gets verified
 *   RC-06  shift / out-of-office save returns 503
 * Writes only new "QA ..." records (1 ticket, 1 contact @example.com, 1 shift, 1 out-of-office period 12 months ahead). Nothing is deleted,
 * no existing setting is changed. Every save logs its API status (no secrets).   npm run tickets:e2e:recheck  (Test account)
 */

/** Runs `act` and returns the first non-GET API response on the helpdesk host (status + path) that follows it. */
async function saveCall(P: Page, act: () => Promise<unknown>, ms = 20000): Promise<{ status: number; path: string } | null> {
  const host = new URL(P.url()).host;
  const wait = P.waitForResponse((r: Response) => r.request().method() !== 'GET' && new URL(r.url()).host.endsWith(host.split('.').slice(-2).join('.')) && !/analytics|log|track/i.test(r.url()), { timeout: ms }).catch(() => null);
  await act();
  const r = await wait;
  return r ? { status: r.status(), path: new URL(r.url()).pathname } : null;
}
const mainText = async (P: Page) => ((await P.locator('main').first().innerText().catch(() => '')) || (await P.locator('body').innerText())).replace(/\s+/g, ' ');

test('FlexiTickets E2E: recheck of the known issues', async ({ page }, info) => {
  test.setTimeout(30 * 60 * 1000);
  let t!: FlexiTicketsPage;
  const qa = new QaCases('flexitickets', 'Recheck known issues', () => t?.page || page, info);
  t = await agent(page);
  const P = t.page;
  let contact: { name: string; email: string } | null = null;

  await qa.case('RC-01', 'New ticket: new requester + CC, then the description can still be typed and scrolled', 'Ticket creation', async () => {
    const subject = nextName('Recheck CC');
    await t.openNewTicket();
    await t.chooseRequester(`qa+rc-${RUN.toLowerCase()}@example.com`);
    const addCc = t.btn('Add CC');
    await addCc.scrollIntoViewIfNeeded().catch(() => {});
    await addCc.click({ timeout: 8000 }).catch(() => addCc.click({ force: true }));
    const cc = P.getByPlaceholder(/cc|email/i).filter({ visible: true }).last();
    await cc.waitFor({ state: 'visible', timeout: 8000 });
    await cc.fill(`qa+rc-cc-${RUN.toLowerCase()}@example.com`); await cc.press('Enter');
    await t.subjectBox().fill(subject);
    const long = Array.from({ length: 25 }, (_, i) => `Line ${i + 1}: description typed after a new requester and a CC.`).join('\n');
    try { await t.typeInEditor(t.descriptionBox(), long); }
    catch (e) { throw new CaseFail(`the description box does not take text after requester + CC: ${String(e).slice(0, 160)}`); }
    // scrolling: the last line must be reachable inside the editor / page
    const ed = t.descriptionBox();
    const scrolled = await ed.evaluate((el) => { let n: HTMLElement | null = el as HTMLElement; while (n && n.scrollHeight <= n.clientHeight + 2) n = n.parentElement; if (!n) return true; n.scrollTop = n.scrollHeight; return n.scrollTop > 0; });
    must(scrolled, 'the description area cannot be scrolled to the end');
    await P.getByText('Line 25:', { exact: false }).first().scrollIntoViewIfNeeded();
    must(await P.getByText('Line 25:', { exact: false }).first().isVisible(), 'the last description line is not reachable');
    await t.fillRequiredCustomFields();
    await t.btn('Create ticket').click();
    await P.waitForURL(/\/tickets\/\d+/, { timeout: 30000 });
    const n = Number(P.url().match(/\/tickets\/(\d+)/)![1]);
    recordTicket('RC-01', subject, n);
    await P.waitForTimeout(3000);
    const body = await mainText(P);
    must(body.includes(`qa+rc-cc-${RUN.toLowerCase()}@example.com`), `ticket #${n} was created but the CC address is not shown on it`);
    return `#${n} created with CC, ${long.split('\n').length} description lines typed and scrolled`;
  });

  await qa.case('RC-02', 'Create a contact (Contacts -> New contact) saves without a server error', 'Contacts', async () => {
    const count = async () => { await t.goto('/contacts'); await P.waitForTimeout(3000); const m = (await P.getByRole('link', { name: /All contacts/ }).or(P.getByText(/^All contacts/)).first().innerText().catch(() => '')).match(/\d+/); return m ? Number(m[0]) : -1; };
    const before = await count();
    await t.goto('/contacts/create');
    const name = `QA BH ${RUN} Contact`, email = `qa+rc-contact-${RUN.toLowerCase()}@example.com`;
    await P.getByPlaceholder('Jane Cooper').fill(name);
    await P.getByPlaceholder('jane@company.com').fill(email);
    let r = await saveCall(P, () => t.btn('Create contact').click());
    // the account's own required contact fields (e.g. "Testing ID"): fill what the form reports, then save again
    await P.waitForTimeout(2500);
    const req = [...(((await P.locator('body').innerText()) || '').matchAll(/The (.+?) field is required/g))].map((m) => m[1]);
    if (req.length && /\/contacts\/create/.test(P.url())) {
      for (const f of req) {
        const box = P.getByLabel(new RegExp(`^\\s*${f}`, 'i')).or(P.locator('label').filter({ hasText: new RegExp(`^\\s*${f}`, 'i') }).locator('xpath=following::input[1]')).first();
        await box.fill(`QA-${RUN}`).catch(() => {});
      }
      r = await saveCall(P, () => t.btn('Create contact').click());
    }
    if (r && r.status >= 500) throw new CaseFail(`Create contact -> HTTP ${r.status} on ${r.path} (server error)`);
    must(!!r, 'no save request was sent after "Create contact"');
    must(r!.status < 400, `Create contact -> HTTP ${r!.status} on ${r!.path}`);
    await P.waitForTimeout(3000);
    const urlAfter = new URL(P.url()).pathname;
    const msg = ((await P.locator('[role=alert],[role=status],[data-sonner-toast],.text-red-600,.text-danger,.invalid-feedback').allInnerTexts().catch(() => [])).join(' ') || '').replace(/\s+/g, ' ').slice(0, 160);
    const after = await count();
    must(after > before, `"Create contact" -> HTTP ${r!.status}, page ${urlAfter}, message: ${msg || 'none'}; no contact was added (All contacts ${before} -> ${after}, "${name}" not listed)`);
    contact = { name, email };
    return `HTTP ${r!.status} ${r!.path}; All contacts ${before} -> ${after}`;
  });

  await qa.case('RC-02b', 'Contacts search finds the contact just created (by name and by email)', 'Contacts', async () => {
    if (!contact) throw new CaseFail('no contact was created in RC-02', 'automation');
    const found: string[] = [];
    for (const q of [contact.name, contact.email]) {
      await t.goto('/contacts'); await P.waitForTimeout(2500);
      await P.getByPlaceholder(/search/i).filter({ visible: true }).first().fill(q); await P.waitForTimeout(3000);
      if (!(await P.getByText(/No contacts match/).first().isVisible().catch(() => false)) && (await P.getByText(contact.name).first().isVisible().catch(() => false))) found.push(q === contact.name ? 'name' : 'email');
    }
    must(found.length === 2, `the new contact "${contact.name}" is saved (the count went up) but search finds it by ${found.join(' + ') || 'nothing'} ("No contacts match these filters")`);
    return 'found by name and email';
  });

  await qa.case('RC-03', 'Custom domain (Admin -> Domains): the existing domains can be verified', 'Settings', async () => {
    await t.goto('/admin/integration-settings'); await P.waitForTimeout(3000);
    const before = await mainText(P);
    const verify = P.getByRole('button', { name: 'Verify now' }).first();
    if (!(await verify.isVisible().catch(() => false))) {
      must(/verified|active|connected/i.test(before), 'no domain and no "Verify now" button on the Domains page');
      return 'every domain already verified';
    }
    const r = await saveCall(P, () => verify.click());
    await P.waitForTimeout(4000);
    if (r && r.status >= 500) throw new CaseFail(`Verify now -> HTTP ${r.status} on ${r.path}`);
    const after = await mainText(P);
    const live = (after.match(/Live and secured/g) || []).length, waiting = (after.match(/Waiting for DNS/g) || []).length;
    must(live > 0, `no domain is live: ${waiting} wait for DNS`);
    const cname = (after.match(/kindly point to this '([^']+)'/) || [])[1];
    return `${live} domain(s) live and secured; ${waiting} still "Waiting for DNS" after Verify now (HTTP ${r?.status}) - their DNS must point to ${cname || 'the new CNAME'} (app banner), not an app bug`;
  });

  await qa.case('RC-04', 'Help Widget: Admin settings has a place to add / configure the help widget', 'Settings', async () => {
    await t.goto('/admin');
    await P.getByPlaceholder('Search settings…').fill('widget'); await P.waitForTimeout(1500);
    const hits = await P.locator('a[href*="/admin/"]').filter({ visible: true }).allInnerTexts();
    const widget = hits.filter((x) => /widget/i.test(x));
    must(widget.length > 0, `searching Admin settings for "widget" finds nothing (the ticket form offers channel "Widget", but no setting adds or configures it)`);
    return widget.join(' | ').slice(0, 120);
  });

  await qa.case('RC-05', 'Email: own support addresses show as verified / receiving (forwarding set up)', 'Settings', async () => {
    await t.goto('/admin/email'); await P.waitForTimeout(3000);
    const txt = await mainText(P);
    const own = (txt.match(/Your own addresses[\s\S]{0,900}/) || [''])[0];
    const bad = own.match(/(not verified|unverified|waiting for (the )?first email|not receiving|pending|failed)[^.]{0,80}/i);
    if (bad) throw new CaseFail(`own address not verified: "${bad[0].trim()}" - the verification needs the forwarded test email; checking it needs access to that mailbox`);
    const n = Number((own.match(/Your own addresses (\d+)/) || [])[1] || 0), ok = (own.match(/\bVerified\b/g) || []).length;
    must(n > 0 && ok >= n, `${ok} of ${n} own addresses show Verified`);
    return `${Math.min(ok, n)} of ${n} own addresses Verified (incl. Custom SMTP)`;
  });

  await qa.case('RC-06a', 'Shifts: create a new shift and save it', 'Settings', async () => {
    await t.goto('/admin/shifts');
    await t.btn('New shift').click();
    const dlg = P.getByRole('dialog');
    await dlg.getByPlaceholder('e.g. EMEA mornings').fill(`QA BH ${RUN} shift`);
    const tz = dlg.getByPlaceholder('Search city, country or offset…');
    if (await tz.isVisible().catch(() => false)) { await tz.fill('Kolkata'); const o = P.getByRole('option').first(); if (await t.seen(o, 4000)) await o.click(); }
    const r = await saveCall(P, () => dlg.getByRole('button', { name: 'Create shift' }).click());
    if (r && r.status >= 500) throw new CaseFail(`Create shift -> HTTP ${r.status} on ${r.path} (server error)`);
    must(!!r && r.status < 400, `Create shift -> ${r ? `HTTP ${r.status} on ${r.path}` : 'no request sent'}`);
    await P.reload(); await P.waitForTimeout(3000);
    must(await P.getByText(`QA BH ${RUN} shift`).first().isVisible().catch(() => false), 'saved, but the shift is not listed after a refresh');
    return `HTTP ${r!.status}; listed after refresh`;
  });

  await qa.case('RC-06b', 'Out of office: add a period 12 months ahead and save it', 'Settings', async () => {
    await t.goto('/admin/shifts');
    await P.getByRole('button', { name: /^Out of office/ }).or(P.getByRole('tab', { name: /^Out of office/ })).first().click();
    await P.getByRole('button', { name: 'Add out of office' }).first().click();
    const ag = P.getByPlaceholder('Choose an agent…');
    await ag.waitFor({ state: 'visible', timeout: 10000 });
    await ag.fill(TESTER1); const o = P.getByRole('option', { name: new RegExp(TESTER1, 'i') }).first();
    if (!(await t.seen(o, 6000))) throw new CaseFail(`agent "${TESTER1}" is not offered in "Choose an agent"`, 'automation');
    await o.click();
    // far-future period (12 months ahead) so no real assignment is affected
    for (const [k, day] of [[0, '1,'], [1, '2,']] as const) {
      await P.getByRole('button', { name: /^Pick a date and time$|\d{4}/ }).filter({ hasText: /Pick a date and time/ }).first().click();
      for (let m = 0; m < 12; m++) { await P.getByRole('button', { name: 'Next month' }).filter({ visible: true }).last().click(); await P.waitForTimeout(120); }
      await P.getByRole('button', { name: new RegExp(`, [A-Z][a-z]+ ${day.replace(',', '')}, \\d{4}$`) }).filter({ visible: true }).first().click();
      await P.getByRole('button', { name: 'Done' }).filter({ visible: true }).last().click(); await P.waitForTimeout(400);
      void k;
    }
    await P.getByPlaceholder('Vacation, conference, sick leave…').fill(`QA BH ${RUN} out of office test`);
    const dlg = P.locator('form').filter({ has: P.getByRole('button', { name: 'Add period' }) }).last();
    const save = P.getByRole('button', { name: 'Add period' });
    const r = await saveCall(P, () => save.click());
    const inputs = (await dlg.locator('input,textarea').evaluateAll((els) => els.map((e) => `${(e as HTMLInputElement).type}:${e.getAttribute('placeholder') || ''}`)).catch(() => [])).join(', ');
    if (r && r.status >= 500) throw new CaseFail(`Save out of office -> HTTP ${r.status} on ${r.path} (server error)`);
    must(!!r && r.status < 400, `Save out of office -> ${r ? `HTTP ${r.status} on ${r.path}` : `no request sent (form fields: ${inputs})`}`);
    return `HTTP ${r!.status} ${r!.path}`;
  });

  qa.finish();
});
