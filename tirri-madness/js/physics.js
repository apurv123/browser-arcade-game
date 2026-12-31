// Movement, collisions and combat resolution.

import {
  RICKSHAW, WORLD, CENTER, ROUNDABOUT, BARRICADE, OFFROAD, KICK, PASSENGER,
  COMBO, SCRAPE, CIVILIAN, SHIFTS, TAU, RIVAL, LEAF, POLICE, LIMITS, PEDESTRIAN, EXPLOSION, BUILDING,
} from './constants.js';
import {
  BARRICADES, BUILDINGS, isOnRoad, PICKUP_SPOTS, WAYPOINT_ROUTES, nearestWaypointIndex, LEAF_SPOTS,
  DROPOFF_SPOTS, PEDESTRIAN_ROUTES, ROAD_NODES, nearestRoadNodeIndex, planRandomPatrolPath,
  pickPoliceSpawnNode,
} from './map.js';
import {
  Passenger, DropoffBeacon, CivilianCar, Rickshaw, Leaf, PoliceVan, Pedestrian,
} from './entities.js';

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function maxForwardSpeed(vehicle) {
  const boost = vehicle.isPlayer && vehicle.highTimer > 0 ? RICKSHAW.highMaxSpeedScale : 1;
  return (vehicle.maxSpeed || RICKSHAW.maxSpeed) * boost;
}

/**
 * Reflect a vehicle's velocity against a collision normal pointing away from
 * the obstacle. Normal component is multiplied by `bounce` (e.g. -0.4);
 * tangential velocity is preserved and stored as (vx, vy).
 */
export function reflectVelocity(vehicle, nx, ny, bounce) {
  const fx = Math.cos(vehicle.angle);
  const fy = Math.sin(vehicle.angle);
  const ivx = vehicle.vx || 0;
  const ivy = vehicle.vy || 0;
  let vx = fx * vehicle.speed + ivx;
  let vy = fy * vehicle.speed + ivy;

  const vn = vx * nx + vy * ny;
  if (vn >= 0) return false; // already separating

  // bounce is negative (e.g. -0.4): the normal velocity becomes bounce * vn.
  const j = -(1 - bounce) * vn;
  vx += nx * j;
  vy += ny * j;

  const rawForward = vx * fx + vy * fy;
  const lateralX = vx - fx * rawForward;
  const lateralY = vy - fy * rawForward;

  const maxF = maxForwardSpeed(vehicle);
  vehicle.speed = clamp(rawForward, -RICKSHAW.reverseMaxSpeed, maxF);
  vehicle.vx = lateralX;
  vehicle.vy = lateralY;
  return true;
}

/**
 * Push a bounding circle out of an AABB along the shortest axis.
 * Returns { nx, ny, penetration } with normal pointing toward the circle,
 * or null when there is no overlap.
 */
export function circleVsAabb(x, y, r, box) {
  const closestX = clamp(x, box.x, box.x + box.w);
  const closestY = clamp(y, box.y, box.y + box.h);
  const dx = x - closestX;
  const dy = y - closestY;
  if (dx * dx + dy * dy > r * r) return null;

  const left = (x + r) - box.x;
  const right = (box.x + box.w) - (x - r);
  const top = (y + r) - box.y;
  const bottom = (box.y + box.h) - (y - r);
  if (left <= 0 || right <= 0 || top <= 0 || bottom <= 0) return null;

  const min = Math.min(left, right, top, bottom);
  if (min === left) return { nx: -1, ny: 0, penetration: left };
  if (min === right) return { nx: 1, ny: 0, penetration: right };
  if (min === top) return { nx: 0, ny: -1, penetration: top };
  return { nx: 0, ny: 1, penetration: bottom };
}

/** Resolve a vehicle against every DMARC barricade. Returns number of hits. */
export function resolveBarricadeCollisions(vehicle) {
  let hits = 0;
  for (const box of BARRICADES) {
    const hit = circleVsAabb(vehicle.x, vehicle.y, vehicle.radius, box);
    if (!hit) continue;
    vehicle.x += hit.nx * hit.penetration;
    vehicle.y += hit.ny * hit.penetration;
    reflectVelocity(vehicle, hit.nx, hit.ny, BARRICADE.bounce);
    hits++;
  }
  return hits;
}

/**
 * Contact between a bounding circle and a building AABB.
 * Returns { nx, ny, penetration } with the normal pointing out of the
 * building (true closest-point normal, diagonal at corners), or null.
 */
export function buildingContact(x, y, r, box) {
  const insideX = x >= box.x && x <= box.x + box.w;
  const insideY = y >= box.y && y <= box.y + box.h;
  if (insideX && insideY) {
    const left = x - box.x;
    const right = box.x + box.w - x;
    const top = y - box.y;
    const bottom = box.y + box.h - y;
    const min = Math.min(left, right, top, bottom);
    if (min === left) return { nx: -1, ny: 0, penetration: left + r };
    if (min === right) return { nx: 1, ny: 0, penetration: right + r };
    if (min === top) return { nx: 0, ny: -1, penetration: top + r };
    return { nx: 0, ny: 1, penetration: bottom + r };
  }
  const closestX = clamp(x, box.x, box.x + box.w);
  const closestY = clamp(y, box.y, box.y + box.h);
  const dx = x - closestX;
  const dy = y - closestY;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return null;
  const dist = Math.sqrt(d2);
  return { nx: dx / dist, ny: dy / dist, penetration: r - dist };
}

/**
 * Push a vehicle out of every solid building it overlaps and reflect its
 * velocity. Buildings are never permeable; returns the strongest contact of
 * this frame as { nx, ny, closing, box } (closing = pre-bounce normal speed
 * toward the wall in px/s), or null when the vehicle touched no building.
 */
export function resolveBuildingCollisions(vehicle) {
  const r = vehicle.radius;
  let strongest = null;
  for (const box of BUILDINGS) {
    if (vehicle.x + r < box.x || vehicle.x - r > box.x + box.w
      || vehicle.y + r < box.y || vehicle.y - r > box.y + box.h) continue;
    const hit = buildingContact(vehicle.x, vehicle.y, r, box);
    if (!hit) continue;
    vehicle.x += hit.nx * hit.penetration;
    vehicle.y += hit.ny * hit.penetration;
    const vx = Math.cos(vehicle.angle) * vehicle.speed + (vehicle.vx || 0);
    const vy = Math.sin(vehicle.angle) * vehicle.speed + (vehicle.vy || 0);
    const closing = Math.max(0, -(vx * hit.nx + vy * hit.ny));
    reflectVelocity(vehicle, hit.nx, hit.ny, BUILDING.bounce);
    if (!strongest || closing > strongest.closing) {
      strongest = { nx: hit.nx, ny: hit.ny, closing, box };
    }
  }
  return strongest;
}

/** Keep vehicles outside the central island (r = 200). */
export function resolveIslandCollision(vehicle) {
  const dx = vehicle.x - CENTER.x;
  const dy = vehicle.y - CENTER.y;
  const dist = Math.hypot(dx, dy);
  const limit = ROUNDABOUT.islandRadius + vehicle.radius;
  if (dist >= limit) return false;
  const nx = dist > 0.0001 ? dx / dist : 1;
  const ny = dist > 0.0001 ? dy / dist : 0;
  const penetration = limit - dist;
  vehicle.x += nx * penetration;
  vehicle.y += ny * penetration;
  reflectVelocity(vehicle, nx, ny, BARRICADE.bounce);
  return true;
}

function resolveWorldBounds(vehicle) {
  const pad = 20 + vehicle.radius;
  let nx = 0;
  let ny = 0;
  if (vehicle.x < pad) { vehicle.x = pad; nx = 1; }
  else if (vehicle.x > WORLD.width - pad) { vehicle.x = WORLD.width - pad; nx = -1; }
  if (vehicle.y < pad) { vehicle.y = pad; ny = 1; }
  else if (vehicle.y > WORLD.height - pad) { vehicle.y = WORLD.height - pad; ny = -1; }
  if (nx !== 0 || ny !== 0) reflectVelocity(vehicle, nx, ny, BARRICADE.bounce);
  return nx !== 0 || ny !== 0;
}

/**
 * All static collision for a vehicle after it has been integrated.
 * Returns { hits, wallHit } where wallHit is the strongest building contact
 * (or null) so callers can turn it into crash events / passenger ejections.
 */
export function resolveStaticCollisions(vehicle) {
  let hits = 0;
  hits += resolveBarricadeCollisions(vehicle);
  const wallHit = resolveBuildingCollisions(vehicle);
  if (wallHit) hits++;
  if (resolveIslandCollision(vehicle)) hits++;
  resolveWorldBounds(vehicle);
  return { hits, wallHit };
}

/**
 * Player building crash: never awards points. A real impact off a wall
 * registers once per cooldown, shakes the camera, breaks the combo on hard
 * hits and throws a carried fare out to a scream + bright red puddle.
 */
function handlePlayerBuildingHit(game, player, wallHit) {
  if (!game || !wallHit) return;
  if (wallHit.closing < BUILDING.impactSpeed) return;
  if ((player.wallCooldown || 0) > 0) return;
  player.wallCooldown = BUILDING.cooldown;
  const hard = wallHit.closing >= BUILDING.hardImpactSpeed;
  // Contact point on the wall side of the rickshaw.
  const ex = clamp(player.x - wallHit.nx * (player.radius + 4), 20, WORLD.width - 20);
  const ey = clamp(player.y - wallHit.ny * (player.radius + 4), 20, WORLD.height - 20);
  game.wallCrashes = (game.wallCrashes || 0) + 1;
  let ejected = false;
  if (player.hasPassenger && wallHit.closing >= BUILDING.ejectSpeed) {
    ejectPassenger(game, player, wallHit);
    ejected = true;
  }
  if (hard) {
    resetCombo(game);
    game.shakeTimer = Math.max(game.shakeTimer || 0, SCRAPE.slamShake);
    game.shakeStrength = Math.max(game.shakeStrength || 0, 1.15);
  }
  game.events.push({
    type: 'wallCrash',
    by: 'player',
    x: ex,
    y: ey,
    closing: wallHit.closing,
    hard,
    ejected,
  });
}

/**
 * Rival building crash: bounce (already applied), spin out on a hard hit,
 * and knock a carried fare out to a scream + red puddle. No points.
 */
function handleRivalBuildingHit(game, rival, wallHit) {
  if (!wallHit || wallHit.closing < BUILDING.impactSpeed) return;
  if ((rival.wallCooldown || 0) > 0) return;
  rival.wallCooldown = BUILDING.cooldown;
  const hard = wallHit.closing >= BUILDING.hardImpactSpeed;
  const ex = clamp(rival.x - wallHit.nx * (rival.radius + 4), 20, WORLD.width - 20);
  const ey = clamp(rival.y - wallHit.ny * (rival.radius + 4), 20, WORLD.height - 20);
  rival.spinOutTimer = Math.max(rival.spinOutTimer || 0, BUILDING.rivalStun);
  rival.spinDirection = Math.random() < 0.5 ? -1 : 1;
  let ejected = false;
  if (rival.hasPassenger && wallHit.closing >= BUILDING.rivalEjectSpeed) {
    const tx = clamp(rival.x + wallHit.nx * 30, 30, WORLD.width - 30);
    const ty = clamp(rival.y + wallHit.ny * 30, 30, WORLD.height - 30);
    rival.hasPassenger = false;
    rival.passengerLook = null;
    addPuddle(game, tx, ty, EXPLOSION.passengerPuddleRadius * (0.92 + Math.random() * 0.2));
    spawnBloodSplatter(game, tx, ty, 10);
    game.events.push({ type: 'passengerEjected', x: tx, y: ty, by: 'rival' });
    ejected = true;
  }
  if (hard) {
    const dx = rival.x - game.player.x;
    const dy = rival.y - game.player.y;
    if (dx * dx + dy * dy < 420 * 420) {
      game.shakeTimer = Math.max(game.shakeTimer || 0, BUILDING.rivalShake);
      game.shakeStrength = Math.max(game.shakeStrength || 0, 0.8);
    }
  }
  game.wallCrashes = (game.wallCrashes || 0) + 1;
  game.events.push({
    type: 'wallCrash',
    by: 'rival',
    x: ex,
    y: ey,
    closing: wallHit.closing,
    hard,
    ejected,
  });
}

/** Arcade tirri movement (spec 3.1). */
export function updatePlayer(player, input, dt, game = null) {
  const forward = input.isDown('forward');
  const backward = input.isDown('backward');
  const steerInput = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);

  const high = player.isPlayer && player.highTimer > 0;
  const accelScale = high ? RICKSHAW.highMaxSpeedScale : 1;
  if (forward) player.speed += player.accel * accelScale * dt;
  if (backward) player.speed -= player.accel * RICKSHAW.reverseAccelScale * dt;

  // Natural friction: speed *= 0.25^dt.
  player.speed *= Math.pow(RICKSHAW.frictionBase, dt);

  const maxForward = maxForwardSpeed(player);
  const maxReverse = RICKSHAW.reverseMaxSpeed;
  player.speed = clamp(player.speed, -maxReverse, maxForward);

  if (Math.abs(player.speed) > 2 && steerInput !== 0) {
    const speedFactor = Math.min(Math.abs(player.speed) / 80, 1);
    player.angle += steerInput * player.turnSpeed * dt * speedFactor * Math.sign(player.speed);
  }

  // Green Leaf high: sine steering wobble sin(now/180) * 1.1 rad/s.
  if (high) {
    player.angle += Math.sin(performance.now() / RICKSHAW.highWobblePeriodMs) * RICKSHAW.highWobbleAmp * dt;
  }

  player.x += Math.cos(player.angle) * player.speed * dt + player.vx * dt;
  player.y += Math.sin(player.angle) * player.speed * dt + player.vy * dt;

  // Off-road (city blocks / plazas) is slow going.
  if (!isOnRoad(player.x, player.y)) {
    player.speed *= Math.pow(OFFROAD.frictionBase, dt);
    player.speed = clamp(player.speed, -OFFROAD.maxSpeed, OFFROAD.maxSpeed);
  }

  // Knockback impulses fade quickly.
  const decay = Math.exp(-KICK.knockbackDecay * dt);
  player.vx *= decay;
  player.vy *= decay;

  const { wallHit } = resolveStaticCollisions(player);
  if (wallHit) handlePlayerBuildingHit(game, player, wallHit);
  player.offRoad = !isOnRoad(player.x, player.y);

  // Timers that tick every frame the player is alive.
  if (player.wallCooldown > 0) player.wallCooldown = Math.max(0, player.wallCooldown - dt);
  if (player.kickCooldown > 0) player.kickCooldown = Math.max(0, player.kickCooldown - dt);
  if (player.kickFlash > 0) player.kickFlash = Math.max(0, player.kickFlash - dt);
}

// ---------------------------------------------------------------------------
// Passengers: 3 waiting max, pickup (+100), drop-off beacon (+300 x shift)
// ---------------------------------------------------------------------------

export function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Spawn one waiting passenger at a free curb spot. Returns it or null. */
export function spawnWaitingPassenger(game, minPlayerDist = 260) {
  const { waitingPassengers, player } = game;
  if (waitingPassengers.length >= PASSENGER.maxWaiting) return null;
  const occupied = new Set(waitingPassengers.map((p) => p.spotId));
  const candidates = PICKUP_SPOTS.filter((spot) => {
    if (occupied.has(spot.id)) return false;
    if (minPlayerDist > 0 && distance(spot.x, spot.y, player.x, player.y) < minPlayerDist) return false;
    for (const other of waitingPassengers) {
      if (distance(spot.x, spot.y, other.x, other.y) < 210) return false;
    }
    return true;
  });
  if (candidates.length === 0) return null;

  const spot = candidates[Math.floor(Math.random() * candidates.length)];
  const passenger = new Passenger(
    spot.x, spot.y, Math.floor(Math.random() * 5), spot.id,
  );
  passenger.phase = Math.random() * Math.PI * 2;
  waitingPassengers.push(passenger);
  return passenger;
}

export function fillWaitingPassengers(game) {
  let guard = 0;
  while (game.waitingPassengers.length < PASSENGER.maxWaiting && guard < 20) {
    if (!spawnWaitingPassenger(game)) break;
    guard++;
  }
}

/** Put the single drop-off beacon at a random curb anywhere on the map, on either side of any road. */
export function spawnDropoffBeacon(game, fromX, fromY) {
  const pickupAngle = Math.atan2(fromY - CENTER.y, fromX - CENTER.x);
  // Never dump the fare right where they were picked up: prefer a spot at least a short drive away.
  let candidates = DROPOFF_SPOTS.filter((spot) => distance(spot.x, spot.y, fromX, fromY) >= 280);
  if (candidates.length === 0) {
    candidates = DROPOFF_SPOTS.filter(
      (spot) => distance(spot.x, spot.y, fromX, fromY) >= PASSENGER.dropoffRadius + 40,
    );
  }
  if (candidates.length === 0) candidates = DROPOFF_SPOTS;
  const spot = candidates[Math.floor(Math.random() * candidates.length)];
  const beacon = new DropoffBeacon(spot.x, spot.y, pickupAngle);
  beacon.spotId = spot.id;
  beacon.kind = spot.kind;
  game.beacon = beacon;
  return beacon;
}

export function updatePassengerLoop(game, dt) {
  const { player, waitingPassengers, events } = game;
  game.passengerSpawnTimer = Math.max(0, (game.passengerSpawnTimer || 0) - dt);

  for (const p of waitingPassengers) p.age += dt;
  if (game.beacon) game.beacon.age += dt;

  // Keep waiting spots topped up (brief timer lets a pickup replacement pop in).
  if (waitingPassengers.length < PASSENGER.maxWaiting && game.passengerSpawnTimer <= 0) {
    const added = spawnWaitingPassenger(game);
    if (!added) game.passengerSpawnTimer = 0.6;
  }

  if (!player.hasPassenger) {
    // Pick up the nearest waiting passenger within 50 px.
    let best = null;
    let bestDist = PASSENGER.pickupRadius;
    for (const p of waitingPassengers) {
      const d = distance(player.x, player.y, p.x, p.y);
      if (d <= bestDist) { best = p; bestDist = d; }
    }
    if (best) {
      const idx = waitingPassengers.indexOf(best);
      if (idx >= 0) waitingPassengers.splice(idx, 1);
      player.hasPassenger = true;
      player.passengerLook = best.look;
      game.score += PASSENGER.pickupPoints;
      events.push({
        type: 'pickup',
        x: best.x,
        y: best.y,
        points: PASSENGER.pickupPoints,
      });
      spawnDropoffBeacon(game, best.x, best.y);
      game.passengerSpawnTimer = 0.35;
    }
    return;
  }

  // Carrying a passenger: make sure a beacon exists, then test drop-off.
  if (!game.beacon) spawnDropoffBeacon(game, player.x, player.y);
  const beacon = game.beacon;
  if (beacon && distance(player.x, player.y, beacon.x, beacon.y) <= PASSENGER.dropoffRadius) {
    const points = PASSENGER.dropoffPoints * game.shiftLevel;
    game.score += points;
    events.push({
      type: 'dropoff',
      x: beacon.x,
      y: beacon.y,
      points,
      shiftLevel: game.shiftLevel,
    });
    player.hasPassenger = false;
    player.passengerLook = null;
    game.beacon = null;
  }
}

// ---------------------------------------------------------------------------
// AI helpers: waypoint loops
// ---------------------------------------------------------------------------

export function normalizeAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

export function shiftConfigFor(level) {
  return SHIFTS[Math.max(0, Math.min(SHIFTS.length - 1, (level || 1) - 1))];
}

/** Advance a loop-following vehicle toward its next waypoint. */
export function steerAlongWaypoints(vehicle, dt, { arriveRadius = 30, snap = false } = {}) {
  const route = vehicle.route;
  if (!route || route.length === 0) return;
  let target = route[vehicle.waypointIndex % route.length];
  let dx = target.x - vehicle.x;
  let dy = target.y - vehicle.y;
  let dist = Math.hypot(dx, dy);
  if (dist < arriveRadius) {
    vehicle.waypointIndex = (vehicle.waypointIndex + 1) % route.length;
    target = route[vehicle.waypointIndex];
    dx = target.x - vehicle.x;
    dy = target.y - vehicle.y;
    dist = Math.hypot(dx, dy);
  }
  const desired = Math.atan2(dy, dx);
  const diff = normalizeAngle(desired - vehicle.angle);
  if (snap) {
    vehicle.angle = desired;
  } else {
    const maxTurn = (vehicle.turnSpeed || CIVILIAN.turnSpeed) * dt;
    vehicle.angle = normalizeAngle(vehicle.angle + clamp(diff, -maxTurn, maxTurn));
  }

  const targetSpeed = vehicle.targetSpeed ?? CIVILIAN.baseSpeed;
  const accel = vehicle.accel || CIVILIAN.accel;
  const dv = targetSpeed - vehicle.speed;
  // Vehicles yielding to a pedestrian brake noticeably harder than normal coasting.
  const brakeRate = targetSpeed <= 0 ? accel * 3.2 : accel * 1.6;
  vehicle.speed += clamp(dv, -brakeRate * dt, accel * dt);
  if (targetSpeed <= 0 && vehicle.speed < 1.5) vehicle.speed = 0;

  vehicle.x += Math.cos(vehicle.angle) * vehicle.speed * dt + (vehicle.vx || 0) * dt;
  vehicle.y += Math.sin(vehicle.angle) * vehicle.speed * dt + (vehicle.vy || 0) * dt;

  const decay = Math.exp(-3.2 * dt);
  vehicle.vx = (vehicle.vx || 0) * decay;
  vehicle.vy = (vehicle.vy || 0) * decay;
}

/**
 * Soft chase: blend the waypoint heading with a heading toward the target,
 * weighted by chaseFactor (0 = pure patrol, 1 = direct pursuit).
 */
export function steerTowardWithChase(vehicle, target, chaseFactor, dt) {
  const route = vehicle.route;
  if (!route || route.length === 0) return;
  let wp = route[vehicle.waypointIndex % route.length];
  let dx = wp.x - vehicle.x;
  let dy = wp.y - vehicle.y;
  if (Math.hypot(dx, dy) < 34) {
    vehicle.waypointIndex = (vehicle.waypointIndex + 1) % route.length;
    wp = route[vehicle.waypointIndex];
  }
  const chaseAngle = Math.atan2(target.y - vehicle.y, target.x - vehicle.x);
  const chaseDist = Math.hypot(target.x - vehicle.x, target.y - vehicle.y);
  const pathAngle = Math.atan2(wp.y - vehicle.y, wp.x - vehicle.x);
  const blend = chaseDist < 200 ? clamp(chaseFactor, 0, 1) : 0;
  const desired = pathAngle + normalizeAngle(chaseAngle - pathAngle) * blend;

  const diff = normalizeAngle(desired - vehicle.angle);
  const maxTurn = (vehicle.turnSpeed || 2.1) * dt;
  vehicle.angle = normalizeAngle(vehicle.angle + clamp(diff, -maxTurn, maxTurn));

  const targetSpeed = vehicle.targetSpeed ?? 150;
  const dv = targetSpeed - vehicle.speed;
  vehicle.speed += clamp(dv, -vehicle.accel * 1.8 * dt, vehicle.accel * dt);
  vehicle.x += Math.cos(vehicle.angle) * vehicle.speed * dt + (vehicle.vx || 0) * dt;
  vehicle.y += Math.sin(vehicle.angle) * vehicle.speed * dt + (vehicle.vy || 0) * dt;
  vehicle.vx = (vehicle.vx || 0) * Math.exp(-3.5 * dt);
  vehicle.vy = (vehicle.vy || 0) * Math.exp(-3.5 * dt);
}

// ---------------------------------------------------------------------------
// Oriented-box overlap (SAT) used for car scraping
// ---------------------------------------------------------------------------

const CAR_DIMS = [[58, 35], [66, 38], [72, 40]];

export function carDimensions(car) {
  return CAR_DIMS[(car.variant || 0) % CAR_DIMS.length];
}

function obbRadius(halfL, halfW, angle, ax, ay) {
  const fx = Math.cos(angle);
  const fy = Math.sin(angle);
  return halfL * Math.abs(fx * ax + fy * ay) + halfW * Math.abs(-fy * ax + fx * ay);
}

/**
 * Overlap between the player's rickshaw box and a car's box expanded by
 * `pad` on every side. Returns the minimum push normal (car -> player) and
 * penetration depth, or null.
 */
export function playerCarOverlap(player, car, pad = 0) {
  const [carLen, carWid] = carDimensions(car);
  const pL = RICKSHAW.height / 2;
  const pW = RICKSHAW.width / 2;
  const cL = carLen / 2 + pad;
  const cW = carWid / 2 + pad;

  const dx = player.x - car.x;
  const dy = player.y - car.y;
  const pfx = Math.cos(player.angle);
  const pfy = Math.sin(player.angle);
  const cfx = Math.cos(car.angle);
  const cfy = Math.sin(car.angle);
  const axes = [
    [pfx, pfy],
    [-pfy, pfx],
    [cfx, cfy],
    [-cfy, cfx],
  ];

  let bestDepth = Infinity;
  let bestNx = 0;
  let bestNy = 0;
  for (const [ax, ay] of axes) {
    const rp = obbRadius(pL, pW, player.angle, ax, ay);
    const rc = obbRadius(cL, cW, car.angle, ax, ay);
    const dist = dx * ax + dy * ay;
    const overlap = rp + rc - Math.abs(dist);
    if (overlap <= 0) return null;
    if (overlap < bestDepth) {
      bestDepth = overlap;
      const sign = dist >= 0 ? 1 : -1;
      bestNx = ax * sign;
      bestNy = ay * sign;
    }
  }
  if (Math.hypot(dx, dy) < 0.0001) {
    bestNx = -cfy;
    bestNy = cfx;
  }
  return { nx: bestNx, ny: bestNy, depth: bestDepth };
}

// ---------------------------------------------------------------------------
// Shared effect helpers: hard-capped particle/puddle pools + pedestrian yielding
// ---------------------------------------------------------------------------

function pushParticle(game, particle) {
  if (game.particles.length >= LIMITS.particles) game.particles.shift();
  game.particles.push(particle);
}

/** Add a bright glossy puddle decal (oldest is recycled at the hard cap). */
export function addPuddle(game, x, y, radius) {
  const puddle = {
    x: clamp(x, 20, WORLD.width - 20),
    y: clamp(y, 20, WORLD.height - 20),
    radius: Math.max(8, radius),
    seed: Math.floor(Math.random() * 100000) + 1,
    age: 0,
    color: '#f30f24',
  };
  if (game.puddles.length >= LIMITS.puddles) game.puddles.shift();
  game.puddles.push(puddle);
  return puddle;
}

/**
 * True when a walking civilian is in the braking corridor ahead of a vehicle.
 * Civilian cars and PCR vans use this to stop and let people cross.
 */
function hasPedestrianAhead(game, vehicle, speed = vehicle.speed) {
  const peds = game.pedestrians;
  if (!peds || peds.length === 0) return false;
  const fx = Math.cos(vehicle.angle);
  const fy = Math.sin(vehicle.angle);
  const halfCorridor = (vehicle.width || 40) * 0.5 + PEDESTRIAN.radius + 7;
  const lookahead = PEDESTRIAN.yieldLookahead + Math.max(0, speed) * 0.55;
  for (const ped of peds) {
    if (!ped.active) continue;
    const dx = ped.x - vehicle.x;
    const dy = ped.y - vehicle.y;
    const ahead = dx * fx + dy * fy;
    if (ahead < -6 || ahead > lookahead) continue;
    if (Math.abs(-dx * fy + dy * fx) <= halfCorridor) return true;
  }
  return false;
}

/** Red droplets thrown out where a fare or pedestrian is splattered. */
function spawnBloodSplatter(game, x, y, count = 9) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU;
    const speed = 70 + Math.random() * 190;
    const life = 0.22 + Math.random() * 0.26;
    pushParticle(game, {
      kind: 'blood',
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      life,
      maxLife: life,
      size: 1.8 + Math.random() * 2.6,
      rot: Math.random() * TAU,
      color: ['#f30f24', '#c40a1a', '#ff3247'][Math.floor(Math.random() * 3)],
    });
  }
}

/** Fiery explosion burst: fireballs, embers, smoke and a few dark debris chunks. */
function spawnExplosionBurst(game, x, y) {
  const fireColors = ['#ffe07a', '#ffb347', '#ff8a2b', '#ff5a1f'];
  for (let i = 0; i < 20; i++) {
    const a = Math.random() * TAU;
    const speed = 30 + Math.random() * 190;
    const life = 0.3 + Math.random() * 0.34;
    pushParticle(game, {
      kind: 'fire',
      x: x + (Math.random() - 0.5) * 22,
      y: y + (Math.random() - 0.5) * 22,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      life,
      maxLife: life,
      size: 10 + Math.random() * 15,
      color: fireColors[Math.floor(Math.random() * fireColors.length)],
    });
  }
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * TAU;
    const speed = 150 + Math.random() * 300;
    const life = 0.28 + Math.random() * 0.42;
    pushParticle(game, {
      kind: 'spark',
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 14,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      life,
      maxLife: life,
      size: 1.6 + Math.random() * 2.4,
      color: fireColors[Math.floor(Math.random() * fireColors.length)],
    });
  }
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * TAU;
    const speed = 18 + Math.random() * 70;
    const life = 0.7 + Math.random() * 0.6;
    pushParticle(game, {
      kind: 'smoke',
      x: x + (Math.random() - 0.5) * 26,
      y: y + (Math.random() - 0.5) * 26,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - 18,
      life,
      maxLife: life,
      size: 12 + Math.random() * 12,
      color: i % 2 ? 'rgba(44, 40, 38, 0.72)' : 'rgba(96, 88, 82, 0.62)',
    });
  }
  for (let i = 0; i < 7; i++) {
    const a = Math.random() * TAU;
    const speed = 120 + Math.random() * 220;
    const life = 0.45 + Math.random() * 0.4;
    pushParticle(game, {
      kind: 'debris',
      x: x + (Math.random() - 0.5) * 16,
      y: y + (Math.random() - 0.5) * 16,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      life,
      maxLife: life,
      size: 3.5 + Math.random() * 3.5,
      rot: Math.random() * TAU,
      spin: (Math.random() - 0.5) * 18,
      color: ['#2b3036', '#41474d', '#5c2c24'][Math.floor(Math.random() * 3)],
    });
  }
}

/** Over-scraped car detonates: fire burst, blast flash/shake, screams and a red puddle. */
export function explodeCivilianCar(game, car) {
  if (!car.active) return;
  car.active = false;
  addPuddle(game, car.x, car.y, EXPLOSION.carPuddleRadius * (0.92 + Math.random() * 0.2));
  spawnExplosionBurst(game, car.x, car.y);
  spawnBloodSplatter(game, car.x, car.y, 10);
  game.explosions = (game.explosions || 0) + 1;
  game.shakeTimer = Math.max(game.shakeTimer || 0, 0.36);
  game.shakeStrength = Math.max(game.shakeStrength || 0, 1.6);
  game.flashTimer = Math.max(game.flashTimer || 0, 0.22);
  game.events.push({ type: 'explosion', x: car.x, y: car.y, carId: car.id });
}

/** A hard head-on slam throws a carried fare onto the road: scream + red puddle. */
function ejectPassenger(game, player, hit) {
  const tx = clamp(player.x + hit.nx * 34, 30, WORLD.width - 30);
  const ty = clamp(player.y + hit.ny * 34, 30, WORLD.height - 30);
  player.hasPassenger = false;
  player.passengerLook = null;
  game.beacon = null;
  addPuddle(game, tx, ty, EXPLOSION.passengerPuddleRadius * (0.92 + Math.random() * 0.2));
  spawnBloodSplatter(game, tx, ty, 11);
  game.events.push({ type: 'passengerEjected', x: tx, y: ty });
}

// ---------------------------------------------------------------------------
// Civilian traffic — waypoint loops, scraping, combos
// ---------------------------------------------------------------------------

const CIVILIAN_LANES = ['roundaboutInner', 'roundaboutOuter', 'outerInner', 'outerOuter'];

function makeCivilian(game, laneKey, routeIndex, laneOrdinal, laneTotal, laneOffset = 0) {
  const route = WAYPOINT_ROUTES[laneKey];
  const idx = Math.floor((laneOrdinal / laneTotal) * route.length + laneOffset) % route.length;
  const next = route[(idx + 1) % route.length];
  const pos = route[idx];
  const car = new CivilianCar({
    x: pos.x,
    y: pos.y,
    angle: Math.atan2(next.y - pos.y, next.x - pos.x),
    route,
    laneKey,
    waypointIndex: (idx + 1) % route.length,
    color: CIVILIAN.colors[(routeIndex * 3 + laneOrdinal) % CIVILIAN.colors.length],
    variant: (routeIndex + laneOrdinal * 2) % 3,
    id: game.nextCivilianId++,
  });
  car.targetSpeed = shiftConfigFor(game.shiftLevel).carSpeed;
  car.speed = car.targetSpeed * 0.92;
  car.bumpCooldown = 0;
  car.scrapeGlow = 0;
  return car;
}

/** Build evenly spaced civilian traffic from scratch (new run / restart). */
export function resetCivilianTraffic(game, count) {
  game.civilians = [];
  count = clamp(Math.round(count) || 0, 0, LIMITS.civilianCars);
  const base = Math.floor(count / CIVILIAN_LANES.length);
  const extra = count % CIVILIAN_LANES.length;
  const offsets = [0, 0.5, 0.2, 0.7];
  for (let lane = 0; lane < CIVILIAN_LANES.length; lane++) {
    const n = base + (lane < extra ? 1 : 0);
    for (let j = 0; j < n; j++) {
      game.civilians.push(makeCivilian(game, CIVILIAN_LANES[lane], lane, j, n, offsets[lane]));
    }
  }
}

/** Spawn one extra civilian at a free spot on a loop. */
export function spawnCivilian(game) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const lane = Math.floor(Math.random() * CIVILIAN_LANES.length);
    const laneKey = CIVILIAN_LANES[lane];
    const route = WAYPOINT_ROUTES[laneKey];
    const idx = Math.floor(Math.random() * route.length);
    const pos = route[idx];
    if (distance(pos.x, pos.y, game.player.x, game.player.y) < 150) continue;
    let blocked = false;
    for (const other of game.civilians) {
      if (other.active && distance(other.x, other.y, pos.x, pos.y) < 95) { blocked = true; break; }
    }
    if (blocked) continue;
    const next = route[(idx + 1) % route.length];
    const car = new CivilianCar({
      x: pos.x,
      y: pos.y,
      angle: Math.atan2(next.y - pos.y, next.x - pos.x),
      route,
      laneKey,
      waypointIndex: (idx + 1) % route.length,
      color: CIVILIAN.colors[Math.floor(Math.random() * CIVILIAN.colors.length)],
      variant: Math.floor(Math.random() * 3),
      id: game.nextCivilianId++,
    });
    car.targetSpeed = shiftConfigFor(game.shiftLevel).carSpeed;
    car.speed = car.targetSpeed * 0.9;
    car.bumpCooldown = 0;
    car.scrapeGlow = 0;
    game.civilians.push(car);
    return car;
  }
  return null;
}

/** Top up or trim civilian traffic to match a target count (hard-capped). */
export function ensureCivilianCount(game, targetCount, { exact = false } = {}) {
  const target = clamp(Math.round(targetCount) || 0, 0, LIMITS.civilianCars);
  if (exact || game.civilians.length > LIMITS.civilianCars) {
    while (game.civilians.length > target) game.civilians.pop();
  }
  let guard = 0;
  while (game.civilians.length < target && guard < target + 12) {
    if (!spawnCivilian(game)) break;
    guard++;
  }
  const speed = shiftConfigFor(game.shiftLevel).carSpeed;
  for (const car of game.civilians) car.targetSpeed = speed;
}

export function spawnSparkBurst(game, x, y, carAngle, nx, ny) {
  const count = SCRAPE.sparksMin + Math.floor(Math.random() * (SCRAPE.sparksMax - SCRAPE.sparksMin + 1));
  game.lastSparkBurst = count;
  const base = carAngle + (Math.random() < 0.5 ? 0 : Math.PI);
  for (let i = 0; i < count; i++) {
    const spread = (Math.random() - 0.5) * 2.4;
    const dir = base + spread;
    const speed = 110 + Math.random() * 260;
    const life = 0.16 + Math.random() * 0.3;
    const palette = ['#ffe27a', '#ffb347', '#ff8a3d', '#fff6cf'];
    pushParticle(game, {
      kind: 'spark',
      x: x + (Math.random() - 0.5) * 10,
      y: y + (Math.random() - 0.5) * 10,
      vx: Math.cos(dir) * speed + nx * 40,
      vy: Math.sin(dir) * speed + ny * 40,
      life,
      maxLife: life,
      size: 1.3 + Math.random() * 2.1,
      color: palette[Math.floor(Math.random() * palette.length)],
    });
  }
  // A couple of grey smoke puffs to sell the metal-on-metal rub.
  if (Math.random() < 0.7) {
    const life = 0.35 + Math.random() * 0.2;
    pushParticle(game, {
      kind: 'smoke',
      x, y,
      vx: nx * 20 + (Math.random() - 0.5) * 25,
      vy: ny * 20 + (Math.random() - 0.5) * 25,
      life,
      maxLife: life,
      size: 5 + Math.random() * 4,
      color: 'rgba(220, 224, 226, 0.55)',
    });
  }
  return count;
}

export function resetCombo(game) {
  game.comboMultiplier = 1;
  game.comboProgress = 0;
  game.comboIdle = 0;
}

/** Combo timer, scoring and cooldown (call once per frame after collisions). */
export function updateCombo(game, dt, scraping) {
  if (scraping) {
    game.comboIdle = 0;
    game.comboMultiplier = clamp(game.comboMultiplier || 1, 1, COMBO.max);
    game.score += COMBO.pointsPerSecond * game.comboMultiplier * dt;
    if (game.comboMultiplier < COMBO.max) {
      game.comboProgress = (game.comboProgress || 0) + dt / COMBO.stepSeconds;
      while (game.comboProgress >= 1 && game.comboMultiplier < COMBO.max) {
        game.comboProgress -= 1;
        game.comboMultiplier += 1;
        game.events.push({ type: 'combo', combo: game.comboMultiplier });
      }
      if (game.comboMultiplier >= COMBO.max) game.comboProgress = 1;
    } else {
      game.comboProgress = 1;
    }
  } else {
    game.comboIdle = (game.comboIdle || 0) + dt;
    if (game.comboMultiplier >= COMBO.max) game.comboProgress = 1;
    if (game.comboIdle >= COMBO.holdSeconds) resetCombo(game);
  }
}

/**
 * Move civilian traffic and resolve player contact.
 * Civilians brake for pedestrians; over-scraping a car detonates it; a hard
 * head-on slam shakes a carried fare loose onto the road.
 * Returns true if the player scraped any car this frame.
 */
export function updateCivilians(game, dt) {
  const { player } = game;
  let scraping = false;
  let exploded = false;
  const cruiseSpeed = shiftConfigFor(game.shiftLevel).carSpeed;
  const warnAt = EXPLOSION.scrapeSeconds * EXPLOSION.overheatWarnRatio;

  for (const car of game.civilians) {
    if (!car.active) continue;

    // Civilian cars always stop to let walking pedestrians cross.
    car.yielding = hasPedestrianAhead(game, car);
    car.targetSpeed = car.yielding ? 0 : cruiseSpeed;

    steerAlongWaypoints(car, dt);
    // Buildings are solid for traffic too (loops stay on asphalt in practice).
    resolveBuildingCollisions(car);
    car.bumpCooldown = Math.max(0, (car.bumpCooldown || 0) - dt);
    car.scrapeGlow = Math.max(0, (car.scrapeGlow || 0) - dt);

    let scrapedThisFrame = false;
    const hit = playerCarOverlap(player, car, SCRAPE.zonePadding);
    if (hit) {
      // Always separate the bodies so the player never tunnels through.
      player.x += hit.nx * hit.depth;
      player.y += hit.ny * hit.depth;

      if (car.bumpCooldown <= 0) {
        const pvx = Math.cos(player.angle) * player.speed + player.vx;
        const pvy = Math.sin(player.angle) * player.speed + player.vy;
        const carVx = Math.cos(car.angle) * car.speed;
        const carVy = Math.sin(car.angle) * car.speed;
        const closing = -((pvx - carVx) * hit.nx + (pvy - carVy) * hit.ny);
        const facing = Math.abs(hit.nx * Math.cos(car.angle) + hit.ny * Math.sin(car.angle));
        const isHeadOn = facing > SCRAPE.headOnThreshold
          && hit.depth > SCRAPE.headOnDepth
          && closing > SCRAPE.approachThreshold;

        if (isHeadOn) {
          // Front/rear slam: bounce the player, break the combo, small camera shake.
          player.x += hit.nx * 1.5;
          player.y += hit.ny * 1.5;
          const pvn = pvx * hit.nx + pvy * hit.ny;
          if (pvn < 0) {
            reflectVelocity(player, hit.nx, hit.ny, -SCRAPE.slamRestitution);
          }
          const carVn = carVx * hit.nx + carVy * hit.ny;
          if (carVn < 0 && closing > 0) {
            player.vx += hit.nx * (-carVn) * SCRAPE.slamRestitution;
            player.vy += hit.ny * (-carVn) * SCRAPE.slamRestitution;
          }
          player.speed = clamp(player.speed, -RICKSHAW.reverseMaxSpeed, maxForwardSpeed(player));
          car.speed *= 0.58;
          car.bumpCooldown = 0.55;
          resetCombo(game);
          game.shakeTimer = Math.max(game.shakeTimer || 0, SCRAPE.slamShake);
          game.shakeStrength = Math.max(game.shakeStrength || 0, 1);
          game.slamCount = (game.slamCount || 0) + 1;
          game.events.push({
            type: 'slam',
            x: (player.x + car.x) / 2,
            y: (player.y + car.y) / 2,
            carId: car.id,
          });
          // A hard collision knocks the fare out of the rickshaw onto the road.
          if (player.hasPassenger) ejectPassenger(game, player, hit);
        } else {
          // Side swipe / scrape zone contact.
          scraping = true;
          scrapedThisFrame = true;
          car.scrapeGlow = 0.14;
          car.speed *= Math.pow(0.985, dt * 60);
          game.scrapeContacts = (game.scrapeContacts || 0) + 1;

          // Contact point near the car side facing the player.
          const contactX = player.x - hit.nx * (RICKSHAW.width / 2 + 2);
          const contactY = player.y - hit.ny * (RICKSHAW.width / 2 + 2);
          spawnSparkBurst(game, contactX, contactY, car.angle, hit.nx, hit.ny);

          // Scrape too long and the fuel tank goes up.
          car.scrapeTimer = (car.scrapeTimer || 0) + dt;
          if (car.scrapeTimer >= EXPLOSION.scrapeSeconds) {
            explodeCivilianCar(game, car);
            exploded = true;
          } else if (!car.overheatWarned && car.scrapeTimer >= warnAt) {
            car.overheatWarned = true;
            game.events.push({ type: 'overheat', x: car.x, y: car.y, carId: car.id });
          }
        }
      }
    }

    if (!car.active) continue;

    if (!scrapedThisFrame) {
      car.scrapeTimer = Math.max(0, (car.scrapeTimer || 0) - EXPLOSION.scrapeCooldown * dt);
      if (car.scrapeTimer < warnAt) car.overheatWarned = false;
    } else if (car.scrapeTimer >= warnAt && Math.random() < dt * 18) {
      // Dark smoke curling off a car that is about to blow.
      const life = 0.45 + Math.random() * 0.25;
      pushParticle(game, {
        kind: 'smoke',
        x: car.x + (Math.random() - 0.5) * 26,
        y: car.y + (Math.random() - 0.5) * 26,
        vx: (Math.random() - 0.5) * 26,
        vy: (Math.random() - 0.5) * 26 - 20,
        life,
        maxLife: life,
        size: 5 + Math.random() * 5,
        color: 'rgba(46, 44, 44, 0.72)',
      });
    }
  }

  if (exploded) game.civilians = game.civilians.filter((car) => car.active);
  game.scraping = scraping;
  return scraping;
}

// ---------------------------------------------------------------------------
// Rival rickshaws + Q/E kick
// ---------------------------------------------------------------------------

const RIVAL_LANES = [
  'roundabout', 'outerLoop', 'roundaboutInner', 'outerOuter',
  'roundaboutOuter', 'outerInner', 'roundabout', 'outerLoop',
  'outerOuter', 'roundaboutOuter',
];

function makeRival(game, laneKey, idx, laneOrdinal) {
  const route = WAYPOINT_ROUTES[laneKey];
  const pos = route[idx];
  const next = route[(idx + 1) % route.length];
  const rival = new Rickshaw(pos.x, pos.y, false, Math.atan2(next.y - pos.y, next.x - pos.x));
  rival.isRival = true;
  rival.id = game.nextRivalId++;
  rival.route = route;
  rival.laneKey = laneKey;
  rival.waypointIndex = (idx + 1) % route.length;
  rival.maxSpeed = RIVAL.maxSpeed;
  rival.accel = RIVAL.accel;
  rival.turnSpeed = RIVAL.turnSpeed;
  rival.radius = RIVAL.radius;
  const speed = shiftConfigFor(game.shiftLevel).rivalSpeed;
  rival.speedJitter = (laneOrdinal % 3 - 1) * 7;
  rival.targetSpeed = Math.min(RIVAL.maxSpeed, speed + rival.speedJitter);
  rival.speed = rival.targetSpeed * 0.86;
  rival.hasPassenger = Math.random() < RIVAL.passengerChance;
  rival.passengerLook = rival.hasPassenger ? Math.floor(Math.random() * 5) : null;
  return rival;
}

/** Reset rival patrols evenly around their lanes (hard-capped). */
export function resetRivals(game, count) {
  game.rivals = [];
  count = clamp(Math.round(count) || 0, 0, LIMITS.rivals);
  const lanes = RIVAL_LANES.slice(0, Math.max(1, Math.min(count, RIVAL_LANES.length)));
  const perLane = new Array(lanes.length).fill(0);
  for (let i = 0; i < count; i++) perLane[i % lanes.length]++;
  const seen = new Array(lanes.length).fill(0);
  const offsets = [0.15, 0.55, 0.35, 0.72];
  for (let i = 0; i < count; i++) {
    const laneIndex = i % lanes.length;
    const laneKey = lanes[laneIndex];
    const route = WAYPOINT_ROUTES[laneKey];
    const ord = seen[laneIndex]++;
    const idx = Math.floor((ord / perLane[laneIndex]) * route.length + route.length * offsets[laneIndex % offsets.length]) % route.length;
    game.rivals.push(makeRival(game, laneKey, idx, ord));
  }
  ensureLoadedRivals(game);
}

/** At least half of the rivals should be carrying a fare. */
function ensureLoadedRivals(game) {
  const active = game.rivals.filter((r) => r.active);
  let loaded = active.filter((r) => r.hasPassenger).length;
  const need = Math.ceil(active.length * 0.5);
  for (const rival of active) {
    if (loaded >= need) break;
    if (!rival.hasPassenger) {
      rival.hasPassenger = true;
      rival.passengerLook = Math.floor(Math.random() * 5);
      loaded++;
    }
  }
}

export function spawnRival(game) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const laneKey = RIVAL_LANES[Math.floor(Math.random() * RIVAL_LANES.length)];
    const route = WAYPOINT_ROUTES[laneKey];
    const idx = Math.floor(Math.random() * route.length);
    const pos = route[idx];
    if (distance(pos.x, pos.y, game.player.x, game.player.y) < 170) continue;
    let blocked = false;
    for (const other of game.rivals) {
      if (other.active && distance(other.x, other.y, pos.x, pos.y) < 95) { blocked = true; break; }
    }
    if (blocked) continue;
    const rival = makeRival(game, laneKey, idx, Math.floor(Math.random() * 3));
    game.rivals.push(rival);
    return rival;
  }
  return null;
}

export function ensureRivalCount(game, targetCount) {
  const target = clamp(Math.round(targetCount) || 0, 0, LIMITS.rivals);
  while (game.rivals.length > target) game.rivals.pop();
  let guard = 0;
  while (game.rivals.length < target && guard < target + 10) {
    if (!spawnRival(game)) break;
    guard++;
  }
  const speed = shiftConfigFor(game.shiftLevel).rivalSpeed;
  for (const rival of game.rivals) {
    rival.isRival = true;
    rival.maxSpeed = RIVAL.maxSpeed;
    rival.targetSpeed = Math.min(RIVAL.maxSpeed, speed + (rival.speedJitter || 0));
  }
  ensureLoadedRivals(game);
}

/** Kick direction unit vector for the player's left (-1) or right (+1) side. */
export function kickVector(player, side) {
  // Local +Y is the player's right-hand side (screen Y grows downward).
  const px = -Math.sin(player.angle) * side;
  const py = Math.cos(player.angle) * side;
  return {
    dirX: px,
    dirY: py,
    x: player.x + px * KICK.offset,
    y: player.y + py * KICK.offset,
  };
}

/** Try a kick; returns array of rivals hit. */
export function tryKick(game, side) {
  const { player } = game;
  if (player.kickCooldown > 0) return [];
  if (player.spinOutTimer > 0) return [];

  player.kickCooldown = KICK.cooldown;
  player.kickFlash = 0.18;
  player.kickSide = side;
  game.kickCount = (game.kickCount || 0) + 1;

  const kick = kickVector(player, side);
  const hits = [];
  for (const rival of game.rivals) {
    if (!rival.active || rival.spinOutTimer > 0) continue;
    const dist = distance(kick.x, kick.y, rival.x, rival.y);
    if (dist > KICK.hitRadius) continue;

    // 450 px/s sideways knockback in the kick direction.
    rival.vx = kick.dirX * KICK.knockback;
    rival.vy = kick.dirY * KICK.knockback;
    rival.speed *= 0.22;
    rival.spinOutTimer = KICK.spinTime;
    rival.spinDirection = side;
    rival.kickCooldown = 0;

    game.score += KICK.points;
    hits.push(rival);

    let transferred = false;
    if (rival.hasPassenger) {
      if (!player.hasPassenger) {
        player.hasPassenger = true;
        player.passengerLook = rival.passengerLook;
        spawnDropoffBeacon(game, rival.x, rival.y);
        transferred = true;
      }
      rival.hasPassenger = false;
      rival.passengerLook = null;
    }

    game.events.push({
      type: 'rivalKicked',
      x: rival.x,
      y: rival.y,
      points: KICK.points,
      side,
      transferred,
      rivalId: rival.id,
    });
  }

  game.events.push({ type: 'kickSwing', side, hit: hits.length > 0 });
  return hits;
}

/** Rival patrol movement, spin-out behaviour and recovery. */
export function updateRivals(game, dt) {
  const { player } = game;
  for (const rival of game.rivals) {
    if (!rival.active) continue;
    rival.kickFlash = Math.max(0, rival.kickFlash - dt);
    rival.wallCooldown = Math.max(0, (rival.wallCooldown || 0) - dt);

    if (rival.spinOutTimer > 0) {
      rival.spinOutTimer = Math.max(0, rival.spinOutTimer - dt);
      rival.angle += rival.spinDirection * KICK.spinRate * dt;
      rival.speed *= Math.pow(0.12, dt);

      rival.x += Math.cos(rival.angle) * rival.speed * dt + rival.vx * dt;
      rival.y += Math.sin(rival.angle) * rival.speed * dt + rival.vy * dt;
      const decay = Math.exp(-KICK.knockbackDecay * dt);
      rival.vx *= decay;
      rival.vy *= decay;

      if (!isOnRoad(rival.x, rival.y)) {
        rival.speed *= Math.pow(0.02, dt);
        rival.vx *= Math.exp(-4 * dt);
        rival.vy *= Math.exp(-4 * dt);
      }
      const { wallHit } = resolveStaticCollisions(rival);
      if (wallHit) handleRivalBuildingHit(game, rival, wallHit);

      if (rival.spinOutTimer === 0) {
        // Recover: point back toward the patrol loop.
        const nearest = nearestWaypointIndex(rival.route, rival.x, rival.y);
        rival.waypointIndex = (nearest + 1) % rival.route.length;
        const target = rival.route[rival.waypointIndex];
        rival.angle = Math.atan2(target.y - rival.y, target.x - rival.x);
        rival.speed = Math.max(60, shiftConfigFor(game.shiftLevel).rivalSpeed * 0.55);
        rival.vx = 0;
        rival.vy = 0;
      }
    } else {
      steerAlongWaypoints(rival, dt, { arriveRadius: 28 });
      if (!isOnRoad(rival.x, rival.y)) {
        rival.speed *= Math.pow(0.04, dt);
      }
      // Solid buildings: bounce off walls, spin out / drop the fare on a hard hit.
      const wallHit = resolveBuildingCollisions(rival);
      if (wallHit) handleRivalBuildingHit(game, rival, wallHit);
    }

    // Soft separation so rivals and the player never sit exactly on top of each other.
    const dx = rival.x - player.x;
    const dy = rival.y - player.y;
    const d = Math.hypot(dx, dy);
    const minDist = 34;
    if (d > 0.001 && d < minDist) {
      const push = (minDist - d) * 0.5;
      rival.x += (dx / d) * push;
      rival.y += (dy / d) * push;
      player.x -= (dx / d) * push;
      player.y -= (dy / d) * push;
    }
  }
}

// ---------------------------------------------------------------------------
// Green Leaf power-up: 4–6 leaves, 7 s high timer with 1.45x speed and wobble
// ---------------------------------------------------------------------------

function pickLeafSpot(game, minPlayerDist = 220) {
  const occupied = new Set(game.leaves.map((leaf) => leaf.spotIndex));
  const candidates = [];
  for (let i = 0; i < LEAF_SPOTS.length; i++) {
    if (occupied.has(i)) continue;
    const spot = LEAF_SPOTS[i];
    if (minPlayerDist > 0 && distance(spot.x, spot.y, game.player.x, game.player.y) < minPlayerDist) continue;
    candidates.push(i);
  }
  if (candidates.length === 0) return -1;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function addLeafAt(game, spotIndex) {
  const spot = LEAF_SPOTS[spotIndex];
  const leaf = new Leaf(spot.x, spot.y, spotIndex);
  leaf.age = 0;
  game.leaves.push(leaf);
  return leaf;
}

/** Reset leaves to 4–6 (random count) for a new run. */
export function resetLeaves(game) {
  const target = LEAF.minCount + Math.floor(Math.random() * (LEAF.maxCount - LEAF.minCount + 1));
  game.leafTarget = target;
  game.leaves = [];
  const indices = LEAF_SPOTS.map((_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  for (let i = 0; i < Math.min(target, indices.length); i++) addLeafAt(game, indices[i]);
  return target;
}

/** Spawn enough leaves to stay within the 4–6 band. */
export function ensureLeaves(game, target = null) {
  const desired = target ?? game.leafTarget ?? LEAF.count;
  let guard = 0;
  while (game.leaves.length < desired && guard < LEAF_SPOTS.length) {
    const spot = pickLeafSpot(game, 0);
    if (spot < 0) break;
    addLeafAt(game, spot);
    guard++;
  }
}

/**
 * Tick the Green Leaf timer and check pickups. Returns true if a leaf was
 * collected this frame.
 */
export function updateLeaves(game, dt) {
  const { player, events } = game;
  if (player.highTimer > 0) {
    player.highTimer = Math.max(0, player.highTimer - dt);
  }
  let picked = false;
  for (const leaf of game.leaves) {
    if (!leaf.active) continue;
    leaf.age += dt;
    if (distance(player.x, player.y, leaf.x, leaf.y) <= LEAF.pickupRadius) {
      leaf.active = false;
      player.highTimer = LEAF.duration;
      game.leavesCollected = (game.leavesCollected || 0) + 1;
      events.push({ type: 'leaf', x: leaf.x, y: leaf.y });
      picked = true;
    }
  }
  if (picked) {
    game.leaves = game.leaves.filter((leaf) => leaf.active);
    // Refill immediately, away from the player, keeping the 4–6 band.
    let spot = pickLeafSpot(game, 260);
    if (spot < 0) spot = pickLeafSpot(game, 0);
    if (spot >= 0) {
      const replacement = addLeafAt(game, spot);
      replacement.age = 0;
    }
    ensureLeaves(game);
  }
  return picked;
}

// ---------------------------------------------------------------------------
// Walking civilians: sidewalk strollers + road crossers
// Cars and PCR vans yield to them; the player or rivals who run them over
// leave a scream and a bright red puddle.
// ---------------------------------------------------------------------------

const PED_LOOKS = 5;

function pickPedestrianRoute() {
  // Mostly sidewalk strollers along the road periphery, with a good share of road crossers.
  const wantCrossing = Math.random() < PEDESTRIAN.crossingShare;
  const pool = PEDESTRIAN_ROUTES.filter((route) => !!route.crossing === wantCrossing);
  const list = pool.length ? pool : PEDESTRIAN_ROUTES;
  return list[Math.floor(Math.random() * list.length)];
}

function pedestrianSpeed(route) {
  const base = route.crossing ? PEDESTRIAN.crossSpeed : PEDESTRIAN.walkSpeed;
  return base * (1 + (Math.random() * 2 - 1) * PEDESTRIAN.speedVariance);
}

function pedestrianStart(route) {
  const pts = route.points;
  const n = pts.length;
  if (route.closed) {
    const idx = Math.floor(Math.random() * n);
    return { x: pts[idx].x, y: pts[idx].y, targetIndex: (idx + 1) % n, dir: 1 };
  }
  if (Math.random() < 0.5) {
    return { x: pts[0].x, y: pts[0].y, targetIndex: Math.min(1, n - 1), dir: 1 };
  }
  return { x: pts[n - 1].x, y: pts[n - 1].y, targetIndex: Math.max(0, n - 2), dir: -1 };
}

/** True if (x, y) is too close to another pedestrian or a vehicle to (re)spawn there. */
function pedestrianSpotBlocked(game, x, y) {
  for (const ped of game.pedestrians) {
    if (ped.active && distance(ped.x, ped.y, x, y) < 30) return true;
  }
  for (const car of game.civilians) {
    if (car.active && distance(car.x, car.y, x, y) < 66) return true;
  }
  for (const van of game.police) {
    if (van.active && distance(van.x, van.y, x, y) < 78) return true;
  }
  for (const rival of game.rivals) {
    if (rival.active && distance(rival.x, rival.y, x, y) < 58) return true;
  }
  return false;
}

function applyPedestrianStart(game, ped, route, start) {
  ped.x = start.x;
  ped.y = start.y;
  ped.route = route;
  ped.targetIndex = start.targetIndex;
  ped.dir = start.dir;
  ped.crossing = !!route.crossing;
  ped.speed = pedestrianSpeed(route);
  ped.baseSpeed = ped.speed;
  ped.look = Math.floor(Math.random() * PED_LOOKS);
  ped.phase = Math.random() * TAU;
  ped.age = 0;
  ped.onRoad = false;
  ped.nearRoad = false;
  ped.active = true;
  const target = route.points[ped.targetIndex] || route.points[0];
  ped.angle = Math.atan2(target.y - ped.y, target.x - ped.x);
}

/** Spawn one walking civilian at a free sidewalk / crossing start. Returns it or null. */
export function spawnPedestrian(game) {
  if (game.pedestrians.length >= LIMITS.pedestrians) return null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const route = pickPedestrianRoute();
    const start = pedestrianStart(route);
    if (distance(start.x, start.y, game.player.x, game.player.y) < 230) continue;
    if (pedestrianSpotBlocked(game, start.x, start.y)) continue;
    const ped = new Pedestrian({ x: start.x, y: start.y });
    applyPedestrianStart(game, ped, route, start);
    game.pedestrians.push(ped);
    return ped;
  }
  return null;
}

/** Reuse a splattered pedestrian slot once its respawn timer runs out. */
function reinitPedestrian(game, ped) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const route = pickPedestrianRoute();
    const start = pedestrianStart(route);
    if (distance(start.x, start.y, game.player.x, game.player.y) < 230) continue;
    if (pedestrianSpotBlocked(game, start.x, start.y)) continue;
    applyPedestrianStart(game, ped, route, start);
    return true;
  }
  return false;
}

/** Build the initial crowd (capped well below LIMITS.pedestrians). */
export function resetPedestrians(game) {
  game.pedestrians = [];
  const target = Math.min(PEDESTRIAN.count, LIMITS.pedestrians);
  let guard = 0;
  while (game.pedestrians.length < target && guard < target * 3) {
    if (!spawnPedestrian(game)) break;
    guard++;
  }
  return game.pedestrians.length;
}

/** Keep the crowd topped up to a target count (hard-capped). */
export function ensurePedestrianCount(game, targetCount = PEDESTRIAN.count) {
  const target = clamp(Math.round(targetCount) || 0, 0, LIMITS.pedestrians);
  while (game.pedestrians.length > target) game.pedestrians.pop();
  let guard = 0;
  while (game.pedestrians.length < target && guard < target + 6) {
    if (!spawnPedestrian(game)) break;
    guard++;
  }
}

/** Run a pedestrian over: scream event + bright red puddle, then respawn later. */
export function splatterPedestrian(game, ped, by = 'player') {
  if (!ped || !ped.active) return;
  ped.active = false;
  ped.respawnTimer = PEDESTRIAN.respawnDelay;
  addPuddle(game, ped.x, ped.y, PEDESTRIAN.puddleRadius * (0.9 + Math.random() * 0.25));
  spawnBloodSplatter(game, ped.x, ped.y, 8);
  game.pedestriansHit = (game.pedestriansHit || 0) + 1;
  game.events.push({ type: 'pedestrianHit', x: ped.x, y: ped.y, by, look: ped.look });
}

/** Walk pedestrians along their routes and test player / rival run-overs. */
export function updatePedestrians(game, dt) {
  const { player } = game;

  for (const ped of game.pedestrians) {
    if (!ped.active) {
      ped.respawnTimer = (ped.respawnTimer ?? 0) - dt;
      if (ped.respawnTimer <= 0) {
        if (!reinitPedestrian(game, ped)) ped.respawnTimer = 0.7;
      }
      continue;
    }

    ped.age += dt;
    const pts = ped.route.points;
    const n = pts.length;
    let target = pts[ped.targetIndex] || pts[0];
    let dx = target.x - ped.x;
    let dy = target.y - ped.y;
    let dist = Math.hypot(dx, dy);
    const step = ped.speed * dt;

    if (dist <= Math.max(step, 2.2)) {
      // Reached the waypoint: pick the next one (looping or ping-ponging).
      ped.x = target.x;
      ped.y = target.y;
      if (ped.route.closed) {
        ped.targetIndex = (ped.targetIndex + ped.dir + n) % n;
      } else {
        let next = ped.targetIndex + ped.dir;
        if (next < 0 || next >= n) {
          ped.dir *= -1;
          next = ped.targetIndex + ped.dir;
        }
        ped.targetIndex = next;
      }
      target = pts[ped.targetIndex];
      dx = target.x - ped.x;
      dy = target.y - ped.y;
      dist = Math.hypot(dx, dy);
    }

    if (dist > 0.001) {
      ped.angle = Math.atan2(dy, dx);
      const move = Math.min(step, dist);
      ped.x += (dx / dist) * move;
      ped.y += (dy / dist) * move;
    }
    ped.phase += dt * (2.6 + ped.speed * 0.055);
    ped.onRoad = isOnRoad(ped.x, ped.y);
  }

  // Run-over checks (player and rival rickshaws).
  const pvx = Math.cos(player.angle) * player.speed + player.vx;
  const pvy = Math.sin(player.angle) * player.speed + player.vy;
  const playerSpeed = Math.hypot(pvx, pvy);
  for (const ped of game.pedestrians) {
    if (!ped.active) continue;
    let killer = null;
    if (playerSpeed >= PEDESTRIAN.killSpeedThreshold
      && distance(player.x, player.y, ped.x, ped.y) <= player.radius + PEDESTRIAN.radius) {
      killer = 'player';
    } else {
      for (const rival of game.rivals) {
        if (!rival.active) continue;
        const rSpeed = Math.abs(rival.speed) + Math.hypot(rival.vx || 0, rival.vy || 0);
        if (rSpeed < PEDESTRIAN.killSpeedThreshold) continue;
        if (distance(rival.x, rival.y, ped.x, ped.y) <= rival.radius + PEDESTRIAN.radius) {
          killer = 'rival';
          break;
        }
      }
    }
    if (killer) splatterPedestrian(game, ped, killer);
  }
}

// ---------------------------------------------------------------------------
// City police PCR vans — roam the whole road network, Shift 3+ chase, capture → GAME_OVER
// ---------------------------------------------------------------------------

/** Plan a fresh roaming leg across the road network from the van's current spot. */
function planPoliceLeg(game, van, { minDistance = 480 } = {}) {
  const avoidNode = Number.isInteger(van.patrolTargetNode) && van.patrolTargetNode >= 0
    ? van.patrolTargetNode : -1;
  const plan = planRandomPatrolPath(van.x, van.y, { minDistance, avoidNode });
  let points = plan.points;
  const fwdX = Math.cos(van.angle);
  const fwdY = Math.sin(van.angle);
  // Drop the graph node we are standing on / just passed so the van pulls away cleanly.
  if (points.length > 1 && distance(van.x, van.y, points[0].x, points[0].y) < 90) {
    points = points.slice(1);
  }
  if (points.length > 1) {
    const first = points[0];
    const d0 = distance(van.x, van.y, first.x, first.y);
    const dot = (first.x - van.x) * fwdX + (first.y - van.y) * fwdY;
    if (dot < -20 && d0 < 150) points = points.slice(1);
  }
  van.route = points;
  van.waypointIndex = 0;
  van.patrolTargetNode = plan.to;
}

/** Spawn a PCR van at a road-graph node, facing along its first roaming leg. */
function makePolice(game, nodeIdx) {
  const node = ROAD_NODES[nodeIdx];
  const cfg = shiftConfigFor(game.shiftLevel);
  const van = new PoliceVan({
    x: node.x,
    y: node.y,
    angle: 0,
    route: [],
    waypointIndex: 0,
    targetSpeed: cfg.policeSpeed,
    id: game.nextPoliceId++,
  });
  van.patrolTargetNode = -1;
  planPoliceLeg(game, van);
  const first = van.route[0];
  if (first) van.angle = Math.atan2(first.y - van.y, first.x - van.x);
  return van;
}

/** Place PCR vans at far-flung corners of the map for a fresh run. */
export function resetPolice(game, count) {
  game.police = [];
  const n = clamp(Math.round(count) || 0, 0, LIMITS.police);
  for (let i = 0; i < n; i++) {
    if (!spawnPolice(game)) break;
  }
  game.policeChasing = false;
}

/**
 * Add one van at a random far corner / edge of the road network.
 * Always spawns well away from the player so nobody gets captured on arrival.
 */
export function spawnPolice(game, { minPlayerDist = 780 } = {}) {
  if (game.police.length >= LIMITS.police) return null;
  const player = game.player;
  const exclude = game.police.map((van) => nearestRoadNodeIndex(van.x, van.y));
  let chosen = -1;
  let fallback = -1;
  for (let attempt = 0; attempt < 18; attempt++) {
    const nodeIdx = pickPoliceSpawnNode(player.x, player.y, {
      minPlayerDist,
      exclude,
      excludeRadius: 300,
    });
    const node = ROAD_NODES[nodeIdx];
    if (distance(node.x, node.y, player.x, player.y) < 320) continue;
    let crowded = false;
    for (const van of game.police) {
      if (distance(van.x, van.y, node.x, node.y) < 260) { crowded = true; break; }
    }
    if (crowded) { if (fallback < 0) fallback = nodeIdx; continue; }
    chosen = nodeIdx;
    break;
  }
  if (chosen < 0) chosen = fallback;
  if (chosen < 0) return null;
  const van = makePolice(game, chosen);
  // Extra safety net: never materialise within capture range of the player.
  if (distance(van.x, van.y, player.x, player.y) < 280) return null;
  game.police.push(van);
  return van;
}

export function ensurePoliceCount(game, targetCount, { exact = false } = {}) {
  const target = clamp(Math.round(targetCount) || 0, 0, LIMITS.police);
  if (exact || game.police.length > LIMITS.police) {
    while (game.police.length > target) game.police.pop();
  }
  let guard = 0;
  while (game.police.length < target && guard < target + 4) {
    if (!spawnPolice(game)) break;
    guard++;
  }
  const speed = shiftConfigFor(game.shiftLevel).policeSpeed;
  for (const van of game.police) {
    van.targetSpeed = speed;
    van.radius = POLICE.radius;
  }
}

/** Steer a PCR van along its roaming path; returns true when the leg is finished. */
function steerPoliceVan(van, target, chaseFactor, dt) {
  const path = van.route;
  if (!path || path.length === 0) return true;
  let wp = path[Math.min(van.waypointIndex, path.length - 1)];
  let dx = wp.x - van.x;
  let dy = wp.y - van.y;
  if (Math.hypot(dx, dy) < 38) {
    van.waypointIndex++;
    if (van.waypointIndex >= path.length) return true;
    wp = path[van.waypointIndex];
    dx = wp.x - van.x;
    dy = wp.y - van.y;
  }

  const pathAngle = Math.atan2(dy, dx);
  const chaseDist = Math.hypot(target.x - van.x, target.y - van.y);
  const blend = chaseDist < POLICE.chaseRadius ? clamp(chaseFactor, 0, 1) : 0;
  let desired = pathAngle;
  if (blend > 0) {
    const chaseAngle = Math.atan2(target.y - van.y, target.x - van.x);
    desired = pathAngle + normalizeAngle(chaseAngle - pathAngle) * blend;
  }

  const diff = normalizeAngle(desired - van.angle);
  const maxTurn = van.turnSpeed * dt;
  van.angle = normalizeAngle(van.angle + clamp(diff, -maxTurn, maxTurn));

  const dv = van.targetSpeed - van.speed;
  const brakeRate = van.targetSpeed <= 0 ? van.accel * 3.2 : van.accel * 1.8;
  van.speed += clamp(dv, -brakeRate * dt, van.accel * dt);
  if (van.targetSpeed <= 0 && van.speed < 1.5) van.speed = 0;

  van.x += Math.cos(van.angle) * van.speed * dt + van.vx * dt;
  van.y += Math.sin(van.angle) * van.speed * dt + van.vy * dt;
  const decay = Math.exp(-3.5 * dt);
  van.vx *= decay;
  van.vy *= decay;
  return false;
}

function capturePlayer(game, van) {
  if (game.state !== 'PLAYING') return;
  const { player } = game;
  game.state = 'GAME_OVER';
  game.overReason = 'police';
  game.capturedBy = van ? van.id : null;
  game.captureX = player.x;
  game.captureY = player.y;
  player.speed = 0;
  player.vx = 0;
  player.vy = 0;
  player.kickFlash = 0;
  game.events.push({
    type: 'capture',
    x: player.x,
    y: player.y,
    policeId: van ? van.id : null,
  });
}

/** Move PCR vans across the whole map, chase on Shift 3+, yield to pedestrians, test capture. */
export function updatePolice(game, dt) {
  const { player } = game;
  const cfg = shiftConfigFor(game.shiftLevel);
  const chaseFactor = cfg.policeChase || 0;
  let chasing = false;

  for (const van of game.police) {
    if (!van.active) continue;
    const dx = player.x - van.x;
    const dy = player.y - van.y;
    const dist = Math.hypot(dx, dy);
    // A van braking for a pedestrian is not chasing this frame.
    const yielding = hasPedestrianAhead(game, van);
    const pursuing = chaseFactor > 0 && !yielding && dist <= POLICE.chaseRadius;
    van.yielding = yielding;
    van.pursuing = pursuing;
    if (pursuing) chasing = true;

    van.targetSpeed = yielding ? 0 : cfg.policeSpeed * (pursuing ? 1.04 : 1);
    // chaseFactor = 0 on Shifts 1-2 (pure roaming); Shift 3 0.42, Shift 4 0.62.
    if (!van.route || van.waypointIndex >= van.route.length) planPoliceLeg(game, van);
    const arrived = steerPoliceVan(van, player, pursuing ? chaseFactor : 0, dt);
    if (arrived) planPoliceLeg(game, van);
    // Buildings are solid for PCR vans too; if a chase line pins a van against
    // a wall for too long it simply picks a fresh roaming leg.
    const wallHit = resolveBuildingCollisions(van);
    if (wallHit) {
      van.wallTimer = (van.wallTimer || 0) + dt;
      if (van.wallTimer > 1.0) {
        van.wallTimer = 0;
        planPoliceLeg(game, van);
      }
    } else if (van.wallTimer > 0) {
      van.wallTimer = Math.max(0, van.wallTimer - dt * 0.5);
    }

    // Capture on contact (circle approximation, radius = van 32 + player 22).
    if (game.state === 'PLAYING') {
      const minDist = van.radius + player.radius;
      if (Math.hypot(player.x - van.x, player.y - van.y) <= minDist) {
        capturePlayer(game, van);
        chasing = true;
        break;
      }
    }
  }

  game.policeChasing = chasing;
  return chasing;
}
