import { describe, it, expect, beforeAll } from 'vitest';
import { ElevationModel, OFFSHORE_FLOOR_M } from '../../src/data/ElevationModel.js';
import { DataManager } from '../../src/data/DataManager.js';
import { Grid } from '../../src/geo/Grid.js';
import { setLogLevel, setLogConsole, getLogBuffer, clearLogBuffer } from '../../src/core/log.js';
import { createMemoryFetch } from '../helpers/memoryFetch.js';
import { createSyntheticPackage } from '../helpers/syntheticData.js';

beforeAll(() => setLogLevel('silent'));

const BASE = '/geographic_data/';

async function loadSynthetic(mutate, opts) {
  const pkg = createSyntheticPackage();
  if (mutate) mutate(pkg.files);
  const dm = new DataManager({ baseUrl: BASE, fetchImpl: createMemoryFetch(pkg.files) });
  await dm.init();
  const model = await ElevationModel.load(dm, opts);
  return { pkg, dm, model };
}

describe('ElevationModel.load (synthetic package through DataManager)', () => {
  it('reads the grid from dem.json and the rasters from the binaries', async () => {
    const { pkg, model } = await loadSynthetic(null, { exaggeration: 2.5 });
    expect(model.grid.equals(Grid.fromBBox(pkg.bbox, 200))).toBe(true);
    expect(model.grid.cols).toBe(pkg.grid.cols);
    expect(model.elev).toBeInstanceOf(Float32Array);
    expect(model.elev.length).toBe(pkg.grid.size);
    expect(model.surface).toBeInstanceOf(Uint8Array);
    expect(model.landcover).toBeInstanceOf(Uint8Array);
    expect(model.population).toBeInstanceOf(Float32Array);
    expect(model.meta.elevation.classification).toBe('REAL');
    expect(model.exaggeration).toBe(2.5);
    expect(model.surfaceDerived).toBe(false);
    expect(model.landcoverMissing).toBe(false);
    expect(model.noDataFilled).toBe(0);
    // raw values round trip
    const raw = new Float32Array(pkg.files[`${BASE}terrain/dem.bin`].buffer.slice(0));
    expect(Array.from(model.elev.slice(0, 20))).toEqual(Array.from(raw.slice(0, 20)));
    expect(model.surface[model.grid.idx(0, 0)]).toBe(0);
    expect(model.surface[model.grid.idx(model.grid.cols - 1, 0)]).toBe(1);
  });

  it('defaults the exaggeration to region.json terrain.defaultExaggeration (2.0)', async () => {
    const { model } = await loadSynthetic();
    expect(model.exaggeration).toBe(2);
  });

  it('falls back to terrain/dem.json when the manifest has no "dem" entry', async () => {
    const { model } = await loadSynthetic((files) => {
      delete files[`${BASE}manifest.json`].datasets.dem;
    });
    expect(model.grid.cols).toBeGreaterThan(10);
  });

  it('is fatal when dem.bin / dem.json are missing or the wrong size', async () => {
    await expect(loadSynthetic((f) => { delete f[`${BASE}terrain/dem.bin`]; })).rejects.toThrow(/404/);
    await expect(loadSynthetic((f) => { f[`${BASE}terrain/dem.bin`] = new Uint8Array(100); })).rejects.toThrow(/expected/);
    await expect(loadSynthetic((f) => { delete f[`${BASE}terrain/dem.json`]; })).rejects.toThrow();
  });

  it('degrades gracefully (with warnings) when optional rasters are missing', async () => {
    setLogConsole(false);
    setLogLevel('warn');
    clearLogBuffer();
    const { model, pkg } = await loadSynthetic((f) => {
      delete f[`${BASE}terrain/surface_mask.bin`];
      delete f[`${BASE}terrain/landcover.bin`];
      delete f[`${BASE}terrain/population_density.bin`];
    });
    const msgs = getLogBuffer().map((e) => e.message).join('\n');
    setLogLevel('silent');
    setLogConsole(true);
    expect(msgs).toMatch(/surface_mask\.bin/);
    expect(msgs).toMatch(/landcover\.bin/);
    expect(model.surfaceDerived).toBe(true);
    expect(model.landcoverMissing).toBe(true);
    expect(model.population).toBeNull();
    expect(model.landcover.every((v) => v === 0)).toBe(true);
    // derived mask: sea where elevation <= 0 (the synthetic sea is the eastern 20 %)
    const g = pkg.grid;
    expect(model.surface[g.idx(g.cols - 1, 5)]).toBe(1);
    expect(model.surface[g.idx(2, 5)]).toBe(0);
  });

  it('ignores a raster with the wrong byte length instead of misreading it', async () => {
    const { model } = await loadSynthetic((f) => {
      f[`${BASE}terrain/surface_mask.bin`] = new Uint8Array(7);
    });
    expect(model.surfaceDerived).toBe(true);
  });

  it('replaces noData cells by the nearest valid elevation', async () => {
    const { model, pkg } = await loadSynthetic((f) => {
      const raw = new Float32Array(f[`${BASE}terrain/dem.bin`].buffer.slice(0));
      const g = createSyntheticPackage().grid;
      raw[g.idx(5, 5)] = -9999;
      raw[g.idx(6, 5)] = -9999;
      f[`${BASE}terrain/dem.bin`] = new Uint8Array(raw.buffer);
    });
    const g = pkg.grid;
    expect(model.noDataFilled).toBe(2);
    expect(model.elev[g.idx(5, 5)]).toBeGreaterThan(-100);
    const neighbours = [g.idx(4, 5), g.idx(7, 5), g.idx(5, 4), g.idx(5, 6), g.idx(4, 4), g.idx(7, 6)].map((i) => model.elev[i]);
    expect(neighbours).toContain(model.elev[g.idx(5, 5)]);
  });
});

describe('ElevationModel queries', () => {
  it('elevation(): bilinear, exact at cell centres, NaN outside the grid', async () => {
    const { model } = await loadSynthetic();
    const g = model.grid;
    const i = g.idx(10, 8);
    expect(model.elevation(g.lonOfIndex(i), g.latOfIndex(i))).toBeCloseTo(model.elev[i], 5);
    expect(model.elevationAt(i)).toBe(model.elev[i]);
    const mid = model.elevation((g.lon(10) + g.lon(11)) / 2, g.lat(8));
    expect(mid).toBeCloseTo((model.elev[g.idx(10, 8)] + model.elev[g.idx(11, 8)]) / 2, 5);
    expect(Number.isNaN(model.elevation(g.west - 0.01, g.lat(3)))).toBe(true);
    expect(Number.isNaN(model.elevation(g.lon(3), g.north + 0.01))).toBe(true);
    expect(model.elevation(g.west, g.north)).toBeCloseTo(model.elev[0], 5);
  });

  it('groundHeight() = elevation * exaggeration, clamped offshore, 0 outside, and setExaggeration', async () => {
    const { model } = await loadSynthetic(null, { exaggeration: 3 });
    const g = model.grid;
    const land = g.idx(5, 10);
    expect(model.groundHeight(g.lonOfIndex(land), g.latOfIndex(land))).toBeCloseTo(model.elev[land] * 3, 4);
    const seaCell = g.idx(g.cols - 1, 10);
    expect(model.elev[seaCell]).toBeLessThan(-OFFSHORE_FLOOR_M * 0.2);
    const deepLon = g.lonOfIndex(seaCell);
    const deepLat = g.latOfIndex(seaCell);
    expect(model.groundHeight(deepLon, deepLat)).toBeCloseTo(Math.max(model.elev[seaCell], -OFFSHORE_FLOOR_M) * 3, 4);
    model.elev[seaCell] = -500; // very deep: visual clamp
    expect(model.groundHeight(deepLon, deepLat)).toBeCloseTo(-OFFSHORE_FLOOR_M * 3, 3);
    expect(model.elevation(deepLon, deepLat)).toBeCloseTo(-500, 3); // analysis value is never clamped
    expect(model.groundHeight(0, 0)).toBe(0);
    model.setExaggeration(1);
    expect(model.groundHeight(g.lonOfIndex(land), g.latOfIndex(land))).toBeCloseTo(model.elev[land], 4);
    model.setExaggeration(-4);
    expect(model.exaggeration).toBe(1);
    expect(OFFSHORE_FLOOR_M).toBe(30);
  });

  it('isSea / isLand / isInlandWater use the containing cell; false everywhere outside', async () => {
    const { model } = await loadSynthetic();
    const g = model.grid;
    const at = (c, r) => [g.lon(c), g.lat(r)];
    expect(model.isLand(...at(2, 20))).toBe(true);
    expect(model.isSea(...at(2, 20))).toBe(false);
    expect(model.isSea(...at(g.cols - 2, 10))).toBe(true);
    expect(model.isLand(...at(g.cols - 2, 10))).toBe(false);
    expect(model.isInlandWater(...at(5, 4))).toBe(true);
    expect(model.isLand(...at(5, 4))).toBe(false);
    expect(model.isSea(0, 0)).toBe(false);
    expect(model.isLand(0, 0)).toBe(false);
    expect(model.isInlandWater(0, 0)).toBe(false);
    expect(model.surfaceAt(0, 0)).toBe(255);
    expect(model.landcoverAt(0, 0)).toBe(255);
    expect(model.landcoverAt(...at(2, 2))).toBe(1);
    expect(model.landcoverAt(...at(2, g.rows - 2))).toBe(4);
  });
});

/** Build a model from analytic arrays on a small grid with anisotropic cells. */
function planeModel(fn, cols = 21, rows = 15) {
  const g = new Grid({ west: 79.8, south: 11.9, east: 79.8 + cols * 0.0004, north: 11.9 + rows * 0.0003, cols, rows, cellMeters: 40 });
  const elev = new Float32Array(g.size);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) elev[g.idx(c, r)] = fn(c * g.cellMx, (rows - 1 - r) * g.cellMy);
  return new ElevationModel({ grid: g, elev, surface: new Uint8Array(g.size) });
}

describe('slopeDeg / aspectDeg (Horn)', () => {
  const interior = (m, f) => {
    const g = m.grid;
    for (let r = 1; r < g.rows - 1; r++) for (let c = 1; c < g.cols - 1; c++) f(g.idx(c, r));
  };

  it('rise to the east -> slope atan(a), aspect faces west (270)', () => {
    const a = 0.2;
    const m = planeModel((x) => a * x);
    const slope = m.slopeDeg();
    const aspect = m.aspectDeg();
    interior(m, (i) => {
      expect(slope[i]).toBeCloseTo((Math.atan(a) * 180) / Math.PI, 3);
      expect(aspect[i]).toBeCloseTo(270, 3);
    });
    expect(m.slopeDeg()).toBe(slope); // cached
  });

  it('rise to the north -> aspect 180; rise to the south -> aspect 0; rise to the west -> 90', () => {
    const b = 0.1;
    const north = planeModel((x, y) => b * y);
    interior(north, (i) => {
      expect(north.slopeDeg()[i]).toBeCloseTo((Math.atan(b) * 180) / Math.PI, 3);
      expect(north.aspectDeg()[i]).toBeCloseTo(180, 3);
    });
    const south = planeModel((x, y) => -b * y);
    interior(south, (i) => expect(south.aspectDeg()[i]).toBeCloseTo(0, 3));
    const west = planeModel((x) => -0.3 * x);
    interior(west, (i) => expect(west.aspectDeg()[i]).toBeCloseTo(90, 3));
  });

  it('rise to the north-east faces south-west (225) with slope atan(hypot)', () => {
    const m = planeModel((x, y) => 0.1 * x + 0.1 * y);
    interior(m, (i) => {
      expect(m.aspectDeg()[i]).toBeCloseTo(225, 3);
      expect(m.slopeDeg()[i]).toBeCloseTo((Math.atan(Math.hypot(0.1, 0.1)) * 180) / Math.PI, 3);
    });
  });

  it('flat terrain has slope 0 and aspect -1; a cone is steeper on its flanks than at the summit', () => {
    const flat = planeModel(() => 12);
    expect(flat.slopeDeg().every((v) => v === 0)).toBe(true);
    expect(flat.aspectDeg().every((v) => v === -1)).toBe(true);
    // cone centred on cell (10,7): cell sizes follow planeModel's grid (0.0004 x 0.0003 degrees)
    const mx = 0.0004 * 111320 * Math.cos(((11.9 + (15 * 0.0003) / 2) * Math.PI) / 180);
    const my = 0.0003 * 110574;
    const cone = planeModel((x, y) => Math.max(0, 100 - 0.5 * Math.hypot(x - 10 * mx, y - (14 - 7) * my)), 21, 15);
    const g = cone.grid;
    const summit = g.idx(10, 7);
    const flank = g.idx(13, 7);
    expect(cone.slopeDeg()[summit]).toBeCloseTo(0, 3);
    expect(cone.slopeDeg()[flank]).toBeGreaterThan(20);
    expect(cone.slopeAt(g.lon(13), g.lat(7))).toBeCloseTo(cone.slopeDeg()[flank], 4);
    // east flank faces east (downslope = away from the summit), west flank faces west
    expect(cone.aspectDeg()[flank]).toBeCloseTo(90, 1);
    expect(cone.aspectDeg()[g.idx(7, 7)]).toBeCloseTo(270, 1);
    expect(Number.isNaN(cone.slopeAt(0, 0))).toBe(true);
  });
});

describe('distanceToSeaM / distanceToWaterM (exact anisotropic Euclidean distance transform)', () => {
  function modelWithSea(seaCells, waterCells = [], cols = 30, rows = 20) {
    const g = new Grid({ west: 79.8, south: 11.9, east: 79.8 + cols * 0.0005, north: 11.9 + rows * 0.0003, cols, rows, cellMeters: 40 });
    const surface = new Uint8Array(g.size);
    for (const [c, r] of seaCells) surface[g.idx(c, r)] = 1;
    for (const [c, r] of waterCells) surface[g.idx(c, r)] = 2;
    return new ElevationModel({ grid: g, elev: new Float32Array(g.size).fill(5), surface });
  }

  function brute(g, targets) {
    const out = new Float32Array(g.size);
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        let best = Infinity;
        for (const [tc, tr] of targets) best = Math.min(best, Math.hypot((c - tc) * g.cellMx, (r - tr) * g.cellMy));
        out[g.idx(c, r)] = best;
      }
    }
    return out;
  }

  it('matches brute force for scattered sea cells on a grid with unequal cell sizes', () => {
    const seaCells = [[2, 3], [25, 15], [14, 9], [0, 19], [29, 0]];
    const m = modelWithSea(seaCells);
    expect(Math.abs(m.grid.cellMx - m.grid.cellMy)).toBeGreaterThan(5); // genuinely anisotropic
    const d = m.distanceToSeaM();
    const ref = brute(m.grid, seaCells);
    for (let i = 0; i < d.length; i++) expect(d[i]).toBeCloseTo(ref[i], 2);
    expect(d[m.grid.idx(2, 3)]).toBe(0);
    expect(m.distanceToSeaM()).toBe(d); // cached
  });

  it('sea columns give distances that are exact multiples of the cell width', () => {
    const cells = [];
    for (let r = 0; r < 20; r++) cells.push([29, r]);
    const m = modelWithSea(cells);
    const d = m.distanceToSeaM();
    for (let c = 0; c < 29; c++) expect(d[m.grid.idx(c, 7)]).toBeCloseTo((29 - c) * m.grid.cellMx, 3);
  });

  it('distanceToWaterM includes inland water; no sea at all gives Infinity', () => {
    const m = modelWithSea([[29, 10]], [[3, 3]]);
    const dw = m.distanceToWaterM();
    const ds = m.distanceToSeaM();
    expect(dw[m.grid.idx(3, 3)]).toBe(0);
    expect(dw[m.grid.idx(5, 3)]).toBeCloseTo(2 * m.grid.cellMx, 3);
    expect(ds[m.grid.idx(5, 3)]).toBeGreaterThan(dw[m.grid.idx(5, 3)]);
    for (let i = 0; i < dw.length; i++) expect(dw[i]).toBeLessThanOrEqual(ds[i] + 1e-3);
    const none = modelWithSea([]);
    expect(none.distanceToSeaM().every((v) => v === Infinity)).toBe(true);
  });

  it('the synthetic package: distance grows westwards from the coast', async () => {
    const { model } = await loadSynthetic();
    const g = model.grid;
    const d = model.distanceToSeaM();
    const seaStart = Math.floor(g.cols * 0.8);
    for (let c = 0; c < seaStart; c += 3) expect(d[g.idx(c, 20)]).toBeCloseTo((seaStart - c) * g.cellMx, 2);
  });
});

describe('ElevationModel constructor', () => {
  it('validates array length and derives the surface mask when absent', () => {
    const g = new Grid({ west: 0, south: 0, east: 1, north: 1, cols: 4, rows: 3 });
    expect(() => new ElevationModel({ grid: g, elev: new Float32Array(5) })).toThrow(/grid\.size/);
    const m = new ElevationModel({ grid: g, elev: Float32Array.from([-1, 2, 0, 5, -3, 1, 1, 1, 0.1, 0.2, 0.3, -0.1]) });
    expect(m.surfaceDerived).toBe(true);
    expect(Array.from(m.surface)).toEqual([1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
    expect(m.population).toBeNull();
    expect(m.landcoverMissing).toBe(true);
  });
});
