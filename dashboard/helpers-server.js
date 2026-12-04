/* ============================================================ work helpers (admin edition only)
   Loaded by server.js. Settings: agent-reports/digest/settings.json (git-ignored folder, no secrets).
   1. Morning digest: at the set time, every failed run of the last N hours grouped by cause and kind (agent/digest.mts),
      an automatic agent:triage of each group's newest run first, then saved + shown on Results + emailed (run emails).
   2. Pre-flight: before a scheduled batch, a 30-s "is the account ready?" run (tests/preflight.spec.ts) per account;
      if it fails, the batch is skipped and the result says "account setup".
   3. Auto-resume: a run that failed on a timeout / network error and has saved progress is resumed ONCE from the stuck step
      (RESUME=1, a fresh browser) - the same as pressing Resume. Never after Stop, never for a one-off login.
   4. Weekly cleanup: finds the test data (read-only); deletes it only if "delete automatically" is switched on.
   /api/helpers/settings (GET/POST), /api/helpers/digest (GET latest / POST build now). */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const DEFAULTS = {
  digest: { enabled: true, time: '08:00', sinceHours: 24, email: true, autoTriage: true },
  preflight: { beforeSchedules: true },
  autoResume: { enabled: true },
  cleanup: { enabled: false, day: 0, time: '07:00', account: 'test', autoDelete: false },
};
// apps a flow needs on the account (checked by the pre-flight before scheduled runs)
const APP_NEEDS = [[/flexiviral|viral/i, 'FlexiViral'], [/flexiproof|proof/i, 'FlexiProof'], [/^split:|split-test/i, 'Flexi Split Test'], [/^membership/i, 'Flexi Membership'],
  [/ai-builder|site-builder/i, 'Flexi AI Site Builder'], [/cloner/i, 'Flexi Website Cloner']];
const NO_PAYMENT = /^(maint:|app:|inspect:|check:|preflight$|quiz:|blog:|optin:|wl:audit)/;

module.exports = function helpers(ctx) {
  const { ROOT, send, readBody, broadcast, notifyEmail, PORT } = ctx;
  const DIR = path.join(ROOT, 'agent-reports', 'digest');
  const FILE = path.join(DIR, 'settings.json');
  const STATE = path.join(DIR, 'state.json');
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
  const settings = () => { const s = readJson(FILE, {}); return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(s[k] || {}) }])); };
  const state = () => readJson(STATE, {});
  const setState = (patch) => writeJson(STATE, { ...state(), ...patch });
  let digestMod = null, verdictMod = null;
  const loadDigest = async () => digestMod || (digestMod = await import(pathToFileURL(path.join(ROOT, 'agent', 'digest.mts')).href));
  const loadVerdict = async () => verdictMod || (verdictMod = await import(pathToFileURL(path.join(ROOT, 'agent', 'lib', 'verdict.mts')).href));
  loadVerdict().catch(() => {});

  // ---------- 1. morning digest ----------
  let digestBusy = false;
  async function runDigest({ email = true, why = 'manual' } = {}) {
    if (digestBusy) return { busy: true };
    digestBusy = true; broadcast('digest', { busy: true });
    try {
      const s = settings().digest, D = await loadDigest();
      const sinceMs = Math.max(1, Math.min(168, Number(s.sinceHours) || 24)) * 3600e3;
      if (s.autoTriage) { const first = await D.buildDigest({ sinceMs, ai: false }); await D.runTriage(D.triageCandidates(first), (t) => console.log(`[digest] ${t}`)); }
      const d = await D.buildDigest({ sinceMs, ai: true });
      D.saveDigest(d);
      let mailed = '';
      if (email && s.email) {
        const n = notifyEmail.settings();
        if (n.enabled && n.to) {
          const bad = d.groups.filter((g) => g.category !== 'stopped').length;
          await notifyEmail.sendMail({ subject: `BugHunter digest: ${d.passed}/${d.total} passed${bad ? `, ${bad} cause${bad === 1 ? '' : 's'} to look at` : ''}`,
            html: D.digestHtml(d, `http://localhost:${PORT}/dashboard/index.html#results`), text: d.md }).then(() => { mailed = 'emailed'; }).catch((e) => { mailed = `email failed: ${e.message}`; });
        } else mailed = 'not emailed (run emails are off - Settings -> Notifications)';
      }
      console.log(`[digest] ${why}: ${d.total} runs, ${d.groups.length} group(s)${mailed ? `, ${mailed}` : ''}`);
      broadcast('digest', { busy: false, at: d.at, headline: d.headline, mailed });
      return { ok: true, digest: d, mailed };
    } catch (e) {
      broadcast('digest', { busy: false, error: e.message });
      return { ok: false, error: e.message };
    } finally { digestBusy = false; }
  }

  // ---------- 2. pre-flight before a scheduled batch ----------
  /** items = [{script, options}] of one schedule -> the same items with a pre-flight run per account in front (or unchanged). */
  function withPreflight(items, name) {
    if (!settings().preflight.beforeSchedules || !items.length || !ctx.hasScript('preflight')) return items;
    const batch = `b${Date.now().toString(36)}`;
    const byAcc = new Map();
    for (const it of items) {
      const acc = String(it.script).startsWith('affiliate:') ? 'test' : (['test', 'whitelabel'].includes(it.options.account) ? it.options.account : 'user');
      const e = byAcc.get(acc) || { apps: new Set(), pays: false };
      for (const [re, app] of APP_NEEDS) if (re.test(it.script)) e.apps.add(app);
      if (!NO_PAYMENT.test(it.script)) e.pays = true;
      byAcc.set(acc, e);
      it.options.batch = `${batch}-${acc}`; // a failed pre-flight skips only the runs of ITS account
    }
    const pre = [...byAcc.entries()].map(([acc, e]) => ({ script: 'preflight', options: ctx.runOptions({ account: acc, label: `Pre-flight (${acc}) for "${name}"`, headless: true, closeWhenDone: true,
      preflightApps: [...e.apps].join(','), preflightGateways: e.pays ? 'stripe' : 'none', batch: `${batch}-${acc}` }) }));
    return [...pre, ...items];
  }

  // ---------- 3. after every run ----------
  function checkpointFor(script) {
    const slug = String(script).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    try { return fs.readdirSync(path.join(ROOT, 'state', 'checkpoints')).filter((f) => f.startsWith(`${slug}__`)).map((f) => readJson(path.join(ROOT, 'state', 'checkpoints', f), {})).find((c) => c && (c.done || []).length); } catch { return null; }
  }
  function onRunFinished(record) {
    const o = record.options || {}, s = record.summary || {};
    // pre-flight failed -> the rest of its batch is skipped (it would fail anyway, 10 minutes in)
    if (record.script === 'preflight' && o.batch && record.status !== 'passed') {
      const n = ctx.dropBatch(o.batch);
      const why = ((s.failures || [])[0] || {}).reason || 'see the pre-flight log';
      console.log(`[preflight] failed - ${n} scheduled run(s) skipped: ${why}`);
      broadcast('notify-email', { ok: false, text: `Pre-flight failed (account setup) - ${n} scheduled run${n === 1 ? '' : 's'} skipped: ${why.slice(0, 200)}` });
      return;
    }
    // auto-resume once
    if (record.status !== 'failed' || !settings().autoResume.enabled || o.resume || o.autoResumed || record.script === 'preflight' || /^maint:/.test(record.script)) return;
    if (o.account && o.account.includes('@')) return; // one-off login: its password is not kept
    const f = (s.failures || []).find((x) => x.reason) || {};
    const text = `${f.reason || ''}\n${f.at || ''}`;
    if (!verdictMod) return;
    const k = verdictMod.classifyText(text, record.status);
    const transient = k.category === 'flaky selector' && /timeout|exceeded|not (visible|stable)|intercepts pointer/i.test(text)
      || (k.category === 'environment' && !/browser has been closed|Target page, context or browser has been closed|Executable doesn't exist|tools-missing|browser-missing/i.test(text));
    if (!transient) return;
    const cp = checkpointFor(record.script);
    if (!cp) return; // the flow does not save progress: a full re-run is not what "resume" means
    const raw = { ...(o.rawOptions || {}), account: o.profile, resume: true, autoResumed: true, label: `${(o.rawOptions && o.rawOptions.label) || o.label || record.script} (auto-resume)` };
    ctx.enqueue([{ script: record.script, options: ctx.runOptions(raw) }], { front: true });
    console.log(`[auto-resume] ${record.script}: failed on "${(f.reason || '').slice(0, 80)}" - resuming once from the stuck step`);
    broadcast('notify-email', { ok: true, text: `Auto-resume: ${record.script} failed on a timeout - resuming once from the stuck step` });
  }

  // ---------- 4. timers (digest + weekly cleanup) ----------
  function tick() {
    const now = new Date(), hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, today = now.toDateString();
    const s = settings(), st = state();
    if (s.digest.enabled && s.digest.time === hhmm && st.digestDay !== today) { setState({ digestDay: today }); runDigest({ why: 'daily' }).catch(() => {}); }
    const c = s.cleanup;
    if (c.enabled && Number(c.day) === now.getDay() && c.time === hhmm && st.cleanupDay !== today) {
      setState({ cleanupDay: today });
      const acc = ['test', 'whitelabel', 'user'].includes(c.account) ? c.account : 'test';
      const items = [{ script: 'maint:cleanup-find', options: ctx.runOptions({ account: acc, label: `Weekly cleanup: find test data (${acc})`, closeWhenDone: true }) }];
      if (c.autoDelete) items.push({ script: 'maint:cleanup-delete', options: ctx.runOptions({ account: acc, label: `Weekly cleanup: delete test data (${acc})`, closeWhenDone: true, cleanupConfirm: 'DELETE' }) });
      ctx.enqueue(items.filter((i) => ctx.hasScript(i.script)), { front: false });
      console.log(`[cleanup] weekly: ${items.map((i) => i.script).join(' + ')} queued (${acc})`);
    }
  }
  setInterval(tick, 30000);

  // ---------- API ----------
  async function handle(p, req, res) {
    if (p === '/api/helpers/settings' && req.method === 'GET') return send(res, 200, { ...settings(), state: state(), email: (() => { const n = notifyEmail.settings(); return { enabled: !!n.enabled, to: !!n.to }; })() });
    if (p === '/api/helpers/settings' && req.method === 'POST') {
      const b = await readBody(req), cur = settings(), hm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : d);
      const next = {
        digest: { enabled: !!(b.digest || {}).enabled, time: hm((b.digest || {}).time, cur.digest.time), sinceHours: Math.max(1, Math.min(168, parseInt((b.digest || {}).sinceHours, 10) || 24)), email: !!(b.digest || {}).email, autoTriage: !!(b.digest || {}).autoTriage },
        preflight: { beforeSchedules: !!(b.preflight || {}).beforeSchedules },
        autoResume: { enabled: !!(b.autoResume || {}).enabled },
        cleanup: { enabled: !!(b.cleanup || {}).enabled, day: Math.max(0, Math.min(6, parseInt((b.cleanup || {}).day, 10) || 0)), time: hm((b.cleanup || {}).time, cur.cleanup.time),
          account: ['test', 'whitelabel', 'user'].includes((b.cleanup || {}).account) ? b.cleanup.account : 'test', autoDelete: !!(b.cleanup || {}).autoDelete },
      };
      writeJson(FILE, next); return send(res, 200, next);
    }
    if (p === '/api/helpers/triage' && req.method === 'GET') { // a run's triage verdict (agent/triage.mts), for Report as bug
      const id = String(new URL(req.url, 'http://x').searchParams.get('id') || '').replace(/[^\w-]/g, '');
      const t = id && readJson(path.join(ROOT, 'agent-reports', 'triage', `${id}.json`), null);
      return t ? send(res, 200, t) : send(res, 404, { error: 'no triage for this run' });
    }
    if (p === '/api/helpers/digest' && req.method === 'GET') { const D = await loadDigest(); return send(res, 200, { digest: D.loadLatestDigest(), busy: digestBusy }); }
    if (p === '/api/helpers/digest' && req.method === 'POST') {
      const b = await readBody(req).catch(() => ({}));
      if (digestBusy) return send(res, 409, { error: 'A digest is being built - it shows up in a moment.' });
      send(res, 202, { started: true }); // triage of several runs can take minutes: the page gets a 'digest' event when done
      runDigest({ email: !!b.email, why: 'button' }).catch(() => {});
      return;
    }
    return send(res, 404, { error: 'Unknown helpers call' });
  }

  /** Category of one failure reason (Results -> Failure triage chips). */
  const categoryOf = (reason, at, status) => { if (!verdictMod) return null; const k = verdictMod.classifyText(`${reason || ''}\n${at || ''}`, status); return { category: k.category, label: k.label }; };

  return { handle, onRunFinished, withPreflight, runDigest, categoryOf, settings };
};
