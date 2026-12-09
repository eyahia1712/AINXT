import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ZEBRAS, Zebra } from './layout';
import { Signals, Veh } from './traffic';
import { rng } from './kit';

const R = rng(77);
const SHIRTS = ['#e2574c', '#2856b8', '#ffc300', '#0e7a4b', '#7b3fe4', '#f4f4f1', '#ff6a13', '#13d4f0', '#d17a8d', '#36507a', '#f39b8a', '#4ea283'];
export const HIVIS = '#ff7a1a';

type State = 'wait' | 'walk' | 'leave' | 'work' | 'move';
export type Act = 'idle' | 'drill' | 'dig' | 'flag';
export interface Ped {
  slot: number; kind: 'ped' | 'worker'; state: State; x: number; z: number; yaw: number; t: number; v: number; scale: number;
  zeb?: Zebra; a: number; b: number; bTo: number; delay: number; left: number;
  act: Act; tx: number; tz: number; onArrive: (() => void) | null; face: number;
}

function colored(g: THREE.BufferGeometry, col: string) {
  g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(col); const n = g.attributes.position.count;
  const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); return g;
}

/** People on the street: pedestrians who wait and cross on the zebras with the signals, and road-works crews. */
export class Peds {
  group = new THREE.Group();
  list: Ped[] = [];
  private torso: THREE.InstancedMesh; private base: THREE.InstancedMesh; private hat: THREE.InstancedMesh;
  private free: number[] = [];
  private zs = ZEBRAS.map(z => ({ z, timer: R() * 6, redT: 0 }));
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  enabled = true;

  constructor(private signals: Signals, private pedOn: Set<string>, private vehicles: () => Veh[], max = 160) {
    // torso + arms (tinted per person), legs + head (fixed colours), hard hat (workers only)
    const torso = mergeGeometries([
      new THREE.CylinderGeometry(0.19, 0.23, 0.62, 8).translate(0, 1.12, 0).scale(0.8, 1, 1),
      new THREE.BoxGeometry(0.1, 0.56, 0.11).translate(0, 1.1, 0.27),
      new THREE.BoxGeometry(0.1, 0.56, 0.11).translate(0, 1.1, -0.27),
    ].map(g => g.index ? g.toNonIndexed() : g))!;
    const base = mergeGeometries([
      colored(new THREE.BoxGeometry(0.15, 0.82, 0.15).translate(0, 0.41, 0.1), '#2a2f3a'),
      colored(new THREE.BoxGeometry(0.15, 0.82, 0.15).translate(0, 0.41, -0.1), '#2a2f3a'),
      colored(new THREE.SphereGeometry(0.13, 10, 8).translate(0, 1.6, 0), '#b9825d'),
      colored(new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.2).translate(-0.01, 1.62, 0), '#2b2320'),
    ])!;
    const hat = mergeGeometries([
      new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.66, 0),
      new THREE.CylinderGeometry(0.21, 0.21, 0.025, 12).translate(0, 1.67, 0),
    ].map(g => g.index ? g.toNonIndexed() : g))!;
    const mat = (vc: boolean) => new THREE.MeshStandardMaterial({ vertexColors: vc, roughness: 0.75 });
    this.torso = new THREE.InstancedMesh(torso, mat(false), max);
    this.base = new THREE.InstancedMesh(base, mat(true), max);
    this.hat = new THREE.InstancedMesh(hat, new THREE.MeshStandardMaterial({ color: '#ffd400', roughness: 0.4 }), max);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const im of [this.torso, this.base, this.hat]) {
      im.frustumCulled = false; im.castShadow = true;
      for (let i = 0; i < max; i++) im.setMatrixAt(i, zero);
      this.group.add(im);
    }
    for (let i = 0; i < max; i++) this.torso.setColorAt(i, new THREE.Color('#fff'));
    this.free = Array.from({ length: max }, (_, i) => max - 1 - i);
  }

  private alloc(kind: 'ped' | 'worker', shirt: string): Ped | null {
    const slot = this.free.pop(); if (slot === undefined) return null;
    this.torso.setColorAt(slot, new THREE.Color(shirt)); this.torso.instanceColor!.needsUpdate = true;
    const p: Ped = { slot, kind, state: 'wait', x: 0, z: 0, yaw: 0, t: R() * 10, v: 1.4, scale: 0, a: 0, b: 0, bTo: 0, delay: 0, left: 0, act: 'idle', tx: 0, tz: 0, onArrive: null, face: 0 };
    this.list.push(p); return p;
  }
  private release(p: Ped) {
    const zero = this.m.makeScale(0, 0, 0);
    for (const im of [this.torso, this.base, this.hat]) im.setMatrixAt(p.slot, zero);
    this.free.push(p.slot); this.list.splice(this.list.indexOf(p), 1);
  }

  // ───────────── workers (road works) ─────────────
  worker(x: number, z: number, yaw = 0): Ped {
    const p = this.alloc('worker', HIVIS)!; p.state = 'work'; p.x = x; p.z = z; p.yaw = yaw; p.face = yaw; p.scale = 1; return p;
  }
  moveTo(p: Ped, x: number, z: number, onArrive?: () => void, v = 1.5) { p.state = 'move'; p.tx = x; p.tz = z; p.v = v; p.onArrive = onArrive ?? null; }
  removeWorkers() { for (const p of [...this.list]) if (p.kind === 'worker') this.release(p); }

  /** Is anyone crossing road `axis` at junction `jid` right now? */
  walking(jid: string, axis: 'x' | 'z') { return this.list.some(p => p.state === 'walk' && p.zeb!.jid === jid && p.zeb!.road.axis === axis); }

  private blocked(p: Ped, b: number) {
    const z = p.zeb!; const px = z.road.axis === 'x' ? p.a : b, pz = z.road.axis === 'x' ? b : p.a;
    for (const v of this.vehicles()) {
      const dx = px - v.x, dz = pz - v.z; if (dx * dx + dz * dz > 30) continue;
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      if (Math.abs(dx * c - dz * s) < v.len / 2 + 0.45 && Math.abs(dx * s + dz * c) < v.width / 2 + 0.45) return true;
    }
    return false;
  }

  private place(p: Ped, a: number, b: number) {
    const z = p.zeb!; if (z.road.axis === 'x') { p.x = a; p.z = b; } else { p.x = b; p.z = a; }
  }

  update(dt: number) {
    // crossings
    for (const zs of this.zs) {
      const z = zs.z; const ax = z.road.axis;
      const ph = this.signals.phase(z.jid, ax);
      zs.redT = ph === 'R' ? zs.redT + dt : 0;
      if (this.enabled) {
        zs.timer -= dt;
        if (zs.timer <= 0) {
          zs.timer = 4 + R() * 10;
          const side = R() < 0.5 ? -1 : 1;
          const waiting = this.list.filter(p => p.zeb === z && p.state === 'wait' && Math.sign(p.bTo - p.b) === -side).length;
          if (waiting < 3) {
            const p = this.alloc('ped', SHIRTS[Math.floor(R() * SHIRTS.length)]);
            if (p) {
              p.zeb = z; p.state = 'wait'; p.a = z.aC + (R() - 0.5) * 2.8;
              p.b = side < 0 ? z.b0 + R() * 0.9 : z.b1 - R() * 0.9; p.bTo = side < 0 ? z.b1 - 0.3 : z.b0 + 0.3;
              p.v = 1.35 + R() * 0.45; p.delay = R() * 1.6; p.scale = 0.01;
              this.place(p, p.a, p.b);
            }
          }
        }
      }
      const rem = this.signals.remaining(z.jid, ax);
      const D = z.b1 - z.b0;
      let on = false;
      for (const p of this.list) {
        if (p.zeb !== z) continue;
        if (p.state === 'wait' && ph === 'R' && zs.redT > 1.4 + p.delay && rem > D / p.v + 1) p.state = 'walk';
        if (p.state === 'walk' && Math.abs(p.b - z.road.c) < z.road.half + 0.6) on = true;
      }
      if (on) this.pedOn.add(z.id); else this.pedOn.delete(z.id);
    }

    for (const p of [...this.list]) {
      p.t += dt;
      if (p.kind === 'ped') {
        const z = p.zeb!;
        if (p.state === 'wait') { p.scale = Math.min(1, p.scale + dt * 3); }
        else if (p.state === 'walk') {
          const d = Math.sign(p.bTo - p.b);
          // never walk into a car that is standing on the crossing (e.g. stuck in a queue): wait for it to clear
          if (!this.blocked(p, p.b + d * 0.9)) p.b += d * p.v * dt;
          if ((p.bTo - p.b) * d <= 0) { p.b = p.bTo; p.state = 'leave'; p.left = 3 + R() * 4; }
        } else if (p.state === 'leave') {
          p.a += z.sg * p.v * dt; p.left -= p.v * dt;
          if (p.left < 1) p.scale = Math.max(0, p.left);
          if (p.left <= 0) { this.release(p); continue; }
        }
        this.place(p, p.a, p.b);
        // facing: across the road while waiting / walking, along the sidewalk when leaving
        const dirB = Math.sign(p.bTo - p.b) || 1;
        const along = p.state === 'leave';
        const vx = z.road.axis === 'x' ? (along ? z.sg : 0) : (along ? 0 : dirB);
        const vz = z.road.axis === 'x' ? (along ? 0 : dirB) : (along ? z.sg : 0);
        p.yaw = Math.atan2(-vz, vx);
      } else if (p.state === 'move') {
        const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
        if (d < 0.05) { p.state = 'work'; const cb = p.onArrive; p.onArrive = null; cb?.(); }
        else { const st = Math.min(d, p.v * dt); p.x += dx / d * st; p.z += dz / d * st; p.yaw = Math.atan2(-dz, dx); }
      } else if (p.state === 'work') {
        let dy = p.face - p.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; p.yaw += dy * Math.min(1, dt * 5);
      }
      this.draw(p);
    }
    for (const im of [this.torso, this.base, this.hat]) im.instanceMatrix.needsUpdate = true;
  }

  private draw(p: Ped) {
    const walking = p.state === 'walk' || p.state === 'leave' || p.state === 'move';
    let bob = 0, lean = 0, jx = 0, jz = 0;
    if (walking) bob = Math.abs(Math.sin(p.t * 9)) * 0.05;
    else if (p.act === 'drill' && p.state === 'work') { bob = Math.abs(Math.sin(p.t * 60)) * 0.025; jx = (Math.random() - 0.5) * 0.03; jz = (Math.random() - 0.5) * 0.03; lean = -0.12; }
    else if (p.act === 'dig' && p.state === 'work') { lean = -0.15 - Math.max(0, Math.sin(p.t * 2.6)) * 0.35; }
    else if (p.act === 'flag' && p.state === 'work') { lean = Math.sin(p.t * 1.3) * 0.04; }
    else lean = Math.sin(p.t * 1.1) * 0.02;
    const sc = p.scale * 1.25;
    this.e.set(0, p.yaw, lean, 'YXZ'); this.q.setFromEuler(this.e);
    this.p.set(p.x + jx, bob, p.z + jz); this.s.set(sc, sc, sc);
    this.m.compose(this.p, this.q, this.s);
    this.torso.setMatrixAt(p.slot, this.m); this.base.setMatrixAt(p.slot, this.m);
    if (p.kind === 'worker') this.hat.setMatrixAt(p.slot, this.m);
  }
}

/** Props for a road-works site: dug pit, compressor, jackhammer, dust. */
export class WorksSite {
  group = new THREE.Group();
  hammer = new THREE.Group();
  private dust: THREE.InstancedMesh; private puffs: { x: number; y: number; z: number; t: number; life: number }[] = [];
  drilling = false;
  private dm = new THREE.Matrix4(); private dq = new THREE.Quaternion(); private dp = new THREE.Vector3(); private ds = new THREE.Vector3();
  constructor(public x: number, public z: number) {
    const std = (c: string, r = 0.7) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    // pit in the asphalt + spoil heap
    const pit = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.3), new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 1, polygonOffset: true, polygonOffsetFactor: -4 }));
    pit.rotation.x = -Math.PI / 2; pit.position.set(x - 0.6, 0.03, z); pit.receiveShadow = true; this.group.add(pit);
    const heap = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), std('#8a6f52', 1));
    heap.scale.set(1.3, 0.55, 1); heap.position.set(x - 2.6, 0, z + 0.3); heap.castShadow = true; this.group.add(heap);
    // compressor on wheels
    const comp = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.95, 1.0), std('#ffc300', 0.5)); comp.position.set(x - 4.3, 0.62, z + 0.2); comp.castShadow = true; this.group.add(comp);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.12, 1.05), std('#2b2f35')); lid.position.set(x - 4.3, 1.12, z + 0.2); this.group.add(lid);
    for (const sx of [-0.45, 0.45]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 12), std('#1d1f24')); w.rotation.x = Math.PI / 2; w.position.set(x - 4.3 + sx, 0.2, z + 0.2 + 0.55); this.group.add(w); }
    const hose = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.04, 6, 20, Math.PI), std('#1d1f24')); hose.rotation.x = Math.PI / 2; hose.position.set(x - 2.4, 0.05, z - 0.4); this.group.add(hose);
    // jackhammer
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.75, 10), std('#d8d8d4', 0.4)); body.position.y = 0.55;
    const bit = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.35, 6), std('#55595f', 0.3)); bit.position.y = 0.14;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.55), std('#1d1f24')); bar.position.y = 0.95;
    this.hammer.add(body, bit, bar); this.hammer.position.set(x - 0.2, 0, z); this.group.add(this.hammer);
    // dust
    this.dust = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.22, 1), new THREE.MeshStandardMaterial({ color: '#cbbfae', roughness: 1, transparent: true, opacity: 0.55, depthWrite: false }), 18);
    this.dust.frustumCulled = false; this.group.add(this.dust);
    for (let i = 0; i < 18; i++) this.puffs.push({ x: 0, y: 0, z: 0, t: 1, life: 0 });
    this.group.visible = false;
  }
  update(dt: number, t: number) {
    if (!this.group.visible) return;
    this.hammer.position.y = this.drilling ? Math.abs(Math.sin(t * 60)) * 0.04 : 0;
    let k = 0;
    for (const p of this.puffs) {
      p.t += dt / Math.max(p.life, 0.01);
      if (p.t >= 1 && this.drilling && Math.random() < dt * 8) { p.t = 0; p.life = 1.1 + Math.random() * 0.9; p.x = this.x - 0.2 + (Math.random() - 0.5) * 0.4; p.y = 0.1; p.z = this.z + (Math.random() - 0.5) * 0.4; }
      const alive = p.t < 1;
      const s = alive ? 0.4 + p.t * 2.2 : 0;
      this.dp.set(p.x + p.t * 0.6, p.y + p.t * 1.4, p.z + p.t * 0.3); this.ds.set(s, s * 0.8, s);
      this.dm.compose(this.dp, this.dq, this.ds); this.dust.setMatrixAt(k++, this.dm);
    }
    this.dust.instanceMatrix.needsUpdate = true;
  }
}
