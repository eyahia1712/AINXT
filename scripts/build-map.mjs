// Converts the OpenStreetMap extract of KLCC (data-raw/) into a compact
// local-metre map used by the 3D scene (public/data/klcc.json).
// Map data © OpenStreetMap contributors, ODbL 1.0.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const osm = JSON.parse(readFileSync(new URL('../data-raw/klcc-osm.json', import.meta.url)));
const parts = JSON.parse(readFileSync(new URL('../data-raw/klcc-parts.json', import.meta.url)));

// Origin: midpoint of the two Petronas towers (from OSM building:part centres)
const LAT0 = 3.1579205, LON0 = 101.7117925;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180), MZ = 110574;
const r1 = (v) => Math.round(v * 10) / 10;
const proj = ([lat, lon]) => [r1((lon - LON0) * MX), r1(-(lat - LAT0) * MZ)];

const nodes = new Map();
for (const src of [osm, parts]) for (const e of src.elements) if (e.type === 'node') nodes.set(e.id, [e.lat, e.lon]);
const ways = new Map();
for (const src of [osm, parts]) for (const e of src.elements) if (e.type === 'way') ways.set(e.id, e);

const ptsOf = (w) => w.nodes.filter((n) => nodes.has(n)).map((n) => proj(nodes.get(n)));
const nameOf = (t) => t.name || t['name:en'] || '';

const DRIVE = {
  motorway: [3, 80], motorway_link: [1, 60], trunk: [3, 70], trunk_link: [1, 50],
  primary: [3, 70], primary_link: [1, 50], secondary: [2, 50], secondary_link: [1, 40],
  tertiary: [2, 50], tertiary_link: [1, 40], residential: [1, 40], unclassified: [1, 40],
  living_street: [1, 20], service: [1, 20],
};
const WALK = new Set(['footway', 'pedestrian', 'path', 'steps', 'cycleway']);

const roads = [], walks = [], buildings = [], areas = [], rail = [], stations = [];
const roadNodeIds = new Map(); // osm node id -> index
const roadNodes = [];
const nodeIdx = (id) => {
  if (!roadNodeIds.has(id)) { roadNodeIds.set(id, roadNodes.length); roadNodes.push(proj(nodes.get(id))); }
  return roadNodeIds.get(id);
};
const walkNodeIds = new Map();
const walkNodes = [];
const wIdx = (id) => {
  if (!walkNodeIds.has(id)) { walkNodeIds.set(id, walkNodes.length); walkNodes.push(proj(nodes.get(id))); }
  return walkNodeIds.get(id);
};

const petronasOutline = 'Menara Berkembar Petronas';

for (const w of osm.elements) {
  if (w.type !== 'way') continue;
  const t = w.tags || {};
  const ids = w.nodes.filter((n) => nodes.has(n));
  if (ids.length < 2) continue;

  if (t.highway && DRIVE[t.highway] && t.area !== 'yes') {
    const [defLanes, defSpeed] = DRIVE[t.highway];
    let ow = 0;
    if (t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || t.highway === 'motorway') ow = 1;
    if (t.oneway === '-1') ow = -1;
    const lanes = Math.max(1, Math.min(7, parseInt(t.lanes) || (ow ? defLanes : defLanes * 2)));
    roads.push({
      id: w.id, n: nameOf(t), h: t.highway, ow, ln: lanes,
      ms: parseInt(t.maxspeed) || defSpeed,
      lay: parseInt(t.layer) || 0,
      tun: t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage' ? 1 : 0,
      br: t.bridge && t.bridge !== 'no' ? 1 : 0,
      nd: ids.map(nodeIdx),
    });
    continue;
  }
  if (t.highway && WALK.has(t.highway) && t.area !== 'yes') {
    if (t.tunnel && t.tunnel !== 'no') continue;
    walks.push({ h: t.highway, lay: parseInt(t.layer) || 0, br: t.bridge && t.bridge !== 'no' ? 1 : 0, nd: ids.map(wIdx) });
    continue;
  }
  if (t.building) {
    const name = nameOf(t);
    let h = parseFloat(t.height);
    const lv = parseInt(t['building:levels']);
    if (!h && lv) h = lv * 3.6 + 2;
    const known = !!h;
    if (name === petronasOutline) h = 22; // podium; towers come from building:part
    if (!h) {
      // deterministic pseudo-random low/mid-rise for untagged footprints
      const s = (w.id * 2654435761) % 1000 / 1000;
      h = 9 + s * 24;
    }
    const minH = parseFloat(t.min_height) || 0;
    if (parseInt(t.layer) < 0 && !t['building:levels']) continue; // underground structures
    buildings.push({
      id: w.id, n: name, h: r1(h), mh: minH, k: known ? 1 : 0,
      use: t['building:use'] || t.building, lv: lv || 0,
      p: ptsOf(w),
    });
    continue;
  }
  let kind = null;
  if (t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'recreation_ground') kind = 'park';
  else if (t.landuse === 'grass') kind = 'grass';
  else if (t.natural === 'water') kind = 'water';
  if (kind && w.nodes[0] === w.nodes[w.nodes.length - 1]) {
    areas.push({ k: kind, n: nameOf(t), p: ptsOf(w) });
    continue;
  }
  if (t.railway === 'light_rail' || t.railway === 'subway') {
    rail.push({ n: t.name || '', k: t.railway, lay: parseInt(t.layer) || 0, p: ptsOf(w) });
  }
}

// Petronas + Maxis 3D parts
const towerParts = [];
for (const w of parts.elements) {
  if (w.type !== 'way') continue;
  const t = w.tags || {};
  towerParts.push({ id: w.id, n: t.name || '', h: parseFloat(t.height) || 0, mh: parseFloat(t.min_height) || 0, m: t['building:material'] || '', p: ptsOf(w) });
}

for (const e of osm.elements) {
  if (e.type !== 'node' || !e.tags) continue;
  const t = e.tags;
  if (t.railway === 'station' || t.railway === 'subway_entrance' || t.public_transport === 'station') {
    stations.push({ k: t.railway === 'subway_entrance' ? 'entrance' : 'station', n: t.name || '', ref: t.ref || '', line: t.network || '', p: proj([e.lat, e.lon]) });
  }
}

const out = {
  attribution: '© OpenStreetMap contributors (ODbL)',
  origin: { lat: LAT0, lon: LON0 },
  roadNodes, roads, walkNodes, walks, buildings, towerParts, areas, rail, stations,
};
mkdirSync(new URL('../public/data/', import.meta.url), { recursive: true });
writeFileSync(new URL('../public/data/klcc.json', import.meta.url), JSON.stringify(out));
console.log({
  roads: roads.length, roadNodes: roadNodes.length, walks: walks.length, walkNodes: walkNodes.length,
  buildings: buildings.length, towerParts: towerParts.length, areas: areas.length, rail: rail.length, stations: stations.length,
});
