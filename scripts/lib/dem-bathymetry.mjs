/**
 * dem-bathymetry.mjs — offshore bathymetry supplement for the DEM (documented, switchable).
 *
 * Owner: DATA-DEM.
 *
 * WHY: the AWS Terrain Tiles carry coarse bathymetry (GEBCO / ETOPO1) only at LOW zoom levels. At z11…z14
 * the open sea is a FLAT 0 m (SRTM water mask clamp) — verified for this region: at 11.93 N, 79.90 E the
 * tiles give 0.0 m at z11–z14 but -11.4 m at z10, -11.1 m at z9, -11.6 m at z8, -12 m at z7 (and -30 m
 * at 80.0 E, -459 m at 80.1 E). The tsunami module needs real depth to compute wave speed c = sqrt(g h), so
 * the DEM builder replaces the flat-0 open-sea cells by the same dataset's z10 bathymetry.
 *
 * WHICH CELLS (all conditions must hold — land, lakes, lagoons and the river are never touched):
 *   1. the z14 area-averaged cell value is flat water: |v| <= SEA_EPS (0.05 m; Terrarium quantisation is
 *      1/256 m, so true sea cells are 0 ± 0.004);
 *   2. the cell is 4-connected, through such flat-water cells, to the grid boundary ("open sea" flood fill;
 *      an inland water body at 0 m that is not connected to the boundary is left alone);
 *   3. new value = min(0, interpolated z10 bathymetry) — this step can only deepen the sea, never raise it.
 *      Flat sea cells with no usable bathymetry stay at exactly 0 m (also snapping 0 ± 0.004 noise to 0).
 *
 * ARTEFACT GUARD (found by inspection, see report): the low-zoom composite tiles contain junk pixels in the
 * land/sea transition (e.g. -272, -386, -226 m between +40 m land and -0.3 m sea at 11.824 N, 79.806 E; the
 * same pixel is -386 m at z9). They would create fake 300 m deep pits along the shoreline. Therefore a z10
 * pixel is TRUSTED only if every one of the 16x16 z14 source pixels in its footprint is flat open water
 * (|v| <= SEA_EPS) — pixels that touch the coast, beach, surf zone, estuary or land are never used. The
 * interpolation (bilinear at the cell centre) uses only trusted corner pixels (weights renormalised); cells
 * with no trusted corner are filled by iterative neighbour averaging restricted to open-sea cells, and the
 * numbers of untrusted pixels / filled cells are reported.
 *
 * Resolution is coarse (GEBCO native ≈ 450 m, z10 pixel ≈ 150 m, bilinear-interpolated), accuracy is
 * of the order of metres to tens of metres. It is REAL data but NOT survey-grade; keep that caveat.
 */
import { lonToPixelX, latToPixelY } from './dem-grid.mjs';

export const SEA_EPS = 0.05;

/**
 * 4-connected flood fill from every grid-boundary cell that satisfies `pred`, through cells that satisfy it.
 * @returns {{mask:Uint8Array,count:number}}
 */
function floodFromBoundary(cols, rows, pred) {
  const mask = new Uint8Array(cols * rows);
  const stack = new Int32Array(cols * rows);
  let sp = 0;
  const push = (i) => {
    if (!mask[i] && pred(i)) {
      mask[i] = 1;
      stack[sp++] = i;
    }
  };
  for (let c = 0; c < cols; c++) { push(c); push((rows - 1) * cols + c); }
  for (let r = 0; r < rows; r++) { push(r * cols); push(r * cols + cols - 1); }
  let count = 0;
  while (sp > 0) {
    const i = stack[--sp];
    count++;
    const r = (i / cols) | 0;
    const c = i - r * cols;
    if (c > 0) push(i - 1);
    if (c < cols - 1) push(i + 1);
    if (r > 0) push(i - cols);
    if (r < rows - 1) push(i + cols);
  }
  return { mask, count };
}

/**
 * Open-sea mask: flat-water cells (|v| <= eps) 4-connected to any grid-boundary flat-water cell.
 * @returns {{mask:Uint8Array,count:number}}
 */
export function findOpenSea(data, cols, rows, eps = SEA_EPS) {
  return floodFromBoundary(cols, rows, (i) => Math.abs(data[i]) <= eps);
}

/**
 * Water-connected mask for statistics: cells with elevation <= maxElev (default 0 m) 4-connected to the grid
 * boundary — open sea PLUS the non-flat nearshore/surf-zone and estuary cells at or below mean sea level.
 * Everything else (including inland cells below 0 m that are not connected to the sea) counts as land.
 * @returns {{mask:Uint8Array,count:number}}
 */
export function findSeaConnectedWater(data, cols, rows, maxElev = 0) {
  return floodFromBoundary(cols, rows, (i) => data[i] <= maxElev);
}

/**
 * Which pixels of the low-zoom (bathymetry) mosaic are TRUSTED: all high-zoom source pixels inside the
 * footprint are valid and flat open water (|v| <= eps). Pixels whose footprint is not fully inside the
 * high-zoom mosaic are untrusted.
 * @returns {{trusted:Uint8Array, trustedCount:number, totalInside:number}}
 */
export function trustedBathymetryPixels(hiMosaic, hiZoom, loMosaic, loZoom, eps = SEA_EPS) {
  const f = 2 ** (hiZoom - loZoom);
  const W = loMosaic.width;
  const H = loMosaic.height;
  const trusted = new Uint8Array(W * H);
  let trustedCount = 0;
  let totalInside = 0;
  for (let j = 0; j < H; j++) {
    const hy0 = (j + loMosaic.originY) * f - hiMosaic.originY;
    if (hy0 < 0 || hy0 + f > hiMosaic.height) continue;
    for (let i = 0; i < W; i++) {
      const hx0 = (i + loMosaic.originX) * f - hiMosaic.originX;
      if (hx0 < 0 || hx0 + f > hiMosaic.width) continue;
      totalInside++;
      let ok = true;
      for (let y = 0; y < f && ok; y++) {
        const base = (hy0 + y) * hiMosaic.width + hx0;
        for (let x = 0; x < f; x++) {
          const v = hiMosaic.data[base + x];
          if (!(Math.abs(v) <= eps)) { ok = false; break; } // also rejects NaN
        }
      }
      if (ok && Number.isFinite(loMosaic.data[j * W + i])) {
        trusted[j * W + i] = 1;
        trustedCount++;
      }
    }
  }
  return { trusted, trustedCount, totalInside };
}

/**
 * Bilinear sample of a Terrarium mosaic at global pixel coordinates (X,Y) (pixel centres at +0.5), using
 * only TRUSTED corner pixels (weights renormalised). NaN if none of the four corners is usable.
 */
export function sampleTrustedBilinear(mosaic, trusted, X, Y) {
  const fx = X - mosaic.originX - 0.5;
  const fy = Y - mosaic.originY - 0.5;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= mosaic.width || y0 + 1 >= mosaic.height) return NaN;
  const tx = fx - x0;
  const ty = fy - y0;
  const W = mosaic.width;
  let sum = 0;
  let wsum = 0;
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const k = (y0 + dy) * W + x0 + dx;
      if (!trusted[k]) continue;
      const w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty);
      sum += w * mosaic.data[k];
      wsum += w;
    }
  }
  return wsum > 1e-9 ? sum / wsum : NaN;
}

/**
 * Apply the bathymetry supplement in place.
 * @param {object} o
 * @param {Float32Array} o.elev  z14 area-averaged DEM (modified in place)
 * @param {Uint8Array} o.seaMask from findOpenSea
 * @param {{west:number,north:number,cols:number,rows:number,dLon:number,dLat:number}} o.grid
 * @param {object} o.mosaic       Terrarium mosaic at zoom o.z (z10)
 * @param {Uint8Array} o.trusted  from trustedBathymetryPixels
 * @param {number} o.z
 * @returns {{seaCells:number, deepened:number, keptZero:number, filledFromNeighbours:number, minDepthM:number, meanDepthDeepenedM:number}}
 */
export function applyBathymetry({ elev, seaMask, grid, mosaic, trusted, z }) {
  const { cols, rows, west, north, dLon, dLat } = grid;
  const b = new Float32Array(cols * rows).fill(NaN);
  let seaCells = 0;
  for (let r = 0; r < rows; r++) {
    const Y = latToPixelY(north - (r + 0.5) * dLat, z);
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (!seaMask[i]) continue;
      seaCells++;
      b[i] = sampleTrustedBilinear(mosaic, trusted, lonToPixelX(west + (c + 0.5) * dLon, z), Y);
    }
  }

  // Masked diffusion fill: sea cells without trusted data take the mean of their already-valid sea neighbours.
  let filled = 0;
  for (;;) {
    const updates = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (!seaMask[i] || b[i] === b[i]) continue;
        let s = 0, n = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= rows) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc;
            if ((dr === 0 && dc === 0) || cc < 0 || cc >= cols) continue;
            const j = rr * cols + cc;
            if (seaMask[j] && b[j] === b[j]) { s += b[j]; n++; }
          }
        }
        if (n > 0) updates.push(i, s / n);
      }
    }
    if (updates.length === 0) break;
    for (let u = 0; u < updates.length; u += 2) b[updates[u]] = updates[u + 1];
    filled += updates.length / 2;
  }

  let deepened = 0, keptZero = 0, minDepth = 0, sumDeep = 0;
  for (let i = 0; i < b.length; i++) {
    if (!seaMask[i]) continue;
    const v = b[i];
    if (v === v && v < 0) {
      elev[i] = v;
      deepened++;
      sumDeep += v;
      if (v < minDepth) minDepth = v;
    } else {
      elev[i] = 0;
      keptZero++;
    }
  }
  return { seaCells, deepened, keptZero, filledFromNeighbours: filled, minDepthM: minDepth, meanDepthDeepenedM: deepened ? sumDeep / deepened : 0 };
}
