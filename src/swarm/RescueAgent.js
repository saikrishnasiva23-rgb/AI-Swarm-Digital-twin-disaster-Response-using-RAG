/**
 * Rescue Agent (AI Swarm Specialist).
 * Evaluates rescue urgency, life-safety hazards, reported casualties, and staging requirements.
 * Adheres strictly to safety protocols: never promises ETA or claims unverified dispatch.
 */

export class RescueAgent {
  constructor() {
    this.name = 'Rescue Agent';
    this.role = 'Rescue Prioritization & Life-Safety Operational Planning';
  }

  /**
   * Evaluates incoming disaster emergency report.
   * @param {object} incidentReport
   * @param {string} incidentReport.disasterType 'flood' | 'tsunami' | 'cyclone' | 'heatwave'
   * @param {string} incidentReport.locationName e.g. 'Mudaliarpet'
   * @param {number} incidentReport.severity 1..4
   * @param {number} [incidentReport.peopleTrapped=0]
   * @param {number} [incidentReport.injured=0]
   * @param {string} [incidentReport.accessibility='LIMITED'] 'OPEN' | 'LIMITED' | 'CUT_OFF'
   * @param {Array} [incidentReport.nearbyFacilities=[]]
   * @returns {object} structured Rescue assessment
   */
  evaluate(incidentReport) {
    const {
      disasterType = 'flood',
      locationName = 'Mudaliarpet',
      severity = 2,
      peopleTrapped = 0,
      injured = 0,
      accessibility = 'LIMITED',
      nearbyFacilities = [],
    } = incidentReport;

    // Determine Rescue Priority Level
    let priorityLevel = 'MODERATE';
    if (peopleTrapped > 0 || injured > 0 || severity >= 3) {
      priorityLevel = severity === 4 || peopleTrapped > 5 ? 'CRITICAL' : 'HIGH';
    } else if (severity === 1) {
      priorityLevel = 'LOW';
    }

    // Required equipment & team types based on scenario
    const equipmentNeeds = [];
    if (disasterType === 'flood' || disasterType === 'tsunami') {
      equipmentNeeds.push('Inflatable motorized rescue boats (IRBs)', 'Lifejackets & throw-bags', 'Rope rescue kits', 'High-axle disaster trucks');
    } else if (disasterType === 'cyclone') {
      equipmentNeeds.push('Tree cutters & power chain-saws', 'Debris clearance earthmovers', 'Emergency generators', 'Search & rescue canine units');
    } else if (disasterType === 'heatwave') {
      equipmentNeeds.push('Mobile air-conditioned cooling vans', 'ORS & IV hydration fluids', 'Emergency medical stretchers');
    }

    // Relevant nearby rescue facilities from Digital Twin
    const relevantUnits = nearbyFacilities
      .filter((f) => f.category === 'rescue' || f.category === 'fire')
      .slice(0, 3)
      .map((f) => ({
        id: f.id,
        name: f.name,
        category: f.category,
        distance: f.distanceText || 'Proximity verified',
      }));

    return {
      agent: this.name,
      role: this.role,
      status: 'COMPLETED',
      timestamp: new Date().toISOString(),
      rescuePriority: priorityLevel,
      urgentNeeds: [
        peopleTrapped > 0 ? `${peopleTrapped} reported trapped citizens requiring immediate evacuation` : 'Precautionary evacuation of vulnerable residents',
        injured > 0 ? `${injured} injured individuals requiring medical triage` : 'Pre-positioning of medical first-response teams',
      ],
      suggestedRescueAreas: [
        `${locationName} low-lying residential clusters and ground-floor dwellings`,
        'Intersections near municipal drainage channels & flood escape corridors',
      ],
      relevantRescueUnits: relevantUnits,
      equipmentNeeds,
      safetyConcerns: [
        accessibility === 'CUT_OFF' ? 'Road transit cut off: Aerial or waterborne access required.' : 'Transit roads impaired; verify bridge structural integrity before crossing.',
        'High risk of submerged electrical hazards and swift-water undertow.',
      ],
      nextStepsForResponders: [
        'Establish incident command post on elevated ground outside the inundation perimeter.',
        'Verify reports of trapped residents using aerial/drone reconnaissance or verified emergency phone lines.',
        'Deploy rescue personnel only in multi-member teams equipped with personal flotation devices and radio relays.',
      ],
      constraints: {
        dispatchConfirmed: false,
        dispatchNotice: 'Dispatch status: Pending confirmation by official EOC (1077/112). No automated deployment executed.',
        etaPromised: null,
      },
    };
  }
}
