/**
 * Runtime options from URL parameters (FOUNDATION) -> `ctx.config`.
 *
 * `parseOptions(search)` accepts a query string (`'?quality=low&nointro'`), a `URLSearchParams`, or a plain
 * object of the same keys, and returns a fully-populated, frozen-shape config object. Unknown keys are
 * ignored; invalid values fall back to defaults (never throws). It is pure: no DOM, no `location` access
 * (the caller passes `location.search`).
 *
 * Recognised parameters (boolean flags: present with no value, `1`, `true`, `yes`, `on` => true; `0`, `false`,
 * `no`, `off` => false):
 *   quality=low|medium|high   rendering budget preset (default medium) -> `quality`, `qualityPreset`
 *   exag=<0.1..10>            terrain vertical exaggeration, visual only (alias: exaggeration;
 *                             default `region.terrain.defaultExaggeration`)
 *   nointro                   skip the cinematic intro
 *   scenario=<type>           auto-start: flood|earthquake|cyclone|landslide|tsunami -> `scenario`
 *   autoplay / play           start playing once the scenario has loaded (default true when scenario is set)
 *   speed=<0.25..16>          initial playback speed multiplier
 *   bridge=<ws://host:port>   optional WebSocket bridge URL (ws:// or wss:// only) -> `bridge`
 *   basemap=dark|satellite|streets|vector   (aliases: tactical->dark, osm->streets, none->vector)
 *   layers=a,b,c              exact set of visible layer ids (others hidden; not persisted)
 *   hide=a,b                  layer ids to hide at start (not persisted)
 *   buildings=<n>|all         cap on rendered/loaded building footprints (default: preset value)
 *   debug                     verbose logging + debug HUD hooks -> `debug` object
 *   stats                     show FPS/stat overlay -> `debug.stats`
 *   nowebgl                   force the "3D unavailable" fallback screen (testing) -> `nowebgl`
 *   seed=<int>                global seed for seeded helpers that accept one (default 1)
 *
 * Quality presets are advisory budgets read by RENDER-CORE / RENDER-BASE (resolution scale, MSAA, FXAA,
 * how far around the camera building chunks stay visible, road detail ...).
 */
import { DEFAULT_EXAGGERATION } from './region.js';
import { SCENARIO_TYPES } from './enums.js';

/** Quality presets (advisory). `chunkRadiusDeg` = building chunk visibility radius around the camera target. */
export const QUALITY_PRESETS = Object.freeze({
  low: Object.freeze({
    name: 'low', resolutionScale: 0.75, msaaSamples: 1, fxaa: false, maxBuildings: 25000, chunkRadiusDeg: 0.03,
    roadMinTier: 4, roadSegmentCap: 15000, maxScreenSpaceError: 4, overlayUpdateHz: 2,
  }),
  medium: Object.freeze({
    name: 'medium', resolutionScale: 1.0, msaaSamples: 1, fxaa: true, maxBuildings: 45000, chunkRadiusDeg: 0.06,
    roadMinTier: 5, roadSegmentCap: 30000, maxScreenSpaceError: 2, overlayUpdateHz: 3,
  }),
  high: Object.freeze({
    name: 'high', resolutionScale: 1.0, msaaSamples: 4, fxaa: true, maxBuildings: 60000, chunkRadiusDeg: 0.12,
    roadMinTier: 5, roadSegmentCap: 40000, maxScreenSpaceError: 1.5, overlayUpdateHz: 4,
  }),
});

/** Legal quality names. */
export const QUALITY_NAMES = Object.freeze(['low', 'medium', 'high']);
/** Legal basemap keys. */
export const BASEMAP_KEYS = Object.freeze(['dark', 'satellite', 'streets', 'vector']);

const BASEMAP_ALIASES = { tactical: 'dark', osm: 'streets', street: 'streets', none: 'vector', imagery: 'satellite' };
const TRUE_RE = /^(1|true|yes|on|)$/i;
const FALSE_RE = /^(0|false|no|off)$/i;

/**
 * Normalise the accepted input forms to a `Map`-like `get/has`.
 * @param {string|URLSearchParams|Object|null|undefined} search
 * @returns {{get:(k:string)=>string|null, has:(k:string)=>boolean}}
 */
function toParams(search) {
  if (search == null) return new URLSearchParams('');
  if (typeof search === 'string') return new URLSearchParams(search.charAt(0) === '?' ? search.slice(1) : search);
  if (typeof URLSearchParams !== 'undefined' && search instanceof URLSearchParams) return search;
  if (typeof search === 'object') {
    const m = new Map();
    for (const k of Object.keys(search)) {
      const v = search[k];
      m.set(k, v === true ? '' : v === false || v == null ? 'false' : String(v));
    }
    return { get: (k) => (m.has(k) ? m.get(k) : null), has: (k) => m.has(k) };
  }
  return new URLSearchParams('');
}

/**
 * @param {{get:Function,has:Function}} p
 * @param {string[]} keys parameter names (first present wins)
 * @param {boolean} dflt
 * @returns {boolean}
 */
function flag(p, keys, dflt) {
  for (const k of keys) {
    if (!p.has(k)) continue;
    const v = p.get(k);
    if (v == null) continue;
    if (TRUE_RE.test(v)) return true;
    if (FALSE_RE.test(v)) return false;
    return dflt;
  }
  return dflt;
}

/**
 * @param {{get:Function,has:Function}} p
 * @param {string[]} keys
 * @param {number} dflt
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function num(p, keys, dflt, lo, hi) {
  for (const k of keys) {
    if (!p.has(k)) continue;
    const v = Number.parseFloat(p.get(k));
    if (Number.isFinite(v)) return Math.min(hi, Math.max(lo, v));
  }
  return dflt;
}

/**
 * Comma-separated list -> trimmed non-empty entries (layer ids are case-sensitive, so no case folding).
 * @param {string|null} s
 * @returns {string[]|null}
 */
function list(s) {
  if (s == null || s === '') return null;
  const out = s.split(',').map((x) => x.trim()).filter(Boolean);
  return out.length ? out : null;
}

/**
 * Parse URL parameters into the runtime config (`ctx.config`).
 * @param {string|URLSearchParams|Object} [search] e.g. `location.search`
 * @returns {{
 *   quality:string, qualityPreset:object, exaggeration:number, nointro:boolean,
 *   scenario:string|null, autoplay:boolean, speed:number, bridge:string|null, basemap:string,
 *   layers:string[]|null, hide:string[]|null, maxBuildings:number,
 *   debug:{enabled:boolean, stats:boolean, logLevel:string}, seed:number
 * }}
 */
export function parseOptions(search) {
  const p = toParams(search);

  let quality = (p.get('quality') || '').toLowerCase();
  if (!QUALITY_NAMES.includes(quality)) quality = 'medium';
  const preset = QUALITY_PRESETS[quality];

  const scenarioRaw = (p.get('scenario') || '').toLowerCase();
  const scenario = SCENARIO_TYPES.includes(scenarioRaw) ? scenarioRaw : null;

  let basemap = (p.get('basemap') || '').toLowerCase();
  basemap = BASEMAP_ALIASES[basemap] || basemap;
  if (!BASEMAP_KEYS.includes(basemap)) basemap = 'dark';

  const bridgeRaw = p.get('bridge');
  const bridge = bridgeRaw && /^wss?:\/\/[^\s]+$/i.test(bridgeRaw) ? bridgeRaw : null;

  let maxBuildings = preset.maxBuildings;
  const bRaw = p.get('buildings');
  if (bRaw && /^all$/i.test(bRaw)) maxBuildings = Infinity;
  else if (bRaw && Number.isFinite(Number.parseInt(bRaw, 10))) maxBuildings = Math.max(0, Number.parseInt(bRaw, 10));

  const debugOn = flag(p, ['debug'], false);

  return {
    quality,
    qualityPreset: preset,
    exaggeration: num(p, ['exag', 'exaggeration'], DEFAULT_EXAGGERATION, 0.1, 10),
    nointro: flag(p, ['nointro'], false),
    scenario,
    autoplay: flag(p, ['autoplay', 'play'], scenario !== null),
    speed: num(p, ['speed'], 1, 0.25, 16),
    bridge,
    basemap,
    layers: list(p.get('layers')),
    hide: list(p.get('hide')),
    maxBuildings,
    debug: { enabled: debugOn, stats: flag(p, ['stats'], false), logLevel: debugOn ? 'debug' : 'warn' },
    seed: Math.trunc(num(p, ['seed'], 1, 0, 2 ** 31 - 1)),
    nowebgl: flag(p, ['nowebgl'], false),
  };
}

/**
 * Fill a partial options object (as passed to `createCoreContext({options})`) with defaults by routing it
 * through {@link parseOptions}. Already-complete configs (having `qualityPreset`) are returned as-is.
 * @param {string|URLSearchParams|Object|null|undefined} options
 * @returns {ReturnType<typeof parseOptions>}
 */
export function resolveOptions(options) {
  if (options && typeof options === 'object' && !(typeof URLSearchParams !== 'undefined' && options instanceof URLSearchParams)
    && options.qualityPreset && options.exaggeration != null) {
    return options;
  }
  return parseOptions(options);
}
