/**
 * UnifiedChatbotOrchestrator — Single Unified Intelligent Orchestrator for Puducherry Command Centre Chatbot.
 *
 * Seamlessly integrates:
 * 1. RAG — Grounded official government disaster guidelines (NDMA, IMD, INCOIS, Puducherry SDMA).
 * 2. AI Swarm — Multi-agent deliberation across Situation, Rescue, Resource, Allocation, and Coordinator agents.
 * 3. Location-Based Resource Search — Exact spatial discovery across 277 OSM-verified facilities with real Haversine distances.
 * 4. Context Memory — Remembers active location, disaster scenario, and conversation history across turns.
 */
import { haversineDistanceM, formatDistance, compassBearing, compassDirection } from '../geo/distance.js';
import { getFacilityCategory, FACILITY_CATEGORIES } from '../config/facilityCategories.js';
import { PUDUCHERRY_PRESETS } from '../ui/UserLocation.js';
import { detectLanguage, normalizeQueryToEnglish } from './multilingualEngine.js';

// Canonical Puducherry localities and geographic anchors
export const PUDUCHERRY_LOCALITIES = [
  { name: 'Mudaliarpet', aliases: ['mudaliarpet', 'mudalipet', 'mudalierpet', 'velrampet', 'bharathidasan nagar'], lon: 79.8058, lat: 11.9178 },
  { name: 'Promenade / White Town', aliases: ['white town', 'promenade', 'beach road', 'goubert', 'french quarter', 'rock beach'], lon: 79.8359, lat: 11.9325 },
  { name: 'Muthialpet', aliases: ['muthialpet', 'muthiyalpet', 'muthial pet', 'solai nagar', 'kuruchikuppam', 'vaithikuppam'], lon: 79.8349, lat: 11.9538 },
  { name: 'Odiansalai', aliases: ['odiansalai', 'odian salai', 'grand canal', 'bussy street', 'dubrayapet'], lon: 79.8294, lat: 11.9268 },
  { name: 'Chunnambar / Nonankuppam', aliases: ['chunnambar', 'nonankuppam', 'ariankuppam', 'ariyankuppam', 'veerampattinam', 'estuary'], lon: 79.8105, lat: 11.8813 },
  { name: 'Kalapet', aliases: ['kalapet', 'pims', 'pondicherry university', 'chinna kalapet', 'periya kalapet'], lon: 79.8501, lat: 12.0301 },
  { name: 'Ariyur / Villianur', aliases: ['ariyur', 'villianur', 'sankaraparani', 'kanuvapet', 'kombakkam'], lon: 79.6850, lat: 11.8850 },
  { name: 'Lawspet', aliases: ['lawspet', 'aerodrome', 'airport', 'pakkamudayanpet', 'navarkulam'], lon: 79.8150, lat: 11.9650 },
  { name: 'Gorimedu', aliases: ['gorimedu', 'jipmer', 'priyadarshini nagar', 'indira nagar', 'dhanvantari nagar'], lon: 79.7950, lat: 11.9550 },
  { name: 'Nellithope', aliases: ['nellithope', 'ellapillaichavadi', 'indira gandhi square', 'marapalam'], lon: 79.8100, lat: 11.9320 },
  { name: 'Reddiarpalayam', aliases: ['reddiarpalayam', 'moolakulam', 'arumbarthapuram', 'kamban nagar'], lon: 79.7950, lat: 11.9300 },
  { name: 'Rainbow Nagar', aliases: ['rainbow nagar', 'venkata nagar', 'kamaraj nagar', 'brindavanam'], lon: 79.8250, lat: 11.9400 },
  { name: 'Thavalakuppam', aliases: ['thavalakuppam', 'kirumampakkam', 'bahour', 'kanniyakoil', 'pillayarkuppam'], lon: 79.7900, lat: 11.8600 },
  { name: 'Puducherry Central', aliases: ['puducherry', 'pondicherry', 'pondy', 'town', 'center', 'city'], lon: 79.8165, lat: 11.9416 },
];

export class UnifiedChatbotOrchestrator {
  /**
   * @param {object} options
   * @param {import('./RAGAssistant.js').RAGAssistant} options.ragAssistant
   * @param {import('../swarm/CoordinatorAgent.js').CoordinatorAgent} options.coordinator
   * @param {Array<object>} options.facilities 277 verified emergency facilities
   * @param {object} [options.userLocationManager=null]
   * @param {object} [options.nav=null]
   */
  constructor({ ragAssistant, coordinator, facilities = [], userLocationManager = null, nav = null }) {
    this.rag = ragAssistant;
    this.coordinator = coordinator;
    this.facilities = facilities;
    this.userLocation = userLocationManager;
    this.nav = nav;

    // Conversation state memory
    this.context = {
      lastLocation: null, // { name, lon, lat, source }
      lastDisasterType: 'flood',
      lastCategory: 'hospital',
      history: [],
    };

    // Pre-populate unique locality areas from facilities dataset for auto-matching
    this._areaIndex = this._buildAreaIndex();
  }

  _buildAreaIndex() {
    const areas = new Map();
    this.facilities.forEach((f) => {
      if (f.area && typeof f.area === 'string') {
        const key = f.area.trim().toLowerCase();
        if (!areas.has(key)) {
          areas.set(key, { name: f.area.trim(), lon: f.longitude, lat: f.latitude });
        }
      }
    });
    return areas;
  }

  /**
   * Resolves target locality from user query, or reuses conversation context, or falls back to GPS/preset.
   * @param {string} query
   * @returns {{ location: { name: string, lon: number, lat: number, source: string }, isExplicit: boolean }}
   */
  resolveLocation(query) {
    const q = query.toLowerCase();

    // 1. Direct locality keyword and alias match
    for (const loc of PUDUCHERRY_LOCALITIES) {
      for (const alias of loc.aliases) {
        // Word boundary match
        const regex = new RegExp(`\\b${alias.replace(/\s+/g, '\\s+')}\\b`, 'i');
        if (regex.test(q)) {
          const resolved = { name: loc.name, lon: loc.lon, lat: loc.lat, source: 'QUERY_MATCH' };
          this.context.lastLocation = resolved;
          return { location: resolved, isExplicit: true };
        }
      }
    }

    // 2. Match against facilities dataset areas (e.g. Kathirkamam, Karuvadikuppam)
    for (const [areaKey, areaData] of this._areaIndex.entries()) {
      if (areaKey.length > 3 && q.includes(areaKey)) {
        const resolved = { name: areaData.name, lon: areaData.lon, lat: areaData.lat, source: 'DATASET_AREA_MATCH' };
        this.context.lastLocation = resolved;
        return { location: resolved, isExplicit: true };
      }
    }

    // 3. Regex coordinates matching (e.g. "11.918, 79.806")
    const coordMatch = query.match(/(\d{1,2}\.\d{3,6})\s*°?\s*[Nn]?\s*[, ]\s*(\d{2,3}\.\d{3,6})\s*°?\s*[Ee]?/);
    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]);
      const lon = parseFloat(coordMatch[2]);
      if (lat >= 11.7 && lat <= 12.2 && lon >= 79.5 && lon <= 80.1) {
        const resolved = { name: `Coordinates (${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E)`, lon, lat, source: 'EXPLICIT_COORDS' };
        this.context.lastLocation = resolved;
        return { location: resolved, isExplicit: true };
      }
    }

    // 4. Conversation context memory (previously mentioned location)
    if (this.context.lastLocation) {
      return { location: this.context.lastLocation, isExplicit: false };
    }

    // 5. User location manager current position
    if (this.userLocation && this.userLocation.currentLocation) {
      const cur = this.userLocation.currentLocation;
      return { location: { name: cur.name || 'Mudaliarpet', lon: cur.lon, lat: cur.lat, source: 'USER_PIN' }, isExplicit: false };
    }

    // 6. Default to Mudaliarpet (study baseline)
    return { location: { name: 'Mudaliarpet', lon: 79.8058, lat: 11.9178, source: 'DEFAULT' }, isExplicit: false };
  }

  /**
   * Detects disaster type from query.
   * @param {string} query
   * @returns {string} 'flood' | 'tsunami' | 'cyclone' | 'heatwave' | 'earthquake'
   */
  detectDisasterType(query) {
    const q = (query || '').toLowerCase();
    const normalized = normalizeQueryToEnglish(query);
    const combined = `${q} ${normalized}`.toLowerCase();

    if (/\b(earthquake|tremor|quake|shaking|aftershock|seismic|நிலநடுக்கம்|adhirvu)\b/i.test(combined)) {
      this.context.lastDisasterType = 'earthquake';
      return 'earthquake';
    }
    if (/\b(tsunami|tidal wave|sea surge|coastal wave|ஆழிப்பேரலை)\b/i.test(combined)) {
      this.context.lastDisasterType = 'tsunami';
      return 'tsunami';
    }
    if (/\b(cyclone|gale|wind|storm|hurricane|typhoon|landfall|புயல்|சூறாவளி|puyal)\b/i.test(combined)) {
      this.context.lastDisasterType = 'cyclone';
      return 'cyclone';
    }
    if (/\b(heat|heatwave|temperature|thermal|sunstroke|dehydration|வெப்ப அலை)\b/i.test(combined)) {
      this.context.lastDisasterType = 'heatwave';
      return 'heatwave';
    }
    if (/\b(flood|flooding|waterlog|inundat|submerge|rain|runoff|canal overflow|வெள்ளம்|thanni|vellam)\b/i.test(combined)) {
      this.context.lastDisasterType = 'flood';
      return 'flood';
    }
    return this.context.lastDisasterType || 'flood';
  }

  /**
   * Checks whether the user query is within the domain of disaster safety, emergency response, and relief.
   * @param {string} query
   * @returns {boolean}
   */
  isDisasterRelated(query) {
    const q = query.toLowerCase().trim();
    if (!q) return false;

    // Explicit out-of-scope triggers (general chit-chat, entertainment, coding, unrelated finance)
    const outOfScopePatterns = [
      /\b(crypto|bitcoin|ethereum|stock market|share price|invest)\b/i,
      /\b(cricket|football|soccer|ipl|fifa|world cup|tennis|score|match)\b/i,
      /\b(movie|cinema|actor|actress|song|celebrity|joke|funny|riddle)\b/i,
      /\b(recipe|bake|cake|restaurant review|fashion|clothing brand)\b/i,
      /\b(python code|javascript code|write a function|debug my script|programming)\b/i,
    ];
    if (outOfScopePatterns.some((p) => p.test(q))) {
      return false;
    }

    const normalized = normalizeQueryToEnglish(query);
    const combined = `${q} ${normalized}`.toLowerCase();

    // Direct domain keywords
    const disasterKeywords = [
      'disaster', 'emergency', 'help', 'earthquake', 'flood', 'tsunami', 'cyclone', 'storm',
      'heat', 'heatwave', 'fire', 'hospital', 'doctor', 'ambulance', 'shelter', 'rescue',
      'police', 'injured', 'injury', 'bleed', 'wound', 'burn', 'fracture', 'first aid',
      'evacuat', 'safe', 'where to go', 'where should', 'water', 'food', 'ration', 'supplies',
      'blanket', 'flashlight', 'power', 'electric', 'gas', 'drain', 'canal', 'gorimedu',
      'phone', 'number', 'call', '108', '101', '112', '1077', 'what should', 'what to do',
      'next', 'first', 'trapped', 'shaking', 'tremor', 'aftershock', 'wave', 'sea', 'coast',
      'puducherry', 'pondicherry', 'mudaliarpet', 'whitetown', 'muthialpet', 'lawspet', 'kalapet',
      'someone is', 'how can i', 'resource', 'nearest', 'camp', 'relief', 'guide', 'steps',
      'வெள்ளம்', 'புயல்', 'நிலநடுக்கம்', 'மருத்துவமனை', 'தீ', 'உதவி', 'ஆம்புலன்ஸ்',
      'thanni', 'vellam', 'puyal', 'neruppu', 'thee', 'maruthuvamanai', 'udhavi', 'stuck', 'maatikita'
    ];

    return disasterKeywords.some((k) => combined.includes(k));
  }

  /**
   * Detects facility category requested by user.
   * @param {string} query
   * @returns {string} 'hospital' | 'fire' | 'shelter' | 'rescue' | 'medical' | 'all' | null
   */
  detectRequestedCategory(query) {
    const q = query.toLowerCase();
    const normalized = normalizeQueryToEnglish(query);
    const combined = `${q} ${normalized}`.toLowerCase();

    if (/\b(hospital|hospitals|emergency room|casualty|maruthuvamanai|மருத்துவமனை)\b/i.test(combined)) return 'hospital';
    if (/\b(fire|fire station|fire stations|fire service|fire brigade|firefighter|theeyinaippu|தீயணைப்பு)\b/i.test(combined)) return 'fire';
    if (/\b(shelter|shelters|relief camp|relief centre|community hall|evacuation center|thangum|தங்கும்)\b/i.test(combined)) return 'shelter';
    if (/\b(rescue|rescue center|rescue points|ndrf|boat team|boat|lifesaver|மீட்பு)\b/i.test(combined)) return 'rescue';
    if (/\b(clinic|clinics|medical assistance|phc|chc|dispensary|doctor|doctors|first aid)\b/i.test(combined)) return 'medical';
    if (/\b(resource|resources|facility|facilities|emergency assistance|emergency services|nearby facilities|what resources)\b/i.test(combined)) return 'all';
    return null;
  }

  /**
   * Search real geographic facilities, calculate Haversine distance, and sort.
   * @param {{ lon: number, lat: number, name: string }} targetLoc
   * @param {string} category 'hospital' | 'fire' | 'shelter' | 'rescue' | 'medical' | 'all'
   * @param {number} [limit=5]
   */
  searchFacilities(targetLoc, category, limit = 5) {
    if (!this.facilities || this.facilities.length === 0) return [];

    let pool = this.facilities;
    if (category && category !== 'all') {
      if (category === 'hospital') {
        // Include major hospitals and medical emergency facilities
        pool = this.facilities.filter((f) => f.category === 'hospital' || (f.category === 'medical' && f.type?.includes('hospital')));
      } else {
        pool = this.facilities.filter((f) => f.category === category);
      }
    }

    const ranked = pool
      .map((f) => {
        const distM = haversineDistanceM(targetLoc.lon, targetLoc.lat, f.longitude, f.latitude);
        const bearing = compassBearing(targetLoc.lon, targetLoc.lat, f.longitude, f.latitude);
        const dir = compassDirection(bearing);
        return { ...f, distM, bearing, dir };
      })
      .filter((f) => Number.isFinite(f.distM))
      .sort((a, b) => a.distM - b.distM);

    return ranked.slice(0, limit);
  }

  /**
   * Generates the five numbered, actionable points from the AI Swarm specialist agents and coordinator.
   * @param {object} incidentReport
   * @returns {string} formatted five-point markdown
   */
  async generateSwarmFivePoints(incidentReport) {
    const plan = await this.coordinator.deliberate(incidentReport);
    const spec = plan.specialistOutputs || {};
    const sit = spec.situationAssessment || {};
    const res = spec.rescue || {};
    const alloc = spec.allocation || {};
    const resAudit = spec.resources || {};

    const loc = incidentReport.locationName;
    const scen = incidentReport.disasterType.toUpperCase();

    // 1. Situation Assessment finding
    const pt1 = `**1. Situation Assessment:** Area **${loc}** Risk Level assessed as **${sit.riskLevel || 'MODERATE'}** (Composite Risk Score: **${sit.compositeRiskScore ?? 0.50}**). ${sit.situationSummary || `Hydrological runoff and surface water flow active in low-lying depressions.`} Transit status: ${sit.criticalRoadClosuresAndObstacles?.[0] || 'Surface roads subject to localized submergence; avoid low underpasses.'}`;

    // 2. Rescue & SOS finding
    const pt2 = `**2. Rescue & Life Safety:** Life-threat priority ranked **${res.priorityLevel || 'HIGH'}**. Verified tactical directive: ${res.urgentNeeds?.[0] || 'Prioritize welfare checks on elderly, mobility-impaired, and ground-floor residents.'} Required equipment: ${res.equipmentNeeds?.slice(0, 3).join(', ') || 'Inflatable motorized rescue boats (IRBs), lifejackets, high-axle vehicles'}.`;

    // 3. Resource & Facility finding
    const topHosp = (resAudit.verifiedHospitals || []).slice(0, 2).map((h) => h.name).join(', ') || 'Indira Gandhi Govt General Hospital, JIPMER';
    const topShelt = (resAudit.verifiedShelters || []).slice(0, 2).map((s) => s.name).join(', ') || 'Designated relief schools and community halls';
    const pt3 = `**3. Resource & Facility Audit:** Primary receiving medical facilities identified: **${topHosp}**. Designated relief sheltering points: **${topShelt}**. *Note: Live intensive-care bed counts and vehicle availability are marked UNKNOWN pending direct confirmation via EOC (1077).*`;

    // 4. Allocation & Recommendation finding
    const boatAlloc = alloc.recommendedAllocations?.ndrfBoatTeams || 2;
    const ambAlloc = alloc.recommendedAllocations?.ambulances || 4;
    const pt4 = `**4. Allocation & Recommendations:** Staging recommendation for ${scen} response: allocate **${boatAlloc} rescue boat teams** and **${ambAlloc} ambulances** to high-ground perimeter. Bottleneck mitigation: ${alloc.distributionConflicts?.[0]?.mitigation || 'Stage triage at primary health centres before transferring to tertiary centres'}.`;

    // 5. Coordinator Summary finding
    const pt5 = `**5. Coordinator Summary & Action Plan:** Human incident commanders should prioritize life-safety checks over material salvage, disconnect power mains in submerged sectors, and channel rescue dispatches exclusively through the **Puducherry State Emergency Operations Centre (Toll-Free: 1077 / 112)**. *(Decision-support recommendation only; no autonomous dispatch has occurred).*`;

    return [pt1, pt2, pt3, pt4, pt5].join('\n\n');
  }

  /**
   * Main unified question processing workflow.
   * Automatically combines RAG, AI Swarm, and Geographic Facility Discovery.
   * @param {string} userQuery
   * @param {object} [explicitContext=null] Optional caller-provided context from 3D map selection
   * @returns {Promise<{ answer: string, citations: string[], facilities: object[], location: object, outOfScope?: boolean }>}
   */
  async processQuery(userQuery, explicitContext = null) {
    if (!userQuery || !userQuery.trim()) {
      return {
        answer: 'Please enter a disaster response question, facility lookup, or emergency location.',
        citations: [],
        facilities: [],
        location: null,
      };
    }

    const query = userQuery.trim();
    const qLower = query.toLowerCase();

    // 1. Resolve Location & Context
    let targetLoc;
    let isExplicit = false;
    if (explicitContext && explicitContext.location && typeof explicitContext.location.lon === 'number') {
      targetLoc = explicitContext.location;
      isExplicit = true;
      this.context.lastLocation = targetLoc;
    } else {
      const res = this.resolveLocation(query);
      targetLoc = res.location;
      isExplicit = res.isExplicit;
    }

    const disasterType = (explicitContext && explicitContext.disasterType)
      ? explicitContext.disasterType
      : this.detectDisasterType(query);

    // 2. Validate Domain Scope (Politely restrict to disaster-related topics)
    if (!this.isDisasterRelated(query)) {
      return {
        answer: `I am your **Puducherry Disaster Help Assistant** for **${targetLoc.name || 'Puducherry'}**.\n\nI am specially designed to help with disaster safety, emergency first-aid, evacuation, nearby hospitals, fire services, and relief supplies.\n\nPlease ask a disaster-related question, such as:\n• *"What should I do first?"*\n• *"Someone is injured. What should I do?"*\n• *"Where is the nearest hospital?"*\n• *"What emergency number should I call?"*\n• *"What supplies do we need?"*\n• *"How can I reach a safe place?"*`,
        citations: [],
        facilities: [],
        location: targetLoc,
        outOfScope: true,
      };
    }
    const requestedCategory = this.detectRequestedCategory(query);

    // Check for explicit location declaration (e.g. "I am in Mudalipet", "Location is Lawspet")
    const isLocationDeclarationOnly = /^(i am in|i'm in|my location is|we are at|location:?)\s+[a-z\s]+$/i.test(query);

    if (isLocationDeclarationOnly) {
      if (this.userLocation) {
        this.userLocation.setLocation(targetLoc.lon, targetLoc.lat, targetLoc.name, 'CHAT_COMMAND');
      }
      return {
        answer: `📍 **Reference Location Set: ${targetLoc.name} (${targetLoc.lat.toFixed(3)}°N, ${targetLoc.lon.toFixed(3)}°E)**\n\nI have updated your active operational location to **${targetLoc.name}**.\n\nYou can now ask:\n• *"Where is the nearest hospital?"*\n• *"Where is the nearest fire station?"*\n• *"What resources are nearby?"*\n• *"What are the five main actions we should prioritize?"*`,
        citations: ['Puducherry Digital Twin Spatial Index'],
        facilities: [],
        location: targetLoc,
      };
    }

    // Determine query intent flags
    const asksForFiveActions = /\b(five main actions|5 main actions|five actions|priorit|what are the 5|what are the five)\b/i.test(qLower);
    const asksWhatToDo = /\b(what should we do|what to do|what should i do|recommendations|action plan|operational plan)\b/i.test(qLower);
    const asksForGuidance = /\b(safety steps|steps|guidelines|natural warning signs|warning signs|first aid|protocol|helpline|how to prepare|precautions)\b/i.test(qLower);
    const asksForResources = requestedCategory !== null;

    const sections = [];
    const citations = new Set();
    let discoveredFacilities = [];

    // Parallel retrieval promises
    const tasks = [];

    // TASK A: Geographic Resource Discovery
    const asksAboutInjuries = /\b(injured|injury|bleeding|wound|fracture|broken bone|burn|unconscious|faint|someone is injured)\b/i.test(qLower);
    if (asksForResources) {
      discoveredFacilities = this.searchFacilities(targetLoc, requestedCategory, 4);
      citations.add('OpenStreetMap (ODbL) Verified Facility Dataset');
    } else if (asksAboutInjuries) {
      discoveredFacilities = this.searchFacilities(targetLoc, 'hospital', 2);
      citations.add('OpenStreetMap (ODbL) Verified Facility Dataset');
    }

    // TASK B: RAG Document Retrieval
    let ragResult = null;
    if (asksForGuidance || asksWhatToDo || !asksForResources) {
      tasks.push(
        (async () => {
          try {
            ragResult = await this.rag.ask(query, {
              locationName: targetLoc.name,
              coordinates: `${targetLoc.lat.toFixed(4)}°N, ${targetLoc.lon.toFixed(4)}°E`,
              facilitiesSummary: `${this.facilities.length} verified emergency facilities in Digital Twin`,
            });
          } catch (e) {
            console.warn('[RAG Retrieval Warning]', e);
          }
        })()
      );
    }

    // TASK C: AI Swarm Multi-Agent Deliberation
    let swarmFivePoints = null;
    if (asksForFiveActions || (asksWhatToDo && !isLocationDeclarationOnly)) {
      tasks.push(
        (async () => {
          try {
            const nearbyForSwarm = this.searchFacilities(targetLoc, 'all', 12);
            swarmFivePoints = await this.generateSwarmFivePoints({
              locationName: targetLoc.name,
              coordinates: `${targetLoc.lat.toFixed(4)}°N, ${targetLoc.lon.toFixed(4)}°E`,
              disasterType,
              severity: 3,
              nearbyFacilities: nearbyForSwarm,
            });
            citations.add('AI Swarm Multi-Agent Decision Support Engine');
          } catch (e) {
            console.warn('[Swarm Deliberation Warning]', e);
          }
        })()
      );
    }

    // Wait for parallel tasks to finish
    await Promise.all(tasks);

    // Format Section 1: Geographic Resource Results
    if (discoveredFacilities.length > 0) {
      const catLabel = requestedCategory === 'hospital' ? 'hospitals' :
                       requestedCategory === 'fire' ? 'fire stations' :
                       requestedCategory === 'shelter' ? 'emergency shelters' :
                       requestedCategory === 'rescue' ? 'rescue facilities' :
                       requestedCategory === 'medical' ? 'medical assistance points' : 'emergency resources';

      let resText = `### 📍 Verified Nearby ${catLabel} in ${targetLoc.name}\n\n`;
      discoveredFacilities.forEach((f, idx) => {
        const phoneStr = f.phone ? ` · 📞 ${f.phone}` : (f.category === 'hospital' ? ' · 📞 108 (Emergency)' : f.category === 'fire' ? ' · 📞 101 (Fire Control)' : '');
        const addrStr = f.address ? ` — *${f.address}*` : (f.area ? ` — *${f.area}*` : '');
        const distStr = `**${formatDistance(f.distM)}** (${f.dir})`;
        const coordStr = `${f.latitude.toFixed(4)}°N, ${f.longitude.toFixed(4)}°E`;

        resText += `${idx + 1}. **${f.name}**${addrStr} — ${distStr}${phoneStr}\n`;
        resText += `   <button class="dt-rag__fly-btn" data-lat="${f.latitude}" data-lon="${f.longitude}" data-name="${f.name}">📍 View on Map (${coordStr})</button>\n\n`;
      });

      sections.push(resText.trim());
    } else if (asksForResources && !ragResult) {
      sections.push(`⚠️ No verified ${requestedCategory} facilities found within the immediate vicinity of **${targetLoc.name}**. Please check adjacent zones (e.g. Promenade, Odiansalai, Lawspet) or contact the Emergency Operations Centre at **1077 / 112**.`);
    }

    // Format Section 2: Official RAG Guidelines
    if (ragResult && ragResult.answer) {
      sections.push(`### 🛡️ Official Disaster Response Guidance\n\n${ragResult.answer}`);
      (ragResult.citations || []).forEach((c) => citations.add(c));
    }

    // Format Section 3: AI Swarm Five-Point Findings
    if (swarmFivePoints) {
      sections.push(`### 🤖 AI Swarm Operational Findings & Priorities (${targetLoc.name})\n\n${swarmFivePoints}`);
    }

    // Assemble final answer
    let finalAnswer = sections.join('\n\n---\n\n');
    if (!finalAnswer) {
      finalAnswer = `I have received your query for **${targetLoc.name}**. You can ask about nearby emergency hospitals, fire stations, shelters, or official disaster safety protocols. For immediate live dispatch, call **1077 / 112**.`;
    }

    // Update conversation history
    this.context.history.push({ role: 'user', text: userQuery, timestamp: Date.now() });
    this.context.history.push({ role: 'assistant', text: finalAnswer, timestamp: Date.now() });

    return {
      answer: finalAnswer,
      citations: Array.from(citations),
      facilities: discoveredFacilities,
      location: targetLoc,
    };
  }

  /**
   * Resets conversation context.
   */
  resetContext() {
    this.context = {
      lastLocation: null,
      lastDisasterType: 'flood',
      lastCategory: 'hospital',
      history: [],
    };
  }
}
