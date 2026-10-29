/**
 * Situation Assessment Agent (AI Swarm Specialist).
 * Evaluates holistic multi-hazard risk, road network vulnerabilities, and environmental trends.
 * Uses transparent, documented rule-based risk scoring matrices.
 */

export class SituationAssessmentAgent {
  constructor() {
    this.name = 'Situation Assessment Agent';
    this.role = 'Holistic Disaster Situation Assessment & Dynamic Risk Evaluation';
  }

  /**
   * Evaluates disaster incident report.
   * @param {object} incidentReport
   * @returns {object} structured situation assessment
   */
  evaluate(incidentReport) {
    const {
      disasterType = 'flood',
      locationName = 'Mudaliarpet',
      severity = 2,
      accessibility = 'LIMITED',
      peopleTrapped = 0,
      injured = 0,
    } = incidentReport;

    // Documented Rule-based Risk Calculation Matrix:
    // Risk Score = 0.40 * HazardSeverity + 0.25 * VulnerabilityScore + 0.20 * TransitAccessibilityLoss + 0.15 * LifeSafetyThreat
    const hazardWeight = (severity / 4) * 0.40;
    const vulnWeight = (locationName.toLowerCase().includes('mudaliarpet') ? 0.9 : 0.6) * 0.25;
    const accessWeight = (accessibility === 'CUT_OFF' ? 1.0 : accessibility === 'LIMITED' ? 0.6 : 0.2) * 0.20;
    const lifeWeight = (peopleTrapped > 0 || injured > 0 ? 0.95 : 0.3) * 0.15;
    const compositeRiskScore = Math.min(1.0, Math.max(0.0, +(hazardWeight + vulnWeight + accessWeight + lifeWeight).toFixed(2)));

    let riskLevel = 'MODERATE';
    if (compositeRiskScore >= 0.75) riskLevel = 'CRITICAL';
    else if (compositeRiskScore >= 0.55) riskLevel = 'HIGH';
    else if (compositeRiskScore <= 0.35) riskLevel = 'LOW';

    // Summary tailored to scenario
    let situationOverview = '';
    if (disasterType === 'flood') {
      situationOverview = `Monsoon flood event affecting the ${locationName} catchment. Low-elevation depressions are experiencing continuous surface inundation with storm runoff exceeding municipal drainage discharge thresholds.`;
    } else if (disasterType === 'tsunami') {
      situationOverview = `Tsunami coastal wave alert along the Puducherry shoreline. Sea level anomalies and storm run-up impacting the coastal corridor from Kalapet to Veerampattinam.`;
    } else if (disasterType === 'cyclone') {
      situationOverview = `Cyclonic storm system approaching Puducherry coastal sector. High-velocity gale winds, structural debris, and torrential downpours causing extensive tree falls and localized road blockages.`;
    } else if (disasterType === 'heatwave') {
      situationOverview = `Severe heatwave conditions persisting across the Puducherry urban agglomeration. High ambient temperatures combined with humidity creating extreme thermal stress conditions.`;
    }

    return {
      agent: this.name,
      role: this.role,
      status: 'COMPLETED',
      timestamp: new Date().toISOString(),
      situationSummary: situationOverview,
      compositeRiskScore,
      riskLevel,
      riskScoringMethodology: 'Rule-based Multi-Criteria Decision Matrix (40% Hazard Severity, 25% Terrain Vulnerability, 20% Transit Impairment, 15% Reported Casualty Severity). Non-probabilistic.',
      priorityRiskZones: [
        `${locationName} (Direct flood/hazard epicenter)`,
        'Arterial roads connecting to Government General Hospital and JIPMER (Critical lifeline corridors)',
        'Low-lying coastal storm drain outfalls and river confluence zones',
      ],
      criticalRoadClosuresAndObstacles: [
        accessibility === 'CUT_OFF' ? 'Complete transit blockage: Arterial bridges submerged.' : 'Transit compromised: Surface water depths 30-60 cm reported on major cross-streets.',
        'Beware of unanchored objects, floating debris, and open stormwater manholes.',
      ],
      missingCriticalInformation: [
        'Real-time automated water level sensor data along the Sankaraparani riverbed.',
        'Verified structural damage reports for older unreinforced masonry structures in the area.',
        'Exact count of vulnerable bedridden citizens in ground-floor residences.',
      ],
      suggestedMonitoringPriorities: [
        'Monitor IMD radar bulletins and INCOIS coastal surge telemetry updates every 30 minutes.',
        'Track flood pump station discharge rates at the Velrampet lake outlet.',
        'Maintain continuous radio link with Puducherry EOC (1077).',
      ],
    };
  }
}
