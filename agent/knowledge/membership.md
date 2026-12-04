---
feature: FlexiMembership
keywords: membership|fleximembership|course|lesson|\bmodules?\b|communit|members? area|member login|enrol|instructor|gamification|certificate|mock test|billing frequency|subscription terms
---
<!--
FEATURE GUIDE - read by BugHunter (agent/lib/guides.mts) for every AI step whose text matches the keywords above.
Sources (2026-12-04): the project's page objects pages/MembershipPage.ts, pages/MembershipSettingsPage.ts,
pages/MemberAreaPage.ts (via utils/membership-recipe.ts), config/selectors.ts (MEMBERSHIP_SELECTORS), the tests
tests/membership-recipes.spec.ts, membership-course-flow, membership-subscription, membership-billing-frequencies(-inr),
package.json, the last commits (4-step course pricing, lesson names, Settings menu) and the failed runs in
dashboard/runs/index.json. Sections ending in "(short)" go into every chat. No personal data in here.
-->

## FlexiMembership rules (short)
- Open: Projects -> 'Create Project' -> 'Launch a Course Membership' -> 'Launch' (NEW TAB); white label: Apps -> "Flexi
  Membership". 'New Membership' -> name -> 'Create' -> project page /projects/<id> (Courses, Communities, Members, Settings).
- Course wizard: Basics / Access & pricing / About the course / Availability. "Free — open to all members" or "Paid —
  requires purchase"; Support Email required.
- Paid pricing (NEW, 4 steps): 1 model (One-Time / Subscription) + Currency + Payment Gateways -> 2 "Subscription terms"
  (subscription only: Billing Frequency button 2 Days / Weekly / Monthly / Quarterly / 6 Months / Yearly, duration,
  trial) -> 3 price -> 4 Review "Ready to save". Gateway = the saved account name, never "the first one".
- After 'Create Course' the product, price and pages are built in the background (busy cover); the course card shows
  on the project page only when ready (can take minutes).
- Attaching a YouTube video RENAMES the lesson to the video title: set the name back before 'Save Changes'.
- Community: Public / Private; Standalone (Free / Paid one-time / subscription) or Course-Linked (NO price: access
  comes from the course). Owner = an existing instructor.
- Settings groups: General, Engagement, Marketing, Access & Advanced. A Settings menu left open blocks later clicks
  (Escape does not close it); never click Settings again when it is already open.
- Buyer: 'Enroll now' -> checkout -> pay -> thank-you -> member area login; new browser + new email each time.

## How this team writes membership test cases (short)
- Preconditions: profile, project new or existing, course pricing (free / one-time / subscription + frequency), currency
  (USD -> Stripe, INR -> Razorpay / Cashfree), modules + lessons, communities (visibility, standalone / linked, price).
- One behaviour per case: create, price, publish, buy, member access, community action, setting.
- Check both sides: builder (course card, product price, Members list, Subscriptions) and buyer (thank-you, member area
  shows the course / community, lesson video plays, mark complete).
- Negative twins: no access before buying, access removed on pause / cancel at the right time, linked community without
  the course, free community without login, Create Course disabled until required fields are filled.
- P1 = purchase + access + subscription money; P2 = creation / settings / members; P3 = layout, templates, copy.

## Screens and real locators
- Project: getByRole('button', { name: 'New Membership', exact: true }), textboxes 'Membership Name *',
  'Membership Description', button 'Create'. Existing project: textbox /Search by name or code/i -> card by name.
- Course: getByRole('button', { name: 'New Course' }) -> (newer apps) /^\s*Create Manually\b/i or "Fastest Create Using
  AI" -> textbox 'Enter course name', 'A short summary of this' -> step button /^\s*Access & pricing\b/i ->
  buttons 'Free — open to all members' / 'Paid — requires purchase' -> textbox /support@yourbrand\.com|Support Email/i
  -> /^\s*(Best Revenue\s+)?Subscription\b/i or /One-Time Payment/i -> currency button like "US Dollar (USD)" /
  "Indian Rupee (INR)" -> /Select payment gateways|\d+\s+selected/i + textbox /Search gateways/i -> /^\s*Continue\s*$/
  -> heading /^\s*Subscription terms\s*$/i + frequency button /^(2 Days|Weekly|Monthly|Quarterly|6 Months|Yearly)$/
  -> Continue -> getByRole('spinbutton') price -> /^\s*Review\s*$/ -> getByText(/Ready to save/i) ->
  getByRole('button', { name: 'Create Course', exact: true }) (disabled: the form shows "Still needed ...").
- About the course: rich editor (.jodit-wysiwyg, in a frame), 'Create Instructor' / 'Add your first instructor',
  textboxes 'e.g. Jane Doe', 'A short bio shown on the', 'Search a city or area — e.g.' (click the suggestion),
  'Close instructor manager', instructor list /^\s*—\s*None\s*—\s*$/. Image: 'Choose image' -> gallery -> 'Insert image'.
- Curriculum: 'Add Module' -> textbox 'e.g. Getting Started' -> 'Add module' -> click module -> /edit\s*lesson/i or
  /add\s*(a\s*|new\s*)?lesson/i -> textbox 'e.g. Welcome & overview' -> 'Choose' -> 'YouTube' -> textbox
  'https://youtu.be/dQw4w9WgXcQ' -> 'Search' -> click the video -> 'Save video' -> 'Save Changes'. Back: link /Back to courses/i.
- Community: link 'Communities' -> 'New Community' -> /^\s*Public Community/i or /^\s*Private Community/i -> textboxes
  'Enter community name', 'What is this community about' -> owner field "Select a community owner" + 'Open list' ->
  /^\s*Standalone Community/i or /^\s*Course-Linked Community/i (+ 'Select a course product') -> Free / Paid -> price,
  interval, gateways -> /^\s*Create Community\s*$/i (button can say "Saving…" for 30s+).
- Members: link Members -> 'Invite Members' -> full name, email, password, confirm -> product tick rows in two panels
  (Course products / Community products) or 'Select all' -> 'Add Member'; red "Select at least one product" until one is ticked.
- Publish (older product wizard): Products -> 'My Products' -> 'Search by product name' -> product -> 'Continue to
  Payment & Pricing' -> 'Continue to After Purchase' -> 'Continue to Landing page' -> 'Start designing' -> 'Edit' ->
  'Publish sales page' / 'Checkout Page' tab -> 'Publish checkout page' / 'Thank-you Page' -> 'Publish thank-you page'
  -> 'Sales & Checkout page' tab for the live URL. Sales page: the SECOND 'Enroll now' link is the real CTA.
- Settings (MembershipSettingsPage): button /^\s*Settings\s*$/ (check aria-expanded first) -> group button (sub-menu
  opens on hover) -> item. General -> Templates ('Templates Pick the layout', 'Apply template'; 6 layouts: Classic,
  Studio, Catalog, Campus, Creator, Spotlight); Engagement -> Certificate (switch /Enable certificate/i), Gamification
  (points, 'Add your first level', 'Enter badge name', 'Enter reward name'), Quiz / Test ('Choice A..', pass mark,
  attempts, 'No interval', 'Done'), Live Mock Test; Marketing -> Banners & popups; Access & Advanced -> Security,
  Membership Menus (switches "Hidden from members").

## Flows and npm scripts
- Recipes (tests/membership-recipes.spec.ts + utils/membership-recipe.ts), npm run membership:<id>: quick (course +
  linked + free community, buy; also the white-label check), course-create, community-create(-buy),
  community-course-linked, communities(-quick), member-invite, full-build (no purchases), member-area (course video,
  mark complete, community post / like / comment / reply, "Earn by sharing" link bought in a fresh browser, sign out),
  ai-course, existing, existing-member-area, existing-add-community, settings, mock-test (MOCK_TEST=1).
  INR: membership-inr:communities-quick / community-create-buy (buyer pays by hand in Razorpay / Cashfree).
- Billing frequencies: membership:weekly / monthly / quarterly / 6months / yearly / onetime / all (USD, Stripe) and
  membership-inr:* (INR). Each: new project -> course with that pricing -> module + lesson -> community -> publish -> buy.
- membership:two-courses (subscription + one-time course, live Stripe purchase).
- membership:subscription-manual / -auto: course built in FlexiMembership (one-time USD), then the main dashboard adds a
  subscription price (Preferred) + webhook rules; buyers A + B enroll; pause / resume / extend / renew / cancel checks.
- Env: QA_PROJECT_NAME + MEMBERSHIP_COURSE (existing project), COURSE_READY_MIN (default 6), INR_GATEWAY, MIN_CHARGE.

## Known pitfalls
- A Settings menu left open by an earlier step blocks clicks; clicking Settings again would shut it: read aria-expanded.
- Settings sub-menus open on hover: mouse move onto the group, then click, then ArrowRight. Gamification may be renamed
  or missing on a plan (now warned and skipped).
- Lesson rename by YouTube video (see rules). Course not on the project page for minutes: reload every 20s, don't fail early.
- Busy covers ("Creating Course / Community") block every click; wait, or "Continue in background" after the limit.
- Dropdown lists left open block "Create Community" / "Create Course": close them first.
- The project page behind a settings dialog shows the same names (course cards): pick options inside the open dialog.
- Course pricing grew from 3 to 4 steps: code that types the price right after Continue fails on a subscription.

## Past failures (dashboard runs, Nov-Dec 2026)
- community-course-linked: subscription course stopped right after the gateway (locator.waitFor Timeout 10000ms) - the
  new "Subscription terms" step; fixed by the 4-step pricing code.
- community-course-linked: "The course form for "Course Free ..." could not be completed (Create Course stayed disabled)"
  - a free course after a paid one; the form still wanted something.
- community-course-linked: "Settings -> Engagement: "Gamification" did not show (its sub-menu did not open)" - menu left
  open / renamed entry. Also "Target page, context or browser has been closed" (run stopped).
- subscription-manual: "Buyer B enrolls" - "Stripe card details did not load within 90s after selecting Stripe";
  "Buyer A goes to the dashboard Subscriptions tab" - locator.click Timeout 15000ms.

## How to write test cases for this feature
- Name the setup first: project, course (pricing model, currency, frequency, trial, price >= minimum charge, gateway),
  module / lesson count + video, community (public / private, standalone free / paid / subscription or course-linked),
  member added by hand or by purchase.
- Steps name the browser: "Creator (logged in, membership tab)", "Buyer 1 (new browser, unique email)".
- Coverage: each pricing type x frequency (2 Days, Weekly, Monthly, Quarterly, 6 Months, Yearly, one-time, free) shows
  the right price + interval on checkout and in Subscriptions (Next Payment = start + 1 cycle); course-linked community
  appears for course buyers only; standalone paid community buyable on its own; invited member sees only the ticked
  products; lesson name kept after a video; quiz / certificate / gamification / menus saved and visible to members;
  template applied; INR via Razorpay / Cashfree; Earn by sharing link credits the purchase.
- Subscription life cycle: pause -> access removed; resume -> back; extend -> Next Payment moves; manual renewal from the
  payment link -> new cycle; cancel at period end -> access until the end date; webhooks per event.
- Negative twins: member area without purchase, private community without access, linked community without the course,
  Create Course with no support email / no gateway / price below minimum, wrong frequency saved.
- Priorities: P1 = purchase, access, renewal amounts and dates; P2 = creation, communities, members, settings;
  P3 = templates, images, ratings, copy.
