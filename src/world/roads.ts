import * as THREE from 'three';
import { GeoBuilder, patch } from '../core/shaders';
import { MapData, XZ, LANE_W, MAJOR, MINOR, Road } from './data';

/** Offset a polyline into a ribbon. ys = elevation per point. */
export function ribbon(
  g: GeoBuilder, pts: XZ[], ys: number[], width: number, yOff: number,
  uvAcross: [number, number], extra: Record<string, number[]> = {}, skirt = 0,
) {
  const n = pts.length;
  if (n < 2) return;
  const half = width / 2;
  let dist = 0;
  const L: number[] = [], R: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    let nx: number, nz: number;
    // segment normals
    const n1 = segNormal(i > 0 ? pts[i - 1] : p, i > 0 ? p : pts[1]);
    const n2 = segNormal(i < n - 1 ? p : pts[n - 2], i < n - 1 ? pts[i + 1] : p);
    nx = n1[0] + n2[0]; nz = n1[1] + n2[1];
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const dot = Math.max(0.35, nx * n1[0] + nz * n1[1]);
    const s = Math.min(2.4, 1 / dot);
    if (i > 0) dist += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const y = ys[i] + yOff;
    L.push(g.v(p[0] + nx * half * s, y, p[1] + nz * half * s, 0, 1, 0, uvAcross[0], dist, extra));
    R.push(g.v(p[0] - nx * half * s, y, p[1] - nz * half * s, 0, 1, 0, uvAcross[1], dist, extra));
  }
  for (let i = 0; i < n - 1; i++) g.quad(R[i], R[i + 1], L[i + 1], L[i]);
  if (skirt > 0) {
    // vertical sides for elevated decks
    for (const side of [1, -1]) {
      const top: number[] = [], bot: number[] = [];
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const n1 = segNormal(i > 0 ? pts[i - 1] : p, i > 0 ? p : pts[1]);
        const n2 = segNormal(i < n - 1 ? p : pts[n - 2], i < n - 1 ? pts[i + 1] : p);
        let nx = n1[0] + n2[0], nz = n1[1] + n2[1];
        const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        const x = p[0] + nx * half * side, z = p[1] + nz * half * side;
        top.push(g.v(x, ys[i] + yOff, z, nx * side, 0, nz * side, 99, i, extra));
        bot.push(g.v(x, ys[i] + yOff - skirt, z, nx * side, 0, nz * side, 99, i, extra));
      }
      for (let i = 0; i < n - 1; i++) side > 0 ? g.quad(bot[i], bot[i + 1], top[i + 1], top[i]) : g.quad(bot[i + 1], bot[i], top[i], top[i + 1]);
    }
  }
}

export function segNormal(a: XZ, b: XZ): XZ {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  // left of travel (x east, z south): (dz, -dx)
  return [dz / l, -dx / l];
}

function disc(g: GeoBuilder, x: number, y: number, z: number, r: number, extra: Record<string, number[]>) {
  const c = g.v(x, y, z, 0, 1, 0, 50, 0, extra);
  const seg = 18;
  const ring: number[] = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    ring.push(g.v(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 0, 1, 0, 50, 0, extra));
  }
  for (let i = 0; i < seg; i++) g.tri(c, ring[(i + 1) % seg], ring[i]);
}

export interface RoadMeshes { group: THREE.Group; materials: THREE.Material[]; bridgePillars: THREE.InstancedMesh }

export function buildRoads(map: MapData): RoadMeshes {
  const group = new THREE.Group();
  const asphalt = new GeoBuilder({ aRoad: 3 });
  const pave = new GeoBuilder({ aRoad: 3 });
  const walk = new GeoBuilder({ aRoad: 3 });
  const pillars: THREE.Vector3[] = [];

  // node degree for junction discs
  const deg = new Map<number, { c: number; r: number; y: number }>();
  for (const r of map.roads) {
    if (r.tun) continue;
    const w = r.ln * LANE_W;
    for (const [k, n] of r.nd.entries()) {
      const isEnd = k === 0 || k === r.nd.length - 1;
      const e = deg.get(n) || { c: 0, r: 0, y: map.roadElev[n] };
      e.c += isEnd ? 1 : 2; e.r = Math.max(e.r, w / 2);
      deg.set(n, e);
    }
  }

  const classIdx = (r: Road) => (MAJOR.has(r.h) ? 0 : MINOR.has(r.h) ? 1 : 2);
  for (const r of map.roads) {
    if (r.tun) continue;
    const pts = r.nd.map((i) => map.roadNodes[i]);
    const ys = r.nd.map((i) => map.roadElev[i]);
    const w = r.ln * LANE_W;
    const cls = classIdx(r);
    const yOff = cls === 0 ? 0.075 : cls === 1 ? 0.06 : 0.045;
    const elevated = ys.some((y) => y > 0.5);
    ribbon(asphalt, pts, ys, w, yOff, [0, r.ln], { aRoad: [r.ln, r.ow ? 1 : 0, cls === 2 ? 60 : cls] }, elevated ? 1.4 : 0);
    if (cls < 2 && !elevated) ribbon(pave, pts, ys, w + 6.4, 0.03, [0, 1], { aRoad: [0, 0, 0] });
    if (elevated) {
      // pillars under deck
      let acc = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let s = 0; s < d; s += 2) {
          acc += 2;
          if (acc > 24) {
            acc = 0;
            const t = s / d; const y = ys[i - 1] + (ys[i] - ys[i - 1]) * t;
            if (y > 2.5) pillars.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, y, a[1] + (b[1] - a[1]) * t));
          }
        }
      }
    }
  }
  for (const [n, e] of deg) {
    if (e.c >= 3 && e.r > 2) {
      const [x, z] = map.roadNodes[n];
      disc(asphalt, x, e.y + 0.07, z, e.r * 1.02, { aRoad: [0, 0, 99] });
    }
  }
  for (const w of map.walks) {
    const pts = w.nd.map((i) => map.walkNodes[i]);
    const ys = w.nd.map((i) => map.walkElev[i]);
    const width = w.h === 'pedestrian' ? 6 : w.h === 'steps' ? 2.4 : 2.6;
    const elevated = ys.some((y) => y > 0.5);
    ribbon(walk, pts, ys, width, 0.04, [0, 1], { aRoad: [elevated ? 1 : 0, 0, 0] }, elevated ? 0.8 : 0);
  }

  const roadMat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), {
    vHead: 'attribute vec3 aRoad; attribute vec2 aUv; varying vec3 vRoad; varying vec2 vRU;',
    vBody: 'vRoad = aRoad; vRU = aUv;',
    fHead: 'varying vec3 vRoad; varying vec2 vRU; float gMark; float gWet;',
    color: `
      float Lr = vRoad.x; float ow = vRoad.y; float kind = vRoad.z;
      float n = fbm(vW.xz*0.25)*0.6 + vnoise(vW.xz*3.0)*0.25 + h21(floor(vW.xz*14.0))*0.12;
      vec3 asph = vec3(0.105,0.108,0.118) * (0.78 + 0.4*n);
      // tyre-polished wheel paths
      gMark = 0.0;
      vec3 mc = vec3(1.0);
      if (vRU.x > 90.0) { asph = vec3(0.55,0.53,0.5) * (0.85 + 0.2*n); }
      else if (kind < 50.0 && Lr > 0.5) {
        float x = vRU.x; float y = vRU.y;
        float lw = 0.05;
        float e = min(x, Lr - x);
        gMark = max(gMark, 1.0 - smoothstep(lw, lw + 0.025, abs(e - 0.1)));
        float ni = floor(x + 0.5); float fx = abs(x - ni);
        bool centre2 = ow < 0.5 && Lr >= 2.0;
        if (centre2) {
          float c = abs(x - Lr*0.5);
          float dbl = 1.0 - smoothstep(lw*0.6, lw*0.6+0.02, abs(c - 0.07));
          gMark = max(gMark, dbl);
          if (ni > 0.5 && ni < Lr - 0.5 && abs(ni - Lr*0.5) > 0.3) gMark = max(gMark, (1.0 - smoothstep(lw*0.6, lw*0.6+0.02, fx)) * step(fract(y/12.0), 0.4));
        } else if (ni > 0.5 && ni < Lr - 0.5) {
          gMark = max(gMark, (1.0 - smoothstep(lw*0.6, lw*0.6+0.02, fx)) * step(fract(y/12.0), 0.4));
        }
        // wheel tracks
        float lane = fract(x);
        asph *= 1.0 - 0.12*(smoothstep(0.12,0.22,abs(lane-0.5)) * (1.0-smoothstep(0.28,0.36,abs(lane-0.5))));
        gMark *= 0.75 + 0.25*vnoise(vW.xz*6.0);
      }
      diffuseColor.rgb = mix(asph, mc, gMark);
      gWet = uNight * (0.55 + 0.45*fbm(vW.xz*0.08));
      diffuseColor.a *= mix(1.0, 0.18, uXray);
    `,
    rough: 'roughnessFactor = mix(0.86, 0.42, gWet) - gMark*0.1;',
  }, 'road');
  roadMat.transparent = true;
  const paveMat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), {
    vHead: 'attribute vec2 aUv; varying vec2 vRU;', vBody: 'vRU = aUv;',
    fHead: 'varying vec2 vRU;',
    color: `
      vec2 t = vW.xz / 0.8; vec2 f = abs(fract(t) - 0.5);
      float joint = smoothstep(0.47, 0.5, max(f.x, f.y));
      float n = vnoise(vW.xz*0.6)*0.5 + h21(floor(t))*0.35;
      vec3 c = vec3(0.60,0.57,0.52) * (0.86 + 0.22*n);
      // Malaysian painted kerb: black and white blocks
      float kerb = 1.0 - smoothstep(0.02, 0.05, min(vRU.x, 1.0 - vRU.x));
      vec3 kc = step(0.5, fract(vRU.y / 1.2)) > 0.5 ? vec3(0.92,0.92,0.9) : vec3(0.06,0.06,0.07);
      c = mix(c, kc, kerb);
      diffuseColor.rgb = c * (1.0 - joint*0.35);
      diffuseColor.a *= mix(1.0, 0.15, uXray);
    `,
  }, 'pave');
  paveMat.transparent = true;
  const walkMat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }), {
    vHead: 'attribute vec3 aRoad; attribute vec2 aUv; varying vec3 vRoad; varying vec2 vRU;', vBody: 'vRoad = aRoad; vRU = aUv;',
    fHead: 'varying vec3 vRoad; varying vec2 vRU;',
    color: `
      vec2 t = vW.xz / vec2(0.6, 0.3); t.x += floor(t.y)*0.5; vec2 f = abs(fract(t) - 0.5);
      float joint = smoothstep(0.45, 0.5, max(f.x*0.9, f.y));
      float n = h21(floor(t));
      vec3 c = mix(vec3(0.66,0.36,0.26), vec3(0.78,0.52,0.38), n);
      if (vRoad.x > 0.5) c = vec3(0.75,0.76,0.78);
      diffuseColor.rgb = c * (1.0 - joint*0.3) * (0.85 + 0.2*vnoise(vW.xz*0.3));
      diffuseColor.a *= mix(1.0, 0.15, uXray);
    `,
  }, 'walk');
  walkMat.transparent = true;

  const roadMesh = new THREE.Mesh(asphalt.build(), roadMat);
  const paveMesh = new THREE.Mesh(pave.build(), paveMat);
  const walkMesh = new THREE.Mesh(walk.build(), walkMat);
  for (const m of [roadMesh, paveMesh, walkMesh]) { m.receiveShadow = true; m.matrixAutoUpdate = false; }
  roadMesh.renderOrder = 2; walkMesh.renderOrder = 1; paveMesh.renderOrder = 0;
  group.add(paveMesh, walkMesh, roadMesh);

  const pillarGeo = new THREE.CylinderGeometry(0.9, 1.1, 1, 12).translate(0, 0.5, 0);
  const pillarMesh = new THREE.InstancedMesh(pillarGeo, new THREE.MeshStandardMaterial({ color: '#77736d', roughness: 0.85 }), Math.max(1, pillars.length));
  const m4 = new THREE.Matrix4();
  pillars.forEach((p, i) => { m4.makeScale(1, p.y - 1.4, 1).setPosition(p.x, 0, p.z); pillarMesh.setMatrixAt(i, m4); });
  pillarMesh.count = pillars.length;
  pillarMesh.castShadow = true;
  group.add(pillarMesh);

  return { group, materials: [roadMat, paveMat, walkMat], bridgePillars: pillarMesh };
}
