/**
 * DATA-BUILD-GEO — coastline merge / clip / orientation check and sea-polygon construction.
 *
 * 1. Raw `natural=coastline` ways (node ids + geometry) are merged into continuous polylines by node id,
 *    keeping each way's direction (OSM rule: land on the LEFT of the way direction; ways are never reversed
 *    while joining).
 * 2. The merged lines are clipped to regions.sim (Liang–Barsky, crossings interpolated onto the box edge).
 * 3. Orientation is VERIFIED against the real DEM: along the line every ~150 m, elevation is sampled 250 m and
 *    500 m to the left and right; land-left means the left samples are higher on average. If the DEM disagrees
 *    (mean left − right < 0) the lines are reversed and the reversal is recorded.
 * 4. Sea polygon = the region to the RIGHT of the coastline inside the box: follow each coastline piece (sea on
 *    its right) to its exit point, then walk the box boundary CLOCKWISE (keeps the box interior on the right) to
 *    the next entry point met, and so on until the ring closes. Closed coastline loops inside the box (islands,
 *    land on the left ⇒ counter-clockwise) become holes. Output follows RFC 7946 winding (outer CCW).
 */
import { joinChains, clipLineToBBox, ringSignedArea, pointInRing, kx, KY, lineLengthM, perimeterCCW, perimeterWalk } from './geo-geom.mjs';
import { sampleBilinear } from './geo-grid.mjs';

/**
 * Merge raw coastline ways into continuous, direction-preserving polylines (by node id).
 * @param {object[]} ways raw Overpass ways (natural=coastline)
 * @returns {{pts:number[][], ids:number[], wayIds:number[]}[]}
 */
export function mergeCoastWays(ways) {
  const chains = [];
  for (const w of ways) {
    // keep only vertices with geometry (raw clip box is regions.sim ± 0.15°, far outside the sim box)
    const pts = [];
    const ids = [];
    w.geometry.forEach((g, i) => { if (g) { pts.push([g.lon, g.lat]); ids.push(w.nodes[i]); } });
    if (pts.length >= 2) chains.push({ pts, ids, src: w.id });
  }
  const { closed, open } = joinChains(chains, { allowReverse: false });
  return [...open, ...closed].map((c) => ({ pts: c.pts, ids: c.ids, wayIds: c.srcs }));
}

/**
 * DEM check of "land on the left": samples elevation perpendicular to the line.
 * @param {number[][][]} lines
 * @param {{grid:object, elev:Float32Array}} dem
 * @returns {{samples:number, meanLeft:number, meanRight:number, leftHigherShare:number, landLeft:boolean}}
 */
export function verifyLandLeft(lines, dem) {
  let sl = 0;
  let sr = 0;
  let n = 0;
  let leftHigher = 0;
  for (const line of lines) {
    let acc = 0;
    for (let i = 1; i < line.length; i++) {
      const [x0, y0] = line[i - 1];
      const [x1, y1] = line[i];
      const sx = kx(y0);
      const dx = (x1 - x0) * sx;
      const dy = (y1 - y0) * KY;
      const len = Math.hypot(dx, dy);
      if (!len) continue;
      acc += len;
      if (acc < 150) continue;
      acc = 0;
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      // left normal of direction (dx,dy) is (-dy, dx)
      const nx = -dy / len;
      const ny = dx / len;
      let l = 0;
      let r = 0;
      for (const d of [250, 500]) {
        l += sampleBilinear(dem.grid, dem.elev, mx + (nx * d) / sx, my + (ny * d) / KY);
        r += sampleBilinear(dem.grid, dem.elev, mx - (nx * d) / sx, my - (ny * d) / KY);
      }
      sl += l / 2;
      sr += r / 2;
      if (l > r) leftHigher++;
      n++;
    }
  }
  const meanLeft = n ? sl / n : NaN;
  const meanRight = n ? sr / n : NaN;
  return { samples: n, meanLeft, meanRight, leftHigherShare: n ? leftHigher / n : NaN, landLeft: meanLeft > meanRight };
}

/**
 * Build the clipped, oriented coastline.
 * @param {object[]} rawWays raw coastline ways
 * @param {{west:number,south:number,east:number,north:number}} box regions.sim
 * @param {{grid:object, elev:Float32Array}} dem
 * @returns {{pieces:{coords:number[][], wayIds:number[], lengthM:number, closed:boolean}[], check:object, reversed:boolean, mergedLines:number}}
 */
export function buildCoastline(rawWays, box, dem) {
  const merged = mergeCoastWays(rawWays);
  const pieces = [];
  for (const m of merged) {
    const isClosed = m.ids.length > 3 && m.ids[0] === m.ids[m.ids.length - 1];
    const inside = m.pts.every((p) => p[0] >= box.west && p[0] <= box.east && p[1] >= box.south && p[1] <= box.north);
    if (isClosed && inside) {
      pieces.push({ coords: m.pts, wayIds: m.wayIds, closed: true });
      continue;
    }
    for (const c of clipLineToBBox(m.pts, box)) pieces.push({ coords: c, wayIds: m.wayIds, closed: false });
  }
  let check = verifyLandLeft(pieces.map((p) => p.coords), dem);
  let reversed = false;
  if (!check.landLeft) {
    for (const p of pieces) p.coords.reverse();
    reversed = true;
    check = verifyLandLeft(pieces.map((p) => p.coords), dem);
  }
  for (const p of pieces) p.lengthM = lineLengthM(p.coords);
  return { pieces, check, reversed, mergedLines: merged.length };
}

/**
 * Sea polygon(s) inside `box` from oriented coastline pieces (land left / sea right).
 * @param {{coords:number[][], closed:boolean}[]} pieces
 * @param {object} box
 * @param {(lon:number,lat:number)=>boolean} [isSeaHint] used only when no piece crosses the box (all-sea / all-land)
 * @returns {{type:'Polygon'|'MultiPolygon', coordinates:any}|null}
 */
export function buildSeaPolygon(pieces, box, isSeaHint) {
  const open = pieces.filter((p) => !p.closed);
  const loops = pieces.filter((p) => p.closed);
  const onEdge = (p) => Math.min(Math.abs(p[0] - box.west), Math.abs(p[0] - box.east), Math.abs(p[1] - box.south), Math.abs(p[1] - box.north)) < 1e-9;
  for (const p of open) {
    if (!onEdge(p.coords[0]) || !onEdge(p.coords[p.coords.length - 1])) {
      throw new Error('coastline piece ends inside the box (incomplete raw coastline) - cannot close the sea polygon');
    }
  }
  const L = 2 * (box.east - box.west + box.north - box.south);
  const items = open.map((p) => ({ coords: p.coords, tIn: perimeterCCW(box, p.coords[0]), tOut: perimeterCCW(box, p.coords[p.coords.length - 1]), used: false }));
  const outers = [];
  for (const first of items) {
    if (first.used) continue;
    first.used = true;
    let ring = first.coords.slice();
    let cur = first;
    for (let guard = 0; guard <= items.length; guard++) {
      // walk CLOCKWISE (decreasing CCW perimeter coordinate) from the exit to the first entry met
      let best = null;
      let bestD = Infinity;
      for (const it of items) {
        if (it !== first && it.used) continue;
        let d = (((cur.tOut - it.tIn) % L) + L) % L;
        if (d === 0 && it === cur && it.coords.length > 1) d = L; // a piece re-entering exactly where it left
        if (d < bestD) { bestD = d; best = it; }
      }
      ring = ring.concat(perimeterWalk(box, cur.tOut, best.tIn, false));
      if (best === first) break;
      best.used = true;
      ring = ring.concat(best.coords);
      cur = best;
    }
    ring.push(ring[0].slice());
    if (ringSignedArea(ring) > 0) ring.reverse(); // traced clockwise; normalise below
    outers.push(ring.slice().reverse()); // RFC 7946: exterior counter-clockwise
  }
  if (!outers.length) {
    // no crossing piece: the box is all sea or all land (except closed loops)
    const cx = (box.west + box.east) / 2;
    const cy = (box.south + box.north) / 2;
    if (isSeaHint && isSeaHint(cx, cy)) {
      outers.push([[box.west, box.south], [box.east, box.south], [box.east, box.north], [box.west, box.north], [box.west, box.south]]);
    }
  }
  if (!outers.length) return null;
  const polys = outers.map((o) => [o]);
  for (const lp of loops) {
    // island: land on the left ⇒ CCW; as a hole it must be clockwise
    const hole = lp.coords.slice();
    if (ringSignedArea(hole) > 0) hole.reverse();
    const host = polys.find((pl) => pointInRing(hole[0][0], hole[0][1], pl[0]));
    if (host) host.push(hole);
  }
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}
