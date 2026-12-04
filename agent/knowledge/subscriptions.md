---
feature: Subscriptions
keywords: subscri|recurring|free trial|billing frequency|renewal|rebill|\btrial\b|cancel(led)? subscription|grace period|autopay|next payment|cycles billed|pause subscription|resume subscription
---
<!--
FEATURE GUIDE - read by BugHunter (agent/lib/guides.mts) for every AI step whose text matches the keywords above.
Sources (read-only, 2026-12-04): pages/ProductsPage.ts (configureSubscription, addSubscriptionPrice, setRules),
pages/SubscriptionsPage.ts, pages/MembershipPage.ts (course "Access & pricing"), pages/FreeTrialPage.ts,
utils/min-charge.ts, utils/free-trial-runner.ts, utils/sub-tracker.ts, tests/subscription-*.spec.ts,
tests/membership-subscription.spec.ts, tests/membership-billing-frequencies*.spec.ts, tests/freeTrial*.spec.ts,
docs/subscription-manual-renewal.md, package.json, and failed runs in dashboard/runs/index.json + logs.
Sections whose title ends in "(short)" go into every chat. No personal data (no logins, no account names).
-->

## Subscription rules (short)
- A subscription is a PRICE on a product: Payment & Pricing -> Add Price -> "Subscription Recurring payments" ->
  "Subscription Pricing" -> Save & Continue -> "Review Your Configuration" -> "Finish Setup" (done only when it closes).
- Renewal: "Automatic renewal (autopay)" or "Manual renewal (customer pays each cycle)". Manual needs the "I have read
  this" box and has "Grace period in days" (default 7; docs: 1-60, ignored for autopay).
- Billing frequency: 2 Days, Weekly, Monthly, Quarterly, 6 Months, Yearly. Free trial: switch + "Trial length in days".
- With a free trial only the bumps are charged at purchase, so bumps alone must clear the card minimum (Stripe /
  Paddle about USD 0.50, INR 50) or the card form never loads.
- Autopay: no one-time bumps; Finish Setup first creates the plan on the gateway (can take over a minute).
- Other currencies on a subscription are always manual rows ("Accept <code> with" a gateway); trial and frequency follow
  the main plan.
- After purchase: product -> Subscriptions: status active (trialing with a trial), Started today, Next Payment = +1 cycle
  (or + trial days). "Manage Subscription": Pause ("Resume on", up to 90 days), Resume, Extend billing, Payment link
  (?renew=, manual only), Cancel (period end or "Revoke access immediately").
- Every buyer = brand-new browser + unique email. Renewals, trial-end / due / expiry emails need real days: not in one run.

## How to write subscription test cases (short)
- Preconditions: Test account, gateway, renewal type, price + currency, frequency, trial, grace, currencies, bumps, rules.
- One behaviour per case; expected dates as real dates (Started, Next Payment, resume date, +N after extend).
- Negative twins: box not ticked; grace 0 / 61; trial 0 / 731; price below minimum; currency without gateway; old
  ?renew= link after cancel / expiry.
- Verify the subscriber page (status, Cycles Billed, Payments) + the webhook / email; courses: member access too.
- P1 = money + access; P2 = setup, emails, webhooks, dates; P3 = UI text.

## Screens and real locators
Pricing step (pages/ProductsPage.ts configureSubscription):
- `main.getByRole('button', { name: /Subscription\s+Recurring payments/i })` (a plain /Subscription/ also matches the
  sidebar "Subscriptions" and existing plan rows). Missing = the connected gateway may not support subscriptions.
- `getByRole('heading', { name: 'Subscription Pricing' })`; dropdown buttons `{ name: 'Renewal' }` and
  `{ name: 'Billing frequency' }` (picked by option text).
- `getByText('This is not an autopay subscription.')`, `getByRole('checkbox', { name: /I have read this/ })` (click the
  text `getByText(/^I have read this/)`, then check it is ticked). Without it: "Please read and accept the manual renewal
  notice to continue."
- Price box label follows the frequency: `getByRole('textbox', { name: /price in [A-Z]{3}/i })` (e.g. "Monthly price in INR").
- `getByRole('textbox', { name: 'Grace period in days' })` (manual only), `getByRole('switch', { name: 'Free trial' })`
  (read aria-checked), `getByRole('textbox', { name: 'Trial length in days' })`.
- Billing preview text: /until cancell|free trial, then|\/ (every|monthly|weekly|yearly)/i.
- `getByRole('heading', { name: 'Review Your Configuration' })` = the Summary, e.g. "2 days free trial, then INR 100 /
  every 2 days until cancellation". Then button "Finish Setup"; wait for that heading to be hidden (90 s, one retry).
- Existing product: addSubscriptionPrice(productId, ...) adds the plan, then "Make Preferred" on its pricing row
  ("<name> <price> / Every 2 days ... Type: Subscription").
- Set Rules (product ?section=setrules) for a subscription product: "When product is purchased", "subscription is
  renewed", "subscription payment fails", "subscription is cancelled", "subscription is paused", "subscription is
  resumed", "subscription expires or completes"; with a trial also "free trial converts to paid" and "free trial is
  ending". Each one -> "Send a webhook" to Settings -> Product setup -> "Subscription events URL".

Subscriptions section (pages/SubscriptionsPage.ts, product edit ?section=subscriptions):
- `getByRole('heading', { name: 'Subscribers' })`; counter buttons named "<n> Active subscriptions" / "Past due" /
  "Paused" / "Cancelled".
- `getByRole('textbox', { name: 'Search email or name' })`; table Subscriber | Billing Cycle | Status | Next Payment |
  Started | Manage; `row.getByRole('button', { name: 'Manage' })` (the table re-renders after a search: click again if lost).
- Subscriber page: Plan, Cycles Billed, Next Invoice, Payments table ("First payment ... Paid", renewals), Reference,
  Current Period; status word active / paused / cancelled / past_due / trialing / expired; "Back to Subscribers".
- `getByRole('button', { name: 'Manage Subscription' })` -> dialog with heading "Subscription Management":
  `getByRole('textbox', { name: 'Resume on' })` + "Pause subscription"; "Resume subscription"; a spinbutton + "Extend";
  payment link text containing ?renew=; `getByRole('textbox', { name: /Reason/i })`, checkbox /Revoke access
  immediately/, "Cancel subscription"; confirm with /Confirm|Yes/; "Close". Do not press Escape after the date: it closes
  the dialog. Dates in the app use the Asia/Kolkata day.

Membership course pricing (pages/MembershipPage.ts fillAccessAndPricing): Course Type "Paid — requires purchase" ->
pricing model button /Subscription/ or "One-Time Payment" -> currency button "Indian Rupee (INR)" style -> "Select payment
gateways" (search box "Search gateways", pick the named account) -> Continue -> newer form: heading "Subscription terms"
with a frequency button (2 Days ... Yearly) -> Continue -> price spinbutton -> "Review" -> "Ready to save".
FlexiMembership's own screens do not yet offer manual renewal / 2-day billing / grace, so the membership subscription
test adds the subscription price in the MAIN dashboard and makes it Preferred.

FlexiFunnels' own signup free trial (pages/FreeTrialPage.ts) is a different thing: plans LaunchPad / Pro / FlexiFunnels
("Premium" on the checkout), Monthly toggle (page opens on yearly), "Skip — start trial without a card" -> "Skip for now"
-> "START MY FREE TRIAL"; the with-card path pays on a Paddle checkout. OTP is typed by hand.

## Flows and npm scripts
- single:subscription-manual: manual renewal, INR 100 every 2 days, 2-day trial, grace 7 -> one live purchase -> buyer
  listed. Env SUB_PRICE, SUB_TRIAL_DAYS, SUB_GRACE_DAYS, SUB_FREQUENCY.
- single:subscription-manual-no-trial (SUB_TRIAL_DAYS=0): first payment charged at purchase.
- single:subscription-manual-multicurrency (SUB_CURRENCIES=USD:1,EUR:1 CHECKOUT_CURRENCY=USD): buyer pays in USD.
- single:subscription-full-manual / single:subscription-full-auto (SUB_RENEWAL): 2 buyers; list + dates; buyer B pause
  -> resume -> extend 3 days -> (manual) pay renewal from the ?renew= link -> cancel; each event checked in the Google
  Sheet (Settings -> Product setup -> Sheet link). Problems are logged as CHECK ❌ and the run fails at the end.
- membership:subscription-manual / membership:subscription-auto: same on a membership course (USD 5) + member access
  checks (paused = no access, resumed = access, cancelled at period end = access until the end).
- membership:weekly / monthly / quarterly / yearly / onetime / all (USD) and membership-inr:* (INR): course pricing per
  billing frequency -> enroll -> Stripe card -> thank-you page.
- trial:* (freeTrialMultiPlan / freeTrialYearly): FlexiFunnels signup trial per plan, with card or no card.

## Past failures (dashboard runs, Nov-Dec 2026)
- '"Finish Setup" did not save the subscription price (still on "Review Your Configuration")': seen twice in
  single:subscription-full-auto (autopay with Stripe). Summary read "INR 100 / every_2_days until cancellation" and the
  button did nothing for 2 x 45 s. The code now waits 90 s per try and logs the app's API answer. Re-check autopay plan
  creation on the gateway.
- Summary / checkout show the raw value "every_2_days" instead of "every 2 days" (logged as a warning in about 26 runs).
- Manual renewal: the screen still says "Renews automatically" / "Charged every month" (wording bug, see docs).
- While paused, a membership buyer could still open the course (CHECK ❌ twice). While paused, Next Payment kept the old
  due date instead of the resume date (warning).
- "The subscriber page did not open" and 'The "Subscription Management" dialog did not open': the table re-renders after
  the search; Manage needs a second click.
- Purchase ended on a URL with ff_purchase_mode / ff_order_id (ff_amount 200 vs ff_og_price 100 = 2 bumps added) that was
  not seen as Thank You: the test now records the published Thank You URL first.
- 'Product "QA ... SubFull FE" was not found in Products' after a resume; "Stripe card details did not load within 90s"
  in membership:subscription-manual (minimum charge or network); purchase webhook missing in the sheet once.
- Many "Target page, context or browser has been closed" / "Stopped before it finished" = the person stopped the run,
  not an app bug.

## Test-case catalogue (what to cover)
SUB-SET (P2): both renewal types offered; acknowledgement required for manual; grace shown only for manual, default 7,
  boundaries; each frequency updates the price label + preview; trial on/off + 1 / 730 / 0 / 731; fixed number of
  payments; upfront fee; Summary text (P3: no raw values, mentions manual renewal + grace); plan made Preferred;
  currency locked after saving; webhook rules saved for every event.
SUB-BUY (P1): start with trial (nothing charged except bumps, status trialing, Next Payment = +trial); without trial
  (first payment Paid, Cycles Billed 1); in another currency (USD price shown, subscription in USD); bumps on a manual
  plan; autopay plan offers no bumps; price below the minimum (card form never loads = bug to report).
SUB-MANAGE (P1): pause -> paused + access removed + webhook; resume -> active + access back; extend N days -> Next Payment
  +N; cancel at period end -> cancelled, access until the end; cancel + revoke immediately -> no access now.
SUB-RENEW (P1, needs days): autopay charged on the due date (Cycles Billed 2); manual: renewal email with Pay now link,
  nothing charged automatically, pay from ?renew= link -> 2 cycles; past due in grace; expiry after grace; old link
  after expiry; renewal charged in the currency first paid.
SUB-MAIL (P2): trial started, trial ending, renewal reminder, payment failed, expired, cancelled emails per setting.

## Automation notes
- Reuse ProductsPage.createProduct(name, price, { subscription: { renewal, frequency, trialDays, graceDays,
  otherCurrencies } }) and addSubscriptionPrice for an existing product; SubscriptionsPage for the list / dialog; never
  write new pricing code in a test.
- addCycle / addDays / appDate / parseAppDate in SubscriptionsPage compute expected dates; trackSubscription saves the
  subscription for later reminders.
- Pay with payOnStripeCheckout (renewal link opens the checkout directly, details pre-filled).
