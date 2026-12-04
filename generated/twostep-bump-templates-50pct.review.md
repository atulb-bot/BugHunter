# Review: twostep-bump-templates-50pct.spec.ts

**Scenario:** Create a project with a product, set up a two-step checkout form, add a 50 percent coupon code, create an order bump with custom templates and different settings, and verify the checkout flow with the bump and coupon.  
**Written by:** Gemini (gemini-flash-lite-latest) · 04/12/2026, 13:46:24  
**Automatic checks:** 28 passed, 2 warning(s), 0 problem(s)

**Repair:** Round 1: 2 -> 0 problem(s) - fixed version kept.

## Automatic checks

- ✅ imports from '../utils/checks' exist (expectThankYouUrl)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/logger' exist (Logger)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/test-data' exist (generateAlphaNumericId, generateProjectName, generateCustomerEmail)
- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../pages/ProjectsPage' exist (ProjectsPage)
- ✅ imports from '../pages/ProductsPage' exist (ProductsPage, ProductConfig)
- ✅ imports from '../pages/FunnelPage' exist (FunnelPage)
- ✅ imports from '../pages/FunnelBuilderPage' exist (FunnelBuilderPage)
- ✅ imports from '../pages/CouponsPage' exist (CouponsPage)
- ✅ imports from '../pages/BumpsPage' exist (BumpsPage)
- ✅ imports from '../pages/PaymentPage' exist (PaymentPage)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../utils/stripe-checkout' exist (newBuyer)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), ProjectsPage.openProjects(), ProjectsPage.createProject(), ProductsPage.openProducts(), ProductsPage.createProduct(), ProductsPage.connectProductPages(), ProductsPage.completeProductSetup(), FunnelPage.createPages(), FunnelBuilderPage.wireAndPublishSalesPage(), FunnelBuilderPage.addDoubleOrderForm(), FunnelBuilderPage.publishThankYouPage(), FunnelBuilderPage.openPublishedUrl(), CouponsPage.open(), CouponsPage.create(), BumpsPage.create(), PaymentPage.buySingleProduct()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (12)
- ⚠️ fixed names passed to page objects - check they exist on the test account, or create them in the test: openPublishedUrl('FE Sales')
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
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/twostep-bump-templates-50pct.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>