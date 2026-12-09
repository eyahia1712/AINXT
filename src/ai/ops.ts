import * as THREE from 'three';
import { Traffic, Vehicle, Obstacle } from '../sim/traffic';
import { RoadGraph, Edge, signalState } from '../sim/graph';
import { Pedestrians, Ped } from '../sim/peds';
import { Cameras, Cam } from './cameras';
import { Marker, Broadcast, FiveG, Heatmap, routeRibbon, cone, barrierSet, SEV_COL, Sev } from './fx';
import { VMS, drawVMS } from '../world/street';
import { LANE_W, XZ } from '../world/data';

export type IncType = 'speeding' | 'wrongway' | 'noentry' | 'stalled' | 'obstruction' | 'redlight' | 'dropoff' | 'stale';
export const INC_META: Record<IncType, { title: string; sev: Sev; short: string }> = {
  speeding: { title: 'Excessive speed', sev: 'high', short: 'SPEEDING' },
  wrongway: { title: 'Wrong-way driver', sev: 'critical', short: 'WRONG-WAY' },
  noentry: { title: 'Vehicle in pedestrian zone', sev: 'critical', short: 'NO-ENTRY' },
  stalled: { title: 'Stalled vehicle · lane blocked', sev: 'high', short: 'LANE BLOCKED' },
  obstruction: { title: 'Road obstruction · fallen hoarding', sev: 'high', short: 'OBSTRUCTION' },
  redlight: { title: 'Stopped vehicles at signal', sev: 'info', short: 'RED-LIGHT QUEUE' },
  dropoff: { title: 'Taxi stopped at kerb', sev: 'info', short: 'DROP-OFF' },
  stale: { title: 'Camera heartbeat lost', sev: 'medium', short: 'CAMERA STALE' },
};

export interface Check { label: string; value: string; ok: boolean | null; at: number; guard?: boolean }
export interface Comms { t: number; from: string; to: string; text: string; kind: 'sys' | 'unit' | 'ops' | 'net' }
export interface PhoneMsg { t: number; inc: string; title: string; body: string; plate: string; evidence: string | null; acked: boolean; sev: Sev }
export type Status = 'detected' | 'analysing' | 'alert' | 'confirmed' | 'dispatched' | 'onscene' | 'resolved' | 'dismissed' | 'suppressed';

export interface Unit {
  id: string; callsign: string; org: string; kind: 'patrol' | 'marshal' | 'tow' | 'security';
  vehicle?: Vehicle; peds?: Ped[]; base: THREE.Vector3; status: 'available' | 'enroute' | 'onscene' | 'returning';
  inc: string | null; eta: number; dist: number; phone: PhoneMsg[]; target?: { e: Edge; s: number } | THREE.Vector3; onArrive?: () => void;
}

export interface Incident {
  id: string; type: IncType; sev: Sev; title: string; status: Status; t0: number;
  times: Partial<Record<'sense' | 'understand' | 'alert' | 'confirm' | 'dispatch' | 'onscene' | 'resolved', number>>;
  cam: Cam | null; vehicle: Vehicle | null; obstacle: Obstacle | null; plate: string; plateConf: number; kmh: number; limit: number;
  road: string; pos: THREE.Vector3; risk: number; checks: Check[]; evidence: string | null; trust: 'verified' | 'unverified';
  units: Unit[]; comms: Comms[]; marker: Marker | null; autoAt: number | null; pedsNear: number; queue: number;
  report: string | null; props: THREE.Object3D[]; cleanup: (() => void)[]; pendingChecks: Check[]; resolveAt: number | null; extra: Record<string, unknown>;
}

export interface OpsHooks {
  snapshot: (cam: Cam, v: Vehicle | null, at: THREE.Vector3, done: (url: string) => void) => void;
  onIncident: (i: Incident) => void;
  onUpdate: (i: Incident) => void;
  onPhone: (u: Unit, m: PhoneMsg) => void;
  chime: (sev: Sev) => void;
}

const fmtT = (s: number) => {
  const d = new Date(Date.now() - (performance.now() / 1000 - s) * 1000);
  return d.toLocaleTimeString('en-GB', { hour12: false, timeZone: 'Asia/Kuala_Lumpur' });
};

export class Ops {
  incidents: Incident[] = [];
  units: Unit[] = [];
  time = 0;
  seq = 1041;
  autoConfirm = true;
  autoDelay = 4;
  suppressedCount = 0;
  stats = { detections: 0, alerts: 0, resolved: 0, dismissed: 0, msToAlert: [] as number[], secToDispatch: [] as number[], secToClear: [] as number[], co2kg: 0 };
  broadcasts: Broadcast[] = [];
  group = new THREE.Group();
  private stopSince = new Map<number, number>();
  private suppressedFor = new Set<number>();
  private tick = 0;
  private timers: { at: number; fn: () => void }[] = [];
  /** Run fn after `sec` seconds of simulation time. */
  later(sec: number, fn: () => void) { this.timers.push({ at: this.time + sec, fn }); }
  dropoffIds = new Set<number>();
  redlightWatch: { ctl: number; until: number; cam: Cam; done: boolean } | null = null;

  constructor(
    public graph: RoadGraph, public traffic: Traffic, public peds: Pedestrians, public cams: Cameras,
    public fiveg: FiveG, public heat: Heatmap, public vms: VMS[], public hooks: OpsHooks,
  ) {
    traffic.isProtected = (x, z) => this.incidents.some((i) => this.active(i) && Math.hypot(i.pos.x - x, i.pos.z - z) < 160);
  }

  active(i: Incident) { return !['resolved', 'dismissed', 'suppressed'].includes(i.status); }
  now() { return this.time; }
  clock(t = this.time) { return fmtT(t); }

  // ---------------------------------------------------------------- units
  setupUnits(security: XZ) {
    const bases: { id: string; callsign: string; org: string; kind: Unit['kind']; near: XZ; road?: RegExp }[] = [
      { id: 'PDRM-T1', callsign: 'Trafik 1', org: 'PDRM Traffic (IPD Dang Wangi)', kind: 'patrol', near: [-230, -145], road: /Jalan Ampang/ },
      { id: 'PDRM-T2', callsign: 'Trafik 2', org: 'PDRM Traffic (IPD Dang Wangi)', kind: 'patrol', near: [175, -50], road: /Persiaran Petronas/ },
      { id: 'DBKL-M1', callsign: 'Marshal 1', org: 'DBKL Traffic Marshal', kind: 'marshal', near: [-130, 60], road: /Jalan P\. Ramlee/ },
      { id: 'DBKL-M2', callsign: 'Marshal 2', org: 'DBKL Traffic Marshal', kind: 'marshal', near: [100, -80], road: /Persiaran Petronas/ },
      { id: 'TOW-07', callsign: 'Tow 7', org: 'DBKL panel tow', kind: 'tow', near: [-200, 210], road: /Jalan Pinang|Jalan P\. Ramlee/ },
    ];
    for (const b of bases) {
      const v = this.traffic.takeReserved(b.kind === 'patrol' ? 'patrol' : b.kind === 'tow' ? 'tow' : 'marshal');
      if (!v) continue;
      const hit = this.graph.nearestEdge(b.near[0], b.near[1], (e) => !e.illegal && e.len > 10 && !e.tunnel && (!b.road || b.road.test(e.name)) && e.ya === 0);
      if (!hit) continue;
      this.traffic.setOn(v, hit.e, Math.min(hit.e.len - 2, Math.max(2, hit.s)), 0);
      v.mode = 'parked'; v.v = 0; v.scripted = true; v.hidden = false; v.kerb = 2.8; this.traffic.snap(v);
      if (b.kind === 'patrol') this.traffic.setPlate(v, b.id.replace('-', ' '));
      if (b.kind === 'marshal') this.traffic.setPlate(v, b.id.replace('-', ' '));
      const u: Unit = { id: b.id, callsign: b.callsign, org: b.org, kind: b.kind, vehicle: v, base: v.pos.clone(), status: 'available', inc: null, eta: 0, dist: 0, phone: [] };
      this.units.push(u);
    }
    // KLCC Security on foot (two guards)
    const guards: Ped[] = [];
    for (let k = 0; k < 2; k++) {
      const p = this.peds.spawnResponder('security', new THREE.Vector3(security[0] + k * 2.5, 0, security[1]), k ? 'Sgt. Ravi' : 'Cpl. Aina');
      if (p) guards.push(p);
    }
    this.units.push({ id: 'KLCC-SEC', callsign: 'Security Alpha', org: 'KLCC Security (Suria)', kind: 'security', peds: guards, base: new THREE.Vector3(security[0], 0, security[1]), status: 'available', inc: null, eta: 0, dist: 0, phone: [] });
  }

  unitPos(u: Unit) { return u.vehicle ? u.vehicle.pos : u.peds && u.peds[0] ? new THREE.Vector3(u.peds[0].x, 0, u.peds[0].z) : u.base; }

  private nearestUnit(kind: Unit['kind'], at: THREE.Vector3) {
    let best: Unit | null = null, bd = Infinity;
    for (const u of this.units) {
      if (u.kind !== kind || u.status !== 'available') continue;
      const d = this.unitPos(u).distanceTo(at);
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  }

  /** Drive a unit (vehicle) to an edge position; returns path length. */
  private drive(u: Unit, e: Edge, s: number, onArrive: () => void, emergency = true) {
    const v = u.vehicle!;
    v.kerb = 0;
    if (v.edge === e && v.s > s) this.traffic.setOn(v, e, Math.max(0, s - 50), 0);
    let path: number[] | null = v.edge === e ? [] : (this.graph.route(v.edge.b, e.a, undefined, emergency) ?? this.graph.route(v.edge.b, e.a, undefined, true));
    if (path === null) { this.traffic.setOn(v, e, Math.max(0, s - 60), 0); path = []; }
    v.route = v.edge === e ? [e.i] : [v.edge.i, ...path, e.i];
    v.next = v.route.length > 1 ? this.graph.edges[v.route[1]] : null;
    v.mode = 'unit'; v.beacons = emergency; v.arrived = false; v.forceKmh = null; v.stopT = 0;
    u.target = { e, s }; u.onArrive = onArrive;
    const dist = v.edge === e ? Math.max(0, s - v.s) : (v.edge.len - v.s) + path.reduce((a, i) => a + this.graph.edges[i].len, 0) + s;
    u.dist = dist; u.eta = dist / 19;
    u.status = 'enroute';
    return dist;
  }

  private walk(u: Unit, to: THREE.Vector3, onArrive: () => void) {
    const guards = u.peds || [];
    let done = 0;
    guards.forEach((p, k) => this.peds.sendTo(p, to.clone().add(new THREE.Vector3(k * 2 - 1, 0, k * 1.5)), () => { if (++done === guards.length) onArrive(); }));
    const d = guards[0] ? Math.hypot(guards[0].x - to.x, guards[0].z - to.z) : 0;
    u.dist = d; u.eta = d / 2.6; u.status = 'enroute';
  }

  private releaseUnit(u: Unit) {
    u.status = 'returning'; u.inc = null;
    if (u.vehicle) {
      const v = u.vehicle;
      v.beacons = false; v.route = null; v.mode = 'parked'; v.kerb = 2.4;
      // drive back to base after a short pause
      this.later((4000) / 1000, () => {
        const hit = this.graph.nearestEdge(u.base.x, u.base.z, (e) => !e.illegal && !e.tunnel && e.ya === 0);
        if (!hit) { u.status = 'available'; return; }
        this.drive(u, hit.e, hit.s, () => { v.mode = 'parked'; v.beacons = false; v.kerb = 2.8; u.status = 'available'; }, false);
        u.status = 'returning';
      });
    } else if (u.peds) {
      this.walk(u, u.base, () => { u.status = 'available'; });
      u.status = 'returning';
    }
  }

  // ---------------------------------------------------------------- incidents
  private nextId() { return `INC-${++this.seq}`; }

  create(type: IncType, opts: { cam: Cam | null; vehicle?: Vehicle | null; obstacle?: Obstacle | null; pos: THREE.Vector3; kmh?: number; limit?: number; road?: string; extra?: Record<string, unknown> }): Incident {
    const meta = INC_META[type];
    const v = opts.vehicle || null;
    const i: Incident = {
      id: this.nextId(), type, sev: meta.sev, title: meta.title, status: 'detected', t0: this.time, times: { sense: this.time },
      cam: opts.cam, vehicle: v, obstacle: opts.obstacle || null, plate: v ? v.plate : '—', plateConf: v ? 0.9 + Math.random() * 0.09 : 0,
      kmh: opts.kmh ?? (v ? v.v * 3.6 : 0), limit: opts.limit ?? (v ? v.edge.limitKmh : 0), road: opts.road || (v ? v.edge.name : opts.cam?.road || ''),
      pos: opts.pos.clone(), risk: 0, checks: [], evidence: null, trust: 'verified', units: [], comms: [], marker: null, autoAt: null,
      pedsNear: 0, queue: 0, report: null, props: [], cleanup: [], pendingChecks: [], resolveAt: null, extra: opts.extra || {},
    };
    if (v) v.flagged = type !== 'redlight' && type !== 'dropoff';
    if (opts.cam && type !== 'redlight' && type !== 'dropoff') opts.cam.status = opts.cam.status === 'stale' ? 'stale' : 'alert';
    this.stats.detections++;
    // marker
    if (type !== 'redlight' && type !== 'dropoff') {
      i.marker = new Marker(SEV_COL[i.sev]);
      i.marker.group.position.copy(i.pos);
      this.group.add(i.marker.group);
    }
    // SENSE: camera → gNB → edge
    if (opts.cam) {
      const cam = opts.cam;
      const site = this.fiveg.sites[cam.gnb];
      this.comm(i, cam.id, site?.id || 'gNB', `Edge-AI event frame (class, bbox, speed, plate crop) · 1.8 KB · uplink ${cam.latencyMs.toFixed(0)} ms`, 'net');
      if (site) this.fiveg.send(cam.pos, site.pos, 2.2, () => this.fiveg.send(site.pos, site.pos.clone().add(new THREE.Vector3(0, 220, 0)), 2.5, undefined, 0));
      this.hooks.snapshot(cam, v, i.pos, (url) => {
        i.evidence = url;
        this.comm(i, cam.id, 'U-Shield MEC', 'Evidence clip (−5 s / +5 s, 1080p) uploaded on 5G uplink · 6.4 MB · 0.9 s', 'net');
        this.hooks.onUpdate(i);
      });
    }
    this.buildChecks(i);
    this.incidents.unshift(i);
    this.hooks.onIncident(i);
    return i;
  }

  comm(i: Incident, from: string, to: string, text: string, kind: Comms['kind'] = 'sys') {
    i.comms.push({ t: this.time, from, to, text, kind });
  }

  private buildChecks(i: Incident) {
    const v = i.vehicle;
    const c: Check[] = [];
    const t = this.time;
    const add = (label: string, value: string, ok: boolean | null, delay: number, guard = false) => c.push({ label, value, ok, at: t + delay, guard });
    const pedsNear = this.peds.near(i.pos.x, i.pos.z, 45).length;
    i.pedsNear = pedsNear;
    const queue = this.traffic.near(i.pos.x, i.pos.z, 160).filter((x) => x.v < 1.5 && !x.hidden).length;
    i.queue = queue;
    switch (i.type) {
      case 'speeding':
        add('Speed (vision + radar fusion)', `${i.kmh.toFixed(0)} km/h · limit ${i.limit}`, true, 0.35);
        add('Sustained over threshold', '> 1.0 s across 9 frames', true, 0.6);
        add('Plate OCR', `${i.plate} · ${(i.plateConf * 100).toFixed(1)}%`, true, 0.85);
        add('Emergency-vehicle exemption', 'Not an emergency vehicle', true, 1.05, true);
        add('Vulnerable road users nearby', `${pedsNear} pedestrians within 45 m`, pedsNear > 0 ? true : null, 1.25);
        break;
      case 'wrongway':
        add('Heading vs. legal flow', `180° against one-way · ${i.road}`, true, 0.3);
        add('Travelled against flow', '> 25 m (not a short reverse)', true, 0.55, true);
        add('Plate OCR', `${i.plate} · ${(i.plateConf * 100).toFixed(1)}%`, true, 0.8);
        add('Oncoming vehicles in path', `${this.traffic.near(i.pos.x, i.pos.z, 120).length - 1} within 120 m`, true, 1.0);
        break;
      case 'noentry':
        add('Zone rule', 'Pedestrian-only plaza · vehicles prohibited', true, 0.3);
        add('Object class', `${v?.spec.label || 'Vehicle'} · 0.97`, true, 0.55);
        add('Authorised service vehicle?', 'Not on KLCC permit list', true, 0.8, true);
        add('Pedestrians in path', `${pedsNear} within 45 m`, true, 1.0);
        break;
      case 'stalled':
        add('Stationary in live lane', `${((this.time - (this.stopSince.get(v?.id ?? -1) ?? this.time)) || 6).toFixed(0)} s · hazard lights on`, true, 0.3);
        add('Signal phase (DBKL ATCS feed)', 'GREEN for this approach', true, 0.55, true);
        add('Permitted stopping / loading bay?', 'No · live traffic lane', true, 0.8, true);
        add('Adjacent lanes flowing', 'Yes · not a congestion queue', true, 1.0, true);
        add('Queue building behind', `${queue} vehicles slowed within 160 m`, true, 1.2);
        break;
      case 'obstruction':
        add('Object class', 'Fallen hoarding / barriers across lanes', true, 0.3);
        add('Lanes blocked', 'All lanes · this direction', true, 0.55);
        add('Persistent > 5 s (not debris in transit)', 'Yes', true, 0.8, true);
        add('Queue spillback forecast', 'Reaches upstream junction in ~3 min', true, 1.05);
        break;
      case 'redlight':
        add('Stationary vehicles at stop line', `${Number(i.extra.count || 4)} vehicles · 6+ s`, null, 0.3);
        add('Signal phase (DBKL ATCS feed)', 'RED for this approach', false, 0.6, true);
        add('Decision', 'Normal red-light queue → no alert', false, 0.9, true);
        break;
      case 'dropoff':
        add('Stationary at kerb', 'Taxi · hazard lights · 20 s', null, 0.3);
        add('Zone rule', 'Designated drop-off bay (max 3 min)', false, 0.6, true);
        add('Decision', 'Permitted stop → no alert, keep watching', false, 0.9, true);
        break;
      case 'stale':
        add('Heartbeat', `${i.cam?.id} last frame > 10 s ago`, true, 0.3);
        add('Trust status', 'Detections from this camera → UNVERIFIED', null, 0.55, true);
        add('Neighbour camera re-tasked', 'Nearest PTZ covering approach', true, 0.8);
        add('Maintenance ticket', 'Raised to DBKL CCTV O&M + U Mobile NOC', true, 1.0);
        break;
    }
    i.pendingChecks = c;
    // risk score
    const base: Record<IncType, number> = { speeding: 48, wrongway: 86, noentry: 82, stalled: 56, obstruction: 62, redlight: 4, dropoff: 6, stale: 35 };
    let r = base[i.type];
    if (i.type === 'speeding') r += Math.min(30, (i.kmh - i.limit) * 0.45);
    r += Math.min(12, pedsNear * 0.8) + Math.min(10, queue * 0.6);
    i.risk = Math.min(99, Math.round(r));
  }

  confirm(i: Incident, by = 'Operator') {
    if (i.status !== 'alert') return;
    i.status = 'confirmed'; i.times.confirm = this.time; i.autoAt = null;
    this.comm(i, by, 'U-Shield', by === 'Operator' ? 'Alert confirmed by KLCCC operator' : `Auto-confirmed after ${this.autoDelay}s (operator-in-the-loop timer)`, 'ops');
    this.act(i);
    this.hooks.onUpdate(i);
  }

  dismiss(i: Incident) {
    if (!this.active(i)) return;
    i.status = 'dismissed'; i.autoAt = null;
    this.stats.dismissed++;
    this.comm(i, 'Operator', 'U-Shield', 'Dismissed as false positive · sample saved for re-training', 'ops');
    this.teardown(i);
    this.hooks.onUpdate(i);
  }

  private notify(u: Unit, i: Incident, body: string) {
    const msg: PhoneMsg = { t: this.time, inc: i.id, title: `${INC_META[i.type].short} · ${i.road || 'KLCC'}`, body, plate: i.plate, evidence: i.evidence, acked: false, sev: i.sev };
    u.phone.unshift(msg);
    this.comm(i, 'U-Shield', u.callsign, body, 'sys');
    this.hooks.onPhone(u, msg);
    this.later((1400 + Math.random() * 800) / 1000, () => {
      msg.acked = true;
      this.comm(i, u.callsign, 'U-Shield', `Acknowledged · en route · ETA ${Math.max(10, Math.round(u.eta))} s`, 'unit');
      this.hooks.onUpdate(i);
    });
    const p = this.unitPos(u);
    const site = this.fiveg.sites[this.fiveg.nearest(p)];
    if (site) this.fiveg.send(site.pos.clone().add(new THREE.Vector3(0, 220, 0)), site.pos, 2.5, () => this.fiveg.send(site.pos, p.clone().setY(3), 2.2), 0);
  }

  private setVMS(i: Incident, lines: string[], tone: VMS['tone'], near: THREE.Vector3) {
    const sorted = this.vms.slice().sort((a, b) => a.pos.distanceTo(near) - b.pos.distanceTo(near));
    const v = sorted[0];
    if (!v) return;
    const prev = { lines: v.lines.slice(), tone: v.tone };
    drawVMS(v, lines, tone);
    this.comm(i, 'U-Shield', `VMS ${v.id}`, `Sign updated: “${lines.join(' / ')}”`, 'sys');
    i.cleanup.push(() => drawVMS(v, prev.lines, prev.tone));
  }

  private broadcast(i: Incident, R: number, text: string) {
    const b = new Broadcast(i.pos, R);
    this.broadcasts.push(b); this.group.add(b.mesh);
    const n = 40 + Math.round(this.peds.near(i.pos.x, i.pos.z, R).length * 1.6 + this.traffic.near(i.pos.x, i.pos.z, R).length * 1.3);
    this.comm(i, 'U-Shield', `Cell broadcast (${R} m)`, `${text} → ${n} devices in geofence`, 'net');
    i.extra.broadcastDevices = n;
    // nearby drivers slow down, pedestrians stop at kerb
    for (const v of this.traffic.near(i.pos.x, i.pos.z, R)) if (v.mode === 'normal') { v.capKmh = 25; v.capUntil = this.traffic.time + 18; }
    this.peds.alertAround(i.pos.x, i.pos.z, R * 0.6, 12);
  }

  /** ACT: dispatch, signs, broadcasts depending on incident type. */
  private act(i: Incident) {
    i.status = 'dispatched'; i.times.dispatch = this.time;
    this.stats.secToDispatch.push(this.time - i.t0);
    const v = i.vehicle;
    const takeUnit = (kind: Unit['kind']) => { const u = this.nearestUnit(kind, i.pos); if (u) { u.inc = i.id; i.units.push(u); } return u; };
    const arrive = (u: Unit) => {
      u.status = 'onscene';
      if (!i.times.onscene) i.times.onscene = this.time;
      this.comm(i, u.callsign, 'U-Shield', 'On scene', 'unit');
      if (i.status === 'dispatched') i.status = 'onscene';
      this.hooks.onUpdate(i);
    };
    switch (i.type) {
      case 'speeding': {
        const u = takeUnit('patrol');
        this.setVMS(i, ['SPEED CHECK', 'SLOW DOWN · 50'], 'warn', i.pos);
        this.comm(i, 'U-Shield', 'AWAS / JPJ', `Evidence pack queued for officer review · ${i.plate} · ${i.kmh.toFixed(0)} km/h in ${i.limit} zone`, 'sys');
        // downstream camera hand-off
        if (v) {
          const next = this.cams.list.filter((c) => c !== i.cam && c.status !== 'stale').sort((a, b) => a.pos.distanceTo(v.pos) - b.pos.distanceTo(v.pos))[0];
          if (next) this.comm(i, 'U-Shield', next.id, `Hand-off: re-identify ${i.plate} (plate + colour + model)`, 'net');
          // after a few seconds the driver is pulled over by the patrol
          this.later((6000) / 1000, () => {
            if (!this.active(i)) return;
            v.forceKmh = null; v.mode = 'stalled'; v.hazard = true; v.lane = 0; v.kerb = 2.2;
            this.comm(i, 'U-Shield', u?.callsign || 'Patrol', `${i.plate} slowing · pulled over at ${v.edge.name || 'kerb'}`, 'sys');
            if (u) {
              const e = v.edge; const s = Math.max(1, v.s - 12);
              this.drive(u, e, s, () => { arrive(u); i.resolveAt = this.time + 7; });
            } else i.resolveAt = this.time + 6;
            i.pos.copy(v.pos);
          });
        }
        if (u) this.notify(u, i, `Intercept ${i.plate} (${v?.colorName} ${v?.model}) · ${i.kmh.toFixed(0)} km/h on ${i.road}`);
        break;
      }
      case 'wrongway': {
        const u = takeUnit('patrol');
        this.broadcast(i, 350, 'DANGER: wrong-way vehicle on ' + (i.road || 'road') + ' — keep left, slow down');
        this.setVMS(i, ['DANGER', 'WRONG-WAY VEHICLE AHEAD'], 'alert', i.pos);
        if (u) this.notify(u, i, `Wrong-way ${v?.colorName} ${v?.model} ${i.plate} on ${i.road}. Approach with caution.`);
        if (v) this.later((5500) / 1000, () => {
          if (!this.active(i)) return;
          v.forceKmh = 0; v.mode = 'stalled'; v.hazard = true; v.v = 0;
          i.pos.copy(v.pos);
          this.comm(i, 'U-Shield', u?.callsign || 'Patrol', `${i.plate} stopped after broadcast · position locked`, 'sys');
          if (u) {
            const legal = this.graph.edges.find((e) => !e.illegal && e.a === v.edge.b && e.b === v.edge.a) || v.edge;
            const s = Math.max(1, Math.min(legal.len - 1, legal.len - v.s - 14));
            this.drive(u, legal, s, () => { arrive(u); i.resolveAt = this.time + 8; });
          } else i.resolveAt = this.time + 8;
        });
        break;
      }
      case 'noentry': {
        const sec = takeUnit('security');
        const u = takeUnit('patrol');
        this.broadcast(i, 160, 'Vehicle in KLCC pedestrian plaza — move away from the road edge');
        if (sec) { this.notify(sec, i, `Vehicle ${i.plate} entered pedestrian plaza near Suria KLCC. Clear pedestrians, stop vehicle.`); this.walk(sec, i.pos.clone().add(new THREE.Vector3(3, 0, 3)), () => { arrive(sec); i.resolveAt = this.time + 7; }); }
        if (u) { this.notify(u, i, `Support KLCC Security: vehicle ${i.plate} in pedestrian zone.`); const hit = this.graph.nearestEdge(i.pos.x, i.pos.z, (e) => !e.illegal && !e.tunnel); if (hit) this.drive(u, hit.e, hit.s, () => arrive(u)); }
        if (!sec) i.resolveAt = this.time + 10;
        break;
      }
      case 'stalled': {
        const m = takeUnit('marshal');
        const tow = takeUnit('tow');
        this.setVMS(i, ['LANE CLOSED AHEAD', 'MERGE RIGHT · 30'], 'warn', i.pos);
        this.comm(i, 'U-Shield', 'Waze / Google (DBKL feed)', `Lane closure published · ${i.road}`, 'net');
        if (v) {
          const e = v.edge;
          e.blocked.add(v.lane);
          i.cleanup.push(() => e.blocked.delete(v.lane));
          if (m) { this.notify(m, i, `Stalled ${v.colorName} ${v.model} ${i.plate}, ${i.road} lane ${v.lane + 1}. Set up cones, manage merge.`); this.drive(m, e, Math.max(1, v.s - 18), () => { arrive(m); this.placeCones(i, v); }); }
          if (tow) { this.notify(tow, i, `Tow required: ${i.plate} at ${i.road}. Marshal on scene.`); this.drive(tow, e, Math.max(1, v.s - 9), () => { arrive(tow); i.resolveAt = this.time + 6; }); }
          if (!tow) i.resolveAt = this.time + 25;
        }
        break;
      }
      case 'obstruction': {
        const m = takeUnit('marshal');
        const sec = i.pos.length() < 450 ? takeUnit('security') : null;
        const ob = i.obstacle;
        this.setVMS(i, ['ROAD CLOSED AHEAD', 'FOLLOW DIVERSION'], 'alert', i.pos);
        this.comm(i, 'U-Shield', 'Waze / Google (DBKL feed)', `Closure + diversion published · ${i.road}`, 'net');
        const e = ob?.edge;
        if (e) {
          const route = this.graph.route(e.a, e.b, (x) => x === e || (x.a === e.b && x.b === e.a));
          if (route && route.length) {
            const pts: THREE.Vector3[] = [new THREE.Vector3(e.ax, 0, e.az)];
            for (const ei of route) { const x = this.graph.edges[ei]; pts.push(new THREE.Vector3(x.bx, 0, x.bz)); }
            const rib = routeRibbon(pts, '#2bea8a', 3.2);
            if (rib) { this.group.add(rib); i.props.push(rib); }
            const len = route.reduce((a, j) => a + this.graph.edges[j].len, 0);
            this.comm(i, 'U-Shield', 'Signals (ATCS)', `Diversion via ${[...new Set(route.map((j) => this.graph.edges[j].name).filter(Boolean))].slice(0, 2).join(' → ') || 'side streets'} · +${Math.round(len)} m · green extended +10 s`, 'sys');
            i.extra.diversion = Math.round(len);
          }
        }
        if (m && e) { this.notify(m, i, `Fallen hoarding blocking ${i.road}. Secure site, clear debris, manage diversion.`); this.drive(m, e, Math.max(1, (ob ? this.sOn(e, ob.x, ob.z) : e.len / 2) - 16), () => { arrive(m); i.resolveAt = this.time + 9; }); }
        else i.resolveAt = this.time + 15;
        if (sec) { this.notify(sec, i, `Obstruction on ${i.road} near KLCC. Keep pedestrians clear of the hoarding.`); this.walk(sec, i.pos.clone().add(new THREE.Vector3(6, 0, 6)), () => arrive(sec)); }
        break;
      }
      case 'stale': {
        this.comm(i, 'U-Shield', 'U Mobile NOC', `Link check ${i.cam?.id}: RedCap module re-attach requested · slice PUBLIC-SAFETY`, 'net');
        i.resolveAt = this.time + 14;
        break;
      }
    }
  }

  private sOn(e: Edge, x: number, z: number) { return Math.max(0, Math.min(e.len, (x - e.ax) * e.dx + (z - e.az) * e.dz)); }

  private placeCones(i: Incident, v: Vehicle) {
    const e = v.edge;
    for (let k = 0; k < 5; k++) {
      const s = v.s - 6 - k * 4.5;
      if (s < 0) break;
      const off = this.graph.laneOffset(e, v.lane) + (k / 4) * LANE_W * 0.6 * (v.lane === 0 ? -1 : 1);
      const c = cone();
      c.position.set(e.ax + e.dx * s + e.lx * off, e.ya + 0.08, e.az + e.dz * s + e.lz * off);
      this.group.add(c); i.props.push(c);
    }
    this.comm(i, 'Marshal', 'U-Shield', 'Cones placed · merge managed', 'unit');
  }

  resolve(i: Incident) {
    if (!this.active(i)) return;
    i.status = 'resolved'; i.times.resolved = this.time;
    this.stats.resolved++;
    this.stats.secToClear.push(this.time - i.t0);
    // LEARN
    const w = i.sev === 'critical' ? 3 : i.sev === 'high' ? 2 : 1;
    this.heat.add(i.pos.x, i.pos.z, w, i.type);
    // idling avoided estimate: queue vehicles × minutes saved vs. typical manual detection (~8 min) × 0.18 kg CO2/min idle
    if (i.type === 'stalled' || i.type === 'obstruction') {
      const saved = Math.max(0, 8 * 60 - (this.time - i.t0)) / 60;
      const kg = Math.max(4, i.queue) * saved * 0.18;
      this.stats.co2kg += kg; i.extra.co2 = kg;
    }
    const v = i.vehicle;
    this.comm(i, 'U-Shield', 'Learn', `Hotspot model updated · ${i.road || 'zone'} risk weight +${w}`, 'sys');
    i.report = this.report(i);
    this.teardown(i);
    if (v) {
      v.flagged = false; v.hazard = false;
      if (i.type === 'stalled' || i.type === 'noentry' || i.type === 'wrongway' || i.type === 'speeding') {
        if (v.scripted) this.traffic.release(v); else { v.mode = 'normal'; v.forceKmh = null; this.traffic.place(v); }
      }
    }
    this.hooks.onUpdate(i);
  }

  private teardown(i: Incident) {
    if (i.marker) { this.group.remove(i.marker.group); i.marker = null; }
    for (const p of i.props) { p.parent?.remove(p); }
    i.props = [];
    for (const f of i.cleanup) f();
    i.cleanup = [];
    if (i.obstacle) { this.traffic.removeObstacle(i.obstacle); if (i.obstacle.edge) i.obstacle.edge.closed = false; }
    if (i.cam && i.cam.status === 'alert' && !this.incidents.some((o) => o !== i && this.active(o) && o.cam === i.cam)) i.cam.status = 'online';
    if (i.type === 'stale' && i.cam) i.cam.status = 'online';
    for (const u of i.units) this.releaseUnit(u);
    if (i.vehicle && i.status === 'dismissed') { i.vehicle.flagged = false; }
  }

  report(i: Incident) {
    const dur = (s?: number) => (s === undefined ? '—' : `${(s - i.t0).toFixed(1)} s`);
    const lines = [
      `${i.id} — ${i.title}`,
      `Location: ${i.road || 'KLCC precinct'} (camera ${i.cam?.id || 'n/a'}), Kuala Lumpur.`,
      `At ${this.clock(i.t0)} MYT, camera ${i.cam?.id} detected ${i.type === 'speeding' ? `vehicle ${i.plate} travelling at ${i.kmh.toFixed(0)} km/h in a ${i.limit} km/h zone` : i.type === 'wrongway' ? `vehicle ${i.plate} travelling against a one-way flow` : i.type === 'stalled' ? `stalled vehicle ${i.plate} blocking a live lane` : i.type === 'noentry' ? `vehicle ${i.plate} entering a pedestrian-only plaza` : i.type === 'obstruction' ? 'fallen hoarding blocking all lanes in one direction' : 'a camera heartbeat loss'}.`,
      `Risk score ${i.risk}/100 (${i.pedsNear} pedestrians nearby, ${i.queue} vehicles affected). False-alarm guards passed: ${i.checks.filter((c) => c.guard).length}.`,
      `Response: ${i.units.map((u) => `${u.callsign} (${u.org})`).join(', ') || 'remote action only'}. Alert ${dur(i.times.alert)}, dispatch ${dur(i.times.dispatch)}, on scene ${dur(i.times.onscene)}, cleared ${dur(i.times.resolved)} after detection.`,
      i.extra.broadcastDevices ? `Geo-alert delivered to ${i.extra.broadcastDevices} devices via 5G cell broadcast.` : '',
      i.extra.diversion ? `Diversion published (+${i.extra.diversion} m) and signal timings adjusted.` : '',
      i.extra.co2 ? `Estimated idling avoided: ${(i.extra.co2 as number).toFixed(1)} kg CO₂ vs. manual detection.` : '',
      'Evidence retained 30 days under PDPA policy; faces and non-involved plates blurred in exports.',
    ];
    return lines.filter(Boolean).join('\n');
  }

  // ---------------------------------------------------------------- loop
  update(dt: number) {
    this.time += dt;
    if (this.timers.length) {
      const due = this.timers.filter((t) => t.at <= this.time);
      this.timers = this.timers.filter((t) => t.at > this.time);
      for (const t of due) t.fn();
    }
    for (const b of this.broadcasts) b.update(dt);
    this.broadcasts = this.broadcasts.filter((b) => { if (!b.alive) this.group.remove(b.mesh); return b.alive; });
    for (const i of this.incidents) {
      if (i.marker) {
        i.marker.update(dt);
        if (i.vehicle && !i.vehicle.hidden && this.active(i)) { i.marker.group.position.set(i.vehicle.pos.x, i.vehicle.y, i.vehicle.pos.z); i.pos.copy(i.vehicle.pos); }
      }
      if (!this.active(i)) continue;
      // reveal checks progressively (UNDERSTAND)
      let changed = false;
      while (i.pendingChecks.length && i.pendingChecks[0].at <= this.time) { i.checks.push(i.pendingChecks.shift()!); changed = true; if (i.status === 'detected') i.status = 'analysing'; }
      if (changed && !i.pendingChecks.length) {
        i.times.understand = this.time;
        if (i.type === 'redlight' || i.type === 'dropoff') {
          i.status = 'suppressed'; this.suppressedCount++;
          this.comm(i, 'U-Shield', 'Log', 'Candidate suppressed by context guard · no operator interruption', 'sys');
          this.teardown(i);
        } else {
          i.status = 'alert'; i.times.alert = this.time;
          this.stats.alerts++; this.stats.msToAlert.push((this.time - i.t0) * 1000);
          if (i.type === 'stale') i.trust = 'unverified';
          i.autoAt = this.autoConfirm ? this.time + this.autoDelay : null;
          this.hooks.chime(i.sev);
        }
      }
      if (i.status === 'alert' && i.autoAt !== null && this.time >= i.autoAt) this.confirm(i, 'Auto');
      if (i.resolveAt !== null && this.time >= i.resolveAt) { i.resolveAt = null; this.resolve(i); continue; }
      if (changed) this.hooks.onUpdate(i);
    }
    // unit arrival checks
    for (const u of this.units) {
      if (u.status !== 'enroute' && u.status !== 'returning') continue;
      const v = u.vehicle;
      if (!v || !u.target || u.target instanceof THREE.Vector3) continue;
      const tp = this.graph.pointOn(u.target.e, u.target.s);
      const near = Math.hypot(v.pos.x - tp[0], v.pos.z - tp[1]);
      // arrived: reached the spot, or held up right next to it (behind the blockage / queue at the scene)
      if ((v.edge === u.target.e && v.s >= u.target.s - 1) || near < 10 || (near < 45 && v.stopT > 2)) {
        v.mode = 'parked'; v.v = 0; v.route = null; v.lane = 0; v.kerb = 2.4;
        const f = u.onArrive; u.onArrive = undefined; u.target = undefined; f?.();
      } else {
        u.eta = Math.max(0, u.eta - dt);
      }
    }
    this.tick += dt;
    if (this.tick > 0.2) { this.tick = 0; this.detect(); }
  }

  private hasActive(pred: (i: Incident) => boolean) { return this.incidents.some((i) => (this.active(i) || (this.time - i.t0 < 90 && !i.extra.reset)) && pred(i)); }

  /** UNDERSTAND (rules engine over camera tracks). */
  private detect() {
    const t = this.time;
    const unitV = new Set(this.units.map((u) => u.vehicle).filter(Boolean));
    for (const c of this.cams.list) {
      if (c.status === 'stale') continue;
      for (const id of c.visible) {
        const v = this.traffic.vehicles[id];
        if (!v || v.hidden || v.mode === 'unit' || unitV.has(v)) continue;
        const tr = c.tracks.get(id); if (!tr) continue;
        const lim = v.edge.limitKmh;
        if (tr.kmh > lim + 12 && tr.maxKmh > lim + 12 && t - tr.first > 1.0 && !v.edge.illegal && !this.hasActive((i) => i.vehicle === v)) {
          this.create('speeding', { cam: c, vehicle: v, pos: v.pos, kmh: tr.maxKmh, limit: lim });
          continue;
        }
        if (v.edge.illegal && t - tr.first > 0.5 && !this.hasActive((i) => i.vehicle === v)) {
          this.create('wrongway', { cam: c, vehicle: v, pos: v.pos });
          continue;
        }
        if (v.mode === 'offroad' && !this.hasActive((i) => i.vehicle === v)) {
          this.create('noentry', { cam: c, vehicle: v, pos: v.pos, road: 'Suria KLCC esplanade' });
          continue;
        }
        if (v.v < 0.5) {
          if (!this.stopSince.has(id)) this.stopSince.set(id, t);
          const dur = t - this.stopSince.get(id)!;
          if (dur > 6 && !this.hasActive((i) => i.vehicle === v)) {
            if (v.atRed) {
              if (!this.suppressedFor.has(id)) { this.suppressedFor.add(id); this.suppressedCount++; }
              continue;
            }
            if (v.queued || v.mode === 'parked') continue;
            if (this.dropoffIds.has(id)) { this.create('dropoff', { cam: c, vehicle: v, pos: v.pos }); continue; }
            if (v.hazard && v.mode === 'stalled') this.create('stalled', { cam: c, vehicle: v, pos: v.pos });
          }
        } else { this.stopSince.delete(id); this.suppressedFor.delete(id); }
      }
      for (const o of this.traffic.obstacles) {
        if (!o.active || !this.cams.sees(c, o.x, o.z)) continue;
        if (this.hasActive((i) => i.obstacle === o)) continue;
        this.create('obstruction', { cam: c, obstacle: o, pos: new THREE.Vector3(o.x, 0, o.z), road: o.edge?.name });
      }
    }
    // red-light watch (false-alarm demo)
    const w = this.redlightWatch;
    if (w && !w.done && t > w.until - 12) {
      const ctl = this.graph.signals[w.ctl];
      const e0 = this.graph.edges[ctl.edges[0]];
      const jx = e0.ax + e0.dx * e0.stopAt, jz = e0.az + e0.dz * e0.stopAt;
      const stopped = [...w.cam.visible].map((id) => this.traffic.vehicles[id]).filter((v) => v && !v.hidden && v.v < 0.5 && (v.atRed || v.queued) && Math.hypot(v.pos.x - jx, v.pos.z - jz) < 90);
      if (stopped.length >= 2) {
        w.done = true;
        const p = stopped[0].pos;
        this.create('redlight', { cam: w.cam, vehicle: null, pos: p, road: ctl.name, extra: { count: stopped.length } });
      }
    }
  }

  clearAll() {
    for (const i of this.incidents) { i.extra.reset = true; if (this.active(i)) { i.status = 'dismissed'; this.teardown(i); this.hooks.onUpdate(i); } }
    for (const b of this.broadcasts) this.group.remove(b.mesh);
    this.broadcasts = [];
  }

  signalAt(e: Edge) { return e.signal >= 0 ? signalState(this.graph.signals[e.signal], e.group, this.traffic.time) : null; }
  spawnBarrier(e: Edge, s: number) {
    const width = e.twoWay ? e.lanes * LANE_W : e.lanes * LANE_W;
    const centre = e.twoWay ? (e.lanes * LANE_W) / 2 : 0;
    const x = e.ax + e.dx * s + e.lx * centre, z = e.az + e.dz * s + e.lz * centre;
    const g = barrierSet(width, true);
    g.position.set(x, e.ya + 0.05, z);
    g.rotation.y = Math.atan2(e.dx, e.dz);
    const ob = this.traffic.addObstacle(x, z, width / 2 + 0.4, e);
    e.closed = true;
    return { g, ob };
  }
}
