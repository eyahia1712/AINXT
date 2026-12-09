/** Small district layout: two east–west roads, two north–south avenues, four signalised junctions.
 *  Units are metres. +x = east, -z = north. Malaysia drives on the left. */

export const EXT = { x0: -112, x1: 112, z0: -100, z1: 92 };
export const WALK = 4.5;          // sidewalk width
export const XWALK = 4.2;         // zebra crossing depth
export const STOP_GAP = 5.2;      // junction edge -> stop line

export type Axis = 'x' | 'z';
export interface Cross { at: number; half: number; jid: string }
export interface Road {
  id: string; name: string; axis: Axis; c: number; lanes: number; lw: number; med: number;
  from: number; to: number; half: number; cross: Cross[]; limit: number;
}

const mk = (r: Omit<Road, 'half'>): Road => ({ ...r, half: r.med / 2 + r.lanes * r.lw });

export const ROADS: Road[] = [
  mk({ id: 'ampang', name: 'Jalan Ampang', axis: 'x', c: 0, lanes: 3, lw: 3.4, med: 2.4, from: EXT.x0, to: EXT.x1, limit: 50,
    cross: [{ at: -48, half: 6.6, jid: 'JCT-01' }, { at: 48, half: 6.6, jid: 'JCT-03' }] }),
  mk({ id: 'pinang', name: 'Jalan Pinang', axis: 'x', c: -62, lanes: 2, lw: 3.3, med: 0, from: EXT.x0, to: EXT.x1, limit: 40,
    cross: [{ at: -48, half: 6.6, jid: 'JCT-02' }, { at: 48, half: 6.6, jid: 'JCT-04' }] }),
  mk({ id: 'ramlee', name: 'Jalan P. Ramlee', axis: 'z', c: -48, lanes: 2, lw: 3.3, med: 0, from: EXT.z0, to: EXT.z1, limit: 40,
    cross: [{ at: -62, half: 6.6, jid: 'JCT-02' }, { at: 0, half: 11.4, jid: 'JCT-01' }] }),
  mk({ id: 'sultan', name: 'Jalan Sultan Ismail', axis: 'z', c: 48, lanes: 2, lw: 3.3, med: 0, from: EXT.z0, to: EXT.z1, limit: 40,
    cross: [{ at: -62, half: 6.6, jid: 'JCT-04' }, { at: 0, half: 11.4, jid: 'JCT-03' }] }),
];
export const road = (id: string) => ROADS.find(r => r.id === id)!;

export interface JunctionDef { id: string; name: string; x: number; z: number; hx: number; hz: number; offset: number }
export const JUNCTIONS: JunctionDef[] = [
  { id: 'JCT-01', name: 'Jalan Ampang × Jalan P. Ramlee', x: -48, z: 0, hx: 6.6, hz: 11.4, offset: 0 },
  { id: 'JCT-02', name: 'Jalan P. Ramlee × Jalan Pinang', x: -48, z: -62, hx: 6.6, hz: 6.6, offset: 9 },
  { id: 'JCT-03', name: 'Jalan Ampang × Jalan Sultan Ismail', x: 48, z: 0, hx: 6.6, hz: 11.4, offset: 5 },
  { id: 'JCT-04', name: 'Jalan Sultan Ismail × Jalan Pinang', x: 48, z: -62, hx: 6.6, hz: 6.6, offset: 14 },
];
export const junction = (id: string) => JUNCTIONS.find(j => j.id === id)!;

export interface Lane {
  id: string; road: Road; dir: 1 | -1; idx: number; c: number; from: number; len: number;
  stops: { s: number; jid: string }[];
}

/** Lane centre across-offset. idx 0 = inner (next to median / centre line). */
export function laneOffset(r: Road, dir: 1 | -1, idx: number) {
  const off = r.med / 2 + r.lw * (idx + 0.5);
  const side = r.axis === 'x' ? -dir : dir;      // left-hand traffic
  return r.c + side * off;
}

export const LANES: Lane[] = [];
for (const r of ROADS) for (const dir of [1, -1] as const) for (let i = 0; i < r.lanes; i++) {
  const from = dir === 1 ? r.from - 4 : r.to + 4;
  const len = r.to - r.from + 8;
  const stops = r.cross.map(x => ({ s: (x.at - dir * (x.half + STOP_GAP)) * dir - from * dir, jid: x.jid }))
    .filter(s => s.s > 0).sort((a, b) => a.s - b.s);
  LANES.push({ id: `${r.id}:${dir > 0 ? 'p' : 'n'}${i}`, road: r, dir, idx: i, c: laneOffset(r, dir, i), from, len, stops });
}
export const lane = (rid: string, dir: 1 | -1, idx: number) => LANES.find(l => l.road.id === rid && l.dir === dir && l.idx === idx)!;

/** World xz of a point s metres along a lane, with optional lateral c override. */
export function lanePos(l: Lane, s: number, c = l.c): [number, number] {
  const a = l.from + l.dir * s;
  return l.road.axis === 'x' ? [a, c] : [c, a];
}
export function laneHeading(l: Lane) {   // rotation.y so that local +x points along travel
  if (l.road.axis === 'x') return l.dir > 0 ? 0 : Math.PI;
  return l.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
}
export function sAt(l: Lane, a: number) { return (a - l.from) * l.dir; }

/** City blocks between the roads (sidewalk outer edges). */
export interface Block { id: string; x0: number; x1: number; z0: number; z1: number; r: [number, number, number, number] }
const XB = [[EXT.x0, -54.6], [-41.4, 41.4], [54.6, EXT.x1]];
const ZB = [[EXT.z0, -68.6], [-55.4, -11.4], [11.4, EXT.z1]];
export const BLOCKS: Block[] = [];
['N', 'M', 'S'].forEach((zn, zi) => ['W', 'C', 'E'].forEach((xn, xi) => {
  const [x0, x1] = XB[xi], [z0, z1] = ZB[zi];
  const R = 5.5, O = 6;  // inner corner radius, outer (plinth) corner radius
  // corners order: (x0,z0) (x1,z0) (x1,z1) (x0,z1)
  const outerX0 = xi === 0, outerX1 = xi === 2, outerZ0 = zi === 0, outerZ1 = zi === 2;
  const c = (ox: boolean, oz: boolean) => ox && oz ? O : ox || oz ? 0 : R;
  BLOCKS.push({ id: zn + xn, x0, x1, z0, z1, r: [c(outerX0, outerZ0), c(outerX1, outerZ0), c(outerX1, outerZ1), c(outerX0, outerZ1)] });
}));
export const block = (id: string) => BLOCKS.find(b => b.id === id)!;

export const HOSPITAL_DOOR: [number, number] = [-14, 15.5];

/** Zebra crossings: one on each arm of each junction. People cross road `road` (walking along its cross-axis). */
export interface Zebra { id: string; road: Road; jid: string; sg: 1 | -1; a0: number; a1: number; aC: number; b0: number; b1: number }
export const ZEBRAS: Zebra[] = [];
for (const r of ROADS) for (const x of r.cross) for (const sg of [-1, 1] as const) {
  const a0 = x.at + sg * (x.half + 0.6), a1 = x.at + sg * (x.half + 0.6 + XWALK);
  ZEBRAS.push({ id: `${x.jid}:${r.id}:${sg > 0 ? 'p' : 'n'}`, road: r, jid: x.jid, sg, a0: Math.min(a0, a1), a1: Math.max(a0, a1), aC: (a0 + a1) / 2, b0: r.c - r.half - 1.6, b1: r.c + r.half + 1.6 });
}
