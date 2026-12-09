export type XZ = [number, number];
export interface Road { id: number; n: string; h: string; ow: number; ln: number; ms: number; lay: number; tun: number; br: number; nd: number[] }
export interface Walk { h: string; lay: number; br: number; nd: number[] }
export interface Building { id: number; n: string; h: number; mh: number; k: number; use: string; lv: number; p: XZ[] }
export interface Part { id: number; n: string; h: number; mh: number; m: string; p: XZ[] }
export interface Area { k: 'park' | 'grass' | 'water'; n: string; p: XZ[] }
export interface Rail { n: string; k: string; lay: number; p: XZ[] }
export interface Station { k: 'station' | 'entrance'; n: string; ref: string; line: string; p: XZ }
export interface MapData {
  attribution: string;
  roadNodes: XZ[]; roads: Road[]; walkNodes: XZ[]; walks: Walk[];
  buildings: Building[]; towerParts: Part[]; areas: Area[]; rail: Rail[]; stations: Station[];
  roadElev: Float32Array; walkElev: Float32Array;
}

export const LANE_W = 3.3;
export const MAJOR = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link']);
export const MINOR = new Set(['tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street']);
export const roadWidth = (r: Road) => r.ln * LANE_W;

/**
 * The KLCC model: one square block of the city centred on the Petronas Twin Towers,
 * bounded by Jalan Ampang (N), Jalan P. Ramlee (W), Persiaran Petronas (E) and KLCC Park (S).
 * Everything outside is cut away, like a city-planning diorama.
 */
export const EXTENT = { minX: -260, maxX: 260, minZ: -235, maxZ: 285 };

function elevations(nodeCount: number, ways: { br: number; tun?: number; lay: number; nd: number[] }[], bridgeH: number, tunnelH: number) {
  const elev = new Float32Array(nodeCount);
  const ground = new Uint8Array(nodeCount); // used by a non-bridge, non-tunnel way
  for (const w of ways) if (!w.br && !w.tun) for (const n of w.nd) ground[n] = 1;
  for (const w of ways) {
    if (!w.br && !w.tun) continue;
    const h = w.br ? bridgeH * Math.max(1, w.lay) : tunnelH;
    for (let i = 0; i < w.nd.length; i++) {
      const n = w.nd[i];
      const end = i === 0 || i === w.nd.length - 1;
      if (ground[n] && end) continue;
      if (ground[n]) continue;
      elev[n] = h;
    }
  }
  return elev;
}

// ------------------------------------------------------------------ clipping to the model
const inBox = (x: number, z: number) => x >= EXTENT.minX && x <= EXTENT.maxX && z >= EXTENT.minZ && z <= EXTENT.maxZ;

/** Liang–Barsky: the part of segment a→b inside the box, as [t0, t1] or null. */
function clipSeg(a: XZ, b: XZ): [number, number] | null {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const p = [-dx, dx, -dz, dz], q = [a[0] - EXTENT.minX, EXTENT.maxX - a[0], a[1] - EXTENT.minZ, EXTENT.maxZ - a[1]];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [t0, t1];
}

/** Clip node-indexed polylines; boundary crossings get new nodes. */
function clipWays<T extends { nd: number[] }>(nodes: XZ[], ways: T[]): T[] {
  const out: T[] = [];
  for (const w of ways) {
    let cur: number[] = [];
    const flush = () => { if (cur.length >= 2) out.push({ ...w, nd: cur }); cur = []; };
    for (let i = 0; i < w.nd.length - 1; i++) {
      const a = nodes[w.nd[i]], b = nodes[w.nd[i + 1]];
      const c = clipSeg(a, b);
      if (!c) { flush(); continue; }
      const [t0, t1] = c;
      const at = (t: number): XZ => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const ia = t0 > 1e-6 ? (nodes.push(at(t0)), nodes.length - 1) : w.nd[i];
      const ib = t1 < 1 - 1e-6 ? (nodes.push(at(t1)), nodes.length - 1) : w.nd[i + 1];
      if (!cur.length || cur[cur.length - 1] !== ia) { flush(); cur.push(ia); }
      cur.push(ib);
      if (t1 < 1 - 1e-6) flush();
    }
    flush();
  }
  return out;
}

/** Sutherland–Hodgman clip of a polygon to the box. */
function clipPoly(p: XZ[]): XZ[] {
  let poly = p.slice();
  if (poly.length > 1 && poly[0][0] === poly[poly.length - 1][0] && poly[0][1] === poly[poly.length - 1][1]) poly.pop();
  const planes: [(q: XZ) => boolean, (a: XZ, b: XZ) => XZ][] = [
    [(q) => q[0] >= EXTENT.minX, (a, b) => { const t = (EXTENT.minX - a[0]) / (b[0] - a[0]); return [EXTENT.minX, a[1] + (b[1] - a[1]) * t]; }],
    [(q) => q[0] <= EXTENT.maxX, (a, b) => { const t = (EXTENT.maxX - a[0]) / (b[0] - a[0]); return [EXTENT.maxX, a[1] + (b[1] - a[1]) * t]; }],
    [(q) => q[1] >= EXTENT.minZ, (a, b) => { const t = (EXTENT.minZ - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, EXTENT.minZ]; }],
    [(q) => q[1] <= EXTENT.maxZ, (a, b) => { const t = (EXTENT.maxZ - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, EXTENT.maxZ]; }],
  ];
  for (const [inside, cut] of planes) {
    const res: XZ[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ia = inside(a), ib = inside(b);
      if (ia) res.push(a);
      if (ia !== ib) res.push(cut(a, b));
    }
    poly = res;
    if (poly.length < 3) return [];
  }
  poly.push(poly[0]);
  return poly;
}

function clipToModel(d: MapData) {
  // only real streets: unnamed service driveways and car-park aisles are clutter at this scale
  d.roads = clipWays(d.roadNodes, d.roads.filter((r) => r.h !== 'service' || !!r.n || r.tun));
  d.walks = clipWays(d.walkNodes, d.walks);
  d.buildings = d.buildings.map((b) => ({ ...b, p: clipPoly(b.p) })).filter((b) => b.p.length >= 4 && Math.abs(polyArea(b.p)) > 12);
  d.areas = d.areas.map((a) => ({ ...a, p: clipPoly(a.p) })).filter((a) => a.p.length >= 4);
  const rail: Rail[] = [];
  for (const r of d.rail) {
    let cur: XZ[] = [];
    for (let i = 0; i < r.p.length - 1; i++) {
      const a = r.p[i], b = r.p[i + 1], c = clipSeg(a, b);
      if (!c) { if (cur.length > 1) rail.push({ ...r, p: cur }); cur = []; continue; }
      const A: XZ = [a[0] + (b[0] - a[0]) * c[0], a[1] + (b[1] - a[1]) * c[0]], B: XZ = [a[0] + (b[0] - a[0]) * c[1], a[1] + (b[1] - a[1]) * c[1]];
      if (!cur.length) cur.push(A);
      cur.push(B);
      if (c[1] < 1) { rail.push({ ...r, p: cur }); cur = []; }
    }
    if (cur.length > 1) rail.push({ ...r, p: cur });
  }
  d.rail = rail;
  d.stations = d.stations.filter((s) => inBox(s.p[0], s.p[1]));
}

export async function loadMap(url: string): Promise<MapData> {
  const res = await fetch(url);
  const d = await res.json();
  clipToModel(d);
  d.roadElev = elevations(d.roadNodes.length, d.roads, 6.5, -9);
  d.walkElev = elevations(d.walkNodes.length, d.walks, 6.0, 0);
  return d as MapData;
}

export function pointInPoly(x: number, z: number, p: XZ[]) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function polyArea(p: XZ[]) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
  return a / 2;
}

export function centroid(p: XZ[]): XZ {
  let x = 0, z = 0;
  for (const q of p) { x += q[0]; z += q[1]; }
  return [x / p.length, z / p.length];
}

/** Coarse occupancy grid of building footprints (for tree / prop placement). */
export class Occupancy {
  cell = 2; w: number; h: number; ox: number; oz: number; g: Uint8Array;
  constructor(public ext = EXTENT) {
    this.ox = ext.minX; this.oz = ext.minZ;
    this.w = Math.ceil((ext.maxX - ext.minX) / this.cell); this.h = Math.ceil((ext.maxZ - ext.minZ) / this.cell);
    this.g = new Uint8Array(this.w * this.h);
  }
  fillPoly(p: XZ[], v = 1) {
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    for (const q of p) { minx = Math.min(minx, q[0]); maxx = Math.max(maxx, q[0]); minz = Math.min(minz, q[1]); maxz = Math.max(maxz, q[1]); }
    for (let z = minz; z <= maxz; z += this.cell) for (let x = minx; x <= maxx; x += this.cell) {
      if (pointInPoly(x, z, p)) this.set(x, z, v);
    }
  }
  fillDisc(x: number, z: number, r: number, v = 1) {
    for (let dz = -r; dz <= r; dz += this.cell) for (let dx = -r; dx <= r; dx += this.cell) if (dx * dx + dz * dz <= r * r) this.set(x + dx, z + dz, v);
  }
  set(x: number, z: number, v: number) {
    const i = Math.floor((x - this.ox) / this.cell), j = Math.floor((z - this.oz) / this.cell);
    if (i >= 0 && j >= 0 && i < this.w && j < this.h) this.g[j * this.w + i] |= v;
  }
  get(x: number, z: number) {
    const i = Math.floor((x - this.ox) / this.cell), j = Math.floor((z - this.oz) / this.cell);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return 255;
    return this.g[j * this.w + i];
  }
}
