/**
 * MCP plans - kept apart from the Playwright code: Playwright drives the UI, these say what to check / create in the
 * backend through the FlexiFunnels / FlexiMembership MCP tools.
 *
 * VERIFY (read-only, after a UI run): facts the run printed (order id + product id + amount from the thank-you URL,
 *   project / course / community / product names) are looked up with the MCP tools.
 * SETUP (writes - Test account only): create test data a flow needs before it runs; every name starts with "QA MCP "
 *   so the existing cleanup flow (npm run maint:cleanup-find / maint:cleanup-delete) finds and removes it -
 *   the MCP servers have NO delete tools.
 *
 * Tool names are the FlexiFunnels MCP tools seen when the connector was signed in (get_orders, get_products,
 * list_courses, create_project, create_coupon, ...). FlexiMembership's tools are not known yet (not connected):
 * checks that need it are marked "needs FlexiMembership MCP".
 */
import type { RunRecord } from '../lib/runs.mts';
import type { Server } from './client.mts';

export interface Facts {
  orderId?: string; productId?: string; amount?: string; currency?: string; thankYouUrls: string[];
  project?: string; courses: string[]; communities: string[]; products: string[]; funnel?: string;
}
export interface Check {
  id: string; what: string; server: Server; tool: string; args: Record<string, unknown>;
  /** the check passes when the tool's answer contains every one of these strings */
  expect: string[];
}
export interface NotPossible { what: string; why: string }

/** What the run itself reported (its log + summary). */
export function factsFromRun(rec: RunRecord, log: string): Facts {
  const thankYouUrls = [...new Set((log.match(/https?:\/\/\S*thank[-_]?you\S*/gi) || []).map((u) => u.replace(/[)"'.,]+$/, '')))];
  const param = (k: string) => { for (const u of thankYouUrls) { try { const v = new URL(u).searchParams.get(k); if (v) return v; } catch { /* not a URL */ } } return undefined; };
  const list = (label: string) => ((log.match(new RegExp(`^\\s*${label}:\\s*(.+)$`, 'mi')) || [])[1] || '').split(',').map((x) => x.trim()).filter(Boolean);
  const products = [...new Set([...(log.matchAll(/Creating product:\s*"([^"]+)"/g))].map((m) => m[1]))];
  return {
    orderId: param('ff_order_id'), productId: param('ff_product_id'), amount: param('ff_amount'), currency: param('ff_currency'), thankYouUrls,
    project: list('Project')[0], courses: list('Courses?'), communities: list('Communities'), products,
    funnel: (log.match(/Funnel(?: name)?:\s*"?([^"\n]+?)"?\s*$/mi) || [])[1],
  };
}

/** The backend checks for a run (read-only). */
export function verifyPlan(rec: RunRecord, f: Facts): { checks: Check[]; notPossible: NotPossible[] } {
  const checks: Check[] = [], notPossible: NotPossible[] = [];
  if (rec.script.startsWith('trial:')) notPossible.push({ what: 'the new free-trial account and its plan', why: 'the MCP only works for the account it is signed in to - it has no tool to look up another account or its plan' });
  if (f.orderId) checks.push({ id: 'order', what: `the order from the thank-you page exists (${f.orderId}${f.amount ? `, ${f.amount} ${f.currency || ''}` : ''})`, server: 'flexifunnels', tool: 'get_orders', args: {}, expect: [f.orderId] });
  if (f.orderId && f.amount) checks.push({ id: 'order-amount', what: `the order's amount is ${f.amount} ${f.currency || ''}`.trim(), server: 'flexifunnels', tool: 'get_orders', args: {}, expect: [f.orderId, f.amount] });
  if (f.productId) checks.push({ id: 'product', what: `the product that was bought exists (id ${f.productId})`, server: 'flexifunnels', tool: 'get_products', args: {}, expect: [f.productId] });
  for (const p of f.products) checks.push({ id: `product:${p}`, what: `product "${p}" exists`, server: 'flexifunnels', tool: 'get_products', args: {}, expect: [p] });
  if (f.project && !rec.script.startsWith('membership')) checks.push({ id: 'project', what: `project "${f.project}" exists`, server: 'flexifunnels', tool: 'get_projects', args: {}, expect: [f.project] });
  for (const c of f.courses) checks.push({ id: `course:${c}`, what: `course "${c}" exists`, server: 'flexifunnels', tool: 'list_courses', args: {}, expect: [c] });
  for (const c of f.communities) notPossible.push({ what: `community "${c}"`, why: 'needs FlexiMembership MCP (its tools are not known until the connector is signed in)' });
  if (rec.status !== 'passed') notPossible.push({ what: 'checks for steps after the failure', why: 'the run failed before reaching them' });
  return { checks, notPossible };
}

/** Test data a flow needs before it runs (writes - Test account only). Outputs are the dashboard fields / env vars the flow reads. */
export interface SetupStep { what: string; server: Server; tool: string; args: Record<string, unknown>; output?: { env: string; value: string } }
export interface SetupPlan { id: string; title: string; forFlows: string[]; steps: (name: string) => SetupStep[] }
export const SETUP_PLANS: SetupPlan[] = [
  { id: 'project', title: 'An empty project (for flows that need an existing project, e.g. FlexiProof, check:*)', forFlows: ['app:flexiproof', 'check:project'],
    steps: (n) => [{ what: `create project "${n} Project"`, server: 'flexifunnels', tool: 'create_project', args: { name: `${n} Project` }, output: { env: 'QA_PROJECT_NAME', value: `${n} Project` } }] },
  { id: 'coupon', title: 'A 10% coupon (for coupon / checkout flows)', forFlows: ['coupon:*', 'single:coupon'],
    steps: (n) => { const code = n.replace(/\W+/g, '').toUpperCase().slice(0, 14); return [{ what: `create a 10% coupon ${code}`, server: 'flexifunnels', tool: 'create_coupon', args: { code, discount_type: 'percentage', discount: 10 }, output: { env: 'QA_COUPON_CODE', value: code } }]; } },
  { id: 'course', title: 'A course with one module and one lesson (for membership flows on an existing project)', forFlows: ['membership:existing', 'membership:existing-member-area'],
    steps: (n) => [
      { what: `create course "${n} Course"`, server: 'flexifunnels', tool: 'create_course', args: { title: `${n} Course` }, output: { env: 'MEMBERSHIP_COURSE', value: `${n} Course` } },
      { what: 'add module "Module 1"', server: 'flexifunnels', tool: 'add_module', args: { course: `${n} Course`, title: 'Module 1' } },
      { what: 'add lesson "Lesson 1" (YouTube video)', server: 'flexifunnels', tool: 'add_lesson', args: { course: `${n} Course`, module: 'Module 1', title: 'Lesson 1', video_url: 'https://youtu.be/9QyiEgv33z4' } },
    ] },
];
