# 🟪 Pixel Commons — Real-time Collaborative Pixel Canvas

A self-hosted, r/place-style shared canvas. Everyone paints on the same 128×128 board, one pixel at a time, with a cooldown, and sees everyone else's pixels appear **live**. HTML5 Canvas frontend, Node.js/Express backend streaming updates over **Server-Sent Events**.

![Node](https://img.shields.io/badge/node-%3E%3D20-339933) ![License](https://img.shields.io/badge/license-MIT-blue) ![Tests](https://img.shields.io/badge/tests-10%20passing-brightgreen)

## ✨ Features

- **Live multiplayer** — pixels from other players appear instantly (SSE), with a flash animation, live feed and online counter
- **Per-player cooldown** (default 5 s) enforced on the server, with `429 Retry-After` and a countdown ring in the UI
- **Smooth zoom & pan** (scroll, drag, arrows), pixel grid at high zoom, crosshair reticle, minimap navigation
- **Pixel inspector** — who placed any pixel, when, and how many times it was repainted
- **Timelapse replay** of the whole canvas history with a scrubber and 1×–100× speed
- **Heatmap** overlay showing the most contested areas
- **Leaderboard** — pixels placed and pixels still surviving on the board
- **Color usage** stats and **PNG export** (dependency-free indexed PNG encoder, scale ×1–×16)
- 32-color palette, keyboard shortcuts, sound effects, mobile-friendly
- Anonymous identity (no sign-up), JSON persistence with atomic writes; history is capped and older events fold into a snapshot so replay stays exact

## ⌨️ Controls

| Action | Input |
|---|---|
| Pan / zoom | Drag / scroll wheel |
| Select pixel | Click (arrows to nudge) |
| Pick color | Click swatch or `1`–`9` |
| Place pixel | `Space` or **Place** button |
| Heatmap / Timelapse / Fit | `H` / `T` / `F` |

## 🚀 Quick start

```bash
git clone https://github.com/RaximjonRaximov/pixel-commons-place.git
cd pixel-commons-place
npm install
npm test
npm start          # → http://localhost:3000
```

Open it in two browser windows to see real-time sync.

### Docker

```bash
docker build -t pixel-commons .
docker run -p 3000:3000 -v pixel-data:/app/data pixel-commons
```

| Env var | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `DATA_FILE` | `./data/canvas.json` | Board, players and history |
| `COOLDOWN_MS` | `5000` | Time between pixels per player |
| `CANVAS_WIDTH` / `CANVAS_HEIGHT` | `128` | Board size (a new size starts a fresh board) |

## 🔌 REST API

All write requests identify the player with an `X-Player: <8–64 char id>` header.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Status, online count |
| GET | `/api/config` | Width, height, palette, cooldown |
| GET | `/api/board` | Raw board: 1 byte per pixel (palette index), row-major |
| GET | `/api/board.png?scale=8` | PNG snapshot |
| POST | `/api/pixel` | `{ x, y, color, name }` → `201`, or `429` with `retryAfterMs` |
| GET | `/api/pixel/:x/:y` | Color, author, time, edit count |
| GET | `/api/me` | Your name, pixels placed, remaining cooldown |
| GET | `/api/events` | SSE stream: `hello`, `online`, `pixel` |
| GET | `/api/history` | Base snapshot + `[x, y, color, t]` events for timelapse |
| GET | `/api/heatmap` | Edit-density map (base64 bytes) |
| GET | `/api/leaderboard` | Top artists |
| GET | `/api/stats` | Totals, last-hour activity, color usage |

## 📁 Structure

```
server.js        Express app, cooldowns, SSE broadcast, all endpoints
src/store.js     Board buffers, event log, persistence & history folding
src/png.js       Zero-dependency indexed PNG encoder (CRC32 + zlib)
src/palette.js   32-color palette
src/seed.js      Welcome banner drawn on a fresh board
public/          index.html, style.css, app.js (renderer, camera, timelapse, heatmap)
test/            node:test suites (API, SSE, persistence, PNG)
```

## License

MIT © Raximjon Raximov
