import { test, expect, Page } from '@playwright/test';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { Logger } from '../utils/logger';
import { TestContext } from '../utils/test-context';
import { generateRandomLetters } from '../utils/helpers';
import { LoginPage } from '../pages/LoginPage';
import { FlexiBlogPage } from '../pages/FlexiBlogPage';
import { FlowReporter } from '../utils/flow-reporter';

/**
 * FLEXI BLOGS - full end-to-end on the Test account, with DIFFERENT details every run + the live blog's performance:
 *   Apps -> Launch -> New blog (name, address, design category + template) -> onboarding (business details or skip)
 *   -> Settings (tagline, about) -> post 1 PUBLISHED (intro, H2, bullet list, excerpt, category, tags, focus keyphrase;
 *   SEO checklist read) -> post 2 kept as DRAFT -> Posts list (1 published + 1 draft), Categories
 *   -> every section opens (Home, Content plan, Your business, Research, Improve posts, Results, Readers, Calendar,
 *   Media, Pages, Integrations, Webhooks, Publishing status...)
 *   -> LIVE: blog home lists post 1 (not the draft); post page: H1, H2, list, meta description = excerpt, canonical,
 *   robots, Open Graph, lang; sitemap.xml / RSS / robots.txt; draft address not public
 *   -> PERFORMANCE (fresh visitors, desktop + mobile): server time, first paint, page load, size, requests, cache,
 *   images without alt, render-blocking scripts.
 *   npm run blog:full   (BLOG_CATEGORY=Business|Tech|Lifestyle..., BLOG_TEMPLATE=<template name>)
 */
const POOLS = {
  niche: ['healthy breakfasts', 'home workouts', 'personal finance', 'indoor plants', 'freelance writing', 'budget travel', 'baking bread'],
  category: ['Business', 'Lifestyle', 'Tech', 'Personal', 'Education', 'Magazine'],
  tone: ['Friendly and simple', 'Expert but warm', 'Short and practical'],
};
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** what a fresh visitor measures on a page (desktop or mobile) */
async function measure(page: Page, url: string) {
  const resp = await page.goto(url, { waitUntil: 'load', timeout: 60000 }).catch(() => null);
  await page.waitForTimeout(1500);
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const fcp = performance.getEntriesByName('first-contentful-paint')[0] as PerformanceEntry | undefined;
    const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const kb = Math.round((res.reduce((a, r) => a + (r.transferSize || 0), 0) + (nav?.transferSize || 0)) / 1024);
    const blocking = Array.from(document.querySelectorAll('head script[src]:not([async]):not([defer]):not([type="module"])')).map((s) => (s as HTMLScriptElement).src.slice(0, 80));
    const imgsNoAlt = Array.from(document.images).filter((i) => !i.getAttribute('alt')).length;
    return { ttfb: Math.round(nav ? nav.responseStart - nav.requestStart : -1), fcp: Math.round(fcp ? fcp.startTime : -1), domReady: Math.round(nav ? nav.domContentLoadedEventEnd : -1), load: Math.round(nav ? nav.loadEventEnd : -1), requests: res.length + 1, kb, blocking, images: document.images.length, imgsNoAlt };
  });
  const h = resp?.headers() || {};
  return { status: resp?.status() || 0, cache: h['cf-cache-status'] || h['x-cache'] || '', cacheControl: h['cache-control'] || '', ...m };
}

test.describe('Flexi Blogs', () => {
  test('blog: create, design, settings, posts (published + draft), sections, live SEO + performance', async ({ page, browser }) => {
    test.setTimeout(40 * 60 * 1000);
    const ctx = new TestContext('regular');
    const r = FlowReporter.keep('blogRand', () => generateRandomLetters(5));
    const niche = FlowReporter.keep('blogNiche', () => pick(POOLS.niche));
    const designCat = process.env.BLOG_CATEGORY || FlowReporter.keep('blogCat', () => pick(POOLS.category));
    const blogName = `QA Blog ${niche} ${r}`;
    const post1 = { title: `${niche.replace(/^\w/, (c) => c.toUpperCase())}: 5 simple tips (${r})`, keyphrase: niche };
    const post2Title = `Draft: more about ${niche} ${r}`;
    const flow = new FlowReporter('Flexi Blogs - full test', 9, { Blog: blogName, Design: `${designCat}${process.env.BLOG_TEMPLATE ? ` / ${process.env.BLOG_TEMPLATE}` : ''}`, 'Post 1': post1.title });
    const problems: string[] = [];
    const check = (ok: boolean | 'warn', text: string) => { console.log(`>>> CHECK ${ok === true ? '✅' : ok === 'warn' ? '⚠️' : '❌'} ${text}`); if (ok === false) problems.push(text); };
    const blog = new FlexiBlogPage();

    await flow.step('Log in', async () => { const l = new LoginPage(page, ctx); await l.openLogin(); await l.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
    await flow.step('Apps -> Launch Flexi Blogs (signed in by itself)', () => blog.launch(page));
    const created = await flow.step(`New blog: name, address, design (${designCat})`, async () => {
      const c = await blog.createBlog(blogName, { category: designCat, template: process.env.BLOG_TEMPLATE });
      check(/^[a-z0-9-]+$/.test(c.address), `Address made from the name ("${c.address}")`);
      await blog.onboarding({ who: `People who love ${niche}`, sell: `Guides and tips about ${niche}`, sound: pick(POOLS.tone), where: 'Readers mostly in India' });
      return c;
    });
    await flow.step('Settings: tagline + about', () => blog.general({ tagline: `Everything about ${niche}`, about: `QA test blog ${r} about ${niche}.` }));
    const p1 = await flow.step('Post 1: write (intro, H2, list), settings (excerpt, category, tags, keyphrase), publish', async () => {
      const res = await blog.newPost({ title: post1.title, intro: `This post shares simple ${niche} tips you can start today. It is an automated QA post (${r}).`, heading: `Why ${niche} matters`, bullets: [`Start small with ${niche}`, 'Keep a weekly routine', 'Track what works'], outro: 'Thanks for reading - more posts coming soon.', excerpt: `Five simple ${niche} tips you can use today - a short, practical guide written for beginners (QA ${r}).`, category: `QA ${niche}`, tags: ['qa-test', niche.split(' ')[0]], keyphrase: post1.keyphrase });
      Logger.info('BLOG', `SEO checklist: ${res.seo}`);
      check(res.published, 'Post 1 is published');
      check(!!res.slug, `Post 1 web address "${res.slug}"`);
      return res;
    });
    const p2 = await flow.step('Post 2: kept as a draft', () => blog.newPost({ title: post2Title, intro: `A draft about ${niche}.`, heading: 'Coming soon', bullets: ['One', 'Two'], publish: false }));

    await flow.step('Posts list (1 published + 1 draft) and every section opens', async () => {
      await blog.go('/app/posts');
      const posts = await blog.mainText();
      check(posts.includes(post1.title), 'Posts list shows post 1');
      check(posts.includes(post2Title), 'Posts list shows the draft');
      const sections: [string, RegExp][] = [['/app', /home|write|post/i], ['/app/content-plan', /plan|topic|idea/i], ['/app/categories', new RegExp(`QA ${niche}|categor`, 'i')], ['/app/knowledge', /business|who you help/i], ['/app/growth/research', /research|keyword|topic/i],
        ['/app/growth/site-optimizer', /improve|optimi|post/i], ['/app/results', /result|view|reader|traffic/i], ['/app/subscribers', /reader|subscriber/i], ['/app/calendar', /calendar|schedule|month/i], ['/app/media', /media|image|upload/i], ['/app/pages', /page/i], ['/app/integrations', /integration|connect/i], ['/app/webhooks', /webhook/i], ['/app/publishing', /publish/i]];
      for (const [path, re] of sections) {
        await blog.go(path);
        const t = await blog.mainText();
        const err = /something went wrong|not found|error 500|page could not/i.test(t);
        check(!err && re.test(t) ? true : err ? false : 'warn', `${path} opens${err ? ' - shows an ERROR' : re.test(t) ? '' : ` (expected content not seen: "${t.slice(0, 80)}")`}`);
      }
    });

    const liveHome = await flow.step('Live blog: home lists post 1 (not the draft), post page SEO, sitemap / RSS / robots', async () => {
      const home = await blog.liveBlogUrl();
      expect(home, 'No "View blog" address').toMatch(/^https?:\/\//);
      const v = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      try {
        const vp = await v.newPage();
        await vp.goto(home, { waitUntil: 'domcontentloaded', timeout: 60000 }); await vp.waitForTimeout(3000);
        const homeText = ((await vp.locator('body').innerText().catch(() => '')) || '');
        check(homeText.includes(post1.title) || homeText.includes(post1.title.slice(0, 30)), `Blog home lists post 1 (${home})`);
        check(!homeText.includes(post2Title), 'Blog home does NOT show the draft');
        check(homeText.includes(`Everything about ${niche}`) ? true : 'warn', 'Blog home shows the tagline');
        const postUrl = `${home.replace(/\/$/, '')}/${p1.slug}`;
        const resp = await vp.goto(postUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
        check(resp?.status() === 200, `Post 1 page HTTP ${resp?.status()} (${postUrl})`);
        const seo = await vp.evaluate(() => ({ title: document.title, desc: document.querySelector('meta[name=description]')?.getAttribute('content') || '', canonical: document.querySelector('link[rel=canonical]')?.getAttribute('href') || '', robots: document.querySelector('meta[name=robots]')?.getAttribute('content') || '', og: document.querySelector('meta[property="og:title"]')?.getAttribute('content') || '', ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '', lang: document.documentElement.lang, h1: Array.from(document.querySelectorAll('h1')).map((h) => (h.textContent || '').trim()), h2: Array.from(document.querySelectorAll('h2')).map((h) => (h.textContent || '').trim()), li: Array.from(document.querySelectorAll('article li, main li')).map((l) => (l.textContent || '').trim()), viewport: !!document.querySelector('meta[name=viewport]'), jsonld: document.querySelectorAll('script[type="application/ld+json"]').length }));
        Logger.info('BLOG', `Post SEO: ${JSON.stringify(seo).slice(0, 600)}`);
        check(seo.h1.length === 1 && seo.h1[0].includes(post1.title.slice(0, 20)), `One H1 with the post title (${seo.h1.join(' | ')})`);
        check(seo.h2.some((h) => h.includes(`Why ${niche} matters`)), 'The H2 written in the editor is on the page');
        check(seo.li.some((l) => l.includes('Keep a weekly routine')), 'The bullet list is on the page');
        check(seo.desc.includes(`Five simple ${niche} tips`), `Meta description = the excerpt ("${seo.desc.slice(0, 70)}")`);
        check(seo.canonical === postUrl || seo.canonical.endsWith(`/${p1.slug}`), `Canonical = the post address (${seo.canonical})`);
        check(!/noindex/i.test(seo.robots), `Robots allow indexing ("${seo.robots}")`);
        check(!!seo.og && seo.viewport && !!seo.lang, `Open Graph title / viewport / lang present (og "${seo.og}", lang ${seo.lang})`);
        check(seo.jsonld > 0 ? true : 'warn', `Structured data (JSON-LD) blocks: ${seo.jsonld}`);
        // sitemap: an index of sub-sitemaps (posts-1.xml, categories-1.xml...) - post 1 must be in the posts one
        {
          const u = home.replace(/\/$/, '') + '/sitemap.xml';
          const x = await vp.request.get(u, { timeout: 20000 }).catch(() => null);
          let body = x ? await x.text().catch(() => '') : '';
          const subs = [...body.matchAll(/<loc>([^<]*posts[^<]*\.xml)<\/loc>/g)].map((m) => m[1]);
          for (const s of subs.slice(0, 3)) { const y = await vp.request.get(s, { timeout: 20000 }).catch(() => null); if (y) body += await y.text().catch(() => ''); }
          check(x?.status() === 200 && /<urlset|<sitemapindex/.test(body), `sitemap: ${u} -> HTTP ${x?.status() || 'no answer'}${subs.length ? ` (index -> ${subs.length} posts sitemap)` : ''}`);
          check(body.includes(p1.slug) ? true : 'warn', `Sitemap lists post 1${body.includes(p1.slug) ? '' : ' - not yet (it may update a little later)'}`);
        }
        {
          const u = home.replace(/\/$/, '') + '/rss.xml';
          const x = await vp.request.get(u, { timeout: 20000 }).catch(() => null);
          const body = x ? await x.text().catch(() => '') : '';
          check(x?.status() === 200 && /<rss|<feed/.test(body) && body.includes(p1.slug), `RSS feed: ${u} -> HTTP ${x?.status() || 'no answer'}${body.includes(p1.slug) ? ' (lists post 1)' : ' (post 1 missing)'}`);
        }
        const draft = await vp.request.get(`${home.replace(/\/$/, '')}/${p2.slug}`, { timeout: 20000 }).catch(() => null);
        check(!draft || draft.status() >= 400 || !(await draft.text()).includes(post2Title), `The draft's address is not public (HTTP ${draft?.status() || '-'})`);
      } finally { await v.close(); }
      return home;
    });

    await flow.step('Performance: fresh visitors on desktop + mobile (blog home + post 1)', async () => {
      const postUrl = `${liveHome.replace(/\/$/, '')}/${p1.slug}`;
      for (const [device, opts] of [['desktop', { viewport: { width: 1366, height: 900 } }], ['mobile', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' }]] as const) {
        for (const [what, url] of [['home', liveHome], ['post', postUrl]] as const) {
          const c = await browser.newContext({ ...opts, storageState: { cookies: [], origins: [] } });
          try {
            const m = await measure(await c.newPage(), url);
            Logger.info('BLOG', `PERF ${device} ${what}: HTTP ${m.status}, server ${m.ttfb} ms, first paint ${m.fcp} ms, DOM ready ${m.domReady} ms, loaded ${m.load} ms, ${m.kb} KB, ${m.requests} requests, cache ${m.cache || '-'} (${m.cacheControl || 'no Cache-Control'}), images ${m.images} (${m.imgsNoAlt} without alt), render-blocking ${m.blocking.length}`);
            check(m.status === 200, `${device} ${what}: HTTP ${m.status}`);
            check(m.fcp > 0 && m.fcp < 2500 ? true : 'warn', `${device} ${what}: first paint ${m.fcp} ms (good < 1800, needs work > 3000)`);
            check(m.load > 0 && m.load < 5000 ? true : 'warn', `${device} ${what}: loaded in ${m.load} ms, ${m.kb} KB, ${m.requests} requests`);
            check(m.imgsNoAlt === 0 ? true : 'warn', `${device} ${what}: images without alt text: ${m.imgsNoAlt} of ${m.images}`);
            if (m.blocking.length) check('warn', `${device} ${what}: render-blocking scripts in <head>: ${m.blocking.join(', ')}`);
          } finally { await c.close(); }
        }
      }
    });

    if (problems.length) { console.log(`\n>>> ${problems.length} CHECK(S) FAILED:\n${problems.map((p, i) => `    ${i + 1}. ${p}`).join('\n')}`); expect(problems, 'Blog checks failed').toEqual([]); }
    flow.completed({ Blog: `${blogName} (${created.address}, ${created.template})`, Live: liveHome });
  });
});
