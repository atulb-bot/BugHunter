# Review: flexiviral-whitelabel.spec.ts

**Scenario:** Update the flexiviral flow to look for 'Viral Campaigns' instead of 'FlexiViral' on the Apps page when running on the whitelabel account, since the app is named Viral Campaigns there.  
**Written by:** Gemini (gemini-flash-lite-latest) · 01/12/2026, 16:54:45  
**Automatic checks:** 21 passed, 0 warning(s), 0 problem(s)

**Repair:** Round 1: 1 -> 0 problem(s) - fixed version kept.

## Automatic checks

- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../pages/AppsPage' exist (AppsPage)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../utils/account-profile' exist (isWhiteLabel)
- ✅ imports from '../utils/free-trial-runner' exist (keepBrowserOpenIfSingleRun)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (3)
- ✅ uses FlowReporter steps
- ✅ sets a test timeout
- ✅ every step uses an existing page-object method or helper
- ✅ TypeScript: compiles
- ✅ Playwright loads it (1 test)

## Human review checklist

- [ ] The steps match the scenario (nothing missing, nothing extra)
- [ ] Every `TODO(review)` step checked against the real page (locators, wording)
- [ ] Uses the right account / profile, creates only test data (names start with QA / the run id)
- [ ] Manual steps (OTP, paying by hand) are clearly marked
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/flexiviral-whitelabel.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>