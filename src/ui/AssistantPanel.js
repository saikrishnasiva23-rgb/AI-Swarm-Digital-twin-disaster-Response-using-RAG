/**
 * Integrated Command Centre Assistant Panel.
 * Contains:
 * 1. RAG Government Guidance Chat (Llama-based grounded Q&A with citations).
 * 2. AI Swarm Response Deliberation (Coordinator + 4 Specialist Agents).
 */
import { RAGAssistant } from '../rag/RAGAssistant.js';
import { CoordinatorAgent } from '../swarm/CoordinatorAgent.js';

const STYLE_ID = 'dt-assistant-panel-style';
const CSS = `
.dt-apanel {
  position: fixed;
  right: 14px;
  bottom: 14px;
  width: 440px;
  height: 520px;
  z-index: 35;
  display: flex;
  flex-direction: column;
  background: rgba(8, 18, 36, 0.95);
  border: 1px solid rgba(34, 211, 238, 0.4);
  border-radius: 14px;
  backdrop-filter: blur(12px);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.7);
  color: #e2f2ff;
  font: 12px/1.4 'IBM Plex Sans', -apple-system, sans-serif;
  user-select: none;
  overflow: hidden;
  transition: all 0.25s ease;
}
.dt-apanel--minimized {
  height: 44px;
}
.dt-apanel--minimized .dt-apanel__body {
  display: none;
}
.dt-apanel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: rgba(15, 33, 64, 0.85);
  border-bottom: 1px solid rgba(34, 211, 238, 0.25);
}
.dt-apanel__tabs {
  display: flex;
  gap: 6px;
}
.dt-apanel__tab-btn {
  padding: 5px 12px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: #94a3b8;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 5px;
  transition: all 0.15s;
}
.dt-apanel__tab-btn:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
.dt-apanel__tab-btn--active {
  background: rgba(34, 211, 238, 0.2);
  border-color: rgba(34, 211, 238, 0.45);
  color: #38bdf8;
}
.dt-apanel__toggle {
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 16px;
  cursor: pointer;
  padding: 2px 6px;
}
.dt-apanel__toggle:hover { color: #fff; }
.dt-apanel__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: rgba(6, 14, 28, 0.7);
}

/* Chat view styles */
.dt-chat {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.dt-chat__chips {
  display: flex;
  gap: 5px;
  padding: 8px 10px;
  overflow-x: auto;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(11, 24, 48, 0.5);
}
.dt-chat__chip {
  padding: 3px 8px;
  border-radius: 12px;
  background: rgba(34, 211, 238, 0.1);
  border: 1px solid rgba(34, 211, 238, 0.3);
  color: #7dd3fc;
  font-size: 10px;
  white-space: nowrap;
  cursor: pointer;
}
.dt-chat__chip:hover { background: rgba(34, 211, 238, 0.25); color: #fff; }
.dt-chat__messages {
  flex: 1;
  overflow-y: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dt-chat__msg {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-width: 90%;
  padding: 9px 12px;
  border-radius: 10px;
  font-size: 11.5px;
  line-height: 1.45;
}
.dt-chat__msg--user {
  align-self: flex-end;
  background: rgba(37, 99, 235, 0.35);
  border: 1px solid rgba(59, 130, 246, 0.4);
  color: #f0fdf4;
}
.dt-chat__msg--assistant {
  align-self: flex-start;
  background: rgba(15, 30, 56, 0.9);
  border: 1px solid rgba(34, 211, 238, 0.25);
  color: #e2f2ff;
}
.dt-chat__citations {
  margin-top: 6px;
  padding: 6px 8px;
  background: rgba(0, 0, 0, 0.3);
  border-left: 2px solid #22d3ee;
  border-radius: 4px;
  font-size: 10.5px;
  color: #94a3b8;
}
.dt-chat__cit-item {
  margin-top: 3px;
  display: flex;
  justify-content: space-between;
}
.dt-chat__cit-link {
  color: #38bdf8;
  text-decoration: underline;
}
.dt-chat__input-box {
  display: flex;
  gap: 6px;
  padding: 10px;
  background: rgba(11, 24, 48, 0.85);
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.dt-chat__input {
  flex: 1;
  padding: 8px 12px;
  background: #09152a;
  border: 1px solid rgba(34, 211, 238, 0.3);
  border-radius: 8px;
  color: #e2f2ff;
  font-size: 11.5px;
  outline: none;
}
.dt-chat__input:focus { border-color: #22d3ee; }
.dt-chat__send-btn {
  padding: 8px 14px;
  background: #0284c7;
  border: none;
  border-radius: 8px;
  color: #fff;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s;
}
.dt-chat__send-btn:hover { background: #0369a1; }

/* Swarm view styles */
.dt-swarm {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 10px 12px;
  gap: 10px;
}
.dt-swarm__form {
  padding: 10px;
  background: rgba(14, 28, 54, 0.7);
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dt-swarm__row {
  display: flex;
  gap: 8px;
}
.dt-swarm__col {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.dt-swarm__label {
  font-size: 10px;
  text-transform: uppercase;
  color: #94a3b8;
  letter-spacing: 0.06em;
}
.dt-swarm__input {
  padding: 5px 8px;
  background: #09152a;
  border: 1px solid rgba(34, 211, 238, 0.3);
  border-radius: 5px;
  color: #e2f2ff;
  font-size: 11px;
}
.dt-swarm__btn {
  padding: 8px;
  background: linear-gradient(135deg, #0284c7, #7c3aed);
  border: none;
  border-radius: 6px;
  color: #fff;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  cursor: pointer;
  transition: opacity 0.2s;
}
.dt-swarm__btn:hover { opacity: 0.9; }
.dt-swarm__plan {
  padding: 10px;
  background: rgba(15, 30, 60, 0.85);
  border-radius: 8px;
  border: 1px solid rgba(168, 85, 247, 0.4);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dt-swarm__plan-title {
  font-weight: 700;
  font-size: 12.5px;
  color: #c084fc;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.dt-swarm__action-item {
  padding: 6px 8px;
  background: rgba(0, 0, 0, 0.25);
  border-left: 3px solid #38bdf8;
  border-radius: 4px;
  font-size: 11px;
  line-height: 1.35;
}
.dt-swarm__specialists {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.dt-swarm__spec-box {
  padding: 6px 8px;
  background: rgba(11, 24, 48, 0.6);
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  font-size: 10.5px;
}
.dt-swarm__spec-head {
  font-weight: 700;
  color: #38bdf8;
  margin-bottom: 2px;
}
.dt-swarm__disclaimer {
  padding: 6px 8px;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.3);
  border-radius: 6px;
  color: #fde047;
  font-size: 9.5px;
  line-height: 1.3;
}
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

export class AssistantPanel {
  /**
   * @param {object} options
   * @param {import('./UserLocation.js').UserLocationManager} options.userLocationManager
   * @param {Array} options.facilities loaded facilities
   * @param {HTMLElement} [options.parent=document.body]
   */
  constructor({ userLocationManager, facilities = [], parent = document.body }) {
    ensureStyle();
    this.userLocationManager = userLocationManager;
    this.facilities = facilities;
    this.parent = parent;

    this.rag = new RAGAssistant();
    this.coordinator = new CoordinatorAgent();

    this.activeTab = 'chat'; // 'chat' | 'swarm'
    this.root = document.createElement('div');
    this.root.className = 'dt-apanel';
    this.root.setAttribute('aria-label', 'AI Assistant & Swarm Deliberation');

    this._render();
    this.parent.appendChild(this.root);
  }

  _render() {
    this.root.innerHTML = `
      <div class="dt-apanel__head">
        <div class="dt-apanel__tabs">
          <button class="dt-apanel__tab-btn dt-apanel__tab-btn--active" data-tab="chat">
            💬 RAG Disaster Guidance
          </button>
          <button class="dt-apanel__tab-btn" data-tab="swarm">
            🤖 AI Swarm Deliberation
          </button>
        </div>
        <button class="dt-apanel__toggle" title="Collapse / Expand">▾</button>
      </div>
      <div class="dt-apanel__body">
        <div class="dt-chat" id="dtChatView">
          <div class="dt-chat__chips">
            <span class="dt-chat__chip" data-q="I am trapped in a flood in Mudaliarpet. What should I do?">🌊 Trapped in Mudaliarpet flood</span>
            <span class="dt-chat__chip" data-q="What precautions should I take during a cyclone warning?">🌀 Cyclone precautions</span>
            <span class="dt-chat__chip" data-q="What should I do if the sea water recedes before a tsunami?">🌊 Tsunami warning signs</span>
            <span class="dt-chat__chip" data-q="How to prevent heat stroke during extreme heatwave?">☀️ Heatwave first aid</span>
            <span class="dt-chat__chip" data-q="Where are the nearby designated emergency shelters?">🏠 Nearby relief shelters</span>
          </div>
          <div class="dt-chat__messages" id="dtChatMessages">
            <div class="dt-chat__msg dt-chat__msg--assistant">
              <div>👋 <b>Official Disaster Response Guidance Assistant</b></div>
              <div>Ask any emergency safety or preparedness question. Answers are grounded in authoritative guidelines from NDMA, NDRF, IMD, INCOIS, and Puducherry SDMA.</div>
            </div>
          </div>
          <div class="dt-chat__input-box">
            <input type="text" id="dtChatInput" class="dt-chat__input" placeholder="Ask official disaster guidance (e.g. flood trapped, cyclone, shelters)...">
            <button id="dtChatSend" class="dt-chat__send-btn">Ask</button>
          </div>
        </div>

        <div class="dt-swarm" id="dtSwarmView" style="display:none;">
          <div class="dt-swarm__form">
            <div class="dt-swarm__row">
              <div class="dt-swarm__col">
                <span class="dt-swarm__label">Incident Sector:</span>
                <input type="text" id="dtSwarmLoc" class="dt-swarm__input" value="Mudaliarpet Lowland Basin">
              </div>
              <div class="dt-swarm__col">
                <span class="dt-swarm__label">Disaster Type:</span>
                <select id="dtSwarmDisaster" class="dt-swarm__input">
                  <option value="flood">Flood</option>
                  <option value="tsunami">Tsunami</option>
                  <option value="cyclone">Cyclone</option>
                  <option value="heatwave">Extreme Heat</option>
                </select>
              </div>
            </div>
            <div class="dt-swarm__row">
              <div class="dt-swarm__col">
                <span class="dt-swarm__label">Severity (1-4):</span>
                <input type="number" id="dtSwarmSeverity" class="dt-swarm__input" min="1" max="4" value="3">
              </div>
              <div class="dt-swarm__col">
                <span class="dt-swarm__label">Trapped Persons:</span>
                <input type="number" id="dtSwarmTrapped" class="dt-swarm__input" value="4">
              </div>
              <div class="dt-swarm__col">
                <span class="dt-swarm__label">Road Access:</span>
                <select id="dtSwarmAccess" class="dt-swarm__input">
                  <option value="LIMITED">Limited</option>
                  <option value="CUT_OFF">Cut Off</option>
                  <option value="OPEN">Open</option>
                </select>
              </div>
            </div>
            <button id="dtSwarmRunBtn" class="dt-swarm__btn">⚡ Run AI Swarm Coordinated Deliberation</button>
          </div>

          <div id="dtSwarmOutput"></div>
        </div>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    const toggleBtn = this.root.querySelector('.dt-apanel__toggle');
    toggleBtn.addEventListener('click', () => {
      const min = this.root.classList.toggle('dt-apanel--minimized');
      toggleBtn.textContent = min ? '▸' : '▾';
    });

    const tabBtns = this.root.querySelectorAll('.dt-apanel__tab-btn');
    const chatView = this.root.querySelector('#dtChatView');
    const swarmView = this.root.querySelector('#dtSwarmView');

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        tabBtns.forEach((b) => b.classList.remove('dt-apanel__tab-btn--active'));
        btn.classList.add('dt-apanel__tab-btn--active');
        this.activeTab = btn.dataset.tab;
        if (this.activeTab === 'chat') {
          chatView.style.display = 'flex';
          swarmView.style.display = 'none';
        } else {
          chatView.style.display = 'none';
          swarmView.style.display = 'flex';
        }
      });
    });

    // Chat chips
    this.root.querySelectorAll('.dt-chat__chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const q = chip.dataset.q;
        const input = this.root.querySelector('#dtChatInput');
        input.value = q;
        this._handleChatSend();
      });
    });

    // Chat send
    const sendBtn = this.root.querySelector('#dtChatSend');
    const input = this.root.querySelector('#dtChatInput');
    sendBtn.addEventListener('click', () => this._handleChatSend());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this._handleChatSend();
    });

    // Swarm trigger
    const runSwarmBtn = this.root.querySelector('#dtSwarmRunBtn');
    runSwarmBtn.addEventListener('click', () => this._handleSwarmRun());
  }

  async _handleChatSend() {
    const input = this.root.querySelector('#dtChatInput');
    const q = input.value.trim();
    if (!q) return;
    input.value = '';

    const messagesEl = this.root.querySelector('#dtChatMessages');

    // Add user message
    const userMsg = document.createElement('div');
    userMsg.className = 'dt-chat__msg dt-chat__msg--user';
    userMsg.textContent = q;
    messagesEl.appendChild(userMsg);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    // Loading indicator
    const loadMsg = document.createElement('div');
    loadMsg.className = 'dt-chat__msg dt-chat__msg--assistant';
    loadMsg.innerHTML = '🔍 <i>Retrieving official government guidelines & analyzing digital twin context…</i>';
    messagesEl.appendChild(loadMsg);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    // Context from Digital Twin
    const userLoc = this.userLocationManager ? this.userLocationManager.currentLocation : null;
    const geoContext = userLoc ? {
      locationName: userLoc.name,
      lon: userLoc.lon,
      lat: userLoc.lat,
    } : null;

    try {
      const result = await this.rag.ask(q, geoContext);
      loadMsg.remove();

      const assistantMsg = document.createElement('div');
      assistantMsg.className = 'dt-chat__msg dt-chat__msg--assistant';

      // Format markdown line breaks & bold
      const formatted = result.answer
        .replace(/\n\n/g, '<br><br>')
        .replace(/\n/g, '<br>')
        .replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
        .replace(/\*(.*?)\*/g, '<i>$1</i>');

      let citationsHtml = '';
      if (result.citations && result.citations.length > 0) {
        citationsHtml = `
          <div class="dt-chat__citations">
            <b>Official Government Citations:</b>
            ${result.citations.map((c) => `
              <div class="dt-chat__cit-item">
                <span>📖 ${c.documentTitle} (${c.section}, p. ${c.page})</span>
                <a class="dt-chat__cit-link" href="${c.url}" target="_blank" rel="noopener">Official Source ↗</a>
              </div>
            `).join('')}
          </div>
        `;
      }

      assistantMsg.innerHTML = `
        <div>${formatted}</div>
        ${citationsHtml}
        <div style="font-size:9.5px; color:#64748b; margin-top:4px;">Generation Mode: ${result.generationMode}</div>
      `;
      messagesEl.appendChild(assistantMsg);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    } catch (err) {
      loadMsg.innerHTML = `❌ Error retrieving guidelines: ${err.message}`;
    }
  }

  async _handleSwarmRun() {
    const loc = this.root.querySelector('#dtSwarmLoc').value.trim();
    const disaster = this.root.querySelector('#dtSwarmDisaster').value;
    const severity = parseInt(this.root.querySelector('#dtSwarmSeverity').value, 10);
    const trapped = parseInt(this.root.querySelector('#dtSwarmTrapped').value, 10) || 0;
    const access = this.root.querySelector('#dtSwarmAccess').value;

    const outEl = this.root.querySelector('#dtSwarmOutput');
    outEl.innerHTML = '<div style="padding:14px; text-align:center; color:#38bdf8;">⚡ AI Swarm Deliberation in progress (Rescue, Allocation, Resource, Situation Assessment Agents)…</div>';

    // Build incident context with nearby facilities
    const incidentReport = {
      locationName: loc,
      disasterType: disaster,
      severity,
      peopleTrapped: trapped,
      accessibility: access,
      populationAffected: 1500 * severity,
      nearbyFacilities: this.facilities.slice(0, 20),
    };

    const plan = await this.coordinator.deliberate(incidentReport);

    outEl.innerHTML = `
      <div class="dt-swarm__plan">
        <div class="dt-swarm__plan-title">
          <span>📋 Coordinated Decision Support Plan</span>
          <span style="font-size:10px; color:#a855f7;">${plan.deliberationDurationMs} ms</span>
        </div>

        <div style="font-size:11px; color:#93c5fd;">
          <b>Incident:</b> ${plan.incidentSummary.disasterScenario.toUpperCase()} at ${plan.incidentSummary.incidentLocation} (${plan.incidentSummary.hazardSeverity})
          <br><b>Composite Risk:</b> <span style="color:#f87171; font-weight:700;">${plan.incidentSummary.overallRiskLevel} (${plan.incidentSummary.compositeRiskScore})</span>
        </div>

        <div style="font-size:11px;">
          <b>Coordinated Operational Directives:</b>
          <div style="margin-top:4px; display:flex; flex-direction:column; gap:4px;">
            ${plan.coordinatedOperationalActionPlan.map((act) => `
              <div class="dt-swarm__action-item">
                <b style="color:#38bdf8;">${act.priority}</b><br>
                ${act.action}
              </div>
            `).join('')}
          </div>
        </div>

        ${plan.resolvedConflicts.length > 0 ? `
          <div style="padding:6px 8px; background:rgba(234, 88, 12, 0.15); border-left:3px solid #f97316; border-radius:4px; font-size:10.5px; color:#fdba74;">
            <b>Cross-Agent Conflict Resolution:</b><br>
            ${plan.resolvedConflicts.map((c) => `• ${c.resolution}`).join('<br>')}
          </div>
        ` : ''}

        <div class="dt-swarm__specialists">
          <div class="dt-swarm__spec-box">
            <div class="dt-swarm__spec-head">🚑 Rescue Agent</div>
            <div>Priority: <b>${plan.specialistOutputs.rescue?.rescuePriority}</b> | Needs: ${plan.specialistOutputs.rescue?.urgentNeeds?.[0]}</div>
          </div>
          <div class="dt-swarm__spec-box">
            <div class="dt-swarm__spec-head">📦 Allocation Agent</div>
            <div>Recommended: ${plan.specialistOutputs.allocation?.recommendedAllocations?.ndrfBoatTeams} Boats, ${plan.specialistOutputs.allocation?.recommendedAllocations?.ambulances} Ambulances</div>
          </div>
          <div class="dt-swarm__spec-box">
            <div class="dt-swarm__spec-head">🏥 Resource Agent</div>
            <div>Audited: ${plan.specialistOutputs.resources?.inventorySummary?.nearbyHospitalsCount} Hospitals, ${plan.specialistOutputs.resources?.inventorySummary?.nearbySheltersCount} Shelters | Live Bed Telemetry: <i>UNKNOWN</i></div>
          </div>
          <div class="dt-swarm__spec-box">
            <div class="dt-swarm__spec-head">🌐 Situation Assessment Agent</div>
            <div>${plan.specialistOutputs.situationAssessment?.situationSummary}</div>
          </div>
        </div>

        <div class="dt-swarm__disclaimer">
          ⚠️ <b>GOVERNANCE:</b> ${plan.governanceNotice.statement} Contact Puducherry State Emergency Operations Centre at <b>1077 / 112</b> for authorized emergency actions.
        </div>
      </div>
    `;
  }

  destroy() {
    this.root.remove();
  }
}
