import { describe, it, expect } from 'vitest';
import { PUDUCHERRY_EMERGENCY_CONTACTS } from '../src/config/emergencyContacts.js';
import { disasterChatBackend } from '../src/api/disasterChatBackend.js';

describe('Disaster Help Assistant & Backend API Test Suite', () => {
  it('has all official verified emergency contacts configured', () => {
    const numbers = PUDUCHERRY_EMERGENCY_CONTACTS.map((c) => c.number);
    expect(numbers).toContain('112');
    expect(numbers).toContain('1070');
    expect(numbers).toContain('1077');
    expect(numbers).toContain('108');
    expect(numbers).toContain('101');
    expect(numbers).toContain('100');
    expect(numbers).toContain('+91 94889 81070');

    // Clickable links verification
    const links = PUDUCHERRY_EMERGENCY_CONTACTS.map((c) => c.telUrl);
    expect(links).toContain('tel:112');
    expect(links).toContain('tel:1077');
    expect(links).toContain('tel:108');
    expect(links).toContain('tel:101');
    expect(links.some((l) => l.includes('wa.me/919488981070'))).toBe(true);
  });

  it('rejects empty messages gracefully with clear error status', async () => {
    const res = await disasterChatBackend.processQuery({ message: '   ' });
    expect(res.error).toBeTruthy();
    expect(res.status).toBe(400);
  });

  it('handles flood safety queries and recommends vertical evacuation', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'There is floodwater entering my house. What should I do now?',
      location: { name: 'Mudaliarpet', lon: 79.8058, lat: 11.9178 },
    });
    expect(res.success).toBe(true);
    expect(res.answer).toMatch(/electric|breaker|switch|floor|roof/i);
    expect(res.citations.length).toBeGreaterThan(0);
    expect(res.aiModelStatus).toBeDefined();
  });

  it('handles cyclone queries with official IMD warning stages', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'The cyclone is approaching Puducherry coast. Where should we go?',
      location: { name: 'Promenade / White Town', lon: 79.8359, lat: 11.9325 },
    });
    expect(res.success).toBe(true);
    expect(res.answer).toMatch(/cyclone|wind|warning|shelter|inland/i);
  });

  it('handles earthquake safety queries with Drop Cover and Hold On', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'An earthquake just happened. What should I do?',
    });
    expect(res.success).toBe(true);
    expect(res.answer).toMatch(/drop|cover|hold|table|aftershock/i);
  });

  it('handles medical emergency queries putting immediate life-safety first', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'Someone is bleeding severely from a deep wound. How can I help?',
    });
    expect(res.success).toBe(true);
    expect(res.answer).toContain('🚨 **URGENT EMERGENCY ALERT');
    expect(res.answer).toMatch(/pressure|clean cloth|108/i);
  });

  it('handles landslide and slope collapse guidance', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'What should we do during a landslide or mudslide?',
    });
    expect(res.success).toBe(true);
    expect(res.answer).toMatch(/slide|debris|slope|mudflow|laterally/i);
  });

  it('handles safe drinking water and disease prevention queries', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'How do I make drinking water safe during flood emergencies?',
    });
    expect(res.success).toBe(true);
    expect(res.answer).toMatch(/boil|water|chlorine|purification/i);
  });

  it('resolves Puducherry locality and discovers nearby hospitals with real distances', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'Which hospital is closest to Mudaliarpet?',
    });
    expect(res.success).toBe(true);
    expect(res.location.name).toContain('Mudaliarpet');
    expect(res.facilities.length).toBeGreaterThan(0);
    expect(res.facilities[0].distM).toBeLessThan(2000);
    expect(res.facilities[0].name).toBeTruthy();
  });

  it('resolves fire stations near White Town / Promenade', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'Where is the nearest fire station in White Town?',
    });
    expect(res.success).toBe(true);
    expect(res.location.name).toContain('Promenade / White Town');
    expect(res.facilities.length).toBeGreaterThan(0);
    expect(res.facilities.some((f) => f.name.toLowerCase().includes('fire'))).toBe(true);
  });

  it('provides care instructions for children, seniors, and persons with disabilities', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'How can we help children and older people in an emergency?',
    });
    expect(res.success).toBe(true);
    expect(res.answer).toMatch(/vulnerable|children|elderly|seniors|medicine|calm/i);
  });

  it('transparently reports model status without faking live AI generation', async () => {
    const res = await disasterChatBackend.processQuery({
      message: 'What should we do if the power goes off in an emergency?',
    });
    expect(res.aiModelStatus).toBeDefined();
    expect(typeof res.aiModelStatus.operational).toBe('boolean');
    expect(res.aiModelStatus.mode).toBeDefined();
  });
});
