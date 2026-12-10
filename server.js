const express = require('express');
const path = require('path');
const PALETTE = require('./src/palette');
const { encodeIndexedPNG } = require('./src/png');
const { createStore } = require('./src/store');
const { seed } = require('./src/seed');

const clean = (s, max) => (typeof s === 'string' ? s.replace(/[<>"'`]/g, '').trim().slice(0, max) : '');

function createApp({ dataFile, width = 128, height = 128, cooldownMs = 5000, maxEvents = 200000, now = () => Date.now(), heartbeatMs = 25000 } = {}) {
  const W = width, H = height;
  const st = createStore(dataFile, W, H, maxEvents);
  if (st.fresh) { seed((x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H) st.pixels[y * W + x] = c; }, W, H); st.initial = st.pixels.slice(); }
  const playerIndex = new Map(st.players.map((p, i) => [p.id, i]));
  const lastPlace = new Map();
  const clients = new Set();
  const app = express();
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const broadcast = (event, data) => { const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg); };
  const onlineCount = () => clients.size;
  const playerId = req => { const id = String(req.get('x-player') || ''); return /^[a-zA-Z0-9_-]{8,64}$/.test(id) ? id : null; };

  app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'pixel-commons-place', online: onlineCount(), events: st.events.length }));
  app.get('/api/config', (req, res) => res.json({ width: W, height: H, palette: PALETTE, cooldownMs }));

  // Raw board: one byte per pixel (palette index), row-major. Compact and fast for the client.
  app.get('/api/board', (req, res) => res.type('application/octet-stream').set('Cache-Control', 'no-store').send(Buffer.from(st.pixels)));
  app.get('/api/board.png', (req, res) => {
    const scale = Math.min(16, Math.max(1, parseInt(req.query.scale, 10) || 4));
    res.type('image/png').set('Content-Disposition', `inline; filename="pixel-commons-${new Date(now()).toISOString().slice(0, 10)}.png"`).send(encodeIndexedPNG(st.pixels, W, H, PALETTE, scale));
  });

  app.get('/api/me', (req, res) => {
    const id = playerId(req); if (!id) return res.status(400).json({ error: 'X-Player header required' });
    const idx = playerIndex.get(id), p = idx !== undefined ? st.players[idx] : null;
    const wait = Math.max(0, (lastPlace.get(id) || 0) + cooldownMs - now());
    res.json({ name: p?.name || null, placed: p?.placed || 0, cooldownRemainingMs: wait });
  });

  app.post('/api/pixel', (req, res) => {
    const id = playerId(req); if (!id) return res.status(400).json({ error: 'X-Player header required' });
    const { x, y, color } = req.body || {};
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H) return res.status(400).json({ error: 'x/y out of bounds' });
    if (!Number.isInteger(color) || color < 0 || color >= PALETTE.length) return res.status(400).json({ error: 'invalid color' });
    const t = now(), wait = (lastPlace.get(id) || 0) + cooldownMs - t;
    if (wait > 0) return res.status(429).set('Retry-After', String(Math.ceil(wait / 1000))).json({ error: 'Cooldown active', retryAfterMs: wait });
    let idx = playerIndex.get(id);
    const name = clean(req.body.name, 20) || 'Anonymous';
    if (idx === undefined) { idx = st.players.length; st.players.push({ id, name, placed: 0, first: t }); playerIndex.set(id, idx); }
    const p = st.players[idx]; p.name = name; p.placed++; p.last = t;
    const i = y * W + x;
    st.pixels[i] = color; st.owners[i] = idx; st.times[i] = t; st.counts[i]++;
    st.events.push([x, y, color, t, idx]); st.trim();
    lastPlace.set(id, t); st.save();
    broadcast('pixel', { x, y, color, name, t });
    res.status(201).json({ x, y, color, cooldownMs, nextAt: t + cooldownMs, placed: p.placed });
  });

  app.get('/api/pixel/:x/:y', (req, res) => {
    const x = Number(req.params.x), y = Number(req.params.y);
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H) return res.status(400).json({ error: 'x/y out of bounds' });
    const i = y * W + x, o = st.owners[i];
    res.json({ x, y, color: st.pixels[i], hex: PALETTE[st.pixels[i]], placedBy: o >= 0 ? st.players[o]?.name : null, placedAt: o >= 0 ? st.times[i] : null, edits: st.counts[i] });
  });

  // Live updates via Server-Sent Events.
  app.get('/api/events', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ online: onlineCount() + 1 })}\n\n`);
    clients.add(res);
    broadcast('online', { online: onlineCount() });
    const hb = setInterval(() => res.write(': ping\n\n'), heartbeatMs);
    req.on('close', () => { clearInterval(hb); clients.delete(res); broadcast('online', { online: onlineCount() }); });
  });

  // Timelapse: initial snapshot + event stream. Compact arrays [x,y,color,t].
  app.get('/api/history', (req, res) => {
    const step = Math.max(1, Math.ceil(st.events.length / 100000));
    res.json({ width: W, height: H, initial: Buffer.from(st.initial).toString('base64'), events: st.events.map(e => [e[0], e[1], e[2], e[3]]), sampled: step > 1 });
  });

  app.get('/api/heatmap', (req, res) => {
    let max = 0; for (const c of st.counts) if (c > max) max = c;
    const bytes = Buffer.alloc(W * H);
    for (let i = 0; i < W * H; i++) bytes[i] = max ? Math.round(Math.sqrt(st.counts[i] / max) * 255) : 0;
    res.json({ max, data: bytes.toString('base64') });
  });

  app.get('/api/leaderboard', (req, res) => {
    const owned = new Map();
    for (const o of st.owners) if (o >= 0) owned.set(o, (owned.get(o) || 0) + 1);
    const rows = st.players.map((p, i) => ({ name: p.name, placed: p.placed, surviving: owned.get(i) || 0 })).sort((a, b) => b.placed - a.placed || b.surviving - a.surviving);
    res.json({ leaderboard: rows.slice(0, 20) });
  });

  app.get('/api/stats', (req, res) => {
    const usage = new Array(PALETTE.length).fill(0);
    for (const c of st.pixels) usage[c]++;
    const since = now() - 3600e3;
    let lastHour = 0; for (let k = st.events.length - 1; k >= 0 && st.events[k][3] >= since; k--) lastHour++;
    res.json({ totalPlaced: st.events.length, players: st.players.length, online: onlineCount(), lastHour, colorUsage: usage.map((n, i) => ({ color: PALETTE[i], index: i, pixels: n })).sort((a, b) => b.pixels - a.pixels) });
  });

  app.locals.shutdown = () => { for (const c of clients) c.end(); clients.clear(); };
  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  createApp({
    dataFile: process.env.DATA_FILE || path.join(__dirname, 'data', 'canvas.json'),
    width: Number(process.env.CANVAS_WIDTH) || 128,
    height: Number(process.env.CANVAS_HEIGHT) || 128,
    cooldownMs: Number(process.env.COOLDOWN_MS ?? 5000)
  }).listen(PORT, () => console.log(`Pixel Commons running at http://localhost:${PORT}`));
}
module.exports = { createApp };
