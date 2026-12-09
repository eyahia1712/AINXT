import * as THREE from 'three';
import { Ops, Incident, INC_META, Unit, PhoneMsg } from '../ai/ops';
import { SCENARIOS, Scenarios, ScenarioId } from '../ai/scenarios';
import { Cam, Cameras } from '../ai/cameras';
import { Vehicle } from '../sim/traffic';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const ICONS: Record<ScenarioId, string> = {
  speeding: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l5-6"/><circle cx="12" cy="17" r="1.2" fill="currentColor"/></svg>',
  wrongway: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 4v16M17 20V4M7 4l-3 3M7 4l3 3M17 20l-3-3M17 20l3-3"/><path d="M3 12h18" stroke-dasharray="2 2"/></svg>',
  noentry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8.5"/><path d="M7 12h10" stroke-width="2.6"/></svg>',
  stalled: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17v.5"/></svg>',
  obstruction: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="8" width="18" height="6"/><path d="M7 8l-3 6M12 8l-3 6M17 8l-3 6M21 8l-3 6M6 14v5M18 14v5"/></svg>',
  redlight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="8" y="2.5" width="8" height="19"/><circle cx="12" cy="7" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="17" r="1.8"/></svg>',
  dropoff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 15l2-6h14l2 6v3H3z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/><path d="M9 9V6h6v3"/></svg>',
  stale: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="7" width="13" height="9"/><path d="M16 10l5-3v9l-5-3"/><path d="M3 3l18 18"/></svg>',
};

export interface Selection { kind: string; title: string; data: Record<string, unknown> }

export class HUD {
  cards = new Map<string, HTMLElement>();
  openComms = new Set<string>();
  focusId: string | null = null;
  labels = new Map<string, HTMLElement>();
  feedCam: Cam | null = null;
  feedCtx: CanvasRenderingContext2D;
  phoneUnit: Unit | null = null;
  phoneHideAt = 0;
  onSelectIncident: (i: Incident) => void = () => {};
  onOpenCam: (c: Cam) => void = () => {};
  onFollow: (v: Vehicle) => void = () => {};
  onUnit: (u: Unit) => void = () => {};
  sound = true;
  private audio: AudioContext | null = null;

  constructor(public ops: Ops, public scen: Scenarios, public cams: Cameras) {
    this.feedCtx = ($<HTMLCanvasElement>('#feed-overlay')).getContext('2d')!;
    // tabs
    document.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => b.addEventListener('click', () => this.tab(b.dataset.tab!)));
    document.querySelectorAll<HTMLElement>('[data-goto]').forEach((b) => b.addEventListener('click', () => this.tab(b.dataset.goto!)));
    $('#side-toggle').addEventListener('click', () => $('#side').classList.toggle('collapsed'));
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 't' || e.key === 'T') $('#side').classList.toggle('collapsed');
    });
    $('#feed-close').addEventListener('click', () => this.closeFeed());
    // lab
    const lab = $('#lab');
    const groups: [string, string][] = [['violation', 'Traffic-rule violations'], ['incident', 'Incidents'], ['guard', 'False-alarm & trust tests']];
    for (const [g, label] of groups) {
      const wrap = document.createElement('div'); wrap.className = 'lab-group';
      wrap.innerHTML = `<span class="micro">${label}</span>`;
      for (const s of SCENARIOS.filter((x) => x.group === g)) {
        const b = document.createElement('button');
        b.className = 'scn' + (g === 'guard' ? ' guard' : '');
        b.innerHTML = `<div class="ic" style="color:${g === 'guard' ? 'var(--kd)' : g === 'violation' ? 'var(--red)' : 'var(--um)'}">${ICONS[s.id]}</div><div><b>${s.title}</b><span>${s.desc}</span></div><em>${s.cam || 'auto'}</em>`;
        b.addEventListener('click', () => { this.unlockAudio(); this.scen.run(s.id); this.tab('alerts'); });
        wrap.appendChild(b);
      }
      lab.appendChild(wrap);
    }
    $('#btn-demo').addEventListener('click', () => { this.unlockAudio(); this.scen.demo((id) => this.toast(`Demo · ${SCENARIOS.find((s) => s.id === id)!.title}`)); this.tab('alerts'); });
    $('#btn-reset').addEventListener('click', () => { this.scen.reset(); this.toast('Reset · city back to normal traffic'); });
    $<HTMLInputElement>('#opt-auto').addEventListener('change', (e) => (this.ops.autoConfirm = (e.target as HTMLInputElement).checked));
    $<HTMLInputElement>('#opt-sound').addEventListener('change', (e) => (this.sound = (e.target as HTMLInputElement).checked));
  }

  followEvents() { return ($<HTMLInputElement>('#opt-follow')).checked; }

  tab(id: string) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', (t as HTMLElement).dataset.tab === id));
    document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + id));
    $('#side').classList.remove('collapsed');
  }

  toast(text: string) {
    const el = document.createElement('div'); el.className = 'toast'; el.textContent = text;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, 4200);
  }

  unlockAudio() { if (!this.audio) try { this.audio = new AudioContext(); } catch { /* no audio */ } }
  chime(sev: string) {
    if (!this.sound || !this.audio) return;
    const a = this.audio; const t = a.currentTime;
    const notes = sev === 'critical' ? [880, 660, 880] : sev === 'info' ? [660] : [784, 988];
    notes.forEach((f, k) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + k * 0.14); g.gain.linearRampToValueAtTime(0.08, t + k * 0.14 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + k * 0.14 + 0.3);
      o.connect(g).connect(a.destination); o.start(t + k * 0.14); o.stop(t + k * 0.14 + 0.32);
    });
  }

  // ------------------------------------------------------------ alerts
  incident(i: Incident) {
    this.focusId = i.id;
    const el = document.createElement('article');
    el.className = `card sev-${i.sev}`;
    el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) return; this.focusId = i.id; this.onSelectIncident(i); this.renderAll(); });
    $('#alerts').prepend(el);
    this.cards.set(i.id, el);
    this.render(i);
    $('#alerts-empty').classList.add('hidden');
    this.counts();
  }

  counts() {
    const n = this.ops.incidents.filter((x) => this.ops.active(x)).length;
    const c = $('#alert-count'); c.textContent = String(n); c.classList.toggle('live', n > 0);
  }

  renderAll() { for (const i of this.ops.incidents) this.render(i); }

  render(i: Incident) {
    const el = this.cards.get(i.id); if (!el) return;
    const meta = INC_META[i.type];
    const closed = !this.ops.active(i);
    el.classList.toggle('closed', closed && this.focusId !== i.id);
    el.classList.toggle('focus', this.focusId === i.id);
    const v = i.vehicle;
    const statusLabel: Record<string, string> = { detected: 'Sensing', analysing: 'Analysing', alert: 'Needs action', confirmed: 'Confirmed', dispatched: 'Dispatched', onscene: 'On scene', resolved: 'Resolved', dismissed: 'Dismissed', suppressed: 'Suppressed' };
    const rel = (s?: number) => (s === undefined ? '—' : `+${(s - i.t0).toFixed(1)}s`);
    const subtitle = v
      ? `<span class="plate">${esc(i.plate)}</span> &nbsp;${esc(v.colorName)} ${esc(v.model)}`
      : i.type === 'stale' ? `Camera ${i.cam?.id} · ${esc(i.cam?.label || '')}` : esc(i.road || '');
    const metrics = [] as string[];
    if (i.type === 'speeding') metrics.push(`<div><span class="micro">Speed</span><b class="bad">${i.kmh.toFixed(0)}<small> km/h</small></b></div><div><span class="micro">Limit</span><b>${i.limit}</b></div>`);
    metrics.push(`<div><span class="micro">Risk</span><b class="${i.risk > 70 ? 'bad' : ''}">${i.risk}</b></div>`);
    metrics.push(`<div><span class="micro">Camera</span><b>${i.cam?.id || '—'}</b></div>`);
    if (i.type !== 'stale') metrics.push(`<div><span class="micro">Peds near</span><b>${i.pedsNear}</b></div>`);
    if (i.trust === 'unverified') metrics.push(`<div><span class="micro">Trust</span><b style="color:var(--amber)">UNVERIFIED</b></div>`);
    const checks = i.checks.map((c) => `<div class="chk ${c.ok === true ? 'ok' : c.ok === false ? 'no' : ''} ${c.guard ? 'guard' : ''}"><i></i><span>${esc(c.label)}</span><em>${esc(c.value)}</em></div>`).join('');
    const pending = i.pendingChecks.length ? `<div class="chk"><i></i><span style="color:var(--dim)">analysing…</span><em></em></div>` : '';
    let actions = '';
    if (i.status === 'alert') {
      const left = i.autoAt !== null ? Math.max(0, i.autoAt - this.ops.time) : null;
      actions = `<div class="c-actions"><button class="btn primary confirm" data-a="confirm">Confirm &amp; dispatch${left !== null ? ` <span class="mono">${left.toFixed(0)}s</span>` : ''}${left !== null ? `<i style="width:${(1 - left / this.ops.autoDelay) * 100}%"></i>` : ''}</button><button class="btn" data-a="dismiss">Dismiss</button><button class="btn ghost" data-a="feed">Feed</button></div>`;
    } else if (!closed) {
      actions = `<div class="c-actions"><button class="btn" data-a="feed">Live feed</button>${v ? '<button class="btn" data-a="follow">Follow vehicle</button>' : ''}<button class="btn ghost" data-a="resolve">Mark cleared</button></div>`;
    }
    const tl = [['Sense', i.times.sense], ['Alert', i.times.alert], ['Dispatch', i.times.dispatch], ['On scene', i.times.onscene], ['Cleared', i.times.resolved]] as const;
    const timeline = i.status === 'suppressed'
      ? `<div class="c-timeline" style="grid-template-columns:1fr"><div><span>Outcome</span><b style="color:var(--kd)">No alert raised · operator not interrupted (${rel(i.times.understand)})</b></div></div>`
      : `<div class="c-timeline">${tl.map(([k, s]) => `<div class="${s === undefined ? 'pend' : ''}"><span>${k}</span><b>${k === 'Sense' ? this.ops.clock(i.t0).slice(0, 8) : rel(s)}</b></div>`).join('')}</div>`;
    const showComms = this.openComms.has(i.id) || (this.focusId === i.id && !closed);
    const comms = showComms ? `<div class="c-comms">${i.comms.slice().reverse().map((c) => `<div class="cm ${c.kind}"><span class="t">${this.ops.clock(c.t).slice(0, 8)}</span><span><span class="who">${esc(c.from)} → ${esc(c.to)}</span><br>${esc(c.text)}</span></div>`).join('')}</div>` : '';
    const report = i.report && (this.focusId === i.id || this.openComms.has(i.id)) ? `<div class="c-report"><h4><span>Incident summary · auto-drafted</span><span>for officer review</span></h4>${esc(i.report)}</div>` : '';
    el.innerHTML = `
      <div class="c-head"><span class="c-type">${meta.short}</span><span class="c-id mono">${i.id}</span><span class="c-status st-${i.status}">${statusLabel[i.status]}</span></div>
      <div class="c-body ${i.evidence ? '' : 'noimg'}">${i.evidence ? `<div class="c-ev" style="background-image:url(${i.evidence})"></div>` : ''}<div><div class="c-title">${esc(i.title)}</div><div class="c-sub">${subtitle}</div><div class="c-sub">${esc(i.road || '')}${i.cam ? ` · ${esc(i.cam.label)}` : ''}</div></div></div>
      <div class="c-metrics">${metrics.join('')}</div>
      <div class="c-checks">${checks}${pending}</div>
      ${timeline}${actions}${comms}${report}
      <button class="c-toggle" data-a="comms">${showComms ? 'Hide' : 'Show'} comms log (${i.comms.length})</button>`;
    el.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const a = b.dataset.a;
      if (a === 'confirm') this.ops.confirm(i, 'Operator');
      if (a === 'dismiss') this.ops.dismiss(i);
      if (a === 'resolve') this.ops.resolve(i);
      if (a === 'feed' && i.cam) this.onOpenCam(i.cam);
      if (a === 'follow' && v) this.onFollow(v);
      if (a === 'comms') { if (this.openComms.has(i.id)) this.openComms.delete(i.id); else this.openComms.add(i.id); this.render(i); }
    }));
    this.counts();
  }

  // ------------------------------------------------------------ pipeline / KPIs / units / learn
  tick() {
    // stage strip shows the focused (or latest active) incident's progress
    const i = this.ops.incidents.find((x) => x.id === this.focusId) || this.ops.incidents[0];
    const stages = ['sense', 'understand', 'act', 'learn'];
    const set = (s: string, cls: '' | 'on' | 'done', text?: string) => {
      const el = document.querySelector(`.stage[data-stage="${s}"]`)!;
      el.classList.toggle('on', cls === 'on'); el.classList.toggle('done', cls === 'done');
      if (text) $('#st-' + s).textContent = text;
    };
    const onl = this.cams.list.filter((c) => c.status !== 'stale').length;
    const tracked = this.cams.list.reduce((a, c) => a + c.visible.size, 0);
    if (!i || (!this.ops.active(i) && this.ops.time - (i.times.resolved ?? i.times.understand ?? i.t0) > 12)) {
      set('sense', '', `${onl}/${this.cams.list.length} cams · ${tracked} objects in view`);
      set('understand', '', `${this.ops.suppressedCount} false alarms suppressed`);
      set('act', '', `${this.ops.units.filter((u) => u.status === 'available').length} units ready`);
      set('learn', '', `${this.ops.heat.points.length} hotspot events learned`);
    } else {
      const st = i.status;
      const order = { detected: 0, analysing: 1, alert: 2, confirmed: 2, dispatched: 2, onscene: 2, resolved: 3, dismissed: 3, suppressed: 1 } as Record<string, number>;
      const k = order[st];
      stages.forEach((s, idx) => set(s, idx < k ? 'done' : idx === k ? 'on' : ''));
      set('sense', k > 0 ? 'done' : 'on', `${i.cam?.id || '—'} · uplink ${i.cam?.latencyMs.toFixed(0) || 14} ms`);
      set('understand', k > 1 ? 'done' : k === 1 ? 'on' : '', i.status === 'suppressed' ? 'guard → suppressed' : `${i.checks.length}/${i.checks.length + i.pendingChecks.length} checks · risk ${i.risk}`);
      if (k >= 2) set('act', k > 2 ? 'done' : 'on', st === 'alert' ? 'awaiting operator' : `${i.units.map((u) => u.callsign).join(', ') || 'signs + broadcast'} · ${st}`);
      if (k >= 3) set('learn', 'on', st === 'resolved' ? 'risk map updated' : 'feedback logged');
    }
    if (i && i.status === 'alert') this.render(i);
    // KPIs
    const s = this.ops.traffic.stats();
    $('#k-veh').textContent = String(s.n);
    $('#k-speed').innerHTML = `${s.avgKmh.toFixed(0)}<small>km/h</small>`;
    const ms = this.ops.stats.msToAlert;
    $('#k-alert').innerHTML = ms.length ? `${(median(ms) / 1000).toFixed(1)}<small>s</small>` : '—';
    $('#k-supp').textContent = String(this.ops.suppressedCount);
    $('#k-res').textContent = String(this.ops.stats.resolved);
    $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false, timeZone: 'Asia/Kuala_Lumpur' });
    $('#lat').textContent = `${(12 + Math.sin(this.ops.time * 0.7) * 2 + Math.random() * 1.5).toFixed(0)} ms`;
    this.renderUnits();
    this.renderLearn();
    if (this.phoneUnit && this.phoneHideAt && this.ops.time > this.phoneHideAt) { $('#phone').classList.add('hidden'); this.phoneUnit = null; }
  }

  private unitsHtml = '';
  renderUnits() {
    const html = this.ops.units.map((u) => `<div class="unit" data-u="${u.id}"><div><b>${u.callsign}</b> <span class="mono" style="color:var(--dim);font-size:11px">${u.id}</span><div class="org">${u.org}</div></div><span class="st ${u.status}">${u.status === 'enroute' ? 'en route' : u.status === 'onscene' ? 'on scene' : u.status}</span>${u.status === 'enroute' ? `<div class="eta">${u.inc || ''} · ${Math.round(u.dist)} m · ETA ${Math.max(0, Math.round(u.eta))} s</div>` : ''}</div>`).join('')
      + `<div class="notify-list"><span class="micro">Also notified by U-Shield</span>
         <div class="nt"><span>DBKL KL Command & Control Centre</span><em>console</em></div>
         <div class="nt"><span>PDRM IPD Dang Wangi traffic desk</span><em>API</em></div>
         <div class="nt"><span>RapidKL · KJ10 KLCC station control</span><em>push</em></div>
         <div class="nt"><span>Suria KLCC & Petronas Twin Towers security</span><em>push</em></div>
         <div class="nt"><span>Drivers & pedestrians in geofence</span><em>5G cell broadcast</em></div>
         <div class="nt"><span>Waze / Google Maps (DBKL feed)</span><em>closures</em></div></div>`;
    if (html === this.unitsHtml) return;
    this.unitsHtml = html;
    $('#units').innerHTML = html;
    document.querySelectorAll<HTMLElement>('.unit').forEach((el) => el.addEventListener('click', () => { const u = this.ops.units.find((x) => x.id === el.dataset.u); if (u) this.onUnit(u); }));
  }

  private learnHtml = '';
  renderLearn() {
    const st = this.ops.stats;
    const byRoad = new Map<string, number>();
    for (const i of this.ops.incidents) if (i.status === 'resolved' || i.status === 'dismissed' || this.ops.active(i)) {
      if (i.type === 'redlight' || i.type === 'dropoff') continue;
      byRoad.set(i.road || 'KLCC', (byRoad.get(i.road || 'KLCC') || 0) + (i.sev === 'critical' ? 3 : i.sev === 'high' ? 2 : 1));
    }
    // seeded history (demo data) so the model is not empty on first load
    const seed: [string, number][] = [['Jalan Ampang × Jalan P. Ramlee', 7], ['Persiaran Petronas · Suria drop-off', 6], ['Jalan Ampang · Avenue K', 5], ['Jalan P. Ramlee × Jalan Pinang', 4], ['Lorong Mayang', 2]];
    for (const [k, w] of seed) byRoad.set(k, (byRoad.get(k) || 0) + w);
    const rows = [...byRoad.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7);
    const max = rows[0]?.[1] || 1;
    const html = `<div class="learn-kpis">
        <div><span class="micro">Detect → alert (median)</span><b>${st.msToAlert.length ? (median(st.msToAlert) / 1000).toFixed(1) : '—'}<small>s</small></b></div>
        <div><span class="micro">Detect → dispatch</span><b>${st.secToDispatch.length ? median(st.secToDispatch).toFixed(1) : '—'}<small>s</small></b></div>
        <div><span class="micro">False alarms suppressed</span><b style="color:var(--kd)">${this.ops.suppressedCount}</b></div>
        <div><span class="micro">Idling avoided (est.)</span><b>${st.co2kg.toFixed(1)}<small>kg CO₂</small></b></div>
      </div>
      <span class="micro">Hotspot risk ranking · KLCC</span>
      ${rows.map(([k, w]) => `<div class="hot"><span>${esc(k)}</span><div class="bar"><i style="width:${(w / max) * 100}%"></i></div><b>${w}</b></div>`).join('')}
      <p class="note">Each resolved or dismissed alert feeds back into the hotspot model: confirmed events raise a location's risk weight; dismissed ones become negative training samples that tighten the guards. Seed history is demo data. Turn on <b>Risk map</b> below to see it on the city.</p>`;
    if (html === this.learnHtml) return;
    this.learnHtml = html;
    $('#learn').innerHTML = html;
  }

  // ------------------------------------------------------------ phone
  phone(u: Unit, m: PhoneMsg) {
    this.phoneUnit = u;
    this.phoneHideAt = this.ops.time + 16;
    $('#phone').classList.remove('hidden');
    $('#ph-org').textContent = u.org.split('(')[0].trim();
    $('#ph-unit').textContent = u.callsign;
    $('#ph-time').textContent = this.ops.clock(m.t).slice(0, 5);
    const sevCol = m.sev === 'critical' ? 'var(--red)' : m.sev === 'high' ? 'var(--um)' : 'var(--amber)';
    const draw = () => {
      $('#ph-card').innerHTML = `<div class="sev" style="color:${sevCol}">● ${esc(m.title)}</div>${m.evidence ? `<img src="${m.evidence}" alt="evidence">` : ''}<p>${esc(m.body)}</p>${m.plate !== '—' ? `<p><span class="plate">${esc(m.plate)}</span></p>` : ''}<div class="row"><button class="acc ${m.acked ? 'done' : ''}">${m.acked ? '✓ Accepted' : 'Accept'}</button><button class="nav">Navigate</button></div>`;
    };
    draw();
    const iv = setInterval(() => { draw(); if (m.acked) clearInterval(iv); }, 300);
  }

  // ------------------------------------------------------------ inspector
  inspect(sel: Selection | null, actions: { label: string; fn: () => void; primary?: boolean }[] = []) {
    const el = $('#inspector');
    if (!sel) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const rows = Object.entries(sel.data).filter(([k]) => !k.startsWith('_')).map(([k, v]) => {
      let cls = '';
      let val = String(v);
      if (val.startsWith('!ok ')) { cls = 'ok'; val = val.slice(4); }
      if (val.startsWith('!bad ')) { cls = 'bad'; val = val.slice(5); }
      if (val.startsWith('!warn ')) { cls = 'warn'; val = val.slice(6); }
      if (val.startsWith('!mono ')) { cls = 'mono'; val = val.slice(6); }
      return `<div class="in-row"><span>${esc(k)}</span><b class="${cls}">${esc(val)}</b></div>`;
    }).join('');
    const plate = sel.data._plate ? `<div class="in-plate"><span class="plate">${esc(String(sel.data._plate))}</span><span class="micro">Malaysian reg. · demo</span></div>` : '';
    const note = sel.data._note ? `<div class="in-note">${esc(String(sel.data._note))}</div>` : '';
    el.innerHTML = `<div class="in-head"><div><div class="k">${esc(sel.kind)}</div><h3>${esc(sel.title)}</h3></div><button class="x" aria-label="Close">×</button></div>${plate}<div class="in-rows">${rows}</div>${note}<div class="in-actions"></div>`;
    el.querySelector('.x')!.addEventListener('click', () => this.inspect(null));
    const act = el.querySelector('.in-actions')!;
    for (const a of actions) {
      const b = document.createElement('button'); b.className = 'btn' + (a.primary ? ' primary' : ''); b.textContent = a.label;
      b.addEventListener('click', a.fn); act.appendChild(b);
    }
  }

  // ------------------------------------------------------------ feed
  openFeed(c: Cam) {
    this.feedCam = c;
    $('#feed').classList.remove('hidden');
    $('#feed-id').textContent = c.id;
    $('#feed-road').textContent = c.label;
  }
  closeFeed() { this.feedCam = null; $('#feed').classList.add('hidden'); }
  feedRect(): DOMRect | null { return this.feedCam ? $('#feed-view').getBoundingClientRect() : null; }

  drawFeedOverlay(traffic: { vehicles: Vehicle[] }, bbox: (c: Cam, v: Vehicle) => { x0: number; y0: number; x1: number; y1: number } | null) {
    const c = this.feedCam; if (!c) return;
    const cv = this.feedCtx.canvas;
    const r = cv.getBoundingClientRect();
    if (cv.width !== Math.round(r.width * 2)) { cv.width = Math.round(r.width * 2); cv.height = Math.round(r.height * 2); }
    const g = this.feedCtx, W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    if (c.status === 'stale') {
      g.fillStyle = 'rgba(10,10,12,.86)'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#ffb020'; g.font = '700 30px "Archivo Narrow", sans-serif'; g.textAlign = 'center';
      g.fillText('NO SIGNAL · FEED STALE', W / 2, H / 2 - 8);
      g.font = '22px "Geist Mono", monospace'; g.fillStyle = '#9aa2ae';
      g.fillText(`last frame ${(this.ops.time - c.staleSince).toFixed(0)} s ago · detections UNVERIFIED`, W / 2, H / 2 + 26);
      g.textAlign = 'left';
      $('#feed-foot').innerHTML = `<span>${c.id} · heartbeat lost</span><span>trust: UNVERIFIED</span>`;
      return;
    }
    // scanline / vignette
    g.fillStyle = 'rgba(0,0,0,0.07)';
    for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
    let n = 0;
    for (const id of c.visible) {
      const v = traffic.vehicles[id]; if (!v) continue;
      const b = bbox(c, v); if (!b) continue;
      n++;
      const tr = c.tracks.get(id);
      const kmh = tr ? tr.kmh : v.v * 3.6;
      const bad = v.flagged;
      const col = bad ? '#ff3b4a' : v.mode === 'unit' || v.type === 'patrol' ? '#ff7a1a' : '#13d4f0';
      const x = b.x0 * W, y = b.y0 * H, w = (b.x1 - b.x0) * W, h = (b.y1 - b.y0) * H;
      if (w < 6) continue;
      g.strokeStyle = col; g.lineWidth = bad ? 3 : 2;
      // corner brackets
      const k = Math.min(14, w / 3, h / 3);
      g.beginPath();
      g.moveTo(x, y + k); g.lineTo(x, y); g.lineTo(x + k, y);
      g.moveTo(x + w - k, y); g.lineTo(x + w, y); g.lineTo(x + w, y + k);
      g.moveTo(x + w, y + h - k); g.lineTo(x + w, y + h); g.lineTo(x + w - k, y + h);
      g.moveTo(x + k, y + h); g.lineTo(x, y + h); g.lineTo(x, y + h - k);
      g.stroke();
      if (w > 26) {
        const label = `${v.plate}  ${kmh.toFixed(0)} km/h`;
        g.font = '600 18px "Geist Mono", monospace';
        const tw = g.measureText(label).width + 10;
        g.fillStyle = col; g.fillRect(x, y - 24, tw, 22);
        g.fillStyle = '#06070a'; g.fillText(label, x + 5, y - 7);
        if (bad) { g.fillStyle = '#ff3b4a'; g.font = '700 17px "Archivo Narrow", sans-serif'; g.fillText('VIOLATION', x, y + h + 18); }
      }
    }
    // HUD text
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 0, W, 34);
    g.font = '500 18px "Geist Mono", monospace'; g.fillStyle = '#eef0f3';
    g.fillText(`${c.id}  ${new Date().toLocaleTimeString('en-GB', { hour12: false, timeZone: 'Asia/Kuala_Lumpur' })} MYT`, 10, 23);
    g.textAlign = 'right'; g.fillStyle = '#13d4f0'; g.fillText(`EDGE-AI ● ${n} tracked`, W - 10, 23); g.textAlign = 'left';
    $('#feed-foot').innerHTML = `<span>objects ${n} · avg ${c.avgKmh.toFixed(0)} km/h · limit ${c.edge?.limitKmh ?? '—'}</span><span>${c.seenCount} vehicles today · metadata only until trigger</span>`;
    $('#feed-meta').textContent = `1080p30 · 5G ${c.latencyMs.toFixed(0)} ms`;
  }

  // ------------------------------------------------------------ 3D labels
  label(key: string, cls: string, html: string, onClick?: () => void) {
    let el = this.labels.get(key);
    if (!el) {
      el = document.createElement('div'); el.className = 'lbl ' + cls;
      if (onClick) el.addEventListener('click', onClick);
      $('#labels').appendChild(el); this.labels.set(key, el);
    }
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
    if (el.className !== 'lbl ' + cls) el.className = 'lbl ' + cls;
    return el;
  }
  dropLabel(key: string) { const el = this.labels.get(key); if (el) { el.remove(); this.labels.delete(key); } }
  place(el: HTMLElement, p: THREE.Vector3, camera: THREE.Camera, show = true) {
    const v = p.clone().project(camera);
    if (!show || v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.style.transform = `translate(${((v.x + 1) / 2) * window.innerWidth}px, ${((1 - v.y) / 2) * window.innerHeight}px) translate(-50%, -100%)`;
  }

  tooltip(x: number, y: number, title: string | null, sub = '') {
    const t = $('#tooltip');
    if (!title) { t.classList.add('hidden'); return; }
    t.classList.remove('hidden');
    t.innerHTML = `<span class="micro">${esc(sub)}</span>${esc(title)}`;
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }
}

export function median(a: number[]) { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
