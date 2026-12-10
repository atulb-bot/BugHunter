import * as fs from 'fs';
import * as path from 'path';
import { Browser, Page } from '@playwright/test';
import { HelpdeskPortalPage, loadPortalCustomer } from '../../../pages/HelpdeskPortalPage';
import { FlexiTicketsPage } from '../../../pages/FlexiTicketsPage';
import { openFlexiTickets } from '../_shared';

/** FlexiTickets end-to-end suite helpers. Ticket names: QA-AUTO-<yyyymmdd>-<n> (n counts up per day, state/qa-auto-counter.json). */
const STATE = path.join(process.cwd(), 'state', 'qa-auto-counter.json');
export const TODAY = new Date().toISOString().slice(0, 10).replace(/-/g, '');
export function nextName(what: string): string {
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  let s: { day?: string; n?: number } = {};
  try { s = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
  const n = s.day === TODAY ? (s.n || 0) + 1 : 1;
  fs.writeFileSync(STATE, JSON.stringify({ day: TODAY, n }));
  return `QA-AUTO-${TODAY}-${n} ${what}`;
}

/** Every ticket this suite creates (id, subject, case) -> agent-reports/qa-suites/flexitickets-e2e/tickets.json */
const LOG = path.join(process.cwd(), 'agent-reports', 'qa-suites', 'flexitickets-e2e', 'tickets.json');
export function recordTicket(caseId: string, subject: string, num: number | string): void {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  let a: any[] = []; try { a = JSON.parse(fs.readFileSync(LOG, 'utf8')); } catch {}
  a.push({ case: caseId, subject, ticket: num, at: new Date().toISOString() });
  fs.writeFileSync(LOG, JSON.stringify(a, null, 1));
}

export const TESTER1 = 'Atul Balodi';
export const TESTER2 = 'anshul user 2'; // Tester 2 (Mukesh is not an agent in this helpdesk)

/** Customer in its own fresh browser, signed in. */
export async function customer(browser: Browser, which: 1 | 2 = 1): Promise<HelpdeskPortalPage> {
  const c = loadPortalCustomer(which);
  if (!c.email || !c.password) throw new Error(`no login for customer ${which} in .env`);
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const p = new HelpdeskPortalPage(await ctx.newPage(), c.portalUrl);
  p.page.setDefaultTimeout(20000);
  await p.signIn(c.email, c.password);
  return p;
}
export async function agent(page: Page): Promise<FlexiTicketsPage> { return openFlexiTickets(page); }

/** Agent: find a ticket by its exact subject (waits up to 2 min for it to arrive). */
export async function agentFind(t: FlexiTicketsPage, subject: string, ms = 120000): Promise<number> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await t.goto('/tickets?custom=1&label=All');
    await t.search(subject.split(' ').slice(0, 1).join(' ')); // QA-AUTO-<day>-<n> is unique
    const rows = await t.rowNumbers();
    if (rows.length) return rows[0];
    await t.page.waitForTimeout(4000);
  }
  return 0;
}
