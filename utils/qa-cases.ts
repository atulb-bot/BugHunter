import { Page, TestInfo } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Test-case runner for app QA suites (first user: FlexiTickets).
 * Each case runs on its own: a failure is recorded (with a screenshot) and the next case still runs.
 * Every case prints a dashboard checklist line (">>> CHECK ✅|❌|⚠️ <id> <title>") and is saved to
 * agent-reports/qa-suites/<suite>/<module>.json, which build-sheet reads to make the test-case sheet + report.
 *   const qa = new QaCases('flexitickets', 'Tickets', page, info);
 *   await qa.case('TKT-001', 'Create ticket', 'Positive', async () => { ...; return 'actual result'; });
 *   qa.blocked('TKT-050', 'SSO', 'Integration', 'Single sign-on is "coming soon"');
 *   qa.finish();   // fails the test when any case failed
 */
export type CaseStatus = 'Pass' | 'Fail' | 'Blocked' | 'Skipped' | 'Manual';
export interface CaseResult {
  id: string; module: string; title: string; category: string; status: CaseStatus;
  actual: string; expected?: string; steps?: string; error?: string; screenshot?: string; ms: number; at: string; automated: boolean;
  kind?: 'app-bug' | 'automation' | '';  // for a Fail: is it the app or the script?
}
export class CaseFail extends Error { constructor(msg: string, public kind: 'app-bug' | 'automation' = 'app-bug') { super(msg); } }

export class QaCases {
  readonly results: CaseResult[] = [];
  private dir: string;
  constructor(public suite: string, public module: string, private page: () => Page, private info?: TestInfo) {
    this.dir = path.join(process.cwd(), 'agent-reports', 'qa-suites', suite);
    fs.mkdirSync(path.join(this.dir, 'shots'), { recursive: true });
  }

  async case(id: string, title: string, category: string, fn: () => Promise<string | void>, meta: { expected?: string; steps?: string } = {}): Promise<boolean> {
    const t = Date.now();
    console.log(`\n>>> CASE ${id} ${title} ...`);
    try {
      const actual = (await fn()) || 'As expected';
      this.push({ id, title, category, status: 'Pass', actual, ms: Date.now() - t, ...meta });
      console.log(`>>> CHECK ✅ ${id} ${title}${actual !== 'As expected' ? ` - ${actual}` : ''}`);
      return true;
    } catch (e: any) {
      const msg = String(e?.message || e).split('\n')[0].slice(0, 400);
      let kind: 'app-bug' | 'automation' = e instanceof CaseFail ? e.kind : 'automation';
      const down = await this.page().locator('body').innerText({ timeout: 2000 }).then((b) => /^\s*(50[234]) [A-Z]/.exec(b)?.[1] || '').catch(() => '');
      if (down) { kind = 'app-bug'; e = new Error(`server answered HTTP ${down} (page down) - ${String(e?.message || e).split('\n')[0]}`); }
      let shot = '';
      try { shot = path.join(this.dir, 'shots', `${id}.png`); await this.page().screenshot({ path: shot, fullPage: false, timeout: 10000 }); if (this.info) await this.info.attach(id, { path: shot, contentType: 'image/png' }); } catch { shot = ''; }
      this.push({ id, title, category, status: 'Fail', actual: msg, error: msg, screenshot: shot ? path.relative(process.cwd(), shot).replace(/\\/g, '/') : '', ms: Date.now() - t, kind, ...meta });
      console.log(`>>> CHECK ❌ ${id} ${title} - ${kind === 'app-bug' ? 'APP BUG' : 'script/automation'}: ${msg}`);
      return false;
    }
  }

  /** Not run automatically: blocked (needs access / external setup) or manual-only. */
  blocked(id: string, title: string, category: string, reason: string, status: 'Blocked' | 'Manual' | 'Skipped' = 'Blocked'): void {
    this.push({ id, title, category, status, actual: reason, ms: 0, automated: status !== 'Manual' } as any);
    console.log(`>>> CHECK ⚠️ ${id} ${title} - ${status}: ${reason}`);
  }

  private push(r: Omit<CaseResult, 'module' | 'at' | 'automated'> & { automated?: boolean }): void {
    this.results.push({ module: this.module, at: new Date().toISOString(), automated: true, ...r } as CaseResult);
    this.save();
  }
  private save(): void {
    fs.writeFileSync(path.join(this.dir, `${this.module.replace(/\W+/g, '-').toLowerCase()}.json`), JSON.stringify({ suite: this.suite, module: this.module, ranAt: new Date().toISOString(), profile: process.env.FF_ACCOUNT || 'user', results: this.results }, null, 1));
  }

  /** Summary line + fails the Playwright test when a case failed (so the run is red on the dashboard). */
  finish(): void {
    const c = (s: CaseStatus) => this.results.filter((r) => r.status === s).length;
    const line = `${this.module}: ${c('Pass')} passed, ${c('Fail')} failed, ${c('Blocked')} blocked, ${c('Manual')} manual, ${c('Skipped')} skipped`;
    console.log(`\n>>> RESULT ${line}`);
    const failed = this.results.filter((r) => r.status === 'Fail');
    if (failed.length) throw new Error(`${line}\n` + failed.map((f) => `  ${f.id} ${f.title}: ${f.error}`).join('\n'));
  }
}

/** Throws an "app bug" failure when cond is false. */
export function must(cond: unknown, msg: string): asserts cond { if (!cond) throw new CaseFail(msg, 'app-bug'); }
