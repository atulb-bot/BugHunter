import { Page, BrowserContext, expect } from '@playwright/test';
import { Logger } from '../utils/logger';
import { APP_URL } from '../utils/account-profile';
import { seen } from '../utils/wait';
import { softFail } from '../utils/soft';

/**
 * Flexi Blogs (Apps -> Flexi Blogs -> Launch = its own app, blogapp.flexifunnels.com, signed in by the hand-off), as
 * explored on the Test account:
 *   /app/blogs "Your blogs" -> New blog: Step 1 name + address (blogapp.flexifunnels.com/s/<address>) -> Step 2 pick a
 *   design (category + style filters, 29 templates) -> "Create blog with <template>" -> /app/first-win onboarding
 *   ("What does your business do?" -> Looks right / Skip for now)
 *   sections: /app (Home) · /app/posts · /app/content-plan · /app/categories · /app/pages · /app/media · /app/calendar ·
 *   /app/knowledge · /app/growth/research · /app/growth/site-optimizer · /app/results · /app/subscribers · /app/settings ...
 *   post: /app/posts/new -> "Post title" -> Create draft -> editor (toolbar: Heading 2/3, lists, quote, link, image,
 *   YouTube, embed, CTA, poll, quiz, table, AI) + "Post settings" (web address, cover, layout, excerpt, category, tags,
 *   focus keyphrase, TL;DR, SEO checklist) -> Publish -> "One small thing before you publish" -> Publish anyway
 *   live: https://<sub>.flexifunnels.com/<blog address>/<post address>
 */
export class FlexiBlogPage {
  page!: Page;
  base = '';
  constructor(page?: Page) { if (page) this.page = page; }
  private log(m: string) { Logger.info('BLOG', m); }
  private main() { return this.page.locator('main'); }

  /** Apps -> Flexi Blogs -> Launch: the blog app opens (new tab) and signs in by itself. */
  async launch(appTab: Page): Promise<Page> {
    await appTab.goto(`${APP_URL}/apps`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await appTab.getByRole('button', { name: 'Reject All' }).click({ timeout: 3000 }).catch(() => { /* no cookie banner */ });
    const launch = appTab.getByRole('heading', { name: /^\s*(Flexi )?Blogs?\s*$/ }).first().locator('xpath=following::a[normalize-space(.)="Launch"][1]');
    await expect(launch, 'No "Flexi Blogs" app on the Apps page').toBeVisible({ timeout: 30000 });
    const ctx: BrowserContext = appTab.context();
    const pop = ctx.waitForEvent('page', { timeout: 15000 }).catch(() => null);
    await launch.click();
    this.page = (await pop) || appTab;
    for (let i = 0; i < 60 && /\/auth\/login|\/login/.test(this.page.url()); i++) await this.page.waitForTimeout(1000);
    await expect(this.page.getByRole('heading', { name: 'Your blogs' }), 'Flexi Blogs did not open on "Your blogs"').toBeVisible({ timeout: 60000 });
    this.base = new URL(this.page.url()).origin;
    this.log(`Opened ${this.base}`);
    return this.page;
  }

  /** New blog -> name (+ address) -> design (category filter, a template by name or the first in that filter). */
  async createBlog(name: string, o: { category?: string; template?: string } = {}): Promise<{ address: string; template: string }> {
    const p = this.page;
    await p.getByRole('button', { name: 'New blog', exact: true }).click({ timeout: 15000 });
    const dlg = p.getByRole('dialog', { name: 'New blog' });
    await expect(dlg, 'The "New blog" dialog did not open').toBeVisible({ timeout: 10000 });
    await dlg.getByRole('textbox', { name: 'Blog name' }).fill(name);
    await p.waitForTimeout(1000);
    const address = await dlg.getByRole('textbox', { name: 'Address' }).inputValue();
    await dlg.getByRole('button', { name: /Next: pick a design/i }).click();
    const design = p.getByRole('dialog', { name: 'Pick a design' });
    await expect(design, 'The "Pick a design" step did not open').toBeVisible({ timeout: 10000 });
    if (o.category) await design.getByRole('group', { name: /category/i }).getByRole('button', { name: o.category, exact: true }).click().catch(softFail(`blog design category ${o.category}`));
    await p.waitForTimeout(1200);
    const radios = design.getByRole('radio');
    const target = o.template ? radios.filter({ hasText: o.template }).first() : radios.first();
    if (await seen(target, 5000)) await target.click({ force: true }).catch(softFail('blog pick template'));
    const create = design.getByRole('button', { name: /^Create blog/ });
    const template = ((await create.innerText().catch(() => '')) || '').replace(/^Create blog with\s*/i, '').trim();
    await create.click({ timeout: 10000 });
    await p.waitForURL(/\/app(\/first-win)?(\?|$|\/)/, { timeout: 60000 });
    this.log(`Blog created: "${name}" (${address}, design ${template})`);
    return { address, template };
  }

  /** First-article onboarding: fill "what does your business do" (optional) or Skip for now. */
  async onboarding(o: { who?: string; sell?: string; sound?: string; where?: string } = {}) {
    const p = this.page;
    const skip = p.getByRole('button', { name: 'Skip for now' });
    if (!(await seen(skip, 8000))) return;
    if (o.who) {
      await p.getByRole('textbox', { name: 'Who you help' }).fill(o.who).catch(softFail('blog onboarding who'));
      if (o.sell) await p.getByRole('textbox', { name: 'What you sell' }).fill(o.sell).catch(softFail('blog onboarding sell'));
      if (o.sound) await p.getByRole('textbox', { name: 'How you sound' }).fill(o.sound).catch(softFail('blog onboarding sound'));
      if (o.where) await p.getByRole('textbox', { name: 'Where your readers are' }).fill(o.where).catch(softFail('blog onboarding where'));
      const right = p.getByRole('button', { name: 'Looks right' });
      if (await right.isEnabled().catch(() => false)) { await right.click(); await p.waitForTimeout(3000); this.log('Onboarding: business details saved'); return; }
    }
    await skip.click();
    await p.waitForTimeout(2500);
    this.log('Onboarding skipped');
  }

  async go(path: string) {
    await this.page.goto(this.base + path, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await this.page.waitForTimeout(3500);
  }
  /** the page's main text (some pages, e.g. Publishing status, are not inside <main>: then the whole page minus the sidebar) */
  async mainText(): Promise<string> {
    const m = ((await this.main().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (m) return m;
    return ((await this.page.locator('body').innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
  }

  /** Settings -> General: tagline + about -> Save changes. */
  async general(o: { tagline?: string; about?: string }) {
    await this.go('/app/settings');
    if (o.tagline !== undefined) await this.main().getByRole('textbox', { name: /^Tagline/ }).fill(o.tagline);
    if (o.about !== undefined) await this.main().getByRole('textbox', { name: /^About/ }).fill(o.about);
    await this.main().getByRole('button', { name: 'Save changes' }).first().click({ timeout: 10000 });
    await this.page.waitForTimeout(2500);
    this.log(`Settings saved: tagline "${o.tagline || ''}"`);
  }

  /**
   * New post -> title -> Create draft -> body (paragraph, H2, bullet list) -> Post settings (excerpt, category, tags,
   * focus keyphrase) -> Publish (or keep as draft). Returns the post's web address.
   */
  async newPost(o: { title: string; intro: string; heading: string; bullets: string[]; outro?: string; excerpt?: string; category?: string; tags?: string[]; keyphrase?: string; publish?: boolean }): Promise<{ slug: string; published: boolean; seo: string }> {
    const p = this.page;
    await this.go('/app/posts/new');
    await this.main().getByRole('textbox', { name: 'Post title' }).fill(o.title);
    await p.waitForTimeout(1500);
    await this.main().getByRole('button', { name: 'Create draft' }).click({ timeout: 10000 });
    const body = this.main().getByRole('textbox', { name: 'Article content' });
    await expect(body, 'The post editor did not open').toBeVisible({ timeout: 30000 });
    // body: intro paragraph -> Heading 2 -> bullet list -> outro paragraph
    await body.click();
    await p.keyboard.type(o.intro);
    await p.keyboard.press('Enter');
    await this.main().getByRole('button', { name: 'Heading 2' }).click().catch(softFail('blog H2 button'));
    await p.keyboard.type(o.heading);
    await p.keyboard.press('Enter');
    await this.main().getByRole('button', { name: 'Bullet list' }).click().catch(softFail('blog bullet list button'));
    for (const [i, bl] of o.bullets.entries()) { await p.keyboard.type(bl); if (i < o.bullets.length - 1) await p.keyboard.press('Enter'); }
    await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
    if (o.outro) await p.keyboard.type(o.outro);
    await p.waitForTimeout(1500);
    // Post settings
    await this.main().getByRole('button', { name: 'Post settings' }).click({ timeout: 10000 });
    const panel = p.getByRole('dialog', { name: 'Post settings' }); // (its Close button is an icon with an aria-label)
    await expect(panel, 'The "Post settings" panel did not open').toBeVisible({ timeout: 10000 });
    const slug = await panel.getByRole('textbox', { name: 'Web address' }).inputValue().catch(() => '');
    if (o.excerpt) await panel.getByRole('textbox', { name: 'Excerpt' }).fill(o.excerpt);
    if (o.category) {
      const cat = panel.getByRole('checkbox', { name: o.category });
      if (await seen(cat, 1500)) await cat.check().catch(softFail('blog category tick'));
      else { await panel.getByRole('textbox', { name: 'New category name' }).fill(o.category); await panel.getByRole('button', { name: 'Add', exact: true }).click().catch(softFail('blog add category')); }
    }
    for (const t of o.tags || []) { const tb = panel.getByRole('textbox', { name: 'Add a tag' }); await tb.fill(t); await tb.press('Enter'); await p.waitForTimeout(400); }
    if (o.keyphrase) await panel.getByRole('textbox', { name: 'Focus keyphrase' }).fill(o.keyphrase);
    await p.waitForTimeout(1500);
    const seo = ((await panel.innerText().catch(() => '')) || '').split('\n').filter((l) => /^[✓○]/.test(l.trim())).join(' | ');
    await panel.getByRole('button', { name: 'Close' }).first().click().catch(() => p.keyboard.press('Escape'));
    await p.waitForTimeout(1000);
    let published = false;
    if (o.publish !== false) {
      await this.main().getByRole('button', { name: 'Publish', exact: true }).click({ timeout: 10000 });
      const anyway = p.getByRole('button', { name: 'Publish anyway' });
      if (await seen(anyway, 4000)) await anyway.click();
      published = await seen(p.getByText(/Published|is live|View post/i).first(), 20000);
    } else await p.waitForTimeout(2000);
    this.log(`Post "${o.title}" (${slug}) ${o.publish === false ? 'kept as draft' : published ? 'published' : 'publish clicked (not confirmed)'}`);
    return { slug, published, seo };
  }

  /** "View blog" link = the live blog address. */
  async liveBlogUrl(): Promise<string> {
    await this.go('/app');
    return (await this.page.getByRole('link', { name: 'View blog' }).first().getAttribute('href').catch(() => '')) || '';
  }
}
