import { describe, it, expect } from 'vitest';
import { RAGAssistant } from '../src/rag/RAGAssistant.js';

describe('RAG Assistant & Official Government Knowledge Base', () => {
  const assistant = new RAGAssistant();

  it('initializes and indexes all government document chunks', () => {
    expect(assistant.isInitialized).toBe(true);
    expect(assistant.vectorStore.totalDocs).toBeGreaterThanOrEqual(10);
  });

  it('retrieves relevant flood safety guidance for trapped resident', async () => {
    const res = await assistant.ask('I am trapped by floodwater in Mudaliarpet. What should I do?');
    expect(res.answer).toContain('URGENT SAFETY ACTIONS');
    expect(res.answer).toMatch(/highest floor|roof|electrical|switch/i);
    expect(res.citations.length).toBeGreaterThan(0);
    expect(res.citations[0].authority).toContain('National Disaster Management Authority');
  });

  it('retrieves cyclone preparedness instructions with IMD stages', async () => {
    const res = await assistant.ask('What precautions should I take during a cyclone warning?');
    expect(res.answer).toMatch(/cyclone|wind|window|warning/i);
    expect(res.citations.some((c) => c.documentTitle.includes('Cyclones'))).toBe(true);
  });

  it('retrieves tsunami natural warning signs from INCOIS SOP', async () => {
    const res = await assistant.ask('What should I do if the sea water rapidly recedes?');
    expect(res.answer).toMatch(/tsunami|inland|higher ground|reced/i);
    expect(res.citations.some((c) => c.authority.includes('INCOIS'))).toBe(true);
  });

  it('retrieves heatwave hydration and first aid steps', async () => {
    const res = await assistant.ask('How to prevent heat stroke during extreme heat?');
    expect(res.answer).toMatch(/fluids|ors|water|heat/i);
    expect(res.citations.some((c) => c.documentTitle.includes('Heat Wave'))).toBe(true);
  });

  it('handles unrelated queries gracefully without fabricating guidance', async () => {
    const res = await assistant.ask('How do I bake a chocolate cake?');
    expect(res.generationMode).toBe('NO_EVIDENCE');
    expect(res.answer).toContain('Insufficient Official Government Records');
  });
});
