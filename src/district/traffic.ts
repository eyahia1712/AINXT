import * as THREE from 'three';
import { LANES, Lane, lanePos, laneHeading, JUNCTIONS, Axis, ZEBRAS, sAt } from './layout';
import { CarType, CAR_LEN, carGeometry, carMaterial, lightMaterial, PAINTS, BUS_PAINTS } from './cars';
import { rng } from './kit';

export type Phase = 'G' | 'A' | 'R';
/** Two-phase plan: east–west green, amber, all-red, north–south green, amber, all-red. */
const CYCLE: [Axis | '-', Phase, number][] = [['x', 'G', 17], ['x', 'A', 3], ['-', 'R', 2], ['z', 'G', 14], ['z', 'A', 3], ['-', 'R', 2]];

/** Signal controller: each junction runs its own clock, so the AI can stretch a green without the lights jumping. */
export class Signals {
  hold = new Map<string, Axis | '-'>();   // forced green for one axis, or '-' = all red
  ext = new Map<string, number>();        // extra green seconds, key `${jid}:${axis}` (adaptive timing)
  private st = new Map<string, { i: number; left: number }>();
  constructor() {
    for (const j of JUNCTIONS) {
      const s = { i: 0, left: this.dur(j.id, 0) }; this.st.set(j.id, s);
      this.advance(s, j.id, j.offset);
    }
  }
  private dur(jid: string, i: number) {
    const c = CYCLE[i]; return c[2] + (c[1] === 'G' ? this.ext.get(`${jid}:${c[0]}`) ?? 0 : 0);
  }
  private advance(s: { i: number; left: number }, jid: string, dt: number) {
    s.left -= dt;
    while (s.left <= 0) { s.i = (s.i + 1) % CYCLE.length; s.left += this.dur(jid, s.i); }
  }
  update(dt: number) { for (const [jid, s] of this.st) this.advance(s, jid, dt); }
  phase(jid: string, axis: Axis): Phase {
    const h = this.hold.get(jid); if (h) return h === axis ? 'G' : 'R';
    const c = CYCLE[this.st.get(jid)!.i];
    return c[0] === axis ? c[1] : 'R';
  }
  /** Seconds until this axis changes phase (for countdowns and pedestrians). */
  remaining(jid: string, axis: Axis) {
    const s = this.st.get(jid)!; const cur = this.phase(jid, axis);
    if (this.hold.has(jid)) return 99;
    let rem = s.left;
    for (let k = 1; k < CYCLE.length; k++) {
      const i = (s.i + k) % CYCLE.length; const c = CYCLE[i]; const ph = c[0] === axis ? c[1] : 'R';
      if (ph !== cur) break; rem += this.dur(jid, i);
    }
    return rem;
  }
}

export type Role = 'traffic' | 'speeder' | 'crash' | 'wrongway' | 'works';
export interface Veh {
  id: number; type: CarType; color: string; plate: string; model: string;
  lane: Lane; s: number; v: number; v0: number; len: number; width: number;
  lc: { from: number; t: number } | null;
  slot: number; role: Role;
  x: number; z: number; yaw: number;
  ignoreSignals: boolean; born: number;
  pose?: { x: number; z: number; yaw: number };    // fixed pose (crash)
  maxV: number;
}

export interface Closure { lanes: Lane[]; s0: number; s1: number }

const R = rng(42);
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXY';
export function plate() {
  const pre = R() < 0.75 ? 'W' : 'V';
  return `${pre}${LETTERS[Math.floor(R() * LETTERS.length)]}${LETTERS[Math.floor(R() * LETTERS.length)]} ${1 + Math.floor(R() * 9998)}`;
}
const MODELS: Record<CarType, string[]> = {
  sedan: ['Proton Saga', 'Honda City', 'Toyota Vios', 'Proton Persona'], hatch: ['Perodua Myvi', 'Perodua Axia', 'Proton Iriz'],
  suv: ['Proton X70', 'Honda CR-V', 'Perodua Ativa'], mpv: ['Perodua Alza', 'Toyota Innova'], taxi: ['Proton Exora Teksi'], bus: ['Bas Rapid'],
};

class Fleet {
  body = new Map<CarType, THREE.InstancedMesh>();
  lights = new Map<CarType, THREE.InstancedMesh>();
  free = new Map<CarType, number[]>();
  group = new THREE.Group();
  constructor() {
    const bm = carMaterial(), lm = lightMaterial();
    const caps: Record<CarType, number> = { sedan: 70, hatch: 50, suv: 50, mpv: 30, taxi: 16, bus: 10 };
    for (const t of Object.keys(caps) as CarType[]) {
      const { body, lights } = carGeometry(t);
      const b = new THREE.InstancedMesh(body, bm, caps[t]); b.castShadow = true; b.receiveShadow = true; b.frustumCulled = false;
      const l = new THREE.InstancedMesh(lights, lm, caps[t]); l.frustumCulled = false;
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < caps[t]; i++) { b.setMatrixAt(i, zero); l.setMatrixAt(i, zero); b.setColorAt(i, new THREE.Color('#fff')); }
      this.body.set(t, b); this.lights.set(t, l); this.free.set(t, Array.from({ length: caps[t] }, (_, i) => caps[t] - 1 - i));
      this.group.add(b, l);
    }
  }
  alloc(t: CarType, color: string) {
    const f = this.free.get(t)!; if (!f.length) return -1;
    const i = f.pop()!; this.body.get(t)!.setColorAt(i, new THREE.Color(color)); this.body.get(t)!.instanceColor!.needsUpdate = true; return i;
  }
  release(t: CarType, i: number) {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.body.get(t)!.setMatrixAt(i, zero); this.lights.get(t)!.setMatrixAt(i, zero); this.free.get(t)!.push(i);
  }
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);

export class Traffic {
  signals = new Signals();
  vehicles: Veh[] = [];
  byLane = new Map<Lane, Veh[]>();
  closures: Closure[] = [];
  fleet = new Fleet();
  timers = new Map<Lane, number>();
  nextId = 1;
  time = 0;
  density = 1;
  lightK = 1;
  /** Zebra crossings ahead on each lane (s of the near edge), and which ones have people on them right now. */
  zebras = new Map<Lane, { id: string; s0: number }[]>();
  pedOn = new Set<string>();

  constructor() {
    for (const l of LANES) { this.byLane.set(l, []); this.timers.set(l, R() * 3); }
    for (const l of LANES) this.zebras.set(l, ZEBRAS.filter(z => z.road === l.road).map(z => ({ id: z.id, s0: Math.min(sAt(l, z.a0), sAt(l, z.a1)) })).sort((a, b) => a.s0 - b.s0));
    // pre-populate so the city is alive on first frame
    for (const l of LANES) {
      const gap = l.road.id === 'ampang' ? 26 : 38;
      for (let s = 8 + R() * 10; s < l.len - 10; s += gap * (0.7 + R() * 0.9)) {
        const v = this.spawn(l, s); if (v) v.v = v.v0 * 0.7;
      }
    }
  }

  get group() { return this.fleet.group; }

  spawn(l: Lane, s = -2, forceType?: CarType, role: Role = 'traffic'): Veh | null {
    let type: CarType = forceType ?? 'sedan';
    if (!forceType) {
      const r = R();
      type = r < 0.34 ? 'sedan' : r < 0.58 ? 'hatch' : r < 0.78 ? 'suv' : r < 0.88 ? 'mpv' : r < 0.94 ? 'taxi' : 'sedan';
      if (l.road.id === 'ampang' && l.idx === 2 && R() < 0.22) type = 'bus';
    }
    const color = type === 'bus' ? BUS_PAINTS[Math.floor(R() * BUS_PAINTS.length)] : type === 'taxi' ? (R() < 0.5 ? '#d23a30' : '#2856b8') : PAINTS[Math.floor(R() * PAINTS.length)];
    const slot = this.fleet.alloc(type, color); if (slot < 0) return null;
    const lim = l.road.limit / 3.6;
    const v0 = type === 'bus' ? lim * 0.8 : lim * (0.88 + R() * 0.24);
    const veh: Veh = {
      id: this.nextId++, type, color, plate: plate(), model: MODELS[type][Math.floor(R() * MODELS[type].length)],
      lane: l, s, v: v0 * 0.8, v0, len: CAR_LEN[type], width: type === 'bus' ? 2.5 : 1.85, lc: null, slot, role,
      x: 0, z: 0, yaw: 0, ignoreSignals: false, born: this.time, maxV: v0,
    };
    this.vehicles.push(veh); this.byLane.get(l)!.push(veh);
    return veh;
  }

  remove(v: Veh) {
    this.fleet.release(v.type, v.slot);
    const arr = this.byLane.get(v.lane)!; const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1);
    const k = this.vehicles.indexOf(v); if (k >= 0) this.vehicles.splice(k, 1);
  }

  private closedAt(l: Lane, sFront: number) {
    for (const c of this.closures) if (c.lanes.includes(l) && sFront < c.s1) return c;
    return null;
  }

  private gapsIn(l: Lane, s: number, ignore: Veh) {
    let ahead: Veh | null = null, behind: Veh | null = null;
    for (const o of this.byLane.get(l)!) {
      if (o === ignore) continue;
      if (o.s >= s && (!ahead || o.s < ahead.s)) ahead = o;
      if (o.s < s && (!behind || o.s > behind.s)) behind = o;
    }
    return { ahead, behind };
  }

  tryChange(v: Veh, target: Lane) {
    if (this.closedAt(target, v.s + v.len / 2)) return false;
    const { ahead, behind } = this.gapsIn(target, v.s, v);
    const ga = ahead ? ahead.s - v.s - (ahead.len + v.len) / 2 : 999;
    const gb = behind ? v.s - behind.s - (behind.len + v.len) / 2 : 999;
    if (ga < Math.max(3.5, v.v * 0.5) || gb < Math.max(4.5, (behind?.v ?? 0) * 0.8)) return false;
    const from = this.byLane.get(v.lane)!; from.splice(from.indexOf(v), 1);
    v.lc = { from: this.curC(v), t: 0 };
    v.lane = target; this.byLane.get(target)!.push(v);
    return true;
  }

  private curC(v: Veh) {
    if (!v.lc) return v.lane.c;
    const k = v.lc.t * v.lc.t * (3 - 2 * v.lc.t);
    return v.lc.from + (v.lane.c - v.lc.from) * k;
  }

  neighbours(v: Veh) {
    return LANES.filter(l => l.road === v.lane.road && l.dir === v.lane.dir && Math.abs(l.idx - v.lane.idx) === 1);
  }

  /** Wrong-way driver: moves towards lower s in its lane, ignores signals, brakes for whatever is in front of it. */
  private driveWrongWay(v: Veh, arr: Veh[], i: number, dt: number) {
    let gap = 1e9;
    for (let k = i - 1; k >= 0; k--) { const o = arr[k]; gap = v.s - v.len / 2 - (o.s + o.len / 2); break; }
    let target = v.v0;
    if (gap < 40) target = Math.min(target, Math.max(0, (gap - 4) * 0.45));
    const acc = target > v.v ? 2.2 : 6;
    v.v += Math.sign(target - v.v) * Math.min(Math.abs(target - v.v), acc * dt);
    v.v = Math.max(0, v.v);
    v.s -= v.v * dt;
  }

  /** Move a vehicle to another lane at a given s (used after a turn-around). */
  relane(v: Veh, l: Lane, s: number) {
    const from = this.byLane.get(v.lane)!; const k = from.indexOf(v); if (k >= 0) from.splice(k, 1);
    v.lane = l; v.s = s; v.lc = null; this.byLane.get(l)!.push(v);
  }

  update(dt: number) {
    this.time += dt; this.signals.update(dt);
    for (const arr of this.byLane.values()) arr.sort((a, b) => a.s - b.s);

    for (const [l, arr] of this.byLane) {
      for (let i = 0; i < arr.length; i++) {
        const v = arr[i];
        if (v.pose) { v.v = 0; continue; }
        if (v.role === 'wrongway') { this.driveWrongWay(v, arr, i, dt); continue; }
        const front = v.s + v.len / 2;
        let gap = 1e9, dv = 0;
        const lead = arr[i + 1];
        if (lead) {
          gap = lead.s - lead.len / 2 - front;
          // a car coming the wrong way closes the gap at both speeds; keep left to get out of its way
          if (lead.role === 'wrongway') {
            dv = v.v + lead.v; gap -= 3;
            if (gap < 90 && !v.lc) { const ns = this.neighbours(v).sort((a, b) => b.idx - a.idx); for (const n of ns) if (this.tryChange(v, n)) break; }
          } else dv = v.v - lead.v;
        }
        // red/amber signal: stop a little before the line so the stop bar stays visible
        if (!v.ignoreSignals) for (const st of l.stops) {
          const stopAt = st.s - 0.9;
          if (stopAt < front - 0.6) continue;
          const ph = this.signals.phase(st.jid, l.road.axis);
          const d = stopAt - front;
          if (ph === 'R' || (ph === 'A' && d > v.v * v.v / (2 * 3.2))) { if (d < gap) { gap = d; dv = v.v; } }
          break;
        }
        // give way to people on a zebra crossing
        for (const z of this.zebras.get(l)!) {
          if (z.s0 < front - 0.3) continue;
          if (z.s0 - front > 60) break;
          if (this.pedOn.has(z.id)) { const d = z.s0 - 0.8 - front; if (d < gap) { gap = Math.max(0.1, d); dv = v.v; } }
          break;
        }
        // lane closure (cone taper)
        const c = this.closedAt(l, front);
        if (c) {
          const d = c.s0 - front;
          if (d > -1 && d < gap) { gap = Math.max(0.1, d); dv = v.v; }
          if (front > c.s0 - 70) { const ns = this.neighbours(v).filter(n => !c.lanes.includes(n)); for (const n of ns) if (this.tryChange(v, n)) break; }
          // vehicles already inside the taper squeeze out too
          if (front >= c.s0 - 1 && v.v < 1) { const all = LANES.filter(q => q.road === l.road && q.dir === l.dir && !c.lanes.includes(q)); for (const n of all.sort((a, b) => Math.abs(a.idx - l.idx) - Math.abs(b.idx - l.idx))) if (Math.abs(n.idx - l.idx) === 1 && this.tryChange(v, n)) break; }
        }
        // speeder overtakes slower traffic
        if (v.role === 'speeder' && lead && gap < 40 && lead.v < v.v0 * 0.8 && !v.lc) {
          for (const n of this.neighbours(v)) if (this.tryChange(v, n)) break;
        }
        // IDM
        const a0 = v.role === 'speeder' ? 3.6 : v.type === 'bus' ? 1.0 : 1.7, b = 2.6, s0 = 2.2, T = v.role === 'speeder' ? 0.7 : 1.25;
        const ss = s0 + Math.max(0, v.v * T + v.v * dv / (2 * Math.sqrt(a0 * b)));
        let acc = a0 * (1 - Math.pow(v.v / v.v0, 4) - Math.pow(ss / Math.max(gap, 0.1), 2));
        acc = Math.max(acc, -9);
        v.v = Math.max(0, v.v + acc * dt);
        if (gap < 0.3) v.v = Math.min(v.v, 0.5);
        v.s += v.v * dt;
        if (v.lc) { v.lc.t = Math.min(1, v.lc.t + dt / 2.2); if (v.lc.t >= 1) v.lc = null; }
      }
    }
    // despawn
    for (let i = this.vehicles.length - 1; i >= 0; i--) { const v = this.vehicles[i]; if (v.s > v.lane.len + 6 || v.s < -10) this.remove(v); }
    // spawn
    for (const l of LANES) {
      let t = this.timers.get(l)! - dt;
      if (t <= 0) {
        const arr = this.byLane.get(l)!; const last = arr.reduce<Veh | null>((m, v) => !m || v.s < m.s ? v : m, null);
        if (!last || last.s - last.len / 2 > 12) this.spawn(l);
        const base = l.road.id === 'ampang' ? 4.2 : 7.5;
        t = (base * (0.6 + R() * 0.9)) / this.density;
      }
      this.timers.set(l, t);
    }
    this.render();
  }

  render() {
    const touched = new Set<CarType>();
    for (const v of this.vehicles) {
      let x: number, z: number, yaw: number;
      if (v.pose) { x = v.pose.x; z = v.pose.z; yaw = v.pose.yaw; }
      else {
        const c = this.curC(v);
        [x, z] = lanePos(v.lane, v.s, c);
        yaw = laneHeading(v.lane) + (v.role === 'wrongway' ? Math.PI : 0);
        if (v.lc && v.lc.t < 1) {
          const t = v.lc.t;
          const lat = (v.lane.c - v.lc.from) * 6 * t * (1 - t) / 2.2;
          const fwd = Math.max(v.v, 2) * v.lane.dir;
          const vx = v.lane.road.axis === 'x' ? fwd : lat, vz = v.lane.road.axis === 'x' ? lat : fwd;
          yaw = Math.atan2(-vz, vx);
        }
      }
      v.x = x; v.z = z; v.yaw = yaw;
      const grow = Math.min(1, (this.time - v.born) / 0.35);
      _q.setFromAxisAngle(_up, yaw); _p.set(x, 0, z); _s.setScalar(v.pose || v.role === 'wrongway' ? 1 : grow < 1 && v.s > 2 ? grow : 1);
      _m.compose(_p, _q, _s);
      this.fleet.body.get(v.type)!.setMatrixAt(v.slot, _m);
      this.fleet.lights.get(v.type)!.setMatrixAt(v.slot, _m);
      touched.add(v.type);
    }
    for (const [t, b] of this.fleet.body) { b.instanceMatrix.needsUpdate = true; this.fleet.lights.get(t)!.instanceMatrix.needsUpdate = true; }
    void touched;
  }

  /** Vehicles within r metres of a point. */
  near(x: number, z: number, r: number) { return this.vehicles.filter(v => (v.x - x) ** 2 + (v.z - z) ** 2 < r * r); }

  stats() {
    const moving = this.vehicles.filter(v => !v.pose);
    const avg = moving.length ? moving.reduce((a, v) => a + v.v, 0) / moving.length * 3.6 : 0;
    return { count: this.vehicles.length, avgKmh: avg };
  }

  clearRange(lanes: Lane[], s0: number, s1: number) {
    for (const v of [...this.vehicles]) if (lanes.includes(v.lane) && v.s > s0 && v.s < s1 && v.role === 'traffic') this.remove(v);
  }
}
