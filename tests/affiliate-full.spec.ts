import { test, expect } from '@playwright/test';
import { atLeastMinCharge } from '../utils/min-charge';
import { TestContext } from '../utils/test-context';
import { generateAlphaNumericId, generateProjectName, generateCustomerEmail } from '../utils/test-data';
import { ProjectsPage } from '../pages/ProjectsPage';
import { ProductsPage, ProductConfig } from '../pages/ProductsPage';
import { FunnelPage } from '../pages/FunnelPage';
import { FunnelBuilderPage } from '../pages/FunnelBuilderPage';
import { AffiliateVendor, AffiliateUser, CookieType, buyThroughLinks, loginFresh, AUTO_SIGNUPS } from '../pages/AffiliatePage';
import { loadAffiliateConfig, saveAffiliateLinks } from '../utils/affiliate-config';
import { AffiliateBoards } from '../utils/affiliate-check';
import { openProductByName } from '../utils/open-by-name';
import { FlowReporter } from '../utils/flow-reporter';
import { ME } from '../utils/my-details';
import { APP_URL } from '../utils/account-profile';

/**
 * AFFILIATE - COMPLETE FLOW (production, in the VENDOR account from Settings -> Affiliate testing):
 *  project + pages + product (same as the single product flow) -> wired + published
 *  -> affiliate enabled on that product -> its signup URL -> both affiliates sign up (own browsers)
 *  -> vendor approves both -> each affiliate's link (Manage -> product)
 *  -> for Absolute / Regular / Last Cookie: a NEW customer browser opens A1's link, then A2's link, and buys
 *  -> the commission must be with the right affiliate (Absolute: A1, Regular: A2, Last Cookie: A2) and nobody else.
 *   npm run affiliate:full        (AFF_TYPES=last  to test only some cookie types)
 *   npm run affiliate:full-auto   (AFF_SIGNUPS=auto: sign-ups approved automatically, the vendor approves nothing)
 *   AFF_PRODUCT_ID=143377         (card "Use existing product ID"): skip project / pages / product, test on that product
 */
test('Affiliate - complete flow: product, affiliates, customer A1 -> A2, commission per cookie type', async ({ browser }) => {
  test.setTimeout(180 * 60 * 1000);
  const cfg = loadAffiliateConfig();
  expect(cfg.vendor.email && cfg.vendor.password, 'First add the VENDOR login in dashboard Settings -> Affiliate testing (the account with affiliates enabled)').toBeTruthy();
  expect(cfg.affiliates.length, 'First add 2 AFFILIATE logins in dashboard Settings -> Affiliate testing').toBeGreaterThanOrEqual(2);
  const [A1, A2] = cfg.affiliates;
  const types = ((process.env.AFF_TYPES || 'absolute,regular,last').split(',').map((t) => t.trim()).filter((t) => ['absolute', 'regular', 'last'].includes(t))) as CookieType[];
  const EXPECT: Record<CookieType, number> = { absolute: 0, regular: 1, last: 1 }; // A1 -> A2 -> buy

  const ctx = new TestContext('regular');
  const base = FlowReporter.keep('base', () => generateAlphaNumericId(6));
  const projectName = FlowReporter.keep('projectName', () => generateProjectName('QA') + ` ${base} Affiliate Project`);
  const price = atLeastMinCharge(cfg.price || '1', 'INR', 'Affiliate product price'); // Stripe refuses tiny amounts
  const product: ProductConfig = { key: 'FE', productName: `QA ${base} Affiliate FE`, salesPageName: 'FE Sales', checkoutPageName: 'FE Checkout', price };
  ctx.customerEmail = FlowReporter.keep('customerEmail', () => generateCustomerEmail());
  const flow = new FlowReporter('Affiliate - complete flow', 9 + types.length, { Project: projectName, Product: product.productName, Vendor: cfg.vendor.email, Affiliates: `${A1.name}, ${A2.name}` });
  flow.bind(ctx as any);

  // ---- vendor account, own clean browser (your saved session is not touched)
  const vendor = await flow.step('Log in as the vendor (own browser)', () => loginFresh(browser, cfg.vendor));
  const page = vendor.page;
  const projects = new ProjectsPage(page, ctx), products = new ProductsPage(page, ctx), pages = new FunnelPage(page, ctx), builder = new FunnelBuilderPage(page, ctx);

  // AFF_PRODUCT_ID (card field "Use existing product ID"): skip project / pages / product, test on that product
  const reuseId = String(process.env.AFF_PRODUCT_ID || '').replace(/\D/g, '');
  let productId: string;
  if (reuseId) {
    productId = reuseId;
    product.productName = await flow.step(`Use existing product ${reuseId}`, async () => {
      await page.goto(`${APP_URL}/products/edit/${reuseId}?section=generalsettings`, { waitUntil: 'domcontentloaded' });
      const h = page.getByRole('navigation', { name: 'Sidebar' }).getByRole('heading', { level: 1 }).first();
      await h.waitFor({ state: 'visible', timeout: 30000 });
      const name = ((await h.innerText().catch(() => '')) || '').trim();
      expect(name, `Product ${reuseId} not found in the vendor account`).not.toBe('');
      console.log(`>>> CHECK ✅ Re-using product: ${name} (${reuseId}) - no new project / pages / product`);
      return name;
    });
    cfg.productId = productId; cfg.productName = product.productName; cfg.price = price;
  } else {
    // ---- the same steps as the single product flow
    await flow.step('Create the project', async () => { await projects.openProjects(); await projects.createProject(projectName); });
    await flow.step('Create the pages (FE Sales, FE Checkout, Thank You)', () =>
      pages.createPages(FunnelPage.FUNNEL_PAGES.filter((p) => p.name === 'FE Sales' || p.name === 'FE Checkout' || p.name === 'Thank You')));
    productId = await flow.step('Create the product and connect its pages', async () => {
      await products.openProducts();
      await products.createProduct(product.productName, product.price);
      await products.connectProductPages(product.productName, projectName, product.salesPageName, product.checkoutPageName);
      await openProductByName(page, product.productName);
      const id = (page.url().match(/products\/edit\/(\d+)/) || [])[1] || '';
      expect(id, `Could not read the ID of "${product.productName}"`).not.toBe('');
      return id;
    });
    cfg.productId = productId; cfg.productName = product.productName; cfg.price = price;
    await flow.step('Wire + publish FE Sales, publish checkout + Thank You', async () => {
      await builder.wireAndPublishSalesPage(product, { withNoThanks: false, blank: process.env.PAGE_MODE !== 'template' });
      await builder.publishAllCheckoutPages([product]);
      await builder.publishThankYouPage();
    });
  }

  // ---- affiliate on that product
  const v = new AffiliateVendor(page, cfg);
  await flow.step('Enable affiliate on the product (commission, options, buyers can promote)', async () => {
    await v.openProductAffiliates(); await v.setCommission(); await v.setOptions(types[0]); await v.setBuyersCanPromote(true); await v.next();
  });
  const signup = await flow.step('Affiliates -> Products -> Get signup URL', () => v.signupUrl());
  await flow.step(`${A1.name} and ${A2.name} sign up with that URL (separate browsers)`, async () => {
    for (const a of [A1, A2]) { const s = await loginFresh(browser, a); await new AffiliateUser(s.page, a).requestToPromote(signup); await s.ctx.close(); }
  });
  // AFF_SIGNUPS=auto (npm run affiliate:full-auto): no approve click - both must already be Approved
  const auto = AUTO_SIGNUPS();
  const links = await flow.step(auto ? 'Both affiliates are approved automatically, then copy each link (Manage -> product)' : 'Vendor approves both, then copies each link (Manage -> product)', async () => {
    const out: Record<string, string> = {};
    for (const a of [A1, A2]) { if (auto) await v.expectAutoApproved(a); else await v.approve(a); out[a.email] = await v.affiliateLink(a); }
    return out;
  });
  saveAffiliateLinks(links, { productId, productName: product.productName, signupUrl: signup });
  expect(links[A1.email] && links[A2.email], 'Both affiliate links are needed').toBeTruthy();

  // ---- a NEW customer browser per cookie type: A1 link -> A2 link -> buy -> who got the commission?
  const boards = await new AffiliateBoards(browser, cfg).open();
  for (const t of types) {
    await flow.step(`${t}: customer opens ${A1.name} -> ${A2.name} -> buys -> ${[A1, A2][EXPECT[t]].name} gets it`, async () => {
      await v.openProductAffiliates(); await v.setOptions(t);
      const buyer = { name: `${ME.firstName} ${t}`, email: generateCustomerEmail() };
      const { ctx: c } = await buyThroughLinks(browser, [links[A1.email], links[A2.email]], buyer); // brand-new browser, no cookies
      await c.close();
      await boards.verify(buyer.email, EXPECT[t], `${t} (A1 -> A2 -> buy)`);
    });
  }
  await boards.close();
  flow.completed({ Product: `${product.productName} (${productId})`, Tested: types.join(', ') });
  await vendor.ctx.close();
});
