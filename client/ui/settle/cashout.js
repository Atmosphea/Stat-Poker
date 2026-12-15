// @ts-check
/**
 * The host's Force on the Cash out bar (lane B3, b3-show.md item 7).
 *
 * The bar itself is A4's slider box, wired by B1 (client/ui/slider.js): its gilded fill is yes votes
 * ÷ needed and it is engraved "2 / 4" (`table.slider.votes`). The server lets the host force the
 * cash out once a player has been gone 5 minutes (shared/flow.js FORCE_MS: the host turning Cash
 * out on then ends the game). Here: for the host only, once a seat has been disconnected that
 * long, a "Force" control shows by the slider box; it needs a 1 s hold (Space or Enter held, or the
 * mouse), then sends Cash out on.
 *
 * The bar's burned label reads "Force" while this shows (A4's `table.slider.label`, requests/b3.md 3);
 * the HTML control stays as the hold-to-force proxy (keyboard and screen readers).
 */

/** Seats gone at least `ms` (tracked from the snapshots' `connected`). @param {Map<number, number>} goneSince @param {number} now @param {number} ms */
export const longGone = (goneSince, now, ms) => [...goneSince].filter(([, t]) => now - t >= ms).map(([s]) => s);

/**
 * @param {{stage: any, store: any, cfg: any, emit: (n: string, d: any) => void, host: HTMLElement}} o
 */
export function createForce(o) {
  const C = o.cfg.cashOut;
  /** @type {Map<number, number>} seat → when it was first seen disconnected (ms, page clock) */
  const goneSince = new Map();
  /** @type {HTMLButtonElement|null} */ let btn = null;
  let holdAt = 0, raf = /** @type {any} */ (null), sent = false;
  const now = () => Date.now();

  function check() {
    const s = o.store.snap;
    if (!s) return;
    const t = now();
    (s.seats ?? []).forEach((/** @type {any} */ x, /** @type {number} */ i) => {
      if (x && !x.connected && x.anted) { if (!goneSince.has(i)) goneSince.set(i, t); } else goneSince.delete(i);
    });
    const host = o.store.seat !== null && s.host === o.store.seat;
    const live = ['waiting', 'countdown', 'hand', 'tally'].includes(s.state);
    const show = host && live && longGone(goneSince, t, C.forceAfterMs).length > 0;
    if (show && !btn) mount();
    if (!show && btn) unmount();
  }
  function mount() {
    btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'b3-force';
    btn.textContent = 'Force';
    btn.setAttribute('aria-label', 'Force the cash out: press and hold for one second');
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', cancel); btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start(); } });
    btn.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') cancel(); });
    o.host.append(btn);
    relabel('Force');
    o.emit('cashout:force', { state: 'shown' });
  }
  /** @param {string|null} t */
  function relabel(t) { try { o.stage?.table?.slider?.label?.('cashOut', t); } catch (e) { console.warn('[b3] slider label', e); } }
  function unmount() { cancel(); btn?.remove(); btn = null; sent = false; relabel(null); o.emit('cashout:force', { state: 'hidden' }); }
  function start() {
    if (!btn || holdAt) return;
    holdAt = now();
    o.emit('cashout:force', { state: 'hold' });
    const step = () => {
      if (!holdAt || !btn) return;
      const k = Math.min(1, (now() - holdAt) / C.holdMs);
      btn.style.setProperty('--b3-fill', `${Math.round(k * 100)}%`);
      if (k >= 1) { fire(); return; }
      raf = setTimeout(step, 33);
    };
    step();
  }
  function cancel() { holdAt = 0; clearTimeout(raf); btn?.style.setProperty('--b3-fill', '0%'); }
  function fire() {
    holdAt = 0;
    if (sent) return;
    sent = true;
    try { o.store.send('slider', { bar: 'cashOut', on: true }); } catch (e) { console.warn('[b3] force not sent', e); }
    o.emit('cashout:force', { state: 'sent' });
    if (btn) btn.textContent = 'Forced';
  }
  const off = o.store.on('net:snap', check);
  const timer = setInterval(check, 5000);
  check();
  return {
    shown: () => !!btn,
    /** tests: pretend seat went away `ms` ago @param {number} seat @param {number} ms */
    pretendGone(seat, ms) { goneSince.set(seat, now() - ms); check(); },
    check,
    dispose() { off?.(); clearInterval(timer); unmount(); },
  };
}
