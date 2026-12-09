import * as THREE from 'three';
import { RoadGraph, Edge, signalState } from './graph';
import { VType, SPEC, VSpec, vehicleGeometry, vehicleMaterial, PlateAtlas, makePlate, PAINTS, TAXI_PAINTS, BUS_PAINTS } from './vehicles';
import { pick, rand } from '../core/shaders';

export type Mode = 'normal' | 'speeding' | 'wrongway' | 'stalled' | 'offroad' | 'unit' | 'parked';

export interface Vehicle {
  id: number; type: VType; spec: VSpec; color: THREE.Color; colorName: string; plate: string; model: string;
  edge: Edge; next: Edge | null; s: number; lane: number; v: number; aggr: number; a: number;
  off: number; lx: number; lz: number; fx: number; fz: number;
  pos: THREE.Vector3; heading: number; y: number; kerb: number; yieldUntil: number;
  mode: Mode; brake: boolean; hazard: boolean; flagged: boolean; selected: boolean; beacons: boolean;
  stopT: number; atRed: boolean; queued: boolean; gap: number;
  route: number[] | null; onArrive: (() => void) | null; arrived: boolean;
  off3?: THREE.Vector3[]; offI?: number; offT?: number; // off-road polyline
  hidden: boolean; scripted: boolean; forceKmh: number | null; capKmh: number | null; capUntil: number;
  inst: number; plateInst: number; slot: number;
  odometer: number; history: { t: number; kmh: number }[];
}

export interface Obstacle { id: number; x: number; z: number; r: number; edge: Edge | null; active: boolean }

const COLOR_NAMES: Record<string, string> = {
  '#f2f2f0': 'Pearl white', '#e9e9e6': 'Ivory white', '#111214': 'Black', '#16181c': 'Midnight black', '#8d9196': 'Silver', '#b7babd': 'Glittering silver', '#5d6166': 'Gunmetal grey',
  '#7d1418': 'Maroon', '#a3171c': 'Red', '#1f3a6b': 'Navy blue', '#203a2a': 'Forest green', '#8a6a3c': 'Bronze', '#c86b1a': 'Orange', '#d7c79e': 'Champagne', '#2e5f8a': 'Ocean blue', '#4a0f1c': 'Burgundy',
  '#c41e24': 'Taxi red', '#1d4f9c': 'Taxi blue', '#e1e3e6': 'Taxi white', '#e8ecef': 'RapidKL livery', '#d9e3ea': 'RapidKL livery',
  '#ffffff': 'White', '#1b2a4a': 'PDRM blue',
};

const MIX: [VType, number][] = [['hatch', 0.27], ['sedan', 0.23], ['suv', 0.12], ['mpv', 0.08], ['taxi', 0.05], ['bus', 0.025], ['moto', 0.185], ['lorry', 0.04]];
const RESERVE: Partial<Record<VType, number>> = { patrol: 3, tow: 2, marshal: 3, sedan: 6, hatch: 4, suv: 4, mpv: 3, taxi: 3 };

export class Traffic {
  vehicles: Vehicle[] = [];
  meshes = new Map<VType, THREE.InstancedMesh>();
  stateAttr = new Map<VType, THREE.InstancedBufferAttribute>();
  plates: THREE.InstancedMesh;
  plateSlot: THREE.InstancedBufferAttribute;
  atlas = new PlateAtlas();
  obstacles: Obstacle[] = [];
  group = new THREE.Group();
  time = 0;
  private hash = new Map<number, Vehicle[]>();
  private cell = 24;
  private obstacleId = 1;
  isProtected: (x: number, z: number) => boolean = () => false;
  densityScale = 1;
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private sc = new THREE.Vector3(1, 1, 1); private up = new THREE.Vector3(0, 1, 0);

  constructor(public graph: RoadGraph, count: number) {
    const counts = new Map<VType, number>();
    for (const [t, f] of MIX) counts.set(t, Math.round(count * f));
    for (const t of Object.keys(RESERVE) as VType[]) counts.set(t, (counts.get(t) || 0) + RESERVE[t]!);
    const mat = vehicleMaterial();
    let total = 0;
    for (const [t, n] of counts) {
      const geo = vehicleGeometry(t);
      const st = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      st.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aState', st);
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.castShadow = true; im.receiveShadow = true;
      im.frustumCulled = false;
      im.userData.pickKind = 'vehicle'; im.userData.vtype = t;
      this.meshes.set(t, im); this.stateAttr.set(t, st);
      this.group.add(im);
      total += n;
    }
    const plateGeo = new THREE.PlaneGeometry(0.52, 0.13);
    this.plateSlot = new THREE.InstancedBufferAttribute(new Float32Array(total * 2), 1);
    plateGeo.setAttribute('aSlot', this.plateSlot);
    this.plates = new THREE.InstancedMesh(plateGeo, this.atlas.material(), total * 2);
    this.plates.frustumCulled = false;
    this.plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.plates);

    let id = 0;
    for (const [t, n] of counts) {
      const reserve = RESERVE[t] || 0;
      for (let k = 0; k < n; k++) {
        const v = this.create(id++, t, k);
        if (k >= n - reserve) { v.hidden = true; v.scripted = true; v.mode = 'parked'; }
        else this.place(v);
        this.vehicles.push(v);
      }
    }
  }

  private create(id: number, type: VType, inst: number): Vehicle {
    const spec = SPEC[type];
    const paint = type === 'taxi' ? pick(TAXI_PAINTS) : type === 'bus' ? pick(BUS_PAINTS) : type === 'patrol' ? '#ffffff' : type === 'tow' ? '#e9e9e6' : type === 'marshal' ? '#f2f2f0' : type === 'lorry' ? pick(['#e9e9e6', '#1f3a6b', '#a3171c', '#e9e9e6']) : pick(PAINTS);
    const plate = makePlate(type);
    const color = new THREE.Color(paint);
    const e = this.graph.edges[this.graph.legal[0]];
    const v: Vehicle = {
      id, type, spec, color, colorName: COLOR_NAMES[paint] || 'Custom', plate, model: pick(spec.models),
      edge: e, next: null, s: 0, lane: 0, v: 0, aggr: 1, a: 0, off: 0, lx: e.lx, lz: e.lz, fx: e.dx, fz: e.dz,
      pos: new THREE.Vector3(), heading: 0, y: 0, kerb: 0, yieldUntil: 0,
      mode: 'normal', brake: false, hazard: false, flagged: false, selected: false, beacons: false,
      stopT: 0, atRed: false, queued: false, gap: 99, route: null, onArrive: null, arrived: false,
      hidden: false, scripted: false, forceKmh: null, capKmh: null, capUntil: 0,
      inst, plateInst: id * 2, slot: 0, odometer: 0, history: [],
    };
    v.slot = this.atlas.alloc(plate);
    this.plateSlot.setX(id * 2, v.slot); this.plateSlot.setX(id * 2 + 1, v.slot);
    this.meshes.get(type)!.setColorAt(inst, color);
    return v;
  }

  /** Put a vehicle at a random free spot in the network. */
  place(v: Vehicle, tries = 30, atEdge = false) {
    for (let i = 0; i < tries; i++) {
      const e = atEdge && i < tries - 5 ? this.graph.randomEntry() : this.graph.randomEdge();
      if (v.type === 'bus' && !e.major) continue;
      const s = atEdge && i < tries - 5 ? Math.random() * Math.min(6, e.len) : Math.random() * e.len;
      const lane = Math.floor(Math.random() * e.lanes);
      if (e.blocked.has(lane) || e.closed) continue;
      const off = this.graph.laneOffset(e, lane);
      const x = e.ax + e.dx * s + e.lx * off, z = e.az + e.dz * s + e.lz * off;
      if (this.isProtected(x, z)) continue;
      if (this.near(x, z, 12).length) continue;
      this.setOn(v, e, s, lane);
      v.v = e.limit * 0.6;
      return true;
    }
    return false;
  }

  setOn(v: Vehicle, e: Edge, s: number, lane: number) {
    v.edge = e; v.s = s; v.lane = Math.min(lane, e.lanes - 1);
    v.off = this.graph.laneOffset(e, v.lane);
    v.lx = e.lx; v.lz = e.lz; v.fx = e.dx; v.fz = e.dz;
    v.aggr = v.type === 'moto' ? rand(1.0, 1.18) : v.type === 'bus' || v.type === 'lorry' ? rand(0.82, 0.95) : rand(0.88, 1.1);
    v.next = this.chooseNext(v);
    v.heading = Math.atan2(e.dx, e.dz);
    v.stopT = 0;
    const t = s / e.len;
    v.pos.set(e.ax + (e.bx - e.ax) * t + v.lx * v.off, 0, e.az + (e.bz - e.az) * t + v.lz * v.off);
    v.hidden = false; v.kerb = 0;
    v.y = e.ya + (e.yb - e.ya) * t + 0.08;
  }

  /** Re-pose immediately (after changing lane/kerb while parked). */
  snap(v: Vehicle) {
    const e = v.edge; const t = v.s / e.len;
    v.off = this.graph.laneOffset(e, v.lane) + v.kerb;
    v.pos.set(e.ax + (e.bx - e.ax) * t + e.lx * v.off, 0, e.az + (e.bz - e.az) * t + e.lz * v.off);
    v.y = e.ya + (e.yb - e.ya) * t + 0.08;
  }

  private chooseNext(v: Vehicle): Edge | null {
    const e = v.edge;
    if (v.route) {
      const i = v.route.indexOf(e.i);
      if (i >= 0 && i + 1 < v.route.length) return this.graph.edges[v.route[i + 1]];
      if (i >= 0) { if (v.mode === 'unit') return null; v.route = null; }
    }
    const outs = e.out.map((j) => this.graph.edges[j]).filter((o) => !o.closed);
    if (!outs.length) return null;
    let tot = 0;
    const w = outs.map((o) => {
      const dot = o.dx * e.dx + o.dz * e.dz;
      let k = dot > 0.85 ? 3.2 : dot > 0.3 ? 1.4 : 0.7;
      if (o.name && o.name === e.name) k *= 2.2;
      if (o.major) k *= 1.3;
      if (v.type === 'bus' && !o.major) k *= 0.15;
      tot += k; return k;
    });
    let r = Math.random() * tot;
    for (let i = 0; i < outs.length; i++) { r -= w[i]; if (r <= 0) return outs[i]; }
    return outs[0];
  }

  private key(cx: number, cz: number) { return (cx + 500) * 1000 + (cz + 500); }
  private rebuildHash() {
    this.hash.clear();
    for (const v of this.vehicles) {
      if (v.hidden) continue;
      const k = this.key(Math.floor(v.pos.x / this.cell), Math.floor(v.pos.z / this.cell));
      let a = this.hash.get(k); if (!a) { a = []; this.hash.set(k, a); }
      a.push(v);
    }
  }
  near(x: number, z: number, r: number): Vehicle[] {
    const out: Vehicle[] = [];
    const c0 = Math.floor((x - r) / this.cell), c1 = Math.floor((x + r) / this.cell);
    const d0 = Math.floor((z - r) / this.cell), d1 = Math.floor((z + r) / this.cell);
    for (let i = c0; i <= c1; i++) for (let j = d0; j <= d1; j++) {
      const a = this.hash.get(this.key(i, j)); if (!a) continue;
      for (const v of a) if ((v.pos.x - x) ** 2 + (v.pos.z - z) ** 2 <= r * r) out.push(v);
    }
    return out;
  }

  addObstacle(x: number, z: number, r: number, edge: Edge | null): Obstacle {
    const o = { id: this.obstacleId++, x, z, r, edge, active: true };
    this.obstacles.push(o); return o;
  }
  removeObstacle(o: Obstacle) { o.active = false; this.obstacles = this.obstacles.filter((x) => x !== o); }

  private laneFree(v: Vehicle, lane: number) {
    const e = v.edge;
    const off = this.graph.laneOffset(e, lane);
    const t = v.s / e.len;
    const cx = e.ax + (e.bx - e.ax) * t + e.lx * off, cz = e.az + (e.bz - e.az) * t + e.lz * off;
    for (const c of this.near(cx, cz, 22)) {
      if (c === v) continue;
      const rx = c.pos.x - cx, rz = c.pos.z - cz;
      const along = rx * e.dx + rz * e.dz, lat = Math.abs(rx * e.lx + rz * e.lz);
      if (lat < 1.6 && along > -9 && along < 14) return false;
    }
    for (const o of this.obstacles) {
      const rx = o.x - cx, rz = o.z - cz;
      const along = rx * e.dx + rz * e.dz, lat = Math.abs(rx * e.lx + rz * e.lz);
      if (lat < o.r + 1.2 && along > -4 && along < 30) return false;
    }
    return true;
  }

  /** Gap to whatever is ahead (vehicles, obstacles, signals). */
  private leader(v: Vehicle): { gap: number; vl: number; red: boolean; headOn: boolean; obstacle: boolean } {
    const look = Math.max(35, v.v * 3.2);
    let gap = look, vl = v.v, red = false, headOn = false, obstacle = false;
    const fx = v.edge.dx, fz = v.edge.dz;
    const halfW = v.spec.W / 2;
    const ghost = v.mode === 'unit' && v.stopT > 2.5;
    for (const c of this.near(v.pos.x, v.pos.z, look + 6)) {
      if (c === v || ghost) continue;
      const rx = c.pos.x - v.pos.x, rz = c.pos.z - v.pos.z;
      const along = rx * fx + rz * fz;
      if (along <= 0.2) continue;
      const lat = Math.abs(rx * -fz + rz * fx);
      if (lat > halfW + c.spec.W / 2 + 0.25) continue;
      const hd = c.fx * fx + c.fz * fz;
      // blue lights: traffic ahead in the same direction pulls over to the kerb and lets the unit through
      if (v.mode === 'unit' && v.beacons && (hd > 0.45 || hd < -0.3) && c.mode !== 'stalled' && c.mode !== 'parked') { c.yieldUntil = this.time + 2.5; continue; }
      // a speeder weaves past slower traffic; the car being cut up flinches toward the kerb
      if (v.mode === 'speeding' && hd > 0.45 && c.mode === 'normal' && along < 30) { c.yieldUntil = this.time + 1.5; continue; }
      let g = along - (v.spec.L + c.spec.L) / 2;
      let cv = c.v * Math.max(0, hd);
      if (hd < -0.3) {
        // oncoming in my lane: brake hard
        g -= 8; cv = 0;
        if (g < gap) headOn = true;
      } else if (hd < 0.45) {
        if (c.v > 1 || along > 10) continue; // crossing traffic already moving through
        cv = 0;
      }
      if (g < gap) { gap = g; vl = cv; }
    }
    for (const o of this.obstacles) {
      const rx = o.x - v.pos.x, rz = o.z - v.pos.z;
      const along = rx * fx + rz * fz;
      if (along <= 0 || along > look + o.r) continue;
      const lat = Math.abs(rx * -fz + rz * fx);
      if (lat > halfW + o.r) continue;
      const g = along - v.spec.L / 2 - o.r;
      if (g < gap) { gap = g; vl = 0; obstacle = true; }
    }
    // traffic signals (this edge, or the next one if close)
    const ignoreSignals = (v.mode === 'unit' && v.beacons) || v.mode === 'wrongway' || v.mode === 'speeding';
    if (!ignoreSignals) {
      const sig = (e: Edge, base: number) => {
        if (e.signal < 0) return;
        const st = signalState(this.graph.signals[e.signal], e.group, this.time);
        if (st === 'green') return;
        const dist = base + e.stopAt - (base === 0 ? v.s : 0) - v.spec.L / 2;
        if (dist < -1.5) return;
        if (st === 'amber' && dist < (v.v * v.v) / (2 * 3.5)) return; // too close to stop
        if (dist < gap) { gap = Math.max(0, dist); vl = 0; red = true; }
      };
      sig(v.edge, 0);
      const rem = v.edge.len - v.s;
      if (v.next && rem < look) sig(v.next, rem);
    }
    // closed road ahead with nowhere to go
    if (!v.next && v.mode === 'normal') {
      const rem = v.edge.len - v.s;
      if (rem < gap && v.edge.out.length && v.edge.out.every((j) => this.graph.edges[j].closed)) { gap = rem - 2; vl = 0; obstacle = true; }
    }
    return { gap, vl, red, headOn, obstacle };
  }

  update(dt: number) {
    this.time += dt;
    this.rebuildHash();
    for (const v of this.vehicles) {
      if (v.hidden) continue;
      if (v.mode === 'offroad') { this.stepOffroad(v, dt); continue; }
      if (v.mode === 'parked') { v.v = 0; continue; }
      const e = v.edge;
      // desired speed
      let vDes = Math.min(e.limit * v.aggr, v.spec.maxKmh / 3.6);
      if (v.mode === 'normal') vDes = Math.min(vDes, e.limit + 2.2);
      if (v.mode === 'unit' && v.beacons) vDes = Math.max(vDes, 22);
      if (v.forceKmh !== null) vDes = v.forceKmh / 3.6;
      if (v.capKmh !== null) { if (this.time < v.capUntil) vDes = Math.min(vDes, v.capKmh / 3.6); else v.capKmh = null; }
      if (v.mode === 'stalled') vDes = 0;
      if (this.time < v.yieldUntil && v.mode === 'normal') vDes = Math.min(vDes, 3.5);
      // anticipate a lower limit on the next edge
      if (v.next && v.mode === 'normal' && v.next.limit < e.limit && e.len - v.s < 60) vDes = Math.min(vDes, v.next.limit + 1.5);
      // slow for turns
      if (v.next && v.mode !== 'speeding') {
        const dot = v.next.dx * e.dx + v.next.dz * e.dz;
        const rem = e.len - v.s;
        if (dot < 0.6 && rem < 30) vDes = Math.min(vDes, THREE.MathUtils.lerp(6 + 4 * dot, vDes, rem / 30));
      }
      const L = this.leader(v);
      v.gap = L.gap; v.atRed = L.red;
      const aMax = v.type === 'moto' ? 3.2 : v.type === 'bus' || v.type === 'lorry' ? 1.3 : v.mode === 'speeding' ? 4.2 : v.mode === 'unit' ? 3.2 : 2.2;
      const b = 3.2, s0 = v.type === 'moto' ? 1.2 : 2.2, T = v.mode === 'speeding' ? 0.6 : 1.25;
      const sStar = s0 + v.v * T + (v.v * (v.v - L.vl)) / (2 * Math.sqrt(aMax * b));
      let a = aMax * (1 - Math.pow(v.v / Math.max(0.1, vDes), 4)) - aMax * Math.pow(Math.max(0, sStar) / Math.max(0.3, L.gap), 2);
      if (vDes < 0.1) a = Math.min(a, -4);
      a = Math.max(-9, Math.min(aMax, a));
      v.a = a;
      v.v = Math.max(0, v.v + a * dt);
      if (L.gap < 0.4 && v.mode !== 'wrongway' && v.mode !== 'unit') v.v = Math.min(v.v, 0.3);
      if (v.mode === 'wrongway' && v.v < 4) v.v = 4;
      v.brake = a < -1.2 || v.v < 0.4;
      v.queued = v.v < 1 && L.gap < 9 && !L.red;

      // lane changing: overtake slow leaders / avoid blocked lanes & head-on
      if (e.lanes > 1 && (L.gap < 22 && (L.vl < v.v * 0.6 || L.obstacle || L.headOn) || e.blocked.has(v.lane)) && Math.random() < dt * (v.mode === 'speeding' || L.headOn ? 6 : 1.4)) {
        const opts = [v.lane - 1, v.lane + 1].filter((k) => k >= 0 && k < e.lanes && !e.blocked.has(k));
        for (const k of opts.sort(() => Math.random() - 0.5)) if (this.laneFree(v, k)) { v.lane = k; break; }
      }

      v.s += v.v * dt;
      v.odometer += v.v * dt;
      // stuck watchdog
      if (v.v < 0.3 && !v.atRed && (v.mode === 'normal' || v.mode === 'unit')) v.stopT += dt; else if (v.v > 1) v.stopT = 0;
      if (v.stopT > 25 && v.mode === 'normal' && !v.scripted && !this.isProtected(v.pos.x, v.pos.z)) { this.place(v, 30, true); continue; }

      while (v.s >= v.edge.len) {
        v.s -= v.edge.len;
        const nx = v.next;
        if (!nx) {
          if (v.mode === 'unit') { v.s = v.edge.len - 0.01; v.v = 0; if (!v.arrived) { v.arrived = true; v.onArrive?.(); } break; }
          if (v.mode === 'wrongway') { this.endWrongWay(v); break; }
          if (v.scripted) { v.s = v.edge.len - 0.01; v.v = 0; break; }
          this.place(v, 30, true); break;
        }
        v.edge = nx;
        if (v.lane >= nx.lanes) v.lane = nx.lanes - 1;
        if (Math.random() < 0.08 && nx.lanes > 1) v.lane = Math.floor(Math.random() * nx.lanes);
        if (nx.blocked.has(v.lane)) { for (let k = 0; k < nx.lanes; k++) if (!nx.blocked.has(k)) { v.lane = k; break; } }
        v.next = v.mode === 'wrongway' ? this.chooseWrongNext(v) : this.chooseNext(v);
      }
      this.pose(v, dt);
    }
    this.writeInstances();
  }

  private chooseWrongNext(v: Vehicle): Edge | null {
    const outs = v.edge.out.map((j) => this.graph.edges[j]);
    if (!outs.length) return null;
    const same = outs.filter((o) => o.name === v.edge.name);
    return (same.length ? same : outs).sort((a, b) => (b.dx * v.edge.dx + b.dz * v.edge.dz) - (a.dx * v.edge.dx + a.dz * v.edge.dz))[0];
  }

  endWrongWay(v: Vehicle) {
    v.mode = 'normal'; v.forceKmh = null;
    this.place(v);
  }

  private pose(v: Vehicle, dt: number) {
    const e = v.edge;
    const target = this.graph.laneOffset(e, v.lane) + v.kerb + (this.time < v.yieldUntil ? 1.3 : 0);
    v.off += (target - v.off) * Math.min(1, dt * 1.6);
    const k = Math.min(1, dt * (2.5 + v.v * 0.45));
    v.lx += (e.lx - v.lx) * k; v.lz += (e.lz - v.lz) * k;
    const ll = Math.hypot(v.lx, v.lz) || 1; v.lx /= ll; v.lz /= ll;
    const t = Math.min(1, v.s / e.len);
    const x = e.ax + (e.bx - e.ax) * t + v.lx * v.off;
    const z = e.az + (e.bz - e.az) * t + v.lz * v.off;
    const dx = x - v.pos.x, dz = z - v.pos.z;
    if (dx * dx + dz * dz > 0.0004) {
      const h = Math.atan2(dx, dz);
      let d = h - v.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
      v.heading += d * Math.min(1, dt * 9);
    }
    v.fx = Math.sin(v.heading); v.fz = Math.cos(v.heading);
    v.pos.set(x, 0, z);
    v.y = e.ya + (e.yb - e.ya) * t + 0.08;
  }

  private stepOffroad(v: Vehicle, dt: number) {
    const path = v.off3!;
    if (v.offI! >= path.length - 1) { v.v = Math.max(0, v.v - 6 * dt); v.brake = true; v.hazard = true; return; }
    const a = path[v.offI!], b = path[v.offI! + 1];
    const seg = a.distanceTo(b);
    const vDes = (v.forceKmh ?? 25) / 3.6;
    v.v += (vDes - v.v) * Math.min(1, dt * 1.5);
    v.offT! += (v.v * dt) / Math.max(0.01, seg);
    while (v.offT! >= 1 && v.offI! < path.length - 1) { v.offT! -= 1; v.offI!++; }
    const i = Math.min(v.offI!, path.length - 2);
    const p = path[i].clone().lerp(path[i + 1], Math.min(1, v.offT!));
    const dx = p.x - v.pos.x, dz = p.z - v.pos.z;
    if (dx * dx + dz * dz > 0.0004) {
      const h = Math.atan2(dx, dz);
      let d = h - v.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
      v.heading += d * Math.min(1, dt * 6);
    }
    v.fx = Math.sin(v.heading); v.fz = Math.cos(v.heading);
    v.pos.set(p.x, 0, p.z); v.y = p.y + 0.08;
    v.odometer += v.v * dt;
  }

  private writeInstances() {
    const plateOff = new THREE.Matrix4(); const flip = new THREE.Matrix4().makeRotationY(Math.PI);
    const tmp = new THREE.Matrix4();
    for (const v of this.vehicles) {
      const im = this.meshes.get(v.type)!;
      if (v.hidden) {
        this.m4.makeScale(0, 0, 0);
        im.setMatrixAt(v.inst, this.m4);
        this.plates.setMatrixAt(v.plateInst, this.m4); this.plates.setMatrixAt(v.plateInst + 1, this.m4);
        continue;
      }
      this.q.setFromAxisAngle(this.up, v.heading);
      this.m4.compose(new THREE.Vector3(v.pos.x, v.y, v.pos.z), this.q, this.sc);
      im.setMatrixAt(v.inst, this.m4);
      const st = (v.brake ? 1 : 0) + (v.hazard ? 2 : 0) + (v.flagged ? 4 : 0) + (v.selected ? 8 : 0) + (v.beacons ? 16 : 0);
      this.stateAttr.get(v.type)!.setX(v.inst, st);
      // plates
      const L = v.spec.L;
      if (v.type === 'moto' || v.type === 'patrol') {
        tmp.makeScale(0, 0, 0); this.plates.setMatrixAt(v.plateInst, tmp);
      } else {
        plateOff.makeTranslation(0, v.spec.plateY, L / 2 + 0.035);
        this.plates.setMatrixAt(v.plateInst, tmp.multiplyMatrices(this.m4, plateOff));
      }
      plateOff.makeTranslation(0, v.spec.plateY + (v.type === 'moto' || v.type === 'patrol' ? 0.1 : 0), -L / 2 - 0.035).multiply(flip);
      this.plates.setMatrixAt(v.plateInst + 1, tmp.multiplyMatrices(this.m4, plateOff));
    }
    for (const [t, im] of this.meshes) { im.instanceMatrix.needsUpdate = true; this.stateAttr.get(t)!.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    this.plates.instanceMatrix.needsUpdate = true;
    this.plateSlot.needsUpdate = true;
  }

  fromInstance(mesh: THREE.Object3D, inst: number): Vehicle | undefined {
    const t = mesh.userData.vtype as VType;
    return this.vehicles.find((v) => v.type === t && v.inst === inst);
  }

  /** Grab a reserved (hidden) vehicle of a type for scripted use. */
  takeReserved(type: VType): Vehicle | undefined {
    return this.vehicles.find((v) => v.type === type && v.scripted && v.hidden);
  }
  release(v: Vehicle) {
    v.hidden = true; v.mode = 'parked'; v.route = null; v.onArrive = null; v.arrived = false; v.beacons = false; v.hazard = false; v.flagged = false; v.forceKmh = null;
  }

  setPlate(v: Vehicle, text: string) { v.plate = text; this.atlas.draw(v.slot, text); }
  setColor(v: Vehicle, hex: string, name?: string) { v.color.set(hex); v.colorName = name || COLOR_NAMES[hex] || 'Custom'; this.meshes.get(v.type)!.setColorAt(v.inst, v.color); }

  kmh(v: Vehicle) { return v.v * 3.6; }
  stats() {
    let n = 0, sum = 0, stopped = 0;
    for (const v of this.vehicles) { if (v.hidden) continue; n++; sum += v.v; if (v.v < 0.5) stopped++; }
    return { n, avgKmh: n ? (sum / n) * 3.6 : 0, stopped };
  }
}
