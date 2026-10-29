/**
 * dem-preview.mjs — hillshade + hypsometric preview PNG of the baked DEM (QA artefact, not a data product).
 *
 * Owner: DATA-DEM.
 *
 * Rendering rules (documented so the picture can be audited):
 *  - north is UP, east is RIGHT (rows are written in grid order, row 0 = north) — no flipping;
 *  - open-sea cells (waterMask, else elevation <= 0 m) are drawn as water (blue, darker with depth), all
 *    other cells as land (green -> yellow-brown -> brown -> grey with height); inland lakes are NOT tinted
 *    — they show up as perfectly flat (unshaded) patches;
 *  - hillshade: Horn gradient on elevation * VERT_EXAG, sun azimuth 315 deg, altitude 45 deg.
 *    The coastal plain is so flat (slopes << 1 deg) that a vertical exaggeration of 12x is applied
 *    to the SHADING ONLY so that relief is visible; colours always come from the true elevation;
 *  - optional numbered markers (1..9) with a 3x5 bitmap font mark the QA check points.
 */
import fs from 'node:fs';
import path from 'node:path';
import pngjs from 'pngjs';

const { PNG } = pngjs;

export const VERT_EXAG = 12;

const LAND_RAMP = [
  [0, [176, 214, 140]],
  [3, [150, 200, 118]],
  [8, [112, 176, 92]],
  [15, [86, 156, 80]],
  [30, [150, 168, 78]],
  [50, [196, 164, 80]],
  [80, [170, 124, 64]],
  [130, [138, 98, 62]],
  [250, [190, 180, 170]],
];
const SEA_RAMP = [
  [0, [128, 196, 238]],
  [5, [92, 160, 220]],
  [15, [58, 118, 195]],
  [40, [32, 80, 160]],
  [100, [16, 44, 108]],
  [300, [8, 20, 70]],
];

function ramp(stops, v) {
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [v0, c0] = stops[i - 1];
      const [v1, c1] = stops[i];
      const t = (v - v0) / (v1 - v0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return stops[stops.length - 1][1];
}

const FONT = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'],
  8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'],
};

function setPx(png, x, y, rgb) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const k = (y * png.width + x) * 4;
  png.data[k] = rgb[0]; png.data[k + 1] = rgb[1]; png.data[k + 2] = rgb[2]; png.data[k + 3] = 255;
}

function drawDigit(png, ch, x, y, s, rgb) {
  const g = FONT[ch];
  for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) {
    if (g[j][i] === '1') for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) setPx(png, x + i * s + a, y + j * s + b, rgb);
  }
}

function drawMarker(png, cx, cy, label) {
  const arm = 7;
  for (const [col, off] of [[[0, 0, 0], 1], [[255, 0, 255], 0]]) {
    for (let d = -arm; d <= arm; d++) {
      for (let t = -off; t <= off; t++) {
        setPx(png, cx + d, cy + t, col);
        setPx(png, cx + t, cy + d, col);
      }
    }
  }
  const text = String(label);
  for (let n = 0; n < text.length; n++) {
    const x = cx + arm + 3 + n * 8;
    const y = cy - 12;
    drawDigit(png, text[n], x + 1, y + 1, 2, [0, 0, 0]);
    drawDigit(png, text[n], x, y, 2, [255, 255, 255]);
  }
}

/**
 * Render the preview.
 * @param {object} o
 * @param {Float32Array} o.elev
 * @param {{cols:number,rows:number,west:number,north:number,dLon:number,dLat:number}} o.grid
 * @param {number} o.cellMx  cell width in metres
 * @param {number} o.cellMy  cell height in metres
 * @param {Array<{label:string|number,lon:number,lat:number}>} [o.markers]
 * @param {Uint8Array} [o.waterMask] 1 = draw as water (default: elevation <= 0)
 * @param {string} o.outPath
 * @param {number} [o.scale=1]  integer pixel replication factor
 * @returns {{width:number,height:number,bytes:number}}
 */
export function writePreview({ elev, grid, cellMx, cellMy, markers = [], waterMask = null, outPath, scale = 1 }) {
  const { cols, rows } = grid;
  const W = cols * scale;
  const H = rows * scale;
  const png = new PNG({ width: W, height: H });
  const at = (c, r) => elev[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
  const az = (315 * Math.PI) / 180;
  const alt = (45 * Math.PI) / 180;
  const Lx = Math.sin(az) * Math.cos(alt);
  const Ly = Math.cos(az) * Math.cos(alt);
  const Lz = Math.sin(alt);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = at(c - 1, r - 1), b = at(c, r - 1), cc = at(c + 1, r - 1);
      const d = at(c - 1, r), f = at(c + 1, r);
      const g = at(c - 1, r + 1), h = at(c, r + 1), i = at(c + 1, r + 1);
      const dzdx = ((cc + 2 * f + i) - (a + 2 * d + g)) / (8 * cellMx); // east minus west
      const dzdy = ((a + 2 * b + cc) - (g + 2 * h + i)) / (8 * cellMy); // north minus south
      const nx = -dzdx * VERT_EXAG, ny = -dzdy * VERT_EXAG, nz = 1;
      const nl = Math.hypot(nx, ny, nz);
      const shade = (nx * Lx + ny * Ly + nz * Lz) / nl; // flat ground -> sin(alt) = 0.707
      const e = elev[r * cols + c];
      const water = waterMask ? waterMask[r * cols + c] === 1 : e <= 0;
      const base = water ? ramp(SEA_RAMP, -e) : ramp(LAND_RAMP, e);
      let k = Math.max(0.3, Math.min(1.5, shade / Lz));
      if (water) k = 1 + (k - 1) * 0.25;
      const rgb = [Math.min(255, base[0] * k), Math.min(255, base[1] * k), Math.min(255, base[2] * k)];
      for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) setPx(png, c * scale + sx, r * scale + sy, rgb);
    }
  }
  for (const m of markers) {
    const px = Math.round(((m.lon - grid.west) / grid.dLon) * scale);
    const py = Math.round(((grid.north - m.lat) / grid.dLat) * scale);
    drawMarker(png, px, py, m.label);
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const buf = PNG.sync.write(png);
  fs.writeFileSync(outPath, buf);
  return { width: W, height: H, bytes: buf.length };
}
