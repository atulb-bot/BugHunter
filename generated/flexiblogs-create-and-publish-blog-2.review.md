# Review: flexiblogs-create-and-publish-blog-2.spec.ts

**Scenario:** Log in to FlexiFunnels, navigate to /apps, launch Flexi Blogs which redirects to blogapp.flexifunnels.com. Click 'Sign in with FlexiFunnels' SSO button to authenticate on the blog subdomain, handle any cookie banners, click the specific unique button to create a new blog, fill in the blog details, publish it, and verify the published blog URL works.  
**Written by:** Gemini (gemini-3.5-flash-lite) · 01/12/2026, 17:08:25  
**Automatic checks:** 20 passed, 1 warning(s), 0 problem(s)

**Repair:** Round 1: 1 -> 0 problem(s) - fixed version kept.

## Automatic checks

- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../pages/AppsPage' exist (AppsPage)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../utils/helpers' exist (generateRandomLetters)
- ✅ imports from '../utils/account-profile' exist (APP_URL)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), AppsPage.openAppsList()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (5)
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
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/flexiblogs-create-and-publish-blog-2.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>