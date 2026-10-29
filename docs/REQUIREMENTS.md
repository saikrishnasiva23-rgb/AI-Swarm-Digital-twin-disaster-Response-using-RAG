# REQUIREMENTS — ADVANCED DIGITAL TWIN — PUDUCHERRY DISASTER RESPONSE

> This is the authoritative requirement text supplied by the project owner (verbatim, lightly reformatted).
> `docs/ARCHITECTURE.md` is the engineering contract that maps these requirements to modules.

Build ONLY the Digital Twin module of the project:
**"AI Swarm Digital Twin Response for Disaster using RAG"**

Do NOT implement the AI Swarm, RAG, LLM, voice assistant, emergency notification system, or phone application in this module.

The goal is to create an advanced, geographically grounded, interactive 3D Digital Twin of the actual Puducherry urban region for disaster-response simulation.

The Digital Twin must look like a professional emergency-management / disaster-command-center visualization — NOT like a generic 3D map, game environment, collection of cubes, or fictional city.

## 1. CORE REQUIREMENT — ACTUAL PUDUCHERRY

The Digital Twin must represent the real geography of Puducherry, centered around:
Latitude: 11.9416
Longitude: 79.8083

The application must open directly over Puducherry rather than showing the entire Earth.

The city must be geographically consistent:
- Real Puducherry coastline
- Real road network
- Real urban boundaries where available
- Real building footprints where available
- Real water bodies
- Real major landmarks
- Real hospitals
- Real important public facilities
- Real evacuation-relevant locations
- Realistic terrain/elevation
- Real geographic relationships between locations

Do NOT generate a fictional city around the Puducherry coordinates.
Do NOT randomly place buildings.
Do NOT randomly draw roads.
Do NOT use generic rectangular buildings simply to make the city look populated.
Every major visual object should correspond to a meaningful geographic location or a clearly documented simulated element.

## 2. TECHNOLOGY

Use: CesiumJS, Vite, JavaScript, HTML, CSS, Cesium 3D Tiles where available, OpenStreetMap/OpenStreetMap-derived geographic data where appropriate, GeoJSON for structured geographic layers, real road-network geometry where available, real coordinates for important locations.

The architecture should allow additional real-world GIS datasets to be plugged into the Digital Twin later.
Design the system so that the visualization layer and geographic-data layer are separate.

## 3. CITY-SCALE DIGITAL TWIN

Base Geographic Layer — display: Puducherry coastline, Land, Ocean, Roads, Streets, Major intersections, Water bodies, Urban areas, Important public infrastructure, Administrative/geographic boundaries where available.
The city should visually feel like the actual Puducherry urban environment.

## 4. 3D BUILDING DIGITAL TWIN

Buildings are one of the most important components. Where real building footprints/data are available:
- Use real building footprints
- Preserve their geographic positions
- Extrude them into 3D
- Use building height data when available
- Otherwise use a clearly defined estimated height model
- Keep buildings aligned with real streets and parcels

Buildings should not all have the same: height, width, shape, orientation.
Create variation based on available geographic/building data.
The result should resemble the real urban density of Puducherry.

Building metadata — when a building is selected, show:
```
BUILDING
-------------------------
Building ID
Location
Estimated Height
Building Type
Risk Status
Damage Status
Population Estimate
Nearest Road
Nearest Shelter
Nearest Hospital
```
If real building attributes are unavailable, clearly label estimated/simulated values instead of presenting them as real facts.

## 5. ROAD NETWORK DIGITAL TWIN

The road network must follow the actual geographic structure of Puducherry.
Display: Major roads, Secondary roads, Local streets, Intersections, Bridges where applicable, Coastal roads, Important road corridors.
Road geometry must align with the underlying geographic data.
Do NOT create decorative roads. Do NOT use random straight lines.
Roads must be usable as the foundation for disaster evacuation and traffic simulation.

## 6. TERRAIN AND ELEVATION

Use terrain/elevation information where available.
The Digital Twin should distinguish: Coastal lowlands, Higher areas, Depressions, Water bodies, Potential flood-prone terrain.
Terrain should be rendered as a real geographic surface rather than a completely flat artificial plane.
If high-resolution elevation data is unavailable, use the best available terrain source and clearly keep the elevation model modular so better DEM data can be added later.

## 7. REAL PUDUCHERRY LANDMARKS

Include geographically accurate major landmarks and important locations, using real coordinates. Examples:
- JIPMER
- Indira Gandhi Government General Hospital
- Indira Gandhi Medical College & Research Institute
- Rajiv Gandhi Government Women & Children Hospital
- Pondicherry Institute of Medical Sciences
- Sri Venkateshwaraa Medical College & Hospital
- Sri Manakula Vinayagar Medical College & Hospital

Also support: Government buildings, Major public facilities, Important transportation locations, Coastal locations, Disaster-management facilities.
Do not invent the geographic position of real facilities.

## 8. HOSPITAL DIGITAL-TWIN LAYER

Hospitals should appear as actual geographic entities rather than generic map markers.
Use: 3D hospital marker/building representation, Hospital name, Location, Capacity, Available beds, Emergency status, Accessibility, Current risk status.
Example:
```
JIPMER
--------------------
Emergency Status: ACTIVE
Available Beds: 320
Risk: LOW
Accessibility: OPEN
```
The values may be simulation data, but the hospital's geographic location must remain geographically grounded.

## 9. SHELTER LAYER

Create a dedicated emergency-shelter layer. Shelters should be represented using real or explicitly simulated geographic locations.
Each shelter should contain: Name, Location, Capacity, Current Occupancy, Available Capacity, Risk Level, Accessibility, Nearest Road, Nearest Hospital.
The UI must clearly distinguish REAL LOCATION DATA from SIMULATED DISASTER STATE.

## 10. DIGITAL TWIN LAYERS

Provide a professional layer-control system. Allow the operator to enable/disable:
☑ Buildings ☑ Roads ☑ Terrain ☑ Hospitals ☑ Shelters ☑ Population ☑ Traffic ☑ Flood Risk ☑ Earthquake Risk ☑ Cyclone Path ☑ Landslide Risk ☑ Tsunami Inundation ☑ Damage Zones ☑ Evacuation Routes ☑ Emergency Facilities ☑ Coastline ☑ Water Bodies
Layers must update dynamically without reloading the entire application.

## 11. DISASTER SIMULATION FOUNDATION

The Digital Twin must be designed as a dynamic simulation environment.
The five supported disaster scenarios: 1. Flood 2. Earthquake 3. Cyclone 4. Landslide 5. Tsunami.
The Digital Twin does NOT need to implement the AI decision-making.
Instead, it must provide a simulation engine capable of receiving disaster-state data and visually updating the city.
Architecture: DISASTER DATA → DIGITAL TWIN STATE → GEOGRAPHIC LAYERS → 3D VISUALIZATION → UPDATED CITY CONDITION

## 12. FLOOD DIGITAL-TWIN SIMULATION

Create a geographically meaningful flood visualization. Support:
Rainfall → Water-level increase → Flood expansion → Low-elevation areas affected → Road flooding → Building exposure → Population exposure
The flood layer must expand across the actual Puducherry geography rather than appearing as an arbitrary blue circle.
Show: Flood-depth visualization, Flood extent, Affected roads, Affected buildings, Affected facilities, Risk intensity, Water-level information.
Flood depth should be represented spatially.

## 13. TSUNAMI DIGITAL-TWIN SIMULATION

The tsunami simulation must be geographically connected to the actual coastline.
Visualize: Ocean → Wave propagation → Coastal interaction → Inundation → Affected roads → Affected buildings → Affected population
The inundation must originate from the coastal side and move inland according to the simulation model.
Do NOT simply place a large blue overlay over random areas.

## 14. CYCLONE DIGITAL-TWIN SIMULATION

Visualize the cyclone as a geographic weather event. Display: Cyclone center, Wind field, Predicted path, Historical/current track if supplied, Uncertainty cone if supplied, Rainfall region, Coastal impact zone, Flood interaction zone.
The cyclone path must be geographically anchored. Use animated movement rather than a static icon.

## 15. EARTHQUAKE DIGITAL-TWIN SIMULATION

Visualize: Epicenter, Seismic radius, Propagation zones, Intensity zones, Building exposure, Road damage, Infrastructure damage.
The earthquake visualization should originate from a defined geographic epicenter. Show expanding seismic-wave effects.

## 16. LANDSLIDE DIGITAL-TWIN SIMULATION

Create a spatial landslide-risk layer based on: Terrain/elevation, Slope where available, Simulated instability, Road exposure, Building exposure.
The simulation should show the landslide zone expanding from the affected terrain rather than using a random polygon.

## 17. RISK HEATMAP

Create an advanced spatial risk visualization. Support: LOW, MODERATE, HIGH, SEVERE, CRITICAL.
The risk layer must be geographic. Use smooth spatial gradients rather than simple circles wherever possible.
Allow the operator to switch between: Overall risk, Flood risk, Infrastructure risk, Population risk, Road risk, Hospital risk, Shelter risk.

## 18. POPULATION DIGITAL-TWIN LAYER

Add population-density visualization. Represent population spatially rather than displaying only a single city-wide number.
Support: Population density, Estimated affected population, High-density zones, Vulnerable zones, Population inside risk areas.
When a disaster simulation changes, affected-population estimates should update.
Clearly label estimated/simulated population data when exact real-time population data is unavailable.

## 19. TRAFFIC DIGITAL-TWIN LAYER

Represent traffic on the actual road network. Support LOW / MEDIUM / HIGH / BLOCKED.
LOW → normal traffic; MEDIUM → increased traffic; HIGH → congestion; BLOCKED → unavailable road.
Road states must be attached to actual road segments rather than floating traffic indicators.

## 20. EVACUATION ROUTE VISUALIZATION

The Digital Twin must support dynamic evacuation routes. A route should be generated using: Actual road geometry, Current disaster zones, Blocked roads, Traffic conditions, Destination safety, Disaster severity.
Visualize: CURRENT LOCATION → SAFE ROAD → SAFE ROAD → SAFE SHELTER
The route must dynamically change when: a road becomes blocked, a risk zone expands, traffic increases, a shelter becomes unsafe, a safer shelter becomes available.
The route should be visually prominent but still geographically accurate.

## 21. INTERACTIVE 3D CAMERA

Provide professional Cesium camera controls: Zoom, Pan, Rotate, Tilt, Orbit, Fly-to location, Fly-to selected building, Fly-to hospital, Fly-to shelter, Fly-to disaster zone, Smooth cinematic transitions.
Provide predefined camera views: CITY OVERVIEW, COASTAL VIEW, DOWNTOWN VIEW, HOSPITAL NETWORK, FLOOD ZONE, EVACUATION VIEW, DISASTER OVERVIEW.

## 22. PROFESSIONAL COMMAND-CENTER UI

The Digital Twin should occupy the central/main portion of the interface. Use a professional dark emergency-operations aesthetic.
UI sections:
- LEFT: DIGITAL TWIN LAYERS — BUILDINGS, ROADS, TERRAIN, HOSPITALS, SHELTERS, POPULATION, TRAFFIC, RISK, DISASTER, EVACUATION
- CENTER: Large interactive 3D Puducherry Digital Twin.
- RIGHT: Contextual information panel — SELECTED OBJECT: TYPE, LOCATION, STATUS, RISK, CAPACITY, EXPOSURE
- TOP: PUDUCHERRY DIGITAL TWIN, SYSTEM STATUS, ACTIVE SCENARIO, RISK LEVEL, AFFECTED AREA

## 23. CINEMATIC CITY INITIALIZATION

When the application starts: 1. Begin from a high-altitude view. 2. Move toward the Puducherry geographic coordinates. 3. Reveal the coastline. 4. Reveal the urban region. 5. Load terrain. 6. Load roads. 7. Load buildings. 8. Load important infrastructure. 9. Transition into the command-center view.
The animation should feel like a professional disaster-management system initializing a city-scale Digital Twin.
Do not spend excessive time on the cinematic intro at the expense of the actual Digital Twin.

## 24. OBJECT INSPECTION

Every important object should be selectable. When the user clicks:
- Building → show building information.
- Road → show: ROAD, STATUS, TRAFFIC, RISK, BLOCKED/OPEN
- Hospital → show hospital information.
- Shelter → show shelter information.
- Disaster zone → show: DISASTER TYPE, RISK LEVEL, AFFECTED AREA, ESTIMATED AFFECTED POPULATION
Use smooth highlighting and camera focus when an object is selected.

## 25. TIME-BASED DIGITAL TWIN

Add a simulation timeline (e.g. `00:00 ─── 00:05 ─── 00:10 ─── 00:20`).
Allow the operator to: Play, Pause, Restart, Speed up, Slow down, Move to a specific simulation time.
As time changes, the Digital Twin should update: Disaster extent, Risk, Traffic, Road status, Building exposure, Population exposure, Hospital status, Shelter status, Evacuation routes.
This makes the system a dynamic Digital Twin, not merely a 3D map.

## 26. DATA ARCHITECTURE

Separate geographic data from simulation data.
```
DIGITAL TWIN
├── geographic_data/   roads, buildings, hospitals, shelters, coastline, terrain, landmarks
├── simulation/        flood, earthquake, cyclone, landslide, tsunami
└── state/             traffic, risk, population, damage, evacuation
```
This architecture must allow real GIS datasets to replace simulated datasets later without rewriting the entire frontend.

## 27. API-READY DESIGN

The Digital Twin must expose a clean API/data interface so the AI Swarm and RAG modules can connect later.
It should be able to RECEIVE: disaster state, risk zones, road status, traffic, building damage, hospital status, shelter status, population impact, evacuation route.
And RETURN: current map state, selected geographic object, current risk, affected area, affected population, available shelters, available hospitals, road status.
Do not implement the AI Swarm or RAG here. Only create the interface required for future integration.

## 28. REAL DATA VS SIMULATION DATA

This distinction is mandatory. Every dataset must have a clear classification: REAL GEOGRAPHIC DATA / SIMULATED DATA / ESTIMATED DATA.
Never present invented values as real-world measurements. For example:
Building Location: REAL · Building Height: ESTIMATED · Flood Depth: SIMULATED · Hospital Capacity: CONFIGURED/SIMULATED · Road Geometry: REAL · Traffic: SIMULATED

## 29. PERFORMANCE REQUIREMENTS

Usable on a normal laptop. Optimize: 3D Tiles, Level of Detail, Entity count, Geometry, Terrain loading, Layer visibility, Animation, Particle effects, Memory usage.
Do not load unnecessary high-resolution models everywhere simultaneously. Use progressive loading.
Prioritize the Puducherry area instead of loading unnecessary global data.

## 30. VISUAL QUALITY

Should resemble a professional: Emergency Operations Center, Disaster Management Digital Twin, Smart-city command center, Geospatial simulation platform.
Should NOT resemble: Google Maps clone, Basic Leaflet map, Game map, Random 3D city, Cube-based city, Generic dashboard, Decorative 3D visualization.
Every visual element must have a geographic or disaster-management purpose.

## 31. MOST IMPORTANT ACCEPTANCE CRITERIA

The implementation is successful only if:
1. The application opens directly at Puducherry.
2. The coastline is geographically correct.
3. Roads follow the actual Puducherry road network.
4. Buildings are geographically grounded wherever data is available.
5. Major hospitals are placed at their real geographic locations.
6. Terrain/elevation is represented where data permits.
7. The Digital Twin is fully interactive.
8. Buildings, roads, hospitals, shelters and disaster zones are selectable.
9. Disaster zones are spatially simulated.
10. Flooding expands according to geographic areas rather than random circles.
11. Tsunami inundation originates from the coast.
12. Cyclone paths are geographically anchored.
13. Earthquake effects originate from an epicenter.
14. Landslide zones are connected to terrain/slope.
15. Traffic affects actual road segments.
16. Evacuation routes follow actual roads.
17. Risk changes dynamically.
18. A simulation timeline controls changing conditions.
19. Real, simulated, and estimated data are clearly distinguished.
20. The architecture is ready for future AI Swarm + RAG integration.

## FINAL OBJECTIVE

Create an advanced, city-scale, geographically grounded 3D Digital Twin of the REAL PUDUCHERRY, not a fictional approximation.
The Digital Twin should function as the visual and simulation foundation of the larger AI Swarm + Digital Twin + RAG disaster-response system.

The most important principle: **If an object represents the real city, its geographic position must be based on real geographic data. If an object represents a simulated disaster state, clearly identify it as simulation data.**

The final experience should allow an emergency operator to look at the 3D Puducherry Digital Twin and immediately understand:
**Where the disaster is → what is affected → which roads are blocked → who is exposed → which facilities are available → and how the city condition is changing over time.**
