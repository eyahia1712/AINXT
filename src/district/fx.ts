import * as THREE from 'three';
import { G, rng } from './kit';
import { CamMount } from './world';
import { CLIP } from './cars';

const R = rng(99);

// ───────────────────────── AI vision brackets ─────────────────────────
export const VCOL = { track: new THREE.Color('#0fb8d4'), bad: new THREE.Color('#ff2d3d'), unit: new THREE.Color('#ff7a1a'), sel: new THREE.Color('#ffc300'), ped: new THREE.Color('#8be9ff') };

export class Vision {
  mesh: THREE.InstancedMesh;
  n = 0;
  enabled = true;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private up = new THREE.Vector3(0, 1, 0);
  constructor(max = 220) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: G.uTime, uNight: G.uNight },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: CLIP, clipping: true,
      vertexShader: `
        #include <common>
        #include <clipping_planes_pars_vertex>
        varying vec3 vP; varying vec3 vS; varying vec3 vC; varying vec3 vN;
        void main(){
          vP = position; vN = normal;
          vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vC = vec3(1.0);
          #ifdef USE_INSTANCING_COLOR
            vC = instanceColor;
          #endif
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <clipping_planes_pars_fragment>
        uniform float uTime, uNight; varying vec3 vP; varying vec3 vS; varying vec3 vC; varying vec3 vN;
        void main(){
          #include <clipping_planes_fragment>
          vec3 an = abs(vN);
          vec2 a; vec2 s;
          if (an.x > 0.5) { a = vP.yz; s = vS.yz; } else if (an.y > 0.5) { a = vP.xz; s = vS.xz; } else { a = vP.xy; s = vS.xy; }
          vec2 d = 0.5 - abs(a);           // distance to edges in unit space
          vec2 dw = d * s;                  // in metres
          float w = 0.085;
          float L = 0.55;
          float edge = step(dw.x, w) * step(dw.y, L) + step(dw.y, w) * step(dw.x, L);
          edge = clamp(edge, 0.0, 1.0);
          float fill = 0.07 + 0.05 * uNight;
          float scan = smoothstep(0.06, 0.0, abs(fract(vP.y + 0.5 - uTime * 0.6) - 0.5) - 0.44) * 0.0;
          float alpha = max(edge * 0.95, fill + scan);
          gl_FragColor = vec4(vC, alpha * (1.0 - uNight * 0.25));
        }`,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, max);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, VCOL.track);
  }
  begin() { this.n = 0; }
  add(x: number, z: number, yaw: number, len: number, wid: number, h: number, col: THREE.Color, pad = 0.35) {
    if (!this.enabled || this.n >= this.mesh.count) return;
    this.q.setFromAxisAngle(this.up, yaw);
    this.m.compose(new THREE.Vector3(x, h / 2 + 0.05, z), this.q, new THREE.Vector3(len + pad, h + 0.25, wid + pad));
    this.mesh.setMatrixAt(this.n, this.m); this.mesh.setColorAt(this.n, col); this.n++;
  }
  end() {
    for (let i = this.n; i < this.mesh.count; i++) this.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// ───────────────────────── camera coverage footprints ─────────────────────────
export class Coverage {
  group = new THREE.Group();
  mats = new Map<string, THREE.ShaderMaterial>();
  constructor(cams: CamMount[]) {
    for (const c of cams) {
      const near = 3, far = c.range;
      const hw = (d: number) => Math.tan(c.fov / 2) * d;
      const gx = c.pos.x, gz = c.pos.z; const dx = c.dir.x, dz = c.dir.z; const px = -dz, pz = dx;
      const P = (d: number, s: number) => [gx + dx * d + px * s * hw(d), 0.06, gz + dz * d + pz * s * hw(d)];
      const pos = [...P(near, -1), ...P(near, 1), ...P(far, 1), ...P(far, -1)];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      g.setIndex([0, 2, 1, 0, 3, 2]);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: G.uTime, uNight: G.uNight, uCol: { value: new THREE.Color('#13c8e6') }, uK: { value: 1 } },
        transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, clipping: true, clippingPlanes: CLIP,
        vertexShader: `#include <clipping_planes_pars_vertex>
          varying vec2 vUv; void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
          }`,
        fragmentShader: `#include <clipping_planes_pars_fragment>
          uniform float uTime, uNight, uK; uniform vec3 uCol; varying vec2 vUv;
          void main(){
            #include <clipping_planes_fragment>
            float v = vUv.y;
            // trapezoid in uv space: u is 0..1 across at every depth
            float edge = smoothstep(0.035, 0.0, min(vUv.x, 1.0 - vUv.x));
            float far = smoothstep(0.02, 0.0, 1.0 - v) * 0.8;
            float sweep = smoothstep(0.1, 0.0, abs(v - fract(uTime * 0.35))) * 0.55;
            float grid = step(0.94, fract(v * 9.0)) * 0.18;
            float body = 0.11 * (1.0 - v * 0.6);
            float a = (body + edge * 0.55 + far + sweep + grid) * (1.0 - v * 0.35) * uK;
            gl_FragColor = vec4(uCol * (1.0 + uNight * 0.15), a * (1.0 - uNight * 0.35));
          }`,
      });
      const m = new THREE.Mesh(g, mat); m.renderOrder = 2; this.group.add(m);
      // frustum lines from lens to the far corners
      const lp = [c.pos.x, c.pos.y, c.pos.z, ...P(far, 1), c.pos.x, c.pos.y, c.pos.z, ...P(far, -1)];
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
      const lm = new THREE.LineBasicMaterial({ color: '#13c8e6', transparent: true, opacity: 0.32, depthWrite: false, clippingPlanes: CLIP });
      this.group.add(new THREE.LineSegments(lg, lm));
      this.mats.set(c.id, mat);
    }
  }
  alert(id: string, on: boolean) {
    const m = this.mats.get(id); if (!m) return;
    m.uniforms.uCol.value.set(on ? '#ff2d3d' : '#13c8e6'); m.uniforms.uK.value = on ? 1.6 : 1;
  }
}

// ───────────────────────── fire, smoke, water ─────────────────────────
function softDot() {
  return `float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = smoothstep(0.5, 0.1, d);`;
}

export class Fire {
  group = new THREE.Group();
  k = 0; target = 0;
  water = 0;
  light: THREE.PointLight;
  private smoke: THREE.Points; private sAge: Float32Array; private sSeed: Float32Array;
  private flames: THREE.Mesh[] = [];
  private spray: THREE.Points; private nozzle = new THREE.Vector3();
  scale = { value: 600 };
  constructor(public at: THREE.Vector3) {
    // flames
    const fm = new THREE.ShaderMaterial({
      uniforms: { uTime: G.uTime, uK: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `uniform float uTime; varying vec2 vUv; varying float vH; void main(){ vUv = uv; vec3 p = position; float h = uv.y; vH = h;
        p.x += sin(uTime * 9.0 + p.y * 3.0) * 0.12 * h; p.z += cos(uTime * 7.0 + p.y * 2.0) * 0.12 * h;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uTime, uK; varying vec2 vUv; varying float vH;
        void main(){ float h = 1.0 - vUv.y; vec3 c = mix(vec3(1.0,0.95,0.55), vec3(1.0,0.38,0.06), smoothstep(0.0,0.7,1.0-h)); c = mix(c, vec3(0.85,0.12,0.04), smoothstep(0.7,1.0,1.0-h));
          float flick = 0.75 + 0.25 * sin(uTime * 23.0 + vUv.x * 30.0);
          gl_FragColor = vec4(c * 1.8, (0.25 + 0.75 * h) * flick * uK); }`,
    });
    for (let i = 0; i < 7; i++) {
      const g = new THREE.ConeGeometry(0.9 + R() * 0.7, 3 + R() * 3, 10, 4, true);
      const m = new THREE.Mesh(g, fm); m.position.set(at.x + (R() - 0.5) * 3.2, at.y + 1.4, at.z + (R() - 0.5) * 2.4);
      m.userData.base = m.position.y; m.userData.ph = R() * 6; this.flames.push(m); this.group.add(m);
    }
    // smoke
    const N = 160; const pos = new Float32Array(N * 3); this.sAge = new Float32Array(N); this.sSeed = new Float32Array(N);
    for (let i = 0; i < N; i++) { this.sAge[i] = R() * 6; this.sSeed[i] = R(); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('aAge', new THREE.BufferAttribute(this.sAge, 1)); sg.setAttribute('aSeed', new THREE.BufferAttribute(this.sSeed, 1));
    const sm = new THREE.ShaderMaterial({
      uniforms: { uScale: this.scale, uK: { value: 0 }, uNight: G.uNight }, transparent: true, depthWrite: false,
      vertexShader: `uniform float uScale; attribute float aAge; attribute float aSeed; varying float vA; varying float vS;
        void main(){ vA = aAge / 6.0; vS = aSeed; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = (2.0 + vA * 9.0 + aSeed * 2.0) * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uK, uNight; varying float vA; varying float vS; void main(){ ${softDot()}
        vec3 c = mix(vec3(0.20,0.19,0.18), vec3(0.62,0.60,0.58), vA) * mix(1.0, 0.45, uNight);
        gl_FragColor = vec4(c, a * (1.0 - vA) * 0.55 * uK * smoothstep(0.0, 0.08, vA)); }`,
    });
    this.smoke = new THREE.Points(sg, sm); this.smoke.frustumCulled = false; this.group.add(this.smoke);
    // water spray
    const W = 90; const wp = new Float32Array(W * 3); const wt = new Float32Array(W);
    for (let i = 0; i < W; i++) wt[i] = R();
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(wp, 3)); wg.setAttribute('aT', new THREE.BufferAttribute(wt, 1));
    const wm = new THREE.ShaderMaterial({
      uniforms: { uScale: this.scale, uK: { value: 0 } }, transparent: true, depthWrite: false,
      vertexShader: `uniform float uScale; attribute float aT; varying float vT; void main(){ vT = aT; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = (0.6 + aT * 1.4) * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uK; varying float vT; void main(){ ${softDot()} gl_FragColor = vec4(vec3(0.75,0.9,1.0), a * 0.8 * uK); }`,
    });
    this.spray = new THREE.Points(wg, wm); this.spray.frustumCulled = false; this.group.add(this.spray);
    this.light = new THREE.PointLight('#ff7a2a', 0, 60, 1.6); this.light.position.copy(at).add(new THREE.Vector3(0, 3, 0)); this.group.add(this.light);
  }
  aim(nozzle: THREE.Vector3) { this.nozzle.copy(nozzle); }
  update(dt: number, t: number) {
    this.k += (this.target - this.k) * Math.min(1, dt * 0.8);
    const k = this.k;
    for (const f of this.flames) { f.scale.setScalar(Math.max(0.001, k * (0.8 + 0.25 * Math.sin(t * 5 + f.userData.ph)))); f.position.y = f.userData.base + (k - 1) * 1.2; f.visible = k > 0.02; }
    (this.flames[0].material as THREE.ShaderMaterial).uniforms.uK.value = Math.min(1, k * 1.4);
    this.light.intensity = k * (60 + 25 * Math.sin(t * 17) + 15 * Math.sin(t * 7.3)) * (0.6 + G.uNight.value);
    // smoke: rises & drifts north-east, lingers a little after the fire dies
    const sp = this.smoke.geometry.attributes.position as THREE.BufferAttribute; const ag = this.smoke.geometry.attributes.aAge as THREE.BufferAttribute;
    const smokeK = Math.min(1, k * 1.3 + (this.target === 0 && k > 0.01 ? 0.3 : 0));
    (this.smoke.material as THREE.ShaderMaterial).uniforms.uK.value = smokeK;
    for (let i = 0; i < this.sAge.length; i++) {
      this.sAge[i] += dt; if (this.sAge[i] > 6) this.sAge[i] -= 6;
      const a = this.sAge[i], s = this.sSeed[i];
      sp.setXYZ(i, this.at.x + (s - 0.5) * 3 + a * 1.6 + Math.sin(a + s * 9) * 0.8, this.at.y + 2 + a * 4.2, this.at.z + (s - 0.5) * 2 - a * 0.9);
      ag.setX(i, a);
    }
    sp.needsUpdate = true; ag.needsUpdate = true;
    // water arcs from nozzle to fire
    const wk = this.water; (this.spray.material as THREE.ShaderMaterial).uniforms.uK.value = wk;
    if (wk > 0.01) {
      const wp = this.spray.geometry.attributes.position as THREE.BufferAttribute; const wt = this.spray.geometry.attributes.aT as THREE.BufferAttribute;
      for (let i = 0; i < wp.count; i++) {
        let u = (wt.getX(i) + t * 0.9) % 1;
        const j = (i % 7) / 7 - 0.5;
        const x = THREE.MathUtils.lerp(this.nozzle.x, this.at.x + j * 2, u), z = THREE.MathUtils.lerp(this.nozzle.z, this.at.z + j * 1.5, u);
        const y = THREE.MathUtils.lerp(this.nozzle.y, this.at.y + 1, u) + Math.sin(u * Math.PI) * 5;
        wp.setXYZ(i, x, y, z); void u;
      }
      wp.needsUpdate = true;
    }
  }
}

// ───────────────────────── rings: incident markers, broadcasts, uplinks ─────────────────────────
export class Rings {
  group = new THREE.Group();
  private live: { mesh: THREE.Mesh; t: number; life: number; r0: number; r1: number; loop: boolean; mat: THREE.ShaderMaterial }[] = [];
  private markers = new Map<string, THREE.Mesh>();
  private links: { mesh: THREE.Mesh; t: number; mat: THREE.ShaderMaterial }[] = [];

  marker(id: string, x: number, z: number, col: string, r = 9) {
    if (this.markers.has(id)) return;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: G.uTime, uCol: { value: new THREE.Color(col) } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; uniform vec3 uCol; varying vec2 vUv;
        void main(){ vec2 p = vUv * 2.0 - 1.0; float d = length(p); if (d > 1.0) discard;
          float ring = smoothstep(0.06, 0.0, abs(d - 0.96));
          float pulse = smoothstep(0.08, 0.0, abs(d - fract(uTime * 0.7))) * (1.0 - fract(uTime * 0.7));
          float dash = step(0.5, fract(atan(p.y, p.x) * 6.0 / 6.2832 * 4.0 + uTime * 0.2));
          float inner = smoothstep(0.05, 0.0, abs(d - 0.7)) * dash * 0.7;
          float fill = 0.12 * (1.0 - d);
          gl_FragColor = vec4(uCol, ring * 0.9 + pulse * 0.6 + inner + fill); }`,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.12, z); m.renderOrder = 3;
    this.group.add(m); this.markers.set(id, m);
  }
  unmark(id: string) { const m = this.markers.get(id); if (m) { this.group.remove(m); this.markers.delete(id); } }

  /** One expanding ring (cell broadcast geofence, impact flash). */
  burst(x: number, y: number, z: number, col: string, r1: number, life = 2.4, loop = false) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(col) }, uA: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 uCol; uniform float uA; varying vec2 vUv; void main(){ float d = length(vUv * 2.0 - 1.0); if (d > 1.0) discard;
        float a = smoothstep(0.035, 0.0, abs(d - 0.97)) + smoothstep(1.0, 0.0, d) * 0.08; gl_FragColor = vec4(uCol, a * uA); }`,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.renderOrder = 4;
    this.group.add(m); this.live.push({ mesh: m, t: 0, life, r0: 1, r1, loop, mat });
  }

  /** Animated data link (edge camera -> 5G mast -> command), lives ~3 s. */
  uplink(a: THREE.Vector3, b: THREE.Vector3, col = '#7b3fe4') {
    const mid = a.clone().lerp(b, 0.5); mid.y = Math.max(a.y, b.y) + a.distanceTo(b) * 0.25;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    const geo = new THREE.TubeGeometry(curve, 48, 0.12, 5, false);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uCol: { value: new THREE.Color(col) } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uT; uniform vec3 uCol; varying vec2 vUv; void main(){
        float head = uT * 1.4; float x = vUv.x;
        float trail = smoothstep(head - 0.35, head, x) * step(x, head);
        float dots = step(0.5, fract(x * 30.0 - uT * 6.0)) * 0.35;
        float a = max(trail, dots * step(x, head)) * (1.0 - smoothstep(1.6, 2.2, uT * 1.4));
        gl_FragColor = vec4(uCol * 1.3, a); }`,
    });
    const m = new THREE.Mesh(geo, mat); m.renderOrder = 6; this.group.add(m);
    this.links.push({ mesh: m, t: 0, mat });
  }

  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const r = this.live[i]; r.t += dt; const k = r.t / r.life;
      const s = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - Math.min(k, 1), 2.2));
      r.mesh.scale.set(s, s, 1); r.mat.uniforms.uA.value = 1 - k;
      if (k >= 1) { if (r.loop) r.t = 0; else { this.group.remove(r.mesh); r.mesh.geometry.dispose(); r.mat.dispose(); this.live.splice(i, 1); } }
    }
    for (let i = this.links.length - 1; i >= 0; i--) {
      const l = this.links[i]; l.t += dt; l.mat.uniforms.uT.value = l.t / 1.6;
      if (l.t > 2.6) { this.group.remove(l.mesh); l.mesh.geometry.dispose(); l.mat.dispose(); this.links.splice(i, 1); }
    }
  }
  clear() {
    for (const id of [...this.markers.keys()]) this.unmark(id);
    for (const r of this.live) this.group.remove(r.mesh); this.live = [];
    for (const l of this.links) this.group.remove(l.mesh); this.links = [];
  }
}

// ───────────────────────── traffic cones & debris ─────────────────────────
export class Cones {
  mesh: THREE.InstancedMesh; n = 0;
  constructor(max = 48) {
    const parts: THREE.BufferGeometry[] = [];
    const col = (g: THREE.BufferGeometry, c: string) => { const n = g.attributes.position.count; const cc = new THREE.Color(c); const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = cc.r; a[i * 3 + 1] = cc.g; a[i * 3 + 2] = cc.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
    const base = new THREE.BoxGeometry(0.62, 0.06, 0.62); base.translate(0, 0.03, 0); parts.push(col(base, '#222'));
    const c1 = new THREE.CylinderGeometry(0.2, 0.27, 0.3, 10); c1.translate(0, 0.21, 0); parts.push(col(c1, '#ff6a13'));
    const c2 = new THREE.CylinderGeometry(0.15, 0.2, 0.2, 10); c2.translate(0, 0.46, 0); parts.push(col(c2, '#ffffff'));
    const c3 = new THREE.CylinderGeometry(0.03, 0.15, 0.36, 10); c3.translate(0, 0.74, 0); parts.push(col(c3, '#ff6a13'));
    const merged = new THREE.BufferGeometry();
    const all = parts; let total = 0; for (const p of all) total += p.attributes.position.count;
    const P = new Float32Array(total * 3), N = new Float32Array(total * 3), C = new Float32Array(total * 3); let o = 0;
    for (const p of all) { p.computeVertexNormals(); P.set(p.attributes.position.array as Float32Array, o * 3); N.set(p.attributes.normal.array as Float32Array, o * 3); C.set(p.attributes.color.array as Float32Array, o * 3); o += p.attributes.position.count; }
    merged.setAttribute('position', new THREE.BufferAttribute(P, 3)); merged.setAttribute('normal', new THREE.BufferAttribute(N, 3)); merged.setAttribute('color', new THREE.BufferAttribute(C, 3));
    merged.scale(1.5, 1.5, 1.5);
    this.mesh = new THREE.InstancedMesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), max);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.clear();
  }
  set(points: [number, number][]) {
    this.n = Math.min(points.length, this.mesh.count);
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.mesh.count; i++) {
      if (i < this.n) m.makeTranslation(points[i][0], 0, points[i][1]); else m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.set([]); }
}
