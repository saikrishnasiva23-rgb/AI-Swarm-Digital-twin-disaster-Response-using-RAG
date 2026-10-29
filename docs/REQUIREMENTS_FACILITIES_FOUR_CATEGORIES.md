# REQUIREMENTS — DISASTER-RESPONSE FACILITIES: FOUR CATEGORIES, FOUR COLOURS (LATEST, FIXED)

> Latest owner message. It SUPERSEDES every earlier facility-category/colour rule (incl. `REQUIREMENTS_FACILITY_COLORS_FINAL.md`, which had
> "emergency response centers" as the fourth category): the fourth category is now RELIEF HOMES / SHELTERS (orange); emergency
> response / coordination offices are counted as RESCUE (green) helpers. Verbatim in substance. `docs/ARCHITECTURE.md` section 24 maps it.

Goal (simple): IDENTIFY the important disaster-response facilities in Puducherry and MARK them on the Cesium map using exactly ONE COLOUR per category. Do not rebuild, do not redesign the map, do not add unnecessary categories, do not use different colours for different hospitals or organisations.

| Category | Colour | What it covers | Click shows |
|---|---|---|---|
| `hospital` — Hospitals / Medical Facilities | 🔵 BLUE | government, private, medical-college, specialty hospitals and other medical facilities relevant to disaster response | hospital name, address/location, type if available, emergency/disaster relevance |
| `fire` — Fire Agencies / Fire Stations | 🔴 RED | fire agencies and fire stations relevant to emergency response | name, location, type, emergency-response information |
| `rescue` — Rescue Agents / Rescue Teams / Helpers | 🟢 GREEN | rescue-response locations, rescue teams, emergency helpers and other suitable rescue-support facilities | name, location, rescue role/type, available response information |
| `shelter` — Relief Homes / Shelters | 🟠 ORANGE | places where rescued or evacuated people can be taken and temporarily accommodated: emergency shelters, relief centres, evacuation shelters, temporary accommodation centres, safe shelters | name, location, shelter type, capacity if available, emergency status if available |

FINAL COLOUR RULE — FIXED: only these four facility colours. No extra colours for government vs private, ownership, hospital type or specialty, organisation, individual facility, emergency status or name. Status never changes the category colour (busy or available hospital, private or government hospital — still BLUE; fire station always RED; rescue team always GREEN; shelter always ORANGE).

* ONE central facility dataset with id, name, category (exactly one of `hospital`, `fire`, `rescue`, `shelter`), latitude, longitude, address, type, description, status, capacity where applicable — e.g. `{id:"hospital_001", name:"Example Hospital", category:"hospital", latitude:11.94, longitude:79.80}`. No manual per-facility colours: ONE category→colour mapping (hospital→BLUE, fire→RED, rescue→GREEN, shelter→ORANGE) from which every marker takes its colour.
* Render EVERY facility of the central dataset as a Cesium marker/icon/billboard: clearly visible against the 3D map, not tiny, not all at one location, at its actual latitude/longitude, colour from its category.
* Legend: 🔵 Hospitals · 🔴 Fire Agencies · 🟢 Rescue Agents / Helpers · 🟠 Relief Homes / Shelters — exactly matching the marker colours.
* Filters: ☑ Hospitals ☑ Fire Agencies ☑ Rescue ☑ Relief Homes / Shelters — turning a category off hides ONLY that category; on again shows all of it.
* ACTUALLY RENDER THE DATA: inspect why facilities may not appear (dataset loaded? valid lat/lon? entities created? added to the SAME viewer that is displayed? hidden behind another layer? too small? outside the camera view? category names consistent? layer accidentally disabled? JavaScript errors?) and fix the actual problem; RUN THE APPLICATION AND VERIFY THE MARKERS ARE VISIBLE.
* Verify counts: print `Hospitals: X`, `Fire facilities: X`, `Rescue facilities: X`, `Shelters: X`, `Total facilities: X`, and confirm the same number of Cesium markers is rendered (`Dataset facilities: 40` / `Rendered Cesium facilities: 40`); fix any mismatch.
* Do not fake facilities: real, relevant Puducherry facilities where reliable data is available; never invent hospital names, fire stations, rescue organisations or shelters to increase the count; reuse existing facility data instead of creating a conflicting second dataset.
* Do not break existing features (map, 3D buildings, roads, camera rotate/move/zoom/pan/tilt, disaster simulations, evacuation routes, AI Swarm, RAG/LLM, UI, layers, controls) — only add/fix the facility identification and visualisation layer.
* Acceptance: the running application visibly shows ALL hospitals/medical facilities BLUE, ALL fire agencies/stations RED, ALL rescue agents/teams/helpers GREEN, ALL relief homes/shelters ORANGE; no government/private distinction, no per-hospital colours, no extra facility colours. Inspect → fix data → fix rendering → run → verify visually → verify counts → fix remaining errors.
