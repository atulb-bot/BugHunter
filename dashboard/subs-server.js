/* ============================================================ SUBSCRIPTIONS TO WATCH (renewal day, emails, grace / expiry)
   dashboard/subscriptions.json (personal, git-ignored, never in the team build): written by the subscription tests
   (utils/sub-tracker.ts) or added by hand on the Subscriptions tab. Every check has a due time; when it is due the
   dashboard shows it (badge + browser notification) and, if "Email run results" is set up, sends ONE reminder email.
   Routes: GET /api/subs · POST /api/subs (add / edit) · POST /api/subs/check {id, check, done, note} · POST /api/subs/delete {id} */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'subscriptions.json');
const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return []; } };
const save = (list) => fs.writeFileSync(FILE, JSON.stringify(list, null, 2));
const clean = (v, n = 300) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const at = (d, days, hour) => { const x = new Date(d); x.setDate(x.getDate() + days); x.setHours(hour, 0, 0, 0); return x.toISOString(); };

/** the same checks as utils/sub-tracker.ts checksFor (for subscriptions added by hand) */
function checksFor(s) {
  const due = new Date(s.nextPayment); const grace = Number(s.graceDays ?? 7); const list = [];
  if (Number(s.trialDays)) list.push({ id: 'trial-ending', label: `"Your free trial ends soon" email for ${s.buyer}; "free trial is ending" row in the sheet`, due: at(due, -1, 10) });
  if (s.renewal === 'manual') list.push(
    { id: 'reminder-email', label: `Renewal reminder email ("...is due for renewal", Pay now link) arrived for ${s.buyer}`, due: at(due, -1, 10) },
    { id: 'due-day', label: 'Due date: nothing charged automatically; status shows payment due / past due; payment-due email received', due: at(due, 0, 12) },
    { id: 'pay-renewal', label: 'Pay from the email link: status active, Cycles Billed 2, Payments shows the renewal, next date +1 cycle; "subscription is renewed" row in the sheet', due: at(due, 0, 12) },
    { id: 'grace-expiry', label: `Not paid: after the ${grace}-day grace period the subscription expires, access is removed, "subscription has ended" email + "expires" row in the sheet`, due: at(due, grace + 1, 12) });
  else list.push(
    { id: 'auto-charged', label: 'Stripe charged the renewal by itself: Cycles Billed 2, Payments shows a renewal, receipt email, "subscription is renewed" row in the sheet, next date +1 cycle', due: at(due, 0, 18) },
    { id: 'auto-next', label: 'One cycle later: the second automatic renewal also went through', due: at(due, 2, 18) });
  return list;
}

function summary(list) {
  const now = Date.now();
  const due = []; for (const s of list) for (const c of s.checks || []) if (!c.done && new Date(c.due).getTime() <= now) due.push({ sub: s.id, check: c.id });
  return { subs: list, due: due.length, now: new Date().toISOString() };
}

function body(req) { return new Promise((resolve, reject) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e6) req.destroy(); }); req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { reject(e); } }); }); }

async function handle(req, res, p, send) {
  if (p === '/api/subs' && req.method === 'GET') { send(res, 200, summary(load())); return true; }
  if (p === '/api/subs' && req.method === 'POST') {
    const b = await body(req).catch(() => null); if (!b) { send(res, 400, { error: 'bad JSON' }); return true; }
    const list = load();
    const i = b.id ? list.findIndex((x) => x.id === b.id) : -1;
    if (i >= 0) { // edit: notes / status / next payment (checks re-timed when the date changes)
      const s = list[i];
      if (b.notes !== undefined) s.notes = clean(b.notes, 2000);
      if (b.status !== undefined) s.status = clean(b.status, 40);
      if (b.nextPayment && !isNaN(Date.parse(b.nextPayment)) && b.nextPayment !== s.nextPayment) { s.nextPayment = new Date(b.nextPayment).toISOString(); const done = new Map((s.checks || []).map((c) => [c.id, c])); s.checks = checksFor(s).map((c) => ({ ...c, done: done.get(c.id)?.done, note: done.get(c.id)?.note })); }
      save(list); send(res, 200, summary(list)); return true;
    }
    if (!b.buyer || !b.nextPayment || isNaN(Date.parse(b.nextPayment))) { send(res, 400, { error: 'buyer email and next payment date are needed' }); return true; }
    const s = { id: `sub_${Date.now().toString(36)}`, created: new Date().toISOString(), profile: clean(b.profile || 'test', 20), product: clean(b.product), productId: clean(b.productId, 20),
      manageUrl: /^https?:\/\//.test(b.manageUrl || '') ? clean(b.manageUrl, 500) : '', buyer: clean(b.buyer, 200), subscriptionId: clean(b.subscriptionId, 100), renewal: b.renewal === 'auto' ? 'auto' : 'manual',
      frequency: clean(b.frequency || '2 Days', 40), price: clean(b.price, 20), currency: clean(b.currency || 'INR', 5), started: b.started && !isNaN(Date.parse(b.started)) ? new Date(b.started).toISOString() : new Date().toISOString(),
      nextPayment: new Date(b.nextPayment).toISOString(), graceDays: Number(b.graceDays ?? 7), trialDays: Number(b.trialDays || 0), notes: clean(b.notes, 2000), status: clean(b.status || 'active', 40) };
    s.checks = checksFor(s);
    list.unshift(s); save(list.slice(0, 300)); send(res, 200, summary(list)); return true;
  }
  if (p === '/api/subs/check' && req.method === 'POST') {
    const b = await body(req).catch(() => ({})); const list = load(); const s = list.find((x) => x.id === b.id);
    const c = s && (s.checks || []).find((x) => x.id === b.check);
    if (!c) { send(res, 404, { error: 'not found' }); return true; }
    if (b.done !== undefined) c.done = !!b.done;
    if (b.note !== undefined) c.note = clean(b.note, 1000);
    if (b.snooze) { c.due = new Date(Date.now() + Math.max(1, Math.min(14 * 24, Number(b.snooze))) * 3600000).toISOString(); c.notified = false; }
    save(list); send(res, 200, summary(list)); return true;
  }
  if (p === '/api/subs/delete' && req.method === 'POST') {
    const b = await body(req).catch(() => ({})); const list = load().filter((x) => x.id !== b.id); save(list); send(res, 200, summary(list)); return true;
  }
  return false;
}

/** every 10 min: checks that became due -> one email (if the run-email account is set up) + an SSE event for open pages */
function startReminders({ notifyEmail, broadcast, port }) {
  const tick = async () => {
    const list = load(); const now = Date.now(); const fresh = [];
    for (const s of list) for (const c of s.checks || []) if (!c.done && !c.notified && new Date(c.due).getTime() <= now) { fresh.push({ s, c }); c.notified = true; }
    if (!fresh.length) return;
    save(list);
    try { broadcast('subs-due', { count: fresh.length, items: fresh.map(({ s, c }) => ({ sub: s.id, product: s.product, buyer: s.buyer, label: c.label })) }); } catch {}
    const ne = notifyEmail.settings();
    if (!ne.enabled || !ne.to || !ne.user || !ne.pass || !notifyEmail.sendMail) return;
    const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const rows = fresh.map(({ s, c }) => `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee"><b>${esc(s.product)}</b><br><span style="color:#666">${esc(s.buyer)} · ${esc(s.renewal)} renewal · next payment ${esc(new Date(s.nextPayment).toDateString())}</span></td><td style="padding:6px 10px;border-bottom:1px solid #eee">${esc(c.label)}${s.manageUrl ? `<br><a href="${esc(s.manageUrl)}">Open the product's Subscriptions</a>` : ''}</td></tr>`).join('');
    const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;font-size:14px"><h2 style="margin:0 0 8px">Subscription checks due (${fresh.length})</h2><table style="border-collapse:collapse">${rows}</table><p><a href="http://localhost:${port}/dashboard/index.html#subs" style="display:inline-block;background:#2563eb;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">Open the Subscriptions tab</a></p></div>`;
    notifyEmail.sendMail({ subject: `[BugHunter] ${fresh.length} subscription check${fresh.length > 1 ? 's' : ''} due - ${fresh[0].s.product}`, html, text: fresh.map(({ s, c }) => `${s.product} / ${s.buyer}: ${c.label}`).join('\n') })
      .then(() => broadcast('notify-email', { ok: true, text: 'Subscription reminder email sent' }))
      .catch((e) => broadcast('notify-email', { ok: false, text: `Subscription reminder email not sent: ${e.message}` }));
  };
  setTimeout(tick, 15000); setInterval(tick, 10 * 60 * 1000);
}

module.exports = { handle, startReminders, checksFor };
