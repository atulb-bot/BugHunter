/* ============================================================ wallpaper: funnel rings seen from above */
/* ---------- live (animated) wallpapers: one canvas, ~30 fps, paused when the tab is hidden ---------- */
let liveBg = null;
function stopLiveBg() { if (liveBg) { cancelAnimationFrame(liveBg.raf); liveBg = null; } }
function startLiveBg(kind) {
  stopLiveBg();
  const cv = document.querySelector('#wall canvas.livebg'); if (!cv) return;
  const g = cv.getContext('2d'), day = document.documentElement.dataset.theme === 'day';
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, dpr = Math.min(2, devicePixelRatio || 1);
  const size = () => { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; g.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  const C = day ? { bg1: '#EAF0FA', bg2: '#DCE6F7', a: '44,111,214', b: '14,159,106', c: '183,121,31' } : { bg1: '#0B1027', bg2: '#141A33', a: '124,196,255', b: '61,220,151', c: '255,194,71' };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const stars = Array.from({ length: 260 }, () => ({ x: rnd(-1, 1), y: rnd(-1, 1), z: rnd(0.05, 1) }));
  const dots = Array.from({ length: Math.round(Math.min(90, (W * H) / 16000)) }, () => ({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-0.35, 0.35), vy: rnd(-0.35, 0.35) }));
  const bg = () => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, C.bg1); gr.addColorStop(1, C.bg2); g.fillStyle = gr; g.fillRect(0, 0, W, H); };
  const SPD = (() => { try { const v = localStorage.getItem('ff-motion'); return v === null ? 1 : Math.max(0, Number(v) || 0); } catch { return 1; } })();
  const blobs = Array.from({ length: 5 }, (_, i) => ({ x: rnd(0, 1), y: rnd(0, 1), r: rnd(0.25, 0.45), sx: rnd(0.00004, 0.0001) * (i % 2 ? 1 : -1), sy: rnd(0.00003, 0.00008), c: [C.a, C.b, C.c, C.a, C.b][i] }));
  const cols = Math.ceil(W / 18), drops = Array.from({ length: cols }, () => rnd(-40, 0));
  const bubbles = Array.from({ length: 46 }, () => ({ x: rnd(0, W), y: rnd(0, H), r: rnd(4, 26), v: rnd(0.2, 0.9), w: rnd(0, 6.28) }));
  const GLYPHS = 'アイウエオカキクケコ0123456789ABCDEF<>/{}=+*#';
  const frame = (t0) => { const t = t0 * SPD;
    bg();
    if (kind === 'stars') {
      const cx = W / 2, cy = H / 2;
      for (const s of stars) {
        if (!still) { s.z -= 0.0035 * SPD; if (s.z <= 0.02) { s.x = rnd(-1, 1); s.y = rnd(-1, 1); s.z = 1; } }
        const k = 0.9 / s.z, x = cx + s.x * cx * k, y = cy + s.y * cy * k; if (x < 0 || x > W || y < 0 || y > H) { s.z = 1; continue; }
        const r = Math.max(0.4, (1 - s.z) * 2.6); g.fillStyle = `rgba(${s.z > 0.6 ? C.a : C.b},${(1 - s.z) * 0.95 + 0.05})`; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
      }
    } else if (kind === 'waves') {
      const layers = [[C.a, 0.22, 90, 0.0009, 0.0021], [C.b, 0.18, 70, 0.0012, -0.0017], [C.c, 0.12, 55, 0.0015, 0.0013], [C.a, 0.10, 120, 0.0006, -0.0009]];
      layers.forEach(([col, al, amp, f, sp], i) => {
        g.beginPath(); const base = H * (0.45 + i * 0.12);
        for (let x = 0; x <= W; x += 8) { const y = base + Math.sin(x * f * 6 + t * sp) * amp * 0.6 + Math.sin(x * f * 2.3 - t * sp * 0.7) * amp * 0.4; x ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fillStyle = `rgba(${col},${al})`; g.fill();
      });
    } else if (kind === 'network') {
      for (const d of dots) { if (!still) { d.x += d.vx * SPD; d.y += d.vy * SPD; if (d.x < 0 || d.x > W) d.vx *= -1; if (d.y < 0 || d.y > H) d.vy *= -1; } }
      for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
        const dx = dots[i].x - dots[j].x, dy = dots[i].y - dots[j].y, dd = dx * dx + dy * dy;
        if (dd < 22000) { g.strokeStyle = `rgba(${C.a},${(1 - dd / 22000) * 0.45})`; g.lineWidth = 1; g.beginPath(); g.moveTo(dots[i].x, dots[i].y); g.lineTo(dots[j].x, dots[j].y); g.stroke(); }
      }
      for (const d of dots) { g.fillStyle = `rgba(${C.b},0.85)`; g.beginPath(); g.arc(d.x, d.y, 2.2, 0, 6.283); g.fill(); }
    } else if (kind === 'aurora') {
      g.globalCompositeOperation = 'lighter';
      for (const b of blobs) {
        const x = (b.x + Math.sin(t * b.sx * 9) * 0.25) * W, y = (b.y + Math.cos(t * b.sy * 9) * 0.2) * H, r = b.r * Math.max(W, H);
        const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${b.c},${day ? 0.32 : 0.26})`); gr.addColorStop(1, `rgba(${b.c},0)`);
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      }
      g.globalCompositeOperation = 'source-over';
    } else if (kind === 'rain') {
      g.font = '15px "JetBrains Mono", Consolas, monospace';
      for (let i = 0; i < cols; i++) {
        const y = drops[i] * 18;
        for (let k = 0; k < 14; k++) { const yy = y - k * 18; if (yy < -18 || yy > H) continue;
          g.fillStyle = k === 0 ? `rgba(${C.b},0.95)` : `rgba(${i % 5 === 0 ? C.a : C.b},${(1 - k / 14) * 0.45})`;
          g.fillText(GLYPHS[(i * 7 + k * 13 + Math.floor(t / 180)) % GLYPHS.length], i * 18 + 2, yy); }
        if (!still) { drops[i] += 0.22 * SPD; if (drops[i] * 18 - 14 * 18 > H && Math.random() < 0.02) drops[i] = rnd(-20, 0); }
      }
    } else if (kind === 'bubbles') {
      for (const b of bubbles) {
        if (!still) { b.y -= b.v * SPD; b.x += Math.sin(t / 900 + b.w) * 0.3 * SPD; if (b.y < -b.r) { b.y = H + b.r; b.x = rnd(0, W); } }
        const gr = g.createRadialGradient(b.x - b.r / 3, b.y - b.r / 3, 1, b.x, b.y, b.r);
        gr.addColorStop(0, `rgba(255,255,255,${day ? 0.5 : 0.25})`); gr.addColorStop(1, `rgba(${b.r > 15 ? C.a : C.b},0.10)`);
        g.fillStyle = gr; g.beginPath(); g.arc(b.x, b.y, b.r, 0, 6.283); g.fill();
        g.strokeStyle = `rgba(${C.a},0.35)`; g.lineWidth = 1; g.stroke();
      }
    } else if (kind === 'grid') {
      const hz = H * 0.55, cx = W / 2;
      const sun = g.createLinearGradient(0, hz - 220, 0, hz); sun.addColorStop(0, `rgba(${C.c},0.85)`); sun.addColorStop(1, 'rgba(255,90,140,0.75)');
      g.fillStyle = sun; g.beginPath(); g.arc(cx, hz, 170, Math.PI, 0); g.fill();
      for (let i = 0; i < 7; i++) { g.fillStyle = C.bg1; g.fillRect(cx - 180, hz - 20 - i * 18, 360, 3 + i * 0.8); }
      g.strokeStyle = `rgba(${day ? C.a : '255,90,170'},0.55)`; g.lineWidth = 1.2;
      for (let i = -14; i <= 14; i++) { g.beginPath(); g.moveTo(cx + i * 30, hz); g.lineTo(cx + i * 30 * 9, H); g.stroke(); }
      const off = (t / 40) % 1;
      for (let k = 0; k < 18; k++) { const z = (k + off) / 18, y = hz + Math.pow(z, 2.2) * (H - hz); g.globalAlpha = Math.min(1, z * 1.6); g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.globalAlpha = 1;
    } else { // vortex
      const cx = W * 0.5, cy = H * 0.62;
      for (let i = 0; i < 26; i++) {
        const k = i / 25, rx = 40 + k * k * W * 0.75, ry = 14 + k * k * H * 0.42, rot = (still ? 0 : t * 0.00008) * (i % 2 ? 1 : -1) * (1 + k);
        g.save(); g.translate(cx, cy - k * 60); g.rotate(rot); g.strokeStyle = `rgba(${i % 3 === 0 ? C.b : C.a},${0.08 + (1 - k) * 0.4})`; g.lineWidth = 1 + k * 1.6;
        g.setLineDash(i % 4 === 1 ? [14, 10] : []); g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, 6.283); g.stroke(); g.restore();
      }
      g.setLineDash([]); g.fillStyle = `rgba(${C.b},0.5)`; g.beginPath(); g.ellipse(cx, cy, 46, 15, 0, 0, 6.283); g.fill();
    }
  };
  const state = { raf: 0, last: 0 };
  const loop = (t) => { state.raf = requestAnimationFrame(loop); if (document.hidden || t - state.last < 33) return; state.last = t; frame(t); };
  frame(0);
  if (!still) state.raf = requestAnimationFrame(loop);
  liveBg = state;
  window.onresize = () => { size(); frame(performance.now()); };
}

/* ---------- wallpapers (generated, no downloads) ---------- */
// url('...') with every quote encoded, so it is safe inside style="..." attributes
const svgUrl = (inner, w = 1600, h = 1000) => `url('data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' preserveAspectRatio='xMidYMid slice'>${inner}</svg>`).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}')`;
function ringsSvg(day) {
  let out = '';
  for (const [cx, cy, sc] of [[1260, 860, 1], [230, 110, .62], [980, -40, .45]]) for (let i = 1; i <= 20; i++) {
    const r = i * 34 * sc; let d = '';
    for (let k = 0; k <= 96; k++) { const a = (k / 96) * Math.PI * 2, w = 1 + .055 * Math.sin(a * 3 + i * .7) + .035 * Math.sin(a * 5 - i * 1.3);
      d += (k ? 'L' : 'M') + (cx + Math.cos(a) * r * 1.45 * w).toFixed(1) + ' ' + (cy + Math.sin(a) * r * .82 * w).toFixed(1); }
    const major = i % 5 === 0;
    out += `<path d="${d}Z" fill="none" stroke="${day ? (major ? '#A9BBE2' : '#CFDAF0') : (major ? '#34447E' : '#222B55')}" stroke-width="${major ? 1.5 : 1}"/>`;
  }
  return svgUrl(out);
}
function vortexSvg(day) {
  let out = `<defs><radialGradient id='g' cx='50%' cy='58%' r='60%'><stop offset='0' stop-color='${day ? '#FFFFFF' : '#2B3F8F'}'/><stop offset='1' stop-color='${day ? '#DCE6F7' : '#0B1027'}'/></radialGradient></defs><rect width='1600' height='1000' fill='url(#g)'/>`;
  for (let i = 0; i < 34; i++) { const t = i / 33, rx = 60 + t * t * 1300, ry = 22 + t * t * 470, y = 600 - t * 90;
    const c = day ? `rgba(44,111,214,${(0.10 + t * 0.25).toFixed(2)})` : `rgba(124,196,255,${(0.08 + (1 - t) * 0.35).toFixed(2)})`;
    out += `<ellipse cx='800' cy='${y.toFixed(0)}' rx='${rx.toFixed(0)}' ry='${ry.toFixed(0)}' fill='none' stroke='${c}' stroke-width='${(0.8 + t * 1.4).toFixed(1)}'/>`; }
  out += `<ellipse cx='800' cy='600' rx='70' ry='24' fill='#3DDC97' opacity='.55'/>`;
  return svgUrl(out);
}
function horizonSvg(day) {
  const top = day ? '#F4E9FF' : '#1A0F3A', mid = day ? '#FFE3D1' : '#3B1553', sun1 = day ? '#FFB36B' : '#FF7A59', sun2 = day ? '#FF6FA5' : '#FF3D8B', line = day ? 'rgba(122,74,190,.35)' : 'rgba(255,94,170,.55)', ground = day ? '#EFE6FF' : '#120A2B';
  let out = `<defs><linearGradient id='sky' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${top}'/><stop offset='1' stop-color='${mid}'/></linearGradient>
    <linearGradient id='sun' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${sun1}'/><stop offset='1' stop-color='${sun2}'/></linearGradient></defs>
    <rect width='1600' height='600' fill='url(#sky)'/><circle cx='800' cy='600' r='210' fill='url(#sun)' opacity='.9'/>`;
  for (let i = 0; i < 7; i++) out += `<rect x='560' y='${(500 + i * 15).toFixed(0)}' width='480' height='${(3 + i * 1.4).toFixed(1)}' fill='${mid}'/>`;
  out += `<rect x='0' y='600' width='1600' height='400' fill='${ground}'/>`;
  for (let i = 0; i < 16; i++) { const y = 600 + Math.pow(i / 15, 2.2) * 400; out += `<line x1='0' y1='${y.toFixed(0)}' x2='1600' y2='${y.toFixed(0)}' stroke='${line}' stroke-width='1.2'/>`; }
  for (let i = -24; i <= 24; i++) out += `<line x1='${800 + i * 12}' y1='600' x2='${800 + i * 120}' y2='1000' stroke='${line}' stroke-width='1.1'/>`;
  return svgUrl(out);
}
const ownImg = () => { try { return localStorage.getItem('ff-wall-img') || ''; } catch { return ''; } };
const WALLPAPERS = {
  plain:   { name: 'Plain (default)', make: () => '' },
  bughunter: { name: 'BugHunter', make: () => '<div class="layer bh-wall"></div><div class="bh-wall-shade"></div>' },
  aurora:  { name: 'Aurora', make: (day) => `<div class="stars" ${day ? 'hidden' : ''}></div>
      <div class="blob" style="width:60vw;height:60vw;left:-10vw;top:-20vw;background:${day ? '#9CC4FF' : '#1F6FFF'}"></div>
      <div class="blob" style="width:50vw;height:50vw;right:-12vw;top:10vh;background:${day ? '#A6F0CF' : '#16C28A'};animation-duration:32s"></div>
      <div class="blob" style="width:45vw;height:45vw;left:25vw;bottom:-25vw;background:${day ? '#FFD6A6' : '#8B3DFF'};animation-duration:38s"></div><div class="shade"></div>` },
  vortex:  { name: 'Vortex', make: (day) => `<div class="layer" style="inset:0;background-image:${vortexSvg(day)}"></div><div class="stars" ${day ? 'hidden' : ''}></div>` },
  horizon: { name: 'Horizon', make: (day) => `<div class="layer" style="inset:0;background-image:${horizonSvg(day)}"></div><div class="shade"></div>` },
  rings:   { name: 'Funnel rings', make: (day) => `<div class="layer" style="background-image:${ringsSvg(day)}"></div>` },
  'live-stars':   { name: 'Live: Starfield', live: 'stars', make: () => '<canvas class="livebg"></canvas>' },
  'live-waves':   { name: 'Live: Waves', live: 'waves', make: () => '<canvas class="livebg"></canvas>' },
  'live-network': { name: 'Live: Network', live: 'network', make: () => '<canvas class="livebg"></canvas>' },
  'live-vortex':  { name: 'Live: Funnel vortex', live: 'vortex', make: () => '<canvas class="livebg"></canvas>' },
  'live-aurora':  { name: 'Live: Aurora', live: 'aurora', make: () => '<canvas class="livebg"></canvas>' },
  'live-rain':    { name: 'Live: Code rain', live: 'rain', make: () => '<canvas class="livebg"></canvas>' },
  'live-bubbles': { name: 'Live: Bubbles', live: 'bubbles', make: () => '<canvas class="livebg"></canvas>' },
  'live-grid':    { name: 'Live: Retro grid', live: 'grid', make: () => '<canvas class="livebg"></canvas>' },
  own:     { name: 'Your image', make: (day) => ownImg() ? `<div class="layer" style="inset:0;background-image:url('${ownImg()}')"></div><div class="shade"></div>` : WALLPAPERS.aurora.make(day) },
};
const videoWall = (file) => ({ name: '▶ ' + file.replace(/\.(mp4|webm)$/i, '').replace(/^mylivewallpapers[-_]com[-_]/i, '').replace(/[-_]+/g, ' ').slice(0, 28), video: file,
  make: () => `<video class="livebg" autoplay muted loop playsinline preload="auto" src="${(location.protocol.startsWith('http') ? '' : 'http://localhost:4178') + '/dashboard/wallpapers/' + encodeURIComponent(file)}"></video><div class="shade"></div>` });
// the clean look (v2) starts on a plain background; a wallpaper can still be picked in Settings -> Appearance
(() => { try { if (localStorage.getItem('ff-look-v2') !== '1') { localStorage.setItem('ff-wall', 'plain'); localStorage.setItem('ff-glass', 'solid'); localStorage.setItem('ff-look-v2', '1'); } } catch {} })();
(() => { try { if (localStorage.getItem('ff-bh-wall-v1') !== '1') { localStorage.setItem('ff-wall', 'bughunter'); localStorage.setItem('ff-bh-wall-v1', '1'); if (localStorage.getItem('ff-glass') === 'solid') localStorage.setItem('ff-glass', 'normal'); } } catch {} })();
let wallChoice = (() => { try { return localStorage.getItem('ff-wall') || 'plain'; } catch { return 'plain'; } })();
if (wallChoice.startsWith('video:')) WALLPAPERS[wallChoice] = videoWall(wallChoice.slice(6)); // works before the list has loaded
if (!WALLPAPERS[wallChoice]) wallChoice = 'plain';
/** Adds every video in dashboard/wallpapers/ to the wallpaper choices. */
async function loadVideoWalls() {
  try { const list = await (await fetch((location.protocol.startsWith('http') ? '' : 'http://localhost:4178') + '/api/wallpapers')).json();
    for (const v of list) WALLPAPERS['video:' + v.file] = videoWall(v.file);
    if (typeof renderWallPicker === 'function') renderWallPicker(); if (typeof renderSettings === 'function' && document.body.dataset.view === 'settings') renderSettings();
  } catch {}
}
loadVideoWalls();
function wallpaper() { try { wallpaperInner(); } catch (e) { console.warn('wallpaper:', e); try { stopLiveBg(); } catch {} } }
function wallpaperInner() {
  const day = document.documentElement.dataset.theme === 'day';
  stopLiveBg();
  // "plain" = the flat clean look; any other wallpaper: the page and panels become see-through (styles.css [data-wall="on"])
  document.documentElement.dataset.wall = wallChoice === 'plain' ? 'plain' : 'on';
  document.getElementById('wall').innerHTML = WALLPAPERS[wallChoice].make(day);
  if (WALLPAPERS[wallChoice].live) startLiveBg(WALLPAPERS[wallChoice].live);
}
function renderWallPicker() {
  const day = document.documentElement.dataset.theme === 'day';
  const thumb = (k) => k === 'bughunter' ? "url('assets/bughunter.png') center/contain no-repeat, #0B1027" : k === 'rings' ? ringsSvg(day) : k === 'vortex' ? vortexSvg(day) : k === 'horizon' ? horizonSvg(day)
    : k === 'aurora' ? (day ? 'linear-gradient(135deg,#9CC4FF,#A6F0CF,#FFD6A6)' : 'linear-gradient(135deg,#1F6FFF,#16C28A,#8B3DFF)')
    : k === 'live-stars' ? 'radial-gradient(circle at 50% 50%, #7CC4FF 0 1px, transparent 2px) 0 0/14px 14px, radial-gradient(circle at 30% 70%, #3DDC97 0 1px, transparent 2px) 0 0/22px 22px, #0B1027'
    : k === 'live-waves' ? 'linear-gradient(170deg, transparent 50%, rgba(124,196,255,.5) 51% 62%, rgba(61,220,151,.45) 63% 74%, rgba(255,194,71,.35) 75%), #0B1027'
    : k === 'live-network' ? 'linear-gradient(35deg, transparent 48%, rgba(124,196,255,.6) 49% 51%, transparent 52%), linear-gradient(-25deg, transparent 48%, rgba(124,196,255,.5) 49% 51%, transparent 52%), radial-gradient(circle, #3DDC97 0 2px, transparent 3px) 0 0/18px 18px, #0B1027'
    : k === 'live-vortex' ? 'repeating-radial-gradient(ellipse at 50% 65%, rgba(124,196,255,.55) 0 1px, transparent 2px 9px), #0B1027'
    : k === 'live-aurora' ? 'radial-gradient(circle at 30% 40%, rgba(61,220,151,.6), transparent 50%), radial-gradient(circle at 70% 60%, rgba(124,196,255,.6), transparent 50%), #0B1027'
    : k === 'live-rain' ? 'repeating-linear-gradient(90deg, rgba(61,220,151,.55) 0 2px, transparent 2px 9px), #050A18'
    : k === 'live-bubbles' ? 'radial-gradient(circle at 30% 70%, rgba(255,255,255,.35) 0 6px, transparent 7px) 0 0/26px 26px, #0B1027'
    : k === 'live-grid' ? 'radial-gradient(circle at 50% 55%, #FFC247 0 18%, transparent 19%), repeating-linear-gradient(0deg, rgba(255,90,170,.5) 0 1px, transparent 1px 8px), #120A26'
    : ownImg() ? `url('${ownImg()}')` : 'repeating-linear-gradient(45deg,rgba(127,127,127,.25) 0 8px,transparent 8px 16px)';
  const wpPop = document.getElementById('wpPop'); if (!wpPop) return; // the picker lives in Settings -> Appearance now (index.html keeps #wpFile)
  wpPop.innerHTML = `<h4>Wallpaper</h4><div class="wp-grid">${Object.entries(WALLPAPERS).map(([k, w]) =>
    `<button class="wp-opt" role="menuitemradio" aria-checked="${k === wallChoice}" data-wp="${k}">${w.video ? `<i style="background:#000"><video muted loop autoplay playsinline preload="metadata" src="${(location.protocol.startsWith('http') ? '' : 'http://localhost:4178') + '/dashboard/wallpapers/' + encodeURIComponent(w.video)}#t=1" style="width:100%;height:100%;object-fit:cover"></video></i>` : `<i style="${w.live ? 'background' : 'background-image'}:${thumb(k)}"></i>`}${w.name}</button>`).join('')}</div>
    <div class="wp-own">Use your own picture (JPG or PNG, up to about 3 MB):<br><label class="hbtn">Choose image<input type="file" id="wpFile" accept="image/*" hidden></label></div>`;
}
document.addEventListener('click', (e) => {
  const pop = document.getElementById('wpPop'), btn = document.getElementById('wpBtn');
  if (pop && btn && e.target.closest('#wpBtn')) { const open = pop.hidden; if (open) renderWallPicker(); pop.hidden = !open; btn.setAttribute('aria-expanded', String(open)); return; }
  const opt = e.target.closest('.wp-opt');
  if (opt && opt.dataset.wp) {
    if (opt.dataset.wp === 'own' && !ownImg()) { document.getElementById('wpFile').click(); return; }
    wallChoice = opt.dataset.wp; try { localStorage.setItem('ff-wall', wallChoice); } catch {}
    // solid panels would hide the wallpaper completely: switch Glass to Normal (once you can change it back in Appearance)
    if (wallChoice !== 'plain' && pref('ff-glass', 'normal') === 'solid') { setPref('ff-glass', 'normal'); applyLook(); toast('Glass set to Normal so the wallpaper shows - change it in Settings -> Appearance'); }
    wallpaper(); renderWallPicker(); return;
  }
  if (pop && btn && !e.target.closest('.wp-wrap')) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
});
document.addEventListener('change', (e) => {
  if (e.target.id !== 'wpFile' || !e.target.files[0]) return;
  const f = e.target.files[0];
  if (f.size > 3.5 * 1024 * 1024) { alert('That picture is over about 3 MB. Please pick a smaller one.'); return; }
  const r = new FileReader();
  r.onload = () => { try { localStorage.setItem('ff-wall-img', r.result); localStorage.setItem('ff-wall', 'own'); wallChoice = 'own'; } catch { alert('Could not save that picture - try a smaller one.'); return; } wallpaper(); renderWallPicker(); };
  r.readAsDataURL(f);
});
const savedTheme = (() => { try { return localStorage.getItem('ff-theme'); } catch { return null; } })();
document.documentElement.dataset.theme = savedTheme === 'day' ? 'day' : 'night';
wallpaper();
function applyThemeButton() { $('themeBtn').textContent = document.documentElement.dataset.theme === 'day' ? 'Night theme' : 'Day theme'; }
document.addEventListener('DOMContentLoaded', applyThemeButton);
document.getElementById('themeBtn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'day' ? 'night' : 'day';
  document.documentElement.dataset.theme = next; try { localStorage.setItem('ff-theme', next); } catch {}
  wallpaper(); applyThemeButton(); const wp = document.getElementById('wpPop'); if (wp && !wp.hidden) renderWallPicker();
};
// hamburger: show / hide the flow list (remembered)
(function () {
  let open = true; try { open = localStorage.getItem('ff-lib') !== 'closed'; } catch {}
  const apply = () => { document.body.classList.toggle('lib-open', open); document.getElementById('burger').setAttribute('aria-expanded', String(open)); };
  apply();
  document.getElementById('burger').onclick = () => { open = !open; try { localStorage.setItem('ff-lib', open ? 'open' : 'closed'); } catch {} apply(); };
})();

/* ============================================================ flows in plain words */
const IS_CONTINUE = (n) => n === 'funnel:only' || /^funnel:(oneclick|regular)-path\d$/.test(n);
/* Favourites: the flows you star (★, kept in this browser) + your most-run flows (counted from the run history). */
const favPinned = () => new Set(pref('ff-favs', '').split(',').filter(Boolean));
function toggleFav(name) { const f = favPinned(); f.has(name) ? f.delete(name) : f.add(name); setPref('ff-favs', [...f].join(',')); }
let _rc = null, _rcKey = '';
function runCounts() {
  const key = runs.length + ':' + (runs[0] ? runs[0].id : '');
  if (_rc && _rcKey === key) return _rc;
  const c = {}; for (const r of runs) if (r.script && r.script !== '__setup') c[r.script] = (c[r.script] || 0) + 1;
  _rcKey = key; return (_rc = c);
}
const MOST_RUN_MAX = 8;
function mostRun() { const c = runCounts(); return Object.keys(c).filter((n) => c[n] >= 2 && !HIDDEN.has(n) && scripts.some((x) => x.name === n)).sort((a, b) => c[b] - c[a]).slice(0, MOST_RUN_MAX); }
const isFav = (n) => favPinned().has(n) || mostRun().includes(n);
const favRank = (n) => (favPinned().has(n) ? -1e6 : 0) - (runCounts()[n] || 0);
const favStar = (name, label) => { const on = favPinned().has(name);
  return `<button class="favstar${on ? ' on' : ''}" type="button" data-fav="${esc(name)}" aria-pressed="${on}" title="${on ? 'Remove from Favourites' : 'Add to Favourites'}" aria-label="${on ? 'Remove' : 'Add'} ${esc(label)} ${on ? 'from' : 'to'} Favourites">${on ? '★' : '☆'}</button>`; };
function onFavClick(e) { const b = e.target.closest('[data-fav]'); if (!b) return false; e.stopPropagation(); toggleFav(b.dataset.fav);
  renderFlows(); renderSideCats(); const bb = $('boardBody'); if (bb && boardMode) bb.innerHTML = boardTiles(); return true; }

const IS_TRACKING = (n) => n === 'check:tracking' || n.startsWith('track:');
const GROUPS = [
  { id: 'fav', title: 'Favourites', test: (n) => isFav(n),
    intro: 'Your starred flows (press ☆ on any flow) and the flows you run most, counted from the run history.' },
  // the White label module: only the essential flows listed in flows.json ("whitelabel"); the main suite keeps every flow
  { id: 'wl', title: 'White label', env: 'whitelabel', test: (n) => WL.flows.includes(n),
    intro: 'The essential flows, run on the client\'s white-label app with the client login (Settings -> White label). Runs started here always use the white-label app; their results are kept apart from the main suite.' },
  { id: 'funnel', title: 'Funnel', test: (n) => n.startsWith('funnel:') && !IS_CONTINUE(n) },
  { id: 'continue', title: 'Continue after a failure', test: IS_CONTINUE,
    intro: 'For when a run broke part-way: carry on with products or a funnel that already exist, without building everything again.' },
  { id: 'musd', title: 'Membership USD', test: (n) => n.startsWith('membership:') },
  { id: 'minr', title: 'Membership INR', test: (n) => n.startsWith('membership-inr:') },
  { id: 'single', title: 'Single product', test: (n) => n.startsWith('single:') },
  { id: 'basic', title: 'Basic flows', test: (n) => n.startsWith('optin:') || n.startsWith('split:') || n.startsWith('combo:') || n.startsWith('purchase:') || n.startsWith('captcha:'), intro: 'Email opt-in, captcha forms, split tests, combined flows and purchases on an existing page (several features in one run, e.g. a single product with a split test and FlexiProof).' },
  { id: 'quizblog', title: 'Quiz & Blog', test: (n) => n.startsWith('quiz:') || n.startsWith('blog:'), intro: 'Flexi Quiz Funnel and Flexi Blogs: build a quiz / blog with different details every run, publish, visitors take the quiz, SEO and speed of the live blog. Test account.' },
  { id: 'trial', title: 'Free trial', test: (n) => n.startsWith('trial:') },
  { id: 'apps', title: 'Apps', test: (n) => n.startsWith('app:'), intro: 'Flexi apps (FlexiProof, FlexiViral): each opens Apps from the dashboard and launches the app. Steps are added as selectors are ready.' },
  { id: 'affiliate', title: 'Affiliate', test: (n) => n.startsWith('affiliate:'), intro: 'Production only. Vendor + affiliate accounts in Settings -> Affiliate testing. Every buyer is a brand-new browser (no cookies); attribution is checked in each affiliate\'s "My Affiliate Sales". Order: Enable -> Join -> cookie tests.' },
  { id: 'inspect', title: 'Inspect', test: (n) => n.startsWith('inspect:'), intro: 'Read-only: what a product has set up (gateways, pages, bumps, rules, cart abandonment), or which pages a project has.' },
  { id: 'coupon', title: 'Coupons', test: (n) => n.startsWith('coupon:'), intro: 'Products -> Coupons: create coupons (percentage, fixed amount, disabled) and check each is listed.' },
  { id: 'tickets', title: 'FlexiTickets', test: (n) => n.startsWith('tickets:'), intro: 'FlexiTickets helpdesk app (Apps -> Flexi Ticket): every test case is a checklist line (✅ pass / ❌ fail / ⚠️ blocked or manual). Test records are named QA BH <run> and removed at the end. npm run tickets:sheet builds the test-case sheet + report from the last runs. Test account.' },
  { id: 'bump', title: 'Bumps', test: (n) => n.startsWith('bump:'), intro: 'Products -> Bumps: one bump per bump template, or the rotation check. Every flow that creates bumps now gives each bump the next unused template (BUMP_TEMPLATE=off = old default design).' },
  { id: 'maint', title: 'Maintenance', test: (n) => n.startsWith('maint:'), intro: 'Housekeeping: find the projects, products and funnels the tests created, and delete them (only test data, only after you confirm).' },
  { id: 'check', title: 'Check existing', test: (n) => (n.startsWith('check:') && !IS_TRACKING(n)) || n === 'purchase:multi', intro: 'Read-only: looks at something that already exists and reports what is there and what is missing. Nothing is edited, published, submitted or bought - except "Several purchases on the same checkout", which buys in test mode on your existing checkout.' },
  { id: 'tracking', title: 'Tracking & backend', test: (n) => IS_TRACKING(n), intro: 'Meta Pixel + Conversions API on live pages (every hit to Meta is blocked, so no test events reach the dataset) and whether FlexiFunnels really saved a lead / order. Backend check from the terminal: npm run check:backend.' },
  { id: 'saved', title: 'BugHunter tests', test: (n) => n.startsWith('saved:'), intro: 'Tests made by Flexi BugHunter: new tests it wrote, fixed copies of main-suite tests, or a flow saved with its account and values. BugHunter never changes the main suite - its work always lands here. They run like any other flow (queue, schedules, history, triage).' },
  { id: 'custom', title: 'Imported', test: (n) => n.startsWith('custom:'), intro: 'Scripts imported with the Import test button (or npm run import). Saved in tests/imported/.' },
];
/* Flow cards (title, description, steps, tags, fields asked before a run), the npm-script prefixes the dashboard lists
   and the hidden scripts all live in flows.json - shared with server.js. Edit that file to change a card. */
let FLOWS = {}, HIDDEN = new Set(), FLOW_PREFIXES = [], SECTIONS = [], WL = { flows: [], area: {} };
async function loadFlows() {
  try {
    const f = await (await fetch('flows.json', { cache: 'no-store' })).json();
    FLOWS = f.flows || {}; HIDDEN = new Set(f.hidden || []); FLOW_PREFIXES = f.prefixes || []; SECTIONS = f.sections || [];
    WL = { flows: (f.whitelabel && f.whitelabel.flows) || [], area: (f.whitelabel && f.whitelabel.area) || {} };
  } catch { FLOWS = {}; }
}
/* Environments: every run records the profile it used (user / test / whitelabel). The White label module only looks at
   white-label runs, the main suite only at the others - so the two never mix their results. */
const runEnv = (r) => (r && (r.profile || (r.options && r.options.profile))) || 'user';
const isWlRun = (r) => runEnv(r) === 'whitelabel';
const groupEnvOk = (r, g = group) => (g === 'wl' ? isWlRun(r) : !isWlRun(r));
const isWlOnly = (n) => n.startsWith('wl:'); // white-label-only checks are not part of the main suite
const listed = () => scripts.filter((s) => !HIDDEN.has(s.name) && s.name !== '__setup');
const ENV_LABEL = { user: 'Main', test: 'Main · Test account', whitelabel: 'White label' };
/** The white-label module's records: each flow's latest white-label run -> passed / failed / stopped / not run. */
function wlSummary() {
  const flows = WL.flows.filter((n) => scripts.some((s) => s.name === n));
  const rows = flows.map((n) => { const r = runs.find((x) => x.script === n && isWlRun(x) && x.status !== 'running');
    const st = running && running.script === n && isWlRun(running) ? 'running' : r ? r.status : 'none'; return { n, r, st }; });
  const c = { total: rows.length, passed: 0, failed: 0, stopped: 0, running: 0, none: 0 };
  for (const x of rows) c[x.st] = (c[x.st] || 0) + 1;
  return { rows, c };
}
let wlInfo = null;
async function loadWlInfo() { if (API === null) return; try { wlInfo = await (await api('/api/whitelabel')).json(); } catch { wlInfo = null; } }
const flowPrefixRe = () => new RegExp(`^(${(FLOW_PREFIXES.length ? FLOW_PREFIXES : ['funnel', 'membership', 'single']).map((x) => x.replace(/[^\w-]/g, '')).join('|')}):`);
function meta(name) {
  const f = FLOWS[name];
  if (f) return { t: f.t, d: f.d || '', s: f.s || [], tags: f.tags || [], fields: f.fields || [], short: f.short || '', section: f.section || '' };
  if (name.startsWith('gen:')) return { t: `Generated test: ${name.slice(4)}`, d: 'Written by Flexi BugHunter, not reviewed yet (generated/).', s: [], tags: ['Generated'], fields: [] };
  if (name.startsWith('custom:')) return { t: (window.importedMeta && window.importedMeta[name] && window.importedMeta[name].title) || name.slice(7), d: 'Imported script (tests/imported/).', s: [], tags: ['Imported'], fields: [] };
  return { t: name, d: '', s: [], tags: [], fields: [] };
}
const PROBLEM_TEXT = {
  'tools-missing': { title: 'The test tools are not installed in this folder', what: 'This copy of the project was never set up, so Playwright could not start. No test ran.', fix: 'Press "Set up now". It installs everything this folder needs (a few minutes, once). Runs started from here also do this automatically.', setup: true },
  'browser-missing': { title: 'The test browser is not installed', what: 'The test tools are here, but the Chromium browser they drive has not been downloaded yet.', fix: 'Press "Set up now" to download it (once), then run the flow again.', setup: true },
  'node-missing': { title: 'Node.js was not found on this computer', what: 'The runner needs Node.js to start the tests.', fix: 'Install Node.js (LTS) from nodejs.org, close and reopen VS Code, then start the dashboard again.' },
  'offline': { title: 'Could not download the test tools', what: 'Setup needs the internet, and the download failed.', fix: 'Check the internet connection (or VPN / proxy) and press "Set up now" again.', setup: true },
};
function problemOf(v) {
  const s = v.summary || {};
  if (s.problem) return s.problem;
  if (v.status === 'running' || v.status === 'passed') return null;
  const txt = logLines.join('\n');
  if (/Failed to install browsers|Download failed|npm ERR! code (ENOTFOUND|ECONNRESET|ETIMEDOUT)/i.test(txt)) return 'offline';
  if (/'playwright' is not recognized|playwright: (command )?not found|Cannot find module '@playwright\/test'/i.test(txt)) return 'tools-missing';
  if (/Executable doesn't exist|download new browsers/i.test(txt)) return 'browser-missing';
  if (/'(npm|npx|node)' is not recognized/i.test(txt)) return 'node-missing';
  return null;
}
function problemHtml(code) {
  const p = PROBLEM_TEXT[code]; if (!p) return '';
  return `<section class="problem" role="alert"><h3>${esc(p.title)}</h3><p>${esc(p.what)}</p><div class="fix"><b>How to fix</b>${esc(p.fix)}</div>
    ${p.setup && API !== null && !running ? '<button class="btn go" data-action="setup">Set up now</button>' : ''}</section>`;
}

/* ============================================================ state + API */
let API = null, scripts = [], runs = [], running = null, viewing = null, logLines = [], onlyKey = (() => { try { return localStorage.getItem('ff-onlykey') !== '0'; } catch { return true; } })(), tick = null, reportHref = '../playwright-report/index.html';
let group = 'funnel', lastFrame = null, liveMode = 'screen', liveNote = '', ready = true;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** A status used as a CSS class: letters, digits, - and _ only (statuses can come from imported team reports). */
const cls = (s) => String(s ?? '').replace(/[^\w-]/g, '');
const dur = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}h ` : '') + (s >= 60 ? `${Math.floor((s % 3600) / 60)}m ` : '') + `${s % 60}s`;
const when = (t) => new Date(t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
function notify(title, sub, ok, kind) {
  const n = document.createElement('div');
  n.className = 'notice ' + (kind || (ok ? 'ok' : 'bad'));
  n.innerHTML = `<span class="ic">${kind === 'wait' ? '✋' : ok ? '✓' : '!'}</span><div><b>${esc(title)}</b><small>${esc(sub)}</small></div>`;
  $('notes').appendChild(n);
  setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 350); }, 7000);
}
let lastManual = null;
document.addEventListener('click', async (e) => { const b = e.target.closest('[data-action="continue"]'); if (!b || b.disabled) return;
  b.disabled = true; b.textContent = 'Continuing…'; await api('/api/continue', { method: 'POST' }).catch(() => {}); });
let seenTests = 0, doneSteps = new Set(), celebrate = null, animateNext = false;
function toast(m) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 4500); }
const api = (p, o) => fetch(API + p, { cache: 'no-store', ...o });

async function findServer() {
  for (const base of ['', 'http://localhost:4178', 'http://127.0.0.1:4178']) {
    try { const r = await fetch(base + '/api/health', { cache: 'no-store' }); if (r.ok) return { base, health: await r.json() }; } catch {}
  }
  return null;
}

async function boot() {
  await loadFlows();
  const found = await findServer();
  if (found) {
    API = found.base;
    liveMode = found.health.liveMode || 'screen';
    ready = found.health.ready !== false;
    liveWorker = found.health.liveWorker || 0;
    queueItems = found.health.queue || [];
    scripts = await (await api('/api/scripts')).json();
    try { window.importedMeta = await (await api('/api/imported')).json(); } catch {}
    runs = await (await api('/api/runs')).json();
    if (found.health.running) { running = { ...found.health.running, status: 'running' }; viewing = running; }
    try { const f = await (await api('/api/frame')).json(); if (f && f.data) lastFrame = f; } catch {}
    listen();
  } else {
    try { const pkg = await (await fetch('../package.json', { cache: 'no-store' })).json();
      scripts = Object.entries(pkg.scripts || {}).filter(([k]) => flowPrefixRe().test(k)).map(([name, command]) => ({ name, command })); } catch {}
    try { runs = await (await fetch('runs/index.json', { cache: 'no-store' })).json(); } catch { runs = []; }
  }
  reportHref = (API ? `${API || ''}/playwright-report/index.html` : '../playwright-report/index.html');
  if ($('reportLink')) $('reportLink').href = reportHref;
  setConn();
  setMode(liveMode, false);
  renderTabs(); renderFlows(); renderStats();
  if (viewing) { await loadLog(viewing.id); startTick(); }
  else if (runs[0]) await openRun(runs[0].id, true);
  // nothing running: open on the board of the last category used
  const lastGroup = pref('ff-group', 'funnel'); if (GROUPS.some((g) => g.id === lastGroup)) group = lastGroup;
  boardMode = !running;
  await Promise.all([loadWlInfo(), loadBugs()]); // open bugs: nav badge + the overview strip
  renderStage(); renderLive();
}

function renderStats() {
  const el = $('stats'); if (!el) return;
  const real = runs.filter((r) => r.script !== '__setup');
  if (!real.length) { el.innerHTML = ''; return; }
  const last = real[0];
  const recent = real.slice(0, 20), passed = recent.filter((r) => r.status === 'passed').length;
  const today = real.filter((r) => new Date(r.started).toDateString() === new Date().toDateString()).length;
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const pct = Math.round((passed / recent.length) * 100);
  el.innerHTML = `<div class="stat ${last.status === 'passed' ? 'good' : last.status === 'running' ? '' : 'bad'}"><b>${esc(STATUS[last.status] || last.status)}</b><span>last run, ${ago(last.started)}</span></div>
    <div class="stat ${pct >= 80 ? 'good' : pct < 50 ? 'bad' : ''}"><b>${pct}%</b><span>passed, last ${recent.length}</span></div>
    <div class="stat"><b>${today}</b><span>runs today</span></div>`;
}
const isWaiting = () => !!(running && running.summary && running.summary.waitingForClose);
async function stopOrFinish() {
  if (isWaiting()) {
    await api('/api/finish', { method: 'POST' }).catch(() => {});
    toast('Finishing: the test closes its browser and is saved as passed');
  } else {
    // Stop = only this run (the queue goes on with the next flow); with flows queued, ask whether to clear them too
    const n = queueItems.length;
    const all = n > 0 && confirm(`${n} more flow${n === 1 ? ' is' : 's are'} queued.\n\nOK = Stop all (this run AND the queue)\nCancel = stop only this run (the queue goes on)`);
    await api(`/api/stop${all ? '?all=1' : ''}`, { method: 'POST' }).catch(() => {});
    if (n && !all) toast('Stopped this run - the next queued flow starts shortly');
  }
}
function setConn() {
  $('conn').className = 'chip ' + (API !== null ? 'on' : 'off');
  $('connText').textContent = API === null ? 'Reports only - run "npm run dashboard" to start tests'
    : running ? `Running: ${meta(running.script).t}` : !ready ? 'Folder not set up yet' : API ? 'Connected to the dashboard server' : 'Ready to run tests';
}
async function startRun(body) {
  const r = await api('/api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: meta(body.script).t, ...body }) });
  if (!r.ok) { toast((await r.json()).error || 'Could not start the run'); return false; }
  return true;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-action="setup"]'); if (b && !b.disabled) { b.disabled = true; startRun({ script: '__setup' }); } });

function listen() {
  const es = new EventSource(API + '/api/events');
  es.addEventListener('started', (e) => { const d = JSON.parse(e.data); running = { ...d, status: 'running', summary: null }; viewing = running; boardMode = false; logLines = []; lastFrame = null; liveNote = '';
    seenTests = 0; doneSteps = new Set(); celebrate = null; animateNext = true; liveWorker = 0; dashRun = running; dashLogs = [];
    syncQuick(); if (view === 'dashboard') renderDash(); renderFlows(); renderStage(); renderLive(); startTick(); setConn(); renderRunBar(); });
  es.addEventListener('line', (e) => { const d = JSON.parse(e.data); if (viewing && viewing.id === d.id) { logLines.push(d.line); appendLog(d.line); }
    if (running && running.id === d.id) pushDashLog(d.line, nowTime()); });
  es.addEventListener('screen', (e) => { const d = JSON.parse(e.data); if (!running || running.id !== d.id) return;
    (running.screens = running.screens || []).push(d.screen); if (view === 'dashboard') renderDash(); });
  es.addEventListener('schedule', (e) => { const d = JSON.parse(e.data); toast(`⏰ Schedule "${d.name}" started: ${d.count} flow(s)`); desktopNotify('⏰ Scheduled run started', `${d.name}: ${d.count} flow(s)`, 'ok'); });
  es.addEventListener('subs-due', (e) => { if (typeof subsOnDue === 'function') subsOnDue(JSON.parse(e.data)); });
  es.addEventListener('queue', (e) => { const d = JSON.parse(e.data); queueItems = d.items || []; if (d.error) toast(d.error); syncQuick(); renderRunBar(); });
  es.addEventListener('summary', (e) => { const d = JSON.parse(e.data); if (running && running.id === d.id) {
      running.summary = d.summary;
      if (window.onRunProgress) window.onRunProgress(); // BugHunter: the live step under its Run card
      const tests = d.summary.tests || [];
      for (; seenTests < tests.length; seenTests++) {
        const t = tests[seenTests], ok = t.status === 'passed';
        notify(ok ? 'Test completed successfully' : t.status === 'skipped' ? 'Test skipped' : 'Test failed', t.title, ok);
      }
      if (viewing === running) renderResults();
      syncQuick(); renderRunBar();
      if (view === 'dashboard') { clearTimeout(window._dashT); window._dashT = setTimeout(renderDash, 400); } } });
  es.addEventListener('frame', (e) => { lastFrame = JSON.parse(e.data); if (liveMode === 'off') return; renderLive();
    if (view === 'dashboard' && dashTab === 'viewport') { const img = $('dImg'); if (img) { swapImage(img, 'data:image/jpeg;base64,' + lastFrame.data); $('dUrl').textContent = lastFrame.url || ''; } else if (running && dashRun && dashRun.id === running.id) $('dTab') && ($('dTab').innerHTML = dashTabHtml(dashRun), bindShots()); } });
  es.addEventListener('live', (e) => { liveNote = JSON.parse(e.data).note || ''; renderLive(); });
  es.addEventListener('finished', async (e) => {
    const rec = JSON.parse(e.data); running = null; stopTick();
    runs = await (await api('/api/runs')).json();
    if (viewing && viewing.id === rec.id) viewing = rec;
    celebrate = rec.id;
    try { ready = (await (await api('/api/health')).json()).ready !== false; } catch {}
    renderFlows(); renderStage(); renderLive(); setConn(); renderStats(); renderSideCats(); if (view === 'reports') loadReports();
    dashRun = rec; syncQuick(); if (view === 'dashboard') renderDash(); if (view === 'results') { renderResultsView(); loadTriage(); } renderRunBar();
    if (rec.script !== '__setup') desktopNotify(rec.status === 'passed' ? '✅ Test passed' : `❌ Test ${rec.status}`, meta(rec.script).t, rec.status === 'passed' ? 'ok' : 'bad');
    if (rec.script === '__setup') toast(rec.status === 'passed' ? 'Setup finished - ready to run tests' : 'Setup did not finish');
    if (window.onRunFinished) window.onRunFinished(rec);
  });
  // the Assistant (assistant.js): its progress lines, and saved tests added / removed
  es.addEventListener('agent', (e) => { if (window.onAgentEvent) window.onAgentEvent(JSON.parse(e.data)); });
  es.addEventListener('qa', (e) => { if (window.onQaEvent) window.onQaEvent(JSON.parse(e.data)); });
  es.addEventListener('digest', (e) => { if (window.onDigestEvent) window.onDigestEvent(JSON.parse(e.data)); });
  // editions: a team laptop's run / bug arrived (admin), or this laptop sent one (team) - dashboard/edition-ui.js
  es.addEventListener('team-live', (e) => { if (window.onTeamLive) window.onTeamLive(JSON.parse(e.data)); });
  es.addEventListener('notify-email', (e) => { try { const d = JSON.parse(e.data); toast(d.text); } catch { /* bad event */ } });
  es.addEventListener('team-sync', (e) => { if (window.onTeamSync) window.onTeamSync(JSON.parse(e.data)); });
  es.addEventListener('flows-changed', async () => { await loadFlows(); try { scripts = await (await api('/api/scripts')).json(); } catch {} renderSideCats(); renderFlows(); if (boardMode && view === 'run') renderStage(); });
  let lostConn = false;
  es.onerror = () => { lostConn = true; $('connText').textContent = 'Reconnecting to the dashboard server…'; };
  es.onopen = () => { $('connText').textContent = API ? 'Connected to the dashboard server' : 'Ready to run tests'; if (lostConn) { lostConn = false; resyncState(); } };
}
/** After the event stream reconnects: events sent while it was down are lost, so re-read runs / queue / the current run. */
async function resyncState() {
  try {
    const health = await (await api('/api/health')).json();
    ready = health.ready !== false; queueItems = health.queue || [];
    runs = await (await api('/api/runs')).json();
    const was = running;
    if (health.running) {
      if (!was || was.id !== health.running.id) { running = { ...health.running, status: 'running' }; viewing = running; dashRun = running; startTick(); }
      else Object.assign(running, { summary: health.running.summary, screens: health.running.screens || running.screens });
    } else if (was) {
      running = null; stopTick();
      try { const rec = await (await api(`/api/runs/${encodeURIComponent(was.id)}`)).json(); if (rec && rec.id) { if (viewing && viewing.id === rec.id) viewing = rec; dashRun = rec; } } catch {}
    }
    renderFlows(); renderStage(); renderLive(); setConn(); renderStats(); renderSideCats(); syncQuick(); renderRunBar();
    if (view === 'dashboard') renderDash();
  } catch { /* the next reconnect tries again */ }
}

/* ============================================================ library */
/* One flow browser: the sidebar picks the category, the search covers every flow. Each card shows its last result;
   tick several (flows without typed fields) and queue them, or open one, type its values and "Add to queue". */
let caseSel = new Set();
/** A flow's last run in the environment of the open category (white-label runs only in the White label module). */
function lastRunOf(name) { return runs.find((r) => r.script === name && groupEnvOk(r)); }
const isRunningHere = (name) => !!(running && running.script === name && groupEnvOk(running));
function renderTabs() {
  setTimeout(renderSideCats, 0);
  const g = GROUPS.find((x) => x.id === group), q = $('search').value.trim(), n = caseSel.size;
  $('tabs').innerHTML = `<span class="libtitle">${q ? 'Search: all flows' : esc(g ? g.title : 'Flows')}</span>
    ${n ? '<button class="btn sm" id="qSelClear" type="button">Untick</button>' : ''}
    <button class="btn sm go" id="qSel" type="button" ${n && API !== null ? '' : 'disabled'} title="Runs the ticked flows one after another with the run defaults">Queue ${n ? n + ' ' : ''}ticked</button>`;
}
$('tabs').onclick = async (e) => {
  if (e.target.closest('#qSelClear')) { caseSel.clear(); renderTabs(); renderFlows(); return; }
  if (e.target.closest('#qSel')) { const names = scripts.map((x) => x.name).filter((x) => caseSel.has(x)); if (!names.length) return; await runQueue(names); caseSel.clear(); renderTabs(); renderFlows(); }
};
let selectedFlow = null;
$('search').oninput = () => { renderTabs(); renderFlows(); };
const ORDER = ['funnel:oneclick', 'funnel:regular', 'funnel:all-types', 'funnel:only', 'funnel:oneclick-path1', 'funnel:oneclick-path2', 'funnel:oneclick-path3',
  'funnel:regular-path1', 'funnel:regular-path2', 'funnel:regular-path3', 'funnel:oneclick-build', 'funnel:regular-build', 'funnel:full', 'funnel:full-decline'];
function renderFlows() {
  const q = $('search').value.trim().toLowerCase();
  const list = scripts.filter((s) => !HIDDEN.has(s.name) && s.name !== '__setup').filter((s) => q ? (meta(s.name).t + ' ' + meta(s.name).d + ' ' + s.name).toLowerCase().includes(q) : GROUPS.find((g) => g.id === group).test(s.name))
    .sort((a, b) => { const ia = ORDER.indexOf(a.name), ib = ORDER.indexOf(b.name); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
  if (!q && group === 'fav') list.sort((a, b) => favRank(a.name) - favRank(b.name));
  const g = GROUPS.find((x) => x.id === group);
  const sg = !q && g ? sideGroupOf(g.id) : null;
  const crumb = sg ? `<p class="group-crumb" style="--g:${sg.color}"><span>${esc(sg.title)}</span> › <b>${esc(g.title)}</b></p>` : '';
  const intro = crumb + (!q && g && g.intro ? `<p class="group-intro">${esc(g.intro)}</p>` : '');
  $('flows').innerHTML = intro + list.map((s) => { const m = meta(s.name), lr = lastRunOf(s.name), need = m.fields.some((f) => f.required);
    const st = isRunningHere(s.name) ? 'running' : lr ? lr.status : '';
    return `<div class="flowrow"><label class="fsel" title="${need ? 'Needs typed values: open it and press Add to queue' : 'Tick to queue it with others'}"><input type="checkbox" data-pick="${esc(s.name)}" ${caseSel.has(s.name) ? 'checked' : ''} ${need ? 'disabled' : ''} aria-label="Queue ${esc(m.t)}"></label>
      <button class="flow ${selectedFlow === s.name ? 'sel' : ''}" data-s="${esc(s.name)}"><b>${esc(m.short || m.t)}</b><small>${esc(m.d)}</small><span class="tags">${st ? `<span class="pill2 ${cls(st)}" title="Last run${lr ? ': ' + esc(when(lr.started)) : ''}">${esc(STATUS[st] || st)}</span>` : ''}${m.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}${m.fields.length ? '<span class="tag opt">Options</span>' : ''}</span></button>${favStar(s.name, m.short || m.t)}</div>`; }).join('')
    || '<p style="color:var(--muted);padding:12px">No flows match.</p>';
}
$('flows').onclick = (e) => { if (onFavClick(e)) return; const b = e.target.closest('.flow'); if (!b) return; selectedFlow = b.dataset.s;
  document.querySelectorAll('.flow.sel').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); openSheet(b.dataset.s); };
$('flows').onchange = (e) => { const c = e.target.closest('[data-pick]'); if (!c) return; c.checked ? caseSel.add(c.dataset.pick) : caseSel.delete(c.dataset.pick); renderTabs(); };

/* ============================================================ run sheet */
const isPlaywright = (name) => /(^|\s)playwright\s+test\b/.test((scripts.find((s) => s.name === name) || {}).command || '');
const BROWSERS = [{ id: 'chromium', name: 'Chromium' }, { id: 'firefox', name: 'Firefox' }, { id: 'edge', name: 'Microsoft Edge' }];
const browserName = (id) => (BROWSERS.find((b) => b.id === id) || { name: id }).name;
const savedBrowsers = () => { try { const v = (localStorage.getItem('ff-browsers') || 'chromium').split(',').filter((x) => BROWSERS.some((b) => b.id === x)); return v.length ? v : ['chromium']; } catch { return ['chromium']; } };
const savedWorkers = () => { try { return Math.max(1, Math.min(4, Number(localStorage.getItem('ff-workers')) || 1)); } catch { return 1; } };
/** One line saying what a run will use (browsers · mode · workers · account). */
const runSummary = (o = runDefaults()) => [(o.browsers && o.browsers.length ? o.browsers : ['chromium']).map(browserName).join(' + '), o.headless ? 'Headless' : 'Headed',
  o.workers > 1 ? `${o.workers} at a time` : 'one at a time', ACCOUNT_LABEL[o.account] || 'User account'].join(' · ');
function openSheet(name) {
  const m = meta(name), canRun = API !== null && !running, pw = isPlaywright(name);
  $('sheetBody').innerHTML = `
    <h3>${esc(m.t)}</h3><p>${esc(m.d)}</p>
    ${m.s.length ? `<ol>${m.s.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
    ${m.fields.map((f) => `<div class="field"><label for="f_${f.key}">${esc(f.label)}${f.required ? ' <span class="req" title="Needed">*</span>' : ''}</label><small>${esc(f.hint)}</small>
      ${f.options ? `<select id="f_${f.key}" class="search" style="width:auto">${f.options.map(([v, t]) => `<option value="${v}" ${pref('ff-' + f.key, f.options[0][0]) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`
        : `<input type="text" id="f_${f.key}" placeholder="${esc(f.ph)}" value="${esc(pref(`ff-last-${name}-${f.key}`, ''))}" ${f.required ? 'required' : ''}>`}</div>`).join('')}
    ${pw ? `<div class="field"><label>Run options</label>
      <div class="runsum"><span id="f_sum">${esc(runSummary())}</span><button type="button" class="btn sm" id="f_change" aria-expanded="false" aria-controls="f_adv">Change for this run</button></div>
      <small>The defaults from the top bar. Changing them here applies to this run only.</small>
      <div id="f_adv" hidden>
        <div class="field"><label>Browsers</label>
          <small>Pick one or more. Several browsers run at the same time. Edge uses the Edge installed on this computer; Firefox downloads itself the first time.</small>
          <div class="browsers" id="f_browsers">${BROWSERS.map((b) => `<label class="bchip"><input type="checkbox" value="${b.id}" ${savedBrowsers().includes(b.id) ? 'checked' : ''}><span>${b.name}</span></label>`).join('')}</div></div>
        <div class="field"><label for="f_workers">Tests at the same time</label>
          <small>Each worker opens its own browser. Only speeds up flows with several tests (e.g. all 6 pricings, both funnel types, all free trials).</small>
          <div class="seg wk" id="f_workers" role="radiogroup" aria-label="Workers">${[1, 2, 3, 4].map((n) => `<button type="button" role="radio" data-n="${n}" aria-pressed="${n === savedWorkers()}">${n === 1 ? '1 (one by one)' : n}</button>`).join('')}</div></div>
        <div class="field"><label>Mode</label><small>Headless runs without showing the browser window.</small>
          <div class="seg wk" id="f_mode">${[['headed', 'Headed'], ['headless', 'Headless']].map(([k, t]) => `<button type="button" data-m="${k}" aria-pressed="${savedMode() === k}">${t}</button>`).join('')}</div></div>
        ${!name.startsWith('check:') ? `<div class="field"><label>Login</label><small>The login of the profile chosen at the top, or a different FlexiFunnels login for this run only (not saved).</small>
          <div class="seg wk" id="f_acct"><button type="button" data-a="me" aria-pressed="true">Profile login</button><button type="button" data-a="other" aria-pressed="false">Different login (this run only)</button></div>
          <div id="f_acctBox" hidden style="margin-top:8px;display:grid;gap:8px;grid-template-columns:1fr 1fr"><input type="text" id="f_acctEmail" placeholder="email@account.com" autocomplete="off"><input type="password" id="f_acctPw" placeholder="password" autocomplete="new-password"></div></div>` : ''}
      </div></div>` : ''}
    <label class="check"><input type="checkbox" id="f_close" ${pref('ff-close', '1') === '1' ? 'checked' : ''}> Close the test browser when the run finishes</label>
    ${API === null ? '<div class="warn">Start "npm run dashboard" in the VS Code terminal to run tests from here.</div>' : running ? '<div class="warn">Another run is in progress: Add to queue runs this one after it.</div>' : !ready ? '<div class="warn">This folder is not set up yet: the test tools are installed first (a few minutes, once).</div>' : ''}
    <div class="actions"><button class="btn" id="cancel">Cancel</button><button class="btn" id="queueIt" ${API !== null ? '' : 'disabled'} title="Runs after the current run and anything already queued, with the values typed here">Add to queue</button><button class="btn go" id="start" ${canRun ? '' : 'disabled'}>Start run</button></div>
    <p style="margin-top:14px;font-size:12px"><code style="font-family:var(--mono)">npm run ${esc(name)}</code></p>`;
  const d = $('sheet'); d.showModal();
  const ac = $('f_acct'), md = $('f_mode'), wk = $('f_workers'), bx = $('f_browsers');
  // the summary line follows what is picked under "Change for this run"
  const collectOpts = () => ({ ...runDefaults(),
    ...(bx ? { browsers: [...bx.querySelectorAll('input:checked')].map((i) => i.value) } : {}),
    ...(wk ? { workers: Number((wk.querySelector('[aria-pressed="true"]') || {}).dataset?.n || 1) } : {}),
    ...(md ? { headless: (md.querySelector('[aria-pressed="true"]') || {}).dataset?.m === 'headless' } : {}) });
  const otherLogin = () => !!ac && ac.querySelector('[data-a="other"]').getAttribute('aria-pressed') === 'true';
  const refreshSum = () => { const el = $('f_sum'); if (el) el.textContent = runSummary(collectOpts()) + (otherLogin() ? ' · different login' : ''); };
  const seg = (el) => { if (el) el.onclick = (e) => { const b = e.target.closest('button'); if (!b) return;
    el.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); if (el === ac) $('f_acctBox').hidden = b.dataset.a !== 'other'; refreshSum(); }; };
  seg(ac); seg(md); seg(wk); if (bx) bx.onchange = refreshSum;
  const ch = $('f_change'); if (ch) ch.onclick = () => { const adv = $('f_adv'); adv.hidden = !adv.hidden; ch.setAttribute('aria-expanded', String(!adv.hidden)); ch.textContent = adv.hidden ? 'Change for this run' : 'Hide options'; };
  $('cancel').onclick = () => d.close();
  /** The run's request body from the panel, or null (with a message) when something is missing. */
  const collect = () => {
    const body = { ...collectOpts(), script: name, closeWhenDone: $('f_close').checked };
    if (otherLogin()) {
      body.accountEmail = $('f_acctEmail').value.trim(); body.accountPassword = $('f_acctPw').value;
      if (!body.accountEmail || !body.accountPassword) { toast('Enter the email and password of the different login'); return null; }
    }
    if (bx && !body.browsers.length) { toast('Pick at least one browser'); return null; }
    for (const f of m.fields) { const v = $('f_' + f.key).value.trim(); if (f.options) setPref('ff-' + f.key, v); else setPref(`ff-last-${name}-${f.key}`, v); if (f.required && !v) { $('f_' + f.key).focus(); toast(`${f.label} is needed for this flow`); return null; } body[f.key] = v; }
    return body;
  };
  $('start').onclick = async () => {
    const body = collect(); if (!body) return;
    $('start').disabled = true;
    if (!(await startRun(body))) { $('start').disabled = false; return; }
    d.close();
  };
  $('queueIt').onclick = async () => {
    const body = collect(); if (!body) return;
    $('queueIt').disabled = true;
    const r = await api('/api/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ script: name, label: m.t, options: body }], options: runDefaults() }) }).catch(() => null);
    if (!r || !r.ok) { $('queueIt').disabled = false; toast((r && (await r.json().catch(() => ({}))).error) || 'Could not add it to the queue'); return; }
    queueItems = (await r.json()).items || []; syncQuick(); renderRunBar();
    toast(running ? `Queued: "${m.t}" runs after the current run` : `"${m.t}" is starting`);
    d.close();
  };
}

/* ============================================================ stage */
// one set of status words everywhere (cards, results, history, White label overview)
const STATUS = { running: 'Running', waiting: 'Passed – browser left open', passed: 'Passed', failed: 'Failed', stopped: 'Stopped', none: 'Not run yet' };
const stOf = (v) => (v.status !== 'running' ? v.status : v.summary && v.summary.waitingForClose ? 'waiting' : 'running');
function completionCard(v) {
  const s = v.summary || {}, tests = s.tests || [];
  const np = Math.max(s.passed || 0, tests.filter((t) => t.status === 'passed').length);
  const nf = Math.max(s.failed || 0, tests.filter((t) => /failed|timedout|interrupted/.test(t.status)).length);
  const ok = v.status === 'passed';
  const bits = ok ? Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2, r = 60 + (i % 3) * 18;
    const c = ['#3DDC97', '#7CC4FF', '#FFC247', '#FF8FB1'][i % 4];
    return `<span class="bit" style="background:${c};--dx:${(Math.cos(a) * r).toFixed(0)}px;--dy:${(Math.sin(a) * r).toFixed(0)}px;animation-delay:${(0.45 + i * 0.02).toFixed(2)}s"></span>`; }).join('') : '';
  return `<section class="done-card ${ok ? 'ok' : 'bad'}" role="status">${bits}
    <svg viewBox="0 0 54 54" aria-hidden="true"><circle class="ring" cx="27" cy="27" r="24" fill="none" stroke="${ok ? 'var(--pass)' : 'var(--fail)'}" stroke-width="3"/>
      ${ok ? '<path class="mark" d="M16 28 l7 7 l15 -16" fill="none" stroke="var(--pass)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>'
           : '<path class="mark" d="M19 19 L35 35 M35 19 L19 35" fill="none" stroke="var(--fail)" stroke-width="3.5" stroke-linecap="round"/>'}</svg>
    <div><h3>${ok ? 'Test completed successfully' : v.status === 'stopped' ? 'Run stopped' : 'Test run failed'}</h3>
      <p>${esc(meta(v.script).t)}: ${np} passed${nf ? `, ${nf} failed` : ''} in ${dur(v.seconds || 0)}${ok && (s.thankYou || []).length ? `. ${s.thankYou.length} Thank You page${s.thankYou.length > 1 ? 's' : ''} reached.` : ''}</p>
      ${s.byBrowser && Object.keys(s.byBrowser).length > 1 ? `<p>${Object.entries(s.byBrowser).map(([b, c]) => `${esc(browserName(b))}: ${c.passed} passed${c.failed ? `, ${c.failed} failed` : ''}`).join('; ')}</p>` : ''}</div>
    <span class="again" style="display:flex;gap:8px">${API !== null && !running ? `<button class="btn" data-again="${esc(v.script)}">Run again</button>` : ''}</span></section>`;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-again]'); if (b) openSheet(b.dataset.again); });
/* ---------------------------------------------------------------- resume where a run stopped */
let checkpoints = [];
const cpSlug = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
async function loadCheckpoints() { try { checkpoints = API !== null ? await (await api('/api/checkpoints')).json() : []; } catch { checkpoints = []; } }
const checkpointFor = (script) => checkpoints.filter((c) => c.script === cpSlug(script)).sort((a, b) => b.at - a.at)[0];
function resumeHtml(script) {
  const c = checkpointFor(script); if (!c || !c.done.length || API === null || running) return '';
  return `<div class="note" style="margin-top:10px;border-color:rgba(255,194,71,.5);background:var(--run-dim)">↻ <b>Progress saved:</b> ${c.done.length} step(s) done${c.stoppedAt ? `, stopped at <b>${esc(c.stoppedAt)}</b>` : ''}.
    After changing the script, continue from there with the same project / product.
    <div class="frow2" style="margin-top:8px"><button class="btn sm go" data-resume="${esc(script)}">↻ Resume${c.stoppedAt ? ` from "${esc(c.stoppedAt)}"` : ''}</button><button class="btn sm" data-startover="${esc(script)}">Start over</button></div></div>`;
}
document.addEventListener('click', async (e) => {
  const r = e.target.closest('[data-resume]');
  if (r) { r.disabled = true; if (await startRun({ ...runDefaults(), script: r.dataset.resume, resume: true })) toast('Resuming - finished steps are skipped'); return; }
  const so = e.target.closest('[data-startover]');
  if (so) { await api(`/api/checkpoints?script=${encodeURIComponent(so.dataset.startover)}`, { method: 'DELETE' }); await loadCheckpoints(); toast('Saved progress cleared - the next run starts from the beginning'); if (viewing) renderResults(); }
});
setInterval(() => { if (!running) loadCheckpoints().then(() => { const box = document.getElementById('resumeBox'); if (box && viewing) box.innerHTML = resumeHtml(viewing.script); }); }, 5000);
loadCheckpoints();
function setupBanner() {
  if (API === null || ready || running) return '';
  return `<div class="banner"><div><b>This folder isn't set up yet</b><span>The test tools aren't installed here. Your first run installs them automatically (a few minutes, once), or do it now.</span></div>
    <button class="btn go" data-action="setup">Set up now</button></div>`;
}
/* ============================================================ category board */
// Picking a category shows its flows as tiles in the main area, grouped by "section" (flows.json), with short titles,
// coloured badges, the last result and a tick box to queue several. Opening / starting a run switches back to the run view.
let boardMode = false, boardQ = '';
const BADGE = [[/creates/i, 'mk'], [/buys|pay/i, 'buy'], [/your project|uses your/i, 'own'], [/read-only/i, 'ro'], [/work in progress|production|deletes/i, 'warn']];
const badgeHtml = (t) => `<span class="badge ${(BADGE.find(([re]) => re.test(t)) || [, ''])[1]}">${esc(t)}</span>`;
const flowIndex = (n) => { const i = Object.keys(FLOWS).indexOf(n); return i < 0 ? 9999 : i; };
/** What a flow does to the account, for the coloured badge on its card: read-only / creates data / buys (test mode). Tags first, else the script name. */
function flowKind(name, m) {
  const tg = (m.tags || []).join(' ');
  if (/read-only/i.test(tg) || /^(check|inspect):/.test(name)) return { c: 'ro', label: '🟢 Read-only', tip: 'Only looks: nothing is created, published or bought' };
  if (/buys|pay/i.test(tg) || /^(single|purchase|membership|membership-inr|trial|affiliate|combo):|^(funnel|split):(?!optin)|^captcha:single/.test(name)) return { c: 'buy', label: '🔴 Buys (test mode)', tip: 'Places test-mode orders' };
  return { c: 'mk', label: '🟡 Creates data', tip: 'Creates projects / products / pages, buys nothing' };
}
/** Which profile the npm script forces (FF_ACCOUNT=...), else none (= the profile chosen in the run bar). */
function flowAccount(s) { const m = /FF_ACCOUNT=(\w+)/.exec(s.command || ''); return m ? (m[1] === 'test' ? '🔵 Test account' : m[1] === 'whitelabel' ? '🔵 White label' : '🔵 Your account') : ''; }
/** usual run time: average of the last passed runs (seconds), else of all finished runs */
function avgRunSecs(last) { const ok = last.filter((r) => r.status === 'passed' && r.seconds), use = ok.length ? ok : last.filter((r) => r.seconds); return use.length ? Math.round(use.reduce((a, r) => a + r.seconds, 0) / use.length) : 0; }
/** A flow's recent health: its last 10 finished runs (oldest -> newest), pass rate, and "flaky" = it keeps flipping. */
function flowHealth(name) {
  const last = runs.filter((r) => r.script === name && r.status !== 'running' && groupEnvOk(r)).slice(0, 10).reverse();
  const ok = last.filter((r) => r.status === 'passed').length;
  let flips = 0; for (let i = 1; i < last.length; i++) if ((last[i].status === 'passed') !== (last[i - 1].status === 'passed')) flips++;
  return { last, rate: last.length ? Math.round((ok / last.length) * 100) : null, flaky: last.length >= 4 && flips >= 3 };
}
const healthHtml = (h) => !h.last.length ? '' : `<div class="health" title="Last ${h.last.length} run(s), oldest first: ${h.rate}% passed${h.flaky ? ' - keeps flipping between pass and fail' : ''}">
  ${h.last.map((r) => `<i class="hd ${cls(r.status)}"></i>`).join('')}<span class="hr">${h.rate}%</span>${h.flaky ? '<span class="badge warn">Flaky</span>' : ''}</div>`;
function showBoard(g) {
  if (g) { group = g; setPref('ff-group', g); }
  boardMode = true; boardQ = '';
  if (view !== 'run') setView('run');
  markEnv();
  renderTabs(); renderFlows(); renderStage();
  if (group === 'wl') loadWlInfo().then(() => { if (boardMode && group === 'wl' && view === 'run') renderStage(); });
}
/** Which environment the tester is in: the White label module gets its own accent and the run chip says "White label". */
function markEnv() {
  const wl = view === 'run' && group === 'wl';
  document.body.classList.toggle('env-wl', wl);
  if (typeof syncQuick === 'function' && $('qSumText')) syncQuick();
}
function boardTiles() {
  const q = boardQ.trim().toLowerCase(), g = GROUPS.find((x) => x.id === group);
  const list = scripts.filter((s) => !HIDDEN.has(s.name) && s.name !== '__setup')
    .filter((s) => q ? (meta(s.name).t + ' ' + (meta(s.name).short || '') + ' ' + meta(s.name).d + ' ' + s.name).toLowerCase().includes(q) : g && g.test(s.name))
    .sort((a, b) => flowIndex(a.name) - flowIndex(b.name));
  const favView = !q && group === 'fav', wlView = !q && group === 'wl';
  if (favView) list.sort((a, b) => favRank(a.name) - favRank(b.name));
  if (wlView) list.sort((a, b) => WL.flows.indexOf(a.name) - WL.flows.indexOf(b.name));
  if (!list.length) return favView ? '<p class="board-empty">No favourites yet: press ☆ on any flow to star it. Flows you run twice or more also show up here.</p>' : '<p class="board-empty">No flows match.</p>';
  const secOf = (s) => favView ? (favPinned().has(s.name) ? 'Starred' : 'Most run') : wlView ? '' : (meta(s.name).section || '');
  const secIdx = (x) => { if (favView) return x === 'Starred' ? 0 : 1; const i = SECTIONS.indexOf(x); return x ? (i < 0 ? 900 : i) : 999; };
  const secs = [...new Set(list.map(secOf))].sort((a, b) => secIdx(a) - secIdx(b));
  const counts = runCounts();
  return secs.map((sec) => {
    const items = list.filter((s) => secOf(s) === sec);
    return `<section class="board-sec">${secs.length > 1 || sec ? `<h3>${esc(sec || 'Other')}<span class="cnt">${items.length}</span></h3>` : ''}<div class="tiles">${items.map((s) => {
      const m = meta(s.name), lr = lastRunOf(s.name), need = m.fields.some((f) => f.required);
      const st = isRunningHere(s.name) ? 'running' : lr ? lr.status : 'none';
      const kind = flowKind(s.name, m), acct = flowAccount(s), h = flowHealth(s.name), avg = avgRunSecs(h.last);
      const failed = st === 'failed' || st === 'stopped', sg = sideGroupOf((GROUPS.find((x) => x.id !== 'fav' && x.id !== 'wl' && x.test(s.name)) || {}).id) || sideGroupOf(group);
      const extra = m.tags.filter((x) => !/read-only|creates|buys|pay/i.test(x) && !(acct && /test account|your account/i.test(x)));
      const full = m.d + (m.s && m.s.length ? '\n\nSteps:\n- ' + m.s.join('\n- ') : '');
      return `<article class="tile${failed ? ' tile-failed' : ''}${caseSel.has(s.name) ? ' picked' : ''}" style="--g:${sg ? sg.color : 'var(--sky)'}" data-open="${esc(s.name)}" tabindex="0" role="button" aria-label="Set up and run: ${esc(m.short || m.t)}">
        <div class="tile-top"><label class="fsel" title="${need ? 'Needs values: press Set up' : 'Tick to queue it with others'}"><input type="checkbox" data-pick="${esc(s.name)}" ${caseSel.has(s.name) ? 'checked' : ''} ${need ? 'disabled' : ''} aria-label="Queue ${esc(m.short || m.t)}"></label>
          ${healthHtml({ ...h, last: h.last.slice(-5) })}<span class="tile-sp"></span>${favStar(s.name, m.short || m.t)}</div>
        <div class="tile-meta"><span class="tile-st ${cls(st)}" title="${lr ? 'Last run ' + esc(when(lr.started)) : ''}">${st === 'none' ? 'Not run yet' : esc(STATUS[st] || st)}${lr && st !== 'running' ? ` · ${esc(agoTxt(lr.started))}` : ''}${avg ? ` · ~${Math.max(1, Math.round(avg / 60))} min` : ''}</span></div>
        ${wlView && WL.area[s.name] ? `<span class="tile-area">${esc(WL.area[s.name])}</span>` : ''}<b>${esc(wlView ? m.t : (m.short || m.t))}</b><p title="${esc(full)}">${esc(m.d)}</p>
        <div class="badges"><span class="badge kind ${kind.c}" title="${esc(kind.tip)}">${kind.label}</span>${acct ? `<span class="badge acct">${acct}</span>` : ''}${favView && counts[s.name] ? `<span class="badge runs">${counts[s.name]} run${counts[s.name] === 1 ? '' : 's'}</span>` : ''}${extra.map(badgeHtml).join('')}</div>
        <div class="tile-act">${failed ? `<button class="btn sm warn" type="button" data-tile-resume="${esc(s.name)}" title="Carry on from the step where it stopped">↻ Resume</button>` : ''}${need ? `<button class="btn sm" type="button" data-tile-setup="${esc(s.name)}">⚙ Set up</button>` : `<button class="btn sm go" type="button" data-tile-run="${esc(s.name)}" ${API === null || st === 'running' ? 'disabled' : ''}>▶ Run</button>`}</div></article>`; }).join('')}</div></section>`;
  }).join('');
}
/** The strip on top of "Run a flow": what is running, the last run, this week's pass rate, open bugs - each one clickable. */
function overviewHtml() {
  const finished = runs.filter((r) => r.status !== 'running');
  const last = finished[0];
  const week = finished.filter((r) => r.started > Date.now() - 7 * 864e5);
  const passed = week.filter((r) => r.status === 'passed').length;
  const rate = week.length ? Math.round((passed / week.length) * 100) : null;
  const open = (typeof bugs !== 'undefined' ? bugs : []).filter((b) => b.status === 'Open').length;
  const s = running && running.summary, step = s && (s.steps || []).filter((x) => x.state === 'running').pop();
  const tile = (attrs, label, value, sub, c = '') => `<button class="ov-tile ${c}" type="button" ${attrs}><span class="ov-l">${label}</span><b class="ov-v">${value}</b><span class="ov-s">${sub}</span></button>`;
  return `<section class="overview" aria-label="Overview">
    ${tile(running ? `data-watch="${esc(running.id)}"` : 'data-goto-view="run" disabled', 'Running now', running ? esc(meta(running.script).short || meta(running.script).t) : 'Nothing', running ? (s && s.manual ? '✋ waiting for you' : step ? `step ${step.n}/${step.total}` : 'starting…') : 'Pick a flow below', running ? 'running' : 'idle')}
    ${tile(last ? `data-open-run="${esc(last.id)}"` : 'disabled', 'Last run', last ? esc(STATUS[last.status] || last.status) : 'None yet', last ? `${esc(meta(last.script).short || meta(last.script).t)} · ${esc(agoTxt(last.started))}` : 'Results show up here', last ? cls(last.status) : 'idle')}
    ${tile('data-goto-view="results"', 'Pass rate, 7 days', rate === null ? '–' : `${rate}%`, week.length ? `${passed} of ${week.length} runs passed` : 'No runs this week', rate === null ? 'idle' : rate >= 80 ? 'passed' : rate >= 50 ? 'stopped' : 'failed')}
    ${tile('data-goto-view="bugs"', 'Open bugs', String(open), open ? 'Click to see them' : 'Nothing open', open ? 'failed' : 'passed')}
  </section>`;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-open-run]'); if (b) { boardMode = false; openRun(b.dataset.openRun); } });
function boardHtml() {
  const g = GROUPS.find((x) => x.id === group), n = caseSel.size;
  const count = scripts.filter((s) => !HIDDEN.has(s.name) && g && g.test(s.name)).length;
  return `${setupBanner()}${overviewHtml()}${group === 'wl' ? wlPanelHtml() : ''}<section class="glass board-head"${g && sideGroupOf(g.id) ? ` style="--g:${sideGroupOf(g.id).color}"` : ''}>
      <div class="bh-text">${g && sideGroupOf(g.id) ? `<p class="group-crumb"><span>${esc(sideGroupOf(g.id).title)}</span></p>` : ''}<h2>${esc(g ? g.title : 'Flows')}</h2><p>${esc(g && g.intro ? g.intro : `${count} flow${count === 1 ? '' : 's'}. Click one to set it up and run it, or tick several and queue them.`)}</p></div>
      <div class="bh-tools"><input class="search" id="bq" type="search" placeholder="Search all flows" value="${esc(boardQ)}" aria-label="Search all flows">
        <button class="btn go" id="bQueue" type="button" ${n && API !== null ? '' : 'disabled'}>Queue ${n ? n + ' ' : ''}ticked</button>
        ${viewing ? '<button class="btn" id="bBack" type="button">Back to the last run</button>' : ''}</div></section>
    <div id="boardBody">${boardTiles()}</div>`;
}
/** White label environment: the client's app + login, the access check, and a progress overview of the module's flows. */
function wlPanelHtml() {
  const host = wlInfo && wlInfo.url ? wlInfo.url.replace(/^https?:\/\//, '') : '';
  const { rows, c } = wlSummary();
  const access = rows.find((x) => x.n === 'wl:access');
  const accessTxt = !access || access.st === 'none' ? 'Not checked yet' : access.st === 'passed' ? `Verified ${agoTxt(access.r.started)}` : access.st === 'running' ? 'Checking now…' : `${STATUS[access.st] || access.st} ${access.r ? agoTxt(access.r.started) : ''}`;
  const pct = (n) => (c.total ? (n / c.total) * 100 : 0);
  const ready = wlInfo && wlInfo.url && wlInfo.email && wlInfo.hasPassword;
  return `<section class="glass wl-env" aria-label="White label environment">
    <div class="wl-id"><span class="wl-tag">White label environment</span>
      <h2>${host ? esc(host) : 'No client app set'}</h2>
      <p>${ready ? `Client login ${esc(wlInfo.email)}` : 'Set the client\'s address and login in Settings -> White label before running.'}</p>
      <div class="wl-facts"><span class="wl-fact ${access && access.st !== 'none' ? cls(access.st) : ''}"><b>Login &amp; access</b>${esc(accessTxt)}</span>
        <span class="wl-fact"><b>Flows</b>${c.total}</span>
        ${host ? `<a class="wl-fact link" href="${esc(wlInfo.url)}/login" target="_blank" rel="noopener"><b>Open</b>client login ↗</a>` : '<button class="btn sm" type="button" data-goto="settings">Open Settings</button>'}</div></div>
    <div class="wl-progress"><div class="wl-ph"><b>${c.passed} of ${c.total} passed</b><span>${c.failed + c.stopped} failing · ${c.none} not run${c.running ? ' · 1 running' : ''}</span></div>
      <div class="wl-bar" role="img" aria-label="${c.passed} passed, ${c.failed} failed, ${c.stopped} stopped, ${c.none} not run">
        <i class="passed" style="width:${pct(c.passed)}%"></i><i class="failed" style="width:${pct(c.failed)}%"></i><i class="stopped" style="width:${pct(c.stopped)}%"></i><i class="running" style="width:${pct(c.running)}%"></i></div>
      <ul class="wl-areas">${rows.map((x) => `<li><span class="dot ${cls(x.st)}"></span>${esc(WL.area[x.n] || meta(x.n).short || meta(x.n).t)}<small>${x.st === 'none' ? 'Not run' : esc(STATUS[x.st] || x.st)}</small></li>`).join('')}</ul></div>
  </section>`;
}
function bindBoard() {
  document.querySelectorAll('#stage [data-goto]').forEach((b) => (b.onclick = () => setView(b.dataset.goto)));
  const st = $('stage');
  const bq = $('bq'); if (bq) bq.oninput = () => { boardQ = bq.value; $('boardBody').innerHTML = boardTiles(); };
  const back = $('bBack'); if (back) back.onclick = () => { boardMode = false; renderStage(); };
  const qb = $('bQueue'); if (qb) qb.onclick = async () => { const names = scripts.map((x) => x.name).filter((x) => caseSel.has(x)); if (!names.length) return; await runQueue(names); caseSel.clear(); renderStage(); renderTabs(); };
  st.onclick = (e) => { if (!boardMode || e.target.closest('.fsel')) return; if (onFavClick(e)) return;
    const tb = e.target.closest('[data-tile-run],[data-tile-resume],[data-tile-setup]');
    if (tb) { e.stopPropagation(); const n = tb.dataset.tileRun || tb.dataset.tileResume || tb.dataset.tileSetup;
      if (tb.dataset.tileSetup) { openSheet(n); return; }
      tb.disabled = true; startRun({ ...runDefaults(), script: n, ...(tb.dataset.tileResume ? { resume: true } : {}) }).then((ok) => { if (ok) toast(tb.dataset.tileResume ? 'Resuming - finished steps are skipped' : 'Started'); else tb.disabled = false; }); return; } const t = e.target.closest('[data-open]'); if (t) openSheet(t.dataset.open); };
  st.onkeydown = (e) => { if (!boardMode || e.key !== 'Enter' || e.target.closest('[data-fav]')) return; const t = e.target.closest('[data-open]'); if (t && !e.target.closest('.fsel')) openSheet(t.dataset.open); };
  st.onchange = (e) => { const c = e.target.closest('[data-pick]'); if (!boardMode || !c) return; c.checked ? caseSel.add(c.dataset.pick) : caseSel.delete(c.dataset.pick);
    const b = $('bQueue'); if (b) { b.disabled = !caseSel.size || API === null; b.textContent = `Queue ${caseSel.size ? caseSel.size + ' ' : ''}ticked`; } renderTabs(); };
}

function renderStage() {
  const el = $('stage');
  document.body.classList.toggle('board', boardMode);
  document.body.classList.toggle('is-running', !!running);
  if (boardMode) { el.classList.remove('rise'); el.innerHTML = boardHtml(); bindBoard(); return; }
  if (!viewing) {
    el.innerHTML = `${setupBanner()}<section class="glass hero"><h2>Pick a flow, press Start, watch it run.</h2>
      <p>Choose a flow on the left. The test browser opens as usual and also shows up in the live view on the right. Steps, the buyer’s path through the funnel and the result appear here as they happen.</p></section>${historyHtml()}`;
    bindHistory(); return;
  }
  const v = viewing, st = stOf(v), m = meta(v.script);
  const secs = v.status === 'running' ? Math.round((Date.now() - v.started) / 1000) : v.seconds || 0;
  const o = v.options || {};
  const opts = [runEnv(v) !== 'user' && `Environment: ${ENV_LABEL[runEnv(v)] || runEnv(v)}`, o.browsers && o.browsers.length && (o.browsers.length > 1 || o.browsers[0] !== 'chromium') && o.browsers.map(browserName).join(' + '), o.workers > 1 && `${o.workers} workers`, o.productId && `Products QA ${o.productId}`, o.projectName && `Project ${o.projectName}`, o.feUrl && `FE link ${o.feUrl}`].filter(Boolean);
  const doneCard = viewing.status !== 'running' && celebrate === v.id && v.script !== '__setup' ? completionCard(v) : '';
  el.classList.toggle('rise', animateNext); animateNext = false;
  el.innerHTML = `${doneCard}
    <section class="glass hero">
      <div class="runhead"><span class="status ${st}" id="status">${STATUS[st]}</span>
        ${v.status === 'running' && API !== null ? '<button class="btn stop" id="stop">Stop run</button>' : ''}</div>
      <h2 style="margin-top:12px">${esc(m.t)}</h2>
      <div class="meta"><span>Started ${when(v.started)}</span><span id="elapsed">${dur(secs)}</span><code>npm run ${esc(v.script)}</code>${opts.map((x) => `<span>${esc(x)}</span>`).join('')}</div>
      <div id="phase"></div>
      <div class="bar" aria-hidden="true"><div id="bar"></div></div>
    </section>
    <div id="manual"></div>
    <div id="results"></div>
    <section class="glass panel"><details class="log-box" ${v.status !== 'passed' ? 'open' : ''}>
      <summary>Full log <label onclick="event.stopPropagation()"><input type="checkbox" id="onlyKey" ${onlyKey ? 'checked' : ''}> Key lines only</label></summary>
      <pre class="log" id="log"></pre></details></section>
    ${historyHtml()}`;
  const stop = $('stop'); if (stop) stop.onclick = async () => { stop.disabled = true; await stopOrFinish(); setTimeout(() => (stop.disabled = false), 3000); };
  $('onlyKey').onchange = (e) => { onlyKey = e.target.checked; try { localStorage.setItem('ff-onlykey', onlyKey ? '1' : '0'); } catch {} redrawLog(); };
  redrawLog(); renderResults(); bindHistory();
}

/* ---------------------------------------------------------------- "Why it failed": the first thing shown for a failed / stopped run */
const ACTIONS_HTML = () => '<button class="btn sm go" data-action="bughunter" title="Opens Flexi BugHunter with this run: it reads the log, explains the failure and can explore the page">🔎 Ask BugHunter why</button><button class="btn sm go" data-action="explain">💡 Explain</button><button class="btn sm go" data-action="claudeprompt" title="Copies a ready-made prompt; paste it into the Claude panel in VS Code">🤖 Copy prompt for Claude</button><button class="btn sm" data-action="reportbug">🐞 Report as bug</button>' + (typeof window.proposeFix === 'function' ? '<button class="btn sm go" data-action="proposefix" title="Claude Code (this PC) reads the failure and proposes a code fix; you click Apply, then it resumes the run from the stuck step">🛠 Propose fix</button>' : '');
/** A file kept under dashboard/ (runs/<id>-media/...) or in test-results/, as a link the page can load. */
const dashFile = (rel) => (API !== null ? `${API}/dashboard/${rel}` : rel);
const resultsFile = (p) => { const rel = 'test-results/' + String(p).replace(/^.*?test-results[\\/]/, '').replace(/\\/g, '/'); return API !== null ? `${API}/${rel}` : `../${rel}`; };
function lastErrorLine() {
  const l = [...logLines].reverse().find((x) => /\b(Error|TimeoutError|expect\()|✘|❌ FLOW FAILED/.test(x) && !/^\s*at\s/.test(x));
  return l ? l.trim().replace(/^Error:\s*/, '').slice(0, 400) : '';
}
function whyCardHtml(v, s) {
  const steps = s.steps || [], fails = s.failures || [];
  const open = [...steps].reverse().find((y) => y.state !== 'done');
  const at = (fails.find((f) => f.at) || {}).at || (open ? `Step ${open.n}/${open.total}: ${open.title}` : '');
  const reason = (fails.find((f) => f.reason) || {}).reason || lastErrorLine() || (v.status === 'stopped' ? 'The run was stopped before it finished.' : 'No error line found - see the end of the log below.');
  const media = s.media || {};
  const shots = (media.shots || []).map(dashFile).concat(media.shots && media.shots.length ? [] : (s.screenshots || []).filter((x) => /\.png$/i.test(x)).map(resultsFile));
  const video = (media.videos || [])[0] ? dashFile(media.videos[0]) : (s.videos || [])[0] ? resultsFile(s.videos[0]) : '';
  const trace = (media.traces || [])[0] || (s.traces || [])[0] || '';
  return `<section class="glass panel why ${cls(v.status)}" role="alert">
    <div class="why-head"><h3>${v.status === 'stopped' ? 'Why it stopped' : 'Why it failed'}</h3>${API !== null ? `<span class="why-btns">${ACTIONS_HTML()}</span>` : ''}</div>
    ${at ? `<p class="why-step"><b>Failed at</b> ${esc(at)}</p>` : ''}
    <p class="why-reason">${esc(reason)}</p>
    ${shots.length || video ? `<div class="why-media">${shots[0] ? `<button class="shot" data-shot="${esc(shots[0])}" title="Enlarge"><img src="${esc(shots[0])}" alt="The page when it failed" loading="lazy" onerror="this.closest('.shot').replaceWith(Object.assign(document.createElement('small'),{textContent:'Screenshot no longer available (a newer run replaced test-results).'}))"></button>` : ''}
      ${video ? `<video controls preload="metadata" src="${esc(video)}" aria-label="Video of the failed test"></video>` : ''}</div>` : ''}
    <div class="why-more">${trace && API !== null ? `<button class="btn sm" data-trace="${esc(trace)}" title="Playwright's trace viewer: every action, with the page before and after it, network and console">🔎 Open trace</button>` : ''}
      ${shots.length > 1 ? `<span class="why-n">${shots.length} screenshots below</span>` : ''}</div>
    <div id="resumeBox">${resumeHtml(v.script)}</div>
  </section><div id="explainBox"></div>`;
}
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-trace]'); if (!t) return;
  t.disabled = true;
  const r = await api('/api/trace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: t.dataset.trace }) }).catch(() => null);
  const d = r ? await r.json().catch(() => ({})) : {};
  toast(r && r.ok ? 'Opening the trace viewer (a new window on this PC)…' : d.error || 'Could not open the trace');
  setTimeout(() => (t.disabled = false), 3000);
});
function renderResults() {
  const box = $('results'); if (!box || !viewing) return;
  const s = viewing.summary || {}, st = stOf(viewing);
  const sEl = $('status'); if (sEl) { sEl.className = 'status ' + st; sEl.textContent = STATUS[st]; }
  const stopBtn = $('stop'); if (stopBtn) { const w = st === 'waiting'; stopBtn.textContent = w ? 'Finish run' : 'Stop run'; stopBtn.className = 'btn ' + (w ? 'go' : 'stop'); if (w) stopBtn.style.marginLeft = 'auto'; }
  const steps = s.steps || [];
  const flows = [...new Set(steps.map((x) => x.flow))];
  let total = 0, done = 0;
  flows.forEach((f) => { const l = steps.filter((x) => x.flow === f); total += l[0].total; done += l.filter((x) => x.state === 'done').length; });
  const man = $('manual');
  if (man) man.innerHTML = viewing.status === 'running' && s.manual ? `<section class="manual" role="alert"><span class="hand" aria-hidden="true">✋</span>
      <div><b>Waiting for you: ${esc(s.manual.step)}</b>${s.manual.what ? `<p>${esc(s.manual.what)}</p>` : ''}
      <small>Do it in the test browser. The run carries on by itself when it sees it is done, or press the button.</small></div>
      <button class="btn go" data-action="continue">I've done it - continue</button></section>` : '';
  if (s.manual && s.manual.since !== lastManual) { lastManual = s.manual.since; notify('Waiting for you', s.manual.step, true, 'wait'); desktopNotify('✋ A test is waiting for you', s.manual.step, 'wait'); }
  const ph = $('phase'); if (ph) ph.innerHTML = viewing.status === 'running' && s.phase ? `<span class="phase">${esc(s.phase)}…</span>` : '';
  const barBox = document.querySelector('.bar'); if (barBox) barBox.classList.toggle('live', viewing.status === 'running');
  const bar = $('bar'); if (bar) { bar.style.width = (viewing.status === 'passed' ? 100 : total ? Math.round((done / total) * 100) : 0) + '%'; bar.style.background = ['failed', 'stopped'].includes(st) ? 'var(--fail)' : 'var(--pass)'; }
  const isFail = viewing.status !== 'running' && viewing.status !== 'passed';
  let html = isFail ? whyCardHtml(viewing, s) : '';
  if (steps.length || (s.path || []).length) {
    const failed = new Set((s.failures || []).map((f) => f.flow));
    const blocks = (flows.length ? flows : ['']).map((f) => {
      const l = steps.filter((x) => x.flow === f); const tot = l[0] ? l[0].total : 0; const cells = [];
      for (let i = 1; i <= tot; i++) { const x = l.find((y) => y.n === i); let c = x ? x.state : 'todo';
        if (x && x.state === 'running' && (failed.has(f) || viewing.status !== 'running')) c = 'failed';
        const key = f + '|' + i; let pop = '';
        if (c === 'done' && viewing.status === 'running' && !doneSteps.has(key)) { doneSteps.add(key); pop = ' pop'; }
        cells.push(`<span class="step ${c}${pop}"><span class="n">${i}</span>${esc(x ? x.title : '…')}${x && x.secs ? `<small class="secs">${esc(dur(Math.round(x.secs)))}</small>` : ''}</span>`); }
      return `<div class="flowblock">${f ? `<h4>${esc(f)}</h4>` : ''}<div class="steps">${cells.join('')}</div>${pathHtml(s.path || [], f)}</div>`;
    }).join('');
    html += `<section class="glass panel"><h3>Progress</h3>${blocks}</section>`;
  }
  if ((s.checks || []).length) {
    const nb = s.checks.filter((c) => c.s === '❌').length, nw = s.checks.filter((c) => c.s === '⚠️').length;
    html += `<section class="glass panel"><h3>Checklist: ${s.checks.length - nb - nw} ok, ${nw} warning${nw === 1 ? '' : 's'}, ${nb} problem${nb === 1 ? '' : 's'}</h3>
      ${s.checks.map((c) => `<div class="note ${c.s === '❌' ? 'bad' : c.s === '✅' ? 'ok' : ''}" style="${c.s === '⚠️' ? 'background:var(--run-dim)' : ''};margin-bottom:6px;padding:8px 12px">${c.s} ${esc(c.t)}</div>`).join('')}</section>`;
  }
  const prob = problemOf(viewing);
  if (prob) html += problemHtml(prob);
  const notes = [];
  for (const f of s.failures || []) notes.push(`<div class="note bad"><b>${esc(f.flow)}</b>${f.at ? `Stopped at ${esc(f.at)}<br>` : ''}${esc(f.reason)}</div>`);
  for (const f of s.flows || []) notes.push(`<div class="note ok"><b>${esc(f.title.replace(/^(FUNNEL |SINGLE PRODUCT )?FLOW COMPLETED SUCCESSFULLY:?\s*/i, 'Completed: '))}</b>${f.details.length ? `<dl class="kv">${f.details.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${/^https?:/.test(v) ? `<a class="url" href="${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v)}</dd>`).join('')}</dl>` : ''}</div>`);
  if (notes.length) html += `<section class="glass panel"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px"><h3 style="margin:0">Outcome</h3></div>${notes.join('')}</section>`;
  if (viewing.status !== 'running' && viewing.status !== 'passed' && !(s.failures || []).length && !(s.checks || []).length) {
    const tail = logLines.filter((l) => l.trim()).slice(-25).join('\n');
    html += `<section class="glass panel tail"><div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0">Last lines of the log</h3></div><div style="height:10px"></div><pre>${esc(tail || 'The log is empty: the command did not start. Check the terminal running "npm run dashboard".')}</pre></section>`;
  }
  if ((s.tests || []).length) {
    const c = (x) => s.tests.filter((t) => t.status === x).length;
    const np = Math.max(s.passed || 0, c('passed')), nf = Math.max(s.failed || 0, c('failed') + c('timedout') + c('interrupted'));
    html += `<section class="glass panel"><h3>Tests: ${np} passed${nf ? `, ${nf} failed` : ''}</h3><table><thead><tr><th>Result</th><th>Test</th><th>Time</th></tr></thead><tbody>
      ${s.tests.map((t) => `<tr><td class="st ${cls(t.status)}">${t.status[0].toUpperCase() + t.status.slice(1)}</td><td>${esc(t.title)}</td><td class="num">${dur(Math.round(t.seconds))}</td></tr>`).join('')}</tbody></table></section>`;
  }
  if ((s.accounts || []).length) html += `<section class="glass panel"><h3>Accounts created</h3>${s.accounts.map((a) => `<div class="url" style="margin:3px 0">${esc(a)}</div>`).join('')}</section>`;
  // all failure screenshots as pictures (kept copies first; older runs only have links into test-results)
  const kept = ((s.media || {}).shots || []).map(dashFile), loose = kept.length ? [] : (s.screenshots || []).map(resultsFile);
  if (kept.length || loose.length) html += `<section class="glass panel"><h3>Failure screenshots</h3><div class="shots">${kept.map((u, i) => `<button class="shot" data-shot="${esc(u)}" title="Enlarge"><img src="${esc(u)}" alt="Failure screenshot ${i + 1}" loading="lazy"></button>`).join('')}</div>
    ${loose.map((u) => `<div><a class="url" href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^.*?test-results\//, 'test-results/'))}</a></div>`).join('')}</section>`;
  if (!html && viewing.status === 'running' && !s.phase) html = `<section class="glass panel"><h3>Starting…</h3><p style="color:var(--muted);margin:0">Waiting for the first step. The log below shows what is happening.</p></section>`;
  box.innerHTML = html;
  bindShots();
  renderExplain();
  box.style.display = html ? 'flex' : 'none'; box.style.flexDirection = 'column'; box.style.gap = '18px';
}
function pathHtml(path, flow) {
  const hops = path.filter((p) => p.flow === flow || (!flow && !p.flow));
  if (!hops.length) return '';
  return `<div class="path">${hops.map((h, i) => {
    const c = h.page === 'Thank You' ? 'end' : h.page === 'Stopped' ? 'stopped' : h.action === 'bought' ? 'bought' : 'no';
    const t = h.page === 'Thank You' || h.page === 'Stopped' ? h.page : `${h.page} ${h.action}${h.via ? ` (${h.via})` : ''}`;
    return (i ? '<span class="sep" aria-hidden="true">›</span>' : '') + `<span class="hop ${c}">${esc(t)}</span>`; }).join('')}</div>`;
}

/* ============================================================ log */
const KEY = /(>>>|\[STEP|✅|❌|passed|failed|Error|DIAGNOSTIC|Thank-you URL|\[BUYER\]|\[dashboard\])/;
const lineHtml = (l) => { const c = /✅|✓|passed\b/.test(l) ? 'ok' : /❌|✘|Error|failed\b/.test(l) ? 'bad' : /^>>>|\[STEP|\[dashboard\]/.test(l.trim()) ? 'hl' : ''; return c ? `<span class="${c}">${esc(l)}</span>\n` : esc(l) + '\n'; };
function redrawLog() { const el = $('log'); if (!el) return; el.innerHTML = logLines.filter((l) => !onlyKey || KEY.test(l)).map(lineHtml).join(''); el.scrollTop = el.scrollHeight; }
function appendLog(l) { const el = $('log'); if (!el || (onlyKey && !KEY.test(l))) return; const b = el.scrollHeight - el.scrollTop - el.clientHeight < 40; el.insertAdjacentHTML('beforeend', lineHtml(l)); if (b) el.scrollTop = el.scrollHeight; }
async function loadLog(id) { try { logLines = (await (await (API !== null ? api(`/api/runs/${id}/log`) : fetch(`runs/${id}.log`, { cache: 'no-store' }))).text()).split(/\r?\n/); } catch { logLines = []; } }

/* ============================================================ history */
function historyHtml() {
  if (!runs.length) return '';
  return `<section class="glass panel history"><h3>Run history</h3>${runs.slice(0, 40).map((r) => `
    <div class="row ${viewing && viewing.id === r.id ? 'sel' : ''}" data-id="${esc(r.id)}" tabindex="0">
      <span class="num">${when(r.started)}</span><span>${esc(meta(r.script).t)} ${envBadge(r)}<small>${r.script === '__setup' ? 'setup' : `${r.passed || 0} passed${r.failed ? `, ${r.failed} failed` : ''}`}${r.problem && PROBLEM_TEXT[r.problem] ? `, ${esc(PROBLEM_TEXT[r.problem].title)}` : ''}</small></span>
      <span class="st ${cls(r.status)}">${esc(STATUS[r.status] || r.status)}</span><span class="num">${dur(r.seconds || 0)}</span></div>`).join('')}</section>`;
}
function bindHistory() { document.querySelectorAll('.history .row').forEach((r) => { r.onclick = () => openRun(r.dataset.id); r.onkeydown = (e) => { if (e.key === 'Enter') openRun(r.dataset.id); }; }); }
async function openRun(id, quiet) {
  if (!quiet) boardMode = false;
  if (running && running.id === id) { viewing = running; await loadLog(id); renderStage(); return; }
  try { viewing = await (await (API !== null ? api(`/api/runs/${id}`) : fetch(`runs/${id}.json`, { cache: 'no-store' }))).json(); await loadLog(id); }
  catch { if (!quiet) toast('Could not load that run'); return; }
  if (!quiet) { renderStage(); renderLive(); }
}

/* ============================================================ live view (small dock) */
function setMode(mode, tell = true) {
  liveMode = mode === 'off' ? 'off' : 'screen';
  $('modeScreen').setAttribute('aria-pressed', liveMode === 'screen'); $('modePage').setAttribute('aria-pressed', liveMode === 'off');
  $('screen').className = 'screen fixed';
  if (tell && API !== null) api('/api/live-mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: liveMode }) }).catch(() => {});
  renderLive();
}
$('modeScreen').onclick = () => setMode('screen');
$('modePage').onclick = () => setMode('off');
// Decode the next frame off-screen and only then show it, so the picture never flashes blank.
let swapping = null;
function swapImage(img, src) {
  if (img.dataset.src === src) return;
  const next = new Image();
  swapping = next;
  next.src = src;
  (next.decode ? next.decode() : Promise.resolve()).then(() => {
    if (swapping !== next) return;        // a newer frame arrived meanwhile
    img.src = src; img.dataset.src = src;
  }).catch(() => {});
}
let liveWorker = 0;
function renderWorkerButtons() {
  const box = $('liveWorkers'); const n = running && running.options ? running.options.workers || 1 : 1;
  if (n <= 1 || liveMode === 'off') { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = Array.from({ length: n }, (_, i) => `<button data-w="${i}" aria-pressed="${i === liveWorker}">Worker ${i + 1}</button>`).join('');
}
$('liveWorkers').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  liveWorker = Number(b.dataset.w); lastFrame = null; renderWorkerButtons(); renderLive();
  await api('/api/live-worker', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ worker: liveWorker }) }).catch(() => {});
};
function renderLive() {
  renderWorkerButtons();
  const scr = $('screen'), cap = $('cap');
  const show = liveMode !== 'off' && lastFrame && lastFrame.data && (!viewing || lastFrame.id === viewing.id);
  if (!show) {
    $('liveBadge').hidden = true;
    scr.innerHTML = `<div class="wait">${esc(API === null ? 'Live view needs the dashboard server: run "npm run dashboard".' : liveMode === 'off' ? 'Live view is off. Turn it on to watch the test browser here.' : running && liveWorker > 0 ? `Waiting for worker ${liveWorker + 1}'s browser…` : liveNote || (running ? 'Waiting for the test browser to open…' : 'The test browser appears here while a run is going.'))}</div>`;
    cap.textContent = ''; return;
  }
  const isLive = running && lastFrame.id === running.id;
  let img = scr.querySelector('img');
  if (!img) { scr.innerHTML = '<img alt="Test browser">'; img = scr.querySelector('img'); }
  swapImage(img, 'data:image/jpeg;base64,' + lastFrame.data);
  const badge = $('liveBadge'); badge.hidden = false; badge.textContent = isLive ? '● Live' : 'Last screen'; badge.className = 'live-badge' + (isLive ? '' : ' last');
  cap.textContent = lastFrame.url || '';
}
$('enlarge').onclick = () => { bigIsLive = true; if (!lastFrame || !lastFrame.data) return toast('Nothing to show yet'); $('bigImg').src = 'data:image/jpeg;base64,' + lastFrame.data; $('lightbox').showModal(); };
$('screen').onclick = () => $('enlarge').click();
$('lightbox').onclick = () => $('lightbox').close();
setInterval(() => { if ($('lightbox').open && lastFrame && bigIsLive) swapImage($('bigImg'), 'data:image/jpeg;base64,' + lastFrame.data); }, 800);

/* ============================================================ reports view */
let view = 'dashboard', reportData = [], rf = { period: '7', cat: 'all', status: 'all', q: '' };
// a flow's real category (Favourites and White label are views over the categories, not categories of their own)
const groupOf = (name) => name === '__setup' ? 'Setup' : isWlOnly(name) ? 'White label'
  : ((GROUPS.find((g) => g.id !== 'fav' && g.id !== 'wl' && g.test(name)) || {}).title || 'Other');
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayLabel = (k) => new Date(k + 'T12:00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const isFail = (r) => r.status === 'failed' || r.status === 'stopped';

async function loadReports() {
  const box = $('reportsView');
  if (!reportData.length) box.innerHTML = '<section class="glass panel"><h3>Loading reports…</h3></section>';
  try {
    reportData = API !== null ? await (await api('/api/reports')).json()
      : (await (await fetch('runs/index.json', { cache: 'no-store' })).json()).map((r) => ({ ...r, failures: [], failedTests: [], options: {}, thankYou: 0 }));
  } catch { reportData = []; }
  renderReports();
}

function filteredRows() {
  const now = Date.now(), today = dayKey(now);
  const days = { today: 0, '7': 7, '30': 30, all: Infinity }[rf.period];
  const q = rf.q.trim().toLowerCase();
  return reportData.filter((r) => r.script !== '__setup').filter((r) => {
    if (rf.period === 'today') { if (dayKey(r.started) !== today) return false; }
    else if (days !== Infinity && now - r.started > days * 86400000) return false;
    if (rf.cat !== 'all' && groupOf(r.script) !== rf.cat) return false;
    if (rf.status === 'passed' && r.status !== 'passed') return false;
    if (rf.status === 'failed' && !isFail(r)) return false;
    if (q) {
      const hay = [meta(r.script).t, r.script, ...(r.failures || []).map((f) => `${f.flow} ${f.at} ${f.reason}`), ...(r.failedTests || []), r.options && r.options.productId].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderReports() {
  const box = $('reportsView'); if (!box) return;
  const rows = filteredRows();
  const cats = [...new Set(reportData.filter((r) => r.script !== '__setup').map((r) => groupOf(r.script)))];
  const chip = (key, val, label) => `<button class="rchip" data-f="${key}" data-v="${esc(val)}" aria-pressed="${rf[key] === val}">${esc(label)}</button>`;
  const passed = rows.filter((r) => r.status === 'passed').length, failed = rows.filter(isFail).length;
  const testsRun = rows.reduce((a, r) => a + (r.passed || 0) + (r.failed || 0), 0);
  const secs = rows.reduce((a, r) => a + (r.seconds || 0), 0);
  const pct = rows.length ? Math.round((passed / rows.length) * 100) : 0;

  box.innerHTML = `
    <section class="glass panel rfilters">
      <div class="rrow"><span class="rlab">Period</span>${chip('period', 'today', 'Today')}${chip('period', '7', 'Last 7 days')}${chip('period', '30', 'Last 30 days')}${chip('period', 'all', 'All')}</div>
      <div class="rrow"><span class="rlab">Category</span>${chip('cat', 'all', 'All')}${cats.map((c) => chip('cat', c, c)).join('')}</div>
      <div class="rrow"><span class="rlab">Result</span>${chip('status', 'all', 'All')}${chip('status', 'passed', 'Passed')}${chip('status', 'failed', 'Failed or stopped')}
        <input class="search rsearch" id="rq" type="search" placeholder="Search flows, products, failure text" value="${esc(rf.q)}" aria-label="Search reports">
        <span class="ractions"><button class="hbtn" id="csvBtn">Download CSV</button><button class="hbtn" id="printBtn">Print / save as PDF</button></span></div>
    </section>
    <section class="kpis">
      <div class="glass kpi"><b>${rows.length}</b><span>runs</span></div>
      <div class="glass kpi good"><b>${passed}</b><span>passed</span></div>
      <div class="glass kpi ${failed ? 'bad' : ''}"><b>${failed}</b><span>failed or stopped</span></div>
      <div class="glass kpi ${pct >= 80 ? 'good' : pct < 50 && rows.length ? 'bad' : ''}"><b>${pct}%</b><span>pass rate</span></div>
      <div class="glass kpi"><b>${testsRun}</b><span>tests run</span></div>
      <div class="glass kpi"><b>${dur(secs)}</b><span>total test time</span></div>
    </section>
    ${rows.length ? `<section class="glass panel"><h3>Runs per day</h3>${chartHtml(rows)}</section>${failuresHtml(rows)}${daysHtml(rows)}`
      : `<section class="glass panel"><h3>No runs in this view</h3><p style="color:var(--muted);margin:0">${reportData.length ? 'Try a longer period or clear the filters.' : 'Runs you start from the dashboard are saved here, day by day.'}</p></section>`}`;

  box.querySelectorAll('.rchip').forEach((b) => (b.onclick = () => { rf[b.dataset.f] = b.dataset.v; renderReports(); }));
  const rq = $('rq'); rq.oninput = () => { rf.q = rq.value; clearTimeout(rq.t); rq.t = setTimeout(() => { renderReports(); const n = $('rq'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  $('csvBtn').onclick = () => downloadCsv(rows);
  $('printBtn').onclick = () => window.print();
  box.querySelectorAll('[data-open]').forEach((el) => (el.onclick = (e) => { if (e.target.closest('a')) return; setView('runner'); openRun(el.dataset.open); }));
}

function chartHtml(rows) {
  const first = Math.min(...rows.map((r) => r.started));
  const span = Math.min(30, Math.max(1, Math.ceil((Date.now() - first) / 86400000) + 1));
  const days = Array.from({ length: span }, (_, i) => dayKey(Date.now() - (span - 1 - i) * 86400000));
  const by = Object.fromEntries(days.map((d) => [d, { p: 0, f: 0 }]));
  for (const r of rows) { const k = dayKey(r.started); if (by[k]) r.status === 'passed' ? by[k].p++ : isFail(r) && by[k].f++; }
  const max = Math.max(1, ...days.map((d) => by[d].p + by[d].f));
  const W = 900, H = 170, bw = Math.min(46, (W - 40) / days.length - 6);
  const bars = days.map((d, i) => {
    const x = 30 + i * ((W - 40) / days.length), hp = (by[d].p / max) * (H - 40), hf = (by[d].f / max) * (H - 40);
    const lab = new Date(d + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' });
    return `<g><title>${lab}: ${by[d].p} passed, ${by[d].f} failed</title>
      <rect x="${x}" y="${H - 22 - hp}" width="${bw}" height="${hp}" rx="3" fill="var(--pass)"/>
      <rect x="${x}" y="${H - 22 - hp - hf}" width="${bw}" height="${hf}" rx="3" fill="var(--fail)"/>
      ${days.length <= 14 || i % Math.ceil(days.length / 10) === 0 ? `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--muted)">${lab}</text>` : ''}</g>`;
  }).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Passed and failed runs per day">
    <line x1="24" y1="${H - 22}" x2="${W - 6}" y2="${H - 22}" stroke="var(--edge)"/>${bars}</svg>
    <div class="legend"><span><i style="background:var(--pass)"></i>Passed</span><span><i style="background:var(--fail)"></i>Failed or stopped</span></div></div>`;
}

function failuresHtml(rows) {
  const map = new Map();
  for (const r of rows.filter(isFail)) {
    const items = r.failures && r.failures.length ? r.failures.map((f) => ({ at: f.flow || (f.at || '').replace(/\[STEP \d+\/\d+\]\s*/, ''), why: f.reason || '' }))
      : [{ at: r.problem && PROBLEM_TEXT[r.problem] ? 'Setup' : (r.failedTests || [])[0] || meta(r.script).t, why: r.problem && PROBLEM_TEXT[r.problem] ? PROBLEM_TEXT[r.problem].title : r.status === 'stopped' ? 'Stopped by hand' : 'See the run log' }];
    for (const it of items) {
      const key = (it.at + ' | ' + it.why.replace(/"[^"]*"/g, '"…"').replace(/\d+/g, '#')).slice(0, 180);
      const e = map.get(key) || { at: it.at, why: it.why, n: 0, last: 0, id: r.id };
      e.n++; if (r.started > e.last) { e.last = r.started; e.id = r.id; }
      map.set(key, e);
    }
  }
  const top = [...map.values()].sort((a, b) => b.n - a.n || b.last - a.last).slice(0, 6);
  if (!top.length) return '';
  return `<section class="glass panel"><h3>Most common failures</h3>${top.map((f) => `
    <div class="frow" data-open="${esc(f.id)}" tabindex="0"><span class="fcount">${f.n}×</span>
      <div><b>${esc(f.at || 'Unknown step')}</b><small>${esc(f.why)}</small></div><span class="flast">last ${when(f.last)}</span></div>`).join('')}</section>`;
}

function daysHtml(rows) {
  const groups = {};
  for (const r of rows) (groups[dayKey(r.started)] = groups[dayKey(r.started)] || []).push(r);
  return Object.keys(groups).sort().reverse().map((k) => {
    const list = groups[k].sort((a, b) => b.started - a.started);
    const p = list.filter((r) => r.status === 'passed').length, f = list.filter(isFail).length;
    return `<section class="glass panel day"><div class="dayhead"><h3>${esc(dayLabel(k))}</h3>
        <span class="dstat">${list.length} run${list.length > 1 ? 's' : ''}</span><span class="dstat good">${p} passed</span>${f ? `<span class="dstat bad">${f} failed</span>` : ''}
        <span class="dstat">${dur(list.reduce((a, r) => a + (r.seconds || 0), 0))}</span></div>
      <table><thead><tr><th>Time</th><th>Flow</th><th>Category</th><th>Result</th><th>Tests</th><th>Time taken</th><th>Report</th></tr></thead><tbody>
      ${list.map((r) => { const o = r.options || {}; const extra = [r.workers > 1 && `${r.workers} workers`, o.browsers && o.browsers.length && (o.browsers.length > 1 || o.browsers[0] !== 'chromium') && o.browsers.map(browserName).join(' + '), o.productId && `QA ${o.productId}`].filter(Boolean).join(', ');
        const why = isFail(r) ? ((r.failures || [])[0] ? r.failures[0].reason : r.problem && PROBLEM_TEXT[r.problem] ? PROBLEM_TEXT[r.problem].title : '') : '';
        return `<tr class="rrun" data-open="${esc(r.id)}" tabindex="0"><td class="num">${new Date(r.started).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
          <td>${esc(meta(r.script).t)}${extra ? `<small class="sub">${esc(extra)}</small>` : ''}${why ? `<small class="sub bad">${esc(why.slice(0, 140))}</small>` : ''}</td>
          <td>${esc(groupOf(r.script))}</td><td class="st ${cls(r.status)}">${esc(STATUS[r.status] || r.status)}</td>
          <td class="num">${r.passed || 0} passed${r.failed ? `, ${r.failed} failed` : ''}</td><td class="num">${dur(r.seconds || 0)}</td>
          <td>${r.report ? `<a href="${API !== null ? `${API}/dashboard/${r.report}` : r.report}" target="_blank" rel="noopener">Playwright</a>` : '<span style="color:var(--faint)">–</span>'}</td></tr>`; }).join('')}
      </tbody></table></section>`;
  }).join('');
}

function downloadCsv(rows) {
  const head = ['date', 'time', 'flow', 'category', 'result', 'tests_passed', 'tests_failed', 'duration_seconds', 'workers', 'browsers', 'product_id', 'failure'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map((r) => { const d = new Date(r.started), o = r.options || {};
    return [dayKey(r.started), d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), meta(r.script).t, groupOf(r.script), r.status, r.passed || 0, r.failed || 0, r.seconds || 0,
      r.workers || 1, (o.browsers || []).join('+'), o.productId || '', (r.failures || [])[0] ? `${r.failures[0].at} - ${r.failures[0].reason}` : ''].map(q).join(','); });
  const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `flexifunnels-test-report-${dayKey(Date.now())}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ============================================================ views (sidebar) */
const VIEWS = {
  dashboard: ['BugHunter Dashboard', 'Run, monitor and analyze your Playwright tests in real time'],
  run: ['Run a flow', 'Pick a flow, start it and watch it run. Tick several to queue them'],
  results: ['Test Results', 'Every run, newest first'],
  reports: ['Reports', 'Daily reports, pass rates and the most common failures'],
  scripts: ['Custom Scripts', 'Import, write and run your own scenarios'],
  bugs: ['Bug Sheet', 'Bugs found while testing: steps, screenshots, open / closed, PDF'],
  wlaudit: ['White label audit', 'The latest white-label branding audit: verdict, every bug with evidence, apps, domains, emails, banners'],
  subs: ['Subscriptions', 'Subscriptions to check later: renewal day, emails, pause / resume, grace period - with reminders'],
  schedules: ['Schedules', 'Run flows automatically at a set time (e.g. a nightly regression)'],
  shift: ['Shift Report', 'End of shift: your runs and bugs as a report file for your team lead'],
  team: ['Team Dashboard', 'Import your team\'s shift reports and see the team\'s analysis'],
  settings: ['Settings', 'Defaults for new runs, notifications, data and the look of the dashboard'],
  qa: ['QA Lab - bugs', 'Upload bug sheets; BugHunter extracts the bugs, analyses them and writes test cases'],
  qacases: ['QA Lab - test cases', 'Review, edit and approve test cases; automate them; run the approved ones'],
  qasuites: ['QA Lab - suites', 'Smoke, critical, bug and module regression suites'],
  qasupport: ['QA Lab - support & MCP', 'Customer questions -> tests (MCP + live page + privacy probe) -> reply in the team format; MCP connector checks'],
  qareport: ['QA Lab - report', 'Factual QA report (Excel / CSV / JSON / PDF) and the product knowledge'],
  assistant: ['Flexi BugHunter', 'Your AI bug hunter - tell it what to test: it finds the flow, runs it when you click, explains failures, writes and saves tests'],
};
/* The menu: 5 sections; a section with several pages shows them as tabs next to it. Each section remembers its last page. */
const NAV = [
  { id: 'run', views: ['run', 'dashboard', 'scripts', 'schedules'] },
  { id: 'assistant', views: ['assistant'] },
  { id: 'qa', views: ['qa', 'qacases', 'qasuites', 'qasupport', 'qareport'] },
  { id: 'results', views: ['results', 'reports', 'subs', 'wlaudit'] },
  { id: 'bugs', views: ['bugs'] },
  { id: 'team', views: ['shift', 'team'] },
  { id: 'settings', views: ['settings'] },
];
const SUBNAV = { run: 'Run a flow', dashboard: 'Overview', scripts: 'Custom scripts', schedules: 'Schedules', results: 'Runs', reports: 'Reports', subs: 'Subscriptions', wlaudit: 'White label audit', qa: 'Bugs', qacases: 'Test cases', qasuites: 'Suites', qasupport: 'Support & MCP', qareport: 'Report & knowledge', shift: 'My shift', team: 'Team dashboard' };
const sectionOf = (v) => NAV.find((g) => g.views.includes(v)) || NAV[0];
/** one colour per top-bar page (styles.css .navitem[data-group]); its sub-tabs use the same colour */
const NAV_COLORS = { run: '#5AA9FF', assistant: '#FF8FB1', qa: '#B28CFF', results: '#3DDC97', bugs: '#FF6B6B', team: '#FFA36B', settings: '#9AA6C1' };
function renderSubnav() {
  const g = sectionOf(view), el = $('subnav'); if (!el) return;
  el.style.setProperty('--nc', NAV_COLORS[g.id] || 'var(--sky)');
  el.innerHTML = g.views.length > 1 ? g.views.map((v) => `<button role="tab" data-sub="${v}" aria-selected="${v === view}">${esc(SUBNAV[v] || VIEWS[v][0])}</button>`).join('') : '';
}
function setView(v) {
  if (v === 'runner' || v === 'cases') v = 'run'; // old links: Test Cases is part of "Run a flow" now
  view = VIEWS[v] ? v : 'run';
  setPref('ff-nav-' + sectionOf(view).id, view);
  document.body.dataset.view = view;
  document.body.dataset.section = sectionOf(view).id; // the run options + "Choose tests…" only show in the Run section
  document.body.classList.toggle('view-reports', view === 'reports');
  document.querySelectorAll('.navitem').forEach((b) => b.setAttribute('aria-current', b.dataset.group === sectionOf(view).id ? 'page' : 'false'));
  renderSubnav();
  renderRunBar();
  renderSideCats();
  markEnv();
  $('pageTitle').textContent = VIEWS[view][0]; $('pageSub').textContent = VIEWS[view][1];
  try { history.replaceState(null, '', '#' + view); } catch {}
  if (view === 'reports') loadReports();
  if (view === 'dashboard') renderDash();
  if (view === 'results') { renderResultsView(); loadTriage(); }
  if (view === 'settings') renderSettings();
  if (view === 'assistant' && typeof renderAssistant === 'function') renderAssistant();
  if (view.startsWith('qa') && typeof qaRender === 'function') { qaRender(); if (typeof qaLoad === 'function') qaLoad(); if (view === 'qasupport' && typeof qsLoad === 'function') qsLoad(); }
  if (view === 'shift') renderShift();
  if (view === 'schedules') { renderSchedules(); loadSchedules().then(renderSchedules); }
  if (view === 'team') { renderTeam(); loadTeam().then(renderTeam); }
  if (view === 'scripts') { loadImported().then(renderScripts); renderScripts(); }
  if (view === 'bugs') { renderBugs(); loadBugs().then(renderBugs); }
  if (view === 'subs' && typeof renderSubs === 'function') { renderSubs(); loadSubs().then(renderSubs); }
  if (view === 'wlaudit' && typeof renderWlAudit === 'function') { renderWlAudit(); loadWlAudit().then(renderWlAudit); }
  window.scrollTo({ top: 0 });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.navitem');
  if (b) { const g = NAV.find((x) => x.id === b.dataset.group); setView(g ? pref('ff-nav-' + g.id, g.views[0]) : b.dataset.view); return; }
  const t = e.target.closest('[data-sub]'); if (t) setView(t.dataset.sub);
});

/* ============================================================ defaults (header quick controls + settings) */
const pref = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const savedMode = () => pref('ff-mode', 'headed');
function syncQuick() {
  $('qBrowser').value = savedBrowsers().join(',');
  if (!$('qBrowser').value) $('qBrowser').value = 'chromium';
  $('qMode').value = savedMode(); $('qWorkers').value = String(savedWorkers()); $('qProfile').value = pref('ff-account', 'user');
  $('qStop').hidden = !running;
  $('qStop').textContent = isWaiting() ? 'Finish run' : 'Stop';
  $('qStop').className = 'btn ' + (isWaiting() ? 'go' : 'stopall');
  $('navRunning').hidden = !running;
  $('qSumText').textContent = runSummary();
}
// the run defaults live in ONE place: the chip in the top bar (its pop-up holds the choices)
$('qSummary').onclick = (e) => { e.stopPropagation(); const pop = $('qPop'); pop.hidden = !pop.hidden; $('qSummary').setAttribute('aria-expanded', String(!pop.hidden)); };
document.addEventListener('click', (e) => { const pop = $('qPop'); if (!pop.hidden && !e.target.closest('.qwrap')) { pop.hidden = true; $('qSummary').setAttribute('aria-expanded', 'false'); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('qPop').hidden) { $('qPop').hidden = true; $('qSummary').setAttribute('aria-expanded', 'false'); $('qSummary').focus(); } });
$('qBrowser').onchange = () => { setPref('ff-browsers', $('qBrowser').value);
  if ($('qBrowser').value === 'firefox') toast('Firefox runs normally, but has no live view on the dashboard (Chromium and Edge do).'); syncQuick(); };
$('qMode').onchange = () => { setPref('ff-mode', $('qMode').value); syncQuick(); };
$('qWorkers').onchange = () => { setPref('ff-workers', $('qWorkers').value); syncQuick(); };
$('qProfile').onchange = () => { setPref('ff-account', $('qProfile').value); syncQuick(); const pv = $('qProfile').value;
  toast(pv === 'test' ? 'Test account: new features (gateway search, new bumps...) - login from Settings -> Test account'
    : pv === 'whitelabel' ? 'White label: the client\'s white-label app - address and login from Settings -> White label'
    : 'User account: your own login, the live (old) UI'); };
$('qRun').onclick = () => { showBoard(); const q = $('bq'); if (q) q.focus(); };
if ($('endShift')) $('endShift').onclick = () => setView('shift');
$('newBugTop').onclick = async () => { if (viewing && viewing.status && viewing.status !== 'passed' && view === 'run') return reportRunAsBug();
  const pre = viewing ? { flow: meta(viewing.script).t, runId: viewing.id, ...linksFromLog(logLines) } : {}; loadBugs(); openBug(null, pre); };
$('qStop').onclick = async () => { $('qStop').disabled = true; await stopOrFinish(); setTimeout(() => ($('qStop').disabled = false), 3000); };
/** The defaults every new run uses (the run panel can still change them). */
const runDefaults = () => ({ browsers: savedBrowsers(), workers: savedWorkers(), headless: savedMode() === 'headless',
  closeWhenDone: pref('ff-close', '1') === '1', manualWait: Number(pref('ff-manual-wait', '5')), manualAssist: pref('ff-manual', '1') === '1', aiPrompts: pref('ff-aiprompts', 'fixed'),
  // the White label tab always runs on the white-label app; elsewhere the run bar's Profile
  account: view === 'run' && group === 'wl' ? 'whitelabel' : pref('ff-account', 'user') });
const ACCOUNT_LABEL = { user: 'User account', test: 'Test account', whitelabel: 'White label' };

/* ============================================================ queue */
let queueItems = [];
async function runQueue(names, extra = {}) {
  const items = names.map((n) => ({ script: n, label: meta(n).t }));
  const r = await api('/api/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, options: { ...runDefaults(), ...extra } }) }).catch(() => null);
  if (!r || !r.ok) { toast('Could not start the selected tests'); return; }
  queueItems = (await r.json()).items || [];
  toast(`${names.length} test${names.length > 1 ? 's' : ''} queued: they run one after another`);
  syncQuick(); renderRunBar();
}

/* ============================================================ dashboard */
let dashRun = null, dashLogs = [], dashTab = 'viewport';
const nowTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
function logLevel(l) {
  if (/✅|✓|PASSED|passed\b|COMPLETED/.test(l)) return 'PASS';
  if (/❌|✘|Error|FAILED|failed\b/.test(l)) return 'ERROR';
  if (/✋|MANUAL STEP/.test(l)) return 'WAIT';
  return 'INFO';
}
function pushDashLog(line, ts) {
  if (!KEY.test(line) || /^[=#!~]{10,}/.test(line.trim())) return;
  dashLogs.push({ ts: ts || '', lv: logLevel(line), msg: line.replace(/^>>>\s*/, '').trim() });
  if (dashLogs.length > 200) dashLogs.shift();
  if (view === 'dashboard') { const box = $('dLogs'); if (box) { box.insertAdjacentHTML('beforeend', logRow(dashLogs[dashLogs.length - 1])); box.scrollTop = box.scrollHeight; } }
}
const logRow = (l) => `<div><span class="ts">${esc(l.ts)}</span><span class="lv-${l.lv}">[${l.lv}]</span><span>${esc(l.msg)}</span></div>`;
async function loadDashRun() {
  if (running) { dashRun = running; return; }
  const last = runs.find((r) => r.script !== '__setup');
  if (!last) { dashRun = null; return; }
  if (dashRun && dashRun.id === last.id && dashRun.summary) return;
  try {
    dashRun = API !== null ? await (await api(`/api/runs/${last.id}`)).json() : await (await fetch(`runs/${last.id}.json`, { cache: 'no-store' })).json();
    const txt = await (await (API !== null ? api(`/api/runs/${last.id}/log`) : fetch(`runs/${last.id}.log`))).text();
    dashLogs = []; txt.split(/\r?\n/).forEach((l) => pushDashLog(l, ''));
  } catch { dashRun = null; }
}
function counts(v) {
  const s = (v && v.summary) || {}, t = s.tests || [];
  const passed = Math.max(s.passed || 0, t.filter((x) => x.status === 'passed').length);
  const failed = Math.max(s.failed || 0, t.filter((x) => /failed|timedout|interrupted/.test(x.status)).length);
  const skipped = Math.max(s.skipped || 0, t.filter((x) => x.status === 'skipped').length);
  const total = Math.max(s.total || 0, passed + failed + skipped);
  return { passed, failed, skipped, total, done: passed + failed + skipped };
}
async function renderDash() {
  const box = $('dashView'); if (!box) return;
  await loadDashRun();
  const v = dashRun, c = counts(v), isLive = v && running && v.id === running.id;
  const rate = c.passed + c.failed ? Math.round((c.passed / (c.passed + c.failed)) * 100) : 0;
  const prev = runs.filter((r) => r.script !== '__setup' && (!v || r.id !== v.id) && (r.passed || r.failed))[0];
  const prevRate = prev ? Math.round(((prev.passed || 0) / ((prev.passed || 0) + (prev.failed || 0))) * 100) : null;
  const delta = prevRate === null || !(c.passed + c.failed) ? '' : `${rate - prevRate >= 0 ? '+' : ''}${rate - prevRate}% from last run`;
  const pctOf = (n) => (c.total ? `${Math.round((n / c.total) * 100)}%` : '0%');
  const o = (v && v.options) || {};
  const st = v ? stOf(v) : 'none';
  const running1 = isLive && c.done < c.total ? 1 : 0, pending = Math.max(0, c.total - c.done - running1);
  const pct = c.total ? Math.round((c.done / c.total) * 100) : v && v.status === 'passed' ? 100 : 0;
  const R = 46, C = 2 * Math.PI * R;
  const s = (v && v.summary) || {};
  const flows = [...new Set((s.steps || []).map((x) => x.flow))];
  const lastFlow = flows[flows.length - 1];
  const stepList = (s.steps || []).filter((x) => x.flow === lastFlow).sort((a, b) => a.n - b.n);
  const screens = (v && v.screens) || [];
  box.innerHTML = `
    <section class="dkpis">
      <div class="glass dkpi"><span class="ico t">≡</span><div><span>Total tests</span><b>${c.total}</b><small>${v ? esc(meta(v.script).t).slice(0, 34) : 'no runs yet'}</small></div></div>
      <div class="glass dkpi"><span class="ico p">✓</span><div><span>Passed</span><b>${c.passed}</b><small>${pctOf(c.passed)} pass</small></div></div>
      <div class="glass dkpi"><span class="ico f">✕</span><div><span>Failed</span><b>${c.failed}</b><small>${pctOf(c.failed)} fail</small></div></div>
      <div class="glass dkpi"><span class="ico s">⊘</span><div><span>Skipped</span><b>${c.skipped}</b><small>${pctOf(c.skipped)} skipped</small></div></div>
      <div class="glass dkpi"><span class="ico r">%</span><div><span>Pass rate</span><b>${rate}%</b><small>${delta ? esc(delta) : '&nbsp;'}</small></div></div>
    </section>
    <div class="dgrid">
      <div class="dcol">
        <section class="glass panel livecard">
          <div class="lhead"><h3>${isLive ? 'Live test run' : 'Last test run'}</h3>${v ? `<span class="status ${st}">${STATUS[st] || st}</span>` : ''}
            <span class="ltime" id="dTime">${v ? dur(isLive ? Math.round((Date.now() - v.started) / 1000) : v.seconds || 0) : ''}</span></div>
          ${v ? `<div style="margin-top:8px;font-weight:600">${esc(meta(v.script).t)}</div>
          <div class="lsub">${runEnv(v) !== 'user' ? envBadge(v) : ''}<span>${esc((o.browsers || ['chromium']).map(browserName).join(' + '))}</span><span>${o.headless ? 'Headless' : 'Headed'}</span><span>Workers: ${o.workers || 1}</span><span>${when(v.started)}</span></div>
          <div class="bar ${isLive ? 'live' : ''}"><div style="width:${pct}%;${st === 'failed' ? 'background:var(--fail)' : ''}"></div></div>
          <div class="meta" style="justify-content:space-between"><span>${c.done} / ${c.total || '?'} tests completed</span><span>${pct}%</span></div>
          ${stepList.length ? `<div class="steps" style="margin-top:12px">${stepList.map((x) => `<span class="step ${x.state === 'running' && !isLive ? 'failed' : x.state}"><span class="n">${x.n}</span>${esc(x.title)}</span>`).join('')}</div>` : ''}
          <div class="ltabs" role="tablist">${[['viewport', 'Browser viewport'], ['steps', 'Test steps'], ['logs', 'Console logs'], ['screens', 'Screenshots']].map(([k, t]) => `<button role="tab" data-dt="${k}" aria-selected="${dashTab === k}">${t}</button>`).join('')}</div>
          <div id="dTab">${dashTabHtml(v)}</div>`
          : `<p style="color:var(--muted);margin:10px 0 0">No runs yet. Press <b>Choose tests…</b> at the top to pick what to run.</p>`}
        </section>
      </div>
      <div class="dcol">
        <section class="glass panel"><h3>Test execution progress</h3>
          <div class="ring"><svg viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="${R}" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="10"/>
            <circle cx="55" cy="55" r="${R}" fill="none" stroke="var(--pass)" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct / 100)}" transform="rotate(-90 55 55)" style="transition:stroke-dashoffset .6s var(--ease)"/>
            <text x="55" y="61" text-anchor="middle" fill="var(--text)" font-size="20" font-weight="700">${pct}%</text></svg>
            <div><b>${c.done} / ${c.total || 0}</b><div style="color:var(--muted);font-size:13px">tests completed</div></div></div>
          <div class="legend2">
            <div><i style="background:var(--pass)"></i>Passed<b>${c.passed}</b></div><div><i style="background:var(--fail)"></i>Failed<b>${c.failed}</b></div>
            <div><i style="background:var(--run)"></i>Skipped<b>${c.skipped}</b></div><div><i style="background:var(--sky)"></i>Running<b>${running1}</b></div>
            <div><i style="background:transparent;border:1px solid var(--muted)"></i>Pending<b>${pending}</b></div></div>
        </section>
        <section class="glass panel"><div style="display:flex;align-items:center"><h3 style="margin:0">Recent logs</h3>
          <button class="hbtn" style="margin-left:auto" data-goto="run">View all</button></div>
          <div class="logs" id="dLogs" style="margin-top:12px">${dashLogs.slice(-40).map(logRow).join('') || '<div><span></span><span></span><span style="color:#8A95B8">No log lines yet</span></div>'}</div></section>
        <section class="glass panel mini"><div style="display:flex;align-items:center"><h3 style="margin:0">Recent runs</h3><button class="hbtn" style="margin-left:auto" data-goto="results">All results</button></div>
          ${runs.filter((r) => r.script !== '__setup').slice(0, 5).map((r) => `<div class="row2" data-openrun="${esc(r.id)}"><span>${esc(meta(r.script).t)} ${envBadge(r)}<small>${when(r.started)}</small></span><span class="pill2 ${cls(r.status)}">${esc(STATUS[r.status] || r.status)}</span><span class="num">${dur(r.seconds || 0)}</span></div>`).join('') || '<p style="color:var(--muted);margin:8px 0 0">Nothing yet.</p>'}
        </section>
      </div>
    </div>
    <section class="glass panel"><div style="display:flex;align-items:center;gap:10px"><h3 style="margin:0">All application screens <span style="color:var(--muted);font-weight:400">(captured during the test)</span></h3>
      <span style="margin-left:auto;color:var(--muted);font-size:12.5px">${screens.length} screen${screens.length === 1 ? '' : 's'}</span></div>
      ${screens.length ? `<div class="screens" style="margin-top:12px">${screens.map((x) => shotHtml(x)).join('')}</div>`
        : `<p style="color:var(--muted);margin:10px 0 0">${v && ((v.options || {}).browsers || []).every((b) => b === 'firefox') && ((v.options || {}).browsers || []).length ? 'No screens for Firefox runs: screens come from the live view, which works for Chromium and Edge.' : v ? 'No screens for this run. Screens are captured while the live view is on (Chromium and Edge).' : 'Screens from the test browser show up here while a test runs.'}</p>`}
    </section>`;
  box.querySelectorAll('[data-dt]').forEach((b) => (b.onclick = () => { dashTab = b.dataset.dt; box.querySelectorAll('[data-dt]').forEach((x) => x.setAttribute('aria-selected', String(x === b))); $('dTab').innerHTML = dashTabHtml(dashRun); bindShots(); }));
  bindShots();
  const lg = $('dLogs'); if (lg) lg.scrollTop = lg.scrollHeight;
}
const fileUrl = (rel) => (API !== null ? `${API}/dashboard/${rel}` : rel);
const shotHtml = (x) => `<button class="shot" data-shot="${esc(fileUrl(x.file))}"><img loading="lazy" src="${esc(fileUrl(x.file))}" alt=""><span>${x.n}. ${esc(x.title || x.page)}</span><small>${esc(x.page)} · ${esc(agoTxt(x.at))}</small></button>`;
const agoTxt = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };
function bindShots() {
  document.querySelectorAll('[data-shot]').forEach((b) => (b.onclick = () => { $('bigImg').src = b.dataset.shot; bigIsLive = false; $('lightbox').showModal(); }));
  document.querySelectorAll('[data-openrun]').forEach((b) => (b.onclick = () => { setView('run'); openRun(b.dataset.openrun); }));
  document.querySelectorAll('[data-goto]').forEach((b) => (b.onclick = () => setView(b.dataset.goto)));
  const scr = $('dScr'); if (scr) scr.onclick = () => { if (lastFrame && lastFrame.data) { $('bigImg').src = 'data:image/jpeg;base64,' + lastFrame.data; bigIsLive = true; $('lightbox').showModal(); } };
}
let bigIsLive = true;
function dashTabHtml(v) {
  if (!v) return '';
  const s = v.summary || {};
  if (dashTab === 'viewport') {
    const show = lastFrame && lastFrame.data && lastFrame.id === v.id && liveMode !== 'off';
    const lastShot = !show && (v.screens || []).length ? v.screens[v.screens.length - 1] : null;
    if (lastShot) return `<div class="browserframe"><div class="bar2"><i style="background:#FF6B6B"></i><i style="background:#FFC247"></i><i style="background:#3DDC97"></i>
      <span class="u">${esc(lastShot.url)}</span><span>last screen</span></div>
      <div class="scr" data-shot="${esc(fileUrl(lastShot.file))}"><img alt="Last screen of this run" src="${esc(fileUrl(lastShot.file))}"></div></div>`;
    const onlyFirefox = ((v.options || {}).browsers || []).length && v.options.browsers.every((b) => b === 'firefox');
    if (!show && onlyFirefox) return `<div class="browserframe"><div class="bar2"><i style="background:#FF6B6B"></i><i style="background:#FFC247"></i><i style="background:#3DDC97"></i><span class="u"></span></div>
      <div class="scr"><span style="padding:20px;text-align:center">Live view isn't available for Firefox: it has no debugging port for the picture.<br>The test runs normally in its own Firefox window. Pick Chromium or Edge to watch it here.</span></div></div>`;
    return `<div class="browserframe"><div class="bar2"><i style="background:#FF6B6B"></i><i style="background:#FFC247"></i><i style="background:#3DDC97"></i>
      <span class="u" id="dUrl">${esc(show ? lastFrame.url : '')}</span><span>${running && running.id === v.id ? '● live' : show ? 'last screen' : ''}</span></div>
      <div class="scr" id="dScr">${show ? `<img id="dImg" alt="Test browser" src="data:image/jpeg;base64,${lastFrame.data}">` : `<span>${liveMode === 'off' ? 'Live view is off (Settings).' : running && running.id === v.id ? 'Waiting for the test browser…' : 'The test browser shows here during a run.'}</span>`}</div></div>`;
  }
  if (dashTab === 'steps') {
    const flows = [...new Set((s.steps || []).map((x) => x.flow))];
    return flows.length ? flows.map((f) => `<div class="flowblock"><h4>${esc(f)}</h4><div class="steps">${(s.steps || []).filter((x) => x.flow === f).sort((a, b) => a.n - b.n).map((x) => `<span class="step ${x.state}"><span class="n">${x.n}</span>${esc(x.title)}</span>`).join('')}</div>${pathHtml(s.path || [], f)}</div>`).join('')
      : '<p style="color:var(--muted)">No steps reported yet.</p>';
  }
  if (dashTab === 'logs') return `<div class="logs" style="max-height:340px">${dashLogs.slice(-150).map(logRow).join('') || '<div><span></span><span></span><span>No log lines yet</span></div>'}</div>`;
  const shots = (s.screenshots || []).map((p) => 'test-results/' + p.split(/[\\/]test-results[\\/]/).pop().replace(/\\/g, '/'));
  return `${(v.screens || []).length ? `<div class="screens">${v.screens.map(shotHtml).join('')}</div>` : '<p style="color:var(--muted)">No captured screens for this run.</p>'}
    ${shots.length ? `<h4 style="margin:14px 0 6px">Failure screenshots</h4>${shots.map((r) => `<div><a class="url" href="${API !== null ? `${API}/${r}` : `../${r}`}" target="_blank" rel="noopener">${esc(r)}</a></div>`).join('')}` : ''}`;
}

/* ============================================================ test cases */
/* ============================================================ test results */
let resFilter = 'all';
/* ---------------------------------------------------------------- failure triage (Results): what keeps failing, and why */
let triage = null, triageDays = 14;
async function loadTriage() {
  if (API === null) return;
  try { triage = await (await api(`/api/triage?days=${triageDays}`)).json(); } catch { triage = null; }
  if (view === 'results') renderResultsView();
}
function triageHtml() {
  // each flow's latest finished run (per environment, following the Results filter): the ones failing right now
  const byEnv = failingNowByEnv();
  const failingNow = resEnv === 'wl' ? byEnv.wl : resEnv === 'main' ? byEnv.main : [...byEnv.main, ...byEnv.wl];
  const needNames = failingNow.filter((r) => meta(r.script).fields.some((f) => f.required));
  const queueable = failingNow.filter((r) => !needNames.includes(r));
  const groups = (triage && triage.groups) || [];
  const nm = (n) => esc(meta(n).short || meta(n).t);
  return `<section class="glass panel triage">
    <div class="ctool"><h3 style="margin:0">Failure triage</h3>
      <span class="muted">${failingNow.length} flow${failingNow.length === 1 ? '' : 's'} failing on their last run</span>
      <label class="muted" style="margin-left:auto">Period <select id="tDays">${[7, 14, 30].map((d) => `<option value="${d}" ${d === triageDays ? 'selected' : ''}>${d} days</option>`).join('')}</select></label>
      <button class="btn sm go" id="rerunFailed" type="button" ${queueable.length && API !== null ? '' : 'disabled'} title="Queues every flow whose last run failed, with the run defaults">Re-run failed (${queueable.length})</button></div>
    ${needNames.length ? `<p class="muted tneed">These ask for names - open one to re-run it: ${needNames.map((r) => `<button class="linkbtn" type="button" data-again="${esc(r.script)}">${nm(r.script)}</button>`).join(' · ')}</p>` : ''}
    ${groups.length ? `<table class="cases"><thead><tr><th>Times</th><th>Cause (same error = one row)</th><th>Flows</th><th>Last seen</th><th></th></tr></thead><tbody>
      ${groups.slice(0, 12).map((g) => `<tr><td class="num"><b>${g.count}</b></td><td>${g.kind ? `<span class="kindchip k-${esc(g.kind.category.replace(/\s+/g, '-'))}">${esc(g.kind.label)}</span> ` : ''}<div class="cause">${esc(g.example || g.cause)}</div>${g.at ? `<small class="sub">at ${esc(g.at)}</small>` : ''}</td>
        <td>${g.scripts.map((n) => `<span class="tag">${nm(n)}</span>`).join(' ')}</td><td class="num">${esc(agoTxt(g.last))}</td>
        <td><button class="btn sm" type="button" data-openrun="${esc(g.lastId)}">Open latest</button></td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">${triage ? `No failures in the last ${triageDays} days.` : API === null ? 'Start the dashboard server to see the triage.' : 'Loading…'}</p>`}
  </section>`;
}

let resEnv = pref('ff-res-env', 'all'); // all / main / wl
const resEnvOk = (r) => resEnv === 'all' || (resEnv === 'wl' ? isWlRun(r) : !isWlRun(r));
const envBadge = (r) => { const e = runEnv(r); return e === 'user' ? '' : `<span class="envb ${e === 'whitelabel' ? 'wl' : ''}">${esc(ENV_LABEL[e] || e)}</span>`; };
function renderResultsView() {
  const box = $('resultsView'); if (!box) return;
  const all = runs.filter((r) => r.script !== '__setup' && resEnvOk(r));
  const list = all.filter((r) => resFilter === 'all' || (resFilter === 'passed' ? r.status === 'passed' : r.status !== 'passed'));
  const n = { all: all.length, passed: all.filter((r) => r.status === 'passed').length }; n.failed = n.all - n.passed;
  box.innerHTML = `<section class="glass panel">
    <div class="ctool"><span class="seg2" role="group" aria-label="Environment">${[['all', 'All environments'], ['main', 'Main suite'], ['wl', 'White label']].map(([k, t]) => `<button class="rchip" data-renv="${k}" aria-pressed="${resEnv === k}">${t}</button>`).join('')}</span>
      <span class="seg2" role="group" aria-label="Result">${[['all', 'All'], ['passed', 'Passed'], ['failed', 'Failed or stopped']].map(([k, t]) => `<button class="rchip" data-rf="${k}" aria-pressed="${resFilter === k}">${t} <small>${n[k]}</small></button>`).join('')}</span>
      <a class="btn sm" style="margin-left:auto" href="${esc(reportHref)}" target="_blank" rel="noopener" title="The Playwright HTML report of the latest run">Playwright report ↗</a></div>
    <p class="muted" style="margin:10px 0 0;font-size:12.5px">${list.length} run${list.length === 1 ? '' : 's'} · click one to open it</p>
    <table class="cases" style="margin-top:8px"><thead><tr><th>When</th><th>Flow</th><th>Category</th><th>Result</th><th>Tests</th><th>Browsers</th><th>Time</th></tr></thead><tbody>
    ${list.map((r) => `<tr class="rrun" data-openrun="${esc(r.id)}"><td class="num">${when(r.started)}</td><td>${esc(meta(r.script).t)} ${envBadge(r)}</td><td>${esc(groupOf(r.script))}</td>
      <td><span class="pill2 ${cls(r.status)}">${esc(STATUS[r.status] || r.status)}</span></td><td class="num">${r.passed || 0} passed${r.failed ? `, ${r.failed} failed` : ''}</td>
      <td>${esc((r.browsers && r.browsers.length ? r.browsers : ['chromium']).map(browserName).join(' + '))}${r.workers > 1 ? ` · ${r.workers} workers` : ''}</td><td class="num">${dur(r.seconds || 0)}</td></tr>`).join('') || `<tr><td colspan="7"><div class="empty-next"><b>No runs here yet</b><span>Run a flow and its result, log and screenshots show up here.</span><span class="en-btns"><button class="btn sm go" type="button" data-goto-view="run">Run a flow</button><button class="btn sm" type="button" data-goto-view="assistant">Ask BugHunter what to test</button></span></div></td></tr>`}
    </tbody></table></section>`;
  box.insertAdjacentHTML('afterbegin', triageHtml());
  box.querySelectorAll('[data-rf]').forEach((b) => (b.onclick = () => { resFilter = b.dataset.rf; renderResultsView(); }));
  box.querySelectorAll('[data-renv]').forEach((b) => (b.onclick = () => { resEnv = b.dataset.renv; setPref('ff-res-env', resEnv); renderResultsView(); }));
  const td = $('tDays'); if (td) td.onchange = () => { triageDays = Number(td.value) || 14; triage = null; renderResultsView(); loadTriage(); };
  const rf = $('rerunFailed'); if (rf) rf.onclick = async () => {
    // per environment: white-label failures run again on the white-label app, main-suite failures on the run defaults
    const { main, wl } = failingNowByEnv();
    const ok = (r) => !meta(r.script).fields.some((f) => f.required) && scripts.some((x) => x.name === r.script);
    if (resEnv !== 'wl') { const names = main.filter(ok).map((r) => r.script); if (names.length) await runQueue(names); }
    if (resEnv !== 'main') { const names = wl.filter(ok).map((r) => r.script); if (names.length) await runQueue(names, { account: 'whitelabel' }); }
  };
  bindShots();
}
/** Each flow's latest finished run, per environment, that did not pass. */
function failingNowByEnv() {
  const latest = new Map();
  for (const r of runs) { if (r.script === '__setup' || r.status === 'running') continue; const k = (isWlRun(r) ? 'wl|' : 'main|') + r.script; if (!latest.has(k)) latest.set(k, r); }
  const bad = [...latest.values()].filter((r) => r.status !== 'passed' && scripts.some((x) => x.name === r.script));
  return { main: bad.filter((r) => !isWlRun(r)), wl: bad.filter(isWlRun) };
}

/* ============================================================ settings */
function renderSettings() {
  const box = $('settingsView'); if (!box) return;
  const tog = (id, on) => `<label class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span></span></label>`;
  box.innerHTML = `<div class="sgrid">
    <section class="glass panel"><h3>Defaults for new runs</h3>
      <div class="setrow"><div><b>Browser, mode, tests at the same time, profile</b><small>Set in ONE place: the run-options chip in the top bar. Now: ${esc(runSummary())}</small></div>
        <button class="btn sm" type="button" id="sOpenDefaults">Change at the top</button></div>
      <div class="setrow"><div><b>Close the browser when a run finishes</b><small>Otherwise a single test leaves its Thank You page open.</small></div>${tog('sClose', pref('ff-close', '1') === '1')}</div>
    </section>
    <section class="glass panel"><h3>While a run is going</h3>
      <div class="setrow"><div><b>Live view</b><small>Pictures of the test browser on the dashboard (Chromium and Edge). Also needed for captured screens.</small></div>${tog('sLive', liveMode !== 'off')}</div>
      <div class="setrow"><div><b>Ask me when a step gets stuck</b><small>The run waits for you to do the step by hand, then carries on.</small></div>${tog('sManual', pref('ff-manual', '1') === '1')}</div>
      <div class="setrow"><div><b>How long to wait for me</b><small>Minutes per stuck step.</small></div><input type="number" id="sWait" min="1" max="60" value="${esc(pref('ff-manual-wait', '5'))}" style="width:80px"></div>
    </section>
    <section class="glass panel"><h3>Appearance</h3>
      <div class="setrow"><div><b>Theme</b><small>Night or day colours.</small></div><select id="sTheme"><option value="night">Night</option><option value="day">Day</option></select></div>
      <div class="setrow"><div><b>Accent colour</b><small>Buttons, highlights and the selected page / category.</small></div><span class="swatches" id="sAccent">${ACCENTS.map(([n, c]) => `<button type="button" class="sw" data-ac="${c}" title="${n}" style="background:${c}" aria-pressed="${pref('ff-accent', '') === c}"></button>`).join('')}<input type="color" id="sAccentPick" value="${pref('ff-accent', '#7CC4FF') || '#7CC4FF'}" title="Any colour"><button type="button" class="iconbtn" id="sAccentReset">Default</button></span></div>
      <div class="setrow"><div><b>Glass</b><small>How see-through the panels are over the wallpaper.</small></div>${seg('sGlass', [['clear', 'Clear'], ['normal', 'Normal'], ['frosted', 'Frosted'], ['solid', 'Solid']], pref('ff-glass', 'normal'))}</div>
      <div class="setrow"><div><b>Text size</b><small>Makes everything a little smaller or bigger.</small></div>${seg('sZoom', [['0.9', 'Small'], ['1', 'Normal'], ['1.1', 'Large']], pref('ff-zoom', '1'))}</div>
      <div class="setrow"><div><b>Font</b><small>The dashboard's text. Easy-to-read fonts are marked.</small></div><select id="sFont">${UI_FONTS.map(([k, n]) => `<option value="${k}" ${k === pref('ff-font', 'inter') ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="setrow"><div><b>Code font</b><small>Logs, file names, ids and code.</small></div><select id="sFontCode">${CODE_FONTS.map(([k, n]) => `<option value="${k}" ${k === pref('ff-font-code', 'jetbrains') ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="setrow font-preview"><div><b>Preview</b></div><div><div class="fp-ui">Run passed in 2m 14s · Single product (Stripe) · 12 of 12 steps</div><div class="fp-code">[PRODUCT] ✅ Product "QA x6GcQm FE" created · 0O 1lI</div></div></div>
      <div class="setrow"><div><b>Corners</b></div>${seg('sCorner', [['sharp', 'Sharp'], ['rounded', 'Rounded'], ['round', 'Round']], pref('ff-corners', 'rounded'))}</div>
      <div class="setrow"><div><b>Density</b><small>Compact fits more on the screen.</small></div>${seg('sDensity', [['comfortable', 'Comfortable'], ['compact', 'Compact']], pref('ff-density', 'comfortable'))}</div>
      <div class="setrow"><div><b>Motion</b><small>Speed of live wallpapers and animations.</small></div>${seg('sMotion', [['0', 'Still'], ['0.5', 'Slow'], ['1', 'Normal'], ['2', 'Fast']], pref('ff-motion', '1'))}</div>
      <div class="setrow" style="display:block"><b>Wallpaper</b><div class="wpgrid2" id="sWall"></div></div>
    </section>
    <section class="glass panel"><h3>My details <small style="color:var(--muted);font-weight:400">(my-details.json, kept only on this computer)</small></h3>
      <p style="color:var(--muted);font-size:12.5px;margin:0 0 6px">Each team member puts their own details here. Test sign-ups use your test email with +aliases (you+abc123@company.com), so every test mail comes to you.</p>
      <div class="setrow"><div><b>FlexiFunnels login email</b><small>The account the tests log in with</small></div><input type="text" id="mdLogin" class="search pii" title="Hidden on screen while not in use - click to see or edit" style="width:260px"></div>
      <div class="setrow"><div><b>Login password</b><small id="mdPwHint">Leave empty to keep the saved one</small></div><input type="password" id="mdPw" class="search" style="width:260px" autocomplete="new-password"></div>
      <div class="setrow"><div><b>Email for test sign-ups</b><small>Free trials, buyers, opt-in leads</small></div><input type="text" id="mdTest" class="search pii" title="Hidden on screen while not in use - click to see or edit" style="width:260px"></div>
      <div class="setrow"><div><b>First name</b><small>Used in test names and forms</small></div><input type="text" id="mdName" class="search" style="width:260px"></div>
      <div class="setrow"><div><b>Phone / City</b><small>Filled in on checkout and opt-in forms</small></div><span style="display:flex;gap:8px"><input type="text" id="mdPhone" class="search pii" title="Hidden on screen while not in use - click to see or edit" style="width:126px"><input type="text" id="mdCity" class="search" style="width:126px"></span></div>
      <div class="setrow"><small id="mdNote"></small><button class="btn go" id="mdSave">Save my details</button></div>
    </section>
    <section class="glass panel"><h3>Notifications</h3>
      <div class="setrow"><div><b>Desktop notifications</b><small>When a run finishes, or a run is waiting for you (e.g. a payment or a manual step) while you are in another window.</small></div>${tog('sNotify', pref('ff-notify', '0') === '1')}</div>
      <div class="setrow"><div><b>Sounds</b><small>A short chime when a run passes, fails, or needs you.</small></div>${tog('sSound', pref('ff-sound', '0') === '1')}</div>
      <div class="setrow"><div><b>Test it</b><small>Shows a sample notification and plays the sound.</small></div><button class="btn sm" id="sNotifyTest">Try</button></div>
    </section>
    <section class="glass panel"><h3>Email run results <small style="color:var(--muted);font-weight:400">like GitHub's workflow emails</small></h3>
      <div class="setrow"><div><b>Email me after a run</b><small>Flow, Passed / Failed, the steps, where and why it failed, the failure screenshot and a "View run" link.</small></div>${tog('sMailOn', false)}</div>
      <div class="setrow"><div><b>Send to</b><small>One or more addresses, comma separated.</small></div><input type="text" id="sMailTo" class="search" style="width:260px" placeholder="you@company.com"></div>
      <div class="setrow"><div><b>When</b></div><select id="sMailWhen"><option value="failures">Only when a run fails or stops</option><option value="all">After every run</option></select></div>
      <details class="mail-acc"><summary>Mail account (SMTP) <small class="muted" id="sMailAcc"></small></summary>
        <div class="setrow"><div><b>Server</b><small>Gmail / Google Workspace: smtp.gmail.com, port 465.</small></div><span><input type="text" id="sMailHost" class="search" style="width:170px"> <input type="number" id="sMailPort" class="search" style="width:80px"></span></div>
        <div class="setrow"><div><b>Account</b><small>The mailbox that sends the emails.</small></div><input type="text" id="sMailUser" class="search" style="width:260px" placeholder="you@company.com" autocomplete="off"></div>
        <div class="setrow"><div><b>App password</b><small>Not your normal password: Google Account -> Security -> 2-Step Verification -> App passwords. Saved only on this computer (notify-email.json).</small></div><input type="password" id="sMailPass" class="search" style="width:260px" autocomplete="new-password"></div>
      </details>
      <div class="setrow"><div><small class="muted" id="sMailState"></small></div><span><button class="btn sm go" id="sMailSave">Save</button> <button class="btn sm" id="sMailTest">Send a test email</button></span></div>
    </section>
    <section class="glass panel"><h3>Data</h3>
      <div class="setrow"><div><b>Export settings</b><small>Your dashboard choices (browsers, mode, workers, theme, wallpaper…) as a file, to copy to another computer.</small></div><button class="btn sm" id="sExport">Export</button></div>
      <div class="setrow"><div><b>Import settings</b><small>Load a settings file exported from another dashboard.</small></div><button class="btn sm" id="sImport">Import</button><input type="file" id="sImportFile" accept=".json" hidden></div>
      <div class="setrow"><div><b>Clear run history</b><small>Deletes the saved runs, logs, captured screens and archived Playwright reports in dashboard/runs. Bugs are kept.</small></div><button class="btn sm stopall" id="sClear">Clear history</button></div>
    </section>
    <section class="glass panel"><h3>Product setup <small style="color:var(--muted);font-weight:400">(every product the tests create)</small></h3>
      <p style="color:var(--muted);font-size:12.5px;margin:0 0 6px">After the Thank You page, the product wizard also adds bumps, rules with your webhook, and turns on cart abandonment. Anything not found on a screen is skipped - it never stops a run.</p>
      <div class="setrow"><div><b>Complete product setup</b><small>Off = the wizard stops after the Thank You page, as before. Runs on the Test account (new bump system).</small></div>${tog('psOn', true)}</div>
      <div class="setrow"><div><b>Also on the User account</b><small>The new bump / coupon system is live on all accounts, so this is on by default.</small></div>${tog('psUser', true)}</div>
      <div class="setrow"><div><b>Bumps</b><small>Two bumps: Digital Asset and No Delivery.</small></div><span style="display:flex;gap:10px;align-items:center">price <input type="text" id="psPrice" class="search" style="width:70px">${tog('psBumps', true)}</span></div>
      <div class="setrow"><div><b>Product purchase URL</b><small>Google Sheets / Pabbly / Zapier webhook for purchases.</small></div><input type="text" id="psUrlP" class="search" style="width:340px" placeholder="https://hooks.zapier.com/hooks/catch/..."></div>
      <div class="setrow"><div><b>Cart abandonment URL</b><small>A different URL for abandoned carts (empty = the default below).</small></div><input type="text" id="psUrlC" class="search" style="width:340px" placeholder="https://connect.pabbly.com/workflow/sendwebhookdata/..."></div>
      <div class="setrow"><div><b>Opt-in URL</b><small>For opt-ins (empty = the default below).</small></div><input type="text" id="psUrlO" class="search" style="width:340px" placeholder="https://script.google.com/macros/s/.../exec"></div>
      <div class="setrow"><div><b>Subscription events URL</b><small>Subscription products: one rule per event (renewed, payment fails, cancelled, paused, resumed, expires, trial events) sends here - e.g. your Google Sheet's Apps Script /exec URL.</small></div><input type="text" id="psUrlS" class="search" style="width:340px" placeholder="https://script.google.com/macros/s/.../exec"></div>
      <div class="setrow"><div><b>Sheet link (checks)</b><small>The Google Sheet those webhooks write to (Share: anyone with the link can view). The subscription tests read it to confirm each event arrived.</small></div><input type="text" id="psSheet" class="search" style="width:340px" placeholder="https://docs.google.com/spreadsheets/d/.../edit?gid=..."></div>
      <div class="setrow"><div><b>Default URL</b><small>Used for any event above that has no URL of its own.</small></div><input type="text" id="psUrl" class="search" style="width:340px" placeholder="https://..."></div>
      <div class="setrow"><div><b>Rules</b><small>One webhook rule per event.</small></div><span style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <label class="check" style="margin:0"><input type="checkbox" id="psPurchase"> Product purchase</label><label class="check" style="margin:0"><input type="checkbox" id="psCart"> Cart abandonment</label>
        <label class="check" style="margin:0"><input type="checkbox" id="psOptin"> Opt-ins</label><label class="check" style="margin:0"><input type="checkbox" id="psSubEv"> Subscription events</label>${tog('psRules', true)}</span></div>
      <div class="setrow"><div><b>Cart abandonment</b><small>Turned on in the last step of the wizard.</small></div>${tog('psCartOn', true)}</div>
      <div class="setrow" style="display:block"><div><b>Gateway accounts</b><small>Type the account name (as shown on Payment Integrations) of each gateway the tests should use. <b>Leave a box empty and that gateway is not used.</b></small></div>
        <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-top:8px">
          ${[['s', 'Stripe', 'e.g. Atul_testing'], ['c', 'Cashfree', 'e.g. SB Cashfree'], ['r', 'Razorpay', 'empty = not used'], ['p', 'Paddle', 'empty = not used']].map(([k, n, ph]) => `<label style="display:flex;flex-direction:column;gap:4px"><span>${n}</span><input id="psG${k}" class="search" placeholder="${ph}" title="${n} account name - empty = not used"></label>`).join('')}
        </div></div>
      <div class="setrow" style="display:block"><div><b>Course lessons</b><small>Membership flows: how many lessons each course module gets, and their videos. 0 and no URLs = each flow's own (1 lesson, the default video). URLs are used in turn: lesson 1 gets the first, lesson 2 the second, then it starts again.</small></div>
        <div style="display:grid;grid-template-columns:140px minmax(0,1fr);gap:10px;margin-top:8px;align-items:start">
          <label style="display:flex;flex-direction:column;gap:4px"><span>Lessons per module</span><input id="psLessons" class="search" type="number" min="0" max="50" step="1" placeholder="0" title="0 = what each flow uses"></label>
          <label style="display:flex;flex-direction:column;gap:4px"><span>Lesson video URLs (one per line)</span><textarea id="psLessonUrls" class="search" rows="4" style="resize:vertical;font-family:inherit" placeholder="https://youtu.be/9QyiEgv33z4&#10;https://youtu.be/..."></textarea></label>
        </div></div>
      <div class="setrow"><small id="psNote"></small><button class="btn go" id="psSave">Save product setup</button></div>
    </section>
    <section class="glass panel"><h3>White label <small style="color:var(--muted);font-weight:400">(the client's white-label app; whitelabel-account.json, kept on this computer)</small></h3>
      <p style="color:var(--muted);font-size:12.5px;margin:0 0 6px">The <b>White label</b> tab (or Profile = White label) runs every flow on this app instead of app.flexifunnels.com. Same steps - only the address and the login change. It keeps its own saved session.</p>
      <div class="setrow"><div><b>App address</b><small>The white-label login page or its address, e.g. https://app.your-agency.com/login</small></div><input type="text" id="wlUrl" class="search" style="width:340px" placeholder="https://app.your-agency.com/login" autocomplete="off"></div>
      <div class="setrow"><div><b>Client login</b><small>Email and password the tests log in with. Leave the password empty to keep the saved one.</small></div><span style="display:flex;gap:8px"><input id="wlEmail" class="search pii" title="Hidden on screen while not in use - click to see or edit" style="width:220px" placeholder="client email" autocomplete="off"><input id="wlPw" type="password" class="search" style="width:150px" placeholder="password" autocomplete="new-password"></span></div>
      <div class="setrow"><small id="wlNote"></small><span style="display:flex;gap:8px"><button class="btn" id="wlOpen" type="button">Open login page</button><button class="btn go" id="wlSave" type="button">Save white label</button></span></div>
    </section>
    <section class="glass panel"><h3>Test account + affiliate testing <small style="color:var(--muted);font-weight:400">(production; affiliate-accounts.json, kept on this computer)</small></h3>
      <div class="setrow"><div><b>Test account login</b><small>Used when Profile = Test account, and as the affiliate vendor (affiliates are enabled on it).</small></div><span style="display:flex;gap:8px"><input id="afVe" class="search pii" title="Hidden on screen while not in use - click to see or edit" style="width:220px" placeholder="vendor email"><input id="afVp" type="password" class="search" style="width:150px" placeholder="password" autocomplete="new-password"></span></div>
      ${[1, 2, 3].map((i) => `<div class="setrow"><div><b>Affiliate ${i}</b><small>${i === 3 ? 'Optional (for A1 -> A2 -> A3 tests).' : 'Required.'}</small></div><span style="display:flex;gap:8px"><input id="afN${i}" class="search" style="width:110px" placeholder="name"><input id="afE${i}" class="search" style="width:220px" placeholder="email"><input id="afP${i}" type="password" class="search" style="width:150px" placeholder="password" autocomplete="new-password"></span></div>`).join('')}
      <div class="setrow"><div><b>Test product</b><small>ID and name as on the product card (e.g. 134125, Ritika test), and its price.</small></div><span style="display:flex;gap:8px"><input id="afPid" class="search" style="width:100px" placeholder="ID"><input id="afPn" class="search" style="width:180px" placeholder="name"><input id="afPr" class="search" style="width:80px" placeholder="price"></span></div>
      <div class="setrow"><div><b>Commission</b><small>What "Enable" sets, and what the tests expect each affiliate to get.</small></div><span style="display:flex;gap:8px"><select id="afCt" class="search" style="width:auto"><option value="percentage">Percentage</option><option value="fixed">Fixed Fee</option></select><input id="afCv" class="search" style="width:80px" placeholder="50"></span></div>
      <div class="setrow"><div><b>Cookie duration / hard-coding expiry</b></div><span style="display:flex;gap:8px">${['afCd', 'afHe'].map((id) => `<select id="${id}" class="search" style="width:auto">${['1 day', '7 days', '14 days', '30 days', 'No Expiry'].map((o) => `<option>${o}</option>`).join('')}</select>`).join('')}</span></div>
      <div class="setrow"><small id="afNote">Passwords are saved only on this computer and never shown again (leave empty to keep them).</small><button class="btn go" id="afSave">Save affiliate setup</button></div>
    </section>
    <section class="glass panel"><h3>Guided tour</h3>
      <div class="setrow"><div><b>Show the first-time tips again</b><small>A short walk through the dashboard for new team members.</small></div><button class="btn sm" onclick="startTour(true)">Start the tour</button></div>
    </section>
    <section class="glass panel"><h3>AI prompts</h3>
      <div class="setrow"><div><b>Prompts for AI Builder / Flexi Genie</b><small>Fixed = the prompts written in the scripts (default). Random = a new realistic prompt each run. Ollama = written by your local AI (random if it isn't running).</small></div>${seg('sAiPrompts', [['fixed', 'Fixed'], ['random', 'Random'], ['ollama', 'Ollama']], pref('ff-aiprompts', 'fixed'))}</div>
    </section>
    <section class="glass panel"><h3>About this dashboard</h3>
      <div class="setrow"><div><b>Project folder</b><small id="sFolder">–</small></div></div>
      <div class="setrow"><div><b>Node.js</b><small id="sNode">–</small></div></div>
      <div class="setrow"><div><b>Saved runs</b><small>${runs.length} in dashboard/runs (delete the files there to clear the history)</small></div></div>
    </section></div>`;
  $('sTheme').value = document.documentElement.dataset.theme || 'night';
  $('sOpenDefaults').onclick = (e) => { e.stopPropagation(); window.scrollTo({ top: 0 }); $('qPop').hidden = false; $('qSummary').setAttribute('aria-expanded', 'true'); $('qSummary').focus(); };
  $('sClose').onchange = () => setPref('ff-close', $('sClose').checked ? '1' : '0');
  $('sLive').onchange = () => setMode($('sLive').checked ? 'screen' : 'off');
  $('sManual').onchange = () => setPref('ff-manual', $('sManual').checked ? '1' : '0');
  $('sWait').onchange = () => setPref('ff-manual-wait', String(Math.max(1, Math.min(60, Number($('sWait').value) || 5))));
  $('sNotify').onchange = async () => {
    if ($('sNotify').checked && 'Notification' in window && Notification.permission !== 'granted') {
      const p = await Notification.requestPermission().catch(() => 'denied');
      if (p !== 'granted') { toast('The browser blocked notifications for this page'); $('sNotify').checked = false; }
    }
    setPref('ff-notify', $('sNotify').checked ? '1' : '0');
  };
  $('sSound').onchange = () => setPref('ff-sound', $('sSound').checked ? '1' : '0');
  // run result emails (dashboard/notify-email.js): the password is never sent back to the page
  api('/api/notify-email').then((r) => r.json()).then((m) => { if (!$('sMailOn')) return;
    $('sMailOn').checked = !!m.enabled; $('sMailTo').value = m.to || ''; $('sMailWhen').value = m.when || 'failures'; $('sMailHost').value = m.host || 'smtp.gmail.com'; $('sMailPort').value = m.port || 465;
    $('sMailUser').value = m.user || ''; $('sMailPass').placeholder = m.hasPass ? 'saved - type to change' : 'app password'; $('sMailAcc').textContent = m.user ? `${m.user}${m.hasPass ? ' · password saved' : ' · no password yet'}` : 'not set';
    $('sMailState').textContent = m.enabled ? (m.when === 'all' ? 'On: every run is emailed' : 'On: failed / stopped runs are emailed') : 'Off'; }).catch(() => {});
  const mailBody = () => ({ enabled: $('sMailOn').checked, to: $('sMailTo').value, when: $('sMailWhen').value, host: $('sMailHost').value, port: $('sMailPort').value, user: $('sMailUser').value, pass: $('sMailPass').value });
  $('sMailSave').onclick = async () => { const r = await api('/api/notify-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mailBody()) }).catch(() => null); toast(r && r.ok ? 'Email settings saved' : 'Could not save'); renderSettings(); };
  $('sMailTest').onclick = async () => { await api('/api/notify-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mailBody()) }).catch(() => null);
    toast('Sending a test email…'); const r = await api('/api/notify-email/test', { method: 'POST' }).catch(() => null); const d = r ? await r.json().catch(() => ({})) : {}; toast(d.ok ? d.text : `Email not sent: ${d.error || 'no answer'}`); };
  $('sNotifyTest').onclick = () => { const was = document.hasFocus; beep('ok');
    if ('Notification' in window && Notification.permission === 'granted') new Notification('FlexiFunnels Test Runner', { body: 'Notifications are working.', silent: true }); else toast('Turn on desktop notifications first (and allow them in the browser)'); };
  $('sExport').onclick = () => { const data = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('ff-') && k !== 'ff-wall-img') data[k] = localStorage.getItem(k); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = 'dashboard-settings.json'; a.click(); };
  $('sImport').onclick = () => $('sImportFile').click();
  $('sImportFile').onchange = async () => { try { const d = JSON.parse(await $('sImportFile').files[0].text()); let n = 0; for (const [k, v] of Object.entries(d)) if (k.startsWith('ff-')) { setPref(k, String(v)); n++; }
    toast(`${n} settings loaded`); setTimeout(() => location.reload(), 700); } catch { toast('That is not a settings file'); } };
  $('sClear').onclick = async () => { if (!confirm('Delete every saved run, log, captured screen and archived report?')) return;
    const r = await api('/api/runs', { method: 'DELETE' }).catch(() => null); if (!r || !r.ok) { toast((r && (await r.json()).error) || 'Could not clear'); return; }
    runs = []; viewing = null; dashRun = null; toast('Run history cleared'); renderStats(); renderSettings(); };
  const segBind = (id, key, after) => { const el = $(id); if (!el) return; el.onclick = (e) => { const b = e.target.closest('button[data-v]'); if (!b) return;
    el.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); setPref(key, b.dataset.v); applyLook(); if (after) after(); }; };
  segBind('sGlass', 'ff-glass'); segBind('sZoom', 'ff-zoom'); segBind('sCorner', 'ff-corners'); segBind('sDensity', 'ff-density'); segBind('sMotion', 'ff-motion', () => wallpaper());
  $('sFont').onchange = () => { setPref('ff-font', $('sFont').value); applyLook(); };
  $('sFontCode').onchange = () => { setPref('ff-font-code', $('sFontCode').value); applyLook(); };
  $('sAccent').onclick = (e) => { const b = e.target.closest('.sw'); if (!b) return; setPref('ff-accent', b.dataset.ac); applyLook(); renderSettings(); };
  $('sAccentPick').oninput = () => { setPref('ff-accent', $('sAccentPick').value); applyLook(); };
  $('sAccentReset').onclick = () => { setPref('ff-accent', ''); applyLook(); renderSettings(); };
  segBind('sAiPrompts', 'ff-aiprompts');
  if (API !== null) api('/api/product-setup').then((r) => r.json()).then((d) => {
    const t = d.triggers || { purchase: true, cartAbandon: true, optin: true };
    $('psOn').checked = d.enabled !== false; $('psUser').checked = d.onUserAccount !== false; $('psBumps').checked = d.bumps !== false; $('psRules').checked = d.rules !== false; $('psCartOn').checked = d.cartAbandonment !== false;
    $('psPrice').value = d.bumpPrice || '1'; $('psUrl').value = d.webhookUrl || ''; const w = d.webhooks || {}; $('psUrlP').value = w.purchase || ''; $('psUrlC').value = w.cartAbandon || ''; $('psUrlO').value = w.optin || ''; $('psPurchase').checked = t.purchase !== false; $('psCart').checked = t.cartAbandon !== false; $('psOptin').checked = t.optin !== false; $('psUrlS').value = w.subscription || ''; $('psSheet').value = d.sheetUrl || ''; $('psSubEv').checked = t.subscription !== false;
    const ls = d.lessons || {}; $('psLessons').value = ls.count || ''; $('psLessonUrls').value = (ls.urls || []).join('\n');
    const g = d.gatewayAccounts || { stripe: 'Atul_testing', cashfree: 'SB Cashfree' }; $('psGs').value = g.stripe || ''; $('psGr').value = g.razorpay || ''; $('psGc').value = g.cashfree || ''; $('psGp').value = g.paddle || '';
    $('psNote').textContent = d.webhookUrl || w.purchase || w.cartAbandon || w.optin ? '' : 'No webhook URL yet - rules are skipped until you add one.';
  }).catch(() => {});
  $('psSave').onclick = async () => {
    const body = { onUserAccount: $('psUser').checked, enabled: $('psOn').checked, bumps: $('psBumps').checked, bumpPrice: $('psPrice').value, rules: $('psRules').checked, webhookUrl: $('psUrl').value.trim(),
      webhooks: { purchase: $('psUrlP').value.trim(), cartAbandon: $('psUrlC').value.trim(), optin: $('psUrlO').value.trim(), subscription: $('psUrlS').value.trim() }, sheetUrl: $('psSheet').value.trim(),
      gatewayAccounts: { stripe: $('psGs').value.trim(), cashfree: $('psGc').value.trim(), razorpay: $('psGr').value.trim(), paddle: $('psGp').value.trim() }, // empty = not used
      triggers: { purchase: $('psPurchase').checked, cartAbandon: $('psCart').checked, optin: $('psOptin').checked, subscription: $('psSubEv').checked }, cartAbandonment: $('psCartOn').checked,
      lessons: { count: Math.max(0, parseInt($('psLessons').value, 10) || 0), urls: $('psLessonUrls').value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) } };
    const bad = body.lessons.urls.find((u) => !/^https?:\/\/\S+$/.test(u));
    if (bad) { toast(`Lesson video URL must start with http:// or https:// - "${bad.slice(0, 60)}"`); return; }
    const r = await api('/api/product-setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) { toast('Product setup saved - used by the next runs'); $('psNote').textContent = body.webhookUrl || body.webhooks.purchase || body.webhooks.cartAbandon || body.webhooks.optin ? '' : 'No webhook URL yet - rules are skipped until you add one.'; }
    else toast((await r.json()).error || 'Could not save');
  };
  // White label: address + client login (whitelabel-account.json)
  const wlNote = (d) => { $('wlNote').textContent = d.url && d.email && d.hasPassword ? `Ready: runs log in to ${d.url} as ${d.email}` : 'Not set up yet - the White label tab cannot run until the address, email and password are saved.'; };
  if (API !== null) api('/api/whitelabel').then((r) => r.json()).then((d) => { $('wlUrl').value = d.url || ''; $('wlEmail').value = d.email || ''; $('wlPw').placeholder = d.hasPassword ? 'saved - type to change' : 'password'; wlNote(d); }).catch(() => {});
  $('wlOpen').onclick = () => { const u = $('wlUrl').value.trim(); if (!/^https?:\/\//i.test(u)) { toast('Type the white-label address first'); return; } window.open(u.replace(/\/+$/, '').replace(/\/(new-)?login$/i, '') + '/login', '_blank', 'noopener'); };
  $('wlSave').onclick = async () => {
    const body = { url: $('wlUrl').value.trim(), email: $('wlEmail').value.trim(), password: $('wlPw').value };
    if (body.url && !/^https?:\/\/\S+$/i.test(body.url)) { toast('The address must start with https://'); return; }
    const r = await api('/api/whitelabel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast(d.error || 'Could not save'); return; }
    $('wlPw').value = ''; $('wlPw').placeholder = d.hasPassword ? 'saved - type to change' : 'password'; $('wlUrl').value = d.url || ''; wlNote(d);
    toast('White label saved - used by the next White label run'); loadWlInfo();
  };
  if ($('addVideoWall')) { $('addVideoWall').onclick = (e) => { e.preventDefault(); e.stopPropagation(); $('videoWallFile').click(); };
    $('videoWallFile').onchange = async () => { const f = $('videoWallFile').files[0]; if (!f) return; toast(`Uploading ${f.name}…`);
      const r = await api(`/api/wallpapers?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f }).catch(() => null);
      if (!r || !r.ok) { toast('Could not add that video'); return; }
      const j = await r.json(); await loadVideoWalls(); wallChoice = 'video:' + j.file; setPref('ff-wall', wallChoice); wallpaper(); renderSettings(); toast('Video wallpaper added'); }; }
  if (API !== null) api('/api/affiliate-config').then((r) => r.json()).then((c) => {
    $('afVe').value = (c.vendor || {}).email || ''; $('afVp').placeholder = (c.vendor || {}).hasPassword ? 'saved' : 'password';
    (c.affiliates || []).forEach((a, i) => { if (i > 2) return; $('afN' + (i + 1)).value = a.name; $('afE' + (i + 1)).value = a.email; $('afP' + (i + 1)).placeholder = a.hasPassword ? 'saved' : 'password'; });
    $('afPid').value = c.productId || ''; $('afPn').value = c.productName || ''; $('afPr').value = c.price || ''; $('afCt').value = c.commissionType || 'percentage'; $('afCv').value = c.commission || '';
    $('afCd').value = c.cookieDuration || '1 day'; $('afHe').value = c.hardCodingExpiry || '1 day';
  }).catch(() => {});
  $('afSave').onclick = async () => {
    const body = { vendor: { name: 'Vendor', email: $('afVe').value.trim(), password: $('afVp').value }, affiliates: [1, 2, 3].map((i) => ({ name: $('afN' + i).value.trim() || 'A' + i, email: $('afE' + i).value.trim(), password: $('afP' + i).value })),
      productId: $('afPid').value, productName: $('afPn').value.trim(), price: $('afPr').value, commissionType: $('afCt').value, commission: $('afCv').value, cookieDuration: $('afCd').value, hardCodingExpiry: $('afHe').value };
    const r = await api('/api/affiliate-config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    toast(r.ok ? 'Affiliate setup saved' : 'Could not save'); if (r.ok) renderSettings();
  };
  $('sTheme').onchange = () => { if ((document.documentElement.dataset.theme || 'night') !== $('sTheme').value) $('themeBtn').click(); renderSettings(); };
  const day = document.documentElement.dataset.theme === 'day';
  $('sWall').innerHTML = Object.entries(WALLPAPERS).map(([k, w]) => {
    const liveThumb = { 'live-stars': 'radial-gradient(circle at 50% 50%, #7CC4FF 0 1px, transparent 2px) 0 0/14px 14px, #0B1027', 'live-waves': 'linear-gradient(170deg, transparent 50%, rgba(124,196,255,.5) 51% 62%, rgba(61,220,151,.45) 63%), #0B1027', 'live-network': 'radial-gradient(circle, #3DDC97 0 2px, transparent 3px) 0 0/18px 18px, #0B1027', 'live-vortex': 'repeating-radial-gradient(ellipse at 50% 65%, rgba(124,196,255,.55) 0 1px, transparent 2px 9px), #0B1027', 'live-aurora': 'radial-gradient(circle at 30% 40%, rgba(61,220,151,.6), transparent 50%), radial-gradient(circle at 70% 60%, rgba(124,196,255,.6), transparent 50%), #0B1027', 'live-rain': 'repeating-linear-gradient(90deg, rgba(61,220,151,.55) 0 2px, transparent 2px 9px), #050A18', 'live-bubbles': 'radial-gradient(circle at 30% 70%, rgba(255,255,255,.35) 0 6px, transparent 7px) 0 0/26px 26px, #0B1027', 'live-grid': 'radial-gradient(circle at 50% 55%, #FFC247 0 18%, transparent 19%), repeating-linear-gradient(0deg, rgba(255,90,170,.5) 0 1px, transparent 1px 8px), #120A26' }[k];
    const th = liveThumb ? liveThumb : k === 'rings' ? ringsSvg(day) : k === 'vortex' ? vortexSvg(day) : k === 'horizon' ? horizonSvg(day) : k === 'aurora' ? (day ? 'linear-gradient(135deg,#9CC4FF,#A6F0CF,#FFD6A6)' : 'linear-gradient(135deg,#1F6FFF,#16C28A,#8B3DFF)') : ownImg() ? `url('${ownImg()}')` : 'repeating-linear-gradient(45deg,rgba(127,127,127,.25) 0 8px,transparent 8px 16px)';
    if (w.video) return `<button class="wp-opt" data-wp="${k}" aria-checked="${k === wallChoice}"><i style="background:#000;overflow:hidden"><video muted loop autoplay playsinline preload="metadata" src="/dashboard/wallpapers/${encodeURIComponent(w.video)}#t=1" style="width:100%;height:100%;object-fit:cover"></video></i>${w.name}</button>`;
    return `<button class="wp-opt" data-wp="${k}" aria-checked="${k === wallChoice}"><i style="${w.live ? 'background' : 'background-image'}:${th}"></i>${w.name}</button>`; }).join('') + `<button class="wp-opt" id="addVideoWall" title="Add an .mp4 / .webm video as a wallpaper"><i style="display:grid;place-items:center;font-size:22px;background:var(--glass-2)">＋</i>Add a video</button><input type="file" id="videoWallFile" accept="video/mp4,video/webm" hidden>`;
  if (API !== null) api('/api/health').then((r) => r.json()).then((h) => { $('sFolder').textContent = h.folder || '–'; $('sNode').textContent = h.node || '–'; }).catch(() => {});
  if (API !== null) api('/api/my-details').then((r) => r.json()).then((d) => {
    $('mdLogin').value = d.loginEmail; $('mdTest').value = d.testEmail; $('mdName').value = d.firstName; $('mdPhone').value = d.phone; $('mdCity').value = d.city;
    $('mdPwHint').textContent = d.hasPassword ? 'Saved. Leave empty to keep it' : 'Not set yet';
    $('mdNote').textContent = d.exists ? '' : 'my-details.json does not exist yet: saving creates it.';
  }).catch(() => {});
  else ['mdLogin', 'mdPw', 'mdTest', 'mdName', 'mdPhone', 'mdCity', 'mdSave'].forEach((id) => ($(id).disabled = true));
  $('mdSave').onclick = async () => {
    const body = { loginEmail: $('mdLogin').value, loginPassword: $('mdPw').value, testEmail: $('mdTest').value, firstName: $('mdName').value, phone: $('mdPhone').value, city: $('mdCity').value };
    const r = await api('/api/my-details', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    if (r && r.ok) { toast('Saved: the next runs use these details'); renderSettings(); } else toast((r && (await r.json()).error) || 'Could not save');
  };
  settingsTabs(box);
}

/* ---------- Settings tabs: one group at a time instead of 12 stacked panels (the sections themselves are unchanged) ---------- */
const SETTINGS_TABS = [
  ['general', 'General', /^(Defaults for new runs|While a run is going|Notifications)/i],
  ['appearance', 'Appearance', /^Appearance/i],
  ['accounts', 'Accounts', /^(My details|Test account|White label)/i],
  ['products', 'Products', /^Product setup/i],
  ['team', 'Team', /^Team/i],
  ['ai', 'AI', /^AI prompts/i],
  ['data', 'Data & help', /^(Data|Guided tour|About)/i],
];
function settingsTabs(box) {
  for (const sec of box.querySelectorAll('section.panel')) {
    if (sec.dataset.stab) continue;
    const h = ((sec.querySelector('h3') || {}).textContent || '').trim();
    const t = SETTINGS_TABS.find(([, , re]) => re.test(h)); sec.dataset.stab = t ? t[0] : 'general';
  }
  const present = new Set([...box.querySelectorAll('section[data-stab]')].map((s) => s.dataset.stab)); present.add('team'); // Team sync panel arrives a moment later
  const tabs = SETTINGS_TABS.filter(([k]) => present.has(k));
  let cur = pref('ff-settings-tab', 'general'); if (!tabs.some(([k]) => k === cur)) cur = 'general';
  box.dataset.stab = cur;
  let bar = box.querySelector('.stabs');
  if (!bar) { bar = document.createElement('nav'); bar.className = 'stabs'; bar.setAttribute('aria-label', 'Settings sections'); box.prepend(bar); }
  bar.innerHTML = tabs.map(([k, n]) => `<button type="button" data-stab-go="${k}" aria-pressed="${k === cur}">${n}</button>`).join('');
  bar.onclick = (e) => { const b = e.target.closest('[data-stab-go]'); if (!b) return; setPref('ff-settings-tab', b.dataset.stabGo); box.dataset.stab = b.dataset.stabGo;
    bar.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); window.scrollTo({ top: 0 }); };
}
document.addEventListener('click', (e) => { if (e.target.closest('#sWall .wp-opt') && view === 'settings') setTimeout(renderSettings, 50); });

/* ============================================================ custom scripts (import + run your own scenarios) */
const TEMPLATE_CODE = `import { test, expect } from '@playwright/test';
import { LoginPage } from '../../pages/LoginPage';
import { AppsPage } from '../../pages/AppsPage';
import { TEST_CREDENTIALS } from '../../config/test-credentials';
import { TestContext } from '../../utils/test-context';
import { FlowReporter } from '../../utils/flow-reporter';                 // steps + results on the dashboard
import { waitForManualStep } from '../../utils/manual-assist';            // "do it by hand, then Continue"
import { keepBrowserOpenIfSingleRun } from '../../utils/free-trial-runner';
import { aiPrompt } from '../../utils/ai-prompts';                         // fresh prompts (Ollama or random)
import { ME, testEmail } from '../../utils/my-details';                    // your name / test email (+aliases)

/**
 * My scenario - what it checks, in one line.
 * Tip: use "Insert snippet" above the editor for ready-made blocks (open an app, buy, check text...).
 */
test('My new scenario', async ({ page }) => {
  test.setTimeout(15 * 60 * 1000);
  const flow = new FlowReporter('My new scenario', 4);   // 4 = how many steps below

  await flow.step('Log in', async () => {
    const login = new LoginPage(page, new TestContext('regular'));
    await login.openLogin();
    await login.login(TEST_CREDENTIALS.email, TEST_CREDENTIALS.password); // your login from my-details.json
  });

  await flow.step('Open the page to test', async () => {
    await page.getByRole('link', { name: 'Projects' }).click();
    await expect(page.getByRole('button', { name: 'Create Project' }).first()).toBeVisible({ timeout: 30000 });
  });

  await flow.step('Do the thing being tested', async () => {
    // paste codegen lines here (npx playwright codegen https://app.flexifunnels.com/login)
    // const prompt = await aiPrompt('sales-page');   // for AI Builder / Flexi Genie
  });

  await flow.step('Check the result', async () => {
    // await expect(page.getByText('Saved')).toBeVisible({ timeout: 20000 });
  });

  flow.completed({ Page: page.url() });
  await keepBrowserOpenIfSingleRun(page);
});
`;
const SNIPPETS = {
  'Step (dashboard shows it)': `  await flow.step('Step name', async () => {\n    // ...\n  });\n`,
  'Click a button': `  await page.getByRole('button', { name: 'Button text' }).click();\n`,
  'Fill a text box': `  await page.getByRole('textbox', { name: 'Field label' }).fill('value');\n`,
  'Choose from a dropdown (<select>)': `  await page.getByRole('combobox', { name: 'Label' }).selectOption({ label: 'Option text' });\n`,
  'Wait until something shows': `  await expect(page.getByText('Some text')).toBeVisible({ timeout: 30000 });\n`,
  'Optional step (only if it shows)': `  const maybe = page.getByRole('button', { name: 'Accept All' });\n  if (await maybe.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) await maybe.click();\n`,
  'Open an app from Apps': `  const app = await new AppsPage(page).launchApp('FlexiProof'); // also 'Leads Navigator', 'Flexi AI Site Builder'...\n`,
  'Open a page in a project (editor)': `  // const builder = new FunnelBuilderPage(page, ctx); await builder.openPageInEditor('FE Sales');\n`,
  'Link that opens a new tab': `  const popupPromise = page.waitForEvent('popup');\n  await page.getByRole('link', { name: 'Published URL' }).click();\n  const live = await popupPromise;\n  await live.waitForLoadState('domcontentloaded');\n`,
  'Fresh AI prompt (Ollama or random)': `  const prompt = await aiPrompt('sales-page'); // 'website' | 'webinar-page' | 'optin-page' | 'genie' | 'ad-copy'\n  await page.getByRole('textbox', { name: /prompt/i }).fill(prompt);\n`,
  'Buy on a checkout (Stripe test card)': `  // import { payOnStripeCheckout, newBuyer } from '../../utils/stripe-checkout';\n  await payOnStripeCheckout(page, newBuyer());\n`,
  'Unique test email + name': `  const email = testEmail('scenario' + Date.now());   // you+scenario123@company.com\n  const name = ME.firstName;\n`,
  'Ask me to do a step by hand': `  await waitForManualStep(page, 'What to do', 'How to do it by hand', async () => page.getByText('Done').isVisible());\n`,
  'Check the page address': `  await expect(page).toHaveURL(/thank|ff_order_id/, { timeout: 30000 });\n`,
  'Screenshot into the report': `  await test.info().attach('screen', { body: await page.screenshot(), contentType: 'image/png' });\n`,
  'Log a line on the dashboard': `  console.log('>>> CHECK ✅ something worked');   // shows in the dashboard checklist (✅ / ⚠️ / ❌)\n`,
};
let scriptEdit = null; // { script } when editing an existing imported script
async function loadImported() { try { window.importedMeta = API !== null ? await (await api('/api/imported')).json() : {}; } catch { window.importedMeta = {}; } }
async function refreshScripts() { try { scripts = await (await api('/api/scripts')).json(); } catch {} await loadImported(); renderTabs(); renderFlows(); }
function renderScripts() {
  const box = $('scriptsView'); if (!box) return;
  const meta = window.importedMeta || {};
  const list = Object.entries(meta).sort((a, b) => String(b[1].importedAt).localeCompare(String(a[1].importedAt)));
  box.innerHTML = `<div class="split2">
    <section class="glass panel"><h3>${scriptEdit ? `Edit: ${esc((meta[scriptEdit] || {}).title || scriptEdit)}` : 'Import or write a script'}</h3>
      ${scriptEdit ? '' : `<div class="drop" id="drop" tabindex="0"><b>Drop .spec.ts files here</b>or click to choose files (several at once is fine)</div><input type="file" id="scFiles" accept=".ts" multiple hidden>
      <p style="color:var(--muted);font-size:12.5px;margin:12px 0 6px">…or paste a Playwright script (e.g. a codegen recording) below.</p>`}
      <div class="frow2"><input type="text" id="scName" placeholder="File name, e.g. checkout-coupon" value="${esc(scriptEdit ? scriptEdit.replace(/^custom:/, '') : '')}" ${scriptEdit ? 'disabled' : ''}>
        <input type="text" id="scTitle" placeholder="Name shown in the dashboard" value="${esc(scriptEdit ? (meta[scriptEdit] || {}).title || '' : '')}"></div>
      <details class="genbox" ${scriptEdit ? '' : 'open'}><summary>✨ Generate a script from selectors or a recording <small id="genSrc"></small></summary>
        <div class="frow2"><input type="text" id="genWhat" placeholder="What should it test? e.g. create a coupon and check it is listed"></div>
        <textarea class="code" id="genIn" spellcheck="false" style="min-height:120px;margin-top:8px" placeholder="Paste selectors or codegen lines, one per line, e.g.&#10;getByRole('button', { name: 'Coupons' })&#10;await page.getByRole('textbox', { name: 'e.g. Summer Sale' }).fill('My coupon');&#10;#save-button"></textarea>
        <div class="frow2"><button class="btn go" id="genAi">✨ Generate (Ollama)</button><button class="btn" id="genBuiltin">Use the built-in converter</button><small style="color:var(--muted)">The result goes into the editor below - then Check and Save.</small></div>
      </details>
      <div class="frow2" style="margin-top:10px"><select class="search" id="snip" style="width:auto"><option value="">＋ Insert snippet…</option>${Object.keys(SNIPPETS).map((k) => `<option>${esc(k)}</option>`).join('')}</select>
        <small style="color:var(--muted)">Inserted where the cursor is in the editor.</small></div>
      <textarea class="code" id="scCode" spellcheck="false" placeholder="import { test } from '@playwright/test';&#10;&#10;test('my scenario', async ({ page }) => { ... });" style="margin-top:10px"></textarea>
      <div class="frow2"><button class="btn" id="scTpl">Start from template</button><button class="btn" id="scCheck">Check</button>
        <span style="margin-left:auto;display:flex;gap:8px">${scriptEdit ? '<button class="btn" id="scCancel">Cancel</button>' : ''}<button class="btn" id="scSave">${scriptEdit ? 'Save changes' : 'Save'}</button><button class="btn go" id="scSaveRun">${scriptEdit ? 'Save & run' : 'Save & run'}</button></span></div>
      <div id="scOut"></div>
      <p style="color:var(--muted);font-size:12px;margin:12px 0 0">Saved to <code style="font-family:var(--mono)">tests/imported/</code> and listed under <b>Imported</b> in Run Tests and Test Cases. <b>Check</b> compiles the script and lists its tests without running it. Imports from the project start with <code style="font-family:var(--mono)">../../</code> (e.g. <code style="font-family:var(--mono)">../../pages/LoginPage</code>).</p>
    </section>
    <section class="glass panel"><h3>Imported scripts <span style="color:var(--muted);font-weight:400">(${list.length})</span></h3>
      ${list.length ? `<table class="cases"><thead><tr><th>Name</th><th>Last run</th><th></th></tr></thead><tbody>${list.map(([sc, m]) => {
        const lr = lastRunOf(sc); const st = running && running.script === sc ? 'running' : lr ? lr.status : 'none';
        return `<tr><td><b style="font-weight:600">${esc(m.title || sc)}</b><small class="sub file">${esc(m.file || '')}</small>${m.notes ? `<small class="sub">${esc(m.notes)}</small>` : ''}</td>
          <td><span class="pill2 ${st}">${st === 'none' ? 'Not run' : esc(STATUS[st] || st)}</span>${lr ? `<small class="sub">${agoTxt(lr.started)}</small>` : ''}</td>
          <td style="white-space:nowrap;text-align:right"><button class="btn sm go" data-scrun="${esc(sc)}">Run</button>
            <button class="iconbtn" data-scedit="${esc(sc)}" title="View / edit the code">Edit</button><button class="iconbtn" data-scren="${esc(sc)}" title="Rename">Rename</button>
            <button class="iconbtn" data-scdl="${esc(sc)}" title="Download">⬇</button><button class="iconbtn danger" data-scdel="${esc(sc)}" title="Delete">✕</button></td></tr>`; }).join('')}</tbody></table>`
        : '<p style="color:var(--muted);margin:0">Nothing imported yet. Drop a file on the left, or paste a recording and press Save.</p>'}
    </section></div>`;
  const code = $('scCode');
  if (scriptEdit) api(`/api/imported/code?script=${encodeURIComponent(scriptEdit)}`).then((r) => r.text()).then((t) => (code.value = t)).catch(() => {});
  code.onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); const s = code.selectionStart; code.setRangeText('  ', s, code.selectionEnd, 'end'); } };
  let lastCaret = -1; code.addEventListener('blur', () => { lastCaret = code.selectionStart; }); code.addEventListener('focus', () => { lastCaret = -1; });
  $('snip').onchange = () => { const k = $('snip').value; if (!k) return; const t = SNIPPETS[k];
    // where you last clicked in the editor; otherwise just before flow.completed(...) / the end of the test
    let at = lastCaret >= 0 ? lastCaret : -1;
    if (at < 0) { const m = code.value.search(/^\s*flow\.completed\(/m); const end = code.value.lastIndexOf('});'); at = m >= 0 ? m : end >= 0 ? end : code.value.length; }
    code.setRangeText(t, at, at, 'end'); code.focus(); $('snip').value = ''; };
  const gen = async (mode) => {
    const input = $('genIn').value.trim(); if (!input) { toast('Paste some selectors or recorded lines first'); return; }
    if (code.value.trim() && !confirm('Replace the code in the editor with the generated script?')) return;
    const btn = mode === 'builtin' ? $('genBuiltin') : $('genAi'); const was = btn.textContent; btn.disabled = true; btn.textContent = mode === 'builtin' ? 'Converting…' : 'Asking Ollama…';
    const r = await api('/api/generate-script', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input, name: $('scTitle').value.trim() || $('scName').value.trim() || 'Generated scenario', what: $('genWhat').value.trim(), mode }) })
      .then((x) => x.json()).catch((e) => ({ error: e.message }));
    btn.disabled = false; btn.textContent = was;
    if (r.error) { toast(r.error); return; }
    code.value = r.code; $('genSrc').textContent = `- made by ${r.source}`; if (!$('scName').value) $('scName').value = 'generated-' + Date.now().toString(36);
    toast(`Script made by ${r.source} - press Check`); $('scCheck').click();
  };
  $('genAi').onclick = () => gen('ai'); $('genBuiltin').onclick = () => gen('builtin');
  $('scTpl').onclick = () => { if (code.value.trim() && !confirm('Replace the code in the box with the template?')) return; code.value = TEMPLATE_CODE; if (!$('scName').value) $('scName').value = 'my-scenario'; };
  const out = (ok, txt) => { $('scOut').innerHTML = `<div class="check-out ${ok ? 'ok' : 'bad'}">${esc(txt)}</div>`; };
  const check = async () => {
    if (API === null) { out(false, 'Start "npm run dashboard" to check and save scripts.'); return false; }
    out(true, 'Checking (compiling and listing tests)…');
    const r = await api('/api/import/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.value }) }).then((x) => x.json()).catch((e) => ({ ok: false, error: e.message }));
    if (r.ok) out(true, `✓ Looks good. Tests found:\n• ${r.tests.join('\n• ')}`); else out(false, r.error || 'Check failed');
    return !!r.ok;
  };
  $('scCheck').onclick = check;
  const save = async (andRun) => {
    const name = scriptEdit ? scriptEdit.replace(/^custom:/, '') : $('scName').value.trim();
    if (!name) { toast('Give the script a file name'); $('scName').focus(); return; }
    if (!(await check())) { toast('Fix the problems shown below first'); return; }
    const r = await api('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, code: code.value, title: $('scTitle').value.trim() }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { out(false, j.error || 'Save failed'); return; }
    toast(`${j.replaced ? 'Updated' : 'Saved'}: ${j.file}`);
    scriptEdit = null; await refreshScripts(); renderScripts();
    if (andRun) { setView('run'); openSheet(j.script); }
  };
  $('scSave').onclick = () => save(false); $('scSaveRun').onclick = () => save(true);
  if ($('scCancel')) $('scCancel').onclick = () => { scriptEdit = null; renderScripts(); };
  const drop = $('drop');
  if (drop) {
    const files = async (fl) => {
      let ok = 0, bad = [];
      for (const f of fl) {
        if (!/\.ts$/i.test(f.name)) { bad.push(`${f.name}: not a .ts file`); continue; }
        const r = await api('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.name, code: await f.text(), title: f.name.replace(/\.spec\.ts$|\.ts$/i, '') }) });
        const j = await r.json().catch(() => ({})); r.ok ? ok++ : bad.push(`${f.name}: ${j.error || 'failed'}`);
      }
      await refreshScripts(); renderScripts();
      if (bad.length) out(false, bad.join('\n')); toast(`${ok} script${ok === 1 ? '' : 's'} imported${bad.length ? `, ${bad.length} skipped` : ''}`);
    };
    drop.onclick = () => $('scFiles').click(); drop.onkeydown = (e) => { if (e.key === 'Enter') $('scFiles').click(); };
    $('scFiles').onchange = () => { files([...$('scFiles').files]); $('scFiles').value = ''; };
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); files([...e.dataTransfer.files]); };
  }
  box.querySelectorAll('[data-scrun]').forEach((b) => (b.onclick = () => { setView('run'); openSheet(b.dataset.scrun); }));
  box.querySelectorAll('[data-scedit]').forEach((b) => (b.onclick = () => { scriptEdit = b.dataset.scedit; renderScripts(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  box.querySelectorAll('[data-scren]').forEach((b) => (b.onclick = async () => {
    const m = (window.importedMeta || {})[b.dataset.scren] || {}; const t = prompt('Name shown in the dashboard:', m.title || ''); if (t === null) return;
    const notes = prompt('Short note (optional):', m.notes || ''); if (notes === null) return;
    await api('/api/imported/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script: b.dataset.scren, title: t, notes }) });
    await refreshScripts(); renderScripts(); }));
  box.querySelectorAll('[data-scdl]').forEach((b) => (b.onclick = async () => {
    const t = await (await api(`/api/imported/code?script=${encodeURIComponent(b.dataset.scdl)}`)).text();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/plain' })); a.download = `${b.dataset.scdl.replace(/^custom:/, '')}.spec.ts`; a.click(); }));
  box.querySelectorAll('[data-scdel]').forEach((b) => (b.onclick = async () => {
    const m = (window.importedMeta || {})[b.dataset.scdel] || {}; if (!confirm(`Delete "${m.title || b.dataset.scdel}"? Its file in tests/imported/ is removed.`)) return;
    await api(`/api/imported?script=${encodeURIComponent(b.dataset.scdel)}`, { method: 'DELETE' }); await refreshScripts(); renderScripts(); toast('Deleted'); }));
}

/* ============================================================ bug sheet */
let bugs = [], bugQ = '', bugSt = 'Open', bugSev = 'all';
async function loadBugs() { try { bugs = API !== null ? await (await api('/api/bugs')).json() : await (await fetch('bugs/bugs.json', { cache: 'no-store' })).json(); } catch { bugs = []; } updateBugBadge(); }
function updateBugBadge() { const n = bugs.filter((b) => b.status === 'Open').length; const el = $('navBugs'); if (el) { el.hidden = !n; el.textContent = n; } }
const bugImg = (f) => (API !== null ? `${API}/dashboard/${f}` : f);
function bugMatches(b) {
  if (bugSt !== 'all' && b.status !== bugSt) return false;
  if (bugSev !== 'all' && b.severity !== bugSev) return false;
  const q = bugQ.trim().toLowerCase();
  return !q || [b.id, b.title, b.scenario, b.expected, b.actual, b.flow, b.assignee].join(' ').toLowerCase().includes(q);
}
function renderBugs() {
  const box = $('bugsView'); if (!box) return;
  const list = bugs.filter(bugMatches);
  const cnt = (st) => bugs.filter((b) => st === 'all' || b.status === st).length;
  box.innerHTML = `<section class="glass panel">
    <div class="ctool"><button class="btn go" id="bNew">＋ New bug</button>
      <input class="search" id="bugQ" type="search" placeholder="Search ID, title, scenario…" value="${esc(bugQ)}" style="width:260px">
      <span class="catbar">${[['Open', 'Open'], ['Closed', 'Closed'], ['all', 'All']].map(([k, t]) => `<button class="rchip" data-bst="${k}" aria-pressed="${bugSt === k}">${t} <span class="cnt">${cnt(k)}</span></button>`).join('')}</span>
      <select id="bsev" class="search" style="width:auto"><option value="all">All severities</option>${['Critical', 'High', 'Medium', 'Low'].map((x) => `<option ${bugSev === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <span style="margin-left:auto;display:flex;gap:8px"><button class="btn" id="bCsv">CSV</button><button class="btn" id="bPdf">Generate PDF</button></span></div>
    <table class="cases" style="margin-top:12px"><thead><tr><th>ID</th><th>Bug</th><th>Severity</th><th>Status</th><th>Screens</th><th>Reported</th><th></th></tr></thead><tbody>
    ${list.map((b) => `<tr><td class="bugid">${esc(b.id)}</td>
      <td><b style="font-weight:600">${esc(b.title)}</b>${b.flow ? `<small class="sub">${esc(b.flow)}</small>` : ''}${b.actual ? `<small class="sub bad">${esc(b.actual.slice(0, 120))}</small>` : ''}</td>
      <td><span class="sev ${esc(b.severity)}">${esc(b.severity)}</span></td>
      <td><button class="stbtn ${cls(b.status)}" data-btog="${esc(b.id)}" title="Click to mark ${b.status === 'Open' ? 'Closed' : 'Open'}">${esc(b.status)}</button></td>
      <td class="num">${(b.screenshots || []).length ? `<button class="iconbtn" data-bshot="${esc(b.id)}">${b.screenshots.length} 🖼</button>` : '–'}</td>
      <td class="num">${when(b.created)}</td>
      <td style="white-space:nowrap;text-align:right"><button class="iconbtn" data-bcopy="${esc(b.id)}" title="Copy in the team format">📋</button><button class="iconbtn" data-bedit="${esc(b.id)}">Edit</button><button class="iconbtn danger" data-bdel="${esc(b.id)}">✕</button></td></tr>`).join('')
      || `<tr><td colspan="7">${bugs.length ? '<span style="color:var(--muted)">No bugs match these filters.</span>' : '<div class="empty-next"><b>No bugs yet</b><span>Press "New bug", or "Report as bug" on a failed run. BugHunter also writes draft bugs when it finds an app bug.</span><span class="en-btns"><button class="btn sm go" type="button" data-goto-view="results">See failed runs</button><button class="btn sm" type="button" data-goto-view="assistant">Ask BugHunter what failed</button></span></div>'}</td></tr>`}
    </tbody></table></section>`;
  $('bNew').onclick = () => openBug();
  const bq = $('bugQ'); bq.oninput = () => { bugQ = bq.value; clearTimeout(bq.t); bq.t = setTimeout(() => { renderBugs(); const n = $('bugQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  box.querySelectorAll('[data-bst]').forEach((b) => (b.onclick = () => { bugSt = b.dataset.bst; renderBugs(); }));
  $('bsev').onchange = () => { bugSev = $('bsev').value; renderBugs(); };
  box.querySelectorAll('[data-btog]').forEach((b) => (b.onclick = async () => { const bug = bugs.find((x) => x.id === b.dataset.btog); await saveBug({ ...bug, status: bug.status === 'Open' ? 'Closed' : 'Open' }); }));
  box.querySelectorAll('[data-bedit]').forEach((b) => (b.onclick = () => openBug(bugs.find((x) => x.id === b.dataset.bedit))));
  box.querySelectorAll('[data-bcopy]').forEach((b) => (b.onclick = () => copyTeamBug(bugs.find((x) => x.id === b.dataset.bcopy))));
  box.querySelectorAll('[data-bshot]').forEach((b) => (b.onclick = () => { const bug = bugs.find((x) => x.id === b.dataset.bshot); $('bigImg').src = bugImg(bug.screenshots[0]); bigIsLive = false; $('lightbox').showModal(); }));
  box.querySelectorAll('[data-bdel]').forEach((b) => (b.onclick = async () => { if (!confirm(`Delete ${b.dataset.bdel}? Its screenshots are deleted too.`)) return;
    await api(`/api/bugs?id=${encodeURIComponent(b.dataset.bdel)}`, { method: 'DELETE' }); await loadBugs(); renderBugs(); }));
  $('bPdf').onclick = () => bugsPdf(list);
  $('bCsv').onclick = () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = list.map((b) => [b.id, b.title, b.severity, b.status, b.flow, b.scenario, b.expected, b.actual, b.url, b.assignee, new Date(b.created).toISOString()].map(q).join(','));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([['id,title,severity,status,flow,scenario,expected,actual,url,assignee,created', ...rows].join('\n')], { type: 'text/csv' }));
    a.download = `bug-sheet-${dayKey(Date.now())}.csv`; a.click();
  };
}
async function saveBug(b) {
  if (API === null) { toast('Start "npm run dashboard" to save bugs'); return null; }
  const r = await api('/api/bugs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { toast(j.error || 'Could not save the bug'); return null; }
  await loadBugs(); if (view === 'bugs') renderBugs(); return j;
}
async function uploadImage(dataUrl) {
  const r = await api('/api/bugs/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: dataUrl }) });
  const j = await r.json().catch(() => ({})); return r.ok ? j.file : null;
}
const fileToDataUrl = (f) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
/** Add / edit dialog. `pre` pre-fills a new bug (e.g. from a failed run). */
function openBug(bug, pre = {}) {
  const b = bug ? { ...bug } : { title: '', scenario: '', expected: '', actual: '', severity: 'Medium', status: 'Open', flow: '', runId: '', url: '', assignee: '', screenshots: [], ...pre };
  const d = $('bugDlg');
  const draw = () => {
    $('bugBody').innerHTML = `<h3>${bug ? `Edit ${esc(bug.id)}` : 'New bug'}</h3>
      <div class="bform">
        <div class="full"><label for="bTitle">Title</label><input type="text" id="bTitle" value="${esc(b.title)}" placeholder="e.g. FE Sales CTA goes to the wrong page"></div>
        <div class="full"><label for="bScen">Scenario / steps to reproduce</label><textarea id="bScen" placeholder="1. Open the FE page&#10;2. Click the CTA…">${esc(b.scenario)}</textarea></div>
        <div><label for="bExp">Expected</label><textarea id="bExp">${esc(b.expected)}</textarea></div>
        <div><label for="bAct">Actual</label><textarea id="bAct">${esc(b.actual)}</textarea></div>
        <div><label for="bSev">Severity</label><select id="bSev">${['Low', 'Medium', 'High', 'Critical'].map((x) => `<option ${b.severity === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div><label for="bSt">Status</label><select id="bSt">${['Open', 'Closed'].map((x) => `<option ${b.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div><label for="bFlow">Flow / area</label><input type="text" id="bFlow" value="${esc(b.flow)}" placeholder="e.g. Split test: email opt-in"></div>
        <div><label for="bWho">Assignee (optional)</label><input type="text" id="bWho" value="${esc(b.assignee)}"></div>
        <div class="full"><label for="bUrl">Page URL (optional)</label><input type="text" id="bUrl" value="${esc(b.url)}"></div>
        <div class="full" style="border-top:1px solid var(--edge);padding-top:10px;margin-top:4px"><b style="font-size:13px">Team bug report</b> <small style="color:var(--muted)">(the format you copy with "Copy bug report")</small></div>
        <div class="full"><label for="bIss">Issue</label><textarea id="bIss" style="min-height:56px">${esc(b.issue || '')}</textarea></div>
        <div class="full"><label for="bObs">Observation</label><textarea id="bObs" style="min-height:56px">${esc(b.observation || '')}</textarea></div>
        <div><label for="bProj">Project Link</label><input type="text" id="bProj" value="${esc(b.projectLink || '')}"></div>
        <div><label for="bProd">Product name</label><input type="text" id="bProd" value="${esc(b.productName || '')}"></div>
        <div><label for="bSales">Sales link</label><input type="text" id="bSales" value="${esc(b.salesLink || '')}"></div>
        <div><label for="bChk">Checkout link</label><input type="text" id="bChk" value="${esc(b.checkoutLink || '')}"></div>
        <div class="full"><label for="bVid">Video URL</label><input type="text" id="bVid" value="${esc(b.videoUrl || '')}" placeholder="Link to the screen recording"></div>
        <div class="full"><label>Screenshots</label>
          <div class="thumbs">${b.screenshots.map((f, i) => `<div class="thumb" data-zoom="${esc(f)}"><img src="${esc(bugImg(f))}" alt=""><button class="x" data-rm="${i}" title="Remove">✕</button></div>`).join('')}</div>
          <div class="frow2"><button class="btn sm" id="bUp">Upload</button><input type="file" id="bFile" accept="image/*" multiple hidden>
            <button class="btn sm" id="bLive" ${lastFrame && lastFrame.data ? '' : 'disabled title="No live test screen right now"'}>Grab the live test screen</button></div>
          <div class="pastezone" id="bPaste" tabindex="0">Click here and press <b>Ctrl + V</b> to paste a screenshot (e.g. from Win + Shift + S)</div></div>
      </div>
      <div class="actions"><button class="btn" id="bCopyTeam">📋 Copy bug report</button><span style="flex:1"></span><button class="btn" id="bCancel">Cancel</button><button class="btn go" id="bSave">${bug ? 'Save changes' : 'Add bug'}</button></div>`;
    const keep = () => Object.assign(b, { title: $('bTitle').value, scenario: $('bScen').value, expected: $('bExp').value, actual: $('bAct').value,
      severity: $('bSev').value, status: $('bSt').value, flow: $('bFlow').value, assignee: $('bWho').value, url: $('bUrl').value,
      issue: $('bIss').value, observation: $('bObs').value, projectLink: $('bProj').value, productName: $('bProd').value, salesLink: $('bSales').value, checkoutLink: $('bChk').value, videoUrl: $('bVid').value });
    const addData = async (dataUrl) => { keep(); const f = await uploadImage(dataUrl); if (f) { b.screenshots.push(f); draw(); } else toast('Could not add that picture'); };
    $('bUp').onclick = () => $('bFile').click();
    $('bFile').onchange = async () => { for (const f of $('bFile').files) await addData(await fileToDataUrl(f)); };
    $('bLive').onclick = () => lastFrame && lastFrame.data && addData('data:image/jpeg;base64,' + lastFrame.data);
    $('bPaste').onpaste = async (e) => { const it = [...(e.clipboardData || {}).items || []].find((x) => x.type.startsWith('image/')); if (!it) { toast('No picture on the clipboard'); return; } e.preventDefault(); await addData(await fileToDataUrl(it.getAsFile())); };
    $('bugBody').querySelectorAll('[data-rm]').forEach((x) => (x.onclick = (e) => { e.stopPropagation(); keep(); b.screenshots.splice(Number(x.dataset.rm), 1); draw(); }));
    $('bugBody').querySelectorAll('[data-zoom]').forEach((x) => (x.onclick = () => { $('bigImg').src = bugImg(x.dataset.zoom); bigIsLive = false; $('lightbox').showModal(); }));
    $('bCancel').onclick = () => d.close();
    $('bCopyTeam').onclick = () => { keep(); copyTeamBug(b); };
    $('bSave').onclick = async () => { keep(); if (!b.title.trim()) { toast('Give the bug a title'); $('bTitle').focus(); return; }
      const saved = await saveBug(b); if (saved) { d.close(); toast(`${saved.id} ${bug ? 'saved' : 'added'}`); } };
  };
  draw(); d.showModal();
}
/** The team's bug report format (copy-paste for chat / the bug sheet). */
function teamBugText(b) {
  return `Bug Summary  : ${b.title || ''}
Issue : ${b.issue || ''}

Observation : ${b.observation || b.actual || ''}

Project Link : ${b.projectLink || ''}
Sales link : ${b.salesLink || ''}
Checkout link : ${b.checkoutLink || ''}
Product name : ${b.productName || ''}


 Video URL : ${b.videoUrl || ''}`;
}
async function copyTeamBug(b) {
  const t = teamBugText(b);
  try { await navigator.clipboard.writeText(t); toast('Bug report copied in the team format'); }
  catch { const w = window.open('', '_blank'); if (w) { w.document.write('<pre style="white-space:pre-wrap;font:14px monospace">' + esc(t) + '</pre>'); w.document.close(); } }
}
/** Links / product found in a run's log (for pre-filling a bug). */
function linksFromLog(lines) {
  const all = lines.join('\n');
  const pick = (re) => { const m = all.match(re); return m ? m[1].trim() : ''; };
  return {
    projectLink: pick(/Project successfully created -> URL: (\S+)/) || pick(/(https:\/\/app\.flexifunnels\.com\/projects\/[A-Za-z0-9]+)/),
    checkoutLink: pick(/Checkout URL: (\S+)/i),
    salesLink: pick(/(?:Sales page|Live sales page|FE live|Split URL|split link)[^:\n]*:[ \t]*(https?:\/\/\S+)/i) || pick(/Reusing "[^"]+": (https?:\/\/\S+)/) || pick(/(https:\/\/[a-z0-9]+\.flexi-funnels\.com\/[a-z0-9-]+)(?=\s|$)/i),
    productName: pick(/Creating product: "([^"]+)"/) || pick(/Reusing "([^"]+)"/) || pick(/Product "([^"]+)"/),
  };
}
/** Pre-filled bug from the run being viewed (title, steps, reason, screenshot). */
async function reportRunAsBug() {
  const v = viewing; if (!v) return;
  const s = v.summary || {}, f = (s.failures || [])[0];
  const steps = (s.steps || []).filter((x) => !f || x.flow === f.flow).sort((a, b) => a.n - b.n).map((x) => `${x.n}. ${x.title}${x.state === 'done' ? ' ✓' : x.state === 'running' ? ' ✗ (stopped here)' : ''}`).join('\n');
  const pre = { title: `${meta(v.script).t}: ${f ? (f.at || 'failed').replace(/\[STEP \d+\/\d+\]\s*/, '') : STATUS[v.status] || v.status}`.slice(0, 190),
    scenario: `Flow: ${meta(v.script).t}\nRun: ${when(v.started)} (npm run ${v.script})\n\n${steps}`, expected: 'The flow completes and reaches the Thank You page.',
    actual: f ? f.reason : (logLines.filter((l) => /Error|failed|❌/.test(l)).slice(-3).join('\n') || 'The run did not finish.'), severity: 'High', flow: meta(v.script).t, runId: v.id, screenshots: [],
    issue: f ? `${meta(v.script).t} stops at "${(f.at || '').replace(/\[STEP \d+\/\d+\]\s*/, '')}".` : `${meta(v.script).t} did not finish.`,
    observation: f ? f.reason : (logLines.filter((l) => l.trim()).slice(-3).join(' ') || ''), ...linksFromLog(logLines) };
  const shot = (s.screenshots || [])[0];
  if (shot && API !== null) {
    const rel = 'test-results/' + shot.split(/[\\/]test-results[\\/]/).pop().replace(/\\/g, '/');
    const r = await api('/api/bugs/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fromFile: rel }) }).then((x) => x.json()).catch(() => ({}));
    if (r.file) pre.screenshots.push(r.file);
  } else if (lastFrame && lastFrame.data && lastFrame.id === v.id && API !== null) { const fl = await uploadImage('data:image/jpeg;base64,' + lastFrame.data); if (fl) pre.screenshots.push(fl); }
  if (typeof window.bugExtras === 'function') Object.assign(pre, await window.bugExtras(v, pre)); // admin: the triage verdict (helpers.js)
  openBug(null, pre);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-action="reportbug"]')) reportRunAsBug(); });
// a failed / stopped run -> a new BugHunter chat that already asks about it
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action="bughunter"]'); if (!b || !viewing || typeof askBugHunter !== 'function') return;
  askBugHunter(`Why did run ${viewing.id} (${viewing.script}) ${viewing.status === 'stopped' ? 'stop' : 'fail'}? Check its log and, if it is a locator problem, explore that page.`);
});
/** Printable bug report -> the browser's "Save as PDF". */
function bugsPdf(list) {
  if (!list.length) { toast('No bugs in this view to put in a PDF'); return; }
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups for the dashboard to generate the PDF'); return; }
  const open = list.filter((b) => b.status === 'Open').length;
  const rows = list.map((b) => `<section class="bug"><div class="h"><span class="id">${esc(b.id)}</span><b>${esc(b.title)}</b>
      <span class="sev ${esc(b.severity)}">${esc(b.severity)}</span><span class="st ${cls(b.status)}">${esc(b.status)}</span></div>
    <table><tr><th>Flow / area</th><td>${esc(b.flow || '–')}</td><th>Reported</th><td>${new Date(b.created).toLocaleString()}</td></tr>
      ${b.assignee || b.url ? `<tr><th>Assignee</th><td>${esc(b.assignee || '–')}</td><th>Page URL</th><td class="u">${esc(b.url || '–')}</td></tr>` : ''}</table>
    ${b.issue || b.observation || b.projectLink || b.salesLink || b.checkoutLink || b.productName || b.videoUrl ? `<h4>Bug report</h4><pre>${esc(teamBugText(b))}</pre>` : ''}
    ${b.scenario ? `<h4>Scenario / steps</h4><pre>${esc(b.scenario)}</pre>` : ''}
    ${b.expected || b.actual ? `<div class="ea"><div><h4>Expected</h4><pre>${esc(b.expected || '–')}</pre></div><div><h4>Actual</h4><pre>${esc(b.actual || '–')}</pre></div></div>` : ''}
    ${(b.screenshots || []).length ? `<h4>Screenshots</h4><div class="imgs">${b.screenshots.map((f) => `<img src="${esc(new URL(bugImg(f), location.href).href)}">`).join('')}</div>` : ''}</section>`).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Bug report ${dayKey(Date.now())}</title><style>
    body{font:13px/1.5 "Segoe UI",system-ui,sans-serif;color:#16203F;margin:28px} h1{margin:0 0 4px;font-size:22px} .meta{color:#51608A;margin-bottom:18px}
    .bug{border:1px solid #D5DCEC;border-radius:10px;padding:14px 16px;margin:0 0 16px;page-break-inside:avoid}
    .h{display:flex;gap:10px;align-items:center;margin-bottom:8px} .h b{font-size:15px;flex:1} .id{font-family:Consolas,monospace;color:#2C6FD6}
    .sev,.st{font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px} .Critical{background:#FDE2E2;color:#C53030} .High{background:#FEEBDC;color:#C05621}
    .Medium{background:#FEF3D7;color:#975A16} .Low{background:#E2EEFF;color:#2C6FD6} .Open{background:#FDE2E2;color:#C53030} .Closed{background:#DDF5EA;color:#0E7A53}
    table{border-collapse:collapse;width:100%;margin:4px 0 8px} th{text-align:left;color:#51608A;font-weight:600;width:110px;padding:2px 8px 2px 0} td{padding:2px 12px 2px 0} .u{word-break:break-all}
    h4{margin:10px 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#51608A} pre{white-space:pre-wrap;margin:0;font:12.5px/1.5 Consolas,monospace;background:#F4F6FB;padding:8px 10px;border-radius:8px}
    .ea{display:grid;grid-template-columns:1fr 1fr;gap:12px} .imgs{display:grid;grid-template-columns:1fr 1fr;gap:10px} .imgs img{width:100%;border:1px solid #D5DCEC;border-radius:8px}
    @media print{body{margin:12mm}}</style></head><body>
    <h1>Bug report</h1><div class="meta">FlexiFunnels QA · ${new Date().toLocaleString()} · ${list.length} bug${list.length > 1 ? 's' : ''} (${open} open, ${list.length - open} closed)</div>${rows}
    <scr` + `ipt>window.onload=()=>setTimeout(()=>window.print(),400)</scr` + `ipt></body></html>`);
  w.document.close();
}

/* ============================================================ look: accent, glass, size, corners, density */
const ACCENTS = [['Sky', '#7CC4FF'], ['Mint', '#3DDC97'], ['Amber', '#FFC247'], ['Coral', '#FF8F70'], ['Pink', '#FF8FB1'], ['Violet', '#B28CFF'], ['Teal', '#2DD4BF'], ['Indigo', '#6C8CFF']];
const seg = (id, opts, cur) => `<div class="seg wk" id="${id}">${opts.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`).join('')}</div>`;
/* ---------- fonts (Settings -> Appearance): Google Fonts are loaded only when chosen ---------- */
const UI_FONTS = [
  ['inter', 'Inter (default)', '"Inter"', ''],
  ['system', 'System (Segoe UI)', '"Segoe UI"', null],
  ['poppins', 'Poppins', '"Poppins"', 'Poppins:wght@400;500;600;700'],
  ['roboto', 'Roboto', '"Roboto"', 'Roboto:wght@400;500;700'],
  ['opensans', 'Open Sans', '"Open Sans"', 'Open+Sans:wght@400;500;600;700'],
  ['lato', 'Lato', '"Lato"', 'Lato:wght@400;700'],
  ['nunito', 'Nunito', '"Nunito"', 'Nunito:wght@400;500;600;700'],
  ['montserrat', 'Montserrat', '"Montserrat"', 'Montserrat:wght@400;500;600;700'],
  ['manrope', 'Manrope', '"Manrope"', 'Manrope:wght@400;500;600;700'],
  ['dmsans', 'DM Sans', '"DM Sans"', 'DM+Sans:wght@400;500;600;700'],
  ['jakarta', 'Plus Jakarta Sans', '"Plus Jakarta Sans"', 'Plus+Jakarta+Sans:wght@400;500;600;700'],
  ['outfit', 'Outfit', '"Outfit"', 'Outfit:wght@400;500;600;700'],
  ['sora', 'Sora', '"Sora"', 'Sora:wght@400;500;600;700'],
  ['ibmplex', 'IBM Plex Sans', '"IBM Plex Sans"', 'IBM+Plex+Sans:wght@400;500;600;700'],
  ['sourcesans', 'Source Sans 3', '"Source Sans 3"', 'Source+Sans+3:wght@400;500;600;700'],
  ['lexend', 'Lexend (easy to read)', '"Lexend"', 'Lexend:wght@400;500;600;700'],
  ['atkinson', 'Atkinson Hyperlegible (easy to read)', '"Atkinson Hyperlegible"', 'Atkinson+Hyperlegible:wght@400;700'],
];
const CODE_FONTS = [
  ['jetbrains', 'JetBrains Mono (default)', '"JetBrains Mono"', ''],
  ['consolas', 'Consolas (system)', 'Consolas', null],
  ['firacode', 'Fira Code', '"Fira Code"', 'Fira+Code:wght@400;500'],
  ['sourcecode', 'Source Code Pro', '"Source Code Pro"', 'Source+Code+Pro:wght@400;500'],
  ['ibmplexmono', 'IBM Plex Mono', '"IBM Plex Mono"', 'IBM+Plex+Mono:wght@400;500'],
  ['robotomono', 'Roboto Mono', '"Roboto Mono"', 'Roboto+Mono:wght@400;500'],
];
function loadGoogleFont(q) {
  if (!q) return; const id = 'gf-' + q.replace(/[^a-z0-9]/gi, '');
  if (document.getElementById(id)) return;
  const l = document.createElement('link'); l.id = id; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=' + q + '&display=swap'; document.head.appendChild(l);
}
function applyFonts() {
  const r = document.documentElement;
  const ui = UI_FONTS.find((x) => x[0] === pref('ff-font', 'inter')) || UI_FONTS[0];
  const code = CODE_FONTS.find((x) => x[0] === pref('ff-font-code', 'jetbrains')) || CODE_FONTS[0];
  loadGoogleFont(ui[3]); loadGoogleFont(code[3]);
  if (ui[0] === 'inter') r.style.removeProperty('--sans'); else r.style.setProperty('--sans', ui[2] + ', "Segoe UI", system-ui, -apple-system, sans-serif');
  if (code[0] === 'jetbrains') r.style.removeProperty('--mono'); else r.style.setProperty('--mono', code[2] + ', Consolas, ui-monospace, monospace');
}
function applyLook() {
  applyFonts();
  const r = document.documentElement, acc = pref('ff-accent', '');
  if (acc) { r.style.setProperty('--sky', acc); r.style.setProperty('--tab-sel', acc);
    const n = parseInt(acc.slice(1), 16), lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    r.style.setProperty('--tab-sel-text', lum > 150 ? '#0E1631' : '#FFFFFF'); }
  else ['--sky', '--tab-sel', '--tab-sel-text'].forEach((v) => r.style.removeProperty(v));
  r.dataset.glass = pref('ff-glass', 'normal'); r.dataset.corners = pref('ff-corners', 'rounded'); r.dataset.density = pref('ff-density', 'comfortable');
  document.body.style.zoom = pref('ff-zoom', '1');
  r.dataset.motion = pref('ff-motion', '1');
}
applyLook();

/* ============================================================ animated favicon (state-aware) */
(function favicon() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  let link = document.querySelector('link[rel="icon"]'); if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  let t = 0, lastSt = '';
  const draw = () => {
    const st = running ? (running.summary && running.summary.manual ? 'wait' : 'run') : (runs[0] && runs[0].status === 'passed' ? 'ok' : runs[0] && /failed|stopped/.test(runs[0].status) ? 'bad' : 'idle');
    // animated only while a run is active; otherwise redrawn only when the state changes
    if (st !== 'run' && st !== 'wait' && st === lastSt) return;
    lastSt = st; t += 3; // ~500 ms ticks: 3 steps per frame keeps the old speed
    g.clearRect(0, 0, 64, 64);
    g.fillStyle = '#141A33'; g.beginPath(); g.roundRect ? g.roundRect(2, 2, 60, 60, 16) : g.rect(2, 2, 60, 60); g.fill();
    const rings = [[26, 14, '#3A4A86'], [18, 9.5, '#7CC4FF'], [10, 5.2, '#3DDC97']];
    rings.forEach(([rx, ry, col], i) => {
      g.save(); g.translate(32, 32); g.rotate((st === 'run' || st === 'wait' ? t * (0.06 + i * 0.03) : 0) * (i % 2 ? -1 : 1));
      g.strokeStyle = col; g.lineWidth = 4; g.setLineDash(i === 1 ? [9, 6] : []); g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.stroke(); g.restore();
    });
    const dot = { run: '#FFC247', wait: '#FFC247', ok: '#3DDC97', bad: '#FF6B6B', idle: null }[st];
    if (dot) { const pulse = st === 'run' || st === 'wait' ? 1 + 0.25 * Math.sin(t / 3) : 1; g.fillStyle = dot; g.beginPath(); g.arc(50, 14, 9 * pulse, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#141A33'; g.lineWidth = 3; g.stroke(); }
    link.href = c.toDataURL('image/png');
  };
  draw(); setInterval(draw, 500);
})();

/* ============================================================ desktop notifications + sound */
function beep(kind) {
  if (pref('ff-sound', '0') !== '1') return;
  try { const ac = new (window.AudioContext || window.webkitAudioContext)(); const tones = kind === 'bad' ? [440, 330] : kind === 'wait' ? [660, 660] : [523, 784];
    tones.forEach((f, i) => { const o = ac.createOscillator(), gn = ac.createGain(); o.frequency.value = f; o.connect(gn); gn.connect(ac.destination);
      gn.gain.setValueAtTime(0.12, ac.currentTime + i * 0.18); gn.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + i * 0.18 + 0.16); o.start(ac.currentTime + i * 0.18); o.stop(ac.currentTime + i * 0.18 + 0.17); });
  } catch {}
}
function desktopNotify(title, body, kind) {
  beep(kind);
  if (pref('ff-notify', '0') !== '1' || !('Notification' in window) || Notification.permission !== 'granted' || document.hasFocus()) return;
  try { const n = new Notification(title, { body, tag: 'ff-run', silent: true }); n.onclick = () => { window.focus(); n.close(); }; } catch {}
}

/* ============================================================ shift report (end of shift: a file for the team lead) */
const toLocalInput = (t) => { const d = new Date(t - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const fromLocalInput = (v) => (v ? new Date(v).getTime() : 0);
function shiftStartDefault() {
  const saved = Number(pref('ff-shift-start', '0'));
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
  if (saved && saved >= startOfDay.getTime()) return saved;
  const firstToday = runs.filter((r) => r.started >= startOfDay.getTime()).map((r) => r.started).sort((a, b) => a - b)[0];
  return firstToday || Date.now() - 8 * 3600e3;
}
let shiftReportData = [];
async function collectShift(start, end) {
  try { shiftReportData = API !== null ? await (await api('/api/reports')).json() : runs; } catch { shiftReportData = runs; }
  await loadBugs();
  const inWin = (t) => t >= start && t <= end;
  const rs = shiftReportData.filter((r) => r.script !== '__setup' && inWin(r.started));
  const created = bugs.filter((b) => inWin(b.created));
  const closed = bugs.filter((b) => b.status === 'Closed' && b.closed && inWin(b.closed));
  const touched = [...new Map([...created, ...closed].map((b) => [b.id, b])).values()];
  const passed = rs.filter((r) => r.status === 'passed').length, failed = rs.filter((r) => r.status === 'failed').length, stopped = rs.filter((r) => r.status === 'stopped').length;
  const testSeconds = rs.reduce((a, r) => a + (r.seconds || 0), 0);
  return { runs: rs, bugs: touched, created, closed,
    summary: { runs: rs.length, passed, failed, stopped, passRate: rs.length ? Math.round((passed / rs.length) * 100) : 0, testSeconds,
      testsPassed: rs.reduce((a, r) => a + (r.passed || 0), 0), testsFailed: rs.reduce((a, r) => a + (r.failed || 0), 0),
      bugsCreated: created.length, bugsClosed: closed.length, bugsOpen: touched.filter((b) => b.status === 'Open').length,
      flows: [...new Set(rs.map((r) => meta(r.script).t))], categories: [...new Set(rs.map((r) => groupOf(r.script)))] } };
}
async function buildShiftReport(withShots) {
  const start = fromLocalInput($('shStart').value), end = fromLocalInput($('shEnd').value) || Date.now();
  if (!start || end <= start) { toast('Check the shift start and end times'); return null; }
  const c = await collectShift(start, end);
  const imgToData = async (f) => { try { const b = await (await fetch(bugImg(f))).blob(); return await fileToDataUrl(b); } catch { return null; } };
  let budget = 8 * 1024 * 1024;
  const bugsOut = [];
  for (const b of c.bugs) {
    const shots = [];
    if (withShots) for (const f of b.screenshots || []) { const d = await imgToData(f); if (d && d.length < budget) { shots.push(d); budget -= d.length; } }
    bugsOut.push({ id: b.id, title: b.title, severity: b.severity, status: b.status, flow: b.flow, scenario: b.scenario, expected: b.expected, actual: b.actual, url: b.url, assignee: b.assignee,
      created: b.created, closed: b.closed || null, screenshotCount: (b.screenshots || []).length, screenshots: shots });
  }
  return {
    type: 'ff-shift-report', version: 1, generatedAt: Date.now(),
    member: { name: $('shName').value.trim() || ME_NAME(), role: $('shRole').value.trim(), email: $('shEmail').value.trim() },
    shift: { start, end, hours: Math.round(((end - start) / 3600e3) * 10) / 10 },
    notes: $('shNotes').value.trim(), blockers: $('shBlock').value.trim(),
    summary: c.summary,
    runs: c.runs.map((r) => ({ id: r.id, script: r.script, title: meta(r.script).t, category: groupOf(r.script), status: r.status, started: r.started, seconds: r.seconds || 0,
      passed: r.passed || 0, failed: r.failed || 0, browsers: (r.options && r.options.browsers) || ['chromium'], workers: r.workers || 1,
      failure: (r.failures || [])[0] ? `${r.failures[0].at || ''} ${r.failures[0].reason || ''}`.trim() : r.problem || '' })),
    bugs: bugsOut,
  };
}
const ME_NAME = () => pref('ff-member-name', '') || (window.myDetails && window.myDetails.firstName) || 'Tester';
async function renderShift() {
  const box = $('shiftView'); if (!box) return;
  if (API !== null && !window.myDetails) { try { window.myDetails = await (await api('/api/my-details')).json(); } catch { window.myDetails = {}; } }
  const start = shiftStartDefault(), on = !!Number(pref('ff-shift-start', '0'));
  box.innerHTML = `<div class="split2">
    <section class="glass panel"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><h3 style="margin:0">Your shift</h3>
        ${on ? `<span class="shiftbadge">On shift since ${new Date(start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>` : ''}
        <button class="btn sm" id="shStartNow" style="margin-left:auto">${on ? 'Restart shift now' : 'Start shift now'}</button></div>
      <p style="color:var(--muted);font-size:12.5px;margin:8px 0 12px">At the end of your shift, download the report and send the file to your team lead (they import it on <b>Team Dashboard</b>). Runs and bugs from this time window are collected automatically.</p>
      <div class="shiftform">
        <div><label for="shName">Your name</label><input id="shName" value="${esc(ME_NAME())}"></div>
        <div><label for="shRole">Role</label><input id="shRole" value="${esc(pref('ff-member-role', 'QA Tester'))}" placeholder="QA Tester"></div>
        <div class="full"><label for="shEmail">Email (optional)</label><input id="shEmail" value="${esc(pref('ff-member-email', (window.myDetails && window.myDetails.testEmail) || ''))}"></div>
        <div><label for="shStart">Shift start</label><input type="datetime-local" id="shStart" value="${toLocalInput(start)}"></div>
        <div><label for="shEnd">Shift end <button class="iconbtn" id="shNow" type="button" style="margin-left:6px">now</button></label><input type="datetime-local" id="shEnd" value="${toLocalInput(Date.now())}"></div>
        <div class="full"><label for="shNotes">What I tested / summary</label><textarea id="shNotes" placeholder="e.g. Ran the INR membership flows and both split tests; logged 2 bugs on the FE Variant CTA.">${esc(pref('ff-shift-notes', ''))}</textarea></div>
        <div class="full"><label for="shBlock">Blockers (optional)</label><textarea id="shBlock" style="min-height:56px" placeholder="e.g. Razorpay test mode was down 2-3 pm">${esc(pref('ff-shift-block', ''))}</textarea></div>
        <label class="check full" style="margin:0"><input type="checkbox" id="shShots" ${pref('ff-shift-shots', '0') === '1' ? 'checked' : ''}> Include bug screenshots in the file (bigger file)</label>
      </div>
      <div class="frow2" style="margin-top:14px"><button class="btn" id="shPdf">Print / PDF</button><span style="margin-left:auto"></span><button class="btn go" id="shDl">⏻ End shift & download report</button></div>
    </section>
    <section class="glass panel" id="shPreview"><h3>Preview</h3><p style="color:var(--muted)">Collecting…</p></section></div>`;
  const keep = () => { setPref('ff-member-name', $('shName').value.trim()); setPref('ff-member-role', $('shRole').value.trim()); setPref('ff-member-email', $('shEmail').value.trim());
    setPref('ff-shift-notes', $('shNotes').value); setPref('ff-shift-block', $('shBlock').value); setPref('ff-shift-shots', $('shShots').checked ? '1' : '0'); };
  ['shName', 'shRole', 'shEmail', 'shNotes', 'shBlock', 'shShots'].forEach((id) => ($(id).onchange = keep));
  ['shStart', 'shEnd'].forEach((id) => ($(id).onchange = () => { if (id === 'shStart') setPref('ff-shift-start', String(fromLocalInput($('shStart').value))); preview(); }));
  $('shNow').onclick = () => { $('shEnd').value = toLocalInput(Date.now()); preview(); };
  $('shStartNow').onclick = () => { setPref('ff-shift-start', String(Date.now())); renderShift(); toast('Shift started - your runs and bugs from now on go into the report'); };
  const preview = async () => {
    const start = fromLocalInput($('shStart').value), end = fromLocalInput($('shEnd').value) || Date.now();
    const c = await collectShift(start, end), s = c.summary;
    $('shPreview').innerHTML = `<h3>Preview: ${esc(new Date(start).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))} → ${esc(new Date(end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))} (${Math.round(((end - start) / 3600e3) * 10) / 10} h)</h3>
      <div class="kpis" style="grid-template-columns:repeat(3,1fr)">
        <div class="glass kpi"><b>${s.runs}</b><span>runs</span></div><div class="glass kpi good"><b>${s.passRate}%</b><span>passed (${s.passed}/${s.runs})</span></div><div class="glass kpi"><b>${dur(s.testSeconds)}</b><span>test time</span></div>
        <div class="glass kpi ${s.failed ? 'bad' : ''}"><b>${s.failed}</b><span>failed runs</span></div><div class="glass kpi"><b>${s.bugsCreated}</b><span>bugs logged</span></div><div class="glass kpi good"><b>${s.bugsClosed}</b><span>bugs closed</span></div></div>
      <h4 style="margin:16px 0 6px;font-size:13px">Runs</h4>${c.runs.length ? `<table class="cases"><tbody>${c.runs.slice(0, 30).map((r) => `<tr><td class="num">${new Date(r.started).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td><td>${esc(meta(r.script).t)}</td><td><span class="pill2 ${cls(r.status)}">${esc(STATUS[r.status] || r.status)}</span></td><td class="num">${dur(r.seconds || 0)}</td></tr>`).join('')}</tbody></table>` : '<p style="color:var(--muted);margin:0">No runs in this time window.</p>'}
      <h4 style="margin:16px 0 6px;font-size:13px">Bugs</h4>${c.bugs.length ? c.bugs.map((b) => `<div class="note ${b.status === 'Open' ? 'bad' : 'ok'}" style="padding:8px 12px;margin-bottom:6px"><span class="bugid">${esc(b.id)}</span> ${esc(b.title)} <span class="sev ${esc(b.severity)}">${esc(b.severity)}</span> <span class="stbtn ${cls(b.status)}" style="cursor:default">${esc(b.status)}</span></div>`).join('') : '<p style="color:var(--muted);margin:0">No bugs logged or closed in this window.</p>'}`;
  };
  preview();
  $('shDl').onclick = async () => {
    keep(); const r = await buildShiftReport($('shShots').checked); if (!r) return;
    const name = `shift-report-${r.member.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${dayKey(r.shift.start)}.json`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' })); a.download = name; a.click();
    setPref('ff-shift-start', '0'); setPref('ff-shift-notes', ''); setPref('ff-shift-block', '');
    toast(`Saved ${name} - send it to your team lead`); setTimeout(renderShift, 600);
  };
  $('shPdf').onclick = async () => { keep(); const r = await buildShiftReport(false); if (r) printShiftReports([r], `Shift report: ${r.member.name}`); };
}
/** Printable report for one or more shift reports (also used by the Team Dashboard). */
function printShiftReports(list, title) {
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups for the dashboard to print'); return; }
  const body = list.map((r) => { const s = r.summary || {};
    return `<section class="r"><div class="h"><b>${esc(r.member.name)}</b><span>${esc(r.member.role || '')}</span><span class="t">${new Date(r.shift.start).toLocaleString()} → ${new Date(r.shift.end).toLocaleTimeString()} · ${r.shift.hours} h</span></div>
      <div class="k">${[['Runs', s.runs], ['Pass rate', (s.passRate || 0) + '%'], ['Failed', s.failed], ['Test time', dur(s.testSeconds || 0)], ['Bugs logged', s.bugsCreated], ['Bugs closed', s.bugsClosed]].map(([k, v]) => `<div><b>${esc(v)}</b><small>${k}</small></div>`).join('')}</div>
      ${r.notes ? `<h4>Summary</h4><p>${esc(r.notes)}</p>` : ''}${r.blockers ? `<h4>Blockers</h4><p>${esc(r.blockers)}</p>` : ''}
      ${(r.runs || []).length ? `<h4>Runs</h4><table>${r.runs.map((x) => `<tr><td>${new Date(x.started).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td><td>${esc(x.title)}</td><td class="${cls(x.status)}">${esc(x.status)}</td><td>${dur(x.seconds)}</td><td class="f">${esc(x.failure || '')}</td></tr>`).join('')}</table>` : ''}
      ${(r.bugs || []).length ? `<h4>Bugs</h4>${r.bugs.map((b) => `<div class="b"><b>${esc(b.id)} ${esc(b.title)}</b> · ${esc(b.severity)} · ${esc(b.status)}${b.actual ? `<br><small>${esc(b.actual)}</small>` : ''}${(b.screenshots || []).map((d) => `<img src="${d}">`).join('')}</div>`).join('')}` : ''}</section>`; }).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:13px/1.5 "Segoe UI",system-ui,sans-serif;color:#16203F;margin:26px} h1{font-size:21px;margin:0 0 14px} .r{border:1px solid #D5DCEC;border-radius:10px;padding:14px 16px;margin-bottom:16px;page-break-inside:avoid}
    .h{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap} .h b{font-size:16px} .h .t{margin-left:auto;color:#51608A} .k{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:10px 0}
    .k div{background:#F4F6FB;border-radius:8px;padding:8px} .k b{display:block;font-size:17px} .k small{color:#51608A} h4{margin:10px 0 4px;font-size:12px;text-transform:uppercase;color:#51608A;letter-spacing:.04em}
    table{border-collapse:collapse;width:100%} td{padding:3px 8px 3px 0;border-bottom:1px solid #EEF1F7;vertical-align:top} .passed{color:#0E7A53;font-weight:600} .failed,.stopped{color:#C53030;font-weight:600} .f{color:#C53030;word-break:break-word}
    .b{background:#F4F6FB;border-radius:8px;padding:8px 10px;margin:6px 0} .b img{max-width:48%;margin:6px 6px 0 0;border:1px solid #D5DCEC;border-radius:6px} @media print{body{margin:12mm}}</style></head><body>
    <h1>${esc(title)}</h1>${body}<scr` + `ipt>window.onload=()=>setTimeout(()=>window.print(),400)</scr` + `ipt></body></html>`);
  w.document.close();
}

/* ============================================================ team dashboard (imported shift reports) */
let teamReports = [], teamPeriod = '7', teamMember = 'all', teamIssue = null;
const AVA = ['#7CC4FF', '#3DDC97', '#FFC247', '#FF8FB1', '#B28CFF', '#6EE7F9', '#FFA36B'];
const avaColor = (name) => AVA[[...String(name)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVA.length];
const initials = (name) => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const ISSUE_TYPES = [
  { key: 'bug', label: 'Bugs found', icon: '🐞', bg: 'var(--fail-dim)', test: () => true, from: 'bugs' },
  { key: 'pay', label: 'Payment / checkout', icon: '💳', bg: 'var(--run-dim)', test: (t) => /stripe|payment|checkout|razorpay|cashfree|card|order/i.test(t) },
  { key: 'net', label: 'Network / timeout', icon: '📡', bg: 'rgba(124,196,255,.16)', test: (t) => /timeout|timed out|network|connection|err_|did not load|offline|net::/i.test(t) },
  { key: 'miss', label: 'Not found / missing', icon: '🔍', bg: 'rgba(178,140,255,.16)', test: (t) => /404|not found|missing|never served|no .{0,30} found|does not exist/i.test(t) },
  { key: 'ui', label: 'UI / element', icon: '🧩', bg: 'var(--pass-dim)', test: (t) => /element|selector|button|click|visible|wire|field|dropdown|toBeVisible/i.test(t) },
];
async function loadTeam() { try { teamReports = API !== null ? await (await api('/api/team')).json() : []; } catch { teamReports = []; } }
function teamFiltered() {
  const now = Date.now(), days = { today: 0, '7': 7, '30': 30, all: Infinity }[teamPeriod];
  return teamReports.filter((r) => {
    if (teamMember !== 'all' && r.member.name !== teamMember) return false;
    if (teamPeriod === 'today') return dayKey(r.shift.start) === dayKey(now);
    return days === Infinity || now - r.shift.start <= days * 86400000;
  });
}
function gaugeSvg(pct, color, label, sub) {
  const R = 52, C = 2 * Math.PI * R, p = Math.max(0, Math.min(100, Math.round(pct || 0)));
  return `<div class="gauge"><svg viewBox="0 0 132 132"><circle cx="66" cy="66" r="${R}" fill="none" stroke="rgba(127,140,180,.18)" stroke-width="11"/>
    <circle cx="66" cy="66" r="${R}" fill="none" stroke="${color}" stroke-width="11" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p / 100)}" transform="rotate(-90 66 66)" style="transition:stroke-dashoffset .8s var(--ease)"/>
    <circle cx="${66 + R * Math.cos(-Math.PI / 2 + (2 * Math.PI * p) / 100)}" cy="${66 + R * Math.sin(-Math.PI / 2 + (2 * Math.PI * p) / 100)}" r="6" fill="#fff" stroke="${color}" stroke-width="3"/>
    <text x="66" y="66" text-anchor="middle" fill="var(--text)" font-size="24" font-weight="700">${p}%</text><text x="66" y="86" text-anchor="middle" fill="var(--muted)" font-size="10.5">${esc(sub)}</text></svg><b>${esc(label)}</b></div>`;
}
function renderTeam() {
  const box = $('teamView'); if (!box) return;
  const list = teamFiltered();
  const members = [...new Set(teamReports.map((r) => r.member.name))].sort();
  const runsAll = list.flatMap((r) => (r.runs || []).map((x) => ({ ...x, member: r.member.name })));
  const bugsAll = [...new Map(list.flatMap((r) => (r.bugs || []).map((b) => ({ ...b, member: r.member.name }))).map((b) => [`${b.member}|${b.id}`, b])).values()];
  const passed = runsAll.filter((x) => x.status === 'passed').length;
  const hours = list.reduce((a, r) => a + (r.shift.hours || 0), 0);
  const testSec = runsAll.reduce((a, x) => a + (x.seconds || 0), 0);
  const closedB = bugsAll.filter((b) => b.status === 'Closed').length;
  const passRate = runsAll.length ? (passed / runsAll.length) * 100 : 0;
  const util = hours ? Math.min(100, (testSec / 3600 / hours) * 100) : 0;
  // per member
  const per = members.filter((m) => teamMember === 'all' || m === teamMember).map((m) => {
    const rs = list.filter((r) => r.member.name === m), xr = runsAll.filter((x) => x.member === m), xb = bugsAll.filter((b) => b.member === m);
    const p = xr.filter((x) => x.status === 'passed').length;
    return { name: m, role: (rs[0] && rs[0].member.role) || '', shifts: rs.length, hours: rs.reduce((a, r) => a + (r.shift.hours || 0), 0), runs: xr.length, passed: p,
      failed: xr.filter((x) => x.status === 'failed').length, rate: xr.length ? Math.round((p / xr.length) * 100) : 0, bugs: xb.length, open: xb.filter((b) => b.status === 'Open').length,
      closed: xb.filter((b) => b.status === 'Closed').length, flows: new Set(xr.map((x) => x.title)).size, last: rs[0] ? rs[0].shift.end : 0,
      score: xr.length + p + xb.length * 3 + xb.filter((b) => b.status === 'Closed').length * 2 };
  }).filter((x) => x.shifts);
  const maxScore = Math.max(1, ...per.map((x) => x.score));
  // activity: last 7 days (or the filtered span)
  const span = teamPeriod === 'today' ? 1 : 7;
  const days = Array.from({ length: span }, (_, i) => dayKey(Date.now() - (span - 1 - i) * 86400000));
  const byDay = Object.fromEntries(days.map((d) => [d, { p: 0, f: 0 }]));
  for (const x of runsAll) { const k = dayKey(x.started); if (byDay[k]) x.status === 'passed' ? byDay[k].p++ : byDay[k].f++; }
  const maxDay = Math.max(1, ...days.map((d) => byDay[d].p + byDay[d].f));
  // issues
  const issueText = [...bugsAll.map((b) => ({ t: `${b.title} ${b.actual || ''}`, kind: 'bug', ref: b })), ...runsAll.filter((x) => x.status !== 'passed' && x.failure).map((x) => ({ t: x.failure, kind: 'run', ref: x }))];
  const issueCount = (it) => it.key === 'bug' ? bugsAll.length : issueText.filter((x) => it.test(x.t)).length;
  const bugRows = teamIssue && teamIssue !== 'bug' ? issueText.filter((x) => ISSUE_TYPES.find((i) => i.key === teamIssue).test(x.t)) : bugsAll.map((b) => ({ t: b.title, kind: 'bug', ref: b }));
  box.innerHTML = `
    <section class="glass panel"><div class="ctool">
      <div class="tdrop" id="tDrop" tabindex="0" style="flex:1;min-width:260px"><span style="font-size:24px">📥</span><div><b>Import team shift reports</b><small>Drop the shift-report-….json files here, or click to choose (several at once). ${teamReports.length} imported.</small></div></div>
      <input type="file" id="tFiles" accept=".json" multiple hidden>
      <span class="catbar">${[['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['all', 'All']].map(([k, t]) => `<button class="rchip" data-tp="${k}" aria-pressed="${teamPeriod === k}">${t}</button>`).join('')}</span>
      <select class="search" id="tMem" style="width:auto"><option value="all">Everyone</option>${members.map((m) => `<option ${teamMember === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
      <span style="display:flex;gap:8px;margin-left:auto"><button class="btn" id="tCsv">CSV</button><button class="btn" id="tPdf">Team PDF</button></span></div></section>
    ${!teamReports.length ? `<section class="glass panel"><h3>No team data yet</h3><p style="color:var(--muted);margin:0">Each team member opens <b>Shift Report</b> at the end of their shift and presses <b>End shift &amp; download report</b>. Import those files above to see the team's analysis here.</p><p class="en-btns" style="margin-top:12px"><button class="btn sm go" type="button" data-goto-view="shift">Open my shift report</button></p></section>` : `
    <section class="tkpis">
      <div class="glass kpi"><b>${per.length}</b><span>team members</span></div><div class="glass kpi"><b>${list.length}</b><span>shifts</span></div>
      <div class="glass kpi"><b>${Math.round(hours * 10) / 10} h</b><span>shift hours</span></div><div class="glass kpi"><b>${runsAll.length}</b><span>test runs</span></div>
      <div class="glass kpi ${passRate >= 80 ? 'good' : passRate < 50 && runsAll.length ? 'bad' : ''}"><b>${Math.round(passRate)}%</b><span>pass rate</span></div>
      <div class="glass kpi ${bugsAll.length - closedB ? 'bad' : ''}"><b>${bugsAll.length}</b><span>bugs (${bugsAll.length - closedB} open)</span></div></section>
    <div class="trow">
      <section class="glass panel"><h3>Team health</h3><div class="rings3">
        ${gaugeSvg(passRate, 'var(--pass)', 'Pass rate', `${passed} of ${runsAll.length} runs`)}
        ${gaugeSvg(bugsAll.length ? (closedB / bugsAll.length) * 100 : 0, 'var(--sky)', 'Bugs closed', `${closedB} of ${bugsAll.length}`)}
        ${gaugeSvg(util, 'var(--run)', 'Test time / shift', `${dur(testSec)} of ${Math.round(hours * 10) / 10} h`)}</div></section>
      <section class="glass panel"><h3>Team activity <small style="color:var(--muted);font-weight:400">(runs per day)</small></h3>
        <div class="vbars">${days.map((d) => { const v = byDay[d], tot = v.p + v.f;
          return `<div class="vbar ${d === dayKey(Date.now()) ? 'today' : ''}" title="${d}: ${v.p} passed, ${v.f} failed"><span class="num">${tot || ''}</span><div class="track"><div class="seg p" style="height:${(v.p / maxDay) * 100}%"></div><div class="seg f" style="height:${(v.f / maxDay) * 100}%"></div></div>
            <span class="d">${new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short' })}</span></div>`; }).join('')}</div>
        <div class="legend"><span><i style="background:var(--pass)"></i>Passed</span><span><i style="background:var(--fail)"></i>Failed / stopped</span></div></section></div>
    <div class="trow">
      <section class="glass panel"><h3>Top contributors</h3>${per.slice().sort((a, b) => b.score - a.score).map((m) => `
        <div class="leader"><span class="ava" style="background:${avaColor(m.name)}">${esc(initials(m.name))}</span>
          <div><b>${esc(m.name)}</b><small>${esc(m.role || 'Team member')} · ${m.runs} runs · ${m.bugs} bugs · ${Math.round(m.hours * 10) / 10} h</small><div class="lbar"><i style="width:${Math.round((m.score / maxScore) * 100)}%"></i></div></div>
          <span class="pct">${m.rate}%</span></div>`).join('')}</section>
      <section class="glass panel"><h3>Issues found <small style="color:var(--muted);font-weight:400">(bugs + failed runs; click to filter)</small></h3>
        <div class="issues">${ISSUE_TYPES.map((it) => `<button class="issue" data-iss="${it.key}" aria-pressed="${teamIssue === it.key}"><span class="ic2" style="background:${it.bg}">${it.icon}</span><b>${issueCount(it)}</b><span>${it.label}</span></button>`).join('')}</div></section></div>
    <section class="glass panel"><h3>Team members</h3><table class="cases"><thead><tr><th>Member</th><th>Shifts</th><th>Hours</th><th>Runs</th><th>Passed</th><th>Failed</th><th>Pass rate</th><th>Bugs (open / closed)</th><th>Flows</th><th>Last shift</th></tr></thead><tbody>
      ${per.map((m) => `<tr><td><span class="ava" style="background:${avaColor(m.name)};width:28px;height:28px;font-size:11px;display:inline-grid;vertical-align:middle;margin-right:8px">${esc(initials(m.name))}</span><b style="font-weight:600">${esc(m.name)}</b><small class="sub">${esc(m.role)}</small></td>
        <td class="num">${m.shifts}</td><td class="num">${Math.round(m.hours * 10) / 10}</td><td class="num">${m.runs}</td><td class="num" style="color:var(--pass)">${m.passed}</td><td class="num" style="color:${m.failed ? 'var(--fail)' : 'inherit'}">${m.failed}</td>
        <td><span class="pill2 ${m.rate >= 80 ? 'passed' : m.rate < 50 ? 'failed' : 'running'}">${m.rate}%</span></td><td class="num">${m.open} / ${m.closed}</td><td class="num">${m.flows}</td><td class="num">${m.last ? when(m.last) : '–'}</td></tr>`).join('')}</tbody></table></section>
    <section class="glass panel"><h3>${teamIssue && teamIssue !== 'bug' ? `Issues: ${esc(ISSUE_TYPES.find((i) => i.key === teamIssue).label)}` : 'Team bugs'} <small style="color:var(--muted);font-weight:400">(${bugRows.length})</small>${teamIssue ? ' <button class="iconbtn" id="tIssClear">show all</button>' : ''}</h3>
      <table class="cases"><thead><tr><th>Who</th><th>What</th><th>Severity / result</th><th>Status</th><th>When</th></tr></thead><tbody>
      ${bugRows.slice(0, 200).map((x) => x.kind === 'bug' ? `<tr><td>${esc(x.ref.member)}</td><td><span class="bugid">${esc(x.ref.id)}</span> <b style="font-weight:600">${esc(x.ref.title)}</b>${x.ref.actual ? `<small class="sub bad">${esc(x.ref.actual.slice(0, 160))}</small>` : ''}</td>
          <td><span class="sev ${esc(x.ref.severity)}">${esc(x.ref.severity)}</span></td><td><span class="stbtn ${x.ref.status}" style="cursor:default">${x.ref.status}</span></td><td class="num">${when(x.ref.created)}</td></tr>`
        : `<tr><td>${esc(x.ref.member)}</td><td><b style="font-weight:600">${esc(x.ref.title)}</b><small class="sub bad">${esc(String(x.ref.failure).slice(0, 160))}</small></td><td><span class="pill2 failed">run ${esc(x.ref.status)}</span></td><td>–</td><td class="num">${when(x.ref.started)}</td></tr>`).join('') || '<tr><td colspan="5" style="color:var(--muted)">Nothing here.</td></tr>'}
      </tbody></table></section>
    <section class="glass panel"><h3>Imported reports <small style="color:var(--muted);font-weight:400">(${teamReports.length})</small> <button class="iconbtn danger" id="tClear" style="float:right">Remove all</button></h3>
      <table class="cases"><tbody>${teamReports.map((r) => `<tr><td><b style="font-weight:600">${esc(r.member.name)}</b><small class="sub">${esc(r.member.role || '')}</small></td><td class="num">${when(r.shift.start)} → ${new Date(r.shift.end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
        <td class="num">${r.shift.hours} h</td><td class="num">${(r.summary || {}).runs || 0} runs · ${(r.bugs || []).length} bugs</td><td style="max-width:320px">${r.notes ? `<small class="sub">${esc(r.notes.slice(0, 140))}</small>` : ''}${r.blockers ? `<small class="sub bad">Blocker: ${esc(r.blockers.slice(0, 120))}</small>` : ''}</td>
        <td style="text-align:right;white-space:nowrap"><button class="iconbtn" data-tprint="${esc(r._file)}">PDF</button><button class="iconbtn danger" data-tdel="${esc(r._file)}">✕</button></td></tr>`).join('')}</tbody></table></section>`}`;
  // wiring
  const importFiles = async (fl) => {
    let ok = 0, bad = [];
    for (const f of fl) {
      try { const text = await f.text(); JSON.parse(text);
        const r = await api('/api/team/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text }); const j = await r.json().catch(() => ({}));
        r.ok ? ok++ : bad.push(`${f.name}: ${j.error || 'failed'}`);
      } catch { bad.push(`${f.name}: not a JSON file`); }
    }
    await loadTeam(); renderTeam();
    toast(`${ok} report${ok === 1 ? '' : 's'} imported${bad.length ? `, ${bad.length} skipped` : ''}`); if (bad.length) alert(bad.join('\n'));
  };
  const drop = $('tDrop');
  drop.onclick = () => $('tFiles').click(); drop.onkeydown = (e) => { if (e.key === 'Enter') $('tFiles').click(); };
  $('tFiles').onchange = () => { importFiles([...$('tFiles').files]); $('tFiles').value = ''; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); importFiles([...e.dataTransfer.files]); };
  box.querySelectorAll('[data-tp]').forEach((b) => (b.onclick = () => { teamPeriod = b.dataset.tp; renderTeam(); }));
  $('tMem').onchange = () => { teamMember = $('tMem').value; renderTeam(); };
  box.querySelectorAll('[data-iss]').forEach((b) => (b.onclick = () => { teamIssue = teamIssue === b.dataset.iss ? null : b.dataset.iss; renderTeam(); }));
  if ($('tIssClear')) $('tIssClear').onclick = () => { teamIssue = null; renderTeam(); };
  box.querySelectorAll('[data-tdel]').forEach((b) => (b.onclick = async () => { if (!confirm('Remove this report from the team dashboard?')) return; await api(`/api/team?file=${encodeURIComponent(b.dataset.tdel)}`, { method: 'DELETE' }); await loadTeam(); renderTeam(); }));
  box.querySelectorAll('[data-tprint]').forEach((b) => (b.onclick = () => { const r = teamReports.find((x) => x._file === b.dataset.tprint); if (r) printShiftReports([r], `Shift report: ${r.member.name}`); }));
  if ($('tClear')) $('tClear').onclick = async () => { if (!confirm('Remove ALL imported reports?')) return; await api('/api/team?all=1', { method: 'DELETE' }); await loadTeam(); renderTeam(); };
  $('tPdf').onclick = () => { if (!list.length) { toast('No reports in this view'); return; } printShiftReports(list, `Team report (${teamMember === 'all' ? 'everyone' : teamMember}, ${{ today: 'today', '7': 'last 7 days', '30': 'last 30 days', all: 'all time' }[teamPeriod]})`); };
  $('tCsv').onclick = () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = list.flatMap((r) => (r.runs || []).map((x) => [r.member.name, r.member.role, dayKey(x.started), new Date(x.started).toLocaleTimeString(), x.title, x.category, x.status, x.passed, x.failed, x.seconds, x.failure].map(q).join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([['member,role,date,time,flow,category,result,tests_passed,tests_failed,seconds,failure', ...rows].join('\n')], { type: 'text/csv' }));
    a.download = `team-report-${dayKey(Date.now())}.csv`; a.click();
  };
}

/* ============================================================ schedules (nightly / daily runs) */
let schedules = [], schedEdit = null;
const DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
async function loadSchedules() { try { schedules = API !== null ? await (await api('/api/schedules')).json() : []; } catch { schedules = []; } }
/** When this schedule runs next (respects "already ran today"). */
function nextRun(sc) {
  if (!sc.enabled || !(sc.days || []).length) return null;
  const [h, m] = String(sc.time || '02:00').split(':').map(Number);
  for (let i = 0; i < 8; i++) {
    const d = new Date(); d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0);
    if (!sc.days.includes(d.getDay())) continue;
    if (i === 0 && (d.getTime() < Date.now() - 30000 || sc.lastDay === d.toDateString())) continue;
    return d;
  }
  return null;
}
const nextRunText = (sc) => { const d = nextRun(sc); if (!d) return sc.enabled ? 'no day chosen' : 'off';
  const today = new Date().toDateString() === d.toDateString(), tmr = new Date(Date.now() + 86400000).toDateString() === d.toDateString();
  return `${today ? 'today' : tmr ? 'tomorrow' : DAYN[d.getDay()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
function schedResults(sc) {
  if (!sc.lastRun) return null;
  const rs = runs.filter((r) => r.started >= sc.lastRun - 1000 && sc.scripts.includes(r.script)).slice(0, sc.scripts.length);
  return { total: rs.length, passed: rs.filter((r) => r.status === 'passed').length, failed: rs.filter((r) => /failed|stopped/.test(r.status)).length, rs };
}
function renderSchedules() {
  const box = $('schedView'); if (!box) return;
  const e = schedEdit || { name: 'Nightly regression', time: '02:00', days: [1, 2, 3, 4, 5], scripts: [], enabled: true };
  const flows = scripts.filter((s) => !HIDDEN.has(s.name) && s.name !== '__setup' && !meta(s.name).fields.some((f) => f.required));
  const gi = (n) => { const i = GROUPS.findIndex((g) => g.id !== 'fav' && g.id !== 'wl' && g.test(n)); return i < 0 ? 99 : i; };
  flows.sort((a, b) => gi(a.name) - gi(b.name));
  box.innerHTML = `<div class="split2">
    <section class="glass panel"><h3>${schedEdit && schedEdit.id ? 'Edit schedule' : 'New schedule'}</h3>
      <div class="shiftform">
        <div><label for="scN">Name</label><input id="scN" value="${esc(e.name)}"></div>
        <div><label for="scT">Time</label><input type="time" id="scT" value="${esc(e.time)}"></div>
        <div class="full"><label>Days</label><span class="catbar" id="scD">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="rchip" data-d="${d}" aria-pressed="${e.days.includes(d)}">${DAYN[d]}</button>`).join('')}</span></div>
        <div class="full"><label>Flows to run (one after another) <small style="color:var(--muted);font-weight:400">${e.scripts.length} chosen</small></label>
          <input class="search" id="scQ" placeholder="Filter flows" style="margin-bottom:8px">
          <div id="scF" style="max-height:300px;overflow:auto;border:1px solid var(--edge);border-radius:10px;padding:6px 10px">${flows.map((f) => `<label class="check" style="margin:4px 0" data-flow="${esc((meta(f.name).t + ' ' + groupOf(f.name)).toLowerCase())}"><input type="checkbox" value="${esc(f.name)}" ${e.scripts.includes(f.name) ? 'checked' : ''}> ${esc(meta(f.name).t)} <small style="color:var(--faint)">· ${esc(groupOf(f.name))}</small></label>`).join('')}</div></div>
        <label class="check full" style="margin:0"><input type="checkbox" id="scE" ${e.enabled ? 'checked' : ''}> Enabled</label>
      </div>
      <p style="color:var(--muted);font-size:12.5px;margin:12px 0 0">Runs use the Browser / Mode / Workers set at the top of the dashboard. <b>The dashboard must be running and the PC awake</b> at that time (Windows: Settings → System → Power → Sleep: Never while plugged in).</p>
      <div class="frow2" style="margin-top:12px">${schedEdit ? '<button class="btn" id="schCancel">Cancel</button>' : ''}<span style="margin-left:auto"></span><button class="btn go" id="schSave">${schedEdit && schedEdit.id ? 'Save changes' : 'Add schedule'}</button></div>
    </section>
    <section class="glass panel"><h3>Schedules <small style="color:var(--muted);font-weight:400">(${schedules.length})</small></h3>
      ${schedules.length ? schedules.map((sc) => { const r = schedResults(sc);
        return `<div class="glass" style="padding:14px 16px;border-radius:14px;margin-bottom:10px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <b style="font-size:15px">${esc(sc.name)}</b><span class="pill2 ${sc.enabled ? 'passed' : 'none'}">${sc.enabled ? 'On' : 'Off'}</span>
          <span style="color:var(--muted);font-size:12.5px">${esc(sc.time)} · ${sc.days.length === 7 ? 'every day' : sc.days.map((d) => DAYN[d]).join(', ')} · ${sc.scripts.length} flow${sc.scripts.length === 1 ? '' : 's'}</span>
          <span class="pill2 running" title="When it runs next">Next run: ${esc(nextRunText(sc))}</span>
          <span style="margin-left:auto;display:flex;gap:6px"><button class="btn sm go" data-scrunnow="${esc(sc.id)}">Run now</button><button class="iconbtn" data-scedit2="${esc(sc.id)}">Edit</button><button class="iconbtn" data-sctog="${esc(sc.id)}">${sc.enabled ? 'Turn off' : 'Turn on'}</button><button class="iconbtn danger" data-scdel2="${esc(sc.id)}">✕</button></span></div>
          ${r ? `<div style="margin-top:8px;font-size:13px">Last run ${when(sc.lastRun)}: <b style="color:var(--pass)">${r.passed} passed</b>${r.failed ? `, <b style="color:var(--fail)">${r.failed} failed</b>` : ''}${r.total < sc.scripts.length ? ` <span style="color:var(--muted)">(${sc.scripts.length - r.total} still to run)</span>` : ''}
            ${r.rs.filter((x) => x.status !== 'passed').map((x) => `<div class="note bad" style="padding:6px 10px;margin:6px 0 0;cursor:pointer" data-openrun="${esc(x.id)}">❌ ${esc(meta(x.script).t)}</div>`).join('')}</div>` : '<div style="margin-top:6px;color:var(--muted);font-size:12.5px">Not run yet.</div>'}
          <div style="margin-top:6px;color:var(--faint);font-size:12px">${sc.scripts.map((x) => esc(meta(x).t)).join(' → ')}</div></div>`; }).join('')
        : '<p style="color:var(--muted);margin:0">No schedules yet. Add one on the left, e.g. a nightly regression at 2:00 on weekdays.</p>'}
    </section></div>`;
  const sel = () => [...$('scF').querySelectorAll('input:checked')].map((i) => i.value);
  $('scD').onclick = (ev) => { const b = ev.target.closest('[data-d]'); if (b) b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); };
  $('scQ').oninput = () => { const q = $('scQ').value.toLowerCase(); $('scF').querySelectorAll('[data-flow]').forEach((l) => (l.style.display = l.dataset.flow.includes(q) ? '' : 'none')); };
  $('schSave').onclick = async () => {
    const body = { id: schedEdit && schedEdit.id, name: $('scN').value.trim() || 'Schedule', time: $('scT').value || '02:00', enabled: $('scE').checked,
      days: [...$('scD').querySelectorAll('[aria-pressed="true"]')].map((b) => Number(b.dataset.d)), scripts: sel(), options: runDefaults() };
    if (!body.scripts.length) { toast('Pick at least one flow'); return; } if (!body.days.length) { toast('Pick at least one day'); return; }
    const r = await api('/api/schedules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { toast((await r.json()).error || 'Could not save'); return; }
    schedEdit = null; await loadSchedules(); renderSchedules();
    const saved = schedules.find((x) => x.name === body.name && x.time === body.time) || {};
    toast(`Saved - next run: ${nextRunText({ ...body, ...saved })} (keep the dashboard running)`);
  };
  if ($('schCancel')) $('schCancel').onclick = () => { schedEdit = null; renderSchedules(); };
  box.querySelectorAll('[data-scedit2]').forEach((b) => (b.onclick = () => { schedEdit = { ...schedules.find((x) => x.id === b.dataset.scedit2) }; renderSchedules(); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  box.querySelectorAll('[data-sctog]').forEach((b) => (b.onclick = async () => { const sc = schedules.find((x) => x.id === b.dataset.sctog);
    await api('/api/schedules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...sc, enabled: !sc.enabled }) }); await loadSchedules(); renderSchedules(); }));
  box.querySelectorAll('[data-scdel2]').forEach((b) => (b.onclick = async () => { if (!confirm('Delete this schedule?')) return; await api(`/api/schedules?id=${encodeURIComponent(b.dataset.scdel2)}`, { method: 'DELETE' }); await loadSchedules(); renderSchedules(); }));
  box.querySelectorAll('[data-scrunnow]').forEach((b) => (b.onclick = async () => { await api('/api/schedules/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.dataset.scrunnow }) }); toast('Queued - the flows run one after another'); }));
  bindShots();
}

/* ============================================================ explain this failure */
async function explainRun(refresh) {
  const v = viewing; if (!v || API === null) return;
  const box = $('explainBox'); if (box) box.innerHTML = '<section class="glass panel"><h3>Explaining…</h3><p style="color:var(--muted);margin:0">Asking Ollama (if it is running on this PC), otherwise the built-in explainer.</p></section>';
  const r = await api('/api/explain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: v.id, refresh: !!refresh }) }).then((x) => x.json()).catch((e) => ({ error: e.message }));
  if (r.error) { toast(r.error); if (box) box.innerHTML = ''; return; }
  v.explain = r; renderExplain();
}
function renderExplain() {
  const box = $('explainBox'); if (!box || !viewing) return;
  const ex = viewing.explain;
  if (!ex) { box.innerHTML = ''; return; }
  box.innerHTML = `<section class="glass panel" style="border-color:rgba(124,196,255,.45)"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><h3 style="margin:0">💡 What went wrong</h3>
      <small style="color:var(--muted)">${esc(ex.source)}</small><span style="margin-left:auto;display:flex;gap:6px"><button class="btn sm" data-action="copyreport">Copy failure report</button><button class="iconbtn" data-action="explainagain">Ask again</button></span></div>
    <div class="kv explain" style="margin-top:10px;grid-template-columns:60px 1fr;gap:8px 14px;font-size:14px"><dt>What</dt><dd>${esc(ex.what)}</dd>${ex.why ? `<dt>Why</dt><dd>${esc(ex.why)}</dd>` : ''}${ex.fix ? `<dt>Fix</dt><dd style="white-space:pre-wrap">${esc(ex.fix)}</dd>` : ''}</div></section>`;
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-action="explain"]')) explainRun(false);
  if (e.target.closest('[data-action="explainagain"]')) explainRun(true);
  if (e.target.closest('[data-action="claudeprompt"]') && viewing) {
    const t = await (await api(`/api/claude-prompt?id=${encodeURIComponent(viewing.id)}`)).text().catch(() => '');
    try { await navigator.clipboard.writeText(t); toast('Prompt copied - paste it into the Claude panel in VS Code (Ctrl+V)'); }
    catch { const w = window.open('', '_blank'); if (w) { w.document.write('<pre style="white-space:pre-wrap;font:13px monospace">' + esc(t) + '</pre>'); w.document.close(); } }
  }
  if (e.target.closest('[data-action="copyreport"]') && viewing) {
    const t = await (await api(`/api/explain/report?id=${encodeURIComponent(viewing.id)}`)).text().catch(() => '');
    try { await navigator.clipboard.writeText(t); toast('Failure report copied - paste it into Claude or a chat'); }
    catch { const w = window.open('', '_blank'); if (w) { w.document.write('<pre style="white-space:pre-wrap;font:13px monospace">' + esc(t) + '</pre>'); w.document.close(); } }
  }
});

/* ============================================================ left: test categories */
const CAT_ICONS = new Set(["affiliate", "purchase", "inspect", "funnel", "continue", "musd", "minr", "single", "optin", "basic", "split", "trial", "apps", "combo", "coupon", "maint", "check", "custom"]);
const CAT_COLORS = ['#7CC4FF', '#FFC247', '#3DDC97', '#FF8FB1', '#B28CFF', '#6EE7F9', '#FFA36B', '#9CF3CC', '#FF6B6B', '#C3D1FF', '#F9E07C', '#A3E635'];
/** Sidebar groups of the main suite (category ids from GROUPS). A category not listed here goes under "Other". */
// one colour per sidebar group: the header, the bar beside its tabs, the tab icons, the selected tab and the board title use it
const SIDE_GROUPS = [
  { id: 'build', title: 'Build & buy', color: '#5AA9FF', ids: ['basic', 'funnel', 'single', 'coupon', 'bump'] },
  { id: 'member', title: 'Membership', color: '#B28CFF', ids: ['musd', 'minr'] },
  { id: 'apps', title: 'Apps & affiliate', color: '#FFA36B', ids: ['apps', 'tickets', 'quizblog', 'affiliate'] },
  { id: 'checks', title: 'Checks (read-only)', color: '#3DDC97', ids: ['check', 'tracking', 'inspect'] },
  { id: 'tools', title: 'Tools', color: '#9AA6C1', ids: ['continue', 'maint'] },
  { id: 'mine', title: 'My tests', color: '#2DD4BF', ids: ['saved', 'custom'] },
];
const sideGroupOf = (id) => SIDE_GROUPS.find((sg) => sg.ids.includes(id));
document.addEventListener('click', (e) => {
  const h = e.target.closest('[data-side-grp]'); if (!h) return;
  const closed = new Set(pref('ff-side-closed', 'tools').split(',').filter(Boolean)), id = h.dataset.sideGrp;
  const nowOpen = h.getAttribute('aria-expanded') !== 'true';
  nowOpen ? closed.delete(id) : closed.add(id);
  setPref('ff-side-closed', [...closed].join(',') || '-'); // '-' = everything open (an empty value would bring the default back)
  h.setAttribute('aria-expanded', String(nowOpen)); h.parentElement.classList.toggle('open', nowOpen);
  const body = h.nextElementSibling; if (body) body.hidden = !nowOpen;
});
function renderSideCats() {
  const box = document.getElementById('sideCats'); if (!box) return;
  // every count comes from the listed flows themselves (package.json scripts + flows.json), never a fixed number
  const all = listed();
  const cats = GROUPS.map((g, i) => ({ g, i, n: all.filter((s) => g.test(s.name)).length })).filter((c) => c.n || c.g.id === 'fav');
  const btn = ({ g, i, n, color }, sub) => `<button class="cat" data-cat="${g.id}" aria-current="${view === 'run' && group === g.id}" title="${esc(g.intro || g.title)}">
    <span class="ico${CAT_ICONS.has(g.id) ? '' : ' dflt'}" style="--c:${color || CAT_COLORS[i % CAT_COLORS.length]}"></span><span class="lbl2">${esc(g.title)}${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="n">${n}</span></button>`;
  const trialG = GROUPS.find((g) => g.id === 'trial');
  const mainTotal = all.filter((s) => !isWlOnly(s.name) && !(trialG && trialG.test(s.name))).length;
  const fav = cats.filter((c) => c.g.id === 'fav'), wl = cats.filter((c) => c.g.id === 'wl'), main = cats.filter((c) => c.g.id !== 'fav' && c.g.id !== 'wl' && c.g.id !== 'trial'), trial = cats.filter((c) => c.g.id === 'trial');
  const wlHost = wlInfo && wlInfo.url ? wlInfo.url.replace(/^https?:\/\//, '') : 'client app not set';
  // the main suite in collapsible groups (open / closed is remembered; the group of the open category is always open)
  const closed = new Set(pref('ff-side-closed', 'tools').split(',').filter(Boolean));
  const grouped = SIDE_GROUPS.map((sg) => ({ ...sg, cats: main.filter((c) => sg.ids.includes(c.g.id)) }))
    .concat([{ id: 'other', title: 'Other', cats: main.filter((c) => !SIDE_GROUPS.some((sg) => sg.ids.includes(c.g.id))) }]).filter((sg) => sg.cats.length);
  const groupHtml = (sg) => {
    const active = view === 'run' && sg.cats.some((c) => c.g.id === group);
    const open = active || !closed.has(sg.id), n = sg.cats.reduce((t, c) => t + c.n, 0);
    return `<div class="cats-grp${open ? ' open' : ''}${active ? ' active' : ''}" style="--g:${sg.color || '#9AA6C1'}"><button class="cats-grp-h" type="button" data-side-grp="${sg.id}" aria-expanded="${open}" title="${open ? 'Hide' : 'Show'} ${esc(sg.title)}">
      <span class="chev" aria-hidden="true">▸</span><span>${esc(sg.title)}</span><b>${n}</b></button>
      <div class="cats-grp-b"${open ? '' : ' hidden'}>${sg.cats.map((c) => btn({ ...c, color: sg.color })).join('')}</div></div>`;
  };
  box.innerHTML = fav.map((c) => btn(c)).join('')
    + `<div class="cats-sec"><span>Main suite</span><b title="Flows in the main suite">${mainTotal}</b></div>` + grouped.map(groupHtml).join('')
    + (trial.length ? `<div class="cats-sec"><span>Free trial</span><b title="Flows in the Free trial module">${trial[0].n}</b></div>` + trial.map((c) => btn({ ...c, g: { ...c.g, title: 'Free trial plans' } }, 'every plan, monthly + yearly')).join('') : '')
    + (wl.length ? `<div class="cats-sec wl"><span>White label</span><b title="Flows in the White label module">${wl[0].n}</b></div>` + wl.map((c) => btn({ ...c, g: { ...c.g, title: 'Client app' } }, wlHost)).join('') : '');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.cat'); if (!b) return;
  const q = document.getElementById('search'); if (q) q.value = '';
  showBoard(b.dataset.cat); renderSideCats();
});

/* ============================================================ run bar (every page): what is running + the queue */
// Redrawn only when something changes (run started / step / finished / queue changed / page changed) - not on a timer.
function renderRunBar() {
  const bar = document.getElementById('runBar'); if (!bar) return;
  if (!running && !queueItems.length) { bar.hidden = true; return; }
  const s = (running && running.summary) || {}, st = (s.steps || []).filter((x) => x.state === 'running').pop() || (s.steps || []).slice(-1)[0];
  const now = running
    ? `<div class="rb-row"><span class="pulse"></span><div class="grow"><b>Running: ${esc(meta(running.script).t)}</b> <small>${st ? `· step ${st.n}/${st.total} ${esc(st.title)}` : ''}${s.manual ? ' · ✋ waiting for you' : ''}</small></div>
        <button class="btn sm go" type="button" data-watch="${esc(running.id)}">Watch</button></div>`
    : '';
  const queue = queueItems.length
    ? `<div class="rq"><span class="rq-h">${running ? 'Then' : 'Queued'}</span>${queueItems.map((x, i) => `<span class="rqi"><b>${i + 1}.</b> ${esc(x.label)}${x.detail ? ` <small>${esc(x.detail)}</small>` : ''}
        <button type="button" data-qmove="${i}" data-to="${i - 1}" ${i ? '' : 'disabled'} title="Run earlier" aria-label="Move ${esc(x.label)} up">↑</button><button type="button" data-qmove="${i}" data-to="${i + 1}" ${i < queueItems.length - 1 ? '' : 'disabled'} title="Run later" aria-label="Move ${esc(x.label)} down">↓</button><button type="button" data-qdel="${i}" title="Remove from the queue" aria-label="Remove ${esc(x.label)} from the queue">✕</button></span>`).join('')}
        <button class="btn sm" type="button" data-qclear>Clear queue</button></div>`
    : '';
  // a focused button keeps its focus across a redraw (keyboard users)
  const focused = document.activeElement && bar.contains(document.activeElement) ? [...bar.querySelectorAll('button')].indexOf(document.activeElement) : -1;
  bar.innerHTML = now + queue;
  bar.classList.toggle('has-queue', !!queueItems.length);
  bar.hidden = false;
  if (focused >= 0) { const b = bar.querySelectorAll('button')[focused]; if (b) b.focus(); }
  positionRunBar();
}
function positionRunBar() { const bar = $('runBar'), top = $('top'); if (bar && top && !bar.hidden) bar.style.top = (top.getBoundingClientRect().bottom + 6) + 'px'; }
addEventListener('resize', positionRunBar);
document.addEventListener('click', async (e) => {
  const w = e.target.closest('[data-watch]'); if (w) { setView('run'); openRun(w.dataset.watch); return; }
  const mv = e.target.closest('[data-qmove]');
  const del = e.target.closest('[data-qdel]');
  const clr = e.target.closest('[data-qclear]');
  if (!mv && !del && !clr) return;
  const r = mv ? await api('/api/queue/move', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ i: +mv.dataset.qmove, to: +mv.dataset.to }) }).catch(() => null)
    : await api(del ? `/api/queue?i=${encodeURIComponent(del.dataset.qdel)}` : '/api/queue', { method: 'DELETE' }).catch(() => null);
  if (r && r.ok) { queueItems = (await r.json()).items || []; syncQuick(); renderRunBar(); } else toast('Could not change the queue');
});

/* ============================================================ first-time tour */
const TOUR = [
  ['#sideCats', 'Main suite and White label', 'Main suite: every flow, by category. White label: the few essential flows, run on the client\'s white-label app - its results are kept apart. Click a category to see its flows.'],
  ['.topnav .navrow', 'Menu', 'Five sections: Run (flows, overview, scripts, schedules), Results (runs, reports), Bugs, Team (your shift report, team dashboard) and Settings. The pages of a section show as tabs next to it.'],
  ['#qSummary', 'Run options', 'Browser, Headed / Headless, tests at the same time and the profile (User / Test account / White label) - click to change. Every run uses them; a run panel can change them for that run only.'],
  ['.navitem[data-view="settings"]', 'Start in Settings', 'First: open Settings -> "My details" and put in YOUR login and test email (each team member has their own). Then "Product setup" for webhook URLs, and "White label" for the client app.'],
  ['#newBugTop', 'Report a bug', 'Found a problem? This opens a bug in the team format (summary, issue, links, video URL) - pre-filled from the run you are looking at.'],
];
function startTour(force) {
  if (!force && pref('ff-toured', '') === '1') return;
  let i = 0;
  const ov = document.createElement('div'); ov.className = 'tour'; document.body.appendChild(ov);
  const show = () => {
    const [sel, title, text] = TOUR[i]; const el = document.querySelector(sel.split(',')[0]) || document.querySelector((sel.split(',')[1] || sel).trim());
    const r = el ? el.getBoundingClientRect() : { left: innerWidth / 2 - 150, top: innerHeight / 2 - 60, width: 300, height: 120, bottom: innerHeight / 2 + 60, right: innerWidth / 2 + 150 };
    const below = r.bottom + 190 < innerHeight, beside = r.height > 260 && r.right + 370 < innerWidth;
    ov.innerHTML = `<div class="tour-hole" style="left:${r.left - 6}px;top:${r.top - 6}px;width:${r.width + 12}px;height:${Math.min(r.height, innerHeight - 40) + 12}px"></div>
      <div class="tour-card glass" style="left:${beside ? r.right + 18 : Math.min(Math.max(12, r.left), innerWidth - 360)}px;top:${beside ? Math.max(12, r.top + 20) : below ? r.bottom + 14 : Math.max(12, r.top - 190)}px">
        <small>Tip ${i + 1} of ${TOUR.length}</small><b>${esc(title)}</b><p>${esc(text)}</p>
        <div class="frow2"><button class="btn sm" data-t="skip">Skip</button><span style="flex:1"></span>${i ? '<button class="btn sm" data-t="back">Back</button>' : ''}<button class="btn sm go" data-t="next">${i === TOUR.length - 1 ? 'Done' : 'Next'}</button></div></div>`;
  };
  const end = () => { ov.remove(); setPref('ff-toured', '1'); };
  ov.onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; const t = b.dataset.t;
    if (t === 'skip') return end(); if (t === 'back') { i = Math.max(0, i - 1); return show(); }
    if (i === TOUR.length - 1) { end(); setView('settings'); toast('Start here: "My details" - your login and test email'); return; } i++; show(); };
  show();
}

/* ============================================================ timer */
function startTick() { stopTick(); tick = setInterval(() => { const dt = $('dTime'); if (dt && running && dashRun && dashRun.id === running.id) dt.textContent = dur(Math.round((Date.now() - running.started) / 1000)); const e = $('elapsed'); if (e && running && viewing === running) e.textContent = dur(Math.round((Date.now() - running.started) / 1000)); }, 1000); }
function stopTick() { clearInterval(tick); }
boot().then(() => { loadBugs(); setTimeout(() => startTour(false), 1500); syncQuick(); const h = location.hash.slice(1); const rm = h.match(/^run=([\w-]+)$/); setView(rm ? 'run' : VIEWS[h] ? h : 'run'); if (rm && typeof openRun === 'function') setTimeout(() => openRun(rm[1]), 600); });

/* ============================================================ empty states: their "next step" buttons */
document.addEventListener('click', (e) => { const b = e.target.closest('[data-goto-view]'); if (b) setView(b.dataset.gotoView); });
