/**
 * Colour tokens and ramps (FOUNDATION) - ARCHITECTURE section 7 palette plus helpers shared by every
 * renderer so risk/depth/traffic colours are consistent across layers, canvas overlays and UI.
 *
 * Colour representations used by the helpers:
 *   - hex string  `'#22c55e'`
 *   - rgb array   `[34, 197, 94]` (0..255, integers; fractional values tolerated on input)
 *   - css string  `'rgb(34,197,94)'` / `'rgba(34,197,94,0.5)'`
 *
 * Ramp `stops` are either an array of colours (hex or rgb array) spaced evenly over t in [0,1], or an
 * array of `{t, color}` objects (t ascending). `rampColor(t, stops)` returns an `[r,g,b]` array (0..255).
 * For hot paths (canvas overlays, per-cell colouring) build a lookup table once with {@link buildRampLUT}.
 *
 * No DOM, no Cesium.
 */

/** UI chrome colours (REQUIREMENTS/ARCH section 7). */
export const UI_COLORS = Object.freeze({
  bg: '#05080f',
  panel: '#0b1220',
  border: '#1b2a44',
  accent: '#22d3ee',
  text: '#e6edf7',
  textDim: '#8ba0c0',
  warn: '#f59e0b',
  danger: '#ef4444',
  ok: '#22c55e',
});

/** Risk level colours LOW..CRITICAL (index == RiskLevel code). */
export const RISK_COLORS = Object.freeze(['#22c55e', '#eab308', '#f97316', '#ef4444', '#c026d3']);

/** Default risk ramp stops: LOW #22c55e -> MODERATE #eab308 -> HIGH #f97316 -> SEVERE #ef4444 -> CRITICAL #c026d3. */
export const RISK_RAMP = Object.freeze([...RISK_COLORS]);

/** Classification badge colours. */
export const CLASSIFICATION_COLORS = Object.freeze({
  REAL: '#38bdf8',
  ESTIMATED: '#fbbf24',
  SIMULATED: '#f472b6',
  CONFIGURED: '#a3a3a3',
});

/** Traffic level colours LOW..BLOCKED (index == TrafficLevel code). */
export const TRAFFIC_COLORS = Object.freeze(['#22c55e', '#eab308', '#f97316', '#ef4444']);

/** Road status colours OPEN, RESTRICTED, BLOCKED (index == RoadStatus code). */
export const ROAD_STATUS_COLORS = Object.freeze(['#38bdf8', '#f59e0b', '#ef4444']);

/** Building damage colours NONE..COLLAPSED (index == DamageState code). */
export const DAMAGE_COLORS = Object.freeze(['#64748b', '#facc15', '#fb923c', '#ef4444', '#a21caf']);

/** Water depth ramp (m of water above ground): shallow cyan -> deep blue -> navy/violet. */
export const DEPTH_RAMP = Object.freeze(['#67e8f9', '#38bdf8', '#2563eb', '#1e3a8a', '#4c1d95']);

/** Population density ramp (low -> high). */
export const POPULATION_RAMP = Object.freeze(['#0f172a', '#1e3a8a', '#0891b2', '#facc15', '#f97316', '#ef4444']);

/** Hypsometric/terrain relief ramp (low coastal land -> higher ground). */
export const ELEVATION_RAMP = Object.freeze(['#0b3d5c', '#1f7a8c', '#7fb069', '#d9c27a', '#b08968', '#e9e4da']);

/** Seismic intensity (MMI) ramp, MMI 3 -> 10. */
export const MMI_RAMP = Object.freeze(['#bfe3ff', '#7ec8ff', '#7fe3a0', '#f5e663', '#f9a73e', '#ef4444', '#a21caf']);

/** Wind speed ramp (m/s), calm -> hurricane force. */
export const WIND_RAMP = Object.freeze(['#a5f3fc', '#34d399', '#facc15', '#f97316', '#ef4444', '#c026d3']);

/** Hazard layer accent colours (one per scenario type). */
export const HAZARD_COLORS = Object.freeze({
  flood: '#38bdf8',
  tsunami: '#06b6d4',
  cyclone: '#a78bfa',
  earthquake: '#f97316',
  landslide: '#b45309',
  evacuation: '#22d3ee',
});

/** Layer-group accent colours used by the layer panel. */
export const GROUP_COLORS = Object.freeze({
  'BASE GEOGRAPHY': '#60a5fa',
  FACILITIES: '#34d399',
  'POPULATION & TRAFFIC': '#fbbf24',
  RISK: '#f97316',
  DISASTER: '#f472b6',
  EVACUATION: '#22d3ee',
});

/**
 * Parse '#rgb' / '#rrggbb' to `[r,g,b]` (0..255). Throws on malformed input.
 * @param {string} hex
 * @returns {number[]}
 */
export function hexToRgb(hex) {
  let h = String(hex).trim();
  if (h[0] === '#') h = h.slice(1);
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`hexToRgb: bad colour "${hex}"`);
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * `[r,g,b]` -> '#rrggbb' (components rounded and clamped).
 * @param {number[]} rgb
 * @returns {string}
 */
export function rgbToHex(rgb) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(rgb[0])}${c(rgb[1])}${c(rgb[2])}`;
}

/**
 * Normalise any colour representation (hex string or rgb array) to `[r,g,b]`.
 * @param {string|number[]} c
 * @returns {number[]}
 */
export function toRgb(c) {
  return typeof c === 'string' ? hexToRgb(c) : [c[0], c[1], c[2]];
}

/**
 * `[r,g,b]` (+ optional alpha 0..1) -> css `rgb()`/`rgba()` string.
 * @param {number[]} rgb
 * @param {number} [alpha] omit for opaque
 * @returns {string}
 */
export function rgbToCss(rgb, alpha) {
  const r = Math.round(rgb[0]);
  const g = Math.round(rgb[1]);
  const b = Math.round(rgb[2]);
  return alpha === undefined || alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${+alpha.toFixed(3)})`;
}

/**
 * Any colour -> css string with optional alpha.
 * @param {string|number[]} c
 * @param {number} [alpha]
 * @returns {string}
 */
export function toCss(c, alpha) {
  return rgbToCss(toRgb(c), alpha);
}

/**
 * Normalise ramp stops to `[{t, rgb}]` with ascending t in [0,1].
 * @param {Array<string|number[]|{t:number,color:string|number[]}>} stops
 * @returns {Array<{t:number, rgb:number[]}>}
 */
export function normalizeStops(stops) {
  if (!stops || stops.length === 0) throw new Error('ramp needs at least one stop');
  const n = stops.length;
  const out = stops.map((s, i) => {
    if (s && typeof s === 'object' && !Array.isArray(s)) return { t: s.t, rgb: toRgb(s.color) };
    return { t: n === 1 ? 0 : i / (n - 1), rgb: toRgb(s) };
  });
  out.sort((a, b) => a.t - b.t);
  return out;
}

/**
 * Colour on a ramp at position `t` (clamped to [0,1]); linear interpolation in sRGB between stops.
 * @param {number} t
 * @param {Array<string|number[]|{t:number,color:string|number[]}>} [stops] default {@link RISK_RAMP}
 * @param {number[]} [out] optional output array (avoids allocation)
 * @returns {number[]} `[r,g,b]` 0..255 (floats; round when writing to ImageData)
 */
export function rampColor(t, stops = RISK_RAMP, out = [0, 0, 0]) {
  const s = normalizedCache.get(stops) || cacheStops(stops);
  const n = s.length;
  if (!(t > 0)) t = 0; // NaN -> 0
  if (t > 1) t = 1;
  if (n === 1 || t <= s[0].t) { out[0] = s[0].rgb[0]; out[1] = s[0].rgb[1]; out[2] = s[0].rgb[2]; return out; }
  if (t >= s[n - 1].t) { const r = s[n - 1].rgb; out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; return out; }
  let i = 1;
  while (i < n - 1 && t > s[i].t) i++;
  const a = s[i - 1];
  const b = s[i];
  const f = (t - a.t) / (b.t - a.t || 1);
  out[0] = a.rgb[0] + (b.rgb[0] - a.rgb[0]) * f;
  out[1] = a.rgb[1] + (b.rgb[1] - a.rgb[1]) * f;
  out[2] = a.rgb[2] + (b.rgb[2] - a.rgb[2]) * f;
  return out;
}

const normalizedCache = new WeakMap();
function cacheStops(stops) {
  const n = normalizeStops(stops);
  if (typeof stops === 'object') normalizedCache.set(stops, n);
  return n;
}

/**
 * Colour on a ramp at `t` as a css string.
 * @param {number} t
 * @param {Array} [stops] default {@link RISK_RAMP}
 * @param {number} [alpha]
 * @returns {string}
 */
export function rampCss(t, stops = RISK_RAMP, alpha) {
  return rgbToCss(rampColor(t, stops), alpha);
}

/**
 * Pre-compute a ramp into a flat lookup table for fast per-cell colouring.
 * `lut[4*k .. 4*k+3]` = r,g,b,a (a = 255) for t = k/(n-1).
 * @param {Array} [stops] default {@link RISK_RAMP}
 * @param {number} [n=256] number of entries
 * @returns {Uint8ClampedArray} length 4*n (RGBA)
 */
export function buildRampLUT(stops = RISK_RAMP, n = 256) {
  const lut = new Uint8ClampedArray(n * 4);
  const tmp = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    rampColor(n === 1 ? 0 : k / (n - 1), stops, tmp);
    lut[4 * k] = tmp[0];
    lut[4 * k + 1] = tmp[1];
    lut[4 * k + 2] = tmp[2];
    lut[4 * k + 3] = 255;
  }
  return lut;
}

/**
 * Hex colour of a risk level (clamped 0..4).
 * @param {number} level RiskLevel code
 * @returns {string}
 */
export function riskColor(level) {
  const i = level | 0;
  return RISK_COLORS[i < 0 ? 0 : i > 4 ? 4 : i];
}

/**
 * `[r,g,b]` of a risk level (clamped 0..4).
 * @param {number} level RiskLevel code
 * @returns {number[]}
 */
export function riskColorRgb(level) {
  return hexToRgb(riskColor(level));
}

/**
 * Continuous risk colour for a score in [0,1], interpolating LOW..CRITICAL anchors placed at the centres of
 * the level bands so a score inside a band is dominated by that level's colour.
 * @param {number} score 0..1
 * @param {number} [alpha]
 * @returns {string} css colour
 */
export function riskScoreCss(score, alpha) {
  return rgbToCss(riskScoreRgb(score), alpha);
}

const RISK_SCORE_STOPS = RISK_COLORS.map((c, i) => ({ t: i * 0.2 + 0.1, color: c }));

/**
 * Continuous risk colour as `[r,g,b]` (see {@link riskScoreCss}).
 * @param {number} score 0..1
 * @param {number[]} [out]
 * @returns {number[]}
 */
export function riskScoreRgb(score, out) {
  return rampColor(score, RISK_SCORE_STOPS, out);
}

/**
 * Colour of a classification badge.
 * @param {string} cls 'REAL'|'ESTIMATED'|'SIMULATED'|'CONFIGURED'
 * @returns {string} hex (neutral grey for unknown values)
 */
export function classificationColor(cls) {
  return CLASSIFICATION_COLORS[cls] || '#a3a3a3';
}
