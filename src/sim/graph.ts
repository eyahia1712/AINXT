import { MapData, Road, LANE_W, MAJOR, MINOR, XZ } from '../world/data';

export interface Edge {
  i: number; a: number; b: number;
  ax: number; az: number; bx: number; bz: number; ya: number; yb: number;
  len: number; dx: number; dz: number; lx: number; lz: number; // dir + left normal
  lanes: number; twoWay: boolean; illegal: boolean; tunnel: boolean;
  limit: number; limitKmh: number; road: Road; name: string; major: boolean;
  out: number[]; inn: number[];
  signal: number; group: number; stopAt: number;
  blocked: Set<number>; // closed lane indices
  closed: boolean;     // fully closed (barricade)
}
export interface SignalCtl { i: number; nodes: Set<number>; x: number; z: number; offset: number; hold: number | null; edges: number[]; name: string }

export const CYCLE = { g: 20, a: 3, r: 2 };
export const CYCLE_LEN = 2 * (CYCLE.g + CYCLE.a + CYCLE.r);

/** 'green' | 'amber' | 'red' for a signal group at a given time */
export function signalState(s: SignalCtl, group: number, t: number): 'green' | 'amber' | 'red' {
  if (s.hold !== null) return s.hold === group ? 'green' : 'red';
  const c = ((t + s.offset) % CYCLE_LEN + CYCLE_LEN) % CYCLE_LEN;
  const half = CYCLE.g + CYCLE.a + CYCLE.r;
  const local = group === 0 ? c : (c - half + CYCLE_LEN) % CYCLE_LEN;
  if (local < CYCLE.g) return 'green';
  if (local < CYCLE.g + CYCLE.a) return 'amber';
  return 'red';
}

export class RoadGraph {
  edges: Edge[] = [];
  nodeOut = new Map<number, number[]>();
  nodeIn = new Map<number, number[]>();
  signals: SignalCtl[] = [];
  legal: number[] = [];
  spawnWeights: number[] = [];
  totalW = 0;

  constructor(public map: MapData) {
    const TRAFFIC = new Set([...MAJOR, ...MINOR]);
    TRAFFIC.delete('living_street');
    for (const r of map.roads) {
      if (!TRAFFIC.has(r.h) && !(r.h === 'service' && r.n && !r.tun)) continue;
      for (let k = 0; k < r.nd.length - 1; k++) {
        const u = r.nd[k], v = r.nd[k + 1];
        if (r.ow === 1) { this.add(u, v, r, r.ln, false, false); this.add(v, u, r, r.ln, false, true); }
        else if (r.ow === -1) { this.add(v, u, r, r.ln, false, false); this.add(u, v, r, r.ln, false, true); }
        else { const l = Math.max(1, Math.floor(r.ln / 2)); this.add(u, v, r, l, true, false); this.add(v, u, r, l, true, false); }
      }
    }
    for (const e of this.edges) {
      if (e.illegal) continue;
      e.out = (this.nodeOut.get(e.b) || []).filter((j) => !this.edges[j].illegal && this.edges[j].b !== e.a);
      e.inn = (this.nodeIn.get(e.a) || []).filter((j) => !this.edges[j].illegal && this.edges[j].a !== e.b);
    }
    // entries: edges that start at the edge of the model (nothing flows into them) — cars drive onto the board here
    for (const e of this.edges) if (!e.illegal && !e.tunnel && !e.inn.length && e.len > 8) this.entries.push(e.i);
    for (const e of this.edges) {
      if (e.illegal) {
        e.out = (this.nodeOut.get(e.b) || []).filter((j) => this.edges[j].illegal && this.edges[j].b !== e.a);
        continue;
      }
      this.legal.push(e.i);
      const w = e.tunnel ? 0 : e.len * e.lanes * (e.major ? 1.6 : 1);
      this.spawnWeights.push(w); this.totalW += w;
    }
    this.buildSignals();
  }

  private add(u: number, v: number, r: Road, lanes: number, twoWay: boolean, illegal: boolean) {
    const [ax, az] = this.map.roadNodes[u], [bx, bz] = this.map.roadNodes[v];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) return;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const e: Edge = {
      i: this.edges.length, a: u, b: v, ax, az, bx, bz, ya: this.map.roadElev[u], yb: this.map.roadElev[v],
      len, dx, dz, lx: dz, lz: -dx, lanes, twoWay, illegal, tunnel: !!r.tun,
      limitKmh: r.ms, limit: r.ms / 3.6, road: r, name: r.n, major: MAJOR.has(r.h),
      out: [], inn: [], signal: -1, group: 0, stopAt: len, blocked: new Set(), closed: false,
    };
    this.edges.push(e);
    if (!this.nodeOut.has(u)) this.nodeOut.set(u, []);
    if (!this.nodeIn.has(v)) this.nodeIn.set(v, []);
    this.nodeOut.get(u)!.push(e.i);
    this.nodeIn.get(v)!.push(e.i);
  }

  /** Lateral offset (to the left of travel) of lane k. Malaysia drives on the left: lane 0 = kerb lane. */
  laneOffset(e: Edge, k: number) {
    if (e.twoWay) return (e.lanes - 0.5 - k) * LANE_W;
    return ((e.lanes - 1) / 2 - k) * LANE_W;
  }

  entries: number[] = [];
  randomEntry() { return this.entries.length ? this.edges[this.entries[Math.floor(Math.random() * this.entries.length)]] : this.randomEdge(); }
  randomEdge(rnd = Math.random) {
    let r = rnd() * this.totalW;
    for (let k = 0; k < this.legal.length; k++) { r -= this.spawnWeights[k]; if (r <= 0) return this.edges[this.legal[k]]; }
    return this.edges[this.legal[0]];
  }

  private buildSignals() {
    const map = this.map;
    // junction candidates: nodes touched by >=2 differently-named roads incl. a tertiary+
    const touch = new Map<number, { names: Set<string>; major: boolean; ways: number }>();
    for (const r of map.roads) {
      if (!(MAJOR.has(r.h) || MINOR.has(r.h)) || r.tun) continue;
      const big = MAJOR.has(r.h) || r.h === 'tertiary' || r.h === 'tertiary_link';
      for (const n of r.nd) {
        const t = touch.get(n) || { names: new Set(), major: false, ways: 0 };
        t.names.add(r.n || '#' + r.id); t.major ||= big; t.ways++;
        touch.set(n, t);
      }
    }
    const cand: number[] = [];
    for (const [n, t] of touch) {
      if (t.ways < 2 || !t.major || t.names.size < 2) continue;
      const named = [...t.names].filter((s) => !s.startsWith('#'));
      if (named.length < 2) continue;
      if (map.roadElev[n] !== 0) continue;
      cand.push(n);
    }
    // cluster within 38 m
    const parent = cand.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
      const a = map.roadNodes[cand[i]], b = map.roadNodes[cand[j]];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 38) parent[find(i)] = find(j);
    }
    const groups = new Map<number, number[]>();
    cand.forEach((n, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r)!.push(n); });
    let si = 0;
    for (const nodes of groups.values()) {
      const set = new Set(nodes);
      let x = 0, z = 0; for (const n of nodes) { x += map.roadNodes[n][0]; z += map.roadNodes[n][1]; }
      x /= nodes.length; z /= nodes.length;
      const ins: number[] = [];
      for (const n of nodes) for (const ei of this.nodeIn.get(n) || []) {
        const e = this.edges[ei];
        if (e.illegal || set.has(e.a)) continue;
        ins.push(ei);
      }
      if (ins.length < 3) continue;
      const names = new Set(ins.map((i) => this.edges[i].name).filter(Boolean));
      const ctl: SignalCtl = { i: si, nodes: set, x, z, offset: Math.random() * CYCLE_LEN, hold: null, edges: ins, name: [...names].slice(0, 2).join(' × ') };
      const ref = Math.atan2(this.edges[ins[0]].dz, this.edges[ins[0]].dx);
      for (const ei of ins) {
        const e = this.edges[ei];
        let d = Math.abs(Math.atan2(e.dz, e.dx) - ref) % Math.PI;
        d = Math.min(d, Math.PI - d);
        e.signal = si; e.group = d < Math.PI / 4 ? 0 : 1;
        // stop line: back off by the half-width of the widest crossing road
        let half = 0;
        for (const n of [e.b]) for (const oj of [...(this.nodeOut.get(n) || []), ...(this.nodeIn.get(n) || [])]) {
          const o = this.edges[oj];
          if (o.road === e.road) continue;
          half = Math.max(half, (o.road.ln * LANE_W) / 2);
        }
        e.stopAt = Math.max(0.5, e.len - Math.max(4, half + 2.5));
      }
      this.signals.push(ctl); si++;
    }
  }

  pointOn(e: Edge, s: number, lat = 0): XZ {
    const t = s / e.len;
    return [e.ax + (e.bx - e.ax) * t + e.lx * lat, e.az + (e.bz - e.az) * t + e.lz * lat];
  }

  nearestEdge(x: number, z: number, filter: (e: Edge) => boolean = () => true) {
    let best: Edge | null = null, bd = Infinity, bs = 0;
    for (const e of this.edges) {
      if (!filter(e)) continue;
      const px = x - e.ax, pz = z - e.az;
      const s = Math.max(0, Math.min(e.len, px * e.dx + pz * e.dz));
      const qx = e.ax + e.dx * s - x, qz = e.az + e.dz * s - z;
      const d = qx * qx + qz * qz;
      if (d < bd) { bd = d; best = e; bs = s; }
    }
    return best ? { e: best, s: bs, d: Math.sqrt(bd) } : null;
  }

  /** Dijkstra from a node to a node. Emergency units may use contra-flow (illegal) edges at a high cost. */
  route(fromNode: number, toNode: number, avoid?: (e: Edge) => boolean, contraFlow = false): number[] | null {
    if (fromNode === toNode) return [];
    const dist = new Map<number, number>(); const prev = new Map<number, number>();
    const heap: [number, number][] = [];
    const push = (d: number, n: number) => {
      heap.push([d, n]); let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0]; const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last; let i = 0;
        for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; }
      }
      return top;
    };
    dist.set(fromNode, 0); push(0, fromNode);
    while (heap.length) {
      const [d, n] = pop();
      if (n === toNode) break;
      if (d > (dist.get(n) ?? Infinity)) continue;
      for (const ei of this.nodeOut.get(n) || []) {
        const e = this.edges[ei];
        if ((e.closed && !contraFlow) || (avoid && avoid(e))) continue; // responders may enter closures
        if (e.illegal && !contraFlow) continue;
        const nd = d + e.len * (e.illegal ? 25 : 1);
        if (nd < (dist.get(e.b) ?? Infinity)) { dist.set(e.b, nd); prev.set(e.b, ei); push(nd, e.b); }
      }
    }
    if (!prev.has(toNode)) return null;
    const path: number[] = [];
    let n = toNode;
    while (n !== fromNode) { const ei = prev.get(n)!; path.unshift(ei); n = this.edges[ei].a; }
    return path;
  }
}
