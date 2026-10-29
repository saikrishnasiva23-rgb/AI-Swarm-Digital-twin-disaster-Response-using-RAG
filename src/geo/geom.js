/**
 * Geometry helpers on WGS84 `[lon, lat]` degrees (FOUNDATION) - ARCHITECTURE sections 3 and 6.1.
 *
 * TWO METRIC CONVENTIONS (deliberate, documented):
 *  1. DISTANCES between points / point-to-line are GREAT-CIRCLE (haversine, mean Earth radius
 *     6 371 008.8 m). `haversine`, `polylineLengthM`, `distancePointToSegmentM`, PointIndex/SegmentIndex all
 *     report this metric, so they agree with each other and with published city-to-city distances.
 *  2. LOCAL METRIC MATH (areas, `lonLatToLocal`, simplification, the grid cell size) uses the
 *     equirectangular scale of ARCHITECTURE section 3: 110 574 m per degree of latitude and
 *     111 320 * cos(lat) m per degree of longitude. `polygonAreaM2` uses the equal-area sinusoidal form of
 *     that scale, so polygon areas equal sums of `Grid.cellAreaM2` over the same region. The two conventions
 *     differ by < 0.6 % in length (< 1.2 % in area) - irrelevant for the simulation, but do not mix a
 *     haversine distance with a local-metre coordinate when you need sub-percent consistency.
 *
 * Point arguments: functions taking `(lon,lat)` pairs also accept `[lon,lat]` arrays or `{lon,lat}` objects
 * where noted (`haversine`, `bearing`). Rings are arrays of `[lon,lat]`, closed (first == last) or open.
 * Bboxes are `[west, south, east, north]` arrays.
 *
 * No DOM, no Cesium.
 */
import { CENTER_LON, CENTER_LAT } from '../config/region.js';

/** Mean Earth radius used by haversine / destinationPoint, metres. */
export const EARTH_RADIUS_M = 6371008.8;
/** Degrees -> radians factor. */
export const DEG2RAD = Math.PI / 180;
/** Radians -> degrees factor. */
export const RAD2DEG = 180 / Math.PI;

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON_EQ = 111320;

/**
 * Metres per degree of latitude in the local metric (constant; the argument is accepted and ignored so
 * `metersPerDegLat(lat)` and `metersPerDegLat()` both work).
 * @param {number} [lat]
 * @returns {number} 110574
 */
export function metersPerDegLat(lat) { // eslint-disable-line no-unused-vars
  return M_PER_DEG_LAT;
}

/**
 * Metres per degree of longitude at a latitude in the local metric: 111320 * cos(lat).
 * @param {number} lat degrees
 * @returns {number}
 */
export function metersPerDegLon(lat) {
  return M_PER_DEG_LON_EQ * Math.cos(lat * DEG2RAD);
}

/**
 * @param {number|number[]|{lon:number,lat:number}} a
 * @returns {number} longitude of a point-like
 */
function plon(a) {
  return typeof a === 'number' ? a : Array.isArray(a) ? a[0] : a.lon !== undefined ? a.lon : a.lng;
}

/**
 * @param {number[]|{lon:number,lat:number}} a
 * @returns {number} latitude of a point-like
 */
function plat(a) {
  return Array.isArray(a) ? a[1] : a.lat;
}

/**
 * Great-circle distance in metres. Call as `haversine(lon1,lat1,lon2,lat2)` or
 * `haversine([lon1,lat1],[lon2,lat2])` (also `{lon,lat}` objects).
 * @param {number|number[]|{lon:number,lat:number}} a lon1, or the first point
 * @param {number|number[]|{lon:number,lat:number}} b lat1, or the second point
 * @param {number} [c] lon2
 * @param {number} [d] lat2
 * @returns {number} metres
 */
export function haversine(a, b, c, d) {
  let lon1;
  let lat1;
  let lon2;
  let lat2;
  if (typeof a === 'number') {
    lon1 = a; lat1 = b; lon2 = c; lat2 = d;
  } else {
    lon1 = plon(a); lat1 = plat(a); lon2 = plon(b); lat2 = plat(b);
  }
  const p1 = lat1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const dp = p2 - p1;
  const dl = (lon2 - lon1) * DEG2RAD;
  const s1 = Math.sin(dp / 2);
  const s2 = Math.sin(dl / 2);
  const h = s1 * s1 + Math.cos(p1) * Math.cos(p2) * s2 * s2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Initial great-circle bearing from point 1 to point 2, degrees clockwise from north in [0,360).
 * Call as `bearing(lon1,lat1,lon2,lat2)` or `bearing([lon1,lat1],[lon2,lat2])`.
 * @param {number|number[]|{lon:number,lat:number}} a
 * @param {number|number[]|{lon:number,lat:number}} b
 * @param {number} [c]
 * @param {number} [d]
 * @returns {number} degrees
 */
export function bearing(a, b, c, d) {
  let lon1;
  let lat1;
  let lon2;
  let lat2;
  if (typeof a === 'number') {
    lon1 = a; lat1 = b; lon2 = c; lat2 = d;
  } else {
    lon1 = plon(a); lat1 = plat(a); lon2 = plon(b); lat2 = plat(b);
  }
  const p1 = lat1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const dl = (lon2 - lon1) * DEG2RAD;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return ((Math.atan2(y, x) * RAD2DEG) + 360) % 360;
}

/**
 * Point reached from `(lon,lat)` travelling `distM` metres on initial bearing `bearingDeg` (great circle).
 * @param {number} lon
 * @param {number} lat
 * @param {number} bearingDeg degrees clockwise from north
 * @param {number} distM metres
 * @returns {number[]} `[lon, lat]`
 */
export function destinationPoint(lon, lat, bearingDeg, distM) {
  const dr = distM / EARTH_RADIUS_M;
  const br = bearingDeg * DEG2RAD;
  const p1 = lat * DEG2RAD;
  const l1 = lon * DEG2RAD;
  const sinP2 = Math.sin(p1) * Math.cos(dr) + Math.cos(p1) * Math.sin(dr) * Math.cos(br);
  const p2 = Math.asin(Math.max(-1, Math.min(1, sinP2)));
  const l2 = l1 + Math.atan2(Math.sin(br) * Math.sin(dr) * Math.cos(p1), Math.cos(dr) - Math.sin(p1) * sinP2);
  let lon2 = l2 * RAD2DEG;
  lon2 = ((lon2 + 540) % 360) - 180;
  return [lon2, p2 * RAD2DEG];
}

/**
 * lon/lat -> local metres east/north of an origin (equirectangular, local metric). The origin defaults to
 * the study centre. Inverse: {@link localToLonLat}.
 * @param {number} lon
 * @param {number} lat
 * @param {number[]|{lon:number,lat:number}} [origin] `[lon,lat]` or `{lon,lat}`; default region centre
 * @param {number[]} [out] optional output array
 * @returns {number[]} `[x_east_m, y_north_m]`
 */
export function lonLatToLocal(lon, lat, origin, out = [0, 0]) {
  const o0 = origin ? plon(origin) : CENTER_LON;
  const o1 = origin ? plat(origin) : CENTER_LAT;
  out[0] = (lon - o0) * metersPerDegLon(o1);
  out[1] = (lat - o1) * M_PER_DEG_LAT;
  return out;
}

/**
 * Local metres east/north of an origin -> lon/lat (inverse of {@link lonLatToLocal}).
 * @param {number} x east metres
 * @param {number} y north metres
 * @param {number[]|{lon:number,lat:number}} [origin] default region centre
 * @param {number[]} [out]
 * @returns {number[]} `[lon, lat]`
 */
export function localToLonLat(x, y, origin, out = [0, 0]) {
  const o0 = origin ? plon(origin) : CENTER_LON;
  const o1 = origin ? plat(origin) : CENTER_LAT;
  out[0] = o0 + x / metersPerDegLon(o1);
  out[1] = o1 + y / M_PER_DEG_LAT;
  return out;
}

/**
 * Degrees of latitude spanned by a north-south distance in the local metric.
 * @param {number} m metres
 * @returns {number}
 */
export function metersToDegLat(m) {
  return m / M_PER_DEG_LAT;
}

/**
 * Degrees of longitude spanned by an east-west distance at a latitude in the local metric.
 * @param {number} m metres
 * @param {number} lat degrees
 * @returns {number}
 */
export function metersToDegLon(m, lat) {
  return m / metersPerDegLon(lat);
}

/**
 * Signed planar area of a ring in lon/lat degrees^2 (shoelace). Positive = counter-clockwise.
 * Used for winding tests only (not metric).
 * @param {number[][]} ring
 * @returns {number}
 */
export function ringSignedArea(ring) {
  let s = 0;
  const n = ring.length;
  if (n < 3) return 0;
  const x0 = ring[0][0];
  const y0 = ring[0][1];
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    s += (a[0] - x0) * (b[1] - y0) - (b[0] - x0) * (a[1] - y0);
  }
  return s / 2;
}

/**
 * Absolute area of a single ring in m^2 (equal-area sinusoidal form of the local metric).
 * @param {number[][]} ring `[[lon,lat],...]` open or closed
 * @returns {number} m^2
 */
export function ringAreaM2(ring) {
  const n = ring.length;
  if (n < 3) return 0;
  const lon0 = ring[0][0];
  const lat0 = ring[0][1];
  let s = 0;
  let px = 0;
  let py = 0;
  let first = true;
  let fx = 0;
  let fy = 0;
  for (let i = 0; i < n; i++) {
    const lat = ring[i][1];
    const x = (ring[i][0] - lon0) * M_PER_DEG_LON_EQ * Math.cos(lat * DEG2RAD);
    const y = (lat - lat0) * M_PER_DEG_LAT;
    if (first) {
      fx = x; fy = y; first = false;
    } else {
      s += px * y - x * py;
    }
    px = x; py = y;
  }
  s += px * fy - fx * py; // closing edge (zero contribution if the ring is already closed)
  return Math.abs(s) / 2;
}

/**
 * Area of a polygon in m^2. Accepts a single ring `[[lon,lat],...]` or an array of rings (outer ring first,
 * the rest holes): `outer - sum(holes)`.
 * @param {number[][]|number[][][]} ringOrRings
 * @returns {number} m^2 (>= 0)
 */
export function polygonAreaM2(ringOrRings) {
  if (!ringOrRings || ringOrRings.length === 0) return 0;
  if (typeof ringOrRings[0][0] === 'number') return ringAreaM2(ringOrRings);
  let a = ringAreaM2(ringOrRings[0]);
  for (let i = 1; i < ringOrRings.length; i++) a -= ringAreaM2(ringOrRings[i]);
  return Math.max(0, a);
}

/**
 * Area in m^2 of a GeoJSON Polygon / MultiPolygon geometry (holes subtracted); other types -> 0.
 * @param {{type:string, coordinates:*}} geom
 * @returns {number}
 */
export function geometryAreaM2(geom) {
  if (!geom) return 0;
  if (geom.type === 'Polygon') return polygonAreaM2(geom.coordinates);
  if (geom.type === 'MultiPolygon') {
    let s = 0;
    for (const p of geom.coordinates) s += polygonAreaM2(p);
    return s;
  }
  return 0;
}

/**
 * Area-weighted centroid of a ring (local equirectangular math, exact for planar polygons in that metric).
 * Degenerate (zero-area) rings fall back to the vertex mean.
 * @param {number[][]} ring `[[lon,lat],...]` open or closed
 * @returns {number[]} `[lon, lat]`
 */
export function polygonCentroid(ring) {
  const n = ring.length;
  if (n === 0) return [NaN, NaN];
  const lon0 = ring[0][0];
  const lat0 = ring[0][1];
  const kx = Math.cos(lat0 * DEG2RAD); // scale lon so x,y are comparable (unit: degrees of lat)
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    const x1 = (p[0] - lon0) * kx;
    const y1 = p[1] - lat0;
    const x2 = (q[0] - lon0) * kx;
    const y2 = q[1] - lat0;
    const cr = x1 * y2 - x2 * y1;
    a2 += cr;
    cx += (x1 + x2) * cr;
    cy += (y1 + y2) * cr;
  }
  if (Math.abs(a2) < 1e-18) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += ring[i][0];
      sy += ring[i][1];
    }
    return [sx / n, sy / n];
  }
  return [lon0 + cx / (3 * a2) / kx, lat0 + cy / (3 * a2)];
}

/**
 * Ray-casting point-in-ring test. Accepts a ring `[[lon,lat],...]`, or an array of rings (outer first,
 * remaining are holes: inside the outer and outside all holes). Points exactly on an edge are
 * implementation-defined.
 * @param {number} lon
 * @param {number} lat
 * @param {number[][]|number[][][]} ringOrRings
 * @returns {boolean}
 */
export function pointInPolygon(lon, lat, ringOrRings) {
  if (!ringOrRings || ringOrRings.length === 0) return false;
  if (typeof ringOrRings[0][0] === 'number') return pointInRing(lon, lat, ringOrRings);
  return pointInPolygonWithHoles(lon, lat, ringOrRings);
}

/**
 * Point in ring (single ring).
 * @param {number} lon
 * @param {number} lat
 * @param {number[][]} ring
 * @returns {boolean}
 */
export function pointInRing(lon, lat, ring) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Point in polygon with holes: `rings[0]` outer, `rings[1..]` holes.
 * @param {number} lon
 * @param {number} lat
 * @param {number[][][]} rings
 * @returns {boolean}
 */
export function pointInPolygonWithHoles(lon, lat, rings) {
  if (!rings.length || !pointInRing(lon, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) if (pointInRing(lon, lat, rings[i])) return false;
  return true;
}

/**
 * Point in a GeoJSON Polygon / MultiPolygon geometry (holes respected).
 * @param {number} lon
 * @param {number} lat
 * @param {{type:string, coordinates:*}} geom
 * @returns {boolean}
 */
export function pointInGeometry(lon, lat, geom) {
  if (!geom) return false;
  if (geom.type === 'Polygon') return pointInPolygonWithHoles(lon, lat, geom.coordinates);
  if (geom.type === 'MultiPolygon') {
    for (const p of geom.coordinates) if (pointInPolygonWithHoles(lon, lat, p)) return true;
  }
  return false;
}

/**
 * Closest point on segment A-B to point P. Parameter `t` is found in a local tangent plane at P's latitude;
 * the distance is the great-circle distance P -> closest point.
 * @param {number} lon P longitude
 * @param {number} lat P latitude
 * @param {number} lon1 A longitude
 * @param {number} lat1 A latitude
 * @param {number} lon2 B longitude
 * @param {number} lat2 B latitude
 * @param {{lon:number,lat:number,t:number,distM:number}} [out]
 * @returns {{lon:number,lat:number,t:number,distM:number}} t in [0,1] along A->B
 */
export function projectPointToSegment(lon, lat, lon1, lat1, lon2, lat2, out = { lon: 0, lat: 0, t: 0, distM: 0 }) {
  const kx = Math.cos(lat * DEG2RAD);
  const ax = (lon1 - lon) * kx;
  const ay = lat1 - lat;
  const bx = (lon2 - lon) * kx;
  const by = lat2 - lat;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = 0;
  if (len2 > 0) {
    t = -(ax * dx + ay * dy) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
  }
  const qlon = lon1 + (lon2 - lon1) * t;
  const qlat = lat1 + (lat2 - lat1) * t;
  out.lon = qlon;
  out.lat = qlat;
  out.t = t;
  out.distM = haversine(lon, lat, qlon, qlat);
  return out;
}

/**
 * Great-circle distance in metres from P to the closest point of segment A-B.
 * @param {number} lon
 * @param {number} lat
 * @param {number} lon1
 * @param {number} lat1
 * @param {number} lon2
 * @param {number} lat2
 * @returns {number} metres
 */
export function distancePointToSegmentM(lon, lat, lon1, lat1, lon2, lat2) {
  return projectPointToSegment(lon, lat, lon1, lat1, lon2, lat2, _tmpProj).distM;
}
const _tmpProj = { lon: 0, lat: 0, t: 0, distM: 0 };

/**
 * Closest point of a polyline to P.
 * @param {number} lon
 * @param {number} lat
 * @param {number[][]} coords polyline `[[lon,lat],...]` (>=1 vertex)
 * @returns {{distM:number, lon:number, lat:number, t:number, seg:number}} `t` = fraction (0..1) of the polyline's
 *   length at the closest point; `seg` = index of the segment (coords[seg]..coords[seg+1])
 */
export function nearestOnPolyline(lon, lat, coords) {
  const n = coords.length;
  if (n === 1) {
    return { distM: haversine(lon, lat, coords[0][0], coords[0][1]), lon: coords[0][0], lat: coords[0][1], t: 0, seg: 0 };
  }
  const tmp = { lon: 0, lat: 0, t: 0, distM: 0 };
  let best = Infinity;
  let bi = 0;
  let bt = 0;
  let blon = coords[0][0];
  let blat = coords[0][1];
  for (let i = 0; i < n - 1; i++) {
    projectPointToSegment(lon, lat, coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1], tmp);
    if (tmp.distM < best) {
      best = tmp.distM; bi = i; bt = tmp.t; blon = tmp.lon; blat = tmp.lat;
    }
  }
  // fraction of total length
  let before = 0;
  let total = 0;
  for (let i = 0; i < n - 1; i++) {
    const l = haversine(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);
    if (i < bi) before += l;
    else if (i === bi) before += l * bt;
    total += l;
  }
  return { distM: best, lon: blon, lat: blat, t: total > 0 ? before / total : 0, seg: bi };
}

/**
 * Length of a polyline in metres (sum of haversine segment lengths).
 * @param {number[][]} coords `[[lon,lat],...]`
 * @returns {number} metres
 */
export function polylineLengthM(coords) {
  let s = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    s += haversine(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);
  }
  return s;
}

/**
 * Cumulative great-circle length at each vertex (first entry 0).
 * @param {number[][]} coords
 * @returns {Float64Array} length coords.length
 */
export function cumulativeLengthsM(coords) {
  const out = new Float64Array(coords.length);
  for (let i = 1; i < coords.length; i++) {
    out[i] = out[i - 1] + haversine(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  }
  return out;
}

/**
 * Position at `distM` metres along a polyline (clamped to the ends). Useful for animating along routes.
 * @param {number[][]} coords
 * @param {number} distM
 * @param {Float64Array} [cum] precomputed {@link cumulativeLengthsM}
 * @returns {{lon:number, lat:number, bearing:number}}
 */
export function pointAlongPolyline(coords, distM, cum = cumulativeLengthsM(coords)) {
  const n = coords.length;
  if (n === 1) return { lon: coords[0][0], lat: coords[0][1], bearing: 0 };
  const total = cum[n - 1];
  const d = distM <= 0 ? 0 : distM >= total ? total : distM;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  const f = seg > 0 ? (d - cum[lo]) / seg : 0;
  const a = coords[lo];
  const b = coords[hi];
  return {
    lon: a[0] + (b[0] - a[0]) * f,
    lat: a[1] + (b[1] - a[1]) * f,
    bearing: bearing(a[0], a[1], b[0], b[1]),
  };
}

/**
 * Bounding box of coordinates or GeoJSON. Accepts a coordinate pair, any nesting of coordinate arrays
 * (line, ring, polygon, multipolygon), a GeoJSON geometry, Feature or FeatureCollection.
 * @param {*} x
 * @returns {number[]|null} `[w,s,e,n]`, or null when no coordinates were found
 */
export function bboxOf(x) {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  const stack = [x];
  while (stack.length) {
    const v = stack.pop();
    if (!v) continue;
    if (Array.isArray(v)) {
      if (typeof v[0] === 'number') {
        const lo = v[0];
        const la = v[1];
        if (lo < w) w = lo;
        if (lo > e) e = lo;
        if (la < s) s = la;
        if (la > n) n = la;
      } else {
        for (let i = 0; i < v.length; i++) stack.push(v[i]);
      }
    } else if (v.type === 'FeatureCollection') {
      for (const f of v.features || []) stack.push(f);
    } else if (v.type === 'Feature') {
      stack.push(v.geometry);
    } else if (v.type === 'GeometryCollection') {
      for (const g of v.geometries || []) stack.push(g);
    } else if (v.coordinates) {
      stack.push(v.coordinates);
    }
  }
  return w === Infinity ? null : [w, s, e, n];
}

/**
 * Whether two bboxes overlap (touching counts).
 * @param {number[]} a `[w,s,e,n]`
 * @param {number[]} b `[w,s,e,n]`
 * @returns {boolean}
 */
export function bboxIntersects(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/**
 * Whether bbox `outer` fully contains bbox `inner`.
 * @param {number[]} outer
 * @param {number[]} inner
 * @returns {boolean}
 */
export function bboxContainsBBox(outer, inner) {
  return outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3];
}

/**
 * Whether a bbox contains a point (inclusive).
 * @param {number[]} b
 * @param {number} lon
 * @param {number} lat
 * @returns {boolean}
 */
export function bboxContainsPoint(b, lon, lat) {
  return lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];
}

/**
 * Union of two bboxes.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number[]}
 */
export function bboxUnion(a, b) {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/**
 * Centre of a bbox.
 * @param {number[]} b
 * @returns {number[]} `[lon,lat]`
 */
export function bboxCenter(b) {
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

/**
 * Grow a bbox by a distance in metres on every side (local metric at the bbox centre latitude).
 * @param {number[]} b
 * @param {number} m metres
 * @returns {number[]}
 */
export function expandBBox(b, m) {
  const lat = (b[1] + b[3]) / 2;
  const dy = metersToDegLat(m);
  const dx = metersToDegLon(m, lat);
  return [b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy];
}

/**
 * Douglas-Peucker simplification (iterative, no recursion limit). Works in local metres (equirectangular
 * about the polyline's mean latitude). Endpoints are always kept; for a closed ring the result stays closed
 * and keeps at least 4 vertices (falls back to the input when it would collapse).
 * @param {number[][]} coords `[[lon,lat],...]`
 * @param {number} toleranceM maximum perpendicular deviation allowed, metres (<=0 returns a copy)
 * @returns {number[][]} subset of the input vertices (same vertex objects)
 */
export function simplify(coords, toleranceM) {
  const n = coords.length;
  if (n <= 2 || !(toleranceM > 0)) return coords.slice();
  let latSum = 0;
  for (let i = 0; i < n; i++) latSum += coords[i][1];
  const mx = metersPerDegLon(latSum / n);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = coords[i][0] * mx;
    ys[i] = coords[i][1] * M_PER_DEG_LAT;
  }
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const tol2 = toleranceM * toleranceM;
  const closed = n > 3 && coords[0][0] === coords[n - 1][0] && coords[0][1] === coords[n - 1][1];
  const stack = [];
  if (closed) {
    // split the ring at the vertex farthest from the start so DP has a non-degenerate base line
    let far = 0;
    let fd = -1;
    for (let i = 1; i < n - 1; i++) {
      const dx = xs[i] - xs[0];
      const dy = ys[i] - ys[0];
      const d = dx * dx + dy * dy;
      if (d > fd) { fd = d; far = i; }
    }
    keep[far] = 1;
    stack.push(0, far, far, n - 1);
  } else {
    stack.push(0, n - 1);
  }
  while (stack.length) {
    const hi = stack.pop();
    const lo = stack.pop();
    if (hi <= lo + 1) continue;
    const ax = xs[lo];
    const ay = ys[lo];
    const dx = xs[hi] - ax;
    const dy = ys[hi] - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let i = lo + 1; i < hi; i++) {
      let d2;
      if (len2 === 0) {
        const ex = xs[i] - ax;
        const ey = ys[i] - ay;
        d2 = ex * ex + ey * ey;
      } else {
        let t = ((xs[i] - ax) * dx + (ys[i] - ay) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = xs[i] - (ax + t * dx);
        const ey = ys[i] - (ay + t * dy);
        d2 = ex * ex + ey * ey;
      }
      if (d2 > maxD) { maxD = d2; idx = i; }
    }
    if (maxD > tol2) {
      keep[idx] = 1;
      stack.push(lo, idx, idx, hi);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(coords[i]);
  if (closed && out.length < 4) return coords.slice();
  return out;
}

/**
 * Circle approximated by a closed counter-clockwise ring of `steps` vertices (+ closing vertex).
 * @param {number} lon centre longitude
 * @param {number} lat centre latitude
 * @param {number} radiusM metres
 * @param {number} [steps=64]
 * @returns {number[][]} closed ring `[[lon,lat],...]`
 */
export function circlePolygon(lon, lat, radiusM, steps = 64) {
  const ring = [];
  for (let k = 0; k < steps; k++) {
    ring.push(destinationPoint(lon, lat, 360 - (k * 360) / steps, radiusM));
  }
  ring.push(ring[0].slice());
  return ring;
}

/**
 * GeoJSON Polygon geometry of {@link circlePolygon}.
 * @param {number} lon
 * @param {number} lat
 * @param {number} radiusM
 * @param {number} [steps=64]
 * @returns {{type:'Polygon', coordinates:number[][][]}}
 */
export function circleGeometry(lon, lat, radiusM, steps = 64) {
  return { type: 'Polygon', coordinates: [circlePolygon(lon, lat, radiusM, steps)] };
}

/**
 * Clamp a number into [lo,hi].
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
