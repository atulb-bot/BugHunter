import { Page, Locator, expect } from '@playwright/test';
import { Logger } from '../utils/logger';
import { APP_URL } from '../utils/account-profile';
import { seen } from '../utils/wait';
import { softFail } from '../utils/soft';

/**
 * Flexi Quiz Funnel (Apps -> Flexi Quiz Funnel = APP_URL/quiz-funnel), as explored on the Test account:
 *   list: "New quiz" -> name -> "Create quiz" (a starter quiz: 4 questions incl. lead capture, 3 results)
 *   builder steps: 1 Questions · 2 Results · 3 Settings · 4 Leads · 5 Share; top: Builder / Analytics / Responses,
 *   Improve with AI, Save draft, Publish (later "Publish changes")
 *   Share (after publishing): quiz link https://.../q/<id>, iframe embed code, popup / slide-in / exit-intent script
 *   visitor: start screen -> one question per screen -> lead form (Your name / Your email) -> "See my result" -> result
 */
export interface QuizShare { link: string; embed: string; popup: string }
export interface QuizResultSeen { title: string; text: string }

export class QuizFunnelPage {
  readonly page: Page;
  constructor(page: Page) { this.page = page; }
  private main(): Locator { return this.page.locator('main'); }
  private log(m: string) { Logger.info('QUIZ', m); }

  async open() {
    await this.page.goto(`${APP_URL}/quiz-funnel`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await this.page.getByRole('button', { name: 'Reject All' }).click({ timeout: 3000 }).catch(() => { /* no cookie banner */ });
    await expect(this.page.getByRole('heading', { name: 'Quiz Funnel' }), 'The Quiz Funnel app did not open').toBeVisible({ timeout: 60000 });
  }

  /** New quiz -> name -> Create quiz -> the builder (starter questions + results). */
  async create(name: string) {
    await this.page.getByRole('button', { name: 'New quiz' }).click({ timeout: 15000 });
    const box = this.page.getByPlaceholder(/Which plan fits you/i).or(this.page.getByRole('dialog').getByRole('textbox')).first();
    await expect(box, 'The "New quiz" name box did not open').toBeVisible({ timeout: 10000 });
    await box.fill(name);
    await this.page.getByRole('button', { name: 'Create quiz' }).click({ timeout: 10000 });
    await expect(this.page.getByRole('textbox', { name: 'Quiz name' }), 'The quiz builder did not open').toHaveValue(name, { timeout: 30000 });
    this.log(`Quiz created: "${name}"`);
  }

  /** builder step: 1 Questions, 2 Results, 3 Settings, 4 Leads, 5 Share */
  async step(n: 1 | 2 | 3 | 4 | 5) {
    const names = ['', 'Questions', 'Results', 'Settings', 'Leads', 'Share'];
    await this.page.getByRole('button', { name: new RegExp(`^\\s*${n}\\s+${names[n]}`) }).first().click({ timeout: 10000 });
    await this.page.waitForTimeout(1500);
  }

  /** Question N (1-based) editor: its "Question" text + answer texts (only the boxes given). */
  async editQuestion(index: number, question: string, answers: string[] = []) {
    await this.step(1);
    // "The visitor's path": one row per question ("<question text> Single choice 1 logic rule") - click it to edit that question
    const rows = this.main().getByRole('button').filter({ hasText: /\S.{3,}\s(Single choice|Multiple choice|Image choice|Yes \/ No|Dropdown|Text answer|Email|Lead capture)/ });
    if ((await rows.count()) >= index) { await rows.nth(index - 1).click({ timeout: 8000 }).catch(softFail('quiz open question row')); await this.page.waitForTimeout(1000); }
    const qBox = this.main().getByRole('textbox', { name: 'Question', exact: true }).first();
    await expect(qBox, `Question ${index}'s editor did not open`).toBeVisible({ timeout: 8000 });
    await qBox.fill(question);
    for (let i = 0; i < answers.length; i++) {
      const a = this.main().getByRole('textbox', { name: `Answer ${i + 1}`, exact: true }).first();
      if (await seen(a, 3000)) await a.fill(answers[i]);
    }
    this.log(`Question ${index}: "${question}"${answers.length ? ` (${answers.join(' / ')})` : ''}`);
  }

  /** Add question -> type (e.g. "Text answer", "Multiple choice") -> its text (the new question is the last one). */
  async addQuestion(type: 'Single choice' | 'Multiple choice' | 'Yes / No' | 'Dropdown' | 'Text answer' | 'Email', question: string, answers: string[] = []) {
    await this.step(1);
    const before = await this.page.getByRole('heading', { name: /^Question \d+$/ }).count();
    await this.main().getByRole('button', { name: 'Add question' }).click({ timeout: 10000 });
    await this.page.waitForTimeout(1500);
    await this.main().getByRole('button', { name: type, exact: true }).last().click({ timeout: 8000 });
    await this.main().getByRole('textbox', { name: 'Question', exact: true }).last().fill(question);
    for (let i = 0; i < answers.length; i++) {
      const a = this.main().getByRole('textbox', { name: `Answer ${i + 1}`, exact: true }).last();
      if (!(await seen(a, 2000))) await this.main().getByRole('button', { name: 'Add answer' }).last().click({ timeout: 5000 }).catch(softFail('quiz add answer'));
      await this.main().getByRole('textbox', { name: `Answer ${i + 1}`, exact: true }).last().fill(answers[i]).catch(softFail(`quiz answer ${i + 1}`));
    }
    const after = await this.page.getByRole('heading', { name: /^Question \d+$/ }).count();
    this.log(`Added a "${type}" question: "${question}" (${before} -> ${after} question headings on screen)`);
  }

  /** Result N: title / description / what happens after it (URL redirect when given). */
  async editResult(index: number, o: { title?: string; description?: string; after?: 'Just show the result' | 'Send to a URL'; url?: string; tags?: string }) {
    await this.step(2);
    const nth = index - 1;
    if (o.title) await this.main().getByRole('textbox', { name: 'Title', exact: true }).nth(nth).fill(o.title);
    if (o.description) await this.main().getByRole('textbox', { name: 'Description', exact: true }).nth(nth).fill(o.description);
    if (o.after) {
      await this.main().getByRole('combobox', { name: 'After the result' }).nth(nth).selectOption({ label: o.after });
      if (o.after === 'Send to a URL' && o.url) {
        await this.page.waitForTimeout(800);
        const u = this.main().getByRole('textbox', { name: /URL|address|link/i }).or(this.main().getByPlaceholder(/https?:\/\//)).first();
        if (await seen(u, 5000)) await u.fill(o.url); else Logger.warn('QUIZ', '"Send to a URL" chosen but no URL box appeared');
      }
    }
    if (o.tags) await this.main().getByRole('textbox', { name: 'Tags', exact: true }).nth(nth).fill(o.tags).catch(softFail('quiz result tags'));
    this.log(`Result ${index}: ${o.title ? `"${o.title}"` : ''}${o.after ? ` · after: ${o.after}${o.url ? ` ${o.url}` : ''}` : ''}`);
  }

  /** Settings step: design preset / font / scoring / progress / score / start screen / share buttons. */
  async settings(o: { preset?: string; font?: string; scoring?: 'Points' | 'Categories' | 'No scoring'; progress?: string; showScore?: boolean; headline?: string; startText?: string; startButton?: string; shareButtons?: boolean; resultButton?: string }) {
    await this.step(3);
    const m = this.main();
    if (o.preset) await m.getByRole('button', { name: o.preset, exact: true }).click({ timeout: 8000 }).catch(softFail(`quiz preset ${o.preset}`));
    if (o.font) await m.getByRole('combobox', { name: 'Font' }).selectOption({ label: o.font }).catch(softFail(`quiz font ${o.font}`));
    if (o.scoring) {
      const sel = m.getByRole('combobox', { name: 'How results are picked' });
      const opts = await sel.locator('option').allInnerTexts();
      const want = opts.find((x) => x.startsWith(o.scoring!));
      if (want) await sel.selectOption({ label: want }); else Logger.warn('QUIZ', `No scoring option "${o.scoring}" (${opts.join(' | ')})`);
    }
    if (o.progress) await m.getByRole('combobox', { name: 'Progress' }).selectOption({ label: o.progress }).catch(softFail(`quiz progress ${o.progress}`));
    const tick = async (name: RegExp, on: boolean) => { const c = m.getByRole('checkbox', { name }).first(); if ((await c.isChecked().catch(() => !on)) !== on) await c.click({ force: true }).catch(softFail(`quiz checkbox ${name}`)); };
    if (o.showScore !== undefined) await tick(/^Show the score/, o.showScore);
    if (o.shareButtons !== undefined) await tick(/^Share buttons on the result/, o.shareButtons);
    if (o.headline !== undefined) await m.getByRole('textbox', { name: 'Headline', exact: true }).last().fill(o.headline);
    if (o.startText !== undefined) await m.getByRole('textbox', { name: 'Text', exact: true }).last().fill(o.startText); // (the first one is the text colour)
    if (o.startButton !== undefined) await m.getByRole('textbox', { name: 'Button', exact: true }).last().fill(o.startButton);
    if (o.resultButton !== undefined) await m.getByRole('textbox', { name: 'Result button label' }).fill(o.resultButton);
    this.log(`Settings: ${JSON.stringify(o)}`);
  }

  /** Leads step: webhook URL + tags for every lead. */
  async leads(o: { webhook?: string; tags?: string }) {
    await this.step(4);
    if (o.webhook !== undefined) await this.main().getByRole('textbox', { name: 'Webhook URL' }).fill(o.webhook);
    if (o.tags !== undefined) await this.main().getByRole('textbox', { name: 'Tags for every lead' }).fill(o.tags);
    this.log(`Leads: webhook ${o.webhook ? 'set' : '-'}, tags "${o.tags || ''}"`);
  }

  async saveDraft() {
    await this.page.getByRole('button', { name: 'Save draft' }).click({ timeout: 10000 });
    await this.page.waitForTimeout(2500);
    this.log('Saved draft');
  }

  /** Publish (or "Publish changes"), confirming a dialog if one opens; true when the builder shows "Live". */
  async publish(): Promise<boolean> {
    const btn = this.page.getByRole('button', { name: /^(Publish|Publish changes)$/ }).first();
    await btn.click({ timeout: 10000 });
    await this.page.waitForTimeout(3000);
    const confirm = this.page.getByRole('dialog').getByRole('button', { name: /^(Publish|Confirm|Yes)/i }).last();
    if (await seen(confirm, 2000)) { await confirm.click(); await this.page.waitForTimeout(3000); }
    const live = await seen(this.page.getByText(/is live|^Live$/).first(), 20000);
    this.log(live ? 'Published (live)' : 'Publish clicked, "live" not confirmed');
    return live;
  }

  /** Share step: link, iframe embed, popup script (from the read-only boxes). */
  async share(): Promise<QuizShare> {
    await this.step(5);
    const vals = await this.main().locator('input, textarea').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    const s: QuizShare = { link: vals.find((v) => /^https?:\/\/\S+\/q\//.test(v)) || '', embed: vals.find((v) => /<iframe[^>]+data-ff-quiz/.test(v)) || '', popup: vals.find((v) => /quiz-embed\.js/.test(v)) || '' };
    this.log(`Share: link ${s.link || '(none)'}, embed ${s.embed ? 'yes' : 'no'}, popup ${s.popup ? 'yes' : 'no'}`);
    return s;
  }

  /**
   * A visitor takes the quiz (their own page): start screen -> each question (picks answer `pick` or types `typed`) -> lead
   * form -> "See my result". Returns the result heading + text and the start screen headline seen.
   */
  static async take(v: Page, link: string, who: { name: string; email: string }, o: { pick?: number; typed?: string } = {}): Promise<{ headline: string; result: QuizResultSeen; steps: string[] }> {
    const steps: string[] = [];
    await v.goto(link, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await v.waitForTimeout(3000);
    const headline = ((await v.getByRole('heading').first().innerText({ timeout: 10000 }).catch(() => '')) || '').trim();
    const start = v.getByRole('button', { name: /Start|Begin|Let'?s go/i }).first();
    if (await seen(start, 4000)) { await start.click(); steps.push(`start: "${headline}"`); await v.waitForTimeout(1500); }
    for (let i = 0; i < 15; i++) {
      const h = ((await v.getByRole('heading').first().innerText({ timeout: 8000 }).catch(() => '')) || '').trim();
      const boxes = v.getByRole('textbox');
      const n = await boxes.count();
      const email = v.getByRole('textbox', { name: /email/i }).first();
      if (await email.isVisible().catch(() => false)) {
        // lead form
        for (let k = 0; k < n; k++) { const b = boxes.nth(k); const lab = ((await b.getAttribute('aria-label')) || (await b.getAttribute('placeholder')) || (await b.getAttribute('type')) || '').toLowerCase(); await b.fill(/mail/.test(lab) ? who.email : /phone/.test(lab) ? '9876543210' : who.name); }
        steps.push(`lead form: "${h}"`);
        await v.getByRole('button', { name: /See my result|Show (my )?result|Get (my )?result|Submit|Continue/i }).last().click({ timeout: 10000 });
        await v.waitForTimeout(3500);
        break;
      }
      if (n > 0) { // a text answer question
        await boxes.first().fill(o.typed || 'Automated QA answer');
        steps.push(`text: "${h}"`);
        await v.getByRole('button', { name: /^(Next|Continue|→)/i }).last().click({ timeout: 8000 }).catch(softFail('quiz visitor next (text)'));
      } else {
        const answers = v.locator('main').getByRole('button').filter({ hasNotText: /^\s*(← )?Back\s*$|^\s*Next/ });
        const count = await answers.count();
        if (!count) break;
        const pick = Math.min(count - 1, o.pick ?? 0);
        const label = ((await answers.nth(pick).innerText()) || '').trim();
        await answers.nth(pick).click({ timeout: 8000 });
        steps.push(`"${h}" -> "${label}"`);
        await v.waitForTimeout(1200);
        const next = v.getByRole('button', { name: /^Next/i });
        if (await next.isVisible().catch(() => false)) await next.click().catch(softFail('quiz visitor next'));
      }
      await v.waitForTimeout(1500);
    }
    const result: QuizResultSeen = { title: ((await v.getByRole('heading').first().innerText({ timeout: 10000 }).catch(() => '')) || '').trim(), text: ((await v.locator('main').innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim().slice(0, 400) };
    return { headline, result, steps };
  }

  /** Builder top tab: Analytics / Responses -> the main text. */
  async tab(name: 'Analytics' | 'Responses' | 'Builder'): Promise<string> {
    await this.page.getByRole('button', { name, exact: true }).first().click({ timeout: 10000 });
    await this.page.waitForTimeout(4000);
    return ((await this.main().innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
  }

  /** The quiz card in the list: status + counters ("Live Manual Version 1 2 views 2 started ..."). */
  async cardText(name: string): Promise<string> {
    await this.open();
    await this.page.getByRole('textbox', { name: 'Search quizzes' }).fill(name);
    await this.page.waitForTimeout(2500);
    return ((await this.page.getByRole('article').filter({ hasText: name }).first().innerText({ timeout: 10000 }).catch(() => '')) || '').replace(/\s+/g, ' ');
  }
}
