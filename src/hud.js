// DOM bindings for the HUD. Nothing here decides anything — it only renders
// whatever the sim already computed.
//
// Two surfaces share this: the painted home screen (Dive / Repair and its
// checklist pill) and the underwater HUD (clock, boat progress, checklist pill,
// oxygen badge). Which one is on screen is the caller's business.
import { CONFIG } from './config.js';
import { asset } from './assets.js';
import { buzz, flyTo } from './feel.js';

const SVG_NS = document.querySelector('svg').namespaceURI;
// The painted set has no hull plate, and its rudder and radio are an anchor and
// a compass, so those three are drawn here to look like what they are called.
const PICTURE = { propeller: 'object 2', fuel: 'object3' };
const draw = (body) => `<svg class="plate" xmlns="${SVG_NS}" viewBox="0 0 24 24" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
const DRAWN = {
  hull: draw('<rect x="2.5" y="5" width="19" height="14" rx="2" fill="#d9a63a" stroke="#7d5512"/><g fill="#fff3d0" stroke="#7d5512" stroke-width=".7"><circle cx="5.8" cy="8.3" r="1.2"/><circle cx="18.2" cy="8.3" r="1.2"/><circle cx="5.8" cy="15.7" r="1.2"/><circle cx="18.2" cy="15.7" r="1.2"/></g>'),
  rudder: draw('<path d="M9.500 6.500h7.200c1.500 0 2.600 1.300 2.400 2.800l-1.300 9.200c-.2 1.500-1.400 2.500-2.900 2.500H9.500z" fill="#c8452e" stroke="#6d1f12"/><path d="M12.500 10h4M12.300 13.500h3.700" fill="none" stroke="#ffd2c4"/><rect x="6.500" y="2.500" width="3" height="19" rx="1.500" fill="#c9d3da" stroke="#46545f"/><path d="M8 4.200h10.500" fill="none" stroke="#46545f" stroke-width="2.600"/>'),
  radio: draw('<path d="M17.500 8V2" fill="none" stroke="#39444d" stroke-width="1.800"/><rect x="2.500" y="7.500" width="19" height="12.500" rx="2.400" fill="#e8b23a" stroke="#74500d"/><circle cx="8" cy="13.750" r="3.600" fill="#39444d" stroke="#74500d"/><path d="M6.300 12.600h3.400M6.300 14.900h3.400" fill="none" stroke="#e8b23a"/><rect x="13.500" y="10.300" width="5.700" height="3" rx=".6" fill="#bff3e0" stroke="#74500d"/><circle cx="14.700" cy="16.700" r="1" fill="#fff" stroke="#74500d"/><circle cx="18" cy="16.700" r="1" fill="#fff" stroke="#74500d"/>'),
};
const partPicture = (id) => DRAWN[id] ?? `<img src="${asset(PICTURE[id], 4)}" alt="">`;

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.timerWrap = $('hud-timer');
    this.timer = $('timer-value');
    this.goalName = $('goal-name');
    this.goalCount = $('goal-count');
    this.pips = $('goal-pips');
    this.boost = $('btn-boost');
    this.vignette = $('danger-vignette');
    this.hint = $('dive-hint');
    this.toast = $('toast');
    // Repair lives on the 3D deck you surface onto, not on the painted home
    // screen — that one is pre-dive, when there is nothing to fit yet.
    this.btnRepair = $('btn-deck-repair');
    this.repairLabel = document.querySelector('#btn-deck-repair span');
    this.boatStatus = $('boat-status');

    this.partLists = [$('boat-parts'), $('uw-parts')];
    this.partButtons = [...document.querySelectorAll('[data-parts]')];
    this.badge = $('parts-badge');
    this._seen = null;       // what was aboard last frame, to notice a pickup

    this.o2 = $('o2-badge');

    this._toastTimer = null;
  }

  toastMessage(text) {
    this.toast.textContent = text;
    this.toast.dataset.on = 'true';
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { this.toast.dataset.on = 'false'; }, 1600);
  }

  update(game) {
    const s = game.state;
    if (!s) return;

    const t = Math.max(0, s.timeLeft);
    // Zero-padded to match the artwork's 08:00.
    this.timer.textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:`
      + String(Math.floor(t % 60)).padStart(2, '0');
    this.timerWrap.dataset.late = t <= CONFIG.run.criticalSeconds ? 'critical'
      : t <= CONFIG.run.lateGameSeconds ? 'true' : 'false';

    const obj = game.objective;
    const total = game.partsTotal;
    const done = game.goalDone;
    this._paintGoal(game, s, obj, total, done);

    if (game.mode === 'dive') {
      const was = this.boost.dataset.state;
      const now = s.boosting ? 'active' : s.boostReady ? 'ready' : 'cooling';
      if (was !== now) {
        this.boost.dataset.state = now;
        this.boost.dataset.pop = String(was === 'cooling' && now === 'ready');
        if (was === 'cooling' && now === 'ready') game.audio.ready();
      }
      this.boost.style.setProperty('--charge', (s.boostCharge / CONFIG.boost.maxHold).toFixed(3));
      this.vignette.dataset.on = s.sharkThreat ? 'true' : 'false';
      this._paintOxygen(game, s);

      let hint = '';
      if (s.drillRock) {
        hint = `${s.holdKind === 'anchor' ? 'Planting' : 'Drilling'} ${Math.round(s.drillProgress * 100)}%`;
      } else if (s.breathing) hint = 'Filling your tank';
      else if (s.sonar && s.sonar.mode === 'part' && s.sonar.dist < 5) {
        hint = { salvage: 'A part is close', beacon: 'Anchor close', haul: 'Crate close' }[game.objective];
      }
      this.hint.textContent = hint;
      this.hint.dataset.on = hint ? 'true' : 'false';
    } else {
      this.vignette.dataset.on = 'false';
      this.hint.dataset.on = 'false';
      this.o2.dataset.on = 'false';

      const action = game.boatAction;
      this.btnRepair.style.setProperty('--fill', s.repairProgress);
      // Marked rather than disabled, so a press can still say why it won't work.
      this.btnRepair.setAttribute('aria-disabled', String(!action.enabled));
      if (this.repairLabel.textContent !== action.label) this.repairLabel.textContent = action.label;

      const carried = s.carrying.length;
      if (obj === 'beacon') {
        const left = total - s.planted;
        this.boatStatus.innerHTML = done >= total
          ? 'Survey complete.'
          : carried
            ? `Carrying <b>${carried}</b> beacon${carried === 1 ? '' : 's'}, ${left} anchor${left === 1 ? '' : 's'} left`
            : `Hold Load to take beacons aboard, ${left} anchor${left === 1 ? '' : 's'} left`;
      } else if (obj === 'haul') {
        this.boatStatus.innerHTML = done >= total
          ? 'All cargo delivered.'
          : carried
            ? 'Crate on deck. Hold Unload to secure it'
            : `Dive for the next crate, <b>${total - done}</b> left`;
      } else {
        this.boatStatus.innerHTML = carried
          ? `Carrying <b>${carried}</b> part${carried === 1 ? '' : 's'}. Hold Repair to fit ${carried === 1 ? 'it' : 'them'}`
          : done >= total ? 'The boat is whole.'
          : 'Nothing aboard. Dive for the next part.';
      }
    }
  }

  // The top panel and the parts list. Both only touch the page when something
  // changed, because this runs every frame.
  _paintGoal(game, s, obj, total, done) {
    const carried = s.carrying.length;
    const key = [game.state.seed, obj, total, done, s.carrying, s.installed].join('|');
    if (key === this._goalKey) return;
    this._goalKey = key;

    this.goalName.textContent = { salvage: 'Boat parts', beacon: 'Beacons', haul: 'Crates' }[obj];
    this.goalCount.textContent = `${done}/${total}`;
    this.pips.innerHTML = Array.from({ length: total }, (_, i) =>
      `<i data-s="${i < done ? 'done' : i < done + carried ? 'carried' : ''}"></i>`).join('');

    const salvage = obj === 'salvage';
    for (const b of this.partButtons) b.hidden = !salvage;
    this.badge.hidden = carried === 0;
    this.badge.textContent = carried;
    if (!salvage) { this._seen = null; for (const l of this.partLists) l.dataset.on = 'false'; return; }

    const items = game.checklist;
    const say = { unknown: 'Missing', carried: 'Found', installed: 'Fitted' };
    const rows = items.map((p) => `<p data-s="${p.state}">${partPicture(p.id)}${p.label}<span>${say[p.state]}</span></p>`).join('');
    for (const l of this.partLists) l.innerHTML = rows;

    const aboard = new Set([...s.carrying, ...s.installed]);
    if (this._seen?.seed === s.seed) {
      for (const id of aboard) if (!this._seen.ids.has(id)) this._fly(id, s);
    }
    this._seen = { seed: s.seed, ids: aboard };
  }

  _fly(id, s) {
    const p = s.screen && !s.screen.behind ? s.screen : { x: 0.5, y: 0.5 };
    buzz([14, 30, 22]);
    const src = DRAWN[id] ? `data:image/svg+xml,${encodeURIComponent(DRAWN[id])}` : asset(PICTURE[id], 4);
    flyTo(src, { x: p.x * innerWidth, y: p.y * innerHeight }, $('btn-checklist'));
  }

  // The gauge lies along the diver's back: centred on the body, leaning with it.
  // Measured from the middle, because on wide screens the HUD is a centred column.
  _paintOxygen(game, s) {
    const p = s.screen;
    if (!p || p.behind) { this.o2.dataset.on = 'false'; return; }
    this.o2.dataset.on = 'true';
    const G = CONFIG.gauge, px = p.unit * innerHeight;
    const w = Math.max(G.minPx, Math.min(G.maxPx, px * G.length));
    this.o2.style.width = `${w}px`;
    this.o2.style.transform = `translate(${(p.x - 0.5) * innerWidth}px, ${p.y * innerHeight}px) rotate(${p.lean}rad) translate(-50%, ${-G.above * px}px) translateY(-50%)`;
    const pct = Math.max(0, Math.min(1, s.oxygen / CONFIG.oxygen.max));
    this.o2.style.setProperty('--air', pct.toFixed(3));
    const level = pct < CONFIG.oxygen.redBelow ? 'low' : pct < CONFIG.oxygen.amberBelow ? 'mid' : 'ok';
    if (this.o2.dataset.level !== level) this.o2.dataset.level = level;
  }
}
