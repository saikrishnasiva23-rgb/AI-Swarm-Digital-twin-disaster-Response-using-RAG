/**
 * Async helpers (FOUNDATION): cooperative yielding for heavy precompute, progress aggregation and a
 * small concurrency pool.
 *
 * PROGRESS CONVENTION (project-wide): every `onProgress(pct, label)` callback receives `pct` as a
 * PERCENTAGE 0..100 (not a 0..1 fraction) and an optional human-readable label. Bus events
 * `boot:progress {stage,label,pct}` and `scenario:progress {pct,label}` use the same unit.
 *
 * Works in browsers (requestAnimationFrame) and Node (setTimeout). No Cesium; touches `document` only to
 * detect a hidden tab (guarded).
 */

/**
 * Resolve on the next animation frame in a visible browser tab, otherwise on the next macrotask. In a
 * background tab rAF is paused, so a 100 ms timer races it to guarantee forward progress.
 * @returns {Promise<void>}
 */
export function yieldFrame() {
  return new Promise((resolve) => {
    const hasRaf = typeof requestAnimationFrame === 'function';
    const hidden = typeof document !== 'undefined' && document.hidden === true;
    if (!hasRaf || hidden) {
      setTimeout(resolve, 0);
      return;
    }
    let done = false;
    let timer = null;
    const fin = () => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(fin, 100);
    requestAnimationFrame(fin);
  });
}

/**
 * Promise that resolves after `ms` milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Time-budgeted yielder for long loops. Call the returned function every iteration (it is a cheap clock
 * check); it yields to the UI only when more than `budgetMs` elapsed since the last yield.
 *
 *   const maybeYield = createYielder(12);
 *   for (...) { work(); await maybeYield(); }
 *
 * @param {number} [budgetMs=12]
 * @returns {() => (Promise<boolean>|boolean)} returns `false` synchronously when no yield was needed, else a
 *   promise resolving `true` after the yield (always `await` it)
 */
export function createYielder(budgetMs = 12) {
  let last = nowMs();
  return function maybeYield() {
    const t = nowMs();
    if (t - last < budgetMs) return false;
    return yieldFrame().then(() => {
      last = nowMs();
      return true;
    });
  };
}

/**
 * @returns {number} high-resolution milliseconds
 */
function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/**
 * @param {number} v
 * @returns {number} v clamped to [0,100] (NaN -> 0)
 */
export function clampPct(v) {
  return v > 0 ? (v < 100 ? v : 100) : 0;
}

/**
 * Aggregate several weighted stages into one monotonic overall progress stream.
 *
 *   const prog = createProgress(onProgress, [1, 3, 2]);       // or { dem: 1, roads: 3, buildings: 2 }
 *   await loadDem(prog.stage(0));                             // stage fn: (pct0to100, label) => void
 *   prog.report('roads', 40, 'roads 40%');
 *   prog.complete('done');
 *
 * The overall percentage never decreases. `onProgress(overallPct, label)` is invoked on every report.
 * @param {((pct:number, label?:string)=>void)|null|undefined} onProgress
 * @param {number[]|Object<string,number>} [weights=[1]] stage weights (positive numbers)
 * @returns {{stage:(i:number|string)=>((pct:number,label?:string)=>void), report:(i:number|string,pct:number,label?:string)=>void,
 *   complete:(label?:string)=>void, readonly pct:number}}
 */
export function createProgress(onProgress, weights = [1]) {
  const names = Array.isArray(weights) ? null : Object.keys(weights);
  const w = Array.isArray(weights) ? weights.slice() : names.map((k) => weights[k]);
  const total = w.reduce((a, b) => a + b, 0) || 1;
  const done = new Array(w.length).fill(0);
  let overall = 0;
  const index = (i) => {
    const k = typeof i === 'string' ? (names ? names.indexOf(i) : -1) : i;
    if (!(k >= 0 && k < w.length)) throw new RangeError(`createProgress: unknown stage "${i}"`);
    return k;
  };
  const emit = (label) => {
    let acc = 0;
    for (let k = 0; k < w.length; k++) acc += (w[k] * done[k]) / 100;
    const pct = clampPct((acc / total) * 100);
    if (pct > overall) overall = pct;
    if (onProgress) onProgress(overall, label);
  };
  return {
    stage(i) {
      const k = index(i);
      return (pct, label) => {
        const p = clampPct(pct);
        if (p > done[k]) done[k] = p;
        emit(label);
      };
    },
    report(i, pct, label) {
      const k = index(i);
      const p = clampPct(pct);
      if (p > done[k]) done[k] = p;
      emit(label);
    },
    complete(label) {
      done.fill(100);
      emit(label);
    },
    get pct() {
      return overall;
    },
  };
}

/**
 * Run `worker(item, index)` over `items` with at most `concurrency` in flight; results keep input order.
 * By default the first rejection rejects the pool (already-running workers finish in the background and no
 * new ones start). With `{settle:true}` every task runs and the result is an array of
 * `{status:'fulfilled', value}` / `{status:'rejected', reason}`.
 * @template T, R
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item:T, index:number)=>Promise<R>|R} worker
 * @param {{settle?:boolean}} [opts]
 * @returns {Promise<Array<R|{status:string,value?:R,reason?:*}>>}
 */
export async function runPool(items, concurrency, worker, opts = {}) {
  const n = items.length;
  const results = new Array(n);
  const settle = !!opts.settle;
  let next = 0;
  let failed = false;
  const lanes = Math.max(1, Math.min(n, Math.floor(concurrency) || 1));
  const lane = async () => {
    while (!failed) {
      const i = next++;
      if (i >= n) return;
      if (settle) {
        try {
          results[i] = { status: 'fulfilled', value: await worker(items[i], i) };
        } catch (reason) {
          results[i] = { status: 'rejected', reason };
        }
      } else {
        try {
          results[i] = await worker(items[i], i);
        } catch (e) {
          failed = true;
          throw e;
        }
      }
    }
  };
  const tasks = [];
  for (let k = 0; k < lanes; k++) tasks.push(lane());
  await Promise.all(tasks);
  return results;
}
