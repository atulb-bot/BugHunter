# Review: flexiblogs-create-and-publish-blog.spec.ts

**Scenario:** Navigate to /apps, launch Flexi Blogs, create a new blog inside the Flexi Blogs dashboard, publish it, and verify by visiting the published blog URL.  
**Written by:** Gemini (gemini-3.5-flash-lite) · 01/12/2026, 17:06:59  
**Automatic checks:** 20 passed, 2 warning(s), 0 problem(s)

**Repair:** Round 1: 1 -> 0 problem(s) - fixed version kept.

## Automatic checks

- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../pages/AppsPage' exist (AppsPage)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../utils/helpers' exist (generateRandomLetters)
- ✅ imports from '../utils/account-profile' exist (APP_URL)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), AppsPage.launchApp()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (5)
- ⚠️ fixed names passed to page objects - check they exist on the test account, or create them in the test: launchApp('Flexi Blogs')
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
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/flexiblogs-create-and-publish-blog.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>