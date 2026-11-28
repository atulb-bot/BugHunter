# Review: affiliate-partners-check.spec.ts

**Scenario:** Go to Affiliates section (/affiliate/partners), check Affiliate List tabs (My Affiliates, Products, Sales, Customer Mapping, Performance, Customers, Payout Rules), search for an affiliate using the search input, and verify the affiliate table displays properly with manage options.  
**Written by:** Gemini (gemini-flash-lite-latest) · 28/11/2026, 13:18:46  
**Automatic checks:** 19 passed, 1 warning(s), 0 problem(s)

## Automatic checks

- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/account-profile' exist (APP_URL)
- ✅ imports from '../utils/helpers' exist (Helpers)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (4)
- ✅ uses FlowReporter steps
- ✅ sets a test timeout
- ⚠️ 2 TODO(review) step(s) - written without a page-object method, check them by hand
- ✅ TypeScript: compiles
- ✅ Playwright loads it (1 test)

## Human review checklist

- [ ] The steps match the scenario (nothing missing, nothing extra)
- [ ] Every `TODO(review)` step checked against the real page (locators, wording)
- [ ] Uses the right account / profile, creates only test data (names start with QA / the run id)
- [ ] Manual steps (OTP, paying by hand) are clearly marked
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/affiliate-partners-check.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>