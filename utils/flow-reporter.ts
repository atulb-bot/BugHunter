import { test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PROFILE, loginAccount } from './account-profile';
import { Logger } from './logger';

/** Emails in console output are masked (a***+tag@***.com) - logs and run files are shared, emails are personal data. */
const maskEmails = (v: unknown) => String(v).replace(/[A-Za-z0-9_.+-]+@[A-Za-z0-9-]+\.[A-Za-z0-9.-]+/g, (e) => Logger.maskEmail(e));

/* ---------------------------------------------------------------- checkpoints (resume where it stopped)
 * After every finished step the flow saves state/checkpoints/<npm script>__<test>.json: the finished steps,
 * what they returned, kept values (random names...) and the test context (project URL...).
 * RESUME=1 (dashboard: "Resume") skips the finished steps (login steps always run) and continues from the
 * step that stopped. A completed flow deletes its checkpoint, so the next normal run starts fresh.
 */
const CP_DIR = path.resolve(__dirname, '..', 'state', 'checkpoints');
const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
function cpFile(): string {
  let title = 'flow'; try { title = test.info().titlePath.slice(1).join(' '); } catch {}
  // per profile + login: resuming on another account must never reuse this account's project / products
  const acct = crypto.createHash('sha1').update(`${PROFILE}|${(loginAccount().email || '').toLowerCase()}`).digest('hex').slice(0, 8);
  return path.join(CP_DIR, `${slug(process.env.npm_lifecycle_event || 'run')}__${PROFILE}-${acct}__${slug(title)}.json`);
}
type Checkpoint = { done: string[]; results: Record<string, unknown>; kept: Record<string, unknown>; ctx: Record<string, unknown>; at: number; stoppedAt?: string;
  /** steps that already clicked "Complete Order" (paid) - re-running them on resume would pay a second time */
  paid?: Record<string, { at: number; detail: string }> };
let currentStep = ''; // the FlowReporter step running now ('' outside a step)
/** Called right after "Complete Order" is clicked: the running step has paid. On resume that step is NOT re-run
 *  automatically (it would pay again) unless RESUME_REPAY=1; RESUME_SKIP_PAID=1 treats it as done. */
export function markPaid(detail: string): void {
  if (!currentStep) return;
  const c = cp(); c.paid = c.paid || {}; c.paid[currentStep] = { at: Date.now(), detail: detail.slice(0, 200) }; writeCp(c);
}
const RESUME = () => process.env.RESUME === '1';
function readCp(): Checkpoint | null { try { return JSON.parse(fs.readFileSync(cpFile(), 'utf8')); } catch { return null; } }
function writeCp(c: Checkpoint) { try { fs.mkdirSync(CP_DIR, { recursive: true }); c.at = Date.now(); fs.writeFileSync(cpFile(), JSON.stringify(c, null, 1)); } catch {} }
const cleared = new Set<string>(); // first use per test: a normal run clears that test's old checkpoint
function cp(): Checkpoint {
  const f = cpFile();
  if (!cleared.has(f)) { cleared.add(f); if (!RESUME()) { try { fs.rmSync(f, { force: true }); } catch {} } }
  return readCp() || { done: [], results: {}, kept: {}, ctx: {}, at: Date.now() };
}
/** A value that stays the same when the flow is resumed (random names, emails...). */
export function keep<T>(key: string, make: () => T): T {
  const c = cp();
  if (RESUME() && key in c.kept) { console.log(`>>> ↻ Resume: reusing ${key} = ${maskEmails(JSON.stringify(c.kept[key]))}`); return c.kept[key] as T; }
  const v = make(); c.kept[key] = v; writeCp(c); return v;
}
const serializable = (v: unknown) => { try { if (v === undefined) return true; if (v && typeof v === 'object' && /Page|Locator|Browser/.test((v as object).constructor?.name || '')) return false; JSON.stringify(v); return true; } catch { return false; } };

/**
 * Prints each step of a flow to the terminal and a clear COMPLETED / FAILED summary at the end.
 *
 *   const flow = new FlowReporter('Course Yearly', 7, { Project: 'Project Yearly Abc' });
 *   await flow.step('Login', async () => { ... });
 *   flow.completed({ 'Thank-you URL': url });
 */
export class FlowReporter {
  private current = 0;
  private readonly started = Date.now();
  private readonly done: string[] = [];

  private ctx: Record<string, any> | null = null;
  /** Static shortcut: FlowReporter.keep('projectName', () => ...) - same value when resuming. */
  static keep = keep;

  constructor(
    private readonly name: string,
    private readonly totalSteps: number,
    private readonly details: Record<string, string> = {}
  ) {
    const c = cp();
    if (RESUME() && c.done.length) console.log(`>>> ↻ RESUMING "${name}": ${c.done.length} step(s) already done (${c.done.join(' -> ')})`);
    console.log('\n' + '='.repeat(64));
    console.log(`>>> FLOW STARTED: ${name}`);
    for (const [k, v] of Object.entries(details)) console.log(`    ${k}: ${maskEmails(v)}`);
    console.log('='.repeat(64) + '\n');
  }

  /** The test context (project URL, names...) is saved with each checkpoint and restored on resume. */
  bind<C extends Record<string, any>>(ctx: C): C {
    this.ctx = ctx;
    const c = cp();
    if (RESUME() && c.ctx) for (const [k, v] of Object.entries(c.ctx)) if (v !== undefined && v !== null && v !== '') (ctx as any)[k] = v;
    return ctx;
  }

  /** Runs one step, printing "[STEP n/N] ... " before and "✔ done (Xs)" after. On resume, finished steps are skipped
   *  (login steps always run; steps whose result can't be saved, e.g. a browser page, run again). */
  async step<T>(title: string, fn: () => Promise<T>, opts: { always?: boolean } = {}): Promise<T> {
    this.current++;
    const label = `[STEP ${this.current}/${this.totalSteps}] ${title}`;
    const c = cp();
    const always = opts.always || /\blog ?in\b/i.test(title);
    if (RESUME() && !always && c.done.includes(title)) {
      console.log(`\n>>> ${label} ...`);
      console.log(`>>> ${label} ✔ done (skipped - finished in the run being resumed)`);
      this.done.push(title);
      return c.results[title] as T;
    }
    // resuming a step that already paid in the stopped run: never pay again by itself
    const paid = RESUME() && !always ? c.paid?.[title] : undefined;
    if (paid && process.env.RESUME_REPAY !== '1') {
      console.log(`\n>>> ${label} ...`);
      if (process.env.RESUME_SKIP_PAID === '1') {
        console.log(`>>> ${label} ✔ treated as done (RESUME_SKIP_PAID=1) - it already paid at ${new Date(paid.at).toLocaleString()}: ${paid.detail}`);
        this.done.push(title);
        return c.results[title] as T;
      }
      const msg = `"${title}" already clicked Complete Order in the stopped run (${new Date(paid.at).toLocaleString()}: ${paid.detail}). ` +
        'Re-running it would pay a SECOND time. Check the order first, then resume with RESUME_SKIP_PAID=1 (treat the step as done) or RESUME_REPAY=1 (run it again and pay again).';
      this.failed(title, new Error(msg));
      throw new Error(msg);
    }
    console.log(`\n>>> ${label} ...`);
    const t = Date.now();
    currentStep = title;
    try {
      // test.step also makes the step show up in the Playwright report / UI
      const result = await test.step(title, fn);
      currentStep = '';
      console.log(`>>> ${label} ✔ done (${((Date.now() - t) / 1000).toFixed(1)}s)`);
      this.done.push(title);
      const c2 = cp();
      if (!always && serializable(result)) { if (!c2.done.includes(title)) c2.done.push(title); c2.results[title] = result; }
      if (c2.paid?.[title]) delete c2.paid[title]; // finished fine: the payment belongs to a completed step
      if (this.ctx) c2.ctx = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(this.ctx).filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v)))));
      writeCp(c2);
      return result;
    } catch (err) {
      currentStep = '';
      const c3 = cp(); c3.stoppedAt = title; writeCp(c3);
      console.log(`>>> ↻ Progress saved - after fixing the script, press "Resume" to continue from "${title}"`);
      this.failed(title, err);
      throw err;
    }
  }

  /** Big green-light summary at the end of a successful flow. */
  completed(extra: Record<string, string> = {}) {
    const secs = ((Date.now() - this.started) / 1000).toFixed(1);
    console.log('\n' + '#'.repeat(64));
    console.log(`>>> ✅ FLOW COMPLETED SUCCESSFULLY: ${this.name}`);
    for (const [k, v] of Object.entries({ ...this.details, ...extra })) console.log(`    ${k}: ${maskEmails(v)}`);
    console.log(`    Steps: ${this.done.length}/${this.totalSteps} passed | Time: ${secs}s`);
    try { fs.rmSync(cpFile(), { force: true }); } catch {} // finished: the next run starts fresh
    console.log('#'.repeat(64) + '\n');
  }

  private failed(stepTitle: string, err: unknown) {
    const msg = String(err instanceof Error ? err.message : err).split('\n')[0];
    console.log('\n' + '!'.repeat(64));
    console.log(`>>> ❌ FLOW FAILED: ${this.name}`);
    console.log(`    Failed at: [STEP ${this.current}/${this.totalSteps}] ${stepTitle}`);
    console.log(`    Reason: ${msg}`);
    if (this.done.length) console.log(`    Completed before failing: ${this.done.join(' -> ')}`);
    console.log('!'.repeat(64) + '\n');
  }
}
