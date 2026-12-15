// @ts-check
/**
 * WP-08 (round 4) lane P: what the chalice says, in one place (items 105, 109 and the pile count).
 *
 * One small HTML plaque, pinned on screen just above the chalice's rim (re-placed when the camera moves), with
 * its lines stacked so they can never overlap each other:
 *
 *   stat     the drawn stat's NAME. At the draw it comes in big (`beat`), held `statHoldMs` (≥ 2.5 s), then settles
 *            to a smaller line that stays for the whole hand ("Drawn: Deaths"); at the next hand's start it dims to
 *            "Last stat: Deaths" until the next draw replaces it.
 *   calc     the showdown's "Calculating…" beat; then the verdict ("Highest Deaths: 42 · Ana wins").
 *   pot      item 109: one clean figure: the Knuts total as one number ("1,234") with "Knuts in the pot" beside it
 *            and a small coin-words line under it ("2 Galleons · 8 Sickles · 16 Knuts"); hidden when the pot is 0.
 *   pile     "7 of 10 stats left in the chalice", quiet.
 *
 * Only public things are ever shown here: the stat's name, the pot, the pile's count, and the showdown's revealed
 * numbers. No seat's value goes through this file before the server revealed it.
 */
import { KNUTS } from '../../shared/config.js';

/** Item 109: the pot as one figure. Pure. @param {number} knuts */
export function potFigure(knuts) {
  const k = Math.max(0, Math.floor(Number(knuts) || 0));
  const G = Math.floor(k / KNUTS.G), r = k - G * KNUTS.G, S = Math.floor(r / KNUTS.S), K = r - S * KNUTS.S;
  const w = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => `${n} ${n === 1 ? one : many}`;
  const parts = [G && w(G, 'Galleon', 'Galleons'), S && w(S, 'Sickle', 'Sickles'), K && w(K, 'Knut', 'Knuts')].filter(Boolean);
  return { big: k.toLocaleString('en-US'), unit: k === 1 ? 'Knut in the pot' : 'Knuts in the pot', words: parts.length > 1 ? parts.join(' · ') : '' };
}

/** The pile line. Pure. @param {number|null|undefined} remaining @param {number|null|undefined} total */
export function pileLine(remaining, total) {
  if (!Number.isFinite(remaining)) return '';
  const n = /** @type {number} */ (remaining);
  if (Number.isFinite(total) && /** @type {number} */ (total) > 0) return `${n} of ${total} stats left in the chalice`;
  return `${n} ${n === 1 ? 'stat' : 'stats'} left in the chalice`;
}

const CSS = `
.r4-hud, .r4-hud * { pointer-events: none !important; }
.r4-hud { position: fixed; left: 0; top: 0; z-index: 30; pointer-events: none; display: flex; flex-direction: column; align-items: center; gap: 3px;
  transform: translate(-50%, -50%); text-align: center; padding: 8px 16px 9px; border-radius: 16px; max-width: min(420px, 46vw);
  background: radial-gradient(ellipse at 50% 45%, rgba(14,7,2,.78), rgba(14,7,2,.5) 70%, rgba(14,7,2,0));  color: #f7e7c4; font-family: "IM Fell English", Georgia, serif;
  text-shadow: 0 1px 2px #000, 0 0 8px #000, 0 0 16px rgba(0,0,0,.8); white-space: nowrap; }
.r4-hud > * { transition: opacity 300ms ease; }
.r4-stat { display: flex; flex-direction: column; align-items: center; line-height: 1; }
.r4-stat-cap { font: 600 12px/1.2 "IM Fell English SC", Georgia, serif; letter-spacing: .14em; text-transform: uppercase; color: #e6c98d; }
.r4-stat-name { font: 400 30px/1.05 "Grenze Gotisch", "IM Fell English", serif; color: #ffe9b0; transition: font-size 600ms ease, color 600ms ease;
  text-shadow: 0 2px 2px #000, 0 0 14px rgba(255,170,60,.55), 0 0 2px #000; }
.r4-hud[data-stat="beat"] { max-width: 92vw; }
.r4-hud[data-stat="beat"] .r4-stat-name { font-size: var(--r4-beat-px, 60px); white-space: normal; max-width: 88vw; color: #fff4cf; animation: r4-beat 700ms cubic-bezier(.2,1.4,.4,1) both; }
.r4-hud[data-stat="beat"] .r4-stat-cap { font-size: 14px; }
.r4-hud[data-stat="last"] .r4-stat { opacity: .62; }
.r4-hud[data-stat="last"] .r4-stat-name { font-size: 22px; }
.r4-hud[data-stat="off"] .r4-stat { display: none; }
@keyframes r4-beat { 0% { transform: scale(.35); opacity: 0; filter: blur(6px); } 60% { opacity: 1; filter: blur(0); } 100% { transform: scale(1); opacity: 1; } }
.r4-calc { font: 600 20px/1.15 "IM Fell English SC", Georgia, serif; color: #bfe7ff; letter-spacing: .06em; text-shadow: 0 0 10px #2a8cff, 0 1px 2px #000; }
.r4-calc[hidden], .r4-pot[hidden], .r4-pile[hidden] { display: none; }
.r4-calc.r4-dots::after { content: ''; display: inline-block; width: 1.2em; text-align: left; animation: r4-dots 900ms steps(4) infinite; }
@keyframes r4-dots { 0% { content: ''; } 25% { content: '.'; } 50% { content: '..'; } 75% { content: '...'; } }
.r4-calc { white-space: pre-line; max-width: min(360px, 44vw); }
.r4-calc.r4-verdict { font: 600 21px/1.15 "IM Fell English SC", Georgia, serif; color: #ffe28a; text-shadow: 0 0 12px #c98a00, 0 1px 2px #000; }
.r4-pot { display: flex; flex-direction: column; align-items: center; line-height: 1; margin-top: 2px; }
.r4-pot-row { display: flex; align-items: baseline; gap: 7px; }
.r4-pot-n { font: 700 32px/1 "IM Fell English", Georgia, serif; color: #ffd76a; font-variant-numeric: tabular-nums; text-shadow: 0 2px 2px #000, 0 0 12px rgba(255,190,60,.55); }
.r4-pot-u { font: 600 13px/1 "IM Fell English SC", Georgia, serif; color: #f0d9a4; letter-spacing: .05em; }
.r4-pot-w { font: 400 13px/1.3 "IM Fell English", Georgia, serif; color: #e8d6b0; opacity: .9; margin-top: 2px; }
.r4-pot.r4-kick .r4-pot-n { animation: r4-kick 260ms ease-out; }
@keyframes r4-kick { 0% { transform: scale(1.18); } 100% { transform: scale(1); } }
.r4-pile { font: 400 13px/1.2 "IM Fell English", Georgia, serif; color: #d8c8a6; opacity: .8; }
@media (max-height: 760px) { .r4-pot-n { font-size: 27px; } .r4-stat-name { font-size: 25px; } .r4-calc { font-size: 17px; } .r4-calc.r4-verdict { font-size: 18px; } .r4-pot-w, .r4-pile { font-size: 12px; } }
.r4-hud-empty { display: none; }
/* WP-09 items 129 / 135 / 137 (the owner): the only thing over the chalice is the winning number. The drawn stat is engraved
   on the table (its banner and caption are gone), and the pot figure and pile count no longer show over it */
.r4-hud .r4-stat, .r4-hud .r4-pot, .r4-hud .r4-pile { display: none !important; }
.r4-calc.r4-verdict { font: 700 46px/1 "IM Fell English", Georgia, serif; font-variant-numeric: tabular-nums; }
.r4-hud { transition: opacity 350ms ease; }
.r4-hud.r4-fly { opacity: .42; }
.r4-hud.r4-fly .r4-calc { display: none; }
`;

/**
 * @param {{stage: any, parent?: HTMLElement}} o
 */
export function createChaliceHud(o) {
  const stage = o.stage, ctx = stage.ctx;
  if (!document.querySelector('style[data-r4="hud"]')) {
    const st = document.createElement('style'); st.dataset.r4 = 'hud'; st.textContent = CSS; document.head.append(st);
  }
  const el = document.createElement('div');
  el.className = 'r4-hud'; el.dataset.stat = 'off';
  el.setAttribute('aria-hidden', 'true'); // the live region (ui/dom announce) says it all already
  el.innerHTML = `<div class="r4-stat"><span class="r4-stat-cap">Drawn stat</span><span class="r4-stat-name"></span></div>
<div class="r4-calc" hidden></div>
<div class="r4-pot" hidden><div class="r4-pot-row"><span class="r4-pot-n">0</span><span class="r4-pot-u">Knuts in the pot</span></div><div class="r4-pot-w"></div></div>
<div class="r4-pile" hidden></div>`;
  (o.parent ?? document.body).append(el);
  const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (el.querySelector(s));
  const statCap = $('.r4-stat-cap'), statName = $('.r4-stat-name'), calc = $('.r4-calc'), potEl = $('.r4-pot'), potN = $('.r4-pot-n'), potU = $('.r4-pot-u'), potW = $('.r4-pot-w'), pileEl = $('.r4-pile');
  let statTimer = 0, potKnuts = 0, last = { x: -1, y: -1 };
  /** @type {{stat: string, statMode: string, calc: string, pot: number, pile: string}} */
  const st = { stat: '', statMode: 'off', calc: '', pot: 0, pile: '' };

  /** where the plaque sits: ON the chalice, centred on its stem (the bowl above it stays visible; the far seat's number
   * sits above the bowl and yours in front of the foot, so nothing overlaps) */
  function place() {
    const pot = stage.pot; if (!pot?.anchors?.bowl || !stage.project) return;
    const b = pot.anchors.bowl();
    const g = pot.chalice?.active ? pot.chalice.geometry?.()?.bowl : null;
    const floor = g?.floorZ ?? b.z - 2.5;
    const p = stage.project(b.x, b.y, Math.max(0.5, floor * 0.5));
    if (!p || !Number.isFinite(p.x)) return;
    const h = el.offsetHeight || 100;
    const x = Math.round(p.x), y = Math.round(Math.max(58 + h / 2, Math.min(innerHeight - 70 - h / 2, p.y)));
    if (x === last.x && y === last.y) return;
    last = { x, y };
    el.style.left = `${x}px`; el.style.top = `${y}px`;
  }
  const offPlace = ctx?.onPhase?.('scene', place);
  place();
  queueMicrotask(() => sync());

  /** nothing to say: no plaque at all (no empty backing in the lobby or while picking) */
  const sync = () => { el.classList.toggle('r4-hud-empty', !st.calc); }; // WP-09 137: only the winning number shows
  const api = {
    el,
    /** The draw: the name big for `holdMs`, then small for the hand. @param {string} name @param {number} holdMs */
    beat(name, holdMs) {
      clearTimeout(statTimer);
      st.stat = name; st.statMode = 'beat';
      statName.textContent = name; statCap.textContent = 'The chalice draws';
      // a long name gets a smaller (still big) size so it stays on one or two lines
      const m = Math.min(innerWidth, innerHeight), len = Math.max(6, name.length);
      el.style.setProperty('--r4-beat-px', `${Math.round(Math.max(34, Math.min(0.085 * m, 0.085 * m * 12 / len)))}px`);
      el.dataset.stat = 'off'; void el.offsetWidth; el.dataset.stat = 'beat'; // restart the animation
      api.calc('');
      statTimer = /** @type {any} */ (setTimeout(() => { if (st.statMode === 'beat') api.settle(); }, holdMs));
      sync(); place();
    },
    /** the name stays readable, smaller, for the rest of the hand */
    settle() { clearTimeout(statTimer); if (!st.stat) return; st.statMode = 'hand'; statCap.textContent = 'Drawn stat'; el.dataset.stat = 'hand'; last = { x: -1, y: -1 }; place(); },
    /** the next hand started: the name dims to "Last stat" until the next draw */
    dim() { clearTimeout(statTimer); if (!st.stat) return; st.statMode = 'last'; statCap.textContent = 'Last stat'; el.dataset.stat = 'last'; },
    clearStat() { clearTimeout(statTimer); st.stat = ''; st.statMode = 'off'; el.dataset.stat = 'off'; sync(); },
    /** the showdown line: '' hides it; `dots` animates "…"; `verdict` gilds it @param {string} text @param {{dots?: boolean, verdict?: boolean}} [f] */
    calc(text, f = {}) {
      st.calc = text;
      calc.hidden = !text; calc.textContent = text;
      calc.classList.toggle('r4-dots', !!f.dots); calc.classList.toggle('r4-verdict', !!f.verdict);
      sync();
    },
    /** Item 109: the pot. 0 or less hides it. @param {number} knuts @param {{kick?: boolean}} [f] */
    pot(knuts, f = {}) {
      const k = Math.max(0, Math.floor(Number(knuts) || 0));
      potKnuts = k; st.pot = k;
      if (!k) { potEl.hidden = true; sync(); return; }
      const fig = potFigure(k);
      potEl.hidden = false; potN.textContent = fig.big; potU.textContent = fig.unit; potW.textContent = fig.words; potW.hidden = !fig.words;
      if (f.kick) { potEl.classList.remove('r4-kick'); void potEl.offsetWidth; potEl.classList.add('r4-kick'); }
      sync();
    },
    get potKnuts() { return potKnuts; },
    /** @param {number|null|undefined} remaining @param {number|null|undefined} total */
    pile(remaining, total) { const t = pileLine(remaining, total); st.pile = t; pileEl.hidden = !t; pileEl.textContent = t; sync(); },
    /** the coins are flying out of the chalice: step back so they are seen @param {boolean} on */
    fly(on) { el.classList.toggle('r4-fly', !!on); },
    /** hide everything for a while (e.g. the settle-up) @param {boolean} on */
    hidden(on) { el.style.visibility = on ? 'hidden' : ''; },
    place,
    state: () => ({ ...st, shown: el.style.visibility !== 'hidden', rect: (() => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() }),
    dispose() { clearTimeout(statTimer); offPlace?.(); el.remove(); },
  };
  return api;
}
