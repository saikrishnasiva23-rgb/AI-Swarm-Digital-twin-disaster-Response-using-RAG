/**
 * Coordinator Agent (AI Swarm Orchestrator).
 * Integrates, validates, and cross-checks outputs from:
 * 1. Rescue Agent
 * 2. Allocation Agent
 * 3. Resource Agent
 * 4. Situation Assessment Agent
 * Produces a unified Coordinated Disaster Response Decision Support Plan for human responders.
 */
import { RescueAgent } from './RescueAgent.js';
import { AllocationAgent } from './AllocationAgent.js';
import { ResourceAgent } from './ResourceAgent.js';
import { SituationAssessmentAgent } from './SituationAssessmentAgent.js';

export class CoordinatorAgent {
  constructor() {
    this.name = 'Coordinator Agent';
    this.rescueAgent = new RescueAgent();
    this.allocationAgent = new AllocationAgent();
    this.resourceAgent = new ResourceAgent();
    this.situationAssessmentAgent = new SituationAssessmentAgent();
  }

  /**
   * Alias for deliberate.
   */
  async orchestrateResponse(incidentReport) {
    return this.deliberate(incidentReport);
  }

  /**
   * Runs the complete AI Swarm multi-agent deliberation.
   * @param {object} incidentReport
   * @returns {object} unified coordinated decision support plan
   */
  async deliberate(incidentReport) {
    const startTime = Date.now();

    // 1. Run specialist evaluations with safe failure encapsulation
    let rescueResult = null;
    let allocationResult = null;
    let resourceResult = null;
    let situationResult = null;
    const agentErrors = [];

    try {
      situationResult = this.situationAssessmentAgent.evaluate(incidentReport);
    } catch (e) {
      agentErrors.push({ agent: 'Situation Assessment Agent', error: e.message });
    }

    try {
      rescueResult = this.rescueAgent.evaluate(incidentReport);
    } catch (e) {
      agentErrors.push({ agent: 'Rescue Agent', error: e.message });
    }

    try {
      allocationResult = this.allocationAgent.evaluate(incidentReport, rescueResult);
    } catch (e) {
      agentErrors.push({ agent: 'Allocation Agent', error: e.message });
    }

    try {
      resourceResult = this.resourceAgent.evaluate(incidentReport);
    } catch (e) {
      agentErrors.push({ agent: 'Resource Agent', error: e.message });
    }

    // 2. Cross-check for conflicts and contradictions between agent outputs
    const resolvedConflicts = [];

    // Check conflict between transit status and rescue routes
    if (situationResult && rescueResult) {
      const roadCut = situationResult.criticalRoadClosuresAndObstacles.some((r) => r.toLowerCase().includes('cut off') || r.toLowerCase().includes('submerged'));
      if (roadCut && incidentReport.accessibility !== 'CUT_OFF') {
        resolvedConflicts.push({
          type: 'TRANSIT_DISCREPANCY_RESOLVED',
          finding: 'Situation assessment flagged submerged arterial roads while initial report indicated partial access.',
          resolution: 'Overriding transit classification to HIGH RISK / AVOID SURFACE ROADS. Prioritize watercraft and aerial scouting.',
        });
      }
    }

    // Check conflict between hospital bed assumption vs verified inventory
    if (allocationResult && resourceResult) {
      const unverified = resourceResult.dataFreshnessAndUncertainty.operationalStatusTelemetry.includes('UNVERIFIED');
      if (unverified) {
        resolvedConflicts.push({
          type: 'CAPACITY_UNCERTAINTY_FLAGGED',
          finding: 'Allocation proposed patient transfers while Resource Agent reports live hospital bed telemetry is UNKNOWN.',
          resolution: 'Mandatory voice confirmation via EOC (108 / 1077) before routing critical trauma cases.',
        });
      }
    }

    // 3. Compile Unified Coordinated Response Plan
    const location = incidentReport.locationName || 'Mudaliarpet';
    const severity = incidentReport.severity || 2;
    const severityText = ['Low Advisory', 'Moderate Alert', 'High Emergency', 'Critical Disaster'][severity - 1];

    const plan = {
      coordinator: this.name,
      timestamp: new Date().toISOString(),
      deliberationDurationMs: Date.now() - startTime,
      incidentSummary: {
        incidentLocation: location,
        coordinates: incidentReport.coordinates || '79.8058° N, 11.9178° E (Mudaliarpet)',
        disasterScenario: incidentReport.disasterType || 'flood',
        hazardSeverity: `${severityText} (${severity}/4)`,
        compositeRiskScore: situationResult ? situationResult.compositeRiskScore : 0.5,
        overallRiskLevel: situationResult ? situationResult.riskLevel : 'MODERATE',
      },
      immediateSafetyDirectives: [
        '⚠️ DO NOT attempt to walk, swim, or drive through flowing water or flooded roads.',
        'Move vulnerable citizens to upper storeys; avoid basements and ground-floor enclosures.',
        'Shut off main electrical breaker and domestic gas valves immediately.',
        'Direct emergency assistance requests to Puducherry SDMA Toll-Free: 1077 / 112.',
      ],
      specialistOutputs: {
        rescue: rescueResult,
        allocation: allocationResult,
        resources: resourceResult,
        situationAssessment: situationResult,
      },
      coordinatedOperationalActionPlan: [
        {
          priority: '1. LIFE SAFETY & RESCUE',
          action: rescueResult?.urgentNeeds?.[0] || 'Initiate priority checks for trapped or vulnerable residents.',
          assignedUnits: rescueResult?.relevantRescueUnits?.map((u) => u.name) || ['Puducherry Fire & Rescue', 'Local Police First Responders'],
        },
        {
          priority: '2. RESOURCE DEPLOYMENT',
          action: `Mobilize estimated ${allocationResult?.recommendedAllocations?.ndrfBoatTeams || 2} rescue boats and ${allocationResult?.recommendedAllocations?.ambulances || 4} ambulances to staging area outside inundation zone.`,
          rationale: allocationResult?.allocationRationale || 'Calibrated for reported population footprint.',
        },
        {
          priority: '3. EVACUATION & SHELTERING',
          action: `Direct non-trauma evacuees to nearest accessible relief centres (${allocationResult?.recommendedShelters?.map((s) => s.name).join(', ') || 'Designated relief schools'}).`,
          capacityNotice: 'Capacities are physical estimates; food/water distribution organized by Revenue Department.',
        },
        {
          priority: '4. RECONNAISSANCE & HAZARD MONITORING',
          action: situationResult?.suggestedMonitoringPriorities?.[0] || 'Monitor municipal flood levels and IMD Doppler updates every 30 mins.',
        },
      ],
      resolvedConflicts,
      unknownAndUnverifiedInformation: [
        'Live hospital intensive care bed telemetry (Marked as UNKNOWN pending EOC confirmation).',
        'Real-time water depth telemetry on secondary interior streets.',
        'Exact structural condition of submerged secondary bridges.',
      ],
      governanceNotice: {
        status: 'DECISION_SUPPORT_RECOMMENDATION_ONLY',
        statement: 'This plan is generated by the AI Swarm Decision Support System for human incident commanders. No automated dispatch or resource reservation has been executed.',
        authoritativeEmergencyDispatch: 'Puducherry State Emergency Operations Centre (Toll-Free 1077 / 112).',
      },
      agentErrors,
    };

    return plan;
  }
}
