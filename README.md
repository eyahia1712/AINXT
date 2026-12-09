# U-Shield

**AI + 5G for safer junctions in Kuala Lumpur.**
AI NXT 2026 · Team 19 · Challenge 02: Safer Urban Mobility & Incident Detection

U-Shield is a live 3D city district with four signalised junctions. Edge-AI
cameras on the signal poles watch every vehicle. When something goes wrong,
U-Shield confirms it, warns drivers and sends the right team over U Mobile 5G.

```
SENSE           →  UNDERSTAND            →  ACT                      →  LEARN
edge-AI cameras    track, measure and       warn drivers, hold          verify, reopen,
on signal poles    classify on the pole     signals, dispatch over 5G   keep the record
```

## Scenarios

Pick one on the left, then press play on the right.

| Scenario | What happens |
|---|---|
| **Normal** | Four junctions, every car tracked, live signal timing and pedestrian crossings |
| **Speed** | A driver does 87 in a 50 zone; the speed is measured and a summons issued |
| **Wrong way** | A car enters Jalan Ampang against traffic; drivers are warned and police intercept |
| **Lane block** | A road-works crew drills in a live lane; the crew is protected and the signals retimed |
| **Incident** | A collision and a substation fire at once; the AI scores both and decides who goes first |

Bottom bar: camera **Coverage**, **Labels**, **Night** mode, simulation **Speed**
(1× / 2× / 4×) and **Recenter**. Drag to rotate, right-drag to pan, scroll to zoom.
The tabs on each side hide or show the panels.

## Run it on your computer

You need **Node.js 20.19+ or 22.12+** ([download](https://nodejs.org)).

```bash
git clone https://github.com/eyahia1712/AINXT.git
cd AINXT
npm install
npm run dev
```

Then open **http://localhost:5173** in Chrome (best) or another modern browser.

### Production build

```bash
npm run build      # type-checks, then writes the static site to dist/
npm run preview    # serves dist/ at http://localhost:4173
```

`dist/` is a plain static site. On Vercel, import the repo and keep the
defaults (framework **Vite**, build `npm run build`, output `dist`).

## Project structure

```
index.html                page layout (left panel, KPI bar, right panel, tool bar)
public/brand/             sponsor billboard images
src/district/main.ts      wires everything together and runs the main loop
src/district/stage.ts     three.js renderer, camera, lighting, day/night, bloom
src/district/layout.ts    roads, lanes, junctions, crossings, city blocks
src/district/world.ts     buildings, signals, cameras, billboards, street props
src/district/traffic.ts   signal controller and traffic (IDM car-following)
src/district/peds.ts      pedestrians and the road-works crew
src/district/scenario.ts  scenario timelines, AI triage and the director
src/district/ui.ts        panels, KPIs, junction tags and the event log
src/district/style.css    interface styles
```

Built with [three.js](https://threejs.org), TypeScript and [Vite](https://vite.dev).

## What is simulated

This is a prototype. Vehicles, people, incidents, camera detections, 5G
latency and the responder units are simulated. The detection logic, AI triage,
signal control and the whole interface run live in the browser.
