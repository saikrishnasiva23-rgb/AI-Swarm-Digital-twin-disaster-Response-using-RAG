import { describe, it, expect, vi } from 'vitest';
import * as Cesium from 'cesium';
import { DisasterSimulation, SCENARIO_TYPES } from '../../src/simulation/DisasterSimulation.js';
import { MapNavControls } from '../../src/ui/MapNavControls.js';
import { IntelligencePanel } from '../../src/ui/IntelligencePanel.js';

// Realistic Cesium mock that validates materials and camera operations
function createMockViewer() {
  const entitiesList = [];
  let currentRange = 5200;
  let renderRequested = false;

  return {
    entities: {
      add: (ent) => {
        // Verify material contract: if polygon or ellipse has material, it must satisfy Cesium MaterialProperty requirements
        if (ent.polygon?.material) {
          const mat = ent.polygon.material;
          if (mat instanceof Cesium.CallbackProperty) {
            throw new TypeError('materialProperty.getType is not a function: CallbackProperty cannot be directly assigned to polygon.material');
          }
        }
        if (ent.ellipse?.material) {
          const mat = ent.ellipse.material;
          if (mat instanceof Cesium.CallbackProperty) {
            throw new TypeError('materialProperty.getType is not a function: CallbackProperty cannot be directly assigned to ellipse.material');
          }
        }
        entitiesList.push(ent);
        return ent;
      },
      remove: (ent) => {
        const idx = entitiesList.indexOf(ent);
        if (idx !== -1) entitiesList.splice(idx, 1);
      },
      removeAll: () => {
        entitiesList.length = 0;
      },
      values: entitiesList,
    },
    camera: {
      heading: 0,
      pitch: -0.785,
      positionCartographic: { longitude: 1.393, latitude: 0.208, height: currentRange },
      zoomIn: vi.fn((amount) => {
        currentRange = Math.max(100, currentRange - (amount || 1000));
      }),
      zoomOut: vi.fn((amount) => {
        currentRange = currentRange + (amount || 1000);
      }),
      cancelFlight: vi.fn(),
      lookAt: vi.fn(),
      lookAtTransform: vi.fn(),
    },
    scene: {
      requestRender: vi.fn(() => {
        renderRequested = true;
      }),
      preRender: {
        addEventListener: vi.fn(() => vi.fn()),
        removeEventListener: vi.fn(),
      },
      primitives: {
        add: vi.fn((p) => p),
        remove: vi.fn(),
      },
      canvas: {
        clientWidth: 1200,
        clientHeight: 800,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    },
  };
}

describe('Master Repair Acceptance Verification', () => {
  // ==========================================
  // PHASE 2 VERIFICATION: MAP ZOOMING
  // ==========================================
  describe('Phase 2 — Map Zoom Controls', () => {
    it('1. zoom-in and zoom-out actions trigger camera zooming without crashing or locking', () => {
      const viewer = createMockViewer();
      const mockNav = {
        zoomIn: vi.fn(() => {
          viewer.camera.zoomIn(1000);
        }),
        zoomOut: vi.fn(() => {
          viewer.camera.zoomOut(1000);
        }),
        panUp: vi.fn(),
        panDown: vi.fn(),
        panLeft: vi.fn(),
        panRight: vi.fn(),
        focusPuducherry: vi.fn(),
      };

      const navControls = new MapNavControls({
        nav: mockNav,
        viewer,
        parent: null,
      });

      // Test repeated zoom-in execution
      navControls._executeAction('zoomIn');
      navControls._executeAction('zoomIn');
      expect(mockNav.zoomIn).toHaveBeenCalledTimes(2);

      // Test zoom-out execution
      navControls._executeAction('zoomOut');
      expect(mockNav.zoomOut).toHaveBeenCalledTimes(1);

      // Test directional pan actions
      navControls._executeAction('panUp');
      navControls._executeAction('panDown');
      navControls._executeAction('panLeft');
      navControls._executeAction('panRight');
      expect(mockNav.panUp).toHaveBeenCalledTimes(1);
      expect(mockNav.panDown).toHaveBeenCalledTimes(1);
      expect(mockNav.panLeft).toHaveBeenCalledTimes(1);
      expect(mockNav.panRight).toHaveBeenCalledTimes(1);

      navControls.destroy();
    });
  });

  // ==========================================
  // PHASE 3 VERIFICATION: DISASTER SIMULATIONS
  // ==========================================
  describe('Phase 3 — Disaster Simulation Engine & Controls', () => {
    it('2. Flood, Tsunami, Cyclone, and Heatwave generate without MaterialProperty error', () => {
      const viewer = createMockViewer();
      const sim = new DisasterSimulation(viewer);

      // Verify Flood simulation (default)
      expect(sim.activeScenario).toBe(SCENARIO_TYPES.FLOOD);
      expect(sim.entities.length).toBeGreaterThan(0);

      // Verify Tsunami simulation
      sim.setScenario(SCENARIO_TYPES.TSUNAMI);
      sim.generate();
      expect(sim.activeScenario).toBe(SCENARIO_TYPES.TSUNAMI);
      expect(sim.isRunning).toBe(true);
      expect(sim.entities.length).toBeGreaterThan(0);

      // Verify Cyclone simulation
      sim.setScenario(SCENARIO_TYPES.CYCLONE);
      sim.generate();
      expect(sim.activeScenario).toBe(SCENARIO_TYPES.CYCLONE);
      expect(sim.isRunning).toBe(true);
      expect(sim.entities.length).toBeGreaterThan(0);

      // Verify Heatwave simulation
      sim.setScenario(SCENARIO_TYPES.HEATWAVE);
      sim.generate();
      expect(sim.activeScenario).toBe(SCENARIO_TYPES.HEATWAVE);
      expect(sim.isRunning).toBe(true);
      expect(sim.entities.length).toBeGreaterThan(0);

      // Verify Pause, Resume, Reset, Clear
      sim.pause();
      expect(sim.isRunning).toBe(false);

      sim.start();
      expect(sim.isRunning).toBe(true);

      sim.reset();
      expect(sim.simulationTime).toBe(0);
      expect(sim.isRunning).toBe(false);

      sim.clear();
      expect(sim.entities.length).toBe(0);

      sim.destroy();
    });
  });

  // ==========================================
  // PHASE 4 VERIFICATION: UNIFIED CHATBOT
  // ==========================================
  describe('Phase 4 — Unified Command Center Chatbot', () => {
    it('3. processes queries, returns real responses, and handles state correctly', async () => {
      const mockFacilities = [
        {
          name: 'Indira Gandhi Govt General Hospital',
          category: 'hospital',
          latitude: 11.935,
          longitude: 79.832,
          address: 'Victor Simonel St, White Town',
          phone: '0413-2336050',
        },
      ];

      const panel = new IntelligencePanel({
        facilities: mockFacilities,
        parent: null,
      });

      // Submit a location search query
      await panel._handleUserQuery('Where is the nearest hospital in Mudaliarpet?');

      const lastBotMsg = panel.chatMessages.filter((m) => m.sender === 'bot').pop();
      expect(lastBotMsg).toBeTruthy();
      expect(lastBotMsg.text).toContain('Indira Gandhi Govt General Hospital');
      expect(lastBotMsg.isThinking).toBeFalsy();
      expect(panel._isQueryProcessing).toBe(false);
    });
  });
});
