import { Page, Locator, expect } from '@playwright/test';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { TestContext } from '../utils/test-context';
import { payOnStripeCheckout, TEST_CARD, Buyer, checkoutFormBox, isCheckoutPage } from '../utils/stripe-checkout';
import { ME, testEmail } from '../utils/my-details';
import { softFail } from '../utils/soft';

export type OfferPage = 'OTO1' | 'DS1' | 'OTO2' | 'DS2';
/** One offer page in a buyer path: which page we expect, and whether the buyer purchases or clicks No thanks. */
export interface OfferStep { page: OfferPage; action: 'buy' | 'no' }

export class PaymentPage {
  constructor(private page: Page, private context: TestContext) {}

  /** How many checkout pages the last completeFunnelPurchase paid with the card (Regular: FE + each buy; One-Click: 1). */
  public lastCheckoutsPaid = 0;

  // ───────────────────────── recorded funnel purchase ─────────────────────────

  /**
   * Full purchase on the live FE sales page, as recorded:
   *   Click Here to Get Access -> First Name / Email ID / Phone Number -> Stripe
   *   -> card (Card number / Expiry date / Security code) -> Complete Order
   * then through the funnel's upsell/downsell pages until the Thank You page.
   *   path 'accept'  : buy every offer   (FE -> OTO1 -> OTO2 -> Thank You)
   *   path 'decline' : No thanks on each (FE -> OTO1 x -> DS1 x -> OTO2 x -> DS2 x -> Thank You)
   * Returns the Thank You page URL. The page is NOT closed.
   */
  /**
   * Single product (no upsells): CTA -> checkout -> pay -> the page after the checkout is the Thank You page.
   * Unlike completeFunnelPurchase it never looks for more offers, so a Thank You template that happens to
   * have a "Click here to get access" button can't start a loop. Returns the Thank You URL.
   */
  public async buySingleProduct(livePage: Page, buyer?: Buyer, card = TEST_CARD): Promise<string> {
    const who: Buyer = buyer ?? { name: ME.firstName, email: testEmail(String(Date.now())) };
    await livePage.waitForLoadState('domcontentloaded');
    await PopupHandler.dismissKnownPopups(livePage);
    const cta = livePage.getByRole('link', { name: /click here to get access/i }).or(livePage.getByRole('button', { name: /click here to get access/i })).first();
    await cta.waitFor({ state: 'visible', timeout: 30000 });
    await cta.click();
    Logger.info('BUYER', 'Sales page: purchase ("Click Here to Get Access")');
    await payOnStripeCheckout(livePage, who, card);
    // done with the checkout once its form is gone (or the address changed); give the Thank You page a moment
    const end = Date.now() + 60000;
    while (Date.now() < end && (await checkoutFormBox(livePage).isVisible().catch(() => false))) await livePage.waitForTimeout(1000);
    await livePage.waitForLoadState('domcontentloaded').catch(() => {});
    await livePage.waitForTimeout(3000);
    if (await isCheckoutPage(livePage)) {
      await this.shot(livePage, 'single-still-checkout');
      throw new Error(`After paying, the buyer is still on the checkout page: ${livePage.url()}`);
    }
    const why = await this.notAThankYouPage(livePage);
    if (why) {
      await this.shot(livePage, 'single-not-thank-you');
      throw new Error(`After paying, the page is not a Thank You page (${why}): ${livePage.url()}`);
    }
    Logger.info('BUYER', `🎉 Thank You page reached: ${livePage.url()}`);
    return livePage.url();
  }

  public async completeFunnelPurchase(
    livePage: Page,
    path: 'accept' | 'decline' | OfferStep[] = 'accept',
    card = TEST_CARD,
    buyer?: Buyer,
    /** 'regular': every purchase goes through a checkout page (card each time).
     *  'oneclick': card only once on FE; buying an upsell goes straight to the next page. */
    funnelType?: 'regular' | 'oneclick'
  ): Promise<string> {
    this.context.recordStep('Live funnel purchase');
    const who: Buyer = buyer ?? { name: ME.firstName, email: this.context.customerEmail || testEmail(String(Date.now())) };
    const steps = Array.isArray(path) ? path : null;
    await livePage.waitForLoadState('domcontentloaded');
    await PopupHandler.dismissKnownPopups(livePage);

    // 1. FE sales page -> CTA
    await this.expectSalesHeading(livePage, 'FE', !!steps);
    const cta = livePage.getByRole('link', { name: /click here to get access/i }).first();
    await cta.waitFor({ state: 'visible', timeout: 30000 });
    await cta.click();
    Logger.info('BUYER', 'FE: purchase ("Click Here to Get Access")');

    // 2. FE checkout (same Stripe steps + card as membership)
    this.lastCheckoutsPaid = 0;
    /** checkout addresses already paid: a checkout that reloads itself after Complete Order must never be paid again */
    const paidCheckouts = new Set<string>();
    const where = () => { try { const u = new URL(livePage.url()); return u.origin + u.pathname; } catch { return livePage.url(); } };
    const payHere = async (label: string) => {
      const at = where();
      if (paidCheckouts.has(at)) {
        await this.shot(livePage, `checkout-again-${label}`);
        throw new Error(`${label}: the same checkout page (${at}) is showing again after its order was already completed - NOT paying a second time. ` +
          'Check Sales for this buyer: the checkout may have saved the form and reloaded instead of going on in the funnel.');
      }
      await this.expectCheckoutFor(livePage, label);
      await payOnStripeCheckout(livePage, who, card);
      paidCheckouts.add(at);
      this.lastCheckoutsPaid = paidCheckouts.size;
      Logger.info('BUYER', `${label}: card details entered + order completed (checkout ${paidCheckouts.size})`);
    };
    await payHere('FE');

    // 3. Offer pages until Thank You
    const visited: string[] = ['FE (buy -> checkout paid)'];
    let offerIndex = 0;
    let checkouts = 1;
    let known: 'offer' | 'checkout' | 'thank-you' | 'unknown' | null = null; // result already found for the current page
    let final: 'offer' | 'checkout' | 'thank-you' | 'unknown' = 'unknown';
    for (let guard = 0; guard < 12; guard++) {
      const kind = known ?? (await this.waitForFunnelPage(livePage));
      known = null;
      final = kind;
      if (kind === 'thank-you' || kind === 'unknown') break;
      if (kind === 'checkout') {
        // Only reachable without a known funnel type (checkouts after a purchase are handled below)
        if (funnelType === 'oneclick') {
          await this.shot(livePage, 'oneclick-checkout');
          throw new Error('One-Click funnel showed a checkout page again - card details should only be needed once, on FE.');
        }
        Logger.info('BUYER', 'Checkout page - paying');
        await payHere(`checkout ${checkouts + 1}`);
        checkouts++;
        continue;
      }

      // Offer page: which one, and buy or No thanks
      let action: 'buy' | 'no';
      let label: string;
      if (steps) {
        const step = steps[offerIndex];
        if (!step) {
          await this.shot(livePage, 'unexpected-offer');
          throw new Error(`Path finished but the funnel showed another offer page (${await this.headingText(livePage)}) instead of Thank You.`);
        }
        await this.expectSalesHeading(livePage, step.page, true);
        action = step.action;
        label = step.page;
      } else {
        action = path === 'decline' ? 'no' : 'buy';
        label = `offer ${offerIndex + 1}`;
      }
      offerIndex++;

      const before = livePage.url();
      if (action === 'buy') {
        await livePage.getByRole('link', { name: /click here to get access/i }).first().click();
      } else {
        await livePage.getByRole('link', { name: /^\s*no,?\s*thanks\s*$/i }).first().click();
      }
      Logger.info('BUYER', `${label}: ${action === 'buy' ? 'purchase' : 'No thanks'}`);
      await livePage.waitForURL((u) => u.toString() !== before, { timeout: 60000 }).catch(() => {});

      if (action === 'no') {
        visited.push(`${label} (no thanks)`);
        continue;
      }

      // Purchase on an offer page: regular -> its checkout; one-click -> straight to the next page
      const next = await this.waitForFunnelPage(livePage);
      known = next === 'checkout' ? null : next; // the checkout is paid below; anything else is reused next loop
      if (next === 'checkout') {
        if (funnelType === 'oneclick') {
          await this.shot(livePage, `oneclick-checkout-${label}`);
          throw new Error(`One-Click funnel asked for checkout/card details again after buying ${label} - it should complete the purchase automatically.`);
        }
        Logger.info('BUYER', `${label}: checkout page - filling details + card (regular funnel)`);
        await payHere(label);
        checkouts++;
        visited.push(`${label} (buy -> checkout paid)`);
      } else {
        if (funnelType === 'regular') {
          await this.shot(livePage, `regular-no-checkout-${label}`);
          throw new Error(`Regular funnel: buying ${label} should open its checkout page, but it went straight to "${next}" (${await this.headingText(livePage)}).`);
        }
        Logger.info('BUYER', `${label}: purchased with one click (no checkout)`);
        visited.push(`${label} (buy, one-click)`);
      }
    }
    Logger.info('BUYER', `Checkout pages completed: ${checkouts}${funnelType ? ` (${funnelType} funnel)` : ''}`);

    Logger.info('BUYER', `Path taken: ${visited.join(' -> ')} -> ${final === 'thank-you' ? 'Thank You' : final}`);
    if (steps && offerIndex < steps.length) {
      await this.shot(livePage, 'thank-you-too-early');
      throw new Error(`Reached the end after ${offerIndex} offer page(s), but the path expected ${steps.length}: next was ${steps[offerIndex].page}.`);
    }
    if (final !== 'thank-you') {
      await this.shot(livePage, 'not-thank-you');
      throw new Error(`Funnel purchase did not end on the Thank You page. Current URL: ${livePage.url()}`);
    }
    await livePage.bringToFront().catch(() => {});
    Logger.info('BUYER', `🎉 Thank You page reached: ${livePage.url()}`);
    return livePage.url();
  }

  /** Blank pages carry a "Sales FE" / "Sales OTO1" ... headline - check we are on the expected page. */
  private async expectSalesHeading(livePage: Page, key: 'FE' | OfferPage, strict: boolean) {
    const want = livePage.getByRole('heading', { name: new RegExp(`^\\s*sales\\s*${key}\\s*$`, 'i') }).first();
    if (await want.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) {
      Logger.info('BUYER', `✔ On the "Sales ${key}" page`);
      return;
    }
    const found = await this.headingText(livePage);
    if (strict && /sales\s*(FE|OTO1|DS1|OTO2|DS2)/i.test(found)) {
      await this.shot(livePage, `wrong-page-expected-${key}`);
      throw new Error(`Funnel wiring: expected the "Sales ${key}" page but landed on "${found}".`);
    }
    Logger.info('BUYER', `(no "Sales ${key}" heading on this page - template page, skipping the page check)`);
  }

  /**
   * The checkout belongs to the product just bought: the built funnels name their products "QA <id> FE" / "... OTO1" ...,
   * and the checkout's order summary shows that name. Another step's product there = wrong wiring (stops the path).
   * A checkout that shows no product name (some templates) is only logged.
   */
  private async expectCheckoutFor(livePage: Page, label: string) {
    const key = (label.match(/^(FE|OTO1|DS1|OTO2|DS2)$/) || [])[0];
    if (!key) return;
    const mine = livePage.getByText(new RegExp(`\\bQA \\w+ ${key}\\b`)).first();
    if (await mine.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) {
      Logger.info('BUYER', `✔ ${key} checkout shows its own product (${((await mine.innerText().catch(() => '')) || '').trim().slice(0, 60)})`);
      return;
    }
    const other = livePage.getByText(/\bQA \w+ (FE|OTO1|DS1|OTO2|DS2)\b/).first();
    const otherText = ((await other.innerText({ timeout: 2000 }).catch(() => '')) || '').trim();
    // the 2-step order form keeps the order summary on its (still hidden) step 2: the product name is there but not visible.
    // Only a DIFFERENT step's product is wrong wiring; our own name (hidden or not) is fine.
    const otherKey = (otherText.match(/\bQA \w+ (FE|OTO1|DS1|OTO2|DS2)\b/) || [])[1];
    if (otherKey === key) { Logger.info('BUYER', `✔ ${key} checkout holds its own product (${otherText.slice(0, 60)}, not visible yet - 2-step form)`); return; }
    if (otherText) {
      await this.shot(livePage, `wrong-checkout-${key}`);
      throw new Error(`Funnel wiring: buying ${key} opened a checkout for "${otherText.slice(0, 60)}" instead of the ${key} product.`);
    }
    Logger.info('BUYER', `(${key} checkout shows no product name - skipping the product check)`);
  }

  private async headingText(livePage: Page): Promise<string> {
    return ((await livePage.getByRole('heading').allInnerTexts().catch(() => [])) as string[]).map((t) => t.trim()).filter(Boolean).slice(0, 3).join(' | ') || livePage.url();
  }

  private async shot(livePage: Page, tag: string) {
    await livePage.screenshot({ path: `test-results/funnel-${tag}-${Date.now()}.png`, fullPage: true }).catch(() => {});
  }

  /**
   * What is on screen now: an offer page, a checkout, or the Thank You page.
   * Thank You = the URL or text says so, OR (after the page has loaded) there is no offer button and
   * no checkout form for 5 seconds. The Thank You page's address is often a random code
   * (e.g. /fgivrcrq?ff_purchase_mode=1), so waiting for "thank" in the URL used to take 30s per check.
   */
  private async waitForFunnelPage(livePage: Page): Promise<'offer' | 'checkout' | 'thank-you' | 'unknown'> {
    await livePage.waitForLoadState('domcontentloaded').catch(() => {});
    await livePage.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    const THANKS = /thank\s*you|thanks\b|order\s*(is\s*)?confirmed|congratulations|purchase\s*(is\s*)?complete|payment\s*(was\s*)?successful|welcome\s*aboard|you('|’)re\s*in\b/i;
    const started = Date.now();
    let quietSince = 0;
    // the Thank You page's own published address (when the test knows it): that page can carry a template button
    // like "Click Here to Get Access", which would otherwise look like an upsell offer
    const tyUrl = this.context.thankYouUrl || '';
    const samePage = (a: string, b: string) => { try { const x = new URL(a), y = new URL(b); return x.host === y.host && x.pathname.replace(/\/$/, '') === y.pathname.replace(/\/$/, ''); } catch { return false; } };
    while (Date.now() - started < 30000) {
      if (tyUrl && samePage(livePage.url(), tyUrl)) return 'thank-you';
      if (await isCheckoutPage(livePage)) return 'checkout'; // a form alone is not a checkout (a Thank You template can have one)
      const offer =
        (await livePage.getByRole('link', { name: /click here to get access/i }).first().isVisible().catch(() => false)) ||
        (await livePage.getByRole('link', { name: /^\s*no,?\s*thanks\s*$/i }).first().isVisible().catch(() => false));
      if (offer) return 'offer';
      if (/thank/i.test(livePage.url())) return 'thank-you';
      if (await livePage.getByText(THANKS).first().isVisible().catch(() => false)) return 'thank-you';
      if (!quietSince) quietSince = Date.now();
      else if (Date.now() - quietSince >= 5000) {
        // a quiet page is the Thank You page ONLY if it is a real page: not blank, not an error / failed payment
        const why = await this.notAThankYouPage(livePage);
        if (!why) {
          Logger.info('BUYER', 'No offer and no checkout on this page - it is the Thank You page');
          return 'thank-you';
        }
        if (Date.now() - quietSince >= 15000) {
          Logger.warn('BUYER', `This page is not a Thank You page (${why}): ${livePage.url()}`);
          return 'unknown';
        }
      }
      await livePage.waitForTimeout(500);
    }
    Logger.warn('BUYER', `Could not tell what this page is after 30s (no offer, checkout or Thank You): ${livePage.url()}`);
    return 'unknown';
  }

  /** Why a page with no offer / checkout is NOT a Thank You page ('' = it can be one). */
  private async notAThankYouPage(livePage: Page): Promise<string> {
    const text = ((await livePage.locator('body').innerText({ timeout: 5000 }).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (text.length < 15) return 'the page is blank';
    const bad = text.match(/\b(404|500|502|503)\b.{0,40}(not found|error|unavailable)|page not found|something went wrong|internal server error|payment (has )?failed|card (was )?declined|transaction (has )?failed|payment (was )?unsuccessful|an error occurred/i);
    if (bad) return `it says "${bad[0].slice(0, 60)}"`;
    return '';
  }

}
