/*
 * TEAM SYNC - team laptops report their runs and bugs to the admin dashboard automatically.
 *
 * ADMIN side (this repo): a small RECEIVER, off until turned on in Settings -> Team sync. It listens on its own port
 * (default 4179) on the network, accepts ONLY  POST /ingest  with  Authorization: Bearer <token>  (max 3 MB), and
 * stores what arrives in dashboard/team-data/<member>/ (git-ignored). The dashboard itself stays on 127.0.0.1.
 * It can also read a SHARED FOLDER (Google Drive / OneDrive / network share): team laptops drop .json files there,
 * the admin dashboard imports them every minute (moved to <folder>/imported/).
 *
 * TEAM side (the team edition, edition.json): after every finished run / reported bug, push() sends a summary
 * (steps, result, failure, timings, last log lines - passwords removed - and the first failure screenshot, small) to
 * reportTo = the receiver URL (http://<admin-ip>:4179 on the office network, or a tunnel URL) or a folder path.
 * Anything that cannot be sent waits in dashboard/outbox/ and is sent later (every 5 minutes and at start).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SETTINGS = path.join(__dirname, 'team-sync.json');
const DATA = path.join(__dirname, 'team-data');
const OUTBOX = path.join(__dirname, 'outbox');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const safe = (s) => String(s || 'unknown').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 60) || 'unknown';
const redactLine = (l) => String(l).replace(/(password|passwd|pwd|token|secret|api[_-]?key)\s*[:=]\s*\S+/gi, '$1: [hidden]').replace(/fill\('[^']*'\)/g, (m) => (/@/.test(m) ? m : "fill('[hidden]')"));

// ------------------------------------------------------------------ admin: settings + receiver
// shared-token checks: constant-time compare, and a token must be long enough to be a secret (randomBytes(18) = 24 chars).
// Plain HTTP: the token and data travel unencrypted - outside the office network put the receiver behind HTTPS
// (a tunnel such as Cloudflare Tunnel / ngrok, or a reverse proxy) and give the team that https:// address.
const MIN_TOKEN = 24;
const tokenOk = (given, want) => { const a = Buffer.from(String(given || '')), b = Buffer.from(String(want || '')); return b.length >= MIN_TOKEN && a.length === b.length && crypto.timingSafeEqual(a, b); };
const MAX_BODY = 3e6;
function settings() { return { enabled: false, port: 4179, token: '', folder: '', ...readJson(SETTINGS, {}) }; }
function saveSettings(patch) {
  const next = { ...settings(), ...patch };
  if (!next.token || String(next.token).length < MIN_TOKEN) next.token = crypto.randomBytes(18).toString('base64url');
  fs.writeFileSync(SETTINGS, JSON.stringify(next, null, 2)); return next;
}
function lanAddresses() { return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address); }

/** Store one envelope { kind: run|bug|hello, member, machine, at, data }. Returns the stored path or throws. */
function ingest(env) {
  if (!env || typeof env !== 'object' || !['run', 'bug', 'hello'].includes(env.kind)) throw new Error('bad envelope');
  const member = safe(env.member), dir = path.join(DATA, member);
  fs.mkdirSync(path.join(dir, 'runs'), { recursive: true }); fs.mkdirSync(path.join(dir, 'bugs'), { recursive: true });
  const meta = readJson(path.join(dir, 'member.json'), { member: env.member, first: Date.now() });
  Object.assign(meta, { member: String(env.member || member).slice(0, 80), machine: String(env.machine || '').slice(0, 80), lastSeen: Date.now(), version: env.version || '' });
  fs.writeFileSync(path.join(dir, 'member.json'), JSON.stringify(meta, null, 1));
  if (env.kind === 'hello') return dir;
  const id = safe((env.data && (env.data.id || env.data.runId)) || Date.now());
  let shot = '';
  if (env.kind === 'run' && env.data && env.data.screenshot && /^data:image\/(png|jpe?g);base64,/.test(env.data.screenshot) && env.data.screenshot.length < 1.5e6) {
    const ext = /jpe?g/.test(env.data.screenshot.slice(0, 30)) ? 'jpg' : 'png';
    shot = `${id}.${ext}`; fs.writeFileSync(path.join(dir, 'runs', shot), Buffer.from(env.data.screenshot.split(',')[1], 'base64'));
  }
  const rec = { ...env.data, screenshot: shot ? `team-data/${member}/runs/${shot}` : '', member: meta.member, machine: meta.machine, receivedAt: Date.now() };
  const f = path.join(dir, env.kind === 'run' ? 'runs' : 'bugs', `${id}.json`);
  fs.writeFileSync(f, JSON.stringify(rec, null, 1));
  return f;
}

let receiver = null, folderTimer = null;
function startReceiver(onIngest) {
  stopReceiver();
  const s = settings(); if (!s.enabled) return { running: false };
  if (!s.token || String(s.token).length < MIN_TOKEN) saveSettings({ token: '' }); // missing / too short = a new random token
  const token = settings().token;
  receiver = http.createServer((req, res) => {
    const done = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.method === 'GET' && req.url === '/health') return done(200, { ok: true, service: 'flexi-qa team receiver' });
    if (req.method !== 'POST' || req.url !== '/ingest') return done(404, { error: 'not found' });
    const auth = String(req.headers.authorization || '');
    if (!tokenOk(auth.replace(/^Bearer\s+/i, ''), token)) return done(401, { error: 'bad token' });
    if (Number(req.headers['content-length'] || 0) > MAX_BODY) { done(413, { error: 'too large' }); return req.destroy(); }
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { done(413, { error: 'too large' }); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (res.writableEnded) return;
      try { const env = JSON.parse(Buffer.concat(chunks).toString('utf8')); ingest(env); done(200, { ok: true }); onIngest && onIngest(env); }
      catch (e) { done(400, { error: String(e.message || e) }); }
    });
  });
  receiver.on('error', (e) => { console.warn(`team receiver: ${e.message}`); receiver = null; });
  receiver.listen(s.port, '0.0.0.0');
  if (s.folder) { folderTimer = setInterval(() => importFolder(onIngest), 60000); importFolder(onIngest); }
  return { running: true, port: s.port };
}
function stopReceiver() { if (receiver) { receiver.close(); receiver = null; } if (folderTimer) { clearInterval(folderTimer); folderTimer = null; } }
/** shared-folder mode: import every *.json dropped by team laptops, then move it to imported/ */
function importFolder(onIngest) {
  const s = settings(); if (!s.folder || !fs.existsSync(s.folder)) return 0;
  let n = 0; const done = path.join(s.folder, 'imported'); fs.mkdirSync(done, { recursive: true });
  for (const f of fs.readdirSync(s.folder).filter((x) => x.endsWith('.json'))) {
    const p = path.join(s.folder, f);
    try { const env = JSON.parse(fs.readFileSync(p, 'utf8')); if (!tokenOk(env.token, s.token)) continue; delete env.token; ingest(env); fs.renameSync(p, path.join(done, f)); n++; onIngest && onIngest(env); } catch { /* half-written file: next minute */ }
  }
  return n;
}
/** everything the admin's "Live team" page shows */
function teamLive() {
  if (!fs.existsSync(DATA)) return { members: [] };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const members = fs.readdirSync(DATA).filter((d) => fs.existsSync(path.join(DATA, d, 'member.json'))).map((d) => {
    const meta = readJson(path.join(DATA, d, 'member.json'), {});
    const load = (sub) => { const dir = path.join(DATA, d, sub); return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJson(path.join(dir, f), null)).filter(Boolean) : []; };
    const runs = load('runs').sort((a, b) => (b.started || 0) - (a.started || 0)); const bugs = load('bugs').sort((a, b) => (b.created || b.receivedAt || 0) - (a.created || a.receivedAt || 0));
    const t = runs.filter((r) => (r.started || 0) >= today.getTime());
    return { id: d, ...meta, runsTotal: runs.length, today: { runs: t.length, passed: t.filter((r) => r.status === 'passed').length, failed: t.filter((r) => r.status === 'failed').length },
      runs: runs.slice(0, 50), bugs: bugs.slice(0, 50) };
  }).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
  return { members };
}

// ------------------------------------------------------------------ team: push + outbox
function envelope(kind, data, cfg) { return { kind, member: cfg.member || os.userInfo().username, machine: os.hostname(), version: 'team', at: Date.now(), data }; }
async function send(env, cfg) {
  const to = String(cfg.reportTo || '').trim(); if (!to) throw new Error('no reportTo set');
  if (/^https?:\/\//i.test(to)) {
    const url = `${to.replace(/\/+$/, '')}/ingest`;
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.token || ''}` }, body: JSON.stringify(env), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`receiver: HTTP ${r.status}`);
    return 'sent';
  }
  if (!fs.existsSync(to)) throw new Error(`shared folder not found: ${to}`);
  const f = path.join(to, `${safe(env.member)}-${env.kind}-${safe((env.data && env.data.id) || env.at)}.json`);
  fs.writeFileSync(`${f}.tmp`, JSON.stringify({ ...env, token: cfg.token || '' })); fs.renameSync(`${f}.tmp`, f);
  return 'written';
}
async function push(kind, data, cfg) {
  if (!cfg || !cfg.reportTo) return 'not configured';
  const env = envelope(kind, data, cfg);
  try { const r = await send(env, cfg); flushOutbox(cfg).catch(() => {}); return r; }
  catch (e) { fs.mkdirSync(OUTBOX, { recursive: true }); fs.writeFileSync(path.join(OUTBOX, `${Date.now()}-${kind}.json`), JSON.stringify(env)); return `queued (${e.message})`; }
}
async function flushOutbox(cfg) {
  if (!cfg || !cfg.reportTo || !fs.existsSync(OUTBOX)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(OUTBOX).filter((x) => x.endsWith('.json')).sort()) {
    const p = path.join(OUTBOX, f);
    try { await send(readJson(p, null), cfg); fs.rmSync(p); n++; } catch { break; } // still offline: keep the rest for later
  }
  return n;
}
const outboxCount = () => (fs.existsSync(OUTBOX) ? fs.readdirSync(OUTBOX).filter((x) => x.endsWith('.json')).length : 0);

/** A finished run -> the summary a team laptop sends (no secrets; the log tail is redacted). */
function runSummary(record, logText, shotFile) {
  const s = record.summary || {};
  let screenshot = '';
  try { if (shotFile && fs.existsSync(shotFile) && fs.statSync(shotFile).size < 1e6) screenshot = `data:image/${/\.jpe?g$/i.test(shotFile) ? 'jpeg' : 'png'};base64,${fs.readFileSync(shotFile).toString('base64')}`; } catch { /* no screenshot */ }
  return { id: record.id, script: record.script, label: (record.options && record.options.label) || '', status: record.status, started: record.started, ended: record.ended || Date.now(),
    seconds: record.ended ? Math.round((record.ended - record.started) / 1000) : 0, profile: (record.options && record.options.profile) || 'user', browsers: (record.options && record.options.browsers) || ['chromium'],
    steps: (s.steps || []).map((x) => ({ n: x.n, total: x.total, title: x.title, state: x.state })), failures: (s.failures || []).map((f) => ({ at: f.at, reason: String(f.reason || '').slice(0, 600) })),
    tests: (s.tests || []).map((t) => ({ title: t.title, status: t.status })).slice(0, 50),
    logTail: String(logText || '').split(/\r?\n/).filter((l) => l.trim() && !/^\s*at /.test(l)).slice(-60).map(redactLine), screenshot };
}

module.exports = { settings, saveSettings, lanAddresses, startReceiver, stopReceiver, importFolder, teamLive, ingest, push, flushOutbox, outboxCount, runSummary, DATA };
