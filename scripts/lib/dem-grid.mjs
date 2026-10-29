/**
 * dem-grid.mjs — canonical simulation grid + slippy-map (Web Mercator) tile maths for the DEM builder.
 *
 * Owner: DATA-DEM.  Pure functions, no I/O except `loadRegion()`.
 *
 * Canonical grid (docs/ARCHITECTURE.md §3), EXACT formula (the runtime `Grid.fromBBox` uses the same one):
 *   φc   = (south + north) / 2
 *   cols = round((east − west) · 111320 · cos(φc) / cellMeters)
 *   rows = round((north − south) · 110574 / cellMeters)
 *   dLon = (east − west) / cols,   dLat = (north − south) / rows
 * Row 0 is the NORTH row, col 0 is the WEST column, idx = row*cols + col.
 *
 * Web Mercator "global pixel" space at zoom z: X = (lon+180)/360 · 256·2^z,
 *   Y = (1 − asinh(tan φ)/π)/2 · 256·2^z  (Y grows southwards, like image rows).
 * Terrarium tile (x,y) covers global pixels [x·256,(x+1)·256) × [y·256,(y+1)·256).
 * Both X(lon) and Y(lat) are separable, so a lon/lat-aligned grid cell maps to an axis-aligned
 * rectangle in pixel space, which is what makes exact area-averaging cheap (see dem-resample.mjs).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TILE_SIZE = 256;
const DEG = Math.PI / 180;

/** Absolute project root (this file lives in <root>/scripts/lib). */
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Reads and parses config/region.json. */
export function loadRegion() {
  const p = path.resolve(PROJECT_ROOT, 'config/region.json');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/**
 * Canonical grid description from a bbox and a cell size (ARCHITECTURE §3 formula).
 * @param {{west:number,south:number,east:number,north:number}} bbox
 * @param {number} cellMeters
 * @returns {{west:number,south:number,east:number,north:number,cols:number,rows:number,dLon:number,dLat:number,cellMeters:number}}
 */
export function canonicalGrid(bbox, cellMeters) {
  const { west, south, east, north } = bbox;
  const phiC = (south + north) / 2;
  const cols = Math.round(((east - west) * 111320 * Math.cos(phiC * DEG)) / cellMeters);
  const rows = Math.round(((north - south) * 110574) / cellMeters);
  if (!(cols > 0 && rows > 0)) throw new Error(`canonicalGrid: bad size ${cols}x${rows}`);
  return { west, south, east, north, cols, rows, dLon: (east - west) / cols, dLat: (north - south) / rows, cellMeters };
}

/** Global pixel X for a longitude at zoom z. */
export function lonToPixelX(lon, z) {
  return ((lon + 180) / 360) * TILE_SIZE * 2 ** z;
}

/** Global pixel Y for a latitude at zoom z (Web Mercator, y grows southwards). */
export function latToPixelY(lat, z) {
  const phi = lat * DEG;
  return ((1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2) * TILE_SIZE * 2 ** z;
}

/** Inverse of lonToPixelX. */
export function pixelXToLon(X, z) {
  return (X / (TILE_SIZE * 2 ** z)) * 360 - 180;
}

/** Inverse of latToPixelY. */
export function pixelYToLat(Y, z) {
  const n = Math.PI - (2 * Math.PI * Y) / (TILE_SIZE * 2 ** z);
  return Math.atan(Math.sinh(n)) / DEG;
}

/**
 * Tile range (inclusive) covering a bbox at zoom z, optionally padded by `margin` tiles on every side.
 * @returns {{z:number,xMin:number,xMax:number,yMin:number,yMax:number,nx:number,ny:number,count:number}}
 */
export function tileRange(bbox, z, margin = 0) {
  const n = 2 ** z;
  const xMin = Math.floor(lonToPixelX(bbox.west, z) / TILE_SIZE) - margin;
  const xMax = Math.floor(lonToPixelX(bbox.east, z) / TILE_SIZE) + margin;
  const yMin = Math.floor(latToPixelY(bbox.north, z) / TILE_SIZE) - margin;
  const yMax = Math.floor(latToPixelY(bbox.south, z) / TILE_SIZE) + margin;
  if (xMin < 0 || yMin < 0 || xMax >= n || yMax >= n) throw new Error('tileRange: outside the world');
  const nx = xMax - xMin + 1;
  const ny = yMax - yMin + 1;
  return { z, xMin, xMax, yMin, yMax, nx, ny, count: nx * ny };
}

/** Fills the `{z}/{x}/{y}` placeholders of a tile URL template. */
export function tileUrl(template, z, x, y) {
  return template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}

/**
 * Approximate ground size of one source pixel (metres) at latitude `lat`, zoom z.
 * Used only for reporting (e.g. "≈9.3 m/pixel").
 */
export function pixelMeters(lat, z) {
  return (40075016.686 * Math.cos(lat * DEG)) / (TILE_SIZE * 2 ** z);
}
