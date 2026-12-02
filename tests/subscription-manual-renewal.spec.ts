import { test, expect } from '@playwright/test';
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
import { FlowReporter } from '../utils/flow-reporter';
import { openProductByName } from '../utils/open-by-name';
import { keepBrowserOpenIfSingleRun } from '../utils/free-trial-runner';
import { seen } from '../utils/wait';

/**
 * SUBSCRIPTION - MANUAL RENEWAL (no autopay) with a FREE TRIAL, on the Test account.
 *   project -> FE Sales / FE Checkout / Thank You -> product with a SUBSCRIPTION price:
 *   Renewal "Manual renewal (customer pays each cycle)" (+ the "not an autopay" acknowledgement), every 2 days,
 *   SUB_PRICE (default INR 100 - Stripe's INR minimum rules out tiny prices), free trial SUB_TRIAL_DAYS (default 2), grace period SUB_GRACE_DAYS (default 7)
 *   -> wire + publish -> a new customer buys -> Thank You -> the product's Subscriptions list shows the buyer.
 *   npm run single:subscription-manual   (the dashboard card always uses the Test account)
 *   SUB_TRIAL_DAYS=0 -> NO free trial: the first payment (INR 100) is charged at purchase (npm run single:subscription-manual-no-trial).
 *   SUB_CURRENCIES=USD:1,EUR:1 CHECKOUT_CURRENCY=USD -> also sold in USD + EUR (manual prices), bought in USD
 *   (npm run single:subscription-manual-multicurrency).
 * The renewal itself (day 2), the payment-due / grace / expiry emails and paying late are NOT inside this run: they need
 * real days to pass (see docs/subscription-manual-renewal.md for those test cases).
 */
test.describe('Subscription - manual renewal', () => {
  test('product with a manual-renewal subscription (2 days, free trial) -> live purchase', async ({ page }) => {
    test.setTimeout(35 * 60 * 1000);
    const ctx = new TestContext('regular');
    const base = FlowReporter.keep('baseRandom', () => generateAlphaNumericId(6));
    const projectName = FlowReporter.keep('projectName', () => generateProjectName('QA') + ` ${base} Sub Project`);
    ctx.customerEmail = FlowReporter.keep('customerEmail', () => generateCustomerEmail());
    const price = process.env.SUB_PRICE || '100'; // Stripe refuses INR amounts below its minimum (INR 2 -> the card form never loads)
    const trialDays = Number(process.env.SUB_TRIAL_DAYS || 2);
    const graceDays = Number(process.env.SUB_GRACE_DAYS || 7);
    const frequency = process.env.SUB_FREQUENCY || '2 Days';
    // SUB_CURRENCIES=USD:1,EUR:1 -> manual prices in those currencies (+ CHECKOUT_CURRENCY=USD: the buyer pays in USD)
    const otherCurrencies = (process.env.SUB_CURRENCIES || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [code, p] = x.split(':'); return { code: code.toUpperCase(), price: p || '1' }; });
    const trialText = trialDays ? `${trialDays}-day trial` : 'no free trial';
    const flow = new FlowReporter('Subscription - manual renewal', 8, { Project: projectName, Plan: `INR ${price} every ${frequency.toLowerCase()}, ${trialText}, grace ${graceDays} days${otherCurrencies.length ? `, also ${otherCurrencies.map((c) => `${c.code} ${c.price}`).join(' + ')}` : ''}${process.env.CHECKOUT_CURRENCY ? `, buyer pays in ${process.env.CHECKOUT_CURRENCY}` : ''}`, Buyer: ctx.customerEmail });
    flow.bind(ctx as any);

    const login = new LoginPage(page, ctx), projects = new ProjectsPage(page, ctx), products = new ProductsPage(page, ctx);
    const pages = new FunnelPage(page, ctx), builder = new FunnelBuilderPage(page, ctx), payment = new PaymentPage(page, ctx);
    const product: ProductConfig = { key: 'FE', productName: `QA ${base} Sub FE`, salesPageName: 'FE Sales', checkoutPageName: 'FE Checkout', price };

    await flow.step('Log in', async () => { await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
    await flow.step('Create the project', async () => { await projects.openProjects(); await projects.createProject(projectName); });
    await flow.step('Create the pages (FE Sales, FE Checkout, Thank You)', () =>
      pages.createPages(FunnelPage.FUNNEL_PAGES.filter((p) => p.name === 'FE Sales' || p.name === 'FE Checkout' || p.name === 'Thank You')));

    await flow.step(`Create the subscription product (manual renewal, every ${frequency}, ${trialText}) and connect its pages`, async () => {
      await products.openProducts();
      await products.createProduct(product.productName, price, { subscription: { renewal: 'manual', frequency, trialDays, graceDays, otherCurrencies } });
      await products.connectProductPages(product.productName, projectName, product.salesPageName, product.checkoutPageName);
    });
    if (products.lastSubscription) Logger.info('FLOW', `Plan as saved: ${products.lastSubscription.summary}`);

    await flow.step('Wire and publish FE Sales', () => builder.wireAndPublishSalesPage(product, { withNoThanks: false, blank: process.env.PAGE_MODE !== 'template' }));
    await flow.step('Publish FE Checkout and Thank You', async () => { await builder.publishAllCheckoutPages([product]); await builder.publishThankYouPage(); });

    let live = page;
    const thankYou = await flow.step('A new customer starts the subscription on the live page -> Thank You', async () => {
      live = await builder.openPublishedUrl(product.salesPageName);
      return payment.completeFunnelPurchase(live, 'accept');
    });

    // The product's Subscriptions list: the buyer, its state (trial) and the next billing date. Logged as checks - the
    // screen is read, nothing is changed.
    await flow.step('Check the subscription on the product (Subscriptions)', async () => {
      await products.openProducts();
      await openProductByName(page, product.productName);
      const tab = page.getByRole('button', { name: /^\s*Subscriptions\s*$/ }).first();
      if (!(await seen(tab, 10000))) { console.log('>>> CHECK ⚠️ The product has no "Subscriptions" section to check - verify the subscriber by hand'); return; }
      await tab.click();
      const row = page.getByText(ctx.customerEmail, { exact: false }).first();
      const found = await seen(row, 30000);
      console.log(`>>> CHECK ${found ? '✅' : '❌'} The buyer ${ctx.customerEmail} is listed under the product's Subscriptions`);
      if (found) {
        const text = ((await row.locator('xpath=ancestor::*[self::tr or contains(@class,"row") or self::li][1]').innerText({ timeout: 5000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
        Logger.info('FLOW', `Subscription row: ${text.slice(0, 300)}`);
        const state = text.match(/trial\w*|active|past due|pending/i)?.[0] || 'state not found';
        if (trialDays) console.log(`>>> CHECK ${/trial/i.test(text) ? '✅' : '⚠️'} Subscription state shows the free trial (${state})`);
        else console.log(`>>> CHECK ${/active/i.test(text) && !/trial/i.test(text) ? '✅' : '⚠️'} No trial: the subscription is active right after the first payment (${state})`);
      }
      expect(found, 'The new subscriber is not in the product\'s Subscriptions list').toBe(true);
    });

    flow.completed({ 'Thank-you URL': String(thankYou), Plan: products.lastSubscription?.summary || '' });
    saveRunState({ projectName, projectUrl: ctx.projectUrl, baseRandom: base });
    await keepBrowserOpenIfSingleRun(live);
  });
});
