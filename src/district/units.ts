import * as THREE from 'three';
import { unitModel, UnitKind, UnitModel, tickBeacons } from './cars';

export interface Path { pts: THREE.Vector2[]; cum: number[]; len: number }

/** Polyline with rounded corners (radius r), sampled about every metre. */
export function makePath(raw: [number, number][], r = 7): Path {
  const P = raw.map(([x, z]) => new THREE.Vector2(x, z));
  const out: THREE.Vector2[] = [P[0].clone()];
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1], b = P[i], c = P[i + 1];
    const d1 = b.distanceTo(a), d2 = b.distanceTo(c);
    const rr = Math.min(r, d1 / 2, d2 / 2);
    const A = b.clone().add(a.clone().sub(b).normalize().multiplyScalar(rr));
    const C = b.clone().add(c.clone().sub(b).normalize().multiplyScalar(rr));
    out.push(A);
    for (let k = 1; k < 10; k++) { const t = k / 10; const u = 1 - t; out.push(new THREE.Vector2(u * u * A.x + 2 * u * t * b.x + t * t * C.x, u * u * A.y + 2 * u * t * b.y + t * t * C.y)); }
    out.push(C);
  }
  out.push(P[P.length - 1].clone());
  // resample
  const cum = [0];
  for (let i = 1; i < out.length; i++) cum.push(cum[i - 1] + out[i].distanceTo(out[i - 1]));
  return { pts: out, cum, len: cum[cum.length - 1] };
}

export function samplePath(p: Path, s: number) {
  s = Math.max(0, Math.min(p.len, s));
  let lo = 0, hi = p.cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.cum[m] <= s) lo = m; else hi = m; }
  const seg = p.cum[hi] - p.cum[lo] || 1; const t = (s - p.cum[lo]) / seg;
  const a = p.pts[lo], b = p.pts[hi];
  return { x: a.x + (b.x - a.x) * t, z: a.y + (b.y - a.y) * t, yaw: Math.atan2(-(b.y - a.y), b.x - a.x) };
}

export type UnitStatus = 'standby' | 'enroute' | 'onscene' | 'returning' | 'done';
export class Unit {
  model: UnitModel;
  path: Path | null = null;
  s = 0; v = 0; vMax = 15;
  status: UnitStatus = 'standby';
  sirens = false;
  onArrive: (() => void) | null = null;
  visible = false;
  constructor(public id: string, public kind: UnitKind, public callsign: string, public org: string, parent: THREE.Object3D) {
    this.model = unitModel(kind);
    this.model.group.visible = false;
    parent.add(this.model.group);
  }
  get pos() { return this.model.group.position; }
  /** Seconds to arrival at current pace. */
  eta() { return this.path ? Math.max(0, (this.path.len - this.s) / Math.max(this.vMax * 0.8, 1)) : 0; }

  go(raw: [number, number][], status: UnitStatus, sirens: boolean, onArrive?: () => void, vMax = 15) {
    this.path = makePath(raw); this.s = 0; this.v = Math.max(this.v, 4); this.status = status; this.sirens = sirens; this.vMax = vMax;
    this.onArrive = onArrive ?? null; this.visible = true; this.model.group.visible = true;
    const p = samplePath(this.path, 0); this.pos.set(p.x, 0, p.z); this.model.group.rotation.y = p.yaw;
  }
  park(x: number, z: number, yaw: number) { this.path = null; this.pos.set(x, 0, z); this.model.group.rotation.y = yaw; this.visible = true; this.model.group.visible = true; }
  hide() { this.visible = false; this.model.group.visible = false; this.path = null; this.status = 'done'; this.sirens = false; }

  update(dt: number, t: number) {
    tickBeacons(this.model, t, this.sirens);
    if (!this.path) return;
    const rem = this.path.len - this.s;
    const target = Math.min(this.vMax, Math.sqrt(Math.max(0, 2 * 3.0 * (rem - 0.5))) + 0.5);
    this.v += Math.sign(target - this.v) * Math.min(Math.abs(target - this.v), (target > this.v ? 4 : 7) * dt);
    this.s = Math.min(this.path.len, this.s + this.v * dt);
    const p = samplePath(this.path, this.s);
    const ahead = samplePath(this.path, this.s + 2.5);
    this.pos.set(p.x, 0, p.z);
    // smooth yaw
    const want = Math.atan2(-(ahead.z - p.z), ahead.x - p.x);
    let cur = this.model.group.rotation.y; let d = want - cur; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    if (this.s < this.path.len - 0.6) this.model.group.rotation.y = cur + d * Math.min(1, dt * 8);
    if (this.s >= this.path.len - 0.05) {
      this.v = 0; this.path = null;
      const cb = this.onArrive; this.onArrive = null; cb?.();
    }
  }
}
