/**
 * Spatial indexes (FOUNDATION) - ARCHITECTURE section 6.1, backed by `rbush`.
 *
 * Both indexes answer EXACT queries: rbush only prunes candidates by bounding box; every reported distance
 * is the great-circle (haversine) distance (points) or the great-circle distance to the closest point of the
 * polyline (segments, see `geom.projectPointToSegment`), and nearest-neighbour search is a best-first
 * traversal of the R-tree using a lower bound on the distance to each node's box, so results equal a brute
 * force scan (verified in tests/foundation against 50k points / 100k segments).
 *
 * PointIndex(items)           items: `[{id, lon, lat, ...anything}]` (kept by reference as `item`)
 *   nearest(lon,lat,{k=1,maxM=Infinity,filter}) -> [{item, distM}] ascending distance
 *   nearestOne(lon,lat,opts)  -> {item, distM} | null
 *   within(lon,lat,radiusM)   -> [{item, distM}] ascending distance (same shape as nearest)
 *   bbox(w,s,e,n)             -> item[] (plain items) inside the box (inclusive)
 *   PointIndex.fromArrays(lon, lat, {count, ids})  index typed-array columns (e.g. a BuildingStore);
 *                             items are `{id, index, lon, lat}`.
 *
 * SegmentIndex(segments)      segments: `[{id, coords:[[lon,lat],...], ...}]`; the segment's position in the
 *                             array is its `segIndex` (== road edge index when built from roads.geojson)
 *   nearest(lon,lat,{maxM=Infinity,filter}) -> {segIndex, distM, lon, lat, t, seg} | null
 *                             (lon/lat = closest point on the polyline, t = fraction 0..1 of the polyline's
 *                             length at that point, seg = index of the sub-segment)
 *   nearestK(lon,lat,{k,maxM,filter}) -> same objects, ascending distance
 *   withinRadius(lon,lat,radiusM) -> same objects, ascending
 *   withinBBox(w,s,e,n)       -> segIndex[] of segments whose BOUNDING BOX intersects the box (candidate set)
 *
 * No DOM, no Cesium.
 */
import RBush from 'rbush';
import { haversine, projectPointToSegment, nearestOnPolyline } from './geom.js';
import { log } from '../core/log.js';

const METERS_PER_DEG_GC = 111194.9; // great-circle metres per degree (mean radius)
const LB_SAFETY = 0.999; // lower-bound safety factor (see bboxLowerBoundM)

/** Binary min-heap of (key, value) pairs. */
class MinHeap {
  constructor() {
    this.keys = [];
    this.vals = [];
  }

  get size() {
    return this.keys.length;
  }

  peekKey() {
    return this.keys[0];
  }

  push(key, val) {
    const keys = this.keys;
    const vals = this.vals;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }

  pop() {
    const keys = this.keys;
    const vals = this.vals;
    const top = vals[0];
    const lk = keys.pop();
    const lv = vals.pop();
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lk) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = lk;
      vals[i] = lv;
    }
    return top;
  }
}

/**
 * Lower bound (metres) on the great-circle distance from a point to anything inside a lon/lat box: the
 * distance to the box's clamped point, scaled by 0.999 to stay safely below the true minimum (the clamped
 * point is not exactly the geodesic-nearest one for far boxes; the discrepancy is far below 0.1 %).
 * @param {number} lon
 * @param {number} lat
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} b
 * @returns {number}
 */
function bboxLowerBoundM(lon, lat, b) {
  const cx = lon < b.minX ? b.minX : lon > b.maxX ? b.maxX : lon;
  const cy = lat < b.minY ? b.minY : lat > b.maxY ? b.maxY : lat;
  if (cx === lon && cy === lat) return 0;
  return haversine(lon, lat, cx, cy) * LB_SAFETY;
}

/**
 * bbox (degrees) that surely contains every point within `radiusM` of (lon,lat).
 * @param {number} lon
 * @param {number} lat
 * @param {number} radiusM
 * @returns {{minX:number,minY:number,maxX:number,maxY:number}}
 */
function radiusBox(lon, lat, radiusM) {
  const dLat = (radiusM / METERS_PER_DEG_GC) * 1.002 + 1e-9;
  const maxAbsLat = Math.min(89.9, Math.abs(lat) + dLat);
  const dLon = dLat / Math.cos((maxAbsLat * Math.PI) / 180);
  return { minX: lon - dLon, minY: lat - dLat, maxX: lon + dLon, maxY: lat + dLat };
}

/** R-tree index of points with exact great-circle nearest/within/bbox queries. */
export class PointIndex {
  /**
   * @param {Array<{id?:*, lon:number, lat:number}>} items points; items with non-finite lon/lat are dropped
   */
  constructor(items) {
    const entries = [];
    let dropped = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it && Number.isFinite(it.lon) && Number.isFinite(it.lat)) {
        entries.push({ minX: it.lon, minY: it.lat, maxX: it.lon, maxY: it.lat, item: it });
      } else dropped++;
    }
    if (dropped) log.warn('PointIndex', `${dropped} item(s) without finite lon/lat were not indexed`);
    this._tree = new RBush(16);
    this._tree.load(entries);
    /** number of indexed items */
    this.size = entries.length;
    /** the original items (those with valid coordinates, input order) */
    this.items = entries.map((e) => e.item);
  }

  /**
   * Index typed-array columns without pre-building item objects by hand.
   * @param {ArrayLike<number>} lon longitude column
   * @param {ArrayLike<number>} lat latitude column
   * @param {{count?:number, ids?:ArrayLike<*>}} [opts] `count` = number of valid rows (default `lon.length`)
   * @returns {PointIndex} items are `{id, index, lon, lat}` (`id` = `ids[i]` or `i`)
   */
  static fromArrays(lon, lat, opts = {}) {
    const n = opts.count !== undefined ? opts.count : lon.length;
    const ids = opts.ids;
    const items = new Array(n);
    for (let i = 0; i < n; i++) items[i] = { id: ids ? ids[i] : i, index: i, lon: lon[i], lat: lat[i] };
    return new PointIndex(items);
  }

  /**
   * k nearest items by great-circle distance.
   * @param {number} lon
   * @param {number} lat
   * @param {{k?:number, maxM?:number, filter?:(item:*)=>boolean}} [opts] `k` default 1, `maxM` default
   *   Infinity, `filter` predicate applied to candidate items
   * @returns {Array<{item:*, distM:number}>} ascending by distance (fewer than k when exhausted / out of range)
   */
  nearest(lon, lat, opts = {}) {
    const k = opts.k === undefined ? 1 : opts.k;
    const maxM = opts.maxM === undefined ? Infinity : opts.maxM;
    const filter = opts.filter;
    const out = [];
    if (this.size === 0 || k <= 0) return out;
    const heap = new MinHeap();
    heap.push(0, this._tree.data);
    while (heap.size > 0 && out.length < k) {
      const key = heap.peekKey();
      if (key > maxM) break;
      const e = heap.pop();
      if (e.children === undefined) {
        out.push({ item: e.item, distM: key });
        continue;
      }
      if (e.leaf) {
        for (let i = 0; i < e.children.length; i++) {
          const c = e.children[i];
          if (filter && !filter(c.item)) continue;
          const d = haversine(lon, lat, c.minX, c.minY);
          if (d <= maxM) heap.push(d, c);
        }
      } else {
        for (let i = 0; i < e.children.length; i++) {
          const c = e.children[i];
          const lb = bboxLowerBoundM(lon, lat, c);
          if (lb <= maxM) heap.push(lb, c);
        }
      }
    }
    return out;
  }

  /**
   * Nearest single item.
   * @param {number} lon
   * @param {number} lat
   * @param {{maxM?:number, filter?:(item:*)=>boolean}} [opts]
   * @returns {{item:*, distM:number}|null}
   */
  nearestOne(lon, lat, opts = {}) {
    const r = this.nearest(lon, lat, { ...opts, k: 1 });
    return r.length ? r[0] : null;
  }

  /**
   * All items within a radius (great-circle metres), nearest first.
   * @param {number} lon
   * @param {number} lat
   * @param {number} radiusM
   * @returns {Array<{item:*, distM:number}>}
   */
  within(lon, lat, radiusM) {
    if (this.size === 0 || !(radiusM >= 0)) return [];
    const hits = this._tree.search(radiusBox(lon, lat, radiusM));
    const out = [];
    for (let i = 0; i < hits.length; i++) {
      const e = hits[i];
      const d = haversine(lon, lat, e.minX, e.minY);
      if (d <= radiusM) out.push({ item: e.item, distM: d });
    }
    out.sort((a, b) => a.distM - b.distM);
    return out;
  }

  /**
   * Items inside a lon/lat box (inclusive).
   * @param {number} w west
   * @param {number} s south
   * @param {number} e east
   * @param {number} n north
   * @returns {Array<*>} plain items
   */
  bbox(w, s, e, n) {
    if (this.size === 0) return [];
    const hits = this._tree.search({ minX: w, minY: s, maxX: e, maxY: n });
    const out = new Array(hits.length);
    for (let i = 0; i < hits.length; i++) out[i] = hits[i].item;
    return out;
  }
}

/** R-tree index of polylines (road segments) with exact nearest-segment queries. */
export class SegmentIndex {
  /**
   * @param {Array<{id?:*, coords:number[][]}>} segments polylines; array position = segIndex
   */
  constructor(segments) {
    const entries = [];
    for (let i = 0; i < segments.length; i++) {
      const c = segments[i] && segments[i].coords;
      if (!c || c.length === 0) continue;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let j = 0; j < c.length; j++) {
        const x = c[j][0];
        const y = c[j][1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      entries.push({ minX, minY, maxX, maxY, segIndex: i });
    }
    this._tree = new RBush(16);
    this._tree.load(entries);
    /** the segments passed in (by reference) */
    this.segments = segments;
    /** number of indexed segments */
    this.size = entries.length;
  }

  /**
   * Nearest segment by great-circle distance to its polyline.
   * @param {number} lon
   * @param {number} lat
   * @param {{maxM?:number, filter?:(seg:*, segIndex:number)=>boolean}} [opts]
   * @returns {{segIndex:number, distM:number, lon:number, lat:number, t:number, seg:number}|null}
   */
  nearest(lon, lat, opts = {}) {
    const r = this.nearestK(lon, lat, { ...opts, k: 1 });
    return r.length ? r[0] : null;
  }

  /**
   * The k nearest segments, ascending by distance.
   * @param {number} lon
   * @param {number} lat
   * @param {{k?:number, maxM?:number, filter?:(seg:*, segIndex:number)=>boolean}} [opts]
   * @returns {Array<{segIndex:number, distM:number, lon:number, lat:number, t:number, seg:number}>}
   */
  nearestK(lon, lat, opts = {}) {
    const k = opts.k === undefined ? 1 : opts.k;
    const maxM = opts.maxM === undefined ? Infinity : opts.maxM;
    const filter = opts.filter;
    const out = [];
    if (this.size === 0 || k <= 0) return out;
    const heap = new MinHeap();
    heap.push(0, this._tree.data);
    const segs = this.segments;
    while (heap.size > 0 && out.length < k) {
      const key = heap.peekKey();
      if (key > maxM) break;
      const e = heap.pop();
      if (e.distM !== undefined) {
        // an exact result: everything still queued has a lower bound >= key, so it is the next nearest
        out.push(this._finish(e, segs[e.segIndex].coords));
        continue;
      }
      if (e.segIndex !== undefined) {
        // leaf entry popped by its bbox lower bound -> compute the exact distance and requeue
        const coords = segs[e.segIndex].coords;
        const ex = exactDistance(lon, lat, coords);
        if (ex.distM <= maxM) {
          ex.segIndex = e.segIndex;
          heap.push(ex.distM, ex);
        }
        continue;
      }
      if (e.leaf) {
        for (let i = 0; i < e.children.length; i++) {
          const c = e.children[i];
          if (filter && !filter(segs[c.segIndex], c.segIndex)) continue;
          const lb = bboxLowerBoundM(lon, lat, c);
          if (lb <= maxM) heap.push(lb, c);
        }
      } else {
        for (let i = 0; i < e.children.length; i++) {
          const c = e.children[i];
          const lb = bboxLowerBoundM(lon, lat, c);
          if (lb <= maxM) heap.push(lb, c);
        }
      }
    }
    return out;
  }

  /**
   * All segments within `radiusM` of the point, nearest first.
   * @param {number} lon
   * @param {number} lat
   * @param {number} radiusM
   * @returns {Array<{segIndex:number, distM:number, lon:number, lat:number, t:number, seg:number}>}
   */
  withinRadius(lon, lat, radiusM) {
    if (this.size === 0 || !(radiusM >= 0)) return [];
    const hits = this._tree.search(radiusBox(lon, lat, radiusM));
    const out = [];
    for (let i = 0; i < hits.length; i++) {
      const coords = this.segments[hits[i].segIndex].coords;
      const ex = exactDistance(lon, lat, coords);
      if (ex.distM <= radiusM) {
        ex.segIndex = hits[i].segIndex;
        out.push(this._finish(ex, coords));
      }
    }
    out.sort((a, b) => a.distM - b.distM);
    return out;
  }

  /**
   * Candidate segments whose bounding box intersects a lon/lat box.
   * @param {number} w west
   * @param {number} s south
   * @param {number} e east
   * @param {number} n north
   * @returns {number[]} segIndex values
   */
  withinBBox(w, s, e, n) {
    if (this.size === 0) return [];
    const hits = this._tree.search({ minX: w, minY: s, maxX: e, maxY: n });
    const out = new Array(hits.length);
    for (let i = 0; i < hits.length; i++) out[i] = hits[i].segIndex;
    return out;
  }

  /**
   * Attach the length-fraction `t` to an exact-distance record.
   * @private
   */
  _finish(ex, coords) {
    const r = nearestOnPolyline(ex.lon, ex.lat, coords);
    return { segIndex: ex.segIndex, distM: ex.distM, lon: ex.lon, lat: ex.lat, t: r.t, seg: ex.seg };
  }
}

const _proj = { lon: 0, lat: 0, t: 0, distM: 0 };

/**
 * Exact closest point of a polyline to P (cheap variant of geom.nearestOnPolyline without the length fraction).
 * @param {number} lon
 * @param {number} lat
 * @param {number[][]} coords
 * @returns {{distM:number, lon:number, lat:number, seg:number, segIndex?:number}}
 */
function exactDistance(lon, lat, coords) {
  const n = coords.length;
  if (n === 1) return { distM: haversine(lon, lat, coords[0][0], coords[0][1]), lon: coords[0][0], lat: coords[0][1], seg: 0 };
  let best = Infinity;
  let bi = 0;
  let blon = coords[0][0];
  let blat = coords[0][1];
  for (let i = 0; i < n - 1; i++) {
    projectPointToSegment(lon, lat, coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1], _proj);
    if (_proj.distM < best) {
      best = _proj.distM;
      bi = i;
      blon = _proj.lon;
      blat = _proj.lat;
    }
  }
  return { distM: best, lon: blon, lat: blat, seg: bi };
}
