import { describe, it, expect } from 'vitest';
import {
  detectLanguage,
  normalizeQueryToEnglish,
  LOCALIZED_HEADINGS,
  LOCALIZED_SUGGESTIONS,
  getLocalizedContacts,
  synthesizeLocalizedGuidance,
} from '../src/rag/multilingualEngine.js';
import { disasterChatBackend } from '../src/api/disasterChatBackend.js';
import { PUDUCHERRY_EMERGENCY_CONTACTS } from '../src/config/emergencyContacts.js';

describe('Multilingual & Voice Assistant Acceptance Tests', () => {
  describe('1. Language Detection & Normalization', () => {
    it('accurately identifies English queries', () => {
      expect(detectLanguage('What should I do during a flood?')).toBe('en');
      expect(detectLanguage('Where is the nearest hospital in Mudaliarpet?')).toBe('en');
      expect(detectLanguage('I need help; someone is trapped in floodwater.')).toBe('en');
    });

    it('accurately identifies Tamil script queries', () => {
      expect(detectLanguage('வெள்ளம் வந்தால் என்ன செய்ய வேண்டும்?')).toBe('ta');
      expect(detectLanguage('எனக்கு அருகில் உள்ள மருத்துவமனை எங்கே?')).toBe('ta');
      expect(detectLanguage('புயல் வரும்போது எங்கு செல்ல வேண்டும்?')).toBe('ta');
      expect(detectLanguage('உடனடி உதவி தேவை')).toBe('ta');
    });

    it('accurately identifies Tanglish queries', () => {
      expect(detectLanguage('Flood vandha enna pannanum?')).toBe('tanglish');
      expect(detectLanguage('En veetukulla thanni varudhu, naan enna panradhu?')).toBe('tanglish');
      expect(detectLanguage('Puducherry la nearest hospital enga irukku?')).toBe('tanglish');
      expect(detectLanguage('Cyclone varumbodhu safe ah enga poganum?')).toBe('tanglish');
      expect(detectLanguage('Yaaravadhu flood water la stuck aagirundha enna seiyanum?')).toBe('tanglish');
      expect(detectLanguage('Emergency number enna?')).toBe('tanglish');
      expect(detectLanguage('Enakku medical help venum.')).toBe('tanglish');
    });

    it('cross-lingually normalizes Tanglish and Tamil to English disaster concepts', () => {
      const floodConcepts = normalizeQueryToEnglish('Flood vandha enna pannanum?');
      expect(floodConcepts).toMatch(/flood|water|house|roof/i);

      const hospitalConcepts = normalizeQueryToEnglish('எனக்கு அருகில் உள்ள மருத்துவமனை எங்கே?');
      expect(hospitalConcepts).toMatch(/hospital|medical/i);

      const trappedConcepts = normalizeQueryToEnglish('Yaaravadhu flood water la stuck aagirundha enna seiyanum?');
      expect(trappedConcepts).toMatch(/trapped|stuck|rescue/i);
    });
  });

  describe('2. Core Acceptance Test Questions Across Three Languages', () => {
    it('answers "What should I do during a flood?" in English with official NDMA grounding', async () => {
      const res = await disasterChatBackend.processQuery({
        message: 'What should I do during a flood?',
        location: { name: 'Mudaliarpet', lon: 79.8058, lat: 11.9178 },
      });
      expect(res.success).toBe(true);
      expect(res.language).toBe('en');
      expect(res.answer).toContain('### Do This First');
      expect(res.answer).toMatch(/floor|roof|breaker|electric|moving water/i);
      expect(res.citations.length).toBeGreaterThan(0);
    });

    it('answers "வெள்ளம் வந்தால் என்ன செய்ய வேண்டும்?" in natural Tamil script', async () => {
      const res = await disasterChatBackend.processQuery({
        message: 'வெள்ளம் வந்தால் என்ன செய்ய வேண்டும்?',
      });
      expect(res.success).toBe(true);
      expect(res.language).toBe('ta');
      expect(res.answer).toContain('### முதலில் இதைச் செய்யுங்கள்');
      expect(res.answer).toMatch(/மின்சார|மேல் தளம்|மாடி|வெள்ள நீர்/);
      expect(res.answer).toContain('112');
      expect(res.answer).toContain('1077');
    });

    it('answers "Flood vandha enna pannanum?" in conversational Tanglish', async () => {
      const res = await disasterChatBackend.processQuery({
        message: 'Flood vandha enna pannanum?',
      });
      expect(res.success).toBe(true);
      expect(res.language).toBe('tanglish');
      expect(res.answer).toContain('### Mudhalla Idhai Seiyavum');
      expect(res.answer).toMatch(/mains|electricity|switch|roof|mel maadi/i);
      expect(res.answer).toContain('112');
      expect(res.answer).toContain('1077');
    });

    it('answers "Cyclone varumbodhu naan enga poganum?" in Tanglish with evacuation and shelter guidance', async () => {
      const res = await disasterChatBackend.processQuery({
        message: 'Cyclone varumbodhu naan enga poganum?',
      });
      expect(res.success).toBe(true);
      expect(res.language).toBe('tanglish');
      expect(res.answer).toMatch(/safe|doors|windows|shelter|cyclone/i);
    });

    it('answers "எனக்கு அருகில் உள்ள மருத்துவமனை எங்கே?" in Tamil with spatial hospital facilities', async () => {
      const res = await disasterChatBackend.processQuery({
        message: 'எனக்கு அருகில் உள்ள மருத்துவமனை எங்கே?',
        location: { name: 'Mudaliarpet', lon: 79.8058, lat: 11.9178 },
      });
      expect(res.success).toBe(true);
      expect(res.language).toBe('ta');
      expect(res.facilities.length).toBeGreaterThan(0);
      expect(res.facilities[0].name).toBeTruthy();
      expect(res.facilities[0].distM).toBeLessThan(3000);
      expect(res.answer).toContain('வரைபடத்தில் பார்க்கவும்');
    });

    it('handles "I need help; someone is trapped in floodwater" with immediate life-safety alert', async () => {
      const res = await disasterChatBackend.processQuery({
        message: 'I need help; someone is trapped in floodwater.',
      });
      expect(res.success).toBe(true);
      expect(res.answer).toContain('URGENT EMERGENCY ALERT');
      expect(res.answer).toMatch(/108|101|112/);
    });
  });

  describe('3. Voice Assistant Simulation & Fallback Tests', () => {
    it('processes recognized spoken English text accurately', async () => {
      const spokenEnglishTranscript = 'I am in Mudaliarpet and water is entering my home what should I do';
      const res = await disasterChatBackend.processQuery({
        message: spokenEnglishTranscript,
      });
      expect(res.success).toBe(true);
      expect(res.language).toBe('en');
      expect(res.answer).toMatch(/electricity|breaker|switch|floor|roof/i);
    });

    it('processes recognized spoken Tamil text accurately', async () => {
      const spokenTamilTranscript = 'எனக்கு உடனடி மருத்துவ உதவி வேண்டும் யாராவது காயமடைந்துள்ளனர்';
      const res = await disasterChatBackend.processQuery({
        message: spokenTamilTranscript,
      });
      expect(res.success).toBe(true);
      expect(res.language).toBe('ta');
      expect(res.answer).toContain('முதலில் இதைச் செய்யுங்கள்');
      expect(res.answer).toMatch(/காயம்|அழுத்தம்|108/);
    });

    it('processes recognized code-switched Tamil-English Tanglish speech', async () => {
      const codeSwitchedTranscript = 'En veetukulla flood water varudhu mains switch off pannalama';
      const res = await disasterChatBackend.processQuery({
        message: codeSwitchedTranscript,
      });
      expect(res.success).toBe(true);
      expect(res.language).toBe('tanglish');
      expect(res.answer).toContain('### Mudhalla Idhai Seiyavum');
      expect(res.answer).toMatch(/switch|off|power|water/i);
    });

    it('provides localized emergency contacts across English, Tamil, and Tanglish', () => {
      const enContacts = getLocalizedContacts('en');
      expect(enContacts).toContain('All Emergencies');
      expect(enContacts).toContain('112');

      const taContacts = getLocalizedContacts('ta');
      expect(taContacts).toContain('அனைத்து அவசர சேவைகள்');
      expect(taContacts).toContain('112');
      expect(taContacts).toContain('1070');
      expect(taContacts).toContain('1077');

      const tanglishContacts = getLocalizedContacts('tanglish');
      expect(tanglishContacts).toContain('All Emergencies');
      expect(tanglishContacts).toContain('Photos & Live GPS share pannalam');
    });

    it('ensures text fallback functions seamlessly when voice is disabled or unpermitted', async () => {
      const res = await disasterChatBackend.processQuery({
        message: 'Where can I get clean drinking water after flood?',
      });
      expect(res.success).toBe(true);
      expect(res.answer).toMatch(/boil|drinking water|purification/i);
    });
  });
});
