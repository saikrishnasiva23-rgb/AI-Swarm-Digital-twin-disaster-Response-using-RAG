# REQUIREMENTS — FINAL PRODUCT: "AI SWARM DIGITAL TWIN FOR DISASTER RESPONSE USING RAG"

> Latest owner message (final-year / college project, demonstration deadline). Verbatim in substance (repetition trimmed).
> **It SUPERSEDES earlier requirement documents wherever they conflict** (notably: the AI Swarm, RAG+LLM, voice assistant, emergency alert and
> phone-alert network ARE now required — as clearly-labelled PROTOTYPES; the default map MUST be colourful; the UI layout is the one below).
> `docs/ARCHITECTURE.md` section 18 maps this document to engineering contracts.

I need a COMPLETE, RUNNABLE web application. I do NOT want a concept, explanation, wireframe, static mockup, black-and-white map, or simplified demo.
It must open with `npm install` then `npm run dev` and immediately show a professional, colourful, realistic disaster-management Digital Twin of Puducherry.

## ABSOLUTE PRIORITY — the VISUAL DIGITAL TWIN
On running the application I must see: a REAL COLOURFUL MAP OF PUDUCHERRY + 3D BUILDINGS + REALISTIC MAP DETAIL + ROADS + COASTLINE + HOSPITALS + SHELTERS + EVACUATION ROUTE + DANGER ZONES + DISASTER VISUALIZATIONS + COMMAND CENTER UI.
NOT: a black-and-white map, a blank black globe, only a basic Cesium globe, only zoom controls, random cubes as buildings, random lines as roads, a city made from fake HTML shapes.

## TECHNOLOGY
Vite, JavaScript, HTML, CSS, CesiumJS (main 3D Digital Twin engine).
COLOURFUL REAL-WORLD BASE MAP that visibly contains roads, land, water, coastline, urban areas, geographic detail. Use an imagery/base-layer provider supported by the installed Cesium version. If an imagery provider requires a token, the token is supplied through `VITE_CESIUM_ION_TOKEN`. Do NOT silently fall back to a black globe: if imagery cannot load show a clear error/status message and provide a usable fallback.

## REAL-WORLD MAP
Looks like a modern satellite/terrain/map visualisation: natural land colours, blue ocean/water, visible roads, urban areas, map detail, 3D buildings. NEVER black-and-white; no grayscale CSS filter; no monochrome imagery provider; do not hide the globe. Default map: BLUE OCEAN, GREEN/BROWN LAND, VISIBLE ROADS, COLOURED MAP FEATURES, 3D BUILDINGS, ATMOSPHERIC SKY.

## PUDUCHERRY LOCATION
Open directly over Puducherry (lat 11.9416, lon 79.8083). Never start over the whole Earth: automatically fly to Puducherry; start at a city-level 3D view where buildings and roads are visible.

## CESIUM CAMERA CONTROLS
Do NOT disable or lock Cesium camera controls. Mouse: LEFT DRAG rotate/orbit · RIGHT DRAG zoom · MIDDLE DRAG pan · MOUSE WHEEL zoom; also tilt. Visible controls: + − ROTATE, RESET VIEW, FOCUS PUDUCHERRY. The user freely inspects the 3D city.

## REALISTIC 3D BUILDINGS
Real 3D buildings (Cesium OSM Buildings or another real 3D building source supported by the installed Cesium version) following the real geographic locations of Puducherry; actual 3D structures, no random cubes, no fake HTML buildings. Camera starts close enough that buildings are clearly visible.

## CINEMATIC FRONT PAGE
Full screen, before opening the Digital Twin: "AI DISASTER DIGITAL TWIN" / "PUDUCHERRY" / "SYSTEM INITIALIZING...", then a stylised 3D/animated visualisation of Puducherry: dark-blue futuristic atmosphere, cyan highlights, animated scanning effect, subtle particles, city glow, map/building reveal, radar-style effect, smooth camera movement — an emergency-operations feel. A button **ENTER COMMAND CENTER**. On click: 1. fade out intro 2. fly camera toward Puducherry 3. reveal the colourful real-world map 4. reveal the 3D buildings 5. reveal the command-center UI.

## MAIN COMMAND CENTER LAYOUT
TOP BAR: "AI DISASTER COMMAND CENTER" · "PUDUCHERRY DIGITAL TWIN" · "● SYSTEM ONLINE".
LEFT PANEL "DISASTER CONTROL": 🌊 FLOOD · 🌎 EARTHQUAKE · 🌀 CYCLONE · ⛰ LANDSLIDE · 🌊 TSUNAMI.
RIGHT PANEL "CITY INTELLIGENCE": RISK LEVEL · AFFECTED AREA · POPULATION AT RISK · HOSPITAL STATUS · SHELTER CAPACITY · TRAFFIC · EVACUATION.
BOTTOM PANEL: AI SWARM · RAG + LLM · VOICE ASSISTANT · EMERGENCY ALERT.
Panels semi-transparent so the colourful 3D city stays visible.

## MAP LAYERS (working checkboxes; each really appears/disappears)
Buildings · Roads · Hospitals · Shelters · Traffic · Flood Risk · Danger Zones · Damage Zones · Population · Evacuation Route

## HOSPITALS
7 markers: 1 JIPMER · 2 Indira Gandhi Government General Hospital · 3 Indira Gandhi Medical College & Research Institute · 4 Rajiv Gandhi Government Women & Children Hospital · 5 Pondicherry Institute of Medical Sciences · 6 Sri Venkateshwaraa Medical College & Hospital · 7 Sri Manakula Vinayagar Medical College & Hospital. Clearly visible, different from shelters, placed at appropriate Puducherry locations, clickable, visible medical/hospital ICON (not an invisible point). Click shows: Hospital Name, Emergency Status, Capacity, Available Beds.

## SHELTERS
Markers named: Auro Shelter · White Town Safe Hub · Beach Road Relief Hub · Heritage Safe Center · Rainbow Emergency Hub · Green Haven Shelter · Pudhu Safe Point · East Coast Relief Hub · Puducherry Response Hub · Central Emergency Shelter. Different marker style from hospitals. Click shows: Shelter Name, Capacity, Occupancy, Safety Status.

## EVACUATION ROUTE (major feature)
Clearly visible SAFE EVACUATION ROUTE, bright green/lime: START POINT → SAFE ROUTE → SHELTER. Glowing line, directional arrows, animated movement along the route, start marker, destination marker. Buttons: SHOW EVACUATION ROUTE / HIDE EVACUATION ROUTE. Remains visible over the colourful map. Use a real routing API if available; otherwise a clearly labelled simulated route following the actual road network as closely as possible. NOT a random straight line.

## DANGER ZONES
BLUE: LOW · YELLOW: MODERATE · ORANGE: HIGH · RED: CRITICAL. Semi-transparent so the real map stays visible underneath; never cover the entire map with opaque colours. They change according to the selected disaster.

## TRAFFIC
On the road network. GREEN: LOW · YELLOW: MEDIUM · RED: HIGH. Buttons TRAFFIC / LOW / MEDIUM / HIGH — they MUST WORK. Corridors follow realistic road directions. Coordinate format MUST be `[[lon,lat],[lon,lat],...]` (NOT a flat `[lon,lat,lon,lat]` array). Traffic changes during disasters — Flood: HIGH · Earthquake: MEDIUM/HIGH · Cyclone: MEDIUM/HIGH · Landslide: HIGH · Tsunami: HIGH.

## DISASTER VISUAL SIMULATIONS (see also docs/REQUIREMENTS_VISUAL_DEVELOPMENT.md)
FLOOD: NORMAL CITY → CLOUDS APPEAR → RAIN STARTS → HEAVY RAIN → WATER LEVEL RISES → LOW AREAS FLOOD → WATER SPREADS → ROADS FLOOD → ROADS BLOCK → BUILDINGS AFFECTED → POPULATION AT RISK → HOSPITAL RISK → SHELTER RECOMMENDATION → SAFE EVACUATION ROUTE. Rain particles, clouds, water surface, water expansion, flood-risk zones, blocked roads, affected buildings, visible WATER LEVEL indicator (0.2 / 0.5 / 1.0 / 1.5 / 2.0 m); the flood area expands as the water level increases. Not just a blue area.
EARTHQUAKE: NORMAL → SEISMIC WARNING → EARTHQUAKE → WAVES → SHAKING → DAMAGE → EMERGENCY RESPONSE. Epicentre, seismic waves, ground shaking, building shaking, damage zones, blocked roads, affected buildings, hospital impact, population risk, evacuation route; damage progressively increases.
CYCLONE: cloud formation, storm formation, rotating cyclone, eye, wind zones, rain, predicted forecast-style path, coastal risk, flooding, evacuation. The cyclone visibly rotates.
LANDSLIDE: rain → ground saturation → soil instability → cracks → ground movement → soil/debris sliding DOWNHILL → road blockage → danger zone → evacuation. No random floating cubes; terrain-aware positioning.
TSUNAMI: ocean disturbance → wave formation → wave propagation → large waves → waves approach the coastline → coastal inundation → buildings at risk → roads affected → population evacuation. Waves visibly move toward Puducherry's coast.

## DISASTER DASHBOARD (updated during every simulation)
DISASTER · RISK LEVEL · AFFECTED AREA · POPULATION AT RISK · BUILDINGS AFFECTED · ROADS BLOCKED · HOSPITAL STATUS · SHELTER STATUS · TRAFFIC · EVACUATION. Example: FLOOD HIGH · WATER LEVEL 1.4 m · AFFECTED AREA 18.6 km² · POPULATION AT RISK 24,580 · ROADS BLOCKED 12 · HOSPITAL RISK HIGH · EVACUATION ACTIVE. May be simulated prototype values; clearly labelled as simulation data.

## AI SWARM (visual panel)
Agents: Flood · Earthquake · Cyclone · Landslide · Tsunami · Traffic · Hospital · Evacuation · Coordination. When a disaster starts: ANALYZING... then RISK ANALYSIS COMPLETE · TRAFFIC ANALYSIS COMPLETE · HOSPITAL ANALYSIS COMPLETE · EVACUATION ANALYSIS COMPLETE · COORDINATION COMPLETE · FINAL RECOMMENDATION.

## RAG + LLM
Interface showing RAG KNOWLEDGE RETRIEVAL, LLM ANALYSIS, FINAL RECOMMENDATION. If no real backend is configured, a clearly labelled prototype simulation; code structured so a real API can be connected later.

## VOICE ASSISTANT
🎙 VOICE ASSISTANT. Questions such as "What areas are at high flood risk?", "Which shelter is safest?", "Which hospital has capacity?", "Which evacuation route should we use?". Browser Speech Recognition where supported, text-input fallback, text-to-speech where supported.

## EMERGENCY ALERT
⚠ EMERGENCY ALERT with DISASTER, RISK, MESSAGE, SHELTER, ROUTE and button SEND EMERGENCY ALERT. Prototype: simulate sending; show ALERT DISPATCHED and CONNECTED PHONES 127 DEVICES; with no real backend, explicitly label **PROTOTYPE ALERT NETWORK**.

## SIMULATION CONTROLS
▶ PLAY · ⏸ PAUSE · ↻ RESET, optionally 0.5× 1× 2×. The disaster develops progressively.

## RESET
RESET DISASTER stops the animation, removes danger zones and disaster effects, restores normal traffic, normal statistics and normal city appearance, preserves the 3D map and the camera position. No page reload.

## IMPORTANT MAP VISUAL RULE
The 3D Digital Twin remains visible at all times; do not cover the screen with UI. The map stays COLOURFUL, REALISTIC, 3D, INTERACTIVE. 3D buildings, roads, hospitals, shelters, danger zones and the evacuation route are visible simultaneously when enabled.

## COLOUR REQUIREMENT
Default: BLUE OCEAN, GREEN/BROWN LAND, VISIBLE ROADS, COLOURED MAP FEATURES, 3D BUILDINGS, ATMOSPHERIC SKY. Overlays: BLUE, YELLOW, ORANGE, RED, GREEN. No grayscale CSS filter, no monochrome provider, do not hide the globe.

## FAIL-SAFE
The application must NOT become a black screen if one external service fails (3D buildings, imagery, routing, terrain, speech). The rest keeps working and displays "SERVICE UNAVAILABLE — USING SIMULATION MODE".

## CESIUM ERROR PREVENTION
Check all Cesium APIs against the installed Cesium version. Do NOT use unsupported APIs such as `viewer.scene.globe = true`, `viewer.scene.light = new Cesium.SunLight()`, `skyAtmosphere.setDynamicLighting()` or unsupported terrain configuration. Do not disable camera controls. No Cesium DeveloperErrors.

## PROJECT FILES
Clean runnable project; at minimum `index.html`, `package.json`, `vite.config.js`, `src/main.js`, `src/style.css`; additional modules welcome; clean architecture.

## FINAL ACCEPTANCE TEST (all must pass)
1 npm install · 2 npm run dev · 3 cinematic front page · 4 click ENTER COMMAND CENTER · 5 colourful real-world Puducherry map · 6 3D buildings · 7 rotate · 8 pan · 9 tilt · 10 zoom · 11 roads visible · 12 enable hospitals · 13 enable shelters · 14 enable danger zones · 15 show evacuation route · 16 LOW traffic · 17 MEDIUM traffic · 18 HIGH traffic · 19 click FLOOD · 20 rain begins · 21 water rises · 22 flood spreads · 23 roads become affected · 24 buildings become affected · 25 population risk changes · 26 hospital status changes · 27 evacuation route · 28 click EARTHQUAKE · 29 seismic waves · 30 building shaking/damage · 31 click CYCLONE · 32 rotating cyclone · 33 predicted path · 34 click LANDSLIDE · 35 soil/debris movement · 36 blocked road · 37 click TSUNAMI · 38 waves moving toward coast · 39 coastal inundation · 40 RESET · 41 open AI Swarm panel · 42 open RAG + LLM panel · 43 Voice Assistant or fallback · 44 trigger emergency alert · 45 prototype connected-phone alert status.

## FINAL INSTRUCTION
Do not just describe; no pseudocode; no basic black Cesium globe; no grayscale map; no static mockup. BUILD THE ACTUAL PROJECT. Prioritise a WORKING COLOURFUL 3D PUDUCHERRY DIGITAL TWIN over decorative effects. The first thing seen after entering the command center is a recognisable, colourful, realistic 3D Puducherry map with REAL-WORLD MAP, 3D BUILDINGS, ROADS, HOSPITALS, SHELTERS, DANGER ZONES, EVACUATION ROUTE; then the disaster simulations dynamically change that Digital Twin. It must look like an actual AI DISASTER COMMAND CENTER, not a basic map application.
