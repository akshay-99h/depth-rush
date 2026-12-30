// What a press feels like: a puff of bubbles, a soft click and, on phones that
// allow it, a short buzz. One listener covers every button in the game, so no
// screen has to remember to ask for it.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let buzzOn = true;
export const canBuzz = matchMedia('(pointer: coarse)').matches && typeof navigator.vibrate === 'function';
export const setBuzz = (on) => { buzzOn = on; };
export function buzz(pattern) { if (buzzOn && canBuzz) navigator.vibrate(pattern); }

function bubbles(x, y) {
  if (calm.matches) return;
  for (let i = 0; i < 6; i++) {
    const b = document.createElement('i');
    const size = 6 + Math.random() * 11;
    b.className = 'bub';
    b.style.cssText = `left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px`;
    document.body.append(b);
    const dx = (Math.random() - 0.5) * 84;
    b.animate(
      [{ transform: 'scale(.3)', opacity: 1 }, { transform: `translate(${dx}px, ${-46 - Math.random() * 52}px) scale(1)`, opacity: 0 }],
      { duration: 420 + Math.random() * 320, easing: 'cubic-bezier(.2,.7,.4,1)' },
    ).onfinish = () => b.remove();
  }
}

/** Shake a control that cannot be used yet. */
export function refuse(el) {
  el.classList.remove('nudge');
  void el.offsetWidth;
  el.classList.add('nudge');
  buzz([12, 40, 12]);
}

/** Send a picture from where something was found to the button that lists it. */
export function flyTo(src, from, target) {
  if (calm.matches || !target || !target.offsetParent) return Promise.resolve();
  const img = new Image();
  img.src = src;
  img.className = 'flying';
  img.alt = '';
  const to = target.getBoundingClientRect();
  img.style.cssText = `left:${from.x - 31}px;top:${from.y - 31}px`;
  document.body.append(img);
  const dx = to.left + to.width / 2 - from.x, dy = to.top + to.height / 2 - from.y;
  return img.animate([
    { transform: 'scale(.2)', opacity: 0 },
    { transform: 'translateY(-34px) scale(1.25)', opacity: 1, offset: 0.35 },
    { transform: 'translateY(-34px) scale(1.15)', opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(.35)`, opacity: 1 },
  ], { duration: 950, easing: 'ease-in-out' }).finished.then(() => {
    img.remove();
    target.animate([{ scale: 1 }, { scale: 1.22 }, { scale: 1 }], { duration: 260 });
  });
}

export function initFeel(audio) {
  addEventListener('pointerdown', (e) => {
    const el = e.target.closest?.('button');
    if (!el || el.getAttribute('aria-disabled') === 'true') return;
    audio.press(el.classList.contains('btn'));
    buzz(9);
    if (el.id !== 'btn-boost') bubbles(e.clientX, e.clientY);
  }, true);
}
