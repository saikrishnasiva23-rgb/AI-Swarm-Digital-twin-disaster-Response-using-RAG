/**
 * Deterministic hashing and PRNG helpers (FOUNDATION). ARCHITECTURE P3: simulation and state seeds MUST
 * use these - never `Math.random()` - so a scenario is a pure function of its inputs and time.
 *
 *  - hash32(str)             32-bit unsigned hash (FNV-1a then murmur3 fmix32 avalanche)
 *  - hashUnit(str, salt)     uniform value in [0,1) derived from (str, salt); salt may be a string or number
 *  - hashRange(str, salt, lo, hi)   uniform in [lo,hi)
 *  - mulberry32(seed)        seeded generator: returns `() => number in [0,1)`
 *  - createRng(seed)         mulberry32 plus helpers (float/int/pick/normal/chance)
 *
 * No DOM, no Cesium.
 */

/**
 * 32-bit unsigned hash of a string (UTF-16 code units). Stable across runtimes.
 * @param {string|number} str
 * @returns {number} integer in [0, 2^32)
 */
export function hash32(str) {
  const s = typeof str === 'string' ? str : String(str);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // murmur3 finalizer: spreads entropy to all bits so similar ids ("w123","w124") decorrelate
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Uniform pseudo-random value in [0,1) determined solely by `(str, salt)`.
 * @param {string|number} str identity (e.g. an OSM id)
 * @param {string|number} [salt=''] decorrelates independent uses of the same id
 * @returns {number} in [0,1)
 */
export function hashUnit(str, salt = '') {
  return hash32(`${str}|${salt}`) / 4294967296;
}

/**
 * Uniform value in [lo,hi) determined by `(str, salt)`.
 * @param {string|number} str
 * @param {string|number} salt
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
export function hashRange(str, salt, lo, hi) {
  return lo + (hi - lo) * hashUnit(str, salt);
}

/**
 * Mulberry32 PRNG. Same seed -> same sequence on every platform.
 * @param {number} seed integer (any; coerced with `>>> 0`)
 * @returns {() => number} generator of values in [0,1)
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Seeded RNG with convenience methods. The seed may be a string (hashed) or number.
 * @param {string|number} seed
 * @returns {{next:()=>number, float:(lo:number,hi:number)=>number, int:(lo:number,hi:number)=>number,
 *   pick:<T>(arr:T[])=>T, chance:(p:number)=>boolean, normal:(mean?:number,sd?:number)=>number}}
 */
export function createRng(seed) {
  const next = mulberry32(typeof seed === 'string' ? hash32(seed) : seed);
  return {
    next,
    /** uniform float in [lo,hi) */
    float: (lo, hi) => lo + (hi - lo) * next(),
    /** uniform integer in [lo,hi] inclusive */
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    /** uniformly pick an element */
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    /** true with probability p */
    chance: (p) => next() < p,
    /** normal deviate (Box-Muller) */
    normal: (mean = 0, sd = 1) => {
      const u = Math.max(next(), 1e-12);
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
  };
}
