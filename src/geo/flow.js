/**
 * Terrain flow helpers on the canonical Grid (FOUNDATION) for SIM roles (flood hydrology, landslide runout,
 * surge/tsunami connectivity). All functions are pure, deterministic and allocation-bounded; everything is
 * O(n log n) or better and runs on the 674 k-cell grid in well under a second.
 *
 *   fillDepressions(elev, grid, mask, opts) -> Float32Array   Priority-Flood depression filling
 *       (Barnes, Lehman & Mulla 2014, "Priority-Flood: An Optimal Depression-Filling and Watershed-Labeling
 *       Algorithm for Digital Elevation Models", with the plain-FIFO shortcut for plateau cells). Returns a NEW
 *       array: every cell raised to the lowest "spill" elevation that lets water drain to an OUTLET.
 *       Outlets are the cells with `mask[i] != 0` (typically the SEA surface cells) plus, unless
 *       `opts.edgesAreOutlets === false`, every cell on the grid border. The third argument may also be the
 *       options object. `opts.epsilon` (default 0) adds a tiny increment per fill step so filled flats get a
 *       drainage gradient; the default 0 keeps spill levels exact (use `d8FlowDirections`, which resolves
 *       flats itself, instead).
 *   depressionDepth(elev, filled) -> Float32Array             filled - elev (>= 0): ponding depth
 *   d8FlowDirections(filled, grid, opts) -> Int8Array          steepest-descent D8 direction per cell,
 *       0..7 = N,NE,E,SE,S,SW,W,NW (same order as Grid NEIGHBOR_DC/DR), -1 = terminal (outlet / drains off
 *       the grid / no exit). Slope uses true metric distances (diagonal = hypot(cellMx, cellMy)). Cells on
 *       flats (no strictly lower neighbour) are routed by a multi-source BFS from cells that do drain, so
 *       every cell of a filled DEM reaches a terminal cell. `opts.outlets` (mask) cells are always terminal;
 *       border cells with no lower neighbour are terminal too (water leaves the grid) unless
 *       `opts.edgesAreOutlets === false` (use the SAME flag you gave `fillDepressions`).
 *   d8Downstream(dir, grid) -> Int32Array                      downstream cell index or -1
 *   flowAccumulation(dir, grid, weights?) -> Float32Array      sum of `weights` (default 1 per cell, i.e. cell
 *       counts, self included) over all cells that drain through each cell (Kahn topological order)
 *   catchmentOutlets(dir, grid) -> Int32Array                  terminal cell each cell drains to (-1 if cyclic)
 *   flowPath(downstream, start, maxLen) -> number[]            cells from `start` following the flow
 *
 * No DOM, no Cesium.
 */
import { NEIGHBOR_DC, NEIGHBOR_DR } from './Grid.js';

/** Binary min-heap of cell indices keyed by elevation (typed arrays; capacity = number of cells). */
class CellHeap {
  constructor(capacity) {
    this.keys = new Float64Array(capacity);
    this.vals = new Int32Array(capacity);
    this.size = 0;
  }

  push(key, val) {
    const keys = this.keys;
    const vals = this.vals;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }

  pop() {
    const keys = this.keys;
    const vals = this.vals;
    const top = vals[0];
    const n = --this.size;
    if (n > 0) {
      const lk = keys[n];
      const lv = vals[n];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lk) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = lk;
      vals[i] = lv;
    }
    return top;
  }
}

/**
 * @param {*} m
 * @returns {boolean} whether `m` is an array-like mask (not an options object)
 */
function isMask(m) {
  return !!m && (ArrayBuffer.isView(m) || Array.isArray(m));
}

/**
 * Priority-Flood depression filling. See the file header.
 * @param {ArrayLike<number>} elev elevation, length `grid.size` (no NaN expected; NaN cells act as open drains)
 * @param {{cols:number, rows:number, size:number}} grid
 * @param {ArrayLike<number>|{edgesAreOutlets?:boolean, epsilon?:number}|null} [mask] non-zero = outlet cell
 *   (e.g. sea); may be omitted/null, or the options object itself
 * @param {{edgesAreOutlets?:boolean, epsilon?:number}} [opts]
 * @returns {Float32Array} filled elevation (new array; `elev` is not modified)
 */
export function fillDepressions(elev, grid, mask, opts) {
  if (mask && !isMask(mask)) {
    opts = mask;
    mask = null;
  }
  const edgesAreOutlets = !opts || opts.edgesAreOutlets !== false;
  const epsilon = (opts && opts.epsilon) || 0;
  const { cols, rows, size } = grid;
  const filled = Float32Array.from(elev);
  const closed = new Uint8Array(size);
  const heap = new CellHeap(size);
  const queue = new Int32Array(size);
  let qh = 0;
  let qt = 0;

  const seed = (i) => {
    if (closed[i]) return;
    closed[i] = 1;
    const z = filled[i];
    heap.push(z === z ? z : -Infinity, i);
  };
  if (mask) for (let i = 0; i < size; i++) if (mask[i]) seed(i);
  if (edgesAreOutlets || heap.size === 0) {
    for (let c = 0; c < cols; c++) {
      seed(c);
      seed((rows - 1) * cols + c);
    }
    for (let r = 0; r < rows; r++) {
      seed(r * cols);
      seed(r * cols + cols - 1);
    }
  }

  while (qh < qt || heap.size > 0) {
    const i = qh < qt ? queue[qh++] : heap.pop();
    let zi = filled[i];
    if (zi !== zi) zi = -Infinity;
    const c = i % cols;
    const r = (i / cols) | 0;
    for (let k = 0; k < 8; k++) {
      const cc = c + NEIGHBOR_DC[k];
      const rr = r + NEIGHBOR_DR[k];
      if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) continue;
      const j = rr * cols + cc;
      if (closed[j]) continue;
      closed[j] = 1;
      const zj = filled[j];
      if (zj <= zi) {
        filled[j] = epsilon > 0 ? zi + epsilon : zi;
        queue[qt++] = j;
      } else {
        heap.push(zj, j);
      }
    }
  }
  return filled;
}

/**
 * Depth of the depression each cell sits in: `filled - elev` (>= 0, 0 on ground that drains freely).
 * @param {ArrayLike<number>} elev original elevation
 * @param {ArrayLike<number>} filled output of {@link fillDepressions}
 * @returns {Float32Array}
 */
export function depressionDepth(elev, filled) {
  const out = new Float32Array(elev.length);
  for (let i = 0; i < out.length; i++) out[i] = filled[i] - elev[i];
  return out;
}

/**
 * Steepest-descent D8 flow directions with flat resolution. See the file header.
 * @param {ArrayLike<number>} filled depression-filled elevation, length `grid.size`
 * @param {{cols:number, rows:number, size:number, neighborDistM:ArrayLike<number>}} grid
 * @param {{outlets?:ArrayLike<number>, edgesAreOutlets?:boolean}} [opts] `outlets`: non-zero cells are always
 *   terminal; `edgesAreOutlets` (default true) makes stuck border cells terminal
 * @returns {Int8Array} per cell 0..7 (N,NE,E,SE,S,SW,W,NW) or -1 (terminal)
 */
export function d8FlowDirections(filled, grid, opts = {}) {
  const { cols, rows, size } = grid;
  const outlets = opts.outlets || null;
  const edgesAreOutlets = opts.edgesAreOutlets !== false;
  const dist = grid.neighborDistM;
  const UNRESOLVED = -2;
  const dir = new Int8Array(size).fill(UNRESOLVED);

  for (let i = 0; i < size; i++) {
    if (outlets && outlets[i]) {
      dir[i] = -1;
      continue;
    }
    const c = i % cols;
    const r = (i / cols) | 0;
    const zi = filled[i];
    let best = 0;
    let bk = -1;
    for (let k = 0; k < 8; k++) {
      const cc = c + NEIGHBOR_DC[k];
      const rr = r + NEIGHBOR_DR[k];
      if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) continue;
      const slope = (zi - filled[rr * cols + cc]) / dist[k];
      if (slope > best) {
        best = slope;
        bk = k;
      }
    }
    if (bk >= 0) {
      dir[i] = bk;
    } else if (edgesAreOutlets && (c === 0 || r === 0 || c === cols - 1 || r === rows - 1)) {
      dir[i] = -1; // border cell with no way down inside the grid: water leaves the domain
    }
  }

  // resolve flats: multi-source BFS from every resolved/terminal cell across equal-elevation neighbours
  const queue = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < size; i++) if (dir[i] !== UNRESOLVED) queue[qt++] = i;
  while (qh < qt) {
    const u = queue[qh++];
    const c = u % cols;
    const r = (u / cols) | 0;
    const zu = filled[u];
    for (let k = 0; k < 8; k++) {
      const cc = c + NEIGHBOR_DC[k];
      const rr = r + NEIGHBOR_DR[k];
      if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) continue;
      const v = rr * cols + cc;
      if (dir[v] !== UNRESOLVED || filled[v] !== zu) continue;
      dir[v] = (k + 4) & 7; // from v back towards u
      queue[qt++] = v;
    }
  }
  for (let i = 0; i < size; i++) if (dir[i] === UNRESOLVED) dir[i] = -1; // unreachable remainder (no exit)
  return dir;
}

/**
 * Downstream neighbour index per cell.
 * @param {Int8Array} dir output of {@link d8FlowDirections}
 * @param {{cols:number, rows:number, size:number}} grid
 * @returns {Int32Array} downstream cell index, or -1 for terminal cells
 */
export function d8Downstream(dir, grid) {
  const { cols, size } = grid;
  const down = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    const k = dir[i];
    if (k < 0) {
      down[i] = -1;
      continue;
    }
    const c = (i % cols) + NEIGHBOR_DC[k];
    const r = ((i / cols) | 0) + NEIGHBOR_DR[k];
    down[i] = r * cols + c;
  }
  return down;
}

/**
 * Flow accumulation: for each cell the sum of `weights` of every cell draining through it (itself included).
 * With the default weights (1) this is the contributing-area cell count.
 * @param {Int8Array} dir output of {@link d8FlowDirections}
 * @param {{cols:number, rows:number, size:number}} grid
 * @param {ArrayLike<number>} [weights] per-cell source amount (e.g. runoff volume); default 1
 * @returns {Float32Array}
 */
export function flowAccumulation(dir, grid, weights) {
  const { size } = grid;
  const down = d8Downstream(dir, grid);
  const indeg = new Int32Array(size);
  for (let i = 0; i < size; i++) if (down[i] >= 0) indeg[down[i]]++;
  const acc = new Float64Array(size);
  if (weights) for (let i = 0; i < size; i++) acc[i] = weights[i];
  else acc.fill(1);
  const queue = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < size; i++) if (indeg[i] === 0) queue[qt++] = i;
  while (qh < qt) {
    const i = queue[qh++];
    const d = down[i];
    if (d < 0) continue;
    acc[d] += acc[i];
    if (--indeg[d] === 0) queue[qt++] = d;
  }
  return Float32Array.from(acc);
}

/**
 * For every cell, the terminal (outlet) cell its flow ends in; -1 when the path is cyclic.
 * @param {Int8Array} dir output of {@link d8FlowDirections}
 * @param {{cols:number, rows:number, size:number}} grid
 * @returns {Int32Array}
 */
export function catchmentOutlets(dir, grid) {
  const { size } = grid;
  const down = d8Downstream(dir, grid);
  const UNSET = -2;
  const VISIT = -3;
  const root = new Int32Array(size).fill(UNSET);
  const stack = new Int32Array(size);
  for (let s = 0; s < size; s++) {
    if (root[s] !== UNSET) continue;
    let j = s;
    let top = 0;
    let r;
    for (;;) {
      if (root[j] !== UNSET) {
        r = root[j];
        break;
      }
      if (down[j] < 0) {
        root[j] = j;
        r = j;
        break;
      }
      root[j] = VISIT;
      stack[top++] = j;
      j = down[j];
    }
    if (r === VISIT) r = -1;
    for (let k = 0; k < top; k++) root[stack[k]] = r;
  }
  return root;
}

/**
 * Cells visited following the flow from `start` (inclusive) until a terminal cell, a cycle or `maxLen`.
 * @param {Int32Array} downstream output of {@link d8Downstream}
 * @param {number} start cell index
 * @param {number} [maxLen=100000]
 * @returns {number[]}
 */
export function flowPath(downstream, start, maxLen = 100000) {
  const out = [];
  let i = start;
  while (i >= 0 && out.length < maxLen) {
    out.push(i);
    i = downstream[i];
  }
  return out;
}
