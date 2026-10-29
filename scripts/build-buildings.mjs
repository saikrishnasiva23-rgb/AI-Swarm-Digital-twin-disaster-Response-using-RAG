#!/usr/bin/env node
/**
 * DATA-BUILD-BUILDINGS — REAL OSM building footprints → chunked GeoJSON (ARCHITECTURE 5.4) + ESTIMATED population
 * (5.7, via scripts/lib/bld-population.mjs).
 *
 *   node scripts/build-buildings.mjs
 *
 * Inputs (read-only): data-raw/fetch-manifest.json + data-raw/overpass/buildings__*.json (dataset "buildings",
 * Overpass `out geom`, elements repeated across tiles), config/region.json, terrain/dem.json (grid), and the
 * finished hospitals/shelters/facilities.geojson (+ landuse.geojson when present).
 * Outputs: public/geographic_data/buildings/index.json + buildings/c_<cx>_<cy>.geojson,
 *          public/geographic_data/terrain/population_density.bin, public/simulation_config/population.json,
 *          data-raw/parts/build-buildings.json (manifest entry `buildings` + demBlocks.population; merged by
 *          scripts/finalize-data.mjs — this script never touches manifest.json or dem.json).
 *
 * Pipeline (all deterministic; no randomness, no network):
 *  1. Parse ways (closed geometry) and multipolygon relations (outer member ways joined end-to-end into rings;
 *     the LARGEST outer ring is kept, holes ignored). Dedupe by type+id across tiles/halos. A relation whose only
 *     outer ring is a single building way already present is dropped as a duplicate.
 *  2. Coverage: footprint centroid inside regions.core or any regions.buildingsExtra box, or any footprint vertex
 *     within 120 m of a required hospital's footprint (of its point when it has none) — ARCHITECTURE 5.4.
 *  3. Validity: ≥ 3 distinct vertices and area ≥ 4 m² (on the raw ring). Very large footprints (terminals,
 *     factories) are kept as they are; nothing is invented.
 *  4. Ring: Douglas–Peucker 0.25 m (tolerance doubled until ≤ 40 vertices), 6 decimals, closed, CCW (RFC 7946).
 *     areaM2, centroid and orientationDeg (long axis of the minimum-area rectangle, ° clockwise from north,
 *     [0,180)) are computed from the stored ring.
 *  5. type/typeSource from tags (bld-classify.mjs), facilityId (bld-facilities.mjs), levels/height
 *     (tags, else the ESTIMATED model of bld-height.mjs), popEst (bld-population.mjs).
 *  6. Chunks of region.json buildings.chunkDeg (0.01°) by centroid: cx = floor((lon − sim.west)/chunkDeg),
 *     cy = floor((lat − sim.south)/chunkDeg) with sim = regions.sim (the canonical grid domain) → file
 *     buildings/c_<cx>_<cy>.geojson, id "<cx>_<cy>". A cell whose file would exceed MAX_CHUNK_BYTES (dense old town)
 *     is split into quadrants (0 SW, 1 SE, 2 NW, 3 NE; recursively, at most 3 levels) → id "<cx>_<cy>_<q…>",
 *     file buildings/c_<cx>_<cy>_<q…>.geojson; every index entry carries its 0.01° cell [cx, cy] and cellBBox.
 *     Features sorted by id inside a chunk. index.json lists every chunk with the bbox of its footprints.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  RAW_DIR, GEO_DIR, BUILDINGS_DIR, PART_FILE, BUILDINGS_INDEX_FILE, readJSON, readJSONIfExists, writeJSON, writeFileAtomic, loadRegion,
  loadGrid, logger, roundN,
} from './lib/bld-io.mjs';
import {
  distinctRing, distinctVertexCount, ringAreaM2, ringCentroid, simplifyFootprint, footprintOrientation, assembleRings,
  pointInRing, distPointToRingM, ringBBox,
} from './lib/bld-geom.mjs';
import { typeFromTags, typeFromName, inferType, parseHeightM, parseLevels, isTowerLike, TYPES, TYPE_INFERENCE } from './lib/bld-classify.mjs';
import { HEIGHT_MODEL, estimateHeight, heightFromLevels, buildDensityGrid } from './lib/bld-height.mjs';
import { loadFacilities, matchFacilities } from './lib/bld-facilities.mjs';
import {
  loadPopulationConfig, writePopulationConfig, applyPopulationModel, rasterizePopulation, populationDemBlock, OCCUPANCY,
  LARGE_FOOTPRINT,
} from './lib/bld-population.mjs';

const log = logger('build-buildings');
const SIMPLIFY_TOLERANCE_M = 0.25;
const MAX_VERTICES = 40;
const MIN_AREA_M2 = 4;
const HOSPITAL_HALO_M = 120;
const MAX_PLAUSIBLE_M_PER_LEVEL = 10;
const MAX_CHUNK_BYTES = 400 * 1024;
const MAX_SPLIT_DEPTH = 3;

// ------------------------------------------------------------------------------------------------ inputs
const region = loadRegion();
const grid = loadGrid();
const sim = region.regions.sim;
const core = region.regions.core;
const extras = region.regions.buildingsExtra || [];
const chunkDeg = region.buildings.chunkDeg;
const fetchManifest = readJSON(path.resolve(RAW_DIR, 'fetch-manifest.json'));
const dsMeta = fetchManifest.datasets && fetchManifest.datasets.buildings;
if (!dsMeta || !Array.isArray(dsMeta.files) || !dsMeta.files.length) {
  throw new Error('fetch-manifest.json has no "buildings" dataset — run scripts/fetch-osm.mjs first');
}
const rawFiles = dsMeta.files.map((f) => path.resolve(RAW_DIR, f));
const missingRaw = rawFiles.filter((f) => !fs.existsSync(f));
if (missingRaw.length) throw new Error(`missing raw building files: ${missingRaw.map((f) => path.basename(f)).join(', ')}`);

const stats = {
  rawElements: 0, uniqueWays: 0, uniqueRelations: 0, duplicatesAcrossTiles: 0,
  dropped: { unclosedWay: 0, relationNoClosedOuter: 0, relationDuplicatesWay: 0, degenerate: 0, tooSmall: 0, outsideCoverage: 0, simplifyFailed: 0 },
  relationOpenOuterChainsDropped: 0,
};

// ------------------------------------------------------------------------------------------------ 1. parse + dedupe
const seen = new Set();
const ways = [];
const relations = [];
for (const file of rawFiles) {
  const j = readJSON(file);
  for (const e of j.elements || []) {
    stats.rawElements++;
    const k = `${e.type}${e.id}`;
    if (seen.has(k)) { stats.duplicatesAcrossTiles++; continue; }
    seen.add(k);
    if (e.type === 'way') ways.push(e);
    else if (e.type === 'relation') relations.push(e);
  }
}
stats.uniqueWays = ways.length;
stats.uniqueRelations = relations.length;
log.info(`raw elements ${stats.rawElements}, unique ways ${ways.length}, relations ${relations.length}`);

const geomToRing = (g) => (g || []).filter(Boolean).map((p) => [p.lon, p.lat]);
const candidates = []; // {id, tags, rawRing}
const wayIds = new Set(ways.map((w) => w.id));
for (const w of ways) {
  const ring = geomToRing(w.geometry);
  const closed = ring.length >= 4 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  if (!closed) { stats.dropped.unclosedWay++; continue; }
  candidates.push({ id: `w${w.id}`, tags: w.tags || {}, rawRing: ring });
}
for (const r of relations) {
  const outers = (r.members || []).filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === '' || m.role === 'outline'));
  const { rings, unclosed } = assembleRings(outers.map((m) => geomToRing(m.geometry)));
  stats.relationOpenOuterChainsDropped += unclosed;
  if (!rings.length) { stats.dropped.relationNoClosedOuter++; continue; }
  let best = rings[0];
  let bestA = ringAreaM2(best);
  for (const rr of rings.slice(1)) {
    const a = ringAreaM2(rr);
    if (a > bestA) { best = rr; bestA = a; }
  }
  if (outers.length === 1 && wayIds.has(outers[0].ref)) { stats.dropped.relationDuplicatesWay++; continue; }
  candidates.push({ id: `r${r.id}`, tags: r.tags || {}, rawRing: best });
}

// ------------------------------------------------------------------------------------------------ 2–4. coverage, validity, ring
const { facilities, missing: missingFacilityDatasets } = loadFacilities();
const requiredHospitals = facilities.filter((f) => f.dataset === 'hospitals' && f.curatedKey);
const inBox = (b, lon, lat) => lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
const coverageOf = (lon, lat, ring) => {
  if (inBox(core, lon, lat)) return 'core';
  for (const b of extras) if (inBox(b, lon, lat)) return 'extra';
  for (const h of requiredHospitals) {
    for (const [x, y] of ring) {
      const d = h.ring ? distPointToRingM(x, y, h.ring) : Math.hypot((x - h.lon) * 111320 * Math.cos(y * Math.PI / 180), (y - h.lat) * 110574);
      if (d <= HOSPITAL_HALO_M) return `halo:${h.curatedKey}`;
    }
  }
  return null;
};
const coverageCounts = {};
const simplifyStats = { vertsIn: 0, vertsOut: 0, toleranceRaised: 0 };
const blds = [];
for (const c of candidates) {
  const open = distinctRing(c.rawRing);
  if (open.length < 3 || distinctVertexCount(open) < 3) { stats.dropped.degenerate++; continue; }
  const rawArea = ringAreaM2(open);
  if (!(rawArea >= MIN_AREA_M2)) { stats.dropped.tooSmall++; continue; }
  const rawCentroid = ringCentroid(open);
  const cov = coverageOf(rawCentroid[0], rawCentroid[1], open);
  if (!cov) { stats.dropped.outsideCoverage++; continue; }
  const s = simplifyFootprint(c.rawRing, { toleranceM: SIMPLIFY_TOLERANCE_M, maxVertices: MAX_VERTICES });
  if (!s.ring) { stats.dropped.simplifyFailed++; continue; }
  simplifyStats.vertsIn += s.vertsIn;
  simplifyStats.vertsOut += s.vertsOut;
  if (s.toleranceM > SIMPLIFY_TOLERANCE_M) simplifyStats.toleranceRaised++;
  const areaM2 = ringAreaM2(s.ring);
  const centroid = ringCentroid(s.ring);
  const orient = footprintOrientation(s.ring);
  coverageCounts[cov] = (coverageCounts[cov] || 0) + 1;
  blds.push({ id: c.id, tags: c.tags, name: c.tags.name || c.tags['name:en'] || null, ring: s.ring, bbox: ringBBox(s.ring), areaM2, centroid, orientationDeg: orient.orientationDeg });
}
blds.sort((a, b) => (a.id[0] === b.id[0] ? Number(a.id.slice(1)) - Number(b.id.slice(1)) : a.id < b.id ? -1 : 1));
log.info(`valid footprints in coverage: ${blds.length}; dropped ${JSON.stringify(stats.dropped)}`);

// ------------------------------------------------------------------------------------------------ 5a. type
// landuse lookup (REAL OSM landuse polygons; optional)
const landuseFile = path.resolve(GEO_DIR, 'landuse.geojson');
const landuse = [];
if (fs.existsSync(landuseFile)) {
  for (const f of readJSON(landuseFile).features) {
    if (!f.geometry || f.geometry.type !== 'Polygon') continue;
    const outer = f.geometry.coordinates[0];
    landuse.push({ cls: f.properties.class, rings: f.geometry.coordinates, bbox: ringBBox(outer), area: f.properties.areaM2 || ringAreaM2(outer) });
  }
  landuse.sort((a, b) => a.area - b.area); // smallest (most specific) first
}
const LG = 0.01;
const luBuckets = new Map();
landuse.forEach((p, i) => {
  for (let cx = Math.floor(p.bbox[0] / LG); cx <= Math.floor(p.bbox[2] / LG); cx++) {
    for (let cy = Math.floor(p.bbox[1] / LG); cy <= Math.floor(p.bbox[3] / LG); cy++) {
      const k = `${cx},${cy}`;
      if (!luBuckets.has(k)) luBuckets.set(k, []);
      luBuckets.get(k).push(i);
    }
  }
});
const landuseAt = (lon, lat) => {
  const cand = luBuckets.get(`${Math.floor(lon / LG)},${Math.floor(lat / LG)}`) || [];
  let best = null;
  for (const i of cand) { // ascending index = ascending area
    const p = landuse[i];
    if (lon < p.bbox[0] || lon > p.bbox[2] || lat < p.bbox[1] || lat > p.bbox[3]) continue;
    if (!pointInRing(lon, lat, p.rings[0])) continue;
    if (p.rings.slice(1).some((h) => pointInRing(lon, lat, h))) continue;
    if (best === null || i < best) best = i;
  }
  return best === null ? null : landuse[best].cls;
};

const inferredBy = { name: 0, landuse: 0, size: 0 };
for (const b of blds) {
  const bt = String(b.tags.building || '').trim();
  b.osmBuilding = bt || null;
  const t = typeFromTags(b.tags);
  if (t) {
    b.type = t.type;
    b.typeSource = t.typeSource;
  } else {
    b.typeSource = 'inferred';
    const byName = typeFromName(b.name);
    if (byName) {
      b.type = byName;
      b.nameHint = true;
      inferredBy.name++;
    } else {
      const lu = landuse.length ? landuseAt(b.centroid[0], b.centroid[1]) : null;
      b.type = inferType(b.areaM2, lu);
      if (lu && TYPE_INFERENCE.landuse[lu]) inferredBy.landuse++;
      else inferredBy.size++;
    }
  }
  // "specific" = own building tag maps to a class (not building=yes), or amenity-like tags on the element
  b.specificType = b.typeSource === 'osm:building' || (b.typeSource === 'osm:amenity' && b.type !== 'other');
}

// ------------------------------------------------------------------------------------------------ 5b. facilityId
const { match, perFacility } = matchFacilities(blds, facilities);
const facilityStats = { byLevel: { 1: 0, 2: 0, 3: 0 }, byDataset: {}, typeOverridden: 0, facilitiesWithBuilding: perFacility.size, facilitiesTotal: facilities.length };
blds.forEach((b, i) => {
  const m = match.get(i);
  b.facilityId = null;
  if (!m) return;
  b.facilityId = m.facility.id;
  facilityStats.byLevel[m.level]++;
  facilityStats.byDataset[m.facility.dataset] = (facilityStats.byDataset[m.facility.dataset] || 0) + 1;
  const keepNameHint = m.level === 3 && b.nameHint;
  if (!b.specificType && !keepNameHint && b.type !== m.facility.type) {
    b.type = m.facility.type;
    b.typeSource = m.level <= 2 ? 'osm:amenity' : 'inferred';
    facilityStats.typeOverridden++;
  } else if (!b.specificType && m.level <= 2 && b.typeSource === 'inferred' && b.type === m.facility.type) {
    b.typeSource = 'osm:amenity';
  }
});

// ------------------------------------------------------------------------------------------------ 5c. levels / height
const density = buildDensityGrid(sim, blds.map((b) => ({ lon: b.centroid[0], lat: b.centroid[1], areaM2: b.areaM2 })));
const rejectedHeightTags = [];
const bandCounts = { dense: 0, urban: 0, suburban: 0, rural: 0 };
let levelsZeroIgnored = 0;
for (const b of blds) {
  const t = b.tags;
  const levels = parseLevels(t['building:levels']);
  const roofLevels = parseLevels(t['roof:levels']);
  if (t['building:levels'] !== undefined && levels === null) levelsZeroIgnored++;
  let h = parseHeightM(t.height);
  if (h !== null && levels !== null && h / levels > MAX_PLAUSIBLE_M_PER_LEVEL && !isTowerLike(t)) {
    rejectedHeightTags.push({ id: b.id, height: t.height, levels: t['building:levels'] });
    h = null;
  }
  b.levels = levels;
  if (h !== null) {
    b.height = roundN(h, 1);
    b.heightSource = 'osm:height';
  } else if (levels !== null) {
    b.height = heightFromLevels(levels, roofLevels);
    b.heightSource = 'osm:levels';
  } else {
    const est = estimateHeight({ id: b.id, type: b.type, areaM2: b.areaM2, coverage: density.coverageAt(b.centroid[0], b.centroid[1]), osmBuilding: b.osmBuilding });
    b.height = est.height;
    b.heightSource = 'estimated';
    bandCounts[est.band]++;
  }
}

// ------------------------------------------------------------------------------------------------ features
const features = blds.map((b) => ({
  type: 'Feature',
  id: b.id,
  properties: {
    id: b.id,
    type: b.type,
    typeSource: b.typeSource,
    osmBuilding: b.osmBuilding,
    name: b.name,
    levels: b.levels,
    height: b.height,
    heightSource: b.heightSource,
    areaM2: roundN(b.areaM2, 1),
    centroid: [roundN(b.centroid[0], 6), roundN(b.centroid[1], 6)],
    orientationDeg: roundN(b.orientationDeg, 1),
    popEst: 0,
    facilityId: b.facilityId,
  },
  geometry: { type: 'Polygon', coordinates: [b.ring] },
}));

// ------------------------------------------------------------------------------------------------ population (ESTIMATED)
const popCfg = loadPopulationConfig();
writePopulationConfig(popCfg);
const popModel = applyPopulationModel(features, core, popCfg.targetCoreTotal);
const popRaster = rasterizePopulation(features, grid);
log.info(`population: core ${popModel.coreTotal} (target ${popCfg.targetCoreTotal}), all ${popModel.allTotal}, k=${popModel.scale.toFixed(4)}, raster total ${popRaster.total}, max cell ${popRaster.maxCell}`);

// ------------------------------------------------------------------------------------------------ 6. chunks
const chunkMap = new Map();
for (const f of features) {
  const [lon, lat] = f.properties.centroid;
  const cx = Math.floor((lon - sim.west) / chunkDeg + 1e-9);
  const cy = Math.floor((lat - sim.south) / chunkDeg + 1e-9);
  const id = `${cx}_${cy}`;
  if (!chunkMap.has(id)) chunkMap.set(id, { id, cx, cy, features: [] });
  chunkMap.get(id).features.push(f);
}
fs.mkdirSync(BUILDINGS_DIR, { recursive: true });
for (const name of fs.readdirSync(BUILDINGS_DIR)) {
  if (/^c_.*\.geojson$/.test(name)) fs.unlinkSync(path.resolve(BUILDINGS_DIR, name)); // stale chunks of an earlier run
}
const chunks = [];
const chunkBytes = [];
let splitCells = 0;
const r6 = (v) => roundN(v, 6);
/** serialise one (sub-)chunk, splitting it into quadrants while it is too big */
const emitChunk = (cx, cy, quad, cellBBox, feats) => {
  const id = quad ? `${cx}_${cy}_${quad}` : `${cx}_${cy}`;
  const fc = { type: 'FeatureCollection', chunk: id, features: feats };
  const text = JSON.stringify(fc);
  if (Buffer.byteLength(text) > MAX_CHUNK_BYTES && quad.length < MAX_SPLIT_DEPTH && feats.length > 1) {
    if (!quad) splitCells++;
    const [cw, cs, ce, cn] = cellBBox;
    const mx = (cw + ce) / 2;
    const my = (cs + cn) / 2;
    const quads = [[], [], [], []];
    for (const f of feats) {
      const [lon, lat] = f.properties.centroid;
      quads[(lat >= my ? 2 : 0) + (lon >= mx ? 1 : 0)].push(f);
    }
    const boxes = [[cw, cs, mx, my], [mx, cs, ce, my], [cw, my, mx, cn], [mx, my, ce, cn]];
    quads.forEach((q, k) => { if (q.length) emitChunk(cx, cy, `${quad}${k}`, boxes[k], q); });
    return;
  }
  let w = Infinity; let s = Infinity; let e = -Infinity; let n = -Infinity;
  for (const f of feats) {
    for (const p of f.geometry.coordinates[0]) {
      if (p[0] < w) w = p[0];
      if (p[0] > e) e = p[0];
      if (p[1] < s) s = p[1];
      if (p[1] > n) n = p[1];
    }
  }
  const file = `buildings/c_${id}.geojson`;
  const bytes = writeFileAtomic(path.resolve(GEO_DIR, file), text);
  chunkBytes.push(bytes);
  chunks.push({ id, file, bbox: [r6(w), r6(s), r6(e), r6(n)], count: feats.length, cell: [cx, cy], cellBBox: cellBBox.map(r6), bytes });
};
for (const ch of [...chunkMap.values()].sort((a, b) => a.cy - b.cy || a.cx - b.cx)) {
  const cw = sim.west + ch.cx * chunkDeg;
  const cs = sim.south + ch.cy * chunkDeg;
  emitChunk(ch.cx, ch.cy, '', [cw, cs, cw + chunkDeg, cs + chunkDeg], ch.features);
}

// ------------------------------------------------------------------------------------------------ stats
const byType = Object.fromEntries(TYPES.map((t) => [t, 0]));
const byTypeSource = { 'osm:building': 0, 'osm:amenity': 0, inferred: 0 };
const byHeightSource = { 'osm:height': 0, 'osm:levels': 0, estimated: 0 };
const HIST_EDGES = [0, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 30, 45, Infinity];
const histLabel = (i) => (HIST_EDGES[i + 1] === Infinity ? `${HIST_EDGES[i]}+` : `${HIST_EDGES[i]}-${HIST_EDGES[i + 1]}`);
const heightHistogram = { all: {}, estimated: {}, real: {} };
for (let i = 0; i < HIST_EDGES.length - 1; i++) for (const k of Object.keys(heightHistogram)) heightHistogram[k][histLabel(i)] = 0;
let sumH = 0;
let minH = Infinity;
let maxH = -Infinity;
let totalArea = 0;
let withName = 0;
const distinctHeights = new Set();
for (const f of features) {
  const p = f.properties;
  byType[p.type]++;
  byTypeSource[p.typeSource]++;
  byHeightSource[p.heightSource]++;
  let bin = 0;
  while (bin < HIST_EDGES.length - 2 && p.height >= HIST_EDGES[bin + 1]) bin++;
  heightHistogram.all[histLabel(bin)]++;
  heightHistogram[p.heightSource === 'estimated' ? 'estimated' : 'real'][histLabel(bin)]++;
  sumH += p.height;
  minH = Math.min(minH, p.height);
  maxH = Math.max(maxH, p.height);
  distinctHeights.add(p.height);
  totalArea += p.areaM2;
  if (p.name) withName++;
}
const sortedH = features.map((f) => f.properties.height).sort((a, b) => a - b);
const q = (x) => sortedH[Math.min(sortedH.length - 1, Math.floor(x * sortedH.length))];
const realHeights = byHeightSource['osm:height'] + byHeightSource['osm:levels'];
const indexStats = {
  byType, byTypeSource, byHeightSource,
  pctRealHeight: roundN((100 * realHeights) / features.length, 2),
  pctTaggedLevels: roundN((100 * features.filter((f) => f.properties.levels !== null).length) / features.length, 2),
  height: { min: minH, max: maxH, mean: roundN(sumH / features.length, 2), p10: q(0.1), p50: q(0.5), p90: q(0.9), p99: q(0.99), distinctValues: distinctHeights.size },
  heightHistogram,
  estimatedDensityBands: bandCounts,
  coverage: coverageCounts,
  totalFootprintAreaM2: Math.round(totalArea),
  withName,
  inferredTypeBy: inferredBy,
  facility: facilityStats,
  rejectedHeightTags,
  levelsTagIgnored: levelsZeroIgnored,
  parse: stats,
  simplification: {
    toleranceM: SIMPLIFY_TOLERANCE_M, maxVertices: MAX_VERTICES,
    meanVerticesIn: roundN(simplifyStats.vertsIn / features.length, 2), meanVerticesOut: roundN(simplifyStats.vertsOut / features.length, 2),
    toleranceRaisedForVertexCap: simplifyStats.toleranceRaised,
  },
  chunks: {
    count: chunks.length, splitCells, maxChunkBytesTarget: MAX_CHUNK_BYTES, totalBytes: chunkBytes.reduce((a, b) => a + b, 0), maxBytes: Math.max(...chunkBytes),
    meanBytes: Math.round(chunkBytes.reduce((a, b) => a + b, 0) / chunks.length), maxFeatures: Math.max(...chunks.map((c) => c.count)),
  },
  population: {
    classification: 'ESTIMATED', targetCoreTotal: popCfg.targetCoreTotal, coreTotal: popModel.coreTotal, allTotal: popModel.allTotal,
    coreBuildings: popModel.coreBuildings, scaleFactor: roundN(popModel.scale, 5), byType: popModel.byType,
    rasterTotal: popRaster.total, rasterMaxCell: popRaster.maxCell, rasterTop5: popRaster.top5,
  },
};
const generatedAt = new Date().toISOString();
const index = {
  version: 1,
  generatedAt,
  generatedBy: 'scripts/build-buildings.mjs (DATA-BUILD-BUILDINGS)',
  source: 'OpenStreetMap via Overpass API',
  license: 'ODbL 1.0 (© OpenStreetMap contributors)',
  fetchedAt: fetchManifest.osmBaseTimestamp || fetchManifest.generatedAt || null,
  chunkDeg,
  chunkOrigin: { west: sim.west, south: sim.south, rule: 'cx = floor((lon − west)/chunkDeg), cy = floor((lat − south)/chunkDeg) of the footprint centroid; west/south = regions.sim' },
  total: features.length,
  bbox: [Math.min(...chunks.map((c) => c.bbox[0])), Math.min(...chunks.map((c) => c.bbox[1])), Math.max(...chunks.map((c) => c.bbox[2])), Math.max(...chunks.map((c) => c.bbox[3]))],
  coverage: 'regions.core + regions.buildingsExtra + 120 m halo around each required hospital footprint (centroid rule)',
  classification: {
    geometry: 'REAL', type: 'REAL when typeSource is osm:building|osm:amenity, ESTIMATED when inferred',
    height: 'REAL when heightSource is osm:height|osm:levels, ESTIMATED when estimated', popEst: 'ESTIMATED',
  },
  chunks: chunks.map(({ bytes, ...c }) => c),
  chunkNaming: 'buildings/c_<cx>_<cy>.geojson; cells too large for one file are split into quadrants c_<cx>_<cy>_<q…> (q: 0 SW, 1 SE, 2 NW, 3 NE)',
  heightModel: { ...HEIGHT_MODEL, typeInference: TYPE_INFERENCE, plausibility: `height tag rejected when > ${MAX_PLAUSIBLE_M_PER_LEVEL} m per tagged level on a non-tower building` },
  populationModel: {
    classification: 'ESTIMATED',
    occupancyPersonsPerM2FloorArea: OCCUPANCY,
    largeFootprint: { ...LARGE_FOOTPRINT, rule: 'effArea = min(A, 3000) + 0.3 × max(0, A − 3000) m²' },
    formula: 'popEst = k × effArea × floors × occupancy[type]; k = targetCoreTotal / Σ_core(effArea × floors × occupancy); floors = levels, else max(1, round((height − 1 m)/storey height)); 0.1-person largest-remainder rounding so the core sum equals targetCoreTotal',
    targetCoreTotal: popCfg.targetCoreTotal, basis: popCfg.basis, config: 'simulation_config/population.json',
    note: 'NOT census data and NOT a real-time count.',
  },
  stats: indexStats,
};
writeJSON(BUILDINGS_INDEX_FILE, index, true);

// ------------------------------------------------------------------------------------------------ fragment
const part = {
  generatedAt,
  script: 'scripts/build-buildings.mjs',
  datasets: {
    buildings: {
      file: 'buildings/index.json',
      kind: 'chunked-geojson',
      classification: 'REAL',
      fieldClassification: {
        geometry: 'REAL', id: 'REAL', type: 'REAL|ESTIMATED', typeSource: 'REAL', osmBuilding: 'REAL', name: 'REAL', levels: 'REAL',
        height: 'REAL|ESTIMATED', heightSource: 'REAL', areaM2: 'REAL-derived', centroid: 'REAL-derived', orientationDeg: 'REAL-derived',
        popEst: 'ESTIMATED', facilityId: 'REAL-derived',
      },
      fieldClassificationRule: {
        type: { by: 'typeSource', REAL: ['osm:building', 'osm:amenity'], ESTIMATED: ['inferred'] },
        height: { by: 'heightSource', REAL: ['osm:height', 'osm:levels'], ESTIMATED: ['estimated'] },
      },
      fieldNotes: {
        type: 'REAL when typeSource is osm:building (building=* value) or osm:amenity (amenity/shop/office/healthcare/religion/… tags of the element, or the OSM facility it is the footprint of); ESTIMATED when typeSource is inferred (OSM landuse at the centroid, footprint size, or the facility site it lies in)',
        height: 'REAL when heightSource is osm:height (tagged height) or osm:levels (tagged levels × 3.2 m + roof); ESTIMATED when heightSource is estimated (deterministic model, buildings/index.json.heightModel)',
        levels: 'REAL OSM building:levels; null when untagged (estimated floors are NOT written here)',
        popEst: 'ESTIMATED persons (area × floors × occupancy by type, scaled to simulation_config/population.json targetCoreTotal); NOT census data',
        areaM2: 'REAL-derived: area of the stored (simplified) REAL footprint ring', centroid: 'REAL-derived: area centroid of the stored ring',
        orientationDeg: 'REAL-derived: long-axis azimuth (minimum-area rectangle), degrees clockwise from north in [0,180)',
        facilityId: 'REAL-derived: same OSM id as the facility, the facility node inside the footprint, or the footprint centroid inside the facility footprint/site (spatial join of REAL geometries)',
      },
      source: 'OpenStreetMap via Overpass API',
      license: 'ODbL 1.0 (© OpenStreetMap contributors)',
      fetchedAt: index.fetchedAt,
      featureCount: features.length,
      bbox: index.bbox,
      notes: `${features.length} REAL OSM footprints in ${chunks.length} chunks of ${chunkDeg}° (outer ring only, DP ${SIMPLIFY_TOLERANCE_M} m, ≤ ${MAX_VERTICES} vertices). ${indexStats.pctRealHeight}% have REAL height/levels tags; the rest use the documented ESTIMATED height model. popEst ESTIMATED (core total ${popModel.coreTotal} = configured target).${missingFacilityDatasets.length ? ` Facility datasets missing at build time: ${missingFacilityDatasets.join(', ')}.` : ''}`,
    },
  },
  demBlocks: {
    population: populationDemBlock(popCfg, popModel, popRaster, grid),
  },
};
writeJSON(PART_FILE, part, true);

// ------------------------------------------------------------------------------------------------ summary
log.info(`wrote ${features.length} buildings in ${chunks.length} chunks (max ${(indexStats.chunks.maxBytes / 1024).toFixed(0)} KB, mean ${(indexStats.chunks.meanBytes / 1024).toFixed(0)} KB, total ${(indexStats.chunks.totalBytes / 1048576).toFixed(1)} MB)`);
log.info(`byType ${JSON.stringify(byType)}`);
log.info(`byTypeSource ${JSON.stringify(byTypeSource)} byHeightSource ${JSON.stringify(byHeightSource)} realHeight ${indexStats.pctRealHeight}%`);
log.info(`height ${JSON.stringify(indexStats.height)}`);
log.info(`facility links ${JSON.stringify(facilityStats)}`);
if (readJSONIfExists(PART_FILE) === null) throw new Error('fragment not written');
