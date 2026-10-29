/**
 * DataManager (FOUNDATION) - the ONLY door through which renderers/simulation read geographic data
 * (ARCHITECTURE P2). It owns the manifest, caching, progress events and the provider plug-in point.
 *
 *   const dm = new DataManager({ baseUrl: '/geographic_data/', fetchImpl: fetch, bus });
 *   await dm.init();                               // loads manifest.json
 *   const roads = await dm.getJSON('roads');       // dataset id (cached promise) or a relative .json path
 *   const raw = await dm.getBinary('terrain/dem.bin');            // ArrayBuffer (not cached by default)
 *   dm.datasetInfo('roads'); dm.classification('roads');          // manifest entry / 'REAL'...
 *   await dm.loadBuildingChunks({ centre:[79.81,11.94], onChunk }); // nearest-first progressive chunks
 *   dm.provenance();                               // catalogue for the UI provenance panel
 *   dm.use(provider);                              // replace a dataset by another GIS source (GeoDataProvider)
 *
 * Events on the optional bus: `data:progress {id, loaded, total}` (bytes while a file streams in; for
 * `buildings`, chunks loaded / total chunks) and `data:loaded {id}` (dataset available; also `manifest`).
 *
 * `fetchImpl` is any fetch-compatible function (`(url) => Promise<Response-like>`). The Response-like needs
 * `ok`, `status` and either a streaming `body.getReader()` or `arrayBuffer()` (or, as a last resort,
 * `json()`); in Node tests use `createFsFetch(publicDir)` from `./fsFetch.js`.
 *
 * Methods used by providers (public, stable): `manifestEntry(id)`, `hasDataset(id)`, `fetchJSONFile(path, id)`,
 * `fetchBytes(path, id)`.
 *
 * No DOM, no Cesium.
 */
import { log } from '../core/log.js';
import { runPool } from '../core/async.js';
import { haversine } from '../geo/geom.js';
import { CENTER_LON, CENTER_LAT } from '../config/region.js';
import { CLASSIFICATION_NAMES } from '../config/enums.js';
import { OsmStaticProvider } from './OsmStaticProvider.js';
import {
  DATASET_CATALOG, DATASET_IDS, DEFAULT_BASE_URL, DEFAULT_SIMCONFIG_URL, SIMULATION_CONFIG_CATALOG, datasetLabel,
} from './catalog.js';

const CLASS_RE = new RegExp(`^(${CLASSIFICATION_NAMES.join('|')})\\b`, 'i');

/**
 * Pull the leading classification word out of free text such as "REAL (OSM landuse/natural)".
 * @param {*} s
 * @returns {string|null} one of REAL/ESTIMATED/SIMULATED/CONFIGURED or null
 */
function leadingClassification(s) {
  if (typeof s !== 'string') return null;
  const m = CLASS_RE.exec(s.trim());
  return m ? m[1].toUpperCase() : null;
}

/**
 * Parse UTF-8 JSON bytes with an error that names the file. A dev server answering a missing file with its
 * HTML index page (SPA fallback, HTTP 200) shows up here as "not valid JSON ... looks like HTML".
 * @param {Uint8Array} bytes
 * @param {string} label file path for the message
 * @returns {*}
 */
function parseJSONBytes(bytes, label) {
  const text = new TextDecoder('utf-8').decode(bytes);
  try {
    return JSON.parse(text);
  } catch (e) {
    const head = text.slice(0, 40).replace(/s+/g, ' ');
    const html = /^s*</.test(text) ? ' (looks like HTML: is the file missing and the server returning its index page?)' : '';
    throw new Error(`DataManager: ${label} is not valid JSON${html}: "${head}" (${e.message})`);
  }
}

/** Single door to the baked geographic data: manifest, cached loads, progress events, providers. */
export class DataManager {
  /**
   * @param {{baseUrl?:string, simConfigUrl?:string, fetchImpl?:Function, bus?:{emit:Function}}} [opts]
   */
  constructor({ baseUrl = DEFAULT_BASE_URL, simConfigUrl = DEFAULT_SIMCONFIG_URL, fetchImpl, bus } = {}) {
    /** URL prefix (always ends with '/') */
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    /** URL prefix of the simulation config seeds */
    this.simConfigUrl = simConfigUrl.endsWith('/') ? simConfigUrl : `${simConfigUrl}/`;
    /** @type {Function} */
    // Wrap in an arrow so the function is ALWAYS called detached: browsers throw "Illegal invocation" when
    // `window.fetch` is invoked as a method of another object (`this.fetchImpl(url)`).
    const f = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    this.fetchImpl = f ? (...args) => f(...args) : null;
    /** @type {{emit:Function}|null} */
    this.bus = bus || null;
    /** parsed manifest.json (null before `init()`) */
    this.manifest = null;
    /** @private */ this._json = new Map(); // key -> Promise
    /** @private */ this._values = new Map(); // key -> resolved value
    /** @private */ this._bin = new Map();
    /** @private */ this._providers = [];
    this.use(new OsmStaticProvider());
  }

  /**
   * Load `manifest.json`. Must be awaited before any dataset call.
   * @returns {Promise<object>} the manifest
   */
  async init() {
    const manifest = await this.fetchJSONFile('manifest.json', 'manifest');
    if (!manifest || typeof manifest.datasets !== 'object') {
      throw new Error('DataManager: manifest.json has no "datasets" object (has the data pipeline run? npm run data:all)');
    }
    this.manifest = manifest;
    this._emit('data:loaded', { id: 'manifest' });
    return manifest;
  }

  /** @returns {boolean} whether `init()` completed */
  get ready() {
    return this.manifest !== null;
  }

  /**
   * Register a provider (newest first wins). Replaces nothing until a dataset is requested; datasets already
   * cached are NOT invalidated - call `release(id)` for those you want re-read.
   * @param {import('./GeoDataProvider.js').GeoDataProvider} provider
   * @returns {() => void} unregister function
   */
  use(provider) {
    if (!provider || typeof provider.handles !== 'function' || typeof provider.load !== 'function') {
      throw new TypeError('DataManager.use: provider must implement handles(id) and load(id, dm)');
    }
    if (typeof provider.attach === 'function') provider.attach(this);
    else provider.dm = this;
    this._providers.unshift(provider);
    return () => {
      this._providers = this._providers.filter((p) => p !== provider);
    };
  }

  /**
   * Whether the manifest lists dataset `id`.
   * @param {string} id
   * @returns {boolean}
   */
  hasDataset(id) {
    return !!this.manifest && Object.prototype.hasOwnProperty.call(this.manifest.datasets, id);
  }

  /**
   * Whether dataset `id` can be served (manifest entry or a provider that handles it).
   * @param {string} id
   * @returns {boolean}
   */
  isAvailable(id) {
    return this._providerFor(id) !== null;
  }

  /**
   * Dataset ids listed in the manifest.
   * @returns {string[]}
   */
  datasetIds() {
    return this.manifest ? Object.keys(this.manifest.datasets) : [];
  }

  /**
   * Raw manifest entry (no provider overrides).
   * @param {string} id
   * @returns {object|null}
   */
  manifestEntry(id) {
    return this.hasDataset(id) ? this.manifest.datasets[id] : null;
  }

  /**
   * Manifest entry merged with the serving provider's `describe(id)` override, plus `id` and `provider`.
   * @param {string} id
   * @returns {object|null} null when the dataset is neither in the manifest nor served by a provider
   */
  datasetInfo(id) {
    const prov = this._providerFor(id);
    const base = this.manifestEntry(id);
    if (!prov && !base) return null;
    const over = prov && typeof prov.describe === 'function' ? prov.describe(id) : null;
    return { id, ...(base || {}), ...(over || {}), provider: prov ? prov.name : null };
  }

  /**
   * Dataset-level classification ('REAL' | 'ESTIMATED' | 'SIMULATED' | 'CONFIGURED') or null.
   * @param {string} id
   * @returns {string|null}
   */
  classification(id) {
    const info = this.datasetInfo(id);
    return info && info.classification ? info.classification : null;
  }

  /**
   * Load a dataset (cached). `id` is a manifest dataset id, or - as an escape hatch - a relative `*.json` /
   * `*.geojson` path under the base URL. A failed load is not cached (the next call retries).
   * @param {string} id
   * @param {{cache?:boolean}} [opts] `cache:false` skips both reading and writing the cache
   * @returns {Promise<*>} parsed JSON
   */
  async getJSON(id, { cache = true } = {}) {
    if (cache && this._json.has(id)) return this._json.get(id);
    const p = this._loadDataset(id);
    if (cache) {
      this._json.set(id, p);
      p.then(
        (v) => this._values.set(id, v),
        () => this._json.delete(id),
      );
    }
    return p;
  }

  /**
   * Cached dataset value if it has finished loading, else undefined (never triggers a load).
   * @param {string} id
   * @returns {*}
   */
  peek(id) {
    return this._values.get(id);
  }

  /**
   * Drop a cached dataset (e.g. to let GC reclaim a big GeoJSON after conversion, or to re-read after
   * registering a new provider).
   * @param {string} id
   */
  release(id) {
    this._json.delete(id);
    this._values.delete(id);
  }

  /**
   * Fetch a binary file under the base URL (e.g. `'terrain/dem.bin'`).
   * @param {string} path relative path
   * @param {{cache?:boolean}} [opts] cache the ArrayBuffer (default false: rasters are copied into typed arrays)
   * @returns {Promise<ArrayBuffer>} an ArrayBuffer whose length equals the file size
   */
  async getBinary(path, { cache = false } = {}) {
    if (cache && this._bin.has(path)) return this._bin.get(path);
    let buf = null;
    for (const p of this._providers) {
      if (typeof p.handlesBinary === 'function' && p.handlesBinary(path) && typeof p.loadBinary === 'function') {
        buf = await p.loadBinary(path, this);
        break;
      }
    }
    if (!buf) {
      const bytes = await this.fetchBytes(path, path);
      buf = bytes.buffer.byteLength === bytes.byteLength ? bytes.buffer : bytes.slice().buffer;
    }
    if (cache) this._bin.set(path, buf);
    this._emit('data:loaded', { id: path });
    return buf;
  }

  /**
   * Fetch + parse a JSON file by path relative to the base URL (low level; providers use this).
   * @param {string} path
   * @param {string} [id] progress/event id (defaults to the path)
   * @returns {Promise<*>}
   */
  async fetchJSONFile(path, id = path) {
    const res = await this._fetch(this.baseUrl + path.replace(/^\/+/, ''), path);
    if (!res.body?.getReader && typeof res.arrayBuffer !== 'function' && typeof res.json === 'function') {
      return res.json();
    }
    const bytes = await this._readBody(res, id);
    return parseJSONBytes(bytes, path);
  }

  /**
   * Fetch raw bytes of a file relative to the base URL, emitting `data:progress {id, loaded, total}`.
   * @param {string} path
   * @param {string} [id] progress/event id (defaults to the path)
   * @returns {Promise<Uint8Array>} exactly-sized bytes
   */
  async fetchBytes(path, id = path) {
    const res = await this._fetch(this.baseUrl + path.replace(/^\/+/, ''), path);
    return this._readBody(res, id);
  }

  /**
   * Fetch + parse a JSON file from `public/simulation_config/` (CONFIGURED / SIMULATED seeds).
   * @param {string} name file name with or without `.json` (e.g. `'hospital_state'`)
   * @param {{optional?:boolean}} [opts] with `optional:true` a missing file resolves `null` instead of throwing
   * @returns {Promise<*>}
   */
  async getSimulationConfig(name, { optional = false } = {}) {
    const file = /\.json$/i.test(name) ? name : `${name}.json`;
    const key = `sim:${file}`;
    if (this._json.has(key)) return this._json.get(key);
    const p = (async () => {
      const res = await this._fetch(this.simConfigUrl + file, file, optional);
      if (!res) return null;
      const bytes = await this._readBody(res, key);
      return parseJSONBytes(bytes, file);
    })();
    this._json.set(key, p);
    p.then((v) => this._values.set(key, v), () => this._json.delete(key));
    return p;
  }

  /**
   * Progressive, nearest-first loading of building chunks (`buildings/index.json`).
   * Chunks are fetched `concurrency` at a time, started in order of distance from `centre` (a chunk
   * containing the centre has distance 0), and DELIVERED to `onChunk` strictly in that order, so the store
   * indices are deterministic regardless of network timing. A chunk that fails to load is skipped and
   * reported (it does not abort the others).
   * @param {{centre?:number[], concurrency?:number, onChunk?:(fc:object, meta:object, order:number)=>(void|Promise<void>),
   *   onProgress?:(p:{loaded:number,total:number,features:number,pct:number,failed:number})=>void,
   *   maxChunks?:number, bbox?:number[], signal?:{aborted:boolean}}} [opts]
   *   `centre` `[lon,lat]` default study centre; `maxChunks` stop after the nearest N; `bbox` `[w,s,e,n]` only
   *   chunks intersecting it; `signal` an AbortSignal-like to stop early
   * @returns {Promise<{chunks:number, features:number, failed:Array<{id:string,error:*}>, total:number}>}
   */
  async loadBuildingChunks({
    centre = [CENTER_LON, CENTER_LAT], concurrency = 4, onChunk, onProgress, maxChunks, bbox, signal,
  } = {}) {
    const index = await this.getJSON('buildings');
    let chunks = (index.chunks || []).slice();
    if (bbox) chunks = chunks.filter((c) => c.bbox[0] <= bbox[2] && c.bbox[2] >= bbox[0] && c.bbox[1] <= bbox[3] && c.bbox[3] >= bbox[1]);
    const dist = (c) => {
      const [w, s, e, n] = c.bbox;
      const lon = Math.min(Math.max(centre[0], w), e);
      const lat = Math.min(Math.max(centre[1], s), n);
      return haversine(centre[0], centre[1], lon, lat);
    };
    const keyed = chunks.map((c) => ({ c, d: dist(c) }));
    keyed.sort((a, b) => a.d - b.d || (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : 0));
    chunks = keyed.map((k) => k.c);
    if (maxChunks && chunks.length > maxChunks) chunks = chunks.slice(0, maxChunks);

    const total = chunks.length;
    const prov = this._providerFor('buildings');
    const slots = new Array(total).fill(undefined);
    const failed = [];
    let nextDeliver = 0;
    let delivered = 0;
    let features = 0;
    let chain = Promise.resolve();
    let onChunkError = null;

    const report = () => {
      const pct = total ? (100 * (delivered + failed.length)) / total : 100;
      try {
        if (onProgress) onProgress({ loaded: delivered, total, features, pct, failed: failed.length });
      } catch (e) {
        log.error('DataManager', 'onProgress threw:', e);
      }
      this._emit('data:progress', { id: 'buildings', loaded: delivered + failed.length, total });
    };
    // In-order delivery: `drain` hands every contiguous finished slot to onChunk (awaiting it). Drains are
    // chained, so they never overlap; a worker fills its slot BEFORE calling deliver(), hence the last
    // worker's drain (and the final await below) sees everything.
    const drain = async () => {
      while (nextDeliver < total && slots[nextDeliver] !== undefined) {
        const slot = slots[nextDeliver];
        slots[nextDeliver] = null; // release the FeatureCollection for GC
        const order = nextDeliver++;
        if (slot.error) {
          failed.push({ id: chunks[order].id, error: slot.error });
          log.warn('DataManager', `building chunk ${chunks[order].id} failed:`, slot.error);
        } else {
          const fc = slot.fc;
          features += fc.features ? fc.features.length : 0;
          delivered++;
          if (onChunk) {
            try {
              await onChunk(fc, chunks[order], order);
            } catch (e) {
              log.error('DataManager', `onChunk(${chunks[order].id}) threw:`, e);
              if (!onChunkError) onChunkError = e;
            }
          }
        }
        report();
      }
    };
    const deliver = () => {
      chain = chain.then(drain);
      return chain;
    };

    await runPool(chunks, concurrency, async (meta, k) => {
      if (signal && signal.aborted) {
        slots[k] = { error: new Error('aborted') };
      } else {
        try {
          const fc = prov && typeof prov.loadChunk === 'function'
            ? await prov.loadChunk(meta, this)
            : await this.fetchJSONFile(meta.file, `chunk:${meta.id}`);
          slots[k] = { fc };
        } catch (error) {
          slots[k] = { error };
        }
      }
      await deliver();
    }, { settle: true });
    await deliver();
    this._emit('data:loaded', { id: 'buildings' });
    if (onChunkError) throw onChunkError; // every chunk was still offered to onChunk; surface the first failure
    return { chunks: delivered, features, failed, total };
  }

  /**
   * Provenance catalogue for the UI (data-provenance panel) and `DigitalTwin.getDatasets()`.
   * One entry per manifest dataset (+ every expected dataset that is missing, `available:false`), per DEM
   * sub-raster once `dem` has been loaded, and the two simulation-config seeds.
   * @param {{includeSimulationConfig?:boolean}} [opts]
   * @returns {Array<{id:string,label:string,classification:string|null,source:string|null,license:string|null,
   *   featureCount:number|null,fieldClassification:object,notes:string,available:boolean,file:string|null,
   *   kind:string|null,fetchedAt:string|null,bbox:number[]|null,provider:string|null,origin:string}>}
   */
  provenance({ includeSimulationConfig = true } = {}) {
    const out = [];
    const listed = this.datasetIds();
    const ids = [...DATASET_IDS, ...listed.filter((id) => !DATASET_IDS.includes(id))];
    for (const id of ids) {
      const info = this.datasetInfo(id);
      if (!info) {
        if (DATASET_CATALOG[id]) {
          out.push({
            id, label: datasetLabel(id), classification: null, source: null, license: null, featureCount: null,
            fieldClassification: {}, notes: 'Not available (not in manifest.json).', available: false, file: null,
            kind: null, fetchedAt: null, bbox: null, provider: null, origin: 'geographic_data',
          });
        }
        continue;
      }
      out.push({
        id,
        label: datasetLabel(id),
        classification: info.classification || null,
        source: info.source || null,
        license: info.license || null,
        featureCount: info.featureCount === undefined ? null : info.featureCount,
        fieldClassification: info.fieldClassification || {},
        notes: info.notes || '',
        available: true,
        file: info.file || null,
        kind: info.kind || null,
        fetchedAt: info.fetchedAt || null,
        bbox: info.bbox || null,
        provider: info.provider || null,
        origin: 'geographic_data',
      });
    }
    const dem = this.peek('dem') || this.peek('terrain/dem.json');
    if (dem) {
      for (const key of ['elevation', 'surface', 'landcover', 'population']) {
        const b = dem[key];
        if (!b) continue;
        out.push({
          id: `dem.${key}`,
          label: `Terrain raster: ${key}`,
          classification: leadingClassification(b.classification),
          source: b.source || null,
          license: null,
          featureCount: null,
          fieldClassification: {},
          notes: [b.accuracyNote, b.method, typeof b.classification === 'string' ? `classification: ${b.classification}` : '']
            .filter(Boolean).join(' | '),
          available: true,
          file: b.file || null,
          kind: 'binary-raster',
          fetchedAt: null,
          bbox: null,
          provider: null,
          origin: 'geographic_data',
        });
      }
    }
    if (includeSimulationConfig) {
      for (const [key, c] of Object.entries(SIMULATION_CONFIG_CATALOG)) {
        out.push({
          id: `simulation_config.${key}`,
          label: c.label,
          classification: c.classification,
          source: 'Project configuration (public/simulation_config)',
          license: null,
          featureCount: null,
          fieldClassification: {},
          notes: c.notes,
          available: true,
          file: `simulation_config/${c.file}`,
          kind: 'json',
          fetchedAt: null,
          bbox: null,
          provider: null,
          origin: 'simulation_config',
        });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------------
  // internals

  /** @private */
  _emit(evt, payload) {
    if (this.bus) this.bus.emit(evt, payload);
  }

  /**
   * First provider claiming `id`, or null.
   * @private
   */
  _providerFor(id) {
    for (const p of this._providers) if (p.handles(id)) return p;
    return null;
  }

  /** @private */
  async _loadDataset(id) {
    const prov = this._providerFor(id);
    let data;
    if (prov) {
      data = await prov.load(id, this);
    } else if (/\.(geo)?json$/i.test(id)) {
      data = await this.fetchJSONFile(id, id); // direct relative path
    } else {
      throw new Error(`DataManager: unknown dataset "${id}" (not in manifest.json and no provider handles it)`);
    }
    this._emit('data:loaded', { id });
    return data;
  }

  /**
   * fetch with status check.
   * @private
   * @param {string} url
   * @param {string} label for messages
   * @param {boolean} [optional] resolve null on 404 instead of throwing
   */
  async _fetch(url, label, optional = false) {
    if (!this.fetchImpl) throw new Error('DataManager: no fetch implementation available (pass fetchImpl)');
    const res = await this.fetchImpl(url);
    if (!res || !res.ok) {
      if (optional && res && res.status === 404) return null;
      const err = new Error(`DataManager: ${label} -> HTTP ${res ? res.status : 'no response'} (${url})`);
      err.status = res ? res.status : 0;
      throw err;
    }
    return res;
  }

  /**
   * Read a response body fully, emitting progress.
   * @private
   * @param {*} res Response-like
   * @param {string} id
   * @returns {Promise<Uint8Array>}
   */
  async _readBody(res, id) {
    const headerLen = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('content-length')) : 0;
    const total = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : 0;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const parts = [];
      let loaded = 0;
      let lastEmit = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        loaded += value.byteLength;
        const now = Date.now();
        if (now - lastEmit > 60) {
          lastEmit = now;
          this._emit('data:progress', { id, loaded, total: total || loaded });
        }
      }
      const out = new Uint8Array(loaded);
      let off = 0;
      for (const p of parts) {
        out.set(p, off);
        off += p.byteLength;
      }
      this._emit('data:progress', { id, loaded, total: loaded });
      return out;
    }
    const ab = await res.arrayBuffer();
    const out = new Uint8Array(ab);
    this._emit('data:progress', { id, loaded: out.byteLength, total: out.byteLength });
    return out;
  }
}
