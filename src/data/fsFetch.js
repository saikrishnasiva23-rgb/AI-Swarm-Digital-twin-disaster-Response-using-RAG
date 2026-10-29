/**
 * createFsFetch (FOUNDATION) - a fetch-compatible function that serves files from a directory in NODE, so
 * `DataManager` (and therefore the whole headless core) runs against the real baked data without a server:
 *
 *   const dm = new DataManager({ baseUrl: '/geographic_data/', fetchImpl: createFsFetch('<repo>/public') });
 *
 * The URL's origin and query string are ignored and its path is resolved under `rootDir` (so
 * `/geographic_data/manifest.json` -> `<rootDir>/geographic_data/manifest.json`). Path traversal outside
 * `rootDir` is refused (403). Missing files answer 404; the DataManager decides whether that is an error.
 * Responses are real `Response` objects with `content-type` and `content-length` headers.
 *
 * NODE ONLY: this module imports `node:fs` and must never be imported by browser code (nothing in `src/`
 * imports it; only tests and scripts do).
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const MIME = {
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.txt': 'text/plain',
};

/**
 * @param {string} rootDir directory that plays the role of the web root (the repo's `public/`)
 * @returns {(input:string|{url:string}, init?:object)=>Promise<Response>} fetch-compatible function
 */
export function createFsFetch(rootDir) {
  const root = path.resolve(rootDir);
  return async function fsFetch(input) {
    const urlStr = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
    let pathname = urlStr;
    try {
      pathname = new URL(urlStr, 'http://localhost').pathname;
    } catch {
      /* not a URL: treat as a path */
    }
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return new Response('bad request', { status: 400, statusText: 'Bad Request' });
    }
    const file = path.resolve(root, `.${decoded.startsWith('/') ? '' : '/'}${decoded}`);
    if (file !== root && !file.startsWith(root + path.sep)) {
      return new Response('forbidden', { status: 403, statusText: 'Forbidden' });
    }
    try {
      const buf = await fs.readFile(file);
      return new Response(buf, {
        status: 200,
        headers: {
          'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'content-length': String(buf.length),
        },
      });
    } catch {
      return new Response('not found', { status: 404, statusText: 'Not Found' });
    }
  };
}
