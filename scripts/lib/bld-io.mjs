/**
 * DATA-BUILD-BUILDINGS — file/path helpers shared by scripts/build-buildings.mjs and scripts/build-population.mjs.
 * (Own copy per ARCHITECTURE 5.7b: "duplication beats races" — no imports from other roles' scripts/lib files.)
 *
 * Paths are resolved from this file's location, so the scripts work from any working directory.
 * All writes go through a temp file + rename so a reader never sees a half-written file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** project root (absolute, forward-slash friendly via path.resolve) */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RAW_DIR = path.resolve(ROOT, 'data-raw');
export const PARTS_DIR = path.resolve(RAW_DIR, 'parts');
export const GEO_DIR = path.resolve(ROOT, 'public', 'geographic_data');
export const BUILDINGS_DIR = path.resolve(GEO_DIR, 'buildings');
export const TERRAIN_DIR = path.resolve(GEO_DIR, 'terrain');
export const SIM_CONFIG_DIR = path.resolve(ROOT, 'public', 'simulation_config');
export const REGION_FILE = path.resolve(ROOT, 'config', 'region.json');
export const PART_FILE = path.resolve(PARTS_DIR, 'build-buildings.json');
export const POPULATION_CONFIG_FILE = path.resolve(SIM_CONFIG_DIR, 'population.json');
export const POPULATION_RASTER_FILE = path.resolve(TERRAIN_DIR, 'population_density.bin');
export const BUILDINGS_INDEX_FILE = path.resolve(BUILDINGS_DIR, 'index.json');

/**
 * Read and parse a JSON file.
 * @param {string} file absolute path
 * @returns {any}
 */
export function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * Read a JSON file if it exists, else return `fallback`.
 * @param {string} file
 * @param {any} [fallback=null]
 * @returns {any}
 */
export function readJSONIfExists(file, fallback = null) {
  return fs.existsSync(file) ? readJSON(file) : fallback;
}

/**
 * Atomically write a file (temp + rename), creating the directory.
 * @param {string} file absolute path
 * @param {string|Uint8Array|Buffer} data
 * @returns {number} bytes written
 */
export function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
  return typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
}

/**
 * Write JSON (compact unless `pretty`).
 * @param {string} file
 * @param {any} obj
 * @param {boolean} [pretty=false]
 * @returns {number} bytes written
 */
export function writeJSON(file, obj, pretty = false) {
  return writeFileAtomic(file, pretty ? `${JSON.stringify(obj, null, 2)}\n` : JSON.stringify(obj));
}

/** config/region.json */
export function loadRegion() {
  return readJSON(REGION_FILE);
}

/**
 * The canonical grid from terrain/dem.json (the single authority, ARCHITECTURE 3): row 0 = NORTH, col 0 = WEST.
 * @returns {{west:number,south:number,east:number,north:number,cols:number,rows:number,dLon:number,dLat:number,
 *   cellMeters:number, size:number, cellIndex:(lon:number,lat:number)=>number, lonOf:(c:number)=>number, latOf:(r:number)=>number}}
 */
export function loadGrid() {
  const file = path.resolve(TERRAIN_DIR, 'dem.json');
  if (!fs.existsSync(file)) throw new Error('terrain/dem.json missing — run scripts/build-dem.mjs first');
  const d = readJSON(file);
  const { west, south, east, north } = d.bbox;
  const { cols, rows } = d;
  const dLon = (east - west) / cols;
  const dLat = (north - south) / rows;
  return {
    west, south, east, north, cols, rows, dLon, dLat, cellMeters: d.cellMeters, size: cols * rows,
    /** cell index of a point, -1 outside */
    cellIndex(lon, lat) {
      if (!(lon >= west && lon <= east && lat >= south && lat <= north)) return -1;
      const c = Math.min(cols - 1, Math.floor((lon - west) / dLon));
      const r = Math.min(rows - 1, Math.floor((north - lat) / dLat));
      return r * cols + c;
    },
    /** lon of a column centre */
    lonOf(c) { return west + (c + 0.5) * dLon; },
    /** lat of a row centre (row 0 = north) */
    latOf(r) { return north - (r + 0.5) * dLat; },
  };
}

/**
 * Tiny logger with elapsed seconds.
 * @param {string} name
 */
export function logger(name) {
  const t0 = Date.now();
  const fmt = () => `[${name} +${((Date.now() - t0) / 1000).toFixed(1)}s]`;
  return {
    info: (...a) => console.log(fmt(), ...a),
    warn: (...a) => console.warn(fmt(), 'WARN', ...a),
  };
}

/**
 * Round to `d` decimals (returns a Number).
 * @param {number} v
 * @param {number} d
 */
export function roundN(v, d) {
  const k = 10 ** d;
  return Math.round(v * k) / k;
}
