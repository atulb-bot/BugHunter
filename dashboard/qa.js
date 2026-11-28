/* ============================================================ QA LAB (bug sheets -> test cases -> runs -> report)
   Pages: qa (bugs + upload), qacases (test cases), qasuites (suites), qareport (report + product knowledge).
   Server: /api/qa/* (dashboard/qa-server.js); logic: agent/qa/*.mts. Uses app.js helpers: $, esc, api, toast, setView, pref. */
const QA = { state: null, loading: false, selBugs: new Set(), selCases: new Set(), openBug: '', openCase: '', f: { q: '', bug: '', module: '', status: '', readiness: '', type: '' }, uploads: [] };
const QA_READY_CLS = { Ready: 'ok', 'Needs Test Data': 'warn', 'Needs Credentials': 'warn', 'Needs Configuration': 'warn', 'Needs Selector Discovery': 'info', 'Needs Human Review': 'warn', 'Manual Only': 'muted', Blocked: 'bad' };
const QA_RES_CLS = { passed: 'ok', failed: 'bad', stopped: 'warn', running: 'info' };
const qaBug = (id) => (QA.state ? QA.state.bugs.find((b) => b.id === id) : null);
const qaCasesOf = (bugId) => (QA.state ? QA.state.cases.filter((c) => c.bugId === bugId) : []);
const qaJson = async (p, method = 'POST', body) => { const r = await api(p, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`); return d; };

async function qaLoad() {
  if (API === null) return;
  QA.loading = true;
  try { QA.state = await (await api('/api/qa/state')).json(); } catch (e) { toast(`QA Lab: ${e.message}`); }
  QA.loading = false;
  qaRender();
}
function qaRender() {
  const box = $('qaView'); if (!box) return;
  if (API === null) { box.innerHTML = '<section class="glass panel"><h3>QA Lab</h3><p class="muted">Start the dashboard server (npm run dashboard).</p></section>'; return; }
  if (!QA.state) { box.innerHTML = '<section class="glass panel"><p class="muted">Loading…</p></section>'; if (!QA.loading) qaLoad(); return; }
  const keep = document.activeElement && document.activeElement.id; const caret = keep && document.activeElement.selectionStart;
  box.innerHTML = qaJobsHtml() + (view === 'qa' ? qaBugsPage() : view === 'qacases' ? qaCasesPage() : view === 'qasuites' ? qaSuitesPage() : view === 'qasupport' ? qaSupportPage() : qaReportPage());
  if (keep && $(keep)) { $(keep).focus(); try { $(keep).setSelectionRange(caret, caret); } catch {} }
  if (view === 'qareport') qaLoadReport();
}

/* ---------- background jobs (analyze / generate / automate / discover) ---------- */
function qaJobsHtml() {
  const jobs = (QA.state.jobs || []).filter((j) => j.status === 'running' || Date.now() - j.started < 120000);
  if (!jobs.length) return '';
  return `<div class="qa-jobs">${jobs.map((j) => `<div class="qa-job ${esc(j.status)}"><b>${esc({ analyze: 'AI analysis', generate: 'Test cases', automate: 'Automating', discover: 'Discovering the app', mcp: 'MCP connection check', support: 'Customer question', toolsuite: 'MCP tool test suite' }[j.kind] || j.kind)}</b>
    <span class="qa-bar"><i style="width:${j.total ? Math.min(100, Math.round((j.done / j.total) * 100)) : 0}%"></i></span><small>${esc(j.status === 'running' ? `${j.done}/${j.total} · ${j.note || ''}` : j.status === 'done' ? `done${j.result && j.result.errors && j.result.errors.length ? ` · ${j.result.errors.length} problem(s): ${j.result.errors[0]}` : ''}` : `failed: ${j.error || ''}`)}</small></div>`).join('')}</div>`;
}
window.onQaEvent = (d) => {
  if (d.job && QA.state) { const i = QA.state.jobs.findIndex((j) => j.kind === d.job.kind); if (i >= 0) QA.state.jobs[i] = d.job; else QA.state.jobs.push(d.job);
    const el = document.querySelector('.qa-jobs'); if (view.startsWith('qa')) { if (el) el.outerHTML = qaJobsHtml() || '<span></span>'; else qaRender(); } }
  if (d.changed) { clearTimeout(window.onQaEvent.t); window.onQaEvent.t = setTimeout(() => { if (view.startsWith('qa')) qaLoad(); else QA.state = null; }, 400); }
  if (d.job && d.job.status !== 'running' && view === 'qasupport' && typeof qsLoad === 'function') qsLoad(); // a plan / run / reply / check finished
  if (d.caseRun) toast(`QA ${d.caseRun.caseId}: run ${d.caseRun.status}`);
};

/* ---------- page 1: upload + bugs ---------- */
function qaBugsPage() {
  const s = QA.state, bugs = s.bugs;
  const ups = s.uploads.slice().reverse();
  const sel = QA.selBugs.size;
  return `<section class="glass panel qa-drop" id="qaDrop" tabindex="0" role="button" aria-label="Upload bug sheets">
      <div><b>Drop bug sheets here</b> or <label class="btn sm go qa-pick">choose files<input type="file" id="qaFiles" multiple hidden accept=".xlsx,.xls,.csv,.tsv,.json,.txt,.log,.md,.docx,.pdf,.png,.jpg,.jpeg,.webp,.gif"></label></div>
      <small>Excel (every sheet), CSV, JSON, Word, PDF, text / logs, screenshots · up to 15 MB each · the content is checked, never run</small>
      ${QA.uploads.length ? `<ul class="qa-upl">${QA.uploads.map((u) => `<li class="${esc(u.state)}">${esc(u.name)} <small>${esc(u.note)}</small></li>`).join('')}</ul>` : ''}</section>
    ${ups.length ? `<section class="glass panel"><h3>Uploaded files <small class="muted">${ups.length}</small></h3><table class="cases qa-t"><thead><tr><th>File</th><th>Bugs</th><th>Sheets / tables</th><th>Warnings</th><th></th></tr></thead><tbody>
      ${ups.map((u) => `<tr><td><b>${esc(u.name)}</b><br><small>${esc(u.kind)} · ${Math.max(1, Math.round(u.size / 1024))} KB · ${esc(new Date(u.at).toLocaleString('en-GB'))}</small></td>
        <td>${u.status === 'failed' ? `<span class="qa-b bad">failed</span><br><small>${esc(u.error || '')}</small>` : u.bugs}</td>
        <td>${(u.sheets || []).map((x) => `<div><small>${esc(x.name)}: <b>${x.bugs}</b> bug(s) of ${x.rows} rows${x.tables > 1 ? ` · ${x.tables} tables` : ''}${x.hiddenRows ? ` · ${x.hiddenRows} hidden` : ''}</small></div>`).join('') || '<small>-</small>'}${(u.images || []).length ? `<small>${u.images.length} image(s)</small>` : ''}</td>
        <td>${(u.warnings || []).length ? `<details><summary>${u.warnings.length}</summary><ul class="qa-w">${u.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></details>` : '<small>none</small>'}</td>
        <td><button class="btn sm" type="button" data-qa-delup="${esc(u.id)}" title="Removes the file, its bugs and their test cases">Delete</button></td></tr>`).join('')}</tbody></table></section>` : ''}
    <section class="glass panel"><div class="qa-bar-h"><h3>Bugs <small class="muted">${bugs.length}${sel ? ` · ${sel} selected` : ''}</small></h3>
      <span class="qa-acts"><button class="btn sm go" type="button" data-qa-do="analyze" ${bugs.length ? '' : 'disabled'}>🔎 AI analysis ${sel ? 'of selected' : 'of all'}</button>
        <button class="btn sm go" type="button" data-qa-do="generate" ${bugs.length ? '' : 'disabled'}>🧪 Write test cases ${sel ? 'for selected' : 'for all'}</button>
        <label class="qa-env">Account <select id="qaEnv">${['test', 'user', 'whitelabel'].map((x) => `<option value="${x}" ${pref('ff-qa-env', 'test') === x ? 'selected' : ''}>${{ test: 'Test account', user: 'My account', whitelabel: 'White label' }[x]}</option>`).join('')}</select></label></span></div>
      ${bugs.length ? `<table class="cases qa-t"><thead><tr><th><input type="checkbox" id="qaAllBugs" ${sel && sel === bugs.length ? 'checked' : ''} aria-label="Select all bugs"></th><th>Bug</th><th>Module</th><th>Risk</th><th>Source</th><th>Analysis</th><th>Cases</th></tr></thead><tbody>
        ${bugs.map((b) => { const n = qaCasesOf(b.id).length; return `<tr class="qa-row ${QA.openBug === b.id ? 'open' : ''}" data-qa-bug="${esc(b.id)}"><td><input type="checkbox" data-qa-selbug="${esc(b.id)}" ${QA.selBugs.has(b.id) ? 'checked' : ''} aria-label="Select ${esc(b.sourceId || b.id)}"></td>
          <td><b>${esc(b.sourceId || b.id)}</b> ${esc(b.title)}${b.duplicates.length ? ` <span class="qa-b warn" title="Looks like the same bug as ${esc(b.duplicates.map((d) => (qaBug(d) || {}).sourceId || d).join(', '))} - review it">duplicate?</span>` : ''}${(b.warnings || []).length ? ` <span class="qa-b muted" title="${esc(b.warnings.join(' | '))}">!</span>` : ''}</td>
          <td>${esc(b.module || '-')}</td><td>${b.risk ? `<span class="qa-b ${b.risk === 'critical' || b.risk === 'high' ? 'bad' : b.risk === 'medium' ? 'warn' : 'muted'}">${esc(b.risk)}</span>` : '-'}</td>
          <td><small>${esc(b.source.sheet || b.source.file)}${b.source.row ? ` · row ${b.source.row}` : ''}${b.source.page ? ` · page ${b.source.page}` : ''}</small></td>
          <td><small>${b.analysed ? (b.analysisModel === 'rules' ? 'rules only' : '✓ AI') : '—'}</small></td><td>${n || '-'}</td></tr>${QA.openBug === b.id ? `<tr class="qa-detail"><td colspan="7" id="qaBugDetail">Loading…</td></tr>` : ''}`; }).join('')}</tbody></table>`
      : '<div class="empty-next"><b>No bugs yet</b><span>Upload a bug sheet above. Try the demo: qa-demo/sample-bug-sheet.xlsx (synthetic bugs).</span></div>'}</section>`;
}
async function qaBugDetail(id) {
  const el = $('qaBugDetail'); if (!el) return;
  let b; try { b = await (await api(`/api/qa/bug?id=${encodeURIComponent(id)}`)).json(); } catch { el.textContent = 'Could not load'; return; }
  const a = b.analysis, f = (l, v) => (v ? `<div class="qa-f"><span>${esc(l)}</span><div>${esc(v).replace(/\n/g, '<br>')}</div></div>` : '');
  const cases = qaCasesOf(id);
  el.innerHTML = `<div class="qa-dgrid"><div>
      ${f('Title', b.title)}${f('Description', b.description)}${f('Steps', b.steps)}${f('Expected', b.expected)}${f('Actual', b.actual)}${f('Severity / priority', [b.severity, b.priority].filter(Boolean).join(' / '))}${f('Status', b.status)}${f('Environment', b.environment)}${f('URL', b.url)}${f('Browser', b.browser)}${f('Comments', b.comments)}
      ${Object.entries(b.extra || {}).map(([k, v]) => f(k, v)).join('')}${b.links.length ? f('Links', b.links.join('\n')) : ''}
      ${f('Source', `${b.source.file}${b.source.sheet ? ` / ${b.source.sheet}` : ''}${b.source.table ? ` / table ${b.source.table}` : ''}${b.source.row ? ` / row ${b.source.row}` : ''}${b.source.page ? ` / page ${b.source.page}` : ''}`)}
      ${b.images.length ? `<div class="qa-imgs">${b.images.map((n) => `<a href="${API}/api/qa/file?upload=${encodeURIComponent(b.uploadId)}&name=${encodeURIComponent(n)}" target="_blank" rel="noopener"><img src="${API}/api/qa/file?upload=${encodeURIComponent(b.uploadId)}&name=${encodeURIComponent(n)}" alt="Attachment ${esc(n)}"></a>`).join('')}</div>` : ''}</div>
    <div>${a ? `<h4>Analysis <small class="muted">${esc(a.model === 'rules' ? 'rules only (no model)' : a.model)}</small></h4>${f('Module / feature', `${a.module}${a.feature && a.feature !== a.module ? ` / ${a.feature}` : ''}`)}${f('User journey', a.journey)}${f('Risk', a.risk)}
      ${f(`Root-cause hypothesis (${a.confidence} confidence)`, a.rootCause)}${f('Impact', a.impact)}${f('Related modules', a.relatedModules.join(', '))}${f('Preconditions', a.preconditions.join('\n'))}
      ${a.missing.length ? `<div class="qa-f"><span>Missing information</span><div class="qa-miss">${a.missing.map((m) => `<span class="qa-b warn">${esc(m)}</span>`).join(' ')}</div></div>` : ''}${f('Test strategy', a.strategy)}${f('Automation', a.automation)}${f('Evidence needed', a.evidence.join('\n'))}${f('Existing flows that touch it', a.relatedFlows.join(', '))}`
      : '<p class="muted">Not analysed yet - press "AI analysis".</p>'}
      ${(b.duplicates || []).length ? f('Possible duplicates (review - nothing is merged)', b.duplicates.map((d) => `${(qaBug(d) || {}).sourceId || d}: ${(qaBug(d) || {}).title || ''}`).join('\n')) : ''}
      ${(b.related || []).length ? f('Related', b.related.slice(0, 6).map((d) => `${(qaBug(d) || {}).sourceId || d}: ${(qaBug(d) || {}).title || ''}`).join('\n')) : ''}
      <div class="qa-acts"><button class="btn sm go" type="button" data-qa-gen1="${esc(b.id)}">🧪 Write test cases</button><button class="btn sm" type="button" data-qa-cases="${esc(b.id)}">${cases.length} test case(s) →</button>
        <button class="btn sm" type="button" data-qa-regr="${esc(b.id)}">Regression suite</button><button class="btn sm" type="button" data-qa-ask="${esc(b.id)}">Ask BugHunter</button><button class="btn sm" type="button" data-qa-delbug="${esc(b.id)}">Delete</button></div></div></div>`;
}

/* ---------- page 2: test cases ---------- */
function qaFiltered() {
  const f = QA.f, q = f.q.toLowerCase();
  return QA.state.cases.filter((c) => (!f.bug || c.bugId === f.bug) && (!f.module || c.module === f.module) && (!f.status || c.status === f.status) && (!f.readiness || c.readiness === f.readiness) && (!f.type || c.type === f.type)
    && (!q || `${c.id} ${c.title} ${c.objective} ${c.tags.join(' ')}`.toLowerCase().includes(q)));
}
function qaCasesPage() {
  const s = QA.state, list = qaFiltered(), f = QA.f, sel = [...QA.selCases].filter((id) => s.cases.some((c) => c.id === id));
  const opt = (vals, cur, all) => `<option value="">${all}</option>${[...new Set(vals)].filter(Boolean).sort().map((v) => `<option ${v === cur ? 'selected' : ''} value="${esc(v)}">${esc(v)}</option>`).join('')}`;
  const counts = (k) => s.cases.reduce((m, c) => ((m[c[k]] = (m[c[k]] || 0) + 1), m), {});
  const st = counts('status'), rd = counts('readiness');
  return `<section class="glass panel"><div class="qa-kpis">${[['Test cases', s.cases.length], ['Approved', st.approved || 0], ['Draft', st.draft || 0], ['Rejected', st.rejected || 0], ['Ready to run', rd.Ready || 0], ['Need work', s.cases.length - (rd.Ready || 0) - (rd['Manual Only'] || 0)], ['Passed', s.cases.filter((c) => c.result === 'passed').length], ['Failed', s.cases.filter((c) => c.result === 'failed').length]].map(([l, v]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>
    <div class="qa-filters"><input class="search" id="qaQ" type="search" placeholder="Search test cases" value="${esc(f.q)}" aria-label="Search test cases">
      <select data-qa-f="bug" aria-label="Bug"><option value="">All bugs</option>${s.bugs.map((b) => `<option value="${esc(b.id)}" ${f.bug === b.id ? 'selected' : ''}>${esc((b.sourceId || b.id) + ' ' + b.title).slice(0, 60)}</option>`).join('')}</select>
      <select data-qa-f="module" aria-label="Module">${opt(s.cases.map((c) => c.module), f.module, 'All modules')}</select><select data-qa-f="status" aria-label="Status">${opt(['draft', 'approved', 'rejected'], f.status, 'Any status')}</select>
      <select data-qa-f="readiness" aria-label="Readiness">${opt(s.cases.map((c) => c.readiness), f.readiness, 'Any readiness')}</select><select data-qa-f="type" aria-label="Type">${opt(s.cases.map((c) => c.type), f.type, 'All types')}</select></div>
    <div class="qa-acts">${sel.length ? `<b>${sel.length} selected:</b>` : '<small class="muted">Tick test cases to approve, reject, run or put in a suite.</small>'}
      <button class="btn sm go" type="button" data-qa-bulk="approved" ${sel.length ? '' : 'disabled'}>✓ Approve</button><button class="btn sm" type="button" data-qa-bulk="rejected" ${sel.length ? '' : 'disabled'}>✕ Reject</button>
      <button class="btn sm go" type="button" data-qa-run ${sel.length ? '' : 'disabled'} title="Runs the approved + Ready ones through the normal queue">▶ Run approved</button><button class="btn sm" type="button" data-qa-tosuite ${sel.length ? '' : 'disabled'}>+ Suite</button>
      <button class="btn sm" type="button" data-qa-newcase>+ Add a test case</button><button class="btn sm" type="button" data-qa-refresh title="Recheck readiness (after Settings or tests changed)">↻ Readiness</button></div></section>
    <section class="glass panel">${list.length ? `<table class="cases qa-t"><thead><tr><th><input type="checkbox" id="qaAllCases" aria-label="Select all shown"></th><th>Test case</th><th>Bug</th><th>Type</th><th>Readiness</th><th>Automation</th><th>Status</th><th>Last result</th></tr></thead><tbody>
      ${list.map((c) => { const b = qaBug(c.bugId) || {}; return `<tr class="qa-row ${QA.openCase === c.id ? 'open' : ''}" data-qa-case="${esc(c.id)}"><td><input type="checkbox" data-qa-selcase="${esc(c.id)}" ${QA.selCases.has(c.id) ? 'checked' : ''} aria-label="Select ${esc(c.id)}"></td>
        <td><b>${esc(c.title)}</b><br><small>${esc(c.id)} · ${esc(c.priority)} · ${c.steps.length} step(s)${(c.reviewNotes || []).length ? ` · <span title="${esc(c.reviewNotes.join(' | '))}">review: ${c.reviewNotes.length} note(s)</span>` : ''}</small></td>
        <td><small>${esc(b.sourceId || c.bugId)}</small></td><td><small>${esc(c.type)}</small></td>
        <td><span class="qa-b ${QA_READY_CLS[c.readiness] || ''}" title="${esc(c.readinessWhy)}">${esc(c.readiness)}</span></td>
        <td><small>${c.mapping.kind === 'flow' ? `flow <code>${esc(c.mapping.script)}</code>` : c.mapping.kind === 'generated' ? `generated <code>${esc(c.mapping.file)}</code>` : 'none yet'}</small></td>
        <td><span class="qa-b ${c.status === 'approved' ? 'ok' : c.status === 'rejected' ? 'bad' : 'muted'}">${esc(c.status)}</span></td>
        <td>${c.result && c.result !== 'not run' ? `<span class="qa-b ${QA_RES_CLS[c.result] || ''}">${esc(c.result)}</span>` : '<small class="muted">not run</small>'}</td></tr>
        ${QA.openCase === c.id ? `<tr class="qa-detail"><td colspan="8">${qaCaseEditor(c)}</td></tr>` : ''}`; }).join('')}</tbody></table>`
      : `<div class="empty-next"><b>No test cases${s.cases.length ? ' match these filters' : ' yet'}</b><span>On the Bugs page: select bugs and press "Write test cases".</span><span class="en-btns"><button class="btn sm go" type="button" data-goto-view="qa">Go to Bugs</button></span></div>`}</section>`;
}
function qaCaseEditor(c) {
  const flows = (typeof scripts !== 'undefined' ? scripts : []).map((x) => x.name).filter((n) => !/^(gen|agent|qa|dashboard):|^__/.test(n));
  return `<div class="qa-edit" data-qa-edit="${esc(c.id)}">
    <div class="qa-erow"><label>Title<input class="search" data-k="title" value="${esc(c.title)}"></label><label>Type<input class="search" data-k="type" value="${esc(c.type)}"></label><label>Priority<input class="search" data-k="priority" value="${esc(c.priority)}"></label>
      <label>Account<select data-k="environment">${['test', 'user', 'whitelabel'].map((e) => `<option ${c.environment === e ? 'selected' : ''}>${e}</option>`).join('')}</select></label></div>
    <label>Objective<textarea data-k="objective" rows="2">${esc(c.objective)}</textarea></label>
    <div class="qa-erow"><label>Preconditions (one per line)<textarea data-k="preconditions" rows="3">${esc(c.preconditions.join('\n'))}</textarea></label><label>Test data<textarea data-k="testData" rows="3">${esc(c.testData)}</textarea></label></div>
    <div class="qa-steps"><b>Steps</b>${c.steps.map((s, i) => `<div class="qa-step"><span>${i + 1}</span><textarea data-step="${i}" data-sk="action" rows="2" aria-label="Step ${i + 1} action">${esc(s.action)}</textarea><textarea data-step="${i}" data-sk="expected" rows="2" aria-label="Step ${i + 1} expected">${esc(s.expected)}</textarea><button class="btn sm" type="button" data-qa-delstep="${i}" aria-label="Remove step ${i + 1}">✕</button></div>`).join('')}
      <button class="btn sm" type="button" data-qa-addstep>+ Step</button></div>
    <label>Final expected result<textarea data-k="finalExpected" rows="2">${esc(c.finalExpected)}</textarea></label>
    <div class="qa-erow"><label>Automation<select data-k="mapkind"><option value="none" ${c.mapping.kind === 'none' ? 'selected' : ''}>none yet</option><option value="flow" ${c.mapping.kind === 'flow' ? 'selected' : ''}>an existing flow</option>${c.mapping.kind === 'generated' ? `<option value="generated" selected>generated: ${esc(c.mapping.file)}</option>` : ''}</select></label>
      <label>Flow<select data-k="flow"><option value="">-</option>${flows.map((n) => `<option ${c.mapping.script === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label>Flow values (JSON)<input class="search" data-k="fields" value="${esc(JSON.stringify(c.mapping.fields || {}))}"></label></div>
    <p class="qa-why"><span class="qa-b ${QA_READY_CLS[c.readiness] || ''}">${esc(c.readiness)}</span> ${esc(c.readinessWhy)}${c.mapping.note ? ` · ${esc(c.mapping.note)}` : ''}</p>
    ${c.reasoning ? `<p class="muted"><b>Why this test:</b> ${esc(c.reasoning)}</p>` : ''}${c.runs.length ? `<p class="muted">Runs: ${c.runs.map((r) => `<button class="btn sm" type="button" data-watch="${esc(r.id)}">${esc(r.id)}</button>`).join(' ')}</p>` : ''}
    <div class="qa-acts"><button class="btn sm go" type="button" data-qa-save="${esc(c.id)}">Save</button><button class="btn sm go" type="button" data-qa-st="approved">✓ Approve</button><button class="btn sm" type="button" data-qa-st="rejected">✕ Reject</button>
      <button class="btn sm" type="button" data-qa-auto="${esc(c.id)}" title="Explores the app if needed and writes a Playwright test for this case (generated/), with automatic checks">🤖 Automate</button>
      <button class="btn sm go" type="button" data-qa-run1="${esc(c.id)}" ${c.status === 'approved' && c.readiness === 'Ready' ? '' : 'disabled title="Approve it and make it Ready first"'}>▶ Run</button><button class="btn sm" type="button" data-qa-delcase="${esc(c.id)}">Delete</button></div></div>`;
}
function qaReadEditor(id) {
  const ed = document.querySelector(`[data-qa-edit="${CSS.escape(id)}"]`); if (!ed) return null;
  const v = (k) => (ed.querySelector(`[data-k="${k}"]`) || {}).value || '';
  const steps = []; ed.querySelectorAll('[data-sk="action"]').forEach((a) => { const i = a.dataset.step; steps.push({ action: a.value, expected: (ed.querySelector(`[data-step="${i}"][data-sk="expected"]`) || {}).value || '' }); });
  let fields = {}; try { fields = JSON.parse(v('fields') || '{}'); } catch { toast('Flow values must be JSON, e.g. {"projectName":"QA ..."}'); return null; }
  const kind = v('mapkind'), c = QA.state.cases.find((x) => x.id === id);
  return { title: v('title'), type: v('type'), priority: v('priority'), environment: v('environment'), objective: v('objective'), testData: v('testData'), finalExpected: v('finalExpected'),
    preconditions: v('preconditions').split('\n').map((x) => x.trim()).filter(Boolean), steps,
    mapping: kind === 'flow' ? { kind: 'flow', script: v('flow'), fields } : kind === 'generated' ? { kind: 'generated', file: c.mapping.file, fields } : { kind: 'none', fields } };
}

/* ---------- page 3: suites ---------- */
function qaSuitesPage() {
  const s = QA.state, approved = s.cases.filter((c) => c.status === 'approved');
  const quick = [['smoke', 'Smoke', approved.filter((c) => c.priority === 'P1' || c.type === 'reproduction')], ['critical', 'Critical workflows', approved.filter((c) => c.risk === 'high' || c.risk === 'critical' || c.type === 'workflow')], ['full', 'Full regression', approved]];
  return `<section class="glass panel"><h3>Quick suites <small class="muted">from the approved test cases</small></h3><div class="qa-quick">${quick.map(([k, n, l]) => `<div><b>${esc(n)}</b><span>${l.length} case(s) · ${l.filter((c) => c.readiness === 'Ready').length} ready</span><button class="btn sm" type="button" data-qa-quick="${k}" ${l.length ? '' : 'disabled'}>Save as suite</button></div>`).join('')}</div></section>
    <section class="glass panel"><h3>Saved suites <small class="muted">${s.suites.length}</small></h3>${s.suites.length ? `<table class="cases qa-t"><thead><tr><th>Suite</th><th>Kind</th><th>Cases</th><th>Ready</th><th>Last results</th><th></th></tr></thead><tbody>
      ${s.suites.map((su) => { const cs = su.caseIds.map((id) => s.cases.find((c) => c.id === id)).filter(Boolean); const res = cs.reduce((m, c) => ((m[c.result || 'not run'] = (m[c.result || 'not run'] || 0) + 1), m), {});
        return `<tr><td><b>${esc(su.name)}</b>${su.note ? `<br><small>${esc(su.note)}</small>` : ''}</td><td>${esc(su.kind)}</td><td>${cs.length}</td><td>${cs.filter((c) => c.status === 'approved' && c.readiness === 'Ready').length}</td>
        <td><small>${Object.entries(res).map(([k, v]) => `${esc(k)} ${v}`).join(' · ') || '-'}</small></td><td class="qa-acts"><button class="btn sm go" type="button" data-qa-runsuite="${esc(su.id)}">▶ Run</button><button class="btn sm" type="button" data-qa-showsuite="${esc(su.id)}">Cases</button><button class="btn sm" type="button" data-qa-delsuite="${esc(su.id)}">Delete</button></td></tr>`; }).join('')}</tbody></table>`
      : '<p class="muted">No suites yet: save a quick suite above, tick test cases and press "+ Suite", or press "Regression suite" on a bug.</p>'}</section>`;
}

/* ---------- page 4: report + product knowledge ---------- */
function qaReportPage() {
  const k = QA.state.knowledge;
  return `<section class="glass panel"><div class="qa-bar-h"><h3>QA report</h3><span class="qa-acts">
      <a class="btn sm go" href="${API}/api/qa/report?format=xlsx" download>Excel</a><a class="btn sm" href="${API}/api/qa/report?format=csv" download>CSV</a><a class="btn sm" href="${API}/api/qa/report?format=json&download=1" download>JSON</a>
      <a class="btn sm" href="${API}/api/qa/report?format=html" target="_blank" rel="noopener" title="Opens the printable report - use the browser's Print -> Save as PDF">Printable / PDF</a></span></div>
    <div id="qaRep"><p class="muted">Loading…</p></div><p class="muted"><small>Results come only from real runs of the test cases; a case that never ran is "not run".</small></p></section>
    <section class="glass panel" id="qaLearn"><p class="muted">Loading what BugHunter learned…</p></section>
    <section class="glass panel"><div class="qa-bar-h"><h3>Product knowledge <small class="muted">${k ? `${k.modules.length} modules · ${esc(k.app)} · checked ${esc(new Date(k.verifiedAt).toLocaleString('en-GB'))}` : 'not discovered yet'}</small></h3>
      <span class="qa-acts"><label class="qa-env">Account <select id="qaDiscProfile"><option value="test">Test account</option><option value="user">My account</option><option value="whitelabel">White label</option></select></label>
      <button class="btn sm go" type="button" data-qa-discover title="Read-only: follows the app's links and tabs, never saves / creates / deletes / pays (about 10 minutes)">🧭 Discover the app</button></span></div>
      ${k ? `<table class="cases qa-t"><thead><tr><th>Module</th><th>Routes</th><th>Screens</th><th>Coverage by existing flows</th></tr></thead><tbody>${k.modules.map((m) => `<tr><td><b>${esc(m.name)}</b>${m.notes.length ? `<br><small>${esc(m.notes.join(' · '))}</small>` : ''}</td><td>${m.routes}</td><td>${m.screens}</td>
        <td><span class="qa-b ${m.coverage === 'covered' ? 'ok' : m.coverage === 'partial' ? 'warn' : 'bad'}">${esc(m.coverage)}</span> <small>${esc(m.flows.slice(0, 6).join(', '))}${m.flows.length > 6 ? ` +${m.flows.length - 6}` : ''}</small></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Press "Discover the app": BugHunter logs in (read-only) and maps the modules, routes and screens, and which existing flows cover them. Bug analysis and test cases then use it.</p>'}</section>`;
}
/** "What BugHunter learned from you" (agent/qa/learn.mts): the learned profile, and its settings */
async function qaLoadLearn() {
  const el = $('qaLearn'); if (!el) return;
  let d; try { d = await (await api('/api/qa/learn')).json(); } catch (e) { el.innerHTML = `<p class="muted">Could not load: ${esc(e.message)}</p>`; return; }
  const l = d.learned, s = d.settings;
  el.innerHTML = `<div class="qa-bar-h"><h3>What BugHunter learned from you <small class="muted">${l ? `updated ${esc(new Date(l.builtAt).toLocaleString('en-GB'))}` : 'nothing yet'}</small></h3>
      <span class="qa-acts"><label class="qa-env"><input type="checkbox" id="qlOn" ${s.enabled ? 'checked' : ''}> Learn and use it</label>
      <label class="qa-env">Re-discover the app every <input class="search" id="qlDays" type="number" min="0" max="60" value="${esc(s.autoKnowledgeDays)}" style="width:64px"> days (0 = never)</label>
      <button class="btn sm go" type="button" data-ql-save>Save</button><button class="btn sm" type="button" data-ql-rebuild>↻ Rebuild now</button></span></div>
    <p class="muted"><small>Learned from your own work - test cases you approve, edit or reject, the options you pick in BugHunter, your runs, your bug sheets and the product map - and added to every AI step (test cases, analysis, plans, chats). It updates by itself after you approve / edit cases and after runs. (No AI model is re-trained; this profile is how it adapts to you.)</small></p>
    ${l ? `<div class="qa-kpis">${[['Approved cases', l.counts.approved], ['Edited by you', l.counts.edited], ['Rejected', l.counts.rejected], ['BugHunter chats', l.counts.chats], ['Runs', l.counts.runs], ['Bugs', l.counts.bugs]].map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>
      ${l.text ? `<pre class="qs-out">${esc(l.text.replace(/^LEARNED FROM THIS TESTER'S WORK[^\n]*\n/, ''))}</pre>` : '<p class="muted">Not enough data yet - approve or reject a few test cases, pick options in BugHunter, run some flows.</p>'}
      ${l.examples.length ? `<details><summary>${l.examples.length} approved test case(s) it imitates</summary><pre class="qs-out">${esc(l.examples.map((x) => JSON.stringify(JSON.parse(x), null, 1)).join('\n\n'))}</pre></details>` : ''}` : ''}`;
}
document.addEventListener('click', async (e) => {
  if (view !== 'qareport') return; const save = e.target.closest('[data-ql-save]'), rb = e.target.closest('[data-ql-rebuild]'); if (!save && !rb) return;
  try { await qaJson('/api/qa/learn', 'POST', save ? { enabled: $('qlOn').checked, autoKnowledgeDays: $('qlDays').value, rebuild: true } : { rebuild: true }); toast(save ? 'Saved' : 'Rebuilt from your latest work'); qaLoadLearn(); } catch (err) { toast(`QA Lab: ${err.message}`); }
});
async function qaLoadReport() {
  qaLoadLearn();
  const el = $('qaRep'); if (!el) return;
  try {
    const r = await (await api('/api/qa/report?format=json')).json(), s = r.summary;
    el.innerHTML = `<div class="qa-kpis">${[['Bugs', s.bugs], ['AI-analysed', s.analysed], ['Test cases', s.testCases], ['Approved', s.approved], ['Automated', s.automated], ['Executed', s.executed], ['Passed', s.passed], ['Failed', s.failed], ['Blocked', s.blocked], ['Not run', s.notRun], ['Bug coverage', `${s.bugCoverage}%`], ['Automation coverage', `${s.automationCoverage}%`]].map(([l, v]) => `<div><b>${esc(v)}</b><span>${l}</span></div>`).join('')}</div>
      ${r.keyFindings.length ? `<h4>Key findings</h4><ul>${r.keyFindings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${r.coverage.length ? `<h4>By module</h4><table class="cases qa-t"><thead><tr><th>Module</th><th>Bugs</th><th>Cases</th><th>Approved</th><th>Automated</th><th>Passed</th><th>Failed</th><th>Existing flows</th></tr></thead><tbody>${r.coverage.map((m) => `<tr><td>${esc(m.module)}</td><td>${m.bugs}</td><td>${m.cases}</td><td>${m.approved}</td><td>${m.automated}</td><td>${m.passed}</td><td>${m.failed}</td><td>${m.flows}</td></tr>`).join('')}</tbody></table>` : ''}`;
  } catch (e) { el.textContent = `Could not build the report: ${e.message}`; }
}

/* ---------- uploads ---------- */
async function qaUploadFiles(files) {
  for (const file of files) {
    const item = { name: file.name, state: 'busy', note: 'reading…' }; QA.uploads.push(item); qaRender();
    if (file.size > 15 * 1024 * 1024) { item.state = 'bad'; item.note = 'over 15 MB'; qaRender(); continue; }
    try {
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(new Error('could not read the file')); r.readAsDataURL(file); });
      item.note = 'extracting…'; qaRender();
      const r = await api('/api/qa/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: file.name, data }) });
      const d = await r.json().catch(() => ({}));
      item.state = r.ok ? 'ok' : 'bad'; item.note = r.ok ? `${d.bugs} bug(s)${(d.warnings || []).length ? ` · ${d.warnings.length} warning(s)` : ''}` : (d.error || `HTTP ${r.status}`);
    } catch (e) { item.state = 'bad'; item.note = e.message; }
    qaRender();
  }
  setTimeout(() => { QA.uploads = QA.uploads.filter((u) => u.state === 'busy'); }, 15000);
  await qaLoad();
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'qaFiles') { qaUploadFiles([...e.target.files]); e.target.value = ''; return; }
  if (e.target.id === 'qaEnv') { setPref('ff-qa-env', e.target.value); return; }
  if (e.target.id === 'qaAllBugs') { QA.selBugs = e.target.checked ? new Set(QA.state.bugs.map((b) => b.id)) : new Set(); qaRender(); return; }
  if (e.target.id === 'qaAllCases') { const ids = qaFiltered().map((c) => c.id); ids.forEach((id) => (e.target.checked ? QA.selCases.add(id) : QA.selCases.delete(id))); qaRender(); return; }
  const sb = e.target.dataset && e.target.dataset.qaSelbug; if (sb) { e.target.checked ? QA.selBugs.add(sb) : QA.selBugs.delete(sb); qaRender(); return; }
  const sc = e.target.dataset && e.target.dataset.qaSelcase; if (sc) { e.target.checked ? QA.selCases.add(sc) : QA.selCases.delete(sc); qaRender(); return; }
  const fk = e.target.dataset && e.target.dataset.qaF; if (fk) { QA.f[fk] = e.target.value; qaRender(); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'qaQ') { QA.f.q = e.target.value; clearTimeout(QA.qt); QA.qt = setTimeout(qaRender, 250); } });
document.addEventListener('dragover', (e) => { const d = e.target.closest && e.target.closest('#qaDrop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
document.addEventListener('dragleave', (e) => { const d = e.target.closest && e.target.closest('#qaDrop'); if (d) d.classList.remove('over'); });
document.addEventListener('drop', (e) => { const d = e.target.closest && e.target.closest('#qaDrop'); if (!d) return; e.preventDefault(); d.classList.remove('over'); qaUploadFiles([...e.dataTransfer.files]); });

/* ---------- clicks ---------- */
document.addEventListener('click', async (e) => {
  const t = e.target; if (!view || !String(view).startsWith('qa')) return;
  const q = (sel) => t.closest(sel);
  try {
    if (q('[data-qa-selbug],[data-qa-selcase],#qaAllBugs,#qaAllCases,.qa-detail,.qa-edit') && !q('button,a')) return;
    let x;
    if ((x = q('[data-qa-bug]')) && !q('input')) { QA.openBug = QA.openBug === x.dataset.qaBug ? '' : x.dataset.qaBug; qaRender(); if (QA.openBug) qaBugDetail(QA.openBug); return; }
    if ((x = q('[data-qa-case]')) && !q('input')) { QA.openCase = QA.openCase === x.dataset.qaCase ? '' : x.dataset.qaCase; qaRender(); return; }
    if ((x = q('[data-qa-do]'))) {
      const ids = [...QA.selBugs]; const body = ids.length ? { bugIds: ids } : { all: true };
      if (x.dataset.qaDo === 'generate') body.environment = $('qaEnv') ? $('qaEnv').value : 'test';
      await qaJson(`/api/qa/${x.dataset.qaDo}`, 'POST', body); toast(x.dataset.qaDo === 'analyze' ? 'AI analysis started - progress above' : 'Writing test cases - progress above'); return qaLoad();
    }
    if ((x = q('[data-qa-gen1]'))) { await qaJson('/api/qa/generate', 'POST', { bugIds: [x.dataset.qaGen1], environment: $('qaEnv') ? $('qaEnv').value : 'test' }); toast('Writing test cases…'); return qaLoad(); }
    if ((x = q('[data-qa-cases]'))) { QA.f = { ...QA.f, bug: x.dataset.qaCases }; return setView('qacases'); }
    if ((x = q('[data-qa-ask]'))) { const b = qaBug(x.dataset.qaAsk); if (typeof askBugHunter === 'function') askBugHunter(`About bug ${b.sourceId || b.id} "${b.title}" from my bug sheet: which existing flow tests it, and what should I test around it?`); return; }
    if ((x = q('[data-qa-delbug]'))) { if (!confirm('Delete this bug and its test cases?')) return; await qaJson(`/api/qa/bug?id=${encodeURIComponent(x.dataset.qaDelbug)}`, 'DELETE'); QA.openBug = ''; return qaLoad(); }
    if ((x = q('[data-qa-delup]'))) { if (!confirm('Delete this file, its bugs and their test cases?')) return; const d = await qaJson(`/api/qa/upload?id=${encodeURIComponent(x.dataset.qaDelup)}`, 'DELETE'); toast(`Removed (${d.removedBugs} bug(s))`); return qaLoad(); }
    if ((x = q('[data-qa-regr]'))) {
      const b = qaBug(x.dataset.qaRegr), r = await qaJson('/api/qa/regression', 'POST', { bugId: b.id });
      if (!r.caseIds.length) { toast(`No test cases yet for ${b.sourceId || b.id} or its module${r.flows.length ? ` - existing flows that touch it: ${r.flows.join(', ')}` : ''}`); return; }
      await qaJson('/api/qa/suite', 'POST', { name: `Regression: ${b.sourceId || b.id}`, kind: 'bug', caseIds: r.caseIds, note: r.flows.length ? `Also run the flows: ${r.flows.join(', ')}` : '' }); toast(`Suite saved (${r.caseIds.length} case(s))`); return setView('qasuites');
    }
    if ((x = q('[data-qa-bulk]'))) { const d = await qaJson('/api/qa/cases/status', 'POST', { ids: [...QA.selCases], status: x.dataset.qaBulk }); toast(`${d.changed} test case(s) ${x.dataset.qaBulk}`); return qaLoad(); }
    if (q('[data-qa-run]') || (x = q('[data-qa-run1]'))) {
      const ids = x && x.dataset.qaRun1 ? [x.dataset.qaRun1] : [...QA.selCases];
      if (!confirm(`Run ${ids.length} test case(s) on FlexiFunnels? Only approved + Ready ones start (through the normal queue); they create test data / buy with the test card like the flows do.`)) return;
      const d = await qaJson('/api/qa/run', 'POST', { ids });
      toast(`${d.started.length} started / queued${d.skipped.length ? ` · ${d.skipped.length} skipped (${d.skipped[0]})` : ''}`); return qaLoad();
    }
    if (q('[data-qa-tosuite]')) { const name = prompt('Suite name', 'My suite'); if (!name) return; await qaJson('/api/qa/suite', 'POST', { name, kind: 'custom', caseIds: [...QA.selCases] }); toast('Suite saved'); return; }
    if (q('[data-qa-newcase]')) {
      const bugId = QA.f.bug || (QA.state.bugs[0] || {}).id; if (!bugId) { toast('Upload a bug sheet first'); return; }
      const c = await qaJson('/api/qa/case', 'POST', { bugId, title: 'New test case', steps: [{ action: '', expected: '' }] }); QA.openCase = c.id; return qaLoad();
    }
    if (q('[data-qa-refresh]')) { await qaJson('/api/qa/readiness'); toast('Readiness rechecked'); return qaLoad(); }
    if ((x = q('[data-qa-save]'))) { const ch = qaReadEditor(x.dataset.qaSave); if (!ch) return; await qaJson('/api/qa/case', 'PATCH', { id: x.dataset.qaSave, changes: ch }); toast('Saved'); return qaLoad(); }
    if ((x = q('[data-qa-st]'))) { const id = q('[data-qa-edit]').dataset.qaEdit; const ch = qaReadEditor(id); if (!ch) return; await qaJson('/api/qa/case', 'PATCH', { id, changes: { ...ch, status: x.dataset.qaSt } }); toast(`Test case ${x.dataset.qaSt}`); return qaLoad(); }
    if (q('[data-qa-addstep]')) { const id = q('[data-qa-edit]').dataset.qaEdit, ch = qaReadEditor(id); if (!ch) return; ch.steps.push({ action: ' ', expected: '' }); await qaJson('/api/qa/case', 'PATCH', { id, changes: ch }); return qaLoad(); }
    if ((x = q('[data-qa-delstep]'))) { const id = q('[data-qa-edit]').dataset.qaEdit, ch = qaReadEditor(id); if (!ch) return; ch.steps.splice(Number(x.dataset.qaDelstep), 1); await qaJson('/api/qa/case', 'PATCH', { id, changes: ch }); return qaLoad(); }
    if ((x = q('[data-qa-auto]'))) { await qaJson('/api/qa/automate', 'POST', { id: x.dataset.qaAuto }); toast('Writing a Playwright test for this case (a few minutes) - progress above'); return; }
    if ((x = q('[data-qa-delcase]'))) { if (!confirm('Delete this test case?')) return; await qaJson(`/api/qa/case?id=${encodeURIComponent(x.dataset.qaDelcase)}`, 'DELETE'); QA.openCase = ''; return qaLoad(); }
    if ((x = q('[data-qa-quick]'))) { const k = x.dataset.qaQuick, s = QA.state, ap = s.cases.filter((c) => c.status === 'approved');
      const ids = (k === 'smoke' ? ap.filter((c) => c.priority === 'P1' || c.type === 'reproduction') : k === 'critical' ? ap.filter((c) => c.risk === 'high' || c.risk === 'critical' || c.type === 'workflow') : ap).map((c) => c.id);
      await qaJson('/api/qa/suite', 'POST', { name: { smoke: 'Smoke', critical: 'Critical workflows', full: 'Full regression' }[k], kind: k, caseIds: ids }); toast('Suite saved'); return qaLoad(); }
    if ((x = q('[data-qa-runsuite]'))) { const su = QA.state.suites.find((s) => s.id === x.dataset.qaRunsuite); if (!confirm(`Run suite "${su.name}"? Only its approved + Ready test cases start.`)) return; const d = await qaJson('/api/qa/run', 'POST', { ids: su.caseIds }); toast(`${d.started.length} started / queued · ${d.skipped.length} skipped`); return qaLoad(); }
    if ((x = q('[data-qa-showsuite]'))) { const su = QA.state.suites.find((s) => s.id === x.dataset.qaShowsuite); QA.selCases = new Set(su.caseIds); QA.f = { q: '', bug: '', module: '', status: '', readiness: '', type: '' }; toast(`${su.caseIds.length} case(s) of "${su.name}" are selected`); return setView('qacases'); }
    if ((x = q('[data-qa-delsuite]'))) { if (!confirm('Delete this suite? (its test cases stay)')) return; await qaJson(`/api/qa/suite?id=${encodeURIComponent(x.dataset.qaDelsuite)}`, 'DELETE'); return qaLoad(); }
    if (q('[data-qa-discover]')) { await qaJson('/api/qa/discover', 'POST', { profile: $('qaDiscProfile').value }); toast('Discovering the app (read-only, ~10 min) - progress above'); return qaLoad(); }
  } catch (err) { toast(`QA Lab: ${err.message}`); }
});
