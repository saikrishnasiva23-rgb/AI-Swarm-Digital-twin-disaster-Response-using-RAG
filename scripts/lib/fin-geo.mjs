/**
 * scripts/lib/fin-geo.mjs — small, dependency-free helpers for the DATA-FINALIZE role
 * (scripts/finalize-data.mjs, scripts/verify-data.mjs, scripts/preview-map.mjs, scripts/run-all.mjs).
 *
 * Kept deliberately independent of the other roles' helpers (ARCHITECTURE 5.7b: "duplication beats races"):
 * the validator must not trust the code that produced the data it validates.
 *
 * Conventions: geometry is WGS84 [lon, lat] (degrees); metric math uses an equirectangular approximation about
 * the local latitude (error < 0.1 % over the 35 km simulation region) or haversine for lengths; rasters are
 * row-major with row 0 = NORTH (ARCHITECTURE 3).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Project root (forward slashes are fine on Windows for every fs call below). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const GEO_DIR = path.resolve(ROOT, 'public', 'geographic_data');
export const SIMCFG_DIR = path.resolve(ROOT, 'public', 'simulation_config');
export const PARTS_DIR = path.resolve(ROOT, 'data-raw', 'parts');
export const PREVIEW_DIR = path.resolve(ROOT, 'data-raw', 'preview');

/** Mean Earth radius (m) used by haversine. */
export const EARTH_R = 6371008.8;
/** Metres per degree of latitude / of longitude at the equator, as in the ARCHITECTURE 3 grid formula. */
export const M_PER_DEG_LAT = 110574;
export const M_PER_DEG_LON_EQ = 111320;

/** The four legal classifications (ARCHITECTURE 7). */
export const CLASSES = Object.freeze(['REAL', 'ESTIMATED', 'SIMULATED', 'CONFIGURED']);

/**
 * Read + parse a JSON file; the error message names the file.
 * @param {string} file absolute path
 * @returns {*}
 */
export function readJSON(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new Error(`cannot read ${rel(file)}: ${e.code || e.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${rel(file)} is not valid JSON: ${e.message}`);
  }
}

/**
 * Write JSON atomically (temp file + rename) so readers never see a half-written file.
 * @param {string} file absolute path
 * @param {*} value
 * @param {number} [indent=2]
 * @returns {number} bytes written
 */
export function writeJSONAtomic(file, value, indent = 2) {
  const text = JSON.stringify(value, null, indent) + '\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
  return Buffer.byteLength(text);
}

/** Write a binary buffer atomically. */
export function writeFileAtomic(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}

/** Path relative to the project root with forward slashes (for messages). */
export function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

/** Size of a file in bytes, or -1 if it does not exist. */
export function fileSize(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return -1;
  }
}

/** config/region.json */
export function loadRegion() {
  return readJSON(path.resolve(ROOT, 'config', 'region.json'));
}

/** True for an ISO-8601 date-time string that Date can parse. */
export function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !Number.isNaN(Date.parse(s));
}

/**
 * Canonical grid size of ARCHITECTURE 3 (the DEM builder and Grid.fromBBox use exactly this formula).
 * @param {{west:number,south:number,east:number,north:number}} b
 * @param {number} cellMeters
 */
export function canonicalGrid(b, cellMeters) {
  const phi = ((b.south + b.north) / 2) * (Math.PI / 180);
  const cols = Math.round(((b.east - b.west) * M_PER_DEG_LON_EQ * Math.cos(phi)) / cellMeters);
  const rows = Math.round(((b.north - b.south) * M_PER_DEG_LAT) / cellMeters);
  return { cols, rows, dLon: (b.east - b.west) / cols, dLat: (b.north - b.south) / rows };
}

/** Haversine distance in metres. */
export function haversine(lon1, lat1, lon2, lat2) {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Haversine length of a [lon,lat] polyline in metres. */
export function lineLength(coords) {
  let s = 0;
  for (let i = 1; i < coords.length; i++) s += haversine(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  return s;
}

/**
 * Signed planar area of a ring in degree² (shoelace; > 0 = counter-clockwise in lon/lat axes).
 * @param {number[][]} ring
 */
export function signedAreaDeg(ring) {
  let s = 0;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) s += (ring[j][0] * ring[i][1]) - (ring[i][0] * ring[j][1]);
  return s / 2;
}

/** Planar area of a ring in m² (equirectangular about the ring's mean latitude). */
export function ringAreaM2(ring) {
  let lat = 0;
  for (const p of ring) lat += p[1];
  lat /= ring.length || 1;
  const kx = M_PER_DEG_LON_EQ * Math.cos((lat * Math.PI) / 180);
  return Math.abs(signedAreaDeg(ring)) * kx * M_PER_DEG_LAT;
}

/** Even-odd point-in-ring test. */
export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Point in a GeoJSON Polygon coordinate array (outer ring minus holes). */
export function pointInPolygon(x, y, rings) {
  if (!rings.length || !pointInRing(x, y, rings[0])) return false;
  for (let k = 1; k < rings.length; k++) if (pointInRing(x, y, rings[k])) return false;
  return true;
}

/** Point in a Polygon / MultiPolygon geometry. */
export function pointInGeometry(x, y, geom) {
  if (!geom) return false;
  if (geom.type === 'Polygon') return pointInPolygon(x, y, geom.coordinates);
  if (geom.type === 'MultiPolygon') return geom.coordinates.some((p) => pointInPolygon(x, y, p));
  return false;
}

/** Polygons (arrays of rings) of a Polygon/MultiPolygon geometry; [] for anything else. */
export function polygonsOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

/** Line coordinate arrays of a LineString/MultiLineString (or polygon rings) geometry. */
export function linesOf(geom) {
  if (!geom) return [];
  if (geom.type === 'LineString') return [geom.coordinates];
  if (geom.type === 'MultiLineString') return geom.coordinates;
  if (geom.type === 'Polygon') return geom.coordinates;
  if (geom.type === 'MultiPolygon') return geom.coordinates.flat();
  return [];
}

/** Visit every [lon,lat] position of a geometry. */
export function eachPosition(geom, cb) {
  if (!geom) return;
  const walk = (c, depth) => {
    if (depth === 0) cb(c);
    else for (const x of c) walk(x, depth - 1);
  };
  const depth = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 }[geom.type];
  if (depth === undefined) {
    if (geom.type === 'GeometryCollection') for (const g of geom.geometries || []) eachPosition(g, cb);
    return;
  }
  walk(geom.coordinates, depth);
}

/** Bounding box [w,s,e,n] of a geometry (or null if it has no positions). */
export function geomBBox(geom) {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  eachPosition(geom, (p) => {
    if (p[0] < w) w = p[0];
    if (p[0] > e) e = p[0];
    if (p[1] < s) s = p[1];
    if (p[1] > n) n = p[1];
  });
  return w === Infinity ? null : [w, s, e, n];
}

/** Grow bbox `a` ([w,s,e,n] or null) by bbox `b`. */
export function unionBBox(a, b) {
  if (!b) return a;
  if (!a) return b.slice();
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Read a little-endian Float32 raster file into a Float32Array (endianness-safe). */
export function readFloat32LE(file) {
  const buf = fs.readFileSync(file);
  const n = buf.length >> 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf.readFloatLE(i * 4);
  return out;
}

/** Read a uint8 raster file. */
export function readUint8(file) {
  const buf = fs.readFileSync(file);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Grid accessor built from terrain/dem.json (the runtime grid authority, ARCHITECTURE 3).
 * @param {object} dem parsed dem.json
 */
export function gridFromDem(dem) {
  const { cols, rows } = dem;
  const { west, south, east, north } = dem.bbox;
  const dLon = (east - west) / cols;
  const dLat = (north - south) / rows;
  return {
    cols, rows, west, south, east, north, dLon, dLat,
    /** cell index of a point (-1 outside) */
    cellIndex(lon, lat) {
      const c = Math.floor((lon - west) / dLon);
      const r = Math.floor((north - lat) / dLat);
      if (c < 0 || r < 0 || c >= cols || r >= rows) return -1;
      return r * cols + c;
    },
    lonOf(col) { return west + (col + 0.5) * dLon; },
    latOf(row) { return north - (row + 0.5) * dLat; },
  };
}

/**
 * Tiny levelled logger: `log.info()` is silenced by `quiet`, warnings/errors always print.
 * @param {string} tag
 * @param {{quiet?:boolean}} [opts]
 */
export function logger(tag, { quiet = false } = {}) {
  return {
    info: (...a) => { if (!quiet) console.log(`[${tag}]`, ...a); },
    warn: (...a) => console.warn(`[${tag}] WARN`, ...a),
    error: (...a) => console.error(`[${tag}] ERROR`, ...a),
  };
}

/** Leading classification token of a classification string ("REAL-derived" → REAL, "REAL|ESTIMATED" → REAL). */
export function leadingClass(s) {
  if (typeof s !== 'string') return null;
  const m = /^\s*(REAL|ESTIMATED|SIMULATED|CONFIGURED)\b/i.exec(s);
  return m ? m[1].toUpperCase() : null;
}

/** Every classification token mentioned in a classification string. */
export function classTokens(s) {
  if (typeof s !== 'string') return [];
  return (s.match(/REAL-derived|REAL|ESTIMATED|SIMULATED|CONFIGURED/g) || []);
}
