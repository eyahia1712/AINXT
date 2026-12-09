import '@fontsource/archivo/400.css';
import '@fontsource/archivo/500.css';
import '@fontsource/archivo/600.css';
import '@fontsource/archivo/700.css';
import '@fontsource/archivo/800.css';
import '@fontsource/archivo/800-italic.css';
import '@fontsource/archivo-narrow/600.css';
import '@fontsource/archivo-narrow/700.css';
import '@fontsource/geist-mono/400.css';
import '@fontsource/geist-mono/500.css';
import '@fontsource/geist-mono/600.css';
import './style.css';
import * as THREE from 'three';
import { Stage } from './stage';
import { buildWorld, setSignsNight, CamMount } from './world';
import { Traffic, Veh } from './traffic';
import { Vision, Coverage, Fire, Rings, Cones } from './fx';
import { Labels } from './labels';
import { Peds, WorksSite } from './peds';
import { Director } from './scenario';
import { UI } from './ui';
import { G } from './kit';

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const stage = new Stage(canvas);

const world = buildWorld();
stage.scene.add(world.group);

// soft contact shadow under the diorama
{
  const tex = new THREE.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!; const gr = g.createRadialGradient(128, 128, 30, 128, 128, 128); gr.addColorStop(0, 'rgba(60,50,35,0.42)'); gr.addColorStop(0.6, 'rgba(60,50,35,0.16)'); gr.addColorStop(1, 'rgba(60,50,35,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return c; })());
  const m = new THREE.Mesh(new THREE.PlaneGeometry(330, 300), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(0, -8.4, -4); m.renderOrder = -1; stage.scene.add(m);
}

const traffic = new Traffic(); stage.scene.add(traffic.group);
const vision = new Vision(); stage.scene.add(vision.mesh);
const cov = new Coverage(world.cams); stage.scene.add(cov.group);
const fire = new Fire(world.firePoint); stage.scene.add(fire.group);
const rings = new Rings(); stage.scene.add(rings.group);
const cones = new Cones(); stage.scene.add(cones.mesh);
const labels = new Labels(document.getElementById('tags')!, stage.camera);
const peds = new Peds(traffic.signals, traffic.pedOn, () => traffic.vehicles); stage.scene.add(peds.group);
const site = new WorksSite(2, 9.7); stage.scene.add(site.group);

// ───────────── evidence photo: render the real scene from the junction camera ─────────────
function snapshot(v: Veh, cam: CamMount): string {
  const W = 640, H = 360;
  const cw = canvas.width, ch = canvas.height; const cropH = Math.min(ch, cw * H / W), cropW = cropH * W / H;
  const sx = (cw - cropW) / 2, sy = (ch - cropH) / 2;
  // the 16:9 crop should always see ~20° vertically, whatever the screen shape
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(10)) * ch / cropH));
  const ev = new THREE.PerspectiveCamera(fov, cw / ch, 1, 600);
  ev.position.copy(cam.pos).add(new THREE.Vector3(0, -0.6, 0));
  const tgt = new THREE.Vector3(v.x, 0.9, v.z);
  ev.lookAt(tgt);
  const covVis = cov.group.visible; cov.group.visible = false;
  stage.renderer.render(stage.scene, ev);
  cov.group.visible = covVis;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const g = out.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#cfe0ee'); sky.addColorStop(1, '#efe9de');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.drawImage(canvas, sx, sy, cropW, cropH, 0, 0, W, H);
  // grade like a roadside camera
  g.fillStyle = 'rgba(20,30,40,0.10)'; g.fillRect(0, 0, W, H);
  // box around the car
  const pr = (x: number, y: number, z: number) => { const p = new THREE.Vector3(x, y, z).project(ev); return [((p.x * 0.5 + 0.5) * cw - sx) / cropW * W, ((-p.y * 0.5 + 0.5) * ch - sy) / cropH * H]; };
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw), hl = v.len / 2 + 0.3, hw = v.width / 2 + 0.3;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [a, b] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) for (const y of [0, 1.8]) {
    const [px, py] = pr(v.x + a * c + b * s, y, v.z - a * s + b * c); x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
  }
  g.strokeStyle = '#ff2d3d'; g.lineWidth = 3; const L = Math.min(24, (x1 - x0) / 3);
  for (const [cx, cy, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]] as const) { g.beginPath(); g.moveTo(cx + dx * L, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + dy * L); g.stroke(); }
  g.fillStyle = '#ff2d3d'; g.font = '600 15px "Geist Mono", monospace';
  const sp = Math.round(v.v * 3.6);
  const tag = `${sp} KM/H`; const tw = g.measureText(tag).width + 14;
  g.fillRect(x0, y0 - 24, tw, 22); g.fillStyle = '#fff'; g.fillText(tag, x0 + 7, y0 - 8);
  // HUD
  g.fillStyle = 'rgba(10,12,16,0.72)'; g.fillRect(0, 0, W, 30); g.fillRect(0, H - 34, W, 34);
  g.fillStyle = '#13d4f0'; g.font = '600 13px "Geist Mono", monospace';
  g.fillText(`● REC  ${cam.id} · JCT-01 · JLN AMPANG EB`, 12, 20);
  g.textAlign = 'right'; g.fillStyle = '#fff';
  g.fillText(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false }) + ' MYT', W - 12, 20);
  g.textAlign = 'left'; g.fillStyle = '#ffc300'; g.font = '700 15px "Geist Mono", monospace';
  g.fillText(`${v.plate}`, 12, H - 12);
  g.fillStyle = '#fff'; g.font = '500 13px "Geist Mono", monospace';
  g.fillText(`AVG ${sp} KM/H · LIMIT 50 · EDGE-AI CONF 0.97`, 120, H - 13);
  return out.toDataURL('image/jpeg', 0.86);
}

const director = new Director(stage, world, traffic, vision, cov, fire, rings, cones, labels, snapshot, peds, site);

let labelsOn = false;
const ui = new UI(director, stage, {
  coverage: (on) => { cov.group.visible = on; vision.enabled = on; },
  labels: (on) => { labelsOn = on; },
  night: (on) => { stage.setNight(on); document.body.classList.toggle('night', on); },
});
director.onToast = (t) => ui.toast(t);

// signal heads
const LAMP = {
  R: [new THREE.Color('#ff3b30'), new THREE.Color('#2a2c30'), new THREE.Color('#2a2c30')],
  A: [new THREE.Color('#2a2c30'), new THREE.Color('#ffb020'), new THREE.Color('#2a2c30')],
  G: [new THREE.Color('#2a2c30'), new THREE.Color('#2a2c30'), new THREE.Color('#1ee07a')],
};
const _c = new THREE.Color();
function updateSignals() {
  const k = 1.6 + G.uNight.value * 2.2;
  for (const h of world.heads) {
    const ph = traffic.signals.phase(h.jid, h.axis);
    for (let i = 0; i < 3; i++) { _c.copy(LAMP[ph][i]); if (!_c.equals(LAMP.R[1])) _c.multiplyScalar(k); world.signalLamps.setColorAt(h.idx + i, _c); }
  }
  world.signalLamps.instanceColor!.needsUpdate = true;
  // stop-line light bars: bright in the colour of the approach's signal
  const kb = 1 + G.uNight.value * 0.7;
  for (const b of world.bars) { _c.copy(BAR[traffic.signals.phase(b.jid, b.axis)]).multiplyScalar(kb); world.stopBars.setColorAt(b.idx, _c); }
  world.stopBars.instanceColor!.needsUpdate = true;
}
const BAR = { R: new THREE.Color('#ff3b30'), A: new THREE.Color('#ffb020'), G: new THREE.Color('#19d872') };

// open straight on the default view (no intro animation). The very first frame is drawn from a wide view
// while the page is still hidden (three.js needs that first pass); the default view is set on the next frame.
stage.setView({ target: [0, 0, -18], dist: 620, polar: 0.62, az: 1.5 });
director.setMode('normal');
director.home(1e6);

let last = performance.now(), time = 0, lastNight = -1, frames = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; time += dt;
  G.uTime.value = time;
  director.update(dt, time);
  director.updateVision();
  updateSignals();
  stage.update(dt);
  fire.scale.value = canvas.height / (2 * Math.tan(THREE.MathUtils.degToRad(stage.camera.fov / 2)));
  if (Math.abs(G.uNight.value - lastNight) > 0.004) {
    lastNight = G.uNight.value; setSignsNight(world.group, lastNight);
    (world.lampPools.material as THREE.MeshBasicMaterial).opacity = lastNight * 0.9;
  }
  ui.frame();
  stage.render();
  labels.update(innerWidth, innerHeight, !labelsOn);
  ++frames;
  if (frames === 2) director.home(0.001);
  if (frames === 4) { document.body.classList.add('ready'); ui.updateCover(); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for debugging / demo scripting
(window as unknown as { ushield: unknown }).ushield = { stage, director, traffic, world, peds };
