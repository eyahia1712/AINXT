import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Shared uniforms for every patched material. */
export const G = {
  uTime: { value: 0 },
  uNight: { value: 0 },
};

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

export function mat4(x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ');
  return new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e), _s.set(sx, sy, sz));
}

/** Window style codes for the facade shader. */
export const WIN = { punched: 0, ribbon: 1, curtain: 2, tall: 3, shop: 4, none: -1 } as const;

/** Collects geometry with per-vertex colour (and facade data) then merges into a single mesh. */
export class Batch {
  parts: THREE.BufferGeometry[] = [];
  constructor(public facade = false) {}

  add(src: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4, win?: { style: number; bay: number; floor: number; seed?: number; base?: number }) {
    let g = src.index ? src.toNonIndexed() : src.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    _c.set(color);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (this.facade) {
      // facade uv in metres, measured in the shape's local frame so bays line up with corners
      const uvm = new Float32Array(n * 2), aw = new Float32Array(n * 4);
      const p = g.attributes.position, nn = g.attributes.normal;
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      const seed = win?.seed ?? Math.floor(Math.random() * 500) / 7;
      for (let i = 0; i < n; i++) {
        const nx = nn.getX(i), ny = nn.getY(i), nz = nn.getZ(i);
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        let u = 0, wall = 0;
        if (Math.abs(ny) < 0.5) {
          wall = 1;
          if (Math.abs(nz) > Math.abs(nx)) u = (x - bb.min.x); else u = (z - bb.min.z);
        }
        uvm[i * 2] = u; uvm[i * 2 + 1] = y - (win?.base ?? bb.min.y);
        const on = win && win.style >= 0 && wall;
        // snap bay so an integer number fits on each face
        let bay = 0;
        if (on) {
          const faceW = Math.abs(nz) > Math.abs(nx) ? bb.max.x - bb.min.x : bb.max.z - bb.min.z;
          bay = faceW / Math.max(1, Math.round(faceW / win!.bay));
        }
        aw[i * 4] = on ? bay : 0; aw[i * 4 + 1] = win?.floor ?? 3.4; aw[i * 4 + 2] = win?.style ?? -1; aw[i * 4 + 3] = seed;
      }
      g.setAttribute('aUvM', new THREE.BufferAttribute(uvm, 2));
      g.setAttribute('aWin', new THREE.BufferAttribute(aw, 4));
    }
    if (m) g.applyMatrix4(m);
    if (!this.facade) g.deleteAttribute('uv');
    else if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    this.parts.push(g);
    return this;
  }

  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, x: number, y: number, z: number, ry = 0, win?: { style: number; bay: number; floor: number; seed?: number }) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(0, h / 2, 0);
    return this.add(g, color, mat4(x, y, z, ry), win ? { ...win, base: 0 } : undefined);
  }

  build(material: THREE.Material, shadows: 'both' | 'receive' | 'cast' | 'none' = 'both') {
    const merged = mergeGeometries(this.parts, false)!;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = shadows === 'both' || shadows === 'cast';
    mesh.receiveShadow = shadows === 'both' || shadows === 'receive';
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return mesh;
  }
}

/** Building facade material: procedural windows, glass that reflects, windows that light up at night. */
export function facadeMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = G.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aUvM; attribute vec4 aWin; varying vec2 vUvM; varying vec4 vWin;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vUvM = aUvM; vWin = aWin;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight; varying vec2 vUvM; varying vec4 vWin;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }`)
      .replace('void main() {', 'void main() { float winM = 0.0; float winLit = 0.0; float winTone = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vWin.x > 0.0) {
          vec2 cell = vUvM / vWin.xy; vec2 f = fract(cell); vec2 id = floor(cell);
          float st = vWin.z;
          vec4 r = st < 0.5 ? vec4(0.22,0.26,0.78,0.80)
                 : st < 1.5 ? vec4(0.0,0.30,1.0,0.88)
                 : st < 2.5 ? vec4(0.03,0.08,0.97,0.98)
                 : st < 3.5 ? vec4(0.16,0.10,0.84,0.82)
                 : vec4(0.04,0.0,0.96,0.80);
          vec2 aa = max(fwidth(cell) * 1.25, vec2(0.002));
          float mx = smoothstep(r.x - aa.x, r.x + aa.x, f.x) * (1.0 - smoothstep(r.z - aa.x, r.z + aa.x, f.x));
          float my = smoothstep(r.y - aa.y, r.y + aa.y, f.y) * (1.0 - smoothstep(r.w - aa.y, r.w + aa.y, f.y));
          // mullions on ribbon / curtain glass
          float mull = 1.0;
          if (st > 0.5 && st < 2.5) { float g = fract(f.x * 2.0); mull = smoothstep(0.0, aa.x * 4.0, g) * smoothstep(0.0, aa.x * 4.0, 1.0 - g); mull = mix(0.55, 1.0, mull); }
          winM = mx * my;
          // far away a window grid turns to moiré: fade to its average coverage
          float lod = smoothstep(0.22, 0.55, max(aa.x, aa.y));
          float avgCov = (r.z - r.x) * (r.w - r.y);
          winM = mix(winM, avgCov * 0.9, lod);
          float rnd = mix(h21(id + vWin.w), 0.5, lod);
          winTone = rnd;
          vec3 glass = mix(vec3(0.075,0.11,0.16), vec3(0.30,0.42,0.54), clamp(f.y * 0.55 + rnd * 0.3, 0.0, 1.0));
          glass = mix(glass * 0.55, glass, mull);
          if (st > 3.5) glass = mix(vec3(0.13,0.15,0.17), vec3(0.42,0.38,0.32), 0.25 + 0.2 * rnd);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, winM);
          // sill shadow just below each window, a soft floor line between storeys
          float sill = smoothstep(r.y - 0.14, r.y - 0.04, f.y) * (1.0 - smoothstep(r.y - 0.04, r.y, f.y)) * mx * (1.0 - lod);
          diffuseColor.rgb *= 1.0 - 0.22 * sill * (1.0 - winM);
          winLit = mix(step(0.56, rnd), 0.4, lod) * winM;
        }
        // gentle darkening at the base of every wall (fake ambient occlusion)
        diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 2.2, vUvM.y + (vWin.x > 0.0 ? 0.0 : 3.0)));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.08, winM);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.35, winM * (1.0 - uNight));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 warm = mix(vec3(1.0,0.70,0.38), vec3(0.78,0.88,1.0), step(0.82, winTone));
        totalEmissiveRadiance += winLit * uNight * warm * (0.45 + 0.5 * fract(winTone * 7.0));`);
  };
  m.customProgramCacheKey = () => 'facade-v4';
  return m;
}

export function solidMaterial(rough = 0.85) {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0 });
}

/** Material whose vertex colours glow at night (lamp heads, signs, LED strips). */
export function glowMaterial(dayK = 0.15, nightK = 2.4) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = G.uNight;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * mix(${dayK.toFixed(3)}, ${nightK.toFixed(3)}, uNight);`);
  };
  m.customProgramCacheKey = () => `glow-${dayK}-${nightK}`;
  return m;
}

/** Rounded rectangle shape with per-corner radius [x0z0, x1z0, x1z1, x0z1] in plan (x, z). */
export function rrShape(x0: number, z0: number, x1: number, z1: number, r: [number, number, number, number]) {
  // Shape lives in (x, y) where y = -z so that rotateX(-PI/2) maps it to (x, z) with the cap facing up.
  const s = new THREE.Shape();
  const P = (x: number, z: number) => [x, -z] as const;
  const [a, b, c, d] = r;
  s.moveTo(...P(x0 + a, z0));
  s.lineTo(...P(x1 - b, z0)); if (b) s.quadraticCurveTo(...P(x1, z0), ...P(x1, z0 + b));
  s.lineTo(...P(x1, z1 - c)); if (c) s.quadraticCurveTo(...P(x1, z1), ...P(x1 - c, z1));
  s.lineTo(...P(x0 + d, z1)); if (d) s.quadraticCurveTo(...P(x0, z1), ...P(x0, z1 - d));
  s.lineTo(...P(x0, z0 + a)); if (a) s.quadraticCurveTo(...P(x0, z0), ...P(x0 + a, z0));
  return s;
}

/** Extruded slab from a plan shape, top at y = top, given thickness. */
export function slab(shape: THREE.Shape, top: number, thick: number, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, top - thick, 0);
  return g;
}

/** Canvas texture helper. */
export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d')!;
  draw(g);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Deterministic PRNG so the city is the same on every device. */
export function rng(seed = 7) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length) % a.length];
