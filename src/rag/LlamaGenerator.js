/**
 * Llama-family Model Generator & Grounded Disaster Guidance Synthesizer.
 * Supports local Ollama Llama-3 instances, external Llama API endpoints,
 * and a robust offline grounded synthesis engine when LLM service is offline.
 */

export class LlamaGenerator {
  constructor() {
    this.apiUrl = import.meta.env.VITE_LLAMA_API_URL || 'http://127.0.0.1:11434/api/generate';
    this.modelName = import.meta.env.VITE_LLAMA_MODEL || 'llama3:8b';
    this.apiKey = import.meta.env.VITE_LLAMA_API_KEY || '';
  }

  /**
   * Generates a grounded, actionable response based on retrieved government passages.
   * @param {string} userQuestion
   * @param {Array} retrievedPassages array of { chunk, score }
   * @param {object} [geographicContext=null] optional { locationName, nearbyHospitals, nearbyShelters }
   * @returns {Promise<{ answer: string, citations: Array, mode: string }>}
   */
  async generateResponse(userQuestion, retrievedPassages, geographicContext = null) {
    if (!retrievedPassages || retrievedPassages.length === 0) {
      return {
        answer: '⚠️ **Insufficient Official Government Records Found**\n\nThe available disaster management guidelines (NDMA, IMD, INCOIS, Puducherry SDMA) do not contain verified instructions for this specific query.\n\n**Action:** Please contact the **Puducherry State Emergency Operation Centre** at **1077** or **112** for live official emergency directives.',
        citations: [],
        mode: 'NO_EVIDENCE',
      };
    }

    // Attempt live generation via Llama model
    try {
      const llmAnswer = await this._callLlamaApi(userQuestion, retrievedPassages, geographicContext);
      if (llmAnswer) {
        return {
          answer: llmAnswer,
          citations: this._buildCitations(retrievedPassages),
          mode: `LLAMA_MODEL (${this.modelName})`,
        };
      }
    } catch (err) {
      console.info(`[RAG] Llama local/remote API not reachable (${err.message}), utilizing embedded grounded guidance synthesizer.`);
    }

    // Robust offline grounded synthesis (strictly grounded in retrieved evidence)
    return {
      answer: this._synthesizeGroundedResponse(userQuestion, retrievedPassages, geographicContext),
      citations: this._buildCitations(retrievedPassages),
      mode: 'GROUNDED_GOVERNMENT_RETRIEVAL_ENGINE (Offline/Llama Fallback)',
    };
  }

  async _callLlamaApi(question, passages, geoContext) {
    const contextText = passages.map((p, i) => `[Source ${i + 1}] (${p.chunk.authority}, ${p.chunk.section}, Page ${p.chunk.page}):\n${p.chunk.text}`).join('\n\n');
    let geoPrompt = '';
    if (geoContext) {
      geoPrompt = `\nGeographic Context for Puducherry: User reports location at ${geoContext.locationName}. Relevant nearby facilities: ${geoContext.facilitiesSummary || 'See Digital Twin Map'}.\n`;
    }

    const systemPrompt = `You are the official Puducherry Disaster Response Guidance Assistant. Answer the user's emergency query strictly using the official government guidelines provided below. 
1. Always put urgent, life-saving safety directives at the very top.
2. Ground all facts in the provided sources. Do not invent procedures or telephone numbers.
3. If information is insufficient, state that clearly and direct to 112 / 1077.
4. Keep the language practical, calm, and actionable.

Official Government Sources:
${contextText}
${geoPrompt}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500); // 2.5s timeout for responsive fallback

    const headers = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }

    const res = await fetch(this.apiUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: this.modelName,
        prompt: `${systemPrompt}\n\nUser Question: ${question}\n\nEmergency Response:`,
        stream: false,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    if (!res.ok) throw new Error(`API error ${res.status}`);
    const data = await res.json();
    return data.response || data.choices?.[0]?.message?.content || null;
  }

  _synthesizeGroundedResponse(question, passages, geoContext) {
    const mainChunk = passages[0].chunk;
    const additionalChunks = passages.slice(1);

    let safetyAdvice = mainChunk.text;
    let localGeoAdvice = '';

    if (geoContext && geoContext.locationName) {
      localGeoAdvice = `\n\n📍 **Location Note for ${geoContext.locationName}:**\n` +
        `• Keep an eye on your immediate surroundings in ${geoContext.locationName}.\n` +
        `• Check the nearby hospital and fire station buttons right here in this panel.\n` +
        `• Stay away from flooded roads, waterlogged bridges, and dangling electrical wires.`;
    }

    let extraPoints = '';
    if (additionalChunks.length > 0) {
      extraPoints = '\n\n**Next Steps:**\n' +
        additionalChunks.map((p) => `• **${p.chunk.section}**: ${p.chunk.text}`).join('\n');
    }

    return `🚨 **URGENT SAFETY ACTIONS (Official Protocol):**\n\n### Do This First\n${safetyAdvice}${localGeoAdvice}${extraPoints}\n\n### What to Do Next\n• Keep your phone charged and preserve battery by switching to SMS.\n• Keep emergency drinking water and non-perishable rations ready.\n\n### Get Help\n• Ambulance (Medical Emergency): **108**\n• Fire and Rescue: **101**\n• Police and All Emergencies: **112**\n• Puducherry Disaster Helpline: **1077**`;
  }

  _synthesizeGeneralSafetyResponse(question, geoContext) {
    const loc = geoContext?.locationName || 'Puducherry';
    return `### Do This First\n` +
      `1. **Stay calm and protect yourself first.** Move away from immediate hazards like broken glass, damaged walls, or rising floodwaters.\n` +
      `2. **Check for injuries.** If anyone is hurt, apply gentle pressure to stop bleeding and call for help immediately.\n` +
      `3. **Turn off utilities.** If water is entering your home or you suspect a gas leak, switch off the main electrical breaker and gas cylinders.\n` +
      `4. **Stay informed.** Listen to official announcements from the Puducherry administration and follow guidance from local emergency wardens in ${loc}.\n\n` +
      `### What to Do Next\n` +
      `• Keep your mobile phone charged and use text messages (SMS) to preserve battery.\n` +
      `• Keep safe drinking water, dry food, and essential daily medicines close at hand.\n` +
      `• Check on vulnerable neighbours, especially older people and children.\n\n` +
      `### Get Help\n` +
      `• Ambulance (Medical Emergency): **108**\n` +
      `• Fire and Rescue: **101**\n` +
      `• All-in-One Emergency: **112**\n` +
      `• Puducherry Disaster Helpline: **1077**`;
  }

  _buildCitations(passages) {
    return passages.map((p) => ({
      documentTitle: p.chunk.docTitle,
      authority: p.chunk.authority,
      section: p.chunk.section,
      page: p.chunk.page,
      url: p.chunk.url,
      relevanceScore: Math.round(p.score * 100),
    }));
  }
}
