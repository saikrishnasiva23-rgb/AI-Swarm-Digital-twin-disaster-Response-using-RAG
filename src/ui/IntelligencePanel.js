/**
 * Unified Command Centre Intelligence Panel for Puducherry Digital Twin.
 * Integrates:
 * Tab 1: Location & Distance-Ranked Nearby Emergency Resources (5 color categories)
 * Tab 2: AI Swarm Multi-Agent Deliberation (Coordinator + 4 Specialist Agents)
 * Tab 3: RAG Guidance Assistant (Llama-based grounded Q&A with official Indian citations)
 */
import { haversineDistanceM, formatDistance, compassBearing, compassDirection } from '../geo/distance.js';
import { getFacilityCategory, getFacilityColor, FACILITY_CATEGORIES } from '../config/facilityCategories.js';
import { PUDUCHERRY_PRESETS } from './UserLocation.js';
import { CoordinatorAgent } from '../swarm/CoordinatorAgent.js';
import { RAGAssistant } from '../rag/RAGAssistant.js';
import { UnifiedChatbotOrchestrator } from '../rag/UnifiedChatbotOrchestrator.js';

const STYLE_ID = 'dt-intelligence-panel-style';
const CSS = `
.dt-ipanel {
  position: fixed;
  right: 16px;
  top: 200px;
  bottom: 16px;
  width: 440px;
  z-index: 35;
  display: flex;
  flex-direction: column;
  background: rgba(8, 18, 36, 0.94);
  border: 1px solid rgba(34, 211, 238, 0.38);
  border-radius: 14px;
  backdrop-filter: blur(14px);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.7);
  color: #e2f2ff;
  font: 12px/1.4 'IBM Plex Sans', -apple-system, sans-serif;
  user-select: none;
  overflow: hidden;
  transition: transform 0.25s ease, height 0.25s ease;
}
.dt-ipanel--minimized {
  bottom: auto;
  height: 48px;
}
.dt-ipanel--minimized .dt-ipanel__body {
  display: none;
}
.dt-ipanel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: rgba(15, 33, 64, 0.88);
  border-bottom: 1px solid rgba(34, 211, 238, 0.25);
}
.dt-ipanel__brand {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dt-ipanel__brand-ico {
  font-size: 16px;
  color: #22d3ee;
}
.dt-ipanel__title {
  font: 700 12px/1 'Rajdhani', sans-serif;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #ffffff;
}
.dt-ipanel__subtitle {
  font-size: 9.5px;
  color: #94a3b8;
  letter-spacing: 0.04em;
}
.dt-ipanel__head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dt-ipanel__btn-icon {
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 15px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
  transition: all 0.15s;
}
.dt-ipanel__btn-icon:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.1);
}

/* Tabs */
.dt-ipanel__tabs {
  display: flex;
  background: rgba(10, 22, 44, 0.95);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  padding: 4px 6px;
  gap: 4px;
}
.dt-ipanel__tab {
  flex: 1;
  padding: 7px 6px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  transition: all 0.15s;
}
.dt-ipanel__tab:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.05);
}
.dt-ipanel__tab--active {
  background: rgba(34, 211, 238, 0.18);
  border-color: rgba(34, 211, 238, 0.4);
  color: #38bdf8;
}

/* Panel Body */
.dt-ipanel__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
}
.dt-ipanel__tab-page {
  display: none;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
}
.dt-ipanel__tab-page--active {
  display: flex;
}

/* Location Header Box */
.dt-ipanel__loc-box {
  padding: 8px 12px;
  background: rgba(12, 28, 54, 0.7);
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dt-ipanel__loc-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.dt-ipanel__loc-label {
  font-size: 10px;
  text-transform: uppercase;
  color: #38bdf8;
  letter-spacing: 0.08em;
  font-weight: 600;
}
.dt-ipanel__loc-coord {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 10px;
  color: #94a3b8;
}
.dt-ipanel__loc-selects {
  display: flex;
  gap: 6px;
}
.dt-ipanel__select {
  flex: 1;
  padding: 5px 8px;
  background: #0f1f38;
  border: 1px solid rgba(34, 211, 238, 0.3);
  border-radius: 6px;
  color: #e2f2ff;
  font-size: 11px;
  outline: none;
}
.dt-ipanel__action-btn {
  padding: 5px 10px;
  background: rgba(34, 211, 238, 0.18);
  border: 1px solid rgba(34, 211, 238, 0.45);
  border-radius: 6px;
  color: #38bdf8;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;
  transition: all 0.15s;
}
.dt-ipanel__action-btn:hover {
  background: rgba(34, 211, 238, 0.3);
  color: #fff;
}

/* Categories Filter Pills */
.dt-ipanel__pills {
  display: flex;
  gap: 4px;
  padding: 6px 12px;
  overflow-x: auto;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
}
.dt-ipanel__pill {
  padding: 3px 8px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: #94a3b8;
  font-size: 10px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.dt-ipanel__pill:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.08);
}
.dt-ipanel__pill--active {
  background: rgba(34, 211, 238, 0.2);
  border-color: #22d3ee;
  color: #22d3ee;
  font-weight: 600;
}

/* Resources List */
.dt-ipanel__cards {
  flex: 1;
  overflow-y: auto;
  padding: 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dt-card {
  padding: 8px 10px;
  background: rgba(14, 28, 54, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: all 0.15s;
}
.dt-card:hover {
  background: rgba(18, 38, 72, 0.85);
  border-color: rgba(34, 211, 238, 0.35);
}
.dt-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.dt-card__title {
  font-weight: 600;
  font-size: 11.5px;
  color: #ffffff;
  display: flex;
  align-items: center;
  gap: 6px;
}
.dt-card__badge {
  font-size: 10px;
  font-family: 'IBM Plex Mono', monospace;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(34, 211, 238, 0.15);
  color: #38bdf8;
}
.dt-card__sub {
  font-size: 10.5px;
  color: #94a3b8;
  display: flex;
  justify-content: space-between;
}
.dt-card__meta {
  font-size: 10px;
  color: #64748b;
}
.dt-card__actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.04);
}
.dt-card__contact {
  font-size: 10.5px;
  color: #34d399;
}
.dt-card__fly-btn {
  padding: 3px 8px;
  background: rgba(34, 211, 238, 0.15);
  border: 1px solid rgba(34, 211, 238, 0.35);
  border-radius: 4px;
  color: #38bdf8;
  font-size: 10px;
  cursor: pointer;
  transition: all 0.15s;
}
.dt-card__fly-btn:hover {
  background: #22d3ee;
  color: #081224;
}

/* Swarm Tab Styles */
.dt-swarm {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 10px 12px;
  gap: 10px;
}
.dt-swarm__agents {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 4px;
}
.dt-swarm__agent {
  padding: 6px 4px;
  background: rgba(14, 28, 54, 0.7);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  text-align: center;
  transition: all 0.2s;
}
.dt-swarm__agent--active {
  border-color: #22d3ee;
  background: rgba(34, 211, 238, 0.15);
  box-shadow: 0 0 10px rgba(34, 211, 238, 0.25);
}
.dt-swarm__agent-ico { font-size: 16px; margin-bottom: 2px; }
.dt-swarm__agent-name { font-size: 9px; font-weight: 600; color: #fff; }
.dt-swarm__agent-status { font-size: 8.5px; color: #94a3b8; margin-top: 2px; }

.dt-swarm__run-btn {
  width: 100%;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid rgba(168, 85, 247, 0.5);
  background: linear-gradient(135deg, rgba(147, 51, 234, 0.25), rgba(59, 130, 246, 0.25));
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: all 0.2s;
}
.dt-swarm__run-btn:hover {
  background: linear-gradient(135deg, rgba(147, 51, 234, 0.4), rgba(59, 130, 246, 0.4));
  box-shadow: 0 0 14px rgba(168, 85, 247, 0.4);
}

.dt-swarm__plan {
  background: rgba(11, 24, 48, 0.85);
  border: 1px solid rgba(34, 211, 238, 0.25);
  border-radius: 8px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dt-swarm__plan-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  padding-bottom: 6px;
}
.dt-swarm__plan-title { font-weight: 700; color: #38bdf8; font-size: 11.5px; }
.dt-swarm__plan-badge {
  font-size: 9.5px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
  font-weight: 700;
}
.dt-swarm__step {
  padding: 6px 8px;
  background: rgba(15, 33, 64, 0.6);
  border-left: 3px solid #38bdf8;
  border-radius: 0 6px 6px 0;
  font-size: 11px;
  color: #cbd5e1;
}

/* RAG Chat Tab Styles */
.dt-rag {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.dt-rag__chips {
  display: flex;
  gap: 5px;
  padding: 6px 10px;
  overflow-x: auto;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(10, 22, 44, 0.6);
}
.dt-rag__chip {
  padding: 4px 8px;
  border-radius: 10px;
  border: 1px solid rgba(34, 211, 238, 0.3);
  background: rgba(34, 211, 238, 0.08);
  color: #93c5fd;
  font-size: 10px;
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.15s;
}
.dt-rag__chip:hover {
  background: rgba(34, 211, 238, 0.2);
  color: #fff;
}
.dt-rag__msgs {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dt-rag__msg {
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 11px;
  line-height: 1.4;
  max-width: 90%;
}
.dt-rag__msg--user {
  align-self: flex-end;
  background: rgba(34, 211, 238, 0.2);
  border: 1px solid rgba(34, 211, 238, 0.4);
  color: #ffffff;
}
.dt-rag__msg--bot {
  align-self: flex-start;
  background: rgba(15, 33, 64, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: #e2f2ff;
}
.dt-rag__citation {
  margin-top: 6px;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 9.5px;
  color: #38bdf8;
}
.dt-rag__fly-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 3px 0 2px 0;
  padding: 3px 8px;
  background: rgba(34, 211, 238, 0.15);
  border: 1px solid rgba(34, 211, 238, 0.35);
  border-radius: 5px;
  color: #38bdf8;
  font-size: 10px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.dt-rag__fly-btn:hover {
  background: #22d3ee;
  color: #081224;
  box-shadow: 0 0 8px rgba(34, 211, 238, 0.4);
}
.dt-rag__input-bar {
  padding: 8px 10px;
  background: rgba(12, 28, 54, 0.95);
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  gap: 6px;
}
.dt-rag__input {
  flex: 1;
  padding: 6px 10px;
  background: rgba(8, 18, 36, 0.9);
  border: 1px solid rgba(34, 211, 238, 0.3);
  border-radius: 6px;
  color: #ffffff;
  font-size: 11px;
  outline: none;
}
.dt-rag__send-btn {
  padding: 6px 12px;
  background: #0284c7;
  border: none;
  border-radius: 6px;
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
}
.dt-rag__send-btn:hover { background: #0ea5e9; }
`;

function ensureStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

export class IntelligencePanel {
  /**
   * @param {object} options
   * @param {Array<object>} options.facilities
   * @param {object} options.userLocationManager
   * @param {object} options.facilityLayerApi
   * @param {object} options.nav
   * @param {HTMLElement} [options.parent=document.body]
   */
  constructor({
    facilities = [],
    userLocationManager = null,
    facilityLayerApi = null,
    nav = null,
    parent = typeof document !== 'undefined' ? document.body : null,
  }) {
    ensureStyle();
    this.facilities = facilities;
    this.userLocation = userLocationManager;
    this.facilityApi = facilityLayerApi;
    this.nav = nav;
    this.parent = parent;

    this.activeTab = 'nearby'; // 'nearby' | 'swarm' | 'rag'
    this.activeCategory = 'all';
    this.searchQuery = '';
    this.isMinimized = false;

    // AI Swarm & RAG instances
    this.coordinator = new CoordinatorAgent();
    this.rag = new RAGAssistant();
    this.orchestrator = new UnifiedChatbotOrchestrator({
      ragAssistant: this.rag,
      coordinator: this.coordinator,
      facilities: this.facilities,
      userLocationManager: this.userLocation,
      nav: this.nav,
    });

    this.swarmState = {
      status: 'IDLE',
      activeIncident: 'Mudaliarpet Flash Flood',
      result: null,
      isDeliberating: false,
    };

    this.chatMessages = [
      {
        sender: 'bot',
        text: 'Welcome to the Puducherry Disaster Response Command Centre. Ask questions about flood/cyclone/tsunami safety guidelines, find nearby emergency facilities (e.g. "nearest hospital in Mudalipet"), or request AI Swarm operational prioritization.',
        citations: ['Puducherry State Disaster Management Plan (SDMA)', 'OpenStreetMap Emergency Facilities'],
      },
    ];

    if (this.parent) {
      this.root = document.createElement('div');
      this.root.className = 'dt-ipanel';
      this.root.setAttribute('aria-label', 'Intelligence Command Centre');
      this._render();
      this.parent.appendChild(this.root);
    }

    // Subscribe to location updates
    if (this.userLocation && typeof this.userLocation.subscribe === 'function') {
      this.userLocation.subscribe((loc) => {
        this._updateLocationHeader(loc);
        if (this.activeTab === 'nearby') this._renderNearbyCards();
      });
    }
  }

  _render() {
    if (!this.root) return;
    this.root.innerHTML = `
      <div class="dt-ipanel__head">
        <div class="dt-ipanel__brand">
          <span class="dt-ipanel__brand-ico">🛡️</span>
          <div>
            <div class="dt-ipanel__title">Command Centre</div>
            <div class="dt-ipanel__subtitle">AI Swarm & Decision Support</div>
          </div>
        </div>
        <div class="dt-ipanel__head-actions">
          <button class="dt-ipanel__btn-icon dt-ipanel__minimize-btn" title="Minimize / Expand">▾</button>
        </div>
      </div>

      <div class="dt-ipanel__tabs">
        <button class="dt-ipanel__tab dt-ipanel__tab--active" data-tab="nearby">
          📍 Nearby (${this.facilities.length})
        </button>
        <button class="dt-ipanel__tab" data-tab="swarm">
          🤖 AI Swarm
        </button>
        <button class="dt-ipanel__tab" data-tab="rag">
          💬 Chatbot (RAG & Swarm)
        </button>
      </div>

      <div class="dt-ipanel__body">
        <!-- TAB 1: NEARBY RESOURCES -->
        <div class="dt-ipanel__tab-page dt-ipanel__tab-page--active" id="dtTabNearby">
          <div class="dt-ipanel__loc-box">
            <div class="dt-ipanel__loc-row">
              <span class="dt-ipanel__loc-label" id="dtLocName">Mudaliarpet Lowland</span>
              <span class="dt-ipanel__loc-coord" id="dtLocCoords">11.916°N, 79.815°E</span>
            </div>
            <div class="dt-ipanel__loc-selects">
              <select class="dt-ipanel__select" id="dtPresetSelect">
                ${PUDUCHERRY_PRESETS.map((p) => `<option value="${p.name}">${p.name}</option>`).join('')}
              </select>
              <button class="dt-ipanel__action-btn" id="dtGpsBtn" title="Use Device Geolocation">📡 GPS</button>
            </div>
          </div>

          <div class="dt-ipanel__pills">
            <div class="dt-ipanel__pill dt-ipanel__pill--active" data-cat="all">All (${this.facilities.length})</div>
            <div class="dt-ipanel__pill" data-cat="hospital">🔴 Hospitals</div>
            <div class="dt-ipanel__pill" data-cat="fire">🟠 Fire</div>
            <div class="dt-ipanel__pill" data-cat="shelter">🔵 Shelters</div>
            <div class="dt-ipanel__pill" data-cat="rescue">🟣 Rescue</div>
            <div class="dt-ipanel__pill" data-cat="medical">🟢 Medical</div>
          </div>

          <div class="dt-ipanel__cards" id="dtCardsList"></div>
        </div>

        <!-- TAB 2: AI SWARM -->
        <div class="dt-ipanel__tab-page" id="dtTabSwarm">
          <div class="dt-swarm">
            <div class="dt-swarm__agents">
              <div class="dt-swarm__agent" id="dtAgentCoord">
                <div class="dt-swarm__agent-ico">🛰️</div>
                <div class="dt-swarm__agent-name">Coord</div>
                <div class="dt-swarm__agent-status">READY</div>
              </div>
              <div class="dt-swarm__agent" id="dtAgentSit">
                <div class="dt-swarm__agent-ico">🚨</div>
                <div class="dt-swarm__agent-name">Situation</div>
                <div class="dt-swarm__agent-status">READY</div>
              </div>
              <div class="dt-swarm__agent" id="dtAgentRescue">
                <div class="dt-swarm__agent-ico">🚑</div>
                <div class="dt-swarm__agent-name">Rescue</div>
                <div class="dt-swarm__agent-status">READY</div>
              </div>
              <div class="dt-swarm__agent" id="dtAgentAlloc">
                <div class="dt-swarm__agent-ico">📦</div>
                <div class="dt-swarm__agent-name">Alloc</div>
                <div class="dt-swarm__agent-status">READY</div>
              </div>
              <div class="dt-swarm__agent" id="dtAgentRes">
                <div class="dt-swarm__agent-ico">🏥</div>
                <div class="dt-swarm__agent-name">Resource</div>
                <div class="dt-swarm__agent-status">READY</div>
              </div>
            </div>

            <div style="display:flex;gap:6px;align-items:center;">
              <select class="dt-ipanel__select" id="dtIncidentSelect">
                <option value="Mudaliarpet Flash Flood">Mudaliarpet Lowland Flash Flood (Severity 3)</option>
                <option value="Coastal Tsunami Alert">Coastal Tsunami Run-up Alert (Severity 4)</option>
                <option value="Severe Cyclone Landfall">Cyclone Cyclone Alert (Severity 3)</option>
                <option value="Urban Extreme Heatwave">Urban Extreme Heatwave (Severity 3)</option>
              </select>
            </div>

            <button class="dt-swarm__run-btn" id="dtRunSwarmBtn">
              ⚡ Run AI Swarm Deliberation
            </button>

            <div class="dt-swarm__plan" id="dtSwarmPlanBox">
              <div class="dt-swarm__plan-head">
                <span class="dt-swarm__plan-title">Operational Response Plan</span>
                <span class="dt-swarm__plan-badge" id="dtSwarmBadge">AWAITING TRIGGER</span>
              </div>
              <div id="dtSwarmPlanContent" style="display:flex;flex-direction:column;gap:6px;">
                <div style="color:#94a3b8;font-size:11px;font-style:italic;">
                  Click "Run AI Swarm Deliberation" to initiate multi-agent collaboration across Situation, Rescue, Allocation, and Resource Agents.
                </div>
              </div>
            </div>

            <div style="font-size:9.5px;color:#fde047;background:rgba(245,158,11,0.12);padding:6px 8px;border-radius:6px;border:1px solid rgba(245,158,11,0.3);">
              ⚠️ <b>Operational Disclaimer:</b> Decision-support synthesis for municipal commanders. Does not execute autonomous live dispatches.
            </div>
          </div>
        </div>

        <!-- TAB 3: RAG GUIDANCE -->
        <div class="dt-ipanel__tab-page" id="dtTabRag">
          <div class="dt-rag">
            <div class="dt-rag__chips">
              <div class="dt-rag__chip" data-q="What should residents do during flash floods in lowlands?">🌊 Flood Safety</div>
              <div class="dt-rag__chip" data-q="What are the official natural warning signs of a tsunami?">🌊 Tsunami Signs</div>
              <div class="dt-rag__chip" data-q="Explain IMD 4-stage cyclone alert system">🌀 Cyclone Stages</div>
              <div class="dt-rag__chip" data-q="First aid protocol for heat stroke and dehydration">☀️ Heat First Aid</div>
              <div class="dt-rag__chip" data-q="Emergency helpline numbers in Puducherry">📞 Helplines</div>
            </div>

            <div class="dt-rag__msgs" id="dtRagMsgs"></div>

            <form class="dt-rag__input-bar" id="dtRagForm">
              <input type="text" class="dt-rag__input" id="dtRagInput" placeholder="Ask disaster guidelines (NDMA, IMD, SDMA)…" />
              <button type="submit" class="dt-rag__send-btn">Send</button>
            </form>
          </div>
        </div>
      </div>
    `;

    this._bindEvents();
    this._renderNearbyCards();
    this._renderChat();
  }

  _bindEvents() {
    // Tabs navigation
    const tabs = this.root.querySelectorAll('.dt-ipanel__tab');
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.remove('dt-ipanel__tab--active'));
        tab.classList.add('dt-ipanel__tab--active');
        this.activeTab = tab.getAttribute('data-tab');

        this.root.querySelectorAll('.dt-ipanel__tab-page').forEach((p) => p.classList.remove('dt-ipanel__tab-page--active'));
        if (this.activeTab === 'nearby') {
          this.root.querySelector('#dtTabNearby').classList.add('dt-ipanel__tab-page--active');
          this._renderNearbyCards();
        } else if (this.activeTab === 'swarm') {
          this.root.querySelector('#dtTabSwarm').classList.add('dt-ipanel__tab-page--active');
        } else if (this.activeTab === 'rag') {
          this.root.querySelector('#dtTabRag').classList.add('dt-ipanel__tab-page--active');
        }
      });
    });

    // Minimize toggle
    const minBtn = this.root.querySelector('.dt-ipanel__minimize-btn');
    if (minBtn) {
      minBtn.addEventListener('click', () => {
        this.isMinimized = !this.isMinimized;
        this.root.classList.toggle('dt-ipanel__minimized', this.isMinimized);
        minBtn.textContent = this.isMinimized ? '▴' : '▾';
      });
    }

    // Category pills filter
    const pills = this.root.querySelectorAll('.dt-ipanel__pill');
    pills.forEach((p) => {
      p.addEventListener('click', () => {
        pills.forEach((x) => x.classList.remove('dt-ipanel__pill--active'));
        p.classList.add('dt-ipanel__pill--active');
        this.activeCategory = p.getAttribute('data-cat');
        this._renderNearbyCards();
      });
    });

    // Preset location select
    const presetSelect = this.root.querySelector('#dtPresetSelect');
    if (presetSelect && this.userLocation) {
      presetSelect.addEventListener('change', (e) => {
        const p = PUDUCHERRY_PRESETS.find((x) => x.name === e.target.value || x.id === e.target.value);
        if (p) this.userLocation.setLocation(p.lon, p.lat, p.name, 'PRESET');
      });
    }

    // GPS Geolocation button
    const gpsBtn = this.root.querySelector('#dtGpsBtn');
    if (gpsBtn && this.userLocation) {
      gpsBtn.addEventListener('click', () => {
        this.userLocation.requestDeviceLocation();
      });
    }

    // Swarm trigger button
    const swarmBtn = this.root.querySelector('#dtRunSwarmBtn');
    if (swarmBtn) {
      swarmBtn.addEventListener('click', () => {
        this._runSwarmDeliberation();
      });
    }

    // RAG quick chips
    const chips = this.root.querySelectorAll('.dt-rag__chip');
    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const q = chip.getAttribute('data-q');
        this._handleUserQuery(q);
      });
    });

    // RAG input form
    const form = this.root.querySelector('#dtRagForm');
    const input = this.root.querySelector('#dtRagInput');
    if (form && input) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = input.value.trim();
        if (q) {
          input.value = '';
          this._handleUserQuery(q);
        }
      });
    }
  }

  _updateLocationHeader(loc) {
    if (!this.root || !loc) return;
    const nameEl = this.root.querySelector('#dtLocName');
    const coordEl = this.root.querySelector('#dtLocCoords');
    if (nameEl) nameEl.textContent = loc.name || 'Selected Map Location';
    if (coordEl) coordEl.textContent = `${loc.lat.toFixed(4)}°N, ${loc.lon.toFixed(4)}°E`;
  }

  _renderNearbyCards() {
    if (!this.root) return;
    const container = this.root.querySelector('#dtCardsList');
    if (!container) return;

    const loc = this.userLocation ? this.userLocation.currentLocation : { lon: 79.815, lat: 11.916 };

    // Compute real Haversine distance and sort
    const ranked = this.facilities
      .map((f) => {
        const cat = getFacilityCategory(f);
        const distM = haversineDistanceM(loc.lon, loc.lat, f.longitude, f.latitude);
        const bearing = compassBearing(loc.lon, loc.lat, f.longitude, f.latitude);
        const dir = compassDirection(bearing);
        return { ...f, category: cat, distM, bearing, dir };
      })
      .filter((f) => {
        if (this.activeCategory !== 'all' && f.category !== this.activeCategory) return false;
        if (this.searchQuery) {
          const match = (f.name || '').toLowerCase().includes(this.searchQuery.toLowerCase())
            || (f.address || '').toLowerCase().includes(this.searchQuery.toLowerCase());
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => a.distM - b.distM);

    if (ranked.length === 0) {
      container.innerHTML = `<div style="padding:16px;text-align:center;color:#64748b;font-size:11px;">No matching facilities found.</div>`;
      return;
    }

    container.innerHTML = ranked.slice(0, 30).map((f) => {
      const catConfig = getFacilityCategory(f.category) || getFacilityCategory('hospital') || { color: '#ef4444', label: 'Hospital' };
      const color = catConfig.color;
      const phone = f.phone || (f.category === 'hospital' ? '108 (Emergency)' : f.category === 'fire' ? '101 (Fire Control)' : '0413-2253407');

      return `
        <div class="dt-card">
          <div class="dt-card__head">
            <span class="dt-card__title">
              <span style="color:${color};font-size:12px;">●</span>
              <span>${f.name || 'Emergency Facility'}</span>
            </span>
            <span class="dt-card__badge">${formatDistance(f.distM)} ${f.dir}</span>
          </div>
          <div class="dt-card__sub">
            <span style="color:${color};font-weight:600;font-size:10px;">${catConfig.label}</span>
            <span class="dt-card__meta">${f.latitude.toFixed(3)}°N, ${f.longitude.toFixed(3)}°E</span>
          </div>
          ${f.address ? `<div style="font-size:10px;color:#94a3b8;line-height:1.2;">${f.address}</div>` : ''}
          <div class="dt-card__actions">
            <span class="dt-card__contact">📞 ${phone}</span>
            <button class="dt-card__fly-btn" data-lon="${f.longitude}" data-lat="${f.latitude}">🎯 Fly To</button>
          </div>
        </div>
      `;
    }).join('');

    // Attach Fly To handlers
    container.querySelectorAll('.dt-card__fly-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lon = parseFloat(btn.getAttribute('data-lon'));
        const lat = parseFloat(btn.getAttribute('data-lat'));
        if (this.nav && this.nav.flyTo) {
          this.nav.flyTo([lon, lat], { height: 800, duration: 1.5, pitch: -45 });
        }
      });
    });
  }

  // AI Swarm Multi-Agent Deliberation
  async _runSwarmDeliberation() {
    if (this.swarmState.isDeliberating) return;
    this.swarmState.isDeliberating = true;

    const select = this.root.querySelector('#dtIncidentSelect');
    const incidentName = select ? select.value : 'Mudaliarpet Flash Flood';
    const loc = this.userLocation ? this.userLocation.currentLocation : { lon: 79.815, lat: 11.916 };

    const agents = ['dtAgentSit', 'dtAgentRescue', 'dtAgentAlloc', 'dtAgentRes', 'dtAgentCoord'];
    const badge = this.root.querySelector('#dtSwarmBadge');
    const planBox = this.root.querySelector('#dtSwarmPlanContent');

    if (badge) {
      badge.textContent = 'DELIBERATING…';
      badge.style.background = 'rgba(234, 179, 8, 0.2)';
      badge.style.color = '#fde047';
    }

    // Step 1: Sequential agent activation animation
    for (let i = 0; i < agents.length; i++) {
      const el = this.root.querySelector(`#${agents[i]}`);
      if (el) {
        el.classList.add('dt-swarm__agent--active');
        const st = el.querySelector('.dt-swarm__agent-status');
        if (st) st.textContent = 'THINKING';
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    const locName = (loc && loc.name) ? loc.name : 'Mudaliarpet';
    const disType = incidentName.toLowerCase().includes('flood') ? 'flood'
      : incidentName.toLowerCase().includes('tsunami') ? 'tsunami'
      : incidentName.toLowerCase().includes('cyclone') ? 'cyclone' : 'heatwave';

    const incidentContext = {
      disasterType: disType,
      locationName: locName,
      coordinates: `${loc.lat.toFixed(4)}°N, ${loc.lon.toFixed(4)}°E`,
      severity: 3,
      populationAffected: 1800,
      accessibility: 'LIMITED',
      peopleTrapped: disType === 'flood' ? 6 : disType === 'tsunami' ? 10 : 2,
      injured: 3,
      nearbyFacilities: this.facilities.slice(0, 25),
    };

    const plan = await this.coordinator.deliberate(incidentContext);

    // Step 3: Display results with real execution statuses
    const agentMap = {
      dtAgentSit: plan.specialistOutputs.situationAssessment,
      dtAgentRescue: plan.specialistOutputs.rescue,
      dtAgentAlloc: plan.specialistOutputs.allocation,
      dtAgentRes: plan.specialistOutputs.resources,
      dtAgentCoord: plan,
    };

    Object.entries(agentMap).forEach(([id, result]) => {
      const el = this.root.querySelector(`#${id}`);
      if (el) {
        el.classList.remove('dt-swarm__agent--active');
        const st = el.querySelector('.dt-swarm__agent-status');
        if (st) {
          if (!result) {
            st.textContent = 'FAILED';
            st.style.color = '#ef4444';
          } else {
            st.textContent = 'COMPLETED';
            st.style.color = '#34d399';
          }
        }
      }
    });

    const isAllOk = !plan.agentErrors || plan.agentErrors.length === 0;
    if (badge) {
      badge.textContent = isAllOk ? 'CONSENSUS (5/5 AGENTS)' : `PARTIAL (${5 - plan.agentErrors.length}/5)`;
      badge.style.background = isAllOk ? 'rgba(34, 197, 94, 0.2)' : 'rgba(234, 179, 8, 0.2)';
      badge.style.color = isAllOk ? '#4ade80' : '#fde047';
    }

    if (planBox) {
      const s = plan.incidentSummary;
      const actions = (plan.coordinatedOperationalActionPlan || []).map((step) => `
        <div class="dt-swarm__step">
          <div style="font-weight:700;color:#38bdf8;font-size:10.5px;margin-bottom:2px;">${step.priority}</div>
          <div>${step.action}</div>
          ${step.assignedUnits ? `<div style="font-size:9.5px;color:#94a3b8;margin-top:2px;">Assigned: ${step.assignedUnits.join(', ')}</div>` : ''}
        </div>
      `).join('');

      const conflicts = (plan.resolvedConflicts || []).map((c) => `
        <div style="background:rgba(234,179,8,0.12);border-left:3px solid #eab308;padding:4px 6px;border-radius:0 4px 4px 0;font-size:10px;">
          <b>Conflict Resolved:</b> ${c.finding} → <i>${c.resolution}</i>
        </div>
      `).join('');

      planBox.innerHTML = `
        <div style="font-weight:700;color:#fff;font-size:11.5px;display:flex;justify-content:space-between;">
          <span>📍 ${s.incidentLocation} (${s.disasterScenario.toUpperCase()})</span>
          <span style="color:#f87171;">${s.hazardSeverity}</span>
        </div>
        <div style="font-size:10px;color:#94a3b8;">Risk Level: <b style="color:#facc15;">${s.overallRiskLevel}</b> · Score: ${s.compositeRiskScore}</div>
        <div style="display:flex;flex-direction:column;gap:5px;margin-top:4px;">
          ${actions}
        </div>
        ${conflicts ? `<div style="display:flex;flex-direction:column;gap:3px;margin-top:4px;">${conflicts}</div>` : ''}
      `;
    }

    this.swarmState.isDeliberating = false;
  }

  // Unified Chatbot Logic (RAG + AI Swarm + Location Facility Discovery)
  async _handleUserQuery(query) {
    if (!query || !query.trim() || this._isQueryProcessing) return;
    this._isQueryProcessing = true;
    const cleanQuery = query.trim();
    this.chatMessages.push({ sender: 'user', text: cleanQuery });
    this._renderChat();

    // Disable input and send button during processing
    const inputEl = this.root ? this.root.querySelector('#dtRagInput') : null;
    const sendBtn = this.root ? this.root.querySelector('.dt-rag__send-btn') : null;
    if (inputEl) inputEl.disabled = true;
    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.textContent = 'Analyzing…';
    }

    // Temporary processing indicator
    const thinkingId = 'thinking_' + Date.now();
    this.chatMessages.push({
      id: thinkingId,
      sender: 'bot',
      text: '⚡ Analyzing query across official guidelines, AI Swarm agents, and geographic facilities…',
      isThinking: true,
    });
    this._renderChat();

    try {
      const response = await this.orchestrator.processQuery(cleanQuery);
      // Remove thinking indicator
      this.chatMessages = this.chatMessages.filter((m) => m.id !== thinkingId);

      this.chatMessages.push({
        sender: 'bot',
        text: response.answer,
        citations: response.citations,
        facilities: response.facilities || [],
      });

      // Update location pin on map if location was matched or changed
      if (response.location && this.userLocation) {
        this.userLocation.setLocation(response.location.lon, response.location.lat, response.location.name, 'CHAT_RESOLVED');
      }
    } catch (err) {
      console.error('[Chatbot Error]', err);
      this.chatMessages = this.chatMessages.filter((m) => m.id !== thinkingId);
      this.chatMessages.push({
        sender: 'bot',
        text: `⚠️ **Processing Error:** Unable to complete analysis (${err.message}). For emergency assistance, please contact the **Puducherry State Emergency Operations Centre at 1077 / 112**.`,
        citations: ['Puducherry State Emergency Operations Centre (1077)'],
      });
    } finally {
      this._isQueryProcessing = false;
      if (inputEl) {
        inputEl.disabled = false;
        inputEl.focus();
      }
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.textContent = 'Send';
      }
      this._renderChat();
    }
  }

  _formatChatText(text) {
    if (!text) return '';
    // Escape HTML first
    let html = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // Restore safe button tags for fly-to
    html = html.replace(/&lt;button class="dt-rag__fly-btn" data-lat="([^"]+)" data-lon="([^"]+)" data-name="([^"]+)"&gt;([\s\S]*?)&lt;\/button&gt;/g,
      '<button type="button" class="dt-rag__fly-btn" data-lat="$1" data-lon="$2" data-name="$3">$4</button>');

    // Format headers (### Header)
    html = html.replace(/^### (.*$)/gim, '<div style="font-weight:700;color:#22d3ee;font-size:11px;margin:8px 0 4px 0;letter-spacing:0.04em;">$1</div>');
    // Format bold (**bold**)
    html = html.replace(/\*\*(.*?)\*\*/g, '<b style="color:#ffffff;">$1</b>');
    // Format italic (*italic*)
    html = html.replace(/\*(.*?)\*/g, '<i style="color:#cbd5e1;">$1</i>');
    // Format horizontal rule (---)
    html = html.replace(/^---$/gim, '<hr style="border:none;border-top:1px solid rgba(255,255,255,0.12);margin:8px 0;">');
    // Format line breaks
    html = html.replace(/\n/g, '<br>');

    return html;
  }

  _renderChat() {
    if (!this.root) return;
    const msgContainer = this.root.querySelector('#dtRagMsgs');
    if (!msgContainer) return;

    msgContainer.innerHTML = this.chatMessages.map((m) => {
      const isUser = m.sender === 'user';
      return `
        <div class="dt-rag__msg ${isUser ? 'dt-rag__msg--user' : 'dt-rag__msg--bot'}" ${m.isThinking ? 'style="opacity:0.75;font-style:italic;"' : ''}>
          <div>${isUser ? m.text : this._formatChatText(m.text)}</div>
          ${m.citations && m.citations.length ? `
            <div class="dt-rag__citation">
              <b>Source:</b> ${m.citations.join(' · ')}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    // Attach click listeners to any facility fly-to buttons
    const flyButtons = msgContainer.querySelectorAll('.dt-rag__fly-btn');
    flyButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const lat = parseFloat(btn.dataset.lat);
        const lon = parseFloat(btn.dataset.lon);
        const name = btn.dataset.name;
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          this.focusLocation(lon, lat, name);
          if (this.nav) {
            this.nav.flyToView({ lon, lat, range: 1400, headingDeg: 0, pitchDeg: -45 }, { duration: 1.5 });
          }
        }
      });
    });

    msgContainer.scrollTop = msgContainer.scrollHeight;
  }

  focusLocation(lon, lat, name) {
    if (this.userLocation) {
      this.userLocation.setLocation(lon, lat, name, 'SELECTION');
    }
    // Switch to nearby tab and expand panel if minimized
    if (this.isMinimized) {
      this.isMinimized = false;
      this.root.classList.remove('dt-ipanel__minimized');
      const minBtn = this.root.querySelector('.dt-ipanel__minimize-btn');
      if (minBtn) minBtn.textContent = '▾';
    }
    const tabNearby = this.root.querySelector('.dt-ipanel__tab[data-tab="nearby"]');
    if (tabNearby) tabNearby.click();
  }
}
