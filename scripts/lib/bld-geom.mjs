/**
 * DATA-BUILD-BUILDINGS — footprint geometry helpers (pure functions, no I/O).
 *
 * Metric: the local equirectangular metric of ARCHITECTURE 3 (same constants as src/geo/geom.js so areas
 * agree with the runtime): 110 574 m per degree of latitude, 111 320·cos(lat) m per degree of longitude.
 * Rings are `[[lon,lat],...]`; "closed" means first vertex repeated at the end.
 *
 *   distinctRing(ring)            drop closing vertex + consecutive duplicates (open ring)
 *   closeRing(open)               append the first vertex
 *   ringAreaM2 / ringSignedAreaDeg / ringCentroid
 *   simplifyRingDP(open, tolM)    Douglas–Peucker on a closed ring (split at vertex 0 and its farthest vertex)
 *   simplifyFootprint(ring, {toleranceM:0.25, maxVertices:40}) → {ring (closed, CCW, 6 dp), toleranceM, vertsIn, vertsOut}
 *   orientationDeg(ring)          long-axis azimuth of the minimum-area bounding rectangle, deg clockwise from north in [0,180)
 *   assembleRings(chains)         join open member ways (arrays of [lon,lat]) end-to-end into closed rings
 *   pointInRing / distPointToRingM / ringBBox
 */

export const M_PER_DEG_LAT = 110574;
export const M_PER_DEG_LON_EQ = 111320;
const DEG = Math.PI / 180;

/** metres per degree of longitude at `lat` */
export const mPerDegLon = (lat) => M_PER_DEG_LON_EQ * Math.cos(lat * DEG);

/**
 * Open ring without the closing vertex and without consecutive duplicate vertices.
 * @param {number[][]} ring
 * @returns {number[][]}
 */
export function distinctRing(ring) {
  const out = [];
  for (const p of ring) {
    const q = out[out.length - 1];
    if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p);
  }
  while (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out;
}

/** Number of distinct vertices (by exact coordinate) of a ring. */
export function distinctVertexCount(ring) {
  const s = new Set();
  for (const p of ring) s.add(`${p[0]},${p[1]}`);
  return s.size;
}

/**
 * Close an open ring (copy).
 * @param {number[][]} open
 */
export function closeRing(open) {
  return [...open, [open[0][0], open[0][1]]];
}

/**
 * Signed area in squared degrees (lon/lat planar; > 0 = counter-clockwise, RFC 7946 outer ring orientation).
 * @param {number[][]} ring open or closed
 */
export function ringSignedAreaDeg(ring) {
  const n = ring.length;
  if (n < 3) return 0;
  const x0 = ring[0][0];
  const y0 = ring[0][1];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    s += (a[0] - x0) * (b[1] - y0) - (b[0] - x0) * (a[1] - y0);
  }
  return s / 2;
}

/**
 * Project a ring into local metres about `origin` ([lon,lat]); returns [[x,y],...].
 * @param {number[][]} ring
 * @param {number[]} origin
 */
export function toLocal(ring, origin) {
  const kx = mPerDegLon(origin[1]);
  return ring.map((p) => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * M_PER_DEG_LAT]);
}

/**
 * Absolute area in m² (shoelace in the local metric with per-vertex cos(lat), as src/geo/geom.js ringAreaM2).
 * @param {number[][]} ring open or closed
 */
export function ringAreaM2(ring) {
  const n = ring.length;
  if (n < 3) return 0;
  const lon0 = ring[0][0];
  const lat0 = ring[0][1];
  let s = 0;
  let px = 0;
  let py = 0;
  let fx = 0;
  let fy = 0;
  for (let i = 0; i < n; i++) {
    const lat = ring[i][1];
    const x = (ring[i][0] - lon0) * M_PER_DEG_LON_EQ * Math.cos(lat * DEG);
    const y = (lat - lat0) * M_PER_DEG_LAT;
    if (i === 0) {
      fx = x; fy = y;
    } else {
      s += px * y - x * py;
    }
    px = x; py = y;
  }
  s += px * fy - fx * py;
  return Math.abs(s) / 2;
}

/**
 * Area-weighted centroid [lon,lat] (falls back to the vertex mean for zero-area rings).
 * @param {number[][]} ring open or closed
 */
export function ringCentroid(ring) {
  const r = distinctRing(ring);
  const n = r.length;
  const lon0 = r[0][0];
  const lat0 = r[0][1];
  const kx = Math.cos(lat0 * DEG);
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const p = r[i];
    const q = r[(i + 1) % n];
    const x1 = (p[0] - lon0) * kx;
    const y1 = p[1] - lat0;
    const x2 = (q[0] - lon0) * kx;
    const y2 = q[1] - lat0;
    const cr = x1 * y2 - x2 * y1;
    a2 += cr;
    cx += (x1 + x2) * cr;
    cy += (y1 + y2) * cr;
  }
  if (Math.abs(a2) < 1e-20) {
    let sx = 0;
    let sy = 0;
    for (const p of r) { sx += p[0]; sy += p[1]; }
    return [sx / n, sy / n];
  }
  return [lon0 + cx / (3 * a2) / kx, lat0 + cy / (3 * a2)];
}

/** perpendicular distance (m) of local point p from segment a-b */
function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const x = a[0] + t * dx - p[0];
  const y = a[1] + t * dy - p[1];
  return Math.sqrt(x * x + y * y);
}

/** Douglas–Peucker keep-flags for an open polyline of local points (indices first..last inclusive). */
function dpMark(pts, first, last, tol, keep) {
  const stack = [[first, last]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    let maxD = -1;
    let idx = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const d = segDist(pts[i], pts[i0], pts[i1]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (idx >= 0 && maxD > tol) {
      keep[idx] = 1;
      stack.push([i0, idx], [idx, i1]);
    }
  }
}

/**
 * Douglas–Peucker simplification of a ring in metres. The ring is split at vertex 0 and at the vertex farthest
 * from it, both halves are simplified, so the result keeps the ring's extent.
 * @param {number[][]} open open ring [[lon,lat],...] (no closing vertex, no consecutive duplicates)
 * @param {number} tolM tolerance in metres
 * @returns {number[][]} open ring (subset of the input vertices, original order)
 */
export function simplifyRingDP(open, tolM) {
  const n = open.length;
  if (n <= 3 || tolM <= 0) return open.slice();
  const loc = toLocal(open, open[0]);
  let far = 1;
  let farD = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(loc[i][0] - loc[0][0], loc[i][1] - loc[0][1]);
    if (d > farD) { farD = d; far = i; }
  }
  const pts = [...loc, loc[0]]; // closed for the second half
  const keep = new Uint8Array(n + 1);
  keep[0] = 1; keep[far] = 1; keep[n] = 1;
  dpMark(pts, 0, far, tolM, keep);
  dpMark(pts, far, n, tolM, keep);
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(open[i]);
  return out;
}

/** round a coordinate pair to 6 decimals */
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/**
 * Simplify, round (6 dp), de-duplicate, orient CCW and close a footprint ring, keeping ≤ maxVertices distinct
 * vertices: DP at `toleranceM`; while too many vertices the tolerance doubles. If simplification would leave
 * fewer than 3 distinct vertices or a near-zero area, the less-simplified ring is kept.
 * @param {number[][]} ring input ring (open or closed)
 * @param {{toleranceM?:number, maxVertices?:number}} [opts]
 * @returns {{ring:number[][]|null, toleranceM:number, vertsIn:number, vertsOut:number}} ring null when degenerate
 */
export function simplifyFootprint(ring, { toleranceM = 0.25, maxVertices = 40 } = {}) {
  const open = distinctRing(ring);
  const vertsIn = open.length;
  if (vertsIn < 3) return { ring: null, toleranceM, vertsIn, vertsOut: 0 };
  const finish = (pts) => {
    const rounded = distinctRing(pts.map((p) => [r6(p[0]), r6(p[1])]));
    if (rounded.length < 3 || distinctVertexCount(rounded) < 3) return null;
    if (Math.abs(ringSignedAreaDeg(rounded)) < 1e-14) return null;
    if (ringSignedAreaDeg(rounded) < 0) rounded.reverse();
    return rounded;
  };
  let tol = toleranceM;
  let best = finish(open.length <= maxVertices ? open : simplifyRingDP(open, tol));
  let cur = simplifyRingDP(open, tol);
  let fin = finish(cur);
  if (fin) best = fin;
  let guard = 0;
  while ((!best || best.length > maxVertices) && guard++ < 24) {
    tol *= 2;
    cur = simplifyRingDP(open, tol);
    fin = finish(cur);
    if (fin && fin.length <= maxVertices) { best = fin; break; }
    if (fin && !best) best = fin;
  }
  if (best && best.length > maxVertices) {
    // pathological (e.g. a near-circle that DP cannot reduce): keep every k-th vertex
    const k = Math.ceil(best.length / maxVertices);
    best = finish(best.filter((_, i) => i % k === 0));
  }
  if (!best) return { ring: null, toleranceM: tol, vertsIn, vertsOut: 0 };
  return { ring: closeRing(best), toleranceM: tol, vertsIn, vertsOut: best.length };
}

/** Andrew monotone-chain convex hull of local points */
function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * Long-axis azimuth of the footprint: minimum-area bounding rectangle (rotating calipers over convex-hull edge
 * directions); azimuth of its LONGER side in degrees clockwise from north, folded into [0,180).
 * @param {number[][]} ring
 * @returns {{orientationDeg:number, lengthM:number, widthM:number}}
 */
export function footprintOrientation(ring) {
  const open = distinctRing(ring);
  const loc = toLocal(open, ringCentroid(open));
  const hull = convexHull(loc);
  if (hull.length < 3) return { orientationDeg: 0, lengthM: 0, widthM: 0 };
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-9) continue;
    const ux = (b[0] - a[0]) / L;
    const uy = (b[1] - a[1]) / L;
    let minU = Infinity; let maxU = -Infinity; let minV = Infinity; let maxV = -Infinity;
    for (const q of hull) {
      const u = q[0] * ux + q[1] * uy;
      const v = -q[0] * uy + q[1] * ux;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const du = maxU - minU;
    const dv = maxV - minV;
    const area = du * dv;
    if (!best || area < best.area - 1e-9) best = { area, du, dv, ux, uy };
  }
  if (!best) return { orientationDeg: 0, lengthM: 0, widthM: 0 };
  // long axis direction (x east, y north)
  let ax = best.ux;
  let ay = best.uy;
  if (best.dv > best.du) { ax = -best.uy; ay = best.ux; }
  let az = (Math.atan2(ax, ay) / DEG + 360) % 180;
  if (az >= 179.95) az = 0;
  return { orientationDeg: az, lengthM: Math.max(best.du, best.dv), widthM: Math.min(best.du, best.dv) };
}

/**
 * Join open chains ([[lon,lat],...]) end-to-end (either direction, exact endpoint match within 1e-9 deg) into
 * closed rings. Already-closed chains are returned as rings. Chains that cannot be closed are dropped.
 * @param {number[][][]} chains
 * @returns {{rings:number[][][], unclosed:number}}
 */
export function assembleRings(chains) {
  const eq = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const rings = [];
  const pool = [];
  for (const c of chains) {
    if (!c || c.length < 2) continue;
    if (c.length >= 4 && eq(c[0], c[c.length - 1])) rings.push(c.slice());
    else pool.push(c.slice());
  }
  let unclosed = 0;
  while (pool.length) {
    let cur = pool.pop();
    let progress = true;
    while (!eq(cur[0], cur[cur.length - 1]) && progress) {
      progress = false;
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        const end = cur[cur.length - 1];
        if (eq(end, c[0])) cur = cur.concat(c.slice(1));
        else if (eq(end, c[c.length - 1])) cur = cur.concat(c.slice(0, -1).reverse());
        else if (eq(cur[0], c[c.length - 1])) cur = c.slice(0, -1).concat(cur);
        else if (eq(cur[0], c[0])) cur = c.slice(1).reverse().concat(cur);
        else continue;
        pool.splice(i, 1);
        progress = true;
        break;
      }
    }
    if (cur.length >= 4 && eq(cur[0], cur[cur.length - 1])) rings.push(cur);
    else unclosed++;
  }
  return { rings, unclosed };
}

/**
 * Even-odd point-in-ring.
 * @param {number} x lon
 * @param {number} y lat
 * @param {number[][]} ring
 */
export function pointInRing(x, y, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/**
 * Distance (m) from a point to a ring's boundary; 0 when the point is inside.
 * @param {number} lon
 * @param {number} lat
 * @param {number[][]} ring
 */
export function distPointToRingM(lon, lat, ring) {
  if (pointInRing(lon, lat, ring)) return 0;
  const loc = toLocal(ring, [lon, lat]);
  let best = Infinity;
  for (let i = 0; i + 1 < loc.length; i++) best = Math.min(best, segDist([0, 0], loc[i], loc[i + 1]));
  if (loc.length > 1) best = Math.min(best, segDist([0, 0], loc[loc.length - 1], loc[0]));
  return best;
}

/**
 * Bounding box [w,s,e,n] of a ring.
 * @param {number[][]} ring
 */
export function ringBBox(ring) {
  let w = Infinity; let s = Infinity; let e = -Infinity; let n = -Infinity;
  for (const p of ring) {
    if (p[0] < w) w = p[0];
    if (p[0] > e) e = p[0];
    if (p[1] < s) s = p[1];
    if (p[1] > n) n = p[1];
  }
  return [w, s, e, n];
}

/**
 * Great-circle distance in metres.
 */
export function haversineM(lon1, lat1, lon2, lat2) {
  const R = 6371008.8;
  const a = Math.sin(((lat2 - lat1) * DEG) / 2) ** 2
    + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(((lon2 - lon1) * DEG) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
