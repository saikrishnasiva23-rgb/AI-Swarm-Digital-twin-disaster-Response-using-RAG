/**
 * WebGL preflight, "3D unavailable" screen and GPU context-loss notice (RENDER-CORE).
 *
 * Cesium needs a WebGL context for every view (3D and 2D). When the browser refuses one, Cesium only
 * shows a generic "Visit http://get.webgl.org" panel and the rest of the app never starts. After such a
 * failure this module reports the browser's own reason, explains the concrete fix, and keeps the non-3D
 * tools (SOS email, Disaster Help Assistant) usable. It never pretends the 3D view works.
 */

const SOFTWARE_RENDERER_RE = /swiftshader|llvmpipe|softpipe|microsoft basic render|software rasterizer/i;
const FACILITY_URL = '/geographic_data/emergency_facilities.geojson';

/**
 * Tries WebGL 2 then WebGL 1 on a throw-away canvas, like Cesium does.
 * @param {() => HTMLCanvasElement} [createCanvas]
 * @returns {{supported:boolean, webgl2:boolean, renderer:string|null, software:boolean, error:string|null}}
 */
export function detectWebGL(createCanvas = () => document.createElement('canvas')) {
  const result = { supported: false, webgl2: false, renderer: null, software: false, error: null };
  const errors = [];

  for (const type of ['webgl2', 'webgl']) {
    const canvas = createCanvas();
    let statusMessage = '';
    const onError = (e) => { statusMessage = (e && e.statusMessage) || ''; };
    canvas.addEventListener?.('webglcontextcreationerror', onError);
    let gl = null;
    try {
      gl = canvas.getContext(type, { failIfMajorPerformanceCaveat: false });
    } catch (err) {
      statusMessage = err.message;
    }
    canvas.removeEventListener?.('webglcontextcreationerror', onError);

    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      result.supported = true;
      result.webgl2 = type === 'webgl2';
      result.renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
      result.software = SOFTWARE_RENDERER_RE.test(result.renderer);
      // Release the probe so it does not count against the browser's limit of live WebGL contexts.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return result;
    }
    errors.push(`${type === 'webgl2' ? 'WebGL 2' : 'WebGL 1'}: ${statusMessage || 'no context returned'}`);
  }

  result.error = errors.join(' · ');
  return result;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Loads the emergency facility list (plain JSON, no WebGL needed).
 * @returns {Promise<object[]>} facility property objects
 */
export async function loadFacilityList() {
  const res = await fetch(FACILITY_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${FACILITY_URL}`);
  const data = await res.json();
  return (data.features || [])
    .map((f) => f.properties || {})
    .filter((p) => p.name && Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude)));
}

/**
 * Renders the "3D view unavailable" notice into `container`. Shown only after Cesium failed to start.
 * @param {HTMLElement} container
 * @param {{error:string, renderer?:string|null, actions?:{label:string, onClick:Function}[]}} opts
 */
export function showWebGLUnavailable(container, { error, renderer = null, actions = [] }) {
  // Chrome/Edge: "Web page caused context loss and was blocked" = the browser blocked WebGL for this
  // site after a GPU reset. Only a full browser restart lifts it.
  const blocked = /blocked/i.test(error || '');
  const restartStep = '<li>Close <b>every</b> tab of this app, then fully quit the browser (also from the system tray if it keeps running in the background) and reopen it — or open <code>chrome://restart</code>. Then open the app in <b>one</b> tab only.</li>';
  const accelStep = '<li>Settings → System → turn on <b>“Use graphics acceleration when available”</b>, then click <b>Relaunch</b>.</li>';
  const panel = document.createElement('div');
  panel.setAttribute('role', 'alert');
  panel.style.cssText =
    'position:absolute;inset:0;z-index:20;overflow:auto;display:flex;justify-content:center;align-items:flex-start;' +
    'padding:72px 16px 96px;box-sizing:border-box;background:radial-gradient(circle at center,#0f2747 0%,#061122 100%);' +
    'font:13px/1.5 "IBM Plex Sans",system-ui,sans-serif;color:#e2f2ff;';
  panel.innerHTML = `
    <div style="max-width:640px;width:100%;background:rgba(6,16,36,.94);border:1px solid rgba(239,68,68,.5);border-radius:12px;padding:18px 20px;box-shadow:0 16px 40px rgba(0,0,0,.6);">
      <div style="font-size:16px;font-weight:700;color:#fca5a5;margin-bottom:6px;">⚠️ 3D Digital Twin could not start — the browser refused WebGL</div>
      <div style="color:#cbd5e1;margin-bottom:10px;">
        ${blocked
          ? 'The browser has <b>blocked WebGL for this site</b> after an earlier GPU reset. The 3D map is not broken — it will load again once the browser is restarted.'
          : 'The 3D map needs WebGL, which the browser did not provide. Nothing is being rendered.'}
      </div>
      <div style="font:11px/1.5 'IBM Plex Mono',monospace;background:rgba(2,6,23,.7);border-radius:6px;padding:8px;color:#fde68a;margin-bottom:12px;word-break:break-word;">
        Browser reported: ${escapeHtml(error)}${renderer ? `<br>Renderer: ${escapeHtml(renderer)}` : ''}
      </div>
      <div style="font-weight:700;color:#38bdf8;margin-bottom:4px;">How to fix (Chrome / Edge on Windows)</div>
      <ol style="margin:0 0 12px 18px;padding:0;color:#e2e8f0;">
        ${blocked ? restartStep + accelStep : accelStep + restartStep}
        <li>Open <code>chrome://gpu</code> (or <code>edge://gpu</code>): <b>WebGL</b> and <b>WebGL2</b> should say “Hardware accelerated”.</li>
        <li>Still failing: update the Intel graphics driver (Windows Update → Advanced options → Optional updates, or intel.com/support).</li>
      </ol>
      <div id="dtWebglActions" style="display:flex;flex-wrap:wrap;gap:8px;"></div>
    </div>
  `;
  container.appendChild(panel);

  const btnStyle = 'padding:8px 14px;border-radius:7px;font-weight:700;font-size:12.5px;cursor:pointer;border:1px solid rgba(56,189,248,.45);background:rgba(14,165,233,.15);color:#38bdf8;';
  const actionsEl = panel.querySelector('#dtWebglActions');
  for (const a of [{ label: '↻ Retry 3D view', onClick: () => window.location.reload() }, ...actions]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = a.label;
    b.style.cssText = btnStyle;
    b.addEventListener('click', () => a.onClick());
    actionsEl.appendChild(b);
  }

  return panel;
}

/**
 * Shows a clear notice when the GPU context is lost after start-up (driver reset, GPU memory pressure,
 * too many WebGL tabs). Cesium cannot rebuild its GPU resources in place, so the honest recovery is a reload.
 * @param {HTMLCanvasElement} canvas
 */
export function watchContextLoss(canvas) {
  let banner = null;
  const show = (text) => {
    if (!banner) {
      banner = document.createElement('div');
      banner.setAttribute('role', 'alert');
      banner.style.cssText =
        'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:100000;max-width:min(560px,calc(100vw - 32px));' +
        'background:rgba(127,29,29,.95);border:1px solid #ef4444;border-radius:10px;padding:10px 14px;color:#fff;' +
        'font:12.5px/1.45 "IBM Plex Sans",system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.6);display:flex;gap:12px;align-items:center;';
      banner.innerHTML = '<div id="dtCtxLostText" style="flex:1;"></div>';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Reload 3D view';
      btn.style.cssText = 'padding:6px 12px;border-radius:6px;border:1px solid #fca5a5;background:#b91c1c;color:#fff;font-weight:700;cursor:pointer;white-space:nowrap;';
      btn.addEventListener('click', () => window.location.reload());
      banner.appendChild(btn);
      document.body.appendChild(banner);
    }
    banner.querySelector('#dtCtxLostText').innerHTML = text;
  };

  canvas.addEventListener('webglcontextlost', (e) => {
    // preventDefault lets the browser restore the context; Cesium still needs a reload to re-upload resources.
    e.preventDefault();
    console.error('[WebGL] Context lost — 3D rendering has stopped.');
    show('<b>3D rendering stopped:</b> the browser lost the GPU context (graphics driver reset, GPU memory pressure, or too many 3D tabs open). Close other 3D/WebGL tabs, then reload.');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    console.warn('[WebGL] Context restored — reload required to rebuild the 3D scene.');
    show('<b>GPU context restored.</b> Reload to rebuild the 3D scene.');
  });
}
