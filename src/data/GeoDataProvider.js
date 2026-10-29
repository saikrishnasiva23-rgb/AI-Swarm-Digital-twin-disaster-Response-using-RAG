/**
 * GeoDataProvider (FOUNDATION) - the plug-in point for REPLACING a dataset with another GIS source
 * (ARCHITECTURE P2 / REQUIREMENTS section 26: real GIS data must be swappable without touching renderers).
 *
 * A provider yields datasets in EXACTLY the shape of ARCHITECTURE section 5 (same property names,
 * coordinates `[lon, lat]` WGS84, same feature order semantics, e.g. roads feature i == graph edge i).
 * Register one with `dataManager.use(provider)`; providers are consulted newest-first, and the default
 * `OsmStaticProvider` (baked OSM files) answers whatever no custom provider claims. Example:
 *
 *   class MunicipalGisProvider extends GeoDataProvider {
 *     constructor() { super({ name: 'puducherry-municipal-gis' }); }
 *     handles(id) { return id === 'roads' || id === 'hospitals'; }
 *     async load(id, dm) { return await myLoader(id); }               // FeatureCollection in section 5 shape
 *     describe(id) { return { classification: 'REAL', source: 'Municipal GIS 2027', license: 'Open Gov', notes: '...' }; }
 *   }
 *   dm.use(new MunicipalGisProvider());
 *
 * Contract (all methods may be async):
 *   - `name`                  string shown in the provenance catalogue
 *   - `handles(id)`           true when this provider supplies dataset `id` ('roads', 'buildings', ...)
 *   - `load(id, dm)`          the dataset object (GeoJSON FeatureCollection / `buildings/index.json` / dem.json ...)
 *   - `loadChunk(meta, dm)`   OPTIONAL: FeatureCollection for one chunk entry of a chunked dataset
 *   - `handlesBinary(path)` + `loadBinary(path, dm)`  OPTIONAL pair: ArrayBuffer for a raster file referenced by a
 *                             dataset (e.g. `terrain/dem.bin`); `loadBinary` is only consulted when
 *                             `handlesBinary(path)` returns true, otherwise the base-URL file is fetched
 *   - `describe(id)`          OPTIONAL: partial manifest entry overriding provenance fields
 *                             (classification, source, license, notes, fieldClassification, featureCount, ...)
 *   - `attach(dm)`            called once by `dm.use`
 *
 * Replacing a dataset does NOT change classification automatically: the provider must declare it via
 * `describe`, otherwise the manifest's entry is shown. Never label invented data REAL.
 *
 * No DOM, no Cesium.
 */
export class GeoDataProvider {
  /**
   * @param {{name?:string}} [opts]
   */
  constructor(opts = {}) {
    /** provider name shown in provenance */
    this.name = opts.name || 'custom-provider';
    /** @type {import('./DataManager.js').DataManager|null} */
    this.dm = null;
  }

  /**
   * Called once when registered with a DataManager.
   * @param {import('./DataManager.js').DataManager} dm
   */
  attach(dm) {
    this.dm = dm;
  }

  /**
   * Whether this provider supplies dataset `id`.
   * @param {string} id
   * @returns {boolean}
   */
  handles(id) { // eslint-disable-line no-unused-vars
    return false;
  }

  /**
   * Load a dataset in the ARCHITECTURE section 5 shape.
   * @param {string} id
   * @param {import('./DataManager.js').DataManager} dm
   * @returns {Promise<object>}
   */
  async load(id, dm) { // eslint-disable-line no-unused-vars
    throw new Error(`${this.constructor.name}.load(${id}) is not implemented`);
  }

  /**
   * Optional provenance override for dataset `id` (merged over the manifest entry).
   * @param {string} id
   * @returns {object|null}
   */
  describe(id) { // eslint-disable-line no-unused-vars
    return null;
  }
}
