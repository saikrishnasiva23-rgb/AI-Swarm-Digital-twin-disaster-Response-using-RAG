#!/usr/bin/env node
/**
 * DATA-BUILD-GEO — surface mask + land cover rasters on the canonical grid (ARCHITECTURE 5.7):
 *   public/geographic_data/terrain/surface_mask.bin   uint8: 0 land, 1 sea, 2 inland water
 *   public/geographic_data/terrain/landcover.bin      uint8: legend below, 0 where unmapped
 *   data-raw/parts/build-rasters.json                 demBlocks.surface / demBlocks.landcover (merged into
 *                                                     terrain/dem.json by finalize-data.mjs — never edited here)
 *
 * Inputs: terrain/dem.json (grid authority; row 0 = north, idx = row*cols + col) + the baked GEO layers
 * sea.geojson, waterBodies.geojson, waterways.geojson, landuse.geojson (run build-geography.mjs first).
 * Rule: a cell takes a polygon's value iff its CENTRE lies inside (scanline, even-odd).
 *
 * surface_mask: 2 = inside an open-water polygon (every waterBodies kind except wetland) or within 30 m of a
 * waterway=river / 20 m of a waterway=canal centre line (keeps narrow rivers/canals continuous on the 40 m grid);
 * then 1 = inside the sea polygon (overrides). Everything else 0 (land; wetlands are land cover 7, not open water).
 *
 * landcover (REAL OSM landuse/natural, 0 where unmapped): polygons are painted largest-first so smaller, more
 * specific polygons (a school inside a residential area) win; sea cells are reset to 0.
 *   1 residential   ← landuse=residential|garages
 *   2 commercial/industrial ← landuse=commercial|retail|industrial|harbour|port|railway, amenity=marketplace
 *   3 institutional/public  ← landuse=institutional|education|religious|military|cemetery|churchyard,
 *                             amenity=school|college|university|kindergarten|hospital|townhall|community_centre|
 *                             place_of_worship|police|fire_station|library|courthouse|prison (areas without landuse tag)
 *   4 farmland      ← landuse=farmland|farmyard|orchard|meadow|plant_nursery|nursery|greenhouse_horticulture|aquaculture|vineyard|allotments
 *   5 forest/scrub  ← landuse=forest, natural=wood|scrub|heath|grassland
 *   6 recreation/beach/sand ← landuse=grass|recreation_ground|village_green|flowerbed, natural=beach|sand,
 *                             leisure=park|garden|stadium|pitch|sports_centre|playground|golf_course|recreation_ground|track
 *   7 wetland       ← natural=wetland (waterBodies kind=wetland)
 *   0 unmapped/open ← everything else (construction, greenfield, brownfield, landfill, quarry, …)
 */
import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, loadDem, readJSON, writePart, roundN, logger } from './lib/geo-io.mjs';
import { rasterizeRings, rasterizeLineBuffer, histogram } from './lib/geo-grid.mjs';
import { kx, KY, polygonAreaM2 } from './lib/geo-geom.mjs';

const log = logger('build-rasters');
const dem = loadDem();
const g = dem.grid;
const need = (f) => {
  const p = path.join(OUT_DIR, f);
  if (!fs.existsSync(p)) throw new Error(`${f} missing — run scripts/build-geography.mjs first`);
  return readJSON(p);
};
const polysOf = (geom) => (geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : []);
const cellAreaKm2 = (g.dLon * kx((g.north + g.south) / 2) * g.dLat * KY) / 1e6;

const SURFACE_LEGEND = { 0: 'land', 1: 'sea', 2: 'inland water' };
const LANDCOVER_LEGEND = { 0: 'unmapped/open', 1: 'residential', 2: 'commercial/industrial', 3: 'institutional/public', 4: 'farmland', 5: 'forest/scrub', 6: 'recreation/beach/sand', 7: 'wetland' };
const LANDCOVER_OF = {
  'landuse=residential': 1, 'landuse=garages': 1,
  'landuse=commercial': 2, 'landuse=retail': 2, 'landuse=industrial': 2, 'landuse=harbour': 2, 'landuse=port': 2, 'landuse=railway': 2,
  'landuse=institutional': 3, 'landuse=education': 3, 'landuse=religious': 3, 'landuse=military': 3, 'landuse=cemetery': 3, 'landuse=churchyard': 3,
  'landuse=farmland': 4, 'landuse=farmyard': 4, 'landuse=orchard': 4, 'landuse=meadow': 4, 'landuse=plant_nursery': 4, 'landuse=nursery': 4,
  'landuse=greenhouse_horticulture': 4, 'landuse=aquaculture': 4, 'landuse=vineyard': 4, 'landuse=allotments': 4,
  'landuse=forest': 5, 'natural=wood': 5, 'natural=scrub': 5, 'natural=heath': 5, 'natural=grassland': 5,
  'landuse=grass': 6, 'landuse=recreation_ground': 6, 'landuse=village_green': 6, 'landuse=flowerbed': 6, 'natural=beach': 6, 'natural=sand': 6,
  // area-mapped amenity / leisure grounds without a landuse tag (landuse.geojson, see build-geography.mjs)
  'amenity=school': 3, 'amenity=college': 3, 'amenity=university': 3, 'amenity=kindergarten': 3, 'amenity=hospital': 3,
  'amenity=townhall': 3, 'amenity=community_centre': 3, 'amenity=place_of_worship': 3, 'amenity=police': 3, 'amenity=fire_station': 3,
  'amenity=library': 3, 'amenity=courthouse': 3, 'amenity=prison': 3, 'amenity=marketplace': 2,
  'leisure=park': 6, 'leisure=garden': 6, 'leisure=stadium': 6, 'leisure=pitch': 6, 'leisure=sports_centre': 6, 'leisure=playground': 6,
  'leisure=golf_course': 6, 'leisure=recreation_ground': 6, 'leisure=track': 6,
};
const RIVER_BUFFER_M = 30;
const CANAL_BUFFER_M = 20;

// ------------------------------------------------------------------------------------------- surface mask
const sea = need('sea.geojson');
const water = need('waterBodies.geojson');
const waterways = need('waterways.geojson');
const landuse = need('landuse.geojson');
const surface = new Uint8Array(g.size);
let openWaterPolys = 0;
for (const f of water.features) {
  if (f.properties.kind === 'wetland') continue;
  for (const p of polysOf(f.geometry)) { rasterizeRings(g, p, surface, 2); openWaterPolys++; }
}
const cellsFromPolys = surface.reduce((a, v) => a + (v === 2 ? 1 : 0), 0);
let lines = 0;
for (const f of waterways.features) {
  const k = f.properties.kind;
  if (k !== 'river' && k !== 'canal') continue;
  rasterizeLineBuffer(g, f.geometry.coordinates, k === 'river' ? RIVER_BUFFER_M : CANAL_BUFFER_M, surface, 2);
  lines++;
}
const inlandCells = surface.reduce((a, v) => a + (v === 2 ? 1 : 0), 0);
for (const f of sea.features) for (const p of polysOf(f.geometry)) rasterizeRings(g, p, surface, 1);
const sh = histogram(surface);
const seaFraction = (sh[1] || 0) / g.size;
// agreement with the DEM (offshore = negative bathymetry, land > 0)
let seaButHigh = 0;
let landButDeep = 0;
let demSea = 0;
let bothSea = 0;
for (let i = 0; i < g.size; i++) {
  const z = dem.elev[i];
  if (z < 0) demSea++;
  if (surface[i] === 1 && z < 0) bothSea++;
  if (surface[i] === 1 && z > 2) seaButHigh++;
  if (surface[i] === 0 && z < -2) landButDeep++;
}
fs.writeFileSync(path.join(OUT_DIR, 'terrain', 'surface_mask.bin'), Buffer.from(surface.buffer, surface.byteOffset, surface.byteLength));
log(`surface_mask: land ${sh[0] || 0}, sea ${sh[1] || 0} (${(seaFraction * 100).toFixed(2)} %), inland water ${sh[2] || 0} (polygons ${openWaterPolys} → ${cellsFromPolys} cells, +${inlandCells - cellsFromPolys} from ${lines} river/canal lines)`);
log(`  DEM agreement: ${bothSea}/${demSea} DEM<0 cells are sea (${(100 * bothSea / Math.max(1, demSea)).toFixed(1)} %); sea cells with DEM > 2 m: ${seaButHigh}; land cells with DEM < -2 m: ${landButDeep}`);

// ------------------------------------------------------------------------------------------- land cover
const items = [];
for (const f of landuse.features) {
  const code = LANDCOVER_OF[f.properties.osm] || 0;
  if (!code) continue;
  for (const p of polysOf(f.geometry)) items.push({ p, code, a: polygonAreaM2(p) });
}
for (const f of water.features) {
  if (f.properties.kind !== 'wetland') continue;
  for (const p of polysOf(f.geometry)) items.push({ p, code: 7, a: polygonAreaM2(p) });
}
items.sort((x, y) => y.a - x.a);
const landcover = new Uint8Array(g.size);
for (const it of items) rasterizeRings(g, it.p, landcover, it.code);
let seaReset = 0;
for (let i = 0; i < g.size; i++) if (surface[i] === 1 && landcover[i]) { landcover[i] = 0; seaReset++; }
const lh = histogram(landcover);
fs.writeFileSync(path.join(OUT_DIR, 'terrain', 'landcover.bin'), Buffer.from(landcover.buffer, landcover.byteOffset, landcover.byteLength));
const lcStats = {};
for (const [k, label] of Object.entries(LANDCOVER_LEGEND)) lcStats[label] = { cells: lh[k] || 0, km2: roundN((lh[k] || 0) * cellAreaKm2, 2) };
log(`landcover: ${items.length} polygons painted largest-first; ${seaReset} sea cells reset to 0`);
log(`  histogram: ${Object.entries(LANDCOVER_LEGEND).map(([k, l]) => `${k} ${l}: ${lh[k] || 0}`).join(' | ')}`);

// point checks on the rasters (logged, also asserted in tests/data/geo.test.js)
const at = (arr, lon, lat) => {
  const c = Math.floor((lon - g.west) / g.dLon);
  const r = Math.floor((g.north - lat) / g.dLat);
  return arr[r * g.cols + c];
};
const checks = { 'sea 79.90E 11.93N': at(surface, 79.90, 11.93), 'JIPMER': at(surface, 79.8009, 11.9512), 'study centre': at(surface, 79.8083, 11.9416), 'inland 79.63E 11.92N': at(surface, 79.63, 11.92), 'Ousteri lake 79.75E 11.957N': at(surface, 79.75, 11.957) };
log(`  point checks (surface codes): ${JSON.stringify(checks)}`);
if (checks['sea 79.90E 11.93N'] !== 1 || checks.JIPMER === 1 || checks['study centre'] === 1 || checks['inland 79.63E 11.92N'] === 1) throw new Error('surface mask point checks failed');

const surfaceStats = { histogram: { land: sh[0] || 0, sea: sh[1] || 0, inlandWater: sh[2] || 0 }, seaFraction: roundN(seaFraction, 4), seaKm2: roundN((sh[1] || 0) * cellAreaKm2, 2), inlandWaterKm2: roundN((sh[2] || 0) * cellAreaKm2, 2), demAgreement: { demNegativeCells: demSea, ofWhichSea: bothSea, seaCellsAbove2m: seaButHigh, landCellsBelowMinus2m: landButDeep }, pointChecks: checks };
const partFile = writePart('build-rasters', {
  datasets: {},
  demBlocks: {
    surface: {
      file: 'terrain/surface_mask.bin', encoding: 'uint8', legend: SURFACE_LEGEND, classification: 'REAL',
      source: 'OpenStreetMap (coastline → sea polygon; water polygons; river/canal centre lines) rasterised on the canonical grid',
      method: `cell-centre-in-polygon (scanline). 2 = open-water polygons (all waterBodies kinds except wetland) ∪ cells within ${RIVER_BUFFER_M} m of waterway=river / ${CANAL_BUFFER_M} m of waterway=canal lines; 1 = inside sea.geojson (overrides); 0 = land.`,
      stats: surfaceStats,
    },
    landcover: {
      file: 'terrain/landcover.bin', encoding: 'uint8', legend: LANDCOVER_LEGEND, classification: 'REAL (OSM landuse/natural) – 0 where unmapped',
      source: 'OpenStreetMap landuse/natural polygons (landuse.geojson) + natural=wetland (waterBodies.geojson)',
      method: 'cell-centre-in-polygon (scanline), polygons painted largest-first so smaller/more specific ones win; sea cells reset to 0. Mapping: ' + Object.entries(LANDCOVER_OF).map(([t, c]) => `${t}→${c}`).join(', ') + ', natural=wetland→7; others 0.',
      stats: lcStats,
    },
  },
});
log(`fragment → ${path.relative(process.cwd(), partFile)}`);
