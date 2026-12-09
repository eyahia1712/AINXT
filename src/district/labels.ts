import * as THREE from 'three';

interface Lbl { cls: string; el: HTMLElement; get: () => THREE.Vector3 | null; html: string; on: boolean; minDist: number; maxDist: number }

/** HTML labels pinned to 3D points (crisp text at any zoom, styled with CSS). */
export class Labels {
  map = new Map<string, Lbl>();
  private v = new THREE.Vector3();
  constructor(private root: HTMLElement, private camera: THREE.PerspectiveCamera) {}

  set(id: string, get: () => THREE.Vector3 | null, html: string, cls = '', opts: { minDist?: number; maxDist?: number } = {}) {
    let l = this.map.get(id);
    if (!l) {
      const el = document.createElement('div'); el.className = 'tag ' + cls; this.root.appendChild(el);
      l = { cls, el, get, html: '', on: true, minDist: opts.minDist ?? 0, maxDist: opts.maxDist ?? 1e9 }; this.map.set(id, l);
      requestAnimationFrame(() => el.classList.add('in'));
    }
    l.get = get; l.on = true;
    if (l.cls !== cls) { l.cls = cls; l.el.className = 'tag in ' + cls; }
    if (l.html !== html) { l.el.innerHTML = html; l.html = html; }
    return l.el;
  }
  has(id: string) { return this.map.has(id); }
  remove(id: string) { const l = this.map.get(id); if (!l) return; l.el.classList.remove('in'); const el = l.el; setTimeout(() => el.remove(), 260); this.map.delete(id); }
  removePrefix(p: string) { for (const id of [...this.map.keys()]) if (id.startsWith(p)) this.remove(id); }

  update(w: number, h: number, hideAll = false) {
    const camPos = this.camera.position;
    for (const l of this.map.values()) {
      const p = l.get();
      if (!p || hideAll) { l.el.style.visibility = 'hidden'; continue; }
      const d = camPos.distanceTo(p);
      this.v.copy(p).project(this.camera);
      const vis = this.v.z < 1 && Math.abs(this.v.x) < 1.15 && Math.abs(this.v.y) < 1.15 && d >= l.minDist && d <= l.maxDist;
      if (!vis) { l.el.style.visibility = 'hidden'; continue; }
      l.el.style.visibility = 'visible';
      const x = (this.v.x * 0.5 + 0.5) * w, y = (-this.v.y * 0.5 + 0.5) * h;
      l.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  }
}
