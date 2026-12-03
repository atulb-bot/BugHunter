import { Browser, BrowserContext, Locator, Page, expect, chromium, firefox } from '@playwright/test';
import { seen } from '../utils/wait';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { TestContext } from '../utils/test-context';
import { Helpers } from '../utils/helpers';
import { waitForManualStep } from '../utils/manual-assist';
import { APP_URL, isAppUrl } from '../utils/account-profile';
import { AppsPage } from './AppsPage';
import { softFail } from '../utils/soft';

export interface CampaignConfig {
  name: string;          // e.g. "Split Test Abc123"
  project: string;       // project that holds both pages
  controlPage: string;   // Original
  variantPage: string;   // Variant
  notes?: string;        // e.g. "V2"
}

/**
 * Split test app (from the recording):
 *   Apps -> Launch (split test app) -> New Campaign -> name -> project -> control page -> Create & continue
 *   -> variant: project -> page -> notes -> Next -> Equal distribution -> Next -> Manual winner -> Next
 *   -> Launch Campaign -> Visit (the split URL)
 */
export class SplitTestPage {
  constructor(private page: Page, private context: TestContext) {}

  private visible(l: Locator, ms: number) { return seen(l, ms); } // the shared bounded check (utils/wait.ts)

  /** Apps -> Launch the split test app (same tab or a new one). Returns the app's page. */
  async openSplitTestApp(): Promise<Page> {
    // Go straight to the Apps page (the editor has no top menu, so clicking an "Apps" link there can hang)
    await this.page.goto(`${APP_URL}/apps`, { waitUntil: 'domcontentloaded' });
    await PopupHandler.dismissKnownPopups(this.page);
    await this.page.getByText('All Apps').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    await this.page.waitForTimeout(1500);
    await PopupHandler.closeFreshChatNotifications(this.page);

    // The split test card ("Flexi Split Test", or "Split Test" on a white-label app), then its Launch (link or button)
    const launch = await new AppsPage(this.page).findLaunch('Flexi Split Test', 20000);
    let app = this.page;
    if (launch) {
      const popup = this.page.context().waitForEvent('page', { timeout: 8000 }).catch(() => null);
      await launch.click();
      app = (await popup) || this.page;
      await app.waitForLoadState('domcontentloaded').catch(() => {});
    } else {
      // no card: the split test app also lives at <app>/split-test (white-label apps open it there)
      Logger.warn('SPLIT', `No split test card on the Apps page - opening ${APP_URL}/split-test`);
      await this.page.goto(`${APP_URL}/split-test`, { waitUntil: 'domcontentloaded' }).catch(softFail('SplitTestPage.ts:52 goto "${APP_URL}/split-test", { waitUntil: "d'));
    }
    const newCampaign = app.getByRole('button', { name: 'New Campaign' });
    if (!(await this.visible(newCampaign, 40000))) {
      const ok = await waitForManualStep(app, 'Open the split test app', 'The split test app did not open. Open it from Apps (Split Test -> Launch) so "New Campaign" shows, then press Continue.', async () => newCampaign.isVisible());
      if (!ok) throw new Error('The split test app did not open ("New Campaign" not shown).');
    }
    Logger.info('SPLIT', `Split test app open: ${app.url()}`);
    this.page = app;
    return app;
  }

  /**
   * The app's own dropdowns ("Select a project" / "Select a control page" / "Select a page"):
   * open it, then pick the entry whose text is exactly `value` (not just "contains").
   */
  private async pick(placeholder: RegExp, value: string, which: 'first' | 'last' = 'last') {
    // only dropdowns on the screen now (earlier screens can still be in the page, hidden)
    const triggers = this.page.locator('div').filter({ hasText: placeholder }).filter({ visible: true });
    await triggers.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    const n = await triggers.count();
    if (!n) {
      const ok = await waitForManualStep(this.page, `Choose "${value}"`, `Open the "${placeholder.source.replace(/[\^$\\]/g, '')}" dropdown and choose "${value}".`);
      if (!ok) throw new Error(`The "${placeholder.source}" dropdown was not found.`);
      return;
    }
    const trigger = which === 'last' ? triggers.nth(n - 1) : triggers.first();
    await trigger.click({ timeout: 10000 });
    await this.page.waitForTimeout(800);
    const panel = this.page.locator('.absolute.z-\\[60\\]').filter({ visible: true }).last();
    await panel.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    const search = panel.getByRole('textbox').first();
    if (await search.isVisible().catch(() => false)) { await search.fill(value); await this.page.waitForTimeout(800); }
    // exact text first; otherwise the shortest entry containing it (so "FE Sales" never picks "FE Sales Variant")
    const esc = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exact = panel.getByText(new RegExp(`^\\s*${esc}\\s*$`, 'i')).first();
    if (await this.visible(exact, 6000)) { await exact.click({ timeout: 10000 }); }
    else {
      const items = panel.getByText(new RegExp(esc, 'i'));
      const count = await items.count();
      let best = -1, bestLen = 1e9;
      for (let i = 0; i < count; i++) { const t = ((await items.nth(i).innerText().catch(() => '')) || '').trim(); if (t && t.length < bestLen) { best = i; bestLen = t.length; } }
      if (best < 0) {
        const ok = await waitForManualStep(this.page, `Choose "${value}"`, `In the split test form, open the dropdown and choose "${value}".`);
        if (!ok) throw new Error(`"${value}" is not in the dropdown.`);
        return;
      }
      await items.nth(best).click({ timeout: 10000 });
    }
    await this.page.waitForTimeout(800);
    Logger.info('SPLIT', `Chose "${value}"`);
  }

  async createCampaign(c: CampaignConfig): Promise<Page> {
    const p = this.page;
    await p.getByRole('button', { name: 'New Campaign' }).click();
    const name = p.getByRole('textbox', { name: 'e.g. Homepage Hero Test' });
    await expect(name).toBeVisible({ timeout: 15000 });
    await name.fill(c.name);

    // 1. control (Original)
    await this.pick(/^Select a project$/, c.project);
    await this.pick(/^Select a control page$/, c.controlPage);
    await PopupHandler.closeFreshChatNotifications(p);
    await p.getByRole('button', { name: 'Create & continue' }).click();
    await p.waitForTimeout(2500);
    Logger.info('SPLIT', `Campaign "${c.name}": control page "${c.controlPage}"`);

    // 2. variant
    await this.pick(/^Select a project$/, c.project);
    await this.pick(/^Select a page$/, c.variantPage);
    const notes = p.getByRole('textbox', { name: 'Add notes…' });
    if (await this.visible(notes, 5000)) await notes.fill(c.notes ?? 'V2');
    // confirm the variant row with its green ✓ (ACTION column) - Next stays disabled until then
    await this.saveVariantRow(c.variantPage);
    // the Equal choice can be a button, a radio or a plain label
    const equal = p.getByRole('button', { name: /Equal/i })
      .or(p.getByRole('radio', { name: /Equal/i }))
      .or(p.getByText(/^\s*Equal( distribution| split)?\b/i)).first();
    await this.next('variant', equal, `Add "${c.variantPage}" as the variant, then press Next.`);
    Logger.info('SPLIT', `Variant page "${c.variantPage}" added`);

    // 3. distribution: equal (skip the click when it is already selected)
    const radio = p.getByRole('radio', { name: /Equal/i }).first();
    const alreadyOn = await radio.isChecked({ timeout: 2000 }).catch(() => false)
      || /\b(selected|active|checked)\b|ring-|border-(green|emerald|primary)/.test((await equal.getAttribute('class').catch(() => '')) || '')
      || (await equal.getAttribute('aria-pressed').catch(() => null)) === 'true';
    if (alreadyOn) Logger.info('SPLIT', 'Equal distribution already selected');
    else await equal.click({ timeout: 15000 });
    await this.next('distribution', p.getByText(/Declare a winner|You pick the winner/i).first(), 'Choose Equal distribution, then press Next.');

    // 4. winner: manual
    await p.getByText(/ManualYou pick the winner|You pick the winner/i).first().click();
    await this.next('winner', p.getByRole('button', { name: 'Launch Campaign' }), 'Choose Manual (you pick the winner), then press Next.');

    // 5. launch
    await p.getByRole('button', { name: 'Launch Campaign' }).click();
    const visit = p.getByRole('button', { name: 'Visit' }).first();
    if (!(await this.visible(visit, 30000))) {
      await Helpers.captureDiagnosticScreenshot(p, 'split-launch');
      throw new Error('The campaign did not show a "Visit" button after Launch Campaign.');
    }
    Logger.info('SPLIT', `✅ Campaign "${c.name}" launched`);
    this.campaignPage = p;
    const live = await this.visit();
    return live;
  }

  /**
   * Split tools usually keep automated browsers (bots) out of the split: they always get the Original.
   * These remove the automation markers so a split visit looks like a normal visitor.
   */
  static readonly HUMAN_ARGS = ['--disable-blink-features=AutomationControlled'];
  static async humanize(ctx: BrowserContext) {
    await ctx.addInitScript(() => {
      try { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => undefined }); } catch {}
      try { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }); } catch {}
    }).catch(() => {});
  }

  /** The campaign's page in the split test app (where its "Visit" button is). */
  campaignPage: Page | null = null;
  /** The Visit link itself - the split URL, before FlexiFunnels redirects to Original / Variant. */
  splitUrl = '';

  /**
   * Clicks the campaign's "Visit" (always used to open the split page in this browser) and returns the page.
   * Records the first address Visit opens as the split URL (so another browser can open exactly that link).
   */
  async visit(): Promise<Page> {
    const p = this.campaignPage || this.page;
    await SplitTestPage.humanize(p.context()); // the page Visit opens should not look automated
    await p.bringToFront().catch(() => {});
    const btn = p.getByRole('button', { name: 'Visit' }).or(p.getByRole('link', { name: 'Visit' })).first();
    await btn.waitFor({ state: 'visible', timeout: 20000 });
    const href = await btn.getAttribute('href').catch(() => null);
    const firstNav: string[] = [];
    const onReq = (r: import('@playwright/test').Request) => { if (r.isNavigationRequest() && !r.redirectedFrom() && /^https?:/.test(r.url())) firstNav.push(r.url()); };
    p.context().on('request', onReq);
    const popup = p.waitForEvent('popup', { timeout: 30000 });
    await btn.click();
    const live = await popup;
    await live.waitForLoadState('domcontentloaded').catch(() => {});
    p.context().off('request', onReq);
    const entry = (href && /^https?:/.test(href) ? href : '') || firstNav.find((u) => !isAppUrl(u)) || firstNav[0] || live.url();
    if (!this.splitUrl) this.splitUrl = entry;
    Logger.info('SPLIT', `Visit -> split link ${this.splitUrl}${live.url() !== this.splitUrl ? ` (served: ${live.url()})` : ''}`);
    return live;
  }

  /**
   * Another, DIFFERENT browser for the next visitor: Edge -> Chrome, Chrome/Chromium -> Edge, then the
   * other installed ones (Chrome, Edge, Playwright's Chromium, Firefox). Returns null when none can start.
   * Overridable (e.g. for tests): splitTest.otherBrowser = async (i, current) => ...
   */
  otherBrowser = async (i: number, current: string): Promise<{ browser: Browser; name: string } | null> => {
    const headless = process.env.HEADLESS === '1';
    // started WITHOUT the automation switch, so the split treats it like a normal visitor
    const human = { headless, args: SplitTestPage.HUMAN_ARGS, ignoreDefaultArgs: ['--enable-automation'] };
    const order: { name: string; launch: () => Promise<Browser> }[] = [
      { name: 'Google Chrome', launch: () => chromium.launch({ channel: 'chrome', ...human }) },
      { name: 'Microsoft Edge', launch: () => chromium.launch({ channel: 'msedge', ...human }) },
      { name: 'Chromium', launch: () => chromium.launch(human) },
      { name: 'Firefox', launch: () => firefox.launch({ headless }) },
    ].filter((b) => b.name !== current) as any;
    if (current !== 'Microsoft Edge') order.sort((x, y) => (x.name === 'Microsoft Edge' ? -1 : y.name === 'Microsoft Edge' ? 1 : 0)); // Chrome / Chromium -> Edge first
    for (let k = 0; k < order.length; k++) {
      const b = order[(i + k) % order.length];
      try { const browser = await b.launch(); return { browser, name: b.name }; } catch { /* not installed - try the next */ }
    }
    return null;
  };

  /**
   * The wizard's own Next button, found by its visible text. A role/name lookup can also hit the icon-only
   * arrows of the promo banner at the top of the app (aria "Next"), which never move the wizard on.
   */
  private wizardNext(): Locator {
    return this.page.getByRole('button').filter({ hasText: /^\s*Next\s*$/ }).filter({ visible: true }).last();
  }

  /** Next is usable (not greyed out). */
  private async nextEnabled(): Promise<boolean> {
    const next = this.wizardNext();
    if (!(await next.isVisible().catch(() => false))) return false;
    if (!(await next.isEnabled().catch(() => false))) return false;
    const aria = await next.getAttribute('aria-disabled').catch(() => null);
    const cls = (await next.getAttribute('class').catch(() => '')) || '';
    return aria !== 'true' && !/\b(disabled|opacity-50|cursor-not-allowed|pointer-events-none)\b/.test(cls);
  }

  /**
   * The variant row (the one with the notes box) has a green ✓ and a trash icon in its ACTION column.
   * Clicks the ✓ and checks the row was saved: Next becomes usable, or the row turns into a saved row
   * (with "Visit Page", like the control row). Falls back to the recorded clicks, then asks you.
   */
  private async saveVariantRow(variantPage: string): Promise<void> {
    const p = this.page;
    const visitBefore = await p.getByText(/visit page/i).count().catch(() => 0);
    const saved = async () => (await this.nextEnabled()) || (await p.getByText(/visit page/i).count().catch(() => 0)) > visitBefore;

    const notes = p.getByRole('textbox', { name: 'Add notes…' }).first();
    const row = p.locator('div').filter({ has: notes }).filter({ has: p.locator('button') }).last();
    const iconButtons = row.locator('button').filter({ hasText: /^\s*$/ });
    const n = await iconButtons.count().catch(() => 0);
    // prefer a green button (the ✓); otherwise the first icon-only button (the trash comes after it)
    let tick = -1;
    for (let i = 0; i < n; i++) {
      const green = await iconButtons.nth(i).evaluate((b) => {
        const cls = (b.getAttribute('class') || '') + ' ' + (b.querySelector('svg')?.getAttribute('class') || '');
        if (/green|emerald|success|teal|check/i.test(cls)) return true;
        const m = getComputedStyle(b).backgroundColor.match(/\d+/g);
        return !!m && +m[1] > 140 && +m[1] > +m[0] + 40 && +m[1] > +m[2] + 20; // clearly green
      }).catch(() => false);
      if (green) { tick = i; break; }
    }
    if (tick < 0 && n) tick = 0;
    if (tick >= 0) {
      await iconButtons.nth(tick).click({ timeout: 8000 }).catch(softFail('SplitTestPage.ts:254 click { timeout: 8000 }'));
      await p.waitForTimeout(1500);
      if (await saved()) { Logger.info('SPLIT', `✅ Variant row saved (✓) - "${variantPage}"`); return; }
    }
    // fallback: the clicks from the recording
    const col = p.locator('div:nth-child(3) > .col-span-1').first();
    if (await col.isVisible().catch(() => false)) await col.click({ timeout: 5000 }).catch(softFail('SplitTestPage.ts:260 click { timeout: 5000 }'));
    const add = p.getByRole('button').filter({ hasText: /^$/ }).nth(4);
    if (await add.isVisible().catch(() => false)) await add.click({ timeout: 5000 }).catch(softFail('SplitTestPage.ts:262 click { timeout: 5000 }'));
    await p.waitForTimeout(1500);
    if (await saved()) { Logger.info('SPLIT', `✅ Variant row saved - "${variantPage}"`); return; }
    const ok = await waitForManualStep(p, 'Save the variant row', `Click the green ✓ on the "${variantPage}" variant row (ACTION column), so Next becomes usable.`, saved);
    if (!ok) throw new Error('The variant row was not saved (green ✓), so Next stayed disabled.');
  }

  /** Next -> wait for the following screen; asks you to do it by hand if it does not come. */
  private async next(stage: string, nextScreen: Locator, howTo: string) {
    const btn = this.wizardNext();
    const end = Date.now() + 10000;
    while (!(await this.nextEnabled()) && Date.now() < end) await this.page.waitForTimeout(500);
    if (await this.visible(btn, 5000)) await btn.click({ timeout: 8000 }).catch(softFail('SplitTestPage.ts:274 click { timeout: 8000 }'));
    if (await this.visible(nextScreen, 15000)) return;
    const ok = await waitForManualStep(this.page, `Split test: ${stage} step`, howTo, () => nextScreen.isVisible());
    if (!ok) throw new Error(`Split test: could not get past the ${stage} step.`);
  }

  /**
   * Split URL, both versions - in the order that makes FlexiFunnels serve the Variant:
   *  1. complete the purchase (or sign-up) on the first sales page (window 1, normally the Original);
   *  2. open the same sales page again in that window;
   *  3. open a DIFFERENT browser window with the same link - the other version (Variant) comes there;
   *  4. complete the purchase there too.
   * If a new window shows a version that is already done, it stays open and another new window is tried
   * (up to `maxVisits`). Only those extra windows are closed at the end.
   */
  async completeOnBothVersions(browser: Browser, url: string, first: Page, isVariant: (p: Page) => Promise<boolean>,
    action: (p: Page, version: 'Original' | 'Variant') => Promise<string>, maxVisits = 12) {
    type V = 'Original' | 'Variant';
    const link = this.splitUrl || url;
    const classify = async (p: Page, patient = false): Promise<V> => {
      await p.waitForLoadState('domcontentloaded').catch(() => {});
      await p.waitForLoadState('networkidle', { timeout: patient ? 15000 : 6000 }).catch(() => {});
      // the split script on the page can record the visit first and switch to the Variant a few seconds later
      const end = Date.now() + (patient ? 15000 : 3000);
      while (Date.now() < end) { if (await isVariant(p).catch(() => false)) return 'Variant'; await p.waitForTimeout(1000); }
      if (patient) { // one refresh, like a person would, then watch again
        await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
        await p.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        const end2 = Date.now() + 10000;
        while (Date.now() < end2) { if (await isVariant(p).catch(() => false)) return 'Variant'; await p.waitForTimeout(1000); }
      }
      return (await isVariant(p).catch(() => false)) ? 'Variant' : 'Original';
    };
    const ua = await first.evaluate(() => navigator.userAgent).catch(() => '');
    const current = /Edg\//.test(ua) ? 'Microsoft Edge' : /Firefox\//.test(ua) ? 'Firefox' : 'Chromium'; // Chrome and Chromium look the same; both go to Edge next
    const done: Partial<Record<V, { result: string; visit: number }>> = {};
    const others: { browser: Browser; ctx: BrowserContext; used: boolean }[] = [];
    let visits = 1;

    // 1. the page Visit opened (this browser): complete the purchase there first
    const v1 = await classify(first);
    Logger.info('SPLIT', `Visit 1 (${current}): ${v1} - completing the purchase here first`);
    done[v1] = { result: await action(first, v1), visit: 1 };
    Logger.info('SPLIT', `✅ ${v1} done (visit 1)`);
    // 2. open the same page again with the campaign's Visit button
    if (this.campaignPage) { await this.visit().catch(() => null); }
    else await first.goto(link, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(softFail('SplitTestPage.ts:320 goto link, { waitUntil: "domcontentloaded", t'));
    visits++;
    Logger.info('SPLIT', `Visit ${visits}: opened the split page again with Visit (${current})`);

    // 3. a DIFFERENT browser opens the same Visit link, until the other version comes
    const manualOnly = process.env.SPLIT_MANUAL_VARIANT === '1';
    const autoTries = manualOnly ? 0 : Math.max(1, Math.min(maxVisits, Number(process.env.SPLIT_AUTO_TRIES || 4)));
    for (let i = 0; !(done.Original && done.Variant) && i < autoTries; i++) {
      const ob = await this.otherBrowser(i, current);
      if (!ob) throw new Error('No other browser could be started for the next visitor (install Google Chrome or Microsoft Edge, or run: npx playwright install chromium).');
      const ctx = await ob.browser.newContext({ viewport: { width: 1440, height: 900 } });
      await SplitTestPage.humanize(ctx);
      const p = await ctx.newPage();
      others.push({ browser: ob.browser, ctx, used: false });
      await p.goto(link, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(softFail('SplitTestPage.ts:334 goto link, { waitUntil: "domcontentloaded", t'));
      visits++;
      const v = await classify(p, true);
      if (done[v]) { Logger.info('SPLIT', `Visit ${visits} (${ob.name}): ${v} again - keeping it open, trying another browser`); continue; }
      // 4. complete the purchase there too
      Logger.info('SPLIT', `Visit ${visits} (${ob.name}): ${v} - completing the purchase`);
      others[others.length - 1].used = true;
      done[v] = { result: await action(p, v), visit: visits };
      Logger.info('SPLIT', `✅ ${v} done (visit ${visits}, ${ob.name})`);
    }
    for (const o of others) if (!o.used) await o.browser.close().catch(() => {});
    // 4. still missing? the visitor you open by hand - exactly what works manually
    if (!done.Original || !done.Variant) {
      const missing: V = !done.Original ? 'Original' : 'Variant';
      Logger.warn('SPLIT', `${missing} not served to the automated browsers - asking you to open the link in your own browser`);
      const ok = await waitForManualStep(first, `Open the split link in your own browser and complete the ${missing} purchase`,
        `Copy this link into a browser you open yourself (Edge or Chrome): ${link}  -  the ${missing} page appears there. Complete the purchase / sign-up to the Thank You page, then press "I've done it - continue".`,
        undefined, Math.max(Number(process.env.MANUAL_WAIT_MIN || 0), 15));
      if (ok) { visits++; done[missing] = { result: `completed by hand in your own browser (${link})`, visit: visits }; Logger.info('SPLIT', `✅ ${missing} done by hand (visit ${visits})`); }
    }
    if (!done.Original || !done.Variant) {
      const missing = !done.Original ? 'Original' : 'Variant';
      throw new Error(`The ${missing} page was never served in ${visits} visits of ${link} (other browsers tried) - check the campaign's traffic split.`);
    }
    return { original: done.Original, variant: done.Variant, visits };
  }

  /**
   * Opens the split URL in several fresh browsers and counts which page was served
   * (told apart by their headlines). Logs the counts; warns if only one version showed up.
   */
  async checkBothVersions(browser: Browser, url: string, isVariant: (p: Page) => Promise<boolean>, visits = 6) {
    const seen = { original: 0, variant: 0 };
    for (let i = 0; i < visits; i++) {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      try {
        await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await p.waitForTimeout(2500);
        (await isVariant(p)) ? seen.variant++ : seen.original++;
      } catch { /* a slow visit is skipped */ } finally { await ctx.close().catch(() => {}); }
    }
    Logger.info('SPLIT', `Split URL opened ${visits}x in fresh browsers: Original ${seen.original}, Variant ${seen.variant}`);
    if (!seen.original && !seen.variant) Logger.warn('SPLIT', 'None of the extra visits loaded the split URL - the version check was skipped.');
    else if (!seen.original || !seen.variant) Logger.warn('SPLIT', 'Only one version was served in these visits - with 50/50 traffic this can happen by chance; check the campaign if it keeps happening.');
    return seen;
  }
}
