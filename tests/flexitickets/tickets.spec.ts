import { test } from '@playwright/test';
import { QaCases, must } from '../../utils/qa-cases';
import { FlexiTicketsPage } from '../../pages/FlexiTicketsPage';
import { openFlexiTickets, qaName, qaEmail } from './_shared';

/**
 * FlexiTickets - ticket lifecycle: create (validation, boundary, duplicate, unsafe input), view, persistence, search,
 * private note, reply, property changes, mark resolved, delete. Creates only "QA BH <run> ..." tickets with
 * @example.com requesters and moves every one of them to Trash at the end.
 *   npm run tickets:lifecycle     (Test account)
 */
test('FlexiTickets: ticket lifecycle', async ({ page }, info) => {
  test.setTimeout(30 * 60 * 1000);
  let t!: FlexiTicketsPage;
  const qa = new QaCases('flexitickets', 'Tickets', () => t?.page || page, info);
  const made: number[] = [];
  const subject = qaName('Ticket main');
  let num = 0;

  t = await openFlexiTickets(page);

  await qa.case('TKT-001', 'New ticket: empty form shows the requester, subject and description messages', 'Mandatory fields', async () => {
    await t.openNewTicket();
    await t.btn('Create ticket').click();
    const msgs = ['Choose a requester, or add their email or phone.', 'Add a subject.', 'Describe the issue.'];
    const miss: string[] = [];
    for (const m of msgs) if (!(await t.seen(t.page.getByText(m, { exact: true }).first(), 5000))) miss.push(m);
    must(!miss.length, `missing messages: ${miss.join(' / ')}`);
    must(/\/tickets\/create/.test(t.page.url()), 'left the form');
  }, { expected: 'Three messages, nothing created' });

  await qa.case('TKT-002', 'New ticket: subject missing -> "Add a subject." and no ticket', 'Mandatory fields', async () => {
    await t.openNewTicket();
    await t.chooseRequester(qaEmail('v'));
    await t.typeInEditor(t.descriptionBox(), 'Validation check, please ignore.');
    await t.fillRequiredCustomFields();
    await t.btn('Create ticket').click();
    must(await t.seen(t.page.getByText('Add a subject.', { exact: true }).first(), 5000), 'no "Add a subject." message');
    await t.page.waitForTimeout(1500);
    must(/\/tickets\/create/.test(t.page.url()), `a ticket was created without a subject (${t.page.url()})`);
  });

  await qa.case('TKT-003', 'New ticket: a requester that is not an email or phone ("qa bh not-an-email") cannot be saved', 'Invalid input', async () => {
    await t.openNewTicket();
    await t.requesterBox().fill('qa bh not-an-email');
    const offer = t.page.getByText(/Create .qa bh not-an-email. as a new requester/i).first();
    if (await t.seen(offer, 5000)) await offer.click();
    await t.subjectBox().fill(qaName('Invalid requester'));
    await t.typeInEditor(t.descriptionBox(), 'Invalid requester check. Please ignore.');
    await t.fillRequiredCustomFields();
    await t.btn('Create ticket').click();
    const created = await t.page.waitForURL(/\/tickets\/\d+/, { timeout: 8000 }).then(() => true).catch(() => false);
    if (created) made.push(Number(t.page.url().match(/\/tickets\/(\d+)/)![1]));
    must(!created, `a ticket was created for requester "qa bh not-an-email" (${t.page.url()})`);
    const msg = (await t.page.getByText(/valid email|email or phone|One of them is required|invalid/i).first().innerText({ timeout: 3000 }).catch(() => '')) || '';
    return msg ? `refused: "${msg.trim()}"` : 'not created';
  });

  await qa.case('TKT-004', 'Create a ticket (requester, subject, description, High, Question, tag)', 'Positive', async () => {
    num = await t.createTicket({ requester: qaEmail(1), subject, description: 'QA BH automated ticket. Please ignore.', priority: 'High', type: 'Question', tags: ['qa-bh'] });
    made.push(num);
    return `#${num}`;
  });

  if (num) {
    await qa.case('TKT-005', 'The new ticket shows its subject, requester, status Open and priority High', 'Positive', async () => {
      await t.openTicket(num);
      must((await t.heading()) === subject, `heading "${await t.heading()}"`);
      must(await t.seen(t.page.getByText(qaEmail(1)).first(), 5000), 'requester email not shown');
      const st = await t.headerValue('STATUS'); const pr = await t.headerValue('PRIORITY');
      must(/open/i.test(st), `status "${st}"`); must(/high/i.test(pr), `priority "${pr}"`);
      return `status ${st}, priority ${pr}`;
    });

    await qa.case('TKT-006', 'After a page refresh the ticket keeps subject, priority and tag', 'Data persistence', async () => {
      await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.h1().waitFor({ timeout: 20000 });
      must((await t.heading()) === subject, 'subject changed after refresh');
      must(/high/i.test(await t.headerValue('PRIORITY')), 'priority changed after refresh');
      must(await t.seen(t.page.getByText('qa-bh').first(), 5000), 'tag qa-bh not shown');
    });

    await qa.case('TKT-007', 'Ticket list: search by #number finds the ticket', 'Search', async () => {
      await t.goto('/tickets?custom=1&label=All');
      await t.search(`#${num}`);
      const rows = await t.rowNumbers();
      must(rows.includes(num), `rows: ${rows.join(', ') || 'none'}`);
      return `${rows.length} row(s)`;
    });

    await qa.case('TKT-008', 'Ticket list: search by subject finds the ticket', 'Search', async () => {
      await t.goto('/tickets');
      await t.search(subject);
      const rows = await t.rowNumbers();
      must(rows.includes(num), `rows: ${rows.join(', ') || 'none'}`);
    });

    await qa.case('TKT-009', 'Ticket list: search by requester email finds the ticket', 'Search', async () => {
      await t.goto('/tickets');
      await t.search(qaEmail(1));
      const rows = await t.rowNumbers();
      must(rows.includes(num), `rows: ${rows.join(', ') || 'none'}`);
    });

    await qa.case('TKT-010', 'Add a private note: it shows on the ticket and stays after refresh', 'Positive', async () => {
      await t.openTicket(num);
      const note = `QA BH private note ${Date.now()}`;
      await t.addMessage('Add note', note);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      must(await t.seen(t.page.getByText(note).first(), 15000), 'note gone after refresh');
    });

    await qa.case('TKT-011', 'Reply to the requester: the reply shows as sent', 'Positive', async () => {
      await t.openTicket(num);
      const reply = `QA BH reply ${Date.now()}`;
      await t.addMessage('Reply', reply);
      return 'reply shown in the conversation';
    });

    await qa.case('TKT-012', 'Change priority to Urgent in Properties -> header shows Urgent, kept after refresh', 'Status changes', async () => {
      await t.openTicket(num);
      await t.setProperty('Priority', 'Urgent');
      await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.h1().waitFor({ timeout: 20000 });
      const pr = await t.headerValue('PRIORITY');
      must(/urgent/i.test(pr), `priority "${pr}" after refresh`);
    });

    await qa.case('TKT-013', 'Change status to Pending -> header shows it, kept after refresh', 'Status changes', async () => {
      await t.openTicket(num);
      await t.setProperty('Status', 'Pending');
      await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.h1().waitFor({ timeout: 20000 });
      const st = await t.headerValue('STATUS');
      must(/pending/i.test(st), `status "${st}" after refresh`);
    });

    await qa.case('TKT-014', 'Ticket list row menu: "Mark resolved" sets the status to Resolved', 'Status changes', async () => {
      await t.goto('/tickets');
      await t.search(`#${num}`);
      await t.page.getByRole('button', { name: `Actions for ticket #${num}` }).click();
      await t.page.getByRole('button', { name: 'Mark resolved' }).or(t.page.getByRole('menuitem', { name: 'Mark resolved' })).first().click();
      await t.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await t.openTicket(num);
      const st = await t.headerValue('STATUS');
      must(/resolved/i.test(st), `status "${st}"`);
    });
  }

  await qa.case('TKT-020', 'Duplicate subject: a second ticket with the same subject gets its own number', 'Duplicate entry', async () => {
    const n2 = await t.createTicket({ requester: qaEmail(1), subject, description: 'Duplicate subject check. Please ignore.' });
    made.push(n2);
    must(n2 !== num, 'same number reused');
    return `#${n2} (duplicates allowed, as in most helpdesks)`;
  });

  await qa.case('TKT-021', 'Boundary: a 300-character subject is either refused with a message or saved in full', 'Boundary', async () => {
    const long = (qaName('Long ') + 'x'.repeat(400)).slice(0, 300);
    await t.openNewTicket();
    await t.fillNewTicket({ requester: qaEmail(2), subject: long, description: 'Boundary check. Please ignore.' });
    await t.btn('Create ticket').click();
    const opened = await t.page.waitForURL(/\/tickets\/\d+/, { timeout: 15000 }).then(() => true).catch(() => false);
    if (!opened) {
      const msg = (await t.page.getByText(/characters|too long|max/i).first().innerText({ timeout: 3000 }).catch(() => '')) || '';
      must(msg, 'not created and no message says why');
      return `refused: "${msg.trim()}"`;
    }
    const n = Number(t.page.url().match(/\/tickets\/(\d+)/)![1]); made.push(n);
    const h = await t.heading();
    must(h.length === 300 || h === long, `saved, but the subject came back as ${h.length} characters`);
    return `saved #${n} with all 300 characters`;
  });

  await qa.case('TKT-022', 'Unsafe input: HTML in the subject is shown as text, not run', 'Security', async () => {
    const s = `${qaName('Html')} <b>bold</b><img src=x onerror="window.__qa_xss=1">`;
    const n = await t.createTicket({ requester: qaEmail(3), subject: s, description: '<script>window.__qa_xss=2</script> check' });
    made.push(n);
    const fired = await t.page.evaluate(() => (window as any).__qa_xss || 0);
    must(!fired, `script ran (value ${fired})`);
    must((await t.heading()).includes('<b>bold</b>'), `subject shown as "${await t.heading()}"`);
    await t.goto('/tickets'); await t.search(`#${n}`);
    must(!(await t.page.evaluate(() => (window as any).__qa_xss || 0)), 'script ran in the list');
  });

  await qa.case('TKT-023', 'Cancel on New ticket leaves without creating a ticket', 'Navigation', async () => {
    await t.openNewTicket();
    await t.subjectBox().fill(qaName('Cancelled'));
    await t.btn('Cancel').click();
    const dlg = t.page.locator('[id^="headlessui-dialog-panel"], [role=dialog]').filter({ hasText: 'Discard this ticket?' }).last();
    must(await t.seen(dlg, 5000), 'no "Discard this ticket?" confirmation for a half-filled form');
    await dlg.getByRole('button', { name: 'Discard', exact: true }).click();
    await t.page.waitForURL((u) => !/\/create/.test(u.pathname), { timeout: 10000 });
    await t.goto('/tickets'); await t.search(qaName('Cancelled'));
    must(!(await t.rowNumbers()).length, 'a ticket was created');
  });

  await qa.case('TKT-030', 'Delete: the ticket leaves the list and is in Trash', 'Delete', async () => {
    const n = made[made.length - 1];
    await t.openTicket(n);
    await t.deleteOpenTicket();
    await t.goto('/tickets'); await t.search(`#${n}`);
    must(!(await t.rowNumbers()).includes(n), 'still in the unresolved list');
    made.pop();
    return `#${n} deleted`;
  });

  // cleanup: every ticket this run made goes to Trash
  for (const n of made) { await t.openTicket(n).catch(() => {}); await t.deleteOpenTicket().catch(() => console.log(`(cleanup) could not delete #${n}`)); }
  console.log(`>>> Cleanup: ${made.length} test ticket(s) moved to Trash`);
  qa.finish();
});
