import * as THREE from 'three';
import { patch, canvasTex } from '../core/shaders';
import { EXTENT } from './data';

/**
 * The model base. KLCC is presented as a city-planning model: a paved block on a plinth.
 * The plinth sides are a tinted acrylic cut through the soil, so the LRT tunnels and trains
 * running under KLCC are always visible from the side.
 */
export const PLINTH_DEPTH = 30;

export function buildPlinth() {
  const group = new THREE.Group();
  const W = EXTENT.maxX - EXTENT.minX, D = EXTENT.maxZ - EXTENT.minZ;
  const cx = (EXTENT.minX + EXTENT.maxX) / 2, cz = (EXTENT.minZ + EXTENT.maxZ) / 2;

  // ---- top: city paving between the plots
  const topMat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92 }), {
    color: `
      vec2 t = vW.xz / 1.6; vec2 f = abs(fract(t) - 0.5);
      float joint = smoothstep(0.46, 0.5, max(f.x, f.y));
      float n = vnoise(vW.xz*0.08)*0.5 + vnoise(vW.xz*0.9)*0.25 + h21(floor(t))*0.25;
      vec3 c = mix(vec3(0.58,0.56,0.51), vec3(0.68,0.66,0.61), n);
      // planted verges here and there
      float g = smoothstep(0.62, 0.72, fbm(vW.xz*0.018 + 7.0));
      c = mix(c, vec3(0.20,0.40,0.12) * (0.8 + 0.4*vnoise(vW.xz*0.7)), g * 0.85);
      diffuseColor.rgb = c * (1.0 - joint*0.18);
      diffuseColor.a = mix(1.0, 0.12, uXray);
    `,
  }, 'plinthTop');
  topMat.transparent = true;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), topMat);
  top.position.set(cx, 0, cz);
  top.receiveShadow = true; top.renderOrder = -1;
  group.add(top);

  // ---- sides: soil strata behind tinted acrylic
  const sideMat = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.0, transparent: true, depthWrite: false, side: THREE.FrontSide }), {
    color: `
      float y = -vW.y;
      float w = (vnoise(vec2(vW.x + vW.z, 0.0)*0.05) - 0.5) * 2.2 + (vnoise(vec2(vW.x - vW.z, 3.0)*0.2) - 0.5) * 0.6;
      vec3 c;
      float a;
      if (y < 1.4) { c = vec3(0.16,0.16,0.17); a = 0.97; }                       // road base / slab
      else if (y < 4.5 + w) { c = vec3(0.36,0.23,0.13); a = 0.9; }                // topsoil
      else if (y < 12.0 + w) { c = vec3(0.78,0.47,0.22); a = 0.62; }              // laterite clay
      else if (y < 21.0 + w*1.5) { c = vec3(0.86,0.66,0.40); a = 0.52; }          // sandy alluvium
      else { c = vec3(0.55,0.56,0.58); a = 0.7; }                                  // Kenny Hill / limestone
      c *= 0.85 + 0.3*vnoise(vW.xy*vec2(0.9,1.6) + vW.zy*0.7);
      // pebbles
      c *= 1.0 - 0.25*step(0.86, h21(floor(vec2(vW.x+vW.z, vW.y)*1.4)));
      // acrylic: faint vertical sheen and a bright top lip
      float lip = 1.0 - smoothstep(0.0, 0.35, abs(y - 0.0));
      c = mix(c, vec3(1.0), lip*0.6);
      diffuseColor.rgb = c;
      diffuseColor.a = a;
    `,
  }, 'plinthSide');
  const sides = new THREE.Group();
  const H = PLINTH_DEPTH;
  const mk = (w: number, x: number, z: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), sideMat);
    m.position.set(x, -H / 2, z); m.rotation.y = ry; m.renderOrder = 5;
    sides.add(m);
  };
  mk(W, cx, EXTENT.maxZ, 0);
  mk(W, cx, EXTENT.minZ, Math.PI);
  mk(D, EXTENT.maxX, cz, Math.PI / 2);
  mk(D, EXTENT.minX, cz, -Math.PI / 2);
  group.add(sides);

  // bottom slab
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(W + 2, 1.5, D + 2), new THREE.MeshStandardMaterial({ color: '#23262c', roughness: 0.6 }));
  bottom.position.set(cx, -H - 0.75, cz); bottom.receiveShadow = true; bottom.castShadow = true;
  group.add(bottom);

  // brand edge: a U Mobile orange band round the top of the model
  const bandMat = new THREE.MeshStandardMaterial({ color: '#ff6a13', emissive: '#ff6a13', emissiveIntensity: 0.25, roughness: 0.4 });
  const band = (w: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), bandMat);
    m.position.set(x, -0.6, z); group.add(m);
  };
  band(W + 1.6, 0.8, cx, EXTENT.maxZ + 0.4); band(W + 1.6, 0.8, cx, EXTENT.minZ - 0.4);
  band(0.8, D, EXTENT.maxX + 0.4, cz); band(0.8, D, EXTENT.minX - 0.4, cz);

  // nameplate on the front face
  const plate = canvasTex(1024, 160, (g) => {
    const w = 1024, h = 160;
    g.fillStyle = '#111110'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffc300'; g.fillRect(0, 0, 14, h);
    g.fillStyle = '#faf9f5';
    g.font = '800 italic 58px Archivo, sans-serif'; g.textBaseline = 'middle';
    g.fillText('KLCC', 44, 62);
    g.font = '500 30px Archivo, sans-serif';
    g.fillText('Kuala Lumpur City Centre', 218, 64);
    g.fillStyle = '#b9b5aa';
    g.font = '500 22px "Geist Mono", monospace';
    g.fillText('3.1579° N  101.7118° E  ·  U-SHIELD LIVE DIGITAL TWIN  ·  MAP © OPENSTREETMAP', 44, 122);
  });
  const np = new THREE.Mesh(new THREE.PlaneGeometry(128, 20), new THREE.MeshBasicMaterial({ map: plate, toneMapped: false }));
  np.position.set(cx - W / 2 + 80, -H * 0.5, EXTENT.maxZ + 0.9);
  group.add(np);

  return { group, top, materials: [topMat] };
}
