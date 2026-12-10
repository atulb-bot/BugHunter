import { Page, Locator } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { waitForManualStep } from '../utils/manual-assist';

/**
 * FlexiTickets CUSTOMER portal (the public help desk a business shares with its customers), e.g.
 * https://bmflexi.flexifunnels.com/tests-helpdesk#/  - hash routes: #/tickets/new, #/login, #/signup, #/search.
 *
 * Login + address come from helpdesk-customer.json (git-ignored, personal):
 *   { "portalUrl": "https://.../tests-helpdesk", "name": "...", "email": "...", "password": "..." }
 * Env overrides: HELPDESK_URL, HELPDESK_EMAIL, HELPDESK_PASSWORD.
 *
 * The ticket form ends with a "Quick check" picture code (anti-spam). It is NEVER read or bypassed by the script:
 * the run pauses (waitForManualStep) and the person types the code and presses Submit ticket.
 * The form also has a hidden "Website" field (spam trap) that must stay empty - this class never touches it.
 */
export interface PortalCustomer { portalUrl: string; name: string; email: string; password: string }

/** KEY=value lines of .env (git-ignored). Only the keys asked for; never logged. */
function readDotEnv(): Record<string, string> {
  const f = path.resolve(process.cwd(), '.env');
  const out: Record<string, string> = {};
  if (!fs.existsSync(f)) return out;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

/** Customer login: env > .env (CUSTOMER_EMAIL / CUSTOMER_PASSWORD / HELPDESK_URL) > helpdesk-customer.json. which = 2 -> CUSTOMER2_*. */
export function loadPortalCustomer(which: 1 | 2 = 1): PortalCustomer {
  const file = path.resolve(process.cwd(), 'helpdesk-customer.json');
  const j = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const e = { ...readDotEnv(), ...process.env } as Record<string, string | undefined>;
  const p = which === 2 ? 'CUSTOMER2_' : 'CUSTOMER_';
  return {
    portalUrl: String(e.HELPDESK_URL || j.portalUrl || 'https://bmflexi.flexifunnels.com/tests-helpdesk').replace(/[#/]+$/, ''),
    name: String(j.name || 'QA Customer'),
    email: String(e[p + 'EMAIL'] || (which === 1 ? e.HELPDESK_EMAIL || j.email : '') || ''),
    password: String(e[p + 'PASSWORD'] || (which === 1 ? e.HELPDESK_PASSWORD || j.password : '') || ''),
  };
}

export interface PortalTicket {
  subject: string;
  type: 'Question' | 'Incident' | 'Problem' | 'Feature Request' | 'Refund';
  description: string;
  joinedBefore2026?: boolean;
  attach?: { name: string; mimeType: string; buffer: Buffer };
  guest?: { name: string; email: string };
}

export class HelpdeskPortalPage {
  constructor(readonly page: Page, readonly base: string) {}

  async seen(l: Locator, timeout = 10000): Promise<boolean> { return l.waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false); }
  async go(route: string): Promise<void> {
    await this.page.goto(`${this.base}#/${route.replace(/^[#/]+/, '')}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  }
  text(): Promise<string> { return this.page.locator('body').innerText({ timeout: 10000 }).catch(() => ''); }

  // ---------------- sign in ----------------
  async signIn(email: string, password: string): Promise<void> {
    await this.go('login');
    const pwTab = this.page.getByRole('button', { name: 'Password', exact: true });
    if (await this.seen(pwTab, 3000)) await pwTab.click();
    await this.page.getByPlaceholder('you@company.com').fill(email);
    await this.page.locator('input[type=password]').first().fill(password);
    await this.page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
    const ok = await this.page.waitForURL((u) => !/#\/login/.test(u.href), { timeout: 20000 }).then(() => true).catch(() => false);
    if (!ok) {
      const err = (await this.page.getByText(/invalid|incorrect|not (verified|activated)|wrong/i).first().innerText({ timeout: 2000 }).catch(() => '')) || 'still on the sign-in page';
      throw new Error(`customer portal sign-in failed for ${email}: ${err.trim()}`);
    }
  }
  async isSignedIn(): Promise<boolean> { return !(await this.seen(this.page.getByRole('link', { name: 'Sign in', exact: true }).first(), 2500)); }

  // ---------------- submit a ticket ----------------
  editor(): Locator { return this.page.locator('[contenteditable="true"]:visible').first(); }

  /** Types into a rich-text editor and checks the text is really there (same BUG-FT-02 guard as the agent app). */
  async typeIn(box: Locator, text: string): Promise<void> {
    await box.scrollIntoViewIfNeeded().catch(() => {});
    await box.click({ timeout: 10000 }).catch(async () => { await box.focus(); });
    await this.page.keyboard.type(text, { delay: 5 });
    const got = (await box.innerText().catch(() => '')) || '';
    if (!got.includes(text.slice(0, 30))) throw new Error(`the text did not go into the editor (got "${got.slice(0, 60)}")`);
  }

  async chooseType(type: string): Promise<void> {
    await this.page.locator('[id^="headlessui-listbox-button"]').first().click();
    const o = this.page.getByRole('option', { name: type, exact: true });
    await o.waitFor({ state: 'visible', timeout: 10000 });
    await o.click();
  }

  async fillTicket(t: PortalTicket): Promise<void> {
    await this.go('tickets/new');
    await this.page.getByPlaceholder('A short summary of your issue').waitFor({ state: 'visible', timeout: 20000 });
    const name = this.page.getByPlaceholder('Jane Doe');
    const mail = this.page.getByPlaceholder('you@company.com');
    if (t.guest) { await name.fill(t.guest.name); await mail.fill(t.guest.email); }
    else {
      // signed in: name / email are usually filled in or hidden - only fill an empty visible box
      if (await this.seen(name, 1500) && !(await name.inputValue())) await name.fill('QA BH Customer');
    }
    await this.page.getByPlaceholder('A short summary of your issue').fill(t.subject);
    await this.chooseType(t.type);
    const joined = this.page.getByRole("checkbox", { name: /Joined before 2026/ }).first();
    if (await this.seen(joined, 2000)) { if (t.joinedBefore2026 !== false) await joined.check(); }
    await this.typeIn(this.editor(), t.description);
    if (t.attach) await this.page.locator('input[type=file]').first().setInputFiles(t.attach);
  }

  /** Waits for the person to type the picture code and press Submit ticket (or submits directly when no code is asked). Returns the portal ticket url. */
  async submit(subject: string): Promise<string> {
    const code = this.page.locator('#human-code');
    const submitted = async () => !/#\/tickets\/new/.test(this.page.url()) || (await this.page.getByText(/ticket (has been )?(submitted|created|received)|thanks|thank you/i).first().isVisible().catch(() => false));
    if (await this.seen(code, 3000)) {
      await code.scrollIntoViewIfNeeded().catch(() => {});
      const done = await waitForManualStep(this.page, `Customer portal: picture code for "${subject}"`,
        'In the test browser, type the code shown in the "Quick check" picture, then press "Submit ticket". The test carries on by itself.',
        submitted, Number(process.env.MANUAL_WAIT_MIN || 5));
      if (!done) throw new Error('the picture code was not entered in time (manual step)');
    } else {
      await this.page.getByRole('button', { name: 'Submit ticket' }).click();
    }
    await this.page.waitForURL((u) => !/#\/tickets\/new/.test(u.href), { timeout: 30000 }).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    return this.page.url();
  }

  /** The ticket number shown on the confirmation / ticket page ("#123"), or 0. */
  async shownNumber(): Promise<number> {
    const m = this.page.url().match(/tickets\/(\d+)/) || (await this.text()).match(/#\s?(\d{1,7})\b/);
    return m ? Number(m[1]) : 0;
  }

  // ---------------- my tickets / conversation ----------------
  /** Opens the customer's ticket by subject from the portal's ticket list. */
  async openMyTicket(subject: string): Promise<void> {
    if (!/#\/tickets\/\d+/.test(this.page.url()) || !(await this.text()).includes(subject)) {
      await this.go('tickets');
      const link = this.page.getByText(subject, { exact: true }).first();
      if (!(await this.seen(link, 15000))) throw new Error(`the ticket "${subject}" is not in the customer's ticket list`);
      await link.click();
      await this.page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    }
  }

  /** Waits (reloading) until the text appears on the customer's ticket page. */
  async waitForText(text: string, timeoutMs = 90000): Promise<boolean> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      // visible text only (innerText skips hidden copies, e.g. a collapsed mobile header)
      const vis = async () => ((await this.page.locator("body").innerText().catch(() => "")) || "").includes(text);
      for (let i = 0; i < 4; i++) { if (await vis()) return true; await this.page.waitForTimeout(1000); }
      await this.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await this.page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    }
    return false;
  }

  /** Customer writes a reply on the open ticket and sends it. */
  async reply(text: string): Promise<void> {
    const open = this.page.getByRole('button', { name: /^(Reply now|Reply|Write a reply)$/i }).first();
    if (await this.seen(open, 2500)) await open.click();
    const box = this.page.locator('[contenteditable="true"]:visible, textarea:visible').last();
    await box.waitFor({ state: 'visible', timeout: 15000 });
    if (await box.evaluate((e) => e.tagName === 'TEXTAREA')) await box.fill(text); else await this.typeIn(box, text);
    await this.page.getByRole('button', { name: /^(Send|Send reply|Reply|Post reply|Submit)$/i }).last().click();
    if (!(await this.seen(this.page.getByText(text).first(), 20000))) throw new Error('the customer reply did not appear on the ticket after sending');
  }

  /** Status chip shown to the customer above "#<n>" (e.g. "Being processed", "Waiting for your reply", "Resolved"). */
  async status(): Promise<string> {
    const lines = (await this.text()).split(/\n/).map((l) => l.trim()).filter(Boolean);
    const i = lines.findIndex((l) => /^#\d+$/.test(l));
    return i > 0 ? lines[i - 1] : "";
  }
  /** Whole conversation text on the open ticket. */
  async conversation(): Promise<string> { return this.text(); }
  async closeTicket(): Promise<void> {
    await this.page.getByRole("button", { name: /^(Close ticket|Mark as resolved|Yes, it.s sorted)/i }).first().click();
    const ok = this.page.getByRole("dialog").getByRole("button", { name: /^(Close|Yes|Confirm)/i }).first();
    if (await this.seen(ok, 3000)) await ok.click();
    await this.page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
  }
  /** Reopen button if the portal offers one ("" when it does not). */
  reopenButton(): Locator { return this.page.getByRole("button", { name: /reopen|still need help|not sorted/i }).first(); }
  async signOut(): Promise<void> {
    await this.page.getByRole("button", { name: "Account menu" }).click();
    await this.page.getByRole("menuitem", { name: "Sign out" }).or(this.page.getByText("Sign out", { exact: true })).first().click();
    await this.page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
  }
}
