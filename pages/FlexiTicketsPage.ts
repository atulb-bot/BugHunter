import { Locator, Page, expect } from '@playwright/test';
import { AppsPage } from './AppsPage';
import { Logger } from '../utils/logger';

/**
 * FlexiTickets (Apps -> "Flexi Ticket" card): the helpdesk app at flexitickets.flexifunnels.com.
 * Screens (explored 9 Dec 2026, Test account): Dashboard, Tickets (views, refine, sort, bulk actions), New ticket,
 * ticket page (reply / note / properties / more actions), Notifications, Reports (+ availability, CSAT), Insights,
 * Add-ons, Admin (agents, groups, roles, shifts, email, notifications, SLA, automations, business hours, ticket fields,
 * statuses, contact fields, blocklist, canned responses, scenarios, templates, AI, AI agent, portal, products, CSAT,
 * account, security, audit log, API, domains, integrations).
 * Everything the tests create is named "QA BH <run id> ..." and requesters use @example.com.
 */
export interface NewTicket {
  requester: string;          // e-mail (a new requester is created when no contact matches)
  subject: string;
  description: string;
  priority?: 'Low' | 'Medium' | 'High' | 'Urgent';
  type?: string;              // Question | Incident | Problem | Feature Request | Refund
  group?: string;
  tags?: string[];
}

export class FlexiTicketsPage {
  origin = '';
  readonly errors: string[] = [];
  private watching = false;

  constructor(public page: Page) {
    try { const u = new URL(page.url()); if (/flexitickets/i.test(u.host)) this.origin = u.origin; } catch { /* not opened yet */ }
  }

  /** Apps -> Flexi Ticket -> Launch; returns the page object on the app's tab (dashboard loaded). */
  static async launch(page: Page): Promise<FlexiTicketsPage> {
    const ap = await new AppsPage(page).launchApp('Flexi Ticket');
    const t = new FlexiTicketsPage(ap);
    ap.setDefaultTimeout(20000); // fail fast inside the app (the project default is 2 minutes)
    await ap.waitForURL(/flexitickets[^/]*\/(dashboard|tickets|admin)/i, { timeout: 60000 });
    t.origin = new URL(ap.url()).origin;
    t.watch();
    await t.h1().waitFor({ state: 'visible', timeout: 30000 });
    return t;
  }

  /** Records console errors and failed (4xx/5xx) requests of the app itself. */
  watch(): void {
    if (this.watching) return; this.watching = true;
    this.page.on('console', (m) => { if (m.type() === 'error') this.errors.push(`console @ ${this.path()}: ${m.text().slice(0, 200)}`); });
    this.page.on('response', (r) => {
      if (r.status() >= 400 && /flexitickets/i.test(r.url())) this.errors.push(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(this.origin, '').slice(0, 140)}`);
    });
  }
  takeErrors(): string[] { return this.errors.splice(0); }
  path(): string { try { return new URL(this.page.url()).pathname + new URL(this.page.url()).search; } catch { return ''; } }

  h1(): Locator { return this.page.locator('h1:visible').first(); }
  async heading(): Promise<string> { return ((await this.h1().innerText({ timeout: 15000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim(); }

  async goto(path: string): Promise<void> {
    await this.page.goto(this.origin + path, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await this.h1().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  }

  /** "We couldn't find that page" / error screens. */
  async isNotFound(): Promise<boolean> {
    return this.page.getByText(/couldn.t find that page|page not found|something went wrong|server error/i).first()
      .waitFor({ state: 'visible', timeout: 1500 }).then(() => true).catch(() => false);
  }

  btn(name: string | RegExp, exact = true): Locator { return this.page.getByRole('button', typeof name === 'string' ? { name, exact } : { name }).first(); }
  async seen(l: Locator, timeout = 10000): Promise<boolean> { return l.waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false); }

  // ---------------- new ticket ----------------
  async openNewTicket(): Promise<void> {
    await this.goto('/tickets/create');
    await this.page.getByPlaceholder('Short summary of the issue').waitFor({ state: 'visible', timeout: 20000 });
  }
  requesterBox(): Locator { return this.page.getByPlaceholder('Search by name, email or phone…'); }
  subjectBox(): Locator { return this.page.getByPlaceholder('Short summary of the issue'); }
  descriptionBox(): Locator { return this.page.locator('[contenteditable="true"]:visible').first(); }

  /** Rich-text editors sit in small scroll areas: scroll + focus instead of a plain click. */
  async typeInEditor(box: Locator, text: string): Promise<void> {
    await box.waitFor({ state: 'attached', timeout: 10000 });
    await box.scrollIntoViewIfNeeded().catch(() => {});
    await box.click({ timeout: 5000 }).catch(() => box.focus());
    await this.page.keyboard.type(text);
    let got = ((await box.innerText().catch(() => '')) || '').trim();
    if (!got.includes(text.slice(0, 20))) { await box.focus(); await this.page.keyboard.type(text); got = ((await box.innerText().catch(() => '')) || '').trim(); }
    if (!got.includes(text.slice(0, 20))) throw new Error(`the editor did not take the text (BUG-FT-02: description box squeezed out of view); it holds "${got.slice(0, 60)}"`);
  }

  async chooseRequester(email: string): Promise<void> {
    await this.requesterBox().fill(email);
    const create = this.page.getByText(new RegExp(`Create .${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}. as a new requester`, 'i')).first();
    const existing = this.page.getByRole('option', { name: new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first();
    await expect(create.or(existing)).toBeVisible({ timeout: 15000 });
    if (await create.isVisible().catch(() => false)) await create.click(); else await existing.click();
    await this.page.getByText('No requester yet').waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  }

  async pickFromCombo(input: Locator, value: string): Promise<void> {
    await input.click(); await input.fill(value);
    const opt = this.page.getByRole('option', { name: value, exact: true }).first();
    await opt.waitFor({ state: 'visible', timeout: 10000 }); await opt.click();
  }

  async pickFromMenu(button: Locator, value: string): Promise<void> {
    await button.click();
    const opt = this.page.getByRole('option', { name: value, exact: true }).or(this.page.getByRole('menuitem', { name: value, exact: true })).first();
    await opt.waitFor({ state: 'visible', timeout: 10000 }); await opt.click();
  }

  async fillNewTicket(t: NewTicket): Promise<void> {
    await this.chooseRequester(t.requester);
    await this.subjectBox().fill(t.subject);
    await this.typeInEditor(this.descriptionBox(), t.description);
    if (t.priority) await this.btn(t.priority).click();
    if (t.type) await this.pickFromMenu(this.btn('Select a type'), t.type);
    if (t.group) await this.pickFromCombo(this.page.getByPlaceholder('No group'), t.group);
    for (const tag of t.tags || []) { const tb = this.page.getByPlaceholder('Add tags…'); await tb.fill(tag); await tb.press('Enter'); }
    await this.fillRequiredCustomFields();
  }

  /** Required custom fields of the account ("Old Customer*" on the Test account): tick a required checkbox. */
  async fillRequiredCustomFields(): Promise<void> {
    // BUG-FT-03: a required checkbox gives no message when left empty, so tick every required one (label ends with *)
    const req = this.page.locator('label').filter({ hasText: /\*\s*$/ }).filter({ has: this.page.locator('input[type=checkbox]') });
    const n = await req.count();
    for (let i = 0; i < n; i++) {
      const c = req.nth(i).locator('input[type=checkbox]').first();
      await c.scrollIntoViewIfNeeded().catch(() => {});
      if (!(await c.isChecked())) await c.check({ force: true }).catch(() => req.nth(i).click());
    }
    if (!n) { // label not wrapping the box: find "<name>*" text next to a checkbox
      const row = this.page.locator('div').filter({ has: this.page.locator('input[type=checkbox]') }).filter({ hasText: /^\s*[^\n*]+\*\s*$/ });
      for (let i = 0; i < await row.count(); i++) { const c = row.nth(i).locator('input[type=checkbox]').first(); if (!(await c.isChecked())) await c.check({ force: true }).catch(() => {}); }
    }
  }

  /** Creates the ticket and returns its number (from the /tickets/<n> address it opens). */
  async createTicket(t: NewTicket): Promise<number> {
    await this.openNewTicket();
    await this.fillNewTicket(t);
    await this.btn('Create ticket').click();
    await this.page.waitForURL(/\/tickets\/\d+/, { timeout: 30000 });
    const n = Number(this.page.url().match(/\/tickets\/(\d+)/)![1]);
    Logger.info('TICKETS', `Created ticket #${n} "${t.subject}"`);
    return n;
  }

  // ---------------- ticket page ----------------
  async openTicket(n: number): Promise<void> {
    await this.goto(`/tickets/${n}`);
    // the ticket page is ready when its composer bar (Reply) is shown
    await this.page.getByRole("button", { name: "Reply", exact: true }).first().waitFor({ state: "visible", timeout: 45000 }).catch(() => {});
  }
  properties(): Locator { return this.page.locator('aside, section, div').filter({ has: this.page.getByText('Properties', { exact: true }) }).filter({ has: this.btn('Update') }).last(); }

  /** Reply / Add note composer: writes the text and sends it. kind = 'Reply' (emailed to the requester) or 'Add note' (private). */
  async addMessage(kind: 'Reply' | 'Add note', text: string): Promise<void> {
    await this.page.getByRole('button', { name: kind, exact: true }).first().click();
    await this.page.keyboard.press('Escape').catch(() => {}); // close a left-open "Send and set status" menu
    const box = this.page.locator('[contenteditable="true"]:visible').last();
    // a saved draft ("Draft saved") would be sent together with the new text: empty the editor first
    if (((await box.innerText().catch(() => '')) || '').trim()) {
      await box.click(); await this.page.keyboard.press('Control+A'); await this.page.keyboard.press('Delete');
    }
    await this.typeInEditor(box, text);
    // Reply: the exact "Send" button (the arrow next to it opens "Send and set status"); note: the composer's own submit
    const send = kind === 'Add note'
      ? this.page.getByRole('button', { name: /^(Add note|Save note)$/ }).last()
      : this.page.getByRole('button', { name: 'Send', exact: true }).last();
    await send.click();
    // sent = the text is in the conversation, outside any editor (the composer itself also contains it while typing)
    await expect.poll(() => this.page.evaluate((needle) => [...document.querySelectorAll("p, div, span")].some((e) => !e.closest("[contenteditable=true]") && e.children.length === 0 && (e.textContent || "").includes(needle)), text.slice(0, 40)), { timeout: 20000 }).toBe(true);
  }

  /** Properties panel: open a property's picker (Status / Priority / Type / Group / Agent) and choose a value, then Update. */
  async setProperty(label: 'Status' | 'Priority' | 'Type', value: string): Promise<void> {
    // Properties panel: "<Label>*" sits above a listbox button showing the current value
    const current = label === 'Type' ? '' : await this.headerValue(label.toUpperCase() as 'STATUS' | 'PRIORITY');
    const panel = this.page.locator('div').filter({ has: this.page.getByRole('button', { name: 'Update', exact: true }) }).filter({ hasText: label }).last();
    const lab = panel.getByText(label, { exact: true }).first();
    let field = lab.locator('xpath=ancestor::*[.//button][1]').getByRole('button').first();
    if (current) { const byVal = panel.getByRole('button', { name: new RegExp('^\\s*' + current + '\\s*$') }).first(); if (await byVal.isVisible().catch(() => false)) field = byVal; }
    await field.scrollIntoViewIfNeeded().catch(() => {});
    await field.click();
    const opt = this.page.getByRole('option', { name: value }).or(this.page.getByRole('menuitem', { name: value })).first();
    await opt.waitFor({ state: 'visible', timeout: 10000 }); await opt.click();
    const upd = panel.getByRole('button', { name: 'Update', exact: true });
    await upd.scrollIntoViewIfNeeded().catch(() => {});
    await upd.click();
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  }

  /** Status from the header chip ("STATUS Open" button) - no Update needed. Falls back to the Properties panel. */
  async setStatus(value: string): Promise<void> { return this.setHeaderChip("STATUS", value); }
  async setPriority(value: string): Promise<void> { return this.setHeaderChip("PRIORITY", value); }
  async setHeaderChip(label: "STATUS" | "PRIORITY", value: string): Promise<void> {
    if (new RegExp("^" + value + "$", "i").test(await this.headerValue(label))) return; // already set
    const chip = this.page.getByRole("button", { name: new RegExp("^\\s*" + label, "i") }).first();
    if (await this.seen(chip, 5000)) {
      await chip.click();
      const o = this.page.getByRole("option", { name: value, exact: true }).or(this.page.getByRole("menuitem", { name: value, exact: true })).or(this.page.getByRole("button", { name: value, exact: true })).first();
      if (await this.seen(o, 5000)) { await o.click(); await this.page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {}); await this.page.waitForTimeout(1000); return; }
      await this.page.keyboard.press("Escape");
    }
    await this.setProperty(label === "STATUS" ? "Status" : "Priority", value);
  }

  /** Properties -> Agent / Group search box ("— Unassigned —"). */
  propCombo(label: 'Agent' | 'Group'): Locator {
    return this.page.locator('label').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).first().locator('xpath=following::input[1]');
  }
  async propUpdate(): Promise<void> {
    const upd = this.page.getByRole('button', { name: 'Update', exact: true }).last();
    await upd.scrollIntoViewIfNeeded().catch(() => {});
    await upd.click();
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await this.page.waitForTimeout(1000);
  }
  /** Assigns the open ticket to an agent (partial name ok) and saves with Update. */
  async assignAgent(name: string): Promise<void> {
    const box = this.propCombo("Agent");
    await box.scrollIntoViewIfNeeded().catch(() => {});
    if (new RegExp(name, "i").test(await box.inputValue().catch(() => ""))) return; // already assigned
    await box.click(); await box.fill("");
    await this.page.getByRole("option").first().waitFor({ state: "visible", timeout: 10000 });
    const all = (await this.page.getByRole("option").allInnerTexts()).map((x) => x.trim()).filter((x) => !/Unassigned/.test(x));
    const opt = this.page.getByRole("option", { name: new RegExp(name, "i") }).first();
    if (!(await opt.isVisible().catch(() => false))) { await this.page.keyboard.press("Escape"); throw new Error(`"${name}" is not in the Agent list (agents: ${all.join(", ")})`); }
    await opt.click();
    await this.propUpdate();
  }
  async agentValue(): Promise<string> { return (await this.headerValue('AGENT')) || (await this.propCombo('Agent').inputValue().catch(() => '')); }
  /** Adds a tag in Properties and saves. */
  async addTag(tag: string): Promise<void> {
    if (await this.page.getByText(tag, { exact: true }).first().isVisible().catch(() => false)) return; // already tagged
    const tb = this.page.getByPlaceholder('Add tags…').last();
    await tb.scrollIntoViewIfNeeded().catch(() => {});
    await tb.fill(tag); await tb.press('Enter');
    await this.propUpdate();
  }
  /** Text of the Properties panel (tags, type, ...). */
  async propertiesText(): Promise<string> {
    const p = this.page.locator('div').filter({ has: this.page.getByRole('button', { name: 'Update', exact: true }) }).filter({ hasText: 'Tags' }).last();
    return (await p.innerText({ timeout: 10000 }).catch(() => '')) || '';
  }

  /** The header strip value (STATUS / PRIORITY / AGENT), e.g. "Open". The strip is plain text, not buttons. */
  async headerValue(label: 'STATUS' | 'PRIORITY' | 'AGENT'): Promise<string> {
    const lab = this.page.locator('span').filter({ hasText: new RegExp('^' + label + '$', 'i') }).first();
    const txt = (await lab.locator('xpath=..').innerText({ timeout: 10000 }).catch(() => '')) || '';
    return txt.replace(new RegExp('^\\s*' + label, 'i'), '').replace(/\s+/g, ' ').trim();
  }

  async moreAction(item: 'Merge…' | 'Create child ticket' | 'Add to a shared issue…' | 'Make it a shared issue' | 'Mark as spam' | 'Delete'): Promise<void> {
    if (/delete|trash|remove/i.test(String(item))) throw new Error("FlexiTickets suite never deletes created data (blocked: " + String(item) + ")");
    await this.btn('More actions').click();
    const mi = this.page.getByRole('menuitem', { name: item }).or(this.page.getByRole('button', { name: item, exact: true })).first();
    await mi.waitFor({ state: 'visible', timeout: 10000 }); await mi.click();
  }

  /** Deletes the open ticket (More actions -> Delete, confirming when asked). Goes to Trash. */
  async deleteOpenTicket(): Promise<void> {
    await this.moreAction('Delete');
    const confirm = this.page.getByRole('dialog').getByRole('button', { name: /^(Delete|Move to trash|Yes)/i }).first();
    if (await this.seen(confirm, 4000)) await confirm.click();
    await this.page.waitForURL((u) => !/\/tickets\/\d+$/.test(u.pathname), { timeout: 15000 }).catch(() => {});
  }

  // ---------------- tickets list ----------------
  searchBox(): Locator { return this.page.getByPlaceholder('Search subject, requester or #number…'); }
  row(n: number): Locator { return this.page.getByRole('checkbox', { name: `Select ticket #${n}` }); }
  async listCount(): Promise<number> {
    const t = await this.heading(); const m = t.match(/(\d+)\s*$/); return m ? Number(m[1]) : -1;
  }
  async search(q: string): Promise<void> {
    await this.searchBox().fill(q); await this.searchBox().press('Enter');
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await this.page.waitForTimeout(800);
  }
  async rowNumbers(): Promise<number[]> {
    const names = await this.page.getByRole('checkbox', { name: /^Select ticket #\d+/ }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || ''));
    return names.map((s) => Number((s.match(/#(\d+)/) || [])[1])).filter(Boolean);
  }
  async sortBy(name: string): Promise<void> {
    await this.btn(/^Sort:/).click();
    const o = this.page.getByRole('menuitem', { name, exact: true }).or(this.page.getByRole('option', { name, exact: true })).or(this.page.getByRole('button', { name, exact: true })).last();
    await o.click(); await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  }

  // ---------------- admin lists ----------------
  /** Admin list row (group / status / canned response / template ...) by its visible name. */
  adminRow(name: string): Locator { return this.page.getByRole('button', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first(); }

  /** Opens the "<kind> actions" menu next to a named row and clicks an item (e.g. Delete), confirming when asked. */
  async adminRowAction(name: string, actionsLabel: string, item: string | RegExp): Promise<void> {
    if (/delete|trash|remove/i.test(String(item))) throw new Error("FlexiTickets suite never deletes created data (blocked: " + String(item) + ")");
    const container = this.page.locator('li, tr, [role=row], div').filter({ hasText: name }).filter({ has: this.page.getByRole('button', { name: actionsLabel }) }).last();
    await container.getByRole('button', { name: actionsLabel }).first().click();
    const mi = this.page.getByRole('menuitem', { name: item }).or(this.page.getByRole('button', { name: item })).last();
    await mi.waitFor({ state: 'visible', timeout: 10000 }); await mi.click();
    const confirm = this.page.getByRole('dialog').getByRole('button', { name: /^(Delete|Remove|Yes|Confirm)/i }).last();
    if (await this.seen(confirm, 4000)) await confirm.click();
    await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  }
}
