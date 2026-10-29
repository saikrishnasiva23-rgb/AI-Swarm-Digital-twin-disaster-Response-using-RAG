/**
 * AI Swarm — Disaster Response Decision Support System
 * Digital Twin of Puducherry (India)
 * Integrates:
 * 1. 3D Digital Twin Map & 277 Emergency Facilities across 5 color-coded categories
 * 2. 6 Map Display Modes (Street, Satellite, Hybrid, Terrain, Disaster, 3D) & Geocoding Search
 * 3. 5 Realistic Animated 3D Disaster Simulations (Flood, Tsunami, Cyclone, Earthquake, Extreme Heat)
 * 4. Autonomous AI Rescue Vehicle Deployment (NDRF Boats, ALS Ambulances, Fire Tenders, SDRF Trucks)
 * 5. Unified Right-Side Intelligence Panel (Nearby Resources, AI Swarm Deliberation, RAG Guidance)
 * 6. Interactive 8-Directional Map Navigation Controls & Compass
 */
import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { createNavigation, mountCameraPanel } from './render/core/navigation/index.js';
import { mountFacilities } from './render/layers/facilities/index.js';
import { MapModeManager } from './render/MapModeManager.js';
import { MapHeaderBar } from './ui/MapHeaderBar.js';
import { UserLocationManager } from './ui/UserLocation.js';
import { DisasterSimulation } from './simulation/DisasterSimulation.js';
import { DisasterPanel } from './ui/DisasterPanel.js';
import { IntelligencePanel } from './ui/IntelligencePanel.js';
import { MapNavControls } from './ui/MapNavControls.js';
import { EmergencyResponsePanel } from './ui/EmergencyResponsePanel.js';
import { DisasterHelpChatbot } from './ui/DisasterHelpChatbot.js';
import { SosEmailModal } from './ui/SosEmailModal.js';
import { parseOptions } from './config/options.js';
import { detectWebGL, loadFacilityList, showWebGLUnavailable, watchContextLoss } from './render/core/webglSupport.js';

const el = document.getElementById('app');
el.style.cssText = 'position:fixed;inset:0;background:#071326;overflow:hidden;';

// Operational Status Indicator Bar (Top Left)
const status = document.createElement('div');
status.style.cssText =
  'position:fixed;left:14px;top:14px;z-index:25;font:11px/1.4 "IBM Plex Sans",system-ui,sans-serif;color:#e6f6ff;background:rgba(6,16,36,.92);' +
  'border:1px solid rgba(56,189,248,.45);border-radius:10px;padding:8px 14px;max-width:320px;backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 10px 30px rgba(0,0,0,.65);pointer-events:none;';
status.innerHTML = `
  <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;">
    <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#22c55e;box-shadow:0 0 8px #22c55e;"></span>
    <b style="color:#38bdf8;letter-spacing:0.12em;text-transform:uppercase;font-size:11px;">Puducherry Command Center</b>
  </div>
  <div style="font-size:9.5px;color:#94a3b8;letter-spacing:0.04em;">3D DISASTER DIGITAL TWIN · <span style="color:#fde047;">ALERT LEVEL: HIGH</span></div>
  <div id="st" style="font-size:10px;color:#cbd5e1;margin-top:2px;">Initializing 3D geospatial environment…</div>
`;
document.body.appendChild(status);
const say = (t) => { const s = document.getElementById('st'); if (s) s.innerHTML = t; };

// Cesium Ion Access Token handling (graceful fallback)
const token = import.meta.env.VITE_CESIUM_ION_TOKEN;
if (token) Cesium.Ion.defaultAccessToken = token;

// Rendering budget from ?quality=low|medium|high (default medium: MSAA 1x + FXAA, lighter on
// integrated GPUs than Cesium's default 4x MSAA; ?quality=high restores 4x MSAA).
const appOptions = parseOptions(window.location.search);
const quality = appOptions.qualityPreset;

// Only runs when Cesium could not create its WebGL context: say why, and keep the tools that do not
// need the map (SOS email, Disaster Help Assistant) usable. It never stands in for a working 3D view.
function startWithoutWebGL(err) {
  // Probe once, after the failure, purely to report the browser's own reason (e.g. "was blocked").
  const reason = appOptions.nowebgl ? null : detectWebGL();
  document.getElementById('initialLoader')?.remove();
  el.innerHTML = ''; // drop Cesium's half-built widget / generic error panel
  const sosModal = new SosEmailModal({});
  window.__sosModal = sosModal;
  const assistant = new DisasterHelpChatbot({ viewer: null, facilities: [] });
  window.__disasterHelpChatbot = assistant;
  loadFacilityList()
    .then((list) => { assistant.facilities = list; })
    .catch((e) => console.warn('[Fallback] Facility data unavailable for the assistant:', e.message));
  showWebGLUnavailable(el, {
    error: reason && !reason.supported ? reason.error : err.message,
    renderer: reason?.renderer || null,
    actions: [
      { label: '🚨 Send SOS Email', onClick: () => sosModal.open() },
      { label: '💬 Disaster Help Assistant', onClick: () => assistant.open() },
    ],
  });
}

let viewer;
try {
  if (appOptions.nowebgl) throw new Error('WebGL disabled by the ?nowebgl URL parameter (fallback test).');
  viewer = new Cesium.Viewer(el, {
    baseLayer: false,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    animation: false,
    timeline: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    msaaSamples: quality.msaaSamples,
    terrainProvider: new Cesium.EllipsoidTerrainProvider(),
  });
  viewer.resolutionScale = quality.resolutionScale;
  viewer.scene.postProcessStages.fxaa.enabled = quality.fxaa;
  viewer.scene.globe.maximumScreenSpaceError = quality.maxScreenSpaceError;
  viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#103459');
  viewer.scene.globe.depthTestAgainstTerrain = true;
  watchContextLoss(viewer.scene.canvas);
} catch (err) {
  console.error('[Cesium Init Error]', err);
  status.innerHTML = `
    <div style="color:#ef4444;font-weight:700;">⚠️ 3D Geospatial Engine Unavailable</div>
    <div style="font-size:10px;color:#cbd5e1;margin-top:4px;">WebGL could not start in this browser. See the panel for the reason and the fix.</div>
  `;
  startWithoutWebGL(err);
  throw err;
}

// 3D Buildings & World Terrain
(async () => {
  try {
    viewer.terrainProvider = await Cesium.createWorldTerrainAsync();
  } catch (e) {
    console.info('Using default terrain provider (World terrain requires Ion token)');
  }
  try {
    const tiles = await Cesium.createOsmBuildingsAsync();
    viewer.scene.primitives.add(tiles);
    say('3D buildings active · Simulation ready');
  } catch (e) {
    say('Digital Twin active · Simulation mode ready');
  }
})();

// 3D Map Navigation & Limits
const nav = createNavigation(viewer);

// Camera Controls (Top Left, below status indicator)
const camPanel = mountCameraPanel(nav, document.body, { collapsed: true });
camPanel.el.style.cssText = 'position:fixed;left:14px;top:130px;z-index:28;';

// Floating Map Navigation Control Panel (Top Right: 8-Direction D-Pad + Zoom)
const mapNavControls = new MapNavControls({ nav, viewer, parent: document.body });

// Initialize Map Mode Manager (Street, Satellite, Hybrid, Terrain, Disaster, 3D)
const mapModeManager = new MapModeManager(viewer, nav);

// Safety timeout: ensure initial loader always dismisses even if initial flyTo is canceled
const dismissInitialLoader = () => {
  const initialLoader = document.getElementById('initialLoader');
  if (initialLoader) {
    initialLoader.style.opacity = '0';
    setTimeout(() => initialLoader.remove(), 500);
  }
};
setTimeout(dismissInitialLoader, 4500);

// Start viewpoint animation to Puducherry city center
nav.suspendLimits(true);
viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(79.8083, 11.9416, 2500000) });
nav.flyToView(nav.opts.initialView, {
  duration: 3.0,
  onComplete: () => {
    nav.suspendLimits(false);
    dismissInitialLoader();
  },
  onCancel: () => {
    nav.suspendLimits(false);
    dismissInitialLoader();
  },
});

window.__viewer = viewer;
window.__Cesium = Cesium;
window.__nav = nav;
window.__mapModeManager = mapModeManager;
window.__mapNavControls = mapNavControls;

// Initialize User Location Management & Intelligence Components
let userLocationManager = null;
let intelligencePanel = null;
let simulation = null;
let disasterPanel = null;

// Initialize Core Application Components
function initAppComponents(fac = null) {
  const facilityList = fac?.data?.facilities || [];
  const facilityCounts = fac ? fac.counts() : null;

  if (facilityCounts) {
    const c = facilityCounts;
    const summaryEl = document.createElement('div');
    summaryEl.style.cssText = 'margin-top:4px;font-size:10px;color:#9fd8ff;line-height:1.3;';
    summaryEl.innerHTML = `
      <b>Emergency Facilities (277):</b><br>
      🔴 ${c.dataset.hospital || 0} Hospitals · 🟠 ${c.dataset.fire || 0} Fire · 🔵 ${c.dataset.shelter || 0} Shelters<br>
      🟣 ${c.dataset.rescue || 0} Rescue · 🟢 ${c.dataset.medical || 0} Medical Assistance
    `;
    status.appendChild(summaryEl);
  }

  // 1. Initialize User Location Manager (Default: Mudaliarpet)
  userLocationManager = new UserLocationManager(viewer, (loc) => {
    console.info('[Location] Selected location:', loc);
  });
  window.__userLoc = userLocationManager;

  // 2. Initialize 3D Disaster Simulations & Control Panel (Bottom Left)
  simulation = new DisasterSimulation(viewer);
  disasterPanel = new DisasterPanel({
    simulation,
    facilityLayer: fac?.layer || null,
  });
  window.__simulation = simulation;
  window.__disasterPanel = disasterPanel;

  // 3. Initialize Single Unified Emergency Response Panel (Right-Click)
  // Houses Location info, Phased Action Plan, Nearby Resources, and Disaster Help Assistant
  const emergencyResponsePanel = new EmergencyResponsePanel({
    viewer,
    facilities: facilityList,
    simulation,
    nav,
  });
  window.__emergencyResponsePanel = emergencyResponsePanel;
  window.__intelligencePanel = emergencyResponsePanel; // Backwards-compatible reference

  // 4. Initialize Modern Floating Disaster Help Assistant (Bottom-Right FAB)
  const disasterHelpChatbot = new DisasterHelpChatbot({
    viewer,
    facilities: facilityList,
    nav,
    userLocationManager,
  });
  window.__disasterHelpChatbot = disasterHelpChatbot;

  // 5. Initialize SOS Email (SMTP) Test Manager & Confirmation Modal
  const sosModal = new SosEmailModal({
    viewer,
    simulation,
    onOpenEmergencyPlan: (pos) => {
      if (emergencyResponsePanel && pos && pos.lon && pos.lat) {
        emergencyResponsePanel.openForCoordinates(pos.lon, pos.lat);
      }
    },
  });
  window.__sosModal = sosModal;

  // 5. Initialize Top Map Header Bar (Search Autocomplete + 6 Map Modes + Navigation)
  const mapHeaderBar = new MapHeaderBar({
    mapModeManager,
    userLocationManager,
    facilities: facilityList,
    nav,
    onSelectLocation: (loc) => {
      if (emergencyResponsePanel) {
        emergencyResponsePanel.openForCoordinates(loc.lon, loc.lat);
      }
    },
  });
  window.__mapHeaderBar = mapHeaderBar;

  // 6. Expose Global Safe Control APIs
  window.clearLayer = () => {
    if (window.__simulation) window.__simulation.clear();
    if (window.__emergencyResponsePanel) window.__emergencyResponsePanel.clearMapOverlays();
  };
  window.startSimulation = (type) => {
    if (window.__simulation) {
      if (type) window.__simulation.setScenario(type);
      window.__simulation.start();
    }
  };
  window.pauseSimulation = () => {
    if (window.__simulation) window.__simulation.pause();
  };
  window.resumeSimulation = () => {
    if (window.__simulation) window.__simulation.start();
  };
  window.stopSimulation = () => {
    if (window.__simulation) window.__simulation.clear();
  };

  // 6. Interactive Click Inspection on Map
  const clickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
  clickHandler.setInputAction((click) => {
    // If disaster location picker is active, don't execute normal inspection
    if (window.__disasterLocationPicking) return;

    // Check if facility marker was clicked
    const picked = viewer.scene.pick(click.position);
    if (picked && picked.id && picked.id.kind === 'facility') {
      const f = picked.id.facility;
      if (f && emergencyResponsePanel) {
        emergencyResponsePanel.openForCoordinates(f.longitude, f.latitude);
      }
      return;
    }

    const ray = viewer.camera.getPickRay(click.position);
    const cartesian = viewer.scene.globe.pick(ray, viewer.scene);
    if (cartesian) {
      const carto = Cesium.Cartographic.fromCartesian(cartesian);
      const lon = Cesium.Math.toDegrees(carto.longitude);
      const lat = Cesium.Math.toDegrees(carto.latitude);

      if (lon >= 79.55 && lon <= 80.05 && lat >= 11.75 && lat <= 12.15) {
        const pointName = `Map Point (${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E)`;
        userLocationManager.setLocation(lon, lat, pointName, 'MAP_CLICK');
        if (emergencyResponsePanel && emergencyResponsePanel.root && emergencyResponsePanel.root.style.display !== 'none') {
          emergencyResponsePanel.openForCoordinates(lon, lat);
        }
      }
    }
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  // Prevent default browser context menu on Cesium canvas so right-click is dedicated to location response
  viewer.scene.canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  // 7. Right-Click Location-Based Emergency Response Feature
  clickHandler.setInputAction((click) => {
    if (emergencyResponsePanel) {
      emergencyResponsePanel.handleRightClick(click.position);
    }
  }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);
}

// Mount Disaster Response Facilities with resilient fallback
mountFacilities(viewer, {
  onError: (err) => {
    console.warn('[Facilities] Dataset unavailable:', err);
    say('Facility dataset unavailable — simulation mode active');
  },
  getUserLocation: () => (userLocationManager ? userLocationManager.currentLocation : null),
})
  .then((fac) => {
    initAppComponents(fac);
    say('Puducherry Digital Twin Active ✔ · Click map to inspect');
  })
  .catch((err) => {
    console.error('[Initialization Warning] Mounting fallback:', err);
    say('Digital Twin Active · Fallback mode');
    initAppComponents(null);
  });
