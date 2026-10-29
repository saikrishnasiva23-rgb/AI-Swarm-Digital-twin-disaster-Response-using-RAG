/**
 * DisasterSimulation — Realistic 3D Disaster Simulation Engine for Puducherry.
 * Features 5 distinct, physically animated 3D scenarios:
 * 1. FLOOD:
 *    - Visible Bay of Bengal coastal seawater surface entering from the coastal side
 *    - Continuous 3D water surface that visibly advances inland over low-lying terrain
 *    - Progressive rising water level (0.6m -> 4.2m) increasingly surrounding buildings and roads
 *    - Dynamic foaming wave crest line right at the advancing wavefront
 *    - Smooth cinematic camera tracking advancing water inland with return to command view
 *    - Full AI rescue deployment (NDRF boat, ALS ambulance, fire tender, SDRF truck)
 * 2. EARTHQUAKE:
 *    - Epicenter selection based on chosen affected area (Mudaliarpet, Coast, Rural, or map click)
 *    - Smooth camera flight toward affected region before localized shaking begins
 *    - Localized seismic ground-motion camera shake with realistic envelope (buildup, peak, decay)
 *    - Fast concentric propagating P-wave (cyan) and destructive S-wave (amber-red) shockwave rings
 *    - Pulsing Mercalli intensity warning ring and structural vulnerability tags
 *    - Smooth camera return to default command-center view on Stop or completion
 * 3. HEATWAVE:
 *    - Preserves exact reddish/amber thermal core and radiation gradient visualization
 * 4. TSUNAMI:
 *    - Visible 3D offshore ocean water surface in Bay of Bengal with wave swell
 *    - Distinct 3D incoming tsunami wave crest moving toward the coastline
 *    - Coastal seawall impact foam spray and rapid inland surge pool overtopping Beach Road
 *    - Offshore early warning buoy and coastal evacuation corridors
 * 5. CYCLONE:
 *    - Visible 3D rotating multi-arm spiral cloud system around calm eye
 *    - Rotating wind streamline vector field showing gale-force wind directions
 *    - Heavy rain and atmospheric gloom via StormAtmosphere
 */
import * as Cesium from 'cesium';
import { StormAtmosphere } from './StormAtmosphere.js';
import { DisasterCameraController } from './DisasterCameraController.js';
import { RescueResponseManager } from './RescueResponseManager.js';
import { EarthquakeSimulation } from './EarthquakeSimulation.js';
import { haversineDistanceM } from '../geo/distance.js';

export const SCENARIO_TYPES = {
  FLOOD: 'flood',
  TSUNAMI: 'tsunami',
  CYCLONE: 'cyclone',
  HEATWAVE: 'heatwave',
  EARTHQUAKE: 'earthquake',
};

// Puducherry geographical anchor zones & corridors
export const SIM_ZONES = {
  MUDALIARPET_BASIN: [
    79.795, 11.905,
    79.818, 11.905,
    79.825, 11.922,
    79.812, 11.930,
    79.798, 11.925,
  ],
  GRAND_CANAL_URBAN: [
    79.822, 11.920,
    79.835, 11.920,
    79.836, 11.952,
    79.826, 11.950,
  ],
  RIVER_VALLEY: [
    79.670, 11.870,
    79.730, 11.875,
    79.780, 11.890,
    79.775, 11.910,
    79.720, 11.895,
    79.665, 11.885,
  ],
  CHUNNAMBAR_ESTUARY: [
    79.790, 11.865,
    79.828, 11.865,
    79.828, 11.890,
    79.800, 11.890,
  ],
  TSUNAMI_STRIP_CRITICAL: [
    79.834, 11.910,
    79.845, 11.910,
    79.882, 12.055,
    79.865, 12.055,
    79.835, 11.960,
  ],
  TSUNAMI_STRIP_MODERATE: [
    79.825, 11.905,
    79.835, 11.910,
    79.865, 12.055,
    79.850, 12.055,
    79.820, 11.950,
  ],
  URBAN_HEAT_CORE: [
    79.815, 11.920,
    79.840, 11.920,
    79.840, 11.955,
    79.815, 11.955,
  ],
};

export const EVACUATION_ROUTES = [
  {
    name: 'Goubert Avenue to Gorimedu High Ground (via JN Street)',
    targetElevation: '+28m High Ground',
    coords: [
      79.835, 11.933,
      79.824, 11.938,
      79.815, 11.950,
      79.808, 11.968,
    ],
  },
  {
    name: 'Mudaliarpet Lowland to Ariyankuppam High School (via Cuddalore Rd)',
    targetElevation: '+18m Safe Ridge',
    coords: [
      79.805, 11.918,
      79.812, 11.905,
      79.815, 11.895,
      79.802, 11.898,
    ],
  },
  {
    name: 'Lawspet Lowlands to Lawspet High Ridge Staging Depot',
    targetElevation: '+24m High Ridge',
    coords: [
      79.820, 11.948,
      79.824, 11.958,
      79.828, 11.965,
    ],
  },
];

export const CRITICAL_MONITORING_POINTS = [
  {
    name: 'Indira Gandhi Govt General Hospital',
    type: 'HOSPITAL',
    coords: [79.832, 11.935],
    status: 'CASUALTY_STANDBY',
    alertText: '🏥 CRITICAL FACILITY: General Hospital 24/7 Casualty Ready',
  },
  {
    name: 'Mudaliarpet Low-Lying Underpass',
    type: 'ROAD_UNDERPASS',
    coords: [79.805, 11.918],
    status: 'INUNDATION_HAZARD',
    alertText: '⚠️ SUBMERGED UNDERPASS: Water Depth >2.5m (Road Blocked)',
  },
  {
    name: 'Grand Canal Tidal Sluice Gate',
    type: 'DRAINAGE_INFRASTRUCTURE',
    coords: [79.826, 11.922],
    status: 'BACKFLOW_DETECTED',
    alertText: '🌊 TIDAL BACKFLOW: High Tide Ingress into Boulevard',
  },
  {
    name: 'Puducherry Main Bus Stand Terminal',
    type: 'TRANSIT_HUB',
    coords: [79.816, 11.928],
    status: 'TRANSIT_DISRUPTED',
    alertText: '🚍 TRANSIT ADVISORY: Water Accumulation in Bus Bays',
  },
  {
    name: 'Velrampet Lake Spillway Overtopping',
    type: 'WATER_BODY',
    coords: [79.805, 11.908],
    status: 'BASIN_OVERFLOW',
    alertText: '🌊 LAKE OVERFLOW: Velrampet Catchment at 112% Capacity',
  },
];

export class DisasterSimulation {
  /**
   * @param {Cesium.Viewer} viewer
   * @param {object} [options]
   */
  constructor(viewer, { onStateChange = null } = {}) {
    this.viewer = viewer;
    this.scene = viewer ? viewer.scene : null;
    this.onStateChange = onStateChange;

    this.activeScenario = SCENARIO_TYPES.FLOOD;
    this.selectedArea = 'mudaliarpet';
    this.floodOrigin = 'coastal_surge';
    this.severity = 2; // 1 to 4
    this.isRunning = false;
    this.simulationTime = 0; // minutes
    this.speedMultiplier = 1;
    this.showZones = true;
    this.timer = null;

    // Continuous floodwater progression parameter (0.05 to 1.0)
    this.floodProgression = 0.25;
    this.isFollowingFloodCamera = false;

    // Tsunami wave progression (0.0 offshore -> 1.0 shoreline -> continuous inland advance)
    this.tsunamiProgress = 0.0;

    // Cyclone rotation angle
    this.cycloneAngle = 0;

    // Heat Wave thermal center coordinates (dynamic map click)
    this.heatCenter = {
      lon: 79.828,
      lat: 11.936,
      name: 'Puducherry Municipal Core',
    };

    // Animation state
    this._phase = 0;
    this._preRenderRemove = null;

    // Sub-systems
    this.cameraController = new DisasterCameraController(viewer);
    this.rescueManager = new RescueResponseManager(viewer);
    this.earthquakeSim = new EarthquakeSimulation(viewer, this.cameraController);
    this.storm = new StormAtmosphere(viewer, { intensity: 0.75 });

    // Cesium entity collection
    this.entities = [];

    this._startAnimationLoop();
    this._applySimulation();
  }

  _startAnimationLoop() {
    if (this.scene && this.scene.preRender) {
      this._preRenderRemove = this.scene.preRender.addEventListener(() => {
        this._tickAnimation();
      });
    }
  }

  _tickAnimation() {
    if (!this.isRunning) return;
    const dt = 0.016 * this.speedMultiplier;
    this._phase += 0.035 * this.speedMultiplier;

    // 1. Advance flood progression smoothly
    if (this.activeScenario === SCENARIO_TYPES.FLOOD) {
      this.floodProgression = Math.min(1.0, this.floodProgression + 0.0007 * this.speedMultiplier);
      this.rescueManager.update(dt);

      // Smoothly follow advancing floodwater if camera tracking is active
      if (this.isFollowingFloodCamera && this.cameraController) {
        this.cameraController.trackFloodAdvancement(this.floodProgression);
        if (this.floodProgression >= 0.99) {
          this.isFollowingFloodCamera = false;
        }
      }
    }
    // 2. Advance tsunami wave approach and continuous inland propagation
    else if (this.activeScenario === SCENARIO_TYPES.TSUNAMI) {
      this.tsunamiProgress += 0.00075 * this.speedMultiplier;
      this.rescueManager.update(dt);
    }
    // 3. Advance cyclone rotation
    else if (this.activeScenario === SCENARIO_TYPES.CYCLONE) {
      this.cycloneAngle += 0.03 * this.speedMultiplier;
    }
    // 4. Advance earthquake seismic waves
    else if (this.activeScenario === SCENARIO_TYPES.EARTHQUAKE) {
      this.earthquakeSim.update(dt);
    }

    if (this.scene) {
      this.scene.requestRender();
    }
  }

  setScenario(type) {
    if (Object.values(SCENARIO_TYPES).includes(type)) {
      this.activeScenario = type;
      // Manage atmospheric storm
      if (type === SCENARIO_TYPES.FLOOD || type === SCENARIO_TYPES.CYCLONE) {
        if (this.isRunning) this.storm.start();
      } else {
        this.storm.stop();
      }
      this.reset();
    }
  }

  setArea(area) {
    this.selectedArea = area;
    if (this.earthquakeSim) {
      this.earthquakeSim.setArea(area);
    }
    this._applySimulation();
    this._notify();
  }

  setHeatCenter(lon, lat, name = 'Selected Thermal Core Area') {
    this.heatCenter = { lon, lat, name };
    if (this.activeScenario === SCENARIO_TYPES.HEATWAVE) {
      this._applySimulation();
      this._notify();
    }
  }

  setFloodOrigin(origin) {
    this.floodOrigin = origin;
    this._applySimulation();
    this._notify();
  }

  setSpeedMultiplier(mult) {
    this.speedMultiplier = Math.max(1, Math.min(10, mult));
    this.rescueManager.setSpeedMultiplier(this.speedMultiplier);
    this._notify();
  }

  setRainIntensity(pct) {
    this.storm.setIntensity(pct);
  }

  setSeverity(level) {
    this.severity = Math.max(1, Math.min(4, level));
    if (this.earthquakeSim) this.earthquakeSim.severity = this.severity;
    this._applySimulation();
    this._notify();
  }

  setFloodProgression(prog) {
    this.floodProgression = Math.max(0.05, Math.min(1.0, prog));
    if (this.scene) this.scene.requestRender();
    this._notify();
  }

  /**
   * Evaluates whether a geographic point falls inside the current simulated disaster's affected zone.
   * @param {number} lon
   * @param {number} lat
   * @returns {object} Disaster assessment details
   */
  evaluateLocationImpact(lon, lat) {
    const scen = this.activeScenario;
    const sev = this.severity;

    // 1. EARTHQUAKE
    if (scen === SCENARIO_TYPES.EARTHQUAKE && this.earthquakeSim) {
      const epic = this.earthquakeSim.epicenter;
      const distM = haversineDistanceM(lon, lat, epic.lon, epic.lat);
      const maxRadiusM = 2600 + sev * 900;
      const isAffected = distM <= maxRadiusM;

      let tier = 'OUTSIDE_HAZARD_ZONE';
      let tierLabel = 'Normal Status (Outside Direct Seismic Perimeter)';
      let damageDesc = 'No structural failure predicted. Minor vibration felt.';
      if (distM <= 1200) {
        tier = 'CRITICAL_ZONE_1';
        tierLabel = 'Tier 1: Heavy Surface Rupture & Structural Failure (MMI VIII–IX)';
        damageDesc = 'High probability of partial/total building collapses, foundation cracks, gas/water main breaks.';
      } else if (distM <= 2800) {
        tier = 'HIGH_ZONE_2';
        tierLabel = 'Tier 2: Strong Ground Motion & Structural Risk (MMI VII)';
        damageDesc = 'Cracked load-bearing walls, fallen parapets, road displacement, non-structural debris hazards.';
      } else if (distM <= maxRadiusM) {
        tier = 'MODERATE_ZONE_3';
        tierLabel = 'Tier 3: Moderate Seismic Shaking (MMI VI)';
        damageDesc = 'Fallen plaster, shattered window glazing, minor road fissures.';
      }

      return {
        isAffected,
        scenario: scen,
        scenarioLabel: 'Earthquake Mainshock',
        severity: sev,
        severityLabel: ['Low Advisory', 'Moderate Alert', 'High Emergency', 'Critical Disaster'][sev - 1],
        epicenter: epic,
        distanceM: distM,
        radiusM: maxRadiusM,
        tier,
        tierLabel,
        damageDesc,
        estimatedMagnitude: `${(5.0 + sev * 0.7).toFixed(1)} Mw`,
        focalDepth: '10 km',
      };
    }

    // 2. HEATWAVE
    if (scen === SCENARIO_TYPES.HEATWAVE) {
      const center = this.heatCenter || { lon: 79.828, lat: 11.936, name: 'Puducherry Municipal Core' };
      const distM = haversineDistanceM(lon, lat, center.lon, center.lat);
      const maxRadiusM = 4200 + sev * 1100;
      const isAffected = distM <= maxRadiusM;

      let tier = 'OUTSIDE_HAZARD_ZONE';
      let tierLabel = 'Normal Status (Outside Thermal Core Perimeter)';
      let damageDesc = 'Normal coastal tropical weather conditions.';
      if (distM <= 1500) {
        tier = 'CRITICAL_ZONE_1';
        tierLabel = 'Tier 1: Extreme Thermal Island Core (>42°C / Severe Danger)';
        damageDesc = 'Imminent risk of heatstroke, severe dehydration, power grid overload.';
      } else if (distM <= 3000) {
        tier = 'HIGH_ZONE_2';
        tierLabel = 'Tier 2: High Convective Heat Perimeter (39°C - 42°C)';
        damageDesc = 'Elevated heat exhaustion risk for outdoor workers and elderly citizens.';
      } else if (distM <= maxRadiusM) {
        tier = 'MODERATE_ZONE_3';
        tierLabel = 'Tier 3: Ambient Heat Island Advisory Belt (37°C - 39°C)';
        damageDesc = 'Thermal discomfort; hydration vigilance recommended.';
      }

      return {
        isAffected,
        scenario: scen,
        scenarioLabel: 'Extreme Urban Heatwave',
        severity: sev,
        severityLabel: ['Low Advisory', 'Moderate Alert', 'High Emergency', 'Critical Disaster'][sev - 1],
        center,
        distanceM: distM,
        radiusM: maxRadiusM,
        tier,
        tierLabel,
        damageDesc,
        ambientTemp: `${(39.5 + sev * 1.8).toFixed(1)} °C`,
      };
    }

    // 3. FLOOD
    if (scen === SCENARIO_TYPES.FLOOD) {
      const westLon = 79.840 - this.floodProgression * 0.042;
      const isCoastInundated = lon >= (westLon - 0.005) && lon <= 79.845 && lat >= 11.880 && lat <= 11.975;
      const inBasin = lon >= 79.802 && lon <= 79.825 && lat >= 11.910 && lat <= 11.930;
      const isAffected = isCoastInundated || inBasin;

      return {
        isAffected,
        scenario: scen,
        scenarioLabel: 'Coastal & Urban Monsoon Flood',
        severity: sev,
        severityLabel: ['Low Advisory', 'Moderate Alert', 'High Emergency', 'Critical Disaster'][sev - 1],
        floodDepthM: `${(0.8 + this.floodProgression * (1.8 + sev * 0.75)).toFixed(1)} m`,
        tier: isAffected ? 'CRITICAL_INUNDATION' : 'DRY_GROUND',
        tierLabel: isAffected ? 'Active Urban Inundation & Street Runoff Zone' : 'Outside Flood Inundation Fringe',
        damageDesc: isAffected ? 'Submerged roads, contaminated water supply, ground-floor inundation.' : 'Dry ground.',
      };
    }

    // 4. TSUNAMI
    if (scen === SCENARIO_TYPES.TSUNAMI) {
      const waveLon = this.tsunamiProgress <= 1.0
        ? 80.14 - this.tsunamiProgress * 0.30
        : 79.840 - (this.tsunamiProgress - 1.0) * 0.085;
      const isAffected = (this.tsunamiProgress >= 0.70) && lon >= (waveLon - 0.008) && lon <= 79.845 && lat >= 11.840 && lat <= 12.060;

      return {
        isAffected,
        scenario: scen,
        scenarioLabel: 'Tsunami Marine Inundation Surge',
        severity: sev,
        severityLabel: ['Low Advisory', 'Moderate Alert', 'High Emergency', 'Critical Disaster'][sev - 1],
        surgeHeightM: `${(this.severity * 1.3).toFixed(1)} m`,
        tier: isAffected ? (this.tsunamiProgress > 1.0 ? 'INLAND_SURGE' : 'COASTAL_IMPACT') : 'HIGH_GROUND',
        tierLabel: isAffected ? 'Tsunami Inundation & Coastal Debris Hazard Zone' : 'Elevated Safe Sector',
        damageDesc: isAffected ? 'Catastrophic marine wave impact, structural scouring, seawall overtopping.' : 'Outside wave surge path.',
      };
    }

    // 5. CYCLONE
    if (scen === SCENARIO_TYPES.CYCLONE) {
      const distM = haversineDistanceM(lon, lat, 79.96, 11.89);
      const isAffected = distM <= 26000;

      return {
        isAffected,
        scenario: scen,
        scenarioLabel: 'Severe Cyclonic Storm & Gale Winds',
        severity: sev,
        severityLabel: ['Low Advisory', 'Moderate Alert', 'High Emergency', 'Critical Disaster'][sev - 1],
        windSpeed: `${60 + sev * 28} km/h`,
        tier: distM <= 12000 ? 'EYEWALL_GALE' : 'OUTER_RAINBAND',
        tierLabel: distM <= 12000 ? 'Severe Eyewall Gale & Storm Surge Zone' : 'Outer Rainband Precautionary Zone',
        damageDesc: isAffected ? 'Uprooted trees, severed electrical lines, high projectile risk.' : 'Low gale risk.',
      };
    }

    return {
      isAffected: false,
      scenario: scen,
      tier: 'NORMAL',
      tierLabel: 'Normal Status — No Active Hazard',
      damageDesc: 'Normal ambient conditions.',
    };
  }

  /**
   * Fly to dedicated cinematic camera view for the current scenario
   */
  flyToCinematicCam() {
    if (!this.cameraController) return;

    if (this.activeScenario === SCENARIO_TYPES.FLOOD) {
      this.isFollowingFloodCamera = true;
      this.cameraController.flyToFloodCinematic();
    } else if (this.activeScenario === SCENARIO_TYPES.CYCLONE) {
      this.cameraController.flyToCycloneCinematic();
    } else if (this.activeScenario === SCENARIO_TYPES.TSUNAMI) {
      this.cameraController.flyToTsunamiCinematic();
    } else if (this.activeScenario === SCENARIO_TYPES.EARTHQUAKE) {
      this.cameraController.flyToEarthquakeCinematic(
        this.earthquakeSim.epicenter.lon,
        this.earthquakeSim.epicenter.lat
      );
    } else {
      this.cameraController.restoreInitialView();
    }
  }

  toggleCameraShake(enabled) {
    if (this.earthquakeSim) {
      this.earthquakeSim.toggleCameraShake(enabled);
    }
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;

    if (this.activeScenario === SCENARIO_TYPES.FLOOD) {
      this.storm.start();
      this.rescueManager.resume();
      this.isFollowingFloodCamera = true;
    } else if (this.activeScenario === SCENARIO_TYPES.CYCLONE) {
      this.storm.start();
    } else if (this.activeScenario === SCENARIO_TYPES.TSUNAMI) {
      this.rescueManager.resume();
    } else if (this.activeScenario === SCENARIO_TYPES.EARTHQUAKE) {
      this.earthquakeSim.start();
    }

    this.timer = setInterval(() => {
      this.simulationTime += 5 * this.speedMultiplier;
      this._updateDynamicState();
      this._notify();
    }, 1000);

    if (this.scene) this.scene.requestRender();
    this._notify();
  }

  pause() {
    this.isRunning = false;
    this.isFollowingFloodCamera = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.storm.pause();
    this.rescueManager.pause();
    if (this.earthquakeSim) this.earthquakeSim.pause();
    if (this.scene) this.scene.requestRender();
    this._notify();
  }

  stop() {
    this.pause();
    this.simulationTime = 0;
    this._phase = 0;
    this.floodProgression = 0.05;
    this.tsunamiProgress = 0.0;
    this.cycloneAngle = 0;
    this.isFollowingFloodCamera = false;
    this.storm.stop();
    this.rescueManager.clear();
    if (this.earthquakeSim) this.earthquakeSim.clear();
    this._clearEntities();
    if (this.cameraController) {
      this.cameraController.restoreInitialView();
    }
    this._notify();
  }

  reset() {
    this.pause();
    this.simulationTime = 0;
    this._phase = 0;
    this.floodProgression = 0.25;
    this.tsunamiProgress = 0.0;
    this.cycloneAngle = 0;
    this.isFollowingFloodCamera = false;
    this.storm.stop();
    this.rescueManager.reset();
    if (this.earthquakeSim) this.earthquakeSim.clear();
    this._applySimulation();
    this._notify();
  }

  generate() {
    this._applySimulation();
    this.start();
    this.flyToCinematicCam();
  }

  clear() {
    this.stop();
  }

  toggleZones(visible) {
    this.showZones = visible;
    this.entities.forEach((e) => { e.show = visible; });
    if (this.scene) this.scene.requestRender();
    this._notify();
  }

  _clearEntities() {
    if (this.viewer && this.viewer.entities) {
      this.entities.forEach((e) => this.viewer.entities.remove(e));
    }
    this.entities = [];
  }

  _applySimulation() {
    this._clearEntities();
    this.rescueManager.clear();
    if (this.earthquakeSim) this.earthquakeSim.clear();

    if (!this.viewer || !this.viewer.entities) return;

    if (this.activeScenario === SCENARIO_TYPES.FLOOD) {
      this._buildRealisticFloodSimulation();
      this.rescueManager.mount();
    } else if (this.activeScenario === SCENARIO_TYPES.TSUNAMI) {
      this._buildRealisticTsunamiSimulation();
      this.rescueManager.mount();
    } else if (this.activeScenario === SCENARIO_TYPES.CYCLONE) {
      this._buildRealisticCycloneSimulation();
    } else if (this.activeScenario === SCENARIO_TYPES.EARTHQUAKE) {
      this.earthquakeSim.mount();
    } else if (this.activeScenario === SCENARIO_TYPES.HEATWAVE) {
      this._buildHeatwaveOverlay();
    }

    if (this.scene) this.scene.requestRender();
  }

  // ==============================================================
  // 1. REALISTIC 3D FLOODWATER PROPAGATION ENGINE
  // ==============================================================
  _buildRealisticFloodSimulation() {
    const sev = this.severity;

    // A. Dynamic Continuous Water Surface Material (Translucent Blue-Green with Wave Reflections)
    const continuousWaterMaterial = new Cesium.ColorMaterialProperty(
      new Cesium.CallbackProperty(() => {
        const shimmer = Math.sin(this._phase * 2.4) * 0.06;
        // Translucent blue-green water (#0284c7 / #0891b2)
        return Cesium.Color.fromCssColorString('#0284c7').withAlpha(0.64 + shimmer);
      }, false)
    );

    const foamingCrestMaterial = new Cesium.PolylineGlowMaterialProperty({
      glowPower: 0.58,
      color: Cesium.Color.fromCssColorString('#e0f2fe'),
    });

    // B. Visible Bay of Bengal Coastal Seawater Body (Seawater Entering from the Sea)
    const offshoreSeaSurface = this.viewer.entities.add({
      name: 'Bay of Bengal Coastal Seawater Surface (Tidal Ingress Source)',
      polygon: {
        hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray([
          79.838, 11.885,
          79.915, 11.885,
          79.915, 11.970,
          79.838, 11.970,
        ])),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const seaShimmer = Math.cos(this._phase * 2.0) * 0.05;
            return Cesium.Color.fromCssColorString('#0369a1').withAlpha(0.74 + seaShimmer);
          }, false)
        ),
        height: 1.0,
        outline: false,
      },
    });
    this.entities.push(offshoreSeaSurface);

    // C. Continuous Advancing Water Body Mesh with Broad Gently Curved Leading Edge (No Sharp Points)
    // Seamlessly connects Bay of Bengal offshore waters into Puducherry urban plain
    const floodWaterBody = this.viewer.entities.add({
      name: 'Continuous Coastal & Inland Floodwater Surface',
      polygon: {
        hierarchy: new Cesium.CallbackProperty(() => {
          const steps = 36;
          const minLat = 11.882;
          const maxLat = 11.972;
          const polygonCoords = [];

          // 1. Trace broad curved leading front from North to South (smooth mathematical curve)
          for (let i = steps; i >= 0; i--) {
            const t = i / steps;
            const lat = minLat + t * (maxLat - minLat);
            // Natural Puducherry coastal baseline
            const baseLon = 79.833 + t * 0.014 - 0.004 * Math.sin(t * Math.PI);
            // Broad gentle bow across the whole urban plain (NO sharp point)
            const broadBow = Math.sin(t * Math.PI);
            const naturalCurvature = 0.0022 * Math.sin(t * 3.5 * Math.PI) + 0.0012 * Math.cos(t * 6.0 * Math.PI);
            // Incursion expands laterally and advances inland smoothly
            const incursion = this.floodProgression * (0.042 * (0.70 + 0.30 * broadBow)) + naturalCurvature * this.floodProgression;
            const lon = baseLon - incursion;
            polygonCoords.push(lon, lat);
          }

          // 2. Connect seamlessly to eastern offshore ocean boundary in Bay of Bengal
          polygonCoords.push(79.915, minLat);
          polygonCoords.push(79.915, maxLat);

          return new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(polygonCoords));
        }, false),
        material: continuousWaterMaterial,
        // Water level rises progressively as flood advances inland (0.8m -> 3.8m+)
        height: new Cesium.CallbackProperty(() => {
          return 0.8 + this.floodProgression * (1.8 + sev * 0.75);
        }, false),
        extrudedHeight: 0,
        outline: false,
      },
    });
    this.entities.push(floodWaterBody);

    // D. Multiple Animated Wave Fronts & Surface Ripples
    // 1. Primary Leading Foaming Wavefront Crest (Froth & Foam Line)
    const primaryCrest = this.viewer.entities.add({
      name: 'Primary Leading Wavefront Crest (Frothing Foam Fringe)',
      polyline: {
        positions: new Cesium.CallbackProperty(() => {
          const steps = 36;
          const minLat = 11.882;
          const maxLat = 11.972;
          const points = [];
          const curH = 0.9 + this.floodProgression * (2.0 + sev * 0.8);

          for (let i = steps; i >= 0; i--) {
            const t = i / steps;
            const lat = minLat + t * (maxLat - minLat);
            const baseLon = 79.833 + t * 0.014 - 0.004 * Math.sin(t * Math.PI);
            const broadBow = Math.sin(t * Math.PI);
            const naturalCurvature = 0.0022 * Math.sin(t * 3.5 * Math.PI) + 0.0012 * Math.cos(t * 6.0 * Math.PI);
            const incursion = this.floodProgression * (0.042 * (0.70 + 0.30 * broadBow)) + naturalCurvature * this.floodProgression;
            const lon = baseLon - incursion;
            const rippleZ = Math.sin(this._phase * 3.2 + t * 6 * Math.PI) * 0.15;
            points.push(lon, lat, curH + rippleZ);
          }
          return Cesium.Cartesian3.fromDegreesArrayHeights(points);
        }, false),
        width: 7,
        material: foamingCrestMaterial,
      },
    });
    this.entities.push(primaryCrest);

    // 2. Secondary Trailing Wave Swell Ribbon (Cyan highlight)
    const secondarySwell = this.viewer.entities.add({
      name: 'Secondary Trailing Flood Wavefront',
      polyline: {
        positions: new Cesium.CallbackProperty(() => {
          const steps = 30;
          const minLat = 11.886;
          const maxLat = 11.968;
          const points = [];
          const curH = 0.75 + this.floodProgression * (1.9 + sev * 0.8);

          for (let i = steps; i >= 0; i--) {
            const t = i / steps;
            const lat = minLat + t * (maxLat - minLat);
            const baseLon = 79.833 + t * 0.014 - 0.004 * Math.sin(t * Math.PI);
            const broadBow = Math.sin(t * Math.PI);
            const incursion = (this.floodProgression * 0.85) * (0.040 * (0.70 + 0.30 * broadBow));
            const lon = (baseLon - incursion) + 0.0035;
            points.push(lon, lat, curH);
          }
          return Cesium.Cartesian3.fromDegreesArrayHeights(points);
        }, false),
        width: 4.5,
        material: new Cesium.PolylineGlowMaterialProperty({
          glowPower: 0.5,
          color: Cesium.Color.fromCssColorString('#38bdf8'),
        }),
      },
    });
    this.entities.push(secondarySwell);

    // 3. Tertiary Coastal Surface Ripple Line
    const tertiaryRipple = this.viewer.entities.add({
      name: 'Tertiary Tidal Swell Ripple Line',
      polyline: {
        positions: new Cesium.CallbackProperty(() => {
          const steps = 24;
          const minLat = 11.890;
          const maxLat = 11.964;
          const points = [];
          const curH = 0.65 + this.floodProgression * (1.7 + sev * 0.8);

          for (let i = steps; i >= 0; i--) {
            const t = i / steps;
            const lat = minLat + t * (maxLat - minLat);
            const baseLon = 79.833 + t * 0.014 - 0.004 * Math.sin(t * Math.PI);
            const broadBow = Math.sin(t * Math.PI);
            const incursion = (this.floodProgression * 0.65) * (0.038 * (0.70 + 0.30 * broadBow));
            const lon = (baseLon - incursion) + 0.0075;
            points.push(lon, lat, curH);
          }
          return Cesium.Cartesian3.fromDegreesArrayHeights(points);
        }, false),
        width: 3,
        material: new Cesium.PolylineGlowMaterialProperty({
          glowPower: 0.35,
          color: Cesium.Color.fromCssColorString('#0284c7'),
        }),
      },
    });
    this.entities.push(tertiaryRipple);

    // E. Mudaliarpet Submerged Basin Inundation Pool (Deep Water Accumulation)
    const basinPool = this.viewer.entities.add({
      name: 'Mudaliarpet Lowland Submerged Water Pool',
      polygon: {
        hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(SIM_ZONES.MUDALIARPET_BASIN)),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const ripple = Math.cos(this._phase * 1.8) * 0.05;
            return Cesium.Color.fromCssColorString('#0369a1').withAlpha(0.68 + ripple);
          }, false)
        ),
        // Progressively deepens as water accumulates
        height: new Cesium.CallbackProperty(() => {
          return 0.8 + this.floodProgression * (2.2 + sev * 0.85);
        }, false),
        outline: false,
      },
    });
    this.entities.push(basinPool);

    // F. 4-Tier Dynamic Risk Halos
    const critZone = this.viewer.entities.add({
      name: 'Critical Inundation Risk Zone (>2.5m Water Depth)',
      polygon: {
        hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(SIM_ZONES.MUDALIARPET_BASIN)),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const pulse = Math.sin(this._phase * 3.0) * 0.06;
            return Cesium.Color.fromCssColorString('#dc2626').withAlpha(0.32 + pulse);
          }, false)
        ),
        height: new Cesium.CallbackProperty(() => {
          return 1.0 + this.floodProgression * (2.4 + sev * 0.85);
        }, false),
        outline: false,
      },
    });
    this.entities.push(critZone);

    const highZone = this.viewer.entities.add({
      name: 'High Risk Drainage Corridor (Grand Canal Sluice)',
      polygon: {
        hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(SIM_ZONES.GRAND_CANAL_URBAN)),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const pulse = Math.cos(this._phase * 2.4) * 0.05;
            return Cesium.Color.fromCssColorString('#ea580c').withAlpha(0.30 + pulse);
          }, false)
        ),
        height: new Cesium.CallbackProperty(() => {
          return 0.8 + this.floodProgression * (1.8 + sev * 0.7);
        }, false),
        outline: false,
      },
    });
    this.entities.push(highZone);

    // G. Critical Infrastructure Monitoring Beacons & Pulsing Warning Rings
    CRITICAL_MONITORING_POINTS.forEach((pt) => {
      const ring = this.viewer.entities.add({
        name: `Warning Buffer: ${pt.name}`,
        position: Cesium.Cartesian3.fromDegrees(pt.coords[0], pt.coords[1]),
        ellipse: {
          semiMinorAxis: new Cesium.CallbackProperty(() => 70 + ((this._phase * 14) % 160), false),
          semiMajorAxis: new Cesium.CallbackProperty(() => 70 + ((this._phase * 14) % 160), false),
          material: new Cesium.ColorMaterialProperty(
            new Cesium.CallbackProperty(() => {
              const alpha = Math.max(0.1, 0.60 - ((this._phase * 14) % 160) / 180);
              return Cesium.Color.fromCssColorString(pt.type === 'HOSPITAL' ? '#38bdf8' : '#ef4444').withAlpha(alpha);
            }, false)
          ),
          outline: false,
        },
      });
      ring._isFloodMarker = true;
      ring._disasterType = 'Flood';
      this.entities.push(ring);

      const labelPin = this.viewer.entities.add({
        name: pt.name,
        position: Cesium.Cartesian3.fromDegrees(pt.coords[0], pt.coords[1], 40),
        point: {
          pixelSize: 11,
          color: Cesium.Color.fromCssColorString(pt.type === 'HOSPITAL' ? '#38bdf8' : '#f87171'),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: pt.alertText,
          font: 'bold 10.5px "IBM Plex Sans", sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.fromCssColorString('#020617'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -24),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 18000),
        },
      });
      labelPin._isFloodMarker = true;
      labelPin._disasterType = 'Flood';
      this.entities.push(labelPin);
    });

    // Dedicated Simulated Flood Emergency Marker (Right-Click for SOS)
    const floodSosMarker = this.viewer.entities.add({
      id: 'simulated-flood-marker',
      name: 'Simulated Flood Emergency Marker',
      position: Cesium.Cartesian3.fromDegrees(79.824, 11.926, 32),
      point: {
        pixelSize: 18,
        color: Cesium.Color.fromCssColorString('#dc2626'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 3.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      ellipse: {
        semiMinorAxis: new Cesium.CallbackProperty(() => 110 + ((this._phase * 16) % 190), false),
        semiMajorAxis: new Cesium.CallbackProperty(() => 110 + ((this._phase * 16) % 190), false),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const alpha = Math.max(0.12, 0.65 - ((this._phase * 16) % 190) / 210);
            return Cesium.Color.fromCssColorString('#ef4444').withAlpha(alpha);
          }, false)
        ),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#fca5a5'),
      },
      label: {
        text: '🌊 SIMULATED FLOOD EMERGENCY\n(Right-Click to Send SOS)',
        font: 'bold 12px "IBM Plex Sans", sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.fromCssColorString('#7f1d1d'),
        outlineWidth: 4,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(0, -32),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 35000),
      },
    });
    floodSosMarker._isFloodMarker = true;
    floodSosMarker._disasterType = 'Flood';
    this.entities.push(floodSosMarker);

    // H. Glowing Evacuation Corridors to High Ground
    EVACUATION_ROUTES.forEach((route) => {
      const evacLine = this.viewer.entities.add({
        name: `Active Evacuation Route: ${route.name}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(route.coords),
          width: 7,
          material: new Cesium.PolylineArrowMaterialProperty(
            Cesium.Color.fromCssColorString('#22c55e')
          ),
        },
      });
      this.entities.push(evacLine);

      const endLon = route.coords[route.coords.length - 2];
      const endLat = route.coords[route.coords.length - 1];
      const beacon = this.viewer.entities.add({
        name: `Safe High Ground: ${route.targetElevation}`,
        position: Cesium.Cartesian3.fromDegrees(endLon, endLat, 35),
        point: {
          pixelSize: 12,
          color: Cesium.Color.fromCssColorString('#22c55e'),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `🛡️ SAFE HIGH GROUND (${route.targetElevation})`,
          font: 'bold 10.5px "IBM Plex Sans", sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#4ade80'),
          outlineColor: Cesium.Color.fromCssColorString('#020617'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -22),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 22000),
        },
      });
      this.entities.push(beacon);
    });
  }

  // ==============================================================
  // 2. REALISTIC 3D TSUNAMI WAVE & CONTINUOUS INLAND SURGE
  // ==============================================================
  _buildRealisticTsunamiSimulation() {
    const sev = this.severity;

    // Helper: calculate wave center longitude across offshore & continuous inland phases
    const getWaveCenterLon = () => {
      if (this.tsunamiProgress <= 1.0) {
        // Offshore approach: 80.14°E -> 79.840°E (Coastline)
        return 80.14 - this.tsunamiProgress * 0.30;
      }
      // Continuous inland propagation across urban streets and terrain: 79.840°E westward
      const inlandProgress = this.tsunamiProgress - 1.0;
      return 79.840 - inlandProgress * 0.085;
    };

    // A. 3D Moving Curved Ocean Swell Wave (Offshore -> Coastline -> Deep Inland)
    const waveSwellBand = this.viewer.entities.add({
      name: 'Approaching 3D Tsunami Crescent Wave Swell',
      polygon: {
        hierarchy: new Cesium.CallbackProperty(() => {
          const steps = 30;
          const minLat = 11.840;
          const maxLat = 12.060;
          const currentCenterLon = getWaveCenterLon();
          const leadingPoints = [];
          const trailingPoints = [];

          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const lat = minLat + t * (maxLat - minLat);
            // Curved crescent shape concave towards the coastline
            const curveOffset = 0.016 * Math.cos(((lat - 11.95) / 0.22) * Math.PI);
            const leadLon = currentCenterLon - curveOffset;
            const trailLon = leadLon + 0.016; // Wave width ~1.7km
            leadingPoints.push(leadLon, lat);
            trailingPoints.unshift(trailLon, lat);
          }

          const ring = leadingPoints.concat(trailingPoints);
          return new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(ring));
        }, false),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const shimmer = Math.sin(this._phase * 2.8) * 0.06;
            return Cesium.Color.fromCssColorString('#0284c7').withAlpha(0.68 + shimmer);
          }, false)
        ),
        // Height shoals dynamically offshore and maintains elevated surge height inland
        height: new Cesium.CallbackProperty(() => {
          if (this.tsunamiProgress <= 1.0) {
            return 5.5 + this.tsunamiProgress * (6.0 + sev * 1.8);
          }
          // Elevated wave surge riding over inland terrain & around buildings
          return 12.0 + sev * 2.0;
        }, false),
        extrudedHeight: 0,
        outline: false,
      },
    });
    this.entities.push(waveSwellBand);

    // B. Leading Foaming Wave Crest Line (Bright Seafoam Glow)
    const waveCrest = this.viewer.entities.add({
      name: 'Tsunami Leading Wave Crest (Foam & Spray Fringe)',
      polyline: {
        positions: new Cesium.CallbackProperty(() => {
          const steps = 30;
          const minLat = 11.840;
          const maxLat = 12.060;
          const currentCenterLon = getWaveCenterLon();
          const points = [];
          const currentH = this.tsunamiProgress <= 1.0
            ? 6.0 + this.tsunamiProgress * (7.0 + sev * 1.8)
            : 12.5 + sev * 2.2;

          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const lat = minLat + t * (maxLat - minLat);
            const curveOffset = 0.016 * Math.cos(((lat - 11.95) / 0.22) * Math.PI);
            const leadLon = currentCenterLon - curveOffset;
            const frothZ = Math.sin(this._phase * 3.5 + t * 5 * Math.PI) * 0.25;
            points.push(leadLon, lat, currentH + frothZ);
          }
          return Cesium.Cartesian3.fromDegreesArrayHeights(points);
        }, false),
        width: 8.5,
        material: new Cesium.PolylineGlowMaterialProperty({
          glowPower: 0.65,
          color: Cesium.Color.fromCssColorString('#f0f9ff'),
        }),
      },
    });
    this.entities.push(waveCrest);

    // C. Secondary Trailing Wave Swell Ribbon (Cyan Deep Ocean Ripple)
    const secondarySwell = this.viewer.entities.add({
      name: 'Secondary Trailing Tsunami Swell',
      polyline: {
        positions: new Cesium.CallbackProperty(() => {
          const steps = 26;
          const minLat = 11.850;
          const maxLat = 12.050;
          const currentCenterLon = getWaveCenterLon();
          const points = [];
          const currentH = this.tsunamiProgress <= 1.0
            ? 4.5 + this.tsunamiProgress * (5.0 + sev * 1.4)
            : 10.5 + sev * 1.8;

          for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const lat = minLat + t * (maxLat - minLat);
            const curveOffset = 0.016 * Math.cos(((lat - 11.95) / 0.22) * Math.PI);
            const trailLon = currentCenterLon - curveOffset + 0.009;
            points.push(trailLon, lat, currentH);
          }
          return Cesium.Cartesian3.fromDegreesArrayHeights(points);
        }, false),
        width: 4.5,
        material: new Cesium.PolylineGlowMaterialProperty({
          glowPower: 0.45,
          color: Cesium.Color.fromCssColorString('#38bdf8'),
        }),
      },
    });
    this.entities.push(secondarySwell);

    // D. Coastal Seawall Impact Crash Spray (Active when wave strikes shore: progress 0.68 to 1.50)
    const coastalImpactLine = this.viewer.entities.add({
      name: 'Promenade Seawall Collision Impact Zone (Foam Spray)',
      polyline: {
        positions: new Cesium.CallbackProperty(() => {
          if (this.tsunamiProgress < 0.68 || this.tsunamiProgress > 1.50) return [];
          const impactH = 15.0 + sev * 2.5;
          const points = [
            79.841, 11.915, impactH * 0.6,
            79.839, 11.925, impactH,
            79.838, 11.932, impactH * 1.2,
            79.839, 11.940, impactH,
            79.842, 11.955, impactH * 0.5,
          ];
          return Cesium.Cartesian3.fromDegreesArrayHeights(points);
        }, false),
        width: 11,
        material: new Cesium.PolylineGlowMaterialProperty({
          glowPower: 0.8,
          color: Cesium.Color.fromCssColorString('#ffffff'),
        }),
      },
    });
    this.entities.push(coastalImpactLine);

    // E. Dynamic Inland Surge Body (Continuous Inundation Spreading Across Land & Around Buildings)
    const inlandSurgeBody = this.viewer.entities.add({
      name: 'Tsunami Coastal Surge & Continuous Inland Inundation Sheet',
      polygon: {
        hierarchy: new Cesium.CallbackProperty(() => {
          if (this.tsunamiProgress < 0.70) {
            // Minimal collapsed strip before arrival at coastline
            return new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray([
              79.838, 11.910, 79.839, 11.910, 79.839, 11.950, 79.838, 11.950
            ]));
          }

          // Continuously advancing leading western front into Puducherry urban plain
          const steps = 30;
          const minLat = 11.850;
          const maxLat = 12.040;
          const leadingPoints = [];
          const currentCenterLon = getWaveCenterLon();

          // Trace advancing curved leading edge from North to South
          for (let i = steps; i >= 0; i--) {
            const t = i / steps;
            const lat = minLat + t * (maxLat - minLat);
            const curveOffset = 0.016 * Math.cos(((lat - 11.95) / 0.22) * Math.PI);
            const leadLon = currentCenterLon - curveOffset;
            leadingPoints.push(leadLon, lat);
          }

          // Connect seamlessly back to eastern coastline anchor (Promenade / Beach Road)
          const ring = leadingPoints.concat([
            79.844, minLat,
            79.844, maxLat,
          ]);

          return new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(ring));
        }, false),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            if (this.tsunamiProgress < 0.70) return Cesium.Color.TRANSPARENT;
            const wavePulse = Math.sin(this._phase * 3.2) * 0.06;
            return Cesium.Color.fromCssColorString('#0284c7').withAlpha(0.68 + wavePulse);
          }, false)
        ),
        // Inundated water depth accumulates progressively as more surge volume enters
        height: new Cesium.CallbackProperty(() => {
          return 1.8 + Math.min(this.tsunamiProgress, 5.0) * (0.6 + sev * 0.35);
        }, false),
        outline: false,
      },
    });
    this.entities.push(inlandSurgeBody);

    // F. INCOIS Deep-Ocean Tsunami Early Warning Buoy
    const buoy = this.viewer.entities.add({
      name: 'INCOIS Deep Ocean Tsunami Early Warning Buoy',
      position: Cesium.Cartesian3.fromDegrees(80.02, 11.94, 25),
      point: {
        pixelSize: 14,
        color: Cesium.Color.fromCssColorString('#ef4444'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 3,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: {
        text: '🚨 TSUNAMI EARLY WARNING BUOY (INCOIS)\n[Offshore Pressure Sensor Active]',
        font: 'bold 10px "IBM Plex Sans", sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.fromCssColorString('#450a0a'),
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(0, -22),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 35000),
      },
    });
    this.entities.push(buoy);

    // G. Designated Coastal Evacuation Arteries
    EVACUATION_ROUTES.forEach((route) => {
      const evac = this.viewer.entities.add({
        name: `Tsunami Evacuation Corridor: ${route.name}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(route.coords),
          width: 8,
          material: new Cesium.PolylineArrowMaterialProperty(
            Cesium.Color.fromCssColorString('#22c55e')
          ),
        },
      });
      this.entities.push(evac);
    });
  }

  // ==============================================================
  // 3. REALISTIC 3D ROTATING CYCLONE STORM
  // ==============================================================
  _buildRealisticCycloneSimulation() {
    const sev = this.severity;
    const centerLon = 79.96;
    const centerLat = 11.89;

    // A. Projected Landfall Track
    const track = this.viewer.entities.add({
      name: 'Projected Cyclone Track & Coastal Landfall Vector',
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArray([
          80.45, 11.60,
          80.20, 11.75,
          79.96, 11.89,
          79.84, 11.94, // Landfall at Puducherry Coast
          79.55, 12.08,
        ]),
        width: 8,
        material: new Cesium.PolylineArrowMaterialProperty(
          Cesium.Color.fromCssColorString('#a855f7')
        ),
      },
    });
    this.entities.push(track);

    // B. Eye of the Storm (Calm Core)
    const eye = this.viewer.entities.add({
      name: 'Cyclone Calm Eye Core',
      position: Cesium.Cartesian3.fromDegrees(centerLon, centerLat, 500),
      ellipse: {
        semiMinorAxis: 4500,
        semiMajorAxis: 4500,
        material: Cesium.Color.fromCssColorString('#020617').withAlpha(0.4),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#38bdf8'),
      },
    });
    this.entities.push(eye);

    // C. Rotating Eyewall Cloud Cylinder
    const eyewall = this.viewer.entities.add({
      name: 'Severe Eyewall Cloud Wall & Gale Zone',
      position: Cesium.Cartesian3.fromDegrees(centerLon, centerLat, 2000),
      ellipse: {
        semiMinorAxis: 16000 + sev * 3500,
        semiMajorAxis: 20000 + sev * 3500,
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const rotPulse = Math.sin(this.cycloneAngle * 2.5) * 0.08;
            return Cesium.Color.fromCssColorString('#9333ea').withAlpha(0.35 + rotPulse);
          }, false)
        ),
        outline: false,
      },
    });
    this.entities.push(eyewall);

    // D. 6 Counter-Clockwise Rotating Spiral Cloud Bands
    const armCount = 6;
    for (let i = 0; i < armCount; i++) {
      const baseOffset = (i * 2 * Math.PI) / armCount;
      const spiralArm = this.viewer.entities.add({
        name: `Cyclonic Rainband Arm ${i + 1}`,
        polyline: {
          positions: new Cesium.CallbackProperty(() => {
            const rot = this.cycloneAngle;
            const points = [];
            const steps = 22;
            for (let step = 0; step < steps; step++) {
              const t = step / steps;
              const r = 0.04 + t * 0.38;
              const angle = baseOffset + rot + t * 3.2;
              const lon = centerLon + r * Math.cos(angle);
              const lat = centerLat + r * 0.82 * Math.sin(angle);
              const alt = 800 + (1 - t) * 2200;
              points.push(lon, lat, alt);
            }
            return Cesium.Cartesian3.fromDegreesArrayHeights(points);
          }, false),
          width: 6,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.4,
            color: Cesium.Color.fromCssColorString('#c084fc'),
          }),
        },
      });
      this.entities.push(spiralArm);
    }

    // E. Rotating Wind Streamline Vectors across City
    const windAngles = [0, 60, 120, 180, 240, 300];
    windAngles.forEach((angDeg, idx) => {
      const rad = Cesium.Math.toRadians(angDeg);
      const dist = 0.12;

      const vector = this.viewer.entities.add({
        name: `Gale Wind Vector ${idx + 1}`,
        polyline: {
          positions: new Cesium.CallbackProperty(() => {
            const currentAng = rad + this.cycloneAngle;
            const x0 = centerLon + dist * Math.cos(currentAng);
            const y0 = centerLat + dist * 0.8 * Math.sin(currentAng);
            const tangentAng = currentAng + Math.PI / 2 + 0.3;
            const x1 = x0 + 0.035 * Math.cos(tangentAng);
            const y1 = y0 + 0.035 * Math.sin(tangentAng);
            return Cesium.Cartesian3.fromDegreesArray([x0, y0, x1, y1]);
          }, false),
          width: 5,
          material: new Cesium.PolylineArrowMaterialProperty(
            Cesium.Color.fromCssColorString('#38bdf8')
          ),
        },
      });
      this.entities.push(vector);
    });
  }

  // ==============================================================
  // 4. HEATWAVE LOCALIZED THERMAL GRADIENT (Centered on User Map Click)
  // ==============================================================
  _buildHeatwaveOverlay() {
    const sev = this.severity;
    const center = this.heatCenter || { lon: 79.828, lat: 11.936, name: 'Puducherry Municipal Core' };
    const tempDeg = (39.5 + sev * 1.8).toFixed(1);

    // 1. Extreme Thermal Core (Reddish Core > 42°C)
    const heatCore = this.viewer.entities.add({
      name: `Extreme Thermal Core (${center.name})`,
      position: Cesium.Cartesian3.fromDegrees(center.lon, center.lat),
      ellipse: {
        semiMinorAxis: 1300 + sev * 450,
        semiMajorAxis: 1500 + sev * 450,
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const pulse = Math.sin(this._phase * 2.5) * 0.08;
            return Cesium.Color.fromCssColorString('#e11d48').withAlpha(0.52 + pulse);
          }, false)
        ),
        outline: false,
      },
    });
    this.entities.push(heatCore);

    // 2. Intermediate Convective Ring (Orange Gradient 39°C - 42°C)
    const midThermal = this.viewer.entities.add({
      name: 'Intermediate Convective Heat Gradient',
      position: Cesium.Cartesian3.fromDegrees(center.lon, center.lat),
      ellipse: {
        semiMinorAxis: 2600 + sev * 750,
        semiMajorAxis: 3000 + sev * 750,
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const aura = Math.abs(Math.sin(this._phase * 1.8)) * 0.06;
            return Cesium.Color.fromCssColorString('#ea580c').withAlpha(0.30 + aura);
          }, false)
        ),
        outline: false,
      },
    });
    this.entities.push(midThermal);

    // 3. Ambient Thermal Radiation Gradient (Soft Amber Fringe 37°C - 39°C)
    const outerThermal = this.viewer.entities.add({
      name: 'Ambient Thermal Radiation Gradient',
      position: Cesium.Cartesian3.fromDegrees(center.lon, center.lat),
      ellipse: {
        semiMinorAxis: 4200 + sev * 1100,
        semiMajorAxis: 4800 + sev * 1100,
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const aura = Math.abs(Math.sin(this._phase * 1.4)) * 0.04;
            return Cesium.Color.fromCssColorString('#f59e0b').withAlpha(0.14 + aura);
          }, false)
        ),
        outline: false,
      },
    });
    this.entities.push(outerThermal);

    // 4. Thermal Core Beacon Pin & Metric Readout
    const heatBeacon = this.viewer.entities.add({
      name: `Thermal Beacon: ${center.name}`,
      position: Cesium.Cartesian3.fromDegrees(center.lon, center.lat, 25),
      point: {
        pixelSize: 16,
        color: Cesium.Color.fromCssColorString('#ef4444'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: {
        text: `☀️ THERMAL CENTER: ${tempDeg} °C\n[${center.name} · Radius: ${((4.2 + sev * 1.1)).toFixed(1)} km]`,
        font: 'bold 10.5px "IBM Plex Sans", sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.fromCssColorString('#450a0a'),
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(0, -28),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 32000),
      },
    });
    this.entities.push(heatBeacon);
  }

  _updateDynamicState() {
    if (this.scene) this.scene.requestRender();
  }

  getMetrics() {
    const isTsunami = this.activeScenario === SCENARIO_TYPES.TSUNAMI;

    let tsunamiStage = 'Offshore Wave (Bay of Bengal)';
    if (this.tsunamiProgress >= 0.70 && this.tsunamiProgress <= 1.0) {
      tsunamiStage = 'Coastal Seawall Impact';
    } else if (this.tsunamiProgress > 1.0) {
      const kmInland = ((this.tsunamiProgress - 1.0) * 1.6).toFixed(1);
      tsunamiStage = `Inland Inundation (+${kmInland} km inland)`;
    }

    const currentDepth = isTsunami
      ? (1.8 + Math.min(this.tsunamiProgress, 5.0) * (0.6 + this.severity * 0.35)).toFixed(1)
      : (0.5 + this.severity * 0.85 * (0.4 + this.floodProgression * 0.6)).toFixed(1);

    const submergedAreaKm2 = isTsunami
      ? (1.8 + Math.max(0, this.tsunamiProgress - 0.7) * 3.8 * (this.severity / 2)).toFixed(1)
      : (1.5 + this.floodProgression * 4.2 * (this.severity / 2)).toFixed(1);

    const affectedPop = isTsunami
      ? Math.floor(6200 + Math.max(0, this.tsunamiProgress - 0.7) * 24000 * (this.severity / 2))
      : Math.floor(4500 + this.floodProgression * 18000 * (this.severity / 2));

    const windKmh = 60 + this.severity * 28;
    const tempC = 37.5 + this.severity * 2.3;
    const surgeM = (this.severity * 1.3).toFixed(1);

    return {
      scenario: this.activeScenario,
      area: this.selectedArea,
      origin: this.floodOrigin,
      severity: this.severity,
      severityLabel: ['Low Advisory', 'Moderate Alert', 'High Emergency', 'Critical Disaster'][this.severity - 1],
      timeElapsedMins: this.simulationTime,
      speedMultiplier: this.speedMultiplier,
      floodProgressionPct: Math.round(this.floodProgression * 100),
      isRunning: this.isRunning,
      metrics: {
        floodDepthM: `${currentDepth} m`,
        submergedAreaKm2: `${submergedAreaKm2} km²`,
        affectedPopulation: affectedPop.toLocaleString(),
        windSpeed: `${windKmh} km/h`,
        ambientTemp: `${tempC.toFixed(1)} °C`,
        surgeHeightM: `${surgeM} m`,
        tsunamiStage,
        earthquakeMag: `${(5.0 + this.severity * 0.7).toFixed(1)} Mw`,
        earthquakeDepth: '10 km',
      },
      isIllustrative: true,
      disclaimer: 'PHYSICALLY-BASED ILLUSTRATIVE DIGITAL TWIN MODEL — VERIFY WITH PUDUCHERRY SDMA (1077)',
    };
  }

  _notify() {
    if (this.onStateChange) {
      this.onStateChange(this.getMetrics());
    }
  }

  destroy() {
    this.stop();
    this.storm.destroy();
    this.rescueManager.destroy();
    if (this.earthquakeSim) this.earthquakeSim.destroy();
    if (this.cameraController) this.cameraController.destroy();
    if (this._preRenderRemove) {
      this._preRenderRemove();
      this._preRenderRemove = null;
    }
    this._clearEntities();
  }
}
