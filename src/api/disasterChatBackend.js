/**
 * Backend Disaster Chat & Knowledge Retrieval Service.
 * Runs in the Node/Vite backend server context.
 *
 * Responsibilities:
 * 1. Safe, server-side knowledge retrieval across official NDMA, NDRF, IMD, INCOIS, and Puducherry SDMA guidelines.
 * 2. Secure AI model orchestration (Ollama/Llama/Remote LLM) without exposing private API keys to client code.
 * 3. Transparent AI model status reporting (never falsifies LLM generation if offline or invalid key).
 * 4. Grounded official answers with source citations, emergency contacts, and spatial facility references.
 */
import { GOVERNMENT_DOCUMENTS } from '../rag/knowledgeBase.js';
import { VectorStore } from '../rag/VectorStore.js';
import { PUDUCHERRY_EMERGENCY_CONTACTS, formatEmergencyContactsMarkdown } from '../config/emergencyContacts.js';
import { haversineDistanceM, formatDistance, compassBearing, compassDirection } from '../geo/distance.js';
import { detectLanguage, normalizeQueryToEnglish, synthesizeLocalizedGuidance } from '../rag/multilingualEngine.js';

// Canonical Puducherry localities
export const PUDUCHERRY_LOCALITIES = [
  { name: 'Mudaliarpet', aliases: ['mudaliarpet', 'mudalipet', 'mudalierpet', 'velrampet', 'bharathidasan nagar'], lon: 79.8058, lat: 11.9178 },
  { name: 'Promenade / White Town', aliases: ['white town', 'promenade', 'beach road', 'french quarter', 'rock beach'], lon: 79.8359, lat: 11.9325 },
  { name: 'Muthialpet', aliases: ['muthialpet', 'muthiyalpet', 'solai nagar', 'kuruchikuppam', 'vaithikuppam'], lon: 79.8349, lat: 11.9538 },
  { name: 'Odiansalai', aliases: ['odiansalai', 'grand canal', 'bussy street', 'dubrayapet'], lon: 79.8294, lat: 11.9268 },
  { name: 'Chunnambar / Nonankuppam', aliases: ['chunnambar', 'nonankuppam', 'ariankuppam', 'ariyankuppam', 'veerampattinam'], lon: 79.8105, lat: 11.8813 },
  { name: 'Kalapet', aliases: ['kalapet', 'pims', 'pondicherry university', 'chinna kalapet'], lon: 79.8501, lat: 12.0301 },
  { name: 'Ariyur / Villianur', aliases: ['ariyur', 'villianur', 'sankaraparani', 'kanuvapet'], lon: 79.6850, lat: 11.8850 },
  { name: 'Lawspet', aliases: ['lawspet', 'aerodrome', 'airport', 'pakkamudayanpet'], lon: 79.8150, lat: 11.9650 },
  { name: 'Gorimedu', aliases: ['gorimedu', 'jipmer', 'priyadarshini nagar', 'indira nagar'], lon: 79.7950, lat: 11.9550 },
  { name: 'Nellithope', aliases: ['nellithope', 'ellapillaichavadi', 'indira gandhi square'], lon: 79.8100, lat: 11.9320 },
  { name: 'Reddiarpalayam', aliases: ['reddiarpalayam', 'moolakulam', 'arumbarthapuram'], lon: 79.7950, lat: 11.9300 },
  { name: 'Rainbow Nagar', aliases: ['rainbow nagar', 'venkata nagar', 'kamaraj nagar'], lon: 79.8250, lat: 11.9400 },
  { name: 'Thavalakuppam', aliases: ['thavalakuppam', 'kirumampakkam', 'bahour', 'kanniyakoil'], lon: 79.7900, lat: 11.8600 },
  { name: 'Puducherry Central', aliases: ['puducherry', 'pondicherry', 'pondy', 'town', 'center', 'city'], lon: 79.8165, lat: 11.9416 },
];

class DisasterChatBackend {
  constructor() {
    this.vectorStore = new VectorStore();
    this.vectorStore.ingestDocuments(GOVERNMENT_DOCUMENTS);
    this.facilities = [];
    console.info(`[Backend] Ingested ${GOVERNMENT_DOCUMENTS.length} official publications (${this.vectorStore.totalDocs} chunks).`);
  }

  setFacilities(facilitiesList) {
    if (Array.isArray(facilitiesList)) {
      this.facilities = facilitiesList;
    }
  }

  async ensureFacilitiesLoaded() {
    if (this.facilities.length > 0) return;
    try {
      if (typeof window === 'undefined' && typeof process !== 'undefined' && process.versions?.node) {
        const fsMod = 'node:fs';
        const pathMod = 'node:path';
        const fs = await import(/* @vite-ignore */ fsMod);
        const path = await import(/* @vite-ignore */ pathMod);
        const geoPath = path.resolve('public/geographic_data/emergency_facilities.geojson');
        if (fs.existsSync(geoPath)) {
          const data = JSON.parse(fs.readFileSync(geoPath, 'utf8'));
          const list = [];
          for (const f of data.features || []) {
            const p = { ...(f.properties || {}) };
            const lon = Number(p.longitude ?? f.geometry?.coordinates?.[0]);
            const lat = Number(p.latitude ?? f.geometry?.coordinates?.[1]);
            if (p.name && Number.isFinite(lon) && Number.isFinite(lat)) {
              p.longitude = lon;
              p.latitude = lat;
              list.push(p);
            }
          }
          this.facilities = list;
        }
      }
    } catch (e) {
      // In browser, facilities are supplied via parameter
    }
  }

  resolveLocality(text) {
    if (!text || typeof text !== 'string') return null;
    const lower = text.toLowerCase();
    for (const loc of PUDUCHERRY_LOCALITIES) {
      if (loc.aliases.some((a) => lower.includes(a))) {
        return loc;
      }
    }
    return null;
  }

  detectLifeThreat(query) {
    const q = (query || '').toLowerCase();
    return /\b(trapped|bleeding|injury|injured|wound|unconscious|faint|cannot breathe|heart|stroke|electric shock|fire|burn|drowning|swept away|water entering|chest pain|collapse|stuck|maatikita|maatikittom|maatikittanga|aagirundha|thanni varudhu|ratham|kaayam|neruppu|thee|சிக்கி|மாட்டி|காயம்|ரத்தம்|தீ|மயக்கம்)\b/i.test(q);
  }

  detectRequestedFacility(query) {
    const q = (query || '').toLowerCase();
    if (/(\b(hospital|emergency room|casualty|clinic|doctor|phc|medical|maruthuvamanai)\b|மருத்துவமனை|ஆம்புலன்ஸ்)/i.test(q)) return 'hospital';
    if (/(\b(fire|fire station|fire brigade|firefighter|theeyinaippu)\b|தீயணைப்பு)/i.test(q)) return 'fire';
    if (/(\b(shelter|relief camp|community hall|evacuation center|thangum)\b|தங்கும்|முகாம்)/i.test(q)) return 'shelter';
    if (/(\b(rescue|boat|ndrf|sdrf|lifesaver)\b|மீட்பு)/i.test(q)) return 'rescue';
    return null;
  }

  async tryInvokeExternalModel(userMessage, retrievedChunks, geoContext, targetLang = 'en') {
    const apiUrl = process.env.LLAMA_API_URL || process.env.VITE_LLAMA_API_URL || 'http://127.0.0.1:11434/api/generate';
    const modelName = process.env.LLAMA_MODEL || process.env.VITE_LLAMA_MODEL || 'llama3:8b';
    const apiKey = process.env.LLAMA_API_KEY || process.env.VITE_LLAMA_API_KEY || '';

    const langDirective = targetLang === 'ta'
      ? 'Respond strictly in natural Tamil script (தமிழ்).'
      : targetLang === 'tanglish'
      ? 'Respond strictly in natural conversational Tanglish (Tamil words written in English letters).'
      : 'Respond strictly in clear, everyday English.';

    const contextText = retrievedChunks.map((p, i) => `[Source ${i + 1}] (${p.chunk.authority}, ${p.chunk.section}):\n${p.chunk.text}`).join('\n\n');
    const prompt = `You are the official Puducherry Disaster Help Assistant. Answer the citizen's question strictly using the official guidelines below. ${langDirective} Put immediate life-saving actions first. Never advise traversing floodwaters or approaching downed power lines.

Official Guidelines:
${contextText}

Citizen Location: ${geoContext?.locationName || 'Puducherry'}
Question: ${userMessage}
Answer:`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000); // 2s quick timeout

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      const res = await fetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelName,
          prompt,
          stream: false,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeout);
      if (!res.ok) {
        return {
          success: false,
          error: `AI model endpoint returned status ${res.status}`,
          endpoint: apiUrl,
          model: modelName,
        };
      }
      const data = await res.json();
      const content = data.response || data.choices?.[0]?.message?.content;
      if (content) {
        return {
          success: true,
          content,
          endpoint: apiUrl,
          model: modelName,
        };
      }
      return { success: false, error: 'Empty response received from AI model', endpoint: apiUrl, model: modelName };
    } catch (err) {
      clearTimeout(timeout);
      const isConnectionRefused = err.cause?.code === 'ECONNREFUSED' || err.message?.includes('fetch failed') || err.name === 'AbortError';
      const reason = isConnectionRefused
        ? `Local LLM service at ${apiUrl} is not running or not reachable.`
        : err.message;
      return {
        success: false,
        error: reason,
        endpoint: apiUrl,
        model: modelName,
      };
    }
  }

  synthesizeGroundedGuidance(userMessage, retrievedChunks, geoContext, facilityList = []) {
    const isLifeThreat = this.detectLifeThreat(userMessage);
    const locName = geoContext?.locationName || 'Puducherry';

    const mainChunk = retrievedChunks[0]?.chunk;
    const secondaryChunks = retrievedChunks.slice(1);

    let urgentAction = '';
    let nextSteps = '';

    if (mainChunk) {
      urgentAction = mainChunk.text;
    } else {
      urgentAction = `1. **Stay calm and protect your immediate personal safety.** Move away from crumbling walls, fallen power lines, or fast-rising floodwaters.\n2. **Check for injuries.** Apply clean cloth with firm pressure to stop bleeding.\n3. **Turn off main switches.** Switch off electricity breaker and gas cylinders if water is entering or you smell gas.`;
    }

    if (secondaryChunks.length > 0) {
      nextSteps = secondaryChunks
        .map((p) => `• **${p.chunk.section}:** ${p.chunk.text}`)
        .join('\n');
    } else {
      nextSteps = `• Keep your phone charged and preserve battery by switching to SMS text messages.\n• Stay tuned to Puducherry Government and All India Radio advisories.\n• Keep emergency drinking water and non-perishable rations close at hand.`;
    }

    let facilitiesText = '';
    if (facilityList && facilityList.length > 0) {
      facilitiesText = `\n\n### 📍 Verified Nearby Emergency Facilities in ${locName}\n` +
        facilityList.map((f, i) => {
          const distStr = f.distM ? ` — **${formatDistance(f.distM)}** (${f.dir || 'nearby'})` : '';
          const phoneStr = f.phone ? ` · 📞 ${f.phone}` : (f.category === 'hospital' ? ' · 📞 108' : f.category === 'fire' ? ' · 📞 101' : '');
          return `${i + 1}. **${f.name}**${distStr}${phoneStr}\n   <button class="dt-chat__locate-btn" data-locate-lon="${f.longitude}" data-locate-lat="${f.latitude}" data-locate-name="${f.name}">📍 Locate on Map (${f.latitude.toFixed(3)}°N, ${f.longitude.toFixed(3)}°E)</button>`;
        }).join('\n\n');
    }

    const threatPrefix = isLifeThreat
      ? `🚨 **URGENT EMERGENCY ALERT: Immediate Life-Safety Actions First**\n*If someone is in critical danger, call **108** (Ambulance), **101** (Fire), or **112** right now.*\n\n`
      : '';

    return `${threatPrefix}### Do This First\n${urgentAction}\n\n### What to Do Next\n${nextSteps}${facilitiesText}\n\n${formatEmergencyContactsMarkdown()}`;
  }

  async processQuery({ message, history = [], location = null, facilities = [], language = 'auto' }) {
    if (!message || !message.trim()) {
      return {
        error: 'Message cannot be empty. Please ask a disaster or emergency assistance question.',
        status: 400,
      };
    }

    const trimmed = message.trim();

    // 0. Detect or Apply User Language Preference
    const activeLang = (language && language !== 'auto') ? language : detectLanguage(trimmed);

    // 1. Resolve Location Context
    let activeLoc = location;
    const mentionedLoc = this.resolveLocality(trimmed);
    if (mentionedLoc) {
      activeLoc = mentionedLoc;
    } else if (!activeLoc || typeof activeLoc.lon !== 'number') {
      activeLoc = { name: 'Mudaliarpet', lon: 79.8058, lat: 11.9178 };
    }

    // 2. Perform Cross-Lingual Query Expansion & Retrieval
    const expandedEnglishQuery = normalizeQueryToEnglish(trimmed);
    const searchTerms = `${trimmed} ${expandedEnglishQuery}`.trim();
    const retrieved = this.vectorStore.retrieve(searchTerms, 3, 0.03);

    // 3. Search Nearby Facilities if requested
    const requestedCategory = this.detectRequestedFacility(`${trimmed} ${expandedEnglishQuery}`);
    let matchedFacilities = [];
    await this.ensureFacilitiesLoaded();
    const facPool = (facilities && facilities.length > 0) ? facilities : this.facilities;
    if (requestedCategory && facPool && facPool.length > 0) {
      let pool = facPool;
      if (requestedCategory === 'hospital') {
        pool = facPool.filter((f) => f.category === 'hospital' || (f.category === 'medical' && f.type?.includes('hospital')));
      } else {
        pool = facPool.filter((f) => f.category === requestedCategory);
      }

      matchedFacilities = pool
        .map((f) => {
          const distM = haversineDistanceM(activeLoc.lon, activeLoc.lat, f.longitude, f.latitude);
          const bearing = compassBearing(activeLoc.lon, activeLoc.lat, f.longitude, f.latitude);
          const dir = compassDirection(bearing);
          return { ...f, distM, bearing, dir };
        })
        .filter((f) => Number.isFinite(f.distM))
        .sort((a, b) => a.distM - b.distM)
        .slice(0, 3);
    }

    // 4. Life-threat check (cross-lingual)
    const isLifeThreat = this.detectLifeThreat(`${trimmed} ${expandedEnglishQuery}`);

    // 5. Inspect & Attempt External AI Model
    const modelResult = await this.tryInvokeExternalModel(trimmed, retrieved, activeLoc, activeLang);

    let finalAnswer = '';
    let aiModelStatus = null;

    if (modelResult.success && modelResult.content) {
      finalAnswer = modelResult.content;
      aiModelStatus = {
        configured: true,
        operational: true,
        model: modelResult.model,
        mode: 'LIVE_LLM_GENERATION',
      };
    } else {
      // Clear status: Model is offline or unconfigured; generate localized grounded verified answer
      aiModelStatus = {
        configured: Boolean(process.env.LLAMA_API_URL || process.env.VITE_LLAMA_API_URL),
        operational: false,
        error: modelResult.error,
        endpoint: modelResult.endpoint,
        mode: 'GROUNDED_GOVERNMENT_RETRIEVAL_ENGINE',
      };

      finalAnswer = synthesizeLocalizedGuidance({
        lang: activeLang,
        userMessage: trimmed,
        retrievedChunks: retrieved,
        geoContext: activeLoc,
        facilityList: matchedFacilities,
        isLifeThreat,
      });
    }

    // 6. Build Citations
    const citations = retrieved.map((p) => ({
      title: p.chunk.docTitle,
      authority: p.chunk.authority,
      section: p.chunk.section,
      page: p.chunk.page,
      url: p.chunk.url,
      relevanceScore: Math.round(p.score * 100),
    }));

    return {
      success: true,
      answer: finalAnswer,
      citations,
      facilities: matchedFacilities,
      location: activeLoc,
      language: activeLang,
      aiModelStatus,
      timestamp: new Date().toISOString(),
    };
  }
}

export const disasterChatBackend = new DisasterChatBackend();
