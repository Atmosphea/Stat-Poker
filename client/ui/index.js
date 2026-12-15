// @ts-check
/**
 * Lane B1's UI controller: shows the one paper prompt (or none) that the game's state and your own
 * seat call for, and wires the table pieces B1 owns (ready-up, countdown, sound bars, votes).
 *
 *   no table yet        landing → name prompt, or the host's setup prompt
 *   lobby               setup (host) / waiting room (everyone else)
 *   anteUp or later, you have not anted up   the ante-up prompt (late joiners too, between hands)
 *   anted, others still ante up              a ribbon says so
 *   sheet or later, you have not picked      load a save, then the stat sheet
 *   picked                                    your card; the waiting room is the table itself
 */
import { connect } from '../net/socket.js';
import { on, emit, addSecretSource } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import { h, announce } from './dom.js';
import { codeFromPath } from './pure.js';
import { mountLanding, mountJoin, mountLobby, savedName } from './entry.js';
import { mountAnteUp } from './anteup.js';
import { mountLoad, mountSheet } from './sheet.js';
import { createCard } from './card.js';
import { createCursor } from './cursor.js';
import { createSettings } from './settings.js';
import { createPickFly } from './pick-fly.js';
import { createRingHints } from './ring-hints.js';
import { prefill, anteWords } from './cardlogic.js';
import { mountAnteStep } from './anteStep.js';
import { createTour } from './tour.js';
import UI from '../config/ui.js';
import { wireTable } from './votes.js';
import { wireSliders } from './slider.js';
import { wireSounds } from './sounds.js';
import { matOutline } from '../../shared/layout.js';
import { statusLine } from './status-line.js';
import { createReady } from '../pot/ready.js';
import { createCountdown } from '../pot/countdown.js';
import './ui.css';

const tokenKey = (/** @type {string} */ code) => `stat-poker:token:${code}`;
const hasToken = (/** @type {string} */ code) => { try { return !!localStorage.getItem(tokenKey(code)); } catch { return false; } };

/** @param {any} app */
export function startUi(app) {
  const { stage, store, query } = app;
  const host = /** @type {HTMLElement} */ (stage.els.float);
  const fake = query.has('fake');
  const server = query.get('server') ?? undefined;
  const code = codeFromPath(location.pathname) ?? (query.get('table')?.toUpperCase() ?? null);

  /** @type {any} */ const ctx = {
    host, store, stage, server, conn: null, code,
    mode: fake ? 'fake' : query.get('table') && query.get('name') ? 'connecting' : code ? 'join' : 'landing',
    setConn(/** @type {any} */ c) { ctx.conn = c; },
    setMode(/** @type {string} */ m, /** @type {string|null} */ c = null) {
      ctx.mode = m; if (c) ctx.code = c;
      if (m === 'join' && c) history.pushState(null, '', `/t/${c}${server ? `?server=${encodeURIComponent(server)}` : ''}`);
      if (m === 'landing') history.replaceState(null, '', '/');
      render();
    },
  };
  // a known table and name with a saved seat: sit straight back down
  if (ctx.mode === 'join' && code && hasToken(code) && savedName()) {
    ctx.mode = 'connecting';
    ctx.conn = connect({ code, name: savedName(), server });
    const offErr = on('net:err', () => { offErr(); offErr2(); if (!store.connected) { ctx.mode = 'join'; render(); } });
    const offErr2 = on('net:error', () => { offErr(); offErr2(); if (!store.connected) { ctx.mode = 'join'; render(); } });
  }

  // WP-03 I-15: nothing may scroll the scene (a focused control used to move it up and leave a black band)
  const unscroll = () => { for (const el of [document.documentElement, document.body, host, host.parentElement]) if (el && (el.scrollTop || el.scrollLeft)) { el.scrollTop = 0; el.scrollLeft = 0; } };
  for (const el of [window, document, host]) el.addEventListener('scroll', unscroll, true);
  const votes = wireTable({ stage, store });
  const sliders = wireSliders({ stage, store, bus: { on, emit } });
  const sounds = wireSounds({ stage });
  const ready = createReady({ stage, store });
  const countdown = createCountdown({ stage, store });
  const cursor = createCursor();
  const thrower = createPickFly({ host, stage, store }); // WP-08 item 106: every seat's picks fly into the chalice at the lock
  const ringHints = createRingHints({ host, stage, store });
  /** @type {ReturnType<typeof createSettings>|null} */ let settings = null;
  let prefilledHand = -1, wasPicked = false, keptBad = -1;
  /** WP-01 item 83: Spectate or Fold chosen at this ante-up (stand-in until the server's choice is in the snapshot) */
  /** @type {{hand: number, kind: string}|null} */ let choice = null;

  /** @type {import('./sheet.js').Pending|null} */ let pending = null;
  // WP-02 wave 2b row 24: the bus redacts the save's player name (and its id and fingerprint when a reader returns them) in every event and log
  addSecretSource(() => (pending ? { name: pending.playerName, profileId: /** @type {any} */ (pending).profileId, fingerprint: /** @type {any} */ (pending).fingerprint } : null));
  /** @type {ReturnType<typeof createCard>|null} */ let card = null;
  let tour = createTour({ stage, store, card: null });
  let antedHere = false;
  const ribbon = h('div', { class: 'sp-ribbon', role: 'status' });
  // WP-03 item 16: the ante is on the table from the first hand, not only on the ante-up paper
  const anteChip = h('div', { class: 'sp-ante-chip', 'aria-label': 'Ante', hidden: true });
  host.append(ribbon, anteChip);

  /** round 3 item 98: the mat's outline on screen (the settings block stays clear of it) */
  function matOnScreen() {
    const L = stage.layout?.(); if (!L || typeof stage.project !== 'function') return null;
    // fix wave 3 item 6: the table's footprint is the mat plus its podium rim and contact shadow (about 8 cm round it)
    return matOutline(L.n, L.you, 8).map(p => { const d = Math.hypot(p.x, p.y) || 1, k = (d + 8) / d; return stage.project(p.x * k, p.y * k, 0); });
  }
  /** true from the first beat of the show until a moment after it has gone idle: the ante step waits */
  let showHold = false, holdTimer = 0, holdMax = 0, stepHold = 0;
  const SHOW_EVENTS = ['show:draw', 'show:stat', 'show:carve', 'show:showdown', 'show:winner', 'show:pot', 'show:payout', 'show:tally'];
  const holdOffs = [
    ...SHOW_EVENTS.map(ev => on(ev, () => {
      showHold = true; clearTimeout(holdTimer);
      clearTimeout(holdMax); holdMax = /** @type {any} */ (setTimeout(() => { showHold = false; render(); }, 25_000));
    })),
    on('show:idle', () => { clearTimeout(holdTimer); holdTimer = /** @type {any} */ (setTimeout(() => { showHold = false; clearTimeout(holdMax); render(); }, UI.showHoldMs)); }),
  ];
  /** @returns {string} */
  function decide() {
    const s = store.snap;
    if (!s) return ({ landing: 'landing', create: 'lobby', join: 'join' }[/** @type {'landing'|'create'|'join'} */ (ctx.mode)] ?? 'none');
    const me = store.me();
    if (!me) return 'none';
    if (s.state === 'lobby') return 'lobby';
    if (s.state === 'end') return 'none';
    // pass 3: everyone chooses between hands, but only once the showdown and payout have played and the result has been readable for a moment (WP-03 pass 3)
    // round 3 item 89: in the ante step everyone antes on their mat; the host has the dialogue with the ante's value;
    // a late joiner gets the join bar, and once joined the save loader and the pick sheet like anyone without picks
    if (s.state === 'anteUp' && s.between) {
      if (!me.anted) return showHold ? 'none' : 'joinBar';
      // WP-08 item 106: no menu between hands, not even for the host: everyone antes on the mat button
      if (me.picked) return 'none';
    }
    // WP-03 I-19: a late joiner (the votes are locked, the game is running) gets the table plus the compact "Join the next hand" bar, not the full ante-up paper
    // (the bar itself belongs to the ante step between hands, handled above; in the other phases the joiner just watches the table)
    if (!me.anted && s.locked && s.state !== 'hand' && !(s.state === 'anteUp' && s.between)) return 'none';
    if (!me.anted) return s.state === 'hand' ? 'waitHand' : 'anteUp';
    if (s.state === 'anteUp' && !s.between) return 'waitAnte';
    if (!me.picked) {
      // WP-01 item 12: last hand's picks are kept; no forced re-pick
      if (kept()) return 'none';
      if (!pending && store.you?.stats?.length) pending = fromYou();
      return pending ? 'sheet' : 'load';
    }
    return 'none';
  }

  /** the stats you already loaded (they stay on the server between hands), shaped like a fresh load */
  function fromYou() {
    const y = store.you;
    return { adapter: y.adapter ?? store.snap?.game ?? '', groups: [...new Set(y.stats.map((/** @type {any} */ x) => x.group))].map(id => ({ id: /** @type {string} */ (id), label: /** @type {string} */ (id) })), stats: y.stats };
  }
  /** last hand's picks, when they still fit this hand */
  function kept() {
    const s = store.snap, y = store.you;
    if (!s || !y?.stats?.length || keptBad === s.hand) return null;
    const ids = prefill(s.lastPicks ?? [], y.stats, s.picks);
    return ids.length ? ids : null;
  }

  /** @type {{key: string, inst: any}|null} */ let current = null;
  function mount(/** @type {string} */ key) {
    switch (key) {
      case 'landing': return mountLanding(ctx);
      case 'join': return mountJoin(ctx);
      case 'lobby': return mountLobby(ctx);
      case 'anteUp': return mountAnteUp({ host, store, onChoice: kind => { choice = { hand: store.snap?.hand ?? 0, kind }; render(); }, preview: l => votes.preview(l), onAnte: burned => { antedHere = true; votes.gate(store.seat, burned); void burned.then(() => { void afterAnte(); }); } });
      case 'joinBar': return mountAnteStep({ host, store, joiner: true });
      case 'load': return mountLoad({ host, store, onLoaded: p => { pending = p; render(); } });
      case 'sheet': return mountSheet({ host, store, pending: /** @type {any} */ (pending), onDone: ids => sendPicks(ids) });
      default: return null;
    }
  }
  function render() {
    // the hold may eat at most showHoldMaxMs of the ante step's own countdown: the bar always has time to be used
    const sn = store.snap;
    if (sn?.state === 'anteUp' && sn.between && showHold) { if (!stepHold) stepHold = /** @type {any} */ (setTimeout(() => { showHold = false; render(); }, UI.showHoldMaxMs)); }
    else if (!(sn?.state === 'anteUp' && sn.between)) { clearTimeout(stepHold); stepHold = 0; }
    const key = decide();
    const promoted = key === 'lobby' && !!current && !current.asHost && store.host && store.connected;
    if (current?.key === key && !promoted) { current.inst?.update?.(); }
    else {
      current?.inst?.destroy?.();
      if (current?.key === 'anteUp') votes.preview(null);
      current = { key, inst: mount(key), asHost: ctx.mode === 'create' || store.host };
      if (!current.inst) emit('b1:view', { view: 'none' });
    }
    // the card exists from your ante-up on
    const me = store.me();
    if (me?.anted && !card) {
      card = createCard({
        host, store, stage,
        canEdit: () => { const st = store.snap?.state; return !!st && !['lobby', 'end'].includes(st) && !(st === 'anteUp' && !store.snap?.between); /* R1-S: picks are accepted from the sheet to the tally */ },
        onPicks: ids => sendPicksOnly(ids),
        // item 5: the card never comes up over the Ante up paper (or any other prompt)
        blocked: () => ['anteUp', 'load', 'sheet', 'lobby', 'landing', 'join'].includes(current?.key ?? ''),
      });
      tour = createTour({ stage, store, card });
    }
    if (!settings && store.snap && me) settings = createSettings({ host, store, sliders }); // WP-08 item 113: no DOM block; lane G's wooden box drives it
    /** @type {any} */ (window).__vc && (/** @type {any} */ (window).__vc.ui = { ...(/** @type {any} */ (window).__vc.ui ?? {}), settings: () => settings }); // lane G's plate falls back to this (the bus hands listeners a copy)
    settings?.update();
    // item 12: keep last hand's picks without asking again
    const s = store.snap;
    if (s && me?.anted && !me.picked && s.state !== 'anteUp' && s.state !== 'hand' && prefilledHand !== s.hand) {
      const ids = kept();
      if (ids) { prefilledHand = s.hand; store.send('picks', { ids }); card?.prefill(ids); announce('Your picks from last hand are kept.'); }
    }
    // WP-08 item 106: the picks fly into the chalice when they lock, every seat's (pick-fly.js listens to game:pileIn)
    wasPicked = !!me?.picked;
    // WP-03 pass 2: the tour never holds the screen while your turn clock runs (it swallows clicks, so you could not press Check)
    if (s && me && tour.isRunning() && s.state === 'hand' && s.step === 'bet' && s.turn === store.seat) { tour.end('turn'); announce('The tour stopped: it is your turn.'); }
    status();
    maybeTour();
    paperCheck();
  }

  // fix wave 3 items 6–7: while a paper is open (the pick sheet, the save loader, the join paper, the settle) the settings
  // block hides (CSS) and nothing on the table glows through it: the bank counters' 3D figures are hidden too
  let paperOpen = false;
  function paperCheck() {
    const on = !!document.querySelector('.sp-paper:not([hidden]), .b3-settle:not([hidden])');
    if (on === paperOpen) return;
    paperOpen = on;
    document.body.classList.toggle('sp-paper-open', on);
    try { stage.table?.bank?.paper?.(on); } catch { /* a stand-in table */ }
    emit('ui:paper', { open: on });
  }
  const paperObs = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => paperCheck()) : null;
  paperObs?.observe(document.body, { childList: true, subtree: false });
  paperObs?.observe(host, { childList: true, subtree: false });

  /** the line under the table: what is going on, said once in the live region too */
  let lastStatus = '';
  /** WP-02 sweep: the show (draw, showdown, payout, tally) is client-side animation, so its lines follow the show's own events */
  let showLine = '';
  const SHOW = /** @type {Record<string, (d: any) => string>} */ ({
    'show:draw': d => (d?.stat?.name ?? d?.stat?.label) ? `Drawn from the chalice: ${d.stat.name ?? d.stat.label}.` : 'A stat is drawn from the chalice.',
    'show:stat': d => (d?.name ? `Drawn from the chalice: ${d.name}. Bet on who holds the most.` : 'A stat is drawn from the chalice.'),
    'show:carve': () => { const n = store.snap?.drawn?.name ?? store.snap?.drawn?.label; return n ? `${n} is carved into the table. Bet on who holds the most.` : 'The drawn stat is carved into the table.'; },
    'show:winner': d => winnerLine(d?.seats ?? d?.winners ?? [], d?.value),
    'show:showdown': () => 'Showdown: every number is pressed into the table.',
    // WP-03 pass 2: say who wins and how much (a first-time guest saw only "the winner")
    'show:pot': d => {
      const ws = /** @type {number[]} */ (d?.winners ?? []);
      if (!ws.length) return 'The pot pours out.';
      const names = ws.map(w => (w === store.seat ? 'You' : store.snap?.seats?.[w]?.name ?? 'A player'));
      const amt = typeof d.amount === 'number' && d.amount > 0 ? ` of ${Math.round(d.amount)} Knuts` : ''; // plain Knuts (pass 2: "2 G 8 S" read as a code)
      if (ws.length > 1) return `${names.join(' and ')} split the pot${amt}.`; // WP-08: a tie reads as a split, never "You win (shared)"
      return ws.includes(store.seat) ? `You win the pot${amt}.` : `${names[0]} wins the pot${amt}.`;
    },
    'show:payout': () => 'The pot has been paid out.',
    // pass 2: the count comes after the winner's line; a first-timer lost who had won, so the winner's line stays
    'show:tally': () => { const p = store.snap?.pile; const left = p ? `${p.remaining} of ${p.total ?? p.remaining} stats left in the chalice.` : ''; return `${lastWinner} ${left}`.trim(); },
    'show:idle': () => '',
  });
  /** WP-08 item 105: who has the highest number, said plainly @param {number[]} ws @param {number|null|undefined} v */
  function winnerLine(ws, v) {
    if (!ws.length) return '';
    const names = ws.map(w => (w === store.seat ? 'You' : store.snap?.seats?.[w]?.name ?? 'A player'));
    const stat = store.snap?.drawn?.name ?? store.snap?.drawn?.label ?? '';
    const num = typeof v === 'number' ? ` with ${Math.round(v).toLocaleString('en-GB')}${stat ? ` ${stat}` : ''}` : '';
    if (ws.length > 1) return `${names.join(' and ')} tie${num}: the pot is split.`;
    if (v === null) return `${names[0]} ${names[0] === 'You' ? 'win' : 'wins'}: everyone else folded.`;
    return `${names[0]} ${names[0] === 'You' ? 'have' : 'has'} the highest number${num}.`;
  }
  /** the hand's result stays in the ribbon through the payout (cleared at the next draw) */
  let lastWinner = '';
  const showOffs = Object.entries(SHOW).map(([ev, f]) => on(ev, d => { showLine = f(d); if (ev === 'show:winner' || ev === 'show:pot') lastWinner = showLine || lastWinner; status(); }));
  showOffs.push(on('game:handStart', () => { lastWinner = ''; }));
  // WP-08: the server's own draw and winner events lead the ribbon too, so it never waits on the animation to say them
  showOffs.push(on('game:draw', d => { const n = d?.stat?.name ?? d?.stat?.label; if (n) { showLine = `Drawn from the chalice: ${n}. ${d.remaining ?? 0} of ${d.total ?? 0} left in this round.`; status(); } }));
  showOffs.push(on('game:winner', d => { const t = winnerLine(d?.winners ?? [], d?.value); if (t) { showLine = t; lastWinner = t; status(); } }));
  /** what the coin layer says the left ring will do (coins/play.js emits it) */
  let plan = { seat: -1, label: 'Check', thrown: 0 };
  const offPlan = on('coins:plan', d => { plan = { seat: d.seat, label: d.label, thrown: d.thrown ?? 0 }; status(); });
  // fix wave 3 item 1: a refused action is said in the ribbon, where the player looks (it went only to the screen reader)
  let refused = { msg: '', until: 0, key: '' };
  const refusedKey = () => { const s = store.snap; return s ? `${s.phase}|${s.turn}|${s.hand}` : ''; };
  function setRefused(/** @type {string} */ msg) {
    if (!msg) return;
    refused = { msg, until: performance.now() + 6000, key: refusedKey() };
    status();
    clock.after(6100, status);
  }
  const offRefused = on('coins:refused', d => setRefused(d?.msg ?? ''));
  function status() {
    const s = store.snap, me = store.me();
    anteChip.hidden = !s || s.state === 'lobby' || s.state === 'end' || !s.anteKnuts;
    if (s && s.anteKnuts) anteChip.textContent = `Ante ${s.anteKnuts} Knuts (${anteWords(s.anteKnuts)}) · hand ${Math.max(1, s.hand)}`;
    // round 3: one line per phase that always says what you do next (status-line.js); no turn timer (item 92)
    const why = refused.msg && performance.now() < refused.until && refused.key === refusedKey() ? refused.msg : '';
    let t = s && me ? statusLine({ snap: s, me, seat: store.seat, host: !!store.host, staged: plan.seat === store.seat ? plan.thrown : 0, view: current?.key ?? 'none', refused: why }) : '';
    // what you can do right now beats what the show is doing; otherwise the show's own line leads
    const myTurnNow = s?.phase === 'bet' && s.turn === store.seat;
    const mustAct = myTurnNow || (s?.phase === 'anteUp' && me?.picked && !me?.anteIn && !me?.sittingOut);
    if (showLine && s?.state !== 'lobby' && !mustAct && !why) t = showLine;
    ribbon.textContent = t;
    ribbon.classList.toggle('sp-ribbon-refused', !!why);
    if (t && t !== lastStatus) announce(t);
    lastStatus = t;
  }

  function sendPicksOnly(/** @type {string[]} */ ids) {
    try { store.send('picks', { ids }); } catch { /* wrong size: the server would refuse it */ }
  }
  function sendPicks(/** @type {string[]} */ ids) {
    const p = /** @type {any} */ (pending);
    const stats = p.stats.map((/** @type {any} */ x) => ({ id: x.id, group: x.group, label: x.label, value: x.value, unit: x.unit ?? '' }));
    store.send('stats', { adapter: p.adapter, stats });
    store.send('picks', { ids });
    card?.setLocal({ adapter: p.adapter, stats, picks: ids });
  }

  /** your first ante-up: the tour starts once you have picked and the table itself is showing (WP-03 I-11: never over the save loader or the pick sheet) */
  let tourWanted = false, tourForced = false;
  async function afterAnte() {
    const q = query.get('tour');
    if (q === '0') return;
    if (antedHere || q === '1') { tourWanted = true; tourForced = q === '1'; maybeTour(); }
  }
  function maybeTour() {
    if (!tourWanted) return;
    const s = store.snap, me = store.me?.();
    if (!s || !me?.picked || !['none', 'anteStep'].includes(current?.key ?? '') || !(['countdown', 'hand'].includes(s.state) || (s.state === 'anteUp' && s.between))) return;
    tourWanted = false;
    clock.after(900, () => { if (['none', 'anteStep'].includes(current?.key ?? '')) tour.start({ force: tourForced }); else { tourWanted = true; } });
  }

  const offTick = (function tick() { let dead = false; const f = () => { if (dead) return; const sn = store.snap; if (sn?.phase === 'anteUp' || sn?.phase === 'countdown') status(); clock.after(1000, f); }; clock.after(1000, f); return () => { dead = true; }; })();
  const offs = [
    on('net:snap', render), on('net:welcome', render), on('net:you', render), on('net:close', render),
    on('net:error', d => { if (store.snap && d.msg) announce(d.msg); }),
    on('net:err', d => {
      if (d.code === 'bad-picks' || d.code === 'wrong-state') keptBad = store.snap?.hand ?? -1;
      if (['bad-picks', 'wrong-state', 'wrong-game'].includes(d.code) && current?.key === 'sheet') { current.inst?.destroy?.(); current = null; render(); }
      if (store.snap && d.msg && ['bad-picks', 'no-rebuy', 'wrong-state', 'not-your-turn', 'bad-action'].includes(d.code)) announce(d.msg);
      if (store.snap && d.msg && ['no-rebuy', 'wrong-state', 'not-your-turn', 'bad-action'].includes(d.code) && store.snap.state !== 'lobby') setRefused(d.msg);
    }),
  ];
  render();

  return {
    ctx, ringHints, votes, sliders, ready, countdown, sounds, cursor, settings: () => settings, thrower,
    view: () => current?.key ?? 'none', decide, render,
    pending: () => pending, card: () => card, tour: () => tour,
    setPending(/** @type {any} */ p) { pending = p; render(); },
    ribbon: () => ribbon.textContent,
    dispose() { paperObs?.disconnect(); document.body.classList.remove('sp-paper-open'); offTick(); offPlan(); offRefused(); clearTimeout(holdTimer); clearTimeout(holdMax); clearTimeout(stepHold); for (const o of holdOffs) o(); for (const o of offs) o(); for (const o of showOffs) o(); current?.inst?.destroy?.(); votes.dispose(); sliders.dispose(); sounds.dispose(); ready.dispose(); countdown.dispose(); card?.destroy(); cursor.dispose(); settings?.dispose(); thrower.dispose(); ringHints.dispose(); ribbon.remove(); anteChip.remove(); },
  };
}
