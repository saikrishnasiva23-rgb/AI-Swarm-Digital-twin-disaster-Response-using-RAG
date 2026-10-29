/**
 * SOS alert templates shared by the SOS email modal (browser) and the SMTP email service (backend).
 * Pure data — no secrets. Every text is labelled TEST so it cannot be mistaken for a real alert.
 * Keys match the simulation's scenario ids (DisasterSimulation SCENARIO_TYPES).
 */

export const SOS_DISASTER_TYPES = Object.freeze({
  flood: Object.freeze({
    id: 'flood',
    label: 'Flood',
    alertTitle: 'Message 1 — Flood Emergency Test',
    alertText: 'AI SWARM FLOOD ALERT — TEST: A simulated flood emergency has been triggered in the AI Swarm system. Please stay alert, avoid flooded roads and moving water, and follow official evacuation instructions. This is a test message, not a verified real-world emergency.',
    safetyTitle: 'Message 2 — Flood Safety Test',
    safetyText: 'AI SWARM FLOOD SAFETY — TEST: If flooding threatens your location, move to a safer, higher place if possible. Never walk or drive through floodwater. Stay away from electrical wires and equipment exposed to water. Follow official local authority instructions.',
  }),
  tsunami: Object.freeze({
    id: 'tsunami',
    label: 'Tsunami',
    alertTitle: 'Message 1 — Tsunami Emergency Test',
    alertText: 'AI SWARM TSUNAMI ALERT — TEST: A simulated tsunami warning has been triggered in the AI Swarm system for the Puducherry coast. Move away from the beach, harbour and low-lying coastal areas and follow official evacuation instructions. This is a test message, not a verified real-world emergency.',
    safetyTitle: 'Message 2 — Tsunami Safety Test',
    safetyText: 'AI SWARM TSUNAMI SAFETY — TEST: Move inland or to higher ground immediately; do not wait to see the wave. Stay away from the coast until officials declare it safe, because more waves can follow the first. Do not go back for belongings. Follow official local authority instructions.',
  }),
  cyclone: Object.freeze({
    id: 'cyclone',
    label: 'Cyclone',
    alertTitle: 'Message 1 — Cyclone Emergency Test',
    alertText: 'AI SWARM CYCLONE ALERT — TEST: A simulated cyclone warning has been triggered in the AI Swarm system. Expect very strong winds and heavy rain. Stay indoors, secure loose objects, and follow official evacuation instructions. This is a test message, not a verified real-world emergency.',
    safetyTitle: 'Message 2 — Cyclone Safety Test',
    safetyText: 'AI SWARM CYCLONE SAFETY — TEST: Stay inside a strong building, away from windows. If the wind suddenly calms, stay indoors — it may be the eye of the storm. Keep a torch, drinking water and medicines ready. Keep away from fallen power lines. Follow official local authority instructions.',
  }),
  earthquake: Object.freeze({
    id: 'earthquake',
    label: 'Earthquake',
    alertTitle: 'Message 1 — Earthquake Emergency Test',
    alertText: 'AI SWARM EARTHQUAKE ALERT — TEST: A simulated earthquake emergency has been triggered in the AI Swarm system. Be prepared for aftershocks, check for injuries and damage, and follow official instructions. This is a test message, not a verified real-world emergency.',
    safetyTitle: 'Message 2 — Earthquake Safety Test',
    safetyText: 'AI SWARM EARTHQUAKE SAFETY — TEST: During shaking, Drop, Cover and Hold On, away from windows and heavy objects. After the shaking stops, leave damaged buildings carefully, do not use lifts, and stay clear of fallen wires and debris. Follow official local authority instructions.',
  }),
  heatwave: Object.freeze({
    id: 'heatwave',
    label: 'Heatwave',
    alertTitle: 'Message 1 — Heatwave Emergency Test',
    alertText: 'AI SWARM HEATWAVE ALERT — TEST: A simulated extreme-heat emergency has been triggered in the AI Swarm system. Limit outdoor activity during the hottest hours and check on elderly people, children and anyone who is unwell. This is a test message, not a verified real-world emergency.',
    safetyTitle: 'Message 2 — Heatwave Safety Test',
    safetyText: 'AI SWARM HEATWAVE SAFETY — TEST: Drink water often, even if you are not thirsty. Stay in shade or a cool room between 12 pm and 4 pm. Wear light, loose cotton clothing. Call 108 for dizziness, confusion or very high body temperature. Follow official local authority instructions.',
  }),
});

export const DEFAULT_SOS_DISASTER_TYPE = 'flood';

export const SOS_VERIFICATION_EMAIL_TEXT =
  'TEST ONLY: AI Swarm SOS email delivery verification. This is not a real emergency.';

/**
 * @param {string} type scenario id (case-insensitive), e.g. 'flood'
 * @returns {object|null}
 */
export function getSosTemplate(type) {
  const key = String(type || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SOS_DISASTER_TYPES, key) ? SOS_DISASTER_TYPES[key] : null;
}
