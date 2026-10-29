/**
 * User location manager and map indicator for the Puducherry Digital Twin.
 * Supports map clicks, device GPS geolocation, and quick-selection of key disaster-prone localities.
 */
import * as Cesium from 'cesium';

export const PUDUCHERRY_PRESETS = [
  { name: 'Mudaliarpet (Low-lying Basin)', lon: 79.8058, lat: 11.9178, desc: 'Vulnerable to urban flooding & waterlogging' },
  { name: 'Promenade / White Town (Coastfront)', lon: 79.8359, lat: 11.9325, desc: 'Coastal zone vulnerable to storm surge & tsunami' },
  { name: 'Muthialpet (Urban Residential)', lon: 79.8349, lat: 11.9538, desc: 'Dense residential zone near northern canals' },
  { name: 'Odiansalai (Grand Canal basin)', lon: 79.8294, lat: 11.9268, desc: 'Low-lying municipal canal zone' },
  { name: 'Chunnambar / Nonankuppam (Estuary)', lon: 79.8105, lat: 11.8813, desc: 'River mouth & backwater surge zone' },
  { name: 'Kalapet (North Coastal strip)', lon: 79.8501, lat: 12.0301, desc: 'Fishing villages & highway coastal sector' },
  { name: 'Ariyur / Villianur (Inland plain)', lon: 79.6850, lat: 11.8850, desc: 'Agricultural plains along Sankaraparani river' },
  { name: 'Lawspet (Higher Ground)', lon: 79.8150, lat: 11.9650, desc: 'Elevated inland residential sector' },
];

export class UserLocationManager {
  /**
   * @param {Cesium.Viewer} viewer
   * @param {Function} onLocationChange callback when location updates
   */
  constructor(viewer, onLocationChange = null) {
    this.viewer = viewer;
    this.scene = viewer.scene;
    this.listeners = [];
    if (typeof onLocationChange === 'function') {
      this.listeners.push(onLocationChange);
    }
    this.onLocationChange = onLocationChange;
    this.currentLocation = { ...PUDUCHERRY_PRESETS[0], source: 'PRESET' }; // Default to Mudaliarpet

    // Visual pin on the map
    this.billboardCollection = this.scene.primitives.add(new Cesium.BillboardCollection({ scene: this.scene }));
    this.labelCollection = this.scene.primitives.add(new Cesium.LabelCollection({ scene: this.scene }));
    this.pin = null;
    this.label = null;

    this._createMarkerGraphics();
    this.updateMarker(this.currentLocation.lon, this.currentLocation.lat, this.currentLocation.name);
  }

  _createMarkerGraphics() {
    // Generate a vibrant amber/gold user location target beacon
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const c = 32;

    // Outer glow
    ctx.beginPath();
    ctx.arc(c, c, 28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
    ctx.fill();

    // Beacon ring
    ctx.beginPath();
    ctx.arc(c, c, 20, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.stroke();

    // Center focal dot
    ctx.beginPath();
    ctx.arc(c, c, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    this.markerImageUrl = canvas.toDataURL('image/png');
  }

  updateMarker(lon, lat, name) {
    const position = Cesium.Cartesian3.fromDegrees(lon, lat, 25);

    if (!this.pin) {
      this.pin = this.billboardCollection.add({
        position,
        image: this.markerImageUrl,
        width: 40,
        height: 40,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });

      this.label = this.labelCollection.add({
        position,
        text: `📍 YOU: ${name}`,
        font: 'bold 12px "IBM Plex Sans", sans-serif',
        fillColor: Cesium.Color.fromCssColorString('#fef08a'),
        outlineColor: Cesium.Color.fromCssColorString('#0f172a'),
        outlineWidth: 4,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -24),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    } else {
      this.pin.position = position;
      this.label.position = position;
      this.label.text = `📍 YOU: ${name}`;
    }

    this.scene.requestRender();
  }

  subscribe(callback) {
    if (typeof callback === 'function') {
      this.listeners.push(callback);
      if (this.currentLocation) {
        try {
          callback(this.currentLocation);
        } catch (e) {
          console.warn('[UserLocationManager] listener error:', e);
        }
      }
    }
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== callback);
    };
  }

  setLocation(lon, lat, name = 'Selected Location', source = 'MAP_CLICK') {
    this.currentLocation = { name, lon, lat, source };
    this.updateMarker(lon, lat, name);
    for (const listener of this.listeners) {
      try {
        listener(this.currentLocation);
      } catch (e) {
        console.warn('[UserLocationManager] listener error:', e);
      }
    }
  }

  requestDeviceLocation() {
    return new Promise((resolve, reject) => {
      if (!('geolocation' in navigator)) {
        reject(new Error('Geolocation is not supported by your browser.'));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lon = pos.coords.longitude;
          const lat = pos.coords.latitude;
          // Check if coordinates are within the broader Puducherry UTM bounding box
          // [79.60, 11.80, 79.92, 12.08]
          const inPondy = (lon >= 79.55 && lon <= 80.05 && lat >= 11.75 && lat <= 12.15);
          const name = inPondy ? 'GPS Device Location' : 'Device Location (Outside Puducherry Study Area)';
          this.setLocation(lon, lat, name, 'GPS');
          resolve(this.currentLocation);
        },
        (err) => {
          reject(err);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    });
  }

  flyTo(nav = null) {
    if (nav && nav.flyToView) {
      nav.flyToView({
        lon: this.currentLocation.lon,
        lat: this.currentLocation.lat,
        range: 1400,
        headingDeg: 0,
        pitchDeg: -45,
      }, { duration: 1.5 });
    } else {
      this.viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(this.currentLocation.lon, this.currentLocation.lat, 1200),
        duration: 1.5,
      });
    }
  }

  destroy() {
    this.billboardCollection.removeAll();
    this.labelCollection.removeAll();
    this.scene.primitives.remove(this.billboardCollection);
    this.scene.primitives.remove(this.labelCollection);
  }
}
