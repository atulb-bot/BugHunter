# Review: single-coupon-10pct-fixed-spec-ts.spec.ts

**Scenario:** Create a new project from scratch with a single product and a 10% coupon (coupon name 'TenPercentOff', code 'TENPCT' with no hyphens or special characters). Build FE Sales, FE Checkout, and Thank You pages. Wire the FE Sales CTA properly to the product checkout using the correct funnel builder selector. Create the 10% coupon cleanly without special characters, apply it at checkout, and complete the purchase with the test card.  
**Written by:** Gemini (gemini-flash-lite-latest) · 28/11/2026, 12:35:22  
**Automatic checks:** 26 passed, 1 warning(s), 0 problem(s)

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
- ✅ imports from '../pages/CouponsPage' exist (CouponsPage, CouponSpec)
- ✅ imports from '../pages/SalesPage' exist (SalesPage)
- ✅ imports from '../pages/PaymentPage' exist (PaymentPage)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), ProjectsPage.openProjects(), ProjectsPage.createProject(), ProductsPage.openProducts(), ProductsPage.createProduct(), ProductsPage.connectProductPages(), FunnelPage.createPages(), FunnelBuilderPage.wireAndPublishSalesPage(), FunnelBuilderPage.buildCheckoutForm(), FunnelBuilderPage.publishAllCheckoutPages(), FunnelBuilderPage.publishThankYouPage(), FunnelBuilderPage.openPublishedUrl(), CouponsPage.open(), CouponsPage.create(), CouponsPage.isListed(), PaymentPage.completeFunnelPurchase()
- ✅ no isVisible({ timeout })
- ✅ no hard-coded app address
- ✅ no hard-coded email address
- ✅ no hard-coded password
- ✅ no long fixed waits
- ✅ no email address built in the code
- ✅ does not re-define project helpers
- ✅ step count matches (8)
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
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/single-coupon-10pct-fixed-spec-ts.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>