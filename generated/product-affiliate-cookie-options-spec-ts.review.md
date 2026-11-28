# Review: product-affiliate-cookie-options-spec-ts.spec.ts

**Scenario:** Test product affiliate settings and cookie options:  
1. Navigate to Products and open product settings / edit an existing product.  
2. Go to the Affiliate section/tab of the product.  
3. Verify that affiliate commission enablement and the 3 cookie attribution options (e.g. Last Cookie, Absolute Hard Coding, Regular Hard Coding or equivalent cookie tracking rules) are available and configurable.  
4. Select/configure cookie attribution settings and save the product affiliate settings.  
**Written by:** Gemini (gemini-flash-lite-latest) · 28/11/2026, 13:25:25  
**Automatic checks:** 21 passed, 0 warning(s), 1 problem(s)

**Repair:** Round 1: 1 -> 1 problem(s) - fixed version kept. Round 2: 1 -> 1 problem(s) - fixed version kept.

## Automatic checks

- ✅ imports from '../pages/LoginPage' exist (LoginPage)
- ✅ imports from '../pages/ProductsPage' exist (ProductsPage)
- ✅ imports from '../pages/AffiliatePage' exist (AffiliateVendor, CookieType)
- ✅ imports from '../utils/test-context' exist (TestContext)
- ✅ imports from '../utils/flow-reporter' exist (FlowReporter)
- ✅ imports from '../config/test-credentials' exist (TEST_CREDENTIALS)
- ✅ imports from '../utils/helpers' exist (generateRandomLetters)
- ✅ imports from '../utils/affiliate-config' exist (AffiliateConfig)
- ✅ page-object methods used exist: FlowReporter.step(), FlowReporter.completed(), LoginPage.openLogin(), LoginPage.login(), ProductsPage.openProducts(), ProductsPage.createProduct(), AffiliateVendor.openProductAffiliates(), AffiliateVendor.setCommission(), AffiliateVendor.setOptions(), AffiliateVendor.setBuyersCanPromote(), AffiliateVendor.next()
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
- ✅ every step uses an existing page-object method or helper
- ❌ TypeScript errors:
    (38,9): error TS2739: Type '{ productId: string; productName: string; vendor: { name: string; email: string; password: string; }; affiliates: never[]; commission: string; commissionType: "percentage"; cookieDuration: string; }' is missing the following properties from type 'AffiliateConfig': price, hardCodingExpiry
- ✅ Playwright loads it (1 test)

## Human review checklist

- [ ] The steps match the scenario (nothing missing, nothing extra)
- [ ] Every `TODO(review)` step checked against the real page (locators, wording)
- [ ] Uses the right account / profile, creates only test data (names start with QA / the run id)
- [ ] Manual steps (OTP, paying by hand) are clearly marked
- [ ] Ran once: `npx playwright test -c generated/playwright.config.ts generated/product-affiliate-cookie-options-spec-ts.spec.ts --headed`
- [ ] Moved to `tests/`, added an npm script and a card in `dashboard/flows.json`

<sub>The spec stays in generated/ until a person moves it. agent:generate never writes into tests/.</sub>