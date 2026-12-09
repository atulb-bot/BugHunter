/**
 * WHAT KIND OF FAILURE IS THIS? - the built-in rules (no model, always available), shared by
 * agent:triage, the failure groups on Results, the morning digest and auto-resume.
 *
 *   app bug         the app misbehaved while the test did the right thing        -> label "App bug"
 *   flaky selector  a locator / timing problem in the test                       -> label "Test needs a fix"
 *   test data       something the flow needs is missing on the account           -> label "Account setup"
 *   environment     network / browser / server / machine                         -> label "Browser or network"
 *   unclear         no known pattern                                             -> label "Unclear"
 */
import type { FailureContext } from './failure.mts';

export type Category = 'app bug' | 'flaky selector' | 'test data' | 'environment' | 'unclear';
export interface Verdict {
  category: Category; confidence: 'low' | 'medium' | 'high'; likely_cause: string; evidence: string[]; suggested_fix: string[];
  app_bug_suspected: boolean;
  bug?: { title: string; product: string; steps: string[]; expected: string; actual: string; severity: 'Critical' | 'High' | 'Medium' | 'Low' };
  source: string;
}
export const CATEGORY_LABEL: Record<Category | 'stopped', string> = {
  'app bug': 'App bug', 'flaky selector': 'Test needs a fix', 'test data': 'Account setup', environment: 'Browser or network', unclear: 'Unclear', stopped: 'Stopped by hand',
};

export const RULES: { cat: Category; re: RegExp; why: string; fix: string }[] = [
  { cat: 'environment', re: /ENOENT[^\n]*\.playwright-artifacts/i,
    why: 'Playwright could not save its trace / video when the browser closed: test-results was cleared during the run (usually another Playwright run started). If the flow logged "FLOW COMPLETED SUCCESSFULLY", the flow itself passed.', fix: 'Not an app or test problem. Avoid starting a second Playwright run while one is going; re-run only if the flow did not complete.' },
  { cat: 'environment', re: /net::ERR_|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up|Target page, context or browser has been closed|browser has been closed|Executable doesn't exist|tools-missing|browser-missing|HTTP 50[234]|Bad Gateway|Service Unavailable|rate limit/i,
    why: 'The browser, the network or the server was not available while the step ran.', fix: 'Check the internet / VPN and that the app is up, then run the flow again. If the browser was closed by hand, ignore this run.' },
  { cat: 'test data', re: /is not on this account|not (found )?in (the )?(list|"Course products"|Payment Integrations)|No \w+ provider named|account name is set|account name in Settings|QA_PROJECT_NAME|MEMBERSHIP_COURSE|already exists|duplicate|no product|Needs a .* name|could not be read - it is needed|Account setup:|No login for the|Login failed|session not accepted/i,
    why: 'Something the flow expects to exist (an account name, project, course, gateway, app or login) is missing or named differently.', fix: 'Check the names in Settings (Product setup -> Gateway accounts, project / course names, login) against the account, then re-run.' },
  { cat: 'app bug', re: /HTTP [45]\d\d|Internal Server Error|Something went wrong|did not load within|should land on the thank-you page|error page|stayed disabled|was not created|is still not on the project page|did not finish setting up|Stripe card details did not load|did not save|NO payment section|wrong wiring/i,
    why: 'The app did not do what it should (a page, payment form or saved item never appeared) even though the test reached the right place.', fix: 'Repeat the step by hand on the same account. If it fails the same way, it is an app bug - file it with the screenshot.' },
  { cat: 'flaky selector', re: /strict mode violation|resolved to \d+ elements|intercepts pointer events|element is not (visible|enabled|stable)|locator\.(click|fill|check|waitFor|selectOption)|toBeVisible\(\) failed|getByRole|getByText|Timeout \d+ms exceeded|could not get past/i,
    why: 'A button or field was not found / not clickable in time - usually a changed label, a cover (pop-up, loading layer) in the way, or a slow page.', fix: 'Look at the page snapshot / screenshot at the failure: if the label changed, update the locator (see agent:heal); if a cover was in the way, wait for it to go.' },
];

/** Classifies plain text (reason + failed step + key log lines). status "stopped" is its own kind. */
export function classifyText(text: string, status = 'failed'): { category: Category | 'stopped'; label: string; why: string; fix: string; match: string } {
  if (status === 'stopped') return { category: 'stopped', label: CATEGORY_LABEL.stopped, why: 'The run was stopped before it finished (by hand or by the queue).', fix: 'Run it again if it should have finished.', match: '' };
  const hit = RULES.find((r) => r.re.test(text || ''));
  if (!hit) return { category: 'unclear', label: CATEGORY_LABEL.unclear, why: 'The failure does not match a known pattern.', fix: 'Open the screenshot and the log of the failed step.', match: '' };
  return { category: hit.cat, label: CATEGORY_LABEL[hit.cat], why: hit.why, fix: hit.fix, match: ((text || '').match(hit.re) || [''])[0] };
}

export function builtinVerdict(c: FailureContext): Verdict {
  const text = [c.reason, c.errorDetails, c.logLines.join('\n')].join('\n');
  if (c.run.status === 'stopped') return { category: 'unclear', confidence: 'high', likely_cause: 'The run was stopped before it finished (by hand or by the queue) - not a test failure.', evidence: [c.reason || 'status: stopped'], suggested_fix: ['Run the flow again if it should have finished.'], app_bug_suspected: false, source: 'built-in rules' };
  // the reason line decides first (it is the flow's own words); the log only when the reason matches nothing
  const r = classifyText([c.reason, c.failedStep].join('\n'));
  const k = r.category !== 'unclear' ? r : classifyText(text);
  if (k.category === 'unclear' || k.category === 'stopped') return { category: 'unclear', confidence: 'low', likely_cause: 'The failure does not match a known pattern.', evidence: [c.reason || 'no reason recorded'], suggested_fix: ['Open the screenshot and the log of the failed step.'], app_bug_suspected: false, source: 'built-in rules' };
  const evidence = [c.reason, k.match && `matches "${k.match}"`].filter(Boolean) as string[];
  if (c.sameErrorElsewhere.length) evidence.push(`the same error also happened in: ${c.sameErrorElsewhere.join('; ')}`);
  return { category: k.category, confidence: k.category === 'flaky selector' ? 'low' : 'medium', likely_cause: k.why, evidence, suggested_fix: [k.fix], app_bug_suspected: k.category === 'app bug', source: 'built-in rules' };
}

/** The same cause with different names / ids / numbers counts as one (same as the dashboard's /api/triage). */
export function causeKey(reason: string): string {
  return String(reason || 'No reason recorded').replace(/https?:\/\/\S+/g, '<url>').replace(/\bQA\s*\S+\b/g, 'QA *')
    .replace(/"[^"]{0,60}"/g, '"…"').replace(/\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').trim().slice(0, 160);
}
