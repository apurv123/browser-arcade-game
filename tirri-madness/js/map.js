// World map, collision geometry, AI waypoints and baked map renderer.
// World: 2400 x 2400, central roundabout at (1200, 1200).

import {
  WORLD, CENTER, TAU, ROUNDABOUT, ROAD, OUTER_LOOP, BARRICADE, PALETTES,
} from './constants.js';

// ---------------------------------------------------------------------------
// Static geometry data
// ---------------------------------------------------------------------------

const BT = BARRICADE.thickness;
const BL = BARRICADE.length;
const BM = BARRICADE.margin;

/** DMARC construction barricades sealing the four road exits. */
export const BARRICADES = [
  { id: 'north', edge: 'N', horizontal: true, x: CENTER.x - BL / 2, y: BM, w: BL, h: BT },
  { id: 'south', edge: 'S', horizontal: true, x: CENTER.x - BL / 2, y: WORLD.height - BM - BT, w: BL, h: BT },
  { id: 'west', edge: 'W', horizontal: false, x: BM, y: CENTER.y - BL / 2, w: BT, h: BL },
  { id: 'east', edge: 'E', horizontal: false, x: WORLD.width - BM - BT, y: CENTER.y - BL / 2, w: BT, h: BL },
];

export function createWaypointLoop(radius, count, phase = 0, clockwise = true) {
  const points = [];
  for (let i = 0; i < count; i++) {
    const a = phase + (clockwise ? 1 : -1) * (i / count) * TAU;
    points.push({ x: CENTER.x + Math.cos(a) * radius, y: CENTER.y + Math.sin(a) * radius });
  }
  return points;
}

/** Circular lane loops used by AI cars, rivals and police. All clockwise. */
export const WAYPOINT_ROUTES = {
  roundabout: createWaypointLoop(292, 24, 0.0, true),
  roundaboutInner: createWaypointLoop(258, 20, 0.08, true),
  roundaboutOuter: createWaypointLoop(333, 20, 0.04, true),
  outerLoop: createWaypointLoop(900, 36, 0.03, true),
  outerInner: createWaypointLoop(870, 32, 0.04, true),
  outerOuter: createWaypointLoop(932, 32, 0.02, true),
  police: createWaypointLoop(296, 24, 0.05, true),
};

export function nearestWaypointIndex(route, x, y) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < route.length; i++) {
    const d = (route[i].x - x) ** 2 + (route[i].y - y) ** 2;
    if (d < bestDist) { bestDist = d; best = i; }
  }
  return best;
}

/** True if (x, y) is on drivable asphalt (ring, cardinal roads or outer loop). */
export function isOnRoad(x, y) {
  const dx = x - CENTER.x;
  const dy = y - CENTER.y;
  const dist = Math.hypot(dx, dy);

  // Central roundabout ring (island r=200 .. outer r=380).
  if (dist >= ROUNDABOUT.islandRadius && dist <= ROUNDABOUT.outerRadius) return true;
  // Four 220px-wide cardinal roads, excluding the central island.
  if (Math.abs(dx) <= ROAD.halfWidth || Math.abs(dy) <= ROAD.halfWidth) {
    return dist > ROUNDABOUT.islandRadius;
  }
  // Outer service loop at r=900, width 140.
  if (Math.abs(dist - OUTER_LOOP.radius) <= OUTER_LOOP.width / 2) return true;
  return false;
}

/** Clear envelope around all carriageways (used for block/building placement). */
export function isInRoadEnvelope(x, y, pad = 0) {
  const dx = x - CENTER.x;
  const dy = y - CENTER.y;
  const dist = Math.hypot(dx, dy);
  const side = ROAD.halfWidth + ROAD.sidewalk + pad;
  if (Math.abs(dx) < side || Math.abs(dy) < side) return true;
  if (dist < ROUNDABOUT.outerRadius + ROAD.sidewalk + pad) return true;
  if (Math.abs(dist - OUTER_LOOP.radius) < OUTER_LOOP.width / 2 + ROAD.sidewalk + pad) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Passenger hailing spots (road edges / sidewalks) and Green Leaf spawns
// ---------------------------------------------------------------------------

function buildPickupSpots() {
  const spots = [];
  const cx = CENTER.x;
  const cy = CENTER.y;
  const curb = ROAD.halfWidth + ROAD.sidewalk - 1; // 123 -> slightly outside asphalt
  let id = 0;
  const add = (x, y) => spots.push({ id: `p${id++}`, x: Math.round(x), y: Math.round(y) });

  // Cardinal road curbs. Each pair sits on opposite edges of the road.
  const nCoords = [[150, 0], [148, 1], [500, 0], [560, 1], [690, 0], [748, 1]];
  const sCoords = [[1658, 0], [1718, 1], [1852, 0], [1928, 1], [2212, 1], [2266, 0]];
  const wOnly = [[146, 0], [520, 1], [594, 0], [704, 1]];
  const eOnly = [[1664, 0], [1738, 1], [1872, 0], [1952, 1], [2216, 1], [2252, 0]];

  for (const [v, side] of nCoords) add(cx + (side === 0 ? -curb : curb), v);
  for (const [v, side] of sCoords) add(cx + (side === 0 ? -curb : curb), v);
  for (const [v, side] of wOnly) add(v, cy + (side === 0 ? -curb : curb));
  for (const [v, side] of eOnly) add(v, cy + (side === 0 ? -curb : curb));

  // Roundabout outer curb (r=388, just outside the 380px asphalt edge).
  const rbR = ROUNDABOUT.outerRadius + 8;
  for (const deg of [22, 45, 68, 112, 135, 158, 202, 225, 248, 292, 315, 338]) {
    const a = (deg * Math.PI) / 180;
    add(CENTER.x + Math.cos(a) * rbR, CENTER.y + Math.sin(a) * rbR);
  }

  // Outer service loop curb (r=984, just outside the 970px asphalt edge).
  const loopR = OUTER_LOOP.outerRadius + 14;
  for (const deg of [30, 60, 120, 150, 210, 240, 300, 330]) {
    const a = (deg * Math.PI) / 180;
    add(CENTER.x + Math.cos(a) * loopR, CENTER.y + Math.sin(a) * loopR);
  }

  return spots;
}

export const PICKUP_SPOTS = buildPickupSpots();

/** Twelve leaf locations on drivable asphalt; pickLeafSpot filters near player. */
export const LEAF_SPOTS = (() => {
  const list = [
    { x: CENTER.x, y: 520 },
    { x: CENTER.x, y: 1880 },
    { x: 520, y: CENTER.y },
    { x: 1880, y: CENTER.y },
  ];
  for (const deg of [15, 105, 195, 285]) {
    const a = (deg * Math.PI) / 180;
    list.push({ x: CENTER.x + Math.cos(a) * 290, y: CENTER.y + Math.sin(a) * 290 });
  }
  for (const deg of [35, 125, 215, 305]) {
    const a = (deg * Math.PI) / 180;
    list.push({ x: CENTER.x + Math.cos(a) * 900, y: CENTER.y + Math.sin(a) * 900 });
  }
  return list;
})();

/** Is a point at least minDist from every pickup spot? (for tree placement) */
function nearPickupSpot(x, y, minDist) {
  const d2 = minDist * minDist;
  for (const s of PICKUP_SPOTS) {
    if ((s.x - x) ** 2 + (s.y - y) ** 2 < d2) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Drop-off locations: curbs on BOTH sides of every road, across the whole map
// ---------------------------------------------------------------------------

function buildDropoffSpots() {
  const spots = [];
  const cx = CENTER.x;
  const cy = CENTER.y;
  const curb = ROAD.halfWidth + ROAD.sidewalk - 1; // 123, just off the asphalt
  const add = (x, y, kind) => spots.push({
    id: `d${spots.length}`, x: Math.round(x), y: Math.round(y), kind,
  });

  // Cardinal road curbs (north-south and east-west), avoiding the two rang roads.
  const along = [130, 190, 470, 560, 670, 768, 1648, 1738, 1840, 1930, 2226, 2280];
  for (const v of along) {
    add(cx - curb, v, 'road');
    add(cx + curb, v, 'road');
    add(v, cy - curb, 'road');
    add(v, cy + curb, 'road');
  }

  // Roundabout outer curb (skip the four road mouths).
  const nearCardinal = (deg, pad) => {
    const d = Math.min(Math.abs(deg - 0), Math.abs(deg - 90), Math.abs(deg - 180), Math.abs(deg - 270), Math.abs(deg - 360));
    return d < pad;
  };
  const rbR = ROUNDABOUT.outerRadius + 8;
  for (let k = 0; k < 24; k++) {
    const deg = k * 15;
    if (nearCardinal(deg, 21)) continue;
    const a = (deg * Math.PI) / 180;
    add(cx + Math.cos(a) * rbR, cy + Math.sin(a) * rbR, 'roundabout');
  }

  // Outer service loop: inner AND outer curb.
  for (const radius of [OUTER_LOOP.innerRadius - 8, OUTER_LOOP.outerRadius + 14]) {
    for (let k = 0; k < 24; k++) {
      const deg = k * 15;
      if (nearCardinal(deg, 13)) continue;
      const a = (deg * Math.PI) / 180;
      add(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, radius < OUTER_LOOP.radius ? 'loop-inner' : 'loop-outer');
    }
  }
  return spots;
}

export const DROPOFF_SPOTS = buildDropoffSpots();

// ---------------------------------------------------------------------------
// Road graph for police patrol paths (roundabout + outer loop + four spokes)
// ---------------------------------------------------------------------------

function buildRoadGraph() {
  const nodes = [];
  const adj = [];
  const addNode = (x, y, kind) => {
    nodes.push({ x: Math.round(x), y: Math.round(y), kind });
    adj.push([]);
    return nodes.length - 1;
  };
  const link = (a, b) => {
    if (!adj[a].includes(b)) adj[a].push(b);
    if (!adj[b].includes(a)) adj[b].push(a);
  };

  // Roundabout ring (16 points, r=292), cardinals land on indices 0 / 4 / 8 / 12.
  const rb = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    rb.push(addNode(CENTER.x + Math.cos(a) * 292, CENTER.y + Math.sin(a) * 292, 'roundabout'));
  }
  for (let i = 0; i < rb.length; i++) link(rb[i], rb[(i + 1) % rb.length]);

  // Outer service loop (24 points, r=900), cardinals land on indices 0 / 6 / 12 / 18.
  const outer = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    outer.push(addNode(CENTER.x + Math.cos(a) * 900, CENTER.y + Math.sin(a) * 900, 'outer'));
  }
  for (let i = 0; i < outer.length; i++) link(outer[i], outer[(i + 1) % outer.length]);

  // Four cardinal spokes: roundabout -> mid-road -> outer loop -> far tip.
  const dirs = [
    { ux: 1, uy: 0 }, // east
    { ux: 0, uy: 1 }, // south
    { ux: -1, uy: 0 }, // west
    { ux: 0, uy: -1 }, // north
  ];
  for (let d = 0; d < 4; d++) {
    const { ux, uy } = dirs[d];
    const mid = addNode(CENTER.x + ux * 560, CENTER.y + uy * 560, 'cardinal');
    const tip = addNode(CENTER.x + ux * 1082, CENTER.y + uy * 1082, 'tip');
    link(rb[d * 4], mid);
    link(mid, outer[d * 6]);
    link(outer[d * 6], tip);
  }
  return { nodes, adj };
}

const roadGraph = buildRoadGraph();
export const ROAD_NODES = roadGraph.nodes;
const ROAD_ADJ = roadGraph.adj;

export function nearestRoadNodeIndex(x, y) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < ROAD_NODES.length; i++) {
    const d = (ROAD_NODES[i].x - x) ** 2 + (ROAD_NODES[i].y - y) ** 2;
    if (d < bestDist) { bestDist = d; best = i; }
  }
  return best;
}

/** Shortest path between two graph nodes (array of node indices). */
export function roadPathNodes(fromIdx, toIdx) {
  const n = ROAD_NODES.length;
  const dist = new Array(n).fill(Infinity);
  const prev = new Array(n).fill(-1);
  const done = new Array(n).fill(false);
  dist[fromIdx] = 0;
  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    }
    if (u === -1 || u === toIdx) break;
    done[u] = true;
    for (const v of ROAD_ADJ[u]) {
      const w = Math.hypot(ROAD_NODES[u].x - ROAD_NODES[v].x, ROAD_NODES[u].y - ROAD_NODES[v].y);
      if (dist[u] + w < dist[v]) {
        dist[v] = dist[u] + w;
        prev[v] = u;
      }
    }
  }
  if (fromIdx === toIdx) return [fromIdx];
  if (prev[toIdx] === -1) return [fromIdx];
  const path = [];
  for (let cur = toIdx; cur !== -1; cur = prev[cur]) {
    path.push(cur);
    if (cur === fromIdx) break;
  }
  return path.reverse();
}

/** Pick a random patrol destination far enough away from the current node. */
export function randomPatrolTarget(fromIdx, { avoid = -1, minDistance = 430 } = {}) {
  const from = ROAD_NODES[fromIdx];
  const pick = (minDist) => {
    const list = [];
    for (let i = 0; i < ROAD_NODES.length; i++) {
      if (i === fromIdx || i === avoid) continue;
      if (Math.hypot(ROAD_NODES[i].x - from.x, ROAD_NODES[i].y - from.y) < minDist) continue;
      list.push(i);
    }
    return list;
  };
  let candidates = pick(minDistance);
  if (!candidates.length) candidates = pick(minDistance * 0.5);
  if (!candidates.length) candidates = ROAD_NODES.map((_, i) => i).filter((i) => i !== fromIdx);
  return candidates[Math.floor(Math.random() * candidates.length)];
}

/** Plan a fresh roaming path from (x, y) to a random road node. */
export function planRandomPatrolPath(x, y, { minDistance = 430, avoidNode = -1 } = {}) {
  const from = nearestRoadNodeIndex(x, y);
  const to = randomPatrolTarget(from, { avoid: avoidNode, minDistance });
  const pathNodes = roadPathNodes(from, to);
  return {
    from,
    to,
    points: pathNodes.map((i) => ({ x: ROAD_NODES[i].x, y: ROAD_NODES[i].y })),
  };
}

/** Pick a police spawn node far from the player, preferring map-edge corners. */
export function pickPoliceSpawnNode(playerX, playerY, {
  minPlayerDist = 780, exclude = [], excludeRadius = 320,
} = {}) {
  let threshold = minPlayerDist;
  for (let attempt = 0; attempt < 8; attempt++) {
    const free = (i) => {
      for (const ex of exclude) {
        if (Math.hypot(ROAD_NODES[ex].x - ROAD_NODES[i].x, ROAD_NODES[ex].y - ROAD_NODES[i].y) < excludeRadius) return false;
      }
      return true;
    };
    let candidates = [];
    for (let i = 0; i < ROAD_NODES.length; i++) {
      const n = ROAD_NODES[i];
      if (!free(i)) continue;
      if (Math.hypot(n.x - playerX, n.y - playerY) >= threshold) candidates.push(i);
    }
    if (candidates.length) {
      // Prefer outer loop / far road tips: "from any corner of the map".
      const outer = candidates.filter((i) => ROAD_NODES[i].kind === 'outer' || ROAD_NODES[i].kind === 'tip');
      if (outer.length) candidates = outer;
      return candidates[Math.floor(Math.random() * candidates.length)];
    }
    threshold *= 0.85;
  }
  // Last resort: the reachable node farthest from the player.
  let best = 0;
  let bestDist = -1;
  for (let i = 0; i < ROAD_NODES.length; i++) {
    const n = ROAD_NODES[i];
    const d = Math.hypot(n.x - playerX, n.y - playerY);
    if (d > bestDist) { bestDist = d; best = i; }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Pedestrian routes: sidewalks around the roads + road crossings
// ---------------------------------------------------------------------------

function circlePoints(radius, count) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    pts.push({ x: CENTER.x + Math.cos(a) * radius, y: CENTER.y + Math.sin(a) * radius });
  }
  return pts;
}

function buildPedestrianRoutes() {
  const routes = [];
  const cx = CENTER.x;
  const cy = CENTER.y;
  const add = (kind, points, { closed = false, crossing = false } = {}) => {
    routes.push({ id: routes.length, kind, closed, crossing, points });
  };
  const curb = 122;

  // Sidewalk loops: roundabout outer kerb, outer service loop inner + outer kerbs.
  add('sidewalk', circlePoints(ROUNDABOUT.outerRadius + 8, 28), { closed: true });
  add('sidewalk', circlePoints(OUTER_LOOP.innerRadius - 8, 36), { closed: true });
  add('sidewalk', circlePoints(OUTER_LOOP.outerRadius + 8, 40), { closed: true });

  // Straight sidewalk stretches alongside the four cardinal roads (ping-pong).
  const nsSegments = [[382, 800], [80, 210], [1600, 2022], [2190, 2320]];
  for (const [y0, y1] of nsSegments) {
    add('sidewalk', [{ x: cx - curb, y: y0 }, { x: cx - curb, y: y1 }]);
    add('sidewalk', [{ x: cx + curb, y: y0 }, { x: cx + curb, y: y1 }]);
  }
  const ewSegments = [[382, 800], [80, 210], [1600, 2022], [2190, 2320]];
  for (const [x0, x1] of ewSegments) {
    add('sidewalk', [{ x: x0, y: cy - curb }, { x: x1, y: cy - curb }]);
    add('sidewalk', [{ x: x0, y: cy + curb }, { x: x1, y: cy + curb }]);
  }

  // Pedestrians crossing the cardinal roads (both N-S and E-W roads).
  const crossCoords = [160, 480, 620, 760, 1700, 1840, 1960, 2260];
  for (const v of crossCoords) {
    add('crossing', [{ x: cx - curb, y: v }, { x: cx + curb, y: v }], { crossing: true });
    add('crossing', [{ x: v, y: cy - curb }, { x: v, y: cy + curb }], { crossing: true });
  }

  // Pedestrians crossing the outer service loop radially (avoid the 4 junctions).
  for (const deg of [22, 67, 112, 158, 202, 248, 293, 338]) {
    const a = (deg * Math.PI) / 180;
    const rOut = OUTER_LOOP.outerRadius + 12;
    const rIn = OUTER_LOOP.innerRadius - 12;
    add('crossing', [
      { x: cx + Math.cos(a) * rOut, y: cy + Math.sin(a) * rOut },
      { x: cx + Math.cos(a) * rIn, y: cy + Math.sin(a) * rIn },
    ], { crossing: true });
  }

  // Pedestrians crossing the central roundabout ring between the four road mouths.
  for (const deg of [45, 135, 225, 315]) {
    const a = (deg * Math.PI) / 180;
    add('crossing', [
      { x: cx + Math.cos(a) * (ROUNDABOUT.outerRadius + 12), y: cy + Math.sin(a) * (ROUNDABOUT.outerRadius + 12) },
      { x: cx + Math.cos(a) * (ROUNDABOUT.islandRadius + 6), y: cy + Math.sin(a) * (ROUNDABOUT.islandRadius + 6) },
    ], { crossing: true });
  }
  return routes;
}

export const PEDESTRIAN_ROUTES = buildPedestrianRoutes();

// ---------------------------------------------------------------------------
// Baked world renderer (loaded lazily; paint helpers appended below)
// ---------------------------------------------------------------------------

const worldCache = new Map();

function paletteOf(key) {
  return PALETTES[key] || PALETTES.office;
}

/**
 * Draw the baked 2400x2400 world canvas at world origin. The caller has
 * already applied the camera transform.
 */
export function drawWorld(ctx, paletteKey = 'morning') {
  const key = paletteOf(paletteKey).key;
  let cached = worldCache.get(key);
  if (!cached) {
    const offscreen = document.createElement('canvas');
    offscreen.width = WORLD.width;
    offscreen.height = WORLD.height;
    const octx = offscreen.getContext('2d');
    paintWorld(octx, paletteOf(key));
    cached = offscreen;
    if (worldCache.size >= 2) {
      const oldest = worldCache.keys().next().value;
      worldCache.delete(oldest);
    }
    worldCache.set(key, offscreen);
  }
  ctx.drawImage(cached, 0, 0);
}

/** Warm the cache without drawing (optional; used by shift transitions). */
export function prepareWorld(paletteKey) {
  drawWorld(document.createElement('canvas').getContext('2d'), paletteKey);
}

/** Screen-space haze + vignette for the active palette. */
export function drawAmbientOverlay(ctx, paletteKey, width, height) {
  const p = paletteOf(paletteKey);
  ctx.save();
  if (p.key === 'night') {
    ctx.fillStyle = 'rgba(10, 16, 44, 0.16)';
    ctx.fillRect(0, 0, width, height);
  } else if (p.key === 'afternoon') {
    ctx.fillStyle = 'rgba(255, 126, 38, 0.075)';
    ctx.fillRect(0, 0, width, height);
  } else if (p.key === 'morning') {
    ctx.fillStyle = 'rgba(224, 214, 200, 0.045)';
    ctx.fillRect(0, 0, width, height);
  }
  const grad = ctx.createRadialGradient(
    width / 2, height / 2, Math.min(width, height) * 0.32,
    width / 2, height / 2, Math.max(width, height) * 0.72,
  );
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, p.vignette);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

// ===========================================================================
// World painter
// ===========================================================================

const CELL = 144;
const GAP = 8;
const STEP = CELL + GAP; // 152
const GRID_START = 64;
const GRID_COUNT = 15;

const SHOP_SIGNS = [
  'SHARMA JI CHAI', 'MOMO ADDA', 'OOPS-C CLASSES', 'PG (BOYS)', 'DMARC SITE OFFICE',
  'MEETHAZ', 'CSS CENTRE', 'SCOOTIE REPAIR', 'AIMZ PHARMACY', 'RETRO PARKING',
  'TAX WALA', 'CHACHA DA DHABA', 'NEAT COACHING', 'SABZI MANDI',
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundedPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillCircle(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function strokeCircle(ctx, x, y, r, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
}

function drawDashedLine(ctx, x1, y1, x2, y2, dash, gap, width, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'butt';
  ctx.setLineDash([dash, gap]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawDashedCircle(ctx, cx, cy, r, count, duty, width, color, phase = 0, skipFn = null) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'butt';
  const step = TAU / count;
  for (let i = 0; i < count; i++) {
    const a0 = phase + i * step;
    const a1 = a0 + step * duty;
    if (skipFn && skipFn(a0 + (a1 - a0) / 2)) continue;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.stroke();
  }
  ctx.restore();
}

function angleNearCardinal(a, halfWidth) {
  const m = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
  const d = Math.min(m, Math.PI / 2 - m);
  return d < halfWidth;
}

function drawCircleArcs(ctx, cx, cy, r, width, color, gapAngle) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  for (let q = 0; q < 4; q++) {
    const start = q * (Math.PI / 2) + gapAngle;
    const end = (q + 1) * (Math.PI / 2) - gapAngle;
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.stroke();
  }
  ctx.restore();
}

/** Text laid out along a circle, centred on centerAngle. */
function drawArcText(ctx, text, cx, cy, radius, centerAngle, stepAngle, font, color) {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === ' ') continue;
    const a = centerAngle + (i - (chars.length - 1) / 2) * stepAngle;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawRoadArrow(ctx, x, y, angle, color, size = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(size, size);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.lineTo(5, -11);
  ctx.lineTo(5, -4.5);
  ctx.lineTo(-22, -4.5);
  ctx.lineTo(-22, 4.5);
  ctx.lineTo(5, 4.5);
  ctx.lineTo(5, 11);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Zebra crossing for a N-S road (vertical crossing) at y..y+depth. */
function drawCrosswalkNS(ctx, xLeft, xRight, y, depth, color) {
  const gap = 11;
  const stripes = 8;
  const stripeW = (xRight - xLeft - gap * (stripes - 1)) / stripes;
  ctx.fillStyle = color;
  for (let i = 0; i < stripes; i++) {
    ctx.fillRect(xLeft + i * (stripeW + gap), y, stripeW, depth);
  }
}

/** Zebra crossing for an E-W road (horizontal crossing) at x..x+depth. */
function drawCrosswalkEW(ctx, x, yTop, yBottom, depth, color) {
  const gap = 11;
  const stripes = 8;
  const stripeH = (yBottom - yTop - gap * (stripes - 1)) / stripes;
  ctx.fillStyle = color;
  for (let i = 0; i < stripes; i++) {
    ctx.fillRect(x, yTop + i * (stripeH + gap), depth, stripeH);
  }
}

function drawPaintedLabel(ctx, text, x, y, angle, font, color, bgColor = null) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (bgColor) {
    ctx.strokeStyle = bgColor;
    ctx.lineWidth = 10;
    ctx.strokeText(text, 0, 0);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function cellClear(x, y, size, pad) {
  for (const fx of [0, 0.5, 1]) {
    for (const fy of [0, 0.5, 1]) {
      if (isInRoadEnvelope(x + fx * size, y + fy * size, pad)) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// City block layout: parks and SOLID building footprints
// One deterministic layout shared by every palette; physics collides against
// BUILDINGS (axis-aligned rects) so vehicles can no longer drive over roofs.
// ---------------------------------------------------------------------------

function buildCityLayout() {
  const rng = mulberry32(0xa11a5001);
  const cells = [];
  for (let row = 0; row < GRID_COUNT; row++) {
    for (let col = 0; col < GRID_COUNT; col++) {
      const x = GRID_START + col * STEP;
      const y = GRID_START + row * STEP;
      if (!cellClear(x, y, CELL, 11)) continue;

      const cell = { x, y, kind: 'building', boxes: [] };
      const mode = rng();
      if (mode < 0.11) {
        cell.kind = 'park';
      } else if (mode < 0.31) {
        // Split into two buildings.
        const verticalSplit = rng() < 0.5;
        const gap = 7;
        if (verticalSplit) {
          const w1 = CELL * (0.4 + rng() * 0.2);
          cell.boxes.push({ x: x + 9, y: y + 9, w: w1 - 14, h: CELL - 18 });
          cell.boxes.push({ x: x + 9 + w1 + gap, y: y + 9, w: CELL - 18 - w1 - gap, h: CELL - 18 });
        } else {
          const h1 = CELL * (0.4 + rng() * 0.2);
          cell.boxes.push({ x: x + 9, y: y + 9, w: CELL - 18, h: h1 - 14 });
          cell.boxes.push({ x: x + 9, y: y + 9 + h1 + gap, w: CELL - 18, h: CELL - 18 - h1 - gap });
        }
      } else if (mode < 0.39) {
        // Four small shops around a courtyard gap.
        const half = (CELL - 22) / 2;
        cell.boxes.push({ x: x + 9, y: y + 9, w: half, h: half });
        cell.boxes.push({ x: x + 9 + half + 4, y: y + 9, w: half, h: half });
        cell.boxes.push({ x: x + 9, y: y + 9 + half + 4, w: half, h: half });
        cell.boxes.push({ x: x + 9 + half + 4, y: y + 9 + half + 4, w: half, h: half });
      } else {
        const inset = 9 + rng() * 4;
        cell.boxes.push({ x: x + inset, y: y + inset, w: CELL - inset * 2, h: CELL - inset * 2 });
      }
      cells.push(cell);
    }
  }
  return cells;
}

/** Deterministic city block layout: { x, y, kind: 'park'|'building', boxes }. */
export const CITY_LAYOUT = buildCityLayout();

/** Every solid building footprint ({ x, y, w, h } AABB) on the map. */
export const BUILDINGS = [];
for (const cell of CITY_LAYOUT) {
  for (const box of cell.boxes) BUILDINGS.push(box);
}

function drawTree(ctx, x, y, p, rng, scale = 1) {
  const cols = p.treeColors;
  ctx.fillStyle = p.shadow;
  ctx.beginPath();
  ctx.ellipse(x + 3.5, y + 4.5, 13 * scale, 11 * scale, 0, 0, TAU);
  ctx.fill();

  ctx.fillStyle = p.treeTrunk;
  ctx.beginPath();
  ctx.arc(x, y, 2.6 * scale, 0, TAU);
  ctx.fill();

  const lobes = [
    [-5.5, -3, 8.4],
    [5.2, -2.2, 8.2],
    [0.4, 4.8, 8.8],
    [-1.2, -5.4, 7.2],
  ];
  for (let i = 0; i < lobes.length; i++) {
    const [ox, oy, r] = lobes[i];
    ctx.fillStyle = cols[(rng() * cols.length) | 0];
    ctx.beginPath();
    ctx.arc(x + ox * scale, y + oy * scale, r * scale, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.beginPath();
  ctx.arc(x - 3 * scale, y - 4 * scale, 4.4 * scale, 0, TAU);
  ctx.fill();
}

function drawPark(ctx, x, y, p, rng) {
  const pad = 11;
  roundedPath(ctx, x + pad, y + pad, CELL - pad * 2, CELL - pad * 2, 14);
  ctx.fillStyle = p.park;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Footpaths crossing in the middle.
  const cx = x + CELL / 2;
  const cy = y + CELL / 2;
  ctx.fillStyle = p.path;
  ctx.fillRect(x + pad + 8, cy - 5, CELL - pad * 2 - 16, 10);
  ctx.fillRect(cx - 5, y + pad + 8, 10, CELL - pad * 2 - 16);
  fillCircle(ctx, cx, cy, 20, p.path);
  fillCircle(ctx, cx, cy, 13, p.lawnDark);

  // A tiny pond in one corner.
  const pondX = x + (rng() < 0.5 ? 38 : CELL - 38);
  const pondY = y + (rng() < 0.5 ? 38 : CELL - 38);
  fillCircle(ctx, pondX, pondY, 17, p.fountain);
  fillCircle(ctx, pondX - 4, pondY - 4, 6, p.fountainLight);

  // Trees in the four quadrants.
  const spots = [
    [32, 38], [CELL - 34, 36], [36, CELL - 36], [CELL - 32, CELL - 34],
  ];
  for (const [ox, oy] of spots) {
    const tx = x + ox + (rng() - 0.5) * 8;
    const ty = y + oy + (rng() - 0.5) * 8;
    if ((tx - cx) ** 2 + (ty - cy) ** 2 > 26 ** 2) drawTree(ctx, tx, ty, p, rng, 0.88);
  }
  // Flower dots.
  ctx.fillStyle = p.isNight ? 'rgba(255,192,120,0.55)' : 'rgba(255,225,140,0.65)';
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.arc(x + 22 + rng() * (CELL - 44), y + 22 + rng() * (CELL - 44), 1.4, 0, TAU);
    ctx.fill();
  }
}

function drawBuilding(ctx, bx, by, bw, bh, p, rng, cityState) {
  const baseColor = p.buildingColors[(rng() * p.buildingColors.length) | 0];
  const roofColor = p.roofColors[(rng() * p.roofColors.length) | 0];

  // Drop shadow.
  roundedPath(ctx, bx + 7, by + 9, bw, bh, 8);
  ctx.fillStyle = p.shadow;
  ctx.fill();

  // Base + roof slab.
  roundedPath(ctx, bx, by, bw, bh, 7);
  ctx.fillStyle = baseColor;
  ctx.fill();
  ctx.strokeStyle = p.buildingEdge;
  ctx.lineWidth = 2;
  ctx.stroke();

  const inset = 5;
  const rx = bx + inset;
  const ry = by + inset;
  const rw = bw - inset * 2;
  const rh = bh - inset * 2;
  roundedPath(ctx, rx, ry, rw, rh, 4);
  ctx.fillStyle = roofColor;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Parapet shadow line.
  roundedPath(ctx, rx + 2.5, ry + 2.5, rw - 5, rh - 5, 3);
  ctx.strokeStyle = 'rgba(0,0,0,0.13)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const innerX = rx + 8;
  const innerY = ry + 8;
  const innerW = rw - 16;
  const innerH = rh - 16;

  // Rooftop details vary by footprint.
  if (innerW > 28 && innerH > 24) {
    const kind = rng();

    // Staircase head (most buildings).
    if (bw > 62 && bh > 56) {
      const sw = Math.min(25, innerW * 0.34);
      const sh = Math.min(19, innerH * 0.34);
      const sx = innerX + rng() * (innerW - sw);
      const sy = innerY + rng() * (innerH - sh);
      roundedPath(ctx, sx, sy, sw, sh, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fill();
      ctx.strokeStyle = p.buildingEdge;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(sx + 3, sy + 3, sw - 6, 2.5);
    }

    // Water tank.
    if (bw > 84 && bh > 70) {
      const tr = 7 + rng() * 3.2;
      const tx = innerX + tr + rng() * Math.max(1, innerW - tr * 2);
      const ty = innerY + tr + rng() * Math.max(1, innerH - tr * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(tx + 2.5, ty + 3, tr, tr, 0, 0, TAU);
      ctx.fill();
      fillCircle(ctx, tx, ty, tr, p.isNight ? '#1a2338' : 'rgba(48,56,62,0.78)');
      strokeCircle(ctx, tx, ty, tr, 1.2, 'rgba(255,255,255,0.26)');
      fillCircle(ctx, tx - tr * 0.25, ty - tr * 0.25, tr * 0.32, 'rgba(255,255,255,0.12)');
    }

    // Solar panel or skylight.
    if (bw > 86 && bh > 54 && kind < 0.62) {
      const pw = Math.min(31, innerW * 0.45);
      const ph = Math.min(17, innerH * 0.3);
      const px = innerX + rng() * Math.max(1, innerW - pw);
      const py = innerY + rng() * Math.max(1, innerH - ph);
      ctx.fillStyle = p.isNight ? 'rgba(30,74,122,0.92)' : 'rgba(45,98,142,0.78)';
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = 'rgba(205,232,255,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
      ctx.beginPath();
      ctx.moveTo(px + pw / 3, py);
      ctx.lineTo(px + pw / 3, py + ph);
      ctx.moveTo(px + (pw * 2) / 3, py);
      ctx.lineTo(px + (pw * 2) / 3, py + ph);
      ctx.stroke();
    }

    // AC units / vents.
    const units = 1 + ((rng() * 3) | 0);
    for (let i = 0; i < units; i++) {
      const uw = 6 + rng() * 4;
      const uh = 5 + rng() * 3;
      const ux = innerX + rng() * Math.max(1, innerW - uw);
      const uy = innerY + rng() * Math.max(1, innerH - uh);
      ctx.fillStyle = 'rgba(226,232,233,0.52)';
      ctx.fillRect(ux, uy, uw, uh);
      ctx.strokeStyle = 'rgba(15,20,24,0.38)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(ux, uy, uw, uh);
    }
  }

  // Night: lit perimeter windows / signage strips (deterministic per cell).
  if (p.isNight) {
    const wrng = mulberry32(((bx * 73856093) ^ (by * 19349663)) >>> 0);
    const litColor = (r) => (r < 0.16 ? p.windowCool : (r < 0.72 ? p.windowLit : p.windowDark));
    const topCount = Math.max(1, Math.floor((rw - 12) / 15));
    for (let i = 0; i < topCount; i++) {
      const wx = rx + 7 + i * ((rw - 14) / topCount);
      const ww = Math.max(4, (rw - 14) / topCount - 5);
      ctx.fillStyle = litColor(wrng());
      ctx.fillRect(wx, ry + 2, ww, 3.2);
      ctx.fillStyle = litColor(wrng());
      ctx.fillRect(wx, ry + rh - 5.2, ww, 3.2);
    }
    const sideCount = Math.max(1, Math.floor((rh - 12) / 15));
    for (let i = 0; i < sideCount; i++) {
      const wy = ry + 7 + i * ((rh - 14) / sideCount);
      const wh = Math.max(4, (rh - 14) / sideCount - 5);
      ctx.fillStyle = litColor(wrng());
      ctx.fillRect(rx + 2, wy, 3.2, wh);
      ctx.fillStyle = litColor(wrng());
      ctx.fillRect(rx + rw - 5.2, wy, 3.2, wh);
    }
  }

  // Painted rooftop shop sign on larger buildings.
  if (bw >= 92 && bh >= 66 && rng() < 0.34) {
    const label = SHOP_SIGNS[cityState.signIndex % SHOP_SIGNS.length];
    cityState.signIndex++;
    ctx.save();
    ctx.fillStyle = p.signColor;
    ctx.font = '800 11px Bahnschrift, "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(bx + bw / 2, by + bh / 2);
    const textWidth = Math.min(bw - 24, ctx.measureText(label).width + 12);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    roundedPath(ctx, -textWidth / 2, -9, textWidth, 18, 4);
    ctx.fill();
    ctx.fillStyle = p.isNight ? 'rgba(255,232,180,0.9)' : p.signColor;
    ctx.fillText(label, 0, 0.5);
    ctx.restore();
  }
}

function paintCity(ctx, p) {
  // Visual-only rng: layout (which cells are parks / buildings) is fixed in CITY_LAYOUT.
  const rng = mulberry32(0xc17a9e01);
  const cityState = { signIndex: 0 };

  for (const cell of CITY_LAYOUT) {
    const { x, y } = cell;
    // Block slab.
    roundedPath(ctx, x - 4, y - 4, CELL + 8, CELL + 8, 13);
    ctx.fillStyle = p.block;
    ctx.fill();
    ctx.strokeStyle = p.blockEdge;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (cell.kind === 'park') {
      drawPark(ctx, x, y, p, rng);
    } else {
      for (const box of cell.boxes) {
        drawBuilding(ctx, box.x, box.y, box.w, box.h, p, rng, cityState);
      }
    }
  }
}

function getLampPositions() {
  const lamps = [];
  const add = (x, y) => {
    if (!nearPickupSpot(x, y, 26)) lamps.push({ x, y });
  };
  // Outer loop.
  for (const deg of [15, 75, 105, 165, 195, 255, 285, 345]) {
    const a = (deg * Math.PI) / 180;
    add(CENTER.x + Math.cos(a) * 996, CENTER.y + Math.sin(a) * 996);
  }
  // Four cardinal roads, both sides.
  const along = [432, 772, 1640, 1972, 2212];
  for (const v of along) {
    add(CENTER.x - 138, v); add(CENTER.x + 138, v);
    add(v, CENTER.y - 138); add(v, CENTER.y + 138);
  }
  return lamps;
}

function drawLamp(ctx, x, y, p) {
  if (p.isNight) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, 150);
    glow.addColorStop(0, p.lampGlow);
    glow.addColorStop(0.35, 'rgba(255,190,104,0.16)');
    glow.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 150, 0, TAU);
    ctx.fill();
  }
  fillCircle(ctx, x + 2, y + 3, 6, 'rgba(0,0,0,0.28)');
  fillCircle(ctx, x, y, 5.5, p.lampPost);
  fillCircle(ctx, x, y, 3.2, p.isNight ? '#ffe2a2' : 'rgba(238,236,220,0.8)');
}

function paintStreetTrees(ctx, p) {
  const rng = mulberry32(0x7ee5a11);

  // Roundabout, just outside the sidewalk ring.
  for (let q = 0; q < 4; q++) {
    for (const deg of [15, 37.5, 52.5, 75]) {
      const a = ((deg + q * 90) * Math.PI) / 180;
      const x = CENTER.x + Math.cos(a) * 409;
      const y = CENTER.y + Math.sin(a) * 409;
      if (!nearPickupSpot(x, y, 26)) drawTree(ctx, x, y, p, rng, 0.92 + rng() * 0.18);
    }
  }

  // Outer loop, just outside its sidewalk.
  for (let k = 0; k < 12; k++) {
    const a = ((15 + k * 30) * Math.PI) / 180;
    const x = CENTER.x + Math.cos(a) * 1003;
    const y = CENTER.y + Math.sin(a) * 1003;
    if (nearPickupSpot(x, y, 34)) continue;
    if (rng() < 0.14) continue;
    drawTree(ctx, x, y, p, rng, 0.95 + rng() * 0.2);
  }

  // Along cardinal roads, behind the sidewalks.
  const along = [120, 470, 540, 610, 680, 750, 1710, 1780, 1850, 1920, 2230, 2290];
  for (const v of along) {
    for (const side of [-1, 1]) {
      // N/S roads
      let x = CENTER.x + side * 146;
      if (!nearPickupSpot(x, v, 40) && rng() > 0.2) drawTree(ctx, x, v, p, rng, 0.9 + rng() * 0.22);
      // E/W roads
      let y = CENTER.y + side * 146;
      if (!nearPickupSpot(v, y, 40) && rng() > 0.2) drawTree(ctx, v, y, p, rng, 0.9 + rng() * 0.22);
    }
  }
}

function paintGround(ctx, p) {
  ctx.fillStyle = p.ground;
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  const rng = mulberry32(0x6a0d1234);
  ctx.fillStyle = p.groundSpeck;
  for (let i = 0; i < 1800; i++) {
    const x = rng() * WORLD.width;
    const y = rng() * WORLD.height;
    const s = 1 + rng() * 2.2;
    ctx.fillRect(x, y, s, s);
  }
}

function paintRoadNetwork(ctx, p) {
  const cx = CENTER.x;
  const cy = CENTER.y;
  const half = ROAD.halfWidth;
  const sw = ROAD.sidewalk;
  ctx.lineCap = 'butt';

  // --- Sidewalk layer (roads painted on top merge junctions cleanly). ---
  strokeCircle(ctx, cx, cy, OUTER_LOOP.radius, OUTER_LOOP.width + 2 * (sw + 3), p.sidewalkEdge);
  strokeCircle(ctx, cx, cy, OUTER_LOOP.radius, OUTER_LOOP.width + 2 * sw, p.sidewalk);

  ctx.fillStyle = p.sidewalkEdge;
  ctx.fillRect(cx - half - sw - 3, 0, (half + sw + 3) * 2, WORLD.height);
  ctx.fillRect(0, cy - half - sw - 3, WORLD.width, (half + sw + 3) * 2);
  ctx.fillStyle = p.sidewalk;
  ctx.fillRect(cx - half - sw, 0, (half + sw) * 2, WORLD.height);
  ctx.fillRect(0, cy - half - sw, WORLD.width, (half + sw) * 2);

  fillCircle(ctx, cx, cy, ROUNDABOUT.outerRadius + sw + 3, p.sidewalkEdge);
  fillCircle(ctx, cx, cy, ROUNDABOUT.outerRadius + sw, p.sidewalk);

  // --- Asphalt layer. ---
  ctx.fillStyle = p.road;
  ctx.fillRect(cx - half, 0, half * 2, WORLD.height);
  ctx.fillRect(0, cy - half, WORLD.width, half * 2);
  strokeCircle(ctx, cx, cy, OUTER_LOOP.radius, OUTER_LOOP.width, p.road);
  fillCircle(ctx, cx, cy, ROUNDABOUT.outerRadius, p.road);

  // Subtle worn edge lines.
  strokeCircle(ctx, cx, cy, ROUNDABOUT.outerRadius - 2.4, 2.4, p.roadEdge);
  const gap = Math.asin((half + sw + 8) / OUTER_LOOP.outerRadius);
  drawCircleArcs(ctx, cx, cy, OUTER_LOOP.innerRadius + 2.4, 2.4, p.roadEdge, gap);
  drawCircleArcs(ctx, cx, cy, OUTER_LOOP.outerRadius - 2.4, 2.4, p.roadEdge, gap);

  // Cardinal edge lines, broken at the roundabout and service loop.
  const vSegs = [[0, 213], [387, 796], [1604, 2013], [2187, 2400]];
  for (const [a, b] of vSegs) {
    ctx.fillStyle = p.roadEdge;
    ctx.fillRect(cx - half + 1.2, a, 2.4, b - a);
    ctx.fillRect(cx + half - 3.6, a, 2.4, b - a);
    ctx.fillRect(a, cy - half + 1.2, b - a, 2.4);
    ctx.fillRect(a, cy + half - 3.6, b - a, 2.4);
  }
}

function paintIsland(ctx, p) {
  const cx = CENTER.x;
  const cy = CENTER.y;
  const rng = mulberry32(0x15fa0d);

  // Kerb ring and lawn.
  fillCircle(ctx, cx, cy, ROUNDABOUT.islandRadius + 14.5, p.sidewalkEdge);
  fillCircle(ctx, cx, cy, ROUNDABOUT.islandRadius + 11, p.sidewalk);
  fillCircle(ctx, cx, cy, ROUNDABOUT.islandRadius, p.lawnDark);
  fillCircle(ctx, cx, cy, ROUNDABOUT.islandRadius - 5, p.lawn);
  strokeCircle(ctx, cx, cy, 184, 1.6, 'rgba(255,255,255,0.07)');
  strokeCircle(ctx, cx, cy, 128, 1.4, 'rgba(255,255,255,0.05)');

  // Central plaza.
  fillCircle(ctx, cx, cy, 121, p.plazaEdge);
  fillCircle(ctx, cx, cy, 117, p.plaza);

  // Eight radial footpaths (between the trees).
  ctx.strokeStyle = p.path;
  ctx.lineWidth = 9;
  ctx.lineCap = 'butt';
  for (let k = 0; k < 8; k++) {
    const a = ((22.5 + k * 45) * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 114, cy + Math.sin(a) * 114);
    ctx.lineTo(cx + Math.cos(a) * 171, cy + Math.sin(a) * 171);
    ctx.stroke();
  }

  // Ring footpath.
  strokeCircle(ctx, cx, cy, 176, 13, p.plazaEdge);
  strokeCircle(ctx, cx, cy, 176, 10, p.path);

  // Trees on the lawn.
  for (let k = 0; k < 8; k++) {
    const a = (k * 45 * Math.PI) / 180;
    const tx = cx + Math.cos(a) * 146;
    const ty = cy + Math.sin(a) * 146;
    drawTree(ctx, tx, ty, p, rng, 1.1);
  }

  // --- Roundabout fountain / monument ---
  fillCircle(ctx, cx, cy, 91, 'rgba(0,0,0,0.22)');
  fillCircle(ctx, cx, cy, 88, p.plazaEdge);
  fillCircle(ctx, cx, cy, 84, p.stone);

  const water = ctx.createRadialGradient(cx - 16, cy - 20, 6, cx, cy, 76);
  water.addColorStop(0, p.fountainLight);
  water.addColorStop(0.6, p.fountain);
  water.addColorStop(1, p.stone);
  ctx.fillStyle = water;
  ctx.beginPath();
  ctx.arc(cx, cy, 76, 0, TAU);
  ctx.fill();
  strokeCircle(ctx, cx, cy, 76, 3, p.stoneLight);

  // Ripples.
  strokeCircle(ctx, cx, cy, 63, 1.4, p.waterLine);
  ctx.save();
  ctx.strokeStyle = p.waterLine;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([9, 8]);
  ctx.beginPath();
  ctx.arc(cx, cy, 50, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Fountain jets around the pedestal.
  ctx.strokeStyle = p.waterLine;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  for (let k = 0; k < 8; k++) {
    const a = (k * 45 + 22.5) * (Math.PI / 180);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 36, cy + Math.sin(a) * 36);
    ctx.lineTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
    ctx.stroke();
    fillCircle(ctx, cx + Math.cos(a) * 55, cy + Math.sin(a) * 55, 2.2, p.waterLine);
  }
  fillCircle(ctx, cx, cy, 39, 'rgba(0,0,0,0.18)');

  // Monument pedestal with the medical cross.
  fillCircle(ctx, cx, cy, 36, p.plazaEdge);
  fillCircle(ctx, cx, cy, 33, p.stoneLight);
  fillCircle(ctx, cx, cy, 27, '#f8f6ef');
  ctx.fillStyle = p.crossRed;
  roundedPath(ctx, cx - 15, cy - 4.5, 30, 9, 2);
  ctx.fill();
  roundedPath(ctx, cx - 4.5, cy - 15, 9, 30, 2);
  ctx.fill();

  // Curved label on the lawn.
  drawArcText(
    ctx, 'AIMZ CIRCLE', cx, cy, 187.5, -Math.PI / 2, 0.103,
    '800 15px Bahnschrift, "Arial Narrow", Arial, sans-serif', p.stoneLight,
  );

  // Small flower tufts along the lawn edge.
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * TAU + 0.05;
    const r = 189 + (k % 2) * 2.5;
    const fx = cx + Math.cos(a) * r;
    const fy = cy + Math.sin(a) * r;
    fillCircle(ctx, fx, fy, 1.5, k % 3 === 0 ? 'rgba(255,205,95,0.75)' : 'rgba(255,255,255,0.28)');
  }
}

function paintMarkings(ctx, p) {
  const cx = CENTER.x;
  const cy = CENTER.y;
  const half = ROAD.halfWidth;

  // Roundabout lane divider + yellow inner edge.
  drawDashedCircle(ctx, cx, cy, 295, 40, 0.46, 3.2, p.laneWhite, 0);
  strokeCircle(ctx, cx, cy, 206.5, 2.6, p.laneYellow);

  // Outer loop centre dashes, broken where the cardinal roads cross.
  drawDashedCircle(
    ctx, cx, cy, OUTER_LOOP.radius, 58, 0.42, 3.2, p.laneWhite, 0.02,
    (a) => angleNearCardinal(a, 0.152),
  );

  // Cardinal road centre dashes between junctions.
  const segs = [[78, 190], [414, 786], [1614, 1986], [2210, 2322]];
  for (const [a, b] of segs) {
    drawDashedLine(ctx, cx, a, cx, b, 24, 20, 4, p.laneWhite);
    drawDashedLine(ctx, a, cy, b, cy, 24, 20, 4, p.laneWhite);
  }

  // Zebra crossings on the four roundabout approaches.
  drawCrosswalkNS(ctx, cx - half + 7, cx + half - 7, 762, 36, p.laneWhite);
  drawCrosswalkNS(ctx, cx - half + 7, cx + half - 7, 1602, 36, p.laneWhite);
  drawCrosswalkEW(ctx, 762, cy - half + 7, cy + half - 7, 36, p.laneWhite);
  drawCrosswalkEW(ctx, 1602, cy - half + 7, cy + half - 7, 36, p.laneWhite);

  // Direction arrows on the cardinal roads.
  drawRoadArrow(ctx, cx - 52, 706, -Math.PI / 2, p.laneWhite, 0.95);
  drawRoadArrow(ctx, cx + 52, 452, Math.PI / 2, p.laneWhite, 0.95);
  drawRoadArrow(ctx, cx + 52, 1696, Math.PI / 2, p.laneWhite, 0.95);
  drawRoadArrow(ctx, cx - 52, 1940, -Math.PI / 2, p.laneWhite, 0.95);
  drawRoadArrow(ctx, 1660, cy - 52, 0, p.laneWhite, 0.95);
  drawRoadArrow(ctx, 1660, cy + 52, Math.PI, p.laneWhite, 0.95);
  drawRoadArrow(ctx, 752, cy - 52, 0, p.laneWhite, 0.95);
  drawRoadArrow(ctx, 752, cy + 52, Math.PI, p.laneWhite, 0.95);

  // Clockwise arrows on the outer loop and roundabout.
  for (const deg of [20, 70, 110, 160, 200, 250, 290, 340]) {
    const a = (deg * Math.PI) / 180;
    drawRoadArrow(
      ctx, cx + Math.cos(a) * OUTER_LOOP.radius, cy + Math.sin(a) * OUTER_LOOP.radius,
      a + Math.PI / 2, p.laneFaint, 0.86,
    );
  }
  for (const deg of [45, 135, 225, 315]) {
    const a = (deg * Math.PI) / 180;
    drawRoadArrow(
      ctx, cx + Math.cos(a) * 295, cy + Math.sin(a) * 295,
      a + Math.PI / 2, p.laneFaint, 0.84,
    );
  }

  // Large painted destination labels.
  const font = '800 16px Bahnschrift, "Arial Narrow", Arial, sans-serif';
  drawPaintedLabel(ctx, 'TO EENA MARKET / DILLY HAAT', cx, 582, -Math.PI / 2, font, p.paintText, p.road);
  drawPaintedLabel(ctx, 'TO GREEN PERK / HOWZ KHAS', cx, 1810, Math.PI / 2, font, p.paintText, p.road);
  drawPaintedLabel(ctx, 'RANG ROAD: LAPTOP NAGAR / MOONCHAND', 1842, cy, 0, font, p.paintText, p.road);
  drawPaintedLabel(ctx, 'RANG ROAD: SAFDARJUNK / DHAULA KAUN', 570, cy, 0, font, p.paintText, p.road);

  // Small labels along the outer service loop.
  const loopFont = '800 12px Bahnschrift, "Arial Narrow", Arial, sans-serif';
  for (const deg of [45, 135, 225, 315]) {
    const a = (deg * Math.PI) / 180;
    const x = cx + Math.cos(a) * OUTER_LOOP.radius;
    const y = cy + Math.sin(a) * OUTER_LOOP.radius;
    let rot = a + Math.PI / 2;
    if (Math.cos(rot) < 0) rot += Math.PI;
    drawPaintedLabel(ctx, 'RANG ROAD SERVICE LOOP', x, y, rot, loopFont, p.paintText);
  }
}

function paintWorld(ctx, p) {
  paintGround(ctx, p);
  paintCity(ctx, p);
  paintRoadNetwork(ctx, p);
  paintMarkings(ctx, p);
  paintIsland(ctx, p);
  paintStreetTrees(ctx, p);

  // Night fountain glow.
  if (p.isNight) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const glow = ctx.createRadialGradient(CENTER.x, CENTER.y, 20, CENTER.x, CENTER.y, 190);
    glow.addColorStop(0, 'rgba(96, 204, 236, 0.34)');
    glow.addColorStop(0.55, 'rgba(58, 140, 190, 0.12)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(CENTER.x, CENTER.y, 190, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  for (const lamp of getLampPositions()) drawLamp(ctx, lamp.x, lamp.y, p);
}

// ---------------------------------------------------------------------------
// Dynamic DMARC barricades (drawn over the baked map so their beacons blink)
// ---------------------------------------------------------------------------

export function drawBarricades(ctx, time = 0, options = {}) {
  const { potato = false, reducedMotion = false } = options;
  const L = BARRICADE.length;
  const T = BARRICADE.thickness;

  for (let i = 0; i < BARRICADES.length; i++) {
    const b = BARRICADES[i];
    ctx.save();
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
    if (!b.horizontal) ctx.rotate(Math.PI / 2);
    ctx.lineJoin = 'round';

    // Drop shadow.
    roundedPath(ctx, -L / 2 + 4, -T / 2 + 6, L, T, 7);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fill();

    // Body.
    roundedPath(ctx, -L / 2, -T / 2, L, T, 7);
    ctx.fillStyle = '#f2eee2';
    ctx.fill();
    ctx.strokeStyle = '#123a73';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Diagonal yellow/black warning stripes, clipped to the rounded body.
    ctx.save();
    roundedPath(ctx, -L / 2 + 2.5, -T / 2 + 2.5, L - 5, T - 5, 5);
    ctx.clip();

    const sw = 22;
    const slant = T - 4;
    let stripe = 0;
    for (let x = -L / 2 - 42; x < L / 2 + 20; x += sw, stripe++) {
      ctx.fillStyle = stripe % 2 === 0 ? '#ffcc33' : '#202b36';
      ctx.beginPath();
      ctx.moveTo(x + slant, -T / 2);
      ctx.lineTo(x + sw + slant, -T / 2);
      ctx.lineTo(x + sw, T / 2);
      ctx.lineTo(x, T / 2);
      ctx.closePath();
      ctx.fill();
    }

    // Blue DMARC end caps.
    ctx.fillStyle = '#15519e';
    ctx.fillRect(-L / 2 - 2, -T / 2, 30, T);
    ctx.fillRect(L / 2 - 28, -T / 2, 30, T);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const ex of [-L / 2 + 12, L / 2 - 12]) {
      ctx.beginPath();
      ctx.moveTo(ex - 4, -8);
      ctx.lineTo(ex + 4, 0);
      ctx.lineTo(ex - 4, 8);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Stencil plate.
    roundedPath(ctx, -113, -12.5, 226, 25, 5);
    ctx.fillStyle = 'rgba(10, 20, 34, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 12.5px Bahnschrift, "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WORK IN PROGRESS - DMARC', 0, 0.5);
    ctx.restore();

    // Four blinking amber corner beacons.
    const lights = [
      [-L / 2 + 12, -T / 2 + 8],
      [L / 2 - 12, -T / 2 + 8],
      [-L / 2 + 12, T / 2 - 8],
      [L / 2 - 12, T / 2 - 8],
    ];
    for (let k = 0; k < lights.length; k++) {
      const [lx, ly] = lights[k];
      const on = reducedMotion
        ? true
        : Math.sin(time * 0.006 + i * 1.73 + k * 1.45) > -0.1;
      if (on) {
        if (!potato) {
          const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, 24);
          glow.addColorStop(0, 'rgba(255, 183, 24, 0.65)');
          glow.addColorStop(1, 'rgba(255, 183, 24, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(lx, ly, 24, 0, TAU);
          ctx.fill();
        }
        fillCircle(ctx, lx, ly, 5.1, '#ffb300');
        fillCircle(ctx, lx, ly, 2.7, '#fff3ab');
      } else {
        fillCircle(ctx, lx, ly, 4.3, '#775516');
      }
    }

    ctx.restore();
  }
}
