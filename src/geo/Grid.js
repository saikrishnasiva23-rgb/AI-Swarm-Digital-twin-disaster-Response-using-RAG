/**
 * Grid (FOUNDATION) - the canonical simulation grid, ARCHITECTURE sections 3 and 6.1.
 *
 * Layout (the DEM, surface mask, landcover, population raster, every simulation field and every canvas
 * overlay share it, so overlays map 1:1 onto a lon/lat rectangle with no flipping):
 *   - `row 0` is the NORTH row (image order), `col 0` is the WEST column, `idx = row*cols + col`;
 *   - sample points are cell CENTRES: `lon(col) = west + (col+0.5)*dLon`, `lat(row) = north - (row+0.5)*dLat`;
 *   - typed fields are `Float32Array(cols*rows)` unless noted.
 *
 * `Grid.fromBBox(bbox, cellMeters)` is EXACTLY the section 3 formula:
 *   phi_c = (south+north)/2
 *   cols  = round((east-west) * 111320 * cos(phi_c) / cellMeters)
 *   rows  = round((north-south) * 110574 / cellMeters)
 *   dLon  = (east-west)/cols,  dLat = (north-south)/rows
 * At runtime `terrain/dem.json` is the single authority: build the runtime grid with `Grid.fromMeta(dem)`
 * (it uses the file's bbox/cols/rows and never recomputes them).
 *
 * Metric: `cellMx`/`cellMy` are the metres per cell east-west (at the grid's centre latitude) and
 * north-south in the local metric of `geom.js` (111320*cos(lat), 110574). `cellAreaM2(row)` is the exact
 * area of a cell in that metric (varies slightly with latitude).
 *
 * Neighbour order used everywhere (flow.js, neighbors8): N, NE, E, SE, S, SW, W, NW (clockwise from north),
 * i.e. `NEIGHBOR_DC[k]`, `NEIGHBOR_DR[k]`.
 *
 * No DOM, no Cesium.
 */
import { log } from '../core/log.js';

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON_EQ = 111320;
const DEG2RAD = Math.PI / 180;

/** Column offsets of the 8 neighbours, order N,NE,E,SE,S,SW,W,NW. */
export const NEIGHBOR_DC = Object.freeze([0, 1, 1, 1, 0, -1, -1, -1]);
/** Row offsets of the 8 neighbours, order N,NE,E,SE,S,SW,W,NW (row 0 is north, so N is -1). */
export const NEIGHBOR_DR = Object.freeze([-1, -1, 0, 1, 1, 1, 0, -1]);

/**
 * @param {{west:number,south:number,east:number,north:number}|number[]} b
 * @returns {{west:number,south:number,east:number,north:number}}
 */
function asBBoxObject(b) {
  if (Array.isArray(b)) return { west: b[0], south: b[1], east: b[2], north: b[3] };
  return { west: b.west, south: b.south, east: b.east, north: b.north };
}

/** The canonical simulation grid (row 0 = north, col 0 = west, cell-centre sampling; see file header). */
export class Grid {
  /**
   * @param {{west:number,south:number,east:number,north:number,cols:number,rows:number,cellMeters?:number}} spec
   *   `cellMeters` is the nominal cell size (defaults to the mean of cellMx/cellMy)
   */
  constructor({ west, south, east, north, cols, rows, cellMeters }) {
    if (!(Number.isInteger(cols) && cols > 0 && Number.isInteger(rows) && rows > 0)) {
      throw new Error(`Grid: cols/rows must be positive integers (got ${cols} x ${rows})`);
    }
    if (!(east > west && north > south)) throw new Error('Grid: bbox must satisfy east>west and north>south');
    this.west = west;
    this.south = south;
    this.east = east;
    this.north = north;
    this.cols = cols;
    this.rows = rows;
    this.size = cols * rows;
    this.dLon = (east - west) / cols;
    this.dLat = (north - south) / rows;
    const phiC = (south + north) / 2;
    /** metres per cell east-west at the centre latitude */
    this.cellMx = this.dLon * M_PER_DEG_LON_EQ * Math.cos(phiC * DEG2RAD);
    /** metres per cell north-south */
    this.cellMy = this.dLat * M_PER_DEG_LAT;
    /** nominal cell size, metres */
    this.cellMeters = cellMeters > 0 ? cellMeters : (this.cellMx + this.cellMy) / 2;
    /** metres to each of the 8 neighbours, same order as NEIGHBOR_DC/DR */
    const diag = Math.hypot(this.cellMx, this.cellMy);
    this.neighborDistM = Float64Array.of(this.cellMy, diag, this.cellMx, diag, this.cellMy, diag, this.cellMx, diag);
    /** exact cell area in m^2 per row (local metric) */
    this.rowAreaM2 = new Float64Array(rows);
    for (let r = 0; r < rows; r++) {
      const lat = north - (r + 0.5) * this.dLat;
      this.rowAreaM2[r] = this.dLon * M_PER_DEG_LON_EQ * Math.cos(lat * DEG2RAD) * this.cellMy;
    }
  }

  /**
   * Create a grid covering `bbox` exactly with cells of about `cellMeters` (ARCHITECTURE section 3 formula).
   * @param {{west:number,south:number,east:number,north:number}|number[]} bbox object or `[w,s,e,n]`
   * @param {number} [cellMeters=40]
   * @returns {Grid}
   */
  static fromBBox(bbox, cellMeters = 40) {
    const b = asBBoxObject(bbox);
    const phiC = (b.south + b.north) / 2;
    const cols = Math.max(1, Math.round(((b.east - b.west) * M_PER_DEG_LON_EQ * Math.cos(phiC * DEG2RAD)) / cellMeters));
    const rows = Math.max(1, Math.round(((b.north - b.south) * M_PER_DEG_LAT) / cellMeters));
    return new Grid({ ...b, cols, rows, cellMeters });
  }

  /**
   * Build the grid from `terrain/dem.json` (the runtime authority): uses its bbox, cols, rows, cellMeters.
   * @param {{bbox:{west:number,south:number,east:number,north:number}|number[], cols:number, rows:number, cellMeters?:number, dLon?:number, dLat?:number}} dem
   * @returns {Grid}
   */
  static fromMeta(dem) {
    if (!dem || !dem.bbox) throw new Error('Grid.fromMeta: dem.json with bbox is required');
    const g = new Grid({ ...asBBoxObject(dem.bbox), cols: dem.cols, rows: dem.rows, cellMeters: dem.cellMeters });
    if (dem.dLon !== undefined && Math.abs(dem.dLon - g.dLon) > 1e-9 * Math.max(1, Math.abs(g.dLon))) {
      log.warn('Grid', `dem.json dLon ${dem.dLon} differs from bbox/cols ${g.dLon}; using bbox/cols`);
    }
    return g;
  }

  /**
   * Linear index of a cell (no bounds check).
   * @param {number} col
   * @param {number} row
   * @returns {number}
   */
  idx(col, row) {
    return row * this.cols + col;
  }

  /**
   * Column containing `lon`: `floor((lon-west)/dLon)`; a point exactly on the east edge maps to `cols-1`.
   * NOT clamped: values outside `[0,cols)` mean outside the grid.
   * @param {number} lon
   * @returns {number}
   */
  colOf(lon) {
    if (lon === this.east) return this.cols - 1;
    return Math.floor((lon - this.west) / this.dLon);
  }

  /**
   * Row containing `lat` (row 0 = north): `floor((north-lat)/dLat)`; a point exactly on the south edge maps to
   * `rows-1`. NOT clamped.
   * @param {number} lat
   * @returns {number}
   */
  rowOf(lat) {
    if (lat === this.south) return this.rows - 1;
    return Math.floor((this.north - lat) / this.dLat);
  }

  /**
   * Cell index containing a lon/lat, or -1 when outside the grid.
   * @param {number} lon
   * @param {number} lat
   * @returns {number}
   */
  cellIndex(lon, lat) {
    if (!(lon >= this.west && lon <= this.east && lat >= this.south && lat <= this.north)) return -1;
    return this.rowOf(lat) * this.cols + this.colOf(lon);
  }

  /**
   * Longitude of the CENTRE of a column.
   * @param {number} col
   * @returns {number}
   */
  lon(col) {
    return this.west + (col + 0.5) * this.dLon;
  }

  /**
   * Latitude of the CENTRE of a row.
   * @param {number} row
   * @returns {number}
   */
  lat(row) {
    return this.north - (row + 0.5) * this.dLat;
  }

  /**
   * @param {number} i cell index
   * @returns {number} column
   */
  colOfIndex(i) {
    return i % this.cols;
  }

  /**
   * @param {number} i cell index
   * @returns {number} row
   */
  rowOfIndex(i) {
    return (i / this.cols) | 0;
  }

  /**
   * @param {number} i cell index
   * @returns {number} longitude of the cell centre
   */
  lonOfIndex(i) {
    return this.west + ((i % this.cols) + 0.5) * this.dLon;
  }

  /**
   * @param {number} i cell index
   * @returns {number} latitude of the cell centre
   */
  latOfIndex(i) {
    return this.north - (((i / this.cols) | 0) + 0.5) * this.dLat;
  }

  /**
   * Centre of a cell as `[lon,lat]`.
   * @param {number} i cell index
   * @param {number[]} [out]
   * @returns {number[]}
   */
  lonLatOfIndex(i, out = [0, 0]) {
    out[0] = this.lonOfIndex(i);
    out[1] = this.latOfIndex(i);
    return out;
  }

  /**
   * Whether a lon/lat is inside the grid rectangle (inclusive).
   * @param {number} lon
   * @param {number} lat
   * @returns {boolean}
   */
  inBounds(lon, lat) {
    return lon >= this.west && lon <= this.east && lat >= this.south && lat <= this.north;
  }

  /**
   * Bilinear interpolation of a field between CELL CENTRES; positions outside the grid (or between the
   * outer centres and the grid edge) clamp to the nearest edge value. NaN position -> NaN.
   * @param {ArrayLike<number>} field length `size`
   * @param {number} lon
   * @param {number} lat
   * @returns {number}
   */
  sample(field, lon, lat) {
    if (lon !== lon || lat !== lat) return NaN;
    const cols = this.cols;
    const rows = this.rows;
    let fx = (lon - this.west) / this.dLon - 0.5;
    let fy = (this.north - lat) / this.dLat - 0.5;
    if (fx < 0) fx = 0;
    else if (fx > cols - 1) fx = cols - 1;
    if (fy < 0) fy = 0;
    else if (fy > rows - 1) fy = rows - 1;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = x0 < cols - 1 ? x0 + 1 : x0;
    const y1 = y0 < rows - 1 ? y0 + 1 : y0;
    const tx = fx - x0;
    const ty = fy - y0;
    const a = field[y0 * cols + x0];
    const b = field[y0 * cols + x1];
    const c = field[y1 * cols + x0];
    const d = field[y1 * cols + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  /**
   * Allocate a zeroed field on this grid.
   * @template {new(n:number)=>ArrayLike<number>} T
   * @param {T} [Type=Float32Array]
   * @returns {InstanceType<T>}
   */
  newField(Type = Float32Array) {
    return new Type(this.size);
  }

  /**
   * Area in m^2 of a cell in the given row (local metric; shrinks slightly towards the poles).
   * @param {number} row
   * @returns {number}
   */
  cellAreaM2(row) {
    return this.rowAreaM2[row];
  }

  /**
   * Visit the (up to) 8 in-bounds neighbours of cell `i`: `cb(j, dist_m)` in order N,NE,E,SE,S,SW,W,NW.
   * @param {number} i
   * @param {(j:number, distM:number)=>void} cb
   */
  neighbors8(i, cb) {
    const cols = this.cols;
    const rows = this.rows;
    const c = i % cols;
    const r = (i / cols) | 0;
    for (let k = 0; k < 8; k++) {
      const cc = c + NEIGHBOR_DC[k];
      const rr = r + NEIGHBOR_DR[k];
      if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) continue;
      cb(rr * cols + cc, this.neighborDistM[k]);
    }
  }

  /**
   * Visit the (up to) 4 edge-adjacent neighbours: `cb(j, dist_m)` order N,E,S,W.
   * @param {number} i
   * @param {(j:number, distM:number)=>void} cb
   */
  neighbors4(i, cb) {
    const cols = this.cols;
    const rows = this.rows;
    const c = i % cols;
    const r = (i / cols) | 0;
    if (r > 0) cb(i - cols, this.cellMy);
    if (c < cols - 1) cb(i + 1, this.cellMx);
    if (r < rows - 1) cb(i + cols, this.cellMy);
    if (c > 0) cb(i - 1, this.cellMx);
  }

  /**
   * The grid rectangle.
   * @returns {{west:number,south:number,east:number,north:number}}
   */
  rectangle() {
    return { west: this.west, south: this.south, east: this.east, north: this.north };
  }

  /**
   * The grid rectangle as `[w,s,e,n]`.
   * @returns {number[]}
   */
  bbox() {
    return [this.west, this.south, this.east, this.north];
  }

  /**
   * Bounding box `[w,s,e,n]` of one cell.
   * @param {number} col
   * @param {number} row
   * @returns {number[]}
   */
  cellBBox(col, row) {
    const w = this.west + col * this.dLon;
    const n = this.north - row * this.dLat;
    return [w, n - this.dLat, w + this.dLon, n];
  }

  /**
   * Inclusive range of cells whose area intersects a bbox, clamped to the grid; null if disjoint.
   * @param {number[]} bbox `[w,s,e,n]`
   * @returns {{c0:number,c1:number,r0:number,r1:number}|null}
   */
  cellRangeOf(bbox) {
    if (bbox[2] < this.west || bbox[0] > this.east || bbox[3] < this.south || bbox[1] > this.north) return null;
    const c0 = Math.max(0, this.colOf(Math.max(bbox[0], this.west)));
    const c1 = Math.min(this.cols - 1, this.colOf(Math.min(bbox[2], this.east)));
    const r0 = Math.max(0, this.rowOf(Math.min(bbox[3], this.north)));
    const r1 = Math.min(this.rows - 1, this.rowOf(Math.max(bbox[1], this.south)));
    return { c0, c1, r0, r1 };
  }

  /**
   * Same geometry within a tolerance (degrees).
   * @param {Grid} o
   * @param {number} [tol=1e-9]
   * @returns {boolean}
   */
  equals(o, tol = 1e-9) {
    return !!o && o.cols === this.cols && o.rows === this.rows && Math.abs(o.west - this.west) <= tol
      && Math.abs(o.south - this.south) <= tol && Math.abs(o.east - this.east) <= tol && Math.abs(o.north - this.north) <= tol;
  }

  /**
   * Plain description (same keys as the constructor).
   * @returns {{west:number,south:number,east:number,north:number,cols:number,rows:number,cellMeters:number}}
   */
  toJSON() {
    return {
      west: this.west, south: this.south, east: this.east, north: this.north,
      cols: this.cols, rows: this.rows, cellMeters: this.cellMeters,
    };
  }
}
