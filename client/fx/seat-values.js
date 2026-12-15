// @ts-check
/**
 * WP-08 (round 4) item 105, lane P: every seat's number at the showdown, on that seat's own section, big and facing
 * every viewer (an HTML tag pinned over the seat's deboss panel, re-placed when the camera moves). The number is
 * also engraved into the seat's mat (the director's deboss; client/materials pins it until the next draw).
 *
 *   show(seat, value)   the tag pops in with the number and the seat's name
 *   win(seats)          the winners' tags turn gold, grow and say WINNER; the others dim
 *   rest()              after the payout: every tag shrinks to a small label (it stays until the next draw)
 *   clear()             the next draw
 *
 * Only revealed values come here (the server's showdown reveals): nothing hidden is ever drawn.
 */
import { formatValue } from '../ui/pure.js';

const CSS = `
.r4-seat, .r4-seat * { pointer-events: none !important; }
.r4-seat { position: fixed; left: 0; top: 0; z-index: 29; pointer-events: none; transform: translate(-50%, -100%); display: flex; flex-direction: column; align-items: center;
  padding: 4px 14px 5px; border-radius: 12px; background: radial-gradient(ellipse at 50% 40%, rgba(40,22,6,.92), rgba(12,6,2,.86)); border: 2px solid rgba(240,205,140,.75);
  box-shadow: 0 4px 14px rgba(0,0,0,.7), 0 0 18px rgba(120,190,255,.35); color: #f7ecd2; text-align: center; white-space: nowrap; font-family: "IM Fell English", Georgia, serif;
  transition: transform 380ms cubic-bezier(.2,1.3,.4,1), opacity 400ms ease, background 400ms ease, border-color 400ms ease, padding 400ms ease; }
.r4-seat.r4-in { animation: r4-pop 520ms cubic-bezier(.2,1.5,.4,1) both; }
@keyframes r4-pop { 0% { transform: translate(-50%, -100%) scale(.2); opacity: 0; } 100% { transform: translate(-50%, -100%) scale(1); opacity: 1; } }
.r4-seat-who { font: 600 13px/1.1 "IM Fell English SC", Georgia, serif; letter-spacing: .06em; color: #e9d3a2; }
.r4-seat-n { font: 700 40px/1 "IM Fell English", Georgia, serif; font-variant-numeric: tabular-nums; color: #fff6dc; text-shadow: 0 2px 2px #000, 0 0 10px rgba(140,200,255,.6); }
.r4-seat-stat { display: none; }
.r4-seat-crown { display: none; font: 700 15px/1 "IM Fell English SC", Georgia, serif; letter-spacing: .18em; color: #2a1600; background: linear-gradient(#ffe9a0, #e0a722); border-radius: 6px; padding: 3px 10px 2px; margin-bottom: 4px; box-shadow: 0 0 12px rgba(255,200,60,.9); }
.r4-seat.r4-win { background: radial-gradient(ellipse at 50% 35%, rgba(120,78,8,.96), rgba(50,28,2,.92)); border: 3px solid #ffd45a; box-shadow: 0 0 0 3px rgba(60,30,0,.7), 0 0 34px 8px rgba(255,190,40,.85); transform: translate(-50%, -100%) scale(1.22); }
.r4-seat.r4-win .r4-seat-crown { display: block; }
.r4-seat.r4-win .r4-seat-n { color: #fff1b0; text-shadow: 0 2px 2px #000, 0 0 16px rgba(255,200,60,.95); }
.r4-seat.r4-lose { opacity: .78; }
.r4-seat.r4-rest { padding: 3px 10px 4px; transform: translate(-50%, -100%) scale(.72); opacity: .9; }
.r4-seat.r4-rest.r4-win { transform: translate(-50%, -100%) scale(.86); opacity: 1; }
@media (max-height: 760px) { .r4-seat-n { font-size: 32px; } .r4-seat-who { font-size: 12px; } }
`;

/**
 * @param {{stage: any, store: any, parent?: HTMLElement}} o
 */
export function createSeatValues(o) {
  const stage = o.stage, ctx = stage.ctx;
  if (!document.querySelector('style[data-r4="seat"]')) {
    const st = document.createElement('style'); st.dataset.r4 = 'seat'; st.textContent = CSS; document.head.append(st);
  }
  /** @type {Map<number, {el: HTMLElement, value: number, x: number, y: number}>} */ const tags = new Map();
  /** @type {number[]} */ let winners = [];
  let resting = false, statLabel = '';
  const nameOf = (/** @type {number} */ s) => o.store.snap?.seats?.[s]?.name ?? `Seat ${s + 1}`;
  /** a seat's tag sits over its deboss panel, lifted a little off the cloth */
  function anchorOf(/** @type {number} */ seat) {
    const r = stage.layout?.()?.seats?.[seat]?.deboss;
    if (!r || !stage.project) return null;
    return stage.project(r.x, r.y, 3);
  }
  function place() {
    for (const [seat, t] of tags) {
      const p = anchorOf(seat); if (!p || !Number.isFinite(p.x)) continue;
      // never under the top ribbon and legend (≈ 90 px), never off the bottom; the tag hangs above its panel
      const h = t.el.offsetHeight || 70;
      const x = Math.round(Math.max(80, Math.min(innerWidth - 80, p.x))), y = Math.round(Math.max(92 + h, Math.min(innerHeight - 8, p.y)));
      if (x === t.x && y === t.y) continue;
      t.x = x; t.y = y; t.el.style.left = `${x}px`; t.el.style.top = `${y}px`;
    }
  }
  const offPlace = ctx?.onPhase?.('scene', place);

  const api = {
    /** the stat these numbers are for (shown small under each number) @param {string} label */
    stat(label) { statLabel = label || ''; },
    /** @param {number} seat @param {number} value */
    show(seat, value) {
      let t = tags.get(seat);
      if (!t) {
        const el = document.createElement('div');
        el.className = 'r4-seat';
        el.dataset.seat = String(seat);
        el.innerHTML = '<div class="r4-seat-crown">Winner</div><div class="r4-seat-who"></div><div class="r4-seat-n"></div><div class="r4-seat-stat"></div>';
        (o.parent ?? document.body).append(el);
        t = { el, value, x: -1, y: -1 };
        tags.set(seat, t);
      }
      t.value = value;
      const el = t.el;
      /** @type {HTMLElement} */ (el.querySelector('.r4-seat-who')).textContent = seat === o.store.seat ? `${nameOf(seat)} (you)` : nameOf(seat);
      /** @type {HTMLElement} */ (el.querySelector('.r4-seat-n')).textContent = formatValue(value);
      /** @type {HTMLElement} */ (el.querySelector('.r4-seat-stat')).textContent = statLabel;
      el.classList.remove('r4-in', 'r4-win', 'r4-lose', 'r4-rest'); void el.offsetWidth; el.classList.add('r4-in');
      place();
    },
    /** @param {number[]} seats */
    win(seats) {
      winners = [...seats];
      for (const [seat, t] of tags) { t.el.classList.remove('r4-in'); t.el.classList.toggle('r4-win', winners.includes(seat)); t.el.classList.toggle('r4-lose', !winners.includes(seat)); }
    },
    /** after the payout: every tag small, still readable, until the next draw */
    rest() { resting = true; for (const t of tags.values()) t.el.classList.add('r4-rest'); },
    clear() { resting = false; winners = []; for (const t of tags.values()) t.el.remove(); tags.clear(); },
    place,
    state: () => ({ resting, winners: [...winners], tags: [...tags].map(([seat, t]) => { const r = t.el.getBoundingClientRect(); return { seat, value: t.value, win: t.el.classList.contains('r4-win'), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }) }),
    dispose() { offPlace?.(); api.clear(); },
  };
  return api;
}
