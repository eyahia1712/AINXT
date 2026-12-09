import * as THREE from 'three';
import { Director, Mode, SPEED_STEPS, WRONG_STEPS, WORKS_STEPS, TRIAGE, INC_STEPS, INC_AT, OBS, COPY, Incident } from './scenario';
import { Stage } from './stage';

// ───────────────────────── icons (24px stroke, lucide-style) ─────────────────────────
const P: Record<string, string> = {
  car: '<path d="M19 17h2v-4.5l-2.2-5.2A2 2 0 0 0 17 6H7a2 2 0 0 0-1.8 1.3L3 12.5V17h2"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/><path d="M3 12.5h18"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  siren: '<path d="M7 18v-6a5 5 0 1 1 10 0v6"/><path d="M5 21a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v1H5z"/><path d="M21 12h1M18.5 4.5 18 5M2 12h1M12 2v1M4.93 4.93l.71.71"/>',
  cam: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
  tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
  replay: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3 .5 1 1.5 2.3 2.5 2.5z"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  ambulance: '<path d="M10 10H6M8 8v4"/><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.28a1 1 0 0 0-.68-.95l-1.9-.64a1 1 0 0 1-.6-.53l-1.5-3.3A1 1 0 0 0 16.4 8H14"/><path d="M8 18h7"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  police: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  fire: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3 .5 1 1.5 2.3 2.5 2.5z"/>',
  tow: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  radio: '<path d="M4.9 19.1a10 10 0 0 1 0-14.2M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M19.1 4.9a10 10 0 0 1 0 14.2"/><circle cx="12" cy="12" r="2"/>',
  doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  chev: '<path d="m15 18-6-6 6-6"/>',
  noentry: '<circle cx="12" cy="12" r="9"/><path d="M7.5 12h9"/>',
  cone: '<path d="M9.3 6.2a4.55 4.55 0 0 0 5.4 0"/><path d="M7.9 10.7c.9.8 2.4 1.3 4.1 1.3s3.2-.5 4.1-1.3"/><path d="M13.9 3.5a1.93 1.93 0 0 0-3.8-.1l-3 10c-.1.2-.1.4-.1.6 0 1.7 2.2 3 5 3s5-1.3 5-3c0-.2 0-.4-.1-.5Z"/><path d="m7.5 12.2-4.7 2.7c-.5.3-.8.7-.8 1.1s.3.8.8 1.1l7.6 4.5c.9.5 2.1.5 3 0l7.6-4.5c.7-.3 1-.7 1-1.1s-.3-.8-.8-1.1l-4.7-2.8"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65M22 12.65l-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
};
export const icon = (k: string, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k] ?? ''}</svg>`;

const fmtT = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour12: false, timeZone: 'Asia/Kuala_Lumpur' });
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const TITLES: Record<Mode, [string, string]> = {
  normal: ['Safer junctions, seen live.', 'Edge-AI cameras on every signal pole watch four junctions. When something goes wrong, U-Shield confirms it, warns drivers and sends the right team — in seconds.'],
  speed: ['Speeding, proven automatically.', 'Two timing lines measure average speed, the camera reads the plate on the pole, and an officer signs off. No roadblock, no chase.'],
  wrongway: ['Wrong way, caught in seconds.', 'A car enters Jalan Ampang against the traffic. The edge AI spots the direction in under a second, warns everyone ahead, turns the lights red and sends the police.'],
  works: ['Lane blocked? Everyone knows early.', 'A road-works crew starts drilling in a live lane. U-Shield sees people in the road, protects the crew, moves drivers over early and retimes the lights so the queue never jams the junction.'],
  incident: ['Two emergencies. Who goes first?', 'A collision and a substation fire, eight seconds apart. The AI scores both, explains its choice, and sends the right team to each at the same time.'],
};

export interface UIHooks { coverage: (on: boolean) => void; labels: (on: boolean) => void; night: (on: boolean) => void }

export class UI {
  panel = document.getElementById('panel')!;
  sheet = document.getElementById('sheet')!;
  left = document.getElementById('left')!;
  private ver = -1; private logTop: unknown = null; private mode: Mode | null = null;
  private night = false; private rateIdx = 0;
  private toastT = 0;
  private jpos = new Map<string, THREE.Vector3>();

  constructor(private d: Director, private stage: Stage, private hooks: UIHooks) {
    document.querySelectorAll<HTMLElement>('.ic[data-i]').forEach(e => { e.innerHTML = icon(e.dataset.i!); });
    document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b => b.addEventListener('click', () => {
      const m = b.dataset.mode as Mode;
      // a scenario needs its controls: bring the right panel back if it was closed
      if (m !== 'normal' && document.body.classList.contains('r-off')) document.getElementById('tab-r')!.click();
      if (m === d.mode) { d.home(); return; }
      d.setMode(m); this.sheetState(this.isMobile() ? 'peek' : 'full');
    }));
    // tools
    document.querySelectorAll<HTMLButtonElement>('#tools button').forEach(b => b.addEventListener('click', () => this.tool(b.dataset.t!, b)));
    const todM = document.getElementById('tod-m')!; todM.innerHTML = icon('moon', 17);
    todM.addEventListener('click', () => this.tool('tod', document.querySelector('#tools [data-t="tod"]') as HTMLButtonElement));
    // collapse tabs (desktop): slide a panel off-screen and back
    const tabL = document.getElementById('tab-l')!, tabR = document.getElementById('tab-r')!;
    tabL.querySelector('.chev')!.innerHTML = icon('chev', 16); tabR.querySelector('.chev')!.innerHTML = icon('chev', 16);
    const flip = (side: 'l' | 'r') => {
      const off = document.body.classList.toggle(side + '-off');
      const t = side === 'l' ? tabL : tabR;
      t.title = off ? 'Show panel' : 'Hide panel'; t.setAttribute('aria-label', (off ? 'Show ' : 'Hide ') + (side === 'l' ? 'left' : 'right') + ' panel');
      for (const ms of [30, 160, 320, 520]) setTimeout(() => this.updateCover(), ms);
    };
    tabL.addEventListener('click', () => flip('l'));
    tabR.addEventListener('click', () => flip('r'));
    // panel actions (delegated)
    this.panel.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]'); if (!t) return;
      const a = t.dataset.act!;
      if (a === 'speed') { d.triggerSpeed(); if (this.isMobile()) this.sheetState('peek'); }
      else if (a === 'incident') { d.triggerIncident(); if (this.isMobile()) this.sheetState('peek'); }
      else if (a === 'go-speed') { d.setMode('speed'); }
      else if (a === 'wrong') { d.triggerWrong(); if (this.isMobile()) this.sheetState('peek'); }
      else if (a === 'works') { d.triggerWorks(); if (this.isMobile()) this.sheetState('peek'); }
      else if (a === 'go-wrong') { d.setMode('wrongway'); }
      else if (a === 'go-works') { d.setMode('works'); }
      else if (a === 'go-incident') { d.setMode('incident'); }
      else if (a === 'sel') { d.selected = t.dataset.id as 'P1' | 'P2'; this.ver = -1; const inc = d.incidents.find(i => i.id === d.selected); if (inc) stage.flyTo({ target: [inc.x, 0, inc.z], dist: (inc.kind === 'fire' ? 130 : 115) * (this.isMobile() ? 1.6 : 1), polar: 0.88, az: inc.kind === 'fire' ? 2.2 : 2.5 }, 1.4); }
      else if (a === 'jct') { const j = d.junctions().find(q => q.id === t.dataset.id)!; stage.flyTo({ target: [j.x, 0, j.z], dist: 95, polar: 0.95, az: stage.getView().az }, 1.3); if (this.isMobile()) this.sheetState('peek'); }
      else if (a === 'reset') { d.setMode(d.mode); }
    });
    // bottom sheet gestures (mobile)
    const grip = document.getElementById('grip')!;
    let y0 = 0, dy = 0, drag = false, moved = false;
    const down = (e: PointerEvent) => { if (!this.isMobile()) return; drag = true; moved = false; y0 = e.clientY; dy = 0; this.sheet.classList.add('drag'); try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic */ } };
    const move = (e: PointerEvent) => { if (!drag) return; dy = e.clientY - y0; if (Math.abs(dy) > 6) moved = true; this.sheet.style.setProperty('--dy', `${dy}px`); };
    const up = () => {
      if (!drag) return; drag = false; this.sheet.classList.remove('drag'); this.sheet.style.setProperty('--dy', '0px');
      if (!moved) this.sheetState(this.sheet.classList.contains('full') ? 'peek' : 'full');
      else if (dy < -40) this.sheetState('full'); else if (dy > 40) this.sheetState(this.sheet.classList.contains('full') ? 'peek' : 'min');
    };
    grip.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    this.panel.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('.p-head') && this.isMobile()) down(e); });
    addEventListener('resize', () => { this.sheetState(this.isMobile() ? (this.sheet.classList.contains('full') ? 'full' : 'peek') : 'full'); this.updateCover(); });
    this.sheetState(this.isMobile() ? 'peek' : 'full');
    setInterval(() => this.live(), 200);
  }

  isMobile() { return innerWidth <= 820; }

  sheetState(s: 'min' | 'peek' | 'full') {
    this.sheet.classList.remove('min', 'peek', 'full'); this.sheet.classList.add(s);
    document.body.classList.toggle('sheet-full', s === 'full' && this.isMobile());
    this.measurePeek();
    setTimeout(() => this.updateCover(), 30); setTimeout(() => this.updateCover(), 420);
  }

  private measurePeek() {
    const head = this.panel.querySelector<HTMLElement>('.peek-area');
    const h = head ? head.getBoundingClientRect().height + 30 : 200;
    const v = `${Math.round(Math.min(h, innerHeight * 0.48))}px`;
    this.sheet.style.setProperty('--peek', v); document.body.style.setProperty('--peek', v);
  }

  updateCover() {
    const c = this.stage.cover;
    if (this.isMobile()) {
      c.l = 0; c.r = 0;
      c.t = this.left.getBoundingClientRect().bottom;
      const top = this.sheet.getBoundingClientRect().top;
      c.b = Math.max(0, innerHeight - top);
    } else {
      c.l = Math.max(0, this.left.getBoundingClientRect().right); c.r = Math.max(0, innerWidth - this.sheet.getBoundingClientRect().left);
      c.t = Math.max(0, document.getElementById('kpis')!.getBoundingClientRect().bottom); c.b = 64;
    }
  }

  toast(msg: string) {
    const t = document.getElementById('toast')!; t.textContent = msg; t.classList.add('on');
    clearTimeout(this.toastT); this.toastT = window.setTimeout(() => t.classList.remove('on'), 2600);
  }

  private tool(k: string, b: HTMLButtonElement) {
    if (k === 'cov') { b.classList.toggle('on'); this.hooks.coverage(b.classList.contains('on')); this.toast(b.classList.contains('on') ? 'AI camera coverage on' : 'Coverage hidden'); }
    else if (k === 'lbl') { b.classList.toggle('on'); this.hooks.labels(b.classList.contains('on')); }
    else if (k === 'tod') {
      this.night = !this.night; b.classList.toggle('on', this.night); this.hooks.night(this.night);
      const ic = this.night ? 'sun' : 'moon';
      b.querySelector('.ic')!.innerHTML = icon(ic); b.querySelector('em')!.textContent = this.night ? 'Day' : 'Night';
      document.getElementById('tod-m')!.innerHTML = icon(ic, 17);
    } else if (k === 'rate') {
      const R = [1, 2, 4]; this.rateIdx = (this.rateIdx + 1) % R.length; this.d.rate = R[this.rateIdx];
      b.querySelector('.rate')!.textContent = `${R[this.rateIdx]}×`; b.classList.toggle('on', this.rateIdx > 0);
      this.toast(`Simulation ${R[this.rateIdx]}× speed`);
    } else if (k === 'home') this.d.home(1.2);
  }

  // ───────────────────────── render ─────────────────────────
  frame() {
    const d = this.d;
    if (d.version !== this.ver || d.mode !== this.mode) {
      const modeChanged = d.mode !== this.mode;
      this.ver = d.version; this.mode = d.mode;
      const sc = this.panel.scrollTop;
      this.panel.innerHTML = this.build();
      this.panel.scrollTop = modeChanged ? 0 : sc;
      this.panel.querySelectorAll<HTMLElement>('.ic[data-i]').forEach(e => { e.innerHTML = icon(e.dataset.i!, Number(e.dataset.s ?? 16)); });
      document.querySelectorAll<HTMLButtonElement>('#modes button').forEach(b => b.classList.toggle('on', b.dataset.mode === d.mode));
      const [t, s] = TITLES[d.mode]; document.getElementById('title')!.textContent = t; document.getElementById('sub')!.textContent = s;
      document.body.dataset.mode = d.mode;
      this.logTop = null; this.measurePeek(); this.live();
      if (modeChanged) setTimeout(() => this.updateCover(), 30);
    }
    if (d.log[0] !== this.logTop) { this.logTop = d.log[0]; this.renderLog(); }
  }

  private renderLog() {
    const el = this.panel.querySelector('.log ul'); if (!el) return;
    el.innerHTML = this.d.log.slice(0, 14).map(l => `<li class="k-${l.kind}"><time>${fmtT(l.at)}</time><span>${esc(l.text)}</span></li>`).join('');
  }

  private build() {
    const d = this.d;
    const log = `<section class="block log"><div class="b-head"><span class="eyebrow">Event log</span><span class="chip ghost">MYT</span></div><ul></ul></section>`;
    if (d.mode === 'normal') return this.buildNormal() + log;
    if (d.mode === 'speed') return this.buildSpeed() + log;
    if (d.mode === 'wrongway') return this.buildWrong() + log;
    if (d.mode === 'works') return this.buildWorks() + log;
    return this.buildIncident() + log;
  }

  private head(eyebrow: string, chip: string, h: string, p: string, cta: string) {
    return `<div class="peek-area"><div class="p-head"><span class="eyebrow">${eyebrow}</span><span class="chip">${chip}</span></div><h2>${h}</h2><p class="lead">${p}</p>${cta}</div>`;
  }

  private buildNormal() {
    const d = this.d;
    const rows = d.junctions().map(j => `
      <button class="jrow" data-act="jct" data-id="${j.id}">
        <span class="sig"><i data-live="sig:${j.id}:x"></i><i data-live="sig:${j.id}:z"></i></span>
        <span class="jname"><b>${j.id}</b><small>${j.name}</small></span>
        <span class="jnum"><b data-live="jc:${j.id}">0</b><small>veh</small></span>
        <span class="jnum"><b data-live="ja:${j.id}">0</b><small>km/h</small></span>
        <span class="st" data-live="js:${j.id}">CLEAR</span>
      </button>`).join('');
    return this.head('Normal traffic', '<i class="pulse"></i>Live', 'Four junctions. Every car seen.',
      'Each box on the map is a vehicle the edge AI is tracking right now. Tap a junction to fly there.',
      `<div class="mini-steps"><span class="on">Sense</span><span class="on">Understand</span><span>Act</span><span>Learn</span></div>`) +
      `<section class="block"><div class="b-head"><span class="eyebrow">Junctions</span><span class="chip ghost">EW · NS</span></div><div class="jlist">${rows}</div></section>
      <section class="block try"><div class="b-head"><span class="eyebrow">Run a scenario</span></div>
        <button class="tile" data-act="go-speed"><span class="ic" data-i="gauge" data-s="20"></span><span><b>Speed enforcement</b><small>A driver does 87 in a 50 zone</small></span><span class="ic" data-i="arrow"></span></button>
        <button class="tile" data-act="go-wrong"><span class="ic" data-i="noentry" data-s="20"></span><span><b>Wrong-way driver</b><small>A car enters Jalan Ampang against traffic</small></span><span class="ic" data-i="arrow"></span></button>
        <button class="tile" data-act="go-works"><span class="ic" data-i="cone" data-s="20"></span><span><b>Lane block</b><small>A road-works crew drills in a live lane</small></span><span class="ic" data-i="arrow"></span></button>
        <button class="tile" data-act="go-incident"><span class="ic" data-i="siren" data-s="20"></span><span><b>Multi-incident response</b><small>Collision + substation fire · who goes first?</small></span><span class="ic" data-i="arrow"></span></button>
      </section>`;
  }

  private buildSpeed() {
    const d = this.d; const c = d.speed;
    const running = !!c && !c.done;
    const cta = running
      ? (c!.step < 3 ? `<button class="btn black busy" disabled><span class="spin"></span>Tracking <b data-live="spd-now">--</b> km/h</button>`
        : `<button class="btn black busy" disabled><span class="spin"></span>${c!.step === 3 ? 'Sealing evidence pack…' : 'Officer reviewing evidence…'}</button>`)
      : `<button class="btn black" data-act="speed"><span class="ic" data-i="${c ? 'replay' : 'play'}"></span>${c ? 'Run again' : 'Simulate speeding vehicle'}</button>`;
    const step = c ? c.step : -1;
    const steps = SPEED_STEPS.map((s, i) => {
      const st = i < step || (c?.done && i <= step) ? 'done' : i === step ? 'on' : '';
      return `<li class="${st}"><i>${st === 'done' ? icon('check', 13) : i + 1}</i><div><b>${s.label}</b><small>${s.who}</small>${st === 'on' ? `<p>${s.desc}</p>` : ''}</div></li>`;
    }).join('');
    let ev = '';
    if (c && c.step >= 3) {
      const over = c.measured - c.limit;
      ev = `<section class="block evidence"><div class="b-head"><span class="eyebrow">Evidence pack</span><span class="chip red">Sealed</span></div>
        <figure class="photo">${c.photo ? `<img src="${c.photo}" alt="Evidence frame of ${c.plate}">` : '<div class="nophoto"></div>'}</figure>
        <div class="veh"><span class="plate">${c.plate}</span><span class="vdesc"><b>${c.color} ${c.model}</b><small>JCT-01 · Jalan Ampang eastbound</small></span></div>
        <div class="metrics"><div class="m red"><span>Speed</span><b>${c.measured}<small>km/h</small></b></div><div class="m"><span>Limit</span><b>${c.limit}<small>km/h</small></b></div><div class="m warn"><span>Over</span><b>+${over}<small>km/h</small></b></div><div class="m"><span>Risk</span><b>${c.risk}<small>/100</small></b></div></div>
      </section>`;
    }
    let sm = '';
    if (c && c.step >= 5) {
      sm = `<section class="block summon"><div class="b-head"><span class="eyebrow">JPJ summon</span><span class="chip ok">Issued</span></div>
        <dl><dt>Reference</dt><dd class="mono">${c.ref}</dd><dt>Offence</dt><dd>S.79(2) APJ 1987 · exceeding the speed limit</dd><dt>Fine</dt><dd><b>RM ${c.fine}</b> · ${c.points} demerit points</dd><dt>Sent to</dt><dd>Registered owner of ${c.plate} (MyJPJ)</dd></dl></section>`;
    }
    const list = d.summons.length > 1 ? `<section class="block"><div class="b-head"><span class="eyebrow">Summons today</span><span class="chip ghost">${d.summons.length}</span></div>${d.summons.map(s => `<div class="srow"><span class="plate sm">${s.plate}</span><span>${s.speed} km/h</span><span class="mono">${s.ref}</span><b>RM ${s.fine}</b></div>`).join('')}</section>` : '';
    return this.head('Speed enforcement', '50 km/h zone', 'One camera pair. Zero roadblocks.',
      'Watch the red car: the AI times it between the gantry and the junction, reads its plate and seals the evidence.', cta + this.progress(SPEED_STEPS.length, step, !!c?.done)) +
      `<section class="block"><div class="b-head"><span class="eyebrow">Workflow</span><span class="chip ghost">${c ? `Step ${Math.min(step + 1, 6)} / 6` : 'Ready'}</span></div><ol class="steps">${steps}</ol></section>` + ev + sm + list;
  }

  private stepList(S: { label: string; who: string; desc: string }[], step: number, done: boolean) {
    return S.map((s, i) => {
      const st = i < step || (done && i <= step) ? 'done' : i === step ? 'on' : '';
      return `<li class="${st}"><i>${st === 'done' ? icon('check', 13) : i + 1}</i><div><b>${s.label}</b><small>${s.who}</small>${st === 'on' ? `<p>${s.desc}</p>` : ''}</div></li>`;
    }).join('');
  }

  private buildWrong() {
    const d = this.d; const c = d.wrong;
    const running = !!c && !c.done; const step = c ? c.step : -1;
    const cta = running
      ? `<button class="btn black busy" disabled><span class="spin"></span>${step < 0 ? 'Tracking a new car…' : step < 4 ? `${WRONG_STEPS[step].label} · <b data-live="ww-spd">--</b> km/h` : c!.tStop < 0 ? 'Police on the way…' : 'Turning the driver around…'}</button>`
      : `<button class="btn black" data-act="wrong"><span class="ic" data-i="${c ? 'replay' : 'play'}"></span>${c ? 'Run again' : 'Simulate wrong-way driver'}</button>`;
    let res = '';
    if (c && c.step >= 2) {
      const f = (t: number) => t >= 0 ? `+${(t - c.tDetect).toFixed(1)}<small>s</small>` : '—';
      res = `<section class="block"><div class="b-head"><span class="eyebrow">Reaction time</span><span class="chip ${c.done ? 'ok' : 'red'}">${c.done ? 'Resolved' : 'Live'}</span></div>
        <div class="metrics"><div class="m"><span>Warned</span><b>${f(c.tWarn)}</b></div><div class="m"><span>Lights red</span><b>${f(c.tProtect)}</b></div><div class="m"><span>Stopped</span><b>${f(c.tStop)}</b></div><div class="m ${c.done ? '' : 'red'}"><span>Crashes</span><b>0</b></div></div>
        <ul class="obs" style="margin-top:10px">${['Heading 270° in a lane that flows 090°', 'Moving forward, not reversing or parking', 'Oncoming drivers warned before they see it', 'Police sent the exact live position over 5G'].map((o, n) => `<li class="${n <= Math.min(3, c.step - 1) ? 'ok' : ''}">${icon(n <= Math.min(3, c.step - 1) ? 'check' : 'eye', 13)}<span>${o}</span></li>`).join('')}</ul></section>`;
    }
    return this.head('Wrong-way detection', 'Jalan Ampang', 'Against the flow. Stopped safely.',
      'Watch the white car: it drives into the eastbound lanes from the wrong end. See how fast U-Shield reacts.', cta + this.progress(WRONG_STEPS.length, step, !!c?.done)) +
      `<section class="block"><div class="b-head"><span class="eyebrow">Workflow</span><span class="chip ghost">${c ? `Step ${Math.min(step + 1, 6)} / 6` : 'Ready'}</span></div><ol class="steps">${this.stepList(WRONG_STEPS, step, !!c?.done)}</ol></section>` + res;
  }

  private buildWorks() {
    const d = this.d; const c = d.worksC;
    const running = !!c && !c.done; const step = c ? c.step : -1;
    const cta = running
      ? `<button class="btn black busy" disabled><span class="spin"></span>${step < 0 ? 'Crew walking into the lane…' : WORKS_STEPS[step].label + '…'}</button>`
      : `<button class="btn black" data-act="works"><span class="ic" data-i="${c ? 'replay' : 'play'}"></span>${c ? 'Run again' : 'Simulate road works'}</button>`;
    let res = '';
    if (c && c.step >= 0) {
      res = `<section class="block"><div class="b-head"><span class="eyebrow">Traffic impact</span><span class="chip ${c.done ? 'ok' : 'orange'}">${c.done ? 'Reopened' : 'Live'}</span></div>
        <div class="metrics"><div class="m"><span>Lanes open</span><b>${c.done ? 3 : 2}<small>/3</small></b></div><div class="m"><span>Queue</span><b data-live="q-now">0</b></div><div class="m"><span>Peak</span><b data-live="q-peak">0</b></div><div class="m ${c.step >= 4 && !c.done ? 'warn' : ''}"><span>Green</span><b>${c.step >= 4 && !c.done ? '+8<small>s</small>' : '—'}</b></div></div>
        ${c.step >= 4 ? `<div class="now" style="margin-top:10px"><b>Prediction</b><p>Without new timings the queue would reach JCT-03 in about 3 minutes and block the junction box. With the extra green it stays short and the junction keeps moving.</p></div>` : ''}</section>`;
    }
    return this.head('Lane block · road works', 'Jalan Ampang WB', 'People in the lane. Traffic kept moving.',
      'A drainage crew starts drilling in lane 3. See how U-Shield protects them and keeps the queue short.', cta + this.progress(WORKS_STEPS.length, step, !!c?.done)) +
      `<section class="block"><div class="b-head"><span class="eyebrow">Workflow</span><span class="chip ghost">${c ? `Step ${Math.min(step + 1, 6)} / 6` : 'Ready'}</span></div><ol class="steps">${this.stepList(WORKS_STEPS, step, !!c?.done)}</ol></section>` + res;
  }

  /** AI triage: both incidents scored side by side, with the decision spelled out. */
  private triage() {
    const d = this.d;
    if (!d.incidents.length) return '';
    const card = (id: 'P1' | 'P2', first: boolean) => {
      const i = d.incidents.find(q => q.id === id); const T = TRIAGE[id];
      const title = id === 'P1' ? 'Substation fire' : 'Road collision';
      if (!i || i.step < 1) return `<div class="tri ${id.toLowerCase()} wait"><div class="tri-top"><span class="pri">${id}</span><b>${title}</b><span class="score">…</span></div><div class="bar"><i style="width:0"></i></div><small class="muted">${i ? 'Assessing frames…' : 'Watching the other cameras…'}</small></div>`;
      return `<div class="tri ${id.toLowerCase()} ${first ? 'first' : ''} ${i.done ? 'done' : ''}">
        <div class="tri-top"><span class="pri">${id}</span><b>${title}</b>${first ? '<span class="tag1">First</span>' : ''}<span class="score">${T.score}<small>/100</small></span></div>
        <div class="bar"><i style="width:${T.score}%"></i></div>
        <ul>${T.factors.map(([t, n]) => `<li><span>${t}</span><b>+${n}</b></li>`).join('')}</ul>
        <div class="send">${icon('arrow', 13)}<span>${T.send}</span></div></div>`;
    };
    const p1 = d.incidents.find(q => q.id === 'P1'), p2 = d.incidents.find(q => q.id === 'P2');
    const both = !!p1 && !!p2 && p1.step >= 1 && p2.step >= 1;
    const order: ('P1' | 'P2')[] = p1 && p1.step >= 1 ? ['P1', 'P2'] : ['P2', 'P1'];
    const decide = both ? `<div class="decide"><b>AI decision</b>
        <p><i>1</i>The fire ranks first: it can spread and cut power to the hospital. Bomba and TNB go there.</p>
        <p><i>2</i>The ambulance still goes to the crash, because that is where a person is hurt right now. AMB-02 waits safely at the fire.</p>
        <p><i>3</i>No unit is shared, so nobody waits. Both responses run at the same time.</p></div>` : '';
    return `<section class="block triage"><div class="b-head"><span class="eyebrow">AI triage · who goes first</span><span class="chip ghost">Score /100</span></div>
      ${order.map((id, n) => card(id, both && n === 0)).join('')}${decide}</section>`;
  }

  private progress(n: number, step: number, done: boolean) {
    let s = '<div class="prog">';
    for (let i = 0; i < n; i++) s += `<i class="${i < step || (done && i <= step) ? 'done' : i === step ? 'on' : ''}"></i>`;
    return s + '</div>';
  }

  private buildIncident() {
    const d = this.d;
    const active = d.incidents.some(i => !i.done) || (d.incidents.length === 0 ? false : false);
    const pending = d.incidents.length > 0 && d.incidents.length < 2 && !d.incidents[0].done;
    const running = active || pending;
    const cta = running
      ? `<button class="btn black busy" disabled><span class="spin"></span>Responding · <b data-live="run">00:00</b></button>`
      : `<button class="btn black" data-act="incident"><span class="ic" data-i="${d.incidents.length ? 'replay' : 'play'}"></span>${d.incidents.length ? 'Replay sequence' : 'Simulate collision + fire'}</button>`;
    const sel = d.incidents.find(i => i.id === d.selected) ?? d.incidents[0];
    const cards = (['P1', 'P2'] as const).map(id => {
      const i = d.incidents.find(q => q.id === id);
      const t = id === 'P1' ? 'Substation fire' : 'Road collision', j = id === 'P1' ? 'JCT-03' : 'JCT-01';
      if (!i) return `<button class="icard idle ${id.toLowerCase()}" disabled><span class="pri">${id}</span><b>${t}</b><small>${j} · ${d.incidents.length ? 'incoming…' : 'standby'}</small></button>`;
      return `<button class="icard ${id.toLowerCase()} ${i.done ? 'done' : ''} ${sel === i ? 'sel' : ''}" data-act="sel" data-id="${id}"><span class="pri">${id}</span><b>${t}</b><small>${j} · ${i.done ? 'closed' : INC_STEPS[i.step]} · <span data-live="el:${id}">0s</span></small></button>`;
    }).join('');
    const prog = sel ? this.progress(10, sel.step, sel.done) : this.progress(10, -1, false);
    let body = '';
    if (!sel) {
      body = `<section class="block"><div class="b-head"><span class="eyebrow">What happens</span></div>
        <ol class="steps plain">${INC_STEPS.map((s, i) => `<li><i>${i + 1}</i><div><b>${s}</b><small>t+${INC_AT[i]}s</small></div></li>`).join('')}</ol></section>`;
    } else {
      body = this.incBody(sel);
    }
    const why = `<details class="block why"><summary><span class="eyebrow">Why is the fire P1?</span>${icon('arrow', 14)}</summary>
      <p>Priority weighs <b>harm</b>, <b>escalation risk</b> and the <b>specialists</b> needed. The fire is at live 132 kV equipment: it can spread, cut power to the hospital and needs Bomba and TNB together. The collision is serious but contained, and an ambulance is 300 m away — so both responses run at once.</p></details>`;
    return this.head('Multi-incident command', 'Simulated', 'Two incidents. Parallel response.',
      'Priority weighs harm, escalation and the specialists needed. The collision response carries on while fire crews mobilise.', cta + `<div class="icards">${cards}</div>` + prog) + this.triage() + body + why;
  }

  private incBody(i: Incident) {
    const d = this.d; const k = Math.max(0, i.step);
    const chips = INC_STEPS.map((s, n) => `<span class="${n < k || (i.done && n <= k) ? 'done' : n === k ? 'on' : ''}"><i>${n + 1}</i>${s}</span>`).join('');
    const copy = COPY[i.kind][k];
    const obs = k >= 1 ? `<ul class="obs">${OBS[i.kind].map((o, n) => `<li class="${n < Math.min(4, k + 2) ? 'ok' : ''}">${icon(n < Math.min(4, k + 2) ? 'check' : 'eye', 13)}<span>${o}</span></li>`).join('')}</ul>` : `<p class="muted">New visual anomaly. Gathering frames before anyone is alerted — no false alarms.</p>`;
    const units = i.units.map(id => { const u = d.units[id]; return `<div class="urow ${u.kind}"><span class="uic">${icon(u.kind, 16)}</span><span><b>${u.callsign}</b><small>${u.org}</small></span><span class="ust" data-live="eta:${id}">—</span></div>`; }).join('');
    const al = d.alerts.filter(a => a.inc === i.id || !a.inc).slice(0, 8).map(a => `<div class="arow"><span class="ch ch-${a.ch.replace(/[^a-z0-9]/gi, '').toLowerCase()}">${a.ch}</span><span class="at">${esc(a.text)}</span><span class="as">${a.status}</span></div>`).join('');
    return `<section class="block"><div class="b-head"><span class="eyebrow">${i.id} lifecycle</span><span class="chip ${i.done ? 'ok' : i.kind === 'fire' ? 'orange' : 'red'}">${i.done ? 'Closed' : INC_STEPS[k]}</span></div>
        <div class="life">${chips}</div>
        <div class="now"><b>${k + 1}. ${INC_STEPS[k]}</b><p>${copy}</p>${obs}</div></section>
      ${units ? `<section class="block"><div class="b-head"><span class="eyebrow">Units</span><span class="chip ghost">${i.units.length}</span></div>${units}</section>` : ''}
      ${al ? `<section class="block"><div class="b-head"><span class="eyebrow">Alerts out</span><span class="chip ghost">${i.refs.mers ?? ''}</span></div>${al}</section>` : ''}
      <section class="block"><div class="b-head"><span class="eyebrow">Recipients</span></div><div class="rcp">${i.recipients.map(r => `<span>${r}</span>`).join('')}</div></section>`;
  }

  // ───────────────────────── live values ─────────────────────────
  live() {
    const d = this.d;
    document.getElementById('clock')!.textContent = fmtT(Date.now());
    const st = d.traffic.stats();
    const inView = d.vision.n;
    setTxt('k-speed', String(Math.round(st.avgKmh)));
    setTxt('k-veh', String(inView));
    setTxt('k-inc', String(d.activeCount()));
    setTxt('k-sum', String(d.summons.length));
    const J = d.junctions();
    this.panel.querySelectorAll<HTMLElement>('[data-live]').forEach(el => {
      const [k, a, b] = el.dataset.live!.split(':');
      if (k === 'sig') { const j = J.find(q => q.id === a)!; const ph = b === 'x' ? j.ew : j.ns; el.className = 'ph-' + ph; el.title = (b === 'x' ? 'East–west ' : 'North–south ') + ph; }
      else if (k === 'jc') el.textContent = String(J.find(q => q.id === a)!.count);
      else if (k === 'ja') el.textContent = String(Math.round(J.find(q => q.id === a)!.avg));
      else if (k === 'js') { const j = J.find(q => q.id === a)!; el.textContent = ({ clear: 'CLEAR', fire: 'FIRE', incident: 'INCIDENT', speeding: 'SPEEDING', wrongway: 'WRONG WAY', works: 'LANE BLOCK' } as Record<string, string>)[j.status]; el.className = 'st ' + j.status; }
      else if (k === 'spd-now') el.textContent = d.speed ? String(Math.round(d.speed.veh.v * 3.6)) : '--';
      else if (k === 'ww-spd') el.textContent = d.wrong ? String(d.wrong.kmh) : '--';
      else if (k === 'q-now') el.textContent = String(d.worksC?.queueNow ?? 0);
      else if (k === 'q-peak') el.textContent = String(d.worksC?.queuePeak ?? 0);
      else if (k === 'run') { const t0 = d.incidents[0]?.t0 ?? d.T; el.textContent = mmss(d.T - t0); }
      else if (k === 'el') { const i = d.incidents.find(q => q.id === a); if (i) el.textContent = `${Math.floor((i.done ? INC_AT[9] : d.T - i.t0))}s`; }
      else if (k === 'eta') { const u = d.units[a]; el.textContent = u.status === 'enroute' ? `ETA ${Math.ceil(u.eta())}s` : u.status === 'onscene' ? 'On scene' : u.status === 'returning' ? 'Returning' : u.status === 'done' ? 'Done' : 'Standby'; el.className = 'ust ' + u.status; }
    });
    // junction tags on the map
    for (const j of J) {
      const tone = j.status === 'clear' ? '' : ' ' + j.status;
      const p = this.jpos.get(j.id) ?? new THREE.Vector3(j.x, 9.5, j.z); this.jpos.set(j.id, p);
      d.labels.set('j-' + j.id, () => p, `<b>${j.id}</b>${sigChip('x', j.ew, j.remEW, j.walkEW, j.held)}${sigChip('z', j.ns, j.remNS, j.walkNS, j.held)}`, 'jct' + tone, { maxDist: 520 });
    }
    // pipeline
    const lit = new Set<string>();
    if (d.mode === 'normal') { lit.add('sense'); lit.add('understand'); }
    else if (d.mode === 'speed') { const s = d.speed?.step ?? -1; if (s >= 0) lit.add('sense'); if (s >= 1) lit.add('understand'); if (s >= 3) lit.add('act'); if (s >= 5) lit.add('learn'); if (s < 0) lit.add('sense'); }
    else if (d.mode === 'wrongway' || d.mode === 'works') {
      const c = d.mode === 'wrongway' ? d.wrong : d.worksC; const s = c?.step ?? -1;
      lit.add('sense'); if (s >= 1) lit.add('understand'); if (s >= 2) lit.add('act'); if (c?.done) lit.add('learn');
    }
    else { const s = Math.max(-1, ...d.incidents.map(i => i.step)); lit.add('sense'); if (s >= 1) lit.add('understand'); if (s >= 3) lit.add('act'); if (s >= 7) lit.add('learn'); }
    document.querySelectorAll<HTMLElement>('#pipe li').forEach(li => li.classList.toggle('on', lit.has(li.dataset.p!)));
  }
}

const AXS = {
  x: '<svg viewBox="0 0 16 10" width="13" height="8" aria-hidden="true"><path d="M1 5h14M4 1.5 1 5l3 3.5M12 1.5 15 5l-3 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  z: '<svg viewBox="0 0 10 16" width="8" height="12" aria-hidden="true"><path d="M5 1v14M1.5 4 5 1l3.5 3M1.5 12 5 15l3.5-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const WALK = '<svg class="walk" viewBox="0 0 24 24" width="11" height="11" aria-hidden="true"><circle cx="13" cy="4" r="2.2" fill="currentColor"/><path d="M10 21l2-6 3 3v4M8 12l2-4 4 1 2 4M12 9l-1 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** One signal chip on a junction tag: direction arrow, GO / SLOW / STOP, countdown, and a walker when people are crossing. */
function sigChip(axis: 'x' | 'z', ph: string, rem: number, walk: boolean, held: boolean) {
  const word = ph === 'G' ? 'GO' : ph === 'A' ? 'SLOW' : 'STOP';
  return `<span class="sg ${ph}" title="${axis === 'x' ? 'East–west' : 'North–south'}">${AXS[axis]}<em>${word}</em>${held ? '<small>AI</small>' : `<small>${Math.max(0, Math.ceil(rem))}</small>`}${walk ? WALK : ''}</span>`;
}

function setTxt(id: string, v: string) { const e = document.getElementById(id); if (e && e.textContent !== v) e.textContent = v; }

