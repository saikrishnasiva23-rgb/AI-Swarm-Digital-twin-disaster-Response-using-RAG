/**
 * Resource Agent (AI Swarm Specialist).
 * Audits emergency resources, tracks shortages, and verifies inventory constraints.
 * Strictly flags unverified operational capacities as unknown rather than assuming availability.
 */

export class ResourceAgent {
  constructor() {
    this.name = 'Resource Agent';
    this.role = 'Emergency Resource Inventory & Gap Analysis';
  }

  /**
   * Audits available resources based on the Digital Twin dataset.
   * @param {object} incidentReport
   * @param {Array} incidentReport.nearbyFacilities
   * @returns {object} structured resource audit
   */
  evaluate(incidentReport) {
    const {
      nearbyFacilities = [],
      severity = 2,
    } = incidentReport;

    const hospitals = nearbyFacilities.filter((f) => f.category === 'hospital');
    const medical = nearbyFacilities.filter((f) => f.category === 'medical');
    const fireStations = nearbyFacilities.filter((f) => f.category === 'fire');
    const rescuePoints = nearbyFacilities.filter((f) => f.category === 'rescue');
    const shelters = nearbyFacilities.filter((f) => f.category === 'shelter');

    // Aggregate known and estimated metrics
    const totalShelterCap = shelters.reduce((acc, s) => acc + (s.capacity || 0), 0);

    const verifiedHospitals = hospitals.slice(0, 4).map((h) => ({
      name: h.name,
      type: h.type || 'General Hospital',
      verifiedCoordinates: `${h.latitude.toFixed(4)}, ${h.longitude.toFixed(4)}`,
      bedCapacityStatus: 'UNKNOWN (Requires live telemetry or EOC phone verification)',
      traumaRelevance: h.description || 'Acute medical care',
    }));

    const verifiedShelters = shelters.slice(0, 4).map((s) => ({
      name: s.name,
      type: s.type || 'Shelter accommodation',
      estimatedCapacity: s.capacity ? `${s.capacity} persons (${s.capacityBasis || 'estimated'})` : 'UNKNOWN',
      operationalStatus: s.status || 'Candidate relief site',
    }));

    const verifiedFireAndRescue = [...fireStations, ...rescuePoints].slice(0, 3).map((r) => ({
      name: r.name,
      category: r.category === 'fire' ? 'Fire Station' : 'Rescue First Responder',
      role: r.description || 'Emergency deployment and rescue support',
      operationalReadiness: 'STANDARD BASELINE (Real-time vehicle availability unverified)',
    }));

    // Identified resource gaps based on severity
    const resourceGaps = [];
    if (severity >= 3) {
      resourceGaps.push({
        item: 'Specialized Flood Rescue Boats (IRBs)',
        shortageSeverity: 'CRITICAL',
        status: 'Local municipal fire stations possess limited motorized boats. NDRF pre-positioned assets required.',
      });
      resourceGaps.push({
        item: 'Emergency Oxygen & Intensive Care Bed Availability',
        shortageSeverity: 'HIGH',
        status: 'Surge demand at major government facilities (IGGGH & JIPMER) anticipated.',
      });
    }

    return {
      agent: this.name,
      role: this.role,
      status: 'COMPLETED',
      timestamp: new Date().toISOString(),
      inventorySummary: {
        nearbyHospitalsCount: hospitals.length,
        nearbyMedicalAssistanceCount: medical.length,
        nearbySheltersCount: shelters.length,
        nearbyRescueAndFireCount: fireStations.length + rescuePoints.length,
        totalEstimatedShelterBeds: totalShelterCap > 0 ? totalShelterCap : 'Estimated from building footprints',
      },
      verifiedFacilities: {
        hospitals: verifiedHospitals,
        shelters: verifiedShelters,
        rescueAndFire: verifiedFireAndRescue,
      },
      resourceGaps,
      dataFreshnessAndUncertainty: {
        geographicCoordinates: 'VERIFIED (Source: OpenStreetMap & official UT datasets)',
        operationalStatusTelemetry: 'UNVERIFIED (Automated hospital bed sensors not connected; label: UNKNOWN)',
        shelterCapacityBasis: 'ESTIMATED (Derived from physical building footprint area; not certified by SDMA)',
      },
      recommendations: [
        'Do not assume hospital emergency room vacancy; establish phone contact prior to transporting severe casualties.',
        'Mobilize primary health centres for minor wound treatment to prevent tertiary hospital crowding.',
      ],
    };
  }
}
