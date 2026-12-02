/* ============================================================ RESULTS -> WHITE LABEL AUDIT
   The latest white-label branding audit (npm run wl:audit / White label -> "Full branding audit"): verdict, counts,
   every bug with its report + evidence screenshots, apps / domains / emails / banners reports, and a Run button.
   Data: /api/wl-audit (dashboard/wl-audit-server.js). Uses app.js helpers: esc, toast. */
let wlaData = null;
let wlaOpen = '';
let wlaTab = 'bugs';

async function loadWlAudit() {
  try { const r = await fetch('/api/wl-audit'); if (r.ok) wlaData = await r.json(); } catch { /* dashboard restarting */ }
  return wlaData;
}
const wlaFile = (p) => `/api/wl-audit/file?p=${encodeURIComponent(p)}`;
/** a tiny markdown -> HTML for the reports (headings, tables, bold, lists) */
function wlaMd(md) {
  const lines = String(md || '').split('\n'); const out = []; let table = [];
  const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const flush = () => { if (!table.length) return; const rows = table.filter((r) => !/^\|\s*-+/.test(r)); out.push(`<div style="overflow:auto"><table class="wla-t">${rows.map((r, i) => `<tr>${r.split('|').slice(1, -1).map((c) => (i ? `<td>${inline(c.trim())}</td>` : `<th>${inline(c.trim())}</th>`)).join('')}</tr>`).join('')}</table></div>`); table = []; };
  for (const l of lines) {
    if (/^\|/.test(l)) { table.push(l); continue; } flush();
    if (/^#{1,3} /.test(l)) out.push(`<h4 style="margin:12px 0 6px">${inline(l.replace(/^#+ /, ''))}</h4>`);
    else if (/^- /.test(l)) out.push(`<div style="margin:2px 0 2px 10px">• ${inline(l.slice(2))}</div>`);
    else if (l.trim()) out.push(`<p style="margin:4px 0">${inline(l)}</p>`);
  }
  flush();
  return out.join('');
}

function renderWlAudit() {
  const box = document.getElementById('wlauditView'); if (!box) return;
  const d = wlaData;
  if (!d) { box.innerHTML = '<section class="glass panel"><p style="color:var(--muted);margin:0">Loading the white-label audit…</p></section>'; return; }
  if (!d.exists) { box.innerHTML = '<section class="glass panel"><h3 style="margin:0">No white-label audit yet</h3><p style="color:var(--muted)">Run it from the White label module ("Full branding audit") or the button below. It is read-only.</p><button class="btn go" id="wlaRun" type="button">Run the white-label audit</button></section>'; return; }
  const verdict = (d.summary.match(/Production readiness: ([^*\n]+)/) || [])[1] || '';
  const sevColor = { Critical: '#dc2626', High: '#ea580c', Medium: '#ca8a04', Low: '#64748b' };
  const bySev = ['Critical', 'High', 'Medium', 'Low'].map((s) => [s, d.bugs.filter((b) => b.sev === s).length]);
  const tabs = [['bugs', `Bugs (${d.bugs.length})`], ['apps', 'Applications'], ['domains', 'Domains & URLs'], ['emails', 'Emails'], ['banners', 'Banners & popups'], ['readiness', 'Readiness & limits'], ['progress', 'Progress']];
  const body = wlaTab === 'bugs'
    ? (d.bugs.length ? d.bugs.map((b) => `<section class="glass panel" style="padding:12px 14px">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;cursor:pointer" data-wlabug="${esc(b.id)}">
          <b>${esc(b.id)}</b><span style="background:${sevColor[b.sev] || '#64748b'};color:#fff;border-radius:6px;padding:1px 8px;font-size:12px">${esc(b.sev)} · ${esc(b.pri)}</span>
          <span style="color:var(--muted);font-size:12.5px">${esc(b.module)}</span><span style="flex:1;min-width:220px">${esc(b.title)}</span>${b.rc ? `<span style="color:var(--muted);font-size:12px">${esc(b.rc)}</span>` : ''}<span>${wlaOpen === b.id ? '▾' : '▸'}</span></div>
        ${wlaOpen === b.id ? `<div style="margin-top:10px">${b.shots.map((s) => `<a href="${wlaFile(s)}" target="_blank" rel="noopener"><img src="${wlaFile(s)}" alt="evidence" style="max-width:100%;max-height:340px;border:1px solid var(--edge);border-radius:8px;margin:0 8px 8px 0"></a>`).join('')}<pre style="white-space:pre-wrap;font-size:12.5px;line-height:1.45;margin:0">${esc(b.report)}</pre></div>` : ''}
      </section>`).join('') : '<section class="glass panel"><p style="margin:0">No branding bugs found. ✓</p></section>')
    : `<section class="glass panel">${wlaMd({ apps: d.apps, domains: d.domains, emails: d.emails, banners: d.banners, readiness: d.readiness, progress: d.progress }[wlaTab])}</section>`;
  box.innerHTML = `<div style="display:flex;flex-direction:column;gap:14px;width:100%">
    <section class="glass panel"><div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap">
      <div style="flex:1;min-width:260px"><h3 style="margin:0">White label branding audit</h3>
        <p style="margin:6px 0 0;font-size:15px"><b style="color:${/^FAIL/.test(verdict) ? '#dc2626' : /^PASS/.test(verdict) ? '#16a34a' : '#ca8a04'}">${esc(verdict || '-')}</b></p>
        <p style="color:var(--muted);font-size:12.5px;margin:6px 0 0">${d.counts.screens} screens · ${d.counts.pass} passed · ${d.counts.fail} failed · ${d.counts.blocked} blocked · updated ${d.updated ? new Date(d.updated).toLocaleString() : '-'} · ${bySev.map(([s, n]) => `${s} ${n}`).join(' · ')}</p></div>
      <span style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="wlaRefresh" type="button">Refresh</button><a class="btn" href="${wlaFile('Test_Results/Test_Execution_Sheet.csv')}" download>Execution sheet (CSV)</a><button class="btn go" id="wlaRun" type="button">Run the audit again</button></span></div>
      <div class="catbar" style="margin-top:12px">${tabs.map(([k, t]) => `<button type="button" class="rchip" data-wlatab="${k}" aria-pressed="${wlaTab === k}">${esc(t)}</button>`).join('')}</div>
    </section>
    ${body}
  </div>`;
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('#wlauditView [data-wlabug], #wlauditView [data-wlatab], #wlauditView button'); if (!t) return;
  if (t.dataset.wlabug) { wlaOpen = wlaOpen === t.dataset.wlabug ? '' : t.dataset.wlabug; renderWlAudit(); return; }
  if (t.dataset.wlatab) { wlaTab = t.dataset.wlatab; renderWlAudit(); return; }
  if (t.id === 'wlaRefresh') { await loadWlAudit(); renderWlAudit(); return; }
  if (t.id === 'wlaRun') {
    const r = await fetch('/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script: 'wl:audit', closeWhenDone: true, label: 'White label: full branding audit' }) });
    const j = await r.json().catch(() => ({}));
    toast(r.ok ? 'White-label audit started - watch it on Run; the results appear here when it finishes' : (j.error || 'Could not start the audit'));
  }
});
