import * as THREE from 'three';
import { U } from '../core/shaders';
import type { Traffic } from '../sim/traffic';
import type { Pedestrians } from '../sim/peds';
import type { Cameras } from './cameras';

/**
 * "What the AI sees": holographic detection boxes over every object a camera
 * is currently tracking. Cyan = tracked, red = rule violation, orange = responder.
 */
const MAX = 420;
const C_TRACK = new THREE.Color('#13d4f0');
const C_PED = new THREE.Color('#8be9ff');
const C_BAD = new THREE.Color('#ff2d3d');
const C_UNIT = new THREE.Color('#ff7a1a');
const C_SEL = new THREE.Color('#ffc300');

export class Vision {
  mesh: THREE.InstancedMesh;
  enabled = true;
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private up = new THREE.Vector3(0, 1, 0);
  private p = new THREE.Vector3(); private s = new THREE.Vector3();

  constructor(private traffic: Traffic, private peds: Pedestrians, private cams: Cameras) {
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uNight: U.uNight },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `

        varying vec3 vP; varying vec3 vS; varying vec3 vC; varying float vSeed;
        void main(){
          vP = position - vec3(0.0, 0.5, 0.0);
          vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vC = instanceColor;
          vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uNight;
        varying vec3 vP; varying vec3 vS; varying vec3 vC; varying float vSeed;
        void main(){
          vec3 d = (0.5 - abs(vP)) * vS;               // metres to each face pair
          float a = min(d.x, min(d.y, d.z));
          float c = max(d.x, max(d.y, d.z));
          float b = d.x + d.y + d.z - a - c;            // 2nd smallest: distance to nearest edge
          float w = max(0.07, fwidth(b) * 1.4);
          float edge = 1.0 - smoothstep(w * 0.55, w, b);
          float corner = 1.0 - smoothstep(0.45, 0.6, c); // brackets near corners
          float scan = smoothstep(0.08, 0.0, abs(fract(vP.y + 0.5 - uTime * 0.6 - vSeed) - 0.5) - 0.42);
          float top = step(0.5 - 0.02, vP.y) ;
          float fill = (0.06 + 0.05 * top + scan * 0.1) * (1.0 - 0.55 * uNight);
          float alpha = fill + edge * (0.3 + 0.7 * corner);
          vec3 col = mix(vC, vec3(1.0), edge * corner * 0.35);
          gl_FragColor = vec4(col * (1.0 + uNight * 0.5 * edge), alpha);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.raycast = () => {};
  }

  update() {
    if (!this.enabled) { this.mesh.count = 0; return; }
    const seen = new Set<number>();
    for (const c of this.cams.list) if (c.status !== 'stale') for (const id of c.visible) seen.add(id);
    let n = 0;
    for (const v of this.traffic.vehicles) {
      if (n >= MAX) break;
      if (v.hidden) continue;
      const bad = v.flagged || v.mode === 'speeding' || v.mode === 'wrongway' || v.mode === 'stalled' || v.mode === 'offroad';
      const unit = v.mode === 'unit' && v.beacons;
      if (!seen.has(v.id) && !bad && !v.selected) continue;
      const pad = v.spec.L > 8 ? 0.6 : 0.35;
      this.q.setFromAxisAngle(this.up, v.heading);
      this.p.set(v.pos.x, v.y + 0.02, v.pos.z);
      this.s.set(v.spec.W + pad, v.spec.H + 0.25, v.spec.L + pad);
      this.m4.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(n, this.m4);
      this.mesh.setColorAt(n, v.selected ? C_SEL : bad ? C_BAD : unit ? C_UNIT : C_TRACK);
      n++;
    }
    // people inside camera views
    for (const c of this.cams.list) {
      if (c.status === 'stale' || n >= MAX) continue;
      for (const p of this.peds.near(c.pos.x, c.pos.z, c.range * 0.7)) {
        if (n >= MAX) break;
        if (!this.cams.sees(c, p.x, p.z)) continue;
        this.q.setFromAxisAngle(this.up, p.heading);
        this.p.set(p.x, p.y + 0.05, p.z); this.s.set(0.75, 1.95, 0.75);
        this.m4.compose(this.p, this.q, this.s);
        this.mesh.setMatrixAt(n, this.m4);
        this.mesh.setColorAt(n, p.alerted > this.peds.time ? C_SEL : C_PED);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
