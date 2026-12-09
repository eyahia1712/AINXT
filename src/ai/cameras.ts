import * as THREE from 'three';
import { U } from '../core/shaders';
import { RoadGraph, Edge } from '../sim/graph';
import { Traffic, Vehicle } from '../sim/traffic';
import { LANE_W, XZ } from '../world/data';

export interface CamSpec { id: string; road: RegExp; near: XZ; label: string; free?: { pos: [number, number, number]; look: [number, number, number] } }
export interface Cam {
  id: string; label: string; road: string; edge: Edge | null;
  pos: THREE.Vector3; look: THREE.Vector3; dir: THREE.Vector3; range: number; halfFov: number;
  cam: THREE.PerspectiveCamera; group: THREE.Group; cone: THREE.Mesh; coneMat: THREE.MeshBasicMaterial; head: THREE.Object3D;
  status: 'online' | 'stale' | 'alert'; staleSince: number;
  visible: Set<number>; seenCount: number; flow: number[]; avgKmh: number; lastFrame: number; latencyMs: number;
  gnb: number; tracks: Map<number, { first: number; last: number; maxKmh: number; kmh: number }>;
}

export const CAM_SPECS: CamSpec[] = [
  { id: 'C01', road: /Jalan Ampang/, near: [60, -140], label: 'Jln Ampang · Avenue K' },
  { id: 'C02', road: /Jalan Ampang/, near: [-120, -140], label: 'Jln Ampang × P. Ramlee junction', free: { pos: [-118, 8.2, -138], look: [-160, 0, -160] } },
  { id: 'C03', road: /Jalan Ampang/, near: [200, -135], label: 'Jln Ampang · East' },
  { id: 'C04', road: /Jalan P\. Ramlee/, near: [-138, -30], label: 'Jln P. Ramlee · Suria' },
  { id: 'C05', road: /Jalan P\. Ramlee/, near: [-125, 120], label: 'Jln P. Ramlee · South' },
  { id: 'C06', road: /Persiaran Petronas/, near: [170, -60], label: 'Persiaran Petronas · Suria East' },
  { id: 'C07', road: /Persiaran Petronas/, near: [20, -75], label: 'Persiaran Petronas · Drop-off' },
  { id: 'C08', road: /Lorong Mayang|Jalan Yap Kwan Seng/, near: [150, -210], label: 'Lorong Mayang' },
  { id: 'C09', road: /Jalan P\. Ramlee/, near: [-180, 200], label: 'Jln P. Ramlee · Pinang' },
  { id: 'C10', road: /Persiaran Petronas/, near: [-95, 160], label: 'Persiaran Petronas · Park West' },
];

export class Cameras {
  list: Cam[] = [];
  group = new THREE.Group();
  showCones = true;
  private poleMat = new THREE.MeshStandardMaterial({ color: '#3a3f47', metalness: 0.7, roughness: 0.45 });
  private headMat = new THREE.MeshStandardMaterial({ color: '#e9ebee', metalness: 0.3, roughness: 0.35 });
  private ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 3, 1.2), toneMapped: false });

  constructor(public graph: RoadGraph, public traffic: Traffic, specs: CamSpec[], extra: CamSpec[] = []) {
    for (const sp of [...specs, ...extra]) {
      let pos: THREE.Vector3, look: THREE.Vector3, edge: Edge | null = null, road = '';
      if (sp.free) {
        pos = new THREE.Vector3(...sp.free.pos); look = new THREE.Vector3(...sp.free.look); road = sp.label;
      } else {
        const hit = graph.nearestEdge(sp.near[0], sp.near[1], (e) => !e.illegal && sp.road.test(e.name) && e.len > 8 && e.ya === 0 && e.yb === 0);
        if (!hit) continue;
        edge = hit.e; road = edge.name;
        // walk downstream ~20 m so the camera looks back along a long stretch
        const s = Math.min(edge.len - 1, hit.s + 6);
        const kerb = (edge.twoWay ? edge.lanes * LANE_W : (edge.lanes * LANE_W) / 2) + 1.6;
        const px = edge.ax + edge.dx * s + edge.lx * kerb, pz = edge.az + edge.dz * s + edge.lz * kerb;
        pos = new THREE.Vector3(px, 8.2, pz);
        const centre = edge.twoWay ? (edge.lanes * LANE_W) / 2 : 0;
        look = new THREE.Vector3(edge.ax + edge.dx * s - edge.dx * 42 + edge.lx * centre, 0, edge.az + edge.dz * s - edge.dz * 42 + edge.lz * centre);
      }
      this.list.push(this.make(sp.id, sp.label, road, edge, pos, look));
    }
  }

  private make(id: string, label: string, road: string, edge: Edge | null, pos: THREE.Vector3, look: THREE.Vector3): Cam {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, pos.y, 10), this.poleMat);
    pole.position.set(pos.x, pos.y / 2, pos.z);
    g.add(pole);
    const head = new THREE.Group();
    head.position.copy(pos);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.8), this.headMat);
    body.position.z = 0.25;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 14).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#05070a', metalness: 0.9, roughness: 0.1 }));
    lens.position.z = 0.66;
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), this.ledMat.clone());
    led.position.set(0.12, 0.12, 0.5);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.95), this.headMat);
    hood.position.set(0, 0.18, 0.28);
    // 5G RedCap module
    const modem = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.45, 0.16), new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.6 }));
    modem.position.set(0, -1.2, -0.05);
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6), new THREE.MeshStandardMaterial({ color: '#111' }));
    ant.position.set(0.1, -0.75, -0.05);
    head.add(body, lens, led, hood, modem, ant);
    head.lookAt(look);
    g.add(head);
    // coverage footprint: a fan on the ground + two edge rays from the lens
    const dir = look.clone().sub(pos).normalize();
    const range = 95, halfFov = THREE.MathUtils.degToRad(27);
    const yaw = Math.atan2(dir.x, dir.z);
    const fanGeo = new THREE.BufferGeometry();
    const fp: number[] = [], fa: number[] = [];
    const seg = 24;
    for (let k = 0; k < seg; k++) {
      const a0 = yaw - halfFov + (2 * halfFov * k) / seg, a1 = yaw - halfFov + (2 * halfFov * (k + 1)) / seg;
      fp.push(0, 0, 0, Math.sin(a0) * range, 0, Math.cos(a0) * range, Math.sin(a1) * range, 0, Math.cos(a1) * range);
      fa.push(0.15, 1, 1);
    }
    fanGeo.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    fanGeo.setAttribute('aR', new THREE.Float32BufferAttribute(fa, 1));
    const coneMat = new THREE.MeshBasicMaterial({ color: '#13d4f0', transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
    coneMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aR; varying float vR; varying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = aR; vW = (modelMatrix * vec4(position, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vR; varying vec2 vW;').replace('#include <opaque_fragment>', `#include <opaque_fragment>
        vec2 gq = abs(fract(vW / 2.5) - 0.5); vec2 gw = fwidth(vW / 2.5) * 1.2;
        float grid = max(1.0 - smoothstep(gw.x * 0.5, gw.x, 0.5 - gq.x), 1.0 - smoothstep(gw.y * 0.5, gw.y, 0.5 - gq.y));
        float sweep = smoothstep(0.07, 0.0, abs(vR - fract(uTime * 0.35)));
        float rim = smoothstep(0.9, 1.0, vR);
        float m = 0.55 + grid * 2.6 * smoothstep(0.15, 0.35, vR) + sweep * 3.5 + rim * 6.0;
        gl_FragColor.a *= m;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), sweep * 0.3);`);
    };
    const cone = new THREE.Mesh(fanGeo, coneMat);
    cone.position.set(pos.x, 0.25, pos.z);
    cone.raycast = () => {};
    cone.renderOrder = 8;
    g.add(cone);
    const rayMat = new THREE.LineBasicMaterial({ color: '#13d4f0', transparent: true, opacity: 0.35 });
    const rays = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([
      pos.clone(), new THREE.Vector3(pos.x + Math.sin(yaw - halfFov) * range, 0.3, pos.z + Math.cos(yaw - halfFov) * range),
      pos.clone(), new THREE.Vector3(pos.x + Math.sin(yaw + halfFov) * range, 0.3, pos.z + Math.cos(yaw + halfFov) * range),
    ]), rayMat);
    rays.raycast = () => {};
    g.add(rays);
    cone.userData.rays = rayMat;
    g.traverse((o) => { if (o !== cone) { o.userData.pickKind = 'camera'; o.userData.camId = id; } });
    const cam = new THREE.PerspectiveCamera(46, 16 / 9, 0.5, 900);
    cam.position.copy(pos).add(dir.clone().multiplyScalar(0.7));
    cam.lookAt(look);
    this.group.add(g);
    return {
      id, label, road, edge, pos, look, dir, range, halfFov, cam, group: g, cone, coneMat, head,
      status: 'online', staleSince: 0, visible: new Set(), seenCount: 0, flow: [], avgKmh: 0, lastFrame: 0, latencyMs: 12 + Math.random() * 8, gnb: 0, tracks: new Map(),
    };
  }

  /** Ground-truth visibility test standing in for the on-camera detector. */
  sees(c: Cam, x: number, z: number) {
    const dx = x - c.pos.x, dz = z - c.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > c.range || d < 3) return false;
    const fx = c.dir.x, fz = c.dir.z; const fl = Math.hypot(fx, fz) || 1;
    const cos = (dx * fx + dz * fz) / (d * fl);
    return cos > Math.cos(c.halfFov * 1.05);
  }

  update(time: number) {
    for (const c of this.list) {
      if (c.status === 'stale') { c.coneMat.color.set('#ffb020'); c.coneMat.opacity = 0.1 + 0.05 * Math.sin(time * 6); (c.cone.userData.rays as THREE.LineBasicMaterial).color.set('#ffb020'); continue; }
      const col = c.status === 'alert' ? '#ff2d3d' : '#13d4f0';
      c.coneMat.color.set(col);
      c.coneMat.opacity = this.showCones ? (c.status === 'alert' ? 0.13 + 0.05 * Math.sin(time * 6) : 0.1) : 0;
      const rm = c.cone.userData.rays as THREE.LineBasicMaterial; rm.color.set(col); rm.opacity = this.showCones ? (c.status === 'alert' ? 0.8 : 0.3) : 0;
      c.lastFrame = time;
      const vis = new Set<number>();
      let sum = 0, n = 0;
      for (const v of this.traffic.near(c.pos.x, c.pos.z, c.range)) {
        if (v.hidden || !this.sees(c, v.pos.x, v.pos.z)) continue;
        vis.add(v.id); sum += v.v * 3.6; n++;
        const kmh = v.v * 3.6 * (0.985 + Math.random() * 0.03);
        const tr = c.tracks.get(v.id);
        if (!tr) { c.tracks.set(v.id, { first: time, last: time, maxKmh: kmh, kmh }); c.seenCount++; }
        else { tr.last = time; tr.kmh = tr.kmh * 0.7 + kmh * 0.3; tr.maxKmh = Math.max(tr.maxKmh, tr.kmh); }
      }
      for (const [id, tr] of c.tracks) if (time - tr.last > 3) c.tracks.delete(id);
      c.visible = vis;
      c.avgKmh = n ? c.avgKmh * 0.9 + (sum / n) * 0.1 : c.avgKmh * 0.98;
    }
  }

  byId(id: string) { return this.list.find((c) => c.id === id); }

  /** Which camera best sees a point (closest in view). */
  bestFor(x: number, z: number, onlineOnly = true) {
    let best: Cam | null = null, bd = Infinity;
    for (const c of this.list) {
      if (onlineOnly && c.status === 'stale') continue;
      if (!this.sees(c, x, z)) continue;
      const d = Math.hypot(c.pos.x - x, c.pos.z - z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /** Screen-space bounding box of a vehicle in a camera's image (0..1). */
  bbox(c: Cam, v: Vehicle): { x0: number; y0: number; x1: number; y1: number } | null {
    const hw = v.spec.W / 2, hl = v.spec.L / 2, h = v.spec.H;
    const cs = Math.cos(v.heading), sn = Math.sin(v.heading);
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0, behind = false;
    const p = new THREE.Vector3();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const yy of [0, h]) {
      const lx = sx * hw, lz = sz * hl;
      p.set(v.pos.x + lx * cs + lz * sn, v.y + yy, v.pos.z - lx * sn + lz * cs);
      p.project(c.cam);
      if (p.z > 1) behind = true;
      const u = (p.x + 1) / 2, w = (1 - p.y) / 2;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, w); y1 = Math.max(y1, w);
    }
    if (behind || x1 < 0 || x0 > 1 || y1 < 0 || y0 > 1) return null;
    return { x0, y0, x1, y1 };
  }
}
