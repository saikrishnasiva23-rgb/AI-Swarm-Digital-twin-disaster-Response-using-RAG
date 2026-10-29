import { describe, it, expect } from 'vitest';
import { DisasterSimulation, SCENARIO_TYPES, SIM_ZONES, EVACUATION_ROUTES } from '../../src/simulation/DisasterSimulation.js';
import { RESCUE_UNITS, ROAD_CLOSURES, TACTICAL_PINS } from '../../src/simulation/RescueResponseManager.js';
import { EARTHQUAKE_EPICENTER, STRUCTURAL_IMPACT_POINTS } from '../../src/simulation/EarthquakeSimulation.js';

// Minimal mock viewer for headless Node test environment
function createMockViewer() {
  const added = [];
  return {
    entities: {
      add: (ent) => {
        added.push(ent);
        return ent;
      },
      remove: (ent) => {
        const idx = added.indexOf(ent);
        if (idx !== -1) added.splice(idx, 1);
      },
      values: added,
    },
    scene: {
      requestRender: () => {},
      preRender: {
        addEventListener: () => () => {},
      },
    },
    camera: {
      flyTo: () => {},
      setView: () => {},
      heading: 0,
      pitch: -0.5,
    },
  };
}

describe('DisasterSimulation Engine', () => {
  it('initializes with default flood scenario and builds flood entities', () => {
    const viewer = createMockViewer();
    const sim = new DisasterSimulation(viewer);

    expect(sim.activeScenario).toBe(SCENARIO_TYPES.FLOOD);
    expect(sim.severity).toBe(2);
    expect(sim.entities.length).toBeGreaterThan(0);
    const metrics = sim.getMetrics();
    expect(metrics.scenario).toBe('flood');
    expect(metrics.metrics.floodDepthM).toBeTruthy();
    expect(metrics.isIllustrative).toBe(true);
    sim.destroy();
  });

  it('switches between all 5 disaster scenarios including Earthquake and updates overlays', () => {
    const viewer = createMockViewer();
    const sim = new DisasterSimulation(viewer);

    // Tsunami
    sim.setScenario(SCENARIO_TYPES.TSUNAMI);
    expect(sim.activeScenario).toBe(SCENARIO_TYPES.TSUNAMI);
    expect(sim.entities.length).toBeGreaterThan(0);
    const tsunamiMetrics = sim.getMetrics();
    expect(tsunamiMetrics.metrics.surgeHeightM).toBeTruthy();

    // Cyclone
    sim.setScenario(SCENARIO_TYPES.CYCLONE);
    expect(sim.activeScenario).toBe(SCENARIO_TYPES.CYCLONE);
    expect(sim.entities.length).toBeGreaterThan(0);
    const cycloneMetrics = sim.getMetrics();
    expect(cycloneMetrics.metrics.windSpeed).toBeTruthy();

    // Earthquake
    sim.setScenario(SCENARIO_TYPES.EARTHQUAKE);
    expect(sim.activeScenario).toBe(SCENARIO_TYPES.EARTHQUAKE);
    expect(sim.earthquakeSim.entities.length).toBeGreaterThan(0);
    const eqMetrics = sim.getMetrics();
    expect(eqMetrics.metrics.earthquakeMag).toBe('6.4 Mw');

    // Heatwave
    sim.setScenario(SCENARIO_TYPES.HEATWAVE);
    expect(sim.activeScenario).toBe(SCENARIO_TYPES.HEATWAVE);
    expect(sim.entities.length).toBeGreaterThan(0);
    const heatMetrics = sim.getMetrics();
    expect(heatMetrics.metrics.ambientTemp).toBeTruthy();

    sim.destroy();
  });

  it('adjusts severity scale (1 to 4) and clamps bounds correctly', () => {
    const viewer = createMockViewer();
    const sim = new DisasterSimulation(viewer);

    sim.setSeverity(4);
    expect(sim.severity).toBe(4);
    expect(sim.getMetrics().severityLabel).toBe('Critical Disaster');

    sim.setSeverity(10); // Should clamp to 4
    expect(sim.severity).toBe(4);

    sim.setSeverity(-1); // Should clamp to 1
    expect(sim.severity).toBe(1);
    expect(sim.getMetrics().severityLabel).toBe('Low Advisory');

    sim.destroy();
  });

  it('supports simulation start, pause, reset timeline progression', () => {
    const viewer = createMockViewer();
    const sim = new DisasterSimulation(viewer);

    expect(sim.isRunning).toBe(false);
    expect(sim.simulationTime).toBe(0);

    sim.start();
    expect(sim.isRunning).toBe(true);

    sim.pause();
    expect(sim.isRunning).toBe(false);

    sim.simulationTime = 30;
    sim.reset();
    expect(sim.simulationTime).toBe(0);
    expect(sim.isRunning).toBe(false);

    sim.destroy();
  });

  it('defines valid Puducherry geographical anchor zones and evacuation corridors', () => {
    expect(SIM_ZONES.MUDALIARPET_BASIN.length).toBeGreaterThanOrEqual(8);
    expect(SIM_ZONES.TSUNAMI_STRIP_CRITICAL.length).toBeGreaterThanOrEqual(8);
    expect(EVACUATION_ROUTES.length).toBe(3);

    for (const route of EVACUATION_ROUTES) {
      expect(route.name).toBeTruthy();
      expect(route.coords.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('verifies AI Rescue units and Earthquake definitions', () => {
    expect(RESCUE_UNITS.length).toBe(4);
    expect(ROAD_CLOSURES.length).toBe(3);
    expect(TACTICAL_PINS.length).toBe(4);
    expect(EARTHQUAKE_EPICENTER.magnitude).toBe('6.4 Mw');
    expect(STRUCTURAL_IMPACT_POINTS.length).toBe(5);
  });
});
