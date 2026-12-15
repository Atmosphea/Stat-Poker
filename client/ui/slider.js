// @ts-check
/**
 * The slider box's bars, wired (b1-before.md item 8): Sound is the kit's master mute, Reflections
 * is the kit's reflection and environment-map setting (off by default, remembered), Cash out and
 * Sit out are told to the server and followed back from each snapshot.
 */
import { vc } from '../kit/debug.js';
import B1 from '../config/b1.js';

const get = (/** @type {string} */ k) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (/** @type {string} */ k, /** @type {string} */ v) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } };

/** @param {{stage: any, store: any, bus: any}} o */
export function wireSliders({ stage, store, bus }) {
  const slider = stage.table.slider;
  const sound = /** @type {any} */ (vc).sound;
  let applying = false;
  const set = (/** @type {string} */ bar, /** @type {boolean} */ on) => { applying = true; try { slider.set(bar, on); } finally { applying = false; } };

  // Sound: slide right = sound on = not muted
  set('sound', !sound.muted());
  // Reflections: off unless the visitor turned them on before
  const refl = get(B1.storage.reflections) === '1';
  set('reflections', refl);
  if (refl) stage.setReflections(true);

  /** @type {Record<string, boolean>} */ const shown = { sound: !sound.muted(), reflections: refl, cashOut: false, sitOut: false };
  /** @type {Set<(bar: string, on: boolean) => void>} */ const watchers = new Set();
  const effect = (/** @type {string} */ bar, /** @type {boolean} */ on) => {
    shown[bar] = on;
    if (bar === 'sound') sound.mute(!on);
    else if (bar === 'reflections') { put(B1.storage.reflections, on ? '1' : '0'); stage.setReflections(on); }
    else if ((bar === 'cashOut' || bar === 'sitOut') && store.connected) store.send('slider', { bar, on });
    bus.emit('b1:slider', { bar, on });
    for (const w of watchers) w(bar, on);
  };
  const off = slider.onToggle((/** @type {string} */ bar, /** @type {boolean} */ on) => {
    if (applying) return;
    effect(bar, on);
  });

  function follow() {
    const s = store.snap, me = store.me?.();
    if (!s) return;
    if (me) {
      set('cashOut', !!me.cashOut); set('sitOut', !!me.sittingOut);
      for (const [bar, on] of /** @type {const} */ ([['cashOut', !!me.cashOut], ['sitOut', !!me.sittingOut]])) if (shown[bar] !== on) { shown[bar] = on; for (const w of watchers) w(bar, on); }
    }
    slider.votes(s.cashOut?.yes ?? 0, s.cashOut?.needed ?? 0);
  }
  const offSnap = bus.on('net:snap', follow);
  follow();
  return {
    dispose() { off(); offSnap(); watchers.clear(); }, follow,
    /** WP-01 item 24: the HTML proxy bars call this; the 3D bar follows and the same effect runs */
    apply(/** @type {string} */ bar, /** @type {boolean} */ on) { set(bar, on); effect(bar, on); },
    /** the proxy bars follow the 3D box */
    watch(/** @type {(bar: string, on: boolean) => void} */ fn) { watchers.add(fn); return () => { watchers.delete(fn); }; },
    state: () => ({ ...shown }),
  };
}
