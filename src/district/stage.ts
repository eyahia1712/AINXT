import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { G } from './kit';

export interface View { target: [number, number, number]; dist: number; polar: number; az: number }
const ease = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  night = 0; nightTarget = 0;
  cover = { l: 0, r: 0, t: 0, b: 0 };
  private shift = { x: 0, y: 0 };
  private fly: { from: View; to: View; t: number; dur: number } | null = null;
  follow: (() => THREE.Vector3 | null) | null = null;
  lastInput = performance.now();
  mobile = matchMedia('(max-width: 820px)').matches;
  private bgDay = new THREE.Color('#efebe2');
  private bgNight = new THREE.Color('#0d1224');
  private bgCur = new THREE.Color();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.localClippingEnabled = true;
    this.renderer.setClearColor(0x000000, 0);

    this.camera = new THREE.PerspectiveCamera(30, 1, 2, 2000);
    this.controls = new OrbitControls(this.camera, canvas);
    const c = this.controls;
    c.enableDamping = true; c.dampingFactor = 0.07;
    c.rotateSpeed = 0.55; c.zoomSpeed = 0.9; c.panSpeed = 0.9;
    c.screenSpacePanning = false;
    c.minDistance = 28; c.maxDistance = 900;
    c.minPolarAngle = 0.12; c.maxPolarAngle = 1.24;
    c.zoomToCursor = !this.mobile;
    c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    c.autoRotateSpeed = 0.35;
    c.addEventListener('start', () => { this.fly = null; this.follow = null; this.lastInput = performance.now(); c.autoRotate = false; });
    c.addEventListener('change', () => { if (!this.fly) this.lastInput = Math.max(this.lastInput, c.autoRotate ? this.lastInput : performance.now() - 0); });

    // light
    this.hemi = new THREE.HemisphereLight('#dfe9ff', '#cbb999', 1.15);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff0db', 3.1);
    this.sun.position.set(-110, 170, 95);
    this.sun.castShadow = true;
    const S = this.sun.shadow;
    S.mapSize.set(this.mobile ? 2048 : 4096, this.mobile ? 2048 : 4096);
    S.camera.left = -150; S.camera.right = 150; S.camera.top = 150; S.camera.bottom = -150; S.camera.near = 20; S.camera.far = 520;
    S.bias = -0.0004; S.normalBias = 0.05; S.radius = 3;
    this.scene.add(this.sun); this.scene.add(this.sun.target);

    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.35, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.mobile = matchMedia('(max-width: 820px)').matches;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.setSize(Math.round(w / 2), Math.round(h / 2));
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.85 ? 40 : 30;
    this.applyShift(true);
  }

  private applyShift(force = false) {
    const w = innerWidth, h = innerHeight;
    const tx = (this.cover.l - this.cover.r) / 2, ty = (this.cover.t - this.cover.b) / 2;
    const nx = this.shift.x + (tx - this.shift.x) * (force ? 1 : 0.12), ny = this.shift.y + (ty - this.shift.y) * (force ? 1 : 0.12);
    if (!force && Math.abs(nx - this.shift.x) < 0.05 && Math.abs(ny - this.shift.y) < 0.05) { if (this.camera.view) return; }
    this.shift.x = nx; this.shift.y = ny;
    this.camera.setViewOffset(w, h, -nx, -ny, w, h);
    this.camera.updateProjectionMatrix();
  }

  getView(): View {
    const off = this.camera.position.clone().sub(this.controls.target);
    const sp = new THREE.Spherical().setFromVector3(off);
    return { target: this.controls.target.toArray() as [number, number, number], dist: sp.radius, polar: sp.phi, az: sp.theta };
  }
  setView(v: View) {
    this.controls.target.set(...v.target);
    const off = new THREE.Vector3().setFromSpherical(new THREE.Spherical(v.dist, v.polar, v.az));
    this.camera.position.copy(this.controls.target).add(off);
    this.camera.lookAt(this.controls.target);
  }
  flyTo(to: Partial<View> & { target: [number, number, number] }, dur = 1.8) {
    const from = this.getView();
    const full: View = { target: to.target, dist: to.dist ?? from.dist, polar: to.polar ?? from.polar, az: to.az ?? from.az };
    // shortest azimuth path
    let d = full.az - from.az; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; full.az = from.az + d;
    this.follow = null; this.controls.autoRotate = false;
    this.fly = { from, to: full, t: 0, dur };
  }

  get flying() { return !!this.fly; }
  setNight(on: boolean) { this.nightTarget = on ? 1 : 0; }

  update(dt: number) {
    // day / night blend
    this.night += (this.nightTarget - this.night) * Math.min(1, dt * 2.5);
    if (Math.abs(this.nightTarget - this.night) < 0.002) this.night = this.nightTarget;
    const n = this.night; G.uNight.value = n;
    this.hemi.color.set('#dfe9ff').lerp(new THREE.Color('#41558c'), n);
    this.hemi.groundColor.set('#cbb999').lerp(new THREE.Color('#1b1a26'), n);
    this.hemi.intensity = 1.15 - 0.8 * n;
    this.sun.color.set('#fff0db').lerp(new THREE.Color('#a9bcff'), n);
    this.sun.intensity = 3.1 - 2.75 * n;
    this.scene.environmentIntensity = 0.55 - 0.47 * n;
    this.renderer.toneMappingExposure = 1.0 + 0.1 * n;
    this.scene.background = n > 0.01 ? this.bgCur.copy(this.bgDay).lerp(this.bgNight, n) : null;

    // camera moves
    if (this.fly) {
      this.fly.t += dt / this.fly.dur; const k = ease(Math.min(1, this.fly.t));
      const a = this.fly.from, b = this.fly.to;
      this.setView({
        target: [a.target[0] + (b.target[0] - a.target[0]) * k, a.target[1] + (b.target[1] - a.target[1]) * k, a.target[2] + (b.target[2] - a.target[2]) * k],
        dist: a.dist * Math.pow(b.dist / a.dist, k), polar: a.polar + (b.polar - a.polar) * k, az: a.az + (b.az - a.az) * k,
      });
      if (this.fly.t >= 1) { this.fly = null; this.lastInput = performance.now(); }
    } else if (this.follow) {
      const p = this.follow();
      if (p) {
        const delta = p.clone().sub(this.controls.target).multiplyScalar(Math.min(1, dt * 3));
        this.controls.target.add(delta); this.camera.position.add(delta);
      }
    }
    // gentle idle orbit
    if (!this.fly && !this.follow && performance.now() - this.lastInput > 14000) this.controls.autoRotate = true;
    // keep target on the model
    const t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, -105, 105); t.z = THREE.MathUtils.clamp(t.z, -95, 85); t.y = THREE.MathUtils.clamp(t.y, 0, 20);
    this.controls.update(dt);
    this.applyShift();
  }

  render() {
    if (this.night > 0.02) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}
