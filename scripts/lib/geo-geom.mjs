/**
 * DATA-BUILD-GEO — planar/geodesic geometry helpers for the data pipeline (Node, no deps).
 *
 * Conventions: points are [lon, lat] degrees; bboxes are {west,south,east,north}.
 * Local metric maths uses an equirectangular approximation about the point's latitude with the same constants
 * as the canonical grid formula (ARCHITECTURE 3): 1° lon = 111 320·cos φ m, 1° lat = 110 574 m. Over the
 * ~30 km study area the error of this approximation is < 0.5 %, far below OSM positional accuracy.
 * Lengths that are published (lengthM) use the haversine formula on the WGS84 mean radius.
 */

export const DEG = Math.PI / 180;
export const EARTH_R = 6371008.8;
/** metres per degree of latitude (grid formula constant) */
export const KY = 110574;
/** metres per degree of longitude at latitude `lat` */
export const kx = (lat) => 111320 * Math.cos(lat * DEG);

/** Great-circle distance in metres. */
export function haversineM(lon1, lat1, lon2, lat2) {
  const p1 = lat1 * DEG;
  const p2 = lat2 * DEG;
  const dp = p2 - p1;
  const dl = (lon2 - lon1) * DEG;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Haversine length of a polyline [[lon,lat],…] in metres. */
export function lineLengthM(coords) {
  let s = 0;
  for (let i = 1; i < coords.length; i++) s += haversineM(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  return s;
}

/** Distance in metres from point P to segment AB (local equirectangular about P). */
export function distPointSegM(px, py, ax, ay, bx, by) {
  const sx = kx(py);
  const x1 = (ax - px) * sx;
  const y1 = (ay - py) * KY;
  const x2 = (bx - px) * sx;
  const y2 = (by - py) * KY;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? -(x1 * dx + y1 * dy) / len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = x1 + t * dx;
  const qy = y1 + t * dy;
  return Math.sqrt(qx * qx + qy * qy);
}

/**
 * Douglas–Peucker simplification with a tolerance in metres (iterative). Keeps first and last vertex.
 * For closed rings the result stays closed; rings that would collapse below 4 vertices are returned unchanged.
 * @param {number[][]} coords
 * @param {number} tolM
 */
export function simplifyDP(coords, tolM) {
  const n = coords.length;
  if (n <= 2 || !(tolM > 0)) return coords.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const closed = coords[0][0] === coords[n - 1][0] && coords[0][1] === coords[n - 1][1];
  if (closed && n > 3) {
    // split a closed ring at its farthest vertex from the start so DP has a proper baseline
    let far = 1;
    let best = -1;
    for (let i = 1; i < n - 1; i++) {
      const d = haversineM(coords[0][0], coords[0][1], coords[i][0], coords[i][1]);
      if (d > best) { best = d; far = i; }
    }
    keep[far] = 1;
    stack.length = 0;
    stack.push([0, far], [far, n - 1]);
  }
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    let idx = -1;
    let dmax = -1;
    const A = coords[a];
    const B = coords[b];
    for (let i = a + 1; i < b; i++) {
      const d = distPointSegM(coords[i][0], coords[i][1], A[0], A[1], B[0], B[1]);
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > tolM) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(coords[i]);
  if (closed && out.length < 4) return coords.slice();
  return out;
}

/** Shoelace signed area in degree² (> 0 = counter-clockwise in lon/lat). */
export function ringSignedArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) s += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return s / 2;
}

/** Unsigned ring area in m² (equirectangular about the ring's mean latitude). */
export function ringAreaM2(ring) {
  if (ring.length < 3) return 0;
  let lat = 0;
  for (const p of ring) lat += p[1];
  lat /= ring.length;
  return Math.abs(ringSignedArea(ring)) * kx(lat) * KY;
}

/** Net polygon area in m²: outer ring minus holes. @param {number[][][]} rings */
export function polygonAreaM2(rings) {
  let a = 0;
  rings.forEach((r, i) => { a += i === 0 ? ringAreaM2(r) : -ringAreaM2(r); });
  return Math.max(0, a);
}

/** Ray-casting point-in-ring (boundary handling arbitrary). */
export function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Even-odd point-in-polygon over all rings (outer + holes). */
export function pointInRings(lon, lat, rings) {
  let inside = false;
  for (const r of rings) if (pointInRing(lon, lat, r)) inside = !inside;
  return inside;
}

/** Point in a GeoJSON Polygon / MultiPolygon geometry. */
export function pointInGeometry(lon, lat, geom) {
  if (geom.type === 'Polygon') return pointInRings(lon, lat, geom.coordinates);
  if (geom.type === 'MultiPolygon') return geom.coordinates.some((p) => pointInRings(lon, lat, p));
  return false;
}

/** bbox of a coordinate list → {west,south,east,north} */
export function bboxOf(coords) {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const p of coords) {
    if (p[0] < w) w = p[0];
    if (p[0] > e) e = p[0];
    if (p[1] < s) s = p[1];
    if (p[1] > n) n = p[1];
  }
  return { west: w, south: s, east: e, north: n };
}

export const bboxIntersects = (a, b) => !(a.east < b.west || a.west > b.east || a.north < b.south || a.south > b.north);
export const inBBox = (b, lon, lat) => lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;
/** bbox as GeoJSON-style array [w,s,e,n] (6 decimals) */
export const bboxArray = (b) => [b.west, b.south, b.east, b.north].map((v) => Math.round(v * 1e6) / 1e6);

/**
 * Clip a polyline to a bbox (Liang–Barsky per segment). Boundary crossings are interpolated, so every piece that
 * enters/leaves the box starts/ends exactly on the box edge.
 * @param {number[][]} coords
 * @param {{west:number,south:number,east:number,north:number}} b
 * @returns {number[][][]} pieces (each ≥ 2 vertices)
 */
export function clipLineToBBox(coords, b) {
  const pieces = [];
  let cur = null;
  const push = (p) => {
    if (!cur) cur = [];
    const last = cur[cur.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) cur.push(p);
  };
  const flush = () => {
    if (cur && cur.length >= 2) pieces.push(cur);
    cur = null;
  };
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0] = coords[i - 1];
    const [x1, y1] = coords[i];
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0;
    let t1 = 1;
    let ok = true;
    for (const [pp, qq] of [[-dx, x0 - b.west], [dx, b.east - x0], [-dy, y0 - b.south], [dy, b.north - y0]]) {
      if (pp === 0) {
        if (qq < 0) { ok = false; break; }
      } else {
        const r = qq / pp;
        if (pp < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
      }
    }
    if (!ok) { flush(); continue; }
    const a = t0 === 0 ? [x0, y0] : [x0 + t0 * dx, y0 + t0 * dy];
    const c = t1 === 1 ? [x1, y1] : [x0 + t1 * dx, y0 + t1 * dy];
    if (t0 > 0) flush(); // entered from outside: start a new piece
    push(a);
    push(c);
    if (t1 < 1) flush(); // left the box
  }
  flush();
  return pieces;
}

/**
 * Sutherland–Hodgman clip of a closed ring against a bbox. Returns a closed ring or null if nothing remains.
 * (Concave rings may produce zero-width slivers along the box edge — harmless for rendering / rasterising.)
 */
export function clipRingToBBox(ring, b) {
  let pts = ring.slice(0, ring.length - 1);
  const edges = [
    [(p) => p[0] >= b.west, (p, q) => [b.west, p[1] + ((q[1] - p[1]) * (b.west - p[0])) / (q[0] - p[0])]],
    [(p) => p[0] <= b.east, (p, q) => [b.east, p[1] + ((q[1] - p[1]) * (b.east - p[0])) / (q[0] - p[0])]],
    [(p) => p[1] >= b.south, (p, q) => [p[0] + ((q[0] - p[0]) * (b.south - p[1])) / (q[1] - p[1]), b.south]],
    [(p) => p[1] <= b.north, (p, q) => [p[0] + ((q[0] - p[0]) * (b.north - p[1])) / (q[1] - p[1]), b.north]],
  ];
  for (const [inside, cross] of edges) {
    if (!pts.length) break;
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      const ci = inside(cur);
      const pi = inside(prev);
      if (ci) {
        if (!pi) out.push(cross(prev, cur));
        out.push(cur);
      } else if (pi) out.push(cross(prev, cur));
    }
    pts = out;
  }
  // drop consecutive duplicates
  const res = [];
  for (const p of pts) {
    const l = res[res.length - 1];
    if (!l || l[0] !== p[0] || l[1] !== p[1]) res.push(p);
  }
  if (res.length && res[0][0] === res[res.length - 1][0] && res[0][1] === res[res.length - 1][1]) res.pop();
  if (res.length < 3) return null;
  res.push(res[0].slice());
  if (Math.abs(ringSignedArea(res)) < 1e-14) return null;
  return res;
}

const coordKey = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;

/**
 * Join open chains end-to-end into longer chains / closed rings.
 * Endpoints match by node id when `ids` are given on the chains, else by coordinates (1e-7°).
 * @param {{pts:number[][], ids?:Array<number|string>, src?:any}[]} chains
 * @param {{allowReverse?:boolean}} [opts] allowReverse=false keeps every chain's direction (coastlines)
 * @returns {{closed:{pts:number[][],ids:any[]|null,srcs:any[]}[], open:{pts:number[][],ids:any[]|null,srcs:any[]}[]}}
 */
export function joinChains(chains, { allowReverse = true } = {}) {
  const keyAt = (c, i) => (c.ids ? String(c.ids[i]) : coordKey(c.pts[i]));
  const byStart = new Map();
  const byEnd = new Map();
  const add = (m, k, i) => { const a = m.get(k); if (a) a.push(i); else m.set(k, [i]); };
  chains.forEach((c, i) => { add(byStart, keyAt(c, 0), i); add(byEnd, keyAt(c, c.pts.length - 1), i); });
  const used = new Uint8Array(chains.length);
  const take = (m, k) => {
    const a = m.get(k);
    if (!a) return -1;
    for (const j of a) if (!used[j]) { used[j] = 1; return j; }
    return -1;
  };
  const closed = [];
  const open = [];
  for (let i = 0; i < chains.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const c0 = chains[i];
    const cur = { pts: c0.pts.slice(), ids: c0.ids ? c0.ids.slice() : null, srcs: [c0.src] };
    const sk = () => (cur.ids ? String(cur.ids[0]) : coordKey(cur.pts[0]));
    const ek = () => (cur.ids ? String(cur.ids[cur.ids.length - 1]) : coordKey(cur.pts[cur.pts.length - 1]));
    let isClosed = cur.pts.length >= 4 && sk() === ek();
    // extend forward
    while (!isClosed) {
      let j = take(byStart, ek());
      let rev = false;
      if (j < 0 && allowReverse) { j = take(byEnd, ek()); rev = true; }
      if (j < 0) break;
      const c = chains[j];
      const pts = rev ? c.pts.slice().reverse() : c.pts;
      const ids = c.ids ? (rev ? c.ids.slice().reverse() : c.ids) : null;
      for (let k = 1; k < pts.length; k++) cur.pts.push(pts[k]);
      if (cur.ids && ids) for (let k = 1; k < ids.length; k++) cur.ids.push(ids[k]);
      cur.srcs.push(c.src);
      isClosed = sk() === ek();
    }
    // extend backward
    while (!isClosed) {
      let j = take(byEnd, sk());
      let rev = false;
      if (j < 0 && allowReverse) { j = take(byStart, sk()); rev = true; }
      if (j < 0) break;
      const c = chains[j];
      const pts = rev ? c.pts.slice().reverse() : c.pts;
      const ids = c.ids ? (rev ? c.ids.slice().reverse() : c.ids) : null;
      cur.pts = pts.slice(0, pts.length - 1).concat(cur.pts);
      if (cur.ids && ids) cur.ids = ids.slice(0, ids.length - 1).concat(cur.ids);
      cur.srcs.unshift(c.src);
      isClosed = sk() === ek();
    }
    if (isClosed) {
      const l = cur.pts.length - 1;
      cur.pts[l] = cur.pts[0].slice(); // exact closure
      closed.push(cur);
    } else open.push(cur);
  }
  return { closed, open };
}

/** Split a (possibly partially clipped) raw Overpass geometry [{lat,lon}|null,…] into runs of [lon,lat]. */
export function geometryRuns(geometry) {
  const runs = [];
  let cur = [];
  for (const g of geometry || []) {
    if (g) cur.push([g.lon, g.lat]);
    else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  return runs;
}

/**
 * Perimeter coordinate of a point projected onto box `b`, measured COUNTER-clockwise from the SW corner
 * (in degrees along the perimeter). Points off the box are clamped onto the nearest edge first.
 */
export function perimeterCCW(b, p) {
  const W = b.east - b.west;
  const H = b.north - b.south;
  const x = Math.min(b.east, Math.max(b.west, p[0]));
  const y = Math.min(b.north, Math.max(b.south, p[1]));
  const d = [y - b.south, b.east - x, b.north - y, x - b.west]; // distance to S, E, N, W edges
  let e = 0;
  for (let k = 1; k < 4; k++) if (d[k] < d[e]) e = k;
  if (e === 0) return x - b.west; // south edge, west→east
  if (e === 1) return W + (y - b.south); // east edge, south→north
  if (e === 2) return W + H + (b.east - x); // north edge, east→west
  return 2 * W + H + (b.north - y); // west edge, north→south
}

/** Box corner points in CCW order with their perimeter coordinate (SE, NE, NW, SW(=0)). */
function cornersCCW(b) {
  const W = b.east - b.west;
  const H = b.north - b.south;
  return [
    { t: 0, p: [b.west, b.south] },
    { t: W, p: [b.east, b.south] },
    { t: W + H, p: [b.east, b.north] },
    { t: 2 * W + H, p: [b.west, b.north] },
  ];
}

/**
 * Corner points met when walking the box perimeter from t0 to t1 in the given direction (exclusive ends).
 * @param {object} b box
 * @param {number} t0 start (perimeterCCW coordinate)
 * @param {number} t1 end
 * @param {boolean} ccw true = counter-clockwise (increasing t), false = clockwise
 */
export function perimeterWalk(b, t0, t1, ccw) {
  const L = 2 * (b.east - b.west + b.north - b.south);
  const cs = cornersCCW(b);
  const out = [];
  if (ccw) {
    const span = (((t1 - t0) % L) + L) % L;
    const list = cs.map((c) => ({ ...c, d: (((c.t - t0) % L) + L) % L })).filter((c) => c.d > 0 && c.d < span);
    list.sort((a, c) => a.d - c.d).forEach((c) => out.push(c.p.slice()));
  } else {
    const span = (((t0 - t1) % L) + L) % L;
    const list = cs.map((c) => ({ ...c, d: (((t0 - c.t) % L) + L) % L })).filter((c) => c.d > 0 && c.d < span);
    list.sort((a, c) => a.d - c.d).forEach((c) => out.push(c.p.slice()));
  }
  return out;
}

/**
 * Close open chains whose loose ends lie OUTSIDE box `clipBox` (raw Overpass `out geom(bbox)` keeps the first
 * vertex outside the box at each gap, so the true missing path lies entirely outside `clipBox`). Each chain end is
 * connected to the chain start (its own or another chain's) nearest along the clip-box perimeter, walking the
 * shorter way round via box corners. Exact for the usual case (a polygon crossing one box edge); the region
 * that matters (the simulation bbox, strictly inside `clipBox`) is unaffected by where the walk runs.
 * @returns {number[][][]} closed rings
 */
export function closeChainsViaBox(openChains, clipBox) {
  const L = 2 * (clipBox.east - clipBox.west + clipBox.north - clipBox.south);
  const items = openChains.map((c) => ({
    pts: c.pts,
    tStart: perimeterCCW(clipBox, c.pts[0]),
    tEnd: perimeterCCW(clipBox, c.pts[c.pts.length - 1]),
    used: false,
  }));
  const rings = [];
  for (const first of items) {
    if (first.used) continue;
    first.used = true;
    let ring = first.pts.slice();
    let cur = first;
    for (let guard = 0; guard <= items.length; guard++) {
      // candidate starts: the first chain (closes the ring) and any unused chain
      let best = null;
      let bestD = Infinity;
      let bestCCW = true;
      for (const it of items) {
        if (it !== first && it.used) continue;
        const dccw = (((it.tStart - cur.tEnd) % L) + L) % L;
        const dcw = L - dccw;
        const d = Math.min(dccw, dcw);
        if (d < bestD) { bestD = d; best = it; bestCCW = dccw <= dcw; }
      }
      ring = ring.concat(perimeterWalk(clipBox, cur.tEnd, best.tStart, bestCCW));
      if (best === first) break;
      best.used = true;
      ring = ring.concat(best.pts);
      cur = best;
    }
    ring.push(ring[0].slice());
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}

/**
 * Bucket index over polyline segments for fast "distance to nearest line" queries.
 */
export class SegmentGrid {
  /**
   * @param {number[][][]} lines polylines [[lon,lat],…]
   * @param {number} cellDeg bucket size in degrees (≈ query radius works best)
   */
  constructor(lines, cellDeg = 0.005) {
    this.cell = cellDeg;
    this.buckets = new Map();
    this.segs = [];
    for (const l of lines) {
      for (let i = 1; i < l.length; i++) {
        const s = [l[i - 1][0], l[i - 1][1], l[i][0], l[i][1]];
        const id = this.segs.push(s) - 1;
        const x0 = Math.floor(Math.min(s[0], s[2]) / cellDeg);
        const x1 = Math.floor(Math.max(s[0], s[2]) / cellDeg);
        const y0 = Math.floor(Math.min(s[1], s[3]) / cellDeg);
        const y1 = Math.floor(Math.max(s[1], s[3]) / cellDeg);
        for (let x = x0; x <= x1; x++) {
          for (let y = y0; y <= y1; y++) {
            const k = x * 100000 + y;
            const b = this.buckets.get(k);
            if (b) b.push(id); else this.buckets.set(k, [id]);
          }
        }
      }
    }
  }

  /** Distance (m) from (lon,lat) to the nearest segment, or Infinity if none within ~maxM. */
  nearestM(lon, lat, maxM) {
    const rDegX = maxM / kx(lat);
    const rDegY = maxM / KY;
    const x0 = Math.floor((lon - rDegX) / this.cell);
    const x1 = Math.floor((lon + rDegX) / this.cell);
    const y0 = Math.floor((lat - rDegY) / this.cell);
    const y1 = Math.floor((lat + rDegY) / this.cell);
    let best = Infinity;
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const b = this.buckets.get(x * 100000 + y);
        if (!b) continue;
        for (const id of b) {
          const s = this.segs[id];
          const d = distPointSegM(lon, lat, s[0], s[1], s[2], s[3]);
          if (d < best) best = d;
        }
      }
    }
    return best;
  }
}
