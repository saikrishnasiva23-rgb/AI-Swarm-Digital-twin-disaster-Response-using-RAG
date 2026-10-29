/**
 * DisasterHelpChatbot — Floating Multilingual Emergency Decision & Voice Assistant.
 *
 * Capabilities:
 * - Public-facing name: "Disaster Help Assistant" (Never displays the technical term "RAG").
 * - Supports 3 languages: English, Tamil script (தமிழ்), and Tanglish (Romanized conversational Tamil).
 * - Language selector: [🌐 Auto] [English] [தமிழ்] [Tanglish] with auto-detection.
 * - Dynamic suggested question chips tailored to each language.
 * - Voice Assistant with Microphone Input (Speech-to-Text via Web Speech API):
 *   * Live speech preview in input box before sending
 *   * Visual pulsating recording indicator & Stop Listening control
 *   * Graceful text-input fallback if mic permission is denied or unsupported
 * - Text-to-Speech (TTS via Web Speech API):
 *   * Speaker button beside each assistant message with Play/Stop toggle
 *   * Natural Tamil voice (ta-IN) for Tamil responses, Indian/English voice for Tanglish & English
 * - Verified Puducherry & National Emergency Contacts (112, 1070, 1077, 108, 101, 100, WhatsApp +91 9488981070)
 * - Clickable [📍 Locate on Map] buttons flying Cesium camera to nearby hospitals/fire stations.
 * - Responsive on desktop and mobile.
 */
import * as Cesium from 'cesium';
import { PUDUCHERRY_EMERGENCY_CONTACTS } from '../config/emergencyContacts.js';
import { disasterChatBackend } from '../api/disasterChatBackend.js';
import {
  detectLanguage,
  LOCALIZED_HEADINGS,
  LOCALIZED_SUGGESTIONS,
  getLocalizedContacts,
} from '../rag/multilingualEngine.js';

const STYLE_ID = 'dt-disaster-help-chatbot-style';

const CSS = `
/* Floating Action Button */
.dt-chatfab {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 45;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 18px 10px 14px;
  background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
  border: 1.5px solid rgba(56, 189, 248, 0.7);
  border-radius: 9999px;
  color: #ffffff;
  font: 600 13px/1 'IBM Plex Sans', -apple-system, sans-serif;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(2, 132, 199, 0.45), 0 0 16px rgba(56, 189, 248, 0.3);
  transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  user-select: none;
}
.dt-chatfab:hover {
  transform: translateY(-2px) scale(1.03);
  box-shadow: 0 12px 30px rgba(2, 132, 199, 0.6), 0 0 24px rgba(56, 189, 248, 0.5);
  background: linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%);
}
.dt-chatfab:active {
  transform: translateY(0) scale(0.98);
}
.dt-chatfab__icon-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  background: rgba(255, 255, 255, 0.18);
  border-radius: 50%;
}
.dt-chatfab__badge {
  position: absolute;
  top: -2px;
  right: -2px;
  width: 9px;
  height: 9px;
  background: #22c55e;
  border: 2px solid #0369a1;
  border-radius: 50%;
  animation: dt-pulse-dot 2s infinite;
}
@keyframes dt-pulse-dot {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.3); opacity: 0.8; }
}
.dt-chatfab__label {
  font-size: 13px;
  letter-spacing: 0.02em;
}

/* Chatbot Panel Modal */
.dt-chatpanel {
  position: fixed;
  right: 20px;
  bottom: 76px;
  width: 450px;
  max-width: calc(100vw - 32px);
  height: 620px;
  max-height: calc(100vh - 96px);
  z-index: 46;
  display: flex;
  flex-direction: column;
  background: rgba(6, 16, 36, 0.96);
  border: 1px solid rgba(56, 189, 248, 0.45);
  border-radius: 14px;
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.75), inset 0 0 0 1px rgba(255, 255, 255, 0.06);
  color: #e2f2ff;
  font: 12px/1.45 'IBM Plex Sans', -apple-system, sans-serif;
  overflow: hidden;
  transition: opacity 0.25s ease, transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);
  transform-origin: bottom right;
}
.dt-chatpanel--hidden {
  opacity: 0;
  pointer-events: none;
  transform: translateY(16px) scale(0.96);
}

/* Header */
.dt-chatpanel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px 8px;
  background: rgba(10, 24, 52, 0.94);
  border-bottom: 1px solid rgba(56, 189, 248, 0.25);
}
.dt-chatpanel__brand {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dt-chatpanel__brand-icon {
  font-size: 18px;
}
.dt-chatpanel__title-box {
  display: flex;
  flex-direction: column;
}
.dt-chatpanel__title {
  font: 700 13px/1.1 'Rajdhani', sans-serif;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #38bdf8;
}
.dt-chatpanel__subtitle {
  font-size: 10px;
  color: #94a3b8;
  margin-top: 1px;
}
.dt-chatpanel__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dt-chatpanel__btn-112 {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: #dc2626;
  color: #fff;
  border: 1px solid #ef4444;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 10.5px;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
  transition: background 0.15s;
}
.dt-chatpanel__btn-112:hover {
  background: #b91c1c;
}
.dt-chatpanel__btn-close {
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 17px;
  line-height: 1;
  padding: 4px 6px;
  cursor: pointer;
  border-radius: 4px;
  transition: all 0.15s;
}
.dt-chatpanel__btn-close:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.1);
}

/* Language Selector Bar */
.dt-chatpanel__lang-bar {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  background: rgba(8, 22, 48, 0.95);
  border-bottom: 1px solid rgba(56, 189, 248, 0.2);
}
.dt-chatpanel__lang-label {
  font-size: 10px;
  font-weight: 700;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-right: 2px;
}
.dt-chatpanel__lang-btn {
  background: rgba(15, 34, 68, 0.8);
  border: 1px solid rgba(56, 189, 248, 0.25);
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 10.5px;
  font-weight: 600;
  color: #bae6fd;
  cursor: pointer;
  transition: all 0.15s;
}
.dt-chatpanel__lang-btn:hover {
  background: rgba(2, 132, 199, 0.3);
  border-color: #38bdf8;
  color: #fff;
}
.dt-chatpanel__lang-btn--active {
  background: #0284c7 !important;
  border-color: #38bdf8 !important;
  color: #ffffff !important;
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.4);
}

/* Quick Contacts Strip */
.dt-chatpanel__contacts-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: rgba(7, 18, 38, 0.85);
  border-bottom: 1px solid rgba(56, 189, 248, 0.15);
  overflow-x: auto;
  white-space: nowrap;
  scrollbar-width: thin;
}
.dt-chatpanel__contact-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 6px;
  background: rgba(15, 34, 68, 0.9);
  border: 1px solid rgba(56, 189, 248, 0.3);
  color: #e0f2fe;
  font-size: 10px;
  font-weight: 600;
  text-decoration: none;
  transition: all 0.15s;
}
.dt-chatpanel__contact-chip:hover {
  background: rgba(2, 132, 199, 0.35);
  border-color: #38bdf8;
  color: #ffffff;
}
.dt-chatpanel__contact-chip--wa {
  border-color: rgba(34, 197, 94, 0.4);
  color: #86efac;
}
.dt-chatpanel__contact-chip--wa:hover {
  background: rgba(34, 197, 94, 0.25);
  border-color: #4ade80;
  color: #ffffff;
}

/* Suggested Question Chips */
.dt-chatpanel__chips-wrap {
  display: flex;
  flex-direction: column;
  padding: 8px 10px 6px;
  background: rgba(6, 15, 32, 0.6);
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  gap: 4px;
}
.dt-chatpanel__chips-label {
  font-size: 9.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #38bdf8;
}
.dt-chatpanel__chips-list {
  display: flex;
  gap: 5px;
  overflow-x: auto;
  padding-bottom: 3px;
  scrollbar-width: none;
}
.dt-chatpanel__chips-list::-webkit-scrollbar { display: none; }
.dt-chatpanel__chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 9999px;
  background: rgba(14, 34, 68, 0.85);
  border: 1px solid rgba(56, 189, 248, 0.25);
  color: #bae6fd;
  font-size: 10.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.dt-chatpanel__chip:hover {
  background: rgba(2, 132, 199, 0.4);
  border-color: #38bdf8;
  color: #ffffff;
  transform: translateY(-1px);
}

/* Messages History */
.dt-chatpanel__messages {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  scrollbar-width: thin;
  scrollbar-color: rgba(56, 189, 248, 0.3) transparent;
}
.dt-chatpanel__msg {
  display: flex;
  flex-direction: column;
  max-width: 90%;
  animation: dt-fade-in 0.2s ease;
}
@keyframes dt-fade-in {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
.dt-chatpanel__msg--user {
  align-self: flex-end;
}
.dt-chatpanel__msg--assistant {
  align-self: flex-start;
  max-width: 95%;
}
.dt-chatpanel__msg-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 3px;
}
.dt-chatpanel__sender {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.03em;
}
.dt-chatpanel__msg--user .dt-chatpanel__sender {
  color: #93c5fd;
  text-align: right;
}
.dt-chatpanel__msg--assistant .dt-chatpanel__sender {
  color: #38bdf8;
}

/* Text-to-Speech Speaker Button */
.dt-chat__speak-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: rgba(2, 132, 199, 0.2);
  border: 1px solid rgba(56, 189, 248, 0.4);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 9.5px;
  font-weight: 600;
  color: #7dd3fc;
  cursor: pointer;
  transition: all 0.15s;
}
.dt-chat__speak-btn:hover {
  background: rgba(2, 132, 199, 0.5);
  color: #fff;
  border-color: #38bdf8;
}
.dt-chat__speak-btn--speaking {
  background: #0284c7 !important;
  color: #fff !important;
  animation: dt-pulse-speak 1s infinite alternate;
}
@keyframes dt-pulse-speak {
  from { opacity: 0.8; }
  to { opacity: 1; transform: scale(1.04); }
}

.dt-chatpanel__bubble {
  padding: 10px 13px;
  border-radius: 10px;
  line-height: 1.45;
  font-size: 11.5px;
  user-select: text;
}
.dt-chatpanel__msg--user .dt-chatpanel__bubble {
  background: linear-gradient(135deg, #0369a1 0%, #0284c7 100%);
  color: #ffffff;
  border-bottom-right-radius: 2px;
  border: 1px solid rgba(56, 189, 248, 0.3);
}
.dt-chatpanel__msg--assistant .dt-chatpanel__bubble {
  background: rgba(11, 26, 52, 0.9);
  color: #e2f2ff;
  border-bottom-left-radius: 2px;
  border: 1px solid rgba(56, 189, 248, 0.2);
}

/* Citations & Sources */
.dt-chatpanel__sources {
  margin-top: 8px;
  padding: 6px 10px;
  background: rgba(5, 12, 28, 0.7);
  border-left: 2px solid #38bdf8;
  border-radius: 0 6px 6px 0;
  font-size: 10px;
  color: #94a3b8;
}
.dt-chatpanel__sources-title {
  font-weight: 700;
  color: #7dd3fc;
  margin-bottom: 3px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.dt-chatpanel__source-link {
  color: #38bdf8;
  text-decoration: none;
}
.dt-chatpanel__source-link:hover {
  text-decoration: underline;
  color: #7dd3fc;
}

/* Locate on Map Button in Chat */
.dt-chat__locate-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: rgba(2, 132, 199, 0.25);
  border: 1px solid rgba(56, 189, 248, 0.5);
  border-radius: 5px;
  padding: 4px 8px;
  font-size: 10.5px;
  font-weight: 600;
  color: #38bdf8;
  cursor: pointer;
  margin-top: 3px;
  transition: all 0.15s;
}
.dt-chat__locate-btn:hover {
  background: rgba(2, 132, 199, 0.6);
  border-color: #38bdf8;
  color: #ffffff;
}

/* Voice Listening Banner */
.dt-chatpanel__voice-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: rgba(220, 38, 38, 0.2);
  border: 1px solid rgba(239, 68, 68, 0.5);
  border-radius: 8px;
  margin: 0 12px 6px;
  font-size: 11px;
  color: #fca5a5;
  animation: dt-fade-in 0.2s ease;
}
.dt-chatpanel__voice-pulse {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #ef4444;
  box-shadow: 0 0 8px #ef4444;
  animation: dt-pulse-dot 1s infinite;
}
.dt-chatpanel__voice-stop {
  background: #dc2626;
  border: 1px solid #ef4444;
  color: #fff;
  border-radius: 4px;
  padding: 3px 8px;
  font-size: 10px;
  font-weight: 700;
  cursor: pointer;
}

/* Loading Indicator */
.dt-chatpanel__loading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: rgba(11, 26, 52, 0.85);
  border: 1px solid rgba(56, 189, 248, 0.2);
  border-radius: 8px;
  color: #7dd3fc;
  font-size: 11px;
}
.dt-chatpanel__dots {
  display: flex;
  gap: 4px;
}
.dt-chatpanel__dot {
  width: 6px;
  height: 6px;
  background: #38bdf8;
  border-radius: 50%;
  animation: dt-bounce 1.4s infinite ease-in-out both;
}
.dt-chatpanel__dot:nth-child(1) { animation-delay: -0.32s; }
.dt-chatpanel__dot:nth-child(2) { animation-delay: -0.16s; }
@keyframes dt-bounce {
  0%, 80%, 100% { transform: scale(0); opacity: 0.4; }
  40% { transform: scale(1); opacity: 1; }
}

/* Input Bar */
.dt-chatpanel__input-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  background: rgba(10, 24, 52, 0.95);
  border-top: 1px solid rgba(56, 189, 248, 0.25);
}
.dt-chatpanel__mic-btn {
  background: rgba(14, 34, 68, 0.9);
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 8px;
  color: #7dd3fc;
  padding: 8px 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
}
.dt-chatpanel__mic-btn:hover {
  background: rgba(2, 132, 199, 0.4);
  border-color: #38bdf8;
  color: #fff;
}
.dt-chatpanel__mic-btn--listening {
  background: #dc2626 !important;
  border-color: #ef4444 !important;
  color: #fff !important;
  animation: dt-pulse-mic 1s infinite alternate;
}
@keyframes dt-pulse-mic {
  from { box-shadow: 0 0 6px rgba(239, 68, 68, 0.4); }
  to { box-shadow: 0 0 16px rgba(239, 68, 68, 0.9); }
}
.dt-chatpanel__input {
  flex: 1;
  background: rgba(6, 14, 30, 0.9);
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 8px;
  padding: 8px 12px;
  color: #f0f9ff;
  font: 12px/1.3 'IBM Plex Sans', -apple-system, sans-serif;
  outline: none;
  transition: border-color 0.15s;
}
.dt-chatpanel__input:focus {
  border-color: #38bdf8;
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.25);
}
.dt-chatpanel__input::placeholder {
  color: #64748b;
}
.dt-chatpanel__send {
  background: #0284c7;
  border: 1px solid #38bdf8;
  border-radius: 8px;
  color: #ffffff;
  padding: 8px 14px;
  font: 600 12px/1 'IBM Plex Sans', sans-serif;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;
  transition: all 0.15s;
}
.dt-chatpanel__send:hover:not(:disabled) {
  background: #0369a1;
}
.dt-chatpanel__send:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Mobile Responsiveness */
@media (max-width: 600px) {
  .dt-chatpanel {
    right: 8px;
    left: 8px;
    bottom: 74px;
    width: auto;
    max-height: calc(100vh - 86px);
  }
  .dt-chatfab {
    right: 14px;
    bottom: 14px;
  }
}
`;

export class DisasterHelpChatbot {
  /**
   * @param {object} options
   * @param {import('cesium').Viewer} options.viewer
   * @param {Array<object>} [options.facilities=[]] 277 verified emergency facilities
   * @param {object} [options.nav=null]
   * @param {object} [options.userLocationManager=null]
   */
  constructor({ viewer, facilities = [], nav = null, userLocationManager = null }) {
    this.viewer = viewer;
    this.facilities = facilities;
    this.nav = nav;
    this.userLocationManager = userLocationManager;

    this.isOpen = false;
    this.isLoading = false;
    this.messages = [];
    this.currentLanguage = 'auto'; // 'auto' | 'en' | 'ta' | 'tanglish'

    // Voice recognition & synthesis states
    this.isListening = false;
    this.speechRecognition = null;
    this.speakingUtterance = null;
    this.activeSpeakerBtn = null;

    this._injectStyles();
    this._createDOM();
    this._initSpeechRecognition();
    this._bindEvents();
    this._initDefaultWelcome();
  }

  _injectStyles() {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }

  _createDOM() {
    // 1. Floating Action Button
    this.fab = document.createElement('button');
    this.fab.className = 'dt-chatfab';
    this.fab.setAttribute('aria-label', 'Open Disaster Help Assistant');
    this.fab.title = 'Open Disaster Help Assistant (Multilingual English / தமிழ் / Tanglish & Voice)';
    this.fab.innerHTML = `
      <div class="dt-chatfab__icon-wrap">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          <line x1="9" y1="9" x2="15" y2="9"></line>
          <line x1="9" y1="13" x2="13" y2="13"></line>
        </svg>
        <span class="dt-chatfab__badge"></span>
      </div>
      <span class="dt-chatfab__label">Disaster Help Assistant</span>
    `;
    document.body.appendChild(this.fab);

    // 2. Chatbot Panel Modal
    this.panel = document.createElement('div');
    this.panel.className = 'dt-chatpanel dt-chatpanel--hidden';
    this.panel.innerHTML = `
      <!-- Header -->
      <div class="dt-chatpanel__header">
        <div class="dt-chatpanel__brand">
          <span class="dt-chatpanel__brand-icon">🛡️</span>
          <div class="dt-chatpanel__title-box">
            <span class="dt-chatpanel__title">Disaster Help Assistant</span>
            <span class="dt-chatpanel__subtitle">Puducherry Emergency Decision & Public Safety Support</span>
          </div>
        </div>
        <div class="dt-chatpanel__actions">
          <a class="dt-chatpanel__btn-112" href="tel:112" title="National Emergency Call (Police, Fire, Ambulance)">
            🚨 Call 112
          </a>
          <button class="dt-chatpanel__btn-close" id="dtChatClose" title="Close assistant and return to full map">✕</button>
        </div>
      </div>

      <!-- Language Selector Bar -->
      <div class="dt-chatpanel__lang-bar">
        <span class="dt-chatpanel__lang-label">Language:</span>
        <button class="dt-chatpanel__lang-btn dt-chatpanel__lang-btn--active" data-lang="auto" title="Automatically detect language from your question">🌐 Auto</button>
        <button class="dt-chatpanel__lang-btn" data-lang="en" title="English language mode">English</button>
        <button class="dt-chatpanel__lang-btn" data-lang="ta" title="தமிழ் மொழி முறை">தமிழ்</button>
        <button class="dt-chatpanel__lang-btn" data-lang="tanglish" title="Tanglish (Tamil in English letters)">Tanglish</button>
      </div>

      <!-- Quick Verified Emergency Contacts Strip -->
      <div class="dt-chatpanel__contacts-strip">
        <a class="dt-chatpanel__contact-chip" href="tel:112" title="National Emergency Response">🚨 112</a>
        <a class="dt-chatpanel__contact-chip" href="tel:1077" title="District Disaster Control Room (DEOC)">🛡️ 1077</a>
        <a class="dt-chatpanel__contact-chip" href="tel:108" title="Free Medical Ambulance">🚑 108</a>
        <a class="dt-chatpanel__contact-chip" href="tel:101" title="Fire & Rescue Service">🚒 101</a>
        <a class="dt-chatpanel__contact-chip" href="tel:1070" title="State Disaster Operations (SEOC)">🏛️ 1070</a>
        <a class="dt-chatpanel__contact-chip dt-chatpanel__contact-chip--wa" href="https://wa.me/919488981070?text=Emergency%20Disaster%20Assistance%20Needed" target="_blank" rel="noopener noreferrer" title="Official Puducherry WhatsApp Helpline">💬 WhatsApp (+91 94889 81070)</a>
      </div>

      <!-- Suggested Question Chips Container -->
      <div class="dt-chatpanel__chips-wrap">
        <div class="dt-chatpanel__chips-label" id="dtChipsLabel">Suggested Questions</div>
        <div class="dt-chatpanel__chips-list" id="dtChipsList"></div>
      </div>

      <!-- Voice Listening Status Banner -->
      <div id="dtVoiceBanner" class="dt-chatpanel__voice-banner" style="display:none;">
        <div style="display:flex;align-items:center;gap:6px;">
          <div class="dt-chatpanel__voice-pulse"></div>
          <span id="dtVoiceStatusText">Listening... Speak now</span>
        </div>
        <button id="dtVoiceStopBtn" class="dt-chatpanel__voice-stop">⏹ Stop</button>
      </div>

      <!-- Messages History -->
      <div class="dt-chatpanel__messages" id="dtChatMessages"></div>

      <!-- Input Bar with Mic & Send Controls -->
      <div class="dt-chatpanel__input-bar">
        <button id="dtChatMic" class="dt-chatpanel__mic-btn" title="Voice Input: Tap to speak your question in English, தமிழ், or Tanglish">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line><line x1="8" y1="23" x2="16" y2="23"></line></svg>
        </button>
        <input
          type="text"
          id="dtChatInput"
          class="dt-chatpanel__input"
          placeholder="Describe the emergency or ask what to do next..."
          autocomplete="off"
        />
        <button id="dtChatSend" class="dt-chatpanel__send" title="Send message">
          <span>Send</span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
        </button>
      </div>
    `;
    document.body.appendChild(this.panel);

    this.messagesContainer = this.panel.querySelector('#dtChatMessages');
    this.inputField = this.panel.querySelector('#dtChatInput');
    this.sendBtn = this.panel.querySelector('#dtChatSend');
    this.closeBtn = this.panel.querySelector('#dtChatClose');
    this.micBtn = this.panel.querySelector('#dtChatMic');
    this.voiceBanner = this.panel.querySelector('#dtVoiceBanner');
    this.voiceStatusText = this.panel.querySelector('#dtVoiceStatusText');
    this.voiceStopBtn = this.panel.querySelector('#dtVoiceStopBtn');
    this.chipsList = this.panel.querySelector('#dtChipsList');
    this.chipsLabel = this.panel.querySelector('#dtChipsLabel');

    this._renderSuggestedChips(this.currentLanguage);
  }

  _renderSuggestedChips(lang) {
    const activeKey = (lang === 'auto' || !LOCALIZED_SUGGESTIONS[lang]) ? 'en' : lang;
    const chips = LOCALIZED_SUGGESTIONS[activeKey] || LOCALIZED_SUGGESTIONS.en;

    const headings = LOCALIZED_HEADINGS[activeKey] || LOCALIZED_HEADINGS.en;
    if (this.chipsLabel) {
      this.chipsLabel.textContent = headings.suggestedTitle;
    }

    this.chipsList.innerHTML = chips
      .map((c) => `<button class="dt-chatpanel__chip" data-q="${c.q}">${c.label}</button>`)
      .join('');

    // Rebind chip click listeners
    this.chipsList.querySelectorAll('.dt-chatpanel__chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const q = chip.getAttribute('data-q');
        if (q) {
          this.inputField.value = q;
          this._sendMessage();
        }
      });
    });
  }

  _initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      this.speechRecognition = new SpeechRecognition();
      this.speechRecognition.continuous = false;
      this.speechRecognition.interimResults = true;

      this.speechRecognition.onstart = () => {
        this.isListening = true;
        this.micBtn.classList.add('dt-chatpanel__mic-btn--listening');
        this.voiceBanner.style.display = 'flex';
        this.voiceStatusText.textContent = this.currentLanguage === 'ta'
          ? 'கேட்கிறது... தமிழில் பேசுங்கள்'
          : this.currentLanguage === 'tanglish'
          ? 'Listening... Tanglish-la pesunga'
          : 'Listening... Speak your question';
      };

      this.speechRecognition.onresult = (event) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        if (transcript) {
          this.inputField.value = transcript;
        }
      };

      this.speechRecognition.onerror = (event) => {
        console.warn('[SpeechRecognition Error]', event.error);
        this._stopListening();
        if (event.error === 'not-allowed') {
          this.addMessage({
            sender: 'assistant',
            text: '⚠️ **Microphone Permission Blocked:** Please allow microphone access in your browser settings to use voice input, or type your question in English, தமிழ், or Tanglish.',
          });
        }
      };

      this.speechRecognition.onend = () => {
        this._stopListening();
      };
    }
  }

  _toggleVoiceInput() {
    if (!this.speechRecognition) {
      this.addMessage({
        sender: 'assistant',
        text: '⚠️ **Voice Recognition Unsupported:** Your browser does not support the Web Speech API. You can type your emergency question in English, தமிழ், or Tanglish.',
      });
      return;
    }

    if (this.isListening) {
      this._stopListening();
    } else {
      this._startListening();
    }
  }

  _startListening() {
    if (!this.speechRecognition) return;

    // Set recognition language based on active language mode
    if (this.currentLanguage === 'ta') {
      this.speechRecognition.lang = 'ta-IN';
    } else if (this.currentLanguage === 'tanglish') {
      this.speechRecognition.lang = 'ta-IN'; // Tamil speech engine handles Tanglish/Tamil phonetics best
    } else {
      this.speechRecognition.lang = 'en-IN'; // Indian English
    }

    try {
      this.speechRecognition.start();
    } catch (e) {
      console.warn('[Speech Recognition Start Warning]', e);
    }
  }

  _stopListening() {
    this.isListening = false;
    this.micBtn.classList.remove('dt-chatpanel__mic-btn--listening');
    this.voiceBanner.style.display = 'none';
    if (this.speechRecognition) {
      try {
        this.speechRecognition.stop();
      } catch (e) {}
    }
  }

  _speakMessage(msgIndex) {
    if (!('speechSynthesis' in window)) {
      alert('Speech synthesis is not supported on this browser/device.');
      return;
    }

    // If already speaking this message, toggle off
    if (window.speechSynthesis.speaking && this.speakingMsgIndex === msgIndex) {
      window.speechSynthesis.cancel();
      this._resetSpeakingButtons();
      return;
    }

    window.speechSynthesis.cancel();
    this._resetSpeakingButtons();

    const msg = this.messages[msgIndex];
    if (!msg || !msg.text) return;

    // Clean markdown and buttons for smooth speech
    let speakable = msg.text
      .replace(/<[^>]*>/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[#*•_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    // Determine utterance language
    const msgLang = msg.language || detectLanguage(speakable);
    const utterance = new SpeechSynthesisUtterance(speakable);

    const voices = window.speechSynthesis.getVoices() || [];

    if (msgLang === 'ta') {
      utterance.lang = 'ta-IN';
      const tamilVoice = voices.find((v) => v.lang.startsWith('ta') || v.name.includes('Tamil'));
      if (tamilVoice) utterance.voice = tamilVoice;
      utterance.rate = 0.9;
    } else if (msgLang === 'tanglish') {
      // For Tanglish, try Indian English or Tamil voice
      utterance.lang = 'en-IN';
      const indVoice = voices.find((v) => v.lang === 'en-IN') || voices.find((v) => v.lang.startsWith('ta'));
      if (indVoice) utterance.voice = indVoice;
      utterance.rate = 0.95;
    } else {
      utterance.lang = 'en-IN';
      const enVoice = voices.find((v) => v.lang === 'en-IN') || voices.find((v) => v.lang.startsWith('en'));
      if (enVoice) utterance.voice = enVoice;
      utterance.rate = 1.0;
    }

    const btn = this.messagesContainer.querySelector(`button[data-speak-idx="${msgIndex}"]`);
    if (btn) {
      btn.classList.add('dt-chat__speak-btn--speaking');
      btn.innerHTML = `<span>⏹ Stop</span>`;
      this.activeSpeakerBtn = btn;
    }
    this.speakingMsgIndex = msgIndex;

    utterance.onend = () => {
      this._resetSpeakingButtons();
    };
    utterance.onerror = () => {
      this._resetSpeakingButtons();
    };

    window.speechSynthesis.speak(utterance);
  }

  _resetSpeakingButtons() {
    this.speakingMsgIndex = null;
    this.messagesContainer.querySelectorAll('.dt-chat__speak-btn').forEach((b) => {
      b.classList.remove('dt-chat__speak-btn--speaking');
      b.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
        <span>Listen</span>
      `;
    });
  }

  _bindEvents() {
    // FAB click toggles panel
    this.fab.addEventListener('click', () => {
      this.toggle();
    });

    // Close button hides panel
    this.closeBtn.addEventListener('click', () => {
      this.close();
    });

    // Language selector buttons
    this.panel.querySelectorAll('.dt-chatpanel__lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.panel.querySelectorAll('.dt-chatpanel__lang-btn').forEach((b) => b.classList.remove('dt-chatpanel__lang-btn--active'));
        btn.classList.add('dt-chatpanel__lang-btn--active');
        this.currentLanguage = btn.getAttribute('data-lang') || 'auto';
        this._updateLanguageUI(this.currentLanguage);
      });
    });

    // Microphone button
    this.micBtn.addEventListener('click', () => {
      this._toggleVoiceInput();
    });

    // Voice banner stop button
    this.voiceStopBtn.addEventListener('click', () => {
      this._stopListening();
    });

    // Send button click
    this.sendBtn.addEventListener('click', () => {
      this._sendMessage();
    });

    // Enter key sends
    this.inputField.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this._sendMessage();
      }
    });

    // Delegated clicks: Locate on Map & Listen buttons
    this.messagesContainer.addEventListener('click', (e) => {
      const locateBtn = e.target.closest('.dt-chat__locate-btn');
      if (locateBtn) {
        const lon = parseFloat(locateBtn.getAttribute('data-locate-lon'));
        const lat = parseFloat(locateBtn.getAttribute('data-locate-lat'));
        const name = locateBtn.getAttribute('data-locate-name') || 'Facility';
        if (Number.isFinite(lon) && Number.isFinite(lat)) {
          this.flyToLocation(lon, lat, name);
        }
        return;
      }

      const speakBtn = e.target.closest('.dt-chat__speak-btn');
      if (speakBtn) {
        const idx = parseInt(speakBtn.getAttribute('data-speak-idx'), 10);
        if (!isNaN(idx)) {
          this._speakMessage(idx);
        }
      }
    });

    // Close on Escape key
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) {
        this.close();
      }
    });
  }

  _updateLanguageUI(lang) {
    this._renderSuggestedChips(lang);

    if (lang === 'ta') {
      this.inputField.placeholder = 'அவசரநிலையைக் குறிப்பிடவும் அல்லது என்ன செய்ய வேண்டும் என்று கேட்கவும்...';
    } else if (lang === 'tanglish') {
      this.inputField.placeholder = 'Emergency-ah solunga illa enna pannanum nu kelunga...';
    } else {
      this.inputField.placeholder = 'Describe the emergency or ask what to do next...';
    }
  }

  _initDefaultWelcome() {
    const activeLoc = this._getCurrentLocation();
    this.addMessage({
      sender: 'assistant',
      text: `Hello! I am your **Disaster Help Assistant** for **${activeLoc.name || 'Puducherry'}**.\n\n` +
        `• **English:** Ask questions about flood safety, cyclones, earthquakes, or nearest hospitals.\n` +
        `• **தமிழ்:** வெள்ளம், புயல், மருத்துவமனைகள் மற்றும் அவசர உதவி எண்கள் பற்றி தமிழில் கேட்கலாம்.\n` +
        `• **Tanglish:** "Flood vandha enna pannanum?", "Hospital enga irukku?" nu Tanglish-layum kelunga.\n` +
        `• 🎙️ Tap the **microphone icon** to speak your question!`,
      sources: [],
      language: 'en',
    });
  }

  toggle() {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  open() {
    this.isOpen = true;
    this.panel.classList.remove('dt-chatpanel--hidden');
    this.fab.style.opacity = '0.7';
    this.inputField.focus();
    this._scrollToBottom();
  }

  close() {
    this.isOpen = false;
    this.panel.classList.add('dt-chatpanel--hidden');
    this.fab.style.opacity = '1';
    this._stopListening();
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  _getCurrentLocation() {
    if (this.userLocationManager && this.userLocationManager.currentLocation) {
      return this.userLocationManager.currentLocation;
    }
    return { name: 'Mudaliarpet', lon: 79.8058, lat: 11.9178 };
  }

  flyToLocation(lon, lat, name) {
    if (this.nav && typeof this.nav.flyToCoordinates === 'function') {
      this.nav.flyToCoordinates(lon, lat, { height: 450, pitch: -35, duration: 1.8 });
    } else if (this.viewer) {
      this.viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(lon, lat, 450),
        orientation: {
          heading: Cesium.Math.toRadians(0),
          pitch: Cesium.Math.toRadians(-35),
          roll: 0,
        },
        duration: 1.8,
      });
    }

    // Temporary highlight ring entity
    if (this.viewer) {
      const ringId = 'dt-chat-highlight-ring';
      const existing = this.viewer.entities.getById(ringId);
      if (existing) this.viewer.entities.remove(existing);

      this.viewer.entities.add({
        id: ringId,
        position: Cesium.Cartesian3.fromDegrees(lon, lat, 10),
        ellipse: {
          semiMinorAxis: 80,
          semiMajorAxis: 80,
          material: new Cesium.Color(0.22, 0.74, 0.97, 0.4),
          outline: true,
          outlineColor: new Cesium.Color(0.22, 0.74, 0.97, 1.0),
          outlineWidth: 3,
          height: 10,
        },
      });

      setTimeout(() => {
        const e = this.viewer.entities.getById(ringId);
        if (e) this.viewer.entities.remove(e);
      }, 8000);
    }
  }

  async _sendMessage() {
    const text = this.inputField.value.trim();
    if (!text || this.isLoading) return;

    this._stopListening();
    this.inputField.value = '';

    // Detect user query language
    const queryLang = (this.currentLanguage !== 'auto')
      ? this.currentLanguage
      : detectLanguage(text);

    this.addMessage({ sender: 'user', text, language: queryLang });

    this.isLoading = true;
    this._setLoadingState(true);

    const activeLoc = this._getCurrentLocation();

    try {
      // 1. Call working backend API endpoint POST /api/chat with language preference
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          location: activeLoc,
          facilities: this.facilities,
          language: this.currentLanguage,
        }),
      });

      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const data = await response.json();

      if (data.error) {
        this.addMessage({
          sender: 'assistant',
          text: `⚠️ **Notice:** ${data.error}\n\nFor live emergency help in Puducherry, dial **112** or **1077**.`,
          sources: [],
          language: queryLang,
        });
      } else {
        this.addMessage({
          sender: 'assistant',
          text: data.answer,
          sources: data.citations || [],
          facilities: data.facilities || [],
          language: data.language || queryLang,
          aiModelStatus: data.aiModelStatus || null,
        });
      }
    } catch (err) {
      console.warn('[DisasterHelpChatbot] Backend /api/chat request issue, using offline knowledge retrieval engine:', err.message);

      // Resilient Client-Side Fallback Engine
      try {
        const localResult = await disasterChatBackend.processQuery({
          message: text,
          location: activeLoc,
          facilities: this.facilities,
          language: this.currentLanguage,
        });

        this.addMessage({
          sender: 'assistant',
          text: localResult.answer,
          sources: localResult.citations || [],
          facilities: localResult.facilities || [],
          language: localResult.language || queryLang,
          aiModelStatus: { mode: 'CLIENT_OFFLINE_GROUNDED_ENGINE' },
        });
      } catch (localErr) {
        this.addMessage({
          sender: 'assistant',
          text: `⚠️ **Emergency Guidance Service Note:**\n\nUnable to reach server right now.\n\n` +
            getLocalizedContacts(queryLang),
          sources: [],
          language: queryLang,
        });
      }
    } finally {
      this.isLoading = false;
      this._setLoadingState(false);
      this.inputField.focus();
    }
  }

  _setLoadingState(loading) {
    this.inputField.disabled = loading;
    this.sendBtn.disabled = loading;

    const existingLoader = this.messagesContainer.querySelector('#dtChatLoading');
    if (loading && !existingLoader) {
      const loader = document.createElement('div');
      loader.id = 'dtChatLoading';
      loader.className = 'dt-chatpanel__loading';
      loader.innerHTML = `
        <div class="dt-chatpanel__dots">
          <div class="dt-chatpanel__dot"></div>
          <div class="dt-chatpanel__dot"></div>
          <div class="dt-chatpanel__dot"></div>
        </div>
        <span>Searching official disaster guidelines & nearby resources…</span>
      `;
      this.messagesContainer.appendChild(loader);
      this._scrollToBottom();
    } else if (!loading && existingLoader) {
      existingLoader.remove();
    }
  }

  addMessage({ sender, text, sources = [], facilities = [], language = 'en', aiModelStatus = null }) {
    const msgIndex = this.messages.length;
    this.messages.push({ sender, text, sources, facilities, language, timestamp: Date.now() });

    const msgEl = document.createElement('div');
    msgEl.className = `dt-chatpanel__msg dt-chatpanel__msg--${sender}`;

    const senderName = sender === 'user' ? 'You' : 'Disaster Help Assistant';
    const formattedBody = this._formatMarkdown(text);

    let sourcesHtml = '';
    if (sources && sources.length > 0) {
      const refTitle = language === 'ta' ? 'அதிகாரப்பூர்வ அரசு வழிகாட்டுதல்கள்:' : 'Verified Official References:';
      sourcesHtml = `
        <div class="dt-chatpanel__sources">
          <div class="dt-chatpanel__sources-title">${refTitle}</div>
          ${sources.map((s) => `• <b>${s.title}</b> (${s.authority || 'Govt of India/Puducherry SDMA'}) — <i>${s.section}</i>${s.url ? ` · <a class="dt-chatpanel__source-link" href="${s.url}" target="_blank" rel="noopener noreferrer">View Guidelines ↗</a>` : ''}`).join('<br>')}
        </div>
      `;
    }

    let modelNoteHtml = '';
    if (aiModelStatus && aiModelStatus.operational === false && aiModelStatus.configured) {
      modelNoteHtml = `
        <div style="margin-top:6px;font-size:9.5px;color:#fde047;opacity:0.85;">
          ℹ️ <i>Grounded in official NDMA/SDMA guidelines · AI model service offline</i>
        </div>
      `;
    }

    const speakerBtnHtml = sender === 'assistant'
      ? `<button class="dt-chat__speak-btn" data-speak-idx="${msgIndex}" title="Listen to this answer aloud">
           <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
           <span>Listen</span>
         </button>`
      : '';

    msgEl.innerHTML = `
      <div class="dt-chatpanel__msg-header">
        <div class="dt-chatpanel__sender">${senderName}</div>
        ${speakerBtnHtml}
      </div>
      <div class="dt-chatpanel__bubble">
        ${formattedBody}
        ${sourcesHtml}
        ${modelNoteHtml}
      </div>
    `;

    this.messagesContainer.appendChild(msgEl);
    this._scrollToBottom();
  }

  _formatMarkdown(raw) {
    if (!raw) return '';
    let html = raw;

    // Headings
    html = html.replace(/^### (.*$)/gim, '<div style="font-weight:700;color:#38bdf8;font-size:12px;margin:8px 0 4px;border-bottom:1px solid rgba(56,189,248,0.2);padding-bottom:2px;">$1</div>');
    html = html.replace(/^## (.*$)/gim, '<div style="font-weight:700;color:#38bdf8;font-size:12.5px;margin:10px 0 4px;">$1</div>');
    html = html.replace(/^# (.*$)/gim, '<div style="font-weight:800;color:#e0f2fe;font-size:13px;margin:10px 0 6px;">$1</div>');

    // Bold & Italics
    html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');

    // Bullet points
    html = html.replace(/^\s*• (.*$)/gim, '<div style="margin:3px 0 3px 12px;position:relative;"><span style="position:absolute;left:-10px;color:#38bdf8;">•</span>$1</div>');
    html = html.replace(/^\s*([0-9]+)\. (.*$)/gim, '<div style="margin:3px 0 3px 14px;position:relative;"><span style="position:absolute;left:-14px;color:#38bdf8;font-weight:700;">$1.</span>$2</div>');

    // Clickable phone links [number](tel:number)
    html = html.replace(/\[(.*?)\]\((tel:.*?)\)/g, '<a href="$2" style="color:#38bdf8;font-weight:700;text-decoration:underline;">$1</a>');
    // Clickable web / whatsapp links [text](url)
    html = html.replace(/\[(.*?)\]\((https?:\/\/.*?)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" style="color:#38bdf8;font-weight:600;text-decoration:underline;">$1 ↗</a>');

    // Paragraph line breaks
    html = html.replace(/\n\n/g, '<div style="height:6px;"></div>');
    html = html.replace(/\n/g, '<br>');

    return html;
  }

  _scrollToBottom() {
    requestAnimationFrame(() => {
      this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    });
  }
}
