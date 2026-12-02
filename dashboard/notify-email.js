/* ============================================================ RUN RESULT EMAILS
   After a run: an email like GitHub's workflow mail - flow, Passed / Failed, the steps, where + why it failed, the failure
   screenshot attached and a "View run" button (opens the run on this dashboard). Sent with YOUR mail account over SMTP
   (Gmail / Google Workspace: smtp.gmail.com:465 + an App Password). Settings -> General -> Notifications.
   Settings + password: notify-email.json (git-ignored, never in the team build, never sent anywhere else).
   No extra package: a small SMTP client (implicit TLS on 465, STARTTLS on 587). */
const fs = require('fs');
const path = require('path');
const net = require('net');
const tls = require('tls');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'notify-email.json');
const DEFAULTS = { enabled: false, to: '', when: 'failures', host: 'smtp.gmail.com', port: 465, user: '', pass: '', from: '' };

function settings() { try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { return { ...DEFAULTS }; } }
/** For the page: the password is never sent back, only whether one is saved. */
function publicSettings() { const s = settings(); return { ...s, pass: '', hasPass: !!s.pass }; }
function saveSettings(b) {
  const cur = settings();
  const next = { enabled: !!b.enabled, to: String(b.to ?? cur.to).trim().slice(0, 300), when: b.when === 'all' ? 'all' : 'failures',
    host: String(b.host ?? cur.host).trim().slice(0, 120) || DEFAULTS.host, port: Number(b.port ?? cur.port) || 465,
    user: String(b.user ?? cur.user).trim().slice(0, 200), pass: b.pass ? String(b.pass).replace(/\s+/g, '') : cur.pass, from: String(b.from ?? cur.from).trim().slice(0, 200) };
  fs.writeFileSync(FILE, JSON.stringify(next, null, 2));
  return publicSettings();
}

// ---------- a minimal SMTP client ----------
function smtpSend(cfg, { from, to, raw }) {
  return new Promise((resolve, reject) => {
    const recipients = String(to).split(/[,;\s]+/).filter((x) => /@/.test(x));
    if (!recipients.length) return reject(new Error('no recipient address'));
    let sock; let buf = ''; let waiting = null; const timer = setTimeout(() => done(new Error('the mail server did not answer in 30 s')), 30000);
    const done = (err, ok) => { clearTimeout(timer); try { sock && sock.end(); } catch { /* closed */ } err ? reject(err) : resolve(ok); };
    const onData = (d) => { buf += d.toString('utf8'); const lines = buf.split('\r\n'); const last = lines[lines.length - 2];
      if (last && /^\d{3} /.test(last)) { const code = Number(last.slice(0, 3)); const text = buf; buf = ''; const w = waiting; waiting = null; w && w(code, text); } };
    const expect = (want) => new Promise((res, rej) => { waiting = (code, text) => (want.includes(code) ? res(text) : rej(new Error(`mail server: ${text.trim().split('\r\n').pop()}`))); });
    const cmd = (line, want) => { const p = expect(want); sock.write(`${line}\r\n`); return p; };
    const attach = (s) => { sock = s; sock.on('data', onData); sock.on('error', (e) => done(e)); };
    const run = async () => {
      const name = os.hostname().replace(/[^\w.-]/g, '') || 'localhost';
      await cmd(`EHLO ${name}`, [250]);
      if (cfg.port !== 465) { // STARTTLS
        await cmd('STARTTLS', [220]);
        sock.removeAllListeners('data');
        await new Promise((res, rej) => { const t = tls.connect({ socket: sock, servername: cfg.host }, res); t.on('error', rej); attach(t); });
        await cmd(`EHLO ${name}`, [250]);
      }
      if (cfg.user) { await cmd('AUTH LOGIN', [334]); await cmd(Buffer.from(cfg.user).toString('base64'), [334]); await cmd(Buffer.from(cfg.pass || '').toString('base64'), [235]); }
      await cmd(`MAIL FROM:<${from}>`, [250]);
      for (const r of recipients) await cmd(`RCPT TO:<${r}>`, [250, 251]);
      await cmd('DATA', [354]);
      await cmd(`${raw.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..')}\r\n.`, [250]);
      await cmd('QUIT', [221]).catch(() => { /* some servers just close */ });
      done(null, recipients.length);
    };
    const first = expect([220]);
    const s = cfg.port === 465 ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host }) : net.connect({ host: cfg.host, port: cfg.port });
    attach(s);
    first.then(run).catch(done);
  });
}
const b64 = (s) => Buffer.from(s).toString('base64').replace(/.{76}/g, '$&\r\n');
const encSubject = (s) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
function mime({ from, to, subject, html, text, attachments = [] }) {
  const B = `ff${Date.now().toString(36)}`, A = `${B}a`;
  const parts = [`From: FlexiFunnels QA Runner <${from}>`, `To: ${to}`, `Subject: ${encSubject(subject)}`, `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${B}"`, '', `--${B}`, `Content-Type: multipart/alternative; boundary="${A}"`, '',
    `--${A}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text), `--${A}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(html), `--${A}--`];
  for (const a of attachments) parts.push(`--${B}`, `Content-Type: ${a.type}; name="${a.name}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${a.name}"`, '', a.content.toString('base64').replace(/.{76}/g, '$&\r\n'));
  parts.push(`--${B}--`, '');
  return parts.join('\r\n');
}
async function sendMail({ subject, html, text, attachments }) {
  const s = settings();
  if (!s.to || !s.user || !s.pass) throw new Error('fill in the address, the mail account and its app password first');
  const from = s.from || s.user;
  return smtpSend(s, { from, to: s.to, raw: mime({ from, to: s.to, subject, html, text, attachments }) });
}

// ---------- the run email ----------
const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function runEmail(record, opts = {}) {
  const s = record.summary || {}; const passed = record.status === 'passed';
  const title = opts.title || record.script; const url = opts.url || '';
  const color = passed ? '#1a7f37' : record.status === 'stopped' ? '#9a6700' : '#cf222e';
  const word = passed ? 'Passed' : record.status === 'stopped' ? 'Stopped' : 'Failed';
  const icon = passed ? '✅' : record.status === 'stopped' ? '⏹' : '❌';
  const steps = (s.steps || []).slice(0, 40);
  const fail = (s.failures || [])[0];
  const mins = record.seconds >= 60 ? `${Math.floor(record.seconds / 60)} min ${record.seconds % 60} s` : `${record.seconds} s`;
  const profile = (record.options && record.options.profile) || 'user';
  const subject = `[FlexiFunnels QA] ${icon} ${word}: ${title}${fail && fail.at ? ` - at ${String(fail.at).slice(0, 60)}` : ''}`;
  const stepRow = (x) => { const st = x.state === 'done' ? ['✔', '#1a7f37'] : x.state === 'failed' ? ['✖', '#cf222e'] : x.state === 'running' ? ['…', '#9a6700'] : ['○', '#8c959f'];
    return `<tr><td style="padding:8px 12px;color:${st[1]};font-weight:700;width:24px">${st[0]}</td><td style="padding:8px 12px;color:#1f2328">${esc(x.title)}</td><td style="padding:8px 12px;color:#656d76;text-align:right;white-space:nowrap">${x.secs ? `${x.secs}s` : ''}</td></tr>`; };
  const html = `<!doctype html><html><body style="margin:0;background:#f6f8fa;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif">
<div style="max-width:560px;margin:24px auto;padding:0 12px">
  <div style="font-size:20px;color:#1f2328;margin:0 0 14px">[FlexiFunnels QA] ${esc(title)}</div>
  <div style="background:#fff;border:1px solid #d0d7de;border-radius:8px;overflow:hidden">
    <div style="padding:24px;text-align:center;border-bottom:1px solid #d0d7de">
      <div style="font-size:34px">${icon}</div>
      <div style="font-size:18px;color:${color};font-weight:600;margin:8px 0 4px">${word}</div>
      <div style="color:#656d76;font-size:13px">${esc(record.script)} · ${esc(profile)} account · ${esc(mins)} · ${s.passed || 0} passed, ${s.failed || 0} failed</div>
      ${url ? `<a href="${esc(url)}" style="display:inline-block;margin-top:16px;background:#1f883d;color:#fff;text-decoration:none;padding:9px 18px;border-radius:6px;font-weight:600;font-size:14px">View run</a>` : ''}
    </div>
    ${fail ? `<div style="padding:14px 20px;background:#fff8f8;border-bottom:1px solid #d0d7de"><div style="font-weight:600;color:#cf222e;font-size:13px">Failed at: ${esc(fail.at || '?')}</div><div style="color:#1f2328;font-size:13px;margin-top:6px;white-space:pre-wrap">${esc(String(fail.reason || '').slice(0, 600))}</div></div>` : ''}
    ${steps.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px"><tr><th style="text-align:left;padding:10px 12px;color:#1f2328" colspan="2">Steps</th><th></th></tr>${steps.map(stepRow).join('')}</table>` : ''}
  </div>
  <div style="color:#8c959f;font-size:12px;text-align:center;margin:14px 0">Sent by your FlexiFunnels QA Runner (BugHunter) · run ${esc(record.id)} · change in Settings -> General -> Notifications</div>
</div></body></html>`;
  const text = `${word}: ${title}\n${record.script} · ${profile} account · ${mins}\n${fail ? `Failed at: ${fail.at}\n${fail.reason}\n` : ''}\nSteps:\n${steps.map((x) => `${x.state === 'done' ? '✔' : x.state === 'failed' ? '✖' : '○'} ${x.title}`).join('\n')}\n${url ? `\nView run: ${url}\n` : ''}`;
  const attachments = [];
  try { if (opts.shotFile && fs.existsSync(opts.shotFile) && fs.statSync(opts.shotFile).size < 3e6) attachments.push({ name: `failure-${record.id}.png`, type: 'image/png', content: fs.readFileSync(opts.shotFile) }); } catch { /* no screenshot */ }
  return { subject, html, text, attachments };
}

/** Called after every run: emails it when switched on and the rule fits (failures only / every run). */
async function onRunFinished(record, opts = {}) {
  const s = settings();
  if (!s.enabled || !s.to || !s.user || !s.pass) return 'off';
  if (s.when !== 'all' && record.status === 'passed') return 'skipped (passed)';
  await sendMail(runEmail(record, opts));
  return `sent to ${s.to}`;
}
async function sendTest() {
  const rec = { id: 'test', script: 'single:product', status: 'failed', seconds: 754, options: { profile: 'test' },
    summary: { passed: 0, failed: 1, steps: [{ title: 'Log in', state: 'done', secs: 6 }, { title: 'Create the project', state: 'done', secs: 11 }, { title: 'Create the product and connect its pages', state: 'failed', secs: 92 }, { title: 'Wire + publish the pages', state: 'pending' }],
      failures: [{ at: 'Create the product and connect its pages', reason: 'This is a TEST email from the dashboard: run emails work.' }] } };
  return sendMail(runEmail(rec, { title: 'Test email - Single product (Stripe)', url: 'http://localhost:4178/dashboard/index.html' }));
}

module.exports = { settings, publicSettings, saveSettings, onRunFinished, sendTest, runEmail, sendMail };
