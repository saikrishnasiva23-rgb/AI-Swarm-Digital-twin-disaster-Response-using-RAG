/**
 * poi-geo.mjs — geometry helpers for the POI build (DATA-BUILD-POI). Node ESM, no dependencies.
 *
 * All coordinates are WGS84 [lon, lat] degrees (GeoJSON order). Metric maths uses a local equirectangular
 * projection (x = lon·111 320·cos φ0, y = lat·110 574) about a reference latitude φ0 — accurate to well under
 * 0.5 % for the few-hundred-metre to few-km extents handled here (ARCHITECTURE §3 uses the same constants).
 *
 * Exports
 *   haversineM(lon1, lat1, lon2, lat2)          great-circle distance in metres
 *   round6(v)                                   6-decimal rounding (RFC-7946 output precision of §5)
 *   ringAreaM2(ring)                            |area| of a closed ring in m²
 *   ringCentroid(ring)                          area-weighted centroid [lon,lat] (falls back to vertex mean)
 *   pointInRing(lon, lat, ring)                 even-odd test
 *   distanceToRingM(lon, lat, ring)             0 inside, else distance to the ring boundary (m)
 *   assembleRings(chains)                       stitch open way chains ([[lon,lat]…]) into closed rings
 *   simplifyRing(ring, maxVertices, startTolM)  Douglas-Peucker (tolerance doubled until ≤ maxVertices)
 *   elementGeometry(el)                         Overpass element → {lon,lat,locationSource,ring,areaM2,…}
 *   buildBoundarySoup(relations)                segment soup of admin relations for pointInSoup()
 *   pointInSoup(lon, lat, soup)                 even-odd ray cast over the soup
 */

const R_EARTH = 6371008.8;
const DEG = Math.PI / 180;
export const M_PER_DEG_LAT = 110574;
export const M_PER_DEG_LON_EQ = 111320;

/** Great-circle distance (m). */
export function haversineM(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * DEG;
  const dLon = (lon2 - lon1) * DEG;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Round to 6 decimals (≈ 0.1 m). */
export function round6(v) {
  return Math.round(v * 1e6) / 1e6;
}

function isClosed(ring) {
  if (!ring || ring.length < 4) return false;
  const a = ring[0];
  const b = ring[ring.length - 1];
  return a[0] === b[0] && a[1] === b[1];
}

/** Local metric projector about (lon0, lat0). */
function projector(lon0, lat0) {
  const kx = M_PER_DEG_LON_EQ * Math.cos(lat0 * DEG);
  return {
    fwd: (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG_LAT],
    inv: (x, y) => [lon0 + x / kx, lat0 + y / M_PER_DEG_LAT],
  };
}

/**
 * Absolute area of a closed ring in m².
 * @param {number[][]} ring closed ring [[lon,lat],…] (first == last)
 */
export function ringAreaM2(ring) {
  if (!ring || ring.length < 4) return 0;
  const P = projector(ring[0][0], ring[0][1]);
  let a = 0;
  let [x0, y0] = P.fwd(ring[0][0], ring[0][1]);
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = P.fwd(ring[i][0], ring[i][1]);
    a += x0 * y1 - x1 * y0;
    x0 = x1;
    y0 = y1;
  }
  return Math.abs(a / 2);
}

/**
 * Area-weighted centroid of a closed ring (standard polygon centroid formula in local metres).
 * Degenerate rings (zero area) fall back to the mean of the distinct vertices.
 * @returns {number[]} [lon, lat]
 */
export function ringCentroid(ring) {
  const n = ring.length - 1;
  const P = projector(ring[0][0], ring[0][1]);
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = P.fwd(ring[i][0], ring[i][1]);
    const [x1, y1] = P.fwd(ring[i + 1][0], ring[i + 1][1]);
    const c = x0 * y1 - x1 * y0;
    a2 += c;
    cx += (x0 + x1) * c;
    cy += (y0 + y1) * c;
  }
  if (Math.abs(a2) < 1e-9) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += ring[i][0];
      sy += ring[i][1];
    }
    return [sx / n, sy / n];
  }
  return P.inv(cx / (3 * a2), cy / (3 * a2));
}

/** Even-odd point-in-ring test (ring closed or open). */
export function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance (m) from a point to a ring: 0 when inside, else the distance to the nearest boundary segment. */
export function distanceToRingM(lon, lat, ring) {
  if (!ring || ring.length < 2) return Infinity;
  if (ring.length >= 4 && pointInRing(lon, lat, ring)) return 0;
  const P = projector(lon, lat);
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = P.fwd(ring[i][0], ring[i][1]);
    const [bx, by] = P.fwd(ring[i + 1][0], ring[i + 1][1]);
    const dx = bx - ax;
    const dy = by - ay;
    const L2 = dx * dx + dy * dy;
    let t = L2 > 0 ? -(ax * dx + ay * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best) best = d;
  }
  return best;
}

const keyOf = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;

/**
 * Stitch open chains (member ways of a multipolygon) into closed rings by joining shared endpoints.
 * Chains that cannot be closed are closed only if their gap is < 1 m (rounding), otherwise reported as open.
 * @param {number[][][]} chains arrays of [lon,lat]
 * @returns {{rings:number[][][], openChains:number}}
 */
export function assembleRings(chains) {
  const rings = [];
  const pending = [];
  for (const c of chains) {
    if (!c || c.length < 2) continue;
    if (isClosed(c)) rings.push(c.slice());
    else pending.push(c.slice());
  }
  let openChains = 0;
  while (pending.length) {
    let cur = pending.shift();
    let progress = true;
    while (progress && !isClosed(cur)) {
      progress = false;
      const tail = keyOf(cur[cur.length - 1]);
      const head = keyOf(cur[0]);
      for (let i = 0; i < pending.length; i++) {
        const c = pending[i];
        const cHead = keyOf(c[0]);
        const cTail = keyOf(c[c.length - 1]);
        if (cHead === tail) cur = cur.concat(c.slice(1));
        else if (cTail === tail) cur = cur.concat(c.slice(0, -1).reverse());
        else if (cTail === head) cur = c.concat(cur.slice(1));
        else if (cHead === head) cur = c.slice(1).reverse().concat(cur);
        else continue;
        pending.splice(i, 1);
        progress = true;
        break;
      }
    }
    if (!isClosed(cur)) {
      const a = cur[0];
      const b = cur[cur.length - 1];
      if (cur.length >= 3 && haversineM(a[0], a[1], b[0], b[1]) < 1) cur.push(a.slice());
      else {
        openChains++;
        continue;
      }
    }
    if (cur.length >= 4) rings.push(cur);
  }
  return { rings, openChains };
}

/** Perpendicular-distance Douglas-Peucker on an open polyline of projected points; returns kept indices. */
function dpIndices(pts, tol) {
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    const [ax, ay] = pts[s];
    const [bx, by] = pts[e];
    const dx = bx - ax;
    const dy = by - ay;
    const L = Math.hypot(dx, dy);
    let maxD = -1;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const [px, py] = pts[i];
      const d = L > 0 ? Math.abs(dy * px - dx * py + bx * ay - by * ax) / L : Math.hypot(px - ax, py - ay);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx > 0 && maxD > tol) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(i);
  return out;
}

/**
 * Simplify a closed ring to at most `maxVertices` vertices (closing vertex included) with Douglas-Peucker,
 * starting at `startTolM` metres and doubling the tolerance until the limit is met. The ring is split at its
 * farthest vertex pair so the closed shape is simplified symmetrically. Output closed, ≥ 4 points, 6 decimals.
 * @returns {number[][]}
 */
export function simplifyRing(ring, maxVertices = 60, startTolM = 0.25) {
  const P = projector(ring[0][0], ring[0][1]);
  const open = ring.slice(0, -1);
  const pts = open.map((p) => P.fwd(p[0], p[1]));
  // split vertex: farthest from vertex 0
  let far = 0;
  let farD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const half1 = pts.slice(0, far + 1);
  const half2 = pts.slice(far).concat([pts[0]]);
  let tol = startTolM;
  let result = null;
  for (let iter = 0; iter < 40; iter++) {
    const i1 = dpIndices(half1, tol);
    const i2 = dpIndices(half2, tol).map((i) => i + far);
    const idx = i1.concat(i2.slice(1, -1));
    if (idx.length + 1 <= maxVertices || idx.length <= 3) {
      result = idx;
      break;
    }
    tol *= 2;
  }
  if (!result) result = [0, Math.floor(open.length / 3), Math.floor((2 * open.length) / 3)];
  const outRing = result.map((i) => [round6(open[i][0]), round6(open[i][1])]);
  // drop consecutive duplicates introduced by rounding
  const dedup = outRing.filter((p, i) => i === 0 || p[0] !== outRing[i - 1][0] || p[1] !== outRing[i - 1][1]);
  dedup.push(dedup[0].slice());
  return dedup;
}

const toLL = (g) => (g ? [g.lon, g.lat] : null);

/**
 * Geometry of an Overpass element (`out geom` + center).
 *  - node: its coordinate (locationSource 'osm-node', no footprint)
 *  - closed way: area-weighted centroid of its ring ('osm-way-centroid'), footprint = the ring
 *  - relation: rings stitched from 'outer' members; centroid of the LARGEST outer ring ('osm-relation-centroid')
 *  - open way / relation without closable rings: bbox centre (centroidNote explains)
 * @returns {{lon:number, lat:number, locationSource:string, ring:number[][]|null, areaM2:number, outerRings:number, centroidNote:string|null}}
 */
export function elementGeometry(el) {
  if (el.type === 'node') {
    return { lon: el.lon, lat: el.lat, locationSource: 'osm-node', ring: null, areaM2: 0, outerRings: 0, centroidNote: null };
  }
  let chains = [];
  let locationSource = 'osm-way-centroid';
  if (el.type === 'way') {
    const g = (el.geometry || []).map(toLL);
    if (g.every(Boolean)) chains = [g];
  } else if (el.type === 'relation') {
    locationSource = 'osm-relation-centroid';
    for (const m of el.members || []) {
      if (m.type !== 'way' || !m.geometry) continue;
      if (m.role && m.role !== 'outer') continue;
      const g = m.geometry.map(toLL);
      if (g.every(Boolean)) chains.push(g);
    }
  }
  const { rings } = assembleRings(chains);
  let best = null;
  let bestA = 0;
  for (const r of rings) {
    const a = ringAreaM2(r);
    if (a > bestA) {
      bestA = a;
      best = r;
    }
  }
  if (best) {
    const [lon, lat] = ringCentroid(best);
    return { lon, lat, locationSource, ring: best, areaM2: bestA, outerRings: rings.length, centroidNote: null };
  }
  const c = el.center || (el.bounds ? { lat: (el.bounds.minlat + el.bounds.maxlat) / 2, lon: (el.bounds.minlon + el.bounds.maxlon) / 2 } : null);
  return {
    lon: c ? c.lon : NaN,
    lat: c ? c.lat : NaN,
    locationSource,
    ring: null,
    areaM2: 0,
    outerRings: 0,
    centroidNote: 'no closed ring available: bounding-box centre used',
  };
}

/**
 * Segment soup for an even-odd point-in-polygon test over one or more (multi)polygon relations whose member
 * geometry may be clipped (Overpass `out geom(bbox)` returns null for vertices outside the clip box). A run of
 * null vertices is bridged by a straight chord between its two valid neighbours — those neighbours lie at or
 * outside the clip box, so the chord only alters the polygon OUTSIDE the area of interest. Members of any role
 * (outer/inner) contribute; even-odd parity makes inner rings (enclaves) holes.
 * @param {Array<object>} relations Overpass relation elements
 * @returns {Float64Array} packed [x1,y1,x2,y2,…] in degrees
 */
export function buildBoundarySoup(relations) {
  const segs = [];
  for (const rel of relations) {
    for (const m of rel.members || []) {
      if (m.type !== 'way' || !m.geometry) continue;
      if (m.role && m.role !== 'outer' && m.role !== 'inner') continue;
      let prev = null;
      for (const g of m.geometry) {
        if (!g) continue; // bridge over clipped runs
        if (prev) segs.push(prev.lon, prev.lat, g.lon, g.lat);
        prev = g;
      }
    }
  }
  return Float64Array.from(segs);
}

/** Even-odd ray cast (towards +lon) against a soup from buildBoundarySoup(). */
export function pointInSoup(lon, lat, soup) {
  let inside = false;
  for (let i = 0; i < soup.length; i += 4) {
    const x1 = soup[i];
    const y1 = soup[i + 1];
    const x2 = soup[i + 2];
    const y2 = soup[i + 3];
    if (y1 > lat !== y2 > lat) {
      const x = x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1);
      if (lon < x) inside = !inside;
    }
  }
  return inside;
}

/** True when [lon,lat] lies inside a {west,south,east,north} box (inclusive). */
export function inBox(lon, lat, b) {
  return lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
}
