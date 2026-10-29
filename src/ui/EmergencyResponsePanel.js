/**
 * EmergencyResponsePanel — Location-Based Digital Twin Emergency Response & Decision Support.
 *
 * Triggered by RIGHT-CLICK anywhere on the 3D map:
 * 1. Resolves clicked terrain/globe coordinates and nearest identifiable Puducherry locality.
 * 2. Evaluates whether the location is inside an active disaster affected zone (Earthquake, Flood, Tsunami, Heatwave, Cyclone).
 * 3. Shows simple, everyday English instructions organized under 5 clear headings:
 *    - Do This First (urgent immediate actions with clear action verbs)
 *    - Get Help (nearby hospitals, fire stations, ambulances, police, and free emergency phone numbers)
 *    - Supplies Needed (food, drinking water, first-aid, medicine, blankets, lighting)
 *    - Where Should People Go? (safe places, evacuation routes, and nearby shelters)
 *    - What to Do Next (follow-up steps after immediate danger passes)
 * 4. Displays verified nearby emergency facilities with working "Locate on Map" buttons:
 *    - Reads real coordinates, smoothly flies camera, highlights facility, centers map,
 *      avoids duplicate markers, and displays clear warnings if coordinates are unavailable.
 * 5. Integrated RAG-Powered Disaster Help Assistant:
 *    - Grounded in official NDMA, NDRF, IMD, INCOIS, and Puducherry SDMA guidelines
 *    - Context-aware to the clicked location, active disaster type, and nearby resources
 *    - Quick suggested questions chips
 *    - Scrollable message history with persistent input bar
 *    - Clickable "Locate on Map" buttons embedded right inside chat answers
 * 6. Direct 3D Digital Twin connectivity:
 *    - Incident target ring at clicked location
 *    - Response vectors to nearest medical and fire stations
 *    - Smooth cleanup without entity leaks on close or re-click.
 */
import * as Cesium from 'cesium';
import { haversineDistanceM, formatDistance, compassDirection } from '../geo/distance.js';
import { PUDUCHERRY_PRESETS } from './UserLocation.js';
import { EVACUATION_ROUTES } from '../simulation/DisasterSimulation.js';
import { RAGAssistant } from '../rag/RAGAssistant.js';
import { UnifiedChatbotOrchestrator } from '../rag/UnifiedChatbotOrchestrator.js';
import { CoordinatorAgent } from '../swarm/CoordinatorAgent.js';

const STYLE_ID = 'dt-emergency-response-panel-style';
const CSS = `
.dt-erpanel {
  position: fixed;
  right: 16px;
  top: 104px;
  width: 440px;
  max-height: 84vh;
  z-index: 45;
  display: flex;
  flex-direction: column;
  background: rgba(6, 16, 36, 0.96);
  border: 1px solid rgba(56, 189, 248, 0.45);
  border-radius: 12px;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.75), inset 0 0 0 1px rgba(255, 255, 255, 0.05);
  color: #e2f2ff;
  font: 12px/1.45 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  user-select: none;
  overflow: hidden;
  transition: transform 0.2s ease, opacity 0.2s ease;
}
.dt-erpanel--minimized .dt-erpanel__body {
  display: none;
}
.dt-erpanel__head {
  padding: 10px 14px;
  background: rgba(10, 24, 52, 0.94);
  border-bottom: 1px solid rgba(56, 189, 248, 0.25);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.dt-erpanel__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font: 700 13px/1 'Rajdhani', sans-serif;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #38bdf8;
}
.dt-erpanel__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dt-erpanel__btn-sos {
  background: linear-gradient(135deg, #dc2626 0%, #b91c1c 100%);
  border: 1px solid #ef4444;
  color: #ffffff;
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
  padding: 2.5px 8px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: all 0.15s ease;
  box-shadow: 0 2px 8px rgba(220, 38, 38, 0.4);
}
.dt-erpanel__btn-sos:hover {
  background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%);
  box-shadow: 0 4px 14px rgba(239, 68, 68, 0.6);
  transform: translateY(-1px);
}
.dt-erpanel__btn-icon {
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 15px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
  transition: all 0.15s;
}
.dt-erpanel__btn-icon:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.1);
}
.dt-erpanel__tabs {
  display: flex;
  background: rgba(7, 18, 38, 0.88);
  border-bottom: 1px solid rgba(56, 189, 248, 0.18);
  padding: 4px 10px 0;
  gap: 4px;
  overflow-x: auto;
}
.dt-erpanel__tab {
  padding: 7px 10px;
  font-size: 11px;
  font-weight: 600;
  color: #94a3b8;
  background: transparent;
  border: none;
  border-bottom: 2px solid transparent;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.dt-erpanel__tab:hover {
  color: #e2f2ff;
}
.dt-erpanel__tab--active {
  color: #38bdf8;
  border-bottom-color: #38bdf8;
}
.dt-erpanel__body {
  padding: 12px 14px;
  overflow-y: auto;
  max-height: calc(84vh - 90px);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dt-erpanel__meta {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.7);
  border: 1px solid rgba(56, 189, 248, 0.2);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dt-erpanel__meta-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
}
.dt-erpanel__meta-lbl {
  color: #94a3b8;
}
.dt-erpanel__meta-val {
  color: #e2f2ff;
  font-weight: 600;
  font-family: 'IBM Plex Mono', monospace;
}
.dt-erpanel__hazard-alert {
  padding: 9px 12px;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dt-erpanel__hazard-alert--active {
  background: rgba(220, 38, 38, 0.18);
  border: 1px solid rgba(239, 68, 68, 0.55);
}
.dt-erpanel__hazard-alert--normal {
  background: rgba(16, 185, 129, 0.15);
  border: 1px solid rgba(16, 185, 129, 0.4);
}
.dt-erpanel__section-title {
  font: 700 12px/1.2 'Rajdhani', sans-serif;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #38bdf8;
  margin-top: 4px;
  margin-bottom: 2px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.dt-erpanel__notice-box {
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dt-erpanel__notice-box--urgent {
  background: rgba(239, 68, 68, 0.08);
  border-left: 3px solid #ef4444;
}
.dt-erpanel__box-heading {
  font-weight: 700;
  font-size: 11.5px;
  color: #f8fafc;
}
.dt-erpanel__task-list {
  margin: 0;
  padding-left: 18px;
  font-size: 11px;
  color: #cbd5e1;
  line-height: 1.45;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.dt-erpanel__task-list li b {
  color: #f8fafc;
}
.dt-erpanel__call-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin: 4px 0;
}
.dt-erpanel__call-pill {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(30, 41, 59, 0.7);
  border: 1px solid rgba(56, 189, 248, 0.25);
  color: #e2f2ff;
  text-decoration: none;
  font-size: 11px;
  transition: all 0.15s;
}
.dt-erpanel__call-pill:hover {
  background: rgba(56, 189, 248, 0.2);
  border-color: #38bdf8;
  color: #fff;
}
.dt-erpanel__call-pill b {
  color: #fde047;
  font-family: 'IBM Plex Mono', monospace;
}
.dt-erpanel__facility-card {
  padding: 9px 11px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: all 0.2s ease;
}
.dt-erpanel__facility-card:hover {
  border-color: rgba(56, 189, 248, 0.35);
  background: rgba(15, 23, 42, 0.85);
}
.dt-erpanel__facility-card--selected {
  border-color: #facc15 !important;
  background: rgba(250, 204, 21, 0.08) !important;
  box-shadow: 0 0 12px rgba(250, 204, 21, 0.25);
}
.dt-erpanel__facility-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
}
.dt-erpanel__facility-name {
  font-weight: 700;
  color: #f8fafc;
  font-size: 11.5px;
}
.dt-erpanel__facility-dist {
  font-size: 10.5px;
  color: #38bdf8;
  font-weight: 700;
  font-family: 'IBM Plex Mono', monospace;
  white-space: nowrap;
}
.dt-erpanel__facility-desc {
  font-size: 10.5px;
  color: #94a3b8;
  line-height: 1.35;
}
.dt-erpanel__facility-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 3px;
  padding-top: 5px;
  border-top: 1px dashed rgba(255, 255, 255, 0.08);
}
.dt-erpanel__action-btn {
  padding: 4px 10px;
  border-radius: 5px;
  background: rgba(56, 189, 248, 0.18);
  border: 1px solid rgba(56, 189, 248, 0.4);
  color: #7dd3fc;
  cursor: pointer;
  font-weight: 600;
  font-size: 10.5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  transition: all 0.15s;
}
.dt-erpanel__action-btn:hover {
  background: rgba(56, 189, 248, 0.35);
  color: #ffffff;
  border-color: #38bdf8;
}
.dt-erpanel__action-btn--located {
  background: rgba(250, 204, 21, 0.25) !important;
  border-color: #facc15 !important;
  color: #fde047 !important;
}
.dt-erpanel__no-loc-badge {
  font-size: 10px;
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.15);
  border: 1px solid rgba(239, 68, 68, 0.35);
  padding: 3px 6px;
  border-radius: 4px;
}
.dt-erpanel__supply-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.dt-erpanel__supply-item {
  padding: 7px 9px;
  background: rgba(15, 23, 42, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 6px;
  display: flex;
  flex-direction: column;
}
.dt-erpanel__supply-name {
  color: #94a3b8;
  font-size: 10px;
}
.dt-erpanel__supply-qty {
  color: #38bdf8;
  font-weight: 700;
  font-size: 11.5px;
  font-family: 'IBM Plex Mono', monospace;
  margin-top: 1px;
}
.dt-erpanel__toast {
  padding: 6px 10px;
  background: rgba(250, 204, 21, 0.15);
  border: 1px solid #facc15;
  border-radius: 6px;
  color: #fef08a;
  font-size: 10.5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  animation: fadeIn 0.2s ease;
}
.dt-erpanel__disclaimer {
  padding: 8px 10px;
  background: rgba(245, 158, 11, 0.1);
  border: 1px solid rgba(245, 158, 11, 0.3);
  border-radius: 6px;
  font-size: 10px;
  color: #fde68a;
  line-height: 1.4;
}

/* Disaster Help Assistant Chat Styles */
.dt-erpanel__chat-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: rgba(10, 20, 42, 0.65);
  border: 1px solid rgba(56, 189, 248, 0.22);
  border-radius: 8px;
  padding: 10px;
}
.dt-erpanel__chat-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 4px;
}
.dt-erpanel__chip-btn {
  padding: 4px 8px;
  border-radius: 12px;
  background: rgba(30, 41, 59, 0.75);
  border: 1px solid rgba(56, 189, 248, 0.28);
  color: #bae6fd;
  font-size: 10px;
  cursor: pointer;
  transition: all 0.15s;
  text-align: left;
}
.dt-erpanel__chip-btn:hover {
  background: rgba(56, 189, 248, 0.25);
  border-color: #38bdf8;
  color: #ffffff;
  transform: translateY(-1px);
}
.dt-erpanel__chat-history {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 250px;
  overflow-y: auto;
  padding: 6px 4px;
  border-radius: 6px;
  background: rgba(5, 12, 28, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.05);
}
.dt-erpanel__chat-bubble {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.45;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dt-erpanel__chat-bubble--user {
  align-self: flex-end;
  background: rgba(2, 132, 199, 0.35);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #f0f9ff;
  max-width: 88%;
  border-bottom-right-radius: 2px;
}
.dt-erpanel__chat-bubble--assistant {
  align-self: flex-start;
  background: rgba(15, 23, 42, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: #e2f2ff;
  max-width: 95%;
  border-bottom-left-radius: 2px;
}
.dt-erpanel__chat-bubble-sender {
  font-weight: 700;
  font-size: 9.5px;
  color: #38bdf8;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.dt-erpanel__chat-sources {
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px dashed rgba(255, 255, 255, 0.1);
  font-size: 9px;
  color: #94a3b8;
}
.dt-erpanel__chat-loading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: rgba(15, 23, 42, 0.7);
  border-radius: 6px;
  color: #38bdf8;
  font-size: 10px;
}
.dt-erpanel__chat-input-bar {
  display: flex;
  gap: 6px;
  margin-top: 4px;
}
.dt-erpanel__chat-input {
  flex: 1;
  padding: 7px 10px;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 6px;
  color: #ffffff;
  font-size: 11px;
  outline: none;
  font-family: inherit;
  transition: border-color 0.15s;
}
.dt-erpanel__chat-input:focus {
  border-color: #38bdf8;
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.3);
}
.dt-erpanel__chat-send {
  padding: 6px 12px;
  background: #0284c7;
  border: 1px solid #38bdf8;
  border-radius: 6px;
  color: #fff;
  font-weight: 700;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s;
}
.dt-erpanel__chat-send:hover:not(:disabled) {
  background: #0369a1;
  box-shadow: 0 0 10px rgba(56, 189, 248, 0.4);
}
.dt-erpanel__chat-send:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
`;

function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class EmergencyResponsePanel {
  /**
   * @param {object} options
   * @param {Cesium.Viewer} options.viewer
   * @param {Array<object>} options.facilities Central list of verified emergency facilities
   * @param {import('../simulation/DisasterSimulation.js').DisasterSimulation} options.simulation
   * @param {object} [options.nav]
   * @param {HTMLElement} [options.parent=document.body]
   */
  constructor({ viewer, facilities = [], simulation, nav = null, parent = typeof document !== 'undefined' ? document.body : null }) {
    ensureStyle();
    this.viewer = viewer;
    this.facilities = facilities;
    this.simulation = simulation;
    this.nav = nav;
    this.parent = parent;

    this.activeTab = 'plan'; // 'plan' | 'resources' | 'supplies' | 'chat'
    this.currentLocation = null;
    this.currentImpact = null;
    this.nearbyFacilities = { hospitals: [], fire: [], medical: [], shelters: [], rescue: [] };

    // 3D Digital Twin Map Overlays
    this.mapEntities = [];
    this.currentFocusEntity = null;
    this.currentFocusHalo = null;
    this.selectedFacilityName = null;

    // RAG Disaster Help Assistant Setup
    this.ragAssistant = new RAGAssistant();
    this.coordinator = new CoordinatorAgent();
    this.chatbot = new UnifiedChatbotOrchestrator({
      ragAssistant: this.ragAssistant,
      coordinator: this.coordinator,
      facilities: this.facilities,
    });
    this.chatMessages = [];
    this.isChatLoading = false;

    if (this.parent) {
      if (typeof document !== 'undefined') {
        this.root = document.createElement('div');
      } else if (typeof this.parent.createElement === 'function') {
        this.root = this.parent.createElement('div');
      } else {
        this.root = {
          style: {},
          classList: { add() {}, remove() {}, toggle() {} },
          setAttribute() {},
          innerHTML: '',
          querySelector: () => null,
          querySelectorAll: () => [],
        };
      }
      this.root.className = 'dt-erpanel';
      this.root.style.display = 'none';
      this.root.setAttribute('aria-label', 'Location Emergency Response Plan');
      this.parent.appendChild(this.root);
    }
  }

  /**
   * Handles right-click coordinate picking and generates the location-specific response.
   * @param {Cesium.Cartesian2} windowPosition Screen-space coordinate
   */
  handleRightClick(windowPosition) {
    if (!this.viewer || !this.viewer.scene) return;

    // 1. Check if an entity was picked at the right-click coordinate
    let picked = null;
    try {
      picked = this.viewer.scene.pick(windowPosition);
    } catch {
      picked = null;
    }

    const pickedEntity = picked && picked.id ? picked.id : null;
    const isFloodMarkerEntity = Boolean(
      pickedEntity && (
        pickedEntity._isFloodMarker ||
        pickedEntity.id === 'simulated-flood-marker' ||
        (typeof pickedEntity.name === 'string' && /flood|underpass|inundation/i.test(pickedEntity.name))
      )
    );

    let cartesian = null;
    if (this.viewer.scene.pickPositionSupported && typeof this.viewer.scene.pickPosition === 'function') {
      try {
        cartesian = this.viewer.scene.pickPosition(windowPosition);
      } catch (e) {
        cartesian = null;
      }
    }
    if (!cartesian && this.viewer.camera && this.viewer.scene.globe) {
      const ray = this.viewer.camera.getPickRay(windowPosition);
      if (ray) cartesian = this.viewer.scene.globe.pick(ray, this.viewer.scene);
    }

    if (!cartesian) return;

    const carto = Cesium.Cartographic.fromCartesian(cartesian);
    const lon = Cesium.Math.toDegrees(carto.longitude);
    const lat = Cesium.Math.toDegrees(carto.latitude);

    // Validate bounds around greater Puducherry region (79.5 to 80.25, 11.70 to 12.20)
    if (lon < 79.5 || lon > 80.25 || lat < 11.70 || lat > 12.20) return;

    // Check if right-clicking the flood marker OR inside active flood scenario zone
    const isFloodScenario = this.simulation && this.simulation.activeScenario === 'flood';
    const impact = this.simulation && typeof this.simulation.evaluateLocationImpact === 'function'
      ? this.simulation.evaluateLocationImpact(lon, lat)
      : null;
    const isFloodImpacted = impact && impact.isAffected && impact.scenario === 'flood';

    if ((isFloodMarkerEntity || (isFloodScenario && isFloodImpacted)) && window.__sosModal) {
      const canvasRect = this.viewer.scene.canvas.getBoundingClientRect();
      const screenX = canvasRect.left + (windowPosition.x || 0);
      const screenY = canvasRect.top + (windowPosition.y || 0);
      window.__sosModal.showContextMenu(screenX, screenY, {
        lon,
        lat,
        onOpenPlan: () => this.openForCoordinates(lon, lat),
      });
      return;
    }

    this.openForCoordinates(lon, lat);
  }

  /**
   * Evaluates location, queries nearby facilities, generates emergency plan, and updates the 3D map.
   * @param {number} lon
   * @param {number} lat
   */
  openForCoordinates(lon, lat) {
    // 1. Identify closest Puducherry locality name
    let closestPreset = PUDUCHERRY_PRESETS[0];
    let minPresetDist = Infinity;
    PUDUCHERRY_PRESETS.forEach((p) => {
      const d = haversineDistanceM(lon, lat, p.lon, p.lat);
      if (d < minPresetDist) {
        minPresetDist = d;
        closestPreset = p;
      }
    });

    const localityName = minPresetDist < 1200
      ? closestPreset.name
      : `Near ${closestPreset.name.split(' (')[0]}`;

    this.currentLocation = {
      lon,
      lat,
      localityName,
      desc: closestPreset.desc,
      distanceFromPresetM: minPresetDist,
    };

    // 2. Query simulation impact state
    this.currentImpact = this.simulation && typeof this.simulation.evaluateLocationImpact === 'function'
      ? this.simulation.evaluateLocationImpact(lon, lat)
      : { isAffected: false, scenario: 'none', tier: 'NORMAL', tierLabel: 'Normal Status' };

    // 3. Filter and rank nearby emergency facilities
    this._rankNearbyFacilities(lon, lat);

    // 4. Initialize location-specific chat greeting
    this._initChatGreeting(localityName, this.currentImpact);

    // 5. Connect to 3D Digital Twin Map
    this._updateMapOverlays(lon, lat, localityName, this.currentImpact);

    // 6. Render Panel UI
    this._render();
    if (this.root) {
      this.root.style.display = 'flex';
      this.root.classList.remove('dt-erpanel--minimized');
    }
  }

  _initChatGreeting(localityName, impact) {
    const isAff = impact && impact.isAffected;
    const scenName = this._getSimpleDisasterName(impact ? impact.scenario : 'none');

    const greetingText = isAff
      ? `Hello! I am your **Disaster Help Assistant** for **${localityName}**.\n\n⚠️ An active hazard alert (**${scenName}**) is currently simulated in this area. Ask me any emergency questions below, or tap a suggested question to get instant guidance.`
      : `Hello! I am your **Disaster Help Assistant** for **${localityName}**.\n\n✅ This location is operating normally. You can ask me how to prepare, where the nearest hospital or fire station is, or what emergency numbers to call in Puducherry.`;

    this.chatMessages = [
      {
        sender: 'assistant',
        text: greetingText,
        citations: ['Official NDMA & Puducherry SDMA Emergency Framework'],
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ];
  }

  _rankNearbyFacilities(lon, lat) {
    const list = this.facilities || [];
    const withDist = list.map((f) => {
      const fLon = f.longitude !== undefined ? f.longitude : f.lon;
      const fLat = f.latitude !== undefined ? f.latitude : f.lat;
      const hasCoords = typeof fLon === 'number' && !isNaN(fLon) && typeof fLat === 'number' && !isNaN(fLat);
      const dM = hasCoords ? haversineDistanceM(lon, lat, fLon, fLat) : Infinity;
      const dir = hasCoords
        ? compassDirection((Math.atan2(fLon - lon, fLat - lat) * 180 / Math.PI + 360) % 360)
        : '';

      return {
        ...f,
        longitude: fLon,
        latitude: fLat,
        hasCoords,
        distanceM: dM,
        direction: dir,
      };
    });

    withDist.sort((a, b) => a.distanceM - b.distanceM);

    this.nearbyFacilities = {
      hospitals: withDist.filter((f) => f.category === 'hospital').slice(0, 4),
      fire: withDist.filter((f) => f.category === 'fire').slice(0, 3),
      medical: withDist.filter((f) => f.category === 'medical').slice(0, 3),
      shelters: withDist.filter((f) => f.category === 'shelter').slice(0, 4),
      rescue: withDist.filter((f) => f.category === 'rescue').slice(0, 3),
    };
  }

  _updateMapOverlays(lon, lat, localityName, impact) {
    this.clearMapOverlays();
    if (!this.viewer || !this.viewer.entities) return;

    // A. Glowing Pulsing Incident Target Marker
    const targetColor = impact.isAffected
      ? Cesium.Color.fromCssColorString('#ef4444')
      : Cesium.Color.fromCssColorString('#38bdf8');

    const incidentEntity = this.viewer.entities.add({
      name: `Selected Incident Point: ${localityName}`,
      position: Cesium.Cartesian3.fromDegrees(lon, lat, 20),
      point: {
        pixelSize: 16,
        color: targetColor,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 3,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      ellipse: {
        semiMinorAxis: 400,
        semiMajorAxis: 400,
        material: new Cesium.ColorMaterialProperty(targetColor.withAlpha(0.28)),
        outline: true,
        outlineColor: targetColor,
      },
      label: {
        text: `📍 SELECTED AREA: ${localityName}\n[${impact.isAffected ? '⚠️ Danger Area' : 'Normal Area'}]`,
        font: 'bold 11px "IBM Plex Sans", sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.fromCssColorString('#020617'),
        outlineWidth: 3.5,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        pixelOffset: new Cesium.Cartesian2(0, -28),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 35000),
      },
    });
    this.mapEntities.push(incidentEntity);

    // B. Draw dashed tactical connecting vector to nearest hospital & fire station
    const nearestHosp = this.nearbyFacilities.hospitals[0];
    if (nearestHosp && nearestHosp.hasCoords) {
      const hospVector = this.viewer.entities.add({
        name: `Path to ${nearestHosp.name}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray([
            lon, lat,
            nearestHosp.longitude, nearestHosp.latitude,
          ]),
          width: 3.5,
          material: new Cesium.PolylineDashMaterialProperty({
            color: Cesium.Color.fromCssColorString('#ef4444'),
            dashLength: 16,
          }),
        },
      });
      this.mapEntities.push(hospVector);
    }

    const nearestFire = this.nearbyFacilities.fire[0];
    if (nearestFire && nearestFire.hasCoords) {
      const fireVector = this.viewer.entities.add({
        name: `Path to ${nearestFire.name}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray([
            lon, lat,
            nearestFire.longitude, nearestFire.latitude,
          ]),
          width: 3.5,
          material: new Cesium.PolylineDashMaterialProperty({
            color: Cesium.Color.fromCssColorString('#f97316'),
            dashLength: 16,
          }),
        },
      });
      this.mapEntities.push(fireVector);
    }

    if (this.viewer.scene) this.viewer.scene.requestRender();
  }

  clearMapOverlays() {
    if (this.viewer && this.viewer.entities) {
      this.mapEntities.forEach((ent) => this.viewer.entities.remove(ent));
      if (this.currentFocusEntity) {
        this.viewer.entities.remove(this.currentFocusEntity);
        this.currentFocusEntity = null;
      }
      if (this.currentFocusHalo) {
        this.viewer.entities.remove(this.currentFocusHalo);
        this.currentFocusHalo = null;
      }
    }
    this.mapEntities = [];
    this.selectedFacilityName = null;
    if (this.viewer && this.viewer.scene) this.viewer.scene.requestRender();
  }

  _render() {
    if (!this.root || !this.currentLocation) return;

    const loc = this.currentLocation;
    const impact = this.currentImpact;
    const isAff = impact && impact.isAffected;
    const scen = impact ? impact.scenario : 'none';
    const sev = impact ? (impact.severity || 2) : 2;

    const basePop = isAff ? Math.floor(3500 * (sev / 2)) : 1000;
    const waterLiters = basePop * 3;
    const readyMeals = basePop * 2;
    const firstAidPacks = Math.ceil(basePop / 40);
    const blankets = basePop;

    const nearestHosp = this.nearbyFacilities.hospitals[0];
    const nearestHospName = nearestHosp ? nearestHosp.name : 'Government General Hospital';
    const nearestHospDist = nearestHosp ? `${formatDistance(nearestHosp.distanceM)} ${nearestHosp.direction}` : 'Nearby';

    const nearestFire = this.nearbyFacilities.fire[0];
    const nearestFireName = nearestFire ? nearestFire.name : 'Puducherry Central Fire Station';
    const nearestFireDist = nearestFire ? `${formatDistance(nearestFire.distanceM)} ${nearestFire.direction}` : 'Nearby';

    const totalNearbyCount =
      this.nearbyFacilities.hospitals.length +
      this.nearbyFacilities.fire.length +
      this.nearbyFacilities.medical.length +
      this.nearbyFacilities.shelters.length +
      this.nearbyFacilities.rescue.length;

    this.root.innerHTML = `
      <div class="dt-erpanel__head">
        <div class="dt-erpanel__title">
          <span>${isAff ? '🚨 Emergency Response Plan' : 'ℹ️ Area Information'}</span>
        </div>
        <div class="dt-erpanel__actions">
          ${(isAff || (this.simulation && this.simulation.activeScenario === 'flood')) ? `
            <button type="button" class="dt-erpanel__btn-sos" id="dtErSosHeaderBtn" title="Send SOS test alert by email (SMTP)">🚨 Send SOS</button>
          ` : ''}
          <button class="dt-erpanel__btn-icon" id="dtErToggle" title="Minimize or Expand">▾</button>
          <button class="dt-erpanel__btn-icon" id="dtErClose" title="Close and Clear Map Markers">✕</button>
        </div>
      </div>

      <!-- Navigation Tabs -->
      <div class="dt-erpanel__tabs">
        <button class="dt-erpanel__tab ${this.activeTab === 'plan' ? 'dt-erpanel__tab--active' : ''}" data-tab="plan">
          📋 Action Plan
        </button>
        <button class="dt-erpanel__tab ${this.activeTab === 'resources' ? 'dt-erpanel__tab--active' : ''}" data-tab="resources">
          🏥 Get Help (${totalNearbyCount})
        </button>
        <button class="dt-erpanel__tab ${this.activeTab === 'supplies' ? 'dt-erpanel__tab--active' : ''}" data-tab="supplies">
          📦 Supplies Needed
        </button>
        <button class="dt-erpanel__tab ${this.activeTab === 'chat' ? 'dt-erpanel__tab--active' : ''}" data-tab="chat">
          💬 Help Assistant
        </button>
      </div>

      <div class="dt-erpanel__body">
        <!-- Toast message container -->
        <div id="dtErToastContainer"></div>

        <!-- Location Meta Card -->
        <div class="dt-erpanel__meta">
          <div class="dt-erpanel__meta-row">
            <span class="dt-erpanel__meta-lbl">Area Name:</span>
            <span class="dt-erpanel__meta-val" style="color:#38bdf8;">${escapeHtml(loc.localityName)}</span>
          </div>
          <div class="dt-erpanel__meta-row">
            <span class="dt-erpanel__meta-lbl">Coordinates:</span>
            <span class="dt-erpanel__meta-val">${loc.lat.toFixed(4)}°N, ${loc.lon.toFixed(4)}°E</span>
          </div>
          <div class="dt-erpanel__meta-row">
            <span class="dt-erpanel__meta-lbl">Current Situation:</span>
            <span class="dt-erpanel__meta-val" style="color:${isAff ? '#ef4444' : '#22c55e'};">
              ${isAff ? `DANGER ALERT (${this._getSimpleDisasterName(scen)})` : 'NORMAL (No Active Hazard)'}
            </span>
          </div>
        </div>

        <!-- Hazard Impact Alert Banner -->
        <div class="dt-erpanel__hazard-alert ${isAff ? 'dt-erpanel__hazard-alert--active' : 'dt-erpanel__hazard-alert--normal'}">
          <div style="font-weight:700;font-size:11.5px;color:${isAff ? '#fca5a5' : '#86efac'};">
            ${isAff ? `⚠️ This location is inside an active disaster area` : '✅ This location is currently outside the danger zone'}
          </div>
          <div style="font-size:10.5px;color:#e2f2ff;">
            ${this._getSimpleDisasterNotice(scen, isAff)}
          </div>
        </div>

        <!-- TAB 1: ACTION PLAN (Organized under the 5 required headings) -->
        <div id="dtErTabPlan" style="display:${this.activeTab === 'plan' ? 'flex' : 'none'};flex-direction:column;gap:11px;">
          <!-- Emergency SOS Email Test Card -->
          <div class="dt-erpanel__notice-box" style="border:1px solid rgba(239, 68, 68, 0.45);background:rgba(239, 68, 68, 0.12);display:flex;flex-direction:column;gap:5px;">
            <div style="font-weight:700;font-size:11.5px;color:#fca5a5;display:flex;align-items:center;gap:6px;">
              <span>🚨</span>
              <span>AI Swarm Emergency SOS Email (Test Only)</span>
            </div>
            <div style="font-size:10.5px;color:#e2f2ff;line-height:1.4;">
              Send the simulated disaster alert and safety instructions by email (SMTP) to a recipient you choose.
            </div>
            <button type="button" class="dt-erpanel__action-btn" id="dtErSosActionBtn" style="background:linear-gradient(135deg, #dc2626 0%, #b91c1c 100%);color:#fff;border:1px solid #ef4444;font-weight:700;margin-top:2px;">
              🚨 Open SOS Email Test Form
            </button>
          </div>

          <!-- 1. Do This First -->
          <div class="dt-erpanel__section-title">⚡ Do This First</div>
          <div class="dt-erpanel__notice-box dt-erpanel__notice-box--urgent">
            <div class="dt-erpanel__box-heading">Immediate steps you should take right now:</div>
            <ul class="dt-erpanel__task-list">
              ${this._getDoThisFirstTasks(scen, loc.localityName, isAff)}
            </ul>
          </div>

          <!-- 2. Get Help -->
          <div class="dt-erpanel__section-title">📞 Get Help</div>
          <div class="dt-erpanel__notice-box">
            <div style="font-size:11px;color:#e2f2ff;">
              <b>Call these free numbers for immediate help in Puducherry:</b>
              <div class="dt-erpanel__call-grid">
                <a href="tel:108" class="dt-erpanel__call-pill">🚑 Ambulance: <b>108</b></a>
                <a href="tel:101" class="dt-erpanel__call-pill">🚒 Fire & Rescue: <b>101</b></a>
                <a href="tel:112" class="dt-erpanel__call-pill">🚨 Police Help: <b>112</b></a>
                <a href="tel:1077" class="dt-erpanel__call-pill">🏛️ Disaster Line: <b>1077</b></a>
              </div>
              <div style="margin-top:6px;font-size:10.5px;color:#94a3b8;line-height:1.4;">
                Closest hospital: <b style="color:#f8fafc;">${escapeHtml(nearestHospName)}</b> (${nearestHospDist})<br>
                Closest fire station: <b style="color:#f8fafc;">${escapeHtml(nearestFireName)}</b> (${nearestFireDist})
              </div>
              <button type="button" class="dt-erpanel__action-btn" id="dtErJumpToResources" style="margin-top:8px;width:100%;text-align:center;">
                🏥 See All Nearby Hospitals, Fire Stations & Shelters on Map
              </button>
            </div>
          </div>

          <!-- 3. Supplies Needed -->
          <div class="dt-erpanel__section-title">📦 Supplies Needed</div>
          <div class="dt-erpanel__notice-box">
            <div class="dt-erpanel__box-heading">Important items to prepare and keep ready:</div>
            <ul class="dt-erpanel__task-list">
              <li><b>Drinking Water:</b> Keep 3 liters of clean water for each person every day.</li>
              <li><b>Food:</b> Prepare dry, ready-to-eat food that does not require cooking or electricity.</li>
              <li><b>First-Aid:</b> Keep bandages, antiseptic lotion, burn cream, and pain medicine ready.</li>
              <li><b>Lighting:</b> Keep working flashlights or solar lamps with extra batteries.</li>
              <li><b>Blankets:</b> Keep dry blankets and sleeping mats in waterproof bags.</li>
            </ul>
            <button type="button" class="dt-erpanel__action-btn" id="dtErJumpToSupplies" style="margin-top:7px;width:100%;text-align:center;">
              📦 View Supply Quantities & Estimates
            </button>
          </div>

          <!-- 4. Where Should People Go? -->
          <div class="dt-erpanel__section-title">🚶 Where Should People Go?</div>
          <div class="dt-erpanel__notice-box">
            <div style="font-size:11px;color:#e2f2ff;line-height:1.45;">
              ${this._getWhereToGoGuidance(scen, loc.localityName)}
            </div>
            <button type="button" class="dt-erpanel__action-btn" id="dtErFlyEvac" style="margin-top:8px;width:100%;text-align:center;">
              🚶 Show Safe Route on 3D Map
            </button>
          </div>

          <!-- 5. What to Do Next -->
          <div class="dt-erpanel__section-title">🔄 What to Do Next</div>
          <div class="dt-erpanel__notice-box">
            <div class="dt-erpanel__box-heading">Steps to take after the immediate danger has passed:</div>
            <ul class="dt-erpanel__task-list">
              ${this._getWhatToDoNextTasks(scen, isAff)}
            </ul>
          </div>

          <!-- Quick Jump to Disaster Help Assistant -->
          <div class="dt-erpanel__section-title">💬 Disaster Help Assistant</div>
          <div class="dt-erpanel__notice-box">
            <div style="font-size:10.5px;color:#94a3b8;">
              Have an urgent question about what to do, injuries, safe routes, or medical care? Ask the assistant below:
            </div>
            <div class="dt-erpanel__chat-chips" style="margin-top:6px;">
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="What should I do first?">What should I do first?</button>
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="Someone is injured. What should I do?">Someone is injured. What should I do?</button>
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="Where is the nearest hospital?">Where is the nearest hospital?</button>
            </div>
            <button type="button" class="dt-erpanel__action-btn" id="dtErJumpToChat" style="margin-top:6px;width:100%;text-align:center;">
              💬 Open Full Disaster Help Assistant
            </button>
          </div>
        </div>

        <!-- TAB 2: GET HELP (NEARBY EMERGENCY RESOURCES WITH LOCATE ON MAP) -->
        <div id="dtErTabResources" style="display:${this.activeTab === 'resources' ? 'flex' : 'none'};flex-direction:column;gap:10px;">
          <!-- Emergency Numbers Banner -->
          <div style="padding:8px 10px;background:rgba(30,41,59,0.8);border-radius:6px;border:1px solid rgba(56,189,248,0.3);font-size:10.5px;">
            <b style="color:#38bdf8;">Free Emergency Numbers in Puducherry:</b>
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;">
              <span>Ambulance: <b style="color:#fde047;">108</b></span>
              <span>Fire: <b style="color:#fde047;">101</b></span>
              <span>Police: <b style="color:#fde047;">112</b></span>
              <span>Disaster Control: <b style="color:#fde047;">1077</b></span>
            </div>
          </div>

          <!-- Hospitals -->
          <div class="dt-erpanel__section-title">🏥 Nearby Hospitals and Medical Centers</div>
          ${this._renderFacilityList(this.nearbyFacilities.hospitals, 'hospital')}

          <!-- Fire & Rescue -->
          <div class="dt-erpanel__section-title">🚒 Nearby Fire and Rescue Stations</div>
          ${this._renderFacilityList(this.nearbyFacilities.fire, 'fire')}

          <!-- Medical Assistance -->
          ${this.nearbyFacilities.medical.length > 0 ? `
            <div class="dt-erpanel__section-title">🩺 Medical Assistance Points & Clinics</div>
            ${this._renderFacilityList(this.nearbyFacilities.medical, 'medical')}
          ` : ''}

          <!-- Emergency Shelters -->
          <div class="dt-erpanel__section-title">🏠 Safe Shelters & Relief Camps</div>
          ${this._renderFacilityList(this.nearbyFacilities.shelters, 'shelter')}

          <!-- Police & Rescue -->
          ${this.nearbyFacilities.rescue.length > 0 ? `
            <div class="dt-erpanel__section-title">🚨 Police & Rescue Points</div>
            ${this._renderFacilityList(this.nearbyFacilities.rescue, 'rescue')}
          ` : ''}
        </div>

        <!-- TAB 3: SUPPLIES NEEDED -->
        <div id="dtErTabSupplies" style="display:${this.activeTab === 'supplies' ? 'flex' : 'none'};flex-direction:column;gap:10px;">
          <div class="dt-erpanel__section-title">📦 Estimated Supplies Needed</div>
          <div style="font-size:10.5px;color:#94a3b8;line-height:1.4;">
            Estimated emergency supplies for about <b>${basePop.toLocaleString()} people</b> based on disaster safety guidelines:
          </div>

          <div class="dt-erpanel__supply-grid">
            <div class="dt-erpanel__supply-item">
              <span class="dt-erpanel__supply-name">Clean Drinking Water (3L per person daily)</span>
              <span class="dt-erpanel__supply-qty">${waterLiters.toLocaleString()} Liters</span>
            </div>
            <div class="dt-erpanel__supply-item">
              <span class="dt-erpanel__supply-name">Ready-to-Eat Food Meals</span>
              <span class="dt-erpanel__supply-qty">${readyMeals.toLocaleString()} Packs</span>
            </div>
            <div class="dt-erpanel__supply-item">
              <span class="dt-erpanel__supply-name">First-Aid Kits (Bandages & Medicine)</span>
              <span class="dt-erpanel__supply-qty">${firstAidPacks} Kits</span>
            </div>
            <div class="dt-erpanel__supply-item">
              <span class="dt-erpanel__supply-name">Warm Blankets and Sleeping Mats</span>
              <span class="dt-erpanel__supply-qty">${blankets.toLocaleString()} Units</span>
            </div>
            <div class="dt-erpanel__supply-item">
              <span class="dt-erpanel__supply-name">Water Cleaning Tablets</span>
              <span class="dt-erpanel__supply-qty">${(basePop * 5).toLocaleString()} Tablets</span>
            </div>
            <div class="dt-erpanel__supply-item">
              <span class="dt-erpanel__supply-name">Emergency Flashlights & Lights</span>
              <span class="dt-erpanel__supply-qty">${Math.ceil(basePop / 25)} Units</span>
            </div>
          </div>

          <div style="padding:8px 10px;background:rgba(15,23,42,0.6);border-radius:6px;font-size:10.5px;color:#cbd5e1;line-height:1.4;">
            <b>Why these items are needed:</b>
            <div style="margin-top:3px;">
              • <b>Clean Water:</b> Prevents dehydration and stops water-borne illnesses.<br>
              • <b>Ready Food:</b> Ready to eat when power, gas, or stoves are not working.<br>
              • <b>Water Tablets:</b> Makes rainwater or tap water safe to drink if clean water runs out.
            </div>
          </div>
        </div>

        <!-- TAB 4: DISASTER HELP ASSISTANT (CONVERSATIONAL RAG CHAT) -->
        <div id="dtErTabChat" style="display:${this.activeTab === 'chat' ? 'flex' : 'none'};flex-direction:column;gap:10px;">
          <div class="dt-erpanel__chat-wrap">
            <div class="dt-erpanel__section-title" style="margin-top:0;">
              💬 Disaster Help Assistant
            </div>
            <div style="font-size:10px;color:#94a3b8;line-height:1.35;">
              Grounded in official <b>NDMA</b>, <b>NDRF</b>, and <b>Puducherry SDMA</b> safety publications. Tap a suggested question or describe your emergency:
            </div>

            <!-- Suggested Question Chips -->
            <div class="dt-erpanel__chat-chips">
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="What should I do first?">What should I do first?</button>
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="Someone is injured. What should I do?">Someone is injured. What should I do?</button>
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="Where is the nearest hospital?">Where is the nearest hospital?</button>
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="What emergency number should I call?">What emergency number should I call?</button>
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="What supplies do we need?">What supplies do we need?</button>
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="How can I reach a safe place?">How can I reach a safe place?</button>
              <button type="button" class="dt-erpanel__chip-btn" data-suggest-q="What should I do next?">What should I do next?</button>
            </div>

            <!-- Message History Container -->
            <div class="dt-erpanel__chat-history" id="dtErChatHistory">
              ${this._renderChatMessages()}
            </div>

            <!-- Input Bar -->
            <div class="dt-erpanel__chat-input-bar">
              <input type="text"
                class="dt-erpanel__chat-input"
                id="dtErChatInput"
                placeholder="Describe the emergency or ask what to do next..."
                ${this.isChatLoading ? 'disabled' : ''} />
              <button type="button"
                class="dt-erpanel__chat-send"
                id="dtErChatSend"
                ${this.isChatLoading ? 'disabled' : ''}>
                ${this.isChatLoading ? '...' : '➤ Send'}
              </button>
            </div>
          </div>
        </div>

        <!-- Verified Authority Notice in Simple English -->
        <div class="dt-erpanel__disclaimer">
          ⚠️ <b>Important Notice:</b> Before sending an injured person to a hospital, call <b>108</b> to confirm that doctors and beds are ready. For official disaster alerts, listen to Puducherry SDMA announcements or call toll-free <b>1077</b>.
        </div>
      </div>
    `;

    this._bindEvents();
  }

  _renderChatMessages() {
    if (!this.chatMessages || this.chatMessages.length === 0) {
      return '<div style="color:#94a3b8;font-size:10.5px;padding:8px;">No conversation messages yet.</div>';
    }

    return this.chatMessages.map((m) => {
      const isUser = m.sender === 'user';
      const senderLabel = isUser ? 'You' : 'Disaster Help Assistant';
      const formattedText = this._formatChatText(m.text);

      let sourcesHtml = '';
      if (!isUser && m.citations && m.citations.length > 0) {
        sourcesHtml = `
          <div class="dt-erpanel__chat-sources">
            <b>📚 Official Sources:</b> ${m.citations.map((c) => `<span style="color:#7dd3fc;">${escapeHtml(c)}</span>`).join(' · ')}
          </div>
        `;
      }

      return `
        <div class="dt-erpanel__chat-bubble ${isUser ? 'dt-erpanel__chat-bubble--user' : 'dt-erpanel__chat-bubble--assistant'}">
          <div class="dt-erpanel__chat-bubble-sender">${senderLabel}</div>
          <div style="word-break:break-word;">${formattedText}</div>
          ${sourcesHtml}
        </div>
      `;
    }).join('') + (this.isChatLoading ? `
      <div class="dt-erpanel__chat-loading">
        <span>🔄</span> Searching official disaster guidelines & preparing answer...
      </div>
    ` : '');
  }

  _formatChatText(rawText) {
    if (!rawText) return '';
    let t = rawText;

    // Convert markdown bold **bold**
    t = t.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>');
    // Convert markdown italics *italic*
    t = t.replace(/\*(.*?)\*/g, '<i>$1</i>');
    // Convert linebreaks
    t = t.replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>');

    // Convert locate on map buttons
    t = t.replace(/<button class="dt-rag__fly-btn" data-lat="([^"]+)" data-lon="([^"]+)" data-name="([^"]+)">([^<]+)<\/button>/g,
      '<button type="button" class="dt-erpanel__action-btn" data-locate-lon="$2" data-locate-lat="$1" data-locate-name="$3" style="margin:4px 0;">📍 Locate $3 on Map</button>'
    );

    return t;
  }

  _renderFacilityList(facilities, category) {
    if (!facilities || facilities.length === 0) {
      return '<div style="color:#94a3b8;font-size:10.5px;padding:4px 6px;">No registered services found within this area.</div>';
    }

    return facilities.map((f) => {
      const distStr = f.hasCoords ? `${formatDistance(f.distanceM)} · ${f.direction}` : 'Distance unknown';
      const addr = f.address || f.area || 'Puducherry District';

      let contactNumber = 'Call 108';
      let serviceDesc = 'Emergency healthcare and medical support.';

      if (category === 'hospital') {
        contactNumber = f.name.includes('JIPMER')
          ? '0413-2296000 or 108'
          : (f.name.includes('Indira Gandhi') ? '0413-2277545 or 108' : 'Emergency Ambulance: 108');
        serviceDesc = 'Emergency trauma care, doctors, and patient treatment.';
      } else if (category === 'fire') {
        contactNumber = 'Fire & Rescue: 101 or 112';
        serviceDesc = 'Firefighting, rescue of trapped people, and clearing blocked roads.';
      } else if (category === 'shelter') {
        contactNumber = 'Disaster Helpline: 1077';
        serviceDesc = 'Safe concrete building for shelter, dry rest, and relief supplies.';
      } else if (category === 'medical') {
        contactNumber = 'Ambulance & First Aid: 108';
        serviceDesc = 'First-aid care, wound dressings, and basic medical checks.';
      } else if (category === 'rescue') {
        contactNumber = 'Police & Emergency: 112';
        serviceDesc = 'Search and rescue teams, area safety, and evacuation help.';
      }

      const isSelected = this.selectedFacilityName === f.name;

      return `
        <div class="dt-erpanel__facility-card ${isSelected ? 'dt-erpanel__facility-card--selected' : ''}" data-facility-card-name="${escapeHtml(f.name)}">
          <div class="dt-erpanel__facility-top">
            <span class="dt-erpanel__facility-name">${escapeHtml(f.name)}</span>
            <span class="dt-erpanel__facility-dist">${distStr}</span>
          </div>
          <div class="dt-erpanel__facility-desc">
            📍 <b>Address:</b> ${escapeHtml(addr)}<br>
            🛠️ <b>Services:</b> ${serviceDesc}<br>
            📞 <b>Phone:</b> ${contactNumber}
            ${category === 'hospital' ? '<br><span style="color:#f59e0b;">⚠️ Call 108 first to confirm that beds and doctors are available.</span>' : ''}
          </div>
          <div class="dt-erpanel__facility-actions">
            <span style="color:#64748b;font-size:9.5px;">Verified Puducherry Dataset</span>
            ${f.hasCoords ? `
              <button type="button"
                class="dt-erpanel__action-btn ${isSelected ? 'dt-erpanel__action-btn--located' : ''}"
                data-locate-lon="${f.longitude}"
                data-locate-lat="${f.latitude}"
                data-locate-name="${escapeHtml(f.name)}">
                ${isSelected ? '✓ Located on Map' : '📍 Locate on Map'}
              </button>
            ` : `
              <span class="dt-erpanel__no-loc-badge">⚠️ Location not available</span>
            `}
          </div>
        </div>
      `;
    }).join('');
  }

  _getSimpleDisasterName(scen) {
    if (scen === 'earthquake') return 'Earthquake Shaking';
    if (scen === 'flood') return 'Floodwater Inundation';
    if (scen === 'tsunami') return 'Tsunami Coastal Surge';
    if (scen === 'cyclone') return 'Severe Cyclone Winds';
    if (scen === 'heatwave') return 'Extreme Heatwave';
    return 'Disaster Alert';
  }

  _getSimpleDisasterNotice(scen, isAff) {
    if (!isAff) {
      return 'Area operating normally. You can review nearby hospitals and safe shelters below.';
    }
    if (scen === 'earthquake') {
      return 'Earthquake tremors detected. Watch out for damaged brick walls and falling glass.';
    }
    if (scen === 'flood') {
      return 'Floodwaters are entering roads and low-lying ground. Move away from flooded areas.';
    }
    if (scen === 'tsunami') {
      return 'High ocean waves advancing toward the coast. Evacuate inland and reach high ground now.';
    }
    if (scen === 'cyclone') {
      return 'Dangerous winds and heavy rain. Stay indoors inside a solid concrete building.';
    }
    if (scen === 'heatwave') {
      return 'Dangerously hot temperatures. Stay in the shade and drink plenty of clean water.';
    }
    return 'Hazard conditions present. Follow the emergency steps below to stay safe.';
  }

  _getDoThisFirstTasks(scen, locality, isAff) {
    if (!isAff) {
      return `
        <li><b>Check your location:</b> This area is currently safe from simulated disaster zones.</li>
        <li><b>Save emergency numbers:</b> Keep <b>108</b> (Ambulance), <b>101</b> (Fire), and <b>1077</b> (Disaster Help) ready.</li>
        <li><b>Prepare a home kit:</b> Keep clean drinking water, ready food, and flashlights at home.</li>
      `;
    }

    if (scen === 'earthquake') {
      return `
        <li><b>Drop, Cover, and Hold On:</b> Drop to your hands and knees. Cover your head and neck. Hold on until shaking stops.</li>
        <li><b>Move away from damaged buildings:</b> Keep people away from damaged buildings and brick walls. They may collapse.</li>
        <li><b>Turn off power and gas:</b> Turn off the main electrical switch and cooking gas cylinders to prevent fires.</li>
        <li><b>Help injured people get medical care:</b> Send the most seriously injured people for help first. Call <b>108</b>.</li>
        <li><b>Check for other dangers:</b> Look out for fires, broken power lines, and leaking gas around ${escapeHtml(locality)}.</li>
      `;
    }

    if (scen === 'flood') {
      return `
        <li><b>Move to higher ground:</b> Climb to the top floor or safe high ground right now. Do not wait for water to rise.</li>
        <li><b>Avoid moving water:</b> Never walk, swim, or drive through floodwater. Even shallow moving water can sweep you away.</li>
        <li><b>Turn off electrical power:</b> Shut off electricity at the main breaker before floodwater reaches wall sockets.</li>
        <li><b>Call for rescue:</b> If someone is trapped by rising water, call <b>108</b> or <b>101</b> immediately.</li>
      `;
    }

    if (scen === 'tsunami') {
      return `
        <li><b>Move inland immediately:</b> Run at least 1 kilometer inland away from Goubert Avenue (Beach Road) right away.</li>
        <li><b>Go to high ground:</b> Climb to the third floor or higher of a strong concrete building if you cannot move inland.</li>
        <li><b>Avoid the beach:</b> Never go to the shore to watch the waves. Tsunami waves travel faster than a person can run.</li>
        <li><b>Call 112 or 1077:</b> Report anyone who cannot move on their own so rescue teams can help them.</li>
      `;
    }

    if (scen === 'cyclone') {
      return `
        <li><b>Stay indoors:</b> Go inside a solid concrete building. Close and latch all doors and windows securely.</li>
        <li><b>Keep away from windows:</b> Flying branches and roof sheets can shatter glass. Stay in an interior room.</li>
        <li><b>Bring loose items inside:</b> Move buckets, furniture, and bicycles inside so strong winds do not blow them.</li>
        <li><b>Turn off gas and power:</b> Shut off gas cylinders and unplug electrical appliances before the storm peaks.</li>
      `;
    }

    if (scen === 'heatwave') {
      return `
        <li><b>Move to a cool, shaded place:</b> Stay in an air-conditioned room or cool indoor shelter.</li>
        <li><b>Drink clean water frequently:</b> Drink water regularly, even if you do not feel thirsty.</li>
        <li><b>Avoid midday sun:</b> Stay out of direct sunlight between 11:00 AM and 3:30 PM.</li>
        <li><b>Help people with heat exhaustion:</b> If someone feels dizzy or sick, move them to shade and give them cool water.</li>
      `;
    }

    return `
      <li><b>Move away from dangerous areas:</b> Keep yourself and your family in a secure, protected place.</li>
      <li><b>Call emergency hotlines:</b> Dial <b>108</b> for medical emergencies or <b>101</b> for fire and rescue.</li>
      <li><b>Check on your neighbors:</b> Help children, elderly citizens, and people with disabilities find safety.</li>
    `;
  }

  _getWhereToGoGuidance(scen, locality) {
    if (scen === 'flood' || scen === 'tsunami') {
      return `
        <b>Safe High Ground:</b> Move toward <b>Gorimedu Ridge (+28 meters above sea level)</b> using JN Street or Kamaraj Salai.<br>
        <b>Roads to Avoid:</b> Avoid low canal crossings, beachside Goubert Avenue, and waterlogged underpasses.<br>
        <b>Emergency Shelters:</b> Concrete schools and government relief halls on higher ground are designated for shelter.
      `;
    }
    if (scen === 'earthquake') {
      return `
        <b>Safe Open Areas:</b> Move to wide, open sports grounds or parks away from tall buildings, power lines, and trees.<br>
        <b>Roads to Avoid:</b> Stay away from narrow streets with older multi-story brick buildings that could drop debris.<br>
        <b>Designated Assembly:</b> Gorimedu Stadium and open school grounds offer safe open-air assembly.
      `;
    }
    if (scen === 'cyclone') {
      return `
        <b>Safe Buildings:</b> Stay in concrete buildings with strong roofs. If your house has a tin or thatched roof, move to a designated cyclone shelter.<br>
        <b>Places to Avoid:</b> Do not shelter under trees, tin sheds, or near large advertising signboards.
      `;
    }
    return `
      <b>Safe Assembly:</b> Move to designated municipal shelters or the high-ground ridge at Gorimedu (+28m MSL). Avoid coastal and flood-prone drainage paths.
    `;
  }

  _getWhatToDoNextTasks(scen, isAff) {
    if (!isAff) {
      return `
        <li><b>Stay informed:</b> Listen to official radio broadcasts or verified government alerts.</li>
        <li><b>Help friends and family:</b> Check on friends or relatives living closer to coastal areas.</li>
      `;
    }

    if (scen === 'earthquake') {
      return `
        <li><b>Expect aftershocks:</b> Be prepared for smaller tremors following the main earthquake. Drop and cover if shaking starts again.</li>
        <li><b>Do not enter damaged buildings:</b> Wait until safety inspectors certify that a building is safe before going inside.</li>
        <li><b>Keep roads clear:</b> Avoid unnecessary driving so ambulances and fire trucks can reach injured people quickly.</li>
        <li><b>Listen to official updates:</b> Follow instructions from Puducherry Disaster Management on the radio or phone alerts.</li>
      `;
    }

    if (scen === 'flood') {
      return `
        <li><b>Drink only clean or boiled water:</b> Floodwater carries bacteria. Boil all drinking water or use purification tablets.</li>
        <li><b>Throw away contaminated food:</b> Throw away any food that has come into contact with floodwater.</li>
        <li><b>Watch out for animals:</b> Be careful of snakes and insects that enter dry buildings to escape floodwaters.</li>
        <li><b>Wait for official road clearance:</b> Do not drive until local authorities confirm roads and bridges are safe.</li>
      `;
    }

    if (scen === 'tsunami') {
      return `
        <li><b>Stay on high ground:</b> Do not return to the coast. Tsunami waves can keep arriving over several hours.</li>
        <li><b>Wait for official all-clear:</b> Return home only when Puducherry Disaster Management explicitly announces it is safe.</li>
        <li><b>Help clean up safely:</b> Wear gloves and boots when cleaning up debris to protect against sharp objects and dirty water.</li>
      `;
    }

    if (scen === 'cyclone') {
      return `
        <li><b>Do not go outside during the calm:</b> If the wind stops suddenly, you may be in the center (eye) of the cyclone. Fierce winds will blow again soon.</li>
        <li><b>Beware of fallen power lines:</b> Never touch hanging or fallen electric wires. Report them to <b>101</b> or <b>112</b>.</li>
        <li><b>Clear clogged water drains:</b> Clear leaves and debris from drains around your home once winds have completely stopped.</li>
      `;
    }

    return `
      <li><b>Check on family and neighbors:</b> Make sure everyone is accounted for and safe.</li>
      <li><b>Conserve phone battery:</b> Use text messages instead of voice calls to keep telephone networks available for emergency teams.</li>
      <li><b>Follow official instructions:</b> Follow guidance provided by the Puducherry Disaster Management Authority.</li>
    `;
  }

  _bindEvents() {
    // Minimize / Toggle
    const toggleBtn = this.root.querySelector('#dtErToggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const min = this.root.classList.toggle('dt-erpanel--minimized');
        toggleBtn.textContent = min ? '▸' : '▾';
      });
    }

    // Close Button
    const closeBtn = this.root.querySelector('#dtErClose');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        this.close();
      });
    }

    // SOS Email Alert Triggers
    const sosHeaderBtn = this.root.querySelector('#dtErSosHeaderBtn');
    if (sosHeaderBtn) {
      sosHeaderBtn.addEventListener('click', () => {
        if (window.__sosModal) {
          window.__sosModal.open();
        }
      });
    }

    const sosActionBtn = this.root.querySelector('#dtErSosActionBtn');
    if (sosActionBtn) {
      sosActionBtn.addEventListener('click', () => {
        if (window.__sosModal) {
          window.__sosModal.open();
        }
      });
    }

    // Tabs
    const tabs = this.root.querySelectorAll('.dt-erpanel__tab');
    tabs.forEach((t) => {
      t.addEventListener('click', () => {
        tabs.forEach((b) => b.classList.remove('dt-erpanel__tab--active'));
        t.classList.add('dt-erpanel__tab--active');
        this.activeTab = t.dataset.tab;

        const p = this.root.querySelector('#dtErTabPlan');
        const r = this.root.querySelector('#dtErTabResources');
        const s = this.root.querySelector('#dtErTabSupplies');
        const c = this.root.querySelector('#dtErTabChat');
        if (p) p.style.display = this.activeTab === 'plan' ? 'flex' : 'none';
        if (r) r.style.display = this.activeTab === 'resources' ? 'flex' : 'none';
        if (s) s.style.display = this.activeTab === 'supplies' ? 'flex' : 'none';
        if (c) c.style.display = this.activeTab === 'chat' ? 'flex' : 'none';
      });
    });

    // Jump to Resources button from Plan tab
    const jumpToRes = this.root.querySelector('#dtErJumpToResources');
    if (jumpToRes) {
      jumpToRes.addEventListener('click', () => {
        const resTab = this.root.querySelector('button[data-tab="resources"]');
        if (resTab) resTab.click();
      });
    }

    // Jump to Supplies button from Plan tab
    const jumpToSupplies = this.root.querySelector('#dtErJumpToSupplies');
    if (jumpToSupplies) {
      jumpToSupplies.addEventListener('click', () => {
        const supTab = this.root.querySelector('button[data-tab="supplies"]');
        if (supTab) supTab.click();
      });
    }

    // Jump to Chat tab from Plan tab
    const jumpToChat = this.root.querySelector('#dtErJumpToChat');
    if (jumpToChat) {
      jumpToChat.addEventListener('click', () => {
        if (window.__disasterHelpChatbot) {
          window.__disasterHelpChatbot.open();
        } else {
          const chatTab = this.root.querySelector('button[data-tab="chat"]');
          if (chatTab) chatTab.click();
        }
      });
    }

    // Suggested Question Chips (both in Chat tab and Action Plan quick area)
    const chipBtns = this.root.querySelectorAll('button[data-suggest-q]');
    chipBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.suggestQ;
        const chatTab = this.root.querySelector('button[data-tab="chat"]');
        if (chatTab && this.activeTab !== 'chat') {
          chatTab.click();
        }
        const input = this.root.querySelector('#dtErChatInput');
        if (input) {
          input.value = q;
        }
        this._handleChatSubmit(q);
      });
    });

    // Chat Send button
    const sendBtn = this.root.querySelector('#dtErChatSend');
    const inputField = this.root.querySelector('#dtErChatInput');
    if (sendBtn && inputField) {
      sendBtn.addEventListener('click', () => {
        const text = inputField.value.trim();
        if (text) {
          this._handleChatSubmit(text);
          inputField.value = '';
        }
      });

      inputField.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          const text = inputField.value.trim();
          if (text) {
            this._handleChatSubmit(text);
            inputField.value = '';
          }
        }
      });
    }

    // Locate on Map Buttons
    const locateBtns = this.root.querySelectorAll('button[data-locate-lon]');
    locateBtns.forEach((b) => {
      b.addEventListener('click', () => {
        const lon = parseFloat(b.dataset.locateLon);
        const lat = parseFloat(b.dataset.locateLat);
        const name = b.dataset.locateName;
        this.focusFacilityOnMap(lon, lat, name);
      });
    });

    // View Evacuation Route on Map Button
    const flyEvacBtn = this.root.querySelector('#dtErFlyEvac');
    if (flyEvacBtn) {
      flyEvacBtn.addEventListener('click', () => {
        const primaryEvac = EVACUATION_ROUTES[0];
        if (primaryEvac && this.viewer?.camera) {
          const endLon = primaryEvac.coords[primaryEvac.coords.length - 2];
          const endLat = primaryEvac.coords[primaryEvac.coords.length - 1];
          this.viewer.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(endLon, endLat - 0.008, 1200),
            orientation: {
              heading: Cesium.Math.toRadians(0),
              pitch: Cesium.Math.toRadians(-40),
              roll: 0,
            },
            duration: 2.0,
          });
          this._showFeedbackMessage('Showing safe evacuation route toward Gorimedu Ridge (+28m MSL).');
        }
      });
    }
  }

  async _handleChatSubmit(userQuestion) {
    if (!userQuestion || !userQuestion.trim() || this.isChatLoading) return;
    const text = userQuestion.trim();

    // Append user message
    this.chatMessages.push({
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });

    this.isChatLoading = true;
    this._refreshChatView();

    try {
      const explicitContext = {
        location: this.currentLocation ? {
          name: this.currentLocation.localityName,
          lon: this.currentLocation.lon,
          lat: this.currentLocation.lat,
        } : null,
        disasterType: this.currentImpact ? this.currentImpact.scenario : 'flood',
        severity: this.currentImpact ? (this.currentImpact.severity || 2) : 2,
        nearbyFacilities: this.nearbyFacilities,
      };

      const result = await this.chatbot.processQuery(text, explicitContext);

      this.chatMessages.push({
        sender: 'assistant',
        text: result.answer,
        citations: result.citations || [],
        facilities: result.facilities || [],
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    } catch (err) {
      console.error('[EmergencyResponsePanel Chat Error]', err);
      this.chatMessages.push({
        sender: 'assistant',
        text: `⚠️ **Emergency Guidance Service Unavailable**\n\nCould not retrieve answers from the knowledge base at this moment.\n\n**For immediate life-safety help in Puducherry, dial:**\n• **108** for Free Ambulance\n• **101** for Fire & Rescue\n• **112** for All National Emergencies\n• **1077** for Puducherry Disaster Helpline`,
        citations: ['Puducherry State Disaster Management Framework'],
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    } finally {
      this.isChatLoading = false;
      this._refreshChatView();
    }
  }

  _refreshChatView() {
    if (!this.root) return;
    const historyEl = this.root.querySelector('#dtErChatHistory');
    if (historyEl) {
      historyEl.innerHTML = this._renderChatMessages();
      historyEl.scrollTop = historyEl.scrollHeight;

      // Re-bind locate buttons inside assistant answers
      const chatLocateBtns = historyEl.querySelectorAll('button[data-locate-lon]');
      chatLocateBtns.forEach((b) => {
        b.addEventListener('click', () => {
          const lon = parseFloat(b.dataset.locateLon);
          const lat = parseFloat(b.dataset.locateLat);
          const name = b.dataset.locateName;
          this.focusFacilityOnMap(lon, lat, name);
        });
      });
    }

    const input = this.root.querySelector('#dtErChatInput');
    const send = this.root.querySelector('#dtErChatSend');
    if (input) input.disabled = this.isChatLoading;
    if (send) {
      send.disabled = this.isChatLoading;
      send.innerHTML = this.isChatLoading ? '...' : '➤ Send';
    }
  }

  /**
   * Smoothly flies camera to any facility on the 3D map, centers it, and adds a distinct highlight marker.
   * Cleans up previous focus entity to avoid duplicates.
   *
   * @param {number} lon
   * @param {number} lat
   * @param {string} name
   */
  focusFacilityOnMap(lon, lat, name) {
    if (!this.viewer || !this.viewer.camera) return;

    // Validate coordinates
    const validLon = typeof lon === 'number' && !isNaN(lon) && isFinite(lon);
    const validLat = typeof lat === 'number' && !isNaN(lat) && isFinite(lat);

    if (!validLon || !validLat) {
      this._showFeedbackMessage(`Location not available for "${name || 'this facility'}".`, 'warning');
      return;
    }

    // Remove previous facility focus markers to avoid duplicates
    if (this.currentFocusEntity) {
      if (this.viewer && this.viewer.entities) {
        this.viewer.entities.remove(this.currentFocusEntity);
      }
      this.currentFocusEntity = null;
    }
    if (this.currentFocusHalo) {
      if (this.viewer && this.viewer.entities) {
        this.viewer.entities.remove(this.currentFocusHalo);
      }
      this.currentFocusHalo = null;
    }

    this.selectedFacilityName = name;

    // Smooth camera fly-to centering the selected facility with surrounding streets visible
    this.viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat - 0.0035, 650),
      orientation: {
        heading: Cesium.Math.toRadians(0),
        pitch: Cesium.Math.toRadians(-42),
        roll: 0,
      },
      duration: 1.5,
    });

    // Create high-visibility highlight marker and label
    if (this.viewer && this.viewer.entities) {
      this.currentFocusEntity = this.viewer.entities.add({
        name: `Focused Facility: ${name}`,
        position: Cesium.Cartesian3.fromDegrees(lon, lat, 20),
        point: {
          pixelSize: 18,
          color: Cesium.Color.fromCssColorString('#facc15'),
          outlineColor: Cesium.Color.fromCssColorString('#020617'),
          outlineWidth: 3.5,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `📍 ${name}\n[Selected Resource]`,
          font: 'bold 12px "IBM Plex Sans", system-ui, sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.fromCssColorString('#020617'),
          outlineWidth: 4,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -32),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 45000),
        },
      });

      this.currentFocusHalo = this.viewer.entities.add({
        name: `Focused Facility Halo: ${name}`,
        position: Cesium.Cartesian3.fromDegrees(lon, lat, 5),
        ellipse: {
          semiMinorAxis: 180,
          semiMajorAxis: 180,
          material: new Cesium.ColorMaterialProperty(Cesium.Color.fromCssColorString('#facc15').withAlpha(0.35)),
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString('#facc15'),
          outlineWidth: 2,
        },
      });
    }

    // Highlight the selected card in the DOM and update button text
    if (this.root && typeof this.root.querySelectorAll === 'function') {
      const cards = this.root.querySelectorAll('.dt-erpanel__facility-card');
      cards.forEach((c) => {
        const isMatch = c.getAttribute('data-facility-card-name') === name;
        if (isMatch) {
          c.classList.add('dt-erpanel__facility-card--selected');
        } else {
          c.classList.remove('dt-erpanel__facility-card--selected');
        }
      });

      const btns = this.root.querySelectorAll('button[data-locate-lon]');
      btns.forEach((b) => {
        const isMatch = b.dataset.locateName === name;
        if (isMatch) {
          b.classList.add('dt-erpanel__action-btn--located');
          b.innerHTML = '✓ Located on Map';
        } else {
          b.classList.remove('dt-erpanel__action-btn--located');
          b.innerHTML = '📍 Locate on Map';
        }
      });
    }

    this._showFeedbackMessage(`Centered map on: ${name}`);
  }

  _showFeedbackMessage(message, type = 'info') {
    if (!this.root || typeof this.root.querySelector !== 'function') return;
    const container = this.root.querySelector('#dtErToastContainer');
    if (!container) return;

    const borderColor = type === 'warning' ? '#ef4444' : '#facc15';
    const textColor = type === 'warning' ? '#fca5a5' : '#fef08a';

    container.innerHTML = `
      <div class="dt-erpanel__toast" style="border-color:${borderColor};color:${textColor};">
        <span>${escapeHtml(message)}</span>
        <button type="button" style="background:transparent;border:none;color:${textColor};cursor:pointer;font-weight:700;" onclick="this.parentElement.remove()">✕</button>
      </div>
    `;

    setTimeout(() => {
      if (container.firstElementChild) {
        container.firstElementChild.remove();
      }
    }, 5000);
  }

  close() {
    this.clearMapOverlays();
    if (this.root) {
      this.root.style.display = 'none';
    }
  }

  destroy() {
    this.close();
    if (this.root) {
      this.root.remove();
      this.root = null;
    }
  }
}
