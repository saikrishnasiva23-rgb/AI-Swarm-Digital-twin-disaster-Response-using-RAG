/**
 * Leveled logger (FOUNDATION). Replaces `console.log` spam across the code base.
 *
 *   import { log, createLogger } from '../core/log.js';
 *   log.warn('ElevationModel', 'surface mask missing, deriving from elevation');
 *   const L = createLogger('flood'); L.debug('step', n);
 *
 * Levels: debug < info < warn < error < silent. Default threshold is `warn` (quiet). `?debug` sets `debug`
 * (see `config/options.js`). Entries that pass the threshold are written to the console (when enabled) and
 * kept in a small ring buffer that the UI feed console / tests can read. No DOM, no Cesium.
 */

/** Numeric severity of each level. */
export const LOG_LEVELS = Object.freeze({ debug: 10, info: 20, warn: 30, error: 40, silent: 99 });

const BUFFER_MAX = 300;
let threshold = LOG_LEVELS.warn;
let toConsole = true;
const buffer = [];
const subscribers = new Set();

/**
 * Set the minimum level that is emitted.
 * @param {'debug'|'info'|'warn'|'error'|'silent'} level
 */
export function setLogLevel(level) {
  if (!(level in LOG_LEVELS)) throw new Error(`setLogLevel: unknown level "${level}"`);
  threshold = LOG_LEVELS[level];
}

/**
 * Current minimum level name.
 * @returns {string}
 */
export function getLogLevel() {
  for (const k of Object.keys(LOG_LEVELS)) if (LOG_LEVELS[k] === threshold) return k;
  return 'warn';
}

/**
 * Enable/disable writing to the console (the ring buffer and subscribers still receive entries).
 * @param {boolean} enabled
 */
export function setLogConsole(enabled) {
  toConsole = !!enabled;
}

/**
 * Recent log entries (oldest first).
 * @returns {Array<{t:number, level:string, source:string, message:string}>}
 */
export function getLogBuffer() {
  return buffer.slice();
}

/** Clear the ring buffer. */
export function clearLogBuffer() {
  buffer.length = 0;
}

/**
 * Subscribe to emitted entries.
 * @param {(entry:{t:number, level:string, source:string, message:string})=>void} cb
 * @returns {() => void} unsubscribe
 */
export function onLog(cb) {
  subscribers.add(cb);
  return () => subscribers.delete(cb);
}

function fmt(a) {
  if (typeof a === 'string') return a;
  if (a instanceof Error) return a.message;
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

function emit(level, source, args) {
  const sev = LOG_LEVELS[level];
  if (sev < threshold) return;
  const entry = { t: Date.now(), level, source, message: args.map(fmt).join(' ') };
  buffer.push(entry);
  if (buffer.length > BUFFER_MAX) buffer.shift();
  if (toConsole && typeof console !== 'undefined') {
    const fn = level === 'debug' ? console.debug : level === 'info' ? console.info : level === 'warn' ? console.warn : console.error;
    fn.call(console, `[${source}]`, ...args);
  }
  for (const cb of subscribers) {
    try {
      cb(entry);
    } catch {
      /* a broken subscriber must never break logging */
    }
  }
}

/** Global logger: `log.warn(source, ...args)`. */
export const log = Object.freeze({
  /** @param {string} source @param {...*} args */
  debug: (source, ...args) => emit('debug', source, args),
  /** @param {string} source @param {...*} args */
  info: (source, ...args) => emit('info', source, args),
  /** @param {string} source @param {...*} args */
  warn: (source, ...args) => emit('warn', source, args),
  /** @param {string} source @param {...*} args */
  error: (source, ...args) => emit('error', source, args),
});

/**
 * Logger bound to a source name.
 * @param {string} source
 * @returns {{debug:Function, info:Function, warn:Function, error:Function}}
 */
export function createLogger(source) {
  return {
    debug: (...a) => emit('debug', source, a),
    info: (...a) => emit('info', source, a),
    warn: (...a) => emit('warn', source, a),
    error: (...a) => emit('error', source, a),
  };
}
