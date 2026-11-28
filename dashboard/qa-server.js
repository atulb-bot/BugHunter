/*
 * QA LAB API (dashboard/server.js routes /api/qa/*) - bug sheets -> bugs -> analysis -> test cases -> review / approve ->
 * automation (existing flow or generated test) -> runs (through the normal run queue) -> report. The logic lives in
 * agent/qa/*.mts (loaded with import()); this file only does HTTP, background jobs and progress events ("qa" SSE).
 *
 * Safety: uploads are size / type / content checked (ingest.mts); nothing runs unless a person approved the test case AND
 * pressed Run; destructive / real-money cases are "Needs Human Review" and are not run from here; runs use the normal
 * queue (one at a time) and its account / profile rules.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

module.exports = function createQa(ctx) {
  const { ROOT, send, broadcast, enqueueRun } = ctx;
  const learnable = () => { try { ctx.onLearnable && ctx.onLearnable(); } catch { /* ignore */ } };
  const mods = {};
  const load = async (name) => (mods[name] ??= await import(pathToFileURL(path.join(ROOT, 'agent', 'qa', `${name}.mts`)).href));
  const loadMcp = async (name) => (mods[`mcp-${name}`] ??= await import(pathToFileURL(path.join(ROOT, 'agent', 'mcp', `${name}.mts`)).href));
  const jobs = new Map(); // kind -> { id, kind, status, done, total, note, started, error }
  const emit = (job) => broadcast('qa', { job });
  function startJob(kind, total, work) {
    const cur = jobs.get(kind); if (cur && cur.status === 'running') throw new Error(`A "${kind}" job is already running (${cur.done}/${cur.total}).`);
    const job = { id: `${kind}-${Date.now().toString(36)}`, kind, status: 'running', done: 0, total, note: 'starting…', started: Date.now() };
    jobs.set(kind, job); emit(job);
    const progress = (done, t, note) => { job.done = done; if (t) job.total = t; if (note) job.note = note; emit(job); };
    Promise.resolve().then(() => work(progress)).then((result) => { job.status = 'done'; job.result = result; job.note = 'done'; emit(job); broadcast('qa', { changed: true }); })
      .catch((e) => { job.status = 'failed'; job.error = String(e && e.message || e); job.note = job.error; emit(job); broadcast('qa', { changed: true }); });
    return job;
  }
  const readLargeBody = (req, max) => new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('upload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
  });
  const lite = (b) => ({ id: b.id, sourceId: b.sourceId, title: b.title, module: b.analysis ? b.analysis.module : b.module, severity: b.severity, priority: b.priority, status: b.status,
    risk: b.analysis ? b.analysis.risk : '', analysed: !!b.analysis, analysisModel: b.analysis ? b.analysis.model : '', uploadId: b.uploadId, source: b.source, warnings: b.warnings,
    duplicates: b.duplicates || [], related: b.related || [], images: b.images });

  /** a run finished: if it was started for a test case (label "QA <case id>: ..."), record it on the case */
  async function onRunFinished(record) {
    const m = /^QA (TC-[\w]+):/.exec((record.options && record.options.label) || ''); if (!m) return;
    const cases = await load('cases');
    cases.caseUpdate(m[1], (c) => { if (!c.runs.some((r) => r.id === record.id)) c.runs.push({ id: record.id, at: Date.now() }); });
    broadcast('qa', { changed: true, caseRun: { caseId: m[1], runId: record.id, status: record.status } });
  }

  async function handle(p, req, res, url) {
    const store = await load('store');
    // ---- everything the page shows
    if (p === '/api/qa/state' && req.method === 'GET') {
      const kn = (await load('knowledge')).loadKnowledge();
      const report = (await load('report'));
      const cases = store.cases.all().map((c) => ({ ...c, result: report.lastResult(c).status }));
      return send(res, 200, { uploads: store.uploads.all(), bugs: store.bugs.all().map(lite), cases, suites: store.suites.all(), jobs: [...jobs.values()],
        knowledge: kn ? { app: kn.app, profile: kn.profile, verifiedAt: kn.verifiedAt, modules: kn.modules.map((m) => ({ name: m.name, routes: m.routes.length, screens: m.screens.length, flows: m.flows, coverage: m.coverage, notes: m.notes })) } : null });
    }
    if (p === '/api/qa/bug' && req.method === 'GET') { const b = store.bugs.all().find((x) => x.id === url.searchParams.get('id')); return b ? send(res, 200, b) : send(res, 404, { error: 'no such bug' }); }
    if (p === '/api/qa/file' && req.method === 'GET') {
      const up = String(url.searchParams.get('upload') || '').replace(/[^\w-]/g, ''), name = path.basename(String(url.searchParams.get('name') || ''));
      const f = path.join(store.FILES_DIR, up, name);
      if (!up || !name || !f.startsWith(store.FILES_DIR) || !fs.existsSync(f) || !/\.(png|jpe?g|gif|webp)$/i.test(name)) return send(res, 404, { error: 'not found' });
      return send(res, 200, fs.readFileSync(f), `image/${path.extname(name).slice(1).replace('jpg', 'jpeg')}`);
    }
    // ---- upload: { name, data: base64 } (one file per request; the page sends several in a row)
    if (p === '/api/qa/upload' && req.method === 'POST') {
      const ingest = await load('ingest');
      let b; try { b = await readLargeBody(req, Math.ceil(ingest.MAX_FILE_BYTES * 1.4) + 4096); } catch (e) { return send(res, 413, { error: String(e.message) }); }
      const name = path.basename(String(b.name || 'upload')).slice(0, 160); const buf = Buffer.from(String(b.data || ''), 'base64');
      const id = store.newId('UP');
      const up = { id, name, size: buf.length, kind: path.extname(name).slice(1).toLowerCase(), at: Date.now(), status: 'processed', bugs: 0, warnings: [] };
      try {
        const r = await ingest.parseFile(name, buf, id);
        const list = r.bugs.map((x) => ingest.toBug(x, id));
        // screenshots: a draft bug read by the vision model (if a key is set)
        if (r.images.length && /^(png|jpe?g|webp|gif)$/.test(up.kind)) { const a = await load('analyze'); const draft = await a.readScreenshot(id, r.images[0], name).catch(() => null); if (draft) list.push(ingest.toBug(draft, id)); }
        const all = [...store.bugs.all(), ...list]; ingest.linkDuplicates(all); store.bugs.save(all);
        Object.assign(up, { bugs: list.length, warnings: r.warnings, sheets: r.sheets, images: r.images, preview: r.preview.slice(0, 600) });
        if (!list.length) up.warnings.push('no bugs found in this file');
      } catch (e) { Object.assign(up, { status: 'failed', error: String(e.message || e) }); }
      store.uploads.save([...store.uploads.all(), up]);
      broadcast('qa', { changed: true });
      return send(res, up.status === 'failed' ? 400 : 200, up);
    }
    if (p === '/api/qa/upload' && req.method === 'DELETE') {
      const id = String(url.searchParams.get('id') || ''); const gone = new Set(store.bugs.all().filter((b) => b.uploadId === id).map((b) => b.id));
      store.bugs.save(store.bugs.all().filter((b) => b.uploadId !== id)); store.cases.save(store.cases.all().filter((c) => !gone.has(c.bugId)));
      store.uploads.save(store.uploads.all().filter((u) => u.id !== id));
      try { fs.rmSync(path.join(store.FILES_DIR, id.replace(/[^\w-]/g, '')), { recursive: true, force: true }); } catch {}
      broadcast('qa', { changed: true }); return send(res, 200, { ok: true, removedBugs: gone.size });
    }
    if (p === '/api/qa/bug' && req.method === 'DELETE') {
      const id = String(url.searchParams.get('id') || '');
      store.bugs.save(store.bugs.all().filter((b) => b.id !== id)); store.cases.save(store.cases.all().filter((c) => c.bugId !== id));
      broadcast('qa', { changed: true }); return send(res, 200, { ok: true });
    }
    const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readLargeBody(req, 2e6);
    const pickBugs = () => (body.all ? store.bugs.all() : store.bugs.all().filter((b) => (body.bugIds || []).includes(b.id))).map((b) => b.id);
    // ---- AI analysis (background job)
    if (p === '/api/qa/analyze' && req.method === 'POST') {
      const ids = pickBugs(); if (!ids.length) return send(res, 400, { error: 'no bugs selected' });
      const a = await load('analyze');
      try { return send(res, 200, startJob('analyze', ids.length, (progress) => a.analyzeBugs(ids, progress))); } catch (e) { return send(res, 409, { error: e.message }); }
    }
    // ---- test cases for bugs (background job)
    if (p === '/api/qa/generate' && req.method === 'POST') {
      const ids = pickBugs(); if (!ids.length) return send(res, 400, { error: 'no bugs selected' });
      const c = await load('cases');
      try {
        return send(res, 200, startJob('generate', ids.length, async (progress) => {
          let added = 0; const errors = [];
          for (let i = 0; i < ids.length; i++) { progress(i, ids.length, `test cases for ${ids[i]}`); const r = await c.generateCases(ids[i], { environment: body.environment }); added += r.added.length; if (r.error) errors.push(`${ids[i]}: ${r.error}`); broadcast('qa', { changed: true }); }
          progress(ids.length, ids.length, 'done'); learnable(); return { added, errors };
        }));
      } catch (e) { return send(res, 409, { error: e.message }); }
    }
    // ---- edit / approve / reject / add / delete test cases
    if (p === '/api/qa/case' && req.method === 'PATCH') {
      const c = await load('cases'); const ch = body.changes || {};
      const ok = c.caseUpdate(String(body.id), (tc) => {
        for (const k of ['title', 'objective', 'type', 'priority', 'severity', 'environment', 'testData', 'finalExpected']) if (typeof ch[k] === 'string') tc[k] = ch[k].slice(0, 2000);
        if (Array.isArray(ch.preconditions)) tc.preconditions = ch.preconditions.map(String).slice(0, 20);
        if (Array.isArray(ch.steps)) tc.steps = ch.steps.map((s) => ({ action: String(s.action || '').slice(0, 500), expected: String(s.expected || '').slice(0, 500) })).filter((s) => s.action).slice(0, 40);
        if (ch.status && ['draft', 'approved', 'rejected'].includes(ch.status)) tc.status = ch.status;
        if (ch.mapping && typeof ch.mapping === 'object') tc.mapping = { kind: ['flow', 'generated', 'none'].includes(ch.mapping.kind) ? ch.mapping.kind : 'none', script: ch.mapping.script, file: ch.mapping.file, fields: ch.mapping.fields || {} };
        if (ch.automationFeasible) tc.automationFeasible = ch.automationFeasible;
        const r = c.readinessOf(tc); tc.readiness = r.readiness; tc.readinessWhy = r.why;
      });
      broadcast('qa', { changed: true }); learnable(); return ok ? send(res, 200, ok) : send(res, 404, { error: 'no such case' });
    }
    if (p === '/api/qa/cases/status' && req.method === 'POST') {
      const st = ['draft', 'approved', 'rejected'].includes(body.status) ? body.status : null; if (!st) return send(res, 400, { error: 'status?' });
      const ids = new Set(body.ids || []); const list = store.cases.all(); let n = 0;
      for (const tc of list) if (ids.has(tc.id)) { tc.status = st; tc.updatedAt = Date.now(); n++; }
      store.cases.save(list); broadcast('qa', { changed: true }); learnable(); return send(res, 200, { changed: n });
    }
    if (p === '/api/qa/case' && req.method === 'POST') {
      const c = await load('cases'); const bug = store.bugs.all().find((b) => b.id === body.bugId); if (!bug) return send(res, 400, { error: 'pick a bug' });
      const now = Date.now();
      const tc = { id: store.newId('TC'), bugId: bug.id, title: String(body.title || 'New test case').slice(0, 200), objective: String(body.objective || ''), type: body.type || 'functional', priority: body.priority || 'P2', severity: '', risk: '',
        module: bug.analysis ? bug.analysis.module : bug.module, feature: '', preconditions: [], environment: body.environment || 'test', testData: '', steps: (body.steps || []).filter((s) => s && s.action),
        finalExpected: String(body.finalExpected || ''), tags: ['manual-added'], reasoning: 'added by hand', evidence: [], automationFeasible: 'medium', mapping: { kind: 'none' }, readiness: 'Needs Selector Discovery', readinessWhy: '',
        status: 'draft', source: bug.source, createdAt: now, updatedAt: now, runs: [], manual: true };
      const r = c.readinessOf(tc); tc.readiness = r.readiness; tc.readinessWhy = r.why;
      store.cases.save([...store.cases.all(), tc]); broadcast('qa', { changed: true }); return send(res, 200, tc);
    }
    if (p === '/api/qa/case' && req.method === 'DELETE') { const id = url.searchParams.get('id'); store.cases.save(store.cases.all().filter((c) => c.id !== id)); broadcast('qa', { changed: true }); return send(res, 200, { ok: true }); }
    if (p === '/api/qa/readiness' && req.method === 'POST') { const n = (await load('cases')).refreshReadiness(); broadcast('qa', { changed: true }); return send(res, 200, { refreshed: n }); }
    // ---- automate a case: generate a Playwright spec from it (background job)
    if (p === '/api/qa/automate' && req.method === 'POST') {
      const c = await load('cases'); const id = String(body.id || '');
      if (!store.cases.all().some((x) => x.id === id)) return send(res, 404, { error: 'no such case' });
      try { return send(res, 200, startJob('automate', 1, async (progress) => { progress(0, 1, `writing a test for ${id}…`); const tc = await c.automateCase(id, String(body.explore || ''), (l) => progress(0, 1, l.slice(0, 120))); return { mapping: tc && tc.mapping, readiness: tc && tc.readiness }; })); }
      catch (e) { return send(res, 409, { error: e.message }); }
    }
    // ---- run approved + ready cases (through the normal queue, one at a time)
    if (p === '/api/qa/run' && req.method === 'POST') {
      const c = await load('cases');
      const want = new Set(body.ids || []); const list = store.cases.all().filter((x) => want.has(x.id));
      const started = [], skipped = [];
      for (const tc of list) {
        const r = c.readinessOf(tc);
        if (tc.status !== 'approved') { skipped.push(`${tc.id}: not approved`); continue; }
        if (r.readiness !== 'Ready') { skipped.push(`${tc.id}: ${r.readiness} - ${r.why}`); continue; }
        const script = tc.mapping.kind === 'flow' ? tc.mapping.script : `gen:${tc.mapping.file}`;
        const res2 = enqueueRun(script, { ...(tc.mapping.fields || {}), account: tc.environment, label: `QA ${tc.id}: ${tc.title}`.slice(0, 120), closeWhenDone: true, browsers: body.browsers });
        started.push(`${tc.id}: ${res2}`);
      }
      broadcast('qa', { changed: true });
      return send(res, 200, { started, skipped });
    }
    // ---- regression suggestions + suites
    if (p === '/api/qa/regression' && req.method === 'POST') { const c = await load('cases'); return send(res, 200, c.regressionFor(String(body.bugId || ''))); }
    if (p === '/api/qa/suite' && req.method === 'POST') {
      const kinds = ['smoke', 'critical', 'bug', 'module', 'full', 'custom']; const list = store.suites.all(); const now = Date.now();
      const existing = body.id && list.find((s) => s.id === body.id);
      const s = existing || { id: store.newId('SUITE'), createdAt: now };
      Object.assign(s, { name: String(body.name || 'Suite').slice(0, 80), kind: kinds.includes(body.kind) ? body.kind : 'custom', caseIds: [...new Set((body.caseIds || []).map(String))], note: String(body.note || ''), updatedAt: now });
      store.suites.save(existing ? list : [...list, s]); broadcast('qa', { changed: true }); return send(res, 200, s);
    }
    if (p === '/api/qa/suite' && req.method === 'DELETE') { const id = url.searchParams.get('id'); store.suites.save(store.suites.all().filter((s) => s.id !== id)); broadcast('qa', { changed: true }); return send(res, 200, { ok: true }); }
    // ---- report
    if (p === '/api/qa/report' && req.method === 'GET') {
      const r = await load('report'); const fmt = url.searchParams.get('format') || 'json';
      const bugIds = url.searchParams.get('bugs') ? url.searchParams.get('bugs').split(',') : undefined;
      const data = r.buildReport({ bugIds }); const stamp = new Date().toISOString().slice(0, 10);
      const dl = (name) => ({ 'Content-Disposition': `attachment; filename="${name}"` });
      if (fmt === 'csv') { res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', ...dl(`qa-report-${stamp}.csv`) }); return res.end('﻿' + r.reportCsv(data)); }
      if (fmt === 'xlsx') { const buf = await r.reportXlsx(data); res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ...dl(`qa-report-${stamp}.xlsx`) }); return res.end(buf); }
      if (fmt === 'html') return send(res, 200, r.reportHtml(data), 'text/html; charset=utf-8');
      res.writeHead(200, { 'Content-Type': 'application/json', ...(url.searchParams.get('download') ? dl(`qa-report-${stamp}.json`) : {}) }); return res.end(JSON.stringify(data, null, 1));
    }
    // ---- discover the app (read-only crawl -> product knowledge), background job
    if (p === '/api/qa/discover' && req.method === 'POST') {
      const profile = ['user', 'test', 'whitelabel'].includes(body.profile) ? body.profile : 'test';
      try {
        return send(res, 200, startJob('discover', Number(body.limit || 100), (progress) => new Promise((resolve, reject) => {
          const child = spawn(process.execPath, [path.join(ROOT, 'agent', 'qa', 'discover.mts'), '--profile', profile, '--limit', String(body.limit || 100), '--minutes', String(body.minutes || 12)], { cwd: ROOT, env: process.env, windowsHide: true });
          let n = 0, tail = '';
          child.stdout.on('data', (d) => { tail = (tail + d).slice(-4000); for (const l of String(d).split('\n')) { const m = /^(\d+)\.\s+(.*)$/.exec(l.trim()); if (m) { n = Number(m[1]); progress(n, 0, m[2].slice(0, 100)); } } });
          child.stderr.on('data', (d) => { tail = (tail + d).slice(-4000); });
          child.on('close', (code) => (code === 0 ? resolve({ screens: n, log: tail.split('\n').slice(-25).join('\n') }) : reject(new Error(tail.split('\n').filter(Boolean).slice(-2).join(' ') || `discover exited ${code}`))));
        })));
      } catch (e) { return send(res, 409, { error: e.message }); }
    }
    // ---- learning from the tester's work (agent/qa/learn.mts): what was learned + settings
    if (p === '/api/qa/learn' && req.method === 'GET') { const l = await load('learn'); return send(res, 200, { learned: l.loadLearned(), settings: l.learnSettings() }); }
    if (p === '/api/qa/learn' && req.method === 'POST') {
      const l = await load('learn'); const patch = {};
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
      if (body.autoKnowledgeDays !== undefined) patch.autoKnowledgeDays = Math.max(0, Math.min(60, Number(body.autoKnowledgeDays) || 0));
      if (['user', 'test', 'whitelabel'].includes(body.profile)) patch.profile = body.profile;
      const settings = l.saveLearnSettings(patch); const learned = body.rebuild || patch.enabled ? l.buildProfile() : l.loadLearned();
      return send(res, 200, { learned, settings });
    }
    // ---- MCP connectors: accounts (passwords never sent back), connection checks
    if (p === '/api/qa/mcp' && req.method === 'GET') {
      const o = await loadMcp('oauth'); const ch = await loadMcp('check'); const cfg = o.mcpConfig();
      const mask = (e) => String(e || '').replace(/^(.{2}).*(@.*)$/, '$1•••$2');
      return send(res, 200, { accounts: cfg.accounts.map((a) => ({ id: a.id, label: a.label, tier: a.tier, email: mask(a.email), hasPassword: !!a.password })), connectors: cfg.connectors, lastCheck: ch.lastCheck() });
    }
    if (p === '/api/qa/mcp/account' && req.method === 'POST') {
      const o = await loadMcp('oauth'); const cfg = o.mcpConfig();
      const id = String(body.id || `tier${body.tier || ''}-${Date.now().toString(36)}`).replace(/[^\w-]/g, '').slice(0, 40);
      const cur = cfg.accounts.find((a) => a.id === id);
      const acc = { id, label: String(body.label || cur?.label || id).slice(0, 60), tier: body.tier ? Number(body.tier) : cur?.tier, email: String(body.email || cur?.email || '').trim(), password: body.password ? String(body.password) : (cur?.password || '') };
      if (!acc.email || !acc.password) return send(res, 400, { error: 'email and password are needed' });
      cfg.accounts = [...cfg.accounts.filter((a) => a.id !== id), acc]; o.saveMcpConfig(cfg); return send(res, 200, { ok: true, id });
    }
    if (p === '/api/qa/mcp/account' && req.method === 'DELETE') {
      const o = await loadMcp('oauth'); const cfg = o.mcpConfig(); const id = url.searchParams.get('id');
      cfg.accounts = cfg.accounts.filter((a) => a.id !== id); o.saveMcpConfig(cfg); for (const c of cfg.connectors) o.forgetToken(c.id, id); return send(res, 200, { ok: true });
    }
    if (p === '/api/qa/mcp/connector' && req.method === 'POST') {
      const o = await loadMcp('oauth'); const cfg = o.mcpConfig(); let u;
      try { u = new URL(String(body.url)); } catch { return send(res, 400, { error: 'a valid https URL is needed' }); }
      if (u.protocol !== 'https:' || !/(^|\.)flexifunnels\.com$/.test(u.hostname)) return send(res, 400, { error: 'only https://*.flexifunnels.com connectors' });
      const id = String(body.id || u.hostname.split('.')[0]).replace(/[^\w-]/g, '').slice(0, 30);
      const prev = cfg.connectors.find((c) => c.id === id);
      const accounts = Array.isArray(body.accounts) ? body.accounts.map(String) : prev?.accounts;
      cfg.connectors = [...cfg.connectors.filter((c) => c.id !== id), { id, label: String(body.label || id).slice(0, 60), url: u.href, ...(accounts?.length ? { accounts } : {}) }]; o.saveMcpConfig(cfg); return send(res, 200, { ok: true, id });
    }
    // ---- MCP tool test suite (feature list -> real tool calls -> report sheet)
    if (p === '/api/qa/toolsuite' && req.method === 'GET') {
      const ts = await load('toolsuite');
      return send(res, 200, ts.listSuites().slice(0, 30).map((x) => ({ id: x.id, at: x.at, account: x.account, state: x.state, finishedAt: x.finishedAt, calls: x.calls.length, rows: x.rows.length,
        counts: Object.fromEntries(ts.STATUSES.map((st) => [st, x.rows.filter((r) => r.status === st).length]).filter(([, n]) => n)) })));
    }
    if (p === '/api/qa/toolsuite' && req.method === 'POST') {
      try { return send(res, 200, await startToolSuite(body)); } catch (e) { return send(res, 409, { error: e.message }); }
    }
    if (p === '/api/qa/toolsuite/xlsx' && req.method === 'GET') {
      const ts = await load('toolsuite'); const id = String(url.searchParams.get('id') || '');
      try { const x = await ts.suiteXlsx(id); res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="mcp-tool-test-${id}.xlsx"` }); return res.end(x.buffer); }
      catch (e) { return send(res, 404, { error: e.message }); }
    }
    if (p === '/api/qa/mcp/check' && req.method === 'POST') {
      const ch = await loadMcp('check');
      try { return send(res, 200, startJob('mcp', 1, async (progress) => { const r = await ch.checkAll({ connector: body.connector, account: body.account, calls: 2, log: (s) => progress(0, 1, s.slice(0, 120)) }); return { ok: r.results.filter((x) => x.ok).length, total: r.results.length }; })); }
      catch (e) { return send(res, 409, { error: e.message }); }
    }
    // ---- customer / support questions -> test plan -> run -> reply
    if (p === '/api/qa/support' && req.method === 'GET') {
      const sp = await load('support');
      return send(res, 200, sp.supportList().map((s) => ({ id: s.id, at: s.at, title: s.title, account: s.account, customer: s.customer || null, questions: s.plan ? s.plan.questions.length : 0, runs: s.runs.length, replies: (s.replies || []).length })));
    }
    if (p === '/api/qa/support/item' && req.method === 'GET') { const sp = await load('support'); const s = sp.supportGet(String(url.searchParams.get('id') || '')); return s ? send(res, 200, s) : send(res, 404, { error: 'not found' }); }
    if (p === '/api/qa/support' && req.method === 'DELETE') { const sp = await load('support'); sp.supportDelete(String(url.searchParams.get('id') || '')); broadcast('qa', { changed: true }); return send(res, 200, { ok: true }); }
    if (p === '/api/qa/support' && req.method === 'POST') {
      const sp = await load('support'); const text = String(body.text || '').trim(); if (text.length < 10) return send(res, 400, { error: 'paste the customer question' });
      try { return send(res, 200, startJob('support', 1, async (progress) => { progress(0, 1, 'splitting the questions and planning the tests…'); const it = await sp.planSupport(text, body.account); if (body.customer) { it.customer = body.customer; sp.supportSave(it); } return { id: it.id, questions: it.plan ? it.plan.questions.length : 0, warnings: it.plan ? it.plan.warnings : [] }; })); }
      catch (e) { return send(res, 409, { error: e.message }); }
    }
    if (p === '/api/qa/support/run' && req.method === 'POST') {
      const sp = await load('support');
      try { return send(res, 200, startJob('support', 1, async (progress) => { const it = await sp.runSupport(String(body.id), { allowWrites: !!body.allowWrites, onProgress: progress }); const r = it && it.runs.at(-1); return r ? { ok: r.results.filter((x) => x.ok && !x.skipped).length, skipped: r.results.filter((x) => x.skipped).length, failed: r.results.filter((x) => !x.ok && !x.skipped).length, created: r.created } : null; })); }
      catch (e) { return send(res, 409, { error: e.message }); }
    }
    if (p === '/api/qa/support/reply' && req.method === 'POST') {
      const rp = await load('reply');
      try { return send(res, 200, startJob('support', 1, async (progress) => { progress(0, 1, 'writing the reply…'); const r = await rp.generateReply(String(body.id), { notes: body.notes, reporter: body.reporter, customer: body.customer }); return { chars: r ? r.text.length : 0 }; })); }
      catch (e) { return send(res, 409, { error: e.message }); }
    }
    return send(res, 404, { error: 'unknown QA route' });
  }
  /** load the QA Lab code in the background at start, so the first click does not wait for it */
  async function warm() { for (const n of ['store', 'knowledge', 'report', 'cases', 'analyze', 'support', 'learn']) await load(n).catch(() => {}); }
  /** MCP tool test suite: feature list -> tools -> real calls -> report sheet (agent/qa/toolsuite.mts) */
  async function startToolSuite(body) {
    const ts = await load('toolsuite');
    const features = (Array.isArray(body.features) ? body.features : String(body.features || '').split(String.fromCharCode(10))).map((x) => String(x).trim()).filter(Boolean);
    if (!features.length) throw new Error('Give the features to test, one per line');
    return startJob('toolsuite', features.length, async (progress) => {
      progress(0, features.length, 'mapping the features to connector tools…');
      const s = await ts.planSuite(features, { account: body.account || 'tier7', connectors: body.connectors, prefix: body.prefix || 'FF' }, (m) => progress(0, features.length, m.slice(0, 140)));
      let done = 0;
      const fin = await ts.runSuite(s.id, (m) => { if (/ (Working|Not working|Partially working|Needs data|Manual check|No tool):/.test(m)) done++; progress(Math.min(done, features.length), features.length, m.trim().slice(0, 140)); });
      await ts.suiteXlsx(fin.id);
      const count = (st) => fin.rows.filter((r) => r.status === st).length;
      const result = { id: fin.id, working: count('Working'), notWorking: count('Not working'), partial: count('Partially working'), noTool: count('No tool'), needsData: count('Needs data'), manual: count('Manual check'), notTested: count('Not tested'), report: `/api/qa/toolsuite/xlsx?id=${fin.id}`,
        problems: fin.rows.filter((r) => r.status === 'Not working' || r.status === 'Partially working').slice(0, 12).map((r) => `${r.id} ${r.feature}: ${r.status} - ${r.note}`) };
      if (typeof body.onDone === 'function') { try { await body.onDone(result); } catch { /* chat gone */ } }
      return result;
    });
  }
  return { handle, onRunFinished, warm, startToolSuite };
};
