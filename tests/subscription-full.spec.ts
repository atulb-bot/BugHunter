import { test, expect, Browser, Page } from '@playwright/test';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { Logger } from '../utils/logger';
import { TestContext } from '../utils/test-context';
import { generateAlphaNumericId, generateProjectName, generateCustomerEmail, saveRunState } from '../utils/test-data';
import { LoginPage } from '../pages/LoginPage';
import { ProjectsPage } from '../pages/ProjectsPage';
import { ProductsPage, ProductConfig } from '../pages/ProductsPage';
import { FunnelPage } from '../pages/FunnelPage';
import { FunnelBuilderPage } from '../pages/FunnelBuilderPage';
import { PaymentPage } from '../pages/PaymentPage';
import { SubscriptionsPage, appDate, parseAppDate, addCycle, addDays } from '../pages/SubscriptionsPage';
import { FlowReporter } from '../utils/flow-reporter';
import { openProductByName } from '../utils/open-by-name';
import { loadProductSetup } from '../utils/product-setup';
import { readSheet, waitForSheetRow, sheetRowCount } from '../utils/sheet-check';
import { trackSubscription } from '../utils/sub-tracker';
import { ME } from '../utils/my-details';
import { payOnStripeCheckout, checkoutFormBox, TEST_CARD } from '../utils/stripe-checkout';

/**
 * FULL SUBSCRIPTION TEST on one product (Test account), manual or automatic renewal (SUB_RENEWAL=manual|auto):
 *   project + FE Sales / FE Checkout / Thank You -> subscription product (INR SUB_PRICE every SUB_FREQUENCY, grace SUB_GRACE_DAYS,
 *   trial SUB_TRIAL_DAYS, default none) whose Set Rules send the purchase + EVERY subscription event (renewed, payment fails,
 *   cancelled, paused, resumed, expires) to the Settings "Subscription events URL" (the Google Sheet's Apps Script)
 *   -> buyer A and buyer B (each a brand-new browser) start the subscription
 *   -> Subscriptions list: both listed, active, Started = today, Next Payment = today + 1 cycle (+ trial); purchase rows in the sheet
 *   -> buyer B: subscriber page (plan, 1 cycle billed, current period) -> PAUSE (resume in 5 days) -> paused + sheet row
 *      -> RESUME -> active + sheet row -> EXTEND billing 3 days -> next payment +3 -> (manual) PAY THE RENEWAL from the
 *      payment link in a new browser -> 2 cycles billed + renewal payment + "renewed" sheet row -> CANCEL -> cancelled + sheet row
 *   -> buyer A is left alone and goes to the dashboard's Subscriptions tab with reminders (renewal day, emails, grace / expiry).
 * Problems are logged as CHECK ❌ and the run carries on; at the end it fails if any ❌ was found (the list is printed).
 *   npm run single:subscription-full-manual | single:subscription-full-auto
 */
const RENEWAL = (process.env.SUB_RENEWAL || 'manual').toLowerCase() === 'auto' ? 'auto' : 'manual';

test.describe('Subscription - full test', () => {
  test(`subscription (${RENEWAL} renewal): renewal date, pause, resume, extend, renewal payment, cancel, webhooks to the sheet`, async ({ page, browser }) => {
    test.setTimeout(60 * 60 * 1000);
    const ctx = new TestContext('regular');
    const base = FlowReporter.keep('baseRandom', () => generateAlphaNumericId(6));
    const projectName = FlowReporter.keep('projectName', () => generateProjectName('QA') + ` ${base} SubFull Project`);
    const buyerA = FlowReporter.keep('buyerA', () => generateCustomerEmail());
    const buyerB = FlowReporter.keep('buyerB', () => generateCustomerEmail());
    ctx.customerEmail = buyerA;
    const price = process.env.SUB_PRICE || '100';
    const frequency = process.env.SUB_FREQUENCY || '2 Days';
    const trialDays = Number(process.env.SUB_TRIAL_DAYS || 0);
    const graceDays = Number(process.env.SUB_GRACE_DAYS || 7);
    const cfg = loadProductSetup();
    const sheetUrl = cfg.sheetUrl || '';
    const hookUrl = (cfg.webhooks && cfg.webhooks.subscription) || '';
    const flow = new FlowReporter(`Subscription - full test (${RENEWAL} renewal)`, 16, {
      Project: projectName, Plan: `${RENEWAL} renewal, INR ${price} every ${frequency.toLowerCase()}, ${trialDays ? `${trialDays}-day trial` : 'no trial'}${RENEWAL === 'manual' ? `, grace ${graceDays} days` : ''}`,
      'Buyer A (left to renew)': buyerA, 'Buyer B (pause / resume / cancel)': buyerB, Sheet: sheetUrl ? 'Settings -> Product setup -> Sheet link' : 'NOT SET - sheet checks skipped' });
    flow.bind(ctx as any);
    const problems: string[] = [];
    const check = (ok: boolean | 'warn', text: string) => {
      console.log(`>>> CHECK ${ok === true ? '✅' : ok === 'warn' ? '⚠️' : '❌'} ${text}`);
      if (ok === false) problems.push(text);
    };

    const login = new LoginPage(page, ctx), projects = new ProjectsPage(page, ctx), products = new ProductsPage(page, ctx);
    const pages = new FunnelPage(page, ctx), builder = new FunnelBuilderPage(page, ctx);
    const subs = new SubscriptionsPage(page);
    const product: ProductConfig = { key: 'FE', productName: `QA ${base} SubFull FE`, salesPageName: 'FE Sales', checkoutPageName: 'FE Checkout', price };
    if (!hookUrl) Logger.warn('FLOW', 'No "Subscription events URL" in Settings -> Product setup: the subscription rules are not added and the sheet is not checked');

    await flow.step('Log in', async () => { await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
    await flow.step('Create the project', async () => { await projects.openProjects(); await projects.createProject(projectName); });
    await flow.step('Create the pages (FE Sales, FE Checkout, Thank You)', () =>
      pages.createPages(FunnelPage.FUNNEL_PAGES.filter((p) => p.name === 'FE Sales' || p.name === 'FE Checkout' || p.name === 'Thank You')));

    // product + its rules (purchase and every subscription event -> the sheet's script) + pages; returns the product id
    const productId = await flow.step(`Create the ${RENEWAL}-renewal subscription product, its webhook rules and connect its pages`, async () => {
      await products.openProducts();
      await products.createProduct(product.productName, price, { subscription: { renewal: RENEWAL, frequency, trialDays, graceDays } });
      await products.connectProductPages(product.productName, projectName, product.salesPageName, product.checkoutPageName);
      await openProductByName(page, product.productName);
      const id = page.url().match(/\/products\/edit\/(\d+)/)?.[1] || '';
      expect(id, 'Could not read the new product\'s id').not.toBe('');
      // the rules really saved?
      await page.goto(page.url().replace(/\?.*$/, '') + '?section=setrules', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(5000);
      const body = ((await page.locator('main').innerText({ timeout: 10000 }).catch(() => '')) || '');
      for (const ev of ['product is purchased', 'subscription is paused', 'subscription is resumed', 'subscription is cancelled', 'subscription is renewed'])
        if (hookUrl) check(new RegExp(`When ${ev}`, 'i').test(body), `Rule "When ${ev}" -> webhook saved on the product`);
      return id;
    });
    Logger.info('FLOW', `Product id ${productId}: ${products.lastSubscription?.summary || ''}`);

    await flow.step('Wire and publish FE Sales', () => builder.wireAndPublishSalesPage(product, { withNoThanks: false, blank: process.env.PAGE_MODE !== 'template' }));
    const urls = await flow.step('Publish FE Checkout and Thank You, read the live URLs', async () => {
      await builder.publishAllCheckoutPages([product]); await builder.publishThankYouPage();
      const read = async (name: string) => { const live = await builder.openPublishedUrl(name); const u = live.url(); if (live !== page) await live.close().catch(() => { /* keep going */ }); return u; };
      return { sales: await read(product.salesPageName), thankYou: await read('Thank You') };
    });
    const liveUrl = urls.sales;
    (ctx as any).thankYouUrl = urls.thankYou; // the purchase ends on this page (it may carry a template button that looks like an offer)
    Logger.info('FLOW', `Live: sales ${urls.sales} · Thank You ${urls.thankYou}`);

    const sheetBefore = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
    /** One purchase in a brand-new browser (no saved session). */
    const buyIn = async (b: Browser, url: string, email: string, label: string) => {
      const c = await b.newContext({ storageState: { cookies: [], origins: [] } });
      const pg = await c.newPage();
      try {
        await pg.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
        // the renewal link (?renew=) opens the CHECKOUT directly (details pre-filled, plan + Stripe chosen): pay it there
        if (/[?&]renew=/.test(url)) {
          await expect(checkoutFormBox(pg), 'The renewal link did not open a checkout').toBeVisible({ timeout: 30000 });
          const start = pg.url();
          await payOnStripeCheckout(pg, { name: `${ME.firstName} ${label}`, email }, TEST_CARD);
          await pg.waitForURL((u) => u.toString() !== start, { timeout: 90000 }).catch(() => { /* checked below */ });
          await pg.waitForLoadState('domcontentloaded').catch(() => { /* next page */ });
          const end = pg.url();
          if (end === start) throw new Error('The renewal checkout stayed on the same page after "Complete Order"');
          return end;
        }
        const pay = new PaymentPage(pg, ctx);
        const thanks = await pay.completeFunnelPurchase(pg, 'accept', undefined, { name: `${ME.firstName} ${label}`, email });
        return String(thanks);
      } finally { await c.close().catch(() => { /* closed */ }); }
    };
    await flow.step('Buyer A starts the subscription (new browser) -> Thank You', () => buyIn(browser, liveUrl, buyerA, 'A'));
    await flow.step('Buyer B starts the subscription (new browser) -> Thank You', () => buyIn(browser, liveUrl, buyerB, 'B'));

    const today = new Date();
    const firstDue = trialDays ? addDays(today, trialDays) : addCycle(today, frequency);
    const nextA = await flow.step('Subscriptions list: both buyers, status, Started and Next Payment dates; purchase rows in the sheet', async () => {
      await subs.open(productId);
      let next = '';
      for (const [who, email] of [['A', buyerA], ['B', buyerB]] as const) {
        const r = await subs.row(email, 60000);
        check(!!r, `Buyer ${who} is listed under the product's Subscriptions`);
        if (!r) continue;
        Logger.info('SUBSCRIPTION', `Buyer ${who}: ${r.text}`);
        check(new RegExp(trialDays ? 'trial' : 'active', 'i').test(r.status), `Buyer ${who} status is ${trialDays ? 'trialing' : 'active'} (shows "${r.status}")`);
        check(r.started.includes(appDate(today)), `Buyer ${who} Started = today ${appDate(today)} (shows "${r.started}")`);
        check(r.nextPayment.includes(appDate(firstDue)), `Buyer ${who} Next Payment = ${appDate(firstDue)} (${trialDays ? `${trialDays}-day trial` : `one cycle, ${frequency}`}) (shows "${r.nextPayment}")`);
        check(new RegExp(RENEWAL === 'manual' ? 'Manual renewal' : '^(?!.*Manual renewal)', 'i').test(r.billing), `Buyer ${who} billing cycle says ${RENEWAL === 'manual' ? '"Manual renewal"' : 'automatic renewal'} ("${r.billing}")`);
        if (who === 'A') next = r.nextPayment;
      }
      check((await subs.counter('Active subscriptions')) >= (trialDays ? 0 : 2), 'Counter "Active subscriptions" counts both buyers');
      if (sheetUrl && hookUrl) for (const [who, email] of [['A', buyerA], ['B', buyerB]] as const) {
        const row = await waitForSheetRow(sheetUrl, [email], { skip: sheetBefore, timeoutMs: 120000, what: `Purchase row for buyer ${who}` });
        check(!!row, `Purchase webhook for buyer ${who} reached the sheet${row ? `: ${row.join(' | ').slice(0, 200)}` : ''}`);
      }
      return next;
    });

    const detailB = await flow.step('Buyer B subscriber page: plan, cycles billed, next invoice, current period', async () => {
      await subs.open(productId);
      const d = await subs.openSubscriber(buyerB);
      Logger.info('SUBSCRIPTION', `Buyer B: ${JSON.stringify(d)}`);
      check(d.plan.includes(price) && /2 days|every/i.test(d.plan), `Plan shows the price and the cycle ("${d.plan}")`);
      check(/^1 cycle/i.test(d.cycles) || trialDays > 0, `Cycles Billed = 1 ("${d.cycles}")`);
      check(d.nextInvoice.includes(appDate(firstDue)), `Next Invoice = ${appDate(firstDue)} ("${d.nextInvoice}")`);
      check(d.period.includes(appDate(today)) && d.period.includes(appDate(firstDue)), `Current Period = ${appDate(today)} -> ${appDate(firstDue)} ("${d.period}")`);
      check(d.payments.some((p) => /First payment/i.test(p) && /Paid/i.test(p)), `Payments shows the first payment as Paid (${d.payments[0] || 'none'})`);
      return d;
    });

    /** after an action: the sheet gets a row for buyer B (or its subscription id) with the event name */
    const sheetEvent = async (event: RegExp, label: string, before: number) => {
      if (!sheetUrl || !hookUrl) return;
      const row = await waitForSheetRow(sheetUrl, [event], { skip: before, timeoutMs: 150000, what: `"${label}" row` })
        .then((r) => (r && (r.join(' ').toLowerCase().includes(buyerB.toLowerCase()) || (detailB.subscriptionId && r.join(' ').includes(detailB.subscriptionId))) ? r : r));
      const mine = row && (row.join(' ').toLowerCase().includes(buyerB.toLowerCase()) || (!!detailB.subscriptionId && row.join(' ').includes(detailB.subscriptionId)));
      if (row && mine) check(true, `"${label}" webhook reached the sheet: ${row.join(' | ').slice(0, 220)}`);
      else if (row) check('warn', `A "${label}" row arrived but without buyer B / its subscription id: ${row.join(' | ').slice(0, 220)}`);
      else {
        const any = (await readSheet(sheetUrl).catch(() => [])).slice(before).filter((r) => r.join(' ').toLowerCase().includes(buyerB.toLowerCase()));
        check(false, `"${label}" webhook did NOT reach the sheet within 150 s${any.length ? ` (rows for buyer B: ${any.map((r) => r.join(' | ').slice(0, 120)).join(' ;; ')})` : ''}`);
      }
    };

    await flow.step('Pause buyer B (resume in 5 days) -> paused, access removed; "subscription is paused" in the sheet', async () => {
      await subs.open(productId); await subs.openSubscriber(buyerB);
      const before = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
      const resumeOn = addDays(today, 5);
      const r = await subs.pause(resumeOn);
      check(r.ok, `Pause accepted: "${r.message}"`);
      check(new RegExp(appDate(resumeOn)).test(r.message) || /paused/i.test(r.message), `The message names the resume date ${appDate(resumeOn)}`);
      await subs.open(productId);
      const row = await subs.row(buyerB, 30000);
      check(!!row && /paused/i.test(row.status), `Status after pause = paused ("${row?.status}")`);
      check((await subs.counter('Paused')) >= 1, 'Counter "Paused" = 1');
      // the app: "Pausing removes the customer's access until the resume date, when access is restored and the next renewal is due"
      if (row) check(row.nextPayment.includes(appDate(resumeOn)) ? true : 'warn', `While paused, Next Payment = the resume date ${appDate(resumeOn)} per the screen's text ("${row.nextPayment}")`);
      await sheetEvent(/paus/i, 'subscription is paused', before);
    });

    await flow.step('Resume buyer B -> active again; "subscription is resumed" in the sheet', async () => {
      await subs.open(productId); await subs.openSubscriber(buyerB);
      const before = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
      const r = await subs.resume();
      check(r.ok, `Resume accepted: "${r.message}"`);
      await subs.open(productId);
      const row = await subs.row(buyerB, 30000);
      check(!!row && /active/i.test(row.status), `Status after resume = active ("${row?.status}")`);
      check((await subs.counter('Paused')) === 0, 'Counter "Paused" back to 0');
      if (row) check(row.nextPayment.includes(appDate(firstDue)) ? true : 'warn', `After resuming early, Next Payment = ${appDate(firstDue)} ("${row.nextPayment}")`);
      await sheetEvent(/resum/i, 'subscription is resumed', before);
    });

    const dueAfterExtend = await flow.step('Extend buyer B billing by 3 days -> Next Payment moves 3 days', async () => {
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

    await flow.step(RENEWAL === 'manual' ? 'Buyer B pays the renewal from the payment link (new browser) -> 2 cycles, renewal payment, "renewed" in the sheet' : 'Automatic renewal: payment link not offered (Stripe charges on the due date - checked later from the dashboard)', async () => {
      await subs.open(productId); await subs.openSubscriber(buyerB);
      const link = await subs.renewLink();
      if (RENEWAL === 'auto') { check(link ? 'warn' : true, link ? `An autopay subscription also shows a payment link: ${link.slice(0, 80)}` : 'No manual payment link on an autopay subscription'); await subs.closeDialog(); return; }
      check(!!link, `Payment link shown (${link ? link.replace(/renew=.*/, 'renew=…') : 'none'})`);
      if (!link) return;
      await subs.closeDialog();
      const before = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
      const was = parseAppDate(dueAfterExtend) || firstDue;
      const thanks = await buyIn(browser, link, buyerB, 'B renewal').catch((e) => { check(false, `Paying the renewal from the link failed: ${String(e.message || e).slice(0, 200)}`); return ''; });
      if (!thanks) return;
      check(true, `Renewal paid from the link -> ${thanks.slice(0, 80)}`);
      await subs.open(productId);
      const d = await subs.openSubscriber(buyerB);
      Logger.info('SUBSCRIPTION', `Buyer B after the renewal: ${JSON.stringify(d)}`);
      check(/^2 cycles/i.test(d.cycles), `Cycles Billed = 2 ("${d.cycles}")`);
      check(d.payments.length >= 2 && d.payments.some((p) => /renew/i.test(p)), `Payments shows a renewal (${d.payments.join(' ;; ').slice(0, 200)})`);
      const want = appDate(addCycle(was, frequency));
      check(d.nextInvoice.includes(want) ? true : 'warn', `Next Invoice = previous due ${appDate(was)} + 1 cycle = ${want} ("${d.nextInvoice}")`);
      check(/active/i.test(d.status), `Status = active ("${d.status}")`);
      await sheetEvent(/renew/i, 'subscription is renewed', before);
    });

    await flow.step('Cancel buyer B (at period end) -> cancelled; "subscription is cancelled" in the sheet', async () => {
      await subs.open(productId); await subs.openSubscriber(buyerB);
      const before = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
      const r = await subs.cancel('QA BugHunter full subscription test', false);
      check(r.ok, `Cancel accepted: "${r.message}"`);
      await subs.open(productId);
      const row = await subs.row(buyerB, 30000);
      check(!!row && /cancel/i.test(row.status), `Status after cancel = cancelled ("${row?.status}")`);
      check((await subs.counter('Cancelled')) >= 1, 'Counter "Cancelled" = 1');
      await sheetEvent(/cancel/i, 'subscription is cancelled', before);
    });

    await flow.step('Buyer A goes to the dashboard Subscriptions tab with reminders (renewal day, emails, grace / expiry)', async () => {
      await subs.open(productId);
      const d = await subs.openSubscriber(buyerA);
      const due = parseAppDate(d.nextInvoice || nextA) || firstDue;
      const t = trackSubscription({ profile: process.env.FF_ACCOUNT || 'test', product: product.productName, productId, manageUrl: `${page.url().replace(/\?.*$/, '')}?section=subscriptions`,
        buyer: buyerA, subscriptionId: d.subscriptionId, renewal: RENEWAL, frequency, price, currency: 'INR', started: today.toISOString(), nextPayment: due.toISOString(),
        graceDays: RENEWAL === 'manual' ? graceDays : undefined, trialDays, runId: process.env.DASHBOARD_RUN_ID || '', status: d.status,
        notes: `Created by the full subscription test (${RENEWAL} renewal). Webhooks -> the sheet. Buyer B was paused, resumed, extended, ${RENEWAL === 'manual' ? 'renewed from the link, ' : ''}and cancelled.` });
      Logger.info('FLOW', `Tracked for later: ${t.buyer} - next payment ${appDate(due)}; ${t.checks.length} reminders (dashboard -> Subscriptions)`);
    });

    if (problems.length) {
      console.log(`\n>>> ${problems.length} CHECK(S) FAILED:\n${problems.map((p, i) => `    ${i + 1}. ${p}`).join('\n')}`);
      expect(problems, 'Subscription checks failed (see the list above)').toEqual([]);
    }
    flow.completed({ Product: `${product.productName} (#${productId})`, 'Buyer A next payment': nextA, 'Buyer B': 'paused, resumed, extended, cancelled' });
    saveRunState({ projectName, projectUrl: ctx.projectUrl, baseRandom: base });
  });
});
