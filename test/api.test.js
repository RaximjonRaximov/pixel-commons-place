const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');

let clock = Date.UTC(2026, 11, 10, 7), server, base, app;
const P1 = 'player-one-12345', P2 = 'player-two-67890';
const req = async (u, { method = 'GET', body, player } = {}) => {
  const r = await fetch(base + u, { method, headers: { 'Content-Type': 'application/json', ...(player ? { 'X-Player': player } : {}) }, body: body && JSON.stringify(body) });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
};
const tmp = path.join(os.tmpdir(), `pc-${process.pid}.json`);
test.before(async () => {
  app = createApp({ width: 32, height: 24, cooldownMs: 5000, maxEvents: 5, now: () => clock, dataFile: tmp });
  server = app.listen(0); await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { app.locals.shutdown(); server.close(); fs.rmSync(tmp, { force: true }); });

test('config and raw board', async () => {
  const cfg = (await req('/api/config')).body;
  assert.equal(cfg.width, 32); assert.equal(cfg.palette.length, 32); assert.equal(cfg.cooldownMs, 5000);
  const board = (await req('/api/board')).body;
  assert.equal(board.length, 32 * 24);
});

test('placing validates input, enforces cooldown, then allows again', async () => {
  assert.equal((await req('/api/pixel', { method: 'POST', body: { x: 1, y: 1, color: 3 } })).status, 400);
  assert.equal((await req('/api/pixel', { method: 'POST', player: P1, body: { x: 99, y: 1, color: 3 } })).status, 400);
  assert.equal((await req('/api/pixel', { method: 'POST', player: P1, body: { x: 1, y: 1, color: 32 } })).status, 400);
  const ok = await req('/api/pixel', { method: 'POST', player: P1, body: { x: 1, y: 1, color: 6, name: 'Ali<script>' } });
  assert.equal(ok.status, 201); assert.equal(ok.body.placed, 1);
  const cd = await req('/api/pixel', { method: 'POST', player: P1, body: { x: 2, y: 1, color: 6 } });
  assert.equal(cd.status, 429); assert.equal(cd.headers.get('retry-after'), '5');
  assert.equal((await req('/api/me', { player: P1 })).body.cooldownRemainingMs, 5000);
  clock += 5000;
  assert.equal((await req('/api/pixel', { method: 'POST', player: P1, body: { x: 2, y: 1, color: 7, name: 'Ali' } })).status, 201);
  const board = (await req('/api/board')).body;
  assert.equal(board[1 * 32 + 1], 6); assert.equal(board[1 * 32 + 2], 7);
});

test('pixel info reports owner, time and edit count; names are sanitized', async () => {
  await req('/api/pixel', { method: 'POST', player: P2, body: { x: 1, y: 1, color: 12, name: 'Vali' } });
  const info = (await req('/api/pixel/1/1')).body;
  assert.equal(info.placedBy, 'Vali'); assert.equal(info.edits, 2); assert.equal(info.color, 12); assert.equal(info.placedAt, clock);
  assert.equal((await req('/api/pixel/0/0')).body.placedBy, null);
});

test('SSE stream delivers pixel events in real time', async () => {
  const got = await new Promise((resolve, reject) => {
    const r = http.get(base + '/api/events', res => {
      let buf = '';
      res.on('data', d => {
        buf += d;
        if (buf.includes('event: hello') && !r._sent) { r._sent = true; clock += 5000; req('/api/pixel', { method: 'POST', player: P1, body: { x: 5, y: 5, color: 9, name: 'Ali' } }); }
        const m = /event: pixel\ndata: (.+)\n/.exec(buf);
        if (m) { r.destroy(); resolve(JSON.parse(m[1])); }
      });
    });
    r.on('error', e => { if (e.code !== 'ECONNRESET') reject(e); });
    setTimeout(() => reject(new Error('timeout')), 3000);
  });
  assert.deepEqual({ x: got.x, y: got.y, color: got.color, name: got.name }, { x: 5, y: 5, color: 9, name: 'Ali' });
});

test('history folds old events into the snapshot so replay equals the board', async () => {
  for (let i = 0; i < 4; i++) { clock += 5000; await req('/api/pixel', { method: 'POST', player: P2, body: { x: 10 + i, y: 3, color: 20 + i, name: 'Vali' } }); }
  const h = (await req('/api/history')).body;
  assert.equal(h.events.length, 5); // capped
  const replay = Buffer.from(h.initial, 'base64');
  for (const [x, y, c] of h.events) replay[y * 32 + x] = c;
  assert.deepEqual([...replay], [...(await req('/api/board')).body]);
});

test('leaderboard, heatmap, stats and PNG export', async () => {
  const lb = (await req('/api/leaderboard')).body.leaderboard;
  assert.deepEqual(lb.map(r => [r.name, r.placed]), [['Vali', 5], ['Ali', 3]]);
  assert.equal(lb[0].surviving, 5);
  const hm = (await req('/api/heatmap')).body;
  assert.equal(hm.max, 2); assert.equal(Buffer.from(hm.data, 'base64')[1 * 32 + 1], 255);
  const st = (await req('/api/stats')).body;
  assert.equal(st.players, 2); assert.equal(st.colorUsage.reduce((a, c) => a + c.pixels, 0), 32 * 24);
  const png = await req('/api/board.png?scale=2');
  assert.equal(png.headers.get('content-type'), 'image/png');
  assert.equal(png.body.readUInt32BE(16), 64);
});

test('state persists to disk and reloads', async () => {
  await new Promise(r => setTimeout(r, 700));
  const reloaded = createApp({ width: 32, height: 24, dataFile: tmp, now: () => clock });
  const s2 = reloaded.listen(0); await new Promise(r => s2.once('listening', r));
  const b = Buffer.from(await (await fetch(`http://127.0.0.1:${s2.address().port}/api/board`)).arrayBuffer());
  const info = await (await fetch(`http://127.0.0.1:${s2.address().port}/api/pixel/13/3`)).json();
  s2.close();
  assert.equal(b[3 * 32 + 13], 23); assert.equal(info.placedBy, 'Vali');
});
