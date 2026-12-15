// @ts-check
/**
 * WP-03 fix wave (lane P, checker I-10 / row 10): what the coloured rims mean.
 *
 * A player's move tints the rim of their section (materials/mat.js: green check or call, orange raise
 * or all in, bleeding to green, red fold). The first few times a player sees one, a single line under
 * the top banner says so, with the three colours, then fades. Counted per browser.
 */
import C from '../config/r2p.js';
import A5 from '../config/a5.js';

const KEY = 'sp.r2p.washLegend';

/** @param {{bus: {on: Function}, parent?: HTMLElement}} o */
export function startWashLegend(o) {
  const L = C.washRim;
  const el = document.createElement('div');
  el.className = 'r2p-wash-legend';
  el.setAttribute('role', 'note');
  Object.assign(el.style, {
    position: 'fixed', left: '50%', top: '58px', transform: 'translateX(-50%)', zIndex: '34', pointerEvents: 'none',
    font: '600 14px/1.3 "IM Fell English", serif', color: '#f6e4c0', background: 'rgba(20, 12, 6, 0.72)',
    padding: '5px 12px', borderRadius: '6px', boxShadow: '0 1px 6px rgba(0,0,0,0.5)', whiteSpace: 'nowrap',
    opacity: '0', transition: 'opacity 350ms ease',
  });
  const dot = (/** @type {string} */ c) => `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${c};box-shadow:0 0 6px ${c};margin:0 4px 0 10px;vertical-align:-1px"></span>`;
  el.innerHTML = `A section's glowing rim shows that player's last move:${dot(A5.wash.green)}check or call${dot(A5.wash.orange)}raise${dot(A5.wash.red)}fold`;
  (o.parent ?? document.body).append(el);
  let seen = 0;
  try { seen = +(localStorage.getItem(KEY) || 0) || 0; } catch { /* storage blocked */ }
  let timer = 0, shownThisHand = false, shows = 0;
  const off = [
    o.bus.on('mat:wash', () => {
      if (seen >= L.legendTimes || shownThisHand) return;
      shownThisHand = true; seen++; shows++;
      try { localStorage.setItem(KEY, String(seen)); } catch { /* storage blocked */ }
      el.style.opacity = '1';
      clearTimeout(timer);
      timer = /** @type {any} */ (setTimeout(() => { el.style.opacity = '0'; }, L.legendMs));
    }),
    o.bus.on('game:handStart', () => { shownThisHand = false; }),
  ];
  return {
    el,
    state: () => ({ seen, shows, on: el.style.opacity === '1' }),
    /** tests: forget that it was seen */
    reset() { seen = 0; shownThisHand = false; try { localStorage.removeItem(KEY); } catch { /* */ } },
    dispose() { clearTimeout(timer); for (const f of off) f?.(); el.remove(); },
  };
}
