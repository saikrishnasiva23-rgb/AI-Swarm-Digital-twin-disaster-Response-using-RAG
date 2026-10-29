/**
 * EarthquakeSimulation — Localized Seismic Wave Propagation, Epicenter Beacon & Controlled Camera Shake.
 * Features:
 * - Dynamic Epicenter selection (Mudaliarpet, Coastal White Town, Sankaraparani Rural, or map click)
 * - Smooth camera transition directly toward the selected affected region before shaking starts
 * - Localized ground-motion camera shake with realistic buildup, peak, and decay envelope
 * - Concentric propagating P-waves (compressional cyan shockwave) and S-waves (shear amber/red wave fronts)
 * - Pulsing Mercalli Intensity indicator rings and structural vulnerability points
 * - Configurable magnitude, intensity, and duration (e.g. 10s) with smooth return to initial camera view on stop.
 */
import * as Cesium from 'cesium';

export const DEFAULT_EPICENTERS = {
  mudaliarpet: { lon: 79.812, lat: 11.918, name: 'Mudaliarpet Lowland Sub-Basin' },
  coastal: { lon: 79.838, lat: 11.932, name: 'Promenade Coastal Fault Line' },
  rural: { lon: 79.740, lat: 11.885, name: 'Sankaraparani River Valley Fault' },
  all: { lon: 79.810, lat: 11.930, name: 'Puducherry Municipal Core Epicenter' },
};

export const EARTHQUAKE_EPICENTER = {
  lon: 79.812,
  lat: 11.918,
  depthKm: 10,
  magnitude: '6.4 Mw',
  name: 'Mudaliarpet Lowland Sub-Basin',
};

export const STRUCTURAL_IMPACT_POINTS = [
  {
    name: 'Ariyankuppam River Bridge',
    type: 'BRIDGE',
    status: 'STRUCTURAL VULNERABILITY ALERT',
    detail: 'Pier micro-cracks detected · Heavy traffic diverted',
    coords: [79.815, 11.895, 20],
    color: '#ef4444',
  },
  {
    name: 'Sankaraparani Overpass Junction',
    type: 'OVERPASS',
    status: 'FRACTURE INSPECTION REQUIRED',
    detail: 'Expansion joint displacement · Structural integrity warning',
    coords: [79.740, 11.885, 22],
    color: '#f97316',
  },
  {
    name: 'Indira Gandhi Govt General Hospital',
    type: 'HOSPITAL',
    status: 'MASS CASUALTY PROTOCOL ACTIVE',
    detail: 'Triage wards mobilized · Auxiliary power engaged',
    coords: [79.832, 11.935, 30],
    color: '#38bdf8',
  },
  {
    name: 'JIPMER Super Specialty Hospital',
    type: 'HOSPITAL',
    status: 'REGIONAL SURGICAL TRIAGE',
    detail: 'Helipad operational · Disaster standby status',
    coords: [79.798, 11.956, 35],
    color: '#38bdf8',
  },
  {
    name: 'Gorimedu Municipal Stadium',
    type: 'SHELTER',
    status: 'PRIMARY CIVILIAN STAGING DEPOT',
    detail: 'Emergency medical camp · Capacity: 1,500 displaced citizens',
    coords: [79.810, 11.968, 30],
    color: '#22c55e',
  },
];

export class EarthquakeSimulation {
  /**
   * @param {Cesium.Viewer} viewer
   * @param {import('./DisasterCameraController.js').DisasterCameraController} cameraController
   */
  constructor(viewer, cameraController = null) {
    this.viewer = viewer;
    this.cameraController = cameraController;
    this.entities = [];
    this.isRunning = false;
    this._phase = 0;
    this.severity = 2; // Level 1 to 4
    this.durationSec = 12; // Duration in seconds
    this.enableCameraShake = true;

    // Active Epicenter coordinates
    this.epicenter = {
      lon: 79.812,
      lat: 11.918,
      depthKm: 10,
      name: 'Mudaliarpet Lowland Sub-Basin',
    };
  }

  /**
   * Set epicenter location dynamically based on selected area or coordinates
   */
  setEpicenter(lon, lat, name = 'Localized Seismic Epicenter') {
    this.epicenter.lon = lon;
    this.epicenter.lat = lat;
    this.epicenter.name = name;
    if (this.entities.length > 0) {
      this.mount();
    }
  }

  setArea(areaKey) {
    const preset = DEFAULT_EPICENTERS[areaKey] || DEFAULT_EPICENTERS.mudaliarpet;
    this.setEpicenter(preset.lon, preset.lat, preset.name);
  }

  setDuration(sec) {
    this.durationSec = Math.max(5, Math.min(60, sec));
  }

  mount() {
    this.clear();
    if (!this.viewer || !this.viewer.entities) return;

    const epic = this.epicenter;
    const sev = this.severity;
    const mag = (5.0 + sev * 0.7).toFixed(1);

    // 1. Epicenter Beacon & Label
    const epicBeacon = this.viewer.entities.add({
      name: `Seismic Epicenter: ${epic.name}`,
      position: Cesium.Cartesian3.fromDegrees(epic.lon, epic.lat, 20),
      point: {
        pixelSize: 18,
        color: Cesium.Color.fromCssColorString('#ef4444'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 3,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: {
        text: `💥 SEISMIC EPICENTER: Mw ${mag}\n[Depth: ${epic.depthKm} km · ${epic.name}]`,
        font: 'bold 11px "IBM Plex Sans", sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.fromCssColorString('#450a0a'),
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(0, -32),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 32000),
      },
    });
    this.entities.push(epicBeacon);

    // 2. Pulsing Epicenter Warning Ring (Mercalli Intensity Area)
    const intensityRing = this.viewer.entities.add({
      name: 'Earthquake Peak Intensity Ring',
      position: Cesium.Cartesian3.fromDegrees(epic.lon, epic.lat),
      ellipse: {
        semiMinorAxis: new Cesium.CallbackProperty(() => {
          const pulse = (this._phase * 40) % 900;
          return 500 + pulse;
        }, false),
        semiMajorAxis: new Cesium.CallbackProperty(() => {
          const pulse = (this._phase * 40) % 900;
          return 500 + pulse;
        }, false),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const pulse = (this._phase * 40) % 900;
            const alpha = Math.max(0.1, 0.65 - pulse / 1000);
            return Cesium.Color.fromCssColorString('#ef4444').withAlpha(alpha);
          }, false)
        ),
        outline: false,
      },
    });
    this.entities.push(intensityRing);

    // 3. Concentric Propagating P-Waves (Primary Compressional Shockwaves - Cyan)
    const pWaveCount = 3;
    for (let i = 0; i < pWaveCount; i++) {
      const pRing = this.viewer.entities.add({
        name: `Seismic P-Wave Shockwave Front ${i + 1}`,
        position: Cesium.Cartesian3.fromDegrees(epic.lon, epic.lat),
        ellipse: {
          semiMinorAxis: new Cesium.CallbackProperty(() => {
            const cycle = (this._phase * 1900 + i * 4200) % 18000;
            return 800 + cycle;
          }, false),
          semiMajorAxis: new Cesium.CallbackProperty(() => {
            const cycle = (this._phase * 1900 + i * 4200) % 18000;
            return 800 + cycle;
          }, false),
          material: new Cesium.ColorMaterialProperty(
            new Cesium.CallbackProperty(() => {
              const cycle = (this._phase * 1900 + i * 4200) % 18000;
              const alpha = Math.max(0.05, 0.45 - cycle / 18000);
              return Cesium.Color.fromCssColorString('#38bdf8').withAlpha(alpha);
            }, false)
          ),
          outline: false,
        },
      });
      this.entities.push(pRing);
    }

    // 4. Concentric Propagating S-Waves (Secondary Destructive Shear Waves - Amber/Red)
    const sWaveCount = 2;
    for (let i = 0; i < sWaveCount; i++) {
      const sRing = this.viewer.entities.add({
        name: `Seismic S-Wave Shear Front ${i + 1}`,
        position: Cesium.Cartesian3.fromDegrees(epic.lon, epic.lat),
        ellipse: {
          semiMinorAxis: new Cesium.CallbackProperty(() => {
            const cycle = (this._phase * 1150 + i * 5800) % 15000;
            return 600 + cycle;
          }, false),
          semiMajorAxis: new Cesium.CallbackProperty(() => {
            const cycle = (this._phase * 1150 + i * 5800) % 15000;
            return 600 + cycle;
          }, false),
          material: new Cesium.ColorMaterialProperty(
            new Cesium.CallbackProperty(() => {
              const cycle = (this._phase * 1150 + i * 5800) % 15000;
              const alpha = Math.max(0.08, 0.55 - cycle / 15000);
              return Cesium.Color.fromCssColorString('#ea580c').withAlpha(alpha);
            }, false)
          ),
          outline: false,
        },
      });
      this.entities.push(sRing);
    }

    // 5. Procedural Ground Fracture Crack Lines Radiating from Epicenter
    const crackBranches = 6;
    for (let b = 0; b < crackBranches; b++) {
      const baseAngle = (b * 2 * Math.PI) / crackBranches + 0.35;
      const segmentCount = 8;
      const points = [epic.lon, epic.lat];
      let curLon = epic.lon;
      let curLat = epic.lat;
      for (let s = 1; s <= segmentCount; s++) {
        const stepDist = 0.0018 + Math.sin(b * 3 + s) * 0.0005;
        const jitterAngle = baseAngle + Math.sin(s * 2.8 + b * 1.5) * 0.42;
        curLon += stepDist * Math.cos(jitterAngle);
        curLat += stepDist * 0.85 * Math.sin(jitterAngle);
        points.push(curLon, curLat);
      }
      const crackLine = this.viewer.entities.add({
        name: `Ground Rupture Fissure ${b + 1}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(points),
          width: 3.5,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.45,
            color: Cesium.Color.fromCssColorString('#f97316'),
          }),
        },
      });
      this.entities.push(crackLine);
    }

    // 6. Highlighted Affected Zone (Adjustable Circular/Irregular Zone Centered on Epicenter)
    const affectedZone = this.viewer.entities.add({
      name: `Earthquake Affected High-Damage Zone (${epic.name})`,
      position: Cesium.Cartesian3.fromDegrees(epic.lon, epic.lat),
      ellipse: {
        semiMinorAxis: 2600 + sev * 900,
        semiMajorAxis: 2600 + sev * 900,
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const pulse = Math.sin(this._phase * 3.2) * 0.06;
            return Cesium.Color.fromCssColorString('#ea580c').withAlpha(0.25 + pulse);
          }, false)
        ),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#ef4444'),
      },
    });
    this.entities.push(affectedZone);

    // 7. Critical Infrastructure Structural Vulnerability Markers
    STRUCTURAL_IMPACT_POINTS.forEach((pt) => {
      const pin = this.viewer.entities.add({
        name: pt.name,
        position: Cesium.Cartesian3.fromDegrees(pt.coords[0], pt.coords[1], pt.coords[2]),
        point: {
          pixelSize: 12,
          color: Cesium.Color.fromCssColorString(pt.color),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `⚠️ ${pt.name}\n[${pt.status}]\n${pt.detail}`,
          font: 'bold 10px "IBM Plex Sans", sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.fromCssColorString('#020617'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -26),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 22000),
        },
      });
      this.entities.push(pin);
    });

    if (this.viewer.scene) this.viewer.scene.requestRender();
  }

  update(dt = 0.016) {
    if (!this.isRunning) return;
    this._phase += dt * 0.9;
  }

  /**
   * Starts earthquake simulation:
   * 1. Smoothly flies camera toward the affected region
   * 2. Once arrived, triggers localized camera shake with buildup-peak-decay envelope
   */
  start() {
    this.isRunning = true;
    if (this.cameraController) {
      // 1. Move camera toward affected region before shaking starts
      this.cameraController.flyToEarthquakeCinematic(this.epicenter.lon, this.epicenter.lat, () => {
        // 2. Start localized shake centered on affected area
        if (this.isRunning && this.enableCameraShake) {
          this.cameraController.startLocalizedShake(
            this.epicenter.lon,
            this.epicenter.lat,
            0.8 + this.severity * 0.4,
            this.durationSec,
            () => {
              // On completion: restore initial camera smoothly
              this.pause();
            }
          );
        }
      });
    }
  }

  pause() {
    this.isRunning = false;
    if (this.cameraController) {
      this.cameraController.stopShake(false);
    }
  }

  resume() {
    this.isRunning = true;
    if (this.enableCameraShake && this.cameraController) {
      this.cameraController.startLocalizedShake(
        this.epicenter.lon,
        this.epicenter.lat,
        0.8 + this.severity * 0.4,
        this.durationSec
      );
    }
  }

  stop() {
    this.pause();
    if (this.cameraController) {
      this.cameraController.restoreInitialView();
    }
  }

  toggleCameraShake(enabled) {
    this.enableCameraShake = enabled;
    if (!enabled && this.cameraController) {
      this.cameraController.stopShake(false);
    } else if (enabled && this.isRunning && this.cameraController) {
      this.cameraController.startLocalizedShake(
        this.epicenter.lon,
        this.epicenter.lat,
        0.8 + this.severity * 0.4,
        this.durationSec
      );
    }
  }

  clear() {
    this.stop();
    this._phase = 0;
    if (this.viewer && this.viewer.entities) {
      this.entities.forEach((e) => this.viewer.entities.remove(e));
    }
    this.entities = [];
  }

  destroy() {
    this.clear();
  }
}
