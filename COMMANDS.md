# BugHunter — Commands

Run every command from the project folder (`BugHunter`) in the VS Code terminal.

Every command below has two forms that do the same thing:

- the full `npx playwright test ...` command
- a short `npm run ...` shortcut

The browser is always visible (headed).

---

## 0. Test dashboard (run tests and see reports in the browser)

```
npm run dashboard
```

This opens **http://localhost:4178**. The **left menu** has six pages:

| Page | What it is for |
|---|---|
| **Dashboard** | The last or current run at a glance: total, passed, failed, skipped and pass-rate cards; the live test run with steps; the **browser viewport** (live while running, last screen afterwards) with tabs for Test steps, Console logs and Screenshots; a progress ring; recent logs; recent runs; and **All application screens (captured during the test)**, a picture of every page the test reached (Chromium and Edge, live view on) |
| **Run Tests** | The flow list, run panel, live view and full results (as before) |
| **Test Cases** | Every flow with its file, last result and last run. Tick several and **Run selected**: they run one after another (a queue; **Clear queue** or **Stop** at any time) |
| **Test Results** | Every run, newest first; click one for its full report |
| **Reports** | Daily reports, charts and common failures (as before) |
| **Settings** | Defaults for new runs (browsers, Mode, workers, close browser), live view, the manual-step wait, theme and wallpaper |

**When a test keeps its browser open at the end** (a single test leaves the Thank You page open on purpose), the run shows **"Passed – browser left open"** and the Stop button becomes **Finish run**. Press **Finish run**, close the test browser window, or run `npm run finish` in a second terminal. The test then ends normally and is saved as **passed**. To never keep it open, turn on **Settings → Close the browser when a run finishes**.

**The top bar** sets the defaults for new runs: **Browser**, **Mode** (**Headed** shows the browser window; this is the default. **Headless** hides it, and the live view still works) and **Workers**. **Run tests** goes to Test Cases; **Stop** appears while something runs.

More about the Run Tests page:

- **Pick a flow:** the left panel lists every flow in plain words, grouped as Funnel, Membership USD, Membership INR, Single product and Free trial. Search finds one quickly.
- **Start it:** click a flow to open its run panel. It explains what the flow does step by step, then **Start run**.
- **Existing products:** use **Build a funnel on products you already have**, then fill in **Product ID** (for "QA tTpLzQ FE" type `tTpLzQ`) and **Project name** (exactly as in Projects).
- **A funnel of your choice:** each One-Click and Regular **path** has an optional **FE page link**. Leave it empty to use the last funnel built.
- **Live view:** the small panel on the right shows the whole test browser window, scaled down, as it runs. It follows the test into new tabs. ⤢ or a click enlarges it. **Off** stops the live view completely. It only takes pictures and never changes the test page.
- **Follow along:** the page shows steps, the buyer path (FE bought › OTO1 no thanks › DS1 bought (one click) › … › Thank You), the outcome, results per test and the full log. **Stop run** at any time.
- **First time in a new folder:** the dashboard installs the test tools and browser itself (**Set up now**, or automatically on the first run). Setup problems are explained in plain words.
- **Continue after a failure:** a separate tab for when a run broke part-way. **Build a funnel on products you already have** (Product ID + Project name) and the six buyer paths (optional FE page link) carry on without building everything again.
- **Messages:** after **each test** a notice says "Test completed successfully" (or failed), and when the run ends a completion card shows the totals, with **Run again**.
- **Tests at the same time (workers):** in the run panel, pick **1, 2, 3 or 4**. With more than 1, several tests run at once, each in its own browser (the dashboard adds `--workers=N --fully-parallel`). It only speeds up flows with several tests, such as all 6 pricings, both funnel types or all free trials. During the run, **Worker 1 / 2 / 3** buttons in the live view switch between the browsers.
- **Browsers:** in the run panel, tick **Chromium**, **Firefox** and/or **Microsoft Edge**. With more than one, they run **at the same time** (at least one worker per browser). Edge uses the Edge installed on this computer; Firefox is downloaded automatically the first time. The live view works for Chromium and Edge. From the terminal: PowerShell `$env:BROWSERS="chromium,firefox,edge"; npm run funnel:oneclick` (without `BROWSERS`, only Chromium runs, as before).
- **Reports:** the **Reports** switch in the header opens the report section, covered below.
- **Layout:** ☰ (top left) hides or shows the flow list. **Wallpaper** picks Aurora, Vortex, Horizon, Funnel rings, or **your own image** (JPG or PNG up to about 3 MB). **Day theme / Night theme** switches the look. All are remembered.
- **Header:** shows the last run's result, the pass rate of the last 20 runs, and how many runs today.
- **Run history:** every run is saved. Click one to see its report again. **Playwright report** opens Playwright's own report.

**Reports section:** press **Reports** in the header.

- **Filters:** period (Today, Last 7 days, Last 30 days, All), category and result, plus a search box.
- **Summary cards:** runs, passed, failed, pass rate, tests run and total test time.
- **Runs per day:** a chart of passed and failed runs.
- **Most common failures:** grouped by step and reason, with how often and when last seen.
- **Daily reports:** one section per day with every run. Click a run for its full report; **Playwright** opens that run's own Playwright report (the last 20 are kept).
- **Download CSV** or **Print / save as PDF** (in the print dialog, choose "Save as PDF").

**With Live Server:** keep `npm run dashboard` running, then right-click `dashboard/index.html` → **Open with Live Server**. The page connects to the dashboard, so the live view and **Start run** work there too. Without the dashboard running, it shows saved reports only.

Only one run at a time. Press **Ctrl+C** in the terminal to stop the dashboard. Saved runs are kept in `dashboard/runs/`. To use a different port: PowerShell `$env:DASHBOARD_PORT="4200"; npm run dashboard` (Live Server then only finds it on 4178, the default).

**Build a funnel on existing products from the terminal:**

```
npm run funnel:for tTpLzQ "QA Kdm tTpLzQ OneClick Project"
```

The first value is the product ID, the second the project name (exactly as in Projects).

---

## 0b. When the script gets stuck: do the step by hand, the run continues

For the funnel and single-product flows, a step the script can't do no longer stops the run. Instead the terminal (and the dashboard) shows:

```
>>> ✋ MANUAL STEP NEEDED: Wire "FE Sales" CTA 1/1
    What to do: Select the button -> Style Settings -> Go To Next Step In Funnel -> ...
```

1. **Do that step by hand in the test browser.**
2. **The run continues by itself** as soon as it can see the result: a page appearing in the list, the button's "WARNING" label disappearing, the funnel step showing, or the checkout moving on.
3. **If it can't tell,** press **I've done it – continue** on the dashboard, or run `npm run continue` in a second terminal.

It waits up to **5 minutes** per step (change with `MANUAL_WAIT_MIN`). To switch this off and stop straight away on failures, set `MANUAL_ASSIST=0`.

**Work you did yourself before the script got there** is noticed: a page that already exists is not created again, and a funnel step already in the tree is not added again.

**Covered steps:** creating pages, adding the CTA and No thanks buttons, wiring them, the funnel's DS2 step, and checkouts. Membership and free-trial flows keep their usual behaviour.

---

## 0c. Your own details (for teams): `my-details.json`

Each person who runs the tests keeps their **own** `my-details.json` in the project folder. It is **not shared through git**.

```json
{
  "loginEmail": "the FlexiFunnels account the tests log in with",
  "loginPassword": "its password",
  "testEmail": "your.name@company.com",
  "firstName": "YourName",
  "phone": "1234567890",
  "city": "Dehradun"
}
```

- **Test sign-ups** (free trials, buyers, opt-in leads) use `testEmail` with +aliases, such as `your.name+abc123@company.com`, so **every test mail goes to you**.
- **Editing it:** in a text editor, or **Dashboard → Settings → My details** (the password is only replaced if you type a new one).
- **A teammate's first time:** copy `my-details.example.json` to `my-details.json` and put their own details in it.
- **Environment variables** for the login still override the file, if you use them.

## 0d. Editor: Save, then Publish

After the script changes a page (buttons, wiring, forms), it now clicks **Save** next to Publish, waits for the save to finish, and only then publishes. Nothing done to the page is lost.

---

## 0e. New dashboard pages

- **Custom Scripts:** import your own scenarios. A short guide and three ready examples are in the **`examples/`** folder (`examples/README.md`).
  - **Getting code in:** drop `.spec.ts` files (several at once), choose files, or **paste** a script such as a codegen recording. **Start from template** gives you a ready skeleton that logs in with your `my-details.json`.
  - **Check:** compiles the script and lists its tests without running it.
  - **Save** / **Save & run:** files are saved in `tests/imported/` and listed under **Imported** in Run Tests and Test Cases.
  - **Managing them:** each imported script can be **Run**, **Edit**ed, **Rename**d, **Download**ed or deleted (✕). From the terminal: `npm run import -- path/to/file.spec.ts "Name"`.
- **Bug Sheet:** log bugs while you test.
  - **What a bug holds:** an ID (BUG-001…), title, scenario/steps, expected and actual result, severity, flow, assignee, page URL and screenshots. Add screenshots by upload, **Ctrl + V** paste, or **Grab the live test screen**.
  - **Status:** click **Open** / **Closed** to switch it.
  - **Finding bugs:** filter by status and severity, or search.
  - **Exporting:** **Generate PDF** opens a printable report (choose "Save as PDF" in the print dialog); **CSV** exports a spreadsheet.
  - **From a failed run:** **Report as bug** pre-fills the bug with the flow, its steps, the reason and the failure screenshot.
  - **Storage:** bugs are kept in `dashboard/bugs/`.
- **Settings:** now also has **desktop notifications** and **sounds** (run passed / failed / waiting for you), **export / import** of your dashboard settings, and **clear run history**.
- **Account (run panel):** **Another account** runs a test with a different FlexiFunnels login, for that run only (never saved).
- **Live wallpapers:** in the wallpaper picker or Settings, choose **Live: Starfield**, **Live: Waves**, **Live: Network** or **Live: Funnel vortex**. They pause when the tab is hidden and stay still if Windows "reduce motion" is on.
- **Laptop screens:** checked at 1280, 1366, 1440, 1536 and 1920px wide, with nothing going off-screen. At 1440px and below, the left menu shrinks to icons (hover for the name).
- **Tab icon:** spinning rings while a test runs, amber when it is waiting for you, a green or red dot for the last result.

## 0g. Shift reports and the Team Dashboard

**For each team member, at the end of their shift:**
1. **Start the shift:** at the start, **Shift Report → Start shift now** (optional; otherwise the shift starts at their first run of the day).
2. **End the shift:** at the end, **⏻ End shift** (top bar) → fill in **name, role**, "What I tested" and any **blockers** → **End shift & download report**.
3. **Send the file:** it is called `shift-report-<name>-<date>.json`. Send it to the team lead by chat or email. **Print / PDF** makes a readable copy.

The report collects everything from that time window: every run (flow, result, time, browsers, failure reason), the bugs logged or closed (screenshots optional), and the totals.

**For the team lead: Team Dashboard.** Drop everyone's report files on it (several at once; importing the same report again replaces it). Choose **Today / 7 days / 30 days / All** and **Everyone** or one person. It shows:

- **Summary cards:** members, shifts, shift hours, test runs, pass rate, bugs (open).
- **Team health rings:** pass rate, bugs closed, test time vs shift time.
- **Team activity:** passed and failed runs per day.
- **Top contributors:** a leaderboard (runs, bugs, hours, pass rate).
- **Issues found:** Bugs, Payment / checkout, Network / timeout, Not found / missing, UI / element. Click a card to list those issues.
- **Team members table** and **team bugs list.**
- **Exports:** **Team PDF** and **CSV**. Imported reports are kept in `dashboard/team/`.

## 0f. Check existing (read-only)

**Check a live page or split URL:** `CHECK_URL=https://... npm run check:url`, or the dashboard: **Run Tests → Check existing**. It changes nothing: no edits, no publishing, no form submit, no purchase.

- **Visits:** opens the URL several times in fresh browsers (default 6, `CHECK_VISITS`) and reports **which versions are served** (Original / Variant).
- **Each version:** checks that it **loads**, its **headline**, its **form fields** (Email / Name present?), whether it has a **SUBMIT** button, and its **CTA**.
- **Sales pages:** **follows that version's own CTA** and checks it reaches a **checkout with Stripe**. An error page (404 / 500) is a ❌. Turn this off with `CHECK_FOLLOW_CTA=0`.
- **Result:** a **checklist** of ✅ / ⚠️ / ❌ on the dashboard. The run fails only on a ❌.

---

## 0h. Schedules, Explain this failure, cleanup, mobile, visual and app checks

| What | Dashboard | Terminal |
|---|---|---|
| **Scheduled runs:** pick flows, a time and days; they run one after another at that time | **Schedules** (sidebar) | – |
| **Explain this failure:** What / Why / Fix for a failed run, plus **Copy failure report** | 💡 button on a failed run | – |
| **Pre-flight check** (read-only, ~30 s): login works, app opens, gateway names set, apps the flows need are on the account. Runs by itself before each scheduled batch; if it fails, that account's runs are skipped as "account setup" | Maintenance → Pre-flight check | `npm run preflight` (`$env:PREFLIGHT_APPS="FlexiViral"`) |
| **Morning digest:** every failed run of the last 24 h grouped by cause and kind (App bug / Test needs a fix / Account setup / Browser or network), what to do first; built daily, emailed with the run emails | Results → Morning digest (⚙ Automation for time, email, auto-resume, weekly cleanup) | `npm run agent:digest -- --since 24h [--triage] [--no-ai]` |
| **Bug tester + strategist review** of the current (uncommitted) work: TypeScript, every test loads, JSON, scripts/cards wiring, personal files, risky changed lines; then live proof of the changed + base flow | BugHunter chat: "bug test what we did" (tool bug_review) | `npm run agent:review [-- --fast] [-- --ai]` |
| **Auto-resume:** a run that failed on a timeout / network error and saves progress is resumed once from the stuck step | Results → ⚙ Automation | – |
| **Propose fix:** Claude Code reads a failed run, proposes the change (Apply card), then a Run card that resumes from the stuck step | 🛠 button on a failed run, or on a digest row | – |
| **Find test data** (read-only): projects, products and funnels the tests created | Maintenance → Find test data | `npm run maint:cleanup-find` |
| **Delete test data:** exactly the list from "Find", after you type DELETE | Maintenance → Delete test data | PowerShell `$env:CLEANUP_CONFIRM="DELETE"; npm run maint:cleanup-delete` |
| **Mobile check** (read-only): iPhone 13, Pixel 7, iPad Mini; layout fits, CTA tappable, form usable | Check existing → Mobile check | `$env:CHECK_URL="https://..."; npm run check:mobile` |
| **Meta Pixel + CAPI check** (read-only, hits to Meta blocked): Pixel id, PageView, CAPI mode, native vs hand-built form, one Lead with the shared -ld- id on Thank You, same id on reload. LEAD_SUBMIT=1 also submits the form (own test pages only) and checks the lead in FlexiFunnels | Check existing → Meta Pixel + CAPI check | `$env:CHECK_URL="<form page>, <thank-you page>"; npm run check:tracking` |
| **Backend check** (read-only, FlexiFunnels MCP): a lead is saved exactly once / a buyer has a completed order | - | `npm run check:backend -- --lead <email> --page <url>` or `-- --order <email>` |
| **Backend check inside a flow** (optin:email, single:product): `BACKEND_CHECK=1` logs whether the lead / order was really saved; `BACKEND_CHECK=strict` fails the run if not. Test profile by default, other profiles need `BACKEND_CHECK_ACCOUNT` | - | `$env:FF_ACCOUNT="test"; $env:BACKEND_CHECK="1"; npm run optin:email` |
| **Visual check** (read-only): desktop + mobile screenshots vs the known-good look; changes in red | Check existing → Visual check | `$env:CHECK_URL="https://..."; npm run check:visual` |
| **App smoke tests:** AI Site Builder, Website Cloner, Leads Navigator, Cookie Consent, AI Marketing Agent, Timeline Domination launch and load | Apps → App smoke tests | `npm run app:smoke` |

**Schedules**
- **Keep it running:** the dashboard must be running and the PC awake at the scheduled time (Windows: Settings → System → Power → Sleep: Never while plugged in).
- **Settings used:** runs use the Browser / Mode / Workers chosen at the top of the dashboard.
- **Results:** each schedule shows its last run (passed / failed). Click a failure to open it. **Run now** starts a schedule immediately.

**Explain this failure**
- **With Ollama running** on this PC, the answer comes from your local AI model. It prefers `qwen2.5`, or set `OLLAMA_MODEL`.
- **Without it,** the built-in explainer recognises the known failure types: browser missing, network, Stripe fields, wrong funnel page, split test, element not found, closed browser, payment gateway, and missing tools.
- **What gets sent:** only the error and the key log lines, with emails, card numbers and passwords removed.
- **Saved:** the answer is kept with the run. **Ask again** refreshes it.

**Cleanup**
- **What counts as test data:** names starting `QA…`, `<your name> Split Optin / Email Optin / Proof / Contest / Campaign`, `Split Test …`, `Proof …` or `Imported demo …`. Change this with `CLEANUP_PATTERN`.
- **Order:** funnels are deleted first, then products, then projects.
- **Safety:** each deletion is checked. If one can't be done safely, the run **stops** and asks for a short recording of deleting that kind of item.

**Visual check**
- **First run:** saves the known-good pictures in `visual-baselines/`.
- **Later runs:** show the % changed, plus a picture with the changes in red.
- **Accepting a change:** use the dashboard's Mode "Save the current look as known-good", or `VISUAL_UPDATE=1`.
- **Ignoring changing parts:** `VISUAL_MASK=".countdown,#timer"`. Problems are flagged above `VISUAL_THRESHOLD` (default 0.5%).

---

## 0i. Layout, team bug report, and fixes in this build

- **Layout:** the pages (Dashboard, Run Tests, Test Cases, Scripts, Schedules, Results, Reports, Bug Sheet, Shift, Team, Settings) are in the **top bar**. The **left panel lists the test categories** with their counts; click one to see its flows.
- **🐞 Report a bug** (top bar, any time) opens a bug in the team format: **Bug Summary, Issue, Observation, Project Link, Sales link, Checkout link, Product name, Video URL**. From a run, the links and the product are filled in from its log. **📋 Copy bug report** copies it in exactly that format (Bug Sheet: 📋 on each bug).
- **Products wired to the right project:** the product wizard now picks the project **by its name**. Before, it took "the newest project", which broke whenever another project was created during a run.
- **Stripe only:** on the product's payment step, other gateways (e.g. SB Cashfree) are switched off and the Stripe account (e.g. Mukesh Test Account) on. At checkout, **Stripe is selected first**, then the details, the card fields and the card.
- **Split test:** each visitor's page gets time (network quiet + up to 15 s, then one refresh) for the split to switch to the Variant.
- **Apps (FlexiProof / FlexiViral):** the test waits for the sign-in handoff (`…/login?code=…`) to finish, and asks you to sign in if it stays stuck.
- **Schedules:** each one shows its **next run**. Changing a schedule's time or days lets it run again the same day.
- **Explain this failure:** for a run that was stopped or got stuck, it now says which step was still running.
- **qa-checkout-payment (custom script):** the Thank You page is recognised by its address (`ff_order_id`), and the saved product is reused only if it was built today.

---

## 0j. Coupons, AI prompts, writing scripts, appearance

- **Coupons** (new category, `npm run coupon:all`; or `coupon:percent`, `coupon:fixed`, `coupon:disabled`): Products → Coupons → Create Coupon → name, code, status, discount → Save & Next → settings → Save, then the coupon must be in the list.
  - **Both screen layouts:** it handles "Percentage / Enter %" and "Fixed Price / Discount Value". "Apply coupon to" is only used when it is on the screen.
  - **Amount too high:** if the amount is higher than a product's price, it retries with 1.
  - **Your custom "Coupoun Creation" script** now uses the same `pages/CouponsPage.ts`.
- **AI prompts:** AI Builder and Flexi Genie type a **fresh prompt each run**. It comes from **Ollama** when it is running on this PC, otherwise a **random realistic prompt** (niche × audience × offer × style).
  - **In your own scripts:** `const prompt = await aiPrompt('sales-page')`. The kinds are `website`, `sales-page`, `webinar-page`, `landing-page`, `optin-page`, `genie`, `marketing-profile`, `ad-copy`.
  - **No AI:** `AI_PROMPTS=random`.
- **Custom scripts fixed:**
  - **Real waits:** every `isVisible({ timeout })` (which does not wait) is now a real wait.
  - **Deploy Agent:** it finds the button properly (or opens View Campaigns first), and waits for the generation before leaving.
- **Writing your own scripts** (Custom Scripts page):
  - **✨ Generate a script:** paste selectors or codegen lines, optionally say what it should test. **Generate (Ollama)** writes a complete script in the project's style; **Use the built-in converter** works without AI. The result is checked automatically. Then **Save**.
  - **＋ Insert snippet:** ready blocks (step, click, fill, dropdown, wait, optional step, open an app, new tab, AI prompt, buy with Stripe, test email, manual step, URL check, screenshot, checklist line). A snippet goes where you last clicked in the editor, or before `flow.completed(...)`.
  - **Start from template:** a fuller starter with login, steps, checks and the useful imports.
- **Appearance** (Settings): accent colour (8 presets or any colour), glass (clear / normal / frosted / solid), text size, corners, density, motion (still / slow / normal / fast).
  - **New live wallpapers:** Aurora, Code rain, Bubbles, Retro grid.
- **Icons:** every test category, the top-bar buttons and the summary cards have line icons.

---

## 0k. Complete product setup, AI prompt choice, fixes

- **Complete product setup** (Settings → **Product setup**, saved in `product-setup.json` on this computer): every product the tests create also goes through the rest of the product wizard after its Thank You page.
  - **Bumps:** two bumps, **Digital Asset** (with an asset) and **No Delivery**, at the bump price you set.
  - **Rules:** one rule per event you tick (**product purchase**, **cart abandonment**, **opt-ins**), each sending to **your webhook URL** (Google Sheets / Pabbly / Zapier).
  - **Cart abandonment:** switched **on**.
  - **Then:** Back to My Products, as before.
  - **Order:** the sections are opened **in order from the product's left menu**: **Bump → Set Rules → Email** (tick **Enable Cart Abandonment**). Each step works only inside that section's panel and saves with its own **Next**.
  - **Safety:** a section that isn't on a screen is skipped with a log line, and it never stops a run. Each section's screenshot is saved with the run.
  - **Turning it off:** use the switch, or `PRODUCT_FULL_SETUP=0` for one run.
- **AI prompts** (Settings → **AI prompts**): **Fixed** (default, the prompts written in AI Builder / Flexi Genie), **Random** (a new realistic prompt each run) or **Ollama** (written by your local AI).
- **Fixes:**
  - **Blank dashboard ("Connecting…"):** a saved live wallpaper crashed the start. Wallpapers can no longer stop the dashboard.
  - **Custom scripts:** the scripts that worked are restored exactly (AI Builder, Flexi Genie, AI Marketing Engine, Create Campaign, Website Cloner, Product Validation). Only Coupon and Deploy Agent keep their fixes.
  - **Coupons** are found in the list by their **name** (then their code).
  - **Membership:** the payment gateway is chosen with 3 tries. "Already selected" counts, and the Stripe account is recognised even when it is listed by its own name (e.g. "Mukesh Test Account").
  - **Product wizard:** the project is chosen by its name without typing into any search box.
  - **Explain this failure** also understands custom scripts' own `[3/4] Step` progress lines.

---

## 0l. New in this build

**Resume where a run stopped:** flows save their progress after every finished step. If one fails or gets stuck, fix the script, then open that run on the dashboard and press **↻ Resume from "<step>"**.
- **What happens:** finished steps are skipped (logging in always runs again), and the run continues with the **same project / product names**.
- **Start over** discards the saved progress.
- **Terminal:** `$env:RESUME="1"; npm run single:product`.
- **Which flows:** the single product and split-test single product flows are set up for it. Any flow using `FlowReporter` can be resumed; random names stay the same when they are made with `FlowReporter.keep('name', () => ...)`.

| What | Command |
|---|---|
| **Single product in INR (₹1) with Cashfree:** only Cashfree is turned on for the product; you pay in its window, and the run carries on at the Thank You page | `npm run single:inr-cashfree` |
| **The same with Razorpay** | `npm run single:inr-razorpay` |
| **Inspect a product** (read-only): active gateways, sales / checkout pages, bumps, rules, cart abandonment | `$env:INSPECT_PRODUCT="QA Ib6o8e FE"; npm run inspect:product` |
| **Inspect a project** (read-only): every page it has | `$env:QA_PROJECT_NAME="My Project"; npm run inspect:project` |
| **Coupon on a checkout page + purchase:** coupon created → FE Checkout order form → Components → Others → Coupon code → publish → apply on the live checkout → Stripe purchase | `$env:QA_PROJECT_NAME="My Project"; npm run coupon:checkout` |
| **AI Builder / Flexi Genie as project flows** (your imported scripts are unchanged) | `npm run app:ai-builder`, `npm run app:flexi-genie` |

- **Product setup:** the **Add Bump pop-up's two Next steps** are handled. **Separate webhook URLs** for purchase, cart abandonment and opt-in are set in Settings → Product setup (empty = the default URL).
- **Dashboard:**
  - **Files:** it is now three files, `dashboard/index.html`, `styles.css` and `app.js`.
  - **First-time tour:** new users get a short tour (Settings → Guided tour to see it again).
  - **"Now running" bar:** shown on every page while a test runs, with a Watch button.
- **Video wallpapers:** every `.mp4` / `.webm` in `dashboard/wallpapers/` appears in the wallpaper list. **Add a video** in Settings uploads a new one.

---

## 0q. Dashboard layout (this build)

- **Menu:** Run (Run a flow · Overview · Custom scripts · Schedules), Results (Runs · Reports), Bugs, Team (My shift · Team dashboard), Settings. Each section reopens on its last page.
- **Category board:** clicking a category (or Choose tests…) shows its flows as tiles grouped in sections (e.g. Membership: Create · Create and buy · Your existing project · One course per price), with short titles, coloured badges (creates a project / buys / uses your project / work in progress) and the last result. The dashboard opens on the board of the last category used. Sections and short titles come from `section` / `short` in `dashboard/flows.json`.
- **Run a flow:** the sidebar picks the category; the search covers every flow. Each card shows its last result. Tick several and press **Queue N ticked**, or open a flow, type its fields and press **Add to queue** (the typed values go with it). The run bar on every page shows the queue: ↑ ↓ reorder, ✕ remove, Clear.
- **Run options** live in ONE place: the chip in the top bar (browser · mode · tests at the same time · User / Test account). A run panel shows the same line with "Change for this run".
- **A failed run** opens with **Why it failed**: the step, the reason, the screenshot, the video, Explain / Copy prompt for Claude / Report as bug, Resume, and **Open trace** (Playwright's trace viewer). Screenshots and videos of failed runs are kept in `dashboard/runs/<run>-media`; traces stay in `test-results/` until the next run.
- **QA views:** each flow tile shows its **health** (last 10 runs as dots, pass rate, a **Flaky** tag when it keeps flipping). Results opens with **Failure triage**: the failures of the last 7 / 14 / 30 days grouped by cause (same error, different names = one row), the flows it hit, last seen, Open latest - and **Re-run failed** queues every flow whose last run failed. Progress chips show each step's time.
- **Flow cards** (title, description, steps, fields) and the list of script prefixes the dashboard shows are in `dashboard/flows.json` - edit there and reload the page.
- **Security:** the dashboard only answers pages on this computer (localhost / Live Server), and never serves saved logins (`dashboard/.auth`) or the personal JSON files.

## 0p. Fixing failures with Claude Code (VS Code)
1. Run a script from the dashboard.
2. If it fails, open the run and press **🤖 Copy prompt for Claude** (next to 💡 Explain this failure).
3. Paste it into the Claude panel in VS Code. Claude reads `CLAUDE.md`, the run's log and screenshots, fixes the code and re-runs from the failed step.

After every failed run, the same prompt is also saved as **`dashboard/runs/LATEST-FAILURE.md`**, so you can simply tell Claude: *"Fix the latest failure"*.

---

## 0o. Checkout types, multi-currency, new coupon and new bump

| Script | What it does |
|---|---|
| `npm run single:two-step` | Single product flow; FE Checkout is a Blank Template with a **Double Order Form**. The buyer fills step 1 → **Next** → pays on step 2. |
| `npm run single:coupon` | Single product flow; FE Checkout is built from blank with an **Order Form + Coupon code**. A coupon is created (new flow); the buyer **applies it** at checkout and pays. |
> **Rule:** automatic currency conversion is only used when the product's **main price is in USD**, which keeps every gateway above its minimum amount. If an automatic option is asked for on a non-USD product (e.g. INR), the test uses **Manual** prices instead, and its bumps do the same.

| `npm run single:multicurrency-auto-choose` | Single product flow; product **USD 1** with **Automatic: choose currencies → EUR + INR** (converted at market rate). Bumps use the same option. The buyer pays in **EUR** (dashboard: **Pay in**). |
| `npm run single:multicurrency-auto-visitor` | Single product flow; product **USD 1** with **Automatic: visitor's currency**. Bumps use the same option. The checkout opens in the buyer's own currency. |
| `npm run single:multicurrency` | Single product flow; the product is **INR 1** with **Sell in other currencies → Manual → USD 1, EUR 1**, and Stripe ticked for each currency. On the checkout the buyer picks **Pay in USD** (default; change with `$env:CHECKOUT_CURRENCY="EUR"` or the dashboard's **Pay in** field) and pays with Stripe. |

- **New coupon flow** (all accounts): name → **Generate** → amount → Percentage → Main product and bump → Save & Next ×2 → Save ×2. The generated code is used by the purchase tests.
- **New bump system** (all accounts):
  - Bumps are made under **Products → Bumps → Add Bump** (name, ticked, Digital asset / No delivery, price, other currencies for multi-currency products), then **Create bump** right away (no design / content), once per run, in a separate tab. If a bump can't be created, the run asks you instead of waiting.
  - Each product then attaches them in its **Bump** section (Enable bump offers → Search your bumps → select → Save → Next).
  - Multi-currency products use **Automatic: visitor's currency** for their bumps.
- **Any checkout with "Pay in INR | USD | EUR":** set `CHECKOUT_CURRENCY` to pay in that currency; the test checks that the prices switch to it. Without it, checkouts are untouched.
- **Gateways:** on the **Test account**, providers are found with **Search providers** (account name, then gateway name). If none is found, the run waits for you to switch one on. The **User account** keeps the original toggles.
- **Minimised windows:** test browsers keep running at full speed when minimised or covered.
- **Sell in other currencies (product and bump):** currency rows are found by their dropdown + price box (whatever the dropdown says), every step has a time limit, and a currency that can't be set asks you instead of hanging. Bumps use the same option as their product (Manual / Automatic). The first currency row FlexiFunnels adds by itself (e.g. "UAE Dirham (AED)") is changed to your first currency (USD), then "+ Add currency" adds the rest. Each currency gets its price and a Stripe gateway ("Accept USD with"). Bumps used on such products get a Manual price in the same currencies.
- **Paddle** (account name in Settings → Product setup → Gateway accounts → **Paddle**; default **testing by atul**):
  - **Multi-currency products:** Paddle is switched on with the other three, and ticked under USD / EUR next to Stripe when it is offered for that currency.
  - **Gateway: Paddle** (run panel, or `$env:PRODUCT_GATEWAY="paddle"`): the product uses only Paddle, and you pay in the Paddle window.
- **Product setup, updated for the new screens:**
  - **Digital-asset bumps:** the asset dropdown is opened and an asset is picked, and its selection is confirmed.
  - **Set Rules:** uses the new **"Create automation rule"** pop-up (WHEN event → **Send a webhook** → name + URL → **Save rule**).
  - **Email:** **Enable Cart Abandonment** is ticked and checked.
- **Pricing step:** it now really waits for **Add Pricing / Add Price**, chooses **One-Time** (new pricing screen), and asks you if the price field doesn't appear, instead of failing.
- **Which gateways to use:** Settings → Product setup → **Gateway accounts**: type the account name of each gateway the tests should use. **An empty box = that gateway is not used** (never searched for or switched on). If you've never saved this section, Stripe "Atul_testing" + Cashfree "SB Cashfree" are used. Per currency: INR gets the named Cashfree / Razorpay, USD / EUR the named Stripe / Paddle. Chips like "Stripe atul_testing" are recognised, and the run only asks you if a currency would have no gateway.
- **Automatic: choose currencies (product and bump):** the pre-added row (e.g. "AUD ($)") is changed to the first currency, then **+ Add currency** adds the next one.
- **Multi-currency gateways (fixed accounts):** the product gets exactly **Atul_testing** (Stripe), **SB Cashfree** and **SB Razorpay** switched on, and every other provider off. Under each currency, **USD / EUR → Stripe (Atul_testing)** and **INR → Cashfree (SB Cashfree) + Razorpay (SB Razorpay)**, never another account of the same gateway. A missing account → the run waits for you. The names come from Settings → Product setup → Gateway accounts. Paying in **INR** at checkout uses Cashfree / Razorpay, which you pay in its window.
- **Gateways (both accounts):** a provider is chosen only by its **exact account name** (any letter case, on any page of "Available providers"), or by its **gateway logo**. Then every other active provider is switched off. It never picks "the first one"; if nothing matches it waits for you (Test account) or uses the original toggles (User account).

---

## 0n. Account profiles: User account / Test account

The dashboard's run bar has a **Profile** selector, which is used by every script (and by schedules and queued runs).

| | **User account** | **Test account** |
|---|---|---|
| What it is | your own account (`my-details.json`): live features, **old UI** | **Test.flexifunnels**: new features (gateway search, new bumps, multi-currency, new coupon steps, affiliates) |
| Login | `my-details.json` | Settings → **Test account + affiliate testing** |
| Saved session | `dashboard/.auth/state.json` | `dashboard/.auth/state-test.json`, so the two never mix |
| Payment gateways | the **original** toggles (unchanged) | **Search providers → account name → its switch**, and every other active provider off. Stripe = **Atul_testing**, Razorpay = **SB Razorpay**, Cashfree = **SB Cashfree** (change these in Settings → Product setup → Gateway accounts) |
| Membership gateways | as before | the course pricing picks the **account name**, and **Payment & Pricing → Search gateways** turns that account on |
| Bumps / rules / cart abandonment | off (old bump system); can be turned on in Settings | on |
| Affiliate tests | n/a | always the Test account, production |

Terminal: `$env:FF_ACCOUNT="test"; npm run single:product`.

### White label (third profile, separate module)

The client's white-label app (a client-branded FlexiFunnels on its own domain). Address and login: Settings → **White label** (saved in `whitelabel-account.json`, git-ignored; the password is never sent back to the page). Every app address follows the chosen profile, so the same scripts run there unchanged.

The sidebar has two parts: **Main suite** (every flow, by category) and **White label** (only the essential flows listed in `dashboard/flows.json` → `whitelabel.flows`):

| Area | Flow |
|---|---|
| Login & access | `wl:access` — real login in a fresh browser, Dashboard / Projects / Products / Funnel / Apps open, every page stays on the client domain, no page title says FlexiFunnels (read-only) |
| Regular funnel | `funnel:regular` |
| One-Click funnel | `funnel:oneclick` |
| Split funnel | `split:funnel-fe` |
| Split testing | `split:single` |
| FlexiMembership | `membership:quick` — one course (module + lessons, one-time price) + a course-linked community + a free standalone community, buy the course, member-area login |
| FlexiProof | `app:flexiproof` |
| FlexiViral | `app:flexiviral` (not on every white-label account's Apps page) |

Runs started from the White label module always use the white-label app. Every run records its environment (`profile`), so the White label module only shows white-label results and the main suite never counts them; Results has an environment filter.

Terminal: `$env:FF_ACCOUNT="whitelabel"; npm run wl:access`.

---

## 0m. Affiliate testing (production) and multiple purchases

**Payment gateways (accounts with several providers):** each product the tests create gets **exactly one** gateway turned on, and every other provider (Paddle, Instamojo, Paystack...) turned off. The gateway is recognised by its **logo**, because account names like "Atul_testing" don't say which it is.
- **Stripe:** the default.
- **Razorpay:** `$env:PRODUCT_GATEWAY="razorpay"`.
- **Cashfree:** `$env:PRODUCT_GATEWAY="cashfree"`; it prefers **SB Cashfree**.
- **A specific account:** `$env:PRODUCT_GATEWAY_ACCOUNT="Atul_testing"`.
- **Affiliate complete flow:** choose it in the run panel's **Payment gateway** field.
- **Accounts by name** (Settings → Product setup → **Gateway accounts**): Razorpay uses **SB Razorpay**, Cashfree uses **SB Cashfree**, and Stripe uses the account you name there (empty = the first Stripe account). Paddle and all other providers are always turned off. If a named account isn't found, the first account of that gateway is used and the log says so.

**Start here, the complete flow:** `npm run affiliate:full` (Affiliate category → "COMPLETE flow"). In the vendor account it creates the project, pages and product (wired and published, like the single product flow), enables affiliate on that product, has both affiliates sign up with its signup URL (separate browsers), approves them, and copies their links. Then, for **Absolute, Regular and Last Cookie**, a **new customer browser** opens A1's link, then A2's, and buys. The commission must be with **A1 (Absolute)** / **A2 (Regular)** / **A2 (Last Cookie)** and nobody else. Test only some types with `$env:AFF_TYPES="last"`. Only the vendor and affiliate logins are needed in Settings; the product is created by the test.

**Setup:** in Settings → **Affiliate testing**, enter the vendor login (the account with affiliates enabled), 2–3 affiliate logins, the test product (ID, name, price) and the commission. These are saved in `affiliate-accounts.json` on this computer only.

**Every buyer is a brand-new browser with no cookies,** so each purchase is attributed correctly. After each purchase, the test logs into **every** affiliate's dashboard (My Affiliate Sales). It passes only if the expected affiliate has that buyer's sale with the **correct commission** and no other affiliate has it.

| Order | What | Command |
|---|---|---|
| 1 | Enable affiliate on the product (commission, options, cookie type, Buyers Can Promote) | `npm run affiliate:enable` (cookie: `$env:AFF_COOKIE="absolute"`) |
| 2 | Affiliates join (signup URL → request → vendor approves → links collected) | `npm run affiliate:join` |
| 3 | **Absolute:** A1 → A2 = A1; A1 → A2 → A3 = A1 | `npm run affiliate:absolute` |
| 3 | **Regular:** A1 → A2 = A2; A1 → A2 → A3 = A3 | `npm run affiliate:regular` |
| 3 | **Last Cookie:** A1 → A2 = A2; A1 → A2 → A1 = A1; A1 → A2 → A3 = A3 | `npm run affiliate:last-cookie` |
| – | Invalid / missing affiliate id → nobody credited | `npm run affiliate:invalid-link` |
| – | Affiliate dashboard: login, Overview, Your Transaction, My Affiliate Sales (columns, currency, timing) | `npm run affiliate:dashboard` |

**Several purchases on one checkout page:** `$env:PURCHASE_URL="https://..."; $env:PURCHASE_COUNT="3"; npm run purchase:multi`. Each purchase is a fresh browser with a new buyer. Stripe is paid with the test card; Cashfree / Razorpay are paid by you.

---

## 1. Free Trial — Monthly plans

File: `tests/freeTrialMultiPlan.spec.ts`

| What it runs | Full command | Shortcut |
|---|---|---|
| **Pro** – monthly, with card | `npx playwright test tests/freeTrialMultiPlan.spec.ts -g "Pro" --headed` | `npm run trial:pro` |
| **LaunchPad** – monthly, with card | `npx playwright test tests/freeTrialMultiPlan.spec.ts -g "LaunchPad - Monthly" --headed` | `npm run trial:launchpad` |
| **FlexiFunnels (Premium)** – monthly, with card | `npx playwright test tests/freeTrialMultiPlan.spec.ts -g "FlexiFunnels - Monthly" --headed` | `npm run trial:flexifunnels` |
| **No card** trial (no plan is selected) | `npx playwright test tests/freeTrialMultiPlan.spec.ts -g "No Card" --headed` | `npm run trial:nocard` |
| All 3 **with-card** monthly plans | `npx playwright test tests/freeTrialMultiPlan.spec.ts -g "WITH Card" --headed` | `npm run trial:all-card` |
| **All monthly** (no card + 3 with card) | `npx playwright test tests/freeTrialMultiPlan.spec.ts --headed` | `npm run trial:monthly` |

## 2. Free Trial — Yearly plans

File: `tests/freeTrialYearly.spec.ts`

| What it runs | Full command | Shortcut |
|---|---|---|
| **Pro** – yearly, with card | `npx playwright test tests/freeTrialYearly.spec.ts -g "Pro" --headed` | `npm run trial:pro-yearly` |
| **LaunchPad** – yearly, with card | `npx playwright test tests/freeTrialYearly.spec.ts -g "LaunchPad - Yearly" --headed` | `npm run trial:launchpad-yearly` |
| **FlexiFunnels (Premium)** – yearly, with card | `npx playwright test tests/freeTrialYearly.spec.ts -g "FlexiFunnels - Yearly" --headed` | `npm run trial:flexifunnels-yearly` |
| **All yearly** (3 plans) | `npx playwright test tests/freeTrialYearly.spec.ts --headed` | `npm run trial:yearly` |

## 3. Free Trial — Everything

| What it runs | Full command | Shortcut |
|---|---|---|
| All monthly + all yearly (7 accounts) | `npx playwright test tests/freeTrialMultiPlan.spec.ts tests/freeTrialYearly.spec.ts --headed` | `npm run trial:everything` |
| Pro monthly + Pro yearly | `npx playwright test tests/freeTrialMultiPlan.spec.ts tests/freeTrialYearly.spec.ts -g "Pro" --headed` | — |

**How free trial runs behave**

- **Single test:** stops at the dashboard and the browser **stays open** until you close it.
- **Several tests:** each account runs in a fresh browser. After the dashboard it closes, and the next plan starts automatically.
- **OTP:** enter the 6-digit OTP manually in the browser when the terminal says **PAUSED**. You have 90 seconds.
- **Accounts log:** every created account is saved to `created_accounts.csv`.

---

## 4. Membership — USD pricing

File: `tests/membership-billing-frequencies.spec.ts`

Each test creates a random project and course, then runs these steps:

1. Instructor (Dehradun)
2. Pricing
3. Module with 1 lesson and its YouTube video
4. Group
5. Landing pages (sales, checkout, thank-you: Edit + Publish each)
6. Sales & Checkout, then Save changes
7. Visit, then the Stripe test purchase, ending on the thank-you page

| What it runs | Price | Full command | Shortcut |
|---|---|---|---|
| **Weekly** subscription | $9 | `npx playwright test tests/membership-billing-frequencies.spec.ts -g "Weekly" --headed` | `npm run membership:weekly` |
| **Monthly** subscription | $29 | `npx playwright test tests/membership-billing-frequencies.spec.ts -g "Monthly" --headed` | `npm run membership:monthly` |
| **Quarterly** subscription | $79 | `npx playwright test tests/membership-billing-frequencies.spec.ts -g "Quarterly" --headed` | `npm run membership:quarterly` |
| **6 Months** subscription | $149 | `npx playwright test tests/membership-billing-frequencies.spec.ts -g "6 Months" --headed` | `npm run membership:6months` |
| **Yearly** subscription | $279 | `npx playwright test tests/membership-billing-frequencies.spec.ts -g "Yearly" --headed` | `npm run membership:yearly` |
| **One-Time** payment | $97 | `npx playwright test tests/membership-billing-frequencies.spec.ts -g "One-Time" --headed` | `npm run membership:onetime` |
| **All 6 USD** courses | — | `npx playwright test tests/membership-billing-frequencies.spec.ts --headed` | `npm run membership:all` |

## 5. Membership — INR pricing


**Payment:** INR courses are sold through **Razorpay** (default) or **Cashfree**, not Stripe. After **Complete Order** the gateway window opens: **pay by hand**, and the test carries on by itself at the Thank You page (it waits up to 15 minutes). Choose the gateway in the run panel (**Payment gateway**), or from the terminal: PowerShell `$env:INR_GATEWAY="cashfree"; npm run membership-inr:yearly`.

File: `tests/membership-billing-frequencies.spec.ts` with `MEMBERSHIP_CURRENCY=INR` (the npm scripts set it) — the same test as USD, only the currency, ₹1 prices and the Razorpay / Cashfree gateway change.

| What it runs | Price | Full command | Shortcut |
|---|---|---|---|
| **Weekly** subscription | ₹1 | `npx cross-env MEMBERSHIP_CURRENCY=INR playwright test tests/membership-billing-frequencies.spec.ts -g "Weekly" --headed` | `npm run membership-inr:weekly` |
| **Monthly** subscription | ₹1 | `npx cross-env MEMBERSHIP_CURRENCY=INR playwright test tests/membership-billing-frequencies.spec.ts -g "Monthly" --headed` | `npm run membership-inr:monthly` |
| **Quarterly** subscription | ₹1 | `npx cross-env MEMBERSHIP_CURRENCY=INR playwright test tests/membership-billing-frequencies.spec.ts -g "Quarterly" --headed` | `npm run membership-inr:quarterly` |
| **6 Months** subscription | ₹1 | `npx cross-env MEMBERSHIP_CURRENCY=INR playwright test tests/membership-billing-frequencies.spec.ts -g "6 Months" --headed` | `npm run membership-inr:6months` |
| **Yearly** subscription | ₹1 | `npx cross-env MEMBERSHIP_CURRENCY=INR playwright test tests/membership-billing-frequencies.spec.ts -g "Yearly" --headed` | `npm run membership-inr:yearly` |
| **One-Time** payment | ₹1 | `npx cross-env MEMBERSHIP_CURRENCY=INR playwright test tests/membership-billing-frequencies.spec.ts -g "One-Time" --headed` | `npm run membership-inr:onetime` |
| **All 6 INR** courses | — | `npx cross-env MEMBERSHIP_CURRENCY=INR playwright test tests/membership-billing-frequencies.spec.ts --headed` | `npm run membership-inr:all` |

## 6. Membership — Everything

| What it runs | Full command |
|---|---|
| All 12 courses (6 USD + 6 INR) | `npm run membership:all` then `npm run membership-inr:all` |
| Yearly in USD **and** INR | `npm run membership:yearly` then `npm run membership-inr:yearly` |

**How membership runs behave**

- **Single test:** the flow stops after **Complete Order**. The **thank-you page stays open**, and the window stays open until you close it or press Ctrl+C.
- **Several tests:** everything runs in **one window**, with each pricing in a **new tab**. Every thank-you tab stays open. After the last one, the window stays open until you close it.
- **Terminal output:** shows `[STEP x/7]` progress, then `✅ FLOW COMPLETED SUCCESSFULLY` with the project, course, price, buyer email and thank-you URL. If something breaks you get `❌ FLOW FAILED` with the step and the reason.
- **Prices:** to change them, edit the `COURSES` list at the top of the spec file.
- **Lesson count:** to change it, edit `LESSONS_PER_MODULE` at the top of the spec file.

## 7. Membership — Original combined flow

File: `tests/membership-course-flow.spec.ts` — one project with 2 courses (subscription + one-time).

| Full command | Shortcut |
|---|---|
| `npx playwright test tests/membership-course-flow.spec.ts --headed` | `npm run test:membership` |

Also on the dashboard as **Membership: two courses + community** (`npm run membership:two-courses`). Ends with the buyer logging in to the member area.

## 7m. Membership — recipes: communities, courses, settings, members, existing projects

Every membership flow below is a **recipe** in `tests/membership-recipes.spec.ts` (what to build), run by
`utils/membership-recipe.ts` (how to build it). Every purchase ends with the **buyer logging in to the member area**
with the login link / email / password shown on the thank-you page.

| Shortcut | What it builds | Buys |
|---|---|---|
| `npm run membership:community-create` | New project, settings, 6 standalone communities (Public / Private × Free, paid one-time, paid subscription) | — |
| `npm run membership:community-create-buy` | Same, then publishes + buys the 4 paid communities | 4 |
| `npm run membership:community-course-linked` | Subscription + free course, settings, public + private course-linked communities | — |
| `npm run membership:course-create` | Free, one-time and subscription courses (2 lessons each), settings | — |
| `npm run membership:member-invite` | Course + private paid community, member added by hand (Select all products) | — |
| `npm run membership:full-build` | 3 courses, all 8 community types, settings, member — fastest full creation check | — |
| `npm run membership:communities` | 2 courses, settings, 8 communities, member, then every paid product | 6 |
| `npm run membership:communities-quick` | 1 course, settings, 2 communities, member | 2 |
| `npm run membership:quick` | 1 course (module + lessons, one-time), a course-linked + a free standalone community, buy the course (also the White label membership test) | 1 |
| `npm run membership:ai-course` | New Course -> Create Using AI (topic + notes from Ollama or a ready-made outline), paid one-time $97, Generate Course (the AI writes modules + lessons), publish + buy it, member login - **Test account only** (the dashboard card always uses it; terminal: `$env:FF_ACCOUNT="test"`) | 1 |
| `npm run membership-inr:communities-quick` | INR: ₹1 course, settings, 2 communities, member — **you pay** each in Razorpay / Cashfree (dashboard field) | 2 |
| `npm run membership-inr:community-create-buy` | INR: 6 communities (paid ones ₹1) + settings — **you pay** the 4 paid ones | 4 |
| `npm run membership:existing` | **Your project** (dashboard: project + course): settings, buys the course | 1 |
| `npm run membership:settings` | **Your project**: settings only (course optional, for the quiz) | — |
| `npm run membership:existing-add-community` | **Your project**: private paid + public free community, buys the paid one | 1 |
| `npm run membership:member-area` | Subscription course + course-linked community; buys the course, then in the **member area**: course + video + Mark as Complete, community post / like / comment / reply, **Earn by sharing** link bought in a brand-new browser, sign out | 2 |
| `npm run membership:existing-member-area` | **Your project** (project + course): the same member-area checks after buying the course | 2 |
| `npm run membership:mock-test` | **Your project**: live mock test only (work in progress; a full run skips it) | — |

- **Settings** = template (random, never the previous run's one), certificate, gamification (points, level, badge, reward), quiz on the first course's lesson (Ollama or random questions), all member menus visible. A setting that fails doesn't stop the run; the failures are listed at the end.
- **Courses:** each new course gets a gallery image and a random rating (3.5–5.0). After "Create Course" the run waits on the project page until the course shows - the platform sets up its product + pricing in the background first (reloads every 20 s, up to 6 min; change with `$env:COURSE_READY_MIN="10"`). Not ready in time -> a manual step asks you to check.
- **A new test** = one entry in `RECIPES` (tests/membership-recipes.spec.ts) + an npm script `membership:<id>` running `-g "recipe <id>:"` + a card in `dashboard/flows.json`. Recipe options: `project` (new / existing), `courses`, `communities`, `settings`, `member`, `mockTest`, `buy` (none / paid / existing-course), `currency` (USD / INR: Razorpay or Cashfree from `INR_GATEWAY`, paid by hand), `memberChecks` (member-area checks after the first purchase, `pages/MemberAreaPage.ts`), `onlyWhen`.
- Without the dashboard: `$env:QA_PROJECT_NAME="MembershipQKAQvo"; $env:MEMBERSHIP_COURSE="SubscriptionCRfPX"; npm run membership:existing`
- Page objects: `pages/MembershipPage.ts` (`createCourse`, `createCommunity`, `inviteMember`, `buildLandingPagesAndVisit`, `completeSalesPagePurchase`, `loginToMemberArea`, `openMembershipProject`), `pages/MembershipSettingsPage.ts` (`runCourseSettings`).

---

## 7a. Funnel wiring test cases — One-Click and Regular

File: `tests/funnel-flows.spec.ts` (blank pages).

Each funnel type is **built once** (project, pages, 5 products, funnel tree, wiring and publish). Then 3 buyer paths run against it, each in a **new tab**, and every **Thank You tab stays open**. At every step the test checks it landed on the right page ("Sales OTO1", "Sales DS1", …), so a wrong wire fails the test.

| Path | Buyer does |
|---|---|
| **Path 1** | FE buy → OTO1 **no thanks** → DS1 **buy** → OTO2 **buy** → Thank You |
| **Path 2** | FE buy → OTO1 **buy** → OTO2 **no thanks** → DS2 **buy** → Thank You |
| **Path 3** | FE buy → OTO1 **buy** → OTO2 **no thanks** → DS2 **no thanks** → Thank You |

**Checkout rules** (checked by the test):

- **Regular funnel:** every **buy** opens that product's checkout page, where details and card are entered, then Complete Order. **No thanks** goes straight to the next page.
- **One-Click funnel:** details and card are entered **once, on FE**. After that, buy and No thanks go straight to the next page.
- **Failures:** the test fails if a One-Click funnel asks for the card again, or a Regular funnel skips the checkout.

| What it runs | Shortcut | Full command |
|---|---|---|
| One-Click: build + paths 1–3 | `npm run funnel:oneclick` | `npx playwright test tests/funnel-flows.spec.ts -g "One-Click" --headed` |
| Regular: build + paths 1–3 | `npm run funnel:regular` | `npx playwright test tests/funnel-flows.spec.ts -g "Regular" --headed` |
| Both types (8 tests) | `npm run funnel:all-types` | `npx playwright test tests/funnel-flows.spec.ts --headed` |
| One-Click build only | `npm run funnel:oneclick-build` | `... -g "Build \(One-Click\)"` |
| One-Click Path 1 / 2 / 3 only | `npm run funnel:oneclick-path1` (or `-path2`, `-path3`) | `... -g "Path 1.*\(One-Click\)"` |
| Regular build only | `npm run funnel:regular-build` | `... -g "Build \(Regular\)"` |
| Regular Path 1 / 2 / 3 only | `npm run funnel:regular-path1` (or `-path2`, `-path3`) | `... -g "Path 1.*\(Regular\)"` |

- **Re-running a path:** a single path uses the **last funnel built** for that type (saved in `state/funnel-oneclick.json` / `state/funnel-regular.json`), so you can re-run it without rebuilding. Run the build once first.
- **Card and buyer on every checkout:** the same as membership: `4242 4242 4242 4242`, `02 / 36`, `225`, buyer "Atul …" with `atul.b+…@flexifunnels.com`.

## 7b. Products + Funnel

File: `tests/full-funnel-flow.spec.ts`

This runs the whole journey:

1. Project
2. Pages
3. Five products (FE, OTO1, DS1, OTO2, DS2)
4. Funnel tree, ending with **OTO2 → Say no to → DS2**
5. Every sales page: add CTA (+ No thanks on all pages except FE), wire them via **Go To Next Step In Funnel**, then Publish (see the table below)
6. Checkout and Thank You pages published
7. Live purchase through to the **Thank You page**

| What it runs | Full command | Shortcut |
|---|---|---|
| Full journey, **accept** every offer (FE → OTO1 → OTO2 → Thank You) | `npx playwright test tests/full-funnel-flow.spec.ts --headed` | `npm run funnel:full` |
| Full journey, **"No thanks"** on every offer (FE → OTO1 → DS1 → OTO2 → DS2 → Thank You) | PowerShell: `$env:FUNNEL_PATH="decline"; npx playwright test tests/full-funnel-flow.spec.ts --headed` | `npm run funnel:full-decline` |
| Funnel + wiring only, on existing products | `npx playwright test tests/funnel-only.spec.ts --headed` | `npm run funnel:only` |
| Full journey with **template** sales pages instead of blank | PowerShell: `$env:PAGE_MODE="template"; npx playwright test tests/full-funnel-flow.spec.ts --headed` | — |

**Blank sales pages** (the default, for funnel and single product)

- **How each page is built:** each sales page is created from **Blank Template**. The script adds a Section, a 2-column row, a headline (**"Sales FE"**, **"Sales OTO1"**, **"Sales DS1"**, **"Sales OTO2"**, **"Sales DS2"**) and a button.
- **Checkout and Thank You pages** still use templates.
- **Template pages instead:** set `PAGE_MODE=template`. `Remove-Item Env:PAGE_MODE` (or a new terminal) goes back to blank.

**Buttons on each sales page** (both modes)

| Page | CTA button | "No thanks" |
|---|---|---|
| FE Sales | Go To Next Step In **Funnel** → funnel → FE (FE has no Link To) | not added |
| OTO1 / DS1 / OTO2 / DS2 Sales | Go To Next Step In **Funnel** → funnel → its own product → **Upsell / Downsell** | added under the CTA: Go To Next Step In Funnel → funnel → its own product → Upsell / Downsell |

**Go To Next Step In Product** is only used by the **single product** flow (section 7c).

**How funnel runs behave**

- **After the purchase:** the **Thank You page stays open**, and the window stays open until you close it (same as free trial).
- **Terminal output:** ends with `✅ FUNNEL FLOW COMPLETED SUCCESSFULLY` plus the funnel, buyer and Thank You URL. The log also lists every page the buyer passed through.
- **If a CTA can't be added or wired**, or the DS2 step is missing, the run stops with a clear message and a screenshot in `test-results/`.

## 7c. Single Product (no funnel)

File: `tests/single-product-no-funnel.spec.ts`

This runs:

1. Project
2. FE Sales, FE Checkout and Thank You pages
3. One FE product
4. FE Sales CTA → **Go To Next Step In Product → FE** (no "No thanks")
5. Checkout and Thank You pages published
6. Live purchase through to the **Thank You page**, which stays open

| What it runs | Full command | Shortcut |
|---|---|---|
| Single product, **blank** sales page (Section, 2 columns, "Sales FE", button) | `npx playwright test tests/single-product-no-funnel.spec.ts --headed` | `npm run single:product` (or `single:product-blank`) |
| Single product, **template** sales page | PowerShell: `$env:PAGE_MODE="template"; npx playwright test tests/single-product-no-funnel.spec.ts --headed` | — |

**Output:** the terminal ends with `✅ SINGLE PRODUCT FLOW COMPLETED SUCCESSFULLY` plus the product, buyer and Thank You URL.

## 7d. Email opt-in

File: `tests/email-optin.spec.ts`. In the dashboard it is under **Email opt-in**.

1. **Project:** a new project with no project type picked. It comes with **Email Optin Page** and **Thank You Page**.
2. **Templates:** Email Optin Page gets the **Blank Template**; Thank You Page gets a **Thank You** template.
3. **Thank You page:** Edit → Publish → **Publish as Thank You (Opt-in)**, then its **Published URL** is copied.
4. **Opt-in page:** Edit → Section → 2 Columns → Headline **"Email Optin"** → **Forms → Form**.
5. **Form settings:** the form has **Name** and **Email** already; **Phone, Address, City** are added (the dropdown next to **Add**, picked by name). Then **Form Submit Action** → **Submit** → website URL = the Thank You URL → **Add Action** → Publish.
6. **Live opt-in page:** fill in Name, Email (a unique `atul.b+opt…@flexifunnels.com` each run), Phone, Address and City → **SUBMIT** → the **Thank You page** must appear.

| What it runs | Full command | Shortcut |
|---|---|---|
| Email opt-in, end to end | `npx playwright test tests/email-optin.spec.ts --headed` | `npm run optin:email` |
| Email opt-in with captcha (Test account): wrong code blocked, right code -> Thank You | `npx playwright test tests/captcha-email-optin.spec.ts --headed` | `npm run captcha:optin` |
| Single product with checkout captcha (Test account): wrong code blocked, right code + card -> Thank You | `npx playwright test tests/captcha-single-product.spec.ts --headed` | `npm run captcha:single` |

The Thank You page stays open at the end (use **Finish run** on the dashboard). If the form saves the lead but doesn't go to the Thank You page, the test fails with "check the Form Submit Action URL".

## 7e. Split tests

In the dashboard these are under **Split test**. Both use the **split test app** (Apps → Launch): **New Campaign** → name → project → **control page** → Create & continue → **variant** page (notes "V2") → Next → **Equal distribution** → Next → **Manual** winner → Next → **Launch Campaign** → **Visit**.

| What it runs | Full command | Shortcut |
|---|---|---|
| Email opt-in: **Email Optin Page** (Original, headline "Email Optin Original") vs **Email Optin Variant** (Add New Page, headline "Email Optin Variant"). Both forms have Name, Email, Phone, Address and City, and go to the Thank You page. Ends with a sign-up through the split URL. | `npx playwright test tests/split-test-optin.spec.ts --headed` | `npm run split:optin` |
| Single product: **FE Sales** (Original) vs **FE Sales Variant**, both CTAs → Go To Next Step In Product → the same FE product. Ends with a test purchase through the split URL. | `npx playwright test tests/split-test-single-product.spec.ts --headed` | `npm run split:single` |

**Variant row:** after choosing the variant page, the row's **green ✓** (ACTION column) is clicked, and the test waits for **Next** to become usable.

**Visitors look like normal visitors:** the split visits remove Playwright's automation markers (split tools usually keep "bots" out of the split and always show them the Original).

**Fallback:** if the Variant still doesn't come after a few automatic browsers (`SPLIT_AUTO_TRIES`, default 4), the test asks you to **open the split link in your own browser**, complete the purchase there, then press **Continue**, which is exactly what works by hand. Set `SPLIT_MANUAL_VARIANT=1` to skip the automatic tries and go straight to that step.

**Ending:** see *How split tests reach both versions* below: the page Visit opened is bought first, the page is reopened with Visit, then a **different browser** (Edge ↔ Chrome) opens the Visit link, gets the **Variant**, and buys there too.

**Picking from the dropdowns:** the project and pages are picked **by their exact name**, so "FE Sales" never picks "FE Sales Variant". Any step that can't be done automatically asks you to do it by hand, then carries on.

## 7f. FlexiViral, FlexiProof, combined flow, funnel split tests

| What it runs | Shortcut |
|---|---|
| **FlexiViral** (standalone): Create New Contest (name, start today, end next month, Asia/Kolkata), **every entry method** (questions, image, single / multiple choice, Instagram, Facebook, YouTube video / submit / subscribe / page, X tweet / hashtag, viral share, bonus, custom), a **prize**, save, then **Visit** and register with your name and email | `npm run app:flexiviral` |
| **FlexiProof** (standalone, on a project that already exists): campaign → notification types → **Page Settings: the project + all its pages** → Top-right, count 1 → Save → **republish** the pages → visit them and check the **proof widget** is there. Give the project with `QA_PROJECT_NAME`, and the pages to republish with `FP_PAGES` (default FE Sales). | `npm run app:flexiproof` |
| **Single product + split test + FlexiProof:** FE Sales + FE Sales Variant + checkout + Thank You, FE product, split campaign, FlexiProof on the project, republish pages + checkout, widget check, then **buy through both FE versions** | `npm run combo:single-split-proof` |
| **Funnel split, FE variant:** the normal One-Click funnel + **FE Sales Variant** (same funnel), a campaign on FE, then **the whole funnel bought from both FE versions** | `npm run split:funnel-fe` |
| **Funnel split, every page:** a **Variant for FE, OTO1, DS1, OTO2 and DS2**, one campaign each, then buyer journeys (path 1 and path 3 alternately) in new windows until every variant was served. It reports which version each page served. `SPLIT_JOURNEYS` sets the most journeys (default 8). | `npm run split:funnel-all` |

**How split tests reach both versions:** after the campaign is created, the split page is always opened with the campaign's **Visit** button, and the Visit link itself (the split link) is recorded.

1. The purchase (or sign-up) is completed on the page Visit opened.
2. The page is opened again with **Visit**.
3. A **different browser** opens the same Visit link: from **Edge → Google Chrome**, from **Chrome or Chromium → Microsoft Edge**. If one isn't installed, the next is tried (Chrome, Edge, Playwright's Chromium, Firefox). The **Variant** comes there.
4. The purchase is completed there too, and the test passes. If that browser shows the version that is already done, another browser is tried (up to 12 visits).

These are all **new tests**. The existing flows are unchanged.

## 8. Useful options

| Option | What it does |
|---|---|
| `--list` | Shows which tests a command **would** run, without running them. Example: `npx playwright test tests/membership-billing-frequencies.spec.ts -g "Yearly" --list` |
| `npx playwright show-report` / `npm run report` | Opens the HTML report of the last run |
| `npx playwright codegen https://app.flexifunnels.com/new-login` | Records your clicks as code. Use it to capture new selectors. |
| **Keep browser open** (free trial, every run) | PowerShell: `$env:KEEP_OPEN="1"; npx playwright test ...` |
| **Close browser at the end** (no waiting) | PowerShell: `$env:KEEP_OPEN="0"; npx playwright test ...` |
| Clear the `KEEP_OPEN` setting | PowerShell: `Remove-Item Env:KEEP_OPEN` (or open a new terminal) |

> In **cmd** instead of PowerShell, use `set KEEP_OPEN=0 && npx playwright test ...`

## 9. Seeing pass / fail in VS Code

1. Install the **Playwright Test for VS Code** extension.
2. Open the **Testing** panel (the flask icon).
3. Run any test with ▶. A passed test gets a **green tick ✅**, and a failed one a **red ✖** with the failing step. Membership tests also list each step underneath.

## 10. When something fails

- **Diagnostic lines:** the terminal prints `>>> [DIAGNOSTIC]` lines with the page URL and every visible button.
- **Screenshot:** one is saved in `test-results/`.
- **Getting a fix:** copy those lines and send them over, and the exact step can be fixed.

> **Note:** `npm run test:free-trial` (`tests/free-trial-flow.spec.ts`) is an old, broken file. Use the free trial commands in sections 1–3 instead.

---

## QA checklist scripts (Imported group, sheet IDs in every test name)

These are already imported. They show on the dashboard under **Imported** and survive future builds in `tests/imported/`.

| Command | Sheet scenarios |
|---|---|
| `npm run custom:qa-product-validation` | PRD-003, PRD-004, PRD-005, PRD-006 |
| `npm run custom:qa-checkout-payment` | PRD-007, PRD-008, PRD-009, FNL-004, FNL-015 (single product) |
| `npm run custom:qa-funnel-checks` | FNL-004, FNL-006, FNL-007, FNL-012, FNL-013, FNL-015 |
| `npm run custom:qa-membership-checks` | MEM-002, MEM-004, MEM-007 |
| `npm run custom:qa-editor-checks` | EDT-003, EDT-006, EDT-007, EDT-008, EDT-009, EDT-010, EDT-011 |
| `npm run custom:qa-optin-form-checks` | STD-009, STD-011, STD-012, STD-017, STD-018, STD-019, STD-020, STD-021, STD-023 |

- Each file starts with a **Setup** test. The single product (`state/qa-single-product.json`) and opt-in page (`state/qa-optin.json`) are built once and reused. `QA_REBUILD=1` builds new ones.
- The funnel checks reuse the funnel saved by **Funnel flows -> Build**, or `FE_URL=...`. `FUNNEL_TYPE=oneclick` switches type (default regular).
- Decline card `4000 0000 0000 0002`, invalid number `4242 4242 4242 4241`. Good card as always: `4242 4242 4242 4242`, `02 / 36`, `225`.
- Lead/order counts in Reports and autoresponders are not automated. The test adds a "manual check" note with the email to look up.

## Sharing the code (GitHub)
- Admin code: `origin` = https://github.com/atulb-bot/BugHunter (branch `main`). `git push` as the atulb-bot account.
  The older local history (it had logins in it) is the local-only branch `history-private` - never push it.
- Team edition: `npm run build:team` builds `dist/team-edition` (no BugHunter / QA Lab / admin logins; stops if a secret
  is found). `npm run team:publish [-- --report-to http://<your-ip>:4179]` builds it and pushes it to
  https://github.com/atulb-bot/TEST-DASHBOARD (clone kept in `dist/team-repo`; `--repo <url>` for another repo).
