/**
 * DATA-DEM tests — run against the REAL baked DEM in public/geographic_data/terrain (not toy data), plus a few
 * tiny synthetic unit tests of the resampling library.
 *
 *   npx vitest run tests/data/dem.test.js
 *
 * Independence: the grid formula, bilinear sampler and Mercator maths are re-implemented here on purpose, so a
 * bug in scripts/lib/* cannot silently cancel itself out. Known-point ranges are physical plausibility bounds
 * (SRTM is only good to ±10–16 m), not tight regression values.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';
import { canonicalGrid, tileRange, lonToPixelX, latToPixelY, pixelXToLon, pixelYToLat, TILE_SIZE } from '../../scripts/lib/dem-grid.mjs';
import { buildMosaic, resampleToGrid, fillNoData, fieldStats } from '../../scripts/lib/dem-resample.mjs';
import { findOpenSea, trustedBathymetryPixels, applyBathymetry } from '../../scripts/lib/dem-bathymetry.mjs';

const { PNG } = pngjs;
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p));
const readJson = (...p) => JSON.parse(read(...p).toString('utf8'));
// DEM_TEST_DIR lets QA point the suite at an alternative terrain directory (used to prove the tests catch bad data).
const TERRAIN_DIR = process.env.DEM_TEST_DIR ? path.resolve(process.env.DEM_TEST_DIR) : path.join(ROOT, 'public', 'geographic_data', 'terrain');

let region, dem, f32, cols, rows;

/** Independent bilinear sampler (cell-centre convention, clamped). */
function sample(lon, lat) {
  const fx = (lon - dem.bbox.west) / dem.dLon - 0.5;
  const fy = (dem.bbox.north - lat) / dem.dLat - 0.5;
  const x0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
  const x1 = Math.min(cols - 1, x0 + 1);
  const y1 = Math.min(rows - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const g = (c, r) => f32[r * cols + c];
  return (g(x0, y0) * (1 - tx) + g(x1, y0) * tx) * (1 - ty) + (g(x0, y1) * (1 - tx) + g(x1, y1) * tx) * ty;
}
const rowOfLat = (lat) => Math.min(rows - 1, Math.max(0, Math.floor((dem.bbox.north - lat) / dem.dLat)));
const colOfLon = (lon) => Math.min(cols - 1, Math.max(0, Math.floor((lon - dem.bbox.west) / dem.dLon)));
/** Longitude of the shoreline at `lat`: scanning west-ward from the east edge, first place where land (3-cell mean > 0.5 m) starts. */
function coastLon(lat) {
  const r = rowOfLat(lat);
  for (let c = cols - 2; c >= 1; c--) {
    const m = (f32[r * cols + c - 1] + f32[r * cols + c] + f32[r * cols + c + 1]) / 3;
    if (m > 0.5) return dem.bbox.west + (c + 1) * dem.dLon;
  }
  return NaN;
}

beforeAll(() => {
  region = readJson('config', 'region.json');
  dem = JSON.parse(fs.readFileSync(path.join(TERRAIN_DIR, 'dem.json'), 'utf8'));
  const buf = fs.readFileSync(path.join(TERRAIN_DIR, 'dem.bin'));
  ({ cols, rows } = dem);
  // Explicit little-endian decode (independent of host endianness).
  f32 = new Float32Array(buf.length / 4);
  for (let i = 0; i < f32.length; i++) f32[i] = buf.readFloatLE(i * 4);
});

describe('canonical grid (ARCHITECTURE §3)', () => {
  it('matches the documented size formula applied to region.json regions.sim', () => {
    const { west, south, east, north } = region.regions.sim;
    const cellMeters = region.grid.cellMeters;
    const phiC = (south + north) / 2;
    const expCols = Math.round(((east - west) * 111320 * Math.cos((phiC * Math.PI) / 180)) / cellMeters);
    const expRows = Math.round(((north - south) * 110574) / cellMeters);
    expect(dem.cols).toBe(expCols);
    expect(dem.rows).toBe(expRows);
    expect(dem.cellMeters).toBe(cellMeters);
    expect(dem.bbox).toEqual({ west, south, east, north });
    expect(dem.dLon).toBeCloseTo((east - west) / expCols, 12);
    expect(dem.dLat).toBeCloseTo((north - south) / expRows, 12);
    expect(dem.rowOrder).toBe('north-to-south');
    // library agrees with the independent formula
    const g = canonicalGrid(region.regions.sim, cellMeters);
    expect([g.cols, g.rows]).toEqual([expCols, expRows]);
  });

  it('cells are ~40 m on the ground', () => {
    const mx = dem.dLon * 111320 * Math.cos((11.94 * Math.PI) / 180);
    const my = dem.dLat * 110574;
    expect(mx).toBeGreaterThan(39);
    expect(mx).toBeLessThan(41);
    expect(my).toBeGreaterThan(39);
    expect(my).toBeLessThan(41);
  });
});

describe('dem.json elevation block (ARCHITECTURE §5.7)', () => {
  it('has the contract fields and honest classification', () => {
    const e = dem.elevation;
    expect(e.file).toBe('terrain/dem.bin');
    expect(e.encoding).toBe('float32-le');
    expect(e.unit).toBe('m');
    expect(e.noData).toBe(-9999);
    expect(e.classification).toBe('REAL');
    expect(e.source).toMatch(/AWS Terrain Tiles \(Terrarium\) z14/);
    expect(typeof e.accuracyNote).toBe('string');
    expect(e.accuracyNote).toMatch(/SRTM/);
    expect(Number.isFinite(e.stats.min) && Number.isFinite(e.stats.max) && Number.isFinite(e.stats.mean)).toBe(true);
  });

  it('declared stats equal the stats recomputed from dem.bin', () => {
    const s = fieldStats(f32);
    expect(dem.elevation.stats.min).toBeCloseTo(s.min, 2);
    expect(dem.elevation.stats.max).toBeCloseTo(s.max, 2);
    expect(dem.elevation.stats.mean).toBeCloseTo(s.mean, 2);
  });

  it('manifest fragment is consistent with dem.json', () => {
    const frag = readJson('data-raw', 'parts', 'build-dem.json');
    const d = frag.datasets.dem;
    expect(d.file).toBe('terrain/dem.json');
    expect(d.kind).toBe('json');
    expect(d.classification).toBe('REAL');
    expect(d.featureCount).toBe(cols * rows);
    expect(d.bbox).toEqual([dem.bbox.west, dem.bbox.south, dem.bbox.east, dem.bbox.north]);
    expect(d.license).toMatch(/SRTM/);
    expect(d.license).toMatch(/GEBCO|ETOPO/);
    expect(d.source).toMatch(/Terrain Tiles/);
  });

  it('tile cache covers the documented tile range with nothing silently missing', () => {
    const idx = readJson('data-raw', 'terrain', 'tiles-index.json');
    const range = tileRange(region.regions.sim, region.terrain.zoom, 1);
    expect(idx.tileCount).toBe(range.count);
    expect(idx.zoom).toBe(region.terrain.zoom);
    let present = 0;
    for (let y = range.yMin; y <= range.yMax; y++) {
      for (let x = range.xMin; x <= range.xMax; x++) {
        if (fs.existsSync(path.join(ROOT, 'data-raw', 'terrain', 'tiles', String(range.z), String(x), `${y}.png`))) present++;
      }
    }
    expect(present + idx.missingTiles.length).toBe(range.count);
    expect(dem.elevation.processing.missingTiles).toBe(idx.missingTiles.length);
  });
});

describe('dem.bin integrity', () => {
  it('file size is exactly cols*rows*4 bytes', () => {
    const st = fs.statSync(path.join(TERRAIN_DIR, 'dem.bin'));
    expect(st.size).toBe(cols * rows * 4);
    expect(f32.length).toBe(cols * rows);
  });

  it('contains no NaN / Infinity / noData sentinel and stays in a physically sane range', () => {
    let bad = 0;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < f32.length; i++) {
      const v = f32[i];
      if (!Number.isFinite(v) || v === -9999) bad++;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    expect(bad).toBe(0);
    expect(min).toBeGreaterThan(-150); // would catch the -270…-390 m junk pixels of the low-zoom tiles
    expect(max).toBeLessThan(150); // Puducherry region: highest ground is a few tens of metres
    expect(max).toBeGreaterThan(40); // …but there IS relief (Auroville/Villianur uplands)
  });

  it('has realistic relief: noisy-but-not-white-noise SRTM texture, no huge cell-to-cell cliffs on land', () => {
    let sum = 0;
    let n = 0;
    let cliffs = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = f32[r * cols + c];
        const b = f32[r * cols + c + 1];
        if (a > 3 && b > 3) {
          const d = Math.abs(a - b);
          sum += d;
          n++;
          if (d > 15) cliffs++;
        }
      }
    }
    const meanStep = sum / n;
    expect(meanStep).toBeGreaterThan(0.2);
    expect(meanStep).toBeLessThan(3);
    expect(cliffs / n).toBeLessThan(0.0005);
  });
});

describe('orientation (no flipped rows / columns)', () => {
  it('sea is on the EAST: east strip is sea, west strip is land', () => {
    const rowFrom = Math.floor(rows * 0.25); // skip the northernmost quarter where the coast reaches the east edge
    let eastSea = 0, eastN = 0, westSea = 0, westN = 0;
    for (let r = rowFrom; r < rows; r++) {
      for (let c = Math.floor(cols * 0.95); c < cols; c++) { eastN++; if (f32[r * cols + c] <= 0.05) eastSea++; }
      for (let c = 0; c < Math.floor(cols * 0.25); c++) { westN++; if (f32[r * cols + c] <= 0.05) westSea++; }
    }
    expect(eastSea / eastN).toBeGreaterThan(0.99);
    expect(westSea / westN).toBeLessThan(0.001);
  });

  it('coast runs NNE–SSW: the shoreline lies further EAST in the north than in the south (north row = row 0)', () => {
    const north = coastLon(12.04);
    const south = coastLon(11.84);
    expect(north - south).toBeGreaterThan(0.04); // observed ≈ 0.063° (the real coast bears ≈ 20° east of north)
    expect(north - south).toBeLessThan(0.1);
    // monotone trend over several latitudes (guards against a vertical flip)
    const lons = [11.82, 11.88, 11.94, 12.0, 12.06].map(coastLon);
    for (let i = 1; i < lons.length; i++) expect(lons[i]).toBeGreaterThan(lons[i - 1]);
  });

  it('the shoreline at the Puducherry promenade is where the real beach is (within 600 m)', () => {
    const lon = coastLon(11.934);
    expect(Math.abs(lon - 79.8365) * 111320 * Math.cos((11.934 * Math.PI) / 180)).toBeLessThan(600);
  });

  it('land rises towards the WEST/NORTH-WEST (mean elevation west third > coastal third)', () => {
    const mean = (c0, c1, r0, r1) => {
      let s = 0, n = 0;
      for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) { const v = f32[r * cols + c]; if (v > 0.5) { s += v; n++; } }
      return s / n;
    };
    const westMean = mean(0, Math.floor(cols / 3), Math.floor(rows * 0.3), rows);
    const coastalMean = mean(Math.floor(cols * 0.62), Math.floor(cols * 0.72), Math.floor(rows * 0.45), rows);
    expect(westMean).toBeGreaterThan(coastalMean);
  });
});

describe('known points (bilinear, plausibility bounds)', () => {
  const land = [
    ['JIPMER', 11.9512, 79.8009, 5, 60],
    ['Bharathi Park (white town)', 11.9361, 79.83, 0, 25],
    ['Auroville plateau', 12.005, 79.81, 20, 90],
    ['Far-west inland', 11.92, 79.63, 5, 60],
    ['Promenade / Rock Beach', 11.934, 79.8365, -3, 15],
    ['Ariyankuppam river mouth', 11.87, 79.82, -3, 10],
  ];
  for (const [name, lat, lon, lo, hi] of land) {
    it(`${name}: elevation in [${lo}, ${hi}] m`, () => {
      const e = sample(lon, lat);
      expect(e).toBeGreaterThanOrEqual(lo);
      expect(e).toBeLessThanOrEqual(hi);
    });
  }

  it('the coastal plain is low and inland is higher: promenade < JIPMER < Auroville', () => {
    expect(sample(79.8365, 11.934)).toBeLessThan(sample(79.8009, 11.9512));
    expect(sample(79.8009, 11.9512)).toBeLessThan(sample(79.81, 12.005));
  });

  it('open-sea points are <= 0 m (and below ~-3 m offshore when bathymetry was applied)', () => {
    const pts = [[11.93, 79.9], [11.9, 79.91], [12.0, 79.91], [11.85, 79.91], [11.82, 79.88]];
    for (const [lat, lon] of pts) {
      const e = sample(lon, lat);
      expect(e).toBeLessThanOrEqual(0.05);
      if (dem.elevation.processing.bathymetry.applied) {
        expect(e).toBeLessThan(-3);
        expect(e).toBeGreaterThan(-100);
      }
    }
  });

  it('sea deepens with distance from the coast (real shelf), not a flat plane', () => {
    if (!dem.elevation.processing.bathymetry.applied) return;
    const band = (lonA, lonB, latA, latB) => {
      let s = 0, n = 0;
      for (let r = rowOfLat(latB); r <= rowOfLat(latA); r++) for (let c = colOfLon(lonA); c <= colOfLon(lonB); c++) { s += f32[r * cols + c]; n++; }
      return s / n;
    };
    const near = band(79.85, 79.86, 11.9, 11.96);
    const far = band(79.9, 79.915, 11.9, 11.96);
    expect(near).toBeLessThan(0);
    expect(far).toBeLessThan(near - 2);
  });

  it('lake surfaces appear as perfectly flat land patches (Oussudu/Ousteri-like lake W of JIPMER at ~12 m, Bahour-like lake at ~10 m)', () => {
    const flatCount = (lat, lon, elev) => {
      const r0 = rowOfLat(lat), c0 = colOfLon(lon);
      let n = 0;
      for (let r = r0 - 30; r <= r0 + 30; r++) for (let c = c0 - 30; c <= c0 + 30; c++) if (Math.abs(f32[r * cols + c] - elev) < 0.1) n++;
      return n;
    };
    expect(flatCount(11.9528, 79.7457, 12)).toBeGreaterThan(800); // ≈ 1 400 cells (2.2 km²) observed
    expect(flatCount(11.8247, 79.7394, 10)).toBeGreaterThan(400); // ≈ 650 cells (1.0 km²) observed
  });
});

describe('land statistics (DEM-only proxy for land; OSM surface mask comes later)', () => {
  it('land is mostly low coastal plain: a few % below 5 m, ~15 % below 10 m, practically all below 60 m', () => {
    const open = findOpenSea(f32, cols, rows, 0.05);
    let land = 0, lt5 = 0, lt10 = 0, lt60 = 0;
    for (let i = 0; i < f32.length; i++) {
      if (open.mask[i] || f32[i] <= 0) continue;
      land++;
      if (f32[i] < 5) lt5++;
      if (f32[i] < 10) lt10++;
      if (f32[i] < 60) lt60++;
    }
    expect(land / f32.length).toBeGreaterThan(0.6);
    expect(land / f32.length).toBeLessThan(0.9);
    expect(lt5 / land).toBeGreaterThan(0.02);
    expect(lt5 / land).toBeLessThan(0.3);
    expect(lt10 / land).toBeGreaterThan(0.08);
    expect(lt10 / land).toBeLessThan(0.5);
    expect(lt60 / land).toBeGreaterThan(0.97);
  });
});

describe('mosaic seams', () => {
  it('no visible discontinuity along z14 tile boundaries (neighbour difference at tile edges ≈ elsewhere)', () => {
    const z = region.terrain.zoom;
    const n = 2 ** z;
    const inland = (i) => f32[i] > 2;
    const colD = new Float64Array(cols - 1), colN = new Int32Array(cols - 1);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols - 1; c++) { const i = r * cols + c; if (inland(i) && inland(i + 1)) { colD[c] += Math.abs(f32[i + 1] - f32[i]); colN[c]++; } }
    const rowD = new Float64Array(rows - 1), rowN = new Int32Array(rows - 1);
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) { const i = r * cols + c; if (inland(i) && inland(i + cols)) { rowD[r] += Math.abs(f32[i + cols] - f32[i]); rowN[r]++; } }
    const mean = (D, N) => { let s = 0, k = 0; for (let i = 0; i < D.length; i++) if (N[i] > 200) { s += D[i] / N[i]; k++; } return s / k; };
    const gC = mean(colD, colN), gR = mean(rowD, rowN);
    const tx0 = Math.floor(((dem.bbox.west + 180) / 360) * n) + 1, tx1 = Math.floor(((dem.bbox.east + 180) / 360) * n);
    let worst = 0, checked = 0;
    for (let x = tx0; x <= tx1; x++) {
      const c = Math.floor(((x / n) * 360 - 180 - dem.bbox.west) / dem.dLon);
      for (const cc of [c - 1, c]) if (cc >= 0 && cc < cols - 1 && colN[cc] > 200) { worst = Math.max(worst, colD[cc] / colN[cc] / gC); checked++; }
    }
    const ty0 = Math.floor(((1 - Math.asinh(Math.tan((dem.bbox.north * Math.PI) / 180)) / Math.PI) / 2) * n) + 1;
    const ty1 = Math.floor(((1 - Math.asinh(Math.tan((dem.bbox.south * Math.PI) / 180)) / Math.PI) / 2) * n);
    for (let y = ty0; y <= ty1; y++) {
      const lat = (Math.atan(Math.sinh(Math.PI - (2 * Math.PI * y) / n)) * 180) / Math.PI;
      const r = Math.floor((dem.bbox.north - lat) / dem.dLat);
      for (const rr of [r - 1, r]) if (rr >= 0 && rr < rows - 1 && rowN[rr] > 200) { worst = Math.max(worst, rowD[rr] / rowN[rr] / gR); checked++; }
    }
    expect(checked).toBeGreaterThan(40);
    expect(worst).toBeLessThan(1.6); // observed ≈ 1.17
  });
});

describe('bathymetry supplement', () => {
  it('is documented in dem.json and never touches land or lakes', () => {
    const b = dem.elevation.processing.bathymetry;
    expect(typeof b.applied).toBe('boolean');
    if (!b.applied) return;
    expect(b.zoom).toBeLessThanOrEqual(10);
    expect(b.deepenedCells + b.keptAtZero).toBe(b.seaCells);
    expect(b.seaCells).toBe(dem.elevation.processing.openSeaCells);
    // no deepened sea cell may sit next to land that is higher than a few metres: nothing but surf-zone cells within 1 cell
    let bad = 0;
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        const v = f32[r * cols + c];
        if (v < -5) {
          for (const d of [-1, 1, -cols, cols]) if (f32[r * cols + c + d] > 8) bad++;
        }
      }
    }
    expect(bad).toBe(0);
  });

  it('has no pits: adjacent open-sea cells differ by < 10 m (junk-pixel guard) and the seabed is smooth overall', () => {
    let maxStep = 0, big = 0, pairs = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = f32[r * cols + c], b = f32[r * cols + c + 1];
        if (a < -0.5 && b < -0.5) { const d = Math.abs(a - b); pairs++; if (d > maxStep) maxStep = d; if (d > 2) big++; }
      }
    }
    expect(pairs).toBeGreaterThan(100000);
    expect(maxStep).toBeLessThan(10);
    expect(big / pairs).toBeLessThan(0.001);
  });
});

describe('library unit tests (synthetic)', () => {
  it('Terrarium decode: (R*256 + G + B/256) - 32768', () => {
    const png = new PNG({ width: 256, height: 256 });
    const put = (i, j, elev) => {
      const v = Math.round((elev + 32768) * 256);
      const k = (j * 256 + i) * 4;
      png.data[k] = (v >> 16) & 255; png.data[k + 1] = (v >> 8) & 255; png.data[k + 2] = v & 255; png.data[k + 3] = 255;
    };
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) put(i, j, 12.5);
    put(5, 7, -33.25);
    put(9, 9, 1234.5);
    const k0 = (3 * 256 + 3) * 4; png.data[k0 + 3] = 0; // alpha 0 => NODATA
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demtest-'));
    const file = path.join(dir, 't.png');
    fs.writeFileSync(file, PNG.sync.write(png));
    try {
      const range = { z: 14, xMin: 10, xMax: 10, yMin: 20, yMax: 20, nx: 1, ny: 1 };
      const m = buildMosaic(range, new Map([['10,20', file]]));
      expect(m.data[0]).toBeCloseTo(12.5, 6);
      expect(m.data[7 * 256 + 5]).toBeCloseTo(-33.25, 6);
      expect(m.data[9 * 256 + 9]).toBeCloseTo(1234.5, 6);
      expect(Number.isNaN(m.data[3 * 256 + 3])).toBe(true);
      expect(m.nodataPixels).toBe(1);
      const missing = buildMosaic(range, new Map([['10,20', null]]));
      expect(missing.missingTiles).toBe(1);
      expect(Number.isNaN(missing.data[0])).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('area-averaging: a cell covering a 4x4 pixel block returns the exact mean (and not the centre pixel)', () => {
    const z = 14;
    const range = { z, xMin: 11820, xMax: 11820, yMin: 7645, yMax: 7645, nx: 1, ny: 1 };
    const W = TILE_SIZE;
    const data = new Float32Array(W * W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) data[j * W + i] = i + 100 * j; // separable ramp
    const mosaic = { data, width: W, height: W, originX: range.xMin * W, originY: range.yMin * W };
    // 2 x 2 grid whose cells are exactly 4x4 source pixels starting at pixel (8, 12) of the tile
    const X0 = mosaic.originX + 8, Y0 = mosaic.originY + 12;
    const west = pixelXToLon(X0, z), east = pixelXToLon(X0 + 8, z);
    const north = pixelYToLat(Y0, z), south = pixelYToLat(Y0 + 8, z);
    const grid = { west, north, cols: 2, rows: 2, dLon: (east - west) / 2, dLat: (north - south) / 2 };
    const out = resampleToGrid(mosaic, grid, z).data;
    const mean = (i0, j0) => { let s = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += (i0 + i) + 100 * (j0 + j); return s / 16; };
    // Mercator rows are not exactly equal-height; tolerance covers the ~1e-6 relative non-linearity
    expect(out[0]).toBeCloseTo(mean(8, 12), 1);
    expect(out[1]).toBeCloseTo(mean(12, 12), 1);
    expect(out[2]).toBeCloseTo(mean(8, 16), 1);
    expect(out[3]).toBeCloseTo(mean(12, 16), 1);
  });

  it('area-averaging with fractional edges and NODATA: valid-weight mean; all-NODATA cell is NaN then filled', () => {
    const z = 14;
    const W = TILE_SIZE;
    const data = new Float32Array(W * W).fill(10);
    for (let j = 0; j < W; j++) for (let i = 0; i < 100; i++) data[j * W + i] = 30; // left part higher
    for (let j = 38; j < 50; j++) for (let i = 138; i < 150; i++) data[j * W + i] = NaN; // a 12x12 NODATA hole
    const mosaic = { data, width: W, height: W, originX: 11820 * W, originY: 7645 * W };
    // 3 cells across, edges at pixel 98.5, 99.5 (straddle the step), 100.5 …
    const X0 = mosaic.originX + 98.5;
    const west = pixelXToLon(X0, z), east = pixelXToLon(X0 + 2, z);
    const nY = mosaic.originY + 10;
    const north = pixelYToLat(nY, z), south = pixelYToLat(nY + 2, z);
    const g1 = { west, north, cols: 2, rows: 1, dLon: (east - west) / 2, dLat: north - south };
    const o1 = resampleToGrid(mosaic, g1, z).data;
    // cell 0 spans px 98.5..99.5: pixel 98 (w .5, 30) + pixel 99 (w .5, 30) => 30 ; cell 1: px 99.5..100.5 : 99 (.5,30)+100 (.5,10) => 20
    expect(o1[0]).toBeCloseTo(30, 3);
    expect(o1[1]).toBeCloseTo(20, 2);
    // a cell fully inside the hole => NaN, then fillNoData restores it from its neighbours
    // 3x3 grid of 8x8-pixel cells: x 132..156, y 32..56 — the centre cell (x 140..148, y 40..48) lies fully inside the hole
    const hx0 = mosaic.originX + 132, hy0 = mosaic.originY + 32;
    const hw = pixelXToLon(hx0, z), he = pixelXToLon(hx0 + 24, z), hn = pixelYToLat(hy0, z), hs = pixelYToLat(hy0 + 24, z);
    const g2 = { west: hw, north: hn, cols: 3, rows: 3, dLon: (he - hw) / 3, dLat: (hn - hs) / 3 };
    const r2 = resampleToGrid(mosaic, g2, z);
    expect(r2.noValidCells).toBe(1); // only the centre cell is 100 % hole
    expect(Number.isNaN(r2.data[4])).toBe(true);
    expect(r2.partialCells).toBe(8); // the 8 surrounding cells each overlap the hole by 2 px
    const filled = fillNoData(r2.data, 3, 3);
    expect(filled.filled).toBe(1);
    expect(r2.data[4]).toBeCloseTo(10, 0);
    expect(() => fillNoData(new Float32Array(9).fill(NaN), 3, 3)).toThrow();
  });

  it('bathymetry guard: junk pixels next to land are never used; flat-sea cells take trusted z-low values and are floored at 0', () => {
    const zHi = 14, zLo = 10, f = 16;
    // high-zoom mosaic: 4x4 low-zoom pixels of footprint (64 x 64 hi pixels): left half land (20 m), right half flat sea (0)
    const Wh = 4 * f;
    const hi = { data: new Float32Array(Wh * Wh), width: Wh, height: Wh, originX: 0, originY: 0 };
    for (let j = 0; j < Wh; j++) for (let i = 0; i < Wh; i++) hi.data[j * Wh + i] = i < Wh / 2 ? 20 : 0;
    const lo = { data: new Float32Array(16), width: 4, height: 4, originX: 0, originY: 0 };
    // columns 0,1 land pixels; column 2 = coastal junk (-300) but its footprint is flat sea => trusted by footprint rule only if flat.
    for (let j = 0; j < 4; j++) { lo.data[j * 4 + 0] = 30; lo.data[j * 4 + 1] = -300; lo.data[j * 4 + 2] = -6; lo.data[j * 4 + 3] = -9; }
    const t = trustedBathymetryPixels(hi, zHi, lo, zLo, 0.05);
    expect([...t.trusted]).toEqual([0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1]); // junk column 1 (land footprint) is NOT trusted
    expect(t.trustedCount).toBe(8);
    const sea = findOpenSea(hi.data, Wh, Wh, 0.05);
    expect(sea.count).toBe((Wh * Wh) / 2);
    const elev = Float32Array.from(hi.data);
    // a grid in lon/lat covering the whole footprint with Wh x Wh cells == hi pixels
    const west = pixelXToLon(0, zHi), east = pixelXToLon(Wh, zHi), north = pixelYToLat(0, zHi), south = pixelYToLat(Wh, zHi);
    const grid = { west, north, cols: Wh, rows: Wh, dLon: (east - west) / Wh, dLat: (north - south) / Wh };
    const res = applyBathymetry({ elev, seaMask: sea.mask, grid, mosaic: lo, trusted: t.trusted, z: zLo });
    expect(res.seaCells).toBe(sea.count);
    for (let i = 0; i < elev.length; i++) {
      if (!sea.mask[i]) expect(elev[i]).toBe(20); // land untouched
      else { expect(elev[i]).toBeLessThanOrEqual(0); expect(elev[i]).toBeGreaterThanOrEqual(-9.0001); } // never the -300 junk
    }
    expect(res.minDepthM).toBeGreaterThanOrEqual(-9.0001);
    expect(res.deepened + res.keptZero).toBe(sea.count);
    // sanity of coordinate helpers used above
    expect(lonToPixelX(pixelXToLon(1234.5, 14), 14)).toBeCloseTo(1234.5, 6);
    expect(latToPixelY(pixelYToLat(777.25, 14), 14)).toBeCloseTo(777.25, 6);
  });
});
