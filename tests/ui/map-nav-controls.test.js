/**
 * Headless tests for MapNavControls — verifies construction, action dispatch, and destroy lifecycle
 * without requiring a DOM environment (jsdom).
 */
import { describe, it, expect, vi } from 'vitest';
import { MapNavControls } from '../../src/ui/MapNavControls.js';

describe('MapNavControls Component', () => {
  function createNavMock() {
    return {
      panUp: vi.fn(),
      panDown: vi.fn(),
      panLeft: vi.fn(),
      panRight: vi.fn(),
      panForward: vi.fn(),
      panBack: vi.fn(),
      panNorthWest: vi.fn(),
      panNorthEast: vi.fn(),
      panSouthWest: vi.fn(),
      panSouthEast: vi.fn(),
      focusPuducherry: vi.fn(),
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      viewer: {},
    };
  }

  it('instantiates cleanly without errors in headless (no-DOM) environment', () => {
    const nav = createNavMock();
    const controls = new MapNavControls({ nav, parent: null });

    expect(controls.nav).toBe(nav);
    expect(controls.root).toBeUndefined(); // No DOM rendering when parent is null
    expect(controls.isCollapsed).toBe(false);
  });

  it('dispatches all 8 directional pan actions and zoom actions via _executeAction', () => {
    const nav = createNavMock();
    const controls = new MapNavControls({ nav, parent: null });

    // Cardinal directions
    controls._executeAction('panUp');
    expect(nav.panUp).toHaveBeenCalledTimes(1);

    controls._executeAction('panDown');
    expect(nav.panDown).toHaveBeenCalledTimes(1);

    controls._executeAction('panLeft');
    expect(nav.panLeft).toHaveBeenCalledTimes(1);

    controls._executeAction('panRight');
    expect(nav.panRight).toHaveBeenCalledTimes(1);

    // Diagonal directions
    controls._executeAction('panNorthWest');
    expect(nav.panNorthWest).toHaveBeenCalledTimes(1);

    controls._executeAction('panNorthEast');
    expect(nav.panNorthEast).toHaveBeenCalledTimes(1);

    controls._executeAction('panSouthWest');
    expect(nav.panSouthWest).toHaveBeenCalledTimes(1);

    controls._executeAction('panSouthEast');
    expect(nav.panSouthEast).toHaveBeenCalledTimes(1);

    // Center (Focus Puducherry)
    controls._executeAction('center');
    expect(nav.focusPuducherry).toHaveBeenCalledTimes(1);

    // Zoom
    controls._executeAction('zoomIn');
    expect(nav.zoomIn).toHaveBeenCalledTimes(1);

    controls._executeAction('zoomOut');
    expect(nav.zoomOut).toHaveBeenCalledTimes(1);
  });

  it('does not crash when executing actions with no nav reference', () => {
    const controls = new MapNavControls({ nav: null, parent: null });

    // Should not throw
    expect(() => controls._executeAction('panUp')).not.toThrow();
    expect(() => controls._executeAction('zoomIn')).not.toThrow();
    expect(() => controls._executeAction('center')).not.toThrow();
    expect(() => controls._executeAction('unknownAction')).not.toThrow();
  });

  it('ignores unknown actions gracefully', () => {
    const nav = createNavMock();
    const controls = new MapNavControls({ nav, parent: null });

    expect(() => controls._executeAction('fly')).not.toThrow();
    expect(() => controls._executeAction('')).not.toThrow();
    expect(() => controls._executeAction(undefined)).not.toThrow();
  });

  it('destroy clears timers and nulls the root', () => {
    const nav = createNavMock();
    const controls = new MapNavControls({ nav, parent: null });

    // Simulate having timers
    const fakeTimer = setTimeout(() => {}, 99999);
    controls._timers.add(fakeTimer);

    controls.destroy();
    expect(controls._timers.size).toBe(0);
    expect(controls.root).toBeFalsy();

    clearTimeout(fakeTimer);
  });
});
