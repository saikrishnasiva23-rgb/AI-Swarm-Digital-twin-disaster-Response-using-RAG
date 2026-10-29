/**
 * CameraPanel — the small floating "CAMERA CONTROLS" panel (command-centre style: translucent navy glass, cyan accents).
 * Pure DOM; it calls the NavigationController API so the 3D scene camera responds smoothly.
 *
 * Controls:
 * - ROTATE LEFT (Anticlockwise) & ROTATE RIGHT (Clockwise)
 * - RESET VIEW & FOCUS PUDUCHERRY
 * - TOP-DOWN (2D perpendicular view)
 * - ZOOM IN / OUT (with press-and-hold repeat)
 * - TILT UP / DOWN
 * - PAN LEFT / RIGHT
 * - Interactive heading compass (click to face North)
 */
const STYLE_ID = 'dt-camera-panel-style';

const CSS = `
.dt-cam{--cam-accent:var(--accent,#22d3ee);--cam-bg:rgba(8,18,36,.82);--cam-border:rgba(34,211,238,.38);--cam-text:#d9f3ff;
  width:204px;box-sizing:border-box;color:var(--cam-text);font:12px/1.2 'IBM Plex Sans',system-ui,sans-serif;background:var(--cam-bg);
  border:1px solid var(--cam-border);border-radius:10px;backdrop-filter:blur(8px) saturate(1.2);-webkit-backdrop-filter:blur(8px) saturate(1.2);
  box-shadow:0 6px 24px rgba(0,0,0,.45),inset 0 0 0 1px rgba(255,255,255,.04);user-select:none;pointer-events:auto}
.dt-cam *{box-sizing:border-box}
.dt-cam__head{display:flex;align-items:center;gap:8px;padding:6px 8px;cursor:default;border-bottom:1px solid rgba(34,211,238,.2)}
.dt-cam__title{flex:1;font:700 11px/1 'Rajdhani','IBM Plex Sans',sans-serif;letter-spacing:.14em;color:var(--cam-accent);text-transform:uppercase}
.dt-cam__compass{width:26px;height:26px;border-radius:50%;border:1px solid var(--cam-border);position:relative;background:rgba(34,211,238,.08);cursor:pointer;flex:none;padding:0;transition:transform .15s}
.dt-cam__compass:hover{background:rgba(34,211,238,.2);box-shadow:0 0 8px rgba(34,211,238,.4)}
.dt-cam__compass:focus-visible,.dt-cam__btn:focus-visible,.dt-cam__fold:focus-visible{outline:2px solid var(--cam-accent);outline-offset:1px}
.dt-cam__needle{position:absolute;inset:3px;transition:transform .12s linear}
.dt-cam__needle:before{content:'';position:absolute;left:50%;top:0;width:0;height:0;margin-left:-4px;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:11px solid #f43f5e}
.dt-cam__needle:after{content:'';position:absolute;left:50%;bottom:0;width:0;height:0;margin-left:-4px;border-left:4px solid transparent;border-right:4px solid transparent;border-top:11px solid #8fb4c9}
.dt-cam__n{position:absolute;top:-1px;left:50%;transform:translate(-50%,-50%);font:700 8px/1 'IBM Plex Mono',monospace;color:var(--cam-accent);background:#081224;padding:0 2px;border-radius:2px}
.dt-cam__fold{border:0;background:transparent;color:var(--cam-accent);cursor:pointer;font-size:13px;line-height:1;padding:2px 4px;border-radius:4px}
.dt-cam__body{padding:6px;display:grid;grid-template-columns:1fr 1fr;gap:5px}
.dt-cam--collapsed .dt-cam__body,.dt-cam--collapsed .dt-cam__hint{display:none}
.dt-cam--collapsed .dt-cam__head{border-bottom:0}
.dt-cam__btn{display:flex;align-items:center;gap:6px;min-height:26px;padding:4px 6px;border-radius:7px;border:1px solid rgba(34,211,238,.28);
  background:rgba(34,211,238,.08);color:var(--cam-text);cursor:pointer;font:600 10px/1.05 'Rajdhani','IBM Plex Sans',sans-serif;letter-spacing:.06em;
  text-transform:uppercase;text-align:left;transition:background .12s,border-color .12s,box-shadow .12s,transform .06s}
.dt-cam__btn:hover{background:rgba(34,211,238,.2);border-color:var(--cam-accent);box-shadow:0 0 10px rgba(34,211,238,.3)}
.dt-cam__btn:active,.dt-cam__btn[aria-pressed="true"]{background:rgba(34,211,238,.35);border-color:#7ff0ff;transform:translateY(1px)}
.dt-cam__btn[aria-pressed="true"]{box-shadow:0 0 12px rgba(34,211,238,.55)}
.dt-cam__ico{flex:none;width:14px;text-align:center;font:700 13px/1 'IBM Plex Sans',sans-serif;color:var(--cam-accent)}
.dt-cam__btn--wide{grid-column:1 / -1}
@media (prefers-reduced-motion:reduce){.dt-cam__needle,.dt-cam__btn{transition:none}}
`;

const BUTTONS = [
  { id: 'rotateLeft', icon: '⟲', label: 'Rotate Left', title: 'Rotate Anticlockwise (Shift+←)' },
  { id: 'rotateRight', icon: '⟳', label: 'Rotate Right', title: 'Rotate Clockwise (Shift+→)' },
  { id: 'topDown', icon: '⬇', label: 'Top-Down', title: 'Reset to 2D Top-Down View (key T)' },
  { id: 'reset', icon: '⌖', label: 'Reset view', title: 'Reset view — smooth flight back to city overview (key R)' },
  { id: 'focus', icon: '◎', label: 'Focus Pondy', title: 'Focus Puducherry — city-level 3D view (key F)', wide: true },
  { id: 'zoomIn', icon: '+', label: 'Zoom in', title: 'Zoom in (+ / =)', hold: true },
  { id: 'zoomOut', icon: '−', label: 'Zoom out', title: 'Zoom out (− / _)', hold: true },
  { id: 'tiltUp', icon: '↑', label: 'Tilt up', title: 'Tilt up — steeper angle (Shift+↑ / PageUp)', hold: true },
  { id: 'tiltDown', icon: '↓', label: 'Tilt down', title: 'Tilt down — lower horizon angle (Shift+↓ / PageDown)', hold: true },
  { id: 'panLeft', icon: '←', label: 'Pan left', title: 'Pan left (←)', hold: true },
  { id: 'panRight', icon: '→', label: 'Pan right', title: 'Pan right (→)', hold: true },
];

function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

/**
 * @param {import('./NavigationController.js').NavigationController} nav
 * @param {HTMLElement} parent
 * @param {{collapsed?:boolean, floating?:boolean, className?:string}} [options]
 */
export function mountCameraPanel(nav, parent, options = {}) {
  ensureStyle();
  const startCollapsed = options.collapsed ?? (typeof window !== 'undefined' && window.innerWidth < 760);
  options = { ...options, collapsed: startCollapsed };

  const root = document.createElement('section');
  root.className = `dt-cam${options.collapsed ? ' dt-cam--collapsed' : ''}${options.className ? ' ' + options.className : ''}`;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Camera controls');
  if (options.floating) root.style.cssText = 'position:fixed;left:14px;top:130px;z-index:28;';

  const head = document.createElement('div');
  head.className = 'dt-cam__head';
  head.innerHTML = '<span class="dt-cam__title">Camera Navigation</span>';

  const compass = document.createElement('button');
  compass.type = 'button';
  compass.className = 'dt-cam__compass';
  compass.title = 'Heading — click to face north';
  compass.setAttribute('aria-label', 'Compass: click to face north');
  compass.innerHTML = '<span class="dt-cam__n">N</span><span class="dt-cam__needle"></span>';

  const fold = document.createElement('button');
  fold.type = 'button';
  fold.className = 'dt-cam__fold';
  fold.setAttribute('aria-label', 'Collapse camera controls');
  fold.textContent = options.collapsed ? '▸' : '▾';
  head.append(compass, fold);

  const body = document.createElement('div');
  body.className = 'dt-cam__body';
  const refs = {};
  const timers = new Set();

  const run = (id) => {
    switch (id) {
      case 'rotateLeft': nav.rotateAnticlockwise(); break;
      case 'rotateRight': nav.rotateClockwise(); break;
      case 'topDown': nav.resetTopDown(); break;
      case 'reset': nav.resetView(); break;
      case 'focus': nav.focusPuducherry(); break;
      case 'zoomIn': nav.zoomIn(); break;
      case 'zoomOut': nav.zoomOut(); break;
      case 'tiltUp': nav.tiltUp(); break;
      case 'tiltDown': nav.tiltDown(); break;
      case 'panLeft': nav.panLeft(); break;
      case 'panRight': nav.panRight(); break;
      default: break;
    }
  };

  for (const def of BUTTONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dt-cam__btn${def.wide ? ' dt-cam__btn--wide' : ''}`;
    b.dataset.action = def.id;
    b.title = def.title;
    b.setAttribute('aria-label', def.title);
    b.innerHTML = `<span class="dt-cam__ico" aria-hidden="true">${def.icon}</span><span>${def.label}</span>`;

    let holdTimer = null;
    let startedByPointer = false;
    const stopHold = () => { if (holdTimer) { clearInterval(holdTimer); timers.delete(holdTimer); holdTimer = null; } };

    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      startedByPointer = true;
      run(def.id);
      if (def.hold) {
        stopHold();
        const t0 = setTimeout(() => {
          holdTimer = setInterval(() => run(def.id), nav.opts.holdRepeatMs);
          timers.add(holdTimer);
        }, 300);
        timers.add(t0);
        const cancel = () => {
          clearTimeout(t0);
          stopHold();
          window.removeEventListener('pointerup', cancel, true);
          window.removeEventListener('pointercancel', cancel, true);
        };
        window.addEventListener('pointerup', cancel, true);
        window.addEventListener('pointercancel', cancel, true);
      }
    });

    b.addEventListener('click', (e) => {
      if (startedByPointer && e.detail !== 0) { startedByPointer = false; return; }
      if (e.detail === 0) run(def.id);
    });

    refs[def.id] = b;
    body.appendChild(b);
  }

  head.title = 'Mouse: left-drag pan · right-drag / Shift+drag orbit · wheel zoom\nKeys: + − zoom · R reset view · F focus Pondicherry · T top-down · arrows pan · Shift+arrows rotate';

  root.append(head, body);
  parent.appendChild(root);

  fold.addEventListener('click', () => {
    const collapsed = root.classList.toggle('dt-cam--collapsed');
    fold.textContent = collapsed ? '▸' : '▾';
    fold.setAttribute('aria-label', collapsed ? 'Expand camera controls' : 'Collapse camera controls');
  });

  compass.addEventListener('click', () => nav.resetNorth());

  const needle = compass.querySelector('.dt-cam__needle');
  const offView = nav.on('view', ({ headingDeg }) => {
    needle.style.transform = `rotate(${-headingDeg}deg)`;
  });

  needle.style.transform = `rotate(${-(((nav.camera.heading * 180) / Math.PI) % 360)}deg)`;

  return {
    el: root,
    setCollapsed(c) {
      root.classList.toggle('dt-cam--collapsed', !!c);
      fold.textContent = c ? '▸' : '▾';
    },
    destroy() {
      offView();
      timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
      root.remove();
    },
  };
}
