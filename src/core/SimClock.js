/**
 * SimClock (FOUNDATION) - ARCHITECTURE section 8. The single source of simulation time.
 *
 * Time model: `tSec` is SIMULATION seconds since scenario start (0..durationSec). The app's render loop
 * calls `tick(realDtSec)`; sim time advances by `realDtSec * timeScale * speed`:
 *   - `timeScale`  sim-seconds per real second at 1x, set per scenario via `setDuration(sec, timeScale)`
 *                  (defaults in {@link DEFAULT_SCENARIO_TIMING}; each scenario plays in about 24 s at 1x),
 *   - `speed`      user multiplier, clamped to [0.25, 16].
 * `tick` is allocation-free and headless-testable (tests call it manually, no timers involved). A single
 * tick is capped at `maxTickDt` real seconds (default 0.25) so a backgrounded tab does not jump the scenario.
 *
 * Events (emitted on the optional bus): `time:changed {tSec, playing, speed, durationSec}` after every
 * change of any of those four values. When playback reaches `durationSec` it stops (`playing=false`,
 * `ended === true`); `play()` at the end restarts from 0.
 *
 * Constructor accepts `new SimClock(bus)`, `new SimClock({bus, ...opts})` or `new SimClock(bus, opts)`.
 * No DOM, no Cesium.
 */

/** Allowed user playback speeds (the speed control cycles through these). */
export const SPEED_STEPS = Object.freeze([0.25, 0.5, 1, 2, 4, 8, 16]);
/** Minimum user speed multiplier. */
export const SPEED_MIN = 0.25;
/** Maximum user speed multiplier. */
export const SPEED_MAX = 16;

/** Default scenario durations/time scales (ARCHITECTURE section 8). */
export const DEFAULT_SCENARIO_TIMING = Object.freeze({
  earthquake: Object.freeze({ durationSec: 600, timeScale: 25 }),
  tsunami: Object.freeze({ durationSec: 7200, timeScale: 300 }),
  flood: Object.freeze({ durationSec: 43200, timeScale: 1800 }),
  landslide: Object.freeze({ durationSec: 21600, timeScale: 900 }),
  cyclone: Object.freeze({ durationSec: 86400, timeScale: 3600 }),
});

/**
 * Format simulation seconds as `"HH:MM:SS"`, or `"MM:SS"` when under one hour. Negative/NaN -> 0.
 * @param {number} tSec
 * @returns {string}
 */
export function formatSimTime(tSec) {
  const s = Number.isFinite(tSec) && tSec > 0 ? Math.floor(tSec) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n) => (n < 10 ? `0${n}` : String(n));
  return h > 0 ? `${p(h)}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

/** Simulation clock: sim time = real dt * timeScale * speed; emits `time:changed` (see file header). */
export class SimClock {
  /**
   * @param {{emit:Function}|{bus?:{emit:Function}, durationSec?:number, timeScale?:number, speed?:number, maxTickDt?:number}} [busOrOpts]
   * @param {{durationSec?:number, timeScale?:number, speed?:number, maxTickDt?:number}} [opts]
   */
  constructor(busOrOpts, opts) {
    let bus = null;
    let o = opts || {};
    if (busOrOpts && typeof busOrOpts.emit === 'function') bus = busOrOpts;
    else if (busOrOpts && typeof busOrOpts === 'object') {
      bus = busOrOpts.bus || null;
      o = { ...busOrOpts, ...o };
    }
    /** @type {{emit:Function}|null} */
    this.bus = bus;
    /** current simulation time, s */
    this.tSec = 0;
    /** scenario length in sim seconds (0 = no scenario loaded; clock cannot play) */
    this.durationSec = Math.max(0, o.durationSec || 0);
    /** whether time is advancing on tick() */
    this.playing = false;
    /** user speed multiplier 0.25..16 */
    this.speed = clampSpeed(o.speed === undefined ? 1 : o.speed);
    /** sim seconds per real second at 1x */
    this.timeScale = o.timeScale > 0 ? o.timeScale : 1;
    /** cap of one tick in real seconds */
    this.maxTickDt = o.maxTickDt > 0 ? o.maxTickDt : 0.25;
  }

  /** @returns {boolean} true when a scenario length is set */
  get hasDuration() {
    return this.durationSec > 0;
  }

  /** @returns {boolean} true when stopped at the end of the scenario */
  get ended() {
    return this.durationSec > 0 && this.tSec >= this.durationSec && !this.playing;
  }

  /** @returns {number} 0..1 fraction of the scenario elapsed (0 when no duration) */
  get progress() {
    return this.durationSec > 0 ? Math.min(1, this.tSec / this.durationSec) : 0;
  }

  /**
   * Install a new scenario length. Resets to t=0 and paused.
   * @param {number} sec scenario length in sim seconds (>=0)
   * @param {number} [timeScale] sim s per real s at 1x (keeps the current value when omitted)
   */
  setDuration(sec, timeScale) {
    this.durationSec = Math.max(0, Number(sec) || 0);
    if (timeScale !== undefined && timeScale > 0) this.timeScale = timeScale;
    this.tSec = 0;
    this.playing = false;
    this._emit();
  }

  /** Forget the scenario: duration 0, t 0, paused, timeScale 1. */
  clear() {
    this.durationSec = 0;
    this.timeScale = 1;
    this.tSec = 0;
    this.playing = false;
    this._emit();
  }

  /**
   * Start playing. No-op (returns false) when no duration is set. At the end of the scenario it restarts from 0.
   * @returns {boolean} whether the clock is now playing
   */
  play() {
    if (!(this.durationSec > 0)) return false;
    if (this.tSec >= this.durationSec) this.tSec = 0;
    if (!this.playing) {
      this.playing = true;
      this._emit();
    }
    return true;
  }

  /** Pause playback. */
  pause() {
    if (this.playing) {
      this.playing = false;
      this._emit();
    }
  }

  /**
   * Toggle play/pause.
   * @returns {boolean} resulting `playing`
   */
  toggle() {
    if (this.playing) this.pause();
    else this.play();
    return this.playing;
  }

  /** Go to t=0 and stop (does not auto-play). */
  restart() {
    this.tSec = 0;
    this.playing = false;
    this._emit();
  }

  /**
   * Jump to a time (clamped to [0, durationSec]); keeps the playing state unless the end is reached.
   * @param {number} tSec
   */
  seek(tSec) {
    let t = Number.isFinite(tSec) ? tSec : 0;
    if (t < 0) t = 0;
    if (t >= this.durationSec) {
      t = this.durationSec;
      this.playing = false;
    }
    this.tSec = t;
    this._emit();
  }

  /**
   * Set the user speed multiplier (clamped to [0.25, 16]).
   * @param {number} x
   */
  setSpeed(x) {
    this.speed = clampSpeed(x);
    this._emit();
  }

  /**
   * Move to the next faster/slower entry of {@link SPEED_STEPS}.
   * @param {1|-1} dir +1 faster, -1 slower
   * @returns {number} the new speed
   */
  stepSpeed(dir) {
    let i = 0;
    for (let k = 0; k < SPEED_STEPS.length; k++) if (SPEED_STEPS[k] <= this.speed + 1e-9) i = k;
    i = Math.max(0, Math.min(SPEED_STEPS.length - 1, i + (dir > 0 ? 1 : -1)));
    this.setSpeed(SPEED_STEPS[i]);
    return this.speed;
  }

  /**
   * Advance by a real-time delta. Call once per frame; does nothing unless playing.
   * @param {number} realDtSec real seconds since the previous tick
   * @returns {boolean} true when `tSec` changed
   */
  tick(realDtSec) {
    if (!this.playing || !(realDtSec > 0)) return false;
    const dt = realDtSec > this.maxTickDt ? this.maxTickDt : realDtSec;
    const next = this.tSec + dt * this.timeScale * this.speed;
    if (next >= this.durationSec) {
      this.tSec = this.durationSec;
      this.playing = false;
    } else {
      this.tSec = next;
    }
    this._emit();
    return true;
  }

  /**
   * Format a time as `"HH:MM:SS"` / `"MM:SS"`.
   * @param {number} [tSec] defaults to the current time
   * @returns {string}
   */
  format(tSec = this.tSec) {
    return formatSimTime(tSec);
  }

  /**
   * Plain snapshot (same shape as the `time:changed` payload).
   * @returns {{tSec:number, playing:boolean, speed:number, durationSec:number}}
   */
  getState() {
    return { tSec: this.tSec, playing: this.playing, speed: this.speed, durationSec: this.durationSec };
  }

  /** @private */
  _emit() {
    if (this.bus) this.bus.emit('time:changed', this.getState());
  }
}

/**
 * @param {number} x
 * @returns {number}
 */
function clampSpeed(x) {
  const v = Number(x);
  if (!Number.isFinite(v)) return 1;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, v));
}
