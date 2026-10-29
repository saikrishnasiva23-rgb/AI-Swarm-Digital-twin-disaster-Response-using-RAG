#!/usr/bin/env node
/**
 * DATA-BUILD-BUILDINGS — ESTIMATED population stage (ARCHITECTURE 5.7). NOT census data, NOT a real-time count.
 *
 *   node scripts/build-population.mjs
 *
 * scripts/build-buildings.mjs already runs this model when it bakes the chunks; this script re-runs ONLY the
 * population stage from the baked chunk files, e.g. after `public/simulation_config/population.json`
 * `targetCoreTotal` was edited (an edited, valid target is honoured; otherwise the documented default is used).
 * It is idempotent: with an unchanged target it rewrites nothing but the raster/metadata (same bytes).
 *
 * Model (scripts/lib/bld-population.mjs): popEst = k × effective footprint area × floors × occupancy[type], k chosen so
 * Σ popEst over buildings with centroid in regions.core = targetCoreTotal (0.1-person largest-remainder rounding);
 * floors = tagged levels else max(1, round((height − 1 m)/storey height)).
 *
 * Reads:  config/region.json, terrain/dem.json (grid), buildings/index.json + chunk files, population.json (optional).
 * Writes: buildings/c_*.geojson (only chunks whose popEst changed), buildings/index.json (stats.population,
 *         populationModel), terrain/population_density.bin (Float32 LE persons per cell, centroid-in-cell),
 *         simulation_config/population.json, data-raw/parts/build-buildings.json (demBlocks.population + notes).
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  GEO_DIR, PART_FILE, BUILDINGS_INDEX_FILE, readJSON, readJSONIfExists, writeJSON, writeFileAtomic, loadRegion, loadGrid,
  logger, roundN,
} from './lib/bld-io.mjs';
import {
  loadPopulationConfig, writePopulationConfig, applyPopulationModel, rasterizePopulation, populationDemBlock,
} from './lib/bld-population.mjs';

const log = logger('build-population');
const region = loadRegion();
const grid = loadGrid();
const core = region.regions.core;
if (!fs.existsSync(BUILDINGS_INDEX_FILE)) throw new Error('buildings/index.json missing — run scripts/build-buildings.mjs first');
const index = readJSON(BUILDINGS_INDEX_FILE);

// ------------------------------------------------------------------------------------------------ load chunks
const chunkDocs = index.chunks.map((c) => ({ meta: c, fc: readJSON(path.resolve(GEO_DIR, c.file)) }));
const features = [];
const before = [];
for (const { fc } of chunkDocs) {
  for (const f of fc.features) {
    features.push(f);
    before.push(f.properties.popEst);
  }
}
if (features.length !== index.total) throw new Error(`chunk features ${features.length} != index.total ${index.total}`);

// ------------------------------------------------------------------------------------------------ model
const cfg = loadPopulationConfig();
writePopulationConfig(cfg);
const model = applyPopulationModel(features, core, cfg.targetCoreTotal);
let k = 0;
let changedChunks = 0;
let changedBuildings = 0;
for (const doc of chunkDocs) {
  let changed = false;
  for (const f of doc.fc.features) {
    if (f.properties.popEst !== before[k]) { changed = true; changedBuildings++; }
    k++;
  }
  if (changed) {
    writeFileAtomic(path.resolve(GEO_DIR, doc.meta.file), JSON.stringify(doc.fc));
    changedChunks++;
  }
}
const raster = rasterizePopulation(features, grid);

// ------------------------------------------------------------------------------------------------ index + fragment
const sizes = index.chunks.map((c) => fs.statSync(path.resolve(GEO_DIR, c.file)).size);
index.stats.population = {
  classification: 'ESTIMATED', targetCoreTotal: cfg.targetCoreTotal, coreTotal: model.coreTotal, allTotal: model.allTotal,
  coreBuildings: model.coreBuildings, scaleFactor: roundN(model.scale, 5), byType: model.byType,
  rasterTotal: raster.total, rasterMaxCell: raster.maxCell, rasterTop5: raster.top5,
};
index.stats.chunks = { ...index.stats.chunks, totalBytes: sizes.reduce((a, b) => a + b, 0), maxBytes: Math.max(...sizes),
  meanBytes: Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length) };
index.populationModel = { ...index.populationModel, targetCoreTotal: cfg.targetCoreTotal, basis: cfg.basis };
writeJSON(BUILDINGS_INDEX_FILE, index, true);

const part = readJSONIfExists(PART_FILE);
if (!part || !part.datasets || !part.datasets.buildings) throw new Error(`${PART_FILE} missing — run scripts/build-buildings.mjs first`);
part.demBlocks = { ...(part.demBlocks || {}), population: populationDemBlock(cfg, model, raster, grid) };
part.datasets.buildings.notes = String(part.datasets.buildings.notes).replace(/core total [\d.]+ = configured target/, `core total ${model.coreTotal} = configured target`);
part.populationUpdatedAt = new Date().toISOString();
writeJSON(PART_FILE, part, true);

log.info(`target ${cfg.targetCoreTotal}: core ${model.coreTotal}, all ${model.allTotal}, k=${model.scale.toFixed(4)}; ${changedBuildings} popEst values changed in ${changedChunks} chunk files`);
log.info(`raster total ${raster.total}, max cell ${raster.maxCell}, occupied cells ${raster.occupiedCells}, outside grid ${raster.outsideGrid}`);
log.info(`top-5 cells ${raster.top5.map((t) => `${t.lon},${t.lat}:${t.persons}`).join(' | ')}`);
