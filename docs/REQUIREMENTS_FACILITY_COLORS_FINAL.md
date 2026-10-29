# REQUIREMENTS ADDENDUM — EMERGENCY FACILITY COLOUR SYSTEM (FINAL, NON-NEGOTIABLE)

> Latest owner message. It SUPERSEDES every earlier facility-colour rule (in particular the ownership colours of
> `REQUIREMENTS_HOSPITALS_COMPLETE.md` §5–9, 13 and 19 and `REQUIREMENTS_FACILITIES_DATA_CHAIN.md` colour/legend lines). Everything else in
> those documents (complete verified dataset, one central dataset, directory, search, validation, debug counter, status separate from
> identity, no placeholders) still applies. `docs/ARCHITECTURE.md` section 23 maps it.

**ONE FACILITY CATEGORY = ONE COLOUR.** Colour depends ONLY on the facility category — never on name, ownership, size, type, status or the individual facility.

| Facility category | Exact colour |
|---|---|
| ALL hospitals / medical facilities (government, private, medical-college, general, specialty, women's, children's, emergency, other medical facilities) | 🔵 BLUE |
| ALL rescue centers / rescue bases / rescue teams | 🟢 GREEN |
| ALL fire stations / fire agencies / fire-response / fire-rescue facilities | 🔴 RED |
| ALL emergency response / disaster coordination / command / disaster-management centers | 🟠 ORANGE |

No other facility colours; no ownership-based colours (NOT government blue + private purple); no hospital-specific colours (NOT JIPMER blue, PIMS purple, SMVMCH green). JIPMER, IGGGH, RGGWCH, PIMS, SMVMCH, Sri Venkateshwaraa and every other hospital → BLUE. Ownership is shown as TEXT in the popup only.

* Hospital marker, icon, label and selection/highlight are BLUE; every hospital has its own marker at its own location; different hospitals are never merged into one marker.
* Hospital popup: Hospital Name · Category (Hospital / Medical Facility) · Ownership (Government / Private / Medical College / Other — information only) · Address (verified) · Operational Status (Active / Limited / Unavailable / No Data) · Emergency Access (Open / Delayed / Blocked / No Data).
* Status never changes the category colour (BLUE hospital + separate 🔴 UNAVAILABLE badge/ring; GREEN rescue, RED fire, ORANGE response likewise keep their colour with a separate status indicator). Facilities are never removed during disasters ("a hospital exists here, but it is currently unavailable").
* Legend "EMERGENCY FACILITIES": 🔵 HOSPITALS · 🟢 RESCUE CENTERS · 🔴 FIRE AGENCIES / FIRE STATIONS · 🟠 EMERGENCY RESPONSE CENTERS — no government/private hospital colours in the legend.
* Filters: ☑ ALL HOSPITALS (every hospital in the dataset, all BLUE, never a sample) and independent ☑ Hospitals · ☑ Rescue Centers · ☑ Fire Agencies · ☑ Emergency Response Centers (OFF hides all markers of the category; ON brings all back).
* Hospital list generated from the dataset, every hospital listed with a BLUE item; search on the actual dataset → show, highlight the BLUE marker, focus the camera, open the information; clicking from map or list: select, focus, highlight, popup; camera controls keep working.
* Traffic stays a separate layer (🟢 LOW 🟡 MEDIUM 🔴 HIGH 🟠 CRITICAL) that never changes facility colours; evacuation routes stay 🟢 BRIGHT GREEN on actual roads and must not be confused with facility markers.
* Disasters (flood, earthquake, cyclone, landslide, tsunami): hospitals stay BLUE, rescue GREEN, fire RED, emergency ORANGE; only separate operational status, traffic, road access and evacuation routes change.
* ONE central dataset for map, legend, list, search, popup, dashboard; colour determined only by `hospital → BLUE, rescue → GREEN, fire → RED, emergency → ORANGE`.
* Verify: hospitals in dataset == hospital Cesium markers created (e.g. 40 == 40; 40 vs 7 = not complete). Never fake or duplicate records or invent coordinates.
* Acceptance: every verified hospital loaded; ALL hospitals BLUE (government, private, medical-college, specialty); no individual colours; every rescue GREEN, fire RED, emergency ORANGE; colours fixed during disasters; status separate; list complete; search, filter, markers, clicks and camera focus work; traffic separate; camera controls, disaster simulations, AI Swarm, RAG/LLM and evacuation routes intact.
