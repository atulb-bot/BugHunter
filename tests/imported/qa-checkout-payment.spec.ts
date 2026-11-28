import { test, expect, Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { Logger } from '../../utils/logger';
import { Helpers } from '../../utils/helpers';
import { PopupHandler } from '../../utils/popup-handler';

import {
  generateAlphaNumericId,
  generateProjectName,
} from '../../utils/test-data';

import {
  payOnStripeCheckout,
  newBuyer,
  TEST_CARD,
} from '../../utils/stripe-checkout';

import { LoginPage } from '../../pages/LoginPage';
import { ProjectsPage } from '../../pages/ProjectsPage';

import {
  ProductsPage,
  ProductConfig,
} from '../../pages/ProductsPage';

import { FunnelPage } from '../../pages/FunnelPage';
import { FunnelBuilderPage } from '../../pages/FunnelBuilderPage';


// ======================================================
// CONFIG
// ======================================================

const STATE = path.resolve(
  process.cwd(),
  'state',
  'qa-single-product.json'
);

const PRICE = '100';

const CTA = /click here to get access/i;


// ======================================================
// STATE
// ======================================================

interface QaProduct {
  salesUrl: string;
  projectName: string;
  productName: string;
  builtAt: string;
}


function loadState(): QaProduct | null {
  try {
    return JSON.parse(
      fs.readFileSync(STATE, 'utf8')
    );
  } catch {
    return null;
  }
}


// ======================================================
// PAYMENT
// ======================================================

async function tryPay(
  page: Page,
  card = TEST_CARD
): Promise<{
  moved: boolean;
  error: string;
}> {

  const previousManualAssist =
    process.env.MANUAL_ASSIST;

  process.env.MANUAL_ASSIST = '0';

  try {

    await payOnStripeCheckout(
      page,
      newBuyer(),
      card
    );

    return {
      moved: true,
      error: '',
    };

  } catch (e) {

    return {
      moved: false,
      error: String(
        (e as Error).message
      ).split('\n')[0],
    };

  } finally {

    if (
      previousManualAssist === undefined
    ) {
      delete process.env.MANUAL_ASSIST;
    } else {
      process.env.MANUAL_ASSIST =
        previousManualAssist;
    }

  }
}


// ======================================================
// CHECKOUT CHECK
// ======================================================

async function onCheckout(
  page: Page
): Promise<boolean> {

  return page
    .getByRole('textbox', {
      name: 'First Name',
    })
    .isVisible()
    .catch(() => false);
}


// ======================================================
// OPEN SALES PAGE
// ======================================================

async function openSales(
  page: Page,
  url: string
) {

  await page.goto(url, {
    waitUntil: 'domcontentloaded',
  });

  await PopupHandler.dismissKnownPopups(page);

  const cta = page
    .getByRole('link', {
      name: CTA,
    })
    .or(
      page.getByRole('button', {
        name: CTA,
      })
    )
    .first();

  await cta.waitFor({
    state: 'visible',
    timeout: 30_000,
  });
}


// ======================================================
// OPEN CHECKOUT
// ======================================================

async function clickCta(
  page: Page
) {

  const cta = page
    .getByRole('link', {
      name: CTA,
    })
    .or(
      page.getByRole('button', {
        name: CTA,
      })
    )
    .first();

  await cta.click();

  await page
    .getByRole('textbox', {
      name: 'First Name',
    })
    .waitFor({
      state: 'visible',
      timeout: 45_000,
    });
}


// ======================================================
// THANK YOU TEXT CHECK
// ======================================================

function isThankYouPage(
  text: string
): boolean {

  return (
    /thank\s*you/i.test(text) ||
    /thankyou/i.test(text) ||
    /order\s*confirmed/i.test(text) ||
    /order\s*successful/i.test(text) ||
    /order\s*complete/i.test(text) ||
    /payment\s*successful/i.test(text) ||
    /payment\s*complete/i.test(text) ||
    /purchase\s*successful/i.test(text)
  );
}


// ======================================================
// FIND THANK YOU PAGE ACROSS ALL TABS
// ======================================================

async function findThankYouPage(
  page: Page,
  timeout = 30_000
): Promise<Page | null> {

  const context =
    page.context();

  const startTime =
    Date.now();

  while (
    Date.now() - startTime <
    timeout
  ) {

    const pages =
      context.pages();

    console.log(
      `Checking ${pages.length} browser page(s)...`
    );

    for (
      const currentPage of pages
    ) {

      if (
        currentPage.isClosed()
      ) {
        continue;
      }

      try {

        const url =
          currentPage.url();

        console.log(
          `Checking page: ${url}`
        );


        // ----------------------------------------------
        // Get body text
        // ----------------------------------------------

        const text =
          await currentPage
            .locator('body')
            .innerText({
              timeout: 3_000,
            })
            .catch(() => '');


        // ----------------------------------------------
        // Check Thank You content
        // ----------------------------------------------

        if (
          isThankYouPage(text) ||
          // FlexiFunnels' Thank You page after a payment always carries these in its address
          /[?&](ff_purchase_mode|ff_order_id)=/.test(url)
        ) {

          console.log('');
          console.log(
            '🎉 THANK YOU PAGE FOUND'
          );

          console.log(
            `URL: ${currentPage.url()}`
          );

          return currentPage;
        }

      } catch {
        // Ignore pages that are still loading
      }
    }


    // ----------------------------------------------
    // Wait before checking again
    // ----------------------------------------------

    await page.waitForTimeout(1000);
  }


  return null;
}


// ======================================================
// TEST SUITE
// ======================================================

test.describe(
  'Digital Product - checkout & payment',
  () => {

    test.describe.configure({
      mode: 'serial',
    });

    let salesUrl =
      process.env.SALES_URL || '';


    // ==================================================
    // SETUP
    // ==================================================

    test(
      'Setup: single product with live sales page',
      async ({ page }) => {

        test.setTimeout(
          15 * 60 * 1000
        );

        const saved =
          loadState();


        // ----------------------------------------------
        // ENV SALES URL
        // ----------------------------------------------

        if (salesUrl) {

          Logger.info(
            'QA',
            `Using SALES_URL: ${salesUrl}`
          );

          return;
        }


        // ----------------------------------------------
        // REUSE SAVED STATE
        // ----------------------------------------------

        // only reuse a product built TODAY - otherwise build a fresh one
        const builtToday = !!saved && !!saved.builtAt && new Date(saved.builtAt).toDateString() === new Date().toDateString();
        if (saved && !builtToday) Logger.info('QA', `Saved product "${saved.productName}" is from ${saved.builtAt} (not today) - building a fresh one.`);
        if (
          saved && builtToday &&
          process.env.QA_REBUILD !== '1'
        ) {

          salesUrl =
            saved.salesUrl;

          Logger.info(
            'QA',
            `Reusing "${saved.productName}": ${salesUrl}`
          );

          return;
        }


        // ----------------------------------------------
        // LOGIN
        // ----------------------------------------------

        const ctx =
          new TestContext('regular');

        const base =
          generateAlphaNumericId(6);

        const projectName =
          generateProjectName('QA') +
          ` ${base} Checkout Project`;

        const login =
          new LoginPage(
            page,
            ctx
          );

        await login.openLogin();

        await login.login(
          TEST_CREDENTIALS.email,
          TEST_CREDENTIALS.password
        );

        Logger.info(
          'QA',
          '✅ Login successful'
        );


        // ----------------------------------------------
        // PROJECT
        // ----------------------------------------------

        const projects =
          new ProjectsPage(
            page,
            ctx
          );

        await projects.openProjects();

        await projects.createProject(
          projectName
        );


        // ----------------------------------------------
        // FUNNEL PAGES
        // ----------------------------------------------

        await new FunnelPage(
          page,
          ctx
        ).createPages(
          FunnelPage.FUNNEL_PAGES.filter(
            (p) =>
              [
                'FE Sales',
                'FE Checkout',
                'Thank You',
              ].includes(p.name)
          )
        );


        // ----------------------------------------------
        // PRODUCT
        // ----------------------------------------------

        const product: ProductConfig = {

          key: 'FE',

          productName:
            `QA ${base} FE`,

          salesPageName:
            'FE Sales',

          checkoutPageName:
            'FE Checkout',

          price:
            PRICE,
        };


        const products =
          new ProductsPage(
            page,
            ctx
          );

        await products.openProducts();

        await products.createProduct(
          product.productName,
          product.price
        );

        await products.connectProductPages(
          product.productName,
          projectName,
          product.salesPageName,
          product.checkoutPageName
        );


        // ----------------------------------------------
        // BUILD SALES PAGE
        // ----------------------------------------------

        const builder =
          new FunnelBuilderPage(
            page,
            ctx
          );

        await builder.wireAndPublishSalesPage(
          product,
          {
            withNoThanks: false,

            blank:
              process.env.PAGE_MODE !==
              'template',
          }
        );


        // ----------------------------------------------
        // PUBLISH CHECKOUT
        // ----------------------------------------------

        await builder.publishAllCheckoutPages(
          [product]
        );


        // ----------------------------------------------
        // PUBLISH THANK YOU
        // ----------------------------------------------

        await builder.publishThankYouPage();


        // ----------------------------------------------
        // GET LIVE URL
        // ----------------------------------------------

        const live =
          await builder.openPublishedUrl(
            product.salesPageName
          );

        salesUrl =
          live.url();

        await live.close().catch(
          () => {}
        );


        // ----------------------------------------------
        // SAVE STATE
        // ----------------------------------------------

        fs.mkdirSync(
          path.dirname(STATE),
          {
            recursive: true,
          }
        );

        fs.writeFileSync(
          STATE,
          JSON.stringify(
            {
              salesUrl,

              projectName,

              productName:
                product.productName,

              builtAt:
                new Date().toISOString(),
            } as QaProduct,
            null,
            2
          )
        );


        Logger.info(
          'QA',
          `✅ Product ready: ${salesUrl}`
        );
      }
    );


    // ==================================================
    // SUCCESSFUL PAYMENT
    // ==================================================

    test(
      'PRD-007 / PRD-009: successful payment reaches Thank You page',
      async ({ page }) => {

        test.setTimeout(
          10 * 60 * 1000
        );


        expect(
          salesUrl,
          'No sales page - Setup test failed'
        ).toBeTruthy();


        console.log('');
        console.log(
          '=============================================='
        );
        console.log(
          'STARTING SUCCESSFUL PAYMENT TEST'
        );
        console.log(
          '=============================================='
        );


        // ----------------------------------------------
        // SALES PAGE
        // ----------------------------------------------

        await openSales(
          page,
          salesUrl
        );

        console.log(
          '✅ Sales page opened'
        );


        // ----------------------------------------------
        // CHECKOUT
        // ----------------------------------------------

        await clickCta(page);

        console.log(
          '✅ Checkout page opened'
        );


        // ----------------------------------------------
        // PRICE
        // ----------------------------------------------

        const checkoutText =
          await page
            .locator('body')
            .innerText();

        expect(
          checkoutText,
          `Checkout does not show price ${PRICE}`
        ).toMatch(
          new RegExp(
            `\\b${PRICE}(\\.00)?\\b`
          )
        );

        Logger.info(
          'QA',
          `✅ Checkout shows price ${PRICE}`
        );


        // ----------------------------------------------
        // SAVE CHECKOUT URL
        // ----------------------------------------------

        const checkoutUrl =
          page.url();

        console.log(
          `Checkout URL: ${checkoutUrl}`
        );


        // =================================================
        // PAYMENT
        // =================================================

        const payment =
          await tryPay(page);


        expect(
          payment.moved,
          `Payment failed: ${payment.error}`
        ).toBe(true);


        console.log(
          '✅ Payment completed'
        );


        // =================================================
        // IMPORTANT
        // DO NOT WAIT FOR popup EVENT
        // =================================================

        console.log('');
        console.log(
          '🔎 Looking for Thank You page across browser tabs...'
        );


        // Give FlexiFunnels a moment to open/navigate
        await page.waitForTimeout(2000);


        // =================================================
        // FIND THANK YOU PAGE
        // =================================================

        const thankYouPage =
          await findThankYouPage(
            page,
            30_000
          );


        // =================================================
        // THANK YOU PAGE FOUND
        // =================================================

        if (thankYouPage) {

          console.log('');
          console.log(
            '=============================================='
          );
          console.log(
            '       THANK YOU PAGE DETECTED'
          );
          console.log(
            '=============================================='
          );

          console.log(
            `Thank You URL: ${thankYouPage.url()}`
          );


          const thankYouText =
            await thankYouPage
              .locator('body')
              .innerText()
              .catch(() => '');


          console.log('');
          console.log(
            'Thank You page text:'
          );

          console.log(
            thankYouText.substring(
              0,
              2000
            )
          );


          // ----------------------------------------------
          // SCREENSHOT
          // ----------------------------------------------

          await thankYouPage
            .screenshot({
              path:
                `test-results/qa-thank-you-${Date.now()}.png`,
              fullPage: true,
            })
            .catch(() => {});


          // ----------------------------------------------
          // FINAL ASSERTION
          // ----------------------------------------------

          expect(
            isThankYouPage(
              thankYouText
            ),
            `Thank You page opened but expected confirmation text was not found. URL: ${thankYouPage.url()}`
          ).toBe(true);


          console.log('');
          console.log(
            '=============================================='
          );
          console.log(
            '       PAYMENT TEST PASSED'
          );
          console.log(
            '=============================================='
          );

          console.log(
            '✅ Payment completed'
          );

          console.log(
            '✅ Thank You page detected'
          );

          console.log(
            `✅ Thank You URL: ${thankYouPage.url()}`
          );

          console.log(
            '=============================================='
          );


          Logger.info(
            'QA',
            `✅ Thank You page verified: ${thankYouPage.url()}`
          );


          return;
        }


        // =================================================
        // THANK YOU NOT FOUND
        // =================================================

        console.log('');
        console.log(
          '❌ Thank You page was not detected'
        );

        console.log(
          `Original checkout URL: ${checkoutUrl}`
        );

        console.log(
          `Current page URL: ${page.url()}`
        );


        // ----------------------------------------------
        // CHECK ALL OPEN PAGES
        // ----------------------------------------------

        const pages =
          page.context().pages();

        console.log('');
        console.log(
          `Open browser pages: ${pages.length}`
        );


        for (
          let i = 0;
          i < pages.length;
          i++
        ) {

          console.log(
            `Page ${i + 1}: ${pages[i].url()}`
          );
        }


        // ----------------------------------------------
        // CURRENT PAGE TEXT
        // ----------------------------------------------

        const currentText =
          await page
            .locator('body')
            .innerText()
            .catch(() => '');


        console.log('');
        console.log(
          'Current page text:'
        );

        console.log(
          currentText.substring(
            0,
            2000
          )
        );


        // ----------------------------------------------
        // DIAGNOSTIC SCREENSHOT
        // ----------------------------------------------

        await Helpers.captureDiagnosticScreenshot(
          page,
          'qa-thank-you-not-detected'
        );


        // ----------------------------------------------
        // FAIL
        // ----------------------------------------------

        throw new Error(
          `Payment completed but Thank You page could not be detected. Current URL: ${page.url()}`
        );
      }
    );
  }
);