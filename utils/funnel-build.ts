import { Page, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { Logger } from './logger';
import { TestContext } from './test-context';
import { generateAlphaNumericId, generateProjectName } from './test-data';
import { keep } from './flow-reporter';
import { expectListed, expectPagesInProject } from './checks';
import { gotoSafely } from './editor-save';
import { openProjectByName } from './open-by-name';
import { ProjectsPage } from '../pages/ProjectsPage';
import { ProductsPage, ProductConfig } from '../pages/ProductsPage';
import { FunnelPage } from '../pages/FunnelPage';
import { FunnelBuilderPage } from '../pages/FunnelBuilderPage';

export type FunnelType = 'oneclick' | 'regular';

export interface BuiltFunnel {
  type: FunnelType;
  projectName: string;
  funnelName: string;
  feUrl: string;
  builtAt: string;
}

const stateFile = (type: FunnelType) => path.resolve(process.cwd(), 'state', `funnel-${type}.json`);

export function saveBuiltFunnel(f: BuiltFunnel) {
  fs.mkdirSync(path.dirname(stateFile(f.type)), { recursive: true });
  fs.writeFileSync(stateFile(f.type), JSON.stringify(f, null, 2));
}

/** The last funnel built for this type (lets you re-run one buyer path without rebuilding). */
export function loadBuiltFunnel(type: FunnelType): BuiltFunnel | null {
  try {
    return JSON.parse(fs.readFileSync(stateFile(type), 'utf8')) as BuiltFunnel;
  } catch {
    return null;
  }
}

const KEYS = ['FE', 'OTO1', 'DS1', 'OTO2', 'DS2'] as const;
/** How many steps buildFunnelProject adds to a FlowReporter (for its "STEP n/N" total). */
// project, pages, 5 products, funnel, 5 sales pages, 5 checkout order forms, Thank You, FE live check
export const BUILD_STEPS = 1 + 1 + KEYS.length + 1 + KEYS.length + KEYS.length + 1 + 1; // = 20

type StepRunner = { step<T>(title: string, fn: () => Promise<T>): Promise<T> };

/**
 * Project -> 11 blank pages -> FE, OTO1, DS1, OTO2, DS2 products (each connected to its sales + checkout page)
 * -> funnel tree (One-Click or Regular) -> every sales page wired (CTA -> funnel; No thanks on all but FE) and published
 * -> checkout pages + Thank You published -> FE live URL. Assumes the page is already logged in.
 *
 * With a `flow` (FlowReporter) every stage is its own visible step - checked, and resumable with RESUME=1 (the names are
 * kept, so a resumed build carries on in the same project). Without one the stages simply run one after another.
 */
export async function buildFunnelProject(page: Page, context: TestContext, type: FunnelType, flow?: StepRunner): Promise<BuiltFunnel> {
  const run: StepRunner = flow ?? { step: (_t, fn) => fn() };
  const label = type === 'oneclick' ? 'OneClick' : 'Regular';
  const base = keep(`funnelBase-${type}`, () => generateAlphaNumericId(6));
  const projectName = keep(`funnelProject-${type}`, () => generateProjectName('QA') + ` ${base} ${label} Project`);
  const funnelName = `QA ${base} ${label} Funnel`;
  context.projectName = projectName;

  const projects = new ProjectsPage(page, context);
  const productsPage = new ProductsPage(page, context);
  const funnelPage = new FunnelPage(page, context);
  const builder = new FunnelBuilderPage(page, context);
  const products: ProductConfig[] = KEYS.map((key) => ({
    key,
    productName: `QA ${base} ${key}`,
    salesPageName: `${key} Sales`,
    checkoutPageName: `${key} Checkout`,
    price: '100',
  }));
  const pageNames = FunnelPage.FUNNEL_PAGES.map((p) => p.name);
  /** into the project's page list (after a resume only its name / address is known) */
  const toProject = async () => {
    if (!context.projectUrl) await openProjectByName(page, context, projectName);
    else if (!page.url().startsWith(context.projectUrl)) await gotoSafely(page, context.projectUrl);
  };

  Logger.info('BUILD', `${label} funnel | Project "${projectName}" | Funnel "${funnelName}"`);
  const url = await run.step(`Create project "${projectName}"`, async () => {
    await projects.openProjects();
    await projects.createProject(projectName);
    expect(context.projectUrl, 'The new project must open on its own address').toMatch(/\/projects\/[^/?#]+/);
    return context.projectUrl;
  });
  if (url) context.projectUrl = url;

  await run.step(`Create the ${pageNames.length} pages (5 sales, 5 checkout, Thank You)`, async () => {
    await toProject();
    await funnelPage.createAllFunnelPages({ blankCheckouts: true }); // checkouts get the app's Order Form below
    await expectPagesInProject(page, context.projectUrl, pageNames);
    Logger.info('BUILD', `All ${pageNames.length} pages are in the project`);
  });

  for (const p of products) {
    await run.step(`Product ${p.key}: create "${p.productName}", connect "${p.salesPageName}" + "${p.checkoutPageName}"`, async () => {
      await productsPage.openProducts();
      await productsPage.createProduct(p.productName, p.price);
      await productsPage.connectProductPages(p.productName, projectName, p.salesPageName, p.checkoutPageName);
      await expectListed(page, '/products', [p.productName]);
    });
  }

  await run.step(`Create the ${label} funnel "${funnelName}" (FE -> OTO1 -> DS1 -> OTO2 -> DS2)`, async () => {
    await builder.createFunnel(funnelName, type === 'oneclick', products);
    await expectListed(page, '/funnels', [funnelName]);
  });

  for (const p of products) {
    await run.step(`Wire + publish "${p.salesPageName}" (CTA${p.key === 'FE' ? '' : ' + No thanks'} -> funnel)`, () =>
      builder.wireAndPublishSalesPage(p, { funnelName, withNoThanks: p.key !== 'FE', blank: process.env.PAGE_MODE !== 'template' }));
  }

  // each checkout: the app's own "Order Form" element (buyer details + the product's price + its payment gateway),
  // saved and published. A gallery checkout template can be only a lead form with no payment section at all.
  for (const p of products) {
    await run.step(`Checkout "${p.checkoutPageName}": add the Order Form (details + payment), save + publish`, () =>
      builder.buildCheckoutForm(p.checkoutPageName, { double: false, coupon: false }));
  }
  await run.step('Publish the Thank You page', () => builder.publishThankYouPage());

  const feUrl = await run.step('Open the FE sales page live and check it', async () => {
    await toProject();
    const live = await builder.openPublishedUrl('FE Sales');
    const liveUrl = live.url();
    const cta = await live.getByRole('link', { name: /click here to get access/i }).first()
      .waitFor({ state: 'visible', timeout: 30000 }).then(() => true).catch(() => false);
    await live.close().catch(() => {});
    expect(liveUrl, 'The FE sales page must have a live address').toMatch(/^https?:\/\//);
    expect(cta, `The live FE page (${liveUrl}) must show its "Click Here to Get Access" button`).toBe(true);
    return liveUrl;
  });

  const built: BuiltFunnel = { type, projectName, funnelName, feUrl, builtAt: new Date().toISOString() };
  saveBuiltFunnel(built);
  Logger.info('BUILD', `${label} funnel ready. FE live URL: ${feUrl}`);
  return built;
}
