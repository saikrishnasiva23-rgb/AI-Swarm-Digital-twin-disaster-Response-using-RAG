import { describe, it, expect } from 'vitest';
import { RescueAgent, AllocationAgent, ResourceAgent, SituationAssessmentAgent, CoordinatorAgent } from '../src/swarm/index.js';

describe('AI Swarm Multi-Agent System', () => {
  const sampleReport = {
    disasterType: 'flood',
    locationName: 'Mudaliarpet',
    coordinates: '79.8058° E, 11.9178° N',
    severity: 3,
    peopleTrapped: 4,
    injured: 2,
    accessibility: 'LIMITED',
    populationAffected: 2400,
    nearbyFacilities: [
      { id: 'f1', name: 'IGGGH Puducherry', category: 'hospital', latitude: 11.933, longitude: 79.833, type: 'General hospital' },
      { id: 'f2', name: 'Mudaliarpet Relief School', category: 'shelter', latitude: 11.918, longitude: 79.805, capacity: 350 },
      { id: 'f3', name: 'Puducherry Central Fire Station', category: 'fire', latitude: 11.935, longitude: 79.828 },
      { id: 'f4', name: 'Mudaliarpet Police First Responders', category: 'rescue', latitude: 11.917, longitude: 79.806 },
    ],
  };

  it('Rescue Agent prioritizes emergencies without fabricating dispatch or ETA', () => {
    const agent = new RescueAgent();
    const res = agent.evaluate(sampleReport);
    expect(res.rescuePriority).toBe('HIGH');
    expect(res.urgentNeeds.some((n) => n.includes('4 reported trapped'))).toBe(true);
    expect(res.equipmentNeeds).toContain('Inflatable motorized rescue boats (IRBs)');
    expect(res.constraints.dispatchConfirmed).toBe(false);
    expect(res.constraints.etaPromised).toBeNull();
  });

  it('Allocation Agent recommends resources and identifies distribution conflicts', () => {
    const agent = new AllocationAgent();
    const res = agent.evaluate(sampleReport);
    expect(res.recommendedAllocations.ndrfBoatTeams).toBeGreaterThanOrEqual(2);
    expect(res.recommendedAllocations.ambulances).toBeGreaterThanOrEqual(4);
    expect(res.potentialConflicts.length).toBeGreaterThan(0);
    expect(res.potentialConflicts.some((c) => c.resource.includes('Boats'))).toBe(true);
  });

  it('Resource Agent tracks inventory and explicitly marks unknown live capacities', () => {
    const agent = new ResourceAgent();
    const res = agent.evaluate(sampleReport);
    expect(res.inventorySummary.nearbyHospitalsCount).toBe(1);
    expect(res.inventorySummary.nearbySheltersCount).toBe(1);
    expect(res.verifiedFacilities.hospitals[0].bedCapacityStatus).toContain('UNKNOWN');
    expect(res.resourceGaps.some((g) => g.item.includes('Boats'))).toBe(true);
  });

  it('Situation Assessment Agent computes rule-based composite risk score', () => {
    const agent = new SituationAssessmentAgent();
    const res = agent.evaluate(sampleReport);
    expect(res.compositeRiskScore).toBeGreaterThanOrEqual(0.5);
    expect(res.riskScoringMethodology).toContain('Rule-based');
    expect(res.priorityRiskZones[0]).toContain('Mudaliarpet');
  });

  it('Coordinator Agent synthesizes all 4 specialists into a cohesive human-reviewed plan', async () => {
    const coordinator = new CoordinatorAgent();
    const plan = await coordinator.deliberate(sampleReport);

    expect(plan.coordinator).toBe('Coordinator Agent');
    expect(plan.incidentSummary.incidentLocation).toBe('Mudaliarpet');
    expect(plan.immediateSafetyDirectives.length).toBeGreaterThan(0);
    expect(plan.coordinatedOperationalActionPlan.length).toBe(4);
    expect(plan.resolvedConflicts.length).toBeGreaterThan(0);
    expect(plan.governanceNotice.status).toBe('DECISION_SUPPORT_RECOMMENDATION_ONLY');
    expect(plan.specialistOutputs.rescue).toBeTruthy();
    expect(plan.specialistOutputs.allocation).toBeTruthy();
    expect(plan.specialistOutputs.resources).toBeTruthy();
    expect(plan.specialistOutputs.situationAssessment).toBeTruthy();
  });
});
