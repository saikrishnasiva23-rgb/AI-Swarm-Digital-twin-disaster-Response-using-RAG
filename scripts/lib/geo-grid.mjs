/**
 * DATA-BUILD-GEO — canonical-grid helpers (Node, no deps): bilinear sampling, scanline polygon rasterisation,
 * buffered-line rasterisation, morphology and connected components.
 *
 * Grid convention (ARCHITECTURE 3): `grid` comes from terrain/dem.json; row 0 is the NORTH row, col 0 the WEST
 * column, idx = row*cols + col; a cell value represents the cell CENTRE
 * (lon = west + (col+0.5)·dLon, lat = north − (row+0.5)·dLat).
 * Rasterisation rule: a cell belongs to a polygon iff its CENTRE is inside (even-odd over all rings).
 */
import { kx, KY, distPointSegM } from './geo-geom.mjs';

export const cellLon = (g, c) => g.west + (c + 0.5) * g.dLon;
export const cellLat = (g, r) => g.north - (r + 0.5) * g.dLat;
/** Cell index of a point, -1 outside. */
export function cellIndex(g, lon, lat) {
  const c = Math.floor((lon - g.west) / g.dLon);
  const r = Math.floor((g.north - lat) / g.dLat);
  if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return -1;
  return r * g.cols + c;
}

/** Bilinear sample with cell-centre registration, clamped at the edges. */
export function sampleBilinear(g, field, lon, lat) {
  const fx = (lon - g.west) / g.dLon - 0.5;
  const fy = (g.north - lat) / g.dLat - 0.5;
  const x0 = Math.max(0, Math.min(g.cols - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(g.rows - 1, Math.floor(fy)));
  const x1 = Math.min(g.cols - 1, x0 + 1);
  const y1 = Math.min(g.rows - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const v = (c, r) => field[r * g.cols + c];
  return (v(x0, y0) * (1 - tx) + v(x1, y0) * tx) * (1 - ty) + (v(x0, y1) * (1 - tx) + v(x1, y1) * tx) * ty;
}

/**
 * Scanline-fill polygon rings (even-odd) into `out` at cell centres.
 * @param {object} g grid
 * @param {number[][][]} rings outer + holes (closed rings of [lon,lat])
 * @param {Uint8Array|Float32Array|Int32Array} out
 * @param {number|((idx:number, prev:number)=>number)} value constant or function(idx, previous) → new value
 * @returns {number} number of cells written
 */
export function rasterizeRings(g, rings, out, value) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const r of rings) for (const p of r) { if (p[1] < minLat) minLat = p[1]; if (p[1] > maxLat) maxLat = p[1]; }
  const r0 = Math.max(0, Math.ceil((g.north - maxLat) / g.dLat - 0.5));
  const r1 = Math.min(g.rows - 1, Math.floor((g.north - minLat) / g.dLat - 0.5));
  const xs = [];
  let n = 0;
  const fn = typeof value === 'function' ? value : null;
  for (let row = r0; row <= r1; row++) {
    const y = cellLat(g, row);
    xs.length = 0;
    for (const ring of rings) {
      for (let i = 0, m = ring.length, j = m - 1; i < m; j = i++) {
        const yi = ring[i][1];
        const yj = ring[j][1];
        if ((yi > y) !== (yj > y)) xs.push(ring[i][0] + ((y - yi) * (ring[j][0] - ring[i][0])) / (yj - yi));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - g.west) / g.dLon - 0.5));
      const c1 = Math.min(g.cols - 1, Math.ceil((xs[k + 1] - g.west) / g.dLon - 0.5) - 1);
      const base = row * g.cols;
      for (let c = c0; c <= c1; c++) {
        out[base + c] = fn ? fn(base + c, out[base + c]) : value;
        n++;
      }
    }
  }
  return n;
}

/**
 * Mark every cell whose centre lies within `bufferM` metres of the polyline.
 * @returns {number} cells written
 */
export function rasterizeLineBuffer(g, coords, bufferM, out, value) {
  let n = 0;
  for (let i = 1; i < coords.length; i++) {
    const [ax, ay] = coords[i - 1];
    const [bx, by] = coords[i];
    const lat = (ay + by) / 2;
    const bdx = bufferM / kx(lat);
    const bdy = bufferM / KY;
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - bdx - g.west) / g.dLon));
    const c1 = Math.min(g.cols - 1, Math.floor((Math.max(ax, bx) + bdx - g.west) / g.dLon));
    const r0 = Math.max(0, Math.floor((g.north - Math.max(ay, by) - bdy) / g.dLat));
    const r1 = Math.min(g.rows - 1, Math.floor((g.north - Math.min(ay, by) + bdy) / g.dLat));
    for (let r = r0; r <= r1; r++) {
      const y = cellLat(g, r);
      for (let c = c0; c <= c1; c++) {
        if (out[r * g.cols + c] === value) continue;
        if (distPointSegM(cellLon(g, c), y, ax, ay, bx, by) <= bufferM) {
          out[r * g.cols + c] = value;
          n++;
        }
      }
    }
  }
  return n;
}

/** Binary dilation with a (2r+1)² square structuring element (separable). */
export function dilate(g, mask, r) {
  const { cols, rows } = g;
  const tmp = new Uint8Array(mask.length);
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < rows; y++) {
    const b = y * cols;
    for (let x = 0; x < cols; x++) {
      let v = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(cols - 1, x + r) && !v; k++) v = mask[b + k];
      tmp[b + x] = v ? 1 : 0;
    }
  }
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      let v = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(rows - 1, y + r) && !v; k++) v = tmp[k * cols + x];
      out[y * cols + x] = v ? 1 : 0;
    }
  }
  return out;
}

/** Binary erosion with a (2r+1)² square structuring element (outside the grid counts as set, so edges don't erode). */
export function erode(g, mask, r) {
  const inv = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) inv[i] = mask[i] ? 0 : 1;
  const d = dilate(g, inv, r);
  for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

/**
 * 8-connected component labelling of a binary mask.
 * @returns {{labels:Int32Array, sizes:number[]}} labels: -1 for unset cells, else component index
 */
export function components(g, mask, connectivity = 8) {
  const { cols, rows } = g;
  const labels = new Int32Array(mask.length).fill(-1);
  const sizes = [];
  const stack = new Int32Array(mask.length);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || labels[i] >= 0) continue;
    const id = sizes.length;
    let sp = 0;
    stack[sp++] = i;
    labels[i] = id;
    let size = 0;
    while (sp) {
      const j = stack[--sp];
      size++;
      const x = j % cols;
      const y = (j - x) / cols;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          if (connectivity === 4 && dx && dy) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) continue;
          const k = yy * cols + xx;
          if (mask[k] && labels[k] < 0) { labels[k] = id; stack[sp++] = k; }
        }
      }
    }
    sizes.push(size);
  }
  return { labels, sizes };
}

/** Histogram of a Uint8 raster as {value: count}. */
export function histogram(arr) {
  const h = {};
  for (let i = 0; i < arr.length; i++) h[arr[i]] = (h[arr[i]] || 0) + 1;
  return h;
}
