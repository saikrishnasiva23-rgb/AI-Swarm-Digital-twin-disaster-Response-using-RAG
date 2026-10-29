/**
 * dem-resample.mjs — decode Terrarium PNG tiles, mosaic them, and area-average onto the canonical grid.
 *
 * Owner: DATA-DEM.
 *
 * Decoding (Mapzen/AWS "Terrarium" encoding, 8-bit RGB):
 *     elevation_m = (R * 256 + G + B / 256) - 32768
 * A pixel is NODATA when the PNG alpha is 0, when it decodes to a physically impossible value
 * (< -11 500 m or > 9 000 m, e.g. the all-zero RGB sentinel = -32768 m), or when its whole tile is missing.
 *
 * Resampling: every canonical cell [lon0,lon1]x[lat0,lat1] maps to an axis-aligned rectangle in Web
 * Mercator pixel space (X depends only on lon, Y only on lat), so the exact box filter is separable:
 * each source pixel contributes with weight = (overlap in X) * (overlap in Y), fractional at the cell edges.
 * NODATA pixels are skipped and the average is taken over the valid weight only. A cell with no valid
 * source pixel at all is NaN and is later filled from its neighbours (`fillNoData`); both situations are
 * counted and reported by the caller — nothing is filled silently.
 */
import fs from 'node:fs';
import pngjs from 'pngjs';
import { TILE_SIZE, lonToPixelX, latToPixelY } from './dem-grid.mjs';

const { PNG } = pngjs;

export const MIN_VALID_ELEV = -11500;
export const MAX_VALID_ELEV = 9000;

/**
 * Decode all tiles of `range` into one big Float32 mosaic (NaN = NODATA).
 * @param {{z:number,xMin:number,xMax:number,yMin:number,yMax:number,nx:number,ny:number}} range
 * @param {Map<string,string|null>} tiles  "x,y" -> PNG path | null (missing)
 * @returns {{data:Float32Array,width:number,height:number,originX:number,originY:number,nodataPixels:number,missingTiles:number}}
 */
export function buildMosaic(range, tiles) {
  const width = range.nx * TILE_SIZE;
  const height = range.ny * TILE_SIZE;
  const data = new Float32Array(width * height).fill(NaN);
  let nodataPixels = 0;
  let missingTiles = 0;

  for (let ty = range.yMin; ty <= range.yMax; ty++) {
    for (let tx = range.xMin; tx <= range.xMax; tx++) {
      const file = tiles.get(`${tx},${ty}`);
      const ox = (tx - range.xMin) * TILE_SIZE;
      const oy = (ty - range.yMin) * TILE_SIZE;
      if (!file) {
        missingTiles++;
        nodataPixels += TILE_SIZE * TILE_SIZE;
        continue;
      }
      const png = PNG.sync.read(fs.readFileSync(file));
      if (png.width !== TILE_SIZE || png.height !== TILE_SIZE) {
        throw new Error(`tile ${range.z}/${tx}/${ty}: expected ${TILE_SIZE}x${TILE_SIZE}, got ${png.width}x${png.height}`);
      }
      const px = png.data; // RGBA
      for (let j = 0; j < TILE_SIZE; j++) {
        const rowBase = (oy + j) * width + ox;
        for (let i = 0; i < TILE_SIZE; i++) {
          const k = (j * TILE_SIZE + i) * 4;
          let v = px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
          if (px[k + 3] === 0 || v < MIN_VALID_ELEV || v > MAX_VALID_ELEV) {
            v = NaN;
            nodataPixels++;
          }
          data[rowBase + i] = v;
        }
      }
    }
  }
  return { data, width, height, originX: range.xMin * TILE_SIZE, originY: range.yMin * TILE_SIZE, nodataPixels, missingTiles };
}

/**
 * For each of `n` cells along one axis, the fractional source-pixel weights of a box filter.
 * @param {(k:number)=>number} edgePx  pixel coordinate (mosaic-local) of cell edge k, k = 0..n
 * @param {number} n  number of cells
 * @param {number} limit  mosaic size along the axis (pixels)
 * @returns {{start:Int32Array,len:Int32Array,w:Float32Array,offset:Int32Array}} flat CSR-like weights
 */
function axisWeights(edgePx, n, limit) {
  const start = new Int32Array(n);
  const len = new Int32Array(n);
  const offset = new Int32Array(n + 1);
  const wList = [];
  for (let c = 0; c < n; c++) {
    const a = Math.min(edgePx(c), edgePx(c + 1));
    const b = Math.max(edgePx(c), edgePx(c + 1));
    const i0 = Math.floor(a);
    const i1 = Math.ceil(b) - 1;
    if (i0 < 0 || i1 >= limit) throw new Error(`axisWeights: cell ${c} falls outside the mosaic (${a.toFixed(2)}..${b.toFixed(2)} of ${limit})`);
    start[c] = i0;
    len[c] = i1 - i0 + 1;
    offset[c] = wList.length;
    for (let i = i0; i <= i1; i++) {
      const w = Math.min(b, i + 1) - Math.max(a, i);
      wList.push(w > 0 ? w : 0);
    }
  }
  offset[n] = wList.length;
  return { start, len, w: Float32Array.from(wList), offset };
}

/**
 * Area-average the mosaic onto the canonical grid (row 0 = north, col 0 = west).
 * @param {ReturnType<typeof buildMosaic>} mosaic
 * @param {{west:number,north:number,cols:number,rows:number,dLon:number,dLat:number}} grid
 * @param {number} z  tile zoom of the mosaic
 * @returns {{data:Float32Array, noValidCells:number, partialCells:number, meanSourcePixels:number}}
 *   NaN in `data` = cell without any valid source pixel (to be filled by `fillNoData`).
 */
export function resampleToGrid(mosaic, grid, z) {
  const { cols, rows, west, north, dLon, dLat } = grid;
  const xs = axisWeights((c) => lonToPixelX(west + c * dLon, z) - mosaic.originX, cols, mosaic.width);
  const ys = axisWeights((r) => latToPixelY(north - r * dLat, z) - mosaic.originY, rows, mosaic.height);

  const out = new Float32Array(cols * rows);
  const src = mosaic.data;
  const W = mosaic.width;
  let noValidCells = 0;
  let partialCells = 0;
  let pixelTotal = 0;

  for (let r = 0; r < rows; r++) {
    const yStart = ys.start[r];
    const yLen = ys.len[r];
    const yOff = ys.offset[r];
    for (let c = 0; c < cols; c++) {
      const xStart = xs.start[c];
      const xLen = xs.len[c];
      const xOff = xs.offset[c];
      let sum = 0;
      let wValid = 0;
      let wAll = 0;
      for (let j = 0; j < yLen; j++) {
        const wy = ys.w[yOff + j];
        if (wy === 0) continue;
        const base = (yStart + j) * W + xStart;
        for (let i = 0; i < xLen; i++) {
          const w = wy * xs.w[xOff + i];
          if (w === 0) continue;
          wAll += w;
          const v = src[base + i];
          if (v === v) { // not NaN
            sum += w * v;
            wValid += w;
          }
        }
      }
      pixelTotal += wAll;
      const idx = r * cols + c;
      if (wValid > 0) {
        out[idx] = sum / wValid;
        if (wValid < wAll * 0.999) partialCells++;
      } else {
        out[idx] = NaN;
        noValidCells++;
      }
    }
  }
  return { data: out, noValidCells, partialCells, meanSourcePixels: pixelTotal / (cols * rows) };
}

/**
 * Fill NaN cells from their valid 8-neighbours (iterative dilation; each pass uses only the values that
 * were valid at the start of the pass, so the result is independent of scan order).
 * @param {Float32Array} data  modified in place
 * @returns {{filled:number, passes:number}}
 */
export function fillNoData(data, cols, rows) {
  let remaining = 0;
  for (let i = 0; i < data.length; i++) if (data[i] !== data[i]) remaining++;
  if (remaining === data.length) throw new Error('fillNoData: the whole grid is NODATA');
  const initial = remaining;
  let passes = 0;
  while (remaining > 0) {
    const updates = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (data[i] === data[i]) continue;
        let s = 0;
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= rows) continue;
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const cc = c + dc;
            if (cc < 0 || cc >= cols) continue;
            const v = data[rr * cols + cc];
            if (v === v) { s += v; n++; }
          }
        }
        if (n > 0) updates.push(i, s / n);
      }
    }
    if (updates.length === 0) throw new Error('fillNoData: no progress');
    for (let u = 0; u < updates.length; u += 2) data[updates[u]] = updates[u + 1];
    remaining -= updates.length / 2;
    passes++;
  }
  return { filled: initial, passes };
}

/** min / max / mean (Float64 accumulation) of a field that contains no NaN. */
export function fieldStats(data) {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return { min, max, mean: sum / data.length };
}

/**
 * Bilinear sample of a canonical-grid field at (lon,lat), cell-centre convention, clamped at the edges.
 * (Same convention as the runtime `Grid.sample`.)
 */
export function sampleBilinear(data, grid, lon, lat) {
  const { cols, rows, west, north, dLon, dLat } = grid;
  const fx = (lon - west) / dLon - 0.5;
  const fy = (north - lat) / dLat - 0.5;
  const x0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
  const x1 = Math.min(cols - 1, x0 + 1);
  const y1 = Math.min(rows - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const a = data[y0 * cols + x0];
  const b = data[y0 * cols + x1];
  const c = data[y1 * cols + x0];
  const d = data[y1 * cols + x1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
