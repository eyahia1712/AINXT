import * as THREE from 'three';
import { Traffic, Veh, Closure } from './traffic';
import { Peds, Ped, WorksSite } from './peds';
import { Unit } from './units';
import { World, VmsBoard, CamMount } from './world';
import { Vision, Coverage, Fire, Rings, Cones, VCOL } from './fx';
import { Stage, View } from './stage';
import { Labels } from './labels';
import { lane, sAt, JUNCTIONS, Lane } from './layout';

export type Mode = 'normal' | 'speed' | 'wrongway' | 'works' | 'incident';
export type LogKind = 'ai' | 'ok' | 'warn' | 'bad' | 'net' | 'info';
export interface LogEntry { at: number; text: string; kind: LogKind }
export interface AlertRow { ch: string; text: string; at: number; status: string; inc?: string }

export const SPEED_STEPS = [
  { label: 'Detect', who: 'Edge-AI camera', desc: 'A vehicle enters the enforcement zone and is tracked frame by frame.' },
  { label: 'Measure', who: 'Gantry + junction cameras', desc: 'Average speed between two timing lines — not a single radar spot.' },
  { label: 'Read plate', who: 'On-camera ANPR', desc: 'The plate is read on the edge device; only the result leaves the pole.' },
  { label: 'Evidence', who: 'Edge-AI camera', desc: 'Frame, speed, plate and time are sealed into one evidence pack.' },
  { label: 'Verify', who: 'Officer in the loop', desc: 'A person confirms the AI finding before anything is issued.' },
  { label: 'Summon', who: 'JPJ', desc: 'The summon goes to the registered owner. No paperwork, no stop.' },
];

export const WRONG_STEPS = [
  { label: 'Detect', who: 'Edge-AI camera · JCT-03', desc: 'A track moves west inside an eastbound lane. The camera checks every track against the lane directions it knows.' },
  { label: 'Confirm', who: 'Edge AI on the pole', desc: 'Opposite to the lane for 3 frames and still driving forward, so it is not reversing or parking.' },
  { label: 'Warn drivers', who: 'VMS · cell broadcast · Waze', desc: 'Drivers heading towards it are told to slow down and keep left, before they can even see it.' },
  { label: 'Protect', who: 'AI signal control', desc: 'JCT-03 holds eastbound traffic on red, so no new cars drive into its path while it is on the road.' },
  { label: 'Intercept', who: 'PDRM Trafik 1', desc: 'The nearest patrol gets the live position over 5G and meets the car.' },
  { label: 'Resolved', who: 'PDRM', desc: 'The driver turns around under police escort. Lights and signs go back to normal by themselves.' },
];

export const WORKS_STEPS = [
  { label: 'Detect', who: 'Edge-AI camera · JCT-01', desc: 'People and equipment are standing in a live traffic lane, with cars passing close by.' },
  { label: 'Classify', who: 'Edge AI on the pole', desc: 'Hi-vis vests, a jackhammer and a works van: this is road works, not a crash. Lane 3 is blocked.' },
  { label: 'Protect crew', who: 'DBKL · crew supervisor', desc: 'A 40 m cone taper goes down before the workers and the supervisor gets a safety alert on the phone.' },
  { label: 'Guide drivers', who: 'VMS · Waze', desc: 'Drivers see “Lane 3 closed, merge right” early. No late swerving next to the workers.' },
  { label: 'Retime signals', who: 'AI signal control', desc: 'One lane less means a longer queue. JCT-01 gets more green westbound, so the queue never reaches JCT-03.' },
  { label: 'Reopen', who: 'Edge AI', desc: 'When the crew leaves and the lane is clear, the cones, signs and timings go back to normal.' },
];

/** AI triage: how the two incidents are scored and who is sent where. */
export const TRIAGE: Record<'P1' | 'P2', { score: number; level: string; factors: [string, number][]; send: string }> = {
  P1: { score: 91, level: 'Critical', send: 'Bomba 01 + TNB isolation · AMB-02 on standby',
    factors: [['Fire + smoke at live 132 kV equipment', 35], ['Can spread · hospital power at risk', 25], ['Needs Bomba and TNB together', 18], ['Staff on site not yet confirmed', 8], ['1 lane blocked', 5]] },
  P2: { score: 68, level: 'High', send: 'AMB-01 (0.3 km) + PDRM Trafik 1 + tow',
    factors: [['Driver not moving · likely hurt', 30], ['Impact ~38 km/h (tracked before the crash)', 14], ['2 cars · 2 of 3 lanes blocked', 14], ['Queue growing on Jalan Ampang', 10]] },
};

export const INC_STEPS = ['Detect', 'Assess', 'Confirm', 'Notify', 'Dispatch', 'Report', 'Recover', 'Verify', 'Reopen', 'Close'];
export const INC_AT = [0, 5, 13, 18, 22, 28, 35, 60, 68, 75];
export const COPY: Record<'collision' | 'fire', string[]> = {
  collision: [
    'Two vehicle tracks meet at the JCT-01 approach and both stop. The edge camera raises a possible collision.',
    'The AI checks frame after frame: the lane stays blocked and a person may be hurt. Severity: moderate.',
    'Confirmed over three frames. The two inner lanes are coned off, and traffic merges into the kerb lane.',
    'A MERS 999 case is opened. The VMS sign, cell broadcast and Waze warn drivers before they reach the queue.',
    'The nearest ambulance (Hospital Sektor KL, 0.3 km) and PDRM Trafik 1 are sent.',
    'The police report and evidence pack are filed with PDRM automatically.',
    'Teams are on scene. EMS treats the driver, and a tow truck clears the vehicles.',
    'The AI camera checks that both lanes are clear of debris and people.',
    'Cones are lifted and the VMS is cleared. JCT-01 flows normally again.',
    'Incident closed. The full timeline is kept for the audit trail.',
  ],
  fire: [
    'A smoke plume and a flame-like region appear at the 132 kV substation beside JCT-03.',
    'The smoke persists across frames. The asset map shows live electrical equipment. Escalation risk: critical.',
    'Confirmed. A fire perimeter is set and the Jalan Sultan Ismail kerb lane is coned off.',
    'MERS 999 → Bomba. TNB control is asked to isolate the supply. A cell broadcast reaches phones within 500 m.',
    'Bomba 01 and a standby ambulance are sent.',
    'TNB confirms isolation is in progress; PDRM holds the perimeter.',
    'Power is isolated. Bomba puts the fire out with water.',
    'A thermal and visual check finds no flame, and the smoke is clearing.',
    'The perimeter is released and the units return to station.',
    'Incident closed. Evidence and timeline archived.',
  ],
};
export const OBS: Record<'collision' | 'fire', string[]> = {
  collision: ['Two tracks converge at the junction approach', 'Both tracks stop after the apparent impact', 'Lane obstruction persists over 3 frames', 'Possible injury, to be confirmed on site'],
  fire: ['Persistent smoke plume across frames', 'Flame-like region at transformer T2', 'Asset map: 132 kV electrical equipment', 'Occupancy unknown; isolation not yet confirmed'],
};

export interface WrongCase {
  veh: Veh; step: number; t0: number; tDetect: number; tWarn: number; tProtect: number; tStop: number; tScene: number; tDone: number;
  plate: string; model: string; done: boolean; turning: number; turnX: number; kmh: number;
}
export interface WorksCase { step: number; t0: number; done: boolean; crew: Ped[]; van: Veh | null; closure: Closure | null; queueNow: number; queuePeak: number; tRetime: number }
const STOPX = 72;

export interface Incident {
  id: 'P1' | 'P2'; kind: 'collision' | 'fire'; title: string; jid: string; where: string;
  t0: number; step: number; x: number; z: number; done: boolean; startedAt: number;
  recipients: string[]; refs: { mers?: string; pdrm?: string; tnb?: string }; units: string[];
  events: { at: number; fn: () => void; done: boolean }[];
}

export interface SpeedCase {
  veh: Veh; step: number; t0: number; plate: string; model: string; color: string; limit: number;
  measured: number; maxSeen: number; risk: number; fine: number; points: number; ref: string; photo: string;
  tEvidence: number; done: boolean; camId: string; at: number;
}

const HOME: Record<Mode, { desk: View; mob: View }> = {
  normal: { desk: { target: [0, 0, -16], dist: 330, polar: 0.9, az: 0.62 }, mob: { target: [-4, 0, -10], dist: 520, polar: 0.82, az: 1.0 } },
  speed: { desk: { target: [-66, 0, -6], dist: 175, polar: 0.84, az: 2.05 }, mob: { target: [-64, 0, -6], dist: 260, polar: 0.82, az: 1.9 } },
  wrongway: { desk: { target: [70, 0, -8], dist: 175, polar: 0.86, az: 1.0 }, mob: { target: [70, 0, -8], dist: 290, polar: 0.82, az: 1.0 } },
  works: { desk: { target: [2, 0, 6], dist: 150, polar: 0.86, az: 2.55 }, mob: { target: [2, 0, 6], dist: 250, polar: 0.84, az: 2.55 } },
  incident: { desk: { target: [24, 0, -14], dist: 270, polar: 0.84, az: 2.7 }, mob: { target: [24, 0, -14], dist: 440, polar: 0.8, az: 2.45 } },
};

const fmtRef = (p: string) => `${p}${Math.floor(100000 + Math.random() * 899999)}`;

export class Director {
  mode: Mode = 'normal';
  T = 0; rate = 1; slow = 1;
  log: LogEntry[] = [];
  alerts: AlertRow[] = [];
  version = 0;
  speed: SpeedCase | null = null;
  wrong: WrongCase | null = null;
  worksC: WorksCase | null = null;
  summons: { plate: string; speed: number; fine: number; ref: string }[] = [];
  incidents: Incident[] = [];
  selected: 'P1' | 'P2' = 'P2';
  resolved = 0;
  units: Record<string, Unit>;
  private crash: Veh[] = [];
  private coneSets = new Map<string, [number, number][]>();
  private pendingFire = -1;
  private vmsDefault: Record<string, [string, string, string]> = {
    'VMS-W': ['AI SPEED CAMERA', 'HAD LAJU 50 KM/J', '#ffb020'],
    'VMS-E': ['PANDU CERMAT', 'DRIVE SAFE · 5G LIVE', '#ffb020'],
  };
  private nextAmbient = 6;
  onToast: (t: string) => void = () => {};

  constructor(
    public stage: Stage, public world: World, public traffic: Traffic, public vision: Vision, public cov: Coverage,
    public fire: Fire, public rings: Rings, public cones: Cones, public labels: Labels, public snapshot: (v: Veh, cam: CamMount) => string,
    public peds: Peds, public site: WorksSite,
  ) {
    const g = world.group;
    this.units = {
      'AMB-01': new Unit('AMB-01', 'ambulance', 'Ambulance 01', 'Hospital Sektor KL EMS', g),
      'AMB-02': new Unit('AMB-02', 'ambulance', 'Ambulance 02', 'Hospital Sektor KL EMS', g),
      'PDRM-01': new Unit('PDRM-01', 'police', 'Trafik 1', 'PDRM Traffic', g),
      'FIRE-01': new Unit('FIRE-01', 'fire', 'Bomba 01', 'JBPM Kuala Lumpur', g),
      'TOW-01': new Unit('TOW-01', 'tow', 'Tow 07', 'DBKL Tow Service', g),
    };
    this.parkAll();
    for (const b of world.vms) this.vmsReset(b.id);
    this.push('U-Shield online · 4 junctions · 14 edge cameras · 5G SA link healthy', 'ok');
  }

  // ───────────────────────── helpers ─────────────────────────
  private parkAll() {
    const U = this.units;
    U['AMB-01'].park(-10, 24, 0); U['AMB-01'].status = 'standby'; U['AMB-01'].sirens = false;
    U['AMB-02'].park(1, 24.6, 0); U['AMB-02'].status = 'standby'; U['AMB-02'].sirens = false;
    U['PDRM-01'].park(66, -75.4, -Math.PI / 2); U['PDRM-01'].status = 'standby'; U['PDRM-01'].sirens = false;
    U['FIRE-01'].park(-80, -77, -Math.PI / 2); U['FIRE-01'].status = 'standby'; U['FIRE-01'].sirens = false;
    U['TOW-01'].hide(); U['TOW-01'].status = 'standby';
  }
  push(text: string, kind: LogKind = 'info') { this.log.unshift({ at: Date.now(), text, kind }); if (this.log.length > 60) this.log.pop(); }
  private alert(ch: string, text: string, status = 'SENT', inc?: string) { this.alerts.unshift({ ch, text, at: Date.now(), status, inc }); this.version++; }
  vms(id: string, l1: string, l2: string, col = '#ffb020') { const b = this.world.vms.find(v => v.id === id); if (b) drawVMS(b, l1, l2, col); }
  vmsReset(id: string) { const d = this.vmsDefault[id]; this.vms(id, d[0], d[1], d[2]); }
  private cam(jid: string, pred: (c: CamMount) => boolean) { return this.world.cams.find(c => c.jid === jid && pred(c)) ?? this.world.cams[0]; }
  private uplink(from: THREE.Vector3) { this.rings.uplink(from.clone(), this.world.mast.clone()); }
  private setCones(id: string, pts: [number, number][] | null) {
    if (pts) this.coneSets.set(id, pts); else this.coneSets.delete(id);
    this.cones.set([...this.coneSets.values()].flat());
  }
  home(dur = 1.8) { const h = HOME[this.mode]; this.stage.flyTo(this.stage.mobile ? h.mob : h.desk, dur); }

  // ───────────────────────── mode ─────────────────────────
  setMode(m: Mode) {
    this.reset();
    this.mode = m;
    this.home();
    const msg: Record<Mode, string> = {
      normal: 'Normal monitoring · AI tracks every vehicle at 4 junctions',
      speed: 'Speed enforcement armed · trap between gantry and JCT-01',
      wrongway: 'Wrong-way watch · every track checked against its lane direction',
      works: 'Lane-block watch · people or objects in a live lane are flagged',
      incident: 'Multi-incident command ready · priority-aware dispatch',
    };
    this.push(msg[m], 'info');
    this.version++;
  }

  reset() {
    // speeder
    if (this.speed && this.traffic.vehicles.includes(this.speed.veh)) { this.speed.veh.role = 'traffic'; this.speed.veh.v0 = 13; this.speed.veh.ignoreSignals = false; }
    this.speed = null; this.slow = 1;
    this.traffic.signals.hold.clear(); this.traffic.signals.ext.clear(); this.traffic.density = 1;
    // wrong-way driver
    if (this.wrong && this.traffic.vehicles.includes(this.wrong.veh)) this.traffic.remove(this.wrong.veh);
    this.wrong = null; this.labels.remove('ww');
    // road works
    if (this.worksC?.van && this.traffic.vehicles.includes(this.worksC.van)) this.traffic.remove(this.worksC.van);
    this.worksC = null; this.peds.removeWorkers(); this.site.group.visible = false; this.site.drilling = false; this.labels.remove('wk');
    this.stage.follow = null;
    // incidents
    for (const v of this.crash) if (this.traffic.vehicles.includes(v)) this.traffic.remove(v);
    this.crash = []; this.incidents = []; this.pendingFire = -1;
    this.traffic.closures = [];
    this.coneSets.clear(); this.cones.clear();
    this.rings.clear(); this.fire.target = 0; this.fire.k = 0; this.fire.water = 0;
    for (const c of this.world.cams) this.cov.alert(c.id, false);
    this.labels.removePrefix('inc-'); this.labels.removePrefix('u-'); this.labels.removePrefix('spd');
    for (const b of this.world.vms) this.vmsReset(b.id);
    this.parkAll();
    this.alerts = []; this.version++;
  }

  // ───────────────────────── speed enforcement ─────────────────────────
  triggerSpeed() {
    if (this.speed && !this.speed.done) return;
    if (this.mode !== 'speed') this.setMode('speed');
    const cands = [lane('ampang', 1, 1), lane('ampang', 1, 2), lane('ampang', 1, 0)];
    const best = cands.map(l => ({ l, free: Math.min(...this.traffic.byLane.get(l)!.map(v => v.s), 999) })).sort((a, b) => b.free - a.free)[0].l;
    this.traffic.clearRange([best], -10, 95);
    const v = this.traffic.spawn(best, -3, Math.random() < 0.5 ? 'sedan' : 'suv', 'speeder')!;
    v.color = '#d23a30';
    this.traffic.fleet.body.get(v.type)!.setColorAt(v.slot, new THREE.Color(v.color)); this.traffic.fleet.body.get(v.type)!.instanceColor!.needsUpdate = true;
    v.v0 = (84 + Math.floor(Math.random() * 12)) / 3.6; v.v = v.v0 * 0.97; v.ignoreSignals = true;
    this.traffic.signals.hold.set('JCT-01', 'x'); this.traffic.signals.hold.set('JCT-03', 'x');
    this.speed = { veh: v, step: 0, t0: this.T, plate: v.plate, model: v.model, color: 'Red', limit: 50, measured: 0, maxSeen: 0, risk: 0, fine: 0, points: 0, ref: '', photo: '', tEvidence: -1, done: false, camId: 'CAM-SPD', at: Date.now() };
    this.slow = 0.32;
    this.push(`Edge-AI: new track ${v.model} entering Jalan Ampang eastbound`, 'ai');
    this.stage.flyTo({ target: [-104, 0, -6], dist: 80, polar: 0.98, az: 1.05 }, 1.0);
    this.version++;
  }

  private updateSpeed(dt: number) {
    const c = this.speed; if (!c) return;
    const v = c.veh;
    const alive = this.traffic.vehicles.includes(v);
    const x = v.x;
    const kmh = v.v * 3.6;
    if (c.step <= 3 && alive) {
      if (!this.stage.flying) this.stage.follow = () => new THREE.Vector3(v.x + 10, 0, v.z);
      let step = c.step;
      if (x >= -98 && step < 1) { step = 1; this.push('Timing line 1 crossed at the AI gantry', 'ai'); this.cov.alert('CAM-SPD', true); }
      if (step === 1) { c.maxSeen = Math.max(c.maxSeen, kmh); c.measured = Math.round(c.maxSeen); }
      if (x >= -80 && step < 2) { step = 2; c.measured = Math.round(c.maxSeen); this.push(`Average speed ${c.measured} km/h in a 50 zone (+${c.measured - 50})`, 'bad'); }
      if (x >= -72 && step < 3) {
        step = 3; c.tEvidence = this.T;
        const cam = this.cam('JCT-01', k => k.dir.x < -0.9);
        try { c.photo = this.snapshot(v, cam); } catch { c.photo = ''; }
        const ex = c.measured - c.limit;
        c.fine = ex > 40 ? 300 : ex > 25 ? 200 : 150; c.points = ex > 40 ? 6 : ex > 25 ? 4 : 3; c.risk = Math.min(99, Math.round(ex * 1.8 + 22));
        this.push(`ANPR: ${c.plate} · evidence pack sealed (frame + speed + time)`, 'ai');
        this.uplink(cam.pos); this.alert('EDGE→5G', `Evidence ${c.plate} · 1 frame, 38 KB uploaded over 5G SA`, 'DELIVERED');
        this.slow = 1; this.stage.follow = null;
        this.home(1.6);
      }
      if (step !== c.step) { c.step = step; this.version++; }
    }
    if (c.step === 3 && this.T - c.tEvidence > 4) { c.step = 4; this.push('Officer review: AI finding confirmed', 'ok'); this.version++; }
    if (c.step === 4 && this.T - c.tEvidence > 8) {
      c.step = 5; c.done = true; c.ref = fmtRef('JPJ2026');
      this.summons.unshift({ plate: c.plate, speed: c.measured, fine: c.fine, ref: c.ref });
      this.alert('JPJ', `Summon ${c.ref} · ${c.plate} · ${c.measured} km/h · RM ${c.fine}`, 'ISSUED');
      this.vms('VMS-W', `${c.plate}  ${c.measured} KM/J`, 'SAMAN DIKELUARKAN', '#ff4d3d');
      setTimeout(() => this.vmsReset('VMS-W'), 9000);
      this.push(`JPJ summon ${c.ref} issued · RM ${c.fine} · ${c.points} demerit points`, 'ok');
      this.cov.alert('CAM-SPD', false);
      this.version++;
    }
    if (alive && v.x > 60) { this.traffic.signals.hold.delete('JCT-01'); this.traffic.signals.hold.delete('JCT-03'); }
    if (!alive && c.step < 3) { this.speed = null; this.slow = 1; this.version++; }
    // label
    if (alive) {
      const plateTxt = c.step >= 2 ? c.plate : c.step === 1 ? 'reading…' : '';
      const shown = c.step >= 3 ? c.measured : Math.round(kmh);
      this.labels.set('spd', () => new THREE.Vector3(v.x, 3.6, v.z),
        `<i class="dot"></i><b>${shown}</b><small>${c.step >= 3 ? 'km/h recorded' : 'km/h'}</small>${plateTxt ? `<em>${plateTxt}</em>` : ''}`, c.step >= 1 ? 'veh bad' : 'veh');
    } else this.labels.remove('spd');
    void dt;
  }

  // ───────────────────────── wrong-way driver ─────────────────────────
  triggerWrong() {
    if (this.wrong && !this.wrong.done) return;
    if (this.mode !== 'wrongway') this.setMode('wrongway');
    const l = lane('ampang', 1, 0);
    this.traffic.clearRange([l], sAt(l, 60), sAt(l, 118));
    const v = this.traffic.spawn(l, sAt(l, 115), 'sedan', 'wrongway')!;
    v.color = '#f4f4f1'; this.paint(v);
    v.v0 = 10.5; v.v = 10.5; v.ignoreSignals = true;
    this.wrong = { veh: v, step: -1, t0: this.T, tDetect: -1, tWarn: -1, tProtect: -1, tStop: -1, tScene: -1, tDone: -1, plate: v.plate, model: v.model, done: false, turning: -1, turnX: 0, kmh: 0 };
    this.slow = 0.55;
    this.push('Edge-AI: new track entering Jalan Ampang from the east end', 'ai');
    this.stage.flyTo({ target: [96, 0, -4], dist: this.stage.mobile ? 150 : 95, polar: 0.95, az: 1.05 }, 1.0);
    this.version++;
  }

  private paint(v: Veh) { const b = this.traffic.fleet.body.get(v.type)!; b.setColorAt(v.slot, new THREE.Color(v.color)); b.instanceColor!.needsUpdate = true; }

  private updateWrong(dt: number) {
    const c = this.wrong; if (!c) return;
    const v = c.veh; const alive = this.traffic.vehicles.includes(v);
    const U = this.units;
    const cam = this.cam('JCT-03', k => k.dir.x > 0.9);
    if (!alive) { this.labels.remove('ww'); return; }
    const x = v.x; c.kmh = Math.round(v.v * 3.6);
    let st = c.step;
    if (st < 4 && !c.done && !this.stage.flying) this.stage.follow = () => new THREE.Vector3(v.x - 12, 0, v.z);
    if (st < 0 && x <= 101) {
      st = 0; c.tDetect = this.T; this.cov.alert(cam.id, true);
      this.rings.burst(v.x, 0.4, v.z, '#ff2d3d', 12, 1.2);
      this.push(`Edge-AI · ${cam.id} at JCT-03: a track is heading WEST in an EASTBOUND lane`, 'bad');
    }
    if (st === 0 && this.T - c.tDetect > 0.8) {
      st = 1; this.uplink(cam.pos);
      this.push(`Confirmed over 3 frames · heading 270° in a 090° lane · ${c.kmh} km/h forward, not reversing`, 'ai');
      this.alert('EDGE→5G', 'Wrong-way alert · 1 frame + track, 22 KB over 5G SA', 'DELIVERED');
    }
    if (st === 1 && this.T - c.tDetect > 1.6) {
      st = 2; c.tWarn = this.T;
      this.vms('VMS-W', 'AWAS · LAWAN ARUS', 'WRONG-WAY CAR · KEEP LEFT', '#ff4d3d');
      this.alert('VMS', 'VMS-W: “AWAS · LAWAN ARUS · KEEP LEFT”', 'LIVE');
      this.alert('CELL', 'Cell broadcast, Jalan Ampang: wrong-way car ahead, slow down, keep left', 'DELIVERED');
      this.alert('WAZE', 'Hazard pushed to Waze & Google Maps: wrong-way vehicle, Jalan Ampang EB', 'SENT');
      for (let i = 0; i < 3; i++) setTimeout(() => this.rings.burst(v.x, 0.4, v.z, '#7b3fe4', 70, 2.4), i * 600);
      this.push('Drivers ahead warned on 3 channels, 1.6 s after detection', 'net');
    }
    if (st === 2 && this.T - c.tDetect > 2.4) {
      st = 3; c.tProtect = this.T; this.slow = 1;
      this.traffic.signals.hold.set('JCT-03', 'z');
      this.alert('SIGNAL', 'AI override: JCT-03 eastbound held on red', 'ACTIVE');
      this.push('Signals: JCT-03 eastbound held on red, so no new cars drive into its path', 'warn');
    }
    if (st === 3 && this.T - c.tProtect > 0.6) {
      st = 4;
      U['PDRM-01'].go([[66, -75.4], [66, -66], [60, -60.35], [52, -60.35], [49.65, -55], [49.65, -16], [54, -6.3], [STOPX - 10, -6.3]], 'enroute', true,
        () => { U['PDRM-01'].status = 'onscene'; c.tScene = this.T; this.push('PDRM Trafik 1 on scene beside the wrong-way car', 'ok'); this.version++; }, 15);
      this.alert('PDRM', `Intercept · white ${c.model} ${c.plate} · Jalan Ampang EB lane 1 · live position`, 'ACK');
      this.push('PDRM Trafik 1 dispatched with the live position over 5G', 'info');
      this.stage.follow = null;
      this.stage.flyTo({ target: [72, 0, -8], dist: this.stage.mobile ? 190 : 120, polar: 0.9, az: 1.0 }, 1.8);
    }
    // the driver slows down and stops once the road ahead fills with warnings
    if (st >= 1 && !v.pose && c.turning < 0) v.v0 = Math.min(10.5, Math.sqrt(2 * 2.3 * Math.max(0, x - STOPX)));
    if (st >= 3 && c.tStop < 0 && v.v < 0.15) { c.tStop = this.T; this.push('Wrong-way car stopped · no collision', 'ok'); this.version++; }
    // turn around under escort
    const l1 = lane('ampang', 1, 1);
    const l1clear = () => !this.traffic.byLane.get(l1)!.some(o => Math.abs(o.x - v.x) < 9);
    if (c.turning < 0 && c.tStop >= 0 && c.tScene >= 0 && this.T - Math.max(c.tStop, c.tScene) > 2.5 && l1clear()) {
      c.turning = 0; c.turnX = v.x; v.pose = { x: v.x, z: v.z, yaw: Math.PI };
      this.push('Driver turning around under police escort', 'info');
    }
    if (c.turning >= 0 && c.turning < 1) {
      c.turning = Math.min(1, c.turning + dt / 4.5);
      const k = c.turning * c.turning * (3 - 2 * c.turning), phi = Math.PI * k, Rr = 1.7;
      v.pose = { x: c.turnX - Rr * Math.sin(phi), z: -4.6 + Rr * Math.cos(phi), yaw: Math.atan2(Rr * Math.sin(phi), -Rr * Math.cos(phi)) };
      if (c.turning >= 1) {
        v.pose = undefined; v.role = 'traffic'; v.ignoreSignals = false; v.v = 0; v.v0 = 11;
        this.traffic.relane(v, l1, sAt(l1, c.turnX));
        st = 5; c.done = true; c.tDone = this.T;
        this.traffic.signals.hold.delete('JCT-03');
        this.vmsReset('VMS-W'); this.cov.alert(cam.id, false);
        this.alert('PDRM', `Driver of ${c.plate} turned around and escorted · case closed`, 'CLOSED');
        this.push(`Resolved · warned in ${(c.tWarn - c.tDetect).toFixed(1)} s · 0 collisions · signals back to normal`, 'ok');
        setTimeout(() => { if (this.wrong === c) U['PDRM-01'].go([[U['PDRM-01'].pos.x, -6.3], [116, -6.3]], 'returning', false, () => U['PDRM-01'].hide(), 11); }, 2500);
        setTimeout(() => { if (this.wrong === c) this.labels.remove('ww'); }, 5000);
      }
    }
    if (st !== c.step) { c.step = st; this.version++; }
    // tag on the car
    if (!c.done) {
      const html = c.step >= 0 ? `<i class="dot"></i><b>WRONG WAY</b><small>${c.kmh} km/h</small>` : `<i class="dot"></i><b>${c.kmh}</b><small>km/h</small>`;
      this.labels.set('ww', () => new THREE.Vector3(v.x, 3.6, v.z), html, c.step >= 0 ? 'veh bad' : 'veh');
    } else this.labels.set('ww', () => new THREE.Vector3(v.x, 3.6, v.z), '<i class="dot"></i><b>Right way now</b>', 'veh');
  }

  // ───────────────────────── lane block · road works ─────────────────────────
  triggerWorks() {
    if (this.worksC && !this.worksC.done) return;
    if (this.mode !== 'works') this.setMode('works');
    const wb2 = lane('ampang', -1, 2);
    this.traffic.clearRange([wb2], sAt(wb2, 20), sAt(wb2, -8));
    const van = this.traffic.spawn(wb2, sAt(wb2, 12.5), 'mpv', 'works')!;
    van.pose = { x: 12.5, z: 9.85, yaw: Math.PI }; van.color = '#f4f4f1'; this.paint(van);
    const closure: Closure = { lanes: [wb2], s0: sAt(wb2, 17), s1: sAt(wb2, -6) };
    this.traffic.closures.push(closure);
    this.traffic.density = 2.1;
    this.push('Peak-hour traffic on Jalan Ampang', 'info');
    const P = this.peds, site = this.site;
    site.group.visible = true; site.drilling = false;
    const w1 = P.worker(4, 14.3), w2 = P.worker(1, 14.6), w3 = P.worker(9, 14.2);
    P.moveTo(w1, 2.55, 9.7, () => { w1.face = Math.PI; w1.act = 'drill'; setTimeout(() => { if (this.worksC?.crew.includes(w1)) site.drilling = true; }, 600); }, 1.3);
    P.moveTo(w2, 0.1, 10.7, () => { w2.face = 0.5; w2.act = 'dig'; }, 1.2);
    P.moveTo(w3, 16, 9.4, () => { w3.face = 0; w3.act = 'flag'; }, 1.4);
    this.worksC = { step: -1, t0: this.T, done: false, crew: [w1, w2, w3], van, closure, queueNow: 0, queuePeak: 0, tRetime: -1 };
    this.push('A works crew walks into Jalan Ampang westbound, lane 3', 'info');
    this.stage.flyTo({ target: [6, 0, 7], dist: this.stage.mobile ? 150 : 95, polar: 0.88, az: 2.6 }, 1.4);
    this.version++;
  }

  private updateWorks() {
    const c = this.worksC; if (!c || c.done) return;
    const rel = this.T - c.t0;
    const cam = this.cam('JCT-01', k => k.dir.x > 0.9);
    const wb2 = lane('ampang', -1, 2);
    let st = c.step;
    if (st < 0 && rel >= 3) {
      st = 0; this.cov.alert(cam.id, true); this.rings.burst(4, 0.4, 9.7, '#ff2d3d', 12, 1.2);
      this.push(`Edge-AI · ${cam.id} at JCT-01: 3 people and equipment in lane 3, with live traffic`, 'bad');
    }
    if (st === 0 && rel >= 7) {
      st = 1; this.uplink(cam.pos);
      this.push('Classified: road works (hi-vis vests, jackhammer, works van), not a crash', 'ai');
      this.push('No traffic-management plan logged for this site today', 'warn');
      this.alert('EDGE→5G', 'Lane-block event · 2 frames, 41 KB over 5G SA', 'DELIVERED');
    }
    if (st === 1 && rel >= 11) {
      st = 2;
      if (c.closure) c.closure.s0 = sAt(wb2, 46);
      const pts: [number, number][] = [];
      for (let i = 0; i <= 7; i++) { const t = i / 7; pts.push([46 - t * 26, 11.1 - t * 3.0]); }
      for (let x = 17; x > -6; x -= 3.4) pts.push([x, 8.1]);
      pts.push([-6.4, 9.1], [-6.6, 10.4]);
      this.setCones('works', pts);
      this.alert('DBKL', 'Crew supervisor alerted · 40 m cone taper placed before the work zone', 'ACK');
      this.push('Crew protected · cone taper 40 m before the workers', 'ok');
    }
    if (st === 2 && rel >= 15) {
      st = 3;
      this.vms('VMS-E', 'LORONG 3 DITUTUP', 'LANE 3 CLOSED · MERGE RIGHT', '#ffb020');
      this.alert('VMS', 'VMS-E: “LORONG 3 DITUTUP · MERGE RIGHT”', 'LIVE');
      this.alert('WAZE', 'Lane closure pushed to Waze & Google Maps: Jalan Ampang WB lane 3', 'SENT');
      this.push('Drivers told to merge right 150 m before the works', 'net');
    }
    if (st === 3 && rel >= 20) {
      st = 4; c.tRetime = this.T;
      this.traffic.signals.ext.set('JCT-01:x', 8); this.traffic.signals.ext.set('JCT-03:z', 4);
      this.alert('SIGNAL', 'JCT-01 east–west green +8 s · JCT-03 north–south +4 s', 'ACTIVE');
      this.push('AI retimed the lights: JCT-01 E–W green +8 s, JCT-03 meters the inflow', 'ai');
    }
    if (st === 4 && rel >= 48 && c.crew.length) {
      this.push('Crew finished · walking back to the kerb', 'info');
      this.site.drilling = false;
      for (const w of c.crew) { w.act = 'idle'; this.peds.moveTo(w, w.x + (Math.random() - 0.5) * 2, 14.4, undefined, 1.3); }
      c.crew = [];
    }
    if (st === 4 && rel >= 53) {
      st = 5; c.done = true;
      this.peds.removeWorkers(); this.site.group.visible = false;
      this.traffic.closures = this.traffic.closures.filter(q => q !== c.closure); c.closure = null;
      this.setCones('works', null); this.vmsReset('VMS-E');
      this.traffic.signals.ext.clear();
      if (c.van) { c.van.pose = undefined; c.van.role = 'traffic'; c.van.v = 0; c.van.v0 = 10; c.van = null; }
      this.cov.alert(cam.id, false); this.labels.remove('wk'); this.traffic.density = 1;
      this.push(`Lane 3 reopened · queue peaked at ${c.queuePeak} cars and never reached JCT-03`, 'ok');
    }
    // queue on Jalan Ampang westbound between JCT-03 and JCT-01
    let q = 0; for (const v of this.traffic.vehicles) if (v.lane.road.id === 'ampang' && v.lane.dir === -1 && v.x > -41 && v.x < 42 && v.v < 2.5 && !v.pose) q++;
    c.queueNow = q; c.queuePeak = Math.max(c.queuePeak, q);
    if (st !== c.step) { c.step = st; this.version++; }
    if (!c.done) this.labels.set('wk', () => new THREE.Vector3(4, 6.5, 9.7),
      `<span class="pri p2">L3</span><div><b>Road works</b><small>JCT-01 · ${c.step >= 0 ? WORKS_STEPS[c.step].label : 'watching'}</small></div>`, c.step >= 2 ? 'inc works' : 'inc collision');
  }

  // ───────────────────────── multi-incident ─────────────────────────
  triggerIncident() {
    if (this.incidents.some(i => !i.done) || this.pendingFire >= 0) return;
    if (this.mode !== 'incident') this.setMode('incident');
    this.incidents = []; this.alerts = [];
    this.startCollision();
    this.pendingFire = this.T + 8;
    this.stage.flyTo({ target: [-30, 0, 4], dist: this.stage.mobile ? 190 : 125, polar: 0.88, az: 2.5 }, 1.4);
  }

  private mkIncident(id: 'P1' | 'P2', kind: 'collision' | 'fire', title: string, jid: string, where: string, x: number, z: number, recipients: string[]): Incident {
    const inc: Incident = { id, kind, title, jid, where, t0: this.T, step: -1, x, z, done: false, startedAt: Date.now(), recipients, refs: {}, units: [], events: [] };
    this.incidents.push(inc); this.incidents.sort((a, b) => (a.id < b.id ? -1 : 1));
    return inc;
  }

  private startCollision() {
    const wb0 = lane('ampang', -1, 0), wb1 = lane('ampang', -1, 1);
    const inc = this.mkIncident('P2', 'collision', 'Road collision', 'JCT-01', 'Jalan Ampang westbound, JCT-01 approach', -29, 4.4,
      ['NG MERS 999 coordination', 'Hospital Sektor KL EMS', 'PDRM Traffic', 'DBKL Tow']);
    this.selected = 'P2';
    this.traffic.clearRange([wb0, wb1], sAt(wb0, -18), sAt(wb0, -40));
    const a = this.traffic.spawn(wb0, sAt(wb0, -30.5), 'sedan', 'crash')!; a.pose = { x: -30.5, z: 3.3, yaw: Math.PI + 0.42 };
    const b = this.traffic.spawn(wb1, sAt(wb1, -27.2), 'suv', 'crash')!; b.pose = { x: -27.2, z: 5.5, yaw: Math.PI - 0.95 };
    for (const v of [a, b]) { v.color = v === a ? '#f4f4f1' : '#2856b8'; this.traffic.fleet.body.get(v.type)!.setColorAt(v.slot, new THREE.Color(v.color)); this.traffic.fleet.body.get(v.type)!.instanceColor!.needsUpdate = true; }
    this.crash = [a, b];
    this.rings.burst(-29, 0.3, 4.4, '#ffffff', 16, 0.9);
    const cam = this.cam('JCT-01', c => c.dir.x > 0.9);
    this.cov.alert(cam.id, true); this.uplink(cam.pos);
    const U = this.units;
    inc.events = [
      { at: 40, done: false, fn: () => { U['AMB-01'].go([[-24, 6.3], [-38, 6.3], [-43.05, 12], [-41.5, 17.4], [-30, 17.4]], 'returning', true, () => { U['AMB-01'].status = 'done'; U['AMB-01'].sirens = false; this.push('AMB-01 handed the patient to Hospital Sektor KL ED', 'ok'); }, 11); this.push('AMB-01 leaving with the patient → Hospital Sektor KL ED', 'info'); } },
      { at: 44, done: false, fn: () => { U['TOW-01'].go([[116, 9.7], [-8, 9.7], [-18, 5.2], [-23.5, 4.4]], 'enroute', true, () => { U['TOW-01'].status = 'onscene'; }, 16); this.push('DBKL Tow 07 dispatched', 'info'); } },
      { at: 57, done: false, fn: () => { for (const v of this.crash) if (this.traffic.vehicles.includes(v)) this.traffic.remove(v); this.crash = []; this.push('Vehicles removed by Tow 07', 'ok'); } },
      { at: 58, done: false, fn: () => { U['TOW-01'].go([[-23.5, 4.4], [-36, 2.9], [-116, 2.9]], 'returning', false, () => U['TOW-01'].hide(), 13); } },
    ];
    this.push('Edge-AI · CAM at JCT-01: two tracks converged and stopped', 'bad');
  }

  private startFire() {
    const at = this.world.firePoint;
    const inc = this.mkIncident('P1', 'fire', 'Substation fire', 'JCT-03', 'Pencawang 132 kV, Jalan Sultan Ismail', at.x, at.z,
      ['NG MERS 999 coordination', 'JBPM / Bomba', 'TNB control centre', 'PDRM perimeter', 'Hospital EMS standby']);
    this.selected = 'P1';
    this.fire.target = 1;
    const cam = this.cam('JCT-03', c => c.dir.z < -0.9);
    this.cov.alert(cam.id, true); this.uplink(cam.pos);
    const U = this.units;
    inc.events = [
      { at: 37, done: false, fn: () => { inc.refs.tnb = fmtRef('TNB-ISO-'); this.alert('TNB', `Supply isolated at Pencawang 132 kV · ${inc.refs.tnb}`, 'CONFIRMED', 'P1'); this.push('TNB control: supply isolated — safe to apply water', 'ok'); } },
      { at: 38, done: false, fn: () => { const p = U['FIRE-01'].pos; this.fire.aim(new THREE.Vector3(p.x + 1, 3.4, p.z)); this.fire.water = 1; this.fire.target = 0.45; this.push('Bomba 01: water on the transformer', 'info'); } },
      { at: 47, done: false, fn: () => { this.fire.target = 0; } },
      { at: 55, done: false, fn: () => { this.fire.water = 0; } },
    ];
    this.push('Edge-AI · smoke + flame region at the 132 kV substation (JCT-03)', 'bad');
    this.stage.flyTo(this.stage.mobile ? HOME.incident.mob : HOME.incident.desk, 1.6);
  }

  private enter(inc: Incident, k: number) {
    const U = this.units; const col = inc.kind === 'fire';
    switch (k) {
      case 0: break;
      case 1: this.push(`AI assessing ${inc.id} · ${OBS[inc.kind][2].toLowerCase()}`, 'ai'); break;
      case 2: {
        if (!col) {
          const wb0 = lane('ampang', -1, 0), wb1 = lane('ampang', -1, 1);
          this.traffic.closures.push({ lanes: [wb0, wb1], s0: sAt(wb0, 9), s1: sAt(wb0, -37.5) });
          const pts: [number, number][] = [];
          for (let i = 0; i <= 5; i++) { const t = i / 5; pts.push([10 - t * 12, 1.7 + t * 6.2]); }
          for (let x = -5.5; x > -37; x -= 3.6) pts.push([x, 7.95]);
          for (let z = 1.7; z < 7.9; z += 2.1) pts.push([-37.6, z]);
          this.setCones('P2', pts);
          this.vms('VMS-E', 'KEMALANGAN 150M', 'ACCIDENT · KEEP LEFT', '#ff4d3d');
          this.push('P2 confirmed · lanes 1–2 closed · traffic merges into lane 3', 'warn');
        } else {
          const sb1 = lane('sultan', 1, 1);
          this.traffic.closures.push({ lanes: [sb1], s0: sAt(sb1, -48), s1: sAt(sb1, -16) });
          const pts: [number, number][] = [];
          for (let i = 0; i <= 3; i++) pts.push([54.4 - i * 1.0, -52 + i * 3]);
          for (let z = -41; z < -16; z += 3.4) pts.push([51.3, z]);
          this.setCones('P1', pts);
          this.vms('VMS-W', 'KEBAKARAN · JLN SULTAN ISMAIL', 'GUNA JLN PINANG', '#ff4d3d');
          this.push('P1 confirmed · fire perimeter · Jln Sultan Ismail kerb lane closed', 'warn');
        }
        break;
      }
      case 3: {
        inc.refs.mers = fmtRef('MERS');
        this.alert('MERS 999', `${inc.title} · ${inc.where} · ${inc.refs.mers}`, 'ACKNOWLEDGED', inc.id);
        if (!col) {
          this.alert('VMS', 'VMS-E: "KEMALANGAN 150M · ACCIDENT · KEEP LEFT"', 'LIVE', inc.id);
          this.alert('CELL', 'Cell broadcast: crash at Jalan Ampang, expect delays, keep left', 'DELIVERED', inc.id);
          this.alert('WAZE', 'Closure pushed to Waze & Google Maps: Jalan Ampang lanes 1–2', 'SENT', inc.id);
          this.alert('HOSP', 'Hospital Sektor KL ED: possible injury, 1 patient, ETA 3 min', 'READY', inc.id);
        } else {
          this.alert('TNB', 'Isolation request for Pencawang 132 kV, transformer T2', 'SENT', inc.id);
          this.alert('CELL', 'Cell broadcast: fire at Jalan Sultan Ismail substation, avoid the area', 'DELIVERED', inc.id);
          this.alert('VMS', 'VMS-W: "KEBAKARAN · GUNA JLN PINANG"', 'LIVE', inc.id);
        }
        for (let i = 0; i < 3; i++) setTimeout(() => this.rings.burst(inc.x, 0.4, inc.z, '#7b3fe4', col ? 85 : 70, 2.6), i * 700);
        this.uplink(new THREE.Vector3(inc.x, 3, inc.z));
        this.push(`${inc.id} · MERS 999 ${inc.refs.mers} · alerts out on 4 channels`, 'net');
        break;
      }
      case 4: {
        if (!col) {
          inc.units = ['AMB-01', 'PDRM-01'];
          U['AMB-01'].go([[-10, 24], [-2, 24], [-2, 13.5], [-7, 7.6], [-13, 6.3], [-23.5, 6.3]], 'enroute', true, () => { U['AMB-01'].status = 'onscene'; this.push('AMB-01 on scene at JCT-01', 'ok'); }, 7);
          U['PDRM-01'].go([[66, -75.4], [66, -66], [60, -60.35], [52, -60.35], [49.65, -55], [49.65, -6], [44, 2.9], [-4, 2.9], [-13, 4.4]], 'enroute', true, () => { U['PDRM-01'].status = 'onscene'; this.push('PDRM Trafik 1 on scene, holding the closure', 'ok'); }, 15);
          this.push('Dispatched AMB-01 (0.3 km) + PDRM Trafik 1', 'info');
        } else {
          inc.units = ['FIRE-01', 'AMB-02'];
          U['FIRE-01'].go([[-80, -77], [-80, -70], [-74, -66.95], [44, -66.95], [49.65, -60], [49.65, -35], [54, -30], [66, -30]], 'enroute', true, () => { U['FIRE-01'].status = 'onscene'; this.push('Bomba 01 on scene inside the substation yard', 'ok'); }, 15);
          U['AMB-02'].go([[1, 24.6], [30, 24.6], [38, 22], [43.05, 13], [43.05, -24]], 'enroute', true, () => { U['AMB-02'].status = 'onscene'; U['AMB-02'].sirens = false; this.push('AMB-02 on standby outside the substation', 'ok'); }, 12);
          this.push('Dispatched Bomba 01 + AMB-02 standby', 'info');
        }
        break;
      }
      case 5: {
        if (!col) { inc.refs.pdrm = fmtRef('PDRM-RPT-'); this.alert('PDRM', `Police report ${inc.refs.pdrm} filed with evidence pack`, 'FILED', inc.id); }
        else this.alert('PDRM', 'Perimeter control requested at Jalan Sultan Ismail', 'SENT', inc.id);
        break;
      }
      case 6: this.push(`${inc.id} · recovery under way`, 'info'); break;
      case 7: this.push(`${inc.id} · AI verified: ${col ? 'no flame, smoke clearing' : 'lanes clear of debris and people'}`, 'ok'); break;
      case 8: {
        if (!col) {
          this.traffic.closures = this.traffic.closures.filter(c => !c.lanes.includes(lane('ampang', -1, 0)));
          this.setCones('P2', null); this.vmsReset('VMS-E');
          U['PDRM-01'].go([[-13, 4.4], [-26, 2.9], [-116, 2.9]], 'returning', false, () => U['PDRM-01'].hide(), 13);
          this.push('JCT-01 reopened · VMS cleared', 'ok');
        } else {
          this.traffic.closures = this.traffic.closures.filter(c => !c.lanes.includes(lane('sultan', 1, 1)));
          this.setCones('P1', null); this.vmsReset('VMS-W');
          U['FIRE-01'].go([[66, -30], [70, -24], [70, -14], [74, -9.7], [116, -9.7]], 'returning', false, () => U['FIRE-01'].hide(), 12);
          U['AMB-02'].go([[43.05, -24], [43.05, -104]], 'returning', false, () => U['AMB-02'].hide(), 12);
          this.push('Substation perimeter released', 'ok');
        }
        break;
      }
      case 9: {
        inc.done = true; this.resolved++;
        this.rings.unmark(inc.id); this.labels.remove('inc-' + inc.id);
        const cam = inc.kind === 'fire' ? this.cam('JCT-03', c => c.dir.z < -0.9) : this.cam('JCT-01', c => c.dir.x > 0.9);
        this.cov.alert(cam.id, false);
        for (const u of inc.units) if (this.units[u].status === 'onscene') this.units[u].status = 'done';
        this.push(`${inc.id} ${inc.title} closed · ${Math.round(INC_AT[9])} s end-to-end`, 'ok');
        if (this.incidents.every(i => i.done)) setTimeout(() => { if (this.mode === 'incident' && this.incidents.every(i => i.done)) this.parkAll(); }, 4000);
        break;
      }
    }
    this.version++;
  }

  // ───────────────────────── frame ─────────────────────────
  update(dtReal: number, time: number) {
    const dt = Math.min(dtReal, 0.05) * this.rate * this.slow;
    this.T += dt;
    this.traffic.update(dt);
    for (const u of Object.values(this.units)) u.update(dt, time);
    this.fire.update(dt, time);
    this.rings.update(dt);

    if (this.pendingFire >= 0 && this.T >= this.pendingFire) { this.pendingFire = -1; this.startFire(); }
    for (const inc of this.incidents) {
      if (inc.done) continue;
      const rel = this.T - inc.t0;
      let k = 0; for (let i = 0; i < INC_AT.length; i++) if (rel >= INC_AT[i]) k = i;
      while (inc.step < k) { inc.step++; this.enter(inc, inc.step); }
      for (const e of inc.events) if (!e.done && rel >= e.at) { e.done = true; e.fn(); }
      if (inc.done) continue;
      // marker + label
      const colr = inc.step >= 7 ? '#0e7a4b' : inc.kind === 'fire' ? '#ff4d1a' : '#ff2d3d';
      this.rings.unmark(inc.id + (inc.step >= 7 ? '' : 'v')); this.rings.marker(inc.id + (inc.step >= 7 ? 'v' : ''), inc.x, inc.z, colr, inc.kind === 'fire' ? 13 : 10);
      if (inc.step >= 7) this.rings.unmark(inc.id);
      this.labels.set('inc-' + inc.id, () => new THREE.Vector3(inc.x, inc.kind === 'fire' ? 13 : 7, inc.z),
        `<span class="pri p${inc.id === 'P1' ? 1 : 2}">${inc.id}</span><div><b>${inc.title}</b><small>${inc.jid} · ${INC_STEPS[inc.step]}</small></div>`, `inc ${inc.step >= 7 ? 'ok' : inc.kind}`);
    }
    for (const id of ['P1v', 'P2v']) if (!this.incidents.find(i => i.id + 'v' === id && !i.done)) this.rings.unmark(id);

    this.updateSpeed(dt);
    this.updateWrong(dt);
    this.updateWorks();
    this.peds.update(dt);
    this.site.update(dt, time);

    // unit tags
    for (const u of Object.values(this.units)) {
      const show = u.visible && (u.status === 'enroute' || u.status === 'onscene' || u.status === 'returning');
      if (show) {
        const eta = u.status === 'enroute' ? `ETA ${Math.ceil(u.eta())} s` : u.status === 'onscene' ? 'on scene' : 'returning';
        this.labels.set('u-' + u.id, () => new THREE.Vector3(u.pos.x, 5.2, u.pos.z), `<b>${u.id}</b><small>${eta}</small>`, 'unit ' + u.kind);
      } else this.labels.remove('u-' + u.id);
    }

    // ambient AI chatter in normal mode
    if (this.mode === 'normal' && this.T > this.nextAmbient) {
      this.nextAmbient = this.T + 9 + Math.random() * 8;
      const j = JUNCTIONS[Math.floor(Math.random() * 4)];
      const n = this.traffic.near(j.x, j.z, 45).length;
      const msgs = [
        `${j.id} · ${n} vehicles tracked · flow normal`,
        `${j.id} · queue ${Math.max(1, Math.round(n / 3))} veh · green extended +3 s`,
        `${j.id} · pedestrian crossing clear · no conflicts`,
        `Edge model heartbeat · 14/14 cameras · 5G latency 9 ms`,
      ];
      this.push(msgs[Math.floor(Math.random() * msgs.length)], Math.random() < 0.3 ? 'net' : 'ai');
    }
  }

  /** Draw AI boxes for everything a camera can see. */
  updateVision() {
    const vis = this.vision; vis.begin();
    if (!vis.enabled) { vis.end(); return; }
    const cams = this.world.cams;
    for (const v of this.traffic.vehicles) {
      let seen = v.role !== 'traffic';
      if (!seen) for (const c of cams) {
        const dx = v.x - c.pos.x, dz = v.z - c.pos.z; const d = Math.hypot(dx, dz);
        if (d < c.range && d > 2 && (dx * c.dir.x + dz * c.dir.z) / d > Math.cos(c.fov / 2 + 0.08)) { seen = true; break; }
      }
      if (!seen) continue;
      const col = v.role === 'crash' ? VCOL.bad : v.role === 'speeder' ? (this.speed && this.speed.step >= 1 ? VCOL.bad : VCOL.sel)
        : v.role === 'wrongway' ? (this.wrong && this.wrong.step >= 0 && !this.wrong.done ? VCOL.bad : VCOL.sel) : v.role === 'works' ? VCOL.sel : VCOL.track;
      const h = v.type === 'bus' ? 3.4 : v.type === 'suv' || v.type === 'mpv' ? 1.95 : 1.65;
      vis.add(v.x, v.z, v.yaw, v.len, v.width, h, col);
    }
    for (const u of Object.values(this.units)) if (u.visible && u.status !== 'standby' && u.status !== 'done') vis.add(u.pos.x, u.pos.z, u.model.group.rotation.y, u.model.len, 2.2, 2.6, VCOL.unit);
    // people the AI flags: the road-works crew
    const wc = this.worksC;
    if (wc && wc.step >= 0 && !wc.done) for (const p of this.peds.list) if (p.kind === 'worker') vis.add(p.x, p.z, p.yaw, 0.7, 0.7, 2.0, wc.step >= 2 ? VCOL.sel : VCOL.bad, 0.2);
    vis.end();
  }

  /** Events that are live right now (for the top bar). */
  activeCount() {
    return this.incidents.filter(i => !i.done).length + (this.wrong && this.wrong.step >= 0 && !this.wrong.done ? 1 : 0) + (this.worksC && this.worksC.step >= 0 && !this.worksC.done ? 1 : 0);
  }

  /** Live junction status for the UI and tags. */
  junctions() {
    return JUNCTIONS.map(j => {
      const near = this.traffic.near(j.x, j.z, 42).filter(v => !v.pose);
      const avg = near.length ? near.reduce((a, v) => a + v.v, 0) / near.length * 3.6 : 0;
      const ew = this.traffic.signals.phase(j.id, 'x'), ns = this.traffic.signals.phase(j.id, 'z');
      const inc = this.incidents.find(i => i.jid === j.id && !i.done);
      const spd = this.speed && !this.speed.done && j.id === 'JCT-01';
      const ww = this.wrong && this.wrong.step >= 0 && !this.wrong.done && j.id === 'JCT-03';
      const wk = this.worksC && this.worksC.step >= 0 && !this.worksC.done && j.id === 'JCT-01';
      const status = inc ? (inc.kind === 'fire' ? 'fire' : 'incident') : ww ? 'wrongway' : wk ? 'works' : spd ? 'speeding' : 'clear';
      const S = this.traffic.signals;
      return { ...j, count: near.length, avg, ew, ns, status, held: S.hold.has(j.id), remEW: S.remaining(j.id, 'x'), remNS: S.remaining(j.id, 'z'),
        walkEW: this.peds.walking(j.id, 'x'), walkNS: this.peds.walking(j.id, 'z') };
    });
  }
}

/** LED dot-matrix VMS sign. */
export function drawVMS(b: VmsBoard, l1: string, l2: string, col: string) {
  const g = b.ctx; const W = g.canvas.width, H = g.canvas.height;
  g.fillStyle = '#07080a'; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = col; g.shadowBlur = 16; g.fillStyle = col;
  const fit = (t: string, max: number, size: number) => { let s = size; g.font = `700 ${s}px "Geist Mono", monospace`; while (g.measureText(t).width > max && s > 20) { s -= 2; g.font = `700 ${s}px "Geist Mono", monospace`; } };
  fit(l1, W * 0.92, 88); g.fillText(l1, W / 2, H * 0.32);
  fit(l2, W * 0.92, 70); g.fillText(l2, W / 2, H * 0.73);
  g.shadowBlur = 0;
  // dot matrix mask
  g.fillStyle = 'rgba(0,0,0,0.55)';
  for (let y = 0; y < H; y += 6) g.fillRect(0, y, W, 2);
  for (let x = 0; x < W; x += 6) g.fillRect(x, 0, 2, H);
  b.tex.needsUpdate = true;
}

export type { Lane };
