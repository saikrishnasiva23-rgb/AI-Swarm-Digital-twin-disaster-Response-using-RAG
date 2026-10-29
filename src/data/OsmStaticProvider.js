/**
 * OsmStaticProvider (FOUNDATION) - the default {@link GeoDataProvider}: serves the baked, static
 * OpenStreetMap / SRTM-derived files listed in `public/geographic_data/manifest.json`.
 *
 * It claims every dataset id present in the manifest, reads the dataset's `file` relative to the
 * DataManager's base URL and serves building chunk files (`buildings/c_*.geojson`) the same way. Raster
 * files (`terrain/*.bin`) need no provider: `DataManager.getBinary` reads them from the base URL unless a
 * custom provider claims them via `handlesBinary`. Classification/source/licence come straight from the
 * manifest, so this provider's `describe()` adds only the provider name.
 *
 * No DOM, no Cesium.
 */
import { GeoDataProvider } from './GeoDataProvider.js';

/** Default provider: serves the baked OpenStreetMap / SRTM files listed in manifest.json. */
export class OsmStaticProvider extends GeoDataProvider {
  constructor() {
    super({ name: 'osm-static (baked OpenStreetMap / SRTM files)' });
  }

  /**
   * @param {string} id
   * @returns {boolean} true when the manifest lists the dataset
   */
  handles(id) {
    return !!this.dm && this.dm.hasDataset(id);
  }

  /**
   * @param {string} id dataset id
   * @param {import('./DataManager.js').DataManager} dm
   * @returns {Promise<object>} parsed JSON of `manifest.datasets[id].file`
   */
  async load(id, dm) {
    const entry = dm.manifestEntry(id);
    if (!entry || !entry.file) throw new Error(`OsmStaticProvider: dataset "${id}" has no file in the manifest`);
    return dm.fetchJSONFile(entry.file, id);
  }

  /**
   * @param {{id:string, file:string}} meta chunk entry from a `chunks` list
   * @param {import('./DataManager.js').DataManager} dm
   * @returns {Promise<object>} FeatureCollection
   */
  async loadChunk(meta, dm) {
    return dm.fetchJSONFile(meta.file, `chunk:${meta.id}`);
  }

  /**
   * @returns {{provider:string}} provider name only; the manifest remains the source of truth
   */
  describe() {
    return { provider: this.name };
  }
}
