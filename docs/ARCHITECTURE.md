# ARCHITECTURE — Puducherry Digital Twin (engineering contract)

Read `docs/REQUIREMENTS.md`, `docs/REQUIREMENTS_VISUAL_DEVELOPMENT.md` AND `docs/REQUIREMENTS_FINAL_PRODUCT.md` first (authoritative
requirements, newest last; the third is the owner's LATEST message — a demo-deadline product spec that SUPERSEDES earlier text where they
conflict: colourful default map, AI Swarm / RAG+LLM / voice / emergency-alert PROTOTYPES now in scope, the left/right/bottom panel layout,
cinematic front page, fail-safe services). **Section 17 maps the visual-development addendum to contracts and AMENDS sections 8, 9, 10, 12;
section 18 maps the final-product spec and SUPERSEDES sections 0, 7, 12.4–12.6, 17.6, 17.8 where they differ; section 19 is the already-built
3D navigation system (integrate, never rewrite); section 20 maps `docs/REQUIREMENTS_EMERGENCY_TRAFFIC.md` (four emergency categories,
four-level traffic, 13 layer toggles); section 21 maps `docs/REQUIREMENTS_HOSPITALS_COMPLETE.md` (complete verified hospital dataset,
ownership colours, directory); section 22 maps `docs/REQUIREMENTS_FACILITIES_DATA_CHAIN.md` (ONE central verified facility dataset, no
placeholder facilities, validation + debug counter); section 23 maps `docs/REQUIREMENTS_FACILITY_COLORS_FINAL.md` (FINAL facility colours: ALL
hospitals BLUE, rescue GREEN, fire RED, emergency response ORANGE — ownership is information only); section 24 maps
`docs/REQUIREMENTS_FACILITIES_FOUR_CATEGORIES.md` (THE CURRENT facility system: hospital BLUE, fire RED, rescue GREEN, shelter ORANGE — no
emergency-response category, no invented demo shelters; the facility layer in src/render/layers/facilities is built and verified by the
lead's facilities-now workflow — integrate, never rewrite) — newest section wins.** This file is the **binding engineering
contract** between independently-written modules. Where this file is precise, follow it exactly; where it
leaves freedom, use judgement and document the choice at the top of your module.

---------------------------------------------------------------------------------------------------
## 0. Scope and non-negotiable principles

This repository is ONLY the Digital Twin module of "AI Swarm Digital Twin Response for Disaster using RAG".
No AI swarm, RAG, LLM, voice, notifications or phone app. Only an API surface they can connect to later.

**P1 — Real vs simulated is sacred.** Every datum carries a classification (`REAL`, `ESTIMATED`, `SIMULATED`,
`CONFIGURED`; see §7). Real-world positions come from real data (OpenStreetMap / SRTM-derived DEM). Anything
invented (hospital bed counts, flood depth, traffic, occupancy…) is labelled SIMULATED/CONFIGURED in data,
in code, and in the UI. Never present an invented value as a measurement. Never fabricate geography.

**P2 — Visualization layer and geographic-data layer are separate.** Renderers never parse OSM or hard-code
coordinates of real places. They consume datasets through `DataManager` / `ctx` objects. Replacing OSM data
with another GIS source must only require a new loader/provider that yields the same dataset shape (§5).

**P3 — Scenarios are pure functions of time.** After a one-time `precompute()`, every scenario answers
`evaluate(tSec, fields)` deterministically for ANY `tSec` (scrubbing backwards/forwards works, restart works).
No hidden mutable simulation state that depends on playback history. No `Math.random()` in simulation or
state seeds — use the seeded hash helpers in `src/core/rng.js`.

**P4 — Headless-testable core.** Everything under `src/{config,core,geo,data,network,simulation,state,api,inspect}`
must import NO DOM and NO Cesium (so it runs under Node/vitest against the real baked data). Only
`src/render/**`, `src/ui/**`, `src/app/**`, `src/main.js` may touch DOM/Cesium.

**P5 — No placeholders.** No TODO stubs, no "left as an exercise", no fake data silently standing in for real
data, no commented-out half features. If something cannot be done, say so in your report and degrade
gracefully with a visible, honest UI/logging message.

**P6 — Performance on a normal laptop** (§14): progressive loading, chunking, typed arrays, no per-frame
allocations in hot paths, bounded entity counts, throttled updates.

**P7 — Determinism and honesty in docs.** Document every model assumption (constants, formulas, sources) in
the module header comment so a reviewer can audit it.

---------------------------------------------------------------------------------------------------
## 1. Tech stack and commands

* Node 22, Vite 8, CesiumJS 1.146 (ES modules), plain JavaScript (ES2022), HTML, CSS (no framework).
  Runtime deps already installed: `cesium`, `rbush`, `d3-contour`. Dev deps: `vite`, `vitest`,
  `osmtogeojson`, `pngjs`, `@fontsource/{ibm-plex-sans,ibm-plex-mono,rajdhani}`.
  **Do NOT run `npm install/uninstall`** (agents run concurrently). If you need another dependency, implement
  the needed piece yourself or list it under "INTERFACE REQUESTS" in your final report.
* Scripts: `npm run dev`, `npm run build`, `npm test` (vitest, `tests/**/*.test.js`), `npm run data:all`.
* Dev server is already running on http://localhost:5173 (do not start another). Cesium static assets are
  served at `/cesium` by a custom plugin in `vite.config.js` (do not edit that file).
* **No Cesium Ion token is available.** Never call Ion services in the default path. Basemaps are Esri
  tiles (§11). Optional Ion extras activate only if `import.meta.env.VITE_CESIUM_ION_TOKEN` is set.
* The directory is NOT a git repository. Do not run git.
* The project lives in a OneDrive folder; keep generated artefacts reasonably small (<~150 MB total in
  `public/`), and never write outside the project directory (scratch → the scratchpad dir given to you).

---------------------------------------------------------------------------------------------------
## 2. Repository layout and FILE OWNERSHIP

You may create/modify files ONLY under the paths your role owns. Need something changed elsewhere? Do not
edit it — describe it under "INTERFACE REQUESTS" in your final report (the integrator will apply it). Reading
any file is always allowed (and expected: read the owner's code before depending on it).

```
config/region.json                  shared constants (bbox, grid, endpoints) — OWNER: lead (read-only for all)
docs/                               REQUIREMENTS.md, ARCHITECTURE.md (lead). DATA.md (DATA-BUILD). API.md (ENGINE)
scripts/                            data pipeline (Node ESM)                      — DATA-FETCH / DATA-DEM / DATA-BUILD
data-raw/                           cached raw downloads (gitignored)             — DATA-FETCH / DATA-DEM
public/geographic_data/             baked REAL/ESTIMATED datasets (see §5)        — DATA-BUILD (+DATA-DEM for terrain/)
public/simulation_config/           CONFIGURED/SIMULATED seeds & scenario presets — see per-role notes
src/config/                         enums, palette, region, constants             — FOUNDATION
src/core/                           EventBus, SimClock, rng, async helpers, Store — FOUNDATION
src/geo/                            Grid, geom, SpatialIndex, raster, contours     — FOUNDATION
src/data/                           DataManager, ElevationModel, BuildingStore…   — FOUNDATION
src/network/                        RoadNetwork, routing, traffic, evacuation      — NETWORK
src/simulation/flood.js,hydrology.js,floodSusceptibility.js                       — SIM-FLOOD
src/simulation/tsunami.js                                                          — SIM-TSUNAMI
src/simulation/cyclone.js                                                          — SIM-CYCLONE
src/simulation/earthquake.js,landslide.js                                          — SIM-GEO (quake + landslide)
src/simulation/ScenarioManager.js, scenarioTypes.js                                — ENGINE
src/state/impact/**                 exposure, damage, road/facility/pop impact    — IMPACT
src/state/TwinEngine.js, risk/**, zones/**, summary.js, seeds.js, overrides.js    — ENGINE
src/api/**                          DigitalTwinAPI, bridges                       — ENGINE
src/inspect/**                      InspectorModel builders (headless)             — UI-INSPECT
src/render/core/**                  viewer, basemaps, terrain provider, camera, scheduler, intro, picking, highlight — RENDER-CORE
src/render/layers/{buildings,roads,coastline,waterBodies,terrainRelief,urbanAreas,osmBuildings3d}.js — RENDER-BASE
src/render/layers/{hospitals,shelters,emergencyFacilities,landmarks}.js            — RENDER-FACILITIES
src/render/layers/{floodRisk,tsunamiInundation,earthquakeRisk,landslideRisk,cyclonePath,damageZones,riskHeatmap,population,evacuationRoutes}.js + src/render/overlays/** — RENDER-HAZARD
src/render/TwinLayer.js, LayerManager.js                                           — FOUNDATION
src/ui/shell/**, src/ui/styles/**   layout, top bar, layer panel, legend, boot overlay, toasts, provenance — UI-SHELL
src/ui/ops/**                       scenario launcher, timeline, speed, camera bar, operator tools, feed console — UI-OPS
src/ui/inspector/**                 right-hand inspector panel (renders InspectorModel) — UI-INSPECT
src/app/**, src/main.js, index.html bootstrap/wiring                              — INTEGRATOR
tests/<area>/**                     vitest tests, each role owns tests for its own modules
```

Shared test helper (FOUNDATION): `tests/helpers/nodeContext.js` → `await loadNodeContext({parts:[…]})` builds
the same `ctx` pieces (grid, elevation, buildings, roads, network inputs…) in Node by reading `public/`.

---------------------------------------------------------------------------------------------------
## 3. Coordinates, units, grid

* All geometry is **WGS84 `[lon, lat]` in degrees** (GeoJSON order). Elevation in **metres** above mean sea
  level (SRTM-derived; negative offshore = coarse bathymetry). Times in **seconds** (`tSec`). Speeds m/s unless
  the name says otherwise. Areas m² (km² only for display/summary fields named `…Km2`). Population in persons.
* Local metric math uses an equirectangular approximation about the centre (lat 11.9416°): helpers in
  `src/geo/geom.js` (`metersPerDegLat()`, `metersPerDegLon(lat)`, `haversine`, `lonLatToLocal/localToLonLat`).
* **Canonical simulation grid** (`ctx.grid`, class `Grid`): bbox = `config/region.json → regions.sim`,
  cell ≈ 40 m (`grid.cellMeters`). Exact size formula (DEM builder AND `Grid.fromBBox` MUST use it):
  `φc=(south+north)/2`, `cols=round((east−west)·111320·cos(φc)/cellMeters)`, `rows=round((north−south)·110574/cellMeters)`,
  `dLon=(east−west)/cols`, `dLat=(north−south)/rows`. At runtime `terrain/dem.json` (cols/rows/bbox) is the single authority —
  build the runtime `Grid` from it, never recompute. **Row 0 is the NORTH row** (image order); `col 0` is the WEST column;
  `idx = row*cols + col`. The DEM, surface mask, landcover, population raster, every simulation field and every
  canvas overlay use exactly this grid, so overlays map 1:1 onto a lon/lat rectangle with no flipping.
* Typed fields on the grid are `Float32Array(cols*rows)` unless noted.

---------------------------------------------------------------------------------------------------
## 4. Region facts the pipeline/tests can rely on (REAL, verified against OSM on 2026-10-05)

Approximate real positions (for QA assertions, tolerance ±600 m unless noted):

| Place | lat | lon | note |
|---|---|---|---|
| Study centre | 11.9416 | 79.8083 | `config/region.json.center` |
| JIPMER | 11.951–11.954 | 79.798–79.801 | OSM `r16127659` (campus) / node `6908065227` "JIPMER Hospital" |
| Indira Gandhi Govt General Hospital (IGGGH) | 11.9319 | 79.8325 | OSM way `334271509` "Government General Hospital" (+ dup `298331991` "General Hospital") |
| Indira Gandhi Medical College & RI (IGMCRI) | 11.9404 | 79.7962 | OSM node `1397071045` |
| Rajiv Gandhi Govt Women & Children Hospital | 11.9377 | 79.8069 | OSM way `332629251` |
| Pondicherry Institute of Medical Sciences (PIMS) | 12.0470 | 79.8556 | OSM way `464766467` (Kalapet) — NOT "PIMS city centre" |
| Sri Venkateshwaraa Medical College Hospital & RC | 11.9036 | 79.7006 | OSM node `6908083730` (Ariyur) |
| Sri Manakula Vinayagar Medical College & Hospital | 11.9213 | 79.6282 | OSM node `1841354844` "Sri Manakula Vinayagar Hospital" (Kalitheerthalkuppam) |

Facts: ≈34 000 buildings in the core bbox (only ≈2 000 carry `height`/`building:levels`); ≈9 900 drivable road
ways in core; 11 coastline ways; 134 hospital-tagged OSM elements in the wider region; ≈200 shelter-candidate
amenities. Overpass is rate-limited (≈2 slots/IP) and flaky: the pipeline must tile queries, retry with
back-off, rotate mirrors, and cache every raw response under `data-raw/`.

---------------------------------------------------------------------------------------------------
## 5. DATA CONTRACT — `public/geographic_data/` (baked, static, served by Vite)

`manifest.json` is the registry. Shape:
```jsonc
{
  "version": 1, "generatedAt": "ISO-8601", "region": { …copy of config/region.json regions… },
  "datasets": {
    "<datasetId>": {
      "file": "roads.geojson",                    // path relative to geographic_data/ (or "dir/index.json" for chunked)
      "kind": "geojson" | "chunked-geojson" | "binary-raster" | "json",
      "classification": "REAL" | "ESTIMATED" | "SIMULATED" | "CONFIGURED",   // dataset-level
      "fieldClassification": { "geometry": "REAL", "height": "ESTIMATED", … }, // per property (REQUIRED for every property that is not REAL)
      "source": "OpenStreetMap via Overpass API", "license": "ODbL 1.0 (© OpenStreetMap contributors)",
      "fetchedAt": "ISO-8601", "featureCount": 1234, "bbox": [w,s,e,n], "notes": "…"
    }
  }
}
```
Dataset ids (exact): `roads`, `roadgraph`, `intersections`, `buildings`, `hospitals`, `shelters`, `facilities`,
`landmarks`, `coastline`, `sea`, `waterBodies`, `waterways`, `boundaries`, `landuse`, `urbanExtent`, `dem`
(+ sub-rasters listed in `dem.json`).

All GeoJSON: coordinates 6 decimals, RFC-7946, `id` also repeated in `properties.id`. Property names below are
**exact**. Fields marked (E) are ESTIMATED, (R) REAL, (C) CONFIGURED, (D) derived-from-real geometry (classify
as ESTIMATED unless purely geometric, then REAL-derived — state which in `fieldClassification`).

### 5.1 `roads.geojson` — one Feature per road **segment (graph edge)**, LineString
Ways are split at every shared OSM node that is an intersection/ends (graph edges). Feature order == edge index.
```
id            "w{wayId}:{k}"  (k = split index within the way)             (R)
wayId         number                                                        (R)
name, ref     string|null  (OSM name / ref e.g. "NH 32")                    (R)
highway       OSM highway value                                             (R)
roadClass     "motorway"|"trunk"|"primary"|"secondary"|"tertiary"|"local"|"service"   (R, normalised: residential/unclassified/living_street → local)
tier          1..5   (1 motorway/trunk, 2 primary, 3 secondary, 4 tertiary, 5 local/service)  (R)
oneway        0|1  (1 = traversable ONLY from→to; two-way = 0). Ways tagged oneway=-1 are geometrically REVERSED at build time so the stored direction is always the travel direction; roundabouts and motorways default to 1
bridge        boolean, tunnel boolean, layer number|0
lanes, maxspeedKph, surface   number|string|null  (R if present)
speedKph      number  (E: maxspeed if tagged else class default: motorway 80, trunk 60, primary 50, secondary 40, tertiary 35, local 25, service 15)
lengthM       number  (D: geometric length)
fromNode, toNode   string OSM node ids (graph endpoints)
coastal       boolean (D: any vertex within 400 m of coastline)
corridor      string|null  (D: named corridor label e.g. "East Coast Road (ECR)", grouped from ref/name for tier ≤ 3)
```
### 5.2 `roadgraph.json` — compact routing graph (flat arrays; edge i ↔ roads.geojson feature i)
```jsonc
{ "nodeCount": N, "edgeCount": E,
  "nodes": { "id": ["123", …], "lon": [..], "lat": [..], "elev": [..]},   // elev from DEM (m, E)
  "edges": { "id": [..], "from": [nodeIdx..], "to": [nodeIdx..], "lengthM": [..], "speedKph": [..],
             "tier": [..], "oneway": [..], "bridge": [0|1..] } }
```
Restricted to the largest connected component(s) that matter (drop tiny disconnected islands <5 edges, report
how many dropped). `roads.geojson` keeps ALL drawable segments (graph edges first, in order; non-drivable are NOT included).

### 5.3 `intersections.geojson` — Point: nodes with degree ≥ 3 (or `highway=traffic_signals`)
`id` (node id string), `degree`, `signals` boolean, `nodeIdx` (index in roadgraph.nodes), `name|null`, `maxTier`.

### 5.4 `buildings/` — chunked Polygon features (outer ring only, ≤ 40 vertices after Douglas-Peucker 0.25 m)
`buildings/index.json`: `{ "chunkDeg":0.01, "total":N, "chunks":[{"id":"cx_cy","file":"buildings/c_1234_567.geojson","bbox":[w,s,e,n],"count":n}], "heightModel":{…documented constants…}, "stats":{…} }`.
Each feature:
```
id            "w123456" | "r123"                                            (R)
type          "residential"|"commercial"|"industrial"|"public"|"institutional"|"religious"|"education"|"healthcare"|"utility"|"agricultural"|"other"  (R if from tag, E if inferred — set typeSource)
typeSource    "osm:building"|"osm:amenity"|"inferred"
osmBuilding   raw tag value|null
name          string|null
levels        number|null  (R if tagged)       height  number (m)  (R if tagged else E)
heightSource  "osm:height"|"osm:levels"|"estimated"
areaM2        number (D)     centroid [lon,lat] (D)     orientationDeg (D, long-axis azimuth)
popEst        number  persons (E, ESTIMATED; see population model)
facilityId    string|null    (id of hospital/shelter/facility this footprint is the building of)
```
**Height model (E)** — deterministic, documented in `index.json.heightModel`: base on type, footprint area,
distance-to-centre/density band, plus seeded-hash jitter of the OSM id; small residential 1–2 floors (3.2 m/floor),
dense old-town 2–3, commercial/institutional larger footprints 3–6, high-rise only where tagged. Heights must
visibly vary; clamp 3–60 m (tagged values may exceed). Never mark an estimated height as OSM.
Core buildings come from `regions.core` plus `regions.buildingsExtra` plus a 120 m halo around each required hospital footprint.

### 5.5 Facility point datasets (Point + optional `footprint` ring in properties)
Common: `id`, `osmId` ("n123"/"w123"/"r123"), `name`, `nameLocal|null`, `locationSource` ("osm-node"|"osm-way-centroid"|"osm-relation-centroid"), `footprint` (outer ring `[[lon,lat],…]` or null), `footprintAreaM2`, `address|null`, `phone|null`, `website|null`.
* `hospitals.geojson`: + `tier` ("major"|"secondary"|"clinic"), `curatedKey` ("jipmer"|"igggh"|"igmcri"|"rggwch"|"pims"|"svmch"|"smvmch"|null), `shortName`, `operator|null`, `emergency` (OSM tag|null), `osmBeds|null` (R if tagged), `healthcareSpeciality|null`. The 7 required hospitals MUST be present with `tier:"major"`, correct `curatedKey`, positions per §4. Drop unnamed duplicates / spas / dental / vet / acupuncture noise; keep real hospitals, PHC/CHC, major nursing homes (tier secondary) inside `regions.sim`; clinics only inside core.
* `shelters.geojson`: + `kind` ("school"|"college"|"community_centre"|"place_of_worship"|"townhall"|"stadium"|"shelter"|"assembly_point"|"government"), `osmTags` (subset), `designation` ("osm-shelter"|"osm-assembly-point"|"candidate"), `capacityEst` (E: from footprint area, 2.5–4 m²/person usable, rounded to 10; never > 5 000), `capacityBasis` (string explaining), `elevM` (E from DEM). Select ≈ 80–140 spread across sim region, ≥ 60 in core, all `amenity=shelter`/`emergency=assembly_point`, prefer footprint ≥ 350 m², named, multi-storey.
* `facilities.geojson` ("Emergency Facilities"): `kind` ("fire_station"|"police"|"ambulance_station"|"government_office"|"disaster_management"|"airport"|"railway_station"|"bus_station"|"port"|"helipad"|"lighthouse"|"power_substation"|"water_works"|"telecom"|"fuel"), keep only named/significant. (Power/water/telecom are "critical infrastructure" — include if present.)
* `landmarks.geojson`: `kind` ("monument"|"temple"|"church"|"mosque"|"museum"|"beach"|"park"|"heritage"|"viewpoint"|"market"|"institution"), `wikidata|null`, `wikipedia|null`. Must include (if OSM has them) Raj Nivas, Rock Beach/Promenade, Gandhi statue, Sacred Heart Basilica, Manakula Vinayagar Temple, Sri Aurobindo Ashram, Botanical Garden, Auroville/Matrimandir, Paradise Beach, Chunnambar, Bharathi Park, Puducherry Lighthouse.

### 5.6 Geography layers
* `coastline.geojson` LineString(s) clipped to `regions.sim`, oriented with land on the LEFT (OSM rule). `sea.geojson`: Polygon(s) = sea inside sim bbox, built from coastline closed along the bbox edges.
* `waterBodies.geojson` Polygon/MultiPolygon: `kind` ("lake"|"lagoon"|"pond"|"reservoir"|"river"|"canal"|"wetland"|"tank"), `name|null`, `permanent` boolean. `waterways.geojson` LineString: `kind` ("river"|"canal"|"stream"|"drain"), `name`, `tidal`.
* `boundaries.geojson`: admin boundaries (UT/district/taluk/commune/municipality where present) as LineString/Polygon, `adminLevel`, `name`, `enclave|null`.
* `landuse.geojson`: Polygons `class` ("residential"|"commercial"|"industrial"|"institutional"|"retail"|"farmland"|"forest"|"recreation"|"cemetery"|"military"|"other"), simplified (≥1.5 m tol), only `regions.sim`.
* `urbanExtent.geojson`: built-up extent polygon(s). Prefer OSM place/landuse-derived; if derived from building density, mark ESTIMATED.

### 5.7 Terrain rasters — `terrain/dem.json` + binaries, ALL on the canonical grid (§3)
```jsonc
{ "bbox":{west,south,east,north}, "cols":C, "rows":R, "cellMeters":40, "dLon":.., "dLat":.., "rowOrder":"north-to-south",
  "elevation": { "file":"terrain/dem.bin", "encoding":"float32-le", "unit":"m", "noData":-9999,
                  "classification":"REAL", "source":"AWS Terrain Tiles (Terrarium) z14 – SRTM-derived", "stats":{min,max,mean},
                  "accuracyNote":"SRTM ≈ ±10–16 m absolute vertical, includes canopy/building bias; offshore values are coarse bathymetry" },
  "surface":   { "file":"terrain/surface_mask.bin", "encoding":"uint8", "legend":{"0":"land","1":"sea","2":"inland water"}, "classification":"REAL" },
  "landcover": { "file":"terrain/landcover.bin", "encoding":"uint8", "legend":{"0":"unmapped/open","1":"residential","2":"commercial/industrial","3":"institutional/public","4":"farmland","5":"forest/scrub","6":"recreation/beach/sand","7":"wetland"}, "classification":"REAL (OSM landuse/natural) – 0 where unmapped" },
  "population":{ "file":"terrain/population_density.bin", "encoding":"float32-le", "unit":"persons per cell", "classification":"ESTIMATED", "method":"…", "total": N }
}
```
Population model (ESTIMATED, documented in `docs/DATA.md` and `buildings/index.json`): per-building `popEst` ∝ footprint area × floors
× occupancy density by building type, scaled so the core total equals the configured target in
`public/simulation_config/population.json` (`{"targetCoreTotal": …, "basis":"…", "classification":"ESTIMATED"}`), non-negative, residential
dominated; rasterised to `population_density.bin`. State clearly that it is NOT census data.

### 5.7b Pipeline conventions (race-free, resumable)
* Stages: `scripts/fetch-osm.mjs` (+`lib/overpass.mjs`) → raw JSON cached in `data-raw/overpass/*.json`; `scripts/build-dem.mjs` → `terrain/dem.bin`+`dem.json` (elevation block, grid);
  `scripts/build-roads.mjs`, `scripts/build-geography.mjs`, `scripts/build-rasters.mjs` (GEO); `scripts/build-buildings.mjs`, `scripts/build-population.mjs` (BUILDINGS);
  `scripts/build-pois.mjs` (POI); `scripts/finalize-data.mjs`, `scripts/verify-data.mjs`, `scripts/run-all.mjs`, `scripts/preview-map.mjs` (FINALIZE).
* Every build script is idempotent, reads only from `data-raw/` + `public/geographic_data/` and never re-downloads if the cache exists (`--refresh` forces).
* **Never read-modify-write a file another script owns.** Build scripts drop metadata fragments into `data-raw/parts/<script>.json`:
  `{ "datasets": { "<id>": {manifest entry…} }, "demBlocks": { "surface": {…} } }`; ONLY `scripts/finalize-data.mjs` merges fragments into
  `public/geographic_data/manifest.json` and the `surface/landcover/population` blocks of `terrain/dem.json` (the DEM script owns the `elevation` block + grid).
* Shared Node helpers live in `scripts/lib/*.mjs` (geometry, grid, geojson IO). Create a helper only in a file you own; if two roles need the same helper, each keeps its own copy under a distinct filename (`scripts/lib/<role>-*.mjs`) — duplication beats races.
* Overpass: set header `User-Agent` (from region.json) and `Accept: */*` (the main instance returns HTTP 406 without a UA); POST form field `data=`; the server often returns an HTML/XML body containing
  "runtime error", "rate_limited", "timeout" or "too busy" with HTTP 200 → treat as failure: back off (15 s → 120 s, jittered), rotate mirror, retry ≥ 6 times; ≥ 6 s between queries; ONE query at a time.
  Use `out geom(south,west,north,east)` to clip big relations (admin boundaries, coastline, landuse) to the bbox.

### 5.8 `public/simulation_config/` (CONFIGURED / SIMULATED seeds — NOT geographic truth)
* `hospital_state.json` (DATA-BUILD): `{ "classification":"CONFIGURED", "note":"Illustrative values, not official", "hospitals": { "<hospitalId>": { "capacityBeds":n, "icuBeds":n, "baselineOccupancyPct":n, "generatorHours":n, "emergencyStatus":"ACTIVE", "capacitySource":"CONFIGURED (approximate public figure, replace with official data)" } } }` for the 7 required hospitals (use rounded approximate public figures: JIPMER ≈ 2 000, IGGGH ≈ 1 100, IGMCRI ≈ 800, RGGWCH ≈ 280, PIMS ≈ 1 000, SVMCH ≈ 800, SMVMCH ≈ 1 050) and sensible small values for others (derive from tier).
* `population.json`, `scenarios/<type>.json` (sim roles), `ui.json` (optional).

---------------------------------------------------------------------------------------------------
## 6. Runtime object model (the `ctx`)

Created once by `src/app/context.js` (INTEGRATOR) and by `tests/helpers/nodeContext.js` (FOUNDATION) in Node.
```js
ctx = {
  region,        // config/region.json
  bus,           // EventBus (§8)
  clock,         // SimClock (§8)
  data,          // DataManager  – get/loads datasets by id, progress events, provenance catalog
  grid,          // Grid (canonical sim grid)
  elevation,     // ElevationModel
  buildings,     // BuildingStore (typed arrays for ALL loaded buildings)
  index,         // GeoIndex: { hospitals, shelters, facilities, landmarks, buildings: PointIndex; roads: SegmentIndex }
  network,       // RoadNetwork (NETWORK)
  scenarios,     // ScenarioManager (ENGINE)
  twin,          // TwinEngine (ENGINE)  → twin.state is the TwinState (§9)
  api,           // DigitalTwinAPI (ENGINE)
  selection,     // SelectionController (RENDER-CORE)
  camera,        // CameraController (RENDER-CORE)
  viewer,        // Cesium.Viewer (DOM only)
  layers,        // LayerManager (FOUNDATION; layers by RENDER-*)
  cache: {},     // shared memoisation (e.g. cache.hydrology)
  config,        // runtime options from URL params (quality, exag, scenario auto-start…)
  requestRender() // no-op in headless
}
```
Headless contexts (tests) contain every part except `viewer/selection/camera/layers`.

### 6.1 FOUNDATION classes (exact API)
```js
// src/geo/Grid.js
class Grid {
  constructor({west,south,east,north,cols,rows})
  static fromBBox(bbox, cellMeters)          // chooses cols/rows so cells ≈ cellMeters, covering bbox exactly
  cols, rows, size, west,south,east,north, dLon, dLat, cellMeters, cellMx, cellMy
  idx(col,row); colOf(lon); rowOf(lat); cellIndex(lon,lat) // -1 outside
  lon(col); lat(row) // cell CENTRE
  lonOfIndex(i); latOfIndex(i); colOfIndex(i); rowOfIndex(i)
  inBounds(lon,lat)
  sample(field, lon, lat)                     // bilinear, clamps at edges
  newField(Type=Float32Array)
  cellAreaM2(row)
  neighbors8(i, cb)                           // calls cb(j, dist_m)
  rectangle()                                 // {west,south,east,north}
}
// src/data/ElevationModel.js  (static async load(dataManager))
class ElevationModel {
  grid; elev:Float32Array; surface:Uint8Array; landcover:Uint8Array; meta; exaggeration
  elevation(lon,lat)              // real metres, bilinear (NaN outside grid)
  groundHeight(lon,lat)           // elevation*exaggeration (+0 offshore clamp ≥ -?) used ONLY for rendering placement
  isSea(lon,lat); isLand(lon,lat); isInlandWater(lon,lat)
  slopeDeg()  // lazily computed Float32Array on grid (Horn); aspectDeg()
  distanceToSeaM()  // lazily computed (Float32Array, m) for land cells
}
// src/data/BuildingStore.js
class BuildingStore {
  count; ids:string[]; lon:Float64Array; lat; heightM:Float32Array; areaM2; popEst; levels(NaN if none);
  typeCode:Uint8Array; heightSource:Uint8Array; cell:Int32Array  // grid cell index of centroid (-1 outside)
  addChunk(featureCollection) → {from,to}; indexOf(id); getProps(i) → plain object; ring(i) → [[lon,lat]…]; static TYPES
  onChange(cb)            // notified after each addChunk
}
// src/geo/SpatialIndex.js
class PointIndex  { constructor(items:[{id,lon,lat,…}]) ; nearest(lon,lat,{k=1,maxM,filter}) → [{item,distM}] ; within(lon,lat,radiusM) ; bbox(w,s,e,n) }
class SegmentIndex{ constructor(segments:[{id,coords:[[lon,lat]…], …}]) ; nearest(lon,lat,{maxM}) → {segIndex,distM,lon,lat,t} ; withinBBox(w,s,e,n) }
// src/geo/contours.js:  contourPolygons(grid, field, thresholds:number[], {smooth=true}) → {threshold, polygons:[GeoJSON Polygon/MultiPolygon in lon/lat]}[]
// src/geo/raster.js:    rasterizePolygons(grid, polys, valueFn) ; sampleAlongLine(grid, coords, stepM) → Int32Array of cell idx
```

---------------------------------------------------------------------------------------------------
## 7. Enumerations (exact; `src/config/enums.js`, values are the numeric codes, `…_NAMES` arrays map code→label)

```
Classification   REAL | ESTIMATED | SIMULATED | CONFIGURED                 (strings)
RiskLevel        0 LOW, 1 MODERATE, 2 HIGH, 3 SEVERE, 4 CRITICAL           thresholds on score r∈[0,1]: <.2, <.4, <.6, <.8, ≥.8
TrafficLevel     0 LOW, 1 MEDIUM, 2 HIGH, 3 BLOCKED
RoadStatus       0 OPEN, 1 RESTRICTED (slow/limited), 2 BLOCKED
RoadCause        0 NONE, 1 FLOOD, 2 TSUNAMI, 3 QUAKE_DAMAGE, 4 LANDSLIDE, 5 WIND_DEBRIS, 6 MANUAL, 7 EXTERNAL
DamageState      0 NONE, 1 MINOR, 2 MODERATE, 3 SEVERE, 4 COLLAPSED
EmergencyStatus  'ACTIVE' | 'LIMITED' | 'DIVERTED' | 'OFFLINE'            (hospitals)
Accessibility    'OPEN' | 'LIMITED' | 'CUT_OFF'
ShelterStatus    'OPEN' | 'FILLING' | 'FULL' | 'UNSAFE' | 'CLOSED'
ScenarioType     'flood' | 'earthquake' | 'cyclone' | 'landslide' | 'tsunami'
RiskMode         'overall' | 'flood' | 'infrastructure' | 'population' | 'road' | 'hospital' | 'shelter'
PickKind         'building'|'road'|'intersection'|'hospital'|'shelter'|'facility'|'landmark'|'zone'|'route'|'anchor'|'water'
```
Layer ids (exact strings; the 17 operator toggles + extras):
`buildings, roads, terrain, hospitals, shelters, population, traffic, floodRisk, earthquakeRisk, cyclonePath,
landslideRisk, tsunamiInundation, damageZones, evacuationRoutes, emergencyFacilities, coastline, waterBodies`
+ extras `riskHeatmap, landmarks, urbanAreas, osmBuildings3d (only if Ion token)`.
Layer groups (left panel order): `BASE GEOGRAPHY` (coastline, waterBodies, terrain, urbanAreas, roads, buildings, landmarks) ·
`FACILITIES` (hospitals, shelters, emergencyFacilities) · `POPULATION & TRAFFIC` (population, traffic) ·
`RISK` (riskHeatmap, floodRisk, earthquakeRisk, landslideRisk) · `DISASTER` (tsunamiInundation, cyclonePath, damageZones) ·
`EVACUATION` (evacuationRoutes).

Palette (`src/config/palette.js`): risk ramp LOW `#22c55e` → MODERATE `#eab308` → HIGH `#f97316` → SEVERE `#ef4444` → CRITICAL `#c026d3`;
classification badge colours REAL `#38bdf8`, ESTIMATED `#fbbf24`, SIMULATED `#f472b6`, CONFIGURED `#a3a3a3`;
UI bg `#05080f` / panel `#0b1220` / border `#1b2a44` / accent `#22d3ee`.

---------------------------------------------------------------------------------------------------
## 8. Events, clock, time model

`EventBus` (`src/core/EventBus.js`): `on(evt,cb)→unsubscribe`, `once`, `off`, `emit(evt,payload)`; synchronous, errors in a listener are caught + logged and never break other listeners.

Event names (payload):
`boot:progress {stage,label,pct}` · `data:progress {id,loaded,total}` · `data:loaded {id}` ·
`scenario:loaded {scenario}` · `scenario:cleared {}` · `scenario:progress {pct,label}` ·
`time:changed {tSec,playing,speed,durationSec}` · `state:updated {version, changed:ChangedFlags}` ·
`selection:changed {ref|null, source}` · `layer:visibility {id,visible}` · `layer:mode {id,mode}` ·
`camera:preset {name}` · `ops:setOrigin {lon,lat}` · `ops:toggleRoadBlock {roadId}` · `ops:setShelterStatus {shelterId,status}` ·
`api:received {kind,payload}` · `toast {level,message}` · `error {source,error}`.

`ChangedFlags` = `{scenario, fields, buildings, roads, hospitals, shelters, facilities, zones, evacuation, summary, overrides}` booleans.

`SimClock` (`src/core/SimClock.js`): `tSec, durationSec, playing, speed(0.25…16)`, `timeScale` (sim-seconds per real second at 1×, set by scenario),
`setDuration(sec,timeScale)`, `play()`, `pause()`, `toggle()`, `restart()` (t=0 and playing=false), `seek(tSec)`, `setSpeed(x)`, `tick(realDtSec)` (called by the render loop / `requestAnimationFrame`
driver in app; headless tests call `tick` manually), emits `time:changed`. `format(tSec)` → `"HH:MM:SS"` (or `"MM:SS"` if < 1 h).
Default scenario durations/timeScales: quake 600 s @25×; tsunami 7 200 s @300×; flood 43 200 s @1 800×; landslide 21 600 s @900×; cyclone 86 400 s @3 600×
(each ≈ 24 s of playback at 1×; user speed multiplies).

---------------------------------------------------------------------------------------------------
## 9. TwinState — single source of truth for dynamic state (`ctx.twin.state`)

Allocated by `createTwinState({grid, buildingCount, edgeCount})` (FOUNDATION, `src/core/TwinState.js`).
Renderers/UI READ it; only ENGINE/IMPACT/NETWORK write it (through `TwinEngine`). Typed arrays are mutated in place;
`state.version` increments per update; dirty index lists tell renderers what to recolour.
```js
state = {
  version: 0,
  time: { tSec, durationSec, playing, speed },
  scenario: null | { id, type, name, params, classification:'SIMULATED', milestones:[{tSec,label}], anchors:[{kind,lon,lat,label}] },
  fields: {                          // on ctx.grid; all SIMULATED unless noted
    floodDepth, tsunamiDepth,        // m of water above ground
    quakeMMI,                        // Modified Mercalli (0..12), "shaking experienced so far"
    quakePGA,                        // g
    landslideDepth,                  // m debris thickness
    windSpeed,                       // m/s (10-min sustained, 10 m)
    rainRate,                        // mm/h
    surgeDepth,                      // m (cyclone storm surge inundation)
    hazard,                          // 0..1 composite "any active hazard intensity" (for zones/risk)
    risk: { overall, flood, infrastructure, population, road, hospital, shelter },   // 0..1 each
    populationDensity,               // persons per cell, ESTIMATED, static (from DEM pkg)
    populationExposed,               // persons per cell currently inside hazard (≥ threshold), SIMULATED
    floodSusceptibility, landslideSusceptibility, tsunamiSusceptibility  // 0..1 static BASELINE (always available, no scenario)
  },
  buildings: { n, exposure:Float32Array(n) /*0..1*/, hazardValue:Float32Array(n) /*m or MMI, per hazard*/, damage:Uint8Array(n) /*DamageState*/,
               risk:Uint8Array(n) /*RiskLevel*/, affectedPop:Float32Array(n), dirty:DirtyList },
  roads:     { n, status:Uint8Array /*RoadStatus*/, cause:Uint8Array /*RoadCause*/, traffic:Uint8Array /*TrafficLevel*/,
               risk:Uint8Array, hazardDepth:Float32Array, speedFactor:Float32Array /*0..1*/, manualBlock:Uint8Array, dirty:DirtyList },
  hospitals: Map<hospitalId, { id, name, tier, capacityBeds, availableBeds, icuBeds, occupancyPct, emergencyStatus, accessibility, riskLevel, riskScore, hazardNote, powerOk, classification:{…per field…} }>,
  shelters:  Map<shelterId,  { id, name, kind, capacity, occupancy, available, status, riskLevel, riskScore, accessibility, safe:boolean, classification }>,
  facilities:Map<facilityId, { id, name, kind, status:'OPERATIONAL'|'DEGRADED'|'OFFLINE', riskLevel }>,
  zones:     DisasterZone[],        // see below
  evacuation:{ origins:[{id,lon,lat,label,populationAtRisk}], routes:EvacuationRoute[], planVersion, lastReplanReason },
  summary:   { riskLevel, riskScore, affectedAreaKm2, affectedPopulation, exposedPopulation, buildingsExposed, buildingsDamaged:{minor,moderate,severe,collapsed},
               roadsBlocked, roadsRestricted, roadsFlooded, hospitalsAffected, hospitalsOperational, sheltersSafe, sheltersUnsafe, maxFloodDepthM, waterLevelM, maxMMI, maxWindMs,
               status:'STANDBY'|'RUNNING'|'PAUSED'|'COMPLETE' , narrative:string },
  overrides: { roads:Map, traffic:Map, buildings:Map, hospitals:Map, shelters:Map, zones:DisasterZone[]|null, populationImpact:object|null, routes:EvacuationRoute[]|null } // injected via API / operator tools
}
DisasterZone = { id, type:ScenarioType|'composite', level:RiskLevel, threshold:{field,value}, polygon: GeoJSON Polygon|MultiPolygon (lon/lat), areaKm2,
                 populationAffected, buildingsAffected, roadsAffected, label, classification:'SIMULATED', source:'model'|'external' }
EvacuationRoute = { id, originId, origin:{lon,lat,label}, shelterId, shelterName, coords:[[lon,lat]…] /*follows road edges*/, edgeIds:[…], lengthM, etaSec,
                    riskScore, reason, alternates?:[…], computedAtT, classification:'SIMULATED (route) on REAL road geometry' }
DirtyList = { idx:Uint32Array, count, full:boolean, reset() , mark(i), markAll() }
```

---------------------------------------------------------------------------------------------------
## 10. Scenario engine contract (SIM-* roles)

```js
// every file in src/simulation/{flood|tsunami|cyclone|earthquake|landslide}.js exports:
export const meta = { type, label, description, defaultParams, paramSchema:[{key,label,unit,min,max,step,default,help}] }
export function createScenario(ctx, params = {}) → Scenario     // synchronous construction, cheap
Scenario = {
  type, id, name, params /*resolved*/, classification:'SIMULATED',
  durationSec, timeScale, milestones:[{tSec,label}],
  anchors:[{kind:'epicenter'|'cyclone-eye'|'tsunami-source'|'landslide-source'|'river'|…, lon, lat, label}],   // geographic anchors for camera + render
  async precompute(onProgress = ()=>{})        // heavy work; yields to UI (await yieldFrame()) ≥ every ~16 ms; idempotent
  evaluate(tSec, fields)                       // writes the scenario's hazard fields in place (zero them first!) — MUST be O(cells) cheap (<12 ms) & allocation-free
  geometry(tSec) → plain-JSON render hints  { … }   // type-specific (track, cone, wave rings, wavefront band…) for RENDER-HAZARD
  describe(tSec) → { headline, metrics:[{label,value,unit}] }                  // for UI text
  hazardThresholds: { exposure:… }             // per-field thresholds used by IMPACT/ZONES (e.g. {floodDepth:0.10}) — documented
}
```
`fields` is the shared `state.fields` object; a scenario only writes the fields it owns (flood: floodDepth,rainRate; tsunami: tsunamiDepth; cyclone: windSpeed,rainRate,surgeDepth,floodDepth(coupled via FloodEngine); earthquake: quakeMMI,quakePGA; landslide: landslideDepth, rainRate).
Static baselines (`floodSusceptibility`, etc.) are computed by `ScenarioManager.ensureBaselines()` using helpers exported from the SIM modules (`computeFloodSusceptibility(ctx)`, `computeTsunamiSusceptibility(ctx)`, `computeLandslideSusceptibility(ctx)`) and cached in `ctx.cache`.

### 10.1 Model guidance (be scientifically defensible but computationally cheap; document constants)
* **Flood (SIM-FLOOD)** — "fill-and-spill" hydrology on the REAL DEM: Priority-Flood depression filling (Barnes 2014) → basin labelling/spill points → per-basin storage curve V(h). Rainfall hyetograph (mm/h; uniform OR spatial-field callback) minus losses (landcover-dependent infiltration + urban drainage capacity) → runoff volume routed along D8 flow to basins; basin level L_b(t) rises, spills to downstream basin when it reaches the spill elevation. Riverine/tidal component: water level S(t) rises along waterways/lagoon/sea-connected low ground and floods connected cells below S (connectivity via priority flood from waterway cells). Depth = max(ponding, riverine). Depth(t) = max(0, L_basin(t) − z) evaluated per cell from small per-basin time series ⇒ cheap `evaluate`. Exports `FloodEngine` (for cyclone coupling):
  ```js
  class FloodEngine { static async create(ctx,{progress}); /* cached hydrology in ctx.cache.hydrology */
    setRainfall(spec)   // {kind:'uniform', mmPerHr:(tSec)=>number} | {kind:'field', stepSec, sample:(tSec,out:Float32Array)=>void}
    setRiverStage(fn)   // (tSec)=>metres above normal   ;  setTide(fn) // (tSec)=>metres
    async precompute(horizonSec, stepSec, progress)
    evaluate(tSec, outDepth:Float32Array, outRain?:Float32Array) }
  ```
  Must show: rainfall → water-level increase → expansion into LOW ground (the real Ariyankuppam/Gingee-Sankarabarani river valleys, canals, lagoons, depressions, coastal lowlands) — never radial blobs. `describe()` reports rainfall to date, max depth, water level (m above MSL of the largest flooded basin/river stage).
* **Tsunami (SIM-TSUNAMI)** — source offshore (default east/south-east of Puducherry, outside the sim domain’s coast-facing edge is OK; the wave enters the domain from the sea edge), wavefront arrival-time field over the sea cells via Dijkstra/fast-marching with c=√(g·h) on the DEM bathymetry (h≥5 m); amplitude by Green’s law (h^-1/4) + spreading, capped; shoreline arrival; inland inundation by an **energy-loss (Berryman-style) model**: water-surface elevation along each flow path = H0 − loss(distance weighted by roughness from landcover/building density); a land cell is inundated iff reachable from the shoreline (or river mouth) through inundated cells and ground z < surface elevation; depth = surface − z. Arrival time inland by distance/velocity (velocity ≈ √(g·depth) bounded), wave train with 2–3 crests and drawdown. Inundation MUST originate from the coastline and rivers/lagoon mouths and progress inland; nothing is inundated that is not connected to the sea. `geometry(t)` returns the animated wavefront band (sea cells with |t−arrival|<w) and the shoreline arrival times.
* **Cyclone (SIM-CYCLONE)** — SIMULATED hypothetical track (inspired by a Bay of Bengal system making landfall near Puducherry; label "illustrative, not an IMD forecast") given as time-stamped points `{tSec, lon, lat, vmaxMs, rmaxKm, pminHpa}` with past (“observed”) and future (“forecast”) parts, interpolated smoothly (Catmull-Rom). Holland (1980) gradient wind with translation-speed asymmetry and surface-reduction factor; rainfall field (parametric, strongest in right-front quadrant/eyewall bands) feeding `FloodEngine` spatially; storm surge = inverse barometer + wind setup scaled by shelf bathymetry, inundating low coastal land connected to the sea (reuse connectivity logic, ≤ surge height − friction); IMD-style uncertainty cone (growing radius with lead time); coastal impact zone (coastal cells within gale radius) and flood-interaction zone (surge ∩ rain flood ∩ low terrain). `geometry(t)` returns eye position, heading, track polylines (past/forecast), cone polygon, rain radius, wind radii (34/50/64 kt), animation phase. Track can be replaced via API (`receiveDisasterState`).
* **Earthquake (SIM-GEO)** — epicentre (default documented, inside sim domain), magnitude (default M6.4), depth; ground motion via a published GMPE form (document it; e.g. Boore-Atkinson-style PGA attenuation with hypocentral distance) × **site amplification** from REAL terrain proxies (low-lying alluvial/coastal/lagoon-fringe cells amplify; PGA→MMI by Worden et al. 2012); liquefaction susceptibility for coastal low sandy ground; P/S wave fronts expand at 6.0/3.5 km/s: `quakeMMI(c,t)` ramps in when the S-wave reaches the cell. Intensity zones (MMI contours), seismic radius rings. `geometry(t)` → wave radii, epicentre, felt radius.
* **Landslide (SIM-GEO)** — susceptibility from REAL DEM slope (Horn), curvature, distance to drainage/water edge, landcover; Puducherry is very flat, so use *relative* slope classes (document; real gullies/ravines/river banks/quarry & embankment edges will naturally score highest). Trigger = rainfall threshold + seed cluster(s) at the highest-susceptibility cells (or user lon/lat). Failure initiates at seeds and **region-grows** across contiguous susceptible cells; debris runout follows D8 downslope paths with H/L (Fahrböschung) limit; `landslideDepth` thickness decays with distance; all time-ordered by per-cell activation time (pure function of t).

---------------------------------------------------------------------------------------------------
## 11. Impact, risk, zones, traffic, evacuation contracts

* **IMPACT** (`src/state/impact/ImpactModel.js`): `new ImpactModel(ctx)`, `async init()` (precompute building→cell, road-edge→sample cells every ≤40 m, hospital/shelter cells), `apply(scenario, state, tSec)` fills `state.buildings`, `state.roads` (status/cause; NOT traffic), `state.hospitals`, `state.shelters` (hazard side), `state.facilities`, `fields.populationExposed`, `summary` counts it owns; marks DirtyLists only for changed items. Depth/intensity → damage via documented fragility/threshold tables by hazard & building class/height (e.g. flood: <0.1 none, 0.1–0.5 minor, …; quake: MMI × vulnerability by type/levels; tsunami: depth & velocity proxies; cyclone: wind & surge; landslide: debris thickness). Roads: passable thresholds (flood ≥0.30 m BLOCKED, 0.15–0.30 RESTRICTED; tsunami ≥0.30 BLOCKED; quake damage probability higher for bridges/low ground via deterministic hash; landslide debris ≥0.3; cyclone wind-debris probability by wind & tree-lined classes via hash). Manual/external overrides win (`state.overrides`).
* **RISK** (`src/state/risk/RiskModel.js`): fills `fields.risk.*` (0..1, spatially smooth: gaussian/box blur of source fields; facility modes use Gaussian kernels around hospitals/shelters weighted by their risk), `RISK_WEIGHTS` documented, plus `summary.riskScore/riskLevel`. `toLevel(score)`; `levelColor`.
* **ZONES** (`src/state/zones/ZoneModel.js`): contour (via `contourPolygons`) of the active hazard fields at documented thresholds + risk-level contours → `DisasterZone[]` with `areaKm2`, `populationAffected` (sum of `populationDensity` inside), `buildingsAffected`, `roadsAffected`. Recomputed when hazard extent changes materially (throttled).
* **NETWORK** (`src/network/`): `RoadNetwork` (CSR adjacency from `roadgraph`; `edgeIndexById`, `nodeNear(lon,lat)`, `snap(lon,lat)` → {edgeIdx,nodeIdx,distM,lon,lat}), routing `shortestPath(fromNode,toNode,{costFn,blocked})` (A* w/ haversine heuristic), `dijkstraFrom(nodes,{costFn,maxCost})`, `reachable`, `components()`, `accessibility(lon,lat,state)` → 'OPEN'|'LIMITED'|'CUT_OFF'; `TrafficModel.update(state, tSec, ctx)` → `state.roads.traffic` (baseline by class + time-of-day + evacuation surge + hazard proximity; BLOCKED where status BLOCKED); `EvacuationPlanner.plan(state, tSec, origins)` → `EvacuationRoute[]` using edge cost = length / (speed × speedFactor × congestionPenalty) + hazard penalty (risk of traversed cells), blocked edges removed, destination score = (available capacity>0, shelter safe, shelter risk, ETA); replans on change (road blocked, zone expansion, traffic jump, shelter unsafe, better shelter) and records `lastReplanReason`. Routes are sequences of REAL edges; `coords` is the concatenated edge geometry (oriented). Default origins: auto-picked high-exposure population clusters + operator-set origin.
* **Population** — `fields.populationDensity` (static) → exposure per cell = density × exposureFraction(hazard level); `summary.affectedPopulation` = people in cells ≥ affect threshold; `exposedPopulation` ≥ low threshold; vulnerable zones = density top quartile ∩ (low elevation ∪ hazard) (ESTIMATED).

---------------------------------------------------------------------------------------------------
## 12. Rendering, layers, picking, camera, UI contracts

### 12.1 Layer interface (`src/render/TwinLayer.js`, FOUNDATION; every layer extends it)
```js
class TwinLayer {
  constructor(ctx, { id, label, group, classification, defaultVisible, order, requires:[datasetIds], legend:[{color,label}] })
  visible; loaded; loading
  async load(onProgress)     // build primitives/entities; idempotent; may be progressive (call onProgress(pct,label))
  show(); hide(); setVisible(v)   // must NOT rebuild geometry; toggles primitive.show / datasources
  onState(state, changed)    // dynamic updates; called only while visible+loaded, and once (with ALL flags) when made visible
  onTime?(tSec)              // cheap per-tick animation hints (optional)
  pick?(ref) / describePick?(ref)  // optional
  dispose()
}
```
`LayerManager` (`ctx.layers`): `register(layer)`, `get(id)`, `list()`, `setVisible(id,v)`, `toggle(id)`, `loadAll({concurrency})`, `dispatchState(state,changed)`, group metadata, persists visibility in `localStorage` (try/catch), emits `layer:visibility`. Layers must tolerate being asked to show before their data finished loading (queue).

### 12.2 Picking and selection
Every pickable Cesium primitive/entity `id` MUST be a `PickRef`: `{ layer:'buildings', kind:'building', id:'w123' , index?:number, extra?:{} }`.
RENDER-CORE `SelectionController`: `select(ref,{fly=true,source})`, `clear()`, `current`, hover highlight, emits `selection:changed`. Highlight = smooth outline/glow entity or per-instance colour tween; selecting flies the camera (`ctx.camera.flyToRef(ref)`).
UI-INSPECT `buildInspectorModel(ctx, ref) → InspectorModel` (headless, `src/inspect/`):
```js
InspectorModel = { kind, title, subtitle, badges:[{text,tone:'ok'|'warn'|'danger'|'info'|'muted'}],
  headline:[{label,value}],                                  // TYPE, LOCATION, STATUS, RISK, CAPACITY, EXPOSURE strip (right-panel header)
  sections:[{ title, rows:[{ label, value, unit?, classification:'REAL'|'ESTIMATED'|'SIMULATED'|'CONFIGURED', tone?, hint? }] }],
  actions:[{ id, label, run(ctx) }],                         // fly-to, set evac origin, block/unblock road, mark shelter unsafe…
  focus:{lon,lat,range?,heading?,pitch?}|null }
```
Required field sets are exactly those in REQUIREMENTS §4 (building), §24 (road/hospital/shelter/zone) and §8–9. “Nearest Road / Shelter / Hospital” come from `ctx.index` and show distance.

### 12.3 Camera (`ctx.camera`, RENDER-CORE)
`flyToPreset(name)` with presets `CITY OVERVIEW, COASTAL VIEW, DOWNTOWN VIEW, HOSPITAL NETWORK, FLOOD ZONE, EVACUATION VIEW, DISASTER OVERVIEW`
(dynamic ones derive their targets from `state.zones/evacuation/scenario.anchors`), `flyToLonLat(lon,lat,{range,heading,pitch,duration})`, `flyToRef(ref)`, `flyToZone(zone)`, `flyToBounds(bbox)`, `orbit(on)`, `home()`, `stop()`. Smooth easing, never below terrain.

### 12.4 Basemaps (RENDER-CORE)
`Tactical Dark` (Esri World_Dark_Gray_Base, z≤16, default), `Satellite` (Esri World_Imagery, dimmed via imagery layer brightness/saturation for the command-centre look), `Streets` (OSM standard, attribution), `Vector only` (no tiles; dark globe base colour). Credits shown in the UI footer.
Terrain: `CustomHeightmapTerrainProvider` backed by `ElevationModel` (exaggeration `ctx.config.exaggeration`, default 2.0, clearly labelled “visual only”); outside the DEM domain flat. “Terrain” layer toggle = hypsometric/flood-prone relief overlay (RENDER-BASE `terrainRelief`), the terrain surface itself is always the DEM.

### 12.5 UI shell (`src/ui/shell`, UI-SHELL) — slots
`mountShell(ctx) → { root, viewportEl, slots:{ topbar, layers, scenario, camera, inspector, timeline, legend, toasts, loader, footer } }`.
Layout: TOP bar (title, system status, active scenario, risk level chip, affected area, clock) · LEFT 300 px (DIGITAL TWIN LAYERS grouped list + risk-mode selector + basemap + data-provenance button) · CENTRE Cesium viewport with overlay corners (legend, compass/camera bar) · RIGHT 340 px (SELECTED OBJECT inspector; empty state shows scenario summary) · BOTTOM timeline bar (play/pause/restart/speed/scrub with milestone ticks). Dark EOC styling (Rajdhani headings, IBM Plex Sans/Mono), responsive down to 1280×720. UI-OPS fills `scenario`, `camera`, `timeline`; UI-INSPECT fills `inspector`. Header shows live values from `state.summary`.
Every number the UI shows from the twin carries a classification chip (R/E/S/C tooltip legend) — “REAL LOCATION DATA” vs “SIMULATED DISASTER STATE” sections in shelter/hospital/building panels.

### 12.6 Cinematic init (RENDER-CORE `IntroSequence`, INTEGRATOR wires)
Orbital start (~20 000 km) → fly to Puducherry (≤ 4 s) → coastline reveal (low oblique along the coast) → urban region reveal → terrain/roads/buildings/infrastructure staged in while the camera settles → `CITY OVERVIEW` command view. Total ≤ ~12 s, skippable (click/Esc), `?nointro` skips. Must not block loading: data loads progressively in parallel.

---------------------------------------------------------------------------------------------------
## 13. API contract (`window.DigitalTwin`, `src/api/`, ENGINE) — details in `docs/API.md`

RECEIVE (all validate input, return `{ok, applied, errors[]}`, emit `api:received`, mark state classification `EXTERNAL`):
`receiveDisasterState({type, params, tSec?, fields?})`, `receiveRiskZones(zones[])`, `receiveRoadStatus(updates[{roadId,status,cause?,traffic?}])`,
`receiveTraffic(updates[{roadId,level}])`, `receiveBuildingDamage(updates[{buildingId,damage}])`, `receiveHospitalStatus(updates[{hospitalId,emergencyStatus?,availableBeds?,accessibility?,…}])`,
`receiveShelterStatus(updates[{shelterId,occupancy?,status?}])`, `receivePopulationImpact({affected, exposed, byZone?})`, `receiveEvacuationRoute({id,originId?,origin,shelterId,path:[[lon,lat]…] | edgeIds:[…]})`, `clearOverrides(kind?)`.
Convenience control: `loadScenario(type, params)`, `play()`, `pause()`, `restart()`, `seek(tSec)`, `setSpeed(x)`, `setLayerVisible(id,bool)`, `flyTo(spec)`, `selectObject(ref)`.
RETURN: `getMapState()` (compact JSON: time, scenario, summary, counts, layer visibility, camera), `getSelectedObject()`, `getCurrentRisk()` ({level,score,byMode}), `getAffectedArea()` ({km2, zones[]}), `getAffectedPopulation()`, `getAvailableShelters({minAvailable,maxRisk})`, `getAvailableHospitals({minBeds,accessibility})`,
`getRoadStatus({bbox|roadIds|status})`, `getRoute(id)`, `getDatasets()` (provenance catalog with classification), `on(event,cb)`, `version`.
Transports: direct `window.DigitalTwin`, `window.postMessage` bridge (`{source:'swarm', id, method, params}` ↔ `{source:'digital-twin', id, result|error}`), optional WebSocket client bridge (`?bridge=ws://host:port`, JSON-RPC-like). All messages JSON-serialisable. A machine-readable schema lives in `docs/API.md` + `src/api/schema.js`.

---------------------------------------------------------------------------------------------------
## 14. Performance budgets (hard requirements)

* Cold start to interactive command-centre ≤ ~15 s on a mid laptop (SwiftShader/software GL in the dev browser may be 3–5× slower; judge by relative cost, avoid obviously quadratic work).
* Buildings: ≤ 60 000 footprints rendered via **chunked, asynchronous `Cesium.Primitive` batches** (one batch per 0.01° chunk, per-instance colour attributes for state recolouring, `compressVertices`, `releaseGeometryInstances`), progressive load nearest-to-camera first, chunk visibility culled by distance/frustum; NOT one Entity per building.
* Roads: batched `GroundPolylinePrimitive` (or equivalent) with per-instance colour, major roads first; ≤ ~40 k segments; no per-frame work.
* Entities only for small sets (hospitals ≤ ~70, shelters ≤ ~150, facilities ≤ ~100, route polylines, anchors). 
* Dynamic fields render through canvas overlays on the canonical grid rectangle (≤ 4 updates/s each, shared canvas pool, `ImageData` writes with typed arrays); no per-cell Entities.
* Scenario `evaluate` < 12 ms, engine total update < 40 ms at 676 k cells; heavy precompute yields to the UI (`await yieldFrame()` every ~12 ms) and reports progress.
* Memory: avoid retaining GeoJSON after conversion to typed arrays/primitives where not needed; total JS heap target < 1.2 GB.
* Idle throttling: `viewer.targetFrameRate` drops to ~15–20 when nothing animates for >2 s; `?quality=low|medium|high` sets resolutionScale/MSAA/FXAA/chunk radius/road detail.

---------------------------------------------------------------------------------------------------
## 15. Quality bar, tests, reporting

* Every headless module ships vitest tests under `tests/<area>/` that run against the REAL baked data in `public/` (not synthetic toys, though tiny synthetic unit tests are welcome in addition). Tests must assert *meaningful* properties (e.g. tsunami inundated cells are all connected to the sea; evacuation route edges exist in the graph and are contiguous; flood depth is monotonically non-decreasing before rain stops; hospitals sit within 600 m of §4 coordinates).
* Rendering/UI modules: write defensive code against the documented Cesium 1.146 API (check the Cesium source in `node_modules/cesium/Source` or the `.d.ts` rather than guessing); keep side-effect-free factories so the integrator can mount them; every layer must be show/hide-able without rebuilding geometry.
* Code style: ES modules, 2-space indent, JSDoc on exports, small files (<~700 lines), named exports, no globals except documented ones, no `console.log` spam (use a `log` helper with levels).
* Final report format (REQUIRED, ≤ 500 words, plain text): (1) files created, (2) public exports/interfaces actually implemented (exact signatures if they deviate from this doc), (3) verification performed (commands run + results — only claim what you ran), (4) known limitations, (5) INTERFACE REQUESTS for other owners.

---------------------------------------------------------------------------------------------------
## 16. Addenda (binding; added before the engine/render build — these refine sections 2, 6, 10, 12)

### 16.1 ScenarioManager (`src/simulation/ScenarioManager.js` — ENGINE)
```js
class ScenarioManager {
  constructor(ctx)
  list() → [{ type, label, description, paramSchema, defaultParams, presets:[{id,label,description,params}] }]  // from each module's `meta` + public/simulation_config/scenarios/<type>.json (presets)
  async create(type, paramsOrPresetId) → Scenario          // lazy dynamic import('./<type>.js'); merges defaults; validates against paramSchema
  async ensureBaselines(onProgress)                         // fills fields.floodSusceptibility/tsunamiSusceptibility/landslideSusceptibility once (cached in ctx.cache)
  current                                                   // Scenario | null
}
```
### 16.2 TwinEngine (`src/state/TwinEngine.js` — ENGINE)
```js
class TwinEngine {
  constructor(ctx);  state;  ops;  scenarios /* ScenarioManager */
  async init(onProgress)                                    // ImpactModel.init, baselines, seeds (hospital/shelter/facility states), population fields, first update at STANDBY
  async loadScenario(typeOrScenario, paramsOrPreset, onProgress) → Scenario   // precompute; clock.setDuration(durationSec,timeScale); reset overrides; update(0); emits scenario:loaded
  clearScenario()                                           // emits scenario:cleared; state returns to STANDBY baseline
  update(tSec, {force=false}={}) → ChangedFlags             // pipeline: scenario.evaluate → ImpactModel.apply → TrafficModel.update → RiskModel.update → ZoneModel.update (throttled) → EvacuationPlanner (debounced, reason-tracked) → summary; emits 'state:updated'
  connectClock()                                            // subscribes to ctx.clock 'time:changed'; ≥100 ms real-time throttle while playing, immediate on seek/restart
  ops = { setEvacuationOrigin(lon,lat,label?) → id, removeEvacuationOrigin(id), clearEvacuationOrigins(), toggleRoadBlock(roadId,force?), setShelterStatus(id,status), setHospitalStatus(id,patch), replanNow(reason?) }
  applyExternal(kind, payload) → {ok, applied, errors}      // used by DigitalTwinAPI
}
```
UI calls these methods directly; the `ops:*` bus events from section 8 are bridged to them for loose coupling.
Scenario `meta.presets` shape: `[{id,label,description,params}]` — every SIM module exports at least two presets (a moderate and a severe one).
`TwinEngine.update` must be cheap enough to run at ~10 Hz while playing (see section 14) and must only mark DirtyLists for items whose value actually changed.

### 16.3 Shared canvas overlay (`src/render/overlays/CanvasOverlay.js` — RENDER-BASE; reused by RENDER-HAZARD)
```js
class CanvasOverlay {
  constructor(ctx, { id, alpha=1, maxFps=4, order=0, heightOffset=0, smooth=true })
  attach(rectangle = ctx.grid.rectangle())      // creates the draped Cesium primitive (GroundPrimitive + RectangleGeometry + Image material, translucent)
  draw(fn)            // fn(pixels:Uint32Array /*ABGR little-endian*/, cols, rows) writes one pixel per grid cell (row 0 = north); throttled to maxFps; double-buffered, no flicker
  drawField(field, ramp /*(v)→packed ABGR*/, {min,max})   // convenience
  setVisible(v); setAlpha(a); dispose()
  static packABGR(r,g,b,a) ; static rampFromStops(stops, steps=256) → Uint32Array lookup
}
```
One canvas texel == one grid cell (north-up, matches `ctx.grid.rectangle()`), bilinear magnification. Must remain correct when the terrain is exaggerated (it is draped).

### 16.4 Ownership clarifications
* The `traffic` layer (`src/render/layers/traffic.js`) belongs to RENDER-BASE: it is a colour MODE applied to the roads primitives (roads layer owns the primitives; traffic layer toggles the mode). Road colour precedence: BLOCKED/RESTRICTED hazard status > traffic colours (when traffic layer visible) > class colours.
* `src/render/overlays/CanvasOverlay.js` → RENDER-BASE; every other file in `src/render/overlays/` and the hazard layers → RENDER-HAZARD.
* Dev harness pages for visual self-testing live at `dev/<role>.html` + `dev/<role>.js` (served by the running dev server at `http://localhost:5173/dev/<role>.html`); each role owns only its own. They are never imported by `src/`.
* Browser testing: you may use the built-in browser tools (mcp__Claude_Browser__*). Other engineers do the same at the same time, so ALWAYS open your own tab (`tabs_create`), pass its `tabId` to every call, never navigate/close tabs you did not create, and close yours when done. If tab driving is flaky, fall back to code-level verification and say so honestly in your report.

### 16.5 Visual language (for all render/UI roles)
Command-centre aesthetic: near-black blue background, thin cyan/teal linework, restrained neon accents only for state (risk ramp, route cyan→white glow, alert red). Glow/bloom sparingly. Buildings: cool slate-blue family with ±8 % deterministic per-building brightness variation (hash of id), lit by the scene light, NOT flat white boxes. Roads: dim slate by class; hazard status in amber/red; traffic ramp green→yellow→orange→red. Labels: Rajdhani for headings, IBM Plex Sans/Mono for data. Every classification chip: REAL (sky blue), ESTIMATED (amber), SIMULATED (pink), CONFIGURED (grey).

---------------------------------------------------------------------------------------------------
## 17. VISUAL DISASTER DEVELOPMENT (CRITICAL FEATURE) — binding; AMENDS sections 8, 9, 10, 12

Read `docs/REQUIREMENTS_VISUAL_DEVELOPMENT.md` (verbatim owner addendum). Product promise: the operator WATCHES each disaster
develop — formation → propagation → rising severity → impact on roads/buildings/people/hospitals → risk-zone changes → emergency response →
evacuation recommendation — as a progressive, scrubbable animation in the 3D city, with a live monitor, a cause→effect chain and a
legend. At any t the screen must answer: where is the disaster, what is affected, which roads are blocked, who is exposed, which
facilities are available, how is it changing.

### 17.1 Principles
* **Progressive, never instant.** Every hazard field is exactly 0 during the NORMAL lead-in (`t < scenario.normalUntilSec`), then grows with physical onset. Damage, road status, flooding etc. develop gradually (per-object onset delays are deterministic hashes, never random).
* **Every animated element is DRIVEN by a named state quantity.** Each effect module header must contain a `DRIVES` table (visual → driver field/geometry key). No decorative cubes/lines/particles/circles. Weather/wave/debris/wind effects are tied to real fields or geometry (rain ← `fields.rainRate`; clouds ← `fields.cloudCover`; wind particles ← wind vectors; debris ← D8 slope paths + `landslideDepth`; shaking ← `quakePGA/quakeMMI`; waves ← `waveHeight` / travel-time field). Reviewers reject effects without a driver.
* **Cause → effect is explicit** in data (`state.chain`) and UI (chain panel), not only implied.
* All values are SIMULATED/demo and labelled so ("SIMULATED — demo values, not measurements"). Evacuation advice is produced by a deterministic RULE ENGINE (labelled "rule-based advisory — AI Swarm integration pending"); no AI is implemented here and no real notifications are sent.
* Playback target: about 90–120 s at 1× per scenario (user speeds 0.25×…16× incl. 0.5×/1×/2×). **Overrides section 8 durations:** flood 43 200 s @480×, earthquake 600 s @5×, cyclone 129 600 s @1200×, landslide 21 600 s @240×, tsunami 7 200 s @70× (duration seconds @ timeScale = sim-seconds per real second at 1×).

### 17.2 Macro phases (all scenarios) — `scenario.phases`
Exactly five contiguous entries covering `[0, durationSec]`: ids/labels `formation 'Formation'`, `escalation 'Escalation'`, `impact 'Impact'`, `critical 'Critical'`, `evacuation 'Evacuation'`, each `{id,label,startSec,endSec,description}`. Plus `scenario.normalUntilSec` (end of the NORMAL city lead-in, at least 4 % of duration, inside `formation`). Default fractions (tune per physics): formation 0–20 %, escalation 20–45 %, impact 45–70 %, critical 70–85 %, evacuation 85–100 %.
`state.stage = { tSec, phaseId, phaseIndex(0..4), phaseProgress(0..1), label, isNormal:boolean, chainIndex }` (ENGINE).

### 17.3 Micro-steps: the cause→effect chain — `scenario.chain` (template) → `state.chain` (live)
Template node: `{ id, label, group:'cause'|'process'|'impact'|'response', trigger:{type:'time', atSec} | {type:'metric', key, op:'>'|'>='|'<'|'==', value}, causes:[ids], detail }`.
Trigger metric keys resolve against the flat dictionary `state.metrics` = `scenario.metrics(tSec)` ∪ ENGINE-provided keys: `summary.affectedAreaKm2, summary.exposedPopulation, summary.affectedPopulation, summary.buildingsExposed, summary.buildingsDamagedTotal, summary.roadsBlocked, summary.roadsRestricted, summary.roadsFlooded, summary.hospitalsAffected, summary.sheltersUnsafe, summary.riskScore, traffic.congestedShare (share of road length HIGH/BLOCKED), evac.routes, evac.sheltersRecommended, response.alertAvailable`.
ENGINE precomputes each metric node's FIRST-TRIGGER time at `loadScenario` by running the pipeline on a coarse time grid (about 48–96 samples, reporting `scenario:progress`), so `state.chain` is a pure function of `tSec`: `{ nodes:[{id,label,group,detail,status:'pending'|'active'|'done', triggerSec|null, value?, unit?}], activeIndex, links:[[fromId,toId]…] }` — a node is `done` when `tSec >= triggerSec`, `active` while it is the latest done node. The same precompute yields `state.timeline = { samples:[{tSec, affectedAreaKm2, affectedPopulation, roadsBlocked, buildingsDamaged, riskScore, primary}], events:[{tSec,nodeId,label}] }` for timeline sparklines/event ticks.
**Exact chains (id 'Label', in order; each scenario supplies its own list):**
* flood: `normal-city 'Normal city'`, `cloud-formation 'Cloud formation'`, `rain-starts 'Rain starts'`, `heavy-rain 'Heavy rain'`, `water-level-rises 'Water level rises'`, `low-areas-flood 'Low-lying areas flood'`, `water-spreads 'Water spreads through city'`, `roads-flooded 'Roads flooded'`, `roads-blocked 'Roads blocked'`, `buildings-affected 'Buildings affected'`, `population-risk 'Population risk rises'`, `traffic-congestion 'Traffic congestion'`, `hospital-risk 'Hospital risk'`, `shelter-recommendation 'Shelter recommended'`, `evacuation-route 'Safe evacuation route'`, `emergency-alert 'Emergency alert available'`.
* earthquake: `normal-city`, `seismic-activity 'Seismic activity (foreshocks)'`, `epicentre 'Earthquake epicentre'`, `seismic-waves 'Seismic waves'`, `ground-shaking 'Ground shaking'`, `building-damage 'Building damage'`, `road-damage 'Road damage / blocked'`, `danger-zones 'Danger zones'`, `hospital-impact 'Hospital impact'`, `population-impact 'Population impact'`, `evacuation 'Evacuation'`.
* cyclone: `normal-weather 'Normal weather'`, `cloud-formation`, `low-pressure 'Low-pressure system'`, `storm-formation 'Storm formation'`, `rotation 'Rotation'`, `intensification 'Cyclone intensification'`, `predicted-path 'Predicted path'`, `strong-winds 'Strong winds'`, `heavy-rain`, `coastal-flooding 'Coastal flooding'`, `infrastructure-impact 'Infrastructure impact'`, `evacuation`.
* landslide: `normal-slope 'Normal slope'`, `ground-saturation 'Ground saturation / rain'`, `soil-instability 'Soil instability'`, `cracks-appear 'Cracks appear'`, `ground-movement 'Ground movement'`, `debris-starts 'Debris starts moving'`, `landslide-occurs 'Landslide occurs'`, `debris-downslope 'Debris moves down the slope'`, `road-blocked 'Road blocked'`, `buildings-at-risk 'Buildings at risk'`, `population-at-risk 'Population at risk'`, `evacuation`.
* tsunami: `normal-ocean 'Normal ocean'`, `tsunami-warning 'Tsunami warning'`, `underwater-disturbance 'Underwater disturbance'`, `wave-formation 'Wave formation'`, `wave-amplification 'Wave amplification'`, `waves-approach 'Waves approach coast'`, `water-enters-coast 'Water enters coastal area'`, `coastal-inundation 'Coastal inundation'`, `roads-flood 'Roads flood'`, `buildings-at-risk`, `population-evacuation 'Population evacuation'`.

### 17.4 Scenario contract additions (amends 10) — every Scenario ALSO provides
```js
phases, normalUntilSec, chain /*template 17.3*/,
metrics(tSec) → flat {key:number}          // keys below (+ any extra); numbers only; pure
evaluateRegional(tSec, regional)            // OPTIONAL: fills state.regional.* on the REGIONAL grid (17.5) — cyclone, tsunami, flood/landslide cloud cover
primaryGauge(tSec) → { key, label, unit, value, min, max, bands:[{upTo,label,color}] } // e.g. flood WATER LEVEL
```
Required `metrics` keys — flood: `cloudCover(0..1), rainRateMmHr, rainTotalMm, waterLevelM (= peak flood depth in m), riverStageM, floodedAreaKm2`; earthquake: `foreshockCount, magnitude, pRadiusKm, sRadiusKm, shakingIntensity01, maxMMI, maxPGAg`; cyclone: `cloudCover, pressureHpa, vmaxMs, categoryIndex (0 none,1 depression,2 deep depression,3 CS,4 SCS,5 VSCS,6 ESCS,7 SuCS), rotationDeg, distanceToLandfallKm, maxWindDomainMs, rainRateMmHr, surgeM, forecastShown (0/1)`; landslide: `rainRateMmHr, rainTotalMm, soilSaturation (0..1), instabilityIndex (0..1; 1 = factor of safety <= 1), crackCount, crackLengthM, maxDisplacementM, debrisVolumeM3, debrisFrontKm`; tsunami: `warningIssued (0/1), sourceDisturbance (0..1), waveAmplitudeOffshoreM, waveAmplitudeAtShoreM, arrivalEtaMin (to first shoreline arrival, 0 after), inundationAreaKm2, maxInlandKm`.
Weather build-up and precursors are part of the SCENARIO (not the renderer): flood/cyclone/landslide produce `cloudCover` rising BEFORE rain starts; earthquake produces a foreshock sequence in `geometry(t).foreshocks`; tsunami produces `warningIssued` then `sourceDisturbance`.

### 17.5 State amendments (amends 9)
`fields` additionally: `cloudCover (0..1, sim grid)`, `soilSaturation (0..1)`, `instability (0..1)`, `groundDisplacement (m)`, `waveHeight (m, signed sea-surface anomaly over sea cells, sim grid)`.
`state.regional = { grid /*Grid for config/region.json regional at grid.regionalCellDeg*/, cloudCover, windSpeed, rainRate, waveHeight, pressure (hPa, baseline 1010) }` (Float32Arrays on the REGIONAL grid; allocated by `createTwinState`; `ctx.regionalGrid`; `ctx.elevation.regional` = coarse REAL elevation/bathymetry sampler on the same grid — dataset `regionalDem`, built from AWS Terrarium tiles at a coarser zoom).
New slots: `state.stage`, `state.chain`, `state.metrics`, `state.timeline` (17.3), `state.monitor`, `state.response`.
```js
state.monitor  = { title:'FLOOD MONITOR', classificationNote:'SIMULATED — demo values, not measurements', gauge:{label,unit,value,min,max,bands:[{upTo,label,color}]}, rows:[{id,label,value,unit,level:RiskLevel|null,trend:-1|0|1,classification:'SIMULATED'}] }
state.response = { evacuationStatus:'NONE'|'ADVISORY'|'ACTIVE'|'COMPLETE',
                   recommendations:[{id,tSec,level:'INFO'|'WATCH'|'WARNING'|'CRITICAL',title,detail,targets:{zoneId?,shelterId?,routeId?,hospitalId?,roadIds?},classification:'SIMULATED',source:'rule-engine (AI Swarm integration pending)'}],
                   alert:{ available:boolean, issued:boolean, issuedAtSec:number|null, level:'WATCH'|'WARNING'|'CRITICAL'|null, title, message, channels:['in-app'] } }
```
Monitor rows per scenario (ENGINE, from metrics + summary). FLOOD MONITOR — Water Level (m), Flooded Area (km²), Roads Blocked, Buildings Affected, Population Risk, Hospital Risk (RiskLevel name), Evacuation (NONE/ADVISORY/ACTIVE/COMPLETE), plus Rain Rate and Traffic Congestion. EARTHQUAKE MONITOR — Magnitude, Max Intensity (MMI), S-wave radius, Buildings Damaged (by state), Roads Blocked, Hospitals Impacted, Population Risk, Evacuation. CYCLONE MONITOR — Category, Max Wind, Central Pressure, Distance to Landfall, Rain Rate, Storm Surge, Coastal Flooding area, Population Risk, Evacuation. LANDSLIDE MONITOR — Soil Saturation %, Instability Index, Cracks, Max Displacement, Debris Volume, Roads Blocked, Buildings at Risk, Population Risk, Evacuation. TSUNAMI MONITOR — Wave Amplitude (offshore/at shore), Arrival ETA, Inundation Area / Max Inland Distance, Roads Flooded, Buildings at Risk, Population Evacuating, Evacuation.
Display names for `DamageState` (enums.js `DAMAGE_LABELS`): `NONE→'NORMAL', MINOR→'WARNING', MODERATE→'DAMAGED', SEVERE→'SEVERELY DAMAGED', COLLAPSED→'COLLAPSED'`.
**Response rules (ENGINE `ResponseModel`, deterministic, documented thresholds):** e.g. flood — WATCH when rainRate passes a threshold, WARNING when the first road is RESTRICTED, CRITICAL and `alert.available=true` when population at risk or hospital risk passes documented limits; recommendation items name the shelter/route/zone chosen by the evacuation planner (`targets`); `evacuationStatus` goes ADVISORY → ACTIVE → COMPLETE; `ops.issueAlert()` sets `alert.issued` (emits bus `alert:issued` and an API event) — IN-APP ONLY, there is no real notification system in this module.

### 17.6 Colour language (amends 7; `src/config/palette.js` additions — FOUNDATION)
Flood depth/risk ramp exactly as specified by the owner: BLUE (low, `#38bdf8`) below 0.30 m, YELLOW (moderate, `#facc15`) 0.30–0.60 m, ORANGE (high, `#fb923c`) 0.60–1.20 m, RED (severe, `#ef4444`) from 1.20 m (smooth interpolation between band centres; discrete bands for legend/gauge). Generic risk ramp stays LOW green → MODERATE yellow → HIGH orange → SEVERE red → CRITICAL magenta. Map symbols (used by legend AND layers): affected `#fb923c`, blocked road `#ef4444`, hospital `#2dd4bf`, shelter `#4ade80`, safe route `#22d3ee` (white-hot glow core), alert `#f43f5e`.
**Legend (always visible while a scenario is active — UI-MONITOR `ScenarioLegend`):** LOW RISK, MODERATE RISK, HIGH RISK, SEVERE RISK, CRITICAL RISK, AFFECTED, BLOCKED ROAD, HOSPITAL, SHELTER, SAFE ROUTE (+ scenario-specific swatches such as flood depth bands and wind radii). Swatches read from the palette so they match the 3D scene exactly.

### 17.7 Visual effects catalogue (render roles; every row needs its DRIVES entry; budgets are per effect)
| Phenomenon | Visual | DRIVER | Budget / notes |
|---|---|---|---|
| clouds (flood, cyclone, landslide) | cloud sheet / `CloudCollection` puffs gathering over the city (local) and a regional cloud/spiral overlay (cyclone) | `fields.cloudCover`, `state.regional.cloudCover` | ≤ ~250 cloud sprites; hidden when the camera is above the cloud deck or `fx=low` |
| rain | macro: animated radar-style rain-rate overlay; micro: screen-space rain-streak post-process only when the camera is low and over raining cells | `fields.rainRate` (+ wind direction for slant) | one post-process stage; intensity ∝ rainRate at camera target |
| rising water | flood-depth raster with BLUE→YELLOW→ORANGE→RED bands, animated water-surface shimmer at the advancing edge, depth gauge | `fields.floodDepth` (+ `surgeDepth`) | CanvasOverlay ≤ 4 fps |
| tsunami waves | multiple moving wave-front bands/crest lines across the REGIONAL ocean then the near-shore sea, foam at the shoreline, amplification (colour ↑ as depth ↓), inland water front | `state.regional.waveHeight`, `fields.waveHeight`, `tsunamiDepth`, `geometry.wavefronts` | no static circles; crest lines advect toward the coast |
| underwater disturbance | seafloor uplift/subsidence pulse at the source before the waves form | `geometry.source`, `metrics.sourceDisturbance` | marker + radial deformation raster |
| seismic waves | P (thin, fast) and S (thick) ground rings expanding from the epicentre; foreshock micro-pulses; intensity bands | `geometry.pRadiusM/sRadiusM`, `geometry.foreshocks`, `quakeMMI` | rings follow terrain (draped) |
| ground shaking | deterministic camera shake + per-chunk building jitter ∝ local PGA/MMI; damage colours progress NORMAL→WARNING→DAMAGED→SEVERELY DAMAGED | `fields.quakePGA`, `state.buildings.damage` | jitter ≤ ~0.5 m, visible chunks only |
| cyclone | rotating spiral cloud canvas (counter-clockwise, rotation ∝ `metrics.rotationDeg`), clear eye, wind-radius rings 34/50/64 kt, forecast track + cone (forecast-style zones), wind streamlines/particles along wind vectors, rain bands | `geometry.eye/past/forecast/cone/windRadiiKm`, `state.regional.windSpeed/rainRate/cloudCover` | ≤ 3000 wind particles; spiral is one rotated overlay |
| landslide | rain on slope, wet/saturated terrain tint, instability hot-spots, crack polylines appearing along the scarp, ground-creep displacement, debris particles/lumps advected along D8 downslope paths, debris accumulation depth, blocked road | `fields.soilSaturation/instability/groundDisplacement/landslideDepth`, `geometry.cracks/runoutPaths/seeds` | ≤ ~1500 debris particles on terrain-following paths; NO random floating cubes; label it a 'visual simulation following slope direction' |
| risk/impact | zone polygons with level colours, blocked-road markers, hospital/shelter alert icons, safe route with flowing glow, emergency markers | `state.zones/roads/hospitals/shelters/evacuation` | entities only for small sets |
Effect ownership (W3 role list): FX-WEATHER (clouds, rain, cyclone visuals), FX-WATER (flood, tsunami, ocean), FX-EARTH (earthquake, landslide, shake), FX-RESPONSE (zones, routes, markers, anchors), FX-ANALYTICS (risk heat-map, population). Effect code lives in `src/render/fx/**` and `src/render/layers/` hazard layers.

### 17.8 UI additions (amends 12.5)
Shell slots additionally: `monitor` (viewport overlay, top-right), `chain` (viewport overlay, left, collapsible vertical flow), `response` (viewport overlay, bottom-right: recommendations + ISSUE ALERT), `gauge` (viewport overlay, left-centre: WATER LEVEL / primary gauge), `phases` (inside the timeline bar), `legend` (bottom-left; scenario legend above the layer legend).
* UI-OPS timeline shows the five phases as a stepper with the live phase highlighted, PLAY / PAUSE / RESET, speed 0.5× 1× 2× (+ 0.25× 4× 8× 16×), a scrub bar with event ticks from `state.timeline.events` and a sparkline of `timeline.samples` (affected population / risk).
* UI-MONITOR (`src/ui/monitor/**`): `MonitorPanel` (state.monitor rows, trend arrows, classification note), `CauseEffectChain` (state.chain: nodes light as they trigger, current node pulses, links drawn), `ResponsePanel` (recommendations, evacuation status, ISSUE EMERGENCY ALERT button → `ctx.twin.ops.issueAlert()`, banner when issued), `PrimaryGauge` (flood WATER LEVEL thermometer with the owner's ticks 0.2/0.5/1.0/1.5/2.0 m and BLUE/YELLOW/ORANGE/RED bands; other scenarios: shaking MMI, wind speed/category, soil saturation + instability, wave amplitude), `ScenarioLegend` (17.6).

### 17.9 Verification obligations (apply to every scenario QA)
At 8+ evenly spaced times the metrics/fields/state must show: all-zero hazard during the NORMAL lead-in; monotone-or-physically-explained growth (no jump above ~25 % of final affected area between adjacent samples except wave arrival); chain node trigger times strictly follow the order of 17.3 (allowing equal times for simultaneous nodes); phases contiguous; `evaluate` pure (same t → same arrays); and every effect in 17.7 has a non-trivial driver value at the times its chain node is active.

---------------------------------------------------------------------------------------------------
## 18. FINAL PRODUCT (demo deadline) — binding; SUPERSEDES sections 0, 7, 12.4, 12.5, 12.6, 17.6, 17.8 where they conflict

Authoritative text: `docs/REQUIREMENTS_FINAL_PRODUCT.md` (latest owner message). Priority order: (1) a WORKING, COLOURFUL, REAL 3D Puducherry the moment the command centre opens; (2) disaster simulations that visibly change it; (3) the prototype AI/voice/alert panels; (4) polish. If time is short, never trade (1) away.

### 18.1 What changed
* The AI Swarm, RAG+LLM, voice assistant, emergency alert and phone-alert network ARE in scope — as clearly-labelled **PROTOTYPES** (live on the real twin state, simulation mode, behind provider interfaces so real backends can be attached later). They never pretend to be real services: every panel carries a `PROTOTYPE` / `SIMULATION` badge. Principle P1 (real vs simulated) still applies to every value.
* The default map is COLOURFUL (section 18.2). No grayscale/monochrome provider, no CSS grayscale/sepia/invert filters, no globe hiding, no black fallback. A `grep` for `grayscale|monochrome|filter: *(gr|sep|inv)` in `src/` and `index.html` must find nothing.
* `npm install` then `npm run dev` must work out of the box: all baked data lives in `public/` (committed), no postinstall network step, no env vars required (tokens optional).

### 18.2 Basemap policy (RENDER-CORE) — supersedes 12.4
Default `Satellite + Roads` = Esri World Imagery (`region.json basemaps.satellite`, natural colours; at most a mild brightness/contrast/saturation LIFT, never desaturation) + Esri `Reference/World_Transportation` overlay (roads) + Esri `Reference/World_Boundaries_and_Places` overlay (names), all keyless (verified HTTP 200). Alternatives: `Streets` (Esri World_Street_Map, colourful), `Topographic` (Esri World_Topo_Map), `OpenStreetMap`, `Tactical Dark` (Esri Dark Gray; optional, never default). Fail-safe chain per provider error: Esri imagery → Esri Streets → OSM → bundled Natural Earth II (`/cesium/Assets/Textures/NaturalEarthII`, offline, colourful). The globe base colour is a visible ocean blue (never black) and `scene.skyAtmosphere`/`skyBox` give an atmospheric sky. If `import.meta.env.VITE_CESIUM_ION_TOKEN` is set: Ion Bing aerial (asset 2) + Cesium World Terrain + OSM Buildings 3D Tiles become available as additional higher-quality options. Terrain default = our baked DEM provider (+regional fallback). Every failure is reported through `ctx.services` (18.9) — never silent.

### 18.3 Layout (UI-SHELL, UI-OPS, UI-MONITOR, UI-INSPECT, UI-AI, UI-INTRO) — supersedes 12.5/17.8
* **TOP BAR**: `AI DISASTER COMMAND CENTER` (title) · `PUDUCHERRY DIGITAL TWIN` (sub-title) · `● SYSTEM ONLINE` (live status; DEGRADED when `ctx.services` reports a down service, with the text `SERVICE UNAVAILABLE — USING SIMULATION MODE` available on hover/click) · phase chip · clock.
* **LEFT PANEL `DISASTER CONTROL`**: five big buttons `🌊 FLOOD`, `🌎 EARTHQUAKE`, `🌀 CYCLONE`, `⛰ LANDSLIDE`, `🌊 TSUNAMI` (emoji AND a crisp SVG glyph; selecting one loads and STARTS the scenario immediately at its NORMAL state and plays); severity preset selector (moderate/severe) tucked under them; **SIMULATION CONTROLS** `▶ PLAY`, `⏸ PAUSE`, `↻ RESET`, `0.5×` `1×` `2×`; phase stepper; **TRAFFIC** controls `TRAFFIC` (layer toggle) `LOW` `MEDIUM` `HIGH` (+ `AUTO` returns to model-driven); **EVACUATION** `SHOW EVACUATION ROUTE` / `HIDE EVACUATION ROUTE`; **MAP LAYERS** with exactly these ten working checkboxes in this order: `Buildings, Roads, Hospitals, Shelters, Traffic, Flood Risk, Danger Zones, Damage Zones, Population, Evacuation Route` (layer ids `buildings, roads, hospitals, shelters, traffic, floodRisk, dangerZones, damageZones, population, evacuationRoutes`), then a collapsed `MORE LAYERS` expander listing every other registered layer (terrain, coastline, waterBodies, urbanAreas, landmarks, emergencyFacilities, riskHeatmap, earthquakeRisk, landslideRisk, cyclonePath, tsunamiInundation, osmBuildings3d if enabled), basemap selector, data-provenance button.
* **RIGHT PANEL `CITY INTELLIGENCE`**: `RISK LEVEL` (big chip), `AFFECTED AREA`, `POPULATION AT RISK`, `HOSPITAL STATUS` (7 hospitals mini-list with status dots + beds free), `SHELTER CAPACITY` (10 demo shelters: occupancy bars + totals), `TRAFFIC` (overall level + congested share + blocked roads), `EVACUATION` (status, routes, destination shelter, ETA); below: the active DISASTER MONITOR rows (DISASTER, BUILDINGS AFFECTED, ROADS BLOCKED, WATER LEVEL / category / magnitude …) and the SELECTED OBJECT card. Every number carries a SIMULATED/ESTIMATED/REAL chip; a footer says `SIMULATION DATA — prototype values`.
* **BOTTOM PANEL (dock)**: tab bar `AI SWARM | RAG + LLM | 🎙 VOICE ASSISTANT | ⚠ EMERGENCY ALERT`; collapsed by default to a slim bar; opens to at most ~38 % of the viewport height; the slim timeline/phase bar sits directly above it.
* **MAP OVERLAYS**: camera controls (18.10), WATER LEVEL / primary gauge (left-centre), cause→effect chain (left, collapsible), scenario legend (bottom-left above the dock), alert banner (top-centre), status toasts.
* All panels are semi-transparent glass (rgba ≤ 0.78, light backdrop-blur); at 1366×768 the map is visible across ≥ 55 % of the width with side panels open; `F` = focus mode hides side panels.

### 18.4 Hospitals and shelters (RENDER-FACILITIES, UI-INSPECT)
* **Hospitals layer**: the 7 required hospitals (`curatedKey`) are the featured markers: big billboard icon (white medical cross on a teal disc with ring, ≥ 44 px at city view, `disableDepthTestDistance` so never hidden by terrain/buildings, distance-scaled) + label + status beacon, on the REAL positions; other OSM hospitals appear small, only when zoomed in. Click → map popup AND right-panel card showing exactly: `Hospital Name`, `Emergency Status`, `Capacity`, `Available Beds` (then more detail below).
* **Shelters layer**: the ten demo shelters (18.4b) with a clearly different marker (blue-green shield-over-house icon, square plate) + label; the other ~100 real OSM candidates are secondary (tiny, hidden unless the `Shelters` layer option "show all candidates" is on). Click → popup + card with `Shelter Name`, `Capacity`, `Occupancy`, `Safety Status` (+ detail).
* **18.4b `public/simulation_config/featured_shelters.json`** (DEMO-CONFIG role): `{classification:'CONFIGURED', note, shelters:[{id:'DS-01', displayName:'Auro Shelter', theme, anchor:{shelterId:'S-…'|null, lon, lat}, realBuilding:'<OSM name>', capacity, baselineOccupancy, designation:'DEMO (simulated)'}, …]}` for exactly: Auro Shelter, White Town Safe Hub, Beach Road Relief Hub, Heritage Safe Center, Rainbow Emergency Hub, Green Haven Shelter, Pudhu Safe Point, East Coast Relief Hub, Puducherry Response Hub, Central Emergency Shelter. Each is anchored to a REAL building from `shelters.geojson` (or hospitals/facilities/landmarks footprints) near its thematic place (Auro: Auroville/Kuilapalayam side north; White Town & Heritage: French Quarter near the promenade/canal; Beach Road: Beach Road; Rainbow: Rainbow Nagar area; Green Haven: green/park area e.g. Botanical Garden/Lawspet side; Pudhu: a newer residential extension; East Coast Relief: ECR corridor north of town; Response Hub: government centre/secretariat/collectorate area; Central: central town near Bharathi Park) — chosen from real data, away from the sea/low flood-prone ground where possible (elevation ≥ ~6 m preferred but spread across the city), distinct from each other (≥ 600 m apart). Location REAL (OSM building), name/capacity/occupancy CONFIGURED/SIMULATED (shown as "DEMO SHELTER — simulated designation"). The shelter state/evacuation planner prefer these ten (score bonus) while the other candidates remain usable fallbacks.

### 18.5 Evacuation route visual (RENDER-HAZARD FX-RESPONSE) — supersedes 20's colour
Layer `evacuationRoutes`: bright **lime/green** route (`#a3e635` core with white-hot centre line and wide soft glow), animated flow along the route (moving light pulses/dashes at ~12 m/s visual speed), directional chevron arrows every ~100–150 m, `START` marker (pulsing ring) at the origin and `SHELTER` destination marker (shelter icon + name), route drawn draped on terrain exactly along the REAL road edges, always above buildings in draw order. The `SHOW EVACUATION ROUTE` / `HIDE EVACUATION ROUTE` buttons toggle this layer. **STANDBY demo route**: with no scenario active the layer still shows a SIMULATED demo route from the default origin (ENGINE `DEMO_ORIGIN`: Puducherry town centre / Government Place area, a REAL snapped road node) to the safest demo shelter, labelled `SIMULATED START POINT · route computed offline on the real OSM road network (A*), not a live routing API`. During scenarios routes follow section 11/17 (replans with reasons).

### 18.6 Traffic (NETWORK, ENGINE, RENDER-BASE, UI-OPS)
`ctx.twin.ops.setTrafficMode('AUTO'|'LOW'|'MEDIUM'|'HIGH')` (ENGINE; state `state.traffic.mode`): LOW ⇒ almost all segments LOW (green) with a few MEDIUM on tier ≤ 2; MEDIUM ⇒ clear mix with arterials/corridors MEDIUM (yellow) and some HIGH; HIGH ⇒ arterials, corridors and the town core HIGH (red), side streets MEDIUM; AUTO ⇒ time-of-day baseline + progressive disaster stress with end-state target by disaster (**flood HIGH, earthquake MEDIUM→HIGH, cyclone MEDIUM→HIGH, landslide HIGH, tsunami HIGH**), BLOCKED roads dark red. The `TRAFFIC` button toggles layer `traffic` visibility; `LOW/MEDIUM/HIGH` select the mode AND turn the traffic layer on (and roads on); colours: LOW `#22c55e`, MEDIUM `#facc15`, HIGH `#ef4444`, BLOCKED `#7f1d1d`+hatch. All road geometry is `[[lon,lat],…]` pairs (never flat arrays). Traffic state is per real road segment (state.roads.traffic).

### 18.7 Prototype AI modules (headless in `src/ai/**`, UI in `src/ui/ai/**`; roles AI-SWARM, AI-RAG, AI-VOICE, AI-ALERT, UI-AI) — all `ctx.*` objects installed by the integrator
* **`ctx.swarm`** (`src/ai/swarm/`): `SwarmOrchestrator(ctx)` with nine `Agent`s — Flood, Earthquake, Cyclone, Landslide, Tsunami, Traffic, Hospital, Evacuation, Coordination — each `{id,label,domain,status:'IDLE'|'STANDBY'|'ANALYZING'|'COMPLETE'|'ALERT', progress:0..1, finding:{headline,detail:[…],confidence,basis:[metric keys],classification:'SIMULATED'}, updatedAtSec}`. When a scenario starts: the matching disaster agent + Traffic + Hospital + Evacuation + Coordination go `ANALYZING...` (visible progress), then complete in order with the exact banners `RISK ANALYSIS COMPLETE`, `TRAFFIC ANALYSIS COMPLETE`, `HOSPITAL ANALYSIS COMPLETE`, `EVACUATION ANALYSIS COMPLETE`, `COORDINATION COMPLETE`, then `FINAL RECOMMENDATION` (structured: headline, priority actions, recommended shelter(s) and route, hospital routing, traffic diversion, alert text). Re-analysis cycles on phase changes/chain events (rate-limited) keep recommendations evolving with the disaster. Findings are produced by deterministic analysers from the LIVE TwinState/metrics (real computed numbers, never random). A small network graph shows coordination hand-offs (a message per real data hand-off). Backend seam: `SwarmBackend { async analyze(agentId, snapshot) }`, default `LocalRuleBackend`. Events `swarm:update`, `swarm:recommendation`. Animation pacing follows sim time but each analysis step takes ≥ ~1.2 s wall time so it is watchable.
* **`ctx.rag`** (`src/ai/rag/`): `KnowledgeBase` loads `public/knowledge/*.json` (≥ 40 passages written in ORIGINAL wording: flood, earthquake, cyclone, landslide, tsunami response; evacuation procedure; hospital surge & triage; shelter management; traffic management; public alerting; vulnerable groups; post-disaster) each `{id,title,disasters:[…],tags:[…],text,source:'Prototype corpus — original summary of general public disaster-management guidance themes (e.g. NDMA/IMD/INCOIS style); verify against official documents'}`; `BM25Retriever` (tokeniser, idf, k1/b, disaster/tag boosts) with the `Retriever` interface so a vector DB can replace it; `retrieve(query,{k,disaster})`; `buildQuery(snapshot)`. UI shows the retrieved passages with scores and sources.
* **`ctx.llm`** (`src/ai/llm/`): `LLMProvider { id,label,async *stream(request) }`; `PrototypeLLM` (template/grammar-based generator conditioned on the live snapshot + retrieved passages, streams tokens, headline `PROTOTYPE LLM — no model call`); `HttpLLMProvider` for any OpenAI-compatible `/v1/chat/completions` endpoint from `VITE_LLM_ENDPOINT`, `VITE_LLM_MODEL`, `VITE_LLM_API_KEY` (never hard-coded; errors fall back to PrototypeLLM and report via `ctx.services`); `buildSituationPrompt(snapshot,passages)`; grounded-answer rule: LLM text may only cite passages given and twin numbers given.
* **`ctx.voice`** (`src/ai/voice/`): `VoiceAssistant`: Web Speech `SpeechRecognition`/`webkitSpeechRecognition` when present (lang `en-IN` default, selectable), always-available text input, `speechSynthesis` TTS (toggle, voice choice), transcript log; intent router (keyword/regex scoring) → intents `highFloodRiskAreas`, `safestShelter`, `hospitalCapacity`, `evacuationRoute`, `statusSummary`, `roadsBlocked`, `populationAtRisk`, `whatShouldWeDo`, fallback → RAG+LLM; answers are computed from the LIVE state (named zones/shelters/hospitals, numbers, ETAs) and may trigger map actions (select the shelter, show/fly to the route or the zone). Must answer the four canonical questions: "What areas are at high flood risk?", "Which shelter is safest?", "Which hospital has capacity?", "Which evacuation route should we use?". Labelled PROTOTYPE.
* **`ctx.alerts`** (`src/ai/alerts/`): `AlertNetwork`: composes the alert from live state — DISASTER, RISK, MESSAGE (editable; EN and தமிழ் templates, labelled machine-drafted), SHELTER (recommended), ROUTE (summary: origin → shelter, km, ETA) — and `send()` simulates dispatch over `AlertTransport` (default `LocalSimTransport`): staged progress, `ALERT DISPATCHED`, `CONNECTED PHONES 127 DEVICES` (127 virtual devices in batches with ACKs), badge **PROTOTYPE ALERT NETWORK**; calls `ctx.twin.ops.issueAlert()`; map effect: a broadcast coverage pulse from the affected zone sized by delivered count. Future transports (SMS/CAP/FCM) plug into `AlertTransport`.
* All are reachable from `window.DigitalTwin` (`getSwarmStatus()`, `getRecommendation()`, `askAssistant(q)`, `sendAlert(opts)`, `getAlertStatus()`), and every long-running action has progress events on the bus.

### 18.8 Front page (UI-INTRO) — supersedes 12.6's start
Full-screen cinematic page rendered IMMEDIATELY on load (before Cesium/data finish): dark-blue atmosphere, cyan highlights, scanning lines, radar sweep, drifting particles, a glowing stylised map of the REAL Puducherry drawn on a `<canvas>` from the baked data (coastline, sea edge glow, tier 1–3 roads, hospital pulses, building-density dots as data arrives; progressively "revealed" by the sweep), title `AI DISASTER DIGITAL TWIN`, `PUDUCHERRY`, `SYSTEM INITIALIZING...` with a real loading checklist (imagery, terrain, roads, buildings, infrastructure, AI modules) bound to actual `boot:progress`/`service:status` events, and the button **ENTER COMMAND CENTER** (enabled when core data is ready or after a 20 s timeout in degraded mode). Click → fade out intro → camera flight (RENDER-CORE IntroSequence) → reveal colourful map → reveal 3D buildings → stagger-reveal the UI panels. The Cesium viewer is created hidden behind the intro so loading happens during it. `?nointro` skips; reduced-motion honoured.

### 18.9 Fail-safe services (FOUNDATION addendum `src/core/services.js`, used by everyone)
`ctx.services`: `register(id,{label,critical:false})`, `report(id,'ok'|'degraded'|'down',message)`, `get(id)`, `list()`, `summary()`; emits bus `service:status {id,status,message}`. Service ids: `imagery, terrain, buildings3d, buildingsData, routing, speech, tts, llm, rag, data`. Rules: every external call (tiles, Ion, LLM endpoint, speech APIs, data fetches) is wrapped; on failure the module reports `down/degraded`, activates its fallback and the UI shows `SERVICE UNAVAILABLE — USING SIMULATION MODE` (or the specific fallback text) as a toast + in the top-bar status popover. Global `window.onerror`/`unhandledrejection`/`scene.renderError` handlers log and report, and never blank the app (the render loop is restarted if it stops). The page background and globe base colour are never black.

### 18.10 Camera controls (RENDER-CORE + UI-OPS)
`ScreenSpaceCameraController` mapping, all enabled and never locked: **LEFT drag = rotate/orbit**, **RIGHT drag = zoom**, **MIDDLE drag = pan** (custom ground-following pan handler: the picked ground point stays under the cursor; implement with the ENU frame at the camera target, fall back to `camera.moveRight/moveForward`), **WHEEL = zoom**, **CTRL+LEFT drag = tilt** (and tilt buttons), pinch/touch supported. Visible camera widget: `+` `−` `ROTATE` (toggle slow orbit around the screen-centre ground target) `RESET VIEW` (back to the initial city view) `FOCUS PUDUCHERRY` (fly to 11.9416/79.8083 city view) plus tilt up/down, compass heading reset. No Cesium widgets from the default Viewer toolbar are required; none may duplicate these.

### 18.11 Initial view
After ENTER the camera ends at the section-19 `initialView` (target 79.8165 E / 11.9416 N, range 5.2 km, heading 15°, pitch −40°) — a city-level 3D view where the old town, coast, roads, hospitals and extruded buildings are all visible (section 19 supersedes the range/pitch figures that used to be here). 3D buildings stream in nearest-first (the first chunks must appear within seconds). Buildings use natural, colourful-but-tasteful tones over the satellite imagery (see 18.12), never pure white/black cubes.

### 18.12 Visual defaults tuned for the colourful basemap (supersedes 16.5 where it says dark/slate)
Buildings: warm light-grey/sand/terracotta/white-washed palette family with ±8 % deterministic variation (hash of id) so they read as real structures over imagery; roofs slightly darker; subtle edge shading from scene light. Roads layer (our real vector roads) drawn as thin semi-transparent white/amber casing lines that complement Esri's road overlay (not replacing it). Overlays (zones, flood, heat) are translucent (alpha 0.25–0.55) so imagery shows through. Panels are glass over the map (dark-navy glass is fine).

### 18.13 RESET semantics (ENGINE `ops.resetDisaster()` + FX modules)
Stops the clock, clears the scenario (STANDBY state: no zones, no hazard fields, baseline traffic with mode AUTO, baseline statistics, all FX removed — clouds, rain, waves, cracks, debris, cyclone, shake), restores building/road/hospital/shelter appearance, preserves the 3D map, layers' visibility and the camera position, never reloads the page. `↻ RESET` in the UI calls it. (The timeline `RESET` that rewinds a loaded scenario to t=0 is `clock.restart()`; the `↻ RESET` button in DISASTER CONTROL does `ops.resetDisaster()`. Both exist: RESET DISASTER in the control panel, rewind in the timeline bar.)

### 18.14 Final acceptance (QA obligations)
The 45-step test of `docs/REQUIREMENTS_FINAL_PRODUCT.md` is executed in the browser by the final QA roles, each step recorded pass/fail with a screenshot description, plus: no console errors/warnings of class DeveloperError, no forbidden Cesium API use (the three examples in the requirement), no grayscale filters, camera controls verified by synthetic input events, the app survives simulated failures (imagery URL blocked, Ion failing, speech unsupported) with the specified message.

### 18.15 Colour authority (supersedes the risk ramp in sections 7 and 17.6; `src/config/palette.js` is updated by the FOUNDATION addendum)
Danger zones / risk levels (owner: BLUE low, YELLOW moderate, ORANGE high, RED critical): LOW `#38bdf8` (blue), MODERATE `#facc15` (yellow), HIGH `#fb923c` (orange), SEVERE `#f2542d` (red-orange), CRITICAL `#dc2626` (red); the UI labels the four owner levels LOW / MODERATE / HIGH / CRITICAL and shows SEVERE as the red-orange step between HIGH and CRITICAL. Flood depth bands keep the same four hues (BLUE <0.30 m, YELLOW 0.30–0.60, ORANGE 0.60–1.20, RED ≥1.20). Traffic: LOW `#22c55e`, MEDIUM `#facc15`, HIGH `#ef4444`, BLOCKED `#7f1d1d`. Evacuation route: lime `#a3e635` (white-hot core). Map symbols: hospital `#2dd4bf` (medical cross), shelter `#4ade80`/blue-green shield-house, affected `#fb923c`, blocked road `#ef4444`, alert `#f43f5e`. Zone/flood/heat overlays are translucent (alpha 0.25–0.55) so the real map shows through.

---------------------------------------------------------------------------------------------------
## 19. 3D MAP NAVIGATION SYSTEM — lead-written, browser-verified; binding; REFINES 12.3 and 18.10

Latest owner request (camera interaction add-on). The system already EXISTS and is verified in the browser (numeric tests of every control, synthetic mouse/wheel/touch/keyboard events, limits, input-field safety); its unit tests are `tests/render/navigation-math.test.js`. **Do not rewrite it and do not create a second viewer/globe/camera system.** RENDER-CORE integrates it; UI-OPS mounts its panel; nobody else binds the keys it owns.

* **Files (lead-owned, read-only for everyone else; bug reports go under interfaceRequests):** `src/render/core/navigation/{index.js, NavigationController.js, CameraPanel.js, viewMath.js}`. API: `createNavigation(viewer, {initialView?, focusView?, limits?, groundHeight?(lonDeg,latDeg)})` → `NavigationController` with `zoomIn/zoomOut/tiltUp/tiltDown/panLeft/panRight/panForward/panBack/panBy`, `toggleRotate(force?)`, `resetView()`, `focusPuducherry()`, `resetNorth()`, `flyToView({lon,lat,height?,range,headingDeg,pitchDeg},{duration,onComplete,onCancel})`, `suspendLimits(bool)`, `setLimits(patch)`, `readView()/applyView()/describe()`, `on('view'|'rotate'|'animation:end'|'flight:end', cb)`, `dispose()`; `mountCameraPanel(nav, parentEl, {collapsed?, floating?})` builds the compact CAMERA CONTROLS panel (ROTATE, RESET VIEW, FOCUS PUDUCHERRY, ZOOM IN/OUT, TILT UP/DOWN, PAN LEFT/RIGHT, live compass, hold-to-repeat, collapsible, auto-collapsed under 760 px width).
* **Input mapping (native Cesium controllers, only event types re-mapped; nothing disabled):** LEFT drag = orbit/tilt around the grabbed ground point (horizontal = heading, vertical = tilt); MIDDLE drag (or SHIFT+LEFT) = pan keeping orientation; RIGHT drag and WHEEL = zoom (zoomFactor 3, inertia); ALT+LEFT = free look; SHIFT+wheel = trackpad pan; touch: 1 finger orbit (native), 2 fingers = pan / pinch zoom / twist rotate (`TouchGestures`); default double-click zoom removed so the camera never jumps. Plain left CLICK (no drag) selects objects (RENDER-CORE picking must ignore clicks that moved > 4 px).
* **Limits (never locked):** zoom range 40 m .. 650 km camera height (regional Bay-of-Bengal view, never outer space), pitch −89° .. −4° (never sky/underground), roll 0, camera ≥ 14 m above terrain (collision detection + per-frame guard), soft geographic box (77.6–82.8 E, 9.4–14.4 N). `suspendLimits(true)` is REQUIRED for the cinematic intro and any programmatic flight that starts above 650 km; resume afterwards.
* **Views:** `initialView` (RESET VIEW, also the post-ENTER view) = target 79.8165 E / 11.9416 N, range 5 200 m, heading 15°, pitch −40°; `focusView` (FOCUS PUDUCHERRY) = target 79.8083 E / 11.9416 N, range 4 300 m, heading 0°, pitch −48°. They supersede the range/pitch numbers in 18.11 and `INITIAL_VIEW` in constants (constants.js must carry exactly these values as `INITIAL_VIEW` and `FOCUS_VIEW`).
* **Camera semantics:** TILT UP = look more steeply DOWN (higher perspective); TILT DOWN = lower the viewing angle toward the horizon. ROTATE = continuous orbit at 7°/s around the current target (button stays ON; manual drag/wheel pauses it ~1.5 s then it resumes; clicking ROTATE again, or Esc, stops it). RESET VIEW / FOCUS PUDUCHERRY are smooth `flyToBoundingSphere` flights that touch ONLY the camera (no reload, no scenario/layer reset).
* **Keyboard (owned by the navigation system; ignored while typing in input/textarea/select/contenteditable and when Ctrl/Meta/Alt is held):** `+`/`=` zoom in, `-`/`_` zoom out, `R` reset view, `F` focus Puducherry, `←`/`→` pan left/right, `↑`/`↓` pan forward/back, `Shift+↑`/`Shift+↓` (and PageUp/PageDown) tilt, `Esc` stops rotation. **Reserved: no other module may bind these keys.** Timeline: `Space` play/pause, `[`/`]` speed, `Shift+←`/`Shift+→` seek ±2 %; shell: `H` toggles focus mode (hide panels), `1`–`4` dock tabs when the dock is open, `?` help.
* **Datum note:** the navigation reads terrain height only through `Globe.getHeight` (sanity-filtered) with the optional `groundHeight` callback, so it works with both our DEM terrain and Cesium World Terrain.
* **Test hook for headless/hidden-pane QA:** pointer/touch/keyboard handlers react to synthetic events; drive frames with `viewer.render()` (see rule 7); `window.__nav` is exposed by harnesses and the integrated app (`ctx.nav`).

---------------------------------------------------------------------------------------------------
## 20. EMERGENCY RESPONSE INFRASTRUCTURE + TRAFFIC INTELLIGENCE — binding; SUPERSEDES 7 (traffic enum), 18.3 (layer list), 18.4 (marker colours), 18.6 and 18.15 (colours) where they conflict

Authoritative text: `docs/REQUIREMENTS_EMERGENCY_TRAFFIC.md` (latest owner add-on). It is an ADDITION to the Digital Twin: same single Cesium viewer, same map, nothing removed or replaced, camera system (section 19) untouched.

### 20.1 Layer ids, toggles, pick kinds
New layer ids `fireAgencies`, `rescueCenters`, `responseCenters`. The operator's MAP LAYERS list (`MAIN_LAYER_TOGGLES`, exact order and labels) becomes THIRTEEN: `Buildings, Roads, Hospitals, Fire Agencies, Rescue Centers, Emergency Response Centers, Shelters, Traffic, Flood Risk, Danger Zones, Damage Zones, Population, Evacuation Route` (ids `buildings, roads, hospitals, fireAgencies, rescueCenters, responseCenters, shelters, traffic, floodRisk, dangerZones, damageZones, population, evacuationRoutes`). The former generic `emergencyFacilities` layer is renamed "Other Public Facilities" (police, government, transport…) and lives under MORE LAYERS. New `PickKind`s: `fireAgency`, `rescueCenter`, `responseCenter`, `trafficSegment` (PickRef `{layer, kind, id, index}`). Traffic toggle = the overlay ONLY; the real roads layer and the basemap roads are never hidden by it.

### 20.2 Colour authority (final; supersedes 18.15 where different)
Emergency categories: hospital BLUE `#2f6fed`, fire agency RED `#ef4444`, rescue center GREEN `#22c55e`, response center ORANGE `#f97316`; shelters TEAL `#14b8a6` (distinct house-shield icon); evacuation route LIME `#a3e635`. Traffic: LOW GREEN `#22c55e`, MEDIUM YELLOW `#facc15`, HIGH RED `#ef4444`, CRITICAL ORANGE `#f97316`. Colour is never the only signal: icon shapes differ (hospital = disc + cross; fire = shield + flame; rescue = life-ring; response = hexagon + siren; shelter = house in shield), REAL facilities have a solid ring, PROTOTYPE facilities a dashed ring plus a small "P" badge. The enum `TrafficLevel` becomes `0 LOW, 1 MEDIUM, 2 HIGH, 3 CRITICAL` (the old name BLOCKED for code 3 is retired; a road that is BLOCKED keeps `RoadStatus.BLOCKED` AND shows traffic CRITICAL; blocked roads additionally get a dark-red hatched casing/X markers from the roads layer).

### 20.3 `emergencyData` (data layer, separate from rendering; easy to replace by real APIs)
* `public/simulation_config/emergency_facilities.json` (DEMO-CONFIG role): `{classification:'CONFIGURED', note, fireAgencies:[…], rescueCenters:[…], responseCenters:[…]}`; each item `{id (FA-01.., RC-01.., EC-01..), displayName, category, anchor:{osmId|null, lon, lat, buildingName|null}, verification:'REAL (OSM-tagged)'|'PROTOTYPE FACILITY', verificationNote, footprint|null, elevM, baseline:{vehicles?, personnel, equipment?, responseRadiusKm, connectedTeams?}, classification:{location:'REAL', name:'REAL'|'CONFIGURED', status:'SIMULATED', counts:'SIMULATED'}}`.
* REAL facts found in OSM (survey 2026-10-05, inside regions.sim): fire = `n4316621643` "Pondicherry Fire Department; Villa Labourdonnais" (11.9261, 79.8320), `w1192455106` unnamed fire_station (11.9245, 79.8324, probably the same site — merge), `n6485835443` "Fire Control Room" (11.9519, 79.8001); ambulance stations: none; tagged emergency/disaster objects: `n5361840018` "State emergency operation centre" (11.9482, 79.8126), `n7121356224` "Department of Revenue and Disaster Management" (11.8061, 79.7438); `n12441385817` and `n12466642910` lifeguard posts (11.8811–11.8824, 79.8240–79.8244); 25 police stations; 103 government offices. Only these may be called REAL; everything else the role adds is a **PROTOTYPE FACILITY anchored at a real building** (like the demo shelters): fire agencies = the 2 real sites + prototype fire posts for citywide coverage (clearly labelled, never claimed to be official), rescue centers = the 2 real lifeguard posts + ~8 prototype rescue centers (stadia, community halls, government schools, fire/police compounds) spread over the city, response centers = the 2 real tagged objects + 3 prototype coordination centers anchored at the Secretariat/Collectorate/Raj Nivas/Police SP office area. Anchors must be on land, ≥ 500 m apart per category, reachable on the road graph (≤ 150 m from a node). `public/geographic_data/places.geojson` etc. are separate.
* `ctx.emergencyData = { hospitals, fireAgencies, rescueCenters, responseCenters }` built by FOUNDATION (`src/data/emergency/emergencyData.js`, `DataManager.getConfig('emergency_facilities')` + hospitals.geojson 7 featured + secondary): each category `{items:[{id,name,category,lon,lat,footprint,verification,baseline,…}], index: PointIndex}`; hospitals reuse the existing hospital features (NO duplicate markers) and `demo.json` display names.

### 20.4 State additions (FOUNDATION addendum allocates; amends 9)
```js
state.emergency = {
  fire:     Map<id,{id,name,verification,status:'ACTIVE'|'READY'|'BUSY', team:'AVAILABLE'|'DEPLOYED', vehicles, personnel, responseStatus:'READY'|'DELAYED', access:'EASY'|'MODERATE'|'DIFFICULT'|'BLOCKED', nearestRoad:{name,trafficLevel}, riskLevel, incidentsInRadius, classification}>,
  rescue:   Map<id,{id,name,verification,teamStatus:'AVAILABLE'|'DEPLOYED', personnel, equipment:'AVAILABLE'|'LIMITED', deployment:'READY'|'ACTIVE', responseRadiusKm, access, nearestRoad, riskLevel, classification}>,
  response: Map<id,{id,name,verification,status:'OPERATIONAL'|'DEGRADED', coordination:'ACTIVE'|'INACTIVE', connectedTeams, activeIncidents, communication:'ONLINE'|'OFFLINE', access, nearestRoad, riskLevel, classification}>,
  summary:  { hospitals:{total,active,atRisk,limited,offline}, fire:{total,ready,active,busy,delayed}, rescue:{total,ready,active,deployed}, response:{total,operational,degraded}, label:{hospitals,fire,rescue,response} /* e.g. '7 ACTIVE','AVAILABLE','10 READY','OPERATIONAL' */ }
}
state.hospitals[id] additionally: displayStatus ('ACTIVE'|'AT RISK'|'LIMITED'|'DIVERTED'|'OFFLINE'), operationalStatus, access, nearestRoad:{name,trafficLevel}
state.traffic = { mode, overallLevel, congestedShare, blockedRoads, targetLevel,
  counts:{LOW,MEDIUM,HIGH,CRITICAL}  /* traffic SEGMENTS, shown as "ROADS" */, km:{LOW,MEDIUM,HIGH,CRITICAL},
  segments:{ n, level:Uint8Array, percent:Uint8Array(0..100), speedKph:Float32Array, status:Uint8Array /*TrafficStatusText code*/, safeCorridor:Uint8Array, dirty:DirtyList } }
```
ChangedFlags gain `emergency`. All values SIMULATED; each record carries `classification` per field and facility `verification`.

### 20.5 Traffic intelligence (NETWORK role) — supersedes 18.6's level names
* **Traffic segments** `src/network/trafficSegments.js`: `buildTrafficSegments(net, roadsFC)` merges consecutive graph edges of tier ≤ 4 that belong to the same named road/way (continuing straight through degree-2 or same-name junction nodes) into sections of 80–1 200 m → about 1–2.5 k segments `{id:'TS-<firstEdgeId>', road (name | ref | 'Unnamed <class> road'), roadClass, tier, lengthM, coastal, corridor, freeFlowKph, capacityIndex, coords:[[lon,lat],…] (oriented, [lon,lat] pairs ONLY), edgeIdx[] }` (CSR typed arrays + coords). Local streets (tier 5) are NOT drawn as traffic; per-edge `state.roads.traffic` still exists for routing and inherits the segment level (local edges get a baseline from hash + class).
* **Levels from congestion %**: `<35 LOW, 35–60 MEDIUM, 60–85 HIGH, ≥85 CRITICAL` (BLOCKED ⇒ 100 % / CRITICAL). `averageSpeed = freeFlow·(1 − 0.8·(pct/100)^1.5)` (0 if blocked); `statusText` ∈ FREE FLOW / MODERATE TRAFFIC / HEAVY CONGESTION / SEVERE CONGESTION / BLOCKED.
* **Normal (AUTO, no disaster)**: realistic deterministic mixture by corridor/time of day — length-weighted LOW ≈ 50 % (±10), MEDIUM ≈ 32 % (±10), HIGH ≈ 18 % (±8), CRITICAL = 0 — spatially coherent (corridors/junction hot-spots), never uniform red. Manual modes LOW/MEDIUM/HIGH (18.6) still override the baseline.
* **Disaster logic (progressive, never instant; area-specific, not global)**: FLOOD — segments with flooded/blocked edges CRITICAL, restricted HIGH, roads along evacuation movement HIGH, unaffected LOW/MEDIUM; EARTHQUAKE — damaged/blocked roads CRITICAL, heavily shaken zones and arterials HIGH (panic movement ∝ shaking and time), unaffected LOW/MEDIUM; CYCLONE — coastal segments (coastal flag / near the surge-wind zone) HIGH → CRITICAL as the storm nears, inland LOW/MEDIUM with inland evacuation corridors HIGH early; LANDSLIDE — blocked segments CRITICAL, alternative routes within ~1.5 km stay LOW/MEDIUM (diversion, not red); TSUNAMI — coastal/inundation-zone segments HIGH → CRITICAL, safe inland evacuation corridors LOW/MEDIUM with `safeCorridor=1` ("SAFE CORRIDOR"). Evacuation-route edges outside any hazard get `safeCorridor` and are capped at MEDIUM.
* **`trafficData` API shape (exact, serialisable)**: `trafficSegmentsToJSON(state, segs) → [{id, road, level:'HIGH', trafficPercent:82, averageSpeed:18, status:'HEAVY CONGESTION', coordinates:[[lon,lat],…], edgeIds:[…], simulated:true}]`.
* **Facility accessibility** `accessibilityOfFacility(ctx, state, lon, lat)` → `{nearestRoad:{name,trafficLevel,status}, access:'EASY'|'MODERATE'|'DIFFICULT'|'BLOCKED', responseDelayFactor, responseStatus:'READY'|'DELAYED'}` using the nearest segment's level (LOW→EASY, MEDIUM→MODERATE, HIGH→DIFFICULT, CRITICAL→DIFFICULT, BLOCKED with no open road within 300 m → BLOCKED) combined with network `accessibility()` (CUT_OFF ⇒ BLOCKED).

### 20.6 Emergency model (IMPACT = hazard side; ENGINE = traffic/accessibility/assembly)
* IMPACT `src/state/impact/emergencyImpact.js`: per facility risk/damage from the hazard at its footprint/neighbourhood (same rules as hospitals), `powerOk`, hospital `displayStatus` ('AT RISK' when risk ≥ HIGH while still operating), site-level degradation for fire/rescue/response (hazard severe ⇒ DEGRADED/LIMITED/OFFLINE), incidents-in-radius counting damaged buildings, blocked roads and zones inside each facility's response radius (hash-free, deterministic).
* ENGINE `src/state/emergency/EmergencyModel.js` assembles `state.emergency`: baseline READY/AVAILABLE/OPERATIONAL (summary labels), then during a scenario — fire: ACTIVE from the escalation phase, BUSY + team DEPLOYED when incidents in radius ≥ threshold, responseStatus DELAYED when access is DIFFICULT/BLOCKED; rescue: deployment ACTIVE (team DEPLOYED, equipment LIMITED after a documented deployed share) from the impact phase when incidents/affected population exist in radius; response centers: coordination ACTIVE from the escalation phase, activeIncidents/connectedTeams from the numbers above, communication OFFLINE only when the site hazard is severe; hospitals: ACTIVE → AT RISK/LIMITED; accessibility fields from 20.5; `summary` counts/labels exactly as the owner's panel ("7 ACTIVE", "AVAILABLE", "10 READY", "OPERATIONAL" at standby). Facility POSITIONS NEVER CHANGE; statuses are pure functions of the state at t (pulses/colours are renderer effects of those statuses).

### 20.7 Rendering
* **RENDER-FACILITIES** (`src/render/layers/{hospitals,fireAgencies,rescueCenters,responseCenters,shelters,emergencyFacilities,landmarks}.js`, `facilityIcons.js`, `facilityDeclutter.js`): four category layers from `ctx.emergencyData`, canvas-generated icons (20.2), billboards with `disableDepthTestDistance`, distance scaling, labels near/zoomed-in, per-state visuals (hospital AT RISK pulse ring, ACTIVE/BUSY/DEPLOYED subtle ring/badge, DELAYED/DEGRADED/OFFLINE tint+icon badge), highlight on selection, PickRef kinds of 20.1; **declutter**: markers that overlap on screen are separated by small screen-space pixel offsets (billboard `pixelOffset`, still anchored to their true geographic positions, thin leader tick when offset), category priority hospital > fire > rescue > response for draw order/`eyeOffset`, hover/selection brings a marker to front, optional label suppression at distance, recomputed throttled (≤ 4 Hz) and only when the camera moved; never moves the geographic position.
* **RENDER-BASE traffic layer** (`traffic.js`, `trafficFlow.js`): batched GroundPolylinePrimitive (or equivalent) per traffic segment with per-instance colour from `state.traffic.segments.level` (20.2), width by tier with far/near LOD, dirty-index recolouring (no rebuilds), PickRef kind `trafficSegment` (id = segment id, index = segment index); real roads layer untouched; layer off hides only the overlay. **Flow animation**: lightweight moving indicators along visible tier ≤ 3 corridors — one `PointPrimitiveCollection` (≤ 1 500 points, camera-radius culled, positions advected by precomputed arc-length at ≥ 15 fps; density LOW sparse/slow, MEDIUM moderate, HIGH dense, CRITICAL dense/slow, speed ∝ averageSpeed) or an equivalent animated-material trick; never one Entity per dot.
* Evacuation route stays thick lime green above traffic colours in draw order; traffic colours remain visible beside it.

### 20.8 UI
* **UI-SHELL**: the MAP LAYERS panel renders all 13 toggles from `MAIN_LAYER_TOGGLES`; group the four emergency categories visually under a small "EMERGENCY RESPONSE" sub-heading (still individually toggleable).
* **UI-INTEL**: CITY INTELLIGENCE TRAFFIC card shows the four rows `🟢 LOW n ROADS · 🟡 MEDIUM n ROADS · 🔴 HIGH n ROADS · 🟠 CRITICAL n ROADS` from `state.traffic.counts` (+ km, congested share, active mode); a compact EMERGENCY RESPONSE card shows `HOSPITALS 🔵 7 ACTIVE · FIRE AGENCIES 🔴 AVAILABLE · RESCUE CENTERS 🟢 10 READY · RESPONSE CENTERS 🟠 OPERATIONAL` from `state.emergency.summary.label` with live changes and an accessibility mini-list (facility → nearest road level → ACCESS/RESPONSE). **Legends** (legend slot, compact, semi-transparent, exact marker/road colours): `EMERGENCY RESPONSE — 🔵 HOSPITAL 🔴 FIRE AGENCY 🟢 RESCUE CENTER 🟠 RESPONSE CENTER` (shown when any category layer is visible) and `TRAFFIC LEVEL — 🟢 LOW 🟡 MEDIUM 🔴 HIGH 🟠 CRITICAL` (shown when Traffic is on); alongside the existing scenario legend, never covering the map.
* **UI-INSPECT** popups/cards (exact owner field lists, REAL/PROTOTYPE badges, SIMULATION DATA labels): HOSPITAL (Hospital Name, Emergency Status [ACTIVE/AT RISK/LIMITED…], Capacity, Available Beds, Operational Status + access rows), FIRE AGENCY (Name, Status, Response Team, Vehicles, Personnel, Response Status), RESCUE CENTER (Name, Team Status, Rescue Personnel, Equipment, Deployment Status, Response Radius), EMERGENCY RESPONSE CENTER (Name, Status, Coordination, Connected Teams, Active Incidents, Communication), TRAFFIC STATUS (Road, Traffic level, Congestion %, Average Speed km/h, Status text, Data: SIMULATION DATA); all with the nearest-road/ACCESS lines of 20.5 and the line "PROTOTYPE FACILITY — simulated designation" / "REAL LOCATION (OpenStreetMap)" as appropriate; selecting never disables camera controls.

### 20.9 AI Swarm, API, voice
* **AI-SWARM Traffic Agent** analyses state.traffic (counts per level, blocked roads, top critical corridors by name), disaster zones, `state.emergency` accessibility of hospitals, fire agencies, rescue centers, response centers and the evacuation routes; shows `ANALYZING...` → `TRAFFIC ANALYSIS COMPLETE` and feeds Coordination (diversions, which facility has DIFFICULT access, which corridors are SAFE).
* **API additions** (ENGINE): `getEmergencyFacilities({category})`, `getEmergencySummary()`, `getFacilityAccessibility(id)`, `getTrafficSegments({level,bbox,limit})` (exact `trafficData` shape of 20.5), `getTrafficSummary()`. **Voice**: answers also "Which fire station can reach us fastest?" / "Which roads are critical?" from the same state.

### 20.10 Acceptance (QA obligations)
The 60-step list of `docs/REQUIREMENTS_EMERGENCY_TRAFFIC.md` section 29 is run in the browser by the final QA roles with a per-step verdict and evidence, plus: category counts on the map equal `emergencyData` counts (hospitals never duplicated), toggling each of the four category layers and Traffic changes only its own primitives, traffic CRITICAL appears under disasters but not at normal baseline, traffic coordinates are `[[lon,lat],…]`, no camera control regression, no second viewer (`document.querySelectorAll('.cesium-viewer').length === 1`), frame-time budget with all layers on.

---------------------------------------------------------------------------------------------------
## 21. COMPLETE HOSPITAL COVERAGE + OWNERSHIP COLOURS + DIRECTORY — binding; SUPERSEDES 5.5 (hospitals), 5.8 (hospital_state), 18.4 (hospital markers), 20.1 (layer list), 20.2 (hospital/shelter colours) where they conflict

Authoritative text: `docs/REQUIREMENTS_HOSPITALS_COMPLETE.md`. The hospital layer is built around a COMPLETE, EXPANDABLE, VERIFIED dataset — every medical facility of the source inside the coverage area — never around the 7 required hospitals (they remain "featured", nothing more).

### 21.1 Coverage area and regions
Coverage = `regions.sim` (Puducherry urban region + surrounding response area, ~35 × 31 km). Each facility gets `region`: `'Puducherry (UT)'` when it lies inside the OSM Puducherry UT/district boundary (point-in-polygon on the admin relations in `data-raw/overpass/boundaries__*.json` / `boundaries.geojson`), otherwise `'Tamil Nadu — surrounding response area'` (shown with a badge, filterable, never presented as inside Puducherry city). Karaikal, Mahe and Yanam are outside the coverage area (stated in the UI coverage note); Cuddalore and Villupuram towns lie outside `regions.sim` and are excluded.

### 21.2 `hospitals.geojson` = all medical facilities of the verified source (DATA-BUILD-POI)
* Source: OpenStreetMap (ODbL) raw `hospitals` dataset (amenity=hospital|clinic|doctors, healthcare=hospital|clinic|centre|doctor; 210 elements in coverage on 2026-10-05). The pipeline is source-agnostic: further verified sources (official directories) can be merged later through `scripts/config/hospital_sources/*.json` without visualisation changes.
* INCLUDE every human-health facility: hospitals of any size/ownership/speciality (general, specialty, eye, dental hospitals, women & children, maternity, nursing homes), medical-college hospitals, PHCs, CHCs, government health sub-centres, ESI facilities, named clinics and doctors' practices (as `category:'medical_facility'`). EXCLUDE only non-facilities and non-human-health objects — pharmacies/chemists, veterinary, spas/massage/wellness/beauty, hearing-aid/optical shops, laboratories/diagnostic-only units without care, emergency-ward ENTRANCES (attach them to their parent hospital as `emergencyEntrances` instead), and unnamed objects that cannot be identified — and write every exclusion with its reason to `data-raw/reports/medical_exclusions.json` (and summarise counts in docs/DATA.md).
* DEDUP: normalise names (case, punctuation, Govt→Government, Hosp→Hospital, '&'→'and', diacritics), merge records of the same physical facility (same/similar normalised name within 250 m, or a node inside a facility's footprint, or campus relation + hospital node — e.g. JIPMER r16127659 + n6908065227; IGGGH w334271509 + w298331991 'General Hospital'), keep genuinely separate facilities (different names/services in different buildings), record `osmIdsMerged` and `dedupNote`.
* FIELDS (owner structure + extras): `id` ('H-'+primary osmId), `name`, `category` ('hospital'|'medical_facility'), `facilityType` ('general_hospital'|'medical_college_hospital'|'specialty_hospital'|'women_children_hospital'|'maternity_home'|'nursing_home'|'eye_hospital'|'dental_hospital'|'phc'|'chc'|'sub_centre'|'esi'|'clinic'|'doctors'|'other'), `ownership` ('government'|'private'|'medical_college'|'public_sector'|'other'|'unknown' — owner's value set; for medical colleges `ownership` keeps the true owner when known and `isMedicalCollege:true`), `colorClass` ('government'|'private'|'medicalCollege'|'other' — 21.3), `classificationBasis` ('osm:operator:type=government' | 'name rule: "Primary Health Centre"' | 'curated: <institution> (public information; verify)' | 'unclassified'), `latitude`, `longitude` (and GeoJSON Point), `address` (joined OSM addr:* / addr:full, else null → UI shows 'Not in source dataset'), `area` (nearest place name), `region` (21.1), `status` ('active' unless OSM lifecycle tags say otherwise → 'listed as operating in source'), `emergencyAccess` ('open' when OSM emergency=yes, 'no emergency department' when emergency=no, else 'unknown'), `specialties[]` (healthcare:speciality + clear name keywords: eye, dental, ENT, maternity, children, chest, cardiac, ortho, cancer…), `source` ('OpenStreetMap (ODbL) node/way/relation <id>'), `osmIdsMerged`, `footprint`, `curatedKey` + `tier:'major'` for the 7 required, `tier` ('major'|'secondary'|'local') for label priority only — never for inclusion.
* `simulation_config/hospital_state.json`: CONFIGURED capacities ONLY for the 7 required hospitals (approximate public figures, flagged); every other facility has capacity/beds `null` → the UI shows `NO DATA`. Never invent beds or operational data.

### 21.3 Ownership classification rule (consistent, transparent, no silent guessing)
Priority: (1) explicit OSM tags `operator:type` / `operator` (e.g. 'Directorate of Health & Family Welfare Services', 'State Government' ⇒ government; 'private', 'private_individual' ⇒ private); (2) unambiguous NAME rules documented in code (Government / Govt / Primary Health Centre / PHC / Community Health Centre / CHC / Health Sub-Centre / Sub Centre / ESI / Employees' State Insurance ⇒ government); (3) a small CURATED table `scripts/config/hospital_ownership_curated.json` for well-known institutions with a basis note (JIPMER — Government of India, Institute of National Importance; Indira Gandhi Government General Hospital, IGMCRI, Rajiv Gandhi Government Women & Children Hospital, Government Hospital for Chest Diseases — Government of Puducherry; PIMS, Sri Venkateshwaraa MC, Sri Manakula Vinayagar MC, Mahatma Gandhi MC & RI, Aarupadai Veedu MC, Sri Lakshmi Narayana Institute — private medical colleges …); (4) otherwise `unknown`. **Colour (`colorClass`) — ownership first:** government (including government teaching hospitals such as JIPMER and IGMCRI) ⇒ BLUE; non-government medical-college hospitals ⇒ CYAN; other private ⇒ PURPLE; unknown/other ⇒ WHITE. The popup always shows Ownership and Facility type separately (e.g. "Medical College Hospital · Ownership: Private"; "Teaching hospital · Ownership: Government"). The rule is stated in the legend tooltip and docs/DATA.md.

### 21.4 Colour authority (final; supersedes 20.2 for hospitals and shelters)
Government hospital BLUE `#2f6fed` · private hospital PURPLE `#a855f7` · medical-college hospital CYAN `#06b6d4` · other/unknown WHITE `#e5e7eb` (dark outline) · rescue GREEN `#22c55e` · fire RED `#ef4444` · emergency response ORANGE `#f97316` · shelters MAGENTA `#d946ef` (house-in-shield icon; no longer teal, to stay distinct from cyan) · evacuation LIME `#a3e635` · traffic LOW `#22c55e` MEDIUM `#facc15` HIGH `#ef4444` CRITICAL `#f97316`. **Identity colour never changes with state.** Separate STATUS indicator (ring/dot on the marker and dot in lists): ACTIVE `#22c55e`, LIMITED `#facc15`, UNAVAILABLE `#ef4444`, NO DATA `#9ca3af`; separate ROAD ACCESS indicator: OPEN `#22c55e`, DELAYED `#f59e0b`, BLOCKED `#ef4444`, NO DATA `#9ca3af`. Traffic never recolours facilities.

### 21.5 State (amends 9/20.4)
`state.hospitals` holds EVERY facility of the dataset: `{id, name, colorClass, ownership, facilityType, featured, operationalStatus:'ACTIVE'|'LIMITED'|'UNAVAILABLE'|'NO DATA', access:'OPEN'|'DELAYED'|'BLOCKED'|'NO DATA', disasterImpact:'LOW'|'MEDIUM'|'HIGH'|'CRITICAL', capacityBeds|null, availableBeds|null, nearestRoad:{name,trafficLevel}, classification:{operationalStatus:'SIMULATED'|'CONFIGURED'|'NO DATA', access:'SIMULATED', …}}`. STANDBY: the 7 featured are `ACTIVE (configured baseline)`; all others `NO DATA` (no live feed); access is SIMULATED from the road/traffic model for all (NO DATA only when no road within 500 m). During a scenario every facility gets a SIMULATED impact-based status (ACTIVE / LIMITED / UNAVAILABLE) and disasterImpact from the hazard at its location; markers are never removed. `state.emergency.summary.hospitals` adds `{byClass:{government,private,medicalCollege,other}, active, limited, unavailable, noData, total}` and a label such as "7 MAJOR ACTIVE · 168 LISTED".

### 21.6 Layers and controls (supersedes the flat list of 20.1)
Hospital layers: `hospitalsGovernment`, `hospitalsPrivate`, `hospitalsMedicalCollege`, `hospitalsOther` (one TwinLayer each; the old `hospitals` id becomes the MASTER "All Hospitals" toggle that switches all four and shows a mixed state). Traffic gets level filters (`traffic` master + LOW/MEDIUM/HIGH/CRITICAL sub-filters via `trafficLayer.setLevelFilter`). Evacuation gets route-category filters (`evacuationRoutes` master + SAFE / RESTRICTED / BLOCKED). MAP LAYERS panel structure (UI-SHELL), in this order:
* **EMERGENCY INFRASTRUCTURE** — Hospitals: All Hospitals · Government Hospitals · Private Hospitals · Medical College Hospitals · Other Hospitals; Rescue Centers; Fire Agencies; Emergency Response Centers
* **TRAFFIC** — Traffic · Low · Medium · High · Critical
* **EVACUATION** — Evacuation Routes · Safe routes · Restricted routes · Blocked routes
* **CITY & DISASTER** — Buildings · Roads · Shelters · Flood Risk · Danger Zones · Damage Zones · Population (+ MORE LAYERS)
Each entry independently toggleable; master toggles drive their children; the same visibility state drives the map AND the directory filters (21.7).

### 21.7 Facility directory (UI-INSPECT owns `src/ui/directory/**`; UI-SHELL provides `slots.directory` as a second right-panel tab "FACILITY DIRECTORY" beside "CITY INTELLIGENCE")
ONE central source: `ctx.emergencyData.hospitals.items` (and the rescue/fire/response lists) feeds the map layers, the list, search and filters — the map and the list can never disagree. Contents: MEDICAL FACILITIES data summary (Total · Government · Private · Medical College · Other, + Puducherry (UT) vs surrounding-area split — computed from the loaded data) with the coverage note **"Hospitals from verified available dataset — OpenStreetMap (ODbL) as of <fetch date>; may not include every facility"** (never "all hospitals in Puducherry"); search box "Search hospitals..." matching name, ownership, area, specialty, facility type and address (case/diacritic-insensitive, synonyms govt→government, pvt→private, women→women/maternity/gynaec, child→children/paediatric); filter chips All · Government · Private · Medical College · Other bound to the hospital layer toggles; a virtualised list of EVERY hospital (identity dot, name, ownership · type · area, status dot, access dot, featured star); click (or Enter) → `ctx.selection.select(ref,{fly:true})` = select, camera focus, highlight, popup; secondary tabs Rescue / Fire / Response list their facilities the same way. Keyboard-accessible; typing in the search box never triggers camera shortcuts (section 19 rule).

### 21.8 Rendering (RENDER-FACILITIES; amends 20.7)
One BillboardCollection per hospital class + one LabelCollection; icon = disc + cross in the class colour (white with dark outline for unknown), status ring + access tick drawn from 21.4 state colours (identity colour fixed), featured 7 larger and always labelled; other labels only below ~2.5 km camera range or on hover/selection; **clustering at wide zoom**: screen-grid clustering per class when several markers fall in one cell (bubble in the class colour with the count; click zooms in; recomputed throttled after camera moves) and declutter offsets at closer range; all ~150–250 facilities remain individually pickable when unclustered; frame time must stay smooth with every hospital visible (measure).

### 21.9 Evacuation route categories (NETWORK/ENGINE; render in the final effects workflow)
Each `EvacuationRoute` gains `category`: `'SAFE'` (all edges OPEN, outside hazard, traffic ≤ MEDIUM), `'RESTRICTED'` (uses RESTRICTED edges or HIGH/CRITICAL traffic), and `state.evacuation.blockedRoutes` lists routes invalidated by blockage during the last 30 simulated minutes (category `'BLOCKED'`, with `blockedAtSec` and reason) for display; the primary route stays thick bright lime; restricted = amber dashed; blocked = red dashed with X markers; filters per 21.6.

### 21.10 AI Swarm (amends 18.7/20.9)
Agents: Flood, Earthquake, Cyclone, Landslide, Tsunami, Traffic, **Medical** (was Hospital; finds suitable available hospitals from the COMPLETE dataset by ownership/type/capacity data where available, status and road access), **Rescue** (nearest available rescue resources), **Fire** (fire-response resources and their response status), Evacuation, Coordination (the owner's "Coordinator Agent"). Banners: RISK ANALYSIS COMPLETE, TRAFFIC ANALYSIS COMPLETE, HOSPITAL ANALYSIS COMPLETE, RESCUE & FIRE ANALYSIS COMPLETE, EVACUATION ANALYSIS COMPLETE, COORDINATION COMPLETE, FINAL RECOMMENDATION.

### 21.11 Acceptance (QA obligations)
Run the section-34 list of `docs/REQUIREMENTS_HOSPITALS_COMPLETE.md` plus: dataset count = markers on the map (unclustered at close range) = directory rows = search(“”) results; every featured hospital present with the right colour (JIPMER, IGGGH, IGMCRI, RGGWCH BLUE; PIMS, SVMCH, SMVMCH CYAN); no two markers for the same physical facility; every exclusion listed with a reason; no facility outside `regions.sim`; region badges correct for a sample on both sides of the UT boundary; status/access changes in each disaster never change identity colours.

---------------------------------------------------------------------------------------------------
## 22. ONE CENTRAL VERIFIED FACILITY DATASET + FULL DATA CHAIN + DEBUG/VALIDATION — binding; SUPERSEDES 20.3 (prototype facilities) and refines 21

Authoritative text: `docs/REQUIREMENTS_FACILITIES_DATA_CHAIN.md`. Facilities are implemented as a verified data chain DATA → PROCESSING → RENDER → MAP → FILTERS → POPUPS → DASHBOARD → AI, never as UI decoration.

### 22.1 No placeholder facilities (supersedes 20.3)
The "PROTOTYPE FACILITY anchored on a real building" policy of 20.3 is WITHDRAWN for fire stations, rescue centers and emergency centers: only facilities from verified sources are shown. If a category has few verified facilities, show exactly those and say so (counts + coverage note "from verified available sources"). (The ten owner-named demo SHELTERS of 18.4b are unaffected — the owner explicitly asked for them; they stay labelled as demo designations on real buildings.)

### 22.2 Verified sources and location precision (DATA-VERIFY role)
Sources, in this order: OpenStreetMap (already baked, ODbL) → official Government of Puducherry / Government of India directories and official institution websites found with web search (Directorate of Health & Family Welfare Services lists of hospitals/CHCs/PHCs/sub-centres; Puducherry Fire & Rescue Services station list; Revenue & Disaster Management / State & District EOCs; Indian Coast Guard station; coastal security / marine police; lifeguard posts; ambulance (108) base if published) → nothing else. Every record keeps `sources:[{name, url, retrievedAt, quote|field}]`. A record from an official list is MATCHED to an OSM object when possible (normalised name + locality, distance); when it has no OSM object, its position may only come from a verifiable geographic reference — the OSM POI/building of the same name, or the locality (village/ward) centroid from `places.geojson` / OSM Nominatim (≤ 1 request/s, proper User-Agent, results cached) — and is then flagged `locationPrecision:'locality'` with `locationNote` ("approximate: locality centroid of Ariyur; exact site not in verified sources"), rendered with a hollow/dashed marker variant and explained in its popup. Never invent coordinates; drop a record (listing it in the report) when even its locality cannot be verified. Coverage = `regions.sim` and region tags of 21.1; Karaikal / Mahe / Yanam records found in official lists are recorded in the report as out-of-coverage (never drawn in the city map).

### 22.3 The ONE central dataset `public/geographic_data/emergency_facilities.geojson` (DATA-VERIFY role)
A single FeatureCollection with EVERY facility of EVERY category, uniform properties: `id`, `name`, `category` ('hospital'|'rescue'|'fire'|'emergency_response'), `ownership` (owner set: government|private|medical_college|public_sector|other|unknown), `type` (facilityType of 21.2 for hospitals; 'fire_station'|'fire_control_room'|'coast_guard'|'coastal_police'|'lifeguard'|'ndrf'|'sdrf'|'eoc'|'disaster_management_office'|… for others), `isMedicalCollege`, `colorClass` ('government'|'private'|'medicalCollege'|'other'|'rescue'|'fire'|'emergencyResponse'), `latitude`, `longitude` (+ GeoJSON Point), `address`, `status` (source status), `emergencyAccess`, `source` (short human string) + `sources[]`, `locationPrecision` ('exact'|'building'|'locality'), `region`, `area`, plus the 21.2 hospital extras (classificationBasis, specialties, curatedKey, tier, osmIdsMerged, footprint) and `baseline` only where an official source gives numbers (vehicles/personnel/beds; else absent → UI 'NO DATA'). It is built by `scripts/build-emergency-facilities.mjs` from `hospitals.geojson` (complete medical set of 21.2), OSM facilities (fire/police/coast guard/EOC/lifeguard…) and the verified official lists in `scripts/config/verified_sources/*.json`, with dedup across sources. `ctx.emergencyData` loads ONLY this file (hospitals.geojson remains as the POI build artefact) and every consumer (layers, directory, search, filters, popups, dashboard, AI, accessibility) uses `ctx.emergencyData` — no other facility list exists in src/.

### 22.4 Validation and debug counter (FOUNDATION + RENDER-FACILITIES + UI-INSPECT)
* `src/data/emergency/validateFacilities.js` runs at startup on the central dataset: required id/name/category/latitude/longitude, numeric, lat ∈ [-90,90], lon ∈ [-180,180], inside `regions.sim` (else flagged out-of-coverage), category in the enum, no duplicate ids, no two features at identical coordinates with the same normalised name; invalid records are excluded from rendering AND listed. Console output exactly in this style (via the log helper): `[Emergency Data] Loaded 168 hospitals`, `[Emergency Data] Loaded 9 rescue centers`, `[Emergency Data] Loaded 3 fire stations`, `[Emergency Data] Loaded 4 emergency centers`, `[Emergency Data] Invalid records: 0`, `[Emergency Data] Duplicate IDs: 0`. `ctx.emergencyData.validation = {loaded:{…}, invalid:[…], duplicates:[…], outOfCoverage:[…]}`.
* Every facility layer exposes `renderedCount` (markers actually created and added, by class) and `visibleCount`; `ctx.emergencyData.debugSummary()` returns `{dataset:{hospitals, government, private, medicalCollege, other, rescue, fire, emergency}, rendered:{hospitals, rescue, fire, emergency}, clustered:{…}, mismatch:boolean}`.
* UI: a DEBUG / DATA panel (FACILITY DIRECTORY tab footer, always available; expanded with `?debug=1`) shows "EMERGENCY FACILITIES LOADED" and "Rendered on Map" blocks with these numbers; any dataset ≠ rendered mismatch (not explained by clustering) shows a red warning and logs `[Emergency Data] RENDER MISMATCH …`. The window API exposes `getFacilityDebugSummary()`.

### 22.5 Labels, popup and legend (refines 21.6–21.8)
Layer labels: Government Hospitals · Private Hospitals · Medical College Hospitals · Other Hospitals · Rescue Centers · Fire Stations · Emergency Centers · Traffic · Evacuation Routes (ids unchanged: hospitalsGovernment, hospitalsPrivate, hospitalsMedicalCollege, hospitalsOther, rescueCenters, fireAgencies, responseCenters, traffic, evacuationRoutes). Hospital popup rows: Hospital Name · Category: Hospital (or Medical Facility) · Ownership · Type · Address · Status (ACTIVE / LIMITED / UNAVAILABLE / NO DATA) · Status Type (SIMULATED / CONFIGURED / NO DATA) · Emergency Access (OPEN / DELAYED / BLOCKED / NO DATA) · Disaster Impact · Data Source (+ location precision note when 'locality'). Legend (one compact card, three sections): EMERGENCY INFRASTRUCTURE (Government Hospitals BLUE, Private Hospitals PURPLE, Medical College Hospitals CYAN, Rescue Centers GREEN, Fire Stations RED, Emergency Response Centers ORANGE, + Other/Unknown WHITE) · TRAFFIC (Low, Medium, High, Critical) · STATUS (Active green, Limited yellow, Unavailable red, No Data dark grey `#4b5563` shown as ⚫). `getFacilityColor(facility)` lives in `src/config/palette.js` and is the ONLY place that maps classification → colour.

### 22.6 Acceptance (adds to 21.11)
Dataset count (central file) == validation loaded count == rendered count (unclustered at close range) == directory rows, per category; console shows the validation lines; no prototype fire/rescue/emergency facility exists; every non-OSM record cites an official URL; every 'locality' record is visibly flagged; search/filters/list/map stay in sync after toggling; clicking a list row selects, flies, highlights and opens the popup.

---------------------------------------------------------------------------------------------------
## 23. FINAL FACILITY COLOUR SYSTEM — ONE CATEGORY = ONE COLOUR — binding; SUPERSEDES the colour parts of 21.3, 21.4, 21.6, 21.8, 22.5 and every earlier facility-colour rule

Authoritative text: `docs/REQUIREMENTS_FACILITY_COLORS_FINAL.md` (non-negotiable).
* **Colours (the ONLY facility colours):** ALL hospitals / medical facilities BLUE `#2f6fed` (government, private, medical-college, specialty, clinics, PHCs — every `category:'hospital'` record); ALL rescue facilities GREEN `#22c55e`; ALL fire facilities RED `#ef4444`; ALL emergency response / coordination centers ORANGE `#f97316`. `getFacilityColor(facility)` (`src/config/palette.js`) maps `category` → colour and NOTHING else (it must ignore ownership, type, name, size and status; a unit test proves that every hospital ownership/type gets the same blue). The ownership classification of 21.2/21.3 (`ownership`, `isMedicalCollege`, `classificationBasis`) is kept as INFORMATION for popups, the directory, search and AI reasoning; the `colorClass` field becomes informational (`ownershipClass`) and must never be used for rendering. Shelters keep their own distinct style (magenta house-in-shield, not part of the emergency-facility legend); evacuation routes stay bright lime green lines; traffic colours apply to roads only.
* **Markers:** hospital icon, label text/halo and selection highlight in BLUE (rescue GREEN, fire RED, response ORANGE); every facility has its own marker at its own coordinates (never merge distinct facilities); clustering bubbles use the category colour; the status ring/badge (ACTIVE `#22c55e`, LIMITED `#facc15`, UNAVAILABLE `#ef4444`, NO DATA `#4b5563`) and road-access tick are separate small indicators — identity colour never changes, markers are never removed in disasters.
* **Layers (supersedes 21.6 hospital class layers):** ONE hospital layer `hospitals` labelled "All Hospitals" (every hospital, all BLUE) plus `rescueCenters` ("Rescue Centers"), `fireAgencies` ("Fire Agencies / Fire Stations"), `responseCenters` ("Emergency Response Centers"), each independently toggleable; optional ownership/type sub-filters of the hospital layer (Government / Private / Medical College / Other) may hide/show subsets of the SAME blue markers (they never change colour) and also drive the directory list filter. Panel sections: EMERGENCY FACILITIES (All Hospitals [+ ownership sub-filters, collapsed], Rescue Centers, Fire Agencies / Fire Stations, Emergency Response Centers) · TRAFFIC (Traffic + Low/Medium/High/Critical) · EVACUATION (Evacuation Routes + Safe/Restricted/Blocked) · CITY & DISASTER (Buildings, Roads, Shelters, Flood Risk, Danger Zones, Damage Zones, Population) · MORE LAYERS.
* **Legend (supersedes 21.4/22.5 legends):** "EMERGENCY FACILITIES — HOSPITALS (blue) · RESCUE CENTERS (green) · FIRE AGENCIES / FIRE STATIONS (red) · EMERGENCY RESPONSE CENTERS (orange)"; separate small sections for TRAFFIC (Low/Medium/High/Critical) and STATUS (Active/Limited/Unavailable/No Data). No ownership colours anywhere.
* **Popup (hospital):** Hospital Name · Category (Hospital / Medical Facility) · Ownership (information) · Address · Operational Status (+ Status Type SIMULATED/CONFIGURED/NO DATA) · Emergency Access · then Type, Disaster Impact, Data Source, location precision. Directory rows: BLUE dot for every hospital (green/red/orange in the other tabs) + separate status/access dots.
* **Verification:** debug summary/console must show `Hospitals in dataset: N` and `Hospital markers created: N` (equal), likewise per category; QA samples JIPMER, IGGGH, RGGWCH, PIMS, SMVMCH, SVMCH and a private clinic and asserts the SAME blue on the rendered billboard colour/icon.

---------------------------------------------------------------------------------------------------
## 24. FOUR FACILITY CATEGORIES (hospital · fire · rescue · shelter) — binding; SUPERSEDES the facility categories/colours of 18.4/18.4b, 20, 21, 22 and 23

Authoritative text: `docs/REQUIREMENTS_FACILITIES_FOUR_CATEGORIES.md` (latest, fixed).
* **Categories and colours (the complete facility visualisation system):** `hospital` BLUE `#2f6fed` (every hospital/medical facility, any ownership/type), `fire` RED `#ef4444`, `rescue` GREEN `#22c55e` (rescue agents/teams/helpers: police stations as first responders, lifeguard posts, coast guard / coastal police, emergency operation centre and disaster-management offices as rescue coordination, ambulance bases, Red Cross/civil defence/NDRF/SDRF when verified), `shelter` ORANGE `#f97316` (relief homes / shelters: OSM shelters except transport/picnic, assembly points, social-facility shelters, officially listed cyclone/relief shelters, and SUITABLE real relief locations — schools, colleges, community halls, town halls, kalyana mandapams, sizeable government buildings — labelled "potential relief shelter; designation not verified" unless a source designates them). There is NO separate "emergency response centre" category any more (it is part of rescue) and NO magenta shelters. Status never changes a category colour.
* **Single mapping + central dataset (already being built and verified by the `facilities-now` workflow):** `src/config/facilityCategories.js` (`FACILITY_CATEGORIES`, `getFacilityColor(facility)` — category only) and `public/geographic_data/emergency_facilities.geojson` (four categories; properties id, name, category, latitude, longitude, address, type, description, status, capacity, ownership (info), featured, region, area, source, sources, locationPrecision, osmIds), built by `scripts/build-emergency-facilities.mjs` from raw OSM + verified official web sources. The rendering module `src/render/layers/facilities/**` (FacilityLayer, icons, loader with count logging, popup, legend, filter) is the canonical implementation: later roles INTEGRATE it (wrap it as TwinLayers, connect status rings/selection/inspector), never rewrite it; `ctx.emergencyData` is built from the same file. Section 22's validation/debug counter and "no invented facilities" rules still apply; 22.1–22.3's "emergency_response" category maps to `rescue`.
* **Owner-named demo shelters withdrawn:** the ten invented demo shelter names of 18.4b (Auro Shelter, White Town Safe Hub, …) contradict the latest "do not invent shelters" rule and are NOT shown; the evacuation planner's destinations are the REAL `shelter` features of the central dataset (capacity estimated from footprint where available, labelled so). `featured_shelters.json` is no longer produced.
* **Layers:** facility layer ids `hospitals` (label "Hospitals"), `fireAgencies` ("Fire Agencies"), `rescueCenters` ("Rescue"), `shelters` ("Relief Homes / Shelters"); `responseCenters` and the hospital ownership class layers do not exist (an optional hospital ownership FILTER may remain in the directory only). Legend exactly: Hospitals (blue) · Fire Agencies (red) · Rescue Agents / Helpers (green) · Relief Homes / Shelters (orange) — plus separate TRAFFIC and STATUS sections.
* **Popups per category:** hospital — name, address/location, type, emergency/disaster relevance (+ ownership as information); fire — name, location, type, emergency-response information; rescue — name, location, rescue role/type, response information; shelter — name, location, shelter type, capacity (estimated) if available, emergency status if available; all with source and a "location approximate" note for locality-precision records.
* **Verification:** console `Hospitals: X · Fire facilities: X · Rescue facilities: X · Shelters: X · Total facilities: X` and `Dataset facilities: N / Rendered Cesium facilities: N` must match; markers visibly rendered at the initial view.
