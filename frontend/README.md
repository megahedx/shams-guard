# SHAMS-Guard · Mission-Control Console (frontend)

React 19 · Vite · TypeScript · Tailwind v4 · lucide-react. No chart or 3D libraries; every visual is hand-built SVG.

```bash
npm install
npm run dev        # http://localhost:5173  (proxies /api + /ws → http://localhost:8000)
npm run build      # tsc -b && vite build → dist/
npm run preview    # http://localhost:4173  (same proxy)
```

Backend location: `SHAMS_BACKEND=http://host:port npm run dev` (proxy target), `VITE_API_BASE=…` at build time,
or `?api=http://host:port` in the URL. When served from :5173, :4173 or :8000 the app talks same-origin.

## Data path (CONTRACT.md §2)
1. `ws://…/ws/live` tick frames, the primary source → **LIVE BACKEND**
2. if the WebSocket fails: `GET /api/state` polled at 1 Hz → **LIVE BACKEND** (REST poll)
3. if both fail: in-browser physics sim (`src/lib/sim.ts`) → **LOCAL FALLBACK**. It reconnects every 4 s and switches back automatically.

`brokerOnline:false` in a live tick shows **BROKER OFFLINE**. History is seeded from `/api/history` and refreshed every 6 s.
`/api/ml/metrics` and `/api/evidence` go through tolerant normalisers (`src/lib/api.ts`) that accept camelCase or snake_case keys
and sklearn-style class reports; if either call fails, the panel shows reference data with a **LOCAL FALLBACK** badge.

## Layout
- `src/lib`: contract types, API client and normalisers, live store (connection state machine + actions), fallback sim, UI state (router, Rubric Lens, Director)
- `src/components`: design-system primitives, SVG charts, microgrid schematic, ESP32 circuit, balance bar, ISA-18.2 annunciator, Demo Director
- `src/pages`: Overview `/`, Packets `/packets`, Studio `/studio`, Hardware `/hardware`, Evidence `/evidence`
