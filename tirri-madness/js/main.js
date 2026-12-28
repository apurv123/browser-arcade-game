// Tirri Madness — entry point and main game loop.
// Orchestrates input, physics, rendering, effects and the UI/minimap.

import {
  WORLD, PLAYER_START, CAMERA, RICKSHAW, SHIFTS, PASSENGER, CENTER, LEAF, COMBO, SCRAPE, CIVILIAN,
  KICK, RIVAL, POLICE, ENDLESS, SETTINGS_DEFAULTS, STORAGE_KEYS, LIMITS, PEDESTRIAN, EXPLOSION, BUILDING,
} from './constants.js';
import { Input } from './input.js';
import {
  Rickshaw, CivilianCar, drawRickshaw, drawCivilianCar, drawPassenger, drawPedestrian, drawPuddle,
  drawDropoffBeacon, drawLeaf, drawPoliceVan,
} from './entities.js';
import {
  drawWorld, drawBarricades, drawAmbientOverlay, prepareWorld, BARRICADES, PICKUP_SPOTS,
  WAYPOINT_ROUTES, LEAF_SPOTS, DROPOFF_SPOTS, PEDESTRIAN_ROUTES, ROAD_NODES, BUILDINGS,
} from './map.js';
import {
  updatePlayer, fillWaitingPassengers, updatePassengerLoop, updateCivilians, updateCombo,
  resetCivilianTraffic, ensureCivilianCount, resetRivals, ensureRivalCount, tryKick, updateRivals,
  updateLeaves, resetLeaves, ensureLeaves, resetPolice, ensurePoliceCount, updatePolice,
  resetPedestrians, updatePedestrians, shiftConfigFor, spawnDropoffBeacon, addPuddle,
  resolveBuildingCollisions,
} from './physics.js';
import { UI, SoundManager } from './ui.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });

function loadSettings() {
  const loaded = { ...SETTINGS_DEFAULTS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.settings);
    if (raw) {
      const parsed = JSON.parse(raw);
      for (const key of Object.keys(loaded)) {
        if (typeof parsed[key] === 'boolean') loaded[key] = parsed[key];
      }
    }
  } catch { /* default settings when storage is unavailable */ }
  return loaded;
}

const settings = loadSettings();

let viewW = window.innerWidth;
let viewH = window.innerHeight;
let dpr = 1;

function resizeCanvas() {
  viewW = Math.max(1, window.innerWidth);
  viewH = Math.max(1, window.innerHeight);
  // Potato Mode renders at CSS-pixel resolution instead of the full DPR.
  dpr = settings.potato ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(viewH * dpr);
}
resizeCanvas();

const input = new Input();
input.attachTouch(document);
const ui = new UI();
const audio = new SoundManager();

const player = new Rickshaw(PLAYER_START.x, PLAYER_START.y, true, PLAYER_START.angle);

const game = {
  state: 'PLAYING',
  player,
  time: 0,
  score: 0,
  shiftLevel: 1,
  heatTier: 0,
  comboMultiplier: 1,
  comboProgress: 0,
  comboIdle: 0,
  paletteKey: SHIFTS[0].palette,
  waitingPassengers: [],
  beacon: null,
  leaves: [],
  rivals: [],
  civilians: [],
  police: [],
  pedestrians: [],
  puddles: [],
  particles: [],
  floaters: [],
  events: [],
  shakeTimer: 0,
  shakeStrength: 0,
  flashTimer: 0,
  passengerSpawnTimer: 0,
  trafficTopUpTimer: 0,
  scraping: false,
  nextCivilianId: 1,
  scrapeContacts: 0,
  slamCount: 0,
  wallCrashes: 0,
  lastSparkBurst: 0,
  explosions: 0,
  pedestriansHit: 0,
  nextRivalId: 1,
  kickCount: 0,
  leavesCollected: 0,
  policeChasing: false,
  nextPoliceId: 1,
  overReason: null,
  capturedBy: null,
  captureX: 0,
  captureY: 0,
  frozen: false,
  audio,
};

const camera = { x: 0, y: 0 };
let bestScore = 0;
try {
  const savedBest = Number(window.localStorage.getItem(STORAGE_KEYS.best));
  if (Number.isFinite(savedBest) && savedBest > 0) bestScore = Math.floor(savedBest);
} catch { /* storage may be unavailable */ }

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

function axisCamera(target, view, world) {
  if (view >= world) return (world - view) / 2;
  return clamp(target, 0, world - view);
}

function cameraTarget() {
  const speedX = Math.cos(player.angle) * player.speed;
  const speedY = Math.sin(player.angle) * player.speed;
  const lookX = clamp(speedX * CAMERA.lookAhead, -CAMERA.maxLookAhead, CAMERA.maxLookAhead);
  const lookY = clamp(speedY * CAMERA.lookAhead, -CAMERA.maxLookAhead, CAMERA.maxLookAhead);
  return { x: player.x - viewW / 2 + lookX, y: player.y - viewH / 2 + lookY };
}

function snapCamera() {
  const target = cameraTarget();
  camera.x = axisCamera(target.x, viewW, WORLD.width);
  camera.y = axisCamera(target.y, viewH, WORLD.height);
}

function updateCamera(dt) {
  const target = cameraTarget();
  const tx = axisCamera(target.x, viewW, WORLD.width);
  const ty = axisCamera(target.y, viewH, WORLD.height);
  const blend = 1 - Math.exp(-CAMERA.followRate * dt);
  camera.x += (tx - camera.x) * blend;
  camera.y += (ty - camera.y) * blend;
}

snapCamera();

// ---------------------------------------------------------------------------
// Settings (persisted) + audio unlock on the first user gesture
// ---------------------------------------------------------------------------

function persistSettings() {
  try {
    window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  } catch { /* ignore private-mode / quota errors */ }
}

function applySettings({ resize = false } = {}) {
  const wasPotato = document.body.classList.contains('is-potato');
  audio.setEnabled(settings.audio);
  document.body.classList.toggle('is-potato', !!settings.potato);
  document.body.classList.toggle('is-reduced-motion', !!settings.reducedMotion);
  ui.syncSettings(settings);
  if (resize && wasPotato !== !!settings.potato) {
    resizeCanvas();
    snapCamera();
  }
}

function setSetting(key, value) {
  if (!Object.prototype.hasOwnProperty.call(SETTINGS_DEFAULTS, key)) return;
  const beforePotato = settings.potato;
  settings[key] = !!value;
  persistSettings();
  applySettings({ resize: settings.potato !== beforePotato });
  if (key === 'audio' && settings.audio) {
    audio.unlock();
    audio.cue('pickup');
  }
}

function toggleSetting(key) {
  setSetting(key, !settings[key]);
}

function unlockAudioOnce() {
  if (settings.audio) audio.unlock();
}
window.addEventListener('pointerdown', unlockAudioOnce, { once: true, capture: true });
window.addEventListener('keydown', unlockAudioOnce, { once: true, capture: true });

applySettings({ resize: false });

// ---------------------------------------------------------------------------
// Floating score text + frame events
// ---------------------------------------------------------------------------

function addFloater(text, x, y, color = '#ffffff', size = 24, life = 1.15) {
  if (game.floaters.length >= LIMITS.floaters) game.floaters.shift();
  game.floaters.push({ text, x, y, color, size, life, maxLife: life });
}

function updateEffects(dt) {
  for (const puddle of game.puddles) puddle.age += dt;
  for (const f of game.floaters) {
    f.life -= dt;
    f.y -= 40 * dt;
  }
  if (game.floaters.length) {
    game.floaters = game.floaters.filter((f) => f.life > 0);
  }
  for (const p of game.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const dragRate = p.kind === 'smoke' ? 2.2
      : p.kind === 'fire' ? 2.6
        : p.kind === 'debris' ? 1.4
          : p.kind === 'blood' ? 2.4 : 3.4;
    const drag = Math.exp(-dragRate * dt);
    p.vx *= drag;
    p.vy *= drag;
    if (p.kind === 'smoke') p.size += 14 * dt;
    if (p.kind === 'debris') p.rot = (p.rot || 0) + (p.spin || 0) * dt;
  }
  if (game.particles.length) {
    game.particles = game.particles.filter((p) => p.life > 0);
  }
  // Hard caps: never let transient pools grow without bound on long runs.
  if (game.particles.length > LIMITS.particles) {
    game.particles.splice(0, game.particles.length - LIMITS.particles);
  }
  if (game.floaters.length > LIMITS.floaters) {
    game.floaters.splice(0, game.floaters.length - LIMITS.floaters);
  }
  if (game.puddles.length > LIMITS.puddles) {
    game.puddles.splice(0, game.puddles.length - LIMITS.puddles);
  }
  if (game.flashTimer > 0) game.flashTimer = Math.max(0, game.flashTimer - dt);
  if (game.shakeTimer > 0) {
    game.shakeTimer = Math.max(0, game.shakeTimer - dt);
    if (game.shakeTimer === 0) game.shakeStrength = 0;
  }
}

function processEvents() {
  for (const ev of game.events) {
    if (ev.type === 'pickup') {
      addFloater(`+${ev.points} PICKUP`, ev.x, ev.y - 38, '#ffe17a', 23);
      audio.cue('pickup');
    } else if (ev.type === 'dropoff') {
      addFloater(`+${ev.points} DROP-OFF`, ev.x, ev.y - 46, '#ff7d8a', 28, 1.35);
      audio.cue('drop');
    } else if (ev.type === 'slam') {
      addFloater('SLAM!', ev.x, ev.y - 34, '#ff8a7a', 27, 1.05);
      audio.cue('slam');
    } else if (ev.type === 'combo') {
      addFloater(`COMBO x${ev.combo}`, player.x, player.y - 54, '#ffd166', 22, 0.8);
    } else if (ev.type === 'kickSwing') {
      audio.play('kick', { volume: ev.hit ? 0.8 : 0.42, rate: ev.hit ? 1 : 0.86 });
      if (ev.hit) game.shakeTimer = Math.max(game.shakeTimer || 0, 0.08);
    } else if (ev.type === 'rivalKicked') {
      addFloater(`KICKED! +${ev.points}`, ev.x, ev.y - 38, '#ffe66d', 27, 1.25);
      if (ev.transferred) {
        addFloater('FARE STOLEN!', player.x, player.y - 72, '#ff8f9a', 21, 1.2);
        audio.cue('pickup');
      }
    } else if (ev.type === 'leaf') {
      addFloater('GREEN LEAF! 7s TURBO', ev.x, ev.y - 44, '#a6ff6e', 26, 1.4);
      audio.cue('leaf');
    } else if (ev.type === 'overheat') {
      addFloater('OVERHEATING!', ev.x, ev.y - 48, '#ff9d4d', 20, 0.8);
      audio.cue('overheat');
    } else if (ev.type === 'explosion') {
      addFloater('BOOM!', ev.x, ev.y - 42, '#ffb347', 30, 1.2);
      audio.cue('boom');
      // A car full of people goes up: overlapping, pitched screams.
      audio.cue('scream', { pitch: 1.06, volume: 1.0, delay: 0.03 });
      audio.cue('scream', { pitch: 0.82, volume: 0.9, delay: 0.16 });
      audio.cue('scream', { pitch: 1.24, volume: 0.85, delay: 0.3 });
      audio.cue('scream', { pitch: 0.94, volume: 0.8, delay: 0.46 });
    } else if (ev.type === 'wallCrash') {
      // Solid building crash: never scores points, just noise and bruised egos.
      const contactX = ev.x ?? player.x;
      const contactY = ev.y ?? player.y;
      if (ev.hard) {
        addFloater(ev.by === 'player' ? 'WALL CRASH!' : 'RIVAL CRASH!', contactX, contactY - 40,
          ev.by === 'player' ? '#ff8a7a' : '#ffd166', ev.by === 'player' ? 25 : 22, 1.05);
      }
      audio.cue('crash', {
        volume: ev.hard ? 1.0 : 0.55,
        pitch: ev.by === 'player' ? 1.0 : 1.14,
      });
    } else if (ev.type === 'passengerEjected') {
      addFloater('FARE DOWN!', ev.x, ev.y - 38, '#ff6b6b', 24, 1.2);
      audio.cue('scream', { pitch: 0.88 + Math.random() * 0.24, volume: 1.0 });
    } else if (ev.type === 'pedestrianHit') {
      addFloater(ev.by === 'player' ? 'SCREAM!' : 'ROADKILL!', ev.x, ev.y - 34, '#ff6b6b', 21, 0.95);
      audio.cue('scream', { pitch: 0.84 + Math.random() * 0.4, volume: 0.95 });
    } else if (ev.type === 'capture') {
      // Handled by onGameOver(); the frozen frame keeps the capture pose.
      game.shakeTimer = 0;
      game.shakeStrength = 0;
    }
  }
  game.events.length = 0;
}

function drawKickArc(ctx, now) {
  if (player.kickFlash <= 0 || player.kickSide === 0) return;
  const t = 1 - player.kickFlash / 0.18;
  const side = player.kickSide;
  const px = player.x;
  const py = player.y;
  const baseAngle = player.angle + side * Math.PI / 2;
  const radius = KICK.offset + (1 - Math.abs(t * 2 - 1)) * 8;
  const alpha = Math.max(0, 1 - t);
  ctx.save();
  ctx.strokeStyle = `rgba(255, 232, 120, ${alpha * 0.85})`;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(px, py, radius, baseAngle - 0.7, baseAngle + 0.7);
  ctx.stroke();
  ctx.restore();
}

function drawParticles(ctx) {
  ctx.save();
  for (const p of game.particles) {
    const a = clamp(p.life / p.maxLife, 0, 1);
    if (p.kind === 'spark') {
      ctx.globalAlpha = a;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      ctx.stroke();
    } else if (p.kind === 'smoke') {
      ctx.globalAlpha = a * 0.55;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'fire') {
      const r = p.size * (0.5 + 0.5 * a);
      ctx.globalAlpha = Math.min(1, a * 1.35);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      if (a > 0.32) {
        ctx.globalAlpha = Math.min(1, a * 0.95);
        ctx.fillStyle = '#fff3b8';
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (p.kind === 'debris') {
      ctx.globalAlpha = Math.min(1, a * 1.7);
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, (p.size * 2) / 3);
      ctx.restore();
    } else if (p.kind === 'blood') {
      ctx.globalAlpha = Math.min(1, a * 1.9);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.size, p.size * 0.78, p.rot || 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawFloaters(ctx) {
  for (const f of game.floaters) {
    const lifeRatio = clamp(f.life / f.maxLife, 0, 1);
    const age = f.maxLife - f.life;
    const pop = age < 0.16 ? 0.72 + (age / 0.16) * 0.4 : 1.12 - Math.min(1, (age - 0.16) / 0.22) * 0.12;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.scale(pop, pop);
    ctx.globalAlpha = Math.min(1, lifeRatio * 2.4);
    ctx.font = `900 ${f.size}px Bahnschrift, Impact, "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(7, 12, 16, 0.86)';
    ctx.strokeText(f.text, 0, 0);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, 0, 0);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Shift progression + endless escalation
// ---------------------------------------------------------------------------

function endlessExtras(tier) {
  const t = Math.max(0, tier);
  return {
    cars: Math.min(ENDLESS.maxExtraCars, t * ENDLESS.extraCars),
    rivals: Math.min(ENDLESS.maxExtraRivals, t * ENDLESS.extraRivals),
    police: Math.min(ENDLESS.maxExtraPolice, t * ENDLESS.extraPolice),
  };
}

function rosterForShift(cfg, tier = 0) {
  const extra = cfg.level >= SHIFTS.length ? endlessExtras(tier) : { cars: 0, rivals: 0, police: 0 };
  // Hard caps keep rival / PCR / civilian counts bounded even on endless runs.
  return {
    cars: Math.min(LIMITS.civilianCars, cfg.cars + extra.cars),
    rivals: Math.min(LIMITS.rivals, cfg.rivals + extra.rivals),
    police: Math.min(LIMITS.police, cfg.police + extra.police),
  };
}

function rosterSubtitle(cfg, tier = 0) {
  const roster = rosterForShift(cfg, tier);
  const vanWord = roster.police === 1 ? 'PCR van' : 'PCR vans';
  return `${roster.cars} cars · ${roster.rivals} rivals · ${roster.police} ${cfg.policeLabel.toLowerCase()} ${vanWord}`;
}

function topUpRoster(cfg, tier = 0) {
  const roster = rosterForShift(cfg, tier);
  ensureCivilianCount(game, roster.cars);
  ensureRivalCount(game, roster.rivals);
  ensurePoliceCount(game, roster.police);
}

function advanceShift(cfg) {
  const endless = cfg.level >= SHIFTS.length;
  // Warm the next palette's baked canvas before it is shown to avoid a hitch.
  prepareWorld(cfg.palette);
  game.shiftLevel = cfg.level;
  game.paletteKey = cfg.palette;
  game.heatTier = 0;
  topUpRoster(cfg, 0);

  ui.showShiftBanner({
    kicker: endless ? 'SHIFT 4/4 · ENDLESS' : `SHIFT ${cfg.level}/4 · SHIFT UP`,
    title: cfg.name,
    sub: rosterSubtitle(cfg, 0),
    tone: endless ? 'endless' : 'shift',
    duration: endless ? 3200 : 2800,
  });
  addFloater(`SHIFT ${cfg.level}!`, player.x, player.y - 68, '#ffd166', 28, 1.35);
  audio.cue('heat');
  audio.play('horn', { volume: 0.42, rate: 0.95 + cfg.level * 0.035 });
}

/** Promote shifts at cumulative score thresholds and scale endless heat tiers. */
function checkShiftProgression() {
  while (game.shiftLevel < SHIFTS.length) {
    const current = SHIFTS[game.shiftLevel - 1];
    if (game.score < current.target) break;
    advanceShift(SHIFTS[game.shiftLevel]);
  }

  if (game.shiftLevel >= SHIFTS.length) {
    const endlessCfg = SHIFTS[SHIFTS.length - 1];
    const endlessStart = SHIFTS[SHIFTS.length - 2].target;
    const tier = Math.max(0, Math.floor(Math.max(0, game.score - endlessStart) / ENDLESS.heatStep));
    if (tier > game.heatTier) {
      game.heatTier = tier;
      topUpRoster(endlessCfg, tier);
      ui.showShiftBanner({
        kicker: 'ENDLESS ESCALATION',
        title: `HEAT LEVEL ${tier + 1}`,
        sub: rosterSubtitle(endlessCfg, tier),
        tone: 'endless',
        duration: 3000,
      });
      addFloater('MORE HEAT!', player.x, player.y - 64, '#ffb347', 24, 1.2);
      audio.cue('heat');
    }
  }
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

function update(dt) {
  game.time += dt;
  updatePlayer(player, input, dt, game);
  if (input.consume('horn')) {
    audio.play('horn', { volume: 0.72 });
    addFloater('PEEP PEEP!', player.x, player.y - 54, '#ffe17a', 21, 0.7);
  }
  if (input.consume('kickLeft')) tryKick(game, -1);
  if (input.consume('kickRight')) tryKick(game, 1);
  updateCivilians(game, dt);
  updateRivals(game, dt);
  updatePedestrians(game, dt);
  updateLeaves(game, dt);
  updatePolice(game, dt);
  if (game.state !== 'PLAYING') {
    // Capture happened this frame: stop gameplay updates, keep the frame.
    audio.setLoop('scratch', false);
    audio.setLoop('siren', true);
    processEvents();
    return;
  }
  updateCombo(game, dt, game.scraping);
  updatePassengerLoop(game, dt);
  checkShiftProgression();
  // Replenish blown-up civilian cars after a short beat (capped to the shift roster).
  game.trafficTopUpTimer = Math.max(0, (game.trafficTopUpTimer || 0) - dt);
  if (game.trafficTopUpTimer <= 0) {
    const cfg = shiftConfigFor(game.shiftLevel);
    ensureCivilianCount(game, rosterForShift(cfg, game.heatTier).cars);
    game.trafficTopUpTimer = 1.2;
  }
  updateEffects(dt);
  processEvents();
  updateCamera(dt);
  audio.setLoop('scratch', game.scraping);
  audio.setLoop('siren', !!game.policeChasing);
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

function render() {
  const now = performance.now();
  const paletteKey = game.paletteKey;
  const high = player.highTimer > 0;
  const highActive = high && game.state === 'PLAYING';
  const potato = settings.potato;
  const reducedMotion = settings.reducedMotion;

  // CSS saturate(1.6) on the game canvas during Green Leaf high.
  document.body.classList.toggle('is-high', highActive);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#161a1e';
  ctx.fillRect(0, 0, viewW, viewH);

  // ±3° camera sway while high (skipped with Reduced Motion).
  const sway = highActive && !reducedMotion
    ? Math.sin((now / LEAF.swayPeriodMs) * Math.PI * 2) * (LEAF.swayDegrees * Math.PI / 180)
    : 0;
  game.cameraSway = sway;
  game.cameraSwayDeg = sway * 180 / Math.PI;

  ctx.save();
  if (sway !== 0) {
    ctx.translate(viewW / 2, viewH / 2);
    ctx.rotate(sway);
    ctx.translate(-viewW / 2, -viewH / 2);
  }
  // Short impact shake (slam 0.15 s, kick 0.08 s); disabled by Reduced Motion.
  if (game.shakeTimer > 0 && !reducedMotion) {
    const decay = Math.min(1, game.shakeTimer / SCRAPE.slamShake);
    const amp = 11 * decay * Math.max(0.45, game.shakeStrength || 0);
    ctx.translate((Math.random() - 0.5) * 2 * amp, (Math.random() - 0.5) * 2 * amp);
  }
  ctx.translate(-Math.round(camera.x * 100) / 100, -Math.round(camera.y * 100) / 100);

  drawWorld(ctx, paletteKey);
  // Puddles sit underneath everything that moves.
  for (const puddle of game.puddles) drawPuddle(ctx, puddle);
  drawBarricades(ctx, now, { potato, reducedMotion });

  if (game.beacon) drawDropoffBeacon(ctx, game.beacon, now, { potato });
  for (const passenger of game.waitingPassengers) drawPassenger(ctx, passenger, now, { potato });
  for (const ped of game.pedestrians) {
    if (ped.active) drawPedestrian(ctx, ped, now, { potato });
  }
  for (const leaf of game.leaves) {
    if (leaf.active) drawLeaf(ctx, leaf, now, { potato });
  }

  for (const car of game.civilians) {
    if (car.active) drawCivilianCar(ctx, car, { paletteKey, potato });
  }

  for (const van of game.police) {
    if (van.active) drawPoliceVan(ctx, van, { time: now, potato });
  }

  for (const rival of game.rivals) {
    if (rival.active) drawRickshaw(ctx, rival, { time: now, potato });
  }

  drawRickshaw(ctx, player, { time: now, potato });
  drawKickArc(ctx, now);
  drawParticles(ctx);
  drawFloaters(ctx);

  ctx.restore();

  // Brief warm blast flash on car explosions (skipped with Reduced Motion).
  if (game.flashTimer > 0 && !reducedMotion) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.5, (game.flashTimer / 0.22) * 0.45);
    ctx.fillStyle = '#ffd08a';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.restore();
  }

  drawAmbientOverlay(ctx, paletteKey, viewW, viewH);

  ui.updateHud(game, player);
  ui.renderMinimap(game, player, now);
}

// ---------------------------------------------------------------------------
// State transitions: menu, playing, paused, game over
// ---------------------------------------------------------------------------

let settingsOpen = false;
let lastTime = 0;
let lastDt = 0;

function openSettings() {
  if (game.state === 'GAME_OVER') return;
  if (game.state === 'PLAYING') pauseGame({ focus: false });
  settingsOpen = true;
  ui.syncSettings(settings);
  ui.showSettings(true);
}

function closeSettings({ restoreFocus = true } = {}) {
  if (settingsOpen) ui.showSettings(false);
  settingsOpen = false;
  if (!restoreFocus) return;
  if (game.state === 'MENU') ui.focusIn(ui.el.startScreen, '#btn-start');
  else if (game.state === 'PAUSED') ui.focusIn(ui.el.pauseScreen, '#btn-resume');
}

function pauseGame({ focus = true } = {}) {
  if (game.state !== 'PLAYING') return;
  game.state = 'PAUSED';
  document.body.dataset.state = 'PAUSED';
  document.body.classList.remove('is-high');
  input.clearHeld();
  input.pressed.clear();
  audio.setLoop('scratch', false);
  audio.setLoop('siren', false);
  ui.showPause(true, {
    score: Math.round(game.score),
    shiftLevel: game.shiftLevel,
    focus,
  });
}

function resumeGame() {
  if (game.state !== 'PAUSED') return;
  audio.unlock();
  game.state = 'PLAYING';
  document.body.dataset.state = 'PLAYING';
  closeSettings({ restoreFocus: false });
  ui.showPause(false);
  input.pressed.clear();
  lastTime = 0;
  lastDt = 0;
}

function onGameOver() {
  if (game.frozen) return;
  game.frozen = true;
  game.policeChasing = true;
  settingsOpen = false;
  ui.showSettings(false);
  ui.showPause(false);
  ui.hideShiftBanner();
  input.clearHeld();
  input.pressed.clear();
  document.body.classList.remove('is-high');
  document.body.dataset.state = 'GAME_OVER';
  audio.setLoop('scratch', false);
  audio.setLoop('siren', true);

  const finalScore = Math.max(0, Math.round(game.score));
  game.finalScore = finalScore;
  const newBest = finalScore > bestScore;
  if (newBest) {
    bestScore = finalScore;
    try { window.localStorage.setItem(STORAGE_KEYS.best, String(bestScore)); } catch { /* ignore */ }
  }
  ui.setBest(bestScore);
  ui.showGameOver({
    score: finalScore,
    shiftLevel: game.shiftLevel,
    best: bestScore,
    newBest,
  });
}

/** Reset the whole run. targetState is 'MENU' at boot or 'PLAYING' on start/restart. */
function resetRun(targetState = 'PLAYING') {
  const state = targetState === 'MENU' ? 'MENU' : 'PLAYING';
  settingsOpen = false;
  input.clearHeld();
  input.pressed.clear();

  Object.assign(player, {
    x: PLAYER_START.x,
    y: PLAYER_START.y,
    angle: PLAYER_START.angle,
    speed: 0,
    vx: 0,
    vy: 0,
    maxSpeed: RICKSHAW.maxSpeed,
    hasPassenger: false,
    passengerLook: null,
    highTimer: 0,
    kickCooldown: 0,
    kickFlash: 0,
    kickSide: 0,
    spinOutTimer: 0,
    wallCooldown: 0,
    offRoad: false,
    active: true,
  });

  Object.assign(game, {
    state,
    time: 0,
    score: 0,
    finalScore: 0,
    shiftLevel: 1,
    heatTier: 0,
    paletteKey: SHIFTS[0].palette,
    comboMultiplier: 1,
    comboProgress: 0,
    comboIdle: 0,
    waitingPassengers: [],
    beacon: null,
    leaves: [],
    rivals: [],
    civilians: [],
    police: [],
    pedestrians: [],
    puddles: [],
    particles: [],
    floaters: [],
    events: [],
    shakeTimer: 0,
    shakeStrength: 0,
    flashTimer: 0,
    passengerSpawnTimer: 0,
    trafficTopUpTimer: 0,
    scraping: false,
    nextCivilianId: 1,
    scrapeContacts: 0,
    slamCount: 0,
    wallCrashes: 0,
    lastSparkBurst: 0,
    explosions: 0,
    pedestriansHit: 0,
    nextRivalId: 1,
    kickCount: 0,
    leavesCollected: 0,
    policeChasing: false,
    nextPoliceId: 1,
    overReason: null,
    capturedBy: null,
    captureX: 0,
    captureY: 0,
    frozen: false,
    cameraSway: 0,
    cameraSwayDeg: 0,
  });

  document.body.dataset.state = state;
  document.body.classList.remove('is-high');
  ui.showSettings(false);
  ui.hideGameOver();
  ui.showPause(false);
  ui.hideShiftBanner();
  ui.clearToast();
  ui.setBest(bestScore);
  audio.setLoop('scratch', false);
  audio.setLoop('siren', false);

  prepareWorld(SHIFTS[0].palette);
  fillWaitingPassengers(game);
  resetCivilianTraffic(game, SHIFTS[0].cars);
  resetRivals(game, SHIFTS[0].rivals);
  resetLeaves(game);
  resetPolice(game, SHIFTS[0].police);
  resetPedestrians(game);

  if (state === 'MENU') {
    ui.showStart(true, { best: bestScore, focus: true });
  } else {
    ui.showStart(false);
    const cfg = SHIFTS[0];
    ui.showShiftBanner({
      kicker: 'SHIFT 1/4 · GO!',
      title: cfg.name,
      sub: rosterSubtitle(cfg, 0),
      tone: 'shift',
      duration: 2500,
    });
  }

  snapCamera();
  lastTime = 0;
  lastDt = 0;
}

/** Fresh run from the menu, pause dialog or PLAY AGAIN button. */
function startRun() {
  audio.unlock();
  resetRun('PLAYING');
  applySettings();
  if (settings.audio) {
    audio.play('horn', { volume: 0.55, rate: 1.03 });
    audio.cue('heat');
  }
}

/** Abandon the current run (paused or game over) and return to the title screen. */
function quitToMenu() {
  resetRun('MENU');
}

function gameLoop(timestamp) {
  if (lastTime === 0) lastTime = timestamp;
  const dt = Math.min(Math.max((timestamp - lastTime) / 1000, 0), 0.05);
  lastTime = timestamp;
  lastDt = dt;

  // Mute works in every state and persists to settings.
  if (input.consume('mute')) {
    toggleSetting('audio');
    if (game.state === 'PLAYING') {
      ui.showToast(settings.audio ? 'AUDIO ON' : 'AUDIO MUTED', settings.audio ? 'good' : 'warn', 1400);
    }
  }

  // Esc / P closes settings, pauses a live run, or resumes a paused one.
  if (input.consume('pause')) {
    if (settingsOpen) closeSettings();
    else if (game.state === 'PLAYING') pauseGame();
    else if (game.state === 'PAUSED') resumeGame();
  }

  if (game.state === 'MENU') {
    if (!settingsOpen && input.consume('start')) {
      startRun();
      input.endFrame();
      requestAnimationFrame(gameLoop);
      return;
    }
    input.endFrame();
    render();
    requestAnimationFrame(gameLoop);
    return;
  }

  if (game.state === 'PAUSED') {
    if (!settingsOpen && input.consume('start')) {
      resumeGame();
      input.endFrame();
      requestAnimationFrame(gameLoop);
      return;
    }
    input.endFrame();
    // Keep re-rendering the still frame so Potato / Reduced Motion apply live.
    render();
    requestAnimationFrame(gameLoop);
    return;
  }

  if (game.state === 'GAME_OVER') {
    if (!settingsOpen && (input.consume('restart') || input.consume('start'))) {
      startRun();
      input.endFrame();
      requestAnimationFrame(gameLoop);
      return;
    }
    input.endFrame();
    if (!game.frozen) {
      onGameOver();
      render();
    }
    // Frozen frame: intentionally skip render so the capture pose stays exact.
    requestAnimationFrame(gameLoop);
    return;
  }

  if (settingsOpen) {
    // Settings should never sit on top of a live run.
    pauseGame({ focus: false });
    input.endFrame();
    render();
    requestAnimationFrame(gameLoop);
    return;
  }

  update(dt);
  if (game.state !== 'PLAYING') onGameOver();
  input.endFrame();
  render();
  requestAnimationFrame(gameLoop);
}

// ---------------------------------------------------------------------------
// DOM wiring
// ---------------------------------------------------------------------------

document.getElementById('btn-start')?.addEventListener('click', startRun);
document.getElementById('btn-menu-settings')?.addEventListener('click', openSettings);
document.getElementById('btn-resume')?.addEventListener('click', resumeGame);
document.getElementById('btn-pause')?.addEventListener('click', () => pauseGame({ focus: true }));
document.getElementById('btn-pause-restart')?.addEventListener('click', startRun);
document.getElementById('btn-pause-settings')?.addEventListener('click', openSettings);
document.getElementById('btn-pause-menu')?.addEventListener('click', quitToMenu);
document.getElementById('btn-settings')?.addEventListener('click', openSettings);
document.getElementById('btn-close-settings')?.addEventListener('click', () => closeSettings());
document.getElementById('btn-restart')?.addEventListener('click', startRun);
document.getElementById('btn-gameover-menu')?.addEventListener('click', quitToMenu);

for (const row of ui.settingRows) {
  row.addEventListener('click', () => {
    setSetting(row.dataset.setting, row.getAttribute('aria-checked') !== 'true');
  });
}

window.addEventListener('resize', () => {
  resizeCanvas();
  snapCamera();
  if (game.state === 'GAME_OVER' && game.frozen) render();
});

// ---------------------------------------------------------------------------
// Modal focus management: keep Tab/Shift+Tab cycling inside the top dialog
// ---------------------------------------------------------------------------

const DIALOG_DEFAULT_FOCUS = {
  settings: '#setting-audio',
  gameOver: '#btn-restart',
  pause: '#btn-resume',
  menu: '#btn-start',
};

function activeDialog() {
  if (!ui.el.settingsPanel?.hidden) return { el: ui.el.settingsPanel, key: 'settings' };
  if (!ui.el.gameOver?.hidden) return { el: ui.el.gameOver, key: 'gameOver' };
  if (!ui.el.pauseScreen?.hidden) return { el: ui.el.pauseScreen, key: 'pause' };
  if (!ui.el.startScreen?.hidden) return { el: ui.el.startScreen, key: 'menu' };
  return null;
}

function dialogFocusables(root) {
  return Array.from(root.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
    .filter((el) => !el.hidden && el.getClientRects().length > 0);
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return;
  const dialog = activeDialog();
  if (!dialog) return;
  const focusables = dialogFocusables(dialog.el);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;
  const inside = dialog.el.contains(active);
  if (event.shiftKey) {
    if (!inside || active === first) {
      event.preventDefault();
      last.focus();
    }
  } else if (!inside || active === last) {
    event.preventDefault();
    first.focus();
  }
});

document.addEventListener('focusin', (event) => {
  const dialog = activeDialog();
  if (!dialog || dialog.el.contains(event.target)) return;
  ui.focusIn(dialog.el, DIALOG_DEFAULT_FOCUS[dialog.key]);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === 'PLAYING') pauseGame({ focus: true });
});

// Debug handle used by smoke tests (read/write game state, no cheat UI).
// __VIRUS_DEBUG__ stays as a backwards-compatible alias of __TIRRI_DEBUG__.
const debugHandle = {
  get state() { return game.state; },
  get dt() { return lastDt; },
  get view() { return { w: viewW, h: viewH, dpr }; },
  get best() { return bestScore; },
  get frozen() { return game.frozen; },
  get settingsOpen() { return settingsOpen; },
  get overlays() {
    return {
      menu: !ui.el.startScreen?.hidden,
      pause: !ui.el.pauseScreen?.hidden,
      settings: !ui.el.settingsPanel?.hidden,
      gameOver: !ui.el.gameOver?.hidden,
      banner: !!ui.el.shiftBanner?.classList.contains('is-visible'),
    };
  },
  game,
  player,
  camera,
  input,
  ui,
  constants: {
    RICKSHAW, PASSENGER, LEAF, COMBO, CENTER, SCRAPE, CIVILIAN, KICK, RIVAL, POLICE, ENDLESS,
    SHIFTS, SETTINGS_DEFAULTS, STORAGE_KEYS, LIMITS, PEDESTRIAN, EXPLOSION, BUILDING,
  },
  map: {
    barricades: BARRICADES, buildings: BUILDINGS, pickupSpots: PICKUP_SPOTS, dropoffSpots: DROPOFF_SPOTS,
    pedestrianRoutes: PEDESTRIAN_ROUTES, roadNodes: ROAD_NODES, routes: WAYPOINT_ROUTES,
    leafSpots: LEAF_SPOTS,
  },
  actions: {
    resetCivilianTraffic, ensureCivilianCount, resetRivals, ensureRivalCount, tryKick,
    resetLeaves, ensureLeaves, updateLeaves, resetPolice, ensurePoliceCount, updatePolice,
    resetPedestrians, updatePedestrians, spawnDropoffBeacon, addPuddle, shiftConfigFor,
    resolveBuildingCollisions,
    resetRun, startRun, pauseGame, resumeGame, openSettings, closeSettings, setSetting,
    checkShiftProgression, topUpRoster,
  },
  settings,
};
window.__TIRRI_DEBUG__ = debugHandle;
window.__VIRUS_DEBUG__ = debugHandle;

resetRun('MENU');
requestAnimationFrame(gameLoop);
