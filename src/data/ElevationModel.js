/**
 * ElevationModel (FOUNDATION) - the REAL terrain of the study region on the canonical Grid.
 *
 *   const elev = await ElevationModel.load(dataManager, { exaggeration: 2 });
 *   elev.elevation(lon, lat)       real metres above mean sea level, bilinear (NaN outside the grid)
 *   elev.groundHeight(lon, lat)    elevation * exaggeration - for RENDER PLACEMENT ONLY (never for analysis)
 *   elev.isSea / isLand / isInlandWater (lon, lat)   surface mask at the containing cell
 *   elev.slopeDeg() / aspectDeg()  lazily computed Float32Array on the grid (Horn 1981)
 *   elev.distanceToSeaM()          lazily computed Float32Array: Euclidean distance (m) to the nearest sea cell
 *
 * Data (ARCHITECTURE 5.7): `terrain/dem.json` (grid + block descriptors) plus `dem.bin` (float32 LE, metres,
 * REAL, SRTM-derived: about +/-10-16 m absolute vertical accuracy, includes canopy/building bias; offshore
 * values are coarse bathymetry), `surface_mask.bin` (uint8: 0 land, 1 sea, 2 inland water, REAL),
 * `landcover.bin` (uint8, REAL from OSM landuse/natural, 0 where unmapped) and, when present,
 * `population_density.bin` (float32 persons/cell, ESTIMATED - exposed as `population`, null otherwise).
 *
 * Graceful degradation (each logged as a warning, never thrown): missing `surface_mask.bin` -> the mask is
 * DERIVED as sea where elevation <= 0 (coarse, flagged `surfaceDerived=true`); missing `landcover.bin` ->
 * all zeros (`landcoverMissing=true`); missing population raster -> `population=null`. noData elevation cells
 * (`-9999`) are replaced by the nearest valid value (count kept in `noDataFilled`). A missing/short
 * `dem.bin` or `dem.json` is fatal (throws): there is no honest substitute for the terrain.
 *
 * Definitions: slope is the Horn 3x3 gradient magnitude in degrees using the grid's metric cell sizes (edge
 * cells replicate their neighbours); aspect is the compass azimuth the slope FACES (downslope direction),
 * degrees clockwise from north in [0,360), -1 on perfectly flat cells. Distances use an exact anisotropic
 * Euclidean distance transform (Felzenszwalb & Huttenlocher 2012) between cell centres: a land cell next
 * to the sea is one cell (~40 m) away, sea cells are 0; Infinity when the grid has no sea.
 *
 * Offshore: `groundHeight` clamps elevations below `-offshoreFloorM` (default 30 m) so the visual sea floor
 * never plunges far under the water surface; analysis methods are never clamped.
 *
 * No DOM, no Cesium.
 */
import { Grid } from '../geo/Grid.js';
import { log } from '../core/log.js';
import { DEFAULT_EXAGGERATION } from '../config/region.js';
import { SurfaceType } from '../config/enums.js';

/** Default visual clamp (metres below sea level) used by `groundHeight`. */
export const OFFSHORE_FLOOR_M = 30;

const HOST_LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const FAR = 1e20; // "infinite" squared distance for the EDT (finite to avoid inf - inf)

/**
 * Decode a little-endian float32 buffer into a Float32Array (copying only on big-endian hosts).
 * @param {ArrayBuffer} buf
 * @returns {Float32Array}
 */
function readFloat32LE(buf) {
  if (HOST_LE) return new Float32Array(buf);
  const dv = new DataView(buf);
  const out = new Float32Array(buf.byteLength / 4);
  for (let i = 0; i < out.length; i++) out[i] = dv.getFloat32(i * 4, true);
  return out;
}

/**
 * Replace noData cells by the nearest valid elevation (multi-source BFS, 8-neighbourhood).
 * @param {Float32Array} elev modified in place
 * @param {Grid} grid
 * @param {number} noData
 * @returns {number} number of cells filled (throws when no valid cell exists)
 */
function fillNoData(elev, grid, noData) {
  const { cols, rows, size } = grid;
  const bad = new Uint8Array(size);
  let nBad = 0;
  for (let i = 0; i < size; i++) {
    const v = elev[i];
    if (v === noData || v !== v) {
      bad[i] = 1;
      nBad++;
    }
  }
  if (nBad === 0) return 0;
  if (nBad === size) throw new Error('ElevationModel: DEM contains no valid elevation values');
  const queue = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < size; i++) if (!bad[i]) queue[qt++] = i;
  while (qh < qt) {
    const i = queue[qh++];
    const c = i % cols;
    const r = (i / cols) | 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const cc = c + dc;
        const rr = r + dr;
        if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) continue;
        const j = rr * cols + cc;
        if (!bad[j]) continue;
        bad[j] = 0;
        elev[j] = elev[i];
        queue[qt++] = j;
      }
    }
  }
  return nBad;
}

/**
 * 1-D squared Euclidean distance transform lower envelope (Felzenszwalb & Huttenlocher), with sample
 * spacing `scale`: d[q] = min_p ((q-p)*scale)^2 + f[p].
 * @param {Float64Array} f input (length n)
 * @param {Float64Array} d output (length n)
 * @param {number} n
 * @param {number} a scale^2
 * @param {Int32Array} v scratch (n)
 * @param {Float64Array} z scratch (n+1)
 */
function edt1d(f, d, n, a, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      const p = v[k];
      s = (f[q] + a * q * q - (f[p] + a * p * p)) / (2 * a * (q - p));
      if (s <= z[k]) k--; // z[0] is -Infinity so k never drops below 0
      else break;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const p = v[k];
    d[q] = a * (q - p) * (q - p) + f[p];
  }
}

/**
 * Euclidean distance (metres) from every cell centre to the nearest cell where `target[i]` is non-zero.
 * @param {Grid} grid
 * @param {(i:number)=>boolean} isTarget
 * @returns {Float32Array} 0 on targets, Infinity when there is no target at all
 */
function distanceTransform(grid, isTarget) {
  const { cols, rows, size } = grid;
  const g = new Float64Array(size);
  let any = false;
  for (let i = 0; i < size; i++) {
    if (isTarget(i)) {
      g[i] = 0;
      any = true;
    } else g[i] = FAR;
  }
  const out = new Float32Array(size);
  if (!any) {
    out.fill(Infinity);
    return out;
  }
  const m = Math.max(cols, rows);
  const v = new Int32Array(m);
  const z = new Float64Array(m + 1);
  const f = new Float64Array(m);
  const d = new Float64Array(m);
  const tmp = new Float64Array(size);
  const ay = grid.cellMy * grid.cellMy;
  const ax = grid.cellMx * grid.cellMx;
  for (let c = 0; c < cols; c++) { // vertical pass
    for (let r = 0; r < rows; r++) f[r] = g[r * cols + c];
    edt1d(f, d, rows, ay, v, z);
    for (let r = 0; r < rows; r++) tmp[r * cols + c] = d[r];
  }
  for (let r = 0; r < rows; r++) { // horizontal pass
    const base = r * cols;
    for (let c = 0; c < cols; c++) f[c] = tmp[base + c];
    edt1d(f, d, cols, ax, v, z);
    for (let c = 0; c < cols; c++) out[base + c] = d[c] >= 1e19 ? Infinity : Math.sqrt(d[c]);
  }
  return out;
}

/** REAL terrain on the canonical Grid: elevation, surface mask, land cover, slope/aspect, distance to sea. */
export class ElevationModel {
  /**
   * Build from already-decoded arrays (tests, synthetic terrain, alternative DEM providers).
   * @param {{grid:Grid, elev:Float32Array, surface?:Uint8Array|null, landcover?:Uint8Array|null,
   *   population?:Float32Array|null, meta?:object|null, exaggeration?:number, offshoreFloorM?:number}} spec
   *   when `surface` is omitted it is derived (sea where elevation <= 0) and `surfaceDerived` is set
   */
  constructor({ grid, elev, surface = null, landcover = null, population = null, meta = null,
    exaggeration = DEFAULT_EXAGGERATION, offshoreFloorM = OFFSHORE_FLOOR_M }) {
    if (!grid || elev.length !== grid.size) throw new Error('ElevationModel: elev length must equal grid.size');
    /** canonical grid */
    this.grid = grid;
    /** real elevation, metres, Float32Array(grid.size) */
    this.elev = elev;
    /** whether the surface mask was derived from elevation instead of read from surface_mask.bin */
    this.surfaceDerived = false;
    if (!surface) {
      surface = new Uint8Array(grid.size);
      for (let i = 0; i < grid.size; i++) surface[i] = elev[i] <= 0 ? SurfaceType.SEA : SurfaceType.LAND;
      this.surfaceDerived = true;
    }
    /** 0 land, 1 sea, 2 inland water */
    this.surface = surface;
    /** whether landcover.bin was missing (all zeros) */
    this.landcoverMissing = !landcover;
    /** land-cover codes (see LandCover enum) */
    this.landcover = landcover || new Uint8Array(grid.size);
    /** ESTIMATED persons per cell, or null when the population raster is not available */
    this.population = population;
    /** dem.json contents (or null) */
    this.meta = meta;
    /** visual vertical exaggeration (render only) */
    this.exaggeration = exaggeration;
    /** visual sea-floor clamp, metres */
    this.offshoreFloorM = offshoreFloorM;
    /** number of noData cells that were filled at load time */
    this.noDataFilled = 0;
    /** @private */ this._slope = null;
    /** @private */ this._aspect = null;
    /** @private */ this._distSea = null;
    /** @private */ this._distWater = null;
  }

  /**
   * Load the terrain package through the DataManager.
   * @param {import('./DataManager.js').DataManager} dm
   * @param {{exaggeration?:number}} [opts] visual exaggeration (default from region.json)
   * @returns {Promise<ElevationModel>}
   */
  static async load(dm, { exaggeration = DEFAULT_EXAGGERATION } = {}) {
    const demKey = dm.hasDataset('dem') ? 'dem' : 'terrain/dem.json';
    const meta = await dm.getJSON(demKey);
    const grid = Grid.fromMeta(meta);
    const eb = meta.elevation || {};
    const elevPath = eb.file || 'terrain/dem.bin';
    const buf = await dm.getBinary(elevPath);
    if (buf.byteLength !== grid.size * 4) {
      throw new Error(`ElevationModel: ${elevPath} is ${buf.byteLength} bytes, expected ${grid.size * 4} (${grid.cols}x${grid.rows} float32)`);
    }
    const elev = readFloat32LE(buf);
    const noData = eb.noData === undefined ? -9999 : eb.noData;
    const filled = fillNoData(elev, grid, noData);
    if (filled) log.warn('ElevationModel', `${filled} noData elevation cells replaced by nearest valid value`);

    const optional = async (key, defaultPath, bytesPerCell) => {
      const path = (meta[key] && meta[key].file) || defaultPath;
      try {
        const b = await dm.getBinary(path);
        if (b.byteLength !== grid.size * bytesPerCell) {
          log.warn('ElevationModel', `${path} has ${b.byteLength} bytes, expected ${grid.size * bytesPerCell}; ignoring it`);
          return null;
        }
        return b;
      } catch (e) {
        log.warn('ElevationModel', `optional raster ${path} unavailable (${e.message})`);
        return null;
      }
    };
    const [sb, lb, pb] = await Promise.all([
      optional('surface', 'terrain/surface_mask.bin', 1),
      optional('landcover', 'terrain/landcover.bin', 1),
      optional('population', 'terrain/population_density.bin', 4),
    ]);
    const model = new ElevationModel({
      grid,
      elev,
      surface: sb ? new Uint8Array(sb) : null,
      landcover: lb ? new Uint8Array(lb) : null,
      population: pb ? readFloat32LE(pb) : null,
      meta,
      exaggeration,
    });
    model.noDataFilled = filled;
    if (model.surfaceDerived) log.warn('ElevationModel', 'surface_mask.bin missing: sea mask DERIVED from elevation <= 0 (coarse)');
    if (model.landcoverMissing) log.warn('ElevationModel', 'landcover.bin missing: land cover treated as unmapped everywhere');
    return model;
  }

  /**
   * Real elevation in metres above mean sea level (bilinear between cell centres).
   * @param {number} lon
   * @param {number} lat
   * @returns {number} NaN outside the grid
   */
  elevation(lon, lat) {
    if (!this.grid.inBounds(lon, lat)) return NaN;
    return this.grid.sample(this.elev, lon, lat);
  }

  /**
   * Elevation of a grid cell (metres).
   * @param {number} i cell index
   * @returns {number}
   */
  elevationAt(i) {
    return this.elev[i];
  }

  /**
   * Height for RENDERING: `max(elevation, -offshoreFloorM) * exaggeration`; 0 outside the DEM domain.
   * Visual only - never use for hazard analysis (use `elevation`).
   * @param {number} lon
   * @param {number} lat
   * @returns {number}
   */
  groundHeight(lon, lat) {
    let e = this.elevation(lon, lat);
    if (e !== e) return 0;
    if (e < -this.offshoreFloorM) e = -this.offshoreFloorM;
    return e * this.exaggeration;
  }

  /**
   * Change the visual exaggeration (affects `groundHeight` only).
   * @param {number} x
   */
  setExaggeration(x) {
    if (Number.isFinite(x) && x > 0) this.exaggeration = x;
  }

  /**
   * Surface code (0 land, 1 sea, 2 inland water) of the cell containing a point; 255 outside the grid.
   * @param {number} lon
   * @param {number} lat
   * @returns {number}
   */
  surfaceAt(lon, lat) {
    const i = this.grid.cellIndex(lon, lat);
    return i < 0 ? 255 : this.surface[i];
  }

  /**
   * Land-cover code of the cell containing a point; 255 outside the grid.
   * @param {number} lon
   * @param {number} lat
   * @returns {number}
   */
  landcoverAt(lon, lat) {
    const i = this.grid.cellIndex(lon, lat);
    return i < 0 ? 255 : this.landcover[i];
  }

  /**
   * @param {number} lon
   * @param {number} lat
   * @returns {boolean} true when the containing cell is sea
   */
  isSea(lon, lat) {
    return this.surfaceAt(lon, lat) === SurfaceType.SEA;
  }

  /**
   * @param {number} lon
   * @param {number} lat
   * @returns {boolean} true when the containing cell is land (not sea, not inland water)
   */
  isLand(lon, lat) {
    return this.surfaceAt(lon, lat) === SurfaceType.LAND;
  }

  /**
   * @param {number} lon
   * @param {number} lat
   * @returns {boolean} true when the containing cell is inland water (lake, lagoon, river, ...)
   */
  isInlandWater(lon, lat) {
    return this.surfaceAt(lon, lat) === SurfaceType.INLAND_WATER;
  }

  /**
   * Slope in degrees (Horn), lazily computed once.
   * @returns {Float32Array} length grid.size
   */
  slopeDeg() {
    if (!this._slope) this._computeTerrainDerivatives();
    return this._slope;
  }

  /**
   * Aspect (downslope azimuth, degrees clockwise from north, -1 on flat cells), lazily computed once.
   * @returns {Float32Array} length grid.size
   */
  aspectDeg() {
    if (!this._aspect) this._computeTerrainDerivatives();
    return this._aspect;
  }

  /**
   * Slope in degrees at a point (bilinear on the slope field).
   * @param {number} lon
   * @param {number} lat
   * @returns {number} NaN outside the grid
   */
  slopeAt(lon, lat) {
    if (!this.grid.inBounds(lon, lat)) return NaN;
    return this.grid.sample(this.slopeDeg(), lon, lat);
  }

  /**
   * Distance in metres from each cell centre to the nearest SEA cell centre (0 on sea cells), lazily computed.
   * @returns {Float32Array} length grid.size (Infinity everywhere when the grid has no sea cell)
   */
  distanceToSeaM() {
    if (!this._distSea) {
      const s = this.surface;
      this._distSea = distanceTransform(this.grid, (i) => s[i] === SurfaceType.SEA);
    }
    return this._distSea;
  }

  /**
   * Distance in metres to the nearest SEA or INLAND-WATER cell centre (0 on water), lazily computed.
   * @returns {Float32Array} length grid.size
   */
  distanceToWaterM() {
    if (!this._distWater) {
      const s = this.surface;
      this._distWater = distanceTransform(this.grid, (i) => s[i] === SurfaceType.SEA || s[i] === SurfaceType.INLAND_WATER);
    }
    return this._distWater;
  }

  /** @private Horn slope and aspect in one pass. */
  _computeTerrainDerivatives() {
    const { cols, rows, size, cellMx, cellMy } = this.grid;
    const z = this.elev;
    const slope = new Float32Array(size);
    const aspect = new Float32Array(size);
    const kx = 1 / (8 * cellMx);
    const ky = 1 / (8 * cellMy);
    const R2D = 180 / Math.PI;
    for (let r = 0; r < rows; r++) {
      const rN = r > 0 ? r - 1 : 0;
      const rS = r < rows - 1 ? r + 1 : r;
      for (let c = 0; c < cols; c++) {
        const cW = c > 0 ? c - 1 : 0;
        const cE = c < cols - 1 ? c + 1 : c;
        const a = z[rN * cols + cW];
        const b = z[rN * cols + c];
        const cc = z[rN * cols + cE];
        const d = z[r * cols + cW];
        const f = z[r * cols + cE];
        const g = z[rS * cols + cW];
        const h = z[rS * cols + c];
        const i = z[rS * cols + cE];
        const dzdx = ((cc + 2 * f + i) - (a + 2 * d + g)) * kx; // rises towards east
        const dzdy = ((a + 2 * b + cc) - (g + 2 * h + i)) * ky; // rises towards north (row 0 is north)
        const mag = Math.hypot(dzdx, dzdy);
        const idx = r * cols + c;
        slope[idx] = Math.atan(mag) * R2D;
        if (mag === 0) {
          aspect[idx] = -1;
        } else {
          let az = Math.atan2(-dzdx, -dzdy) * R2D; // downslope direction: (east, north) = (-dzdx, -dzdy)
          if (az < 0) az += 360;
          aspect[idx] = az;
        }
      }
    }
    this._slope = slope;
    this._aspect = aspect;
  }
}
