import { defineMembershipRecipe, MembershipRecipe, RecipeCommunity, RecipeCourse } from '../utils/membership-recipe';

/**
 * Membership creation tests, each one a RECIPE (what to build) run by utils/membership-recipe.ts (how to build it).
 * One npm script per recipe:  npm run membership:<id>   (= playwright test tests/membership-recipes.spec.ts -g "recipe <id>:")
 * A new test = a new entry below + an npm script + a card in dashboard/flows.json.
 */

// ── building blocks ──
const C = {
  free: { title: 'Free', pricing: 'free' } as RecipeCourse,
  oneTime: { title: 'OneTime', pricing: 'one_time', price: '97' } as RecipeCourse,
  monthly: { title: 'Subscription', pricing: 'subscription', interval: 'monthly', price: '29' } as RecipeCourse,
};
const ALL_STANDALONE: RecipeCommunity[] = [
  { title: 'Private Sub', visibility: 'private', kind: 'standalone', access: 'paid', pricing: 'subscription', interval: 'monthly', price: '19' },
  { title: 'Private OneTime', visibility: 'private', kind: 'standalone', access: 'paid', pricing: 'one_time', price: '49' },
  { title: 'Private Free', visibility: 'private', kind: 'standalone', access: 'free' },
  { title: 'Public Sub', visibility: 'public', kind: 'standalone', access: 'paid', pricing: 'subscription', interval: 'quarterly', price: '39' },
  { title: 'Public OneTime', visibility: 'public', kind: 'standalone', access: 'paid', pricing: 'one_time', price: '59' },
  { title: 'Public Free', visibility: 'public', kind: 'standalone', access: 'free' },
];
const LINKED: RecipeCommunity[] = [
  { title: 'Public Course', visibility: 'public', kind: 'course', course: 0 },
  { title: 'Private Course', visibility: 'private', kind: 'course', course: 1 },
];

export const RECIPES: MembershipRecipe[] = [
  // ── quick end-to-end check (also the White label membership test): project -> one course with module + lessons and a
  //    one-time price -> a public community linked to it + a public free standalone community -> publish + buy the course -> buyer logs in to the member area ──
  { id: 'quick', title: 'Membership quick: course (module + lessons) + course-linked and standalone community, buy the course', project: 'new',
    courses: [C.oneTime], communities: [LINKED[0], ALL_STANDALONE[5]], buy: 'paid', quick: true },

  // ── AI course ("Create Using AI"): the AI writes the course from a topic + notes (Ollama, or a ready-made outline).
  //    Only on accounts with AI course creation switched on - its dashboard card always runs on the Test account. ──
  { id: 'ai-course', title: 'Membership: AI course (Create Using AI), paid, buy it', project: 'new',
    courses: [{ ...C.oneTime, title: 'AI', ai: true }], buy: 'paid' },

  // ── communities ──
  { id: 'community-create', title: 'Membership: communities + settings (creation)', project: 'new',
    communities: ALL_STANDALONE, settings: true },
  { id: 'community-create-buy', title: 'Membership: communities + settings, buy the paid ones', project: 'new',
    communities: ALL_STANDALONE, settings: true, buy: 'paid' },
  { id: 'community-course-linked', title: 'Membership: course-linked communities (public + private)', project: 'new',
    courses: [C.monthly, C.free], communities: LINKED, settings: true },
  { id: 'communities', title: 'Membership: courses + every community type, member, buy every paid product', project: 'new',
    courses: [C.monthly, C.oneTime], communities: [...ALL_STANDALONE, ...LINKED], settings: true, member: true, buy: 'paid' },
  { id: 'communities-quick', title: 'Membership: course + communities (quick), member, buy', project: 'new',
    courses: [C.monthly], communities: [ALL_STANDALONE[0], LINKED[0]], settings: true, member: true, buy: 'paid' },

  // ── courses ──
  { id: 'course-create', title: 'Membership: free + one-time + subscription courses, 2 lessons each, settings (creation)', project: 'new',
    courses: [{ ...C.free, lessons: 2 }, { ...C.oneTime, lessons: 2 }, { ...C.monthly, lessons: 2 }], settings: true },

  // ── members ──
  { id: 'member-invite', title: 'Membership: course + private paid community, member added by hand', project: 'new',
    courses: [C.monthly], communities: [ALL_STANDALONE[0]], member: true },

  // ── everything, no purchases (fast creation regression) ──
  { id: 'full-build', title: 'Membership: every course + community type, settings, member (no purchases)', project: 'new',
    courses: [C.free, C.oneTime, C.monthly], communities: [...ALL_STANDALONE, ...LINKED], settings: true, member: true },

  // ── the buyer's member area: course, video, complete, community post / like / comment / reply, Earn by sharing purchase, sign out ──
  { id: 'member-area', title: "Membership: buyer's member area - course, community, Earn by sharing, sign out", project: 'new',
    courses: [C.monthly], communities: [LINKED[0]], buy: 'paid', memberChecks: true },
  { id: 'existing-member-area', title: "Membership: buyer's member area on an existing project", project: 'existing',
    buy: 'existing-course', memberChecks: true },

  // ── INR: priced in rupees, the buyer pays by hand with Razorpay or Cashfree (dashboard field / INR_GATEWAY) ──
  { id: 'inr-communities-quick', title: 'Membership INR: course + communities, member, buy (you pay)', project: 'new', currency: 'INR',
    courses: [{ ...C.monthly, price: '1' }], communities: [{ ...ALL_STANDALONE[0], price: '1' }, LINKED[0]], settings: true, member: true, buy: 'paid' },
  { id: 'inr-community-create-buy', title: 'Membership INR: communities + settings, buy the paid ones (you pay)', project: 'new', currency: 'INR',
    communities: ALL_STANDALONE.map((c) => (c.access === 'paid' ? { ...c, price: '1' } : c)), settings: true, buy: 'paid' },

  // ── an existing project (QA_PROJECT_NAME + MEMBERSHIP_COURSE from the dashboard) ──
  { id: 'existing', title: 'Membership: existing project - settings, buy the course, member login', project: 'existing',
    settings: true, buy: 'existing-course' },
  { id: 'settings', title: 'Membership: settings on an existing project', project: 'existing',
    settings: true },
  { id: 'existing-add-community', title: 'Membership: add communities to an existing project, buy the paid one', project: 'existing',
    communities: [ALL_STANDALONE[0], ALL_STANDALONE[5]], buy: 'paid' },
  { id: 'mock-test', title: 'Membership: live mock test on an existing project (separate)', project: 'existing',
    mockTest: true, onlyWhen: 'MOCK_TEST' },
];

for (const r of RECIPES) defineMembershipRecipe(r);
