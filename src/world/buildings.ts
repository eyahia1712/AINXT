import * as THREE from 'three';
import { GeoBuilder, patch, seeded } from '../core/shaders';
import { MapData, XZ, pointInPoly, centroid, Building } from './data';

export interface BuildingInfo { idx: number; name: string; height: number; levels: number; use: string; known: boolean; c: XZ; special?: string }

// colourful KL: teal / cobalt / emerald glass towers, warm painted mid-rise, pastel shophouses
const GLASS_TINTS = ['#2aa7b8', '#3c7fd6', '#1f9e8a', '#5fb3e6', '#2d6fa8', '#48b0a0', '#6f8fe0', '#39c0c8'];
const CONCRETE = ['#efe4cf', '#e7c3a2', '#d99a80', '#eed28d', '#b5d8cb', '#e2d8ec', '#f1d2bb', '#d3e4ee'];
const LOWRISE = ['#e9bf5a', '#dc8a6c', '#7fbfb2', '#eab4ad', '#a5c4e4', '#f3e2bf', '#b6d29a', '#e59a6a', '#c3b8e8'];
const MALL = ['#f1e7d6', '#eadcc5'];

function cleanPoly(p: XZ[]): XZ[] {
  const q = p.slice();
  if (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop();
  return q;
}

/** Extrude a footprint into walls + flat roof, writing building attributes. */
export function extrude(g: GeoBuilder, poly: XZ[], minH: number, h: number, attr: (roof: boolean) => Record<string, number[]>) {
  const p = cleanPoly(poly);
  if (p.length < 3 || h - minH < 0.5) return;
  // orientation: is left of first edge inside?
  const a0 = p[0], b0 = p[1];
  const ex = b0[0] - a0[0], ez = b0[1] - a0[1]; const el = Math.hypot(ex, ez) || 1;
  const mx = (a0[0] + b0[0]) / 2 + (ez / el) * 0.05, mz = (a0[1] + b0[1]) / 2 + (-ex / el) * 0.05;
  const leftInside = pointInPoly(mx, mz, p);
  const wallAttr = attr(false);
  let per = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const dx = b[0] - a[0], dz = b[1] - a[1]; const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    // outward normal
    let nx = dz / len, nz = -dx / len;
    if (leftInside) { nx = -nx; nz = -nz; }
    const u0 = per, u1 = per + len; per = u1;
    const v0 = g.v(a[0], minH, a[1], nx, 0, nz, u0, minH, wallAttr);
    const v1 = g.v(b[0], minH, b[1], nx, 0, nz, u1, minH, wallAttr);
    const v2 = g.v(b[0], h, b[1], nx, 0, nz, u1, h, wallAttr);
    const v3 = g.v(a[0], h, a[1], nx, 0, nz, u0, h, wallAttr);
    // quad (a0,b0,b1,a1) faces right-of-edge (= -left)
    if (leftInside) g.quad(v0, v1, v2, v3); else g.quad(v1, v0, v3, v2);
  }
  // roof
  const contour = p.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const roofAttr = attr(true);
  const base = g.count;
  for (const [x, z] of p) g.v(x, h, z, 0, 1, 0, x, z, roofAttr);
  for (const t of tris) {
    const A = p[t[0]], B = p[t[1]], C = p[t[2]];
    const cy = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    // y-component of (B-A)x(C-A) in (x,y,z) with y up is -(cross in xz)
    if (-cy > 0) g.tri(base + t[0], base + t[1], base + t[2]); else g.tri(base + t[0], base + t[2], base + t[1]);
  }
}

const FACADE = /* glsl */ `
  varying vec4 vB; varying vec2 vBU; varying vec3 vTint; varying float vH;
  float gGlass; float gLit; float gCw; float gFh; vec2 gId; float gStore;
  vec3 crownCol(float s){
    float k = floor(s*5.0);
    return k < 1.0 ? vec3(0.1,0.9,1.0) : k < 2.0 ? vec3(1.0,0.25,0.7) : k < 3.0 ? vec3(1.0,0.55,0.1) : k < 4.0 ? vec3(0.3,1.0,0.55) : vec3(0.6,0.45,1.0);
  }
`;

export function makeFacadeMaterial() {
  const mat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, metalness: 0 }), {
    vHead: 'attribute vec4 aB; attribute vec2 aUv; attribute vec3 aTint; attribute float aH; varying vec4 vB; varying vec2 vBU; varying vec3 vTint; varying float vH;',
    vBody: 'vB = aB; vBU = aUv; vTint = aTint; vH = aH;',
    fHead: FACADE,
    color: `
      float style = vB.w; float seed = vB.y;
      vec3 base = vTint;
      gGlass = 0.0; gLit = 0.0; gStore = 0.0;
      if (vB.z > 0.5) {
        float n = vnoise(vW.xz*0.4);
        base = mix(vec3(0.50,0.50,0.49), vec3(0.62,0.61,0.59), n);
        base = mix(base, vTint, 0.22);
        // rooftop plant & solar panels on some roofs
        vec2 gg = abs(fract(vW.xz/5.0)-0.5); base *= 0.9 + 0.1*step(0.46, max(gg.x,gg.y));

      } else {
        gFh = style < 0.5 ? 3.9 : style < 1.5 ? 3.6 : style < 2.5 ? 3.2 : 5.5;
        gCw = style < 0.5 ? 1.5 : style < 1.5 ? 2.1 : style < 2.5 ? 2.7 : 3.6;
        vec2 c = vec2(vBU.x / gCw, vBU.y / gFh);
        gId = floor(c); vec2 f = fract(c);
        float win;
        if (style < 0.5) win = step(0.05,f.x)*step(f.x,0.95)*step(0.16,f.y)*step(f.y,0.94);
        else if (style < 1.5) win = step(0.10,f.x)*step(f.x,0.90)*step(0.32,f.y)*step(f.y,0.86);
        else if (style < 2.5) win = step(0.24,f.x)*step(f.x,0.76)*step(0.30,f.y)*step(f.y,0.80);
        else win = step(0.04,f.x)*step(f.x,0.96)*step(0.55,f.y)*step(f.y,0.80);
        // far away the window grid is finer than a pixel: fade to its average to avoid moire
        float aa = clamp(max(fwidth(c.x), fwidth(c.y)) * 2.0 - 0.35, 0.0, 1.0);
        float winAvg = style < 0.5 ? 0.7 : style < 1.5 ? 0.43 : style < 2.5 ? 0.26 : 0.23;
        win = mix(win, winAvg, aa);
        gStore = (style > 0.5 && vBU.y < 4.2 && vBU.y > 0.3) ? step(0.08,f.x)*step(f.x,0.92) : 0.0;
        if (vBU.y < 4.2) win = 0.0;
        if (vBU.y > vH - 1.2) win = 0.0;
        gGlass = max(win, gStore*0.8);
        float r = h21(gId + seed*31.7);
        float lit = step(0.5 + 0.2*h11(gId.y + seed*3.1) + (style > 1.5 ? 0.18 : 0.0), r);
        lit *= step(0.22, h21(vec2(gId.y, seed*7.0)));
        gLit = lit * win;
        // interior falloff + some blinds half-drawn
        float blind = step(0.72, h21(gId*3.1 + seed));
        gLit *= (0.55 + 0.45*smoothstep(0.0, 0.9, f.y)) * (blind > 0.5 ? step(f.y, 0.45 + 0.4*h21(gId+7.0)) : 1.0);
        // mullions: offices split each bay into two panes with a transom; glass towers get thin vertical fins
        float panes = style < 0.5 ? 1.0 : style < 2.5 ? 2.0 : 3.0;
        float mull = step(abs(fract(f.x*panes) - 0.5), 0.5 - 0.035*panes);
        if (style > 0.5 && style < 1.5) mull *= step(0.02, abs(f.y - 0.74));
        mull = mix(mull, 0.9, aa);
        gLit *= mull;
        // interior: ceiling light strip, furniture silhouettes, per-room dimmer
        float room = 0.55 + 0.45*h21(gId*5.3 + seed);
        float stuff = smoothstep(0.25, 0.6, vnoise(vec2(vBU.x*1.3, gId.y*7.0) + seed)) * step(f.y, 0.45);
        gLit *= room * (1.0 - 0.6*stuff) * (0.8 + 0.45*smoothstep(0.82, 0.92, f.y));
        win *= mix(0.35, 1.0, mull);
        vec3 glass = style < 0.5 ? mix(vTint*1.25 + vec3(0.04,0.06,0.09), vTint*0.55, uNight) : mix(vec3(0.12,0.14,0.17), vec3(0.05,0.06,0.07), uNight);
        base *= 0.92 + 0.12*vnoise(vec2(vBU.x*0.2, vBU.y*0.05) + seed);
        base = mix(base, glass, win);
        base = mix(base, vec3(0.05,0.05,0.05), gStore*0.7);
        // grime at base
        base *= mix(0.75, 1.0, smoothstep(0.0, 6.0, vBU.y));
      }
      diffuseColor.rgb = base;
      if (uXray > 0.5) diffuseColor.a = 0.18;
    `,
    rough: 'roughnessFactor = mix(0.82, mix(0.06, 0.22, uNight), gGlass);',
    metal: 'metalnessFactor = gGlass * (vB.w < 0.5 ? 0.85 : 0.5) * mix(0.5, 0.45, uNight);',
    emissive: `
      if (vB.z < 0.5) {
        // daytime sky reflection on glass, brighter toward the top of the tower
        totalEmissiveRadiance += (1.0 - uNight) * gGlass * (1.0 - gLit) * vec3(0.12,0.17,0.24) * (vB.w < 0.5 ? 1.0 : 0.45) * (0.6 + 0.4*smoothstep(0.0, vH, vBU.y));
        float tone = h21(gId*1.7 + vB.y);
        vec3 warm = tone > 0.6 ? vec3(0.78,0.88,1.0) : vec3(1.0,0.74,0.46);
        totalEmissiveRadiance += gLit * warm * uNight * (0.3 + 0.32*tone) * (vB.w > 1.5 && vB.w < 2.5 ? 0.45 : 1.0);
        float shop = h21(vec2(floor(vBU.x / 3.6), vB.y*13.0));
        vec3 shopCol = shop > 0.8 ? vec3(0.75,0.9,1.0) : shop > 0.55 ? vec3(1.0,0.82,0.55) : vec3(1.0,0.7,0.45);
        totalEmissiveRadiance += gStore * shopCol * uNight * step(0.35, shop) * (0.12 + 0.22*shop) * (0.6 + 0.4*smoothstep(0.3, 3.5, vBU.y));
        if (vB.w < 0.5 && vH > 85.0) {
          float band = smoothstep(vH-7.0, vH-6.0, vBU.y) * (1.0 - smoothstep(vH-1.5, vH-0.5, vBU.y));
          totalEmissiveRadiance += crownCol(vB.y) * band * uNight * 2.0;
          // vertical edge LED strips
          float ed = step(0.985, fract(vBU.x/9.0)); totalEmissiveRadiance += crownCol(vB.y) * ed * uNight * 0.9 * smoothstep(vH*0.3, vH, vBU.y);
        }
        if (vB.w > 2.5) {
          float band = smoothstep(vH-3.0, vH-2.6, vBU.y) * (1.0 - smoothstep(vH-1.6, vH-1.2, vBU.y));
          vec3 hue = 0.5 + 0.5*cos(6.2831*(vBU.x*0.004 + uTime*0.05 + vec3(0.0,0.33,0.67)));
          totalEmissiveRadiance += hue * band * (0.25 + uNight*1.0);
        }
      } else {
        // rooftop aviation / plant lights
        float b = step(0.985, h21(floor(vW.xz/3.0)));
        totalEmissiveRadiance += vec3(1.0,0.15,0.1) * b * uNight * step(60.0, vH) * (0.5+0.5*sin(uTime*3.0 + vB.y*20.0));
      }
      if (abs(vB.x - uSel) < 0.5) totalEmissiveRadiance += vec3(1.0,0.42,0.05) * (0.35 + 0.2*sin(uTime*5.0));
      else if (abs(vB.x - uHover) < 0.5) totalEmissiveRadiance += vec3(1.0,0.5,0.15) * 0.16;
    `,
  }, 'facade');
  mat.transparent = false;
  return mat;
}

export interface BuildingSet { mesh: THREE.Mesh; info: BuildingInfo[]; material: THREE.Material }

export function buildBuildings(map: MapData, towerCentres: XZ[]): BuildingSet {
  const g = new GeoBuilder({ aB: 4, aTint: 3, aH: 1 });
  const info: BuildingInfo[] = [];
  const rnd = seeded(42);
  const col = new THREE.Color();
  const nearTower = (c: XZ) => towerCentres.some((t) => Math.hypot(t[0] - c[0], t[1] - c[1]) < 60);

  const add = (b: { n: string; h: number; mh: number; use: string; lv: number; p: XZ[]; k?: number }, styleOverride?: number) => {
    const idx = info.length;
    const c = centroid(b.p);
    let style = b.h >= 70 ? 0 : b.h >= 24 ? 1 : 2;
    const name = b.n || '';
    if (/suria|avenue k|mall|plaza|retail/i.test(name) || b.use === 'retail' || b.use === 'mall') style = 3;
    if (styleOverride !== undefined) style = styleOverride;
    const palette = style === 0 ? GLASS_TINTS : style === 1 ? CONCRETE : style === 2 ? LOWRISE : MALL;
    col.set(palette[Math.floor(rnd() * palette.length)]).convertSRGBToLinear();
    const seed = rnd();
    info.push({ idx, name, height: b.h, levels: b.lv || Math.round(b.h / 3.6), use: b.use, known: !!b.k, c });
    extrude(g, b.p, b.mh, b.h, (roof) => ({ aB: [idx, seed, roof ? 1 : 0, style], aTint: [col.r, col.g, col.b], aH: [b.h] }));
  };

  for (const b of map.buildings) {
    if (b.n === 'Menara Berkembar Petronas') { add({ ...b, h: 6 }, 3); info[info.length - 1].special = 'petronas-podium'; continue; }
    add(b);
  }
  // non-Petronas building parts (e.g. Menara Maxis crown tiers)
  for (const p of map.towerParts) {
    if (nearTower(centroid(p.p))) continue;
    add({ n: 'Menara Maxis', h: p.h, mh: p.mh, use: 'office', lv: 0, p: p.p, k: 1 }, 0);
  }
  const material = makeFacadeMaterial();
  const mesh = new THREE.Mesh(g.build(), material);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
  return { mesh, info, material };
}

export function buildingIndexFromHit(mesh: THREE.Mesh, faceA: number) {
  const a = mesh.geometry.getAttribute('aB') as THREE.BufferAttribute;
  return a.getX(faceA);
}

export function findBuilding(map: MapData, name: RegExp): Building | undefined {
  return map.buildings.find((b) => name.test(b.n));
}
