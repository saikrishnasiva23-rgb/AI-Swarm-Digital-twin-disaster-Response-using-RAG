import { describe, it, expect, vi } from 'vitest';
import { detectWebGL } from '../src/render/core/webglSupport.js';
import { parseOptions } from '../src/config/options.js';

/** Fake canvas whose getContext answers per context type, like a browser would. */
function fakeCanvasFactory({ webgl2 = null, webgl = null, statusMessage = '' } = {}) {
  const made = [];
  const factory = () => {
    const listeners = {};
    const canvas = {
      addEventListener: (type, fn) => { listeners[type] = fn; },
      removeEventListener: (type) => { delete listeners[type]; },
      getContext: (type) => {
        const gl = type === 'webgl2' ? webgl2 : webgl;
        if (!gl && listeners.webglcontextcreationerror) listeners.webglcontextcreationerror({ statusMessage });
        return gl;
      },
    };
    made.push(canvas);
    return canvas;
  };
  return { factory, made };
}

function fakeGl(renderer) {
  const lose = vi.fn();
  return {
    lose,
    RENDERER: 0x1f01,
    getParameter: (p) => (p === 0x9246 || p === 0x1f01 ? renderer : null),
    getExtension: (name) => {
      if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 0x9246 };
      if (name === 'WEBGL_lose_context') return { loseContext: lose };
      return null;
    },
  };
}

describe('WebGL preflight', () => {
  it('prefers WebGL 2, reports the renderer, and releases the probe context', () => {
    const gl = fakeGl('ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)');
    const { factory } = fakeCanvasFactory({ webgl2: gl });
    const r = detectWebGL(factory);
    expect(r).toMatchObject({ supported: true, webgl2: true, software: false, error: null });
    expect(r.renderer).toContain('Intel');
    expect(gl.lose).toHaveBeenCalledTimes(1);
  });

  it('falls back to WebGL 1 when WebGL 2 is unavailable', () => {
    const { factory } = fakeCanvasFactory({ webgl: fakeGl('ANGLE (Intel HD Graphics)') });
    const r = detectWebGL(factory);
    expect(r.supported).toBe(true);
    expect(r.webgl2).toBe(false);
  });

  it('flags software rendering (no GPU acceleration)', () => {
    const { factory } = fakeCanvasFactory({ webgl2: fakeGl('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)') });
    expect(detectWebGL(factory).software).toBe(true);
  });

  it("reports the browser's own reason when no context can be created", () => {
    const { factory } = fakeCanvasFactory({ statusMessage: 'Web page caused context loss and was blocked' });
    const r = detectWebGL(factory);
    expect(r.supported).toBe(false);
    expect(r.error).toContain('WebGL 2: Web page caused context loss and was blocked');
    expect(r.error).toContain('WebGL 1:');
  });

  it('treats a throwing getContext as unsupported instead of crashing', () => {
    const r = detectWebGL(() => ({ getContext: () => { throw new Error('boom'); } }));
    expect(r.supported).toBe(false);
    expect(r.error).toContain('boom');
  });

  it('parses the ?nowebgl fallback test flag', () => {
    expect(parseOptions('?nowebgl').nowebgl).toBe(true);
    expect(parseOptions('').nowebgl).toBe(false);
  });
});
