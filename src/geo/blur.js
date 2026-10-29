/**
 * Separable blurs over grid fields (FOUNDATION) - used for spatially smooth risk/heat fields.
 *
 *   gaussianBlur(field, grid, sigmaCells, scratch?)   exact separable Gaussian (kernel radius ceil(3 sigma))
 *   fastGaussianBlur(field, grid, sigmaCells, scratch?)  three successive box blurs (O(n) for any sigma,
 *                                                     approximate: see its doc comment)
 *   boxBlur(field, grid, radiusCells, scratch?, passes=1)  sliding-window box blur, (2r+1) wide
 *   sigmaCellsFromMeters(grid, meters)                convert a metric sigma to cells
 *
 * All blurs run IN PLACE on the field (Float32Array/Float64Array, length `grid.size`, row-major) using a
 * scratch buffer of the same type (allocated and cached internally when not supplied) and use EDGE-CLAMP
 * (replicate) boundaries. Consequences, verified in tests: the total mass is conserved to float precision
 * for a blob whose support stays `>= radius` cells away from the border; near the border replicated edge
 * samples make the mass change slightly. The kernels are normalised, so a constant field stays constant.
 * Anisotropic cell sizes (cellMx != cellMy) are ignored: sigma is in cells, same on both axes.
 *
 * No DOM, no Cesium.
 */

const scratchCache = new Map();

/**
 * @param {Function} Type typed array constructor
 * @param {number} n minimum length
 * @returns {Float32Array|Float64Array}
 */
function getScratch(Type, n) {
  let s = scratchCache.get(Type);
  if (!s || s.length < n) {
    s = new Type(n);
    scratchCache.set(Type, s);
  }
  return s;
}

/**
 * Convert a standard deviation in metres to cells (using the mean cell size).
 * @param {{cellMx:number, cellMy:number}} grid
 * @param {number} meters
 * @returns {number}
 */
export function sigmaCellsFromMeters(grid, meters) {
  return meters / ((grid.cellMx + grid.cellMy) / 2);
}

/**
 * Build a normalised 1-D Gaussian kernel.
 * @param {number} sigma in cells (> 0)
 * @returns {{radius:number, w:Float64Array}} weights for offsets -radius..radius
 */
export function gaussianKernel(sigma) {
  const radius = Math.max(1, Math.ceil(3 * sigma));
  const w = new Float64Array(2 * radius + 1);
  let sum = 0;
  for (let k = -radius; k <= radius; k++) {
    const v = Math.exp(-(k * k) / (2 * sigma * sigma));
    w[k + radius] = v;
    sum += v;
  }
  for (let k = 0; k < w.length; k++) w[k] /= sum;
  return { radius, w };
}

/**
 * Horizontal convolution of `src` into `dst` (edge clamp).
 * @param {ArrayLike<number>} src
 * @param {Float32Array|Float64Array} dst
 * @param {number} cols
 * @param {number} rows
 * @param {{radius:number,w:Float64Array}} K
 */
function convolveRows(src, dst, cols, rows, K) {
  const { radius, w } = K;
  const last = cols - 1;
  for (let r = 0; r < rows; r++) {
    const base = r * cols;
    for (let c = 0; c < cols; c++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        let cc = c + k;
        cc = cc < 0 ? 0 : cc > last ? last : cc;
        acc += w[k + radius] * src[base + cc];
      }
      dst[base + c] = acc;
    }
  }
}

/**
 * Vertical convolution of `src` into `dst` (edge clamp), inner loop over columns for cache friendliness.
 * @param {ArrayLike<number>} src
 * @param {Float32Array|Float64Array} dst
 * @param {number} cols
 * @param {number} rows
 * @param {{radius:number,w:Float64Array}} K
 */
function convolveCols(src, dst, cols, rows, K) {
  const { radius, w } = K;
  const lastRow = rows - 1;
  const acc = new Float64Array(cols);
  for (let r = 0; r < rows; r++) {
    acc.fill(0);
    for (let k = -radius; k <= radius; k++) {
      let rr = r + k;
      rr = rr < 0 ? 0 : rr > lastRow ? lastRow : rr;
      const wk = w[k + radius];
      const base = rr * cols;
      for (let c = 0; c < cols; c++) acc[c] += wk * src[base + c];
    }
    const out = r * cols;
    for (let c = 0; c < cols; c++) dst[out + c] = acc[c];
  }
}

/**
 * Exact separable Gaussian blur, in place.
 * @param {Float32Array|Float64Array} field length `grid.size`
 * @param {{cols:number, rows:number}} grid
 * @param {number} sigmaCells standard deviation in cells (<= 0 or NaN: no-op)
 * @param {Float32Array|Float64Array} [scratch] optional scratch buffer (same type, length >= size)
 * @returns {Float32Array|Float64Array} the same `field`
 */
export function gaussianBlur(field, grid, sigmaCells, scratch) {
  if (!(sigmaCells > 0)) return field;
  const { cols, rows } = grid;
  const n = cols * rows;
  const tmp = scratch && scratch.length >= n ? scratch : getScratch(field.constructor, n);
  const K = gaussianKernel(sigmaCells);
  convolveRows(field, tmp, cols, rows, K);
  convolveCols(tmp, field, cols, rows, K);
  return field;
}

/**
 * One separable box-blur pass of half-width `radius` (window 2*radius+1), sliding window, edge clamp.
 * @param {Float32Array|Float64Array} field
 * @param {Float32Array|Float64Array} tmp
 * @param {number} cols
 * @param {number} rows
 * @param {number} radius
 */
function boxPass(field, tmp, cols, rows, radius) {
  const win = 2 * radius + 1;
  const inv = 1 / win;
  const lastC = cols - 1;
  // horizontal: field -> tmp
  for (let r = 0; r < rows; r++) {
    const base = r * cols;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += field[base + (k < 0 ? 0 : k > lastC ? lastC : k)];
    tmp[base] = sum * inv;
    for (let c = 1; c < cols; c++) {
      const add = c + radius;
      const sub = c - radius - 1;
      sum += field[base + (add > lastC ? lastC : add)] - field[base + (sub < 0 ? 0 : sub)];
      tmp[base + c] = sum * inv;
    }
  }
  // vertical: tmp -> field, running column sums
  const lastR = rows - 1;
  const colSum = new Float64Array(cols);
  for (let k = -radius; k <= radius; k++) {
    const base = (k < 0 ? 0 : k > lastR ? lastR : k) * cols;
    for (let c = 0; c < cols; c++) colSum[c] += tmp[base + c];
  }
  for (let c = 0; c < cols; c++) field[c] = colSum[c] * inv;
  for (let r = 1; r < rows; r++) {
    const addBase = (r + radius > lastR ? lastR : r + radius) * cols;
    const subBase = (r - radius - 1 < 0 ? 0 : r - radius - 1) * cols;
    const out = r * cols;
    for (let c = 0; c < cols; c++) {
      colSum[c] += tmp[addBase + c] - tmp[subBase + c];
      field[out + c] = colSum[c] * inv;
    }
  }
}

/**
 * Box blur (window `2*radiusCells+1` on both axes), in place; `passes` > 1 repeats it.
 * @param {Float32Array|Float64Array} field length `grid.size`
 * @param {{cols:number, rows:number}} grid
 * @param {number} radiusCells integer half-width (>= 1; 0 is a no-op)
 * @param {Float32Array|Float64Array} [scratch]
 * @param {number} [passes=1]
 * @returns {Float32Array|Float64Array} the same `field`
 */
export function boxBlur(field, grid, radiusCells, scratch, passes = 1) {
  const radius = Math.floor(radiusCells);
  if (!(radius >= 1)) return field;
  const { cols, rows } = grid;
  const n = cols * rows;
  const tmp = scratch && scratch.length >= n ? scratch : getScratch(field.constructor, n);
  for (let p = 0; p < passes; p++) boxPass(field, tmp, cols, rows, radius);
  return field;
}

/**
 * Gaussian approximation by three box blurs whose widths follow the standard "boxes for Gaussian" recipe
 * (Kovesi / W. Ivo). Cost is independent of sigma. Box widths must be odd integers, so the effective sigma
 * is up to ~10 % BELOW the requested one and the peak differs by up to ~8 % from the exact Gaussian
 * (measured: sigma 2 -> 1.83, 4 -> 3.83, 8 -> 7.83 cells); use `gaussianBlur` when exactness matters.
 * In place, edge clamp.
 * @param {Float32Array|Float64Array} field length `grid.size`
 * @param {{cols:number, rows:number}} grid
 * @param {number} sigmaCells standard deviation in cells (<= 0 or NaN: no-op)
 * @param {Float32Array|Float64Array} [scratch]
 * @returns {Float32Array|Float64Array} the same `field`
 */
export function fastGaussianBlur(field, grid, sigmaCells, scratch) {
  if (!(sigmaCells > 0)) return field;
  const n = 3;
  const wIdeal = Math.sqrt((12 * sigmaCells * sigmaCells) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigmaCells * sigmaCells - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  for (let i = 0; i < n; i++) {
    const w = i < m ? wl : wu;
    boxBlur(field, grid, (w - 1) / 2, scratch, 1);
  }
  return field;
}
