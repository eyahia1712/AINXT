import * as THREE from 'three';
import { Ops, IncType } from './ops';
import { Cam } from './cameras';
import { Edge } from '../sim/graph';
import { Vehicle } from '../sim/traffic';
import { VType } from '../sim/vehicles';

export type ScenarioId = 'speeding' | 'wrongway' | 'noentry' | 'stalled' | 'obstruction' | 'redlight' | 'dropoff' | 'stale';
export const SCENARIOS: { id: ScenarioId; title: string; desc: string; group: 'violation' | 'incident' | 'guard'; cam: string }[] = [
  { id: 'speeding', title: 'Over-speeding', desc: 'Car at ~115 km/h in a 50 zone', group: 'violation', cam: 'C04' },
  { id: 'wrongway', title: 'Wrong-way driver', desc: 'Car enters one-way Jln Ampang against flow', group: 'violation', cam: 'C01' },
  { id: 'noentry', title: 'Illegal path · no-entry', desc: 'Car drives into the Suria KLCC pedestrian plaza', group: 'violation', cam: 'C12' },
  { id: 'stalled', title: 'Stalled car · lane blocked', desc: 'Breakdown in a live lane, queue builds', group: 'incident', cam: 'C09' },
  { id: 'obstruction', title: 'Barricade / fallen hoarding', desc: 'Construction hoarding falls across the road', group: 'incident', cam: 'C10' },
  { id: 'redlight', title: 'Red-light queue', desc: 'Cars stopped at a red light: should NOT alert', group: 'guard', cam: '' },
  { id: 'dropoff', title: 'Taxi drop-off', desc: 'Permitted kerbside stop: should NOT alert', group: 'guard', cam: 'C06' },
  { id: 'stale', title: 'Camera goes offline', desc: 'Stale feed: alerts marked unverified', group: 'guard', cam: 'C07' },
];

export interface ScenarioHooks {
  focus: (cam: Cam, follow?: Vehicle | null) => void;
  toast: (text: string) => void;
}

export class Scenarios {
  running: ScenarioId | null = null;
  demoTimer: number | null = null;
  constructor(public ops: Ops, public hooks: ScenarioHooks, public plaza: { path: THREE.Vector3[]; cam: string } | null) {}

  private cam(id: string) { return this.ops.cams.byId(id) || this.ops.cams.list[0]; }

  /** Walk upstream along same-named legal edges ~dist metres from (edge, s). */
  /** Walk back along the road; `path` is the forward edge sequence from the start edge to `e`. */
  private upstream(e: Edge, s: number, dist: number, sameStreet = false): { e: Edge; s: number; path: number[] } {
    let cur = e, rem = dist - s;
    const path = [e.i];
    if (rem <= 0) return { e, s: s - dist, path };
    for (let k = 0; k < 40; k++) {
      const prevs = cur.inn.map((i) => this.ops.graph.edges[i]).filter((p) => !p.closed && !p.illegal);
      if (!prevs.length) return { e: cur, s: 0, path };
      const same = prevs.filter((p) => p.name === cur.name);
      if (sameStreet && !same.length) return { e: cur, s: 0, path };
      const p = (same.length ? same : prevs).sort((a, b) => (b.dx * cur.dx + b.dz * cur.dz) - (a.dx * cur.dx + a.dz * cur.dz))[0];
      path.unshift(p.i);
      if (rem <= p.len) return { e: p, s: p.len - rem, path };
      rem -= p.len; cur = p;
    }
    return { e: cur, s: 0, path };
  }

  private camS(c: Cam) {
    const e = c.edge!;
    return Math.max(0, Math.min(e.len, (c.pos.x - e.ax) * e.dx + (c.pos.z - e.az) * e.dz));
  }

  private reserve(type: VType, plateStyle?: string): Vehicle | undefined {
    const v = this.ops.traffic.takeReserved(type);
    if (!v) return;
    v.scripted = true; v.flagged = false; v.hazard = false; v.forceKmh = null; v.capKmh = null; v.route = null;
    if (plateStyle) this.ops.traffic.setPlate(v, plateStyle);
    return v;
  }

  run(id: ScenarioId) {
    this.running = id;
    const t = this.ops.traffic;
    switch (id) {
      case 'speeding': {
        const c = this.cam('C04');
        const e = c.edge!; const s = this.camS(c);
        const up = this.upstream(e, s, 200, true);
        const v = this.reserve('sedan');
        if (!v) return;
        t.setColor(v, '#a3171c', 'Red');
        t.setOn(v, up.e, up.s, Math.min(1, up.e.lanes - 1));
        v.mode = 'speeding'; v.forceKmh = Math.round(e.limitKmh + 62 + Math.random() * 8); v.v = 22;
        v.route = up.path; v.next = up.path.length > 1 ? this.ops.graph.edges[up.path[1]] : null;
        this.hooks.focus(c, v);
        this.hooks.toast(`Test: ${v.plate} accelerating to ${v.forceKmh} km/h on ${e.name} (limit ${e.limitKmh})`);
        break;
      }
      case 'wrongway': {
        const c = this.cam('C01');
        const e = c.edge!; const s = this.camS(c);
        const ill = this.ops.graph.edges.find((x) => x.illegal && x.a === e.b && x.b === e.a);
        if (!ill) return;
        const v = this.reserve('hatch');
        if (!v) return;
        t.setColor(v, '#f2f2f0', 'Pearl white');
        t.setOn(v, ill, Math.max(0, Math.min(ill.len - 1, ill.len - s - 30)), 0);
        v.mode = 'wrongway'; v.forceKmh = 55; v.v = 12;
        v.heading = Math.atan2(ill.dx, ill.dz);
        this.hooks.focus(c, v);
        this.hooks.toast(`Test: ${v.plate} enters ${e.name} against the one-way flow`);
        break;
      }
      case 'noentry': {
        if (!this.plaza) return;
        const c = this.cam(this.plaza.cam);
        const v = this.reserve('suv');
        if (!v) return;
        t.setColor(v, '#16181c', 'Midnight black');
        const p0 = this.plaza.path[0];
        const hit = this.ops.graph.nearestEdge(p0.x, p0.z, (e) => !e.illegal && !e.tunnel);
        if (hit) t.setOn(v, hit.e, hit.s, 0);
        v.mode = 'offroad'; v.off3 = this.plaza.path.map((p) => p.clone()); v.offI = 0; v.offT = 0; v.forceKmh = 22; v.v = 6;
        v.pos.copy(p0);
        this.hooks.focus(c, v);
        this.hooks.toast(`Test: ${v.plate} turns off the road into the pedestrian plaza`);
        break;
      }
      case 'stalled': {
        const c = this.cam('C09');
        const e = c.edge!; const s = this.camS(c);
        const at = this.upstream(e, s, 38);
        const v = this.reserve('mpv');
        if (!v) return;
        t.setColor(v, '#8d9196', 'Silver');
        t.setOn(v, at.e, at.s, Math.min(1, at.e.lanes - 1));
        v.mode = 'stalled'; v.hazard = true; v.v = 0;
        this.hooks.focus(c, v);
        this.hooks.toast(`Test: ${v.plate} breaks down in lane ${v.lane + 1} of ${e.name}`);
        break;
      }
      case 'obstruction': {
        const c = this.cam('C10');
        const e = c.edge!; const s = this.camS(c);
        const at = this.upstream(e, s, 42);
        const { g, ob } = this.ops.spawnBarrier(at.e, Math.max(2, at.s));
        this.ops.group.add(g);
        // attach the prop to the incident once it is detected
        const attach = () => {
          const inc = this.ops.incidents.find((i) => i.obstacle === ob);
          if (inc) { inc.props.push(g); return; }
          if (!ob.active) { this.ops.group.remove(g); return; }
          this.ops.later(0.2, attach);
        };
        attach();
        this.hooks.focus(c, null);
        this.hooks.toast(`Test: construction hoarding falls across ${at.e.name || 'the road'}`);
        break;
      }
      case 'redlight': {
        // find a signal approach that a camera can see
        let found: { cam: Cam; ctl: number; group: number } | null = null;
        for (const c of this.ops.cams.list) {
          if (c.status === 'stale' || c.id === 'C12') continue;
          for (const ctl of this.ops.graph.signals) {
            for (const ei of ctl.edges) {
              const e = this.ops.graph.edges[ei];
              const x = e.ax + e.dx * e.stopAt, z = e.az + e.dz * e.stopAt;
              if (this.ops.cams.sees(c, x, z) && Math.hypot(c.pos.x - x, c.pos.z - z) < 80) { found = { cam: c, ctl: ctl.i, group: e.group }; break; }
            }
            if (found) break;
          }
          if (found) break;
        }
        if (!found) { this.hooks.toast('No signalised junction in camera view'); return; }
        const ctl = this.ops.graph.signals[found.ctl];
        // hold the busier approach at red so a real queue forms
        const busy = [0, 0];
        for (const ei of ctl.edges) {
          const e = this.ops.graph.edges[ei];
          const x = e.ax + e.dx * e.stopAt, z = e.az + e.dz * e.stopAt;
          busy[e.group] += this.ops.traffic.near(x, z, 70).filter((v) => !v.hidden && v.mode === 'normal').length;
        }
        const red = busy[1] > busy[0] ? 1 : 0;
        ctl.hold = 1 - red;
        this.ops.redlightWatch = { ctl: found.ctl, until: this.ops.time + 22, cam: found.cam, done: false };
        this.ops.later(22, () => { ctl.hold = null; });
        this.hooks.focus(found.cam, null);
        this.hooks.toast(`Test: signal at ${ctl.name || 'junction'} held RED · cars queue at the stop line`);
        break;
      }
      case 'dropoff': {
        const c = this.cam('C06');
        const e = c.edge!; const s = this.camS(c);
        const at = this.upstream(e, s, 30);
        const v = this.reserve('taxi');
        if (!v) return;
        t.setColor(v, '#c41e24', 'Taxi red');
        this.ops.traffic.setPlate(v, `HW${'ABCDEFGHJKLMNP'[Math.floor(Math.random() * 14)]} ${1000 + Math.floor(Math.random() * 8999)}`);
        t.setOn(v, at.e, at.s, 0);
        v.mode = 'stalled'; v.hazard = true; v.v = 0; v.kerb = 1.2;
        this.ops.dropoffIds.add(v.id);
        // passengers get out, then the taxi leaves
        const peds = this.ops.peds.near(v.pos.x, v.pos.z, 40).slice(0, 2);
        peds.forEach((p) => (p.alerted = 0));
        this.ops.later(21, () => { v.mode = 'normal'; v.hazard = false; v.kerb = 0; this.ops.dropoffIds.delete(v.id); this.ops.later(25, () => this.ops.traffic.release(v)); });
        this.hooks.focus(c, v);
        this.hooks.toast(`Test: taxi ${v.plate} drops off passengers at Suria KLCC`);
        break;
      }
      case 'stale': {
        const c = this.cam('C07');
        c.status = 'stale'; c.staleSince = this.ops.time;
        this.hooks.focus(c, null);
        this.hooks.toast(`Test: ${c.id} stops sending frames (power / link fault)`);
        this.ops.later(2.5, () => {
          this.ops.create('stale', { cam: c, pos: c.pos.clone().setY(0), road: c.road });
        });
        break;
      }
    }
  }

  reset() {
    this.stopDemo();
    this.ops.clearAll();
    for (const v of this.ops.traffic.vehicles) {
      if (v.scripted && !this.ops.units.some((u) => u.vehicle === v)) this.ops.traffic.release(v);
      if (!v.scripted && v.mode !== 'normal') { v.mode = 'normal'; v.forceKmh = null; v.hazard = false; v.flagged = false; }
    }
    for (const s of this.ops.graph.signals) s.hold = null;
    for (const e of this.ops.graph.edges) { e.blocked.clear(); e.closed = false; }
    for (const o of [...this.ops.traffic.obstacles]) this.ops.traffic.removeObstacle(o);
    for (const c of this.ops.cams.list) c.status = 'online';
    this.ops.dropoffIds.clear();
    this.running = null;
  }

  demo(onStep: (id: ScenarioId, idx: number) => void) {
    this.stopDemo();
    const seq: ScenarioId[] = ['speeding', 'stalled', 'redlight', 'wrongway', 'obstruction', 'noentry'];
    let k = 0;
    const token = ++this.demoToken;
    this.demoTimer = 1;
    const step = () => {
      if (token !== this.demoToken) return;
      if (k >= seq.length) { this.demoTimer = null; return; }
      const id = seq[k];
      onStep(id, k);
      this.run(id); k++;
      // paced in simulation time, so 2× / 4× speeds the whole demo up
      this.ops.later(id === 'redlight' ? 26 : 34, step);
    };
    step();
  }
  private demoToken = 0;
  stopDemo() { this.demoToken++; this.demoTimer = null; }
}

export type { IncType };
