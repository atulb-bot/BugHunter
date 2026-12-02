/* ============================================================ SUBSCRIPTIONS TAB (Results -> Subscriptions)
   Subscriptions to check later (renewal day, reminder / payment-due / expiry emails, pause / resume, grace period),
   from the full subscription tests or added by hand. Each check has a due time: due ones are highlighted, counted on the
   nav badge and announced (toast + desktop notification); the server also emails them once (Email run results set up).
   Data: /api/subs (dashboard/subscriptions.json, personal). Uses app.js helpers: $, esc, toast, desktopNotify, view. */
let subsData = { subs: [], due: 0 };
let subsAdd = false;
const SUBS_SEEN = 'ff-subs-notified';

async function loadSubs() {
  try { const r = await fetch('/api/subs'); if (r.ok) subsData = await r.json(); } catch { /* dashboard restarting */ }
  subsBadge(); return subsData;
}
function subsBadge() {
  const b = document.getElementById('navSubs');
  if (b) { b.hidden = !subsData.due; b.textContent = subsData.due || ''; b.title = `${subsData.due} subscription check(s) due`; }
}
function subsFmt(iso, withTime) {
  const d = new Date(iso); if (isNaN(d)) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + (withTime ? ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
}
function subsRel(iso) {
  const ms = new Date(iso).getTime() - Date.now(); const h = Math.round(Math.abs(ms) / 3600000);
  const t = h < 24 ? `${h} h` : `${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'}`;
  return ms <= 0 ? `due ${h < 1 ? 'now' : t + ' ago'}` : `in ${t}`;
}
async function subsPost(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { toast(j.error || 'Could not save'); return null; }
  subsData = j; subsBadge(); renderSubs(); return j;
}

function renderSubs() {
  const box = document.getElementById('subsView'); if (!box) return;
  const now = Date.now();
  const list = subsData.subs || [];
  const card = (s) => {
    const checks = (s.checks || []).slice().sort((a, b) => new Date(a.due) - new Date(b.due));
    const open = checks.filter((c) => !c.done).length;
    const dueN = checks.filter((c) => !c.done && new Date(c.due).getTime() <= now).length;
    return `<section class="glass panel" data-subid="${esc(s.id)}" style="${dueN ? 'border-color:var(--warn,#f59e0b)' : ''}">
      <div style="display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap">
        <div style="flex:1;min-width:240px"><h3 style="margin:0">${esc(s.product || 'Subscription')} ${s.productId ? `<small style="color:var(--muted);font-weight:400">#${esc(s.productId)}</small>` : ''}</h3>
          <div style="color:var(--muted);font-size:12.5px;margin-top:4px">${esc(s.buyer)} · <b>${esc(s.renewal)} renewal</b> · ${esc(s.currency)} ${esc(s.price)} every ${esc(String(s.frequency).toLowerCase())}${s.trialDays ? ` · ${esc(s.trialDays)}-day trial` : ''}${s.renewal === 'manual' ? ` · grace ${esc(s.graceDays ?? 7)} days` : ''} · ${esc(s.profile)} account</div>
          <div style="margin-top:6px;font-size:13px">Started ${subsFmt(s.started)} · <b>Next payment ${subsFmt(s.nextPayment)}</b> (${subsRel(s.nextPayment)}) · ${open ? `${open} check(s) open` : 'all checks done ✓'}${dueN ? ` · <b style="color:var(--warn,#f59e0b)">${dueN} due now</b>` : ''}</div>
          ${s.subscriptionId ? `<div style="color:var(--muted);font-size:12px;margin-top:2px">Subscription ID ${esc(s.subscriptionId)}</div>` : ''}</div>
        <span style="display:flex;gap:6px;flex-wrap:wrap">${s.manageUrl ? `<a class="btn" href="${esc(s.manageUrl)}" target="_blank" rel="noopener">Open Subscriptions ↗</a>` : ''}
          <button class="btn" data-sedit="${esc(s.id)}" type="button">Next payment…</button><button class="btn" data-sdel="${esc(s.id)}" type="button" title="Stop watching this subscription">Remove</button></span>
      </div>
      <div style="margin-top:10px;display:flex;flex-direction:column;gap:6px">${checks.map((c) => {
        const due = !c.done && new Date(c.due).getTime() <= now;
        return `<div style="display:flex;gap:10px;align-items:flex-start;padding:6px 8px;border-radius:8px;${due ? 'background:rgba(245,158,11,.12)' : ''}">
          <input type="checkbox" data-scheck="${esc(s.id)}|${esc(c.id)}" ${c.done ? 'checked' : ''} aria-label="Done" style="margin-top:3px">
          <div style="flex:1"><div style="${c.done ? 'text-decoration:line-through;color:var(--muted)' : ''}">${esc(c.label)}</div>
            <div style="color:var(--muted);font-size:12px">${due ? '⏰ ' : ''}${subsFmt(c.due, true)} (${subsRel(c.due)})${c.note ? ` · note: ${esc(c.note)}` : ''}</div></div>
          ${c.done ? '' : `<button class="btn" data-ssnooze="${esc(s.id)}|${esc(c.id)}" type="button" title="Remind me again in 1 day">+1 day</button>`}
          <button class="btn" data-snote="${esc(s.id)}|${esc(c.id)}" type="button" title="What you saw">Note</button></div>`; }).join('')}</div>
      ${s.notes ? `<p style="color:var(--muted);font-size:12px;margin:8px 0 0">${esc(s.notes)}</p>` : ''}
    </section>`;
  };
  const form = subsAdd ? `<section class="glass panel"><h3>Watch a subscription</h3><div class="shiftform">
      <div><label for="sbBuyer">Buyer email</label><input id="sbBuyer" placeholder="buyer@example.com"></div>
      <div><label for="sbProd">Product</label><input id="sbProd" placeholder="QA ... Sub FE"></div>
      <div><label for="sbPid">Product id</label><input id="sbPid" placeholder="143591"></div>
      <div><label for="sbNext">Next payment</label><input id="sbNext" type="date"></div>
      <div><label for="sbRen">Renewal</label><select id="sbRen"><option value="manual">Manual</option><option value="auto">Automatic</option></select></div>
      <div><label for="sbFreq">Every</label><input id="sbFreq" value="2 Days"></div>
      <div><label for="sbPrice">Price (INR)</label><input id="sbPrice" value="100"></div>
      <div><label for="sbGrace">Grace days</label><input id="sbGrace" type="number" value="7"></div>
      <div><label for="sbTrial">Trial days</label><input id="sbTrial" type="number" value="0"></div>
      <div class="full"><label for="sbNotes">Notes</label><input id="sbNotes" placeholder="What to look at"></div></div>
      <div class="frow2" style="margin-top:12px"><button class="btn" id="sbCancel" type="button">Cancel</button><span style="margin-left:auto"></span><button class="btn go" id="sbSave" type="button">Watch it</button></div></section>` : '';
  box.innerHTML = `<div style="display:flex;flex-direction:column;gap:14px;width:100%">
    <section class="glass panel"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:260px">
      <h3 style="margin:0">Subscriptions to check <small style="color:var(--muted);font-weight:400">${list.length} watched · ${subsData.due || 0} check(s) due</small></h3>
      <p style="color:var(--muted);font-size:12.5px;margin:4px 0 0">The full subscription tests add their untouched buyer here; each check gets a reminder on its day (badge + desktop notification, and an email when <b>Settings → Email run results</b> is set up). Tick a check when you have looked; "+1 day" asks again tomorrow.</p></div>
      <span style="display:flex;gap:8px"><button class="btn" id="sbRefresh" type="button">Refresh</button><button class="btn go" id="sbAdd" type="button">+ Watch a subscription</button></span></div></section>
    ${form}
    ${list.length ? list.map(card).join('') : '<section class="glass panel"><p style="color:var(--muted);margin:0">Nothing watched yet. Run <b>Subscription: full test (manual / automatic renewal)</b> or add one by hand.</p></section>'}
  </div>`;
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('#subsView button, #subsView input[type=checkbox]'); if (!t) return;
  if (t.id === 'sbRefresh') { await loadSubs(); renderSubs(); return; }
  if (t.id === 'sbAdd') { subsAdd = true; renderSubs(); return; }
  if (t.id === 'sbCancel') { subsAdd = false; renderSubs(); return; }
  if (t.id === 'sbSave') {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    if (!/\S+@\S+/.test(v('sbBuyer')) || !v('sbNext')) { toast('Buyer email and next payment date are needed'); return; }
    const pid = v('sbPid').replace(/\D/g, '');
    const ok = await subsPost('/api/subs', { buyer: v('sbBuyer').trim(), product: v('sbProd').trim(), productId: pid, nextPayment: v('sbNext') + 'T06:30:00Z', renewal: v('sbRen'), frequency: v('sbFreq'), price: v('sbPrice'),
      graceDays: Number(v('sbGrace') || 7), trialDays: Number(v('sbTrial') || 0), notes: v('sbNotes'), manageUrl: pid ? `https://app.flexifunnels.com/products/edit/${pid}?section=subscriptions` : '' });
    if (ok) { subsAdd = false; renderSubs(); toast('Watching it - reminders are set'); }
    return;
  }
  if (t.dataset.scheck) { const [id, check] = t.dataset.scheck.split('|'); await subsPost('/api/subs/check', { id, check, done: t.checked }); return; }
  if (t.dataset.ssnooze) { const [id, check] = t.dataset.ssnooze.split('|'); await subsPost('/api/subs/check', { id, check, snooze: 24 }); toast('Reminder moved to tomorrow'); return; }
  if (t.dataset.snote) { const [id, check] = t.dataset.snote.split('|'); const n = prompt('What did you see? (e.g. "reminder email came at 10:02, link worked")'); if (n !== null) await subsPost('/api/subs/check', { id, check, note: n }); return; }
  if (t.dataset.sedit) { const n = prompt('Next payment date (YYYY-MM-DD) - e.g. after you extended, paused or paid. The reminders move with it.'); if (n && /^\d{4}-\d{2}-\d{2}$/.test(n.trim())) await subsPost('/api/subs', { id: t.dataset.sedit, nextPayment: n.trim() + 'T06:30:00Z' }); return; }
  if (t.dataset.sdel) { if (confirm('Stop watching this subscription? (Nothing changes in FlexiFunnels.)')) await subsPost('/api/subs/delete', { id: t.dataset.sdel }); }
});

/** due reminders: from the server (SSE "subs-due"), and a check every 10 min while the page is open */
function subsOnDue(d) {
  const items = (d && d.items) || [];
  if (!items.length) return;
  toast(`⏰ ${items.length} subscription check(s) due - Results → Subscriptions`);
  if (typeof desktopNotify === 'function') desktopNotify('⏰ Subscription check due', items.slice(0, 3).map((i) => `${i.product}: ${i.label}`).join('\n'), 'warn');
  loadSubs().then(() => { if (typeof view !== 'undefined' && view === 'subs') renderSubs(); });
}
function subsLocalCheck() {
  loadSubs().then(() => {
    let seen = {}; try { seen = JSON.parse(localStorage.getItem(SUBS_SEEN) || '{}'); } catch { /* private window */ }
    const fresh = [];
    for (const s of subsData.subs || []) for (const c of s.checks || []) { const k = `${s.id}|${c.id}|${c.due}`; if (!c.done && new Date(c.due).getTime() <= Date.now() && !seen[k]) { seen[k] = 1; fresh.push({ product: s.product, label: c.label }); } }
    try { localStorage.setItem(SUBS_SEEN, JSON.stringify(seen)); } catch { /* private window */ }
    if (fresh.length) subsOnDue({ items: fresh });
  });
}
setTimeout(subsLocalCheck, 4000); setInterval(subsLocalCheck, 10 * 60 * 1000);
