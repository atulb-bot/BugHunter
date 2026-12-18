import { BrowserContext, Locator, Page } from '@playwright/test';
import { Logger } from './logger';
import { waitForManualStep } from './manual-assist';
import { markPaid } from './flow-reporter';

/**
 * FlexiFunnels form CAPTCHA (editor: form -> Form Submit Action -> Captcha tab).
 * Live page: canvas "Captcha code image", buttons "New code" / "Listen to the code", input "Type the captcha code".
 * The code is drawn on a canvas, so it is read from the "Listen" button instead: the page speaks it with
 * speechSynthesis ("small g. , capital f. , 8") and the init script below records that text. No OCR, no bypass:
 * the code is typed into the box exactly like a visitor would.
 * Needs the audio option (on by default). Without it the code is asked for with waitForManualStep.
 */

const NUM: Record<string, string> = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };

/** Records what the page speaks. Call once per context BEFORE the live pages open (popups are covered too). */
export async function installCaptchaListener(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    (window as any).__ffSaid = [];
    const s = window.speechSynthesis;
    if (s) s.speak = (u: SpeechSynthesisUtterance) => { (window as any).__ffSaid.push(u.text); };
  });
}

/** "small g. , capital f. , 8" -> "gF8" */
export function parseSpokenCode(said: string): string {
  return said.split(',').map((t) => t.trim().replace(/\.+$/, '').trim()).filter(Boolean).map((t) => {
    const m = t.match(/^(small|lower(?:case)?|capital|upper(?:case)?)\s+(\S)$/i);
    if (m) return /capital|upper/i.test(m[1]) ? m[2].toUpperCase() : m[2].toLowerCase();
    if (NUM[t.toLowerCase()]) return NUM[t.toLowerCase()];
    return t.replace(/\s+/g, '');
  }).join('');
}

export function captchaBox(page: Page): Locator {
  return page.getByRole('textbox', { name: /type the captcha code/i }).or(page.locator('.ft-captcha-group input[type="text"]')).first();
}

export const CAPTCHA_ERROR = /incorrect code/i;

export async function captchaShown(page: Page, timeout = 1500): Promise<boolean> {
  return page.locator('.ft-captcha-group').first().waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false);
}

/** Reads the current code through the "Listen to the code" button. '' when it can't. */
export async function readCaptchaCode(page: Page): Promise<string> {
  const listen = page.getByRole('button', { name: /listen to the code/i }).first();
  if (!(await listen.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false))) return '';
  // hook the page's speech now as well (works without installCaptchaListener: speak() is looked up at click time)
  const before = await page.evaluate(() => {
    const w = window as any;
    if (!w.__ffSaid) w.__ffSaid = [];
    if (w.speechSynthesis && !w.__ffHooked) { w.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => { w.__ffSaid.push(u.text); }; w.__ffHooked = true; }
    return w.__ffSaid.length;
  }).catch(() => 0);
  await listen.click();
  const said = await page.waitForFunction((n) => { const a = (window as any).__ffSaid || []; return a.length > n ? a[a.length - 1] : false; }, before, { timeout: 5000 })
    .then((h) => h.jsonValue() as Promise<string>).catch(() => '');
  const code = said ? parseSpokenCode(said) : '';
  const len = Number(await page.locator('.ft-captcha-group').first().getAttribute('data-ffcaptcha-length').catch(() => null)) || 0;
  if (code && len && code.length !== len) { Logger.warn('CAPTCHA', `Spoken code has ${code.length} characters, the form expects ${len}`); return ''; }
  return code;
}

/** Types the right code into the captcha box. Falls back to a manual step (you type it) when it can't be read. */
export async function solveCaptcha(page: Page): Promise<string> {
  const box = captchaBox(page);
  await box.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  const code = await readCaptchaCode(page);
  if (code) {
    await box.fill(code);
    Logger.info('CAPTCHA', `Captcha code typed (${code.length} characters, read from the audio button)`);
    return code;
  }
  const ok = await waitForManualStep(page, 'Type the captcha code', 'Type the code shown in the captcha image into "Type the code" (do not submit).',
    async () => ((await box.inputValue().catch(() => '')) || '').length >= 4);
  if (!ok) throw new Error('The captcha code was not typed.');
  return box.inputValue();
}

/**
 * Checkout helper: solves the captcha only when the form has one (instant no-op otherwise).
 * CAPTCHA_CHECK_WRONG=1 (set by the captcha specs): the captcha MUST be there (a missing captcha fails the run,
 * never a silent pass) and a wrong code is tried first and must be blocked.
 */
export async function solveCaptchaIfPresent(page: Page, submitButton?: Locator): Promise<void> {
  const expected = process.env.CAPTCHA_CHECK_WRONG === '1';
  if (!(await captchaShown(page, expected ? 15000 : 1500))) {
    if (expected) throw new Error('APP BUG: the captcha was switched on for this checkout but is not on the live checkout form.');
    return;
  }
  // negative check first, when the run asks for it (captcha specs): a wrong code must block the order
  if (process.env.CAPTCHA_CHECK_WRONG === '1') {
    const submit = submitButton || page.getByRole('link', { name: /complete.*order|place.*order|buy now/i }).or(page.getByRole('button', { name: /complete.*order|place.*order|buy now/i })).first();
    await expectWrongCodeBlocked(page, submit);
  }
  await solveCaptcha(page);
}

/**
 * Types a wrong code, presses submit and checks the form is blocked: the error shows and the page stays.
 * Throws an 'APP BUG' error when the wrong code goes through.
 */
export async function expectWrongCodeBlocked(page: Page, submit: Locator): Promise<void> {
  const box = captchaBox(page);
  const right = await readCaptchaCode(page);
  // the right code with every letter's case swapped (the check is case-sensitive); all digits -> a fixed wrong code
  const len = right.length || 5;
  let wrong = right.split('').map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join('');
  if (!wrong || wrong === right) wrong = 'QzQzQz'.slice(0, len);
  await box.fill(wrong);
  const before = page.url().split('#')[0];
  await submit.click();
  const err = await page.locator('.ff-captcha-err').filter({ hasText: CAPTCHA_ERROR }).first()
    .waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(3000);
  const stayed = page.url().split('#')[0] === before;
  if (!stayed) {
    markPaid(`Wrong captcha accepted - submit went through on ${before}`); // an order may exist: resume must not pay again
    throw new Error(`APP BUG: a WRONG captcha code was accepted - the page moved on to ${page.url()}`);
  }
  if (!err) throw new Error('APP BUG: wrong captcha code - the form stayed but no "Incorrect code" message was shown');
  Logger.info('CAPTCHA', '✅ Wrong code blocked: "Incorrect code" shown, the form did not submit');
}

// ------------------------------------------------------------------ editor
/**
 * Editor: in the OPEN "Form Submit Action" dialog -> Captcha tab -> tick "Ask visitors to type a code" ->
 * optional code length. The caller presses "Add Action" afterwards.
 */
export async function enableCaptchaInDialog(page: Page, length?: 4 | 5 | 6): Promise<void> {
  const tab = page.getByRole('button', { name: /^\s*captcha\s*$/i }).first();
  await tab.waitFor({ state: 'visible', timeout: 15000 });
  await tab.click();
  const intro = page.getByText(/ask visitors to type a code from an image/i).first();
  await intro.waitFor({ state: 'visible', timeout: 10000 });
  // the checkbox sits next to that text (it has no name of its own)
  // the closest container of that text that holds a checkbox (other checkboxes, e.g. "Disable Form Fields", are outside it)
  const box = intro.locator('xpath=ancestor::*[.//input[@type="checkbox"]][1]').locator('input[type="checkbox"]').first();
  if (!(await box.isChecked().catch(() => false))) await box.check({ timeout: 5000 }).catch(() => box.click({ force: true }));
  if (!(await box.isChecked().catch(() => false))) throw new Error('Could not switch the captcha on (Captcha tab checkbox).');
  if (length) {
    const sel = page.locator('select').filter({ has: page.locator('option', { hasText: /characters/i }) }).first();
    await sel.selectOption({ label: `${length} characters` }).catch(() => Logger.warn('CAPTCHA', `Could not set the code length to ${length}`));
  }
  Logger.info('CAPTCHA', `✅ Captcha switched on in Form Submit Action${length ? ` (${length} characters)` : ''}`);
}
