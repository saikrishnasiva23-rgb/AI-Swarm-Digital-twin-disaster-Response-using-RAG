#!/usr/bin/env node
/**
 * build-dem.mjs — bake the REAL elevation raster on the canonical simulation grid.
 *
 * Owner: DATA-DEM.   Contract: docs/ARCHITECTURE.md §3 (grid), §5.7 (dem.json), §5.7b (pipeline conventions).
 *
 * Pipeline
 *   1. Grid:   cols/rows/dLon/dLat from config/region.json -> regions.sim and grid.cellMeters with the EXACT
 *              ARCHITECTURE §3 formula (scripts/lib/dem-grid.mjs). Row 0 = NORTH, col 0 = WEST.
 *   2. Tiles:  AWS Terrain Tiles (Terrarium PNG) at config terrain.zoom covering regions.sim + 1 tile margin,
 *              downloaded politely (<= 6 concurrent, retry/back-off), cached in data-raw/terrain/tiles/z/x/y.png,
 *              never refetched when cached (`--refresh` forces).
 *   3. Decode: elevation_m = (R*256 + G + B/256) - 32768; NODATA pixels are marked NaN.
 *   4. Resample: exact AREA-AVERAGE (box filter, fractional edge weights) of all source pixels falling in each
 *              ~40 m cell (z14 pixels are ~9 m, so ~18 pixels/cell). Cells with no valid source pixel are
 *              filled from neighbours and COUNTED/REPORTED (`filledCells`).
 *   5. Bathymetry (default ON, `--no-bathymetry` disables): at z11…z14 the AWS tiles are a FLAT 0 m over open
 *              sea; real coarse bathymetry (GEBCO/ETOPO1) exists only at z<=10. Open-sea cells (flat 0 at z14 and
 *              flood-connected to the grid boundary) take the z10 value min(0, bilinear z10). Details and the
 *              exact rules: scripts/lib/dem-bathymetry.mjs. Land is never modified.
 *   6. Output: public/geographic_data/terrain/dem.bin  (little-endian Float32, cols*rows*4 bytes)
 *              public/geographic_data/terrain/dem.json (grid fields + `elevation` block ONLY; other blocks
 *              — surface/landcover/population — belong to finalize-data.mjs and are preserved untouched
 *              iff the grid is unchanged, otherwise dropped with a warning because they would be invalid)
 *              data-raw/parts/build-dem.json           (manifest fragment for finalize-data.mjs)
 *              data-raw/terrain/{tiles-index,build-report}.json, data-raw/preview/dem.png (QA picture)
 *
 * Usage: node scripts/build-dem.mjs [--refresh] [--concurrency N] [--no-bathymetry] [--no-preview]
 *
 * Data provenance / honesty (P1): elevations are REAL (SRTM-derived on land; coarse GEBCO/ETOPO bathymetry
 * offshore). SRTM is a surface model: ≈ ±10–16 m absolute vertical error and it includes canopy/building
 * bias; at the ~30 m source resolution the coastal plain of Puducherry is only a few metres high, so
 * sub-5 m differences are within the error budget. The values are NOT survey-grade.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROJECT_ROOT, loadRegion, canonicalGrid, tileRange, pixelMeters } from './lib/dem-grid.mjs';
import { ensureTiles } from './lib/dem-tiles.mjs';
import { buildMosaic, resampleToGrid, fillNoData, fieldStats, sampleBilinear } from './lib/dem-resample.mjs';
import { findOpenSea, findSeaConnectedWater, trustedBathymetryPixels, applyBathymetry, SEA_EPS } from './lib/dem-bathymetry.mjs';
import { writePreview } from './lib/dem-preview.mjs';

const R = (...p) => path.resolve(PROJECT_ROOT, ...p);
const OUT_DIR = R('public/geographic_data/terrain');
const DEM_BIN = path.join(OUT_DIR, 'dem.bin');
const DEM_JSON = path.join(OUT_DIR, 'dem.json');
const RAW_DIR = R('data-raw/terrain');
const TILE_DIR = path.join(RAW_DIR, 'tiles');
const PARTS_FILE = R('data-raw/parts/build-dem.json');
const PREVIEW_FILE = R('data-raw/preview/dem.png');

/** Zoom of the bathymetry supplement (GEBCO/ETOPO-derived at this zoom; z11+ is flat 0 over open sea). */
const BATHY_ZOOM = 10;

/** QA check points (REAL places; expectations in docs/ARCHITECTURE §4 and the task brief). */
export const CHECKPOINTS = [
  { label: 1, name: 'JIPMER', lat: 11.9512, lon: 79.8009 },
  { label: 2, name: 'Beach / promenade', lat: 11.934, lon: 79.8365 },
  { label: 3, name: 'Bharathi Park', lat: 11.9361, lon: 79.83 },
  { label: 4, name: 'Oussudu Lake (brief coords)', lat: 12.0207, lon: 79.7905 },
  { label: 5, name: 'Auroville plateau', lat: 12.005, lon: 79.81 },
  { label: 6, name: 'Ariyankuppam river mouth', lat: 11.87, lon: 79.82 },
  { label: 7, name: 'Offshore (Bay of Bengal)', lat: 11.93, lon: 79.9 },
  { label: 8, name: 'Far-west inland', lat: 11.92, lon: 79.63 },
  // Found by inspecting the DEM (not in the brief): the two largest perfectly flat land patches = lake surfaces.
  // The first sits ~7 km W of the study centre (~9 km from the sea front), consistent with Oussudu (Ousteri)
  // Lake; the brief's approximate "Oussudu" coordinate (label 4) lands on 34 m uplands ~9 km to its north-east.
  { label: 9, name: 'Flat lake patch W of JIPMER (Oussudu/Ousteri?)', lat: 11.9528, lon: 79.7457 },
  { label: 10, name: 'Flat lake patch SW (Bahour?)', lat: 11.8247, lon: 79.7394 },
];

const log = (msg) => process.stdout.write(`[build-dem] ${msg}\n`);

function parseArgs(argv) {
  const o = { refresh: false, concurrency: 4, preview: true, bathymetry: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--refresh') o.refresh = true;
    else if (a === '--no-preview') o.preview = false;
    else if (a === '--no-bathymetry') o.bathymetry = false;
    else if (a === '--concurrency') o.concurrency = Number(argv[++i]);
    else throw new Error(`unknown argument ${a}`);
  }
  if (!Number.isFinite(o.concurrency) || o.concurrency < 1) throw new Error('--concurrency must be >= 1');
  return o;
}

/** Write a file atomically (tmp + rename); falls back to a direct write if the rename is refused (Windows locks). */
function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      if (attempt === 4) {
        fs.writeFileSync(file, data);
        fs.rmSync(tmp, { force: true });
        return;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200 * (attempt + 1));
    }
  }
}

/** Little-endian Float32 bytes of a Float32Array, independent of host endianness. */
function float32LeBytes(f32) {
  if (os.endianness() === 'LE') return Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
  const buf = Buffer.alloc(f32.length * 4);
  for (let i = 0; i < f32.length; i++) buf.writeFloatLE(f32[i], i * 4);
  return buf;
}

function readJsonIfExists(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const t0 = Date.now();
  const region = loadRegion();
  const sim = region.regions.sim;
  const cellMeters = region.grid.cellMeters;
  const z = region.terrain.zoom;
  const grid = canonicalGrid(sim, cellMeters);
  const cellMy = grid.dLat * 110574;
  const cellMx = grid.dLon * 111320 * Math.cos(((sim.south + sim.north) / 2) * (Math.PI / 180));
  const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
  log(`grid ${grid.cols} x ${grid.rows} (${grid.cols * grid.rows} cells), dLon=${grid.dLon.toExponential(6)} dLat=${grid.dLat.toExponential(6)}, cell ≈ ${cellMx.toFixed(1)} x ${cellMy.toFixed(1)} m`);

  // ---- 1. tiles -------------------------------------------------------------------------------------------
  const range = tileRange(sim, z, 1);
  log(`zoom ${z}: tiles x ${range.xMin}..${range.xMax}, y ${range.yMin}..${range.yMax} => ${range.count} tiles (incl. 1-tile margin); source pixel ≈ ${pixelMeters(region.center.lat, z).toFixed(2)} m`);
  const prevIndex = readJsonIfExists(path.join(RAW_DIR, 'tiles-index.json'));
  const fetchOpts = { template: region.terrain.tileUrl, cacheDir: TILE_DIR, userAgent: region.overpass.userAgent, concurrency: opts.concurrency, refresh: opts.refresh, log };
  const fetched = await ensureTiles({ range, ...fetchOpts });
  log(`tiles: ${fetched.cached} from cache, ${fetched.downloaded} downloaded, ${fetched.missing} missing on server (${(fetched.bytes / 1e6).toFixed(1)} MB PNG)`);

  let bathyRange = null;
  let bathyFetched = null;
  if (opts.bathymetry) {
    bathyRange = tileRange(sim, BATHY_ZOOM, 1);
    bathyFetched = await ensureTiles({ range: bathyRange, ...fetchOpts });
    log(`bathymetry tiles z${BATHY_ZOOM}: ${bathyRange.count} (cached ${bathyFetched.cached}, downloaded ${bathyFetched.downloaded}, missing ${bathyFetched.missing})`);
  }
  const anyDownloaded = fetched.downloaded > 0 || (bathyFetched?.downloaded ?? 0) > 0;
  const fetchedAt = anyDownloaded || !prevIndex?.fetchedAt ? new Date().toISOString() : prevIndex.fetchedAt;
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(RAW_DIR, 'tiles-index.json'),
    JSON.stringify({
      zoom: z, urlTemplate: region.terrain.tileUrl, range, fetchedAt, tileCount: range.count, cachedPngBytes: fetched.bytes, missingTiles: fetched.missingList,
      bathymetry: bathyRange ? { zoom: BATHY_ZOOM, range: bathyRange, tileCount: bathyRange.count, missingTiles: bathyFetched.missingList } : null,
    }, null, 2),
  );

  // ---- 2. decode + mosaic ---------------------------------------------------------------------------------
  const mosaic = buildMosaic(range, fetched.tiles);
  log(`mosaic ${mosaic.width} x ${mosaic.height} px, NODATA pixels ${mosaic.nodataPixels} (${((100 * mosaic.nodataPixels) / (mosaic.width * mosaic.height)).toFixed(3)} %), missing tiles ${mosaic.missingTiles}`);

  // ---- 3. area-average onto the canonical grid ------------------------------------------------------------
  const res = resampleToGrid(mosaic, grid, z);
  log(`resampled: mean ${res.meanSourcePixels.toFixed(1)} source pixels / cell; cells without any valid pixel ${res.noValidCells}; cells with partial NODATA coverage ${res.partialCells}`);
  const fill = res.noValidCells > 0 ? fillNoData(res.data, grid.cols, grid.rows) : { filled: 0, passes: 0 };
  if (fill.filled > 0) log(`FILLED ${fill.filled} NODATA cells from neighbours in ${fill.passes} passes`);
  const elev = res.data;

  // ---- 3b. open-sea mask + bathymetry supplement ----------------------------------------------------------
  const sea = findOpenSea(elev, grid.cols, grid.rows, SEA_EPS);
  log(`open sea (flat |v| <= ${SEA_EPS} m, connected to the grid boundary): ${sea.count} cells (${((100 * sea.count) / elev.length).toFixed(1)} %)`);
  let bathy = null;
  if (opts.bathymetry) {
    const bMosaic = buildMosaic(bathyRange, bathyFetched.tiles);
    const tr = trustedBathymetryPixels(mosaic, z, bMosaic, BATHY_ZOOM, SEA_EPS);
    log(`bathymetry z${BATHY_ZOOM}: ${tr.trustedCount} of ${tr.totalInside} z${BATHY_ZOOM} pixels inside the z${z} mosaic are pure open water and trusted (the rest touch coast/land and are NOT used)`);
    bathy = applyBathymetry({ elev, seaMask: sea.mask, grid, mosaic: bMosaic, trusted: tr.trusted, z: BATHY_ZOOM });
    bathy.trustedPixels = tr.trustedCount;
    bathy.untrustedPixelsInside = tr.totalInside - tr.trustedCount;
    log(`bathymetry applied: ${bathy.deepened} of ${bathy.seaCells} sea cells deepened (mean ${bathy.meanDepthDeepenedM.toFixed(1)} m, deepest ${bathy.minDepthM.toFixed(1)} m), ${bathy.keptZero} kept at 0 m, ${bathy.filledFromNeighbours} cells had no trusted pixel and were filled from sea neighbours`);
  }
  for (let i = 0; i < elev.length; i++) {
    if (!Number.isFinite(elev[i]) || elev[i] === -9999) throw new Error(`invalid elevation at index ${i}: ${elev[i]}`);
  }
  const stats = fieldStats(elev);
  const statsOut = { min: round(stats.min), max: round(stats.max), mean: round(stats.mean) };
  log(`elevation stats: min ${statsOut.min} m, max ${statsOut.max} m, mean ${statsOut.mean} m`);

  // ---- 4. write dem.bin + dem.json ------------------------------------------------------------------------
  const bytes = float32LeBytes(elev);
  if (bytes.length !== grid.cols * grid.rows * 4) throw new Error('dem.bin size mismatch');
  writeAtomic(DEM_BIN, bytes);

  const existing = readJsonIfExists(DEM_JSON);
  const sameGrid =
    existing &&
    existing.cols === grid.cols &&
    existing.rows === grid.rows &&
    existing.bbox &&
    existing.bbox.west === sim.west &&
    existing.bbox.south === sim.south &&
    existing.bbox.east === sim.east &&
    existing.bbox.north === sim.north;
  const foreign = {};
  if (existing) {
    for (const k of Object.keys(existing)) {
      if (!['bbox', 'cols', 'rows', 'cellMeters', 'dLon', 'dLat', 'rowOrder', 'elevation'].includes(k)) foreign[k] = existing[k];
    }
    if (!sameGrid && Object.keys(foreign).length) log(`WARNING: grid changed — dropping stale blocks [${Object.keys(foreign).join(', ')}]; re-run finalize-data.mjs`);
  }
  const bathyDoc = bathy
    ? {
        applied: true,
        zoom: BATHY_ZOOM,
        source: 'GEBCO / ETOPO1 bathymetry as carried by the same AWS Terrain Tiles at low zoom (native resolution ≈ 450 m or coarser)',
        reason: `AWS tiles at z11–z14 are a flat 0 m over open sea (SRTM water mask); real bathymetry exists only at z<=${BATHY_ZOOM}`,
        rule: `open-sea cells (|z${z} value| <= ${SEA_EPS} m and flood-connected to the grid boundary) = min(0, bilinear z${BATHY_ZOOM} using only pixels whose whole z${z} footprint is flat open water); land, lakes and rivers untouched`,
        artefactGuard: `z${BATHY_ZOOM} pixels that touch the coast/land are not used (the composite tiles contain junk values of -100…-400 m in the land/sea transition)`,
        trustedPixels: bathy.trustedPixels,
        untrustedPixelsNearCoastOrLand: bathy.untrustedPixelsInside,
        seaCells: bathy.seaCells,
        deepenedCells: bathy.deepened,
        keptAtZero: bathy.keptZero,
        filledFromSeaNeighbours: bathy.filledFromNeighbours,
        deepestM: round(bathy.minDepthM, 2),
        accuracy: 'coarse (metres to tens of metres), not survey-grade, not for navigation',
      }
    : { applied: false, note: 'built with --no-bathymetry: open sea is the flat 0 m of the z14 tiles' };
  const demJson = {
    bbox: { west: sim.west, south: sim.south, east: sim.east, north: sim.north },
    cols: grid.cols,
    rows: grid.rows,
    cellMeters,
    dLon: grid.dLon,
    dLat: grid.dLat,
    rowOrder: 'north-to-south',
    elevation: {
      file: 'terrain/dem.bin',
      encoding: 'float32-le',
      unit: 'm',
      noData: -9999,
      classification: 'REAL',
      source: `AWS Terrain Tiles (Terrarium) z${z} – SRTM-derived${bathy ? `; offshore: z${BATHY_ZOOM} coarse bathymetry (GEBCO/ETOPO1)` : ''}`,
      stats: statsOut,
      accuracyNote: 'SRTM ≈ ±10–16 m absolute vertical, includes canopy/building bias; offshore values are coarse bathymetry',
      processing: {
        resampling: 'exact area-average (box filter with fractional edge weights) of all Terrarium pixels falling inside each cell',
        decode: 'elevation_m = (R*256 + G + B/256) - 32768',
        zoom: z,
        tileCount: range.count,
        missingTiles: fetched.missing,
        meanSourcePixelsPerCell: round(res.meanSourcePixels, 1),
        cellsPartiallyCovered: res.partialCells,
        filledCells: fill.filled,
        openSeaCells: sea.count,
        bathymetry: bathyDoc,
        rowOrder: 'row 0 = north, col 0 = west, idx = row*cols + col',
      },
    },
    ...(sameGrid ? foreign : {}),
  };
  writeAtomic(DEM_JSON, JSON.stringify(demJson, null, 2) + '\n');
  log(`wrote ${path.relative(PROJECT_ROOT, DEM_BIN)} (${bytes.length} bytes) and ${path.relative(PROJECT_ROOT, DEM_JSON)}`);

  // ---- 5. manifest fragment -------------------------------------------------------------------------------
  const fragment = {
    datasets: {
      dem: {
        file: 'terrain/dem.json',
        kind: 'json',
        classification: 'REAL',
        source: `AWS Open Data Terrain Tiles (Terrarium PNG) z${z}, ${region.terrain.tileUrl.replace('/{z}/{x}/{y}.png', '/…')} — composite DEM (SRTM-derived on land${bathy ? `; offshore bathymetry from the same tiles at z${BATHY_ZOOM}` : ''})`,
        license:
          'AWS Open Data "Terrain Tiles" (Mapzen/Tilezen "joerd" composite DEM). Open data; the underlying sources are public-domain or openly licensed with attribution requested. ' +
          'Attribution: credit the Terrain Tiles dataset (AWS Open Data, originally Mapzen/Tilezen) and its component sources — NASA/USGS SRTM (land), USGS GMTED2010, NOAA ETOPO1 and GEBCO (bathymetry); ' +
          'the full source list is the Tilezen attribution page https://github.com/tilezen/joerd/blob/master/docs/attribution.md. ' +
          'The tiles do not expose per-pixel provenance, so which component supplied a given pixel is not recorded here (SRTM is expected on land in this region).',
        fetchedAt,
        featureCount: grid.cols * grid.rows,
        bbox: [sim.west, sim.south, sim.east, sim.north],
        notes:
          `Canonical ${grid.cols}x${grid.rows} grid (~${cellMeters} m cells, row 0 = north). Elevation metres above mean sea level, little-endian Float32 in terrain/dem.bin; ` +
          `resampled by exact area-averaging of ~${round(res.meanSourcePixels, 0)} source pixels per cell (z${z} pixel ≈ ${pixelMeters(region.center.lat, z).toFixed(1)} m; underlying SRTM resolution ≈ 30 m). ` +
          `${range.count} tiles, ${fetched.missing} missing, ${fill.filled} NODATA cells filled from neighbours. ` +
          (bathy
            ? `Offshore: the z${z} tiles are a flat 0 m over open sea, so ${bathy.deepened} open-sea cells (of ${bathy.seaCells}) carry the same dataset's z${BATHY_ZOOM} GEBCO/ETOPO1 bathymetry (coarse, deepest ${bathy.minDepthM.toFixed(0)} m in the domain; bathymetry pixels touching the coast are discarded as unreliable and filled from open-sea neighbours). `
            : 'Offshore is the flat 0 m of the z14 tiles (built without bathymetry). ') +
          'SRTM is a surface model: ≈ ±10–16 m absolute vertical error, canopy/building bias; offshore values are coarse bathymetry (not survey-grade, not for navigation). ' +
          'The surface/landcover/population sub-rasters are merged into dem.json by finalize-data.mjs.',
      },
    },
  };
  writeAtomic(PARTS_FILE, JSON.stringify(fragment, null, 2) + '\n');
  log(`wrote ${path.relative(PROJECT_ROOT, PARTS_FILE)}`);

  // ---- 6. plausibility report ------------------------------------------------------------------------------
  const report = { checkpoints: [] };
  log('--- plausibility: bilinear elevation at check points ---');
  for (const p of CHECKPOINTS) {
    const e = sampleBilinear(elev, grid, p.lon, p.lat);
    const col = Math.floor((p.lon - grid.west) / grid.dLon);
    const row = Math.floor((grid.north - p.lat) / grid.dLat);
    report.checkpoints.push({ ...p, elevM: round(e, 2), col, row });
    log(`  ${p.label} ${p.name.padEnd(28)} (${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}) cell(c${col},r${row}) -> ${e.toFixed(2)} m`);
  }
  // "land" = every cell that is NOT sea-connected water, where sea-connected water = cells with elevation
  // <= 0 m flood-connected to the grid boundary (open sea + surf zone + sub-sea-level estuary). Lakes,
  // lagoons above 0 m and river valleys count as land. (The authoritative land/sea split is the OSM-based
  // surface mask built later by finalize/geography; this DEM-only proxy is for the QA statistics.)
  const water = findSeaConnectedWater(elev, grid.cols, grid.rows, 0);
  let land = 0, lt5 = 0, lt10 = 0, landBelowSea = 0, minInland = Infinity;
  for (let i = 0; i < elev.length; i++) {
    if (water.mask[i]) continue;
    land++;
    if (elev[i] < 5) lt5++;
    if (elev[i] < 10) lt10++;
    if (elev[i] < 0) landBelowSea++;
    if (elev[i] < minInland) minInland = elev[i];
  }
  report.landCells = land;
  report.seaConnectedWaterCells = water.count;
  report.landFractionBelow5m = round(lt5 / land, 4);
  report.landFractionBelow10m = round(lt10 / land, 4);
  report.landCellsBelow0m = landBelowSea;
  log(`land (not sea-connected water) cells: ${land} (${((100 * land) / elev.length).toFixed(1)} %); ${(100 * lt5 / land).toFixed(1)} % are < 5 m, ${(100 * lt10 / land).toFixed(1)} % are < 10 m; ${landBelowSea} inland cells are < 0 m (lowest inland value ${minInland.toFixed(2)} m)`);

  // ---- 7. preview PNG --------------------------------------------------------------------------------------
  if (opts.preview) {
    const pv = writePreview({ elev, grid, cellMx, cellMy, markers: CHECKPOINTS, waterMask: water.mask, outPath: PREVIEW_FILE, scale: 1 });
    log(`wrote ${path.relative(PROJECT_ROOT, PREVIEW_FILE)} (${pv.width}x${pv.height}, ${(pv.bytes / 1024).toFixed(0)} KiB)`);
  }

  fs.writeFileSync(
    path.join(RAW_DIR, 'build-report.json'),
    JSON.stringify({
      builtAt: new Date().toISOString(),
      grid: { cols: grid.cols, rows: grid.rows },
      zoom: z,
      tiles: { count: range.count, cached: fetched.cached, downloaded: fetched.downloaded, missing: fetched.missing },
      mosaic: { nodataPixels: mosaic.nodataPixels },
      resample: { noValidCells: res.noValidCells, partialCells: res.partialCells, filled: fill.filled, meanSourcePixels: res.meanSourcePixels },
      openSeaCells: sea.count,
      bathymetry: bathy,
      stats: statsOut,
      plausibility: report,
    }, null, 2),
  );
  log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

main().catch((err) => {
  process.stderr.write(`[build-dem] FAILED: ${err.stack || err.message}\n`);
  process.exit(1);
});
