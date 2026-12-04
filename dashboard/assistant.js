/* ============================================================ the Assistant (AI agent chat)
   Talks to /api/agent/* (dashboard/server.js -> agent/chat/agent.mts). A message is saved at once and answered in the
   background: progress lines, the answer word by word and "done" arrive as server events ('agent'), so the page never
   waits and you can switch chats or start new ones while others are still answering. Runs / saves / deletes the
   assistant proposes are cards: they happen only when you click the card's button.
   Uses app.js helpers ($, api, esc, toast, runDefaults, setView, openRun, pref, setPref, view, API). */
const AS = { chatId: pref('ff-as-chat', ''), chat: null, chats: [], info: null, live: {}, booted: false, sending: false };
const AS_EXAMPLES = [
  'Check that the 2-step checkout works on my account',
  'Why did the last run fail?',
  'What failed in the last 24 hours?',
  'Write a test: a buyer applies a 10% coupon on the checkout and pays with the test card',
  'Save "single product" on the Test account as a preset called Quick product check',
  'Which membership tests buy something?',
];
const AS_MODELS = [['auto', 'Auto'], ['gemini', 'Gemini (free key)'], ['ollama', 'Ollama (this PC)'], ['claude', 'Claude (paid)'], ['claudecode', 'Claude Code (this PC)'], ['ergo', 'Ergo (coarena)']];

/** Small, safe formatting for answers: **bold**, `code`, ``` blocks, - lists, 1. lists, line breaks. */
function asFormat(text) {
  return String(text || '').split(/```(?:\w+)?\n?/).map((b, i) => {
    if (i % 2) return `<pre class="as-code">${esc(b.replace(/\n$/, ''))}</pre>`;
    let html = '', list = '';
    const inline = (l) => l.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    for (const l of esc(b).split(/\n/)) {
      const ul = l.match(/^\s*[-*]\s+(.*)/), ol = l.match(/^\s*\d+[.)]\s+(.*)/);
      if (ul || ol) { const kind = ul ? 'ul' : 'ol'; if (list !== kind) { if (list) html += `</${list}>`; html += `<${kind}>`; list = kind; } html += `<li>${inline((ul || ol)[1])}</li>`; continue; }
      if (list) { html += `</${list}>`; list = ''; }
      if (l.trim()) html += `<p>${inline(l)}</p>`;
    }
    return html + (list ? `</${list}>` : '');
  }).join('');
}
const asAgo = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
const asBusy = (id) => !!(id && (AS.live[id] || (AS.chat && AS.chat.id === id && AS.chat.busy) || AS.chats.some((c) => c.id === id && c.busy)));

/** Options card (tool ask_choices): pick per question (or type your own), then Continue sends the answers as the next message. */
function asChoiceCard(a) {
  const qs = (a.data && a.data.questions) || [];
  if (a.status !== 'proposed') return `<div class="as-card choice done"><div class="as-card-h"><b>${esc(a.title)}</b><span class="as-st ok">✓ answered</span></div><p class="as-ans">${esc(a.result || '')}</p></div>`;
  return `<div class="as-card choice" data-choice="${esc(a.id)}"><div class="as-card-h"><b>${esc(a.title)}</b><span class="as-st">pick and press Continue</span></div>
    ${qs.map((q, i) => `<div class="as-q" data-q="${i}" data-multi="${q.multi ? 1 : 0}" data-label="${esc(q.question)}"><div class="as-qt">${esc(q.question)}${q.multi ? ' <small>(pick one or more)</small>' : ''}</div>
      <div class="as-opts">${q.options.map((o) => `<button type="button" class="as-opt" data-opt="${esc(o)}" aria-pressed="false">${esc(o)}</button>`).join('')}</div>
      <input class="as-other" type="text" placeholder="or type your own" aria-label="Your own answer for: ${esc(q.question)}"></div>`).join('')}
    <div class="as-card-b"><button class="btn sm go" type="button" data-as-choose="${esc(a.id)}">Continue</button></div></div>`;
}
document.addEventListener('click', (e) => {
  const o = e.target.closest('.as-opt'); if (o) {
    const q = o.closest('.as-q'); const multi = q.dataset.multi === '1';
    if (!multi) q.querySelectorAll('.as-opt').forEach((b) => b !== o && b.setAttribute('aria-pressed', 'false'));
    o.setAttribute('aria-pressed', o.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); return;
  }
  const c = e.target.closest('[data-as-choose]'); if (!c) return;
  const card = c.closest('.as-card'); const lines = [], missing = [];
  card.querySelectorAll('.as-q').forEach((q) => {
    const picked = [...q.querySelectorAll('.as-opt[aria-pressed="true"]')].map((b) => b.dataset.opt);
    const own = q.querySelector('.as-other').value.trim(); if (own) picked.push(own);
    if (picked.length) lines.push(`${q.dataset.label} → ${picked.join(', ')}`); else missing.push(q.dataset.label);
  });
  if (!lines.length) { toast('Pick at least one option (or type your own)'); return; }
  asSend(`My choices:\n${lines.join('\n')}${missing.length ? `\n(no preference: ${missing.join('; ')})` : ''}`);
});
function asActionCard(a) {
  if (a.kind === 'choice') return asChoiceCard(a);
  const verb = a.kind === 'run' ? 'Run' : a.kind === 'save' ? 'Save' : a.kind === 'code' ? 'Apply changes' : a.kind === 'suite' ? 'Start tests' : 'Delete';
  const state = a.status === 'proposed' ? '<span class="as-st">waiting for your click</span>' : a.status === 'done' ? `<span class="as-st ok">✓ ${esc(a.result || 'done')}</span>` : a.status === 'cancelled' ? '<span class="as-st">Cancelled</span>' : `<span class="as-st bad">Failed: ${esc(a.result || '')}</span>`;
  const runId = a.data && a.data.runId;
  const follow = a.kind === 'run' && a.status === 'done' ? `<button class="btn sm" type="button" data-as-watch="${esc(runId || '')}">${runId ? 'Open run' : 'Watch'}</button>` : '';
  return `<div class="as-card ${esc(a.kind)} ${esc(a.status)}"><div class="as-card-h"><b>${esc(a.title)}</b>${state}</div><p>${esc(a.detail || '')}</p>${a.kind === 'run' && a.status === 'done' ? asRunLiveHtml(a) : ''}
    ${a.status === 'proposed' ? `<div class="as-card-b"><button class="btn sm ${a.kind === 'delete' ? 'stopall' : 'go'}" type="button" data-as-act="${esc(a.id)}" data-do="1">${verb}</button><button class="btn sm" type="button" data-as-act="${esc(a.id)}" data-do="0">Cancel</button></div>` : follow ? `<div class="as-card-b">${follow}</div>` : ''}</div>`;
}
const asHref = (h) => (/^https?:/.test(h) ? h : `${API || ''}${h}`);
const AS_ST_ICON = { passed: '✅', failed: '❌', stopped: '⏹', running: '⏳' };
/** A finished run as a report card: result, steps, checks, the pages it opened and every file (log, report, screenshots). */
function asReportHtml(p) {
  const mins = p.seconds >= 60 ? `${Math.floor(p.seconds / 60)} min ${p.seconds % 60} s` : `${p.seconds} s`;
  const steps = p.steps.length ? `<ol class="as-rsteps">${p.steps.map((x) => `<li class="${esc(x.state)}"><span>${x.state === 'done' ? '✓' : x.state === 'running' || x.state === 'failed' ? '✗' : '·'}</span>${esc(x.title)}</li>`).join('')}</ol>` : '';
  const fail = p.status !== 'passed' && (p.failedAt || p.reason) ? `<div class="as-rfail"><b>${p.status === 'stopped' ? 'Stopped at' : 'Failed at'}</b> ${esc(p.failedAt || 'unknown step')}<p>${esc(p.reason || 'No reason recorded - see the log.')}</p></div>` : '';
  const checks = p.checks.length ? `<div class="as-rsec"><h4>What it checked</h4><ul>${p.checks.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>` : '';
  const urls = p.urls.length ? `<div class="as-rsec"><h4>Pages it opened / created</h4><ul class="as-rlinks">${p.urls.map((u) => `<li><span>${esc(u.label)}</span><a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.url.replace(/^https?:\/\//, '').slice(0, 70))} ↗</a></li>`).join('')}</ul></div>` : '';
  const shots = p.links.filter((l) => l.kind === 'shot');
  const files = p.links.filter((l) => l.kind !== 'shot' && l.kind !== 'trace');
  return `<div class="as-report ${esc(p.status)}">
    <div class="as-rhead"><span class="as-rico">${AS_ST_ICON[p.status] || '•'}</span><div class="grow"><b>${esc(p.title)}</b><small>${esc(p.status)} · ${mins} · ${esc(p.profile)} account · run ${esc(p.id)}</small></div>
      <button class="btn sm go" type="button" data-as-watch="${esc(p.id)}">Open in dashboard</button></div>
    ${fail}${steps}${checks}${urls}
    <div class="as-rsec"><h4>Files</h4><div class="as-rfiles">${files.map((l) => `<a class="rchip" href="${esc(asHref(l.href))}" target="_blank" rel="noopener">${l.kind === 'log' ? '📄' : l.kind === 'report' ? '📊' : '🎬'} ${esc(l.label)}</a>`).join('')}</div>
      ${shots.length ? `<div class="as-rshots">${shots.map((l) => `<a href="${esc(asHref(l.href))}" target="_blank" rel="noopener" title="${esc(l.label)}"><img src="${esc(asHref(l.href))}" alt="${esc(l.label)}" loading="lazy" onerror="this.parentElement.remove()"></a>`).join('')}</div>` : ''}</div>
  </div>`;
}
/** Under a Run card whose run is going on now: the live step (updated without redrawing the chat). */
function asRunLiveHtml(a) {
  const m = /started run (\S+)/.exec(a.result || ''); if (!m || a.data.runId) return '';
  if (!(typeof running !== 'undefined' && running && running.id === m[1])) return `<div class="as-runlive" data-run="${esc(m[1])}">⏳ Run ${esc(m[1])} - the report appears here when it finishes.</div>`;
  const s = running.summary || {}, st = (s.steps || []).filter((x) => x.state === 'running').pop();
  return `<div class="as-runlive on" data-run="${esc(m[1])}"><span class="as-spin"></span>Running${st ? ` - step ${st.n}/${st.total}: ${esc(st.title)}` : '…'}${s.manual ? ' · ✋ waiting for you in the test browser' : ''}<small>The report appears here when it finishes.</small></div>`;
}
window.onRunProgress = () => {
  if (view !== 'assistant' || !AS.chat) return;
  document.querySelectorAll('.as-runlive[data-run]').forEach((el) => {
    const a = AS.chat.actions.find((x) => (x.result || '').includes(el.dataset.run)); if (a) el.outerHTML = asRunLiveHtml(a) || '';
  });
};
function asLiveBubble(id) {
  const l = AS.live[id] || {};
  return l.text ? `<div class="as-bubble as-live">${asFormat(l.text)}<span class="as-caret"></span></div>${asPbarHtml(l)}`
    : `<div class="as-bubble as-thinking"><span class="as-dots"><i></i><i></i><i></i></span> <span class="as-prog">${esc(l.progress || 'thinking…')}</span></div>${asPbarHtml(l)}`;
}
/* ---------- progress bar of an answer: jumps at each real stage, creeps in between, never goes back ---------- */
function asPbarStage(l) {
  const p = String(l.progress || '');
  if (l.text) return [85, 97];                                         // writing the answer
  if (/looking up|starting/i.test(p)) return [8, 15];
  if (/listening to the voice/i.test(p)) return [12, 22];
  if (/^(reading your message|thinking|.* is thinking|empty answer)/i.test(p) && !(l.steps > 0)) return [20, 35];
  const step = Math.min(55, (l.steps || 0) * 7);                      // each tool / file step moves it on
  const slow = /a few minutes|explore|generate|page check|making the changes/i.test(p); // long steps: room to creep
  return [25 + step, Math.min(92, 25 + step + (slow ? 30 : 12))];
}
function asPbarHtml(l) {
  const [base, cap] = asPbarStage(l);
  const secs = l.started ? Math.round((Date.now() - l.started) / 1000) : 0;
  const creep = Math.min(cap, base + secs * 0.6);
  l.pct = Math.max(l.pct || 0, creep);
  return `<div class="as-pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(l.pct)}"><i style="width:${l.pct.toFixed(1)}%"></i></div>
    <div class="as-pmeta"><span>${l.text ? 'Writing the answer' : (l.steps || 0) > 0 ? `Working · ${l.steps} step${l.steps === 1 ? '' : 's'}` : /looking up|starting/i.test(l.progress || '') ? 'Looking things up' : 'Thinking'}</span><span>${secs}s</span></div>`;
}
setInterval(() => { // only the bar + seconds move each second (no full re-render)
  if (typeof view === 'undefined' || view !== 'assistant' || !AS.chat) return;
  const l = AS.live[AS.chat.id]; const live = document.getElementById('asLive'); if (!l || !live) return;
  const bar = live.querySelector('.as-pbar'), meta = live.querySelector('.as-pmeta');
  if (!bar || !meta) return;
  const tmp = document.createElement('div'); tmp.innerHTML = asPbarHtml(l);
  bar.replaceWith(tmp.querySelector('.as-pbar')); meta.replaceWith(tmp.querySelector('.as-pmeta'));
}, 1000);
function asMessagesHtml() {
  const c = AS.chat;
  if (!c || !c.messages.length) {
    return `<div class="as-empty"><img class="as-hero" src="assets/bughunter.png" alt="Flexi BugHunter"><h3>Flexi BugHunter - what do you want to test?</h3><p>Describe it in plain words. BugHunter finds the right flow, or explores the app and writes a new test; anything that runs, saves or deletes waits for your click.</p>
      <div class="as-ex">${AS_EXAMPLES.map((x) => `<button class="rchip" type="button" data-as-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`;
  }
  const out = c.messages.map((m) => {
    if (m.role === 'note') return `<div class="as-note">${esc(m.text)}</div>`;
    if (m.hidden) return '<div class="as-note">🔎 BugHunter is checking the run details by itself</div>';
    if (m.report) return `<div class="as-msg assistant report">${asReportHtml(m.report)}</div>`;
    const cards = (m.actions || []).map((id) => c.actions.find((a) => a.id === id)).filter(Boolean).map(asActionCard).join('');
    const meta = m.role === 'assistant' ? `<div class="as-used">${esc([m.model, m.tools && m.tools.length ? `used ${[...new Set(m.tools)].map((t) => t.replace(/_/g, ' ')).join(', ')}` : ''].filter(Boolean).join(' · '))}</div>` : '';
    return `<div class="as-msg ${m.role}"><div class="as-bubble">${m.role === 'user' ? `${m.text ? `<p>${esc(m.text).replace(/\n/g, '<br>')}</p>` : ''}${asMsgFilesHtml(m)}` : asFormat(m.text)}</div>${cards}${meta}</div>`;
  });
  if (asBusy(c.id)) out.push(`<div class="as-msg assistant" id="asLive">${asLiveBubble(c.id)}</div>`);
  return out.join('');
}
function asModelNote() {
  const i = AS.info; if (!i) return '';
  const p = asProv(), eff = p === 'auto' ? i.defaultProvider : p;
  if (eff === 'claude' && !i.claude) return '<span class="as-warn">Claude needs ANTHROPIC_API_KEY in .env (paid)</span>';
  if (eff === 'gemini' && !i.gemini) return '<span class="as-warn">Gemini needs GEMINI_API_KEY in .env (free key: aistudio.google.com)</span>';
  if (eff === 'ollama' && !i.ollama) return '<span class="as-warn">Ollama is not running on this PC</span>';
  if (eff === 'ergo') return i.ergo ? `<span class="muted">Ergo · ${esc(i.ergoModel)} · coarena.ai</span>` : '<span class="as-warn">Ergo needs ERGO_BASE_URL + ERGO_AUTH_TOKEN in .env</span>';
  if (eff === 'claudecode') return i.claudeCode ? `<span class="muted">Claude Code ${esc(i.claudeCode)} · ${esc(i.claudeCodeModel)} · reads the project, edits only after Apply</span>` : '<span class="as-warn">Claude Code is not installed on this PC</span>';
  return `<span class="muted">${eff === 'claude' ? `Claude · ${esc(i.claudeModel)}` : eff === 'gemini' ? `Gemini · ${esc(i.geminiModel)}` : `Ollama · ${esc(i.ollama)}`}</span>`;
}
function asListHtml() {
  return AS.chats.map((c) => `<div class="as-item ${c.id === AS.chatId ? 'sel' : ''}"><button type="button" data-as-open="${esc(c.id)}"><b>${asBusy(c.id) ? '<span class="as-spin" title="answering…"></span>' : ''}${esc(c.title)}</b><small>${asAgo(c.updated)} · ${esc(c.provider || '')}</small></button><button type="button" class="as-ren" data-as-ren="${esc(c.id)}" title="Rename this chat" aria-label="Rename chat ${esc(c.title)}">✎</button><button type="button" class="as-del" data-as-del="${esc(c.id)}" title="Delete this chat" aria-label="Delete chat ${esc(c.title)}">✕</button></div>`).join('')
    || '<p class="muted" style="padding:8px">No chats yet.</p>';
}
/** Full render of the page (on open, chat switch, answer done) - live text updates only touch the answer bubble. */
function renderAssistant() {
  const box = $('assistantView'); if (!box) return;
  if (API === null) { box.innerHTML = '<section class="glass panel"><h3>Flexi BugHunter</h3><p class="muted">Start the dashboard server (npm run dashboard) to use Flexi BugHunter.</p></section>'; return; }
  if (!AS.booted) { AS.booted = true; asBoot(); }
  const p = asProv(), busy = asBusy(AS.chat && AS.chat.id);
  const draft = $('asText') ? $('asText').value : '';
  box.innerHTML = `<div class="as-wrap">
    <aside class="glass as-side"><button class="btn go" type="button" id="asNew">+ New chat</button><div class="as-list" id="asList">${asListHtml()}</div></aside>
    <section class="glass as-main">
      <div class="as-head">${AS.chat ? `<button type="button" class="as-title" data-as-ren="${esc(AS.chat.id)}" title="Click to rename this chat"><b>${esc(AS.chat.title)}</b><span aria-hidden="true">✎</span></button>` : '<b>New chat</b>'}
        <label class="as-model">Model <select id="asProvider">${AS_MODELS.map(([v, t]) => `<option value="${v}" ${p === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>${asModelNote()}</div>
      <div class="as-msgs" id="asMsgs">${asMessagesHtml()}</div>
      <div class="as-att" id="asAtt">${asAttHtml()}</div>
      <form class="as-input" id="asForm"><span class="as-tools"><button class="btn sm" type="button" id="asAttach" title="Attach screenshots or an audio file (or paste a screenshot with Ctrl+V, or drop files here)" ${busy ? 'disabled' : ''}>📎</button><button class="btn sm ${AS.rec ? 'rec' : ''}" type="button" id="asMic" title="${AS.rec ? 'Stop and attach the voice note' : 'Record a voice note (Hindi or English)'}" ${busy ? 'disabled' : ''}>${AS.rec ? `⏹ ${asRecTime()}` : '🎙'}</button><input type="file" id="asFile" accept="image/png,image/jpeg,image/webp,image/gif,audio/*" multiple hidden></span><textarea id="asText" rows="2" placeholder="${busy ? 'This chat is answering - you can open another chat or start a new one meanwhile' : 'e.g. Check the 2-step checkout on the Test account - Enter to send, Shift+Enter for a new line'}" ${busy ? 'disabled' : ''}></textarea>
        <button class="btn go" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Answering…' : 'Send'}</button></form>
    </section></div>`;
  asFit();
  const t = $('asText'); if (t) { t.value = busy ? '' : draft; if (!busy) t.focus({ preventScroll: true }); }
  asScroll();
}
/** Sizes the chat to the space left on screen, so the input box is always visible without scrolling the page. */
function asFit() {
  const w = document.querySelector('#assistantView .as-wrap'); if (!w || view !== 'assistant') return;
  // measured from the top of the PAGE (not of the possibly scrolled window), then the page is shown from the top
  const top = w.getBoundingClientRect().top + window.scrollY;
  w.style.height = `${Math.max(360, Math.floor(window.innerHeight - top - 14))}px`;
  if (window.scrollY) window.scrollTo({ top: 0 });
}
addEventListener('resize', () => { asFit(); });
function asScroll() { const m = $('asMsgs'); if (m) m.scrollTop = m.scrollHeight; }
function asRenderList() { const l = $('asList'); if (l) l.innerHTML = asListHtml(); }
async function asBoot() {
  await Promise.all([api('/api/agent/info').then((r) => r.json()).then((i) => { AS.info = i; }).catch(() => {}), asLoadList()]);
  if (AS.chatId && !AS.chat) await asOpen(AS.chatId); else if (view === 'assistant') renderAssistant();
}
async function asLoadList() { try { AS.chats = await (await api('/api/agent/chats')).json(); } catch { AS.chats = []; } }
async function asFetch(id) { try { const r = await api(`/api/agent/chat?id=${encodeURIComponent(id)}`); return r.ok ? await r.json() : null; } catch { return null; } }
async function asOpen(id) {
  AS.chatId = id || ''; setPref('ff-as-chat', AS.chatId);
  AS.chat = id ? await asFetch(id) : null;
  if (id && !AS.chat) { AS.chatId = ''; setPref('ff-as-chat', ''); }
  if (view === 'assistant') renderAssistant();
}
async function asSend(text) {
  text = String(text || '').trim();
  const ready = AS.pending.filter((x) => x.id);
  if (AS.pending.some((x) => !x.id && !x.error)) { toast('Wait a moment - the attachment is still uploading'); return; }
  if ((!text && !ready.length) || AS.sending || asBusy(AS.chat && AS.chat.id)) return;
  AS.sending = true;
  try {
    const p = asProv();
    const r = await api('/api/agent/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chatId: AS.chat ? AS.chat.id : null, text, files: ready.map((x) => x.id), provider: p === 'auto' ? undefined : p }) });
    const d = await r.json(); if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    // the chat exists on the server from this moment: it stays in the list even if you switch away
    const wasNew = !AS.chatId; AS.chat = d.chat; AS.chatId = d.chat.id; setPref('ff-as-chat', AS.chatId);
    if (wasNew) asSetProv(p, d.chat.id);
    AS.live[AS.chatId] = AS.live[AS.chatId] || { text: '', progress: 'starting…', started: Date.now() };
    const i = AS.chats.findIndex((c) => c.id === AS.chatId);
    const row = { id: d.chat.id, title: d.chat.title, updated: Date.now(), busy: true, provider: d.chat.provider };
    if (i >= 0) AS.chats.splice(i, 1); AS.chats.unshift(row);
  } catch (e) { toast(`BugHunter: ${e.message}`); }
  AS.sending = false;
  if (AS.chatId) { AS.pending.forEach((x) => x.preview && URL.revokeObjectURL(x.preview)); AS.pending = []; }
  if ($('asText')) $('asText').value = '';
  renderAssistant();
}
/** From anywhere on the dashboard (e.g. "Ask BugHunter why" on a failed run): open BugHunter in a NEW chat and send `text`. */
async function askBugHunter(text) {
  AS.chatId = ''; AS.chat = null; setPref('ff-as-chat', '');
  setView('assistant');
  if (!AS.booted) { AS.booted = true; await asBoot(); }
  await asSend(text);
}
window.askBugHunter = askBugHunter;
async function asAct(actionId, doIt) {
  if (!AS.chat) return;
  try {
    const r = await api('/api/agent/act', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chatId: AS.chat.id, actionId, do: doIt, defaults: runDefaults() }) });
    const d = await r.json(); if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    AS.chat = d;
    const a = d.actions.find((x) => x.id === actionId);
    if (a && a.status === 'failed') toast(`Could not ${a.kind}: ${a.result}`); else if (a && a.status === 'done') toast(a.result);
  } catch (e) { toast(`BugHunter: ${e.message}`); }
  renderAssistant();
}
// ---------- live updates from the server ----------
window.onAgentEvent = async (d) => {
  if (!d || !d.chatId) return;
  if (d.kind === 'progress' || d.kind === 'token') {
    const l = (AS.live[d.chatId] = AS.live[d.chatId] || { text: '', progress: '' });
    l.started = l.started || Date.now();
    if (d.kind === 'progress' && d.text && d.text !== l.progress && !/^(looking up|reading your message|thinking|starting)|is thinking|empty answer/i.test(d.text)) l.steps = (l.steps || 0) + 1;
    if (d.kind === 'progress') l.progress = d.text; else l.text += d.text;
    if (view !== 'assistant') return;
    if (!AS.chats.find((c) => c.id === d.chatId && c.busy)) { const c = AS.chats.find((x) => x.id === d.chatId); if (c) { c.busy = true; asRenderList(); } }
    if (AS.chat && AS.chat.id === d.chatId) {
      const live = $('asLive');
      if (live) { live.innerHTML = asLiveBubble(d.chatId); asScroll(); } else renderAssistant();
    }
    return;
  }
  // done / update: the saved chat has the final answer (and any card or run note)
  delete AS.live[d.chatId];
  window.dispatchEvent(new Event('ff-agent-done')); // voice-note transcripts are ready now
  await asLoadList();
  if (AS.chat && AS.chat.id === d.chatId) AS.chat = await asFetch(d.chatId);
  if (view === 'assistant') renderAssistant();
  else if (d.kind === 'done') toast('Flexi BugHunter answered - open BugHunter to read it');
};
window.onRunFinished = (rec) => { if (AS.chats.length) toast(`Run finished: ${rec.status} - ask Flexi BugHunter "what happened?"`); };
// ---------- clicks + keys ----------
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#assistantView')) return;
  const ex = e.target.closest('[data-as-ex]'); if (ex) { asSend(ex.dataset.asEx); return; }
  const op = e.target.closest('[data-as-open]'); if (op) { asOpen(op.dataset.asOpen); return; }
  const del = e.target.closest('[data-as-del]');
  if (del) { if (!confirm('Delete this chat?')) return; await api(`/api/agent/chat?id=${encodeURIComponent(del.dataset.asDel)}`, { method: 'DELETE' }).catch(() => {}); if (del.dataset.asDel === AS.chatId) { AS.chatId = ''; AS.chat = null; setPref('ff-as-chat', ''); } await asLoadList(); renderAssistant(); return; }
  const act = e.target.closest('[data-as-act]'); if (act) { act.disabled = true; asAct(act.dataset.asAct, act.dataset.do === '1'); return; }
  const w = e.target.closest('[data-as-watch]'); if (w) { setView('run'); if (w.dataset.asWatch) openRun(w.dataset.asWatch); return; }
  if (e.target.closest('#asNew')) { AS.chatId = ''; AS.chat = null; setPref('ff-as-chat', ''); renderAssistant(); }
});
document.addEventListener('submit', (e) => { if (e.target.id !== 'asForm') return; e.preventDefault(); asSend($('asText').value); });
document.addEventListener('keydown', (e) => { if (e.target.id === 'asText' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); asSend(e.target.value); } });
document.addEventListener('change', (e) => { if (e.target.id === 'asProvider') { asSetProv(e.target.value); renderAssistant(); } });

/* ---------- attachments: screenshots (the model looks at the UI) + voice notes in Hindi / English ---------- */
AS.pending = AS.pending || []; AS.fmeta = AS.fmeta || {}; AS.rec = AS.rec || null;
function asAttHtml() {
  if (!AS.pending.length) return '';
  return AS.pending.map((x, i) => `<span class="as-chip ${x.error ? 'bad' : x.id ? '' : 'up'}">${x.kind === 'image' && x.preview ? `<img src="${x.preview}" alt="">` : '<b>🎵</b>'}<span>${esc(x.name)}${x.error ? ` - ${esc(x.error)}` : x.id ? '' : ' - uploading…'}</span><button type="button" data-as-unatt="${i}" title="Remove">✕</button></span>`).join('')
    + `<small class="muted">${AS.pending.some((x) => x.kind === 'audio') ? 'Voice notes are transcribed (Hindi / English) when you send. ' : ''}Add what you want, e.g. "write test cases for this screen".</small>`;
}
function asRenderAtt() { const a = $('asAtt'); if (a) a.innerHTML = asAttHtml(); }
async function asUpload(file, name) {
  const kind = /^image\//.test(file.type) ? 'image' : /^(audio|video\/webm)/.test(file.type) ? 'audio' : '';
  if (!kind) { toast(`Only screenshots and audio can be attached (${file.type || 'unknown type'})`); return; }
  if (file.size > 20 * 1024 * 1024) { toast('That file is bigger than 20 MB'); return; }
  const item = { name: name || file.name || (kind === 'image' ? 'screenshot.png' : 'voice-note.webm'), kind, preview: kind === 'image' ? URL.createObjectURL(file) : '' };
  AS.pending.push(item); asRenderAtt();
  try {
    const r = await api('/api/agent/upload', { method: 'POST', headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(item.name) }, body: file });
    const d = await r.json(); if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
    item.id = d.id; AS.fmeta[d.id] = d;
  } catch (e) { item.error = e.message; }
  asRenderAtt();
}
function asRecTime() { if (!AS.rec) return ''; const s = Math.floor((Date.now() - AS.rec.t0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
async function asToggleRec() {
  if (AS.rec) { AS.rec.mr.stop(); return; }
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('This browser cannot record audio - attach an audio file instead'); return; }
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast('Microphone not allowed - allow it in the browser (lock icon in the address bar), or attach an audio file'); return; }
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined); const parts = [];
  mr.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  mr.onstop = () => {
    stream.getTracks().forEach((t) => t.stop()); clearInterval(AS.rec && AS.rec.timer); AS.rec = null;
    const blob = new Blob(parts, { type: (mr.mimeType || 'audio/webm').split(';')[0] });
    if (blob.size > 1000) asUpload(blob, `voice-note-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${/ogg/.test(blob.type) ? 'ogg' : 'webm'}`);
    renderAssistant();
  };
  mr.start(1000);
  AS.rec = { mr, t0: Date.now(), timer: setInterval(() => { const b = $('asMic'); if (b) b.textContent = `⏹ ${asRecTime()}`; if (AS.rec && Date.now() - AS.rec.t0 > 5 * 60 * 1000) AS.rec.mr.stop(); }, 500) };
  renderAssistant();
}
function asMsgFilesHtml(m) {
  if (!m.files || !m.files.length) return '';
  return `<div class="as-files">${m.files.map((id) => {
    const meta = AS.fmeta[id];
    if (!meta) { if (!AS.fmeta['?' + id]) { AS.fmeta['?' + id] = 1; api(`/api/agent/file?id=${encodeURIComponent(id)}&meta=1`).then((r) => r.ok ? r.json() : null).then((d) => { if (d) { AS.fmeta[id] = d; if (view === 'assistant') { const box = $('asMsgs'); if (box) { const top = box.scrollTop; box.innerHTML = asMessagesHtml(); box.scrollTop = top; } } } }).catch(() => {}); } return '<span class="muted">attachment…</span>'; }
    const src = `${API}/api/agent/file?id=${encodeURIComponent(id)}`;
    if (meta.kind === 'image') return `<a href="${src}" target="_blank" rel="noopener" title="${esc(meta.name)}"><img class="as-shot" src="${src}" alt="Screenshot ${esc(meta.name)}"></a>`;
    const tr = meta.transcript ? `<details class="as-tr" open><summary>Voice note${meta.lang ? ` · ${esc(meta.lang)}` : ''}</summary>${meta.lang && !/english/i.test(meta.lang) ? `<p>${esc(meta.english || '')}</p><p class="muted">${esc(meta.transcript)}</p>` : `<p>${esc(meta.english || meta.transcript)}</p>`}</details>` : meta.error ? `<p class="as-warn">${esc(meta.error)}</p>` : '<p class="muted">transcribing…</p>';
    return `<div class="as-voice"><audio controls preload="none" src="${src}"></audio>${tr}</div>`;
  }).join('')}</div>`;
}
// voice notes get their transcript while the answer is being worked out: refresh the meta when the turn is done
window.addEventListener('ff-agent-done', () => { for (const k of Object.keys(AS.fmeta)) if (AS.fmeta[k] && AS.fmeta[k].kind === 'audio' && !AS.fmeta[k].transcript && !AS.fmeta[k].error) { delete AS.fmeta[k]; delete AS.fmeta['?' + k]; } });
document.addEventListener('click', (e) => {
  if (!e.target.closest('#assistantView')) return;
  if (e.target.closest('#asAttach')) { $('asFile') && $('asFile').click(); return; }
  if (e.target.closest('#asMic')) { asToggleRec(); return; }
  const un = e.target.closest('[data-as-unatt]'); if (un) { const x = AS.pending.splice(Number(un.dataset.asUnatt), 1)[0]; if (x && x.preview) URL.revokeObjectURL(x.preview); asRenderAtt(); }
});
document.addEventListener('change', (e) => { if (e.target.id === 'asFile') { [...e.target.files].forEach((fl) => asUpload(fl)); e.target.value = ''; } });
document.addEventListener('paste', (e) => {
  if (view !== 'assistant' || !e.target.closest || !e.target.closest('#assistantView')) return;
  const fl = [...(e.clipboardData && e.clipboardData.files || [])].filter((x) => /^(image|audio)\//.test(x.type));
  if (!fl.length) return;
  e.preventDefault(); fl.forEach((x) => asUpload(x, x.name && x.name !== 'image.png' ? x.name : `screenshot-${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.png`));
});
document.addEventListener('dragover', (e) => { if (view === 'assistant' && e.target.closest && e.target.closest('.as-main')) { e.preventDefault(); e.target.closest('.as-main').classList.add('drop'); } });
document.addEventListener('dragleave', (e) => { const m = e.target.closest && e.target.closest('.as-main'); if (m && !m.contains(e.relatedTarget)) m.classList.remove('drop'); });
document.addEventListener('drop', (e) => { const m = e.target.closest && e.target.closest('.as-main'); if (!m || view !== 'assistant') return; e.preventDefault(); m.classList.remove('drop'); [...(e.dataTransfer && e.dataTransfer.files || [])].forEach((x) => asUpload(x)); });

/* ---------- the model is chosen PER CHAT: each chat keeps its own (a new chat starts with the last one used) ---------- */
function asProvMap() { try { return JSON.parse(pref('ff-as-chat-prov', '{}')) || {}; } catch { return {}; } }
function asProv() {
  if (!AS.chat) return pref('ff-as-provider', 'auto');
  const m = asProvMap(); if (m[AS.chat.id]) return m[AS.chat.id];
  return AS_MODELS.some(([v]) => v === AS.chat.provider) ? AS.chat.provider : pref('ff-as-provider', 'auto'); // older chats: the model they last used
}
function asSetProv(v, chatId) {
  setPref('ff-as-provider', v); // the default for the next new chat
  const id = chatId || (AS.chat && AS.chat.id); if (!id) return;
  const m = asProvMap(); m[id] = v;
  const keep = Object.keys(m).slice(-200); setPref('ff-as-chat-prov', JSON.stringify(Object.fromEntries(keep.map((k) => [k, m[k]]))));
}

/* ---------- rename a chat: ✎ in the list, or click the title at the top; Enter saves, Esc cancels ---------- */
function asStartRename(id, anchor) {
  const chat = AS.chats.find((c) => c.id === id) || (AS.chat && AS.chat.id === id ? AS.chat : null); if (!chat || !anchor) return;
  const input = document.createElement('input'); input.className = 'search as-ren-input'; input.value = chat.title; input.maxLength = 80; input.setAttribute('aria-label', 'New chat name');
  anchor.replaceWith(input); input.focus(); input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return; done = true;
    const t = input.value.replace(/\s+/g, ' ').trim();
    if (save && t && t !== chat.title) {
      try {
        const r = await api('/api/agent/chat/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, title: t }) });
        const d = await r.json(); if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
        chat.title = d.title; const row = AS.chats.find((c) => c.id === id); if (row) row.title = d.title; if (AS.chat && AS.chat.id === id) AS.chat.title = d.title;
      } catch (e) { toast(`Could not rename: ${e.message}`); }
    }
    renderAssistant();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
  input.addEventListener('blur', () => finish(true));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-as-ren]'); if (!b || !e.target.closest('#assistantView')) return;
  e.preventDefault(); e.stopPropagation();
  // in the list: edit in place of the chat's title text; at the top: edit in place of the title button
  asStartRename(b.dataset.asRen, b.classList.contains('as-title') ? b : (b.closest('.as-item') && b.closest('.as-item').querySelector('[data-as-open] b')));
}, true);
