import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GeoBuilder, patch, canvasTex, U, seeded } from '../core/shaders';
import { MapData, XZ, Occupancy, pointInPoly, centroid, polyArea, LANE_W, MAJOR, MINOR, EXTENT } from './data';

function fillPoly(g: GeoBuilder, poly: XZ[], y: number, extra: Record<string, number[]>) {
  const p = poly.slice();
  if (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop();
  if (p.length < 3) return;
  const tris = THREE.ShapeUtils.triangulateShape(p.map(([x, z]) => new THREE.Vector2(x, z)), []);
  const base = g.count;
  for (const [x, z] of p) g.v(x, y, z, 0, 1, 0, x, z, extra);
  for (const t of tris) {
    const A = p[t[0]], B = p[t[1]], C = p[t[2]];
    const cy = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (-cy > 0) g.tri(base + t[0], base + t[1], base + t[2]); else g.tri(base + t[0], base + t[2], base + t[1]);
  }
}

export function buildGround() {
  const geo = new THREE.PlaneGeometry(9000, 9000, 1, 1).rotateX(-Math.PI / 2);
  const mat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }), {
    color: `
      float n = fbm(vW.xz*0.02)*0.6 + vnoise(vW.xz*0.35)*0.25 + vnoise(vW.xz*3.0)*0.1;
      vec3 a = vec3(0.085,0.09,0.08); vec3 b = vec3(0.12,0.125,0.11);
      vec3 c = mix(a, b, n);
      // patches of tired lawn between plots
      c = mix(c, vec3(0.07,0.11,0.06), smoothstep(0.55,0.75, fbm(vW.xz*0.012+3.0))*0.7);
      diffuseColor.rgb = c;
      diffuseColor.a = mix(1.0, 0.12, uXray);
    `,
  }, 'ground');
  mat.transparent = true;
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true; m.renderOrder = -1;
  return m;
}

export function buildAreas(map: MapData) {
  const grass = new GeoBuilder({ aK: 1 });
  const water = new GeoBuilder({ aK: 1 });
  for (const a of map.areas) {
    if (a.k === 'water') fillPoly(water, a.p, 0.09, { aK: [0] });
    else fillPoly(grass, a.p, a.k === 'park' ? 0.015 : 0.025, { aK: [a.k === 'park' ? 0 : 1] });
  }
  const grassMat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -0.5, polygonOffsetUnits: -1 }), {
    color: `
      float n = fbm(vW.xz*0.08)*0.7 + vnoise(vW.xz*1.7)*0.3;
      vec3 c = mix(vec3(0.05,0.12,0.035), vec3(0.11,0.20,0.06), n);
      float stripe = step(0.5, fract(vW.x/6.0));
      c *= 0.94 + 0.08*stripe;
      diffuseColor.rgb = c;
      diffuseColor.a = mix(1.0, 0.15, uXray);
    `,
  }, 'grass');
  grassMat.transparent = true;
  const waterMat = patch(new THREE.MeshStandardMaterial({ color: '#0b2a33', roughness: 0.04, metalness: 0.3 }), {
    normal: `
      vec2 q = vW.xz*0.35;
      float e = 0.1;
      float hA = vnoise(q + uTime*0.25) + vnoise(q*2.3 - uTime*0.18)*0.5;
      float hB = vnoise(q + vec2(e,0.0) + uTime*0.25) + vnoise((q+vec2(e,0.0))*2.3 - uTime*0.18)*0.5;
      float hC = vnoise(q + vec2(0.0,e) + uTime*0.25) + vnoise((q+vec2(0.0,e))*2.3 - uTime*0.18)*0.5;
      vec3 wn = normalize(vec3((hA-hB)*0.6, 1.0, (hA-hC)*0.6));
      normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
    `,
    color: 'diffuseColor.a = mix(1.0, 0.2, uXray);',
  }, 'water');
  waterMat.transparent = true;
  const g = new THREE.Mesh(grass.build(), grassMat);
  const w = new THREE.Mesh(water.build(), waterMat);
  g.receiveShadow = true; w.receiveShadow = true;
  g.renderOrder = 0; w.renderOrder = 1;
  const group = new THREE.Group(); group.add(g, w);
  return { group, materials: [grassMat, waterMat] };
}

function crownGeo(seed: number) {
  const r = seeded(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const s = 1.6 + r() * 1.4;
    const ico = new THREE.IcosahedronGeometry(s, 1);
    const pos = ico.getAttribute('position');
    for (let k = 0; k < pos.count; k++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, k);
      v.multiplyScalar(0.82 + r() * 0.3);
      pos.setXYZ(k, v.x, v.y * 0.72, v.z);
    }
    ico.translate((r() - 0.5) * 3.6, 5.2 + r() * 1.8, (r() - 0.5) * 3.6);
    parts.push(ico);
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

function palmGeo() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const f = new THREE.PlaneGeometry(0.9, 4.2, 1, 4);
    const pos = f.getAttribute('position');
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k) + 2.1; // 0..4.2 along frond
      const droop = -0.12 * y * y;
      pos.setXYZ(k, pos.getX(k) * (1 - y / 5), droop, y);
    }
    f.rotateY(a); f.translate(0, 9.2, 0);
    parts.push(f);
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

export function buildTrees(map: MapData, occ: Occupancy) {
  const rnd = seeded(7);
  const broad: THREE.Matrix4[] = [], palms: THREE.Matrix4[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const place = (x: number, z: number, palm: boolean, sc: number) => {
    if (occ.get(x, z)) return;
    occ.fillDisc(x, z, 2.5, 8);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    s.setScalar(sc); p.set(x, 0, z);
    (palm ? palms : broad).push(new THREE.Matrix4().compose(p, q, s));
  };
  const waters = map.areas.filter((a) => a.k === 'water');
  for (const a of map.areas) {
    if (a.k === 'water') continue;
    const area = Math.abs(polyArea(a.p));
    const n = Math.min(900, Math.floor(area / (a.k === 'park' ? 140 : 260)));
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    for (const [x, z] of a.p) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
    for (let i = 0; i < n * 3 && n > 0; i++) {
      const x = minx + rnd() * (maxx - minx), z = minz + rnd() * (maxz - minz);
      if (!pointInPoly(x, z, a.p)) continue;
      if (waters.some((w) => pointInPoly(x, z, w.p))) continue;
      place(x, z, rnd() < 0.18, 0.8 + rnd() * 0.7);
    }
  }
  // roadside rain trees & palms
  for (const r of map.roads) {
    if (r.tun || !(MAJOR.has(r.h) || MINOR.has(r.h) || (r.h === 'service' && r.n))) continue;
    const pts = r.nd.map((i) => map.roadNodes[i]);
    const off = (r.ln * LANE_W) / 2 + 2.4;
    let acc = rnd() * 10;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (map.roadElev[r.nd[i]] > 0.5 || map.roadElev[r.nd[i - 1]] > 0.5) continue;
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = (b[1] - a[1]) / d, nz = -(b[0] - a[0]) / d;
      for (let t = 0; t < d; t += 1) {
        acc += 1;
        if (acc < 11) continue;
        acc = 0;
        const x = a[0] + ((b[0] - a[0]) * t) / d, z = a[1] + ((b[1] - a[1]) * t) / d;
        const palm = /Persiaran (KLCC|Petronas)/.test(r.n) || rnd() < 0.1;
        if (r.ow || r.ln >= 2) { place(x + nx * off, z + nz * off, palm, 0.85 + rnd() * 0.4); }
        place(x - nx * off, z - nz * off, palm, 0.85 + rnd() * 0.4);
      }
    }
  }

  // open plazas & verges inside the model get trees too, in loose clusters
  for (let z = EXTENT.minZ + 6; z < EXTENT.maxZ - 6; z += 9) for (let x = EXTENT.minX + 6; x < EXTENT.maxX - 6; x += 9) {
    const jx = x + (rnd() - 0.5) * 7, jz = z + (rnd() - 0.5) * 7;
    const cluster = Math.sin(jx * 0.045) * Math.cos(jz * 0.05) + Math.sin((jx + jz) * 0.021);
    if (cluster < 0.55 || occ.get(jx, jz) || occ.get(jx + 3, jz) || occ.get(jx - 3, jz) || occ.get(jx, jz + 3) || occ.get(jx, jz - 3)) continue;
    place(jx, jz, rnd() < 0.25, 0.75 + rnd() * 0.5);
  }

  const group = new THREE.Group();
  const leafMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: false });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3b2c', roughness: 0.95 });
  const crown = crownGeo(11);
  const trunk = new THREE.CylinderGeometry(0.18, 0.32, 5.4, 6).translate(0, 2.7, 0);
  const leaves = new THREE.InstancedMesh(crown, leafMat, broad.length);
  const trunks = new THREE.InstancedMesh(trunk, trunkMat, broad.length + palms.length);
  const col = new THREE.Color();
  broad.forEach((m, i) => {
    leaves.setMatrixAt(i, m); trunks.setMatrixAt(i, m);
    col.setHSL(0.23 + rnd() * 0.09, 0.5 + rnd() * 0.25, 0.2 + rnd() * 0.12);
    leaves.setColorAt(i, col);
  });
  const palmTrunk = new THREE.CylinderGeometry(0.16, 0.26, 9.4, 6).translate(0, 4.7, 0);
  const palmTrunks = new THREE.InstancedMesh(palmTrunk, new THREE.MeshStandardMaterial({ color: '#6d604f', roughness: 0.9 }), palms.length);
  const fronds = new THREE.InstancedMesh(palmGeo(), new THREE.MeshStandardMaterial({ color: '#2f5a22', roughness: 0.85, side: THREE.DoubleSide }), palms.length);
  palms.forEach((m, i) => { palmTrunks.setMatrixAt(i, m); fronds.setMatrixAt(i, m); });
  trunks.count = broad.length;
  for (const im of [leaves, trunks, palmTrunks, fronds]) { im.castShadow = true; im.receiveShadow = true; group.add(im); }
  return { group, count: broad.length + palms.length };
}

/** The Jalur Gemilang (Malaysian national flag). */
export function flagTexture() {
  return canvasTex(1024, 512, (c) => {
    const W = 1024, H = 512, sh = H / 14;
    for (let i = 0; i < 14; i++) { c.fillStyle = i % 2 === 0 ? '#cc0001' : '#ffffff'; c.fillRect(0, i * sh, W, sh + 1); }
    const cw = W / 2, ch = sh * 8;
    c.fillStyle = '#010066'; c.fillRect(0, 0, cw, ch);
    // crescent
    const cx = cw * 0.36, cy = ch / 2, r = ch * 0.38;
    c.fillStyle = '#ffcc00'; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#010066'; c.beginPath(); c.arc(cx + r * 0.27, cy, r * 0.86, 0, Math.PI * 2); c.fill();
    // 14-point star
    const sx = cw * 0.66, sy = cy, R = ch * 0.3, r2 = R * 0.45;
    c.fillStyle = '#ffcc00'; c.beginPath();
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 - Math.PI / 2;
      const rr = i % 2 === 0 ? R : r2;
      c.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
    }
    c.closePath(); c.fill();
  });
}

export function makeFlagMaterial(tex: THREE.Texture, amp = 0.6) {
  const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.75 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = 0.0;
        #ifdef USE_INSTANCING
          ph = instanceMatrix[3].x*0.13 + instanceMatrix[3].z*0.07;
        #endif
        float k = uv.x;
        transformed.z += sin(uv.x*7.0 - uTime*5.0 + ph) * ${amp.toFixed(2)} * k + sin(uv.y*3.0 + uTime*3.1 + ph)*0.12*k*${amp.toFixed(2)};
        transformed.y -= k*k*0.15*${amp.toFixed(2)};`);
  };
  mat.customProgramCacheKey = () => 'flag' + amp;
  return mat;
}

export function buildFlag(at: THREE.Vector3) {
  const group = new THREE.Group();
  group.position.copy(at);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 36, 12), new THREE.MeshStandardMaterial({ color: '#e7e9ec', metalness: 0.9, roughness: 0.25 }));
  pole.position.y = 18; pole.castShadow = true;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), new THREE.MeshStandardMaterial({ color: '#ffcc00', metalness: 1, roughness: 0.3 }));
  cap.position.y = 36.2;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.0, 0.8, 24), new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.7 }));
  base.position.y = 0.4;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(14, 7, 40, 16).translate(7, 0, 0), makeFlagMaterial(flagTexture(), 0.9));
  flag.position.set(0.2, 31.5, 0); flag.castShadow = true;
  const light = new THREE.SpotLight('#fff1d6', 0, 70, 0.3, 0.5, 1);
  void light;
  group.add(pole, cap, base, flag);
  group.userData.pickKind = 'flag';
  return group;
}

/** Lake Symphony fountain: GPU particle jets with colour-cycling lights. */
export function buildFountain(map: MapData) {
  const park = map.areas.find((a) => /KLCC Park/i.test(a.n)) || map.areas.find((a) => a.k === 'park');
  const lakes = map.areas.filter((a) => a.k === 'water').map((a) => ({ a, area: Math.abs(polyArea(a.p)), c: centroid(a.p) }));
  lakes.sort((x, y) => y.area - x.area);
  const lake = lakes.find((l) => park && pointInPoly(l.c[0], l.c[1], park.p)) || lakes[0];
  if (!lake) return null;
  const [cx, cz] = lake.c;
  // jets laid out in a line along the lake's long axis
  let maxD = 0, ax = 1, az = 0;
  for (const [x, z] of lake.a.p) { const d = Math.hypot(x - cx, z - cz); if (d > maxD) { maxD = d; ax = (x - cx) / d; az = (z - cz) / d; } }
  const jets: [number, number][] = [];
  const nJ = 22;
  for (let i = 0; i < nJ; i++) {
    const t = (i / (nJ - 1) - 0.5) * Math.min(90, maxD * 1.2);
    const x = cx + ax * t, z = cz + az * t;
    if (pointInPoly(x, z, lake.a.p)) jets.push([x, z]);
  }
  const N = 5200;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const j = jets[i % jets.length];
    pos[i * 3] = j[0]; pos[i * 3 + 1] = 0.2; pos[i * 3 + 2] = j[1];
    seed[i * 4] = Math.random(); seed[i * 4 + 1] = Math.random(); seed[i * 4 + 2] = (i % jets.length) / jets.length; seed[i * 4 + 3] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uNight: U.uNight, uScale: { value: 600 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform float uNight; uniform float uScale; varying vec3 vC; varying float vA;
      void main(){
        float life = 2.4;
        float show = floor(uTime/12.0);
        float t = fract((uTime + aSeed.x*life)/life) * life;
        float wave = 0.6 + 0.4*sin(uTime*0.9 + aSeed.z*12.0 + show);
        float h = (10.0 + 14.0*wave) * (0.85 + 0.3*aSeed.w);
        float vy = sqrt(2.0*9.8*h);
        float ang = aSeed.y*6.2831;
        float spread = 0.6 + 0.9*aSeed.w;
        vec3 p = position;
        p.x += cos(ang)*spread*t; p.z += sin(ang)*spread*t;
        p.y += vy*t - 4.9*t*t;
        if (p.y < 0.1) p.y = 0.1;
        vec4 mv = modelViewMatrix*vec4(p,1.0);
        gl_Position = projectionMatrix*mv;
        gl_PointSize = uScale * (0.25 + 0.2*aSeed.w) / -mv.z;
        vec3 hue = 0.5 + 0.5*cos(6.2831*(aSeed.z*0.6 + uTime*0.08 + vec3(0.0,0.33,0.67)));
        vC = mix(vec3(0.75,0.85,1.0), hue, uNight*0.9) * (0.35 + uNight*0.9);
        vA = (1.0 - t/life) * 0.8;
      }`,
    fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord-0.5; float r = dot(d,d); if (r>0.25) discard; gl_FragColor = vec4(vC, vA*(1.0-r*4.0)); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return { points: pts, centre: new THREE.Vector3(cx, 0, cz), material: mat };
}
