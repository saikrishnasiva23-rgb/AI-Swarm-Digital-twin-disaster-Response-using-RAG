# REQUIREMENTS ADDENDUM — CRITICAL FEATURE: VISUAL DISASTER DEVELOPMENT

> Authoritative addendum from the project owner (verbatim, lightly reformatted). It is part of `docs/REQUIREMENTS.md`
> and takes priority wherever it is more specific. `docs/ARCHITECTURE.md` section 17 maps it to engineering contracts.

The Digital Twin must visually demonstrate **HOW each disaster develops**, not merely display a final colored risk zone.
The user must be able to watch the disaster unfold in the 3D Puducherry environment.
The simulation should feel like a real-time Digital Twin changing over time.

Every disaster must have:
1. Initial normal city state
2. Disaster formation
3. Disaster propagation
4. Increasing severity
5. Visible impact on the city
6. Risk-zone changes
7. Infrastructure impact
8. Population impact
9. Emergency response
10. Evacuation recommendation

The animation must happen progressively rather than appearing instantly.

## FLOOD — VISUAL DEVELOPMENT
When FLOOD is selected, show the complete visual sequence:
NORMAL CITY → CLOUD FORMATION → RAIN STARTS → HEAVY RAIN → WATER LEVEL RISES → LOW-LYING AREAS FLOOD → WATER SPREADS THROUGH CITY → ROADS BECOME FLOODED → ROADS BECOME BLOCKED → BUILDINGS BECOME AFFECTED → POPULATION RISK INCREASES → HOSPITAL RISK → SHELTER RECOMMENDATION → SAFE EVACUATION ROUTE → EMERGENCY ALERT

Flood visual effects — show animated: clouds, rainfall, increasing rainfall intensity, water accumulation, expanding water surface, water spreading through low areas, flooded roads, affected buildings, flood-risk boundaries, emergency markers.
The water should visibly increase over time. Do NOT simply show a blue polygon from the beginning.
Display a WATER LEVEL indicator. Example: 0.2 m → 0.5 m → 1.0 m → 1.5 m → 2.0 m. As the water level increases, the affected area should increase.
Use: BLUE = Low flood risk, YELLOW = Moderate, ORANGE = High, RED = Severe. The affected region must visibly expand.

## EARTHQUAKE — VISUAL DEVELOPMENT
Show: NORMAL CITY → SEISMIC ACTIVITY → EARTHQUAKE EPICENTER → SEISMIC WAVES → GROUND SHAKING → BUILDING DAMAGE → ROAD DAMAGE → DANGER ZONES → HOSPITAL IMPACT → POPULATION IMPACT → EVACUATION
Visual effects: epicenter marker, expanding seismic waves, progressively increasing shaking, affected buildings, damage zones, blocked roads, emergency markers.
Building damage should develop progressively. For example: NORMAL → WARNING → DAMAGED → SEVERELY DAMAGED. Do not make all buildings damaged instantly.

## CYCLONE — VISUAL DEVELOPMENT
Show: NORMAL WEATHER → CLOUD FORMATION → LOW-PRESSURE SYSTEM → STORM FORMATION → ROTATION → CYCLONE INTENSIFICATION → PREDICTED PATH → STRONG WINDS → HEAVY RAIN → COASTAL FLOODING → EVACUATION
Visual effects: clouds gathering, rotating storm, cyclone eye, spiral structure, wind-radius rings, predicted path, heavy rain, coastal flooding.
The cyclone must visibly rotate. The predicted path should appear as a clear route/path with forecast-style zones.

## LANDSLIDE — VISUAL DEVELOPMENT
IMPORTANT: The Landslide simulation must visually explain **how the landslide occurs**. Do NOT just display a red polygon.
Show: NORMAL SLOPE → GROUND SATURATION / RAIN → SOIL INSTABILITY → CRACKS APPEAR → GROUND MOVEMENT → SOIL/ROCK DEBRIS STARTS MOVING → LANDSLIDE OCCURS → DEBRIS MOVES DOWN THE SLOPE → ROAD BECOMES BLOCKED → BUILDINGS AT RISK → POPULATION AT RISK → EVACUATION
Visual effects: rainfall on the slope, wet/unstable terrain indication, visible crack/risk markings, soil movement, rock/debris movement, debris accumulation, blocked road, expanding danger zone, affected structures.
The debris should appear to move **downhill**, not randomly. If detailed terrain simulation is not available, create a clearly labeled visual simulation that follows the slope direction.
Do NOT use random floating cubes. Use terrain-following or appropriately positioned debris effects where possible.

## TSUNAMI — VISUAL DEVELOPMENT
Show: NORMAL OCEAN → TSUNAMI WARNING → UNDERWATER DISTURBANCE → WAVE FORMATION → WAVE AMPLIFICATION → WAVES APPROACH COAST → WATER ENTERS COASTAL AREA → COASTAL INUNDATION → ROADS FLOOD → BUILDINGS AT RISK → POPULATION EVACUATION
Visual effects: ocean wave formation, multiple wave fronts, waves moving toward shore, coastal water expansion, inundation area, affected coastal buildings, evacuation warning.
The wave fronts must move toward the coastline. Do not simply place static circles on the ocean.

## DISASTER TIMELINE
Add a visible simulation timeline/control. Example panel: DISASTER SIMULATION — ● Formation ↓ ● Escalation ↓ ● Impact ↓ ● Critical ↓ ● Evacuation — [ PAUSE ] [ PLAY ] [ RESET ]
The user must be able to PLAY, PAUSE, RESET the simulation. If practical, also provide a simulation-speed control: 0.5× 1× 2×.

## REAL-TIME DIGITAL TWIN RESPONSE
As the disaster progresses, multiple Digital Twin elements must change. For example during flood: Rain ↑ Water Level ↑ Flooded Area ↑ Blocked Roads ↑ Affected Buildings ↑ Population at Risk ↑ Hospital Risk ↑ Traffic Congestion ↑
The dashboard must update simultaneously. Example:
```
FLOOD MONITOR
Water Level       1.4 m
Flooded Area      18.6 km²
Roads Blocked     12
Buildings Affected  842
Population Risk   24,580
Hospital Risk     HIGH
Evacuation        ACTIVE
```
Use simulated values for the prototype and clearly label them as simulated/demo values when they are not real-time measurements.

## VISUAL CAUSE → EFFECT
The most important requirement is: the visual simulation must show CAUSE → EFFECT.
- RAIN → WATER RISE → FLOOD → ROAD BLOCKAGE → TRAFFIC CONGESTION → POPULATION RISK → HOSPITAL RISK → SAFE ROUTE → EVACUATION
- EARTHQUAKE → SEISMIC WAVES → BUILDING DAMAGE → ROAD BLOCKAGE → HOSPITAL IMPACT → EVACUATION
- CYCLONE → STORM → WIND → RAIN → FLOODING → INFRASTRUCTURE IMPACT → EVACUATION
- LANDSLIDE → RAIN/SOIL INSTABILITY → GROUND MOVEMENT → DEBRIS → ROAD BLOCKAGE → RISK → EVACUATION
- TSUNAMI → WAVE FORMATION → WAVE PROPAGATION → COASTAL INUNDATION → INFRASTRUCTURE IMPACT → EVACUATION

## VISUAL LEGEND
Always show a small legend when disaster simulation is active. Example: ● LOW RISK ● MODERATE RISK ● HIGH RISK ● CRITICAL RISK ● AFFECTED ● BLOCKED ROAD ● HOSPITAL ● SHELTER ● SAFE ROUTE
The legend must use the same visual colors as the Digital Twin.

## NO FAKE RANDOM ANIMATION
Every animation must have a purpose. Do NOT add random cubes, lines, particles, floating objects, circles — unless they represent an actual disaster phenomenon.
Every visual element should communicate something about: DISASTER, RISK, INFRASTRUCTURE, POPULATION, RESPONSE, EVACUATION.

## FINAL VISUAL EXPERIENCE
When the user clicks FLOOD, they should be able to WATCH: rain start → water rise → flood spread → roads become affected → buildings become affected → risk increases → traffic changes → hospitals become stressed → population risk increases → safe route appears → AI recommends evacuation → emergency alert becomes available.
When the user clicks LANDSLIDE, they should WATCH: rain → soil instability → ground cracks → soil movement → debris sliding → road blockage → risk increase → evacuation.
This visual cause-and-effect behavior is essential to the Digital Twin.
The project should demonstrate not just WHAT the disaster is, but HOW the disaster develops and HOW the city responds.
