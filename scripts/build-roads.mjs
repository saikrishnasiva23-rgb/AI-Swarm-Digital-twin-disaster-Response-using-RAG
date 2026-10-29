#!/usr/bin/env node
/**
 * DATA-BUILD-GEO — real Puducherry road network (ARCHITECTURE 5.1–5.3):
 *   public/geographic_data/roads.geojson        one LineString per graph edge (feature i == edge i)
 *   public/geographic_data/roadgraph.json       compact routing graph (flat arrays)
 *   public/geographic_data/intersections.geojson  nodes with degree ≥ 3
 *   data-raw/parts/build-roads.json              metadata fragment (merged by finalize-data.mjs)
 *
 * Inputs (read-only): data-raw/overpass/roads_core__*.json (all drivable classes over regions.core) +
 * roads_sim_major__*.json (major classes over regions.sim), deduped by way id; config/region.json;
 * terrain/dem.json+dem.bin (node elevations, bilinear); the baked coastline.geojson (coastal flag) — if it is
 * missing the coastline is rebuilt from data-raw with the same library code (lib/geo-coast.mjs).
 *
 * Pipeline (decisions documented in lib/geo-roads.mjs):
 *  1. keep drivable ways: region.json coreHighways inside regions.core (any vertex in the core bbox),
 *     simHighways everywhere in regions.sim; drop parking aisles/driveways/drive-throughs, area=yes,
 *     construction/proposed and ways whose effective motor-car access is no/private.
 *  2. normalise oneway (oneway=-1 ways are geometrically reversed so stored direction = travel direction).
 *  3. trim each way to regions.sim at real OSM nodes (runs of consecutive inside nodes; no synthetic vertices).
 *  4. split at nodes shared by ≥ 2 kept ways, way endpoints and repeated nodes (loops); closed loops are split
 *     at their middle vertex (no self-loop edges).
 *  5. weakly connected components: components with < 5 edges are dropped (reported); everything else is kept.
 *  6. edge order: tier ascending (major roads first, for progressive rendering), then way id, then split index.
 *  7. attributes: roadClass/tier/speedKph/lanes/maxspeed/surface/bridge/tunnel/layer, lengthM (haversine),
 *     coastal (any vertex ≤ 400 m from the coastline), corridor (tier ≤ 3, grouped from ref/name).
 *  8. node elevation: bilinear DEM sample (m above MSL, SRTM-derived, ESTIMATED for a road surface).
 * Coordinates are written with 6 decimals; lengthM 0.1 m; elev 0.01 m.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  OUT_DIR, OSM_SOURCE, OSM_LICENSE, loadRegion, loadFetchManifest, loadOverpass, latestFetch, loadDem,
  writeFeatureCollection, writeJSON, writePart, round6, roundN, readJSON, logger,
} from './lib/geo-io.mjs';
import { lineLengthM, haversineM, SegmentGrid, bboxArray } from './lib/geo-geom.mjs';
import { sampleBilinear } from './lib/geo-grid.mjs';
import { buildCoastline } from './lib/geo-coast.mjs';
import {
  exclusionReason, roadAttributes, onewayCode, dedupeConsecutive, trimToBox, splitPieces, buildGraph,
  weakComponents, directedCSR, strongComponents, shortestPath, corridorLabels,
} from './lib/geo-roads.mjs';

const log = logger('build-roads');
const region = loadRegion();
const SIM = region.regions.sim;
const CORE = region.regions.core;
const manifest = loadFetchManifest();
const dem = loadDem();
const MIN_COMPONENT_EDGES = 5;
const COASTAL_M = 400;

// ------------------------------------------------------------------------------------------- 1–3 ways → pieces
const rawCore = loadOverpass('roads_core').elements;
const rawSim = loadOverpass('roads_sim_major').elements;
const ways = new Map();
for (const w of [...rawCore, ...rawSim]) if (w.type === 'way') ways.set(w.id, w);
const wayList = [...ways.values()].sort((a, b) => a.id - b.id);
const cfg = { coreHighways: new Set(region.roads.coreHighways), simHighways: new Set(region.roads.simHighways), inCore: false };
const excluded = {};
const pieces = [];
let reversedWays = 0;
let keptWays = 0;
for (const w of wayList) {
  const tags = w.tags || {};
  const coords = w.geometry.map((g) => (g ? [g.lon, g.lat] : null));
  if (coords.some((c) => !c) || coords.length !== w.nodes.length) { excluded['incomplete geometry'] = (excluded['incomplete geometry'] || 0) + 1; continue; }
  cfg.inCore = coords.some(([x, y]) => x >= CORE.west && x <= CORE.east && y >= CORE.south && y <= CORE.north);
  const reason = exclusionReason(tags, cfg);
  if (reason) { excluded[reason] = (excluded[reason] || 0) + 1; continue; }
  let { nodes, coords: cs } = dedupeConsecutive(w.nodes, coords);
  const ow = onewayCode(tags);
  if (ow === -1) { nodes = nodes.slice().reverse(); cs = cs.slice().reverse(); reversedWays++; }
  const runs = trimToBox(nodes, cs, SIM);
  if (!runs.length) { excluded['outside regions.sim'] = (excluded['outside regions.sim'] || 0) + 1; continue; }
  keptWays++;
  const attrs = roadAttributes(tags);
  for (const r of runs) pieces.push({ wayId: w.id, nodes: r.nodes, coords: r.coords, attrs, oneway: ow === 0 ? 0 : 1 });
}
log(`ways: ${ways.size} unique raw (core ${rawCore.length}, sim-major ${rawSim.length}) → ${keptWays} kept, ${pieces.length} pieces; oneway=-1 reversed: ${reversedWays}`);
log(`excluded: ${JSON.stringify(excluded)}`);

// ------------------------------------------------------------------------------------------- 4 split
let edges = splitPieces(pieces);
for (const e of edges) {
  e.tier = e.piece.attrs.tier;
  e.lengthM = lineLengthM(e.coords);
}
edges.sort((a, b) => (a.tier - b.tier) || (a.wayId - b.wayId) || (a.k - b.k));
log(`split: ${edges.length} edges`);

// ------------------------------------------------------------------------------------------- 5 components
let g = buildGraph(edges);
const wc = weakComponents(g.nodeCount, g.from, g.to);
const compEdges = new Array(wc.count).fill(0);
const compLen = new Array(wc.count).fill(0);
for (let e = 0; e < edges.length; e++) { compEdges[wc.comp[g.from[e]]]++; compLen[wc.comp[g.from[e]]] += edges[e].lengthM; }
const keepComp = compEdges.map((n) => n >= MIN_COMPONENT_EDGES);
const dropped = [];
for (let c = 0; c < wc.count; c++) {
  if (keepComp[c]) continue;
  const es = edges.filter((e, i) => wc.comp[g.from[i]] === c);
  dropped.push({ edges: compEdges[c], lengthM: Math.round(compLen[c]), ways: [...new Set(es.map((e) => e.wayId))], names: [...new Set(es.map((e) => e.piece.attrs.name).filter(Boolean))], highways: [...new Set(es.map((e) => e.piece.attrs.highway))] });
}
const droppedEdges = dropped.reduce((a, d) => a + d.edges, 0);
edges = edges.filter((e, i) => keepComp[wc.comp[g.from[i]]]);
g = buildGraph(edges);
const wc2 = weakComponents(g.nodeCount, g.from, g.to);
const sizes2 = new Array(wc2.count).fill(0);
for (let e = 0; e < edges.length; e++) sizes2[wc2.comp[g.from[e]]]++;
sizes2.sort((a, b) => b - a);
log(`components: ${wc.count} weak components before; dropped ${dropped.length} with < ${MIN_COMPONENT_EDGES} edges (${droppedEdges} edges, ${(dropped.reduce((a, d) => a + d.lengthM, 0) / 1000).toFixed(1)} km); kept ${wc2.count} (edges per component: ${sizes2.slice(0, 8).join(', ')}${sizes2.length > 8 ? ', …' : ''})`);

// ------------------------------------------------------------------------------------------- 7 attributes
let coastLines;
const coastFile = path.join(OUT_DIR, 'coastline.geojson');
if (fs.existsSync(coastFile)) {
  coastLines = readJSON(coastFile).features.map((f) => f.geometry.coordinates);
  log(`coastline: baked coastline.geojson (${coastLines.length} line(s))`);
} else {
  coastLines = buildCoastline(loadOverpass('coastline').elements.filter((e) => e.type === 'way'), SIM, dem).pieces.map((p) => p.coords);
  log('coastline: coastline.geojson missing → rebuilt from data-raw with lib/geo-coast.mjs (run build-geography first to bake it)');
}
const coastIndex = new SegmentGrid(coastLines, 0.005);
const corridors = corridorLabels(edges.map((e) => ({ tier: e.tier, ref: e.piece.attrs.ref, name: e.piece.attrs.name, lengthM: e.lengthM })));
const features = [];
const E = edges.length;
const eId = new Array(E);
const eLen = new Float64Array(E);
const eSpeed = new Float32Array(E);
const eTier = new Uint8Array(E);
const eOneway = new Uint8Array(E);
const eBridge = new Uint8Array(E);
let coastalCount = 0;
for (let i = 0; i < E; i++) {
  const e = edges[i];
  const a = e.piece.attrs;
  const id = `w${e.wayId}:${e.k}`;
  let coastal = false;
  for (const [x, y] of e.coords) if (coastIndex.nearestM(x, y, COASTAL_M) <= COASTAL_M) { coastal = true; break; }
  if (coastal) coastalCount++;
  eId[i] = id;
  eLen[i] = roundN(e.lengthM, 1);
  eSpeed[i] = a.speedKph;
  eTier[i] = a.tier;
  eOneway[i] = e.piece.oneway;
  eBridge[i] = a.bridge ? 1 : 0;
  features.push({
    type: 'Feature',
    id,
    geometry: { type: 'LineString', coordinates: e.coords.map(([x, y]) => [round6(x), round6(y)]) },
    properties: {
      id, wayId: e.wayId, name: a.name, ref: a.ref, highway: a.highway, roadClass: a.roadClass, tier: a.tier,
      oneway: e.piece.oneway, bridge: a.bridge, tunnel: a.tunnel, layer: a.layer, lanes: a.lanes,
      maxspeedKph: a.maxspeedKph, surface: a.surface, speedKph: a.speedKph, lengthM: eLen[i],
      fromNode: String(e.nodes[0]), toNode: String(e.nodes[e.nodes.length - 1]), coastal, corridor: corridors[i],
    },
  });
}

// ------------------------------------------------------------------------------------------- 8 nodes + graph
const elev = g.lon.map((x, i) => roundN(sampleBilinear(dem.grid, dem.elev, x, g.lat[i]), 2));
const roadgraph = {
  nodeCount: g.nodeCount,
  edgeCount: E,
  nodes: { id: g.ids.map(String), lon: g.lon.map(round6), lat: g.lat.map(round6), elev },
  edges: {
    id: eId, from: Array.from(g.from), to: Array.from(g.to), lengthM: Array.from(eLen), speedKph: Array.from(eSpeed),
    tier: Array.from(eTier), oneway: Array.from(eOneway), bridge: Array.from(eBridge),
  },
  meta: {
    generatedAt: new Date().toISOString(),
    edgeOrder: 'edge i == roads.geojson feature i (sorted by tier, way id, split index)',
    oneway: '1 = traversable only from → to; 0 = both directions',
    units: { lengthM: 'm (haversine)', speedKph: 'km/h (ESTIMATED: maxspeed tag else class default)', elev: 'm above MSL (bilinear DEM, SRTM-derived)' },
  },
};

// ------------------------------------------------------------------------------------------- intersections (5.3)
const deg = new Int32Array(g.nodeCount);
const maxTier = new Uint8Array(g.nodeCount).fill(9);
const nodeNames = new Array(g.nodeCount);
const nodeTiers = new Array(g.nodeCount);
for (let i = 0; i < E; i++) {
  for (const n of [g.from[i], g.to[i]]) {
    deg[n]++;
    if (eTier[i] < maxTier[n]) maxTier[n] = eTier[i];
    (nodeTiers[n] ||= new Set()).add(eTier[i]);
    const nm = edges[i].piece.attrs.name;
    if (nm) (nodeNames[n] ||= new Map()).set(nm, Math.min(eTier[i], (nodeNames[n].get(nm) ?? 9)));
  }
}
const inter = [];
for (let n = 0; n < g.nodeCount; n++) {
  if (deg[n] < 3) continue;
  const names = nodeNames[n] ? [...nodeNames[n].entries()].sort((a, b) => (a[1] - b[1]) || a[0].localeCompare(b[0])).map((x) => x[0]) : [];
  const id = String(g.ids[n]);
  inter.push({
    type: 'Feature', id,
    geometry: { type: 'Point', coordinates: [round6(g.lon[n]), round6(g.lat[n])] },
    properties: { id, degree: deg[n], signals: false, nodeIdx: n, name: names.length ? names.slice(0, 3).join(' / ') : null, maxTier: maxTier[n], tiers: [...nodeTiers[n]].sort(), elev: elev[n] },
  });
}

// ------------------------------------------------------------------------------------------- stats
const csr = directedCSR(g.nodeCount, g.from, g.to, eOneway);
const scc = strongComponents(g.nodeCount, csr);
const sccMax = Math.max(...scc.sizes);
const kmByTier = {};
const kmByClass = {};
let totalKm = 0;
let twoWay = 0;
for (let i = 0; i < E; i++) {
  const km = eLen[i] / 1000;
  kmByTier[eTier[i]] = roundN((kmByTier[eTier[i]] || 0) + km, 3);
  kmByClass[features[i].properties.roadClass] = roundN((kmByClass[features[i].properties.roadClass] || 0) + km, 3);
  totalKm += km;
  if (!eOneway[i]) twoWay++;
}
for (const k of Object.keys(kmByTier)) kmByTier[k] = roundN(kmByTier[k], 1);
for (const k of Object.keys(kmByClass)) kmByClass[k] = roundN(kmByClass[k], 1);
const bridges = eBridge.reduce((a, v) => a + v, 0);
const corridorKm = {};
features.forEach((f, i) => { const c = f.properties.corridor; if (c) corridorKm[c] = roundN((corridorKm[c] || 0) + eLen[i] / 1000, 2); });
const topCorridors = Object.entries(corridorKm).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([c, km]) => `${c} ${km.toFixed(1)} km`);

// routing smoke test: JIPMER → Government General Hospital (directed, length cost)
function nearestNode(lon, lat) {
  let best = -1;
  let bd = Infinity;
  for (let n = 0; n < g.nodeCount; n++) {
    const d = haversineM(lon, lat, g.lon[n], g.lat[n]);
    if (d < bd) { bd = d; best = n; }
  }
  return { node: best, distM: bd };
}
const A = nearestNode(79.8009, 11.9512);
const B = nearestNode(79.8325, 11.9319);
const sp = shortestPath(csr, eLen, A.node, B.node, g.nodeCount);
const straight = haversineM(g.lon[A.node], g.lat[A.node], g.lon[B.node], g.lat[B.node]);
const smoke = sp ? { fromNode: String(g.ids[A.node]), toNode: String(g.ids[B.node]), snapM: [Math.round(A.distM), Math.round(B.distM)], pathM: Math.round(sp.dist), straightM: Math.round(straight), ratio: roundN(sp.dist / straight, 3), edges: sp.edges.length } : null;

const stats = {
  nodes: g.nodeCount, edges: E, intersections: inter.length, weakComponents: wc2.count, largestComponentEdges: sizes2[0],
  droppedComponents: dropped.length, droppedEdges, droppedSample: dropped.slice(0, 10),
  strongComponents: scc.count, largestSccNodeShare: roundN(sccMax / g.nodeCount, 4),
  twoWayEdgeShare: roundN(twoWay / E, 4), totalKm: roundN(totalKm, 1), kmByTier, kmByClass, bridges, coastalEdges: coastalCount,
  corridors: Object.keys(corridorKm).length, topCorridors, keptWays, excluded, reversedWays, routingSmokeTest: smoke,
};
log(`graph: ${g.nodeCount} nodes, ${E} edges, ${inter.length} intersections, ${wc2.count} weak component(s); largest SCC ${(100 * sccMax / g.nodeCount).toFixed(1)} % of nodes; two-way ${(100 * twoWay / E).toFixed(1)} %`);
log(`km by tier: ${JSON.stringify(kmByTier)} total ${totalKm.toFixed(1)} km; bridges ${bridges}; coastal edges ${coastalCount}`);
log(`corridors (${Object.keys(corridorKm).length}): ${topCorridors.slice(0, 8).join(' | ')}`);
log(`routing smoke test JIPMER → GGH: ${smoke ? `${smoke.pathM} m path vs ${smoke.straightM} m straight = ${smoke.ratio}× (${smoke.edges} edges, snap ${smoke.snapM.join('/')} m)` : 'NO PATH'}`);
if (!smoke) throw new Error('routing smoke test failed: no path JIPMER → GGH');

// ------------------------------------------------------------------------------------------- write
const bytesRoads = writeFeatureCollection(path.join(OUT_DIR, 'roads.geojson'), features, { name: 'roads' });
const bytesGraph = writeJSON(path.join(OUT_DIR, 'roadgraph.json'), roadgraph);
const bytesInter = writeFeatureCollection(path.join(OUT_DIR, 'intersections.geojson'), inter, { name: 'intersections' });
log(`wrote roads.geojson ${(bytesRoads / 1e6).toFixed(2)} MB, roadgraph.json ${(bytesGraph / 1e6).toFixed(2)} MB, intersections.geojson ${(bytesInter / 1e6).toFixed(2)} MB`);

const fetchedAt = latestFetch(manifest, ['roads_core', 'roads_sim_major']);
const common = { source: OSM_SOURCE, license: OSM_LICENSE, fetchedAt, osmBase: manifest.osmBaseTimestamp || null, bbox: bboxArray(SIM) };
const roadsFieldClass = {
  geometry: 'REAL', id: 'REAL', wayId: 'REAL', name: 'REAL', ref: 'REAL', highway: 'REAL', roadClass: 'REAL', tier: 'REAL',
  oneway: 'REAL', bridge: 'REAL', tunnel: 'REAL', layer: 'REAL', lanes: 'REAL', maxspeedKph: 'REAL', surface: 'REAL',
  speedKph: 'ESTIMATED', lengthM: 'REAL-derived', fromNode: 'REAL', toNode: 'REAL', coastal: 'REAL-derived', corridor: 'ESTIMATED',
};
const roadsFieldNotes = {
  roadClass: 'normalised from highway (residential/unclassified/living_street → local, *_link → parent class)',
  tier: '1 motorway/trunk, 2 primary, 3 secondary, 4 tertiary, 5 local/service',
  oneway: 'normalised: oneway=yes|true|1, junction=roundabout|circular, highway=motorway → 1; oneway=-1 ways reversed at build time; reversible/alternating → 0',
  speedKph: `ESTIMATED: tagged maxspeed if parsable, else class default motorway 80, trunk 60, primary 50, secondary 40, tertiary 35, local 25, service 15 km/h`,
  lengthM: 'REAL-derived: haversine length of the REAL OSM geometry',
  coastal: `REAL-derived: any vertex within ${COASTAL_M} m of the OSM coastline`,
  corridor: 'ESTIMATED: label grouped from OSM ref/name for tier ≤ 3 ("East Coast Road (ECR)" for ECR-named roads/refs, else normalised ref e.g. "NH 32", else name)',
  lanes: 'REAL when tagged, null otherwise', maxspeedKph: 'REAL when tagged (km/h), null otherwise', surface: 'REAL when tagged, null otherwise',
};
const partFile = writePart('build-roads', {
  datasets: {
    roads: {
      file: 'roads.geojson', kind: 'geojson', classification: 'REAL', fieldClassification: roadsFieldClass, fieldNotes: roadsFieldNotes,
      ...common, featureCount: E,
      notes: `Drivable OSM roads split into graph edges (feature i == roadgraph edge i, ordered by tier). ${keptWays} OSM ways (core: all drivable classes in regions.core; elsewhere in regions.sim: motorway…tertiary incl. links), trimmed to regions.sim at real nodes; ${dropped.length} disconnected fragments with < ${MIN_COMPONENT_EDGES} edges dropped (${droppedEdges} edges). ${totalKm.toFixed(0)} km total.`,
      stats,
    },
    roadgraph: {
      file: 'roadgraph.json', kind: 'json', classification: 'REAL',
      fieldClassification: { 'nodes.id': 'REAL', 'nodes.lon': 'REAL', 'nodes.lat': 'REAL', 'nodes.elev': 'ESTIMATED', 'edges.id': 'REAL', 'edges.from': 'REAL', 'edges.to': 'REAL', 'edges.lengthM': 'REAL-derived', 'edges.speedKph': 'ESTIMATED', 'edges.tier': 'REAL', 'edges.oneway': 'REAL', 'edges.bridge': 'REAL' },
      fieldNotes: { 'nodes.elev': 'bilinear sample of the SRTM-derived DEM (±10–16 m, surface model) at the node', 'edges.speedKph': roadsFieldNotes.speedKph },
      ...common, featureCount: E,
      notes: `${g.nodeCount} nodes / ${E} edges; ${wc2.count} weakly connected component(s) kept (all ≥ ${MIN_COMPONENT_EDGES} edges, largest ${sizes2[0]} edges); largest strongly connected component (oneway respected) holds ${(100 * sccMax / g.nodeCount).toFixed(1)} % of nodes; ${(100 * twoWay / E).toFixed(1)} % of edges two-way.`,
      stats: { nodes: g.nodeCount, edges: E, weakComponents: wc2.count, componentEdgeSizes: sizes2.slice(0, 20), strongComponents: scc.count, largestSccNodeShare: stats.largestSccNodeShare, routingSmokeTest: smoke },
    },
    intersections: {
      file: 'intersections.geojson', kind: 'geojson', classification: 'REAL',
      fieldClassification: { geometry: 'REAL', id: 'REAL', degree: 'REAL-derived', signals: 'REAL', nodeIdx: 'REAL-derived', name: 'REAL-derived', maxTier: 'REAL-derived', tiers: 'REAL-derived', elev: 'ESTIMATED' },
      fieldNotes: {
        degree: 'number of graph-edge ends at the node (≥ 3)',
        signals: 'always false: OSM node tags (highway=traffic_signals) were not part of the raw fetch, so signal presence is UNKNOWN, not absent',
        name: 'distinct names of incident roads (most important first, up to 3, " / " separated)',
        maxTier: 'most important incident road tier = numerically SMALLEST tier (1 = motorway/trunk); "tiers" lists all incident tiers',
        elev: 'bilinear DEM sample',
      },
      ...common, featureCount: inter.length,
      notes: `Road-graph nodes with degree ≥ 3 (${inter.length}). Traffic-signal tags not available in the raw data (signals=false means unknown).`,
    },
  },
});
log(`fragment → ${path.relative(process.cwd(), partFile)}`);
