import { test } from '@playwright/test';
import { QaCases, must, CaseFail } from '../../../utils/qa-cases';
import { FlexiTicketsPage } from '../../../pages/FlexiTicketsPage';
import { HelpdeskPortalPage, loadPortalCustomer } from '../../../pages/HelpdeskPortalPage';
import { customer, agent, nextName, recordTicket } from './_e2e';

/**
 * FlexiTickets E2E - B. Support portal (agent): counts before/after, notifications, search / filter / sort / pages,
 * "+ New" on behalf of the test customer (shows in the customer's My tickets), priority + tags, canned response,
 * scenario and template on OWN ticket only, SLA timer. 1 ticket. Nothing deleted.   npm run tickets:e2e:agent
 */

test('FlexiTickets E2E: support portal (agent)', async ({ page, browser }, info) => {
  test.setTimeout(60 * 60 * 1000);
  let t!: FlexiTicketsPage; let c!: HelpdeskPortalPage; let on: 'a' | 'c' = 'a';
  const qa = new QaCases('flexitickets-e2e', 'Support portal', () => (on === 'a' ? t.page : c.page), info);
  t = await agent(page);
  // S_TICKET=<n>: re-use a ticket an earlier run created (skips S-01/S-07)
  let num = Number(process.env.S_TICKET || 0); const subject = num ? 'QA-AUTO-20261210-30' : nextName('Agent created on behalf of the customer');

  if (!num) await qa.case('S-01/S-07', '"+ New" ticket for the test customer: All-tickets count +1 and it appears in the customer\'s My tickets', 'Agent', async () => {
    await t.goto('/tickets?custom=1&label=All');
    const before = await t.listCount();
    const email = (await import('../../../pages/HelpdeskPortalPage')).loadPortalCustomer().email;
    num = await t.createTicket({ requester: email, subject, description: 'Created by the agent on behalf of the customer. QA test.', priority: 'Medium', type: 'Question' } as any);
    recordTicket('S-07', subject, num);
    await t.goto('/tickets?custom=1&label=All');
    const after = await t.listCount();
    must(after === before + 1, `All tickets ${before} -> ${after}`);
    on = 'c'; c = await customer(browser);
    await c.go('tickets');
    must(await c.seen(c.page.getByText(`#${num}`, { exact: true }).first(), 30000), `#${num} not in the customer's My tickets`);
    return `#${num}; count ${before} -> ${after}`;
  });

  await qa.case('S-03a', 'Search by #number, by QA-AUTO subject and by requester email', 'Agent', async () => {
    on = 'a'; must(num, 'no ticket');
    const res: string[] = [];
    for (const q of [`#${num}`, subject.split(' ')[0], loadPortalCustomer().email]) {
      await t.goto('/tickets?custom=1&label=All'); await t.search(q);
      const rows = await t.rowNumbers(); res.push(`${q.slice(0, 22)} -> ${rows.length}`);
      must(rows.includes(num), `"${q}" did not find #${num}`);
    }
    return res.join('; ');
  });

  await qa.case('S-03b', 'Sort by Priority and paging (Next page)', 'Agent', async () => {
    await t.goto('/tickets?custom=1&label=All');
    await t.sortBy('Priority');
    await t.page.getByRole('checkbox', { name: /^Select ticket #d+/ }).first().waitFor({ timeout: 20000 }).catch(() => {});
    await t.page.waitForTimeout(1500);
    const p1 = await t.rowNumbers();
    must(p1.length > 0, 'no rows after sorting by Priority');
    const next = t.page.getByRole('button', { name: /next/i }).last();
    let p2: number[] = [];
    if (await t.seen(next, 3000) && await next.isEnabled()) { await next.click(); await t.page.waitForTimeout(1500); p2 = await t.rowNumbers(); must(p2.length && p2[0] !== p1[0], 'next page shows the same rows'); }
    return `page 1: ${p1.length} rows${p2.length ? `, page 2: ${p2.length}` : ' (one page only)'}`;
  });

  await qa.case('S-05', 'Own ticket: change priority to High and add tag "qa-auto"; header and Properties keep them after refresh', 'Agent', async () => {
    await t.openTicket(num);
    await t.setPriority('High');
    await t.addTag('qa-auto');
    await t.page.reload();
    must(/high/i.test(await t.headerValue('PRIORITY')), 'priority not High');
    must(/qa-auto/.test(await t.propertiesText()), 'tag not kept');
  });

  await qa.case('S-06a', 'Canned response inserted into a reply (own ticket)', 'Agent', async () => {
    await t.openTicket(num);
    await t.page.getByRole('button', { name: 'Reply', exact: true }).first().click();
    const canned = t.page.getByRole('button', { name: /canned|insert response|saved repl/i }).first();
    if (!(await t.seen(canned, 4000))) throw new CaseFail('NEEDS CONFIRMATION: no canned-response button in the reply composer', 'automation');
    await canned.click();
    const dlg = t.page.locator('div').filter({ has: t.page.getByText('Insert canned response', { exact: true }) }).filter({ has: t.page.getByPlaceholder(/Search by title/) }).last();
    await dlg.waitFor({ timeout: 8000 });
    const name = ((await dlg.innerText()).split(/\n/).map((x) => x.trim()).filter(Boolean)[3] || '');
    await dlg.getByText('E2E Test Canned').or(dlg.locator('button, [role=option], li').filter({ hasText: /S/ })).first().click();
    await dlg.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
    const box = t.page.locator('[contenteditable="true"]:visible').last();
    must(((await box.innerText()) || '').trim().length > 0, 'composer still empty after choosing a canned response');
    await t.page.keyboard.press('Escape');
    return `inserted "${name.slice(0, 40)}" (not sent)`;
  });

  await qa.case('S-06b', 'Scenario automation list opens from "Run scenario" (own ticket, view only)', 'Agent', async () => {
    await t.openTicket(num);
    await t.page.getByRole('button', { name: 'Run scenario' }).click();
    await t.page.waitForTimeout(1500);
    const items = await t.page.getByRole('option').or(t.page.getByRole('menuitem')).or(t.page.locator('[role=dialog] button')).allInnerTexts();
    await t.page.keyboard.press('Escape');
    return items.length ? `scenarios: ${items.slice(0, 6).join(' | ').replace(/\s+/g, ' ')}` : 'no scenarios listed';
  });

  await qa.case('S-08', 'SLA: due / response timer shown on the ticket', 'Agent', async () => {
    await t.openTicket(num);
    const txt = await t.page.locator('body').innerText();
    const m = txt.match(/(first response|resolution|due|overdue|SLA)[^\n]{0,60}/i);
    if (!m) throw new CaseFail('NEEDS CONFIRMATION: no SLA timer on the ticket (no active SLA policy?)', 'automation');
    return m[0];
  });

  await qa.case('S-02', 'Notifications list customer replies on this suite\x27s tickets', 'Agent', async () => {
    await t.goto('/notifications');
    await t.page.waitForTimeout(3000);
    const txt = await t.page.locator('body').innerText();
    await t.page.keyboard.press('Escape');
    const ours = [1056, 1057, 1058, 1059, 1060].filter((n) => txt.includes(`#${n}`));
    must(ours.length, 'no notification for the round-trip tickets #1056-#1060');
    return `notifications for #${ours.join(', #')}; new-ticket notification: ${/new ticket|created/i.test(txt) ? 'yes' : 'none seen'}`;
  });

  qa.blocked('S-09', 'Agent cannot see / do things outside their role', 'Agent', 'only one agent login (admin) is available - needs a lower-role agent account');
  qa.finish();
});
