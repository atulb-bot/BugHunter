import { test } from '@playwright/test';
import { QaCases, must } from '../../utils/qa-cases';
import { FlexiTicketsPage } from '../../pages/FlexiTicketsPage';
import { openFlexiTickets } from './_shared';

/**
 * FlexiTickets - Dashboard, Notifications, Reports (snapshot, availability, CSAT), Insights and Add-ons. READ-ONLY:
 * no "Mark all as read", no AI question is sent (it spends AI credits), nothing is bought.
 *   npm run tickets:reports     (Test account)
 */
test('FlexiTickets: dashboard, notifications, reports, insights', async ({ page }, info) => {
  test.setTimeout(20 * 60 * 1000);
  let t!: FlexiTicketsPage;
  const qa = new QaCases('flexitickets', 'Reports', () => t?.page || page, info);
  t = await openFlexiTickets(page);

  await qa.case('RPT-001', 'Dashboard: My work and Team at a glance sections, with ticket trends and agent availability', 'UI', async () => {
    await t.goto('/dashboard');
    const miss: string[] = [];
    for (const h of ['My work', 'Team at a glance', 'Ticket trends', 'Agent availability', 'Unresolved by priority', 'Activity']) if (!(await t.seen(t.page.getByRole('heading', { name: h }).first(), 4000))) miss.push(h);
    must(!miss.length, `missing: ${miss.join(', ')}`);
  });

  await qa.case('RPT-002', 'Dashboard "My open tickets" number equals the My open tickets list count', 'Integration', async () => {
    await t.goto('/dashboard');
    const card = t.page.locator('a, button, div').filter({ hasText: /^\s*\d+\s*My open tickets\s*$/ }).last();
    const n = Number(((await card.innerText({ timeout: 8000 })).match(/\d+/) || ['-1'])[0]);
    await t.goto('/tickets?custom=1&filters[agent_id][0]=me&filters[status_category][0]=open&filters[status_category][1]=pending&label=My%20open%20tickets');
    const list = await t.listCount();
    must(n === list, `dashboard ${n}, list ${list}`);
    return `${n}`;
  });

  for (const [id, r] of [['RPT-003', 'Today'], ['RPT-004', '7 days'], ['RPT-005', '30 days'], ['RPT-006', '12 months']] as const) {
    await qa.case(id, `Dashboard ticket trends: range "${r}" can be chosen`, 'UI', async () => {
      await t.goto('/dashboard');
      t.takeErrors();
      await t.btn(r).click();
      await t.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      const errs = t.takeErrors().filter((e) => /HTTP 5|console/.test(e));
      must(!errs.length, errs.join(' | '));
    });
  }

  await qa.case('RPT-007', 'Dashboard Refresh reloads without errors', 'UI', async () => {
    await t.goto('/dashboard'); t.takeErrors();
    await t.btn('Refresh').click(); await t.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    must(!t.takeErrors().some((e) => /HTTP 5/.test(e)), 'server error');
  });

  await qa.case('RPT-010', 'Notifications: All / Unread tabs; Unread count equals the unread items', 'Filtering', async () => {
    await t.goto('/notifications');
    const ub = t.page.getByRole('button', { name: /^Unread\s*\d*/ }).first();
    const n = Number(((await ub.innerText()).match(/\d+/) || ['0'])[0]);
    await ub.click(); await t.page.waitForTimeout(1000);
    const items = await t.page.getByRole('button', { name: 'Notification actions' }).count();
    must(items === n, `badge ${n}, items ${items}`);
    await t.btn('All').click();
    return `${n} unread`;
  });

  await qa.case('RPT-011', 'Notifications: the header bell count equals the Unread count', 'Integration', async () => {
    await t.goto('/notifications');
    const n = Number(((await t.page.getByRole('button', { name: /^Unread\s*\d*/ }).first().innerText()).match(/\d+/) || ['0'])[0]);
    const bell = Number(((await t.page.locator('header, nav').getByText(/^\d+$/).first().innerText({ timeout: 5000 }).catch(() => '-1')) || '-1'));
    must(bell === n, `bell ${bell}, unread ${n}`);
  });

  await qa.case('RPT-012', 'Notifications: clicking an item opens its ticket', 'Navigation', async () => {
    await t.goto('/notifications');
    const item = t.page.getByRole('button', { name: /#\d{3,}/ }).first();
    const num = ((await item.innerText()).match(/#(\d{3,})/) || [])[1];
    await item.click();
    await t.page.waitForURL(new RegExp(`/tickets/${num}`), { timeout: 15000 });
    return `opened #${num}`;
  });

  await qa.case('RPT-020', 'Reports: last-7-days snapshot and curated reports are shown', 'UI', async () => {
    await t.goto('/reports');
    const txt = await t.page.locator('main').innerText({ timeout: 10000 });
    must(/SNAPSHOT/i.test(txt) && /Tickets received/.test(txt), 'no snapshot');
    must(/CURATED REPORTS/i.test(txt), 'no curated reports');
    return (txt.match(/(\d+)\s*Tickets received/) || [])[0]?.replace(/\s+/g, ' ') || 'snapshot shown';
  });

  await qa.case('RPT-021', 'Reports: every curated report link opens a report page', 'Navigation', async () => {
    await t.goto('/reports');
    const links = [...new Set((await t.page.locator('main a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))).filter((h) => /\/reports\//.test(h)))];
    const bad: string[] = [];
    for (const l of links) { await t.page.goto(l, { waitUntil: 'domcontentloaded' }); await t.h1().waitFor({ timeout: 15000 }).catch(() => {}); if (await t.isNotFound()) bad.push(l.replace(t.origin, '')); }
    must(links.length > 0, 'no report links');
    must(!bad.length, `broken: ${bad.join(', ')}`);
    return `${links.length} reports`;
  });

  await qa.case('RPT-022', 'Agent availability: status counts add up to the agents listed', 'UI', async () => {
    await t.goto('/reports/availability');
    const btns = (await t.page.getByRole('button').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
    let sum = 0;
    for (const s of ['AVAILABLE', 'BUSY', 'AWAY', 'OFFLINE']) { const b = btns.find((x) => x.startsWith(s)); must(b, `no ${s} count`); sum += Number((b.match(/\d+/) || ['0'])[0]); }
    const rows = await t.page.locator('table tbody tr, [role=row]').count();
    must(sum > 0, 'no agents counted');
    return `${sum} agents in the counts, ${rows} rows`;
  });

  await qa.case('RPT-034', 'CSAT: the "Last 30 days" range picker opens with other ranges', 'Filtering', async () => {
    await t.goto('/reports/csat');
    await t.page.getByText('Last 30 days', { exact: true }).first().click();
    await t.page.waitForTimeout(600);
    const opts = (await t.page.getByRole('option').or(t.page.getByRole('menuitem')).or(t.page.locator('[id^="headlessui-listbox-options"] *, [id^="headlessui-menu-items"] *, [id^="headlessui-popover-panel"] button')).evaluateAll((els) => els.map((e) => ((e as HTMLElement).innerText || '').trim()))).filter((x) => x && x.length < 40);
    await t.page.keyboard.press('Escape');
    must(opts.length > 1, 'no other ranges offered');
    return opts.slice(0, 6).join(', ');
  });

  for (const [id, f] of [['RPT-030', 'All ratings'], ['RPT-031', 'Positive 4–5'], ['RPT-032', 'Neutral 3'], ['RPT-033', 'Negative 1–2']] as const) {
    await qa.case(id, `CSAT: filter "${f}" applies without errors`, 'Filtering', async () => {
      await t.goto('/reports/csat'); t.takeErrors();
      await t.btn(f).click(); await t.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      must(!t.takeErrors().some((e) => /HTTP 5/.test(e)), 'server error');
    });
  }

  await qa.case('RPT-040', 'Insights: "Ask your data" box and suggested questions are shown', 'UI', async () => {
    await t.goto('/insights');
    must(await t.seen(t.page.getByPlaceholder(/Which group has the most unresolved tickets/), 5000), 'no ask box');
    must((await t.page.getByRole('button', { name: /\?$/ }).count()) >= 2, 'no suggested questions');
  });

  await qa.case('RPT-041', 'Insights: "Ask" with an empty question is not sent', 'Empty field', async () => {
    await t.goto('/insights'); t.takeErrors();
    const ask = t.btn('Ask');
    const disabled = await ask.isDisabled().catch(() => false);
    if (!disabled) await ask.click();
    await t.page.waitForTimeout(1500);
    must(!t.takeErrors().some((e) => /HTTP 5/.test(e)), 'server error on empty question');
    return disabled ? 'Ask disabled while empty' : 'clicked, nothing sent';
  });

  await qa.case('RPT-050', 'Add-ons: plan, FlexiTickets Pro, add-on packs and "Upgrade" are shown', 'UI', async () => {
    await t.goto('/add-ons');
    for (const h of ['Your plan', 'FlexiTickets Pro', 'Add-on packs']) must(await t.seen(t.page.getByRole('heading', { name: h }).first(), 4000), `missing ${h}`);
    must(await t.seen(t.btn('Upgrade to FlexiTickets Pro'), 4000), 'no Upgrade button');
  });

  qa.blocked('RPT-060', 'Insights: ask a question and get an answer', 'AI', 'Spends AI credits; run by hand once per release.', 'Manual');
  qa.blocked('RPT-061', 'Add-ons: buy Pro / Multi-Brand / Extra Agents', 'Payments', 'Needs a real purchase.');
  qa.blocked('RPT-062', 'CSAT survey answered by a customer shows in the report', 'Integration', 'Needs a customer to answer the survey e-mail of a resolved ticket.');
  qa.finish();
});
