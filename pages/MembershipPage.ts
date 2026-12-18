import { Page, Locator } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { MEMBERSHIP_SELECTORS } from '../config/selectors';
import { isTestAccount, gatewayAccountName } from '../utils/account-profile';
import { loadProductSetup } from '../utils/product-setup';
import { Logger } from '../utils/logger';
import { waitForManualStep } from '../utils/manual-assist';
import { PopupHandler } from '../utils/popup-handler';
import { seen } from '../utils/wait';
import { copiedValue } from './MemberAreaPage';
import { AppsPage } from './AppsPage';
import { softFail } from '../utils/soft';
import { atLeastMinCharge } from '../utils/min-charge';

export type PricingInterval = 'weekly' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';

/** The dropdown may call it "6 Months", "Six Months", "Half-yearly" or "Semi-annually". */
const SIX_MONTHS_OPTION = /^\s*((6|six)[\s-]*months?|half[\s-]*year(ly)?|semi[\s-]*annual(ly)?)\b/i;

export interface CourseConfig {
  courseName: string;
  courseSummary: string;
  instructorName: string;
  instructorBio: string;
  city: string;
  supportEmail: string;
  pricingType: 'free' | 'one_time' | 'subscription';
  currency?: 'USD' | 'INR';
  price?: string;
  interval?: PricingInterval;
  duration?: 'until_cancelled' | 'fixed';
  paymentsCount?: string;
  gatewayName?: string;
  moduleName: string;
  lessonName: string;
  youtubeUrl?: string;
  /** How many lessons to add to the module (default 1). Lessons are named "<lessonName> 1..N". */
  lessonCount?: number;
  /** Optional different video per lesson; otherwise youtubeUrl is used for every lesson. */
  youtubeUrls?: string[];
  /** quick tests: only what the course needs (name, summary, instructor if the form has one, price) - no rich
   *  description, image or rating */
  minimal?: boolean;
}

export interface LessonSpec {
  name: string;
  youtubeUrl?: string;
}

export interface CommunityConfig {
  name: string;
  description: string;
  visibility: 'public' | 'private';
  /** 'standalone' = its own product; 'course' = linked to a course (access comes from that course) */
  kind: 'standalone' | 'course';
  courseName?: string;
  /** an instructor that already exists in this project (the community owner) */
  ownerName?: string;
  /** standalone only */
  access?: 'free' | 'paid';
  pricingType?: 'one_time' | 'subscription';
  currency?: 'USD' | 'INR';
  price?: string;
  interval?: PricingInterval;
  supportEmail?: string;
  gatewayName?: string;
  /** quick tests: no community image */
  minimal?: boolean;
}

const esc =(t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Builds the lesson list for a course config (1 lesson unless lessonCount is set). */
export function buildLessons(config: CourseConfig): LessonSpec[] {
  // Settings -> Product setup -> Course lessons wins: its lesson count (or one lesson per URL) and its video URLs, in turn
  const ls = loadProductSetup().lessons;
  const count = Math.max(1, ls.count > 0 ? ls.count : ls.urls.length || (config.lessonCount ?? 1));
  const urls = ls.urls.length ? ls.urls : config.youtubeUrls;
  return Array.from({ length: count }, (_, i) => ({
    name: count === 1 ? config.lessonName : `${config.lessonName} ${i + 1}`,
    youtubeUrl: urls && urls.length ? (ls.urls.length ? urls[i % urls.length] : urls[i] ?? config.youtubeUrl) : config.youtubeUrl,
  }));
}

export class MembershipPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async launchMembershipApp(): Promise<Page> {
    Logger.info('MEMBERSHIP', 'Launching Membership Application');

    // FIX (confirmed via two live recordings, both showing this exact
    // click): a FreshChat widget notification ("Close Notifications" inside
    // the fc_widget iframe) appears right after login and again after
    // clicking "Apps" -- it was never dismissed anywhere in this file, which
    // can silently block the clicks that follow if it's sitting on top of
    // them. This method never even clicked "Apps" at all before -- both
    // recordings do, before "Projects" -- so add that too.
    await PopupHandler.dismissKnownPopups(this.page);
    await this.page.getByRole('link', { name: MEMBERSHIP_SELECTORS.appsLink }).click();
    await PopupHandler.dismissKnownPopups(this.page);
    await this.page.waitForTimeout(1000);

    await this.page.getByRole('link', { name: MEMBERSHIP_SELECTORS.projectsLink }).click();
    await this.page.waitForTimeout(2000);

    await this.page.getByRole('button', { name: MEMBERSHIP_SELECTORS.createProjectBtn }).click();
    await this.page.waitForTimeout(1500);

    const courseOption = this.page.getByRole('button', { name: MEMBERSHIP_SELECTORS.launchCourseOptionBtn });
    if (!(await courseOption.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false))) {
      // white-label apps have no "Launch a Course Membership" project type: open the Membership app from Apps instead
      Logger.warn('MEMBERSHIP', `No "${MEMBERSHIP_SELECTORS.launchCourseOptionBtn}" option - opening the Membership app from Apps`);
      await this.page.keyboard.press('Escape').catch(() => {});
      return this.launchFromApps();
    }
    await courseOption.click();
    await this.page.waitForTimeout(1500);

    const popupPromise = this.page.waitForEvent('popup', { timeout: 30000 });
    await this.page.getByRole('button', { name: MEMBERSHIP_SELECTORS.launchBtn, exact: true }).click();
    const membershipTab = await popupPromise;
    await membershipTab.waitForLoadState('domcontentloaded', { timeout: 60000 }).catch(() => {});
    await membershipTab.waitForTimeout(4000);

    return membershipTab;
  }

  /** Apps -> "Flexi Membership" / "Membership" card -> Launch; waits for the app's "New Membership" button. */
  private async launchFromApps(): Promise<Page> {
    const tab = await new AppsPage(this.page).launchApp('Flexi Membership');
    const ready = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.newMembershipBtn, exact: true });
    if (!(await ready.waitFor({ state: 'visible', timeout: 60000 }).then(() => true).catch(() => false))) {
      Logger.warn('MEMBERSHIP', `The Membership app opened (${tab.url()}) but "${MEMBERSHIP_SELECTORS.newMembershipBtn}" is not shown yet`);
    }
    await tab.waitForTimeout(2000);
    return tab;
  }

  async createMembershipProject(membershipTab: Page, name: string, description: string) {
    Logger.info('MEMBERSHIP', `Creating Membership Project: ${name}`);
    const newMembershipBtn = membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.newMembershipBtn, exact: true });
    await newMembershipBtn.waitFor({ state: 'visible', timeout: 20000 });
    await newMembershipBtn.click();
    await membershipTab.waitForTimeout(1500);

    await membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.membershipNameInput }).fill(name);
    await membershipTab.waitForTimeout(500);
    await membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.membershipDescInput }).fill(description);
    await membershipTab.waitForTimeout(500);

    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createBtn, exact: true }).click();
    this.projectName = name;
    await this.waitForProjectPage(membershipTab);
  }

  /** The membership project's page (https://.../projects/<id>) and name - where "New Course" and the menus are. */
  private homeUrl = '';
  private projectName = '';

  /** "Creating Membership" takes 10s+ before the project opens: wait for its own URL (/projects/<id>) and remember it. */
  private async waitForProjectPage(tab: Page) {
    const PROJECT = /\/projects\/[A-Za-z0-9]+/;
    if (await tab.waitForURL(PROJECT, { timeout: 60000 }).then(() => true).catch(() => false)) {
      this.homeUrl = (tab.url().match(/^.*?\/projects\/[A-Za-z0-9]+/) || [''])[0];
      Logger.info('MEMBERSHIP', `Project page: ${this.homeUrl}`);
    } else {
      Logger.warn('MEMBERSHIP', `The project page did not open within 60s (still on ${tab.url()})`);
    }
    await tab.waitForTimeout(2000);
  }

  /** Back to the project page (where the Settings button and the Courses / Communities / Members menus are). */
  async goToProjectPage(tab: Page) {
    // the course editor can have its own "Settings" - so load the project page itself when it is known
    if (this.homeUrl && tab.url().split(/[?#]/)[0].replace(/\/$/, '') !== this.homeUrl) await tab.goto(this.homeUrl, { timeout: 45000 }).catch(softFail('MembershipPage.ts:180 goto this.homeUrl, { timeout: 45000 }'));
    await this.reach(tab, tab.getByRole('button', { name: /^\s*Settings\s*$/ }).first(), 'project Settings button');
  }

  /** Opens an EXISTING membership project by its name (used when a run is resumed). */
  async openMembershipProject(tab: Page, name: string) {
    Logger.info('MEMBERSHIP', `Opening membership project: ${name}`);
    this.projectName = name;
    const search = tab.getByRole('textbox', { name: /Search by name or code/i }).first();
    if (await seen(search, 15000)) { await search.fill(name); await search.press('Enter').catch(() => {}); await tab.waitForTimeout(2000); }
    const card = tab.getByText(name, { exact: true }).first();
    if (!(await seen(card, 15000))) {
      if (!(await waitForManualStep(tab, `Open project "${name}"`, `In the membership tab, open the project "${name}".`, async () => /\/projects\/[A-Za-z0-9]+/.test(tab.url())))) throw new Error(`Membership project "${name}" not found.`);
    } else {
      await card.click({ timeout: 8000 });
    }
    await this.waitForProjectPage(tab);
  }

  /**
   * After a lesson is saved the page is still inside the course / lesson editor, where "New Course" and the
   * menus are not shown - the next step used to wait there forever. This gets `target` on screen:
   * already there -> "Back to courses" -> the "Courses" menu -> the project's page -> its card on the
   * project list -> you are asked to open it.
   */
  private async reach(tab: Page, target: Locator, what: string) {
    if (await seen(target, 8000)) return;
    Logger.info('MEMBERSHIP', `"${what}" not on screen - going back to the project page`);
    const tryClick = async (l: Locator) => {
      if (!(await seen(l, 2500))) return false;
      await l.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:210 click { timeout: 8000 }'));
      return seen(target, 10000);
    };
    if (await tryClick(tab.getByRole('link', { name: /Back to courses/i }).first())) return;
    if (await tryClick(tab.getByRole('link', { name: /^\s*Courses\s*$/i }).or(tab.getByRole('button', { name: /^\s*Courses\s*$/i })).first())) return;
    if (this.homeUrl) {
      await tab.goto(this.homeUrl, { timeout: 45000 }).catch(softFail('MembershipPage.ts:216 goto this.homeUrl, { timeout: 45000 }'));
      if (await seen(target, 20000)) return;
    }
    if (this.projectName && (await tryClick(tab.getByText(this.projectName, { exact: true }).first()))) return;
    const ok = await waitForManualStep(tab, `Open "${what}"`, `In the membership tab, open the project${this.projectName ? ` "${this.projectName}"` : ''} so "${what}" is showing. The run carries on by itself.`, () => target.isVisible());
    if (!ok) throw new Error(`"${what}" never appeared - could not get back to the project page.`);
  }

  async applyRandomTemplate(membershipTab: Page): Promise<string> {
    const templates = MEMBERSHIP_SELECTORS.templates;
    const chosenTemplate = templates[Math.floor(Math.random() * templates.length)];
    Logger.info('MEMBERSHIP', `Applying Random Layout Template: "${chosenTemplate}"`);

    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.settingsBtn }).click();
    await membershipTab.waitForTimeout(1500);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.generalIdentityBtn }).click();
    await membershipTab.waitForTimeout(1500);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.templatesOptionBtn }).click();
    await membershipTab.waitForTimeout(2000);

    await membershipTab.getByRole('button', { name: chosenTemplate }).click();
    await membershipTab.waitForTimeout(1000);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.applyTemplateBtn }).click();
    await membershipTab.waitForTimeout(2000);

    const closeBtn = membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.closeModalBtn });
    if (await seen(closeBtn, 4000)) {
      await closeBtn.click();
      await membershipTab.waitForTimeout(1000);
    }

    return chosenTemplate;
  }

  /** Kept for older callers (billing-frequency flows): a FREE standalone community. */
  async createGroup(membershipTab: Page, groupName: string, groupDesc: string, isPrivate: boolean = true) {
    await this.createCommunity(membershipTab, { name: groupName, description: groupDesc, visibility: isPrivate ? 'private' : 'public', kind: 'standalone', access: 'free' });
  }

  /**
   * Communities -> New Community -> Public / Private -> name + description -> owner -> Standalone or Course-Linked
   * (-> the course) -> image -> (standalone) Free or Paid (one-time / subscription, price, interval, gateway)
   * -> Create Community. A course-linked community has no price of its own: its access comes from the course.
   */
  async createCommunity(tab: Page, c: CommunityConfig) {
    const S = MEMBERSHIP_SELECTORS;
    const what = `${c.visibility} ${c.kind === 'course' ? `course-linked (${c.courseName})` : 'standalone'}${c.kind === 'standalone' ? ` ${c.access === 'paid' ? `paid ${c.pricingType === 'subscription' ? `subscription ${c.interval ?? 'monthly'}` : 'one-time'}` : 'free'}` : ''}`;
    Logger.info('MEMBERSHIP', `Creating community "${c.name}" (${what})`);

    // a Settings menu left open by an earlier step covers the page (Escape does not close it): toggle it shut
    const openMenu = tab.getByRole('button', { name: /^\s*Settings\s*$/, expanded: true }).first();
    if (await seen(openMenu, 1000)) { await openMenu.click({ timeout: 5000 }).catch(softFail('createCommunity: close the open Settings menu')); await tab.waitForTimeout(600); }
    const link = tab.getByRole('link', { name: S.communitiesLink, exact: true }).first();
    await this.reach(tab, link, 'Communities menu');
    await link.click({ timeout: 8000 });
    const newBtn = tab.getByRole('button', { name: S.newCommunityBtn }).first();
    if (!(await seen(newBtn, 15000))) {
      if (!(await waitForManualStep(tab, 'Open "New Community"', 'In the membership tab, open Communities so the "New Community" button is showing.', () => newBtn.isVisible()))) {
        throw new Error('"New Community" button never appeared on the Communities page.');
      }
    }
    await newBtn.click({ timeout: 8000 });

    // visibility, name, description
    await tab.getByRole('button', { name: c.visibility === 'public' ? S.publicCommunityBtn : S.privateCommunityBtn }).first().click({ timeout: 15000 });
    const nameBox = tab.getByRole('textbox', { name: S.communityNameInput });
    await nameBox.fill(c.name, { timeout: 15000 });
    const desc = tab.getByRole('textbox', { name: S.communityDescInput });
    if (await seen(desc, 5000)) await desc.fill(c.description, { timeout: 10000 });
    else Logger.info('MEMBERSHIP', 'No description box on this community form - skipped');

    // owner (an instructor that already exists): field -> "Open list" -> the person -> close the list
    await tab.locator('div').filter({ hasText: S.communityOwnerField }).last().click({ timeout: 5000 }).catch(softFail('MembershipPage.ts:285 click { timeout: 5000 }'));
    const openList = tab.getByRole('button', { name: S.openListBtn }).first();
    if (await seen(openList, 3000)) await openList.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:287 click { timeout: 8000 }'));
    const owners = tab.getByRole('button', { name: c.ownerName ? new RegExp(`${esc(c.ownerName)}\\s*$`, 'i') : /^\s*\S\s+\S.*$/ });
    const owner = await this.waitForAny(owners, 8000);
    if (owner) { const t = ((await owner.innerText().catch(() => '')) || '').trim(); await owner.click({ timeout: 8000 }); Logger.info('MEMBERSHIP', `Community owner: ${t.replace(/\s+/g, ' ')}`); }
    else Logger.warn('MEMBERSHIP', `Community owner${c.ownerName ? ` "${c.ownerName}"` : ''} not in the list - left as it is`);
    await this.closeOpenList(tab, 'owner list');

    // standalone / course-linked
    if (c.kind === 'course') {
      await this.pickOption(tab, S.courseLinkedCommunityOpt, [S.standaloneCommunityOpt], 'Community type: Course-Linked');
      await this.pickCourseProduct(tab, c.courseName || '');
    } else {
      await this.pickOption(tab, S.standaloneCommunityOpt, [S.courseLinkedCommunityOpt], 'Community type: Standalone');
    }

    if (!c.minimal) await this.chooseGalleryImage(tab, 'community image');

    // price (standalone only)
    if (c.kind === 'standalone' && c.access === 'paid') {
      await this.pickOption(tab, S.communityPaidOpt, [S.communityFreeOpt], 'Access: Paid');
      const email = tab.getByRole('textbox', { name: S.supportEmailInput });
      if (await seen(email, 8000)) await email.fill(c.supportEmail || 'support@flexifunnels.com');
      const PRICING_TYPES = [S.oneTimePaymentBtn, S.subscriptionBtn];
      if (c.pricingType === 'subscription') await this.pickOption(tab, S.subscriptionBtn, PRICING_TYPES, 'Pricing type: Subscription');
      else await this.pickOption(tab, S.oneTimePaymentBtn, PRICING_TYPES, 'Pricing type: One-Time');
      if (c.currency === 'INR') await this.pickOption(tab, S.currencyInrBtn, [S.currencyUsdBtn, S.currencyInrBtn], 'Currency: INR');
      await this.fillAmount(tab, c.price || '19');
      if (c.pricingType === 'subscription') {
        const interval = { weekly: S.intervalWeeklyBtn, monthly: S.intervalMonthlyBtn, quarterly: S.intervalQuarterlyBtn, half_yearly: SIX_MONTHS_OPTION, yearly: S.intervalYearlyBtn }[c.interval ?? 'monthly'];
        await this.pickOption(tab, interval, [S.intervalWeeklyBtn, S.intervalMonthlyBtn, S.intervalQuarterlyBtn, SIX_MONTHS_OPTION, S.intervalYearlyBtn], `Interval: ${c.interval ?? 'monthly'}`);
      }
      if (await seen(tab.getByRole('button', { name: S.selectGatewaysBtn }), 5000)) await this.selectGateway(tab, c.gatewayName || 'stripe');
    } else if (c.kind === 'standalone') {
      if (await seen(this.optionLocator(tab, S.communityFreeOpt), 2000)) Logger.info('MEMBERSHIP', 'Access: Free');
    }

    // create, and check the form closed
    const submit = (await this.visibleOf(tab.getByRole('button', { name: S.createCommunitySubmitBtn }))).pop();
    if (!submit) throw new Error('"Create Community" button not found.');
    await this.closeOpenList(tab, 'dropdown list'); // a list left open blocks "Create Community"
    await submit.click({ timeout: 8000 });
    let closed = await nameBox.waitFor({ state: 'hidden', timeout: 30000 }).then(() => true).catch(() => false);
    // the app can take over 30 s to save (its button says "Saving…"): keep waiting while it does (up to 2 more minutes)
    for (let i = 0; !closed && i < 8 && (await tab.getByRole('button', { name: /Saving/i }).first().isVisible().catch(() => false)); i++) {
      if (i === 0) Logger.info('MEMBERSHIP', 'Community is still saving ("Saving…") - waiting');
      closed = await nameBox.waitFor({ state: 'hidden', timeout: 15000 }).then(() => true).catch(() => false);
    }
    if (!closed) {
      await this.dumpDiagnostics(tab, 'community-create');
      if (!(await waitForManualStep(tab, `Finish creating community "${c.name}"`, 'The community form is still open - fix what it asks for and press "Create Community".', async () => !(await nameBox.isVisible().catch(() => false))))) {
        throw new Error(`Community "${c.name}" was not created (the form stayed open).`);
      }
    }
    Logger.info('MEMBERSHIP', `Community created: ${c.name}`);
    await this.waitForSetupOverlay(tab, 'Creating Community'); // newer apps: a busy cover while it is set up
    await tab.waitForTimeout(2000);
  }

  /** "Choose image" -> the first image in the gallery -> "Insert image". Optional: logs and carries on if the gallery is empty. */
  async chooseGalleryImage(tab: Page, what: string, opener: string | RegExp = MEMBERSHIP_SELECTORS.chooseImageBtn) {
    const btn = (await this.visibleOf(tab.getByRole('button', { name: opener }))).pop();
    if (!btn) { Logger.info('MEMBERSHIP', `No "Choose image" for the ${what} - skipped`); return false; }
    await btn.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:343 click { timeout: 8000 }'));
    const img = await this.waitForAny(tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.galleryImageBtn }), 15000);
    if (!img) { Logger.warn('MEMBERSHIP', `Image gallery is empty - no ${what}`); await tab.keyboard.press('Escape').catch(() => {}); return false; }
    // the FIRST image in the gallery (waitForAny returns the last visible one)
    const first = (await this.visibleOf(tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.galleryImageBtn })))[0] ?? img;
    await first.click({ timeout: 8000 });
    const insert = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.insertImageBtn, exact: true });
    await insert.click({ timeout: 10000 });
    // the gallery must be closed again, or it covers the rest of the form ("Create Course" / "Create Community")
    if (!(await insert.waitFor({ state: 'hidden', timeout: 10000 }).then(() => true).catch(() => false))) {
      await tab.keyboard.press('Escape').catch(() => {});
      await insert.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    }
    Logger.info('MEMBERSHIP', `${what[0].toUpperCase()}${what.slice(1)} chosen from the gallery`);
    await tab.waitForTimeout(1000);
    return true;
  }

  /**
   * Members -> Invite Members -> name, email, password (twice) -> tick the products this member gets
   * (by name; empty list = every product shown) -> Add Member, then checks the email shows in the list.
   */
  async inviteMember(tab: Page, m: { name: string; email: string; password: string; products: string[] }) {
    const S = MEMBERSHIP_SELECTORS;
    Logger.info('MEMBERSHIP', `Adding member ${m.email} by hand (${m.products.length ? m.products.join(', ') : 'all products'})`);
    const link = tab.getByRole('link', { name: S.membersTabLink, exact: true }).first();
    await this.reach(tab, link, 'Members menu');
    await link.click({ timeout: 8000 });
    await tab.getByRole('button', { name: S.inviteMembersBtn }).first().click({ timeout: 20000 });
    await tab.getByRole('textbox', { name: S.memberFullNameInput }).fill(m.name, { timeout: 15000 });
    await tab.getByRole('textbox', { name: S.memberEmailInput }).fill(m.email);
    await tab.getByRole('textbox', { name: S.memberPasswordInput, exact: true }).fill(m.password);
    await tab.getByRole('textbox', { name: S.memberConfirmPasswordInput }).fill(m.password);

    // CHOOSE PRODUCTS: two panels (Course products / Community products) of custom tick boxes - check() on the hidden
    // input does not register, so: every product -> each panel's "Select all"; named products -> click the product's row.
    const warning = tab.getByText(/Select at least one product/i).first();
    const picked: string[] = [];
    if (!m.products.length) {
      const selectAll = tab.getByRole('button', { name: /^\s*Select all\s*$/i });
      await selectAll.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
      const n = await selectAll.count();
      for (let i = 0; i < n; i++) {
        const b = selectAll.nth(i);
        if (!(await b.isVisible().catch(() => false))) continue;
        await b.scrollIntoViewIfNeeded().catch(() => {});
        await b.click({ timeout: 8000 });
        await tab.waitForTimeout(500);
      }
      picked.push(`all products (${n} panel(s), "Select all")`);
    } else {
      for (const p of m.products) {
        const row = tab.getByText(p, { exact: true }).first();
        if (!(await seen(row, 8000))) { Logger.warn('MEMBERSHIP', `Product "${p}" is not offered for the member`); continue; }
        await row.scrollIntoViewIfNeeded().catch(() => {});
        await row.click({ timeout: 8000 });
        await tab.waitForTimeout(400);
        picked.push(p);
      }
    }
    // the red "Select at least one product" note goes away once something is ticked
    if (!(await warning.waitFor({ state: 'hidden', timeout: 5000 }).then(() => true).catch(() => false))) {
      await this.dumpDiagnostics(tab, 'invite-member-products');
      if (!(await waitForManualStep(tab, 'Tick the member\'s products', 'In "Add New Member", tick the products this member should get (or press "Select all"). The run carries on by itself.', async () => !(await warning.isVisible().catch(() => false))))) {
        throw new Error('No product could be ticked for the new member.');
      }
    }
    Logger.info('MEMBERSHIP', `Access given: ${picked.join(', ') || 'chosen by you'}`);

    await tab.getByRole('button', { name: S.addMemberSubmitBtn }).first().click({ timeout: 10000 });
    const listed = await seen(tab.getByText(m.email).first(), 20000);
    if (!listed) {
      await this.dumpDiagnostics(tab, 'invite-member');
      throw new Error(`Member ${m.email} did not show in the Members list after "Add Member".`);
    }
    Logger.info('MEMBERSHIP', `Member added: ${m.email}`);
  }

  async createCourse(membershipTab: Page, config: CourseConfig) {
    Logger.info('MEMBERSHIP', `Creating Course: "${config.courseName}" with Pricing: [${config.pricingType.toUpperCase()}]`);
    const newCourse = membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.newCourseBtn }).first();
    await this.reach(membershipTab, newCourse, 'New Course');
    await newCourse.click({ timeout: 8000 });
    await membershipTab.waitForTimeout(2000);
    // newer apps first ask HOW to create it ("Create Manually" / "Fastest Create Using AI"): this method builds it by hand
    const manually = membershipTab.getByRole('button', { name: /^\s*Create Manually\b/i }).first();
    if (await seen(manually, 4000)) { await manually.click({ timeout: 8000 }); Logger.info('MEMBERSHIP', 'Create Manually chosen'); await membershipTab.waitForTimeout(1500); }

    const nameBox = membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.courseNameInput });
    await nameBox.waitFor({ state: 'visible', timeout: 20000 });
    await nameBox.fill(config.courseName);
    const summary = membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.courseSummaryInput });
    if (await seen(summary, 5000)) await summary.fill(config.courseSummary);

    // NEW course form: a 4-step wizard (Basics / Access & pricing / About the course / Availability). Only what the course
    // needs is done: Basics (above) + Access & pricing, then "Create Course". About + Availability keep their defaults.
    const wizardStep = membershipTab.getByRole('button', { name: /^\s*Access & pricing\b/i }).first();
    if (await seen(wizardStep, 4000)) {
      // Basics extras (recording: "Choose image" -> a gallery image -> "Insert image", "★" -> "3.0 ★") - not on quick tests
      if (!config.minimal) { await this.chooseGalleryImage(membershipTab, 'course image'); await this.setCourseRating(membershipTab); }
      await this.courseWizardAccessAndPricing(membershipTab, config);
      // About the course: description (rich editor in a frame) + instructor - not on quick tests
      if (!config.minimal) await this.courseWizardAbout(membershipTab, config);
      const create = membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createCourseSubmitBtn, exact: true }).last();
      if (!(await create.isEnabled({ timeout: 2000 }).catch(() => false))) {
        const still = ((await membershipTab.getByText(/Still needed/i).first().innerText().catch(() => '')) || '').trim();
        Logger.warn('MEMBERSHIP', `"Create Course" is not enabled yet${still ? ` - ${still}` : ''}`);
        await this.dumpDiagnostics(membershipTab, 'course-wizard');
        if (!(await waitForManualStep(membershipTab, `Finish the course form for "${config.courseName}"`, `${still || 'The course form still needs something'}. Complete it (Access & pricing: paid, support email, price, gateway) until "Create Course" can be pressed - do not press it. The run carries on by itself.`,
          async () => create.isEnabled().catch(() => false)))) throw new Error(`The course form for "${config.courseName}" could not be completed (${still || 'Create Course stayed disabled'}).`);
      }
      await create.click({ timeout: 15000 });
      Logger.info('MEMBERSHIP', 'Create Course pressed (wizard)');
      await this.waitForCourseReady(membershipTab, config.courseName);
      return;
    }
    // the long description (rich editor) is optional: skipped on quick tests, and never waited on for long
    if (!config.minimal) await this.fillRichDescription(membershipTab, config.courseSummary);
    await membershipTab.waitForTimeout(800);

    // Instructor Setup - works for the 1st course (empty manager -> "Add your first instructor")
    // and for later courses (manager lists existing instructors -> "+ New/Add instructor").
    // A form without an instructor section (some apps) just goes on.
    if (await seen(membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createInstructorBtn }).first(), config.minimal ? 6000 : 15000)) {
      await this.createInstructor(membershipTab, config);
    } else Logger.info('MEMBERSHIP', 'No instructor section on this course form - skipped');

    // Pricing Architecture
    // Every option below lives in a dropdown. pickOption() clicks it if it is already
    // showing, otherwise it opens the dropdown ("the bar") first and then picks it.
    const PRICING_TYPES = [MEMBERSHIP_SELECTORS.oneTimePaymentBtn, MEMBERSHIP_SELECTORS.subscriptionBtn];
    const CURRENCIES = [MEMBERSHIP_SELECTORS.currencyUsdBtn, MEMBERSHIP_SELECTORS.currencyInrBtn];
    const INTERVALS: (string | RegExp)[] = [
      MEMBERSHIP_SELECTORS.intervalWeeklyBtn,
      MEMBERSHIP_SELECTORS.intervalMonthlyBtn,
      MEMBERSHIP_SELECTORS.intervalQuarterlyBtn,
      SIX_MONTHS_OPTION,
      MEMBERSHIP_SELECTORS.intervalYearlyBtn,
    ];
    const DURATIONS = [MEMBERSHIP_SELECTORS.untilCancelledBtn, MEMBERSHIP_SELECTORS.fixedPaymentsBtn];

    // some apps create the course from name + summary only and set the price on the course's product later
    const accessField = this.optionLocator(membershipTab, MEMBERSHIP_SELECTORS.paidAccessBtn).or(this.optionLocator(membershipTab, MEMBERSHIP_SELECTORS.freeAccessBtn))
      .or(membershipTab.getByRole('button', { name: /^\s*(free|paid)(\s+access)?\s*$/i }));
    const hasPricing = await seen(accessField.first(), 8000);
    if (!hasPricing) {
      Logger.warn('MEMBERSHIP', 'No access / price fields on this course form - the course is created without a price here');
    } else if (config.pricingType === 'free') {
      await this.pickOption(membershipTab, MEMBERSHIP_SELECTORS.freeAccessBtn, [MEMBERSHIP_SELECTORS.paidAccessBtn], 'Access: Free');
    } else {
      await this.pickOption(membershipTab, MEMBERSHIP_SELECTORS.paidAccessBtn, [MEMBERSHIP_SELECTORS.freeAccessBtn], 'Access: Paid');
      await membershipTab.waitForTimeout(1000);

      const supportEmail = membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.supportEmailInput });
      await supportEmail.waitFor({ state: 'visible', timeout: 15000 });
      await supportEmail.fill(config.supportEmail);
      await membershipTab.waitForTimeout(500);

      if (config.pricingType === 'subscription') {
        await this.pickOption(membershipTab, MEMBERSHIP_SELECTORS.subscriptionBtn, PRICING_TYPES, 'Pricing type: Subscription');

        // Currency
        const currency = config.currency === 'INR' ? MEMBERSHIP_SELECTORS.currencyInrBtn : MEMBERSHIP_SELECTORS.currencyUsdBtn;
        await this.pickOption(membershipTab, currency, CURRENCIES, `Currency: ${config.currency ?? 'USD'}`);

        // Price
        await this.fillAmount(membershipTab, config.price || '25');

        // Intervals (Monthly, Weekly, Quarterly, Yearly)
        const intervalMap: Record<PricingInterval, string | RegExp> = {
          weekly: MEMBERSHIP_SELECTORS.intervalWeeklyBtn,
          monthly: MEMBERSHIP_SELECTORS.intervalMonthlyBtn,
          quarterly: MEMBERSHIP_SELECTORS.intervalQuarterlyBtn,
          half_yearly: SIX_MONTHS_OPTION,
          yearly: MEMBERSHIP_SELECTORS.intervalYearlyBtn,
        };
        const interval = intervalMap[config.interval ?? 'monthly'];
        await this.pickOption(membershipTab, interval, INTERVALS, `Interval: ${config.interval ?? 'monthly'}`);

        // Duration
        if (config.duration === 'fixed' && config.paymentsCount) {
          await this.pickOption(membershipTab, MEMBERSHIP_SELECTORS.fixedPaymentsBtn, DURATIONS, 'Duration: Fixed');
          await membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.numberOfPaymentsInput }).fill(config.paymentsCount);
        } else {
          await this.pickOption(membershipTab, MEMBERSHIP_SELECTORS.untilCancelledBtn, DURATIONS, 'Duration: Until Cancelled');
        }
        await membershipTab.waitForTimeout(500);

        // Gateway
        if (config.gatewayName) {
          await this.selectGateway(membershipTab, config.gatewayName);
        }
      } else {
        // One-time payment setup
        await this.pickOption(membershipTab, MEMBERSHIP_SELECTORS.oneTimePaymentBtn, PRICING_TYPES, 'Pricing type: One-Time');
        // USD is the default for one-time, so only INR needs picking (USD path unchanged)
        if (config.currency === 'INR') {
          await this.pickOption(membershipTab, MEMBERSHIP_SELECTORS.currencyInrBtn, CURRENCIES, 'Currency: INR');
        }
        await this.fillAmount(membershipTab, config.price || '99', false);
      }
    }

    // Course image (recording: "Choose image" -> a gallery image -> "Insert image") and rating ("★" -> e.g. "3.5 ★") - not on quick tests
    if (!config.minimal) {
      await this.chooseGalleryImage(membershipTab, 'course image');
      await this.setCourseRating(membershipTab);
    }

    // Submit Course Creation, then wait for the platform to finish the course's product + pricing in the background
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createCourseSubmitBtn }).click({ timeout: 15000 });
    await this.waitForCourseReady(membershipTab, config.courseName);
  }

  /**
   * Course wizard -> "Access & pricing" (recorded on the white-label app):
   *   Course Type ("Free — open to all members" / "Paid — requires purchase") -> Support Email / URL (required)
   *   paid: Course pricing 1/3 = pricing model (One-Time Payment / Subscription) + Currency + Payment Gateways
   *         (search the account name from Settings, pick exactly that one) -> Continue
   *         2/3 = Price (+ interval for a subscription) -> Review   3/3 = Summary ("Ready to save", saved with the course)
   */
  private async courseWizardAccessAndPricing(tab: Page, config: CourseConfig) {
    await tab.getByRole('button', { name: /^\s*Access & pricing\b/i }).first().click({ timeout: 8000 });
    await tab.waitForTimeout(1200);
    await this.fillAccessAndPricing(tab, config);
  }

  /** The "Access & pricing" panel itself (manual course wizard and the AI course wizard use the same one). */
  private async fillAccessAndPricing(tab: Page, config: Pick<CourseConfig, 'pricingType' | 'price' | 'currency' | 'interval' | 'supportEmail' | 'gatewayName'>) {
    // Course Type: the dropdown shows its current value (its exact label - the step button on the left contains the same words)
    const FREE = 'Free — open to all members', PAID = 'Paid — requires purchase';
    const want = config.pricingType === 'free' ? FREE : PAID;
    const current = tab.getByRole('button', { name: FREE, exact: true }).or(tab.getByRole('button', { name: PAID, exact: true })).first();
    if (await seen(current, 8000)) {
      const now = ((await current.innerText().catch(() => '')) || '').trim();
      if (now !== want) {
        await current.click({ timeout: 8000 });
        const opt = tab.getByRole('button', { name: want, exact: true }).or(tab.getByRole('option', { name: want })).last();
        await opt.waitFor({ state: 'visible', timeout: 8000 });
        await opt.click({ timeout: 8000 });
        await tab.waitForTimeout(1200);
      }
      Logger.info('MEMBERSHIP', `Course type: ${want}`);
    } else Logger.warn('MEMBERSHIP', 'No "Course Type" choice in Access & pricing');

    // Support Email / URL (required - "completes the product")
    const support = tab.getByRole('textbox', { name: /support@yourbrand\.com|Support Email/i }).first();
    if (await seen(support, 5000)) { await support.fill(config.supportEmail || 'support@flexifunnels.com'); Logger.info('MEMBERSHIP', 'Support email filled'); }

    if (config.pricingType === 'free') return;

    // 1/3 pricing model
    const model = config.pricingType === 'subscription' ? /^\s*(Best Revenue\s+)?Subscription\b/i : /One-Time Payment/i;
    const modelBtn = tab.getByRole('button', { name: model }).first();
    if (await seen(modelBtn, 10000)) { await modelBtn.click({ timeout: 8000 }); Logger.info('MEMBERSHIP', `Pricing model: ${config.pricingType === 'subscription' ? 'Subscription' : 'One-Time'}`); }
    await tab.waitForTimeout(800);

    // currency: the field is a button showing the current one, e.g. "Indian Rupee (INR)"; the list opens as buttons
    const code = config.currency === 'INR' ? 'INR' : 'USD';
    const curField = tab.getByRole('button', { name: /^\s*[A-Za-z .'-]+ \([A-Z]{3}\)\s*$/ }).first();
    if (await seen(curField, 5000)) {
      const shown = ((await curField.innerText().catch(() => '')) || '').trim();
      if (!shown.includes(`(${code})`)) {
        let picked = false;
        for (let a = 0; a < 3 && !picked; a++) {
          await curField.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:608 click { timeout: 8000 }'));
          const opt = tab.getByRole('button', { name: new RegExp(`\\(${code}\\)\\s*$`) }).or(tab.getByRole('option', { name: new RegExp(`\\(${code}\\)`) })).last();
          // the list re-renders while it opens (the option is "not stable" / detached): wait for it to settle, retry, then force
          if (await seen(opt, 4000)) {
            await tab.waitForTimeout(700);
            picked = await opt.click({ timeout: 4000 }).then(() => true)
              .catch(() => opt.click({ timeout: 4000, force: true }).then(() => true).catch(() => false));
          }
          else await tab.waitForTimeout(800);
        }
        const after = ((await curField.innerText().catch(() => '')) || '').trim();
        if (after.includes(`(${code})`)) Logger.info('MEMBERSHIP', `Currency: ${after}`);
        else Logger.warn('MEMBERSHIP', `Currency stayed "${after || shown}" (wanted ${code})`);
      } else Logger.info('MEMBERSHIP', `Currency: ${shown}`);
    }

    // payment gateway: the account name saved in Settings (never "the first one")
    const kind = ((config.gatewayName || 'stripe').toLowerCase().match(/stripe|razorpay|cashfree|paddle/) || ['stripe'])[0] as 'stripe' | 'razorpay' | 'cashfree' | 'paddle';
    const account = (gatewayAccountName(kind) || '').trim();
    const gwField = tab.getByRole('button', { name: /Select payment gateways|\d+\s+selected/i }).first();
    if (await seen(gwField, 5000)) {
      const already = account && new RegExp(esc(account), 'i').test((await gwField.innerText().catch(() => '')) || '');
      if (!already) {
        await gwField.click({ timeout: 8000 });
        const search = tab.getByRole('textbox', { name: /Search gateways/i }).last();
        if (account && (await seen(search, 4000))) { await search.fill(account); await tab.waitForTimeout(800); }
        const acct = account ? tab.getByRole('button', { name: new RegExp(`^\\s*${esc(account)}\\b`, 'i') }).last() : null;
        if (acct && (await seen(acct, 6000))) { await acct.click({ timeout: 8000 }); Logger.info('MEMBERSHIP', `Payment gateway: ${account} (${kind})`); }
        else {
          await tab.keyboard.press('Escape').catch(() => {});
          const why = account ? `Gateway account "${account}" is not in "Payment Gateways".` : `No ${kind} account name is set in Settings -> Product setup -> Gateway accounts.`;
          if (!(await waitForManualStep(tab, `Pick the ${kind} gateway`, `${why} Open "Payment Gateways" in the course form and tick the ${kind} account to use. The run carries on by itself.`,
            async () => /\d+\s+selected/i.test((await gwField.innerText().catch(() => '')) || '')))) throw new Error(why);
        }
        await tab.waitForTimeout(600);
        // close the list (it opens at the end of the page) without leaving the form
        if (await search.isVisible().catch(() => false)) { await tab.keyboard.press('Escape').catch(() => {}); await tab.waitForTimeout(400); }
      }
    } else Logger.warn('MEMBERSHIP', 'No "Payment Gateways" field in Course pricing');

    // -> next step. Newer form (4 steps): a subscription first gets "2 Subscription Terms" (Renewal, Billing Frequency,
    // Billing Duration, trial / setup fee / tax) and the price only on "3 Configure Details". Older form: price straight away.
    await tab.getByRole('button', { name: /^\s*Continue\s*$/ }).first().click({ timeout: 10000 });
    await tab.waitForTimeout(1200);
    let intervalSet = false;
    if (config.pricingType === 'subscription' && (await seen(tab.getByRole('heading', { name: /^\s*Subscription terms\s*$/i }).first(), 5000))) {
      const FREQ: Record<PricingInterval, string> = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: '6 Months', yearly: 'Yearly' };
      const wantFreq = FREQ[config.interval ?? 'monthly'];
      // the field is a button showing the current frequency; its list items are plain text
      const freqField = tab.getByRole('button', { name: /^\s*(2 Days|Weekly|Monthly|Quarterly|6 Months|Yearly)\s*$/ }).first();
      if (await seen(freqField, 5000)) {
        const shown = ((await freqField.innerText().catch(() => '')) || '').trim();
        if (shown !== wantFreq) {
          await freqField.click({ timeout: 8000 });
          const opt = tab.getByText(wantFreq, { exact: true }).last();
          if (await seen(opt, 5000)) await opt.click({ timeout: 8000 });
          await tab.waitForTimeout(600);
        }
        const now = ((await freqField.innerText().catch(() => '')) || '').trim();
        if (now !== wantFreq) throw new Error(`Billing Frequency stayed "${now || shown}" (wanted ${wantFreq})`);
        Logger.info('MEMBERSHIP', `Billing frequency: ${now}`);
        intervalSet = true;
      } else Logger.warn('MEMBERSHIP', 'No "Billing Frequency" field on Subscription Terms - left as it is');
      await tab.getByRole('button', { name: /^\s*Continue\s*$/ }).first().click({ timeout: 10000 });
      await tab.waitForTimeout(1200);
    }
    const price = tab.getByRole('spinbutton', { name: /price|amount/i }).or(tab.getByRole('spinbutton')).first();
    await price.waitFor({ state: 'visible', timeout: 15000 });
    const amount = atLeastMinCharge(config.price || '99', config.currency || 'USD', 'Course price', config.gatewayName || (config.currency === 'INR' ? process.env.MEMBERSHIP_GATEWAY || 'razorpay' : 'stripe'));
    await price.fill(amount);
    Logger.info('MEMBERSHIP', `Price: ${amount}`);
    if (config.pricingType === 'subscription' && !intervalSet) {
      const intervalLabel: Record<PricingInterval, RegExp> = { weekly: /week/i, monthly: /month/i, quarterly: /quarter|3 months/i, half_yearly: /6 months|half|semi/i, yearly: /year|annual/i };
      const want = intervalLabel[config.interval ?? 'monthly'];
      const iv = tab.getByRole('button', { name: want }).or(tab.getByRole('radio', { name: want })).or(tab.getByRole('option', { name: want })).first();
      if (await seen(iv, 4000)) { await iv.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:654 click { timeout: 8000 }')); Logger.info('MEMBERSHIP', `Interval: ${config.interval ?? 'monthly'}`); }
      else Logger.warn('MEMBERSHIP', `No "${config.interval ?? 'monthly'}" interval choice on the subscription screen - left as it is`);
    }
    await tab.waitForTimeout(500);

    // -> 3/3: summary ("Ready to save"; the price is saved together with the course)
    await tab.getByRole('button', { name: /^\s*Review\s*$/ }).first().click({ timeout: 10000 });
    const ready = await seen(tab.getByText(/Ready to save/i).first(), 10000);
    Logger.info('MEMBERSHIP', ready ? 'Course pricing: Ready to save' : 'Course pricing summary did not say "Ready to save" - see the screenshot if Create Course stays disabled');
  }

  /**
   * Course wizard -> "About the course" (recording): the description in the rich editor (inside an iframe), then the
   * instructor: "Create Instructor" -> "Add Instructor" -> name, bio, city -> "Create Instructor" -> close the manager,
   * and pick the instructor in the "— None —" list if the form did not take it by itself. Problems here never stop the run.
   */
  private async courseWizardAbout(tab: Page, config: CourseConfig) {
    const step = tab.getByRole('button', { name: 'About the course', exact: true }).first();
    const stepNav = tab.getByRole('button', { name: /^\s*About the course\b/i }).first();
    await (await seen(step, 3000) ? step : stepNav).click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:673 click { timeout: 8000 }'));
    await tab.waitForTimeout(1200);
    await this.fillRichDescription(tab, `${config.courseSummary}. ${config.courseName} - a QA test course.`);
    try {
      const create = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createInstructorBtn }).first();
      if (await seen(create, 5000)) await this.createInstructor(tab, config);
      // the "— None —" list still empty -> pick the instructor just made
      const none = tab.getByRole('button', { name: /^\s*—\s*None\s*—\s*$/ }).first();
      if (await seen(none, 3000)) {
        await none.click({ timeout: 8000 });
        const me = tab.getByRole('button', { name: new RegExp(`${esc(config.instructorName)}\\s*$`, 'i') }).last();
        if (await seen(me, 5000)) { await me.click({ timeout: 8000 }); Logger.info('MEMBERSHIP', `Instructor on the course: ${config.instructorName}`); }
        await this.closeOpenList(tab, 'instructor list');
      }
    } catch (e) {
      Logger.warn('MEMBERSHIP', `Instructor not set (${String((e as Error).message).split('\n')[0]}) - the course is created without one`);
      await tab.keyboard.press('Escape').catch(() => {});
    }
  }

  /**
   * NEW COURSE -> "Fastest Create Using AI" (recording, an account with AI course creation switched on):
   *   topic -> format "Masterclass" + audience "Students" -> Continue -> notes as the source -> Save & Continue
   *   -> the next screens with their defaults (Continue / Save & Continue, "Lesson goals" on, support email) -> Generate Course
   *   -> wait while it generates (the % goes up), then the project shows one course more.
   * Returns the new course's name (the AI picks it) when it can be read, else ''.
   */
  async createAiCourse(tab: Page, o: { topic: string; notes: string; supportEmail?: string; maxMin?: number;
    /** paid course: set on the wizard's "Access & pricing" step (same panel as the manual form); default free */
    pricing?: Pick<CourseConfig, 'pricingType' | 'price' | 'currency' | 'interval' | 'gatewayName'> }): Promise<string> {
    const countCourses = async () => { const t = ((await tab.getByRole('heading', { name: /^\s*Courses\s*\(\d+\)\s*$/ }).first().innerText().catch(() => '')) || ''); const m = t.match(/\((\d+)\)/); return m ? Number(m[1]) : -1; };
    const before = await countCourses();
    const titlesBefore = new Set((await tab.getByRole('heading').allInnerTexts().catch(() => [] as string[])).map((x) => x.trim()));
    const newCourse = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.newCourseBtn, exact: true }).first();
    await this.reach(tab, newCourse, 'New Course');
    await newCourse.click({ timeout: 8000 });
    const ai = tab.getByRole('button', { name: /Create Using AI/i }).first();
    if (!(await seen(ai, 8000))) {
      await tab.keyboard.press('Escape').catch(() => {});
      throw new Error('"Create Using AI" is not offered on this account - AI course creation is only switched on for some accounts (run it with the Test account profile).');
    }
    await ai.click({ timeout: 8000 });
    Logger.info('MEMBERSHIP', `AI course: "Create Using AI" - topic "${o.topic}"`);

    // 1. what the course is about
    const topicBox = tab.getByRole('textbox', { name: /Describe the topic or skill/i }).first();
    await topicBox.waitFor({ state: 'visible', timeout: 15000 });
    await topicBox.fill(o.topic);
    const choose = async (current: RegExp, wanted: string, what: string) => {
      const field = tab.getByRole('button', { name: current }).first();
      if (!(await seen(field, 3000))) return;
      await field.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:724 click { timeout: 8000 }'));
      const opt = tab.getByRole('button', { name: wanted, exact: true }).or(tab.getByRole('option', { name: wanted })).last();
      if (await seen(opt, 4000)) { await opt.click({ timeout: 8000 }); Logger.info('MEMBERSHIP', `AI course ${what}: ${wanted}`); }
      await this.closeOpenList(tab, `${what} list`);
    };
    await choose(/^\s*Step-by-Step Training\s*$/i, 'Masterclass', 'format');
    await choose(/^\s*Complete Beginners\s*$/i, 'Students', 'audience');

    // 2..n: the wizard's screens - fill what they ask for, keep the defaults, until "Generate Course"
    let notesDone = false, goalsDone = false, pricingDone = false;
    const courseType = tab.getByRole('button', { name: 'Free — open to all members', exact: true }).or(tab.getByRole('button', { name: 'Paid — requires purchase', exact: true })).first();
    for (let i = 0; i < 14; i++) {
      // the access step: Course Type + support email (+ the price for a paid course)
      if (!pricingDone && (await courseType.isVisible().catch(() => false))) {
        await this.fillAccessAndPricing(tab, { pricingType: 'free', supportEmail: o.supportEmail || 'support@flexifunnels.com', ...(o.pricing || {}) });
        pricingDone = true;
        Logger.info('MEMBERSHIP', `AI course: access ${o.pricing && o.pricing.pricingType !== 'free' ? `paid ${o.pricing.price} ${o.pricing.currency || 'USD'}` : 'free'}`);
      }
      const generate = tab.getByRole('button', { name: /^\s*Generate Course\s*$/i }).first();
      if (await generate.isVisible().catch(() => false)) {
        await generate.click({ timeout: 10000 });
        Logger.info('MEMBERSHIP', 'AI course: Generate Course pressed');
        break;
      }
      const notes = tab.getByRole('textbox', { name: /Paste notes, an outline/i }).first();
      if (!notesDone && (await notes.isVisible().catch(() => false))) { await notes.fill(o.notes); notesDone = true; Logger.info('MEMBERSHIP', 'AI course: notes pasted as the source'); }
      const goals = tab.getByRole('switch', { name: /Lesson goals/i }).first();
      if (!goalsDone && (await goals.isVisible().catch(() => false))) { if ((await goals.getAttribute('aria-checked')) !== 'true') await goals.click().catch(softFail('MembershipPage.ts:751 click')); goalsDone = true; Logger.info('MEMBERSHIP', 'AI course: lesson goals on'); }
      const support = tab.getByRole('textbox', { name: /support@yourbrand\.com/i }).first();
      if ((await support.isVisible().catch(() => false)) && !((await support.inputValue().catch(() => '')) || '').trim()) await support.fill(o.supportEmail || 'support@flexifunnels.com');
      const next = tab.getByRole('button', { name: /^\s*Save & Continue\s*$/i }).or(tab.getByRole('button', { name: 'Continue', exact: true })).first();
      if (!(await seen(next, 8000))) { await this.dumpDiagnostics(tab, 'ai-course-wizard'); throw new Error('AI course: no "Continue" / "Generate Course" on this screen.'); }
      await next.click({ timeout: 10000 });
      await tab.waitForTimeout(1800);
    }

    // generating: a % that goes up; done when "Your course is ready!" shows, the app opens the new course's curriculum
    // ("Course curriculum" / "Add Module"), or the project lists one course more (up to maxMin minutes)
    const maxMin = o.maxMin ?? Math.max(3, Number(process.env.AI_COURSE_MIN || 15));
    const start = Date.now();
    let lastPct = '', ready = false;
    const readySign = tab.getByText(/Your course is ready/i).or(tab.getByText(/^\s*Course curriculum\s*$/i)).or(tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.addModuleBtn })).first();
    while (Date.now() - start < maxMin * 60000) {
      const pct = ((await tab.getByText(/^\s*\d{1,3}%\s*$/).first().innerText({ timeout: 1000 }).catch(() => '')) || '').trim();
      if (pct && pct !== lastPct) { lastPct = pct; Logger.info('MEMBERSHIP', `AI course: generating ${pct}`); }
      if (await readySign.isVisible().catch(() => false)) { ready = true; break; }
      const busy = pct || (await tab.locator('.pl-overlay[aria-busy="true"], [role="status"][aria-busy="true"]').first().isVisible().catch(() => false));
      if (!busy && before >= 0 && (await countCourses()) > before) { ready = true; break; }
      await tab.waitForTimeout(3000);
    }
    if (!ready) {
      await this.dumpDiagnostics(tab, 'ai-course-generate');
      throw new Error(`AI course: not ready after ${maxMin} min (last progress ${lastPct || 'none'}).`);
    }
    const mods = ((await tab.getByText(/^\s*MODULES\s*$/i).first().locator('xpath=following::*[1]').innerText({ timeout: 2000 }).catch(() => '')) || '').trim();
    const lessons = ((await tab.getByText(/^\s*LESSONS\s*$/i).last().locator('xpath=following::*[1]').innerText({ timeout: 2000 }).catch(() => '')) || '').trim();
    Logger.info('MEMBERSHIP', `AI course ready (${Math.round((Date.now() - start) / 1000)}s)${mods ? ` - ${mods} modules` : ''}${lessons ? `, ${lessons} lessons` : ''}`);

    // its name (the AI picks it): on the curriculum page it is the title next to "Published"; else the new heading on the project page
    const byBadge = ((await tab.getByText(/^\s*Published\s*$/).first().locator('xpath=preceding::*[normalize-space()][1]').innerText({ timeout: 3000 }).catch(() => '')) || '').trim();
    await tab.waitForTimeout(2000);
    if (this.homeUrl) await tab.goto(this.homeUrl, { timeout: 45000 }).catch(softFail('MembershipPage.ts:785 goto this.homeUrl, { timeout: 45000 }'));
    await tab.waitForTimeout(2500);
    const fromList = (await tab.getByRole('heading').allInnerTexts().catch(() => [] as string[])).map((x) => x.trim())
      .find((x) => x && !titlesBefore.has(x) && !/^\s*Courses\s*\(|^Create your first course/i.test(x) && x.length < 80) || '';
    const name = (byBadge && byBadge.length < 80 && (await tab.getByText(byBadge, { exact: true }).count().catch(() => 0)) > 0) ? byBadge : fromList || byBadge;
    Logger.info('MEMBERSHIP', `AI course: ${name ? `"${name}"` : 'name not read'} (courses ${before} -> ${await countCourses()})`);
    return name;
  }

  /**
   * The course's long description: a Jodit rich editor - in the page itself, or (some apps) inside an iframe.
   * Optional: when neither shows within a few seconds it is skipped.
   */
  private async fillRichDescription(tab: Page, text: string) {
    const inline = tab.locator(`${MEMBERSHIP_SELECTORS.courseRichEditor}:not(body)`).first();
    if (await seen(inline, 4000)) { await inline.fill(text, { timeout: 10000 }).catch(softFail('MembershipPage.ts:800 fill text, { timeout: 10000 }')); Logger.info('MEMBERSHIP', 'Course description written'); return; }
    const framed = tab.frameLocator('.jodit iframe, iframe.jodit-wysiwyg_iframe, iframe[class*="jodit" i]').first().locator('body');
    if (await seen(framed, 4000)) {
      await framed.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:803 click { timeout: 8000 }'));
      await framed.fill(text, { timeout: 10000 }).catch(async () => { await tab.keyboard.type(text, { delay: 20 }).catch(softFail('MembershipPage.ts:804 type text, { delay: 20 }')); });
      Logger.info('MEMBERSHIP', 'Course description written (editor in a frame)');
      return;
    }
    Logger.info('MEMBERSHIP', 'No description editor on this course form - skipped');
  }

  /** "★" opener -> a rating option (random 3.5 - 5.0, as recorded "3.5 ★"). Skipped when the form has no rating field. */
  private async setCourseRating(tab: Page) {
    const opener = tab.getByRole('button', { name: '★', exact: true }).first();
    if (!(await seen(opener, 5000))) { Logger.info('MEMBERSHIP', 'No rating field on this course form'); return; }
    await opener.click({ timeout: 8000 });
    const wanted = ['3.5', '4.0', '4.5', '5.0'][Math.floor(Math.random() * 4)];
    let opt = tab.getByRole('button', { name: new RegExp(`^\s*${wanted.replace('.', '\.')}\s*★`) }).first();
    if (!(await seen(opt, 3000))) opt = tab.getByRole('button', { name: /^\s*\d(\.\d)?\s*★/ }).last();
    if (!(await seen(opt, 2000))) { Logger.warn('MEMBERSHIP', 'The rating options did not open - rating left empty'); await tab.keyboard.press('Escape').catch(() => {}); return; }
    const label = ((await opt.innerText().catch(() => wanted)) || wanted).trim();
    await opt.click({ timeout: 8000 });
    Logger.info('MEMBERSHIP', `Course rating: ${label}`);
    await tab.waitForTimeout(500);
  }

  /**
   * After "Create Course" the platform builds the course's product + pricing in the background - that can take minutes, and
   * until it is done the product is only half set up (the product step then gets stuck). So: the form must close, then wait
   * on the project page until the course shows (it appears when the set-up is finished), reloading every 20s, up to
   * COURSE_READY_MIN minutes (default 6). Not there in time -> you are asked to check, the run carries on when it shows.
   */
  async waitForCourseReady(tab: Page, courseName: string) {
    const maxMin = Math.max(1, Number(process.env.COURSE_READY_MIN || 6));
    const form = tab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.courseNameInput });
    if (!(await form.waitFor({ state: 'hidden', timeout: 90000 }).then(() => true).catch(() => false))) {
      const msgs = (await tab.locator('[role="alert"], .text-red-500, .text-red-600, [class*="error" i]').allInnerTexts().catch(() => [] as string[]))
        .map((x) => x.trim()).filter((x) => x && x.length < 150).slice(0, 5);
      Logger.warn('MEMBERSHIP', `The course form is still open after "Create Course"${msgs.length ? ` - it says: ${msgs.join(' | ')}` : ''}`);
      await this.dumpDiagnostics(tab, 'course-create');
      if (!(await waitForManualStep(tab, `Finish creating course "${courseName}"`, 'The course form is still open - fill what it asks for and press "Create Course". The run carries on by itself.', async () => !(await form.isVisible().catch(() => false))))) {
        throw new Error(`Course "${courseName}" was not created (the form stayed open).`);
      }
    }
    Logger.info('MEMBERSHIP', `Course "${courseName}" created - waiting for its product + pricing to be set up in the background (up to ${maxMin} min)...`);
    await this.waitForSetupOverlay(tab, 'Creating Course', maxMin);
    const card = tab.getByText(courseName, { exact: true }).first();
    const start = Date.now();
    let lastReload = Date.now();
    await tab.waitForTimeout(10000);
    while (Date.now() - start < maxMin * 60000) {
      if (await seen(card, 5000)) {
        Logger.info('MEMBERSHIP', `Course "${courseName}" is ready (${Math.round((Date.now() - start) / 1000)}s)`);
        await tab.waitForTimeout(3000); // let the product records settle
        return;
      }
      if (Date.now() - lastReload >= 20000) {
        if (this.homeUrl) await tab.goto(this.homeUrl, { timeout: 45000 }).catch(softFail('MembershipPage.ts:857 goto this.homeUrl, { timeout: 45000 }')); else await tab.reload({ timeout: 45000 }).catch(() => {});
        lastReload = Date.now();
        Logger.info('MEMBERSHIP', `...course still being set up (${Math.round((Date.now() - start) / 1000)}s)`);
      }
    }
    await this.dumpDiagnostics(tab, 'course-ready');
    if (!(await waitForManualStep(tab, `Course "${courseName}" not ready`, `After ${maxMin} min the course is still not on the project page. Wait until it shows (reload the project page), then the run carries on by itself.`, () => card.isVisible()))) {
      throw new Error(`Course "${courseName}" did not finish setting up within ${maxMin} min.`);
    }
  }

  /**
   * Newer apps set a course (or community) up in steps behind a busy cover ("Creating Course - STEP 2 OF 8": access bundle,
   * product, price, sales & checkout pages...). It blocks every click until it is done, and the purchase needs those pages,
   * so wait for it to finish (logging each step). Still busy after maxMin minutes -> "Continue in background" and go on.
   */
  async waitForSetupOverlay(tab: Page, what: string, maxMin = 6) {
    const cover = tab.locator('.pl-overlay[aria-busy="true"], [role="status"][aria-busy="true"]').first();
    if (!(await seen(cover, 4000))) return;
    const start = Date.now();
    let lastStep = '';
    while (Date.now() - start < maxMin * 60000) {
      if (!(await cover.isVisible().catch(() => false))) {
        Logger.info('MEMBERSHIP', `${what}: set-up finished (${Math.round((Date.now() - start) / 1000)}s)`);
        await tab.waitForTimeout(1500);
        return;
      }
      const text = ((await cover.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
      const step = (text.match(/STEP\s*\d+\s*OF\s*\d+/i) || [''])[0];
      if (step && step !== lastStep) { lastStep = step; Logger.info('MEMBERSHIP', `${what}: ${step.toLowerCase()}...`); }
      await tab.waitForTimeout(2000);
    }
    Logger.warn('MEMBERSHIP', `${what}: still busy after ${maxMin} min - pressing "Continue in background"`);
    await tab.getByRole('button', { name: /Continue in background/i }).first().click({ timeout: 5000 }).catch(softFail('MembershipPage.ts:890 click { timeout: 5000 }'));
    await cover.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  }

  /** Kept for older callers: one module with a single lesson. */
  async addModuleAndLesson(membershipTab: Page, moduleName: string, lessonName: string, youtubeUrl?: string, courseName?: string) {
    await this.addModuleWithLessons(membershipTab, courseName ?? '', moduleName, [{ name: lessonName, youtubeUrl }]);
  }

  /**
   * After "Create Course":
   *   1. open the course   2. Add Module   3. click the module to open it
   *   4. add every lesson (name + YouTube video), saving each one.
   */
  async addModuleWithLessons(membershipTab: Page, courseName: string, moduleName: string, lessons: LessonSpec[]) {
    Logger.info('MEMBERSHIP', `Adding Module "${moduleName}" with ${lessons.length} lesson(s)`);

    // 1. Open the course so the curriculum (Add Module) is showing
    await this.openCourse(membershipTab, courseName);

    // 2. Add Module
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.addModuleBtn }).first().click();
    const moduleInput = membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.moduleNameInput });
    await moduleInput.waitFor({ state: 'visible', timeout: 15000 });
    await moduleInput.fill(moduleName);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.confirmAddModuleBtn, exact: true }).click();
    await membershipTab.waitForTimeout(3000);

    // 3 + 4. Lessons
    for (let i = 0; i < lessons.length; i++) {
      const lesson = lessons[i];
      Logger.info('MEMBERSHIP', `Lesson ${i + 1}/${lessons.length}: "${lesson.name}"`);
      await this.openLessonEditor(membershipTab, moduleName, i);

      const lessonNameBox = membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.lessonNameInput });
      await lessonNameBox.waitFor({ state: 'visible', timeout: 15000 });
      await lessonNameBox.fill(lesson.name);
      await membershipTab.waitForTimeout(800);

      if (lesson.youtubeUrl) {
        await this.attachYoutubeVideo(membershipTab, lesson.youtubeUrl);
        // the app now fills the lesson title from the video ("Black Clover ... | Crunchyroll"): put our name back, or later
        // steps (lesson quiz, member area) can't find the lesson by its name
        if (await seen(lessonNameBox, 3000)) {
          const now = ((await lessonNameBox.inputValue().catch(() => '')) || '').trim();
          if (now !== lesson.name) {
            await lessonNameBox.fill(lesson.name);
            await membershipTab.waitForTimeout(500);
            Logger.info('MEMBERSHIP', `Lesson title was changed to the video's title ("${now}") - set back to "${lesson.name}"`);
          }
        }
      }

      const saveBtn = membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.saveChangesBtn });
      await saveBtn.waitFor({ state: 'visible', timeout: 15000 });
      await saveBtn.click();
      await membershipTab.waitForTimeout(4000);
      Logger.info('MEMBERSHIP', `Lesson ${i + 1}/${lessons.length} saved.`);
    }
  }

  async publishProductPages(membershipTab: Page, courseName: string): Promise<string> {
    Logger.info('MEMBERSHIP', `Locating synced product and publishing pages for: ${courseName}`);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.productsMenuBtn }).click();
    await membershipTab.getByRole('link', { name: MEMBERSHIP_SELECTORS.myProductsLink }).click();
    await membershipTab.waitForTimeout(3000);

    const searchInput = membershipTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.searchProductInput });
    await searchInput.fill(courseName);
    // FIX: one of the two live recordings explicitly clicked a "Search"
    // (exact) button after filling this box, rather than pressing Enter --
    // support both since either can be the one that actually triggers the
    // filter on a given render.
    const searchBtn = membershipTab.getByRole('button', { name: 'Search', exact: true });
    if (await seen(searchBtn, 2000)) {
      await searchBtn.click();
    } else {
      await searchInput.press('Enter');
    }
    await membershipTab.waitForTimeout(3000);

    // Open product
    await membershipTab.getByRole('button', { name: new RegExp(courseName, 'i') }).first().click();
    await membershipTab.waitForTimeout(2000);

    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.continueToPaymentPricingBtn }).click();
    await membershipTab.waitForTimeout(1500);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.continueToAfterPurchaseBtn }).click();
    await membershipTab.waitForTimeout(1500);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.continueToLandingPageBtn }).click();
    await membershipTab.waitForTimeout(2500);

    const startDesigning = membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.startDesigningBtn });
    if (await seen(startDesigning, 5000)) {
      await startDesigning.click();
      await membershipTab.waitForTimeout(2000);
    }

    // 1. Publish Sales Page
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.editBtn }).first().click();
    await membershipTab.waitForTimeout(1500);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.publishSalesPageBtn }).click();
    Logger.info('MEMBERSHIP', 'Sales Page published. Waiting 4s...');
    await membershipTab.waitForTimeout(4000);

    // 2. Publish Checkout Page
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.checkoutPageTabBtn, exact: true }).click();
    await membershipTab.waitForTimeout(1500);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.editBtn }).first().click();
    await membershipTab.waitForTimeout(1500);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.publishCheckoutPageBtn }).click();
    Logger.info('MEMBERSHIP', 'Checkout Page published. Waiting 4s...');
    await membershipTab.waitForTimeout(4000);

    // 3. Publish Thank-you Page
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.thankyouPageTabBtn }).click();
    await membershipTab.waitForTimeout(1500);
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.publishThankyouPageBtn }).click();
    Logger.info('MEMBERSHIP', 'Thank-you Page published. Waiting 4s...');
    await membershipTab.waitForTimeout(4000);

    // Navigate to Sales & Checkout link tab to extract published URL
    await membershipTab.getByRole('button', { name: MEMBERSHIP_SELECTORS.salesAndCheckoutTabBtn }).click();
    await membershipTab.waitForTimeout(2000);

    return courseName;
  }

  async executeLivePurchase(salesPageTab: Page, buyerData: { fullName: string; email: string }) {
    Logger.info('MEMBERSHIP', `Completing live course enrollment for buyer: ${buyerData.fullName}`);

    // FIX (confirmed via live recording): the recording explicitly clicked
    // the SECOND "Enroll now" link (.nth(1)), not the first -- this page
    // template apparently renders one earlier in the layout (e.g. a nav/hero
    // link) that isn't the real checkout CTA. Using .first() here risked
    // clicking the wrong one.
    const enrollBtn = salesPageTab.getByRole('link', { name: MEMBERSHIP_SELECTORS.enrollNowBtn }).nth(1);
    const enrollBtnReady = await seen(enrollBtn, 8000);
    if (enrollBtnReady) {
      await enrollBtn.click();
    } else {
      // Fall back to the first match if a second one doesn't exist on this
      // particular template.
      const firstEnrollBtn = salesPageTab.getByRole('link', { name: MEMBERSHIP_SELECTORS.enrollNowBtn }).first();
      await firstEnrollBtn.waitFor({ state: 'visible', timeout: 20000 });
      await firstEnrollBtn.click();
    }
    await salesPageTab.waitForTimeout(3000);

    // Fill customer contact fields
    await salesPageTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutFirstNameInput }).fill(buyerData.fullName);
    await salesPageTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutEmailInput }).fill(buyerData.email);
    await salesPageTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutPhoneInput }).fill('9876543210');
    await salesPageTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutBillingAddress }).fill('Green Park Colony');
    await salesPageTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutCity }).fill('Dehradun');
    await salesPageTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutState }).fill('Uttarakhand');
    await salesPageTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutCountry }).fill('India');
    await salesPageTab.waitForTimeout(1000);

    // FIX (confirmed via live recording): the recording explicitly selected
    // a pricing-plan radio button before touching the card fields --
    // executeLivePurchase() never selected one at all. If a product has more
    // than one active price plan (or even just one that still needs
    // explicit selection), skipping this could leave no plan chosen and
    // silently block "Complete Order". Best-effort: select the first visible
    // plan radio if one renders.
    const planRadio = salesPageTab.getByRole('radio').first();
    if (await seen(planRadio, 4000)) {
      await planRadio.check().catch(softFail('MembershipPage.ts:1048 check'));
      await salesPageTab.waitForTimeout(500);
    }

    // Stripe iframe card elements (dynamic frame match)
    const stripeFrame = salesPageTab.frameLocator('iframe[name^="__privateStripeFrame"]').first();
    const cardInput = stripeFrame.getByRole('textbox', { name: 'Card number' });
    await cardInput.waitFor({ state: 'visible', timeout: 20000 });
    await cardInput.fill('4242 4242 4242 4242');
    await salesPageTab.waitForTimeout(500);

    await stripeFrame.getByRole('textbox', { name: 'Expiry date' }).fill('02 / 36');
    await salesPageTab.waitForTimeout(500);
    await stripeFrame.getByRole('textbox', { name: 'Security code' }).fill('225');
    await salesPageTab.waitForTimeout(1000);

    // Terms & Submit
    const terms = salesPageTab.getByRole('checkbox', { name: MEMBERSHIP_SELECTORS.termsCheckbox });
    if (await seen(terms, 3000)) {
      await terms.check();
      await salesPageTab.waitForTimeout(500);
    }

    await salesPageTab.getByRole('link', { name: MEMBERSHIP_SELECTORS.completeOrderLink }).click();
    Logger.info('MEMBERSHIP', 'Order submitted. Awaiting order confirmation and thank-you redirect...');
    await salesPageTab.waitForURL(/.*thank-you.*/, { timeout: 45000 });
    await salesPageTab.waitForTimeout(5000);
  }
  // ───────────────────────── recorded sales-page purchase flow ─────────────────────────

  /**
   * Product flow for a NEWLY created course:
   *   Products -> My Products -> search -> product -> Continue to Payment & Pricing
   *   -> Continue to After Purchase -> Continue to Landing page -> [Don't show this again] -> Start designing
   *   -> LANDING PAGES (same steps as publishProductPages, now with waits until sections are generated):
   *        Sales page:     wait -> Edit -> Publish sales page -> wait
   *        Checkout page:  tab -> wait -> Edit -> Publish checkout page -> wait
   *        Thank-you page: tab -> wait -> Edit -> Publish thank-you page -> wait
   *   -> Continue to Sales & Checkout -> Save changes -> Visit (returns the live sales page tab)
   */
  async buildLandingPagesAndVisit(tab: Page, courseName: string): Promise<Page> {
    const click = async (name: string | RegExp, label: string, opts: { exact?: boolean; timeout?: number; optional?: boolean; first?: boolean } = {}) => {
      const btn = tab.getByRole('button', { name, exact: opts.exact });
      // Wait for it, then take the FIRST visible match (same as the original .click()/.first())
      const found = await this.waitForAny(btn, opts.timeout ?? 30000);
      const el = found ? ((await this.visibleOf(btn))[0] ?? found) : null;
      if (!el) {
        if (opts.optional) return false;
        await this.dumpDiagnostics(tab, `product-${label}`);
        throw new Error(`Product flow: "${label}" button did not appear.`);
      }
      const end = Date.now() + 15000;
      while (!(await el.isEnabled().catch(() => true)) && Date.now() < end) await tab.waitForTimeout(500);
      await el.scrollIntoViewIfNeeded().catch(() => {});
      await el.click();
      Logger.info('MEMBERSHIP', `Clicked "${label}"`);
      return true;
    };

    // 1. Products -> My Products -> search -> product (unchanged from publishProductPages)
    await click(MEMBERSHIP_SELECTORS.productsMenuBtn, 'Products');
    const myProducts = tab.getByRole('link', { name: MEMBERSHIP_SELECTORS.myProductsLink });
    await myProducts.waitFor({ state: 'visible', timeout: 15000 });
    await myProducts.click();
    await tab.waitForTimeout(3000);

    const searchInput = tab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.searchProductInput });
    if (await searchInput.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) {
      await searchInput.fill(courseName);
      const searchBtn = tab.getByRole('button', { name: 'Search', exact: true });
      if (await searchBtn.waitFor({ state: 'visible', timeout: 2000 }).then(() => true).catch(() => false)) {
        await searchBtn.click();
      } else {
        await searchInput.press('Enter');
      }
      await tab.waitForTimeout(3000);
    }
    const esc = courseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const product = await this.waitForAny(tab.getByRole('button', { name: new RegExp(esc, 'i') }), 20000);
    if (!product) {
      await this.dumpDiagnostics(tab, 'my-products');
      throw new Error(`Product for "${courseName}" not found in My Products.`);
    }
    await product.click();
    Logger.info('MEMBERSHIP', `Opened product "${courseName}"`);
    await tab.waitForTimeout(2000);

    // 2. Wizard steps
    await click(MEMBERSHIP_SELECTORS.continueToPaymentPricingBtn, 'Continue to Payment & Pricing');
    await tab.waitForTimeout(1500);
    if (isTestAccount()) await this.enableGatewayBySearch(tab); // no gateway -> the run stops here with the reason, not at checkout
    await click(MEMBERSHIP_SELECTORS.continueToAfterPurchaseBtn, 'Continue to After Purchase');
    await tab.waitForTimeout(1500);
    await click(MEMBERSHIP_SELECTORS.continueToLandingPageBtn, 'Continue to Landing page');
    await tab.waitForTimeout(2500);

    // 3. Intro pop-up (optional): "Don't show this again" + Start designing
    const dontShow = tab.getByRole('checkbox', { name: /don.?t\s*show\s*this\s*again/i });
    if (await dontShow.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
      await dontShow.check({ timeout: 5000 }).catch(softFail('MembershipPage.ts:1147 check { timeout: 5000 }'));
    }
    if (await click(MEMBERSHIP_SELECTORS.startDesigningBtn, 'Start designing', { timeout: 15000, optional: true })) {
      await tab.waitForTimeout(2000);
    }

    // 4. LANDING PAGES - same publish steps as before, waiting for sections each time
    // 4a. Sales page
    await this.waitForPageGeneration(tab, 'Sales page');
    await click(MEMBERSHIP_SELECTORS.editBtn, 'Edit (sales page)', { first: true, timeout: 60000 });
    await tab.waitForTimeout(1500);
    await click(MEMBERSHIP_SELECTORS.publishSalesPageBtn, 'Publish sales page', { timeout: 60000 });
    await this.waitForPageGeneration(tab, 'Sales page publish');

    // 4b. Checkout page
    await click(MEMBERSHIP_SELECTORS.checkoutPageTabBtn, 'Checkout Page', { exact: true, timeout: 60000 });
    await this.waitForPageGeneration(tab, 'Checkout page');
    await click(MEMBERSHIP_SELECTORS.editBtn, 'Edit (checkout page)', { first: true, timeout: 60000 });
    await tab.waitForTimeout(1500);
    await click(MEMBERSHIP_SELECTORS.publishCheckoutPageBtn, 'Publish checkout page', { timeout: 60000 });
    await this.waitForPageGeneration(tab, 'Checkout page publish');

    // 4c. Thank-you page
    // exact: "Thank-you Page" must not match the "Publish thank-you page" button
    await click(MEMBERSHIP_SELECTORS.thankyouPageTabBtn, 'Thank-you Page', { exact: true, timeout: 60000 });
    await this.waitForPageGeneration(tab, 'Thank-you page');
    await click(MEMBERSHIP_SELECTORS.editBtn, 'Edit (thank-you page)', { first: true, timeout: 60000 });
    await tab.waitForTimeout(1500);
    await click(MEMBERSHIP_SELECTORS.publishThankyouPageBtn, 'Publish thank-you page', { timeout: 60000 });
    await this.waitForPageGeneration(tab, 'Thank-you page publish');

    // 5. NEXT SECTION: Continue to Sales & Checkout -> Save changes
    await click(/continue\s*to\s*sales\s*&\s*checkout/i, 'Continue to Sales & Checkout', { timeout: 60000 });
    await tab.waitForTimeout(2500);
    await click(/^\s*save\s*changes\s*$/i, 'Save changes', { timeout: 30000 });
    await tab.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await tab.waitForTimeout(3000);

    // 6. Visit -> live sales page in a new tab
    const visit = tab.getByRole('link', { name: MEMBERSHIP_SELECTORS.visitPageLink }).first();
    if (!(await visit.waitFor({ state: 'visible', timeout: 30000 }).then(() => true).catch(() => false))) {
      await this.dumpDiagnostics(tab, 'visit');
      throw new Error('"Visit" link did not appear after Save changes.');
    }
    const popupPromise = tab.waitForEvent('popup', { timeout: 30000 });
    await visit.click();
    const salesTab = await popupPromise;
    await salesTab.waitForLoadState('domcontentloaded');
    Logger.info('MEMBERSHIP', `Live sales page opened: ${salesTab.url()}`);
    return salesTab;
  }

  /**
   * Waits until the builder has finished generating a page's sections:
   * no spinners / progress bars / "Generating..." / "Loading..." text in the page or its frames,
   * steady for 5 seconds. Always waits at least 5s; gives up waiting (and carries on) after 3 minutes.
   */
  private async waitForPageGeneration(tab: Page, label: string, maxMs = 180000) {
    Logger.info('MEMBERSHIP', `Waiting for ${label} sections to finish generating...`);
    const start = Date.now();
    await tab.waitForTimeout(5000);
    let quietSince = 0;
    let lastLog = Date.now();

    const isBusy = async (): Promise<boolean> => {
      for (const frame of tab.frames()) {
        const busy = await frame
          .evaluate(() => {
            const vis = (el: Element) => {
              const r = (el as HTMLElement).getBoundingClientRect();
              const cs = getComputedStyle(el as HTMLElement);
              return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
            };
            const spinner = Array.from(
              document.querySelectorAll('.animate-spin, .spinner, .loader, .loading, [aria-busy="true"], [role="progressbar"], .skeleton, .animate-pulse')
            ).some(vis);
            if (spinner) return true;
            const re = /(generat|creating|building|preparing|loading|please\s*wait)/i;
            return Array.from(document.querySelectorAll('body *')).some((el) => {
              if (el.children.length) return false;
              const t = (el.textContent || '').trim();
              return t.length > 0 && t.length < 80 && re.test(t) && vis(el);
            });
          })
          .catch(() => false);
        if (busy) return true;
      }
      return false;
    };

    while (Date.now() - start < maxMs) {
      if (await isBusy()) {
        quietSince = 0;
      } else if (!quietSince) {
        quietSince = Date.now();
      } else if (Date.now() - quietSince >= 5000) {
        Logger.info('MEMBERSHIP', `${label} ready (${((Date.now() - start) / 1000).toFixed(0)}s)`);
        return;
      }
      if (Date.now() - lastLog > 15000) {
        Logger.info('MEMBERSHIP', `...still generating ${label} (${((Date.now() - start) / 1000).toFixed(0)}s)`);
        lastLog = Date.now();
      }
      await tab.waitForTimeout(1000);
    }
    Logger.info('MEMBERSHIP', `${label}: still showing activity after ${maxMs / 1000}s - continuing anyway`);
  }

  /**
   * Recorded flow: Products -> My Products -> open this course's product
   * -> "Sales & Checkout page" -> "Visit" (opens the live sales page in a new tab).
   */
  async openLiveSalesPage(tab: Page, courseName: string): Promise<Page> {
    const esc = courseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    await tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.productsMenuBtn }).first().click();
    const myProducts = tab.getByRole('link', { name: MEMBERSHIP_SELECTORS.myProductsLink });
    await myProducts.waitFor({ state: 'visible', timeout: 15000 });
    await myProducts.click();
    await tab.waitForTimeout(2500);

    // The product card reads e.g. "Live Course Yearly NPMyjA ID ..."
    const productBtn = tab.getByRole('button', { name: new RegExp(esc, 'i') });
    let product = await this.waitForAny(productBtn, 15000);
    if (!product) {
      // Not on the first screen - search for it
      const search = tab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.searchProductInput });
      if (await search.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) {
        await search.fill(courseName);
        await search.press('Enter');
        product = await this.waitForAny(productBtn, 15000);
      }
    }
    if (!product) {
      await this.dumpDiagnostics(tab, 'my-products');
      throw new Error(`Product for "${courseName}" not found in My Products.`);
    }
    Logger.info('MEMBERSHIP', `Opening product "${courseName}"`);
    await product.click();

    const salesTabBtn = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.salesAndCheckoutTabBtn });
    await salesTabBtn.waitFor({ state: 'visible', timeout: 20000 });
    await salesTabBtn.click();

    const visit = tab.getByRole('link', { name: MEMBERSHIP_SELECTORS.visitPageLink }).first();
    await visit.waitFor({ state: 'visible', timeout: 20000 });
    const popupPromise = tab.waitForEvent('popup', { timeout: 30000 });
    await visit.click();
    const salesTab = await popupPromise;
    await salesTab.waitForLoadState('domcontentloaded');
    Logger.info('MEMBERSHIP', `Live sales page opened: ${salesTab.url()}`);
    return salesTab;
  }

  /**
   * Recorded flow on the live sales page:
   *   "Enroll now" (top navigation) -> First Name, Email, Phone, Billing Address (+ City if shown)
   *   -> plan option -> Terms -> select Stripe -> WAIT for the card pop-up -> card details
   *   -> Complete Order -> thank-you page.
   * Returns the thank-you URL. Every wait has a time limit.
   */
  async completeSalesPagePurchase(
    salesTab: Page,
    buyer: { fullName: string; email: string; phone?: string; address?: string; city?: string },
    card = { number: '4242 4242 4242 4242', expiry: '02 / 36', cvc: '225', postal: '248001' },
    /** 'stripe' = card filled by the script; 'razorpay' / 'cashfree' = you pay in the gateway's window */
    gateway: 'stripe' | 'razorpay' | 'cashfree' = 'stripe'
  ): Promise<string> {
    const THANK_YOU = /thank[-_\s]?you/i;
    const GW = gateway === 'razorpay' ? 'Razorpay' : gateway === 'cashfree' ? 'Cashfree' : 'Stripe';

    // 1. The sales page's buy button: "Enroll now" in the top navigation (as recorded), else any buy button - templates
    //    (and Earn by sharing links) also use "Click Here to Get Access" / "Get Instant Access" / "Buy now" / "Join now".
    //    A page that already shows the order form needs no click.
    const BUY = /enroll\s*now|click here to get access|get\s*(instant\s*)?access|buy\s*now|join\s*now/i;
    const formShown = await salesTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutFirstNameInput }).first().isVisible().catch(() => false);
    if (!formShown) {
      const navEnroll = salesTab.getByRole('navigation').getByRole('link', { name: /enroll\s*now/i });
      const anyBuy = salesTab.getByRole('link', { name: BUY }).or(salesTab.getByRole('button', { name: BUY }));
      const enroll = (await this.waitForAny(navEnroll, 20000)) ?? (await this.waitForAny(anyBuy, 10000));
      if (!enroll) {
        await this.dumpDiagnostics(salesTab, 'enroll-now');
        throw new Error('No buy button ("Enroll now" / "Get Access" / "Buy now") found on the live sales page.');
      }
      const label = ((await enroll.innerText().catch(() => '')) || 'Enroll now').trim().replace(/\s+/g, ' ').slice(0, 40);
      await enroll.scrollIntoViewIfNeeded().catch(() => {});
      await enroll.click();
      Logger.info('MEMBERSHIP', `Clicked "${label}"`);
    }

    // 2. Checkout form
    const firstName = salesTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutFirstNameInput });
    if (!(await firstName.waitFor({ state: 'visible', timeout: 30000 }).then(() => true).catch(() => false))) {
      await this.dumpDiagnostics(salesTab, 'checkout-form');
      throw new Error('Checkout form (First Name) did not appear after "Enroll now".');
    }
    await firstName.fill(buyer.fullName);
    await salesTab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.checkoutEmailInput }).fill(buyer.email, { timeout: 10000 });
    // Optional fields - only filled if this checkout shows them (the recorded checkout has only name + email)
    for (const [name, value] of [
      [MEMBERSHIP_SELECTORS.checkoutPhoneInput, buyer.phone ?? '1234567890'],
      [MEMBERSHIP_SELECTORS.checkoutBillingAddress, buyer.address ?? 'Dehradun'],
      [MEMBERSHIP_SELECTORS.checkoutCity, buyer.city ?? 'Dehradun'],
      [MEMBERSHIP_SELECTORS.checkoutState, 'Uttarakhand'],
      [MEMBERSHIP_SELECTORS.checkoutCountry, 'India'],
    ] as const) {
      const box = salesTab.getByRole('textbox', { name, exact: true });
      if (await box.isVisible().catch(() => false)) await box.fill(value, { timeout: 5000 }).catch(softFail('MembershipPage.ts:1354 fill value, { timeout: 5000 }'));
    }
    // fallback by field name: the checkout's (required) Phone Number is a type=tel box the label match can miss
    for (const [nm, value] of [['phone', buyer.phone ?? '9876543210'], ['billing_address', buyer.address ?? 'Dehradun'], ['city', buyer.city ?? 'Dehradun'], ['state', 'Uttarakhand'], ['country', 'India']] as const) {
      const box = salesTab.locator(`input[name="${nm}"]`).first();
      if ((await box.isVisible().catch(() => false)) && !((await box.inputValue().catch(() => 'x')) || '').trim()) {
        await box.fill(value, { timeout: 5000 }).catch(softFail(`MembershipPage fill ${nm}`));
      }
    }
    Logger.info('MEMBERSHIP', 'Checkout details filled');

    // 3. Plan option (a ".form-check" that is NOT the Terms box or a gateway), only if one is shown
    const plan = salesTab.locator('.form-check').filter({ hasNotText: /terms|stripe|paypal|razorpay|cashfree/i }).filter({ has: salesTab.locator('input[type="radio"]') });
    const planEl = (await this.visibleOf(plan))[0];
    if (planEl && !(await planEl.locator('input[type="radio"]').first().isChecked().catch(() => false))) {
      await planEl.click({ timeout: 5000 }).catch(softFail('MembershipPage.ts:1362 click { timeout: 5000 }'));
      await salesTab.waitForTimeout(500);
    }

    // 4. Terms
    const terms = salesTab.getByRole('checkbox', { name: MEMBERSHIP_SELECTORS.termsCheckbox });
    if (await terms.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) {
      await terms.check({ timeout: 5000 }).catch(async () => terms.click({ force: true }));
    }

    if (gateway === 'stripe') {
      // 5. Select Stripe exactly as recorded: #stripe-ref-0 first, then the "Stripe" text.
      //    Then WAIT for the card pop-up to load.
      const stripeRef = salesTab.locator('#stripe-ref-0');
      let stripeSelected = false;
      if (await stripeRef.waitFor({ state: 'attached', timeout: 15000 }).then(() => true).catch(() => false)) {
        await stripeRef.scrollIntoViewIfNeeded().catch(() => {});
        await stripeRef.click({ timeout: 10000 }).catch(async () => stripeRef.click({ force: true, timeout: 5000 }).catch(softFail('MembershipPage.ts:1379 click { force: true, timeout: 5000 }')));
        stripeSelected = true;
      } else {
        // Fallback: a Stripe radio / option by name
        const radio = await this.waitForAny(salesTab.getByRole('radio', { name: /stripe/i }), 5000);
        if (radio) {
          await radio.click({ timeout: 10000 }).catch(softFail('MembershipPage.ts:1385 click { timeout: 10000 }'));
          stripeSelected = true;
        }
      }
      const stripeText = salesTab.getByText(/^\s*stripe\s*$/i).first();
      if (await stripeText.isVisible().catch(() => false)) {
        await stripeText.click({ timeout: 5000 }).catch(softFail('MembershipPage.ts:1391 click { timeout: 5000 }'));
        stripeSelected = true;
      }
      Logger.info(
        'MEMBERSHIP',
        stripeSelected ? 'Selected Stripe - waiting for the card details pop-up...' : 'No Stripe option found - using the card fields on the page'
      );

      await this.fillStripeCard(salesTab, card);
    } else {
      // 5. Razorpay / Cashfree: choose the gateway on the checkout (no card on this page)
      await this.selectGatewayOnCheckout(salesTab, gateway, GW);
    }

    // 6. Complete Order -> thank-you page
    const complete = salesTab
      .getByRole('link', { name: /complete\s*order|get\s*instant\s*access|place\s*order|pay\s*now/i })
      .or(salesTab.getByRole('button', { name: /complete\s*order|get\s*instant\s*access|place\s*order|pay\s*now/i }));
    const completeBtn = await this.waitForAny(complete, 15000);
    if (!completeBtn) {
      await this.dumpDiagnostics(salesTab, 'complete-order');
      throw new Error('"Complete Order" button not found.');
    }
    await completeBtn.click();
    Logger.info('MEMBERSHIP', 'Order submitted - waiting for the thank-you page...');

    if (gateway !== 'stripe') {
      // The gateway window opens: the payment is done BY HAND, then the run carries on at the Thank You page
      let thanksUrl = '';
      const thankYouSeen = async () => {
        for (const p of salesTab.context().pages()) {
          if (!p.isClosed() && THANK_YOU.test(p.url())) { thanksUrl = p.url(); return true; }
        }
        return false;
      };
      const paid = await waitForManualStep(salesTab, `Pay in the ${GW} window`,
        `Complete the test payment in the ${GW} window (pop-up or new page). The test carries on when the Thank You page shows.`,
        thankYouSeen, Math.max(Number(process.env.MANUAL_WAIT_MIN || 0), 15));
      if (!paid || !(thanksUrl || (await thankYouSeen()))) {
        await this.dumpDiagnostics(salesTab, `${gateway}-payment`);
        throw new Error(`The ${GW} payment was not completed - the Thank You page did not appear.`);
      }
      Logger.info('MEMBERSHIP', `Thank-you page reached after the ${GW} payment: ${thanksUrl}`);
      return thanksUrl;
    }

    let reached = await salesTab.waitForURL(THANK_YOU, { timeout: 60000 }).then(() => true).catch(() => false);
    if (!reached) {
      // Some card pop-ups have their own Pay / Submit button
      const pay = await this.waitForAny(salesTab.getByRole('button', { name: /^\s*(pay|submit|confirm)\b/i }), 3000);
      if (pay) {
        await pay.click().catch(softFail('MembershipPage.ts:1442 click'));
        reached = await salesTab.waitForURL(THANK_YOU, { timeout: 45000 }).then(() => true).catch(() => false);
      }
    }
    if (!reached) {
      await this.dumpDiagnostics(salesTab, 'thank-you');
      throw new Error(`Did not reach the thank-you page after Complete Order. Current URL: ${salesTab.url()}`);
    }
    await salesTab.waitForLoadState('domcontentloaded').catch(() => {});
    Logger.info('MEMBERSHIP', `Thank-you page reached: ${salesTab.url()}`);
    return salesTab.url();
  }

  /**
   * After the purchase: the thank-you page shows the member LOGIN LINK, EMAIL and PASSWORD, each with a "Copy" button.
   * Reads them (the text next to each Copy button; the clipboard if the text is not readable), opens the login link in
   * a new tab, logs in, and checks the member area opened. Returns the member-area tab. The run is finished after this.
   */
  async loginToMemberArea(thanks: Page, buyerEmail: string): Promise<Page> {
    const S = MEMBERSHIP_SELECTORS;
    const copies = thanks.getByRole('button', { name: /^\s*Copy\s*$/i });
    if (!(await seen(copies.first(), 30000))) {
      await this.dumpDiagnostics(thanks, 'thank-you-credentials');
      throw new Error('The thank-you page shows no login details (no "Copy" buttons).');
    }
    const n = await copies.count();
    const values: string[] = [];
    for (let i = 0; i < n; i++) values.push(await copiedValue(thanks, copies.nth(i)));
    const loginUrl = values.find((v) => /^https?:\/\//i.test(v)) || '';
    const email = values.find((v) => /^[^\s@]+@[^\s@]+$/.test(v)) || buyerEmail;
    const password = values.find((v) => v && v !== loginUrl && v !== email && !/\s/.test(v)) || '';
    Logger.info('MEMBERSHIP', `Member login details on the thank-you page: ${loginUrl || '(no link)'} | ${email} | password ${password ? '(found)' : '(not found)'}`);
    if (!loginUrl || !password) {
      await this.dumpDiagnostics(thanks, 'thank-you-credentials');
      throw new Error(`Could not read the member login ${!loginUrl ? 'link' : 'password'} from the thank-you page.`);
    }

    const member = await thanks.context().newPage();
    await member.goto(loginUrl, { timeout: 60000 });
    const emailBox = member.locator(S.memberPortalEmailInput).first();
    if (!(await seen(emailBox, 30000))) throw new Error(`The member login page did not show an email box (${loginUrl}).`);
    await emailBox.fill(email);
    await member.locator(S.memberPortalPasswordInput).first().fill(password);
    await member.getByRole('button', { name: S.memberPortalLoginBtn }).first().click({ timeout: 10000 });
    const inside = await member.waitForURL((u) => !/\/login\b/i.test(u.pathname), { timeout: 45000 }).then(() => true).catch(() => false);
    if (!inside) {
      await this.dumpDiagnostics(member, 'member-login');
      throw new Error(`Member login did not open the member area (still on ${member.url()}).`);
    }
    Logger.info('MEMBERSHIP', `Logged in to the member area as ${email}: ${member.url()}`);
    return member;
  }

  /** Picks Razorpay / Cashfree as the payment gateway on the checkout page and checks it is selected. */
  private async selectGatewayOnCheckout(tab: Page, gateway: string, label: string): Promise<void> {
    const name = new RegExp(gateway, 'i');
    const ref = tab.locator(`[id^="${gateway}-ref"], input[value*="${gateway}" i]`).first();
    const radio = tab.getByRole('radio', { name }).first();
    const text = tab.getByText(new RegExp(`^\\s*${label}\\s*$`, 'i')).first();
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (await ref.count().catch(() => 0)) await ref.click({ timeout: 8000 }).catch(async () => ref.click({ force: true, timeout: 5000 }).catch(softFail('MembershipPage.ts:1502 click { force: true, timeout: 5000 }')));
      if (await radio.isVisible().catch(() => false)) await radio.check({ timeout: 5000 }).catch(softFail('MembershipPage.ts:1503 check { timeout: 5000 }'));
      if (await text.isVisible().catch(() => false)) await text.click({ timeout: 5000 }).catch(softFail('MembershipPage.ts:1504 click { timeout: 5000 }'));
      await tab.waitForTimeout(800);
      const on = (await ref.isChecked().catch(() => null)) ?? (await radio.isChecked().catch(() => null));
      if (on === null) { Logger.info('MEMBERSHIP', `Only one gateway on this checkout - using it (${label} expected)`); return; }
      if (on) { Logger.info('MEMBERSHIP', `Selected ${label} as the payment gateway`); return; }
    }
    await this.dumpDiagnostics(tab, `${gateway}-not-selected`);
    throw new Error(`Could not select ${label} on the checkout page.`);
  }

  /**
   * Waits (up to 60s) for Stripe's card fields to load, then fills them.
   * Works whether Stripe shows one combined card field or separate number/expiry/CVC frames.
   */
  private async fillStripeCard(tab: Page, card: { number: string; expiry: string; cvc: string; postal: string }) {
    type Field = { label: string; value: string; locate: (f: import('@playwright/test').Frame) => Locator; required: boolean };
    const fields: Field[] = [
      { label: 'card number', value: card.number, required: true,
        locate: (f) => f.getByRole('textbox', { name: /card\s*number/i }).or(f.locator('input[name="cardnumber"], input[autocomplete="cc-number"]')) },
      { label: 'expiry', value: card.expiry, required: true,
        locate: (f) => f.getByRole('textbox', { name: /expir/i }).or(f.locator('input[name="exp-date"], input[autocomplete="cc-exp"]')) },
      { label: 'CVC', value: card.cvc, required: true,
        locate: (f) => f.getByRole('textbox', { name: /security\s*code|cvc|cvv/i }).or(f.locator('input[name="cvc"], input[autocomplete="cc-csc"]')) },
      { label: 'postal code', value: card.postal, required: false,
        locate: (f) => f.getByRole('textbox', { name: /zip|postal/i }).or(f.locator('input[name="postal"], input[autocomplete="postal-code"]')) },
    ];

    const findField = async (field: Field): Promise<Locator | null> => {
      for (const frame of tab.frames()) {
        const isStripe = /__privateStripeFrame|js\.stripe\.com/i.test(frame.name() + ' ' + frame.url());
        if (!isStripe) continue;
        const el = field.locate(frame).first();
        if (await el.isVisible().catch(() => false)) return el;
      }
      return null;
    };

    // Wait for the card number field (the pop-up can take a while)
    const end = Date.now() + 90000;
    let cardNumber: Locator | null = null;
    while (Date.now() < end && !(cardNumber = await findField(fields[0]))) await tab.waitForTimeout(1000);
    if (!cardNumber) {
      await this.dumpDiagnostics(tab, 'stripe-card');
      throw new Error('Stripe card details did not load within 90s after selecting Stripe.');
    }
    await tab.waitForTimeout(1000); // let the pop-up finish rendering
    Logger.info('MEMBERSHIP', 'Card details pop-up loaded - entering card');

    for (const field of fields) {
      const el = field === fields[0] ? cardNumber : await findField(field);
      if (!el) {
        if (field.required) {
          await this.dumpDiagnostics(tab, `stripe-${field.label}`);
          throw new Error(`Stripe ${field.label} field not found.`);
        }
        continue;
      }
      await el.click({ timeout: 10000 });
      await el.fill(field.value, { timeout: 10000 });
      await tab.waitForTimeout(500);
    }
  }

  // ───────────────────────── dropdown / course / video helpers ─────────────────────────

  /** Visible elements of a locator, in DOM order. */
  private async visibleOf(loc: Locator, max = 20): Promise<Locator[]> {
    const out: Locator[] = [];
    const n = Math.min(await loc.count().catch(() => 0), max);
    for (let i = 0; i < n; i++) {
      const el = loc.nth(i);
      if (await el.isVisible().catch(() => false)) out.push(el);
    }
    return out;
  }

  /** Anything that can be a dropdown option with this exact label. */
  private optionLocator(tab: Page, name: string | RegExp): Locator {
    const o = typeof name === 'string' ? { name, exact: true } : { name };
    return tab
      .getByRole('button', o)
      .or(tab.getByRole('option', o))
      .or(tab.getByRole('menuitem', o))
      .or(tab.getByRole('radio', o))
      .or(tab.getByRole('menuitemradio', o));
  }

  /**
   * Selects `option` in a custom dropdown.
   *  - already visible   -> click it (if that only opened the list, click it again in the list)
   *  - not visible       -> find the dropdown bar and open it, then click the option
   * `siblings` are the other options of the same dropdown; the bar usually shows one of them.
   */
  private async pickOption(tab: Page, option: string | RegExp, siblings: (string | RegExp)[], label: string) {
    const all = [...new Set([option, ...siblings])];
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const anyValue = new RegExp(all.map((x) => (typeof x === 'string' ? esc(x) : x.source.replace(/^\^/, ''))).join('|'), 'i');

    // Native <select> (just in case)
    for (const sel of await this.visibleOf(tab.locator('select'))) {
      const opt = sel.locator('option', { hasText: option }).first();
      if (await opt.count().catch(() => 0)) {
        const text = ((await opt.textContent().catch(() => '')) || '').trim();
        await sel.selectOption({ label: text });
        Logger.info('MEMBERSHIP', `${label} (native select)`);
        await tab.waitForTimeout(600);
        return;
      }
    }

    // 1. Option already on screen
    const before = await this.visibleOf(this.optionLocator(tab, option));
    if (before.length) {
      await before[before.length - 1].click();
      await tab.waitForTimeout(700);
      // If that click was on the bar and it just opened the list, pick from the list
      const after = await this.visibleOf(this.optionLocator(tab, option));
      if (after.length > before.length) {
        await after[after.length - 1].click();
        await tab.waitForTimeout(600);
      }
      Logger.info('MEMBERSHIP', label);
      return;
    }

    // 2. Open the dropdown bar first, then pick
    const bars: Locator[] = [
      tab.getByRole('button', { name: anyValue }),
      tab.getByRole('combobox').filter({ hasText: anyValue }),
      tab.locator('[aria-haspopup]').filter({ hasText: anyValue }),
      tab.getByRole('combobox'),
      tab.locator('[aria-haspopup="listbox"], [aria-haspopup="menu"], [aria-haspopup="true"]'),
      tab.getByRole('button', { name: /^\s*(select|choose)\b/i }),
    ];
    let tries = 0;
    for (const barLoc of bars) {
      for (const bar of await this.visibleOf(barLoc, 8)) {
        if (++tries > 14) break;
        await bar.scrollIntoViewIfNeeded().catch(() => {});
        await bar.click({ timeout: 5000 }).catch(softFail('MembershipPage.ts:1643 click { timeout: 5000 }'));
        const opened = await this.waitForAny(this.optionLocator(tab, option), 3000);
        if (opened) {
          await opened.click();
          await tab.waitForTimeout(600);
          Logger.info('MEMBERSHIP', `${label} (opened dropdown first)`);
          return;
        }
        await tab.keyboard.press('Escape').catch(() => {});
        await tab.waitForTimeout(300);
      }
    }

    await this.dumpDiagnostics(tab, `dropdown-${String(option)}`);
    throw new Error(`Could not open the dropdown to select "${option}" (${label}). See screenshot + button list above.`);
  }

  /** Waits up to timeoutMs for any visible element of loc; returns the LAST visible one. */
  private async waitForAny(loc: Locator, timeoutMs: number): Promise<Locator | null> {
    const end = Date.now() + timeoutMs;
    do {
      const vis = await this.visibleOf(loc);
      if (vis.length) return vis[vis.length - 1];
      await loc.page().waitForTimeout(300);
    } while (Date.now() < end);
    return null;
  }

  /**
   * Opens the instructor manager, gets the NEW-instructor form open (first or later course),
   * fills it, picks the city from the suggestions, saves, and closes the manager.
   */
  private async createInstructor(tab: Page, config: CourseConfig) {
    const nameInput = tab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.instructorNameInput });
    const formOpen = () => nameInput.isVisible().catch(() => false);

    // Open the manager
    const openBtn = await this.waitForAny(tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createInstructorBtn }), 15000);
    if (!openBtn) {
      await this.dumpDiagnostics(tab, 'instructor-open');
      throw new Error('"Create Instructor" button not found on the course form.');
    }
    const visibleBefore = await this.visibleOf(tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createInstructorBtn }));
    await visibleBefore[0].click();
    await nameInput.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});

    // Get the new-instructor form open
    if (!(await formOpen())) {
      const openers: Locator[] = [
        tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.addFirstInstructorBtn }),
        tab.getByRole('button', { name: /^\s*\+?\s*(add|new|create)\s*(a\s*|new\s*|another\s*)?instructor\s*$/i }),
        tab.getByRole('button', { name: /(add|new)\s*(a\s*|new\s*|another\s*)?instructor/i }),
        tab.getByRole('button', { name: /^\s*\+\s*(add|new)?\s*$/i }),
        tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createInstructorBtn }),
      ];
      outer: for (const loc of openers) {
        for (const btn of await this.visibleOf(loc, 6)) {
          const label = ((await btn.textContent().catch(() => '')) || '').trim();
          await btn.click({ timeout: 5000 }).catch(softFail('MembershipPage.ts:1701 click { timeout: 5000 }'));
          if (await nameInput.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) {
            Logger.info('MEMBERSHIP', `Opened new-instructor form via "${label}"`);
            break outer;
          }
        }
      }
    }
    if (!(await formOpen())) {
      await this.dumpDiagnostics(tab, 'instructor-form');
      throw new Error('Could not open the new-instructor form in the instructor manager.');
    }

    await nameInput.fill(config.instructorName);
    await tab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.instructorBioInput }).fill(config.instructorBio);
    await this.selectLocation(tab, config.city);

    // Save: the form's own "Create Instructor" (submit if marked, otherwise the last one showing)
    const createBtns = await this.visibleOf(tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.createInstructorBtn }));
    let submit: Locator | undefined;
    for (const b of createBtns) {
      if ((await b.getAttribute('type').catch(() => null)) === 'submit') submit = b;
    }
    submit = submit ?? createBtns[createBtns.length - 1];
    if (!submit) {
      await this.dumpDiagnostics(tab, 'instructor-submit');
      throw new Error('"Create Instructor" (save) button not found in the instructor form.');
    }
    await submit.click();
    Logger.info('MEMBERSHIP', `Instructor created: ${config.instructorName}`);
    await tab.waitForTimeout(2000);

    const closeBtn = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.closeInstructorManagerBtn });
    if (await closeBtn.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) {
      await closeBtn.click();
    } else {
      await tab.keyboard.press('Escape').catch(() => {});
    }
    await tab.waitForTimeout(1500);
  }

  /** Types the city and CLICKS the matching suggestion (e.g. "Dehradun, Uttarakhand, India"). */
  private async selectLocation(tab: Page, city: string) {
    const input = tab.getByRole('combobox', { name: MEMBERSHIP_SELECTORS.instructorLocationInput });
    await input.waitFor({ state: 'visible', timeout: 15000 });
    await input.click();
    // Clear anything left from the previous course, then type key by key so the search fires
    await input.fill('');
    await input.press('ControlOrMeta+a').catch(() => {});
    await input.press('Backspace').catch(() => {});
    await input.pressSequentially(city, { delay: 120 });

    const cityRe = new RegExp(city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const suggestionsLoc = () =>
      tab
        .getByRole('option', { name: cityRe })
        .or(tab.getByRole('button', { name: cityRe }))
        .or(tab.getByRole('listitem').filter({ hasText: cityRe }))
        .or(tab.locator('[role="listbox"] *, .pac-item, li').filter({ hasText: cityRe }));
    let suggestion = await this.waitForAny(suggestionsLoc(), 12000);
    if (!suggestion) {
      // Suggestions did not open (common on the 2nd course) - retype once
      Logger.info('MEMBERSHIP', `No suggestions for "${city}" yet - retyping`);
      await input.fill('');
      await input.pressSequentially(city.slice(0, -1), { delay: 150 });
      await tab.waitForTimeout(500);
      await input.pressSequentially(city.slice(-1), { delay: 150 });
      suggestion = await this.waitForAny(suggestionsLoc(), 15000);
    }
    if (suggestion) {
      // Prefer the FIRST suggestion in the list (closest match)
      const first = (await this.visibleOf(
        tab.getByRole('option', { name: cityRe }).or(tab.getByRole('listitem').filter({ hasText: cityRe }))
      ))[0] ?? suggestion;
      await first.click();
      Logger.info('MEMBERSHIP', `Location selected: ${city}`);
    } else {
      Logger.info('MEMBERSHIP', `No clickable suggestion for "${city}" - selecting with keyboard (ArrowDown + Enter)`);
      await input.press('ArrowDown');
      await input.press('Enter');
    }
    await tab.waitForTimeout(1000);
  }

  private async fillAmount(tab: Page, amount: string, required = true) {
    const amountInput = tab.getByRole('spinbutton', { name: MEMBERSHIP_SELECTORS.amountInput });
    const shown = await amountInput.waitFor({ state: 'visible', timeout: required ? 15000 : 5000 }).then(() => true).catch(() => false);
    if (!shown) return;
    await amountInput.fill(amount);
    await tab.waitForTimeout(500);
  }

  /** Test account, membership product -> Payment & Pricing -> "Search gateways by name or..." -> the account -> its switch ON (recording). */
  private async enableGatewayBySearch(tab: Page) {
    const kind = ((process.env.MEMBERSHIP_GATEWAY || process.env.PRODUCT_GATEWAY || 'stripe').toLowerCase().match(/stripe|razorpay|cashfree|paddle/) || ['stripe'])[0] as 'stripe' | 'razorpay' | 'cashfree' | 'paddle';
    const search = tab.getByRole('textbox', { name: /Search gateways by name/i }).first();
    if (!(await search.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false))) {
      const menu = tab.getByRole('button', { name: 'Payment & Pricing', exact: true });
      if (await menu.isVisible().catch(() => false)) { await menu.click(); await tab.waitForTimeout(1500); }
    }
    if (!(await search.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false))) { Logger.info('MEMBERSHIP', 'No "Search gateways" box (older screen) - gateways left as they are'); return; }
    // the account name saved in Settings, on both profiles (an account can have many Stripe accounts - never guess one);
    // no name saved: the gateway kind, on the User account only. Not found -> you pick it.
    const saved = gatewayAccountName(kind);
    const terms = saved ? [saved] : isTestAccount() ? [] : [kind];
    let account = '', name = tab.getByText('__none__');
    for (const t of terms) {
      await search.fill(t); await search.press('Enter'); await tab.waitForTimeout(1500);
      const exact = tab.getByText(t, { exact: true }).last();
      if (await exact.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) { account = t; name = exact; break; }
      if (isTestAccount() || saved) continue; // no partial matches for a saved account name
      const anyRow = tab.getByText(new RegExp(t, 'i')).last();
      if (await anyRow.isVisible().catch(() => false)) { account = t; name = anyRow; break; }
    }
    if (!account) {
      const label = kind[0].toUpperCase() + kind.slice(1);
      const why = terms.length ? `No ${label} gateway named "${terms[0]}" here.` : `No ${label} account name is set in Settings -> Product setup -> Gateway accounts.`;
      Logger.warn('MEMBERSHIP', `${why} - waiting for you to pick one`);
      if (!(await waitForManualStep(tab, `Pick the ${label} gateway`, `${why} In Payment & Pricing, search for the ${label} account you want and switch it ON, then press Continue.`))) {
        throw new Error(`${why} No gateway was picked.`);
      }
      return;
    }
    const row = name.locator('xpath=ancestor::*[.//*[@role="switch"] or .//span/*[contains(@class,"relative")]][1]');
    const sw = row.getByRole('switch').first();
    const isOn = async () => (await sw.count()) ? (await sw.getAttribute('aria-checked').catch(() => null)) === 'true' : !/inactive/i.test((await row.innerText().catch(() => '')) || '');
    for (let a = 0; a < 3 && !(await isOn()); a++) {
      if (await sw.count()) await sw.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:1828 click { timeout: 8000 }'));
      else await row.locator('span > .relative').first().click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:1829 click { timeout: 8000 }')); // the switch from the recording
      await tab.waitForTimeout(1500);
    }
    if (!(await isOn()) && !(await waitForManualStep(tab, `Switch on "${account}"`, `In Payment & Pricing, switch "${account}" ON. The run carries on by itself.`, isOn))) {
      throw new Error(`Could not switch the membership gateway "${account}" ON.`);
    }
    Logger.info('MEMBERSHIP', `Gateway ON: "${account}" (${kind})`);
  }

  private async selectGateway(tab: Page, gatewayName: string) {
    // gateways are listed by ACCOUNT name (e.g. "atul_testing stripe"): the name saved in Settings -> Product setup -> Gateway
    // accounts wins on BOTH profiles (an account can have several Stripe accounts, e.g. Niraj's - never "the first Stripe")
    const kind = (gatewayName.toLowerCase().match(/stripe|razorpay|cashfree|paddle/) || [''])[0] as 'stripe' | 'razorpay' | 'cashfree' | 'paddle' | '';
    const savedName = kind ? gatewayAccountName(kind) : '';
    if (savedName) gatewayName = savedName;
    const name = savedName ? new RegExp(`(^|\\s)${esc(savedName)}(\\s|$)`, 'i') : new RegExp(esc(gatewayName), 'i');
    // already chosen (e.g. the trigger / a chip shows it)? then nothing to do
    const chosen = tab.locator('[class*="chip" i], [class*="tag" i], [class*="selected" i]').filter({ hasText: name }).first();
    if (await chosen.isVisible().catch(() => false)) { Logger.info('MEMBERSHIP', `Gateway already selected: ${gatewayName}`); return; }
    const trigger = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.selectGatewaysBtn });
    let option: import('@playwright/test').Locator | null = null;
    for (let attempt = 1; attempt <= 3 && !option; attempt++) {
      if (!(await trigger.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false))) break;
      await trigger.click().catch(softFail('MembershipPage.ts:1852 click'));
      option = await this.waitForAny(tab.getByRole('button', { name }).or(tab.getByRole('option', { name })).or(tab.getByRole('checkbox', { name })), 10000);
      if (!option && /stripe/i.test(gatewayName) && !savedName && !isTestAccount()) { // no saved name, User account only - otherwise never a guess
        // the Stripe account may be listed by its own name (e.g. "Mukesh Test Account"): take the option that is not another gateway
        const others = /cashfree|razorpay|paypal|paddle|instamojo|payu|phonepe/i;
        const opts = tab.getByRole('option').or(tab.getByRole('checkbox')).or(tab.locator('[role="listbox"] li, [class*="option" i]'));
        const n = await opts.count().catch(() => 0);
        for (let i = 0; i < n && !option; i++) { const t = ((await opts.nth(i).innerText().catch(() => '')) || '').trim(); if (t && !others.test(t) && !/select|search/i.test(t)) { option = opts.nth(i); Logger.info('MEMBERSHIP', `Stripe account listed as "${t}"`); } }
      }
      if (!option) { Logger.warn('MEMBERSHIP', `Gateway "${gatewayName}" not in the list yet (attempt ${attempt}/3) - reopening`); await tab.keyboard.press('Escape').catch(() => {}); await tab.waitForTimeout(2500); }
    }
    if (!option) {
      await this.dumpDiagnostics(tab, 'gateway');
      // not in the list: ask you to pick it, instead of failing the whole run
      const ok = await waitForManualStep(tab, `Pick the "${gatewayName}" gateway`, `Open "Select payment gateways…" for this pricing and tick ${gatewayName} (or the Stripe account), then press Continue.`);
      if (!ok) throw new Error(`Payment gateway "${gatewayName}" did not appear in the gateways dropdown.`);
      return;
    }
    await option.click({ timeout: 8000 });
    await this.closeOpenList(tab, 'gateway list');
    Logger.info('MEMBERSHIP', `Gateway: ${gatewayName}`);
  }

  /**
   * Closes an open dropdown list (owner, gateways): it puts an invisible full-screen layer (.fixed.inset-0.z-[80]) behind
   * itself, and while that layer is there it blocks every button - e.g. "Create Community". The layer is clicked at its
   * top-left corner: its middle is usually under the open list, so a centre click landed on a list row and the list
   * stayed open (a confirmed stuck run). Checks the layer is really gone; Escape as a last resort.
   */
  /**
   * Course-linked community: "Select a course product" (older form) or "Course products" -> "Select course products"
   * (a multi-select): open it, tick the course by its exact name, close the list, then check the field shows it.
   */
  private async pickCourseProduct(tab: Page, courseName: string): Promise<void> {
    const PH = /select\s+(a\s+)?course\s+products?/i;
    const modal = tab.getByRole('dialog').filter({ hasText: /community/i }).last();
    const scope = (await seen(modal, 2000)) ? modal : tab.locator('body');
    const opener = scope.getByRole('button', { name: PH })
      .or(scope.getByRole('combobox', { name: PH }))
      .or(scope.getByRole('combobox').filter({ hasText: PH }))
      .or(scope.locator('[aria-haspopup], [role="button"], button, div[class*="select" i]').filter({ hasText: PH }))
      .or(scope.getByPlaceholder(PH)).first();
    const nameRe = new RegExp(`^\\s*${esc(courseName)}\\s*$`, 'i');
    const containsRe = new RegExp(esc(courseName), 'i');
    // the course in the open list (in the pop-up or its dropdown portal) - most specific first; a button with the name
    // comes last because the field itself shows the course name once it is picked
    const choices = () => [
      tab.getByRole('option', { name: containsRe }),
      tab.getByRole('menuitemcheckbox', { name: containsRe }),
      scope.getByRole('checkbox', { name: containsRe }),
      scope.locator('li, label, [role="option"], [class*="option" i]').filter({ hasText: nameRe }),
      scope.getByRole('button', { name: nameRe }),
    ];
    const option = () => choices().reduce((a, b) => a.or(b));
    /** Clicks the first VISIBLE course entry, looked up fresh (a list that re-renders never leaves a stale target). */
    const clickCourse = async () => {
      for (const loc of choices()) {
        const vis = await this.visibleOf(loc, 5);
        if (!vis.length) continue;
        await vis[0].click({ timeout: 5000 }).catch(() => vis[0].click({ force: true, timeout: 3000 }));
        return true;
      }
      return false;
    };
    // is the course already shown in the field (picked)?
    const picked = async () => (await scope.getByText(containsRe).count().catch(() => 0)) > 0 && !(await option().first().isVisible().catch(() => false));

    let done = false;
    for (let attempt = 1; attempt <= 3 && !done; attempt++) {
      if (!(await seen(opener, attempt === 1 ? 15000 : 5000))) break;
      await opener.scrollIntoViewIfNeeded().catch(() => {});
      await opener.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:1923 click { timeout: 8000 }'));
      const opt = await this.waitForAny(option(), 8000);
      if (!opt) { Logger.warn('MEMBERSHIP', `"${courseName}" is not in the course list yet (try ${attempt}/3)`); await this.closeOpenList(tab, 'course products'); await tab.waitForTimeout(2000); continue; }
      // no typing in any search box: the page's own "Search by Community Name" sits behind the pop-up and closes the list
      if (!(await clickCourse())) { Logger.warn('MEMBERSHIP', `The course list closed before "${courseName}" could be clicked (try ${attempt}/3)`); continue; }
      await tab.waitForTimeout(700);
      await this.closeOpenList(tab, 'course products');
      // a multi-select without a screen layer stays open: click its heading so it closes and cannot cover "Create Community"
      if (await option().first().isVisible().catch(() => false)) {
        await scope.getByText(/^\s*Course products?\s*$/i).first().click({ timeout: 3000 }).catch(softFail('MembershipPage.ts:1932 click { timeout: 3000 }'));
        await tab.waitForTimeout(500);
      }
      done =(await scope.getByText(containsRe).count().catch(() => 0)) > 0;
      if (!done) Logger.warn('MEMBERSHIP', `Clicked "${courseName}" but the field does not show it (try ${attempt}/3)`);
    }
    if (!done && !(await picked())) {
      await this.dumpDiagnostics(tab, 'community-course-product');
      const ok = await waitForManualStep(tab, `Pick the course "${courseName}"`, `In "Create Community" -> "Course products", select "${courseName}". The run carries on by itself.`,
        async () => (await scope.getByText(containsRe).count().catch(() => 0)) > 0);
      if (!ok) throw new Error(`Course "${courseName}" could not be selected in "Course products".`);
    }
    Logger.info('MEMBERSHIP', `Linked to course: ${courseName}`);
  }

  private async closeOpenList(tab: Page, what: string): Promise<void> {
    const layer = tab.locator(MEMBERSHIP_SELECTORS.backdropDismiss).first();
    for (let i = 0; i < 3; i++) {
      if (!(await layer.isVisible().catch(() => false))) return;
      await layer.click({ position: { x: 4, y: 4 }, force: true, timeout: 3000 }).catch(softFail('MembershipPage.ts:1951 click { position: { x: 4, y: 4 }, force: true,'));
      if (await layer.waitFor({ state: 'hidden', timeout: 1500 }).then(() => true).catch(() => false)) return;
      await tab.keyboard.press('Escape').catch(() => {});
      await tab.waitForTimeout(500);
    }
    if (await layer.isVisible().catch(() => false)) Logger.warn('MEMBERSHIP', `The ${what} did not close - its screen layer may block the next click`);
  }

  /** Opens the course so its curriculum ("Add Module") is on screen. */
  private async openCourse(tab: Page, courseName: string) {
    const addModule = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.addModuleBtn }).first();
    const ready = () => addModule.isVisible().catch(() => false);

    if (!(await ready()) && courseName) {
      const nameRe = new RegExp(courseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const cardLoc = () => tab.getByRole('link', { name: nameRe }).or(tab.getByRole('button', { name: nameRe })).or(tab.getByText(courseName, { exact: true }));
      let card = await this.waitForAny(cardLoc(), 15000);
      if (!card && this.homeUrl) {
        // a just-created course can take a while to show on the project page: load it again once
        Logger.info('MEMBERSHIP', `Course "${courseName}" not on the project page yet - reloading it`);
        await tab.goto(this.homeUrl, { timeout: 45000 }).catch(softFail('MembershipPage.ts:1971 goto this.homeUrl, { timeout: 45000 }'));
        card = await this.waitForAny(cardLoc(), 20000);
      }
      if (card) {
        Logger.info('MEMBERSHIP', `Opening course "${courseName}"`);
        await card.click({ timeout: 8000 });
        await tab.waitForTimeout(2500);
      }
    }

    // the course card's own button reads e.g. "USD 9.90/wk Edit course Open" (recording) - then a plain "Edit course"
    for (const name of [/Edit course.*\bOpen\b/i, /^\s*Open\s*$/i, /Edit course/i]) {
      if (await ready()) break;
      const btn = tab.getByRole('button', { name }).first();
      if (!(await seen(btn, 4000))) continue;
      Logger.info('MEMBERSHIP', `Opening the course with "${((await btn.innerText().catch(() => '')) || name.source).replace(/\s+/g, ' ').trim()}"`);
      await btn.click({ timeout: 8000 }).catch(softFail('MembershipPage.ts:1987 click { timeout: 8000 }'));
      if (await seen(addModule, 8000)) break;
    }

    if (!(await addModule.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false))) {
      await this.dumpDiagnostics(tab, 'open-course');
      throw new Error(`Could not open course "${courseName}" - "Add Module" never appeared.`);
    }
  }

  /**
   * Gets the lesson editor open for lesson #index:
   *   lesson 1 : click the module name -> "Edit lesson details" on the lesson it comes with
   *   lesson 2+: open the module if needed -> "Add lesson" -> "Edit lesson details" on the new lesson
   */
  private async openLessonEditor(tab: Page, moduleName: string, index: number) {
    const lessonNameBox = tab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.lessonNameInput });
    const editorOpen = () => lessonNameBox.isVisible().catch(() => false);
    const editLesson = tab
      .getByRole('button', { name: /edit\s*lesson/i })
      .or(tab.getByRole('link', { name: /edit\s*lesson/i }))
      .or(tab.getByText(/^\s*edit\s*lesson(\s*details)?\s*$/i));
    const addLessonBtn = tab.getByRole('button', { name: /add\s*(a\s*|new\s*)?lesson/i });
    const moduleHeader = tab
      .getByRole('button', { name: new RegExp(moduleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') })
      .or(tab.getByText(moduleName, { exact: true }));

    if (await editorOpen()) return;

    /** Clicks the module name until its lessons ("Edit lesson details") are showing. */
    const openModule = async (need: Locator) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if ((await this.visibleOf(need)).length) return true;
        const mod = await this.waitForAny(moduleHeader, 15000);
        if (!mod) break;
        Logger.info('MEMBERSHIP', `Clicking module "${moduleName}"`);
        await mod.click();
        if (await this.waitForAny(need, 8000)) return true; // opened
        // if that click collapsed it (was already open), the next loop clicks again
      }
      return (await this.visibleOf(need)).length > 0;
    };

    if (index === 0) {
      // Lesson 1: module name -> Edit lesson details
      if (!(await openModule(editLesson))) {
        // Module might come with no lesson yet - add one
        if (await openModule(addLessonBtn)) {
          await (await this.waitForAny(addLessonBtn, 5000))!.click();
          await tab.waitForTimeout(2000);
        }
      }
    } else {
      // Lesson 2+: Add lesson inside the module
      const before = (await this.visibleOf(editLesson, 50)).length;
      if (!(await openModule(addLessonBtn))) {
        await this.dumpDiagnostics(tab, `add-lesson-${index + 1}`);
        throw new Error(`Lesson ${index + 1}: could not find "Add lesson" after clicking module "${moduleName}".`);
      }
      const add = (await this.visibleOf(addLessonBtn)).pop()!;
      Logger.info('MEMBERSHIP', `Adding lesson ${index + 1}`);
      await add.click();
      // wait for the new lesson row to appear
      const end = Date.now() + 10000;
      while (Date.now() < end && !(await editorOpen()) && (await this.visibleOf(editLesson, 50)).length <= before) {
        await tab.waitForTimeout(400);
      }
      if (!(await editorOpen())) await openModule(editLesson);
    }

    if (!(await editorOpen())) {
      const rows = await this.visibleOf(editLesson, 50);
      if (rows.length) {
        const target = index === 0 ? rows[0] : rows[rows.length - 1]; // newest lesson is last
        Logger.info('MEMBERSHIP', `Clicking "Edit lesson details" (lesson ${index + 1})`);
        await target.click();
      } else {
        // Older layout: the lesson row itself opens the editor
        const legacy = await this.waitForAny(tab.getByRole('button', { name: /Lesson Title|Untitled lesson|New lesson/i }), 5000);
        if (legacy) await legacy.click();
      }
    }

    if (!(await lessonNameBox.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false))) {
      await this.dumpDiagnostics(tab, `lesson-editor-${index + 1}`);
      throw new Error(`Lesson ${index + 1}: the lesson editor did not open after "Edit lesson details".`);
    }
  }

  /** Choose -> YouTube -> paste URL -> Search -> WAIT for the video to load -> click it -> Save video. */
  private async attachYoutubeVideo(tab: Page, youtubeUrl: string) {
    await tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.chooseVideoBtn }).first().click();
    await tab.waitForTimeout(1000);
    const ytTab = tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.youtubeTabBtn });
    await ytTab.waitFor({ state: 'visible', timeout: 15000 });
    await ytTab.click();
    await tab.waitForTimeout(1000);

    const urlInput = tab.getByRole('textbox', { name: MEMBERSHIP_SELECTORS.youtubeUrlInput });
    await urlInput.waitFor({ state: 'visible', timeout: 15000 });
    await urlInput.fill(youtubeUrl);
    await tab.waitForTimeout(500);
    await tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.searchVideoBtn }).click();

    // Wait for the searched video to load (thumbnail / preview), then click it
    Logger.info('MEMBERSHIP', 'Waiting for the YouTube video to load...');
    const videoResult = await this.waitForAny(
      tab.locator('img[src*="ytimg"], img[src*="youtube"], iframe[src*="youtube"], [data-video-id], video'),
      45000
    );
    if (videoResult) {
      await tab.waitForTimeout(1500); // let the thumbnail finish rendering
      await videoResult.scrollIntoViewIfNeeded().catch(() => {});
      await videoResult.click({ timeout: 10000 }).catch(async () => {
        // an iframe/preview can swallow clicks - click its container instead
        await videoResult.locator('xpath=..').click({ timeout: 10000 }).catch(softFail('MembershipPage.ts:2102 click { timeout: 10000 }'));
      });
      Logger.info('MEMBERSHIP', 'Clicked the loaded video.');
      await tab.waitForTimeout(1000);
    } else {
      Logger.info('MEMBERSHIP', 'No video thumbnail detected after 45s - trying "Save video" directly.');
    }

    const saveVideo = tab.getByRole('button', { name: new RegExp(MEMBERSHIP_SELECTORS.saveVideoBtn, 'i') });
    const canSave = await saveVideo.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false);
    if (!canSave) {
      await this.dumpDiagnostics(tab, 'save-video');
      throw new Error(`"Save video" did not appear after loading ${youtubeUrl}.`);
    }
    const end = Date.now() + 15000;
    while (!(await saveVideo.isEnabled().catch(() => false)) && Date.now() < end) await tab.waitForTimeout(500);
    await saveVideo.click();
    await tab.waitForTimeout(1500);
  }

  /** Screenshot + visible button list, so a failing step can be fixed quickly. */
  private async dumpDiagnostics(tab: Page, tag: string) {
    try {
      const dir = path.join(__dirname, '../test-results');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `membership-${tag.replace(/[^a-z0-9-]/gi, '_')}-${Date.now()}.png`);
      await tab.screenshot({ path: file, fullPage: true });
      console.log(`>>> [DIAGNOSTIC] Screenshot saved: ${file}`);
      const labels = await tab.evaluate(() =>
        Array.from(document.querySelectorAll('button, a, [role="button"], [role="combobox"], [role="option"]'))
          .filter((el) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; })
          .map((el) => (el.textContent || (el as HTMLElement).getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
          .filter((t) => t.length > 0 && t.length < 80)
      );
      console.log(`>>> [DIAGNOSTIC] URL: ${tab.url()}`);
      console.log('>>> [DIAGNOSTIC] Visible buttons/links:\n  - ' + [...new Set(labels)].join('\n  - '));
    } catch (e) {
      console.log('>>> [DIAGNOSTIC] Could not capture diagnostics:', e);
    }
  }
}
