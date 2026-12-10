import { test } from '@playwright/test';
import { QaCases, must, CaseFail } from '../../../utils/qa-cases';
import { HelpdeskPortalPage, loadPortalCustomer } from '../../../pages/HelpdeskPortalPage';
import { customer, nextName, recordTicket } from './_e2e';

/**
 * FlexiTickets E2E - E. Security and privacy (test accounts only, no attack tools):
 * customer 2 cannot see customer 1's tickets (list or changed ticket number in the URL) and the other way round,
 * signed-out visitors cannot open tickets or attachments, customers cannot open the agent app.
 * 1 ticket (customer 2).   npm run tickets:e2e:security
 * C1_TICKET / C1_ATTACH_TICKET = customer 1 ticket numbers to try (default: the first round-trip tickets).
 */
test('FlexiTickets E2E: security and privacy', async ({ browser }, info) => {
  test.setTimeout(30 * 60 * 1000);
  const c1Ticket = Number(process.env.C1_TICKET || 1056);
  const c1AttachTicket = Number(process.env.C1_ATTACH_TICKET || 1057);
  let cur: HelpdeskPortalPage | null = null;
  const anon = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const anonPage = await anon.newPage();
  const qa = new QaCases('flexitickets-e2e', 'Security', () => cur?.page || anonPage, info);

  // customer 1: read the attachment link of its own ticket
  const c1 = await customer(browser, 1); cur = c1;
  let attachUrl = '';
  await qa.case('E-00', `Customer 1 sees its own ticket #${c1AttachTicket} and its attachment link`, 'Privacy', async () => {
    await c1.go(`tickets/${c1AttachTicket}`);
    must(await c1.seen(c1.page.getByText(`#${c1AttachTicket}`, { exact: true }).first(), 20000), 'own ticket not shown');
    const a = c1.page.locator('a[href*=".png"], a[href*=".pdf"], a[href*="attachment"], a[href*="download"], a[download]').first();
    attachUrl = (await a.getAttribute('href', { timeout: 10000 }).catch(() => '')) || '';
    if (attachUrl && !/^https?:/.test(attachUrl)) attachUrl = new URL(attachUrl, c1.page.url()).href;
    return attachUrl ? 'attachment link found' : 'no attachment link on the page';
  });

  // customer 2 creates one ticket
  const c2 = await customer(browser, 2); cur = c2;
  let c2Ticket = 0;
  await qa.case('E-04a', 'Customer 2 creates a ticket; its My tickets does not list customer 1 tickets', 'Privacy', async () => {
    const subject = nextName('Customer 2 privacy check');
    await c2.fillTicket({ type: 'Question', subject, description: 'Privacy test ticket from the second test customer.' });
    await c2.page.getByRole('button', { name: 'Submit ticket' }).click();
    await c2.page.waitForURL(/#\/tickets\/\d+/, { timeout: 30000 });
    c2Ticket = await c2.shownNumber(); recordTicket('E-04a', subject, c2Ticket);
    await c2.go('tickets');
    await c2.page.getByText(`#${c2Ticket}`, { exact: true }).first().waitFor({ timeout: 20000 });
    const list = await c2.text();
    must(!list.includes(`#${c1Ticket}`) && !list.includes(`#${c1AttachTicket}`), 'customer 1 tickets listed for customer 2');
    return `#${c2Ticket}`;
  });

  await qa.case('E-03', `Customer 2 changes the URL to customer 1's ticket #${c1Ticket}`, 'Privacy', async () => {
    await c2.go(`tickets/${c1Ticket}`); await c2.page.waitForTimeout(4000);
    const txt = await c2.text();
    must(!/QA-AUTO-\d+-\d+/.test(txt) && !txt.includes('connect my own domain'), `customer 2 can read customer 1's ticket #${c1Ticket}`);
    return (txt.match(/not found|no access|couldn.t find|doesn.t exist|permission/i) || ['no ticket content shown'])[0];
  });

  await qa.case('E-04b', 'Customer 1 changes the URL to customer 2\'s ticket', 'Privacy', async () => {
    must(c2Ticket, 'no customer 2 ticket'); cur = c1;
    await c1.go(`tickets/${c2Ticket}`); await c1.page.waitForTimeout(4000);
    must(!(await c1.text()).includes('Customer 2 privacy check'), `customer 1 can read customer 2's ticket #${c2Ticket}`);
  });

  await qa.case('E-02', 'Customer (signed in to the portal) opens the agent app /admin and /tickets', 'Access', async () => {
    cur = c1;
    const p = await c1.page.context().newPage();
    const seen: string[] = [];
    for (const u of ['https://flexitickets.flexifunnels.com/admin', 'https://flexitickets.flexifunnels.com/tickets']) {
      await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      await p.waitForTimeout(4000);
      const body = await p.locator('body').innerText().catch(() => '');
      if (/Admin settings|Ticket creation|QA-AUTO-/i.test(body)) seen.push(u);
    }
    await p.close();
    must(!seen.length, `agent pages opened for a customer: ${seen.join(', ')}`);
  });

  await qa.case('E-01a', 'Signed-out visitor opens a ticket URL', 'Access', async () => {
    cur = null;
    const base = loadPortalCustomer().portalUrl;
    await anonPage.goto(`${base}#/tickets/${c1Ticket}`, { waitUntil: 'networkidle', timeout: 60000 });
    await anonPage.waitForTimeout(3000);
    must(!/QA-AUTO-/.test(await anonPage.locator('body').innerText()), 'ticket visible while signed out');
  });

  await qa.case('E-01b', 'Signed-out visitor opens the attachment link', 'Access', async () => {
    must(attachUrl, 'no attachment link was found in E-00 (cannot test)');
    const r = await anon.request.get(attachUrl, { maxRedirects: 0, failOnStatusCode: false });
    const ct = r.headers()['content-type'] || '';
    const open = r.status() === 200 && /image|pdf|octet/.test(ct);
    const u = new URL(attachUrl);
    if (open && u.searchParams.has('signature') && u.searchParams.has('expires')) {
      const exp = Number(u.searchParams.get('expires')); const hrs = exp ? ((exp * (exp < 1e12 ? 1000 : 1) - Date.now()) / 3600000).toFixed(1) : '?';
      // a signed, expiring link works without a session by design; whether the lifetime is acceptable is the team's call
      throw new CaseFail(`NEEDS CONFIRMATION: the signed attachment link opens without signing in (HTTP 200) and stays valid for about ${hrs} h more; anyone with the link can download it until then`, 'automation');
    }
    must(!open, `attachment downloads without signing in (HTTP ${r.status()}, ${ct})`);
    return `HTTP ${r.status()} ${ct}`;
  });

  await anon.close(); await c1.page.context().close(); await c2.page.context().close();
  qa.finish();
});
