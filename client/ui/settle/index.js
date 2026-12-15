// @ts-check
/**
 * The end of the game (lane B3, b3-show.md items 8 and 9; the owner, flow.md `end`, money.md "The
 * settle-up screen").
 *
 * Replay, 10 s: a whiteboard slides over the table (off-white, faint ghosts of old marker); the
 * players are names round a rough circle at their seat positions; the money's path, grouped by
 * hand into at most 12 beats, each beat drawing marker arrows from the players the money came from
 * to the player it went to (thicker for more) with one caption line. Drawn with roughjs. Skip.
 *
 * Settle-up: a full-screen parchment slab, three paper tabs (Fewest payments open first, then
 * Player to player and Through the host), every payment line stamped in huge red ink one after
 * another, each player's result as a huge green or red figure, a copy button per line and Copy all
 * (plain text: exactly the lines shown), the footer line. The host gets "New game, same table".
 * The lines come from the server's `settle` (shared/settle.js, lane A1), so every client shows the
 * same lines in the same order, at the same moment (the `settle` event).
 */
import { clock } from '../../kit/util/clock.js';
import { drawFrame } from '../../kit/ink/stamps.js';
import rough from 'roughjs';
import { seatAngle } from '../../../shared/layout.js';
import { replayBeats, settleView, plainText, TABS, FOOTER } from './pure.js';
import { on as busOn } from '../../kit/bus.js';
import { whoIsIn } from '../cardlogic.js';
import './settle.css';

const NS = 'http://www.w3.org/2000/svg';

/**
 * @param {{stage: any, store: any, cfg: any, emit: (n: string, d: any) => void, say: (t: string) => void, sound: (n: string, o?: any) => void, reduced: boolean, host: HTMLElement}} o
 */
/** the kit's inked frame (stamps.js) drawn round an element @param {HTMLElement} host */
function framed(host) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'stamp-frame'); svg.setAttribute('aria-hidden', 'true');
  host.classList.add('b3-framed'); host.prepend(svg);
  clock.after(0, () => { try { drawFrame(/** @type {SVGSVGElement} */ (svg)); } catch { /* sized later by the kit's observer */ } });
}

export function createSettleUi(o) {
  const R = o.cfg.replay, C = o.cfg.settle;
  /** @type {HTMLElement|null} */ let board = null;
  /** @type {HTMLElement|null} */ let screen = null;
  /** @type {any} */ let pendingSettle = null;
  let replaying = false, tab = 'fewest', lastCopy = '';
  /** @type {(() => void)|null} */ let endReplay = null;
  /** @type {any[]} */ let beats = [];
  let beatShown = -1;
  /** WP-01 items 19–20: non-hosts can close the pop-up; "Next round" tells the host who is in */
  /** @type {HTMLElement|null} */ let strip = null;
  let nextOn = false;
  /** @type {(() => void)[]} */ const nextSync = [];
  const safeSend = (/** @type {string} */ t, /** @type {any} */ b) => { try { o.store.send(t, b); return true; } catch { return false; } };
  const offSnap = busOn('net:snap', () => { for (const f of nextSync) f(); });

  const names = () => {
    /** @type {Record<number, string>} */ const m = {};
    (o.store.snap?.seats ?? []).forEach((/** @type {any} */ s, /** @type {number} */ i) => { if (s) m[i] = s.name; });
    return m;
  };
  const el = (/** @type {string} */ tag, /** @type {string} */ cls, /** @type {string} */ [text] = []) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  // ── the replay ───────────────────────────────────────────────────────────────────────
  /** @returns {Promise<void>} resolves when it ends (10 s, Skip, or the settle-up arriving) */
  function replay() {
    if (board || screen) return Promise.resolve();
    const nm = names();
    beats = replayBeats(o.store.log, nm, R.maxBeats);
    replaying = true; beatShown = -1;
    o.emit('show:replay', { beats: beats.length, state: 'start' });
    board = el('section', 'b3-board');
    board.setAttribute('role', 'region'); board.setAttribute('aria-label', 'Where the money went');
    board.style.setProperty('--b3-slide-ms', (o.reduced ? 0 : R.slideMs) + 'ms');
    const svg = /** @type {SVGSVGElement} */ (document.createElementNS(NS, 'svg'));
    svg.setAttribute('class', 'b3-board-svg'); svg.setAttribute('viewBox', '0 0 1000 640'); svg.setAttribute('aria-hidden', 'true');
    const cap = el('p', 'b3-caption'); cap.setAttribute('aria-live', 'polite');
    const title = el('h2', 'b3-board-title', ['Where the money went']);
    const skip = /** @type {HTMLButtonElement} */ (el('button', 'b3-skip sp-btn', ['Skip']));
    skip.type = 'button';
    board.append(title, svg, cap, skip);
    o.host.append(board);
    requestAnimationFrameSafe(() => board?.classList.add('b3-in'));
    const rc = rough.svg(svg, { options: { seed: 7, roughness: 1.6, bowing: 1.4 } });
    // faint ghosts of old marker
    for (let i = 0; i < 9; i++) {
      const x = 80 + ((i * 317) % 840), y = 60 + ((i * 211) % 520);
      const g = rc.curve([[x, y], [x + 60, y - 20 + (i % 3) * 14], [x + 130, y + 10], [x + 170, y - 8]], { stroke: R.ghost, strokeWidth: 6, roughness: 2.5, seed: 30 + i });
      svg.append(g);
    }
    // names round a rough circle at their seat positions (you at the bottom, as at the table)
    const snap = o.store.snap, n = snap?.n ?? 4, you = o.store.seat ?? 0;
    const cx = 500, cy = 320, rx = 360, ry = 230;
    svg.append(rc.ellipse(cx, cy, rx * 2, ry * 2, { stroke: 'rgba(40,40,60,0.35)', strokeWidth: 2, seed: 3 }));
    /** @type {Record<number, {x: number, y: number}>} */ const at = {};
    for (const [s, name] of Object.entries(nm)) {
      const a = seatAngle(n, +s, you);
      const x = cx + Math.cos(a) * rx, y = cy - Math.sin(a) * ry;
      at[+s] = { x, y };
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', String(x)); t.setAttribute('y', String(y + 8)); t.setAttribute('class', 'b3-name'); t.setAttribute('text-anchor', 'middle');
      t.textContent = name;
      svg.append(t);
    }
    const maxK = Math.max(1, ...beats.flatMap(b => b.transfers.map((/** @type {any} */ t) => t.knuts)));
    /** @type {SVGGElement[]} */ const drawn = [];
    const drawBeat = (/** @type {number} */ i) => {
      const b = beats[i];
      if (!b) return;
      beatShown = i;
      for (const g of drawn) g.setAttribute('opacity', '0.28');
      const g = /** @type {SVGGElement} */ (document.createElementNS(NS, 'g'));
      g.setAttribute('class', 'b3-beat');
      b.transfers.forEach((/** @type {any} */ t, /** @type {number} */ k) => {
        const p = at[t.from], q = at[t.to];
        if (!p || !q) return;
        const w = R.minStroke + (R.maxStroke - R.minStroke) * Math.sqrt(t.knuts / maxK);
        g.append(...arrow(rc, p, q, w, 50 + i * 7 + k));
      });
      svg.append(g); drawn.push(g);
      cap.textContent = b.caption;
    };
    const beatMs = beats.length ? R.ms / beats.length : R.ms;
    /** @type {(() => void)[]} */ const timers = [];
    if (!beats.length) cap.textContent = 'No money changed hands.';
    beats.forEach((_, i) => timers.push(o.stage?.ctx ? afterMs(i * beatMs + 300, () => drawBeat(i)) : afterMs(0, () => drawBeat(i))));
    return new Promise(resolve => {
      const done = (/** @type {'end'|'skip'} */ why) => {
        if (!replaying) return;
        replaying = false; endReplay = null;
        for (const c of timers) c();
        o.emit('show:replay', { beats: beats.length, state: why });
        const b = board; board = null;
        if (b) { b.classList.remove('b3-in'); afterMs(o.reduced ? 0 : R.slideMs, () => b.remove()); }
        if (pendingSettle) { const s = pendingSettle; pendingSettle = null; showScreen(s); }
        resolve();
      };
      endReplay = () => done('end');
      skip.addEventListener('click', () => done('skip'));
      timers.push(afterMs(R.ms, () => done('end')));
      skip.focus({ preventScroll: true });
    });
  }

  // ── the settle-up screen ─────────────────────────────────────────────────────────────
  /** @param {any} settle @param {{now?: boolean}} [opt] */
  function settle(settle, opt = {}) {
    if (!settle) return;
    if (replaying && !opt.now) { pendingSettle = settle; endReplay?.(); return; }
    showScreen(settle);
  }

  /** @param {any} settle */
  function showScreen(settle) {
    screen?.remove(); strip?.remove(); strip = null; nextSync.length = 0;
    const nm = names(), view = settleView(settle, nm);
    const isHost = o.store.seat !== null && o.store.seat !== undefined && (o.store.snap?.host === o.store.seat || settle.host === o.store.seat);
    const root = el('section', 'b3-settle');
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'b3-settle-title');
    const slab = el('div', 'b3-slab');
    const h1 = el('h1', 'b3-title', ['Settle up']); h1.id = 'b3-settle-title';
    // wave 2b row 11: the title's flourishes are the kit's ornate stamp rules (client/kit/ink/stamps.js), not a glyph
    const flourish = () => { const f = el('div', 'b3-flourish'); f.setAttribute('aria-hidden', 'true'); f.style.height = '26px'; f.style.width = '240px'; f.style.margin = '0 auto'; framed(f); return f; };
    const tabs = el('div', 'b3-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Ways to settle');
    const panel = el('div', 'b3-panel'); panel.setAttribute('role', 'tabpanel'); panel.id = 'b3-settle-panel';
    const list = el('ol', 'b3-lines');
    panel.append(list);
    /** @type {Record<string, HTMLButtonElement>} */ const tabBtns = {};
    for (const t of TABS) {
      const b = /** @type {HTMLButtonElement} */ (el('button', 'b3-tab', [t.label]));
      b.type = 'button'; b.setAttribute('role', 'tab'); b.dataset.tab = t.key; b.setAttribute('aria-controls', panel.id);
      b.addEventListener('click', () => open(t.key, true));
      b.addEventListener('keydown', e => {
        const i = TABS.findIndex(x => x.key === t.key);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const nx = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]; open(nx.key, true); tabBtns[nx.key].focus(); }
      });
      tabBtns[t.key] = b; tabs.append(b);
    }
    const results = el('div', 'b3-results');
    for (const r of view.results) {
      const d = el('div', `b3-result ${r.sign > 0 ? 'b3-up' : r.sign < 0 ? 'b3-down' : 'b3-even'}`);
      d.dataset.seat = String(r.seat);
      d.append(el('span', 'b3-result-name', [r.name]), el('strong', 'b3-result-figure', [r.text]));
      results.append(d);
    }
    const actions = el('div', 'b3-actions');
    const copyAll = /** @type {HTMLButtonElement} */ (el('button', 'sp-btn b3-copy-all', ['Copy all']));
    copyAll.type = 'button';
    copyAll.addEventListener('click', () => copy(plainText(view.tabs[tab] ?? []), 'all', copyAll));
    actions.append(copyAll);
    /** the Next round button (non-hosts) */
    const nextBtn = () => {
      const b = /** @type {HTMLButtonElement} */ (el('button', 'sp-btn b3-next-round', ['Next round']));
      b.type = 'button'; b.setAttribute('aria-pressed', String(nextOn));
      b.addEventListener('click', () => { nextOn = !nextOn; safeSend('nextRound', { ready: nextOn }); for (const f of nextSync) f(); o.emit('settle:next', { ready: nextOn }); });
      const f = () => { b.setAttribute('aria-pressed', String(nextOn)); b.textContent = nextOn ? "You're in" : 'Next round'; };
      nextSync.push(f); f();
      return b;
    };
    if (!isHost) actions.append(nextBtn());
    if (isHost) {
      // the host sees who is in
      const who = el('p', 'b3-who-in');
      who.setAttribute('aria-live', 'polite');
      const fillWho = () => {
        const list = whoIsIn(o.store.snap?.nextRound, names(), o.store.snap?.host ?? 0);
        const inn = list.filter(x => x.on).map(x => x.name);
        who.textContent = list.length ? (inn.length ? `In for the next round: ${inn.join(', ')} (${inn.length} of ${list.length} guests)` : 'Nobody is in for the next round yet.') : '';
      };
      nextSync.push(fillWho); fillWho();
      actions.append(who);
      const again = /** @type {HTMLButtonElement} */ (el('button', 'sp-btn b3-new-game', ['New round: pick again']));
      again.type = 'button';
      const note = el('p', 'b3-note');
      again.addEventListener('click', () => {
        o.emit('settle:new-game', {});
        // the server's `newGame`: same seats and colours; WP-08: straight back to picking (a new pile = a new round)
        again.disabled = true;
        o.store.send('newGame', {});
        note.textContent = 'Starting a new game at this table…';
      });
      actions.append(again, note);
    }
    const foot = el('p', 'b3-footer', [FOOTER]);
    slab.append(flourish(), h1, tabs, panel, results, actions, foot, flourish());
    root.append(slab);
    o.host.append(root);
    screen = root;
    // item 19: everyone but the host can click off the pop-up to close it; a strip keeps Next round and a way back
    if (!isHost) {
      root.addEventListener('pointerdown', e => { if (e.target === root) closeToStrip(); });
      root.addEventListener('keydown', e => { if (/** @type {KeyboardEvent} */ (e).key === 'Escape') closeToStrip(); });
    }
    function closeToStrip() {
      root.remove(); screen = null; strip?.remove();
      const back = /** @type {HTMLButtonElement} */ (el('button', 'sp-btn b3-reopen', ['Show settle-up']));
      back.type = 'button';
      const next = nextBtn();
      strip = el('div', 'sp-nextround');
      strip.append(back, next);
      back.addEventListener('click', () => { strip?.remove(); strip = null; showScreen(settle); });
      o.host.append(strip);
      o.emit('settle:closed', {});
    }

    /** @param {string} key @param {boolean} [user] */
    function open(key, user = false) {
      tab = key;
      for (const [k, b] of Object.entries(tabBtns)) { b.setAttribute('aria-selected', String(k === key)); b.tabIndex = k === key ? 0 : -1; b.classList.toggle('b3-open', k === key); }
      panel.setAttribute('aria-labelledby', '');
      list.replaceChildren();
      const lines = view.tabs[key] ?? [];
      if (!lines.length) list.append(el('li', 'b3-line b3-none', ['Nobody owes anybody anything.']));
      lines.forEach((text, i) => {
        const li = el('li', 'b3-line');
        const stamp = el('span', 'b3-stamp', [text]);
        framed(stamp); // wave 2b row 11: the kit's inked stamp frame round every payment line
        stamp.style.setProperty('--b3-delay', (o.reduced ? 0 : i * C.stampGapMs) + 'ms');
        const btn = /** @type {HTMLButtonElement} */ (el('button', 'b3-copy', ['Copy']));
        btn.type = 'button'; btn.setAttribute('aria-label', `Copy: ${text}`);
        btn.addEventListener('click', () => copy(text, 'line', btn));
        li.append(stamp, btn);
        list.append(li);
        if (!o.reduced && i < C.maxStampSounds) afterMs(i * C.stampGapMs + 150, () => o.sound('stamp.big', {}));
      });
      if (user) o.emit('settle:tab', { tab: key });
      o.say(`${TABS.find(t => t.key === key)?.label}: ${lines.length ? lines.join('. ') : 'nobody owes anybody anything'}.`);
    }
    open('fewest');
    o.emit('settle:shown', { lines: view.tabs.fewest, tab: 'fewest' });
    tabBtns.fewest.focus({ preventScroll: true });
  }

  /** @param {string} text @param {'line'|'all'} what @param {HTMLButtonElement} btn */
  async function copy(text, what, btn) {
    lastCopy = text;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      try {
        const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.append(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
      } catch { ok = false; }
    }
    const was = btn.textContent;
    btn.textContent = ok ? 'Copied' : 'Select and copy';
    afterMs(1400, () => { btn.textContent = was; });
    o.emit('settle:copy', { what, text });
  }

  return {
    replay, settle,
    /** tests */
    state: () => ({
      replaying, beats: beats.map(b => ({ hands: b.hands, caption: b.caption, transfers: b.transfers })), beatShown,
      screen: !!screen, strip: !!strip, nextOn, tab, lastCopy,
      lines: screen ? [...screen.querySelectorAll('.b3-stamp')].map(e => e.textContent) : [],
      results: screen ? [...screen.querySelectorAll('.b3-result')].map(e => ({ name: e.querySelector('.b3-result-name')?.textContent, figure: e.querySelector('.b3-result-figure')?.textContent })) : [],
    }),
    skip: () => endReplay?.(),
    /** a new game at the same table: take the replay board and the settle-up away (lane Z) */
    close() { endReplay?.(); board?.remove(); board = null; screen?.remove(); screen = null; strip?.remove(); strip = null; nextOn = false; nextSync.length = 0; },
    dispose() { board?.remove(); screen?.remove(); strip?.remove(); offSnap(); },
  };
}

/** A marker arrow p → q: a slightly bowed rough line and a two-stroke head. */
function arrow(/** @type {any} */ rc, /** @type {{x: number, y: number}} */ p, /** @type {{x: number, y: number}} */ q, /** @type {number} */ w, /** @type {number} */ seed) {
  const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L, inset = 46;
  const a = { x: p.x + ux * inset, y: p.y + uy * inset }, b = { x: q.x - ux * inset, y: q.y - uy * inset };
  const mx = (a.x + b.x) / 2 - uy * L * 0.08, my = (a.y + b.y) / 2 + ux * L * 0.08;
  const opt = { stroke: '#1d3f8f', strokeWidth: w, roughness: 1.3, seed };
  const head = 14 + w * 1.6, ang = Math.atan2(b.y - my, b.x - mx);
  const h1 = { x: b.x - Math.cos(ang - 0.45) * head, y: b.y - Math.sin(ang - 0.45) * head };
  const h2 = { x: b.x - Math.cos(ang + 0.45) * head, y: b.y - Math.sin(ang + 0.45) * head };
  return [
    rc.curve([[a.x, a.y], [mx, my], [b.x, b.y]], opt),
    rc.linearPath([[h1.x, h1.y], [b.x, b.y], [h2.x, h2.y]], { ...opt, seed: seed + 1 }),
  ];
}

/** setTimeout with a cancel (DOM only; the 3D table runs on the kit clock) @param {number} ms @param {() => void} fn */
function afterMs(ms, fn) { const t = setTimeout(fn, ms); return () => clearTimeout(t); }
/** one frame later, so a CSS transition runs from the first state @param {() => void} fn */
function requestAnimationFrameSafe(fn) { setTimeout(fn, 20); }
