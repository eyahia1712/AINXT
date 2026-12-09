import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MapData, XZ } from '../world/data';
import { patch, pick, rand } from '../core/shaders';

export type PedRole = 'pedestrian' | 'tourist' | 'office' | 'security' | 'marshal' | 'staff';
export interface Ped {
  id: number; a: number; b: number; t: number; len: number; speed: number; side: number;
  x: number; y: number; z: number; heading: number; standing: boolean; role: PedRole; name: string;
  target: THREE.Vector3 | null; onArrive: (() => void) | null; hidden: boolean; alerted: number; scripted: boolean;
}

const SHIRTS = ['#e8e4dc', '#1d2430', '#8b1e2d', '#2f5d8c', '#d9a13b', '#3d6b47', '#6b4b8a', '#f2f2f2', '#262626', '#b8562e', '#4a7a8c', '#c9c2b2', '#7a2f5d'];
const NAMES = ['Aiman', 'Nurul', 'Wei Jie', 'Priya', 'Hafiz', 'Siti', 'Arjun', 'Mei Ling', 'Farah', 'Daniel', 'Kavitha', 'Haziq', 'Jia Hui', 'Rajesh', 'Aisyah', 'Marcus'];

function personGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const tagged = (g: THREE.BufferGeometry, part: number, leg: number) => {
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1));
    g.setAttribute('aLeg', new THREE.Float32BufferAttribute(new Array(n).fill(leg), 1));
    return g.index ? g.toNonIndexed() : g;
  };
  for (const s of [-1, 1]) {
    parts.push(tagged(new THREE.BoxGeometry(0.15, 0.86, 0.17).translate(s * 0.1, 0.43, 0), 1, s));
    parts.push(tagged(new THREE.BoxGeometry(0.11, 0.62, 0.12).translate(s * 0.27, 1.12, 0), 0, -s * 0.7));
    parts.push(tagged(new THREE.BoxGeometry(0.16, 0.08, 0.26).translate(s * 0.1, 0.04, 0.04), 3, s));
  }
  parts.push(tagged(new THREE.BoxGeometry(0.42, 0.62, 0.24).translate(0, 1.17, 0), 0, 0));
  parts.push(tagged(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8).translate(0, 1.52, 0), 2, 0));
  parts.push(tagged(new THREE.SphereGeometry(0.115, 12, 10).scale(1, 1.15, 1.05).translate(0, 1.66, 0), 2, 0));
  parts.push(tagged(new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, 1.69, -0.01), 3, 0));
  return mergeGeometries(parts)!;
}

export class Pedestrians {
  peds: Ped[] = [];
  mesh: THREE.InstancedMesh;
  walk: THREE.InstancedBufferAttribute; // x: phase, y: moving(0/1), z: role, w: alert
  adj: number[][];
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private up = new THREE.Vector3(0, 1, 0);
  time = 0;

  constructor(public map: MapData, count: number, plazas: XZ[]) {
    this.adj = map.walkNodes.map(() => []);
    for (const w of map.walks) for (let i = 0; i < w.nd.length - 1; i++) { this.adj[w.nd[i]].push(w.nd[i + 1]); this.adj[w.nd[i + 1]].push(w.nd[i]); }
    const geo = personGeo();
    const total = count + plazas.length * 14 + 12;
    this.walk = new THREE.InstancedBufferAttribute(new Float32Array(total * 4), 4);
    this.walk.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aWalk', this.walk);
    const mat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }), {
      vHead: 'attribute float aPart; attribute float aLeg; attribute vec4 aWalk; varying float vPart; varying vec4 vWalk;',
      vPre: `
        float sw = sin(uTime*7.5 + aWalk.x*6.2831) * 0.55 * aWalk.y * aLeg;
        float hip = aPart == 0.0 ? 1.42 : 0.86;
        float yy = transformed.y - hip; float zz = transformed.z;
        if (abs(aLeg) > 0.01) { transformed.y = hip + yy*cos(sw) - zz*sin(sw); transformed.z = yy*sin(sw) + zz*cos(sw); }
        transformed.y += abs(sin(uTime*7.5 + aWalk.x*6.2831))*0.035*aWalk.y;
      `,
      vBody: 'vPart = aPart; vWalk = aWalk;',
      fHead: 'varying float vPart; varying vec4 vWalk;',
      color: `
        float p = floor(vPart+0.5);
        float r = vWalk.z;
        if (p == 1.0) diffuseColor.rgb = r > 2.5 ? vec3(0.06,0.07,0.1) : mix(vec3(0.03,0.04,0.07), vec3(0.18,0.16,0.14), fract(vWalk.x*7.0));
        else if (p == 2.0) diffuseColor.rgb = mix(vec3(0.33,0.2,0.13), vec3(0.75,0.55,0.42), fract(vWalk.x*13.0));
        else if (p == 3.0) diffuseColor.rgb = vec3(0.025);
        if (p == 0.0 && r > 2.5 && r < 3.5) diffuseColor.rgb = vec3(0.85,0.95,0.1); // hi-vis marshal
        if (p == 0.0 && r > 3.5) diffuseColor.rgb = vec3(0.07,0.09,0.16);       // security uniform
      `,
      emissive: `
        float p2 = floor(vPart+0.5);
        if (p2 == 0.0 && vWalk.z > 2.5 && vWalk.z < 3.5) totalEmissiveRadiance += vec3(0.5,0.6,0.05) * (0.2 + uNight*0.5);
        if (vWalk.w > 0.5) totalEmissiveRadiance += vec3(1.0,0.4,0.05) * 0.5 * (0.5+0.5*sin(uTime*10.0));
      `,
    }, 'ped');
    this.mesh = new THREE.InstancedMesh(geo, mat, total);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.mesh.userData.pickKind = 'ped';
    const col = new THREE.Color();
    for (let i = 0; i < total; i++) {
      const p: Ped = { id: i, a: 0, b: 0, t: 0, len: 1, speed: rand(1.05, 1.55), side: rand(-0.8, 0.8), x: 0, y: 0, z: 0, heading: 0, standing: false, role: Math.random() < 0.3 ? 'tourist' : Math.random() < 0.5 ? 'office' : 'pedestrian', name: pick(NAMES), target: null, onArrive: null, hidden: false, alerted: 0, scripted: false };
      if (i < count) this.spawn(p);
      else if (i < count + plazas.length * 14) {
        const pl = plazas[Math.floor((i - count) / 14)];
        p.standing = true; p.x = pl[0] + rand(-14, 14); p.z = pl[1] + rand(-10, 10); p.heading = rand(0, Math.PI * 2); p.role = 'tourist';
      } else { p.hidden = true; p.scripted = true; }
      this.peds.push(p);
      col.set(pick(SHIRTS)).convertSRGBToLinear();
      this.mesh.setColorAt(i, col);
      this.walk.setXYZW(i, Math.random(), p.standing ? 0 : 1, 0, 0);
    }
  }

  private spawn(p: Ped) {
    for (let k = 0; k < 20; k++) {
      const a = Math.floor(Math.random() * this.adj.length);
      if (!this.adj[a].length || this.map.walkElev[a] < -0.5) continue;
      p.a = a; p.b = pick(this.adj[a]);
      const A = this.map.walkNodes[p.a], B = this.map.walkNodes[p.b];
      p.len = Math.max(0.1, Math.hypot(B[0] - A[0], B[1] - A[1]));
      p.t = Math.random();
      return;
    }
  }

  /** Bring a scripted responder on foot into the world. */
  spawnResponder(role: PedRole, at: THREE.Vector3, name: string): Ped | undefined {
    const p = this.peds.find((x) => x.scripted && x.hidden);
    if (!p) return;
    p.hidden = false; p.role = role; p.name = name; p.x = at.x; p.z = at.z; p.y = 0; p.standing = true; p.target = null;
    const roleCode = role === 'marshal' ? 3 : role === 'security' ? 4 : 0;
    this.walk.setZ(p.id, roleCode);
    return p;
  }
  sendTo(p: Ped, target: THREE.Vector3, onArrive?: () => void) { p.target = target.clone(); p.standing = false; p.onArrive = onArrive || null; p.speed = 2.6; }
  release(p: Ped) { p.hidden = true; p.target = null; p.onArrive = null; this.walk.setZ(p.id, 0); }

  alertAround(x: number, z: number, r: number, secs: number) {
    for (const p of this.peds) if (!p.hidden && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r) p.alerted = this.time + secs;
  }

  update(dt: number) {
    this.time += dt;
    for (const p of this.peds) {
      if (p.hidden) { this.m4.makeScale(0, 0, 0); this.mesh.setMatrixAt(p.id, this.m4); continue; }
      let moving = !p.standing;
      if (p.target) {
        const dx = p.target.x - p.x, dz = p.target.z - p.z; const d = Math.hypot(dx, dz);
        if (d < 0.6) { p.target = null; p.standing = true; moving = false; const f = p.onArrive; p.onArrive = null; f?.(); }
        else { p.x += (dx / d) * p.speed * dt; p.z += (dz / d) * p.speed * dt; p.heading = Math.atan2(dx, dz); }
      } else if (!p.standing) {
        const alerted = p.alerted > this.time;
        const sp = alerted ? 0 : p.speed;
        if (alerted) moving = false;
        p.t += (sp * dt) / p.len;
        if (p.t >= 1) {
          const nb = this.adj[p.b];
          const options = nb.filter((n) => n !== p.a);
          const nx = options.length ? pick(options) : p.a;
          p.a = p.b; p.b = nx; p.t = 0;
          const A = this.map.walkNodes[p.a], B = this.map.walkNodes[p.b];
          p.len = Math.max(0.1, Math.hypot(B[0] - A[0], B[1] - A[1]));
        }
        const A = this.map.walkNodes[p.a], B = this.map.walkNodes[p.b];
        const dx = (B[0] - A[0]) / p.len, dz = (B[1] - A[1]) / p.len;
        p.x = A[0] + (B[0] - A[0]) * p.t + dz * p.side;
        p.z = A[1] + (B[1] - A[1]) * p.t - dx * p.side;
        p.y = this.map.walkElev[p.a] + (this.map.walkElev[p.b] - this.map.walkElev[p.a]) * p.t;
        const h = Math.atan2(dx, dz);
        let d = h - p.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
        p.heading += d * Math.min(1, dt * 8);
      }
      this.walk.setY(p.id, moving ? 1 : 0);
      this.walk.setW(p.id, p.alerted > this.time ? 1 : 0);
      this.q.setFromAxisAngle(this.up, p.heading);
      this.m4.compose(new THREE.Vector3(p.x, p.y + 0.05, p.z), this.q, new THREE.Vector3(1, 1, 1));
      this.mesh.setMatrixAt(p.id, this.m4);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.walk.needsUpdate = true;
  }

  near(x: number, z: number, r: number) {
    return this.peds.filter((p) => !p.hidden && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r);
  }
}
