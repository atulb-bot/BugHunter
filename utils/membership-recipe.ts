import { test, expect, BrowserContext, Page } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { MembershipPage, CourseConfig, CommunityConfig, PricingInterval, buildLessons } from '../pages/MembershipPage';
import { MembershipSettingsPage, runCourseSettings, courseSettingsSteps } from '../pages/MembershipSettingsPage';
import { generateRandomLetters } from './helpers';
import { TEST_CREDENTIALS } from '../config/test-credentials';
import { TestContext } from './test-context';
import { FlowReporter, keep } from './flow-reporter';
import { quizQuestions, courseIdea } from './ai-prompts';
import { openSharedContext, markTestFinished, holdWindowOpenAtEnd, ensureLoggedIn } from './shared-window';
import { ME, testEmail } from './my-details';
import { MemberAreaPage } from '../pages/MemberAreaPage';
import { Logger } from './logger';

/**
 * MEMBERSHIP RECIPES - describe WHAT to build, the engine does the steps.
 *
 *   defineMembershipRecipe({
 *     id: 'community-create', title: 'Membership: communities + settings',
 *     project: 'new',
 *     communities: [{ title: 'Private Sub', visibility: 'private', kind: 'standalone', access: 'paid', pricing: 'subscription', price: '19' }],
 *     settings: true,
 *   });
 *
 * Order of the steps (each one only when the recipe asks for it):
 *   login -> new project (or open QA_PROJECT_NAME) -> courses (+ module + lessons) -> course settings on THIS project
 *   -> communities -> member added by hand -> live mock test -> publish + buy each paid product -> buyer logs in to
 *   the member area. Settings that fail don't stop the run; they are listed at the end.
 * Names stay the same on Resume (keep()). The test title is "recipe <id>: <title>", so an npm script runs one recipe with
 *   playwright test tests/membership-recipes.spec.ts -g "recipe <id>:"
 */
export interface RecipeCourse {
  title: string;
  pricing: 'free' | 'one_time' | 'subscription';
  price?: string;
  interval?: PricingInterval;
  currency?: 'USD' | 'INR';
  /** lessons in its module (default 1) */
  lessons?: number;
  /** "Create Using AI": the AI writes the course (name, modules, lessons) from a topic + notes - no module step;
   *  only on accounts with AI course creation switched on */
  ai?: boolean;
}
export interface RecipeCommunity {
  title: string;
  visibility: 'public' | 'private';
  kind: 'standalone' | 'course';
  /** standalone only */
  access?: 'free' | 'paid';
  pricing?: 'one_time' | 'subscription';
  price?: string;
  interval?: PricingInterval;
  /** course-linked: which course of the recipe (index, default 0); on an existing project: MEMBERSHIP_COURSE */
  course?: number;
}
export interface MembershipRecipe {
  /** short key: npm script "membership:<id>" and test title "recipe <id>: ..." */
  id: string;
  title: string;
  /** 'existing' = the project typed on the dashboard (QA_PROJECT_NAME), with MEMBERSHIP_COURSE as its course */
  project: 'new' | 'existing';
  courses?: RecipeCourse[];
  communities?: RecipeCommunity[];
  /** template, certificate, gamification, quiz (first course's lesson, if there is one), member menus */
  settings?: boolean;
  /** Members -> Invite Members, with access to every product */
  member?: boolean;
  /** live mock test (also when MOCK_TEST=1) */
  mockTest?: boolean;
  /** 'paid' = publish + buy every paid course / standalone community the recipe created; 'existing-course' = buy MEMBERSHIP_COURSE */
  buy?: 'none' | 'paid' | 'existing-course';
  /** run only when this env var is "1" (else skipped, e.g. MOCK_TEST for work-in-progress features) */
  onlyWhen?: string;
  /** after the FIRST purchase, in that buyer's member area: open the course, play its video, mark the lesson complete, open
   *  the community, post + like + comment + reply, copy the "Earn by sharing" link and buy through it in a brand-new browser
   *  (no cookies), then sign out. Each check is soft: failures are listed at the end. Needs buy: 'paid' / 'existing-course'. */
  memberChecks?: boolean;
  /** price everything in this currency (a course can still set its own). INR: gateway Razorpay or Cashfree (INR_GATEWAY,
   *  dashboard field "Payment gateway") and the buyer pays BY HAND in the gateway's window; USD: Stripe test card. */
  currency?: 'USD' | 'INR';
  /** quick test: only the essentials on each form (course: name, summary, instructor if asked, price; community: no image) */
  quick?: boolean;
}

const ORIGINAL_MEMBERSHIP_GATEWAY = process.env.MEMBERSHIP_GATEWAY;
/** The gateway for a currency: INR -> Razorpay (default) / Cashfree from INR_GATEWAY; USD -> Stripe. */
const gatewayFor = (currency: 'USD' | 'INR'): 'stripe' | 'razorpay' | 'cashfree' =>
  currency === 'INR' ? (process.env.INR_GATEWAY === 'cashfree' ? 'cashfree' : 'razorpay') : 'stripe';

const YOUTUBE_URL = 'https://youtu.be/9QyiEgv33z4';
const label = (p?: string, interval?: string) => (p === 'subscription' ? `${interval ?? 'monthly'} subscription` : p === 'one_time' ? 'one-time' : 'free');

/** Registers the recipe as one Playwright test (in its own describe, with the shared browser window). */
export function defineMembershipRecipe(r: MembershipRecipe) {
  const courses = r.courses ?? [], communities = r.communities ?? [];
  const paidCourses = courses.filter((c) => c.pricing !== 'free');
  const paidCommunities = communities.filter((c) => c.kind === 'standalone' && c.access === 'paid');
  const buys = r.buy === 'paid' ? paidCourses.length + paidCommunities.length : r.buy === 'existing-course' ? 1 : 0;
  // INR purchases are paid by hand in the gateway window (up to 15 min each)
  const minutes = 15 + courses.length * 6 + communities.length * 2 + (r.settings ? 6 : 0) + buys * (r.currency === 'INR' ? 24 : 9);

  test.describe(`recipe ${r.id}`, () => {
    if (r.onlyWhen) test.skip(process.env[r.onlyWhen] !== '1', `Separate script: needs ${r.onlyWhen}=1 (npm run membership:${r.id})`);
    if (r.project === 'existing') test.skip(!process.env.QA_PROJECT_NAME, 'Needs a membership project name (dashboard field, or QA_PROJECT_NAME)');
    test.setTimeout(minutes * 60 * 1000);

    let context: BrowserContext;
    test.beforeAll(async ({ browser }, testInfo) => { context = await openSharedContext(browser, testInfo); });
    test.afterEach(async ({}, testInfo) => {
      markTestFinished();
      console.log(`\n>>> [${String(testInfo.status).toUpperCase()}] ${testInfo.title} (${(testInfo.duration / 1000).toFixed(1)}s)\n`);
    });
    test.afterAll(async ({}, testInfo) => { await holdWindowOpenAtEnd(context, testInfo); });

    test(`recipe ${r.id}: ${r.title}`, async () => runRecipe(r, context));
  });
}

async function runRecipe(r: MembershipRecipe, context: BrowserContext) {
  const courses = r.courses ?? [], communities = r.communities ?? [];
  const existing = r.project === 'existing';
  const existingCourse = existing ? (process.env.MEMBERSHIP_COURSE || '').trim() : '';
  if (r.buy === 'existing-course' && !existingCourse) throw new Error('This flow buys a course of the project: type its name (dashboard field, or MEMBERSHIP_COURSE).');
  const mock = !!r.mockTest || process.env.MOCK_TEST === '1';
  const currency = r.currency ?? 'USD', gateway = gatewayFor(currency);
  // the product wizard switches on this gateway kind (MembershipPage.enableGatewayBySearch); a USD recipe after an INR
  // one in the same worker gets the original value back
  if (currency === 'INR') process.env.MEMBERSHIP_GATEWAY = gateway;
  else if (ORIGINAL_MEMBERSHIP_GATEWAY === undefined) delete process.env.MEMBERSHIP_GATEWAY;
  else process.env.MEMBERSHIP_GATEWAY = ORIGINAL_MEMBERSHIP_GATEWAY;

  // the same names when the run is resumed
  const names = keep(`recipe-${r.id}`, () => {
    const s = generateRandomLetters(5);
    return {
      project: existing ? (process.env.QA_PROJECT_NAME || '').trim() : `QA ${r.id} ${s}`,
      courses: courses.map((c) => `Course ${c.title} ${s}`),
      communities: communities.map((c) => `Community ${c.title} ${s}`),
      instructor: `Instructor${generateRandomLetters(5)}`,
      member: { name: `${ME.firstName} Member ${s}`, email: testEmail(`member${s.toLowerCase()}`), password: `Qa${generateRandomLetters(6)}9!` },
    };
  });
  const quizCourse = names.courses[0] || existingCourse || undefined;
  const sym = (r.currency ?? 'USD') === 'INR' ? '₹' : '$';
  const products = r.buy === 'paid'
    ? [...courses.map((c, i) => ({ c, name: names.courses[i] })).filter(({ c }) => c.pricing !== 'free').map(({ c, name }) => ({ name, what: `course, ${label(c.pricing, c.interval)} ${c.currency === 'INR' ? '₹' : c.currency === 'USD' ? '$' : sym}${c.price}`, published: false })),
       ...communities.map((c, i) => ({ c, name: names.communities[i] })).filter(({ c }) => c.kind === 'standalone' && c.access === 'paid')
         .map(({ c, name }) => ({ name, what: `${c.visibility} community, ${label(c.pricing, c.interval)} ${sym}${c.price}`, published: false }))]
    : r.buy === 'existing-course' ? [{ name: existingCourse, what: 'existing course', published: true }] : [];

  const page = await context.newPage();
  const membershipPage = new MembershipPage(page);
  const memberChecks = !!r.memberChecks && products.length > 0;
  const total = 2 + courses.reduce((n, c) => n + (c.ai ? 1 : 2), 0) + (r.settings ? courseSettingsSteps({ courseName: quizCourse }) : 0) + communities.length + (r.member ? 1 : 0) + (mock ? 1 : 0) + products.length + (memberChecks ? 4 : 0);
  const flow = new FlowReporter(r.title, total, {
    Project: `${names.project}${existing ? ' (existing)' : ''}`,
    ...(courses.length ? { Courses: names.courses.join(', ') } : existingCourse ? { Course: existingCourse } : {}),
    ...(communities.length ? { Communities: names.communities.join(', ') } : {}),
    ...(products.length ? { 'Products to buy': String(products.length) } : {}),
    ...(currency === 'INR' ? { Currency: `INR, paid by hand with ${gateway === 'cashfree' ? 'Cashfree' : 'Razorpay'}` } : {}),
  });

  // ── login + project ──
  await flow.step('Login', async () => {
    await ensureLoggedIn(new LoginPage(page, new TestContext('regular')), page, TEST_CREDENTIALS.email, TEST_CREDENTIALS.password);
    await page.waitForTimeout(3000);
  });
  const tab = await membershipPage.launchMembershipApp();
  if (existing) {
    await flow.step(`Open project: ${names.project}`, () => membershipPage.openMembershipProject(tab, names.project), { always: true });
  } else {
    await flow.step('Create membership project', () => membershipPage.createMembershipProject(tab, names.project, `${r.title} (QA)`));
    if (process.env.RESUME === '1' && !/\/projects\/[A-Za-z0-9]+/.test(tab.url())) await membershipPage.openMembershipProject(tab, names.project);
  }

  // ── courses ──
  for (const [i, c] of courses.entries()) {
    if (c.ai) {
      // the AI writes the course: its name comes back from the app (used by later steps instead of the planned one)
      const fresh = await courseIdea();
      const idea = keep(`recipe-${r.id}-ai-${i}`, () => fresh); // the same topic on Resume
      const made = await flow.step(`Create AI course: "${idea.topic}"${c.pricing !== 'free' ? ` (${label(c.pricing, c.interval)} ${c.price})` : ''}`, () => membershipPage.createAiCourse(tab, {
        topic: idea.topic, notes: idea.notes,
        pricing: { pricingType: c.pricing, price: c.price, interval: c.interval, currency: c.currency ?? currency, gatewayName: gatewayFor(c.currency ?? currency) },
      }));
      if (!made && products.some((p) => p.name === names.courses[i])) throw new Error('The AI course was created, but its name could not be read - it is needed to publish and buy it.');
      // the AI picked the name: the publish + buy steps (and community links) use it from here on
      for (const p of products) if (p.name === names.courses[i]) p.name = made;
      if (made) names.courses[i] = made;
      continue;
    }
    const course: CourseConfig = {
      courseName: names.courses[i], courseSummary: `${c.title} course`,
      instructorName: i === 0 ? names.instructor : `${names.instructor}${i + 1}`, instructorBio: 'Seasoned platform educator',
      city: 'Dehradun', supportEmail: 'support@flexifunnels.com',
      pricingType: c.pricing, currency: c.currency ?? currency, price: c.price, interval: c.interval, duration: 'until_cancelled', gatewayName: gatewayFor(c.currency ?? currency),
      moduleName: `Module ${c.title}`, lessonName: `Lesson ${c.title}`, youtubeUrl: YOUTUBE_URL, lessonCount: c.lessons ?? 1,
      minimal: !!r.quick,
    };
    await flow.step(`Create course: ${course.courseName} (${label(c.pricing, c.interval)})`, () => membershipPage.createCourse(tab, course));
    const lessons = buildLessons(course); // the lesson count / video URLs from Settings -> Product setup apply here
    await flow.step(`Module + ${lessons.length} lesson(s): ${course.courseName}`, () => membershipPage.addModuleWithLessons(tab, course.courseName, course.moduleName, lessons));
  }

  // ── course settings on THIS project ──
  let settingsFailed: string[] = [];
  if (r.settings) {
    await membershipPage.goToProjectPage(tab);
    settingsFailed = await runCourseSettings(tab, flow, {
      courseName: quizCourse,
      ...(courses[0] ? { moduleName: `Module ${courses[0].title}`, lessonName: buildLessons({ lessonName: `Lesson ${courses[0].title}`, lessonCount: courses[0].lessons ?? 1 } as Parameters<typeof buildLessons>[0])[0].name } : {}),
      questions: () => quizQuestions(quizCourse || 'online courses', 3),
    });
  }

  // ── communities ──
  for (const [i, c] of communities.entries()) {
    const config: CommunityConfig = {
      name: names.communities[i], description: `${c.title} community for QA`,
      visibility: c.visibility, kind: c.kind, access: c.access, pricingType: c.pricing, price: c.price, interval: c.interval,
      courseName: c.kind === 'course' ? (names.courses[Math.min(c.course ?? 0, Math.max(0, names.courses.length - 1))] || existingCourse) : undefined,
      ownerName: courses.length ? names.instructor : undefined,
      currency, gatewayName: gateway, minimal: !!r.quick,
    };
    if (c.kind === 'course' && !config.courseName) throw new Error(`Community "${config.name}" is course-linked but the recipe has no course (and no MEMBERSHIP_COURSE).`);
    await flow.step(`Create community: ${config.name} (${c.visibility} ${c.kind === 'course' ? 'course-linked' : `standalone ${c.access === 'paid' ? label(c.pricing, c.interval) : 'free'}`})`, () => membershipPage.createCommunity(tab, config));
  }

  // ── member by hand, before the products ──
  if (r.member) await flow.step(`Add member by hand: ${names.member.email}`, () => membershipPage.inviteMember(tab, { ...names.member, products: [] }));

  // ── live mock test (work in progress feature) ──
  if (mock) await flow.step('Create live mock test', async () => {
    await membershipPage.goToProjectPage(tab);
    await new MembershipSettingsPage(tab).createMockTest({ title: `QA Mock Test ${generateRandomLetters(4)}`, cardText: `Practice test${quizCourse ? ` for ${quizCourse}` : ''}`, startText: 'Read every question carefully.', courseName: quizCourse });
  });

  // ── products: publish (new ones) + buy + member-area login ──
  const thankYous: string[] = [];
  let memberTab: Page | null = null; // the first buyer's member area (for memberChecks)
  for (const p of products) {
    const url = await flow.step(`${p.published ? 'Buy' : 'Publish & buy'}: ${p.name} (${p.what})${gateway !== 'stripe' ? ` - you pay in ${gateway === 'cashfree' ? 'Cashfree' : 'Razorpay'}` : ''} + member login`, async () => {
      await tab.bringToFront();
      const salesTab: Page = p.published ? await membershipPage.openLiveSalesPage(tab, p.name) : await membershipPage.buildLandingPagesAndVisit(tab, p.name);
      const buyerEmail = testEmail(generateRandomLetters(8).toLowerCase());
      const thanks = await membershipPage.completeSalesPagePurchase(salesTab, { fullName: `${ME.firstName} ${generateRandomLetters(5)}`, email: buyerEmail }, undefined, gateway);
      expect(thanks, `${p.name}: should land on the thank-you page`).toMatch(/thank[-_\s]?you/i);
      // INR: the thank-you page can open in the gateway's own tab - log in from whichever tab shows it
      const thanksTab = context.pages().find((x) => !x.isClosed() && x.url() === thanks) ?? salesTab;
      const area = await membershipPage.loginToMemberArea(thanksTab, buyerEmail);
      if (!memberTab) memberTab = area;
      return thanks;
    });
    thankYous.push(`${p.name}: ${url}`);
  }

  // ── the first buyer's member area: course, community, Earn by sharing, sign out ──
  const memberFailed: string[] = [];
  let referral = '';
  if (memberChecks) {
    if (!memberTab) throw new Error('The member-area checks need a purchase in this run (Resume skipped it) - start the flow again.');
    const area = new MemberAreaPage(memberTab);
    const soft = async (title: string, fn: () => Promise<unknown>) => {
      await flow.step(title, fn).catch((e) => { memberFailed.push(`${title}: ${String((e as Error).message).split('\n')[0]}`); Logger.warn('MEMBER', `${title} did not work - carrying on`); });
    };
    const first = products[0];
    const boughtCourse = courses.length ? names.courses.find((n) => n === first.name) : existingCourse || undefined;
    // the community this buyer belongs to: linked to the bought course, else the bought community; on an existing project the first joined one
    const linkedIdx = communities.findIndex((c) => c.kind === 'course' && names.courses[c.course ?? 0] === boughtCourse);
    const community = linkedIdx >= 0 ? names.communities[linkedIdx] : names.communities.find((n) => n === first.name);
    const stamp = generateRandomLetters(4);
    if (boughtCourse) await soft('Member area: open the course, play the video, mark complete', async () => {
      await area.openCourse(boughtCourse);
      if (!(await area.playVideo())) Logger.warn('MEMBER', 'The lesson video could not be played (see the screenshot / trace)');
      await area.markComplete();
    });
    else Logger.info('MEMBER', 'No course was bought first - course checks skipped');
    await soft('Member area: community post, like, comment, reply', async () => {
      await area.openCommunity(community);
      const post = await area.writePost(`QA post ${stamp}`);
      await area.likePost(post);
      await area.commentAndReply(post, `QA comment ${stamp}`, `QA reply ${stamp}`);
    });
    await soft('Earn by sharing: copy the link, buy through it in a brand-new browser', async () => {
      const link = await area.earnBySharingLink();
      const browser = context.browser();
      if (!browser) throw new Error('No browser to open a fresh window for the referral purchase.');
      const fresh = await browser.newContext({ storageState: { cookies: [], origins: [] } }); // a buyer with no cookies
      const pg = await fresh.newPage();
      await pg.goto(link, { timeout: 60000 });
      referral = testEmail(`ref${generateRandomLetters(6).toLowerCase()}`);
      const thanks = await new MembershipPage(pg).completeSalesPagePurchase(pg, { fullName: `${ME.firstName} Referral ${stamp}`, email: referral }, undefined, gateway);
      expect(thanks, 'the referral purchase should reach the thank-you page').toMatch(/thank[-_\s]?you/i);
      Logger.info('MEMBER', `Referral purchase done through the Earn by sharing link: ${referral} (commission check comes with the product setup)`);
    });
    await soft('Member area: sign out', () => area.signOut());
  }

  const failed = [...settingsFailed, ...memberFailed];
  if (failed.length) throw new Error(`Everything else worked, but ${failed.length} check(s) did not:\n - ${failed.join('\n - ')}`);
  flow.completed({
    ...(r.member ? { Member: names.member.email } : {}),
    ...(thankYous.length ? { 'Thank-you pages': thankYous.join(' | ') } : {}),
    ...(referral ? { 'Referral buyer (Earn by sharing)': referral } : {}),
  });
}
