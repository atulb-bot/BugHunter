/* ============================================================ EDITIONS (admin / team) + TEAM SYNC on the page
   Team edition: no BugHunter, no QA Lab, no custom scripts / schedules / team dashboard, Main suite only (no White label,
   saved or imported tests); Settings -> Team (member name, where results go, connection test).
   Admin edition: Team -> "Live team" (runs + bugs sent by team laptops, live) and Settings -> Team sync (receiver,
   token, shared folder, how to build the team edition).
   Uses app.js globals (NAV, GROUPS, VIEWS, SUBNAV, view, setView, api, esc, toast, renderSideCats, renderSubnav). */
let EDITION = 'admin', EDITION_INFO = {};
const TL = { data: null, open: '' };

async function applyEdition(tries = 0) {
  // the page finds its server asynchronously (app.js boot): wait for it (up to ~30 s)
  if (typeof API === 'undefined' || API === null || API === undefined) { if (tries < 60) setTimeout(() => applyEdition(tries + 1), 500); return; }
  try { EDITION_INFO = await (await api('/api/edition')).json(); EDITION = EDITION_INFO.edition === 'team' ? 'team' : 'admin'; } catch { return; }
  document.body.dataset.edition = EDITION;
  if (EDITION === 'team') {
    for (const id of ['assistant', 'qa']) { const i = NAV.findIndex((g) => g.id === id); if (i >= 0) NAV.splice(i, 1); }
    const run = NAV.find((g) => g.id === 'run'); if (run) run.views = run.views.filter((v) => !['scripts', 'schedules'].includes(v));
    const team = NAV.find((g) => g.id === 'team'); if (team) team.views = team.views.filter((v) => v !== 'team');
    for (const id of ['wl', 'saved', 'custom']) { const i = GROUPS.findIndex((g) => g.id === id); if (i >= 0) GROUPS.splice(i, 1); }
    document.querySelectorAll('.navitem[data-group="assistant"], .navitem[data-group="qa"]').forEach((e) => e.remove());
    document.querySelectorAll('#qProfile option[value="whitelabel"]').forEach((o) => o.remove());
    if (['assistant', 'scripts', 'schedules', 'team'].includes(view) || String(view).startsWith('qa')) setView('run'); else { renderSubnav(); renderSideCats(); }
    if (!EDITION_INFO.member) toast('Team edition: set your name in Settings -> Team so the admin sees your runs');
  } else {
    VIEWS.teamlive = ['Live team', 'Runs and bugs sent by team laptops (team edition), as they happen'];
    SUBNAV.teamlive = 'Live team';
    const team = NAV.find((g) => g.id === 'team'); if (team && !team.views.includes('teamlive')) team.views.push('teamlive');
    if (!document.getElementById('teamliveView')) { const s = document.createElement('section'); s.className = 'view'; s.id = 'teamliveView'; s.setAttribute('aria-label', 'Live team'); document.getElementById('settingsView').before(s); }
    if (location.hash === '#teamlive') setView('teamlive'); else renderSubnav();
  }
}
// setView: also draw the Live team page and the edition's Settings panel
const _setView = setView;
setView = function (v) { _setView(v); if (view === 'teamlive') renderTeamLive(); if (view === 'settings') renderEditionSettings(); };

/* ---------- admin: Live team ---------- */
async function renderTeamLive() {
  const box = document.getElementById('teamliveView'); if (!box) return;
  try { TL.data = await (await api('/api/team-live')).json(); } catch (e) { box.innerHTML = `<section class="glass panel"><p>Could not load: ${esc(e.message)}</p></section>`; return; }
  const ms = TL.data.members;
  const ago = (t) => { if (!t) return '-'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const runs = ms.flatMap((m) => m.runs.map((r) => ({ ...r, memberId: m.id }))).sort((a, b) => (b.started || 0) - (a.started || 0)).slice(0, 80);
  const bugs = ms.flatMap((m) => m.bugs.map((b) => ({ ...b, memberId: m.id }))).sort((a, b) => (b.created || b.receivedAt || 0) - (a.created || a.receivedAt || 0)).slice(0, 40);
  box.innerHTML = !ms.length ? `<section class="glass panel"><div class="empty-next"><b>No team data yet</b><span>Turn on Settings -> Team sync, build the team edition (npm run build:team) and share it. Each team laptop then sends its runs and bugs here automatically.</span><span class="en-btns"><button class="btn sm go" type="button" data-goto-view="settings">Open Settings</button></span></div></section>`
    : `<section class="tl-members">${ms.map((m) => `<div class="glass tl-m"><b>${esc(m.member)}</b><small>${esc(m.machine || '')} · last seen ${esc(ago(m.lastSeen))}</small>
        <div class="tl-k"><span><b>${m.today.runs}</b> runs today</span><span class="ok"><b>${m.today.passed}</b> passed</span><span class="bad"><b>${m.today.failed}</b> failed</span><span><b>${m.runsTotal}</b> total</span><span><b>${m.bugs.length}</b> bugs</span></div></div>`).join('')}</section>
    <section class="glass panel"><h3>Team runs <small class="muted">${runs.length}</small></h3><table class="cases qa-t"><thead><tr><th>When</th><th>Member</th><th>Flow</th><th>Result</th><th>Account</th><th>Time</th></tr></thead><tbody>
      ${runs.map((r) => `<tr class="qa-row ${TL.open === r.memberId + r.id ? 'open' : ''}" data-tl-run="${esc(r.memberId)}|${esc(r.id)}"><td><small>${esc(new Date(r.started || r.receivedAt).toLocaleString('en-GB'))}</small></td><td>${esc(r.member)}</td>
        <td>${esc(r.label || r.script)}<br><small><code>${esc(r.script)}</code></small></td><td><span class="qa-b ${r.status === 'passed' ? 'ok' : r.status === 'failed' ? 'bad' : 'warn'}">${esc(r.status)}</span>${(r.failures || [])[0] ? `<br><small>${esc(String(r.failures[0].at || '').slice(0, 60))}</small>` : ''}</td>
        <td><small>${esc(r.profile || '')}</small></td><td><small>${r.seconds ? `${Math.floor(r.seconds / 60)}m ${r.seconds % 60}s` : '-'}</small></td></tr>
        ${TL.open === r.memberId + r.id ? `<tr class="qa-detail"><td colspan="6">${tlRunDetail(r)}</td></tr>` : ''}`).join('')}</tbody></table></section>
    <section class="glass panel"><h3>Team bugs <small class="muted">${bugs.length}</small></h3>${bugs.length ? `<table class="cases qa-t"><thead><tr><th>Bug</th><th>Member</th><th>Severity</th><th>Status</th><th>Reported</th></tr></thead><tbody>
      ${bugs.map((b) => `<tr><td><b>${esc(b.id)}</b> ${esc(b.title)}${b.actual ? `<br><small>${esc(String(b.actual).slice(0, 160))}</small>` : ''}</td><td>${esc(b.member)}</td><td>${esc(b.severity || '')}</td><td>${esc(b.status || '')}</td><td><small>${esc(new Date(b.created || b.receivedAt).toLocaleString('en-GB'))}</small></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No bugs reported by the team yet.</p>'}</section>`;
}
function tlRunDetail(r) {
  return `<div class="qa-dgrid"><div>${(r.steps || []).length ? `<ol class="qs-steps">${r.steps.map((s) => `<li><span class="qa-b ${s.state === 'done' ? 'ok' : s.state === 'running' || s.state === 'failed' ? 'bad' : 'muted'}">${esc(s.state)}</span> ${esc(s.title)}</li>`).join('')}</ol>` : ''}
    ${(r.failures || []).map((f) => `<p class="qa-err"><b>${esc(f.at || 'Failed')}</b><br>${esc(f.reason || '')}</p>`).join('')}
    ${r.screenshot ? `<a href="${API}/api/team-live/file?f=${encodeURIComponent(r.screenshot)}" target="_blank" rel="noopener"><img class="tl-shot" src="${API}/api/team-live/file?f=${encodeURIComponent(r.screenshot)}" alt="Failure screenshot"></a>` : ''}</div>
    <div><b>Last log lines</b><pre class="qs-out">${esc((r.logTail || []).join('\n'))}</pre></div></div>`;
}
window.onTeamLive = (d) => { if (view === 'teamlive') renderTeamLive(); else toast(`Team: ${d.member} ${d.kind === 'run' ? `finished ${d.script || 'a run'} - ${d.status || ''}` : d.kind === 'bug' ? 'reported a bug' : 'connected'}`); };
window.onTeamSync = (d) => { if (EDITION === 'team' && /queued/.test(d.result || '')) toast(`Admin dashboard not reachable - run kept and will be sent later (${d.outbox} waiting)`); };
document.addEventListener('click', (e) => { const r = e.target.closest('[data-tl-run]'); if (!r || view !== 'teamlive') return; const [m, id] = r.dataset.tlRun.split('|'); TL.open = TL.open === m + id ? '' : m + id; renderTeamLive(); });

/* ---------- Settings: Team sync (admin) / Team (team) ---------- */
async function renderEditionSettings() {
  const host = document.getElementById('settingsView'); if (!host || API === null) return;
  let panel = document.getElementById('edSettings'); if (!panel) { panel = document.createElement('section'); panel.id = 'edSettings'; panel.className = 'glass panel'; host.prepend(panel); }
  if (EDITION === 'team') {
    let info = EDITION_INFO; try { info = await (await api('/api/edition')).json(); } catch { /* keep */ }
    panel.innerHTML = `<h3>Team</h3><p class="muted"><small>This is the team edition. Every finished run and every bug you report is sent to the admin's dashboard${info.reportTo ? ` (${esc(info.reportTo)})` : ''}. ${info.outbox ? `<b>${info.outbox}</b> waiting to be sent (admin not reachable).` : ''}</small></p>
      <div class="qa-erow qa-edit"><label>Your name (as the admin sees it)<input class="search" id="edMember" value="${esc(info.member || '')}" placeholder="e.g. Priya"></label></div>
      <div class="qa-acts"><button class="btn sm go" type="button" data-ed-save>Save</button><button class="btn sm" type="button" data-ed-test>Test connection</button>${info.configured ? '' : ' <small class="qa-err">No admin address set - ask the admin for a new team edition.</small>'}</div>`;
    return;
  }
  let s = {}; try { s = await (await api('/api/team-sync')).json(); } catch { /* not available */ }
  const addr = (s.lan || []).map((ip) => `http://${ip}:${s.port}`);
  panel.innerHTML = `<h3>Team sync <small class="muted">${s.running ? `receiving on port ${s.port}` : 'off'}</small></h3>
    <p class="muted"><small>Team laptops run the <b>team edition</b> (no BugHunter, no QA Lab, Main suite only). Each of their finished runs and bugs is sent here and shows under Team -> Live team. The dashboard itself stays private; only the receiver below listens on the network and it accepts nothing without the token.</small></p>
    <div class="qa-erow qa-edit"><label><span><input type="checkbox" id="tsOn" ${s.enabled ? 'checked' : ''}> Receive team results</span></label><label>Port<input class="search" id="tsPort" type="number" value="${esc(s.port || 4179)}"></label>
      <label>Or a shared folder (Google Drive / OneDrive / network share)<input class="search" id="tsFolder" value="${esc(s.folder || '')}" placeholder="G:\\Shared drives\\QA\\team-inbox"></label></div>
    ${s.enabled ? `<p><small>Team laptops send to: ${addr.map((a) => `<code>${esc(a)}</code>`).join(' or ') || '(no network address found)'} - on the same network (office Wi-Fi / VPN). From outside, use a tunnel (e.g. Cloudflare Tunnel) to port ${esc(s.port)} or the shared folder.<br>Token: <code class="pii" title="click to see">${esc(s.token || '')}</code></small></p>` : ''}
    <div class="qa-acts"><button class="btn sm go" type="button" data-ts-save>Save</button>${s.enabled ? '<button class="btn sm" type="button" data-ts-token title="Old team editions stop sending until rebuilt">New token</button>' : ''}</div>
    <p class="muted"><small>Build the team edition: <code>npm run build:team</code> (uses the address + token above) or <code>npm run build:team -- --report-to "G:\\Shared drives\\QA\\team-inbox" --zip</code>. Share the <code>dist/team-edition</code> folder / zip - it contains no admin features and no admin logins (the build checks).</small></p>`;
}
document.addEventListener('click', async (e) => {
  if (view !== 'settings') return; const q = (s) => e.target.closest(s);
  try {
    if (q('[data-ed-save]') || q('[data-ed-test]')) { const r = await (await api('/api/team-edition', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member: document.getElementById('edMember').value, test: !!q('[data-ed-test]') }) })).json(); toast(q('[data-ed-test]') ? `Connection: ${r.result}` : 'Saved'); return renderEditionSettings(); }
    if (q('[data-ts-save]') || q('[data-ts-token]')) {
      const body = { enabled: document.getElementById('tsOn').checked, port: document.getElementById('tsPort').value, folder: document.getElementById('tsFolder').value, newToken: !!q('[data-ts-token]') };
      if (body.newToken && !confirm('Make a new token? Team editions built with the old one stop sending until you rebuild and share them again.')) return;
      const r = await (await api('/api/team-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json(); toast(r.running ? `Receiving team results on port ${r.port}` : 'Team sync off'); return renderEditionSettings();
    }
  } catch (err) { toast(err.message); }
});
applyEdition();
