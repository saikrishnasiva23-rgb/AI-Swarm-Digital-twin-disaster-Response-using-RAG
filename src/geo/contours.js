/**
 * Contour polygons from a grid field (FOUNDATION) - ARCHITECTURE section 6.1, backed by `d3-contour`.
 *
 *   contourPolygons(grid, field, thresholds, {smooth=true, chaikin=0, simplifyM=0, minAreaM2=0})
 *     -> [{ threshold, polygons:[GeoJSON Polygon], multiPolygon, areasM2:[], areaM2, areaKm2 }]
 *
 * Registration (verified in tests against a synthetic cone): `field[row*cols+col]` is the value at the CENTRE
 * of cell (col,row). d3-contour places sample (i,j) at pixel coordinate (i+0.5, j+0.5), so a pixel
 * coordinate (x,y) maps to `lon = west + x*dLon`, `lat = north - y*dLat` (row 0 is the NORTH row, hence the
 * flip). The region "field >= threshold" is returned; because d3 pads the field with "below", a region that
 * touches the grid border is closed along the grid rectangle (half a cell beyond the outer sample centres).
 * NaN samples count as below the threshold.
 *
 * Output polygons follow RFC 7946 winding (exterior counter-clockwise, holes clockwise), coordinates rounded
 * to 6 decimals. `areasM2[k]` is the net area (holes subtracted) of `polygons[k]`; `areaM2`/`areaKm2` the sum.
 *
 * Options: `smooth` (default true) linearly interpolates the crossing along cell edges (d3's smoothing),
 * otherwise crossings sit at edge midpoints (blocky); `chaikin` N rounds of corner-cutting for visual
 * smoothness (default 0; each round roughly doubles vertex count); `simplifyM` Douglas-Peucker tolerance in
 * metres applied last; `minAreaM2` drops polygons (net area) and holes smaller than this.
 *
 * No DOM, no Cesium.
 */
import { contours as d3contours } from 'd3-contour';
import { polygonAreaM2, ringAreaM2, ringSignedArea, simplify } from './geom.js';

const round6 = (v) => Math.round(v * 1e6) / 1e6;

/**
 * One round of Chaikin corner cutting on a closed ring.
 * @param {number[][]} ring closed ring
 * @returns {number[][]} closed ring
 */
function chaikinRing(ring) {
  const out = [];
  const n = ring.length - 1; // last == first
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[i + 1];
    out.push([0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]]);
    out.push([0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]]);
  }
  out.push(out[0].slice());
  return out;
}

/**
 * Contour a grid field into lon/lat polygons.
 * @param {import('./Grid.js').Grid} grid
 * @param {ArrayLike<number>} field length `grid.size`
 * @param {number[]} thresholds values at which to contour ("field >= threshold" regions)
 * @param {{smooth?:boolean, chaikin?:number, simplifyM?:number, minAreaM2?:number}} [opts]
 * @returns {Array<{threshold:number, polygons:Array<{type:'Polygon',coordinates:number[][][]}>,
 *   multiPolygon:{type:'MultiPolygon',coordinates:number[][][][]}, areasM2:number[], areaM2:number, areaKm2:number}>}
 */
export function contourPolygons(grid, field, thresholds, opts = {}) {
  const smooth = opts.smooth !== false;
  const chaikin = opts.chaikin | 0;
  const simplifyM = opts.simplifyM || 0;
  const minArea = opts.minAreaM2 || 0;
  if (field.length < grid.size) throw new Error(`contourPolygons: field length ${field.length} < grid.size ${grid.size}`);
  const gen = d3contours().size([grid.cols, grid.rows]).smooth(smooth);
  const { west, north, dLon, dLat } = grid;

  const toLonLat = (ring) => {
    const out = new Array(ring.length);
    for (let i = 0; i < ring.length; i++) out[i] = [west + ring[i][0] * dLon, north - ring[i][1] * dLat];
    return out;
  };
  const finishRing = (ring, wantCCW) => {
    let r = ring;
    for (let k = 0; k < chaikin; k++) r = chaikinRing(r);
    if (simplifyM > 0) r = simplify(r, simplifyM);
    if (r.length < 4) return null;
    r = r.map((p) => [round6(p[0]), round6(p[1])]);
    r[r.length - 1] = r[0].slice();
    const ccw = ringSignedArea(r) > 0;
    if (ccw !== wantCCW) r.reverse();
    return r;
  };

  const results = [];
  for (const threshold of thresholds) {
    const mp = gen.contour(field, threshold);
    const polygons = [];
    const areasM2 = [];
    let total = 0;
    for (const poly of mp.coordinates) {
      const outer = finishRing(toLonLat(poly[0]), true);
      if (!outer) continue;
      const rings = [outer];
      for (let h = 1; h < poly.length; h++) {
        const hole = finishRing(toLonLat(poly[h]), false);
        if (hole && (minArea <= 0 || ringAreaM2(hole) >= minArea)) rings.push(hole);
      }
      const area = polygonAreaM2(rings);
      if (area < minArea || area === 0) continue;
      polygons.push({ type: 'Polygon', coordinates: rings });
      areasM2.push(area);
      total += area;
    }
    results.push({
      threshold,
      polygons,
      multiPolygon: { type: 'MultiPolygon', coordinates: polygons.map((p) => p.coordinates) },
      areasM2,
      areaM2: total,
      areaKm2: total / 1e6,
    });
  }
  return results;
}
