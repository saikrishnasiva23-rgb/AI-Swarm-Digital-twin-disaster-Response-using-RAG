#!/usr/bin/env node
/**
 * DATA-BUILD-GEO — geography layers (ARCHITECTURE 5.6):
 *   public/geographic_data/{coastline,sea,waterBodies,waterways,boundaries,landuse,urbanExtent}.geojson
 *   + metadata fragment data-raw/parts/build-geography.json
 *
 * Inputs (read-only): data-raw/overpass/{coastline,water,waterways,boundaries,landuse,places,buildings,roads_core,
 * shelters,landmarks,hospitals,facilities}__*.json,
 * data-raw/fetch-manifest.json, config/region.json, public/geographic_data/terrain/dem.json+dem.bin.
 * Idempotent; never downloads anything.
 *
 * Methods (audit trail):
 *  - coastline: raw natural=coastline ways merged by node id (direction preserved), clipped to regions.sim,
 *    "land on the LEFT" verified against the DEM (lib/geo-coast.mjs). sea: coastline closed clockwise along the
 *    bbox edges (sea on the right); verified by point tests (sea at 79.90E 11.93N; land at JIPMER, study centre,
 *    79.63E 11.92N) — the build FAILS if any point test fails.
 *  - waterBodies: natural=water / landuse=reservoir / natural=wetland / waterway=riverbank / water=* ways and
 *    multipolygon relations, clipped to regions.sim, simplified 1.0 m. kind from tags (water=lake|pond|reservoir|
 *    river|canal|lagoon, natural=wetland; a salt=yes / tidal=yes lake → lagoon); "tank" when the name says eri/yeri/tank/kulam (South-Indian irrigation
 *    or temple tanks); untagged natural=water → lake if ≥ 2 ha else pond (kindSource "inferred:area"). permanent =
 *    false when intermittent=yes, seasonal≠no, or a (stormwater) basin.
 *  - waterways: waterway=river|canal|stream|drain|ditch (ditch → drain), clipped to regions.sim, simplified 1.0 m;
 *    tidal from the OSM tidal tag (true/false), null when untagged.
 *  - boundaries: admin relations (levels 4..10 present: 4 state/UT, 5 district, 6 taluk, 9 village) as clipped
 *    boundary LineStrings (part "line"), plus Polygon areas (part "area") for relations whose raw geometry is
 *    ≥ 98 % complete; detached outer rings of a multi-ring relation carry enclave = "detached part of <name>".
 *  - landuse: landuse=* and natural=wood|scrub|grassland|sand|beach|heath polygons (reservoir/basin are water and
 *    go to waterBodies) + area-mapped amenity/leisure grounds WITHOUT a landuse tag (schools, colleges, hospital
 *    campuses, places of worship, markets, parks, stadiums — from the POI fetches; closed ways / complete
 *    multipolygons only), clipped to regions.sim, Douglas–Peucker 1.5 m.
 *  - urbanExtent (ESTIMATED): 40 m canonical-grid mask = cells inside OSM built-up landuse (residential, commercial,
 *    retail, industrial, institutional, education, religious, garages) ∪ cells whose 3×3 neighbourhood has ≥ 10 %
 *    OSM building-footprint coverage (footprints exist for regions.core + buildingsExtra only) ∪ cells whose 5×5
 *    neighbourhood has ≥ 10 km/km² of residential streets (regions.core only), morphological closing (2 cells = 80 m), holes < 0.25 km² filled, blobs < 0.1 km² dropped, contoured with d3-contour,
 *    simplified 10 m. Named after the highest-rank OSM place node inside (city > town > suburb > village …).
 */
import path from 'node:path';
import { contours as d3contours } from 'd3-contour';
import {
  OUT_DIR, OSM_SOURCE, OSM_LICENSE, loadRegion, loadFetchManifest, loadOverpass, fetchInfo, latestFetch, loadDem,
  writeFeatureCollection, writePart, roundGeometry, round6, roundN, logger,
} from './lib/geo-io.mjs';
import { haversineM, lineLengthM, ringAreaM2, ringSignedArea, pointInGeometry, pointInRing, simplifyDP, bboxArray, kx, KY } from './lib/geo-geom.mjs';
import { buildCoastline, buildSeaPolygon } from './lib/geo-coast.mjs';
import { elementPolygons, elementLines, completeness, polygonsAreaM2, polygonsGeometry } from './lib/geo-polygons.mjs';
import { rasterizeRings, dilate, erode, components, cellIndex } from './lib/geo-grid.mjs';

const log = logger('build-geography');
const region = loadRegion();
const SIM = region.regions.sim;
const manifest = loadFetchManifest();
const dem = loadDem();
const arrBox = (a) => ({ west: a[0], south: a[1], east: a[2], north: a[3] });
const clipBoxOf = (id) => (manifest.datasets[id] && manifest.datasets[id].clipBBox ? arrBox(manifest.datasets[id].clipBBox) : { west: SIM.west - 0.02, south: SIM.south - 0.02, east: SIM.east + 0.02, north: SIM.north + 0.02 });
const feature = (id, geometry, props) => ({ type: 'Feature', id, geometry: roundGeometry(geometry), properties: { id, ...props } });
const out = (f) => path.join(OUT_DIR, f);
const parts = {};
const report = {};

/** Point tests the sea polygon must pass (lon, lat, expectSea). */
const SEA_POINT_TESTS = [
  { name: 'Bay of Bengal (79.90E 11.93N)', lon: 79.90, lat: 11.93, sea: true },
  { name: 'JIPMER', lon: 79.8009, lat: 11.9512, sea: false },
  { name: 'study centre', lon: 79.8083, lat: 11.9416, sea: false },
  { name: 'inland west (79.63E 11.92N)', lon: 79.63, lat: 11.92, sea: false },
];

// ------------------------------------------------------------------------------------------- coastline + sea
function buildCoastAndSea() {
  const raw = loadOverpass('coastline').elements.filter((e) => e.type === 'way');
  const { pieces, check, reversed, mergedLines } = buildCoastline(raw, SIM, dem);
  const feats = pieces.map((p, k) => feature(`coast-${k}`, { type: 'LineString', coordinates: p.coords }, {
    name: 'Bay of Bengal coastline', osmWayIds: p.wayIds, lengthM: roundN(p.lengthM, 1), closed: p.closed, orientation: 'land-left',
  }));
  writeFeatureCollection(out('coastline.geojson'), feats, { name: 'coastline' });
  const seaHint = (lon, lat) => { const i = cellIndex(dem.grid, lon, lat); return i >= 0 && dem.elev[i] < 0; };
  const seaGeom = buildSeaPolygon(pieces, SIM, seaHint);
  if (!seaGeom) throw new Error('sea polygon could not be built');
  const polys = seaGeom.type === 'Polygon' ? [seaGeom.coordinates] : seaGeom.coordinates;
  const areaKm2 = polygonsAreaM2(polys) / 1e6;
  const tests = SEA_POINT_TESTS.map((t) => ({ ...t, got: pointInGeometry(t.lon, t.lat, seaGeom) }));
  const failed = tests.filter((t) => t.got !== t.sea);
  if (failed.length) throw new Error(`sea polygon point tests failed: ${failed.map((t) => t.name).join(', ')}`);
  writeFeatureCollection(out('sea.geojson'), [feature('sea-0', seaGeom, {
    name: 'Bay of Bengal (inside simulation bbox)', areaKm2: roundN(areaKm2, 3),
    method: 'OSM coastline (land left / sea right) closed clockwise along the regions.sim bbox edges',
  })], { name: 'sea' });
  const totalLen = pieces.reduce((a, p) => a + p.lengthM, 0);
  report.coastline = { rawWays: raw.length, mergedLines, pieces: pieces.length, lengthKm: roundN(totalLen / 1000, 2), demCheck: check, reversed };
  report.sea = { areaKm2: roundN(areaKm2, 2), pointTests: tests.map((t) => `${t.name}: ${t.got ? 'sea' : 'land'}`) };
  log(`coastline: ${raw.length} raw ways → ${mergedLines} merged → ${pieces.length} clipped piece(s), ${(totalLen / 1000).toFixed(1)} km; DEM check left ${check.meanLeft.toFixed(1)} m vs right ${check.meanRight.toFixed(1)} m (${(check.leftHigherShare * 100).toFixed(0)} % of ${check.samples} samples left-higher), reversed=${reversed}`);
  log(`sea: ${areaKm2.toFixed(1)} km²; point tests ok (${tests.map((t) => (t.got ? 'S' : 'L')).join('')})`);
  const coastInfo = fetchInfo(manifest, 'coastline');
  parts.coastline = {
    file: 'coastline.geojson', kind: 'geojson', classification: 'REAL',
    fieldClassification: { geometry: 'REAL', id: 'REAL', name: 'REAL', osmWayIds: 'REAL', lengthM: 'REAL-derived', closed: 'REAL-derived', orientation: 'REAL-derived' },
    fieldNotes: { lengthM: 'geodesic length of the clipped REAL line', orientation: `OSM rule land-left, verified with the DEM (mean elevation left ${check.meanLeft.toFixed(1)} m vs right ${check.meanRight.toFixed(1)} m${reversed ? '; lines were REVERSED to satisfy it' : ''})` },
    source: OSM_SOURCE, license: OSM_LICENSE, fetchedAt: coastInfo.fetchedAt, osmBase: coastInfo.osmBase,
    featureCount: feats.length, bbox: bboxArray(SIM),
    notes: `natural=coastline ways (${raw.length}) merged by node id into ${mergedLines} line(s), clipped to regions.sim (${pieces.length} piece(s), ${(totalLen / 1000).toFixed(1)} km). Oriented with land on the LEFT (OSM rule), verified against the DEM.`,
  };
  parts.sea = {
    file: 'sea.geojson', kind: 'geojson', classification: 'REAL',
    fieldClassification: { geometry: 'REAL-derived', id: 'REAL', name: 'REAL', areaKm2: 'REAL-derived', method: 'REAL' },
    fieldNotes: { geometry: 'derived from the REAL OSM coastline closed along the simulation bbox edges (bbox edges are a modelling boundary, not a shoreline)' },
    source: OSM_SOURCE, license: OSM_LICENSE, fetchedAt: coastInfo.fetchedAt, osmBase: coastInfo.osmBase,
    featureCount: 1, bbox: bboxArray(SIM),
    notes: `Sea = area to the right of the land-left coastline inside regions.sim (${areaKm2.toFixed(1)} km²). Point tests: ${tests.map((t) => `${t.name} → ${t.got ? 'sea' : 'land'}`).join('; ')}.`,
  };
  return { pieces, seaGeom };
}

// ------------------------------------------------------------------------------------------- water bodies
const TANK_RE = /\b(eri|yeri|tank|kulam)\b/i;
function waterKind(t, areaM2) {
  const name = t.name || '';
  if (t.natural === 'wetland') return ['wetland', 'osm:natural=wetland'];
  if (t.water === 'lagoon') return ['lagoon', 'osm:water'];
  if ((!t.water || t.water === 'lake') && (t.salt === 'yes' || t.tidal === 'yes')) return ['lagoon', 'osm:salt/tidal'];
  if (t.water === 'river' || t.waterway === 'riverbank') return ['river', t.water ? 'osm:water' : 'osm:waterway'];
  if (t.water === 'canal') return ['canal', 'osm:water'];
  if (!t.water && /\bcanal\b/i.test(name)) return ['canal', 'osm:name'];
  if (TANK_RE.test(name)) return ['tank', 'osm:name'];
  if (t.water === 'reservoir' || t.landuse === 'reservoir') return ['reservoir', t.water ? 'osm:water' : 'osm:landuse'];
  if (t.water === 'lake') return ['lake', 'osm:water'];
  if (t.water) return ['pond', `osm:water=${t.water}`];
  if (t.landuse === 'basin') return ['pond', 'osm:landuse=basin'];
  return [areaM2 >= 20000 ? 'lake' : 'pond', 'inferred:area'];
}
const SEASONAL_NO = new Set([undefined, 'no']);
function buildWaterBodies() {
  const raw = loadOverpass('water').elements;
  const clip = clipBoxOf('water');
  const feats = [];
  let reclosed = 0;
  const kinds = {};
  for (const el of raw) {
    if (el.type === 'relation' && el.tags && el.tags.type && !['multipolygon', 'boundary'].includes(el.tags.type)) continue;
    const t = el.tags || {};
    const { polygons, reclosed: rc } = elementPolygons(el, clip, SIM, 1.0);
    if (!polygons.length) continue;
    reclosed += rc;
    const areaM2 = polygonsAreaM2(polygons);
    if (areaM2 < 1) continue;
    const [kind, kindSource] = waterKind(t, areaM2);
    const permanent = !(t.intermittent === 'yes' || !SEASONAL_NO.has(t.seasonal) || t.water === 'basin' || t.water === 'infiltration' || t.landuse === 'basin');
    const id = `${el.type[0]}${el.id}`;
    const osmTag = ['natural', 'water', 'landuse', 'waterway', 'intermittent', 'seasonal', 'salt', 'tidal'].filter((k) => t[k]).map((k) => `${k}=${t[k]}`).join(';');
    feats.push(feature(id, polygonsGeometry(polygons), { osmId: id, kind, kindSource, name: t.name || null, permanent, areaM2: Math.round(areaM2), osmTag }));
    kinds[kind] = (kinds[kind] || 0) + 1;
  }
  writeFeatureCollection(out('waterBodies.geojson'), feats, { name: 'waterBodies' });
  const totalKm2 = feats.reduce((a, f) => a + f.properties.areaM2, 0) / 1e6;
  report.waterBodies = { features: feats.length, kinds, totalKm2: roundN(totalKm2, 3), reclosedAtClipBox: reclosed };
  log(`waterBodies: ${feats.length} features ${JSON.stringify(kinds)} total ${totalKm2.toFixed(2)} km² (rings re-closed along clip box: ${reclosed})`);
  const fi = fetchInfo(manifest, 'water');
  parts.waterBodies = {
    file: 'waterBodies.geojson', kind: 'geojson', classification: 'REAL',
    fieldClassification: { geometry: 'REAL', id: 'REAL', osmId: 'REAL', kind: 'REAL', kindSource: 'REAL', name: 'REAL', permanent: 'REAL', areaM2: 'REAL-derived', osmTag: 'REAL' },
    fieldNotes: { kind: 'from OSM tags; kindSource "osm:name" = tank/canal inferred from the name, "inferred:area" = untagged natural=water classed lake (≥ 2 ha) or pond (ESTIMATED for those features)', permanent: 'false when intermittent=yes, seasonal≠no or a stormwater basin', areaM2: 'planar area of the clipped REAL polygon' },
    source: OSM_SOURCE, license: OSM_LICENSE, fetchedAt: fi.fetchedAt, osmBase: fi.osmBase, featureCount: feats.length, bbox: bboxArray(SIM),
    notes: `OSM water polygons (natural=water, landuse=reservoir, natural=wetland, waterway=riverbank, water=*) incl. multipolygon relations, clipped to regions.sim, simplified 1.0 m. Kinds: ${JSON.stringify(kinds)}.`,
  };
  return feats;
}

// ------------------------------------------------------------------------------------------- waterways
function buildWaterways() {
  const raw = loadOverpass('waterways').elements.filter((e) => e.type === 'way');
  const feats = [];
  const kinds = {};
  let lenKm = 0;
  for (const w of raw) {
    const t = w.tags || {};
    const kind = t.waterway === 'ditch' ? 'drain' : t.waterway;
    if (!['river', 'canal', 'stream', 'drain'].includes(kind)) continue;
    const lines = elementLines(w, SIM, 1.0);
    lines.forEach((coords, k) => {
      const id = lines.length === 1 ? `w${w.id}` : `w${w.id}:${k}`;
      const lengthM = lineLengthM(coords);
      lenKm += lengthM / 1000;
      const tidal = t.tidal === 'yes' ? true : t.tidal === 'no' ? false : null;
      feats.push(feature(id, { type: 'LineString', coordinates: coords }, {
        osmId: `w${w.id}`, kind, osmWaterway: t.waterway, name: t.name || null, tidal,
        intermittent: t.intermittent === 'yes' ? true : t.intermittent === 'no' ? false : null, lengthM: roundN(lengthM, 1),
      }));
      kinds[kind] = (kinds[kind] || 0) + 1;
    });
  }
  writeFeatureCollection(out('waterways.geojson'), feats, { name: 'waterways' });
  report.waterways = { features: feats.length, kinds, lengthKm: roundN(lenKm, 1) };
  log(`waterways: ${feats.length} features ${JSON.stringify(kinds)} ${lenKm.toFixed(0)} km`);
  const fi = fetchInfo(manifest, 'waterways');
  parts.waterways = {
    file: 'waterways.geojson', kind: 'geojson', classification: 'REAL',
    fieldClassification: { geometry: 'REAL', id: 'REAL', osmId: 'REAL', kind: 'REAL', osmWaterway: 'REAL', name: 'REAL', tidal: 'REAL', intermittent: 'REAL', lengthM: 'REAL-derived' },
    fieldNotes: { kind: 'OSM waterway (ditch normalised to drain)', tidal: 'OSM tidal tag; null = not tagged (unknown)', lengthM: 'geodesic length of the clipped REAL line' },
    source: OSM_SOURCE, license: OSM_LICENSE, fetchedAt: fi.fetchedAt, osmBase: fi.osmBase, featureCount: feats.length, bbox: bboxArray(SIM),
    notes: `waterway=river|canal|stream|drain|ditch ways clipped to regions.sim (pieces split at the bbox), simplified 1.0 m; ${lenKm.toFixed(0)} km.`,
  };
  return feats;
}

// ------------------------------------------------------------------------------------------- boundaries
function buildBoundaries() {
  const raw = loadOverpass('boundaries').elements.filter((e) => e.type === 'relation');
  const clip = clipBoxOf('boundaries');
  const feats = [];
  const levels = {};
  let areas = 0;
  for (const r of raw) {
    const t = r.tags || {};
    const adminLevel = parseInt(t.admin_level, 10);
    const base = { adminLevel, name: t.name || null, nameEn: t['name:en'] || null, osmId: `r${r.id}`, wikidata: t.wikidata || null };
    const lines = elementLines(r, SIM, 2.0);
    lines.forEach((coords, k) => feats.push(feature(`r${r.id}:L${k}`, { type: 'LineString', coordinates: coords }, { ...base, part: 'line', enclave: null })));
    if (lines.length) levels[adminLevel] = (levels[adminLevel] || 0) + 1;
    if (completeness(r) >= 0.98) {
      // areas: assemble the FULL relation first (to know which outer rings are detached parts), then clip
      const whole = elementPolygons(r, clip, { west: -180, south: -90, east: 180, north: 90 }, 0).polygons;
      const sized = whole.map((p) => ({ p, a: polygonsAreaM2([p]) })).sort((a, b) => b.a - a.a);
      sized.forEach(({ p }, k) => {
        const clipped = elementPolygons({ type: 'way', geometry: p[0].map(([lon, lat]) => ({ lon, lat })) }, clip, SIM, 2.0).polygons;
        // holes: clip each inner ring separately and attach to the clipped outer it falls in
        const holes = p.slice(1).map((h) => elementPolygons({ type: 'way', geometry: h.map(([lon, lat]) => ({ lon, lat })) }, clip, SIM, 2.0).polygons).flat();
        clipped.forEach((cp, j) => {
          for (const h of holes) if (pointInRing(h[0][0][0], h[0][0][1], cp[0])) cp.push(h[0].slice().reverse());
          const enclave = sized.length > 1 && k > 0 ? `detached part of ${t.name || `r${r.id}`}` : null;
          feats.push(feature(`r${r.id}:A${k}${clipped.length > 1 ? `.${j}` : ''}`, { type: 'Polygon', coordinates: cp }, { ...base, part: 'area', enclave, areaKm2: roundN(polygonsAreaM2([cp]) / 1e6, 3) }));
          areas++;
        });
      });
    }
  }
  writeFeatureCollection(out('boundaries.geojson'), feats, { name: 'boundaries' });
  report.boundaries = { features: feats.length, relations: raw.length, linesByLevel: levels, areaFeatures: areas };
  log(`boundaries: ${raw.length} relations → ${feats.length} features (${areas} area parts); levels ${JSON.stringify(levels)}`);
  const fi = fetchInfo(manifest, 'boundaries');
  parts.boundaries = {
    file: 'boundaries.geojson', kind: 'geojson', classification: 'REAL',
    fieldClassification: { geometry: 'REAL', id: 'REAL', adminLevel: 'REAL', name: 'REAL', nameEn: 'REAL', osmId: 'REAL', wikidata: 'REAL', part: 'REAL-derived', enclave: 'REAL-derived', areaKm2: 'REAL-derived' },
    fieldNotes: { part: '"line" = boundary line clipped to regions.sim; "area" = assembled polygon (only for relations whose raw geometry is ≥ 98 % complete) clipped to regions.sim', enclave: 'non-largest outer ring of a multi-ring relation (detached part / enclave)' },
    source: OSM_SOURCE, license: OSM_LICENSE, fetchedAt: fi.fetchedAt, osmBase: fi.osmBase, featureCount: feats.length, bbox: bboxArray(SIM),
    notes: `boundary=administrative relations (admin levels present: ${Object.keys(levels).join(', ')}; 4 = state/UT, 5 = district, 6 = taluk, 9 = village). Lines simplified 2 m.`,
  };
  return feats;
}

// ------------------------------------------------------------------------------------------- landuse
const LANDUSE_CLASS = Object.freeze({
  residential: 'residential', commercial: 'commercial', retail: 'retail', industrial: 'industrial', harbour: 'industrial', port: 'industrial',
  institutional: 'institutional', education: 'institutional', religious: 'institutional', military: 'military',
  farmland: 'farmland', farmyard: 'farmland', orchard: 'farmland', meadow: 'farmland', plant_nursery: 'farmland', nursery: 'farmland',
  greenhouse_horticulture: 'farmland', aquaculture: 'farmland', vineyard: 'farmland', allotments: 'farmland',
  forest: 'forest', grass: 'recreation', recreation_ground: 'recreation', village_green: 'recreation', flowerbed: 'recreation',
  cemetery: 'cemetery', churchyard: 'cemetery',
});
const NATURAL_CLASS = Object.freeze({ wood: 'forest', scrub: 'forest', heath: 'forest', grassland: 'other', beach: 'recreation', sand: 'other' });
const WATER_LANDUSE = new Set(['reservoir', 'basin']);
/**
 * Area-mapped OSM amenities / leisure grounds that carry NO landuse tag (common OSM practice in India: a school,
 * campus or hospital compound is drawn as amenity=* area only). They come from the POI fetches (shelters,
 * landmarks, hospitals, facilities) and fill the institutional / recreation classes the landuse fetch misses.
 * Only closed ways / multipolygon relations with COMPLETE raw geometry are used (no re-closing guesswork).
 */
const AMENITY_AREA_CLASS = Object.freeze({
  school: 'institutional', college: 'institutional', university: 'institutional', kindergarten: 'institutional',
  hospital: 'institutional', townhall: 'institutional', community_centre: 'institutional', place_of_worship: 'institutional',
  police: 'institutional', fire_station: 'institutional', library: 'institutional', courthouse: 'institutional', prison: 'institutional',
  marketplace: 'retail',
});
const LEISURE_AREA_CLASS = Object.freeze({
  park: 'recreation', garden: 'recreation', stadium: 'recreation', pitch: 'recreation', sports_centre: 'recreation',
  playground: 'recreation', golf_course: 'recreation', recreation_ground: 'recreation', track: 'recreation',
});
const AREA_POI_SOURCES = ['shelters', 'landmarks', 'hospitals', 'facilities'];
/** Raw element has a closed, fully-present geometry (closed way or complete multipolygon relation). */
function completeArea(el) {
  if (el.type === 'way') return el.nodes.length >= 4 && el.nodes[0] === el.nodes[el.nodes.length - 1] && el.geometry.every(Boolean);
  if (el.type === 'relation') return (el.tags || {}).type === 'multipolygon' && completeness(el) === 1;
  return false;
}
/** landuse class + verbatim OSM tag for a raw element, or null (precedence: landuse, natural, amenity, leisure). */
function landuseClassOf(t) {
  if (t.landuse) return WATER_LANDUSE.has(t.landuse) ? null : [LANDUSE_CLASS[t.landuse] || 'other', `landuse=${t.landuse}`];
  if (t.natural && NATURAL_CLASS[t.natural]) return [NATURAL_CLASS[t.natural], `natural=${t.natural}`];
  if (t.amenity && AMENITY_AREA_CLASS[t.amenity]) return [AMENITY_AREA_CLASS[t.amenity], `amenity=${t.amenity}`];
  if (t.leisure && LEISURE_AREA_CLASS[t.leisure]) return [LEISURE_AREA_CLASS[t.leisure], `leisure=${t.leisure}`];
  return null;
}
function buildLanduse() {
  const rawLanduse = loadOverpass('landuse').elements;
  const seen = new Set(rawLanduse.map((e) => e.type + e.id));
  // amenity / leisure areas without landuse/natural tags (those are already in the landuse fetch)
  const extra = new Map();
  for (const ds of AREA_POI_SOURCES) {
    for (const el of loadOverpass(ds).elements) {
      const t = el.tags || {};
      const key = el.type + el.id;
      if (seen.has(key) || extra.has(key) || t.landuse || (t.natural && NATURAL_CLASS[t.natural])) continue;
      if (!(AMENITY_AREA_CLASS[t.amenity] || LEISURE_AREA_CLASS[t.leisure]) || !completeArea(el)) continue;
      extra.set(key, el);
    }
  }
  const raw = [...rawLanduse, ...[...extra.values()].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id))];
  const clip = clipBoxOf('landuse');
  const feats = [];
  const classes = {};
  const fromPoiAreas = {};
  for (const el of raw) {
    const t = el.tags || {};
    if (el.type === 'relation' && t.type && !['multipolygon'].includes(t.type)) continue;
    const co = landuseClassOf(t);
    if (!co) continue;
    const [cls, osm] = co;
    const { polygons } = elementPolygons(el, clip, SIM, 1.5);
    if (extra.has(el.type + el.id) && polygons.length) fromPoiAreas[osm] = (fromPoiAreas[osm] || 0) + 1;
    const id0 = `${el.type[0]}${el.id}`;
    polygons.forEach((p, k) => {
      const areaM2 = polygonsAreaM2([p]);
      if (areaM2 < 1) return;
      const id = polygons.length === 1 ? id0 : `${id0}:${k}`;
      feats.push(feature(id, { type: 'Polygon', coordinates: p }, { osmId: id0, class: cls, osm, name: t.name || null, areaM2: Math.round(areaM2) }));
      classes[cls] = (classes[cls] || 0) + 1;
    });
  }
  writeFeatureCollection(out('landuse.geojson'), feats, { name: 'landuse' });
  const poiAreaCount = Object.values(fromPoiAreas).reduce((a, v) => a + v, 0);
  report.landuse = { features: feats.length, classes, fromAmenityLeisureAreas: fromPoiAreas };
  log(`landuse: ${feats.length} polygons ${JSON.stringify(classes)}; of which ${poiAreaCount} OSM amenity/leisure areas without landuse tag ${JSON.stringify(fromPoiAreas)}`);
  const fi = fetchInfo(manifest, 'landuse');
  parts.landuse = {
    file: 'landuse.geojson', kind: 'geojson', classification: 'REAL',
    fieldClassification: { geometry: 'REAL', id: 'REAL', osmId: 'REAL', class: 'REAL', osm: 'REAL', name: 'REAL', areaM2: 'REAL-derived' },
    fieldNotes: { class: 'normalised from the OSM tag kept verbatim in "osm" (wood/scrub/heath → forest, beach/grass/recreation_ground/village_green → recreation, education/religious → institutional, harbour → industrial, meadow/orchard/farmyard/nursery/aquaculture → farmland, grassland/sand/construction/… → other; amenity=school|college|university|kindergarten|hospital|townhall|community_centre|place_of_worship|police|fire_station|library|courthouse|prison → institutional, amenity=marketplace → retail, leisure=park|garden|stadium|pitch|sports_centre|playground|golf_course|recreation_ground|track → recreation)', areaM2: 'planar area of the clipped REAL polygon' },
    source: OSM_SOURCE, license: OSM_LICENSE, fetchedAt: latestFetch(manifest, ['landuse', ...AREA_POI_SOURCES]), osmBase: fi.osmBase, featureCount: feats.length, bbox: bboxArray(SIM),
    notes: `OSM landuse=* and natural=wood|scrub|grassland|sand|beach|heath polygons (ways + multipolygon relations), plus ${poiAreaCount} area-mapped amenity/leisure grounds that carry no landuse tag (schools, colleges, hospital campuses, places of worship, parks, stadiums… taken from the shelters/landmarks/hospitals/facilities fetches; closed ways / complete multipolygons only), clipped to regions.sim, Douglas–Peucker 1.5 m; landuse=reservoir/basin excluded (they are water bodies).`,
  };
  return feats;
}

// ------------------------------------------------------------------------------------------- urban extent
const BUILT_LANDUSE = new Set(['landuse=residential', 'landuse=commercial', 'landuse=retail', 'landuse=industrial', 'landuse=institutional', 'landuse=education', 'landuse=religious', 'landuse=garages']);
const PLACE_RANK = { city: 0, town: 1, suburb: 2, quarter: 3, village: 4, neighbourhood: 5, hamlet: 6, locality: 7 };
/** Urban-extent model constants (ESTIMATED; documented in the metadata `method`). */
const URBAN = Object.freeze({
  buildingCoverage: 0.10, // ≥ 10 % footprint coverage in a 3×3-cell (120 m) window
  streetKmPerKm2: 10, // ≥ 10 km of residential street per km² in a 5×5-cell (200 m) window
  streetClasses: new Set(['residential', 'living_street']),
  closingCells: 2, // 80 m closing
  holeMaxKm2: 0.25,
  blobMinKm2: 0.1,
  simplifyM: 10,
});
/** (2r+1)² moving-window sum (separable, zero outside the grid). */
function boxSum(g, field, r) {
  const { cols, rows } = g;
  const tmp = new Float32Array(field.length);
  const outF = new Float32Array(field.length);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let s = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(cols - 1, x + r); k++) s += field[y * cols + k];
      tmp[y * cols + x] = s;
    }
  }
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      let s = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(rows - 1, y + r); k++) s += tmp[k * cols + x];
      outF[y * cols + x] = s;
    }
  }
  return outF;
}
function buildUrbanExtent(landuseFeats) {
  const g = dem.grid;
  const cellArea = g.dLon * kx((g.north + g.south) / 2) * g.dLat * KY;
  const mask = new Uint8Array(g.size);
  let fromLanduse = 0;
  for (const f of landuseFeats) if (BUILT_LANDUSE.has(f.properties.osm)) fromLanduse += rasterizeRings(g, f.geometry.coordinates, mask, 1);
  // building footprint coverage per cell (centroid assignment)
  const cover = new Float32Array(g.size);
  const bRaw = loadOverpass('buildings').elements;
  let nb = 0;
  for (const b of bRaw) {
    if (b.type !== 'way' || !b.geometry) continue;
    const ring = b.geometry.filter(Boolean).map((p) => [p.lon, p.lat]);
    if (ring.length < 4) continue;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < ring.length - 1; i++) { cx += ring[i][0]; cy += ring[i][1]; }
    cx /= ring.length - 1;
    cy /= ring.length - 1;
    const i = cellIndex(g, cx, cy);
    if (i < 0) continue;
    cover[i] += ringAreaM2(ring);
    nb++;
  }
  let fromBuildings = 0;
  const cover3 = boxSum(g, cover, 1);
  for (let i = 0; i < g.size; i++) {
    if (cover3[i] >= URBAN.buildingCoverage * 9 * cellArea) {
      if (!mask[i]) fromBuildings++;
      mask[i] = 1;
    }
  }
  // residential street density (OSM highway=residential|living_street; fetched for regions.core only)
  const streetLen = new Float32Array(g.size);
  for (const w of loadOverpass('roads_core').elements) {
    if (w.type !== 'way' || !w.tags || !URBAN.streetClasses.has(w.tags.highway)) continue;
    const pts = w.geometry.filter(Boolean);
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      const len = haversineM(a.lon, a.lat, b.lon, b.lat);
      const n = Math.max(1, Math.ceil(len / 10));
      for (let s = 0; s < n; s++) {
        const t = (s + 0.5) / n;
        const i = cellIndex(g, a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t);
        if (i >= 0) streetLen[i] += len / n;
      }
    }
  }
  const street5 = boxSum(g, streetLen, 2);
  const streetMinM = URBAN.streetKmPerKm2 * (25 * cellArea / 1e6) * 1000;
  let fromStreets = 0;
  for (let i = 0; i < g.size; i++) {
    if (street5[i] >= streetMinM) {
      if (!mask[i]) fromStreets++;
      mask[i] = 1;
    }
  }
  // closing (dilate then erode) with an 80 m square
  const m = erode(g, dilate(g, mask, URBAN.closingCells), URBAN.closingCells);
  // fill holes < 0.25 km² (background components not touching the border)
  const inv = new Uint8Array(g.size);
  for (let i = 0; i < g.size; i++) inv[i] = m[i] ? 0 : 1;
  const bg = components(g, inv, 4);
  const touches = new Uint8Array(bg.sizes.length);
  for (let c = 0; c < g.cols; c++) { const a = bg.labels[c]; const b = bg.labels[(g.rows - 1) * g.cols + c]; if (a >= 0) touches[a] = 1; if (b >= 0) touches[b] = 1; }
  for (let r = 0; r < g.rows; r++) { const a = bg.labels[r * g.cols]; const b = bg.labels[r * g.cols + g.cols - 1]; if (a >= 0) touches[a] = 1; if (b >= 0) touches[b] = 1; }
  const holeMax = (URBAN.holeMaxKm2 * 1e6) / cellArea;
  for (let i = 0; i < g.size; i++) { const l = bg.labels[i]; if (l >= 0 && !touches[l] && bg.sizes[l] < holeMax) m[i] = 1; }
  // drop blobs < 0.1 km²
  const fg = components(g, m, 8);
  const blobMin = (URBAN.blobMinKm2 * 1e6) / cellArea;
  for (let i = 0; i < g.size; i++) { const l = fg.labels[i]; if (l >= 0 && fg.sizes[l] < blobMin) m[i] = 0; }
  // contour (d3: sample (i,j) at pixel (i+0.5, j+0.5) → lon = west + x·dLon, lat = north − y·dLat)
  const values = new Float64Array(g.size);
  for (let i = 0; i < g.size; i++) values[i] = m[i];
  const [mp] = d3contours().size([g.cols, g.rows]).thresholds([0.5])(values);
  const places = loadOverpass('places').elements.filter((e) => e.type === 'node' && e.tags && e.tags.name && PLACE_RANK[e.tags.place] !== undefined);
  const feats = [];
  let k = 0;
  for (const poly of mp.coordinates) {
    const rings = poly.map((ring) => simplifyDP(ring.map(([x, y]) => [g.west + x * g.dLon, g.north - y * g.dLat]), URBAN.simplifyM));
    const okRings = rings.filter((r) => r.length >= 4);
    if (!okRings.length) continue;
    const outer = ringSignedArea(okRings[0]) < 0 ? okRings[0].slice().reverse() : okRings[0];
    const holes = okRings.slice(1).map((h) => (ringSignedArea(h) > 0 ? h.slice().reverse() : h));
    const coords = [outer, ...holes];
    const areaM2 = polygonsAreaM2([coords]);
    if (areaM2 < URBAN.blobMinKm2 * 1e6) continue;
    const geom = { type: 'Polygon', coordinates: coords };
    const inside = places.filter((p) => pointInGeometry(p.lon, p.lat, geom)).sort((a, b) => (PLACE_RANK[a.tags.place] - PLACE_RANK[b.tags.place]) || a.tags.name.localeCompare(b.tags.name));
    feats.push({ areaM2, geom, inside });
  }
  feats.sort((a, b) => b.areaM2 - a.areaM2);
  const outFeats = feats.map((f) => {
    const id = `urban-${k++}`;
    const top = f.inside[0];
    return feature(id, f.geom, {
      name: top ? `${top.tags.name} built-up area` : 'Built-up area',
      places: f.inside.slice(0, 12).map((p) => p.tags.name),
      areaKm2: roundN(f.areaM2 / 1e6, 3),
      classification: 'ESTIMATED',
    });
  });
  writeFeatureCollection(out('urbanExtent.geojson'), outFeats, { name: 'urbanExtent' });
  const totalKm2 = outFeats.reduce((a, f) => a + f.properties.areaKm2, 0);
  report.urbanExtent = { features: outFeats.length, totalKm2: roundN(totalKm2, 2), cellsFromLanduse: fromLanduse, extraCellsFromBuildings: fromBuildings, extraCellsFromStreets: fromStreets, buildingsUsed: nb, largest: outFeats.slice(0, 5).map((f) => `${f.properties.name} ${f.properties.areaKm2} km²`) };
  log(`urbanExtent: ${outFeats.length} polygons, ${totalKm2.toFixed(1)} km² (landuse cells ${fromLanduse}, +building cells ${fromBuildings} from ${nb} footprints, +street cells ${fromStreets}); largest: ${report.urbanExtent.largest.slice(0, 3).join(' | ')}`);
  parts.urbanExtent = {
    file: 'urbanExtent.geojson', kind: 'geojson', classification: 'ESTIMATED',
    fieldClassification: { geometry: 'ESTIMATED', id: 'ESTIMATED', name: 'ESTIMATED', places: 'REAL', areaKm2: 'ESTIMATED', classification: 'ESTIMATED' },
    fieldNotes: { geometry: 'derived on the 40 m canonical grid from OSM built-up landuse polygons, OSM building-footprint density and OSM residential-street density (see method)', name: 'highest-rank OSM place node (city > town > suburb > village …) inside the polygon', places: 'names of OSM place nodes inside (REAL)' },
    method: `mask = cells inside OSM landuse residential|commercial|retail|industrial|institutional|education|religious|garages ∪ cells whose 3×3 (120 m) neighbourhood has ≥ ${URBAN.buildingCoverage * 100} % OSM building-footprint coverage ∪ cells whose 5×5 (200 m) neighbourhood has ≥ ${URBAN.streetKmPerKm2} km/km² of OSM highway=residential|living_street; morphological closing ${URBAN.closingCells * 40} m; holes < ${URBAN.holeMaxKm2} km² filled; blobs < ${URBAN.blobMinKm2} km² dropped; d3-contour at 0.5; Douglas–Peucker ${URBAN.simplifyM} m.`,
    source: `${OSM_SOURCE} (landuse, buildings, residential streets, place nodes) — derived`, license: OSM_LICENSE,
    fetchedAt: latestFetch(manifest, ['landuse', 'buildings', 'places', 'roads_core']), featureCount: outFeats.length, bbox: bboxArray(SIM),
    notes: 'ESTIMATED built-up extent (OSM has no urban-area polygons here). Building footprints and residential streets were fetched only for regions.core (+ buildingsExtra for footprints), so outside them the extent relies on OSM landuse alone and is likely UNDER-estimated there.',
  };
  return outFeats;
}

// ------------------------------------------------------------------------------------------- main
const t0 = Date.now();
buildCoastAndSea();
buildWaterBodies();
buildWaterways();
buildBoundaries();
const landuse = buildLanduse();
buildUrbanExtent(landuse);
const partFile = writePart('build-geography', { datasets: parts, report });
log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s; fragment → ${path.relative(process.cwd(), partFile)}`);
