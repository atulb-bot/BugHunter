import { test, Browser } from '@playwright/test';
import { QaCases, must, CaseFail } from '../../utils/qa-cases';
import { FlexiTicketsPage } from '../../pages/FlexiTicketsPage';
import { HelpdeskPortalPage, PortalTicket, loadPortalCustomer } from '../../pages/HelpdeskPortalPage';
import { openFlexiTickets, qaName, qaEmail, RUN } from './_shared';

/**
 * FlexiTickets - customer portal <-> agent conversation (two browsers side by side).
 *
 * Customer (portal, own browser, signed in with helpdesk-customer.json) raises one ticket of EVERY type, each with a
 * different kind of issue. For each ticket: agent finds it in FlexiTickets -> checks subject / type / description ->
 * replies -> customer sees the reply in the portal -> customer answers -> agent sees the answer -> agent sends the
 * fix and resolves -> customer sees the last reply and the resolved status. One extra GUEST ticket (not signed in,
 * @example.com) checks the public form. Nothing is deleted; the run lists its ticket numbers.
 *
 * The "Quick check" picture code is typed by YOU when the run pauses (never read by the script).
 *   npm run tickets:portal       (Test account; needs helpdesk-customer.json)
 */
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

interface Scenario { id: string; t: PortalTicket; agentAsk: string; customerAnswer: string; agentFix: string }

const SCENARIOS: Scenario[] = [
  { id: 'Q', t: { type: 'Question', subject: qaName('Question - how do I connect my own domain to a funnel'),
      description: 'Hi, I bought a domain and want my funnel to open on it instead of the flexifunnels address. Where do I add it and how long does it take? QA BH automated test, please ignore.' },
    agentAsk: 'Thanks for asking! Which registrar is the domain with (GoDaddy, Namecheap, other)?',
    customerAnswer: 'It is with GoDaddy. I can log in there.',
    agentFix: 'Add a CNAME record pointing to your funnel host in GoDaddy, then add the domain under Settings -> Domains. It is usually live within 1 hour.' },
  { id: 'I', t: { type: 'Incident', subject: qaName('Incident - checkout page shows an error since this morning'),
      description: 'Since about 9 AM our checkout page shows "Something went wrong" when buyers press Pay. No orders came in today. Screenshot attached. QA BH automated test, please ignore.',
      attach: { name: 'qa-bh-checkout-error.png', mimeType: 'image/png', buffer: PNG_1PX } },
    agentAsk: 'Sorry about this. Can you share the checkout page link and the browser you tested with?',
    customerAnswer: 'Link is the main checkout of my product funnel, tested on Chrome and Safari - same error.',
    agentFix: 'The payment gateway connection had expired. We reconnected it - please try a test purchase now.' },
  { id: 'P', t: { type: 'Problem', subject: qaName('Problem - recurring subscription payments keep failing'),
      description: 'Every month about 10% of the renewals on my subscription product fail, while the same cards work for one-time products. This has happened for 3 months. QA BH automated test, please ignore.' },
    agentAsk: 'We are looking into it. Which payment gateway is the subscription product using?',
    customerAnswer: 'It uses Stripe. The failed ones say "authentication required".',
    agentFix: 'Those cards need 3-D Secure on renewals. We turned on the retry-with-authentication email so buyers can confirm the charge.' },
  { id: 'F', t: { type: 'Feature Request', subject: qaName('Feature request - export contacts with their tags to CSV'),
      description: 'It would help a lot if the contacts export also included each contact\'s tags and the funnel they came from. Right now I add them by hand. QA BH automated test, please ignore.' },
    agentAsk: 'Great idea - do you need every tag in one column, or one column per tag?',
    customerAnswer: 'One column with all tags separated by commas is fine.',
    agentFix: 'Thanks! We added it to the roadmap and will let you know when the export includes tags.' },
  { id: 'R', t: { type: 'Refund', subject: qaName('Refund - I was charged twice for the yearly plan'),
      description: 'My card was charged twice on the same day for the yearly plan. Please refund the second charge. QA BH automated test, please ignore - no real charge.' },
    agentAsk: 'Sorry for that! Please share the last 4 digits of the card and the date of both charges.',
    customerAnswer: 'Card ending 4242, both charges on the 1st of this month.',
    agentFix: 'We found the duplicate charge and refunded it. It reaches your card in 5-10 working days.' },
];

async function newBuyerBrowser(browser: Browser) {
  // the customer is a brand-new browser (never inherits the agent's saved FlexiFunnels session)
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  return ctx.newPage();
}

test('FlexiTickets: customer portal <-> agent conversations', async ({ page, browser }, info) => {
  test.setTimeout(90 * 60 * 1000);
  const cust = loadPortalCustomer();
  let t!: FlexiTicketsPage;
  let portal!: HelpdeskPortalPage;
  let current: 'agent' | 'portal' = 'portal';
  const qa = new QaCases('flexitickets', 'Customer portal', () => (current === 'agent' ? t?.page || page : portal?.page || page), info);
  const agentNums = new Map<string, number>();
  const tag = (s: Scenario, msg: string) => `${msg} [${RUN}-${s.id}]`; // makes every message unique per run

  const custPage = await newBuyerBrowser(browser);
  portal = new HelpdeskPortalPage(custPage, cust.portalUrl);

  // ---------- portal: public pages + guest ticket ----------
  await qa.case('PRT-001', 'Portal home opens with Knowledge base, Submit a ticket and Sign in', 'Navigation', async () => {
    await portal.go('');
    for (const n of ['Knowledge base', 'Submit a ticket', 'Sign in']) must(await portal.seen(custPage.getByRole('link', { name: n, exact: true }).first(), 15000), `link "${n}" missing`);
  });

  await qa.case('PRT-002', 'Ticket form: empty submit lists the missing required fields and creates nothing', 'Mandatory fields', async () => {
    await portal.go('tickets/new');
    const hint = custPage.getByText(/Still needed:/).first();
    must(await portal.seen(hint, 10000), 'no "Still needed" hint on the empty form');
    const txt = (await hint.innerText()).trim();
    for (const f of ['Your name', 'Email address', 'Subject']) must(txt.includes(f), `"${f}" not listed: ${txt}`);
    must(/#\/tickets\/new/.test(custPage.url()), 'left the form');
    return txt;
  });

  const guestSubject = qaName('Guest question - do you have a mobile app');
  await qa.case('PRT-003', 'Guest (not signed in) submits a Question ticket with an @example.com email', 'Positive', async () => {
    await portal.fillTicket({ type: 'Question', subject: guestSubject, description: 'Is there a mobile app to manage my funnels? QA BH automated guest test, please ignore.', guest: { name: 'QA BH Guest', email: qaEmail('guest') } });
    await portal.submit(guestSubject);
    must(!/#\/tickets\/new/.test(custPage.url()) || /submitted|thank/i.test(await portal.text()), 'no confirmation after submitting');
    const n = await portal.shownNumber();
    return n ? `confirmation shows #${n}` : 'submitted (no number shown)';
  });

  // ---------- agent ----------
  current = 'agent';
  t = await openFlexiTickets(page);

  async function agentFind(subject: string): Promise<number> {
    const end = Date.now() + 120000;
    while (Date.now() < end) {
      await t.goto('/tickets?custom=1&label=All');
      await t.search(subject);
      const rows = await t.rowNumbers();
      if (rows.length) return rows[0];
      await t.page.waitForTimeout(5000);
    }
    return 0;
  }

  await qa.case('PRT-004', 'Agent: the guest ticket arrives in FlexiTickets', 'Portal -> agent', async () => {
    const n = await agentFind(guestSubject);
    must(n, `"${guestSubject}" not found in FlexiTickets within 2 min (is this portal connected to the Test account's FlexiTickets?)`);
    agentNums.set('guest', n);
    return `#${n}`;
  });

  // ---------- customer signs in ----------
  current = 'portal';
  const signedIn = await qa.case('PRT-005', 'Customer signs in to the portal', 'Sign in', async () => {
    if (!cust.email || !cust.password) throw new CaseFail('no customer login: add helpdesk-customer.json (portalUrl, name, email, password)', 'automation');
    await portal.signIn(cust.email, cust.password);
    must(await portal.isSignedIn(), 'still shows "Sign in" after signing in');
  });

  // ---------- one conversation per ticket type ----------
  let n = 6;
  for (const s of SCENARIOS) {
    const id = (k: number) => `PRT-${String(k).padStart(3, '0')}`;
    const T = s.t.type;
    if (!signedIn) { for (let i = 0; i < 6; i++) qa.blocked(id(n++), `${T}: conversation step ${i + 1}`, 'Conversation', 'customer could not sign in'); continue; }

    current = 'portal';
    const created = await qa.case(id(n++), `${T}: customer raises "${s.t.subject.replace(/^QA BH \w+ /, '')}"${s.t.attach ? ' with a screenshot' : ''}`, 'Create ticket', async () => {
      await portal.fillTicket(s.t);
      await portal.submit(s.t.subject);
      must(!/#\/tickets\/new/.test(custPage.url()), 'still on the form after submitting');
    });
    if (!created) { for (let i = 0; i < 5; i++) qa.blocked(id(n++), `${T}: conversation step ${i + 2}`, 'Conversation', 'ticket was not created'); continue; }

    current = 'agent';
    const arrived = await qa.case(id(n++), `${T}: agent sees it with the right type and description`, 'Portal -> agent', async () => {
      const num = await agentFind(s.t.subject);
      must(num, `not found in FlexiTickets within 2 min`);
      agentNums.set(s.id, num);
      await t.openTicket(num);
      const body = (await t.page.locator('main').innerText({ timeout: 15000 }).catch(() => '')) || '';
      must(body.includes(s.t.description.slice(0, 40)), 'description missing on the agent side');
      must(new RegExp(T, 'i').test(body), `type "${T}" not shown on the agent side`);
      if (s.t.attach) must(body.includes(s.t.attach.name) || (await t.seen(t.page.locator(`img[src*="qa-bh"], a[href*="qa-bh"]`).first(), 3000)), 'the attached screenshot is not on the ticket');
      return `#${num}`;
    });
    if (!arrived) { for (let i = 0; i < 4; i++) qa.blocked(id(n++), `${T}: conversation step ${i + 3}`, 'Conversation', 'agent could not find the ticket'); continue; }
    const num = agentNums.get(s.id)!;

    await qa.case(id(n++), `${T}: agent asks a question -> customer sees it in the portal`, 'Agent -> portal', async () => {
      current = 'agent';
      await t.openTicket(num);
      await t.addMessage('Reply', tag(s, s.agentAsk));
      current = 'portal';
      await portal.openMyTicket(s.t.subject);
      must(await portal.waitForText(tag(s, s.agentAsk)), 'agent reply did not show in the portal within 90 s');
    });

    await qa.case(id(n++), `${T}: customer answers -> agent sees the answer`, 'Portal -> agent', async () => {
      current = 'portal';
      await portal.openMyTicket(s.t.subject);
      await portal.reply(tag(s, s.customerAnswer));
      current = 'agent';
      await t.openTicket(num);
      let ok = await t.seen(t.page.getByText(tag(s, s.customerAnswer)).first(), 30000);
      if (!ok) { await t.page.reload(); ok = await t.seen(t.page.getByText(tag(s, s.customerAnswer)).first(), 30000); }
      must(ok, 'customer reply did not show in FlexiTickets');
    });

    await qa.case(id(n++), `${T}: agent sends the fix and resolves the ticket`, 'Agent -> portal', async () => {
      current = 'agent';
      await t.openTicket(num);
      await t.addMessage('Reply', tag(s, s.agentFix));
      await t.setProperty('Status', 'Resolved');
      await t.page.reload();
      const st = await t.headerValue('STATUS');
      must(/resolved/i.test(st), `agent status is "${st}"`);
    });

    await qa.case(id(n++), `${T}: customer sees the fix and the resolved status`, 'Agent -> portal', async () => {
      current = 'portal';
      await portal.openMyTicket(s.t.subject);
      must(await portal.waitForText(tag(s, s.agentFix)), 'the fix reply did not show in the portal');
      const st = await portal.status();
      must(/resolved|closed|solved/i.test(st), `portal status is "${st || 'not shown'}"`);
      return `portal status: ${st}`;
    });
  }

  // ---------- portal list ----------
  if (signedIn) {
    await qa.case(id2(n++), 'Customer ticket list shows every ticket raised in this run', 'Portal list', async () => {
      current = 'portal';
      await portal.go('tickets');
      const missing: string[] = [];
      for (const s of SCENARIOS) if (agentNums.has(s.id) && !(await portal.seen(custPage.getByText(s.t.subject, { exact: true }).first(), 8000))) missing.push(s.t.type);
      must(!missing.length, `not listed: ${missing.join(', ')}`);
    });
  }

  // nothing is deleted (team rule): list the tickets this run made
  for (const [k, num] of agentNums) console.log(`ticket #${num} (${k}) kept`);
  await custPage.context().close().catch(() => {});
  qa.finish();
});

function id2(k: number) { return `PRT-${String(k).padStart(3, '0')}`; }
