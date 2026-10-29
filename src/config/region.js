/**
 * Region configuration (FOUNDATION) - the single JS entry point to `config/region.json`.
 *
 * JSON import: `import ... with { type: 'json' }` is used because it works unchanged in all three
 * runtimes this project uses (verified): Vite dev/build (the attribute is stripped and the JSON plugin
 * applies), vitest on Node 22, and plain Node 22 (scripts). No fs access, no DOM.
 *
 * The object is deep-frozen: it is shared constants, never mutate it.
 *
 * All bboxes handed out here are `{west,south,east,north}` objects (the region.json shape). Use
 * {@link bboxToArray} to get the `[w,s,e,n]` form used by geom helpers and the data contract.
 */
import regionJson from '../../config/region.json' with { type: 'json' };

/**
 * @param {*} o
 * @returns {*} the same object, recursively frozen
 */
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

/**
 * The full region configuration (config/region.json).
 * @type {{name:string, center:{lon:number,lat:number}, regions:{sim:object, core:object, buildingsExtra:object[]},
 *   grid:{cellMeters:number}, terrain:object, roads:object, buildings:{chunkDeg:number}, overpass:object, basemaps:object}}
 */
export const region = deepFreeze(regionJson);

/** Study centre longitude (deg). */
export const CENTER_LON = region.center.lon;
/** Study centre latitude (deg). */
export const CENTER_LAT = region.center.lat;
/** Study centre as `[lon, lat]`. */
export const CENTER = Object.freeze([CENTER_LON, CENTER_LAT]);

/** Canonical simulation/DEM grid bbox `{west,south,east,north}`. */
export const SIM_BBOX = region.regions.sim;
/** Dense urban core bbox `{west,south,east,north}`. */
export const CORE_BBOX = region.regions.core;
/** Extra building areas outside the core (array of `{name,west,south,east,north}`). */
export const BUILDINGS_EXTRA = region.regions.buildingsExtra;
/** Nominal simulation grid cell size in metres (region.json grid.cellMeters). */
export const CELL_METERS = region.grid.cellMeters;
/** Default terrain vertical exaggeration (visual only). */
export const DEFAULT_EXAGGERATION = region.terrain.defaultExaggeration;
/** Building chunk size in degrees. */
export const BUILDING_CHUNK_DEG = region.buildings.chunkDeg;

/**
 * Convert a `{west,south,east,north}` bbox to `[w,s,e,n]`.
 * @param {{west:number,south:number,east:number,north:number}|number[]} b
 * @returns {number[]}
 */
export function bboxToArray(b) {
  if (Array.isArray(b)) return b.slice(0, 4);
  return [b.west, b.south, b.east, b.north];
}

/**
 * Convert `[w,s,e,n]` to `{west,south,east,north}`.
 * @param {number[]|{west:number,south:number,east:number,north:number}} a
 * @returns {{west:number,south:number,east:number,north:number}}
 */
export function bboxToObject(a) {
  if (!Array.isArray(a)) return { west: a.west, south: a.south, east: a.east, north: a.north };
  return { west: a[0], south: a[1], east: a[2], north: a[3] };
}

/**
 * Whether a lon/lat lies inside a `{west,south,east,north}` bbox (inclusive).
 * @param {{west:number,south:number,east:number,north:number}} b
 * @param {number} lon
 * @param {number} lat
 * @returns {boolean}
 */
export function bboxContains(b, lon, lat) {
  return lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
}

export default region;
