/**
 * poi-io.mjs — input/output helpers for the POI build (DATA-BUILD-POI). Node ESM.
 *
 *   ROOT, rel(p)                         project root (resolved from this file) and path joiner
 *   readJson(p) / writeJson(p, obj, {pretty})   JSON IO (mkdir -p; LF line endings)
 *   loadRawDataset(manifest, id)         Overpass elements of a raw dataset, de-duplicated by type+id, in
 *                                        file order (data-raw/fetch-manifest.json → datasets[id].files)
 *   osmId(el)                            "n123" | "w123" | "r123"
 *   loadDem()                            {meta, elev:Float32Array, sample(lon,lat)} bilinear, cell-centre convention
 *   loadOptionalMasks()                  {surface(lon,lat)|null, seaSoup|null, notes[]} if the concurrently-built
 *                                        sea.geojson / terrain/surface_mask.bin exist
 *   createPlaceLookup(placesElements)    nearest named OSM place node (name, place, distM)
 *   createRegionClassifier(boundaryEls)  'Puducherry (UT)' | 'Tamil Nadu — surrounding response area' by point-in-polygon
 *
 * Reads only data-raw/ and public/geographic_data/ (ARCHITECTURE §5.7b); never downloads anything.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { haversineM, buildBoundarySoup, pointInSoup, pointInRing } from './poi-geo.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const rel = (...p) => path.join(ROOT, ...p);

export function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/**
 * Write JSON (creates the directory). `pretty` → 1-space indent; otherwise compact with one feature per line
 * for FeatureCollections (diff-friendly yet small).
 */
export function writeJson(p, obj, { pretty = false } = {}) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  let text;
  if (pretty) text = JSON.stringify(obj, null, 1);
  else if (obj && obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    const head = { ...obj };
    delete head.features;
    const h = JSON.stringify(head);
    const body = obj.features.map((f) => JSON.stringify(f)).join(',\n');
    text = `${h.slice(0, -1)}${h.length > 2 ? ',' : ''}"features":[\n${body}\n]}`;
  } else text = JSON.stringify(obj);
  fs.writeFileSync(p, `${text}\n`, 'utf8');
  return Buffer.byteLength(text);
}

export const osmId = (el) => `${el.type[0]}${el.id}`;

/**
 * Elements of one raw Overpass dataset, de-duplicated by type+id (tiles repeat border-crossing elements).
 * @param {object} manifest data-raw/fetch-manifest.json
 * @param {string} id dataset id (e.g. 'hospitals')
 */
export function loadRawDataset(manifest, id) {
  const ds = manifest.datasets && manifest.datasets[id];
  if (!ds) throw new Error(`fetch-manifest has no dataset "${id}"`);
  const seen = new Map();
  for (const f of ds.files) {
    const p = rel('data-raw', f);
    if (!fs.existsSync(p)) throw new Error(`raw file missing: ${p} (run scripts/fetch-osm.mjs)`);
    const json = readJson(p);
    for (const el of json.elements || []) {
      const k = osmId(el);
      if (!seen.has(k)) seen.set(k, el);
    }
  }
  return [...seen.values()];
}

/** DEM on the canonical grid with a bilinear sampler (row 0 = north, cell-centre convention, clamped). */
export function loadDem() {
  const meta = readJson(rel('public', 'geographic_data', 'terrain', 'dem.json'));
  const buf = fs.readFileSync(rel('public', 'geographic_data', meta.elevation.file));
  const elev = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const { cols, rows, dLon, dLat } = meta;
  const { west, north } = meta.bbox;
  if (elev.length !== cols * rows) throw new Error(`dem.bin size ${elev.length} != ${cols}x${rows}`);
  const noData = meta.elevation.noData;
  function sample(lon, lat) {
    const fx = (lon - west) / dLon - 0.5;
    const fy = (north - lat) / dLat - 0.5;
    if (fx < -0.5 || fy < -0.5 || fx > cols - 0.5 || fy > rows - 0.5) return NaN;
    const x0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
    const x1 = Math.min(cols - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const tx = Math.max(0, Math.min(1, fx - x0));
    const ty = Math.max(0, Math.min(1, fy - y0));
    const g = (c, r) => {
      const v = elev[r * cols + c];
      return v === noData ? NaN : v;
    };
    return (g(x0, y0) * (1 - tx) + g(x1, y0) * tx) * (1 - ty) + (g(x0, y1) * (1 - tx) + g(x1, y1) * tx) * ty;
  }
  /** value of the cell containing the point (no interpolation) */
  function cellValue(lon, lat) {
    const c = Math.floor((lon - west) / dLon);
    const r = Math.floor((north - lat) / dLat);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return NaN;
    return elev[r * cols + c];
  }
  return { meta, elev, sample, cellValue };
}

/**
 * Optional water/sea masks built concurrently by other roles. Used only if present at build time.
 * @returns {{surface:((lon:number,lat:number)=>number)|null, seaPolys:number[][][][]|null, notes:string[]}}
 */
export function loadOptionalMasks(dem) {
  const notes = [];
  let surface = null;
  let seaPolys = null;
  const maskPath = rel('public', 'geographic_data', 'terrain', 'surface_mask.bin');
  if (fs.existsSync(maskPath)) {
    const m = fs.readFileSync(maskPath);
    const { cols, rows, dLon, dLat } = dem.meta;
    if (m.length === cols * rows) {
      const { west, north } = dem.meta.bbox;
      surface = (lon, lat) => {
        const c = Math.floor((lon - west) / dLon);
        const r = Math.floor((north - lat) / dLat);
        if (c < 0 || r < 0 || c >= cols || r >= rows) return 255;
        return m[r * cols + c];
      };
      notes.push('terrain/surface_mask.bin present: shelters must sit on land cells (0)');
    } else notes.push(`terrain/surface_mask.bin ignored (size ${m.length} != ${cols * rows})`);
  } else notes.push('terrain/surface_mask.bin absent at build time');
  const seaPath = rel('public', 'geographic_data', 'sea.geojson');
  if (fs.existsSync(seaPath)) {
    try {
      const fc = readJson(seaPath);
      seaPolys = [];
      for (const f of fc.features || []) {
        const g = f.geometry;
        if (!g) continue;
        if (g.type === 'Polygon') seaPolys.push(g.coordinates);
        else if (g.type === 'MultiPolygon') for (const p of g.coordinates) seaPolys.push(p);
      }
      notes.push(`sea.geojson present: ${seaPolys.length} polygon(s) used to reject offshore candidates`);
    } catch (e) {
      notes.push(`sea.geojson unreadable (${e.message}) — ignored`);
    }
  } else notes.push('sea.geojson absent at build time');
  return { surface, seaPolys, notes };
}

/** Even-odd point in a GeoJSON polygon (array of rings). */
export function pointInPolygonRings(lon, lat, rings) {
  let inside = false;
  for (const r of rings) if (pointInRing(lon, lat, r)) inside = !inside;
  return inside;
}

/**
 * Nearest named OSM place node. Place classes used: city, town, suburb, quarter, neighbourhood, village,
 * hamlet, locality (farms are skipped).
 */
export function createPlaceLookup(placeEls) {
  const places = placeEls
    .filter((e) => e.type === 'node' && e.tags && e.tags.name && e.tags.place && e.tags.place !== 'farm')
    // a few place=locality nodes carry descriptive non-place names (e.g. "Road side trees" = an avenue)
    .filter((e) => !(e.tags.place === 'locality' && /\b(trees?|road|street|avenue)\b/i.test(e.tags.name)))
    .map((e) => ({ id: `n${e.id}`, name: e.tags['name:en'] || e.tags.name, place: e.tags.place, lon: e.lon, lat: e.lat }));
  return {
    places,
    nearest(lon, lat) {
      let best = null;
      let bd = Infinity;
      for (const p of places) {
        const d = haversineM(lon, lat, p.lon, p.lat);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      return best ? { name: best.name, place: best.place, id: best.id, distM: Math.round(bd) } : null;
    },
  };
}

export const REGION_UT = 'Puducherry (UT)';
export const REGION_TN = 'Tamil Nadu — surrounding response area';

/**
 * Region classifier (ARCHITECTURE §21.1): inside the OSM Puducherry admin relations (UT r107001 admin_level 4
 * and/or Puducherry district r5335580 admin_level 5 — both clipped by Overpass to the raw clip box) → UT;
 * otherwise Tamil Nadu. Enclaves (inner members) are holes via even-odd parity.
 */
export function createRegionClassifier(boundaryEls) {
  const pudu = boundaryEls.filter(
    (e) => e.type === 'relation' && e.tags && e.tags.boundary === 'administrative' && /^(4|5)$/.test(e.tags.admin_level || '') && /puducherry|pondicherry/i.test(e.tags.name || ''),
  );
  const soups = pudu.map((r) => ({ id: `r${r.id}`, level: r.tags.admin_level, name: r.tags.name, soup: buildBoundarySoup([r]) }));
  return {
    relations: soups.map((s) => ({ id: s.id, adminLevel: s.level, name: s.name, segments: s.soup.length / 4 })),
    classify(lon, lat) {
      for (const s of soups) if (pointInSoup(lon, lat, s.soup)) return REGION_UT;
      return REGION_TN;
    },
    /** per-relation verdicts (for consistency reporting) */
    verdicts(lon, lat) {
      return soups.map((s) => pointInSoup(lon, lat, s.soup));
    },
  };
}
