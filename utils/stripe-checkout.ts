import { Frame, Locator, Page } from '@playwright/test';
import { Logger } from './logger';
import { waitForManualStep } from './manual-assist';
import { solveCaptchaIfPresent } from './captcha';
import { ME, testEmail } from './my-details';
import { softFail } from './soft';
import { markPaid } from './flow-reporter';
import { gatewayEnabled } from './account-profile';

/**
 * ONE Stripe checkout for every checkout page (membership, funnel, single product).
 * Same steps and the same test card as the working membership purchase.
 */
/** The checkout's submit button: "Complete Order", and template wordings like "Complete My Order ->".
 *  NOT "Complete My Merchandise Order" (a scroll-to button in another section of some templates). */
export const COMPLETE_ORDER = /complete\s*(my\s+)?order/i;
export const TEST_CARD = { number: '4242 4242 4242 4242', expiry: '02 / 36', cvc: '225', postal: '248001' };

export interface Buyer {
  name: string;
  email: string;
  phone?: string;
  address?: string;
  city?: string;
}

/** Unique buyer, same format as membership: "<first name> Xxxxx" / <test email>+xxxxxxxx@<domain> */
export function newBuyer(): Buyer {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const pick = (n: number) => Array.from({ length: n }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  const suffix = pick(5);
  return { name: `${ME.firstName} ${suffix[0].toUpperCase()}${suffix.slice(1)}`, email: testEmail(pick(8)) };
}
/** the buyer whose details were filled in last (read by utils/backend-check.ts) */
export let lastBuyer: Buyer | null = null;

/**
 * Checkout page: First Name, Email ID (+ Phone / Billing / City / State / Country when shown)
 * -> plan option -> Terms -> Stripe (#stripe-ref-0, radio, "Stripe" text) -> WAIT for the card
 * -> card -> Complete Order -> waits until the page moves on.
 */
/**
 * Pays on a checkout page. If that fails (card fields don't load, Complete Order doesn't go
 * through...), asks you to finish the checkout by hand and continues once the page moves on.
 */
export async function payOnStripeCheckout(page: Page, buyer: Buyer, card = TEST_CARD): Promise<void> {
  const start = page.url();
  for (let attempt = 1; ; attempt++) {
  try {
    await payOnStripeCheckoutSteps(page, buyer, card);
    return;
  } catch (err) {
    // Stripe's own script (js.stripe.com) never downloaded - a network problem on this PC, not the app: reload the
    // checkout and try again (up to 3 times) before asking for a manual step
    // (the script itself, or only its card frame - both come from js.stripe.com)
    const noStripe = /did not load/i.test(String(err instanceof Error ? err.message : err));
    if (noStripe && attempt <= 3) {
      const scriptOk = await page.evaluate(() => typeof (window as any).Stripe !== 'undefined').catch(() => false);
      // NOT a network problem when the checkout has no payment part at all: no gateway choice, no Stripe script / frame,
      // no card field (seen: a gallery "Complete Your Booking" template whose button only says "Your data successfully saved")
      const paymentParts = await page.locator('#stripe-ref-0, #cashfree-ref-0, #razorpay-ref-0, #paddle-ref-0, iframe[src*="stripe"], script[src*="stripe"], input[name*="card" i]')
        .count().catch(() => 1);
      if (!scriptOk && paymentParts === 0) {
        const shot = `test-results/checkout-no-payment-${Date.now()}.png`;
        await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
        throw new Error(`This checkout page has NO payment section (no Stripe / Cashfree / Razorpay / Paddle, no card field) - ` +
          `its template only collects the details, so no order can be paid here. Use a checkout with the app's "Order Form" element. (${page.url().split('?')[0]}, screenshot: ${shot})`);
      }
      Logger.warn('CHECKOUT', `Stripe's ${scriptOk ? 'card frame' : 'script'} (js.stripe.com) did not load - network problem on this PC; reloading the checkout (try ${attempt}/3)`);
      await page.waitForTimeout(5000 * attempt);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => { /* retried below */ });
      await page.waitForTimeout(3000);
      continue;
    }
    Logger.warn('CHECKOUT', `Checkout failed: ${String(err instanceof Error ? err.message : err).split('\n')[0]}`);
    const why = String(err instanceof Error ? err.message : err).split('\n')[0].slice(0, 160);
    const clicked = /ORDER_CLICKED/.test(why);
    const done = await waitForManualStep(page, 'Finish this checkout by hand',
      clicked
        ? `Complete Order was ALREADY clicked (${why.replace('ORDER_CLICKED: ', '')}). Check whether the order went through (Sales / the buyer's email) BEFORE clicking again - a second click can place a second order.`
        : `The test stopped at: ${why}. Fill the form, choose Stripe, card ${card.number} / ${card.expiry} / ${card.cvc}, then Complete Order.`,
      async () => page.url() !== start && !(await checkoutFormBox(page).isVisible().catch(() => false)));
    if (!done) throw err;
    return;
  }
  }
}

async function payOnStripeCheckoutSteps(page: Page, buyer: Buyer, card = TEST_CARD): Promise<void> {
  // 0. Stripe FIRST (before anything else), so another gateway (e.g. Cashfree) is never the one in use
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  const stripeOpt = page.locator('#stripe-ref-0').or(page.getByRole('radio', { name: /stripe/i })).first();
  // (on a 2-step form it is hidden on step 1 - then it is chosen on step 2 below)
  if (await stripeOpt.waitFor({ state: 'attached', timeout: 15000 }).then(() => true).catch(() => false) && (await stripeOpt.isVisible().catch(() => false)))
    await selectStripe(page).catch(() => {});

  // 1. Details (name, email, phone... - each checked after typing)
  await fillBuyerDetails(page, buyer);
  // 2-STEP order form (Double Order Form): contact details first, then a "Next"-type button shows the payment part.
  // Only pressed when the payment part is NOT visible yet - a normal one-step checkout is untouched.
  await goToPaymentStepIfTwoStep(page, buyer);
  // MULTI-CURRENCY checkout: "Pay in INR | USD | EUR" -> the chosen currency (before the gateway / card)
  if (process.env.CHECKOUT_CURRENCY) await chooseCheckoutCurrency(page, process.env.CHECKOUT_CURRENCY);
  // the run's gateway is Paddle -> pay with Paddle (you), even when Stripe is also offered
  if (process.env.PRODUCT_GATEWAY === 'paddle' && await page.locator('#paddle-ref-0').or(page.getByRole('radio', { name: /paddle/i })).first().isVisible().catch(() => false)) {
    Logger.info('CHECKOUT', 'Gateway for this run: Paddle'); await payWithGateway(page, buyer, 'paddle'); return;
  }
  // no Stripe for this currency (e.g. INR on a multi-currency product) -> Cashfree / Razorpay / Paddle, paid by you
  await gatewayOptions(page).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  // wait for STRIPE itself (a few seconds): another gateway can render first - a one-time look switched to Cashfree by mistake
  const hasStripe = await stripeOpt.waitFor({ state: 'visible', timeout: gatewayEnabled('stripe') ? 10000 : 2000 }).then(() => true).catch(() => false);
  if (!hasStripe) {
    // only a gateway whose account name is filled in (Settings -> Product setup -> Gateway accounts) may be used
    const offered = async (k: 'cashfree' | 'razorpay' | 'paddle') => gatewayEnabled(k) && (await page.locator(`#${k}-ref-0`).or(page.getByRole('radio', { name: new RegExp(k, 'i') })).first().isVisible().catch(() => false));
    const gw = (await offered('cashfree')) ? 'cashfree' : (await offered('razorpay')) ? 'razorpay' : (await offered('paddle')) ? 'paddle' : '';
    if (gw) { Logger.info('CHECKOUT', `No Stripe here - paying with ${gw}`); await payWithGateway(page, buyer, gw); return; }
  }

  // 2. Plan option (a .form-check with a radio that is not Terms / a gateway)
  const plan = page.locator('.form-check').filter({ hasNotText: /terms|stripe|paypal|razorpay|cashfree|phonepe|payu|instamojo|gateway/i }).filter({ has: page.locator('input[type="radio"]') }).first();
  if ((await plan.isVisible().catch(() => false)) && !(await plan.locator('input[type="radio"]').first().isChecked().catch(() => false))) {
    await plan.click({ timeout: 5000 }).catch(softFail('stripe-checkout.ts:83 click { timeout: 5000 }'));
  }

  // 3. Terms
  const terms = page.getByRole('checkbox', { name: /I agree to the Terms/i });
  if (await terms.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) {
    await terms.check({ timeout: 5000 }).catch(async () => terms.click({ force: true }).catch(softFail('stripe-checkout.ts:89 click { force: true }')));
  }

  // 4. Stripe FIRST, even when other gateways are shown: #stripe-ref-0 -> radio -> "Stripe" text,
  //    then confirm Stripe really is the selected gateway before touching the card.
  await selectStripe(page);

  // 5. Card (combined field or separate number / expiry / CVC frames)
  await fillStripeCard(page, card);

  // 6. Complete Order
  const before = page.url();
  const complete = page.getByRole('link', { name: COMPLETE_ORDER }).or(page.getByRole('button', { name: COMPLETE_ORDER }))
    .or(page.locator('input[type="submit"][value*="complete" i]')).first();
  // the button can show late (the card frame validates, bumps / prices re-render): scroll to it and allow 45s,
  // and keep a screenshot when it never shows (this stop happened now and then with no picture to see why)
  await complete.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => page.mouse.wheel(0, 3000).catch(() => {}));
  if (!(await complete.waitFor({ state: 'visible', timeout: 45000 }).then(() => true).catch(() => false))) {
    const shot = `test-results/complete-order-missing-${Date.now()}.png`;
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    throw new Error(`The "Complete Order" button did not show within 45s after the card was entered (screenshot: ${shot}).`);
  }
  // form captcha (Form Submit Action -> Captcha): solved only when the checkout has one
  await solveCaptchaIfPresent(page, complete);
  lastCurrency = await detectCheckoutCurrency(page); // what the buyer is paying in (specs assert it)
  if (lastCurrency) Logger.info('CHECKOUT', `Checkout currency: ${lastCurrency}`);
  await complete.click();
  markPaid(`Complete Order clicked on ${before.split('?')[0]}`); // resume will not re-run this step by itself (no second payment)
  Logger.info('CHECKOUT', 'Clicked "Complete Order" - waiting for the next page...');
  let moved = await page.waitForURL((u) => u.toString() !== before, { timeout: 60000 }).then(() => true).catch(() => false);
  if (!moved) {
    // NEVER click a second time: the order may already be processing (3-D Secure, slow gateway) and a second click
    // can place a second order. Read what the page says instead, and give it one more minute.
    const stripeError = await page.locator('[role="alert"], .text-danger, .invalid-feedback, [class*="error" i]')
      .filter({ hasText: /declin|invalid|incomplete|failed|required|error|insufficient/i }).first()
      .innerText({ timeout: 2000 }).catch(() => '');
    if (stripeError.trim()) {
      await page.screenshot({ path: `test-results/complete-order-error-${Date.now()}.png`, fullPage: true }).catch(() => {});
      throw new Error(`ORDER_CLICKED: Complete Order was clicked and the checkout shows an error: "${stripeError.trim().slice(0, 140)}"`);
    }
    Logger.info('CHECKOUT', 'Still on the checkout after 60s (slow payment / 3-D Secure?) - waiting one more minute, NOT clicking again');
    moved = await page.waitForURL((u) => u.toString() !== before, { timeout: 60000 }).then(() => true).catch(() => false);
  }
  if (!moved) {
    await page.screenshot({ path: `test-results/complete-order-stuck-${Date.now()}.png`, fullPage: true }).catch(() => {});
    throw new Error('ORDER_CLICKED: Clicked "Complete Order" but the page did not move on in 2 minutes (check the card / required fields).');
  }
}

/** Selects Stripe as the payment gateway and confirms it (fails clearly if another gateway stays selected). */
export async function selectStripe(page: Page): Promise<void> {
  const ref = page.locator('#stripe-ref-0');
  const radio = page.getByRole('radio', { name: /stripe/i }).first();
  const text = page.getByText(/^\s*stripe\s*$/i).first();
  const isStripeSelected = async () => {
    if (await ref.count().catch(() => 0)) {
      const checked = await ref.isChecked().catch(() => null);
      if (checked !== null) return checked;
    }
    if (await radio.count().catch(() => 0)) return radio.isChecked().catch(() => false);
    return null; // no gateway choice on this page (Stripe is the only one)
  };

  await ref.waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (await ref.count().catch(() => 0)) await ref.click({ timeout: 8000 }).catch(async () => ref.click({ force: true, timeout: 5000 }).catch(softFail('stripe-checkout.ts:135 click { force: true, timeout: 5000 }')));
    if (await radio.isVisible().catch(() => false)) await radio.check({ timeout: 5000 }).catch(softFail('stripe-checkout.ts:136 check { timeout: 5000 }'));
    if (await text.isVisible().catch(() => false)) await text.click({ timeout: 5000 }).catch(softFail('stripe-checkout.ts:137 click { timeout: 5000 }'));
    await page.waitForTimeout(800);
    const sel = await isStripeSelected();
    if (sel === null) {
      Logger.info('CHECKOUT', 'Only one payment gateway on this checkout - continuing');
      return;
    }
    if (sel) {
      Logger.info('CHECKOUT', 'Stripe selected - waiting for the card details...');
      return;
    }
    Logger.warn('CHECKOUT', `Stripe is not selected yet (attempt ${attempt}/3) - selecting it again`);
  }
  await page.screenshot({ path: `test-results/stripe-not-selected-${Date.now()}.png`, fullPage: true }).catch(() => {});
  throw new Error('Could not select Stripe on the checkout page - another payment gateway stays selected.');
}

async function fillStripeCard(page: Page, card: typeof TEST_CARD) {
  type Field = { label: string; value: string; required: boolean; locate: (f: Frame) => Locator };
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
  const find = async (field: Field): Promise<Locator | null> => {
    for (const frame of page.frames()) {
      if (!/__privateStripeFrame|js\.stripe\.com/i.test(frame.name() + ' ' + frame.url())) continue;
      const el = field.locate(frame).first();
      if (await el.isVisible().catch(() => false)) return el;
    }
    return null;
  };

  const start = Date.now(), end = start + 90000;
  let number: Locator | null = null, reselected = false;
  while (Date.now() < end && !(number = await find(fields[0]))) {
    // Stripe's script itself is missing (blocked / reset download): waiting the full 90 s will not help
    if (Date.now() - start > 15000 && !(await page.evaluate(() => typeof (window as any).Stripe !== 'undefined').catch(() => true))) break;
    if (!reselected && Date.now() - start > 30000) {
      // Stripe's card frame sometimes never starts: choose Stripe again once
      reselected = true;
      const opt = page.locator('[id^="stripe-ref"], input[type="radio"][value*="stripe" i]').first();
      if (await opt.count().catch(() => 0)) await opt.click({ force: true, timeout: 5000 }).catch(softFail('stripe-checkout.ts:182 click { force: true, timeout: 5000 }'));
      await page.getByText(/^\s*stripe\s*$/i).first().click({ timeout: 5000 }).catch(softFail('stripe-checkout.ts:183 click { timeout: 5000 }'));
    }
    await page.waitForTimeout(1000);
  }
  if (!number) {
    await page.screenshot({ path: `test-results/stripe-card-not-loaded-${Date.now()}.png`, fullPage: true }).catch(() => {});
    throw new Error('Stripe card details did not load within 90s after selecting Stripe (chosen twice).');
  }
  await page.waitForTimeout(1000);
  for (const field of fields) {
    const el = field === fields[0] ? number : await find(field);
    if (!el) {
      if (field.required) throw new Error(`Stripe ${field.label} field not found.`);
      continue;
    }
    await el.click({ timeout: 10000 });
    await el.fill(field.value, { timeout: 10000 });
    await page.waitForTimeout(400);
  }
  Logger.info('CHECKOUT', `Card entered (${card.number}, ${card.expiry}, ${card.cvc})`);
}

/**
 * Checkout with Cashfree or Razorpay (INR): choose the gateway FIRST, fill the details, terms, Complete Order,
 * then YOU pay in the gateway's window; carries on when the Thank You page appears. Returns its URL.
 */
export async function payWithGateway(page: Page, buyer: Buyer, gateway: 'cashfree' | 'razorpay' | 'paddle'): Promise<string> {
  const GW = gateway === 'cashfree' ? 'Cashfree' : gateway === 'paddle' ? 'Paddle' : 'Razorpay';
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  const radio = page.locator(`#${gateway}-ref-0`).or(page.getByRole('radio', { name: new RegExp(gateway, 'i') })).first();
  const pick = async () => {
    if (await radio.waitFor({ state: 'attached', timeout: 15000 }).then(() => true).catch(() => false)) await radio.click({ force: true }).catch(softFail('stripe-checkout.ts:214 click { force: true }'));
    else await page.getByText(new RegExp(`^\\s*${GW}\\s*$`, 'i')).first().click().catch(softFail('stripe-checkout.ts:215 click'));
    await page.waitForTimeout(800);
  };
  await pick();
  Logger.info('CHECKOUT', `${GW} selected`);
  await fillBuyerDetails(page, buyer);
  const terms = page.getByRole('checkbox', { name: /I agree to the Terms/i });
  if (await terms.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) await terms.check({ timeout: 5000 }).catch(async () => terms.click({ force: true }).catch(softFail('stripe-checkout.ts:222 click { force: true }')));
  if (await goToPaymentStepIfTwoStep(page, buyer)) await pick(); // 2-step form: the gateway is on step 2
  if (!(await radio.isChecked().catch(() => true))) await pick(); // make sure it is still the chosen gateway
  const complete = page.getByRole('link', { name: COMPLETE_ORDER }).or(page.getByRole('button', { name: COMPLETE_ORDER }))
    .or(page.locator('input[type="submit"][value*="complete" i]')).first();
  // the button can show late (the card frame validates, bumps / prices re-render): scroll to it and allow 45s,
  // and keep a screenshot when it never shows (this stop happened now and then with no picture to see why)
  await complete.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => page.mouse.wheel(0, 3000).catch(() => {}));
  if (!(await complete.waitFor({ state: 'visible', timeout: 45000 }).then(() => true).catch(() => false))) {
    const shot = `test-results/complete-order-missing-${Date.now()}.png`;
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    throw new Error(`The "Complete Order" button did not show within 45s after the card was entered (screenshot: ${shot}).`);
  }
  lastCurrency = await detectCheckoutCurrency(page);
  await solveCaptchaIfPresent(page, complete); // form captcha on a Cashfree / Razorpay / Paddle checkout too
  await complete.click();
  markPaid(`Complete Order clicked (${GW}) on ${page.url().split('?')[0]}`);
  Logger.info('CHECKOUT', `Complete Order clicked - pay in the ${GW} window${lastCurrency ? ` (checkout in ${lastCurrency})` : ''}`);
  const THANKS = /thank[-_\s]?you|[?&](ff_purchase_mode|ff_order_id)=/i;
  let thanks = '';
  const seen = async () => { for (const p of page.context().pages()) if (!p.isClosed() && THANKS.test(p.url())) { thanks = p.url(); return true; } return false; };
  const ok = await waitForManualStep(page, `Pay in the ${GW} window`, `Complete the ${GW} test payment (pop-up or new page). The run carries on when the Thank You page shows.`, seen, Math.max(Number(process.env.MANUAL_WAIT_MIN || 0), 15));
  if (!ok || !(thanks || (await seen()))) throw new Error(`The ${GW} payment was not completed - the Thank You page did not appear.`);
  Logger.info('CHECKOUT', `🎉 Thank You page reached after the ${GW} payment: ${thanks}`);
  return thanks;
}

/** Double Order Form: after step 1 (contact details) press its Next / Continue so step 2 (payment) appears. */
export async function goToPaymentStepIfTwoStep(page: Page, buyer?: Buyer): Promise<boolean> {
  const paymentVisible = async () =>
    (await page.locator('#stripe-ref-0').isVisible().catch(() => false)) ||
    (await page.getByRole('radio', { name: /stripe|cashfree|razorpay|paddle/i }).first().isVisible().catch(() => false)) ||
    (await page.getByRole('link', { name: COMPLETE_ORDER }).or(page.getByRole('button', { name: COMPLETE_ORDER })).first().isVisible().catch(() => false));
  if (await paymentVisible()) return false;
  // step 1's button: named Next / Continue..., or (seen on the Double Order Form) a green button with no text at all
  const named = page.getByRole('button', { name: /^\s*(next|next step|continue|go to step 2|proceed|step 2)\b/i })
    .or(page.getByRole('link', { name: /^\s*(next|next step|continue|go to step 2|proceed|step 2)\b/i })).first();
  const submit = page.locator('form button[type="submit"]:visible, form input[type="submit"]:visible').first();
  const next = (await named.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) ? named
    : (await submit.isVisible().catch(() => false)) ? submit : null;
  if (!next) return false;
  const waitPayment = async () => { const end = Date.now() + 20000; while (Date.now() < end) { if (await paymentVisible()) return true; await page.waitForTimeout(800); } return false; };
  for (let attempt = 1; attempt <= 3; attempt++) {
    await next.click({ timeout: 10000 }).catch(() => next.click({ force: true, timeout: 5000 }).catch(softFail('stripe-checkout.ts:254 click { force: true, timeout: 5000 }')));
    Logger.info('CHECKOUT', `2-step form: step 1 done -> payment step${attempt > 1 ? ` (try ${attempt}/3)` : ''}`);
    if (await waitPayment()) {
      if (buyer) await fillBuyerDetails(page, buyer, { waitMs: 0, quiet: true }); // step 2 can ask for more (address, city...)
      return true;
    }
    // still on step 1: usually a required box is empty ("Please fill in all the required fields") - fill it and press again
    const empty = await emptyRequiredFields(page);
    Logger.warn('CHECKOUT', `2-step form: the payment part did not appear after Next${empty.length ? ` - empty required: ${empty.join(', ')}` : ''}`);
    if (!buyer || attempt === 3) break;
    await fillBuyerDetails(page, buyer, { waitMs: 0 });
  }
  return false;
}

// ─────────────────────────────── buyer details (every checkout) ───────────────────────────────
type DetailKey = 'first' | 'last' | 'email' | 'phone' | 'address' | 'city' | 'state' | 'country';
/**
 * The detail boxes, by label (the checkouts use "First Name" / "Name" / "Full Name", "Email ID" / "Email",
 * "Phone Number" / "Phone" / "Mobile" ...) or by the input's own type / name. Looking for one exact label
 * ("Phone Number") skipped the 2-step form's "Phone" box (a country-code box), so step 1 never finished.
 */
const DETAIL_FIELDS: { key: DetailKey; label: string; name: RegExp; css: string }[] = [
  { key: 'first', label: 'name', name: /^\s*(first\s*name|full\s*name|your\s*name|name)\s*\*?\s*$/i, css: 'input[name*="first" i], input[name="name" i], input[name*="full_name" i], input[name*="fullname" i], input[autocomplete="given-name"], input[autocomplete="name"]' },
  { key: 'last', label: 'last name', name: /^\s*(last\s*name|surname)\s*\*?\s*$/i, css: 'input[name*="last_name" i], input[name*="lastname" i], input[autocomplete="family-name"]' },
  { key: 'email', label: 'email', name: /e-?mail/i, css: 'input[type="email"], input[name*="email" i]' },
  { key: 'phone', label: 'phone', name: /phone|mobile|contact\s*(no|number)|whats\s*app/i, css: 'input[type="tel"], input[name*="phone" i], input[name*="mobile" i]' },
  { key: 'address', label: 'address', name: /^\s*(billing\s*)?address/i, css: 'input[name*="address" i]:not([type="email"]):not([name*="email" i])' },
  { key: 'city', label: 'city', name: /^\s*city\b/i, css: 'input[name*="city" i]' },
  { key: 'state', label: 'state', name: /^\s*state\b/i, css: 'input[name="state" i], input[name*="_state" i]' },
  { key: 'country', label: 'country', name: /^\s*country\b/i, css: 'input[name*="country" i]:not([type="hidden"])' },
];
const digits = (s: string) => (s || '').replace(/\D/g, '');

/** The first visible, editable box for a detail field (or null when this checkout does not ask for it). */
async function detailBox(page: Page, f: (typeof DETAIL_FIELDS)[number]): Promise<Locator | null> {
  const cands = page.getByRole('textbox', { name: f.name }).or(page.locator(f.css));
  const n = Math.min(await cands.count().catch(() => 0), 10);
  for (let i = 0; i < n; i++) {
    const c = cands.nth(i);
    if (!(await c.isVisible().catch(() => false)) || !(await c.isEditable().catch(() => false))) continue;
    const type = ((await c.getAttribute('type').catch(() => '')) || '').toLowerCase();
    if (['checkbox', 'radio', 'hidden', 'submit', 'button', 'password'].includes(type)) continue;
    return c;
  }
  return null;
}

/** Names of the visible required boxes that are still empty / invalid (browser validation). */
async function emptyRequiredFields(page: Page): Promise<string[]> {
  return page.evaluate(() => Array.from(document.querySelectorAll('input, select, textarea')).filter((el) => {
    const e = el as HTMLInputElement; const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !['checkbox', 'radio', 'hidden', 'submit', 'button'].includes(e.type) && !e.checkValidity();
  }).map((el) => { const e = el as HTMLInputElement; return e.getAttribute('placeholder') || e.getAttribute('aria-label') || e.name || e.id || e.type; })).catch(() => [] as string[]);
}

/**
 * Fills the buyer's details on any checkout (1-step, 2-step, funnel, membership) and CHECKS each value afterwards:
 * a box the form wiped or a value that did not take is typed again (key by key) - up to 3 rounds.
 * Phone: the 10-digit number typed key by key (country-code boxes ignore a pasted value).
 */
export async function fillBuyerDetails(page: Page, buyer: Buyer, opts: { waitMs?: number; quiet?: boolean } = {}): Promise<void> {
  lastBuyer = buyer;
  const nameParts = (buyer.name || ME.firstName).trim().split(/\s+/);
  const phone = digits(buyer.phone ?? ME.phone);
  const national = phone.length > 10 ? phone.slice(-10) : phone;
  const waitMs = opts.waitMs ?? 45000;
  if (waitMs > 0) {
    // the form is ready when its name or email box shows
    const end = Date.now() + waitMs;
    let ready = false;
    // a renewal checkout (subscription "Payment link", ?renew=) shows the buyer's details READ-ONLY and already filled in
    const prefilled = async () => {
      const box = page.getByRole('textbox', { name: DETAIL_FIELDS[2].name }).or(page.locator(DETAIL_FIELDS[2].css)).first();
      return (await box.isVisible().catch(() => false)) && !(await box.isEditable().catch(() => true)) && !!(await box.inputValue().catch(() => ''));
    };
    let locked = false;
    while (Date.now() < end && !(ready = !!((await detailBox(page, DETAIL_FIELDS[0])) || (await detailBox(page, DETAIL_FIELDS[2]))))) {
      if (Date.now() > end - waitMs + 3000 && (locked = await prefilled())) break;
      await page.waitForTimeout(500);
    }
    if (!ready && locked) { if (!opts.quiet) Logger.info('CHECKOUT', 'Buyer details are pre-filled and locked (renewal checkout) - nothing to type'); return; }
    if (!ready) throw new Error('The checkout form (name / email boxes) did not show within 45s.');
    await page.waitForTimeout(1000); // let the form finish loading - typing earlier was sometimes wiped
  }
  const hasLast = !!(await detailBox(page, DETAIL_FIELDS[1]));
  const want: Record<DetailKey, string> = {
    first: hasLast ? nameParts[0] : nameParts.join(' '),
    last: nameParts.slice(1).join(' ') || 'Tester',
    email: buyer.email, phone: national,
    address: buyer.address ?? 'Dehradun', city: buyer.city ?? ME.city, state: 'Uttarakhand', country: 'India',
  };
  const ok = (key: DetailKey, v: string) => key === 'phone' ? digits(v).endsWith(national) && national.length > 0
    : key === 'email' ? v.trim().toLowerCase() === want.email.toLowerCase() : v.trim() === want[key];

  const status: Partial<Record<DetailKey, boolean>> = {};
  for (let round = 1; round <= 3; round++) {
    for (const f of DETAIL_FIELDS) {
      const box = await detailBox(page, f);
      if (!box) continue;
      const value = want[f.key];
      if (ok(f.key, (await box.inputValue().catch(() => '')) || '')) { status[f.key] = true; continue; }
      await box.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
      await box.click({ timeout: 5000 }).catch(softFail('stripe-checkout.ts:346 click { timeout: 5000 }'));
      if (f.key === 'phone' || round > 1) {
        // key by key (masked / country-code boxes, or a value that did not take the first time)
        await box.fill('', { timeout: 5000 }).catch(softFail('stripe-checkout.ts:349 fill "", { timeout: 5000 }'));
        await box.press('Control+A').catch(() => {});
        await box.press('Backspace').catch(() => {});
        await box.pressSequentially(value, { delay: 40, timeout: 15000 }).catch(softFail('stripe-checkout.ts:352 pressSequentially value, { delay: 40, timeout: 15000 }'));
      } else {
        await box.fill(value, { timeout: 5000 }).catch(softFail('stripe-checkout.ts:354 fill value, { timeout: 5000 }'));
      }
      await box.evaluate((el) => (el as HTMLElement).blur()).catch(() => {});
      status[f.key] = ok(f.key, (await box.inputValue().catch(() => '')) || '');
    }
    // check again a moment later: some forms re-draw and wipe what was typed
    await page.waitForTimeout(700);
    let allGood = true;
    for (const f of DETAIL_FIELDS) {
      if (!(f.key in status)) continue;
      const box = await detailBox(page, f);
      status[f.key] = !!box && ok(f.key, (await box.inputValue().catch(() => '')) || '');
      if (!status[f.key]) allGood = false;
    }
    if (allGood) break;
    if (round < 3) Logger.warn('CHECKOUT', `Details not all taken (${Object.entries(status).filter(([, v]) => !v).map(([k]) => k).join(', ')}) - typing them again (${round + 1}/3)`);
  }
  const filled = DETAIL_FIELDS.filter((f) => f.key in status);
  const bad = filled.filter((f) => !status[f.key]);
  if (!opts.quiet || bad.length) {
    Logger.info('CHECKOUT', `Details for ${buyer.email}: ${filled.map((f) => `${f.label} ${status[f.key] ? '✓' : '✗'}`).join(', ') || 'no detail boxes found'}`);
  }
  if (bad.length) Logger.warn('CHECKOUT', `Could not fill: ${bad.map((f) => f.label).join(', ')} - the order may be refused`);
  if (!opts.quiet && !('phone' in status)) {
    const empty = await emptyRequiredFields(page);
    if (empty.length) Logger.warn('CHECKOUT', `Required boxes still empty: ${empty.join(', ')}`);
  }
}

/** The checkout's name / email box - to know the checkout form is on screen (any label the checkouts use). */
export function checkoutFormBox(page: Page): Locator {
  return page.getByRole('textbox', { name: DETAIL_FIELDS[0].name }).or(page.getByRole('textbox', { name: DETAIL_FIELDS[2].name })).first();
}

/**
 * Is this page really a CHECKOUT (to pay on)? A name / email form alone is not enough: a Thank You or opt-in page built
 * from a template can carry such a form. A checkout also has its payment part - "Complete Order" or a gateway to choose.
 */
export async function isCheckoutPage(page: Page): Promise<boolean> {
  if (!(await checkoutFormBox(page).isVisible().catch(() => false))) return false;
  const pay = page.getByRole('link', { name: COMPLETE_ORDER }).or(page.getByRole('button', { name: COMPLETE_ORDER }))
    .or(page.getByRole('radio', { name: /stripe|razorpay|cashfree|paddle|paypal/i }))
    .or(page.locator('[id^="stripe-ref"], input[type="radio"][value*="stripe" i]')).first();
  return pay.isVisible().catch(() => false);
}

/** Recorded: the checkout's "Pay in INR USD EUR" switch -> the currency button; then checks the price shows in it. */
export async function chooseCheckoutCurrency(page: Page, code: string): Promise<boolean> {
  const c = code.toUpperCase();
  if (!(await page.getByText(/Pay in/i).first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false))) {
    const cur = await detectCheckoutCurrency(page);
    if (cur === c) { Logger.info('CHECKOUT', `No "Pay in" switch - the checkout is already in ${c}`); return true; }
    throw new Error(`The buyer must pay in ${c}, but this checkout has no "Pay in" currency switch (its prices are in ${cur || '(no price found)'}).`);
  }
  const btn = page.getByRole('button', { name: c, exact: true }).first();
  if (!(await btn.isVisible().catch(() => false))) throw new Error(`Currency ${c} is not offered on this checkout's "Pay in" switch.`);
  await btn.click();
  // prices AND the payment options reload for the new currency: wait until they are back before going on
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const back = await gatewayOptions(page).first().waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false);
  if (!back) Logger.warn('CHECKOUT', `After switching to ${c}, no payment option showed up within 20s`);
  const now = await detectCheckoutCurrency(page);
  console.log(`>>> CHECK ${now === c ? '✅' : '❌'} Checkout currency ${c}: prices shown in ${now || '(no price found)'}`);
  if (now !== c) throw new Error(`Switched the checkout to ${c}, but its prices are in ${now || '(no price found)'} - the currency switch did not work.`);
  Logger.info('CHECKOUT', `Paying in ${c}`);
  return true;
}

let lastCurrency = '';
/** The currency of the last checkout paid in this run (read from its prices just before Complete Order). */
export const lastCheckoutCurrency = (): string => lastCurrency;

/** Which currency the checkout's PRICES are in: counts amounts like "$1.00", "€ 2", "₹50", "USD 1.00" (the "Pay in" switch is ignored). */
export async function detectCheckoutCurrency(page: Page): Promise<string> {
  const body = ((await page.locator('body').innerText({ timeout: 5000 }).catch(() => '')) || '').replace(/Pay in[\s\S]{0,40}/i, ' ');
  const count = (re: RegExp) => (body.match(re) || []).length;
  const n: Record<string, number> = {
    USD: count(/(US)?\$\s?\d/g) + count(/\bUSD\s?\d/g) + count(/\d\s?USD\b/g),
    EUR: count(/€\s?\d/g) + count(/\d\s?€/g) + count(/\bEUR\s?\d/g) + count(/\d\s?EUR\b/g),
    INR: count(/₹\s?\d/g) + count(/\b(INR|Rs\.?)\s?\d/g) + count(/\d\s?INR\b/g),
    GBP: count(/£\s?\d/g) + count(/\bGBP\s?\d/g),
  };
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : '';
}

/** The checkout's payment options (gateway radios). */
function gatewayOptions(page: Page) {
  return page.locator('#stripe-ref-0, #cashfree-ref-0, #razorpay-ref-0, #paddle-ref-0').or(page.getByRole('radio', { name: /stripe|cashfree|razorpay|paddle/i }));
}
