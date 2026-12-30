// Screen flow and wiring:
//   landing -> start -> [intro film] -> alert -> boat <-> dive -> end
// with settings as a modal over any of them, and level select reachable from
// the end screen.
import { createRenderer, createCamera, createScene, buildEnvironment } from './world.js';
import { Stick, DragLook, bindHold, bindKeyboard } from './joystick.js';
import { Audio } from './audio.js';
import { Game } from './game.js';
import { Hud } from './hud.js';
import { initFeel, refuse, buzz, setBuzz, canBuzz } from './feel.js';
import { Minimap } from './minimap.js';
import { Tilt } from './tilt.js';
import { CONFIG } from './config.js';
import { LEVELS, BIOMES, applyLevel, getLevel, getBiome, loadProgress, saveResult,
         isCleared, isUnlocked, firstUnplayed, ratingFor, MAX_STARS } from './levels.js';
import { startLanding } from './landing.js';
import { hydrateAssets, resolve, video } from './assets.js';

// Point every [data-asset] element in the markup at its image up front.
hydrateAssets();


const $ = (id) => document.getElementById(id);

const canvas = $('game');
const renderer = createRenderer(canvas);
const camera = createCamera();
const { scene, sun, ambient, sea } = createScene(renderer);
const audio = new Audio();
const moveStick = new Stick($('move-stick'), $('move-stick').querySelector('.stick-knob'));
const lookStick = new Stick($('look-stick'), $('look-stick').querySelector('.stick-knob'));
const panStick = new Stick($('pan-stick'), $('pan-stick').querySelector('.stick-knob'));
const boatLook = new DragLook($('boat-look'));
const tilt = new Tilt();
const hud = new Hud();
const minimap = new Minimap($('minimap'));

const SCREENS = ['landing', 'menu', 'intro', 'alert', 'levels', 'boat', 'deck', 'dive', 'clip', 'end'];
let screen = 'landing';

const game = new Game({
  scene, camera, sun, ambient, sea, moveStick, lookStick, panStick, boatLook, tilt, audio, minimap,
  hooks: {
    onToast: (t) => hud.toastMessage(t),
    onMode: (mode) => {
      // The painted home screen is the pre-dive one only. Coming up out of a
      // dive lands on the 3D deck, which is where repairs are made.
      if (screen === 'boat' || screen === 'deck' || screen === 'dive') {
        showScreen(mode === 'dive' ? 'dive' : 'deck');
      }
    },
    onEnd: (outcome, reason, state) => showEnd(outcome, reason, state),
  },
});

let progress = loadProgress();
let currentLevel = getLevel(firstUnplayed(progress));

let scoutHintTimer = null;
function flashScoutHint() {
  const el = $('scout-hint');
  el.dataset.on = 'true';
  clearTimeout(scoutHintTimer);
  scoutHintTimer = setTimeout(() => { el.dataset.on = 'false'; }, 3800);
}

function showScreen(next) {
  screen = next;
  for (const id of SCREENS) $(`screen-${id}`).dataset.on = String(id === next);
  $('hud').dataset.on = String(next === 'dive' || next === 'deck');
  // A button left focused would be pressed again by the space bar, which boosts.
  document.activeElement?.blur?.();
  if (next !== 'dive') { moveStick.reset(); lookStick.reset(); }
  if (next !== 'deck') { panStick.reset(); boatLook.reset(); }
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
addEventListener('orientationchange', resize);

/* --------------------------------------------------------------- landing */

// The landing screen owns its own scene, preloading and bar. Its tap opens the
// map so players can see the full mission path, including locked later dives.
startLanding().then(() => {
  audio.unlock();
  showMenu();
});

/* ------------------------------------------------------------------ menu */

function showMenu() {
  progress = loadProgress();
  $('btn-levels').hidden = false;
  const up = getLevel(firstUnplayed(progress));
  $('menu-next').textContent = up.name;
  showScreen('menu');
}

$('btn-levels').addEventListener('click', () => { audio.unlock(); showLevels(); });

$('btn-play').addEventListener('click', () => {
  audio.unlock();
  startLevel(getLevel(firstUnplayed(progress)), true);
});
$('btn-levels-back').addEventListener('click', showMenu);

const JOB_LABEL = { salvage: 'Salvage', beacon: 'Survey', haul: 'Cargo' };
const FOE_PLURAL = { shark: 'sharks', squid: 'squid', jelly: 'jellies' };
const ic = (name) => `<svg class="ic" aria-hidden="true"><use href="#ic-${name}"/></svg>`;
const mmssOf = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

// The stat chips a dive is described by, shared by the picker and the briefing.
// Inline SVG so the rating scales with the card and ships no asset.
function starRow(earned) {
  let out = '';
  for (let i = 0; i < MAX_STARS; i++) {
    out += `<svg class="star" data-on="${i < earned}" style="--n:${i}" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.6l2.9 5.9 6.5.95-4.7 4.6 1.1 6.45L12 17.45 6.2 20.5l1.1-6.45-4.7-4.6 6.5-.95z"/></svg>`;
  }
  return `<span class="stars" role="img" aria-label="${earned} of ${MAX_STARS} stars">${out}</span>`;
}

function levelChips(l) {
  const foes = l.enemies
    .map((e) => `<span class="foe">${ic('foe')}${e.count} ${e.count > 1 ? FOE_PLURAL[e.type] : e.type}</span>`)
    .join('');
  return `<span class="stat" title="Time before the storm">${ic('clock')}${mmssOf(l.storm)}</span>
          <span class="stat" title="Depth">${ic('depth')}${Math.abs(l.world.seabedY)} m</span>${foes}`;
}

/* ------------------------------------------------------- level briefing */

// Shown when the player commits to the dive: what this dive is, what it asks
// for, and the skill it sets out to teach. It counts itself in unless the player
// presses first. The storm clock is held while it is up.
const BRIEF_SECONDS = 5;

function showBrief(level) {
  return new Promise((resolve) => {
    const n = LEVELS.indexOf(level) + 1;
    $('lb-eyebrow').textContent = `Dive ${n} of ${LEVELS.length} \u00b7 ${getBiome(level.biome).name}`;
    $('lb-name').textContent = level.name;
    const job = $('lb-job');
    job.textContent = JOB_LABEL[level.objective];
    job.dataset.job = level.objective;
    $('lb-brief').textContent = level.brief;
    const t = level.training;
    $('lb-trains').style.display = t ? '' : 'none';
    if (t) { $('lb-skill').textContent = t.skill; $('lb-tbrief').textContent = t.brief; }
    $('lb-stats').innerHTML = levelChips(level);

    const modal = $('modal-brief');
    const go = $('lb-go');
    const wasPaused = game.paused;
    modal.dataset.on = 'true';
    game.paused = true;

    // The button fills as the count runs out. Pressing it goes straight in.
    const started = performance.now();
    let raf = 0;
    const finish = () => {
      cancelAnimationFrame(raf);
      go.removeEventListener('click', finish);
      modal.dataset.on = 'false';
      game.paused = wasPaused;
      resolve();
    };
    const tick = (now) => {
      const f = (now - started) / (BRIEF_SECONDS * 1000);
      go.style.setProperty('--fill', Math.max(0, Math.min(1, f)));
      if (f >= 1) finish(); else raf = requestAnimationFrame(tick);
    };
    go.addEventListener('click', finish);
    raf = requestAnimationFrame(tick);
  });
}

function showLevels() {
  progress = loadProgress();
  const list = $('levels-list');
  list.innerHTML = BIOMES.map((b) => {
    const inBiome = LEVELS.filter((l) => l.biome === b.id);
    const done = inBiome.filter((l) => isCleared(l.id, progress)).length;
    const rows = inBiome.map((l) => {
      const unlocked = isUnlocked(l.id, progress);
      const cleared = isCleared(l.id, progress);
      const best = progress.best[l.id] ?? 0;
      const stars = progress.stars?.[l.id] ?? 0;
      const n = LEVELS.indexOf(l);
      if (!unlocked) {
        return `<button class="lvl" data-id="${l.id}" data-locked="true" aria-disabled="true">
          <span class="node">${ic('lock')}</span>
          <span><span class="name">${l.name}</span>
          <span class="brief">Finish ${LEVELS[n - 1]?.name ?? 'the dive before'} to open this.</span></span>
        </button>`;
      }
      return `<button class="lvl" data-id="${l.id}" data-cleared="${cleared}" data-job="${l.objective}">
        <span class="node">${cleared ? ic('check') : n + 1}</span>
        <span>
          <span class="head">
            <span class="name">${l.name}</span>
          </span>
          <span class="rating"><span class="job" data-job="${l.objective}">${JOB_LABEL[l.objective]}</span>${starRow(stars)}${best ? `<span class="score">Best ${best.toLocaleString()}</span>` : ''}</span>
          <span class="brief">${l.brief}</span>
          <span class="stats">${levelChips(l)}</span>
        </span>
        <span class="go">${ic('play')}</span>
      </button>`;
    }).join('');
    return `<div class="biome">
      <div class="biome-head"><h3>${b.name}</h3><span class="count">${done}/${inBiome.length}</span></div>
      <p class="blurb">${b.blurb}</p>${rows}</div>`;
  }).join('');

  for (const el of list.querySelectorAll('.lvl')) {
    el.addEventListener('click', () => {
      if (el.dataset.locked === 'true') { refuse(el); return; }
      audio.unlock();
      startLevel(getLevel(el.dataset.id));
    });
  }
  showScreen('levels');
  // Open on the dive that is waiting, not on the ones already done.
  list.querySelector(`[data-id="${firstUnplayed(progress)}"]`)?.scrollIntoView({ block: 'center' });
}

// Applying a level rewrites the shared CONFIG, so the minimap grid and the
// scene both have to be rebuilt around the new dimensions before the run.
//
// The intro film plays only on START from the front screen. Retrying or picking
// a dive goes straight to the briefing — a ten-second clip in front of every
// retry would wear out fast.
//
// Both the film and the briefing wait on the player, so a second tap partway
// through would leave one run half-started and begin another on top of it.
let starting = false;
async function startLevel(level, withIntro = false) {
  if (starting) return;
  starting = true;
  try {
    currentLevel = level;
    applyLevel(level);
    game.setEnvironment(buildEnvironment(scene));
    minimap.rebuild();
    if (withIntro) await playIntro();
    await showAlert();
    beginRun();
  } finally {
    starting = false;
  }
}

/* ----------------------------------------------------------- intro video */

function playIntro() {
  return new Promise((resolve) => {
    const v = $('intro-video');
    const skip = $('btn-intro-skip');
    // The portrait film keeps its original framing on phones.  The companion
    // 16:9 render preserves that focal frame with an extended background, so a
    // desktop player does not have to crop most of the scene to fill a monitor.
    const introFile = matchMedia('(min-width: 768px)').matches
      ? 'IntroVideoDesktop.mp4'
      : 'IntroVideo.mp4';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      v.pause();
      v.removeEventListener('ended', finish);
      v.removeEventListener('error', finish);
      skip.removeEventListener('click', finish);
      resolve();
    };
    v.addEventListener('ended', finish);
    v.addEventListener('error', finish);
    skip.addEventListener('click', finish);

    showScreen('intro');
    // A player can resize a browser between runs, so compare the requested
    // source rather than setting it only on the first intro.
    const src = video(introFile);
    if (v.getAttribute('src') !== src) {
      v.setAttribute('src', src);
      v.load();
    }
    try { v.currentTime = 0; } catch { /* not seekable yet */ }
    // Sound is allowed here because this runs inside the START click. If the
    // browser refuses anyway, drop to muted, and if that fails too, move on
    // rather than stranding the player on a black screen.
    v.muted = false;
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(finish);
    });
  });
}

/* ------------------------------------------------------------ briefing */

function showAlert() {
  return new Promise((resolve) => {
    const minutes = Math.round(currentLevel.storm / 60);
    $('al-body').textContent = `The storm hits in ${minutes} minutes. ${{
      salvage: 'Find the missing parts, repair your boat and get out.',
      beacon: 'Plant every beacon and get out.',
      haul: 'Bring up every crate and get out.',
    }[currentLevel.objective]}`;
    showScreen('alert');
    const ok = $('btn-alert-ok');
    const go = () => { ok.removeEventListener('click', go); audio.unlock(); resolve(); };
    ok.addEventListener('click', go);
  });
}


/* -------------------------------------------------------- how to play */

// Reachable from the ? on both harbour screens. The briefing sits behind it and
// the storm clock has not started there, so nothing is paused; opening it from
// the home screen does pause, because the clock is running by then.
const helpModal = $('modal-help');
function openHelp() {
  helpModal.dataset.on = 'true';
  if (screen === 'boat' || screen === 'deck') game.paused = true;
}
function closeHelp() {
  helpModal.dataset.on = 'false';
  if (screen === 'boat' || screen === 'deck') game.paused = false;
}
$('btn-boat-help').addEventListener('click', openHelp);

/* ----------------------------------------------------------- parts list */

// The harbour and the dive each have a button that opens the same list.
function bindParts(buttonId, listId) {
  const button = $(buttonId), list = $(listId);
  button.addEventListener('click', () => {
    const on = list.dataset.on !== 'true';
    list.dataset.on = String(on);
    button.setAttribute('aria-expanded', String(on));
  });
  list.addEventListener('click', () => button.click());
}
bindParts('btn-boat-list', 'boat-parts');
bindParts('btn-checklist', 'uw-parts');
$('al-help').addEventListener('click', openHelp);
$('btn-help-close').addEventListener('click', closeHelp);
// Tapping the scene around the scroll closes it too.
helpModal.querySelector('.scrim').addEventListener('click', closeHelp);

/* ------------------------------------------------------------------- run */

function beginRun() {
  game.startRun();
  showScreen('boat');
}

bindHold($('btn-boost'), (on) => { game.boostHeld = on; });
bindKeyboard(moveStick, lookStick, (on) => { game.boostHeld = on; });

// The deck's Dive goes straight in — it is used repeatedly through a run, and
// the briefing would be in the way. The home screen's Dive is the once-a-run
// commitment, so that is the one that carries it.
let briefing = false;
$('btn-dive').addEventListener('click', async () => {
  if (briefing) return;
  briefing = true;
  audio.unlock();
  try { await showBrief(currentLevel); } finally { briefing = false; }
  game.setMode('dive');
});
$('btn-deck-dive').addEventListener('click', () => { audio.unlock(); game.setMode('dive'); });

$('btn-recentre').addEventListener('click', () => game.recentre());
$('btn-scout').addEventListener('click', () => {
  const el = $('screen-deck');
  const on = el.dataset.scout !== 'on';
  el.dataset.scout = on ? 'on' : 'off';
  $('btn-scout').setAttribute('aria-pressed', String(on));
  $('btn-scout').querySelector('span').textContent = on ? 'Stop looking' : 'Look around';
  if (on) flashScoutHint();
  else { panStick.reset(); game.recentre(); }
});

// Repair is a hold, not a tap: the seconds it costs have to be felt while the
// storm clock is visibly running.
const repairBtn = $('btn-deck-repair');
const repairOn = (e) => {
  e.preventDefault();
  audio.unlock();
  if (!game.boatAction.enabled) {
    refuse(repairBtn);
    hud.toastMessage({
      salvage: 'Nothing to fit yet. Dive and find a part.',
      beacon: 'You already have all the beacons you can carry.',
      haul: 'No crate on deck yet. Dive and bring one up.',
    }[game.objective]);
    return;
  }
  game.setRepairing(true);
};
const repairOff = (e) => { e.preventDefault(); game.setRepairing(false); };
repairBtn.addEventListener('pointerdown', repairOn);
repairBtn.addEventListener('pointerup', repairOff);
repairBtn.addEventListener('pointercancel', repairOff);
repairBtn.addEventListener('pointerleave', repairOff);

/* -------------------------------------------------------------- settings */

// One sheet everywhere. During a run it pauses the storm and offers a way out.
const PREFS = 'depth-rush:settings';
const prefs = { sfx: true, music: true, buzz: true };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS))); } catch { /* first visit, or storage is off */ }

const modal = $('modal-settings');
const leave = $('btn-leave');
const inRun = () => screen === 'deck' || screen === 'dive';
let sheetOpener = null;
function openSettings() {
  sheetOpener = document.activeElement;
  leave.hidden = !inRun();
  leave.dataset.sure = 'false';
  leave.textContent = 'Leave this dive';
  $('sheet-title').textContent = inRun() ? 'Paused' : 'Settings';
  $('btn-resume').querySelector('span').textContent = inRun() ? 'Keep going' : 'Done';
  modal.dataset.on = 'true';
  game.paused = true;
  $('btn-resume').focus({ focusVisible: false });
}
function closeSettings() {
  modal.dataset.on = 'false';
  game.paused = false;
  sheetOpener?.blur?.();
}
for (const id of ['btn-boat-settings', 'btn-menu-settings', 'btn-alert-settings', 'btn-settings']) {
  $(id).addEventListener('click', openSettings);
}
$('btn-resume').addEventListener('click', closeSettings);
modal.querySelector('.scrim').addEventListener('click', closeSettings);

const bindSwitch = (id, key, apply) => {
  const el = $(id);
  const paint = () => { el.setAttribute('aria-checked', String(prefs[key])); apply(prefs[key]); };
  el.addEventListener('click', () => {
    prefs[key] = !prefs[key];
    paint();
    try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* storage is off */ }
  });
  paint();
};
bindSwitch('tg-music', 'music', (on) => audio.setMusic(on));
bindSwitch('tg-sfx', 'sfx', (on) => audio.setSfx(on));
bindSwitch('tg-buzz', 'buzz', (on) => setBuzz(on));
$('tg-buzz').hidden = !canBuzz;
initFeel(audio);

// Leaving ends the run and there is no undo, so it takes a second press.
leave.addEventListener('click', () => {
  if (leave.dataset.sure !== 'true') {
    leave.dataset.sure = 'true';
    leave.textContent = 'Lose this dive and leave?';
    return;
  }
  closeSettings();
  if (game.state && !game.state.outcome) game._end('loss', 'You surfaced and left the wreck.');
});

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.repeat) return;
  if (helpModal.dataset.on === 'true') closeHelp();
  else if (modal.dataset.on === 'true') closeSettings();
  else if (inRun()) openSettings();
});

// The eye stick only exists to aim movement in free 3D. On the plane the move
// stick already points where you are going, so it comes off the screen.
if (CONFIG.play.planar) $('look-stick').style.display = 'none';

/* ------------------------------------------------------------------- end */

// Each ending has its own film and its own artwork. A cause with no clip —
// winning, or quitting from the deck — goes straight to the scroll.
const GAME_OVER = {
  shark:  { clip: 'GameOverDueToSharkAttack.mp4',     icon: 'SHARK GO',       title: 'Game over' },
  oxygen: { clip: 'GameOverDueToOxygenDepletion.mp4', icon: '02 GO ICON',     title: 'Game over' },
  storm:  { clip: 'GameOverDueToStorm.mp4',           icon: 'STORM GO ICON',  title: 'Game over' },
  quit:   { clip: null,                               icon: 'STORM GO ICON',  title: 'Game over' },
  win:    { clip: null,                               icon: null,             title: 'You made it' },
};

// Fades up, plays, fades out. A tap cuts it short — ten seconds in front of
// every retry would wear thin, and the scroll behind it is the real payload.
function playClip(file) {
  return new Promise((resolve) => {
    const scr = $('screen-clip');
    const v = $('clip-video');
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      v.removeEventListener('ended', finish);
      v.removeEventListener('error', finish);
      scr.removeEventListener('pointerdown', finish);
      scr.dataset.fade = 'out';
      setTimeout(() => { v.pause(); resolve(); }, 460);
    };
    v.addEventListener('ended', finish);
    v.addEventListener('error', finish);
    scr.addEventListener('pointerdown', finish);

    scr.dataset.fade = 'out';
    showScreen('clip');
    v.setAttribute('src', video(file));
    try { v.currentTime = 0; } catch { /* not seekable yet */ }
    requestAnimationFrame(() => { scr.dataset.fade = 'in'; });
    v.muted = false;
    v.play().catch(() => { v.muted = true; v.play().catch(finish); });
  });
}

const mmss = (secs) => `${String(Math.floor(secs / 60)).padStart(2, '0')}:`
  + String(Math.floor(secs % 60)).padStart(2, '0');

async function showEnd(outcome, reason, s) {
  const spec = GAME_OVER[s.cause] ?? GAME_OVER.quit;
  const stars = ratingFor(outcome, s, CONFIG.run.stormSeconds);
  progress = saveResult(currentLevel.id, outcome, s.score, stars);
  const nextLevel = LEVELS[LEVELS.indexOf(currentLevel) + 1];
  const canAdvance = outcome === 'win' && nextLevel && isUnlocked(nextLevel.id, progress);
  $('btn-end-next').hidden = !canAdvance;
  $('btn-end-next').dataset.next = canAdvance ? nextLevel.id : '';

  const el = $('screen-end');
  el.dataset.outcome = outcome;
  $('end-title').textContent = outcome === 'win' ? GAME_OVER.win.title : spec.title;
  $('end-reason').textContent = reason;
  // Only a win earns a rating, so the loss screens stay as designed.
  const starBox = $('end-stars');
  starBox.hidden = outcome !== 'win';
  if (outcome === 'win') starBox.innerHTML = starRow(stars);

  const icon = $('end-icon');
  const art = outcome === 'win' ? null : spec.icon;
  icon.style.display = art ? '' : 'none';
  if (art) icon.src = resolve(art, 4);

  // What the design reports: how deep, how much recovered, how long survived.
  $('end-depth').textContent = `${Math.round(s.maxDepth)} m`;
  $('end-parts').textContent = `${game.objective === 'salvage' ? s.found.size : game.goalDone}`
    + `/${game.partsTotal}`;
  $('end-goal').textContent = { salvage: 'Parts', beacon: 'Beacons', haul: 'Crates' }[game.objective];
  $('end-time').textContent = mmss(CONFIG.run.stormSeconds - Math.max(0, s.timeLeft));

  if (spec.clip) await playClip(spec.clip);
  showScreen('end');
  if (outcome === 'win') for (let i = 0; i < stars; i++) setTimeout(() => { audio.star(i); buzz(12); }, 260 + i * 220);
}

$('btn-again').addEventListener('click', () => startLevel(currentLevel));
$('btn-end-next').addEventListener('click', () => {
  const next = $('btn-end-next').dataset.next;
  if (next) startLevel(getLevel(next));
});
$('btn-end-levels').addEventListener('click', showLevels);

/* ------------------------------------------------------------------ loop */

let last = performance.now();
// A phone that cannot keep up gets a slightly softer picture instead of a stutter.
let pace = 16, settled = 0;
function keepUp(ms) {
  if (ms > 250) return;
  pace += (ms - pace) * 0.04;
  settled += 1;
  const now = renderer.getPixelRatio();
  if (settled < 90 || pace < 25 || now <= 0.8) return;
  renderer.setPixelRatio(Math.max(0.8, now * 0.78));
  resize();
  settled = 0;
  pace = 16;
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  if (screen === 'dive' || screen === 'deck') keepUp(now - last);
  last = now;

  if (screen === 'boat' || screen === 'deck' || screen === 'dive') {
    game.update(dt);
    if (game.state) { hud.update(game); minimap.draw(game); }
  }
  if (screen === 'end') game.updateOutro(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// Seed the default level so the first frames have a world to draw before the
// player has picked anything.
applyLevel(currentLevel);
game.setEnvironment(buildEnvironment(scene));
minimap.rebuild();

resize();
showScreen('landing');
requestAnimationFrame(frame);

// Playtest hook: drive the sim by hand, jump screens, inspect state.
globalThis.DepthRush = {
  game, audio, minimap, hud, moveStick, lookStick, panStick, boatLook, tilt,
  screen: () => screen,
  levels: LEVELS,
  levelDef: () => currentLevel,   // `level` is the generated world; this is its definition
  startLevel: (id) => startLevel(getLevel(id)),
  showLevels, showMenu,
  go: showScreen,
  begin: beginRun,
  step: (dt = 1 / 60, n = 1) => { for (let i = 0; i < n; i++) game.update(dt); return globalThis.DepthRush.state; },
  moveTo: (x, y, z = 0) => { game.diver.position.set(x, y, z); game.state.velocity.set(0, 0, 0); },
  stick: (x, y, mag = 1) => moveStick.setVector(x, y, mag),
  lookAt: (yaw, pitch) => { game.state.yaw = yaw; game.state.pitch = pitch; },
  boost: (on) => { game.boostHeld = on; },
  get level() { return game.state.level; },
  get state() {
    const s = game.state;
    return {
      mode: game.mode, screen, seed: s.seed,
      timeLeft: s.timeLeft, oxygen: s.oxygen,
      x: game.diver.position.x, y: game.diver.position.y, z: game.diver.position.z,
      yaw: s.yaw, pitch: s.pitch, breathing: s.breathing, depthT: s.depthT,
      carrying: [...s.carrying], installed: [...s.installed],
      closeCalls: s.closeCalls, dives: s.dives,
      drilling: !!s.drillRock, drillProgress: s.drillProgress,
      repairProgress: s.repairProgress,
      outcome: s.outcome, reason: s.reason, score: s.score,
      finStacks: s.finStacks, lightStacks: s.lightStacks,
      sonar: s.sonar,
    };
  },
};
