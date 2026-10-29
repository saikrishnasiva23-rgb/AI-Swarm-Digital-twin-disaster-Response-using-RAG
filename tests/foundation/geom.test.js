import { describe, it, expect } from 'vitest';
import {
  EARTH_RADIUS_M, haversine, bearing, destinationPoint, lonLatToLocal, localToLonLat, metersPerDegLat, metersPerDegLon,
  polygonAreaM2, ringAreaM2, geometryAreaM2, polygonCentroid, pointInPolygon, pointInGeometry, distancePointToSegmentM,
  projectPointToSegment, nearestOnPolyline, polylineLengthM, cumulativeLengthsM, pointAlongPolyline, bboxOf,
  bboxIntersects, bboxContainsPoint, bboxUnion, expandBBox, simplify, circlePolygon, circleGeometry, ringSignedArea,
  metersToDegLat, metersToDegLon,
} from '../../src/geo/geom.js';
import { mulberry32 } from '../../src/core/rng.js';

const PUDU = [79.8083, 11.9416];

/** independent spherical-law-of-cosines distance used to cross-check haversine */
function slc(lon1, lat1, lon2, lat2) {
  const r = Math.PI / 180;
  const c = Math.sin(lat1 * r) * Math.sin(lat2 * r) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return EARTH_RADIUS_M * Math.acos(Math.min(1, c));
}

describe('haversine', () => {
  it('matches published distances', () => {
    // London - Paris ~ 343.6 km, Puducherry - Chennai ~ 136-137 km (great circle)
    expect(haversine(-0.1278, 51.5074, 2.3522, 48.8566) / 1000).toBeGreaterThan(343);
    expect(haversine(-0.1278, 51.5074, 2.3522, 48.8566) / 1000).toBeLessThan(344.5);
    const d = haversine(79.8083, 11.9416, 80.2707, 13.0827) / 1000;
    expect(d).toBeGreaterThan(135.5);
    expect(d).toBeLessThan(138);
  });

  it('one degree of latitude / of equatorial longitude is 111.195 km', () => {
    expect(haversine(0, 0, 0, 1)).toBeCloseTo(111194.93, 0);
    expect(haversine(0, 0, 1, 0)).toBeCloseTo(111194.93, 0);
  });

  it('agrees with the spherical law of cosines on random pairs and is symmetric', () => {
    const rnd = mulberry32(9);
    for (let k = 0; k < 300; k++) {
      const a = [79.6 + rnd() * 0.32, 11.8 + rnd() * 0.28];
      const b = [79.6 + rnd() * 0.32, 11.8 + rnd() * 0.28];
      const h = haversine(a[0], a[1], b[0], b[1]);
      expect(Math.abs(h - slc(a[0], a[1], b[0], b[1]))).toBeLessThan(0.05);
      expect(haversine(b[0], b[1], a[0], a[1])).toBeCloseTo(h, 9);
    }
    expect(haversine(79.8, 11.9, 79.8, 11.9)).toBe(0);
  });

  it('accepts [lon,lat] arrays and {lon,lat} objects', () => {
    const d4 = haversine(79.8, 11.9, 79.9, 12.0);
    expect(haversine([79.8, 11.9], [79.9, 12.0])).toBeCloseTo(d4, 9);
    expect(haversine({ lon: 79.8, lat: 11.9 }, { lon: 79.9, lat: 12.0 })).toBeCloseTo(d4, 9);
  });

  it('JIPMER to IGGGH (two real hospitals) is about 4.2 km', () => {
    const d = haversine(79.7995, 11.952, 79.8325, 11.9319);
    expect(d).toBeGreaterThan(4100);
    expect(d).toBeLessThan(4400);
  });
});

describe('bearing / destinationPoint', () => {
  it('cardinal bearings', () => {
    expect(bearing(79.8, 11.9, 79.8, 12.0)).toBeCloseTo(0, 6);
    expect(bearing(79.8, 11.9, 79.9, 11.9)).toBeCloseTo(90, 1);
    expect(bearing(79.8, 12.0, 79.8, 11.9)).toBeCloseTo(180, 6);
    expect(bearing(79.9, 11.9, 79.8, 11.9)).toBeCloseTo(270, 1);
    expect(bearing([79.8, 11.9], [79.8, 12.0])).toBeCloseTo(0, 6);
  });

  it('destinationPoint is the inverse of (distance, bearing)', () => {
    const rnd = mulberry32(11);
    for (let k = 0; k < 200; k++) {
      const b = rnd() * 360;
      const d = 50 + rnd() * 40000;
      const p = destinationPoint(PUDU[0], PUDU[1], b, d);
      expect(Math.abs(haversine(PUDU[0], PUDU[1], p[0], p[1]) - d) / d).toBeLessThan(1e-9);
      const bb = bearing(PUDU[0], PUDU[1], p[0], p[1]);
      expect(Math.abs(((bb - b + 540) % 360) - 180)).toBeLessThan(0.05);
    }
  });
});

describe('local metric', () => {
  it('metersPerDeg constants follow ARCHITECTURE section 3', () => {
    expect(metersPerDegLat()).toBe(110574);
    expect(metersPerDegLat(45)).toBe(110574);
    expect(metersPerDegLon(0)).toBeCloseTo(111320, 6);
    expect(metersPerDegLon(11.9416)).toBeCloseTo(111320 * Math.cos((11.9416 * Math.PI) / 180), 6);
    expect(metersToDegLat(110574)).toBeCloseTo(1, 12);
    expect(metersToDegLon(metersPerDegLon(12), 12)).toBeCloseTo(1, 12);
  });

  it('lonLatToLocal / localToLonLat round trip and agree with haversine within 0.7%', () => {
    const rnd = mulberry32(3);
    for (let k = 0; k < 200; k++) {
      const lon = 79.7 + rnd() * 0.2;
      const lat = 11.85 + rnd() * 0.2;
      const xy = lonLatToLocal(lon, lat);
      const back = localToLonLat(xy[0], xy[1]);
      expect(back[0]).toBeCloseTo(lon, 10);
      expect(back[1]).toBeCloseTo(lat, 10);
      const dLocal = Math.hypot(xy[0], xy[1]);
      const dGc = haversine(PUDU[0], PUDU[1], lon, lat);
      if (dGc > 500) expect(Math.abs(dLocal - dGc) / dGc).toBeLessThan(0.007);
    }
    const o = lonLatToLocal(79.81, 11.95, [79.81, 11.95]);
    expect(o).toEqual([0, 0]);
    const o2 = lonLatToLocal(79.82, 11.96, { lon: 79.81, lat: 11.95 });
    expect(o2[0]).toBeCloseTo(0.01 * metersPerDegLon(11.95), 6);
    expect(o2[1]).toBeCloseTo(0.01 * 110574, 6);
  });
});

describe('polygon area / centroid / containment', () => {
  /** rectangle ring of w x h metres (local metric) around (lon0,lat0) */
  const rect = (lon0, lat0, w, h) => {
    const dx = w / metersPerDegLon(lat0);
    const dy = h / 110574;
    return [[lon0, lat0], [lon0 + dx, lat0], [lon0 + dx, lat0 + dy], [lon0, lat0 + dy], [lon0, lat0]];
  };

  it('area of a 1 km x 1 km square is 1e6 m2 (local metric) and within 1% of spherical truth', () => {
    const ring = rect(79.8, 11.94, 1000, 1000);
    expect(ringAreaM2(ring)).toBeGreaterThan(0.9995e6);
    expect(ringAreaM2(ring)).toBeLessThan(1.0005e6);
    // great-circle sides: ~1000 m of local metric is ~1004-1005 m of haversine
    const w = haversine(ring[0][0], ring[0][1], ring[1][0], ring[1][1]);
    const h = haversine(ring[0][0], ring[0][1], ring[3][0], ring[3][1]);
    expect(Math.abs(ringAreaM2(ring) / (w * h) - 1)).toBeLessThan(0.01);
  });

  it('is orientation independent and ignores the closing vertex', () => {
    const ring = rect(79.8, 11.94, 300, 200);
    const open = ring.slice(0, 4);
    const cw = ring.slice().reverse();
    expect(polygonAreaM2(ring)).toBeCloseTo(polygonAreaM2(open), 3);
    expect(polygonAreaM2(ring)).toBeCloseTo(polygonAreaM2(cw), 3);
    expect(polygonAreaM2(ring)).toBeGreaterThan(59900);
    expect(polygonAreaM2(ring)).toBeLessThan(60100);
    expect(polygonAreaM2([])).toBe(0);
    expect(polygonAreaM2([[1, 1], [2, 2]])).toBe(0);
  });

  it('subtracts holes and supports GeoJSON geometries', () => {
    const outer = rect(79.8, 11.94, 1000, 1000);
    const hole = rect(79.8 + 200 / metersPerDegLon(11.94), 11.94 + 200 / 110574, 400, 400);
    const withHole = polygonAreaM2([outer, hole]);
    expect(withHole).toBeCloseTo(polygonAreaM2(outer) - polygonAreaM2(hole), 2);
    expect(geometryAreaM2({ type: 'Polygon', coordinates: [outer, hole] })).toBeCloseTo(withHole, 6);
    expect(geometryAreaM2({ type: 'MultiPolygon', coordinates: [[outer], [hole]] })).toBeCloseTo(polygonAreaM2(outer) + polygonAreaM2(hole), 6);
    expect(geometryAreaM2({ type: 'Point', coordinates: [0, 0] })).toBe(0);
  });

  it('centroid of a rectangle is its centre; triangle centroid is the vertex mean', () => {
    const ring = rect(79.8, 11.94, 400, 300);
    const c = polygonCentroid(ring);
    expect(c[0]).toBeCloseTo((ring[0][0] + ring[1][0]) / 2, 9);
    expect(c[1]).toBeCloseTo((ring[0][1] + ring[2][1]) / 2, 9);
    const tri = [[79.80, 11.94], [79.82, 11.94], [79.81, 11.97]];
    const t = polygonCentroid(tri);
    expect(t[0]).toBeCloseTo((79.80 + 79.82 + 79.81) / 3, 9);
    expect(t[1]).toBeCloseTo((11.94 + 11.94 + 11.97) / 3, 9);
    const degenerate = polygonCentroid([[1, 1], [2, 2], [3, 3]]);
    expect(degenerate).toEqual([2, 2]);
  });

  it('pointInPolygon: convex, concave (U shape), holes, multipolygon', () => {
    const square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
    expect(pointInPolygon(5, 5, square)).toBe(true);
    expect(pointInPolygon(11, 5, square)).toBe(false);
    expect(pointInPolygon(-0.1, 5, square)).toBe(false);
    const u = [[0, 0], [9, 0], [9, 9], [6, 9], [6, 3], [3, 3], [3, 9], [0, 9], [0, 0]];
    expect(pointInPolygon(1, 8, u)).toBe(true); // left arm
    expect(pointInPolygon(4.5, 8, u)).toBe(false); // the notch
    expect(pointInPolygon(4.5, 1, u)).toBe(true); // base
    const hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
    expect(pointInPolygon(5, 5, [square, hole])).toBe(false);
    expect(pointInPolygon(2, 2, [square, hole])).toBe(true);
    expect(pointInPolygon(5, 5, [])).toBe(false);
    const mp = { type: 'MultiPolygon', coordinates: [[square, hole], [[[20, 20], [30, 20], [30, 30], [20, 30], [20, 20]]]] };
    expect(pointInGeometry(25, 25, mp)).toBe(true);
    expect(pointInGeometry(5, 5, mp)).toBe(false);
    expect(pointInGeometry(2, 2, mp)).toBe(true);
    expect(pointInGeometry(15, 15, mp)).toBe(false);
  });

  it('ringSignedArea is positive counter-clockwise', () => {
    const ccw = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
    expect(ringSignedArea(ccw)).toBeCloseTo(1, 12);
    expect(ringSignedArea(ccw.slice().reverse())).toBeCloseTo(-1, 12);
  });
});

describe('segments and polylines', () => {
  const a = [79.80, 11.94];
  const b = [79.81, 11.94]; // ~1.09 km east-west segment

  it('perpendicular distance is exact great-circle distance to the foot point', () => {
    const lat = 11.94 + 100 / 111194.93; // 100 m due north of the segment middle
    const mid = (a[0] + b[0]) / 2;
    const d = distancePointToSegmentM(mid, lat, a[0], a[1], b[0], b[1]);
    expect(d).toBeCloseTo(100, 2);
    const p = projectPointToSegment(mid, lat, a[0], a[1], b[0], b[1]);
    expect(p.t).toBeCloseTo(0.5, 6);
    expect(p.lon).toBeCloseTo(mid, 9);
    expect(p.lat).toBeCloseTo(11.94, 9);
  });

  it('clamps to the end points beyond the segment', () => {
    const d = distancePointToSegmentM(79.79, 11.94, a[0], a[1], b[0], b[1]);
    expect(d).toBeCloseTo(haversine(79.79, 11.94, a[0], a[1]), 4);
    expect(projectPointToSegment(79.79, 11.94, a[0], a[1], b[0], b[1]).t).toBe(0);
    expect(projectPointToSegment(79.83, 11.94, a[0], a[1], b[0], b[1]).t).toBe(1);
    // degenerate zero-length segment
    expect(distancePointToSegmentM(79.8, 11.95, a[0], a[1], a[0], a[1])).toBeCloseTo(haversine(79.8, 11.95, a[0], a[1]), 6);
  });

  it('never exceeds the distance to either end point (random)', () => {
    const rnd = mulberry32(21);
    for (let k = 0; k < 300; k++) {
      const p = [79.79 + rnd() * 0.03, 11.93 + rnd() * 0.02];
      const d = distancePointToSegmentM(p[0], p[1], a[0], a[1], b[0], b[1]);
      expect(d).toBeLessThanOrEqual(haversine(p[0], p[1], a[0], a[1]) + 1e-6);
      expect(d).toBeLessThanOrEqual(haversine(p[0], p[1], b[0], b[1]) + 1e-6);
    }
  });

  it('polylineLengthM sums haversine segments; cumulativeLengthsM / pointAlongPolyline agree', () => {
    const line = [[79.80, 11.94], [79.81, 11.94], [79.81, 11.95]];
    const l1 = haversine(79.80, 11.94, 79.81, 11.94);
    const l2 = haversine(79.81, 11.94, 79.81, 11.95);
    expect(polylineLengthM(line)).toBeCloseTo(l1 + l2, 6);
    expect(polylineLengthM([[1, 1]])).toBe(0);
    const cum = cumulativeLengthsM(line);
    expect(Array.from(cum)).toEqual([0, l1, l1 + l2].map((v) => expect.closeTo(v, 6)));
    const mid = pointAlongPolyline(line, l1 / 2);
    expect(mid.lon).toBeCloseTo(79.805, 9);
    expect(mid.lat).toBeCloseTo(11.94, 9);
    expect(mid.bearing).toBeCloseTo(90, 1);
    const turn = pointAlongPolyline(line, l1 + l2 / 2);
    expect(turn.lon).toBeCloseTo(79.81, 9);
    expect(turn.lat).toBeCloseTo(11.945, 9);
    expect(pointAlongPolyline(line, -5).lon).toBeCloseTo(79.80, 9);
    expect(pointAlongPolyline(line, 1e9).lat).toBeCloseTo(11.95, 9);
  });

  it('nearestOnPolyline returns the fraction of length', () => {
    const line = [[79.80, 11.94], [79.81, 11.94], [79.81, 11.95]];
    const l1 = haversine(79.80, 11.94, 79.81, 11.94);
    const l2 = haversine(79.81, 11.94, 79.81, 11.95);
    const r = nearestOnPolyline(79.805, 11.9405, line);
    expect(r.seg).toBe(0);
    expect(r.t).toBeCloseTo((l1 / 2) / (l1 + l2), 3);
    expect(r.distM).toBeCloseTo(0.0005 * 111194.93, 0);
    const r2 = nearestOnPolyline(79.8105, 11.9475, line);
    expect(r2.seg).toBe(1);
  });
});

describe('bbox helpers', () => {
  it('bboxOf handles coordinates, rings, polygons and GeoJSON', () => {
    expect(bboxOf([79.8, 11.9])).toEqual([79.8, 11.9, 79.8, 11.9]);
    expect(bboxOf([[79.8, 11.9], [79.9, 12.0]])).toEqual([79.8, 11.9, 79.9, 12.0]);
    const poly = { type: 'Polygon', coordinates: [[[1, 2], [3, 2], [3, 5], [1, 2]]] };
    expect(bboxOf(poly)).toEqual([1, 2, 3, 5]);
    const fc = { type: 'FeatureCollection', features: [
      { type: 'Feature', geometry: poly },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [-4, 9] } },
    ] };
    expect(bboxOf(fc)).toEqual([-4, 2, 3, 9]);
    expect(bboxOf([])).toBeNull();
    expect(bboxOf({ type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 5]]]] })).toEqual([0, 0, 6, 6]);
  });

  it('intersection / containment / union / expand', () => {
    expect(bboxIntersects([0, 0, 2, 2], [1, 1, 3, 3])).toBe(true);
    expect(bboxIntersects([0, 0, 2, 2], [2, 2, 3, 3])).toBe(true);
    expect(bboxIntersects([0, 0, 2, 2], [2.1, 0, 3, 3])).toBe(false);
    expect(bboxContainsPoint([0, 0, 2, 2], 1, 1)).toBe(true);
    expect(bboxContainsPoint([0, 0, 2, 2], 3, 1)).toBe(false);
    expect(bboxUnion([0, 0, 1, 1], [2, -1, 3, 0.5])).toEqual([0, -1, 3, 1]);
    const e = expandBBox([79.8, 11.9, 79.9, 12.0], 1000);
    expect(e[1]).toBeCloseTo(11.9 - 1000 / 110574, 9);
    expect(e[0]).toBeLessThan(79.8);
  });
});

describe('simplify (Douglas-Peucker)', () => {
  it('collapses a nearly straight line and keeps a real corner', () => {
    const straight = [];
    for (let i = 0; i <= 50; i++) straight.push([79.8 + i * 0.0002, 11.94 + (i % 2 ? 0.000002 : -0.000002)]);
    expect(simplify(straight, 1)).toHaveLength(2);
    const corner = [[79.80, 11.94], [79.805, 11.94], [79.81, 11.94], [79.81, 11.945], [79.81, 11.95]];
    const s = simplify(corner, 5);
    expect(s).toEqual([corner[0], corner[2], corner[4]]);
  });

  it('keeps every removed vertex within the tolerance of the simplified line (random walk)', () => {
    const rnd = mulberry32(77);
    const walk = [[79.8, 11.94]];
    for (let i = 0; i < 400; i++) {
      const p = walk[walk.length - 1];
      walk.push([p[0] + (rnd() - 0.4) * 0.0003, p[1] + (rnd() - 0.5) * 0.0003]);
    }
    const tol = 15;
    const s = simplify(walk, tol);
    expect(s.length).toBeLessThan(walk.length);
    expect(s[0]).toBe(walk[0]);
    expect(s[s.length - 1]).toBe(walk[walk.length - 1]);
    for (const p of walk) expect(nearestOnPolyline(p[0], p[1], s).distM).toBeLessThanOrEqual(tol * 1.02);
  });

  it('tolerance <= 0 returns a copy; closed rings stay closed with >= 4 vertices', () => {
    const ring = circlePolygon(79.8, 11.94, 100, 64);
    const copy = simplify(ring, 0);
    expect(copy).toEqual(ring);
    expect(copy).not.toBe(ring);
    const s = simplify(ring, 1);
    expect(s.length).toBeLessThan(ring.length);
    expect(s.length).toBeGreaterThanOrEqual(4);
    expect(s[0]).toEqual(s[s.length - 1]);
    const tiny = simplify(circlePolygon(79.8, 11.94, 2, 8), 50);
    expect(tiny.length).toBeGreaterThanOrEqual(4);
  });
});

describe('circlePolygon', () => {
  it('is a closed CCW ring at constant great-circle radius with area ~ pi r^2', () => {
    const r = 1500;
    const ring = circlePolygon(79.8083, 11.9416, r, 96);
    expect(ring).toHaveLength(97);
    expect(ring[0]).toEqual(ring[96]);
    expect(ringSignedArea(ring)).toBeGreaterThan(0);
    for (const p of ring) expect(haversine(79.8083, 11.9416, p[0], p[1])).toBeCloseTo(r, 4);
    const expected = Math.PI * r * r * (Math.sin((2 * Math.PI) / 96) / ((2 * Math.PI) / 96)); // inscribed polygon
    expect(Math.abs(polygonAreaM2(ring) / expected - 1)).toBeLessThan(0.012); // metric difference < 1.2 %
    const g = circleGeometry(79.8, 11.94, 100, 16);
    expect(g.type).toBe('Polygon');
    expect(g.coordinates[0]).toHaveLength(17);
  });
});
