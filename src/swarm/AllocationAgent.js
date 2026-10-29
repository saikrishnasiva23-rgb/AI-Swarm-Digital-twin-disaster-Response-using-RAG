/**
 * Allocation Agent (AI Swarm Specialist).
 * Recommends optimal allocation of response teams and emergency resources.
 * Flags resource distribution bottlenecks and unmet sector needs.
 */

export class AllocationAgent {
  constructor() {
    this.name = 'Allocation Agent';
    this.role = 'Resource Allocation Optimization & Distribution Advisory';
  }

  /**
   * Generates allocation recommendations.
   * @param {object} incidentReport
   * @param {object} rescueOutput
   * @returns {object} structured allocation plan
   */
  evaluate(incidentReport, rescueOutput = null) {
    const {
      locationName = 'Mudaliarpet',
      severity = 2,
      populationAffected = 1500,
      nearbyFacilities = [],
    } = incidentReport;

    const hospitals = nearbyFacilities.filter((f) => f.category === 'hospital');
    const shelters = nearbyFacilities.filter((f) => f.category === 'shelter');
    const medicalAssistance = nearbyFacilities.filter((f) => f.category === 'medical');

    // Allocation ratios per 500 affected people based on severity
    const multiplier = Math.ceil(populationAffected / 500);
    const recommendedTeams = {
      ndrfBoatTeams: Math.min(8, Math.max(1, Math.round(multiplier * (severity >= 3 ? 1.5 : 0.7)))),
      ambulances: Math.min(12, Math.max(2, multiplier * 1)),
      fireRescueEngines: Math.min(6, Math.max(1, Math.round(multiplier * 0.5))),
      drinkingWaterTankersLiters: multiplier * 5000,
      emergencyFoodRationsPacks: multiplier * 600,
    };

    // Identified potential distribution conflicts
    const distributionConflicts = [];
    if (severity >= 3) {
      distributionConflicts.push({
        resource: 'Inflatable Motorized Rescue Boats',
        conflict: 'Simultaneous demand across Mudaliarpet basin, Chunnambar estuary, and northern canal corridors.',
        mitigation: 'Prioritize boats for locations with reported medical emergencies or stranded children/elderly.',
      });
      distributionConflicts.push({
        resource: 'Advanced Life Support (ALS) Ambulances',
        conflict: 'Hospital transit bottlenecks along flooded arterial corridors connecting to JIPMER and GGH.',
        mitigation: 'Stage medical assistance at designated primary health centres (PHCs) before secondary transfer.',
      });
    }

    const recommendedShelters = shelters.slice(0, 3).map((s) => ({
      name: s.name,
      estimatedCapacity: s.capacity || 200,
      status: s.status || 'Candidate relief accommodation',
    }));

    return {
      agent: this.name,
      role: this.role,
      status: 'COMPLETED',
      timestamp: new Date().toISOString(),
      prioritySectors: [
        `${locationName} (Direct incident focal area - Priority 1)`,
        'Adjacent low-lying evacuation transit corridors (Priority 2)',
      ],
      recommendedAllocations: recommendedTeams,
      recommendedShelters,
      potentialConflicts: distributionConflicts,
      unmetNeeds: [
        severity >= 3 ? 'High-clearance all-terrain ambulances in short supply locally.' : 'Routine relief supplies adequate.',
        'Official bed capacity in nearest hospitals requires real-time phone verification.',
      ],
      allocationRationale: `Resource allocation calibrated for approximately ${populationAffected} individuals at hazard severity level ${severity}/4. Priority directed to life-safety preservation.`,
      operationalNotice: 'Advisory recommendation only. Actual dispatch authority resides with District Collectorate / SDMA.',
    };
  }
}
