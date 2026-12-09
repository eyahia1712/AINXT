import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MapData, LANE_W, MAJOR, MINOR, Occupancy } from './data';
import { RoadGraph, Edge, signalState } from '../sim/graph';
import { U, canvasTex, GeoBuilder, patch } from '../core/shaders';
import { flagTexture, makeFlagMaterial } from './nature';

export function buildLamps(map: MapData, occ: Occupancy) {
  const poles: THREE.Matrix4[] = [], flags: THREE.Matrix4[] = [];
  const flagRoads = /Jalan Ampang|Persiaran Petronas|Jalan P\. Ramlee|Jalan Pinang|Lorong Mayang/;
  for (const r of map.roads) {
    if (r.tun || !(MAJOR.has(r.h) || MINOR.has(r.h))) continue;
    const pts = r.nd.map((i) => map.roadNodes[i]);
    const half = (r.ln * LANE_W) / 2;
    const both = r.ln >= 3 || r.ow === 0;
    let acc = 14;
    let flip = false;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const ya = map.roadElev[r.nd[i - 1]], yb = map.roadElev[r.nd[i]];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 0.01) continue;
      const dx = (b[0] - a[0]) / d, dz = (b[1] - a[1]) / d;
      for (let t = 0; t < d; t += 1) {
        acc += 1;
        if (acc < 34) continue;
        acc = 0; flip = !flip;
        const y = ya + ((yb - ya) * t) / d;
        for (const side of both ? [1, -1] : [flip ? 1 : -1]) {
          const lx = dz * side, lz = -dx * side;
          const x = a[0] + dx * t + lx * (half + 0.9), z = a[1] + dz * t + lz * (half + 0.9);
          if (occ.get(x, z) & 1) continue;
          const yaw = Math.atan2(-lx, -lz); // arm reaches over the road
          const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
          poles.push(m);
          if (flagRoads.test(r.n) && Math.random() < 0.7) flags.push(m.clone());
        }
      }
    }
  }
  const pole = new THREE.CylinderGeometry(0.09, 0.14, 9, 8).translate(0, 4.5, 0);
  const arm = new THREE.CylinderGeometry(0.06, 0.06, 2.0, 6).rotateX(Math.PI / 2).translate(0, 8.9, 1.0);
  const base = new THREE.CylinderGeometry(0.22, 0.26, 0.6, 8).translate(0, 0.3, 0);
  const poleGeo = mergeGeometries([pole, arm, base].map((g) => { g.deleteAttribute('uv'); return g.toNonIndexed(); }))!;
  const poleMesh = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: '#4a4e55', metalness: 0.7, roughness: 0.45 }), poles.length);
  const headGeo = new THREE.BoxGeometry(0.42, 0.12, 0.8).translate(0, 8.82, 2.0);
  const headMat = patch(new THREE.MeshStandardMaterial({ color: '#202226', roughness: 0.4 }), {
    emissive: 'totalEmissiveRadiance += vec3(1.0,0.78,0.5) * uNight * 5.0;',
  }, 'lamphead');
  const headMesh = new THREE.InstancedMesh(headGeo, headMat, poles.length);
  // light pools: additive radial gradient on the road surface
  const poolTex = canvasTex(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  });
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: '#ffb060', transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const poolMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat, poles.length);
  const off = new THREE.Matrix4().makeTranslation(0, 0.14, 2.2).multiply(new THREE.Matrix4().makeScale(17, 1, 17));
  poles.forEach((m, i) => {
    poleMesh.setMatrixAt(i, m); headMesh.setMatrixAt(i, m);
    poolMesh.setMatrixAt(i, m.clone().multiply(off));
  });
  poleMesh.castShadow = true;
  poolMesh.renderOrder = 5;
  // Jalur Gemilang bunting on lamp posts
  const flagGeo = new THREE.PlaneGeometry(1.5, 0.75, 8, 4).translate(0.75, 0, 0);
  const flagMesh = new THREE.InstancedMesh(flagGeo, makeFlagMaterial(flagTexture(), 0.18), flags.length);
  const fo = new THREE.Matrix4().makeTranslation(0.12, 6.4, 0);
  flags.forEach((m, i) => flagMesh.setMatrixAt(i, m.clone().multiply(fo)));
  const group = new THREE.Group();
  group.add(poleMesh, headMesh, poolMesh, flagMesh);
  return { group, poolMat, count: poles.length };
}

export interface SignalHead { edge: Edge; ctl: number; group: number }
export function buildSignals(graph: RoadGraph) {
  const heads: SignalHead[] = [];
  const mats: THREE.Matrix4[] = [];
  const zebra = new GeoBuilder({});
  for (const ctl of graph.signals) for (const ei of ctl.edges) {
    const e = graph.edges[ei];
    const s = e.stopAt;
    const outer = e.twoWay ? e.lanes * LANE_W : (e.lanes * LANE_W) / 2;
    const inner = e.twoWay ? 0 : -(e.lanes * LANE_W) / 2;
    const px = e.ax + e.dx * s, pz = e.az + e.dz * s;
    // pole on the kerb (left side), head faces oncoming traffic
    const x = px + e.lx * (outer + 0.7), z = pz + e.lz * (outer + 0.7);
    const yaw = Math.atan2(-e.dx, -e.dz);
    mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
    heads.push({ edge: e, ctl: ctl.i, group: e.group });
    // stop line + zebra crossing
    const y = 0.1;
    const strip = (s0: number, s1: number, kind: number) => {
      const a0x = e.ax + e.dx * s0, a0z = e.az + e.dz * s0, a1x = e.ax + e.dx * s1, a1z = e.az + e.dz * s1;
      const v = [
        [a0x + e.lx * inner, a0z + e.lz * inner, 0, s0], [a0x + e.lx * outer, a0z + e.lz * outer, outer - inner, s0],
        [a1x + e.lx * outer, a1z + e.lz * outer, outer - inner, s1], [a1x + e.lx * inner, a1z + e.lz * inner, 0, s1],
      ].map(([vx, vz, u, w]) => zebra.v(vx, y, vz, 0, 1, 0, u + kind * 100, w));
      zebra.quad(v[0], v[3], v[2], v[1]);
      zebra.quad(v[0], v[1], v[2], v[3]);
    };
    strip(s - 0.25, s + 0.25, 0);
    if (e.len - s > 5) strip(s + 1.2, Math.min(e.len - 0.5, s + 4.6), 1);
  }
  const housing = new THREE.BoxGeometry(0.42, 1.25, 0.3).translate(0, 4.7, 0);
  const pole = new THREE.CylinderGeometry(0.08, 0.1, 4.1, 8).translate(0, 2.05, 0);
  const geo = mergeGeometries([housing, pole].map((g) => { g.deleteAttribute('uv'); return g.toNonIndexed(); }))!;
  const poleMesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.6, metalness: 0.4 }), Math.max(1, mats.length));
  const lampGeo = new THREE.CircleGeometry(0.13, 14);
  const lampMesh = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), Math.max(1, mats.length * 3));
  const offs = [5.08, 4.7, 4.32].map((y) => new THREE.Matrix4().makeTranslation(0, y, 0.16));
  mats.forEach((m, i) => {
    poleMesh.setMatrixAt(i, m);
    for (let k = 0; k < 3; k++) lampMesh.setMatrixAt(i * 3 + k, m.clone().multiply(offs[k]));
  });
  poleMesh.count = mats.length; lampMesh.count = mats.length * 3;
  const c = new THREE.Color();
  const update = (t: number) => {
    heads.forEach((h, i) => {
      const st = signalState(graph.signals[h.ctl], h.group, t);
      lampMesh.setColorAt(i * 3, c.setRGB(st === 'red' ? 4 : 0.08, st === 'red' ? 0.12 : 0.01, st === 'red' ? 0.08 : 0.01));
      lampMesh.setColorAt(i * 3 + 1, c.setRGB(st === 'amber' ? 4 : 0.08, st === 'amber' ? 1.8 : 0.05, 0.0));
      lampMesh.setColorAt(i * 3 + 2, c.setRGB(0.0, st === 'green' ? 4 : 0.06, st === 'green' ? 1.6 : 0.03));
    });
    if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;
  };
  update(0);
  const zmat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, transparent: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), {
    vHead: 'attribute vec2 aUv; varying vec2 vZ;', vBody: 'vZ = aUv;', fHead: 'varying vec2 vZ;',
    color: `
      float kind = floor(vZ.x/100.0); float u = vZ.x - kind*100.0;
      float a = 1.0;
      if (kind > 0.5) a = step(0.5, fract(u/1.1));
      diffuseColor.rgb = vec3(0.85);
      diffuseColor.a = a * (0.8 + 0.2*vnoise(vW.xz*5.0)) * (1.0 - uXray*0.8);
    `,
  }, 'zebra');
  const zmesh = new THREE.Mesh(zebra.build(), zmat);
  zmesh.renderOrder = 4;
  const group = new THREE.Group();
  group.add(poleMesh, lampMesh, zmesh);
  return { group, update, heads };
}

// ---------------- Variable Message Signs ----------------
export interface VMS { id: string; edge: Edge; mesh: THREE.Group; tex: THREE.CanvasTexture; canvas: HTMLCanvasElement; lines: string[]; tone: 'info' | 'warn' | 'alert'; road: string; pos: THREE.Vector3 }
export function drawVMS(v: VMS, lines: string[], tone: VMS['tone']) {
  v.lines = lines; v.tone = tone;
  const c = v.canvas.getContext('2d')!;
  const W = v.canvas.width, H = v.canvas.height;
  c.fillStyle = '#050505'; c.fillRect(0, 0, W, H);
  // LED dot matrix
  const col = tone === 'alert' ? '#ff3b30' : tone === 'warn' ? '#ffb020' : '#ffcf5a';
  c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = '700 54px "Archivo Narrow", "Arial Narrow", Arial, sans-serif';
  const n = lines.length;
  lines.forEach((l, i) => c.fillText(l, W / 2, (H / (n + 1)) * (i + 1) + 2, W - 30));
  c.globalCompositeOperation = 'destination-in';
  c.fillStyle = '#000';
  for (let y = 0; y < H; y += 6) for (let x = 0; x < W; x += 6) c.fillRect(x, y, 5, 5);
  c.globalCompositeOperation = 'source-over';
  v.tex.needsUpdate = true;
}
export function buildVMS(graph: RoadGraph, specs: { id: string; road: RegExp; near: [number, number] }[]) {
  const list: VMS[] = [];
  const group = new THREE.Group();
  for (const sp of specs) {
    const hit = graph.nearestEdge(sp.near[0], sp.near[1], (e) => !e.illegal && sp.road.test(e.name) && e.len > 12 && e.ya === 0 && e.yb === 0);
    if (!hit) continue;
    const e = hit.e;
    const s = Math.min(e.len - 4, Math.max(4, hit.s));
    const width = e.twoWay ? e.lanes * LANE_W : e.lanes * LANE_W;
    const centreOff = e.twoWay ? (e.lanes * LANE_W) / 2 : 0;
    const cx = e.ax + e.dx * s + e.lx * centreOff, cz = e.az + e.dz * s + e.lz * centreOff;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = Math.atan2(-e.dx, -e.dz); // board faces oncoming traffic
    const steel = new THREE.MeshStandardMaterial({ color: '#8d9299', metalness: 0.8, roughness: 0.4 });
    const span = width + 3;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7.4, 10), steel);
      post.position.set((sx * span) / 2, 3.7, 0); g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.4, 0.4), steel); beam.position.set(0, 7.2, 0); g.add(beam);
    const canvas = document.createElement('canvas'); canvas.width = 768; canvas.height = 192;
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const box = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.9, 0.5), new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.5 }));
    box.position.set(0, 6.0, 0); g.add(box);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.7), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) }));
    face.position.set(0, 6.0, 0.26); g.add(face);
    g.traverse((o) => { o.userData.pickKind = 'vms'; o.userData.vmsId = sp.id; });
    const v: VMS = { id: sp.id, edge: e, mesh: g, tex, canvas, lines: [], tone: 'info', road: e.name, pos: new THREE.Vector3(cx, 6, cz) };
    drawVMS(v, ['U-SHIELD · KLCC', 'DRIVE SAFELY'], 'info');
    list.push(v); group.add(g);
  }
  return { group, list };
}

void U;
