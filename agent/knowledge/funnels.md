---
feature: Funnels
keywords: (?<!quiz )funnel|upsell|downsell|order bump page|thank.?you page|split test|wire (the )?pages?|publish(ed)? page|buyer path|\bFE\b|\bOTO\d?\b|\bDS\d\b|one.?click
---
<!--
FEATURE GUIDE - read by BugHunter (agent/lib/guides.mts) for every AI step whose text matches the keywords above.
Sources (2026-12-04): the project's page objects pages/FunnelPage.ts, pages/FunnelBuilderPage.ts, pages/PaymentPage.ts,
pages/ProductsPage.ts (connectProductPages), pages/SplitTestPage.ts, utils/funnel-build.ts, utils/stripe-checkout.ts,
tests/funnel-flows.spec.ts, tests/full-funnel-flow.spec.ts, tests/funnel-only.spec.ts, tests/split-*.spec.ts, package.json,
the last commits, and the failed runs in dashboard/runs/index.json. Sections ending in "(short)" go into every chat.
No personal data in here (no logins, no account or client names).
-->

## Funnel rules (short)
- A funnel lives in a PROJECT. Pages: per step a Sales page + a Checkout page (FE, OTO1, DS1, OTO2, DS2), plus ONE shared
  "Thank You" page (type "Thank You (Purchase)"). Each step has its own PRODUCT, connected to its sales + checkout page.
- Funnel tree (Funnels -> Create New Funnel): FE --Purchases--> OTO1; OTO1 --Purchases--> OTO2; OTO1 --Say no to--> DS1;
  DS1 --both branches--> OTO2; OTO2 --Say no to--> DS2; DS2 branches stay empty (= Thank You).
- Two types: "Normal Funnel Standard" (= Regular: every purchase opens that product's checkout, card each time) and
  "One-Click Upsell Save payment" (card only once on FE; buying an upsell goes straight to the next page).
- Sales page buttons: CTA "Click Here to Get Access" and "No thanks" (not on FE). Wiring = button -> Advanced Settings ->
  "Go To Next Step In Funnel" -> funnel -> own product -> Link To "Upsell / Downsell" (FE has no Link To). Single product
  (no funnel) = "Go To Next Step In Product" -> product.
- Checkouts: use Blank Template + the app's "Order Form" element (Others -> Order Form). Gallery checkout templates such
  as "Complete Your Booking" can be lead forms with NO payment section, so the order can never be paid.
- Every checkout must show ITS OWN product name. Another step's product on it = wrong wiring (a bug, stop).
- A checkout is NEVER paid twice. If the same checkout shows again after Complete Order, stop and check Sales.
- Save, then Publish (+ "Publish as Sales Page" / "Publish as Thank You (...)"), for every page. Unpublished = old content.
- Buyer = a brand-new browser + unique email. Never hard-code app.flexifunnels.com (APP_URL follows the profile).

## How this team writes funnel test cases (short)
- Preconditions: funnel type, which pages / products exist, prices (>= minimum charge), gateway by account name, profile.
- One buyer path per case, written as the click order: "FE buy -> OTO1 no thanks -> DS1 buy -> OTO2 buy -> Thank You".
- Check at every page: the right "Sales <KEY>" page, its checkout shows its own product, number of checkouts paid
  (Regular = 1 + buys, One-Click = 1), ends on a real Thank You page (not blank / error / failed payment).
- Negative twins: wrong wiring, unpublished page, checkout without payment, decline on every offer, reload after paying.
- P1 = money + path (right product, right price, paid once); P2 = wiring / publish / split serving; P3 = UI, copy.

## Screens and real locators
- Project page list: getByRole('button', { name: 'Add New Page' }) -> getByRole('textbox', { name: 'Enter Page name' })
  -> type dropdown locator('#page-type-button') / menu locator('#page-type-menu') (options "Sales Page", "Checkout Page",
  "Thank You (Purchase)") -> getByRole('button', { name: 'Add Page', exact: true }) (disabled until a type is picked).
- Template: getByText('Choose a Template'), getByRole('button', { name: 'Use This Template' }), or
  getByText(/^\s*Blank Template/i) + getByRole('button', { name: 'Select', exact: true }). Checkout pages get no
  gallery right after Add Page; they are reopened from the page list. Overview: link "Edit Page".
- Editor (canvas is an iframe): frame.getByText('+Add New Section') -> getByTitle('Section') -> '+Add Row' ->
  getByTitle('1 Column') / 2 Columns -> '+Add Element'; panels getByRole('button', { name: 'Components' }), 'Elements',
  'Blocks', 'Others'; elements getByTitle('Button'), getByTitle('No Thanks Button'), getByTitle('Order Form', { exact: true }),
  getByTitle('Double Order Form') (2-step checkout), getByTitle('Coupon code').
- Button action panel: getByRole('button', { name: 'Go To Next Step In Funnel' }) / 'Go To Next Step In Product';
  label getByText('Select Your Sales Funnel'); funnel picker button /--\s*select a funnel\s*--/ (white label: a native
  combobox with option "--Select a funnel--"); product = combobox (product names); product picker /--\s*select a one\s*--/;
  commit by clicking getByText('Advanced Settings'). Wrong drop spot shows toast "Invalid target position".
- Publish: getByRole('button', { name: 'Publish Publish the page live.' }) or /^Publish$/, then /^\s*Publish as /i, then
  'Close'. Live URL: getByRole('button', { name: 'Actions' }) -> getByRole('link', { name: 'Published URL' }) (new tab).
- Funnels list (APP_URL/funnels): 'Create New Funnel' -> textbox 'Enter Funnel name' -> 'Next →' -> type button ->
  'Next →' -> FE product in "Search and select a product..." -> 'Create Funnel'. Funnel Steps rows: product name +
  "ID: <n>", branches "Purchases" / "Say no to", button "Add Next Step".
- Product wizard (connectProductPages): project -> "Select a sales page" -> 'Continue to Checkout' -> project ->
  "Default Checkout page" / "Select a checkout page" -> 'Continue to Purchase' -> Support Email -> Digital Asset.
- Live buyer: link /click here to get access/i, link /^\s*no,?\s*thanks\s*$/i, checkout fields First Name / Email ID /
  Phone Number -> gateway -> card -> Complete Order (utils/stripe-checkout.ts).
- Split test app (Apps -> split test app): 'New Campaign' -> textbox 'e.g. Homepage Hero Test' -> project -> control page
  -> 'Create & continue' -> variant project + page + textbox 'Add notes…' (save the row with its green tick) -> Next ->
  Equal distribution -> Next -> Manual ("You pick the winner") -> Next -> 'Launch Campaign' -> 'Visit' (the split URL).

## Flows and npm scripts
- funnel:regular / funnel:oneclick / funnel:all-types (tests/funnel-flows.spec.ts): "Build" makes project + 11 blank pages +
  5 products + funnel + wiring + Order Form checkouts (20 resumable steps, saved in state/funnel-<type>.json), then 3 paths:
  Path 1 FE buy -> OTO1 no -> DS1 buy -> OTO2 buy; Path 2 FE buy -> OTO1 buy -> OTO2 no -> DS2 buy; Path 3 FE buy ->
  OTO1 buy -> OTO2 no -> DS2 no. Single parts: funnel:<type>-build, funnel:<type>-path1..3. FE_URL = run a path on any
  existing funnel without building.
- funnel:full (tests/full-funnel-flow.spec.ts, One-Click, buy everything), funnel:full-decline (FUNNEL_PATH=decline,
  No thanks everywhere), funnel:full-blank / funnel:full-blank-decline (PAGE_MODE=blank). PAGE_MODE=template = gallery
  templates instead of blank pages.
- funnel:only (funnel build on products of the last full run, state/last-run.json), funnel:products-only,
  funnel:pages-baseline, funnel:for (scripts/funnel-for.js), single:product (no funnel, the base flow).
- Split: split:single (FE Sales vs "FE Sales Variant", one product), split:optin, split:funnel-fe (One-Click funnel, FE
  variant, whole funnel bought from both), split:funnel-all (a variant for every sales page; SPLIT_JOURNEYS),
  combo:single-split-proof.

## Known pitfalls
- Funnel Steps has no row wrapper: steps are found by pixel row (product cell with "ID: n" + branch label). Right after
  "Create Funnel" the list can briefly show the PREVIOUS funnel's steps. OTO2 -> Say no to -> DS2 used to go missing:
  ensureStepWired re-checks, reloads, retries, then asks for a manual step.
- Never pick "the first option" for funnel / product / page: strict match by name (blind picks wired the wrong product).
- Page-type menu: a click on the menu wrapper selected the wrong type; the label is read back after each pick.
- After "Use This Template" the app can open the Overview or jump to another page: open the editor via "Edit Page".
- "Loading Editor..." can take over a minute; Save before Publish keeps buttons, wiring and forms.
- A Thank You template can have a "Click Here to Get Access" button or a form: it is not an offer / checkout. A quiet
  page counts as Thank You only if it is not blank, not an error and not "payment failed".
- Split tools send bots to the Original: the test removes automation markers and opens the Variant in a DIFFERENT browser
  (Edge <-> Chrome). Save the variant row with its tick, or Next stays greyed out.
- Stripe card form needs >= 50 cents (utils/min-charge.ts raises low prices for card gateways).

## Past failures (dashboard runs, Nov-Dec 2026)
- funnel:regular Path 2 (white label): "Regular funnel: buying DS2 should open its checkout page, but it went straight to
  thank-you" - the DS2 checkout was a gallery booking template (lead form, no payment). Fix: Blank + Order Form checkouts,
  and stripe-checkout.ts now stops with "This checkout page has NO payment section".
- funnel:regular build / paths on white label: "Target page, context or browser has been closed" (window closed / run
  stopped mid-step). funnel:full / full-decline: several "Stopped before it finished" (long builds, 25-50 min).
- split:single: "Split test: could not get past the variant step" (variant row not saved), "locator.click: Timeout
  120000ms" at the campaign step, "Stripe card details did not load within 90s after selecting Stripe (chosen twice)".
- split:funnel-all: "Split test: could not get past the winner step".

## How to write test cases for this feature
- Preconditions block: profile (user / test / whitelabel), project, funnel type, the 5 products with price + currency,
  gateway account name, page mode (blank / template), which pages are published.
- One behaviour per case. Steps say which browser: "Builder (logged in)", "Buyer 1 (new browser, unique email)".
- Expected result per page visited (heading "Sales <KEY>", checkout product name, price, gateway), the count of card
  payments, the final Thank You URL, and Sales / orders showing each product once for that buyer.
- Coverage: each funnel type x each path (accept all, decline all, mixed); FE-only purchase; DS1 both branches -> OTO2;
  DS2 last step -> Thank You; bumps / coupon / 2-step (Double Order Form) on a checkout; multi-currency checkout; split
  serving (both versions served, both buyable, stats per version); republish after a change shows the new content.
- Negative twins: unwired CTA, No thanks wired to the wrong step, checkout of another product, unpublished page, checkout
  with no payment section, reload / back after Complete Order (no second charge), declined card -> no Thank You.
- Priorities: P1 = right product / price / single payment / reaches Thank You; P2 = wiring, publishing, split serving,
  funnel type behaviour; P3 = templates, editor UI, copy.
