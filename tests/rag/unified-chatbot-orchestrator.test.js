import { describe, it, expect, beforeEach } from 'vitest';
import { UnifiedChatbotOrchestrator } from '../../src/rag/UnifiedChatbotOrchestrator.js';
import { RAGAssistant } from '../../src/rag/RAGAssistant.js';
import { CoordinatorAgent } from '../../src/swarm/CoordinatorAgent.js';

describe('UnifiedChatbotOrchestrator Acceptance Tests', () => {
  let orchestrator;
  let rag;
  let coordinator;

  // Realistic sample facilities modeled on Puducherry OSM dataset
  const testFacilities = [
    {
      id: 'hospital-vkn',
      name: 'V.K.N. Hospital',
      category: 'hospital',
      type: 'General hospital',
      latitude: 11.921894,
      longitude: 79.815586,
      address: 'Near Police Station, Bharathidasan Nagar, Mudaliarpet 605004',
      area: 'Mudaliarpet',
      phone: '0413-2358899',
    },
    {
      id: 'hospital-ggh',
      name: 'Indira Gandhi Government General Hospital',
      category: 'hospital',
      type: 'General hospital',
      latitude: 11.931920,
      longitude: 79.832501,
      address: 'Rue Victor Simonel, White Town, Puducherry 605001',
      area: 'Puducherry',
      phone: '0413-2225500',
    },
    {
      id: 'fire-main',
      name: 'Pondicherry Fire Service Head Office',
      category: 'fire',
      type: 'Fire station',
      latitude: 11.936000,
      longitude: 79.830000,
      address: 'Dumas Street / Rue Saint Laurent',
      area: 'White Town',
      phone: '101',
    },
    {
      id: 'shelter-mudaliarpet',
      name: 'Mudaliarpet Community Hall Relief Centre',
      category: 'shelter',
      type: 'Relief shelter',
      latitude: 11.918000,
      longitude: 79.814000,
      address: 'Cuddalore Road, Mudaliarpet',
      area: 'Mudaliarpet',
      capacity: 350,
    },
    {
      id: 'rescue-ndrf',
      name: 'Puducherry Central Emergency Rescue Staging Post',
      category: 'rescue',
      type: 'Rescue staging point',
      latitude: 11.928000,
      longitude: 79.825000,
      address: 'Near Grand Canal Spillway',
      area: 'Odiansalai',
    },
  ];

  beforeEach(() => {
    rag = new RAGAssistant();
    coordinator = new CoordinatorAgent();
    orchestrator = new UnifiedChatbotOrchestrator({
      ragAssistant: rag,
      coordinator,
      facilities: testFacilities,
      userLocationManager: null,
      nav: null,
    });
  });

  // Acceptance Test 1: Geographic hospital search in Mudalipet
  it('1. answers "Where is the nearest hospital in Mudalipet?" using real geographic data', async () => {
    const res = await orchestrator.processQuery('Where is the nearest hospital in Mudalipet?');

    expect(res.answer).toContain('Verified Nearby hospitals in Mudaliarpet');
    expect(res.answer).toContain('V.K.N. Hospital');
    expect(res.answer).toContain('Mudaliarpet');
    expect(res.facilities.length).toBeGreaterThan(0);
    expect(res.facilities[0].name).toBe('V.K.N. Hospital');
    expect(res.facilities[0].distM).toBeLessThan(1500); // ~1km from Mudaliarpet center
    expect(res.citations).toContain('OpenStreetMap (ODbL) Verified Facility Dataset');
  });

  // Acceptance Test 2: Fire station search
  it('2. answers "Where is the nearest fire station in Mudalipet?" using actual fire-station locations', async () => {
    const res = await orchestrator.processQuery('Where is the nearest fire station in Mudalipet?');

    expect(res.answer).toContain('Verified Nearby fire stations in Mudaliarpet');
    expect(res.answer).toContain('Pondicherry Fire Service Head Office');
    expect(res.facilities.length).toBe(1);
    expect(res.facilities[0].category).toBe('fire');
  });

  // Acceptance Test 3: RAG official flood safety steps
  it('3. answers "Explain the recommended flood safety steps." from RAG government guidelines', async () => {
    const res = await orchestrator.processQuery('Explain the recommended flood safety steps.');

    expect(res.answer).toContain('Official Disaster Response Guidance');
    // Must contain grounded life-safety rules
    expect(res.answer.toLowerCase()).toMatch(/water|electrical|evacuat|breaker|safety/i);
    expect(res.citations.length).toBeGreaterThan(0);
  });

  // Acceptance Test 4: Combined RAG + Location Search + AI Swarm
  it('4. combines RAG, location search, and AI Swarm for "There is flooding near Mudalipet. What should we do, and where is the nearest hospital?"', async () => {
    const res = await orchestrator.processQuery(
      'There is flooding near Mudalipet. What should we do, and where is the nearest hospital?'
    );

    // Part A: Nearby hospitals
    expect(res.answer).toContain('Verified Nearby hospitals in Mudaliarpet');
    expect(res.answer).toContain('V.K.N. Hospital');

    // Part B: Official RAG guidelines
    expect(res.answer).toContain('Official Disaster Response Guidance');

    // Part C: AI Swarm 5-point findings
    expect(res.answer).toContain('AI Swarm Operational Findings & Priorities');
    expect(res.answer).toContain('1. Situation Assessment:');
    expect(res.answer).toContain('2. Rescue & Life Safety:');
    expect(res.answer).toContain('3. Resource & Facility Audit:');
    expect(res.answer).toContain('4. Allocation & Recommendations:');
    expect(res.answer).toContain('5. Coordinator Summary & Action Plan:');
  });

  // Acceptance Test 5: Context memory across conversation turns
  it('5. maintains location context: "I am in Mudalipet. What resources are nearby?" followed by "What about fire stations?"', async () => {
    // Turn 1: user declares location and asks for nearby resources
    const res1 = await orchestrator.processQuery('I am in Mudalipet. What resources are nearby?');
    expect(res1.answer).toContain('Mudaliarpet');
    expect(orchestrator.context.lastLocation.name).toBe('Mudaliarpet');

    // Turn 2: user asks follow-up WITHOUT repeating the locality
    const res2 = await orchestrator.processQuery('What about fire stations?');
    expect(res2.answer).toContain('Verified Nearby fire stations in Mudaliarpet');
    expect(res2.facilities.length).toBeGreaterThan(0);
    expect(res2.facilities[0].category).toBe('fire');
  });

  // Acceptance Test 6: Five actionable AI Swarm operational findings
  it('6. produces five concrete, actionable findings for "What are the five main actions we should prioritize for this reported flood?"', async () => {
    const res = await orchestrator.processQuery(
      'What are the five main actions we should prioritize for this reported flood?'
    );

    expect(res.answer).toContain('1. Situation Assessment:');
    expect(res.answer).toContain('2. Rescue & Life Safety:');
    expect(res.answer).toContain('3. Resource & Facility Audit:');
    expect(res.answer).toContain('4. Allocation & Recommendations:');
    expect(res.answer).toContain('5. Coordinator Summary & Action Plan:');

    // Verify recommendations are concrete, not theoretical agent job descriptions
    expect(res.answer).toContain('Risk Level');
    expect(res.answer).toContain('Composite Risk Score');
    expect(res.answer).toContain('Life-threat priority');
    expect(res.answer).toContain('rescue boat teams');
    expect(res.answer).toContain('1077');
  });
});
