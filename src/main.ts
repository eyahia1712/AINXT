import '@fontsource/archivo/400.css';
import '@fontsource/archivo/500.css';
import '@fontsource/archivo/600.css';
import '@fontsource/archivo/700.css';
import '@fontsource/archivo/800-italic.css';
import '@fontsource/archivo/800.css';
import '@fontsource/archivo-narrow/600.css';
import '@fontsource/archivo-narrow/700.css';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import '@fontsource/geist-mono/600.css';
import './style.css';
import * as THREE from 'three';
import { Engine, TimeMode } from './core/engine';
import { U } from './core/shaders';
import { loadMap, Occupancy, LANE_W, MAJOR, MINOR, XZ, centroid, pointInPoly } from './world/data';
import { buildRoads } from './world/roads';
import { buildBuildings, buildingIndexFromHit } from './world/buildings';
import { buildPetronas } from './world/petronas';
import { buildPlinth } from './world/plinth';
import { buildAreas, buildTrees, buildFlag, buildFountain } from './world/nature';
import { buildLamps, buildSignals, buildVMS } from './world/street';
import { buildRail } from './world/rail';
import { RoadGraph } from './sim/graph';
import { Traffic, Vehicle } from './sim/traffic';
import { Pedestrians, Ped } from './sim/peds';
import { Vision } from './ai/vision';
import { Cameras, CAM_SPECS, Cam, CamSpec } from './ai/cameras';
import { FiveG, Heatmap, SEV_COL } from './ai/fx';
import { Ops, INC_META, Unit } from './ai/ops';
import { Scenarios } from './ai/scenarios';
import { HUD } from './ui/hud';

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const step = (pct: number, text: string) => { ($('#ld-fill')).style.width = pct + '%'; $('#ld-step').textContent = text; return new Promise((r) => setTimeout(r, 16)); };

/** The default framing: the whole KLCC model, three-quarter view from the south-west. */
const HOME = { t: new THREE.Vector3(0, 110, 40), d: 1500, p: 0.62, y: 0.72 };

async function boot() {
  await step(5, 'Loading OpenStreetMap · KLCC (© OSM contributors)');
  const map = await loadMap('./data/klcc.json');
  const engine = new Engine($('#gl') as HTMLCanvasElement);
  const scene = engine.scene;
  engine.setTime('day');
  // keep the city centred in the free area between the left rail and the right panel
  const sideEl = $('#side'), railEl = $('#rail');
  const layoutShift = () => {
    const off = sideEl.classList.contains('collapsed');
    document.body.classList.toggle('side-off', off);
    const R = off ? 0 : sideEl.offsetWidth + 14, L = railEl.offsetWidth;
    engine.viewShift = (R - L) / 2;
  };
  new MutationObserver(layoutShift).observe(sideEl, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('resize', layoutShift);
  layoutShift();

  await step(15, 'Rasterising footprints');
  const occ = new Occupancy();
  for (const b of map.buildings) occ.fillPoly(b.p, 1);
  for (const r of map.roads) {
    if (r.tun) continue;
    const half = (r.ln * LANE_W) / 2 + ((MAJOR.has(r.h) || MINOR.has(r.h)) ? 3.2 : 0.5);
    for (let i = 1; i < r.nd.length; i++) {
      const a = map.roadNodes[r.nd[i - 1]], b = map.roadNodes[r.nd[i]];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = 0; t <= d; t += 2) occ.fillDisc(a[0] + ((b[0] - a[0]) * t) / d, a[1] + ((b[1] - a[1]) * t) / d, half, 2);
    }
  }
  for (const w of map.walks) for (let i = 1; i < w.nd.length; i++) {
    const a = map.walkNodes[w.nd[i - 1]], b = map.walkNodes[w.nd[i]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = 0; t <= d; t += 2) occ.fillDisc(a[0] + ((b[0] - a[0]) * t) / d, a[1] + ((b[1] - a[1]) * t) / d, 1.8, 4);
  }

  await step(25, 'Building roads & lane markings');
  const plinth = buildPlinth(); scene.add(plinth.group);
  const areas = buildAreas(map); scene.add(areas.group);
  const roads = buildRoads(map); scene.add(roads.group);

  await step(38, 'Extruding 1,366 buildings');
  const petronas = buildPetronas(map); scene.add(petronas.group);
  const bld = buildBuildings(map, petronas.centres); scene.add(bld.mesh);

  await step(50, 'Planting KLCC Park');
  const trees = buildTrees(map, occ); scene.add(trees.group);
  const fountain = buildFountain(map); if (fountain) scene.add(fountain.points);
  const lamps = buildLamps(map, occ); scene.add(lamps.group);

  // Jalur Gemilang on the esplanade between Suria KLCC and the park
  let flagAt = new THREE.Vector3(60, 0, 196);
  for (let k = 0; k < 40; k++) { if (!(occ.get(flagAt.x, flagAt.z) & 1)) break; flagAt.z += 4; }
  const flag = buildFlag(flagAt); scene.add(flag);

  await step(60, 'Routing the road graph & signals');
  const graph = new RoadGraph(map);
  const signals = buildSignals(graph); scene.add(signals.group);
  const vms = buildVMS(graph, [
    { id: 'VMS-01', road: /Jalan Ampang/, near: [-120, -155] },
    { id: 'VMS-02', road: /Jalan P\. Ramlee/, near: [-140, -100] },
    { id: 'VMS-03', road: /Jalan P\. Ramlee/, near: [-160, 170] },
    { id: 'VMS-04', road: /Persiaran Petronas/, near: [120, -80] },
  ]);
  scene.add(vms.group);
  const rail = buildRail(map); scene.add(rail.group, rail.surface);

  await step(72, 'Spawning traffic · Malaysian plates');
  let laneM = 0; for (const i of graph.legal) laneM += graph.edges[i].len * graph.edges[i].lanes;
  const traffic = new Traffic(graph, Math.min(520, Math.round(laneM / 48)));
  scene.add(traffic.group);

  // plazas for standing crowds: towers forecourt + esplanade + KJ10 entrance
  const st = rail.station;
  const plazas: XZ[] = [[flagAt.x - 10, flagAt.z + 6], [flagAt.x + 40, flagAt.z + 2]];
  if (st) plazas.push([st.p[0] - 6, st.p[1] + 14]);
  const peds = new Pedestrians(map, 620, plazas);
  scene.add(peds.mesh);

  await step(82, 'Mounting CCTV & 5G sites');
  // C12: camera over the Suria KLCC esplanade (pedestrian-only)
  const plazaPath = buildPlazaPath(graph, occ, new THREE.Vector3(flagAt.x - 30, 0, flagAt.z + 10));
  const extra: CamSpec[] = [];
  if (plazaPath.length > 2) {
    const a = plazaPath[2], b = plazaPath[plazaPath.length - 1];
    const mid = a.clone().lerp(b, 0.45);
    const dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1;
    // mounted at the plaza end, to one side, watching the car come in head-on
    let side = 1;
    if (occ.get(b.x + (dz / l) * 14, b.z - (dx / l) * 14) & 1) side = -1;
    const px = b.x + side * (dz / l) * 14 - (dx / l) * 4, pz = b.z - side * (dx / l) * 14 - (dz / l) * 4;
    extra.push({ id: 'C12', road: /x/, near: [0, 0], label: 'Suria KLCC esplanade (pedestrian)', free: { pos: [px, 9, pz], look: [mid.x, 0, mid.z] } });
  }
  const cams = new Cameras(graph, traffic, CAM_SPECS, extra);
  const vision = new Vision(traffic, peds, cams);
  scene.add(vision.mesh);
  scene.add(cams.group);
  const fiveg = new FiveG(bld.info, scene); scene.add(fiveg.group);
  for (const c of cams.list) c.gnb = fiveg.nearest(c.pos);
  fiveg.buildLinks(cams.list);
  const heat = new Heatmap(); scene.add(heat.mesh);
  // demo history so the risk model starts with plausible hotspots
  const HOTSPOTS: { name: string; x: number; z: number; w: number; why: string }[] = [
    { name: 'Jln Ampang × P. Ramlee', x: -150, z: -158, w: 3.4, why: 'red-light runs · queue shunts' },
    { name: 'Suria drop-off', x: 20, z: -78, w: 2.8, why: 'illegal stopping · taxis' },
    { name: 'Jln Ampang · Avenue K', x: 62, z: -142, w: 2.4, why: 'speeding at night' },
    { name: 'P. Ramlee × Jln Pinang', x: -214, z: 190, w: 2.0, why: 'stalled vehicles' },
    { name: 'Persiaran Petronas · park', x: -95, z: 160, w: 1.4, why: 'hoarding / roadworks' },
    { name: 'Lorong Mayang', x: 150, z: -210, w: 1.1, why: 'wrong-way shortcut' },
  ];
  const seedHot: [number, number, number][] = HOTSPOTS.map((h) => [h.x, h.z, h.w]);
  for (const [x, z, w] of seedHot) heat.points.push({ x, z, w, type: 'seed' });
  heat.redraw();

  // ---------------------------------------------------------------- ops + UI
  let hud!: HUD;
  const snapQueue: { cam: Cam; v: Vehicle | null; done: (u: string) => void }[] = [];
  const ops = new Ops(graph, traffic, peds, cams, fiveg, heat, vms.list, {
    snapshot: (cam, v, _at, done) => snapQueue.push({ cam, v, done }),
    onIncident: (i) => {
      hud.incident(i);
      if (i.type !== 'redlight' && i.type !== 'dropoff') hud.toast(`${INC_META[i.type].short} detected · ${i.cam?.id || ''} ${i.road ? '· ' + i.road : ''}`);
    },
    onUpdate: (i) => hud.render(i),
    onPhone: (u, m) => hud.phone(u, m),
    chime: (sev) => hud.chime(sev),
  });
  scene.add(ops.group);
  ops.setupUnits(plazas[0]);

  const scen = new Scenarios(ops, {
    focus: (cam, follow) => {
      if (!hud.followEvents()) return;
      hud.openFeed(cam);
      engine.follow = null;
      streetShot(cam, 1.8);
      void follow;
    },
    toast: (t) => hud.toast(t),
  }, plazaPath.length > 2 ? { path: plazaPath, cam: 'C12' } : null);

  hud = new HUD(ops, scen, cams);
  hud.onOpenCam = (c) => { hud.openFeed(c); selectCam(c); };
  hud.onFollow = (v) => followVehicle(v);
  hud.onSelectIncident = (i) => { engine.follow = null; if (i.cam) { hud.openFeed(i.cam); streetShot(i.cam, 1.4); } else engine.flyTo(i.pos.clone(), 140, 0.95, undefined, 1.4); };
  hud.onUnit = (u) => { const p = ops.unitPos(u); engine.follow = null; engine.flyTo(p.clone(), 90, 0.6, undefined, 1.4); selectUnit(u); };

  /** Drone shot from behind a CCTV camera, looking down the street it watches (stays out of the building canyon walls). */
  function streetShot(cam: Cam, dur: number) {
    const tgt = cam.look.clone().lerp(cam.pos, 0.45).setY(2);
    const yaw = Math.atan2(cam.pos.x - cam.look.x, cam.pos.z - cam.look.z);
    // keep the drone out of buildings: steepen until the line of sight back to the target is clear
    for (const [dist, pitch] of [[115, 0.62], [125, 0.85], [140, 1.1], [160, 1.35]]) {
      let clear = true;
      for (let k = 0.04; k <= 1 && clear; k += 0.03) {
        const d = dist * k;
        const x = tgt.x + Math.sin(yaw) * Math.cos(pitch) * d, z = tgt.z + Math.cos(yaw) * Math.cos(pitch) * d, y = tgt.y + Math.sin(pitch) * d;
        const r = k > 0.7 ? 16 : 0; // keep a margin around the drone itself so nothing clips the near plane
        const blocked = (px: number, pz: number) => (Math.hypot(px, pz) < 70 && y < 452) || map.buildings.some((bi) => bi.h > y - 4 && pointInPoly(px, pz, bi.p));
        const b = blocked(x, z) || (r > 0 && (blocked(x + r, z) || blocked(x - r, z) || blocked(x, z + r) || blocked(x, z - r)));
        if (b) clear = false;
      }
      if (clear || pitch > 1.3) { engine.flyTo(tgt, dist, pitch, yaw, dur); return; }
    }
  }

  // ---------------------------------------------------------------- selection
  let selVehicle: Vehicle | null = null;
  const clearSel = () => {
    if (selVehicle) selVehicle.selected = false; selVehicle = null;
    U.uSel.value = -1;
    engine.follow = null;
  };
  const compass = (h: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((Math.atan2(Math.sin(h), -Math.cos(h)) * 180) / Math.PI + 360) / 45) % 8];
  const camsSeeing = (v: Vehicle) => cams.list.filter((c) => c.visible.has(v.id)).map((c) => c.id).join(', ') || 'none';
  const vehicleData = (v: Vehicle) => {
    const inc = ops.incidents.find((i) => i.vehicle === v && ops.active(i));
    return {
      Type: v.spec.label, Model: v.model, Colour: v.colorName,
      Speed: `!mono ${(v.v * 3.6).toFixed(0)} km/h`, Limit: `${v.edge.limitKmh} km/h`,
      Road: v.edge.name || 'Unnamed road', Heading: compass(v.heading) + (v.edge.illegal ? ' (against flow)' : ''),
      Lane: v.mode === 'offroad' ? 'off-road' : `${v.lane + 1} of ${v.edge.lanes}`,
      'Seen by': camsSeeing(v),
      Status: inc ? `!bad ${INC_META[inc.type].short}` : v.mode === 'unit' || v.type === 'patrol' || v.type === 'marshal' || v.type === 'tow' ? '!warn Responder' : '!ok Normal',
      _plate: v.plate,
      _note: 'Plates are randomly generated demo registrations. In deployment the twin stores anonymous tracks only; plates are read on-camera when a rule fires.',
    };
  };
  const selectVehicle = (v: Vehicle) => {
    clearSel(); selVehicle = v; v.selected = true;
    hud.inspect({ kind: 'Vehicle', title: `${v.colorName} ${v.model}`, data: vehicleData(v) }, [
      { label: 'Follow', fn: () => followVehicle(v), primary: true },
      { label: 'Nearest camera', fn: () => { const c = cams.list.slice().sort((a, b) => a.pos.distanceTo(v.pos) - b.pos.distanceTo(v.pos))[0]; if (c) { hud.openFeed(c); } } },
    ]);
  };
  const followVehicle = (v: Vehicle) => {
    if (selVehicle !== v) selectVehicle(v);
    const p = new THREE.Vector3(v.pos.x, v.y, v.pos.z);
    engine.flyTo(p, 34, 0.42, v.heading + Math.PI, 1.2, () => { engine.follow = () => (v.hidden ? null : new THREE.Vector3(v.pos.x, v.y, v.pos.z)); });
  };
  const selectCam = (c: Cam) => {
    clearSel();
    hud.inspect({ kind: 'CCTV · edge-AI camera', title: `${c.id} · ${c.label}`, data: {
      Status: c.status === 'stale' ? '!warn Stale · unverified' : c.status === 'alert' ? '!bad Alert in view' : '!ok Online',
      Road: c.road || '—', 'Speed limit': c.edge ? `${c.edge.limitKmh} km/h` : 'Pedestrian zone',
      'Objects in view': String(c.visible.size), 'Avg speed in view': `${c.avgKmh.toFixed(0)} km/h`, 'Vehicles today': String(c.seenCount),
      'Uplink': `!mono 5G RedCap · ${c.latencyMs.toFixed(0)} ms`, 'Serving cell': fiveg.sites[c.gnb]?.id || '—',
      'Stream policy': 'Metadata 24/7 · video on trigger',
      _note: 'Detection runs on the camera (edge AI). Only object metadata streams continuously; a short evidence clip is uploaded over 5G when a rule fires.',
    } }, [{ label: 'Open live feed', primary: true, fn: () => hud.openFeed(c) }, { label: 'Fly to', fn: () => engine.flyTo(c.look.clone().lerp(c.pos, 0.4).setY(0), 90, 0.55, Math.atan2(c.pos.x - c.look.x, c.pos.z - c.look.z) + 0.4) }]);
  };
  const selectUnit = (u: Unit) => {
    if (u.vehicle) { selectVehicle(u.vehicle); return; }
    clearSel();
    hud.inspect({ kind: 'Responder', title: `${u.callsign} · ${u.org}`, data: { Status: u.status, Incident: u.inc || '—', Members: String(u.peds?.length || 0) } });
  };
  const selectPed = (p: Ped) => {
    clearSel();
    const roleName = p.role === 'security' ? 'KLCC Security officer' : p.role === 'marshal' ? 'DBKL traffic marshal' : p.role === 'tourist' ? 'Visitor' : p.role === 'office' ? 'Office worker' : 'Pedestrian';
    hud.inspect({ kind: 'Person · anonymous track', title: roleName, data: {
      'Track ID': `!mono P-${(p.id * 7919 % 100000).toString().padStart(5, '0')}`, Moving: p.standing ? 'Standing' : 'Walking', 'Speed': `${p.standing ? 0 : (p.speed * 3.6).toFixed(1)} km/h`,
      'Alerted': p.alerted > peds.time ? '!warn Geo-alert received' : 'No',
      'Identity': '!ok Not collected',
      _note: 'People are counted as anonymous blobs for crowd density and crossing risk. No face recognition. Biometric data is sensitive personal data under the PDPA 2024 amendments.',
    } });
  };

  // ---------------------------------------------------------------- picking
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const pickTargets = () => [bld.mesh, petronas.mesh, cams.group, vms.group, fiveg.group, flag, rail.surface, ...(rail.group.visible ? [rail.group] : [])];
  const screenOf = (p: THREE.Vector3) => { const v = p.clone().project(engine.camera); return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight, ok: v.z < 1 }; };
  const pickVehicle = (mx: number, my: number) => {
    let best: Vehicle | null = null, bd = 22 * 22;
    const camPos = engine.camera.position;
    for (const v of traffic.vehicles) {
      if (v.hidden) continue;
      const p = new THREE.Vector3(v.pos.x, v.y + v.spec.H * 0.5, v.pos.z);
      if (p.distanceTo(camPos) > 700) continue;
      const s = screenOf(p); if (!s.ok) continue;
      const d = (s.x - mx) ** 2 + (s.y - my) ** 2;
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  };
  const pickPed = (mx: number, my: number) => {
    let best: Ped | null = null, bd = 12 * 12;
    const camPos = engine.camera.position;
    for (const p of peds.peds) {
      if (p.hidden) continue;
      const q = new THREE.Vector3(p.x, p.y + 1, p.z);
      if (q.distanceTo(camPos) > 300) continue;
      const s = screenOf(q); if (!s.ok) continue;
      const d = (s.x - mx) ** 2 + (s.y - my) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  };
  const pickWorld = (mx: number, my: number) => {
    mouse.set((mx / innerWidth) * 2 - 1, -(my / innerHeight) * 2 + 1);
    ray.setFromCamera(mouse, engine.camera);
    const hits = ray.intersectObjects(pickTargets(), true);
    return hits.find((h) => h.object.visible !== false) || null;
  };
  const describeHit = (h: THREE.Intersection) => {
    const o = h.object; const k = o.userData.pickKind;
    if (o === bld.mesh && h.face) {
      const idx = buildingIndexFromHit(bld.mesh, h.face.a);
      const b = bld.info[Math.round(idx)];
      return { kind: 'building', idx: Math.round(idx), title: b?.name || 'Building', sub: b?.special === 'petronas-podium' ? 'Suria KLCC podium' : `${b?.height.toFixed(0)} m` };
    }
    if (k === 'petronas') return { kind: 'petronas', title: 'Petronas Twin Towers', sub: 'Menara Berkembar Petronas · 452 m' };
    if (k === 'camera') return { kind: 'camera', id: o.userData.camId, title: `CCTV ${o.userData.camId}`, sub: 'Edge-AI camera' };
    if (k === 'vms') return { kind: 'vms', id: o.userData.vmsId, title: `Variable message sign ${o.userData.vmsId}`, sub: 'DBKL VMS' };
    if (k === 'gnb') return { kind: 'gnb', id: o.userData.gnbId, title: o.userData.gnbId, sub: 'U Mobile 5G gNB (illustrative)' };
    if (k === 'flag') return { kind: 'flag', title: 'Jalur Gemilang', sub: 'National flag of Malaysia' };
    if (k === 'entrance') return { kind: 'entrance', title: `Station entrance ${o.userData.entrance?.ref || ''}`.trim(), sub: o.userData.entrance?.n || 'Rapid KL' };
    if (k === 'station') return { kind: 'station', title: 'KJ10 KLCC · LRT station', sub: 'Underground · Kelana Jaya line' };
    if (k === 'train') return { kind: 'train', title: `${o.userData.line} train`, sub: 'Rapid KL' };
    return null;
  };

  let hoverAt = 0, downAt = { x: 0, y: 0, t: 0 };
  const canvas = engine.canvas;
  canvas.addEventListener('pointermove', (e) => {
    if (performance.now() - hoverAt < 70 || e.buttons) return;
    hoverAt = performance.now();
    const v = pickVehicle(e.clientX, e.clientY);
    if (v) { hud.tooltip(e.clientX, e.clientY, `${v.plate} · ${(v.v * 3.6).toFixed(0)} km/h`, `${v.colorName} ${v.model}`); U.uHover.value = -1; canvas.style.cursor = 'pointer'; return; }
    const h = pickWorld(e.clientX, e.clientY);
    const d = h && describeHit(h);
    if (d) {
      hud.tooltip(e.clientX, e.clientY, d.title, d.sub);
      U.uHover.value = d.kind === 'building' ? (d as { idx: number }).idx : d.kind === 'petronas' ? 9991 : -1;
      canvas.style.cursor = 'pointer';
    } else { hud.tooltip(0, 0, null); U.uHover.value = -1; canvas.style.cursor = ''; }
  });
  canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5 || performance.now() - downAt.t > 450) return;
    hud.unlockAudio();
    const v = pickVehicle(e.clientX, e.clientY);
    if (v) { selectVehicle(v); return; }
    const p = pickPed(e.clientX, e.clientY);
    const h = pickWorld(e.clientX, e.clientY);
    if (p && (!h || h.distance > new THREE.Vector3(p.x, p.y, p.z).distanceTo(engine.camera.position))) { selectPed(p); return; }
    const d = h && describeHit(h);
    if (!d) { clearSel(); hud.inspect(null); return; }
    clearSel();
    if (d.kind === 'building') {
      const b = bld.info[(d as { idx: number }).idx];
      U.uSel.value = b.idx;
      hud.inspect({ kind: 'Building · OpenStreetMap', title: b.name || 'Unnamed building', data: {
        Height: `${b.height.toFixed(0)} m${b.known ? '' : ' (estimated)'}`, Levels: b.levels ? String(b.levels) : '—', Use: b.use === 'yes' ? 'Building' : b.use,
        Position: `!mono ${b.c[0].toFixed(0)} E, ${(-b.c[1]).toFixed(0)} N (m from towers)`, Source: 'OpenStreetMap (ODbL)',
      } });
    } else if (d.kind === 'petronas') {
      U.uSel.value = 9991;
      hud.inspect({ kind: 'Landmark', title: 'Petronas Twin Towers', data: {
        'Height': '451.9 m (to pinnacle)', 'Floors': '88', 'Opened': '1999', 'Skybridge': 'Levels 41–42 · 170 m · 58.4 m long', 'Floor plan': '8-point star (Rub el Hizb)', 'Geometry': 'OSM building:part tiers', 'Crowd around base': `${peds.near(0, 120, 160).length} people (anonymous)`,
      } }, [{ label: 'Orbit towers', primary: true, fn: () => engine.flyTo(new THREE.Vector3(0, 220, 0), 560, 0.22, undefined, 2) }]);
    } else if (d.kind === 'camera') {
      const c = cams.byId((d as { id: string }).id)!; selectCam(c); hud.openFeed(c);
    } else if (d.kind === 'vms') {
      const s = vms.list.find((x) => x.id === (d as { id: string }).id)!;
      hud.inspect({ kind: 'Variable message sign', title: `${s.id} · ${s.road}`, data: { Message: s.lines.join(' / '), Tone: s.tone, Control: 'U-Shield → DBKL VMS gateway' } });
    } else if (d.kind === 'gnb') {
      const g = fiveg.sites.find((x) => x.id === (d as { id: string }).id)!;
      hud.inspect({ kind: '5G site (illustrative)', title: g.id, data: { Host: g.name, 'Cameras served': String(cams.list.filter((c) => fiveg.sites[c.gnb] === g).length), 'Slice': 'PS-01 public safety (priority)', 'Uplink budget': '≈ 2 Mbps / cam metadata · burst for clips', 'Note': 'Positions are illustrative, not U Mobile site data' } });
      fiveg.setLinks(true); ($('[data-layer="5g"]') as HTMLInputElement).checked = true;
    } else if (d.kind === 'flag') {
      hud.inspect({ kind: 'Landmark', title: 'Jalur Gemilang', data: { 'Stripes': '14 red & white', 'Canton': 'Crescent & 14-point star', Location: 'KLCC esplanade' } });
    } else if (d.kind === 'station' || d.kind === 'entrance' || d.kind === 'train') {
      hud.inspect({ kind: 'Rapid KL', title: d.title, data: { Station: 'KJ10 KLCC', Line: 'LRT Kelana Jaya line', Depth: 'Underground', 'Link to U-Shield': 'Station control gets crowd & incident push alerts', 'Tip': 'Toggle “Underground” to see tunnels & trains' } });
    }
  });

  // ---------------------------------------------------------------- controls
  document.querySelectorAll<HTMLButtonElement>('#tod button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#tod button').forEach((x) => x.classList.toggle('on', x === b));
    engine.setTime(b.dataset.t as TimeMode);
    document.body.classList.toggle('night', b.dataset.t === 'night');
    lamps.poolMat.opacity = b.dataset.t === 'day' ? 0 : 0.32;
  }));
  document.querySelectorAll<HTMLButtonElement>('#views button').forEach((b) => b.addEventListener('click', () => {
    engine.follow = null;
    const v = b.dataset.v;
    if (v === 'overview') engine.flyTo(HOME.t.clone(), HOME.d, HOME.p, HOME.y, 2);
    if (v === 'towers') engine.flyTo(new THREE.Vector3(0, 200, 10), 560, 0.16, 0.5, 2);
    if (v === 'street') engine.flyTo(new THREE.Vector3(-128, 2, -20), 60, 0.2, 2.4, 2);
  }));
  document.querySelectorAll<HTMLInputElement>('[data-layer]').forEach((i) => i.addEventListener('change', () => {
    const on = i.checked;
    switch (i.dataset.layer) {
      case 'cones': cams.showCones = on; vision.enabled = on; break;
      case '5g': fiveg.setLinks(on); break;
      case 'labels': $('#labels').style.display = on ? '' : 'none'; break;
      case 'xray': {
        U.uXray.value = on ? 1 : 0;
        const seen = new Set<THREE.Material>();
        scene.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (!m || Array.isArray(m) || seen.has(m) || !m.userData.xray) return;
          seen.add(m);
          m.transparent = on || m.userData.xray.transparent; m.depthWrite = on ? false : m.userData.xray.depthWrite; m.needsUpdate = true;
        });
        if (on) { engine.follow = null; engine.flyTo(new THREE.Vector3(120, -14, -150), 330, 0.2, 1.95, 1.8); hud.toast("Underground · LRT Kelana Jaya line and KJ10 KLCC station, seen through the city model"); }
        break;
      }
      case 'heat': heat.mesh.visible = on;
        if (on) { engine.follow = null; engine.flyTo(new THREE.Vector3(-10, 0, 10), 1150, 1.36, 0.25, 1.8); hud.toast('Risk map · hotspots learned from past incidents. U-Shield pre-positions patrols and signs here.'); }
        break;
    }
  }));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { clearSel(); hud.inspect(null); hud.closeFeed(); }
    if (e.key === 'f' && selVehicle) followVehicle(selVehicle);
  });

  // ---------------------------------------------------------------- feed + snapshots
  const renderer = engine.renderer;
  const snapCanvas = document.createElement('canvas'); snapCanvas.width = 480; snapCanvas.height = 270;
  const sctx = snapCanvas.getContext('2d')!;
  const doSnapshots = () => {
    while (snapQueue.length) {
      const q = snapQueue.shift()!;
      const pr = renderer.getPixelRatio();
      const w = 480 / pr, h = 270 / pr;
      q.cam.cam.aspect = 16 / 9; q.cam.cam.updateProjectionMatrix();
      renderer.setScissorTest(true);
      renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h);
      renderer.render(scene, q.cam.cam);
      const H = renderer.domElement.height;
      sctx.drawImage(renderer.domElement, 0, H - 270, 480, 270, 0, 0, 480, 270);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, innerWidth, innerHeight);
      if (q.v) {
        const b = cams.bbox(q.cam, q.v);
        if (b) {
          sctx.strokeStyle = '#ff3b4a'; sctx.lineWidth = 3;
          sctx.strokeRect(b.x0 * 480, b.y0 * 270, (b.x1 - b.x0) * 480, (b.y1 - b.y0) * 270);
          sctx.fillStyle = '#ff3b4a'; sctx.font = '600 14px "Geist Mono", monospace';
          const label = `${q.v.plate} ${(q.v.v * 3.6).toFixed(0)} km/h`;
          sctx.fillRect(b.x0 * 480, b.y0 * 270 - 20, sctx.measureText(label).width + 10, 19);
          sctx.fillStyle = '#fff'; sctx.fillText(label, b.x0 * 480 + 5, b.y0 * 270 - 6);
        }
      }
      sctx.fillStyle = 'rgba(0,0,0,.55)'; sctx.fillRect(0, 250, 480, 20);
      sctx.fillStyle = '#eef0f3'; sctx.font = '12px "Geist Mono", monospace';
      sctx.fillText(`${q.cam.id} ${new Date().toLocaleTimeString('en-GB', { hour12: false, timeZone: 'Asia/Kuala_Lumpur' })} MYT  U-SHIELD EVIDENCE`, 8, 264);
      q.done(snapCanvas.toDataURL('image/jpeg', 0.82));
    }
  };
  const renderFeed = () => {
    const c = hud.feedCam; const r = hud.feedRect();
    if (!c || !r || c.status === 'stale') return;
    const x = r.left, y = innerHeight - r.bottom, w = r.width, h = r.height;
    if (w < 10) return;
    c.cam.aspect = w / h; c.cam.updateProjectionMatrix();
    renderer.setScissorTest(true);
    renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
    const fog = scene.fog; scene.fog = null;
    renderer.render(scene, c.cam);
    scene.fog = fog;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
  };

  // ---------------------------------------------------------------- labels
  const places: { key: string; text: string; p: THREE.Vector3 }[] = [
    { key: 'pl-ptt', text: 'Petronas Twin Towers', p: new THREE.Vector3(0, 470, 0) },
  ];
  const named = (re: RegExp, text: string, dy = 12) => { const b = bld.info.find((x) => re.test(x.name)); if (b) places.push({ key: 'pl-' + text, text, p: new THREE.Vector3(b.c[0], b.height + dy, b.c[1]) }); };
  named(/^Suria KLCC$/, 'Suria KLCC', 26); named(/Menara Maxis/, 'Menara Maxis'); named(/Avenue K/, 'Avenue K'); named(/Pusat Konvensyen/, 'KL Convention Centre', 20);
  named(/Menara Ilham/, 'Menara Ilham'); named(/Menara ExxonMobil/, 'Menara ExxonMobil');
  const park = map.areas.find((a) => /KLCC Park/.test(a.n)); if (park) { const c = centroid(park.p); places.push({ key: 'pl-park', text: 'KLCC Park', p: new THREE.Vector3(c[0], 22, c[1]) }); }
  if (st) places.push({ key: 'pl-kj10', text: 'KJ10 KLCC · LRT', p: new THREE.Vector3(st.p[0], 16, st.p[1]) });

  const updateLabels = () => {
    const cam = engine.camera;
    const dist = cam.position.distanceTo(engine.controls.target);
    for (const pl of places) hud.place(hud.label(pl.key, 'place', pl.text), pl.p, cam, dist < 1700);
    HOTSPOTS.forEach((h, k) => {
      const lvl = h.w > 2.6 ? 'High' : h.w > 1.8 ? 'Medium' : 'Low';
      const el = hud.label('hot-' + k, 'risk lvl-' + lvl.toLowerCase(), `<b>${lvl} risk</b><span>${h.name}</span><em>${h.why}</em>`);
      hud.place(el, new THREE.Vector3(h.x, 6, h.z), cam, heat.mesh.visible);
    });
    for (const c of cams.list) {
      const el = hud.label('cam-' + c.id, 'cam' + (c.status === 'alert' ? ' alert' : c.status === 'stale' ? ' stale' : ''), c.id, () => { selectCam(c); hud.openFeed(c); });
      hud.place(el, c.pos.clone().setY(c.pos.y + 2.4), cam, c.pos.distanceTo(cam.position) < 900);
    }
    const live = new Set<string>();
    for (const i of ops.incidents) {
      if (!ops.active(i) || i.type === 'redlight' || i.type === 'dropoff') continue;
      live.add('inc-' + i.id);
      const sev = SEV_COL[i.sev];
      const v = i.vehicle;
      const html = `<div class="t">${INC_META[i.type].short}</div><div class="d">${v ? `<span class="plate">${i.plate}</span><span class="mono">${(v.v * 3.6).toFixed(0)} km/h</span>` : `<span>${i.road || ''}</span>`}</div>`;
      const el = hud.label('inc-' + i.id, 'inc', html, () => { hud.focusId = i.id; hud.tab('alerts'); hud.renderAll(); });
      el.style.setProperty('--sev', sev);
      const p = v && !v.hidden ? new THREE.Vector3(v.pos.x, v.y + 7, v.pos.z) : i.pos.clone().setY(9);
      hud.place(el, p, cam);
    }
    for (const u of ops.units) {
      if (u.status !== 'enroute' && u.status !== 'onscene') continue;
      live.add('unit-' + u.id);
      const el = hud.label('unit-' + u.id, 'unit', u.callsign + (u.status === 'enroute' ? ` · ${Math.max(0, Math.round(u.eta))}s` : ' · on scene'));
      hud.place(el, ops.unitPos(u).clone().setY(5), cam);
    }
    if (selVehicle && !selVehicle.hidden) {
      live.add('sel');
      const el = hud.label('sel', 'sel', `${selVehicle.plate} · ${(selVehicle.v * 3.6).toFixed(0)} km/h`);
      hud.place(el, new THREE.Vector3(selVehicle.pos.x, selVehicle.y + selVehicle.spec.H + 1.6, selVehicle.pos.z), cam);
    }
    for (const k of [...hud.labels.keys()]) if ((k.startsWith('inc-') || k.startsWith('unit-') || k === 'sel') && !live.has(k)) hud.dropLabel(k);
  };

  // ---------------------------------------------------------------- loop
  await step(96, 'Starting simulation');
  // warm up traffic so the city is already moving
  for (let k = 0; k < 90; k++) { traffic.update(1 / 15); peds.update(1 / 15); }
  $('#loader').classList.add('out');
  setTimeout(() => $('#loader').remove(), 1000);
  // cinematic intro
  engine.camera.position.set(-900, 700, 1100);
  engine.controls.target.set(0, 100, 20);
  engine.flyTo(HOME.t.clone(), HOME.d, HOME.p, HOME.y, 3.6);

  let rate = 1;
  void plinth;
  document.querySelectorAll<HTMLButtonElement>('#rate button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#rate button').forEach((x) => x.classList.toggle('on', x === b));
    rate = Number(b.dataset.r) || 1;
  }));
  let last = performance.now();
  let uiT = 0, inspT = 0;
  const loop = () => {
    const nowT = performance.now();
    const dt = Math.min(0.05, (nowT - last) / 1000); last = nowT;
    U.uTime.value += dt;
    for (let k = 0; k < rate; k++) {
      traffic.update(dt);
      peds.update(dt);
      rail.update(dt);
      signals.update(traffic.time);
      cams.update(ops.time);
      ops.update(dt);
      fiveg.update(dt, ops.time);
    }
    vision.update();
    petronas.group.userData.aviation?.forEach((m: THREE.Mesh) => (m.visible = Math.sin(U.uTime.value * 3) > 0));
    engine.update(dt);
    doSnapshots();
    engine.render();
    renderFeed();
    updateLabels();
    uiT += dt; inspT += dt;
    if (uiT > 0.25) { uiT = 0; hud.tick(); }
    if (hud.feedCam) hud.drawFeedOverlay(traffic, (c, v) => cams.bbox(c, v));
    if (inspT > 0.5 && selVehicle) { inspT = 0; if (!selVehicle.hidden) hud.inspect({ kind: 'Vehicle', title: `${selVehicle.colorName} ${selVehicle.model}`, data: vehicleData(selVehicle) }, [{ label: engine.follow ? 'Stop following' : 'Follow', primary: !engine.follow, fn: () => { if (engine.follow) engine.follow = null; else followVehicle(selVehicle!); } }, { label: 'Nearest camera', fn: () => { const v = selVehicle!; const c = cams.list.slice().sort((a, b) => a.pos.distanceTo(v.pos) - b.pos.distanceTo(v.pos))[0]; if (c) hud.openFeed(c); } }]); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  (window as unknown as { ushield: unknown }).ushield = { engine, traffic, ops, scen, cams, graph, map, hud, peds, vision };
}

/** A pedestrian path off a road into the esplanade, for the no-entry test. */
function buildPlazaPath(graph: RoadGraph, occ: Occupancy, target: THREE.Vector3): THREE.Vector3[] {
  const hit = graph.nearestEdge(target.x, target.z, (e) => !e.illegal && !e.tunnel && e.ya === 0 && e.len > 25);
  if (!hit) return [];
  const e = hit.e;
  const s = Math.max(8, Math.min(e.len - 2, hit.s));
  const lane = graph.laneOffset(e, 0);
  const at = (d: number) => new THREE.Vector3(e.ax + e.dx * d + e.lx * lane, 0, e.az + e.dz * d + e.lz * lane);
  const path: THREE.Vector3[] = [at(Math.max(0, s - 30)), at(s - 10), at(s)];
  // then straight across the kerb into the plaza, until a building is in the way
  const R = path[2];
  const dx = target.x - R.x, dz = target.z - R.z; const L = Math.hypot(dx, dz) || 1;
  for (let d = 5; d <= Math.min(L, 70); d += 5) {
    const x = R.x + (dx / L) * d, z = R.z + (dz / L) * d;
    if (occ.get(x, z) & 1) break;
    path.push(new THREE.Vector3(x, 0, z));
  }
  return path.length >= 6 ? path : [];
}

boot().catch((e) => {
  console.error(e);
  const s = document.querySelector('#ld-step');
  if (s) s.textContent = 'Failed to start: ' + (e?.message || e);
});
