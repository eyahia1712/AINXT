# U-Shield · KLCC city-safety digital twin

**AI + 5G for safer streets around the Petronas Twin Towers.**
AI NXT 2026 · Team 19 · Challenge 02: Safer Urban Mobility & Incident Detection

U-Shield is a live 3D model of KLCC in Kuala Lumpur. AI cameras watch the
four roads around the Twin Towers, spot unsafe driving and road incidents,
block false alarms, and send the nearest responder over U Mobile 5G.

```
SENSE        →  UNDERSTAND          →  ACT                    →  LEARN
AI cameras      rules + context         operator confirms,        risk map of
track cars      guards, risk score      unit dispatched,          hotspots, patrols
over 5G         (no false alarms)       signs + 5G broadcast      placed in advance
```

## Run it on your computer

You need **Node.js 20.19+ or 22.12+** ([download](https://nodejs.org)).

```bash
git clone https://github.com/eyahia1712/U-Mobile.git
cd U-Mobile
npm install
npm run dev
```

Then open **http://localhost:5173** in Chrome (best) or another modern browser.

To open it on a phone or tablet on the same Wi-Fi, use the `Network:` address
that `npm run dev` prints (for example `http://192.168.1.20:5173`).

### Production build

```bash
npm run build      # type-checks, then writes the static site to dist/
npm run preview    # serves dist/ at http://localhost:4173
```

`dist/` is a plain static site, so it can be put on any static host
(GitHub Pages, Netlify, Vercel).

## How to use it

| Where | What to try |
|---|---|
| Left panel | **Run full demo** plays every incident, one after another. **Reset** returns to normal traffic. |
| Left panel | **Day / Night** and simulation speed **1× / 2× / 4×** |
| Top bar | **Overview / Towers / Street** camera views |
| Top bar | Layers: **Cameras** (AI vision), **5G links**, **Labels**, **Underground** (LRT tunnel), **Risk map** |
| Right panel | **Alerts** (live incident cards), **Test lab** (trigger one test), **Units**, **Learn** |
| Map | Drag to move, scroll to zoom, click a car or a camera to inspect it |
| Keyboard | **T** hides the right panel, **Esc** closes the inspector and feed |

### Test lab scenarios

- **Violations:** speeding, wrong-way driver, car entering the pedestrian plaza (no-entry)
- **Incidents:** stalled car blocking a lane, fallen hoarding blocking the road
- **False-alarm tests:** red-light queue, taxi drop-off, stale camera. U-Shield should **not** raise an alarm for these.

## Project structure

```
index.html            page layout (left rail, chip bar, panels, legend)
src/main.ts           wires everything together, views, labels, main loop
src/style.css         light paper-and-ink UI
src/core/             three.js engine (lighting, day/night, post effects) + shader helpers
src/world/            KLCC model: roads, buildings, Petronas towers, trees, LRT, plinth
src/sim/              road graph, traffic (IDM car-following), vehicles, pedestrians
src/ai/               cameras, AI vision overlay, rules engine + operations, scenarios, effects
src/ui/hud.ts         alert cards, test lab, units, learn tab, CCTV feed, responder phone
public/data/klcc.json compact KLCC map used by the app
data-raw/             OpenStreetMap extract the map is built from
scripts/build-map.mjs rebuilds public/data/klcc.json from data-raw (npm run map)
```

Built with [three.js](https://threejs.org), TypeScript and [Vite](https://vite.dev).

## What is real and what is simulated

- **Real:** the KLCC map geometry (OpenStreetMap), the rules engine, false-alarm
  guards, risk scoring, dispatch logic and the whole interface.
- **Simulated:** vehicles, people, incidents, camera detections, 5G latency and
  the responder units. The page labels them as simulated.

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL 1.0.
