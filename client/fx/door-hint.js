// @ts-check
/**
 * WP-03 pass 2 (lane P, the "two minutes as a first-timer" pass). The banner says "Move your spark
 * into your door", but nothing on the table said which door is yours, and a first click on the chalice
 * (the obvious thing to try) did nothing. While you may join (the waiting room or the countdown, your
 * stats picked, not ready, not in the chalice, your card down):
 *   - your door's arch pulses gently, with a small "Your door" tag above it;
 *   - a click on the chalice says, for a few seconds, what to do there.
 * The tag stops showing by itself once you have gone in through your door twice (per browser); the
 * click line always works. Entering stays lane G's gesture (or R): this only points the way.
 */
import { clock } from '../kit/util/clock.js';

const KEY = 'sp.r2p.doorHintUses';
// WP-04 (idle ≈ 5 redraws/s): the arch pulses for `pulseMs` when the hint appears and for `movePulseMs`
// after the pointer moves; between, it holds a steady glow that needs no redraws
const T = { maxUses: 2, pulseHz: 0.9, boost: 0.55, steady: 0.42, pulseMs: 4000, movePulseMs: 2500, clickMs: 6000, clickRadiusPx: 120 };

/** @param {{stage: any, store: any, bus: {on: Function, emit: Function}, parent?: HTMLElement}} o */
export function startDoorHint(o) {
  const { stage, store, bus } = o;
  const tag = document.createElement('div');
  tag.className = 'r2p-door-tag';
  tag.setAttribute('aria-hidden', 'true');
  Object.assign(tag.style, {
    position: 'fixed', left: '0', top: '0', zIndex: '6', pointerEvents: 'none', transform: 'translate(-50%, -100%)',
    font: '700 15px/1.1 "Grenze Gotisch", Georgia, serif', color: '#ffe2a8', textShadow: '0 0 6px #000, 0 0 12px #000',
    textAlign: 'center', whiteSpace: 'nowrap', opacity: '0', transition: 'opacity 300ms ease',
  });
  tag.innerHTML = 'Your door<br><span style="font-size:13px">▼</span>';
  const line = document.createElement('div');
  line.className = 'r2p-door-help';
  line.setAttribute('role', 'note');
  Object.assign(line.style, {
    position: 'fixed', left: '50%', top: '58px', transform: 'translateX(-50%)', zIndex: '35', pointerEvents: 'none',
    font: '600 15px/1.35 "IM Fell English", serif', color: '#f6e4c0', background: 'rgba(20, 12, 6, 0.8)',
    padding: '6px 14px', borderRadius: '6px', boxShadow: '0 1px 6px rgba(0,0,0,0.5)', maxWidth: '640px', textAlign: 'center',
    opacity: '0', transition: 'opacity 300ms ease',
  });
  (o.parent ?? document.body).append(tag, line);

  let uses = 0;
  try { uses = +(localStorage.getItem(KEY) || 0) || 0; } catch { /* storage blocked */ }
  let cardUp = false, boosted = false, lineUntil = 0, loop = 0, phase = 0, inside = false, wasShown = false, pulseUntil = 0, lastBoost = -1;
  const st = { shown: false, canJoin: false, clicks: 0, uses, pulsing: false };

  const mySeat = () => (typeof store.seat === 'number' ? store.seat : stage.layout?.().you ?? 0);
  /** you may walk in now */
  const canJoin = () => {
    const s = store.snap;
    if (!s || !['waiting', 'countdown'].includes(s.state)) return false;
    const me = s.seats?.[mySeat()];
    if (!me || !me.picked || me.ready || me.sittingOut) return false;
    // WP-04: hidden from the moment you go in (the spark's flight into the door), not only once inside
    const m = stage.chaliceMode?.state?.().mode;
    if (cardUp || inside || m === 'on' || m === 'entering') return false;
    return true;
  };
  const doorPx = () => {
    const d = stage.pot?.chalice?.doorAt?.(stage.layout().you);
    if (!d) return null;
    return stage.project(d.front.x, d.front.y, d.front.z + d.heightCm * 0.6);
  };

  function tick() {
    loop = 0;
    const join = canJoin();
    st.canJoin = join;
    const auto = join && uses < T.maxUses;
    const now = clock.now();
    const showLine = join && now < lineUntil;
    const show = auto || showLine;
    const seat = stage.layout?.().you ?? 0;
    if (show) {
      if (!wasShown) pulseUntil = now + T.pulseMs;
      const p = doorPx();
      if (p) {
        const l = `${p.x}px`, t = `${p.y - 6}px`;
        if (tag.style.left !== l) tag.style.left = l;
        if (tag.style.top !== t) tag.style.top = t;
      }
      tag.style.opacity = p ? '1' : '0';
      const pulsing = now < pulseUntil;
      phase = now / 1000 * T.pulseHz * Math.PI * 2;
      const k = pulsing ? T.boost * (0.5 + 0.5 * Math.sin(phase)) : T.steady;
      if (Math.abs(k - lastBoost) > 1e-4) { stage.pot?.boostDoor?.(seat, k); lastBoost = k; }
      boosted = true;
      st.pulsing = pulsing;
      if (pulsing) stage.ctx?.wake?.('r2p:door-hint');
    } else {
      tag.style.opacity = '0';
      if (boosted && stage.chaliceMode?.state?.().mode !== 'on') stage.pot?.boostDoor?.(seat, 0);
      boosted = false; lastBoost = -1; st.pulsing = false;
    }
    wasShown = show;
    line.style.opacity = showLine ? '1' : '0';
    st.shown = show;
    // pulse at ~30 fps while pulsing, else check (and follow the camera) 5 times a second
    loop = 1; clock.after(show && st.pulsing ? 33 : 200, tick);
  }
  tick();

  // a click on the chalice while you may join: say what to do there
  /** @param {PointerEvent} e */
  const onDown = e => {
    if (e.button !== 0 || !canJoin()) return;
    const c = stage.project(0, 0, 20);
    if (Math.hypot(e.clientX - c.x, e.clientY - c.y) > T.clickRadiusPx) return;
    st.clicks++;
    line.textContent = 'The glowing arch facing you is your door. Move your spark (the light in your hand) into it to say you are ready, or press R.';
    lineUntil = clock.now() + T.clickMs;
  };
  addEventListener('pointerdown', onDown, true);
  // the pointer moved: pulse again for a moment (the stage is awake anyway while it moves)
  const onMove = () => { if (st.shown) pulseUntil = Math.max(pulseUntil, clock.now() + T.movePulseMs); };
  addEventListener('pointermove', onMove, { capture: true, passive: true });

  const offs = [
    bus.on('card:up', () => { cardUp = true; }),
    bus.on('card:down', () => { cardUp = false; }),
    bus.on('pot:chalice', (/** @type {any} */ d) => {
      if (d?.seat !== mySeat()) return;
      // one use per entry: 'on' can be sent more than once on the way in (pass 3 run), until an 'off'
      if (!d.on) { inside = false; return; }
      if (inside) return;
      inside = true;
      lineUntil = 0;
      uses++; st.uses = uses;
      try { localStorage.setItem(KEY, String(uses)); } catch { /* storage blocked */ }
    }),
  ];
  return {
    state: () => ({ ...st, tag: tag.style.opacity === '1', line: line.style.opacity === '1' }),
    /** tests: forget the uses */
    reset() { uses = 0; st.uses = 0; try { localStorage.removeItem(KEY); } catch { /* storage blocked */ } },
    els: { tag, line },
    dispose() { removeEventListener('pointerdown', onDown, true); removeEventListener('pointermove', onMove, true); for (const f of offs) f?.(); tag.remove(); line.remove(); void loop; },
  };
}
