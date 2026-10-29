/**
 * Interactive Disaster Scenario & Simulation Control Panel.
 * Dark Cinematic Emergency Command Center Theme:
 * - 5 Scenarios: Flood, Tsunami, Cyclone, Earthquake, and Heatwave
 * - Dedicated Cinematic Camera transitions with "🎥 Cinematic Cam" return button
 * - Ground Motion Camera Shake toggle and Duration selector for Earthquake
 * - Flood Water Level Scenario selector and progressive rising water telemetry
 * - Autonomous AI Rescue Deployment tracking (NDRF Boat, ALS Ambulance, Fire Tender, SDRF Carrier)
 * - Configurable flood origin, rain intensity, wave progression, and simulation speed multipliers
 * - Dynamic 4-Tier Risk Zone Legend (Critical, High, Moderate, Low)
 * - Play / Pause / Resume / Stop / Reset controls with smooth camera restoration
 * - Bottom Emergency Broadcast Ticker with live alerts and SDMA toll-free hotline (1077 / 112)
 */
import * as Cesium from 'cesium';
import { SCENARIO_TYPES } from '../simulation/DisasterSimulation.js';

const STYLE_ID = 'dt-disaster-panel-style';
const CSS = `
.dt-dpanel {
  position: fixed;
  left: 14px;
  bottom: 44px;
  width: 335px;
  max-height: 84vh;
  z-index: 30;
  display: flex;
  flex-direction: column;
  background: rgba(6, 16, 36, 0.94);
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 12px;
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.7), inset 0 0 0 1px rgba(255, 255, 255, 0.05);
  color: #e2f2ff;
  font: 12px/1.4 'IBM Plex Sans', -apple-system, sans-serif;
  user-select: none;
  overflow: hidden;
  transition: transform 0.25s ease, max-height 0.25s ease;
}
.dt-dpanel--minimized .dt-dpanel__body {
  display: none;
}
.dt-dpanel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  background: rgba(10, 24, 52, 0.85);
  border-bottom: 1px solid rgba(56, 189, 248, 0.22);
}
.dt-dpanel__title {
  font: 700 11.5px/1 'Rajdhani', sans-serif;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #38bdf8;
  display: flex;
  align-items: center;
  gap: 6px;
}
.dt-dpanel__toggle {
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 16px;
  cursor: pointer;
  padding: 0 4px;
}
.dt-dpanel__toggle:hover { color: #fff; }
.dt-dpanel__body {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  max-height: calc(84vh - 42px);
}
.dt-dpanel__scenarios {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
}
.dt-dpanel__btn {
  padding: 6px 4px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  color: #cbd5e1;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition: all 0.15s;
  white-space: nowrap;
}
.dt-dpanel__btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}
.dt-dpanel__btn--active {
  background: rgba(56, 189, 248, 0.22);
  border-color: #38bdf8;
  color: #38bdf8;
  box-shadow: 0 0 10px rgba(56, 189, 248, 0.3);
}
.dt-dpanel__field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dt-dpanel__label {
  font-size: 10px;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  display: flex;
  justify-content: space-between;
}
.dt-dpanel__select {
  width: 100%;
  padding: 5px 8px;
  background: #0b1a30;
  border: 1px solid rgba(56, 189, 248, 0.3);
  border-radius: 6px;
  color: #e2f2ff;
  font-size: 11px;
  outline: none;
}
.dt-dpanel__slider-box {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dt-dpanel__slider {
  flex: 1;
  accent-color: #38bdf8;
  cursor: pointer;
}
.dt-dpanel__slider-val {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 10.5px;
  font-weight: 700;
  color: #38bdf8;
  width: 70px;
  text-align: right;
}
.dt-dpanel__speeds {
  display: flex;
  gap: 4px;
}
.dt-dpanel__speed-btn {
  flex: 1;
  padding: 3px 6px;
  font-size: 10px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #94a3b8;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.15s;
}
.dt-dpanel__speed-btn--active {
  background: rgba(56, 189, 248, 0.25);
  border-color: #38bdf8;
  color: #38bdf8;
}
.dt-dpanel__playback {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px;
}
.dt-dpanel__play-btn {
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid rgba(56, 189, 248, 0.4);
  background: rgba(56, 189, 248, 0.16);
  color: #38bdf8;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
.dt-dpanel__play-btn:hover {
  background: rgba(56, 189, 248, 0.32);
  color: #fff;
}
.dt-dpanel__generate-btn {
  border-color: rgba(244, 114, 182, 0.6);
  background: rgba(244, 114, 182, 0.22);
  color: #f472b6;
  font-weight: 700;
}
.dt-dpanel__generate-btn:hover {
  background: rgba(244, 114, 182, 0.4);
  color: #ffffff;
  box-shadow: 0 0 10px rgba(244, 114, 182, 0.4);
}
.dt-dpanel__cam-btn {
  border-color: rgba(56, 189, 248, 0.55);
  background: rgba(56, 189, 248, 0.22);
  color: #7dd3fc;
  font-weight: 700;
  grid-column: 1 / -1;
}
.dt-dpanel__cam-btn:hover {
  background: rgba(56, 189, 248, 0.38);
  color: #ffffff;
}
.dt-dpanel__reset-btn {
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  background: rgba(255, 255, 255, 0.06);
  color: #94a3b8;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition: all 0.15s;
}
.dt-dpanel__reset-btn:hover { color: #fff; background: rgba(255, 255, 255, 0.14); }
.dt-dpanel__rescue-status {
  padding: 6px 8px;
  background: rgba(8, 20, 42, 0.75);
  border: 1px solid rgba(56, 189, 248, 0.25);
  border-radius: 6px;
  font-family: 'IBM Plex Sans', sans-serif;
}
.dt-dpanel__readout {
  padding: 7px 9px;
  background: rgba(11, 24, 48, 0.75);
  border-radius: 6px;
  border: 1px solid rgba(56, 189, 248, 0.18);
  font-family: 'IBM Plex Mono', monospace;
  font-size: 10px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px 6px;
}
.dt-dpanel__readout-k { color: #94a3b8; }
.dt-dpanel__readout-v { color: #38bdf8; text-align: right; font-weight: 700; }
.dt-dpanel__legend {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 6px 8px;
  background: rgba(10, 22, 44, 0.6);
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.dt-dpanel__legend-title {
  font-size: 9.5px;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin-bottom: 2px;
}
.dt-dpanel__picker {
  padding: 8px 10px;
  background: rgba(15, 23, 42, 0.94);
  border: 1px solid rgba(245, 158, 11, 0.5);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
}
.dt-dpanel__picker-msg {
  font-weight: 700;
  color: #fbbf24;
  font-size: 11px;
  line-height: 1.3;
}
.dt-dpanel__picker-sub {
  font-size: 10px;
  color: #cbd5e1;
}
.dt-dpanel__picker-coords {
  font-family: 'IBM Plex Mono', monospace;
  font-size: 10px;
  color: #38bdf8;
  background: rgba(0, 0, 0, 0.45);
  padding: 4px 6px;
  border-radius: 4px;
  border-left: 3px solid #38bdf8;
}
.dt-dpanel__picker-btn {
  padding: 4px 8px;
  font-size: 10px;
  font-weight: 600;
  background: rgba(239, 68, 68, 0.18);
  border: 1px solid rgba(239, 68, 68, 0.4);
  color: #fca5a5;
  border-radius: 4px;
  cursor: pointer;
  align-self: flex-start;
}
.dt-dpanel__picker-btn:hover {
  background: rgba(239, 68, 68, 0.35);
  color: #fff;
}
.dt-dpanel__legend-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
}
.dt-dpanel__legend-item {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 9.5px;
  color: #cbd5e1;
}
.dt-dpanel__legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  flex-shrink: 0;
}
.dt-dpanel__toggles {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.dt-dpanel__toggle-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 10.5px;
  color: #cbd5e1;
  cursor: pointer;
}
.dt-dpanel__toggle-row input { accent-color: #38bdf8; cursor: pointer; }
.dt-dpanel__disclaimer {
  padding: 5px 7px;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.35);
  border-radius: 5px;
  color: #fde047;
  font-size: 9px;
  line-height: 1.3;
}

/* Bottom Cinematic Emergency Broadcast Ticker */
.dt-ticker {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  height: 32px;
  z-index: 28;
  background: rgba(4, 12, 28, 0.94);
  border-top: 1px solid rgba(56, 189, 248, 0.3);
  display: flex;
  align-items: center;
  overflow: hidden;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  font: 11px/1 'IBM Plex Sans', sans-serif;
  color: #e2f2ff;
  user-select: none;
}
.dt-ticker__badge {
  background: #dc2626;
  color: #ffffff;
  font-weight: 700;
  font-size: 9.5px;
  letter-spacing: 0.1em;
  padding: 0 10px;
  height: 100%;
  display: flex;
  align-items: center;
  gap: 5px;
  text-transform: uppercase;
  flex-shrink: 0;
  z-index: 2;
  box-shadow: 2px 0 10px rgba(0,0,0,0.4);
}
.dt-ticker__track {
  display: flex;
  white-space: nowrap;
  animation: dtTickerScroll 36s linear infinite;
  padding-left: 20px;
}
.dt-ticker__track:hover {
  animation-play-state: paused;
}
@keyframes dtTickerScroll {
  0% { transform: translateX(0); }
  100% { transform: translateX(-50%); }
}
.dt-ticker__item {
  display: inline-flex;
  align-items: center;
  margin-right: 40px;
  color: #e2f2ff;
}
.dt-ticker__item b {
  color: #38bdf8;
  margin-right: 4px;
}
.dt-ticker__item--warn b {
  color: #f87171;
}
`;

function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

export class DisasterPanel {
  /**
   * @param {object} options
   * @param {import('../simulation/DisasterSimulation.js').DisasterSimulation} options.simulation
   * @param {import('../layers/facilities/FacilityLayer.js').FacilityLayer} [options.facilityLayer]
   * @param {HTMLElement} [options.parent=document.body]
   */
  constructor({ simulation, facilityLayer = null, parent = typeof document !== 'undefined' ? document.body : null }) {
    ensureStyle();
    this.simulation = simulation;
    this.facilityLayer = facilityLayer;
    this.parent = parent;
    this.pickingMode = null;
    this.pickerHandler = null;

    if (this.parent) {
      this.root = document.createElement('div');
      this.root.className = 'dt-dpanel';
      this.root.setAttribute('aria-label', 'Disaster Simulation Controls');
      this._render();
      this.parent.appendChild(this.root);

      this._mountTicker();
    }

    // Subscribe to simulation state updates
    if (this.simulation) {
      this.simulation.onStateChange = () => this._updateReadouts();
    }
  }

  _mountTicker() {
    if (!this.parent || document.getElementById('dtEmergencyTicker')) return;

    this.ticker = document.createElement('div');
    this.ticker.id = 'dtEmergencyTicker';
    this.ticker.className = 'dt-ticker';
    this.ticker.innerHTML = `
      <div class="dt-ticker__badge">
        <span>🚨 EMERGENCY ALERT</span>
      </div>
      <div class="dt-ticker__track">
        <span class="dt-ticker__item dt-ticker__item--warn">
          <b>⚠️ FLOOD WARNING:</b> Advancing coastal surge & Grand Canal runoff active in Mudaliarpet basin.
        </span>
        <span class="dt-ticker__item">
          <b>🛡️ EVACUATION CORRIDORS:</b> Safe route active to Gorimedu High Ground (+28m) via JN Street.
        </span>
        <span class="dt-ticker__item">
          <b>🏥 MEDICAL DIRECTIVE:</b> Indira Gandhi Govt General Hospital on 24/7 casualty standby (Dial 108).
        </span>
        <span class="dt-ticker__item">
          <b>📞 EMERGENCY OPERATIONS:</b> Puducherry SDMA Toll-Free Hotline: <b>1077 / 112</b>.
        </span>
        <span class="dt-ticker__item">
          <b>🤖 AI SWARM STATUS:</b> Multi-agent tactical consensus reached (Situation, Rescue, Allocation, Resources).
        </span>
        <span class="dt-ticker__item dt-ticker__item--warn">
          <b>⚠️ FLOOD WARNING:</b> Advancing coastal surge & Grand Canal runoff active in Mudaliarpet basin.
        </span>
        <span class="dt-ticker__item">
          <b>🛡️ EVACUATION CORRIDORS:</b> Safe route active to Gorimedu High Ground (+28m) via JN Street.
        </span>
        <span class="dt-ticker__item">
          <b>🏥 MEDICAL DIRECTIVE:</b> Indira Gandhi Govt General Hospital on 24/7 casualty standby (Dial 108).
        </span>
        <span class="dt-ticker__item">
          <b>📞 EMERGENCY OPERATIONS:</b> Puducherry SDMA Toll-Free Hotline: <b>1077 / 112</b>.
        </span>
      </div>
    `;
    this.parent.appendChild(this.ticker);
  }

  _render() {
    this.root.innerHTML = `
      <div class="dt-dpanel__head">
        <div class="dt-dpanel__title">
          <span>⚡ Disaster Simulations</span>
        </div>
        <button class="dt-dpanel__toggle" title="Collapse / Expand">▾</button>
      </div>
      <div class="dt-dpanel__body">
        <div class="dt-dpanel__scenarios">
          <button class="dt-dpanel__btn dt-dpanel__btn--active" data-scenario="${SCENARIO_TYPES.FLOOD}">
            🌊 Flood
          </button>
          <button class="dt-dpanel__btn" data-scenario="${SCENARIO_TYPES.TSUNAMI}">
            🌊 Tsunami
          </button>
          <button class="dt-dpanel__btn" data-scenario="${SCENARIO_TYPES.CYCLONE}">
            🌀 Cyclone
          </button>
          <button class="dt-dpanel__btn" data-scenario="${SCENARIO_TYPES.EARTHQUAKE}">
            ⚡ Earthquake
          </button>
          <button class="dt-dpanel__btn" data-scenario="${SCENARIO_TYPES.HEATWAVE}">
            ☀️ Heatwave
          </button>
        </div>

        <!-- Location Picker Interactive Prompt Banner -->
        <div class="dt-dpanel__picker" id="dtPickerBox" style="display:none;">
          <div class="dt-dpanel__picker-msg" id="dtPickerMsg">📍 Click map to select location</div>
          <div class="dt-dpanel__picker-sub" id="dtPickerSub">Click anywhere on the 3D map to center this disaster.</div>
          <div class="dt-dpanel__picker-coords" id="dtPickerCoords" style="display:none;"></div>
          <div style="display:flex;gap:4px;margin-top:2px;">
            <button type="button" class="dt-dpanel__picker-btn" id="dtPickerRepositionBtn" style="display:none;background:rgba(56,189,248,0.18);border-color:rgba(56,189,248,0.4);color:#7dd3fc;">📍 Pick Again</button>
            <button type="button" class="dt-dpanel__picker-btn" id="dtPickerCancelBtn">✕ Cancel</button>
          </div>
        </div>

        <!-- Geographic Sector -->
        <div class="dt-dpanel__field">
          <div class="dt-dpanel__label">Affected Sector:</div>
          <select id="dtAreaSelect" class="dt-dpanel__select">
            <option value="mudaliarpet">Mudaliarpet Lowlands & Velrampet Basin</option>
            <option value="coastal">Promenade / Coastal White Town Sector</option>
            <option value="rural">Sankaraparani River Plain / Ariyur</option>
            <option value="all">Entire Puducherry Municipal Area</option>
          </select>
        </div>

        <!-- Flood Specific Origin Selection -->
        <div class="dt-dpanel__field" id="dtFloodOriginField">
          <div class="dt-dpanel__label">Inundation Origin & Wave Source:</div>
          <select id="dtFloodOriginSelect" class="dt-dpanel__select">
            <option value="coastal_surge">Coastal Surge: Goubert Ave / Promenade</option>
            <option value="urban_canal">Canal Breach: Grand Canal & Odiansalai</option>
            <option value="mudaliarpet_basin">Lowland Basin: Mudaliarpet Depression</option>
            <option value="river_valley">River Catchment: Sankaraparani Runoff</option>
          </select>
        </div>

        <!-- Flood Water Level Scenario Selection -->
        <div class="dt-dpanel__field" id="dtFloodScenarioField">
          <div class="dt-dpanel__label">Water Level Scenario:</div>
          <select id="dtFloodScenarioSelect" class="dt-dpanel__select">
            <option value="moderate">Moderate Monsoon Runoff (2.2m Surge)</option>
            <option value="high" selected>High Spring Tide + Runoff (3.4m Surge)</option>
            <option value="critical">Extreme Cyclonic Sea Inundation (4.8m Surge)</option>
          </select>
        </div>

        <!-- Rain Intensity Slider -->
        <div class="dt-dpanel__field" id="dtRainField">
          <div class="dt-dpanel__label">
            <span>Storm Rain Intensity:</span>
            <span id="dtRainValue" class="dt-dpanel__slider-val">75%</span>
          </div>
          <div class="dt-dpanel__slider-box">
            <input type="range" id="dtRainSlider" class="dt-dpanel__slider" min="0" max="100" step="5" value="75">
          </div>
        </div>

        <!-- Wave Progression Slider -->
        <div class="dt-dpanel__field" id="dtProgressionField">
          <div class="dt-dpanel__label">
            <span>Wave Progression:</span>
            <span id="dtProgressionValue" class="dt-dpanel__slider-val">25%</span>
          </div>
          <div class="dt-dpanel__slider-box">
            <input type="range" id="dtProgressionSlider" class="dt-dpanel__slider" min="5" max="100" step="1" value="25">
          </div>
        </div>

        <!-- Earthquake Shake Controls -->
        <div class="dt-dpanel__field" id="dtShakeField" style="display:none;">
          <div class="dt-dpanel__label">Ground Motion Camera Shake:</div>
          <div style="display:flex;gap:4px;">
            <button type="button" id="dtShakeOn" class="dt-dpanel__speed-btn dt-dpanel__speed-btn--active" style="flex:1;">Shake: ON</button>
            <button type="button" id="dtShakeOff" class="dt-dpanel__speed-btn" style="flex:1;">Shake: OFF</button>
          </div>
        </div>

        <!-- Earthquake Duration Controls -->
        <div class="dt-dpanel__field" id="dtEarthquakeDurationField" style="display:none;">
          <div class="dt-dpanel__label">Seismic Duration:</div>
          <select id="dtEarthquakeDuration" class="dt-dpanel__select">
            <option value="10">10 Seconds (Standard Event)</option>
            <option value="15">15 Seconds (Extended Tremor)</option>
            <option value="25">25 Seconds (Severe Mainshock)</option>
            <option value="0">Continuous (Manual Stop)</option>
          </select>
        </div>

        <!-- Simulation Speed Multiplier -->
        <div class="dt-dpanel__field" id="dtSpeedField">
          <div class="dt-dpanel__label">Simulation Speed:</div>
          <div class="dt-dpanel__speeds">
            <button type="button" class="dt-dpanel__speed-btn dt-dpanel__speed-btn--active" data-speed="1">1×</button>
            <button type="button" class="dt-dpanel__speed-btn" data-speed="2">2×</button>
            <button type="button" class="dt-dpanel__speed-btn" data-speed="5">5×</button>
          </div>
        </div>

        <!-- Severity Level -->
        <div class="dt-dpanel__field">
          <div class="dt-dpanel__label">
            <span>Hazard Severity Level:</span>
            <span id="dtSeverityLabel" style="color:#38bdf8; font-weight:700;">Moderate Alert</span>
          </div>
          <div class="dt-dpanel__slider-box">
            <input type="range" id="dtSeveritySlider" class="dt-dpanel__slider" min="1" max="4" step="1" value="2">
            <span id="dtSeverityValue" class="dt-dpanel__slider-val">Level 2/4</span>
          </div>
        </div>

        <!-- Playback Controls -->
        <div class="dt-dpanel__playback">
          <button id="dtGenerateBtn" class="dt-dpanel__play-btn dt-dpanel__generate-btn" title="Generate and display selected simulation effect">⚡ Generate</button>
          <button id="dtPlayBtn" class="dt-dpanel__play-btn" title="Start, Pause, or Resume simulation">▶ Start</button>
          <button id="dtCinematicCamBtn" class="dt-dpanel__play-btn dt-dpanel__cam-btn" title="Fly camera to dedicated cinematic viewpoint">🎥 Cinematic Cam</button>
          <button id="dtResetBtn" class="dt-dpanel__reset-btn" title="Reset simulation timeline to 00:00">↺ Reset</button>
          <button id="dtStopBtn" class="dt-dpanel__reset-btn" style="border-color:rgba(239,68,68,0.4);color:#fca5a5;" title="Stop simulation, clear overlays, and restore normal command view">⏹ Stop</button>
        </div>

        <!-- Live AI Rescue Deployment Status -->
        <div class="dt-dpanel__rescue-status" id="dtRescueStatus">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:3px;">
            <span style="font-weight:700;color:#38bdf8;">🚑 AI RESCUE DEPLOYMENT:</span>
            <span style="color:#22c55e;font-size:9.5px;font-weight:700;">4 UNITS ACTIVE</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:9.5px;color:#cbd5e1;">
            <div>🚤 NDRF Boat #01</div>
            <div>🚑 108 ALS Ambulance</div>
            <div>🚒 Fire Tender #03</div>
            <div>🚚 SDRF Carrier #02</div>
          </div>
        </div>

        <!-- Dynamic Readout -->
        <div class="dt-dpanel__readout" id="dtReadout">
          <span class="dt-dpanel__readout-k">Inundation:</span>
          <span class="dt-dpanel__readout-v" id="dtMetric1">1.8 m</span>
          <span class="dt-dpanel__readout-k">Flooded Area:</span>
          <span class="dt-dpanel__readout-v" id="dtMetric2">3.2 km²</span>
          <span class="dt-dpanel__readout-k">At-Risk Pop:</span>
          <span class="dt-dpanel__readout-v" id="dtMetricPop">12,500</span>
          <span class="dt-dpanel__readout-k">Time Elapsed:</span>
          <span class="dt-dpanel__readout-v" id="dtMetricTime">00:00</span>
        </div>

        <!-- Risk Zone Legend -->
        <div class="dt-dpanel__legend">
          <div class="dt-dpanel__legend-title">Risk Zone Legend</div>
          <div class="dt-dpanel__legend-grid">
            <div class="dt-dpanel__legend-item">
              <span class="dt-dpanel__legend-dot" style="background:#dc2626;"></span>
              <span>Critical (>2.5m)</span>
            </div>
            <div class="dt-dpanel__legend-item">
              <span class="dt-dpanel__legend-dot" style="background:#ea580c;"></span>
              <span>High (1.5–2.5m)</span>
            </div>
            <div class="dt-dpanel__legend-item">
              <span class="dt-dpanel__legend-dot" style="background:#eab308;"></span>
              <span>Mod (0.5–1.5m)</span>
            </div>
            <div class="dt-dpanel__legend-item">
              <span class="dt-dpanel__legend-dot" style="background:#0284c7;"></span>
              <span>Low (<0.5m)</span>
            </div>
          </div>
        </div>

        <!-- Layer Toggles -->
        <div class="dt-dpanel__toggles">
          <label class="dt-dpanel__toggle-row">
            <input type="checkbox" id="dtToggleZones" checked>
            <span>Show Hazard Risk Zones & Wavefront</span>
          </label>
          <label class="dt-dpanel__toggle-row">
            <input type="checkbox" id="dtToggleEvacuation" checked>
            <span>Show Glowing Evacuation Routes</span>
          </label>
          <label class="dt-dpanel__toggle-row">
            <input type="checkbox" id="dtToggleResources" checked>
            <span>Show Emergency Facilities (277 OSM)</span>
          </label>
        </div>

        <div class="dt-dpanel__disclaimer">
          ⚠️ <b>DIGITAL TWIN DECISION SUPPORT:</b> Realistic 3D scenario simulation. Verify with Puducherry SDMA / NDMA (1077 / 112).
        </div>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    const toggleBtn = this.root.querySelector('.dt-dpanel__toggle');
    toggleBtn.addEventListener('click', () => {
      const min = this.root.classList.toggle('dt-dpanel--minimized');
      toggleBtn.textContent = min ? '▸' : '▾';
    });

    const scenarioBtns = this.root.querySelectorAll('.dt-dpanel__btn');
    scenarioBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        scenarioBtns.forEach((b) => b.classList.remove('dt-dpanel__btn--active'));
        btn.classList.add('dt-dpanel__btn--active');
        const scen = btn.dataset.scenario;
        this.simulation.setScenario(scen);

        // Toggle visibility of scenario-specific fields
        const isFlood = scen === SCENARIO_TYPES.FLOOD;
        const isEarthquake = scen === SCENARIO_TYPES.EARTHQUAKE;
        const isCyclone = scen === SCENARIO_TYPES.CYCLONE;

        const originField = this.root.querySelector('#dtFloodOriginField');
        const floodScenarioField = this.root.querySelector('#dtFloodScenarioField');
        const rainField = this.root.querySelector('#dtRainField');
        const progField = this.root.querySelector('#dtProgressionField');
        const shakeField = this.root.querySelector('#dtShakeField');
        const eqDurationField = this.root.querySelector('#dtEarthquakeDurationField');
        const rescueStatus = this.root.querySelector('#dtRescueStatus');

        if (originField) originField.style.display = isFlood ? 'flex' : 'none';
        if (floodScenarioField) floodScenarioField.style.display = isFlood ? 'flex' : 'none';
        if (rainField) rainField.style.display = isFlood || isCyclone ? 'flex' : 'none';
        if (progField) progField.style.display = isFlood ? 'flex' : 'none';
        if (shakeField) shakeField.style.display = isEarthquake ? 'flex' : 'none';
        if (eqDurationField) eqDurationField.style.display = isEarthquake ? 'flex' : 'none';
        if (rescueStatus) rescueStatus.style.display = isFlood || isEarthquake ? 'block' : 'none';

        // Location selection mode for Earthquake & Heatwave
        if (scen === SCENARIO_TYPES.EARTHQUAKE) {
          this._enterLocationPicking('earthquake');
        } else if (scen === SCENARIO_TYPES.HEATWAVE) {
          this._enterLocationPicking('heatwave');
        } else {
          this._exitLocationPicking();
        }
      });
    });

    const cancelPickerBtn = this.root.querySelector('#dtPickerCancelBtn');
    if (cancelPickerBtn) {
      cancelPickerBtn.addEventListener('click', () => {
        this._exitLocationPicking();
      });
    }

    const repoBtn = this.root.querySelector('#dtPickerRepositionBtn');
    if (repoBtn) {
      repoBtn.addEventListener('click', () => {
        if (this.simulation.activeScenario === SCENARIO_TYPES.EARTHQUAKE) {
          this._enterLocationPicking('earthquake');
        } else if (this.simulation.activeScenario === SCENARIO_TYPES.HEATWAVE) {
          this._enterLocationPicking('heatwave');
        }
      });
    }

    const areaSelect = this.root.querySelector('#dtAreaSelect');
    areaSelect.addEventListener('change', (e) => {
      this.simulation.setArea(e.target.value);
    });

    const originSelect = this.root.querySelector('#dtFloodOriginSelect');
    if (originSelect) {
      originSelect.addEventListener('change', (e) => {
        this.simulation.setFloodOrigin(e.target.value);
      });
    }

    const floodScenarioSelect = this.root.querySelector('#dtFloodScenarioSelect');
    if (floodScenarioSelect) {
      floodScenarioSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        const sevMap = { moderate: 2, high: 3, critical: 4 };
        const sev = sevMap[val] || 2;
        this.simulation.setSeverity(sev);
        const slider = this.root.querySelector('#dtSeveritySlider');
        if (slider) slider.value = sev;
      });
    }

    const rainSlider = this.root.querySelector('#dtRainSlider');
    const rainVal = this.root.querySelector('#dtRainValue');
    if (rainSlider) {
      rainSlider.addEventListener('input', (e) => {
        const pct = parseInt(e.target.value, 10);
        if (rainVal) rainVal.textContent = `${pct}%`;
        this.simulation.setRainIntensity(pct / 100);
      });
    }

    const progSlider = this.root.querySelector('#dtProgressionSlider');
    const progVal = this.root.querySelector('#dtProgressionValue');
    if (progSlider) {
      progSlider.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        if (progVal) progVal.textContent = `${val}%`;
        this.simulation.setFloodProgression(val / 100);
      });
    }

    // Earthquake Camera Shake Controls
    const shakeOn = this.root.querySelector('#dtShakeOn');
    const shakeOff = this.root.querySelector('#dtShakeOff');
    if (shakeOn && shakeOff) {
      shakeOn.addEventListener('click', () => {
        shakeOn.classList.add('dt-dpanel__speed-btn--active');
        shakeOff.classList.remove('dt-dpanel__speed-btn--active');
        this.simulation.toggleCameraShake(true);
      });
      shakeOff.addEventListener('click', () => {
        shakeOff.classList.add('dt-dpanel__speed-btn--active');
        shakeOn.classList.remove('dt-dpanel__speed-btn--active');
        this.simulation.toggleCameraShake(false);
      });
    }

    // Earthquake Duration Control
    const eqDuration = this.root.querySelector('#dtEarthquakeDuration');
    if (eqDuration) {
      eqDuration.addEventListener('change', (e) => {
        const sec = parseInt(e.target.value, 10);
        if (this.simulation.earthquakeSim) {
          this.simulation.earthquakeSim.setDuration(sec);
        }
      });
    }

    const speedBtns = this.root.querySelectorAll('.dt-dpanel__speed-btn[data-speed]');
    speedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        speedBtns.forEach((b) => b.classList.remove('dt-dpanel__speed-btn--active'));
        btn.classList.add('dt-dpanel__speed-btn--active');
        const spd = parseInt(btn.dataset.speed, 10);
        this.simulation.setSpeedMultiplier(spd);
      });
    });

    const slider = this.root.querySelector('#dtSeveritySlider');
    slider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      this.simulation.setSeverity(val);
      const labels = ['Low Advisory', 'Moderate Alert', 'High Emergency', 'Critical Disaster'];
      this.root.querySelector('#dtSeverityLabel').textContent = labels[val - 1];
      this.root.querySelector('#dtSeverityValue').textContent = `Level ${val}/4`;
    });

    const playBtn = this.root.querySelector('#dtPlayBtn');
    playBtn.addEventListener('click', () => {
      if (this.simulation.isRunning) {
        this.simulation.pause();
        playBtn.textContent = '▶ Resume';
      } else {
        this.simulation.start();
        playBtn.textContent = '⏸ Pause';
      }
    });

    const generateBtn = this.root.querySelector('#dtGenerateBtn');
    if (generateBtn) {
      generateBtn.addEventListener('click', () => {
        this.simulation.generate();
        if (playBtn) playBtn.textContent = '⏸ Pause';
      });
    }

    const camBtn = this.root.querySelector('#dtCinematicCamBtn');
    if (camBtn) {
      camBtn.addEventListener('click', () => {
        this.simulation.flyToCinematicCam();
      });
    }

    const resetBtn = this.root.querySelector('#dtResetBtn');
    resetBtn.addEventListener('click', () => {
      this.simulation.reset();
      if (playBtn) playBtn.textContent = '▶ Start';
    });

    // Dedicated Stop Button (Stops, cleans up, and restores normal camera view)
    const stopBtn = this.root.querySelector('#dtStopBtn');
    if (stopBtn) {
      stopBtn.addEventListener('click', () => {
        this.simulation.stop();
        if (playBtn) playBtn.textContent = '▶ Start';
      });
    }

    const toggleZones = this.root.querySelector('#dtToggleZones');
    toggleZones.addEventListener('change', (e) => {
      this.simulation.toggleZones(e.target.checked);
    });

    const toggleResources = this.root.querySelector('#dtToggleResources');
    toggleResources.addEventListener('change', (e) => {
      if (this.facilityLayer) {
        ['hospital', 'fire', 'shelter', 'rescue', 'medical'].forEach((cat) => {
          this.facilityLayer.setVisible(cat, e.target.checked);
        });
      }
    });
  }

  _updateReadouts() {
    if (!this.root) return;
    const m = this.simulation.getMetrics();
    const m1 = this.root.querySelector('#dtMetric1');
    const m2 = this.root.querySelector('#dtMetric2');
    const mPop = this.root.querySelector('#dtMetricPop');
    const mTime = this.root.querySelector('#dtMetricTime');
    const progSlider = this.root.querySelector('#dtProgressionSlider');
    const progVal = this.root.querySelector('#dtProgressionValue');

    if (m.scenario === SCENARIO_TYPES.FLOOD) {
      if (m1) m1.textContent = m.metrics.floodDepthM;
      if (m2) m2.textContent = m.metrics.submergedAreaKm2 || '3.2 km²';
      if (mPop) mPop.textContent = m.metrics.affectedPopulation || '12,500';

      if (progSlider && m.floodProgressionPct !== undefined) {
        progSlider.value = m.floodProgressionPct;
        if (progVal) progVal.textContent = `${m.floodProgressionPct}%`;
      }
    } else if (m.scenario === SCENARIO_TYPES.TSUNAMI) {
      if (m1) m1.textContent = `Surge ${m.metrics.surgeHeightM}`;
      if (m2) m2.textContent = 'Wavefront 1';
      if (mPop) mPop.textContent = 'Coastal 300m';
    } else if (m.scenario === SCENARIO_TYPES.CYCLONE) {
      if (m1) m1.textContent = `Surge ${m.metrics.surgeHeightM}`;
      if (m2) m2.textContent = m.metrics.windSpeed;
      if (mPop) mPop.textContent = 'Coastal Belt';
    } else if (m.scenario === SCENARIO_TYPES.EARTHQUAKE) {
      if (m1) m1.textContent = m.metrics.earthquakeMag || '6.4 Mw';
      if (m2) m2.textContent = `Depth ${m.metrics.earthquakeDepth || '10 km'}`;
      if (mPop) mPop.textContent = 'Epicenter Core';
    } else if (m.scenario === SCENARIO_TYPES.HEATWAVE) {
      if (m1) m1.textContent = m.metrics.ambientTemp;
      if (m2) m2.textContent = 'Heat Index 46°C';
      if (mPop) mPop.textContent = 'Urban Core';
    }

    if (mTime) {
      const mins = m.timeElapsedMins % 60;
      const hrs = Math.floor(m.timeElapsedMins / 60);
      mTime.textContent = `+${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    }
  }

  _enterLocationPicking(mode) {
    this.pickingMode = mode;
    if (typeof window !== 'undefined') {
      window.__disasterLocationPicking = true;
    }
    const pickerBox = this.root ? this.root.querySelector('#dtPickerBox') : null;
    const pickerMsg = this.root ? this.root.querySelector('#dtPickerMsg') : null;
    const pickerSub = this.root ? this.root.querySelector('#dtPickerSub') : null;
    const pickerCoords = this.root ? this.root.querySelector('#dtPickerCoords') : null;
    const repoBtn = this.root ? this.root.querySelector('#dtPickerRepositionBtn') : null;

    if (pickerBox) pickerBox.style.display = 'flex';
    if (pickerCoords) pickerCoords.style.display = 'none';
    if (repoBtn) repoBtn.style.display = 'none';

    if (mode === 'earthquake') {
      if (pickerMsg) pickerMsg.textContent = '📍 Click map to select the earthquake location.';
      if (pickerSub) pickerSub.textContent = 'Click anywhere on the 3D map to set the seismic epicenter.';
    } else if (mode === 'heatwave') {
      if (pickerMsg) pickerMsg.textContent = '☀️ Click map to select the heat-wave area.';
      if (pickerSub) pickerSub.textContent = 'Click anywhere on the 3D map to center the thermal core.';
    }

    const viewer = this.simulation?.viewer;
    if (viewer?.canvas) {
      viewer.canvas.style.cursor = 'crosshair';
    }

    if (!this.pickerHandler && viewer?.scene?.canvas && typeof Cesium !== 'undefined' && Cesium.ScreenSpaceEventHandler) {
      this.pickerHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
      this.pickerHandler.setInputAction((click) => {
        this._handleMapLocationPick(click);
      }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    }
  }

  _handleMapLocationPick(click) {
    const viewer = this.simulation?.viewer;
    if (!viewer || !viewer.scene) return;

    let cartesian = null;
    if (viewer.scene.pickPositionSupported && typeof viewer.scene.pickPosition === 'function') {
      try {
        cartesian = viewer.scene.pickPosition(click.position);
      } catch (e) {
        cartesian = null;
      }
    }
    if (!cartesian && viewer.camera && viewer.scene.globe) {
      const ray = viewer.camera.getPickRay(click.position);
      if (ray) cartesian = viewer.scene.globe.pick(ray, viewer.scene);
    }

    if (!cartesian) return;

    const carto = Cesium.Cartographic.fromCartesian(cartesian);
    const lon = Cesium.Math.toDegrees(carto.longitude);
    const lat = Cesium.Math.toDegrees(carto.latitude);

    // Validate bounds around Puducherry region (79.4 to 80.3, 11.6 to 12.3)
    if (lon < 79.4 || lon > 80.3 || lat < 11.6 || lat > 12.3) return;

    const pickerCoords = this.root ? this.root.querySelector('#dtPickerCoords') : null;
    const pickerMsg = this.root ? this.root.querySelector('#dtPickerMsg') : null;
    const pickerSub = this.root ? this.root.querySelector('#dtPickerSub') : null;
    const repoBtn = this.root ? this.root.querySelector('#dtPickerRepositionBtn') : null;

    if (this.pickingMode === 'earthquake' && this.simulation.earthquakeSim) {
      this.simulation.earthquakeSim.setEpicenter(lon, lat, `Map Point (${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E)`);
      if (pickerMsg) pickerMsg.textContent = '✅ Earthquake Epicenter Set';
      if (pickerSub) pickerSub.textContent = 'Affected zone & fracture fissures centered at clicked point:';
      if (pickerCoords) {
        pickerCoords.style.display = 'block';
        pickerCoords.textContent = `📍 Epicenter: ${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E (Click map to change)`;
      }
      if (repoBtn) repoBtn.style.display = 'inline-block';
    } else if (this.pickingMode === 'heatwave' && typeof this.simulation.setHeatCenter === 'function') {
      this.simulation.setHeatCenter(lon, lat, `Map Point (${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E)`);
      if (pickerMsg) pickerMsg.textContent = '✅ Heat-Wave Area Set';
      if (pickerSub) pickerSub.textContent = 'Thermal core gradient generated only around clicked coordinates:';
      if (pickerCoords) {
        pickerCoords.style.display = 'block';
        pickerCoords.textContent = `☀️ Thermal Center: ${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E (Click map to change)`;
      }
      if (repoBtn) repoBtn.style.display = 'inline-block';
    }
  }

  _exitLocationPicking() {
    this.pickingMode = null;
    if (typeof window !== 'undefined') {
      window.__disasterLocationPicking = false;
    }
    const pickerBox = this.root ? this.root.querySelector('#dtPickerBox') : null;
    if (pickerBox) pickerBox.style.display = 'none';

    const viewer = this.simulation?.viewer;
    if (viewer?.canvas) {
      viewer.canvas.style.cursor = 'default';
    }

    if (this.pickerHandler) {
      this.pickerHandler.destroy();
      this.pickerHandler = null;
    }
  }

  destroy() {
    this._exitLocationPicking();
    if (this.ticker) this.ticker.remove();
    if (this.root) this.root.remove();
  }
}
