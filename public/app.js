// Pixel Commons — client
(() => {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200); };
  const ago = t => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`; };

  // Player identity (anonymous, stored locally)
  let player = localStorage.getItem('pc-player');
  if (!player) { player = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-zA-Z0-9-]/g, ''); localStorage.setItem('pc-player', player); }
  $('#name').value = localStorage.getItem('pc-name') || '';
  $('#name').oninput = e => localStorage.setItem('pc-name', e.target.value);
  const api = (u, opt = {}) => fetch(u, { ...opt, headers: { 'Content-Type': 'application/json', 'X-Player': player, ...(opt.headers || {}) } });

  // State
  let W, H, PALETTE, RGB, COOLDOWN;
  let board, image, off, octx;
  const view = $('#view'), ctx = view.getContext('2d');
  const cam = { x: 0, y: 0, z: 6 };
  let selected = null, hover = null, color = 0, nextAt = 0, heat = null, heatOn = false, dirty = true;
  const flashes = [];

  function setPixel(x, y, c, buf = board, img = image) {
    const i = y * W + x; buf[i] = c;
    const o = i * 4, [r, g, b] = RGB[c]; img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
  }
  function blit(buf = board, img = image) {
    for (let i = 0; i < W * H; i++) { const [r, g, b] = RGB[buf[i]], o = i * 4; img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255; }
    octx.putImageData(img, 0, 0); dirty = true;
  }

  async function init() {
    const cfg = await (await fetch('/api/config')).json();
    W = cfg.width; H = cfg.height; PALETTE = cfg.palette; COOLDOWN = cfg.cooldownMs;
    RGB = PALETTE.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
    off = document.createElement('canvas'); off.width = W; off.height = H; octx = off.getContext('2d');
    image = octx.createImageData(W, H);
    board = new Uint8Array(await (await fetch('/api/board')).arrayBuffer());
    blit();
    buildPalette(); resize(); fit(); connect(); refreshSide(); setInterval(refreshSide, 10000);
    const me = await (await api('/api/me')).json();
    if (me.cooldownRemainingMs) nextAt = Date.now() + me.cooldownRemainingMs;
    requestAnimationFrame(frame);
  }

  function buildPalette() {
    $('#palette').innerHTML = PALETTE.map((c, i) => `<div class="sw ${i === color ? 'on' : ''}" data-i="${i}" style="background:${c}" title="${c}"></div>`).join('');
    $$('.sw').forEach(s => s.onclick = () => { color = Number(s.dataset.i); $$('.sw').forEach(x => x.classList.toggle('on', x === s)); dirty = true; });
  }

  // ---------- Camera ----------
  function resize() { const d = devicePixelRatio || 1; view.width = innerWidth * d; view.height = innerHeight * d; dirty = true; }
  addEventListener('resize', resize);
  function fit() { const d = devicePixelRatio || 1; cam.z = Math.max(1, Math.floor(Math.min(view.width / W, view.height / H) * 0.8)); cam.x = W / 2; cam.y = H / 2; dirty = true; void d; }
  const toWorld = (sx, sy) => { const d = devicePixelRatio || 1; return { x: (sx * d - view.width / 2) / cam.z + cam.x, y: (sy * d - view.height / 2) / cam.z + cam.y }; };
  const clampCam = () => { cam.x = Math.min(W, Math.max(0, cam.x)); cam.y = Math.min(H, Math.max(0, cam.y)); };
  function zoomAt(sx, sy, factor) {
    const before = toWorld(sx, sy);
    cam.z = Math.min(64, Math.max(1, cam.z * factor));
    const after = toWorld(sx, sy);
    cam.x += before.x - after.x; cam.y += before.y - after.y; clampCam(); dirty = true;
  }
  view.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });

  let drag = null;
  view.addEventListener('pointerdown', e => { view.setPointerCapture(e.pointerId); drag = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y, moved: false }; });
  view.addEventListener('pointermove', e => {
    const w = toWorld(e.clientX, e.clientY), px = Math.floor(w.x), py = Math.floor(w.y);
    const inside = px >= 0 && py >= 0 && px < W && py < H;
    if (!hover || hover.x !== px || hover.y !== py) { hover = inside ? { x: px, y: py } : null; dirty = true; if (inside) $('#coords').textContent = `(${px}, ${py})`; }
    if (drag) {
      const d = devicePixelRatio || 1, dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; view.classList.add('grab'); }
      if (drag.moved) { cam.x = drag.cx - dx * d / cam.z; cam.y = drag.cy - dy * d / cam.z; clampCam(); dirty = true; }
    }
  });
  view.addEventListener('pointerup', e => {
    view.classList.remove('grab');
    if (drag && !drag.moved && !lapse.active) {
      const w = toWorld(e.clientX, e.clientY), x = Math.floor(w.x), y = Math.floor(w.y);
      if (x >= 0 && y >= 0 && x < W && y < H) select(x, y);
    }
    drag = null;
  });

  async function select(x, y) {
    selected = { x, y }; dirty = true;
    const r = await (await fetch(`/api/pixel/${x}/${y}`)).json();
    if (!selected || selected.x !== x || selected.y !== y) return;
    $('#info').classList.remove('hidden');
    $('#info').innerHTML = `<b>(${x}, ${y})</b><div style="margin-top:6px"><span class="sw2" style="background:${r.hex}"></span>${r.hex}</div>
      <small>${r.placedBy ? `Placed by <b>${esc(r.placedBy)}</b> · ${ago(r.placedAt)}` : 'Untouched pixel'} · ${r.edits} edit${r.edits === 1 ? '' : 's'}</small>`;
  }

  // ---------- Placing ----------
  async function place() {
    if (!selected) return toast('Click a pixel on the canvas first');
    if (Date.now() < nextAt) return;
    const { x, y } = selected, prev = board[y * W + x];
    setPixel(x, y, color); octx.putImageData(image, 0, 0, x, y, 1, 1); dirty = true;
    const r = await api('/api/pixel', { method: 'POST', body: JSON.stringify({ x, y, color, name: $('#name').value }) });
    const d = await r.json();
    if (r.ok) { nextAt = Date.now() + d.cooldownMs; flashes.push({ x, y, t: performance.now() }); blip(); select(x, y); clearTimeout(place._r); place._r = setTimeout(refreshSide, 800); }
    else { setPixel(x, y, prev); octx.putImageData(image, 0, 0, x, y, 1, 1); if (r.status === 429) nextAt = Date.now() + d.retryAfterMs; toast(d.error); }
  }
  $('#btn-place').onclick = place;

  function updatePlaceButton() {
    const left = nextAt - Date.now(), btn = $('#btn-place');
    if (left > 0) { btn.disabled = true; $('#place-label').textContent = `Wait ${Math.ceil(left / 1000)}s`; $('#ring').style.strokeDashoffset = String(94.2 * (1 - left / COOLDOWN)); }
    else { btn.disabled = false; $('#place-label').textContent = selected ? `Place at (${selected.x}, ${selected.y})` : 'Place pixel'; }
  }

  let actx;
  function blip() { try { actx = actx || new AudioContext(); const o = actx.createOscillator(), g = actx.createGain(); o.type = 'square'; o.frequency.setValueAtTime(660, actx.currentTime); o.frequency.exponentialRampToValueAtTime(1320, actx.currentTime + 0.08); g.gain.setValueAtTime(0.05, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.15); o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.15); } catch (_) {} }

  // ---------- Keyboard ----------
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); lapse.active ? togglePlay() : place(); }
    if (/^[1-9]$/.test(e.key)) $$('.sw')[Number(e.key) - 1]?.click();
    if (e.key === 'h') $('#btn-heat').click();
    if (e.key === 't') $('#btn-lapse').click();
    if (e.key === 'f') fit();
    if (e.key === 'Escape') { selected = null; $('#info').classList.add('hidden'); dirty = true; }
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (mv && selected) { e.preventDefault(); select(Math.min(W - 1, Math.max(0, selected.x + mv[0])), Math.min(H - 1, Math.max(0, selected.y + mv[1]))); }
  });

  // ---------- Live updates (SSE) ----------
  function connect() {
    const es = new EventSource('/api/events');
    es.addEventListener('hello', e => $('#online').textContent = JSON.parse(e.data).online);
    es.addEventListener('online', e => $('#online').textContent = JSON.parse(e.data).online);
    es.addEventListener('pixel', e => {
      const p = JSON.parse(e.data);
      if (!lapse.active) { setPixel(p.x, p.y, p.color); octx.putImageData(image, 0, 0, p.x, p.y, 1, 1); flashes.push({ x: p.x, y: p.y, t: performance.now() }); dirty = true; }
      else lapse.pending.push(p);
      const li = document.createElement('li');
      li.innerHTML = `<i style="background:${PALETTE[p.color]}"></i><span>${esc(p.name)} → (${p.x}, ${p.y})</span><small>now</small>`;
      $('#feed').prepend(li); while ($('#feed').children.length > 9) $('#feed').lastChild.remove();
    });
    es.onerror = () => { $('#online').textContent = '…'; };
  }

  async function refreshSide() {
    const [lb, st] = await Promise.all([fetch('/api/leaderboard').then(r => r.json()), fetch('/api/stats').then(r => r.json())]);
    $('#leaders').innerHTML = lb.leaderboard.slice(0, 8).map(r => `<li>${esc(r.name)} <span>${r.placed} · ${r.surviving} alive</span></li>`).join('') || '<p style="color:var(--muted);font-size:13px">No artists yet — be the first!</p>';
    $('#stats').innerHTML = `<div><b>${st.totalPlaced}</b>pixels placed</div><div><b>${st.players}</b>artists</div><div><b>${st.lastHour}</b>last hour</div><div><b>${W}×${H}</b>canvas</div>`;
    const tot = W * H;
    $('#usage').innerHTML = st.colorUsage.filter(c => c.pixels).map(c => `<i title="${c.color}: ${c.pixels}" style="background:${c.color};width:${c.pixels / tot * 100}%"></i>`).join('');
  }

  // ---------- Heatmap ----------
  $('#btn-heat').onclick = async () => {
    heatOn = !heatOn; $('#btn-heat').classList.toggle('on', heatOn);
    if (heatOn) {
      const h = await (await fetch('/api/heatmap')).json(), bytes = Uint8Array.from(atob(h.data), c => c.charCodeAt(0));
      heat = document.createElement('canvas'); heat.width = W; heat.height = H;
      const hc = heat.getContext('2d'), img = hc.createImageData(W, H);
      for (let i = 0; i < W * H; i++) { const v = bytes[i] / 255, o = i * 4; img.data[o] = 255 * Math.min(1, v * 2); img.data[o + 1] = 255 * Math.max(0, v * 2 - 1); img.data[o + 2] = 40; img.data[o + 3] = v ? 90 + 165 * v : 0; }
      hc.putImageData(img, 0, 0);
      toast(`Heatmap: hottest pixel edited ${h.max}×`);
    }
    dirty = true;
  };

  // ---------- Timelapse ----------
  const lapse = { active: false, playing: false, events: [], initial: null, buf: null, img: null, pos: 0, pending: [] };
  $('#btn-lapse').onclick = async () => {
    if (lapse.active) return exitLapse();
    const h = await (await fetch('/api/history')).json();
    lapse.initial = Uint8Array.from(atob(h.initial), c => c.charCodeAt(0));
    lapse.events = h.events; lapse.buf = lapse.initial.slice(); lapse.img = octx.createImageData(W, H);
    lapse.active = true; lapse.pos = 0; lapse.pending = [];
    blit(lapse.buf, lapse.img);
    $('#lp-range').max = lapse.events.length; $('#lp-range').value = 0;
    $('#placer').classList.add('hidden'); $('#lapse').classList.remove('hidden'); $('#btn-lapse').classList.add('on');
    lapseLabel(); if (lapse.events.length) togglePlay(); else toast('No history yet — place some pixels!');
  };
  function seekLapse(target) {
    if (target < lapse.pos) { lapse.buf = lapse.initial.slice(); lapse.pos = 0; }
    for (; lapse.pos < target; lapse.pos++) { const [x, y, c] = lapse.events[lapse.pos]; lapse.buf[y * W + x] = c; }
    blit(lapse.buf, lapse.img); lapseLabel();
  }
  function lapseLabel() {
    const e = lapse.events[lapse.pos - 1];
    $('#lp-label').textContent = `${lapse.pos} / ${lapse.events.length}` + (e ? ` · ${new Date(e[3]).toLocaleDateString()}` : '');
    $('#lp-range').value = lapse.pos;
  }
  function togglePlay() { lapse.playing = !lapse.playing; if (lapse.pos >= lapse.events.length) seekLapse(0); $('#lp-play').textContent = lapse.playing ? '❚❚' : '▶'; }
  function exitLapse() {
    lapse.active = false; lapse.playing = false;
    for (const p of lapse.pending) setPixel(p.x, p.y, p.color);
    blit();
    $('#placer').classList.remove('hidden'); $('#lapse').classList.add('hidden'); $('#btn-lapse').classList.remove('on');
  }
  $('#lp-play').onclick = togglePlay; $('#lp-exit').onclick = exitLapse;
  $('#lp-range').oninput = e => { lapse.playing = false; $('#lp-play').textContent = '▶'; seekLapse(Number(e.target.value)); };

  // ---------- Panel & minimap ----------
  $('#btn-panel').onclick = () => $('#panel').classList.toggle('closed');
  $('#mini').onclick = e => { const r = e.target.getBoundingClientRect(); cam.x = (e.clientX - r.left) / r.width * W; cam.y = (e.clientY - r.top) / r.height * H; dirty = true; };

  // ---------- Render loop ----------
  let lastMini = 0;
  function frame(t) {
    if (lapse.active && lapse.playing) {
      const speed = Number($('#lp-speed').value), step = Math.max(1, Math.round(speed * Math.max(1, lapse.events.length / 2000)));
      seekLapse(Math.min(lapse.events.length, lapse.pos + step));
      if (lapse.pos >= lapse.events.length) { lapse.playing = false; $('#lp-play').textContent = '▶'; }
    }
    const animating = flashes.length > 0;
    if (dirty || animating) draw(t);
    if (t - lastMini > 500) { drawMini(); lastMini = t; }
    updatePlaceButton();
    requestAnimationFrame(frame);
  }

  function draw(t) {
    dirty = false;
    const z = cam.z, ox = Math.round(view.width / 2 - cam.x * z), oy = Math.round(view.height / 2 - cam.y * z);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, view.width, view.height);
    ctx.save();
    ctx.shadowColor = '#000a'; ctx.shadowBlur = 40; ctx.fillStyle = '#fff'; ctx.fillRect(ox, oy, W * z, H * z); ctx.restore();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, ox, oy, W * z, H * z);
    if (heatOn && heat && !lapse.active) { ctx.globalAlpha = 0.85; ctx.drawImage(heat, ox, oy, W * z, H * z); ctx.globalAlpha = 1; }
    if (z >= 12) { // pixel grid when zoomed in
      ctx.strokeStyle = '#00000014'; ctx.lineWidth = 1; ctx.beginPath();
      const x0 = Math.max(0, Math.floor(-ox / z)), x1 = Math.min(W, Math.ceil((view.width - ox) / z)), y0 = Math.max(0, Math.floor(-oy / z)), y1 = Math.min(H, Math.ceil((view.height - oy) / z));
      for (let x = x0; x <= x1; x++) { ctx.moveTo(ox + x * z + 0.5, oy + y0 * z); ctx.lineTo(ox + x * z + 0.5, oy + y1 * z); }
      for (let y = y0; y <= y1; y++) { ctx.moveTo(ox + x0 * z, oy + y * z + 0.5); ctx.lineTo(ox + x1 * z, oy + y * z + 0.5); }
      ctx.stroke();
    }
    // flashes for fresh pixels
    const now = performance.now();
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i], k = (now - f.t) / 700;
      if (k >= 1) { flashes.splice(i, 1); continue; }
      ctx.strokeStyle = `rgba(255,255,255,${1 - k})`; ctx.lineWidth = Math.max(2, z * 0.15);
      const g = z * (0.5 + k * 1.5); ctx.strokeRect(ox + (f.x + 0.5) * z - g, oy + (f.y + 0.5) * z - g, g * 2, g * 2);
    }
    if (hover && !lapse.active && !drag?.moved) { ctx.fillStyle = PALETTE[color] + 'aa'; ctx.fillRect(ox + hover.x * z, oy + hover.y * z, z, z); }
    if (selected && !lapse.active) { // reticle
      const s = Math.max(z, 8), x = ox + selected.x * z - (s - z) / 2, y = oy + selected.y * z - (s - z) / 2, c = s * 0.3;
      ctx.lineWidth = Math.max(2, z * 0.12); ctx.strokeStyle = '#000'; ctx.beginPath();
      [[x, y, 1, 1], [x + s, y, -1, 1], [x, y + s, 1, -1], [x + s, y + s, -1, -1]].forEach(([px, py, dx, dy]) => { ctx.moveTo(px + dx * c, py); ctx.lineTo(px, py); ctx.lineTo(px, py + dy * c); });
      ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, z * 0.05); ctx.stroke();
    }
    void t;
  }

  function drawMini() {
    const m = $('#mini'), c = m.getContext('2d');
    c.imageSmoothingEnabled = false; c.drawImage(off, 0, 0, m.width, m.height);
    const z = cam.z, vw = view.width / z, vh = view.height / z;
    c.strokeStyle = '#ff4500'; c.lineWidth = 2;
    c.strokeRect((cam.x - vw / 2) / W * m.width, (cam.y - vh / 2) / H * m.height, vw / W * m.width, vh / H * m.height);
  }

  init().catch(err => { console.error(err); toast('Could not load the canvas'); });
})();
