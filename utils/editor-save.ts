import { Page } from '@playwright/test';
import { Logger } from './logger';

/**
 * Clicks the editor's "Save" button (next to Publish) and waits for the save to finish.
 * Called before every Publish, so all customisation (buttons, wiring, forms) is stored first.
 */
export async function saveEditorPage(page: Page, label = 'page'): Promise<void> {
  await waitForEditorReady(page, label); // the editor must have finished loading before Save / Publish
  const save = page.getByRole('button', { name: /^\s*Save\s*$/ }).first();
  if (!(await save.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false))) {
    Logger.warn('EDITOR', `No "Save" button found on ${label} - publishing without a separate save.`);
    return;
  }
  // wait until it can be clicked (it can be greyed out while the editor is still busy)
  const end = Date.now() + 10000;
  while (!(await save.isEnabled().catch(() => true)) && Date.now() < end) await page.waitForTimeout(400);
  await save.click();
  Logger.info('EDITOR', `💾 Saved ${label}`);
  // let the save finish: a "saved" message, the button busy -> ready again, or a short pause
  const toast = page.getByText(/saved|changes saved|successfully/i).first();
  await Promise.race([
    toast.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {}),
    page.waitForTimeout(6000),
  ]);
  const ready = Date.now() + 8000;
  while (!(await save.isEnabled().catch(() => true)) && Date.now() < ready) await page.waitForTimeout(400);
  await page.waitForTimeout(1500);
}

/**
 * Waits until the page editor has finished loading ("Loading Editor…" gone, the Publish button showing). The editor can
 * take well over a minute on a busy day; looking for Publish earlier made runs fail with "Publish button not found".
 */
export async function waitForEditorReady(page: Page, label = 'page', maxMs = 180000): Promise<boolean> {
  const loading = page.getByText(/Loading Editor/i).first();
  const publish = page.getByRole('button', { name: /^\s*Publish\b/ }).first();
  const start = Date.now();
  const end = start + maxMs;
  let logged = false;
  while (Date.now() < end) {
    const busy = await loading.isVisible().catch(() => false);
    if (!busy && (await publish.isVisible().catch(() => false))) return true;
    // no editor at all (no "Loading Editor", no Publish) after 45s: this is not an editor screen - don't sit here 3 min
    if (!busy && !logged && Date.now() - start > 45000) {
      Logger.warn('EDITOR', `No editor on screen for ${label} (no "Loading Editor", no Publish) - url ${page.url()}`);
      return false;
    }
    if (busy && !logged) { Logger.info('EDITOR', `Waiting for the editor of ${label} to finish loading...`); logged = true; }
    await page.waitForTimeout(1000);
  }
  Logger.warn('EDITOR', `The editor of ${label} was still loading after ${Math.round(maxMs / 1000)}s`);
  return false;
}

/**
 * After Publish: waits until "Publishing your page…" has gone (or the Publish button is usable again). Leaving the editor
 * while it was still publishing aborted the next page load ("net::ERR_ABORTED") and could leave the page unpublished.
 */
export async function waitForPublishDone(page: Page, label = 'page', maxMs = 180000): Promise<boolean> {
  const busy = page.getByText(/Publishing your page|Publishing\.\.\.|Publishing…/i).first();
  await page.waitForTimeout(1500);
  const end = Date.now() + maxMs;
  let logged = false;
  while (Date.now() < end) {
    if (!(await busy.isVisible().catch(() => false))) { await page.waitForTimeout(1500); if (!(await busy.isVisible().catch(() => false))) return true; }
    if (!logged) { Logger.info('EDITOR', `Waiting for ${label} to finish publishing...`); logged = true; }
    await page.waitForTimeout(1000);
  }
  Logger.warn('EDITOR', `${label} was still publishing after ${Math.round(maxMs / 1000)}s`);
  return false;
}

/**
 * page.goto that survives a page that is still busy: "net::ERR_ABORTED" (the previous page navigated / published at the
 * same moment) is retried up to 3 times; arriving at the URL anyway counts as success.
 */
export async function gotoSafely(page: Page, url: string, opts: { timeout?: number } = {}): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: opts.timeout ?? 120000 }); return; }
    catch (e) {
      const msg = String((e as Error).message || e);
      // the internet dropped for a moment: wait for it (up to ~2 min) instead of failing the whole flow
      if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_(RESET|CLOSED|REFUSED|TIMED_OUT)|ERR_TIMED_OUT/i.test(msg) && attempt < 8) {
        Logger.warn('NETWORK', `No connection (${msg.split('\n')[0].slice(0, 70)}) - trying ${url} again in 15s (${attempt}/7)`);
        await page.waitForTimeout(15000);
        continue;
      }
      if (!/ERR_ABORTED|frame was detached|interrupted by another navigation/i.test(msg) || attempt >= 3) throw e;
      await page.waitForTimeout(3000);
      if (page.url().split(/[?#]/)[0].replace(/\/$/, '') === url.split(/[?#]/)[0].replace(/\/$/, '')) return;
      Logger.info('EDITOR', `Page was busy (${msg.split('\n')[0].slice(0, 60)}) - opening ${url} again (${attempt}/3)`);
    }
  }
}
