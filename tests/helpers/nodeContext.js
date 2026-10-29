/**
 * Shared test helper (FOUNDATION): build a REAL headless `ctx` in one line, in Node, from `public/`.
 *
 *   import { loadNodeContext, hasRealData } from '../helpers/nodeContext.js';
 *   describe.skipIf(!hasRealData())('my module on real data', () => {
 *     let ctx;
 *     beforeAll(async () => { ctx = await loadNodeContext({ parts: ['elevation', 'roads', 'roadgraph'] }); });
 *     ...
 *   });
 *
 * `loadNodeContext({parts, loadBuildings=false, options, root})` = `createCoreContext` wired to
 * `createFsFetch(<repo>/public)`, so the context has exactly the same shape as the browser one
 * (region, bus, clock, data, grid, elevation, buildings, index, cache, config, requestRender). `parts` is
 * documented in `src/data/createCoreContext.js` (elevation, roads, hospitals, shelters, facilities,
 * landmarks, buildings, or any dataset id such as 'roadgraph' / 'intersections' to preload it into
 * `ctx.data`). Omit `parts` for the default (elevation + facility indexes + roads, no buildings).
 * `loadBuildings:true` also loads every building chunk into `ctx.buildings` (~34 k footprints, a couple of
 * seconds); it is equivalent to adding 'buildings' to `parts`.
 *
 * `hasRealData()` / `hasDataset(id)` / `hasBuildings()` are SYNCHRONOUS so they can feed `describe.skipIf(...)`
 * at collection time. They only report "present", so tests skip cleanly while the data pipeline is still
 * running and become meaningful automatically once `public/geographic_data` is complete. A finished
 * pipeline with missing pieces must make `npm run data:verify` fail, not these tests silently skip - so
 * prefer `skipIf(!hasDataset('x'))` over `skipIf(!hasRealData())` only for genuinely optional data.
 *
 * `sharedNodeContext(opts)` memoises contexts per option set within one test file (vitest isolates module
 * state per file), because loading terrain + roads takes seconds.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCoreContext } from '../../src/data/createCoreContext.js';
import { createFsFetch } from '../../src/data/fsFetch.js';
import { setLogLevel } from '../../src/core/log.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Repository root (absolute). */
export const repoRoot = path.resolve(here, '../..');
/**
 * `<repo>/public` (the directory that plays the web root in tests). The environment variable
 * `PDT_PUBLIC_DIR` overrides it (e.g. to run the suites against another data package).
 */
export const publicDir = process.env.PDT_PUBLIC_DIR ? path.resolve(process.env.PDT_PUBLIC_DIR) : path.join(repoRoot, 'public');
/** `<repo>/public/geographic_data`. */
export const geoDir = path.join(publicDir, 'geographic_data');

/**
 * @param {string} rel path relative to `public/geographic_data`
 * @returns {boolean} whether the file exists
 */
export function hasFile(rel) {
  try {
    return fs.statSync(path.join(geoDir, rel)).isFile();
  } catch {
    return false;
  }
}

/**
 * @returns {object|null} parsed manifest.json, or null when absent/unreadable
 */
export function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(path.join(geoDir, 'manifest.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Whether the data package needed by the headless core is present: manifest with datasets, the terrain
 * package (`terrain/dem.json` + `terrain/dem.bin`) and the road network file.
 * @returns {boolean}
 */
export function hasRealData() {
  const m = readManifest();
  if (!m || !m.datasets || Object.keys(m.datasets).length === 0) return false;
  return hasFile('terrain/dem.json') && hasFile('terrain/dem.bin') && hasDataset('roads');
}

/**
 * Whether dataset `id` is listed in the manifest AND its file exists.
 * @param {string} id
 * @returns {boolean}
 */
export function hasDataset(id) {
  const m = readManifest();
  const e = m && m.datasets && m.datasets[id];
  return !!e && !!e.file && hasFile(e.file);
}

/**
 * Whether `buildings/index.json` exists and at least one chunk file is present.
 * @returns {boolean}
 */
export function hasBuildings() {
  if (!hasDataset('buildings')) return false;
  try {
    const idx = JSON.parse(fs.readFileSync(path.join(geoDir, 'buildings/index.json'), 'utf8'));
    return Array.isArray(idx.chunks) && idx.chunks.length > 0 && hasFile(idx.chunks[0].file);
  } catch {
    return false;
  }
}

/**
 * Build a real headless context from `public/`.
 * @param {{parts?:string[], loadBuildings?:boolean, options?:string|object, root?:string, baseUrl?:string,
 *   quiet?:boolean}} [args] `root` overrides the web-root directory; `quiet` (default true) silences log output
 * @returns {Promise<Awaited<ReturnType<typeof createCoreContext>>>}
 */
export async function loadNodeContext({ parts, loadBuildings = false, options, root, baseUrl = '/geographic_data/', quiet = true } = {}) {
  if (quiet) setLogLevel('silent');
  return createCoreContext({
    fetchImpl: createFsFetch(root || publicDir),
    baseUrl,
    parts,
    loadAllBuildings: loadBuildings || undefined,
    options,
  });
}

const shared = new Map();

/**
 * Memoised {@link loadNodeContext} (per module instance, i.e. per test file).
 * @param {Parameters<typeof loadNodeContext>[0]} [args]
 * @returns {Promise<Awaited<ReturnType<typeof loadNodeContext>>>}
 */
export function sharedNodeContext(args = {}) {
  const key = JSON.stringify({ p: args.parts || null, b: !!args.loadBuildings, o: args.options || null });
  if (!shared.has(key)) shared.set(key, loadNodeContext(args));
  return shared.get(key);
}
