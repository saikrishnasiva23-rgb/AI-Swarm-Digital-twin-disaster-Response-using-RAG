import { describe, it, expect } from 'vitest';
import { Grid } from '../../src/geo/Grid.js';
import { contourPolygons } from '../../src/geo/contours.js';
import {
  polygonAreaM2, polygonCentroid, pointInGeometry, ringSignedArea, metersPerDegLon, haversine,
} from '../../src/geo/geom.js';

// 40 m grid around the study centre
const grid = Grid.fromBBox({ west: 79.75, south: 11.89, east: 79.87, north: 12.0 }, 40);
const mx = metersPerDegLon((grid.south + grid.north) / 2);

/** metres from (lon0,lat0) to a cell centre in the grid's own metric (cellMx/cellMy) */
function distField(lon0, lat0, fn) {
  const f = grid.newField();
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const dx = (grid.lon(c) - lon0) * mx;
      const dy = (grid.lat(r) - lat0) * 110574;
      f[grid.idx(c, r)] = fn(Math.hypot(dx, dy), dx, dy);
    }
  }
  return f;
}

describe('contourPolygons on a synthetic cone', () => {
  const lon0 = 79.8123; // deliberately off-centre so any flip/shift error shows up
  const lat0 = 11.9561;
  const R = 4000;
  const cone = distField(lon0, lat0, (d) => Math.max(0, R - d));

  it('area of the r0 = 1500 m contour is pi r^2 within 0.6 %', () => {
    const [res] = contourPolygons(grid, cone, [R - 1500]);
    expect(res.polygons).toHaveLength(1);
    const expected = Math.PI * 1500 * 1500;
    expect(Math.abs(res.areaM2 / expected - 1)).toBeLessThan(0.006);
    expect(res.areaKm2).toBeCloseTo(res.areaM2 / 1e6, 9);
    expect(res.areasM2).toHaveLength(1);
    expect(res.multiPolygon.type).toBe('MultiPolygon');
    expect(res.multiPolygon.coordinates).toHaveLength(1);
    expect(res.polygons[0].type).toBe('Polygon');
  });

  it('is correctly registered: centred on the cone peak (north-up rows, cell-centre registration)', () => {
    const [res] = contourPolygons(grid, cone, [R - 1500]);
    const c = polygonCentroid(res.polygons[0].coordinates[0]);
    expect(haversine(c[0], c[1], lon0, lat0)).toBeLessThan(6);
    // radius check: every vertex is ~1500 m from the peak (grid metric)
    for (const p of res.polygons[0].coordinates[0]) {
      const d = Math.hypot((p[0] - lon0) * mx, (p[1] - lat0) * 110574);
      expect(Math.abs(d - 1500)).toBeLessThan(8);
    }
    expect(pointInGeometry(lon0, lat0, res.polygons[0])).toBe(true);
    expect(pointInGeometry(lon0, lat0 + 2000 / 110574, res.polygons[0])).toBe(false);
    expect(pointInGeometry(lon0 + 1000 / mx, lat0, res.polygons[0])).toBe(true);
  });

  it('nested thresholds shrink; areas follow pi (R - t)^2', () => {
    const ts = [500, 1500, 2500, 3500];
    const res = contourPolygons(grid, cone, ts);
    expect(res.map((r) => r.threshold)).toEqual(ts);
    for (let i = 1; i < res.length; i++) expect(res[i].areaM2).toBeLessThan(res[i - 1].areaM2);
    for (const r of res) {
      const rad = R - r.threshold;
      expect(Math.abs(r.areaM2 / (Math.PI * rad * rad) - 1)).toBeLessThan(0.01);
    }
  });

  it('unsmoothed (blocky) contours are within 6 % area; smoothing improves accuracy', () => {
    const t = R - 1500;
    const expected = Math.PI * 1500 * 1500;
    const [blocky] = contourPolygons(grid, cone, [t], { smooth: false });
    const [smooth] = contourPolygons(grid, cone, [t], { smooth: true });
    expect(Math.abs(blocky.areaM2 / expected - 1)).toBeLessThan(0.06);
    expect(Math.abs(smooth.areaM2 / expected - 1)).toBeLessThanOrEqual(Math.abs(blocky.areaM2 / expected - 1) + 1e-9);
  });

  it('RFC 7946 winding: exterior counter-clockwise, holes clockwise; coordinates have <= 6 decimals', () => {
    const ring = distField(lon0, lat0, (d) => (d > 800 && d < 2000 ? 1 : 0));
    const [res] = contourPolygons(grid, ring, [0.5]);
    expect(res.polygons).toHaveLength(1);
    const rings = res.polygons[0].coordinates;
    expect(rings).toHaveLength(2); // annulus: outer + hole
    expect(ringSignedArea(rings[0])).toBeGreaterThan(0);
    expect(ringSignedArea(rings[1])).toBeLessThan(0);
    for (const rg of rings) {
      expect(rg[0]).toEqual(rg[rg.length - 1]);
      for (const p of rg) {
        expect(Math.abs(p[0] * 1e6 - Math.round(p[0] * 1e6))).toBeLessThan(1e-4);
        expect(Math.abs(p[1] * 1e6 - Math.round(p[1] * 1e6))).toBeLessThan(1e-4);
      }
    }
    const expected = Math.PI * (2000 * 2000 - 800 * 800);
    // the annulus 800 < d < 2000 is sampled on a 40 m grid: boundaries are linear-interpolated between 0 and 1 values
    expect(Math.abs(res.areaM2 / expected - 1)).toBeLessThan(0.05);
    expect(res.areaM2).toBeCloseTo(polygonAreaM2(rings), 6);
    expect(pointInGeometry(lon0, lat0, res.polygons[0])).toBe(false); // centre is in the hole
  });

  it('returns separate polygons for separate peaks', () => {
    const lonB = 79.8456;
    const latB = 11.9102;
    const two = grid.newField();
    const a = distField(lon0, lat0, (d) => Math.max(0, 2000 - d));
    const b = distField(lonB, latB, (d) => Math.max(0, 2000 - d));
    for (let i = 0; i < two.length; i++) two[i] = Math.max(a[i], b[i]);
    const [res] = contourPolygons(grid, two, [1000]);
    expect(res.polygons).toHaveLength(2);
    expect(res.areasM2[0] / res.areasM2[1]).toBeGreaterThan(0.97);
    expect(res.areasM2[0] / res.areasM2[1]).toBeLessThan(1.03);
  });

  it('closes against the grid border and treats NaN as below the threshold', () => {
    const ones = grid.newField().fill(1);
    const [full] = contourPolygons(grid, ones, [0.5]);
    expect(full.polygons).toHaveLength(1);
    let total = 0;
    for (let r = 0; r < grid.rows; r++) total += grid.cellAreaM2(r) * grid.cols;
    expect(Math.abs(full.areaM2 / total - 1)).toBeLessThan(1e-4);
    const ring = full.polygons[0].coordinates[0];
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    expect(Math.min(...lons)).toBeCloseTo(grid.west, 5);
    expect(Math.max(...lons)).toBeCloseTo(grid.east, 5);
    expect(Math.min(...lats)).toBeCloseTo(grid.south, 5);
    expect(Math.max(...lats)).toBeCloseTo(grid.north, 5);
    const holey = grid.newField().fill(1);
    for (let r = 100; r < 110; r++) for (let c = 100; c < 110; c++) holey[grid.idx(c, r)] = NaN;
    const [h] = contourPolygons(grid, holey, [0.5]);
    expect(h.polygons[0].coordinates).toHaveLength(2);
    expect(h.areaM2).toBeLessThan(full.areaM2);
  });

  it('empty result when nothing reaches the threshold; options minAreaM2 / simplifyM / chaikin', () => {
    const [none] = contourPolygons(grid, cone, [R + 1]);
    expect(none.polygons).toHaveLength(0);
    expect(none.areaM2).toBe(0);
    const [base] = contourPolygons(grid, cone, [R - 1500]);
    const [small] = contourPolygons(grid, cone, [R - 1500], { minAreaM2: 1e8 });
    expect(small.polygons).toHaveLength(0);
    const [simp] = contourPolygons(grid, cone, [R - 1500], { simplifyM: 8 });
    expect(simp.polygons[0].coordinates[0].length).toBeLessThan(base.polygons[0].coordinates[0].length);
    expect(Math.abs(simp.areaM2 / base.areaM2 - 1)).toBeLessThan(0.02);
    const [round] = contourPolygons(grid, cone, [R - 1500], { chaikin: 1 });
    expect(round.polygons[0].coordinates[0].length).toBeGreaterThan(base.polygons[0].coordinates[0].length);
    expect(Math.abs(round.areaM2 / base.areaM2 - 1)).toBeLessThan(0.01);
  });

  it('rejects a field shorter than the grid', () => {
    expect(() => contourPolygons(grid, new Float32Array(10), [1])).toThrow(/field length/);
  });
});
