import { Locator, Page } from '@playwright/test';
import { Logger } from '../utils/logger';
import { PopupHandler } from '../utils/popup-handler';
import { APP_URL } from '../utils/account-profile';
import { softFail } from '../utils/soft';

/** Names exactly as shown on the Apps page (app.flexifunnels.com/apps). */
export type AppName = 'FlexiProof' | 'Flexi Split Test' | 'FlexiViral' | 'Flexi Membership' | 'Flexi AI Marketing Agent' | 'Flexi AI Site Builder' | 'Flexi Website Cloner' | 'Flexi Cookie Consent' | 'Leads Navigator' | 'Timeline Domination' | 'Flexi Ticket';

/**
 * The app's card title on any account. White-label apps drop the "Flexi" brand ("Flexi Split Test" -> "Split Test",
 * "Flexi Membership" -> "Membership") and a few are renamed (FlexiProof -> "Social Proof").
 */
const APP_ALIASES: Partial<Record<AppName, string[]>> = {
  'FlexiProof': ['Social Proof'],
  'FlexiViral': ['Viral', 'Viral Campaigns?', 'Contests?', 'Giveaways?'],
  'Flexi AI Site Builder': ['AI Site Builder'],
  'Flexi AI Marketing Agent': ['AI Marketing Agent'],
  'Flexi Website Cloner': ['Website Cloner'],
  'Flexi Cookie Consent': ['Cookie Consent'],
  'Flexi Split Test': ['Split Test', 'Split Testing'],
  'Flexi Membership': ['Membership'],
  'Flexi Ticket': ['FlexiTickets', 'Flexi Tickets', 'FlexiTicket', 'Tickets', 'Helpdesk'],
};
export function appTitle(app: AppName): RegExp {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = [esc(app), esc(app.replace(/^Flexi\s*/i, '')), ...(APP_ALIASES[app] || [])];
  return new RegExp(`^\\s*(${[...new Set(names)].join('|')})\\s*$`, 'i');
}

/**
 * Shared "go to Apps and launch an app" step, used by the split test, FlexiProof and FlexiViral flows.
 * Opens /apps directly (works from anywhere, including the page editor), finds the app's card by its
 * title and clicks its Launch. Returns the page the app opened in (a new tab or the same tab).
 */
export class AppsPage {
  constructor(private page: Page) {}

  async openAppsList(): Promise<void> {
    await this.page.goto(`${APP_URL}/apps`, { waitUntil: 'domcontentloaded' });
    await PopupHandler.dismissKnownPopups(this.page);
    await this.page.getByText('All Apps').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    await this.page.waitForTimeout(1500);
    await PopupHandler.closeFreshChatNotifications(this.page);
  }

  private launchIn(card: Locator): Locator {
    return card.getByRole('link', { name: /launch/i }).or(card.getByRole('button', { name: /launch/i })).first();
  }

  /** The app's Launch button on the Apps page (by its FlexiFunnels or white-label name), or null when the account has no such app. */
  async findLaunch(app: AppName, timeout = 20000): Promise<Locator | null> {
    const card = this.page.locator('div')
      .filter({ has: this.page.getByText(appTitle(app)) })
      .filter({ has: this.page.getByRole('link', { name: /launch/i }).or(this.page.getByRole('button', { name: /launch/i })) })
      .last();
    const launch = this.launchIn(card);
    return (await launch.waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false)) ? launch : null;
  }

  async launchApp(app: AppName): Promise<Page> {
    await this.openAppsList();
    const launch = await this.findLaunch(app);
    if (!launch) {
      const shown = (await this.page.getByRole('heading').allInnerTexts().catch(() => [] as string[])).map((t) => t.trim()).filter((t) => t && !/^all apps$/i.test(t));
      throw new Error(`"${app}" is not on this account's Apps page${shown.length ? ` (apps here: ${shown.join(', ')})` : ''}.`);
    }
    const popup = this.page.context().waitForEvent('page', { timeout: 8000 }).catch(() => null);
    await launch.click();
    const opened = await popup;
    const appPage = opened || this.page;
    await appPage.waitForLoadState('domcontentloaded').catch(() => {});
    // apps open on a sign-in handoff (…/login?code=…) first; wait until it has moved on to the app itself
    const onHandoff = () => /\/login(\?|$)/.test(new URL(appPage.url()).pathname + new URL(appPage.url()).search);
    if (onHandoff()) {
      Logger.info('APPS', `"${app}": signing in (handoff)…`);
      const end = Date.now() + 45000;
      while (onHandoff() && Date.now() < end) await appPage.waitForTimeout(1000);
      if (onHandoff()) { // stuck: open the app's home page once
        const home = new URL(appPage.url()).origin + '/';
        Logger.warn('APPS', `"${app}" stayed on its sign-in page - opening ${home}`);
        await appPage.goto(home, { waitUntil: 'domcontentloaded' }).catch(softFail('AppsPage.ts:81 goto home, { waitUntil: "domcontentloaded" }'));
        await appPage.waitForTimeout(3000);
      }
      if (onHandoff()) {
        const { waitForManualStep } = await import('../utils/manual-assist');
        await waitForManualStep(appPage, `Sign in to ${app}`, `${app} is showing its sign-in page. Sign in there (or press Login), then press Continue.`, async () => !onHandoff());
      }
    }
    Logger.info('APPS', `"${app}" opened: ${appPage.url()}`);
    return appPage;
  }
}
