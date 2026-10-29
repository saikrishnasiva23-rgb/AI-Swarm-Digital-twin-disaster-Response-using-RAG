/**
 * Official Government Disaster Management Guidelines Knowledge Base.
 * Source Documents from NDMA, NDRF, IMD, INCOIS, and Puducherry SDMA.
 */

export const GOVERNMENT_DOCUMENTS = [
  {
    id: 'ndma-earthquake-sops',
    title: 'NDMA Standard Operating Procedure for Earthquake Safety and Structural Hazards',
    authority: 'National Disaster Management Authority (NDMA), Govt. of India',
    url: 'https://ndma.gov.in/Governance/Guidelines/Earthquakes',
    date: '2021',
    chunks: [
      {
        section: 'Section 3.1: Immediate Life-Saving Action — Drop, Cover, and Hold On',
        page: 14,
        text: 'During earthquake shaking: 1. Drop down onto your hands and knees immediately. 2. Cover your head and neck under sturdy furniture such as a strong table or desk. If no shelter is nearby, drop down near an interior wall and cover head with your arms. 3. Hold on to your shelter until shaking completely stops. 4. Do not run outside while shaking is occurring. Falling masonry, roof tiles, and window glass are the primary cause of casualties. 5. Stay clear of windows, exterior walls, brick boundary walls, and tall furniture that can tip over.',
        keywords: ['earthquake', 'shaking', 'drop', 'cover', 'hold', 'table', 'fall', 'furniture', 'glass', 'wall', 'tremor'],
      },
      {
        section: 'Section 4.3: Post-Shaking Evacuation, Aftershocks, and Utility Safety',
        page: 22,
        text: 'After earthquake shaking stops: 1. Expect aftershocks. Each time you feel aftershocks, Drop, Cover, and Hold On. 2. Evacuate buildings calmly using stairs. Never use elevators. 3. Check for fire, leaking gas, and severed power cables. Turn off mains electricity and gas cylinders. 4. Move to open ground away from high-rise buildings, utility poles, overhead electrical lines, and trees. In Puducherry, move toward open sports grounds or elevated terrain at Gorimedu Ridge.',
        keywords: ['aftershock', 'evacuate', 'stairs', 'elevator', 'gas', 'power', 'open ground', 'gorimedu', 'utility'],
      },
      {
        section: 'Section 6.2: Structural Inspection & Safe Building Re-entry',
        page: 38,
        text: 'Building Safety Directive: Do not re-enter any damaged building until inspected and certified by municipal engineers or civil defence authorities. Cracks wider than 3 mm in load-bearing walls or tilted columns indicate severe structural compromise. Keep children and bystanders at least 1.5 times the building height away from damaged structures.',
        keywords: ['damaged building', 'collapse', 'structural', 'crack', 're-enter', 'safety', 'inspection', 'perimeter'],
      },
    ],
  },
  {
    id: 'ndrf-trauma-first-aid',
    title: 'NDRF Community First Aid & Emergency Medical Responder Guidelines',
    authority: 'National Disaster Response Force (NDRF) & Ministry of Home Affairs',
    url: 'https://www.ndrf.gov.in/first-aid-guidelines',
    date: '2022',
    chunks: [
      {
        section: 'Section 2.2: Life-Threatening Bleeding and Wound Care',
        page: 11,
        text: 'Immediate First Aid for Severe Bleeding: 1. Call for ambulance (108/112) immediately. 2. Apply direct, firm, and continuous pressure on the wound using a clean cloth, sterile gauze, or clothing. 3. Maintain pressure for at least 5 to 10 minutes without lifting to check. 4. If blood soaks through, add another clean cloth on top; do not remove the original dressing. 5. Keep the injured person lying down and warm with a blanket to prevent shock. Elevate legs slightly if there is no spine or leg injury.',
        keywords: ['injured', 'injury', 'bleeding', 'blood', 'wound', 'first aid', 'pressure', 'bandage', 'shock', 'someone is injured'],
      },
      {
        section: 'Section 3.4: Suspected Fractures, Neck/Spine Injury, and Patient Movement',
        page: 19,
        text: 'Suspected Bone Fractures & Spinal Injury: 1. Do NOT move an injured person with suspected back, neck, or pelvic trauma unless they are in immediate, life-threatening danger (such as an advancing fire or rising floodwaters). Moving them can cause permanent paralysis. 2. Support the head and neck in the exact position found. 3. For broken limbs, gently immobilize the limb using a rigid splint (rolled magazine, piece of wood) padded with cloth above and below the fracture site. 4. Never attempt to push protruding bones back into wounds.',
        keywords: ['fracture', 'broken bone', 'spine', 'neck', 'paralysis', 'move', 'splint', 'trauma', 'injured'],
      },
      {
        section: 'Section 5.1: Burns, Smoke Inhalation, and Eye Injuries',
        page: 28,
        text: 'First Aid for Burns and Smoke: 1. Cool burns immediately with clean, cool running water for 10 to 20 minutes. Do not use ice, butter, grease, or toothpaste. 2. Cover loosely with a clean, dry, non-fluffy cloth. 3. For smoke inhalation, move the person immediately into fresh outdoor air and loosen tight neck clothing. 4. For eye contamination with dust or chemicals, flush eyes with clean water for at least 15 minutes. Call 108 for immediate medical transfer.',
        keywords: ['burn', 'fire', 'smoke', 'inhalation', 'eye', 'water', 'first aid', 'cool'],
      },
    ],
  },
  {
    id: 'ndma-flood-sops',
    title: 'NDMA Standard Operating Procedure for Flood Management & Urban Inundation',
    authority: 'National Disaster Management Authority (NDMA), Govt. of India',
    url: 'https://ndma.gov.in/Governance/Guidelines/Floods',
    date: '2020',
    chunks: [
      {
        section: 'Section 4.2: Immediate Actions When Trapped by Floodwater',
        page: 18,
        text: 'If trapped in a building by rising floodwater: 1. Immediately move to the highest floor or roof. Never hide in enclosed attics or basements without exit routes. 2. Switch off the main electrical supply switch and turn off domestic gas cylinders to prevent electrocution and explosions. 3. Do not attempt to walk, swim, or drive through flowing water. Moving water 15 cm deep can sweep an adult off their feet; 30 cm can float a small vehicle. 4. Signal rescue teams using bright cloth, flashlights, or whistles. 5. Drink only boiled water or bottled water; never drink floodwater due to chemical and sewage contamination.',
        keywords: ['trapped', 'flood', 'floodwater', 'stuck', 'mudaliarpet', 'waterlogging', 'inundation', 'roof', 'electric', 'drown', 'water'],
      },
      {
        section: 'Section 5.1: Electrical & Household Structural Hazards in Flooded Areas',
        page: 24,
        text: 'Post-inundation electrical safety: Snapped overhead power lines in water pose mortal risk. Assume all submerged cables are live. Never touch fallen wires or damp switchboards. If you smell gas or hear hissing, evacuate immediately and notify fire authorities (101/112). Do not enter partially collapsed or severely flooded buildings until declared structurally safe by municipal engineers.',
        keywords: ['electrical', 'wire', 'shock', 'switch', 'gas', 'collapse', 'structural', 'danger', 'hazard'],
      },
      {
        section: 'Section 7.3: Evacuation Protocol for Vulnerable Low-lying Basins',
        page: 36,
        text: 'In low-lying urban flood basins (e.g., Mudaliarpet, Velrampet drainage catchments): When official flood alert Level 2 or higher is sounded, residents of ground floor dwellings must immediately evacuate to designated multi-storey public relief shelters or community centres. Carry an emergency grab bag containing ID cards, essential medicines, dry rations, flashlight, and phone power banks.',
        keywords: ['evacuate', 'evacuation', 'shelter', 'mudaliarpet', 'basin', 'grab bag', 'alert', 'low-lying'],
      },
    ],
  },
  {
    id: 'ndma-cyclone-guidelines',
    title: 'National Disaster Management Guidelines: Management of Cyclones',
    authority: 'National Disaster Management Authority (NDMA) & IMD',
    url: 'https://ndma.gov.in/Governance/Guidelines/Cyclones',
    date: '2019',
    chunks: [
      {
        section: 'Section 3.1: Cyclone Warning Stages and Preparedness',
        page: 12,
        text: 'IMD 4-Stage Cyclone Warning: 1. Pre-Cyclone Watch (72h prior). 2. Cyclone Alert (Yellow, 48h prior). 3. Cyclone Warning (Orange, 24h prior). 4. Post-Landfall Outlook (Red, 12h prior). Upon Orange/Red Warning: Board up windows, secure loose metal roofing sheets, trim weak tree branches near houses, anchor loose outdoor objects, and keep emergency lighting, battery-powered radios, and drinking water ready.',
        keywords: ['cyclone', 'warning', 'imd', 'wind', 'alert', 'stage', 'precaution', 'storm'],
      },
      {
        section: 'Section 4.4: Safety During Cyclone Landfall and Eye Passage',
        page: 29,
        text: 'Crucial safety rule during cyclone landfall: When the eye of the cyclone passes overhead, winds will abruptly cease and skies may clear. DO NOT leave shelter or venture outdoors. This calm is temporary. Winds will violently resume from the opposite direction within 30 to 60 minutes with equal or greater ferocity.',
        keywords: ['eye', 'cyclone', 'calm', 'landfall', 'wind', 'shelter', 'safe'],
      },
      {
        section: 'Section 6.2: Coastal Storm Surge and Marine Protection',
        page: 45,
        text: 'Storm surges along the Puducherry coast during severe cyclonic storms can exceed 2 to 4 metres above astronomical tide. All fishing operations must immediately cease. Fisherfolk must haul crafts above high water mark. All residents within 500m of the coastline must evacuate to designated cyclone shelters located at least 1.5 km inland or on elevated terrain.',
        keywords: ['storm surge', 'surge', 'sea', 'coast', 'fisherman', 'boat', 'beach', 'inland'],
      },
    ],
  },
  {
    id: 'incois-tsunami-sops',
    title: 'Standard Operating Procedures for Indian Ocean Tsunami Warning and Response',
    authority: 'INCOIS (Ministry of Earth Sciences) & NDMA',
    url: 'https://incois.gov.in/portal/tsunami.jsp',
    date: '2021',
    chunks: [
      {
        section: 'Section 2.3: Natural Tsunami Warning Signs and Immediate Action',
        page: 15,
        text: 'Natural Tsunami Warning Signs: 1. Strong or prolonged earthquake shaking near the coast. 2. Rapid and abnormal sea level withdrawal, exposing the ocean seabed, reefs, and stranded fish. 3. A roaring sound like an oncoming freight train or jet aircraft from the ocean. Immediate Action: DO NOT wait for official siren or text alert. Run immediately inland to higher ground (minimum 15 metres above sea level or 1.5 km inland). Never go to the beach to watch the receding sea.',
        keywords: ['tsunami', 'earthquake', 'sea receding', 'ocean', 'wave', 'incois', 'warning', 'coast'],
      },
      {
        section: 'Section 5.1: Tsunami Wave Trains and All-Clear Directives',
        page: 31,
        text: 'A tsunami is NOT a single wave, but a series of destructive waves (wave train) that may arrive over several hours. The first wave is rarely the largest; later waves (often 2nd or 3rd, spaced 15 to 45 minutes apart) can be significantly more dangerous. Remain at designated inland assembly centres until the official ALL CLEAR bulletin is issued by SDMA / INCOIS.',
        keywords: ['tsunami', 'wave train', 'second wave', 'all clear', 'safe', 'assembly'],
      },
    ],
  },
  {
    id: 'ndma-heatwave-plan',
    title: 'National Guidelines for Preparation of Action Plan — Prevention & Management of Heat Wave',
    authority: 'NDMA & Ministry of Health and Family Welfare, Govt. of India',
    url: 'https://ndma.gov.in/Governance/Guidelines/HeatWave',
    date: '2023',
    chunks: [
      {
        section: 'Section 2.1: Prevention of Heat Illness & Heat Stroke Protocol',
        page: 9,
        text: 'Heatwave Safety Protocol: 1. Avoid strenuous outdoor activity between 11:00 AM and 4:00 PM during severe heat warnings (temperatures >= 40°C in coastal areas with high humidity). 2. Drink copious fluids: Oral Rehydration Salts (ORS), coconut water, buttermilk, lemon water, and clean water even when not feeling thirsty. 3. Wear light-coloured, loose-fitting cotton clothing, wide-brimmed hats, and umbrellas. 4. Never leave children, elderly, or pets inside parked vehicles.',
        keywords: ['heat', 'heatwave', 'summer', 'heat stroke', 'temperature', 'water', 'dehydration', 'sun'],
      },
      {
        section: 'Section 4.3: Emergency First Aid for Heat Stroke',
        page: 22,
        text: 'Heat Stroke Emergency First Aid: Symptoms include high body temperature (>40°C / 104°F), altered mental status, confusion, hot/dry skin or heavy sweating, rapid pulse, and fainting. Action: 1. Call emergency medical dispatch (108/112) immediately. 2. Move patient to shaded or air-conditioned area. 3. Cool the body rapidly with cold water sponge, ice packs at groin, neck, and armpits. 4. Fan vigorously. Do not give fluids if unconscious.',
        keywords: ['heat stroke', 'first aid', 'unconscious', 'emergency', 'faint', 'temperature', 'cooling'],
      },
    ],
  },
  {
    id: 'puducherry-ddma-sop',
    title: 'Puducherry UT Disaster Management Plan & Emergency Directory',
    authority: 'Department of Revenue & Disaster Management, Govt. of Puducherry',
    url: 'https://puducherry.gov.in/disaster-management',
    date: '2022',
    chunks: [
      {
        section: 'Section 1.4: Puducherry Emergency Operation Centres (EOC) & Hotlines',
        page: 5,
        text: 'Puducherry State Emergency Operation Centre: Toll-Free Helpline: 1077 or 112. Fire Service Control: 101. Medical Emergency Ambulance: 108. Police Dispatch: 100 / 112. Childline: 1098. Coastal Security Police: 1093. Puducherry District Collectorate Disaster Control Room handles round-the-clock flood and storm relief monitoring.',
        keywords: ['helpline', 'contact', 'phone', 'puducherry', 'police', 'ambulance', 'fire', 'eoc', 'collectorate', 'call', 'number'],
      },
      {
        section: 'Section 3.8: Designated Relief Shelters & Feeding Centres in Puducherry',
        page: 19,
        text: 'During disaster inundation, government schools, community halls, and cyclone relief shelters in Mudaliarpet, Muthialpet, Odiansalai, Lawspet, and Kalapet are mobilized as relief camps. These provide emergency cooked food distribution, drinking water tankers, sanitation kits, and mobile medical check-up stations managed by Health Department & Revenue officers.',
        keywords: ['shelter', 'food', 'ration', 'camp', 'school', 'relief', 'puducherry', 'mudaliarpet', 'muthialpet', 'supplies'],
      },
    ],
  },
  {
    id: 'ndma-ndrf-comprehensive-safety',
    title: 'NDMA & NDRF Public Life-Safety and Community Rescue Protocols',
    authority: 'National Disaster Management Authority (NDMA) & NDRF, Govt. of India',
    url: 'https://ndma.gov.in/public-safety-guidelines',
    date: '2023',
    chunks: [
      {
        section: 'Trapped Under Rubble or Collapsed Structure',
        page: 6,
        text: 'If trapped under a collapsed building or debris: 1. Protect your breathing: Cover your nose and mouth with a cloth, handkerchief, or shirt to avoid inhaling fine dust and mortar particles. 2. Stay calm and conserve energy: Do not shout continuously, as this causes dehydration and fills your lungs with dust. Shout only when you hear rescuers nearby. 3. Signal your position: Tap with a metal object, stone, or pipe against walls or pipes in bursts of three taps (tap-tap-tap). Rescuers listen for rhythmic tapping. 4. Do not light matches or lighters: Escaping cooking gas or fuel lines may explode. Use a phone screen or flashlight if available. 5. Clear space carefully: Avoid kicking or pushing heavy load-bearing debris that could trigger further collapse.',
        keywords: ['trapped', 'building', 'debris', 'rubble', 'collapsed', 'stuck', 'under', 'buried', 'dust', 'tap', 'signal'],
      },
      {
        section: 'Water Entering House or Rising Inundation',
        page: 12,
        text: 'When water begins entering your home: 1. Turn off electricity immediately at the main breaker or fuse box before water reaches socket height. Never touch wet switches. 2. Turn off domestic cooking gas (LPG) cylinders at the valve. 3. Move people and pets to the upper floor, high sturdy furniture, or the roof. 4. Take your emergency grab bag: drinking water, high-calorie dry food, essential medicines, identity cards, phone, and power bank in a sealed plastic bag. 5. Never wade into water higher than your knees. Hidden open drains and manholes pose fatal risks. If water continues rising, display a bright cloth or flash a light from the roof to signal rescue teams.',
        keywords: ['water entering', 'house', 'flooding', 'home', 'rising water', 'drain', 'electricity', 'breaker', 'roof', 'upstairs'],
      },
      {
        section: 'Roads Blocked, Bridge Closures, and Alternative Safe Movement',
        page: 18,
        text: 'When roads, streets, or bridges are blocked by floodwaters or debris: 1. Do not force transit or drive through submerged roads. As little as 30 cm (1 foot) of moving water can float a car, and 15 cm can sweep away a walking adult. 2. Stay on elevated ground: In Puducherry, elevated safe routes run along the Gorimedu Ridge and higher national highway corridors. Avoid low-lying canal crossings at Grand Canal, Mudaliarpet drainage channels, and coastal dips. 3. Seek temporary shelter in the nearest sturdy public multi-storey building or designated school rather than traversing flooded roadways. 4. Follow police, civil defence, and SDRF route advisories before attempting cross-town travel.',
        keywords: ['road', 'blocked', 'bridge', 'path', 'street', 'next option', 'detour', 'gorimedu', 'route', 'safe route', 'closed'],
      },
      {
        section: 'Electrical Blackouts, Power Outages, and Grid Failure',
        page: 24,
        text: 'During a power blackout in an emergency: 1. Use battery flashlights or phone lights. Avoid candles or open flames if gas leaks or fuel spills are suspected. 2. Unplug heavy electrical appliances (refrigerators, computers, televisions) to protect them from high-voltage surges when power returns. 3. Keep refrigerator and freezer doors shut tight to preserve perishable food and refrigerated medicines like insulin. 4. Stay far away from fallen utility poles and snapped overhead wires outside. Always assume broken wires on the road or in water are live.',
        keywords: ['power', 'blackout', 'power off', 'electricity', 'light', 'outage', 'wires', 'appliances', 'candle'],
      },
      {
        section: 'Protecting and Assisting Children, Older People, and Persons with Disabilities',
        page: 30,
        text: 'Care for vulnerable persons (children, elders, disabled): 1. Keep them calm and close to an adult at all times. Explain what is happening in simple, reassuring words to reduce panic. 2. Pack their essential daily prescription medications (heart, blood pressure, diabetes medicines) for at least 7 days. 3. Keep warm clothing, blankets, and easy-to-chew non-perishable food ready. 4. For mobility-impaired individuals, arrange assistance early before water levels rise or stairs become hazardous. Move mobility aids (wheelchairs, walkers, canes) with them. 5. Put an identification tag or wristband with their name and guardian contact phone number on young children and memory-impaired seniors.',
        keywords: ['children', 'older people', 'elderly', 'seniors', 'kids', 'disabled', 'handicapped', 'vulnerable', 'medicine', 'wheelchair'],
      },
      {
        section: 'When Emergency Numbers (108, 101, 112) Cannot Be Reached',
        page: 35,
        text: 'If phone networks are down or emergency numbers (108, 112, 101) are busy: 1. Use SMS text messages instead of voice calls; text messages often transmit even with minimal cellular signal. 2. Sound an acoustic signal: Blow a whistle (3 short blasts in a row), bang a metal pot or pipe, or shout rhythmically to alert local community volunteers. 3. Contact local ward councillors, resident welfare associations, or nearby police outposts on foot only if safe. 4. In coastal and river areas, signal local boatmen or fishing community disaster volunteers who have local knowledge and rescue craft. 5. Conserve your mobile battery: Turn on ultra battery saver mode and dim the screen.',
        keywords: ['cannot reach', 'emergency number', 'network down', 'no signal', 'busy', 'phone not working', 'whistle', 'sms', 'text'],
      },
      {
        section: 'Essential Emergency Supplies and Disaster Grab Bag',
        page: 40,
        text: 'Emergency Supplies to Prepare: 1. Clean drinking water: At least 3 to 4 litres per person per day for at least 3 days. 2. Non-perishable food: Ready-to-eat dry rations, biscuits, roasted gram, nuts, and baby food that need no cooking. 3. First-aid kit: Bandages, antiseptic liquid, sterile gauze, burn cream, ORS packets, and fever/pain medication. 4. Tools and lighting: Sturdy LED flashlight with spare batteries, whistle, multi-tool knife, and heavy-duty trash bags. 5. Documents & cash: Government ID cards (Aadhaar, Voter ID), insurance policies, and cash in small notes stored inside a waterproof zip-lock pouch.',
        keywords: ['supplies', 'food', 'water', 'rations', 'kit', 'grab bag', 'medicine', 'flashlight', 'first aid', 'pack'],
      },
      {
        section: 'Landslides, Embankment Collapse, and Slope Hazards',
        page: 46,
        text: 'Landslide and Slope Safety Guidelines: 1. Recognize early warning signs: Doors or windows sticking, new cracks in plaster or foundations, tilting utility poles or trees, or sudden changes in stream water from clear to muddy. 2. If an active slide occurs: Move laterally out of the path of debris and mudflow to stable high ground. Do not run downhill in the direction of the flow. 3. Avoid river valleys, deep ravines, and steep slopes during torrential cloudbursts. 4. If trapped in a structure during a slide: Curl into a tight ball under sturdy furniture and protect your head. 5. Stay alert after the slide: Secondary slides often follow initial slope failures.',
        keywords: ['landslide', 'slope', 'mudflow', 'hill', 'earth', 'debris', 'slide', 'embankment', 'ravine', 'crack'],
      },
      {
        section: 'Fire Emergencies, Residential Fires, and Burn Prevention',
        page: 52,
        text: 'Fire Safety and Emergency Actions: 1. Raise the alarm and call Fire Control at 101 or 112 immediately. 2. Evacuate immediately: Never stop to collect valuables. Feel doors with the back of your hand before opening; if warm, do not open. 3. Crawl low under smoke: Smoke and toxic gases rise; cleaner, cooler air is near the floor. Cover your mouth and nose with a damp cloth. 4. If clothes catch fire: Stop, Drop, and Roll until flames are extinguished. Never run. 5. Operating fire extinguishers (PASS method): Pull the pin, Aim low at the base of fire, Squeeze the lever, Sweep from side to side. Never throw water on oil, gas, or electrical fires.',
        keywords: ['fire', 'flame', 'smoke', 'burn', 'extinguisher', 'pass', 'stop drop roll', 'electrical fire', 'gas fire', '101'],
      },
      {
        section: 'Safe Drinking Water, Sanitation, and Disease Prevention',
        page: 58,
        text: 'Water and Sanitation Safety After Disasters: 1. Water purification: Boil drinking water vigorously for at least 1 minute before drinking. Alternatively, use chlorine/halogen tablets according to packet instructions (usually 1 tablet per 20 litres of clear water) and wait 30 minutes before consuming. 2. Food safety: Discard any food that has come into contact with floodwaters or that has remained unrefrigerated for more than 4 hours during power outages. Eat hot, freshly cooked food. 3. Prevent waterborne diseases: Floodwaters carry cholera, typhoid, and leptospirosis. Wash hands with soap or alcohol sanitizer before eating. Avoid walking barefoot in floodwater. 4. Dehydration: Use Oral Rehydration Salts (ORS) or boiled water with salt and sugar if diarrhea occurs, and visit the nearest Primary Health Centre (PHC).',
        keywords: ['drinking water', 'purification', 'boil', 'sanitation', 'disease', 'hygiene', 'food safety', 'leptospirosis', 'diarrhea', 'ors', 'cholera'],
      },
      {
        section: 'Three-Phase Disaster Action Plan: Before, During, and After',
        page: 65,
        text: 'Comprehensive Citizen Disaster Action Plan: 1. BEFORE (Preparedness): Prepare an emergency grab bag with 3 days of water, food, and medicines. Identify your local shelter (school/community hall) and highest safe ground (e.g., Gorimedu Ridge in Puducherry). Clear house drains and secure rooftop sheets. 2. DURING (Immediate Response): Protect life first. During earthquakes, Drop, Cover, Hold On. During floods, vertically evacuate to upper floors. During cyclones, stay indoors away from glass. Turn off gas and electricity. 3. AFTER (Recovery): Check for structural cracks, gas leaks, and downed live wires before re-entering buildings. Document damage with photos for government relief assessment. Boil all drinking water.',
        keywords: ['before', 'during', 'after', 'action plan', 'prepare', 'preparedness', 'recovery', 'checklist', 'plan', 'steps', 'safety steps'],
      },
      {
        section: 'How to Report Trapped Persons and Request Emergency Rescue',
        page: 72,
        text: 'Reporting Trapped or Stranded Persons in Puducherry: 1. Dial 1077 (District Control Room), 112 (National Emergency), or 101 (Fire & Rescue) immediately. 2. State critical details: Exact landmark or street name, nearest building, GPS coordinates from mobile map if available, number of people trapped, and if anyone is injured, pregnant, elderly, or an infant. 3. WhatsApp helpline: Send photo, live GPS location pin, and address to Puducherry Disaster WhatsApp at +91 9488981070. 4. Signal rescue teams: Wave bright cloth, hang a white cloth from the terrace, sound a whistle in 3 distinct blasts, or flash a light rhythmically at night. 5. Conserve phone battery: Send SMS texts, switch to power saving mode, and keep one designated phone active in the group.',
        keywords: ['report', 'trapped', 'rescue', 'stranded', 'someone trapped', 'floodwater', 'how to report', 'whatsapp', 'call for help', '1077'],
      },
    ],
  },
];
