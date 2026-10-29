/**
 * DATA-BUILD-GEO — pure road-network building blocks (tag normalisation, way splitting, graph, components,
 * shortest paths). No IO; used by scripts/build-roads.mjs and unit-tested in tests/data/geo.test.js.
 *
 * Model decisions (documented for audit, ARCHITECTURE 5.1/5.2):
 *  - roadClass: motorway(_link)→motorway, trunk(_link)→trunk, primary(_link)→primary, secondary(_link)→secondary,
 *    tertiary(_link)→tertiary, residential/unclassified/living_street→local, service→service.
 *    tier: motorway/trunk 1, primary 2, secondary 3, tertiary 4, local/service 5.
 *  - speedKph (ESTIMATED): tagged maxspeed (km/h; "mph" converted) if parsable and 5–150, else class default
 *    motorway 80, trunk 60, primary 50, secondary 40, tertiary 35, local 25, service 15.
 *  - oneway: oneway=yes|true|1 → 1; oneway=-1|reverse → geometry reversed, 1; oneway=no|false|0 → 0 (explicit,
 *    overrides defaults); junction=roundabout|circular and highway=motorway default to 1; oneway=reversible|
 *    alternating (time-dependent direction) → 0 (traversable both ways over a day).
 *  - Drivability (excluded ways): service=parking_aisle|driveway|drive-through; area=yes; construction/proposed
 *    (highway=construction|proposed, or any construction / proposed tag other than "no"); effective motor-car
 *    access no|private using the OSM access hierarchy (motorcar > motor_vehicle > vehicle > access, the most
 *    specific tag present wins — e.g. access=no + motor_vehicle=yes is kept, access=yes + motor_vehicle=no dropped).
 *  - Splitting: a way is cut into graph edges at its endpoints, at every node used by ≥ 2 kept ways (pieces), and
 *    at nodes repeated within the way (loops). An edge whose two ends coincide (closed loop without other
 *    junctions) is split at its middle vertex so the graph never contains self-loops.
 */

export const ROAD_CLASS = Object.freeze({
  motorway: 'motorway', motorway_link: 'motorway',
  trunk: 'trunk', trunk_link: 'trunk',
  primary: 'primary', primary_link: 'primary',
  secondary: 'secondary', secondary_link: 'secondary',
  tertiary: 'tertiary', tertiary_link: 'tertiary',
  residential: 'local', unclassified: 'local', living_street: 'local',
  service: 'service',
});
export const TIER = Object.freeze({ motorway: 1, trunk: 1, primary: 2, secondary: 3, tertiary: 4, local: 5, service: 5 });
export const DEFAULT_SPEED_KPH = Object.freeze({ motorway: 80, trunk: 60, primary: 50, secondary: 40, tertiary: 35, local: 25, service: 15 });

const NO = new Set(['no', 'false', '0']);
const isYes = (v) => v !== undefined && v !== null && !NO.has(String(v).toLowerCase());

/** Parse an OSM maxspeed value to km/h (null if absent / symbolic / implausible). */
export function parseMaxspeed(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).split(';')[0].trim().toLowerCase();
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(km\/h|kmh|kph|mph)?$/);
  if (!m) return null;
  let kph = parseFloat(m[1]);
  if (m[2] === 'mph') kph *= 1.609344;
  kph = Math.round(kph);
  return kph >= 5 && kph <= 150 ? kph : null;
}

/** Parse lanes (first integer, 1..12) or null. */
export function parseLanes(v) {
  if (v === undefined || v === null) return null;
  const m = String(v).match(/\d+/);
  if (!m) return null;
  const n = parseInt(m[0], 10);
  return n >= 1 && n <= 12 ? n : null;
}

/** Parse layer (integer, default 0). */
export function parseLayer(v) {
  if (v === undefined || v === null) return 0;
  const n = parseInt(String(v).split(';')[0], 10);
  return Number.isFinite(n) && Math.abs(n) <= 10 ? n : 0;
}

/** 1 = forward oneway, -1 = reverse oneway, 0 = two-way. */
export function onewayCode(tags) {
  const o = tags.oneway !== undefined ? String(tags.oneway).toLowerCase() : undefined;
  if (o === 'yes' || o === 'true' || o === '1') return 1;
  if (o === '-1' || o === 'reverse') return -1;
  if (o === 'no' || o === 'false' || o === '0' || o === 'reversible' || o === 'alternating') return 0;
  if (tags.junction === 'roundabout' || tags.junction === 'circular') return 1;
  if (tags.highway === 'motorway') return 1;
  return 0;
}

/**
 * Reason a raw highway way is not part of the drivable network, or null to keep it.
 * @param {object} tags
 * @param {{coreHighways:Set<string>, simHighways:Set<string>, inCore:boolean}} cfg
 */
export function exclusionReason(tags, cfg) {
  const hw = tags.highway;
  if (!cfg.coreHighways.has(hw) && !cfg.simHighways.has(hw)) return `highway=${hw} not drivable class`;
  if (!cfg.simHighways.has(hw) && !cfg.inCore) return 'minor class outside regions.core';
  if (tags.area === 'yes') return 'area=yes';
  if (['parking_aisle', 'driveway', 'drive-through'].includes(tags.service)) return `service=${tags.service}`;
  if (hw === 'construction' || hw === 'proposed') return `highway=${hw}`;
  if (tags.construction !== undefined && tags.construction !== 'no') return 'construction';
  if (tags.proposed !== undefined && tags.proposed !== 'no') return 'proposed';
  for (const k of ['motorcar', 'motor_vehicle', 'vehicle', 'access']) {
    if (tags[k] !== undefined) {
      const v = String(tags[k]).toLowerCase();
      if (v === 'no' || v === 'private') return `${k}=${v}`;
      break; // the most specific tag present decides
    }
  }
  return null;
}

/** Normalised edge attributes from way tags (direction-independent). */
export function roadAttributes(tags) {
  const roadClass = ROAD_CLASS[tags.highway] || 'local';
  const tier = TIER[roadClass];
  const maxspeedKph = parseMaxspeed(tags.maxspeed);
  return {
    name: tags.name || null,
    ref: tags.ref || null,
    highway: tags.highway,
    roadClass,
    tier,
    bridge: isYes(tags.bridge),
    tunnel: isYes(tags.tunnel),
    layer: parseLayer(tags.layer),
    lanes: parseLanes(tags.lanes),
    maxspeedKph,
    surface: tags.surface || null,
    speedKph: maxspeedKph || DEFAULT_SPEED_KPH[roadClass],
  };
}

/** Remove consecutive duplicate node ids (keeps coords aligned). */
export function dedupeConsecutive(nodes, coords) {
  const n2 = [];
  const c2 = [];
  for (let i = 0; i < nodes.length; i++) {
    if (i && nodes[i] === nodes[i - 1]) continue;
    n2.push(nodes[i]);
    c2.push(coords[i]);
  }
  return { nodes: n2, coords: c2 };
}

/**
 * Split a way into runs of consecutive nodes inside `box` (runs of ≥ 2 nodes). Run ends become graph nodes, so
 * no synthetic vertex is ever created: an edge that crosses the box edge is cut at its last real inside node.
 */
export function trimToBox(nodes, coords, box) {
  const runs = [];
  let a = -1;
  for (let i = 0; i <= nodes.length; i++) {
    const inside = i < nodes.length && coords[i][0] >= box.west && coords[i][0] <= box.east && coords[i][1] >= box.south && coords[i][1] <= box.north;
    if (inside && a < 0) a = i;
    if (!inside && a >= 0) {
      if (i - a >= 2) runs.push({ nodes: nodes.slice(a, i), coords: coords.slice(a, i) });
      a = -1;
    }
  }
  return runs;
}

/**
 * Split pieces into graph edges.
 * @param {{wayId:number, nodes:number[], coords:number[][]}[]} pieces oriented (travel direction) & trimmed
 * @returns {{wayId:number, k:number, nodes:number[], coords:number[][], piece:object}[]}
 */
export function splitPieces(pieces) {
  const use = new Map();
  for (const p of pieces) {
    const seen = new Set();
    for (const id of p.nodes) {
      if (seen.has(id)) continue;
      seen.add(id);
      use.set(id, (use.get(id) || 0) + 1);
    }
  }
  const edges = [];
  const kByWay = new Map();
  for (const p of pieces) {
    const n = p.nodes.length;
    const occ = new Map();
    for (const id of p.nodes) occ.set(id, (occ.get(id) || 0) + 1);
    const push = (a, b) => {
      const k = kByWay.get(p.wayId) || 0;
      kByWay.set(p.wayId, k + 1);
      edges.push({ wayId: p.wayId, k, nodes: p.nodes.slice(a, b + 1), coords: p.coords.slice(a, b + 1), piece: p });
    };
    const emit = (a, b) => {
      if (p.nodes[a] === p.nodes[b]) {
        if (b - a >= 2) {
          const mid = (a + b) >> 1;
          push(a, mid);
          push(mid, b);
        }
      } else push(a, b);
    };
    let start = 0;
    for (let i = 1; i < n; i++) {
      if (i === n - 1 || use.get(p.nodes[i]) >= 2 || occ.get(p.nodes[i]) >= 2) {
        emit(start, i);
        start = i;
      }
    }
  }
  return edges;
}

/**
 * Compact graph from edges (node index in order of first appearance).
 * @param {{nodes:number[], coords:number[][]}[]} edges
 */
export function buildGraph(edges) {
  const index = new Map();
  const ids = [];
  const lon = [];
  const lat = [];
  const from = new Int32Array(edges.length);
  const to = new Int32Array(edges.length);
  const node = (id, p) => {
    let i = index.get(id);
    if (i === undefined) {
      i = ids.length;
      index.set(id, i);
      ids.push(id);
      lon.push(p[0]);
      lat.push(p[1]);
    }
    return i;
  };
  edges.forEach((e, k) => {
    from[k] = node(e.nodes[0], e.coords[0]);
    to[k] = node(e.nodes[e.nodes.length - 1], e.coords[e.coords.length - 1]);
  });
  return { ids, index, lon, lat, from, to, nodeCount: ids.length, edgeCount: edges.length };
}

/** Weakly connected components (union-find). @returns {{comp:Int32Array, count:number}} node → component id */
export function weakComponents(nodeCount, from, to) {
  const parent = new Int32Array(nodeCount);
  for (let i = 0; i < nodeCount; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  for (let e = 0; e < from.length; e++) {
    const a = find(from[e]);
    const b = find(to[e]);
    if (a !== b) parent[a] = b;
  }
  const comp = new Int32Array(nodeCount);
  const map = new Map();
  for (let i = 0; i < nodeCount; i++) {
    const r = find(i);
    let c = map.get(r);
    if (c === undefined) { c = map.size; map.set(r, c); }
    comp[i] = c;
  }
  return { comp, count: map.size };
}

/** Directed adjacency (CSR) honouring oneway. @returns {{off:Int32Array, adjNode:Int32Array, adjEdge:Int32Array}} */
export function directedCSR(nodeCount, from, to, oneway) {
  const deg = new Int32Array(nodeCount + 1);
  for (let e = 0; e < from.length; e++) {
    deg[from[e]]++;
    if (!oneway[e]) deg[to[e]]++;
  }
  const off = new Int32Array(nodeCount + 1);
  for (let i = 0; i < nodeCount; i++) off[i + 1] = off[i] + deg[i];
  const fill = off.slice(0, nodeCount);
  const adjNode = new Int32Array(off[nodeCount]);
  const adjEdge = new Int32Array(off[nodeCount]);
  for (let e = 0; e < from.length; e++) {
    adjNode[fill[from[e]]] = to[e];
    adjEdge[fill[from[e]]++] = e;
    if (!oneway[e]) {
      adjNode[fill[to[e]]] = from[e];
      adjEdge[fill[to[e]]++] = e;
    }
  }
  return { off, adjNode, adjEdge };
}

/** Strongly connected components (iterative Tarjan). @returns {{comp:Int32Array, count:number, sizes:number[]}} */
export function strongComponents(nodeCount, csr) {
  const { off, adjNode } = csr;
  const index = new Int32Array(nodeCount).fill(-1);
  const low = new Int32Array(nodeCount);
  const onStack = new Uint8Array(nodeCount);
  const comp = new Int32Array(nodeCount).fill(-1);
  const stack = [];
  const sizes = [];
  let idx = 0;
  const callStack = [];
  for (let s = 0; s < nodeCount; s++) {
    if (index[s] >= 0) continue;
    callStack.push([s, off[s]]);
    index[s] = low[s] = idx++;
    stack.push(s);
    onStack[s] = 1;
    while (callStack.length) {
      const top = callStack[callStack.length - 1];
      const v = top[0];
      if (top[1] < off[v + 1]) {
        const w = adjNode[top[1]++];
        if (index[w] < 0) {
          index[w] = low[w] = idx++;
          stack.push(w);
          onStack[w] = 1;
          callStack.push([w, off[w]]);
        } else if (onStack[w] && index[w] < low[v]) low[v] = index[w];
      } else {
        callStack.pop();
        if (callStack.length) {
          const u = callStack[callStack.length - 1][0];
          if (low[v] < low[u]) low[u] = low[v];
        }
        if (low[v] === index[v]) {
          const c = sizes.length;
          let size = 0;
          let w;
          do {
            w = stack.pop();
            onStack[w] = 0;
            comp[w] = c;
            size++;
          } while (w !== v);
          sizes.push(size);
        }
      }
    }
  }
  return { comp, count: sizes.length, sizes };
}

/**
 * Dijkstra shortest path (binary heap) over a directed CSR graph.
 * @param {{off:Int32Array, adjNode:Int32Array, adjEdge:Int32Array}} csr
 * @param {ArrayLike<number>} cost per-edge cost
 * @returns {{dist:number, nodes:number[], edges:number[]}|null}
 */
export function shortestPath(csr, cost, src, dst, nodeCount) {
  const dist = new Float64Array(nodeCount).fill(Infinity);
  const prevEdge = new Int32Array(nodeCount).fill(-1);
  const prevNode = new Int32Array(nodeCount).fill(-1);
  const heapN = [];
  const heapD = [];
  const push = (n, d) => {
    heapN.push(n); heapD.push(d);
    let i = heapN.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapD[p] <= heapD[i]) break;
      [heapN[p], heapN[i]] = [heapN[i], heapN[p]];
      [heapD[p], heapD[i]] = [heapD[i], heapD[p]];
      i = p;
    }
  };
  const pop = () => {
    const n = heapN[0];
    const d = heapD[0];
    const ln = heapN.pop();
    const ld = heapD.pop();
    if (heapN.length) {
      heapN[0] = ln; heapD[0] = ld;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heapN.length && heapD[l] < heapD[m]) m = l;
        if (r < heapN.length && heapD[r] < heapD[m]) m = r;
        if (m === i) break;
        [heapN[m], heapN[i]] = [heapN[i], heapN[m]];
        [heapD[m], heapD[i]] = [heapD[i], heapD[m]];
        i = m;
      }
    }
    return [n, d];
  };
  dist[src] = 0;
  push(src, 0);
  while (heapN.length) {
    const [v, d] = pop();
    if (d > dist[v]) continue;
    if (v === dst) break;
    for (let k = csr.off[v]; k < csr.off[v + 1]; k++) {
      const w = csr.adjNode[k];
      const nd = d + cost[csr.adjEdge[k]];
      if (nd < dist[w]) {
        dist[w] = nd;
        prevEdge[w] = csr.adjEdge[k];
        prevNode[w] = v;
        push(w, nd);
      }
    }
  }
  if (!Number.isFinite(dist[dst])) return null;
  const nodes = [dst];
  const edges = [];
  for (let v = dst; v !== src; v = prevNode[v]) {
    edges.push(prevEdge[v]);
    nodes.push(prevNode[v]);
  }
  return { dist: dist[dst], nodes: nodes.reverse(), edges: edges.reverse() };
}

const ECR_RE = /east\s*coast\s*road|\bE\.?C\.?R\.?\b/i;

/** Normalise an OSM ref ("NH32" → "NH 32", "RC-4" → "RC-4", "SH203" → "SH 203"); first value of a ;-list. */
export function normaliseRef(ref) {
  if (!ref) return null;
  const first = String(ref).split(';')[0].trim();
  const m = first.match(/^(NH|SHU|SH|MDR|ODR|RC)\s*-?\s*(\d+)\s*([A-Z]?)(\s*BIS)?$/i);
  if (!m) return first || null;
  const pre = m[1].toUpperCase();
  const num = m[2] + (m[3] || '').toUpperCase() + (m[4] ? ' Bis' : '');
  return pre === 'RC' ? `RC-${num}` : `${pre} ${num}`;
}

/** Is a road name the East Coast Road? */
export const isEcrName = (name) => !!name && ECR_RE.test(name);

/**
 * Corridor labels for tier ≤ 3 edges (ESTIMATED grouping of REAL ref/name tags):
 *  - "East Coast Road (ECR)" for ECR-named roads and for every edge of a ref whose length is ≥ 50 % ECR-named;
 *  - otherwise the normalised ref ("NH 32", "NH 332", "RC-4", "SH 203", …);
 *  - otherwise the road name; otherwise null. Tier 4–5 edges get null.
 * @param {{tier:number, ref:string|null, name:string|null, lengthM:number}[]} edges
 * @returns {(string|null)[]}
 */
export function corridorLabels(edges) {
  const ecrLen = new Map();
  const allLen = new Map();
  for (const e of edges) {
    if (e.tier > 3) continue;
    const r = normaliseRef(e.ref);
    if (!r) continue;
    allLen.set(r, (allLen.get(r) || 0) + e.lengthM);
    if (isEcrName(e.name)) ecrLen.set(r, (ecrLen.get(r) || 0) + e.lengthM);
  }
  return edges.map((e) => {
    if (e.tier > 3) return null;
    const r = normaliseRef(e.ref);
    if (isEcrName(e.name)) return 'East Coast Road (ECR)';
    if (r && (ecrLen.get(r) || 0) >= 0.5 * allLen.get(r)) return 'East Coast Road (ECR)';
    if (r) return r;
    return e.name || null;
  });
}
