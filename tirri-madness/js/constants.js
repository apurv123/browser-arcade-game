// Tirri Madness — tunable constants.
// All gameplay numbers live here so the game is easy to balance.

export const TAU = Math.PI * 2;

export const WORLD = { width: 2400, height: 2400 };
export const CENTER = { x: 1200, y: 1200 };

// The looping arena: central roundabout + four cardinal roads + outer service loop.
export const ROUNDABOUT = {
  outerRadius: 380,
  islandRadius: 200,
  ringWidth: 180,
  lanes: [260, 330],
};

export const ROAD = {
  halfWidth: 110,
  width: 220,
  sidewalk: 14,
};

export const OUTER_LOOP = {
  radius: 900,
  width: 140,
  innerRadius: 830,
  outerRadius: 970,
  lanes: [870, 930],
};

export const BARRICADE = {
  thickness: 36,
  margin: 22,
  length: 310,
  bounce: -0.4, // perpendicular velocity multiplier on barricade hit
};

export const PLAYER_START = { x: 1200, y: 1650, angle: -Math.PI / 2 };

// Player & rival tirri (spec section 3.1).
export const RICKSHAW = {
  maxSpeed: 320,
  accel: 450,
  reverseAccelScale: 0.8,
  reverseMaxSpeed: 140,
  frictionBase: 0.25,
  turnSpeed: 3.2,
  width: 28,
  height: 46,
  radius: 22,
  highMaxSpeedScale: 1.45,
  highAccelScale: 1.45,
  highDuration: 7.0,
  highWobbleAmp: 1.1,
  highWobblePeriodMs: 180,
};

export const RIVAL = {
  baseSpeed: 185,
  speedPerShift: 24,
  maxSpeed: 285,
  accel: 300,
  turnSpeed: 3.0,
  width: 28,
  height: 46,
  radius: 22,
  passengerChance: 0.62,
  spawnDelay: 2.5,
};

export const CIVILIAN = {
  radius: 27,
  width: 42,
  height: 72,
  baseSpeed: 92,
  speedPerShift: 13,
  accel: 180,
  turnSpeed: 2.4,
  colors: ['#e8e4dc', '#c94b3b', '#3e7cb1', '#d7a53a', '#8a8f98', '#f2f2ef', '#5a8f6b', '#b8683d'],
};

export const KICK = {
  offset: 40,
  hitRadius: 45,
  cooldown: 0.6,
  knockback: 450,
  spinTime: 1.2,
  points: 150,
  spinRate: 9.5,
  knockbackDecay: 3.6,
};

export const COMBO = {
  max: 5,
  // +10 * combo per frame at 60 Hz == 600 * combo per second.
  pointsPerSecond: 600,
  // Combo climbs one step per this many seconds of continuous contact.
  stepSeconds: 0.38,
  // Combo cools down to x1 after this many seconds without scraping.
  holdSeconds: 2.1,
};

export const SCRAPE = {
  zonePadding: 14,
  sparksMin: 3,
  sparksMax: 5,
  slamShake: 0.15,
  slamRestitution: 0.45,
  headOnThreshold: 0.55, // |dot(contact normal, car forward)| above this = front/back
  headOnDepth: 4, // px inside body contact circle counted as a solid hit
  approachThreshold: 35, // px/s relative closing speed for a slam
};

export const LEAF = {
  count: 5,
  minCount: 4,
  maxCount: 6,
  pickupRadius: 36,
  duration: 7.0,
  swayDegrees: 3,
  swayPeriodMs: 1700,
  saturate: 1.6,
};

export const PASSENGER = {
  maxWaiting: 3,
  pickupRadius: 50,
  pickupPoints: 100,
  dropoffRadius: 56,
  dropoffPoints: 300,
  dropoffDistance: 315,
};

export const POLICE = {
  radius: 32,
  width: 48,
  height: 82,
  chaseRadius: 200,
  capturePadding: 0,
};

export const ENDLESS = {
  heatStep: 5000,
  extraCars: 2,
  extraRivals: 1,
  extraPolice: 0,
  maxExtraCars: 4,
  maxExtraRivals: 2,
  maxExtraPolice: 0,
};

// Hard caps so long / endless runs can never exhaust browser memory.
export const LIMITS = {
  civilianCars: 28,
  rivals: 8,
  police: 2,
  pedestrians: 20,
  puddles: 48,
  particles: 520,
  floaters: 28,
};

// Walking civilians on sidewalks and road crossings.
export const PEDESTRIAN = {
  count: 16,
  walkSpeed: 42,
  crossSpeed: 50,
  speedVariance: 0.18,
  radius: 10,
  killSpeedThreshold: 28,
  respawnDelay: 2.6,
  puddleRadius: 24,
  yieldLookahead: 56,
  crossingShare: 0.4, // fraction of pedestrians who cross roads instead of strolling sidewalks
};

// Over-scraping a civilian car blows it up; a slammed fare falls on the road.
export const EXPLOSION = {
  scrapeSeconds: 2.3, // continuous scraping before a civilian car explodes
  overheatWarnRatio: 0.6,
  scrapeCooldown: 0.55, // meter decay per second while not touching that car
  carPuddleRadius: 46,
  passengerPuddleRadius: 34,
};

// Solid city buildings: vehicles bounce off instead of driving over them.
// Building crashes never award points; a real hit throws a carried fare out
// to a scream + bright red puddle.
export const BUILDING = {
  bounce: -0.34, // normal velocity multiplier on impact (negative = rebound)
  impactSpeed: 30, // min normal closing speed (px/s) for a hit to register
  hardImpactSpeed: 70, // min closing speed for shake + combo reset + CRASH floater
  ejectSpeed: 30, // min closing speed that knocks the player's passenger out
  rivalEjectSpeed: 40, // min closing speed that knocks a rival's passenger out
  rivalStun: 0.85, // seconds a rival spins out after slamming a wall
  cooldown: 0.35, // seconds between registered wall hits for the same vehicle
  rivalShake: 0.12, // camera shake seconds when a rival slams a wall
};

// Spec section 3.6. target = cumulative score needed to finish the shift.
export const SHIFTS = [
  {
    level: 1,
    name: 'MORNING MIST',
    target: 1500,
    cars: 8,
    rivals: 2,
    police: 1,
    policeSpeed: 112,
    policeLabel: 'Slow',
    policeChase: 0,
    rivalSpeed: 185,
    carSpeed: 92,
    palette: 'morning',
  },
  {
    level: 2,
    name: 'OFFICE RUSH',
    target: 4000,
    cars: 14,
    rivals: 4,
    police: 2,
    policeSpeed: 150,
    policeLabel: 'Normal',
    policeChase: 0,
    rivalSpeed: 209,
    carSpeed: 105,
    palette: 'office',
  },
  {
    level: 3,
    name: 'AFTERNOON HEAT',
    target: 8000,
    cars: 20,
    rivals: 6,
    police: 2,
    policeSpeed: 185,
    policeLabel: 'Fast',
    policeChase: 0.42,
    rivalSpeed: 233,
    carSpeed: 118,
    palette: 'afternoon',
  },
  {
    level: 4,
    name: 'LATE NIGHT CHAOS',
    target: Infinity,
    cars: 24,
    rivals: 6,
    police: 2,
    policeSpeed: 214,
    policeLabel: 'Aggressive',
    policeChase: 0.62,
    rivalSpeed: 257,
    carSpeed: 131,
    palette: 'night',
  },
];

export const SETTINGS_DEFAULTS = {
  audio: true,
  potato: false,
  reducedMotion: false,
};

export const STORAGE_KEYS = {
  settings: 'tirri-madness:settings:v1',
  best: 'tirri-madness:best:v1',
};

// Camera / feel
export const CAMERA = {
  followRate: 6.5,
  lookAhead: 0.16,
  maxLookAhead: 70,
  shakeDecay: 4.5,
};

export const GAME_STATES = ['MENU', 'PLAYING', 'PAUSED', 'GAME_OVER'];

export const OFFROAD = {
  frictionBase: 0.02,
  maxSpeed: 130,
};

// Visual palettes per shift. Used by map.js when baking the world canvas.
export const PALETTES = {
  morning: {
    key: 'morning', isNight: false,
    ground: '#424a50', groundSpeck: 'rgba(255,255,255,0.035)',
    block: '#505a60', blockEdge: 'rgba(255,255,255,0.05)',
    sidewalk: '#a9b0ad', sidewalkEdge: '#7b8482',
    road: '#3c444a', roadEdge: 'rgba(233,235,225,0.55)',
    laneWhite: 'rgba(245,242,229,0.78)', laneYellow: 'rgba(255,199,89,0.9)',
    laneFaint: 'rgba(245,242,229,0.32)', paintText: 'rgba(243,239,226,0.36)',
    buildingColors: ['#5d6870', '#657179', '#525c65', '#6d7578', '#59656c', '#70767a', '#4d5c65'],
    roofColors: ['#7b878f', '#869198', '#6d7a83', '#8c918f', '#74818a', '#989a94'],
    buildingEdge: 'rgba(12,18,22,0.35)', shadow: 'rgba(4,10,14,0.28)',
    windowLit: 'rgba(255,214,150,0.45)', windowDark: 'rgba(20,30,38,0.35)', windowCool: 'rgba(160,205,220,0.4)',
    treeColors: ['#315c48', '#437259', '#3a6850', '#4f7d60'], treeTrunk: '#57463a', park: '#3e5a4a',
    lawn: '#3d6a4f', lawnDark: '#2f5740', path: '#a69e8a', plaza: '#bdb8aa', plazaEdge: '#8d897d',
    stone: '#d2cec3', stoneLight: '#e7e3d8', fountain: '#53a6b4', fountainLight: '#9ad7dd',
    waterLine: 'rgba(232,252,255,0.6)', crossRed: '#d64a40',
    lampGlow: 'rgba(255,211,150,0.22)', lampPost: '#30383d', signColor: 'rgba(244,240,228,0.58)',
    haze: 'rgba(222,215,205,0.08)', vignette: 'rgba(15,22,27,0.34)',
  },
  office: {
    key: 'office', isNight: false,
    ground: '#5a5f55', groundSpeck: 'rgba(255,255,255,0.04)',
    block: '#696d61', blockEdge: 'rgba(255,255,255,0.06)',
    sidewalk: '#d2c9b5', sidewalkEdge: '#9a927f',
    road: '#3b4147', roadEdge: 'rgba(255,248,228,0.58)',
    laneWhite: 'rgba(255,250,236,0.86)', laneYellow: 'rgba(255,193,62,0.95)',
    laneFaint: 'rgba(255,250,236,0.36)', paintText: 'rgba(255,246,224,0.4)',
    buildingColors: ['#b9aa91', '#a78f76', '#c7b8a1', '#8f9b9f', '#a8654f', '#cbb38d', '#7d8b88', '#b59a7d'],
    roofColors: ['#d4c7af', '#c4b49b', '#e1d5c0', '#aab2ae', '#c07d64', '#dccdae', '#98a3a0', '#cdb18e'],
    buildingEdge: 'rgba(31,24,16,0.32)', shadow: 'rgba(20,15,10,0.28)',
    windowLit: 'rgba(255,231,168,0.42)', windowDark: 'rgba(44,52,58,0.35)', windowCool: 'rgba(173,221,236,0.42)',
    treeColors: ['#2d6a3a', '#3f8449', '#498f50', '#36763f'], treeTrunk: '#6b4e36', park: '#4d7a48',
    lawn: '#3f7d45', lawnDark: '#2f6337', path: '#c7b897', plaza: '#d8cfba', plazaEdge: '#a59a84',
    stone: '#ece6d7', stoneLight: '#fbf6e9', fountain: '#3e9bbd', fountainLight: '#94d8eb',
    waterLine: 'rgba(240,253,255,0.7)', crossRed: '#d9453c',
    lampGlow: 'rgba(255,220,150,0.10)', lampPost: '#3a3f41', signColor: 'rgba(255,248,230,0.62)',
    haze: 'rgba(255,214,150,0.05)', vignette: 'rgba(35,27,16,0.26)',
  },
  afternoon: {
    key: 'afternoon', isNight: false,
    ground: '#6b5945', groundSpeck: 'rgba(255,235,200,0.04)',
    block: '#7d6a50', blockEdge: 'rgba(255,235,200,0.06)',
    sidewalk: '#cbb28a', sidewalkEdge: '#99815d',
    road: '#3f3a36', roadEdge: 'rgba(255,231,186,0.55)',
    laneWhite: 'rgba(255,240,208,0.8)', laneYellow: 'rgba(255,181,52,0.95)',
    laneFaint: 'rgba(255,240,208,0.34)', paintText: 'rgba(255,236,198,0.38)',
    buildingColors: ['#b27d56', '#c6945f', '#99694f', '#c4a171', '#8f7565', '#d0a56c', '#a37864', '#b89164'],
    roofColors: ['#d19b6c', '#dfb47e', '#b78462', '#dab887', '#ad8d78', '#e3ba84', '#bf9276', '#d0aa7c'],
    buildingEdge: 'rgba(38,22,10,0.34)', shadow: 'rgba(25,12,4,0.3)',
    windowLit: 'rgba(255,219,138,0.45)', windowDark: 'rgba(60,42,30,0.36)', windowCool: 'rgba(190,214,210,0.36)',
    treeColors: ['#6a753f', '#7b8648', '#5c6938', '#858d50'], treeTrunk: '#674b33', park: '#737449',
    lawn: '#777a43', lawnDark: '#5e6235', path: '#c4a87b', plaza: '#d8bc8f', plazaEdge: '#a48861',
    stone: '#ead7b6', stoneLight: '#f8e9cd', fountain: '#4f9eaa', fountainLight: '#9bd4d6',
    waterLine: 'rgba(240,251,244,0.65)', crossRed: '#d24a38',
    lampGlow: 'rgba(255,196,110,0.11)', lampPost: '#463d34', signColor: 'rgba(255,235,200,0.58)',
    haze: 'rgba(255,140,58,0.10)', vignette: 'rgba(48,25,8,0.32)',
  },
  night: {
    key: 'night', isNight: true,
    ground: '#111827', groundSpeck: 'rgba(160,190,255,0.045)',
    block: '#1b2437', blockEdge: 'rgba(150,180,255,0.07)',
    sidewalk: '#2a3347', sidewalkEdge: '#1a2133',
    road: '#1d2434', roadEdge: 'rgba(200,216,255,0.42)',
    laneWhite: 'rgba(224,233,255,0.68)', laneYellow: 'rgba(255,190,74,0.9)',
    laneFaint: 'rgba(224,233,255,0.26)', paintText: 'rgba(214,226,255,0.3)',
    buildingColors: ['#222b43', '#1c243a', '#29324e', '#252e47', '#2e2b47', '#1e2c44', '#27293d'],
    roofColors: ['#303b58', '#28334d', '#3a4564', '#2b344c', '#3f3a5a', '#2a3c59'],
    buildingEdge: 'rgba(0,0,0,0.5)', shadow: 'rgba(0,0,0,0.4)',
    windowLit: 'rgba(255,210,120,0.85)', windowDark: 'rgba(8,12,22,0.55)', windowCool: 'rgba(112,213,255,0.75)',
    treeColors: ['#17372f', '#1f463c', '#1b3d34', '#244b40'], treeTrunk: '#2c2a2a', park: '#1c3a34',
    lawn: '#1d4037', lawnDark: '#15312a', path: '#3d455a', plaza: '#3d455c', plazaEdge: '#282e42',
    stone: '#9aa5c0', stoneLight: '#c4cde3', fountain: '#2d8297', fountainLight: '#74cfe2',
    waterLine: 'rgba(210,247,255,0.65)', crossRed: '#ff6b63',
    lampGlow: 'rgba(255,196,104,0.44)', lampPost: '#0b1020', signColor: 'rgba(239,230,203,0.8)',
    haze: 'rgba(8,10,34,0.12)', vignette: 'rgba(0,0,10,0.5)',
  },
};
