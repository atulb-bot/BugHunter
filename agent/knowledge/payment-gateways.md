---
feature: Payment gateways and checkout
keywords: stripe|paddle|cashfree|razorpay|gateway|payment integration|payment provider|card form|test card|minimum charge|50 cents|multi.?currency|currency row|pay in (inr|usd|eur)|complete order|order bump|\bbumps?\b
---
<!--
FEATURE GUIDE - read by BugHunter (agent/lib/guides.mts) for every AI step whose text matches the keywords above.
Sources (read-only, 2026-12-04): CLAUDE.md "Rules that matter", pages/ProductsPage.ts (setStripeOnlyGateway,
selectProvidersByName, sellInOtherCurrencies, acceptCurrencyWith, createBumps), pages/BumpsPage.ts, pages/PaymentPage.ts,
pages/MembershipPage.ts (course gateways), utils/stripe-checkout.ts, utils/min-charge.ts, utils/currency-ui.ts,
utils/product-setup.ts, utils/account-profile.ts, utils/checks.ts, tests/single-*.spec.ts, tests/two-step-checkout.spec.ts,
docs/subscription-manual-renewal.md, package.json, failed runs in dashboard/runs/index.json + logs.
Sections whose title ends in "(short)" go into every chat. No personal data: gateway ACCOUNT NAMES are never written here.
-->

## Gateway rules (short)
- Gateway accounts are chosen by NAME in Settings -> Product setup -> Gateway accounts (one name per Stripe / Razorpay /
  Cashfree / Paddle). A gateway is used ONLY if its name is filled in; empty = never searched or switched on. Find a
  provider by its exact account name (or its logo), NEVER "the first one". Not found -> waitForManualStep, the person picks.
- Product payment step: the chosen account ON, every other provider OFF (list can be paged). One gateway stays active.
- Minimum charge (Stripe / Paddle): "amount must convert to at least 50 cents". Below it the Stripe card form never loads
  (endless skeleton). utils/min-charge.ts raises typed prices below INR 50 / USD 0.50 / EUR 0.50; prices at or above
  stay; INR via Cashfree / Razorpay keeps INR 1. MIN_CHARGE=off disables it.
- Multi-currency: automatic conversion ("Automatic: choose currencies" / "Automatic: visitor's currency") only when the
  main price is USD; an INR product uses Manual rows (USD + EUR prices). Per currency: INR -> Cashfree / Razorpay;
  USD / EUR -> Stripe / Paddle (whichever are named). Each currency needs a gateway ticked under "Accept <code> with".
- Checkout: the buyer switches "Pay in INR | USD | EUR"; prices and gateway radios reload for the new currency.
- Stripe test card 4242 4242 4242 4242 (tests: 02 / 36, CVC 225). Cashfree / Razorpay / Paddle: a person pays in the
  gateway window; the run waits for the Thank You page.
- Never click "Complete Order" twice: a second click can place a second order.
- Bumps: Products -> Bumps -> Add Bump -> details -> "Next: Pricing" -> price -> "Create bump" (no design step), then
  attach in the product's Bump section. Autopay subscriptions offer no one-time bumps.

## How to write gateway / checkout test cases (short)
- Preconditions: profile, product currency + price, which gateway accounts are ON, currency mode + rows, bumps (price per
  currency), coupon, 1-step or 2-step checkout, buyer currency.
- One behaviour per case; say which gateway pays and in which currency; verify the Thank You page AND the order /
  sale (amount + currency).
- Negative twins: price just below the minimum; currency row with no gateway; gateway switched off; declined test card;
  checkout with no payment section; Complete Order with a required field empty.
- P1 = money (amount, currency, right gateway, one order only); P2 = setup screens, gateway switching, bumps;
  P3 = UI text, layout.

## Screens and real locators (vendor)
Product payment step (pages/ProductsPage.ts):
- `getByRole('textbox', { name: /Search providers/i })` (Test account, many providers). It disappears when the only
  gateway is switched on, so type only while it is visible (typeInProviderSearch).
- Each provider row = the block around ONE `getByRole('switch')` (read aria-checked). Row text: account name, status
  ACTIVE / INACTIVE, labels like "One-Time", "Subscription" or "Manual renewal (no autopay)". Pages: buttons "2", "3" ...
- Logos are read from the row (img alt / src / title) when there is no search box: stripe, razorpay, cashfree, paddle,
  instamojo, paystack, paypal, phonepe, payu, ccavenue, square, authorize.
- Pricing: "Add Pricing" / "Add Price" -> `getByRole('button', { name: /One-Time/i })` -> "Save & Continue" ->
  `getByRole('textbox', { name: /^\s*Price in [A-Z]{3}\s*$/ })`, listbox "Purchase limit" -> "Allow multiple purchases".
  Sometimes on its own tab "Product Pricings".
- Currency of the product: label "Currency" -> `getByRole('textbox', { name: 'Search', exact: true })` -> option
  "INR (₹)" style. After a price exists the currency is locked.
- `getByRole('switch', { name: /Sell in other currencies/i })` -> radios "Manual", "Automatic: choose currencies",
  "Automatic: visitor's currency" (utils/currency-ui.ts chooseCurrencyMode). Rows: currency dropdown (first row is often
  pre-filled, e.g. "UAE Dirham (AED)" - change it) + price box; `getByRole('button', { name: /\+\s*Add currency/i })`;
  option `getByRole('option', { name: /^USD \(/ })`.
- `getByText(/Accept\s+USD\s+with/i)` block per currency: chips / checkboxes "Stripe (<account>)"; counter "1 of 2
  gateways"; "Needs a gateway" / "No payment method" = none ticked. Visitor mode: "Accept visitors' currencies with".
  Read the chip's real state (checkbox / aria-checked / data-state), never its colour.
- Membership course: "Select payment gateways" button -> textbox "Search gateways" -> the named account -> "N selected".

Bumps (pages/BumpsPage.ts, product Bump section):
- Products tab `getByRole('button', { name: 'Bumps', exact: true })` -> link/button "Add Bump" -> textbox "Bump name" ->
  /^Yes, ticked/ -> /^Digital asset/ (asset search) or /^No delivery/ -> "Next: Pricing" -> spinbutton "Price" ->
  /^(Create bump|Save bump)$/. Product: checkbox /Enable bump offers/i, searchbox /Search your bumps/i, "N selected", Save.

## Checkout page (buyer) and real locators (utils/stripe-checkout.ts)
- Gateway radios: `#stripe-ref-0`, `#cashfree-ref-0`, `#razorpay-ref-0`, `#paddle-ref-0`, or
  `getByRole('radio', { name: /stripe|cashfree|razorpay|paddle/i })`. Stripe is chosen FIRST and confirmed (selectStripe),
  because another gateway can render first.
- Details: First Name / Name / Full Name, Email ID / Email, Phone (typed key by key; country-code boxes ignore paste),
  billing fields when shown. Plan option = a `.form-check` radio that is not terms / gateway.
- `getByRole('checkbox', { name: /I agree to the Terms/i })`.
- Card: inside Stripe frames (`__privateStripeFrame` / js.stripe.com): textboxes /card\s*number/i, /expir/i,
  /security\s*code|cvc|cvv/i, /zip|postal/i. Waits up to 90 s, re-selects Stripe once after 30 s.
- Submit: link or button /complete\s*(my\s+)?order/i (not "Complete My Merchandise Order"); can appear late (45 s).
- "Pay in" switch: `getByText(/Pay in/i)` + `getByRole('button', { name: 'USD', exact: true })`; the test then reads the
  currency from the prices ($, €, ₹, "USD 1.00") and expectCheckoutCurrency asserts it.
- 2-step (Double Order Form): step 1 details -> /^(next|next step|continue|go to step 2|proceed|step 2)/ -> step 2 payment.
- Thank You URL can carry ff_purchase_mode, ff_order_id, ff_currency, ff_amount, ff_og_price, ff_bump_ids.

## Flows and npm scripts
- single:product (base flow, Stripe, INR product), single:product-blank (PAGE_MODE=blank).
- single:inr-cashfree / single:inr-razorpay (SINGLE_GATEWAY): INR 1 product, only that gateway ON, a person pays.
- single:multicurrency: INR 1 + Manual USD 1 + EUR 1, buyer pays in CHECKOUT_CURRENCY (default USD).
- single:multicurrency-auto-choose (USD 1 product, EUR + INR converted), single:multicurrency-auto-visitor (USD 1,
  visitor's currency; VISITOR_CURRENCY=INR to require one).
- single:two-step (Double Order Form), single:coupon / coupon:checkout, single:subscription-manual-multicurrency.
- membership:* (USD, Stripe) and membership-inr:* (INR, MEMBERSHIP_GATEWAY default razorpay).
- trial:* = FlexiFunnels signup trial, card path pays on a Paddle checkout.
- Env: PRODUCT_GATEWAY (stripe|razorpay|cashfree|paddle), PRODUCT_GATEWAY_ACCOUNT, PRODUCT_MULTICURRENCY=1,
  CHECKOUT_CURRENCY, MIN_CHARGE=off. tests/imported/qa-checkout-payment is the user's own script: never change it.

## Past failures and pitfalls
- Price below the minimum (INR 2 with Stripe) was accepted by the app; the checkout card form never loaded (Stripe:
  "amount ... is lower than the inr minimum"), no message to the buyer. With a free trial, 2 bumps of INR 1 = INR 2 hit
  it even on an INR 100 plan. Logs now show "[PRICE] Bump ... INR 1 is below the card gateway minimum - using INR 50".
- "Stripe card details did not load within 90s after selecting Stripe (chosen twice)" (split:single,
  membership:subscription-manual): minimum charge, or js.stripe.com not loading (the test reloads up to 3 times).
- A checkout template with NO payment section (only details, e.g. a "Complete Your Booking" gallery template): no order
  can be paid. Use a checkout with the app's "Order Form" element.
- One look at the gateways once switched to Cashfree by mistake: wait for Stripe itself before falling back.
- "Search providers" vanishing after the only gateway is switched on made fill() hang for 2 minutes (fixed).
- Under "Accept <code> with" a click on an already ticked chip un-ticks it: compare the "N of M gateways" counter.
- Wrong account on the live User profile = real money: never pick "the first Stripe".

## Test-case catalogue (what to cover)
GW-SET (P2): only the named account ON, others OFF; account missing -> person asked; gateway with empty name never used;
  per-currency "Accept <code> with" required; INR rows only Cashfree / Razorpay, USD / EUR only Stripe / Paddle.
GW-MIN (P1): price exactly at the minimum works; just below -> card form must not hang silently (bug if no message);
  bump-only first payment with a trial; INR 1 through Cashfree / Razorpay works.
GW-CUR (P1): Manual rows paid in each currency (amount + currency on the sale); automatic modes only on a USD product
  (INR product falls back to Manual); visitor's currency; bumps priced in the same currencies; "Pay in" switch reloads
  prices and gateways.
GW-PAY (P1): Stripe success with 4242 4242 4242 4242; declined card shows an error and no order; Cashfree / Razorpay /
  Paddle window -> Thank You; 2-step checkout; one click = one order; Thank You URL amount = price + ticked bumps.
GW-BUMP (P2): bump pre-ticked ("Yes, ticked") adds to the total; untick removes it; bump with other currencies; autopay
  subscription shows no bumps.

## Automation notes
- Purchases always go through payOnStripeCheckout / payWithGateway (utils/stripe-checkout.ts) or PaymentPage
  (buySingleProduct, completeFunnelPurchase); products through ProductsPage.createProduct(name, price, { currency,
  otherCurrencies, currencyMode, autoCurrencies }); bumps through BumpsPage. Do not write new checkout code in tests.
- gatewayAccountName(kind) / gatewayEnabled(kind) (utils/account-profile.ts) read the saved names; never print them.
