import * as THREE from 'three';
import { canvasTex, U } from '../core/shaders';
import { EXTENT, XZ } from '../world/data';
import { BuildingInfo } from '../world/buildings';

export const SEV_COL = { critical: '#ff3b4a', high: '#ff6a13', medium: '#ffb020', info: '#2bea8a' } as const;
export type Sev = keyof typeof SEV_COL;

/** Pulsing beacon: vertical light beam + expanding ground rings. */
export class Marker {
  group = new THREE.Group();
  private beam: THREE.Mesh; private rings: THREE.Mesh[] = []; private mat: THREE.MeshBasicMaterial; private ringMat: THREE.MeshBasicMaterial;
  t = 0;
  constructor(color: string) {
    const c = new THREE.Color(color).multiplyScalar(2.5);
    this.mat = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 80, 16, 1, true).translate(0, 40, 0), this.mat);
    this.ringMat = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2), this.ringMat.clone());
      r.position.y = 0.35; this.rings.push(r); this.group.add(r);
    }
    this.group.add(this.beam);
    this.group.traverse((o) => (o.raycast = () => {}));
  }
  setColor(color: string) { const c = new THREE.Color(color).multiplyScalar(2.5); this.mat.color.copy(c); this.rings.forEach((r) => (r.material as THREE.MeshBasicMaterial).color.copy(c)); }
  update(dt: number) {
    this.t += dt;
    this.rings.forEach((r, i) => {
      const k = ((this.t * 0.6 + i / 3) % 1);
      r.scale.setScalar(2 + k * 16);
      (r.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.85;
    });
    this.mat.opacity = 0.25 + 0.12 * Math.sin(this.t * 6);
  }
}

/** Expanding geo-fenced broadcast ring (5G cell broadcast to devices in the area). */
export class Broadcast {
  mesh: THREE.Mesh; t = 0; dur: number; R: number; alive = true;
  constructor(public at: THREE.Vector3, R = 300, dur = 3.5) {
    this.R = R; this.dur = dur;
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color('#a06bff').multiplyScalar(2.5), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    this.mesh.position.copy(at).setY(1.5);
    this.mesh.raycast = () => {};
  }
  update(dt: number) {
    this.t += dt;
    const k = (this.t % this.dur) / this.dur;
    this.mesh.scale.setScalar(5 + k * this.R);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.9;
    if (this.t > this.dur * 3) this.alive = false;
  }
}

/** 5G gNB rooftop sites and animated data packets camera → gNB → edge cloud. */
export class FiveG {
  group = new THREE.Group();
  sites: { id: string; pos: THREE.Vector3; name: string; light: THREE.Mesh }[] = [];
  packets: { curve: THREE.QuadraticBezierCurve3; t: number; speed: number; mesh: THREE.Mesh; done?: () => void }[] = [];
  links: THREE.Line[] = [];
  private pktGeo = new THREE.SphereGeometry(0.9, 10, 8);
  private pktMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#b78bff').multiplyScalar(3), toneMapped: false });
  showLinks = false;
  constructor(buildings: BuildingInfo[], private scene: THREE.Object3D) {
    const anchors: [string, XZ][] = [['gNB-KLCC-N', [-120, -260]], ['gNB-KLCC-E', [380, -120]], ['gNB-KLCC-S', [180, 520]], ['gNB-KLCC-W', [-420, 280]], ['gNB-TUN-RAZAK', [560, -520]]];
    const mastMat = new THREE.MeshStandardMaterial({ color: '#cfd3d8', metalness: 0.7, roughness: 0.4 });
    const panelMat = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.5 });
    for (const [id, [ax, az]] of anchors) {
      let best: BuildingInfo | null = null, bd = Infinity;
      for (const b of buildings) {
        if (b.height < 35 || b.height > 200) continue;
        const d = Math.hypot(b.c[0] - ax, b.c[1] - az);
        if (d < bd) { bd = d; best = b; }
      }
      if (!best) continue;
      const pos = new THREE.Vector3(best.c[0], best.height, best.c[1]);
      const g = new THREE.Group(); g.position.copy(pos);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 12, 8).translate(0, 6, 0), mastMat);
      g.add(mast);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.4, 0.2), panelMat);
        p.position.set(Math.cos(a) * 0.7, 10.5, Math.sin(a) * 0.7); p.rotation.y = -a + Math.PI / 2;
        g.add(p);
      }
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#a06bff').multiplyScalar(3), toneMapped: false }));
      light.position.y = 12.3; g.add(light);
      g.traverse((o) => { o.userData.pickKind = 'gnb'; o.userData.gnbId = id; });
      this.group.add(g);
      this.sites.push({ id, pos: pos.clone().setY(pos.y + 12), name: best.name || 'Rooftop site', light });
    }
  }
  nearest(p: THREE.Vector3) {
    let bi = 0, bd = Infinity;
    this.sites.forEach((s, i) => { const d = s.pos.distanceTo(p); if (d < bd) { bd = d; bi = i; } });
    return bi;
  }
  buildLinks(cams: { pos: THREE.Vector3; gnb: number }[]) {
    for (const l of this.links) this.group.remove(l);
    this.links = [];
    const mat = new THREE.LineDashedMaterial({ color: '#a06bff', dashSize: 3, gapSize: 3, transparent: true, opacity: 0.55 });
    for (const c of cams) {
      const s = this.sites[c.gnb]; if (!s) continue;
      const mid = c.pos.clone().lerp(s.pos, 0.5); mid.y += 40;
      const curve = new THREE.QuadraticBezierCurve3(c.pos, mid, s.pos);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40)), mat);
      line.computeLineDistances();
      line.visible = this.showLinks;
      line.raycast = () => {};
      this.links.push(line); this.group.add(line);
    }
  }
  setLinks(on: boolean) { this.showLinks = on; this.links.forEach((l) => (l.visible = on)); }
  /** Fire a packet from a to b (arched). */
  send(a: THREE.Vector3, b: THREE.Vector3, speed = 1.6, done?: () => void, arc = 40) {
    const mid = a.clone().lerp(b, 0.5); mid.y += arc;
    const mesh = new THREE.Mesh(this.pktGeo, this.pktMat);
    mesh.raycast = () => {};
    this.scene.add(mesh);
    this.packets.push({ curve: new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone()), t: 0, speed, mesh, done });
  }
  update(dt: number, time: number) {
    for (const s of this.sites) s.light.scale.setScalar(1 + 0.35 * Math.sin(time * 4));
    this.packets = this.packets.filter((p) => {
      p.t += dt * p.speed;
      if (p.t >= 1) { this.scene.remove(p.mesh); p.done?.(); return false; }
      p.mesh.position.copy(p.curve.getPoint(p.t));
      return true;
    });
  }
}

/** Animated route ribbon (diversion / responder path). */
export function routeRibbon(points: THREE.Vector3[], color: string, width = 2.2) {
  if (points.length < 2) return null;
  const curve = new THREE.CatmullRomCurve3(points.map((p) => p.clone().setY(0.6)), false, 'centripetal');
  const geo = new THREE.TubeGeometry(curve, Math.max(10, points.length * 4), width / 2, 6, false);
  geo.scale(1, 0.12, 1);
  const len = curve.getLength();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uCol: { value: new THREE.Color(color).multiplyScalar(2.2) }, uLen: { value: len } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform float uTime; uniform vec3 uCol; uniform float uLen; varying vec2 vUv; void main(){ float d = fract(vUv.x*uLen/8.0 - uTime*1.6); float chev = smoothstep(0.0,0.15,d)*(1.0-smoothstep(0.45,0.6,d)); gl_FragColor = vec4(uCol, 0.35 + chev*0.65); }',
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = 0.4;
  m.raycast = () => {};
  m.renderOrder = 6;
  return m;
}

/** Learn: risk heat over the map (canvas texture on the ground). */
export class Heatmap {
  /** risk discs: one per cluster of past events (yellow → orange → red by weight) */
  mesh = new THREE.Group();
  points: { x: number; z: number; w: number; type: string }[] = [];
  private geo = new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2);
  constructor() { this.mesh.visible = false; this.mesh.renderOrder = 7; }
  add(x: number, z: number, w: number, type: string) { this.points.push({ x, z, w, type }); this.redraw(); }
  redraw() {
    for (const c of [...this.mesh.children]) { this.mesh.remove(c); ((c as THREE.Mesh).material as THREE.Material).dispose(); }
    const cl: { x: number; z: number; w: number }[] = [];
    for (const p of this.points) {
      const c = cl.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 28);
      if (c) { c.x = (c.x * c.w + p.x * p.w) / (c.w + p.w); c.z = (c.z * c.w + p.z * p.w) / (c.w + p.w); c.w += p.w; } else cl.push({ x: p.x, z: p.z, w: p.w });
    }
    for (const c of cl) {
      const t = Math.min(1, c.w / 4);
      const col = new THREE.Color('#ffc300').lerp(new THREE.Color('#ff6a13'), Math.min(1, t * 1.6)).lerp(new THREE.Color('#e01e2e'), Math.max(0, t * 2 - 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: { uCol: { value: col }, uTime: U.uTime, uSeed: { value: Math.random() * 6 } },
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16,
        vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: `uniform vec3 uCol; uniform float uTime, uSeed; varying vec2 vP;
          void main(){
            float d = length(vP);
            float core = pow(1.0 - smoothstep(0.0, 1.0, d), 1.4);
            float rings = smoothstep(0.035, 0.0, abs(fract(d * 3.0) - 0.5) - 0.44) * (1.0 - d);
            float pulse = smoothstep(0.05, 0.0, abs(d - fract(uTime * 0.35 + uSeed))) * (1.0 - d);
            float rim = smoothstep(0.03, 0.0, abs(d - 0.985));
            float a = clamp(0.28 + core * 0.6 + rings * 0.35 + pulse * 0.6 + rim, 0.0, 0.95) * step(d, 1.0);
            gl_FragColor = vec4(mix(uCol * 0.92, vec3(1.0), pulse * 0.25), a);
          }`,
      });
      const m = new THREE.Mesh(this.geo, mat);
      const r = 18 + Math.sqrt(c.w) * 12;
      m.scale.setScalar(r); m.position.set(c.x, 2.2, c.z); m.renderOrder = 7; m.raycast = () => {};
      this.mesh.add(m);
    }
  }
}

// --------- physical props: cones, barriers, fallen hoarding ---------
export function cone() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.75, 14).translate(0, 0.4, 0), new THREE.MeshStandardMaterial({ color: '#ff5a00', roughness: 0.5, emissive: '#ff4a00', emissiveIntensity: 0.25 }));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.12, 14).translate(0, 0.45, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.4 }));
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.5).translate(0, 0.025, 0), new THREE.MeshStandardMaterial({ color: '#222' }));
  g.add(body, band, base);
  return g;
}
export function barrierSet(width: number, fallen: boolean) {
  const g = new THREE.Group();
  const n = Math.max(2, Math.round(width / 2.1));
  const tex = canvasTex(128, 64, (c) => { c.fillStyle = '#ff6a13'; c.fillRect(0, 0, 128, 64); c.fillStyle = '#fff'; for (let i = -2; i < 8; i++) { c.beginPath(); c.moveTo(i * 24, 64); c.lineTo(i * 24 + 12, 64); c.lineTo(i * 24 + 44, 0); c.lineTo(i * 24 + 32, 0); c.fill(); } });
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: '#ff5a00', emissiveIntensity: 0.15 });
  for (let i = 0; i < n; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.0, 0.5), mat);
    b.position.set((i - (n - 1) / 2) * 2.1, 0.5, 0);
    if (fallen) { b.rotation.z = (Math.random() - 0.5) * 0.4; b.rotation.y = (Math.random() - 0.5) * 0.9; b.position.z += (Math.random() - 0.5) * 1.4; }
    b.castShadow = true;
    g.add(b);
  }
  if (fallen) {
    // fallen construction hoarding panels
    const panelMat = new THREE.MeshStandardMaterial({ color: '#d8dde2', metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 2.0), panelMat);
      p.position.set((i - 1) * 2.6 + Math.random(), 0.1 + i * 0.05, 1.8 + Math.random());
      p.rotation.y = Math.random() * 0.6; p.rotation.x = Math.random() * 0.1;
      g.add(p);
    }
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0), toneMapped: false }));
  lamp.position.set(0, 1.15, 0); g.add(lamp);
  g.userData.lamp = lamp;
  return g;
}
