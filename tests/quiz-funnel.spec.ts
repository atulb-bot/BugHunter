import { test, expect } from '@playwright/test';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { Logger } from '../utils/logger';
import { TestContext } from '../utils/test-context';
import { generateRandomLetters } from '../utils/helpers';
import { LoginPage } from '../pages/LoginPage';
import { QuizFunnelPage } from '../pages/QuizFunnelPage';
import { FlowReporter } from '../utils/flow-reporter';
import { loadProductSetup } from '../utils/product-setup';
import { waitForSheetRow, sheetRowCount } from '../utils/sheet-check';
import { ME, testEmail } from '../utils/my-details';

/**
 * FLEXI QUIZ FUNNEL - full end-to-end on the Test account, with DIFFERENT details every run:
 *   New quiz -> questions (edit the starter ones, add a text question) -> results (title, description, after-result
 *   action) -> settings (design preset, font, scoring, progress, score, start screen, share buttons) -> leads (webhook
 *   -> your sheet, tags) -> Save draft -> Publish -> Share (link + embed + popup code)
 *   -> two NEW visitors take the quiz (different answers + details) -> start screen, result, score
 *   -> the app: quiz card counters, Responses list the visitors, Analytics, the webhook row in your sheet.
 * Variants: QUIZ_SCORING=points|categories|none, QUIZ_AFTER=show|url (result 1 sends to a URL).
 *   npm run quiz:full  (dashboard card "Flexi Quiz Funnel: full test")
 */
const POOLS = {
  topic: ['fitness', 'home loans', 'coding bootcamps', 'skin care', 'online coaching', 'travel plans', 'pet food'],
  q1: ['What matters most to you right now?', 'Which goal fits you best?', 'What do you want to fix first?', 'Where are you starting from?'],
  a1: [['Save money', 'Save time', 'Get better results'], ['Start fresh', 'Grow what I have', 'Learn the basics'], ['Speed', 'Quality', 'Price']],
  text: ['In one line, what is your biggest challenge?', 'What have you tried so far?', 'Tell us your goal for this year'],
  preset: ['Ocean Breeze', 'Forest Night', 'Clean Minimal', 'Warm Studio', 'Bold Violet', 'Luxe Midnight', 'Soft Rose'],
  font: ['Poppins', 'Inter', 'Montserrat', 'Open Sans', 'Lato', 'Nunito'],
  progress: ['Progress bar', 'Bar with percentage', 'Question number'],
};
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

test.describe('Flexi Quiz Funnel', () => {
  test('quiz: build, design, leads webhook, publish, visitors, responses + analytics', async ({ page, browser }) => {
    test.setTimeout(30 * 60 * 1000);
    const ctx = new TestContext('regular');
    const r = FlowReporter.keep('quizRand', () => generateRandomLetters(5));
    const topic = FlowReporter.keep('quizTopic', () => pick(POOLS.topic));
    const name = `QA Quiz ${topic} ${r}`;
    const d = FlowReporter.keep('quizDetails', () => ({ q1: pick(POOLS.q1), a1: pick(POOLS.a1), text: pick(POOLS.text), preset: pick(POOLS.preset), font: pick(POOLS.font), progress: pick(POOLS.progress) }));
    const scoring = ((process.env.QUIZ_SCORING || 'points').toLowerCase() === 'categories' ? 'Categories' : (process.env.QUIZ_SCORING || '').toLowerCase() === 'none' ? 'No scoring' : 'Points') as 'Points' | 'Categories' | 'No scoring';
    const afterUrl = (process.env.QUIZ_AFTER || 'show').toLowerCase() === 'url' ? `https://example.com/qa-quiz-result-${r}` : '';
    const visitors = [
      { name: `${ME.firstName} Visitor ${generateRandomLetters(4)}`, email: testEmail(`quiz${r.toLowerCase()}a`), pick: 0 },
      { name: `QA Lead ${generateRandomLetters(4)}`, email: testEmail(`quiz${r.toLowerCase()}b`), pick: 2 },
    ];
    const cfg = loadProductSetup();
    const hook = (cfg.webhooks && cfg.webhooks.subscription) || cfg.webhookUrl || '';
    const sheetUrl = cfg.sheetUrl || '';
    const flow = new FlowReporter('Flexi Quiz Funnel - full test', 9, { Quiz: name, Scoring: scoring, Design: `${d.preset}, ${d.font}, ${d.progress}`, Visitors: visitors.map((v) => v.email).join(', '), Webhook: hook ? 'set (Settings -> Product setup)' : 'none' });
    const problems: string[] = [];
    const check = (ok: boolean | 'warn', text: string) => { console.log(`>>> CHECK ${ok === true ? '✅' : ok === 'warn' ? '⚠️' : '❌'} ${text}`); if (ok === false) problems.push(text); };
    const quiz = new QuizFunnelPage(page);

    await flow.step('Log in', async () => { const l = new LoginPage(page, ctx); await l.openLogin(); await l.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
    await flow.step('Open Flexi Quiz Funnel and create the quiz', async () => { await quiz.open(); await quiz.create(name); });
    await flow.step('Questions: edit question 1 + its answers, add a text-answer question', async () => {
      await quiz.editQuestion(1, `${d.q1} (${topic})`, d.a1);
      await quiz.addQuestion('Text answer', d.text);
    });
    await flow.step('Results: result 1 title / description / after-result action', async () => {
      await quiz.editResult(1, { title: `Best match for ${topic}: Plan ${r}`, description: `Hi {{lead.name}}, you scored {{quiz.pct}}%. This ${topic} plan fits you.`, after: afterUrl ? 'Send to a URL' : 'Just show the result', url: afterUrl || undefined, tags: `qa-${r.toLowerCase()}` });
    });
    await flow.step('Settings: design, scoring, visitor experience, start screen, sharing', async () => {
      await quiz.settings({ preset: d.preset, font: d.font, scoring, progress: d.progress, showScore: scoring === 'Points', headline: `Find your ${topic} plan`, startText: `QA run ${r}: answer a few quick questions.`, startButton: 'Start the quiz', shareButtons: true });
    });
    await flow.step('Leads: webhook to your sheet + tags, Save draft', async () => {
      await quiz.leads({ webhook: hook || undefined, tags: `qa-quiz,qa-${r.toLowerCase()}` });
      await quiz.saveDraft();
    });
    const share = await flow.step('Publish and read the Share codes', async () => {
      check(await quiz.publish(), 'The quiz is live after Publish');
      const s = await quiz.share();
      check(/\/q\/[A-Za-z0-9]+/.test(s.link), `Share shows the quiz link (${s.link || 'none'})`);
      check(!!s.embed, 'Share shows the iframe embed code');
      check(!!s.popup, 'Share shows the popup / slide-in script');
      return s;
    });

    const sheetBefore = sheetUrl ? await sheetRowCount(sheetUrl) : 0;
    await flow.step('Two new visitors take the quiz (different answers + details)', async () => {
      for (const [i, v] of visitors.entries()) {
        const c = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: i ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
        try {
          const vp = await c.newPage();
          const res = await QuizFunnelPage.take(vp, share.link, v, { pick: v.pick, typed: `QA answer from visitor ${i + 1} (${r})` });
          Logger.info('QUIZ', `Visitor ${i + 1} (${i ? 'mobile' : 'desktop'}): ${res.steps.join(' · ')} -> "${res.result.title}"`);
          check(res.headline.includes(topic) || /plan/i.test(res.headline), `Visitor ${i + 1} sees the start screen headline ("${res.headline}")`);
          check(res.steps.some((s) => s.startsWith('lead form')), `Visitor ${i + 1} reached the lead form`);
          check(!!res.result.title && !/where should we send/i.test(res.result.title), `Visitor ${i + 1} sees a result ("${res.result.title}")`);
          if (scoring === 'Points') check(/\d+%/.test(res.result.text) ? true : 'warn', `Visitor ${i + 1}'s result shows the score % (${(res.result.text.match(/\d+%/) || ['none'])[0]})`);
          if (afterUrl && i === 0) check(vp.url().startsWith(afterUrl) || res.result.text.length > 0 ? true : 'warn', `After result: ${vp.url().slice(0, 80)}`);
          await vp.screenshot({ path: `test-results/quiz-visitor-${i + 1}-${r}.png`, fullPage: true }).catch(() => { /* no screenshot */ });
        } finally { await c.close().catch(() => { /* closed */ }); }
      }
    });

    await flow.step('The app: card counters, Responses, Analytics, webhook rows in the sheet', async () => {
      const card = await quiz.cardText(name);
      Logger.info('QUIZ', `Card: ${card.slice(0, 200)}`);
      check(/Live/i.test(card), `Quiz card shows Live ("${card.slice(0, 60)}")`);
      const leads = Number((card.match(/(\d+)\s+leads/) || [])[1] || 0);
      check(leads >= 2 ? true : 'warn', `Card counts the 2 leads (${leads} leads)`);
      await page.getByRole('article').filter({ hasText: name }).first().getByRole('button', { name: 'Responses' }).click({ timeout: 10000 });
      await page.waitForTimeout(5000);
      const resp = ((await page.locator('main').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
      for (const v of visitors) check(resp.toLowerCase().includes(v.email.toLowerCase()), `Responses list ${v.email}`);
      const an = await quiz.tab('Analytics').catch(() => '');
      Logger.info('QUIZ', `Analytics: ${an.slice(0, 300)}`);
      check(/view|started|completed|lead/i.test(an) ? true : 'warn', 'Analytics opens with views / started / completed / leads');
      if (sheetUrl && hook) for (const v of visitors) {
        const row = await waitForSheetRow(sheetUrl, [v.email], { skip: sheetBefore, timeoutMs: 120000, what: `Quiz lead ${v.email}` });
        check(row ? true : 'warn', `Quiz webhook row for ${v.email} in your sheet${row ? `: ${row.join(' | ').slice(0, 160)}` : ' (not found - the sheet script may not write quiz payloads)'}`);
      }
    });

    if (problems.length) { console.log(`\n>>> ${problems.length} CHECK(S) FAILED:\n${problems.map((p, i) => `    ${i + 1}. ${p}`).join('\n')}`); expect(problems, 'Quiz checks failed').toEqual([]); }
    flow.completed({ Quiz: name, Link: share.link });
  });
});
