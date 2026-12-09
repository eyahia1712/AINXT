import * as THREE from 'three';
import { GeoBuilder, patch } from '../core/shaders';
import { MapData, XZ, centroid } from './data';
import { extrude } from './buildings';

/**
 * Petronas Twin Towers built from the real OpenStreetMap building:part tiers
 * (8-point star floor plates with setbacks), plus pinnacles, skybridge legs
 * and night illumination.
 */
export function buildPetronas(map: MapData) {
  const group = new THREE.Group();
  const towers = map.towerParts.filter((p) => /Tower [12]/.test(p.n));
  const centres: XZ[] = towers.map((t) => centroid(t.p));
  const isPetronas = (c: XZ) => centres.some((t) => Math.hypot(t[0] - c[0], t[1] - c[1]) < 60);

  const g = new GeoBuilder({ aP: 2 });
  for (const p of map.towerParts) {
    const c = centroid(p.p);
    if (!isPetronas(c)) continue;
    const metal = p.m === 'metal' ? 1 : 0;
    const bridge = p.mh > 100 ? 1 : 0;
    // building:part heights are absolute tops; tiers start at the ground unless min_height set
    extrude(g, p.p, p.mh, p.h, (roof) => ({ aP: [metal + bridge * 2, roof ? 1 : 0] }));
  }

  const mat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.9 }), {
    vHead: 'attribute vec2 aP; attribute vec2 aUv; varying vec2 vP; varying vec2 vPU;',
    vBody: 'vP = aP; vPU = aUv;',
    fHead: 'varying vec2 vP; varying vec2 vPU; float gBand; float gFin;',
    color: `
      float y = vW.y;
      float fl = fract(y / 4.0);
      // anti-aliased bands: fade to their average once they get sub-pixel (no moiré)
      float wb = fwidth(y / 4.0);
      gBand = smoothstep(0.18 - wb, 0.18 + wb, fl) * (1.0 - smoothstep(0.66 - wb, 0.66 + wb, fl));
      gBand = mix(gBand, 0.48, smoothstep(0.18, 0.45, wb));
      float fx = fract(vPU.x / 1.35); float wf = fwidth(vPU.x / 1.35);
      gFin = smoothstep(0.82 - wf, 0.82 + wf, fx);
      gFin = mix(gFin, 0.18, smoothstep(0.2, 0.5, wf));      // vertical stainless fins
      if (vP.y > 0.5) { gBand = 0.0; gFin = 0.0; }
      if (y < 6.0) gBand = 0.0;
      vec3 steel = vec3(0.78,0.80,0.83);
      vec3 glass = vec3(0.05,0.075,0.10);
      vec3 c = mix(steel, glass, gBand * (1.0 - gFin));
      if (vP.x > 0.5 && vP.x < 1.5) c = vec3(0.82,0.84,0.88);
      diffuseColor.rgb = c;
      if (uXray > 0.5) diffuseColor.a = 0.25;
    `,
    rough: 'roughnessFactor = mix(0.28, 0.05, gBand*(1.0-gFin));',
    metal: 'metalnessFactor = mix(mix(0.5, 0.3, gBand), mix(0.95, 0.6, gBand), uNight);',
    emissive: `
      float y2 = vW.y;
      float lift = 0.55 + 0.45*smoothstep(0.0, 380.0, y2);
      vec3 silver = vec3(0.92,0.94,1.0);
      // the towers' iconic night glow: steel sunshades lit, windows warm
      float steelLit = (1.0 - gBand) + gFin*0.5;
      vec3 e = silver * steelLit * 0.5 * lift;
      float r = h11(floor(y2/4.0) + vP.x*3.0);
      float r2 = h21(floor(vec2(vPU.x/9.0, y2/4.0)));
      e += vec3(1.0,0.86,0.66) * gBand * (0.18 + 0.22*r + 0.12*step(0.7, r2));
      if (vP.x > 0.5 && vP.x < 1.5) e = silver * 1.4 * lift;
      if (vP.y > 0.5) e *= 0.25;
      totalEmissiveRadiance += e * (0.06 + uNight * 0.94);
      // daylight: polished stainless catches the sun
      totalEmissiveRadiance += (1.0 - uNight) * vec3(0.22,0.23,0.25) * ((1.0 - gBand) + gFin*0.6) * (0.75 + 0.25*smoothstep(0.0, 420.0, y2));
      // daytime: sky reflected in the ribbon glass
      totalEmissiveRadiance += (1.0 - uNight) * gBand * (1.0 - gFin) * vec3(0.06,0.10,0.16) * (0.7 + 0.3*smoothstep(0.0, 400.0, y2));
      if (uSel > 9990.0 && uSel < 9992.0) totalEmissiveRadiance += vec3(1.0,0.42,0.05)*(0.25+0.15*sin(uTime*5.0));
      else if (uHover > 9990.0 && uHover < 9992.0) totalEmissiveRadiance += vec3(1.0,0.5,0.15)*0.12;
    `,
  }, 'petronas');
  const mesh = new THREE.Mesh(g.build(), mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.userData.pickKind = 'petronas';
  group.add(mesh);

  // Pinnacles: needle + rings + aviation light
  const steel = new THREE.MeshStandardMaterial({ color: '#d9dde3', metalness: 1, roughness: 0.18, emissive: '#cfd8ff', emissiveIntensity: 0.22 });
  const red = new THREE.MeshBasicMaterial({ color: '#ff2a2a' });
  const aviation: THREE.Mesh[] = [];
  for (const c of centres) {
    const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 1.1, 46, 12), steel);
    needle.position.set(c[0], 410 + 23, c[1]);
    group.add(needle);
    for (const [y, r] of [[388, 3.2], [398, 2.4], [406, 1.8], [418, 1.3]] as const) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.35, 8, 24), steel);
      ring.rotation.x = Math.PI / 2; ring.position.set(c[0], y, c[1]);
      group.add(ring);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r * 0.9, 16, 12), steel);
      ball.position.set(c[0], y + 2.5, c[1]); ball.scale.y = 0.6;
      group.add(ball);
    }
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), red);
    light.position.set(c[0], 453, c[1]);
    group.add(light); aviation.push(light);
  }

  // Skybridge legs (two-hinged arch meeting under the bridge at level 41/42)
  const bridgePart = map.towerParts.find((p) => p.mh > 100);
  if (bridgePart && centres.length === 2) {
    const bc = centroid(bridgePart.p);
    const B = new THREE.Vector3(bc[0], 170, bc[1]);
    for (const c of centres) {
      const dir = new THREE.Vector3(bc[0] - c[0], 0, bc[1] - c[1]).normalize();
      const A = new THREE.Vector3(c[0] + dir.x * 21, 122, c[1] + dir.z * 21);
      for (const side of [-1, 1]) {
        const perp = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(side * 1.6);
        const a = A.clone().add(perp), b = B.clone().add(perp);
        const len = a.distanceTo(b);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, len, 10), steel);
        leg.position.copy(a).lerp(b, 0.5);
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        group.add(leg);
      }
    }
    // bridge glow strip
    const strip = new THREE.Mesh(new THREE.BoxGeometry(56, 0.6, 0.6), new THREE.MeshBasicMaterial({ color: '#e8f0ff' }));
    strip.position.set(bc[0], 169.5, bc[1]);
    strip.rotation.y = -Math.atan2(centres[1][1] - centres[0][1], centres[1][0] - centres[0][0]);
    group.add(strip);
  }

  group.userData.aviation = aviation;
  return { group, mesh, centres, material: mat };
}
