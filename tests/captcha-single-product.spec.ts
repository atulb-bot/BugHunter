import { test } from '@playwright/test';
import { expectThankYouUrl } from '../utils/checks';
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
import { FlowReporter } from '../utils/flow-reporter';
import { installCaptchaListener } from '../utils/captcha';

/**
 * CAPTCHA version of the single product run: the FE Checkout's order form gets the captcha
 * (form gear -> Form Submit Action -> Captcha tab -> "Ask visitors to type a code").
 * Live checks: a WRONG code is blocked ("Incorrect code", no order, page stays), then the right code
 * (read from the "Listen to the code" button) + Stripe test card -> Complete Order -> Thank You.
 *
 *   npm run captcha:single     (Test account: the captcha is live there)
 *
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
test.describe('FlexiFunnels Single Product with checkout captcha', () => {
  // the flag is only for this test: never leak into the next test of the same worker
  test.afterEach(() => { delete process.env.CAPTCHA_CHECK_WRONG; });
  test('single FE product, captcha on the checkout -> wrong code blocked -> live purchase', async ({ page }) => {
    // Much shorter than the full 5-product journey: 1 product's wizard
    // steps + 3 page creations + product-level wiring + a live checkout.
    test.setTimeout(30 * 60 * 1000); // 30 minutes: the flow (~12 min) + room for a manual payment step (up to 15 min)

    const testContext = new TestContext('regular');
    await installCaptchaListener(page.context()); // reads the code the checkout speaks (live pages open as popups)
    process.env.CAPTCHA_CHECK_WRONG = '1';        // the checkout first gets a wrong code: it must be blocked
    // kept the same when the run is resumed ("Resume" on the dashboard)
    const baseRandom = FlowReporter.keep('baseRandom', () => generateAlphaNumericId(6));
    const projectName = FlowReporter.keep('projectName', () => generateProjectName('QA') + ` ${baseRandom} Captcha`);
    testContext.customerEmail = FlowReporter.keep('customerEmail', () => generateCustomerEmail());
    const flow = new FlowReporter('Single product with checkout captcha', 7, { Project: projectName });
    flow.bind(testContext as any);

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

    // 1. Auth (always runs, also when resuming)
    await flow.step('Log in', async () => {
      await loginPage.openLogin();
      await loginPage.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
    });

    // 2. Project
    await flow.step('Create the project', async () => {
      await projectsPage.openProjects();
      await projectsPage.createProject(projectName);
    });

    // 2b. Only the 3 pages this single product actually needs -- not all 11
    // funnel pages. Pulled straight from FunnelPage.FUNNEL_PAGES so the
    // page-type/template/publish behavior is identical to the full flow.
    const pageSpecs = FunnelPage.FUNNEL_PAGES.filter((p) =>
      p.name === 'FE Sales' || p.name === 'FE Checkout' || p.name === 'Thank You'
    );
    await flow.step('Create the pages (FE Sales, FE Checkout, Thank You)', () => funnelPage.createPages(pageSpecs));

    // 3. A single product, connected to those 3 pages.
    const product: ProductConfig = {
      key: 'FE',
      productName: `QA ${baseRandom} FE`,
      salesPageName: 'FE Sales',
      checkoutPageName: 'FE Checkout',
      price: '100',
    };

    await flow.step('Create the product and connect its pages', async () => {
      await productsPage.openProducts();
      await productsPage.createProduct(product.productName, product.price);
      await productsPage.connectProductPages(product.productName, projectName, product.salesPageName, product.checkoutPageName);
    });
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
    await flow.step('Wire and publish FE Sales', () => funnelBuilderPage.wireAndPublishSalesPage(product, {
      withNoThanks: false,
      blank: process.env.PAGE_MODE !== 'template', // blank pages by default
    }));

    await flow.step('FE Checkout: captcha on + publish; publish Thank You', async () => {
      await funnelBuilderPage.enableCheckoutCaptcha(product.checkoutPageName);
      await funnelBuilderPage.publishThankYouPage();
    });

    // Recorded purchase: FE Sales -> Edit Page -> Actions -> Published URL -> CTA -> checkout
    // -> Stripe card -> Complete Order -> Thank You page (left open).
    Logger.info('BUYER', 'Starting live checkout...');
    let liveSalesPage = page;
    const thankYouUrl = await flow.step('Buy: wrong captcha blocked, right captcha + card -> Thank You', async () => {
      liveSalesPage = await funnelBuilderPage.openPublishedUrl(product.salesPageName);
      return paymentPage.completeFunnelPurchase(liveSalesPage, 'accept');
    });
    expectThankYouUrl(thankYouUrl);
    flow.completed({ 'Thank-you URL': String(thankYouUrl) });

    console.log('\n' + '#'.repeat(64));
    console.log('>>> ✅ SINGLE PRODUCT + CHECKOUT CAPTCHA COMPLETED SUCCESSFULLY');
    console.log(`    Project: ${projectName}`);
    console.log(`    Product: ${product.productName} ($${product.price})`);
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
