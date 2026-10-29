/**
 * poi-buildings.mjs — spatial lookup over the RAW OSM building footprints (data-raw/overpass/buildings__*.json)
 * for the POI build (DATA-BUILD-POI). Used to give point-mapped facilities the REAL footprint of the building
 * that contains them, and to measure the built area inside a campus/site polygon.
 *
 * Coverage = what the fetch stage downloaded: regions.core + regions.buildingsExtra + halos around the
 * required hospitals (see data-raw/fetch-manifest.json → datasets.buildings.notes). Outside it the lookups
 * return null / 0 and callers must say so (they do: footprintSource / capacityBasis).
 *
 *   createBuildingLookup(elements) → { count, containing(lon,lat), builtAreaInside(ring), inCoverage(lon,lat) }
 */
import { elementGeometry, pointInRing, ringAreaM2 } from './poi-geo.mjs';
import { osmId } from './poi-io.mjs';

const CELL = 0.002; // degrees (~220 m)

/**
 * @param {object[]} elements raw Overpass building elements (ways + relations)
 * @param {number[][]} coverageBoxes [w,s,e,n] boxes of the building fetch tiles (fetch-manifest)
 */
export function createBuildingLookup(elements, coverageBoxes = []) {
  const items = [];
  const grid = new Map();
  for (const el of elements) {
    if (el.type !== 'way' && el.type !== 'relation') continue;
    const g = elementGeometry(el);
    if (!g.ring) continue;
    let w = Infinity;
    let s = Infinity;
    let e = -Infinity;
    let n = -Infinity;
    for (const [x, y] of g.ring) {
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    }
    const t = el.tags || {};
    const lv = Number.parseFloat(t['building:levels']);
    const item = { id: osmId(el), ring: g.ring, areaM2: g.areaM2, lon: g.lon, lat: g.lat, bbox: [w, s, e, n], levels: Number.isFinite(lv) && lv > 0 ? lv : null, tags: t };
    const idx = items.push(item) - 1;
    for (let cx = Math.floor(w / CELL); cx <= Math.floor(e / CELL); cx++)
      for (let cy = Math.floor(s / CELL); cy <= Math.floor(n / CELL); cy++) {
        const k = `${cx},${cy}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(idx);
      }
  }
  const cellItems = (lon, lat) => grid.get(`${Math.floor(lon / CELL)},${Math.floor(lat / CELL)}`) || [];
  return {
    count: items.length,
    /** true when the point lies inside a building fetch tile (footprints exist there if mapped) */
    inCoverage(lon, lat) {
      return coverageBoxes.some(([w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n);
    },
    /** smallest building footprint containing the point, or null */
    containing(lon, lat) {
      let best = null;
      for (const i of cellItems(lon, lat)) {
        const it = items[i];
        const [w, s, e, n] = it.bbox;
        if (lon < w || lon > e || lat < s || lat > n) continue;
        if (pointInRing(lon, lat, it.ring) && (!best || it.areaM2 < best.areaM2)) best = it;
      }
      return best;
    },
    /** total footprint area (m²) and count of buildings whose centroid lies inside `ring` */
    builtAreaInside(ring) {
      let w = Infinity;
      let s = Infinity;
      let e = -Infinity;
      let n = -Infinity;
      for (const [x, y] of ring) {
        if (x < w) w = x;
        if (x > e) e = x;
        if (y < s) s = y;
        if (y > n) n = y;
      }
      const siteArea = ringAreaM2(ring);
      const seen = new Set();
      let area = 0;
      let count = 0;
      let floorArea = 0;
      for (let cx = Math.floor(w / CELL); cx <= Math.floor(e / CELL); cx++)
        for (let cy = Math.floor(s / CELL); cy <= Math.floor(n / CELL); cy++)
          for (const i of grid.get(`${cx},${cy}`) || []) {
            if (seen.has(i)) continue;
            seen.add(i);
            const it = items[i];
            if (it.lon < w || it.lon > e || it.lat < s || it.lat > n) continue;
            if (!pointInRing(it.lon, it.lat, ring)) continue;
            if (it.areaM2 >= siteArea * 0.98) continue; // the site outline itself mapped as a building
            area += it.areaM2;
            floorArea += it.areaM2 * Math.min(4, it.levels || 1);
            count++;
          }
      return { areaM2: area, floorAreaM2: floorArea, count };
    },
  };
}
