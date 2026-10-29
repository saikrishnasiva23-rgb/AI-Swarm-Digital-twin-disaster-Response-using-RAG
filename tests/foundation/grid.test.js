import { describe, it, expect } from 'vitest';
import region, { SIM_BBOX } from '../../src/config/region.js';
import { Grid, NEIGHBOR_DC, NEIGHBOR_DR } from '../../src/geo/Grid.js';
import { polygonAreaM2 } from '../../src/geo/geom.js';
import { mulberry32 } from '../../src/core/rng.js';

describe('Grid.fromBBox (ARCHITECTURE section 3 formula)', () => {
  const g = Grid.fromBBox(SIM_BBOX, 40);

  it('uses exactly the documented size formula', () => {
    const phiC = (SIM_BBOX.south + SIM_BBOX.north) / 2;
    const cols = Math.round(((SIM_BBOX.east - SIM_BBOX.west) * 111320 * Math.cos((phiC * Math.PI) / 180)) / 40);
    const rows = Math.round(((SIM_BBOX.north - SIM_BBOX.south) * 110574) / 40);
    expect(g.cols).toBe(cols);
    expect(g.rows).toBe(rows);
    expect(g.size).toBe(cols * rows);
    expect(g.dLon).toBeCloseTo((SIM_BBOX.east - SIM_BBOX.west) / cols, 14);
    expect(g.dLat).toBeCloseTo((SIM_BBOX.north - SIM_BBOX.south) / rows, 14);
  });

  it('has about 674k cells of about 40 m', () => {
    expect(g.cols).toBe(871);
    expect(g.rows).toBe(774);
    expect(g.size).toBeGreaterThan(670000);
    expect(g.size).toBeLessThan(680000);
    expect(Math.abs(g.cellMx - 40)).toBeLessThan(0.1);
    expect(Math.abs(g.cellMy - 40)).toBeLessThan(0.1);
    expect(g.cellMeters).toBe(40);
  });

  it('covers the bbox exactly and accepts [w,s,e,n] arrays', () => {
    expect(g.rectangle()).toEqual({ west: 79.6, south: 11.8, east: 79.92, north: 12.08 });
    expect(g.bbox()).toEqual([79.6, 11.8, 79.92, 12.08]);
    const g2 = Grid.fromBBox([79.6, 11.8, 79.92, 12.08], 40);
    expect(g2.equals(g)).toBe(true);
    expect(region.grid.cellMeters).toBe(40);
  });

  it('fromMeta uses dem.json cols/rows/bbox verbatim (no recomputation)', () => {
    const meta = { bbox: { west: 79.6, south: 11.8, east: 79.92, north: 12.08 }, cols: 800, rows: 700, cellMeters: 44 };
    const m = Grid.fromMeta(meta);
    expect(m.cols).toBe(800);
    expect(m.rows).toBe(700);
    expect(m.cellMeters).toBe(44);
    expect(m.dLon).toBeCloseTo(0.32 / 800, 14);
    expect(Grid.fromMeta({ ...meta, bbox: [79.6, 11.8, 79.92, 12.08] }).equals(m)).toBe(true);
    expect(() => Grid.fromMeta({ cols: 1, rows: 1 })).toThrow();
    expect(() => new Grid({ west: 0, south: 0, east: 1, north: 1, cols: 0, rows: 3 })).toThrow();
  });

  it('toJSON round-trips through the constructor', () => {
    const copy = new Grid(g.toJSON());
    expect(copy.equals(g)).toBe(true);
    expect(copy.cellMeters).toBe(g.cellMeters);
  });
});

describe('Grid indexing and registration (row 0 = north, col 0 = west, cell centres)', () => {
  const g = Grid.fromBBox(SIM_BBOX, 40);

  it('lon/lat give cell centres with north-up rows', () => {
    expect(g.lon(0)).toBeCloseTo(g.west + g.dLon / 2, 12);
    expect(g.lat(0)).toBeCloseTo(g.north - g.dLat / 2, 12);
    expect(g.lon(1)).toBeGreaterThan(g.lon(0));
    expect(g.lat(1)).toBeLessThan(g.lat(0));
    expect(g.lon(g.cols - 1)).toBeCloseTo(g.east - g.dLon / 2, 12);
    expect(g.lat(g.rows - 1)).toBeCloseTo(g.south + g.dLat / 2, 12);
  });

  it('idx / colOfIndex / rowOfIndex are consistent', () => {
    expect(g.idx(5, 7)).toBe(7 * g.cols + 5);
    expect(g.colOfIndex(g.idx(5, 7))).toBe(5);
    expect(g.rowOfIndex(g.idx(5, 7))).toBe(7);
  });

  it('round trips random cells: index -> centre lon/lat -> index', () => {
    const rnd = mulberry32(42);
    for (let k = 0; k < 2000; k++) {
      const i = Math.floor(rnd() * g.size);
      const lon = g.lonOfIndex(i);
      const lat = g.latOfIndex(i);
      expect(g.cellIndex(lon, lat)).toBe(i);
      expect(g.colOf(lon)).toBe(g.colOfIndex(i));
      expect(g.rowOf(lat)).toBe(g.rowOfIndex(i));
      expect(g.lon(g.colOfIndex(i))).toBe(lon);
      expect(g.lat(g.rowOfIndex(i))).toBe(lat);
    }
  });

  it('cellIndex is -1 outside and edge-inclusive on the east/south borders', () => {
    expect(g.cellIndex(g.west - 1e-6, g.lat(0))).toBe(-1);
    expect(g.cellIndex(g.east + 1e-6, g.lat(0))).toBe(-1);
    expect(g.cellIndex(g.lon(0), g.north + 1e-6)).toBe(-1);
    expect(g.cellIndex(g.lon(0), g.south - 1e-6)).toBe(-1);
    expect(g.cellIndex(g.west, g.north)).toBe(0);
    expect(g.cellIndex(g.east, g.south)).toBe(g.size - 1);
    expect(g.cellIndex(NaN, 12)).toBe(-1);
    expect(g.inBounds(79.8, 11.94)).toBe(true);
    expect(g.inBounds(80.5, 11.94)).toBe(false);
  });

  it('Puducherry centre falls in the middle of the grid', () => {
    const i = g.cellIndex(region.center.lon, region.center.lat);
    expect(i).toBeGreaterThan(0);
    const c = g.colOfIndex(i);
    const r = g.rowOfIndex(i);
    expect(c).toBeGreaterThan(g.cols * 0.5);
    expect(c).toBeLessThan(g.cols * 0.7);
    expect(r).toBeGreaterThan(g.rows * 0.4);
    expect(r).toBeLessThan(g.rows * 0.6);
  });

  it('cellBBox contains the centre and cellRangeOf clamps to the grid', () => {
    const b = g.cellBBox(10, 20);
    expect(b[0]).toBeLessThan(g.lon(10));
    expect(b[2]).toBeGreaterThan(g.lon(10));
    expect(b[1]).toBeLessThan(g.lat(20));
    expect(b[3]).toBeGreaterThan(g.lat(20));
    expect(b[2] - b[0]).toBeCloseTo(g.dLon, 12);
    const all = g.cellRangeOf([0, 0, 100, 100]);
    expect(all).toEqual({ c0: 0, c1: g.cols - 1, r0: 0, r1: g.rows - 1 });
    expect(g.cellRangeOf([10, 10, 11, 11])).toBeNull();
    const sub = g.cellRangeOf([g.lon(10), g.lat(30), g.lon(12), g.lat(20)]);
    expect(sub).toEqual({ c0: 10, c1: 12, r0: 20, r1: 30 });
  });
});

describe('Grid.sample (bilinear between cell centres)', () => {
  const g = new Grid({ west: 10, south: 20, east: 14, north: 23, cols: 8, rows: 6 });
  const linear = g.newField();
  const f = (lon, lat) => 3 * lon - 2 * lat + 7;
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) linear[g.idx(c, r)] = f(g.lon(c), g.lat(r));

  it('reproduces a linear field exactly in the interior and at cell centres', () => {
    const rnd = mulberry32(5);
    for (let k = 0; k < 200; k++) {
      const lon = g.lon(0) + rnd() * (g.lon(g.cols - 1) - g.lon(0));
      const lat = g.lat(g.rows - 1) + rnd() * (g.lat(0) - g.lat(g.rows - 1));
      expect(g.sample(linear, lon, lat)).toBeCloseTo(f(lon, lat), 4);
    }
    expect(g.sample(linear, g.lon(3), g.lat(2))).toBeCloseTo(linear[g.idx(3, 2)], 5);
  });

  it('interpolates the midpoint of four cells as their mean', () => {
    const field = g.newField();
    field[g.idx(2, 2)] = 0; field[g.idx(3, 2)] = 4; field[g.idx(2, 3)] = 8; field[g.idx(3, 3)] = 12;
    const lon = (g.lon(2) + g.lon(3)) / 2;
    const lat = (g.lat(2) + g.lat(3)) / 2;
    expect(g.sample(field, lon, lat)).toBeCloseTo(6, 6);
  });

  it('clamps outside the centres/grid to the edge value and returns NaN for NaN', () => {
    expect(g.sample(linear, g.west - 5, g.north + 5)).toBeCloseTo(linear[g.idx(0, 0)], 5);
    expect(g.sample(linear, g.east + 5, g.south - 5)).toBeCloseTo(linear[g.idx(g.cols - 1, g.rows - 1)], 5);
    expect(g.sample(linear, g.west, g.lat(2))).toBeCloseTo(linear[g.idx(0, 2)], 5);
    expect(Number.isNaN(g.sample(linear, NaN, 21))).toBe(true);
  });

  it('newField allocates zeroed typed arrays of the requested type', () => {
    expect(g.newField().length).toBe(48);
    expect(g.newField(Uint8Array)).toBeInstanceOf(Uint8Array);
    expect(g.newField(Float64Array)).toBeInstanceOf(Float64Array);
    expect(g.newField().every((v) => v === 0)).toBe(true);
  });
});

describe('Grid neighbours and areas', () => {
  const g = Grid.fromBBox(SIM_BBOX, 40);

  it('neighbors8 visits 8 interior neighbours with metric distances in N,NE,E,... order', () => {
    const i = g.idx(100, 100);
    const seen = [];
    g.neighbors8(i, (j, d) => seen.push([j, d]));
    expect(seen).toHaveLength(8);
    expect(seen.map((s) => s[0])).toEqual(NEIGHBOR_DC.map((dc, k) => g.idx(100 + dc, 100 + NEIGHBOR_DR[k])));
    expect(seen[0][1]).toBeCloseTo(g.cellMy, 9);
    expect(seen[2][1]).toBeCloseTo(g.cellMx, 9);
    expect(seen[1][1]).toBeCloseTo(Math.hypot(g.cellMx, g.cellMy), 9);
  });

  it('neighbors8 respects borders (corner 3, edge 5) and never wraps rows', () => {
    const corner = [];
    g.neighbors8(0, (j) => corner.push(j));
    expect(corner.sort((a, b) => a - b)).toEqual([1, g.cols, g.cols + 1]);
    let n = 0;
    g.neighbors8(g.idx(g.cols - 1, 10), () => n++);
    expect(n).toBe(5);
    g.neighbors8(g.idx(g.cols - 1, 10), (j) => expect(Math.abs((j % g.cols) - (g.cols - 1))).toBeLessThanOrEqual(1));
  });

  it('neighbors4 visits N,E,S,W', () => {
    const out = [];
    g.neighbors4(g.idx(5, 5), (j) => out.push(j));
    expect(out).toEqual([g.idx(5, 4), g.idx(6, 5), g.idx(5, 6), g.idx(4, 5)]);
  });

  it('cell areas are about 1600 m2 and sum to the bbox polygon area', () => {
    expect(g.cellAreaM2(0)).toBeGreaterThan(1550);
    expect(g.cellAreaM2(0)).toBeLessThan(1650);
    expect(g.cellAreaM2(0)).toBeLessThan(g.cellAreaM2(g.rows - 1)); // north row is further from the equator
    let total = 0;
    for (let r = 0; r < g.rows; r++) total += g.cellAreaM2(r) * g.cols;
    const ring = [[g.west, g.south], [g.east, g.south], [g.east, g.north], [g.west, g.north], [g.west, g.south]];
    expect(total / polygonAreaM2(ring)).toBeCloseTo(1, 4);
  });
});
