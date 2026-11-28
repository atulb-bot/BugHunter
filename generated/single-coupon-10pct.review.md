# Review: single-coupon-10pct.spec.ts

**Scenario:** The test creates its own project and product. Then it creates a 10% coupon with name "10% Off QA" and code "TENPCT". Then it publishes the checkout page, visits the checkout, applies the 10% coupon "TENPCT" in the order form, verifies the discount is applied, and pays successfully with the Stripe test card.  
**Written by:** Gemini (gemini-flash-lite-latest) · 28/11/2026, 10:43:50  
**Automatic checks:** 26 passed, 0 warning(s), 0 problem(s)

**Repair:** Round 1: 1 -> 0 problem(s) - fixed version kept.

## Automatic checks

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
- ✅ imports from '../pages/PaymentPage' exist (PaymentPage)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), ProjectsPage.openProjects(), ProjectsPage.createProject(), ProductsPage.openProducts(), ProductsPage.createProduct(), ProductsPage.connectProductPages(), FunnelPage.createPages(), FunnelBuilderPage.wireAndPublishSalesPage(), FunnelBuilderPage.buildCheckoutForm(), FunnelBuilderPage.publishThankYouPage(), FunnelBuilderPage.openPublishedUrl(), PaymentPage.buySingleProduct(), CouponsPage.open(), CouponsPage.create(), CouponsPage.isListed()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (9)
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
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/single-coupon-10pct.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>