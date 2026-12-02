# Review: flexiblogs-random-blog-creation-fixed-spec-ts.spec.ts

**Scenario:** Create a random blog on FlexiBlogs safely without closing page context or timing out. Handle cookie banner dismissal, navigate to FlexiBlogs correctly, create a new blog with random title/content, and publish it successfully.  
**Written by:** Gemini (gemini-3.5-flash-lite) · 01/12/2026, 17:21:09  
**Automatic checks:** 19 passed, 2 warning(s), 0 problem(s)

## Automatic checks

- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../utils/account-profile' exist (APP_URL)
- ✅ imports from '../utils/helpers' exist (generateRandomLetters)
- ✅ imports from '../utils/wait' exist (seen)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ⚠️ has a fixed wait over 3 s - wait for something specific instead
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (6)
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
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/flexiblogs-random-blog-creation-fixed-spec-ts.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>