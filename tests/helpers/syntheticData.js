/**
 * Test helper (FOUNDATION): a tiny, internally consistent SYNTHETIC data package in the exact file layout of
 * ARCHITECTURE section 5, generated in memory, for fast unit tests of the headless core (DataManager,
 * ElevationModel, BuildingStore, GeoIndex, createCoreContext) without the real baked data.
 *
 * It is a TEST FIXTURE ONLY: every manifest entry says `source: 'SYNTHETIC TEST FIXTURE'`, it is never
 * written to `public/`, and nothing in the application may use it. Real-data behaviour is tested separately
 * against `public/geographic_data` (skipped while the pipeline has not produced it).
 *
 * Geography of the fixture (a 6 km x 5.5 km box around lon 79.81 / lat 11.945, 200 m cells):
 *   - terrain: a plane rising westwards from the coast, sea (surface 1) in the eastern 20 %, a small
 *     inland-water block (surface 2), landcover 1 north / 4 south, population raster = 0.5 persons per
 *     land cell
 *   - roads: a 5 x 5 lattice of LineStrings (`w{n}:0`), properties per section 5.1 (subset)
 *   - hospitals (3), shelters (4), facilities (2), landmarks (2) as Point features
 *   - buildings: 4 chunks of 20 square footprints each (chunkDeg 0.01) with section 5.4 properties
 *
 * `createSyntheticPackage()` returns `{ files, grid, bbox, counts, hospitalsAt }` where `files` maps
 * `'/geographic_data/...'` pathnames to JSON objects / Uint8Arrays ready for `createMemoryFetch(files)`.
 */
import { Grid } from '../../src/geo/Grid.js';
import { mulberry32 } from '../../src/core/rng.js';
import { polygonAreaM2 } from '../../src/geo/geom.js';

const BASE = '/geographic_data/';

/**
 * @param {Float32Array|Uint8Array} typed
 * @returns {Uint8Array} the little-endian bytes (copy)
 */
function bytesOf(typed) {
  return new Uint8Array(typed.buffer.slice(typed.byteOffset, typed.byteOffset + typed.byteLength));
}

/**
 * Generate the synthetic package.
 * @param {{cellMeters?:number, seed?:number}} [opts]
 * @returns {{files:Object<string,*>, grid:Grid, bbox:{west:number,south:number,east:number,north:number},
 *   counts:Record<string,number>, hospitalsAt:Array<{id:string,lon:number,lat:number}>}}
 */
export function createSyntheticPackage({ cellMeters = 200, seed = 7 } = {}) {
  const bbox = { west: 79.78, south: 11.92, east: 79.84, north: 11.97 };
  const grid = Grid.fromBBox(bbox, cellMeters);
  const { cols, rows, size } = grid;
  const rnd = mulberry32(seed);

  // ---- terrain -------------------------------------------------------------------------------
  const seaStart = Math.floor(cols * 0.8);
  const elev = new Float32Array(size);
  const surface = new Uint8Array(size);
  const landcover = new Uint8Array(size);
  const population = new Float32Array(size);
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c >= seaStart) {
        elev[i] = -2 - 0.8 * (c - seaStart);
        surface[i] = 1;
      } else {
        elev[i] = 1 + 0.5 * (seaStart - 1 - c) + 0.1 * Math.sin(r * 0.7);
        surface[i] = 0;
        landcover[i] = r < rows / 2 ? 1 : 4;
        population[i] = 0.5;
      }
      if (r >= 3 && r < 6 && c >= 4 && c < 8) { // a small lake
        surface[i] = 2;
        elev[i] = Math.min(elev[i], 0.5);
      }
      if (elev[i] < min) min = elev[i];
      if (elev[i] > max) max = elev[i];
      sum += elev[i];
    }
  }
  const files = {};
  files[`${BASE}terrain/dem.bin`] = bytesOf(elev);
  files[`${BASE}terrain/surface_mask.bin`] = surface;
  files[`${BASE}terrain/landcover.bin`] = landcover;
  files[`${BASE}terrain/population_density.bin`] = bytesOf(population);
  files[`${BASE}terrain/dem.json`] = {
    bbox,
    cols,
    rows,
    cellMeters,
    dLon: grid.dLon,
    dLat: grid.dLat,
    rowOrder: 'north-to-south',
    elevation: {
      file: 'terrain/dem.bin', encoding: 'float32-le', unit: 'm', noData: -9999, classification: 'REAL',
      source: 'SYNTHETIC TEST FIXTURE', stats: { min, max, mean: sum / size },
      accuracyNote: 'synthetic plane, not real terrain',
    },
    surface: { file: 'terrain/surface_mask.bin', encoding: 'uint8', legend: { 0: 'land', 1: 'sea', 2: 'inland water' }, classification: 'REAL' },
    landcover: { file: 'terrain/landcover.bin', encoding: 'uint8', legend: { 0: 'unmapped/open' }, classification: 'REAL (synthetic) - 0 where unmapped' },
    population: { file: 'terrain/population_density.bin', encoding: 'float32-le', unit: 'persons per cell', classification: 'ESTIMATED', method: 'synthetic constant', total: 0 },
  };

  // ---- roads: 5x5 lattice ----------------------------------------------------------------------
  const lon = (t) => bbox.west + 0.005 + t * (bbox.east - bbox.west - 0.01);
  const lat = (t) => bbox.south + 0.005 + t * (bbox.north - bbox.south - 0.01);
  const roadFeatures = [];
  let wayId = 100;
  for (let k = 0; k < 5; k++) {
    const t = k / 4;
    const tiers = [3, 4, 2, 4, 3][k];
    roadFeatures.push(roadFeature(wayId++, [[lon(0), lat(t)], [lon(0.5), lat(t) + 0.0004], [lon(1), lat(t)]], tiers, `EW${k}`));
    roadFeatures.push(roadFeature(wayId++, [[lon(t), lat(0)], [lon(t) + 0.0004, lat(0.5)], [lon(t), lat(1)]], tiers, `NS${k}`));
  }
  files[`${BASE}roads.geojson`] = { type: 'FeatureCollection', features: roadFeatures };

  // ---- point datasets --------------------------------------------------------------------------
  const pts = (prefix, defs, extra) => ({
    type: 'FeatureCollection',
    features: defs.map((d, i) => ({
      type: 'Feature',
      id: `${prefix}${i + 1}`,
      properties: { id: `${prefix}${i + 1}`, name: d.name, ...extra(d, i) },
      geometry: { type: 'Point', coordinates: [d.lon, d.lat] },
    })),
  });
  const hospitalsAt = [
    { id: 'n1', name: 'Test Hospital North', lon: 79.800, lat: 11.960 },
    { id: 'n2', name: 'Test Hospital Centre', lon: 79.808, lat: 11.945 },
    { id: 'n3', name: 'Test Clinic South', lon: 79.815, lat: 11.928 },
  ];
  files[`${BASE}hospitals.geojson`] = pts('n', hospitalsAt, (d, i) => ({
    tier: ['major', 'secondary', 'clinic'][i], curatedKey: i === 0 ? 'jipmer' : null, shortName: d.name, osmId: d.id,
  }));
  files[`${BASE}shelters.geojson`] = pts('s', [
    { name: 'School A', lon: 79.795, lat: 11.955 }, { name: 'School B', lon: 79.805, lat: 11.935 },
    { name: 'Hall C', lon: 79.812, lat: 11.950 }, { name: 'Temple D', lon: 79.790, lat: 11.930 },
  ], (d, i) => ({ kind: ['school', 'school', 'community_centre', 'place_of_worship'][i], capacityEst: 100 * (i + 1) }));
  files[`${BASE}facilities.geojson`] = pts('f', [
    { name: 'Fire Station', lon: 79.801, lat: 11.948 }, { name: 'Police Station', lon: 79.811, lat: 11.940 },
  ], (d, i) => ({ kind: ['fire_station', 'police'][i] }));
  files[`${BASE}landmarks.geojson`] = pts('l', [
    { name: 'Test Monument', lon: 79.806, lat: 11.952 }, { name: 'Test Beach', lon: 79.830, lat: 11.945 },
  ], (d, i) => ({ kind: ['monument', 'beach'][i], wikidata: null, wikipedia: null }));

  // ---- buildings: 4 chunks x 20 --------------------------------------------------------------
  const types = ['residential', 'commercial', 'public', 'healthcare', 'other'];
  const chunkTiles = [[79.80, 11.94], [79.81, 11.94], [79.80, 11.95], [79.81, 11.95]];
  const chunks = [];
  let bn = 1000;
  let total = 0;
  for (const [w, s] of chunkTiles) {
    const feats = [];
    for (let k = 0; k < 20; k++) {
      const cx = w + 0.0005 + rnd() * 0.009;
      const cy = s + 0.0005 + rnd() * 0.009;
      const half = 0.00006 + rnd() * 0.00004; // ~6-11 m half side
      const ring = [[cx - half, cy - half], [cx + half, cy - half], [cx + half, cy + half], [cx - half, cy + half], [cx - half, cy - half]];
      const id = `w${bn++}`;
      const tagged = k % 5 === 0;
      feats.push({
        type: 'Feature',
        id,
        properties: {
          id,
          type: types[k % types.length],
          typeSource: k % 3 === 0 ? 'inferred' : 'osm:building',
          osmBuilding: k % 2 ? 'yes' : 'house',
          name: k % 7 === 0 ? `Named Building ${id}` : null,
          levels: tagged ? 3 : null,
          height: tagged ? 9.6 : 3.2 + k * 0.3,
          heightSource: tagged ? 'osm:levels' : 'estimated',
          areaM2: Math.round(polygonAreaM2(ring) * 10) / 10,
          centroid: [cx, cy],
          orientationDeg: (k * 17) % 180,
          popEst: k % 4 === 0 ? 0 : 4 + k,
          facilityId: k === 3 ? 'n2' : null,
        },
        geometry: { type: 'Polygon', coordinates: [ring] },
      });
    }
    const id = `${Math.round((w - 79) * 100)}_${Math.round((s - 11) * 100)}`;
    const file = `buildings/c_${id}.geojson`;
    files[`${BASE}${file}`] = { type: 'FeatureCollection', features: feats };
    chunks.push({ id, file, bbox: [w, s, w + 0.01, s + 0.01], count: feats.length });
    total += feats.length;
  }
  files[`${BASE}buildings/index.json`] = { chunkDeg: 0.01, total, chunks, heightModel: { note: 'synthetic' }, stats: {} };

  // ---- manifest ---------------------------------------------------------------------------------
  const entry = (file, kind, classification, count, extra = {}) => ({
    file, kind, classification, source: 'SYNTHETIC TEST FIXTURE', license: 'n/a (test)', fetchedAt: '2026-01-01T00:00:00Z',
    featureCount: count, bbox: [bbox.west, bbox.south, bbox.east, bbox.north], notes: 'synthetic', ...extra,
  });
  files[`${BASE}manifest.json`] = {
    version: 1,
    generatedAt: '2026-01-01T00:00:00Z',
    region: {},
    datasets: {
      roads: entry('roads.geojson', 'geojson', 'REAL', roadFeatures.length),
      hospitals: entry('hospitals.geojson', 'geojson', 'REAL', 3, { fieldClassification: { capacity: 'CONFIGURED' } }),
      shelters: entry('shelters.geojson', 'geojson', 'REAL', 4, { fieldClassification: { capacityEst: 'ESTIMATED' } }),
      facilities: entry('facilities.geojson', 'geojson', 'REAL', 2),
      landmarks: entry('landmarks.geojson', 'geojson', 'REAL', 2),
      buildings: entry('buildings/index.json', 'chunked-geojson', 'REAL', total, { fieldClassification: { height: 'ESTIMATED', popEst: 'ESTIMATED' } }),
      dem: entry('terrain/dem.json', 'json', 'REAL', null),
    },
  };

  return {
    files,
    grid,
    bbox,
    counts: { roads: roadFeatures.length, hospitals: 3, shelters: 4, facilities: 2, landmarks: 2, buildings: total, chunks: chunks.length },
    hospitalsAt,
  };
}

/**
 * @param {number} wayId
 * @param {number[][]} coords
 * @param {number} tier
 * @param {string} name
 * @returns {object} road Feature (section 5.1 subset)
 */
function roadFeature(wayId, coords, tier, name) {
  return {
    type: 'Feature',
    id: `w${wayId}:0`,
    properties: {
      id: `w${wayId}:0`, wayId, name, ref: null, highway: 'tertiary', roadClass: 'tertiary', tier, oneway: 0,
      bridge: false, tunnel: false, layer: 0, lanes: null, maxspeedKph: null, surface: null, speedKph: 35,
      lengthM: 0, fromNode: `n${wayId}a`, toNode: `n${wayId}b`, coastal: false, corridor: null,
    },
    geometry: { type: 'LineString', coordinates: coords },
  };
}
