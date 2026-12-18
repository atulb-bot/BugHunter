# BugHunter — project guide for Claude Code

BugHunter = the test-automation project for the FlexiFunnels app (FlexiFunnels is the app UNDER TEST: keep its name in URLs,
page objects and tests; "BugHunter" is this project and its dashboard).

Playwright + TypeScript tests for the FlexiFunnels app (https://app.flexifunnels.com), plus a local
dashboard (`npm run dashboard` → http://localhost:4178) to run them, watch them live and report bugs.
Read `COMMANDS.md` for every script and what it does.

## Layout
- `pages/` — page objects (ProductsPage, FunnelPage, FunnelBuilderPage, MembershipPage, CouponsPage,
  BumpsPage, AffiliatePage, ...). **Reuse these; don't write new login / product / checkout code in tests.**
- `utils/` — shared helpers: `stripe-checkout.ts` (all purchases), `currency-ui.ts` (multi-currency rows),
  `flow-reporter.ts` (steps + resume), `manual-assist.ts` (waitForManualStep), `account-profile.ts`,
  `product-setup.ts`.
- `tests/` — project flows. `tests/imported/` — the user's own custom scripts: **only**
  qa-checkout-payment, coupoun-creation, website-cloner, flexi-geine, ai-builder-v1. **Never change them**
  unless asked; new scripts go in `tests/`, not `tests/imported/`.
- `dashboard/` — `index.html`, `styles.css`, `app.js` (page) and `server.js` (Node server).
- `agent/` — AI-agent layer (`npm run agent:*`, see readme.md section 4): summaries, triage + bug drafts, locator
  suggestions, scenario -> spec generator, MCP verify/setup. `.mts` files run directly by Node 26 (types stripped only:
  no parameter properties / enums); type-check with `npm run agent:check`. Output goes to `agent-reports/` (git-ignored)
  and generated specs to `generated/` — **never write generated specs into `tests/`**; a person reviews and moves them.
  MCP agent mode: `/mcp-verify <run id>`, `/mcp-setup <plan>` (`.claude/commands/`); writes only on `AGENT_WRITE_PROFILE`.
  The dashboard **Assistant**, named "Flexi BugHunter" in the UI (chat) = `agent/chat/agent.mts` + `tools.mts` (loaded by server.js with import(), the
  server passes a "host") and `dashboard/assistant.js`. Its runs / saves / deletes are cards the person must click.
  Models: Claude (paid) / Gemini (free key, `GEMINI_API_KEY`) / Ollama (local), see `agent/lib/llm.mts`.
  **Attachments** (`agent/chat/files.mts`): screenshots (paste / drop / 📎) go to Gemini + Claude as images, Claude Code opens them with
  Read, Ollama only with a vision model; voice notes (🎙 record or audio file, Hindi / English / Hinglish) are transcribed + translated
  by Gemini before the turn (`transcribe`), then every model works from the text. Upload /api/agent/upload, files in
  agent-reports/chats/files/ (git-ignored); a message keeps file ids in `files`.
  **Claude Code (this PC)** = provider `claudecode` (`agent/chat/claudecode.mts`): the local `claude -p` CLI with the admin's own
  sign-in (`--model opus`, fallback sonnet; `AGENT_CLAUDECODE_MODEL`). It answers READ-ONLY (Read/Grep/Glob, git status/diff,
  tsc, test --list); a change ends with `PROPOSE_CHANGES:` -> card kind `code` "Apply changes" -> `startCodeApply` resumes the
  same session with edit rights in the background - ONLY in tests/saved/ + generated/ (`BH_WRITABLE`, allow-list + dontAsk: BugHunter never
  changes the main suite; a fix / variant of a main test becomes a new tests/saved/ spec, listed under "BugHunter tests"), no commit, no live
  runs - and posts the changed files (files changed elsewhere are flagged);
  `PROPOSE_RUN:` -> a normal Run card. Session id per chat in `chat.cc.session`. A turn runs in
  the background: POST `/api/agent/chat` returns the chat at once, progress / tokens / done arrive as `agent` SSE events.
  `agent/explore.mts` (tool explore_app, `npm run agent:explore`) reads the live app read-only with the profile's saved
  session (logs in by itself and saves that session when there is none); Create/Add clicks only on `AGENT_WRITE_PROFILE`
  (Create Coupon saves an empty "Unnamed Coupon N" draft). BugHunter asks with an options card (tool `ask_choices`, card
  kind `choice`) before a new test, uses an existing flow when one fits, else explores + generates; context is per chat
  (other chats' runs are never added); a finished BugHunter run gets a report card + an automatic check if it failed.
  **QA Lab** (bug sheets -> analysis -> test cases -> approve -> run -> report): `agent/qa/*.mts` + `dashboard/qa-server.js`
  (/api/qa/*) + `dashboard/qa.js`; data in `qa-data/` (git-ignored, never commit); tests `npm run qa:test`. Uploaded
  content is untrusted (redacted + wrapped for models); only approved + Ready cases run, through the normal queue.
  **MCP connectors** (FlexiAgent, FlexiMembership, FlexiViral, FlexiProof): `agent/mcp/oauth.mts` (OAuth + PKCE, automated
  sign-in incl. FlexiFunnels SSO / Apps-list launch), `remote.mts` (client), `check.mts` (`npm run qa:mcp-check`); accounts
  in `mcp-accounts.json` (git-ignored), tokens in `dashboard/.auth/mcp-*.json`. **Customer questions**: `agent/qa/support.mts`
  (question -> plan in a fixed step language -> run; write steps only when approved, cleanup last) + `reply.mts` (reply in
  the team format, on demand, notes = trusted facts); page `dashboard/qa-support.js` (QA Lab -> Support & MCP).
  **Feature guides** (`agent/knowledge/<feature>.md`, loader `agent/lib/guides.mts`): verified rules, screens + locators,
  MCP tools, past bugs and the team's test-case catalogue for one feature (first: `affiliate.md`). Added by keyword to
  chat (the "(short)" sections; full text via tool `feature_guide`), QA Lab analysis + test cases, the spec generator and
  customer questions. Committed, so no personal data in them. Affiliate MCP = connector `affiliate`
  (https://app.flexifunnels.com/mcp/affiliate), used only with account `test`: an mcp-accounts.json account with
  `profile: "test"` takes the Test profile's login at run time (not copied); a connector's `accounts` limits it.
  **MCP tool test suite** (`agent/qa/toolsuite.mts`, QA Lab -> Support & MCP, BugHunter tool `propose_tool_suite` -> card `suite`,
  `npm run qa:toolsuite -- --file features.txt --account tier7`): feature list -> tools -> real calls -> .xlsx in the team format
  (# / Tool name / Area / Read or write / Description / Status / Note / Dev Explanation). Tester = Claude Code (this PC) via the
  ONLY allowed command `agent/qa/toolsuite-call.mts`, else Gemini; guards in code (QA BH names, @example.com, change/delete only
  ids this run created, MCP_WRITE_ACCOUNTS). Data qa-data/toolsuite/.
  **Live page check** (`agent/qa/pagecheck.mts`, BugHunter tool `page_check`, `npm run qa:pagecheck -- --url <u> [--ticket f]`): read-only
  speed / caching / Meta Pixel investigation of published pages (first-visit + 8 ad-style visits with fresh fbclid, headers incl.
  cf-cache-status / cookies / server-timing, <head> size, inline CSS, blocking scripts, pixel position, 3 fresh-browser runs) ->
  report in the team format (Reported by / Issue / Observation / testing side / escalate). Public URLs only; ticket redacted.
  **Crawler / verification check** (`agent/qa/crawlcheck.mts`, `page_check` field `find` / CLI `--find "<text or phone>"`, or phone numbers
  picked from a verification / Google Ads ticket): raw HTML as Chrome / Googlebot / AdsBot-Google, the text without JavaScript, tel: /
  WhatsApp links, visible or hidden on desktop + mobile, robots.txt / X-Robots-Tag / meta robots (noindex), domain root. Phone numbers go
  to the model masked (last 4 digits).
  **Work helpers** (admin only; `dashboard/helpers-server.js` /api/helpers/* + `dashboard/helpers.js`, settings in
  agent-reports/digest/settings.json): morning digest (`agent/digest.mts`, failures grouped by cause + kind from the shared
  rules in `agent/lib/verdict.mts`, auto-triage first; BugHunter tool `failure_digest`), pre-flight (`tests/preflight.spec.ts`,
  `npm run preflight`) before scheduled batches, auto-resume ONCE on timeout/network failures with saved progress, weekly
  cleanup (delete only when switched on), 🛠 Propose fix (Claude Code -> Apply -> Run card with `resume`). triage writes
  agent-reports/triage/<id>.json too (Report as bug uses it). Feature guides now also: subscriptions, payment-gateways,
  funnels, membership. **Ergo** model (coarena.ai, Anthropic-compatible): chat provider `ergo` / `AGENT_LLM=ergo`, env
  ERGO_BASE_URL / ERGO_AUTH_TOKEN / ERGO_MODEL (own names: ANTHROPIC_BASE_URL would reroute the Claude Code CLI).
  **Learning** (`agent/qa/learn.mts`): a profile learned from approved / edited / rejected cases, BugHunter choices, runs,
  bug sheets and product knowledge, added to every AI prompt; rebuilt automatically (server.js `scheduleLearn`), product
  knowledge re-discovered when older than N days (QA Lab -> Report & knowledge). No model is re-trained.
  **Editions** (`dashboard/edition.js`): admin = this repo; team = `npm run build:team` (scripts/build-team.mjs) -> dist/
  without agent/QA Lab/BugHunter/custom/white-label code, Main suite only, personal data + admin fallback logins removed,
  build fails if any admin secret is found; `npm run team:publish` pushes it to the team repo (atulb-bot/TEST-DASHBOARD).
  Admin code repo: origin = atulb-bot/BugHunter; local branch `history-private` holds old history with logins - never push it. **Team sync** (`dashboard/team-sync.js`): team laptops push runs / bugs to the
  admin's receiver (own port, token, off by default; Settings -> Team sync) or a shared folder; admin sees Team -> Live team.
  Saved tests: `tests/saved/<name>.spec.ts` (from a generated spec) or a preset card (`preset: {base, options}` in
  flows.json) + npm script `saved:<name>`; `gen:<file>` runs a generated spec from `generated/`.

## Rules that matter
- **Don't break working flows.** The single product flow (`npm run single:product`) is the base; other
  flows build on the same page objects. Change shared code carefully and re-run the base flow.
- **Two account profiles** (dashboard run bar → Profile, env `FF_ACCOUNT=user|test`):
  - `user` = the user's own account (my-details.json), live features.
  - `test` = Test.flexifunnels (login in affiliate-accounts.json "vendor"): new features, many payment
    providers, affiliate testing.
  - `whitelabel` = the client's white-label app (address + login in whitelabel-account.json, Settings → White label).
    `APP_URL` follows the profile, so never hard-code app.flexifunnels.com in pages/tests. The dashboard's White label
    module lists only `flows.json` → `whitelabel.flows`; runs record their `profile` so its results stay separate. Each profile + login email has its own saved session in `dashboard/.auth/`
    (`state-<profile>-<id>.json`, see `utils/account-profile.ts`): change the login in Settings and the next run logs in
    for real; the login itself comes from `loginAccount()` (one-off run-panel login > Test account > my-details.json).
- **Payment gateways** (Settings → Product setup → Gateway accounts, saved in `product-setup.json`):
  a gateway is used **only if its account name is filled in**; empty = never searched or switched on.
  Defaults if never saved: Stripe "Atul_testing" + Cashfree "SB Cashfree". Find providers by exact
  account name or gateway logo — **never "the first one"**.
- **Minimum charge (Stripe / Paddle):** "amount must convert to at least 50 cents" - below it the Stripe card form never loads.
  `utils/min-charge.ts` raises any price a test types (product, subscription, bump, other-currency row, course) that is below
  the minimum (INR 50, USD/EUR 0.50, ...) when a card gateway can charge it; prices at/above it (50, 100, USD 1) are never changed,
  INR via Cashfree / Razorpay keeps ₹1. With a free trial the first payment is only the bumps, so bumps must clear it too.
  `MIN_CHARGE=off` disables it for one run.
- **Multi-currency:** automatic conversion ("Automatic: choose currencies" / "visitor's currency") only
  when the product's main price is **USD**; an INR product uses **Manual** (USD + EUR prices).
  Per currency: INR → Cashfree / Razorpay; USD / EUR → Stripe / Paddle (whichever are named).
- **Bumps:** created under Products → Bumps → Add Bump (details → price → other currencies if needed)
  → Design: every bump gets the NEXT UNUSED bump template (`utils/bump-templates.ts`, rotation per profile in
  state/bump-templates-<profile>.json; `BUMP_TEMPLATE=off` / `<name>`) → **Create bump**; attached in the product's Bump
  section. Never apply "Yes Bar Red Offer" (the starting design: applying it freezes the page). `npm run bump:templates` / `bump:rotation`.
- **Every wait needs a time limit.** Never use `isVisible({ timeout })` (it does not wait) — use
  `locator.waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false)`.
  If something can't be done automatically, call `waitForManualStep(...)` with a clear reason
  instead of hanging.
- **Every buyer in affiliate tests is a brand-new browser** with an empty storageState
  (`browser.newContext({ storageState: { cookies: [], origins: [] } })`), or it inherits the saved session.
- **Never commit or share personal files:** my-details.json, affiliate-accounts.json, product-setup.json, whitelabel-account.json,
  mcp-accounts.json, helpdesk-customer.json, notify-email.json, edition.json, dashboard/team-sync.json, dashboard/subscriptions.json, WhiteLabel_Audit/, dashboard/team-data/, dashboard/outbox/, dist/, dashboard/.auth/, dashboard/runs/, dashboard/bugs/, qa-data/, state/, created_accounts.csv, and the wallpaper
  videos in dashboard/wallpapers/.

## Bug tester + strategist review
When asked to bug-test / review the work: follow the procedure in `agent/lib/bugtester.mts` (step back, small checkpoints,
self-consistency = every claim checked two ways, evidence only, findings by severity). Start with `npm run agent:review`
(automatic checkpoints, read-only; `--fast` skips tsc + list, `--ai` adds a model review); then live proof of the changed
flow AND the base flow it shares code with. BugHunter chat has the same as tool `bug_review`.

## How to check a change
1. `npx tsc --noEmit` — must compile (ignore the known errors in tests/free-trial-flow.spec.ts).
2. `npx playwright test --list` — every test must still load.
3. Run the affected flow, e.g. `npm run single:product` or `npm run single:multicurrency`,
   and read its log (also visible on the dashboard). Use `$env:FF_ACCOUNT="test"` for the Test account.
4. If a run stops halfway, fix the code and resume from the stuck step:
   `$env:RESUME="1"; npm run <script>` (or the ↻ Resume button on the dashboard).

## When a run fails on the dashboard
- The dashboard writes `dashboard/runs/LATEST-FAILURE.md` after every failed run (script, profile, failed
  step, error, log and screenshot paths). "Fix the latest failure" = read that file and follow it.
- Full logs: `dashboard/runs/<run id>.log`; details: `dashboard/runs/<run id>.json`;
  screenshots / error context: `test-results/<test>/test-failed-1.png` and `error-context.md`.

## Recordings
New screens are best captured with `npx playwright codegen https://app.flexifunnels.com/login`
and then turned into page-object methods (not pasted raw into tests).
