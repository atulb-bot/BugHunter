---
feature: Flexi Blogs
keywords: \bblogs?\b|blogapp|post editor|excerpt|permalink|sitemap|rss|content plan|focus keyphrase|blog performance|blog seo
---
<!--
FEATURE GUIDE - read by BugHunter (agent/lib/guides.mts). Source: exploration of the live app on the Test account
(2026-12-02) + the automated test tests/flexi-blog.spec.ts / pages/FlexiBlogPage.ts, which passed end to end.
No personal data in here.
-->

## Flexi Blogs rules (short)
- App: Apps -> Flexi Blogs -> Launch = its OWN app (blogapp.flexifunnels.com), signed in by a hand-off from the main
  account (opens in a new tab, /auth/login -> /app/blogs "Your blogs"). Each blog has its own posts, design and address.
- New blog: Step 1 "Blog name" + "Address" (made from the name; preview address blogapp.flexifunnels.com/s/<address>;
  own domain later in Settings -> Address & domain) -> Step 2 "Pick a design" (category filter: New, Magazine,
  Personal, Lifestyle, Tech, Creator, Business, Community, Education; style filter; 29 templates) -> "Create blog with
  <template>" -> onboarding /app/first-win ("What does your business do?": Your website, Who you help, What you sell,
  How you sound, Where your readers are -> Looks right / Skip for now).
- Live blog: https://<sub>.flexifunnels.com/<blog address>; post: .../<blog address>/<post address>. Drafts are NOT
  public (404). sitemap.xml is an INDEX -> sitemaps/posts-1.xml (+ categories, tags, authors, pages); RSS at rss.xml
  (/feed is 404).
- Ready-made test: npm run blog:full (dashboard card "Flexi Blogs: full test + live SEO and performance"). For a quick
  speed / SEO look at a published blog use the page_check tool with the blog / post URL.

## Sections (sidebar, per selected blog)
- Write: Home /app, Posts /app/posts, Content plan /app/content-plan; advanced: Pages /app/pages, Media /app/media,
  Calendar /app/calendar, Quick draft, Translations, Categories /app/categories, Series.
- Grow: Your business /app/knowledge, Research /app/growth/research, Improve posts /app/growth/site-optimizer,
  Results /app/results, Readers /app/subscribers; advanced: Autopilot, Integrations, Webhooks, Import, Starter kits,
  Agency, Team /app/members, Authors, Publishing status /app/publishing (public page checks "Verified live" per
  address, publishing inbox - this page is NOT inside <main>), AI budget & usage.
- Settings /app/settings: Your data, Activity log, Consent & privacy, Legal pages, Account security, General (Blog
  name, Tagline, About, images, Time zone, Language, Save changes), Publishing, Appearance, Address & domain, SEO,
  Permalinks, Redirects, Code & subscribe; "Clear cache", "Republish site". The selected blog is switched with
  combobox "Switch blog" (the app remembers the last blog opened).

## Post editor
- /app/posts/new -> textbox "Post title" (checks similar content) -> "Create draft" -> editor: textbox "Article
  content" (contenteditable); toolbar Paragraph, Heading 2/3/4, Bold, Italic, Underline, Strikethrough, Link, Bullet
  list, Numbered list, Quote, Code block, Divider, Align, Image, YouTube video, Embed code (FlexiFunnels form,
  checkout...), CTA button, Insert Poll / Quiz / Calculator / Comparison / Before-after / table, AI, Outline, Draft the
  post; top: Optimize, Add pictures, "Post settings", preview, "Publish".
- Post settings = dialog "Post settings" (its Close is an icon button): Publish, Schedule for later, Version history,
  "Web address", cover image, Post layout (default / standard / wide / full bleed / split / minimal / landing),
  "Excerpt" (+ Generate), categories ("New category name" + Add), tags ("Add a tag", Suggest), "Focus keyphrase",
  "Answer-first summary (TL;DR)", SEO & answer checklist (keyphrase in title / slug / first paragraph / heading, title
  30-60, description 120-160, readable sentences, links, image alt, heading order, word count, FAQ).
- Publish -> dialog "One small thing before you publish" (e.g. no excerpt) -> "Publish anyway" / "Not yet".

## Test-case catalogue
- New blog with each design category / template; address rules (spaces, duplicates); onboarding fill vs skip.
- Settings: name / tagline / about / time zone / language saved and shown on the live home; clear cache; republish.
- Posts: publish, draft, schedule for later, version history; every toolbar block renders on the live page; categories
  / tags pages; excerpt = meta description; web address change -> old address redirect.
- Live SEO: one H1, H2s, canonical, robots index, Open Graph, JSON-LD, lang, sitemap index lists the post, RSS lists
  it, draft address 404.
- Performance (fresh desktop + mobile visitor): server time, first paint, load, KB, requests, cache HIT, images
  without alt, render-blocking scripts.
- Every section opens without an error; Readers / Results count visits; webhooks / integrations fire on publish.

## Bugs / observations
- 2026-12-02: the editor's SEO checklist shows "Description length (0)" although the excerpt is filled - the live
  page's meta description IS the excerpt (checklist display only).
- 2026-12-02: mobile post load ~2.8 s vs ~1 s on desktop with the same 14 KB (one slow resource) - re-measure.
- Measured 2026-12-02 (Cloudflare cache HIT): desktop home paint 300 ms / load 648 ms, post paint 264 ms / load 960 ms;
  mobile home 356 / 867 ms, post 352 / 2844 ms; 11-14 KB, 5-6 requests, no render-blocking scripts.

## Automation notes
- pages/FlexiBlogPage.ts: launch(appTab) -> blog app page, createBlog(name, {category, template}) -> {address,
  template}, onboarding({who, sell, sound, where}), general({tagline, about}), newPost({title, intro, heading, bullets,
  outro, excerpt, category, tags, keyphrase, publish}) -> {slug, published, seo}, go(path), mainText(), liveBlogUrl().
