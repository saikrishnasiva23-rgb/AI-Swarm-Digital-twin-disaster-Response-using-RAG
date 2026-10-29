#!/usr/bin/env node
/**
 * finalize-data.mjs — merge the build fragments into the data registry (role DATA-FINALIZE).
 *
 *   node scripts/finalize-data.mjs [--dry-run] [--quiet] [--parts=<dir>]
 *
 *   --dry-run      validate + report, write nothing
 *   --parts=<dir>  read fragments from another directory (testing; default data-raw/parts)
 *
 * Contract: docs/ARCHITECTURE.md section 5 (manifest shape, dataset ids), 5.7 (dem.json blocks), 5.7b (pipeline
 * conventions: build scripts drop `data-raw/parts/<script>.json` = { datasets:{id:{manifest entry}}, demBlocks:{…} };
 * ONLY this script writes `public/geographic_data/manifest.json` and the surface/landcover/population blocks of
 * `public/geographic_data/terrain/dem.json` — the DEM script owns the grid fields and the `elevation` block).
 *
 * What it does (deterministic; no network; reads only data-raw/parts, config/region.json, public/):
 *  1. Reads every fragment (sorted by file name). A fragment that does not parse, a dataset id or DEM block declared
 *     by two fragments, an illegal dataset-level classification (not exactly REAL|ESTIMATED|SIMULATED|CONFIGURED),
 *     a missing file/kind/source/license, or a DEM block other than surface|landcover|population is a hard error.
 *  2. FAILS LOUDLY (exit 1, nothing written) when any required dataset id of ARCHITECTURE 5 is missing:
 *     roads, roadgraph, intersections, buildings, hospitals, shelters, facilities, landmarks, coastline, sea,
 *     waterBodies, waterways, boundaries, landuse, urbanExtent, dem — or when one of the three DEM blocks is missing.
 *  3. Checks each dataset's file exists (chunked: index + every chunk) and recounts features; a featureCount that
 *     differs from the fragment is reported as a warning and left as declared, so scripts/verify-data.mjs flags the
 *     stale fragment instead of this script silently hiding it.
 *  4. The `dem` entry gains `subRasters` and a `fieldClassification` copied from the classification of each raster
 *     block (elevation REAL, surface REAL, landcover REAL, population ESTIMATED) — copied, never invented.
 *  5. Datasets that exist on disk but are produced by a script that writes no fragment are described here:
 *     `emergency_facilities` (scripts/build-emergency-facilities.mjs, ARCHITECTURE 24). Its per-field classes MIRROR
 *     the classes build-pois.mjs declared for the same source fields (category/type/ownership/area ESTIMATED,
 *     capacity ESTIMATED, featured CONFIGURED, description CONFIGURED); counts and bbox are measured from the file.
 *  6. Validates the DEM grid against the ARCHITECTURE 3 formula and every raster's byte size against cols*rows before
 *     touching dem.json; merges the three blocks, keeps every other key byte-for-byte, re-reads the result and
 *     asserts the grid fields and `elevation` block are unchanged. Writes are atomic (temp file + rename).
 *
 * Output manifest (ARCHITECTURE 5 shape + documented extras):
 *   { version:1, generatedAt, generatedBy, region:{name, center, sim, core, buildingsExtra, regional, grid},
 *     attribution:[…], licenses:{…}, datasets:{<id>:{file, kind, classification, fieldClassification, source,
 *     license, fetchedAt, featureCount, bbox, notes, bytes, producedBy, …fragment extras}},
 *     simulationConfig:{…}, pipeline:{fragments:[…]} }
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  GEO_DIR, SIMCFG_DIR, PARTS_DIR as DEFAULT_PARTS_DIR, CLASSES, readJSON, writeJSONAtomic, rel, fileSize, loadRegion, canonicalGrid,
  geomBBox, unionBBox, leadingClass, logger,
} from './lib/fin-geo.mjs';

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const partsArg = [...args].find((a) => a.startsWith('--parts='));
const PARTS_DIR = partsArg ? path.resolve(partsArg.slice(8)) : DEFAULT_PARTS_DIR;
const log = logger('finalize', { quiet: args.has('--quiet') });

/** Dataset ids of ARCHITECTURE 5 (exact) and the build script expected to declare each. */
const REQUIRED_DATASETS = Object.freeze({
  roads: 'scripts/build-roads.mjs',
  roadgraph: 'scripts/build-roads.mjs',
  intersections: 'scripts/build-roads.mjs',
  buildings: 'scripts/build-buildings.mjs',
  hospitals: 'scripts/build-pois.mjs',
  shelters: 'scripts/build-pois.mjs',
  facilities: 'scripts/build-pois.mjs',
  landmarks: 'scripts/build-pois.mjs',
  coastline: 'scripts/build-geography.mjs',
  sea: 'scripts/build-geography.mjs',
  waterBodies: 'scripts/build-geography.mjs',
  waterways: 'scripts/build-geography.mjs',
  boundaries: 'scripts/build-geography.mjs',
  landuse: 'scripts/build-geography.mjs',
  urbanExtent: 'scripts/build-geography.mjs',
  dem: 'scripts/build-dem.mjs',
});
/** DEM sub-raster blocks merged by this script, and who declares them. */
const DEM_BLOCKS = Object.freeze({
  surface: 'scripts/build-rasters.mjs',
  landcover: 'scripts/build-rasters.mjs',
  population: 'scripts/build-buildings.mjs / build-population.mjs',
});
const KINDS = ['geojson', 'chunked-geojson', 'binary-raster', 'json'];
const ENCODING_BYTES = { uint8: 1, 'float32-le': 4 };

const OSM_LICENSE = 'ODbL 1.0 (© OpenStreetMap contributors)';
const ATTRIBUTION = [
  {
    text: '© OpenStreetMap contributors',
    license: 'Open Database License (ODbL) 1.0',
    url: 'https://www.openstreetmap.org/copyright',
    appliesTo: 'every dataset whose source is OpenStreetMap (roads, roadgraph, intersections, buildings, hospitals, '
      + 'shelters, facilities, landmarks, coastline, sea, waterBodies, waterways, boundaries, landuse, urbanExtent, '
      + 'emergency_facilities) and the surface/landcover/population rasters derived from them',
    note: 'These baked files are Derivative Databases of OpenStreetMap: redistribute them under ODbL 1.0 and keep this '
      + 'attribution visible wherever the data or maps made from it are shown.',
  },
  {
    text: 'Terrain: AWS Open Data Terrain Tiles (Mapzen/Tilezen joerd composite) — NASA/USGS SRTM (land), USGS '
      + 'GMTED2010, NOAA ETOPO1 and GEBCO (bathymetry)',
    license: 'Open data; attribution requested by the component sources',
    url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
    appliesTo: 'dem (terrain/dem.bin) and the roadgraph node elevations / facility elevM values sampled from it',
  },
];

/** Datasets without a fragment that this script describes (see header point 5). */
const UNFRAGMENTED = {
  emergency_facilities: {
    file: 'emergency_facilities.geojson',
    producedBy: 'scripts/build-emergency-facilities.mjs',
    describe(fc, entries) {
      const fromPois = ['hospitals', 'facilities', 'shelters'].map((id) => entries[id]).filter(Boolean);
      const fetched = fromPois.map((e) => e.fetchedAt).filter(Boolean).sort();
      const md = fc.metadata || {};
      return {
        kind: 'geojson',
        classification: 'REAL',
        fieldClassification: {
          category: 'ESTIMATED', type: 'ESTIMATED', ownership: 'ESTIMATED', area: 'ESTIMATED',
          capacity: 'ESTIMATED', capacityBasis: 'ESTIMATED', featured: 'CONFIGURED', description: 'CONFIGURED',
          locationPrecision: 'REAL-derived',
        },
        fieldClassificationAll: {
          geometry: 'REAL', id: 'REAL', name: 'REAL', latitude: 'REAL', longitude: 'REAL', address: 'REAL',
          status: 'REAL', region: 'REAL', source: 'REAL', sources: 'REAL', osmIds: 'REAL',
          category: 'ESTIMATED', type: 'ESTIMATED', ownership: 'ESTIMATED', area: 'ESTIMATED',
          capacity: 'ESTIMATED', capacityBasis: 'ESTIMATED', featured: 'CONFIGURED', description: 'CONFIGURED',
          locationPrecision: 'REAL-derived',
        },
        fieldNotes: {
          classificationBasis: 'described by scripts/finalize-data.mjs (the producing script writes no fragment); each '
            + 'class mirrors the class build-pois.mjs declared for the same source field (category/facilityType/'
            + 'ownership/area ESTIMATED, tier/curatedKey CONFIGURED, capacityEst ESTIMATED)',
          category: 'four-category mapping (hospital|fire|rescue|shelter) of OSM tags by the documented rules of '
            + 'build-emergency-facilities.mjs',
          capacity: 'shelters: ESTIMATED from the OSM footprint (capacityBasis); null for every other facility (NO DATA)',
          description: 'template text written by the build, not a source statement',
        },
        source: 'OpenStreetMap via Overpass API — assembled from hospitals.geojson, facilities.geojson, '
          + 'shelters.geojson and raw OSM objects by scripts/build-emergency-facilities.mjs',
        license: OSM_LICENSE,
        fetchedAt: fetched.length ? fetched[fetched.length - 1] : null,
        generatedAt: md.generatedAt || null,
        notes: [md.title, md.coverage, md.note, md.counts ? `counts ${JSON.stringify(md.counts)}` : null]
          .filter(Boolean).join(' · '),
      };
    },
  },
};

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

/* ------------------------------------------------------------------------------------------------------------ */
/* 1. fragments                                                                                                  */
/* ------------------------------------------------------------------------------------------------------------ */
const region = loadRegion();
const fragFiles = fs.existsSync(PARTS_DIR) ? fs.readdirSync(PARTS_DIR).filter((f) => f.endsWith('.json')).sort() : [];
if (!fragFiles.length) err(`no fragments found in ${rel(PARTS_DIR)} — run the build scripts first (npm run data:all)`);

const entries = {}; // id -> entry
const owners = {}; // id -> fragment file
const demBlocks = {};
const blockOwners = {};
const configs = {};
const fragments = [];

for (const f of fragFiles) {
  const file = path.resolve(PARTS_DIR, f);
  let frag;
  try {
    frag = readJSON(file);
  } catch (e) {
    err(e.message);
    continue;
  }
  if (!frag || typeof frag !== 'object' || Array.isArray(frag)) {
    err(`${rel(file)}: fragment is not a JSON object`);
    continue;
  }
  const script = frag.script || frag.generatedBy || `scripts/${f.replace(/\.json$/, '.mjs')}`;
  const ds = frag.datasets && typeof frag.datasets === 'object' ? frag.datasets : {};
  const db = frag.demBlocks && typeof frag.demBlocks === 'object' ? frag.demBlocks : {};
  fragments.push({
    file: rel(file), script, generatedAt: frag.generatedAt || null,
    datasets: Object.keys(ds), demBlocks: Object.keys(db),
  });
  for (const [id, e] of Object.entries(ds)) {
    if (owners[id]) {
      err(`dataset "${id}" declared by two fragments: ${owners[id]} and ${rel(file)}`);
      continue;
    }
    owners[id] = rel(file);
    entries[id] = { ...e, producedBy: script };
  }
  for (const [key, b] of Object.entries(db)) {
    if (!Object.hasOwn(DEM_BLOCKS, key)) {
      err(`${rel(file)}: demBlocks.${key} is not mergeable (only ${Object.keys(DEM_BLOCKS).join('/')}; the grid and the `
        + '"elevation" block belong to build-dem.mjs)');
      continue;
    }
    if (blockOwners[key]) {
      err(`demBlocks.${key} declared by two fragments: ${blockOwners[key]} and ${rel(file)}`);
      continue;
    }
    blockOwners[key] = rel(file);
    demBlocks[key] = b;
  }
  if (frag.configs && typeof frag.configs === 'object') {
    for (const [k, c] of Object.entries(frag.configs)) configs[k] = { ...c, producedBy: script };
  }
}

/* ------------------------------------------------------------------------------------------------------------ */
/* 2. required ids + entry validation                                                                            */
/* ------------------------------------------------------------------------------------------------------------ */
for (const [id, producer] of Object.entries(REQUIRED_DATASETS)) {
  if (!entries[id]) err(`REQUIRED dataset "${id}" is missing from data-raw/parts/*.json (expected from ${producer}; run it)`);
}
for (const [key, producer] of Object.entries(DEM_BLOCKS)) {
  if (!demBlocks[key]) err(`REQUIRED DEM block "${key}" is missing from data-raw/parts/*.json (expected from ${producer})`);
}

/** Count features / cells of a dataset file; returns {count, bytes, bbox?} or null after recording an error. */
function measure(id, e) {
  const file = path.resolve(GEO_DIR, e.file);
  if (fileSize(file) < 0) {
    err(`${id}: file ${rel(file)} does not exist`);
    return null;
  }
  try {
    if (e.kind === 'chunked-geojson') {
      const idx = readJSON(file);
      let bytes = fileSize(file);
      let missing = 0;
      for (const c of idx.chunks || []) {
        const s = fileSize(path.resolve(GEO_DIR, c.file));
        if (s < 0) missing++;
        else bytes += s;
      }
      if (missing) err(`${id}: ${missing} chunk file(s) listed in ${e.file} do not exist`);
      return { count: idx.total, bytes };
    }
    const j = readJSON(file);
    if (e.kind === 'geojson') {
      if (j.type !== 'FeatureCollection' || !Array.isArray(j.features)) {
        err(`${id}: ${e.file} is not a GeoJSON FeatureCollection`);
        return null;
      }
      let bbox = null;
      for (const f of j.features) bbox = unionBBox(bbox, geomBBox(f.geometry));
      return { count: j.features.length, bytes: fileSize(file), bbox, fc: j };
    }
    if (id === 'roadgraph') return { count: j.edgeCount, bytes: fileSize(file) };
    if (id === 'dem') {
      let bytes = fileSize(file);
      for (const k of ['elevation', ...Object.keys(DEM_BLOCKS)]) {
        const bf = (k === 'elevation' ? j.elevation : demBlocks[k])?.file;
        if (bf) bytes += Math.max(0, fileSize(path.resolve(GEO_DIR, bf)));
      }
      return { count: j.cols * j.rows, bytes };
    }
    return { count: e.featureCount, bytes: fileSize(file) };
  } catch (ex) {
    err(`${id}: ${ex.message}`);
    return null;
  }
}

const measured = {};
for (const [id, e] of Object.entries(entries)) {
  if (typeof e.file !== 'string' || !e.file) err(`${id}: entry has no "file"`);
  if (!KINDS.includes(e.kind)) err(`${id}: kind "${e.kind}" is not one of ${KINDS.join('|')}`);
  if (!CLASSES.includes(e.classification)) {
    err(`${id}: dataset-level classification "${e.classification}" must be exactly one of ${CLASSES.join('|')}`);
  }
  if (typeof e.source !== 'string' || !e.source.trim()) err(`${id}: entry has no "source"`);
  if (typeof e.license !== 'string' || !e.license.trim()) err(`${id}: entry has no "license"`);
  if (/openstreetmap/i.test(e.source || '') && !/odbl/i.test(e.license || '')) {
    err(`${id}: OpenStreetMap-derived dataset must carry the ODbL licence/attribution (license: "${e.license}")`);
  }
  if (e.fieldClassification !== undefined && (typeof e.fieldClassification !== 'object' || Array.isArray(e.fieldClassification))) {
    err(`${id}: fieldClassification must be an object`);
  }
  if (typeof e.file === 'string' && e.file) {
    const m = measure(id, e);
    if (m) {
      measured[id] = m;
      if (typeof e.featureCount !== 'number') warn(`${id}: fragment has no numeric featureCount (file has ${m.count})`);
      else if (m.count !== e.featureCount) {
        warn(`${id}: fragment featureCount ${e.featureCount} != ${m.count} in ${e.file} (stale fragment? re-run ${e.producedBy})`);
      }
    }
  }
}

/* ------------------------------------------------------------------------------------------------------------ */
/* 3. DEM grid + blocks                                                                                          */
/* ------------------------------------------------------------------------------------------------------------ */
const demFile = path.resolve(GEO_DIR, 'terrain', 'dem.json');
let dem = null;
try {
  dem = readJSON(demFile);
} catch (e) {
  err(`${e.message} (run scripts/build-dem.mjs)`);
}
if (dem) {
  const sim = region.regions.sim;
  const g = canonicalGrid(sim, region.grid.cellMeters);
  if (dem.cols !== g.cols || dem.rows !== g.rows) {
    err(`dem.json grid ${dem.cols}x${dem.rows} != ARCHITECTURE 3 formula ${g.cols}x${g.rows} for regions.sim`);
  }
  for (const k of ['west', 'south', 'east', 'north']) {
    if (!dem.bbox || Math.abs(dem.bbox[k] - sim[k]) > 1e-9) err(`dem.json bbox.${k} != config regions.sim.${k}`);
  }
  if (!dem.elevation || !dem.elevation.file) err('dem.json has no elevation block (owned by build-dem.mjs)');
  else {
    const s = fileSize(path.resolve(GEO_DIR, dem.elevation.file));
    if (s !== dem.cols * dem.rows * 4) err(`${dem.elevation.file}: ${s} bytes != cols*rows*4 = ${dem.cols * dem.rows * 4}`);
  }
  for (const [key, b] of Object.entries(demBlocks)) {
    if (!b || typeof b.file !== 'string') {
      err(`demBlocks.${key}: no "file"`);
      continue;
    }
    const per = ENCODING_BYTES[b.encoding];
    if (!per) {
      err(`demBlocks.${key}: encoding "${b.encoding}" not one of ${Object.keys(ENCODING_BYTES).join('|')}`);
      continue;
    }
    if (!leadingClass(b.classification)) err(`demBlocks.${key}: classification "${b.classification}" has no legal class`);
    const s = fileSize(path.resolve(GEO_DIR, b.file));
    if (s !== dem.cols * dem.rows * per) {
      err(`demBlocks.${key}: ${b.file} is ${s} bytes, expected cols*rows*${per} = ${dem.cols * dem.rows * per}`);
    }
  }
}

/* ------------------------------------------------------------------------------------------------------------ */
/* 4. assemble                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------ */
if (errors.length) {
  for (const w of warnings) log.warn(w);
  for (const e of errors) log.error(e);
  log.error(`${errors.length} error(s): manifest.json and dem.json were NOT written.`);
  process.exit(1);
}

if (entries.dem && dem) {
  const blocks = { elevation: dem.elevation };
  for (const k of Object.keys(DEM_BLOCKS)) blocks[k] = demBlocks[k];
  entries.dem = {
    ...entries.dem,
    fieldClassification: Object.fromEntries(Object.entries(blocks).map(([k, b]) => [k, leadingClass(b.classification)])),
    fieldNotes: {
      ...(entries.dem.fieldNotes || {}),
      population: 'ESTIMATED persons per cell, NOT census data (see dem.json population.method)',
      landcover: String(demBlocks.landcover.classification),
    },
    subRasters: Object.fromEntries(Object.entries(blocks).map(([k, b]) => [k, {
      file: b.file, encoding: b.encoding, classification: b.classification, ...(b.unit ? { unit: b.unit } : {}),
    }])),
  };
}

const datasets = {};
for (const id of [...Object.keys(REQUIRED_DATASETS), ...Object.keys(entries).filter((i) => !REQUIRED_DATASETS[i]).sort()]) {
  const e = entries[id];
  if (!e) continue;
  const m = measured[id] || {};
  datasets[id] = {
    file: e.file,
    kind: e.kind,
    classification: e.classification,
    fieldClassification: e.fieldClassification || {},
    source: e.source,
    license: e.license,
    fetchedAt: e.fetchedAt || null,
    featureCount: e.featureCount,
    bbox: e.bbox || null,
    notes: e.notes || '',
    ...Object.fromEntries(Object.entries(e).filter(([k]) => !['file', 'kind', 'classification', 'fieldClassification',
      'source', 'license', 'fetchedAt', 'featureCount', 'bbox', 'notes', 'bytes', 'producedBy'].includes(k))),
    bytes: m.bytes ?? null,
    producedBy: e.producedBy,
  };
}

for (const [id, spec] of Object.entries(UNFRAGMENTED)) {
  if (datasets[id]) continue; // a fragment exists: it wins
  const file = path.resolve(GEO_DIR, spec.file);
  if (fileSize(file) < 0) {
    log.warn(`${id}: ${spec.file} not present — not listed (run ${spec.producedBy})`);
    continue;
  }
  const m = measure(id, { file: spec.file, kind: 'geojson' });
  if (!m) continue;
  const d = spec.describe(m.fc, datasets);
  datasets[id] = {
    file: spec.file, kind: d.kind, classification: d.classification, fieldClassification: d.fieldClassification,
    source: d.source, license: d.license, fetchedAt: d.fetchedAt, featureCount: m.count,
    bbox: m.bbox ? m.bbox.map((v) => Math.round(v * 1e6) / 1e6) : null, notes: d.notes,
    fieldClassificationAll: d.fieldClassificationAll, fieldNotes: d.fieldNotes, generatedAt: d.generatedAt,
    bytes: m.bytes, producedBy: spec.producedBy, describedBy: 'scripts/finalize-data.mjs (no fragment)',
  };
}

const simulationConfig = { ...configs };
const popCfgFile = path.resolve(SIMCFG_DIR, 'population.json');
if (fileSize(popCfgFile) >= 0) {
  const p = readJSON(popCfgFile);
  simulationConfig.population = {
    file: 'simulation_config/population.json', classification: p.classification || 'ESTIMATED',
    targetCoreTotal: p.targetCoreTotal, notes: p.basis || p.notes || '',
    producedBy: 'scripts/build-buildings.mjs / build-population.mjs',
  };
}

const osmIds = Object.entries(datasets).filter(([, d]) => /odbl/i.test(d.license)).map(([id]) => id);
const manifest = {
  version: 1,
  generatedAt: new Date().toISOString(),
  generatedBy: 'scripts/finalize-data.mjs',
  region: {
    name: region.name, center: region.center, ...structuredClone(region.regions), regional: region.regional,
    grid: region.grid,
  },
  attribution: ATTRIBUTION,
  licenses: {
    'ODbL-1.0': { datasets: osmIds, attribution: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
    'AWS-Terrain-Tiles': { datasets: ['dem'], url: 'https://registry.opendata.aws/terrain-tiles/' },
  },
  classificationLegend: {
    REAL: 'measured / mapped real-world data (OpenStreetMap, SRTM-derived DEM)',
    'REAL-derived': 'computed purely from REAL geometry (lengths, areas, centroids, spatial joins)',
    ESTIMATED: 'modelled from real inputs by a documented rule (heights, population, capacities, speeds)',
    SIMULATED: 'produced by a scenario/simulation at run time',
    CONFIGURED: 'chosen configuration values (seeds, curated keys, illustrative capacities)',
  },
  datasets,
  simulationConfig,
  pipeline: {
    fragments,
    order: 'fetch-osm → build-dem → build-geography → (build-roads ‖ build-rasters → build-pois) → '
      + '(build-buildings → build-population ‖ build-emergency-facilities) → finalize-data → verify-data',
  },
};

/* ------------------------------------------------------------------------------------------------------------ */
/* 5. write                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------ */
for (const w of warnings) log.warn(w);
const manifestFile = path.resolve(GEO_DIR, 'manifest.json');

let demChanged = false;
if (dem) {
  const merged = {};
  for (const [k, v] of Object.entries(dem)) if (!Object.hasOwn(DEM_BLOCKS, k)) merged[k] = v;
  for (const k of Object.keys(DEM_BLOCKS)) merged[k] = demBlocks[k];
  demChanged = JSON.stringify(merged) !== JSON.stringify(dem);
  if (!DRY && demChanged) {
    writeJSONAtomic(demFile, merged);
    const back = readJSON(demFile);
    for (const k of Object.keys(dem)) {
      if (Object.hasOwn(DEM_BLOCKS, k)) continue;
      if (JSON.stringify(back[k]) !== JSON.stringify(dem[k])) {
        log.error(`dem.json key "${k}" changed during the merge — this must never happen`);
        process.exit(1);
      }
    }
  }
}
const bytes = DRY ? JSON.stringify(manifest, null, 2).length : writeJSONAtomic(manifestFile, manifest);

const total = Object.values(datasets).reduce((s, d) => s + (d.bytes || 0), 0);
log.info(`${fragments.length} fragments → ${Object.keys(datasets).length} datasets `
  + `(${Object.keys(REQUIRED_DATASETS).length} required present${osmIds.length ? `, ${osmIds.length} under ODbL` : ''})`);
for (const [id, d] of Object.entries(datasets)) {
  log.info(`  ${id.padEnd(21)} ${d.classification.padEnd(10)} ${String(d.featureCount).padStart(7)}  ${d.file}`);
}
log.info(`dem.json: blocks ${Object.keys(DEM_BLOCKS).join('+')} ${demChanged ? 'merged' : 'already up to date'}`
  + `${DRY && demChanged ? ' (dry run: not written)' : ''}`);
log.info(`${DRY ? '(dry run) would write' : 'wrote'} ${rel(manifestFile)} (${(bytes / 1024).toFixed(1)} KiB); `
  + `data package ${(total / 1048576).toFixed(1)} MiB; ${warnings.length} warning(s)`);
