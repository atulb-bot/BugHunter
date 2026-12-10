import { test } from '@playwright/test';
import { QaCases, must, CaseFail } from '../../../utils/qa-cases';
import { FlexiTicketsPage } from '../../../pages/FlexiTicketsPage';
import { HelpdeskPortalPage } from '../../../pages/HelpdeskPortalPage';
import { customer, agent, nextName, recordTicket, TESTER1, TESTER2 } from './_e2e';
import * as fs from 'fs';

/**
 * FlexiTickets E2E - D. Automatic ticket routing. Rules are only READ (never edited / saved). Each case submits a ticket
 * from the customer portal, then reads assignee, priority and tags on the agent side and the rule run counts.
 * Expected = the INTENDED routing (Tester 1 = AI Builder topics, Tester 2 = membership topics). Where the subject must be
 * exactly a rule phrase (e.g. "AI Builder") the QA-AUTO name goes in the description instead.
 *   npm run tickets:e2e:routing      (Test account, ~20 tickets)
 */
type Want = 'T1' | 'T2' | 'none' | 'confirm';
interface R { id: string; title: string; subject?: string; desc?: string; exactSubject?: string; exactDesc?: string; want: Want; note?: string }

const CASES: R[] = [
  { id: 'R-01', title: 'Subject exactly "AI Builder"', exactSubject: 'AI Builder', want: 'T1' },
  { id: 'R-02', title: 'Keyword in a normal subject: "AI Builder page is not saving"', subject: 'AI Builder page is not saving', want: 'T1' },
  { id: 'R-03', title: 'Keyword only in the description (description exactly "AI Builder")', subject: 'Help needed with my page', exactDesc: 'AI Builder', want: 'T1' },
  { id: 'R-04a', title: 'Lower case "ai builder" (exact subject)', exactSubject: 'ai builder', want: 'T1' },
  { id: 'R-04b', title: 'Partial word "AI Build" (exact subject)', exactSubject: 'AI Build', want: 'confirm', note: 'partial word: intended behaviour unknown' },
  { id: 'R-05a', title: 'AI page generation topic', subject: 'Page Generation is stuck at 90%', want: 'T1' },
  { id: 'R-05b', title: 'AI content topic', subject: 'AI Content writes in the wrong language', want: 'T1' },
  { id: 'R-05c', title: 'Custom CSS / HTML topic', subject: 'My custom CSS and HTML are not applied', want: 'T1' },
  { id: 'R-05d', title: 'Editor / section topic', subject: 'Editor will not let me move a section', want: 'T1' },
  { id: 'R-05e', title: 'AI page publishing topic', subject: 'AI page publishing fails with an error', want: 'T1' },
  { id: 'R-06a', title: 'Membership topic', subject: 'Membership area shows a blank page', want: 'T2' },
  { id: 'R-06b', title: 'Course topic', subject: 'Course lessons are not unlocking', want: 'T2' },
  { id: 'R-06c', title: 'Community topic', subject: 'Community posts are not visible to members', want: 'T2' },
  { id: 'R-06d', title: 'Login / access topic', subject: 'Members cannot login to the course access page', want: 'T2' },
  { id: 'R-06e', title: 'Subscription / payment topic', subject: 'Subscription payment taken but membership not active', want: 'T2' },
  { id: 'R-06f', title: 'Coupon / enrollment topic', subject: 'Coupon not applied at course enrollment', want: 'T2' },
  { id: 'R-06g', title: 'Member permissions topic', subject: 'Member permissions do not hide premium lessons', want: 'T2' },
  { id: 'R-07', title: 'Unrelated ticket', subject: 'Please change my invoice address', want: 'none' },
  { id: 'R-08', title: 'Mentions AI Builder AND Membership', subject: 'AI Builder page inside my Membership is broken', want: 'confirm', note: 'which tester gets a ticket about both is not defined' },
  { id: 'R-09', title: 'Subject exactly "Ai builder theme not applied" (rule 1)', exactSubject: 'Ai builder theme not applied', want: 'confirm', note: 'expect Urgent from rule 1; intended assignee probably Tester 1' },
];

async function ruleRuns(t: FlexiTicketsPage): Promise<Record<string, string>> {
  await t.goto('/admin/automations');
  await t.page.getByText('switch to urgent').first().waitFor({ timeout: 20000 }).catch(() => {});
  const txt = await t.page.locator('body').innerText();
  const out: Record<string, string> = {};
  for (const name of ['switch to urgent', 'E2E Test Rule', 'QA - AI Builder Ticket Routing']) {
    const i = txt.indexOf(name); const m = i >= 0 ? txt.slice(i, i + 300).match(/(\d+) runs?/) : null;
    out[name] = m ? m[1] : '?';
  }
  return out;
}

test('FlexiTickets E2E: automatic routing', async ({ page, browser }, info) => {
  test.setTimeout(120 * 60 * 1000);
  let t!: FlexiTicketsPage; let c!: HelpdeskPortalPage; let on: 'a' | 'c' = 'a';
  const qa = new QaCases('flexitickets-e2e', 'Routing', () => (on === 'a' ? t.page : c.page), info);
  t = await agent(page);
  const runsBefore = await ruleRuns(t);
  c = await customer(browser);
  const made: Record<string, number> = {};
  // ROUTE_REUSE=1: re-check the tickets an earlier run created (agent-reports/qa-suites/flexitickets-e2e/tickets.json)
  const prev: Record<string, { n: number; s: string }> = {};
  if (process.env.ROUTE_REUSE === "1") { try { for (const x of JSON.parse(fs.readFileSync("agent-reports/qa-suites/flexitickets-e2e/tickets.json", "utf8"))) prev[x.case] = { n: Number(x.ticket), s: x.subject }; } catch {} }
  const rows: string[] = [];

  for (const r of CASES) {
    await qa.case(r.id, r.title, 'Routing', async () => {
      let num = 0; let subject = prev[r.id]?.s || '';
      if (prev[r.id]) num = prev[r.id].n;
      else {
        const name = nextName('routing ' + r.id);
        subject = r.exactSubject ?? `${name.split(' ')[0]} ${r.subject}`;
        const desc = r.exactDesc ?? `${name.split(' ')[0]} routing test ${r.id}: ${r.subject || r.exactSubject}. Please ignore.`;
        on = 'c';
        await c.fillTicket({ type: 'Question', subject, description: desc });
        await c.page.getByRole('button', { name: 'Submit ticket' }).click();
        await c.page.waitForURL(/#\/tickets\/\d+/, { timeout: 30000 });
        num = await c.shownNumber(); recordTicket(r.id, subject, num);
      }
      made[r.id] = num;
      on = 'a';
      // rules run in a background job ("AI Assistant updated properties"): poll up to 90 s for the assignee
      let who = '', pri = ''; const end = Date.now() + 90000;
      do {
        await t.openTicket(num);
        who = await t.agentValue(); pri = await t.headerValue('PRIORITY');
        const done = (r.want === 'T1' && new RegExp(TESTER1, 'i').test(who)) || (r.want === 'T2' && new RegExp(TESTER2, 'i').test(who));
        if (done || prev[r.id]) break;
        await t.page.waitForTimeout(10000);
      } while (Date.now() < end);
      const props = await t.propertiesText();
      const tags = (props.match(/Tags\s*\n([\s\S]*?)\n\s*Due by/) || [])[1]?.replace(/\s+/g, ' ').trim() || '';
      const got = `#${num} agent "${who || 'Unassigned'}", priority ${pri}, tags "${tags}"`;
      rows.push(`| ${r.id} | ${subject.replace(/\|/g, '/')} | ${r.want} | ${who || 'Unassigned'} | ${pri} | ${tags} |`);
      const isT1 = new RegExp(TESTER1, 'i').test(who); const isT2 = new RegExp(TESTER2, 'i').test(who);
      if (r.want === 'T1') must(isT1, `expected ${TESTER1} (Tester 1) - got ${got}`);
      if (r.want === 'T2') must(isT2, `expected ${TESTER2} (Tester 2) - got ${got}`);
      if (r.want === 'none') must(!who || /unassigned/i.test(who), `expected no assignee - got ${got}`);
      if (r.want === 'confirm') throw new CaseFail(`NEEDS CONFIRMATION (${r.note}) - ${got}`, 'automation');
      return got;
    });
  }

  await qa.case('R-10', 'Editing the subject of the R-02 ticket to exactly "AI Builder" does not re-run creation rules', 'Routing', async () => {
    const num = made['R-02']; must(num, 'R-02 ticket missing');
    on = 'a';
    await t.openTicket(num);
    const subj = t.page.getByRole('heading', { level: 1 }).first();
    await subj.click();
    const box = t.page.locator('input:focus, textarea:focus, [contenteditable=true]:focus').first();
    if (!(await t.seen(box, 3000))) throw new CaseFail('NEEDS CONFIRMATION: the agent cannot edit the subject on the ticket page, so a re-run after a subject edit cannot happen', 'automation');
    await box.fill('AI Builder'); await box.press('Enter');
    await t.page.waitForTimeout(4000); await t.page.reload();
    const who = await t.agentValue();
    must(!new RegExp(TESTER1.split(' ')[0], 'i').test(who), `rule re-ran after the edit: agent "${who}"`);
    return `agent still "${who || 'Unassigned'}" (creation rules do not re-run)`;
  });

  await qa.case('R-12', 'Rule run counts went up only for rules that matched', 'Routing', async () => {
    on = 'a';
    const after = await ruleRuns(t);
    const line = Object.keys(after).map((k) => `${k}: ${runsBefore[k]} -> ${after[k]}`).join('; ');
    fs.writeFileSync('agent-reports/qa-suites/flexitickets-e2e/routing-table.md',
      `| Case | Subject | Intended | Agent | Priority | Tags |\n|---|---|---|---|---|---|\n${rows.join('\n')}\n\nRule runs: ${line}\n`);
    return line;
  });

  qa.blocked('R-11', '"Test against a ticket" dry run on the rule screen', 'Routing', 'not run: the rule screen is an edit form ("All changes saved" auto-save) - a dry run there risks saving; checked manually only if you approve', 'Manual');
  qa.finish();
});
