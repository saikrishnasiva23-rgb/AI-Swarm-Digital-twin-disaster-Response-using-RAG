/**
 * dem-tiles.mjs — polite, resumable downloader for AWS Terrain Tiles (Terrarium PNG).
 *
 * Owner: DATA-DEM.
 *
 * Behaviour (docs/ARCHITECTURE.md §5.7b: idempotent, never re-download when cached, `--refresh` forces):
 *  - raw PNGs are cached at  <cacheDir>/<z>/<x>/<y>.png  and are NEVER refetched when a valid PNG exists;
 *  - a tile that the server reports as non-existent (HTTP 404/403 from the S3 bucket) is recorded with an
 *    empty marker file  <y>.missing  so it is not asked for again (the resampler then treats it as NODATA
 *    and the gap is filled + counted explicitly);
 *  - at most `concurrency` (<= 6) requests are in flight; transient failures (network errors, 5xx, 429,
 *    truncated / non-PNG bodies) are retried with exponential back-off + jitter; if a tile still cannot be
 *    obtained the function throws, so a DEM is never silently built with holes caused by a flaky network;
 *  - downloads go to a temp file and are renamed on success, so an interrupted run never leaves a half PNG.
 */
import fs from 'node:fs';
import path from 'node:path';
import { tileUrl } from './dem-grid.mjs';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const MAX_CONCURRENCY = 6;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** True if `file` exists and starts with the PNG signature (cheap integrity check of the cache). */
function isValidPngFile(file) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(8);
      const n = fs.readSync(fd, head, 0, 8, 0);
      const size = fs.fstatSync(fd).size;
      return n === 8 && head.equals(PNG_SIGNATURE) && size > 100;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/** Absolute path of a cached tile PNG. */
export function tilePath(cacheDir, z, x, y) {
  return path.join(cacheDir, String(z), String(x), `${y}.png`);
}

function missingMarkerPath(cacheDir, z, x, y) {
  return path.join(cacheDir, String(z), String(x), `${y}.missing`);
}

/**
 * Fetch one tile body with retries.
 * @returns {Promise<Buffer|null>} PNG bytes, or null if the tile does not exist on the server.
 */
async function fetchTile(url, userAgent, { retries = 6, timeoutMs = 30000 } = {}) {
  let lastErr = null;
  let missingHits = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': userAgent, Accept: 'image/png,*/*' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404 || res.status === 403) {
        // The elevation-tiles-prod bucket answers 403/404 for keys that do not exist. Confirm once.
        missingHits++;
        if (missingHits >= 2) return null;
        await sleep(500);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > 0 && declared !== buf.length) {
        throw new Error(`truncated body (${buf.length}/${declared} bytes)`);
      }
      if (buf.length < 100 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('body is not a PNG');
      return buf;
    } catch (err) {
      lastErr = err;
      if (attempt === retries) break;
      const backoff = Math.min(30000, 1000 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
      await sleep(backoff);
    }
  }
  throw new Error(`failed to fetch ${url}: ${lastErr ? lastErr.message : 'unknown error'}`);
}

/**
 * Ensure every tile of `range` is available in the cache.
 * @param {object} opts
 * @param {{z:number,xMin:number,xMax:number,yMin:number,yMax:number}} opts.range
 * @param {string} opts.template   URL template with {z}/{x}/{y}
 * @param {string} opts.cacheDir   e.g. data-raw/terrain/tiles
 * @param {string} opts.userAgent
 * @param {number} [opts.concurrency=4] clamped to 1..6
 * @param {boolean} [opts.refresh=false] ignore the cache and refetch everything
 * @param {(msg:string)=>void} [opts.log]
 * @returns {Promise<{tiles:Map<string,string|null>, cached:number, downloaded:number, missing:number, bytes:number, missingList:string[]}>}
 *   `tiles` maps "x,y" -> absolute PNG path, or null for a tile that does not exist on the server.
 */
export async function ensureTiles({ range, template, cacheDir, userAgent, concurrency = 4, refresh = false, log = () => {} }) {
  const conc = Math.max(1, Math.min(MAX_CONCURRENCY, Math.floor(concurrency)));
  const jobs = [];
  for (let y = range.yMin; y <= range.yMax; y++) for (let x = range.xMin; x <= range.xMax; x++) jobs.push({ x, y });

  const tiles = new Map();
  const result = { tiles, cached: 0, downloaded: 0, missing: 0, bytes: 0, missingList: [] };
  let next = 0;
  let done = 0;
  let firstError = null;

  const worker = async () => {
    while (!firstError) {
      const i = next++;
      if (i >= jobs.length) return;
      const { x, y } = jobs[i];
      const key = `${x},${y}`;
      const png = tilePath(cacheDir, range.z, x, y);
      const marker = missingMarkerPath(cacheDir, range.z, x, y);
      try {
        if (!refresh && isValidPngFile(png)) {
          tiles.set(key, png);
          result.cached++;
          result.bytes += fs.statSync(png).size;
        } else if (!refresh && fs.existsSync(marker)) {
          tiles.set(key, null);
          result.missing++;
          result.missingList.push(`${range.z}/${x}/${y}`);
        } else {
          const buf = await fetchTile(tileUrl(template, range.z, x, y), userAgent);
          fs.mkdirSync(path.dirname(png), { recursive: true });
          if (buf === null) {
            fs.writeFileSync(marker, '');
            try { fs.rmSync(png, { force: true }); } catch { /* ignore */ }
            tiles.set(key, null);
            result.missing++;
            result.missingList.push(`${range.z}/${x}/${y}`);
          } else {
            const tmp = `${png}.${process.pid}.tmp`;
            fs.writeFileSync(tmp, buf);
            fs.renameSync(tmp, png);
            try { fs.rmSync(marker, { force: true }); } catch { /* ignore */ }
            tiles.set(key, png);
            result.downloaded++;
            result.bytes += buf.length;
          }
        }
      } catch (err) {
        firstError = err;
        return;
      }
      done++;
      if (done % 50 === 0 || done === jobs.length) log(`tiles ${done}/${jobs.length} (cached ${result.cached}, downloaded ${result.downloaded}, missing ${result.missing})`);
    }
  };

  await Promise.all(Array.from({ length: conc }, worker));
  if (firstError) throw firstError;
  return result;
}
