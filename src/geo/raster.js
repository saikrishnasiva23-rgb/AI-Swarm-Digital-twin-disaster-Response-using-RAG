/**
 * Raster helpers on the canonical Grid (FOUNDATION) - ARCHITECTURE section 6.1.
 *
 *   fillGrid(grid, valueOrFn, Type)                  new field filled with a constant or `fn(col,row,lon,lat)`
 *   forEachCellInPolygon(grid, rings, cb)            scanline fill (even-odd, holes supported), cell CENTRES
 *   rasterizePolygons(grid, polys, valueFn, opts)    paint polygons into a field
 *   sampleAlongLine(grid, coords, stepM)             Int32Array of cell indices along a polyline
 *   rasterizeLine(grid, coords, value, out)          mark the cells a polyline passes through
 *   floodFillFrom(grid, seeds, passable, opts)       connectivity BFS -> Uint8Array reached mask
 *   labelComponents(grid, mask, opts)                connected-component labelling
 *   fieldStats(field)                                min/max/mean/sum/count ignoring NaN
 *
 * Polygon inputs ("polys") may be GeoJSON Features, Polygon/MultiPolygon geometries, a rings array
 * (`[outer, hole, ...]`, each ring `[[lon,lat],...]`) or MultiPolygon coordinates (array of rings arrays).
 * A cell belongs to a polygon when its CENTRE is inside (even-odd rule over all rings of one polygon).
 *
 * No DOM, no Cesium.
 */
import { NEIGHBOR_DC, NEIGHBOR_DR } from './Grid.js';
import { haversine } from './geom.js';

/**
 * Allocate a field filled with a constant or computed value.
 * @param {import('./Grid.js').Grid} grid
 * @param {number|((col:number,row:number,lon:number,lat:number)=>number)} valueOrFn
 * @param {new(n:number)=>ArrayLike<number>} [Type=Float32Array]
 * @returns {Float32Array|Float64Array|Uint8Array|Int32Array|Uint16Array|Int16Array|Uint32Array|Int8Array}
 */
export function fillGrid(grid, valueOrFn, Type = Float32Array) {
  const f = new Type(grid.size);
  if (typeof valueOrFn === 'function') {
    const { cols, rows } = grid;
    for (let r = 0; r < rows; r++) {
      const lat = grid.lat(r);
      for (let c = 0; c < cols; c++) f[r * cols + c] = valueOrFn(c, r, grid.lon(c), lat);
    }
  } else if (valueOrFn !== 0) {
    f.fill(valueOrFn);
  }
  return f;
}

/**
 * Normalise one polygon-like input to a list of polygons, each a rings array.
 * @param {*} item
 * @returns {number[][][][]}
 */
function polygonsOf(item) {
  if (!item) return [];
  if (!Array.isArray(item)) {
    if (item.type === 'Feature') return polygonsOf(item.geometry);
    if (item.type === 'Polygon') return [item.coordinates];
    if (item.type === 'MultiPolygon') return item.coordinates;
    if (item.type === 'GeometryCollection') return (item.geometries || []).flatMap(polygonsOf);
    if (item.coordinates) return polygonsOf(item.coordinates);
    return [];
  }
  if (item.length === 0) return [];
  // depth: [[x,y]...] ring (2), [[[x,y]...]...] rings (3), [[[[x,y]...]...]...] multipolygon (4)
  const a = item[0];
  if (typeof a[0] === 'number') return [[item]];
  if (typeof a[0][0] === 'number') return [item];
  return item;
}

/**
 * Visit every grid cell whose centre lies inside a polygon (outer ring + optional holes, even-odd).
 * @param {import('./Grid.js').Grid} grid
 * @param {number[][][]} rings `[outer, ...holes]`, each `[[lon,lat],...]`
 * @param {(idx:number, col:number, row:number)=>void} cb
 */
export function forEachCellInPolygon(grid, rings, cb) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const y = ring[i][1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!(maxY >= grid.south) || !(minY <= grid.north)) return;
  const { cols, rows, west, dLon } = grid;
  // rows whose centre lat is within [minY, maxY]
  let r0 = Math.ceil((grid.north - maxY) / grid.dLat - 0.5);
  let r1 = Math.floor((grid.north - minY) / grid.dLat - 0.5);
  if (r0 < 0) r0 = 0;
  if (r1 > rows - 1) r1 = rows - 1;
  const xs = [];
  for (let r = r0; r <= r1; r++) {
    const y = grid.lat(r);
    xs.length = 0;
    for (const ring of rings) {
      const n = ring.length;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const yi = ring[i][1];
        const yj = ring[j][1];
        if ((yi <= y) !== (yj <= y)) {
          const xi = ring[i][0];
          const xj = ring[j][0];
          xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
        }
      }
    }
    if (xs.length < 2) continue;
    xs.sort(numAsc);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      let c0 = Math.ceil((xs[k] - west) / dLon - 0.5);
      let c1 = Math.ceil((xs[k + 1] - west) / dLon - 0.5) - 1;
      if (c0 < 0) c0 = 0;
      if (c1 > cols - 1) c1 = cols - 1;
      const base = r * cols;
      for (let c = c0; c <= c1; c++) cb(base + c, c, r);
    }
  }
}

function numAsc(a, b) {
  return a - b;
}

/**
 * Paint polygons into a grid field.
 * @param {import('./Grid.js').Grid} grid
 * @param {Array<*>} polys polygon-like items (see file header)
 * @param {number|((item:*, index:number)=>number)} valueFn constant, or function of (polygon item, its index)
 *   returning the value to paint (NaN/undefined skips the polygon)
 * @param {{out?:ArrayLike<number>, Type?:Function, fill?:number, mode?:'set'|'max'|'min'|'add'}} [opts]
 *   `out` paints into an existing field; otherwise a new `Type` (default Float32Array) field filled with
 *   `fill` (default 0) is created. `mode`: overwrite (default), keep max/min, or accumulate.
 * @returns {ArrayLike<number>} the field
 */
export function rasterizePolygons(grid, polys, valueFn, opts = {}) {
  const Type = opts.Type || Float32Array;
  const mode = opts.mode || 'set';
  const out = opts.out || fillGrid(grid, opts.fill || 0, Type);
  for (let p = 0; p < polys.length; p++) {
    const v = typeof valueFn === 'function' ? valueFn(polys[p], p) : valueFn;
    if (v === undefined || v === null || v !== v) continue;
    const painter = mode === 'set' ? (i) => { out[i] = v; }
      : mode === 'max' ? (i) => { if (v > out[i]) out[i] = v; }
        : mode === 'min' ? (i) => { if (v < out[i]) out[i] = v; }
          : (i) => { out[i] += v; };
    for (const rings of polygonsOf(polys[p])) forEachCellInPolygon(grid, rings, painter);
  }
  return out;
}

/**
 * Cell indices visited along a polyline when sampled every `stepM` metres (both end points included).
 * Samples outside the grid are skipped; consecutive duplicates are removed.
 * @param {import('./Grid.js').Grid} grid
 * @param {number[][]} coords `[[lon,lat],...]`
 * @param {number} [stepM] sample spacing in metres (default half a cell)
 * @returns {Int32Array}
 */
export function sampleAlongLine(grid, coords, stepM = grid.cellMeters / 2) {
  const out = [];
  let last = -2;
  const push = (lon, lat) => {
    const i = grid.cellIndex(lon, lat);
    if (i >= 0 && i !== last) {
      out.push(i);
      last = i;
    }
  };
  const step = stepM > 0 ? stepM : grid.cellMeters / 2;
  if (coords.length === 1) push(coords[0][0], coords[0][1]);
  for (let s = 0; s < coords.length - 1; s++) {
    const a = coords[s];
    const b = coords[s + 1];
    const len = haversine(a[0], a[1], b[0], b[1]);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = s === 0 ? 0 : 1; k <= n; k++) {
      const f = k / n;
      push(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f);
    }
  }
  return Int32Array.from(out);
}

/**
 * Mark every cell a polyline passes through (sampled at quarter-cell spacing so no cell is skipped).
 * @param {import('./Grid.js').Grid} grid
 * @param {number[][]} coords `[[lon,lat],...]`
 * @param {number} [value=1]
 * @param {ArrayLike<number>} [out] existing field to paint (a new Float32Array otherwise)
 * @returns {ArrayLike<number>} the field
 */
export function rasterizeLine(grid, coords, value = 1, out = grid.newField()) {
  const cells = sampleAlongLine(grid, coords, Math.min(grid.cellMx, grid.cellMy) / 4);
  for (let k = 0; k < cells.length; k++) out[cells[k]] = value;
  return out;
}

/**
 * Connectivity flood fill: cells reachable from `seeds` through cells for which `passable(i)` is true.
 * Seeds are marked reached when `passable(seed)` is true (or always, with `{includeSeeds:true}`).
 * Used for "connected to the sea" style rules (tsunami/surge inundation, flood connectivity).
 * @param {import('./Grid.js').Grid} grid
 * @param {ArrayLike<number>} seeds cell indices
 * @param {(i:number)=>boolean} passable
 * @param {{connectivity?:4|8, includeSeeds?:boolean, out?:Uint8Array}} [opts]
 * @returns {Uint8Array} 1 where reached
 */
export function floodFillFrom(grid, seeds, passable, opts = {}) {
  const { cols, rows } = grid;
  const eight = (opts.connectivity || 8) === 8;
  const reached = opts.out || new Uint8Array(grid.size);
  const queue = new Int32Array(grid.size);
  let head = 0;
  let tail = 0;
  for (let s = 0; s < seeds.length; s++) {
    const i = seeds[s];
    if (i < 0 || i >= grid.size || reached[i]) continue;
    if (opts.includeSeeds || passable(i)) {
      reached[i] = 1;
      queue[tail++] = i;
    }
  }
  const dirs = eight ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 2, 4, 6];
  while (head < tail) {
    const i = queue[head++];
    const c = i % cols;
    const r = (i / cols) | 0;
    for (let d = 0; d < dirs.length; d++) {
      const k = dirs[d];
      const cc = c + NEIGHBOR_DC[k];
      const rr = r + NEIGHBOR_DR[k];
      if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) continue;
      const j = rr * cols + cc;
      if (reached[j] || !passable(j)) continue;
      reached[j] = 1;
      queue[tail++] = j;
    }
  }
  return reached;
}

/**
 * Connected-component labelling of a mask (non-zero = foreground).
 * @param {import('./Grid.js').Grid} grid
 * @param {ArrayLike<number>} mask
 * @param {{connectivity?:4|8}} [opts]
 * @returns {{labels:Int32Array, count:number, sizes:Int32Array}} labels 0 = background, 1..count components;
 *   `sizes[label]` = cells in that component (`sizes[0]` = background cells)
 */
export function labelComponents(grid, mask, opts = {}) {
  const { cols, rows } = grid;
  const eight = (opts.connectivity || 4) === 8;
  const labels = new Int32Array(grid.size);
  const queue = new Int32Array(grid.size);
  const sizes = [0];
  let count = 0;
  const dirs = eight ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 2, 4, 6];
  for (let s = 0; s < grid.size; s++) {
    if (!mask[s]) {
      sizes[0]++;
      continue;
    }
    if (labels[s]) continue;
    count++;
    let head = 0;
    let tail = 0;
    labels[s] = count;
    queue[tail++] = s;
    while (head < tail) {
      const i = queue[head++];
      const c = i % cols;
      const r = (i / cols) | 0;
      for (let d = 0; d < dirs.length; d++) {
        const k = dirs[d];
        const cc = c + NEIGHBOR_DC[k];
        const rr = r + NEIGHBOR_DR[k];
        if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) continue;
        const j = rr * cols + cc;
        if (labels[j] || !mask[j]) continue;
        labels[j] = count;
        queue[tail++] = j;
      }
    }
    sizes[count] = tail;
  }
  return { labels, count, sizes: Int32Array.from(sizes) };
}

/**
 * Summary statistics ignoring NaN.
 * @param {ArrayLike<number>} field
 * @returns {{min:number, max:number, mean:number, sum:number, count:number}} (min/max NaN when no finite value)
 */
export function fieldStats(field) {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < field.length; i++) {
    const v = field[i];
    if (v !== v) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    count++;
  }
  return count ? { min, max, mean: sum / count, sum, count } : { min: NaN, max: NaN, mean: NaN, sum: 0, count: 0 };
}

/**
 * Rescale `field` into `out` as `clamp((v - lo)/(hi - lo), 0, 1)` (NaN -> 0).
 * @param {ArrayLike<number>} field
 * @param {number} lo
 * @param {number} hi
 * @param {Float32Array} [out] defaults to a new Float32Array
 * @returns {Float32Array}
 */
export function normalizeField(field, lo, hi, out = new Float32Array(field.length)) {
  const span = hi - lo || 1;
  for (let i = 0; i < field.length; i++) {
    const t = (field[i] - lo) / span;
    out[i] = t > 0 ? (t < 1 ? t : 1) : 0;
  }
  return out;
}
