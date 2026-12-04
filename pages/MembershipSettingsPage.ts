import { Page, Locator } from '@playwright/test';
import { MEMBERSHIP_SELECTORS } from '../config/selectors';
import { Logger } from '../utils/logger';
import { seen } from '../utils/wait';
import { QuizQuestion } from '../utils/ai-prompts';
import * as fs from 'fs';
import * as path from 'path';
import { softFail } from '../utils/soft';

const LAST_TEMPLATE = path.resolve(process.cwd(), 'state', 'last-membership-template.txt');
const escRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Membership project -> Settings (top right). The menu has 4 groups, each with its own items:
 *   General            -> Templates (layout), identity, links
 *   Engagement         -> Certificate, Gamification (points / levels / badges / rewards), Quiz / Test, Live Mock Test
 *   Marketing          -> Banners & popups
 *   Access & Advanced  -> Security, Membership Menus
 * Built from the recorded flows. Every wait has a time limit; a missing screen throws with a clear message.
 */
export type SettingsGroup = 'General' | 'Engagement' | 'Marketing' | 'Access & Advanced';

const GROUP_BTN: Record<SettingsGroup, RegExp> = {
  General: /^\s*General\b/i,
  Engagement: /^\s*Engagement\b/i,
  Marketing: /^\s*Marketing\b/i,
  'Access & Advanced': /^\s*Access & Advanced\b/i,
};

export class MembershipSettingsPage {
  constructor(private readonly tab: Page) {}

  /** The page's own "Settings" button (open() closes any dialog first, so the quiz dialog's "Settings" is not on screen). */
  private settingsBtn(): Locator {
    return this.tab.getByRole('button', { name: /^\s*Settings\s*$/ }).first();
  }

  /** Settings -> (group) -> item. The item is clicked straight away when the menu already shows it. */
  async open(group: SettingsGroup, item: RegExp, what: string) {
    const t = this.tab;
    await this.close();
    // the menu can still be open from an earlier step (Escape does not close it): clicking Settings again would shut it
    if ((await this.settingsBtn().getAttribute('aria-expanded', { timeout: 5000 }).catch(() => null)) !== 'true') await this.settingsBtn().click({ timeout: 15000 });
    const target = t.getByRole('button', { name: item }).first();
    if (!(await seen(target, 2000))) {
      const g = t.getByRole('button', { name: GROUP_BTN[group] }).first();
      if (!(await seen(g, 8000))) throw new Error(`Settings menu: "${group}" not found.`);
      // the group's own sub-menu opens on hover: a real mouse move onto it, then a click, then the right arrow key
      const box = await g.boundingBox().catch(() => null);
      if (box) { await t.mouse.move(box.x + 10, box.y + box.height / 2); await t.mouse.move(box.x + box.width - 12, box.y + box.height / 2, { steps: 5 }); }
      else await g.hover().catch(() => {});
      if (!(await seen(target, 2500))) { await g.click({ timeout: 8000 }).catch(softFail('MembershipSettingsPage.ts:51 click { timeout: 8000 }')); }
      if (!(await seen(target, 2500))) { await g.focus().catch(() => {}); await t.keyboard.press('ArrowRight').catch(() => {}); }
      if (!(await seen(target, 6000))) {
        // log what the open menu does show, so a renamed / missing entry is visible in the run log
        const names = (await t.getByRole('button').filter({ visible: true }).allInnerTexts().catch(() => [] as string[]))
          .map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s && s.length <= 40);
        Logger.warn('SETTINGS', `${group} menu: "${what}" not found. Visible buttons: ${[...new Set(names)].slice(0, 40).join(' | ') || '(none)'}`);
        throw new Error(`Settings -> ${group}: "${what}" did not show (its sub-menu did not open).`);
      }
    }
    await target.click({ timeout: 8000 });
    Logger.info('SETTINGS', `Opened ${group} -> ${what}`);
    await t.waitForTimeout(1500);
  }

  /**
   * A visible modal: a role="dialog", or a plain full-screen backdrop div ("fixed inset-0" - the template picker is one,
   * with no dialog role). Returns the pop-up's own box (the backdrop's inner panel) or null.
   */
  private async openModal(): Promise<Locator | null> {
    const t = this.tab;
    const dlg = t.getByRole('dialog').filter({ visible: true }).last();
    if (await dlg.isVisible().catch(() => false)) return dlg;
    const backdrop = t.locator('div.fixed.inset-0[class*="bg-"]').filter({ visible: true }).filter({ has: t.locator('button') }).last();
    if (!(await backdrop.isVisible().catch(() => false))) return null;
    const inner = backdrop.locator(':scope > div').filter({ visible: true }).first();
    return (await inner.isVisible().catch(() => false)) ? inner : backdrop;
  }

  /** Closes an open settings panel / pop-up, if any: named Close -> close-labelled button -> the icon "x" at its top-right -> click outside -> Escape. */
  async close() {
    const t = this.tab;
    for (let round = 0; round < 3; round++) {
      // 1. a named close button
      for (const name of [/^\s*Close settings\s*$/i, /^\s*Close mock test manager\s*$/i, /^\s*Close\s*$/i]) {
        const b = t.getByRole('button', { name }).filter({ visible: true }).first();
        if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 5000 }).catch(softFail('MembershipSettingsPage.ts:81 click { timeout: 5000 }')); await t.waitForTimeout(800); }
      }
      if (!(await this.panelOpen())) return;
      const box = await this.openModal();
      if (box) {
        // 2. a close-labelled button, else the icon-only button nearest the pop-up's top-right corner (the template pop-up's "x")
        const xByLabel = box.locator('button[aria-label*="close" i], button[title*="close" i]').filter({ visible: true }).first();
        if (await xByLabel.isVisible().catch(() => false)) await xByLabel.click({ timeout: 5000 }).catch(softFail('MembershipSettingsPage.ts:88 click { timeout: 5000 }'));
        else {
          const r = await box.boundingBox().catch(() => null);
          const icons = box.locator('button').filter({ visible: true }).filter({ hasNotText: /\S/ });
          const n = Math.min(await icons.count().catch(() => 0), 15);
          let best: { i: number; d: number } | null = null;
          for (let i = 0; i < n && r; i++) {
            const b = await icons.nth(i).boundingBox().catch(() => null);
            if (!b) continue;
            const d = Math.hypot(r.x + r.width - (b.x + b.width), b.y - r.y);
            if (!best || d < best.d) best = { i, d };
          }
          if (best && best.d < 160) await icons.nth(best.i).click({ timeout: 5000 }).catch(softFail('MembershipSettingsPage.ts:100 click { timeout: 5000 }'));
        }
        await t.waitForTimeout(800);
        if (!(await this.panelOpen())) return;
        // 3. click the dark backdrop outside the pop-up (top-left corner of the screen)
        await t.mouse.click(8, 8).catch(softFail('MembershipSettingsPage.ts:105 click 8, 8'));
        await t.waitForTimeout(800);
        if (!(await this.panelOpen())) return;
      }
      // 4. Escape
      await t.keyboard.press('Escape').catch(() => {});
      await t.waitForTimeout(800);
      if (!(await this.panelOpen())) return;
    }
    Logger.warn('SETTINGS', 'A settings pop-up could not be closed');
  }

  /** Is a settings pop-up still open (a dialog, a full-screen backdrop, or the template picker's "Apply template")? */
  private async panelOpen(): Promise<boolean> {
    if (await this.openModal()) return true;
    return this.tab.getByRole('button', { name: MEMBERSHIP_SELECTORS.applyTemplateBtn }).first().isVisible().catch(() => false);
  }

  /** The open settings dialog (or the page when the panel is not a dialog). */
  private panel(): Locator {
    return this.tab.getByRole('dialog').last();
  }

  private async click(name: string | RegExp, what = String(name), opts: { exact?: boolean; timeout?: number } = {}) {
    const b = this.tab.getByRole('button', { name, exact: opts.exact }).first();
    if (!(await seen(b, opts.timeout ?? 10000))) throw new Error(`"${what}" button not found.`);
    await b.click({ timeout: 8000 });
    await this.tab.waitForTimeout(700);
  }

  /**
   * Picks an option from a dropdown that has just been opened. The project page BEHIND the settings window shows the same
   * names (a course card "Course OneTime ..."), and "the first button with that name" was that card: the click was
   * blocked by the window, timed out, and the whole quiz was skipped. So: matches inside the open window first, then
   * anywhere - newest (last) first - and only one that a click can really reach (trial click) is used.
   */
  private async pickOption(name: RegExp, what: string, opts: { textToo?: boolean; timeout?: number } = {}): Promise<boolean> {
    const t = this.tab;
    const end = Date.now() + (opts.timeout ?? 10000);
    while (Date.now() < end) {
      const root = await this.openModal();
      const scopes = root ? [root, t.locator('body')] : [t.locator('body')];
      for (const scope of scopes) {
        let cands = scope.getByRole('option', { name }).or(scope.getByRole('menuitem', { name })).or(scope.getByRole('button', { name }));
        if (opts.textToo) cands = cands.or(scope.getByText(name));
        const n = Math.min(await cands.count().catch(() => 0), 30);
        for (let i = n - 1; i >= 0; i--) {
          const c = cands.nth(i);
          if (!(await c.isVisible().catch(() => false))) continue;
          if (!(await c.click({ trial: true, timeout: 1500 }).then(() => true).catch(() => false))) continue; // covered / behind the window
          if (await c.click({ timeout: 5000 }).then(() => true).catch(() => false)) {
            await t.waitForTimeout(700);
            Logger.info('SETTINGS', `Picked ${what}`);
            return true;
          }
        }
      }
      await t.waitForTimeout(500);
    }
    return false;
  }

  /** Opens a "Select a ..." dropdown and picks `name` from it; tries opening it again once if the option is not there. */
  private async selectFrom(opener: RegExp, name: RegExp, what: string, verify = true) {
    await this.click(opener, what);
    if (!(await this.pickOption(name, what))) {
      // not in the list: close it (click the dropdown again) and open it once more - no Escape, it can close the window
      Logger.warn('SETTINGS', `${what} is not in the open list - opening the list again`);
      const openerBtn = this.tab.getByRole('button', { name: opener }).first();
      await openerBtn.click({ timeout: 5000 }).catch(softFail('MembershipSettingsPage.ts:174 click { timeout: 5000 }'));
      await this.tab.waitForTimeout(800);
      await openerBtn.click({ timeout: 5000 }).catch(softFail('MembershipSettingsPage.ts:176 click { timeout: 5000 }'));
      if (!(await this.pickOption(name, what, { timeout: 15000 }))) throw new Error(`Could not select ${what} - it is not in the "${opener.source}" list.`);
    }
    if (!verify) return;
    // chosen: the dropdown no longer reads "Select a ..."
    const still = this.tab.getByRole('button', { name: opener }).first();
    if (await still.isVisible().catch(() => false) && !(await still.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true).catch(() => false))) {
      Logger.warn('SETTINGS', `${what}: picked, but the dropdown still says "${opener.source}"`);
    }
  }

  /** "Pick from gallery" / "Choose image" -> the first image -> "Insert image". Optional. */
  private async galleryImage(opener: RegExp, what: string) {
    const t = this.tab;
    const btn = t.getByRole('button', { name: opener }).first();
    if (!(await seen(btn, 4000))) { Logger.info('SETTINGS', `No image picker for the ${what} - skipped`); return; }
    await btn.click({ timeout: 8000 });
    const img = t.getByRole('button', { name: MEMBERSHIP_SELECTORS.galleryImageBtn }).first();
    if (!(await seen(img, 15000))) { Logger.warn('SETTINGS', `Gallery is empty - no ${what} image`); await t.keyboard.press('Escape').catch(() => {}); return; }
    await img.click({ timeout: 8000 });
    await this.click(/^\s*Insert image\s*$/i, 'Insert image');
    Logger.info('SETTINGS', `${what} image chosen from the gallery`);
  }

  // ─────────────────────────────── General -> Templates ───────────────────────────────
  /**
   * Picks a layout template and applies it. Random, but never the same one as the previous run (remembered in
   * state/last-membership-template.txt), so each new project / course gets a different look. Returns the template's name.
   */
  async applyTemplate(name?: string): Promise<string> {
    let last = '';
    try { last = fs.readFileSync(LAST_TEMPLATE, 'utf8').trim(); } catch {}
    const list = MEMBERSHIP_SELECTORS.templates.filter((x) => x !== last);
    const chosen = name || list[Math.floor(Math.random() * list.length)];
    try { fs.mkdirSync(path.dirname(LAST_TEMPLATE), { recursive: true }); fs.writeFileSync(LAST_TEMPLATE, chosen); } catch {}
    await this.open('General', /^\s*Templates\b/i, 'Templates');
    await this.click(chosen, `template "${chosen}"`);
    await this.click(MEMBERSHIP_SELECTORS.applyTemplateBtn, 'Apply template');
    await this.tab.waitForTimeout(2000);
    Logger.info('SETTINGS', `Template applied: ${chosen}`);
    // the template pop-up stays open after "Apply template" - close it, or every next Settings click is blocked
    await this.close();
    if (await this.panelOpen()) throw new Error('The template pop-up did not close after "Apply template".');
    return chosen;
  }

  // ─────────────────────────────── Engagement ───────────────────────────────
  /** Certificate: "Enable certificate" ON -> Save certificate. */
  async enableCertificate() {
    await this.open('Engagement', /^\s*Certificate\b/i, 'Certificate');
    const sw = this.tab.getByRole('switch', { name: /Enable certificate/i }).first();
    if (!(await seen(sw, 10000))) throw new Error('"Enable certificate" switch not found.');
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click({ timeout: 8000 });
    if ((await sw.getAttribute('aria-checked').catch(() => null)) !== 'true') throw new Error('Could not switch "Enable certificate" ON.');
    await this.click(/^\s*Save certificate\s*$/i, 'Save certificate');
    Logger.info('SETTINGS', 'Certificate enabled and saved');
    await this.close();
  }

  /**
   * Gamification: activity points (one box per activity, in screen order) -> Save Points,
   * then Levels (first level) -> Badges (first badge) -> Rewards (first "Instructions" reward).
   */
  async setupGamification(o: { points?: string[]; levelPoints?: string; badge?: { name: string; points: string }; reward?: { name: string; points: string; instructions: string } } = {}) {
    const t = this.tab;
    const points = o.points ?? ['10', '20', '30', '40', '50', '60', '70'];
    // the entry may be renamed (points / rewards / badges) or not on this account's plan: then warn and skip, not fail the run
    try {
      await this.open('Engagement', /^\s*(Gamification|Points|Rewards|Badges)\b/i, 'Gamification');
    } catch (e) {
      if (!/did not show/.test(String((e as Error).message))) throw e;
      Logger.warn('SETTINGS', 'Gamification is not in Settings -> Engagement on this account (renamed or not on this plan) - skipped');
      await this.close();
      return;
    }

    // points: the boxes are plain text inputs (the last one has no role in the recording) -> all inputs of the panel
    const root = (await this.panel().isVisible().catch(() => false)) ? this.panel() : t.locator('body');
    const boxes = root.locator('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"])');
    await boxes.first().waitFor({ state: 'visible', timeout: 10000 });
    const n = Math.min(await boxes.count(), points.length);
    for (let i = 0; i < n; i++) await boxes.nth(i).fill(points[i], { timeout: 5000 });
    await this.click(/^\s*Save Points\s*$/i, 'Save Points');
    Logger.info('SETTINGS', `Activity points saved: ${points.slice(0, n).join(', ')}`);

    // levels
    await this.click('Levels', 'Levels', { exact: true });
    const addLevel = t.getByRole('button', { name: /Add your first level|^\s*\+?\s*Add level\s*$/i }).first();
    if (await seen(addLevel, 5000)) await addLevel.click({ timeout: 8000 });
    await t.getByRole('textbox', { name: '0', exact: true }).last().fill(o.levelPoints ?? '500', { timeout: 10000 });
    await this.click(/^\s*Save Levels\s*$/i, 'Save Levels');
    Logger.info('SETTINGS', `Level added at ${o.levelPoints ?? '500'} points`);

    // badges
    const badge = o.badge ?? { name: `QA Badge ${Date.now().toString().slice(-4)}`, points: '250' };
    await this.click(/^\s*Badges\s*$/i, 'Badges');
    await this.click(/Create your first badge|^\s*\+?\s*(New|Create) badge\s*$/i, 'Create badge');
    await t.getByRole('textbox', { name: 'Enter badge name' }).fill(badge.name, { timeout: 10000 });
    await t.getByRole('textbox', { name: '0', exact: true }).last().fill(badge.points);
    await this.galleryImage(/^\s*Pick from gallery/i, 'badge');
    await this.click(/^\s*Add Badge\s*$/i, 'Add Badge');
    Logger.info('SETTINGS', `Badge added: ${badge.name} (${badge.points} points)`);

    // rewards
    const reward = o.reward ?? { name: `QA Reward ${Date.now().toString().slice(-4)}`, points: '266', instructions: 'Reply to the welcome email to claim this reward.' };
    await this.click(/^\s*Rewards\s*$/i, 'Rewards');
    await this.click(/Create your first reward|^\s*\+?\s*(New|Create) reward\s*$/i, 'Create reward');
    await this.click(/^\s*Instructions\b/i, 'reward type "Instructions"');
    await t.getByRole('textbox', { name: 'Enter reward name' }).fill(reward.name, { timeout: 10000 });
    await t.getByRole('textbox', { name: '0', exact: true }).last().fill(reward.points);
    await t.getByRole('textbox', { name: /Enter the instructions/i }).fill(reward.instructions);
    await this.galleryImage(/^\s*Pick from gallery/i, 'reward');
    await this.click(/^\s*Save Reward\s*$/i, 'Save Reward');
    Logger.info('SETTINGS', `Reward added: ${reward.name} (${reward.points} points)`);
    await this.close();
  }

  /**
   * Quiz / Test: course -> lesson (inside its module) -> questions (A, B, C choices) -> quiz settings
   * (pass mark, attempts, retake interval) -> Save Quiz Settings -> Done.
   */
  async addLessonQuiz(o: { courseName: string; moduleName?: string; lessonName?: string; questions: QuizQuestion[]; passMark?: string; attempts?: string }) {
    const t = this.tab;
    const questions = o.questions;
    await this.open('Engagement', /^\s*Quiz \/ Test\b/i, 'Quiz / Test');
    await this.selectFrom(/Select a course/i, new RegExp(escRe(o.courseName), 'i'), `course "${o.courseName}"`);
    if (o.moduleName && o.lessonName) {
      await this.click(/Select a lesson/i, 'Select a lesson');
      // the module expands to show its lessons (it may already be open)
      const lessonRe = new RegExp(escRe(o.lessonName), 'i');
      if (!(await this.pickOption(lessonRe, `lesson "${o.lessonName}"`, { timeout: 2500 }))) {
        await this.pickOption(new RegExp(`^\\s*${escRe(o.moduleName)}\\s*$`, 'i'), `module "${o.moduleName}"`, { textToo: true, timeout: 8000 });
        if (!(await this.pickOption(lessonRe, `lesson "${o.lessonName}"`, { timeout: 10000 }))) {
          throw new Error(`Lesson "${o.lessonName}" (module "${o.moduleName}") is not in the "Select a lesson" list.`);
        }
      }
    } else {
      await this.pickFirstLesson();
    }

    for (const [i, item] of questions.entries()) {
      await this.click(/^\s*Create question\s*$/i, 'Create question');
      await t.getByRole('textbox', { name: /What does HTML stand for/i }).fill(item.q, { timeout: 10000 });
      for (const [k, choice] of item.choices.entries()) {
        const letter = String.fromCharCode(65 + k);
        const box = t.getByRole('textbox', { name: `Choice ${letter}`, exact: true });
        if (!(await seen(box, 1500))) await this.click(/^\s*Add choice\s*$/i, 'Add choice');
        await box.fill(choice, { timeout: 8000 });
      }
      await this.click(/^\s*Add question\s*$/i, 'Add question');
      Logger.info('SETTINGS', `Quiz question ${i + 1} added: ${item.q}`);
    }

    // quiz settings (inside the quiz dialog)
    await this.panel().getByRole('button', { name: /^\s*Settings\s*$/ }).click({ timeout: 10000 });
    const nums = t.getByRole('spinbutton');
    await nums.first().fill(o.passMark ?? '100', { timeout: 10000 });
    if ((await nums.count()) > 1) await nums.nth(1).fill(o.attempts ?? '5');
    const interval = t.getByRole('button', { name: /^\s*No interval\s*$/i }).first();
    if (await seen(interval, 3000)) { await interval.click({ timeout: 5000 }); await this.click(/^\s*Minutes\s*$/i, 'Minutes'); }
    await this.click(/^\s*Save Quiz Settings\s*$/i, 'Save Quiz Settings');
    Logger.info('SETTINGS', `Quiz settings saved (pass mark ${o.passMark ?? '100'}, attempts ${o.attempts ?? '5'})`);
    const done = t.getByRole('button', { name: /^\s*Done\s*$/i }).first();
    if (await seen(done, 5000)) await done.click({ timeout: 5000 });
    await this.close();
  }

  /** Visible button names, to see what a dropdown added. */
  private async buttonNames(): Promise<string[]> {
    const b = this.tab.getByRole('button');
    const n = Math.min(await b.count(), 300);
    const out: string[] = [];
    for (let i = 0; i < n; i++) if (await b.nth(i).isVisible().catch(() => false)) out.push(((await b.nth(i).innerText().catch(() => '')) || '').trim());
    return out;
  }

  /** "Select a lesson…" without names: open it, open the first module, take its first lesson. */
  private async pickFirstLesson() {
    const t = this.tab;
    const opener = t.getByRole('button', { name: /Select a lesson/i }).first();
    if (!(await seen(opener, 10000))) throw new Error('"Select a lesson" not found.');
    const before = new Set(await this.buttonNames());
    await opener.click({ timeout: 8000 });
    await t.waitForTimeout(800);
    const added = (await this.buttonNames()).filter((x) => x && !before.has(x));
    if (!added.length) throw new Error('The lesson list is empty - the course needs a module with a lesson.');
    await t.getByRole('button', { name: added[0], exact: true }).first().click({ timeout: 8000 });
    await t.waitForTimeout(800);
    if (await seen(t.getByRole('button', { name: /Select a lesson/i }).first(), 1000)) {
      // that was a module: its lessons are listed now -> the first one
      const lessons = (await this.buttonNames()).filter((x) => x && !before.has(x) && !added.includes(x));
      if (!lessons.length) throw new Error(`Module "${added[0]}" has no lessons.`);
      await t.getByRole('button', { name: lessons[0], exact: true }).first().click({ timeout: 8000 });
      Logger.info('SETTINGS', `Quiz lesson: ${lessons[0]} (module ${added[0]})`);
    } else {
      Logger.info('SETTINGS', `Quiz lesson: ${added[0]}`);
    }
  }

  // ─────────────────────────────── Access & Advanced -> Membership Menus ───────────────────────────────
  /** Shows every member menu that is hidden (Home, Events, Members, Map...) -> Save menus. Returns how many were switched. */
  async showAllMenus(): Promise<number> {
    const t = this.tab;
    await this.open('Access & Advanced', /^\s*Membership Menus\b/i, 'Membership Menus');
    const hidden = t.getByRole('switch', { name: /Hidden from members/i });
    await t.getByRole('switch').first().waitFor({ state: 'visible', timeout: 10000 });
    let switched = 0;
    for (let i = 0; i < 20 && (await hidden.count()) > 0; i++) {
      const before = await hidden.count();
      await hidden.first().click({ timeout: 5000 }).catch(softFail('MembershipSettingsPage.ts:377 click { timeout: 5000 }'));
      await t.waitForTimeout(400);
      if ((await hidden.count()) < before) switched++;
      else break; // the switch did not change - stop instead of clicking it forever
    }
    await this.click(/^\s*Save menus\s*$/i, 'Save menus');
    Logger.info('SETTINGS', `Membership menus saved (${switched} hidden menu(s) made visible)`);
    await this.close();
    return switched;
  }

  // ─────────────────────────────── Engagement -> Live Mock Test (separate script, not in the main flows) ───────────────────────────────
  /** New Mock Test -> title, descriptions, numbers, randomize, published, dates, audience -> Create test. */
  async createMockTest(o: { title: string; cardText: string; startText: string; durationMin?: string; passMark?: string; attempts?: string; courseName?: string }) {
    const t = this.tab;
    await this.open('Engagement', /^\s*Live Mock Test\b/i, 'Live Mock Test');
    await this.click(/^\s*New Mock Test\s*$/i, 'New Mock Test');
    await t.getByRole('textbox', { name: /NEET Biology Mock Test/i }).fill(o.title, { timeout: 10000 });
    await t.getByRole('textbox', { name: /Shown on the test card/i }).fill(o.cardText);
    await t.getByRole('textbox', { name: /Shown on the pre-start screen/i }).fill(o.startText);
    const nums = t.getByRole('spinbutton');
    if ((await nums.count()) > 1) await nums.nth(1).fill(o.durationMin ?? '80');
    if ((await nums.count()) > 2) await nums.nth(2).fill(o.passMark ?? '5');
    if ((await nums.count()) > 3) await nums.nth(3).fill(o.attempts ?? '3');
    for (const name of [/^\s*Randomize question order/i, /^\s*Randomize option order/i, /^\s*Published\b/i]) {
      const b = t.getByRole('button', { name }).first();
      if (await seen(b, 2000)) await b.click({ timeout: 5000 });
    }
    // window: now -> in 7 days (datetime-local boxes)
    const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const dates = t.locator('input[type="datetime-local"]');
    if ((await dates.count()) >= 2) {
      await dates.nth(0).fill(local(new Date()));
      await dates.nth(1).fill(local(new Date(Date.now() + 7 * 86400000)));
    }
    if (o.courseName) {
      await this.panel().getByRole('button', { name: /^\s*Courses\s*$/i }).click({ timeout: 8000 }).catch(softFail('MembershipSettingsPage.ts:413 click { timeout: 8000 }'));
      await this.click(new RegExp(o.courseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), `course "${o.courseName}"`).catch(() => Logger.warn('SETTINGS', `Course "${o.courseName}" not offered for the mock test`));
    }
    await this.click(/^\s*Create test\s*$/i, 'Create test');
    Logger.info('SETTINGS', `Mock test created: ${o.title}`);
    await this.close();
  }
}

/**
 * All course settings on the project that is open in `tab`, one flow step each: template (random, never the previous
 * run's one), certificate, gamification, a quiz on the course's lesson (Ollama or random questions), member menus,
 * and the live mock test only when asked (`mock`). A setting that fails does not stop the others: the failures are
 * returned (and logged) so the caller can report them at the end.
 */
export async function runCourseSettings(
  tab: Page,
  flow: { step<T>(title: string, fn: () => Promise<T>): Promise<T> },
  o: { courseName?: string; moduleName?: string; lessonName?: string; questions?: () => Promise<QuizQuestion[]>; mock?: boolean }
): Promise<string[]> {
  const settings = new MembershipSettingsPage(tab);
  const failed: string[] = [];
  const soft = async (title: string, fn: () => Promise<unknown>) => {
    await flow.step(title, fn).catch(async (e) => {
      failed.push(`${title}: ${String((e as Error).message).split('\n')[0]}`);
      Logger.warn('SETTINGS', `${title} did not work - carrying on with the next setting`);
      await settings.close();
    });
  };
  await soft('Settings: template', () => settings.applyTemplate());
  await soft('Settings: certificate', () => settings.enableCertificate());
  await soft('Settings: gamification', () => settings.setupGamification());
  if (o.courseName) {
    const course = o.courseName;
    await soft('Settings: lesson quiz', async () => settings.addLessonQuiz({ courseName: course, moduleName: o.moduleName, lessonName: o.lessonName, questions: o.questions ? await o.questions() : [] }));
  } else {
    Logger.info('SETTINGS', 'Lesson quiz skipped - no course given');
  }
  await soft('Settings: member menus', () => settings.showAllMenus());
  if (o.mock) {
    await soft('Settings: live mock test', () => settings.createMockTest({ title: `QA Mock Test ${Date.now().toString().slice(-5)}`, cardText: `Practice test${o.courseName ? ` for ${o.courseName}` : ''}`, startText: 'Read every question carefully.', courseName: o.courseName }));
  }
  await settings.close(); // nothing left open over the project page for the next steps
  if (failed.length) Logger.warn('SETTINGS', `${failed.length} setting(s) did not work:\n - ${failed.join('\n - ')}`);
  return failed;
}

/** How many flow steps runCourseSettings() takes (for FlowReporter's step count). */
export const courseSettingsSteps = (o: { courseName?: string; mock?: boolean }) => 4 + (o.courseName ? 1 : 0) + (o.mock ? 1 : 0);
