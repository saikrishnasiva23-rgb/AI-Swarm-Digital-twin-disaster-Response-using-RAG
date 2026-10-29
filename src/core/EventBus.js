/**
 * EventBus (FOUNDATION) - ARCHITECTURE section 8.
 *
 * Synchronous publish/subscribe. `emit` delivers to a snapshot of the listeners, so a listener may freely
 * subscribe/unsubscribe (including itself) while an event is being delivered. A listener that throws is
 * caught and logged; it never prevents later listeners from running and never propagates to the emitter.
 * (The failure is also re-emitted as an `error {source, error}` event, guarded against recursion.)
 *
 * Event names/payloads are listed in ARCHITECTURE section 8; the bus itself accepts any string name.
 * No DOM, no Cesium.
 */
import { log } from './log.js';

/** Synchronous publish/subscribe bus with per-listener error isolation (see file header). */
export class EventBus {
  constructor() {
    /** @type {Map<string, Array<{cb:Function, once:boolean}>>} */
    this._listeners = new Map();
    /** @type {Array<Function>} */
    this._any = [];
    this._inErrorEmit = false;
  }

  /**
   * Subscribe.
   * @param {string} evt event name
   * @param {(payload:*, evt:string)=>void} cb listener
   * @returns {() => void} unsubscribe function
   */
  on(evt, cb) {
    return this._add(evt, cb, false);
  }

  /**
   * Subscribe for a single delivery.
   * @param {string} evt
   * @param {(payload:*, evt:string)=>void} cb
   * @returns {() => void} unsubscribe function
   */
  once(evt, cb) {
    return this._add(evt, cb, true);
  }

  /**
   * Subscribe to every event; the listener receives `(payload, evt)`.
   * @param {(payload:*, evt:string)=>void} cb
   * @returns {() => void} unsubscribe function
   */
  onAny(cb) {
    if (typeof cb !== 'function') throw new TypeError('EventBus.onAny: listener must be a function');
    this._any = [...this._any, cb];
    return () => {
      this._any = this._any.filter((f) => f !== cb);
    };
  }

  /**
   * Remove a listener (all registrations of `cb` for `evt`); with no `cb` removes every listener of `evt`.
   * @param {string} evt
   * @param {Function} [cb]
   */
  off(evt, cb) {
    const arr = this._listeners.get(evt);
    if (!arr) return;
    if (!cb) {
      this._listeners.delete(evt);
      return;
    }
    const next = arr.filter((l) => l.cb !== cb);
    if (next.length) this._listeners.set(evt, next);
    else this._listeners.delete(evt);
  }

  /**
   * Emit an event synchronously.
   * @param {string} evt
   * @param {*} [payload]
   * @returns {number} number of listeners that were invoked
   */
  emit(evt, payload) {
    const arr = this._listeners.get(evt);
    let n = 0;
    if (arr) {
      for (const l of arr) {
        if (l.once) this._remove(evt, l);
        n++;
        this._invoke(evt, l.cb, payload);
      }
    }
    if (this._any.length) {
      for (const cb of this._any) {
        n++;
        this._invoke(evt, cb, payload);
      }
    }
    return n;
  }

  /**
   * Number of listeners for an event (or for all events when omitted, excluding onAny).
   * @param {string} [evt]
   * @returns {number}
   */
  listenerCount(evt) {
    if (evt !== undefined) return (this._listeners.get(evt) || []).length;
    let n = 0;
    for (const a of this._listeners.values()) n += a.length;
    return n;
  }

  /** Remove every listener. */
  clear() {
    this._listeners.clear();
    this._any = [];
  }

  /** @private */
  _add(evt, cb, once) {
    if (typeof cb !== 'function') throw new TypeError(`EventBus.on("${evt}"): listener must be a function`);
    const entry = { cb, once };
    // copy-on-write so an in-flight emit() keeps iterating its own snapshot
    this._listeners.set(evt, [...(this._listeners.get(evt) || []), entry]);
    return () => this._remove(evt, entry);
  }

  /** @private */
  _remove(evt, entry) {
    const arr = this._listeners.get(evt);
    if (!arr) return;
    const next = arr.filter((l) => l !== entry);
    if (next.length) this._listeners.set(evt, next);
    else this._listeners.delete(evt);
  }

  /** @private */
  _invoke(evt, cb, payload) {
    try {
      cb(payload, evt);
    } catch (error) {
      log.error('EventBus', `listener for "${evt}" threw:`, error);
      if (evt !== 'error' && !this._inErrorEmit) {
        this._inErrorEmit = true;
        try {
          this.emit('error', { source: `EventBus:${evt}`, error });
        } finally {
          this._inErrorEmit = false;
        }
      }
    }
  }
}
