// @ts-check
/**
 * Ante-up (b1-before.md item 4): a paper prompt with the buy-in, the ante and three votes shown as
 * small kit bars. The table previews the leading vote live. "Ante up" burns the paper away (the
 * kit's burn-away); the coins then drop onto your installation (ui/votes.js `dropTowers`).
 */
import { BUY_INS, ANTES, MATS, BACKGROUNDS, MODES } from '../../shared/config.js';
import { h, announce } from './dom.js';
import { createPaper } from './paper.js';
import { previewLeaders, defaultLine } from './pure.js';
import { anteWords } from './cardlogic.js';
import { GAME_SETTINGS } from '../../shared/protocol.js';
import { clock } from '../kit/util/clock.js';

const LABELS = /** @type {Record<string, string>} */ ({
  velvet: 'Velvet', lox: 'Lox pelt', jute: 'Red jute', paper: 'Paper',
  marble: 'Black marble', wood: 'Wood',
  seek: 'Seek', reveal: 'Reveal',
});
const TITLES = { mat: 'Mat', background: 'Background', mode: 'Mode' };
const HINTS = { mode: 'Seek: find your number on your card. Reveal: it is pressed into your mat for you alone.' };

/**
 * @param {{host: HTMLElement, store: any, preview: (l: {mat: string, background: string, mode: string}|null) => void, onAnte: (burned: Promise<any>) => void, onChoice?: (kind: 'spectate'|'fold') => void}} ctx
 */
export function mountAnteUp(ctx) {
  const snap = ctx.store.snap;
  const buy = BUY_INS.find(b => b.id === snap.buyIn) ?? BUY_INS[1];
  const ante = ANTES.find(a => a.id === snap.ante) ?? ANTES[1];
  const p = createPaper(ctx.host, { view: 'anteUp', title: 'Ante up' });
  const mine = { mat: MATS.includes('lox') ? 'lox' : MATS[0], background: BACKGROUNDS.includes('marble') ? 'marble' : BACKGROUNDS[0], mode: MODES[0] }; // WP-02 2b row 14: the mockup's pelt on black marble
  /** @type {Record<string, HTMLElement>} */ const counts = {};
  const groups = /** @type {const} */ ([['mat', MATS], ['background', BACKGROUNDS], ['mode', MODES]]);
  const voteEls = groups.map(([key, opts]) => {
    const fs = h('fieldset', { class: 'sp-fieldset sp-vote' }, h('legend', { text: `${TITLES[key]} vote` }), h('p', { class: 'sp-soft sp-vote-key', text: 'The number is how many players chose it. Yours is marked.' }));
    const bars = h('div', { class: 'sp-bars' });
    for (const o of opts) {
      const input = h('input', { type: 'radio', name: `vote-${key}`, value: o, checked: o === mine[key] || undefined });
      input.checked = o === mine[key];
      // the running tally is drawn by CSS (data-n), so it is not part of the label's text
      const bar = h('label', { class: 'sp-bar' }, input, h('span', { class: 'sp-track' }, h('span', { class: 'sp-knob' }), h('span', { class: 'sp-name', text: LABELS[o] })));
      counts[`${key}:${o}`] = bar;
      bars.append(bar);
    }
    fs.append(bars);
    if (key === 'mode') fs.append(h('p', { class: 'sp-soft', text: HINTS.mode }));
    fs.addEventListener('change', (/** @type {any} */ e) => { mine[key] = e.target.value; refresh(); });
    return fs;
  });
  const go = h('button', { type: 'button', class: 'primary', text: 'Ante up' });
  // WP-01 items 16 and 21: the ante is shown from the first hand (in Knuts and in coins); the host sets it here
  const anteKnuts = () => ctx.store.snap?.anteKnuts || ante.knuts;
  const anteLine = h('p', { class: 'sp-ante-line' });
  const anteIn = h('input', { type: 'number', min: String(GAME_SETTINGS.anteMin), max: String(GAME_SETTINGS.anteMax), step: '1', 'aria-label': 'Ante in Knuts', value: String(anteKnuts()) });
  const anteSet = h('button', { type: 'button', text: 'Set ante' });
  const anteErr = h('small', { class: 'sp-soft', role: 'status' });
  const anteRow = h('div', { class: 'sp-ante-row' }, h('span', { text: 'Host sets the ante:' }), anteIn, h('span', { text: 'Knuts' }), anteSet, anteErr);
  /** @type {number|null} */ let pendingAnte = null;
  anteRow.hidden = !ctx.store.host;
  anteSet.addEventListener('click', () => {
    const v = Math.round(+anteIn.value);
    if (!(v >= GAME_SETTINGS.anteMin && v <= GAME_SETTINGS.anteMax)) { anteErr.textContent = `Between ${GAME_SETTINGS.anteMin} and ${GAME_SETTINGS.anteMax} Knuts.`; return; }
    anteErr.textContent = '';
    try {
      ctx.store.send('setAnte', { ante: v });
      pendingAnte = v; anteErr.textContent = 'Sending…';
      // WP-03 I-7: "Ante set." only when the server's snapshot shows it
      clock.after(2500, () => { if (pendingAnte === v) { pendingAnte = null; anteErr.textContent = 'The server did not accept that ante.'; } });
    } catch { anteErr.textContent = 'Could not set the ante.'; }
  });
  // WP-01 item 83: every player chooses at each ante-up: Ante up, Spectate or Fold
  const spectate = h('button', { type: 'button', class: 'sp-choice', 'data-choice': 'spectate', text: 'Spectate' });
  const fold = h('button', { type: 'button', class: 'sp-choice', 'data-choice': 'fold', text: 'Fold' });
  for (const b of [spectate, fold]) b.addEventListener('click', () => {
    if (burning) return;
    const kind = /** @type {'spectate'|'fold'} */ (b.dataset.choice);
    try { ctx.store.send('anteChoice', { choice: kind }); } catch { /* the server's message is not in yet: the choice still holds on this screen */ }
    announce(kind === 'fold' ? 'You folded this ante-up' : 'You are spectating this hand');
    ctx.onChoice?.(kind);
  });
  // WP-02 82/83: the three choices are equal buttons; each carries the countdown, and one line says what happens if you do nothing
  go.classList.add('sp-choice-big'); for (const b of [spectate, fold]) b.classList.add('sp-choice-big');
  const lbl = { go: 'Ante up', spectate: 'Spectate', fold: 'Fold' };
  const left = h('p', { class: 'sp-soft sp-ante-default', role: 'status' });
  const err = h('p', { class: 'sp-error', role: 'alert' });
  p.sheet.append(
    h('p', {}, `Buy-in ${buy.galleons} Galleon${buy.galleons > 1 ? 's' : ''} ($${buy.dollars}).`), anteLine, anteRow,
    h('p', { class: 'sp-soft', text: 'The most votes wins when the first hand starts. The host breaks a tie.' }),
    ...voteEls, err, left, h('div', { class: 'sp-row sp-end sp-choices' }, spectate, fold, go));

  /** tallies so far, and the table's live preview */
  function refresh() {
    const k = anteKnuts();
    anteLine.textContent = `Ante: ${k} Knut${k === 1 ? '' : 's'} (${anteWords(k)}) each hand.`;
    anteRow.hidden = !ctx.store.host;
    if (pendingAnte !== null && k === pendingAnte) { pendingAnte = null; anteErr.textContent = 'Ante set.'; announce(`Ante set to ${anteWords(k)}`); }
    if (document.activeElement !== anteIn) anteIn.value = String(k);
    const v = ctx.store.snap?.votes;
    for (const [key, opts] of groups) for (const o of opts) {
      const n = v?.[key]?.[o] ?? 0;
      const bar = counts[`${key}:${o}`];
      // WP-03 I-18: your own vote is marked in words, and the number at the right is how many players chose it
      const you = mine[key] === o;
      /** @type {HTMLElement} */ (bar.querySelector('.sp-name')).textContent = LABELS[o] + (you ? (n > 0 ? ' · your vote' : ' · your pick (it counts when you ante up)') : '');
      bar.dataset.n = String(n);
      bar.classList.toggle('sp-mine', you);
    }
    ctx.preview(previewLeaders(v, mine));
  }
  /** seconds left on the ante-up countdown, or null while nobody has started it */
  const secsLeft = () => { const c = ctx.store.snap?.countdown; return c && ctx.store.snap?.state === 'anteUp' ? Math.max(0, Math.ceil((c.endsAt - Date.now()) / 1000)) : null; };
  function tick() {
    if (dead) return;
    const n = secsLeft(), suffix = n === null ? '' : ` · ${n}s`;
    go.textContent = lbl.go + suffix; spectate.textContent = lbl.spectate + suffix; fold.textContent = lbl.fold + suffix;
    left.textContent = defaultLine({ wasIn: false, n });
    clock.after(250, tick);
  }
  let dead = false;
  refresh();
  tick();
  let burning = false;
  go.addEventListener('click', e => {
    if (burning) return;
    burning = true; go.disabled = true;
    /** resolves when the paper has burned away: the coins drop after it */
    let burned = () => {};
    const burnDone = new Promise(r => { burned = () => r(undefined); });
    ctx.onAnte(burnDone);
    ctx.store.send('anteUp', { ...mine });
    announce('You anted up');
    void p.burn({ x: e.clientX, y: e.clientY }).then(burned, burned);
  });
  p.focus(go);
  return {
    update: refresh,
    destroy() { dead = true; if (!burning) p.close(); }, // a burning sheet removes itself
    get burning() { return burning; },
  };
}
