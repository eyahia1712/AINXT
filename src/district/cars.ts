import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { G, mat4 } from './kit';
import { EXT } from './layout';

export type CarType = 'sedan' | 'hatch' | 'suv' | 'mpv' | 'taxi' | 'bus';
export const CAR_LEN: Record<CarType, number> = { sedan: 4.6, hatch: 3.9, suv: 4.8, mpv: 4.9, taxi: 4.6, bus: 11.2 };

/** Plinth clipping: vehicles are cut cleanly at the diorama edge, like a model city. */
export const CLIP = [
  new THREE.Plane(new THREE.Vector3(1, 0, 0), -EXT.x0), new THREE.Plane(new THREE.Vector3(-1, 0, 0), EXT.x1),
  new THREE.Plane(new THREE.Vector3(0, 0, 1), -EXT.z0), new THREE.Plane(new THREE.Vector3(0, 0, -1), EXT.z1),
];

const _col = new THREE.Color();
class Part {
  geos: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: string, paint: number, m: THREE.Matrix4) {
    let q = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
    q.applyMatrix4(m);
    const n = q.attributes.position.count; _col.set(color);
    const c = new Float32Array(n * 3), p = new Float32Array(n);
    for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; p[i] = paint; }
    q.setAttribute('color', new THREE.BufferAttribute(c, 3)); q.setAttribute('aPaint', new THREE.BufferAttribute(p, 1));
    this.geos.push(q);
  }
  merge() { return mergeGeometries(this.geos, false)!; }
}
const rb = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const GLASS = '#1c2733', TYRE = '#18191c', RIM = '#c9ccd1', TRIM = '#2a2d33';

function wheels(p: Part, xs: number[], zw: number, r: number) {
  const t = new THREE.CylinderGeometry(r, r, 0.28, 14); t.rotateX(Math.PI / 2);
  const h = new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.3, 10); h.rotateX(Math.PI / 2);
  for (const x of xs) for (const s of [-1, 1]) { p.add(t, TYRE, 0, mat4(x, r, s * zw)); p.add(h, RIM, 0, mat4(x, r, s * (zw + 0.01))); }
}

/** Returns { body, lights } geometries. Local +x = forward, origin on the ground at the vehicle centre. */
export function carGeometry(type: CarType) {
  const p = new Part(), l = new Part();
  const L = CAR_LEN[type];
  if (type === 'bus') {
    const W = 2.5;
    p.add(rb(L, 2.6, W, 0.25), '#ffffff', 1, mat4(0, 0.45 + 1.3, 0));
    p.add(box(L - 0.6, 1.0, W + 0.02), GLASS, 0, mat4(0.1, 2.15, 0));
    p.add(box(0.06, 1.5, W - 0.3), GLASS, 0, mat4(L / 2 + 0.005, 1.95, 0));
    p.add(rb(L - 0.4, 0.3, W - 0.3, 0.1), '#f2f2f2', 0, mat4(0, 3.12, 0));
    p.add(box(3.2, 0.5, 1.4), '#e4e4e4', 0, mat4(-2, 3.35, 0));
    p.add(box(L + 0.04, 0.22, W + 0.04), TRIM, 0, mat4(0, 0.55, 0));
    wheels(p, [-L / 2 + 2.2, L / 2 - 2.4], W / 2 - 0.12, 0.5);
    l.add(box(0.06, 0.22, 0.5), '#fff6d8', 0, mat4(L / 2 + 0.03, 0.9, 0.85)); l.add(box(0.06, 0.22, 0.5), '#fff6d8', 0, mat4(L / 2 + 0.03, 0.9, -0.85));
    l.add(box(0.06, 0.4, 0.22), '#ff2a2a', 0, mat4(-L / 2 - 0.03, 1.1, 1.0)); l.add(box(0.06, 0.4, 0.22), '#ff2a2a', 0, mat4(-L / 2 - 0.03, 1.1, -1.0));
    l.add(box(0.05, 0.3, 1.6), '#ffb340', 0, mat4(L / 2 + 0.03, 2.85, 0));
    return { body: p.merge(), lights: l.merge() };
  }
  const W = type === 'hatch' ? 1.72 : type === 'suv' || type === 'mpv' ? 1.88 : 1.8;
  const bodyH = type === 'suv' ? 0.92 : type === 'mpv' ? 0.9 : 0.74;
  const clear = type === 'suv' ? 0.36 : 0.28;
  const bodyY = clear + bodyH / 2;
  p.add(rb(L, bodyH, W, 0.22), '#ffffff', 1, mat4(0, bodyY, 0));
  // cabin
  const top = clear + bodyH;
  let cabL = 2.4, cabX = -0.15, cabH = 0.62;
  if (type === 'hatch') { cabL = 2.3; cabX = -0.35; }
  if (type === 'suv') { cabL = 2.9; cabX = -0.35; cabH = 0.72; }
  if (type === 'mpv') { cabL = 3.6; cabX = -0.4; cabH = 0.86; }
  p.add(rb(cabL, cabH, W - 0.16, 0.2), GLASS, 0, mat4(cabX, top + cabH / 2 - 0.04, 0));
  p.add(rb(cabL - 0.36, 0.1, W - 0.26, 0.05), '#ffffff', 1, mat4(cabX - 0.05, top + cabH - 0.02, 0));
  // pillars (paint) for a less "box with glass" look
  p.add(box(0.14, cabH - 0.1, W - 0.12), '#ffffff', 1, mat4(cabX + 0.15, top + cabH / 2 - 0.04, 0));
  // bumpers, grille, mirrors
  p.add(box(0.16, 0.24, W - 0.1), TRIM, 0, mat4(L / 2 - 0.02, clear + 0.14, 0));
  p.add(box(0.16, 0.24, W - 0.1), TRIM, 0, mat4(-L / 2 + 0.02, clear + 0.14, 0));
  p.add(box(0.05, 0.18, 0.7), '#16181b', 0, mat4(L / 2 + 0.05, bodyY + 0.02, 0));
  for (const s of [-1, 1]) p.add(box(0.18, 0.12, 0.16), TRIM, 0, mat4(cabX + cabL / 2 - 0.1, top + 0.08, s * (W / 2 + 0.06)));
  if (type === 'suv') p.add(box(cabL - 0.6, 0.06, 0.06), TRIM, 0, mat4(cabX, top + cabH + 0.06, 0.6)), p.add(box(cabL - 0.6, 0.06, 0.06), TRIM, 0, mat4(cabX, top + cabH + 0.06, -0.6));
  if (type === 'taxi') { p.add(box(0.5, 0.22, 0.9), '#ffd000', 0, mat4(cabX, top + cabH + 0.12, 0)); }
  wheels(p, [L / 2 - 0.92, -L / 2 + 0.92], W / 2 - 0.1, type === 'suv' ? 0.4 : 0.34);
  for (const s of [-1, 1]) {
    l.add(box(0.06, 0.12, 0.36), '#fff6d8', 0, mat4(L / 2 + 0.01, bodyY + 0.12, s * (W / 2 - 0.32)));
    l.add(box(0.06, 0.13, 0.4), '#ff2a2a', 0, mat4(-L / 2 - 0.01, bodyY + 0.14, s * (W / 2 - 0.3)));
  }
  return { body: p.merge(), lights: l.merge() };
}

/** Paint-mask car material: instance colour tints only the painted panels. */
export function carMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25, envMapIntensity: 1.1, clippingPlanes: CLIP });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPaint;')
      .replace('#include <color_vertex>', `
        vColor = vec4(1.0); vColor.xyz = color.xyz;
        #ifdef USE_INSTANCING_COLOR
          vColor.xyz *= mix(vec3(1.0), instanceColor.xyz, aPaint);
        #endif`);
  };
  m.customProgramCacheKey = () => 'car-paint-v2';
  return m;
}

export function lightMaterial() {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, clippingPlanes: CLIP });
  return m;
}

/** Car paint palette — real-world mix with a colourful city twist. */
export const PAINTS = ['#f4f4f1', '#f4f4f1', '#c3c7cd', '#2b2e35', '#d23a30', '#2856b8', '#f0b429', '#22a39a', '#ef7d36', '#7a52d6', '#8dc860', '#e85d8a', '#4fb3e8', '#f4f4f1', '#c3c7cd'];
export const BUS_PAINTS = ['#e8433a', '#1a7f5a', '#2856b8', '#ff6a13'];

// ───────────────────────── emergency & service units ─────────────────────────
export type UnitKind = 'ambulance' | 'police' | 'fire' | 'tow';
export interface UnitModel { group: THREE.Group; beacons: { mesh: THREE.Mesh; col: string; phase: number }[]; len: number }

export function unitModel(kind: UnitKind): UnitModel {
  const g = new THREE.Group();
  const beacons: UnitModel['beacons'] = [];
  const std = (c: string, r = 0.4, mt = 0.2) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: mt, clippingPlanes: CLIP });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  const glass = std(GLASS, 0.1, 0.4), tyre = std(TYRE, 0.8, 0), trim = std(TRIM, 0.6, 0.1);
  const wheelSet = (xs: number[], zw: number, r: number) => {
    const t = new THREE.CylinderGeometry(r, r, 0.3, 14); t.rotateX(Math.PI / 2);
    for (const x of xs) for (const s of [-1, 1]) add(t, tyre, x, r, s * zw);
  };
  const beacon = (x: number, y: number, z: number, col: string, phase: number, w = 0.5) => {
    const m = add(new THREE.BoxGeometry(0.3, 0.16, w), new THREE.MeshBasicMaterial({ color: col, toneMapped: false, clippingPlanes: CLIP }), x, y, z);
    m.castShadow = false;
    beacons.push({ mesh: m, col, phase });
  };
  let len = 5;
  if (kind === 'ambulance') {
    len = 5.6;
    add(rb(5.6, 1.9, 2.1, 0.2), std('#ffffff', 0.35), 0, 0.35 + 0.95, 0);
    add(rb(1.4, 0.8, 2.0, 0.15), glass, 2.0, 1.9, 0);
    add(box(5.62, 0.34, 2.12), std('#ff6a13', 0.4), 0, 1.15, 0);
    add(box(4.0, 0.14, 2.12), std('#e5281e', 0.4), -0.6, 1.5, 0);
    const cross = std('#e5281e', 0.4);
    add(box(0.9, 0.04, 0.3), cross, -1, 2.27, 0); add(box(0.3, 0.04, 0.9), cross, -1, 2.27, 0);
    wheelSet([1.8, -1.7], 0.95, 0.38);
    beacon(1.7, 2.35, 0.55, '#ff2d3d', 0); beacon(1.7, 2.35, -0.55, '#2d6bff', 0.5); beacon(-2.6, 2.3, 0, '#ff2d3d', 0.25, 1.4);
  } else if (kind === 'police') {
    len = 4.8;
    add(rb(4.8, 0.76, 1.84, 0.22), std('#ffffff', 0.3), 0, 0.66, 0);
    add(box(2.2, 0.5, 1.86), std('#1d4fa8', 0.35), -0.1, 0.66, 0);
    add(rb(2.4, 0.6, 1.66, 0.2), glass, -0.15, 1.3, 0);
    add(box(4.82, 0.08, 1.86), std('#ffc300', 0.4), 0, 0.98, 0);
    add(box(0.5, 0.12, 1.3), trim, -0.1, 1.66, 0);
    wheelSet([1.5, -1.5], 0.84, 0.34);
    beacon(-0.1, 1.76, 0.36, '#2d6bff', 0); beacon(-0.1, 1.76, -0.36, '#ff2d3d', 0.5);
  } else if (kind === 'fire') {
    len = 8.6;
    add(rb(2.2, 2.3, 2.4, 0.2), std('#d8231b', 0.35), 3.1, 0.5 + 1.15, 0);
    add(rb(0.9, 0.9, 2.3, 0.1), glass, 3.85, 2.05, 0);
    add(box(6.2, 2.0, 2.4), std('#d8231b', 0.35), -1.0, 0.5 + 1.0, 0);
    add(box(6.22, 0.22, 2.42), std('#f4f4f1', 0.4), -1.0, 1.55, 0);
    for (let i = 0; i < 4; i++) add(box(1.3, 1.6, 0.04), std('#b71c15', 0.3, 0.5), -3.4 + i * 1.5, 1.4, 1.22);
    add(box(6.6, 0.16, 0.9), std('#c9ccd1', 0.3, 0.7), -0.6, 2.75, 0);
    for (let i = 0; i < 10; i++) add(box(0.08, 0.08, 0.9), std('#c9ccd1', 0.3, 0.7), -3.6 + i * 0.66, 2.88, 0);
    wheelSet([3.1, -1.6, -3.0], 1.05, 0.5);
    beacon(3.4, 2.92, 0.7, '#ff2d3d', 0); beacon(3.4, 2.92, -0.7, '#ff2d3d', 0.5); beacon(-4.1, 2.6, 0, '#ffb340', 0.25, 1.2);
  } else {
    len = 7;
    add(rb(2.2, 2.0, 2.3, 0.2), std('#ffc300', 0.35), 2.3, 0.5 + 1.0, 0);
    add(rb(0.9, 0.8, 2.2, 0.1), glass, 3.0, 1.9, 0);
    add(box(4.6, 0.6, 2.3), std('#2b2e35', 0.5), -1.1, 0.9, 0);
    add(box(0.3, 2.4, 0.3), std('#ffc300', 0.35), -1.0, 2.2, 0);
    const boom = add(box(3.4, 0.24, 0.24), std('#ffc300', 0.35), -2.4, 2.7, 0); boom.rotation.z = -0.5;
    wheelSet([2.3, -1.4, -2.6], 1.0, 0.46);
    beacon(2.3, 2.62, 0.5, '#ffb340', 0); beacon(2.3, 2.62, -0.5, '#ffb340', 0.5);
  }
  return { group: g, beacons, len };
}

export function tickBeacons(u: UnitModel, t: number, on: boolean) {
  for (const b of u.beacons) {
    const k = on ? (Math.sin((t * 6 + b.phase * Math.PI * 2)) > 0 ? 1 : 0.12) : 0.12;
    (b.mesh.material as THREE.MeshBasicMaterial).color.set(b.col).multiplyScalar(on ? (0.4 + k * (2.4 + G.uNight.value * 1.5)) : 0.3);
  }
}
