const fs = require('fs');
const path = require('path');
// Board (Uint8Array of palette indices) + compact event log [x, y, color, t, playerIdx].
function createStore(file, w, h, maxEvents) {
  const st = { pixels: new Uint8Array(w * h), owners: new Int32Array(w * h).fill(-1), times: new Float64Array(w * h), counts: new Uint32Array(w * h), players: [], events: [], initial: null, fresh: true };
  if (file && fs.existsSync(file)) {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (d.w === w && d.h === h) {
        st.pixels = new Uint8Array(Buffer.from(d.pixels, 'base64'));
        st.initial = new Uint8Array(Buffer.from(d.initial, 'base64'));
        st.players = d.players || []; st.events = d.events || [];
        for (const [x, y, , t, p] of st.events) { const i = y * w + x; st.owners[i] = p; st.times[i] = t; st.counts[i]++; }
        st.fresh = false;
      }
    } catch (_) {}
  }
  let timer;
  st.save = () => {
    if (!file) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const out = { w, h, pixels: Buffer.from(st.pixels).toString('base64'), initial: Buffer.from(st.initial).toString('base64'), players: st.players, events: st.events };
      fs.writeFileSync(file + '.tmp', JSON.stringify(out)); fs.renameSync(file + '.tmp', file);
    }, 500);
  };
  st.trim = () => {
    // When the log exceeds the cap, fold the oldest events into the "initial" snapshot so timelapse stays valid.
    if (st.events.length <= maxEvents) return;
    const drop = st.events.splice(0, st.events.length - maxEvents);
    for (const [x, y, c] of drop) st.initial[y * w + x] = c;
  };
  return st;
}
module.exports = { createStore };
