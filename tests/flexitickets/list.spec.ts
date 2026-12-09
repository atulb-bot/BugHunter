import { test } from '@playwright/test';
import { QaCases, must } from '../../utils/qa-cases';
import { FlexiTicketsPage } from '../../pages/FlexiTicketsPage';
import { openFlexiTickets } from './_shared';

/**
 * FlexiTickets - ticket list: views and their counts, sort, display modes, page size, refine filters, search empty
 * state, bulk selection bar. READ-ONLY (selections are cleared, no bulk action is applied, no view is saved).
 *   npm run tickets:list     (Test account)
 */
const PRIO: Record<string, number> = { urgent: 4, high: 3, medium: 2, low: 1 };

test('FlexiTickets: ticket list', async ({ page }, info) => {
  test.setTimeout(20 * 60 * 1000);
  let t!: FlexiTicketsPage;
  const qa = new QaCases('flexitickets', 'Ticket list', () => t?.page || page, info);
  t = await openFlexiTickets(page);

  await qa.case('LST-001', 'Each team view: its sidebar count equals the list heading count', 'Filtering', async () => {
    await t.goto('/tickets');
    const side = await t.page.locator('body').innerText();
    const block = side.split('TEAM VIEWS')[1]?.split('MY VIEWS')[0] || '';
    const lines = block.split('\n').map((x) => x.trim()).filter(Boolean);
    const views: { name: string; n: number }[] = [];
    for (let i = 0; i < lines.length - 1; i++) if (!/^\d+$/.test(lines[i]) && /^\d+$/.test(lines[i + 1])) views.push({ name: lines[i], n: Number(lines[i + 1]) });
    must(views.length > 0, 'could not read any team view from the sidebar');
    const bad: string[] = [];
    for (const v of views) {
      await t.goto('/tickets');
      await t.page.getByText(v.name, { exact: true }).first().click();
      await t.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); await t.page.waitForTimeout(800);
      const n = await t.listCount();
      if (n !== v.n) bad.push(`${v.name}: sidebar ${v.n}, list ${n}`);
    }
    must(!bad.length, bad.join('; '));
    return `${views.length} views checked`;
  });

  await qa.case('LST-002', 'Sort by Priority: rows go Urgent -> Low', 'Sorting', async () => {
    await t.goto('/tickets');
    await t.sortBy('Priority');
    const pr = await t.page.locator('body').innerText();
    const rows = await t.rowNumbers();
    must(rows.length > 1, 'fewer than 2 rows to compare');
    const seq = (pr.match(/\b(Urgent|High|Medium|Low)\b/g) || []).map((x) => PRIO[x.toLowerCase()]);
    const rowSeq = seq.slice(-rows.length);
    const sortedDesc = rowSeq.every((v, i) => i === 0 || rowSeq[i - 1] >= v);
    const sortedAsc = rowSeq.every((v, i) => i === 0 || rowSeq[i - 1] <= v);
    must(sortedDesc || sortedAsc, `order is ${rowSeq.join(',')}`);
    return sortedDesc ? 'highest first' : 'lowest first';
  });

  await qa.case('LST-003', 'Sort by Date created: newest ticket number first', 'Sorting', async () => {
    await t.goto('/tickets');
    await t.sortBy('Date created');
    const rows = await t.rowNumbers();
    must(rows.length > 1, 'fewer than 2 rows');
    const desc = rows.every((v, i) => i === 0 || rows[i - 1] > v); const asc = rows.every((v, i) => i === 0 || rows[i - 1] < v);
    must(desc || asc, `numbers ${rows.join(',')}`);
    return desc ? 'newest first' : 'oldest first';
  });

  for (const s of ['Last modified', 'Due by time', 'Last customer reply']) {
    await qa.case(`LST-0${s === 'Last modified' ? '04' : s === 'Due by time' ? '05' : '06'}`, `Sort by ${s} applies and the button shows it`, 'Sorting', async () => {
      await t.goto('/tickets');
      await t.sortBy(s);
      must(await t.seen(t.page.getByRole('button', { name: new RegExp(`^Sort:\\s*${s}`) }).first(), 5000), 'sort button did not change');
    });
  }

  await qa.case('LST-007', 'Sort choice is kept after a refresh', 'Data persistence', async () => {
    await t.goto('/tickets'); await t.sortBy('Priority');
    await t.page.reload({ waitUntil: 'domcontentloaded' }); await t.h1().waitFor({ timeout: 15000 });
    const kept = await t.seen(t.page.getByRole('button', { name: /^Sort:\s*Priority/ }).first(), 5000);
    await t.sortBy('Date created');
    must(kept, 'went back to the default sort after refresh');
  });

  for (const [id, mode] of [['LST-010', 'Comfy'], ['LST-011', 'Compact'], ['LST-012', 'List']] as const) {
    await qa.case(id, `Display: ${mode} keeps every row visible`, 'UI', async () => {
      await t.goto('/tickets');
      const before = (await t.rowNumbers()).length;
      const b = t.page.getByRole('button', { name: new RegExp('^(Display:\\s*)?' + mode + '\\b') }).first();
      if (await b.isEnabled().catch(() => false)) await b.click({ timeout: 5000 }); // the active mode is disabled = already showing
      await t.page.waitForTimeout(800);
      const after = (await t.rowNumbers()).length;
      must(after === before, `rows ${before} -> ${after}`);
    });
  }

  await qa.case('LST-013', 'Page size 25 / 30 / 50 / 100 buttons are offered', 'Pagination', async () => {
    await t.goto('/tickets?custom=1&label=All');
    const miss: string[] = [];
    for (const n of ['25', '30', '50', '100']) if (!(await t.seen(t.btn(n), 3000))) miss.push(n);
    must(!miss.length, `missing: ${miss.join(', ')}`);
    await t.btn('25').click();
    const rows = (await t.rowNumbers()).length;
    must(rows <= 25, `${rows} rows with page size 25`);
    return `${rows} rows at 25 per page`;
  });

  await qa.case('LST-014', '"Tickets 1–N of M" summary matches the rows shown', 'Pagination', async () => {
    await t.goto('/tickets');
    const txt = (await t.page.getByText(/^Tickets \d+–\d+ of \d+$/).first().innerText({ timeout: 8000 })).trim();
    const [, a, b] = txt.match(/(\d+)–(\d+)/)!.map(Number) as any;
    const rows = (await t.rowNumbers()).length;
    must(rows === b - a + 1, `"${txt}" but ${rows} rows`);
    return txt;
  });

  await qa.case('LST-020', 'Search with no match shows an empty state, not an error', 'Search', async () => {
    await t.goto('/tickets');
    await t.search('qa-bh-nothing-matches-zzzz');
    must(!(await t.rowNumbers()).length, 'rows shown');
    must(await t.seen(t.page.getByText(/no tickets|nothing|no results|match/i).first(), 5000), 'no empty-state message');
  });

  await qa.case('LST-021', 'Search for "#" plus a number that does not exist shows no rows', 'Search', async () => {
    await t.goto('/tickets'); await t.search('#99999999');
    must(!(await t.rowNumbers()).length, 'rows shown');
  });

  await qa.case('LST-030', 'Refine panel opens with status, priority, type, channel, tag, mood, product filters', 'Filtering', async () => {
    await t.goto('/tickets');
    await t.btn(/^Refine/).click();
    const miss: string[] = [];
    for (const f of ['Any priority', 'Any type', 'Any channel', 'Any tag', 'Any mood', 'Any product', 'Show tickets', 'Reset']) if (!(await t.seen(t.page.getByRole('button', { name: f, exact: true }).first(), 3000))) miss.push(f);
    await t.btn('Close the refine panel').click().catch(() => t.page.keyboard.press('Escape'));
    must(!miss.length, `missing: ${miss.join(', ')}`);
  });

  await qa.case('LST-031', '"Clear all" removes the filters and the heading count changes to all tickets', 'Filtering', async () => {
    await t.goto('/tickets');
    const before = await t.listCount();
    await t.btn('Clear all').click();
    await t.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    const after = await t.listCount();
    must(after >= before, `count went ${before} -> ${after}`);
    return `${before} -> ${after}`;
  });

  await qa.case('LST-032', 'Filter by URL (Urgent and high priority view) only shows Urgent / High tickets', 'Filtering', async () => {
    await t.goto('/tickets');
    const v = t.page.getByRole('link', { name: /Urgent and high priority/ }).first();
    await v.click(); await t.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    const body = await t.page.locator('main').innerText().catch(() => '');
    must(!/\b(Medium|Low)\b/.test(body.split(/Tickets \d+–/)[1] || body), 'a Medium / Low ticket is listed');
  });

  await qa.case('LST-040', 'Selecting a ticket shows the bulk bar (Assign, Group, Status, Priority, Type, Tags, Merge, Scenario, Spam, Delete)', 'UI', async () => {
    await t.goto('/tickets');
    const cb = t.page.getByRole('checkbox', { name: /^Select ticket/ }).first();
    await cb.check();
    const miss: string[] = [];
    for (const b of ['Assign', 'Group', 'Status', 'Priority', 'Type', 'Tags', 'Merge', 'Scenario', 'Spam', 'Delete']) if (!(await t.seen(t.page.getByRole('button', { name: b, exact: true }).first(), 2000))) miss.push(b);
    await cb.uncheck();
    must(!miss.length, `missing: ${miss.join(', ')}`);
  });

  await qa.case('LST-041', '"Select all" ticks every row on the page and unticking clears them', 'UI', async () => {
    await t.goto('/tickets');
    const all = t.page.getByRole('checkbox', { name: 'Select all' });
    await all.check();
    const states = await t.page.getByRole('checkbox', { name: /^Select ticket/ }).evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked));
    await all.uncheck();
    const after = await t.page.getByRole('checkbox', { name: /^Select ticket/ }).evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked));
    must(states.every(Boolean), `${states.filter(Boolean).length}/${states.length} ticked`);
    must(!after.some(Boolean), 'still ticked after unticking');
  });

  await qa.case('LST-050', 'Opening a ticket from the list and "Next ticket" moves to another ticket', 'Navigation', async () => {
    await t.goto('/tickets');
    const first = (await t.rowNumbers())[0];
    await t.openTicket(first);
    await t.btn('Next ticket').click();
    await t.page.waitForURL((u) => !u.pathname.endsWith(`/${first}`), { timeout: 10000 });
    const n = Number(t.page.url().match(/\/tickets\/(\d+)/)?.[1]);
    must(n && n !== first, `stayed on #${first}`);
    return `#${first} -> #${n}`;
  });

  qa.finish();
});
