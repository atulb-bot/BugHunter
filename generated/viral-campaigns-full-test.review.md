# Review: viral-campaigns-full-test.spec.ts

**Scenario:** On the white label account, open Apps, click Launch on Viral Campaigns, and perform testing of the viral campaigns contest entry methods feature (create a contest / entry method and verify it opens and works correctly).  
**Written by:** Gemini (gemini-3.5-flash-lite) · 01/12/2026, 16:58:15  
**Automatic checks:** 22 passed, 2 warning(s), 0 problem(s)

## Automatic checks

- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../utils/account-profile' exist (APP_URL, isWhiteLabel, whiteLabelAccount)
- ✅ imports from '../pages/AppsPage' exist (AppsPage)
- ✅ imports from '../pages/FlexiViralPage' exist (FlexiViralPage)
- ✅ imports from '../utils/helpers' exist (generateRandomLetters)
- ✅ imports from '../utils/my-details' exist (testEmail)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), AppsPage.openAppsList(), AppsPage.launchApp(), FlexiViralPage.open()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (4)
- ⚠️ fixed names passed to page objects - check they exist on the test account, or create them in the test: launchApp('FlexiViral')
- ✅ uses FlowReporter steps
- ✅ sets a test timeout
- ⚠️ 1 TODO(review) step(s) - written without a page-object method, check them by hand
- ✅ TypeScript: compiles
- ✅ Playwright loads it (1 test)

## Human review checklist

- [ ] The steps match the scenario (nothing missing, nothing extra)
- [ ] Every `TODO(review)` step checked against the real page (locators, wording)
- [ ] Uses the right account / profile, creates only test data (names start with QA / the run id)
- [ ] Manual steps (OTP, paying by hand) are clearly marked
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/viral-campaigns-full-test.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>