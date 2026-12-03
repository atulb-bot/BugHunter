import { Page, Locator, expect } from '@playwright/test';
import { gotoSafely } from '../utils/editor-save';
import { loadProductSetup, ProductSetup, webhookFor } from '../utils/product-setup';
import { BumpsPage, BumpSpec } from './BumpsPage';
import { setManualCurrencyPrices, parseCurrencies, chooseCurrencyMode, chooseAutoCurrencies, CurrencyMode } from '../utils/currency-ui';
import { isTestAccount, gatewayAccountName, gatewayEnabled } from '../utils/account-profile';
import { waitForManualStep } from '../utils/manual-assist';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { TestContext } from '../utils/test-context';
import { Helpers } from '../utils/helpers';
import { SELECTORS } from '../config/selectors';
import { APP_URL } from '../utils/account-profile';
import { seen } from '../utils/wait';
import { pickOption, DropdownError } from '../utils/dropdown';

/** A subscription price (Payment & Pricing -> Subscription). frequency = the option text: "2 Days", "Weekly", "Monthly"... */
export interface SubscriptionSpec { renewal: 'manual' | 'auto'; frequency: string; trialDays?: number; graceDays?: number; otherCurrencies?: { code: string; price: string }[] }
import { softFail } from '../utils/soft';
import { atLeastMinCharge } from '../utils/min-charge';

export interface ProductConfig {
  key: 'FE' | 'OTO1' | 'DS1' | 'OTO2' | 'DS2';
  productName: string;
  salesPageName: string;
  checkoutPageName: string;
  price: string;
}

export class ProductsPage {
  constructor(private page: Page, private context: TestContext) {}

  public async openProducts(): Promise<void> {
    this.context.recordStep('Open Products');
    Logger.info('PRODUCT', 'Navigating to Products...');
    await PopupHandler.dismissKnownPopups(this.page);

    const productsLink = this.page.getByRole('link', { name: SELECTORS.products.navLink, exact: true });
    if (await productsLink.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false)) {
      await productsLink.click();
    } else {
      await gotoSafely(this.page, `${APP_URL}/products`);
    }

    await this.page.waitForLoadState('domcontentloaded');
    await PopupHandler.dismissKnownPopups(this.page);
    await expect(
      this.page.getByRole('button', { name: SELECTORS.products.createProductBtn }).first()
    ).toBeVisible({ timeout: 25000 });
  }

  /**
   * Basics + pricing + gateway. Order confirmed via live recording:
   * name -> Continue -> (skip image) -> Continue to Pricing -> toggle Mukesh
   * Test Account gateway -> Add Pricing -> Add Price -> Save & Continue ->
   * price -> purchase limit -> Save & Continue -> Finish Setup.
   */
  /**
   * @param opts.currency        the product's currency, e.g. 'INR' (General settings -> Search -> "INR (₹)")
   * @param opts.otherCurrencies "Sell in other currencies" -> Manual -> e.g. [{ code: 'USD', price: '1' }, { code: 'EUR', price: '1' }]
   */
  public async createProduct(productName: string, price: string, opts: { currency?: string; otherCurrencies?: { code: string; price: string }[]; currencyMode?: CurrencyMode; autoCurrencies?: string[]; subscription?: SubscriptionSpec } = {}): Promise<void> {
    // a price below the card gateway minimum (e.g. INR 2 with Stripe) never loads the card form -> raised; 50 / 100 stay
    price = atLeastMinCharge(price, opts.currency || 'INR', `Product "${productName}" price`);
    this.context.recordStep(`Create Product: ${productName}`);
    this.context.productName = productName;
    Logger.info('PRODUCT', `Creating product: "${productName}" @ price ${price}`);

    await PopupHandler.dismissKnownPopups(this.page);

    // 1. Click "Create Product" until the product-type window opens. Right after the previous product's wiring the list
    //    is still loading (and a "Product is saved" message sits at the top-right), so one click could open nothing.
    const createBtn = this.page.getByRole('button', { name: SELECTORS.products.createProductBtn }).first();
    const digitalProductBtn = this.page.getByRole('button', { name: SELECTORS.products.digitalProductType }).first();
    for (let attempt = 1; ; attempt++) {
      await expect(createBtn, 'The "Create Product" button is not on the Products page').toBeVisible({ timeout: 20000 });
      await Helpers.waitForAppReady(this.page);
      await this.page.waitForTimeout(1500); // let the product list finish rendering before clicking
      await createBtn.click({ timeout: 15000 }).catch(() => createBtn.click({ force: true, timeout: 10000 }));
      await Helpers.waitForAppReady(this.page); // product-type modal renders async after this click
      if (await digitalProductBtn.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) break;
      if (attempt >= 3) break; // the expect below fails with a clear message
      Logger.warn('PRODUCT', `"Create Product" did not open the product-type window (try ${attempt}/3) - reloading Products and trying again`);
      await this.page.keyboard.press('Escape').catch(() => {});
      await gotoSafely(this.page, `${APP_URL}/products`);
      await PopupHandler.dismissKnownPopups(this.page);
    }
    await Helpers.stepDelay(this.page, 1000, 2000);

    // 2. Choose "Digital Product" (confirmed accessible name)
    await expect(digitalProductBtn, '"Create Product" did not open the product-type window (Digital Product)').toBeVisible({ timeout: 5000 });
    await digitalProductBtn.click();
    await Helpers.waitForAppReady(this.page);
    await Helpers.stepDelay(this.page, 2000, 3000);

    // 3. Continue
    await this.page.getByRole('button', { name: SELECTORS.products.continueBtn, exact: true }).click();
    await Helpers.waitForAppReady(this.page); // wizard step transition — name field isn't wired until this settles
    await Helpers.stepDelay(this.page, 2000, 3000);

    // 4. Fill product name
    const nameInput = this.page.getByRole('textbox', { name: SELECTORS.products.productNameInput })
      .or(this.page.getByPlaceholder(SELECTORS.products.productNameInput)).first();
    await expect(nameInput).toBeVisible({ timeout: 15000 });
    await nameInput.click();
    await nameInput.fill(productName);
    await expect(nameInput).toHaveValue(productName, { timeout: 3000 }); // guard against the fill landing before the field is fully interactive
    if (opts.currency) await this.pickCurrency(opts.currency, 'Product currency');
    process.env.PRODUCT_BASE_CURRENCY = (opts.currency || 'INR').toUpperCase(); // automatic conversion is only allowed on USD
    await Helpers.stepDelay(this.page, 2000, 3000);

    await PopupHandler.closeFreshChatNotifications(this.page);

    // 5. Image upload is optional. If the codegen-observed "Image Gallery"
    // dialog opens without an explicit selection, close it rather than
    // leaving it blocking the wizard.
    const galleryDialog = this.page.getByRole('dialog', { name: SELECTORS.products.galleryDialog });
    if (await seen(galleryDialog, 1500)) {
      await this.page.keyboard.press('Escape').catch(() => {});
    }

    // 6. Continue to Pricing
    const continuePricingBtn = this.page.getByRole('button', { name: SELECTORS.products.continuePricingBtn });
    await expect(continuePricingBtn).toBeVisible({ timeout: 10000 });
    await expect(continuePricingBtn).toBeEnabled({ timeout: 8000 });
    await continuePricingBtn.click();
    await Helpers.waitForAppReady(this.page); // pricing/payment-provider step fetches gateway list async
    await Helpers.stepDelay(this.page);

    // 7. Payment providers (must happen before Add Pricing): ONLY Stripe on, other gateways off.
    await this.setStripeOnlyGateway();
    await Helpers.stepDelay(this.page);

    // 8. Add Pricing -> Add Price -> pricing type "One-Time" -> Save & Continue
    //    (real waits: right after the gateway step the page is still busy, and isVisible() would not wait)
    const addPricingBtn = this.page.getByRole('button', { name: SELECTORS.products.addPricingBtn });
    const addPriceBtn = this.page.getByRole('button', { name: SELECTORS.products.addPriceBtn });
    // the base price: "Price in INR" (or USD... for a USD product)
    const priceInput = this.page.getByRole('textbox', { name: /^\s*Price in [A-Z]{3}\s*$/ })
      .or(this.page.getByPlaceholder(SELECTORS.products.priceInput)).first();
    if (!(await seen(addPricingBtn.or(addPriceBtn).or(priceInput).first(), 20000))) {
      // pricing sits on its own tab ("Product Pricings") next to "Payment Providers": open it
      const pricingTab = this.page.getByRole('button', { name: /Product Pricings?/i }).or(this.page.getByRole('tab', { name: /Product Pricings?/i })).first();
      if (await seen(pricingTab, 5000)) {
        Logger.info('PRODUCT', 'Add Pricing not shown - opening the "Product Pricings" tab');
        await pricingTab.click({ timeout: 10000 }).catch(softFail('ProductsPage.ts:140 click { timeout: 10000 }'));
        await seen(addPricingBtn.or(addPriceBtn).or(priceInput).first(), 15000);
      }
    }
    if (await addPricingBtn.isVisible().catch(() => false)) {
      await addPricingBtn.click();
      await Helpers.stepDelay(this.page);
      await seen(addPriceBtn.or(priceInput).first(), 15000);
    }
    if (await addPriceBtn.isVisible().catch(() => false)) {
      await addPriceBtn.click();
      await Helpers.stepDelay(this.page);
      // a SUBSCRIPTION price: its own steps (Configure Details -> Summary -> Finish Setup), then the product is done
      if (opts.subscription) { await this.configureSubscription(price, opts.subscription); Logger.info('PRODUCT', `✅ Product "${productName}" created with a subscription price + gateway.`); return; }
      // new pricing screen: choose the type first (recorded: "Most Popular 💰 One-Time")
      const oneTime = this.page.getByRole('button', { name: /One-Time/i }).first();
      if (await seen(oneTime, 8000)) { await oneTime.click(); Logger.info('PRODUCT', 'Pricing type: One-Time'); await Helpers.stepDelay(this.page); }
      const saveContinue1 = this.page.getByRole('button', { name: SELECTORS.products.saveAndContinueBtn }).first();
      if (await seen(saveContinue1, 8000)) { await saveContinue1.click(); await Helpers.stepDelay(this.page); }
    }

    // 9. Price + purchase limit
    if (!(await seen(priceInput, 20000))) {
      const ok = await waitForManualStep(this.page, 'Add a one-time price', 'The price field did not appear. Click Add Pricing / Add Price, choose One-Time, Save & Continue, then press Continue.', async () => priceInput.isVisible());
      expect(ok, 'The price field ("Price in INR") did not appear after Add Pricing / Add Price').toBe(true);
    }
    await priceInput.click();
    await priceInput.fill(price);
    await Helpers.stepDelay(this.page);

    const purchaseLimit = this.page.getByRole('listbox', { name: 'Purchase limit' });
    if (await seen(purchaseLimit, 4000)) {
      await purchaseLimit.click();
      const multiOption = this.page.getByRole('option', { name: 'Allow multiple purchases' });
      if (await seen(multiOption, 3000)) {
        await multiOption.click();
      }
      await Helpers.stepDelay(this.page);
    }

    // 9b. Multi-currency: "Sell in other currencies" -> Manual -> one currency + price each
    if (opts.otherCurrencies?.length || opts.currencyMode) await this.sellInOtherCurrencies(opts.otherCurrencies || [], opts.currencyMode || 'manual', opts.autoCurrencies || []);
    // 10. Save & Continue (final), then Finish Setup
    const saveContinue2 = this.page.getByRole('button', { name: SELECTORS.products.saveAndContinueBtn }).first();
    await expect(saveContinue2).toBeVisible({ timeout: 10000 });
    await saveContinue2.click();
    await Helpers.stepDelay(this.page);

    const finishSetupBtn = this.page.getByRole('button', { name: SELECTORS.products.finishSetupBtn });
    if (await seen(finishSetupBtn, 8000)) {
      await finishSetupBtn.click();
      await Helpers.stepDelay(this.page);
    }

    await this.page.waitForLoadState('domcontentloaded');
    await PopupHandler.dismissKnownPopups(this.page);
    Logger.info('PRODUCT', `✅ Product "${productName}" created with pricing + gateway.`);
  }

  /** What the subscription price step showed (for the run's checks / report). */
  public lastSubscription: { preview: string; summary: string; renewal: string; frequency: string; trialDays?: number } | null = null;

  /**
   * An EXISTING product (e.g. the product a FlexiMembership course creates): Payment & Pricing -> Product Pricings ->
   * Add Price -> Subscription (same steps as a new product) -> back on the pricing list, "Make Preferred" on the new
   * plan so the checkout offers it first. (FlexiMembership's own screens do not have these options yet.)
   */
  async addSubscriptionPrice(productId: string, price: string, spec: SubscriptionSpec, makePreferred = true) {
    const p = this.page; const main = p.locator('main');
    await p.goto(`${APP_URL}/products/edit/${productId}?section=price`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await PopupHandler.dismissKnownPopups(p);
    const list = main.getByRole('button', { name: /Product Pricings/ });
    await expect(list, 'The product has no "Product Pricings" (is it a paid product?)').toBeVisible({ timeout: 30000 });
    await list.click(); await p.waitForTimeout(1500);
    await main.getByRole('button', { name: /^\s*Add Price\s*$/ }).click({ timeout: 15000 });
    await Helpers.stepDelay(p);
    await this.configureSubscription(price, spec);
    Logger.info('PRODUCT', `Subscription price added to product #${productId}: ${this.lastSubscription?.summary || ''}`);
    if (!makePreferred) return;
    // the pricing list: the new plan's row ("<name> <price> / Every 2 days ... Type: Subscription") -> Make Preferred
    await p.goto(`${APP_URL}/products/edit/${productId}?section=price`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    if (await seen(list, 20000)) { await list.click(); await p.waitForTimeout(1500); }
    // the plan's row: the nearest box around its text that has buttons (Make Preferred / Webhook Setup / icons - not every product shows all)
    const row = main.getByText(new RegExp(`(^|\\s)${price}\\s*/\\s*Every`, 'i')).last()
      .locator('xpath=ancestor::*[.//button][1]');
    const pref = row.getByRole('button', { name: 'Make Preferred' });
    if (await seen(pref, 10000)) { await pref.click({ timeout: 8000 }); await p.waitForTimeout(2500); Logger.info('PRODUCT', 'New subscription plan set as Preferred'); }
    else Logger.info('PRODUCT', 'The new plan shows no "Make Preferred" (already preferred, or the row was not found)');
    // the badge reads "PREFERRED" (capitals); the plan is preferred once its "Make Preferred" button is gone
    const isPref = /\bpreferred\b/i.test(((await row.innerText({ timeout: 5000 }).catch(() => '')) || '').replace(/Make Preferred/gi, '')) && !(await pref.isVisible().catch(() => false));
    console.log(`>>> CHECK ${isPref ? '✅' : '⚠️'} The subscription plan is the Preferred price on the product`);
  }

  /** An EXISTING subscription product: Set Rules -> one webhook rule per subscription event (Settings "Subscription events URL"). */
  async addSubscriptionRules(productId: string) {
    const p = this.page;
    const cfg = loadProductSetup();
    if (!this.lastSubscription) this.lastSubscription = { preview: '', summary: '', renewal: '', frequency: '', trialDays: 0 };
    await p.goto(`${APP_URL}/products/edit/${productId}?section=setrules`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await PopupHandler.dismissKnownPopups(p);
    await p.waitForTimeout(4000);
    // only the subscription events (+ purchase): no cart-abandonment / opt-in rules on an existing product
    await this.setRules({ ...cfg, triggers: { ...cfg.triggers, cartAbandon: false, optin: false, purchase: true, subscription: true } });
    await this.closeStrayDialogs();
  }
  /**
   * Payment & Pricing -> Subscription -> Configure Details (recorded 2026-11-30 on the Test account):
   *   Renewal (Automatic renewal (autopay) | Manual renewal (customer pays each cycle) -> the "not an autopay subscription"
   *   notice + its "I have read this" box, and "Grace period (days)") -> Recurring price -> Billing frequency (2 Days /
   *   Weekly / Monthly / Quarterly / 6 Months / Yearly) -> Free trial (switch + "Trial length in days") -> Billing preview
   *   -> Save & Continue -> Summary ("2 days free trial, then INR 2 / ...") -> Finish Setup.
   */
  private async configureSubscription(price: string, spec: SubscriptionSpec) {
    const p = this.page; const main = p.locator('main');
    // the pricing-model card itself (a plain /Subscription/ also matches the sidebar's "Subscriptions" and existing plan rows)
    const sub = main.getByRole('button', { name: /Subscription\s+Recurring payments/i }).first();
    await expect(sub, 'The "Subscription" pricing model is not offered (does the connected gateway support subscriptions?)').toBeVisible({ timeout: 15000 });
    await sub.click(); Logger.info('PRODUCT', 'Pricing type: Subscription');
    await main.getByRole('button', { name: SELECTORS.products.saveAndContinueBtn }).first().click({ timeout: 10000 });
    await expect(main.getByRole('heading', { name: 'Subscription Pricing' }), 'The Subscription Pricing step did not open').toBeVisible({ timeout: 20000 });
    const log = (m: string) => Logger.info('PRODUCT', m);
    // Renewal
    const renewalText = spec.renewal === 'manual' ? 'Manual renewal (customer pays each cycle)' : 'Automatic renewal (autopay)';
    await pickOption(p, main.getByRole('button', { name: 'Renewal' }), { option: renewalText, what: 'Renewal', waitMs: 8000, log });
    if (spec.renewal === 'manual') {
      const notice = main.getByText('This is not an autopay subscription.');
      const noticeOk = await seen(notice, 8000);
      console.log(`>>> CHECK ${noticeOk ? '✅' : '❌'} Manual renewal shows the "This is not an autopay subscription." notice`);
      expect(noticeOk, 'Manual renewal did not show its "not an autopay subscription" notice').toBe(true);
      const ack = main.getByRole('checkbox', { name: /I have read this/ });
      await main.getByText(/^I have read this/).first().click({ timeout: 10000 });
      if (!(await ack.isChecked().catch(() => false))) await ack.click({ force: true, timeout: 5000 }).catch(softFail('configureSubscription ack checkbox'));
      const acked = await ack.isChecked().catch(() => false);
      console.log(`>>> CHECK ${acked ? '✅' : '❌'} "I have read this" acknowledgement ticked`);
      expect(acked, 'The manual-renewal acknowledgement could not be ticked').toBe(true);
    }
    // Billing frequency, then the price (its label follows the frequency, e.g. "Monthly price in INR")
    await pickOption(p, main.getByRole('button', { name: 'Billing frequency' }), { option: spec.frequency, what: 'Billing frequency', waitMs: 8000, log });
    const priceBox = main.getByRole('textbox', { name: /price in [A-Z]{3}/i }).first();
    await expect(priceBox, 'The recurring price field is missing').toBeVisible({ timeout: 10000 });
    await priceBox.fill(price); log(`Recurring price: ${price}`);
    if (spec.renewal === 'manual' && spec.graceDays !== undefined) {
      const grace = main.getByRole('textbox', { name: 'Grace period in days' });
      if (await seen(grace, 6000)) { await grace.fill(String(spec.graceDays)); log(`Grace period: ${spec.graceDays} day(s)`); }
      else console.log('>>> CHECK ⚠️ "Grace period (days)" field not shown for manual renewal');
    }
    if (spec.trialDays) {
      const sw = main.getByRole('switch', { name: 'Free trial' });
      await expect(sw, 'The "Free trial" switch is missing').toBeVisible({ timeout: 10000 });
      if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
      const days = main.getByRole('textbox', { name: 'Trial length in days' });
      await expect(days, 'The trial length field did not appear').toBeVisible({ timeout: 8000 });
      await days.fill(String(spec.trialDays)); log(`Free trial: ${spec.trialDays} day(s)`);
    } else {
      // NO trial: the switch must be off (the first payment is then taken at purchase)
      const sw = main.getByRole('switch', { name: 'Free trial' });
      if ((await seen(sw, 5000)) && (await sw.getAttribute('aria-checked')) === 'true') await sw.click();
      const off = !(await seen(sw, 2000)) || (await sw.getAttribute('aria-checked')) !== 'true';
      console.log(`>>> CHECK ${off ? '✅' : '❌'} Free trial is OFF`);
      expect(off, 'The "Free trial" switch could not be turned off').toBe(true);
    }
    // other currencies (always manual prices for a subscription): one row each + "Accept <code> with" the named gateway
    if (spec.otherCurrencies?.length) { await this.sellInOtherCurrencies(spec.otherCurrencies, 'manual', [], { noMode: true }); log(`Other currencies: ${spec.otherCurrencies.map((c) => `${c.code} ${c.price}`).join(', ')}`); }
    await p.waitForTimeout(800); // the billing preview re-renders after typing
    const preview = ((await main.getByText(/until cancell|free trial, then|\/ (every|monthly|weekly|yearly)/i).first().innerText({ timeout: 5000 }).catch(() => '')) || '').trim();
    log(`Billing preview: ${preview || '(none)'}`);
    // Save & Continue -> Summary
    await main.getByRole('button', { name: SELECTORS.products.saveAndContinueBtn }).last().click({ timeout: 10000 });
    const review = main.getByRole('heading', { name: 'Review Your Configuration' });
    if (!(await seen(review, 15000))) {
      const err = ((await main.getByText(/please|required|must|invalid/i).first().innerText({ timeout: 2000 }).catch(() => '')) || '').trim();
      throw new Error(`The subscription price was not accepted${err ? `: ${err}` : ''}`);
    }
    const summary = ((await main.getByText(/free trial, then|until cancell|\/ ?(every|monthly|weekly|yearly)/i).first().innerText({ timeout: 5000 }).catch(() => '')) || '').trim();
    log(`Summary: ${summary}`);
    const wantTrial = spec.trialDays ? new RegExp(`${spec.trialDays} days? free trial`, 'i') : null;
    const okSummary = !!summary && summary.includes(price) && (wantTrial ? wantTrial.test(summary) : !/free trial/i.test(summary));
    console.log(`>>> CHECK ${okSummary ? '✅' : '❌'} Summary shows the price${spec.trialDays ? ` and the ${spec.trialDays}-day free trial` : ' and NO free trial'}: "${summary}"`);
    if (/\b[a-z]+_[a-z0-9_]+\b/.test(summary)) console.log(`>>> CHECK ⚠️ Summary shows a raw value ("${summary.match(/\b[a-z]+_[a-z0-9_]+\b/)![0]}") instead of words - UI text issue`);
    this.lastSubscription = { preview, summary, renewal: renewalText, frequency: spec.frequency, trialDays: spec.trialDays || 0 };
    // Finish Setup saves the price (autopay: the plan is created on the gateway first, which can take a while). Do not move
    // on until the Summary closes - one more click if it is still there, and the app's own error if it shows one
    const finish = main.getByRole('button', { name: SELECTORS.products.finishSetupBtn });
    // record the app's own answer to the save (status + message), so a gateway refusal shows in the log
    let apiNote = '';
    const onResponse = async (r: import('@playwright/test').Response) => {
      const m = r.request().method();
      if (!['POST', 'PUT', 'PATCH'].includes(m) || !/subscri|price|plan|pricing|product/i.test(r.url())) return;
      const body = ((await r.text().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 300);
      const note = `${m} ${new URL(r.url()).pathname} -> ${r.status()}${body ? ` ${body}` : ''}`;
      if (r.status() >= 400 || /error|fail|invalid|not support/i.test(body)) { apiNote = note; Logger.warn('PRODUCT', `Finish Setup: app answered ${note}`); }
      else Logger.info('PRODUCT', `Finish Setup: app answered ${note.slice(0, 160)}`);
    };
    p.on('response', onResponse);
    try {
      for (let attempt = 1; attempt <= 2; attempt++) {
        await finish.click({ timeout: 10000 }).catch(softFail('configureSubscription Finish Setup'));
        // autopay creates the plan on the gateway first, which can take a while
        if (await review.waitFor({ state: 'hidden', timeout: 90000 }).then(() => true).catch(() => false)) break;
        const err = ((await p.getByText(/error|failed|could not|unable|invalid|not support/i).first().innerText({ timeout: 2000 }).catch(() => '')) || '').trim();
        if (err) Logger.warn('PRODUCT', `Finish Setup: the app says "${err.slice(0, 200)}"`);
        if (attempt === 2) {
          await Helpers.captureDiagnosticScreenshot(p, 'subscription-finish-setup-stuck').catch(() => {});
          const why = err || apiNote;
          throw new Error(`"Finish Setup" did not save the subscription price (still on "Review Your Configuration")${why ? `: ${why.slice(0, 200)}` : ''}`);
        }
        Logger.warn('PRODUCT', 'Finish Setup: still on the Summary after 90 s - clicking it again');
      }
    } finally { p.off('response', onResponse); }
    await Helpers.stepDelay(this.page);
    await this.page.waitForLoadState('domcontentloaded');
    await PopupHandler.dismissKnownPopups(this.page);
  }

  /**
   * Payment-providers step: switch the Stripe gateway ON and every other payment gateway OFF.
   * Each toggle is identified by the text next to it. Toggles that are not payment gateways
   * are left as they are. If no toggle mentions Stripe, falls back to the old behaviour
   * (enable all) with a warning - the checkout still always picks Stripe.
   */
  /** A provider row = the biggest block around a switch that holds only that one switch. */
  private providerRow(sw: import('@playwright/test').Locator) {
    // ...but never the whole list / page: a row has no search box and no section headings
    return sw.locator('xpath=ancestor::*[count(.//*[@role="switch"])=1 and not(.//input[@type="text" or @type="search" or not(@type)]) and not(.//*[contains(normalize-space(text()),"Active at checkout") or contains(normalize-space(text()),"Available providers")])][last()]');
  }
  private async rowName(row: import('@playwright/test').Locator): Promise<string> {
    const t = ((await row.innerText().catch(() => '')) || '').split('\n').map((x) => x.trim()).filter(Boolean);
    // skip the drag handle (≡), the position number and the status badge
    return (t.find((x) => /[A-Za-z]/.test(x) && !/^(active|inactive|•.*|one-time|own price|subscription)$/i.test(x)) || '')
      .replace(/^[^A-Za-z0-9]+/, '').replace(/\s*•?\s*(ACTIVE|INACTIVE)\b.*$/i, '').trim();
  }

  /**
   * "Search providers" -> `term`, then the provider whose row matches:
   *   mode 'name': its account name is EXACTLY `term` (e.g. "Atul_testing")
   *   mode 'kind': its logo / text says the gateway (e.g. "stripe")
   * -> switch it ON, then every other active provider OFF. Never picks "just the first one".
   * Returns the provider's name, or '' when nothing matched.
   */
  /**
   * Type into "Search providers" only while that box is on screen. With a single gateway on the account the box
   * goes away once that gateway is switched on (it moves to "Active at checkout"); a plain fill() would then wait
   * the full 2-minute action time and the run never reaches Add Pricing.
   */
  private async typeInProviderSearch(text: string): Promise<boolean> {
    const search = this.page.getByRole('textbox', { name: /Search providers/i }).first();
    if (!(await search.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false))) return false;
    return search.fill(text, { timeout: 8000 }).then(() => true).catch(() => false);
  }

  private async selectProviderBySearch(term: string, mode: 'name' | 'kind'): Promise<string> {
    const p = this.page;
    // by account name: type it in the search; by gateway: the search only matches names, so leave it empty
    // and look at every row's logo on every page
    await this.typeInProviderSearch(mode === 'name' ? term : ''); await p.waitForTimeout(1800);
    const exactName = (t: string) => new RegExp(`^\\s*${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'); // "sb cashfree" = "SB Cashfree"
    let chosen: import('@playwright/test').Locator | null = null, chosenName = '';
    const scan = async () => {
      const sws = p.getByRole('switch'); const n = await sws.count();
      for (let i = 0; i < n && !chosen; i++) {
        const sw = sws.nth(i); if (!(await sw.isVisible().catch(() => false))) continue;
        const row = this.providerRow(sw);
        const ok = mode === 'name'
          ? (await row.getByText(exactName(term)).count().catch(() => 0)) > 0
          : new RegExp(term, 'i').test(await row.evaluate((el) => el.outerHTML).catch(() => ''));
        if (ok) { chosen = sw; chosenName = mode === 'name' ? term : (await this.rowName(row) || term); }
      }
    };
    await scan();
    // "Available providers" is paged (1, 2, 3 ...): look on the other pages too
    for (let pg = 2; pg <= 10 && !chosen; pg++) {
      const btn = p.getByRole('button', { name: String(pg), exact: true }).last();
      if (!(await btn.isVisible().catch(() => false))) break;
      await btn.click(); await p.waitForTimeout(1200);
      await scan();
    }
    if (!chosen) { await this.typeInProviderSearch(''); await p.waitForTimeout(800); return ''; }
    // switch it on ONCE, then re-check by finding the account by NAME again (the list re-arranges after a change,
    // so "the switch at the same position" may already be a different provider)
    const byName = () => this.providerRow(p.getByText(exactName(chosenName)).first().locator('xpath=ancestor::*[.//*[@role="switch"]][1]').getByRole('switch').first()).getByRole('switch').first();
    let okOn = (await (chosen as import('@playwright/test').Locator).getAttribute('aria-checked').catch(() => null)) === 'true';
    for (let attempt = 0; attempt < 3 && !okOn; attempt++) {
      if (attempt === 0) await (chosen as import('@playwright/test').Locator).click({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:265 click { force: true, timeout: 8000 }'));
      else await byName().click({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:266 click { force: true, timeout: 8000 }'));
      await p.waitForTimeout(1200);
      okOn = (await byName().getAttribute('aria-checked').catch(() => null)) === 'true';
    }
    Logger.info('PRODUCT', `Gateway ON: "${chosenName}" (${mode === 'name' ? 'account' : 'gateway'} "${term}")${okOn ? '' : ' - COULD NOT CONFIRM'}`);
    if (!okOn) {
      // a gateway that is not really ON only shows up as a failed checkout much later - ask now instead
      const isOn = async () => (await byName().getAttribute('aria-checked').catch(() => null)) === 'true';
      if (!(await waitForManualStep(p, `Switch on "${chosenName}"`, `In Payment Integrations, switch "${chosenName}" ON. The run carries on by itself.`, isOn))) {
        throw new Error(`Could not switch the payment gateway "${chosenName}" ON.`);
      }
    }
    // every other ACTIVE provider -> OFF. The list re-arranges after each change, so it is read again every time.
    await this.typeInProviderSearch(''); await p.waitForTimeout(1500);
    const isChosen = new RegExp(`^\\s*${chosenName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
    for (let pass = 0; pass < 25; pass++) {
      const on = p.locator('[role="switch"][aria-checked="true"]');
      const n = await on.count();
      let target = -1;
      for (let i = 0; i < n && target < 0; i++) {
        const row = this.providerRow(on.nth(i));
        if ((await row.getByText(isChosen).count().catch(() => 0)) === 0) target = i;
      }
      if (target < 0) break;
      const sw = on.nth(target);
      const nm = await this.rowName(this.providerRow(sw));
      await sw.scrollIntoViewIfNeeded().catch(() => {});
      await sw.click({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:293 click { force: true, timeout: 8000 }'));
      await p.waitForTimeout(900);
      Logger.info('PRODUCT', `Gateway OFF: "${nm}"`);
    }
    await p.waitForTimeout(1200);
    return chosenName;
  }

  /** Names of the providers whose switch is ON (current list page) - used to notice when you pick one by hand. */
  private async activeProviderNames(): Promise<string[]> {
    const on = this.page.locator('[role="switch"][aria-checked="true"]');
    const n = await on.count().catch(() => 0);
    const names: string[] = [];
    for (let i = 0; i < n; i++) names.push(await this.rowName(this.providerRow(on.nth(i))).catch(() => ''));
    return names.filter(Boolean).sort();
  }

  /**
   * MULTI-CURRENCY products: these exact accounts ON (Stripe for USD/EUR, Cashfree + Razorpay for INR), every other
   * provider OFF. Each one is searched by name (any letter case, every page). A missing one -> you are asked.
   */
  private async selectProvidersByName(names: string[]): Promise<void> {
    const p = this.page;
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exact = (x: string) => new RegExp(`^\\s*${esc(x)}\\s*$`, 'i');
    const rowSwitch = (x: string) => this.providerRow(p.getByText(exact(x)).first().locator('xpath=ancestor::*[.//*[@role="switch"]][1]').getByRole('switch').first()).getByRole('switch').first();
    const missing: string[] = [];
    for (const name of names) {
      await this.typeInProviderSearch(name); await p.waitForTimeout(1500);
      let found = await p.getByText(exact(name)).first().isVisible().catch(() => false);
      for (let pg = 2; pg <= 10 && !found; pg++) {
        const btn = p.getByRole('button', { name: String(pg), exact: true }).last();
        if (!(await btn.isVisible().catch(() => false))) break;
        await btn.click(); await p.waitForTimeout(1200);
        found = await p.getByText(exact(name)).first().isVisible().catch(() => false);
      }
      if (!found) { missing.push(name); Logger.warn('PRODUCT', `Gateway "${name}" not found`); continue; }
      let on = (await rowSwitch(name).getAttribute('aria-checked').catch(() => null)) === 'true';
      for (let a = 0; a < 3 && !on; a++) { await rowSwitch(name).click({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:331 click { force: true, timeout: 8000 }')); await p.waitForTimeout(1200); on = (await rowSwitch(name).getAttribute('aria-checked').catch(() => null)) === 'true'; }
      Logger.info('PRODUCT', `Gateway ON: "${name}"${on ? '' : ' - COULD NOT CONFIRM'}`);
    }
    // every other active provider OFF (re-reading the list after each change)
    await this.typeInProviderSearch(''); await p.waitForTimeout(1500);
    const keep = names.map(exact);
    for (let pass = 0; pass < 25; pass++) {
      const actives = p.locator('[role="switch"][aria-checked="true"]'); const n = await actives.count();
      let target = -1;
      for (let i = 0; i < n && target < 0; i++) {
        const row = this.providerRow(actives.nth(i));
        let ours = false; for (const k of keep) if ((await row.getByText(k).count().catch(() => 0)) > 0) { ours = true; break; }
        if (!ours) target = i;
      }
      if (target < 0) break;
      const nm = await this.rowName(this.providerRow(actives.nth(target)));
      await actives.nth(target).click({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:347 click { force: true, timeout: 8000 }')); await p.waitForTimeout(900);
      Logger.info('PRODUCT', `Gateway OFF: "${nm}"`);
    }
    if (missing.length && missing.length === names.length) await waitForManualStep(p, 'Turn on a payment gateway', `None of the chosen gateways were found (${missing.join(', ')}). Switch one on in Payment Integrations, then press Continue.`);
    else if (missing.length) Logger.warn('PRODUCT', `Not on this account (skipped): ${missing.join(', ')} - untick them in Settings -> Product setup -> Gateway accounts`);
  }

  private async setStripeOnlyGateway(): Promise<void> {
    // multi-currency: Stripe (USD/EUR) + Cashfree + Razorpay (INR) - fixed accounts from Settings -> Product setup -> Gateway accounts
    if (process.env.PRODUCT_MULTICURRENCY === '1' && await this.page.getByRole('textbox', { name: /Search providers/i }).first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
      return this.selectProvidersByName((['stripe', 'cashfree', 'razorpay', 'paddle'] as const).filter((k) => gatewayEnabled(k)).map((k) => gatewayAccountName(k)));
    }
    // ---- a "Search providers" box (accounts with many providers, gateways spread over pages): search, switch on, or ask you
    const kind = ((process.env.PRODUCT_GATEWAY || 'stripe').toLowerCase().match(/stripe|razorpay|cashfree|paddle/) || ['stripe'])[0] as 'stripe' | 'razorpay' | 'cashfree' | 'paddle';
    // only on the TEST account (many providers over several pages); the User account (3 gateways) keeps the original toggles
    const search = this.page.getByRole('textbox', { name: /Search providers/i }).first();
    const hasSearch = await search.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
    // EVERY profile: the account name saved in Settings (e.g. "Atul_testing"); not found -> you pick it.
    // Never "the first Stripe by logo": the account can have several Stripe providers (and the user profile is live).
    if (hasSearch) {
      const names = [...new Set([gatewayAccountName(kind), process.env.PRODUCT_GATEWAY_ACCOUNT || ''].filter(Boolean))];
      for (const t of names) if (await this.selectProviderBySearch(t, 'name')) return;
      // NOT "the first Stripe by logo": another account can have many Stripe providers with other names -> you pick it
      const label = kind[0].toUpperCase() + kind.slice(1);
      const why = names.length ? `No ${label} provider named ${names.map((n) => `"${n}"`).join(' / ')} on this account.` : `No ${label} account name is set in Settings -> Product setup -> Gateway accounts.`;
      Logger.warn('PRODUCT', `${why} - waiting for you to pick one`);
      const before = await this.activeProviderNames();
      const picked = async () => { const now = await this.activeProviderNames(); return now.length > 0 && now.join('|') !== before.join('|'); };
      const ok = await waitForManualStep(this.page, `Pick the ${label} payment gateway`,
        `${why} In Payment Integrations, search for the ${label} account you want, switch it ON (and the others off). The run carries on by itself.`, picked);
      if (!ok) throw new Error(`${why} No gateway was picked.`);
      Logger.info('PRODUCT', `Gateway picked by you: ${(await this.activeProviderNames()).join(', ')}`);
      return;
    }
    const toggleSelector = '[role="switch"], input[type="checkbox"], button[class*="toggle" i]';
    await expect(async () => {
      if ((await this.page.locator(toggleSelector).count()) === 0) throw new Error('No toggles rendered on payment step yet');
    }).toPass({ timeout: 20000 });
    await this.page.waitForTimeout(1000);

    const toggles = this.page.locator(toggleSelector);
    const count = await toggles.count();
    const labels: string[] = [];
    for (let i = 0; i < count; i++) {
      labels.push(
        await toggles.nth(i).evaluate((el) => {
          let n: HTMLElement | null = el as HTMLElement;
          for (let k = 0; k < 6 && n; k++) {
            n = n.parentElement;
            const t = (n?.innerText || '').replace(/\s+/g, ' ').trim();
            if (t.length > 2) return t.slice(0, 160);
          }
          return '';
        }).catch(() => '')
      );
    }

    // ---- Payment Integrations with logos (accounts named e.g. "Atul_testing", "SB Live Account"):
    // the gateway is read from each row's LOGO (image file / alt / title), then exactly ONE gateway is turned on.
    const cards = await Promise.all(Array.from({ length: count }, (_, i) => toggles.nth(i).evaluate((el) => {
      let n: HTMLElement | null = el as HTMLElement;
      for (let k = 0; k < 8 && n; k++) { n = n.parentElement; if (n && n.querySelector('img, svg title, [class*="logo" i]')) break; }
      if (!n) return { info: '', hasLogo: false };
      const bits = [n.innerText || ''];
      n.querySelectorAll('img').forEach((im) => bits.push((im as HTMLImageElement).alt || '', (im as HTMLImageElement).src || '', im.getAttribute('title') || ''));
      n.querySelectorAll('[title], [aria-label], svg title').forEach((x) => bits.push(x.getAttribute('title') || x.getAttribute('aria-label') || x.textContent || ''));
      return { info: bits.join(' ').replace(/\s+/g, ' ').slice(0, 600), hasLogo: !!n.querySelector('img, svg') };
    }).catch(() => ({ info: '', hasLogo: false }))));
    const KINDS = ['stripe', 'razorpay', 'cashfree', 'paddle', 'instamojo', 'paystack', 'paypal', 'phonepe', 'payu', 'ccavenue', 'square', 'authorize'];
    const kindOf = (t: string) => KINDS.find((k) => new RegExp(k, 'i').test(t)) || '';
    const kinds = cards.map((c) => kindOf(c.info));
    const wantKind = ((process.env.PRODUCT_GATEWAY || 'stripe').toLowerCase().match(/stripe|razorpay|cashfree|paddle/) || ['stripe'])[0];
    if (isTestAccount() && kinds.some(Boolean)) {
      const candidates = kinds.map((k, i) => (k === wantKind ? i : -1)).filter((i) => i >= 0);
      // 1st: the ACCOUNT NAME from Settings -> Product setup (SB Razorpay / SB Cashfree / your Stripe account), 2nd: the logo
      const accName = (process.env.PRODUCT_GATEWAY_ACCOUNT || gatewayAccountName(wantKind as 'stripe' | 'razorpay' | 'cashfree' | 'paddle')).trim();
      const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const byName = accName ? cards.findIndex((c) => new RegExp(`(^|\\s)${esc(accName)}(\\s|$)`, 'i').test(c.info)) : -1;
      if (byName < 0) {
        // never "the first one of that gateway" - the account may have several (with other names): you pick it
        const why = accName ? `Account "${accName}" is not on Payment Integrations (${candidates.length} ${wantKind} provider(s) found).` : `No ${wantKind} account name is set in Settings -> Product setup -> Gateway accounts.`;
        Logger.warn('PRODUCT', `${why} - waiting for you to pick one`);
        if (!(await waitForManualStep(this.page, `Pick the ${wantKind} payment gateway`, `${why} Switch the ${wantKind} account you want ON (and the others off), then press Continue.`))) throw new Error(`${why} No gateway was picked.`);
        return;
      }
      const target = byName;
      // the wanted one ON first (a product always keeps one active gateway), then every other provider OFF
      const okOn = await this.setToggle(toggles.nth(target), true);
      Logger.info('PRODUCT', `Gateway ON: ${wantKind} - "${cards[target].info.split(/ ACTIVE| INACTIVE|One-Time/)[0].trim().slice(0, 60)}"${okOn ? '' : ' - COULD NOT CONFIRM'}`);
      if (!okOn && !(await waitForManualStep(this.page, `Switch on "${accName}"`, `Switch the ${wantKind} account "${accName}" ON, then press Continue.`, () => this.isToggleOn(toggles.nth(target))))) {
        throw new Error(`Could not switch the payment gateway "${accName}" ON.`);
      }
      for (let i = 0; i < count; i++) {
        if (i === target || !(kinds[i] || cards[i].hasLogo)) continue; // not a provider row -> leave it
        const okOff = await this.setToggle(toggles.nth(i), false);
        Logger.info('PRODUCT', `Gateway OFF: ${kinds[i] || 'other'} - "${cards[i].info.split(/ ACTIVE| INACTIVE|One-Time/)[0].trim().slice(0, 60)}"${okOff ? '' : ' - COULD NOT CONFIRM'}`);
      }
      await this.page.waitForTimeout(1500);
      return;
    }

    // INR single product: only the chosen gateway (Cashfree / Razorpay) ON, everything else OFF
    const onlyGw = (process.env.PRODUCT_GATEWAY || '').toLowerCase();
    if (onlyGw === 'cashfree' || onlyGw === 'razorpay') {
      const want = new RegExp(onlyGw, 'i');
      if (labels.some((l) => want.test(l))) {
        for (let i = 0; i < count; i++) { const on = want.test(labels[i]); const ok = await this.setToggle(toggles.nth(i), on);
          Logger.info('PRODUCT', `Toggle #${i + 1} "${labels[i]}" -> ${on ? `ON (${onlyGw})` : 'OFF'}${ok ? '' : ' - COULD NOT CONFIRM'}`); }
        await this.page.waitForTimeout(1500); return;
      }
      Logger.warn('PRODUCT', `No payment toggle mentions "${onlyGw}" (found: ${labels.join(' | ')}) - waiting for you`);
      if (!(await waitForManualStep(this.page, `Turn on a ${onlyGw} gateway`, `No ${onlyGw} gateway was found on this step. Switch the ${onlyGw} account you want ON (and the others off), then press Continue.`))) {
        throw new Error(`No ${onlyGw} payment gateway found on the product's payment step.`);
      }
      return;
    }
    const STRIPE = /stripe/i;
    const OTHER_GATEWAY = /paypal|razorpay|square|authorize\.?net|braintree|paddle|mollie|cashfree|phonepe|instamojo|payu|ccavenue|paystack|flutterwave|2checkout|payoneer|klarna|coinbase|gateway|merchant/i;
    const hasStripe = labels.some((l) => STRIPE.test(l));
    // the Stripe account saved in Settings -> Product setup -> Gateway accounts (e.g. "Atul_testing")
    const stripeName = (process.env.PRODUCT_GATEWAY_ACCOUNT || gatewayAccountName('stripe') || '').trim();
    const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isNamed = (l: string) => !!stripeName && new RegExp(`(^|\\s)${escRe(stripeName)}(\\s|$)`, 'i').test(l);
    const askPick = async (why: string) => {
      Logger.warn('PRODUCT', `${why} - waiting for you to pick one`);
      if (!(await waitForManualStep(this.page, 'Pick the Stripe payment gateway', `${why} Switch the Stripe account you want ON (and the others off), then press Continue.`))) {
        throw new Error(`${why} No gateway was picked.`);
      }
    };

    // candidates for "the Stripe account": rows that say Stripe, or (no row says Stripe) rows that are not another gateway
    const others = labels.map((l, i) => (OTHER_GATEWAY.test(l) || /cashfree|razorpay|paypal/i.test(l) ? i : -1)).filter((i) => i >= 0);
    const candidates = hasStripe ? labels.map((l, i) => (STRIPE.test(l) ? i : -1)).filter((i) => i >= 0) : labels.map((_, i) => i).filter((i) => !others.includes(i));
    // exactly ONE: the one with the saved account name, else the only candidate; anything else -> you pick (never "the first" / "all")
    const named = candidates.filter((i) => isNamed(labels[i]));
    const chosen = named.length === 1 ? named[0] : candidates.length === 1 ? candidates[0] : -1;
    if (chosen < 0) {
      const found = labels.map((l, i) => `#${i + 1} "${l.slice(0, 50)}"`).join(', ');
      await askPick(candidates.length
        ? `${candidates.length} possible Stripe accounts and none (or several) named "${stripeName || '(no name set)'}" (found: ${found}).`
        : `No Stripe payment toggle found (found: ${found}).`);
      return;
    }

    for (let i = 0; i < count; i++) {
      const label = labels[i];
      // the chosen Stripe account ON; other gateways and other Stripe accounts OFF; anything else left as it is
      const want = i === chosen ? true : candidates.includes(i) || OTHER_GATEWAY.test(label) ? false : null;
      if (want === null) {
        Logger.info('PRODUCT', `Toggle #${i + 1} "${label}" - not a payment gateway, left as it is.`);
        continue;
      }
      const ok = await this.setToggle(toggles.nth(i), want);
      Logger.info('PRODUCT', `Toggle #${i + 1} "${label}" -> ${want ? 'ON (Stripe)' : 'OFF (not Stripe)'}${ok ? '' : ' - COULD NOT CONFIRM'}`);
      if (want && !ok) throw new Error(`Could not switch the Stripe gateway ON ("${label}").`);
    }
    await this.page.waitForTimeout(1500); // let the toggles' own async save settle before Add Pricing
  }

  /** Sets one toggle to on/off, re-checking up to 3 times (clicks during a slow render can no-op). */
  private async setToggle(toggle: Locator, on: boolean): Promise<boolean> {
    await toggle.scrollIntoViewIfNeeded().catch(() => {});
    for (let attempt = 1; attempt <= 3; attempt++) {
      if ((await this.isToggleOn(toggle)) === on) return true;
      await toggle.click({ force: true }).catch(softFail('ProductsPage.ts:511 click { force: true }'));
      await this.page.waitForTimeout(600);
    }
    return (await this.isToggleOn(toggle)) === on;
  }

  /**
   * Enables every toggle/switch rendered on the payment-providers step
   * (gateways, and any other on/off switches on that page), not just a
   * single named gateway. Each switch's own id (headlessui-switch-:rNN:) is
   * React-generated and changes every render, so switches are re-queried by
   * role each pass rather than cached by id or index.
   *
   * Sequence: wait for the switches to actually be hydrated -> for each one
   * still off, click it and re-read its state until confirmed on (retrying
   * up to 3x per switch, since a click during a slow render can land before
   * the switch is wired and silently no-op) -> one final settle wait before
   * handing control back to the Add Pricing step, so pricing UI doesn't race
   * a toggle's own async save.
   */
  private async enableAllPaymentToggles(): Promise<void> {
    const toggleSelector = '[role="switch"], input[type="checkbox"], button[class*="toggle" i]';

    // Wait for at least one switch to actually be hydrated — acting on the
    // list while it's still loading is what caused toggles to no-op.
    await expect(async () => {
      const count = await this.page.locator(toggleSelector).count();
      if (count < 1) {
        throw new Error('No toggles rendered on payment step yet');
      }
    }).toPass({ timeout: 15000, intervals: [300, 500, 800, 1200] });

    const toggleCount = await this.page.locator(toggleSelector).count();
    Logger.info('PRODUCT', `Found ${toggleCount} toggle(s) on the payment step — enabling all.`);

    for (let i = 0; i < toggleCount; i++) {
      const toggle = this.page.locator(toggleSelector).nth(i);
      await toggle.scrollIntoViewIfNeeded().catch(() => {});

      if (!(await seen(toggle, 4000))) {
        Logger.warn('PRODUCT', `Toggle ${i + 1}/${toggleCount} not visible — skipping.`);
        continue;
      }

      let confirmed = false;
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (await this.isToggleOn(toggle)) {
          confirmed = true;
          Logger.info('PRODUCT', attempt === 1
            ? `Toggle ${i + 1}/${toggleCount} already ON.`
            : `Toggle ${i + 1}/${toggleCount} confirmed ON (attempt ${attempt}).`);
          break;
        }
        await toggle.click({ force: true }).catch(softFail('ProductsPage.ts:564 click { force: true }'));
        await this.page.waitForTimeout(500); // let the switch's own state update commit before re-reading it
        if (await this.isToggleOn(toggle)) {
          confirmed = true;
          Logger.info('PRODUCT', `Toggled ${i + 1}/${toggleCount} ON (attempt ${attempt}).`);
          break;
        }
        Logger.warn('PRODUCT', `Toggle ${i + 1}/${toggleCount} click attempt ${attempt}/3 did not register — retrying.`);
      }
      if (!confirmed) {
        Logger.warn('PRODUCT', `Could not confirm toggle ${i + 1}/${toggleCount} switched ON after 3 attempts.`);
      }
    }

    // Let the last toggle's async save settle before moving into Add Pricing.
    await Helpers.waitForAppReady(this.page);
  }

  private async isToggleOn(toggle: Locator): Promise<boolean> {
    const ariaChecked = await toggle.getAttribute('aria-checked').catch(() => null);
    if (ariaChecked !== null) return ariaChecked === 'true';
    const checked = await toggle.isChecked().catch(() => null);
    return checked === true;
  }

  /**
   * Page-wiring stage of the wizard, confirmed via recording:
   * Sales page -> Continue to Checkout -> Checkout page -> Continue to
   * Purchase -> Support Email -> Digital Asset -> Continue -> Continue ->
   * Thank You page -> Save & Continue -> Next -> Back to My Products.
   * Call immediately after createProduct() while still in the wizard.
   */
  public async connectProductPages(
    productName: string,
    projectName: string,
    salesPageName: string,
    checkoutPageName: string,
    supportEmail?: string,
    thankYouPageName: string = 'Thank You'
  ): Promise<void> {
    this.context.recordStep(`Wire Pages for ${productName}`);
    Logger.info('PRODUCT', `Wiring "${productName}" -> Sales: "${salesPageName}", Checkout: "${checkoutPageName}"`);
    await PopupHandler.dismissKnownPopups(this.page);

    // --- Sales page ---
    await this.selectProject(projectName);
    await Helpers.stepDelay(this.page);
    await this.pickDropdownOptionByText(/Select a sales page/i, salesPageName, 'sales page');
    await Helpers.stepDelay(this.page);
    await this.clickIfVisible('Continue to Checkout');
    await Helpers.stepDelay(this.page);

    // --- Checkout page ---
    await this.selectProject(projectName);
    await Helpers.stepDelay(this.page);
    await this.pickDropdownOptionByText(/Default Checkout page|Select a checkout page/i, checkoutPageName, 'checkout page');
    await Helpers.stepDelay(this.page);
    await this.clickIfVisible('Continue to Purchase');
    await Helpers.stepDelay(this.page);

    // --- Purchase / delivery details ---
    const emailInput = this.page.getByRole('textbox', { name: /Support Email/i });
    if (await seen(emailInput, 5000)) {
      await emailInput.click();
      await emailInput.fill(supportEmail || this.context.customerEmail || 'support@qa-automation.test');
      await Helpers.stepDelay(this.page);
    }

    const assetTrigger = this.page.locator('div').filter({ hasText: /Select \/ search your Digital Asset/i }).last();
    if (await seen(assetTrigger, 5000)) {
      const assetMenu = await Helpers.openDropdownAndGetOptions(
        this.page,
        assetTrigger,
        '.absolute.z-10, [role="listbox"]',
        1
      ).catch(() => this.page.locator('.absolute.z-10, [role="listbox"]').first());
      const assetOptions = assetMenu.locator('li, [role="option"], div[class*="cursor-pointer"], p');
      const assetCount = await assetOptions.count();
      if (assetCount > 0) {
        // Per spec: always take the 2nd rendered option (index 1), falling
        // back to the only option if just one renders.
        const targetIndex = assetCount > 1 ? 1 : 0;
        await assetOptions.nth(targetIndex).click({ force: true }).catch(softFail('ProductsPage.ts:646 click { force: true }'));
        Logger.info('PRODUCT', `Selected Digital Asset option index ${targetIndex} of ${assetCount}.`);
      } else {
        Logger.warn('PRODUCT', 'No Digital Asset options found — leaving unset. Product may need a pre-existing asset created first.');
      }
      await Helpers.stepDelay(this.page);
    }

    await this.clickIfVisible('Continue');
    await Helpers.stepDelay(this.page);
    await this.clickIfVisible('Continue');
    await Helpers.stepDelay(this.page);

    // --- Thank You page ---
    // Same dropdown pattern as Sales/Checkout above (pickDropdownOptionByText):
    // open via the trigger, read the actual rendered option text, match by
    // name. The previous version of this block used a different, direct
    // getByRole('listbox', { name: 'Select a Thank you page' }) selector
    // paired with an UNSCOPED getByRole('option') query (matching option
    // elements anywhere on the page, not just inside this dropdown's menu),
    // and always took whatever rendered last instead of matching by name —
    // that selector mismatch is the likely cause of this step intermittently
    // appearing "stuck". Removed in favor of reusing the same helper that
    // already works reliably for Sales/Checkout.
    await this.selectProject(projectName);
    await Helpers.stepDelay(this.page);
    await this.pickDropdownOptionByText(/Select a Thank you page/i, thankYouPageName, 'Thank You page');
    await Helpers.stepDelay(this.page);

    await this.clickIfVisible(SELECTORS.products.saveAndContinueBtn);
    await Helpers.stepDelay(this.page);
    // the rest of the wizard: bumps -> rules (webhook) -> cart abandonment (Settings -> Product setup)
    await this.completeProductSetup(productName).catch((e) => Logger.warn('PRODUCT', `Product setup: ${String((e as Error).message).split('\n')[0]} - carrying on`));
    await this.closeStrayDialogs(); // a setup pop-up left open (e.g. a failed rule) would block "Next"
    await this.clickIfVisible('Next');
    await Helpers.stepDelay(this.page);
    await this.clickIfVisible('Back to My Products');
    await Helpers.stepDelay(this.page);

    Logger.info('PRODUCT', `Finished wiring pass for "${productName}".`);
  }

  /**
   * Selects the project from the "Select / search your project" dropdown by
   * always picking the 2nd rendered option (index 1) rather than matching
   * projectName text — per spec, these pickers should just take the 2nd
   * element in the list. Falls back to the only option if just one renders.
   */
  // ======================================================================== complete product setup
  private async seen(l: import('@playwright/test').Locator, ms: number) { return l.waitFor({ state: 'visible', timeout: ms }).then(() => true).catch(() => false); }
  /** In a dialog if one is open, else the page. */
  private scope() { const d = this.page.getByRole('dialog').last(); return d; }
  private async within<T>(fn: (root: import('@playwright/test').Page | import('@playwright/test').Locator) => Promise<T>) {
    const d = this.scope(); return fn((await d.isVisible().catch(() => false)) ? d : this.page);
  }
  /** Choose `want` in a <select>, a custom list, or radio / card options - whichever the screen uses. */
  private async chooseAny(root: import('@playwright/test').Page | import('@playwright/test').Locator, want: RegExp, what: string): Promise<boolean> {
    const p = this.page;
    const sel = root.locator('select').filter({ has: p.locator('option', { hasText: want }) }).first();
    if (await sel.isVisible().catch(() => false)) {
      const label = ((await sel.locator('option', { hasText: want }).first().textContent()) || '').trim();
      await sel.selectOption({ label }, { timeout: 8000 }).catch(softFail('ProductsPage.ts:706 selectOption { label }, { timeout: 8000 }')); Logger.info('PRODUCT', `${what}: ${label}`); return true;
    }
    const direct = root.getByRole('radio', { name: want }).or(root.getByRole('option', { name: want })).or(root.getByRole('button', { name: want })).or(root.getByText(want)).first();
    if (await direct.isVisible().catch(() => false)) { await direct.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:709 click { timeout: 8000 }')); await p.waitForTimeout(500); Logger.info('PRODUCT', `${what}: ${want.source}`); return true; }
    const opener = root.getByRole('combobox').or(root.getByRole('listbox')).or(root.locator('[class*="select" i][class*="control" i], div:has(> svg)').filter({ hasText: /select|choose/i })).first();
    if (await opener.isVisible().catch(() => false)) {
      await opener.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:712 click { timeout: 8000 }')); await p.waitForTimeout(600);
      const opt = p.getByRole('option', { name: want }).or(p.getByText(want)).last();
      if (await this.seen(opt, 3000)) { await opt.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:714 click { timeout: 8000 }')); Logger.info('PRODUCT', `${what}: ${want.source}`); return true; }
      await p.keyboard.press('Escape').catch(() => {});
    }
    return false;
  }
  private async fillFirst(root: import('@playwright/test').Page | import('@playwright/test').Locator, name: RegExp, value: string): Promise<boolean> {
    const f = root.getByRole('textbox', { name }).or(root.getByRole('spinbutton', { name })).or(root.getByPlaceholder(name)).first();
    if (!(await f.isVisible().catch(() => false))) return false;
    await f.fill(value, { timeout: 8000 }).catch(softFail('ProductsPage.ts:722 fill value, { timeout: 8000 }')); return true;
  }
  private async saveHere(root: import('@playwright/test').Page | import('@playwright/test').Locator) {
    const b = root.getByRole('button', { name: /^\s*(save|add|create|save bump|add bump|save rule|add rule|done|submit)\s*$/i }).last();
    if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:726 click { timeout: 8000 }')); await this.page.waitForTimeout(1800); return true; }
    return false;
  }

  /** Runs a setup section with a time ceiling: if it is exceeded, closes any open pop-up and carries on. */
  private async capped(name: string, ms: number, fn: () => Promise<unknown>) {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'late'>((r) => { timer = setTimeout(() => r('late'), ms); });
    const res = await Promise.race([fn().then(() => 'ok' as const).catch((e) => { Logger.warn('PRODUCT', `${name}: ${String((e as Error).message).split('\n')[0]}`); return 'err' as const; }), late]);
    if (timer) clearTimeout(timer);
    if (res === 'late') {
      Logger.warn('PRODUCT', `${name} took over ${Math.round(ms / 60000)} min - closing any open pop-up and moving on`);
      for (const n of ['Cancel', 'Close']) await this.page.getByRole('button', { name: new RegExp(`^\\s*${n}\\s*$`) }).last().click({ timeout: 3000 }).catch(softFail('ProductsPage.ts:738 click { timeout: 3000 }'));
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.page.waitForTimeout(1500);
    }
  }

  /** The section's own panel (right side) - never the left menu. */
  private pane() {
    const p = this.page;
    // the biggest box around the Next button that does not contain the left menu
    return p.getByRole('button', { name: /^\s*Next\s*$/ }).first()
      .locator('xpath=ancestor::*[not(.//*[normalize-space(.)="General Settings"])][last()]');
  }
  /** Opens a section from the product's left menu (Bump, Set Rules, Email...). */
  private async openSection(name: string): Promise<boolean> {
    const p = this.page;
    const item = p.getByText(new RegExp(`^\\s*${name}\\s*$`)).first();
    if (!(await this.seen(item, 6000))) { Logger.warn('PRODUCT', `Menu item "${name}" not found`); return false; }
    await item.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:756 click { timeout: 8000 }')); await p.waitForTimeout(2500);
    return true;
  }
  /** Ticks every "Enable ..." checkbox / switch in the panel (turns the section on). */
  private async enableIn(pane: import('@playwright/test').Locator, label: RegExp) {
    const boxes = pane.getByRole('checkbox', { name: label }).or(pane.getByRole('switch', { name: label }));
    const n = await boxes.count().catch(() => 0);
    for (let i = 0; i < n; i++) { const b = boxes.nth(i); if (!(await b.isChecked().catch(() => false))) await b.check({ force: true, timeout: 8000 }).catch(async () => b.click({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:763 click { force: true, timeout: 8000 }'))); }
    if (!n) { // a checkbox next to the text (as in Email -> "Enable Cart Abandonment")
      const row = pane.locator('div, label').filter({ hasText: label }).filter({ has: this.page.locator('input[type="checkbox"], [role="checkbox"], [role="switch"]') }).last();
      const cb = row.locator('input[type="checkbox"], [role="checkbox"], [role="switch"]').first();
      if (await cb.count().catch(() => 0)) { if (!(await cb.isChecked().catch(() => false))) await cb.click({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:767 click { force: true, timeout: 8000 }')); return 1; }
    }
    return n;
  }
  private async nextInPane() {
    const btn = this.pane().getByRole('button', { name: /^\s*Next\s*$/ }).first();
    if (await btn.isVisible().catch(() => false)) { await btn.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:773 click { timeout: 8000 }')); await this.page.waitForTimeout(2500); }
  }

  /**
   * After the Thank You page, in this order via the product's left menu:
   *   Bump (2 bumps: Digital Asset + No Delivery) -> Set Rules (webhook for purchase / cart abandonment / opt-ins)
   *   -> Email (tick "Enable Cart Abandonment") -> Next, then back to My Products.
   * Each step works only inside that section's panel. Anything not found is logged and skipped - never stops a run.
   */
  async completeProductSetup(productName: string) {
    const cfg = loadProductSetup();
    if (!cfg.enabled) { Logger.info('PRODUCT', 'Complete product setup is off (Settings -> Product setup)'); return; }
    if (!isTestAccount() && (cfg as any).onUserAccount === false) { Logger.info('PRODUCT', 'Product setup skipped on the User account (Settings -> Product setup)'); return; }
    const p = this.page;
    const res: string[] = [];
    // an AUTOPAY subscription (Stripe bills it as a recurring plan): the app lists no one-time bumps for it -> no bumps
    const autopay = !!this.lastSubscription && /automatic/i.test(this.lastSubscription.renewal);
    if (cfg.bumps && autopay) Logger.info('PRODUCT', 'Bumps skipped: automatic-renewal (autopay) subscription - the app offers no one-time bumps on it');
    if (cfg.bumps && !autopay && (await this.openSection('Bump'))) { await this.capped('Bump', 4 * 60000, () => this.createBumps(cfg)); await this.nextInPane(); res.push('bumps ✓'); await Helpers.captureDiagnosticScreenshot(p, `setup-bump-${productName}`).catch(() => {}); }
    const anyUrl = !!(cfg.webhookUrl || cfg.webhooks.purchase || cfg.webhooks.cartAbandon || cfg.webhooks.optin || (this.lastSubscription && cfg.webhooks.subscription));
    if (cfg.rules && anyUrl && (await this.openSection('Set Rules'))) { await this.capped('Set Rules', 4 * 60000, () => this.setRules(cfg)); await this.closeStrayDialogs(); await this.nextInPane(); res.push('rules ✓'); await Helpers.captureDiagnosticScreenshot(p, `setup-rules-${productName}`).catch(() => {}); }
    else if (cfg.rules && !anyUrl) Logger.warn('PRODUCT', 'Rules skipped: no webhook URL set (Settings -> Product setup)');
    if (cfg.cartAbandonment && (await this.openSection('Email'))) { await this.capped('Email', 60000, () => this.activateCartAbandonment()); await this.nextInPane(); res.push('cart abandonment ✓'); await Helpers.captureDiagnosticScreenshot(p, `setup-email-${productName}`).catch(() => {}); }
    Logger.info('PRODUCT', `Product setup for "${productName}": ${res.join(', ') || 'nothing done'}`);
  }

  /** The open pop-up that contains `marker` (a field) and its buttons. */
  private modalWith(marker: import('@playwright/test').Locator) {
    return marker.locator('xpath=ancestor::*[.//button[normalize-space(.)="Next" or normalize-space(.)="Save" or normalize-space(.)="Cancel" or normalize-space(.)="Close"]][1]');
  }
  /** Picks `want` in the index-th dropdown of `root` - a normal <select>, or the app's own list. */
  private async pickIn(root: import('@playwright/test').Locator, index: number, want: RegExp, what: string, current?: RegExp): Promise<boolean> {
    const p = this.page;
    const sel = root.locator('select').nth(index);
    if (await sel.count().catch(() => 0)) {
      const opts = await sel.locator('option').allTextContents().catch(() => [] as string[]);
      const hit = opts.map((o) => o.trim()).find((o) => want.test(o));
      if (!hit) { Logger.warn('PRODUCT', `${what}: no option like ${want} (options: ${opts.join(', ')})`); return false; }
      await sel.selectOption({ label: hit }, { timeout: 8000 }).catch(softFail('ProductsPage.ts:808 selectOption { label: hit }, { timeout: 8000 }')); Logger.info('PRODUCT', `${what}: ${hit}`); await p.waitForTimeout(600); return true;
    }
    // the app's own dropdown: click it (by its current text, or the index-th dropdown), then the option
    const trig = current ? root.getByText(current).first() : root.locator('[role="combobox"], [aria-haspopup="listbox"], [class*="select" i]').nth(index);
    if (!(await trig.isVisible().catch(() => false))) { Logger.warn('PRODUCT', `${what}: dropdown not found`); return false; }
    await trig.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:813 click { timeout: 8000 }')); await p.waitForTimeout(700);
    const opt = p.getByRole('option', { name: want }).or(p.locator('li, [class*="option" i]').filter({ hasText: want })).first();
    if (!(await this.seen(opt, 4000))) { await p.keyboard.press('Escape').catch(() => {}); Logger.warn('PRODUCT', `${what}: no option like ${want}`); return false; }
    const t = ((await opt.innerText().catch(() => '')) || '').trim(); await opt.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:816 click { timeout: 8000 }')); Logger.info('PRODUCT', `${what}: ${t}`); await p.waitForTimeout(600); return true;
  }
  /** Presses the pop-up's Save / Next until it closes (some pop-ups have more than one step). */
  private async finishModal(modal: import('@playwright/test').Locator, marker: import('@playwright/test').Locator) {
    for (let i = 0; i < 4; i++) {
      const btn = modal.getByRole('button', { name: /^\s*(Save|Next|Submit|Done|Finish|Add)\s*$/i }).last();
      if (!(await btn.isVisible().catch(() => false))) break;
      await btn.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:823 click { timeout: 8000 }')); await this.page.waitForTimeout(2000);
      if (!(await marker.isVisible().catch(() => false))) return true;
    }
    return !(await marker.isVisible().catch(() => false));
  }

  /**
   * NEW bump system: the bumps are made once per run under Products -> Bumps (in a separate tab, so this
   * product wizard is not disturbed), then attached here: "Enable bump offers" -> "Search your bumps" -> select -> Save.
   */
  private static runBumps: string[] = [];
  private async createBumps(cfg: ProductSetup) {
    const p = this.page;
    if (!ProductsPage.runBumps.length) {
      const stamp = `${Date.now()}`.slice(-6);
      // a product with Manual prices in other currencies needs bumps with a price in each of those currencies
      const other = parseCurrencies(process.env.PRODUCT_OTHER_CURRENCIES).map((c) => ({ code: c.code, price: cfg.bumpPrice }));
      const mode = (process.env.PRODUCT_CURRENCY_MODE || (other.length ? 'manual' : '')) as CurrencyMode | '';
      const specs: BumpSpec[] = [{ name: `QA Bump DA ${stamp}`, delivery: 'digital', price: cfg.bumpPrice, otherCurrencies: other, currencyMode: mode || undefined },
                                 { name: `QA Bump ND ${stamp}`, delivery: 'none', price: cfg.bumpPrice, otherCurrencies: other, currencyMode: mode || undefined }];
      const tab = await p.context().newPage();
      try { for (const b of specs) { await new BumpsPage(tab).create(b); ProductsPage.runBumps.push(b.name); } }
      finally { await tab.close().catch(() => {}); }
    }
    const pane = this.pane();
    const enable = p.getByRole('checkbox', { name: /Enable bump offers/i });
    if (await enable.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) { if (!(await enable.isChecked())) await enable.check({ timeout: 8000 }); }
    else await this.enableIn(pane, /Enable bump offers/i);
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // "N selected" under the bump cards (-1 = not shown)
    const selectedCount = async () => { const t = (await p.getByText(/^\s*\d+\s+selected\s*$/i).first().textContent({ timeout: 2000 }).catch(() => '')) || ''; const m = t.match(/(\d+)/); return m ? Number(m[1]) : -1; };
    let attached = 0;
    for (const name of ProductsPage.runBumps) {
      const search = p.getByRole('searchbox', { name: /Search your bumps/i }).or(p.getByRole('textbox', { name: /Search your bumps/i })).first();
      const hasSearch = await search.waitFor({ state: 'visible', timeout: 4000 }).then(() => true).catch(() => false);
      if (hasSearch) {
        // older screen: search -> click the result
        await search.fill(name, { timeout: 8000 }); await search.press('Enter'); await p.waitForTimeout(1500);
        const card = p.getByRole('button', { name: new RegExp(`^${esc(name)}`, 'i') }).first();
        if (await card.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) { await card.click(); attached++; Logger.info('PRODUCT', `Bump attached: ${name}`); }
        else Logger.warn('PRODUCT', `Bump "${name}" not found in "Search your bumps"`);
        await search.fill('', { timeout: 5000 }).catch(softFail('ProductsPage.ts:864 fill "", { timeout: 5000 }'));
        continue;
      }
      // current screen: "Select bump offers" shows every bump as a card with a tick circle - click the card by its exact name
      const label = p.getByText(new RegExp(`^\\s*${esc(name)}\\s*$`, 'i')).first();
      if (!(await label.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false))) {
        Logger.warn('PRODUCT', `Bump "${name}" is not in "Select bump offers"`); continue;
      }
      const before = await selectedCount();
      // the card itself when it is a clickable element; otherwise its tick circle (the radio / checkbox next to the name)
      const card = label.locator('xpath=ancestor::*[self::button or self::label or @role="button" or @role="checkbox" or @role="radio" or @role="option"][1]');
      const tick = label.locator('xpath=ancestor::*[count(.//input[@type="radio" or @type="checkbox"] | .//*[@role="radio" or @role="checkbox"])=1][1]')
        .locator('input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"]').first();
      let ok = false;
      for (let a = 0; a < 3 && !ok; a++) {
        const target = a === 0 ? label : a === 1 && (await card.count().catch(() => 0)) ? card : (await tick.count().catch(() => 0)) ? tick : label;
        await target.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
        await target.click({ timeout: 8000, force: a > 0 }).catch(softFail('ProductsPage.ts:881 click { timeout: 8000, force: a > 0 }'));
        await p.waitForTimeout(1000);
        const now = await selectedCount();
        // the count went up, or (no counter) the name now also shows in "Selected bumps / display order"
        ok = now >= 0 && before >= 0 ? now > before : (await p.getByText(new RegExp(`^\\s*${esc(name)}\\s*$`, 'i')).count().catch(() => 0)) > 1;
      }
      if (ok) { attached++; Logger.info('PRODUCT', `Bump attached: ${name}`); }
      else Logger.warn('PRODUCT', `Clicked bump "${name}" but it did not show as selected`);
    }
    if (!attached && ProductsPage.runBumps.length) {
      // without a bump the wizard will not go on ("Select at least one bump offer, or turn bump offers off"):
      // turn bump offers OFF for this product and carry on (the run's bumps belong on the FE checkout) - ask only if that fails
      let off = false;
      if (await enable.isVisible().catch(() => false)) {
        await enable.uncheck({ timeout: 8000 }).catch(softFail('ProductsPage.ts:894 uncheck { timeout: 8000 }')); await p.waitForTimeout(800);
        // a switch that ignores uncheck(): click it once while it still reads as on
        if (await enable.isChecked().catch(() => false)) { await enable.click({ force: true, timeout: 8000 }).catch(softFail('bump offers switch click')); await p.waitForTimeout(800); } off = !(await enable.isChecked().catch(() => true)); }
      if (off) Logger.warn('PRODUCT', `None of this run's bumps (${ProductsPage.runBumps.join(', ')}) could be attached here - bump offers turned OFF for this product.`);
      else await waitForManualStep(p, 'Select a bump offer', `Under "Select bump offers", tick ${ProductsPage.runBumps.map((n) => `"${n}"`).join(' and ')} (or turn bump offers off), then press Continue.`, async () => (await selectedCount()) > 0 || !(await enable.isChecked().catch(() => true)));
    }
    const save = p.getByRole('button', { name: /^\s*Save\s*$/ }).last();
    if (await save.isVisible().catch(() => false)) { await save.click({ timeout: 8000 }); await p.waitForTimeout(2000); }
  }

  /** Set Rules: Set Product Rules -> When <event> -> Use Webhook -> Webhook Name + URL -> Save (one per event). */
  /**
   * Set Rules (NEW pop-up "Create automation rule"): Set Product Rules -> WHEN <event> (for all pricing options)
   * -> THEN card "Send a webhook" -> webhook name + URL -> "Save rule". One rule per event. Also handles the old pop-up.
   */
  private async setRules(cfg: ProductSetup) {
    const p = this.page;
    const events: [boolean, RegExp, string, string][] = [[cfg.triggers.purchase, /purchased/i, 'Product purchased', webhookFor(cfg, 'purchase')],
      [cfg.triggers.cartAbandon, /abandon/i, 'Cart abandonment', webhookFor(cfg, 'cartAbandon')], [cfg.triggers.optin, /^(?!.*subscription).*(opts? ?-?in|optin|subscri|lead|sign ?up|form submit)/i, 'Opt-in', webhookFor(cfg, 'optin')]];
    // a SUBSCRIPTION product: purchase + every subscription event -> the subscription URL (e.g. the Google Sheet's Apps Script),
    // so the subscription tests can read each event back from the sheet
    const subUrl = (cfg.webhooks && cfg.webhooks.subscription) || '';
    if (this.lastSubscription && subUrl && cfg.triggers.subscription !== false) {
      events[0][3] = subUrl;
      const subEvents: [RegExp, string][] = [[/^\s*subscription is renewed\s*$/i, 'Subscription renewed'], [/^\s*subscription payment fails\s*$/i, 'Subscription payment fails'],
        [/^\s*subscription is cancelled\s*$/i, 'Subscription cancelled'], [/^\s*subscription is paused\s*$/i, 'Subscription paused'],
        [/^\s*subscription is resumed\s*$/i, 'Subscription resumed'], [/^\s*subscription expires or completes\s*$/i, 'Subscription expires']];
      if (this.lastSubscription.trialDays) subEvents.push([/^\s*free trial converts to paid\s*$/i, 'Trial converts'], [/^\s*free trial is ending\s*$/i, 'Trial ending']);
      for (const [re, label] of subEvents) events.push([true, re, label, subUrl]);
    }
    for (const [on, when, label, url] of events) {
      if (!on) continue;
      if (!url) { Logger.warn('PRODUCT', `Rules: no webhook URL for "${label}" - skipped`); continue; }
      // the wizard's panel, or (a product's edit page, no wizard "Next") the main area
      const add = this.pane().getByRole('button', { name: /Set Product Rules|Add (a )?rule|New rule/i }).or(p.locator('main').getByRole('button', { name: /Set Product Rules|Add (a )?rule|New rule/i })).first();
      if (!(await this.seen(add, 6000))) { Logger.warn('PRODUCT', 'Rules: no "Set Product Rules" button'); return; }
      await add.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:916 click { timeout: 8000 }'));
      const title = p.getByText(/Create automation rule|Set rules to your product/i).last();
      if (!(await this.seen(title, 10000))) { Logger.warn('PRODUCT', 'Rules: the rule pop-up did not open'); return; }
      const modal = title.locator('xpath=ancestor::*[.//button[normalize-space(.)="Close" or normalize-space(.)="Save rule" or normalize-space(.)="Save"]][1]');
      const closeIt = async () => { await modal.getByRole('button', { name: /^\s*Close\s*$/i }).click({ timeout: 5000 }).catch(softFail('ProductsPage.ts:920 click { timeout: 5000 }')); await p.waitForTimeout(800); };
      // WHEN: the event (the first dropdown; "for all pricing options" stays as it is)
      if (!(await this.pickIn(modal, 0, when, `Rule "When" (${label})`, /^\s*product is purchased\s*$/i))) {
        Logger.warn('PRODUCT', `Rules: "${label}" is not an option in "When" - skipped`); await closeIt(); continue;
      }
      // THEN: the "Send a webhook" card (new) - or the old "Use -> Webhook" dropdown
      const card = modal.getByText(/^\s*Send a webhook\s*$/i).first();
      if (await this.seen(card, 4000)) { await card.click({ timeout: 8000 }); await p.waitForTimeout(1000); Logger.info('PRODUCT', 'Rule action: Send a webhook'); }
      else await this.pickIn(modal, 2, /webhook/i, 'Rule "Use"', /Select an autorespon|^\s*Webhook\s*$/i);
      const wUrl = modal.getByPlaceholder(/webhook url|endpoint|https?:/i).or(modal.getByRole('textbox', { name: /webhook url|endpoint|^url$/i })).first();
      const wName = modal.getByPlaceholder(/webhook name|name/i).or(modal.getByRole('textbox', { name: /webhook name|^name$/i })).first();
      if (!(await this.seen(wUrl, 8000))) { Logger.warn('PRODUCT', `Rules: no webhook URL field for "${label}"`); await closeIt(); continue; }
      if (await wName.isVisible().catch(() => false)) await wName.fill(`QA ${label} webhook`, { timeout: 8000 }).catch(softFail('ProductsPage.ts:932 fill "QA ${label} webhook", { timeout: 8000 }'));
      await wUrl.fill(url, { timeout: 8000 });
      const save = modal.getByRole('button', { name: /^\s*(Save rule|Save)\s*$/i }).last();
      await save.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:935 click { timeout: 8000 }'));
      const closed = await title.waitFor({ state: 'hidden', timeout: 10000 }).then(() => true).catch(() => false);
      Logger.info('PRODUCT', closed ? `Rule saved: ${label} -> ${url}` : `Rule "${label}": the pop-up did not close (check the fields)`);
      if (!closed) await closeIt();
    }
  }

  /** Closes any pop-up left open over the wizard (a rule / bump dialog after an error): its Close / Cancel button, else Escape. */
  private async closeStrayDialogs() {
    const p = this.page;
    for (let i = 0; i < 3; i++) {
      const dlg = p.locator('[role="dialog"], [id^="headlessui-dialog-panel"]').filter({ visible: true }).last();
      if (!(await seen(dlg, 800))) return;
      const btn = dlg.getByRole('button', { name: /^\s*(Close|Cancel)\s*$/i }).last();
      if (await btn.isVisible().catch(() => false)) await btn.click({ timeout: 5000 }).catch(softFail('closeStrayDialogs Close'));
      else await p.keyboard.press('Escape').catch(() => { /* nothing to close */ });
      await p.waitForTimeout(700);
      Logger.info('PRODUCT', 'Closed a pop-up that was left open');
    }
  }

  /** Email -> "Enable Cart Abandonment": tick it (the box, or its label), confirm it is ticked. */
  private async activateCartAbandonment() {
    const p = this.page;
    const label = /Enable Cart Abandonment/i;
    const box = p.getByRole('checkbox', { name: label }).or(p.getByRole('switch', { name: label }))
      .or(p.locator('div, label').filter({ hasText: label }).locator('input[type="checkbox"], [role="checkbox"], [role="switch"]')).first();
    const isOn = async () => (await box.isChecked().catch(() => false)) || (await box.getAttribute('aria-checked').catch(() => null)) === 'true';
    if (!(await box.waitFor({ state: 'attached', timeout: 10000 }).then(() => true).catch(() => false))) {
      Logger.warn('PRODUCT', 'Cart abandonment: "Enable Cart Abandonment" not found'); return;
    }
    for (let a = 0; a < 3 && !(await isOn()); a++) {
      if (a === 0) await box.check({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:953 check { force: true, timeout: 8000 }'));
      else if (a === 1) await box.click({ force: true, timeout: 8000 }).catch(softFail('ProductsPage.ts:954 click { force: true, timeout: 8000 }'));
      else await p.getByText(label).first().click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:955 click { timeout: 8000 }')); // the label also ticks it
      await p.waitForTimeout(800);
    }
    Logger.info('PRODUCT', (await isOn()) ? 'Cart abandonment: enabled' : 'Cart abandonment: could not confirm it is ticked');
  }



  /** In the open dialog if there is one, otherwise the section's panel (never the left menu). */
  private async withinPane<T>(fn: (root: import('@playwright/test').Locator) => Promise<T>) {
    const d = this.page.getByRole('dialog').last();
    return fn((await d.isVisible().catch(() => false)) ? d : this.pane());
  }
  /** A currency dropdown with a search box: Search -> "inr" -> option "INR (₹)". */
  private async pickCurrency(code: string, what: string) {
    const p = this.page;
    const C = code.toUpperCase();
    // the product's CURRENCY field (General Settings): the dropdown right after its label
    const label = p.getByText(/^\s*Currency\s*\*?\s*$/i).first();
    const field = label.locator('xpath=following::*[self::select or self::button or @role="combobox" or @role="listbox"][1]');
    const shows = async () => new RegExp(`\\b${C}\\b`).test(((await field.innerText().catch(() => '')) || '') + ' ' + ((await field.inputValue().catch(() => '')) || ''));
    if (!(await label.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false))) {
      Logger.warn('PRODUCT', 'No "Currency" field found');
      await waitForManualStep(p, `Set the product currency to ${C}`, `In General Settings, set CURRENCY to ${C}, then press Continue.`);
      return;
    }
    for (let attempt = 1; attempt <= 2 && !(await shows()); attempt++) {
      if ((await field.evaluate((e) => e.tagName).catch(() => '')) === 'SELECT') {
        const opt = (await field.locator('option').allTextContents()).map((t) => t.trim()).find((t) => new RegExp(`^${C}\\b|\\(${C}\\)`).test(t));
        if (opt) await field.selectOption({ label: opt }, { timeout: 8000 }).catch(softFail('ProductsPage.ts:984 selectOption { label: opt }, { timeout: 8000 }'));
      } else {
        await field.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:986 click { timeout: 8000 }'));
        await p.waitForTimeout(700);
        // the dropdown's own search box (the newest one shown), never a search box elsewhere on the page
        const search = p.getByRole('textbox', { name: 'Search', exact: true }).or(p.locator('input[placeholder="Search" i]')).last();
        if (await search.isVisible().catch(() => false)) await search.fill(C.toLowerCase(), { timeout: 8000 }).catch(softFail('ProductsPage.ts:990 fill C.toLowerCase(), { timeout: 8000 }'));
        const opt = p.getByRole('option', { name: new RegExp(`^${C} \\(|\\(${C}\\)`) }).first();
        if (await opt.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false)) await opt.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:992 click { timeout: 8000 }'));
      }
      await p.waitForTimeout(800);
    }
    if (!(await shows())) {
      await waitForManualStep(p, `Set the product currency to ${C}`, `In General Settings, set CURRENCY to ${C}, then press Continue.`, shows);
    }
    Logger.info('PRODUCT', `${what}: ${C}${(await shows()) ? '' : ' (could not confirm)'}`);
  }


  /** Recorded: switch "Sell in other currencies" -> Manual (set the exact price) -> currency + "Price in XXX" (+ Add currency for more). */
  /**
   * "Sell in other currencies": switch on -> the pricing option ->
   *   manual       : one row per currency with its own price (+ its gateway)
   *   auto-choose  : pick the currencies (converted from the USD base price at the market rate)
   *   auto-visitor : nothing else to pick (each visitor sees their local currency)
   * The bump step later uses the same option (and the same currencies).
   */
  private async sellInOtherCurrencies(list: { code: string; price: string }[], mode: CurrencyMode = 'manual', autoCodes: string[] = [], o: { noMode?: boolean } = {}) {
    const p = this.page;
    const sw = p.getByRole('switch', { name: /Sell in other currencies/i });
    await sw.waitFor({ state: 'visible', timeout: 15000 });
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click({ timeout: 8000 });
    await p.waitForTimeout(800);
    // RULE: automatic conversion only when the main price is in USD (it keeps every gateway above its minimum amount)
    const base = (process.env.PRODUCT_BASE_CURRENCY || 'INR').toUpperCase();
    if (mode !== 'manual' && base !== 'USD') {
      Logger.warn('PRODUCT', `Automatic currency conversion needs the main price in USD (this product is ${base}) - using Manual prices instead`);
      mode = 'manual';
      if (!list.length) list = [{ code: 'USD', price: '1' }, { code: 'EUR', price: '1' }].filter((c) => c.code !== base);
    }
    if (!o.noMode) await chooseCurrencyMode(p, mode); // a SUBSCRIPTION has no mode choice: its other currencies are always manual prices
    if (mode === 'manual') {
      // the first currency row is usually pre-added (e.g. "UAE Dirham (AED)") - it is changed, not left as AED
      await this.acceptBaseCurrency('INR'); // INR pricing: SB Cashfree + SB Razorpay (when the screen has "Accept INR with")
      await setManualCurrencyPrices(p, list, (code) => this.acceptCurrencyWith(code));
      process.env.PRODUCT_OTHER_CURRENCIES = list.map((c) => `${c.code.toUpperCase()}:${c.price}`).join(',');
    } else if (mode === 'auto-choose') {
      await chooseAutoCurrencies(p, autoCodes);
      for (const c of autoCodes) await this.acceptCurrencyWith(c);
      process.env.PRODUCT_OTHER_CURRENCIES = autoCodes.map((c) => `${c.toUpperCase()}:1`).join(',');
    } else {
      // "ACCEPT VISITORS' CURRENCIES WITH": tick the gateways named in Settings (else Save & Continue is blocked)
      await this.acceptCurrencyWith('visitors', true);
      process.env.PRODUCT_OTHER_CURRENCIES = '';
    }
    process.env.PRODUCT_CURRENCY_MODE = mode;
  }

  /**
   * Recorded: under each extra currency, "Accept USD with" lists the product's gateways as checkboxes,
   * e.g. "Stripe (garima)", "Paddle (test by atul)" -> tick the Stripe one (the Test account's Stripe account
   * when it is there). Nothing to tick -> you are asked to tick a gateway.
   */
  /**
   * "Accept USD with" (one block per currency): tick EXACTLY these accounts -
   *   INR -> Cashfree (SB Cashfree) + Razorpay (SB Razorpay);  USD / EUR / others -> Stripe (Atul_testing).
   * Never another account of the same gateway. A missing one -> you are asked.
   */
  private async acceptCurrencyWith(code: string, visitors = false) {
    const p = this.page;
    const c = code.toUpperCase();
    await p.waitForTimeout(800);
    // per currency: INR -> Cashfree / Razorpay, others -> Stripe / Paddle; visitor's currency -> every gateway named in Settings
    const kinds = (visitors ? ['stripe', 'cashfree', 'razorpay', 'paddle'] : c === 'INR' ? ['cashfree', 'razorpay'] : ['stripe', 'paddle']).filter((k) => gatewayEnabled(k as 'stripe'));
    if (!kinds.length) { Logger.info('PRODUCT', `No gateway chosen for ${c} in Settings - nothing to tick`); return; }
    const label = visitors ? p.getByText(/Accept\s+visitors'?\s*currencies\s+with/i).last() : p.getByText(new RegExp(`Accept\\s+${c}\\s+with`, 'i')).last();
    if (!(await label.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false))) { Logger.info('PRODUCT', `No "Accept ${c} with" choice - nothing to tick`); return; }
    const block = label.locator('xpath=ancestor::*[.//input[@type="checkbox"] or .//*[@role="checkbox"] or .//button][1]');
    // "1 of 2 gateways" -> 1; "Needs a gateway" / "No payment method" -> 0; nothing shown -> -1 (unknown)
    const counter = async () => { const t = (await block.innerText().catch(() => '')) || ''; const m = t.match(/(\d+)\s+of\s+\d+\s+gateway/i);
      return m ? Number(m[1]) : /needs a gateway|no payment method|pick at least one/i.test(t) ? 0 : -1; };
    let ticked = 0;
    for (const kind of kinds) {
      const acct = gatewayAccountName(kind as 'stripe');
      const esc = acct.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // a chip "Stripe atul_testing" / "Stripe (atul_testing)" - or a checkbox with that name
      const re = new RegExp(`^[^A-Za-z0-9]*${kind}\\s*\\(?\\s*${esc}\\s*\\)?[^A-Za-z0-9]*$`, 'i'); // a tick / circle icon in front is fine
      const chip = block.getByRole('checkbox', { name: re }).or(block.locator('label, button, [role="button"], [role="checkbox"], div, span').filter({ hasText: re })).last();
      if (!(await chip.isVisible().catch(() => false))) { Logger.info('PRODUCT', `${kind} (${acct}) is not offered for ${c} - skipped`); continue; }
      // the chip's REAL state when it has one (checkbox / aria / data-state) - never guessed from its colours
      const state = async (): Promise<boolean | null> => chip.evaluate((el) => {
        const n = (el.closest('label, button, [role="checkbox"], [role="button"]') || el) as HTMLElement;
        const box = (n.matches('input[type="checkbox"]') ? n : n.querySelector('input[type="checkbox"]')) as HTMLInputElement | null;
        if (box) return box.checked;
        for (const a of ['aria-checked', 'aria-pressed']) { const v = n.getAttribute(a); if (v === 'true') return true; if (v === 'false') return false; }
        const ds = n.getAttribute('data-state'); if (ds === 'checked' || ds === 'on') return true; if (ds === 'unchecked' || ds === 'off') return false;
        return null;
      }).catch(() => null);
      const s0 = await state();
      if (s0 !== true) {
        const before = await counter();
        await chip.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:1085 click { timeout: 8000 }'));
        await p.waitForTimeout(900);
        const after = await counter();
        if (before >= 0 && after >= 0 && after < before) {
          // it was already ticked and the click un-ticked it: click again to turn it back on
          await chip.click({ timeout: 8000 }).catch(softFail('ProductsPage.ts:1090 click { timeout: 8000 }')); await p.waitForTimeout(900);
        } else if (!(before >= 0 && after > before) && (await state()) !== true && s0 === false) {
          Logger.warn('PRODUCT', `${kind} (${acct}) for ${c}: could not confirm it is ticked`); continue;
        }
      }
      ticked++;
      Logger.info('PRODUCT', `Accept ${c} with: ${kind} (${acct})`);
    }
    // ask you only when this currency would have no gateway at all
    if (!ticked && (await counter()) <= 0) await waitForManualStep(p, `A gateway for ${c}`, `Under "Accept ${c} with", tick a gateway (${kinds.join(' / ')}), then press Continue.`);
  }

  /** The base (INR) price: "Accept INR with" -> SB Cashfree + SB Razorpay, when the screen offers it. */
  private async acceptBaseCurrency(code = 'INR') {
    if (await this.page.getByText(new RegExp(`Accept\\s+${code}\\s+with`, 'i')).first().isVisible().catch(() => false)) await this.acceptCurrencyWith(code);
  }

  private lastProjectName = '';
  private retryingPagePick = false;
  /** "Select / search your project" -> the project BY NAME (utils/dropdown: waits for the 600+ list, re-opens, never another project). */
  private async selectProject(projectName: string): Promise<void> {
    if (projectName) this.lastProjectName = projectName;
    const trigger = this.page.locator('div').filter({ hasText: /^Select \/ search your project$/ }).last();
    try {
      const got = await pickOption(this.page, trigger, { option: projectName, what: 'project', exact: false, waitMs: 20000, attempts: 3, optional: true, triggerMs: 5000,
        log: (m) => Logger.info('PRODUCT', m) });
      if (got === null) return; // project already selected / not on this step
      Logger.info('PRODUCT', `Selected project "${got}".`);
    } catch (e) {
      if (!(e instanceof DropdownError)) throw e;
      Logger.warn('PRODUCT', e.message);
      // never pick "some other project": that wires the product to the wrong pages and every later step fails
      const ok = await waitForManualStep(this.page, `Select the project "${projectName}"`,
        `In "Select / search your project", pick "${projectName}" (the list did not load it), then press Continue.`,
        async () => !(await trigger.isVisible().catch(() => false)));
      if (!ok) throw new Error(`Project "${projectName}" could not be selected in the product's page picker`);
      Logger.info('PRODUCT', `Project "${projectName}" selected by hand.`);
    }
  }

  /**
   * A page picker ("Select a sales page", checkout, Thank You) -> THIS product's page by name (utils/dropdown).
   * Exact name first, "contains" next (e.g. "OTO1 Sales (Published)"). Not in the list: the list belongs to another project ->
   * choose the project again by name and retry once; still not there -> ask (it never takes "the 2nd option": that wired
   * OTO1 to "FE Sales" before).
   */
  private async pickDropdownOptionByText(triggerPattern: RegExp, targetText: string, description: string): Promise<void> {
    const trigger = this.page.locator('div').filter({ hasText: triggerPattern }).last();
    try {
      const got = await pickOption(this.page, trigger, { option: targetText, what: description, exact: false, waitMs: 15000, attempts: 2, optional: true, triggerMs: 5000,
        log: (m) => Logger.info('PRODUCT', m) });
      if (got === null) { Logger.warn('PRODUCT', `Dropdown matching ${triggerPattern} not found — ${description} wiring skipped.`); return; }
      Logger.info('PRODUCT', `Selected ${description} option "${got}".`);
    } catch (e) {
      if (!(e instanceof DropdownError)) throw e;
      if (!this.retryingPagePick && this.lastProjectName) {
        Logger.warn('PRODUCT', `${e.message} - choosing project "${this.lastProjectName}" again by name and retrying.`);
        this.retryingPagePick = true;
        try { await this.selectProject(this.lastProjectName); await this.page.waitForTimeout(1500); return await this.pickDropdownOptionByText(triggerPattern, targetText, description); }
        finally { this.retryingPagePick = false; }
      }
      Logger.warn('PRODUCT', e.message);
      const ok = await waitForManualStep(this.page, `Select the ${description} "${targetText}"`,
        `In the ${description} dropdown pick "${targetText}" (it was not in the list: ${e.offered.slice(0, 6).join(', ') || 'empty'}), then press Continue.`,
        async () => !(await trigger.isVisible().catch(() => false)));
      if (!ok) throw new Error(`${description} "${targetText}" could not be selected`);
    }
  }

  private async clickIfVisible(name: string | RegExp, timeout: number = 6000): Promise<boolean> {
    const btn = this.page.getByRole('button', { name, exact: false }).first();
    if (await seen(btn, timeout)) {
      await btn.click();
      await this.page.waitForTimeout(400);
      return true;
    }
    Logger.warn('PRODUCT', `Expected button "${name}" was not visible — step skipped.`);
    return false;
  }
}
