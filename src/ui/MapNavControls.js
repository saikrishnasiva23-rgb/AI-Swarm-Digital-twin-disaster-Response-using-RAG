/**
 * MapNavControls — Compact Floating Map Navigation Control Panel for Puducherry Digital Twin.
 * Positioned in the top-right corner of the map.
 *
 * Controls:
 * - 8-Directional D-Pad:
 *   [ ↖ ] [ ↑ ] [ ↗ ]
 *   [ ← ] [ ● ] [ → ]
 *   [ ↙ ] [ ↓ ] [ ↘ ]
 * - Zoom Controls:
 *   [ + ] [ − ]
 *
 * Features:
 * - Direct connection to NavigationController (nav) and Cesium scene camera.
 * - Smooth camera panning preserving rotation, tilt, and height.
 * - Smooth camera zooming with limit bounds.
 * - Rapid click & press-and-hold auto-repeat support.
 * - Event propagation stopped to prevent accidental map clicks, marker selections, or double clicks.
 * - Accessible labels (aria-label) and descriptive tooltips (title).
 */

const STYLE_ID = 'dt-map-nav-controls-style';

const CSS = `
.dt-navpad {
  position: fixed;
  right: 16px;
  top: 14px;
  z-index: 40;
  display: flex;
  flex-direction: column;
  background: rgba(8, 18, 36, 0.92);
  border: 1px solid rgba(34, 211, 238, 0.38);
  border-radius: 12px;
  padding: 8px;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.6), inset 0 0 0 1px rgba(255, 255, 255, 0.04);
  color: #e2f2ff;
  font: 12px/1.3 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  user-select: none;
  pointer-events: auto;
  box-sizing: border-box;
  transition: transform 0.2s ease, opacity 0.2s ease;
}

.dt-navpad * {
  box-sizing: border-box;
}

.dt-navpad__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(34, 211, 238, 0.2);
}

.dt-navpad__title {
  font: 700 10px/1 'Rajdhani', sans-serif;
  letter-spacing: 0.14em;
  color: #22d3ee;
  text-transform: uppercase;
  display: flex;
  align-items: center;
  gap: 4px;
}

.dt-navpad__fold {
  background: transparent;
  border: none;
  color: #94a3b8;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
  transition: color 0.15s;
}
.dt-navpad__fold:hover {
  color: #ffffff;
}
.dt-navpad__fold:focus-visible,
.dt-navpad__btn:focus-visible {
  outline: 2px solid #22d3ee;
  outline-offset: 1px;
}

.dt-navpad__body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dt-navpad--collapsed .dt-navpad__body {
  display: none;
}
.dt-navpad--collapsed .dt-navpad__head {
  margin-bottom: 0;
  padding-bottom: 0;
  border-bottom: none;
}

.dt-navpad__dpad {
  display: grid;
  grid-template-columns: repeat(3, 32px);
  grid-template-rows: repeat(3, 32px);
  gap: 4px;
}

.dt-navpad__zoom {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
}

.dt-navpad__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(34, 211, 238, 0.28);
  border-radius: 7px;
  background: rgba(34, 211, 238, 0.08);
  color: #e2f2ff;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s, box-shadow 0.12s, transform 0.06s;
  padding: 0;
  user-select: none;
}

.dt-navpad__btn:hover {
  background: rgba(34, 211, 238, 0.24);
  border-color: #22d3ee;
  color: #ffffff;
  box-shadow: 0 0 10px rgba(34, 211, 238, 0.35);
}

.dt-navpad__btn:active {
  background: rgba(34, 211, 238, 0.45);
  border-color: #7ff0ff;
  transform: scale(0.94);
}

.dt-navpad__btn--center {
  background: rgba(34, 211, 238, 0.15);
  border-color: rgba(34, 211, 238, 0.45);
  color: #22d3ee;
  font-size: 12px;
}

.dt-navpad__btn--center:hover {
  background: rgba(34, 211, 238, 0.35);
  box-shadow: 0 0 12px rgba(34, 211, 238, 0.5);
}

.dt-navpad__btn--zoom {
  height: 28px;
  font-size: 16px;
  font-weight: 600;
}
`;

function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

export class MapNavControls {
  /**
   * @param {object} options
   * @param {import('../render/core/navigation/NavigationController.js').NavigationController} options.nav
   * @param {Cesium.Viewer} [options.viewer]
   * @param {HTMLElement} [options.parent=document.body]
   * @param {boolean} [options.collapsed=false]
   */
  constructor({ nav, viewer = null, parent = typeof document !== 'undefined' ? document.body : null, collapsed = false }) {
    ensureStyle();
    this.nav = nav;
    this.viewer = viewer || (nav ? nav.viewer : null);
    this.parent = parent;
    this.isCollapsed = collapsed;
    this._timers = new Set();
    this._handlers = [];

    if (this.parent) {
      this.root = document.createElement('aside');
      this.root.className = `dt-navpad${this.isCollapsed ? ' dt-navpad--collapsed' : ''}`;
      this.root.setAttribute('role', 'region');
      this.root.setAttribute('aria-label', 'Map Navigation Controls');
      this._render();
      this.parent.appendChild(this.root);
    }
  }

  _render() {
    if (!this.root) return;

    this.root.innerHTML = `
      <div class="dt-navpad__head">
        <span class="dt-navpad__title">🧭 NAV</span>
        <button type="button" class="dt-navpad__fold" title="${this.isCollapsed ? 'Expand navigation pad' : 'Collapse navigation pad'}" aria-label="Toggle navigation pad">${this.isCollapsed ? '▸' : '▾'}</button>
      </div>
      <div class="dt-navpad__body">
        <div class="dt-navpad__dpad" role="group" aria-label="Directional pan controls">
          <button type="button" class="dt-navpad__btn" data-action="panNorthWest" title="Pan North-West (↖)" aria-label="Pan North-West">↖</button>
          <button type="button" class="dt-navpad__btn" data-action="panUp" title="Pan North (↑)" aria-label="Pan North">↑</button>
          <button type="button" class="dt-navpad__btn" data-action="panNorthEast" title="Pan North-East (↗)" aria-label="Pan North-East">↗</button>
          <button type="button" class="dt-navpad__btn" data-action="panLeft" title="Pan West (←)" aria-label="Pan West">←</button>
          <button type="button" class="dt-navpad__btn dt-navpad__btn--center" data-action="center" title="Center Map / Focus Puducherry (●)" aria-label="Center map on Puducherry">●</button>
          <button type="button" class="dt-navpad__btn" data-action="panRight" title="Pan East (→)" aria-label="Pan East">→</button>
          <button type="button" class="dt-navpad__btn" data-action="panSouthWest" title="Pan South-West (↙)" aria-label="Pan South-West">↙</button>
          <button type="button" class="dt-navpad__btn" data-action="panDown" title="Pan South (↓)" aria-label="Pan South">↓</button>
          <button type="button" class="dt-navpad__btn" data-action="panSouthEast" title="Pan South-East (↘)" aria-label="Pan South-East">↘</button>
        </div>
        <div class="dt-navpad__zoom" role="group" aria-label="Zoom controls">
          <button type="button" class="dt-navpad__btn dt-navpad__btn--zoom" data-action="zoomIn" title="Zoom In (+)" aria-label="Zoom in">+</button>
          <button type="button" class="dt-navpad__btn dt-navpad__btn--zoom" data-action="zoomOut" title="Zoom Out (−)" aria-label="Zoom out">−</button>
        </div>
      </div>
    `;

    // Prevent any container clicks from bubbling to Cesium canvas
    const stopPropagation = (e) => e.stopPropagation();
    this.root.addEventListener('pointerdown', stopPropagation);
    this.root.addEventListener('mousedown', stopPropagation);
    this.root.addEventListener('click', stopPropagation);
    this.root.addEventListener('dblclick', stopPropagation);
    this.root.addEventListener('contextmenu', stopPropagation);

    // Toggle collapse button
    const foldBtn = this.root.querySelector('.dt-navpad__fold');
    if (foldBtn) {
      foldBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.isCollapsed = !this.isCollapsed;
        this.root.classList.toggle('dt-navpad--collapsed', this.isCollapsed);
        foldBtn.textContent = this.isCollapsed ? '▸' : '▾';
        foldBtn.title = this.isCollapsed ? 'Expand navigation pad' : 'Collapse navigation pad';
      });
    }

    // Attach button actions with hold repeat
    const buttons = this.root.querySelectorAll('.dt-navpad__btn');
    buttons.forEach((btn) => {
      const action = btn.dataset.action;
      this._bindButtonAction(btn, action);
    });
  }

  _executeAction(action) {
    if (!this.nav) return;

    switch (action) {
      case 'panUp':
        this.nav.panUp();
        break;
      case 'panDown':
        this.nav.panDown();
        break;
      case 'panLeft':
        this.nav.panLeft();
        break;
      case 'panRight':
        this.nav.panRight();
        break;
      case 'panNorthWest':
        this.nav.panNorthWest();
        break;
      case 'panNorthEast':
        this.nav.panNorthEast();
        break;
      case 'panSouthWest':
        this.nav.panSouthWest();
        break;
      case 'panSouthEast':
        this.nav.panSouthEast();
        break;
      case 'center':
        this.nav.focusPuducherry();
        break;
      case 'zoomIn':
        if (this.nav && typeof this.nav.zoomIn === 'function') {
          this.nav.zoomIn();
        } else if (this.viewer && this.viewer.camera) {
          const h = this.viewer.camera.positionCartographic?.height || 3000;
          this.viewer.camera.zoomIn(h * 0.35);
        }
        if (this.viewer?.scene) this.viewer.scene.requestRender();
        break;
      case 'zoomOut':
        if (this.nav && typeof this.nav.zoomOut === 'function') {
          this.nav.zoomOut();
        } else if (this.viewer && this.viewer.camera) {
          const h = this.viewer.camera.positionCartographic?.height || 3000;
          this.viewer.camera.zoomOut(h * 0.35);
        }
        if (this.viewer?.scene) this.viewer.scene.requestRender();
        break;
      default:
        break;
    }
  }

  _bindButtonAction(btn, action) {
    let holdTimer = null;
    let holdInterval = null;
    let startedByPointer = false;

    const stopHold = () => {
      if (holdTimer) {
        clearTimeout(holdTimer);
        this._timers.delete(holdTimer);
        holdTimer = null;
      }
      if (holdInterval) {
        clearInterval(holdInterval);
        this._timers.delete(holdInterval);
        holdInterval = null;
      }
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      startedByPointer = true;

      this._executeAction(action);

      // Setup press-and-hold auto-repeat for smooth continuous panning and zooming
      if (action !== 'center') {
        stopHold();
        holdTimer = setTimeout(() => {
          holdInterval = setInterval(() => {
            this._executeAction(action);
          }, 120);
          this._timers.add(holdInterval);
        }, 260);
        this._timers.add(holdTimer);

        const cancel = (upEv) => {
          upEv.stopPropagation();
          stopHold();
          window.removeEventListener('pointerup', cancel, true);
          window.removeEventListener('pointercancel', cancel, true);
        };
        window.addEventListener('pointerup', cancel, true);
        window.addEventListener('pointercancel', cancel, true);
      }
    });

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (startedByPointer) {
        startedByPointer = false;
        return;
      }
      this._executeAction(action);
    });
  }

  destroy() {
    this._timers.forEach((t) => {
      clearTimeout(t);
      clearInterval(t);
    });
    this._timers.clear();
    if (this.root) {
      this.root.remove();
      this.root = null;
    }
  }
}
