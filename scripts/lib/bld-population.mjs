/**
 * DATA-BUILD-BUILDINGS — ESTIMATED population model (ARCHITECTURE 5.7). NOT census data, NOT a real-time count.
 *
 *   prior_i  = effArea_i × floors_i × OCCUPANCY[type_i]          (persons; floors = tagged levels, else
 *                                                                 max(1, round((height − 1 m) / storey height)) —
 *                                                                 exactly the estimated floors for model heights)
 *   effArea  = areaM2 up to 3 000 m², plus 0.3 × the part above (LARGE_FOOTPRINT): very large OSM "buildings" here
 *              are mostly compound/campus outlines, halls and atria (e.g. an 11 ha office=educational_institution
 *              polygon, "Faculty Quarters F1–F40" as one 1 ha polygon), so occupied floor area grows sub-linearly.
 *   k        = targetCoreTotal / Σ_{centroid in regions.core} prior_i
 *   popEst_i = k × prior_i, rounded to 0.1 person with the largest-remainder method over the core buildings so the
 *              core sum equals targetCoreTotal exactly (buildings outside the core use the same k, plain rounding).
 *   raster   = Σ popEst of buildings whose footprint CENTROID lies in each 40 m cell of the canonical grid
 *              (terrain/dem.json; row 0 = north) → terrain/population_density.bin, Float32 LE persons per cell.
 *
 * OCCUPANCY is a prior in persons per m² of gross floor area, averaged over 24 h (residents dominate; shops, offices,
 * schools, hospitals carry a smaller time-averaged presence; utility/agricultural sheds ≈ 0). Only the RATIOS matter
 * after scaling; the absolute values are chosen so k ≈ 1 would mean ≈ 22 m² of floor area per resident, a typical
 * figure for Indian urban housing. k > 1 means the OSM-mapped footprints carry people who live in buildings OSM has
 * not mapped yet (OSM building completeness is partial) — k is reported in index.json.stats.population.
 *
 * targetCoreTotal (public/simulation_config/population.json): 650 000 persons, rounded from the 2011 Census of
 * India figure commonly quoted for the Puducherry Urban Agglomeration (≈ 657 000: Puducherry + Ozhukarai
 * municipalities and adjoining census towns), which is approximately the built-up area inside regions.core.
 * This is an approximate, census-INFORMED ASSUMPTION (2011, not current; the core box also contains villages and a
 * strip of Tamil Nadu); edit population.json and re-run `node scripts/build-population.mjs` to change it.
 */
import fs from 'node:fs';
import { POPULATION_CONFIG_FILE, POPULATION_RASTER_FILE, readJSONIfExists, writeJSON, writeFileAtomic, roundN } from './bld-io.mjs';
import { HEIGHT_MODEL } from './bld-height.mjs';

/** sub-linear occupied area for very large footprints: effArea = min(A, t) + f × max(0, A − t) */
export const LARGE_FOOTPRINT = Object.freeze({ thresholdM2: 3000, marginalFactor: 0.3 });

/** effective occupied footprint area (m²) */
export const effectiveAreaM2 = (a) => Math.min(a, LARGE_FOOTPRINT.thresholdM2) + LARGE_FOOTPRINT.marginalFactor * Math.max(0, a - LARGE_FOOTPRINT.thresholdM2);

/** persons per m² of gross floor area (24-h average), before scaling */
export const OCCUPANCY = Object.freeze({
  residential: 0.045,
  other: 0.02,
  healthcare: 0.02,
  commercial: 0.015,
  education: 0.012,
  institutional: 0.01,
  public: 0.006,
  industrial: 0.004,
  religious: 0.003,
  agricultural: 0.0005,
  utility: 0,
});

export const DEFAULT_POPULATION_CONFIG = Object.freeze({
  classification: 'ESTIMATED',
  targetCoreTotal: 650000,
  appliesTo: 'regions.core of config/region.json (79.74–79.87 E, 11.88–12.06 N): the sum of buildings.popEst over footprints whose centroid lies inside equals targetCoreTotal',
  basis: 'Approximate census-informed assumption: the 2011 Census of India population of the Puducherry Urban Agglomeration (Puducherry + Ozhukarai municipalities and adjoining census towns) is commonly quoted as ≈ 657 000; rounded to 650 000 for the built-up area inside regions.core. 2011 figure, not current; not verified against the census tables by this build.',
  notes: 'ESTIMATED population model input — NOT census data at building level and NOT a real-time count. Per-building popEst = footprint area × floors × occupancy-by-type, scaled so the core sum equals targetCoreTotal (see buildings/index.json.populationModel). Change targetCoreTotal and run `node scripts/build-population.mjs` to rescale.',
});

/**
 * Load population.json if present and valid (an edited targetCoreTotal is honoured), else the default config.
 * The returned config always carries the full documented fields.
 */
export function loadPopulationConfig() {
  const cur = readJSONIfExists(POPULATION_CONFIG_FILE);
  const t = cur && Number(cur.targetCoreTotal);
  const target = Number.isFinite(t) && t > 0 ? Math.round(t) : DEFAULT_POPULATION_CONFIG.targetCoreTotal;
  const cfg = { ...DEFAULT_POPULATION_CONFIG, targetCoreTotal: target };
  if (target !== DEFAULT_POPULATION_CONFIG.targetCoreTotal) {
    cfg.basis = `Operator-configured target (${target}) read from population.json. Default basis: ${DEFAULT_POPULATION_CONFIG.basis}`;
  }
  cfg.model = {
    occupancyPersonsPerM2FloorArea: OCCUPANCY,
    largeFootprint: { ...LARGE_FOOTPRINT, rule: 'effective area = min(A, 3000) + 0.3 × max(0, A − 3000) m²' },
    floors: 'tagged building:levels; else max(1, round((height - 1.0 m) / storey height of the type)) — inverts the estimated height model exactly',
    rounding: '0.1 person, largest remainder over core buildings (core sum exact)',
    raster: 'terrain/population_density.bin — Float32 LE persons per 40 m cell, centroid-in-cell accumulation',
  };
  return cfg;
}

/** write population.json (pretty) */
export function writePopulationConfig(cfg) {
  return writeJSON(POPULATION_CONFIG_FILE, cfg, true);
}

const inBox = (b, lon, lat) => lon >= b.west && lon <= b.east && lat >= b.south && lat <= b.north;

/**
 * Floors used by the population model, derived only from stored properties so a re-run from the chunk files
 * reproduces the same values: tagged levels; else max(1, round((height − 1.0 m) / storey height of the type)).
 * For estimated heights this inverts the height model exactly (roof allowance 0.5–1.5 m, storey ≥ 3 m).
 * @param {object} p feature properties
 */
export function floorsForPopulation(p) {
  if (Number.isFinite(p.levels) && p.levels > 0) return p.levels;
  const storey = HEIGHT_MODEL.storeyHeightM[p.type] || HEIGHT_MODEL.floorHeightM;
  return Math.max(1, Math.round(((p.height || storey + 1) - 1.0) / storey));
}

/**
 * Compute popEst for every feature in place.
 * @param {Array<{properties:object}>} features
 * @param {{west:number,south:number,east:number,north:number}} core
 * @param {number} target targetCoreTotal
 * @returns {{scale:number, priorCore:number, coreTotal:number, allTotal:number, coreBuildings:number, byType:Object<string,number>}}
 */
export function applyPopulationModel(features, core, target) {
  const prior = new Float64Array(features.length);
  const isCore = new Uint8Array(features.length);
  // canonical order (by OSM id) for sums and tie-breaks → result independent of the input order
  const order = features.map((_, i) => i).sort((a, b) => compareIds(features[a].properties.id, features[b].properties.id));
  const rank = new Int32Array(features.length);
  order.forEach((i, r) => { rank[i] = r; });
  let priorCore = 0;
  order.forEach((i) => {
    const f = features[i];
    const p = f.properties;
    const occ = OCCUPANCY[p.type] ?? OCCUPANCY.other;
    prior[i] = Math.max(0, effectiveAreaM2(p.areaM2) * floorsForPopulation(p) * occ);
    if (inBox(core, p.centroid[0], p.centroid[1])) {
      isCore[i] = 1;
      priorCore += prior[i];
    }
  });
  if (!(priorCore > 0)) throw new Error('population model: no occupied floor area inside regions.core');
  const k = target / priorCore;
  // largest remainder over the core in tenths of a person
  const targetTenths = Math.round(target * 10);
  const coreIdx = [];
  let sumFloor = 0;
  const tenths = new Float64Array(features.length);
  order.forEach((i) => {
    const v = prior[i] * k * 10;
    if (isCore[i]) {
      tenths[i] = Math.floor(v);
      sumFloor += tenths[i];
      coreIdx.push(i);
    } else {
      tenths[i] = Math.round(v);
    }
  });
  let remaining = targetTenths - sumFloor;
  coreIdx.sort((a, b) => (prior[b] * k * 10 - tenths[b]) - (prior[a] * k * 10 - tenths[a]) || rank[a] - rank[b]);
  for (let j = 0; j < coreIdx.length && remaining > 0; j++, remaining--) tenths[coreIdx[j]] += 1;
  const byType = {};
  let coreTotalT = 0;
  let allTotalT = 0;
  features.forEach((f, i) => {
    f.properties.popEst = tenths[i] / 10;
    allTotalT += tenths[i];
    if (isCore[i]) coreTotalT += tenths[i];
    byType[f.properties.type] = (byType[f.properties.type] || 0) + tenths[i];
  });
  for (const t of Object.keys(byType)) byType[t] = roundN(byType[t] / 10, 1);
  return { scale: k, priorCore, coreTotal: coreTotalT / 10, allTotal: allTotalT / 10, coreBuildings: coreIdx.length, byType };
}

/**
 * Canonical id order: element type letter ('r' < 'w'), then numeric OSM id.
 * @param {string} a
 * @param {string} b
 */
export function compareIds(a, b) {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  return Number(a.slice(1)) - Number(b.slice(1));
}

/**
 * Rasterise popEst (centroid-in-cell) on the canonical grid and write population_density.bin.
 * @param {Array<{properties:object}>} features
 * @param {ReturnType<import('./bld-io.mjs').loadGrid>} grid
 * @returns {{total:number, maxCell:number, occupiedCells:number, outsideGrid:number,
 *   top5:Array<{lon:number,lat:number,persons:number,row:number,col:number}>, bytes:number}}
 */
export function rasterizePopulation(features, grid) {
  // exact integer tenths of a person (popEst has 1 decimal) → the sum is independent of feature order
  const acc = new Float64Array(grid.size);
  let outside = 0;
  for (const f of features) {
    const [lon, lat] = f.properties.centroid;
    const k = grid.cellIndex(lon, lat);
    if (k < 0) { outside++; continue; }
    acc[k] += Math.round(f.properties.popEst * 10);
  }
  const field = new Float32Array(grid.size);
  for (let i = 0; i < field.length; i++) field[i] = acc[i] / 10;
  let total = 0;
  let max = 0;
  let occupied = 0;
  const top = [];
  for (let i = 0; i < field.length; i++) {
    const v = acc[i] / 10;
    if (v <= 0) continue;
    total += acc[i];
    occupied++;
    if (v > max) max = v;
    if (top.length < 5 || v > top[top.length - 1].v) {
      top.push({ i, v });
      top.sort((a, b) => b.v - a.v);
      if (top.length > 5) top.pop();
    }
  }
  const buf = Buffer.alloc(field.length * 4);
  for (let i = 0; i < field.length; i++) buf.writeFloatLE(field[i], i * 4);
  const bytes = writeFileAtomic(POPULATION_RASTER_FILE, buf);
  const top5 = top.map(({ i, v }) => {
    const row = Math.floor(i / grid.cols);
    const col = i % grid.cols;
    return { lon: roundN(grid.lonOf(col), 6), lat: roundN(grid.latOf(row), 6), persons: roundN(v, 1), row, col };
  });
  return { total: roundN(total / 10, 1), maxCell: roundN(max, 1), occupiedCells: occupied, outsideGrid: outside, top5, bytes };
}

/**
 * The `demBlocks.population` block of ARCHITECTURE 5.7 (merged into terrain/dem.json by finalize-data.mjs).
 */
export function populationDemBlock(cfg, model, raster, grid) {
  return {
    file: 'terrain/population_density.bin',
    encoding: 'float32-le',
    unit: 'persons per cell',
    classification: 'ESTIMATED',
    method: `ESTIMATED, NOT census data: per-building popEst = effective footprint area (A up to 3000 m², 0.3 × the part above) × floors × occupancy by building type (persons/m² floor area: ${Object.entries(OCCUPANCY).map(([k, v]) => `${k} ${v}`).join(', ')}), scaled (k = ${roundN(model.scale, 4)}) so the sum over buildings with centroid in regions.core equals targetCoreTotal = ${cfg.targetCoreTotal} (simulation_config/population.json: ${cfg.basis}); rasterised by footprint centroid into the 40 m canonical grid (${grid.cols}×${grid.rows}, row 0 = north).`,
    total: raster.total,
    source: 'OpenStreetMap building footprints (REAL geometry) + ESTIMATED height/occupancy model + census-informed target total',
    stats: {
      coreTotal: model.coreTotal,
      maxCellPersons: raster.maxCell,
      occupiedCells: raster.occupiedCells,
      cellAreaM2Approx: roundN(grid.dLon * 111320 * Math.cos(((grid.north + grid.south) / 2) * Math.PI / 180) * grid.dLat * 110574, 1),
      top5Cells: raster.top5,
    },
    note: 'Not a real-time count and not census data at cell level. Unmapped buildings (OSM completeness is partial) hold zero population; their residents are redistributed to mapped footprints by the scale factor.',
  };
}

/** whether a file exists */
export const exists = (f) => fs.existsSync(f);
