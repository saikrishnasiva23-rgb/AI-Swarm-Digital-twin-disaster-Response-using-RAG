/**
 * DATA-BUILD-GEO — assemble raw Overpass ways / multipolygon relations into clipped GeoJSON polygons and lines.
 *
 * Raw "out geom(clipBox)" geometry has null vertices outside the fetch clip box; the first vertex outside the
 * box is kept at every gap (verified on the cached data: all 38 gap-adjacent vertices lie outside the clip box).
 * Rings broken by such gaps are re-closed along the clip-box perimeter (closeChainsViaBox) — the missing path
 * lies outside the clip box, and the result is then clipped to regions.sim (strictly inside the clip box), so the
 * re-closing never changes geometry inside the simulation area in the usual one-edge-crossing case.
 * Multipolygon relations: outer/inner member ways (empty role = outer) are joined end-to-end by coordinates
 * (members carry no node ids in the raw format), inner rings are assigned to the outer ring that contains them.
 * Output winding follows RFC 7946 (outer counter-clockwise, holes clockwise).
 */
import { geometryRuns, joinChains, closeChainsViaBox, clipRingToBBox, clipLineToBBox, ringSignedArea, ringAreaM2, pointInRing, simplifyDP } from './geo-geom.mjs';

const ccw = (r) => (ringSignedArea(r) < 0 ? r.slice().reverse() : r);
const cw = (r) => (ringSignedArea(r) > 0 ? r.slice().reverse() : r);

/**
 * Closed rings from raw geometries (each a list of {lat,lon}|null).
 * @returns {{rings:number[][][], reclosed:number}}
 */
function ringsFromGeometries(geoms, clipBox) {
  const chains = [];
  for (const g of geoms) for (const run of geometryRuns(g)) if (run.length >= 2) chains.push({ pts: run });
  const { closed, open } = joinChains(chains, { allowReverse: true });
  const rings = closed.map((c) => c.pts);
  let reclosed = 0;
  if (open.length) {
    const extra = closeChainsViaBox(open, clipBox);
    reclosed = extra.length;
    rings.push(...extra);
  }
  return { rings: rings.filter((r) => r.length >= 4 && Math.abs(ringSignedArea(r)) > 0), reclosed };
}

/**
 * Polygons (array of Polygon coordinate arrays) for one raw element (closed way or multipolygon relation),
 * clipped to `simBox`, optionally simplified (metres).
 * @param {object} el raw Overpass way / relation
 * @param {object} clipBox fetch clip box {west,south,east,north}
 * @param {object} simBox regions.sim
 * @param {number} [simplifyM=0]
 * @returns {{polygons:number[][][][], reclosed:number}}
 */
export function elementPolygons(el, clipBox, simBox, simplifyM = 0) {
  let outers;
  let inners = [];
  let reclosed = 0;
  if (el.type === 'way') {
    const r = ringsFromGeometries([el.geometry], clipBox);
    outers = r.rings;
    reclosed += r.reclosed;
  } else {
    const og = [];
    const ig = [];
    for (const m of el.members || []) {
      if (m.type !== 'way' || !m.geometry) continue;
      (m.role === 'inner' ? ig : og).push(m.geometry);
    }
    const ro = ringsFromGeometries(og, clipBox);
    const ri = ringsFromGeometries(ig, clipBox);
    outers = ro.rings;
    inners = ri.rings;
    reclosed += ro.reclosed + ri.reclosed;
  }
  const polys = outers.map((o) => [ccw(o)]);
  for (const h of inners) {
    const host = polys.find((p) => pointInRing(h[0][0], h[0][1], p[0]));
    if (host) host.push(cw(h));
  }
  const out = [];
  for (const p of polys) {
    const outer = clipRingToBBox(simplifyM ? simplifyDP(p[0], simplifyM) : p[0], simBox);
    if (!outer) continue;
    const rings = [ccw(outer)];
    for (let k = 1; k < p.length; k++) {
      const h = clipRingToBBox(simplifyM ? simplifyDP(p[k], simplifyM) : p[k], simBox);
      if (h) rings.push(cw(h));
    }
    out.push(rings);
  }
  return { polygons: out, reclosed };
}

/**
 * Lines of a raw element's member ways (or the way itself), joined end-to-end, clipped to `simBox`.
 * @returns {number[][][]} polylines
 */
export function elementLines(el, simBox, simplifyM = 0) {
  const geoms = el.type === 'way' ? [el.geometry] : (el.members || []).filter((m) => m.type === 'way' && m.geometry).map((m) => m.geometry);
  const chains = [];
  for (const g of geoms) for (const run of geometryRuns(g)) if (run.length >= 2) chains.push({ pts: run });
  const { closed, open } = joinChains(chains, { allowReverse: true });
  const lines = [];
  for (const c of [...closed, ...open]) {
    for (const piece of clipLineToBBox(c.pts, simBox)) {
      const s = simplifyM ? simplifyDP(piece, simplifyM) : piece;
      if (s.length >= 2) lines.push(s);
    }
  }
  return lines;
}

/** Share of non-null vertices over all of an element's raw geometry (1 = complete). */
export function completeness(el) {
  const geoms = el.type === 'way' ? [el.geometry] : (el.members || []).filter((m) => m.type === 'way').map((m) => m.geometry || []);
  let n = 0;
  let ok = 0;
  for (const g of geoms) for (const v of g || []) { n++; if (v) ok++; }
  return n ? ok / n : 0;
}

/** Net area in m² of a list of Polygon coordinate arrays. */
export function polygonsAreaM2(polys) {
  let a = 0;
  for (const p of polys) p.forEach((r, i) => { a += (i ? -1 : 1) * ringAreaM2(r); });
  return Math.max(0, a);
}

/** GeoJSON geometry for a list of Polygon coordinate arrays (Polygon if one, else MultiPolygon). */
export function polygonsGeometry(polys) {
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}
