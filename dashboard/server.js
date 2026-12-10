/**
 * BugHunter dashboard - local server (no extra packages needed).
 *   npm run dashboard   ->   http://localhost:4178
 * Runs the npm test scripts from package.json, streams their output to the page,
 * and saves every run (summary + full log) in dashboard/runs/ so the page can also be
 * opened read-only with VS Code Live Server.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const RUNS = path.join(__dirname, 'runs');
const PORT = Number(process.env.DASHBOARD_PORT || 4178);
// Which npm scripts the dashboard lists: the "prefixes" in dashboard/flows.json (the page reads the same file), re-read on
// every call so a new prefix shows up without restarting.
const FLOWS_FILE = path.join(__dirname, 'flows.json');
const DEFAULT_PREFIXES = ['trial', 'membership', 'membership-inr', 'funnel', 'single', 'optin', 'split', 'app', 'custom', 'check', 'combo', 'maint', 'coupon', 'inspect', 'affiliate', 'purchase'];
const allowedRe = () => { let p = DEFAULT_PREFIXES; try { const f = JSON.parse(fs.readFileSync(FLOWS_FILE, 'utf8')); if (Array.isArray(f.prefixes) && f.prefixes.length) p = f.prefixes; } catch {}
  return new RegExp(`^(${p.map((x) => String(x).replace(/[^\w-]/g, '')).join('|')}):`); };
const CDP_PORT = Number(process.env.DASHBOARD_CDP_PORT || 9333);
fs.mkdirSync(RUNS, { recursive: true });
const isWin = process.platform === 'win32';

// Are the test tools installed in this folder? (a fresh copy of the project has no node_modules)
const toolsReady = () =>
  fs.existsSync(path.join(ROOT, 'node_modules', '@playwright', 'test', 'package.json')) &&
  fs.existsSync(path.join(ROOT, 'node_modules', '.bin', isWin ? 'playwright.cmd' : 'playwright'));
const SETUP = { name: '__setup', command: 'npm install && npx playwright install chromium' };

// ---------------------------------------------------------------- helpers
const stripAnsi = (s) => s.replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, '');
// Only pages on THIS computer (the dashboard itself, or VS Code Live Server on localhost) may call the API: the origin is
// echoed back per request (see the request handler) instead of '*', which let any website start runs on this PC.
const CORS = { 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' };
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
// only the dashboard's own origin may call the API (not other local apps / dev servers on another port)
const OWN_ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
// never served as static files: saved logins (dashboard/.auth and any other dot-folder) and the personal files
// (CLAUDE.md "Never commit or share"); team / outbox data folders are read only through their own API routes
const PRIVATE_FILE = /^(my-details|affiliate-accounts|product-setup|whitelabel-account|mcp-accounts|notify-email|edition|team-sync|subscriptions|schedules)\.json$|^\.env(\..*)?$|^created_accounts\.csv$/i;
const PRIVATE_DIR = /^dashboard[\\/](team-data|outbox|team)([\\/]|$)/i;
/** Writes JSON atomically: a temp file in the same folder, then rename (a crash mid-write never leaves half a file). */
function writeJsonAtomic(file, data, text) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  try { fs.writeFileSync(tmp, text !== undefined ? text : JSON.stringify(data, null, 2)); fs.renameSync(tmp, file); }
  catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} throw e; }
}
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...CORS });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
const scripts = () => {
  const pkg = readJson(path.join(ROOT, 'package.json'), { scripts: {} });
  const re = allowedRe(); // read flows.json once (it was read again for every script)
  return Object.entries(pkg.scripts || {}).filter(([k]) => re.test(k)).map(([name, command]) => ({ name, command }));
};
const indexFile = path.join(RUNS, 'index.json');
/** Which environment an older run used (recorded before runs kept their "profile"): its log says so. */
function profileFromLog(id, script) {
  if (String(script || '').startsWith('affiliate:')) return 'test';
  try {
    const fd = fs.openSync(path.join(RUNS, `${String(id).replace(/[^\w-]/g, '')}.log`), 'r'); const buf = Buffer.alloc(16384);
    const n = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
    return /White label app:/.test(buf.toString('utf8', 0, n)) ? 'whitelabel' : 'user';
  } catch { return 'user'; }
}
const loadIndex = () => {
  const list = readJson(indexFile, []);
  let changed = false;
  for (const r of list) if (r && !r.profile) { r.profile = profileFromLog(r.id, r.script); changed = true; }
  if (changed) { try { writeJsonAtomic(indexFile, list.slice(0, 200)); } catch {} }
  return list;
};
const saveIndex = (list) => writeJsonAtomic(indexFile, list.slice(0, 200));

// keep the newest RUNS_KEEP runs (default 300): older <id>.json / <id>.log (+ their -screens / -media / -report folders) are
// removed; index.json, LATEST-FAILURE.md and README.txt are never touched
const RUNS_KEEP = Math.max(20, parseInt(process.env.RUNS_KEEP, 10) || 300);
function pruneRuns() {
  try {
    const ids = [...new Set(fs.readdirSync(RUNS).map((f) => (f.match(/^(\d{4}-\d{2}-\d{2}T[\w-]+?Z)(\.json|\.log|-screens|-media|-report)$/) || [])[1]).filter(Boolean))].sort().reverse();
    const drop = new Set(ids.slice(RUNS_KEEP).filter((id) => !(current && current.id === id)));
    if (!drop.size) return;
    for (const f of fs.readdirSync(RUNS)) {
      const m = f.match(/^(\d{4}-\d{2}-\d{2}T[\w-]+?Z)(\.json|\.log|-screens|-media|-report)$/);
      if (m && drop.has(m[1])) fs.rmSync(path.join(RUNS, f), { recursive: true, force: true });
    }
    const list = readJson(indexFile, []); const kept = list.filter((r) => r && !drop.has(r.id));
    if (kept.length !== list.length) writeJsonAtomic(indexFile, kept.slice(0, 200));
  } catch (e) { console.warn(`runs cleanup: ${e.message}`); }
}

// ---------------------------------------------------------------- output parsing
function newSummary() {
  return { steps: [], path: [], tests: [], flows: [], failures: [], thankYou: [], accounts: [], screenshots: [],
           passed: 0, failed: 0, skipped: 0, waitingForClose: false, problem: null, phase: '' };
}
// Known setup problems -> a short code the page turns into plain words
const PROBLEMS = [
  ['offline', /npm ERR! code (ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN)|getaddrinfo (ENOTFOUND|EAI_AGAIN)|Failed to install browsers|Download failed/i],
  ['tools-missing', /'playwright' is not recognized|playwright: (command )?not found|Cannot find module '@playwright\/test'/i],
  ['browser-missing', /Executable doesn't exist|Please run the following command to download new browsers|npx playwright install/i],
  ['node-missing', /'(npm|npx|node)' is not recognized|spawn (npm|npx)(\.cmd)? ENOENT/i],
];
function parseLine(sum, line, ctx) {
  let m;
  if (!sum.problem) for (const [code, re] of PROBLEMS) if (re.test(line)) { sum.problem = code; break; }
  if ((m = line.match(/\[STEP (\d+)\/(\d+)\] (.+?) (\.\.\.|✔ done)(?: \(([\d.]+)s\))?/))) {
    const [, n, total, title, state, secs] = m;
    const key = `${ctx.flow || ''}|${n}`;
    let step = sum.steps.find((s) => s.key === key);
    if (!step) { step = { key, flow: ctx.flow || '', n: +n, total: +total, title, state: 'running' }; sum.steps.push(step); }
    step.state = state === '...' ? 'running' : 'done';
    if (secs) step.secs = +secs;
  }
  if ((m = line.match(/>>> FLOW STARTED: (.+)/))) ctx.flow = m[1].trim();
  if ((m = line.match(/>>> CHECK (✅|⚠️|❌) (.+)/))) (sum.checks = sum.checks || []).push({ s: m[1], t: m[2].trim() });
  // manual steps: the test is waiting for the user to do something in the test browser
  if ((m = line.match(/>>> ✋ MANUAL STEP NEEDED: (.+)/))) sum.manual = { step: m[1].trim(), what: '', since: Date.now() };
  if (sum.manual && (m = line.match(/^\s+What to do: (.+)/))) sum.manual.what = m[1].trim();
  if (/>>> (✅ MANUAL STEP DONE|⏱ MANUAL STEP NOT DONE)/.test(line)) sum.manual = null;
  if ((m = line.match(/\[BUYER\] (FE|OTO1|DS1|OTO2|DS2): (purchase(?!d)|No thanks)/))) sum.path.push({ flow: ctx.flow || '', page: m[1], action: m[2] === 'No thanks' ? 'no thanks' : 'bought' });
  const lastHop = (page) => [...sum.path].reverse().find((p) => p.page === page);
  if ((m = line.match(/\[BUYER\] (OTO1|DS1|OTO2|DS2): checkout page/))) { const h = lastHop(m[1]); if (h) h.via = 'checkout'; }
  if ((m = line.match(/\[BUYER\] (OTO1|DS1|OTO2|DS2): purchased with one click/))) { const h = lastHop(m[1]); if (h) h.via = 'one click'; }
  if (/Thank You page reached/.test(line)) sum.path.push({ flow: ctx.flow || '', page: 'Thank You', action: 'reached' });
  if ((m = line.match(/>>> \[(PASSED|FAILED|TIMEDOUT|SKIPPED|INTERRUPTED)\] (.+) \(([\d.]+)s\)/))) sum.tests.push({ status: m[1].toLowerCase(), title: m[2], seconds: +m[3] });
  if ((m = line.match(/✅ (.*COMPLETED SUCCESSFULLY.*)/))) sum.flows.push({ ok: true, title: m[1].replace(/:\s*$/, ''), details: [] }), (ctx.detailsOf = sum.flows[sum.flows.length - 1]);
  if ((m = line.match(/❌ FLOW FAILED: (.+)/))) {
    sum.failures.push({ flow: m[1].trim(), at: '', reason: '' }); ctx.failure = sum.failures[sum.failures.length - 1];
    if (sum.path.some((p) => p.flow === (ctx.flow || ''))) sum.path.push({ flow: ctx.flow || '', page: 'Stopped', action: 'stopped' });
  }
  if (ctx.failure && (m = line.match(/^\s+Failed at: (.+)/))) ctx.failure.at = m[1].trim();
  if (ctx.failure && (m = line.match(/^\s+Reason: (.+)/))) ctx.failure.reason = m[1].trim();
  if (ctx.detailsOf && (m = line.match(/^\s{4}([A-Za-z][\w -]+): (.+)$/))) ctx.detailsOf.details.push([m[1], m[2]]);
  if (/^#{20,}|^!{20,}/.test(line.trim())) { if (ctx.detailsOf && ctx.detailsOf.details.length) ctx.detailsOf = null; }
  if ((m = line.match(/Thank-you URL: (\S+)/))) sum.thankYou.push(m[1]);
  if ((m = line.match(/\[SAVED TO FILE\] -> (.+)/))) sum.accounts.push(m[1].trim());
  if ((m = line.match(/Screenshot saved(?: in)?:?\s*(\S+\.png)/i))) sum.screenshots.push(m[1]);
  // Playwright's failure attachments (printed under the error): test-failed-N.png, video.webm, trace.zip in test-results
  if ((m = line.match(/^\s*(\S*test-results[\\/]\S+?\.(png|webm|zip))\s*$/))) {
    const k = m[2] === 'png' ? 'screenshots' : m[2] === 'webm' ? 'videos' : 'traces';
    const list = (sum[k] = sum[k] || []); if (!list.includes(m[1])) list.push(m[1]);
  }
  if ((m = line.match(/^\s*(✓|✘|-)\s+\d+\s+\[(chromium|firefox|edge)\]\s+›/))) {
    const b = (sum.byBrowser = sum.byBrowser || {})[m[2]] = sum.byBrowser[m[2]] || { passed: 0, failed: 0, skipped: 0 };
    if (m[1] === '✓') b.passed++; else if (m[1] === '✘') b.failed++; else b.skipped++;
  }
  if ((m = line.match(/Running (\d+) tests? using (\d+) workers?/))) { sum.total = +m[1]; sum.workersUsed = +m[2]; }
  // Playwright's own error lines; "artifact" = only its trace / video temp file was gone when the browser closed
  if (/^\s+Error: /.test(line)) {
    sum.pwErrors = (sum.pwErrors || 0) + 1;
    if (/ENOENT[^\n]*\.playwright-artifacts/.test(line)) sum.artifactErrors = (sum.artifactErrors || 0) + 1;
  }
  if ((m = line.match(/^\s*(\d+) passed/))) sum.passed = +m[1];
  if ((m = line.match(/^\s*(\d+) failed/))) sum.failed = +m[1];
  if ((m = line.match(/^\s*(\d+) skipped/))) sum.skipped = +m[1];
  if (/Close the browser window \(or press Ctrl\+C\)/.test(line)) sum.waitingForClose = true;
}

// ---------------------------------------------------------------- run management
let current = null;          // { id, script, proc, started, meta, summary, logStream }
const clients = new Set();   // SSE connections
const broadcast = (event, data) => { const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg); };

function startRun(script, options) {
  if (current) throw new Error(`"${current.label || 'A run'}" is still running. Stop it or wait for it to finish.`);
  // team edition: Main suite flows only, on the user / test accounts (no white label, saved, generated or custom scripts)
  if (edition.isTeam && script !== SETUP.name) {
    if (!edition.isMainSuite(script, readJson(FLOWS_FILE, {}))) throw new Error(`"${script}" is not a Main suite flow - the team edition runs Main suite flows only.`);
    if (options && (options.account === 'whitelabel' || options.profile === 'whitelabel')) throw new Error('The team edition does not run on the white-label app.');
  }
  const isSetup = script === SETUP.name;
  // "gen:<file>" = a generated spec waiting for review in generated/ (run with its own config, never the main suite)
  const genFile = String(script || '').startsWith('gen:') ? path.basename(script.slice(4)) : '';
  if (genFile && !/^[\w.-]+\.spec\.ts$/.test(genFile)) throw new Error(`Not a generated test: "${genFile}".`);
  if (genFile && !fs.existsSync(path.join(ROOT, 'generated', genFile))) throw new Error(`Generated test "${genFile}" is not in generated/.`);
  const known = isSetup ? SETUP : genFile ? { name: script, command: `playwright test -c generated/playwright.config.ts generated/${genFile}` } : scripts().find((s) => s.name === script);
  if (!known) throw new Error(`Unknown flow "${script}".`);
  // a saved PRESET (Saved tests, made by the assistant) = another flow + its account / field values
  let runScript = script;
  try {
    const card = (JSON.parse(fs.readFileSync(FLOWS_FILE, 'utf8')).flows || {})[script];
    if (card && card.preset && card.preset.base) { options = { ...presetOptionsOf(card.preset.options), ...Object.fromEntries(Object.entries(options || {}).filter(([, v]) => v !== '' && v !== undefined && v !== null)) }; runScript = card.preset.base; }
  } catch {}
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  const env = { ...process.env, FORCE_COLOR: '0', PW_CDP_PORT: String(CDP_PORT), DASHBOARD_RUN_ID: id };
  if (options.closeWhenDone) env.KEEP_OPEN = '0';
  // Run options from the page: products by ID, project name, FE page link
  const clean = (v) => String(v || '').replace(/["'`\r\n]/g, '').trim().slice(0, 200);
  const opt = { productId: clean(options.productId), projectName: clean(options.projectName), feUrl: clean(options.feUrl),
                workers: Math.max(1, Math.min(4, parseInt(options.workers, 10) || 1)),
                browsers: (Array.isArray(options.browsers) ? options.browsers : []).map((b) => String(b).toLowerCase()).filter((b) => ['chromium', 'firefox', 'edge'].includes(b)) };
  if (!opt.browsers.length) opt.browsers = ['chromium'];
  // More than 1 worker only for Playwright commands: spread tests (even from the same file) across N browsers
  const isPlaywright = /(^|\s)playwright\s+test\b/.test(known.command || '');
  // several browsers "at the same time" = at least one worker per browser
  if (isPlaywright && opt.browsers.length > 1 && opt.workers < opt.browsers.length) opt.workers = Math.min(4, opt.browsers.length);
  env.BROWSERS = opt.browsers.join(',');
  opt.headless = !!options.headless;
  if (opt.headless) env.HEADLESS = '1';
  if (options.manualAssist === false) env.MANUAL_ASSIST = '0';
  if (options.gateway === 'cashfree' || options.gateway === 'razorpay') { env.INR_GATEWAY = options.gateway; opt.gateway = options.gateway; }
  // another FlexiFunnels account for this run only (the password is never saved with the run)
  if (options.accountEmail && options.accountPassword) { env.FLEXI_EMAIL = clean(options.accountEmail); env.FLEXI_PASSWORD = String(options.accountPassword).slice(0, 200); env.FF_ONE_OFF_LOGIN = '1'; opt.account = env.FLEXI_EMAIL; }
  // read-only checks of something that already exists
  if (options.checkUrl) { env.CHECK_URL = clean(options.checkUrl); opt.checkUrl = env.CHECK_URL; }
  if (options.fpPages) env.FP_PAGES = clean(options.fpPages);
  if (options.cleanupConfirm === 'DELETE') env.CLEANUP_CONFIRM = 'DELETE';
  if (options.resume) { env.RESUME = '1'; opt.resume = true; }
  if (options.preflightApps) env.PREFLIGHT_APPS = clean(options.preflightApps).replace(/[^\w ,]/g, '');
  if (options.preflightGateways) env.PREFLIGHT_GATEWAYS = clean(options.preflightGateways).replace(/[^a-z,]/gi, '');
  if (options.batch) opt.batch = clean(options.batch).slice(0, 40);
  if (options.autoResumed) opt.autoResumed = true;
  opt.rawOptions = Object.fromEntries(Object.entries(runOptions(options)).filter(([k, v]) => !['accountEmail', 'accountPassword', 'cleanupConfirm', 'resume', 'autoResumed', 'batch'].includes(k) && v !== undefined && v !== ''));
  if (options.purchaseUrl) env.PURCHASE_URL = clean(options.purchaseUrl);
  if (options.purchaseCount) env.PURCHASE_COUNT = String(Math.max(1, Math.min(50, parseInt(options.purchaseCount, 10) || 3)));
  if (['absolute', 'regular', 'last'].includes(options.affCookie)) env.AFF_COOKIE = options.affCookie;
  // affiliate runs: how long a click / a hard-coded customer counts ("1 day", "7 days", "1 year", "No expiry"), and a new product
  const durOk = (v) => /^(no expiry|\d{1,3} days?|1 year)$/i.test(String(v || '').trim());
  if (durOk(options.affCookieDuration)) env.AFF_COOKIE_DURATION = String(options.affCookieDuration).trim();
  if (durOk(options.affHardcodeExpiry)) env.AFF_HARDCODE_EXPIRY = String(options.affHardcodeExpiry).trim();
  if (options.affNew === 'yes') env.AFF_NEW = '1';
  // affiliate:full / full-auto: test on this existing product (no new project / pages / product)
  const affPid = String(options.affProductId || '').replace(/\D/g, '').slice(0, 12);
  if (affPid) env.AFF_PRODUCT_ID = affPid;
  if (['stripe', 'razorpay', 'cashfree', 'paddle'].includes(options.productGateway)) env.PRODUCT_GATEWAY = options.productGateway;
  if (/^[A-Z]{3}$/.test(String(options.checkoutCurrency || ''))) env.CHECKOUT_CURRENCY = options.checkoutCurrency;
  // account profile: User account (own login, old UI), Test account (new features) or White label (the client's
  // white-label app: whitelabel-account.json); affiliate tests always use the Test account
  env.FF_ACCOUNT = String(runScript || '').startsWith('affiliate:') ? 'test' : (['test', 'whitelabel'].includes(options.account) ? options.account : 'user');
  // a flow card can pin its account ("profile" in flows.json), e.g. a feature that is only switched on for the Test account
  try { const card = (JSON.parse(fs.readFileSync(FLOWS_FILE, 'utf8')).flows || {})[script]; if (card && ['user', 'test', 'whitelabel'].includes(card.profile)) env.FF_ACCOUNT = card.profile; } catch {}
  opt.profile = env.FF_ACCOUNT; // the environment the run used (user / test / whitelabel) - kept with the run
  if (options.inspectProduct) env.INSPECT_PRODUCT = clean(options.inspectProduct);
  if (options.checkoutPage) env.CHECKOUT_PAGE = clean(options.checkoutPage);
  if (options.aiPrompts === 'random' || options.aiPrompts === 'ollama') env.AI_PROMPTS = options.aiPrompts;
  if (options.visualUpdate === 'yes' || options.visualUpdate === true) env.VISUAL_UPDATE = '1';
  if (options.checkVisits) env.CHECK_VISITS = String(Math.max(1, Math.min(20, parseInt(options.checkVisits, 10) || 6)));
  if (options.checkFollow === false) env.CHECK_FOLLOW_CTA = '0';
  const mw = parseInt(options.manualWait, 10); if (mw >= 1 && mw <= 60) env.MANUAL_WAIT_MIN = String(mw);
  const extraArgs = opt.workers > 1 && isPlaywright ? ['--', `--workers=${opt.workers}`, '--fully-parallel'] : [];
  if (!isPlaywright) { opt.workers = 1; opt.browsers = ['chromium']; env.BROWSERS = 'chromium'; }
  if (opt.productId) env.QA_BASE_RANDOM = opt.productId.replace(/^QA\s+/i, '').split(/\s+/)[0];
  if (opt.projectName) env.QA_PROJECT_NAME = opt.projectName;
  if (options.membershipCourse) env.MEMBERSHIP_COURSE = clean(options.membershipCourse);
  if (options.mockTest === 'yes') env.MOCK_TEST = '1';
  if (opt.feUrl) env.FE_URL = opt.feUrl;
  const logFile = path.join(RUNS, `${id}.log`);
  const logStream = fs.createWriteStream(logFile);

  // What to run, in order. A fresh copy of the project gets its tools installed first.
  const needSetup = isSetup || !toolsReady();
  const steps = [];
  if (needSetup) {
    steps.push({ phase: 'Installing the test tools (first time only, a few minutes)', cmd: 'npm', args: ['install'] });
    steps.push({ phase: 'Installing the test browser (first time only)', cmd: 'npx', args: ['playwright', 'install', 'chromium'] });
  }
  if (!isSetup && opt.browsers.includes('firefox'))
    steps.push({ phase: 'Getting the Firefox test browser ready (first time downloads it)', cmd: 'npx', args: ['playwright', 'install', 'firefox'] });
  if (!isSetup && genFile) steps.push({ phase: '', cmd: 'npx', args: ['playwright', 'test', '-c', 'generated/playwright.config.ts', `generated/${genFile}`, ...(opt.headless ? [] : ['--headed']), ...(opt.workers > 1 ? [`--workers=${opt.workers}`] : [])], test: true });
  else if (!isSetup) steps.push({ phase: '', cmd: 'npm', args: ['run', runScript, ...extraArgs], test: true });

  const run = { id, script, command: known.command, proc: null, started: Date.now(), summary: newSummary(), ctx: {}, logStream, buffer: '', label: options.label, options: opt };
  current = run;

  const onData = (chunk) => {
    const text = stripAnsi(chunk.toString());
    logStream.write(text);
    run.buffer += text;
    const lines = run.buffer.split(/\r?\n/);
    run.buffer = lines.pop();
    for (const line of lines) { parseLine(run.summary, line, run.ctx); broadcast('line', { id, line }); }
    broadcast('summary', { id, summary: run.summary });
  };
  const flush = () => { if (run.buffer) { parseLine(run.summary, run.buffer, run.ctx); broadcast('line', { id, line: run.buffer }); run.buffer = ''; } };

  const finish = (code) => {
    stopLiveView();
    flush();
    onData(Buffer.from(`\n[dashboard] Finished with exit code ${code}\n`));
    flush();
    logStream.end();
    const s = run.summary;
    s.phase = '';
    // setup finished fine -> the "tools missing" note from before it no longer applies
    if (code === 0 && (s.problem === 'tools-missing' || s.problem === 'browser-missing')) s.problem = null;
    // Stopped/finished AFTER the flow completed and was waiting with its browser open = it passed
    const doneBeforeStop = run.stopped && s.waitingForClose && !(s.failures || []).length && !s.failed;
    // Every flow completed and the ONLY errors are Playwright failing to save its trace / video (test-results was
    // cleared mid-run, e.g. by another Playwright run) = the flow passed; keep a note instead of a failure
    const okFlows = (s.flows || []).filter((f) => f.ok).length;
    const artifactOnly = !run.stopped && code !== 0 && !(s.failures || []).length && s.pwErrors > 0 && s.pwErrors === s.artifactErrors
      && okFlows > 0 && okFlows >= (s.passed || 0) + (s.failed || 0);
    if (artifactOnly) {
      s.note = 'Flow passed; Playwright could not save its trace/video (test-results was cleared mid-run).';
      s.passed = (s.passed || 0) + (s.failed || 0); s.failed = 0;
    }
    const status = doneBeforeStop || artifactOnly ? 'passed' : run.stopped ? 'stopped' : code === 0 && s.failed === 0 ? 'passed' : 'failed';
    const record = { id, script, command: known.command, options: opt, screens: run.screens || [], status, exitCode: code, started: run.started, ended: Date.now(),
                     seconds: Math.round((Date.now() - run.started) / 1000), setupRan: needSetup, summary: s, log: `${id}.log` };
    record.report = archiveReport(id, run.started);
    if (status !== 'passed') s.media = archiveMedia(id, s);
    writeJsonAtomic(path.join(RUNS, `${id}.json`), record);
    saveIndex([{ id, script, status, started: record.started, seconds: record.seconds, passed: s.passed, failed: s.failed, problem: s.problem,
                 profile: opt.profile || 'user', workers: opt.workers, browsers: opt.browsers, report: record.report || null, ...failureOf(record) }, ...loadIndex()]);
    if (status === 'failed') setTimeout(() => { // the log file is closed by now
      try {
        const logText = fs.existsSync(path.join(RUNS, `${id}.log`)) ? fs.readFileSync(path.join(RUNS, `${id}.log`), 'utf8') : '';
        fs.writeFileSync(path.join(RUNS, 'LATEST-FAILURE.md'), claudePrompt(record, logText));
      } catch {}
    }, 800);
    // AI-agent layer: a facts-only run summary after every run (no model call, so it costs nothing) -> agent-reports/summary/latest.md
    if (script !== '__setup') setTimeout(() => {
      try { spawn(process.execPath, [path.join(ROOT, 'agent', 'summary.mts'), '--run', id, '--no-ai', '--quiet'], { cwd: ROOT, stdio: 'ignore', windowsHide: true }).on('error', () => {}); } catch {}
    }, 1500);
    current = null;
    broadcast('finished', record);
    try { if (helpers) helpers.onRunFinished(record); } catch (e) { console.log(`[helpers] ${e.message}`); }
    qa.onRunFinished(record).catch(() => {}); // a QA Lab test case: its run is recorded on the case
    // run result email (when switched on): flow, Passed / Failed, steps, failure + screenshot, a link back to this run
    if (script !== SETUP.name) {
      const sm = record.summary || {}; const shot0 = ((sm.media && sm.media.shots) || [])[0];
      const shotFile = shot0 ? path.join(__dirname, shot0) : ((sm.screenshots || []).find((x) => /\.png$/i.test(x)) || '');
      const card = (readJson(FLOWS_FILE, {}).flows || {})[script] || {};
      notifyEmail.onRunFinished(record, { title: (record.options && record.options.label) || card.t || script, url: `http://localhost:${PORT}/dashboard/index.html#run=${id}`, shotFile })
        .then((r) => { if (/^sent/.test(r)) broadcast('notify-email', { ok: true, text: `Run email ${r}` }); })
        .catch((e) => broadcast('notify-email', { ok: false, text: `Run email not sent: ${e.message}` }));
    }
    // team edition: report the run to the admin's dashboard (queued if the admin cannot be reached now)
    if (edition.isTeam && script !== SETUP.name) {
      const s = record.summary || {}; const shot = ((s.media && s.media.shots) || [])[0];
      const shotFile = shot ? path.join(__dirname, shot) : ((s.screenshots || []).find((x) => /\.png$/i.test(x)) || '');
      let logText = ''; try { logText = fs.readFileSync(path.join(RUNS, `${id}.log`), 'utf8'); } catch { /* no log */ }
      teamSync.push('run', teamSync.runSummary(record, logText, shotFile), edition.teamConfig()).then((r) => broadcast('team-sync', { result: r, outbox: teamSync.outboxCount() })).catch(() => {});
    }
    // admin edition: the learned profile notices new runs (agent/qa/learn.mts, refreshed in the background)
    if (!edition.isTeam) scheduleLearn();
    // the Assistant: a run it proposed has finished -> a note in that chat (its next answer knows the result)
    // BugHunter: a run it proposed has finished -> a report card (facts + links) in that chat; a run that did not pass
    // also gets an automatic check right away (why, with evidence, and what to do next)
    loadAgent().then((a) => {
      const { touched, check } = a.noteRunFinished({ id, script, status, started: record.started, ...failureOf(record) }, agentHost);
      for (const chatId of touched) broadcast('agent', { chatId, kind: 'update' });
      for (const chatId of check) {
        const chat = a.getChat(chatId); if (!chat) continue;
        const ask = `[automatic check] Run ${id} (${script}) finished: ${status}. Check all its details with run_details: which step ${status === 'stopped' ? 'it stopped at' : 'failed'} and why (quote the reason exactly). `
          + `If it looks like a locator / page problem, explore_app that page on the same account and say what is different. End with what to do next: fix the test, report a bug, or run it again. Keep it short.`;
        try { a.beginTurn(chatId, ask, chat.provider, true); } catch { continue; }
        broadcast('agent', { chatId, kind: 'update' });
        const emit = (kind, t) => broadcast('agent', { chatId, kind, text: t || '' });
        a.runTurn(agentHost, chatId, emit).catch((e) => { emit('progress', `error: ${e.message}`); emit('done'); });
      }
    }).catch(() => {});
    // Stop = only this run (the queue goes on); "Stop all" cleared the queue already
    if (!run.stopAll) setTimeout(startNextQueued, 1500); else { queue = []; broadcast('queue', { items: [] }); }
    setTimeout(pruneRuns, 3000);
  };

  const runStep = (i) => {
    if (run.stopped) return finish(null);
    if (i >= steps.length) return finish(0);
    const st = steps[i];
    run.summary.phase = st.phase;
    onData(Buffer.from(`[dashboard] ${st.test ? 'Starting the test' : st.phase}  (folder: ${ROOT})\n`));
    if (st.test && opt.account) onData(Buffer.from(`[dashboard] Account for this run: ${opt.account}\n`));
    if (st.test && (opt.productId || opt.projectName || opt.feUrl || opt.workers > 1 || opt.browsers.join() !== 'chromium'))
      onData(Buffer.from(`[dashboard] Options: ${[opt.productId && `products QA ${env.QA_BASE_RANDOM} ...`, opt.projectName && `project "${opt.projectName}"`, opt.feUrl && `FE link ${opt.feUrl}`, opt.workers > 1 && `${opt.workers} workers (tests at the same time)`, `browsers: ${opt.browsers.join(' + ')}`].filter(Boolean).join(', ')}\n`));
    const exe = isWin ? `${st.cmd}.cmd` : st.cmd;
    const proc = spawn(exe, st.args, { cwd: ROOT, env, shell: isWin, detached: !isWin });
    run.proc = proc;
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    let failedToStart = false;
    proc.on('error', (err) => { failedToStart = true; onData(Buffer.from(`\n[dashboard] Could not start "${st.cmd}": ${err.message}\n`)); });
    if (st.test) startLiveView(run);
    proc.on('close', (code) => {
      flush();
      if (code !== 0 || failedToStart) return finish(code ?? 1);
      if (!st.test && needSetup && i === 1 && !toolsReady()) { onData(Buffer.from('[dashboard] Setup finished but the test tools still look missing.\n')); return finish(1); }
      runStep(i + 1);
    });
  };
  runStep(0);

  broadcast('started', { id, script, command: known.command, options: opt, started: run.started, setup: needSetup });
  return { id };
}

// ---------------------------------------------------------------- live view of the test browser
// The test browser is started with --remote-debugging-port (PW_CDP_PORT). Every ~0.6s the server
// takes a JPEG of the tab the test is using and sends it to the page. Read-only: it never clicks.
let live = null;
const MAX_SCREENS = 30;
function captureScreen(run, url, title, data) {
  if (!url || /^about:|^chrome:|^data:/.test(url)) return;
  const key = url.split('#')[0].replace(/[?&](ff_[a-z_]+|external_id)=[^&]*/g, '');
  run.screens = run.screens || [];
  run.screenKeys = run.screenKeys || new Set();
  if (run.screenKeys.has(key) || run.screens.length >= MAX_SCREENS) return;
  // wait for the page to settle: keep the 2nd frame seen for a new address
  run.pendingScreen = run.pendingScreen && run.pendingScreen.key === key ? run.pendingScreen : { key, n: 0 };
  if (++run.pendingScreen.n < (clients.size ? 3 : 2)) return; // no page open = slower frames (see startLiveView): keep the 2nd
  run.screenKeys.add(key);
  try {
    const dir = path.join(RUNS, `${run.id}-screens`);
    fs.mkdirSync(dir, { recursive: true });
    const file = `${String(run.screens.length + 1).padStart(2, '0')}.jpg`;
    fs.writeFileSync(path.join(dir, file), Buffer.from(data, 'base64'));
    let pathName = url; try { const u = new URL(url); pathName = u.hostname.replace(/^www\./, '') + u.pathname; } catch {}
    const screen = { n: run.screens.length + 1, file: `runs/${run.id}-screens/${file}`, url, title: (title || '').slice(0, 90), page: pathName.slice(0, 90), at: Date.now() };
    run.screens.push(screen);
    broadcast('screen', { id: run.id, screen });
  } catch {}
}
let liveWorker = 0;        // which parallel worker's browser the live view shows (0 = worker 1)
let liveMode = 'screen';   // 'screen' = live picture of the test browser, 'off' = no live view at all
let lastFrame = null;
function startLiveView(run) {
  liveWorker = 0;
  if (run.options && run.options.browsers && run.options.browsers.every((b) => b === 'firefox')) {
    broadcast('live', { id: run.id, note: 'Live view is not available for Firefox (it has no debugging port). The test browser window still opens as usual.' });
    return;
  }
  if (typeof WebSocket === 'undefined') {
    broadcast('live', { id: run.id, note: `Live view needs Node 22 or newer (this is ${process.version}).` });
    return;
  }
  live = { run, ws: null, targetId: null, stopped: false, seq: 0, pending: new Map() };
  const state = live;
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    if (!state.ws || state.ws.readyState !== 1) return reject(new Error('not connected'));
    const id = ++state.seq;
    const t = setTimeout(() => { state.pending.delete(id); reject(new Error('timeout')); }, 5000);
    state.pending.set(id, (msg) => { clearTimeout(t); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); });
    state.ws.send(JSON.stringify({ id, method, params }));
  });
  const connect = (target) => new Promise((resolve) => {
    try { if (state.ws) state.ws.close(); } catch {}
    state.pending.clear();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    state.ws = ws; state.targetId = target.id;
    ws.onmessage = (ev) => { try { const m = JSON.parse(ev.data); const cb = state.pending.get(m.id); if (cb) { state.pending.delete(m.id); cb(m); } } catch {} };
    ws.onopen = () => resolve(true);
    ws.onerror = () => resolve(false);
    ws.onclose = () => { if (state.ws === ws) state.ws = null; };
  });
  (async () => {
    let lastPick = 0, target = null;
    while (!state.stopped) {
      if (liveMode === 'off') {
        try { if (state.ws) state.ws.close(); } catch {}
        state.ws = null; state.targetId = null;
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      try {
        if (Date.now() - lastPick > 1500 || !state.ws) {
          lastPick = Date.now();
          const port = CDP_PORT + liveWorker;
          if (state.port !== port) { state.port = port; state.targetId = null; try { if (state.ws) state.ws.close(); } catch {} state.ws = null; }
          const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
          const pages = list.filter((t) => t.type === 'page' && !/^devtools:|^chrome-extension:/.test(t.url));
          const pick = pages[0]; // Chrome lists the most recently used tab first
          if (pick && pick.id !== state.targetId) { target = pick; await connect(pick); }
          else if (pick) target = pick;
        }
        if (state.ws) {
          // Viewport picture only. (Capturing beyond the viewport makes Chrome resize the page for a
          // moment on every frame - that disturbed typing in the test and made the page flicker.)
          const shot = await call('Page.captureScreenshot', { format: 'jpeg', quality: 55 });
          const url = target ? target.url : '';
          captureScreen(run, url, target ? target.title : '', shot.data);
          if (clients.size && (!lastFrame || lastFrame.data !== shot.data || lastFrame.url !== url)) {
            lastFrame = { id: run.id, data: shot.data, url, title: target ? target.title : '', worker: liveWorker, at: Date.now() };
            broadcast('frame', lastFrame);
          }
        }
      } catch {
        // browser not open yet / between tests - try again shortly
      }
      // nobody is watching (no dashboard page connected): no live frames, only a slow capture for the run's page thumbnails
      await new Promise((r) => setTimeout(r, clients.size ? 700 : 2000));
    }
    try { if (state.ws) state.ws.close(); } catch {}
  })();
}
function stopLiveView() { if (live) live.stopped = true; live = null; }

// ---------------------------------------------------------------- per-run Playwright report
// Playwright writes playwright-report/ fresh every run; keep a copy per run (last 20) so old ones stay viewable.
const KEEP_REPORTS = 20;
function archiveReport(id, started) {
  try {
    const src = path.join(ROOT, 'playwright-report');
    const idx = path.join(src, 'index.html');
    if (!fs.existsSync(idx) || fs.statSync(idx).mtimeMs < started) return null;
    const dest = path.join(RUNS, `${id}-report`);
    fs.cpSync(src, dest, { recursive: true });
    const old = fs.readdirSync(RUNS).filter((f) => f.endsWith('-report')).sort().reverse().slice(KEEP_REPORTS);
    for (const f of old) fs.rmSync(path.join(RUNS, f), { recursive: true, force: true });
    const oldShots = fs.readdirSync(RUNS).filter((f) => f.endsWith('-screens')).sort().reverse().slice(30);
    for (const f of oldShots) fs.rmSync(path.join(RUNS, f), { recursive: true, force: true });
    return `runs/${id}-report/index.html`;
  } catch { return null; }
}

// ---------------------------------------------------------------- reports: every saved run with its outcome
function reportRows() {
  return loadIndex().map((r) => {
    const rec = readJson(path.join(RUNS, `${r.id}.json`), null);
    const s = (rec && rec.summary) || {};
    const tests = s.tests || [];
    return {
      id: r.id, script: r.script, status: r.status, started: r.started, seconds: r.seconds || 0,
      passed: Math.max(r.passed || 0, tests.filter((t) => t.status === 'passed').length),
      failed: Math.max(r.failed || 0, tests.filter((t) => /failed|timedout|interrupted/.test(t.status)).length),
      problem: r.problem || s.problem || null,
      workers: (rec && rec.options && rec.options.workers) || r.workers || 1,
      options: (rec && rec.options) || {},
      failures: (s.failures || []).map((f) => ({ flow: f.flow, at: f.at, reason: f.reason })),
      failedTests: tests.filter((t) => t.status !== 'passed' && t.status !== 'skipped').map((t) => t.title),
      thankYou: (s.thankYou || []).length,
      report: (rec && rec.report) || r.report || (fs.existsSync(path.join(RUNS, `${r.id}-report`, 'index.html')) ? `runs/${r.id}-report/index.html` : null),
    };
  });
}

const runOptions = (b) => ({ closeWhenDone: !!b.closeWhenDone, label: String(b.label || '').slice(0, 120), productId: b.productId, projectName: b.projectName,
  feUrl: b.feUrl, workers: b.workers, browsers: b.browsers, headless: !!b.headless, manualWait: b.manualWait, manualAssist: b.manualAssist, gateway: b.gateway,
  accountEmail: b.accountEmail, accountPassword: b.accountPassword, checkUrl: b.checkUrl, checkVisits: b.checkVisits, checkFollow: b.checkFollow, fpPages: b.fpPages, cleanupConfirm: b.cleanupConfirm, visualUpdate: b.visualUpdate, aiPrompts: b.aiPrompts, inspectProduct: b.inspectProduct, checkoutPage: b.checkoutPage, resume: !!b.resume, purchaseUrl: b.purchaseUrl, purchaseCount: b.purchaseCount, affCookie: b.affCookie, affCookieDuration: b.affCookieDuration, affHardcodeExpiry: b.affHardcodeExpiry, affNew: b.affNew, affProductId: b.affProductId, productGateway: b.productGateway, account: b.account, checkoutCurrency: b.checkoutCurrency, membershipCourse: b.membershipCourse, mockTest: b.mockTest,
  preflightApps: b.preflightApps, preflightGateways: b.preflightGateways, batch: b.batch, autoResumed: !!b.autoResumed });

// A saved preset (flows.json preset.options) may only carry these run options - each is mapped to its env var by startRun.
// Never logins / passwords, the DELETE confirmation or resume, and never raw env names (PATH, NODE_OPTIONS, npm_*, ...).
const PRESET_KEYS = new Set(['productId', 'projectName', 'feUrl', 'workers', 'browsers', 'headless', 'manualWait', 'manualAssist', 'gateway', 'checkUrl', 'checkVisits', 'checkFollow',
  'fpPages', 'visualUpdate', 'aiPrompts', 'inspectProduct', 'checkoutPage', 'purchaseUrl', 'purchaseCount', 'affCookie', 'affCookieDuration', 'affHardcodeExpiry', 'affNew', 'affProductId',
  'productGateway', 'account', 'checkoutCurrency', 'membershipCourse', 'mockTest']);
const presetValueOk = (v) => typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 300 && !/[\r\n\0]/.test(v))
  || (Array.isArray(v) && v.length <= 5 && v.every((x) => typeof x === 'string' && /^[a-z]+$/i.test(x)));
/** Only the allowed preset keys with plain values (unknown keys / bad values are dropped). */
function presetOptionsOf(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => PRESET_KEYS.has(k) && presetValueOk(v)));
}

// ---------------------------------------------------------------- failure triage
/** The first failure of a run: { at, reason } (from the flow reporter, else the first error line of its tests). */
function failureOf(rec) {
  if (!rec || rec.status === 'passed') return {};
  const s = rec.summary || {}, f = (s.failures || []).find((x) => x.reason) || (s.failures || [])[0];
  if (f) return { at: String(f.at || '').replace(/^\[STEP [^\]]*\]\s*/, '').slice(0, 160), reason: String(f.reason || '').slice(0, 300) };
  return s.problem ? { reason: `Setup problem: ${s.problem}` } : rec.status === 'stopped' ? { reason: 'Stopped before it finished' } : {};
}
/** The same cause with different names / ids / numbers counts as one: "QA ypKzyt FE" -> "QA * FE", URLs -> <url>, numbers -> #. */
function causeKey(reason) {
  return String(reason || 'No reason recorded').replace(/https?:\/\/\S+/g, '<url>').replace(/\bQA\s*\S+\b/g, 'QA *')
    .replace(/"[^"]{0,60}"/g, '"…"').replace(/\d+(\.\d+)?/g, '#').replace(/\s+/g, ' ').trim().slice(0, 160);
}

// ---------------------------------------------------------------- failure media: kept per run in runs/<id>-media
const MAX_VIDEO_MB = 60;
function archiveMedia(id, s) {
  const media = { shots: [], videos: [], traces: [] };
  try {
    const abs = (f) => (path.isAbsolute(f) ? f : path.join(ROOT, f));
    const dir = path.join(RUNS, `${id}-media`);
    const copy = (f, kind) => {
      const src = abs(f); if (!fs.existsSync(src)) return;
      if (kind === 'videos' && fs.statSync(src).size > MAX_VIDEO_MB * 1024 * 1024) return;
      fs.mkdirSync(dir, { recursive: true });
      const name = `${media[kind].length + 1}-${path.basename(path.dirname(src)).slice(0, 40)}-${path.basename(src)}`.replace(/[^\w.-]/g, '_');
      fs.copyFileSync(src, path.join(dir, name));
      media[kind].push(`runs/${id}-media/${name}`);
    };
    for (const f of [...new Set(s.screenshots || [])].slice(0, 12)) copy(f, 'shots');
    for (const f of [...new Set(s.videos || [])].slice(0, 4)) copy(f, 'videos');
    // the page snapshot + Playwright's error at the failure (test-results/<test>/error-context.md) - the next run overwrites
    // test-results/, and the AI-agent layer (agent:triage / agent:heal) needs it for this run
    media.contexts = [];
    for (const shot of [...new Set(s.screenshots || [])]) {
      const ec = path.join(path.dirname(abs(shot)), 'error-context.md');
      if (!fs.existsSync(ec) || media.contexts.some((x) => x.endsWith(`${path.basename(path.dirname(ec)).slice(0, 40).replace(/[^\w.-]/g, '_')}-error-context.md`))) continue;
      fs.mkdirSync(dir, { recursive: true });
      const name = `${media.contexts.length + 1}-${path.basename(path.dirname(ec)).slice(0, 40)}-error-context.md`.replace(/[^\w.-]/g, '_');
      fs.copyFileSync(ec, path.join(dir, name));
      media.contexts.push(`runs/${id}-media/${name}`);
    }
    media.traces = [...new Set(s.traces || [])].map((f) => path.relative(ROOT, abs(f)).replace(/\\/g, '/')).filter((f) => f.startsWith('test-results/'));
    const old = fs.readdirSync(RUNS).filter((f) => f.endsWith('-media')).sort().reverse().slice(30);
    for (const f of old) fs.rmSync(path.join(RUNS, f), { recursive: true, force: true });
  } catch {}
  return media;
}

// ---------------------------------------------------------------- run queue: several flows one after another
let queue = [];            // [{ script, options }]
function queueState() {
  return queue.map((q, i) => ({ i, script: q.script, label: q.options.label || q.script,
    detail: [q.options.projectName, q.options.membershipCourse, q.options.productId && `QA ${q.options.productId}`, q.options.feUrl, q.options.checkUrl].filter(Boolean).join(' · ').slice(0, 120) }));
}
function startNextQueued() {
  if (current || !queue.length) return;
  const next = queue.shift();
  broadcast('queue', { items: queueState() });
  try { startRun(next.script, next.options); } catch (e) { broadcast('queue', { items: queueState(), error: e.message }); startNextQueued(); }
}

// ---------------------------------------------------------------- "Explain this failure": built-in explainer + optional Ollama
const KB = [
  { re: /Executable doesn't exist|download new browsers|npx playwright install/i, what: 'The test browser is not installed on this computer.', why: 'Playwright was set up, but its browser was never downloaded (or was removed).', fix: 'Run: npx playwright install chromium  (or press "Set up now" on the dashboard), then run again.' },
  { re: /net::ERR_|ECONNRESET|ENOTFOUND|getaddrinfo|net::ERR_TIMED_OUT/i, what: 'A page could not be reached (network error).', why: 'The internet / VPN dropped, or the FlexiFunnels page or app was down for a moment.', fix: 'Check the connection and open the page by hand. If it loads, run again - this is usually temporary.' },
  { re: /Stripe card details did not load|privateStripeFrame|card fields?/i, what: 'The Stripe card fields did not appear on the checkout.', why: 'Stripe loads in its own frame; it was slow, blocked, or Stripe is not the gateway on this checkout.', fix: 'Open the checkout by hand: is Stripe there and do the card boxes load? If yes, run again; if not, check the product\'s payment gateway.' },
  { re: /Invalid target position/i, what: 'The editor refused where an element was dropped.', why: 'The No Thanks button was dropped onto the CTA button instead of an empty spot.', fix: 'This is handled automatically now (it picks the column\'s +Add Element). If it repeats, send a screenshot of the editor at that moment.' },
  { re: /Funnel wiring: expected .* landed on/i, what: 'The buyer reached the wrong page in the funnel.', why: 'A button (CTA or No thanks) on the previous page is wired to the wrong product or step.', fix: 'Open the previous page in the editor: check its button\'s "Go To Next Step In Funnel" -> funnel -> product -> Link To.' },
  { re: /never served|Variant page was never/i, what: 'The split test never showed the other version.', why: 'The split serves the Variant to a different visitor (another browser) - automated browsers may count as bots.', fix: 'Use the "open it in your own browser" step, or check the campaign is Running with both pages at 50%.' },
  { re: /strict mode violation/i, what: 'A step found MORE than one matching element.', why: 'The page has two buttons / fields with the same name, so the script could not tell which one to use.', fix: 'Send a screenshot of that page; the step will be pointed at the right one.' },
  { re: /Target (page|context|browser).* (has been )?closed|browser has been closed/i, what: 'The browser window was closed while the test was running.', why: 'It was closed by hand (or crashed) before the test finished.', fix: 'Run again and leave the test browser open until the dashboard says it is done (use "Finish run" to end early).' },
  { re: /Timeout \d+ms exceeded|waiting for (getByRole|getByText|locator)|toBeVisible\(\) failed|element\(s\) not found/i, what: 'A button, field or text the test needed did not appear in time.', why: 'Usually the page changed (a renamed button, a new pop-up in the way) or it loaded very slowly.', fix: 'Look at the failure screenshot: is the element there under another name, or covered by a pop-up? Send the screenshot and the step name.' },
  { re: /Could not select (Razorpay|Cashfree|Stripe)|payment was not completed/i, what: 'The payment gateway step did not complete.', why: 'The gateway was not offered on the checkout, or the payment window was not finished.', fix: 'Check the course\'s gateway (Razorpay / Cashfree / Stripe) and complete the payment in its window when the dashboard asks.' },
  { re: /not recognized as an internal or external command|'npx' is not recognized|Cannot find module '@playwright/i, what: 'The test tools are not installed in this folder.', why: 'node_modules is missing (a fresh copy of the project).', fix: 'Press "Set up now" on the dashboard, or run: npm install' },
];
const scrub = (t) => String(t || '').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>').replace(/\b\d{4} \d{4} \d{4} \d{4}\b/g, '<card>').replace(/(password|passwd|pwd)["'\s:=]+\S+/gi, '$1: <hidden>');
function failureContext(rec, logText) {
  const s = rec.summary || {}, f = (s.failures || [])[0];
  const lines = String(logText || '').split(/\r?\n/);
  // the step that was still running when it stopped: the last ">>> [STEP n/m] X ..." without its "✔ done"
  let stuck = '';
  for (const l of lines) { const m = l.match(/>>> \[STEP (\d+)\/(\d+)\] (.+?) \.\.\.\s*$/); if (m) stuck = `${m[1]}/${m[2]} ${m[3]}`; if (stuck && /✔ done/.test(l) && l.includes(stuck.split(' ').slice(1).join(' '))) stuck = ''; }
  if (!stuck) { // custom scripts often log their own "[3/4] Doing something" lines - the last one is where it was
    const own = lines.map((l) => l.match(/^\s*\[(\d+)\/(\d+)\]\s*(.+?)\s*$/)).filter(Boolean).pop();
    if (own) stuck = `${own[1]}/${own[2]} ${own[3]}`;
  }
  const tail = lines.filter((l) => l.trim() && !/^\s*(at |=+|#+)/.test(l)).slice(-15).join('\n');
  const stoppedNote = !f && rec.status !== 'passed' ? `Status: ${rec.status} (no error was reported - the run was stopped or got stuck).${stuck ? `\nStill running when it stopped: STEP ${stuck}` : ''}\nLast log lines (this is where it stopped):\n${tail}` : '';
  const errLines = String(logText || '').split(/\r?\n/).filter((l) => /Error|failed|❌|Timeout|expect\(|waiting for|at .*\.ts:\d+/.test(l)).slice(-40);
  const steps = (s.steps || []).filter((x) => !f || x.flow === f.flow).sort((a, b) => a.n - b.n).map((x) => `${x.n}. ${x.title} [${x.state}]`).join('\n');
  return scrub([`Flow: ${rec.script}`, f ? `Failed at: ${f.at || '?'}\nReason: ${f.reason || '?'}` : stoppedNote, steps && `Steps:\n${steps}`,
    (s.checks || []).filter((c) => c.s === '❌').map((c) => `Problem: ${c.t}`).join('\n'), f ? `Log (key lines):\n${errLines.join('\n')}` : ''].filter(Boolean).join('\n\n')).slice(0, 7000);
}
function builtinExplain(context) {
  const st = context.match(/Still running when it stopped: STEP \d+\/\d+ (.+)/);
  if (/no error was reported/.test(context)) {
    const handoff = /\/login\?code=/.test(context);
    return { source: 'built-in', what: `The run was stopped (or got stuck) during "${st ? st[1] : 'the last step'}" - no error was reported.`,
      why: handoff ? 'An app (e.g. FlexiProof) was still on its sign-in handoff page (…/login?code=…) and never moved on to the app.' : 'The step was waiting for something that did not happen (a page or app that never finished loading), until the run was stopped.',
      fix: handoff ? 'Open the app from Apps by hand once to check it signs in; this build waits for the handoff and asks you to sign in if it stays stuck.' : 'Look at the last screenshot / live view of that step, then run again. If it repeats, send the last log lines.' };
  }
  const k = KB.find((x) => x.re.test(context));
  return k ? { source: 'built-in', what: k.what, why: k.why, fix: k.fix }
    : { source: 'built-in', what: 'This failure is not one of the known types.', why: 'The log does not match a pattern the built-in explainer knows.', fix: 'Use "Copy failure report" and paste it into Claude, or start Ollama for an AI explanation.' };
}
async function ollamaExplain(context) {
  const base = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const ctl = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  const tags = await (await fetch(`${base}/api/tags`, { signal: ctl(2500) })).json();
  const models = (tags.models || []).map((m) => m.name);
  if (!models.length) throw new Error('no model');
  const model = process.env.OLLAMA_MODEL || models.find((m) => /qwen2\.5/.test(m)) || models[0];
  const prompt = `You are a QA assistant for a Playwright test suite that tests FlexiFunnels (funnels, membership, split tests).
Explain this failed test run to a tester in plain English. Answer in exactly three short parts:
WHAT happened (1 sentence), WHY it most likely happened (1-2 sentences), FIX: what to check or do next (1-3 short steps).
Do not invent details that are not in the report.

${context}`;
  const r = await (await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl(180000),
    body: JSON.stringify({ model, prompt, stream: false, options: { temperature: 0.2 } }) })).json();
  const t = String(r.response || '').trim();
  const part = (re) => { const m = t.match(re); return m ? m[1].trim() : ''; };
  return { source: `Ollama (${model})`, what: part(/WHAT[^:]*:\s*([\s\S]*?)(?=\n\s*\**WHY|$)/i) || t, why: part(/WHY[^:]*:\s*([\s\S]*?)(?=\n\s*\**FIX|$)/i), fix: part(/FIX[^:]*:\s*([\s\S]*)$/i) };
}

// ---------------------------------------------------------------- hand a failed run to Claude Code (VS Code)
function claudePrompt(rec, logText) {
  const opt = rec.options || {};
  const profile = ['test', 'whitelabel'].includes(opt.account) ? opt.account : 'user';
  const shots = [...new Set((logText.match(/test-results[\\/][^\s'"<>]+?\.(png|md|webm|zip)/g) || []).map((x) => x.replace(/\\/g, '/')))].slice(0, 8);
  const report = String(failureContext(rec, logText) || '').slice(0, 6000);
  return [
    `A FlexiFunnels test failed when I ran it from the dashboard. Please find the cause and fix it.`,
    ``,
    `- Script: npm run ${rec.script}`,
    `- Profile: ${profile === 'test' ? 'Test account (FF_ACCOUNT=test)' : profile === 'whitelabel' ? 'White label app (FF_ACCOUNT=whitelabel, whitelabel-account.json)' : 'User account (FF_ACCOUNT=user)'}`,
    `- Full log: dashboard/runs/${rec.id}.log`,
    `- Run details: dashboard/runs/${rec.id}.json`,
    ...(shots.length ? [`- Screenshots / error context: ${shots.join(', ')}`] : []),
    ``,
    `Failure report:`,
    '```',
    report,
    '```',
    ``,
    `What to do:`,
    `1. Read CLAUDE.md first (project rules), then the log and the error-context.md / screenshot above to see the real screen at the failure.`,
    `2. Fix the cause in the page objects / utils, not with a one-off hack in the test. Don't change tests/imported/ and don't break the other flows.`,
    `3. Run: npx tsc --noEmit`,
    `4. Re-run from the failed step: $env:RESUME="1"; $env:FF_ACCOUNT="${profile}"; npm run ${rec.script}`,
    `5. Tell me what was wrong and what you changed.`,
  ].join('\n');
}

// ---------------------------------------------------------------- scheduled runs (dashboard/schedules.json)
const SCHED_FILE = path.join(__dirname, 'schedules.json');
const loadSchedules = () => readJson(SCHED_FILE, []);
const saveSchedules = (l) => writeJsonAtomic(SCHED_FILE, l);
function checkSchedules() {
  const now = new Date(), hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, today = now.toDateString();
  const list = loadSchedules(); let changed = false;
  for (const sc of list) {
    if (!sc.enabled || sc.time !== hhmm || !(sc.days || []).includes(now.getDay()) || sc.lastDay === today) continue;
    const items = (sc.scripts || []).filter((x) => scripts().some((y) => y.name === x)).map((x) => ({ script: x, options: runOptions({ ...(sc.options || {}), label: x }) }));
    if (!items.length) continue;
    if (helpers) items.splice(0, items.length, ...helpers.withPreflight(items, sc.name));
    sc.lastDay = today; sc.lastRun = Date.now(); changed = true;
    queue.push(...items);
    broadcast('queue', { items: queueState() });
    broadcast('schedule', { id: sc.id, name: sc.name, started: Date.now(), count: items.length });
    console.log(`[schedule] "${sc.name}" started: ${items.length} flow(s)`);
    startNextQueued();
  }
  if (changed) saveSchedules(list);
}
setInterval(checkSchedules, 30000);

// ---------------------------------------------------------------- generate a test script from selectors / a recording
const GEN_RULES = `You write Playwright + TypeScript tests for the FlexiFunnels QA project. Output ONLY the code of one .spec.ts file, no explanations, no markdown fences.
The file is saved in tests/imported/, so project imports start with ../../ . Always use this structure:

import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';
import { waitForManualStep } from '../../utils/manual-assist';
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';

test('<a short name>', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);
  const flow = new FlowReporter('<a short name>', <number of steps>);
  await flow.step('Log in', async () => { const login = new LoginPage(page, new TestContext('regular')); await login.openLogin(); await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); });
  await flow.step('<step name>', async () => { ...actions... });
  flow.completed({});
  await keepBrowserOpenIfSingleRun(page);
});

Rules: group the actions into 3-8 meaningful flow.step(...) blocks; keep the selectors exactly as given; replace any typed email/password login with the Log in step;
remove duplicate or accidental clicks; before clicking something that can be slow, use await expect(locator).toBeVisible({ timeout: 30000 });
never use isVisible({ timeout }) (it does not wait) - use locator.waitFor({ state: 'visible', timeout: N }).then(() => true).catch(() => false);
for popups use const popup = page.waitForEvent('popup'); ... const p2 = await popup; ; never hard-code passwords.`;
function convertSelectors(input, name) {
  // built-in converter (no AI): codegen lines are kept; bare selectors become clicks; grouped into steps
  const lines = String(input || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .filter((l) => !/^(import |test\(|\}\);?$|const \{|\/\/)/.test(l))
    .filter((l) => !/fill\('[^']*@[^']*'\)|Password'\s*\}\)\.fill|name: 'Login Now'|name: 'Email ID'|name: 'Password'|\/login['"]\)/.test(l));
  const actions = [];
  for (let l of lines) {
    l = l.replace(/;$/, '');
    if (/^await /.test(l) || /^const \w+ = await /.test(l) || /^const \w+Promise = /.test(l)) { actions.push(l + ';'); continue; }
    if (/^(page\d*\.)?(getBy\w+|locator|frameLocator)\(/.test(l)) { actions.push(`await ${l.startsWith('page') ? l : 'page.' + l}.click();`); continue; }
    if (/^[#.\[]|^\/\/|^xpath=|^text=|^[a-z]+\[/i.test(l)) { actions.push(`await page.locator(${JSON.stringify(l)}).click();`); continue; }
    actions.push(`// TODO: ${l}`);
  }
  const groups = []; for (let i = 0; i < actions.length; i += 5) groups.push(actions.slice(i, i + 5));
  const title = String(name || 'Generated scenario').replace(/'/g, '');
  return `import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';
import { waitForManualStep } from '../../utils/manual-assist';
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';

// Made by the built-in converter from your selectors - check each step, then press Check.
test('${title}', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);
  const flow = new FlowReporter('${title}', ${groups.length + 1});
  await flow.step('Log in', async () => {
    const login = new LoginPage(page, new TestContext('regular'));
    await login.openLogin();
    await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); // your login from my-details.json
  });
${groups.map((g, i) => `  await flow.step('Step ${i + 1}', async () => {\n${g.map((a) => '    ' + a).join('\n')}\n  });`).join('\n')}
  flow.completed({ Page: page.url() });
  await keepBrowserOpenIfSingleRun(page);
});
`;
}
async function ollamaGenerate(input, name, extra) {
  const base = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const sig = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  const tags = await (await fetch(`${base}/api/tags`, { signal: sig(2500) })).json();
  const models = (tags.models || []).map((m) => m.name); if (!models.length) throw new Error('no model');
  const model = process.env.OLLAMA_MODEL || models.find((m) => /coder/i.test(m)) || models.find((m) => /qwen2\.5/.test(m)) || models[0];
  const prompt = `${GEN_RULES}\n\nTest name: ${name || 'Generated scenario'}\n${extra ? `What the test should do: ${extra}\n` : ''}Selectors / recorded steps:\n${String(input).slice(0, 8000)}`;
  const r = await (await fetch(`${base}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: sig(240000),
    body: JSON.stringify({ model, prompt, stream: false, options: { temperature: 0.1, num_ctx: 8192 } }) })).json();
  let code = String(r.response || '').replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();
  const i = code.indexOf('import '); if (i > 0) code = code.slice(i);
  if (!/@playwright\/test/.test(code) || !/\btest\(/.test(code)) throw new Error('model did not return a test');
  return { code, source: `Ollama (${model})` };
}

/** Kills a child process and everything it started (npm -> playwright -> browsers). sync = wait for it (server exit). */
function killTree(proc, sync = false) {
  if (!proc || !proc.pid || proc.exitCode !== null) return;
  if (isWin) {
    const args = ['/pid', String(proc.pid), '/T', '/F'];
    try { if (sync) require('child_process').spawnSync('taskkill', args, { stdio: 'ignore', windowsHide: true, timeout: 10000 }); else spawn('taskkill', args, { stdio: 'ignore', windowsHide: true }).on('error', () => {}); } catch {}
  } else { try { process.kill(-proc.pid, 'SIGTERM'); } catch { try { proc.kill('SIGTERM'); } catch {} } }
}
/** Stops the current run. The queue goes on with the next flow, unless all = true ("Stop all": the queue is cleared too). */
function stopRun(all = false) {
  if (all && queue.length) { queue = []; broadcast('queue', { items: [] }); }
  if (!current) return all;
  current.stopped = true;
  if (all) current.stopAll = true;
  const proc = current.proc;
  if (!proc || !proc.pid) return true;
  killTree(proc);
  return true;
}

// ---------------------------------------------------------------- static files
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
               '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.log': 'text/plain; charset=utf-8',
               '.csv': 'text/plain; charset=utf-8', '.webm': 'video/webm', '.zip': 'application/zip', '.md': 'text/plain; charset=utf-8',
               '.mp4': 'video/mp4', '.webp': 'image/webp', '.gif': 'image/gif', '.jpeg': 'image/jpeg' };
function serveFile(res, file, req) {
  const safe = path.resolve(file);
  if (!safe.startsWith(ROOT)) return send(res, 403, 'Forbidden', 'text/plain');
  // videos (wallpapers): streamed, with range requests so they play and loop smoothly
  if (/\.(mp4|webm)$/i.test(safe)) {
    return fs.stat(safe, (err, st) => {
      if (err) return send(res, 404, 'Not found', 'text/plain');
      const type = MIME[path.extname(safe).toLowerCase()], range = req && req.headers.range;
      if (range) {
        const [a, b] = range.replace(/bytes=/, '').split('-'); const start = parseInt(a, 10) || 0, end = b ? parseInt(b, 10) : st.size - 1;
        res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Content-Type': type });
        return fs.createReadStream(safe, { start, end }).pipe(res);
      }
      res.writeHead(200, { 'Content-Length': st.size, 'Content-Type': type, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(safe).pipe(res);
    });
  }
  fs.readFile(safe, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, data, MIME[path.extname(safe).toLowerCase()] || 'application/octet-stream');
  });
}

// ---------------------------------------------------------------- routes
// ================================================================ the Assistant (AI agent chat)
// The agent itself is agent/chat/agent.mts (loaded with import(); Node runs the TypeScript directly). Here: the "host" it
// works through (flows, runs, queue - the same as the dashboard buttons), its endpoints, and what its cards do.
let agentMod = null;
const loadAgent = async () => { if (!agentMod) { agentMod = await import(require('url').pathToFileURL(path.join(ROOT, 'agent', 'chat', 'agent.mts')).href); agentMod.setApplyHost?.(agentHost); } return agentMod; };
const readBody = (req) => new Promise((resolve, reject) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 200000) req.destroy(); }); req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { reject(e); } }); });
const FLOW_GROUPS = [[/^funnel:(only|oneclick-path\d|regular-path\d)$/, 'Continue after a failure'], [/^funnel:/, 'Funnel'], [/^membership-inr:/, 'Membership INR'], [/^membership:/, 'Membership USD'],
  [/^single:/, 'Single product'], [/^optin:/, 'Email opt-in'], [/^split:/, 'Split test'], [/^trial:/, 'Free trial'], [/^app:/, 'Apps'], [/^combo:/, 'Combined flows'], [/^affiliate:/, 'Affiliate'],
  [/^purchase:/, 'Purchases'], [/^inspect:/, 'Inspect'], [/^coupon:/, 'Coupons'], [/^bump:/, 'Bumps'], [/^tickets:/, 'FlexiTickets'], [/^maint:/, 'Maintenance'], [/^preflight$/, 'Maintenance'], [/^check:/, 'Check existing'], [/^custom:/, 'Imported'], [/^wl:/, 'White label'], [/^saved:/, 'BugHunter tests']];
let agentFlowsCache = null;
const agentHost = {
  root: ROOT,
  flows() {
    // cached for 3 s: one BugHunter turn asks for the flow list several times
    if (agentFlowsCache && Date.now() - agentFlowsCache.at < 3000) return agentFlowsCache.list;
    const f = readJson(FLOWS_FILE, {}); const cards = f.flows || {}; const hidden = new Set(f.hidden || []);
    const list = scripts().filter((s) => !hidden.has(s.name)).map((s) => ({ ...s, card: cards[s.name] || {}, category: (FLOW_GROUPS.find(([re]) => re.test(s.name)) || [0, 'Other'])[1] }));
    agentFlowsCache = { at: Date.now(), list }; return list;
  },
  status() {
    const s = current && current.summary; const st = s && (s.steps || []).filter((x) => x.state === 'running').pop();
    return { running: current ? { id: current.id, script: current.script, started: current.started, step: st ? `${st.n}/${st.total} ${st.title}` : '', manual: s && s.manual ? String(s.manual.title || s.manual) : '' } : null, queue: queueState() };
  },
  runs: (n) => loadIndex().slice(0, n),
  run(id) { const safe = String(id).replace(/[^\w-]/g, ''); const rec = readJson(path.join(RUNS, `${safe}.json`), null); if (!rec) return null; const idx = loadIndex().find((r) => r.id === safe) || {}; return { ...idx, ...rec, profile: (rec.options || {}).profile || idx.profile }; },
  log: (id) => { try { return fs.readFileSync(path.join(RUNS, `${String(id).replace(/[^\w-]/g, '')}.log`), 'utf8'); } catch { return ''; } },
};
/** Rewrites a JSON file keeping its indentation and line endings. */
function writeJsonLike(file, obj) {
  const raw = fs.readFileSync(file, 'utf8'); const ind = ((raw.match(/\n( +)"/) || [])[1] || '  ').length; const crlf = /\r\n/.test(raw);
  let out = JSON.stringify(obj, null, ind) + '\n'; if (crlf) out = out.replace(/\n/g, '\r\n'); writeJsonAtomic(file, null, out);
}
const slugOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'test';
/** What a card button does. Runs go through the normal start / queue; saves write tests/saved + package.json + flows.json. */
// ---- editions + team sync (dashboard/edition.js, dashboard/team-sync.js)
const edition = require('./edition');
const teamSync = require('./team-sync');
const wlAudit = require('./wl-audit-server'); // Results -> White label audit (read-only view of WhiteLabel_Audit/)
const subsServer = require('./subs-server'); // Subscriptions tab: subscriptions to check later + reminders
const notifyEmail = require('./notify-email'); // run result emails (Settings -> General -> Notifications)
let helpers = null; // dashboard/helpers-server.js (admin only): digest, pre-flight, auto-resume, weekly cleanup - created below
if (!edition.isTeam && fs.existsSync(path.join(__dirname, 'helpers-server.js')) && fs.existsSync(path.join(ROOT, 'agent', 'digest.mts'))) {
  try {
    helpers = require('./helpers-server')({ ROOT, send, readBody, broadcast, notifyEmail, PORT, runOptions,
      hasScript: (n) => scripts().some((x) => x.name === n),
      enqueue: (items, o = {}) => { if (o.front) queue.unshift(...items); else queue.push(...items); broadcast('queue', { items: queueState() }); setTimeout(startNextQueued, 1600); },
      dropBatch: (b) => { const before = queue.length; queue = queue.filter((q) => !(q.options && q.options.batch === b)); broadcast('queue', { items: queueState() }); return before - queue.length; } });
  } catch (e) { console.log(`[dashboard] helpers not loaded: ${e.message}`); }
}
// ---- local add-ons (admin copy only, optional): dashboard/local/<name>-server.js answers /api/local/<name>/..., every other
// .js / .css file in dashboard/local/ is added to the dashboard page. The folder may not exist (then nothing happens); it is
// never part of the team edition (scripts/build-team.mjs skips it).
const LOCAL_DIR = path.join(__dirname, 'local');
const localFiles = () => { try { return !edition.isTeam && fs.existsSync(LOCAL_DIR) ? fs.readdirSync(LOCAL_DIR) : []; } catch { return []; } };
const localAddons = [];
for (const f of localFiles().filter((x) => /^[\w-]+-server\.js$/.test(x))) {
  try { localAddons.push({ prefix: `/api/local/${f.replace(/-server\.js$/, '')}/`, mod: require(path.join(LOCAL_DIR, f)) }); console.log(`[dashboard] local add-on: ${f}`); }
  catch (e) { console.log(`[dashboard] local add-on ${f} not loaded: ${e.message}`); }
}
const localAssets = () => localFiles().filter((x) => /^[\w-]+\.(js|css)$/.test(x) && !/-server\.js$/.test(x)).sort();
// ---- QA Lab (bug sheets -> test cases -> runs -> report): dashboard/qa-server.js + agent/qa/*.mts
// (admin edition only - the team edition does not contain this code; without it /api/qa answers 404)
const qaAvailable = !edition.isTeam && fs.existsSync(path.join(__dirname, 'qa-server.js')) && fs.existsSync(path.join(ROOT, 'agent', 'qa'));
const qa = !qaAvailable ? { handle: async (p, req, res) => send(res, 404, { error: 'QA Lab is not part of this edition' }), onRunFinished: async () => {} } : require('./qa-server')({ ROOT, send, broadcast, onLearnable: () => scheduleLearn(),
  /** a QA test case run goes through the normal start / queue (one run at a time); it always ends by itself */
  enqueueRun(script, opts) {
    const options = runOptions({ ...opts, closeWhenDone: true });
    if (current) { queue.push({ script, options }); broadcast('queue', { items: queueState() }); return `queued after "${current.label || current.script}"`; }
    const r = startRun(script, options); return `started run ${r.id}`;
  } });
// learning (admin): the learned profile (agent/qa/learn.mts) is rebuilt in the background after approvals / edits / runs;
// the product knowledge is re-discovered (read-only) when it is older than the configured days and nothing is running
let learnTimer = null, autoDiscover = null;
function scheduleLearn() {
  if (edition.isTeam || !qaAvailable) return;
  clearTimeout(learnTimer);
  learnTimer = setTimeout(async () => {
    try { const l = await import(require('url').pathToFileURL(path.join(ROOT, 'agent', 'qa', 'learn.mts')).href); if (l.learnSettings().enabled) { l.buildProfile(); broadcast('qa', { learned: true }); } } catch (e) { console.warn(`learning: ${e.message}`); }
  }, 20000);
}
if (!edition.isTeam && qaAvailable) {
  setTimeout(scheduleLearn, 15000);
  setInterval(async () => {
    try {
      if (current || autoDiscover) return;
      const l = await import(require('url').pathToFileURL(path.join(ROOT, 'agent', 'qa', 'learn.mts')).href); const st = l.learnSettings();
      if (!st.enabled || !st.autoKnowledgeDays) return;
      const k = readJson(path.join(ROOT, process.env.QA_DATA_DIR || 'qa-data', 'knowledge.json'), null);
      if (k && Date.now() - (k.verifiedAt || 0) < st.autoKnowledgeDays * 864e5) return;
      fs.mkdirSync(path.join(ROOT, 'qa-data', 'discovery'), { recursive: true });
      const log = fs.openSync(path.join(ROOT, 'qa-data', 'discovery', 'auto.log'), 'w');
      autoDiscover = spawn(process.execPath, [path.join(ROOT, 'agent', 'qa', 'discover.mts'), '--profile', st.profile, '--limit', '100', '--minutes', '12'], { cwd: ROOT, env: process.env, stdio: ['ignore', log, log], windowsHide: true });
      autoDiscover.on('close', () => { autoDiscover = null; scheduleLearn(); broadcast('qa', { changed: true }); });
    } catch { /* next hour */ }
  }, 60 * 60 * 1000);
}
// team sync: the admin's receiver (when turned on) shows team data live; the team edition sends + retries its outbox
let teamReceiverState = { running: false };
const onTeamIngest = (env) => broadcast('team-live', { member: env.member, kind: env.kind, status: env.data && env.data.status, script: env.data && env.data.script });
if (!edition.isTeam) teamReceiverState = teamSync.startReceiver(onTeamIngest);
else {
  const flush = () => teamSync.flushOutbox(edition.teamConfig()).catch(() => {});
  setTimeout(flush, 5000); setInterval(flush, 5 * 60 * 1000);
}
async function performAgentAction(a, defaults, chatId) {
  const d = a.data || {};
  // Claude Code (this PC) makes a proposed code change in the background; its result comes into the chat as a message
  if (a.kind === 'code') { const agent = await loadAgent(); return agent.startCodeApply(chatId, a, (kind, t) => broadcast('agent', { chatId, kind, text: t || '' })); }
  // MCP tool test suite (QA Lab job); its result + report link come back into the chat
  if (a.kind === 'suite') {
    if (!qa.startToolSuite) throw new Error('QA Lab is not part of this edition');
    const job = await qa.startToolSuite({ ...d, onDone: async (r) => {
      const agent = await loadAgent();
      const parts = [['Working', r.working], ['Not working', r.notWorking], ['Partially working', r.partial], ['No tool', r.noTool], ['Needs data', r.needsData], ['Manual check', r.manual], ['Not tested', r.notTested]].filter(([, n]) => n).map(([k, n]) => `${k}: **${n}**`).join(' · ');
      agent.postAssistant(chatId, `**MCP tool test finished** (${r.id})\n\n${parts}\n\n[⬇ Download the report (.xlsx)](${r.report}) - also in QA Lab -> Support & MCP.${r.problems.length ? `\n\n**Needs a look:**\n${r.problems.map((x) => `- ${x}`).join('\n')}` : ''}`, 'MCP tool suite');
      broadcast('agent', { chatId, kind: 'done', text: '' });
    } });
    return `started (${job.id}) - testing ${(d.features || []).length} features; progress in QA Lab, the report link comes here when it is done`;
  }
  if (a.kind === 'run') {
    // closeWhenDone: a BugHunter run must END by itself (no "close the browser to finish"), so its report can follow
    const options = runOptions({ ...(defaults || {}), ...(d.fields || {}), ...(d.account ? { account: d.account } : {}), ...(d.resume ? { resume: true } : {}), label: a.title.replace(/^Run:\s*/, '') + (d.resume ? ' (resume)' : ''), closeWhenDone: true });
    if (current) { queue.push({ script: d.script, options }); broadcast('queue', { items: queueState() }); return `queued (after "${current.label || current.script}")`; }
    const r = startRun(d.script, options);
    return `started run ${r.id}`;
  }
  if (a.kind === 'save') {
    const pkgFile = path.join(ROOT, 'package.json'), pkg = readJson(pkgFile, {});
    const flows = readJson(FLOWS_FILE, {}); flows.flows = flows.flows || {};
    let slug = slugOf(d.name); for (let i = 2; pkg.scripts[`saved:${slug}`] || flows.flows[`saved:${slug}`]; i++) slug = `${slugOf(d.name)}-${i}`;
    const script = `saved:${slug}`;
    if (d.kind === 'generated') {
      const src = path.join(ROOT, 'generated', path.basename(String(d.file)));
      if (!fs.existsSync(src)) throw new Error(`generated/${d.file} is gone`);
      fs.mkdirSync(path.join(ROOT, 'tests', 'saved'), { recursive: true });
      // one folder deeper than generated/: '../pages/..' -> '../../pages/..'
      const code = fs.readFileSync(src, 'utf8').replace(/(from\s+['"])\.\.\//g, '$1../../').replace(/NOT REVIEWED YET\./, `SAVED as npm run ${script} on ${new Date().toISOString().slice(0, 10)}.`);
      fs.writeFileSync(path.join(ROOT, 'tests', 'saved', `${slug}.spec.ts`), code);
      pkg.scripts[script] = `playwright test tests/saved/${slug}.spec.ts --headed`;
      const steps = [...code.matchAll(/flow\.step\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);
      flows.flows[script] = { t: d.name, d: d.description || `Saved from the Assistant (${d.file}).`, s: steps, tags: ['Saved from the Assistant'] };
    } else {
      const base = flows.flows[d.script] || {};
      if (!pkg.scripts[d.script]) throw new Error(`flow ${d.script} is gone`);
      const presetOptions = presetOptionsOf({ ...(d.fields || {}), ...(d.account ? { account: d.account } : {}) });
      // from a terminal the preset runs the same flow with the same settings (env vars the flow reads)
      const ENV = { account: 'FF_ACCOUNT', projectName: 'QA_PROJECT_NAME', membershipCourse: 'MEMBERSHIP_COURSE', checkUrl: 'CHECK_URL', feUrl: 'FE_URL', productGateway: 'PRODUCT_GATEWAY', checkoutCurrency: 'CHECKOUT_CURRENCY', gateway: 'INR_GATEWAY', purchaseUrl: 'PURCHASE_URL' };
      // values go into a shell command line: keep only plain characters (no quotes, $, %, `, &, |, <, >, ;, ^, !)
      const envs = Object.entries(presetOptions).filter(([k, v]) => ENV[k] && v !== '' && v != null).map(([k, v]) => `${ENV[k]}="${String(v).replace(/[^\w\s.,:/?=#@+~()[\]{}-]/g, '').trim()}"`);
      pkg.scripts[script] = envs.length ? `cross-env ${envs.join(' ')} npm run ${d.script}` : `npm run ${d.script}`;
      flows.flows[script] = { t: d.name, d: d.description || `${base.t || d.script}, saved with its settings.`, s: base.s || [], tags: [...(base.tags || []), 'Saved preset'],
        ...(base.profile ? { profile: base.profile } : {}), preset: { base: d.script, options: presetOptions },
        fields: (base.fields || []).filter((f) => !(f.key in presetOptions)) };
    }
    if (!(flows.prefixes || []).includes('saved')) flows.prefixes = [...(flows.prefixes || []), 'saved'];
    writeJsonLike(pkgFile, pkg); writeJsonLike(FLOWS_FILE, flows);
    broadcast('flows-changed', { script });
    return `saved as "${d.name}" (${script}) - in the dashboard under Saved tests`;
  }
  if (a.kind === 'delete') {
    const script = String(d.script || ''); if (!script.startsWith('saved:')) throw new Error('only saved tests can be deleted here');
    const pkgFile = path.join(ROOT, 'package.json'), pkg = readJson(pkgFile, {}); const flows = readJson(FLOWS_FILE, {});
    const file = path.join(ROOT, 'tests', 'saved', `${script.slice(6)}.spec.ts`);
    delete pkg.scripts[script]; if (flows.flows) delete flows.flows[script];
    writeJsonLike(pkgFile, pkg); writeJsonLike(FLOWS_FILE, flows);
    if (fs.existsSync(file)) fs.rmSync(file);
    broadcast('flows-changed', { script });
    return `deleted ${script}`;
  }
  throw new Error(`unknown action ${a.kind}`);
}
async function handleAgent(p, req, res, url) {
  const agent = await loadAgent();
  if (p === '/api/agent/info') return send(res, 200, await agent.providerInfo());
  if (p === '/api/agent/chats') return send(res, 200, agent.listChats());
  // attachments: screenshots + voice notes (raw body, X-File-Name header; max 20 MB) and serving them back to the chat
  if (p === '/api/agent/upload' && req.method === 'POST') {
    const files = await import(require('url').pathToFileURL(path.join(ROOT, 'agent', 'chat', 'files.mts')).href);
    const chunks = []; let n = 0, tooBig = false;
    await new Promise((resolve, reject) => { req.on('data', (c) => { n += c.length; if (n > files.MAX_UPLOAD) { tooBig = true; } else chunks.push(c); }); req.on('end', resolve); req.on('error', reject); });
    if (tooBig) return send(res, 413, { error: 'file too big (max 20 MB)' });
    try { const meta = files.saveUpload(Buffer.concat(chunks), decodeURIComponent(String(req.headers['x-file-name'] || '')), String(req.headers['content-type'] || '')); return send(res, 200, meta); }
    catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (p === '/api/agent/file' && req.method === 'GET') {
    const files = await import(require('url').pathToFileURL(path.join(ROOT, 'agent', 'chat', 'files.mts')).href);
    const meta = files.fileMeta(String(url.searchParams.get('id') || ''));
    if (!meta) return send(res, 404, { error: 'no such file' });
    if (url.searchParams.get('meta')) return send(res, 200, meta);
    res.writeHead(200, { 'Content-Type': meta.mime, 'Cache-Control': 'private, max-age=86400' }); return fs.createReadStream(files.filePath(meta)).pipe(res);
  }
  if (p === '/api/agent/chat' && req.method === 'GET') { const c = agent.getChat(url.searchParams.get('id') || ''); return c ? send(res, 200, c) : send(res, 404, { error: 'No such chat' }); }
  if (p === '/api/agent/chat' && req.method === 'DELETE') { agent.deleteChat(url.searchParams.get('id') || ''); return send(res, 200, { ok: true }); }
  if (p === '/api/agent/chat/rename' && req.method === 'POST') { const b = await readBody(req); const c = agent.renameChat(String(b.id || ''), String(b.title || '')); return c ? send(res, 200, { ok: true, title: c.title }) : send(res, 400, { error: 'No such chat, or an empty name' }); }
  if (p === '/api/agent/chat' && req.method === 'POST') {
    const b = await readBody(req);
    const attach = (Array.isArray(b.files) ? b.files : []).map(String).filter((x) => /^f[\w]+$/.test(x)).slice(0, 8);
    const text = String(b.text || '').trim(); if (!text && !attach.length) return send(res, 400, { error: 'Type a message' });
    const provider = ['claude', 'gemini', 'ollama', 'claudecode', 'ergo'].includes(b.provider) ? b.provider : await agent.defaultProvider();
    // saved + returned at once; the answer is worked out in the background and pushed to the page as it comes
    let chat; try { chat = agent.beginTurn(b.chatId || null, text, provider, false, attach); } catch (e) { return send(res, 409, { error: e.message }); }
    send(res, 200, { chat });
    const emit = (kind, t) => broadcast('agent', { chatId: chat.id, kind, text: t || '' });
    agent.runTurn(agentHost, chat.id, emit).catch((e) => { emit('progress', `error: ${e.message}`); emit('done'); });
    return;
  }
  if (p === '/api/agent/act' && req.method === 'POST') {
    const b = await readBody(req);
    const c = await agent.act(String(b.chatId || ''), String(b.actionId || ''), !!b.do, (a) => performAgentAction(a, b.defaults, String(b.chatId || '')));
    return c ? send(res, 200, c) : send(res, 404, { error: 'No such chat' });
  }
  return send(res, 404, { error: 'Unknown assistant call' });
}

// one bad request must never take the server down: errors (sync or from an async handler) answer 500 JSON
const failRequest = (res, e) => {
  console.error(`[dashboard] request failed: ${e && e.stack ? e.stack : e}`);
  try { if (!res.headersSent) send(res, 500, { error: String((e && e.message) || e) }); else if (!res.writableEnded) res.end(); } catch {}
};
const server = http.createServer((req, res) => {
  try { const r = handleRequest(req, res); if (r && typeof r.catch === 'function') r.catch((e) => failRequest(res, e)); }
  catch (e) { failRequest(res, e); }
});
function handleRequest(req, res) {
  // a request must be addressed to this computer (blocks DNS-rebinding pages) and, if it comes from a page, from the
  // dashboard's own origin (http://localhost:<PORT> / http://127.0.0.1:<PORT>); no Origin (same-origin GET, curl) is fine
  const origin = String(req.headers.origin || '');
  if (!LOCAL_HOST.test(String(req.headers.host || ''))) return send(res, 403, 'Forbidden: the dashboard only answers on localhost', 'text/plain');
  if (origin && !OWN_ORIGINS.has(origin.toLowerCase())) return send(res, 403, 'Forbidden: only the dashboard page itself can use the dashboard API', 'text/plain');
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  const url = new URL(req.url, `http://${req.headers.host}`);
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Bad address', 'text/plain'); }

  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  // team edition: the advanced features are not served (most of their code is not even in the team folder)
  if (edition.isTeam && edition.TEAM_BLOCKED.some((re) => re.test(p))) return send(res, 403, { error: 'Not available in the team edition.' });
  if (p === '/api/edition' && req.method === 'GET') {
    const c = edition.teamConfig();
    return send(res, 200, edition.isTeam ? { edition: 'team', member: c.member || '', reportTo: c.reportTo ? (/^https?:/i.test(c.reportTo) ? c.reportTo.replace(/\/\/([^/]+).*/, '//$1') : 'shared folder') : '', configured: !!c.reportTo, outbox: teamSync.outboxCount() } : { edition: 'admin' });
  }
  // team edition: the member's name (shown on the admin's dashboard) + a connection test
  if (edition.isTeam && p === '/api/team-edition' && req.method === 'POST') {
    readBody(req).then(async (b) => {
      if (typeof b.member === 'string') edition.saveTeamConfig({ member: b.member.trim().slice(0, 60) });
      const r = b.test ? await teamSync.push('hello', { at: Date.now() }, edition.teamConfig()) : 'saved';
      send(res, 200, { ok: true, result: r, outbox: teamSync.outboxCount() });
    }).catch((e) => send(res, 400, { error: e.message }));
    return;
  }
  // admin edition: Team sync settings (receiver on its own port, token, shared folder) + the live team data
  // subscriptions to watch (renewal day, emails, grace) + their reminders - dashboard/subs-server.js
  if (p.startsWith('/api/wl-audit')) { if (!wlAudit.handle(req, res, p, url, send)) send(res, 404, { error: 'not found' }); return; }
  if (p.startsWith('/api/subs')) { subsServer.handle(req, res, p, send).then((done) => { if (!done) send(res, 404, { error: 'not found' }); }).catch((e) => send(res, 500, { error: e.message })); return; }
  // run result emails
  if (p === '/api/notify-email' && req.method === 'GET') return send(res, 200, notifyEmail.publicSettings());
  if (p === '/api/notify-email' && req.method === 'POST') { readBody(req).then((b) => send(res, 200, notifyEmail.saveSettings(b))).catch((e) => send(res, 400, { error: e.message })); return; }
  if (p === '/api/notify-email/test' && req.method === 'POST') { notifyEmail.sendTest().then((n) => send(res, 200, { ok: true, text: `Test email sent (${n} recipient${n === 1 ? '' : 's'})` })).catch((e) => send(res, 400, { ok: false, error: e.message })); return; }
  if (!edition.isTeam && p === '/api/team-sync' && req.method === 'GET') { const s = teamSync.settings(); return send(res, 200, { ...s, running: !!teamReceiverState.running, lan: teamSync.lanAddresses() }); }
  if (!edition.isTeam && p === '/api/team-sync' && req.method === 'POST') {
    readBody(req).then((b) => {
      const patch = {}; if (typeof b.enabled === 'boolean') patch.enabled = b.enabled; if (b.port) patch.port = Math.min(65535, Math.max(1024, Number(b.port) || 4179));
      if (typeof b.folder === 'string') patch.folder = b.folder.trim(); if (b.newToken) patch.token = '';
      teamSync.saveSettings(patch); teamReceiverState = teamSync.startReceiver(onTeamIngest);
      send(res, 200, { ...teamSync.settings(), running: !!teamReceiverState.running, lan: teamSync.lanAddresses() });
    }).catch((e) => send(res, 400, { error: e.message }));
    return;
  }
  if (!edition.isTeam && p === '/api/team-live' && req.method === 'GET') return send(res, 200, teamSync.teamLive());
  if (!edition.isTeam && p === '/api/team-live/file' && req.method === 'GET') {
    const rel = String(url.searchParams.get('f') || ''); const f = path.join(__dirname, rel);
    if (!/^team-data\/[\w.-]+\/runs\/[\w.-]+\.(png|jpe?g)$/.test(rel) || !f.startsWith(teamSync.DATA) || !fs.existsSync(f)) return send(res, 404, 'not found', 'text/plain');
    return send(res, 200, fs.readFileSync(f), /\.png$/.test(f) ? 'image/png' : 'image/jpeg');
  }
  if (p === '/api/frame') return send(res, 200, lastFrame || {});
  // ---- my-details.json: each team member's own login / test email / name (Settings -> My details)
  if (p === '/api/my-details' && req.method === 'GET') {
    const d = readJson(path.join(ROOT, 'my-details.json'), null) || readJson(path.join(ROOT, 'my-details.example.json'), {});
    return send(res, 200, { exists: fs.existsSync(path.join(ROOT, 'my-details.json')), loginEmail: d.loginEmail || '', hasPassword: !!d.loginPassword,
      testEmail: d.testEmail || '', firstName: d.firstName || '', phone: d.phone || '', city: d.city || '' });
  }
  if (p === '/api/my-details' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const b = JSON.parse(body || '{}'), file = path.join(ROOT, 'my-details.json');
        const cur = readJson(file, null) || readJson(path.join(ROOT, 'my-details.example.json'), {});
        const clean = (v) => String(v || '').replace(/[\r\n]/g, '').trim().slice(0, 200);
        const next = { _help: cur._help || 'Your own details. Each team member edits this file. It is not shared through git.' };
        for (const k of ['loginEmail', 'testEmail', 'firstName', 'phone', 'city']) next[k] = b[k] !== undefined ? clean(b[k]) : cur[k] || '';
        next.loginPassword = b.loginPassword ? String(b.loginPassword).slice(0, 200) : cur.loginPassword || '';
        if (next.testEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next.testEmail)) return send(res, 400, { error: 'The test email does not look like an email address.' });
        writeJsonAtomic(file, next);
        send(res, 200, { ok: true });
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  // ---- import a test script (Dashboard -> Import test): saved in tests/imported/, shown under "Imported"
  if (p === '/api/import' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 400000) req.destroy(); });
    req.on('end', () => {
      try {
        const b = JSON.parse(body || '{}');
        const r = require('../scripts/import-test.js').importTest(String(b.name || ''), String(b.code || ''), String(b.title || '').slice(0, 80));
        send(res, 200, r);
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  if (p === '/api/imported' && req.method === 'GET') return send(res, 200, readJson(path.join(ROOT, 'tests', 'imported', 'imported.json'), {}));
  // ---- imported scripts: code, check (compiles + lists tests), rename, delete
  const IMP_DIR = path.join(ROOT, 'tests', 'imported'), IMP_META = path.join(IMP_DIR, 'imported.json');
  const impFile = (script) => { const slug = String(script || '').replace(/^custom:/, '').replace(/[^a-z0-9-]/g, ''); return slug ? path.join(IMP_DIR, `${slug}.spec.ts`) : null; };
  if (p === '/api/imported/code') {
    const f = impFile(url.searchParams.get('script'));
    return f && fs.existsSync(f) ? send(res, 200, fs.readFileSync(f, 'utf8'), 'text/plain; charset=utf-8') : send(res, 404, { error: 'Not found' });
  }
  if (p === '/api/imported' && req.method === 'DELETE') {
    const script = String(url.searchParams.get('script') || ''); const f = impFile(script);
    if (!f || !script.startsWith('custom:')) return send(res, 400, { error: 'Unknown script' });
    try { fs.rmSync(f, { force: true }); } catch {}
    const meta = readJson(IMP_META, {}); delete meta[script]; writeJsonAtomic(IMP_META, meta);
    const pkgFile = path.join(ROOT, 'package.json'), raw = fs.readFileSync(pkgFile, 'utf8'), eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const pkg = JSON.parse(raw); if (pkg.scripts) delete pkg.scripts[script];
    writeJsonAtomic(pkgFile, null, JSON.stringify(pkg, null, 2).replace(/\n/g, eol) + eol);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/imported/rename' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => { try { const b = JSON.parse(body || '{}'); const meta = readJson(IMP_META, {});
      if (!meta[b.script]) return send(res, 404, { error: 'Unknown script' });
      meta[b.script].title = String(b.title || '').slice(0, 80) || meta[b.script].title; if (b.notes !== undefined) meta[b.script].notes = String(b.notes).slice(0, 500);
      writeJsonAtomic(IMP_META, meta); send(res, 200, { ok: true }); } catch (e) { send(res, 400, { error: e.message }); } });
    return;
  }
  if (p === '/api/import/check' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 400000) req.destroy(); });
    req.on('end', async () => {
      try {
        const b = JSON.parse(body || '{}'), code = String(b.code || '');
        if (!/\bfrom\s+['"]@playwright\/test['"]/.test(code) || !/\btest\s*\(/.test(code))
          return send(res, 200, { ok: false, error: 'This does not look like a Playwright test: it must import from "@playwright/test" and contain test(...).' });
        fs.mkdirSync(IMP_DIR, { recursive: true });
        const tmp = path.join(IMP_DIR, `zz-check-${Date.now()}.spec.ts`);
        fs.writeFileSync(tmp, code);
        // async (spawnSync froze the whole server for up to 90 s); killed with its process tree after 90 s
        const r = await new Promise((resolve) => {
          const chunks = { stdout: '', stderr: '' }; let settled = false;
          const child = spawn(isWin ? 'npx.cmd' : 'npx', ['playwright', 'test', path.relative(ROOT, tmp).replace(/\\/g, '/'), '--list', '--reporter=line'],
            { cwd: ROOT, shell: isWin, windowsHide: true, env: { ...process.env, FORCE_COLOR: '0' } });
          const end = (status) => { if (settled) return; settled = true; clearTimeout(timer); resolve({ status, ...chunks }); };
          const timer = setTimeout(() => { killTree(child); chunks.stderr += '\nThe check took longer than 90 seconds and was stopped.'; end(null); }, 90000);
          child.stdout.on('data', (c) => { chunks.stdout += c; });
          child.stderr.on('data', (c) => { chunks.stderr += c; });
          child.on('error', (e) => { chunks.stderr += `\n${e.message}`; end(null); });
          child.on('close', (code) => end(code));
        });
        try { fs.rmSync(tmp, { force: true }); } catch {}
        const out = `${r.stdout || ''}\n${r.stderr || ''}`;
        const tests = out.split(/\r?\n/).filter((l) => /›/.test(l)).map((l) => l.split('›').slice(2).join('›').trim() || l.trim());
        if (r.status === 0 && tests.length) return send(res, 200, { ok: true, tests });
        const err = out.split(/\r?\n/).filter((l) => l.trim() && !/^Listing tests|^Total:/.test(l)).slice(0, 25).join('\n');
        send(res, 200, { ok: false, error: err || 'No tests found in this file.' });
      } catch (e) { send(res, 400, { ok: false, error: e.message }); }
    });
    return;
  }
  // ---- bug sheet: dashboard/bugs/bugs.json + screenshots in dashboard/bugs/img/
  const BUGS_DIR = path.join(__dirname, 'bugs'), BUGS = path.join(BUGS_DIR, 'bugs.json'), BUG_IMG = path.join(BUGS_DIR, 'img');
  const loadBugs = () => readJson(BUGS, []);
  const saveBugs = (list) => { fs.mkdirSync(BUGS_DIR, { recursive: true }); writeJsonAtomic(BUGS, list); };
  if (p === '/api/bugs' && req.method === 'GET') return send(res, 200, loadBugs());
  if (p === '/api/bugs' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 200000) req.destroy(); });
    req.on('end', () => {
      try {
        const b = JSON.parse(body || '{}'), list = loadBugs();
        const t = (v, n) => String(v ?? '').slice(0, n);
        const clean = { title: t(b.title, 200), scenario: t(b.scenario, 5000), expected: t(b.expected, 3000), actual: t(b.actual, 3000),
          severity: ['Low', 'Medium', 'High', 'Critical'].includes(b.severity) ? b.severity : 'Medium', status: b.status === 'Closed' ? 'Closed' : 'Open',
          flow: t(b.flow, 200), runId: t(b.runId, 60), url: t(b.url, 1000), assignee: t(b.assignee, 100),
          issue: t(b.issue, 3000), observation: t(b.observation, 3000), projectLink: t(b.projectLink, 1000), salesLink: t(b.salesLink, 1000),
          checkoutLink: t(b.checkoutLink, 1000), productName: t(b.productName, 200), videoUrl: t(b.videoUrl, 1000),
          screenshots: (Array.isArray(b.screenshots) ? b.screenshots : []).filter((x) => /^bugs\/img\/[\w.-]+$/.test(x)).slice(0, 12) };
        if (!clean.title) return send(res, 400, { error: 'A bug needs a title.' });
        let bug = b.id && list.find((x) => x.id === b.id);
        if (bug) { Object.assign(bug, clean, { updated: Date.now() }); if (clean.status === 'Closed' && !bug.closed) bug.closed = Date.now(); if (clean.status === 'Open') delete bug.closed; }
        else {
          const next = list.reduce((m, x) => Math.max(m, parseInt(String(x.id).replace(/\D/g, ''), 10) || 0), 0) + 1;
          bug = { id: `BUG-${String(next).padStart(3, '0')}`, ...clean, created: Date.now(), updated: Date.now() };
          list.unshift(bug);
        }
        saveBugs(list); send(res, 200, bug);
        // team edition: the bug also goes to the admin's dashboard (screenshots stay on this laptop)
        if (edition.isTeam) teamSync.push('bug', { ...bug, screenshots: (bug.screenshots || []).length }, edition.teamConfig()).catch(() => {});
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  if (p === '/api/bugs' && req.method === 'DELETE') {
    const id = String(url.searchParams.get('id') || ''); const list = loadBugs(); const bug = list.find((x) => x.id === id);
    if (!bug) return send(res, 404, { error: 'Not found' });
    for (const f of bug.screenshots || []) try { fs.rmSync(path.join(__dirname, f), { force: true }); } catch {}
    saveBugs(list.filter((x) => x.id !== id)); return send(res, 200, { ok: true });
  }
  if (p === '/api/bugs/image' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 12 * 1024 * 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const b = JSON.parse(body || '{}'); fs.mkdirSync(BUG_IMG, { recursive: true });
        const name = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        if (b.fromFile) { // a failure screenshot from test-results/
          const src = path.resolve(ROOT, String(b.fromFile));
          if (!src.startsWith(path.join(ROOT, 'test-results')) || !fs.existsSync(src)) return send(res, 400, { error: 'Screenshot not found' });
          const dest = `${name}${path.extname(src) || '.png'}`; fs.copyFileSync(src, path.join(BUG_IMG, dest)); return send(res, 200, { file: `bugs/img/${dest}` });
        }
        const m = String(b.data || '').match(/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/);
        if (!m) return send(res, 400, { error: 'Not an image' });
        const dest = `${name}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`; fs.writeFileSync(path.join(BUG_IMG, dest), Buffer.from(m[2], 'base64'));
        send(res, 200, { file: `bugs/img/${dest}` });
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  // ---- team dashboard: shift reports imported from team members (dashboard/team/*.json)
  const TEAM_DIR = path.join(__dirname, 'team');
  if (p === '/api/team' && req.method === 'GET') {
    let list = [];
    try { list = fs.readdirSync(TEAM_DIR).filter((f) => f.endsWith('.json')).map((f) => { const r = readJson(path.join(TEAM_DIR, f), null); return r && { ...r, _file: f }; }).filter(Boolean); } catch {}
    list.sort((a, b) => String(b.shift && b.shift.start).localeCompare(String(a.shift && a.shift.start)));
    return send(res, 200, list);
  }
  if (p === '/api/team/import' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 40 * 1024 * 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const r = JSON.parse(body || '{}');
        if (r.type !== 'ff-shift-report' || !r.member || !r.member.name || !r.shift || !r.shift.start) return send(res, 400, { error: 'This is not a shift report file (export it from Shift Report on the dashboard).' });
        fs.mkdirSync(TEAM_DIR, { recursive: true });
        const slug = (String(r.member.name) + '-' + String(r.shift.start)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
        const file = path.join(TEAM_DIR, `${slug}.json`); const existed = fs.existsSync(file);
        fs.writeFileSync(file, JSON.stringify({ ...r, importedAt: Date.now() }));
        send(res, 200, { ok: true, replaced: existed, file: `${slug}.json` });
      } catch (e) { send(res, 400, { error: 'Could not read that file: ' + e.message }); }
    });
    return;
  }
  if (p === '/api/team' && req.method === 'DELETE') {
    const f = String(url.searchParams.get('file') || ''); const all = url.searchParams.get('all') === '1';
    try {
      if (all) { for (const x of fs.readdirSync(TEAM_DIR)) if (x.endsWith('.json')) fs.rmSync(path.join(TEAM_DIR, x), { force: true }); }
      else if (/^[a-z0-9-]+\.json$/.test(f)) fs.rmSync(path.join(TEAM_DIR, f), { force: true });
      else return send(res, 400, { error: 'Unknown file' });
    } catch {}
    return send(res, 200, { ok: true });
  }
  // ---- schedules
  if (p === '/api/schedules' && req.method === 'GET') return send(res, 200, loadSchedules());
  if (p === '/api/schedules' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const b = JSON.parse(body || '{}'), list = loadSchedules();
        const clean = { name: String(b.name || 'Schedule').slice(0, 80), time: /^\d{2}:\d{2}$/.test(b.time) ? b.time : '02:00',
          days: (Array.isArray(b.days) ? b.days : [1, 2, 3, 4, 5]).map(Number).filter((d) => d >= 0 && d <= 6), enabled: b.enabled !== false,
          scripts: (Array.isArray(b.scripts) ? b.scripts : []).filter((x) => scripts().some((y) => y.name === x)).slice(0, 40), options: b.options || {} };
        if (!clean.scripts.length) return send(res, 400, { error: 'Pick at least one flow.' });
        let sc = b.id && list.find((x) => x.id === b.id);
        if (sc) {
          // a new time or new days = a new plan: allow it to run again today
          if (sc.time !== clean.time || JSON.stringify(sc.days) !== JSON.stringify(clean.days) || (clean.enabled && !sc.enabled)) delete sc.lastDay;
          Object.assign(sc, clean);
        } else { sc = { id: 'S' + Date.now().toString(36), ...clean, created: Date.now() }; list.push(sc); }
        saveSchedules(list); send(res, 200, sc);
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  if (p === '/api/schedules' && req.method === 'DELETE') { saveSchedules(loadSchedules().filter((x) => x.id !== url.searchParams.get('id'))); return send(res, 200, { ok: true }); }
  if (p === '/api/schedules/run' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => { try { const sc = loadSchedules().find((x) => x.id === JSON.parse(body || '{}').id); if (!sc) return send(res, 404, { error: 'Not found' });
      queue.push(...sc.scripts.map((x) => ({ script: x, options: runOptions({ ...(sc.options || {}), label: x }) }))); broadcast('queue', { items: queueState() }); startNextQueued(); send(res, 200, { ok: true }); } catch (e) { send(res, 400, { error: e.message }); } });
    return;
  }
  // ---- explain a failed run (Ollama if it is running, otherwise the built-in explainer)
  if (p === '/api/explain' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const id = String(JSON.parse(body || '{}').id || '').replace(/[^\w-]/g, ''), force = !!JSON.parse(body || '{}').refresh;
        const file = path.join(RUNS, `${id}.json`), rec = readJson(file, null);
        if (!rec) return send(res, 404, { error: 'Run not found' });
        if (rec.explain && !force) return send(res, 200, rec.explain);
        const logText = fs.existsSync(path.join(RUNS, `${id}.log`)) ? fs.readFileSync(path.join(RUNS, `${id}.log`), 'utf8') : '';
        const context = failureContext(rec, logText);
        let ex; try { ex = await ollamaExplain(context); } catch { ex = builtinExplain(context); }
        ex.at = Date.now(); ex.report = context;
        rec.explain = ex; writeJsonAtomic(file, rec);
        send(res, 200, ex);
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  if (p === '/api/claude-prompt') {
    const id = String(url.searchParams.get('id') || '').replace(/[^\w-]/g, ''); const rec = readJson(path.join(RUNS, `${id}.json`), null);
    if (!rec) return send(res, 404, { error: 'Run not found' });
    const logText = fs.existsSync(path.join(RUNS, `${id}.log`)) ? fs.readFileSync(path.join(RUNS, `${id}.log`), 'utf8') : '';
    return send(res, 200, claudePrompt(rec, logText), 'text/plain; charset=utf-8');
  }
  if (p === '/api/explain/report') {
    const id = String(url.searchParams.get('id') || '').replace(/[^\w-]/g, ''); const rec = readJson(path.join(RUNS, `${id}.json`), null);
    if (!rec) return send(res, 404, { error: 'Run not found' });
    const logText = fs.existsSync(path.join(RUNS, `${id}.log`)) ? fs.readFileSync(path.join(RUNS, `${id}.log`), 'utf8') : '';
    return send(res, 200, failureContext(rec, logText), 'text/plain; charset=utf-8');
  }
  // ---- generate a test script from pasted selectors / a recording (Ollama, or the built-in converter)
  if (p === '/api/generate-script' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 300000) req.destroy(); });
    req.on('end', async () => {
      try {
        const b = JSON.parse(body || '{}');
        if (!String(b.input || '').trim()) return send(res, 400, { error: 'Paste some selectors or recorded steps first.' });
        let out; try { if (b.mode === 'builtin') throw new Error('builtin'); out = await ollamaGenerate(b.input, b.name, b.what); }
        catch { out = { code: convertSelectors(b.input, b.name), source: 'built-in converter' }; }
        send(res, 200, out);
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  // ---- complete product setup (product-setup.json, kept on this computer)
  if (p === '/api/product-setup' && req.method === 'GET') return send(res, 200, readJson(path.join(ROOT, 'product-setup.json'), {}));
  if (p === '/api/product-setup' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => { try { const b = JSON.parse(body || '{}');
      if (b.webhookUrl && !/^https?:\/\/\S+$/.test(String(b.webhookUrl).trim())) return send(res, 400, { error: 'The webhook URL must start with http:// or https://' });
      const url = (v) => String(v || '').trim().slice(0, 1000);
      for (const v of [b.webhookUrl, ...Object.values(b.webhooks || {})]) if (url(v) && !/^https?:\/\/\S+$/.test(url(v))) return send(res, 400, { error: 'Every webhook URL must start with http:// or https://' });
      const clean = { enabled: b.enabled !== false, bumps: b.bumps !== false, bumpPrice: String(b.bumpPrice || '1').replace(/[^\d.]/g, '') || '1', rules: b.rules !== false,
        webhookUrl: url(b.webhookUrl), webhooks: { purchase: url((b.webhooks || {}).purchase), cartAbandon: url((b.webhooks || {}).cartAbandon), optin: url((b.webhooks || {}).optin), subscription: url((b.webhooks || {}).subscription) },
        sheetUrl: url(b.sheetUrl),
        gatewayAccounts: Object.fromEntries(['stripe', 'cashfree', 'razorpay', 'paddle'].map((k) => [k, String((b.gatewayAccounts || {})[k] || '').trim().slice(0, 80)])), // empty = gateway not used
        onUserAccount: b.onUserAccount !== false,
        membershipWebhooks: b.membershipWebhooks || {}, triggers: { purchase: !!(b.triggers || {}).purchase, cartAbandon: !!(b.triggers || {}).cartAbandon, optin: !!(b.triggers || {}).optin, subscription: (b.triggers || {}).subscription !== false },
        cartAbandonment: b.cartAbandonment !== false,
        // membership courses: lessons per module (0 = each flow's own) + their video URLs, used in turn
        lessons: { count: Math.max(0, Math.min(50, parseInt((b.lessons || {}).count, 10) || 0)), urls: ((b.lessons || {}).urls || []).map(url).filter(Boolean).slice(0, 50) } };
      if (clean.lessons.urls.some((u) => !/^https?:\/\/\S+$/.test(u))) return send(res, 400, { error: 'Every lesson video URL must start with http:// or https://' });
      writeJsonAtomic(path.join(ROOT, 'product-setup.json'), clean); send(res, 200, clean); } catch (e) { send(res, 400, { error: e.message }); } });
    return;
  }
  // ---- video wallpapers (dashboard/wallpapers/*.mp4 | *.webm)
  const WALL_DIR = path.join(__dirname, 'wallpapers');
  if (p === '/api/wallpapers' && req.method === 'GET') {
    let list = []; try { list = fs.readdirSync(WALL_DIR).filter((f) => /\.(mp4|webm)$/i.test(f)).map((f) => ({ file: f, size: fs.statSync(path.join(WALL_DIR, f)).size })); } catch {}
    return send(res, 200, list);
  }
  if (p === '/api/wallpapers' && req.method === 'POST') {
    const name = String(url.searchParams.get('name') || '').replace(/[^\w.-]+/g, '-').slice(0, 80);
    if (!/\.(mp4|webm)$/i.test(name)) return send(res, 400, { error: 'Only .mp4 or .webm videos' });
    fs.mkdirSync(WALL_DIR, { recursive: true });
    const out = fs.createWriteStream(path.join(WALL_DIR, name)); let size = 0, tooBig = false;
    req.on('data', (c) => { size += c.length; if (size > 300 * 1024 * 1024) { tooBig = true; req.destroy(); } });
    req.pipe(out);
    out.on('finish', () => (tooBig ? send(res, 413, { error: 'Video too big (300 MB max)' }) : send(res, 200, { ok: true, file: name })));
    return;
  }
  if (p === '/api/wallpapers' && req.method === 'DELETE') {
    const name = String(url.searchParams.get('name') || ''); if (/^[\w.-]+\.(mp4|webm)$/i.test(name)) try { fs.rmSync(path.join(WALL_DIR, name), { force: true }); } catch {}
    return send(res, 200, { ok: true });
  }
  // ---- saved progress (resume where a run stopped): state/checkpoints/<npm script>__<profile>-<login hash>__<test>.json
  const CP_DIR = path.join(ROOT, 'state', 'checkpoints');
  if (p === '/api/checkpoints' && req.method === 'GET') {
    let list = []; try { list = fs.readdirSync(CP_DIR).filter((f) => f.endsWith('.json')).map((f) => { const c = readJson(path.join(CP_DIR, f), {}) || {};
      const parts = f.split('__'); return { file: f, script: parts[0], profile: parts.length > 2 ? parts[1].split('-')[0] : '', done: c.done || [], stoppedAt: c.stoppedAt || '', paid: Object.keys(c.paid || {}), at: c.at || 0 }; }); } catch {}
    return send(res, 200, list);
  }
  if (p === '/api/checkpoints' && req.method === 'DELETE') {
    const script = String(url.searchParams.get('script') || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    try { for (const f of fs.readdirSync(CP_DIR)) if (f.startsWith(script + '__')) fs.rmSync(path.join(CP_DIR, f), { force: true }); } catch {}
    return send(res, 200, { ok: true });
  }
  // ---- affiliate testing accounts (affiliate-accounts.json, kept on this computer; passwords are never sent back)
  const AFF = path.join(ROOT, 'affiliate-accounts.json');
  // ---- white label: the client's white-label app (address + login), kept in whitelabel-account.json (git-ignored)
  if (p === '/api/whitelabel' && req.method === 'GET') {
    const w = readJson(path.join(ROOT, 'whitelabel-account.json'), {});
    return send(res, 200, { url: w.url || '', email: w.email || '', hasPassword: !!w.password }); // the password never leaves the computer
  }
  if (p === '/api/whitelabel' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => { try {
      const b = JSON.parse(body || '{}'), file = path.join(ROOT, 'whitelabel-account.json'), old = readJson(file, {});
      const url = String(b.url || '').trim().replace(/\/+$/, '').replace(/\/(new-)?login$/i, '');
      if (url && !/^https?:\/\/[^\s/]+$/i.test(url)) return send(res, 400, { error: 'The address must look like https://app.your-agency.com' });
      const email = String(b.email || '').trim().slice(0, 200);
      if (email && !/^\S+@\S+\.\S+$/.test(email)) return send(res, 400, { error: 'The client email does not look like an email address' });
      const clean = { url, email, password: b.password ? String(b.password).slice(0, 200) : (old.password || '') };
      writeJsonAtomic(file, clean);
      send(res, 200, { url: clean.url, email: clean.email, hasPassword: !!clean.password });
    } catch (e) { send(res, 400, { error: e.message }); } });
    return;
  }
  if (p === '/api/affiliate-config' && req.method === 'GET') {
    const c = readJson(AFF, {}) || {}; const mask = (a) => ({ name: (a || {}).name || '', email: (a || {}).email || '', hasPassword: !!(a || {}).password });
    return send(res, 200, { ...c, vendor: mask(c.vendor), affiliates: (c.affiliates || []).map(mask) });
  }
  if (p === '/api/affiliate-config' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => { try {
      const b = JSON.parse(body || '{}'), cur = readJson(AFF, {}) || {};
      const acc = (n, old) => ({ name: String((n || {}).name || '').slice(0, 60), email: String((n || {}).email || '').trim().slice(0, 120), password: (n || {}).password ? String(n.password).slice(0, 200) : (old || {}).password || '' });
      const next = { vendor: acc(b.vendor, cur.vendor), affiliates: (b.affiliates || []).slice(0, 5).map((a, i) => acc(a, (cur.affiliates || []).find((x) => x.email === a.email) || (cur.affiliates || [])[i])).filter((a) => a.email),
        productId: String(b.productId || '').replace(/\D/g, ''), productName: String(b.productName || '').slice(0, 120), commissionType: b.commissionType === 'fixed' ? 'fixed' : 'percentage',
        commission: String(b.commission || '').replace(/[^\d.]/g, ''), price: String(b.price || '').replace(/[^\d.]/g, ''), cookieDuration: String(b.cookieDuration || '1 day'), hardCodingExpiry: String(b.hardCodingExpiry || '1 day') };
      writeJsonAtomic(AFF, next); send(res, 200, { ok: true }); } catch (e) { send(res, 400, { error: e.message }); } });
    return;
  }
  // ---- clear run history (Settings)
  if (p === '/api/runs' && req.method === 'DELETE') {
    if (current) return send(res, 409, { error: 'A run is in progress.' });
    for (const f of fs.readdirSync(RUNS)) if (f !== 'README.txt') fs.rmSync(path.join(RUNS, f), { recursive: true, force: true });
    return send(res, 200, { ok: true });
  }
  if (p === '/api/finish' && req.method === 'POST') {
    const flag = path.join(ROOT, 'state', 'finish.flag');
    fs.mkdirSync(path.dirname(flag), { recursive: true });
    fs.writeFileSync(flag, new Date().toISOString());
    // if the test does not end by itself within 25s (older test code), stop it - it is still recorded as passed
    setTimeout(() => { if (current && current.summary.waitingForClose) { current.finishedByUser = true; stopRun(); } }, 25000);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/continue' && req.method === 'POST') {
    const flag = path.join(ROOT, 'state', 'continue.flag');
    fs.mkdirSync(path.dirname(flag), { recursive: true });
    fs.writeFileSync(flag, new Date().toISOString());
    return send(res, 200, { ok: true });
  }
  if (p === '/api/live-worker' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => { try { liveWorker = Math.max(0, Math.min(3, parseInt(JSON.parse(body || '{}').worker, 10) || 0)); } catch {} lastFrame = null; send(res, 200, { worker: liveWorker }); });
    return;
  }
  if (p === '/api/live-mode' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => { try { liveMode = JSON.parse(body || '{}').mode === 'off' ? 'off' : 'screen'; } catch {} send(res, 200, { mode: liveMode }); });
    return;
  }
  if (/^\/api\/runs\/[\w-]+\/log$/.test(p)) {
    const f = path.join(RUNS, `${p.split('/')[3].replace(/[^\w-]/g, '')}.log`);
    return fs.existsSync(f) ? send(res, 200, fs.readFileSync(f), 'text/plain; charset=utf-8') : send(res, 404, '', 'text/plain');
  }
  if (p === '/' ) { res.writeHead(302, { Location: '/dashboard/index.html' }); return res.end(); }
  if (p === '/api/health') return send(res, 200, { ok: true, edition: edition.EDITION, liveMode, liveWorker, queue: queueState(), node: process.version, ready: toolsReady(), folder: ROOT, running: current ? { id: current.id, script: current.script, started: current.started, summary: current.summary, options: current.options, screens: current.screens || [] } : null });
  if (p === '/api/scripts') return send(res, 200, scripts());
  if (p === '/api/runs' && req.method !== 'DELETE') return send(res, 200, loadIndex());
  if (p === '/api/reports') return send(res, 200, reportRows());
  if (p === '/api/triage') {
    const days = Math.max(1, Math.min(90, parseInt(url.searchParams.get('days'), 10) || 14));
    const since = Date.now() - days * 86400000, groups = new Map();
    for (const r of loadIndex().filter((x) => x.started >= since && x.script !== '__setup' && x.status !== 'passed' && x.status !== 'running')) {
      const f = r.reason ? { at: r.at, reason: r.reason } : failureOf(readJson(path.join(RUNS, `${r.id}.json`), null));
      const key = causeKey(f.reason);
      const g = groups.get(key) || { cause: key, example: f.reason || '', at: f.at || '', count: 0, scripts: new Set(), last: 0, lastId: '' };
      g.count++; g.scripts.add(r.script);
      if (r.started > g.last) { g.last = r.started; g.lastId = r.id; g.example = f.reason || g.example; g.at = f.at || g.at; }
      groups.set(key, g);
    }
    const list = [...groups.values()].map((g) => ({ ...g, scripts: [...g.scripts], kind: helpers ? helpers.categoryOf(g.example, g.at, /^Stopped/.test(g.example) ? 'stopped' : 'failed') : null })).sort((a, b) => b.count - a.count || b.last - a.last);
    return send(res, 200, { days, groups: list });
  }
  if (p === '/api/queue' && req.method === 'GET') return send(res, 200, { items: queueState() });
  if (p === '/api/queue' && req.method === 'DELETE') {
    const i = url.searchParams.get('i');
    if (i === null) queue = []; else if (/^\d+$/.test(i) && +i < queue.length) queue.splice(+i, 1);
    broadcast('queue', { items: queueState() }); return send(res, 200, { items: queueState() });
  }
  if (p === '/api/queue/move' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const { i, to } = JSON.parse(body || '{}');
        if (!(Number.isInteger(i) && Number.isInteger(to) && i >= 0 && to >= 0 && i < queue.length && to < queue.length)) return send(res, 400, { error: 'Bad position.' });
        queue.splice(to, 0, queue.splice(i, 1)[0]);
        broadcast('queue', { items: queueState() }); send(res, 200, { items: queueState() });
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  // ---- open a failure's trace in Playwright's trace viewer (a window on this PC)
  if (p === '/api/trace' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const file = path.resolve(ROOT, String(JSON.parse(body || '{}').file || ''));
        const base = path.join(ROOT, 'test-results');
        if (!file.startsWith(base + path.sep) || !/[\\/]trace\.zip$/.test(file)) return send(res, 400, { error: 'Not a trace file.' });
        if (!fs.existsSync(file)) return send(res, 404, { error: 'This trace is gone: a newer run cleared test-results. Traces are kept only until the next run.' });
        spawn(`npx playwright show-trace "${file}"`, { cwd: ROOT, shell: true, detached: !isWin, stdio: 'ignore' }).unref();
        send(res, 200, { ok: true });
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  if (p === '/api/queue' && req.method === 'POST') {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const b = JSON.parse(body || '{}');
        const items = (Array.isArray(b.items) ? b.items : []).filter((x) => scripts().some((s) => s.name === x.script));
        if (!items.length) return send(res, 400, { error: 'Nothing to run.' });
        // each item may carry its own typed values (project, course, product ID...) on top of the shared run options
        queue.push(...items.map((x) => ({ script: x.script, options: runOptions({ ...b.options, ...(x.options && typeof x.options === 'object' ? x.options : {}), label: x.label }) })));
        broadcast('queue', { items: queueState() });
        startNextQueued();
        send(res, 200, { items: queueState() });
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  if (p.startsWith('/api/runs/')) {
    const id = p.slice('/api/runs/'.length).replace(/[^\w-]/g, '');
    const rec = readJson(path.join(RUNS, `${id}.json`), null);
    return rec ? send(res, 200, rec) : send(res, 404, { error: 'Run not found' });
  }
  if (p === '/api/accounts') {
    const csv = fs.existsSync(path.join(ROOT, 'created_accounts.csv')) ? fs.readFileSync(path.join(ROOT, 'created_accounts.csv'), 'utf8') : '';
    return send(res, 200, { csv });
  }
  // ---- the Assistant (AI agent chat): agent/chat/agent.mts
  if (p.startsWith('/api/agent/')) { handleAgent(p, req, res, url).catch((e) => send(res, 500, { error: String(e.message || e) })); return; }
  if (p.startsWith('/api/qa/')) { qa.handle(p, req, res, url).catch((e) => { if (!res.headersSent) send(res, 500, { error: String(e.message || e) }); }); return; }
  if (p.startsWith('/api/helpers/')) { if (!helpers) return send(res, 404, { error: 'Not part of this edition' }); helpers.handle(p, req, res).catch((e) => { if (!res.headersSent) send(res, 500, { error: String(e.message || e) }); }); return; }
  if (p.startsWith('/api/local/')) {
    const a = localAddons.find((x) => p.startsWith(x.prefix));
    if (!a) return send(res, 404, { error: 'No such local add-on' });
    Promise.resolve(a.mod.handle(p.slice(a.prefix.length), req, res, url, { ROOT, send, readBody, broadcast, loadAgent, agentHost }))
      .catch((e) => { if (!res.headersSent) send(res, 500, { error: String(e.message || e) }); });
    return;
  }
  // the page + its local add-ons (dashboard/local/*.js / *.css), if there are any
  if (p === '/dashboard/index.html' && localAssets().length) {
    const tags = localAssets().map((f) => (f.endsWith('.css') ? `<link rel="stylesheet" href="local/${f}">` : `<script src="local/${f}"></script>`)).join('\n');
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8').replace(/<\/body>/i, `${tags}\n</body>`);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(html);
  }
  if (/^\/dashboard\/local\/[^/]*-server\.js$/.test(p)) return send(res, 403, 'Forbidden', 'text/plain'); // server code is not served
  if (p === '/api/run' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try { const b = JSON.parse(body || '{}'); send(res, 200, startRun(b.script, runOptions(b))); }
      catch (e) { send(res, 409, { error: e.message }); }
    });
    return;
  }
  if (p === '/api/stop' && req.method === 'POST') { const all = url.searchParams.get('all') === '1'; return send(res, 200, { stopped: stopRun(all), all }); }
  if (p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', ...CORS });
    res.write('retry: 2000\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  // static: /dashboard/*, /playwright-report/*, /test-results/*  (created_accounts.csv is personal: only via /api/accounts)
  // (decoded ONCE above: decoding again let "%252e%252e" climb out of the folder to my-details.json)
  if (/^\/(dashboard|playwright-report|test-results)\//.test(p)) {
    const file = path.resolve(ROOT, '.' + p);
    const top = path.join(ROOT, p.split('/')[1]);
    const rel = path.relative(ROOT, file), parts = rel.split(path.sep);
    if (!file.startsWith(top + path.sep) || parts.some((x) => x.startsWith('.')) || PRIVATE_FILE.test(path.basename(file)) || PRIVATE_DIR.test(rel)) return send(res, 403, 'Forbidden', 'text/plain');
    return serveFile(res, file, req);
  }
  send(res, 404, 'Not found', 'text/plain');
}
// log, never exit: an async handler that fails without a catch must not stop the dashboard (and its running test)
process.on('unhandledRejection', (e) => console.error(`[dashboard] unhandled promise rejection: ${e && e.stack ? e.stack : e}`));
process.on('uncaughtException', (e) => console.error(`[dashboard] uncaught error (server keeps running): ${e && e.stack ? e.stack : e}`));
// the dashboard stops (Ctrl+C, closed window, kill) -> the running test (npm -> playwright -> browsers) stops with it
let exiting = false;
const killChildren = () => { try { if (current && current.proc) killTree(current.proc, true); } catch {} try { if (autoDiscover) killTree(autoDiscover, true); } catch {} };
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  try { process.on(sig, () => { if (exiting) return; exiting = true; killChildren(); process.exit(0); }); } catch { /* signal not supported here */ }
}
process.on('exit', () => { if (!exiting) { exiting = true; killChildren(); } });

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`\nThe dashboard is already running (port ${PORT} is in use). Open http://localhost:${PORT}\n` +
                `To use another port: set DASHBOARD_PORT=4200 before "npm run dashboard".\n`);
    process.exit(0);
  }
  console.error(`[dashboard] server error: ${err.message}`);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  try { subsServer.startReminders({ notifyEmail, broadcast, port: PORT }); } catch (e) { console.log('subscription reminders off:', e.message); }
  setTimeout(pruneRuns, 5000); // keep the newest RUNS_KEEP runs (also after every finished run)
  // warm up BugHunter and the QA Lab in the background: the first message / click then answers at once
  setTimeout(() => { if (!edition.isTeam) { loadAgent().then((a) => a.providerInfo && a.providerInfo()).catch(() => {}); if (qa.warm) qa.warm().catch(() => {}); } }, 1500);
  const link = `http://localhost:${PORT}`;
  console.log(`\nBugHunter dashboard is running: ${link}\nPress Ctrl+C to stop it.\n`);
  if (!toolsReady()) console.log('Note: the test tools are not installed in this folder yet. The first run from the dashboard installs them (or run "npm install" here).\n');
  if (!process.env.NO_OPEN) {
    const opener = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', link]] : process.platform === 'darwin' ? ['open', [link]] : ['xdg-open', [link]];
    try { spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).unref(); } catch {}
  }
});
