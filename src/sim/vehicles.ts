import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patch, pick } from '../core/shaders';

export type VType = 'hatch' | 'sedan' | 'suv' | 'mpv' | 'taxi' | 'bus' | 'moto' | 'lorry' | 'patrol' | 'tow' | 'marshal';
export interface VSpec { L: number; W: number; H: number; plateY: number; maxKmh: number; label: string; models: string[] }
export const SPEC: Record<VType, VSpec> = {
  hatch: { L: 3.9, W: 1.7, H: 1.5, plateY: 0.5, maxKmh: 140, label: 'Hatchback', models: ['Perodua Myvi', 'Perodua Axia', 'Proton Iriz', 'Honda Jazz'] },
  sedan: { L: 4.55, W: 1.76, H: 1.45, plateY: 0.48, maxKmh: 170, label: 'Sedan', models: ['Proton Saga', 'Honda City', 'Toyota Vios', 'Proton Persona', 'Honda Civic', 'Mercedes C-Class'] },
  suv: { L: 4.65, W: 1.86, H: 1.7, plateY: 0.55, maxKmh: 170, label: 'SUV', models: ['Proton X70', 'Proton X50', 'Honda CR-V', 'Perodua Ativa', 'Toyota Fortuner'] },
  mpv: { L: 4.8, W: 1.85, H: 1.85, plateY: 0.55, maxKmh: 150, label: 'MPV', models: ['Perodua Alza', 'Toyota Vellfire', 'Proton Exora', 'Toyota Innova'] },
  taxi: { L: 4.55, W: 1.76, H: 1.45, plateY: 0.48, maxKmh: 150, label: 'Taxi', models: ['Proton Persona (Teksi)', 'Toyota Vios (Teksi)'] },
  bus: { L: 12, W: 2.55, H: 3.2, plateY: 0.7, maxKmh: 90, label: 'Bus', models: ['RapidKL bus', 'GoKL city bus'] },
  moto: { L: 2.0, W: 0.75, H: 1.4, plateY: 0.75, maxKmh: 130, label: 'Motorcycle', models: ['Honda EX5', 'Yamaha Y15ZR', 'Honda RS-X', 'Modenas Kriss'] },
  lorry: { L: 6.6, W: 2.1, H: 2.9, plateY: 0.6, maxKmh: 100, label: 'Light lorry', models: ['Isuzu N-Series', 'Hino 300', 'Daihatsu Delta'] },
  patrol: { L: 2.2, W: 0.85, H: 1.5, plateY: 0.75, maxKmh: 140, label: 'PDRM traffic patrol', models: ['PDRM Trafik bike'] },
  tow: { L: 6.4, W: 2.1, H: 2.6, plateY: 0.6, maxKmh: 90, label: 'Tow truck', models: ['DBKL / contractor tow'] },
  marshal: { L: 4.7, W: 1.85, H: 1.75, plateY: 0.55, maxKmh: 120, label: 'DBKL marshal 4x4', models: ['Traffic marshal unit'] },
};

const PART = { paint: 0, glass: 1, black: 2, head: 3, tail: 4, chrome: 5, white: 6, amber: 7, cloth: 8, beaconR: 9, beaconB: 10, orange: 11 };

function tag(g: THREE.BufferGeometry, part: number) {
  if (g.getAttribute('uv')) g.deleteAttribute('uv');
  if (g.getAttribute('uv1')) g.deleteAttribute('uv1');
  const n = g.getAttribute('position').count;
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1));
  if (g.index) g = g.toNonIndexed();
  return g;
}
function box(w: number, h: number, l: number, x: number, y: number, z: number, part: number) {
  return tag(new THREE.BoxGeometry(w, h, l).translate(x, y, z), part);
}
function profile(pts: [number, number][], width: number, bevel: number, part: number) {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 1 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2); // length (x) -> +z forward, width -> x
  g.deleteAttribute('uv');
  return tag(g, part);
}
function wheel(x: number, z: number, r: number, w: number) {
  const t = new THREE.CylinderGeometry(r, r, w, 18).rotateZ(Math.PI / 2).translate(x, r, z);
  t.deleteAttribute('uv');
  const hub = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 10).rotateZ(Math.PI / 2).translate(x, r, z);
  hub.deleteAttribute('uv');
  return [tag(t, PART.black), tag(hub, PART.chrome)];
}
function lights(L: number, W: number, y: number, inset = 0.25) {
  const out: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    out.push(box(0.36, 0.12, 0.06, sx * (W / 2 - inset), y, L / 2 + 0.01, PART.head));
    out.push(box(0.34, 0.12, 0.06, sx * (W / 2 - inset), y + 0.04, -L / 2 - 0.01, PART.tail));
    out.push(box(0.1, 0.08, 0.07, sx * (W / 2 - 0.08), y, L / 2 - 0.02, PART.amber));
    out.push(box(0.1, 0.08, 0.07, sx * (W / 2 - 0.08), y + 0.04, -L / 2 + 0.02, PART.amber));
  }
  return out;
}

function carGeo(t: VType): THREE.BufferGeometry {
  const s = SPEC[t];
  const { L, W, H } = s;
  const parts: THREE.BufferGeometry[] = [];
  const r = t === 'suv' || t === 'mpv' || t === 'marshal' ? 0.36 : 0.31;
  const yb = t === 'suv' || t === 'marshal' ? 1.05 : t === 'mpv' ? 1.0 : 0.92; // beltline
  const hl = t === 'mpv' ? 0.75 : t === 'hatch' ? 0.85 : t === 'suv' || t === 'marshal' ? 0.95 : 1.05; // hood
  const tl = t === 'hatch' || t === 'suv' || t === 'mpv' || t === 'marshal' ? 0.12 : 0.85; // trunk
  const lower: [number, number][] = [
    [-L / 2 + 0.14, 0.24], [L / 2 - 0.18, 0.24], [L / 2 - 0.04, 0.32], [L / 2, 0.46], [L / 2 + 0.01, 0.64], [L / 2 - 0.06, yb - 0.2],
    [L / 2 - 0.2, yb - 0.08], [L / 2 - hl * 0.55, yb - 0.01], [L / 2 - hl, yb],
    [-L / 2 + tl, yb], [-L / 2 + Math.min(tl, 0.3) * 0.5, yb - 0.04], [-L / 2 + 0.02, yb - 0.14], [-L / 2, 0.7], [-L / 2 + 0.03, 0.36],
  ];
  parts.push(profile(lower, W, 0.1, PART.paint));
  // wheel arches & sills
  for (const z of [L / 2 - 0.8, -L / 2 + 0.75]) for (const sx of [-1, 1]) parts.push(box(0.04, 0.2, r * 2.2, sx * (W / 2 + 0.005), r * 1.85, z, PART.black));
  for (const sx of [-1, 1]) parts.push(box(0.03, 0.1, L - 2.3, sx * (W / 2 + 0.005), 0.3, -0.02, PART.black));
  const ws = t === 'mpv' ? 0.75 : t === 'hatch' ? 0.7 : 0.8; // windshield run
  const rw = t === 'hatch' || t === 'suv' || t === 'mpv' || t === 'marshal' ? 0.22 : 0.62;
  const roofY = H - 0.04;
  const cabin: [number, number][] = [[L / 2 - hl, yb], [L / 2 - hl - ws, roofY], [-L / 2 + tl + rw, roofY], [-L / 2 + tl, yb]];
  parts.push(profile(cabin, W - 0.16, 0.04, PART.glass));
  const roof: [number, number][] = [[L / 2 - hl - ws + 0.08, roofY - 0.05], [-L / 2 + tl + rw - 0.06, roofY - 0.05], [-L / 2 + tl + rw - 0.02, roofY + 0.02], [L / 2 - hl - ws + 0.04, roofY + 0.02]];
  parts.push(profile(roof, W - 0.12, 0.02, PART.paint));
  // B-pillar
  parts.push(box(W - 0.13, roofY - yb, 0.12, 0, (roofY + yb) / 2, (L / 2 - hl - ws + (-L / 2 + tl + rw)) / 2 + 0.1, PART.paint));
  for (const [x, z] of [[-W / 2 + 0.12, L / 2 - 0.8], [W / 2 - 0.12, L / 2 - 0.8], [-W / 2 + 0.12, -L / 2 + 0.75], [W / 2 - 0.12, -L / 2 + 0.75]]) parts.push(...wheel(x, z, r, 0.24));
  parts.push(...lights(L, W, 0.66));
  parts.push(box(W - 0.2, 0.12, 0.08, 0, 0.36, L / 2 + 0.0, PART.black)); // grille/bumper
  parts.push(box(W - 0.2, 0.1, 0.08, 0, 0.36, -L / 2 - 0.0, PART.black));
  for (const sx of [-1, 1]) parts.push(box(0.14, 0.1, 0.22, sx * (W / 2 + 0.04), yb + 0.05, L / 2 - hl - 0.15, PART.black)); // mirrors
  if (t === 'taxi') parts.push(box(0.7, 0.2, 0.3, 0, roofY + 0.12, -0.2, PART.white));
  if (t === 'marshal') {
    parts.push(box(0.5, 0.12, 0.25, -0.3, roofY + 0.08, 0.0, PART.beaconR));
    parts.push(box(0.5, 0.12, 0.25, 0.3, roofY + 0.08, 0.0, PART.beaconB));
    parts.push(box(W + 0.01, 0.16, L * 0.7, 0, 0.75, -0.1, PART.orange));
  }
  return mergeGeometries(parts)!;
}

function busGeo(): THREE.BufferGeometry {
  const { L, W, H } = SPEC.bus;
  const p: THREE.BufferGeometry[] = [];
  p.push(box(W, H - 0.45, L, 0, 0.45 + (H - 0.45) / 2, 0, PART.paint));
  p.push(box(W + 0.03, 1.15, L - 1.6, 0, 2.05, -0.5, PART.glass));
  p.push(box(W - 0.2, 1.6, 0.06, 0, 2.0, L / 2 + 0.01, PART.glass));
  p.push(box(W - 0.1, 0.12, L - 0.4, 0, H + 0.05, 0, PART.white));
  p.push(box(W - 0.6, 0.3, 2.6, 0, H + 0.2, -L / 2 + 2.2, PART.white)); // aircon pod
  p.push(box(1.3, 0.25, 0.05, 0, H - 0.35, L / 2 + 0.03, PART.amber)); // destination LED
  for (const [x, z] of [[-W / 2 + 0.18, L / 2 - 2.4], [W / 2 - 0.18, L / 2 - 2.4], [-W / 2 + 0.18, -L / 2 + 3.0], [W / 2 - 0.18, -L / 2 + 3.0]]) p.push(...wheel(x, z, 0.5, 0.34));
  p.push(...lights(L, W, 0.8, 0.3));
  return mergeGeometries(p)!;
}

function lorryGeo(t: 'lorry' | 'tow'): THREE.BufferGeometry {
  const { L, W, H } = SPEC[t];
  const p: THREE.BufferGeometry[] = [];
  const cabL = 1.7;
  p.push(box(W, 1.9, cabL, 0, 0.55 + 0.95, L / 2 - cabL / 2, PART.paint));
  p.push(box(W - 0.1, 0.75, 0.05, 0, 1.85, L / 2 + 0.01, PART.glass));
  for (const sx of [-1, 1]) p.push(box(0.05, 0.6, 0.8, sx * (W / 2 + 0.01), 1.85, L / 2 - 0.5, PART.glass));
  if (t === 'lorry') p.push(box(W + 0.05, H - 0.6, L - cabL - 0.15, 0, 0.6 + (H - 0.6) / 2, -cabL / 2 - 0.05, PART.white));
  else {
    p.push(box(W, 0.3, L - cabL - 0.1, 0, 0.9, -cabL / 2, PART.black));
    p.push(box(0.25, 1.6, 0.25, 0, 1.8, -L / 2 + 0.6, PART.orange));
    p.push(box(0.2, 0.2, 2.0, 0, 2.5, -L / 2 + 0.0, PART.orange));
    p.push(box(0.7, 0.14, 0.25, 0, 2.55, L / 2 - 0.85, PART.amber));
  }
  p.push(box(W - 0.2, 0.25, 0.1, 0, 0.5, L / 2 + 0.02, PART.black));
  for (const [x, z] of [[-W / 2 + 0.15, L / 2 - 1.0], [W / 2 - 0.15, L / 2 - 1.0], [-W / 2 + 0.15, -L / 2 + 1.2], [W / 2 - 0.15, -L / 2 + 1.2]]) p.push(...wheel(x, z, 0.42, 0.3));
  p.push(...lights(L, W, 0.75, 0.25));
  return mergeGeometries(p)!;
}

function motoGeo(patrol: boolean): THREE.BufferGeometry {
  const p: THREE.BufferGeometry[] = [];
  const L = patrol ? 2.2 : 1.95;
  p.push(...wheel(0, L / 2 - 0.35, 0.3, 0.1), ...wheel(0, -L / 2 + 0.35, 0.3, 0.12));
  p.push(box(0.28, 0.35, 1.1, 0, 0.62, 0, patrol ? PART.white : PART.paint));
  p.push(box(0.3, 0.2, 0.5, 0, 0.88, 0.45, patrol ? PART.white : PART.paint));
  p.push(box(0.6, 0.05, 0.05, 0, 1.08, 0.62, PART.black)); // handlebar
  // rider
  p.push(box(0.36, 0.55, 0.26, 0, 1.25, -0.05, patrol ? PART.white : PART.cloth));
  p.push(box(0.3, 0.42, 0.18, 0, 0.88, 0.05, PART.cloth).rotateX(0));
  const helm = new THREE.SphereGeometry(0.16, 10, 8).translate(0, 1.66, -0.02); helm.deleteAttribute('uv');
  p.push(tag(helm, patrol ? PART.white : PART.paint));
  p.push(box(0.14, 0.08, 0.05, 0, 0.9, L / 2 - 0.05, PART.head));
  p.push(box(0.14, 0.07, 0.05, 0, 0.82, -L / 2 + 0.1, PART.tail));
  if (patrol) {
    p.push(box(0.1, 0.1, 0.1, -0.15, 1.15, -0.6, PART.beaconR));
    p.push(box(0.1, 0.1, 0.1, 0.15, 1.15, -0.6, PART.beaconB));
    p.push(box(0.55, 0.38, 0.4, 0, 0.75, -0.6, PART.white));
  }
  return mergeGeometries(p)!;
}

export function vehicleGeometry(t: VType) {
  if (t === 'bus') return busGeo();
  if (t === 'lorry' || t === 'tow') return lorryGeo(t);
  if (t === 'moto' || t === 'patrol') return motoGeo(t === 'patrol');
  return carGeo(t);
}

/** state bits: 1 brake, 2 hazard, 4 flagged, 8 selected, 16 beacons */
export function vehicleMaterial() {
  return patch(new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.3, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 2.2 }), {
    vHead: 'attribute float aPart; attribute float aState; varying float vPart; varying float vState;',
    vBody: 'vPart = aPart; vState = aState;',
    fHead: 'varying float vPart; varying float vState; float gG;',
    color: `
      float pt = floor(vPart + 0.5);
      gG = 0.0;
      if (pt == 1.0) { diffuseColor.rgb = vec3(0.02,0.04,0.06); gG = 1.0; }
      else if (pt == 2.0) diffuseColor.rgb = vec3(0.02);
      else if (pt == 3.0) diffuseColor.rgb = vec3(0.9);
      else if (pt == 4.0) diffuseColor.rgb = vec3(0.35,0.0,0.0);
      else if (pt == 5.0) diffuseColor.rgb = vec3(0.6);
      else if (pt == 6.0) diffuseColor.rgb = vec3(0.92);
      else if (pt == 7.0) diffuseColor.rgb = vec3(0.6,0.3,0.0);
      else if (pt == 8.0) diffuseColor.rgb = vec3(0.07,0.07,0.09);
      else if (pt == 9.0) diffuseColor.rgb = vec3(0.4,0.0,0.0);
      else if (pt == 10.0) diffuseColor.rgb = vec3(0.0,0.05,0.4);
      else if (pt == 11.0) diffuseColor.rgb = vec3(1.0,0.35,0.02);
    `,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.04, gG); if (floor(vPart+0.5) == 2.0) roughnessFactor = 0.9;',
    metal: 'metalnessFactor = mix(metalnessFactor, 0.9, gG); if (floor(vPart+0.5) == 2.0 || floor(vPart+0.5) == 8.0) metalnessFactor = 0.0;',
    emissive: `
      float pt2 = floor(vPart + 0.5);
      float st = vState;
      float brake = mod(st, 2.0);
      float hazard = mod(floor(st/2.0), 2.0);
      float flagged = mod(floor(st/4.0), 2.0);
      float selected = mod(floor(st/8.0), 2.0);
      float beacons = mod(floor(st/16.0), 2.0);
      float blink = step(0.5, fract(uTime*1.6));
      if (pt2 == 3.0) totalEmissiveRadiance += vec3(1.0,0.95,0.86) * (0.3 + uNight*4.0);
      if (pt2 == 4.0) totalEmissiveRadiance += vec3(1.0,0.04,0.02) * (0.15 + uNight*1.2 + brake*3.5);
      if (pt2 == 7.0) totalEmissiveRadiance += vec3(1.0,0.5,0.0) * hazard * blink * 4.0;
      if (pt2 == 9.0) totalEmissiveRadiance += vec3(1.0,0.05,0.05) * beacons * step(0.5, fract(uTime*3.0)) * 6.0;
      if (pt2 == 10.0) totalEmissiveRadiance += vec3(0.1,0.25,1.0) * beacons * (1.0-step(0.5, fract(uTime*3.0))) * 6.0;
      if (pt2 == 0.0 || pt2 == 11.0) {
        totalEmissiveRadiance += vec3(1.0,0.12,0.15) * flagged * (0.35 + 0.35*sin(uTime*8.0));
        totalEmissiveRadiance += vec3(1.0,0.45,0.05) * selected * (0.3 + 0.2*sin(uTime*5.0));
      }
    `,
  }, 'vehicle');
}

// ---------- Malaysian number plates ----------
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXY';
const L1 = () => LETTERS[(Math.random() * LETTERS.length) | 0];
export function makePlate(t: VType): string {
  const num = () => String(1 + Math.floor(Math.random() * (Math.random() < 0.2 ? 999 : 9999)));
  if (t === 'taxi') return `H${L1()}${L1()} ${num()}`;
  if (t === 'patrol') return `PDRM ${100 + ((Math.random() * 800) | 0)}`;
  if (t === 'marshal') return `DBKL ${10 + ((Math.random() * 80) | 0)}`;
  if (t === 'bus') return `W${L1()}${L1()} ${num()}`;
  const r = Math.random();
  const prefix = r < 0.5 ? 'W' : r < 0.68 ? 'V' : r < 0.9 ? 'B' : pick(['J', 'P', 'A', 'N', 'M', 'K']);
  const nLet = prefix === 'W' || prefix === 'V' || prefix === 'B' ? 2 : 2;
  let s = prefix; for (let i = 0; i < nLet; i++) s += L1();
  return `${s} ${num()}`;
}

export class PlateAtlas {
  canvas = document.createElement('canvas');
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  cols = 16; rows = 32; sw = 256; sh = 64;
  free: number[] = [];
  constructor() {
    this.canvas.width = this.cols * this.sw; this.canvas.height = this.rows * this.sh;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    for (let i = this.cols * this.rows - 1; i >= 0; i--) this.free.push(i);
  }
  alloc(text: string): number {
    const slot = this.free.pop() ?? 0;
    this.draw(slot, text);
    return slot;
  }
  release(slot: number) { this.free.push(slot); }
  draw(slot: number, text: string) {
    const c = this.ctx, x = (slot % this.cols) * this.sw, y = Math.floor(slot / this.cols) * this.sh;
    c.fillStyle = '#0a0a0a'; c.fillRect(x, y, this.sw, this.sh);
    c.strokeStyle = '#d8d8d8'; c.lineWidth = 3; c.strokeRect(x + 4, y + 4, this.sw - 8, this.sh - 8);
    c.fillStyle = '#f5f5f5';
    c.font = 'bold 44px "Arial Narrow", Arial, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, x + this.sw / 2, y + this.sh / 2 + 2, this.sw - 20);
    this.tex.needsUpdate = true;
  }
  material() {
    const m = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.5, metalness: 0.1, emissive: '#ffffff', emissiveMap: this.tex, emissiveIntensity: 0.25 });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aSlot;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vec2 slotUv = uv * vec2(1.0/16.0, 1.0/32.0) + vec2(mod(aSlot,16.0)/16.0, (31.0 - floor(aSlot/16.0))/32.0);
          #ifdef USE_MAP
            vMapUv = slotUv;
          #endif
          #ifdef USE_EMISSIVEMAP
            vEmissiveMapUv = slotUv;
          #endif`);
    };
    m.customProgramCacheKey = () => 'plate';
    return m;
  }
}

// bright, toy-model colours with enough whites and silvers to stay believable
export const PAINTS = ['#ffffff', '#f2f2f0', '#c9cdd2', '#1b1d22', '#e63946', '#ff6a13', '#ffc300', '#2a9d8f', '#1d70b8', '#00b4d8', '#7b3fe4', '#2bb673', '#e6007e', '#8ecae6', '#f4a261', '#a3171c', '#0e4d92', '#ffd6e0'];
export const TAXI_PAINTS = ['#c41e24', '#1d4f9c', '#e1e3e6'];
export const BUS_PAINTS = ['#f4f6f8', '#e8eef3'];
