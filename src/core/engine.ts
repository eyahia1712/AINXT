import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { U } from './shaders';
import { EXTENT } from '../world/data';

export type TimeMode = 'day' | 'night';

interface Look { sunDir: THREE.Vector3; sun: number; sunCol: string; hemiSky: string; hemiGround: string; hemi: number; top: string; mid: string; horizon: string; glow: string; fog: string; fogD: number; night: number; exposure: number; bloom: number }
const LOOKS: Record<TimeMode, Look> = {
  // bright tropical late-morning: warm sun, clear blue sky, the model sits on warm paper
  day: { sunDir: new THREE.Vector3(-0.55, 0.78, 0.42), sun: 3.6, sunCol: '#fff0d6', hemiSky: '#cfe4ff', hemiGround: '#b9a98c', hemi: 0.75, top: '#5f9ee8', mid: '#a9cdf2', horizon: '#f4efe4', glow: '#fff3d6', fog: '#efe9dc', fogD: 0.00022, night: 0, exposure: 1.0, bloom: 0.16 },
  // blue-hour night: deep navy, not black, so the colours of the city read
  night: { sunDir: new THREE.Vector3(-0.35, 0.8, 0.45), sun: 0.7, sunCol: '#9fb4ff', hemiSky: '#56658a', hemiGround: '#24222c', hemi: 0.95, top: '#070d24', mid: '#16224a', horizon: '#2c2f5c', glow: '#ff8a4d', fog: '#141a38', fogD: 0.0003, night: 1, exposure: 1.2, bloom: 0.55 },
};

/** Tilt-shift: blur grows away from a horizontal focus band — the "miniature model" look. Separable, run twice. */
const TiltShift = {
  uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uRes: { value: new THREE.Vector2(1, 1) }, uFocus: { value: 0.5 }, uBand: { value: 0.24 }, uAmount: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uDir, uRes; uniform float uFocus, uBand, uAmount; varying vec2 vUv;
    void main(){
      float d = max(0.0, abs(vUv.y - uFocus) - uBand);
      float r = clamp(d * 3.0, 0.0, 1.0) * uAmount * 2.6;
      vec2 st = uDir / uRes * r;
      vec4 c = texture2D(tDiffuse, vUv) * 0.2270270270;
      c += (texture2D(tDiffuse, vUv + st*1.3846153846) + texture2D(tDiffuse, vUv - st*1.3846153846)) * 0.3162162162;
      c += (texture2D(tDiffuse, vUv + st*3.2307692308) + texture2D(tDiffuse, vUv - st*3.2307692308)) * 0.0702702703;
      gl_FragColor = c;
    }`,
};

/** Final grade on the display image: a touch more saturation and a soft vignette. */
const Grade = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.12 }, uVig: { value: 0.22 }, uWarm: { value: 0.02 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat, uVig, uWarm; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299,0.587,0.114));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb += vec3(uWarm, uWarm*0.4, -uWarm);
      vec2 q = vUv - 0.5;
      c.rgb *= 1.0 - uVig * smoothstep(0.35, 0.85, length(q*vec2(1.2,1.0)));
      gl_FragColor = c;
    }`,
};

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: MapControls;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  sun = new THREE.DirectionalLight('#ffffff', 1);
  hemi = new THREE.HemisphereLight('#ffffff', '#000000', 1);
  sky: THREE.Mesh;
  skyU: Record<string, THREE.IUniform>;
  pmrem: THREE.PMREMGenerator;
  envRT: THREE.WebGLRenderTarget | null = null;
  mode: TimeMode = 'day';
  tiltH: ShaderPass; tiltV: ShaderPass; grade: ShaderPass;
  backdrop: THREE.Mesh;
  private fly: { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; t: number; d: number; done?: () => void } | null = null;
  follow: (() => THREE.Vector3 | null) | null = null;
  /** horizontal pixel shift of the projection centre (to centre the city between UI panels) */
  viewShift = 0; private shiftCur = 0; private shiftApplied = NaN;

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 1.0, 6000);
    this.camera.position.set(-420, 330, 560);

    this.controls = new MapControls(this.camera, canvas);
    this.controls.target.set(0, 40, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 1900;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.zoomSpeed = 1.1;
    this.controls.zoomToCursor = true;

    // Sky dome
    this.skyU = {
      uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
      uGlow: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uFog: { value: new THREE.Color() }, uNight: U.uNight, uTime: U.uTime,
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(6000, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
        vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
        fragmentShader: `uniform vec3 uTop,uMid,uHor,uGlow,uSun,uFog; uniform float uNight, uTime; varying vec3 vD;
          float h(vec3 p){ p = fract(p*vec3(443.8975,397.2973,491.1871)); p += dot(p, p.yxz+19.19); return fract((p.x+p.y)*p.z); }
          void main(){
            float y = vD.y;
            vec3 c = mix(uHor, uMid, smoothstep(-0.02, 0.18, y));
            c = mix(c, uTop, smoothstep(0.18, 0.75, y));
            float sd = max(dot(normalize(vD), normalize(uSun)), 0.0);
            c += uGlow * pow(sd, 18.0) * (1.0 - uNight*0.8) * 0.9;
            c += uGlow * pow(1.0 - abs(y), 10.0) * 0.18;
            // light-pollution dome over the city at night
            c += vec3(0.30,0.15,0.18) * pow(1.0 - clamp(y,0.0,1.0), 8.0) * uNight * 0.3;
            c = mix(uFog, c, smoothstep(-0.03, 0.04, y));
            if (uNight > 0.5 && y > 0.05) {
              vec3 g = floor(vD*420.0);
              float s = h(g);
              float tw = 0.6 + 0.4*sin(uTime*2.0 + s*60.0);
              c += vec3(step(0.9975, s)) * tw * smoothstep(0.05, 0.4, y) * 0.9;
            }
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const sc = this.sun.shadow.camera;
    sc.left = -400; sc.right = 400; sc.top = 400; sc.bottom = -400; sc.near = 10; sc.far = 2600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.45;
    this.sun.shadow.radius = 2;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.scene.fog = new THREE.FogExp2('#000000', 0.0004);

    // the table the model sits on: a big soft disc in the backdrop colour that catches the model's shadow
    this.backdrop = new THREE.Mesh(new THREE.CircleGeometry(3200, 96), new THREE.MeshStandardMaterial({ color: '#efe9dc', roughness: 1, metalness: 0 }));
    this.backdrop.rotation.x = -Math.PI / 2; this.backdrop.position.y = -32;
    this.backdrop.receiveShadow = true;
    this.scene.add(this.backdrop);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    // Post-processing
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.5, 0.32, 0.9);
    this.composer.addPass(this.bloom);
    this.tiltH = new ShaderPass(TiltShift); this.tiltV = new ShaderPass(TiltShift);
    (this.tiltV.uniforms.uDir.value as THREE.Vector2).set(0, 1);
    this.composer.addPass(this.tiltH); this.composer.addPass(this.tiltV);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(this.grade);
    this.composer.addPass(new SMAAPass());

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.shiftApplied = NaN; this.applyShift();
    const pr = this.renderer.getPixelRatio();
    for (const p of [this.tiltH, this.tiltV]) (p.uniforms.uRes.value as THREE.Vector2).set(w * pr, h * pr);
  }

  private applyShift() {
    if (Math.abs(this.shiftCur - this.shiftApplied) < 0.3) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.setViewOffset(w, h, this.shiftCur, 0, w, h);
    this.shiftApplied = this.shiftCur;
  }

  setTime(mode: TimeMode) {
    this.mode = mode;
    const L = LOOKS[mode];
    this.sun.color.set(L.sunCol); this.sun.intensity = L.sun;
    this.hemi.color.set(L.hemiSky); this.hemi.groundColor.set(L.hemiGround); this.hemi.intensity = L.hemi;
    (this.skyU.uTop.value as THREE.Color).set(L.top);
    (this.skyU.uMid.value as THREE.Color).set(L.mid);
    (this.skyU.uHor.value as THREE.Color).set(L.horizon);
    (this.skyU.uGlow.value as THREE.Color).set(L.glow);
    (this.skyU.uSun.value as THREE.Vector3).copy(L.sunDir).normalize();
    const fog = this.scene.fog as THREE.FogExp2; fog.color.set(L.fog); fog.density = L.fogD;
    (this.skyU.uFog.value as THREE.Color).set(L.fog);
    U.uNight.value = L.night;
    this.renderer.toneMappingExposure = L.exposure;
    this.bloom.strength = L.bloom;
    this.bloom.threshold = mode === 'day' ? 0.98 : 0.86;
    (this.backdrop.material as THREE.MeshStandardMaterial).color.set(mode === 'day' ? '#efe9dc' : '#161c3a');
    this.grade.uniforms.uSat.value = mode === 'day' ? 1.06 : 1.15;
    this.grade.uniforms.uWarm.value = mode === 'day' ? 0.015 : -0.01;
    this.grade.uniforms.uVig.value = mode === 'day' ? 0.18 : 0.3;
    this.rebuildEnv();
  }

  /** Environment map rendered from the sky plus a ring of "city glow" so glass towers reflect something. */
  rebuildEnv() {
    const envScene = new THREE.Scene();
    const sky = this.sky.clone();
    sky.material = (this.sky.material as THREE.ShaderMaterial).clone();
    (sky.material as THREE.ShaderMaterial).uniforms = this.skyU;
    sky.scale.setScalar(0.01);
    envScene.add(sky);
    const night = U.uNight.value;
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(night > 0.5 ? '#ffb070' : '#dfe8f2').multiplyScalar(night > 0.5 ? 1.6 : 1.1), side: THREE.BackSide });
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const b = new THREE.Mesh(new THREE.BoxGeometry(4, 6 + Math.random() * 14, 4), ringMat);
      b.position.set(Math.cos(a) * 45, 0, Math.sin(a) * 45);
      envScene.add(b);
    }
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 24), new THREE.MeshBasicMaterial({ color: night > 0.5 ? '#121630' : '#b9b3a4' }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -6;
    envScene.add(ground);
    this.envRT?.dispose();
    this.envRT = this.pmrem.fromScene(envScene, 0.02);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = night > 0.5 ? 0.5 : 0.45;
  }

  flyTo(target: THREE.Vector3, dist = 220, pitch = 0.75, yaw?: number, dur = 1.8, done?: () => void) {
    const cur = this.camera.position.clone().sub(this.controls.target);
    const y = yaw ?? Math.atan2(cur.x, cur.z);
    const p1 = new THREE.Vector3(
      target.x + Math.sin(y) * Math.cos(pitch) * dist,
      target.y + Math.sin(pitch) * dist,
      target.z + Math.cos(y) * Math.cos(pitch) * dist,
    );
    this.fly = { p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1, t1: target.clone(), t: 0, d: dur, done };
  }
  get flying() { return !!this.fly; }

  update(dt: number) {
    this.shiftCur += (this.viewShift - this.shiftCur) * Math.min(1, dt * 7);
    this.applyShift();
    if (this.fly) {
      const f = this.fly;
      f.t = Math.min(1, f.t + dt / f.d);
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      // arc up a little in the middle so the move reads as a "drone" flight
      const lift = Math.sin(e * Math.PI) * Math.min(90, f.p0.distanceTo(f.p1) * 0.2);
      this.camera.position.lerpVectors(f.p0, f.p1, e); this.camera.position.y += lift;
      this.controls.target.lerpVectors(f.t0, f.t1, e);
      if (f.t >= 1) { const d = f.done; this.fly = null; d?.(); }
    } else if (this.follow) {
      const p = this.follow();
      if (p) {
        const delta = p.clone().sub(this.controls.target);
        this.controls.target.add(delta);
        this.camera.position.add(delta);
      } else this.follow = null;
    }
    // keep target within the city
    const t = this.controls.target;
    t.x = THREE.MathUtils.clamp(t.x, EXTENT.minX, EXTENT.maxX);
    t.z = THREE.MathUtils.clamp(t.z, EXTENT.minZ, EXTENT.maxZ);
    if (!this.fly) this.controls.update();

    // the model is small: one fixed shadow frustum covers it all
    const tx = 0, tz = 25;
    // tilt-shift strongest when looking at the whole model, gentle at street level
    const dist = this.camera.position.distanceTo(t);
    const amt = THREE.MathUtils.smoothstep(dist, 60, 520) * (this.mode === 'day' ? 1.0 : 0.75);
    this.tiltH.uniforms.uAmount.value = amt; this.tiltV.uniforms.uAmount.value = amt;
    const L = LOOKS[this.mode];
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + L.sunDir.x * 1200, L.sunDir.y * 1200, tz + L.sunDir.z * 1200);
    this.sky.position.copy(this.camera.position);
  }

  render() { this.composer.render(); }
}
