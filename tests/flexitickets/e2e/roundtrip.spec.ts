import { test } from '@playwright/test';
import { QaCases, must, CaseFail } from '../../../utils/qa-cases';
import { FlexiTicketsPage } from '../../../pages/FlexiTicketsPage';
import { HelpdeskPortalPage, PortalTicket, loadPortalCustomer } from '../../../pages/HelpdeskPortalPage';
import { customer, agent, nextName, recordTicket, TESTER1, TESTER2 } from './_e2e';

/**
 * FlexiTickets E2E - C. Round trip, one ticket per Type (5 tickets). After every step BOTH portals are checked:
 * customer submits -> agent receives (subject / description / requester / type / attachments) -> agent assigns + replies
 * -> customer sees the reply -> customer answers -> agent sees it -> agent internal note (NEVER visible to the customer)
 * -> agent resolves -> customer sees Resolved -> customer reopens -> agent sees it reopened.
 * Nothing is deleted. Tickets: QA-AUTO-<date>-<n>.   npm run tickets:e2e:roundtrip   (Test account)
 */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');

interface Scn { key: string; type: PortalTicket['type']; issue: string; body: string; ask: string; answer: string; note: string; fix: string; assignee: string; files?: { name: string; mimeType: string; buffer: Buffer }[] }
const S: Scn[] = [
  { key: 'Q', type: 'Question', issue: 'How do I connect my own domain to a funnel', body: 'I bought a domain and want my funnel to open on it. Where do I add it and how long does it take?', ask: 'Which registrar is the domain with?', answer: 'It is with GoDaddy.', note: 'INTERNAL: customer on GoDaddy, send the CNAME guide.', fix: 'Add a CNAME record in GoDaddy, then add the domain under Settings > Domains. Live within 1 hour.', assignee: TESTER1 },
  { key: 'I', type: 'Incident', issue: 'Checkout page shows an error since this morning', body: 'Since 9 AM the checkout shows "Something went wrong" when buyers press Pay. Screenshot and log attached.', ask: 'Which browser did you test with?', answer: 'Chrome and Safari, same error.', note: 'INTERNAL: gateway token expired, reconnecting.', fix: 'The gateway connection had expired. We reconnected it, please try again.', assignee: TESTER1,
    files: [{ name: 'qa-auto-checkout.png', mimeType: 'image/png', buffer: PNG }, { name: 'qa-auto-log.pdf', mimeType: 'application/pdf', buffer: PDF }] },
  { key: 'P', type: 'Problem', issue: 'Recurring subscription payments keep failing', body: 'About 10% of monthly renewals fail while one-time payments work with the same cards.', ask: 'Which gateway does the subscription use?', answer: 'Stripe. Failures say authentication required.', note: 'INTERNAL: 3-D Secure on renewals, enable retry email.', fix: 'Those cards need 3-D Secure on renewals. We enabled the confirm-payment email.', assignee: TESTER2 },
  { key: 'F', type: 'Feature Request', issue: 'Export contacts with their tags to CSV', body: 'Please include each contact\'s tags and source funnel in the contacts export.', ask: 'One column for all tags, or one per tag?', answer: 'One column, comma separated.', note: 'INTERNAL: add to roadmap board.', fix: 'Added to the roadmap, we will tell you when it ships.', assignee: TESTER2 },
  { key: 'R', type: 'Refund', issue: 'I was charged twice for the yearly plan', body: 'My card was charged twice on the same day for the yearly plan. Test only, no real charge.', ask: 'Please share the date of both charges.', answer: 'Both on the 1st of this month.', note: 'INTERNAL: duplicate confirmed, refund issued.', fix: 'We refunded the duplicate charge. It reaches your card in 5-10 working days.', assignee: TESTER1 },
];

test('FlexiTickets E2E: round trip customer <-> agent (5 types)', async ({ page, browser }, info) => {
  test.setTimeout(120 * 60 * 1000);
  let t!: FlexiTicketsPage; let c!: HelpdeskPortalPage; let on: 'a' | 'c' = 'c';
  const qa = new QaCases('flexitickets-e2e', 'Round trip', () => (on === 'a' ? t.page : c.page), info);
  c = await customer(browser);
  on = 'a'; t = await agent(page); on = 'c';

  // RT_REUSE=1056,1057,... re-checks tickets made by an earlier run (same order as S) instead of creating new ones
  const reuse = String(process.env.RT_REUSE || "").split(",").map(Number).filter(Boolean);
  for (const [si, s] of S.entries()) {
    const old = reuse[si] || 0;
    const subject = old ? "" : nextName(`${s.type} - ${s.issue}`);
    const id = (k: number) => `RT-${s.key}-${k}`;
    const stamp = `${old || subject.split(' ')[0]}-${Date.now() % 100000}`;
    const mark = (x: string) => `${x} [${stamp}]`; // unique per ticket
    let num = 0;
    const skip = (from: number, why: string) => { for (let k = from; k <= 7; k++) qa.blocked(id(k), `${s.type}: step ${k}`, 'Round trip', why); };

    const ok1 = await qa.case(id(1), `${s.type}: customer submits "${s.issue}"${s.files ? ' with PNG + PDF' : ''}; agent sees subject, description, requester, type${s.files ? ', attachments' : ''}`, 'Round trip', async () => {
      on = "c";
      if (old) { num = old; await c.go(`tickets/${num}`); }
      else {
        await c.fillTicket({ type: s.type, subject, description: s.body });
        if (s.files) await c.page.locator("input[type=file]").first().setInputFiles(s.files);
        await c.page.getByRole("button", { name: "Submit ticket" }).click();
        await c.page.waitForURL(/#\/tickets\/\d+/, { timeout: 30000 });
        num = await c.shownNumber();
        must(num, "no ticket number after submitting");
        recordTicket(id(1), subject, num);
      }
      must(await c.seen(c.page.getByText(s.issue).first(), 30000), "customer ticket page does not show the subject");
      for (const f of s.files || []) must(await c.seen(c.page.getByText(f.name).first(), 5000), `customer: attachment ${f.name} missing`);
      on = 'a';
      await t.openTicket(num);
      must(await t.seen(t.page.getByText(s.issue).first(), 30000), 'agent: subject differs');
      const body = await t.page.locator('body').innerText();
      must(body.includes(s.body.slice(0, 50)), 'agent: description differs');
      must(body.toLowerCase().includes(loadPortalCustomer().email.toLowerCase()), 'agent: requester is not the test customer');
      must(new RegExp(s.type, 'i').test(await t.propertiesText()), `agent: type is not ${s.type}`);
      for (const f of s.files || []) must(body.includes(f.name), `agent: attachment ${f.name} missing`);
      return `#${num}`;
    }, { expected: 'Same subject, description, requester, type and files on both sides' });
    if (!ok1 || !num) { skip(2, 'ticket not created / not found'); continue; }

    await qa.case(id(2) + "a", `${s.type}: agent assigns to ${s.assignee} -> customer sees "Handled by ${s.assignee}"`, "Round trip", async () => {
      on = "a";
      await t.openTicket(num);
      await t.assignAgent(s.assignee).catch((e) => { throw new CaseFail(String(e.message), "app-bug"); });
      await t.page.reload();
      const who = await t.agentValue();
      must(new RegExp(s.assignee, "i").test(who), `agent shows "${who}"`);
      on = "c"; await c.go(`tickets/${num}`);
      must(await c.waitForText(s.assignee, 30000), `customer page does not show ${s.assignee}`);
    });

    await qa.case(id(2), `${s.type}: agent replies -> customer sees the reply`, "Round trip", async () => {
      on = "a";
      await t.openTicket(num);
      await t.addMessage('Reply', mark(s.ask));
      on = 'c';
      await c.go(`tickets/${num}`);
      must(await c.waitForText(mark(s.ask)), 'reply not visible to the customer within 90 s');
      return `customer status: ${await c.status()}`;
    }, { ticket: String(num) } as any);

    await qa.case(id(3), `${s.type}: customer answers -> agent sees the answer`, 'Round trip', async () => {
      on = 'c';
      await c.go(`tickets/${num}`);
      await c.reply(mark(s.answer));
      on = 'a';
      await t.openTicket(num);
      let seen = await t.seen(t.page.getByText(mark(s.answer)).first(), 30000);
      if (!seen) { await t.page.reload(); seen = await t.seen(t.page.getByText(mark(s.answer)).first(), 30000); }
      must(seen, 'customer answer not visible to the agent');
    });

    await qa.case(id(4), `${s.type}: agent adds an internal note -> customer does NOT see it`, 'Privacy', async () => {
      on = 'a';
      await t.openTicket(num);
      await t.addMessage('Add note', mark(s.note));
      on = 'c';
      await c.go(`tickets/${num}`);
      await c.page.waitForTimeout(5000); await c.page.reload(); await c.page.waitForLoadState('networkidle').catch(() => {});
      must(!(await c.text()).includes('INTERNAL:'), 'THE INTERNAL NOTE IS VISIBLE TO THE CUSTOMER');
    }, { expected: 'Note only on the agent side' });

    await qa.case(id(5), `${s.type}: agent sends the fix and resolves -> customer sees the fix + Resolved`, 'Round trip', async () => {
      on = 'a';
      await t.openTicket(num);
      await t.addMessage('Reply', mark(s.fix));
      await t.setStatus('Resolved');
      await t.page.reload();
      const st = await t.headerValue('STATUS');
      must(/resolved/i.test(st), `agent status "${st}"`);
      on = 'c';
      await c.go(`tickets/${num}`);
      must(await c.waitForText(mark(s.fix)), 'fix reply not visible to the customer');
      const cs = await c.status();
      must(/resolved|closed|solved|sorted/i.test(cs + ' ' + (await c.text()).slice(0, 600)), `customer status "${cs}"`);
      return `customer status: ${cs}`;
    });

    await qa.case(id(6), `${s.type}: customer reopens -> agent sees it reopened`, 'Round trip', async () => {
      on = 'c';
      await c.go(`tickets/${num}`);
      const btn = c.reopenButton();
      let how = '';
      if (await c.seen(btn, 4000)) { await btn.click(); how = `button "${(await btn.innerText().catch(() => '')).trim()}"`; }
      else { await c.reply(mark('Sorry, it is still not working.')); how = 'a reply on the resolved ticket (no Reopen button)'; }
      await c.page.waitForTimeout(2000);
      on = 'a';
      // the status change can come from a background job: wait up to 90 s
      let st = ''; const end = Date.now() + 90000;
      do { await t.openTicket(num); st = await t.headerValue('STATUS'); if (!/resolved|closed/i.test(st)) break; await t.page.waitForTimeout(8000); } while (Date.now() < end);
      must(!/resolved|closed/i.test(st), `90 s after ${how} the agent status is still "${st}"`);
      return `${how} -> agent status ${st}`;
    });

    await qa.case(id(7), `${s.type}: My tickets lists it with the current status`, 'Round trip', async () => {
      on = 'c';
      await c.go('tickets');
      const allBtn = c.page.getByRole('button', { name: /All tickets/ }).or(c.page.getByRole('tab', { name: /All tickets/ })).first();
      if (await c.seen(allBtn, 5000)) await allBtn.click();
      must(await c.waitForText(`#${num}`, 20000), `#${num} not in My tickets (All tickets)`);
      const after = (await c.text()).split(`#${num}`)[1] || '';
      return `listed; next lines: ${after.split(/\n/).map((x) => x.trim()).filter(Boolean).slice(1, 3).join(' / ')}`;
    });
  }
  qa.finish();
});
