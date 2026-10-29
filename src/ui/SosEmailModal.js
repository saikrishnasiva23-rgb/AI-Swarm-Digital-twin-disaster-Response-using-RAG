/**
 * SOS Email Modal & Right-Click Context Menu for Puducherry Disaster Response AI Swarm Digital Twin.
 *
 * Test configuration:
 * - Recipient: an email address entered by the user (validated, one recipient only)
 * - Delivery method: Email (SMTP, sent by the backend /api/sos/email/send endpoint)
 * - Disaster type: selectable (flood, tsunami, cyclone, earthquake, heatwave); defaults to the active scenario
 * - Content: 1 email containing the alert details + safety instructions
 * - Mode: TEST ONLY
 *
 * Features:
 * 1. Right-click context menu 'Send SOS' when right-clicking flood markers or flood zone.
 * 2. Confirmation modal displaying recipient, disaster type, mode, and the alert + safety sections.
 * 3. Explicit confirmation dialog before any email is sent; nothing is sent automatically.
 * 4. Honest result: 'Accepted by SMTP server' / 'Rejected' / 'Failed' / 'Not sent' — never 'delivered'.
 * 5. SMTP diagnostic (connection + login, no email) and exact missing-setting reporting.
 */
import {
  DEFAULT_SOS_DISASTER_TYPE,
  SOS_DISASTER_TYPES,
  SOS_VERIFICATION_EMAIL_TEXT,
  getSosTemplate,
} from '../config/sosAlertTemplates.js';

const STYLE_ID = 'dt-sos-email-modal-style';

const CSS = `
/* Right-Click Context Menu */
.dt-sos-context-menu {
  position: fixed;
  z-index: 99999;
  min-width: 260px;
  background: rgba(15, 23, 42, 0.95);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(239, 68, 68, 0.45);
  box-shadow: 0 16px 36px rgba(0, 0, 0, 0.65), 0 0 20px rgba(239, 68, 68, 0.25);
  border-radius: 10px;
  padding: 6px;
  font-family: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  color: #f8fafc;
  animation: dtSosFadeIn 0.15s ease-out;
}

@keyframes dtSosFadeIn {
  from { opacity: 0; transform: scale(0.96) translateY(-4px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}

.dt-sos-context-menu__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #94a3b8;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  margin-bottom: 4px;
}

.dt-sos-context-menu__item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: #e2e8f0;
  font-size: 12.5px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition: all 0.15s ease;
}

.dt-sos-context-menu__item:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #ffffff;
}

.dt-sos-context-menu__item--urgent {
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.3);
}

.dt-sos-context-menu__item--urgent:hover {
  background: rgba(239, 68, 68, 0.25);
  color: #ffffff;
  border-color: #ef4444;
}

/* Modal Backdrop */
.dt-sos-backdrop {
  position: fixed;
  inset: 0;
  z-index: 99998;
  background: rgba(2, 6, 23, 0.78);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  animation: dtSosFadeIn 0.2s ease-out;
}

/* Modal Card */
.dt-sos-modal {
  width: 100%;
  max-width: 640px;
  max-height: 92vh;
  background: #0f172a;
  border: 1px solid rgba(239, 68, 68, 0.4);
  border-radius: 14px;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.75), 0 0 35px rgba(239, 68, 68, 0.2);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-family: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  color: #f8fafc;
}

.dt-sos-modal__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  background: linear-gradient(90deg, rgba(185, 28, 28, 0.35) 0%, rgba(15, 23, 42, 0.95) 100%);
  border-bottom: 1px solid rgba(239, 68, 68, 0.25);
}

.dt-sos-modal__title-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dt-sos-modal__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 700;
  color: #ffffff;
}

.dt-sos-modal__badge {
  display: inline-block;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  padding: 2px 7px;
  border-radius: 4px;
  background: #ef4444;
  color: #ffffff;
  text-transform: uppercase;
}

.dt-sos-modal__subtitle {
  font-size: 11px;
  color: #94a3b8;
}

.dt-sos-modal__close {
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 18px;
  cursor: pointer;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s ease;
}

.dt-sos-modal__close:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff;
}

.dt-sos-modal__body {
  padding: 16px 20px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* Metadata Grid */
.dt-sos-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  background: rgba(15, 23, 42, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.07);
  padding: 12px;
  border-radius: 8px;
}

.dt-sos-grid__cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dt-sos-grid__label {
  font-size: 10.5px;
  font-weight: 600;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.dt-sos-grid__val {
  font-size: 13px;
  font-weight: 700;
  color: #f1f5f9;
  font-family: 'IBM Plex Mono', monospace;
}

.dt-sos-grid__val--target {
  color: #38bdf8;
  background: rgba(56, 189, 248, 0.1);
  padding: 1px 6px;
  border-radius: 4px;
  display: inline-block;
  width: fit-content;
}

/* Alert Banners */
.dt-sos-banner {
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 11.5px;
  line-height: 1.45;
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.dt-sos-banner--warning {
  background: rgba(234, 179, 8, 0.12);
  border: 1px solid rgba(234, 179, 8, 0.35);
  color: #fef08a;
}

.dt-sos-banner--danger {
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.35);
  color: #fca5a5;
}

.dt-sos-banner--info {
  background: rgba(56, 189, 248, 0.12);
  border: 1px solid rgba(56, 189, 248, 0.35);
  color: #bae6fd;
}

.dt-sos-banner--success {
  background: rgba(34, 197, 94, 0.12);
  border: 1px solid rgba(34, 197, 94, 0.35);
  color: #86efac;
}

/* Message Cards */
.dt-sos-msgcard {
  background: #1e293b;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dt-sos-msgcard__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.dt-sos-msgcard__title {
  font-size: 12px;
  font-weight: 700;
  color: #cbd5e1;
  display: flex;
  align-items: center;
  gap: 6px;
}

.dt-sos-msgcard__pill {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
  text-transform: uppercase;
}

.dt-sos-msgcard__pill--pending {
  background: rgba(148, 163, 184, 0.15);
  color: #cbd5e1;
  border: 1px solid rgba(148, 163, 184, 0.3);
}

.dt-sos-msgcard__pill--sent {
  background: rgba(34, 197, 94, 0.2);
  color: #4ade80;
  border: 1px solid #22c55e;
}

.dt-sos-msgcard__pill--preview {
  background: rgba(234, 179, 8, 0.15);
  color: #facc15;
  border: 1px solid #eab308;
}

.dt-sos-msgcard__pill--failed {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
  border: 1px solid #ef4444;
}

.dt-sos-msgcard__text {
  font-size: 12px;
  line-height: 1.5;
  color: #f1f5f9;
  background: rgba(15, 23, 42, 0.7);
  padding: 10px 12px;
  border-radius: 6px;
  border-left: 3px solid #ef4444;
  font-family: 'IBM Plex Sans', sans-serif;
  user-select: text;
}

.dt-sos-msgcard__status {
  font-size: 11px;
  color: #94a3b8;
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 2px;
  font-family: 'IBM Plex Mono', monospace;
}

/* Modal Footer */
.dt-sos-modal__foot {
  padding: 14px 20px;
  background: rgba(15, 23, 42, 0.95);
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}

.dt-sos-btn {
  padding: 9px 18px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  transition: all 0.15s ease;
  border: none;
}

.dt-sos-btn--cancel {
  background: rgba(148, 163, 184, 0.15);
  color: #cbd5e1;
  border: 1px solid rgba(148, 163, 184, 0.3);
}

.dt-sos-btn--cancel:hover {
  background: rgba(148, 163, 184, 0.25);
  color: #ffffff;
}

.dt-sos-btn--diag {
  background: rgba(14, 165, 233, 0.15);
  color: #38bdf8;
  border: 1px solid rgba(14, 165, 233, 0.4);
}

.dt-sos-btn--diag:hover:not(:disabled) {
  background: rgba(14, 165, 233, 0.25);
  border-color: #38bdf8;
  color: #ffffff;
}

.dt-sos-btn--single {
  background: rgba(245, 158, 11, 0.15);
  color: #fbbf24;
  border: 1px solid rgba(245, 158, 11, 0.4);
}

.dt-sos-btn--single:hover:not(:disabled) {
  background: rgba(245, 158, 11, 0.25);
  border-color: #f59e0b;
  color: #ffffff;
}

.dt-sos-btn--confirm {
  background: linear-gradient(135deg, #dc2626 0%, #b91c1c 100%);
  color: #ffffff;
  border: 1px solid #ef4444;
  box-shadow: 0 4px 14px rgba(220, 38, 38, 0.4);
}

.dt-sos-btn--confirm:hover:not(:disabled) {
  background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%);
  box-shadow: 0 6px 20px rgba(239, 68, 68, 0.6);
  transform: translateY(-1px);
}

.dt-sos-btn--confirm:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.dt-sos-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: dtSosSpin 0.7s linear infinite;
}

@keyframes dtSosSpin {
  to { transform: rotate(360deg); }
}

/* Recipient email input & disaster selector (same look as the grid values) */
.dt-sos-input {
  width: 100%;
  box-sizing: border-box;
  font-size: 12.5px;
  font-weight: 700;
  font-family: 'IBM Plex Mono', monospace;
  color: #38bdf8;
  background: rgba(56, 189, 248, 0.1);
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 4px;
  padding: 4px 6px;
  outline: none;
}

.dt-sos-input:focus {
  border-color: #38bdf8;
  box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
}

.dt-sos-input--invalid {
  border-color: #ef4444;
  color: #fca5a5;
}

select.dt-sos-input {
  color: #ef4444;
  background: rgba(239, 68, 68, 0.08);
  border-color: rgba(239, 68, 68, 0.35);
}

select.dt-sos-input option {
  background: #0f172a;
  color: #f8fafc;
}

.dt-sos-field-error {
  font-size: 10.5px;
  color: #f87171;
  min-height: 12px;
}
`;

const RECIPIENT_STORAGE_KEY = 'dt-sos-email-recipient';
const EMAIL_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

export class SosEmailModal {
  constructor(options = {}) {
    this.viewer = options.viewer || null;
    this.simulation = options.simulation || null;
    this.onOpenEmergencyPlan = options.onOpenEmergencyPlan || null;

    this.recipient = this._loadRecipient();
    this.disasterType = DEFAULT_SOS_DISASTER_TYPE;
    this.mode = 'TEST ONLY';
    this.isSending = false;
    this.currentContextPos = null;
    this.alertLocation = null;

    this._injectStyles();
    this._createDOM();
    this._bindEvents();
  }

  _injectStyles() {
    if (typeof document === 'undefined') return;
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }

  _createDOM() {
    if (typeof document === 'undefined') return;

    // 1. Right Click Context Menu Container
    this.contextMenu = document.createElement('div');
    this.contextMenu.className = 'dt-sos-context-menu';
    this.contextMenu.style.display = 'none';
    document.body.appendChild(this.contextMenu);

    // 2. Backdrop & Modal Container
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'dt-sos-backdrop';
    this.backdrop.style.display = 'none';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'SOS Email Test Alert Confirmation');
    document.body.appendChild(this.backdrop);
  }

  _bindEvents() {
    if (typeof document === 'undefined') return;

    // Close context menu on outside click or ESC
    document.addEventListener('click', (e) => {
      if (this.contextMenu && !this.contextMenu.contains(e.target)) {
        this.closeContextMenu();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeContextMenu();
        if (!this.isSending) this.close();
      }
    });

    // Close modal on backdrop click
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop && !this.isSending) {
        this.close();
      }
    });
  }

  _loadRecipient() {
    try {
      return window.localStorage.getItem(RECIPIENT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  }

  _saveRecipient(value) {
    try {
      window.localStorage.setItem(RECIPIENT_STORAGE_KEY, value);
    } catch {
      // Storage unavailable (private window); the field still works for this session.
    }
  }

  /**
   * Opens the right-click context menu at the specified screen coordinates.
   * @param {number} x Screen X
   * @param {number} y Screen Y
   * @param {Object} [contextData]
   */
  showContextMenu(x, y, contextData = {}) {
    if (!this.contextMenu) return;

    this.currentContextPos = { x, y, ...contextData };

    this.contextMenu.innerHTML = `
      <div class="dt-sos-context-menu__header">
        <span>🌊 Simulated Flood Marker</span>
      </div>
      <button type="button" class="dt-sos-context-menu__item dt-sos-context-menu__item--urgent" id="dtSosMenuSendBtn">
        🚨 <span>Send SOS (Email Test Alert)</span>
      </button>
      <button type="button" class="dt-sos-context-menu__item" id="dtSosMenuPlanBtn">
        📋 <span>View Emergency Response Plan</span>
      </button>
    `;

    // Calculate viewport bounds
    const menuWidth = 260;
    const menuHeight = 105;
    const left = Math.min(x, window.innerWidth - menuWidth - 10);
    const top = Math.min(y, window.innerHeight - menuHeight - 10);

    this.contextMenu.style.left = `${Math.max(10, left)}px`;
    this.contextMenu.style.top = `${Math.max(10, top)}px`;
    this.contextMenu.style.display = 'block';

    const sendBtn = this.contextMenu.querySelector('#dtSosMenuSendBtn');
    if (sendBtn) {
      sendBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeContextMenu();
        this.open({ location: this.currentContextPos, disasterType: 'flood' });
      });
    }

    const planBtn = this.contextMenu.querySelector('#dtSosMenuPlanBtn');
    if (planBtn) {
      planBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeContextMenu();
        if (typeof this.onOpenEmergencyPlan === 'function') {
          this.onOpenEmergencyPlan(this.currentContextPos);
        }
      });
    }
  }

  closeContextMenu() {
    if (this.contextMenu) {
      this.contextMenu.style.display = 'none';
    }
  }

  /**
   * Opens the SOS Email Test Confirmation Modal.
   * @param {{location?:{lon:number,lat:number}, disasterType?:string}} [options]
   */
  open(options = {}) {
    this.closeContextMenu();
    if (!this.backdrop) return;

    this.alertLocation = options.location && Number.isFinite(Number(options.location.lon)) && Number.isFinite(Number(options.location.lat))
      ? { lon: Number(options.location.lon), lat: Number(options.location.lat) }
      : null;
    const requested = options.disasterType || this.simulation?.activeScenario;
    this.disasterType = getSosTemplate(requested) ? String(requested).toLowerCase() : DEFAULT_SOS_DISASTER_TYPE;

    this.isSending = false;
    this._renderConfirmationView();
    this.backdrop.style.display = 'flex';
  }

  close() {
    if (this.backdrop) {
      this.backdrop.style.display = 'none';
    }
  }

  _renderConfirmationView() {
    const t = getSosTemplate(this.disasterType);
    const options = Object.values(SOS_DISASTER_TYPES)
      .map((d) => `<option value="${d.id}" ${d.id === t.id ? 'selected' : ''}>${this._escape(d.label)} (Simulated)</option>`)
      .join('');

    this.backdrop.innerHTML = `
      <div class="dt-sos-modal">
        <!-- Modal Header -->
        <div class="dt-sos-modal__head">
          <div class="dt-sos-modal__title-group">
            <div class="dt-sos-modal__title">
              <span>🚨 Send Emergency SOS Email</span>
              <span class="dt-sos-modal__badge">TEST ONLY</span>
            </div>
            <div class="dt-sos-modal__subtitle">
              Puducherry AI Swarm Digital Twin Emergency Decision Support
            </div>
          </div>
          <button class="dt-sos-modal__close" id="dtSosCloseBtn" title="Close Dialog">✕</button>
        </div>

        <!-- Modal Body -->
        <div class="dt-sos-modal__body">
          <!-- Important Notice -->
          <div class="dt-sos-banner dt-sos-banner--warning">
            <span style="font-size:16px;">⚠️</span>
            <div>
              <b>TEST ONLY SIMULATION:</b> This feature is strictly configured for demonstration and test verification.
              No email will be sent automatically. Sending requires your explicit confirmation below.
            </div>
          </div>

          <!-- Configuration Grid -->
          <div class="dt-sos-grid">
            <div class="dt-sos-grid__cell">
              <label class="dt-sos-grid__label" for="dtSosRecipientInput">Recipient Email Address:</label>
              <input type="email" class="dt-sos-input" id="dtSosRecipientInput" placeholder="name@example.com"
                autocomplete="email" spellcheck="false" maxlength="254" value="${this._escape(this.recipient)}">
              <span class="dt-sos-field-error" id="dtSosRecipientError"></span>
            </div>
            <div class="dt-sos-grid__cell">
              <span class="dt-sos-grid__label">Delivery Method:</span>
              <span class="dt-sos-grid__val">Email (SMTP)</span>
            </div>
            <div class="dt-sos-grid__cell">
              <label class="dt-sos-grid__label" for="dtSosDisasterSelect">Disaster Type:</label>
              <select class="dt-sos-input" id="dtSosDisasterSelect">${options}</select>
            </div>
            <div class="dt-sos-grid__cell">
              <span class="dt-sos-grid__label">Email Content:</span>
              <span class="dt-sos-grid__val">1 Email (Alert + Safety)</span>
            </div>
          </div>

          <!-- Dynamic Status Notification Container -->
          <div id="dtSosDynamicStatus"></div>

          <!-- Diagnostic Results Box -->
          <div id="dtSosDiagBox" style="display:none;margin-bottom:12px;"></div>

          <!-- Section 1 Preview -->
          <div class="dt-sos-msgcard" id="dtSosMsgCard1">
            <div class="dt-sos-msgcard__head">
              <div class="dt-sos-msgcard__title">
                <span id="dtSosMsgTitle1">📧 Alert Details — ${this._escape(t.label)} Emergency Test</span>
              </div>
              <span class="dt-sos-msgcard__pill dt-sos-msgcard__pill--pending" id="dtSosPill1">Pending Confirmation</span>
            </div>
            <div class="dt-sos-msgcard__text" id="dtSosMsgText1">${this._escape(t.alertText)}</div>
            <div class="dt-sos-msgcard__status" id="dtSosStatus1">
              <span>Recipient: <span class="dtSosRecipientEcho">${this._escape(this.recipient || '—')}</span></span>
              <span>Status: Awaiting user confirmation</span>
            </div>
          </div>

          <!-- Section 2 Preview -->
          <div class="dt-sos-msgcard" id="dtSosMsgCard2">
            <div class="dt-sos-msgcard__head">
              <div class="dt-sos-msgcard__title">
                <span id="dtSosMsgTitle2">📧 Safety Instructions — ${this._escape(t.label)} Safety Test</span>
              </div>
              <span class="dt-sos-msgcard__pill dt-sos-msgcard__pill--pending" id="dtSosPill2">Pending Confirmation</span>
            </div>
            <div class="dt-sos-msgcard__text" id="dtSosMsgText2">${this._escape(t.safetyText)}</div>
            <div class="dt-sos-msgcard__status" id="dtSosStatus2">
              <span>Recipient: <span class="dtSosRecipientEcho">${this._escape(this.recipient || '—')}</span></span>
              <span>Status: Awaiting user confirmation</span>
            </div>
          </div>
        </div>

        <!-- Modal Footer -->
        <div class="dt-sos-modal__foot" style="flex-wrap: wrap; justify-content: space-between; gap: 8px;">
          <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="dt-sos-btn dt-sos-btn--diag" id="dtSosDiagBtn" title="Check SMTP settings, connection and login without sending an email">
              🔍 SMTP Diagnostic
            </button>
            <button type="button" class="dt-sos-btn dt-sos-btn--single" id="dtSosSingleBtn" title="Send exactly 1 short verification email after confirmation">
              📨 Send 1 Test Email
            </button>
          </div>
          <div style="display: flex; gap: 8px;">
            <button type="button" class="dt-sos-btn dt-sos-btn--cancel" id="dtSosCancelBtn">
              Cancel
            </button>
            <button type="button" class="dt-sos-btn dt-sos-btn--confirm" id="dtSosConfirmBtn">
              🚨 Confirm and Send Email
            </button>
          </div>
        </div>
      </div>
    `;

    // Wire Buttons & Fields
    const closeBtn = this.backdrop.querySelector('#dtSosCloseBtn');
    const cancelBtn = this.backdrop.querySelector('#dtSosCancelBtn');
    const confirmBtn = this.backdrop.querySelector('#dtSosConfirmBtn');
    const diagBtn = this.backdrop.querySelector('#dtSosDiagBtn');
    const singleBtn = this.backdrop.querySelector('#dtSosSingleBtn');
    const recipientInput = this.backdrop.querySelector('#dtSosRecipientInput');
    const disasterSelect = this.backdrop.querySelector('#dtSosDisasterSelect');

    if (closeBtn) closeBtn.addEventListener('click', () => this.close());
    if (cancelBtn) cancelBtn.addEventListener('click', () => this.close());
    if (confirmBtn) confirmBtn.addEventListener('click', () => this._handleSend('alert'));
    if (diagBtn) diagBtn.addEventListener('click', () => this._handleRunDiagnostic());
    if (singleBtn) singleBtn.addEventListener('click', () => this._handleSend('verification'));
    if (recipientInput) {
      recipientInput.addEventListener('input', () => {
        this.recipient = recipientInput.value.trim();
        this._saveRecipient(this.recipient);
        this.backdrop.querySelectorAll('.dtSosRecipientEcho').forEach((el) => { el.textContent = this.recipient || '—'; });
        if (this.recipient && EMAIL_PATTERN.test(this.recipient)) this._setRecipientError('');
      });
      recipientInput.addEventListener('blur', () => this._validateRecipient());
    }
    if (disasterSelect) {
      disasterSelect.addEventListener('change', () => this._applyDisasterType(disasterSelect.value));
    }

    // Check SMTP configuration dynamically on opening
    this._checkGatewayStatus();
  }

  _applyDisasterType(type) {
    const t = getSosTemplate(type);
    if (!t) return;
    this.disasterType = t.id;
    const set = (id, text) => {
      const el = this.backdrop?.querySelector(id);
      if (el) el.textContent = text;
    };
    set('#dtSosMsgTitle1', `📧 Alert Details — ${t.label} Emergency Test`);
    set('#dtSosMsgText1', t.alertText);
    set('#dtSosMsgTitle2', `📧 Safety Instructions — ${t.label} Safety Test`);
    set('#dtSosMsgText2', t.safetyText);
  }

  _setRecipientError(message) {
    const input = this.backdrop?.querySelector('#dtSosRecipientInput');
    const err = this.backdrop?.querySelector('#dtSosRecipientError');
    if (input) input.classList.toggle('dt-sos-input--invalid', Boolean(message));
    if (err) err.textContent = message;
  }

  /** @returns {string} the valid recipient, or '' after showing an inline error */
  _validateRecipient() {
    const value = (this.recipient || '').trim();
    if (!value) {
      this._setRecipientError('Enter the recipient email address.');
      return '';
    }
    if (value.length > 254 || !EMAIL_PATTERN.test(value)) {
      this._setRecipientError('Enter one valid email address, e.g. name@example.com.');
      return '';
    }
    this._setRecipientError('');
    return value;
  }

  async _checkGatewayStatus() {
    try {
      const res = await fetch('/api/sos/email/status');
      const data = await res.json();
      const statusContainer = this.backdrop?.querySelector('#dtSosDynamicStatus');
      if (!statusContainer) return;

      if (!data.isConfigured) {
        const fields = [...(data.missing || []), ...(data.invalid || []).map((i) => i.key)];
        const invalidLines = (data.invalid || []).map((i) => `<div>• <b>${this._escape(i.key)}</b>: ${this._escape(i.reason)}</div>`).join('');
        statusContainer.innerHTML = `
          <div class="dt-sos-banner dt-sos-banner--warning">
            <span style="font-size:18px;">⚠️</span>
            <div>
              <b style="color:#fde047;">SMTP EMAIL NOT CONFIGURED:</b> The backend has no complete SMTP configuration.<br>
              <div style="margin-top:4px;font-size:11px;color:#cbd5e1;">
                ${data.missing?.length ? `Missing in <code>.env</code>: <b>${this._escape(data.missing.join(', '))}</b>` : ''}
                ${invalidLines}
              </div>
              <div style="margin-top:6px;font-size:10.5px;color:#94a3b8;line-height:1.4;">
                Fill ${this._escape(fields.join(', '))} in <code>.env</code> and save it (no restart needed), then click <b>SMTP Diagnostic</b>.
                You can still click <b>"Confirm and Send Email"</b> to validate the request — nothing is sent while SMTP is not configured.
              </div>
            </div>
          </div>
        `;
      } else {
        statusContainer.innerHTML = `
          <div class="dt-sos-banner dt-sos-banner--success">
            <span style="font-size:18px;">🟢</span>
            <div>
              <b style="color:#86efac;">SMTP SETTINGS LOADED:</b> <b>${this._escape(`${data.settings.host}:${data.settings.port}`)}</b>
              (${this._escape(data.settings.tlsMode)}), from <b>${this._escape(data.settings.fromEmail)}</b>.<br>
              <span style="font-size:11px;color:#cbd5e1;">Click <b>SMTP Diagnostic</b> to verify the login before sending.</span>
            </div>
          </div>
        `;
      }
    } catch {
      // Non-fatal status check
    }
  }

  async _handleRunDiagnostic() {
    const diagBtn = this.backdrop?.querySelector('#dtSosDiagBtn');
    const diagBox = this.backdrop?.querySelector('#dtSosDiagBox');
    if (!diagBox) return;

    if (diagBtn) {
      diagBtn.disabled = true;
      diagBtn.innerHTML = `<div class="dt-sos-spinner"></div><span>Diagnosing...</span>`;
    }

    try {
      const res = await fetch('/api/sos/email/diagnostic');
      const d = await res.json();
      diagBox.style.display = 'block';

      const ok = d.status === 'configured' && d.connection?.success;
      const notConfigured = d.status === 'missing_configuration' || d.status === 'invalid_configuration';
      const statusColor = ok ? '#4ade80' : (notConfigured ? '#facc15' : '#f87171');
      const statusIcon = ok ? '✅' : (notConfigured ? '⚠️' : '❌');
      const vars = d.variables || {};
      const formatBool = (b) => b ? '<span style="color:#4ade80;font-weight:700;">YES</span>' : '<span style="color:#f87171;font-weight:700;">NO</span>';
      const varLine = (key, note = '') => `<div>• ${key}: Loaded: ${formatBool(vars[key]?.exists)} | Valid: ${formatBool(vars[key]?.validFormat)}${note}</div>`;

      diagBox.innerHTML = `
        <div style="background:rgba(15,23,42,0.92);border:1px solid rgba(14,165,233,0.4);border-radius:8px;padding:12px;font-size:11.5px;color:#e2e8f0;font-family:'IBM Plex Sans',sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,0.1);padding-bottom:6px;margin-bottom:8px;">
            <b style="color:#38bdf8;font-size:12px;">🔍 Backend SMTP Email Diagnostic Report</b>
            <span style="color:${statusColor};font-weight:700;">${statusIcon} ${this._escape(d.status || 'unknown')}</span>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <div>
              <span style="color:#94a3b8;font-size:10.5px;">.env File Location:</span><br>
              <code style="font-size:10px;word-break:break-all;">${this._escape(d.envPath || '')}</code><br>
              <span style="font-size:10.5px;">File Exists on Disk: <b>${formatBool(d.envFileExists)}</b></span>
            </div>
            <div>
              <span style="color:#94a3b8;font-size:10.5px;">SMTP Server:</span> <b>${this._escape(d.settings?.host ? `${d.settings.host}:${d.settings.port}` : '—')}</b><br>
              <span style="color:#94a3b8;font-size:10.5px;">TLS Mode:</span> <b>${this._escape(d.settings?.tlsMode || '—')}</b><br>
              <span style="color:#94a3b8;font-size:10.5px;">From:</span> <b>${this._escape(d.settings?.fromEmail || '—')}</b>
            </div>
          </div>

          <div style="background:rgba(2,6,23,0.6);border-radius:6px;padding:8px;margin-bottom:8px;font-family:'IBM Plex Mono',monospace;font-size:11px;">
            <div style="color:#94a3b8;font-weight:700;margin-bottom:4px;">Loaded Backend SMTP Variables (values hidden):</div>
            ${varLine('SMTP_HOST')}
            ${varLine('SMTP_PORT')}
            ${varLine('SMTP_USERNAME')}
            ${varLine('SMTP_PASSWORD')}
            ${varLine('SMTP_FROM_EMAIL')}
            ${varLine('SMTP_USE_TLS', vars.SMTP_USE_TLS?.defaulted ? ' (not set — defaults to true)' : '')}
          </div>

          <div style="background:rgba(2,6,23,0.6);border-radius:6px;padding:8px;margin-bottom:8px;font-size:11px;">
            <b style="color:#cbd5e1;">SMTP Connection & Login Test (no email sent):</b><br>
            ${d.connection?.attempted
              ? (d.connection.success
                  ? `<span style="color:#4ade80;">✓ Connected and authenticated</span> (${this._escape(d.connection.tlsMode)})`
                  : `<span style="color:#f87171;">✗ ${this._escape(d.connection.errorCategory)}${d.connection.errorCode ? ` (code ${this._escape(String(d.connection.errorCode))})` : ''}</span>${d.connection.smtpResponse ? `<br><span style="color:#94a3b8;">Server said:</span> <code>${this._escape(d.connection.smtpResponse)}</code>` : ''}`)
              : `<span style="color:#94a3b8;">Not attempted (SMTP settings incomplete).</span>`}
          </div>

          ${(d.envWarnings || []).length ? `
          <div style="background:rgba(2,6,23,0.6);border-radius:6px;padding:8px;margin-bottom:8px;font-size:11px;color:#fde68a;line-height:1.4;">
            ${d.envWarnings.map((w) => `<div>• ${this._escape(w)}</div>`).join('')}
          </div>` : ''}

          <div style="font-size:11px;color:#fde047;border-left:3px solid #f59e0b;padding-left:8px;line-height:1.4;">
            <b>Diagnostic Summary:</b> ${this._escape(d.diagnosticSummary || '')}
            ${d.correctiveAction ? `<br><b>Fix:</b> ${this._escape(d.correctiveAction)}` : ''}
          </div>
        </div>
      `;
    } catch (err) {
      diagBox.style.display = 'block';
      diagBox.innerHTML = `
        <div class="dt-sos-banner dt-sos-banner--danger">
          <span>❌</span>
          <div><b>Diagnostic Failed:</b> ${this._escape(err.message)}</div>
        </div>
      `;
    } finally {
      if (diagBtn) {
        diagBtn.disabled = false;
        diagBtn.innerHTML = `🔍 Run SMTP Diagnostic`;
      }
    }
  }

  /**
   * Sends ONE email after a browser confirmation dialog.
   * @param {'alert'|'verification'} kind
   */
  async _handleSend(kind) {
    if (this.isSending) return;

    const recipient = this._validateRecipient();
    if (!recipient) {
      this.backdrop?.querySelector('#dtSosRecipientInput')?.focus();
      return;
    }

    const t = getSosTemplate(this.disasterType);
    const confirmMsg = kind === 'verification'
      ? `Send 1 TEST verification email to ${recipient}?\n\nMessage: "${SOS_VERIFICATION_EMAIL_TEXT}"`
      : `Send 1 SOS email to ${recipient}?\n\nDisaster: ${t.label} (Simulated)\nContents: alert details + safety instructions\n\nThe email is clearly labelled TEST ONLY — not a real emergency.`;
    if (!window.confirm(confirmMsg)) return;

    this.isSending = true;
    const btnId = kind === 'verification' ? '#dtSosSingleBtn' : '#dtSosConfirmBtn';
    const buttons = ['#dtSosSingleBtn', '#dtSosConfirmBtn', '#dtSosDiagBtn', '#dtSosCancelBtn']
      .map((id) => this.backdrop?.querySelector(id))
      .filter(Boolean);
    const activeBtn = this.backdrop?.querySelector(btnId);
    const activeBtnHtml = activeBtn?.innerHTML;
    buttons.forEach((b) => { b.disabled = true; });
    if (activeBtn) activeBtn.innerHTML = `<div class="dt-sos-spinner"></div><span>Contacting SMTP server...</span>`;

    try {
      const res = await fetch('/api/sos/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient,
          disasterType: this.disasterType,
          kind,
          confirmed: true,
          location: this.alertLocation,
        }),
      });
      const data = await res.json();
      this._renderSendResult(data, kind);
    } catch (err) {
      const dynStatus = this.backdrop?.querySelector('#dtSosDynamicStatus');
      if (dynStatus) {
        dynStatus.innerHTML = `
          <div class="dt-sos-banner dt-sos-banner--danger">
            <span>❌</span>
            <div><b>Network / Backend Error:</b> Failed to reach the SOS email endpoint.<br><small>${this._escape(err.message)}</small></div>
          </div>
        `;
      }
    } finally {
      this.isSending = false;
      buttons.forEach((b) => { b.disabled = false; });
      if (activeBtn) activeBtn.innerHTML = activeBtnHtml;
    }
  }

  _renderSendResult(data, kind) {
    const dynStatus = this.backdrop?.querySelector('#dtSosDynamicStatus');
    const status = data.requestStatus;
    const what = kind === 'verification' ? 'TEST VERIFICATION EMAIL' : 'SOS EMAIL';

    if (dynStatus) {
      let cls = 'dt-sos-banner--danger';
      let icon = '❌';
      let headline = `${what} NOT SENT`;
      if (status === 'accepted_by_smtp') {
        cls = 'dt-sos-banner--success';
        icon = '✅';
        headline = `${what} ACCEPTED BY SMTP SERVER — inbox delivery not confirmed`;
      } else if (status === 'rejected') {
        headline = `${what} REJECTED BY SMTP SERVER`;
      } else if (status === 'failed') {
        headline = `${what} FAILED`;
      } else if (data.mode === 'NOT_CONFIGURED') {
        cls = 'dt-sos-banner--warning';
        icon = '⚠️';
        headline = 'SMTP EMAIL NOT CONFIGURED — nothing was sent';
      }

      dynStatus.innerHTML = `
        <div class="dt-sos-banner ${cls}">
          <span style="font-size:18px;">${icon}</span>
          <div style="flex:1;min-width:0;">
            <b>${headline}</b>
            ${data.summary ? this._renderResultSummary(data.summary) : `<br>${this._escape(data.error || 'Unknown error')}`}
          </div>
        </div>
      `;
    }

    // The two cards preview the sections of the SOS alert email; a verification email leaves them untouched.
    if (kind !== 'alert') return;
    const pill = {
      accepted_by_smtp: ['dt-sos-msgcard__pill--sent', 'Accepted by SMTP'],
      rejected: ['dt-sos-msgcard__pill--failed', 'Rejected ✗'],
      failed: ['dt-sos-msgcard__pill--failed', 'Failed ✗'],
    }[status] || ['dt-sos-msgcard__pill--preview', data.mode === 'NOT_CONFIGURED' ? 'Not Sent — SMTP Not Configured' : 'Not Sent'];
    const line = status === 'accepted_by_smtp'
      ? '<span style="color:#38bdf8;font-weight:700;">● Accepted by the SMTP server (not a delivery confirmation)</span>'
      : `<span style="color:${status ? '#f87171' : '#facc15'};font-weight:700;">● ${this._escape(pill[1])}</span>`;

    [1, 2].forEach((i) => {
      const p = this.backdrop?.querySelector(`#dtSosPill${i}`);
      const s = this.backdrop?.querySelector(`#dtSosStatus${i}`);
      if (p) {
        p.className = `dt-sos-msgcard__pill ${pill[0]}`;
        p.textContent = pill[1];
      }
      if (s) {
        s.innerHTML = `
          ${line}
          <span>Recipient: <b>${this._escape(data.recipient || this.recipient)}</b></span>
          ${data.messageId ? `<span>Message-ID: <b style="font-size:11px;color:#f8fafc;">${this._escape(data.messageId)}</b></span>` : ''}
          <span>Timestamp: ${new Date().toLocaleTimeString()}</span>
        `;
      }
    });
  }

  /**
   * Compact result table shown under every send attempt. Values come from the backend `summary`
   * block; credentials are never part of it.
   */
  _renderResultSummary(s) {
    if (!s) return '';
    const configText = {
      configured: '<span style="color:#4ade80;">Configured</span>',
      missing_configuration: '<span style="color:#facc15;">Missing SMTP settings</span>',
      invalid_configuration: '<span style="color:#facc15;">Invalid SMTP settings</span>',
    }[s.configuration] || this._escape(s.configuration || '—');
    const requestText = {
      accepted_by_smtp: '<span style="color:#38bdf8;">Accepted by SMTP server</span>',
      rejected: '<span style="color:#f87171;">Rejected by SMTP server</span>',
      failed: '<span style="color:#f87171;">Failed</span>',
      not_sent: '<span style="color:#facc15;">Not sent</span>',
    }[s.requestStatus] || this._escape(s.requestStatus);
    const row = (label, value) => `<div style="color:#94a3b8;">${label}</div><div style="word-break:break-word;">${value}</div>`;

    return `
      <div style="display:grid;grid-template-columns:max-content 1fr;gap:3px 10px;margin-top:6px;font-size:11px;line-height:1.45;">
        ${row('Provider', `<b>${this._escape(s.provider)}</b>`)}
        ${row('Configuration', configText)}
        ${row('Request status', requestText)}
        ${row('Message-ID', s.messageId ? `<code style="color:#f8fafc;">${this._escape(s.messageId)}</code>` : '—')}
        ${s.smtpResponse ? row('SMTP response', `<code>${this._escape(s.smtpResponse)}</code>`) : ''}
        ${row('Delivery', this._escape(s.delivery || '—'))}
        ${s.errorDetails ? row('Error', `<span style="color:#fca5a5;">${this._escape(s.errorDetails)}${s.errorCode ? ` (code ${this._escape(String(s.errorCode))})` : ''}</span>`) : ''}
        ${s.correctiveAction ? row('Fix', `<span style="color:#fde047;">${this._escape(s.correctiveAction)}</span>`) : ''}
      </div>
    `;
  }

  _escape(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
