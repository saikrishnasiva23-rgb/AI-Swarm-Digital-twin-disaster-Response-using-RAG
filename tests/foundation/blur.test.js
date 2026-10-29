import { describe, it, expect } from 'vitest';
import { Grid } from '../../src/geo/Grid.js';
import { gaussianBlur, fastGaussianBlur, boxBlur, gaussianKernel, sigmaCellsFromMeters } from '../../src/geo/blur.js';
import { mulberry32 } from '../../src/core/rng.js';

const grid = new Grid({ west: 0, south: 0, east: 100, north: 80, cols: 100, rows: 80 });
const sum = (f) => {
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i];
  return s;
};

describe('gaussianBlur', () => {
  it('keeps a constant field constant (normalised kernel + edge clamp)', () => {
    const f = new Float32Array(grid.size).fill(3.5);
    gaussianBlur(f, grid, 4);
    for (let i = 0; i < f.length; i += 37) expect(f[i]).toBeCloseTo(3.5, 4);
  });

  it('conserves mass for an interior blob (relative error < 1e-5) and returns the same array', () => {
    const f = new Float32Array(grid.size);
    const rnd = mulberry32(1);
    for (let r = 30; r < 50; r++) for (let c = 40; c < 60; c++) f[grid.idx(c, r)] = rnd() * 10;
    const before = sum(f);
    const out = gaussianBlur(f, grid, 3);
    expect(out).toBe(f);
    expect(Math.abs(sum(f) - before) / before).toBeLessThan(1e-5);
  });

  it('turns a delta into a symmetric Gaussian with the requested sigma', () => {
    const f = new Float32Array(grid.size);
    f[grid.idx(50, 40)] = 1;
    gaussianBlur(f, grid, 4);
    let m0 = 0;
    let m2x = 0;
    let m2y = 0;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const v = f[grid.idx(c, r)];
        m0 += v;
        m2x += v * (c - 50) ** 2;
        m2y += v * (r - 40) ** 2;
      }
    }
    expect(m0).toBeCloseTo(1, 5);
    expect(Math.sqrt(m2x / m0)).toBeGreaterThan(3.85);
    expect(Math.sqrt(m2x / m0)).toBeLessThan(4.1);
    expect(Math.sqrt(m2y / m0)).toBeGreaterThan(3.85);
    expect(Math.sqrt(m2y / m0)).toBeLessThan(4.1);
    // symmetry about the centre cell
    expect(f[grid.idx(54, 40)]).toBeCloseTo(f[grid.idx(46, 40)], 7);
    expect(f[grid.idx(50, 44)]).toBeCloseTo(f[grid.idx(50, 36)], 7);
    expect(f[grid.idx(50, 40)]).toBeGreaterThan(f[grid.idx(51, 40)]);
  });

  it('works on Float64Array with a supplied scratch buffer, and sigma <= 0 is a no-op', () => {
    const f = new Float64Array(grid.size);
    f[grid.idx(10, 10)] = 5;
    const scratch = new Float64Array(grid.size);
    gaussianBlur(f, grid, 2, scratch);
    expect(sum(f)).toBeCloseTo(5, 8);
    const g = new Float32Array(grid.size);
    g[7] = 2;
    gaussianBlur(g, grid, 0);
    gaussianBlur(g, grid, NaN);
    expect(g[7]).toBe(2);
    expect(sum(g)).toBe(2);
  });

  it('edge clamp: a blob at the border stays finite and non-negative', () => {
    const f = new Float32Array(grid.size);
    f[grid.idx(0, 0)] = 10;
    gaussianBlur(f, grid, 3);
    for (let i = 0; i < f.length; i++) {
      expect(Number.isFinite(f[i])).toBe(true);
      expect(f[i]).toBeGreaterThanOrEqual(0);
    }
    expect(f[grid.idx(0, 0)]).toBeGreaterThan(f[grid.idx(5, 5)]);
  });

  it('kernel helper is normalised; sigmaCellsFromMeters converts using the cell size', () => {
    const k = gaussianKernel(2.5);
    expect(k.w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(k.radius).toBe(8);
    expect(sigmaCellsFromMeters({ cellMx: 40, cellMy: 40 }, 200)).toBe(5);
  });

  it('blurs the 871x774 real-size grid in reasonable time', () => {
    const big = Grid.fromBBox({ west: 79.6, south: 11.8, east: 79.92, north: 12.08 }, 40);
    const f = new Float32Array(big.size);
    f[big.idx(400, 400)] = 1000;
    const t = performance.now();
    gaussianBlur(f, big, 5);
    expect(performance.now() - t).toBeLessThan(4000);
    expect(sum(f)).toBeCloseTo(1000, 1);
  });
});

describe('boxBlur', () => {
  it('turns a delta into a (2r+1)^2 uniform square and conserves mass', () => {
    const f = new Float32Array(grid.size);
    f[grid.idx(50, 40)] = 25;
    boxBlur(f, grid, 2);
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) expect(f[grid.idx(50 + dc, 40 + dr)]).toBeCloseTo(1, 5);
    expect(f[grid.idx(53, 40)]).toBeCloseTo(0, 6);
    expect(sum(f)).toBeCloseTo(25, 4);
  });

  it('radius 0 is a no-op; multiple passes keep mass; constant field is preserved', () => {
    const f = new Float32Array(grid.size).fill(2);
    boxBlur(f, grid, 0);
    expect(f[0]).toBe(2);
    boxBlur(f, grid, 3, undefined, 3);
    for (let i = 0; i < f.length; i += 53) expect(f[i]).toBeCloseTo(2, 4);
    const g = new Float32Array(grid.size);
    g[grid.idx(50, 40)] = 9;
    boxBlur(g, grid, 3, undefined, 3);
    expect(sum(g)).toBeCloseTo(9, 4);
  });
});

describe('fastGaussianBlur (three boxes)', () => {
  it('approximates the exact Gaussian (peak error < 9 %, effective sigma within 10 %) and conserves mass', () => {
    const a = new Float32Array(grid.size);
    const b = new Float32Array(grid.size);
    a[grid.idx(50, 40)] = 1;
    b[grid.idx(50, 40)] = 1;
    gaussianBlur(a, grid, 4);
    fastGaussianBlur(b, grid, 4);
    let maxDiff = 0;
    for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
    expect(maxDiff).toBeLessThan(0.09 * a[grid.idx(50, 40)]);
    let m0 = 0;
    let m2 = 0;
    for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) { const v = b[grid.idx(c, r)]; m0 += v; m2 += v * (c - 50) ** 2; }
    expect(Math.sqrt(m2 / m0)).toBeGreaterThan(3.6);
    expect(Math.sqrt(m2 / m0)).toBeLessThan(4.1);
    expect(sum(b)).toBeCloseTo(1, 4);
    const c = new Float32Array(grid.size);
    fastGaussianBlur(c, grid, -1);
    expect(sum(c)).toBe(0);
  });
});
