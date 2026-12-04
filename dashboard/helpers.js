/* ============================================================ work helpers on the page (admin edition only)
   Server: dashboard/helpers-server.js (/api/helpers/*).
   - Results: "Morning digest" panel (failures grouped by cause and kind, what to do first) + Automation settings
     (daily digest time / email / auto-triage, pre-flight before scheduled runs, auto-resume once, weekly cleanup).
   - Run page: "🛠 Propose fix" on a failed run -> Claude Code (this PC) reads the failure and proposes a fix -> Apply card ->
     a Run card that RESUMES from the stuck step.
   - Report as bug: pre-filled from the run's triage verdict when there is one.
   Uses app.js globals: api, esc, toast, $, view, setView, openRun, viewing, renderResultsView, pref, setPref, API, when. */
(() => {
  'use strict';
  const H = { digest: null, busy: false, settings: null, loaded: false, available: true, node: null, sig: '' };
  const KIND_ORDER = ['app bug', 'flaky selector', 'test data', 'environment', 'unclear', 'stopped'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const kcls = (k) => `k-${String(k).replace(/\s+/g, '-')}`;

  async function load() {
    if (API === null) return;
    H.loaded = true;
    try {
      const r = await api('/api/helpers/digest');
      if (r.status === 404) { H.available = false; return; }
      const d = await r.json(); H.digest = d.digest; H.busy = !!d.busy;
      H.settings = await (await api('/api/helpers/settings')).json();
    } catch { H.available = false; }
    if (view === 'results') renderResultsView();
  }
  window.onDigestEvent = (d) => {
    if (!d) return;
    H.busy = !!d.busy;
    if (d.error) toast(`Digest: ${d.error}`);
    if (!d.busy && !d.error) { toast(`Digest ready${d.mailed ? ` (${d.mailed})` : ''}`); load(); return; }
    if (view === 'results') renderResultsView();
  };

  function digestHtml() {
    const d = H.digest;
    const head = `<div class="ctool"><h3 style="margin:0">Morning digest</h3>
      <span class="muted">${d ? `built ${esc(when(d.at))} · last ${Math.round(d.sinceMs / 3600e3)} h` : 'not built yet'}</span>
      <span style="margin-left:auto"></span>
      <button class="btn sm go" type="button" data-hx="build" ${H.busy ? 'disabled' : ''} title="Groups every failed run by cause; first asks the triage agent about each new cause (can take a few minutes)">${H.busy ? 'Building…' : 'Build digest now'}</button>
      <button class="btn sm" type="button" data-hx="settings" aria-expanded="${H.open ? 'true' : 'false'}">⚙ Automation</button></div>`;
    if (!d) return `<section class="glass panel hx-digest">${head}<p class="muted">The digest is built every morning at ${esc((H.settings && H.settings.digest.time) || '08:00')} (Automation), or press "Build digest now".</p>${settingsHtml()}</section>`;
    const real = d.groups.filter((g) => g.category !== 'stopped');
    const chips = KIND_ORDER.map((k) => { const n = d.groups.filter((g) => g.category === k).reduce((a, g) => a + g.count, 0); const g = d.groups.find((x) => x.category === k); return n ? `<span class="kindchip ${kcls(k)}">${esc(g.label)} · ${n}</span>` : ''; }).join(' ');
    const rows = d.groups.slice(0, 10).map((g) => `<div class="hx-row">
        <span class="kindchip ${kcls(g.category)}">${esc(g.label)}</span><span class="fcount">${g.count}×</span>
        <div class="hx-cause"><b>${esc(g.reason)}</b>${g.newCause ? ' <span class="hx-new">new</span>' : ''}<small>${esc(g.flows.join(', '))}${g.failedStep ? ` · at ${esc(g.failedStep)}` : ''}</small>
          <small class="hx-fix">${g.triaged ? '🔎 ' : ''}${esc(g.fix || g.likely_cause)}</small></div>
        <span class="hx-btns"><button class="btn sm" type="button" data-hx-open="${esc(g.lastId)}">Open latest</button>
          ${g.category === 'app bug' ? `<button class="btn sm" type="button" data-hx-bug="${esc(g.lastId)}">🐞 Report bug</button>` : ''}
          ${g.category === 'flaky selector' ? `<button class="btn sm go" type="button" data-hx-fix="${esc(g.lastId)}">🛠 Propose fix</button>` : ''}</span></div>`).join('');
    return `<section class="glass panel hx-digest">${head}
      <p class="hx-sum"><b>${d.total}</b> runs · <span class="ok">${d.passed} passed</span> · <span class="bad">${d.failed} failed</span>${d.stopped ? ` · ${d.stopped} stopped` : ''} ${chips}</p>
      ${real.length || d.groups.length ? `<p class="hx-first"><b>First:</b> ${esc(d.headline)}</p>${rows}` : `<p class="muted">${esc(d.headline)}</p>`}
      ${settingsHtml()}</section>`;
  }

  function settingsHtml() {
    const s = H.settings; if (!s || !H.open) return '';
    const ck = (id, v, t, title = '') => `<label title="${esc(title)}"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}> ${t}</label>`;
    return `<div class="hx-settings">
      <fieldset><legend>Morning digest</legend>
        ${ck('hxDig', s.digest.enabled, 'Build every day at')} <input type="time" id="hxDigTime" value="${esc(s.digest.time)}">
        <label>covering the last <input type="number" id="hxDigHrs" min="1" max="168" value="${s.digest.sinceHours}" style="width:64px"> h</label>
        ${ck('hxDigMail', s.digest.email, 'Email it', 'uses the run-result email settings (Settings -> Notifications)')}${s.email && !s.email.enabled ? ' <small class="muted">(run emails are off)</small>' : ''}
        ${ck('hxDigTri', s.digest.autoTriage, 'Ask the triage agent about each new cause first', 'one model call per new cause (max 5), uses the model from AGENT_LLM')}</fieldset>
      <fieldset><legend>Before and after runs</legend>
        ${ck('hxPre', s.preflight.beforeSchedules, 'Pre-flight check before each scheduled batch', 'login, app, gateway names, apps the flows need - if it fails the batch is skipped as "account setup"')}
        ${ck('hxRes', s.autoResume.enabled, 'Auto-resume ONCE when a run fails on a timeout or network error', 'only flows that save progress; never after Stop or a one-off login')}</fieldset>
      <fieldset><legend>Weekly cleanup of test data</legend>
        ${ck('hxCl', s.cleanup.enabled, 'Every')} <select id="hxClDay">${DAYS.map((d, i) => `<option value="${i}" ${i === Number(s.cleanup.day) ? 'selected' : ''}>${d}</option>`).join('')}</select>
        <input type="time" id="hxClTime" value="${esc(s.cleanup.time)}">
        <label>account <select id="hxClAcc">${['test', 'user', 'whitelabel'].map((a) => `<option ${a === s.cleanup.account ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        ${ck('hxClDel', s.cleanup.autoDelete, 'Delete automatically', 'off = it only lists the test data ("QA ..." projects / products / funnels); you delete from the list')}</fieldset>
      <button class="btn sm go" type="button" data-hx="save">Save</button></div>`;
  }

  async function saveSettings() {
    const v = (id) => $(id) && $(id).value, c = (id) => !!($(id) && $(id).checked);
    const body = { digest: { enabled: c('hxDig'), time: v('hxDigTime'), sinceHours: v('hxDigHrs'), email: c('hxDigMail'), autoTriage: c('hxDigTri') },
      preflight: { beforeSchedules: c('hxPre') }, autoResume: { enabled: c('hxRes') },
      cleanup: { enabled: c('hxCl'), day: v('hxClDay'), time: v('hxClTime'), account: v('hxClAcc'), autoDelete: c('hxClDel') } };
    if (body.cleanup.enabled && body.cleanup.autoDelete && !confirm('Weekly cleanup will DELETE every "QA ..." test project / product / funnel it finds on that account, without asking. Continue?')) return;
    try { const r = await api('/api/helpers/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); toast('Automation settings saved'); }
    catch (e) { toast(`Not saved: ${e.message}`); }
    await load();
  }

  // Results: the digest panel goes on top
  const origResults = window.renderResultsView;
  if (typeof origResults === 'function') {
    window.renderResultsView = function () {
      const r = origResults.apply(this, arguments);
      if (!H.loaded) load();
      const box = $('resultsView');
      if (box && H.available && H.settings) {
        // Results redraws often while a run is live: the SAME panel element is put back (typed settings survive); rebuilt only when its data changes
        const sig = JSON.stringify([H.digest && H.digest.at, H.busy, H.open, H.settings]);
        if (!H.node || sig !== H.sig) { const t = document.createElement('div'); t.innerHTML = digestHtml(); H.node = t.firstElementChild; H.sig = sig; }
        box.prepend(H.node);
      }
      return r;
    };
  }

  /* ---------- 🛠 Propose fix: Claude Code reads the failure, proposes the change, then a resume run ---------- */
  async function proposeFix(run) {
    const v = run || viewing; if (!v || typeof askBugHunter !== 'function') return;
    const s = v.summary || {}, f = (s.failures || []).find((x) => x.reason) || (s.failures || [])[0] || {};
    const profile = (v.options && v.options.profile) || v.profile || 'user';
    let cc = false; try { cc = !!(await (await api('/api/agent/info')).json()).claudeCode; } catch { /* use the chat's model */ }
    const at = String(f.at || v.at || '').replace(/^\[STEP [^\]]*\]\s*/, ''), reason = f.reason || v.reason || 'no reason recorded';
    const prompt = `Fix-it request: run ${v.id} (npm run ${v.script}, ${profile} account) ${v.status === 'stopped' ? 'stopped' : 'failed'} at "${at || 'unknown step'}": ${reason}\n`
      + `1. Read dashboard/runs/${v.id}.log, the error context / screenshots in dashboard/runs/${v.id}-media/ and the page object or util the failing step uses.\n`
      + '2. Decide what it is: a test problem (locator, timing, flow logic), an app bug, or account setup.\n'
      + `3. Test problem: explain the smallest fix (prefer pages/ or utils/, never tests/imported/), end with PROPOSE_CHANGES: <summary>, and on the last line PROPOSE_RUN: ${v.script} --resume --account ${profile} so after Apply the run continues from the stuck step.\n`
      + '4. App bug or account setup: say so with the evidence and what to do next - no code change.';
    const prev = pref('ff-as-provider', 'auto');
    if (cc) setPref('ff-as-provider', 'claudecode');
    try { await askBugHunter(prompt); } finally { setPref('ff-as-provider', prev); }
    if (!cc) toast('Claude Code is not installed on this PC - the chat\'s own model looks at it instead');
  }
  window.proposeFix = proposeFix;

  /* ---------- Report as bug: the triage verdict fills the form when there is one ---------- */
  window.bugExtras = async (v) => {
    try {
      const r = await api(`/api/helpers/triage?id=${encodeURIComponent(v.id)}`); if (!r.ok) return {};
      const t = await r.json(); if (!t || !t.category) return {};
      const b = t.bug || {};
      return { ...(b.title ? { title: b.title.slice(0, 190) } : {}), ...(b.expected ? { expected: b.expected } : {}),
        ...(b.actual ? { actual: `${b.actual}\nTest reason: ${t.reason || ''}`.trim() } : {}), ...(b.severity ? { severity: b.severity } : {}),
        observation: `${t.label || t.category}: ${t.likely_cause || ''}${(t.evidence || []).length ? `\nEvidence: ${t.evidence.slice(0, 3).join(' | ')}` : ''}`.trim() };
    } catch { return {}; }
  };

  async function openThen(id, fn) { setView('run'); await openRun(id); if (fn) fn(); }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hx]');
    if (b) {
      if (b.dataset.hx === 'settings') { H.open = !H.open; renderResultsView(); return; }
      if (b.dataset.hx === 'save') { saveSettings(); return; }
      if (b.dataset.hx === 'build') {
        H.busy = true; renderResultsView();
        api('/api/helpers/digest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: false }) })
          .then(async (r) => { if (!r.ok && r.status !== 202) { const d = await r.json().catch(() => ({})); throw new Error(d.error || `HTTP ${r.status}`); } toast('Building the digest - the triage agent looks at each new cause first (a few minutes)'); })
          .catch((err) => { H.busy = false; toast(`Digest: ${err.message}`); renderResultsView(); });
        return;
      }
    }
    const o = e.target.closest('[data-hx-open]'); if (o) { openThen(o.dataset.hxOpen); return; }
    const g = e.target.closest('[data-hx-bug]'); if (g) { openThen(g.dataset.hxBug, () => typeof reportRunAsBug === 'function' && reportRunAsBug()); return; }
    const x = e.target.closest('[data-hx-fix]'); if (x) { openThen(x.dataset.hxFix, () => proposeFix()); return; }
    if (e.target.closest('[data-action="proposefix"]')) proposeFix();
  });
})();
