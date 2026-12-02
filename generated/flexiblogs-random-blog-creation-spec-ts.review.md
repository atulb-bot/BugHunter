# Review: flexiblogs-random-blog-creation-spec-ts.spec.ts

**Scenario:** Generate random blog details (e.g. random topics like Health Blog, Traveling Blog, Tech Blog with random suffixes or timestamps) on the Flexi Blogs app, create the blog, publish it, and verify the published URL.  
**Written by:** Gemini (gemini-3.5-flash-lite) · 01/12/2026, 17:13:24  
**Automatic checks:** 20 passed, 2 warning(s), 0 problem(s)

## Automatic checks

- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../pages/AppsPage' exist (AppsPage)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../utils/helpers' exist (generateRandomLetters)
- ✅ imports from '../utils/account-profile' exist (APP_URL)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), AppsPage.openAppsList(), AppsPage.findLaunch()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (5)
- ⚠️ fixed names passed to page objects - check they exist on the test account, or create them in the test: findLaunch('Flexi AI Site Builder')
- ✅ uses FlowReporter steps
- ✅ sets a test timeout
- ⚠️ 3 TODO(review) step(s) - written without a page-object method, check them by hand
- ✅ TypeScript: compiles
- ✅ Playwright loads it (1 test)

## Human review checklist

- [ ] The steps match the scenario (nothing missing, nothing extra)
- [ ] Every `TODO(review)` step checked against the real page (locators, wording)
- [ ] Uses the right account / profile, creates only test data (names start with QA / the run id)
- [ ] Manual steps (OTP, paying by hand) are clearly marked
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/flexiblogs-random-blog-creation-spec-ts.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>