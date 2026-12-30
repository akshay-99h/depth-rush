// Nine dives across three biomes. The core loop is the same everywhere —
// find the parts, fit them, beat the storm — because that loop is what the
// prototype is for. What changes between levels is the shape of the problem:
// how much water there is, how far down, how dark, and what is in it with you.
//
// Everything here is data. A level is applied by mutating the live CONFIG and
// PALETTE objects, so every system picks the new numbers up without knowing
// levels exist.
import { CONFIG } from './config.js';
import { PALETTE } from './world.js';

export const BIOMES = [
  {
    id: 'shelf',
    name: 'Continental Shelf',
    blurb: 'Sunlit water over a sand bed. Sharks work the shallows.',
    palette: { shallow: 0x3fb8ea, abyss: 0x0b4076 },
    depthFade: { fogNearSurface: 16, fogFarSurface: 62, fogNearDeep: 11, fogFarDeep: 46,
                 ambientSurface: 1.15, ambientDeep: 0.44, sunSurface: 1.95, sunDeep: 0.4 },
  },
  {
    id: 'trench',
    name: 'Kelp Trench',
    blurb: 'A silted cut in the shelf. Squid hang in the murk and rip at your tank.',
    palette: { shallow: 0x2e97cf, abyss: 0x08305e },
    depthFade: { fogNearSurface: 14, fogFarSurface: 50, fogNearDeep: 10, fogFarDeep: 36,
                 ambientSurface: 0.98, ambientDeep: 0.33, sunSurface: 1.65, sunDeep: 0.3 },
  },
  {
    id: 'vent',
    name: 'Abyssal Vent',
    blurb: 'Past the light. Your lamp is the only thing down here that is yours.',
    palette: { shallow: 0x2472ac, abyss: 0x041f42 },
    depthFade: { fogNearSurface: 13, fogFarSurface: 42, fogNearDeep: 9, fogFarDeep: 30,
                 ambientSurface: 0.8, ambientDeep: 0.2, sunSurface: 1.3, sunDeep: 0.16 },
  },
];

export const LEVELS = [
  // ---- Continental Shelf -------------------------------------------------
  {
    id: 'shelf-1', biome: 'shelf', name: 'Shakedown', objective: 'salvage',
    brief: 'Four boat parts on the sand. Learn the stick, the eye and the tank.',
    training: { skill: 'Air discipline', brief: "Surface before your tank drops below a quarter.",
      metric: 'minAir', compare: 'gte', target: 25, unit: '%' },
    world: { halfWidth: 13, halfDepth: 13, seabedY: -20 },
    storm: 480, goal: 4, partsInRocks: 2,
    spawn: { rocks: 10, tanks: 5, fins: 3, floodlights: 2 },
    enemies: [{ type: 'shark', count: 1 }],
  },
  {
    id: 'shelf-2', biome: 'shelf', name: 'Reef Break', objective: 'beacon',
    brief: 'Survey job: load beacons at the boat and plant them on the marked anchors.',
    training: { skill: 'Trip planning', brief: "Plant the whole survey in two dives or fewer.",
      metric: 'dives', compare: 'lte', target: 2, unit: ' dives' },
    world: { halfWidth: 16, halfDepth: 16, seabedY: -24 },
    storm: 480, goal: 5, partsInRocks: 3,
    spawn: { rocks: 14, tanks: 5, fins: 3, floodlights: 3 },
    enemies: [{ type: 'shark', count: 2 }],
  },
  {
    id: 'shelf-3', biome: 'shelf', name: 'Storm Front', objective: 'haul',
    brief: 'Cargo run. One crate at a time, and a crate makes you slow and thirsty.',
    training: { skill: 'Load handling', brief: "Land every crate without a single animal touching you.",
      metric: 'contacts', compare: 'lte', target: 0, unit: ' contacts' },
    world: { halfWidth: 17, halfDepth: 17, seabedY: -27 },
    storm: 420, goal: 5, partsInRocks: 3,
    spawn: { rocks: 15, tanks: 5, fins: 3, floodlights: 3 },
    enemies: [{ type: 'shark', count: 3 }, { type: 'squid', count: 1 }],
    depthFade: { ambientSurface: 0.95, sunSurface: 1.6 },
  },

  // ---- Kelp Trench -------------------------------------------------------
  {
    id: 'trench-1', biome: 'trench', name: 'Fogbank', objective: 'salvage',
    brief: 'Salvage in the murk. Squid do not kill you — they empty your tank.',
    training: { skill: 'Search pattern', brief: "Sweep at least 45% of the site before you finish.",
      metric: 'sweptPct', compare: 'gte', target: 45, unit: '%' },
    world: { halfWidth: 15, halfDepth: 15, seabedY: -32 },
    storm: 480, goal: 5, partsInRocks: 3,
    spawn: { rocks: 15, tanks: 6, fins: 3, floodlights: 4 },
    enemies: [{ type: 'squid', count: 2 }, { type: 'shark', count: 1 }],
  },
  {
    id: 'trench-2', biome: 'trench', name: 'The Narrows', objective: 'beacon',
    brief: 'Beacons in a tight, deep cut. Nowhere to boost to.',
    training: { skill: 'Reserve management', brief: "Never let the tank fall below a fifth in a confined cut.",
      metric: 'minAir', compare: 'gte', target: 20, unit: '%' },
    world: { halfWidth: 12, halfDepth: 12, seabedY: -38 },
    storm: 450, goal: 5, partsInRocks: 4,
    spawn: { rocks: 16, tanks: 6, fins: 3, floodlights: 4 },
    enemies: [{ type: 'squid', count: 3 }, { type: 'shark', count: 1 }],
  },
  {
    id: 'trench-3', biome: 'trench', name: 'Blackwater', objective: 'haul',
    brief: 'Crates, deep and unlit. Every trip is a long one.',
    training: { skill: 'Threat avoidance', brief: "Complete the run without taking a hit.",
      metric: 'contacts', compare: 'lte', target: 0, unit: ' contacts' },
    world: { halfWidth: 17, halfDepth: 17, seabedY: -42 },
    storm: 450, goal: 5, partsInRocks: 4,
    spawn: { rocks: 18, tanks: 7, fins: 3, floodlights: 5 },
    enemies: [{ type: 'squid', count: 3 }, { type: 'shark', count: 2 }, { type: 'jelly', count: 3 }],
  },

  // ---- Abyssal Vent ------------------------------------------------------
  {
    id: 'vent-1', biome: 'vent', name: 'First Descent', objective: 'salvage',
    brief: 'Salvage past the light. Jellies drift the column and will not chase.',
    training: { skill: 'Light discipline', brief: "Recover at least two floodlights before the bottom goes dark.",
      metric: 'lights', compare: 'gte', target: 2, unit: ' lights' },
    world: { halfWidth: 15, halfDepth: 15, seabedY: -48 },
    storm: 480, goal: 5, partsInRocks: 3,
    spawn: { rocks: 16, tanks: 7, fins: 4, floodlights: 5 },
    enemies: [{ type: 'jelly', count: 6 }, { type: 'squid', count: 2 }],
  },
  {
    id: 'vent-2', biome: 'vent', name: 'Cold Seep', objective: 'beacon',
    brief: 'Beacons at sixty fathoms, with everything that lives down here.',
    training: { skill: 'Dead reckoning', brief: "Find every anchor in three dives or fewer, with no landmarks.",
      metric: 'dives', compare: 'lte', target: 3, unit: ' dives' },
    world: { halfWidth: 18, halfDepth: 18, seabedY: -54 },
    storm: 480, goal: 5, partsInRocks: 4,
    spawn: { rocks: 18, tanks: 7, fins: 4, floodlights: 5 },
    enemies: [{ type: 'jelly', count: 7 }, { type: 'squid', count: 3 }, { type: 'shark', count: 2 }],
  },
  {
    id: 'vent-3', biome: 'vent', name: 'The Rift', objective: 'haul',
    brief: 'The long haul. Sixty metres of black water, one crate at a time.',
    training: { skill: 'Endurance', brief: "Bring the cargo home with a minute of weather to spare.",
      metric: 'timeLeft', compare: 'gte', target: 60, unit: 's' },
    world: { halfWidth: 20, halfDepth: 20, seabedY: -60 },
    storm: 480, goal: 5, partsInRocks: 5,
    spawn: { rocks: 20, tanks: 8, fins: 4, floodlights: 6 },
    enemies: [{ type: 'jelly', count: 8 }, { type: 'squid', count: 4 }, { type: 'shark', count: 3 }],
  },
];

export const getLevel = (id) => LEVELS.find((l) => l.id === id) ?? LEVELS[0];
export const getBiome = (id) => BIOMES.find((b) => b.id === id) ?? BIOMES[0];

// Mutate the shared CONFIG/PALETTE in place so every module sees the new level
// without needing to know a level system exists.
export function applyLevel(level) {
  const biome = getBiome(level.biome);

  Object.assign(CONFIG.world, level.world);
  CONFIG.run.stormSeconds = level.storm;
  Object.assign(CONFIG.spawn, level.spawn, {
    partsInRocks: Math.min(level.partsInRocks, level.goal),
  });
  CONFIG.parts = { count: level.goal };
  CONFIG.objectiveKind = level.objective;
  CONFIG.biome = level.biome;

  // Size the tank to the dive: the round trip to the bed, plus a constant
  // amount of working air on top. A level may override with `oxygenSeconds`.
  const depth = Math.abs(CONFIG.world.seabedY - CONFIG.world.surfaceY);
  const transit = (depth * 2) / CONFIG.oxygen.transitSpeed;
  const seconds = level.oxygenSeconds ?? (transit + CONFIG.oxygen.workingSeconds);
  CONFIG.oxygen.tankSeconds = seconds;
  CONFIG.oxygen.baseDrain = CONFIG.oxygen.max / seconds;
  CONFIG.training = level.training;
  CONFIG.enemies = level.enemies;

  Object.assign(CONFIG.depthFade, biome.depthFade, level.depthFade ?? {});
  PALETTE.shallow = biome.palette.shallow;
  PALETTE.abyss = biome.palette.abyss;

  // The boat sits in the middle of whatever water this level has.
  CONFIG.world.boatX = 0;
  CONFIG.world.boatZ = 0;
  CONFIG.world.boatY = 0;
  return level;
}

/* ---------------------------------------------------------------- progress */

const KEY = 'depthrush.progress.v1';

export function loadProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { cleared: raw.cleared ?? {}, best: raw.best ?? {}, stars: raw.stars ?? {} };
  } catch {
    return { cleared: {}, best: {}, stars: {} };
  }
}

// Stars rate the run, not just the win: one for finishing, one for doing what
// the dive set out to teach, one for getting home with time in hand. Only the
// best rating for a dive is kept.
export const MAX_STARS = 3;
export function ratingFor(outcome, s, stormSeconds) {
  if (outcome !== 'win') return 0;
  let n = 1;
  if (s.training?.met) n += 1;
  if (s.timeLeft >= stormSeconds * 0.25) n += 1;
  return n;
}

export function saveResult(levelId, outcome, score, stars = 0) {
  const p = loadProgress();
  if (outcome === 'win') p.cleared[levelId] = true;
  p.best[levelId] = Math.max(score, p.best[levelId] ?? 0);
  p.stars[levelId] = Math.max(stars, p.stars[levelId] ?? 0);
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
  return p;
}

// A recorded star is proof the dive was completed, even if an older save missed
// its `cleared` flag. One star is enough to progress; extra stars are mastery,
// not a requirement for unlocking the next mission.
export function isCleared(id, progress) {
  return !!progress?.cleared?.[id] || (progress?.stars?.[id] ?? 0) > 0;
}

// Dives unlock in order. The level map always shows every mission, but only
// the next one after any completed rating can be selected.
export function isUnlocked(id, progress) {
  const i = LEVELS.findIndex((l) => l.id === id);
  if (i <= 0) return true;
  return isCleared(LEVELS[i - 1].id, progress);
}

export function firstUnplayed(progress) {
  return (LEVELS.find((l) => !isCleared(l.id, progress) && isUnlocked(l.id, progress)) ?? LEVELS[0]).id;
}
