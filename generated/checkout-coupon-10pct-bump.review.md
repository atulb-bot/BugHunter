# Review: checkout-coupon-10pct-bump.spec.ts

**Scenario:** On the Test account, the test creates its own project and product with a product bump, creates a 10% discount coupon, opens the checkout page, applies the coupon code, and verifies that the main product total is correctly discounted by 10% while the bump price remains unchanged.  
**Written by:** Gemini (gemini-flash-lite-latest) · 28/11/2026, 16:34:40  
**Automatic checks:** 26 passed, 2 warning(s), 0 problem(s)

**Repair:** Round 1: 2 -> 0 problem(s) - fixed version kept.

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
- ✅ imports from '../pages/BumpsPage' exist (BumpsPage)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../utils/stripe-checkout' exist (payOnStripeCheckout, newBuyer)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), ProjectsPage.openProjects(), ProjectsPage.createProject(), ProductsPage.openProducts(), ProductsPage.createProduct(), ProductsPage.connectProductPages(), ProductsPage.completeProductSetup(), FunnelPage.createPages(), FunnelBuilderPage.wireAndPublishSalesPage(), FunnelBuilderPage.buildCheckoutForm(), FunnelBuilderPage.publishThankYouPage(), FunnelBuilderPage.openPublishedUrl(), BumpsPage.create(), CouponsPage.open(), CouponsPage.create()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (10)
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
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/checkout-coupon-10pct-bump.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>