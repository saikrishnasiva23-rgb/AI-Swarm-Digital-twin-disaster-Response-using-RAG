/**
 * scripts/lib/overpass.mjs  --  robust, cached, one-at-a-time Overpass API client (Node ESM, no dependencies)
 *
 * OWNER: DATA-FETCH.  Used by scripts/fetch-osm.mjs.
 *
 * Design (see docs/ARCHITECTURE.md section 5.7b):
 *  - POST form field `data=` with a User-Agent taken from config/region.json (overpass-api.de answers 406 without
 *    one) and `Accept: *\/*`.
 *  - Success is decided by the BODY, not the status: Overpass often answers HTTP 200 with an HTML/XML page that
 *    contains "runtime error", "rate_limited", "timeout" or "too busy", or with JSON whose `remark` says
 *    "runtime error ... Query timed out". All of those are failures and are retried.
 *  - ONE query at a time (module-level mutex), >= 6.5 s pause after every successful query, and (where the mirror
 *    exposes it) /api/status slot information is honoured before a query is sent.
 *  - Exponential back-off with jitter 15 s -> 120 s PER MIRROR (a mirror that just failed rests, the next attempt goes
 *    to whichever live mirror is ready first = mirror rotation; >= 3 s between any two attempts), >= 6 attempts (default 10). Mirrors that never
 *    answer (connection errors / client time-outs / mirrors that hold no data for the region) are detected by a
 *    one-off concurrent probe at first use and skipped (re-probed only if every mirror is dead or after 20 min).
 *  - Every successful response is cached as data-raw/overpass/<cacheKey>.json (compact re-serialisation of the
 *    exact Overpass JSON, written atomically) plus a small JSON sidecar <cacheKey>.meta (mirror, query, timing; no .json extension so that
 *    globbing `<dataset>__*.json` only ever matches data files).
 *    If the cache file exists and `refresh` is false the function returns it WITHOUT any network call, so the
 *    fetch script is resumable.
 *  - Failures are typed (OverpassError.kind): 'bad-query' (HTTP 400/parse error - never retried), 'memory'
 *    (server ran out of memory / maxsize - deterministic, fails after 2 tries), 'timeout' (server-side "Query
 *    timed out", fails after 3 tries so the caller can split the bbox) and 'exhausted' (all attempts used).
 *
 * Environment: OVERPASS_CACHE_DIR overrides the cache directory (used for scratch experiments only).
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REGION = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'region.json'), 'utf8'));
export const CACHE_DIR = path.resolve(process.env.OVERPASS_CACHE_DIR || path.join(ROOT, 'data-raw', 'overpass'));

const UA = REGION.overpass.userAgent;
const MIN_PAUSE_MS = 6500; // >= 6 s between successful queries (project rule)
const BACKOFF_MIN_S = 15;
const BACKOFF_MAX_S = 120;
const DEFAULT_ATTEMPTS = 10;
const MIN_ATTEMPT_GAP_MS = 3000; // never fire two attempts (any mirror) closer than this
const PROBE_TIMEOUT_MS = 40000;
const DEAD_COOLDOWN_MS = 20 * 60 * 1000; // doubles each time a mirror is declared dead again (max 3 h)

/** Typed Overpass failure. kind: 'bad-query' | 'memory' | 'timeout' | 'exhausted'. */
export class OverpassError extends Error {
  constructor(message, kind, extra = {}) {
    super(message);
    this.name = 'OverpassError';
    this.kind = kind;
    Object.assign(this, extra);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hostOf = (url) => new URL(url).host;
const statusUrl = (url) => url.replace(/\/interpreter\/?$/, '/status');

const endpoints = REGION.overpass.endpoints.map((url) => ({
  url,
  host: hostOf(url),
  hardFails: 0, // consecutive "no answer at all" failures
  deadUntil: 0,
  failStreak: 0, // consecutive failures of THIS mirror -> its own exponential back-off exponent
  nextAt: 0, // earliest time this mirror may be tried again (per-mirror back-off)
  deadCount: 0, // how many times in a row the mirror was declared dead (cool-down doubles)
  wasDead: false, // re-probed (not used for a real query) once its cool-down expires
  ok: 0,
  fail: 0,
  lastError: null,
}));
let probed = false;
let lastSuccessAt = 0;
let lastAttemptEndAt = 0;
let queue = Promise.resolve();

/** Path of the cached raw response for a key. */
export function cachePathFor(cacheKey) {
  return path.join(CACHE_DIR, `${cacheKey}.json`);
}
/** True if a cache file exists for the key. */
export function hasCache(cacheKey) {
  return fs.existsSync(cachePathFor(cacheKey));
}
/** Snapshot of mirror health (for logs / manifest). */
export function endpointStatus() {
  return endpoints.map((e) => ({ url: e.url, ok: e.ok, fail: e.fail, dead: e.deadUntil > Date.now(), lastError: e.lastError }));
}

function markDead(ep, why) {
  ep.deadCount++;
  ep.wasDead = true;
  ep.lastError = why;
  ep.deadUntil = Date.now() + Math.min(3 * 3600e3, DEAD_COOLDOWN_MS * 2 ** (ep.deadCount - 1));
}

function backoffMs(streak, kindHint) {
  let base = Math.min(BACKOFF_MAX_S, BACKOFF_MIN_S * 2 ** (streak - 1));
  if (kindHint === 'rate') base = Math.max(base, 45);
  return Math.round(base * (0.7 + 0.6 * Math.random()) * 1000);
}

/** Map a server error text to a failure kind. "Dispatcher_Client / too busy" is load (retry), NOT a heavy query. */
function classifyText(t) {
  if (/rate_limited|rate.?limit|too many requests/i.test(t)) return 'rate';
  if (/Dispatcher_Client|too busy|slot/i.test(t)) return 'busy';
  if (/out of memory|maxsize/i.test(t)) return 'memory';
  if (/Query timed out|timed out in/i.test(t)) return 'timeout';
  return 'busy';
}

/** Classify a response body/status. Returns {ok:true,json} or {ok:false,kind,message}. */
function judge(status, text) {
  const head = text.slice(0, 2000);
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{')) {
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return { ok: false, kind: 'truncated', message: `invalid/truncated JSON (${e.message.slice(0, 60)}), ${text.length} bytes` };
    }
    if (json && typeof json.remark === 'string' && /runtime error|timed out|out of memory|too busy|rate.?limit/i.test(json.remark)) {
      const r = json.remark;
      return { ok: false, kind: classifyText(r), message: `remark: ${r.slice(0, 160)}` };
    }
    if (!json || !Array.isArray(json.elements)) return { ok: false, kind: 'invalid', message: 'JSON without elements[]' };
    if (status >= 400) return { ok: false, kind: 'busy', message: `HTTP ${status} with JSON body` };
    return { ok: true, json };
  }
  // XML/HTML error page (often served with HTTP 200!)
  const err = head.match(/<strong[^>]*>Error<\/strong>\s*:?\s*([^<]{0,200})/i);
  const msg = (err ? err[1] : head.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim().slice(0, 200);
  if (/parse error|static error|syntax error|unknown (type|statement)|expected/i.test(msg) && (status === 400 || /line \d+/.test(msg))) {
    return { ok: false, kind: 'bad-query', message: msg };
  }
  if (status === 429) return { ok: false, kind: 'rate', message: msg || 'HTTP 429 rate limited' };
  if (/runtime error|rate_limited|timeout|timed out|too busy|out of memory|maxsize/i.test(head)) return { ok: false, kind: classifyText(head), message: msg || `HTTP ${status}` };
  if (status === 400) return { ok: false, kind: 'bad-query', message: msg || 'HTTP 400' };
  return { ok: false, kind: 'busy', message: `HTTP ${status}: ${msg || 'non-JSON body'}` };
}

async function postQuery(ep, ql, clientTimeoutMs) {
  const res = await fetch(ep.url, {
    method: 'POST',
    headers: { 'User-Agent': UA, Accept: '*/*', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: 'data=' + encodeURIComponent(ql),
    signal: AbortSignal.timeout(clientTimeoutMs),
  });
  const text = await res.text();
  return { status: res.status, text };
}

/** One concurrent probe of every mirror with a tiny query that must return >= 1 real Puducherry element. */
async function probeAll(only = null) {
  const c = REGION.center;
  const ql = `[out:json][timeout:20];way(around:300,${c.lat},${c.lon})[highway];out ids 3;`;
  const list = only || endpoints;
  await Promise.all(
    list.map(async (ep) => {
      const t0 = Date.now();
      try {
        const { status, text } = await postQuery(ep, ql, PROBE_TIMEOUT_MS);
        const j = judge(status, text);
        if (j.ok && j.json.elements.length >= 1) {
          ep.deadUntil = 0;
          ep.hardFails = 0;
          ep.deadCount = 0;
          ep.wasDead = false;
          console.log(`[overpass] probe ${ep.host}: alive (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
        } else if (j.ok) {
          markDead(ep, 'holds no data for the study region');
          console.log(`[overpass] probe ${ep.host}: SKIP (returned 0 elements for the study centre)`);
        } else {
          // an answer, but an error body: busy, not dead. keep it in rotation.
          ep.deadUntil = 0;
          ep.wasDead = false;
          console.log(`[overpass] probe ${ep.host}: answers but busy (${j.kind}: ${j.message.slice(0, 80)})`);
        }
      } catch (e) {
        markDead(ep, String(e.cause?.code || e.message));
        console.log(`[overpass] probe ${ep.host}: DEAD, skipping (${ep.lastError}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
      }
    }),
  );
  probed = true;
}

async function pickEndpoint(onlyHosts = null) {
  if (!probed) await probeAll();
  const stale = endpoints.filter((e) => e.wasDead && e.deadUntil <= Date.now());
  if (stale.length) {
    console.log(`[overpass] re-probing mirrors whose dead cool-down expired: ${stale.map((e) => e.host).join(', ')}`);
    await probeAll(stale);
  }
  const now = Date.now();
  const allowed = (e) => !onlyHosts || onlyHosts.includes(e.host);
  let live = endpoints.filter((e) => e.deadUntil <= now && allowed(e));
  if (!live.length) {
    console.log('[overpass] every mirror is marked dead - re-probing all');
    await probeAll();
    live = endpoints.filter((e) => e.deadUntil <= Date.now() && allowed(e));
    if (!live.length) throw new OverpassError('no Overpass mirror is reachable', 'exhausted');
  }
  // per-mirror back-off: take the live mirror that becomes available first (ties: fewest failures, then config order)
  return live.slice().sort((a, b) => a.nextAt - b.nextAt || a.failStreak - b.failStreak)[0];
}

/** Honour /api/status: wait until a slot is available (best effort, ignores mirrors without that page). */
async function waitForSlot(ep, label) {
  for (let i = 0; i < 8; i++) {
    let text;
    try {
      const r = await fetch(statusUrl(ep.url), { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(10000) });
      text = await r.text();
    } catch {
      return;
    }
    const m = text.match(/(\d+)\s+slots?\s+available\s+now/i);
    if (!m || Number(m[1]) > 0) return;
    const waits = [...text.matchAll(/in\s+(\d+)\s+seconds?/gi)].map((x) => Number(x[1]));
    const w = Math.min(90, (waits.length ? Math.min(...waits) : 10) + 1);
    console.log(`[overpass] ${label}: no free slot on ${ep.host}, waiting ${w}s`);
    await sleep(w * 1000);
  }
}

function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

async function networkFetch(ql, key, label, opts) {
  const maxAttempts = Math.max(6, opts.maxAttempts ?? DEFAULT_ATTEMPTS);
  const timeoutSec = opts.timeoutSec ?? 180;
  const counts = { memory: 0, timeout: 0 };
  let attempt = 0;
  let last = null;
  while (attempt < maxAttempts) {
    const ep = await pickEndpoint(opts.mirrorHosts || null);
    attempt++;
    const wait = Math.max(ep.nextAt, lastAttemptEndAt + MIN_ATTEMPT_GAP_MS, lastSuccessAt + MIN_PAUSE_MS + Math.random() * 1200) - Date.now();
    if (wait > 0) await sleep(wait);
    await waitForSlot(ep, label);
    const t0 = Date.now();
    let verdict;
    let hard = false;
    try {
      const { status, text } = await postQuery(ep, ql, timeoutSec * 1000 + 45000);
      verdict = judge(status, text);
      if (verdict.ok) {
        const n = verdict.json.elements.length;
        if (opts.minElements && n < opts.minElements) {
          verdict = { ok: false, kind: 'suspect', message: `only ${n} elements (expected >= ${opts.minElements})` };
        }
      }
      if (verdict.ok) {
        const sec = (Date.now() - t0) / 1000;
        ep.ok++;
        ep.hardFails = 0;
        ep.failStreak = 0;
        ep.nextAt = 0;
        lastSuccessAt = Date.now();
        lastAttemptEndAt = lastSuccessAt;
        return { json: verdict.json, mirror: ep.url, seconds: sec, attempts: attempt };
      }
    } catch (e) {
      hard = true;
      verdict = { ok: false, kind: 'network', message: String(e.cause?.code ?? (e.name === 'TimeoutError' ? 'client timeout' : e.message)).slice(0, 120) };
    }
    // ---- failure bookkeeping
    lastAttemptEndAt = Date.now();
    ep.fail++;
    ep.failStreak++;
    ep.lastError = `${verdict.kind}: ${verdict.message}`;
    if (hard) {
      ep.hardFails++;
      if (ep.hardFails >= 2) {
        markDead(ep, 'network failures');
        console.log(`[overpass] ${ep.host} marked dead for ${Math.round((ep.deadUntil - Date.now()) / 60000)} min (2 consecutive network failures)`);
      }
    } else ep.hardFails = 0;
    last = verdict;
    const sec = ((Date.now() - t0) / 1000).toFixed(0);
    if (verdict.kind === 'bad-query') throw new OverpassError(`${key}: query rejected by server: ${verdict.message}`, 'bad-query', { key });
    if (verdict.kind === 'memory' && ++counts.memory >= 2) throw new OverpassError(`${key}: server out of memory/maxsize: ${verdict.message}`, 'memory', { key });
    if (verdict.kind === 'timeout' && ++counts.timeout >= 3) throw new OverpassError(`${key}: server-side timeout x3: ${verdict.message}`, 'timeout', { key });
    if (attempt >= maxAttempts) break;
    const delay = backoffMs(ep.failStreak, verdict.kind);
    ep.nextAt = Date.now() + delay; // this mirror rests for `delay`; the next attempt goes to whichever live mirror is ready first (mirror rotation)
    const nxt = endpoints.filter((e) => e.deadUntil <= Date.now() && (!opts.mirrorHosts || opts.mirrorHosts.includes(e.host))).sort((a, b) => a.nextAt - b.nextAt)[0];
    const inS = Math.max(0, Math.round((Math.max(nxt ? nxt.nextAt : 0, lastAttemptEndAt + MIN_ATTEMPT_GAP_MS) - Date.now()) / 1000));
    console.log(`[overpass] ${key}: attempt ${attempt}/${maxAttempts} failed on ${ep.host} after ${sec}s (${verdict.kind}: ${verdict.message.slice(0, 110)}) - ${ep.host} rests ${Math.round(delay / 1000)}s, next attempt on ${nxt ? nxt.host : '?'} in ${inS}s`);
  }
  throw new OverpassError(`${key}: gave up after ${maxAttempts} attempts; last: ${last?.kind}: ${last?.message}`, 'exhausted', { key });
}

/**
 * Run an Overpass QL query (or return the cached result).
 * @param {string} ql  Overpass QL. If it does not start with "[" a `[out:json][timeout:N];` header is prepended.
 * @param {object} opts
 * @param {string} opts.cacheKey   file stem under data-raw/overpass/ (required)
 * @param {boolean} [opts.refresh=false]  ignore an existing cache file
 * @param {string} [opts.label]    human label for logs
 * @param {number} [opts.timeoutSec=180]  server-side [timeout:] (and client timeout = this + 45 s)
 * @param {string[]} [opts.mirrorHosts]  restrict to these mirror hostnames (e.g. ['overpass-api.de']) - used for cross-checks
 * @param {number} [opts.maxAttempts=10]  >= 6 (attempts across all mirrors)
 * @param {number} [opts.minElements=0]   treat fewer elements as a failure (suspiciously empty answers)
 * @param {(json:object)=>object} [opts.transform]  lossless post-processing applied BEFORE caching (documented in the sidecar)
 * @param {string} [opts.transformName]   name recorded in <cacheKey>.meta when a transform is used
 * @returns {Promise<object>} parsed Overpass JSON ({version, generator, osm3s, elements:[...]})
 */
export async function overpass(ql, opts = {}) {
  const { cacheKey, refresh = false, label = opts.cacheKey } = opts;
  if (!cacheKey || /[\\/]/.test(cacheKey)) throw new Error('overpass(): cacheKey is required and must be a plain file stem');
  const file = cachePathFor(cacheKey);
  if (!refresh && fs.existsSync(file)) {
    try {
      const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (cached && Array.isArray(cached.elements)) return cached;
      console.log(`[overpass] ${cacheKey}: cache file invalid (no elements[]) - refetching`);
    } catch {
      console.log(`[overpass] ${cacheKey}: cache file corrupt - refetching`);
    }
  }
  const timeoutSec = opts.timeoutSec ?? 180;
  const query = ql.trimStart().startsWith('[') ? ql : `[out:json][timeout:${timeoutSec}];\n${ql}`;
  // ONE query at a time: chain onto a module-level queue.
  const run = queue.then(() => networkFetch(query, cacheKey, label, opts));
  queue = run.then(() => {}, () => {});
  const { json: rawJson, mirror, seconds, attempts } = await run;
  const json = opts.transform ? opts.transform(rawJson) || rawJson : rawJson;
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  const text = JSON.stringify(json);
  writeAtomic(file, text);
  writeAtomic(
    path.join(CACHE_DIR, `${cacheKey}.meta`),
    JSON.stringify({ cacheKey, label, fetchedAt: new Date().toISOString(), mirror, seconds: Math.round(seconds * 10) / 10, attempts, elements: json.elements.length, bytes: text.length, osmBase: json.osm3s?.timestamp_osm_base ?? null, transform: opts.transform ? opts.transformName || 'custom' : null, query }, null, 1),
  );
  console.log(`[overpass] ${cacheKey}  ${json.elements.length} elements  ${seconds.toFixed(1)}s  ${(text.length / 1048576).toFixed(2)} MB  ${hostOf(mirror)}`);
  return json;
}
