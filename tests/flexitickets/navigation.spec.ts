import { test, expect } from '@playwright/test';
import { QaCases, must } from '../../utils/qa-cases';
import { FlexiTicketsPage } from '../../pages/FlexiTicketsPage';
import { openFlexiTickets } from './_shared';

/**
 * FlexiTickets - navigation, every screen loads, access control, responsive layout. READ-ONLY (nothing is saved).
 *   npm run tickets:nav     (Test account)
 */
const MAIN: [string, string, RegExp][] = [
  ['NAV-002', '/dashboard', /^Good (morning|afternoon|evening)/],
  ['NAV-003', '/tickets', /tickets/i],
  ['NAV-004', '/tickets/create', /^New ticket$/],
  ['NAV-005', '/notifications', /^Notifications$/],
  ['NAV-006', '/reports', /^Reports & analytics$/],
  ['NAV-007', '/reports/availability', /^Agent availability$/],
  ['NAV-008', '/reports/csat', /^Customer satisfaction$/],
  ['NAV-009', '/insights', /^Insights$/],
  ['NAV-010', '/add-ons', /^Add-ons$/],
  ['NAV-011', '/admin', /^Admin settings$/],
];
const ADMIN: [string, string][] = [
  ['agents', 'Agents'], ['groups', 'Groups'], ['roles', 'Roles'], ['shifts', 'Shifts & out of office'], ['email', 'Email'],
  ['notifications', 'Email notifications'], ['sla', 'SLA policies'], ['automations', 'Automations'], ['business-hours', 'Business hours'],
  ['ticket-fields', 'Ticket fields & forms'], ['statuses', 'Ticket statuses'], ['contact-fields', 'Contact fields'], ['blocklist', 'Spam & blocklist'],
  ['canned', 'Canned responses'], ['scenarios', 'Scenario automations'], ['templates', 'Ticket templates'], ['ai', 'AI settings & usage'],
  ['ai/agent', 'AI agent'], ['portal', 'Portal & branding'], ['products', 'Products'], ['csat', 'Satisfaction survey'], ['account', 'Helpdesk settings'],
  ['security', 'Security'], ['audit-log', 'Audit log'], ['api', 'API keys & webhooks'], ['integration-settings', 'Domains & account'], ['integrations', 'Integrations'],
];

test('FlexiTickets: navigation and screens', async ({ page, browser }, info) => {
  test.setTimeout(25 * 60 * 1000);
  let t!: FlexiTicketsPage;
  const qa = new QaCases('flexitickets', 'Navigation', () => t?.page || page, info);

  await qa.case('NAV-001', 'Apps -> Flexi Ticket -> Launch opens the FlexiTickets dashboard', 'Navigation', async () => {
    t = await openFlexiTickets(page);
    must(/\/dashboard/.test(t.page.url()), `opened ${t.page.url()}`);
    return `opened ${t.origin}/dashboard`;
  });
  if (!t) return qa.finish();

  for (const [id, p, h] of MAIN) {
    await qa.case(id, `${p} loads with its heading and no errors`, 'Navigation', async () => {
      t.takeErrors();
      await t.goto(p);
      must(!(await t.isNotFound()), `${p} shows a not-found / error page`);
      const head = await t.heading();
      must(h.test(head), `heading is "${head}"`);
      const errs = t.takeErrors().filter((e) => !/favicon|sentry|analytics|hotjar/i.test(e));
      must(!errs.some((e) => /HTTP 5\d\d/.test(e)), `server errors: ${errs.join(' | ')}`);
      return `"${head}"${errs.length ? ` (console: ${errs.length})` : ''}`;
    });
  }

  for (const [i, [slug, h]] of ADMIN.entries()) {
    await qa.case(`NAV-${String(20 + i).padStart(3, '0')}`, `Admin -> ${h} (/admin/${slug}) loads`, 'Navigation', async () => {
      t.takeErrors();
      await t.goto(`/admin/${slug}`);
      must(!(await t.isNotFound()), `/admin/${slug} shows a not-found page`);
      const head = await t.heading();
      must(head.toLowerCase().startsWith(h.toLowerCase()), `heading is "${head}"`);
      const errs = t.takeErrors();
      must(!errs.some((e) => /HTTP 5\d\d/.test(e)), `server errors: ${errs.join(' | ')}`);
      return `"${head}"`;
    });
  }

  await qa.case('NAV-050', 'Every link on the Admin settings page opens a real page (no "couldn\'t find that page")', 'Navigation', async () => {
    await t.goto('/admin');
    const links = [...new Set((await t.page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))).filter((h) => h.startsWith(t.origin) && !/logout/i.test(h)))];
    must(links.length > 5, `only ${links.length} links found on Admin`);
    const broken: string[] = [];
    for (const l of links) { await t.page.goto(l, { waitUntil: 'domcontentloaded', timeout: 30000 }); await t.h1().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}); if (await t.isNotFound()) broken.push(l.replace(t.origin, '')); }
    must(!broken.length, `${broken.length} of ${links.length} links are broken: ${broken.join(', ')}`);
    return `${links.length} links checked`;
  });

  await qa.case('NAV-051', 'Main menu has Dashboard, Tickets, Add-ons, Admin, Customer portal', 'Navigation', async () => {
    await t.goto('/dashboard');
    const missing: string[] = [];
    for (const n of ['Dashboard', 'Tickets', 'Add-ons', 'Admin', 'Customer portal']) if (!(await t.seen(t.page.getByRole('link', { name: new RegExp('^\\s*' + n) }).or(t.page.getByText(n, { exact: true })).first(), 3000))) missing.push(n);
    must(!missing.length, `missing: ${missing.join(', ')}`);
  });

  await qa.case('NAV-052', 'Menu link Tickets opens the ticket list', 'Navigation', async () => {
    await t.goto('/dashboard');
    await t.page.getByRole('link', { name: 'Tickets', exact: true }).first().click();
    await t.page.waitForURL(/\/tickets/, { timeout: 15000 });
    must(/tickets/i.test(await t.heading()), `heading "${await t.heading()}"`);
  });

  await qa.case('NAV-053', '"New" menu offers Ticket, Outbound email, Contact, Article', 'Navigation', async () => {
    await t.goto('/dashboard');
    await t.btn('New').click();
    const missing: string[] = [];
    for (const n of ['Ticket', 'Outbound email', 'Contact', 'Article']) if (!(await t.seen(t.page.getByText(n, { exact: true }).last(), 3000))) missing.push(n);
    await t.page.keyboard.press('Escape');
    must(!missing.length, `missing: ${missing.join(', ')}`);
  });

  await qa.case('NAV-054', 'Global search opens a search box for tickets, contacts and articles', 'Navigation', async () => {
    await t.goto('/dashboard');
    await t.btn('Search').click();
    const box = t.page.getByPlaceholder('Search tickets, contacts, articles…');
    must(await t.seen(box, 5000), 'search box did not open');
    await box.fill('#');
    await t.page.keyboard.press('Escape');
  });

  await qa.case('NAV-055', 'Opening a ticket number that does not exist shows a not-found message, not a crash', 'Error handling', async () => {
    t.takeErrors();
    await t.page.goto(`${t.origin}/tickets/99999999`, { waitUntil: 'domcontentloaded' });
    await t.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    const nf = await t.page.getByText(/not found|couldn.t find|doesn.t exist|no ticket/i).first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
    const errs = t.takeErrors();
    must(nf, `no not-found message (url ${t.path()}, heading "${await t.heading()}")`);
    must(!errs.some((e) => /HTTP 5\d\d/.test(e)), `server error: ${errs.join(' | ')}`);
  });

  await qa.case('NAV-056', 'An unknown app address shows the not-found page with Go back', 'Error handling', async () => {
    await t.page.goto(`${t.origin}/qa-no-such-page`, { waitUntil: 'domcontentloaded' });
    must(await t.isNotFound(), 'no not-found page');
    must(await t.seen(t.btn('Go back'), 3000), 'no Go back button');
  });

  await qa.case('NAV-060', 'Logged out: opening /tickets asks for sign-in (no data shown)', 'Access control', async () => {
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const p = await ctx.newPage();
    try {
      await p.goto(`${t.origin}/tickets`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      const shows = await p.getByPlaceholder('Search subject, requester or #number…').waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false);
      must(!shows, `the ticket list is shown without signing in (${p.url()})`);
      return `went to ${p.url().replace(/\?.*/, '')}`;
    } finally { await ctx.close(); }
  });

  await qa.case('NAV-061', 'Logged out: the API does not return tickets', 'Access control', async () => {
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    try {
      const r = await ctx.request.get(`${t.origin}/api/tickets`, { failOnStatusCode: false, timeout: 20000, maxRedirects: 0 });
      const body = (await r.text()).slice(0, 300);
      must(r.status() >= 300 || !/"subject"/.test(body), `HTTP ${r.status()} with ticket data`);
      return `HTTP ${r.status()}`;
    } finally { await ctx.close(); }
  });

  for (const [id, w, p] of [['NAV-070', 390, '/tickets'], ['NAV-071', 390, '/dashboard'], ['NAV-072', 390, '/tickets/create'], ['NAV-073', 768, '/tickets'], ['NAV-074', 1024, '/admin']] as [string, number, string][]) {
    await qa.case(id, `${p} at ${w}px wide: no sideways scroll`, 'Responsive UI', async () => {
      await t.page.setViewportSize({ width: w, height: 900 });
      await t.goto(p);
      const over = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await t.page.setViewportSize({ width: 1366, height: 900 });
      must(over <= 2, `page is ${over}px wider than the screen`);
    });
  }

  await qa.case('NAV-075', 'At 390px the main menu is behind "Open main menu" and opens', 'Responsive UI', async () => {
    await t.page.setViewportSize({ width: 390, height: 860 });
    await t.goto('/dashboard');
    const b = t.page.getByRole('button', { name: /main menu|menu|navigation/i }).first();
    must(await t.seen(b, 5000), 'no main-menu button on mobile');
    await b.click();
    const ok = await t.seen(t.page.getByRole('link', { name: 'Tickets', exact: true }).first(), 5000);
    await t.page.setViewportSize({ width: 1366, height: 900 });
    must(ok, 'menu did not show Tickets');
  });

  qa.blocked('NAV-080', 'Cross-browser: Firefox and WebKit', 'Cross-browser', 'The project runs Chromium only (playwright.config.ts). Run with --project firefox/webkit after adding those projects.', 'Skipped');
  qa.finish();
});
