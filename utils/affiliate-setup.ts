import * as fs from 'fs';
import { atLeastMinCharge } from './min-charge';
import * as path from 'path';
import { Browser, BrowserContext, Page, expect } from '@playwright/test';
import { Logger } from './logger';
import { FlowReporter } from './flow-reporter';
import { TestContext } from './test-context';
import { generateAlphaNumericId, generateProjectName } from './test-data';
import { openProductByName } from './open-by-name';
import { AffiliateConfig, AFF_STATE, loadAffiliateLinks, saveAffiliateLinks } from './affiliate-config';
import { AffiliateVendor, AffiliateUser, CookieType, loginFresh } from '../pages/AffiliatePage';
import { ProjectsPage } from '../pages/ProjectsPage';
import { ProductsPage, ProductConfig } from '../pages/ProductsPage';
import { FunnelPage } from '../pages/FunnelPage';
import { FunnelBuilderPage } from '../pages/FunnelBuilderPage';

/**
 * A product ready for affiliate tests in the vendor account, with each affiliate approved and their link known.
 *  1. the product from Settings -> Affiliate testing (or AFF_PRODUCT_ID), when one is set;
 *  2. else the product an affiliate run built TODAY (state/affiliate-links.json), when both affiliates have a link;
 *  3. else a NEW one, built like the single product flow: project + FE Sales / FE Checkout / Thank You + product,
 *     wired and published (AFF_NEW=1 forces this).
 * Then the product's affiliate settings are set for this run (commission, how a sale is credited, cookie duration,
 * hard-coding expiry, repeat buyers) and any affiliate without a link signs up + is approved.
 */
export interface AffiliateReady { vendor: { ctx: BrowserContext; page: Page }; v: AffiliateVendor; links: Record<string, string>; built: boolean }

function stateToday(cfg: AffiliateConfig): { productId: string; productName: string; price?: string } | null {
  try {
    const s = JSON.parse(fs.readFileSync(AFF_STATE, 'utf8'));
    const today = new Date().toDateString();
    const fresh = s.at && new Date(s.at).toDateString() === today;
    const linked = cfg.affiliates.slice(0, 2).every((a) => s.links && s.links[a.email]);
    if (s.productId && fresh && linked && (!s.profile || s.profile === (process.env.FF_ACCOUNT || 'test'))) return { productId: String(s.productId), productName: String(s.productName || ''), price: s.price };
  } catch { /* no state yet */ }
  return null;
}

export async function ensureAffiliateProduct(browser: Browser, cfg: AffiliateConfig, flow: FlowReporter,
  opts: { cookie: CookieType; pastBuyersEarn?: boolean; affiliates?: number }): Promise<AffiliateReady> {
  const want = cfg.affiliates.slice(0, opts.affiliates ?? 2);
  const vendor = await flow.step('Log in as the vendor (own browser)', () => loginFresh(browser, cfg.vendor));
  const page = vendor.page;
  let built = false;

  if (!cfg.productId || process.env.AFF_NEW === '1') {
    const today = process.env.AFF_NEW === '1' ? null : stateToday(cfg);
    if (today) {
      cfg.productId = today.productId; cfg.productName = today.productName || cfg.productName; if (today.price) cfg.price = today.price;
      console.log(`>>> CHECK ✅ Re-using the affiliate product built today: ${cfg.productName} (${cfg.productId})`);
    } else {
      const ctx = new TestContext('regular');
      const base = FlowReporter.keep('affBase', () => generateAlphaNumericId(6));
      const projectName = FlowReporter.keep('affProject', () => generateProjectName('QA') + ` ${base} Affiliate Project`);
      const price = atLeastMinCharge(cfg.price || '1', 'INR', 'Affiliate product price'); // Stripe refuses tiny amounts
      const product: ProductConfig = { key: 'FE', productName: `QA ${base} Affiliate FE`, salesPageName: 'FE Sales', checkoutPageName: 'FE Checkout', price };
      flow.bind(ctx as any);
      const projects = new ProjectsPage(page, ctx), products = new ProductsPage(page, ctx), pages = new FunnelPage(page, ctx), builder = new FunnelBuilderPage(page, ctx);
      await flow.step('No affiliate product yet: create the project', async () => { await projects.openProjects(); await projects.createProject(projectName); });
      await flow.step('Create the pages (FE Sales, FE Checkout, Thank You)', () =>
        pages.createPages(FunnelPage.FUNNEL_PAGES.filter((p) => p.name === 'FE Sales' || p.name === 'FE Checkout' || p.name === 'Thank You')));
      const id = await flow.step('Create the product and connect its pages', async () => {
        await products.openProducts();
        await products.createProduct(product.productName, product.price);
        await products.connectProductPages(product.productName, projectName, product.salesPageName, product.checkoutPageName);
        await openProductByName(page, product.productName);
        const pid = (page.url().match(/products\/edit\/(\d+)/) || [])[1] || '';
        expect(pid, `Could not read the ID of "${product.productName}"`).not.toBe('');
        return pid;
      });
      await flow.step('Wire + publish FE Sales, publish checkout + Thank You', async () => {
        await builder.wireAndPublishSalesPage(product, { withNoThanks: false, blank: process.env.PAGE_MODE !== 'template' });
        await builder.publishAllCheckoutPages([product]);
        await builder.publishThankYouPage();
      });
      cfg.productId = id; cfg.productName = product.productName; cfg.price = price; built = true;
      // a new product: links of an older product are not valid for it
      fs.mkdirSync(path.dirname(AFF_STATE), { recursive: true });
      fs.writeFileSync(AFF_STATE, JSON.stringify({ productId: id, productName: product.productName, price, projectName, profile: process.env.FF_ACCOUNT || 'test', links: {}, at: Date.now() }, null, 2));
    }
  }

  const v = new AffiliateVendor(page, cfg);
  const pastBuyersEarn = opts.pastBuyersEarn ?? true;
  await flow.step(`Product affiliate settings: ${cfg.commission}${cfg.commissionType === 'fixed' ? ' fixed' : '%'}, ${opts.cookie}, cookie ${process.env.AFF_COOKIE_DURATION || cfg.cookieDuration}${opts.cookie !== 'last' ? `, hard coding ${process.env.AFF_HARDCODE_EXPIRY || cfg.hardCodingExpiry}` : ''}`, async () => {
    await v.openProductAffiliates();
    await v.setCommission();
    await v.setOptions(opts.cookie);
    await v.setBuyersCanPromote(!pastBuyersEarn); // repeat purchases must earn for the hard-coding checks
  });

  // links: only those collected for THIS product
  let links: Record<string, string> = {};
  try { const s = JSON.parse(fs.readFileSync(AFF_STATE, 'utf8')); if (String(s.productId) === String(cfg.productId)) links = loadAffiliateLinks(); } catch { /* none */ }
  const missing = want.filter((a) => !links[a.email]);
  if (missing.length) {
    const signup = await flow.step('Affiliates -> Products -> Get signup URL', () => v.signupUrl());
    await flow.step(`${missing.map((a) => a.name).join(' and ')} request to promote (own browsers)`, async () => {
      for (const a of missing) { const s = await loginFresh(browser, a); await new AffiliateUser(s.page, a).requestToPromote(signup); await s.ctx.close(); }
    });
    await flow.step('Vendor approves them for this product, then copies each link', async () => {
      for (const a of missing) { await v.approve(a); links[a.email] = await v.affiliateLink(a); }
    });
    saveAffiliateLinks(links, { productId: cfg.productId, productName: cfg.productName, price: cfg.price, signupUrl: signup, profile: process.env.FF_ACCOUNT || 'test' });
  }
  for (const a of want) console.log(`>>> CHECK ${links[a.email] ? '✅' : '❌'} ${a.name}: ${links[a.email] || 'no link'}`);
  expect(want.every((a) => links[a.email]), 'Every affiliate needs a link for this product').toBe(true);
  Logger.info('AFFILIATE', `Product ready: ${cfg.productName} (${cfg.productId})${built ? ' - built by this run' : ''}`);
  return { vendor, v, links, built };
}
