# FlexiFunnels Playwright + TypeScript Automation Framework

A production-grade, dynamic QA automation framework engineered for **[FlexiFunnels](https://app.flexifunnels.com)**.

---

> ⚠️ **PAYMENT SAFETY WARNING**
> 
> The buyer test executes an end-to-end checkout charging **₹100 INR**.
> **USE ONLY STRIPE TEST MODE AND TEST CARDS.** Never configure real credit card or banking information.

---

## 1. Setup Instructions

1. Install project dependencies:
   ```bash
   npm install
   ```

2. Install the Playwright browser binaries (one-time):
   ```bash
   npx playwright install chromium
   ```

3. Configure credentials (optional). The framework falls back to the values
   in `config/test-credentials.ts` if these aren't set, but you can override
   them with environment variables instead of editing that file:
   ```bash
   export FLEXI_EMAIL="your-test-account@example.com"
   export FLEXI_PASSWORD="your-test-password"
   export TEST_CUSTOMER_EMAIL="buyer@example.com"
   export STRIPE_TEST_CARD="4242424242424242"
   export STRIPE_TEST_EXPIRY="12 / 34"
   export STRIPE_TEST_CVC="123"
   ```
   Only ever point `FLEXI_EMAIL`/`FLEXI_PASSWORD` at a disposable QA/test
   FlexiFunnels account — never a production account.

## 2. Running the Tests

All runs default to a visible (non-headless) browser with a small per-action
delay so the run is watchable; use `test:headless` for CI.

```bash
npm test              # run everything
npm run test:headed   # visible browser, single worker
npm run test:regular  # regular (non one-click) funnel variant
npm run test:oneclick # one-click upsell funnel variant
npm run test:debug    # Playwright Inspector step-through
npm run test:headless # headless, for CI
npm run report        # open the last HTML report
```

Individual specs (in `tests/`):

| Spec | What it covers |
|---|---|
| `full-funnel-flow.spec.ts` | Full journey: project → 5 products (FE…DS2) → funnel tree → CTA + "No thanks" wiring → **live Stripe checkout + upsell** (~25 min) |
| `funnel-only.spec.ts` | Funnel tree construction without the live buyer journey |
| `products-only.spec.ts` | Product creation + page wiring only |
| `single-product-no-funnel.spec.ts` | Single FE product, no funnel tree |
| `flexifunnels.spec.ts` | Minimal smoke test |

Diagnostic screenshots on failure are saved to `test-results/`; traces and
videos are retained on failure per `playwright.config.ts`.

## 3. Project Structure

```
config/      Selectors and test credentials
pages/       Page Object Model — one class per FlexiFunnels screen
utils/       Retry/wait helpers, popup handling, logging, test data
tests/       Playwright specs
```

## 4. AI-agent layer (summaries, triage, locator suggestions, test generator, MCP checks)

Optional tools on top of the test suite, in `agent/`. They never change `tests/` or `pages/`: everything they write is
for a person to review first. Playwright drives the UI; the MCP part (`agent/mcp/`) only handles backend data.

### Setup

1. `npm install` (adds `@anthropic-ai/sdk` - the official Claude SDK, the only new dependency; Ollama needs nothing).
2. Copy `.env.example` to `.env` (git-ignored) and choose the model with `AGENT_LLM`:
   - `auto` (default): the first one set up - Claude (`ANTHROPIC_API_KEY` or `ant auth login`, **paid per use**) ->
     Gemini (`GEMINI_API_KEY`, **free key** from https://aistudio.google.com/apikey) -> Ollama (this PC, free)
   - `claude` / `gemini` / `ollama`: only that one · `both`: ask every one set up · `off`: built-in rules only
   - Claude uses `claude-opus-5-5` (`AGENT_CLAUDE_MODEL`); Gemini `gemini-flash-latest` (`GEMINI_MODEL`); Ollama uses
     `OLLAMA_MODEL` or the first model installed. Restart the dashboard after changing `.env`.
3. Node 26 runs the `.mts` files directly - no build step. Type-check them with `npm run agent:check`.

### Commands

| Command | What it does | Writes to |
|---|---|---|
| `npm run agent:summary` | Plain-language run summary: pass/fail per feature and environment, new failures vs each flow's last run, fixed, flaky. `--since 7d`, `--env main\|wl`, `--run <id>`, `--no-ai`. Also written automatically (facts only, free) after every dashboard run. | `agent-reports/summary/` |
| `npm run agent:triage` | Why a run failed: app bug / flaky selector / test data / environment, evidence, suggested fix. Suspected app bugs get a draft bug (title, product, steps, expected vs actual, severity, screenshot). `--run <id>`, `--all --since 24h`. | `agent-reports/triage/`, `agent-reports/bug-drafts/` (`.md` + `bug-drafts.csv`) |
| `npm run agent:heal` | Broken locator -> suggested replacements with reasons, from the page snapshot at the failure. Never applied. `--run <id>` or `--file <error-context.md>`. | `agent-reports/heal/` |
| `npm run agent:explore -- --profile test --path /products --steps "click: Coupons; click: Create Coupon"` | Opens a page of the LIVE app with the profile's saved login and lists its real fields (labels, placeholders, options), buttons, tabs and links, each with a Playwright locator. Read-only: never saves / publishes / deletes / pays; "Create / Add" buttons only on `AGENT_WRITE_PROFILE` (some save an empty draft, e.g. "Unnamed Coupon N"). | `agent-reports/explore/<name>.md` + screenshots |
| `npm run agent:generate -- "scenario"` | One scenario (or `--sheet file.csv --row N`) -> a Playwright spec in the project's style + automatic checks + up to two repair rounds. The model sees the page objects with their exact option types (e.g. `CouponSpec`), the closest existing test, and `--explore <notes>` live page findings. `--check <file>` re-checks a spec after you edit it. | `generated/<name>.spec.ts` + `.review.md` |
| `npm run agent:verify -- --run <id>` | Backend check through MCP after a UI run (order / product / course exist, amount matches). Read-only. | `agent-reports/mcp-state/` |
| `npm run agent:setup -- --plan <id>` | Create test data through MCP before a flow (`--list` for the plans). Test account only. | `agent-reports/mcp-state/` |
| `npm run agent:teardown` | What MCP created and how it is removed. | - |

### Flexi BugHunter (the AI assistant chat in the dashboard)

Dashboard -> **BugHunter** (top menu). Type what you want in plain words; it works through the same server as the
dashboard buttons:

- "Check that the 2-step checkout works on my account" -> finds the flow, says what it creates / buys, shows a **Run** card.
- "Why did the last run fail?" / "What failed in the last 24 hours?" -> reads the run history, runs the triage.
- "Write a test: a buyer applies a 10% coupon and pays" -> explores the screens it needs on the live app (read-only,
  Test account), writes the test to `generated/` from the closest existing test + what it saw, and offers to run it
  only if its checks pass (a test with ❌ problems is not offered for a run). It tells you which values the run needs
  (e.g. an existing project name) and when exploring created an empty draft.
- "Save single product on the Test account as Quick product check" -> a **Save** card; saved tests show under
  **Saved tests** in the sidebar (`tests/saved/` + an npm script `saved:<name>` + a card) and run like any flow.

Anything that runs, saves or deletes is a **card with a button**: nothing happens until you click it. When a run it
proposed finishes, the chat gets a note, so "what happened?" works. Model per chat (Auto / Gemini / Ollama / Claude).
Answers are worked out in the background: you can open **New chat** or another chat while one is answering (it keeps a
spinner in the list), and Ollama's words stream in as they come. Gemini and Claude give much better answers - with the
small local `qwen2.5` it may skip a lookup or explain wrongly (it is pushed back to the tools once, run ids it did not
get from a tool are flagged "Not verified", and failure answers end with a "Facts from the run history" box). Chats are kept in
`agent-reports/chats/` (git-ignored). Code: `agent/chat/` (agent + tools), `dashboard/assistant.js` (page).

### QA Lab: bug sheet -> test cases -> runs -> report

Dashboard -> **QA Lab** (top menu; tabs Bugs / Test cases / Suites / Report & knowledge). Try it with the synthetic
`qa-demo/sample-bug-sheet.xlsx` (`node qa-demo/make-sample.mts` rebuilds it).

1. **Upload** (drag and drop, several files): Excel (every sheet; the header row is found by its words, several tables
   per sheet, merged cells, hidden rows / columns, notes, links, embedded images), CSV / TSV, JSON, Word (.docx tables
   + text), PDF (text, per page), text / logs, screenshots (read by the vision model when `GEMINI_API_KEY` is set).
   15 MB per file, content checked against the extension; old `.xls` must be saved as `.xlsx`. Every bug keeps its
   source (file / sheet / table / row / original cells); rows that are not bugs and sheets without a table are reported.
   Possible duplicates and related bugs are flagged for review (never merged).
2. **AI analysis**: module / feature / journey, risk, root-cause *hypothesis* with a confidence, impact, missing
   information, test strategy, automation feasibility, evidence needed, existing flows that touch it. Uploaded text is
   treated as untrusted data and redacted (emails, phones, passwords, tokens) before a model sees it.
3. **Test cases** (only the types that fit each bug, never padding): preconditions, test data, steps with an expected
   result each, final result, reasoning. A code review notes gaps; each case gets a **readiness** (Ready / Needs Test
   Data / Needs Credentials / Needs Configuration / Needs Selector Discovery / Needs Human Review / Manual Only /
   Blocked) and an automation mapping: an existing flow, or **Automate** = explore + generate a spec in `generated/`.
4. **Review**: edit, approve / reject (one or many), add cases by hand, filter by bug / module / status / readiness.
5. **Run**: only *approved + Ready* cases, through the normal run queue (one at a time, the browser closes by itself);
   the run is recorded on the case. Destructive / real-money cases are "Needs Human Review" and never run from here.
6. **Suites**: smoke / critical / full from the approved cases, "Regression suite" per bug, custom suites; rerun any.
7. **Report**: Excel, CSV, JSON, printable HTML (browser -> Save as PDF) - results only from real runs ("not run" otherwise).
8. **Product knowledge**: "Discover the app" (or `npm run qa:discover -- --profile test`) logs in read-only and maps
   modules, routes and screens, and which existing flows cover them; the analysis and test cases use it.

**Support & MCP** (QA Lab tab):
- *MCP connectors*: "Check connections" signs in to every connector with every account in `mcp-accounts.json`
  (git-ignored; add AppSumo tier accounts in the tab) - OAuth + PKCE, FlexiFunnels single sign-on handled - and reports
  server, tools (read / write), ping and a few read-only calls; tool lists are compared between accounts (tiers).
  CLI: `npm run qa:mcp-check [-- --connector flexiagent --account tier7]`.
- *Customer question -> tests -> reply*: paste a customer's message; BugHunter splits it into questions and plans tests in
  a fixed step language (connector tools, tool calls, fetch the live page, robots / script checks, a browser privacy probe
  that ticks checkboxes and types a marker to see whether it leaves the browser). "Run read-only" never changes anything;
  "Run incl. writes" (after a confirm) may create a test page and always runs its cleanup (unpublish) last. "Generate
  reply" writes the answer in the team format ("Reported by ... / Customer: ... / numbered questions / Pending
  confirmation with dev team") from the run's evidence, the connectors' tool descriptions and your notes (trusted facts).

**Learning from your work** (QA Lab -> Report & knowledge -> "What BugHunter learned from you"): the test cases you
approve / edit / reject, the options you pick in BugHunter, your runs, bug sheets and the product map become a profile
that every AI step follows (your usual types, account, length and style; what you reject; flaky flows; uncovered areas).
It rebuilds by itself after approvals / edits / runs; the product map is re-discovered (read-only) every N days.

### Admin and team editions, team sync

- **Admin edition** = this repository: everything (BugHunter, QA Lab, MCP, custom scripts, white label, schedules).
- **Team edition** = `npm run build:team [-- --report-to <receiver URL or shared folder> --zip]` -> `dist/team-edition`.
  It does not contain the admin features (the code is left out, and its server refuses those routes too), runs
  **Main suite flows only** on the user / test accounts, and contains no admin logins (the build checks and stops).
- **Team sync**: on the admin dashboard, Settings -> Team sync -> "Receive team results" (a separate receiver port, a
  token; the dashboard itself stays private). Team laptops send every finished run (steps, result, failure, log tail with
  passwords removed, failure screenshot) and every bug; offline results wait and are re-sent. Same office network: the
  LAN address shown in Settings; from anywhere: a tunnel to the receiver port, or a shared folder (Google Drive /
  OneDrive) that both sides use. See them under Team -> **Live team**.

BugHunter can answer from this data (tools `qa_overview`, `qa_bug`, `qa_write_cases`). Data: `qa-data/` (git-ignored).
Code: `agent/qa/` (store, ingest, analyze, cases, knowledge, discover, report), `dashboard/qa-server.js` (API),
`dashboard/qa.js` (page). Tests of the QA Lab itself: `npm run qa:test`. CI: `.github/workflows/qa.yml`.


### The human review step

- **Generated specs** stay in `generated/` (the main suite only reads `tests/`). Open the `.review.md`, work through its
  checklist (every `TODO(review)` step, names that must exist on the account, manual steps), run it with
  `npx playwright test -c generated/playwright.config.ts generated/<file>.spec.ts --headed`, then **move it to `tests/`
  yourself** and add an npm script + a card in `dashboard/flows.json`. Nothing is ever merged automatically, and existing
  files are never overwritten.
- **Draft bugs** have status "Needs review". Repeat the steps by hand; only a confirmed bug goes into the bug sheet
  (dashboard -> Report a bug, or the master sheet). The product (MCP Issues / FlexiMembership Issues / other) is set by
  code, not by the model.
- **Locator suggestions** are a report - check them against the page, then edit the page object.
- **Triage and summaries** are AI-assisted: the facts come from the run history, the wording from the model. Verify before acting.

### MCP: agent mode and client mode

The FlexiFunnels / FlexiMembership MCP servers are claude.ai connectors (signed in as you), so plain Node scripts
cannot reach them. Two ways:

- **Agent mode (default):** `agent:verify` / `agent:setup` write a request file; in Claude Code with the connectors
  signed in, type `/mcp-verify <run id>` or `/mcp-setup <plan>`. Claude does the calls and saves the result, which
  `agent:triage` then uses (a backend mismatch makes a draft bug "MCP Issues").
- **Client mode:** if FlexiFunnels gives you an MCP address + access token, put them in `.env` (`FF_MCP_URL`,
  `FF_MCP_TOKEN`, and `FM_...` for FlexiMembership); the same commands then run the calls directly.

Safety: only the `AGENT_WRITE_PROFILE` account (default: the Test account) may be changed, and the connector must be
signed in to that same account. Created items are named `QA MCP ...`.

### Known limitations

- **No teardown through MCP:** the FlexiFunnels MCP has no delete tools. Test data named `QA ...` is removed by
  `npm run maint:cleanup-find` / `maint:cleanup-delete` (UI, after you confirm).
- **Free trial cannot be checked in the backend:** a sign-up creates a new account, and the MCP only sees the account
  it is signed in to. Free-trial runs also need you to type the OTP, so they cannot run unattended.
- **FlexiMembership MCP tools are unknown** until the connector is signed in: community checks are listed as "cannot check".
- **Model quality:** the generator needs a strong coding model - Claude, or a larger local model such as `qwen2.5-coder`;
  the default `qwen2.5` 7B writes specs with mistakes (the checks catch them).
- **Page snapshots for locator suggestions** are kept per failed run from now on (`dashboard/runs/<id>-media/`); older runs
  only have screenshots.
