# REQUIREMENTS ADDENDUM — COMPLETE EMERGENCY INFRASTRUCTURE, HOSPITAL & TRAFFIC DIGITAL TWIN

> Latest owner message (incremental enhancement; do not rebuild, replace the viewer, or remove anything). Verbatim in substance.
> EXTENDS and, where more specific, SUPERSEDES `REQUIREMENTS_EMERGENCY_TRAFFIC.md` (notably: hospitals are no longer "all blue" — they are
> coloured by OWNERSHIP/TYPE, and the hospital layer must cover EVERY verified hospital, not only the 7 required ones).
> `docs/ARCHITECTURE.md` section 21 maps it to engineering contracts.

## 1–3. Complete, verified hospital coverage (MOST IMPORTANT)
Do NOT show only a small predefined list; do NOT limit the map to the original 7. Display ALL relevant hospitals and medical facilities in the defined Puducherry coverage area from a comprehensive, verified dataset: government, private, medical-college, general, specialty, women & children's, emergency hospitals, major healthcare institutions and other relevant registered medical facilities. If a hospital exists in the coverage area and is in the verified source dataset, it must appear. Do not omit hospitals because they are small, private, specialty-based or less known.
Coverage: the Puducherry / Pondicherry urban region and its relevant surrounding response area. Do not mix in Chennai, Cuddalore, Villupuram or other cities unless intentionally included as external emergency-support facilities. If the wider UT is used, separate Puducherry / Karaikal / Mahe / Yanam (never present a Karaikal hospital as inside Puducherry city).
Do not invent hospitals or coordinates; do not randomly place markers. Use reliable/verified sources (government health directories, official websites, verified registries, OpenStreetMap where appropriate). Deduplicate facilities found in several sources.

## 4. Data structure
`{ id, name, category:"hospital", ownership:"government", latitude, longitude, address:"Verified Address", status:"active", emergencyAccess:"open", source:"verified-source" }`; ownership ∈ government | private | medical_college | public_sector | other | unknown. Ownership never removes a hospital from the map.

## 5–9. Colour system (consistent, category-based — NEVER one colour per hospital)
ALL government hospitals 🔵 BLUE (e.g. JIPMER, Indira Gandhi Government General Hospital, Rajiv Gandhi Government Women & Children Hospital, Government Chest Hospital → BLUE). ALL private hospitals 🟣 PURPLE. Medical-college hospitals 🟦 CYAN when the dataset identifies the medical-college hospital as the primary classification (ownership still shown in the info panel); if a medical college hospital is officially primarily a government hospital, follow the project's rule consistently. Unknown/unclassifiable ⚪ WHITE/NEUTRAL (do not silently guess ownership). WRONG: JIPMER blue, PIMS red, SMVMCH green, Sri Venkateshwaraa yellow.
Legend MEDICAL FACILITIES: 🔵 Government Hospitals · 🟣 Private Hospitals · 🟦 Medical College Hospitals · ⚪ Other / Unknown.

## 10–12. Directory, search, filters
A searchable ALL HOSPITALS directory in the command center listing EVERY hospital of the loaded dataset (with its colour dot). Search box "Search hospitals..." by name, ownership, area, specialty, facility type (e.g. "JIPMER", "private", "government", "women"). Filters ☑ All Hospitals ☑ Government ☑ Private ☑ Medical College ☑ Other — working independently and together (All = every hospital visible).

## 13–15. Markers, popup, identity vs status
Every hospital has an individual marker at its verified coordinates, colour by category, clickable, readable label when appropriate, correct with 3D terrain/buildings, visible while the layer is on, camera focus supported.
Popup: Hospital Name · Category (Hospital / Medical Facility) · Ownership (Government / Private / Medical College / Other) · Address (verified) · Operational Status (ACTIVE / LIMITED / UNAVAILABLE / NO DATA) · Emergency Access (OPEN / DELAYED / BLOCKED / NO DATA) · Disaster Impact (LOW / MEDIUM / HIGH / CRITICAL) · Data Source (Verified / Simulated). Do not invent operational information.
The marker COLOUR = type/ownership (identity); a separate STATUS indicator = current condition (🟢 ACTIVE → 🟡 LIMITED → 🔴 UNAVAILABLE). JIPMER stays BLUE even when unavailable.

## 16–19. Other facility colours
All rescue centers / rescue-team bases 🟢 GREEN; all fire agencies / stations 🔴 RED; all emergency command / coordination centers 🟠 ORANGE. Final system: 🔵 government hospitals · 🟣 private hospitals · 🟦 medical-college hospitals · 🟢 rescue · 🔴 fire · 🟠 emergency response · ⚪ unknown/other. No random colours.

## 20–23. Traffic, accessibility, evacuation, disasters
Traffic on actual road corridors: 🟢 LOW 🟡 MEDIUM 🔴 HIGH 🟠 CRITICAL, independent from facility colours (a hospital never changes colour because of nearby traffic). Every hospital has a Road Access status separate from hospital availability (e.g. 🟣 private hospital — Hospital 🟢 ACTIVE — Road Access 🔴 BLOCKED). Evacuation route stays 🟢 BRIGHT GREEN on actual roads, routing integrates traffic. During all five disasters every facility stays visible; traffic, road access, hospital status and evacuation routes may change; a damaged hospital's marker is never removed.

## 24. Layer controls (each independently toggleable)
☑ Government Hospitals ☑ Private Hospitals ☑ Medical College Hospitals ☑ Other Hospitals ☑ Rescue Centers ☑ Fire Agencies ☑ Emergency Response Centers ☑ Traffic ☑ Evacuation Routes.

## 25–28. One data source, dedup, completeness, honesty
Map, list, search and filters always use ONE central facility dataset (100 hospitals loaded ⇒ 100 on the map, 100 in the list, all searchable and filterable). Detect duplicate names and coordinates, normalise names, merge records of the same physical facility, keep genuinely separate facilities. A small dynamic data summary: MEDICAL FACILITIES — Total Hospitals · Government · Private · Medical College · Other (computed from the loaded dataset, never hard-coded). Never falsely claim "All hospitals in Puducherry" — show "Hospitals from verified available dataset". Adding verified hospitals later must not require visualisation-code changes.

## 29–31. Performance, camera
Many facilities: efficient Cesium primitives/entities, no unnecessary animation, no duplicates, clustering where appropriate, detailed labels only at suitable zoom, responsive UI, viewer never freezes with all hospitals on. Clicking a hospital from the map, list, search result or filtered result: select it, focus the camera on it, highlight its marker, show its popup. Free camera controls keep working (rotate, orbit, pan, zoom, tilt, reset, focus); camera never locked.

## 32. AI Swarm
Decision support uses the complete hospital dataset, government/private classification, hospital availability, rescue centers, fire stations, emergency centers, traffic, road accessibility, disaster zones, evacuation routes. Agents: Medical Agent (suitable available hospitals), Rescue Agent (nearby rescue resources), Fire Agent (fire-response resources), Traffic Agent (road accessibility), Evacuation Agent (safer accessible routes), Coordinator Agent (combined decision support).

## 33. UI structure
EMERGENCY INFRASTRUCTURE — Hospitals (All · Government · Private · Medical College · Other) · Rescue (all rescue centers/teams) · Fire (all fire agencies/stations) · Emergency Response (all coordination centers). TRAFFIC — Low · Medium · High · Critical. EVACUATION — Safe routes · Restricted routes · Blocked routes.

## 34. Final acceptance test
HOSPITAL COMPLETENESS: not only the original 7; dataset expanded; all hospitals of the verified source displayed; government, private, medical-college and other included; none intentionally omitted; no fake locations; duplicates handled. COLOUR SYSTEM: government BLUE, private PURPLE, medical college CYAN, rescue GREEN, fire RED, emergency response ORANGE, consistent everywhere, no random per-hospital colours. HOSPITAL UI: every hospital individually clickable, in the searchable list, filterable, camera-focusable, with popup; ownership, status and accessibility displayed separately. TRAFFIC: follows actual roads; low green, medium yellow, high red, critical orange; never changes facility colours. DISASTER: all five affect relevant facilities/roads; facilities stay visible; status changes without changing identity colour. EXISTING PROJECT: viewer, 3D city, camera controls, AI Swarm, RAG/LLM, shelters, evacuation routes, disaster visualisations preserved; nothing unnecessary deleted.
Non-negotiable: design around a complete, expandable, verified hospital dataset — SHOW EVERY VERIFIED HOSPITAL IN THE DEFINED PUDUCHERRY COVERAGE AREA — classified 🔵 government · 🟣 private · 🟦 medical college, with 🟢 rescue · 🔴 fire · 🟠 emergency response as separate categories.
