/**
 * Multilingual Engine for Puducherry Disaster Response Assistant.
 * Supports:
 * 1. English (en)
 * 2. Tamil script (ta) — தமிழ்
 * 3. Tanglish (tanglish) — Romanized conversational Tamil-English
 *
 * Capabilities:
 * - Language detection (Tamil script regex, Tanglish markers, English baseline)
 * - Cross-lingual query expansion and normalization to canonical disaster concepts
 * - Localized answer synthesis in all three languages
 * - Localized headings, steps, and emergency hotlines
 */
import { formatEmergencyContactsMarkdown } from '../config/emergencyContacts.js';
import { formatDistance } from '../geo/distance.js';

// Tamil script unicode range: \u0B80-\u0BFF
export const TAMIL_SCRIPT_REGEX = /[\u0B80-\u0BFF]/;

// Tanglish lexical markers (phonetic romanized Tamil words)
const TANGLISH_MARKERS = [
  // Question words & pronouns
  'enna', 'engu', 'enga', 'epdi', 'yeppadi', 'eppadi', 'yaaru', 'edhu', 'edhuku', 'yen',
  'naan', 'en', 'enakku', 'engalukku', 'namma', 'namakku', 'avan', 'ava', 'avanga',
  // Verbs & auxiliaries
  'pannanum', 'panradhu', 'seyyanum', 'seiyanum', 'poganum', 'varudhu', 'varum', 'vandha',
  'irukku', 'irukkum', 'venum', 'koodadhu', 'maatikita', 'maatikittom', 'maatikittanga',
  'aagirundha', 'pannunga', 'mudiyuma', 'irundha', 'solunga', 'vaanga', 'pathukonga',
  // Disaster & common nouns
  'thanni', 'veedu', 'veetukulla', 'mazhai', 'vellam', 'puyal', 'thee', 'neruppu', 'kaathu',
  'katru', 'salai', 'aabathu', 'maruthuvamanai', 'udhavi', 'kaapatha', 'kaapathunga',
  'ratham', 'kaayam', 'saapadu', 'kudineer', 'current', 'veliya', 'aduthu', 'moolai',
];

/**
 * Detects whether the text is English, Tamil script, or Tanglish.
 * @param {string} text
 * @returns {'ta' | 'tanglish' | 'en'}
 */
export function detectLanguage(text) {
  if (!text || typeof text !== 'string') return 'en';
  const clean = text.trim();

  // 1. Check for Tamil script characters
  const tamilCharCount = (clean.match(/[\u0B80-\u0BFF]/g) || []).length;
  if (tamilCharCount >= 2 || (clean.length < 10 && tamilCharCount >= 1)) {
    return 'ta';
  }

  // 2. Check for Tanglish lexical markers
  const tokens = clean.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 'en';

  let tanglishHits = 0;
  for (const t of tokens) {
    if (TANGLISH_MARKERS.includes(t)) {
      tanglishHits++;
    }
  }

  // Also check common multi-word Tanglish bigrams
  const cleanLower = clean.toLowerCase();
  const tanglishPhrases = [
    'enna pannanum', 'enna panradhu', 'enga irukku', 'enga poganum', 'thanni varudhu',
    'flood vandha', 'safe ah', 'medical help venum', 'emergency number enna',
    'stuck aagi', 'veetukulla thanni', 'yaaravadhu', 'udhavi venum',
  ];
  const hasTanglishPhrase = tanglishPhrases.some((p) => cleanLower.includes(p));

  if (tanglishHits >= 1 || hasTanglishPhrase) {
    return 'tanglish';
  }

  return 'en';
}

/**
 * Normalizes a Tanglish or Tamil question into English disaster query concepts
 * so that vector retrieval and keyword matching find the correct official guidelines.
 * @param {string} userQuery
 * @returns {string} Normalized English query concepts
 */
export function normalizeQueryToEnglish(userQuery) {
  if (!userQuery) return '';
  const q = userQuery.toLowerCase().trim();

  const concepts = [];

  // Trapped / stuck in building or flood
  if (/(\b(stuck|trapped|maatikita|maatikittom|maatikittanga|aagirundha|buried|rubble)\b|சிக்கி|மாட்டி)/i.test(q)) {
    concepts.push('trapped under collapsed building rubble rescue stranded report 1077');
  }

  // Water entering house / rising flood
  if (/(\b(veetukulla|veetla|thanni varudhu|rising water|water entering|flood water|flood|vellam)\b|வெள்ளம்|தண்ணீர்)/i.test(q)) {
    concepts.push('water entering house rising floodwater electricity breaker vertical evacuation highest floor roof');
  }

  // Cyclone / strong winds
  if (/(\b(cyclone|puyal|storm|gale|wind|kaathu|katru)\b|புயல்|சூறாவளி)/i.test(q)) {
    concepts.push('cyclone warning preparedness IMD stages eye landfall secure shelter windows');
  }

  // Earthquake / shaking
  if (/(\b(earthquake|quake|tremor|shaking|adhirvu|nilanadukkam)\b|நிலநடுக்கம்|அதிர்வு)/i.test(q)) {
    concepts.push('earthquake shaking drop cover hold on sturdy table aftershock evacuation stairs');
  }

  // Medical help / injured / bleeding / hospital
  if (/(\b(hospital|maruthuvamanai|doctor|clinic|medical|injured|bleeding|ratham|kaayam|adi|ambulance|108)\b|மருத்துவமனை|ஆம்புலன்ஸ்|காயம்|ரத்தம்)/i.test(q)) {
    concepts.push('hospital medical emergency first aid bleeding pressure clean cloth fracture ambulance 108');
  }

  // Fire emergency
  if (/(\b(fire|thee|neruppu|smoke|flame)\b|தீ|நெருப்பு|புகை)/i.test(q)) {
    concepts.push('fire emergency stop drop roll crawl low under smoke pass extinguisher 101');
  }

  // Safe places / where to go / evacuation
  if (/(\b(safe|shelter|enga poganum|evacuation|thangum|relief camp)\b|எங்கு செல்ல|பாதுகாப்பான|தங்கும்)/i.test(q)) {
    concepts.push('safe evacuation route shelter relief camp designated school high ground Gorimedu');
  }

  // Emergency contact numbers
  if (/(\b(emergency number|helpline|phone|number enna|call pannanum)\b|எண்|தொடர்பு|உதவி எண்)/i.test(q)) {
    concepts.push('Puducherry emergency helpline numbers 112 1077 108 101 WhatsApp 9488981070');
  }

  // Drinking water / sanitation / food
  if (/(\b(drinking water|kudineer|boil|purification|clean water|saapadu|food)\b|குடிநீர்|உணவு)/i.test(q)) {
    concepts.push('safe drinking water boil 1 minute chlorine tablets food safety leptospirosis disease prevention');
  }

  // Vulnerable groups (children, elderly, disabled)
  if (/(\b(children|kuzhandhainga|older|elderly|periyavanga|seniors|disabled|wheelchair)\b|குழந்தை|முதியவர்)/i.test(q)) {
    concepts.push('care for vulnerable children older elderly prescription medicines calm reassurance identification');
  }

  // Landslide / slope collapse
  if (/(\b(landslide|mudslide|slope|mudflow)\b|சரிவு|மண் சரிவு)/i.test(q)) {
    concepts.push('landslide slope collapse mudflow lateral escape high ground warning signs');
  }

  // Power outage / blackout
  if (/(\b(power|current|blackout|electricity|outage)\b|மின்சாரம்)/i.test(q)) {
    concepts.push('electrical blackout power failure flashlight unplug appliances live wire hazards');
  }

  // Add the user's original query as well (stripping non-alphanumeric)
  const cleanOriginal = q.replace(/[^a-z0-9\s]/g, ' ');
  concepts.push(cleanOriginal);

  return concepts.join(' ');
}

/**
 * Localized translations for UI section headings
 */
export const LOCALIZED_HEADINGS = {
  en: {
    urgentAlert: '🚨 **URGENT EMERGENCY ALERT: Immediate Life-Safety Actions First**',
    threatNote: '*If someone is in critical danger, call **108** (Ambulance), **101** (Fire), or **112** right now.*',
    doThisFirst: '### Do This First',
    whatNext: '### What to Do Next',
    getHelp: '### Get Help',
    nearbyFacilities: '### 📍 Verified Nearby Emergency Facilities in',
    locateBtn: '📍 Locate on Map',
    citationsTitle: 'Verified Official References:',
    disasterAssistant: 'Disaster Help Assistant',
    subtitle: 'Puducherry Emergency Decision & Public Safety Support',
    suggestedTitle: 'Suggested Questions',
  },
  ta: {
    urgentAlert: '🚨 **அவசர எச்சரிக்கை: உடனடியாக செய்ய வேண்டிய முக்கிய பாதுகாப்பு நடவடிக்கைகள்**',
    threatNote: '*உயிருக்கு ஆபத்தான சூழல் இருந்தால் உடனே **108** (ஆம்புலன்ஸ்), **101** (தீயணைப்பு) அல்லது **112** அழையுங்கள்.*',
    doThisFirst: '### முதலில் இதைச் செய்யுங்கள் (Do This First)',
    whatNext: '### அடுத்து என்ன செய்ய வேண்டும்? (What to Do Next)',
    getHelp: '### அவசர உதவிக்கு அழைக்கவும் (Get Help)',
    nearbyFacilities: '### 📍 சரிபார்க்கப்பட்ட அருகில் உள்ள அவசர உதவி மையங்கள் —',
    locateBtn: '📍 வரைபடத்தில் பார்க்கவும்',
    citationsTitle: 'அதிகாரப்பூர்வ அரசு வழிகாட்டுதல்கள்:',
    disasterAssistant: 'பேரிடர் உதவி உதவியாளர் (Disaster Help Assistant)',
    subtitle: 'புதுச்சேரி அவசர பேரிடர் மேலாண்மை & பொதுப் பாதுகாப்பு வழிகாட்டி',
    suggestedTitle: 'பரிந்துரைக்கப்பட்ட கேள்விகள்',
  },
  tanglish: {
    urgentAlert: '🚨 **URGENT EMERGENCY ALERT: Immediate Life-Safety Actions First**',
    threatNote: '*Uyirukku aabathu-na udanae **108** (Ambulance), **101** (Fire), or **112**-ku call pannunga.*',
    doThisFirst: '### Mudhalla Idhai Seiyavum (Do This First)',
    whatNext: '### Aduthu Enna Pannanum? (What to Do Next)',
    getHelp: '### Udhavikku Call Pannavum (Get Help)',
    nearbyFacilities: '### 📍 Verified Nearby Facilities in',
    locateBtn: '📍 Map-la Paarkavum',
    citationsTitle: 'Verified Official References:',
    disasterAssistant: 'Disaster Help Assistant',
    subtitle: 'Puducherry Emergency Decision & Public Safety Support',
    suggestedTitle: 'Suggested Questions',
  },
};

/**
 * Localized translations for verified emergency contacts text
 */
export function getLocalizedContacts(lang = 'en') {
  if (lang === 'ta') {
    return `### 📞 சரிபார்க்கப்பட்ட அவசர உதவி எண்கள் (புதுச்சேரி மற்றும் தேசியம்)\n\n` +
      `• 🚨 **அனைத்து அவசர சேவைகள் (காவல், தீயணைப்பு, ஆம்புலன்ஸ்):** [112](tel:112)\n` +
      `• 🏛️ **மாநில பேரிடர் செயல்பாட்டு மையம் (SEOC):** [1070](tel:1070)\n` +
      `• 🛡️ **மாவட்ட பேரிடர் கட்டுப்பாட்டு அறை (DEOC):** [1077](tel:1077)\n` +
      `• 🚑 **இலவச மருத்துவ ஆம்புலன்ஸ்:** [108](tel:108) அல்லது [102](tel:102)\n` +
      `• 🚒 **தீயணைப்பு மற்றும் மீட்புப் படை:** [101](tel:101)\n` +
      `• 👮 **காவல் கட்டுப்பாட்டு அறை:** [100](tel:100)\n` +
      `• 💬 **புதுச்சேரி பேரிடர் வாட்ஸ்அப் உதவி:** [+91 94889 81070](https://wa.me/919488981070?text=Emergency%20Disaster%20Assistance%20Needed) *(படங்கள் & GPS இருப்பிடம் அனுப்பலாம்)*\n` +
      `• ⚓ **கடலோரக் காவல் படை:** [1093](tel:1093)\n` +
      `• 👶 **குழந்தைகள் உதவி:** [1098](tel:1098) | 👩 **பெண்கள் உதவி:** [1091](tel:1091)`;
  }

  if (lang === 'tanglish') {
    return `### 📞 Verified Emergency Helplines (Puducherry & National)\n\n` +
      `• 🚨 **All Emergencies (Police, Fire, Ambulance):** [112](tel:112)\n` +
      `• 🏛️ **State Disaster Control (SEOC):** [1070](tel:1070)\n` +
      `• 🛡️ **District Disaster Control Room (DEOC):** [1077](tel:1077)\n` +
      `• 🚑 **Free Medical Ambulance:** [108](tel:108) or [102](tel:102)\n` +
      `• 🚒 **Fire & Rescue Service:** [101](tel:101)\n` +
      `• 👮 **Police Control Room:** [100](tel:100)\n` +
      `• 💬 **Puducherry Disaster WhatsApp:** [+91 94889 81070](https://wa.me/919488981070?text=Emergency%20Disaster%20Assistance%20Needed) *(Photos & Live GPS share pannalam)*\n` +
      `• ⚓ **Coastal Security Police:** [1093](tel:1093)\n` +
      `• 👶 **Childline:** [1098](tel:1098) | 👩 **Women Helpline:** [1091](tel:1091)`;
  }

  return formatEmergencyContactsMarkdown();
}

/**
 * Localized suggested questions for each language
 */
export const LOCALIZED_SUGGESTIONS = {
  en: [
    { label: '🌊 Flood safety', q: 'What should I do if my house is flooded?' },
    { label: '🌀 Cyclone precautions', q: 'What precautions should I take during a cyclone warning?' },
    { label: '🌋 Earthquake safety', q: 'An earthquake just happened. What should I do?' },
    { label: '🏥 Find nearby hospitals', q: 'Which hospital is closest to my location?' },
    { label: '📞 Emergency contacts', q: 'What emergency numbers should I call in Puducherry?' },
    { label: '🏃 Evacuation guidance', q: 'Where can I evacuate safely in Puducherry?' },
    { label: '📦 Essential supplies', q: 'What should I carry in an emergency grab bag?' },
    { label: '🚨 Report trapped person', q: 'How do I report someone trapped in floodwater?' },
  ],
  ta: [
    { label: '🌊 வெள்ளப் பாதுகாப்பு', q: 'என் வீட்டிற்குள் வெள்ள நீர் புகுந்தால் என்ன செய்ய வேண்டும்?' },
    { label: '🌀 புயல் முன்னெச்சரிக்கைகள்', q: 'புயல் எச்சரிக்கையின் போது என்ன முன்னெச்சரிக்கை எடுக்க வேண்டும்?' },
    { label: '🌋 நிலநடுக்கப் பாதுகாப்பு', q: 'நிலநடுக்கம் ஏற்பட்டால் உடனடியாக என்ன செய்ய வேண்டும்?' },
    { label: '🏥 அருகில் உள்ள மருத்துவமனை', q: 'எனக்கு அருகில் உள்ள மருத்துவமனை எங்கே உள்ளது?' },
    { label: '📞 அவசர உதவி எண்கள்', q: 'புதுச்சேரியில் அழைக்க வேண்டிய அவசர எண்கள் என்ன?' },
    { label: '🏃 வெளியேறும் பாதுகாப்பான இடம்', q: 'புதுச்சேரியில் பாதுகாப்பாக எங்கு வெளியேற வேண்டும்?' },
    { label: '📦 அவசரத் தேவைகள்', q: 'அவசரப் பையில் என்னென்ன பொருட்கள் வைத்திருக்க வேண்டும்?' },
    { label: '🚨 சிக்கியவர்களைக் காப்பாற்ற', q: 'வெள்ளத்தில் சிக்கியவர்களை எப்படி மீட்புக் குழுவிற்குத் தெரிவிப்பது?' },
  ],
  tanglish: [
    { label: '🌊 Flood vandha enna pannanum?', q: 'En veetukulla thanni varudhu, naan enna panradhu?' },
    { label: '🌀 Cyclone precautions', q: 'Cyclone varumbodhu safe ah enga poganum?' },
    { label: '🌋 Earthquake safety', q: 'Earthquake vandha udanae enna seiyanum?' },
    { label: '🏥 Nearest hospital enga irukku?', q: 'Puducherry la nearest hospital enga irukku?' },
    { label: '📞 Emergency number enna?', q: 'Puducherry emergency helpline number enna?' },
    { label: '🏃 Safe shelter enga poganum?', q: 'Flood vandha safe ah enga poganum?' },
    { label: '📦 Grab bag supplies', q: 'Emergency grab bag-la enna porulgal vachirukkanum?' },
    { label: '🚨 Stuck aagirundha enna seiyanum?', q: 'Yaaravadhu flood water la stuck aagirundha enna seiyanum?' },
  ],
};

/**
 * Localized knowledge synthesizer for Tamil and Tanglish
 * Transforms English official safety guidelines into fluent, accessible Tamil or Tanglish.
 */
export function synthesizeLocalizedGuidance({
  lang = 'en',
  userMessage,
  retrievedChunks = [],
  geoContext = null,
  facilityList = [],
  isLifeThreat = false,
}) {
  const headings = LOCALIZED_HEADINGS[lang] || LOCALIZED_HEADINGS.en;
  const locName = geoContext?.locationName || 'Puducherry';

  // Detect dominant topic
  const qLower = (userMessage || '').toLowerCase();
  const isFlood = /\b(flood|water|thanni|inundat|vellam|வெள்ளம்|தண்ணீர்)\b/i.test(qLower);
  const isCyclone = /\b(cyclone|wind|storm|puyal|kaathu|புயல்|சூறாவளி)\b/i.test(qLower);
  const isEarthquake = /\b(earthquake|quake|tremor|shaking|adhirvu|நிலநடுக்கம்)\b/i.test(qLower);
  const isTrapped = /\b(trapped|stuck|rubble|maatikita|aagirundha|சிக்கி)\b/i.test(qLower);
  const isBleeding = /\b(bleeding|wound|injured|injury|ratham|kaayam|காயம்|ரத்தம்)\b/i.test(qLower);
  const isFire = /\b(fire|neruppu|thee|smoke|burn|தீ|நெருப்பு)\b/i.test(qLower);
  const isDrinkingWater = /\b(drinking water|boil|kudineer|purification|குடிநீர்)\b/i.test(qLower);
  const isVulnerable = /\b(children|elderly|seniors|kuzhandhainga|periyavanga|குழந்தை|முதியவர்)\b/i.test(qLower);
  const isReportTrapped = /\b(report|report trapped|rescued|stranded|தெரிவிப்பது)\b/i.test(qLower);
  const isSupplies = /\b(supplies|grab bag|food|kit|பொருட்கள்|உணவு)\b/i.test(qLower);

  let doFirst = '';
  let whatNext = '';

  if (lang === 'ta') {
    // TAMIL SCRIPT CONTENT
    if (isTrapped) {
      doFirst = `1. **சுவாசத்தைப் பாதுகாக்கவும்:** தூசு மற்றும் சாந்து துகள்கள் உள்ளே செல்லாமல் இருக்க உங்கள் வாய் மற்றும் மூக்கை சுத்தமான துணி அல்லது சட்டையால் மூடவும்.\n` +
        `2. **அமைதியாக இருங்கள், ஆற்றலைச் சேமிக்கவும்:** தொடர்ந்து கத்த வேண்டாம்; அது நீர்ச்சத்து இழப்பை உண்டாக்கும். மீட்புக் குழுவினர் சத்தம் கேட்கும்போது மட்டும் கத்தவும்.\n` +
        `3. **சிக்னல் கொடுக்கவும்:** சுவர்கள் அல்லது குழாய்களில் உலோகம் அல்லது கல்லால் 3 முறை தட்டி (தட்டு-தட்டு-தட்டு) ஒலி எழுப்புங்கள். மீட்புக் குழுவினர் இச்சத்தத்தைக் கவனிப்பார்கள்.\n` +
        `4. **தீக்குச்சிகள் பற்றவைக்க வேண்டாம்:** எரிவாயுக் கசிவு இருந்தால் தீப்பற்றக்கூடும். மொபைல் வெளிச்சத்தைப் பயன்படுத்தவும்.`;
      whatNext = `• சுமை தாங்கும் இடிபாடுகளைத் தள்ள முயற்சிக்க வேண்டாம்; அது மேலும் இடிவை ஏற்படுத்தும்.\n• மொபைல் பேட்டரியைச் சேமிக்க SMS செய்திகளைப் பயன்படுத்தவும்.\n• அதிகாரப்பூர்வ மீட்புக் குழுவின் வழிகாட்டல்களைப் பின்பற்றவும்.`;
    } else if (isFlood) {
      doFirst = `1. **மின்சாரத்தை அணைக்கவும்:** தண்ணீர் வீட்டுக்குள் வரும்போது மெயின் சுவிட்சை (Main Breaker) உடனடியாக ஆஃப் செய்யவும். ஈரான சுவிட்சுகளைத் தொடாதீர்கள்.\n` +
        `2. **எரிவாயுவை அணைக்கவும்:** சமையல் எரிவாயு (LPG) சிலிண்டரின் வால்வை மூடவும்.\n` +
        `3. **மேல் தளம் அல்லது மாடிக்குச் செல்லுங்கள்:** உடனே வீட்டின் மேல் தளம் அல்லது மாடிக்குச் செல்லவும். கீழ் தளத்தில் இருக்க வேண்டாம்.\n` +
        `4. **வெள்ள நீரில் நடக்காதீர்கள்:** 15 செ.மீ ஓடும் வெள்ள நீர் ஒரு மனிதனை அடித்துச் செல்ல போதுமானது. மூழ்கிய சாலைகளில் வாகனங்களை ஓட்டாதீர்கள்.`;
      whatNext = `• அவசரப் பையை (குடிநீர், உலர் உணவு, மருந்துகள், அடையாள அட்டை) பாதுகாப்பாக எடுத்துக்கொள்ளுங்கள்.\n• உதவி தேவைப்பட்டால் மாடியிலிருந்து பிரகாசமான துணியை ஆட்டி அல்லது விசிலடித்து மீட்புக் குழுவிற்குத் தெரிவிக்கவும்.\n• கொதிக்க வைத்த தண்ணீரை மட்டுமே குடிக்கவும்.`;
    } else if (isCyclone) {
      doFirst = `1. **வீட்டுக்குள்ளேயே பாதுகாப்பாக இருங்கள்:** கதவுகள் மற்றும் ஜன்னல்களைப் பூட்டி, ஜன்னல்களிலிருந்து தள்ளி வீட்டின் பாதுகாப்பான உட்பகுதியில் இருக்கவும்.\n` +
        `2. **கூரை மற்றும் பொருட்களைப் பத்திரப்படுத்துங்கள்:** மொட்டை மாடி மற்றும் முற்றத்தில் உள்ள பறக்கக்கூடிய தகரங்கள், பலகைகளை முன்கூட்டியே பாதுகாக்கவும்.\n` +
        `3. **புயலின் கண் (Eye of Storm) அமைதியைக் கண்டு ஏமாறாதீர்கள்:** புயல் காற்று திடீரென நின்றால் உடனே வெளியே வர வேண்டாம்; சிறிது நேரத்தில் எதிர் திசையிலிருந்து அதிக வேகத்தில் காற்று வீசும்.`;
      whatNext = `• குடிநீர் மற்றும் உலர் உணவுகளைச் சேமித்து வைக்கவும்.\n• மொபைல் போன் மற்றும் எமர்ஜென்சி லைட்டுகளை முழுமையாக சார்ஜ் செய்து வைக்கவும்.\n• மரங்கள் மற்றும் மின்கம்பங்களுக்கு அருகில் நிற்கவோ வாகனங்களை நிறுத்தவோ வேண்டாம்.`;
    } else if (isEarthquake) {
      doFirst = `1. **கீழே குனிந்து, மறைந்து, பிடித்துக் கொள்ளுங்கள் (Drop, Cover, Hold On):** உடனடியாகத் தரையில் அமர்ந்து, உறுதியான மேஜையின் அடியில் சென்று தலை மற்றும் கழுத்தைப் பாதுகாக்கவும்.\n` +
        `2. **வெளியே ஓட வேண்டாம்:** நிலநடுக்க அதிர்வின் போது வெளியே ஓடாதீர்கள். விழும் கண்ணாடி மற்றும் கட்டட இடிபாடுகளே அதிக காயங்களை ஏற்படுத்துகின்றன.\n` +
        `3. **ஜன்னல்களை விட்டு விலகியிருங்கள்:** உயரமான பீரோக்கள், மின்விளக்குகள் மற்றும் கண்ணாடி ஜன்னல்களை விட்டு தள்ளி இருங்கள்.`;
      whatNext = `• அதிர்வு நின்ற பிறகு மாடிப்படிகள் வழியாக அமைதியாக வெளியேறவும். லிஃப்டைப் பயன்படுத்த வேண்டாம்.\n• அடுத்தடுத்து வரக்கூடிய பின்-அதிர்வுகளுக்குத் (Aftershocks) தயாராக இருங்கள்.\n• சேதமடைந்த கட்டடங்களுக்குள் மீண்டும் நுழைய வேண்டாம்.`;
    } else if (isBleeding) {
      doFirst = `1. **நேரடி அழுத்தம் கொடுங்கள்:** காயத்தின் மீது சுத்தமான துணி அல்லது துணியை வைத்து கைகளால் 5 முதல் 10 நிமிடங்கள் தொடர்ந்து அழுத்தவும்.\n` +
        `2. **துணியை எடுக்காதீர்கள்:** இரத்தம் நனைந்தால், அதன் மேலேயே மற்றொரு சுத்தமான துணியை வைத்து அழுத்தவும்; அடியில் உள்ள துணியை அகற்ற வேண்டாம்.\n` +
        `3. **108 ஆம்புலன்ஸை அழையுங்கள்:** உடனடியாக **108** எண்ணுக்கு அழைத்து ஆம்புலன்ஸ் வரவழைக்கவும்.\n` +
        `4. **முதுகுத்தண்டு காயமாக இருந்தால் அசைக்காதீர்கள்:** கழுத்து அல்லது முதுகு எலும்பு உடைந்ததாக சந்தேகித்தால், நபரை நகர்த்த வேண்டாம்.`;
      whatNext = `• காயமடைந்தவரை அமைதியாகப் படுக்க வைத்து போர்வையால் கதகதப்பாக வைத்திருக்கவும்.\n• மயக்கமடைந்த நிலையில் இருந்தால் தண்ணீர் அல்லது உணவு கொடுக்க வேண்டாம்.`;
    } else if (isFire) {
      doFirst = `1. **தீயணைப்புத் துறையை அழையுங்கள்:** உடனே **101** அல்லது **112** எண்ணுக்கு அழைத்து தீ விபத்து பற்றித் தெரிவிக்கவும்.\n` +
        `2. **உடனே வெளியேறுங்கள்:** உடமைகளை எடுக்க நேரம் வீணாக்காதீர்கள். கதவைத் திறக்கும் முன் கதவின் பின்புறத்தை கையால் தொட்டுப் பார்க்கவும்; சூடாக இருந்தால் திறக்காதீர்கள்.\n` +
        `3. **புகையின் கீழ் தவழ்ந்து செல்லுங்கள்:** நச்சுப் புகை மேலே ஏறும்; தரையருகே சுவாசிக்க காற்று இருக்கும். மூக்கை ஈரத்துணியால் மூடி தவழ்ந்து செல்லவும்.\n` +
        `4. **ஆடையில் தீப்பற்றினால்:** ஓடாதீர்கள்; நில்லுங்கள், கீழே விழுங்கள், உருளுங்கள் (Stop, Drop, and Roll).`;
      whatNext = `• மின்சாரத் தீ அல்லது எண்ணெய் தீ மீது தண்ணீரை ஊற்ற வேண்டாம்.\n• மாடிப்படிகள் வழியாகவே வெளியேறவும்; லிஃப்டைப் பயன்படுத்தாதீர்கள்.`;
    } else if (isDrinkingWater) {
      doFirst = `1. **தண்ணீரை நன்கு கொதிக்க வைக்கவும்:** குடிநீரை குறைந்தது 1 நிமிடம் கொதிக்க வைத்து ஆறவைத்து மட்டுமே குடிக்கவும்.\n` +
        `2. **குளோரின் மாத்திரைகள்:** கொதிக்க வைக்க முடியாத சூழலில், குடிநீர் சுத்திகரிப்பு மாத்திரைகளைப் பயன்படுத்தி 30 நிமிடங்கள் கழித்துக் குடிக்கவும்.\n` +
        `3. **வெள்ள நீரில் நனைந்த உணவைத் தவிர்க்கவும்:** வெள்ள நீர் பட்ட அல்லது நீண்ட நேரம் கெட்டுப்போன உணவை உண்ணாதீர்கள்.`;
      whatNext = `• எலி காய்ச்சல் (Leptospirosis) மற்றும் வயிற்றுப்போக்கு பரவாமல் இருக்க கைகளை அடிக்கடி சோப்பால் கழுவவும்.\n• நீர்ச்சத்து இழப்பு ஏற்பட்டால் ORS கரைசல் அல்லது உப்பு-சர்க்கரை கரைசல் குடிக்கவும்.`;
    } else if (isVulnerable) {
      doFirst = `1. **அமைதியாக ஆதரவு அளியுங்கள்:** குழந்தைகளுக்கும் முதியவர்களுக்கும் பயம் ஏற்படாதவாறு ஆறுதல் கூறி பெரியவர்களின் பாதுகாப்பில் வைத்திருக்கவும்.\n` +
        `2. **தினசரி மருந்துகள்:** முதியவர்களுக்கான இரத்த அழுத்தம், சர்க்கரை நோய் மருந்துகளை குறைந்தது 7 நாட்களுக்கு அவசரப் பையில் எடுத்து வைக்கவும்.\n` +
        `3. **குழந்தைகளுக்கு அடையாள அட்டை:** சிறிய குழந்தைகளின் கைகளில் அல்லது ஆடையில் பெயர், முகவரி, பெற்றோர் தொடர்பு எண் கொண்ட அட்டையை இணைக்கவும்.`;
      whatNext = `• மாற்றுத்திறனாளிகள் மற்றும் முதியோர்களை வெள்ளம் அதிகரிக்கும் முன்பே பாதுகாப்பான இடங்களுக்கு அழைத்துச் செல்ல ஏற்பாடு செய்யுங்கள்.\n• சக்கர நாற்காலிகள், வாக்கர்கள் போன்ற நடமாட்ட உதவிக் கருவிகளை உடன் எடுத்துச் செல்லுங்கள்.`;
    } else if (isReportTrapped) {
      doFirst = `1. **அவசரக் கட்டுப்பாட்டு அறைக்குத் தெரிவிக்கவும்:** மாவட்டக் கட்டுப்பாட்டு அறை **1077**, தேசிய அவசர எண் **112**, அல்லது தீயணைப்புத் துறை **101** அழையுங்கள்.\n` +
        `2. **துல்லியமான விபரங்களைக் கூறவும்:** இருக்கும் இடம், தெரு பெயர், அருகிலுள்ள கட்டட அடையாளம், சிக்கியுள்ளவர்களின் எண்ணிக்கை, குழந்தைகள் அல்லது காயமடைந்தவர்கள் உள்ளனரா என்ற தகவலைக் கூறவும்.\n` +
        `3. **வாட்ஸ்அப் வழியாக இருப்பிடம் அனுப்பவும்:** புதுச்சேரி பேரிடர் வாட்ஸ்அப் எண் **+91 94889 81070**-க்கு உங்கள் நேரடி ஜிபிஎஸ் இருப்பிடத்தை (Live Location) பகிருங்கள்.`;
      whatNext = `• மீட்புக் குழுவினருக்குத் தெரியும்படி மாடியிலிருந்து வெளிச்சம் காட்டவும் அல்லது வண்ணத் துணியை ஆட்டவும்.\n• மொபைல் போன் பேட்டரியைச் சேமிக்க அத்தியாவசிய தேவைகளுக்கு மட்டும் பயன்படுத்தவும்.`;
    } else if (isSupplies) {
      doFirst = `1. **பாதுகாப்பான குடிநீர்:** ஒரு நபருக்கு ஒரு நாளைக்கு குறைந்தது 3 முதல் 4 லிட்டர் வீதம் 3 நாட்களுக்குத் தேவையான சுத்தமான குடிநீர்.\n` +
        `2. **உலர் உணவுப் பொருட்கள்:** பிஸ்கட், பொரி, கடலை, உலர் பழங்கள் போன்ற சமைக்கத் தேவையில்லாத உலர் உணவுகள்.\n` +
        `3. **முதலுதவிப் பொருட்கள் & மருந்துகள்:** பேண்டேஜ், ஆண்டிசெப்டிக் லிக்விட், பஞ்சு, காய்ச்சல் மாத்திரைகள், மற்றும் தினசரி உட்கொள்ளும் பரிந்துரைக்கப்பட்ட மருந்துகள்.`;
      whatNext = `• சக்திவாய்ந்த எல்இடி டார்ச் லைட், கூடுதல் பேட்டரிகள், விசில்.\n• ஆதார் அட்டை, ரேஷன் கார்டு, காப்பீட்டு ஆவணங்கள், சிறிதளவு பணத்தை வாட்டர்-ப்ரூஃப் பிளாஸ்டிக் பையில் வைக்கவும்.`;
    } else {
      doFirst = `1. **சுய பாதுகாப்பை உறுதி செய்யுங்கள்:** விழக்கூடிய கட்டடப் பகுதிகள், அறுந்து கிடக்கும் மின்கம்பிகள் மற்றும் வெள்ள நீரிலிருந்து விலகி இருங்கள்.\n` +
        `2. **மின்சாரம் மற்றும் எரிவாயுவை அணையுங்கள்:** அவசர நிலை ஏற்பட்டால் உடனே வீட்டு மெயின் சுவிட்ச் மற்றும் கேஸ் சிலிண்டரை மூடவும்.\n` +
        `3. **அரசு அறிவிப்புகளைக் கவனியுங்கள்:** வதந்திகளை நம்பாமல் புதுச்சேரி மாவட்ட ஆட்சியர் மற்றும் பேரிடர் மேலாண்மைத் துறையின் அதிகாரப்பூர்வ தகவல்களைப் பின்பற்றுங்கள்.`;
      whatNext = `• அவசரப் பையை எப்போதும் தயார் நிலையில் வைத்திருங்கள்.\n• அண்டை வீட்டாரையும், முதியவர்களையும் பாதுகாப்பாக இருக்க உதவுங்கள்.\n• அவசர உதவிக்கு **112** அல்லது **1077** எண்ணைத் தொடர்பு கொள்ளுங்கள்.`;
    }
  } else if (lang === 'tanglish') {
    // TANGLISH CONTENT
    if (isTrapped) {
      doFirst = `1. **Swasathai pathukonga:** Dust and sand thool ulle pogama irukka unga vaai and mookka clean cloth illa shirt-la cover pannunga.\n` +
        `2. **Calm ah irunga, energy save pannunga:** Continues ah kathathinga, dehydration aagum. Rescuers satham ketkum pothu mattum sound kudunga.\n` +
        `3. **Signal kudunga:** Wall illa pipes-la stone or metal vachu 3 times (tap-tap-tap) rhythmic ah thattunga. Rescue team idhai kavanipanga.\n` +
        `4. **Matchbox illa lighter use pannatheenga:** Gas leak irundha explode aagalam. Phone torch use pannunga.`;
      whatNext = `• Heavy debris ah push panna vendam; structure collapse aaga vaaipu irukku.\n• Mobile battery save panna SMS use pannunga.\n• Official rescue wardens instructions follow pannunga.`;
    } else if (isFlood) {
      doFirst = `1. **Mains electricity switch-ah udanae off pannunga:** Water veetukulla varumbodhu main power breaker-ah off pannunga. Eera switches-ah thodatheenga.\n` +
        `2. **Gas cylinder valve-ah close pannunga:** Cooking LPG cylinder valve-ah tight ah moodunga.\n` +
        `3. **Mel maadi illa roof-ku poidunga:** Ground floor-la irukkama udanae upper floor illa terrace-ku vertical evacuation pannunga.\n` +
        `4. **Flood water-la nadakkavo vandi ottavo koodadhu:** 15 cm moving water-e aala thalli kondu poidum. Submerged roads-la travel pannatheenga.`;
      whatNext = `• Emergency grab bag (water, dry food, medicines, ID cards) ready ah vachikonga.\n• Rescue thevai-na roof-la irundhu bright cloth wave pannunga illa whistle oothunga.\n• Boiled water mattum kudinga.`;
    } else if (isCyclone) {
      doFirst = `1. **Veetukulla safe ah irunga:** Doors and windows nalla lock pannittu, glass windows-la irundhu thalli inner safe room-la irunga.\n` +
        `2. **Loose roofing sheets secure pannunga:** Terrace and veliya irukkira thagara sheets, loose items-ah munnadiye katti vainga.\n` +
        `3. **Cyclone Eye calm kandu veliya pogadheenga:** Kaathu thideernu ninna udanae veliya pogadheenga; marubadiyum opposite direction-la fast ah kaathu veesum.`;
      whatNext = `• Drinking water and dry snacks store panni vainga.\n• Mobile phones and torch lights-ah full ah charge panni vainga.\n• Maram and electric poles kitta car park pannadheenga.`;
    } else if (isEarthquake) {
      doFirst = `1. **Drop, Cover, and Hold On:** Udanae keezha uthkandhu, sturdy table or desk kitta poi head and neck-ah cover pannikonga.\n` +
        `2. **Veliya odadheenga:** Shake aagum podhu veliya oda koodadhu. Falling bricks and glass pieces-dhaan dangerous.\n` +
        `3. **Windows and tall furniture vitu thalli irunga:** Kannadi jannal and heavy cupboards kitta nirkadheenga.`;
      whatNext = `• Shaking ninnadhum stairs vazhiya safe ah open ground-ku ponga. Lift eppovum use pannadheenga.\n• Aftershocks varalam, alert ah irunga.\n• Damaged buildings-kulla re-enter pannadheenga.`;
    } else if (isBleeding) {
      doFirst = `1. **Direct pressure kudunga:** Kaayathula clean cloth or gauze vachu 5 to 10 minutes kaiyala nalla continuous ah azhuthunga.\n` +
        `2. **Cloth-ah edukadheenga:** Blood soak aana, adhodha mela innoru clean cloth vechukoonga; first cloth-ah edukatheenga.\n` +
        `3. **Udanae 108 ambulance-ku call pannunga:** Emergency medical transfer-ku **108** dial pannunga.\n` +
        `4. **Spine injury irundha move pannadheenga:** Neck or back hurt aagirundha person-ah eppovum move panna koodadhu.`;
      whatNext = `• Injured person-ah calm ah padukka vechu blanket pottu warm ah vachikonga.\n• Unconscious ah irundha water illa food kudukkadheenga.`;
    } else if (isFire) {
      doFirst = `1. **Fire Control-ku call pannunga:** Udanae **101** illa **112** dial panni fire pathi inform pannunga.\n` +
        `2. **Evacuate pannunga:** Porulgal edukka neratha waste pannadheenga. Doors open panradhukku munnadi kaiyala thottu paavunga; heat irundha open pannadheenga.\n` +
        `3. **Smoke irundha keezha crawl pannunga:** Smoke mela pogum, fresh air floor kitta irukkum. Cloth vachu nose cover pannittu thavazhndhu ponga.\n` +
        `4. **Thuni-la thee pudicha:** Odadheenga; Stop, Drop, and Roll pannunga.`;
      whatNext = `• Electrical fire illa oil fire mela water oothadheenga.\n• Stairs vazhiya veliya ponga; lift use pannadheenga.`;
    } else if (isDrinkingWater) {
      doFirst = `1. **Thanni-ya nalla boil pannunga:** Drinking water-ah minimum 1 minute vigorous ah kothikka vechu aaravechu mattum kudinga.\n` +
        `2. **Chlorine tablets:** Boil panna mudiyatha idathula water purification tablets use panni 30 minutes kazhithu kudinga.\n` +
        `3. **Flood water patta food avoid pannunga:** Flood water contaminate aana unavugalai eppovum saappidatheenga.`;
      whatNext = `• Leptospirosis (rat fever) and diarrhea thadukka soap pottu kai kazhuvunga.\n• Dehydration aana ORS packet solution kudinga.`;
    } else if (isVulnerable) {
      doFirst = `1. **Calm ah support pannunga:** Kuzhandhainga and elders-ku bayam varama support pannunga.\n` +
        `2. **Daily medicines pack pannunga:** BP, sugar, heart tablets minimum 7 days-ku emergency bag-la eduthu vainga.\n` +
        `3. **ID tag attach pannunga:** Chinna pasangaloda dress or kaiyila name and phone number ulla tag kattunga.`;
      whatNext = `• Mobility-impaired persons-ah water rise aagaradhukku munnadiye safe place-ku transfer panna help pannunga.\n• Wheelchair, walking stick-ah marakkama kooda eduthu ponga.`;
    } else if (isReportTrapped) {
      doFirst = `1. **Emergency Control Room-ku call pannunga:** District Control Room **1077**, National Helpline **112**, or Fire Service **101** dial pannunga.\n` +
        `2. **Exact details solunga:** Landmark, street name, ethanai per trapped, kids illa pregnant women irukkaangala nu accurate ah solunga.\n` +
        `3. **WhatsApp-la live location share pannunga:** Puducherry Disaster WhatsApp **+91 94889 81070**-ku photo and GPS live pin anupunga.`;
      whatNext = `• Terrace-la irundhu light flash pannunga illa bright cloth wave panni rescue team-ku signal pannunga.\n• Phone battery save panna SMS use pannunga.`;
    } else if (isSupplies) {
      doFirst = `1. **Drinking water:** Oru aalukku per day 3 to 4 litres thozham, 3 days-ku safe drinking water.\n` +
        `2. **Dry non-perishable food:** Biscuits, pori, dry fruits, roasted gram maadhiri cook panna theva illatha food.\n` +
        `3. **First-aid and medicines:** Bandages, antiseptic liquid, paracetamol, ORS packets and unga regular medicines.`;
      whatNext = `• Powerful LED torch with extra batteries, whistle.\n• Aadhaar, ration card, important documents and emergency cash-ah waterproof plastic pouch-la vainga.`;
    } else {
      doFirst = `1. **Personal safety first:** Crumbling walls, disconnected live electric wires, and deep floodwater vitu thalli irunga.\n` +
        `2. **Mains switch & Gas off pannunga:** Danger irundha udanae mains switch and LPG cylinder close pannunga.\n` +
        `3. **Official instructions follow pannunga:** Rumours nambama Puducherry Collectorate and SDMA official announcements mattum follow pannunga.`;
      whatNext = `• Emergency grab bag ready ah vachikonga.\n• Neighbours and elders-ku help pannunga.\n• Help theva-na **112** or **1077**-ku call pannunga.`;
    }
  } else {
    // ENGLISH CONTENT (default)
    if (retrievedChunks.length > 0) {
      doFirst = retrievedChunks[0].chunk.text;
      if (retrievedChunks.length > 1) {
        whatNext = retrievedChunks.slice(1).map((p) => `• **${p.chunk.section}:** ${p.chunk.text}`).join('\n');
      } else {
        whatNext = `• Keep your phone charged and preserve battery by switching to SMS text messages.\n• Stay tuned to Puducherry Government and All India Radio advisories.\n• Keep emergency drinking water and non-perishable rations close at hand.`;
      }
    } else {
      doFirst = `1. **Stay calm and protect your immediate personal safety.** Move away from crumbling walls, fallen power lines, or fast-rising floodwaters.\n2. **Check for injuries.** Apply clean cloth with firm pressure to stop bleeding.\n3. **Turn off main switches.** Switch off electricity breaker and gas cylinders if water is entering or you smell gas.`;
      whatNext = `• Keep your mobile phone charged and use SMS text messages to conserve battery.\n• Keep emergency grab bag with water, food, and daily medicines close at hand.\n• Follow official advisories from Puducherry State Disaster Management Authority.`;
    }
  }

  // Facilities formatting
  let facilitiesText = '';
  if (facilityList && facilityList.length > 0) {
    facilitiesText = `\n\n${headings.nearbyFacilities} **${locName}**\n` +
      facilityList.map((f, i) => {
        const distStr = f.distM ? ` — **${formatDistance(f.distM)}** (${f.dir || 'nearby'})` : '';
        const phoneStr = f.phone ? ` · 📞 ${f.phone}` : (f.category === 'hospital' ? ' · 📞 108' : f.category === 'fire' ? ' · 📞 101' : '');
        return `${i + 1}. **${f.name}**${distStr}${phoneStr}\n   <button class="dt-chat__locate-btn" data-locate-lon="${f.longitude}" data-locate-lat="${f.latitude}" data-locate-name="${f.name}">${headings.locateBtn} (${f.latitude.toFixed(3)}°N, ${f.longitude.toFixed(3)}°E)</button>`;
      }).join('\n\n');
  }

  const threatPrefix = isLifeThreat
    ? `${headings.urgentAlert}\n${headings.threatNote}\n\n`
    : '';

  const contactsSection = getLocalizedContacts(lang);

  return `${threatPrefix}${headings.doThisFirst}\n${doFirst}\n\n${headings.whatNext}\n${whatNext}${facilitiesText}\n\n${contactsSection}`;
}
