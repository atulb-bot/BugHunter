import { Page, Locator } from '@playwright/test';
import { Logger } from '../utils/logger';
import { seen } from '../utils/wait';
import { softFail } from '../utils/soft';

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The value a "Copy" button copies (thank-you page login details, Earn by sharing links...): the text / input next to the
 * button, or - when that is hidden or masked - what the button puts on the clipboard.
 */
export async function copiedValue(page: Page, copyBtn: Locator): Promise<string> {
  let v = await copyBtn.evaluate((el) => {
    let node: HTMLElement | null = el.parentElement;
    for (let k = 0; k < 4 && node; k++, node = node.parentElement) {
      const input = node.querySelector('input') as HTMLInputElement | null;
      if (input && input.value) return input.value.trim();
      const lines = (node.innerText || '').split('\n').map((x) => x.trim()).filter((x) => x && !/^copy$/i.test(x));
      if (lines.length) return lines[lines.length - 1];
    }
    return '';
  }).catch(() => '');
  if (!v || /\*{3,}|•{3,}/.test(v)) {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin }).catch(() => {});
    await copyBtn.click({ timeout: 5000 }).catch(softFail('MemberAreaPage.ts:25 click { timeout: 5000 }'));
    v = (await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')).trim();
  }
  return v;
}

/**
 * The buyer's member area (after loginToMemberArea), built from the recorded flow:
 *   course card ("Purchased ... <course>") -> lesson video (YouTube iframe, "Play video") -> "Mark as Complete"
 *   "Community" -> the community ("<name> Joined ...") -> "Write something…" -> message -> "Publish post"
 *   -> the post: Like, Comment ("Write a comment…" -> "Send comment"), Reply ("Reply to …" -> "Send reply")
 *   "Account menu" -> "Earn by sharing" -> "Earn by sharing this" -> Copy (the affiliate link)   |   "Account menu" -> "Sign Out"
 * Every wait has a time limit; a missing screen throws with a clear message.
 */
export class MemberAreaPage {
  constructor(readonly page: Page) {}

  private async click(l: Locator, what: string, ms = 15000) {
    if (!(await seen(l, ms))) throw new Error(`Member area: "${what}" not found.`);
    await l.click({ timeout: 8000 });
    await this.page.waitForTimeout(800);
  }

  /** Opens the bought course from the member home (its card reads "Purchased ... <course name>"). */
  async openCourse(courseName?: string) {
    const p = this.page;
    const card = (courseName ? p.getByRole('button', { name: new RegExp(esc(courseName), 'i') }) : p.getByRole('button', { name: /^\s*Purchased\b/i })).first();
    const any = p.getByRole('button', { name: /^\s*Purchased\b/i }).first();
    const target = (await seen(card, 15000)) ? card : any;
    await this.click(target, courseName ? `course "${courseName}"` : 'a purchased course', 5000);
    Logger.info('MEMBER', `Opened course${courseName ? ` "${courseName}"` : ''}`);
  }

  /** Plays the lesson video (YouTube / Vimeo iframe). Returns false when the lesson has no playable video. */
  async playVideo(): Promise<boolean> {
    const p = this.page;
    const frame = p.locator('iframe[src*="youtube"], iframe[src*="vimeo"], iframe[title]').first();
    if (!(await seen(frame, 20000))) { Logger.warn('MEMBER', 'No video frame on the lesson'); return false; }
    const play = frame.contentFrame().getByRole('button', { name: /^\s*Play( video)?\b/i }).first();
    if (!(await seen(play, 15000))) { Logger.warn('MEMBER', 'The video has no Play button (already playing, or blocked)'); return false; }
    await play.click({ timeout: 8000 });
    await p.waitForTimeout(3000);
    Logger.info('MEMBER', 'Video playing');
    return true;
  }

  async markComplete() {
    const p = this.page;
    await this.click(p.getByRole('button', { name: /Mark as Complete/i }).first(), 'Mark as Complete');
    Logger.info('MEMBER', 'Lesson marked complete');
  }

  /** Community tab -> the community by name, or the first one the member has joined. */
  async openCommunity(name?: string) {
    const p = this.page;
    await this.click(p.getByRole('button', { name: /^\s*Community\s*$/i }).first(), 'Community');
    const byName = name ? p.getByRole('button', { name: new RegExp(esc(name), 'i') }).first() : null;
    const joined = p.getByRole('button', { name: /\bJoined\b/i }).first();
    const target = byName && (await seen(byName, 10000)) ? byName : joined;
    await this.click(target, name ? `community "${name}"` : 'a joined community', 10000);
    Logger.info('MEMBER', `Opened community${name ? ` "${name}"` : ''}`);
  }

  /** Writes and publishes a post; returns the post (its "#post-<id>" box). */
  async writePost(text: string): Promise<Locator> {
    const p = this.page;
    await this.click(p.getByRole('button', { name: /Write something/i }).first(), 'Write something…');
    const box = p.getByRole('textbox', { name: /Type your message/i }).first();
    if (!(await seen(box, 10000))) throw new Error('Member area: the post box did not open.');
    await box.fill(text);
    await this.click(p.getByRole('button', { name: /Publish post/i }).first(), 'Publish post');
    const post = p.locator('[id^="post-"]').filter({ hasText: text }).first();
    if (!(await seen(post, 20000))) throw new Error(`Member area: the post "${text}" did not appear after Publish post.`);
    Logger.info('MEMBER', `Post published: ${text}`);
    return post;
  }

  async likePost(post: Locator) {
    await this.click(post.getByRole('button', { name: /^\s*Like\s*$/i }).first(), 'Like (post)');
    Logger.info('MEMBER', 'Post liked');
  }

  /** Comments on the post, then replies to that comment. */
  async commentAndReply(post: Locator, comment: string, reply: string) {
    const p = this.page;
    await this.click(post.getByRole('button', { name: /^\s*Comment\s*$/i }).first(), 'Comment');
    const cbox = p.getByRole('textbox', { name: /Write a comment/i }).first();
    if (!(await seen(cbox, 10000))) throw new Error('Member area: the comment box did not open.');
    await cbox.fill(comment);
    await this.click(p.getByRole('button', { name: /Send comment/i }).first(), 'Send comment');
    const c = p.locator('[id^="comment-"]').filter({ hasText: comment }).first();
    if (!(await seen(c, 15000))) throw new Error(`Member area: the comment "${comment}" did not appear.`);
    Logger.info('MEMBER', `Comment added: ${comment}`);
    await this.click(c.getByRole('button', { name: /^\s*Reply\s*$/i }).first(), 'Reply');
    const rbox = p.getByRole('textbox', { name: /^Reply to/i }).first();
    if (!(await seen(rbox, 10000))) throw new Error('Member area: the reply box did not open.');
    await rbox.fill(reply);
    await this.click(p.getByRole('button', { name: /Send reply/i }).first(), 'Send reply');
    if (!(await seen(p.getByText(reply).first(), 15000))) throw new Error(`Member area: the reply "${reply}" did not appear.`);
    Logger.info('MEMBER', `Reply added: ${reply}`);
  }

  /** Account menu -> Earn by sharing -> "Earn by sharing this" (first product) -> Copy: the buyer's affiliate link. */
  async earnBySharingLink(): Promise<string> {
    const p = this.page;
    await this.click(p.getByRole('button', { name: /Account menu/i }).first(), 'Account menu');
    await this.click(p.getByRole('button', { name: /^\s*Earn by sharing\s*$/i }).first(), 'Earn by sharing');
    await this.click(p.getByRole('button', { name: /^\s*Earn by sharing this/i }).first(), 'Earn by sharing this');
    const copy = p.getByRole('button', { name: /^\s*Copy\s*$/i }).first();
    if (!(await seen(copy, 10000))) throw new Error('Member area: Earn by sharing shows no link to copy - the product\'s affiliate / sharing program is probably not set up (product setup needed).');
    const link = await copiedValue(p, copy);
    if (!/^https?:\/\//i.test(link)) throw new Error(`Member area: the Earn by sharing link could not be read (got "${link.slice(0, 80)}").`);
    Logger.info('MEMBER', `Earn by sharing link: ${link}`);
    await p.keyboard.press('Escape').catch(() => {});
    return link;
  }

  async signOut() {
    const p = this.page;
    await this.click(p.getByRole('button', { name: /Account menu/i }).first(), 'Account menu');
    await this.click(p.getByRole('button', { name: /^\s*Sign Out\s*$/i }).first(), 'Sign Out');
    const loggedOut = await p.waitForURL((u) => /\/login\b/i.test(u.pathname), { timeout: 20000 }).then(() => true)
      .catch(async () => seen(p.locator('input[type="password"]').first(), 5000));
    if (!loggedOut) throw new Error('Member area: still logged in after Sign Out.');
    Logger.info('MEMBER', 'Signed out');
  }
}
