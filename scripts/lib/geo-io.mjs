/**
 * DATA-BUILD-GEO — file IO helpers shared by build-roads / build-geography / build-rasters (Node only).
 *
 * Reads ONLY `config/region.json`, `data-raw/fetch-manifest.json`, `data-raw/overpass/**` and
 * `public/geographic_data/**`; writes only the outputs owned by the GEO role and the metadata fragments in
 * `data-raw/parts/<script>.json` (ARCHITECTURE 5.7b — never the manifest itself).
 *
 * Raw Overpass format (see fetch-manifest.json rawFormatNote): ways carry nodes[] + geometry[] (+ bounds),
 * relations carry members[] with per-member geometry; clipped datasets have `null` geometry entries outside the
 * clip box. Elements crossing tile borders are repeated across tile files -> DEDUPE by type+id.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Project root (absolute). */
export const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
/** Join path segments under the project root. */
export const P = (...segs) => path.join(ROOT, ...segs);
export const OUT_DIR = P('public', 'geographic_data');
export const RAW_DIR = P('data-raw', 'overpass');
export const PARTS_DIR = P('data-raw', 'parts');

export const OSM_SOURCE = 'OpenStreetMap via Overpass API';
export const OSM_LICENSE = 'ODbL 1.0 (© OpenStreetMap contributors)';

/** @param {string} file */
export function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** config/region.json */
export function loadRegion() {
  return readJSON(P('config', 'region.json'));
}

/** data-raw/fetch-manifest.json */
export function loadFetchManifest() {
  return readJSON(P('data-raw', 'fetch-manifest.json'));
}

/**
 * Load and dedupe (type+id) every cached Overpass tile `data-raw/overpass/<prefix>__*.json`.
 * Elements are returned sorted by type then numeric id (deterministic output order).
 * @param {string} prefix dataset name, e.g. 'roads_core'
 * @returns {{elements:object[], files:string[]}}
 */
export function loadOverpass(prefix) {
  const files = fs.readdirSync(RAW_DIR)
    .filter((f) => f.startsWith(prefix + '__') && f.endsWith('.json'))
    .sort();
  if (!files.length) throw new Error(`no raw Overpass files for "${prefix}" in ${RAW_DIR} (run scripts/fetch-osm.mjs)`);
  const byKey = new Map();
  for (const f of files) {
    const j = readJSON(path.join(RAW_DIR, f));
    for (const e of j.elements || []) byKey.set(e.type + e.id, e);
  }
  const order = { node: 0, way: 1, relation: 2 };
  const elements = [...byKey.values()].sort((a, b) => (order[a.type] - order[b.type]) || (a.id - b.id));
  return { elements, files };
}

/**
 * Fetch provenance of one raw dataset from fetch-manifest.json.
 * @returns {{fetchedAt:string|null, osmBase:string|null, files:string[]}}
 */
export function fetchInfo(manifest, datasetId) {
  const d = manifest.datasets && manifest.datasets[datasetId];
  let fetchedAt = null;
  if (d && Array.isArray(d.tiles)) {
    for (const t of d.tiles) if (t.fetchedAt && (!fetchedAt || t.fetchedAt > fetchedAt)) fetchedAt = t.fetchedAt;
  }
  return { fetchedAt: fetchedAt || manifest.generatedAt || null, osmBase: manifest.osmBaseTimestamp || null, files: d ? d.files : [] };
}

/** Latest fetchedAt over several raw datasets. */
export function latestFetch(manifest, ids) {
  let best = null;
  for (const id of ids) {
    const f = fetchInfo(manifest, id).fetchedAt;
    if (f && (!best || f > best)) best = f;
  }
  return best;
}

/** Round to 6 decimals (GeoJSON coordinate contract, ~0.1 m). */
export const round6 = (v) => Math.round(v * 1e6) / 1e6;
/** Round to n decimals. */
export const roundN = (v, n) => {
  const k = 10 ** n;
  return Math.round(v * k) / k;
};

/** Round every coordinate of a GeoJSON geometry to 6 decimals (returns a new geometry). */
export function roundGeometry(geom) {
  const r = (c) => (typeof c[0] === 'number' ? [round6(c[0]), round6(c[1])] : c.map(r));
  return { type: geom.type, coordinates: r(geom.coordinates) };
}

/**
 * Write a FeatureCollection (one feature per line: compact but diff/grep friendly).
 * @param {string} file absolute path
 * @param {object[]} features GeoJSON features (coordinates already rounded)
 * @param {object} [extra] extra top-level members (e.g. {name})
 * @returns {number} bytes written
 */
export function writeFeatureCollection(file, features, extra = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const head = JSON.stringify({ type: 'FeatureCollection', ...extra }).slice(0, -1);
  const body = features.map((f) => JSON.stringify(f)).join(',\n');
  const text = `${head},"features":[\n${body}\n]}\n`;
  fs.writeFileSync(file, text);
  return Buffer.byteLength(text);
}

/** Write JSON compactly. @returns {number} bytes */
export function writeJSON(file, obj, pretty = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = JSON.stringify(obj, null, pretty ? 1 : 0) + '\n';
  fs.writeFileSync(file, text);
  return Buffer.byteLength(text);
}

/**
 * Write a metadata fragment `data-raw/parts/<script>.json` (merged into manifest.json by finalize-data.mjs).
 * @param {string} scriptName e.g. 'build-roads'
 * @param {object} fragment {datasets:{…}, demBlocks?:{…}, …}
 */
export function writePart(scriptName, fragment) {
  const file = path.join(PARTS_DIR, `${scriptName}.json`);
  writeJSON(file, { generatedAt: new Date().toISOString(), script: `scripts/${scriptName}.mjs`, ...fragment }, true);
  return file;
}

/**
 * Load the canonical DEM grid + elevation (read-only for this role; dem.json is the grid authority).
 * @returns {{meta:object, grid:{west:number,south:number,east:number,north:number,cols:number,rows:number,dLon:number,dLat:number,size:number,cellMeters:number}, elev:Float32Array}}
 */
export function loadDem() {
  const meta = readJSON(path.join(OUT_DIR, 'terrain', 'dem.json'));
  const buf = fs.readFileSync(path.join(OUT_DIR, 'terrain', 'dem.bin'));
  const { cols, rows } = meta;
  if (buf.length !== cols * rows * 4) throw new Error(`dem.bin size ${buf.length} != ${cols}x${rows}x4`);
  const elev = new Float32Array(cols * rows);
  for (let i = 0; i < elev.length; i++) elev[i] = buf.readFloatLE(i * 4);
  const grid = {
    west: meta.bbox.west, south: meta.bbox.south, east: meta.bbox.east, north: meta.bbox.north,
    cols, rows, dLon: meta.dLon, dLat: meta.dLat, size: cols * rows, cellMeters: meta.cellMeters,
  };
  return { meta, grid, elev };
}

/** Simple timestamped logger (keeps console output short). */
export function logger(tag) {
  const t0 = Date.now();
  return (...a) => console.log(`[${tag} ${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
}
