---
feature: Affiliate
keywords: affiliat|commission|payout|refund window|cookie|hard.?cod|last click|first referral|last referral|customer mapping|map(ped|ping)? customer|signup url|sign-up url|buyers can promote|revoke access|custom commission|special (rate|commission)|second.?tier|kyc|referral|\bai=\d|\bpi=\d|pay by bank|mark as paid
---
<!--
FEATURE GUIDE - read by BugHunter (agent/lib/guides.mts) for every AI step whose text matches the keywords above.
Sources: read-only exploration of the live app (Test account, 2026-11-28), the FlexiFunnels Affiliate MCP server
(https://app.flexifunnels.com/mcp/affiliate, 15 tools), and the QA team's own bug notes / recordings for this feature.
Sections whose title ends in "(short)" go into every chat; the rest is read with the feature_guide tool and in
QA Lab / the spec generator. Keep it free of personal data (no logins, no customer emails).
-->

## Affiliate rules (short)
- Vendor = the FlexiFunnels account that sells; affiliate = a person promoting the vendor's product for commission (own
  login, own app area at /affiliate). Buyer = a customer. Every buyer in a test is a BRAND-NEW browser (empty
  storageState) with a UNIQUE email, or old cookies / the saved session decide the result.
- A sale earns commission ONLY if the affiliate was APPROVED for that product at the time of the sale.
- Product rate vs special rate: one affiliate can get their own rate on one product ("Custom Commission" in the UI,
  set_affiliate_commission in MCP). A special rate beats the product rate; "product_rate" puts them back.
- Who gets the sale (product -> Affiliates -> Affiliate options -> "How a sale is credited"), current names:
  * Last click (default) = the latest link clicked wins every purchase.
  * First referral, hard coded = the FIRST link clicked wins and keeps the customer's later purchases of this product.
  * Last referral, hard coded = the link clicked LAST BEFORE BUYING wins and keeps later purchases.
  Old names still used in test code and sheets: Last Cookie = Last click; Absolute Hard Coding = First referral;
  Regular Hard Coding = Last referral.
- Cookie duration = how long after a click the affiliate can still earn (later = unreferred, nobody earns).
  Hard coding expires = how long the customer stays tied after buying (counted from the purchase).
  Steps 1/7/14/30/60/90/180/365 days or No expiry.
- Customer mapping: a customer email tied to an affiliate for one product, a product group or all products.
  LOCKED beats any link the buyer clicks; UNLOCKED applies only when no link was clicked. Exact product > group > all.
  Still only pays on products the affiliate is approved for.
- Repeat buyers: "Pay no commission when a past buyer buys again" = a later purchase of the same product by the same
  email earns nobody commission (other products still pay).
- Refund window: commission is held for the product's own window if set, else the account's (Payout Rules).
  "Release after (sales)" = completed sales an affiliate needs before anything is paid. Razorpay India: the transfer is
  made at checkout and held for the ACCOUNT window. Currencies are never added together. Amounts are before GST/TDS.
- Second-tier (recruiter) commission can be switched on but is NOT paid out at present: do not expect commission.
- Sales page and checkout must be on the SAME domain (subdomains of one domain are fine) or the referral is lost.
- Affiliate link format: <sales page>?ai=<affiliate id>&pi=<product id>. Signup URL: /affiliate-signup/<code>.

## How this team writes affiliate test cases (short)
- Name the setup first (preconditions): product type (Digital / Membership / Physical / community), price + currency,
  gateway, commission (type, value, renewal), sign-ups (I approve / automatic), crediting mode, cookie duration,
  hard-coding expiry, refund window, repeat-buyer rule, mapping if any, which affiliates (A1, A2, A3) are approved.
- One behaviour per case; the steps say WHICH browser does what: "Vendor (own browser)", "A1 (own browser)",
  "Buyer 1 (new incognito browser, unique email)".
- Click order is the test data: e.g. "Buyer opens A1 link -> A2 link -> buys" with the expected winner per mode.
- Verify on BOTH sides and say where: vendor Affiliates -> Sales (attribution Cookie / Hard-coded / mapping,
  commission, refund window, payout) AND the affiliate's My Affiliate Sales / Overview, and that NO other affiliate got
  it. Commission = exact number (price x % or fixed per unit, per currency). Sales can take up to ~3 min to appear.
- Always add the negative twin: not approved / revoked / denied / expired cookie / no ai= / unknown ai= / direct
  checkout URL / self-referral -> nobody (or the right person) is credited.
- Check emails + notifications where the action sends one (request, approval, auto-approval, revoke, messages).
- Cross-check numbers with the Affiliate MCP (read-only: get_affiliate, list_affiliate_sales,
  preview_affiliate_commission) when the UI and expectation disagree; MCP writes only on the Test account, preview first.
- Priorities: P1 = money (who is credited, how much, refund window, payout state); P2 = setup / approval / revoke /
  mapping behaviour, emails; P3 = UI, filters, validation, copy.

## Screens and real locators (vendor)
Main menu link "Affiliates" -> /affiliate/partners. Tabs (role=button in navigation "Tabs"):
- My Affiliates (/affiliate/partners): searchbox "Search" (name, email, phone or affiliate id); filter buttons
  "Product" (listbox of "<name> (#<id>)"), "Approval" (Any status | Waiting on you | Approved), "Applied" (Today ...
  All Time | Custom range), checkbox "Messages Only those who wrote to me"; "Export CSV"; table columns # Name Email
  Aff. ID Product Applied Approval Actions. Row: product chip button (opens dialog "Affiliate User Details": products
  applied for, status, commission, message, "How they get paid", "Create a Stripe connect link", "Pay by hand" + reason),
  "Messages"/"Send a message", approve (green tick) / deny (red x) icon buttons while waiting, "Manage".
  Manage -> dialog "Manage Products": one card per product (status Approved/Pending, type, "ID - <product id>",
  "Affiliate ID - <id>") -> "Go to Affiliate Settings" (approved only) -> tabs "Affiliate Link" (textbox "Affiliate
  Link" + "Copy Link"), "Custom Commission", "Revoke Access"; "Back to products", "Close", "Save".
- Products (?activeTab=affiproducts) "My Affiliate Products": searchbox "Search" (title, exact product id or signup
  code), "Sort", "Type" (Any type | Digital | Membership | Physical), "Currency", "Added from/until"; each card
  "<name> <type>", "ID - <id>", button "Get signup URL" -> dialog "Affiliate Signup URL" (textbox, "Copy Link").
- Sales (/affiliate/sales): summary (Affiliate sales, Needs manual payout, Commission earned per currency, Ready to pay,
  In refund window, Hard-coded); filters textbox "Affiliate", "Product", "Customer", "Order ID", buttons "Payout
  status", "Currency", "Sold from/until"; quick buttons "All sales" "Ready to pay" "Still in refund window" "Pay by
  bank"; "Download CSV"; table Sale date | Customer | Product | Affiliate | Attribution (Cookie / Hard-coded / mapping)
  | Commission ("x of <price> <cur>") | Refund window ("N days left" + date) | Payout (Not yet calculated, Nothing owed,
  Pay manually + "Mark as paid" / "Hold", Paid).
- Customer Mapping (/affiliate/customer-mappings): "Add affiliates" (sign up affiliates yourself), "Approve products
  for an existing affiliate", "Product groups N Manage"; form "Map a customer": textbox "buyer@example.com", button
  "Select an affiliate", searchbox "Search by name, id or group…" / "All my products", textbox "Why this customer is
  mapped", checkbox "Lock this customer to the affiliate (no other affiliate can claim their renewals)" (checked by
  default), "Save mapping", "Map many at once"; list "Mapped customers (N)" with filters Locked / Source.
- Performance (?activeTab=affiperformance), Customers (?activeTab=afficustomers).
- Payout Rules (?activeTab=affipayoutrules): spinbutton "Refund window (days)", spinbutton "Release after (sales)",
  "Save" (applies to commission from now on).

## Product affiliate settings (one product)
/products/edit/<id>?section=affiliates (left menu "Affiliates"). Banner "Keep the sales page and checkout on the same
domain". checkbox "Setup your Affiliate Do you want affiliates to promote this product?" (id affiliateToggle). Tabs:
- "Affiliate Commissions": summary (Commission, Commission held, Payout released) + "Edit" -> dialog "Affiliate
  commissions": button "Commission type" (Percentage of the sale | Fixed), spinbutton "Commission rate" (live hint
  "Affiliates earn 78% — about USD 70.2 on a USD 90 sale"), button "Refund window" (Use my account default | A set
  number of days -> "Refund window (days)" | no refunds), textbox "Message to affiliates", textbox "Affiliate terms &
  conditions link(optional)", "Cancel" / "Save". Renewal rate for subscriptions; per-currency fixed amounts for
  products priced in other currencies by hand.
- "Affiliate Options": summary (New sign-ups, Sale credited to, Cookie duration, Hard coding expires) + "Edit" ->
  dialog "Affiliate options": button "New sign-ups" (I approve each affiliate | automatic), radios (name=cookietype)
  "Last click" (lastcookie) / "First referral, hard coded" (firstcookie) / "Last referral, hard coded"
  (hardcodelastcookie), buttons "Cookie duration", "Hard coding expires", "Also credit this affiliate on these
  products" (searchbox "Search your products" + checkboxes = hard_coded_product_ids).
- "Buyers Can Promote": checkbox "Pay no commission when a past buyer buys again ...", "What buyers of this product
  can promote" (searchbox "Search your products", product checkboxes; buyers get a ready-made link in their member
  profile and are approved automatically).
- "Back" / "Next" at the bottom. NOTE: tests/affiliate*.spec.ts + pages/AffiliatePage.ts were written for the OLDER
  dialogs ("Setup affiliate Commissions", "Choose your affiliate options", listbox "Cookie Type", "Set Affiliate
  Options"); the live app now uses the summary + Edit dialogs above, so those methods need updating.

## Specific affiliate on a specific product
- Approve per product: the approve tick opens "Approve Affiliate and Products" with a checkbox per requested product;
  "Approve products for an existing affiliate" (Customer Mapping tab) puts an affiliate on another product without a
  request. Sign-ups set to automatic approve at once (Buyers Can Promote buyers are always automatic).
- Custom Commission (Manage -> Go to Affiliate Settings -> "Custom Commission"): checkbox "Setup your custom
  commission" -> button "Commission Type" (Percentage | Fixed), spinbutton "Product commission in (%)" (or amount),
  button "On subscription renewals" (Pay the same as the first purchase | none | custom), note "Affiliate will receive
  N% commission on this product.", "Save". Only for an approved affiliate. Other affiliates keep the product rate.
- Landing page per affiliate: MCP set_affiliate_commission landing_page (sales page or a promotable page).
- Revoke Access: checkbox "Setup your Revoke Access" -> textbox "Message to Affiliate" -> "Save" (note says an email
  is sent). After revoking: no new commission for that affiliate on that product; the link must stop crediting.

## Affiliate side (/affiliate)
- Own nav: Dashboard, Products ("Vendor List" -> "View Products" per vendor). Tabs "Overview" (Today / Yesterday / This
  Week, Currency group INR/USD buttons, "Refresh", cards Total Sales, Gross Revenue, Your Daily Profit, Earnings /
  Visitor, Net Revenue, Sales Page Views, Unique Visitors, Checkout Views), "Your Transaction", "My Affiliate Sales"
  (searchbox "Product name or id, order id", rows by customer email with product, sales amount, commission).
- Product page for the affiliate: "Affiliate Link" and "Second Tier Link and Statistics" (Referred Affiliates,
  Transaction, Refund, Net Commissions).
- Signup page /affiliate-signup/<code>: login if needed, textbox "Message", checkbox "I have clearly understood",
  "Send Affiliate Request"; shows commission, message to affiliates and "Check Affiliate Terms & Conditions".
- Profile -> Payment Details, KYC Details (paid as individual/business, country, PAN + document, Aadhaar + document,
  address; "awaiting review"; once submitted it is locked until support reopens it). Members of a FlexiMembership
  course see "buyers can promote" links in their member profile.

## Affiliate MCP (connector "affiliate", Test account)
Read (free, safe): get_affiliate_programme (all products or one: commission, referral policy, signups, repeat buyers,
promotable pages, buyers-can-promote, payout rules), list_affiliates (status pending/approved/denied, product, search),
get_affiliate (products + status, special_commission, share_link, landing pages, payout, identity check, owed per
currency), list_affiliate_sales (payout_state paid/awaiting/manual/failed/on_hold/nothing_owed/not_calculated,
window elapsed/waiting, credited_by referral_link / customer tie, rate_came_from), get_affiliate_performance,
get_manual_payout_batch (GST/TDS), list_customer_mappings (+ product groups), preview_affiliate_commission (applies the
real rule: approved? special rate? repeat buyer? tax), check_affiliate_tracking_domains.
Write (preview first, apply with confirm_edit=true, TEST ACCOUNT ONLY, only when the person approved):
set_affiliate_programme, set_affiliate_commission, save_customer_mapping, bulk_map_customers, save_product_group,
set_affiliate_payout_rules. Approve / deny / revoke / hold / mark paid / delete a mapping are UI only.
Known: get_affiliate needs affiliate_user_id OR affiliate_email but its schema lists no required field.

## Test-case catalogue (what to cover)
AFF-SET (setup, P2): enable/disable "Setup your Affiliate"; commission % and fixed (0, 100, decimals, >100, negative,
  empty -> validation); live earning hint matches the rate; renewal same/none/custom; per-currency fixed amounts on a
  multi-currency product; message + terms link shown on the signup page (invalid URL rejected); each sign-up mode;
  each crediting mode + cookie duration + hard-coding expiry saved and shown in the summary; Buyers Can Promote list;
  product with commission not set = no signup link.
AFF-JOIN (P2): signup URL opens the request form; request with message; wrong password -> clear error; already
  requested -> no second form; vendor sees "Waiting on you" + message icon; approve per product; deny; auto-approve;
  emails for request / approval / auto-approval / deny; affiliate sees the product and link after approval only.
AFF-ATTR (crediting, P1) - new browser + unique email per buyer:
  Last click: A1->buy = A1; A1->A2->buy = A2; A1->A2->A1->buy = A1.
  First referral: A1->A2->buy = A1; repeat purchase later after clicking A2 = still A1 (within hard-coding expiry).
  Last referral: A1->A2->buy = A2; later purchase after clicking A1 = still A2 (within expiry); after expiry = new link.
  Cookie expired -> nobody; no ai= -> nobody; unknown ai= -> nobody; ai of an affiliate not approved / revoked /
  denied for this product -> nobody; direct checkout URL after an old affiliate click (expected per mode);
  incognito; sales page and checkout on different domains (not credited - tracking-domain warning);
  "Also credit on these products" (hard-coded customer buys a listed product -> same affiliate).
AFF-COMM (P1): product rate; custom commission for A1 only (A1 gets special, A2 product rate); fixed vs %; quantity >1;
  renewals per setting; multi-currency (INR/USD/EUR manual prices) amounts per currency; coupon / bump / order total
  basis; repeat buyer with "Pay no commission" on (0 for everyone) and off; self-referral (affiliate buys through own
  link / buyer of a course shares the community link) -> per rule; second tier shows no commission (not paid out).
AFF-MAP (P1/P2): locked mapping beats a clicked link; unlocked applies only with no link - test both with the SAME
  mapped customer email (mapped to A1, clicks A2's link: locked -> A1, unlocked -> A2; no link -> A1 both ways; an
  unmapped email proves nothing); scope product vs group vs all
  (exact product wins); mapping to an affiliate not approved on the product -> no commission; bulk map; edit / remove;
  membership course + mapping pays the mapped affiliate.
AFF-PAY (P1): refund window from product setting (e.g. 6 days) shown on Sales (not the account default); account
  window used when product = default; "Release after (sales)" holds the first N sales, pays all on N+1; Ready to pay /
  Still in refund window / Pay by bank lists; Pay manually -> Mark as paid / Hold; refund inside the window -> nothing
  owed; GST/TDS in Pay-by-bank; Stripe connect link; Pay by hand needs a reason.
AFF-REV (P2): revoke with message -> email with that message, notification, link stops crediting, chat closes;
  revoked / denied affiliate can no longer message (vendor + affiliate side).
AFF-MSG (P3): message from affiliate shown under the affiliate name (not the product name); message icon before /
  after approval; long message length limit; pasted text; email per message (not only the first); notification list
  after back / refresh.
AFF-DASH (P2/P3): affiliate Overview / Your Transaction / My Affiliate Sales numbers match vendor Sales; currency toggle;
  Refresh stays on the tab; Today / Yesterday / This Week; Earnings/Visitor with no commission = 0; vendor filters
  (Product, Approval, Applied incl. Custom range - no future dates), search by affiliate id, sort, pagination,
  Export / Download CSV matches the table.
AFF-KYC (P2/P3): KYC upload (PAN/Aadhaar), file type + size limits (PNG vs PDF, oversized), PAN format validation,
  status awaiting / rejected with reason, data kept after refresh, step 2 reached, locked after submit.
AFF-MEM (P2): FlexiMembership products / communities: affiliate link visible in front-end, digital products listed in
  Buyers Can Promote, commission tracked for membership + community purchases, terms + subscription prices same as
  the old dashboard; sub-users cannot / can enable affiliate (expected behaviour to confirm).

## Bugs found before (re-test these as regression)
- Product refund window set to 6 days but Sales showed the account default (3 days); refund-window select saved but UI
  kept the old value.
- Revoke Access: the message was not emailed (access was revoked); revoke from backend sent mail but no notification;
  after revoke the vendor had no chat icon while the affiliate still saw old chats.
- Auto-approved affiliates got no email; manual approval emails arrived late.
- Message icon hidden after approval; denied products still allowed chat both ways; affiliate's message shown under
  the product name; message emails only for the first message; notification list wrong after back vs refresh.
- Commission not recorded: direct sales URL purchase; membership product purchases; member buying a shared course via
  affiliate link; customer mapping on membership courses ($7 missing); multi-currency purchases outside USD.
- Wrong attribution: incognito referral; affiliate cookie kept on a direct checkout URL; checkout shows the wrong
  affiliate referral text; error after several link visits with the same email; self-referral commission issued.
- Affiliate dashboard: currency toggle glitch on load (Overview, Affiliate Sales), Refresh redirects + resets currency,
  Earnings per Visitor shown with no commission configured; product filter allowed future dates and hid results.
- Signup: wrong password gave no validation when sending the request.
- Second tier: no data / commission shown (expected while second tier is not paid out - confirm with dev).
- Repeated purchase notification emails for product-link sales.
- FlexiMembership: community affiliate link missing in front-end; digital products missing in Buyers Can Promote;
  buyer purchase links shown without front-end access.
- KYC: oversized files accepted / late size error, PNG rejected at 1 MB while PDF works, invalid PDF accepted without
  PAN check, no rejected status / reason, data reset on refresh, step 2 not reached.

## Automation notes
- Existing flows: affiliate:full (project + product + 2 affiliates + 3 crediting modes, start here), affiliate:enable,
  affiliate:join, affiliate:absolute (= First referral), affiliate:regular (= Last referral), affiliate:last-cookie
  (= Last click), affiliate:invalid-link, affiliate:dashboard. Accounts: Test profile vendor + affiliates from
  Settings -> Affiliate testing (affiliate-accounts.json, never printed).
- Reuse pages/AffiliatePage.ts (loginFresh, AffiliateVendor, AffiliateUser, buyThroughLinks) and
  utils/affiliate-check.ts (AffiliateBoards.verify waits up to AFF_WAIT_SEC for the sale on every affiliate's board).
- Not automated yet: custom commission per affiliate, revoke, customer mapping (locked/unlocked/scope), refund window
  + release-after, repeat-buyer rule, multi-currency commission, emails, KYC. For data checks prefer the Affiliate MCP
  read tools (exact numbers, no UI flakiness); set up data through MCP writes only on the Test account.
