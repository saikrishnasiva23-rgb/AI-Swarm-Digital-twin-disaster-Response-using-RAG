// Headless tests for the navigation maths (no WebGL): angle handling, ground-plane directions, target offsets, bounds clamp.
import { describe, it, expect } from 'vitest';
import * as Cesium from 'cesium';
import {
  DEG,
  clamp,
  wrapPi,
  shortestAngleDelta,
  easeInOutCubic,
  easeOutQuart,
  enuAxes,
  groundDirections,
  offsetTarget,
  metersPerPixel,
  panStepMeters,
  lerpTarget,
  clampToBounds,
} from '../../src/render/core/navigation/viewMath.js';

const P = Cesium.Cartesian3.fromDegrees(79.8083, 11.9416, 0);
const dist = (a, b) => Cesium.Cartesian3.distance(a, b);

describe('angles and easing', () => {
  it('wraps and takes the shortest way round', () => {
    expect(wrapPi(3 * Math.PI)).toBeCloseTo(Math.PI, 9);
    expect(shortestAngleDelta(350 * DEG, 10 * DEG) / DEG).toBeCloseTo(20, 6);
    expect(shortestAngleDelta(10 * DEG, 350 * DEG) / DEG).toBeCloseTo(-20, 6);
  });
  it('clamps and eases monotonically from 0 to 1', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    for (const f of [easeInOutCubic, easeOutQuart]) {
      expect(f(0)).toBe(0);
      expect(f(1)).toBeCloseTo(1, 12);
      let prev = -1;
      for (let i = 0; i <= 20; i++) {
        const v = f(i / 20);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });
});

describe('ground directions', () => {
  it('forward points along the heading and right is 90 degrees clockwise', () => {
    const { east, north } = enuAxes(P);
    const dot = (a, b) => Cesium.Cartesian3.dot(a, b);
    const n = groundDirections(P, 0);
    expect(dot(n.forward, north)).toBeCloseTo(1, 6);
    expect(dot(n.right, east)).toBeCloseTo(1, 6);
    const e = groundDirections(P, 90 * DEG);
    expect(dot(e.forward, east)).toBeCloseTo(1, 6);
    expect(dot(e.right, north)).toBeCloseTo(-1, 6);
  });
});

describe('offsetTarget', () => {
  it('moves the requested number of metres and re-seats on the terrain', () => {
    const moved = offsetTarget(P, 0, 1000, 0, () => 25);
    const c = Cesium.Cartographic.fromCartesian(moved);
    expect(c.height).toBeCloseTo(25, 3);
    const flat = Cesium.Cartesian3.fromRadians(c.longitude, c.latitude, 0);
    expect(dist(Cesium.Cartesian3.fromDegrees(79.8083, 11.9416, 0), flat)).toBeGreaterThan(995);
    expect(dist(Cesium.Cartesian3.fromDegrees(79.8083, 11.9416, 0), flat)).toBeLessThan(1005);
    expect(c.latitude / DEG).toBeGreaterThan(11.9416);
  });
  it('keeps the height when no ground callback answers', () => {
    // heading 0 (facing north): "right" is east, so longitude increases
    const moved = offsetTarget(P, 0, 0, 500, () => undefined);
    const c = Cesium.Cartographic.fromCartesian(moved);
    expect(Math.abs(c.height)).toBeLessThan(0.1);
    expect(c.longitude / DEG).toBeGreaterThan(79.8083);
    // heading 90 (facing east): "right" is south, so latitude decreases
    const s = Cesium.Cartographic.fromCartesian(offsetTarget(P, 90 * DEG, 0, 500, () => undefined));
    expect(s.latitude / DEG).toBeLessThan(11.9416);
  });
});

describe('scale helpers', () => {
  it('computes metres per pixel and bounded pan steps', () => {
    expect(metersPerPixel(60 * DEG, 1000, 1000)).toBeCloseTo((2 * 1000 * Math.tan(30 * DEG)) / 1000, 9);
    expect(panStepMeters(10, 0.22)).toBe(8);
    expect(panStepMeters(1e9, 0.22)).toBe(60000);
    expect(panStepMeters(5000, 0.22)).toBeCloseTo(1100, 6);
  });
  it('interpolates targets along the surface', () => {
    const a = Cesium.Cartesian3.fromDegrees(79.8, 11.9, 10);
    const b = Cesium.Cartesian3.fromDegrees(79.9, 12.0, 30);
    const mid = Cesium.Cartographic.fromCartesian(lerpTarget(a, b, 0.5));
    expect(mid.longitude / DEG).toBeCloseTo(79.85, 6);
    expect(mid.latitude / DEG).toBeCloseTo(11.95, 6);
    expect(mid.height).toBeCloseTo(20, 4);
  });
});

describe('bounds clamp', () => {
  it('pulls positions back inside the box and reports a change', () => {
    const bounds = { west: 79, south: 11, east: 80, north: 13 };
    const inside = new Cesium.Cartographic(79.5 * DEG, 12 * DEG, 100);
    expect(clampToBounds(inside, bounds)).toBe(false);
    const outside = new Cesium.Cartographic(85 * DEG, 5 * DEG, 100);
    expect(clampToBounds(outside, bounds)).toBe(true);
    expect(outside.longitude / DEG).toBeCloseTo(80, 9);
    expect(outside.latitude / DEG).toBeCloseTo(11, 9);
  });
});
