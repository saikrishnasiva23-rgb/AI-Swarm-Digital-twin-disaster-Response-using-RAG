# REQUIREMENTS ADDENDUM — EMERGENCY RESPONSE INFRASTRUCTURE + TRAFFIC INTELLIGENCE

> Latest owner message (add-on to the Digital Twin). Verbatim in substance (repetition trimmed). It EXTENDS `REQUIREMENTS_FINAL_PRODUCT.md`
> and wins where more specific (new layer toggles, four-level traffic, emergency categories and colours).
> `docs/ARCHITECTURE.md` section 20 maps it to engineering contracts. The owner's constraints: do NOT rebuild, do NOT replace the
> Cesium viewer or the map, do NOT create a second viewer, do NOT remove or break anything (camera controls included), no static mockup.

The operator must visually understand: where are hospitals · fire agencies/stations · rescue centers · emergency response/coordination centers; which roads have low / medium / high / critical traffic; which emergency facilities are accessible; which roads are blocked/affected; how traffic changes during a disaster.

## 1. Emergency response infrastructure layer — four categories, each with its own colour and identity
* **1.1 HOSPITALS — BLUE** (🏥). Use the existing hospital data; NO duplicate markers; anchored at their real locations; clearly visible, blue, clickable, different from other facilities. Click shows: HOSPITAL · Hospital Name · Emergency Status (ACTIVE / AT RISK / LIMITED) · Capacity · Available Beds · Operational Status; simulated values labelled SIMULATION DATA (never presented as live hospital information).
* **1.2 FIRE AGENCIES / FIRE STATIONS — RED** (🚒). Relevant fire-agency/fire-station locations in Puducherry; red, distinguishable from hospitals, clickable, anchored. Click shows: FIRE AGENCY · Name · Status (ACTIVE / READY / BUSY) · Response Team (AVAILABLE / DEPLOYED) · Vehicles (number) · Personnel (number) · Response Status (READY / DELAYED); prototype values labelled PROTOTYPE / SIMULATION DATA; do not falsely claim simulated facilities are official.
* **1.3 RESCUE CENTERS / RESCUE TEAMS — GREEN** (🛟 🚑). Rescue-center locations across the twin; green, visible, clickable, anchored. Click shows: RESCUE CENTER · Name · Team Status (AVAILABLE / DEPLOYED) · Rescue Personnel · Equipment (AVAILABLE / LIMITED) · Deployment Status (READY / ACTIVE) · Response Radius; SIMULATION DATA when not backed by a real backend.
* **1.4 EMERGENCY RESPONSE / COORDINATION CENTERS — ORANGE** (⚠ 🚨). Click shows: EMERGENCY RESPONSE CENTER · Name · Status (OPERATIONAL / DEGRADED) · Coordination (ACTIVE / INACTIVE) · Connected Teams · Active Incidents · Communication (ONLINE / OFFLINE); simulated information clearly identified.

## 2. Legend
Compact legend EMERGENCY RESPONSE: 🔵 HOSPITAL · 🔴 FIRE AGENCY · 🟢 RESCUE CENTER · 🟠 RESPONSE CENTER — exact map-marker colours, small, semi-transparent, consistent with the command-center UI, not covering the twin.

## 3. Layer controls
Add to the map-layer controls: ☑ Hospitals ☑ Fire Agencies ☑ Rescue Centers ☑ Emergency Response Centers — each checkbox must really show/hide its markers (no reload, no viewer recreation).

## 4. Facility interaction
Every marker is clickable: highlight the selected marker; open an information popup/panel with facility name, category, status and relevant emergency information; the popup must not disable rotate/pan/drag/tilt/zoom.

## 5. Active emergency response state
During a disaster facilities reflect it — e.g. FLOOD: nearby hospitals BLUE + warning/pulse, status AT RISK; fire agencies RED, response ACTIVE; rescue centers GREEN, deployment ACTIVE; response centers ORANGE, coordination ACTIVE. NEVER change facility positions — only status/visual state.

## 6. Disaster-specific response (all five scenarios)
FLOOD: flood-affected hospitals, fire response, rescue deployment, coordination, road accessibility. EARTHQUAKE: hospitals at risk, fire agencies responding, rescue teams deployed, coordination, damaged/blocked roads. CYCLONE: coastal emergency facilities, fire response, rescue deployment, coordination, coastal road conditions. LANDSLIDE: rescue facilities, blocked roads, emergency access, response coordination. TSUNAMI: coastal hospitals, fire agencies, rescue teams, response centers, coastal road conditions, evacuation accessibility.

## 7–13. Traffic intelligence layer
TRAFFIC INTENSITY / ROAD CONGESTION layer visualised directly ALONG the geographic road network (not markers, no random/straight lines, follows actual road corridors; underlying real-map roads stay visible).
Colours EXACTLY: 🟢 GREEN LOW · 🟡 YELLOW MEDIUM · 🔴 RED HIGH · 🟠 ORANGE CRITICAL / SEVERE.
Layer control ☑ Traffic: on = traffic-coloured corridors; off = hide ONLY the traffic overlay, NEVER the actual map roads. Legend TRAFFIC LEVEL: 🟢 LOW 🟡 MEDIUM 🔴 HIGH 🟠 CRITICAL (compact).
Structured data per traffic segment: road name, coordinates, level, trafficPercent, averageSpeed, status, e.g. `{road:"Road Name", level:"HIGH", trafficPercent:82, averageSpeed:18, coordinates:[[lon,lat],[lon,lat],[lon,lat]]}` — coordinates ALWAYS `[[longitude, latitude], …]`, never flattened.
Cesium road/polyline visualisation following actual roads; do not cover large areas with colour; looks like a realistic emergency-management road overlay.
Click a traffic segment → TRAFFIC STATUS · Road · Traffic (e.g. HIGH) · Congestion (82%) · Average Speed (18 km/h) · Status (HEAVY CONGESTION) · Data: SIMULATION DATA (when no live API is connected).

## 14–15. Normal and disaster-dependent traffic
No disaster: a realistic MIXTURE of LOW / MEDIUM / HIGH varying between corridors (never all red).
FLOOD: some roads HIGH or CRITICAL (flooding, blockage, reduced capacity, evacuation movement); unaffected roads LOW/MEDIUM. EARTHQUAKE: damaged roads CRITICAL, heavy traffic HIGH, unaffected LOW/MEDIUM. CYCLONE: coastal roads HIGH or CRITICAL. LANDSLIDE: blocked road CRITICAL; alternative routes LOW/MEDIUM. TSUNAMI: coastal roads HIGH/CRITICAL; safe evacuation corridors LOW / SAFE where appropriate.

## 16. Evacuation + traffic
The evacuation route stays 🟢 BRIGHT GREEN (thick); traffic stays independently colour-coded (e.g. red HIGH-traffic road beside the green safe route) so the operator compares TRAFFIC CONDITIONS vs SAFE EVACUATION ROUTE.

## 17. Traffic animation
Lightweight movement along selected corridors (subtle dots/dashes): LOW slow & sparse · MEDIUM moderate · HIGH dense · CRITICAL dense/slower. NOT thousands of Cesium objects; performance matters — lightweight animated polyline/dot effects.

## 18. City traffic dashboard
Update CITY INTELLIGENCE: TRAFFIC — 🟢 LOW n ROADS · 🟡 MEDIUM n ROADS · 🔴 HIGH n ROADS · 🟠 CRITICAL n ROADS (example numbers; must update dynamically with the simulation state).

## 19. AI Swarm Traffic Agent
Integrate with the existing AI Swarm: TRAFFIC AGENT — ANALYZING… then TRAFFIC ANALYSIS COMPLETE; it analyses traffic intensity, blocked roads, disaster zones, hospital / fire-agency / rescue-center accessibility, emergency response access, evacuation routes; result feeds the existing coordination/recommendation system.

## 20. Emergency facility accessibility
Use traffic to indicate access — e.g. 🔵 JIPMER nearest road 🔴 HIGH TRAFFIC → ACCESS: DIFFICULT; 🔴 FIRE AGENCY nearest road 🟠 CRITICAL → RESPONSE: DELAYED. Simulation values unless real-time data is connected; never claim live emergency conditions.

## 21. Emergency response summary panel
EMERGENCY RESPONSE — HOSPITALS 🔵 7 ACTIVE · FIRE AGENCIES 🔴 AVAILABLE · RESCUE CENTERS 🟢 10 READY · RESPONSE CENTERS 🟠 OPERATIONAL; updates dynamically during simulations.

## 22–23. Map clarity and marker priority
The Digital Twin stays dominant; real map, 3D buildings, roads, the four facility types, traffic levels, danger zones and the evacuation route are visible together when enabled; panels semi-transparent. Overlapping emergency markers must not completely hide one another — marker separation, clustering, camera zoom, interactive selection — while preserving correct geographic positions.

## 24–25. Data architecture and real-data safety
Keep data separate from rendering: `emergencyData → hospitals, fireAgencies, rescueCenters, responseCenters`; `trafficData → road segments, level, congestion, speed, disaster-specific state` — easy to connect real APIs later. Do NOT claim a location is an official rescue center / emergency command center / active emergency facility unless verified; prototype/simulated facilities are labelled PROTOTYPE FACILITY or SIMULATION DATA; real hospitals and fire stations use verified real-world locations whenever available; simulated traffic is never presented as live traffic.

## 26–27. Performance and camera
Smooth while rotating/orbiting/panning/dragging/tilting/zooming, running simulations, viewing markers and traffic; no thousands of individual Cesium entities (use primitives/collections/batched rendering). The existing camera system (left-drag orbit, middle-drag pan, right-drag zoom, wheel zoom, tilt, reset view, focus Puducherry) must keep working; markers and traffic stay geographically anchored while the camera moves.

## 29. Final acceptance test (all must work)
EMERGENCY INFRASTRUCTURE 1–16: enable Hospitals → blue markers → click → hospital info; Fire Agencies → red markers → click → fire info; Rescue Centers → green markers → click → rescue info; Response Centers → orange markers → click → response info. TRAFFIC 17–23: enable Traffic → green/yellow/red/orange roads appear → click a segment → traffic information. DISASTER RESPONSE 24–38: start Flood / Earthquake / Cyclone / Landslide / Tsunami in turn → traffic changes, facility statuses update (landslide: blocked roads appear, rescue response updates; cyclone/tsunami: coastal traffic changes). EVACUATION 39–42: activate evacuation route → stays bright green, traffic colours stay visible, facilities stay visible. 3D INTERACTION 43–49: rotate, pan, tilt, zoom in, zoom out → markers and traffic stay anchored. EXISTING SYSTEM 50–60: 3D buildings, roads, disaster effects, AI Swarm, RAG/LLM, command center, camera controls all remain; no second Cesium viewer; no page reload; nothing removed; no black screen.
