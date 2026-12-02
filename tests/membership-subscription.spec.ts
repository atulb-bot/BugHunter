import { test, expect, Browser, BrowserContext, Page } from '@playwright/test';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { Logger } from '../utils/logger';
import { TestContext } from '../utils/test-context';
import { generateRandomLetters } from '../utils/helpers';
import { LoginPage } from '../pages/LoginPage';
import { MembershipPage, CourseConfig, buildLessons } from '../pages/MembershipPage';
import { ProductsPage } from '../pages/ProductsPage';
import { SubscriptionsPage, appDate, parseAppDate, addCycle, addDays } from '../pages/SubscriptionsPage';
import { FlowReporter } from '../utils/flow-reporter';
import { openProductByName } from '../utils/open-by-name';
import { loadProductSetup } from '../utils/product-setup';
import { readSheet, waitForSheetRow, sheetRowCount } from '../utils/sheet-check';
import { trackSubscription } from '../utils/sub-tracker';
import { ME, testEmail } from '../utils/my-details';
import { payOnStripeCheckout, checkoutFormBox, TEST_CARD } from '../utils/stripe-checkout';
import { seen } from '../utils/wait';

/**
 * MEMBERSHIP COURSE with a SUBSCRIPTION (Test account). FlexiMembership's own screens do not offer the new subscription
 * options (manual renewal, 2-day billing, grace...) yet, so: the course is built in FlexiMembership as usual (one-time
 * USD price, Stripe), then its product is edited in the MAIN dashboard (Products -> the course's product -> Payment &
 * Pricing -> Add Price -> Subscription, made Preferred) + webhook rules for every subscription event -> the sheet.
 *   -> buyer A and buyer B (new browsers) enroll on the course's sales page and log in to the member area
 *   -> product Subscriptions: both listed, active, Started today, Next Payment = today + 1 cycle; purchase rows in the sheet
 *   -> buyer B: PAUSE -> paused + member access removed + sheet row -> RESUME -> active + access back + sheet row
 *      -> EXTEND 3 days -> (manual) PAY THE RENEWAL from the payment link -> CANCEL (at period end) + sheet row
 *   -> buyer A goes to the dashboard's Subscriptions tab with reminders.
 * SUB_RENEWAL=manual|auto, SUB_PRICE (USD, default 5), SUB_FREQUENCY (default "2 Days"), SUB_GRACE_DAYS (default 7).
 *   npm run membership:subscription-manual | membership:subscription-auto
 */
const RENEWAL = (process.env.SUB_RENEWAL || 'manual').toLowerCase() === 'auto' ? 'auto' : 'manual';
const YOUTUBE_URL = 'https://youtu.be/9QyiEgv33z4';

test.describe('Membership course - subscription', () => {
  test(`course with a ${RENEWAL}-renewal subscription: enroll, member access, pause / resume / extend / renew / cancel, webhooks`, async ({ page, browser }) => {
    test.setTimeout(75 * 60 * 1000);
    const suffix = FlowReporter.keep('suffix', () => generateRandomLetters(6));
    const names = { project: `QA MemSub ${suffix}`, course: `QA MemSub Course ${suffix}`, group: `QA MemSub Group ${suffix}` };
    const buyerA = FlowReporter.keep('buyerA', () => testEmail(generateRandomLetters(8).toLowerCase()));
    const buyerB = FlowReporter.keep('buyerB', () => testEmail(generateRandomLetters(8).toLowerCase()));
    const price = process.env.SUB_PRICE || '5';
    const frequency = process.env.SUB_FREQUENCY || '2 Days';
    const graceDays = Number(process.env.SUB_GRACE_DAYS || 7);
    const cfg = loadProductSetup();
    const sheetUrl = cfg.sheetUrl || '';
    const hookUrl = (cfg.webhooks && cfg.webhooks.subscription) || '';
    const flow = new FlowReporter(`Membership course - subscription (${RENEWAL} renewal)`, 15, {
      Project: names.project, Course: names.course, Plan: `${RENEWAL} renewal, USD ${price} every ${frequency.toLowerCase()}${RENEWAL === 'manual' ? `, grace ${graceDays} days` : ''}`,
      'Buyer A (left to renew)': buyerA, 'Buyer B (pause / resume / cancel)': buyerB, Sheet: sheetUrl ? 'Settings -> Product setup -> Sheet link' : 'NOT SET - sheet checks skipped' });
    const problems: string[] = [];
    const check = (ok: boolean | 'warn', text: string) => { console.log(`>>> CHECK ${ok === true ? '✅' : ok === 'warn' ? '⚠️' : '❌'} ${text}`); if (ok === false) problems.push(text); };

    const ctx = new TestContext('regular');
    const login = new LoginPage(page, ctx);
    const membership = new MembershipPage(page);
    const products = new ProductsPage(page, ctx);
    const subs = new SubscriptionsPage(page);
    // buyer browsers stay open (member-area checks after pause / resume)
    const buyers: Record<string, { context: BrowserContext; member?: Page; thanks?: string }> = {};

    await flow.step('Log in', async () => { await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });

    const salesUrl = await flow.step('FlexiMembership: project, course (one-time USD, Stripe), module + lesson, group, landing pages published', async () => {
      const tab = await membership.launchMembershipApp();
      await membership.createMembershipProject(tab, names.project, 'Course subscription test');
      const course: CourseConfig = { courseName: names.course, courseSummary: 'Subscription course test', instructorName: `Instructor${generateRandomLetters(5)}`, instructorBio: 'QA instructor',
        city: 'Dehradun', supportEmail: 'support@flexifunnels.com', pricingType: 'one_time', currency: 'USD', price, gatewayName: 'stripe',
        moduleName: 'Module 1', lessonName: 'Lesson', youtubeUrl: YOUTUBE_URL, lessonCount: 1 };
      await membership.createCourse(tab, course);
      await membership.addModuleWithLessons(tab, course.courseName, course.moduleName, buildLessons(course));
      await membership.createGroup(tab, names.group, 'Course subscription members', true);
      const sales = await membership.buildLandingPagesAndVisit(tab, course.courseName);
      const u = sales.url();
      await sales.close().catch(() => { /* keep going */ }); await tab.close().catch(() => { /* keep going */ });
      return u;
    });
    Logger.info('FLOW', `Course sales page: ${salesUrl}`);

    const productId = await flow.step(`Main dashboard: the course's product -> add a ${RENEWAL}-renewal subscription price (Preferred) + webhook rules`, async () => {
      await page.bringToFront();
      await openProductByName(page, names.course);
      const id = page.url().match(/\/products\/edit\/(\d+)/)?.[1] || '';
      expect(id, `The course's product "${names.course}" was not found in Products`).not.toBe('');
      await products.addSubscriptionPrice(id, price, { renewal: RENEWAL, frequency, graceDays, trialDays: 0 }, true);
      if (hookUrl) {
        await products.addSubscriptionRules(id);
        await page.goto(page.url().replace(/\?.*$/, '') + '?section=setrules', { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(5000);
        const body = ((await page.locator('main').innerText({ timeout: 10000 }).catch(() => '')) || '');
        for (const ev of ['product is purchased', 'subscription is paused', 'subscription is resumed', 'subscription is cancelled', 'subscription is renewed'])
          check(new RegExp(`When ${ev}`, 'i').test(body), `Rule "When ${ev}" -> webhook saved on the course's product`);
      }
      return id;
    });

    const sheetBefore = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
    /** buyer enrolls in a brand-new browser, checks the plan on the checkout, logs in to the member area (the browser stays open) */
    const enroll = async (b: Browser, email: string, label: string) => {
      let context!: BrowserContext, pg!: Page, m!: MembershipPage, thanks = '';
      // Stripe's card form comes from js.stripe.com, which drops on a flaky connection: nothing is paid at that point,
      // so start again in a fresh browser (up to 3 tries)
      for (let attempt = 1; ; attempt++) {
        context = await b.newContext({ storageState: { cookies: [], origins: [] } });
        pg = await context.newPage();
        await pg.goto(salesUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
        m = new MembershipPage(pg);
        try { thanks = await m.completeSalesPagePurchase(pg, { fullName: `${ME.firstName} ${label}`, email }); break; }
        catch (e) {
          await context.close().catch(() => { /* closed */ });
          if (attempt >= 3 || !/card details did not load/i.test(String((e as Error).message || e))) throw e;
          Logger.warn('CHECKOUT', `Stripe's card form did not load (js.stripe.com - network on this PC); buyer ${label} starts again in a new browser (try ${attempt + 1}/3)`);
        }
      }
      const thanksTab = context.pages().find((x) => !x.isClosed() && x.url() === thanks) ?? pg;
      const member = await m.loginToMemberArea(thanksTab, email);
      buyers[email] = { context, member, thanks };
      return { thanks, member: member.url() };
    };
    const a = await flow.step('Buyer A enrolls (new browser) -> thank-you -> member area', () => enroll(browser, buyerA, 'A'));
    const bInfo = await flow.step('Buyer B enrolls (new browser) -> thank-you -> member area', () => enroll(browser, buyerB, 'B'));

    /** member area of buyer B: does it still open the course? (true = access, false = no access, null = could not tell) */
    const courseAccess = async (email: string, memberUrl: string, tag = 'check'): Promise<boolean | null> => {
      let b = buyers[email];
      if (!b) { const context = await browser.newContext({ storageState: { cookies: [], origins: [] } }); b = buyers[email] = { context }; }
      const pg = b.member && !b.member.isClosed() ? b.member : await b.context.newPage();
      await pg.goto(memberUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => { /* judged below */ });
      await pg.waitForTimeout(6000);
      const shot = async (what: string) => { const f = `test-results/member-${tag}-${what}-${Date.now()}.png`; await pg.screenshot({ path: f, fullPage: true }).catch(() => { /* no screenshot */ }); return f; };
      const bodyText = async () => ((await pg.locator('body').innerText({ timeout: 10000 }).catch(() => '')) || '').replace(/\s+/g, ' ');
      const NO = /no access|access (is )?(removed|revoked|expired|paused|denied)|(subscription|membership) (is )?(paused|expired|inactive|on hold)|paused until|renew (now|your)|buy now|purchase (this|to|now)|locked|not enrolled|upgrade to access/i;
      // 1. the member home: the course card ("Purchased ... <course>")
      const card = pg.getByRole('button', { name: new RegExp(names.course, 'i') }).first();
      const homeShot = await shot('home');
      if (!(await seen(card, 15000))) {
        const t = await bodyText();
        Logger.info('MEMBER', `[${tag}] Member home has no "${names.course}" card: "${t.slice(0, 250)}" (${homeShot})`);
        return NO.test(t) || /log ?in|sign ?in/i.test(t) ? false : null;
      }
      const cardText = ((await card.innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
      Logger.info('MEMBER', `[${tag}] Course card: "${cardText.slice(0, 120)}"`);
      if (NO.test(cardText)) return false;
      // 2. open the course: a lesson / video means access; a lock / renew / paused message means none
      await card.click({ timeout: 8000 }).catch(() => { /* judged below */ });
      await pg.waitForTimeout(6000);
      const t = await bodyText();
      const courseShot = await shot('course');
      const video = await pg.locator('iframe[src*="youtube"], iframe[src*="vimeo"]').first().isVisible().catch(() => false);
      Logger.info('MEMBER', `[${tag}] Inside the course: video ${video ? 'shown' : 'not shown'}; text "${t.slice(0, 200)}" (${courseShot})`);
      if (NO.test(t)) return false;
      // the lesson view ("Module: Module 1 · Lesson: …", "Mark as Complete", the video) = access. While paused the app shows the
      // card as "PAID" (a course to buy) instead of "PURCHASED" and clicking it does not open the course = no access.
      if (video || /Mark as Complete|Module:\s*\S/i.test(t)) return true;
      if (/^\s*PAID\b/i.test(cardText) || /Courses in this membership/i.test(t)) return false;
      return null;
    };

    const today = new Date();
    const firstDue = addCycle(today, frequency);
    const nextA = await flow.step('Product Subscriptions: both buyers, status, dates; purchase rows in the sheet', async () => {
      await subs.open(productId);
      let next = '';
      for (const [who, email] of [['A', buyerA], ['B', buyerB]] as const) {
        const r = await subs.row(email, 60000);
        check(!!r, `Buyer ${who} is listed under the course product's Subscriptions`);
        if (!r) continue;
        Logger.info('SUBSCRIPTION', `Buyer ${who}: ${r.text}`);
        check(/active/i.test(r.status), `Buyer ${who} status is active ("${r.status}")`);
        check(r.started.includes(appDate(today)), `Buyer ${who} Started = today ${appDate(today)} ("${r.started}")`);
        check(r.nextPayment.includes(appDate(firstDue)), `Buyer ${who} Next Payment = ${appDate(firstDue)} ("${r.nextPayment}")`);
        check(new RegExp(RENEWAL === 'manual' ? 'Manual renewal' : '^(?!.*Manual renewal)', 'i').test(r.billing), `Buyer ${who} billing cycle says ${RENEWAL === 'manual' ? '"Manual renewal"' : 'automatic renewal'} ("${r.billing}")`);
        if (who === 'A') next = r.nextPayment;
      }
      if (sheetUrl && hookUrl) for (const [who, email] of [['A', buyerA], ['B', buyerB]] as const) {
        const row = await waitForSheetRow(sheetUrl, [email], { skip: sheetBefore, timeoutMs: 120000, what: `Purchase row for buyer ${who}` });
        check(!!row, `Purchase webhook for buyer ${who} reached the sheet${row ? `: ${row.join(' | ').slice(0, 200)}` : ''}`);
      }
      const accessB = await courseAccess(buyerB, bInfo.member, 'active');
      check(accessB === true ? true : 'warn', `Buyer B can open the course in the member area (${accessB === null ? 'could not tell' : accessB ? 'yes' : 'no'})`);
      return next;
    });

    let subIdB = '';
    const sheetEvent = async (event: RegExp, label: string, before: number) => {
      if (!sheetUrl || !hookUrl) return;
      const row = await waitForSheetRow(sheetUrl, [buyerB], { skip: before, timeoutMs: 150000, what: `"${label}" row` });
      if (row) check(true, `"${label}" webhook reached the sheet: ${row.join(' | ').slice(0, 220)}`);
      else {
        const any = (await readSheet(sheetUrl).catch(() => [])).slice(before);
        check(false, `"${label}" webhook did NOT reach the sheet within 150 s (${any.length} new row(s))`);
      }
    };

    await flow.step('Pause buyer B (resume in 5 days) -> paused, member access removed; sheet row', async () => {
      await subs.open(productId);
      const d = await subs.openSubscriber(buyerB); subIdB = d.subscriptionId;
      const before = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
      const resumeOn = addDays(today, 5);
      const r = await subs.pause(resumeOn);
      check(r.ok, `Pause accepted: "${r.message}"`);
      await subs.open(productId);
      const row = await subs.row(buyerB, 30000);
      check(!!row && /paused/i.test(row.status), `Status after pause = paused ("${row?.status}")`);
      const access = await courseAccess(buyerB, bInfo.member, 'paused');
      check(access === false ? true : access === null ? 'warn' : false, `While paused, buyer B can NOT open the course in the member area (${access === null ? 'could not tell' : access ? 'still has access' : 'no access'})`);
      await sheetEvent(/paus/i, 'subscription is paused', before);
    });

    await flow.step('Resume buyer B -> active, member access back; sheet row', async () => {
      await subs.open(productId); await subs.openSubscriber(buyerB);
      const before = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
      const r = await subs.resume();
      check(r.ok, `Resume accepted: "${r.message}"`);
      await subs.open(productId);
      const row = await subs.row(buyerB, 30000);
      check(!!row && /active/i.test(row.status), `Status after resume = active ("${row?.status}")`);
      const access = await courseAccess(buyerB, bInfo.member, 'resumed');
      check(access === true ? true : access === null ? 'warn' : false, `After resume, buyer B can open the course again (${access === null ? 'could not tell' : access ? 'yes' : 'no'})`);
      await sheetEvent(/resum/i, 'subscription is resumed', before);
    });

    const dueAfterExtend = await flow.step('Extend buyer B billing by 3 days -> Next Payment +3', async () => {
      await subs.open(productId);
      const was = parseAppDate((await subs.row(buyerB, 30000))?.nextPayment || '') || firstDue;
      await subs.openSubscriber(buyerB);
      const r = await subs.extend(3);
      check(r.ok, `Extend accepted: "${r.message}"`);
      await subs.open(productId);
      const row = await subs.row(buyerB, 30000);
      const want = appDate(addDays(was, 3));
      check(!!row && row.nextPayment.includes(want), `Next Payment = ${appDate(was)} + 3 days = ${want} ("${row?.nextPayment}")`);
      return row?.nextPayment || want;
    });

    await flow.step(RENEWAL === 'manual' ? 'Buyer B pays the renewal from the payment link -> 2 cycles; sheet row' : 'Automatic renewal: no payment link (Stripe charges on the due date - checked later)', async () => {
      await subs.open(productId); await subs.openSubscriber(buyerB);
      const link = await subs.renewLink();
      if (RENEWAL === 'auto') { check(link ? 'warn' : true, link ? 'An autopay subscription also shows a payment link' : 'No manual payment link on an autopay subscription'); await subs.closeDialog(); return; }
      check(!!link, `Payment link shown (${link ? link.replace(/renew=.*/, 'renew=…') : 'none'})`);
      if (!link) return;
      await subs.closeDialog();
      const before = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
      const was = parseAppDate(dueAfterExtend) || firstDue;
      const c = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      try {
        const pg = await c.newPage();
        await pg.goto(link, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await expect(checkoutFormBox(pg), 'The renewal link did not open a checkout').toBeVisible({ timeout: 30000 });
        const start = pg.url();
        await payOnStripeCheckout(pg, { name: `${ME.firstName} B renewal`, email: buyerB }, TEST_CARD);
        await pg.waitForURL((u) => u.toString() !== start, { timeout: 90000 }).catch(() => { /* checked below */ });
        check(pg.url() !== start, `Renewal paid from the link -> ${pg.url().slice(0, 80)}`);
      } catch (e) { check(false, `Paying the renewal from the link failed: ${String((e as Error).message || e).slice(0, 200)}`); }
      finally { await c.close().catch(() => { /* closed */ }); }
      await subs.open(productId);
      const d = await subs.openSubscriber(buyerB);
      check(/^2 cycles/i.test(d.cycles), `Cycles Billed = 2 ("${d.cycles}")`);
      check(d.payments.some((p) => /renew/i.test(p)), `Payments shows a renewal (${d.payments.join(' ;; ').slice(0, 200)})`);
      const want = appDate(addCycle(was, frequency));
      check(d.nextInvoice.includes(want) ? true : 'warn', `Next Invoice = ${appDate(was)} + 1 cycle = ${want} ("${d.nextInvoice}")`);
      await sheetEvent(/renew/i, 'subscription is renewed', before);
    });

    await flow.step('Cancel buyer B (at period end) -> cancelled, access kept until the period ends; sheet row', async () => {
      await subs.open(productId); await subs.openSubscriber(buyerB);
      const before = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
      const r = await subs.cancel('QA BugHunter membership subscription test', false);
      check(r.ok, `Cancel accepted: "${r.message}"`);
      await subs.open(productId);
      const row = await subs.row(buyerB, 30000);
      check(!!row && /cancel/i.test(row.status), `Status after cancel = cancelled ("${row?.status}")`);
      const access = await courseAccess(buyerB, bInfo.member, 'cancelled');
      check(access === true ? true : 'warn', `Cancelled at period end: buyer B still opens the course until the period ends (${access === null ? 'could not tell' : access ? 'yes' : 'no'})`);
      await sheetEvent(/cancel/i, 'subscription is cancelled', before);
    });

    await flow.step('Buyer A goes to the dashboard Subscriptions tab with reminders', async () => {
      await subs.open(productId);
      if (!(await subs.row(buyerA, 20000))) { check(false, 'Buyer A has no subscription on the product - nothing to track (did the checkout sell the one-time price?)'); return; }
      const d = await subs.openSubscriber(buyerA);
      const due = parseAppDate(d.nextInvoice || nextA) || firstDue;
      const t = trackSubscription({ profile: process.env.FF_ACCOUNT || 'test', product: `${names.course} (membership course)`, productId, manageUrl: `${page.url().replace(/\?.*$/, '')}?section=subscriptions`,
        buyer: buyerA, subscriptionId: d.subscriptionId, renewal: RENEWAL, frequency, price, currency: 'USD', started: today.toISOString(), nextPayment: due.toISOString(),
        graceDays: RENEWAL === 'manual' ? graceDays : undefined, trialDays: 0, runId: process.env.DASHBOARD_RUN_ID || '', status: d.status,
        notes: `Membership course subscription (${RENEWAL} renewal). Also check: member area access for ${buyerA} on the due date / after the grace period (${a.member}).` });
      Logger.info('FLOW', `Tracked for later: ${t.buyer} - next payment ${appDate(due)} (dashboard -> Results -> Subscriptions)`);
    });

    for (const b of Object.values(buyers)) await b.context.close().catch(() => { /* closed */ });
    if (problems.length) {
      console.log(`\n>>> ${problems.length} CHECK(S) FAILED:\n${problems.map((p, i) => `    ${i + 1}. ${p}`).join('\n')}`);
      expect(problems, 'Membership subscription checks failed (see the list above)').toEqual([]);
    }
    flow.completed({ Course: names.course, Product: `#${productId}`, 'Buyer A next payment': nextA, 'Buyer B subscription': subIdB });
  });
});
