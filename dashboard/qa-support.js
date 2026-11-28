/* ============================================================ QA LAB - page 5: customer questions + MCP connectors
   Customer message -> test plan (MCP calls, live page, browser privacy probe) -> run (read-only, or with writes after a
   confirm) -> reply in the team format (with the person's notes). Plus the MCP connector check and accounts.
   Server: /api/qa/mcp*, /api/qa/support* (dashboard/qa-server.js). Uses app.js / qa.js helpers. */
const QS = { mcp: null, list: [], open: '', item: null, notes: {} };
async function qsLoad() {
  if (API === null) return;
  try { [QS.mcp, QS.list] = await Promise.all([api('/api/qa/mcp').then((r) => r.json()), api('/api/qa/support').then((r) => r.json())]); } catch (e) { toast(`QA Lab: ${e.message}`); }
  if (QS.open) { try { QS.item = await (await api(`/api/qa/support/item?id=${encodeURIComponent(QS.open)}`)).json(); } catch { QS.item = null; } }
  if (view === 'qasupport') qaRender();
}
function qaSupportPage() {
  if (!QS.mcp) { qsLoad(); return '<section class="glass panel"><p class="muted">Loading…</p></section>'; }
  const m = QS.mcp, lc = m.lastCheck;
  const res = (c, a) => lc && lc.results.find((r) => r.connector === c && r.account === a);
  const myName = pref('ff-qa-reporter', '') || (window.myDetails && window.myDetails.firstName) || '';
  return `<section class="glass panel"><div class="qa-bar-h"><h3>MCP connectors <small class="muted">${lc ? `last check ${esc(new Date(lc.at).toLocaleString('en-GB'))}` : 'not checked yet'}</small></h3>
      <span class="qa-acts"><button class="btn sm go" type="button" data-qs-check>🔌 Check connections</button></span></div>
    <table class="cases qa-t"><thead><tr><th>Connector</th>${m.accounts.map((a) => `<th>${esc(a.label)}${a.tier ? ` <small>(tier ${a.tier})</small>` : ''}</th>`).join('')}</tr></thead><tbody>
      ${m.connectors.map((c) => `<tr><td><b>${esc(c.label)}</b><br><small>${esc(c.url)}</small></td>${m.accounts.map((a) => qsCell(res(c.id, a.id))).join('')}</tr>`).join('')}</tbody></table>
    <details class="qa-acc"><summary>Accounts (${m.accounts.length}) - add an AppSumo tier account</summary>
      <ul>${m.accounts.map((a) => `<li>${esc(a.label)}${a.tier ? ` · tier ${a.tier}` : ''} · ${esc(a.email)} <button class="btn sm" type="button" data-qs-delacc="${esc(a.id)}">Remove</button></li>`).join('')}</ul>
      <div class="qa-erow qa-edit"><label>Label<input class="search" id="qsAccLabel" placeholder="AppSumo Tier 8"></label><label>Tier<input class="search" id="qsAccTier" type="number" min="1" max="20" placeholder="8"></label>
        <label>Login email<input class="search" id="qsAccEmail" autocomplete="off"></label><label>Password<input class="search" id="qsAccPw" type="password" autocomplete="new-password"></label></div>
      <button class="btn sm go" type="button" data-qs-addacc>Save account</button> <small class="muted">Saved in mcp-accounts.json (git-ignored); the password is never shown again or sent to a model.</small></details></section>
    <section class="glass panel"><h3>Customer question → tests → reply</h3>
      <p class="muted"><small>Paste a customer's message. BugHunter splits it into questions, plans tests (MCP calls, the live page, a browser privacy probe), runs them, and writes the reply in the team format when you press "Generate reply".</small></p>
      <div class="qa-edit"><label>Customer message<textarea id="qsText" rows="6" placeholder="Paste the customer's message here"></textarea></label>
        <div class="qa-erow"><label>Customer name<input class="search" id="qsCust" placeholder="Mel"></label><label>Plan<input class="search" id="qsPlan" placeholder="AppSumo Tier 7"></label>
          <label>Test with account<select id="qsAcc">${m.accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.label)}</option>`).join('')}</select></label></div>
        <div><button class="btn sm go" type="button" data-qs-plan>🧪 Plan the tests</button></div></div></section>
    <section class="glass panel"><h3>Questions <small class="muted">${QS.list.length}</small></h3>${QS.list.length ? QS.list.map((s) => `<div class="qs-item ${QS.open === s.id ? 'open' : ''}">
        <button class="qs-head" type="button" data-qs-open="${esc(s.id)}"><b>${esc(s.customer && s.customer.name ? `${s.customer.name}: ` : '')}${esc(s.title)}</b><small>${esc(new Date(s.at).toLocaleString('en-GB'))} · ${s.questions} question(s) · ${s.runs} run(s) · ${s.replies} reply(ies)</small></button>
        ${QS.open === s.id ? qsItemHtml(myName) : ''}</div>`).join('') : '<p class="muted">None yet.</p>'}</section>`;
}
function qsCell(r) {
  if (!r) return '<td><small class="muted">-</small></td>';
  const ping = (r.steps.find((s) => s.step === 'Ping') || {}).ms;
  return `<td><span class="qa-b ${r.ok ? 'ok' : 'bad'}">${r.ok ? 'connected' : 'failed'}</span>${r.server ? ` <small>${esc(r.server.name || '')} ${esc(r.server.version || '')}</small>` : ''}
    ${r.tools ? `<br><small>${r.tools.total} tools (${r.tools.read} read · ${r.tools.write} write)</small>` : ''}
    ${(r.sampleCalls || []).length ? `<br><small>${r.sampleCalls.filter((x) => x.ok).length}/${r.sampleCalls.length} read calls ok${ping !== undefined ? ` · ping ${ping} ms` : ''}</small>` : ''}
    ${!r.ok ? `<br><small class="qa-err">${esc(((r.steps.find((s) => !s.ok) || {}).detail || r.error || '').slice(0, 240))}</small>` : ''}</td>`;
}
function qsItemHtml(myName) {
  const it = QS.item; if (!it || !it.plan) return '<p class="muted" style="padding:0 12px">Loading…</p>';
  const run = it.runs[it.runs.length - 1], reply = (it.replies || [])[(it.replies || []).length - 1];
  const needsWrite = it.plan.questions.some((q) => q.needsWrite);
  const resOf = (qid) => (run ? run.results.filter((r) => r.q === qid) : []);
  const stepHtml = (q, s) => {
    const r = resOf(q.id).find((x) => x.step && x.step.do === s.do && (x.step.tool || '') === (s.tool || '') && (x.step.save || '') === (s.save || '') && !!x.step.cleanup === !!s.cleanup);
    return `<li><span class="qa-b ${s.write ? 'warn' : 'muted'}">${s.write ? 'WRITE' : 'read'}${s.cleanup ? ' · cleanup' : ''}</span> <code>${esc(s.do)}${s.tool ? ` ${s.connector}/${s.tool}` : s.connector ? ` ${s.connector}` : ''}</code> ${esc(s.label || s.text || s.match || s.url || s.from || '')}
      ${r ? `<br><span class="qa-b ${r.skipped ? 'muted' : r.ok ? 'ok' : 'bad'}">${r.skipped ? 'not run' : r.ok ? 'ok' : 'failed'}</span> <small>${esc(r.summary.slice(0, 400))}</small>` : ''}</li>`;
  };
  return `<div class="qs-body">${it.plan.warnings.length ? `<p class="qa-err"><small>${esc(it.plan.warnings.join(' · '))}</small></p>` : ''}
    ${it.plan.questions.map((q) => `<div class="qs-q"><b>${esc(q.id)}</b> <span class="qa-b ${q.testable ? 'info' : 'muted'}">${q.testable ? 'testable' : 'staff only'}</span>${q.needsWrite ? ' <span class="qa-b warn">needs writes</span>' : ''} ${esc(q.text)}
      ${q.steps.length ? `<ol class="qs-steps">${q.steps.map((s) => stepHtml(q, s)).join('')}</ol>` : ''}${q.humanOnly ? `<small class="muted">Staff: ${esc(q.humanOnly)}</small>` : ''}</div>`).join('')}
    <div class="qa-acts"><button class="btn sm go" type="button" data-qs-run="0">▶ Run read-only</button>
      ${needsWrite ? '<button class="btn sm" type="button" data-qs-run="1" title="Creates test data on the chosen account (e.g. a live test page), then runs the cleanup steps (unpublish / delete)">▶ Run incl. writes</button>' : ''}
      <button class="btn sm" type="button" data-qs-del="${esc(it.id)}">Delete</button>${run ? `<small class="muted">Last run ${esc(new Date(run.at).toLocaleString('en-GB'))}${run.allowWrites ? ' (with writes)' : ' (read-only)'}${run.created.length ? ` · created: ${esc(run.created.join(', '))}` : ''}</small>` : ''}</div>
    <div class="qa-edit qs-reply"><b>Reply in the team format</b>
      <label>Notes for the reply (what you or the dev team already know - used as facts)<textarea id="qsNotes" rows="5" placeholder="e.g. Password protection: dashboard only, not through MCP. Credits: 1 per create / change action, reads are free. Usage: My Profile → My Plans → Usage.">${esc(QS.notes[it.id] ?? (reply ? reply.notes : ''))}</textarea></label>
      <div class="qa-erow"><label>Reported by<input class="search" id="qsReporter" value="${esc((reply && reply.reporter) || myName)}"></label><label>Customer<input class="search" id="qsRCust" value="${esc((it.customer && it.customer.name) || '')}"></label><label>Plan<input class="search" id="qsRPlan" value="${esc((it.customer && it.customer.plan) || '')}"></label></div>
      <div class="qa-acts"><button class="btn sm go" type="button" data-qs-reply>✍️ Generate reply</button>${reply ? '<button class="btn sm" type="button" data-qs-copy>Copy</button>' : ''}</div>
      ${reply ? `<pre class="qs-out" id="qsOut">${esc(reply.text)}</pre><small class="muted">${esc(reply.model)} · ${esc(new Date(reply.at).toLocaleString('en-GB'))}${reply.basedOnRun ? '' : ' · no test run yet'}</small>` : ''}</div></div>`;
}
document.addEventListener('input', (e) => { if (e.target.id === 'qsNotes' && QS.item) QS.notes[QS.item.id] = e.target.value; });
document.addEventListener('click', async (e) => {
  if (view !== 'qasupport') return; const q = (s) => e.target.closest(s); let x;
  try {
    if (q('[data-qs-check]')) { await qaJson('/api/qa/mcp/check', 'POST', {}); toast('Checking every connector with every account (signs in if needed)…'); return qaLoad(); }
    if (q('[data-qs-addacc]')) { await qaJson('/api/qa/mcp/account', 'POST', { label: $('qsAccLabel').value, tier: $('qsAccTier').value, email: $('qsAccEmail').value, password: $('qsAccPw').value }); toast('Account saved'); return qsLoad(); }
    if ((x = q('[data-qs-delacc]'))) { if (!confirm('Remove this account (and its saved MCP tokens)?')) return; await qaJson(`/api/qa/mcp/account?id=${encodeURIComponent(x.dataset.qsDelacc)}`, 'DELETE'); return qsLoad(); }
    if (q('[data-qs-plan]')) { await qaJson('/api/qa/support', 'POST', { text: $('qsText').value, account: $('qsAcc').value, customer: { name: $('qsCust').value.trim(), plan: $('qsPlan').value.trim() } }); toast('Planning the tests - progress above'); return qaLoad(); }
    if ((x = q('[data-qs-open]'))) { QS.open = QS.open === x.dataset.qsOpen ? '' : x.dataset.qsOpen; QS.item = null; qaRender(); return qsLoad(); }
    if ((x = q('[data-qs-run]'))) { const w = x.dataset.qsRun === '1'; if (w && !confirm('Run including WRITE steps? This creates test data on the chosen account (e.g. a live test page) and then runs the cleanup steps (unpublish / delete).')) return; await qaJson('/api/qa/support/run', 'POST', { id: QS.open, allowWrites: w }); toast('Running the tests - progress above'); return qaLoad(); }
    if ((x = q('[data-qs-del]'))) { if (!confirm('Delete this question and its runs?')) return; await qaJson(`/api/qa/support?id=${encodeURIComponent(x.dataset.qsDel)}`, 'DELETE'); QS.open = ''; return qsLoad(); }
    if (q('[data-qs-reply]')) { setPref('ff-qa-reporter', $('qsReporter').value); await qaJson('/api/qa/support/reply', 'POST', { id: QS.open, notes: $('qsNotes').value, reporter: $('qsReporter').value, customer: { name: $('qsRCust').value.trim(), plan: $('qsRPlan').value.trim() } }); toast('Writing the reply - progress above'); return qaLoad(); }
    if (q('[data-qs-copy]')) { await navigator.clipboard.writeText($('qsOut').textContent); toast('Reply copied'); }
  } catch (err) { toast(`QA Lab: ${err.message}`); }
});
