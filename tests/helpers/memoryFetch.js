/**
 * Test helper (FOUNDATION): an in-memory, fetch-compatible function.
 *
 *   const f = createMemoryFetch({ '/geographic_data/manifest.json': {...}, '/x.bin': new Uint8Array([1,2]) });
 *   f.calls            // array of requested pathnames (for caching assertions)
 *   f.set(path, data)  // add/replace a file; f.delete(path)
 *
 * Values may be a string, a JSON-able object (served as JSON), a Uint8Array / ArrayBuffer. Unknown paths
 * answer 404. `opts.delay(pathname)` may return a number of ms to delay a response (to test ordering).
 * Responses are real `Response` objects (streaming body, content-length header) like `createFsFetch` returns.
 */

/**
 * @param {Object<string, *>} [files] map of pathname -> content
 * @param {{delay?:(pathname:string)=>number|undefined}} [opts]
 * @returns {Function & {calls:string[], set:Function, delete:Function, files:Map<string,*>}}
 */
export function createMemoryFetch(files = {}, opts = {}) {
  const store = new Map(Object.entries(files));
  const calls = [];
  async function memoryFetch(input) {
    const url = typeof input === 'string' ? input : input.url;
    const pathname = new URL(url, 'http://localhost').pathname;
    calls.push(pathname);
    const ms = opts.delay ? opts.delay(pathname) : 0;
    if (ms) await new Promise((r) => setTimeout(r, ms));
    if (!store.has(pathname)) return new Response('not found', { status: 404, statusText: 'Not Found' });
    const v = store.get(pathname);
    let body;
    let type = 'application/octet-stream';
    if (typeof v === 'string') {
      body = v;
      type = 'text/plain';
    } else if (v instanceof Uint8Array) {
      body = v;
    } else if (v instanceof ArrayBuffer) {
      body = new Uint8Array(v);
    } else {
      body = JSON.stringify(v);
      type = 'application/json';
    }
    const len = typeof body === 'string' ? new TextEncoder().encode(body).length : body.byteLength;
    return new Response(body, { status: 200, headers: { 'content-type': type, 'content-length': String(len) } });
  }
  memoryFetch.calls = calls;
  memoryFetch.files = store;
  memoryFetch.set = (p, v) => store.set(p, v);
  memoryFetch.delete = (p) => store.delete(p);
  return memoryFetch;
}
