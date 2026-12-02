# Subscription - Manual renewal (no autopay): test cases

Explored on the Test account, 30 Nov 2026 (product → Payment & Pricing → Add Price → Subscription → Configure Details → Summary),
plus the FlexiFunnels MCP tool documentation and a read-only look at the subscription emails.
Automated flow: **`npm run single:subscription-manual`** (dashboard: Single product → "Subscription: manual renewal, 2 days + free trial",
always the Test account).

## What the screen offers (verified)

| Field | Values |
|---|---|
| Renewal | Automatic renewal (autopay) · **Manual renewal (customer pays each cycle)** |
| Manual renewal notice | "This is not an autopay subscription…" + a required box "I have read this…". Without it: "Please read and accept the manual renewal notice to continue." |
| Grace period (days) | shown only for manual renewal; default **7** |
| Billing frequency | **2 Days**, Weekly, Monthly, Quarterly, 6 Months, Yearly |
| How long it runs | Until cancelled · Fixed number of payments |
| Free trial | switch → "Trial length in days" (default 7; "gateways allow up to 730 days") |
| Other options | Upfront fee, Collect tax at checkout, Sell in other currencies |
| Gateways | each provider is labelled **"Manual renewal (no autopay)"** (Test account: SB Instamojo, mukesh, Om Paystack, Om Xendit, 2 others) or **"Subscription"** (autopay: Stripe, PayPal, Paddle…) |

## Test cases

P1 = money / access, P2 = behaviour, P3 = UI text. **Auto** = in `single:subscription-manual`; **Manual** = needs days to pass or a person.

| ID | Title | Steps | Expected | P | How |
|---|---|---|---|---|---|
| TC-SUB-01 | Renewal options | Add Price → Subscription → Configure Details → open Renewal | Automatic renewal (autopay) and Manual renewal (customer pays each cycle) | P2 | Auto |
| TC-SUB-02 | Manual renewal needs the acknowledgement | Choose Manual renewal, fill price, Save & Continue without ticking the box | Stays on step 2 with "Please read and accept the manual renewal notice to continue."; after ticking it continues to Summary | P1 | Auto (tick) / verified by hand (refusal) |
| TC-SUB-03 | Grace period field | Manual renewal → Grace period (days); try 1, 7, 60, 0, 61, -1, empty, 1.5 | Shown only for manual renewal, default 7; 1–60 accepted (MCP limit), others refused with a message | P2 | Manual (boundaries) |
| TC-SUB-04 | 2-day billing | Billing frequency → 2 Days, price 2 | Price label + preview follow the frequency | P2 | Auto |
| TC-SUB-05 | Free trial length | Free trial on → 2 days; also 0, 1, 730, 731 | 1–730 accepted; 0 / 731 refused | P2 | Auto (2) / Manual (boundaries) |
| TC-SUB-06 | Summary text | Save & Continue to Summary | "2 days free trial, then INR 2 / every 2 days until cancellation" | P3 | Auto (logs a ⚠️ for raw values) |
| TC-SUB-07 | Summary shows the renewal type + grace | Summary of a manual-renewal plan | Says it is manual renewal and the grace period | P3 | Manual |
| TC-SUB-08 | Wording with manual renewal | Read the frequency / "How long it runs" texts | No "charged automatically" / "renews automatically" wording | P3 | Manual |
| TC-SUB-09 | Currency locked | After saving, open General Settings | Currency shows "Locked — pricing already exists" | P3 | Manual |
| TC-SUB-10 | Manual renewal on an AUTOPAY gateway | Stripe (labelled "Subscription") + Manual renewal → buy | Either refused, or behaves as manual renewal (no card mandate, nothing charged on day 2) | P1 | Auto (purchase) + Manual (day 2) |
| TC-SUB-11 | Manual-renewal gateways | A product with only Instamojo / Xendit / Paystack | Only manual renewal possible; acknowledgement required | P2 | Manual |
| TC-SUB-12 | Start with a free trial | New customer buys on the live page | Checkout shows the trial (nothing / only the upfront fee today), Thank You page, "Your free trial has started" email | P1 | Auto (Thank You) + Manual (email) |
| TC-SUB-13 | Subscriber listed | Product → Subscriptions | Buyer listed, state trial, next billing = purchase + 2 days | P1 | Auto (listed) |
| TC-SUB-14 | No trial | Same plan without trial → buy | First payment taken at purchase, receipt email | P1 | Manual |
| TC-SUB-15 | Trial ending email | Wait until near the trial end | "Your free trial ends soon" email | P2 | Manual (day 1-2) |
| TC-SUB-16 | Renewal due (day 2) | Wait for the due date | "…is due for renewal" email with a Pay now link; NOTHING charged automatically | P1 | Manual (day 2) |
| TC-SUB-17 | Pay on time | Pay from the email link before the due date | Subscription active, next billing +2 days, receipt / renewal email | P1 | Manual |
| TC-SUB-18 | Past due in the grace period | Do not pay | State past due / payment due; access during grace as designed; payment-due email | P1 | Manual (day 2-9) |
| TC-SUB-19 | Pay late (in grace) | Pay on day 3-4 | Active again; next billing date = (to confirm: original due date or payment date) + 2 days | P1 | Manual |
| TC-SUB-20 | Expiry after grace | Do not pay for 2 + grace days | Expired, access removed, "subscription has ended" email | P1 | Manual (grace 1 day = fastest) |
| TC-SUB-21 | Expired customer pays the old link | Open the old Pay now link | Either reactivates, or tells them to buy again (to confirm) | P1 | Manual |
| TC-SUB-22 | Fixed number of payments | Fixed number = 2 | Stops after the 2nd payment, no more reminders | P2 | Manual |
| TC-SUB-23 | Upfront fee + trial | Upfront fee 5, trial 2 days | Upfront fee charged today, recurring after the trial | P2 | Manual |
| TC-SUB-24 | Product email sequence | Product's own subscription emails / follow-ups | The product's copy is sent instead of the account-wide one | P2 | Manual |

### Multi-currency with a subscription

Verified on screen: for a subscription, "Sell in other currencies" has **no Manual / Automatic choice** - every extra currency is a row
with its own recurring price and "Accept <currency> with" (the gateways that can bill it). "Billing frequency, number of payments, free
trial and tax are the same as your INR plan. A plan is created on each payment method you pick for that currency." The checkout gets a
"Pay in" switch, opening in INR. Automated: **`npm run single:subscription-manual-multicurrency`** (USD 1 + EUR 1, buyer pays in USD).

| ID | Title | Steps | Expected | P | How |
|---|---|---|---|---|---|
| TC-SUB-25 | Other currencies on a subscription | Sell in other currencies on → USD 1, EUR 1, each with Stripe (Atul_testing) | Rows saved; Summary / pricing list show the extra currencies | P2 | Auto |
| TC-SUB-26 | A currency without a gateway | Add AED, tick no gateway | "Needs a gateway"; Save & Continue refused until one is ticked | P2 | Manual |
| TC-SUB-27 | Buyer pays in USD | Checkout → Pay in USD → start the trial | USD price shown (USD 1 every 2 days, 2-day trial), Thank You, subscription in USD | P1 | Auto |
| TC-SUB-28 | Same trial / frequency per currency | Compare INR and USD plans | Same 2-day frequency, same trial, same grace | P2 | Manual |
| TC-SUB-29 | Manual renewal email in the paid currency | Day 2 renewal reminder for the USD subscriber | Pay now link charges USD 1 (not INR) | P1 | Manual (day 2) |
| TC-SUB-30 | Currency locked after saving | Product General Settings | Base currency locked; extra currencies editable on the price | P3 | Manual |

## Answers to the open questions (what the app and its docs say)

1. **Grace period:** a field "Grace period (days)" appears when Manual renewal is chosen, **default 7**, set **per price** (so per product).
   The FlexiFunnels MCP docs: "Manual-renewal subscriptions only (Instamojo, Xendit, Paystack): how many days, **1 to 60**, the subscription
   stays payment due after the due date before it expires and access is removed. Default 7. **Ignored for autopay gateways**."
2. **Email timing:** the subscription emails exist and are on by default: *renewal_reminder* ("a subscription that renews by hand is coming
   up for payment"), *payment_failed*, *expired*, *trial_ending*, *welcome_with_trial*… Extra follow-ups can be timed per email (minutes /
   hours / days after the email, or before/after the trial end or the next renewal; up to 15). **The exact number of days before / after
   the due date for the base emails is not shown anywhere**, and there is **no separate "payment due" email event** (the screen's notice
   mentions one) → ask devs.
3. **Paying during grace:** not documented on the screen or in the API → ask devs (or measure with TC-SUB-19).
4. **Expired customers and the old link:** not documented → ask devs (or measure with TC-SUB-21).
5. **Gateways:** every provider is labelled either "Manual renewal (no autopay)" (Instamojo, Xendit, Paystack-type gateways) or
   "Subscription" (autopay: Stripe, PayPal, Paddle…). The MCP docs tie manual renewal and the grace period to Instamojo, Xendit and Paystack
   and say grace is ignored for autopay gateways - **but the screen lets you choose Manual renewal with Stripe** (an autopay gateway) and
   shows the grace field → ask devs what happens then (TC-SUB-10).

## Found while exploring (to report)

- A price below the gateway's minimum is accepted (INR 2 with Stripe): the checkout's card form then never loads (Stripe: "No valid payment
  method types… amount (200) is lower than the inr minimum"), so nobody can pay. The screen warns about the maximum (RBI limit) but not the minimum.
  With a free trial the first payment is only the pre-ticked bumps (2 × ₹1 = ₹2), so even a ₹100 plan hit this. The buyer sees an endless
  card-form skeleton, no message. The tests now raise every price below the gateway minimum (`utils/min-charge.ts`: INR 50, USD/EUR 0.50).
- The checkout shows the raw value too: "INR 2/Every_2_days", "Then INR 2.00 / Every_2_days".
- Summary shows a raw value: "2 days free trial, then INR 2 / **every_2_days** until cancellation" (should read "every 2 days").
- With Manual renewal, the screen still says "**Renews automatically** until you or the customer cancels" and "**Charged** every month on
  the customer's billing date" - contradicts "nothing is charged automatically".
- The Summary does not mention manual renewal or the grace period.
- MCP `set_product_pricing` frequencies (weekly, monthly, quarterly, every_2_months, every_4_months, every_6_months, yearly) do not match
  the screen (2 Days, Weekly, Monthly, Quarterly, 6 Months, Yearly).
- Manual renewal can be chosen with Stripe although the docs say it is for manual-renewal gateways (TC-SUB-10).
