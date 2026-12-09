import * as THREE from 'three';
import { Batch, facadeMaterial, solidMaterial, glowMaterial, rrShape, slab, canvasTex, rng, pick, mat4, WIN, G } from './kit';
import { ROADS, JUNCTIONS, BLOCKS, EXT, WALK, XWALK, STOP_GAP, Road, block } from './layout';

export interface SignalHead { jid: string; axis: 'x' | 'z'; idx: number }          // idx = first of 3 instances (r, a, g)
export interface CamMount { id: string; jid: string; pos: THREE.Vector3; dir: THREE.Vector3; range: number; fov: number }
export interface VmsBoard { id: string; tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D; mat: THREE.MeshStandardMaterial }

export interface World {
  group: THREE.Group;
  signalLamps: THREE.InstancedMesh;
  heads: SignalHead[];
  stopBars: THREE.InstancedMesh;
  bars: { jid: string; axis: 'x' | 'z'; idx: number }[];
  cams: CamMount[];
  vms: VmsBoard[];
  lampPools: THREE.Mesh;
  water: THREE.Mesh;
  mast: THREE.Vector3;
  firePoint: THREE.Vector3;
  pickables: THREE.Object3D[];
}

export const PAL = {
  peach: '#f7c6a0', butter: '#f9dc84', mint: '#a6dcc4', sky: '#9ccbf0', coral: '#f39b8a', lilac: '#c6b4ec', sand: '#efe3cd',
  terracotta: '#e3825f', teal: '#5fb4a8', white: '#f6f4ef', cream: '#f3e9d5', rose: '#f5b3c2', sage: '#bcd3a1', ochre: '#ebb348',
  navy: '#36507a', slate: '#5c6874', saffron: '#ffc300', orange: '#ff6a13',
};

const R = rng(1912);

function signTexture(text: string, bg: string, fg: string, w = 512, h = 128, font = 800) {
  const t = canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = h * 0.56;
    g.font = `${font} ${size}px Archivo, Arial, sans-serif`;
    while (g.measureText(text).width > w * 0.88 && size > 10) { size -= 2; g.font = `${font} ${size}px Archivo, Arial, sans-serif`; }
    g.fillText(text, w / 2, h / 2 + 2);
  });
  return t;
}

function signMesh(text: string, bg: string, fg: string, w: number, h: number, glow = 0.6) {
  const tex = signTexture(text, bg, fg, 512, Math.round(512 * h / w));
  const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.05, roughness: 0.6 });
  m.userData.night = glow;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  return mesh;
}

export function buildWorld(): World {
  const group = new THREE.Group();
  const fac = new Batch(true), solid = new Batch(), glow = new Batch(), white = new Batch(), yellow = new Batch(), fence = new Batch(), leaves = new Batch();
  const signs: THREE.Mesh[] = [];
  const pickables: THREE.Object3D[] = [];

  // ───────────────────────── textures ─────────────────────────
  const asphaltTex = canvasTex(512, 512, (g) => {
    g.fillStyle = '#7a7e86'; g.fillRect(0, 0, 512, 512);
    const id = g.getImageData(0, 0, 512, 512); const d = id.data;
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 34 + (Math.random() < 0.02 ? 30 : 0); d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(id, 0, 0);
    g.globalAlpha = 0.05; g.fillStyle = '#000';
    for (let i = 0; i < 14; i++) { g.beginPath(); g.ellipse(Math.random() * 512, Math.random() * 512, 30 + Math.random() * 70, 20 + Math.random() * 40, Math.random() * 3, 0, 7); g.fill(); }
  });
  asphaltTex.wrapS = asphaltTex.wrapT = THREE.RepeatWrapping; asphaltTex.repeat.set(1 / 9, 1 / 9);
  const paveTex = canvasTex(256, 256, (g) => {
    g.fillStyle = '#e4ddd0'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const v = 214 + Math.floor(Math.random() * 22);
      g.fillStyle = `rgb(${v + 6},${v},${v - 10})`;
      g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    }
  });
  paveTex.wrapS = paveTex.wrapT = THREE.RepeatWrapping; paveTex.repeat.set(1 / 2.4, 1 / 2.4);
  const grassTex = canvasTex(256, 256, (g) => {
    g.fillStyle = '#8fc26e'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? 'rgba(70,130,60,0.25)' : 'rgba(190,225,130,0.25)'; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  });
  grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping; grassTex.repeat.set(1 / 6, 1 / 6);
  const sideTex = canvasTex(8, 512, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, '#3a3d43'); gr.addColorStop(0.035, '#3a3d43'); gr.addColorStop(0.036, '#b9ad97'); gr.addColorStop(0.09, '#cfc3ad');
    gr.addColorStop(0.35, '#e7dfd0'); gr.addColorStop(1, '#efe9de');
    g.fillStyle = gr; g.fillRect(0, 0, 8, 512);
  });
  sideTex.wrapS = sideTex.wrapT = THREE.RepeatWrapping; sideTex.repeat.set(1, 1 / 8);

  const asphalt = new THREE.MeshStandardMaterial({ map: asphaltTex, color: '#6c7079', roughness: 0.94 });
  const plinthSide = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 1 });
  const paveMat = new THREE.MeshStandardMaterial({ map: paveTex, roughness: 0.9 });
  const kerbMat = new THREE.MeshStandardMaterial({ color: '#d2ccc0', roughness: 0.85 });
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 });

  // ───────────────────────── plinth ─────────────────────────
  const plinth = new THREE.Mesh(slab(rrShape(EXT.x0, EXT.z0, EXT.x1, EXT.z1, [6, 6, 6, 6]), 0, 8), [asphalt, plinthSide]);
  plinth.receiveShadow = true;
  group.add(plinth);

  // ───────────────────────── blocks & lots ─────────────────────────
  const lotInset = (b: typeof BLOCKS[number]) => ({
    x0: b.x0 + (b.x0 <= EXT.x0 ? 0 : WALK), x1: b.x1 - (b.x1 >= EXT.x1 ? 0 : WALK),
    z0: b.z0 + (b.z0 <= EXT.z0 ? 0 : WALK), z1: b.z1 - (b.z1 >= EXT.z1 ? 0 : WALK),
  });
  for (const b of BLOCKS) {
    const m = new THREE.Mesh(slab(rrShape(b.x0, b.z0, b.x1, b.z1, b.r), 0.18, 0.6), [paveMat, kerbMat]);
    m.receiveShadow = true; group.add(m);
  }
  const LOT_TOP = 0.24;
  const lot = (id: string, kind: 'grass' | 'plaza' | 'gravel' | 'park', pad = 0) => {
    const b = block(id); const L = lotInset(b);
    const rr = b.r.map(r => r === 6 ? 6 : r === 0 ? 0 : 2) as [number, number, number, number];
    const g = slab(rrShape(L.x0 + pad, L.z0 + pad, L.x1 - pad, L.z1 - pad, rr), LOT_TOP, 0.1);
    if (kind === 'grass' || kind === 'park') { const m = new THREE.Mesh(g, [grassMat, kerbMat]); m.receiveShadow = true; group.add(m); }
    else solid.add(g, kind === 'gravel' ? '#cfc8b9' : '#ebe4d6');
    return L;
  };

  // ───────────────────────── roads: medians & markings ─────────────────────────
  const rectA = (bt: Batch, r: Road, a0: number, a1: number, b0: number, b1: number, y = 0.012, col = '#ffffff') => {
    const w = Math.abs(a1 - a0), d = Math.abs(b1 - b0); if (w < 0.01 || d < 0.01) return;
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
    const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
    if (r.axis === 'x') bt.add(g, col, mat4(ca, y, cb, 0, w, 1, d)); else bt.add(g, col, mat4(cb, y, ca, 0, d, 1, w));
  };
  const at3 = (r: Road, a: number, b: number, y = 0): [number, number, number] => r.axis === 'x' ? [a, y, b] : [b, y, a];

  const arrowShape = (() => {
    const s = new THREE.Shape();
    s.moveTo(0, 2.6); s.lineTo(0.75, 1.3); s.lineTo(0.22, 1.3); s.lineTo(0.22, -2.2); s.lineTo(-0.22, -2.2); s.lineTo(-0.22, 1.3); s.lineTo(-0.75, 1.3); s.closePath();
    const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); return g;   // points toward -z
  })();

  for (const r of ROADS) {
    const crosses = [...r.cross].sort((p, q) => p.at - q.at);
    const cuts: [number, number][] = [];
    let a = r.from;
    for (const x of crosses) { cuts.push([a, x.at - x.half - XWALK - 0.9]); a = x.at + x.half + XWALK + 0.9; }
    cuts.push([a, r.to]);
    const sideOf = (dir: 1 | -1) => (r.axis === 'x' ? -dir : dir);

    for (const [s0, s1] of cuts) {
      // edge lines (white) + kerbside double yellow on approaches
      for (const sg of [-1, 1]) rectA(white, r, s0, s1, r.c + sg * (r.half - 0.45), r.c + sg * (r.half - 0.3));
      if (r.med > 0) {
        // raised median with shrubs and palms
        const L = Math.abs(s1 - s0) - 0.6; if (L > 2) {
          const ca = (s0 + s1) / 2; const hw = r.med / 2;
          const sh = r.axis === 'x' ? rrShape(ca - L / 2, r.c - hw, ca + L / 2, r.c + hw, [hw, hw, hw, hw]) : rrShape(r.c - hw, ca - L / 2, r.c + hw, ca + L / 2, [hw, hw, hw, hw]);
          const m = new THREE.Mesh(slab(sh, 0.2, 0.4), [grassMat, kerbMat]); m.receiveShadow = true; group.add(m);
          for (let t = s0 + 4; t < s1 - 3; t += 3.2) {
            const [x, , z] = at3(r, t, r.c);
            const g = new THREE.IcosahedronGeometry(0.7, 0); solid.add(g, R() < 0.5 ? '#5e9c4e' : '#76ad55', mat4(x, 0.55, z, R() * 3, 1, 0.65, 1));
          }
          for (let t = s0 + 9; t < s1 - 6; t += 18) { const [x, , z] = at3(r, t, r.c); palm(solid, leaves, x, z, 7 + R() * 2); }
        }
      } else {
        // double white centre line
        for (const sg of [-1, 1]) rectA(white, r, s0, s1, r.c + sg * 0.12, r.c + sg * 0.28);
      }
      for (const dir of [1, -1] as const) {
        const side = sideOf(dir);
        for (let i = 0; i < r.lanes - 1; i++) {
          const b = r.c + side * (r.med / 2 + r.lw * (i + 1));
          // solid near the stop line, dashed elsewhere
          const stopEnd = dir === 1 ? s1 : s0;
          const solidLen = 20;
          const dStart = dir === 1 ? s0 : s0 + solidLen, dEnd = dir === 1 ? s1 - solidLen : s1;
          const nearStop = crosses.some(x => Math.abs(x.at - stopEnd) < x.half + XWALK + 2);
          const e0 = nearStop ? dStart : s0, e1 = nearStop ? dEnd : s1;
          for (let t = e0 + 1; t < e1 - 3; t += 9) rectA(white, r, t, Math.min(t + 3, e1), b - 0.07, b + 0.07);
          if (nearStop) dir === 1 ? rectA(white, r, s1 - solidLen, s1, b - 0.07, b + 0.07) : rectA(white, r, s0, s0 + solidLen, b - 0.07, b + 0.07);
        }
      }
    }
    // per crossing: stop lines, zebras, arrows, kerbside yellow
    for (const x of crosses) {
      for (const dir of [1, -1] as const) {
        const side = sideOf(dir);
        const stopA = x.at - dir * (x.half + STOP_GAP);
        const b0 = r.c + side * r.med / 2 + side * 0.1, b1 = r.c + side * (r.half - 0.3);
        rectA(white, r, stopA - dir * 0.0, stopA - dir * 0.45, Math.min(b0, b1), Math.max(b0, b1));
        // arrows in each lane, 14 m before the stop line
        for (let i = 0; i < r.lanes; i++) {
          const bc = r.c + side * (r.med / 2 + r.lw * (i + 0.5));
          const [ax, , az] = at3(r, stopA - dir * 14, bc, 0.013);
          const heading = r.axis === 'x' ? (dir > 0 ? -Math.PI / 2 : Math.PI / 2) : (dir > 0 ? Math.PI : 0);
          white.add(arrowShape, '#ffffff', mat4(ax, 0.013, az, heading));
        }
        // kerbside double yellow (no stopping) on the last 30 m
        const bk = r.c + side * (r.half - 0.62);
        rectA(yellow, r, stopA - dir * 30, stopA - dir * 0.5, bk - 0.06, bk + 0.06, 0.013, '#f3c236');
        rectA(yellow, r, stopA - dir * 30, stopA - dir * 0.5, bk - 0.26, bk - 0.14, 0.013, '#f3c236');
      }
      for (const sg of [-1, 1]) {
        const a0 = x.at + sg * (x.half + 0.6), a1 = x.at + sg * (x.half + 0.6 + XWALK);
        for (let b = r.c - r.half + 0.7; b < r.c + r.half - 0.5; b += 1.2) rectA(white, r, a0, a1, b, b + 0.6);
      }
    }
  }
  // yellow box at the two main junctions
  for (const j of JUNCTIONS.filter(j => j.id === 'JCT-01' || j.id === 'JCT-03')) {
    const x0 = j.x - j.hx + 0.6, x1 = j.x + j.hx - 0.6, z0 = j.z - j.hz + 0.6, z1 = j.z + j.hz - 0.6;
    const r0 = ROADS[0];
    const line = (ax: number, az: number, bx: number, bz: number) => {
      const len = Math.hypot(bx - ax, bz - az); const g = new THREE.PlaneGeometry(len, 0.16); g.rotateX(-Math.PI / 2);
      yellow.add(g, '#f3c236', mat4((ax + bx) / 2, 0.012, (az + bz) / 2, -Math.atan2(bz - az, bx - ax)));
    };
    line(x0, z0, x1, z0); line(x1, z0, x1, z1); line(x1, z1, x0, z1); line(x0, z1, x0, z0);
    for (let k = -30; k < 30; k += 3.2) {
      // diagonal hatch lines clipped to the box
      const pts: [number, number][] = [];
      const c = k; // line: z - z0 = (x - x0) + c
      const cand: [number, number][] = [[x0, z0 + c], [x1, z0 + (x1 - x0) + c], [x0 + (-c), z0], [x0 + (z1 - z0 - c), z1]];
      for (const [px, pz] of cand) if (px >= x0 - 1e-3 && px <= x1 + 1e-3 && pz >= z0 - 1e-3 && pz <= z1 + 1e-3) pts.push([px, pz]);
      if (pts.length >= 2) line(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
    }
    void r0;
  }
  // manholes
  for (let i = 0; i < 26; i++) {
    const r = pick(R, ROADS); const a = r.from + 10 + R() * (r.to - r.from - 20); const b = r.c + (R() - 0.5) * r.half * 1.6;
    if (r.cross.some(x => Math.abs(x.at - a) < x.half + 8)) continue;
    const g = new THREE.CylinderGeometry(0.42, 0.42, 0.02, 14);
    solid.add(g, '#4a4d52', mat4(...(r.axis === 'x' ? [a, 0.01, b] as const : [b, 0.01, a] as const)));
  }

  // ───────────────────────── street furniture ─────────────────────────
  const lampPositions: [number, number][] = [];
  for (const r of ROADS) {
    for (const sg of [-1, 1]) {
      const bKerb = r.c + sg * (r.half + 0.75), bTree = r.c + sg * (r.half + 2.6);
      for (let a = r.from + 6; a < r.to - 4; a += 1) {
        const nearJ = r.cross.some(x => Math.abs(x.at - a) < x.half + XWALK + 6);
        const nearOther = ROADS.some(o => o.axis !== r.axis && Math.abs(o.c - a) < o.half + 4);
        if (nearJ || nearOther) continue;
        const k = Math.round(a - r.from);
        if (k % 30 === 12) {
          const [x, , z] = at3(r, a, bKerb); lamp(solid, glow, x, z, r.axis === 'x' ? (sg < 0 ? -Math.PI / 2 : Math.PI / 2) : (sg < 0 ? 0 : Math.PI)); lampPositions.push([...at3(r, a, r.c + sg * (r.half - 3))].filter((_, i) => i !== 1) as [number, number]);
        } else if (k % 15 === 4) {
          const [x, , z] = at3(r, a, bTree); tree(solid, leaves, x, z, 0.8 + R() * 0.5);
        }
      }
    }
  }

  // ───────────────────────── traffic signals & AI cameras ─────────────────────────
  const heads: SignalHead[] = [];
  const cams: CamMount[] = [];
  const lampSpots: THREE.Matrix4[] = []; const lampCols: THREE.Color[] = [];
  const barMats: THREE.Matrix4[] = []; const bars: { jid: string; axis: 'x' | 'z'; idx: number }[] = [];
  const hood = (x: number, y: number, z: number, ry: number) => {
    // signal housing: back plate + body; three lamps facing local +x
    solid.box(0.42, 1.25, 0.42, '#23262b', x, y - 0.62, z, ry);
    solid.box(0.06, 1.5, 0.66, '#111316', x - Math.cos(ry) * 0.24, y - 0.75, z + Math.sin(ry) * 0.24, ry);
    for (let k = 0; k < 3; k++) {
      const yy = y - 0.24 - k * 0.38;
      lampSpots.push(mat4(x + Math.cos(ry) * 0.22, yy, z - Math.sin(ry) * 0.22, ry));
    }
  };
  let camN = 0;
  for (const j of JUNCTIONS) {
    for (const r of ROADS) {
      const x = r.cross.find(c => c.jid === j.id); if (!x) continue;
      for (const dir of [1, -1] as const) {
        const side = r.axis === 'x' ? -dir : dir;
        const a = x.at - dir * (x.half + 2.4);
        const b = r.c + side * (r.half + 1.1);
        const [px, , pz] = at3(r, a, b);
        // pole + mast arm over the approach lanes
        const armLen = r.half - r.med / 2 - 1.2;
        solid.add(new THREE.CylinderGeometry(0.16, 0.2, 7.2, 10), '#2b2f35', mat4(px, 3.6, pz));
        const armDir = new THREE.Vector3(...at3(r, 0, -side)).normalize();
        const ax = px + armDir.x * armLen / 2, az = pz + armDir.z * armLen / 2;
        solid.add(new THREE.CylinderGeometry(0.09, 0.11, armLen, 8), '#2b2f35', mat4(ax, 6.6, az, r.axis === 'x' ? 0 : Math.PI / 2, 1, 1, 1, Math.PI / 2, 0));
        // heads face the approaching traffic: local +x of hood -> -dir along road axis
        const ry = r.axis === 'x' ? (dir > 0 ? Math.PI : 0) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
        const idx = lampSpots.length;
        hood(px - armDir.x * 0, 3.9, pz, ry);
        const hx = px + armDir.x * (armLen - 0.4), hz = pz + armDir.z * (armLen - 0.4);
        hood(hx, 6.45, hz, ry);
        heads.push({ jid: j.id, axis: r.axis, idx });
        heads.push({ jid: j.id, axis: r.axis, idx: idx + 3 });
        // light bar painted on the stop line: shows the approach's signal from any camera angle
        {
          const stopA = x.at - dir * (x.half + STOP_GAP);
          const bb0 = r.c + side * (r.med / 2 + 0.15), bb1 = r.c + side * (r.half - 0.35);
          const ca = stopA - dir * 0.4, cb = (bb0 + bb1) / 2, wa = 0.75, wb = Math.abs(bb1 - bb0);
          barMats.push(r.axis === 'x' ? mat4(ca, 0.03, cb, 0, wa, 1, wb) : mat4(cb, 0.03, ca, 0, wb, 1, wa));
          bars.push({ jid: j.id, axis: r.axis, idx: barMats.length - 1 });
        }
        // AI camera on top of the pole, looking upstream at the approach
        const look = new THREE.Vector3(...at3(r, -dir, 0)).normalize();
        const cpos = new THREE.Vector3(px + armDir.x * 1.2, 7.35, pz + armDir.z * 1.2);
        solid.add(new THREE.BoxGeometry(0.9, 0.32, 0.36), '#f4f4f2', mat4(cpos.x, cpos.y, cpos.z, Math.atan2(-look.z, look.x)));
        glow.add(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12), '#13d4f0', mat4(cpos.x + look.x * 0.47, cpos.y, cpos.z + look.z * 0.47, Math.atan2(-look.z, look.x), 1, 1, 1, 0, Math.PI / 2));
        solid.add(new THREE.BoxGeometry(0.1, 0.4, 0.1), '#2b2f35', mat4(cpos.x, cpos.y - 0.3, cpos.z));
        cams.push({ id: `CAM-${String(++camN).padStart(2, '0')}`, jid: j.id, pos: cpos.clone().add(new THREE.Vector3(0, 0, 0)), dir: look, range: 44, fov: 0.62 });
      }
    }
  }
  const lampGeo = new THREE.CircleGeometry(0.15, 16); lampGeo.rotateY(Math.PI / 2);
  const signalLamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), lampSpots.length);
  lampSpots.forEach((m, i) => { signalLamps.setMatrixAt(i, m); signalLamps.setColorAt(i, new THREE.Color('#222')); });
  void lampCols;
  group.add(signalLamps);
  const barGeo = new THREE.PlaneGeometry(1, 1); barGeo.rotateX(-Math.PI / 2);
  const stopBars = new THREE.InstancedMesh(barGeo, new THREE.MeshBasicMaterial({ toneMapped: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), barMats.length);
  barMats.forEach((m, i) => { stopBars.setMatrixAt(i, m); stopBars.setColorAt(i, new THREE.Color('#ff3b30')); });
  stopBars.renderOrder = 2; group.add(stopBars);

  // ───────────────────────── gantries + VMS ─────────────────────────
  const vms: VmsBoard[] = [];
  const gantry = (id: string, gx: number, face: 1 | -1, zA: number, zB: number, withCams: boolean) => {
    const r = ROADS[0];
    for (const z of [zA, zB]) {
      solid.add(new THREE.CylinderGeometry(0.22, 0.26, 7.4, 10), '#c9ccd0', mat4(gx, 3.7, z));
      solid.box(0.9, 0.3, 0.9, '#b7bbc0', gx, 0.18, z);
    }
    const span = Math.abs(zB - zA);
    solid.box(0.5, 0.5, span, '#c9ccd0', gx, 7.0, (zA + zB) / 2);
    solid.box(0.3, 0.3, span, '#c9ccd0', gx, 6.2, (zA + zB) / 2);
    // VMS board over the lanes of the facing direction
    const zc = face < 0 ? -(r.med / 2 + r.lanes * r.lw / 2) : (r.med / 2 + r.lanes * r.lw / 2);
    solid.box(0.4, 2.1, 8.6, '#1a1d22', gx, 4.6, zc);
    const W = 1024, H = 256;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d')!;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.9, roughness: 0.5, toneMapped: false });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.8), mat);
    p.position.set(gx + face * 0.21, 5.65, zc);
    p.rotation.y = face < 0 ? -Math.PI / 2 : Math.PI / 2;
    group.add(p);
    vms.push({ id, tex, ctx, mat });
    if (withCams) for (let i = 0; i < 3; i++) {
      const z = -(r.med / 2 + r.lw * (i + 0.5));
      solid.box(0.8, 0.34, 0.36, '#f4f4f2', gx - 0.4, 6.55, z, 0);
      glow.add(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 12), '#13d4f0', mat4(gx - 0.82, 6.72, z, 0, 1, 1, 1, 0, Math.PI / 2));
    }
  };
  gantry('VMS-W', -86, -1, -12.6, -0.8, true);   // over eastbound, read by traffic coming from the west
  gantry('VMS-E', 22, 1, 0.8, 12.6, false);      // over westbound, read by traffic coming from the east
  cams.push({ id: 'CAM-SPD', jid: 'JCT-01', pos: new THREE.Vector3(-86.8, 6.6, -6), dir: new THREE.Vector3(-1, 0, 0), range: 40, fov: 0.55 });

  // ───────────────────────── buildings ─────────────────────────
  const B = { fac, solid, glow, leaves };

  // N-W: Balai Bomba (fire station) + apartments
  {
    const L = lot('NW', 'plaza');
    fireStation(B, -80, -86, signs);
    apartment(B, { x: -103, z: -86, w: 14, d: 16, floors: 7, color: PAL.peach, accent: '#d98b62', bal: '#ffffff' });
    void L;
  }
  // N-C: colourful shophouse row facing Jalan Pinang
  {
    lot('NC', 'plaza');
    shophouseRow(B, -38, -73.6, 12, 6.2, 1, signs);
  }
  // N-E: Balai Polis + small office
  {
    lot('NE', 'plaza');
    policeStation(B, 74, -86, signs);
    tower(B, { x: 100, z: -85, w: 16, d: 18, floors: 6, color: PAL.sky, accent: '#4f86b8', style: WIN.ribbon, bay: 3.2, roof: 'mech' });
  }
  // M-W: glass office tower + mid-rise
  {
    lot('MW', 'plaza');
    tower(B, { x: -88, z: -36, w: 22, d: 22, floors: 12, color: '#7cc3bd', accent: '#2f7f78', style: WIN.curtain, bay: 2.4, roof: 'crown', podium: { color: PAL.white, awning: PAL.saffron } });
    tower(B, { x: -66, z: -22, w: 12, d: 14, floors: 5, color: PAL.butter, accent: '#d6a536', style: WIN.punched, bay: 2.6, roof: 'mech', podium: { color: PAL.cream, awning: '#e2574c' } });
    tower(B, { x: -66, z: -43, w: 12, d: 12, floors: 4, color: PAL.coral, accent: '#c96a5a', style: WIN.punched, bay: 2.8, roof: 'garden' });
  }
  // M-C: plaza park + U-5G hub + café
  {
    lot('MC', 'park', 0);
    park(B, signs);
  }
  // M-E: TNB-style substation (fire scene)
  const firePoint = new THREE.Vector3(77, 3.6, -36);
  {
    const L = lot('ME', 'gravel');
    substation(B, fence, L, signs);
  }
  // S-W: residential towers with balconies
  {
    const L = lot('SW', 'grass');
    apartment(B, { x: -95, z: 32, w: 16, d: 14, floors: 9, color: PAL.lilac, accent: '#8c74c6', bal: '#ffffff' });
    apartment(B, { x: -70, z: 30, w: 14, d: 14, floors: 6, color: PAL.mint, accent: '#4ea283', bal: '#ffffff' });
    apartment(B, { x: -95, z: 64, w: 16, d: 16, floors: 11, color: PAL.rose, accent: '#d17a8d', bal: '#ffffff' });
    apartment(B, { x: -70, z: 66, w: 14, d: 16, floors: 7, color: PAL.butter, accent: '#d1a237', bal: '#ffffff' });
    for (let z = L.z0 + 6; z < L.z1 - 4; z += 9) tree(solid, leaves, -82.5, z, 1.1);
    playground(B, -82, 48);
  }
  // S-C: hospital
  lot('SC', 'plaza');
  hospital(B, signs);
  // S-E: shophouses + offices
  {
    const L = lot('SE', 'plaza');
    shophouseRow(B, 60, 16.4, 5, 6.2, -1, signs);
    tower(B, { x: 101, z: 28, w: 16, d: 18, floors: 8, color: PAL.terracotta, accent: '#b25a3d', style: WIN.ribbon, bay: 3, roof: 'tanks', podium: { color: PAL.cream, awning: PAL.teal } });
    tower(B, { x: 72, z: 62, w: 26, d: 18, floors: 5, color: PAL.sand, accent: '#c4a77d', style: WIN.punched, bay: 2.6, roof: 'garden' });
    tower(B, { x: 100, z: 66, w: 14, d: 22, floors: 10, color: PAL.navy, accent: '#22385a', style: WIN.curtain, bay: 2.2, roof: 'crown' });
    for (let x = L.x0 + 4; x < 90; x += 8) tree(solid, leaves, x, 45, 1);
  }

  // bus stop on Jalan Ampang outside the hospital
  busStop(B, 14, 13.8, signs);

  // ───────────────────────── sponsor billboards ─────────────────────────
  const photo = (url: string) => { const t = new THREE.TextureLoader().load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const umAd = photo('./brand/umobile-5g.jpg'), kdAd = photo('./brand/kd.jpg');
  const umBanner = ultra5gBanner();
  billboard(group, solid, glow, umAd, { x: 32, y: 3.6, z: -20, ry: 0.45, w: 12.8, h: 7.2, legs: 'ground' });
  billboard(group, solid, glow, kdAd, { x: -33, y: 3.4, z: -47, ry: 0.45, w: 11.4, h: 6, legs: 'ground' });
  billboard(group, solid, glow, umBanner, { x: 0, y: 12.6, z: -80.5, ry: 0, w: 14, h: 4.375, legs: 'roof', roofY: 11.3, back: umBanner });
  billboard(group, solid, glow, umAd, { x: 101, y: 34.8, z: 33.5, ry: 0.29, w: 10.7, h: 6, legs: 'roof', roofY: 33.3, back: umAd });

  // ───────────────────────── assemble ─────────────────────────
  const facM = facadeMaterial();
  group.add(fac.build(facM));
  group.add(solid.build(solidMaterial()));
  const leafMat = solidMaterial(0.9); leafMat.side = THREE.DoubleSide;
  group.add(leaves.build(leafMat));
  group.add(glow.build(glowMaterial(0.25, 1.7), 'none'));
  const wm = white.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'receive');
  wm.material = new THREE.MeshStandardMaterial({ color: '#f6f4ee', roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  group.add(wm);
  const ym = yellow.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'receive');
  group.add(ym);
  const fm = fence.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, transparent: true, opacity: 0.55, depthWrite: false }), 'none');
  group.add(fm);
  for (const s of signs) group.add(s);

  // night light pools under the lamps
  const poolTex = canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,214,150,0.9)'); gr.addColorStop(0.5, 'rgba(255,190,120,0.25)'); gr.addColorStop(1, 'rgba(255,180,110,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
  const pools = new THREE.Mesh((() => { const gs = lampPositions.map(([x, z]) => { const g = new THREE.PlaneGeometry(14, 14); g.rotateX(-Math.PI / 2); g.translate(x, 0.05, z); return g; }); return mergeAll(gs); })(), poolMat);
  group.add(pools);

  // fountain water
  const water = new THREE.Mesh(new THREE.CircleGeometry(4.3, 40), new THREE.MeshStandardMaterial({ color: '#6fc3e0', roughness: 0.05, metalness: 0.2 }));
  water.rotation.x = -Math.PI / 2; water.position.set(-8, 0.82, -34); group.add(water);

  return { group, signalLamps, heads, stopBars, bars, cams, vms, lampPools: pools, water, mast: new THREE.Vector3(22, 34, -44), firePoint, pickables };
}

function mergeAll(gs: THREE.BufferGeometry[]) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let off = 0;
  for (const g of gs) {
    const p = g.attributes.position, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); uv.push(u.getX(i), u.getY(i)); }
    const ix = g.index!; for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + off);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

// ══════════════════════════ props ══════════════════════════
type Bs = { fac: Batch; solid: Batch; glow: Batch; leaves: Batch };

export function tree(solid: Batch, leaves: Batch, x: number, z: number, s = 1) {
  const h = 2.6 * s;
  solid.add(new THREE.CylinderGeometry(0.14 * s, 0.22 * s, h, 7), '#7a5a3e', mat4(x, 0.2 + h / 2, z));
  const greens = ['#4f9a4c', '#62ad55', '#78bb5d', '#3f8a4a', '#8cc46a'];
  const base = pick(R, greens);
  const n = 3 + Math.floor(R() * 2);
  for (let i = 0; i < n; i++) {
    const r = (1.2 + R() * 0.7) * s;
    const g = new THREE.IcosahedronGeometry(r, 1);
    const a = R() * 6.28, d = i === 0 ? 0 : 0.9 * s;
    solid.add(g, i === 0 ? base : pick(R, greens), mat4(x + Math.cos(a) * d, 0.2 + h + r * 0.55 + (i === 0 ? 0.5 * s : R() * 0.6), z + Math.sin(a) * d, R() * 3, 1, 0.85, 1));
  }
  void leaves;
}

function palm(solid: Batch, leaves: Batch, x: number, z: number, h: number) {
  const lean = (R() - 0.5) * 0.12;
  solid.add(new THREE.CylinderGeometry(0.16, 0.24, h, 7), '#9b7b58', mat4(x, 0.2 + h / 2, z, 0, 1, 1, 1, lean, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + R() * 0.3;
    const g = new THREE.PlaneGeometry(3.4, 0.7, 4, 1);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const u = (p.getX(k) + 1.7) / 3.4; p.setY(k, p.getY(k) * (1 - u * 0.7)); p.setZ(k, -u * u * 1.2); }
    g.translate(1.7, 0, 0); g.rotateX(Math.PI / 2);
    leaves.add(g, i % 2 ? '#4c9a48' : '#5fae52', mat4(x, 0.2 + h, z, a, 1, 1, 1, 0, 0.25));
  }
}

function lamp(solid: Batch, glow: Batch, x: number, z: number, ry: number) {
  solid.add(new THREE.CylinderGeometry(0.09, 0.13, 8, 8), '#30353c', mat4(x, 4.2, z));
  const dx = Math.cos(ry), dz = -Math.sin(ry);
  solid.add(new THREE.BoxGeometry(2.2, 0.1, 0.1), '#30353c', mat4(x + dx * 1.0, 8.1, z + dz * 1.0, ry));
  solid.add(new THREE.BoxGeometry(0.9, 0.16, 0.36), '#30353c', mat4(x + dx * 2.0, 8.0, z + dz * 2.0, ry));
  glow.add(new THREE.BoxGeometry(0.8, 0.04, 0.28), '#ffe2ad', mat4(x + dx * 2.0, 7.9, z + dz * 2.0, ry));
}

function parkedCar(solid: Batch, x: number, z: number, ry: number) {
  const col = pick(R, ['#f2f2ef', '#c4c8ce', '#2c2f36', '#c8372d', '#2a58a8', '#e9b43c', '#3aa190']);
  solid.add(new THREE.BoxGeometry(4.3, 0.75, 1.8), col, mat4(x, 0.62, z, ry));
  solid.add(new THREE.BoxGeometry(2.3, 0.6, 1.6), '#26303a', mat4(x, 1.25, z, ry));
}

function roofStuff(b: Bs, x: number, y: number, z: number, w: number, d: number, kind: string, accent: string) {
  // parapet
  const t = 0.35, ph = 0.9;
  b.solid.box(w, ph, t, accent, x, y, z - d / 2 + t / 2); b.solid.box(w, ph, t, accent, x, y, z + d / 2 - t / 2);
  b.solid.box(t, ph, d - 2 * t, accent, x - w / 2 + t / 2, y, z); b.solid.box(t, ph, d - 2 * t, accent, x + w / 2 - t / 2, y, z);
  b.solid.box(w - 0.7, 0.06, d - 0.7, '#cfcac0', x, y, z);
  if (kind === 'mech' || kind === 'tanks') {
    for (let i = 0; i < 3; i++) b.solid.box(1.6 + R() * 1.2, 1.0, 1.2, '#dcdcd8', x - w / 4 + R() * w / 2, y, z - d / 4 + R() * d / 2);
    b.solid.box(Math.min(w * 0.4, 6), 2.6, Math.min(d * 0.35, 5), '#e8e5de', x + w * 0.15, y, z + d * 0.1);
  }
  if (kind === 'tanks') for (let i = 0; i < 2; i++) b.solid.add(new THREE.CylinderGeometry(1.0, 1.0, 1.8, 14), '#9fb2c0', mat4(x - w * 0.25 + i * 2.4, y + 1.9, z - d * 0.2));
  if (kind === 'tanks') b.solid.box(5, 1.0, 1.6, '#8a8f96', x - w * 0.25 + 1.2, y, z - d * 0.2);
  if (kind === 'garden') {
    b.solid.box(w - 1.6, 0.3, d - 1.6, '#7fb862', x, y, z);
    for (let i = 0; i < 4; i++) b.solid.add(new THREE.IcosahedronGeometry(0.8 + R() * 0.5, 1), pick(R, ['#5ea353', '#79b85c', '#4d9150']), mat4(x - w / 3 + R() * w * 0.66, y + 1, z - d / 3 + R() * d * 0.66));
    b.solid.box(2.2, 2.6, 2.2, '#e8e5de', x + w / 2 - 2.2, y, z + d / 2 - 2.2);
  }
  if (kind === 'crown') {
    b.solid.box(w * 0.7, 3.2, d * 0.7, accent, x, y, z);
    b.glow.box(w * 0.72, 0.18, d * 0.72, '#bff7ff', x, y + 3.2, z);
    b.solid.add(new THREE.CylinderGeometry(0.08, 0.08, 6, 6), '#dddddd', mat4(x + w * 0.2, y + 3.2 + 3, z));
    b.glow.add(new THREE.SphereGeometry(0.2, 8, 6), '#ff3b30', mat4(x + w * 0.2, y + 6.3, z));
  }
}

interface TowerOpts { x: number; z: number; w: number; d: number; floors: number; fh?: number; color: string; accent: string; style: number; bay: number; roof?: string; podium?: { color: string; awning: string }; ry?: number }
export function tower(b: Bs, o: TowerOpts) {
  const fh = o.fh ?? 3.5; const base = 0.24;
  let y = base;
  if (o.podium) {
    b.fac.box(o.w, 4.6, o.d, o.podium.color, o.x, y, o.z, 0, { style: WIN.shop, bay: 4.2, floor: 4.6 });
    b.solid.box(o.w + 0.8, 0.32, o.d + 0.8, o.podium.awning, o.x, y + 4.0, o.z);
    y += 4.6;
  }
  const h = o.floors * fh;
  b.fac.box(o.w, h, o.d, o.color, o.x, y, o.z, 0, { style: o.style, bay: o.bay, floor: fh });
  // floor bands for depth on punched/tall facades
  if (o.style === WIN.ribbon) for (let f = 1; f < o.floors; f += 1) b.solid.box(o.w + 0.24, 0.16, o.d + 0.24, o.accent, o.x, y + f * fh - 0.1, o.z);
  b.solid.box(o.w + 0.5, 0.45, o.d + 0.5, o.accent, o.x, y + h, o.z);
  roofStuff(b, o.x, y + h + 0.45, o.z, o.w, o.d, o.roof ?? 'mech', o.accent);
  return y + h;
}

function apartment(b: Bs, o: { x: number; z: number; w: number; d: number; floors: number; color: string; accent: string; bal: string }) {
  const fh = 3.2, base = 0.24;
  b.fac.box(o.w, 4.2, o.d, '#eeeae2', o.x, base, o.z, 0, { style: WIN.shop, bay: 3.4, floor: 4.2 });
  const y0 = base + 4.2; const h = o.floors * fh;
  b.fac.box(o.w, h, o.d, o.color, o.x, y0, o.z, 0, { style: WIN.tall, bay: 2.6, floor: fh });
  for (let f = 0; f < o.floors; f++) {
    const y = y0 + f * fh;
    for (const sg of [-1, 1]) {
      const zz = o.z + sg * (o.d / 2 + 0.6);
      b.solid.box(o.w * 0.84, 0.16, 1.2, o.bal, o.x, y, zz);
      b.solid.box(o.w * 0.84, 0.95, 0.07, o.accent, o.x, y + 0.16, o.z + sg * (o.d / 2 + 1.16));
    }
  }
  // vertical fins at corners
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.solid.box(0.5, h, 0.5, o.accent, o.x + sx * (o.w / 2 - 0.25), y0, o.z + sz * (o.d / 2 - 0.25));
  b.solid.box(o.w + 0.4, 0.4, o.d + 0.4, o.accent, o.x, y0 + h, o.z);
  roofStuff(b, o.x, y0 + h + 0.4, o.z, o.w, o.d, R() < 0.5 ? 'tanks' : 'garden', o.accent);
}

const SHOP_COLS = [PAL.mint, PAL.butter, PAL.coral, PAL.sky, PAL.peach, PAL.lilac, PAL.rose, PAL.sage, PAL.teal, PAL.ochre, PAL.cream, PAL.terracotta];
const SHOP_SIGNS = ['KOPITIAM', 'FARMASI', 'KEDAI RUNCIT', 'MAMAK 24J', 'BENGKEL', 'KEDAI BUKU', 'DOBI', 'ROTI CANAI', 'GAMBAR', 'KAIN', 'BAKERI', 'SALUN'];

/** Classic Malaysian shophouses: arcaded five-foot way, tall shuttered windows, clay tile roofs. */
function shophouseRow(b: Bs, x0: number, zFront: number, n: number, uw: number, facing: 1 | -1, signs: THREE.Mesh[]) {
  const depth = 15, base = 0.24, gh = 4.2, fh = 3.4, floors = 2;
  for (let i = 0; i < n; i++) {
    const cx = x0 + uw * (i + 0.5);
    const col = SHOP_COLS[(i * 5 + (facing > 0 ? 3 : 0)) % SHOP_COLS.length];
    const zc = zFront - facing * depth / 2;           // centre of the unit
    const arcade = 2.2;
    // ground floor set back for the five-foot way
    b.fac.box(uw - 0.1, gh, depth - arcade, '#f2ede3', cx, base, zc - facing * arcade / 2, 0, { style: WIN.shop, bay: uw / 2, floor: gh });
    // columns
    for (const sx of [-1, 1]) b.solid.box(0.45, gh, 0.45, col, cx + sx * (uw / 2 - 0.3), base, zFront - facing * 0.3);
    // upper floors cantilever over the arcade
    const uh = floors * fh;
    b.fac.box(uw - 0.1, uh, depth, col, cx, base + gh, zc, 0, { style: WIN.tall, bay: uw / 3, floor: fh, seed: i * 3.7 });
    // ornamental parapet & cornice
    b.solid.box(uw - 0.1, 0.35, 0.6, '#fbf8f1', cx, base + gh, zFront - facing * 0.1);
    b.solid.box(uw + 0.05, 0.3, 0.5, '#fbf8f1', cx, base + gh + uh, zFront - facing * 0.15);
    b.solid.box(uw - 0.1, 1.4, 0.3, col, cx, base + gh + uh + 0.3, zFront - facing * 0.15);
    // pitched clay roof
    const roof = new THREE.BufferGeometry();
    const hw = (uw - 0.1) / 2, rd = depth - 0.6, rh = 2.6;
    const v = [-hw, 0, -rd / 2, hw, 0, -rd / 2, hw, rh, 0, -hw, rh, 0, -hw, 0, rd / 2, hw, 0, rd / 2];
    roof.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    roof.setIndex([0, 2, 1, 0, 3, 2, 3, 4, 5, 3, 5, 2, 0, 4, 3, 1, 2, 5]);
    const roofN = roof.toNonIndexed(); roofN.computeVertexNormals();
    b.solid.add(roofN, i % 3 === 0 ? '#c55e3a' : '#cf6a44', mat4(cx, base + gh + uh + 0.3, zc + facing * 0.3));
    // shop sign band
    const sc = ['#e2574c', '#1f6feb', '#13795b', '#ffc300', '#7b3fe4', '#ff6a13'][i % 6];
    if (i % 2 === 0) {
      const s = signMesh(SHOP_SIGNS[i % SHOP_SIGNS.length], sc, sc === '#ffc300' ? '#111110' : '#ffffff', uw - 1.2, 0.8);
      s.position.set(cx, base + gh - 0.5, zFront + facing * 0.02);
      s.rotation.y = facing > 0 ? 0 : Math.PI;
      signs.push(s);
    } else {
      b.solid.box(uw - 1.2, 0.8, 0.12, sc, cx, base + gh - 0.9, zFront + facing * 0.05);
    }
    // awnings
    b.solid.box(uw - 0.6, 0.12, 1.2, ['#ffffff', '#ffd25a', '#9ee0c9'][i % 3], cx, base + gh + 1.0, zFront + facing * 0.6);
  }
}

function fireStation(b: Bs, x: number, z: number, signs: THREE.Mesh[]) {
  const base = 0.24;
  b.fac.box(26, 8, 16, '#e5473c', x, base, z, 0, { style: WIN.punched, bay: 3, floor: 4 });
  // garage doors facing south (+z)
  for (let i = 0; i < 3; i++) {
    b.solid.box(5.4, 4.6, 0.2, '#f4f1ea', x - 8 + i * 8, base, z + 8.05);
    for (let k = 0; k < 5; k++) b.solid.box(5.2, 0.06, 0.24, '#d8d2c6', x - 8 + i * 8, base + 0.6 + k * 0.85, z + 8.06);
  }
  b.solid.box(27, 0.5, 17, '#b8332b', x, base + 8, z);
  // hose tower
  b.fac.box(5, 18, 5, '#e5473c', x + 10, base, z - 4, 0, { style: WIN.punched, bay: 2.5, floor: 3 });
  b.solid.box(5.6, 0.6, 5.6, '#ffffff', x + 10, base + 18, z - 4);
  b.solid.box(26.4, 0.9, 0.3, '#ffffff', x, base + 5.2, z + 8.1);
  const s = signMesh('BALAI BOMBA', '#ffffff', '#c62a21', 12, 1.3); s.position.set(x - 2, base + 6.6, z + 8.12); signs.push(s);
  // forecourt stripes
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) b.solid.box(5, 0.02, 0.4, '#e5473c', x - 8 + i * 8, base + 0.02, z + 9.2 + k * 1.1);
}

function policeStation(b: Bs, x: number, z: number, signs: THREE.Mesh[]) {
  const base = 0.24;
  b.fac.box(24, 4.6, 16, '#f4f6f8', x, base, z, 0, { style: WIN.shop, bay: 3, floor: 4.6 });
  b.fac.box(24, 7, 16, '#2e5fa8', x, base + 4.6, z, 0, { style: WIN.ribbon, bay: 3, floor: 3.5 });
  b.solid.box(24.6, 0.5, 16.6, '#1d3f75', x, base + 11.6, z);
  b.solid.box(8, 0.4, 4, '#1d3f75', x, base + 3.8, z + 9.5);
  for (const sx of [-1, 1]) b.solid.box(0.4, 3.8, 0.4, '#f4f6f8', x + sx * 3.6, base, z + 11.2);
  roofStuff(b, x, base + 12.1, z, 24, 16, 'mech', '#1d3f75');
  const s = signMesh('BALAI POLIS', '#1d3f75', '#ffffff', 10, 1.2); s.position.set(x, base + 9.6, z + 8.02); signs.push(s);
  b.glow.box(1.2, 0.5, 0.6, '#3b82ff', x - 6, base + 11.8, z);
  b.glow.box(1.2, 0.5, 0.6, '#ff3b30', x + 6, base + 11.8, z);
}

function hospital(b: Bs, signs: THREE.Mesh[]) {
  const base = 0.24;
  // forecourt + gardens
  const lawn = (x: number, z: number, w: number, d: number) => b.solid.box(w, 0.12, d, '#8fc26e', x, base, z);
  lawn(24, 22, 20, 6);
  // drop-off driveway loop
  b.solid.box(18, 0.04, 7, '#6c7079', -6, base - 0.02, 21);
  // podium
  b.fac.box(62, 9.2, 30, '#eef4f2', 0, base, 46, 0, { style: WIN.ribbon, bay: 3.2, floor: 4.6 });
  b.solid.box(62.6, 0.5, 30.6, '#1aa59a', 0, base + 9.2, 46);
  // ward tower
  b.fac.box(48, 21, 16, '#fbfbf8', 2, base + 9.7, 50, 0, { style: WIN.ribbon, bay: 2.8, floor: 3.5 });
  for (let f = 1; f < 6; f++) b.solid.box(48.3, 0.2, 16.3, '#bfe7e2', 2, base + 9.7 + f * 3.5 - 0.1, 50);
  b.solid.box(48.6, 0.6, 16.6, '#1aa59a', 2, base + 30.7, 50);
  // side wing (emergency department) towards Jalan P. Ramlee
  b.fac.box(14, 8, 18, '#fdf3e7', -28, base, 28, 0, { style: WIN.shop, bay: 3.4, floor: 4 });
  b.solid.box(15, 0.5, 19, '#e5473c', -28, base + 8, 28);
  // entrance canopy
  b.solid.box(16, 0.45, 7, '#ffffff', -6, base + 4.6, 27.5);
  for (const sx of [-1, 1]) b.solid.box(0.4, 4.6, 0.4, '#d8d4cc', -6 + sx * 7.4, base, 24.4);
  // big red cross on the tower facade + roof helipad
  b.glow.box(1.4, 5, 0.3, '#e5281e', 22, base + 20, 41.9); b.glow.box(5, 1.4, 0.3, '#e5281e', 22, base + 21.8, 41.9);
  const hy = base + 31.3;
  b.solid.add(new THREE.CylinderGeometry(7, 7, 0.3, 40), '#3f454d', mat4(2, hy, 50));
  b.glow.add(new THREE.TorusGeometry(5.6, 0.18, 6, 48), '#ffc300', mat4(2, hy + 0.17, 50, 0, 1, 1, 1, Math.PI / 2));
  b.solid.box(0.6, 0.05, 4.2, '#ffffff', 0.6, hy + 0.15, 50); b.solid.box(0.6, 0.05, 4.2, '#ffffff', 3.4, hy + 0.15, 50); b.solid.box(2.4, 0.05, 0.6, '#ffffff', 2, hy + 0.15, 50);
  const s = signMesh('HOSPITAL SEKTOR KL', '#ffffff', '#0f7f76', 22, 2.2, 1); s.position.set(-6, base + 7.2, 30.96); s.rotation.y = Math.PI; signs.push(s);
  const e = signMesh('KECEMASAN · EMERGENCY', '#e5281e', '#ffffff', 12, 1.2, 1); e.position.set(-28, base + 6.2, 18.96); e.rotation.y = Math.PI; signs.push(e);
  // trees along the front
  for (let x = -34; x < 36; x += 9) if (Math.abs(x + 6) > 10) tree(b.solid, b.leaves, x, 18.2, 0.9);
}

function substation(b: Bs, fence: Batch, L: { x0: number; x1: number; z0: number; z1: number }, signs: THREE.Mesh[]) {
  const base = 0.34;
  // control building
  b.fac.box(14, 4, 14, '#e3e8e4', 100, base, -40, 0, { style: WIN.punched, bay: 3, floor: 4 });
  b.fac.box(14, 3.6, 14, '#e3e8e4', 100, base + 4, -40, 0, { style: WIN.punched, bay: 3, floor: 3.6 });
  b.solid.box(14.4, 0.5, 14.4, '#2f8f5b', 100, base + 7.6, -40);
  // transformers
  for (let i = 0; i < 3; i++) {
    const tx = 66 + i * 11, tz = -36;
    b.solid.box(7, 0.4, 6, '#a8a49a', tx, base, tz);
    b.solid.box(4.6, 3.4, 3.4, '#7f8f87', tx, base + 0.4, tz);
    for (let k = -3; k <= 3; k++) b.solid.box(0.08, 2.8, 0.9, '#6d7c74', tx + k * 0.6, base + 0.6, tz + 2.1);
    for (let k = -3; k <= 3; k++) b.solid.box(0.08, 2.8, 0.9, '#6d7c74', tx + k * 0.6, base + 0.6, tz - 2.1);
    b.solid.add(new THREE.CylinderGeometry(0.55, 0.55, 3.6, 14), '#8b9a93', mat4(tx, base + 4.6, tz - 1.0, 0, 1, 1, 1, 0, Math.PI / 2));
    for (let k = -1; k <= 1; k++) {
      b.solid.add(new THREE.CylinderGeometry(0.12, 0.16, 2.2, 8), '#d4dee6', mat4(tx + k * 1.3, base + 4.9, tz + 0.6));
      for (let q = 0; q < 4; q++) b.solid.add(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 10), '#bc6c3e', mat4(tx + k * 1.3, base + 4.2 + q * 0.42, tz + 0.6));
    }
  }
  // steel gantries & busbars
  for (const gx of [60, 70, 80, 90]) for (const gz of [-26, -46]) b.solid.box(0.4, 9, 0.4, '#a6adb3', gx, base, gz);
  for (const gz of [-26, -46]) b.solid.box(30.4, 0.4, 0.4, '#a6adb3', 75, base + 9, gz);
  for (const gz of [-26, -46]) for (let k = -1; k <= 1; k++) b.solid.add(new THREE.CylinderGeometry(0.05, 0.05, 30, 4), '#7c858d', mat4(75, base + 8.2, gz + k * 0.8, 0, 1, 1, 1, 0, Math.PI / 2));
  // fence with posts
  const fx0 = L.x0 + 1.2, fx1 = 108.5, fz0 = L.z0 + 1.2, fz1 = L.z1 - 1.2;
  const run = (ax: number, az: number, bx: number, bz: number, gap?: [number, number]) => {
    const len = Math.hypot(bx - ax, bz - az); const n = Math.ceil(len / 3);
    for (let i = 0; i <= n; i++) {
      const t = i / n; const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      if (gap && ((bx !== ax ? x : z) > gap[0] && (bx !== ax ? x : z) < gap[1])) continue;
      b.solid.add(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), '#7d868d', mat4(x, base + 1.3, z));
    }
    const segs: [number, number][] = gap ? [[0, 1]] : [[0, 1]];
    for (const _ of segs) {
      if (gap) {
        const horiz = bx !== ax;
        const A = horiz ? ax : az, Bv = horiz ? bx : bz;
        const parts: [number, number][] = [[A, gap[0]], [gap[1], Bv]];
        for (const [p0, p1] of parts) { const l = Math.abs(p1 - p0); const c = (p0 + p1) / 2; if (horiz) fence.add(new THREE.BoxGeometry(l, 2.4, 0.04), '#9aa6ae', mat4(c, base + 1.3, az)); else fence.add(new THREE.BoxGeometry(0.04, 2.4, l), '#9aa6ae', mat4(ax, base + 1.3, c)); }
      } else {
        if (bx !== ax) fence.add(new THREE.BoxGeometry(len, 2.4, 0.04), '#9aa6ae', mat4((ax + bx) / 2, base + 1.3, az));
        else fence.add(new THREE.BoxGeometry(0.04, 2.4, len), '#9aa6ae', mat4(ax, base + 1.3, (az + bz) / 2));
      }
    }
  };
  run(fx0, fz0, fx1, fz0); run(fx0, fz1, fx1, fz1, [66, 74]); run(fx0, fz0, fx0, fz1, [-34, -26]); run(fx1, fz0, fx1, fz1);
  const s = signMesh('PENCAWANG ELEKTRIK 132kV', '#ffffff', '#1d6b44', 9, 1.0); s.position.set(fx0 - 0.08, base + 3.2, -21); s.rotation.y = -Math.PI / 2; signs.push(s);
  const w = signMesh('⚡ BAHAYA', '#ffc300', '#111110', 2.4, 0.9); w.position.set(fx0 - 0.1, base + 1.6, -38); w.rotation.y = -Math.PI / 2; signs.push(w);
}

function park(b: Bs, signs: THREE.Mesh[]) {
  const base = 0.34;
  // paths
  b.solid.box(80, 0.05, 3.2, '#e9dfcc', 0, base - 0.02, -34);
  b.solid.box(3.2, 0.05, 44, '#e9dfcc', -8, base - 0.02, -33.4);
  // fountain
  b.solid.add(new THREE.CylinderGeometry(5, 5.3, 0.6, 40), '#e3ddd1', mat4(-8, base + 0.3, -34));
  b.solid.add(new THREE.CylinderGeometry(0.6, 0.9, 2.2, 16), '#e3ddd1', mat4(-8, base + 1.1, -34));
  b.solid.add(new THREE.CylinderGeometry(1.6, 1.2, 0.35, 20), '#e3ddd1', mat4(-8, base + 2.2, -34));
  // café kiosk with umbrellas
  b.fac.box(8, 3.6, 6, '#ffd25a', -28, base, -24, 0, { style: WIN.shop, bay: 2.6, floor: 3.6 });
  b.solid.box(8.6, 0.3, 6.6, '#e2574c', -28, base + 3.6, -24);
  const s = signMesh('KOPI · TEH TARIK', '#e2574c', '#ffffff', 6, 0.7); s.position.set(-28, base + 3.2, -20.98); signs.push(s);
  for (let i = 0; i < 4; i++) {
    const ux = -34 + (i % 2) * 6, uz = -18.6;
    const col = ['#ff6a13', '#13d4f0', '#ffc300', '#7b3fe4'][i];
    b.solid.add(new THREE.ConeGeometry(1.6, 0.7, 8), col, mat4(ux + (i > 1 ? 12 : 0), base + 2.5, uz));
    b.solid.add(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), '#e6e6e6', mat4(ux + (i > 1 ? 12 : 0), base + 1.2, uz));
    b.solid.add(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 12), '#ffffff', mat4(ux + (i > 1 ? 12 : 0), base + 0.75, uz));
  }
  // U-5G hub building + lattice mast
  b.fac.box(18, 4.4, 12, '#2b2b2b', 22, base, -44, 0, { style: WIN.shop, bay: 3, floor: 4.4 });
  b.fac.box(18, 7, 12, '#ff6a13', 22, base + 4.4, -44, 0, { style: WIN.ribbon, bay: 3, floor: 3.5 });
  b.solid.box(18.4, 0.4, 12.4, '#2b2b2b', 22, base + 11.4, -44);
  const s2 = signMesh('U MOBILE 5G EDGE HUB', '#111110', '#ffc300', 12, 1.1, 1); s2.position.set(22, base + 3.6, -37.98); signs.push(s2);
  const mx = 22, mz = -44, top = 34;
  for (const [ox, oz] of [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]]) b.solid.add(new THREE.CylinderGeometry(0.1, 0.16, top - 11.8, 6), '#e9e9e9', mat4(mx + ox * 0.7, 11.8 + (top - 11.8) / 2, mz + oz * 0.7));
  for (let y = 13; y < top; y += 2.2) b.solid.box(1.5, 0.08, 1.5, '#d0d0d0', mx, y, mz);
  for (let k = 0; k < 3; k++) { const a = k * 2.094; b.solid.box(0.5, 2.0, 0.24, '#f5f5f5', mx + Math.cos(a) * 1.3, top - 3.5, mz + Math.sin(a) * 1.3, -a); }
  b.glow.add(new THREE.SphereGeometry(0.28, 10, 8), '#ff6a13', mat4(mx, top + 0.3, mz));
  // trees & benches
  const spots = [[-38, -30], [-24, -52], [-22, -42], [0, -48], [6, -24], [12, -18], [-16, -18], [-36, -18], [38, -44], [36, -32], [-14, -46], [4, -38]];
  for (const [x, z] of spots) tree(b.solid, b.leaves, x, z, 1 + R() * 0.4);
  for (const [x, z] of [[-14, -31], [-2, -31], [-14, -37], [-2, -37]]) { b.solid.box(2, 0.45, 0.6, '#b37a4c', x, base + 0.05, z); b.solid.box(2, 0.5, 0.1, '#b37a4c', x, base + 0.5, z + 0.3); }
}

function playground(b: Bs, x: number, z: number) {
  const base = 0.34;
  b.solid.box(10, 0.06, 8, '#f39b8a', x, base - 0.02, z);
  b.solid.box(2.4, 2.4, 2.4, '#ffc300', x - 2, base, z);
  b.solid.box(0.8, 0.1, 4, '#13d4f0', x - 2, base + 1.2, z + 2.6, 0);
  b.solid.add(new THREE.ConeGeometry(1.8, 1.4, 4), '#7b3fe4', mat4(x - 2, base + 3.1, z, Math.PI / 4));
  for (const sx of [-1, 1]) b.solid.add(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), '#e5473c', mat4(x + 3 + sx * 1.2, base + 1.3, z));
  b.solid.box(2.8, 0.12, 0.12, '#e5473c', x + 3, base + 2.6, z);
}

function busStop(b: Bs, x: number, z: number, signs: THREE.Mesh[]) {
  const base = 0.18;
  b.solid.box(8, 0.12, 2.4, '#2b2f35', x, base + 2.8, z);
  for (const sx of [-1, 1]) b.solid.box(0.12, 2.8, 0.12, '#2b2f35', x + sx * 3.8, base, z + 0.9);
  b.solid.box(7.6, 2.2, 0.06, '#bfe3ef', x, base + 0.4, z + 1.05);
  b.glow.box(1.6, 2.0, 0.12, '#ffffff', x + 3.2, base + 0.5, z + 1.0);
  b.solid.box(5, 0.45, 0.5, '#c87a3e', x - 0.8, base + 0.05, z + 0.5);
  const s = signMesh('BAS · HOSPITAL', '#13795b', '#ffffff', 3, 0.5); s.position.set(x - 2, base + 2.55, z - 1.22); s.rotation.y = Math.PI; signs.push(s);
}

/** Lit billboard: framed face on legs (ground) or struts (roof). Face lights up at night like the other signs. */
function billboard(group: THREE.Group, solid: Batch, glow: Batch, tex: THREE.Texture,
  o: { x: number; y: number; z: number; ry: number; w: number; h: number; legs: 'ground' | 'roof'; roofY?: number; back?: THREE.Texture }) {
  const nx = Math.sin(o.ry), nz = Math.cos(o.ry), tx = Math.cos(o.ry), tz = -Math.sin(o.ry);
  const cy = o.y + o.h / 2;
  solid.add(new THREE.BoxGeometry(o.w + 0.5, o.h + 0.5, 0.32), '#23262b', mat4(o.x, cy, o.z, o.ry));
  solid.add(new THREE.BoxGeometry(o.w + 0.2, 0.12, 0.9), '#3a3f46', mat4(o.x + nx * 0.4, o.y - 0.32, o.z + nz * 0.4, o.ry));
  const foot = o.legs === 'ground' ? 0.24 : (o.roofY ?? 0);
  const legH = o.y - 0.25 - foot;
  for (const k of o.legs === 'ground' ? [-o.w * 0.3, o.w * 0.3] : [-o.w * 0.38, 0, o.w * 0.38]) {
    const lx = o.x + tx * k, lz = o.z + tz * k;
    solid.add(new THREE.CylinderGeometry(o.legs === 'ground' ? 0.22 : 0.1, o.legs === 'ground' ? 0.28 : 0.12, legH, 10), '#2b2f35', mat4(lx, foot + legH / 2, lz));
    if (o.legs === 'roof') solid.add(new THREE.BoxGeometry(0.1, legH * 1.2, 0.1), '#2b2f35', mat4(lx - nx * 0.9, foot + legH / 2, lz - nz * 0.9, o.ry, 1, 1, 1, -0.65));
  }
  // flood lamps on short arms over the face
  for (const k of [-o.w / 3, 0, o.w / 3]) {
    const lx = o.x + tx * k + nx * 0.9, lz = o.z + tz * k + nz * 0.9, ly = o.y + o.h + 0.45;
    solid.add(new THREE.BoxGeometry(0.08, 0.08, 1.0), '#2b2f35', mat4(lx - nx * 0.45, ly, lz - nz * 0.45, o.ry));
    glow.add(new THREE.BoxGeometry(0.5, 0.14, 0.26), '#fff4d6', mat4(lx, ly - 0.05, lz, o.ry));
  }
  const face = (t: THREE.Texture, front: boolean) => {
    const m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.05, roughness: 0.45 });
    m.userData.night = 0.85;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.h), m);
    const off = front ? 0.17 : -0.17;
    mesh.position.set(o.x + nx * off, cy, o.z + nz * off); mesh.rotation.y = o.ry + (front ? 0 : Math.PI);
    group.add(mesh);
  };
  face(tex, true);
  if (o.back) face(o.back, false);
}

/** U Mobile ULTRA5G banner, drawn in code (redrawn once the web fonts have loaded). */
function ultra5gBanner() {
  const W = 1024, H = 320;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const draw = () => {
    const g = cv.getContext('2d')!;
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#ff8c00'); bg.addColorStop(1, '#ff5a00');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 5;
    for (let r = 60; r < 900; r += 26) { g.beginPath(); g.arc(W * 0.86, H * 1.15, r, Math.PI, Math.PI * 2); g.stroke(); }
    g.fillStyle = '#ffffff'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.font = '700 40px Archivo, Arial, sans-serif'; g.fillText('U MOBILE', 58, 92);
    g.font = 'italic 800 150px Archivo, Arial, sans-serif'; g.fillText('ULTRA5G', 48, 238);
    g.fillStyle = '#1a1208'; g.fillRect(58, 262, 420, 4);
    g.fillStyle = '#ffffff'; g.font = '600 30px Archivo, Arial, sans-serif'; g.textAlign = 'right';
    g.fillText('Standalone 5G', W - 50, 92); g.fillText('Kuala Lumpur', W - 50, 132);
    tex.needsUpdate = true;
  };
  draw();
  document.fonts?.ready.then(draw);
  return tex;
}

/** Toggle day/night response of textured signs. */
export function setSignsNight(group: THREE.Object3D, k: number) {
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (m && !Array.isArray(m) && m.userData && m.userData.night !== undefined) m.emissiveIntensity = 0.05 + k * m.userData.night;
  });
}
export { G };
