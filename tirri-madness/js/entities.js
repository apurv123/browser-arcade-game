// Game entities. Entities hold state; physics.js moves them and resolves hits.
// Draw helpers live beside their entity so visuals stay data-driven.

import { RICKSHAW, CIVILIAN, TAU } from './constants.js';

function shadeHex(hex, factor) {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = parseInt(full, 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

function roundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** Player and rival tirri. Local forward is +X after rotation. */
export class Rickshaw {
  constructor(x, y, isPlayer = false, angle = 0) {
    this.x = x;
    this.y = y;
    this.angle = angle; // radians
    this.speed = 0;
    this.maxSpeed = RICKSHAW.maxSpeed;
    this.accel = RICKSHAW.accel;
    this.turnSpeed = RICKSHAW.turnSpeed;
    this.width = RICKSHAW.width;
    this.height = RICKSHAW.height;
    this.radius = RICKSHAW.radius;
    this.isPlayer = isPlayer;
    this.hasPassenger = false;
    this.highTimer = 0; // seconds left on Green Leaf power-up
    this.kickCooldown = 0; // seconds until next kick
    this.spinOutTimer = 0; // > 0 means kicked and losing control

    // Extras used by the arcade layer.
    this.vx = 0; // sideways knockback / impulse velocity (px/s)
    this.vy = 0;
    this.isRival = !isPlayer;
    this.passengerLook = null;
    this.kickFlash = 0; // visual feedback per side, seconds remaining
    this.kickSide = 0; // -1 left, +1 right
    this.spinDirection = 1;
    this.wallCooldown = 0; // seconds until the next building crash registers
    this.active = true;
  }

  get forwardX() { return Math.cos(this.angle); }
  get forwardY() { return Math.sin(this.angle); }
  get isHigh() { return this.highTimer > 0; }
}

/**
 * Draw a tirri at its current transform. Assumes ctx is already in world
 * coordinates (camera translation applied by the renderer).
 * Player = crimson red (theme accent), rivals = teal (matches cyan minimap dots).
 */
export function drawRickshaw(ctx, rickshaw, options = {}) {
  const { time = 0, potato = false } = options;
  const isPlayer = rickshaw.isPlayer;
  const isHigh = isPlayer && rickshaw.highTimer > 0;
  const spinOut = rickshaw.spinOutTimer > 0;

  ctx.save();
  ctx.translate(rickshaw.x, rickshaw.y);

  // Ground shadow stays roughly underneath the vehicle.
  ctx.save();
  ctx.rotate(rickshaw.angle);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(-2, 3, 28, 18, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  if (isHigh && !potato) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 0.012);
    ctx.save();
    ctx.rotate(rickshaw.angle);
    ctx.strokeStyle = `rgba(126, 255, 107, ${0.28 + pulse * 0.24})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 32 + pulse * 3, 24 + pulse * 2, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  ctx.rotate(rickshaw.angle);

  // Three wheels: one front, two rear.
  ctx.fillStyle = '#15171a';
  roundedRect(ctx, 12, -4.5, 10, 9, 3);
  ctx.fill();
  roundedRect(ctx, -21, -15.5, 11, 7, 2.5);
  ctx.fill();
  roundedRect(ctx, -21, 8.5, 11, 7, 2.5);
  ctx.fill();

  // Chassis / body: 46 long x 28 wide.
  const bodyGradient = ctx.createLinearGradient(-23, -14, 23, 14);
  if (isPlayer) {
    bodyGradient.addColorStop(0, '#a31226');
    bodyGradient.addColorStop(0.55, '#ef2b41');
    bodyGradient.addColorStop(1, '#8d0d1e');
  } else {
    bodyGradient.addColorStop(0, '#135c69');
    bodyGradient.addColorStop(0.55, '#27a6ba');
    bodyGradient.addColorStop(1, '#104b56');
  }
  ctx.fillStyle = bodyGradient;
  roundedRect(ctx, -23, -14, 46, 28, 8);
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = isPlayer ? '#4d0711' : '#093039';
  ctx.stroke();

  // Yellow roof trim (auto-rickshaw flavour).
  ctx.fillStyle = '#ffd166';
  roundedRect(ctx, -16, -12.5, 27, 25, 6);
  ctx.fill();
  ctx.strokeStyle = isPlayer ? 'rgba(50, 6, 12, 0.45)' : 'rgba(6, 34, 40, 0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Roof canopy.
  const roofGradient = ctx.createLinearGradient(-14, -11, -14, 11);
  if (isPlayer) {
    roofGradient.addColorStop(0, '#ff5468');
    roofGradient.addColorStop(1, '#bd1629');
  } else {
    roofGradient.addColorStop(0, '#33bacf');
    roofGradient.addColorStop(1, '#1a7e8e');
  }
  ctx.fillStyle = roofGradient;
  roundedRect(ctx, -14, -11, 23, 22, 5);
  ctx.fill();

  // Roof ribs.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.lineWidth = 1;
  for (let x = -10; x <= 6; x += 5.3) {
    ctx.beginPath();
    ctx.moveTo(x, -9);
    ctx.lineTo(x, 9);
    ctx.stroke();
  }

  // Windscreen (front of cabin).
  ctx.fillStyle = 'rgba(175, 232, 255, 0.88)';
  roundedRect(ctx, 10.5, -10.5, 6, 21, 2.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(9, 39, 54, 0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Rear passenger opening / seat.
  ctx.fillStyle = isPlayer ? 'rgba(38, 8, 12, 0.46)' : 'rgba(8, 32, 38, 0.46)';
  roundedRect(ctx, -20.5, -9.5, 4.5, 19, 2);
  ctx.fill();

  // Headlight and tail lamps.
  ctx.fillStyle = '#fff2a8';
  ctx.beginPath();
  ctx.arc(21, -7, 2.6, 0, TAU);
  ctx.arc(21, 7, 2.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = isPlayer ? '#ffc04d' : '#ff5a4f';
  roundedRect(ctx, -24.2, -9.5, 2.4, 4.5, 1);
  ctx.fill();
  roundedRect(ctx, -24.2, 5, 2.4, 4.5, 1);
  ctx.fill();

  // Passenger heads under the canopy when carrying someone.
  if (rickshaw.hasPassenger) {
    ctx.fillStyle = '#f2b27a';
    ctx.strokeStyle = '#5d2f1d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(-6.5, -4.2, 3.2, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#9b5a32';
    ctx.beginPath();
    ctx.arc(-6.5, -5.6, 3.2, Math.PI, TAU);
    ctx.fill();
    ctx.fillStyle = '#f2b27a';
    ctx.beginPath();
    ctx.arc(-7.5, 4.2, 3.2, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }

  // Side kick flash.
  if (rickshaw.kickFlash > 0) {
    const alpha = Math.min(1, rickshaw.kickFlash / 0.18);
    const side = rickshaw.kickSide;
    ctx.strokeStyle = `rgba(255, 230, 109, ${alpha})`;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(1, side * 16);
    ctx.lineTo(3, side * 33);
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 230, 109, ${alpha})`;
    ctx.beginPath();
    ctx.arc(3, side * 36, 5, 0, TAU);
    ctx.fill();
  }

  // Dizzy stars while spun out.
  if (spinOut) {
    const phase = time * 0.012;
    ctx.fillStyle = '#ffe066';
    for (let i = 0; i < 3; i++) {
      const a = phase + (i * TAU) / 3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 17, Math.sin(a) * 11, 2.6, 0, TAU);
      ctx.fill();
    }
  }

  ctx.restore();
}

/** White police PCR van that patrols the city roads. */
export class PoliceVan {
  constructor({ x, y, angle = 0, route, waypointIndex = 1, targetSpeed = 112, id = 0 }) {
    this.kind = 'police';
    this.id = id;
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.speed = targetSpeed * 0.8;
    this.targetSpeed = targetSpeed;
    this.accel = 210;
    this.turnSpeed = 2.15;
    this.radius = 32;
    this.width = 48;
    this.height = 82;
    this.vx = 0;
    this.vy = 0;
    this.route = route;
    this.waypointIndex = waypointIndex;
    this.flashPhase = id * 2.37 + Math.random() * 1.2;
    this.pursuing = false;
    this.active = true;
    this.yielding = false; // PCR vans always stop for pedestrians
    this.patrolTargetNode = -1;
  }
}

/** Top-down white PCR van with blue livery and flashing red/blue roof bar. */
export function drawPoliceVan(ctx, van, options = {}) {
  const { time = 0, potato = false } = options;
  const halfL = 41;
  const halfW = 24;

  ctx.save();
  ctx.translate(van.x, van.y);

  // Shadow.
  ctx.save();
  ctx.rotate(van.angle);
  roundedRect(ctx, -halfL + 2, -halfW + 4, 82, 50, 13);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.fill();
  ctx.restore();

  ctx.rotate(van.angle);

  // Night headlight cones.
  if (!potato) {
    const cone = ctx.createLinearGradient(halfL, 0, halfL + 150, 0);
    cone.addColorStop(0, 'rgba(255, 246, 205, 0.28)');
    cone.addColorStop(1, 'rgba(255, 246, 205, 0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(halfL - 2, -halfW + 8);
    ctx.lineTo(halfL + 150, -halfW - 28);
    ctx.lineTo(halfL + 150, halfW + 28);
    ctx.lineTo(halfL - 2, halfW - 8);
    ctx.closePath();
    ctx.fill();
  }

  // Wheels.
  ctx.fillStyle = '#12161a';
  for (const wx of [-24, 25]) {
    for (const wy of [-halfW - 2.5, halfW - 4]) {
      roundedRect(ctx, wx - 8, wy, 16, 6.5, 2.5);
      ctx.fill();
    }
  }

  // Body.
  const body = ctx.createLinearGradient(0, -halfW, 0, halfW);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.48, '#f0f4f6');
  body.addColorStop(1, '#c3ccd3');
  roundedRect(ctx, -halfL, -halfW, halfL * 2, halfW * 2, 12);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = '#5d6a75';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Blue livery bands along the sides.
  ctx.fillStyle = '#1854a8';
  roundedRect(ctx, -36, -halfW + 2, 72, 5, 2.5);
  ctx.fill();
  roundedRect(ctx, -36, halfW - 7, 72, 5, 2.5);
  ctx.fill();
  ctx.fillStyle = '#ffb703';
  ctx.fillRect(-36, -halfW + 8, 72, 1.8);
  ctx.fillRect(-36, halfW - 9.8, 72, 1.8);

  // Hood crease + front push bar.
  ctx.fillStyle = 'rgba(90, 110, 128, 0.3)';
  roundedRect(ctx, 22, -halfW + 7, 15, 3, 1.5);
  ctx.fill();
  roundedRect(ctx, 22, halfW - 10, 15, 3, 1.5);
  ctx.fill();
  ctx.fillStyle = '#252d35';
  roundedRect(ctx, halfL - 1, -halfW + 6, 4, halfW * 2 - 12, 2);
  ctx.fill();

  // Windscreen.
  const glass = ctx.createLinearGradient(12, -18, 21, 18);
  glass.addColorStop(0, '#8ec9e8');
  glass.addColorStop(1, '#3f7699');
  roundedRect(ctx, 13, -18, 8, 36, 3);
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.strokeStyle = 'rgba(14, 35, 52, 0.6)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Roof panel.
  roundedRect(ctx, -31, -16, 42, 32, 5);
  ctx.fillStyle = '#e5ebef';
  ctx.fill();
  ctx.strokeStyle = 'rgba(49, 68, 84, 0.5)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Rear window.
  roundedRect(ctx, -38, -17, 6, 34, 2.5);
  ctx.fillStyle = 'rgba(48, 88, 116, 0.8)';
  ctx.fill();

  // Roof markings: POLICE / PCR.
  ctx.fillStyle = '#123d7c';
  ctx.font = '900 9.5px Bahnschrift, "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE', -17, -4.5);
  ctx.fillStyle = '#c81f2e';
  ctx.font = '900 10.5px Bahnschrift, "Arial Narrow", Arial, sans-serif';
  ctx.fillText('PCR', -17, 5.5);

  // Side mirrors.
  ctx.fillStyle = '#d5dce1';
  roundedRect(ctx, 15, -halfW - 3.5, 5, 4, 1.5);
  ctx.fill();
  roundedRect(ctx, 15, halfW - 0.5, 5, 4, 1.5);
  ctx.fill();

  // Headlights + tail lamps.
  ctx.fillStyle = '#fff4b8';
  ctx.beginPath();
  ctx.arc(halfL - 4, -halfW + 7.5, 3, 0, TAU);
  ctx.arc(halfL - 4, halfW - 7.5, 3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ff544c';
  roundedRect(ctx, -halfL + 0.7, -halfW + 5.5, 3, 7, 1.4);
  ctx.fill();
  roundedRect(ctx, -halfL + 0.7, halfW - 12.5, 3, 7, 1.4);
  ctx.fill();

  // Flashing roof light bar.
  const flash = Math.sin(time * 0.016 + van.flashPhase) > 0;
  const barX = 2.5;
  roundedRect(ctx, barX - 4, -19, 8, 38, 3.5);
  ctx.fillStyle = '#1b2229';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Red lens (top / left of travel), blue lens (bottom / right of travel).
  const redOn = flash;
  const blueOn = !flash;
  roundedRect(ctx, barX - 2, -17, 4, 15, 2);
  ctx.fillStyle = redOn ? '#ff4353' : '#621a24';
  ctx.fill();
  roundedRect(ctx, barX - 2, 2, 4, 15, 2);
  ctx.fillStyle = blueOn ? '#4386ff' : '#1a2c61';
  ctx.fill();

  if (redOn) {
    ctx.fillStyle = '#ffe1e4';
    ctx.beginPath();
    ctx.arc(barX, -9.5, 1.4, 0, TAU);
    ctx.fill();
  }
  if (blueOn) {
    ctx.fillStyle = '#e4efff';
    ctx.beginPath();
    ctx.arc(barX, 9.5, 1.4, 0, TAU);
    ctx.fill();
  }

  if (!potato) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (redOn) {
      const glow = ctx.createRadialGradient(barX, -9.5, 0, barX, -9.5, 36);
      glow.addColorStop(0, 'rgba(255, 64, 82, 0.62)');
      glow.addColorStop(0.5, 'rgba(255, 48, 70, 0.22)');
      glow.addColorStop(1, 'rgba(255, 48, 70, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(barX, -9.5, 36, 0, TAU);
      ctx.fill();
    }
    if (blueOn) {
      const glow = ctx.createRadialGradient(barX, 9.5, 0, barX, 9.5, 36);
      glow.addColorStop(0, 'rgba(64, 128, 255, 0.62)');
      glow.addColorStop(0.5, 'rgba(44, 104, 255, 0.22)');
      glow.addColorStop(1, 'rgba(44, 104, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(barX, 9.5, 36, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
}

/** Civilian traffic car that follows a waypoint loop. */
export class CivilianCar {
  constructor({
    x, y, angle = 0, route, laneKey, waypointIndex = 0, color = '#e8e4dc', variant = 0, id = 0,
  }) {
    this.kind = 'civilian';
    this.id = id;
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.speed = 0;
    this.targetSpeed = CIVILIAN.baseSpeed;
    this.maxSpeed = 170;
    this.accel = CIVILIAN.accel;
    this.turnSpeed = CIVILIAN.turnSpeed;
    this.radius = CIVILIAN.radius;
    this.width = CIVILIAN.width;
    this.height = CIVILIAN.height;
    this.vx = 0;
    this.vy = 0;
    this.route = route;
    this.laneKey = laneKey;
    this.waypointIndex = waypointIndex;
    this.color = color;
    this.variant = variant;
    this.active = true;
    this.scrapeTimer = 0; // seconds of continuous scraping before the car explodes
    this.overheatWarned = false;
    this.yielding = false; // true while braking for a pedestrian
  }
}

/** Top-down hatchback / sedan / van. Local forward is +X. */
export function drawCivilianCar(ctx, car, options = {}) {
  const { paletteKey = 'office', potato = false } = options;
  const dims = [
    [58, 35], // hatchback
    [66, 38], // sedan
    [72, 40], // van / SUV
  ][car.variant % 3];
  const len = dims[0];
  const wid = dims[1];
  const halfL = len / 2;
  const halfW = wid / 2;

  ctx.save();
  ctx.translate(car.x, car.y);

  // Ground shadow.
  ctx.save();
  ctx.rotate(car.angle);
  roundedRect(ctx, -halfL + 2, -halfW + 4, len, wid + 2, 12);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fill();
  ctx.restore();

  ctx.rotate(car.angle);

  // Night headlight cones.
  if (paletteKey === 'night' && !potato) {
    const cone = ctx.createLinearGradient(halfL, 0, halfL + 105, 0);
    cone.addColorStop(0, 'rgba(255, 236, 166, 0.26)');
    cone.addColorStop(1, 'rgba(255, 236, 166, 0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(halfL - 2, -halfW + 7);
    ctx.lineTo(halfL + 105, -halfW - 18);
    ctx.lineTo(halfL + 105, halfW + 18);
    ctx.lineTo(halfL - 2, halfW - 7);
    ctx.closePath();
    ctx.fill();
  }

  // Wheels.
  ctx.fillStyle = '#14181c';
  for (const wx of [-halfL + 12, halfL - 13]) {
    for (const wy of [-halfW - 1.5, halfW - 3]) {
      roundedRect(ctx, wx - 5, wy, 10, 4.5, 2);
      ctx.fill();
    }
  }

  // Body.
  const base = car.color;
  const body = ctx.createLinearGradient(0, -halfW, 0, halfW);
  body.addColorStop(0, shadeHex(base, 1.18));
  body.addColorStop(0.48, base);
  body.addColorStop(1, shadeHex(base, 0.68));
  roundedRect(ctx, -halfL, -halfW, len, wid, 11);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = shadeHex(base, 0.42);
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Hood highlight.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
  roundedRect(ctx, halfL * 0.28, -halfW + 5, halfL * 0.48, 4.5, 2);
  ctx.fill();

  // Cabin / glass.
  const cabinX = -len * 0.25;
  const cabinW = len * 0.5;
  roundedRect(ctx, cabinX, -halfW + 4, cabinW, wid - 8, 5.5);
  ctx.fillStyle = 'rgba(17, 30, 40, 0.9)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Windscreen + rear glass.
  ctx.fillStyle = 'rgba(150, 205, 230, 0.82)';
  roundedRect(ctx, len * 0.135, -halfW + 5, len * 0.085, wid - 10, 2.4);
  ctx.fill();
  ctx.fillStyle = 'rgba(118, 176, 206, 0.74)';
  roundedRect(ctx, -len * 0.245, -halfW + 5.5, len * 0.065, wid - 11, 2.2);
  ctx.fill();

  // Roof panel.
  const roofX = -len * 0.17;
  const roofW = len * 0.295;
  roundedRect(ctx, roofX, -halfW + 5, roofW, wid - 10, 4);
  ctx.fillStyle = shadeHex(base, 0.78);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.17)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  roundedRect(ctx, roofX + 3, -2.3, roofW - 6, 4.6, 2);
  ctx.fill();

  // Side mirrors.
  ctx.fillStyle = shadeHex(base, 0.66);
  roundedRect(ctx, len * 0.15, -halfW - 3.4, 4.6, 3.4, 1.5);
  ctx.fill();
  roundedRect(ctx, len * 0.15, halfW, 4.6, 3.4, 1.5);
  ctx.fill();

  // Headlights and tail lamps.
  ctx.fillStyle = '#fff2b0';
  ctx.beginPath();
  ctx.arc(halfL - 3.2, -halfW + 6.5, 2.5, 0, TAU);
  ctx.arc(halfL - 3.2, halfW - 6.5, 2.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ff5a4f';
  roundedRect(ctx, -halfL + 0.4, -halfW + 4.5, 2.6, 5, 1.2);
  ctx.fill();
  roundedRect(ctx, -halfL + 0.4, halfW - 9.5, 2.6, 5, 1.2);
  ctx.fill();

  // Roof number plate.
  ctx.fillStyle = 'rgba(250, 248, 236, 0.8)';
  roundedRect(ctx, -len * 0.07, -2.1, len * 0.085, 4.2, 1.2);
  ctx.fill();

  ctx.restore();
}

/** Green Leaf power-up lying on the road. */
export class Leaf {
  constructor(x, y, spotIndex = 0, phase = Math.random() * TAU) {
    this.x = x;
    this.y = y;
    this.spotIndex = spotIndex;
    this.phase = phase;
    this.age = 0;
    this.rotation = Math.random() * TAU;
    this.active = true;
  }
}

/** Glowing green leaf with a pulsing ring; draws at world coords. */
export function drawLeaf(ctx, leaf, time = 0, options = {}) {
  const { potato = false } = options;
  const pulse = 0.5 + 0.5 * Math.sin(time * 0.007 + leaf.phase);

  ctx.save();
  ctx.translate(leaf.x, leaf.y);

  if (!potato) {
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 46 + pulse * 10);
    glow.addColorStop(0, `rgba(120, 255, 122, ${0.32 + pulse * 0.14})`);
    glow.addColorStop(0.55, 'rgba(64, 220, 96, 0.14)');
    glow.addColorStop(1, 'rgba(30, 160, 70, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 56 + pulse * 10, 0, TAU);
    ctx.fill();
  }

  // Ground pulse ring.
  ctx.strokeStyle = `rgba(138, 255, 128, ${0.55 - pulse * 0.26})`;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, 24 + pulse * 9, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(210, 255, 180, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.arc(0, 0, 33 + pulse * 5, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(2, 5, 17, 8, 0, 0, TAU);
  ctx.fill();

  // Leaf body, gently rocking.
  ctx.rotate(leaf.rotation + Math.sin(time * 0.002 + leaf.phase) * 0.16);

  // Stem.
  ctx.strokeStyle = '#1f7d3d';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(13, 0);
  ctx.quadraticCurveTo(18, 1, 22, 5);
  ctx.stroke();

  const grad = ctx.createLinearGradient(-15, -8, 15, 8);
  grad.addColorStop(0, '#d8ff8a');
  grad.addColorStop(0.45, '#6dff6f');
  grad.addColorStop(1, '#1fc95a');
  ctx.beginPath();
  ctx.moveTo(-16, 0);
  ctx.quadraticCurveTo(-2, -14, 15, 0);
  ctx.quadraticCurveTo(-2, 14, -16, 0);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = '#0d632c';
  ctx.lineWidth = 1.7;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Midrib + veins.
  ctx.strokeStyle = 'rgba(8, 82, 36, 0.72)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-13, 0);
  ctx.lineTo(12, 0);
  for (const vx of [-7, -1, 5]) {
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx + 5, -5.2);
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx + 5, 5.2);
  }
  ctx.stroke();

  // Specular highlight.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.beginPath();
  ctx.ellipse(-4, -4.4, 6.5, 2.3, -0.15, 0, TAU);
  ctx.fill();

  ctx.restore();
}

/** A waiting passenger on a curb / road edge. */
export class Passenger {
  constructor(x, y, look = 0, spotId = '') {
    this.x = x;
    this.y = y;
    this.look = look; // 0..3 shirt/colour variant
    this.spotId = spotId;
    this.phase = look * 2.1;
    this.age = 0;
  }
}

/** The single red drop-off beacon somewhere on the road network. */
export class DropoffBeacon {
  constructor(x, y, pickupAngle = 0) {
    this.x = x;
    this.y = y;
    this.pickupAngle = pickupAngle;
    this.phase = 0.7;
    this.age = 0;
  }
}

/** A civilian walking along the road periphery or crossing a road on foot. */
export class Pedestrian {
  constructor({
    x, y, angle = 0, look = 0, route = null, targetIndex = 1, dir = 1,
    speed = 42, crossing = false,
  }) {
    this.kind = 'pedestrian';
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.look = look;
    this.route = route;
    this.targetIndex = targetIndex;
    this.dir = dir;
    this.speed = speed;
    this.baseSpeed = speed;
    this.crossing = crossing;
    this.phase = Math.random() * TAU;
    this.onRoad = false;
    this.nearRoad = false;
    this.active = true;
    this.age = 0;
  }
}

const PASSENGER_SHIRTS = ['#f4a62a', '#e76f51', '#4ea8de', '#f2c14e', '#b388eb'];
export { PASSENGER_SHIRTS };

/** Pulsing yellow ring + top-down commuter waiting for a tirri. */
export function drawPassenger(ctx, passenger, time = 0, options = {}) {
  const { potato = false } = options;
  const pulse = 0.5 + 0.5 * Math.sin(time * 0.006 + passenger.phase);
  const shirt = PASSENGER_SHIRTS[passenger.look % PASSENGER_SHIRTS.length];

  ctx.save();
  ctx.translate(passenger.x, passenger.y);

  // Ground marker.
  if (!potato) {
    ctx.fillStyle = `rgba(255, 209, 102, ${0.08 + pulse * 0.08})`;
    ctx.beginPath();
    ctx.arc(0, 0, 32 + pulse * 4, 0, TAU);
    ctx.fill();
  }
  ctx.strokeStyle = `rgba(255, 214, 92, ${0.55 + pulse * 0.35})`;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, 24.5 + pulse * 3.2, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 214, 92, 0.28)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.arc(0, 0, 32 + pulse * 4, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

  // Soft shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.beginPath();
  ctx.ellipse(2, 5, 10, 6, 0, 0, TAU);
  ctx.fill();

  // Little travel bag.
  roundedRect(ctx, 7.5, -3, 7, 10.5, 2.2);
  ctx.fillStyle = '#6b452e';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = '#d9b38c';
  ctx.beginPath();
  ctx.arc(11, -3, 2.2, Math.PI, 0);
  ctx.stroke();

  // Shoulders / torso.
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.ellipse(0, 0.5, 8.2, 6.8, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Arms.
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.ellipse(-7, 3.2, 2.8, 4.2, 0.5, 0, TAU);
  ctx.ellipse(7, 3.2, 2.8, 4.2, -0.5, 0, TAU);
  ctx.fill();

  // Head.
  ctx.fillStyle = '#e9b183';
  ctx.beginPath();
  ctx.arc(0, -2.6, 5.3, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(50, 25, 12, 0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Hair.
  ctx.fillStyle = '#2a1c16';
  ctx.beginPath();
  ctx.arc(0, -3.4, 5.2, Math.PI * 1.02, Math.PI * 1.98);
  ctx.closePath();
  ctx.fill();
  // Delly pollution mask.
  ctx.fillStyle = 'rgba(228, 242, 247, 0.95)';
  roundedRect(ctx, -3.8, -0.8, 7.6, 3.6, 1.6);
  ctx.fill();

  ctx.restore();
}

/** Walking civilian: same look/palette as the people the player picks up. */
export function drawPedestrian(ctx, ped, time = 0, options = {}) {
  const shirt = PASSENGER_SHIRTS[ped.look % PASSENGER_SHIRTS.length];
  const stride = Math.sin(ped.phase);
  const bob = Math.abs(Math.cos(ped.phase)) * 1.1;
  const fade = Math.min(1, Math.max(0, (ped.age ?? 1) / 0.35));

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(ped.x, ped.y);

  // Soft shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.beginPath();
  ctx.ellipse(2, 6, 9.5, 5.6, 0, 0, TAU);
  ctx.fill();

  // Swinging legs.
  ctx.fillStyle = '#2f3a4a';
  roundedRect(ctx, -4.8, 2.2 + stride * 2.2, 3.9, 8.4 - stride * 1.4, 1.7);
  ctx.fill();
  roundedRect(ctx, 0.9, 2.2 - stride * 2.2, 3.9, 8.4 + stride * 1.4, 1.7);
  ctx.fill();

  ctx.translate(0, -bob);

  // Arms.
  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.ellipse(-7.2, 3 - stride * 1.6, 2.6, 4.2, 0.45 - stride * 0.25, 0, TAU);
  ctx.ellipse(7.2, 3 + stride * 1.6, 2.6, 4.2, -0.45 - stride * 0.25, 0, TAU);
  ctx.fill();

  // Torso.
  ctx.beginPath();
  ctx.ellipse(0, 0.5, 8, 6.6, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Head, hair and Delly pollution mask.
  ctx.fillStyle = '#e9b183';
  ctx.beginPath();
  ctx.arc(0, -3.2, 5.2, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(50, 25, 12, 0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#2a1c16';
  ctx.beginPath();
  ctx.arc(0, -4.0, 5.1, Math.PI * 1.02, Math.PI * 1.98);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(228, 242, 247, 0.95)';
  roundedRect(ctx, -3.7, -1.4, 7.4, 3.5, 1.6);
  ctx.fill();

  ctx.restore();
}

/** Bright red glossy puddle left behind by a run-over civilian or blown-up car. */
export function drawPuddle(ctx, puddle) {
  const grow = Math.max(0.05, Math.min(1, (puddle.age ?? 1) / 0.28));
  const r = puddle.radius;
  const seed = puddle.seed || 1;
  const rand = (n) => {
    const v = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const pools = [
    [0, 0, r, r * 0.82, (rand(1) - 0.5) * 0.6],
    [r * 0.32, r * 0.1, r * 0.68, r * 0.55, rand(2) * Math.PI],
    [-r * 0.34, r * 0.14, r * 0.62, r * 0.5, rand(3) * Math.PI],
    [r * 0.05, -r * 0.34, r * 0.6, r * 0.45, rand(4) * Math.PI],
  ];

  ctx.save();
  ctx.translate(puddle.x, puddle.y);
  ctx.scale(grow, grow);

  // Dark clotted rim + satellite splashes.
  ctx.fillStyle = 'rgba(104, 0, 10, 0.9)';
  for (const [ox, oy, rx, ry, rot] of pools) {
    ctx.beginPath();
    ctx.ellipse(ox, oy, rx, ry, rot, 0, TAU);
    ctx.fill();
  }
  for (let i = 0; i < 7; i++) {
    const a = rand(10 + i) * TAU;
    const d = r * (1.05 + rand(20 + i) * 0.55);
    const sr = Math.max(2, r * (0.07 + rand(30 + i) * 0.08));
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * d, Math.sin(a) * d * 0.88, sr * 1.25, sr, a, 0, TAU);
    ctx.fill();
  }

  // Bright red body.
  ctx.fillStyle = puddle.color || '#f30f24';
  for (const [ox, oy, rx, ry, rot] of pools) {
    ctx.beginPath();
    ctx.ellipse(ox * 0.94, oy * 0.94, rx * 0.86, ry * 0.84, rot, 0, TAU);
    ctx.fill();
  }

  // Wet highlights.
  ctx.fillStyle = 'rgba(255, 92, 104, 0.72)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.22, -r * 0.24, r * 0.34, r * 0.18, -0.4, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.34, -r * 0.32, r * 0.13, r * 0.06, -0.35, 0, TAU);
  ctx.fill();

  ctx.restore();
}

/** Red pulsing square + beacon marker at the drop-off point (theme accent). */
export function drawDropoffBeacon(ctx, beacon, time = 0, options = {}) {
  const { potato = false } = options;
  const pulse = 0.5 + 0.5 * Math.sin(time * 0.0065 + (beacon.phase || 0));
  const size = 70;

  ctx.save();
  ctx.translate(beacon.x, beacon.y);

  // Glow.
  if (!potato) {
    const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 86);
    glow.addColorStop(0, `rgba(255, 70, 90, ${0.24 + pulse * 0.11})`);
    glow.addColorStop(1, 'rgba(255, 70, 90, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 86, 0, TAU);
    ctx.fill();
  }

  // Expanding pulse rings.
  ctx.strokeStyle = `rgba(255, 96, 112, ${0.46 - pulse * 0.26})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 56 + pulse * 14, 0, TAU);
  ctx.stroke();

  const s = size + pulse * 6;
  ctx.fillStyle = `rgba(255, 52, 74, ${0.15 + pulse * 0.09})`;
  roundedRect(ctx, -s / 2, -s / 2, s, s, 15);
  ctx.fill();

  ctx.strokeStyle = '#ff4d5e';
  ctx.lineWidth = 4.5;
  roundedRect(ctx, -s / 2, -s / 2, s, s, 15);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 226, 230, 0.85)';
  ctx.lineWidth = 1.4;
  roundedRect(ctx, -s / 2 + 6, -s / 2 + 6, s - 12, s - 12, 10);
  ctx.stroke();

  // Corner brackets.
  ctx.strokeStyle = '#ffe6e9';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  const c = 16;
  const half = s / 2 - 5;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(sx * half, sy * (half - c));
    ctx.lineTo(sx * half, sy * half);
    ctx.lineTo(sx * (half - c), sy * half);
    ctx.stroke();
  }

  // Label plate.
  roundedRect(ctx, -27, -20, 54, 38, 9);
  ctx.fillStyle = 'rgba(46, 8, 15, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 140, 152, 0.6)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.fillStyle = '#ffe3e6';
  ctx.font = '800 14px Bahnschrift, "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DROP', 0, -2.5);

  // Downward arrow under the label.
  ctx.fillStyle = '#ff7b8a';
  ctx.beginPath();
  ctx.moveTo(-7, 21);
  ctx.lineTo(7, 21);
  ctx.lineTo(0, 30);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

export { roundedRect };
