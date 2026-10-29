import { describe, it, expect } from 'vitest';
import { Grid } from '../../src/geo/Grid.js';
import {
  fillGrid, forEachCellInPolygon, rasterizePolygons, sampleAlongLine, rasterizeLine, floodFillFrom, labelComponents,
  fieldStats, normalizeField,
} from '../../src/geo/raster.js';
import { pointInPolygon } from '../../src/geo/geom.js';
import { mulberry32 } from '../../src/core/rng.js';

// 10x10 grid over [0,10]x[0,10]: lon(c)=c+0.5, lat(r)=9.5-r (row 0 north)
const g10 = new Grid({ west: 0, south: 0, east: 10, north: 10, cols: 10, rows: 10 });
const cellsOf = (field) => {
  const out = [];
  for (let i = 0; i < field.length; i++) if (field[i]) out.push(i);
  return out;
};

describe('fillGrid', () => {
  it('fills constants and functions of (col,row,lon,lat)', () => {
    const c = fillGrid(g10, 3);
    expect(c.every((v) => v === 3)).toBe(true);
    const f = fillGrid(g10, (col, row, lon, lat) => lon * 100 + lat);
    expect(f[g10.idx(2, 3)]).toBeCloseTo(2.5 * 100 + 6.5, 4);
    expect(fillGrid(g10, 0, Uint8Array)).toBeInstanceOf(Uint8Array);
  });
});

describe('rasterizePolygons / forEachCellInPolygon', () => {
  const rect = [[2.2, 3.2], [5.8, 3.2], [5.8, 6.8], [2.2, 6.8], [2.2, 3.2]];

  it('selects exactly the cells whose centre is inside (north-up rows)', () => {
    const out = rasterizePolygons(g10, [[rect]], 1);
    const cells = cellsOf(out);
    expect(cells).toHaveLength(16);
    // cols 2..5 (centres 2.5..5.5), rows 3..6 (lat centres 6.5..3.5)
    const expected = [];
    for (let r = 3; r <= 6; r++) for (let c = 2; c <= 5; c++) expected.push(g10.idx(c, r));
    expect(cells).toEqual(expected);
  });

  it('matches point-in-polygon of the cell centres for a random star polygon', () => {
    const rnd = mulberry32(8);
    const g = new Grid({ west: 0, south: 0, east: 60, north: 40, cols: 60, rows: 40 });
    const star = [];
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 2 * Math.PI;
      const r = k % 2 ? 6 + rnd() * 4 : 14 + rnd() * 6;
      star.push([30 + r * Math.cos(a), 20 + r * Math.sin(a)]);
    }
    star.push(star[0]);
    const got = new Set();
    forEachCellInPolygon(g, [star], (i) => got.add(i));
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const inside = pointInPolygon(g.lon(c), g.lat(r), star);
        expect(got.has(g.idx(c, r))).toBe(inside);
      }
    }
    expect(got.size).toBeGreaterThan(300);
  });

  it('supports holes, multipolygons, Features and geometries', () => {
    const hole = [[3.2, 4.2], [4.8, 4.2], [4.8, 5.8], [3.2, 5.8], [3.2, 4.2]];
    const withHole = rasterizePolygons(g10, [[rect, hole]], 1);
    expect(cellsOf(withHole)).toHaveLength(16 - 4); // hole removes cols 3,4 x rows 4,5
    expect(withHole[g10.idx(3, 4)]).toBe(0);
    const poly2 = [[7.2, 0.2], [9.8, 0.2], [9.8, 1.8], [7.2, 1.8], [7.2, 0.2]];
    const asGeometry = { type: 'MultiPolygon', coordinates: [[rect], [poly2]] };
    const asFeature = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [rect] }, properties: {} };
    expect(cellsOf(rasterizePolygons(g10, [asGeometry], 1)).length).toBe(16 + 6); // poly2: cols 7,8,9 x rows 8,9
    expect(cellsOf(rasterizePolygons(g10, [asFeature], 1))).toHaveLength(16);
    expect(cellsOf(rasterizePolygons(g10, [{ type: 'Polygon', coordinates: [rect] }], 1))).toHaveLength(16);
    expect(cellsOf(rasterizePolygons(g10, [[[rect]]], 1))).toHaveLength(16); // multipolygon coordinates
  });

  it('valueFn receives (polygon, index); modes set/max/min/add; NaN skips', () => {
    const a = [[0, 0], [6, 0], [6, 6], [0, 6], [0, 0]];
    const b = [[3, 3], [9, 3], [9, 9], [3, 9], [3, 3]];
    const set = rasterizePolygons(g10, [[a], [b]], (p, i) => i + 1);
    expect(set[g10.idx(4, 4)]).toBe(2); // overlap: later polygon wins
    expect(set[g10.idx(1, 8)]).toBe(1);
    const max = rasterizePolygons(g10, [[a], [b]], (p, i) => (i === 0 ? 5 : 2), { mode: 'max' });
    expect(max[g10.idx(4, 4)]).toBe(5);
    const add = rasterizePolygons(g10, [[a], [b]], 1, { mode: 'add' });
    expect(add[g10.idx(4, 4)]).toBe(2);
    expect(add[g10.idx(1, 8)]).toBe(1);
    const min = rasterizePolygons(g10, [[a], [b]], (p, i) => (i === 0 ? 5 : 2), { mode: 'min', fill: 9 });
    expect(min[g10.idx(4, 4)]).toBe(2);
    expect(min[g10.idx(9, 0)]).toBe(9);
    const skipped = rasterizePolygons(g10, [[a], [b]], (p, i) => (i === 0 ? NaN : 7));
    expect(skipped[g10.idx(1, 8)]).toBe(0);
    const into = new Uint8Array(100);
    rasterizePolygons(g10, [[a]], 9, { out: into });
    expect(into[g10.idx(1, 8)]).toBe(9);
  });

  it('clips polygons that extend beyond the grid and ignores disjoint ones', () => {
    const big = [[-5, -5], [15, -5], [15, 15], [-5, 15], [-5, -5]];
    expect(cellsOf(rasterizePolygons(g10, [[big]], 1))).toHaveLength(100);
    const away = [[20, 20], [30, 20], [30, 30], [20, 30], [20, 20]];
    expect(cellsOf(rasterizePolygons(g10, [[away]], 1))).toHaveLength(0);
    const half = [[-5, -5], [5, -5], [5, 15], [-5, 15], [-5, -5]];
    expect(cellsOf(rasterizePolygons(g10, [[half]], 1))).toHaveLength(50);
  });
});

describe('sampleAlongLine / rasterizeLine', () => {
  it('walks a straight west-east line cell by cell in order', () => {
    const cells = sampleAlongLine(g10, [[0.1, 4.5], [9.9, 4.5]], 0.5);
    expect(Array.from(cells)).toEqual(Array.from({ length: 10 }, (_, c) => g10.idx(c, 5)));
  });

  it('skips samples outside the grid, removes consecutive duplicates, includes both ends', () => {
    const cells = sampleAlongLine(g10, [[-3, 4.5], [2.5, 4.5], [2.5, 4.5]], 0.25);
    expect(cells[0]).toBe(g10.idx(0, 5));
    expect(cells[cells.length - 1]).toBe(g10.idx(2, 5));
    for (let i = 1; i < cells.length; i++) expect(cells[i]).not.toBe(cells[i - 1]);
    expect(sampleAlongLine(g10, [[5.5, 5.5]]).length).toBe(1);
  });

  it('a 40 m step on the real grid gives about len/40 cells', () => {
    const g = Grid.fromBBox({ west: 79.6, south: 11.8, east: 79.92, north: 12.08 }, 40);
    const a = [79.80, 11.94];
    const b = [79.82, 11.94]; // ~2.18 km
    const cells = sampleAlongLine(g, [a, b], 40);
    expect(cells.length).toBeGreaterThan(50);
    expect(cells.length).toBeLessThan(60);
  });

  it('rasterizeLine marks a gap-free 8-connected path including both end cells', () => {
    const out = rasterizeLine(g10, [[0.3, 0.4], [9.6, 8.7]], 7);
    const cells = cellsOf(out);
    expect(out[g10.idx(0, 9)]).toBe(7); // (0.3,0.4) -> col 0, row 9
    expect(out[g10.idx(9, 1)]).toBe(7); // (9.6,8.7) -> col 9, row 1
    const { count } = labelComponents(g10, out, { connectivity: 8 });
    expect(count).toBe(1);
    expect(cells.length).toBeGreaterThanOrEqual(10);
    expect(cells.length).toBeLessThanOrEqual(20);
  });
});

describe('floodFillFrom / labelComponents / stats', () => {
  // wall at col 5 with a diagonal-only gap at rows 4/5
  const wall = new Uint8Array(100);
  for (let r = 0; r < 10; r++) wall[g10.idx(5, r)] = 1;
  wall[g10.idx(5, 4)] = 0; // gap cell
  const passable = (i) => !wall[i];

  it('connectivity 4 vs 8 and the barrier', () => {
    const open = floodFillFrom(g10, [g10.idx(0, 0)], passable, { connectivity: 4 });
    expect(open[g10.idx(9, 9)]).toBe(1); // through the gap
    const closedWall = new Uint8Array(100);
    for (let r = 0; r < 10; r++) closedWall[g10.idx(5, r)] = 1;
    const blocked = floodFillFrom(g10, [g10.idx(0, 0)], (i) => !closedWall[i], { connectivity: 8 });
    expect(blocked[g10.idx(9, 9)]).toBe(0);
    expect(blocked[g10.idx(4, 9)]).toBe(1);
    // diagonal leak: wall cells (5,0..3) and (5,5..9) with gap row 4 -> reach via (4,3)->(5,4)->(6,5) diagonals
    const diag = floodFillFrom(g10, [g10.idx(0, 0)], passable, { connectivity: 8 });
    expect(diag[g10.idx(6, 4)]).toBe(1);
  });

  it('seeds are only marked when passable unless includeSeeds', () => {
    const solid = new Uint8Array(100).fill(1);
    expect(floodFillFrom(g10, [3], (i) => !solid[i]).some((v) => v)).toBe(false);
    expect(floodFillFrom(g10, [3], (i) => !solid[i], { includeSeeds: true })[3]).toBe(1);
    expect(floodFillFrom(g10, [-1, 1000], () => true).some((v) => v)).toBe(false);
  });

  it('labelComponents counts components and sizes', () => {
    const m = new Uint8Array(100);
    for (const [c, r] of [[1, 1], [2, 1], [1, 2], [7, 7], [8, 8]]) m[g10.idx(c, r)] = 1;
    const four = labelComponents(g10, m, { connectivity: 4 });
    expect(four.count).toBe(3); // L-shape, and two diagonal singletons
    expect(Array.from(four.sizes)).toEqual([95, 3, 1, 1]);
    const eight = labelComponents(g10, m, { connectivity: 8 });
    expect(eight.count).toBe(2);
    expect(eight.sizes[0]).toBe(95);
    expect(eight.labels[g10.idx(7, 7)]).toBe(eight.labels[g10.idx(8, 8)]);
  });

  it('fieldStats ignores NaN; normalizeField clamps', () => {
    const s = fieldStats([1, 2, NaN, 3, 10]);
    expect(s).toEqual({ min: 1, max: 10, mean: 4, sum: 16, count: 4 });
    expect(fieldStats([NaN]).count).toBe(0);
    expect(Number.isNaN(fieldStats([]).min)).toBe(true);
    const n = normalizeField(new Float32Array([-5, 0, 5, 10, 20, NaN]), 0, 10);
    expect(Array.from(n)).toEqual([0, 0, 0.5, 1, 1, 0]);
  });
});
