#!/usr/bin/env node
/**
 * scripts/fetch-osm.mjs  --  download ALL raw OpenStreetMap data the Puducherry build scripts need.
 *
 * OWNER: DATA-FETCH.   Output: data-raw/overpass/<dataset>__<tile>.json (raw Overpass JSON, compact) and
 *        data-raw/fetch-manifest.json (registry + validation). Idempotent and resumable: every query is cached
 *        by key, existing valid cache files are never re-downloaded (use --refresh to force).
 *
 * Usage:
 *   node scripts/fetch-osm.mjs                       fetch everything missing, then write the manifest
 *   node scripts/fetch-osm.mjs --only=hospitals,coastline   restrict to datasets (comma list)
 *   node scripts/fetch-osm.mjs --refresh             re-download (files older than this run) instead of using the cache
 *   node scripts/fetch-osm.mjs --plan                print the query plan (no network)
 *   node scripts/fetch-osm.mjs --manifest-only       rebuild fetch-manifest.json + validation from the cache (no network)
 *
 * RAW FORMAT (the contract with the build scripts) -- every query ends in `out geom;` (verbosity "body"), because
 * `out geom tags` was verified to DROP the per-way `nodes` list while `out geom` keeps it:
 *   node      { type, id, lat, lon, tags }
 *   way       { type, id, bounds:{minlat,minlon,maxlat,maxlon}, nodes:[nodeId..], geometry:[{lat,lon}|null..], tags }
 *   relation  { type, id, bounds, members:[{type,ref,role,geometry?|lat/lon?}..], tags }
 * `format: "geom"`         = exactly the above.
 * `format: "geom+center"`  = the above plus `center:{lat,lon}` on every way/relation (POI datasets). Overpass cannot
 *     return `geom` and `center` in one `out` (they are mutually exclusive modifiers), so `center` is derived
 *     losslessly from `bounds` (bounding-box midpoint, verified identical to Overpass's own `out center` to
 *     <= 5e-8 deg on 9 sample ways) by a documented transform applied before the response is cached
 *     (recorded as transform:"addCenterFromBounds" in <key>.meta).
 * Clipped datasets (`out geom(s,w,n,e)`): vertices outside the clip box are `null` entries in `geometry`
 *     (the `nodes` list and `bounds` stay complete). Clip boxes are recorded per dataset in the manifest (clipBBox).
 *     Elements that cross tile borders appear in several tile files: DEDUPE by `type+id`.
 *
 * Datasets (names are a CONTRACT): roads_core, roads_sim_major, buildings, coastline, water, waterways, hospitals,
 * shelters, facilities, landmarks, boundaries, landuse, places  -- see DATASETS below for the exact selectors.
 *
 * Honesty: nothing is synthesised. A query that cannot be fetched after exhausting retries is listed under
 * `missing` in the manifest and `complete` is false. "Huge" queries that time out on the server are split 2x2
 * automatically (marker file <key>.split) rather than being dropped.
 */
import fs from 'node:fs';
import path from 'node:path';
import { overpass, OverpassError, CACHE_DIR, ROOT, REGION, cachePathFor, endpointStatus } from './lib/overpass.mjs';

const args = process.argv.slice(2);
const REFRESH = args.includes('--refresh');
const PLAN_ONLY = args.includes('--plan');
const MANIFEST_ONLY = args.includes('--manifest-only');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').map((s) => s.trim()).filter(Boolean);
const RUN_START = Date.now();
const MANIFEST_PATH = path.join(ROOT, 'data-raw', 'fetch-manifest.json');
const PROGRESS_PATH = path.join(CACHE_DIR, '_progress.json');

// ------------------------------------------------------------------------------------------------ geometry helpers
const SIM = REGION.regions.sim;
const CORE = REGION.regions.core;
const EXTRA = REGION.regions.buildingsExtra;
const HW = REGION.roads;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const box = (w, s, e, n) => ({ west: r6(w), south: r6(s), east: r6(e), north: r6(n) });
const expand = (b, d) => box(b.west - d, b.south - d, b.east + d, b.north + d);
const bboxQ = (b) => `(${r6(b.south)},${r6(b.west)},${r6(b.north)},${r6(b.east)})`;
const contains = (outer, inner) => inner.west >= outer.west && inner.east <= outer.east && inner.south >= outer.south && inner.north <= outer.north;
const bboxArr = (b) => [b.west, b.south, b.east, b.north];

/** Split a bbox into nx*ny tiles; ids r{row}c{col}, row 0 = southernmost. */
function gridTiles(b, nx, ny, prefix = '') {
  const out = [];
  const dx = (b.east - b.west) / nx;
  const dy = (b.north - b.south) / ny;
  for (let r = 0; r < ny; r++) {
    for (let c = 0; c < nx; c++) {
      out.push({ id: `${prefix}r${r}c${c}`, bbox: box(b.west + c * dx, b.south + r * dy, c === nx - 1 ? b.east : b.west + (c + 1) * dx, r === ny - 1 ? b.north : b.south + (r + 1) * dy) });
    }
  }
  return out;
}
const tilesMaxDeg = (b, maxDeg, prefix = '') => gridTiles(b, Math.ceil((b.east - b.west) / maxDeg - 1e-9), Math.ceil((b.north - b.south) / maxDeg - 1e-9), prefix);

// ------------------------------------------------------------------------------------------------ required hospitals (ARCHITECTURE section 4)
const HALO_DEG = 0.0045;
const REQUIRED_HOSPITALS = [
  { key: 'jipmer', name: 'JIPMER', lat: 11.9525, lon: 79.7995, osm: ['r16127659', 'n6908065227'], anyOf: true },
  { key: 'igggh', name: 'Indira Gandhi Govt General Hospital', lat: 11.9319, lon: 79.8325, osm: ['w334271509'] },
  { key: 'igmcri', name: 'Indira Gandhi Medical College & RI', lat: 11.9404, lon: 79.7962, osm: ['n1397071045'] },
  { key: 'rggwch', name: 'Rajiv Gandhi Govt Women & Children Hospital', lat: 11.9377, lon: 79.8069, osm: ['w332629251'] },
  { key: 'pims', name: 'Pondicherry Institute of Medical Sciences', lat: 12.047, lon: 79.8556, osm: ['w464766467'] },
  { key: 'svmch', name: 'Sri Venkateshwaraa Medical College Hospital & RC', lat: 11.9036, lon: 79.7006, osm: ['n6908083730'] },
  { key: 'smvmch', name: 'Sri Manakula Vinayagar Medical College & Hospital', lat: 11.9213, lon: 79.6282, osm: ['n1841354844'] },
];
/** landmark names ARCHITECTURE 5.5 says must be included "if OSM has them" (used for the by-name supplement + report) */
const LANDMARK_NAME_RE = 'Raj Nivas|Governeur|Governor|Aurobindo|Matrimandir|Auroville|Manakula|Sacred Heart|Gandhi|Bharathi|Botanical|Paradise|Chunnambar|Rock Beach|Promenade|Light ?house|Ousteri|Ossudu|Dupleix|Joan of Arc|French War|Notre Dame|Immaculate|Arikamedu|Raj Bhavan|Pondicherry Museum|Government House';

// ------------------------------------------------------------------------------------------------ transforms
/** Lossless: add Overpass-style `center` (bbox midpoint) to ways/relations so POI datasets are "geom+center". */
function addCenterFromBounds(json) {
  for (const e of json.elements) {
    if (e.type === 'node' || e.center) continue;
    const b = e.bounds;
    if (!b) continue;
    e.center = { lat: Math.round(((b.minlat + b.maxlat) / 2) * 1e7) / 1e7, lon: Math.round(((b.minlon + b.maxlon) / 2) * 1e7) / 1e7 };
  }
  return json;
}

// ------------------------------------------------------------------------------------------------ dataset definitions
/**
 * Each dataset: { name, format, area, clip?, tiles:[{id,bbox}], stmts:[selector without bbox], out, timeoutSec, minElements?, transform? }
 * `stmts` are unioned: ( stmt(bbox); ... ); then `out geom;` or `out geom(clip);`.
 */
const CLIP_MARGIN = 0.02; // clipped datasets keep geometry slightly beyond the sim box so edges are never trimmed exactly at the domain
const SIM_CLIP = expand(SIM, CLIP_MARGIN);
const COAST_BOX = expand(SIM, 0.15);

const coreHw = HW.coreHighways.join('|');
const simHw = HW.simHighways.join('|');

function buildingTiles() {
  const tiles = [];
  for (const t of tilesMaxDeg(CORE, 0.03, 'core_')) tiles.push({ ...t, role: 'core' });
  EXTRA.forEach((x, i) => {
    const b = box(x.west, x.south, x.east, x.north);
    for (const t of tilesMaxDeg(b, 0.03, `extra${i}_`)) tiles.push({ ...t, role: 'extra', name: x.name });
  });
  const halos = [];
  for (const h of REQUIRED_HOSPITALS) {
    const b = box(h.lon - HALO_DEG, h.lat - HALO_DEG, h.lon + HALO_DEG, h.lat + HALO_DEG);
    const extraBoxes = EXTRA.map((x) => box(x.west, x.south, x.east, x.north));
    const coveredBy = contains(CORE, b) ? 'core' : extraBoxes.some((x) => contains(x, b)) ? 'extra' : null;
    halos.push({ curatedKey: h.key, bbox: b, coveredBy, key: coveredBy ? null : `buildings__halo_${h.key}` });
    if (!coveredBy) tiles.push({ id: `halo_${h.key}`, bbox: b, role: 'halo' });
  }
  return { tiles, halos };
}
const BUILDINGS = buildingTiles();

const sel = {
  shelters: [
    'nwr[amenity~"^(school|college|university|community_centre|shelter|townhall|marketplace|place_of_worship)$"]',
    'nwr[leisure~"^(stadium|sports_centre)$"]',
    'nwr[emergency~"^(assembly_point|shelter)$"]',
    'nwr[building~"^(civic|government|public|hall)$"]',
  ],
  facilities: [
    'nwr[amenity~"^(fire_station|police|ambulance_station|bus_station|ferry_terminal)$"]',
    'nwr[emergency]',
    'nwr[office~"^(government|administrative)$"]',
    'nwr[railway=station]',
    'nwr[aeroway~"^(aerodrome|helipad|terminal)$"]',
    'nwr[landuse=port]',
    'nwr[harbour]',
    'nwr[man_made~"^(pier|harbour)$"]',
    'nwr[man_made~"^(lighthouse|water_works|wastewater_plant|water_tower)$"]',
    'nwr[man_made=tower][name]',
    'nwr[power~"^(substation|plant)$"]',
    'nwr[amenity=fuel][name]',
  ],
  landmarks: [
    'nwr[tourism~"^(attraction|museum|viewpoint|gallery|zoo|theme_park)$"]',
    'nwr[historic]',
    'nwr[natural=beach]',
    'nwr[leisure~"^(park|garden)$"][name]',
    'nwr[amenity=place_of_worship][name][wikidata]',
    'nwr[amenity=place_of_worship][name][wikipedia]',
    'nwr[amenity=marketplace][name]',
  ],
  water: [
    'way[natural=water]', 'relation[natural=water]',
    'way[waterway=riverbank]', 'relation[waterway=riverbank]',
    'way[landuse=reservoir]', 'relation[landuse=reservoir]',
    'way[natural=wetland]', 'relation[natural=wetland]',
    'way[water]', 'relation[water]',
  ],
  landuse: [
    'way[landuse]', 'relation[landuse]',
    'way[natural~"^(wood|scrub|grassland|sand|beach|heath)$"]', 'relation[natural~"^(wood|scrub|grassland|sand|beach|heath)$"]',
  ],
};

const poi = { format: 'geom+center', transform: addCenterFromBounds, transformName: 'addCenterFromBounds' };

/** @type {Array<object>} ordered: small/distinct query types first so problems surface early */
const DATASETS = [
  { name: 'coastline', format: 'geom', area: COAST_BOX, clip: COAST_BOX, tiles: [{ id: 'all', bbox: COAST_BOX }], stmts: ['way[natural=coastline]'], timeoutSec: 120, minElements: 3,
    notes: 'regions.sim expanded by 0.15 deg each side; geometry clipped to the expanded box (outside vertices are null). OSM coastline rule: land on the LEFT of each way direction.' },
  { name: 'hospitals', ...poi, area: SIM, tiles: [{ id: 'all', bbox: SIM }], stmts: ['nwr[amenity~"^(hospital|clinic|doctors)$"]', 'nwr[healthcare~"^(hospital|clinic|centre|doctor)$"]'], timeoutSec: 180, minElements: 20,
    notes: 'amenity=hospital|clinic|doctors and healthcare=hospital|clinic|centre|doctor over regions.sim. A by-id supplement file is added ONLY if one of the 7 required hospitals is not matched by those tags.' },
  ...[4, 5, 6, 7, 8, 9, 10].map((lvl) => ({ name: 'boundaries', format: 'geom', area: SIM, clip: SIM_CLIP, tiles: [{ id: `L${lvl}`, bbox: SIM }], stmts: [`relation[boundary=administrative][admin_level=${lvl}]`], timeoutSec: 180,
    notes: 'administrative boundary relations admin_level 4..10 over regions.sim (one query per level); members clipped to clipBBox (outside vertices null).' })),
  { name: 'water', format: 'geom', area: SIM, clip: SIM_CLIP, tiles: gridTiles(SIM, 2, 2), stmts: sel.water, timeoutSec: 240,
    notes: 'natural=water, waterway=riverbank, landuse=reservoir, natural=wetland, water=* (ways + relations), 2x2 tiles, geometry clipped to clipBBox. Dedupe by type+id.' },
  { name: 'waterways', format: 'geom', area: SIM, tiles: gridTiles(SIM, 2, 2), stmts: ['way[waterway~"^(river|canal|stream|drain|ditch)$"]'], timeoutSec: 180,
    notes: 'waterway=river|canal|stream|drain|ditch ways, 2x2 tiles, full (unclipped) geometry. Dedupe by id.' },
  { name: 'places', format: 'geom', area: expand(SIM, 0.1), tiles: [{ id: 'all', bbox: expand(SIM, 0.1) }], stmts: ['node[place]'], timeoutSec: 120, minElements: 10,
    notes: 'node[place] over regions.sim expanded by 0.1 deg (nodes: lat/lon + tags).' , out: 'out body;' },
  { name: 'roads_core', format: 'geom', area: CORE, tiles: gridTiles(CORE, 3, 3), stmts: [`way[highway~"^(${coreHw})$"]`], timeoutSec: 180,
    notes: 'all drivable highway classes (region.json roads.coreHighways) over regions.core, 3x3 tiles; ways crossing tile borders are repeated (dedupe by id). Nothing excluded here - build scripts filter.' },
  { name: 'roads_sim_major', format: 'geom', area: SIM, tiles: gridTiles(SIM, 2, 2), stmts: [`way[highway~"^(${simHw})$"]`], timeoutSec: 180,
    notes: 'major classes (region.json roads.simHighways) over regions.sim, 2x2 tiles (dedupe by id).' },
  { name: 'buildings', format: 'geom', area: CORE, tiles: BUILDINGS.tiles, stmts: ['way[building]', 'relation[building]'], timeoutSec: 180, halos: BUILDINGS.halos,
    notes: 'way[building] + relation[building] over regions.core and every regions.buildingsExtra box in <=0.03 deg tiles, plus +-0.0045 deg halos around required hospitals not already covered by core/extra (see haloBoxes). Dedupe by type+id.' },
  { name: 'shelters', ...poi, area: SIM, tiles: gridTiles(SIM, 2, 2), stmts: sel.shelters, timeoutSec: 240,
    notes: 'shelter candidates over regions.sim (2x2 tiles; dedupe by type+id).' },
  { name: 'facilities', ...poi, area: SIM, tiles: gridTiles(SIM, 2, 2), stmts: sel.facilities, timeoutSec: 240,
    notes: 'emergency/critical/transport facilities over regions.sim (2x2 tiles; dedupe by type+id). man_made=tower only when named; lighthouse/water_works/wastewater_plant/water_tower are kept unnamed too (superset - build script filters).' },
  { name: 'landmarks', ...poi, area: SIM, tiles: [...gridTiles(SIM, 2, 2), ...gridTiles(SIM, 2, 2, 'named_supplement_').map((t) => ({ ...t, stmtsOverride: [`nwr[name~"${LANDMARK_NAME_RE}",i]`] }))], stmts: sel.landmarks, timeoutSec: 240,
    notes: 'tourism/historic/beach/park/garden/notable worship+market over regions.sim (2x2 tiles) plus one by-name supplement query (landmarks__named_supplement_r*c*, 2x2 tiles) so the landmarks listed in ARCHITECTURE 5.5 (Raj Nivas, Aurobindo Ashram, Matrimandir, ...) are present if OSM has them. Dedupe by type+id.' },
  { name: 'landuse', format: 'geom', area: SIM, clip: SIM_CLIP, tiles: gridTiles(SIM, 2, 2), stmts: sel.landuse, timeoutSec: 240,
    notes: 'landuse=* and natural=wood|scrub|grassland|sand|beach|heath (ways + relations), 2x2 tiles, geometry clipped to clipBBox. Dedupe by type+id.' },
];
for (const d of DATASETS) d.out = d.out || (d.clip ? `out geom${bboxQ(d.clip)};` : 'out geom;');

// group boundaries levels (one manifest entry, several tiles)
const DATASET_NAMES = [...new Set(DATASETS.map((d) => d.name))];
const specsOf = (name) => DATASETS.filter((d) => d.name === name);

function buildQL(spec, tile) {
  const stmts = tile.stmtsOverride || spec.stmts;
  const bb = bboxQ(tile.bbox);
  return `[out:json][timeout:${spec.timeoutSec}];\n(\n${stmts.map((s) => `  ${s}${bb};`).join('\n')}\n);\n${spec.out}`;
}

/** Flat task list (one task = one Overpass query with its own cache key). */
function planTasks(names) {
  const tasks = [];
  for (const spec of DATASETS) {
    if (!names.includes(spec.name)) continue;
    for (const tile of spec.tiles) tasks.push({ dataset: spec.name, spec, key: `${spec.name}__${tile.id}`, bbox: tile.bbox, tile });
  }
  return tasks;
}

// ------------------------------------------------------------------------------------------------ cache + split markers
const splitPath = (key) => path.join(CACHE_DIR, `${key}.split`);
const readSplit = (key) => {
  try {
    return JSON.parse(fs.readFileSync(splitPath(key), 'utf8'));
  } catch {
    return null;
  }
};
/** cheap integrity check: file exists and ends with the compact JSON tail `]}` */
function cacheOk(key) {
  const f = cachePathFor(key);
  try {
    const st = fs.statSync(f);
    if (st.size < 40) return false;
    const fd = fs.openSync(f, 'r');
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, st.size - 4);
    fs.closeSync(fd);
    return /\]\s*\}\s*$/.test(buf.toString('utf8'));
  } catch {
    return false;
  }
}
const staleForRefresh = (key) => {
  try {
    return fs.statSync(cachePathFor(key)).mtimeMs < RUN_START;
  } catch {
    return true;
  }
};

/** Leaves (actual cache keys) of a task, following split markers. */
function leavesOf(task) {
  const m = readSplit(task.key);
  if (!m) return [task];
  return m.children.flatMap((c) => leavesOf({ ...task, key: c.key, bbox: c.bbox }));
}

// ------------------------------------------------------------------------------------------------ fetch loop
const failures = new Map(); // key -> message (this run)
let stats = { fetched: 0, cached: 0, split: 0 };

function writeProgress(extra = {}) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(PROGRESS_PATH, JSON.stringify({ updatedAt: new Date().toISOString(), runStart: new Date(RUN_START).toISOString(), ...stats, failures: Object.fromEntries(failures), ...extra }, null, 1));
  } catch {
    /* progress file is best effort */
  }
}

async function ensureLeaf(task, depth = 0) {
  const m = readSplit(task.key);
  if (m) {
    for (const c of m.children) await ensureLeaf({ ...task, key: c.key, bbox: c.bbox }, depth + 1);
    return;
  }
  const have = cacheOk(task.key);
  if (have && !(REFRESH && staleForRefresh(task.key))) {
    stats.cached++;
    failures.delete(task.key);
    return;
  }
  const ql = buildQL(task.spec, task.tile.stmtsOverride ? { ...task.tile, bbox: task.bbox } : { bbox: task.bbox });
  try {
    await overpass(ql, { cacheKey: task.key, label: task.key, timeoutSec: task.spec.timeoutSec, minElements: task.spec.minElements, transform: task.spec.transform, transformName: task.spec.transformName, refresh: have });
    stats.fetched++;
    failures.delete(task.key);
  } catch (e) {
    if (e instanceof OverpassError && (e.kind === 'timeout' || e.kind === 'memory') && depth < 3) {
      const kids = gridTiles(task.bbox, 2, 2).map((t, i) => ({ key: `${task.key}_s${i}`, bbox: t.bbox }));
      fs.writeFileSync(splitPath(task.key), JSON.stringify({ reason: `${e.kind}: ${e.message}`, at: new Date().toISOString(), children: kids }, null, 1));
      stats.split++;
      console.log(`[fetch] ${task.key}: too heavy for the server (${e.kind}) -> split into 4 sub-tiles`);
      for (const c of kids) await ensureLeaf({ ...task, key: c.key, bbox: c.bbox }, depth + 1);
      return;
    }
    failures.set(task.key, `${e.kind || 'error'}: ${e.message}`.slice(0, 300));
    console.log(`[fetch] FAILED ${task.key}: ${e.message}`);
  }
}

// required-hospital supplement: only if the tag query did not match every required OSM element
function requiredIds() {
  return REQUIRED_HOSPITALS.flatMap((h) => h.osm);
}
function scanElements(files, fn) {
  for (const f of files) {
    const j = JSON.parse(fs.readFileSync(path.join(CACHE_DIR, f), 'utf8'));
    for (const e of j.elements) fn(e, f);
  }
}
function hospitalFiles() {
  return specsOf('hospitals').flatMap((s) => s.tiles.flatMap((t) => leavesOf({ key: `hospitals__${t.id}`, bbox: t.bbox })).map((l) => l.key)).filter(cacheOk).map((k) => `${k}.json`)
    .concat(cacheOk('hospitals__required_by_id') ? ['hospitals__required_by_id.json'] : []);
}
function findRequired(files) {
  const found = {};
  scanElements(files, (e, f) => {
    const ref = `${e.type[0]}${e.id}`;
    if (requiredIds().includes(ref) && !found[ref]) found[ref] = f.replace(/\.json$/, '');
  });
  return found;
}
function requiredMissing(found) {
  return REQUIRED_HOSPITALS.filter((h) => !(h.anyOf ? h.osm.some((r) => found[r]) : h.osm.every((r) => found[r])));
}
async function ensureRequiredSupplement() {
  const tagFiles = hospitalFiles().filter((f) => !f.startsWith('hospitals__required_by_id'));
  if (!tagFiles.length || (cacheOk('hospitals__required_by_id') && !REFRESH)) return;
  const miss = requiredMissing(findRequired(tagFiles));
  if (!miss.length) {
    console.log('[fetch] all 7 required hospitals are matched by the tag query - no by-id supplement needed');
    return;
  }
  console.log(`[fetch] required hospitals NOT matched by tags: ${miss.map((h) => h.key).join(', ')} -> fetching them by OSM id`);
  const ids = (t) => requiredIds().filter((r) => r[0] === t).map((r) => r.slice(1)).concat(t === 'w' ? ['298331991'] : []);
  const ql = `[out:json][timeout:120];\n(\n  node(id:${ids('n').join(',')});\n  way(id:${ids('w').join(',')});\n  relation(id:${ids('r').join(',')});\n);\nout geom;`;
  try {
    await overpass(ql, { cacheKey: 'hospitals__required_by_id', label: 'hospitals__required_by_id', timeoutSec: 120, transform: addCenterFromBounds, transformName: 'addCenterFromBounds', refresh: cacheOk('hospitals__required_by_id') });
  } catch (e) {
    failures.set('hospitals__required_by_id', `${e.kind}: ${e.message}`.slice(0, 300));
  }
}

// ------------------------------------------------------------------------------------------------ manifest + validation
const rel = (k) => `overpass/${k}.json`;
const sizeOf = (k) => (cacheOk(k) ? fs.statSync(cachePathFor(k)).size : 0);
const readMeta = (k) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(CACHE_DIR, `${k}.meta`), 'utf8'));
  } catch {
    return null;
  }
};
const readJson = (k) => JSON.parse(fs.readFileSync(cachePathFor(k), 'utf8'));
const ref = (e) => `${e.type[0]}${e.id}`;
const midOf = (e) => (e.bounds ? { lat: (e.bounds.minlat + e.bounds.maxlat) / 2, lon: (e.bounds.minlon + e.bounds.maxlon) / 2 } : e.center || (e.lat != null ? { lat: e.lat, lon: e.lon } : null));
const inBox = (p, b) => p && p.lon >= b.west && p.lon <= b.east && p.lat >= b.south && p.lat <= b.north;

function buildManifest() {
  const datasets = {};
  const missing = [];
  const unique = {}; // dataset -> Map(ref -> {mid, hasNodes, ...})
  let totalBytes = 0;
  let osmBase = null;
  const fileSet = new Set();

  for (const name of DATASET_NAMES) {
    const specs = specsOf(name);
    const first = specs[0];
    const leafTasks = planTasks([name]).flatMap(leavesOf);
    // conditional by-id supplement for hospitals
    const extraKeys = name === 'hospitals' && cacheOk('hospitals__required_by_id') ? ['hospitals__required_by_id'] : [];
    const tileInfo = [];
    const files = [];
    const seen = new Map();
    const counts = { nodes: 0, ways: 0, relations: 0, total: 0 };
    let nodesOnWays = 0;
    let waysChecked = 0;
    let waysNullGeom = 0;
    for (const lf of [...leafTasks, ...extraKeys.map((k) => ({ key: k, bbox: first.area }))]) {
      if (!cacheOk(lf.key)) {
        const spec = lf.spec || first;
        missing.push({ dataset: name, key: lf.key, bbox: bboxArr(lf.bbox), query: lf.spec ? buildQL(lf.spec, lf.tile ? { ...lf.tile, bbox: lf.bbox } : { bbox: lf.bbox }) : null, lastError: failures.get(lf.key) || 'not downloaded (no valid cache file)' });
        continue;
      }
      let j;
      try {
        j = readJson(lf.key);
      } catch (e) {
        missing.push({ dataset: name, key: lf.key, bbox: bboxArr(lf.bbox), lastError: `cache file unreadable: ${e.message}` });
        continue;
      }
      const meta = readMeta(lf.key);
      const file = rel(lf.key);
      files.push(file);
      fileSet.add(lf.key);
      const sz = sizeOf(lf.key);
      totalBytes += sz;
      if (meta?.osmBase && (!osmBase || meta.osmBase > osmBase)) osmBase = meta.osmBase;
      tileInfo.push({ key: lf.key, file, bbox: bboxArr(lf.bbox), elements: j.elements.length, bytes: sz, fetchedAt: meta?.fetchedAt || new Date(fs.statSync(cachePathFor(lf.key)).mtimeMs).toISOString(), mirror: meta?.mirror ? new URL(meta.mirror).host : null, seconds: meta?.seconds ?? null });
      for (const e of j.elements) {
        counts.total++;
        if (e.type === 'node') counts.nodes++;
        else if (e.type === 'way') {
          counts.ways++;
          waysChecked++;
          if (Array.isArray(e.nodes) && Array.isArray(e.geometry) && e.nodes.length === e.geometry.length) nodesOnWays++;
          if (Array.isArray(e.geometry) && e.geometry.every((g) => g == null)) waysNullGeom++;
        } else counts.relations++;
        const r = ref(e);
        if (!seen.has(r)) seen.set(r, { type: e.type, mid: midOf(e), hasNodes: e.type === 'way' ? Array.isArray(e.nodes) : null, tags: e.tags ? 1 : 0 });
      }
    }
    unique[name] = seen;
    const u = { nodes: 0, ways: 0, relations: 0 };
    for (const v of seen.values()) u[`${v.type}s`]++;
    // merge tiles/levels of a multi-spec dataset (boundaries) into one entry
    const clip = first.clip ? bboxArr(first.clip) : null;
    datasets[name] = {
      files,
      format: first.format,
      elementCounts: { ...counts, uniqueTotal: seen.size, uniqueNodes: u.nodes, uniqueWays: u.ways, uniqueRelations: u.relations },
      bbox: bboxArr(first.area),
      clipBBox: clip,
      queries: tileInfo.length,
      waysWithNodesAndGeometry: first.format === 'geom' || first.format === 'geom+center' ? { checked: waysChecked, ok: nodesOnWays, allNullGeometry: waysNullGeom } : undefined,
      dedupeKey: 'type+id (elements crossing tile borders are repeated across files)',
      notes: specs.map((s) => s.notes).filter((v, i, a) => a.indexOf(v) === i).join(' | '),
      tiles: tileInfo,
    };
    if (first.halos) {
      datasets[name].haloBoxes = first.halos.map((h) => ({ curatedKey: h.curatedKey, bbox: bboxArr(h.bbox), coveredBy: h.coveredBy, file: h.key && cacheOk(h.key) ? rel(h.key) : null }));
    }
    if (name === 'landmarks' || name === 'hospitals') datasets[name].extraFiles = files.filter((f) => /named_supplement|required_by_id/.test(f));
  }

  // ---------------------------------------------------------------- validation
  const v = {};
  const bs = unique.buildings || new Map();
  let wCore = 0;
  let wAll = 0;
  for (const x of bs.values()) {
    if (x.type !== 'way') continue;
    wAll++;
    if (inBox(x.mid, CORE)) wCore++;
  }
  v.buildingWaysUniqueAll = wAll;
  v.buildingWaysUniqueInCore = wCore;
  v.buildingRelationsUnique = [...bs.values()].filter((x) => x.type === 'relation').length;
  v.roadsCoreWaysUnique = [...(unique.roads_core || new Map()).values()].filter((x) => x.type === 'way').length;
  v.roadsSimMajorWaysUnique = [...(unique.roads_sim_major || new Map()).values()].filter((x) => x.type === 'way').length;
  v.coastlineWaysUnique = [...(unique.coastline || new Map()).values()].filter((x) => x.type === 'way').length;
  v.hospitalElementsUnique = (unique.hospitals || new Map()).size;
  const hFiles = Array.from(fileSet).filter((k) => k.startsWith('hospitals__')).map((k) => `${k}.json`);
  const found = findRequired(hFiles);
  v.requiredHospitals = REQUIRED_HOSPITALS.map((h) => ({ curatedKey: h.key, expected: h.osm, anyOf: !!h.anyOf, found: h.osm.filter((r) => found[r]).map((r) => ({ ref: r, via: /required_by_id/.test(found[r]) ? 'by-id-supplement' : 'tag-query' })), present: h.anyOf ? h.osm.some((r) => found[r]) : h.osm.every((r) => found[r]) }));
  v.requiredLandmarkNamesFound = landmarkNamesFound();
  const checks = {
    buildingsInCore_ge_30000: wCore >= 30000,
    roadsCore_ge_9000: v.roadsCoreWaysUnique >= 9000,
    coastline_ge_3: v.coastlineWaysUnique >= 3,
    hospitals_ge_100: v.hospitalElementsUnique >= 100,
    allRequiredHospitalsPresent: v.requiredHospitals.every((h) => h.present),
  };
  v.checks = checks;
  v.passed = Object.values(checks).every(Boolean);

  const complete = missing.length === 0;
  return {
    generatedAt: new Date().toISOString(),
    source: 'OpenStreetMap via Overpass API',
    license: 'ODbL 1.0 (© OpenStreetMap contributors)',
    osmBaseTimestamp: osmBase,
    filesRelativeTo: 'data-raw/ (the directory containing this manifest); data files are data-raw/overpass/<dataset>__<tile>.json',
    rawFormatNote: 'Overpass JSON written compactly. Ways: nodes[] + geometry[] + bounds; relations: members[] with geometry + bounds; POI datasets ("geom+center") additionally carry center{lat,lon} (bbox midpoint). Clipped datasets have null geometry entries outside clipBBox. DEDUPE by type+id across tile files.',
    region: REGION.regions,
    datasets,
    complete,
    missing,
    validation: v,
    totals: { dataFiles: fileSet.size, bytes: totalBytes, megabytes: Math.round((totalBytes / 1048576) * 10) / 10 },
    mirrors: endpointStatus(),
  };
}

function landmarkNamesFound() {
  const res = {};
  const files = ['landmarks', 'shelters', 'facilities', 'hospitals'].flatMap((n) => planTasks([n]).flatMap(leavesOf).map((l) => l.key)).filter(cacheOk);
  const pats = { 'Raj Nivas (OSM: "Palais du Governeur" / Governor\'s Residence)': /raj nivas|governeur|governor's residence/i, 'Aurobindo Ashram': /aurobindo/i, Matrimandir: /matrimandir/i, Auroville: /auroville/i, 'Manakula Vinayagar Temple': /manakula/i, 'Sacred Heart': /sacred heart/i, 'Gandhi statue/memorial': /gandhi/i, 'Bharathi Park': /bharathi|bharati/i, 'Botanical Garden': /botanical/i, 'Paradise Beach': /paradise/i, Chunnambar: /chunnambar/i, 'Rock Beach / Promenade': /rock beach|promenade|goubert/i, 'Lighthouse': /light ?house/i };
  for (const k of Object.keys(pats)) res[k] = [];
  for (const k of files) {
    for (const e of readJson(k).elements) {
      const nm = `${e.tags?.name || ''} ${e.tags?.['name:en'] || ''}`;
      if (!nm.trim()) continue;
      for (const [label, re] of Object.entries(pats)) if (re.test(nm) && res[label].length < 3) res[label].push(`${ref(e)} ${e.tags.name || e.tags['name:en']}`);
    }
  }
  return res;
}

function writeManifest() {
  const m = buildManifest();
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(m, null, 1));
  return m;
}

function printSummary(m) {
  const v = m.validation;
  console.log('\n================ FETCH SUMMARY ================');
  for (const [n, d] of Object.entries(m.datasets)) {
    const c = d.elementCounts;
    console.log(`${n.padEnd(16)} files=${String(d.files.length).padStart(2)}  elements=${String(c.total).padStart(6)}  unique=${String(c.uniqueTotal).padStart(6)} (n${c.uniqueNodes}/w${c.uniqueWays}/r${c.uniqueRelations})`);
  }
  console.log(`complete=${m.complete}  missing=${m.missing.length}  raw size=${m.totals.megabytes} MB in ${m.totals.dataFiles} files`);
  console.log(`validation: buildings unique ways in core=${v.buildingWaysUniqueInCore} (all ${v.buildingWaysUniqueAll}); roads_core ways=${v.roadsCoreWaysUnique}; coastline ways=${v.coastlineWaysUnique}; hospital elements=${v.hospitalElementsUnique}`);
  for (const h of v.requiredHospitals) console.log(`  required ${h.curatedKey.padEnd(7)} ${h.present ? 'PRESENT' : 'ABSENT '} ${h.found.map((f) => `${f.ref}(${f.via})`).join(' ') || '-'}`);
  console.log(`checks: ${JSON.stringify(v.checks)}  => passed=${v.passed}`);
  for (const x of m.missing) console.log(`  MISSING ${x.key}: ${x.lastError}`);
}

// ------------------------------------------------------------------------------------------------ main
async function main() {
  const names = ONLY.length ? DATASET_NAMES.filter((n) => ONLY.includes(n)) : DATASET_NAMES;
  const unknown = ONLY.filter((n) => !DATASET_NAMES.includes(n));
  if (unknown.length) throw new Error(`unknown dataset(s): ${unknown.join(', ')} (valid: ${DATASET_NAMES.join(', ')})`);
  const tasks = planTasks(names);

  if (PLAN_ONLY) {
    const by = {};
    for (const t of tasks) by[t.dataset] = (by[t.dataset] || 0) + 1;
    console.log(`plan: ${tasks.length} queries`, by);
    for (const t of tasks) console.log(`${t.key.padEnd(34)} bbox=${bboxQ(t.bbox)}  cached=${cacheOk(t.key) || !!readSplit(t.key)}`);
    const b = DATASETS.find((d) => d.name === 'buildings');
    console.log('halo boxes:', JSON.stringify(b.halos.map((h) => ({ k: h.curatedKey, coveredBy: h.coveredBy }))));
    return;
  }
  if (MANIFEST_ONLY) {
    printSummary(writeManifest());
    return;
  }

  const onSig = () => {
    console.log('\n[fetch] interrupted - writing manifest from what is cached');
    try {
      writeManifest();
    } catch (e) {
      console.log(`[fetch] manifest failed: ${e.message}`);
    }
    process.exit(130);
  };
  process.on('SIGINT', onSig);
  process.on('SIGTERM', onSig);

  console.log(`[fetch] ${tasks.length} queries planned over ${names.length} datasets; cache dir ${CACHE_DIR}${REFRESH ? ' (REFRESH)' : ''}`);
  const MAX_PASSES = 3;
  for (let pass = 1; pass <= MAX_PASSES; pass++) {
    let i = 0;
    for (const t of tasks) {
      i++;
      const leaves = leavesOf(t);
      if (pass > 1 && leaves.every((l) => cacheOk(l.key))) continue;
      if (leaves.length === 1 && cacheOk(t.key) && !(REFRESH && staleForRefresh(t.key))) {
        stats.cached++;
        continue;
      }
      console.log(`[fetch] pass ${pass} [${i}/${tasks.length}] ${t.key}`);
      await ensureLeaf(t);
      writeProgress({ pass, current: t.key, index: i, total: tasks.length });
      if (t.dataset === 'hospitals' && cacheOk(t.key)) await ensureRequiredSupplement();
    }
    const pending = tasks.flatMap(leavesOf).filter((l) => !cacheOk(l.key));
    if (!pending.length) break;
    if (pass < MAX_PASSES) {
      console.log(`[fetch] ${pending.length} queries still missing after pass ${pass} - cooling down 120 s then retrying`);
      await new Promise((r) => setTimeout(r, 120000));
    }
  }
  if (names.includes('hospitals')) await ensureRequiredSupplement();

  const m = writeManifest();
  writeProgress({ done: true, complete: m.complete });
  printSummary(m);
  console.log(`[fetch] fetched=${stats.fetched} cached=${stats.cached} split=${stats.split}; manifest: ${path.relative(ROOT, MANIFEST_PATH)}`);
  process.exitCode = m.complete && m.validation.passed ? 0 : 2;
}

main().catch((e) => {
  console.error('[fetch] fatal:', e);
  process.exit(1);
});
