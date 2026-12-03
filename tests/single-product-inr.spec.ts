import { test } from '@playwright/test';
import { useEnv } from '../utils/scoped-env';
import { expectThankYouUrl, expectCheckoutCurrency } from '../utils/checks';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { Logger } from '../utils/logger';
import { TestContext } from '../utils/test-context';
import { generateAlphaNumericId, generateProjectName, generateCustomerEmail, saveRunState } from '../utils/test-data';
import { LoginPage } from '../pages/LoginPage';
import { ProjectsPage } from '../pages/ProjectsPage';
import { ProductsPage, ProductConfig } from '../pages/ProductsPage';
import { FunnelPage } from '../pages/FunnelPage';
import { FunnelBuilderPage } from '../pages/FunnelBuilderPage';
import { SalesPage } from '../pages/SalesPage';
import { PaymentPage } from '../pages/PaymentPage';
import { keepBrowserOpenIfSingleRun } from '../utils/free-trial-runner';
import { payWithGateway } from '../utils/stripe-checkout';

/** INR single product (₹1): the product uses Cashfree or Razorpay; you pay in its window.  SINGLE_GATEWAY=cashfree | razorpay */
const GATEWAY: 'cashfree' | 'razorpay' = process.env.SINGLE_GATEWAY === 'razorpay' ? 'razorpay' : 'cashfree';
useEnv({ PRODUCT_GATEWAY: GATEWAY }); // only for this file's test

/**
 * Single-product, no-funnel run: login -> create project -> create ONLY the
 * 3 pages a standalone product needs (FE Sales, FE Checkout, Thank You) ->
 * create ONE product wired to those pages -> add a new CTA button AND a
 * "No thanks" decline button on the Sales page and wire both via the
 * product-level "Go To Next Step In Product" step (there is no funnel here,
 * so the funnel-wiring popup/dropdown never comes into play) -> publish
 * Sales, Checkout, and Thank You -> run a live buyer purchase and verify it
 * lands on the Thank You page.
 *
 * Does NOT call FunnelBuilderPage.createFunnel() or wireAllSalesPages() --
 * those are the funnel-tree path used by full-funnel-flow.spec.ts and are
 * left completely untouched by this spec.
 *
 * ⚠️ This hits the live payment gateway in TEST MODE and charges a test
 * amount per README — never point this at a production gateway.
 */
test.describe('FlexiFunnels Single Product (No Funnel)', () => {
  test(`INR single product (₹1, ${GATEWAY}) -> live purchase`, async ({ page }) => {
    // Much shorter than the full 5-product journey: 1 product's wizard
    // steps + 3 page creations + product-level wiring + a live checkout.
    test.setTimeout(30 * 60 * 1000); // 30 minutes: the flow (~12 min) + room for a manual payment step (up to 15 min)

    const testContext = new TestContext('regular');
    const baseRandom = generateAlphaNumericId(6);
    const projectName = generateProjectName('QA') + ` ${baseRandom} Project`;
    testContext.customerEmail = generateCustomerEmail();

    Logger.info('START', '='.repeat(60));
    Logger.info('START', `Single-product (no funnel) run | Project: "${projectName}" | Base ID: "${baseRandom}"`);
    Logger.info('START', '='.repeat(60));

    const loginPage = new LoginPage(page, testContext);
    const projectsPage = new ProjectsPage(page, testContext);
    const productsPage = new ProductsPage(page, testContext);
    const funnelPage = new FunnelPage(page, testContext);
    const funnelBuilderPage = new FunnelBuilderPage(page, testContext);
    const salesPage = new SalesPage(page, testContext);
    const paymentPage = new PaymentPage(page, testContext);

    // 1. Auth
    await loginPage.openLogin();
    await loginPage.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);

    // 2. Project
    await projectsPage.openProjects();
    await projectsPage.createProject(projectName);

    // 2b. Only the 3 pages this single product actually needs -- not all 11
    // funnel pages. Pulled straight from FunnelPage.FUNNEL_PAGES so the
    // page-type/template/publish behavior is identical to the full flow.
    const pageSpecs = FunnelPage.FUNNEL_PAGES.filter((p) =>
      p.name === 'FE Sales' || p.name === 'FE Checkout' || p.name === 'Thank You'
    );
    await funnelPage.createPages(pageSpecs);

    // 3. A single product, connected to those 3 pages.
    const product: ProductConfig = {
      key: 'FE',
      productName: `QA ${baseRandom} FE`,
      salesPageName: 'FE Sales',
      checkoutPageName: 'FE Checkout',
      price: '1',
    };

    await productsPage.openProducts();
    await productsPage.createProduct(product.productName, product.price);
    await productsPage.connectProductPages(product.productName, projectName, product.salesPageName, product.checkoutPageName);
    Logger.info('FLOW', `✅ "${product.productName}" configured (no funnel).`);

    // 4. No funnel tree here. Add a new CTA button on FE Sales and wire it
    // via the product-level "Go To Next Step In Product" popup. IMPORTANT:
    // that popup's "Add Product" search lists PRODUCTS (e.g. "QA xxx FE"),
    // never pages — passing a page name like "FE Checkout" here always
    // returns "No matches" (confirmed). Selecting the product ITSELF is
    // what sends the buyer to its checkout — there's no separate downsell
    // product in a single-product/no-funnel run, so both the main CTA and
    // the "No thanks" decline button wire to this same product.
    // Recorded flow (same as the funnel test's FE page): add CTA -> Go To Next Step In Product -> FE,
    // no "No thanks" (single product). PAGE_MODE=blank builds the page itself (Section, 2 columns, "Sales FE", button).
    await funnelBuilderPage.wireAndPublishSalesPage(product, {
      withNoThanks: false,
      blank: process.env.PAGE_MODE !== 'template', // blank pages by default
    });

    await funnelBuilderPage.publishAllCheckoutPages([product]);
    await funnelBuilderPage.publishThankYouPage();

    // Recorded purchase: FE Sales -> Edit Page -> Actions -> Published URL -> CTA -> checkout
    // -> Stripe card -> Complete Order -> Thank You page (left open).
    Logger.info('BUYER', 'Starting live checkout...');
    const liveSalesPage = await funnelBuilderPage.openPublishedUrl(product.salesPageName);
    const cta = liveSalesPage.getByRole('link', { name: /click here to get access/i }).or(liveSalesPage.getByRole('button', { name: /click here to get access/i })).first();
    await cta.waitFor({ state: 'visible', timeout: 30000 }); await cta.click();
    const thankYouUrl = await payWithGateway(liveSalesPage, { name: `${testContext.customerEmail.split('@')[0]}`, email: testContext.customerEmail }, GATEWAY);
    expectThankYouUrl(thankYouUrl, `${GATEWAY} purchase`);
    expectCheckoutCurrency('INR');

    console.log('\n' + '#'.repeat(64));
    console.log('>>> ✅ INR SINGLE PRODUCT (₹1) FLOW COMPLETED SUCCESSFULLY');
    console.log(`    Project: ${projectName}`);
    console.log(`    Product: ${product.productName} (₹${product.price}, ${GATEWAY})`);
    console.log(`    Pages: ${process.env.PAGE_MODE === 'template' ? 'templates' : 'blank (built by the script)'}`);
    console.log(`    Buyer: ${Logger.maskEmail(testContext.customerEmail)}`);
    console.log(`    Thank-you URL: ${thankYouUrl}`);
    console.log('#'.repeat(64) + '\n');

    saveRunState({ projectName, projectUrl: testContext.projectUrl, baseRandom });

    Logger.info('FINISH', '🎉 Single-product (no funnel) run complete!');

    // Same as free trial: single run -> the Thank You page stays open until you close the window.
    await keepBrowserOpenIfSingleRun(liveSalesPage);
  });
});
