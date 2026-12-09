import * as THREE from 'three';
import { MapData, XZ } from './data';
import { canvasTex } from '../core/shaders';

const LINE_COL: Record<string, string> = { 'Laluan Kelana Jaya': '#e0115f', 'Laluan Putrajaya': '#ffcb05' };
const depth = (lay: number) => (lay <= -4 ? -24 : lay <= -3 ? -19 : lay <= -2 ? -15 : -10);

function chain(ways: { p: XZ[]; y: number }[]): THREE.Vector3[] {
  const rest = ways.map((w) => w.p.map(([x, z]) => new THREE.Vector3(x, w.y, z)));
  if (!rest.length) return [];
  rest.sort((a, b) => b.length - a.length);
  let cur = rest.shift()!;
  const close = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z) < 2;
  let grew = true;
  while (grew) {
    grew = false;
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i];
      const h = cur[0], t = cur[cur.length - 1];
      if (close(t, w[0])) cur = cur.concat(w.slice(1));
      else if (close(t, w[w.length - 1])) cur = cur.concat(w.slice(0, -1).reverse());
      else if (close(h, w[w.length - 1])) cur = w.slice(0, -1).concat(cur);
      else if (close(h, w[0])) cur = w.slice(1).reverse().concat(cur);
      else continue;
      rest.splice(i, 1); grew = true; break;
    }
  }
  return cur;
}

class PathWalker {
  cum: number[] = [0]; len = 0;
  constructor(public pts: THREE.Vector3[]) {
    for (let i = 1; i < pts.length; i++) { this.len += pts[i].distanceTo(pts[i - 1]); this.cum.push(this.len); }
  }
  at(s: number, lat: number, out = new THREE.Vector3()): { p: THREE.Vector3; dir: THREE.Vector3 } {
    s = Math.max(0, Math.min(this.len - 0.001, s));
    let i = 1; while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const a = this.pts[i - 1], b = this.pts[i];
    const t = (s - this.cum[i - 1]) / Math.max(0.001, this.cum[i] - this.cum[i - 1]);
    const dir = b.clone().sub(a).normalize();
    out.copy(a).lerp(b, t);
    out.x += dir.z * lat; out.z += -dir.x * lat;
    return { p: out, dir };
  }
  project(x: number, z: number) {
    let best = 0, bd = Infinity;
    for (let s = 0; s < this.len; s += 2) { const { p } = this.at(s, 0); const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = s; } }
    return best;
  }
}

interface Train { walker: PathWalker; s: number; dir: number; v: number; dwell: number; cars: THREE.Mesh[]; lat: number; stationS: number; line: string }

export function buildRail(map: MapData) {
  const group = new THREE.Group();        // underground (x-ray only)
  const surface = new THREE.Group();      // always visible (entrances)
  const byLine = new Map<string, { p: XZ[]; y: number }[]>();
  for (const r of map.rail) {
    if (!byLine.has(r.n)) byLine.set(r.n, []);
    byLine.get(r.n)!.push({ p: r.p, y: depth(r.lay) });
  }
  const trains: Train[] = [];
  const station = map.stations.find((s) => s.k === 'station' && /KLCC/.test(s.n));
  const carGeo = new THREE.BoxGeometry(2.7, 3.3, 12.2);
  for (const [name, ways] of byLine) {
    const col = LINE_COL[name] || '#ffffff';
    for (const w of ways) {
      const pts = w.p.map(([x, z]) => new THREE.Vector3(x, w.y, z));
      if (pts.length < 2) continue;
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 3), 3.4, 10, false),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.FrontSide }));
      group.add(tube);
      const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 3), 0.25, 6, false), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.3), toneMapped: false }));
      rail.position.y = -3.0;
      group.add(rail);
    }
    const path = chain(ways);
    if (path.length < 2) continue;
    const walker = new PathWalker(path);
    const stationS = station ? walker.project(station.p[0], station.p[1]) : walker.len / 2;
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#e9edf1', metalness: 0.4, roughness: 0.35, emissive: new THREE.Color(col), emissiveIntensity: 0.25 });
    const winMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe6b0').multiplyScalar(1.6), toneMapped: false });
    for (const dir of [1, -1]) {
      const cars: THREE.Mesh[] = [];
      for (let k = 0; k < 4; k++) {
        const car = new THREE.Mesh(carGeo, bodyMat);
        const win = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.9, 10.4), winMat);
        win.position.y = 0.4; car.add(win);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.76, 0.3, 12.0), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.8), toneMapped: false }));
        stripe.position.y = -0.6; car.add(stripe);
        car.userData.pickKind = 'train'; car.userData.line = name;
        group.add(car); cars.push(car);
      }
      trains.push({ walker, s: dir > 0 ? walker.len * 0.15 : walker.len * 0.8, dir, v: 16, dwell: 0, cars, lat: dir * 2.1, stationS, line: name });
    }
    // KLCC station box on the Kelana Jaya line
    if (station && /Kelana/.test(name)) {
      const { p, dir } = walker.at(stationS, 0);
      const hall = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 96), new THREE.MeshStandardMaterial({ color: '#2b2f36', emissive: '#4a3a2a', emissiveIntensity: 0.6, transparent: true, opacity: 0.55, depthWrite: false }));
      hall.position.set(p.x, p.y + 1, p.z);
      hall.rotation.y = Math.atan2(dir.x, dir.z);
      hall.userData.pickKind = 'station';
      const plat = new THREE.Mesh(new THREE.BoxGeometry(5, 1.1, 90), new THREE.MeshStandardMaterial({ color: '#c9c4bb', emissive: '#ffd9a0', emissiveIntensity: 0.4 }));
      plat.position.copy(hall.position).setY(p.y - 2.2); plat.rotation.copy(hall.rotation);
      plat.userData.pickKind = 'station';
      group.add(hall, plat);
    }
  }

  // surface entrances near KLCC station
  const signTex = canvasTex(256, 256, (c) => {
    c.fillStyle = '#0d1a2b'; c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#e0115f'; c.fillRect(0, 0, 256, 60);
    c.fillStyle = '#fff'; c.font = '700 40px "Archivo Narrow", Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('KJ10', 128, 32);
    c.font = '800 64px "Archivo Narrow", Arial'; c.fillText('KLCC', 128, 128);
    c.font = '600 26px "Archivo Narrow", Arial'; c.fillStyle = '#9fb3c8'; c.fillText('LRT KELANA JAYA', 128, 200);
  });
  const entrances = map.stations.filter((s) => s.k === 'entrance' && station && Math.hypot(s.p[0] - station.p[0], s.p[1] - station.p[1]) < 900);
  const glass = new THREE.MeshPhysicalMaterial({ color: '#9fc4d8', metalness: 0.1, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.35 });
  const frame = new THREE.MeshStandardMaterial({ color: '#2c3036', metalness: 0.7, roughness: 0.4 });
  for (const en of entrances) {
    const g = new THREE.Group();
    g.position.set(en.p[0], 0, en.p[1]);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.25, 4.2), frame); roof.position.y = 3.4;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(5.3, 3.2, 4.0), glass); pane.position.y = 1.7;
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.6, 0.6), new THREE.MeshBasicMaterial({ map: signTex, toneMapped: true }));
    sign.position.set(3.4, 1.8, 0);
    g.add(roof, pane, sign);
    g.traverse((o) => { o.userData.pickKind = 'entrance'; o.userData.entrance = en; });
    surface.add(g);
  }
  group.visible = true; // seen through the plinth's acrylic sides

  const tmp = new THREE.Vector3();
  const update = (dt: number) => {
    for (const t of trains) {
      const toStation = (t.stationS - t.s) * t.dir;
      if (t.dwell > 0) { t.dwell -= dt; if (t.dwell <= 0) t.s += t.dir * 2; }
      else {
        let vT = 17;
        if (toStation > 0 && toStation < 90) vT = Math.max(1.2, toStation * 0.2);
        if (toStation > 0 && toStation < 1.2) { t.dwell = 14; vT = 0; }
        t.v += (vT - t.v) * Math.min(1, dt * 0.8);
        t.s += t.v * t.dir * dt;
      }
      if (t.s > t.walker.len - 30) { t.s = 50; }
      if (t.s < 30) { t.s = t.walker.len - 50; }
      t.cars.forEach((c, k) => {
        const { p, dir } = t.walker.at(t.s - t.dir * k * 12.6, t.lat, tmp);
        c.position.copy(p); c.position.y += 0.2;
        c.rotation.y = Math.atan2(dir.x, dir.z);
      });
    }
  };
  return { group, surface, update, station, trains };
}
