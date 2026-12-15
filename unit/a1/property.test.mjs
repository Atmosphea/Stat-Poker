// Lane A1: property tests. 20,000 random hands (2–8 players, random legal actions) with
// checkState after every event; 1,000 random ledgers through settle.js; 200-draw pile runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../shared/poker.js';
import * as L from '../../shared/ledger.js';
import * as S from '../../shared/settle.js';
import * as D from '../../shared/drawpile.js';
import { toCoins, coinsValue, pay, buyInCoins, format, toCents } from '../../shared/currency.js';
import { ANTES, BUY_INS } from '../../shared/config.js';
import { rng, STAT, ZERO } from './helpers.mjs';

const HANDS = Number(process.env.A1_HANDS ?? 20000);
const BASE_SEED = Number(process.env.A1_SEED ?? 20261120);

function randomHand(seed) {
  const r = rng(seed), ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  const n = ri(2, 8), seats = [...Array(8).keys()].sort(() => r() - 0.5).slice(0, n).sort((a, b) => a - b);
  let ledger = L.createLedger();
  const players = seats.map(seat => {
    const k = r() < 0.3 ? ri(1, 120) : ri(100, 4000); // some tiny stacks, some deep ones
    ledger = L.buyIn(ledger, seat, k, 'buyIn');
    return { seat, towers: toCoins(k) };
  });
  const ante = [5, 29, 87, 493][ri(0, 3)];
  const button = ri(0, 7);
  let s = K.newHand({ hand: 1, button, ante, players, ledger });
  const log = [`seed ${seed} n=${n} ante=${ante} button=${button}`];
  const chk = (st, what) => { const c = K.checkState(st); assert.ok(c.ok, `${log.join(' | ')} :: ${what}: ${c.errors.join('; ')}`); };
  const feed = input => { log.push(JSON.stringify(input).slice(0, 120)); const out = K.step(s, input); s = out.state; chk(s, input.type); return out.events; };
  const sum = () => s.dealtIn.reduce((a, x) => a + coinsValue(s.players[x].towers) + coinsValue(s.players[x].staged), 0) + s.pots.reduce((a, p) => a + p.amount, 0);
  const start = sum();
  chk(s, 'start');
  feed({ type: 'ante' });
  const draws = [];
  for (let i = 0; i < 5; i++) {
    const same = r() < 0.15, vals = {}; const v0 = ri(0, 5);
    for (const x of s.dealtIn) vals[x] = same ? v0 : ri(0, r() < 0.5 ? 3 : 1000); // lots of ties
    const ev = feed({ type: 'draw', stat: { ...STAT, id: `s${i}` }, values: vals });
    draws.push(ev.some(e => e.e === 'void'));
    if (s.step === 'bet' || s.step === 'showdown') break;
  }
  if (s.step === 'draw') { feed({ type: 'abort' }); assert.equal(sum(), start); return { s, folds: 0 }; }
  let guard = 0;
  while (s.step === 'bet') {
    assert.ok(++guard < 500, 'betting never ended: ' + log.join(' | '));
    const seat = s.turn, l = K.legal(s, seat);
    assert.ok(seat !== null && l.canFold);
    const opts = [['fold']];
    if (l.canCheck) opts.push(['check'], ['check'], ['check']);
    if (l.canCall) opts.push(['call'], ['call'], ['call']);
    if (l.canRaise) { opts.push(['raise', ri(l.minRaiseTo, Math.min(l.maxRaiseTo, l.minRaiseTo + ri(0, 3) * s.ante))]); opts.push(['raise', ri(l.minRaiseTo, l.maxRaiseTo)]); }
    if (l.canAllIn) opts.push(['allIn']);
    const [kind, to] = opts[ri(0, opts.length - 1)];
    // sometimes throw some coins first (a hint made of the seat's own coins)
    const t = s.players[seat].towers;
    const coins = r() < 0.3 ? { G: ri(0, t.G), S: ri(0, t.S), K: ri(0, t.K) } : ZERO;
    if (r() < 0.05) { const a = K.autoAct(s, seat); feed(a); continue; }
    feed({ type: 'action', seat, kind, ...(to !== undefined ? { to } : {}), coins });
    // an illegal move must throw and leave state alone
    if (r() < 0.1 && s.step === 'bet') {
      const before = JSON.stringify(s);
      assert.throws(() => K.step(s, { type: 'action', seat: (s.turn + 1) % 8 === s.turn ? 9 : 99, kind: 'check', coins: ZERO }), RangeError);
      assert.equal(JSON.stringify(s), before);
    }
  }
  assert.equal(s.step, 'showdown');
  const ev1 = feed({ type: 'showdown' });
  const live = s.dealtIn.filter(x => !s.players[x].folded);
  const reveals = ev1.filter(e => e.e === 'reveal').map(e => e.d.seat);
  assert.deepEqual([...reveals].sort((a, b) => a - b), live.length > 1 ? live : [], 'only players still in are revealed');
  assert.equal(s.pots.reduce((a, p) => a + p.amount, 0) + 0, s.dealtIn.reduce((a, x) => a + s.players[x].bet, 0), 'every committed Knut is in a pot');
  const pots = s.pots.map(p => ({ amount: p.amount, seats: p.seats }));
  const ev2 = feed({ type: 'payout' });
  assert.equal(s.step, 'done');
  assert.equal(sum(), start, 'money conserved');
  const pay2 = ev2.find(e => e.e === 'payout').d.pots;
  pay2.forEach((p, i) => {
    assert.equal(p.shares.reduce((a, b) => a + b, 0), pots[i].amount);
    for (const w of p.winners) assert.ok(pots[i].seats.includes(w) && !s.players[w].folded, 'a folded or ineligible player won');
    const best = Math.max(...pots[i].seats.map(x => s.values[x]));
    assert.ok(p.winners.every(w => s.values[w] === best), 'winners hold the best value');
    assert.ok(Math.max(...p.shares) - Math.min(...p.shares) <= 1, 'ties split to within a Knut');
  });
  for (const x of s.dealtIn) assert.equal(s.players[x].staged.G + s.players[x].staged.S + s.players[x].staged.K, 0);
  assert.ok(K.checkInvariant(s.ledger).ok);
  return { s };
}

test(`property: ${HANDS} random hands, 2–8 players, checkState after every event`, () => {
  console.log(`# A1 property seeds: ${BASE_SEED}..${BASE_SEED + HANDS - 1} (set A1_SEED / A1_HANDS to rerun)`);
  for (let i = 0; i < HANDS; i++) randomHand(BASE_SEED + i);
});

// ── settle.js on random ledgers ───────────────────────────────────────────────────────────
function randomGame(seed) {
  const r = rng(seed), ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  const n = ri(2, 8);
  let ledger = L.createLedger();
  const seats = [...Array(n).keys()];
  for (const s of seats) { ledger = L.buyIn(ledger, s, 493 * ri(1, 8), 'buyIn'); if (r() < 0.3) ledger = L.buyIn(ledger, s, 493 * ri(1, 4), 'rebuy', 2); }
  // random moves through a pot and back out, keeping provenance honest
  for (let i = 0; i < ri(0, 60); i++) {
    const from = seats[ri(0, n - 1)], to = seats[ri(0, n - 1)];
    const have = L.holding(ledger, { kind: 'towers', seat: from });
    if (!have) continue;
    const k = ri(1, Math.min(have, 700));
    ledger = L.move(ledger, { kind: 'towers', seat: from }, { kind: 'pot', pot: 0 }, k, { hand: i, kind: 'bet' });
    ledger = L.move(ledger, { kind: 'pot', pot: 0 }, { kind: 'towers', seat: to }, k, { hand: i, kind: 'win' });
  }
  const players = seats.map(s => ({ seat: s, name: `P${s}`, bought: ledger.bought[s], final: L.holding(ledger, { kind: 'towers', seat: s }) }));
  return { ledger, players, host: ri(0, n - 1) };
}

test('settle: 1,000 random ledgers settle every result to the cent, totals $0.00, fewest ≤ n−1', () => {
  for (let i = 0; i < 1000; i++) {
    const { ledger, players, host } = randomGame(7000 + i);
    assert.ok(L.checkInvariant(ledger).ok, `seed ${7000 + i}`);
    const out = S.settle({ players, host, ledger });
    const n = players.length, res = Object.fromEntries(out.results.map(r => [r.seat, r.cents]));
    assert.equal(out.results.reduce((a, r) => a + r.cents, 0), 0, `seed ${7000 + i}: results total zero`);
    for (const r of out.results) { // within a cent of the exact fraction
      const exact = r.knuts * 2500 / 493; assert.ok(Math.abs(r.cents - exact) < 1, `seed ${7000 + i}`);
    }
    const net = ps => { const m = Object.fromEntries(players.map(p => [p.seat, 0])); for (const p of ps) { assert.ok(p.cents > 0 && p.from !== p.to); m[p.from] -= p.cents; m[p.to] += p.cents; } return m; };
    const fewest = net(out.fewest), p2p = net(out.playerToPlayer);
    assert.ok(out.fewest.length <= n - 1, `seed ${7000 + i}: ${out.fewest.length} lines for ${n}`);
    for (const p of players) {
      assert.equal(fewest[p.seat], res[p.seat], `seed ${7000 + i}: fewest, seat ${p.seat}`);
      assert.equal(p2p[p.seat], res[p.seat], `seed ${7000 + i}: player to player, seat ${p.seat}`);
    }
    // each pair appears at most once in player to player
    const pairs = out.playerToPlayer.map(p => [Math.min(p.from, p.to), Math.max(p.from, p.to)].join());
    assert.equal(new Set(pairs).size, pairs.length, `seed ${7000 + i}: a pair is paid twice`);
    // through the host: players get their final holdings, the host keeps the rest
    const host2 = Object.fromEntries(players.map(p => [p.seat, 0]));
    for (const p of out.throughHost) { assert.equal(p.from, host); host2[p.to] += p.cents; }
    for (const p of players) if (p.seat !== host) assert.equal(host2[p.seat] - Math.round(p.bought * 2500 / 493), res[p.seat], `seed ${7000 + i}: through the host, seat ${p.seat}`);
    const collected = players.reduce((a, p) => a + Math.round(p.bought * 2500 / 493), 0);
    const paidOut = out.throughHost.reduce((a, p) => a + p.cents, 0);
    const hostKeeps = collected - paidOut, hostP = players.find(p => p.seat === host);
    assert.equal(hostKeeps - Math.round(hostP.bought * 2500 / 493), res[host], `seed ${7000 + i}: host`);
  }
});

test('settle: results refuse a table whose Knuts do not balance', () => {
  assert.throws(() => S.results([{ seat: 0, name: 'a', bought: 493, final: 500 }, { seat: 1, name: 'b', bought: 493, final: 493 }]), RangeError);
});

// ── drawpile.js ──────────────────────────────────────────────────────────────────────────
test('drawpile: over 200 draws the pile never repeats a stat or draws one nobody picked', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = rng(seed);
    const all = [...Array(260)].map((_, i) => ({ id: `g.s${i}`, value: i }));
    let pile = D.createPile();
    const picked = new Set();
    for (let seat = 0; seat < 5; seat++) {
      const ids = [...Array(50)].map(() => `g.s${Math.floor(r() * 260)}`);
      ids.forEach(i => picked.add(i));
      pile = D.addPicks(pile, seat, ids, all);
    }
    assert.equal(D.remaining(pile), picked.size);
    const seen = new Set(); let n = 0;
    while (n < 200 && D.remaining(pile) > 0) {
      const d = D.draw(pile, r); pile = d.state; n++;
      assert.ok(picked.has(d.id), 'drew a stat nobody picked'); assert.ok(!seen.has(d.id), 'repeated a stat'); seen.add(d.id);
      if (n === 60) { // a late joiner's picks (some already gone) join between hands
        const before = D.remaining(pile);
        const late = ['g.s250', 'g.s251', [...seen][0]];
        late.slice(0, 2).forEach(i => picked.add(i));
        pile = D.addPicks(pile, 6, late, all);
        assert.ok(D.remaining(pile) >= before && D.remaining(pile) <= before + 2);
      }
    }
    assert.ok(n >= Math.min(200, picked.size - 5));
    if (D.remaining(pile) === 0) assert.equal(D.draw(pile, r).id, null);
  }
});

test('drawpile: removed for good, voided or played; picks combine without duplicates; values are per seat', () => {
  let s = D.addPicks(D.createPile(), 0, ['a', 'b'], { a: 1, b: 2, c: 3 });
  s = D.addPicks(s, 1, ['b', 'c'], { a: 10, b: 20, c: 30 });
  assert.equal(D.remaining(s), 3);
  assert.equal(D.valueFor(s, 0, 'c'), 3); assert.equal(D.valueFor(s, 1, 'c'), 30); assert.equal(D.valueFor(s, 1, 'zzz'), 0); assert.equal(D.valueFor(s, 9, 'a'), 0);
  const d = D.draw(s, () => 0.99999);
  assert.ok(d.state.gone.includes(d.id));
  const again = D.addPicks(d.state, 2, [d.id], { [d.id]: 5 });
  assert.equal(D.remaining(again), 2, 'a drawn stat picked later is not added again');
  assert.equal(D.remaining(s), 3, 'the old state is untouched');
});

// ── currency.js ──────────────────────────────────────────────────────────────────────────
test('currency: pay conserves value to the Knut over random coins and amounts', () => {
  const r = rng(99), ri = (a, b) => a + Math.floor(r() * (b - a + 1));
  for (let i = 0; i < 3000; i++) {
    const coins = { G: ri(0, 8), S: ri(0, 20), K: ri(0, 60) }, v = coinsValue(coins), k = ri(0, v);
    const { used, change } = pay(coins, k);
    assert.equal(coinsValue(used) - coinsValue(change), k);
    assert.ok(used.G <= coins.G && used.S <= coins.S && used.K <= coins.K);
    assert.deepEqual(change, toCoins(coinsValue(change)));
    if (coinsValue(change) > 0) { // no exact payment from these coins was missed
      for (let g = 0; g <= coins.G; g++) for (let s = 0; s <= coins.S; s++) { const rest = k - g * 493 - s * 29; if (rest >= 0 && rest <= coins.K) assert.fail(`exact payment existed for ${k} from ${JSON.stringify(coins)}`); }
    }
  }
  assert.throws(() => pay({ G: 0, S: 0, K: 5 }, 6), RangeError);
});

test('currency: format, toCents, buy-ins and bad input', () => {
  assert.equal(format(493 + 2 * 29 + 4), '1 G 2 S 4 K'); assert.equal(format(0), '0 K'); assert.equal(format(29), '1 S');
  assert.deepEqual(toCents(493), { num: 1232500, den: 493 });
  assert.equal(toCents(-246).num / toCents(-246).den, -246 * 2500 / 493);
  for (const b of BUY_INS) assert.deepEqual(buyInCoins(b.galleons), b.coins);
  assert.throws(() => buyInCoins(3), RangeError);
  assert.throws(() => toCoins(-1), RangeError); assert.throws(() => toCoins(1.5), RangeError);
});

test('ledger: proportional moves by largest remainder, ties by seat order', () => {
  let s = L.createLedger();
  for (const seat of [0, 1, 2]) s = L.buyIn(s, seat, 100, 'buyIn');
  const T = seat => ({ kind: 'towers', seat }), POT = { kind: 'pot', pot: 0 };
  for (const seat of [0, 1, 2]) s = L.move(s, T(seat), POT, 100, { hand: 1, kind: 'bet' });
  s = L.move(s, POT, T(0), 100, { hand: 1, kind: 'win' }); // 100 of 300: one third from each, plus nothing odd
  assert.deepEqual(L.origins(s, T(0)), { 0: 34, 1: 33, 2: 33 });
  assert.equal(L.holding(s, T(0)), 100);
  assert.ok(L.checkInvariant(s).ok);
  // 100 from {0:1,1:1,2:1}: 33.33 each, one odd Knut to the lowest seat on a tie
  let t = L.createLedger(); for (const seat of [0, 1, 2]) t = L.buyIn(t, seat, 1, 'buyIn');
  for (const seat of [0, 1, 2]) t = L.move(t, T(seat), POT, 1, { hand: 1, kind: 'bet' });
  t = L.move(t, POT, T(2), 2, { hand: 1, kind: 'win' });
  assert.deepEqual(L.origins(t, T(2)), { 0: 1, 1: 1 });
  assert.equal(L.holding(t, T(2)), 2); assert.equal(L.holding(t, POT), 1);
  assert.deepEqual(L.origins(t, POT), { 2: 1 }, 'ties go to the lower seat, so the last seat stays behind');
});

test('ledger: invariant catches missing and extra money, bad coin counts, and a doctored log', () => {
  let s = L.buyIn(L.createLedger(), 0, 100, 'buyIn');
  assert.ok(L.checkInvariant(s, { towers: { 0: 100 }, staged: { 0: 0 }, pots: [] }).ok);
  assert.equal(L.checkInvariant(s, { towers: { 0: 99 } }).ok, false);
  const bad = structuredClone(s); bad.holdings['pot:0'] = { 0: 5 };
  assert.equal(L.checkInvariant(bad).ok, false);
  const bad2 = structuredClone(s); bad2.bought[0] = 101;
  assert.equal(L.checkInvariant(bad2).ok, false);
  assert.throws(() => L.buyIn(s, 0, 0, 'buyIn'), RangeError); assert.throws(() => L.buyIn(s, 0, 1.5, 'buyIn'), RangeError);
});
