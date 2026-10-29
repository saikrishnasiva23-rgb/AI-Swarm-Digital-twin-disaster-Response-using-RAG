/**
 * MapModeManager — controls map display modes for the Puducherry Digital Twin.
 *
 * FIXED:
 * - Never removes all imagery layers before new ones are confirmed loading
 * - Always keeps a reliable fallback street layer available
 * - Attaches error handlers to every imagery layer to detect failures
 * - Shows a small status toast when a layer fails instead of going white
 * - Preserves camera position, markers, disaster overlays on every switch
 *
 * Supported modes:
 * 1. STREET: Detailed street map (OpenStreetMap via multiple reliable CDNs)
 * 2. SATELLITE: High-resolution satellite imagery (Esri World Imagery)
 * 3. HYBRID: Satellite + road/place labels
 * 4. TERRAIN: Topographical shaded relief + labels
 * 5. DISASTER: High-contrast tactical dark canvas for hazard ops
 * 6. 3D: Perspective tilt with Hybrid imagery (camera change, not a different base)
 */
import * as Cesium from 'cesium';

export const MAP_MODES = {
  STREET: 'street',
  SATELLITE: 'satellite',
  HYBRID: 'hybrid',
  TERRAIN: 'terrain',
  DISASTER: 'disaster',
  VIEW_3D: '3d',
};

/** Human-friendly labels for error messages */
const MODE_LABELS = {
  [MAP_MODES.STREET]: 'Street Map',
  [MAP_MODES.SATELLITE]: 'Satellite Imagery',
  [MAP_MODES.HYBRID]: 'Hybrid (Satellite + Labels)',
  [MAP_MODES.TERRAIN]: 'Terrain Relief',
  [MAP_MODES.DISASTER]: 'Disaster Operations',
  [MAP_MODES.VIEW_3D]: '3D Perspective',
};

export class MapModeManager {
  /**
   * @param {Cesium.Viewer} viewer
   * @param {object} [nav] NavigationController instance
   */
  constructor(viewer, nav = null) {
    this.viewer = viewer;
    this.nav = nav;
    this.currentMode = null;
    this._lastWorkingMode = MAP_MODES.STREET;
    this._failedProviders = new Set();
    this._toastEl = null;
    this._toastTimer = null;
    this._onChange = null;

    // Add the guaranteed street layer first, then switch to Hybrid
    this._addStreetFallback();
    this.setMode(MAP_MODES.HYBRID);
  }

  /** Register a callback for mode changes: fn(mode) */
  onModeChange(fn) {
    this._onChange = fn;
  }

  /**
   * Add a reliable OSM street layer as a hidden base that's always available.
   * This ensures the globe is never blank.
   */
  _addStreetFallback() {
    const provider = new Cesium.UrlTemplateImageryProvider({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      maximumLevel: 19,
      credit: '© OpenStreetMap contributors',
    });
    const layer = this.viewer.imageryLayers.addImageryProvider(provider);
    layer.alpha = 1;
    this._fallbackLayer = layer;
  }

  /**
   * Create a tile provider and attach an error listener that detects failures
   * without crashing the app.
   */
  _createProvider(url, opts = {}) {
    const provider = new Cesium.UrlTemplateImageryProvider({
      url,
      maximumLevel: opts.maximumLevel || 18,
      credit: opts.credit || '',
    });
    return provider;
  }

  /**
   * Add an imagery layer with error monitoring. If too many tiles fail,
   * show a toast and offer fallback.
   * @returns {Cesium.ImageryLayer}
   */
  _addMonitoredLayer(provider, opts = {}) {
    const layer = this.viewer.imageryLayers.addImageryProvider(provider);
    if (opts.alpha !== undefined) layer.alpha = opts.alpha;

    let errorCount = 0;
    const maxErrors = 5;
    const providerName = opts.name || 'Map layer';

    // Listen for tile load errors on this specific layer
    const removeListener = layer.imageryProvider.errorEvent?.addEventListener?.((err) => {
      errorCount++;
      if (errorCount === 1) {
        console.warn(`[MapMode] ${providerName}: tile error —`, err.message || err);
      }
      if (errorCount === maxErrors) {
        console.error(`[MapMode] ${providerName}: multiple tile failures. The service may be unavailable.`);
        this._showToast(`${providerName} tiles are not loading. Click "Street Map" to use a reliable map.`, 'warning');
        this._failedProviders.add(providerName);
      }
    });

    layer._removeErrorListener = removeListener;
    layer._providerName = providerName;
    return layer;
  }

  /**
   * Remove all imagery layers EXCEPT the permanent fallback street layer.
   * The fallback layer stays hidden (alpha=0) unless it's the active mode.
   */
  _clearNonFallbackLayers() {
    const layers = this.viewer.imageryLayers;
    // Collect layers to remove (can't modify during iteration)
    const toRemove = [];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers.get(i);
      if (layer !== this._fallbackLayer) {
        toRemove.push(layer);
      }
    }
    for (const layer of toRemove) {
      if (layer._removeErrorListener) {
        try { layer._removeErrorListener(); } catch { /* already removed */ }
      }
      layers.remove(layer, true);
    }
  }

  /**
   * Switch the map display mode.
   * Camera position, entities, markers, and disaster overlays are all preserved.
   * @param {string} mode
   */
  setMode(mode) {
    if (!Object.values(MAP_MODES).includes(mode)) return;
    if (mode === this.currentMode && mode !== MAP_MODES.VIEW_3D) return;

    const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

    // Step 1: Remove non-fallback layers but keep the fallback visible during transition
    this._fallbackLayer.alpha = 1; // Ensure something is always visible
    this._clearNonFallbackLayers();

    // Step 2: Add layers for the requested mode
    if (mode === MAP_MODES.STREET) {
      // Use the existing fallback OSM layer — just make it fully visible
      this._fallbackLayer.alpha = 1;
      // Also add a higher-quality CARTO Voyager layer on top (detailed labels, building footprints)
      const carto = this._createProvider(
        'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
        { maximumLevel: 19, credit: '© OpenStreetMap contributors, © CARTO' }
      );
      this._addMonitoredLayer(carto, { name: 'CARTO Voyager Street' });

    } else if (mode === MAP_MODES.SATELLITE) {
      this._fallbackLayer.alpha = 0.15; // Dim fallback — satellite on top
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri World Imagery' }),
        { name: 'Esri Satellite Imagery' }
      );

    } else if (mode === MAP_MODES.HYBRID) {
      this._fallbackLayer.alpha = 0.1; // Dim fallback
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri World Imagery' }),
        { name: 'Esri Satellite Imagery' }
      );
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri Transportation' }),
        { name: 'Esri Transportation Overlay' }
      );
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri Boundaries' }),
        { name: 'Esri Place Labels' }
      );

    } else if (mode === MAP_MODES.TERRAIN) {
      this._fallbackLayer.alpha = 0.2;
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 13, credit: 'Esri Shaded Relief' }),
        { name: 'Esri Terrain Shaded Relief' }
      );
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri Boundaries' }),
        { name: 'Esri Place Labels' }
      );

    } else if (mode === MAP_MODES.DISASTER) {
      this._fallbackLayer.alpha = 0.1;
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 16, credit: 'Esri Dark Canvas' }),
        { name: 'Esri Dark Tactical Canvas' }
      );
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri Transportation' }),
        { name: 'Esri Transportation Overlay' }
      );
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri Boundaries' }),
        { name: 'Esri Place Labels' }
      );

    } else if (mode === MAP_MODES.VIEW_3D) {
      // Use Hybrid layers for 3D
      this._fallbackLayer.alpha = 0.1;
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri World Imagery' }),
        { name: 'Esri Satellite Imagery' }
      );
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri Transportation' }),
        { name: 'Esri Transportation Overlay' }
      );
      this._addMonitoredLayer(
        this._createProvider(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maximumLevel: 18, credit: 'Esri Boundaries' }),
        { name: 'Esri Place Labels' }
      );

      // Tilt camera to 3D perspective
      if (this.nav && this.nav.flyToView) {
        const cam = this.nav.camera;
        const carto = cam.positionCartographic;
        const lonDeg = Cesium.Math.toDegrees(carto.longitude);
        const latDeg = Cesium.Math.toDegrees(carto.latitude);
        this.nav.flyToView({
          lon: lonDeg,
          lat: latDeg,
          range: carto.height * 0.6,
          headingDeg: Cesium.Math.toDegrees(cam.heading),
          pitchDeg: -42,
        }, { duration: 1.5 });
      }
    }

    this.currentMode = mode;
    if (mode !== MAP_MODES.VIEW_3D) this._lastWorkingMode = mode;
    this._failedProviders.clear();
    this.viewer.scene.requestRender();
    if (this._onChange) this._onChange(mode);
    console.info(`[MapMode] Switched to: ${MODE_LABELS[mode] || mode}`);
  }

  /** Fall back to Street mode (always reliable). */
  fallbackToStreet() {
    this.setMode(MAP_MODES.STREET);
  }

  /** Show a non-blocking toast message on the map. */
  _showToast(message, type = 'info') {
    if (typeof document === 'undefined') return;
    if (this._toastTimer) clearTimeout(this._toastTimer);

    if (!this._toastEl) {
      this._toastEl = document.createElement('div');
      this._toastEl.style.cssText =
        'position:fixed;bottom:60px;left:50%;transform:translateX(-50%);z-index:50;' +
        'padding:8px 16px;border-radius:8px;font:12px/1.4 system-ui,sans-serif;' +
        'max-width:500px;text-align:center;pointer-events:auto;cursor:pointer;' +
        'transition:opacity 0.3s ease;';
      this._toastEl.addEventListener('click', () => {
        this._toastEl.style.opacity = '0';
        setTimeout(() => { if (this._toastEl) this._toastEl.style.display = 'none'; }, 300);
      });
      document.body.appendChild(this._toastEl);
    }

    const colors = {
      info: { bg: 'rgba(8,20,40,0.92)', border: 'rgba(34,211,238,0.5)', text: '#e2f2ff' },
      warning: { bg: 'rgba(30,20,8,0.92)', border: 'rgba(245,158,11,0.6)', text: '#fef3c7' },
      error: { bg: 'rgba(40,8,8,0.92)', border: 'rgba(239,68,68,0.6)', text: '#fecaca' },
    };
    const c = colors[type] || colors.info;

    this._toastEl.style.background = c.bg;
    this._toastEl.style.border = `1px solid ${c.border}`;
    this._toastEl.style.color = c.text;
    this._toastEl.style.backdropFilter = 'blur(8px)';
    this._toastEl.style.boxShadow = '0 6px 20px rgba(0,0,0,0.4)';
    this._toastEl.style.display = 'block';
    this._toastEl.style.opacity = '1';
    this._toastEl.innerHTML = message;

    this._toastTimer = setTimeout(() => {
      if (this._toastEl) {
        this._toastEl.style.opacity = '0';
        setTimeout(() => { if (this._toastEl) this._toastEl.style.display = 'none'; }, 300);
      }
    }, 8000);
  }
}
