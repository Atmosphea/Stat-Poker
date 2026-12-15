// @ts-check
/**
 * Round 3 (lane C): the ribbon's line for every phase, so a first-timer always knows the next step
 * (spec/wp-01-round3-lanes.md, lane C: "Update tour and banners to the new flow"). Pure: tests call it directly.
 * There is no turn timer any more (item 92): no line counts a turn down.
 */
import { mainState } from '../table/buttons.js';
import { KNUTS } from '../../shared/config.js';

/** Knuts, said plainly (the coin shorthand "1 S 4 K" reads as a code to a first-timer) @param {number} v */
const fmt = v => `${Math.max(0, Math.round(v || 0))} Knuts`;

/**
 * Fix wave 3 items 2–3: the ante step's clock is held (a human's tour is open, or a late joiner is still joining).
 * Says who and why, so nobody thinks the table froze. '' when there is no hold. Pure.
 * @param {any} s the snapshot @param {number|null} seat yours
 */
export function holdLine(s, seat) {
  const c = s?.countdown;
  if (!c?.hold || s.phase !== 'anteUp') return '';
  const who = /** @type {number[]} */ (c.who ?? []).filter(i => i !== seat).map(i => s.seats?.[i]?.name ?? 'a player');
  const names = who.length ? who.join(' and ') : '';
  const secs = Math.max(0, Math.ceil((c.endsAt - Date.now()) / 1000));
  if (c.hold === 'tour') return names ? `The clock waits while ${names} reads the tour (at most ${secs}s more).` : '';
  return names ? `The clock waits while ${names} joins and picks (at most ${secs}s more).` : '';
}

/**
 * WP-08 item 115: whom the ante step waits for, by name and reason (snap.anteWait from the server). '' when nobody.
 * @param {any} s the snapshot @param {number|null} seat yours
 */
export function waitLine(s, seat) {
  const list = /** @type {Array<{seat: number, why: string}>} */ (s?.anteWait ?? []).filter(x => x.seat !== seat);
  if (!list.length) return '';
  const nm = (/** @type {number} */ i) => s.seats?.[i]?.name ?? 'a player';
  const by = (/** @type {string} */ why) => list.filter(x => x.why === why).map(x => nm(x.seat));
  const join = (/** @type {string[]} */ a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
  const parts = [];
  const ante = [...by('ante'), ...by('tour')];
  if (ante.length) parts.push(`${join(ante)} to press Ante up`);
  if (by('rebuy').length) parts.push(`${join(by('rebuy'))} to rebuy`);
  if (by('pick').length) parts.push(`${join(by('pick'))} to pick ${by('pick').length > 1 ? 'their' : 'their'} stats`);
  if (by('join').length) parts.push(`${join(by('join'))} to join`);
  return `Waiting for ${parts.join(', and for ')}.`;
}

/**
 * @param {{snap: any, me: any, seat: number|null, host: boolean, staged: number, view: string, refused?: string}} o
 *   `refused`: what the server (or the mat button) just refused, said where you are looking (fix wave 3 item 1)
 * @returns {string}
 */
export function statusLine(o) {
  const s = o.snap, me = o.me;
  if (!s || !me) return '';
  const name = (/** @type {number|null} */ i) => (i === null || i === undefined ? 'a player' : s.seats?.[i]?.name ?? 'a player');
  if (o.refused) return o.refused;
  const held = !!s.countdown?.hold;
  const secs = s.countdown?.endsAt && !held ? Math.max(0, Math.ceil((s.countdown.endsAt - (Date.now())) / 1000)) : null;
  const inT = ''; // WP-09 item 129: no seconds in words; the chalice ring's orange lights show the countdown
  const picksN = s.picks ?? 5;
  // joining and the ante are two things (a first-timer mixed them up): joining costs nothing yet; the ante is per hand
  const joinLine = `Press Ante up on the paper to join. Nothing is paid yet: the ante (${fmt(s.anteKnuts ?? 0)}) goes in before each hand you play.`;
  // pass 2 (first-timer play): someone who has not joined, watching a live hand, is told what is going on and when they can join
  if (!me.anted && ['countdown', 'draw', 'bet', 'showdown', 'payout'].includes(s.phase)) return 'A hand is being played. You can join at the next ante step, when this hand is over.';
  switch (s.phase) {
    case 'lobby': return '';
    case 'sheet':
      if (!me.anted) return joinLine;
      if (!me.picked) return `Load your save and pick your ${picksN} stats. Your coins appear when you have picked.`;
      return 'Your coins are on your bank mat. Waiting for the others to pick.';
    case 'anteUp': {
      if (!s.between) return me.anted ? 'Waiting for the others to join.' : joinLine;
      const waitsForMe = held && s.countdown.hold === 'join' && (s.countdown.who ?? []).includes(o.seat);
      const forMe = waitsForMe ? ` The table waits for you (${Math.max(0, Math.ceil((s.countdown.endsAt - Date.now()) / 1000))}s).` : '';
      if (!me.anted) return `A game is on: press Join the next hand.${forMe}`;
      if (!me.picked) return `Load your save and pick your ${picksN} stats to play the next hand.${forMe}`;
      if (me.sittingOut) return 'You are sitting out. Slide Sit out back in the settings to play.';
      const coins = (me.towers?.G ?? 0) + (me.towers?.S ?? 0) + (me.towers?.K ?? 0);
      if (coins === 0) return 'You are out of coins: rebuy, or sit out.';
      if (me.anteIn) {
        const wl = waitLine(s, o.seat);
        const left = secs !== null ? ' The hand starts when the ring lights go out, with whoever is in.' : '';
        const solo = (s.anteWait ?? []).length && (s.seats ?? []).filter((/** @type {any} */ p) => p?.anteIn).length < 2 ? ' A hand needs two players in.' : '';
        return holdLine(s, o.seat) || (wl ? `You are in. ${wl}${solo || left}` : `You are in. The hand starts in a moment${inT}.`);
      }
      if (held && s.countdown.hold === 'join' && !(s.countdown.who ?? []).includes(o.seat)) return `Press the Ante up button on your mat to put in the ante (${fmt(s.anteKnuts ?? 0)}). ${holdLine(s, o.seat)}`;
      return `Press the Ante up button on your mat to put in the ante (${fmt(s.anteKnuts ?? 0)}) and play the next hand${inT}.`; // the host too (pass 2)
    }
    case 'ready':
    case 'countdown':
      // WP-08 items 108, 115: the 5 s to the draw; a late Ante up still makes this hand (the server takes it)
      return me.anteIn || me.ready ? 'Everyone is in. The stat is drawn when the ring lights go out.' : 'The draw is coming: press Ante up on your mat now to play this hand.';
    case 'draw':
      return me.inHand ? `${s.drawn?.name ?? s.drawn?.label ?? 'A stat'} is drawn from the chalice. Betting starts in a moment.` : `${s.drawn?.name ?? s.drawn?.label ?? 'A stat'} is drawn from the chalice. You sit this hand out.`;
    case 'bet': {
      if (!me.inHand) return `You sit this hand out. ${name(s.turn)} is betting.`;
      if (me.folded) return 'You folded. Watching the rest of the hand.';
      if (me.allIn) return `You are all in. ${s.turn === o.seat ? '' : `${name(s.turn)} is betting.`}`.trim();
      if (s.turn === o.seat) {
        const stack = (me.towers?.G ?? 0) * KNUTS.G + (me.towers?.S ?? 0) * KNUTS.S + (me.towers?.K ?? 0) * KNUTS.K;
        const st = mainState({ mode: 'turn', toCall: s.toCall ?? 0, minRaise: s.minRaise ?? 1, thrown: o.staged, stack });
        if (st.line) return st.line; // fix wave 3 item 1: the amount on your mat is not enough (or calling takes everything)
        if (o.staged > 0) return `${fmt(o.staged)} on your mat. Press Raise on your mat to bet it, or drag coins back to your bank.`;
        return s.toCall > 0
          ? `Your turn: press Call (${fmt(s.toCall)}), throw coins onto your mat to raise, All in, or hold Fold.`
          : 'Your turn: press Check, throw coins onto your mat to raise, All in, or hold Fold.';
      }
      return o.staged > 0 ? `${name(s.turn)} is betting. Your ${fmt(o.staged)} waits on your mat for your turn.` : `${name(s.turn)} is betting. You can throw coins onto your mat now; they count on your turn.`;
    }
    case 'showdown': return `Showdown: every number for ${s.drawn?.name ?? s.drawn?.label ?? 'the stat'} is revealed.`;
    case 'payout': return 'The pot flies to the winner.';
    case 'end': return 'The game is over.';
    default: return '';
  }
}
