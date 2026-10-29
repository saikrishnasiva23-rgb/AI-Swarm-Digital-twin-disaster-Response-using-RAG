/**
 * RescueResponseManager — Simulated Emergency Response & Autonomous Vehicle Deployment.
 * Orchestrates multi-agency emergency rescue operations during disasters:
 * - NDRF Inundation Rescue Boats (Navigating flooded canals & basins)
 * - Fire & Rescue Squads (Urban drainage & extraction)
 * - 108 Emergency Medical Ambulances (Casualty evacuation to hospitals)
 * - SDRF Disaster Response Carriers (Sandbag & flood barrier logistics)
 * - Realistic Road Closures & Submerged Route Barricades
 * - 3D Floating Tactical Status Labels (FLOOD ZONE, RESCUE REQUIRED, ROAD BLOCKED, HOSPITAL, SAFE SHELTER)
 * - Fully synchronized with Start, Pause, Resume, Speed Multiplier, and Teardown.
 */
import * as Cesium from 'cesium';

// Road-based and water channel waypoint corridors for rescue vehicles
export const RESCUE_UNITS = [
  {
    id: 'ndrf-boat-1',
    name: 'NDRF Inundation Rescue Boat #01',
    type: 'BOAT',
    badge: '🚤',
    color: '#06b6d4',
    homeBase: 'Puducherry Port Maritime Station',
    targetZone: 'Mudaliarpet Submerged Basin',
    waypoints: [
      [79.836, 11.916, 2], // Maritime harbor base
      [79.832, 11.918, 2], // Grand canal mouth
      [79.824, 11.918, 2], // South boulevard canal
      [79.816, 11.917, 2], // Velrampet lake approach
      [79.808, 11.915, 2], // Mudaliarpet flooded sector
    ],
    status: 'EN ROUTE TO EXTRACTION ZONE',
  },
  {
    id: 'ambulance-108',
    name: '108 Advanced Life Support Ambulance',
    type: 'AMBULANCE',
    badge: '🚑',
    color: '#ef4444',
    homeBase: 'Indira Gandhi Govt General Hospital',
    targetZone: 'Mudaliarpet Low-Lying Underpass',
    waypoints: [
      [79.832, 11.935, 12], // Hospital ER entrance
      [79.828, 11.932, 12], // Rangapillai Street
      [79.820, 11.925, 10], // Maraimalai Adigal Salai
      [79.812, 11.918, 8],  // Mudaliarpet junction
      [79.805, 11.918, 6],  // Underpass casualty zone
    ],
    status: 'CASUALTY EXTRACTION IN PROGRESS',
  },
  {
    id: 'fire-rescue-3',
    name: 'Puducherry Fire & Rescue Heavy Tender #03',
    type: 'FIRE_TRUCK',
    badge: '🚒',
    color: '#f97316',
    homeBase: 'Central Fire Station, Goubert Market',
    targetZone: 'Grand Canal Sluice Gate Overtopping',
    waypoints: [
      [79.829, 11.936, 12], // Fire Station
      [79.827, 11.928, 10], // Anna Salai
      [79.824, 11.920, 8],  // Canal sluice gate
    ],
    status: 'HIGH-VOLUME DEWATERING ACTIVE',
  },
  {
    id: 'sdrf-carrier-2',
    name: 'SDRF Rapid Disaster Logistics Carrier #02',
    type: 'CARRIER',
    badge: '🚚',
    color: '#22c55e',
    homeBase: 'Gorimedu Police Reserve Complex',
    targetZone: 'Lawspet Ridge Staging Depot',
    waypoints: [
      [79.810, 11.968, 26], // Gorimedu base
      [79.815, 11.956, 22], // Airport road
      [79.822, 11.948, 18], // Lawspet high ground
    ],
    status: 'SANDBAG LEVEE REINFORCEMENT',
  },
];

// Blocked road corridors and submerged underpasses
export const ROAD_CLOSURES = [
  {
    name: 'Mudaliarpet Railway Underpass',
    reason: 'SUBMERGED (Water Depth: 2.8m)',
    coords: [79.805, 11.918],
    points: [79.802, 11.918, 79.808, 11.918],
  },
  {
    name: 'Grand Canal Sluice Crossway',
    reason: 'CANAL OVERTOPPING & CURRENT',
    coords: [79.826, 11.922],
    points: [79.824, 11.921, 79.828, 11.923],
  },
  {
    name: 'Goubert Avenue Beach Promenade Access',
    reason: 'COASTAL STORM SURGE OVERWASH',
    coords: [79.839, 11.932],
    points: [79.838, 11.928, 79.840, 11.936],
  },
];

// Floating 3D Emergency Tactical Indicators
export const TACTICAL_PINS = [
  {
    title: '🚨 CRITICAL FLOOD ZONE',
    detail: 'Mudaliarpet Lowlands (>2.5m Inundation)',
    coords: [79.808, 11.915, 40],
    color: '#ef4444',
  },
  {
    title: '🆘 RESCUE REQUIRED (SECTOR 4)',
    detail: '42 Families Trapped on Upper Floors',
    coords: [79.814, 11.920, 35],
    color: '#f97316',
  },
  {
    title: '🏥 EMERGENCY HOSPITAL (24/7)',
    detail: 'Indira Gandhi GH · Trauma Ward Ready',
    coords: [79.832, 11.935, 45],
    color: '#38bdf8',
  },
  {
    title: '🛡️ DESIGNATED SAFE SHELTER',
    detail: 'Gorimedu Community Center (Capacity: 850)',
    coords: [79.808, 11.968, 50],
    color: '#22c55e',
  },
];

export class RescueResponseManager {
  /**
   * @param {Cesium.Viewer} viewer
   */
  constructor(viewer) {
    this.viewer = viewer;
    this.entities = [];
    this.unitEntities = new Map();
    this.unitProgress = new Map(); // id -> progress [0, 1]

    this.isActive = false;
    this.speedMultiplier = 1;

    RESCUE_UNITS.forEach((u) => {
      this.unitProgress.set(u.id, 0.05 + Math.random() * 0.15);
    });
  }

  /**
   * Mount all rescue entities (vehicles, routes, closures, tactical labels)
   */
  mount() {
    this.clear();
    if (!this.viewer || !this.viewer.entities) return;

    this.isActive = true;

    // 1. Mount Road Closure Barricades
    ROAD_CLOSURES.forEach((rc) => {
      // Red hazard barricade polyline
      const line = this.viewer.entities.add({
        name: `Road Closed: ${rc.name}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(rc.points),
          width: 8,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.5,
            color: Cesium.Color.fromCssColorString('#ef4444'),
          }),
        },
      });
      this.entities.push(line);

      // Barricade 3D Warning Tag
      const tag = this.viewer.entities.add({
        name: `Hazard Alert: ${rc.name}`,
        position: Cesium.Cartesian3.fromDegrees(rc.coords[0], rc.coords[1], 25),
        point: {
          pixelSize: 11,
          color: Cesium.Color.fromCssColorString('#ef4444'),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `⛔ ROAD BLOCKED: ${rc.name}\n[${rc.reason}]`,
          font: 'bold 10px "IBM Plex Sans", sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.fromCssColorString('#450a0a'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -24),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 16000),
        },
      });
      this.entities.push(tag);
    });

    // 2. Mount 3D Floating Tactical Pins
    TACTICAL_PINS.forEach((pin) => {
      const pinEnt = this.viewer.entities.add({
        name: pin.title,
        position: Cesium.Cartesian3.fromDegrees(pin.coords[0], pin.coords[1], pin.coords[2]),
        point: {
          pixelSize: 12,
          color: Cesium.Color.fromCssColorString(pin.color),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `${pin.title}\n${pin.detail}`,
          font: 'bold 10.5px "IBM Plex Sans", sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.fromCssColorString('#020617'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -26),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 24000),
        },
      });
      this.entities.push(pinEnt);
    });

    // 3. Mount Simulated Rescue Units with Road-Following Motion
    RESCUE_UNITS.forEach((unit) => {
      // Static route corridor line
      const flatCoords = [];
      unit.waypoints.forEach((wp) => flatCoords.push(wp[0], wp[1]));
      const routeLine = this.viewer.entities.add({
        name: `Rescue Corridor: ${unit.name}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(flatCoords),
          width: 4,
          material: new Cesium.PolylineArrowMaterialProperty(
            Cesium.Color.fromCssColorString(unit.color).withAlpha(0.6)
          ),
        },
      });
      this.entities.push(routeLine);

      // Moving vehicle entity with dynamic position
      const vehicleEnt = this.viewer.entities.add({
        name: unit.name,
        position: new Cesium.CallbackProperty(() => {
          const prog = this.unitProgress.get(unit.id) || 0;
          return this._interpolateWaypoints(unit.waypoints, prog);
        }, false),
        point: {
          pixelSize: 14,
          color: Cesium.Color.fromCssColorString(unit.color),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `${unit.badge} ${unit.name}\n[${unit.status}]`,
          font: 'bold 10px "IBM Plex Sans", sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#e0f2fe'),
          outlineColor: Cesium.Color.fromCssColorString('#0f172a'),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -24),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 18000),
        },
      });

      this.entities.push(vehicleEnt);
      this.unitEntities.set(unit.id, vehicleEnt);
    });

    if (this.viewer.scene) this.viewer.scene.requestRender();
  }

  /**
   * Interpolate Cartesian3 position along sequential waypoints given progress [0, 1]
   */
  _interpolateWaypoints(waypoints, progress) {
    if (!waypoints || waypoints.length === 0) {
      return Cesium.Cartesian3.fromDegrees(79.825, 11.935, 10);
    }
    if (waypoints.length === 1) {
      return Cesium.Cartesian3.fromDegrees(waypoints[0][0], waypoints[0][1], waypoints[0][2]);
    }

    const segments = waypoints.length - 1;
    const scaled = Math.max(0, Math.min(1, progress)) * segments;
    const segIdx = Math.min(Math.floor(scaled), segments - 1);
    const segT = scaled - segIdx;

    const p0 = waypoints[segIdx];
    const p1 = waypoints[segIdx + 1];

    const lon = p0[0] + (p1[0] - p0[0]) * segT;
    const lat = p0[1] + (p1[1] - p0[1]) * segT;
    const height = (p0[2] || 10) + ((p1[2] || 10) - (p0[2] || 10)) * segT;

    return Cesium.Cartesian3.fromDegrees(lon, lat, height);
  }

  /**
   * Advance rescue vehicle positions during active simulation loop
   * @param {number} dt delta time in seconds
   */
  update(dt = 0.016) {
    if (!this.isActive) return;

    RESCUE_UNITS.forEach((unit) => {
      let cur = this.unitProgress.get(unit.id) || 0;
      // Vehicle speed ~0.015 units per second scaled by speedMultiplier
      cur += 0.012 * this.speedMultiplier * dt;
      // Loop back to start when reaching target
      if (cur > 1.0) cur = 0.0;
      this.unitProgress.set(unit.id, cur);
    });
  }

  setSpeedMultiplier(s) {
    this.speedMultiplier = Math.max(1, Math.min(10, s));
  }

  pause() {
    this.isActive = false;
  }

  resume() {
    this.isActive = true;
  }

  reset() {
    RESCUE_UNITS.forEach((u) => {
      this.unitProgress.set(u.id, 0.05);
    });
  }

  clear() {
    this.isActive = false;
    if (this.viewer && this.viewer.entities) {
      this.entities.forEach((e) => this.viewer.entities.remove(e));
    }
    this.entities = [];
    this.unitEntities.clear();
  }

  destroy() {
    this.clear();
  }
}
