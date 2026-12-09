import * as THREE from 'three';

/** Uniforms shared by every patched material (time, night factor, x-ray). */
export const U = {
  uTime: { value: 0 },
  uNight: { value: 1 },      // 0 = day, 1 = full night
  uXray: { value: 0 },       // underground view
  uSel: { value: -1 },       // selected building index
  uHover: { value: -1 },     // hovered building index
};

export const GLSL_NOISE = /* glsl */ `
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float h11(float p){ return fract(sin(p*127.1)*43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  float a = h21(i), b = h21(i+vec2(1,0)), c = h21(i+vec2(0,1)), d = h21(i+vec2(1,1));
  vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
}
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=0.5; } return s; }
`;

export interface Patch {
  uniforms?: Record<string, THREE.IUniform>;
  vHead?: string;   // vertex declarations
  vPre?: string;    // vertex code after begin_vertex (edit 'transformed')
  vBody?: string;   // vertex code after project_vertex (has 'transformed', 'mvPosition')
  fHead?: string;   // fragment declarations
  color?: string;   // after color_fragment: edit diffuseColor
  rough?: string;   // after roughnessmap_fragment: edit roughnessFactor
  metal?: string;   // after metalnessmap_fragment: edit metalnessFactor
  emissive?: string;// after emissivemap_fragment: edit totalEmissiveRadiance
  normal?: string;  // after normal_fragment_maps: edit normal
  end?: string;     // before final output (gl_FragColor available after dithering)
}

/** Inject code into a MeshStandardMaterial / MeshPhysicalMaterial. */
export function patch<T extends THREE.Material>(mat: T, p: Patch, key: string): T {
  // materials that fade in x-ray mode must switch to transparent while it is on
  if (Object.values(p).some((v) => typeof v === 'string' && v.includes('uXray'))) mat.userData.xray = { transparent: mat.transparent, depthWrite: mat.depthWrite };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, p.uniforms || {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;\nuniform float uTime; uniform float uNight; uniform float uXray;\n${GLSL_NOISE}\n${p.vHead || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${p.vPre || ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n{
        vec4 wp = vec4(transformed,1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vW = (modelMatrix * wp).xyz;
      }\n${p.vBody || ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;\nuniform float uTime; uniform float uNight; uniform float uXray; uniform float uSel; uniform float uHover;\n${GLSL_NOISE}\n${p.fHead || ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${p.color || ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${p.rough || ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${p.metal || ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${p.emissive || ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${p.normal || ''}`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${p.end || ''}`);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** Growable typed geometry builder. */
export class GeoBuilder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; idx: number[] = [];
  attrs: Record<string, { size: number; data: number[] }> = {};
  constructor(extra: Record<string, number> = {}) {
    for (const k in extra) this.attrs[k] = { size: extra[k], data: [] };
  }
  get count() { return this.pos.length / 3; }
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, extra: Record<string, number[]> = {}) {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(u, w);
    for (const k in this.attrs) {
      const e = extra[k];
      const s = this.attrs[k].size;
      for (let i = 0; i < s; i++) this.attrs[k].data.push(e ? e[i] : 0);
    }
    return this.count - 1;
  }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) { this.idx.push(a, b, c, a, c, d); }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 2));
    for (const k in this.attrs) g.setAttribute(k, new THREE.Float32BufferAttribute(this.attrs[k].data, this.attrs[k].size));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d')!; draw(c);
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const pick = <T>(arr: T[]): T => arr[(Math.random() * arr.length) | 0];
export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
