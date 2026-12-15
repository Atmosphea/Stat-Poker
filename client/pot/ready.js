// @ts-check
/**
 * Ready-up (b1-before.md item 9; flow.md state 5): click your open door or its light beam (or press
 * R, or use the HTML "Ready" proxy) and your spark leaves your gauntlet, climbs the Pot's spiral
 * (A4's `pot.spark.in`) and your door shuts. Click your shut door (or R again) to pull out: the door
 * opens, the spark spirals down and out (`pot.spark.out`), and the kit's catch brings it back to
 * your gauntlet; control returns only after the catch. Every seat's ready change, yours and the
 * others', is played from the snapshot, so a reconnect shows the same doors.
 *
 * WP-02 (lane P, items 44, 62, 63): the door is no longer clicked. Your spark flies into your door
 * (lane G) and pot/chalice-mode.js plays the entry and sends `ready`; this file then leaves your
 * seat's ride alone (`chalice.owns()`). Other seats' sparks get the same receiving entry. Pulling out
 * (R, or the server) sends your spark down the path and out of your door. R and the hidden "Ready"
 * button stay as the keyboard way in.
 */
import * as THREE from 'three';
import { emit, on } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import { fromTable } from '../../shared/layout.js';
import { TABLE } from '../../shared/config.js';
import { readyDiff } from '../ui/pure.js';
import { reducedMotion, announce } from '../ui/dom.js';
import B1 from '../config/b1.js';

const wait = (/** @type {number} */ ms) => new Promise(r => clock.after(ms, () => r(undefined)));
const KNUT_VALUE = (/** @type {any} */ c) => (c?.G ?? 0) * 493 + (c?.S ?? 0) * 29 + (c?.K ?? 0);

/** @param {{stage: any, store: any}} o */
export function createReady({ stage, store }) {
  const R = B1.ready;
  const pot = stage.pot;
  /** what the table shows per seat */
  /** @type {(boolean|undefined)[]} */ const shown = [];
  /** @type {Promise<any>[]} */ const chain = [];
  let busyMine = 0, control = true, lastSeats = 0;
  const fx = /** @type {HTMLElement|null} */ (stage.els?.fx ?? null);

  const setControl = (/** @type {boolean} */ on) => {
    if (control === on) return;
    control = on; document.body.dataset.sparkControl = on ? 'yours' : 'caught';
    emit('b1:control', { on });
  };
  const fade = (/** @type {number} */ o, /** @type {number} */ ms) => { if (fx) { fx.style.transition = `opacity ${reducedMotion() ? 80 : ms}ms linear`; fx.style.opacity = String(o); } };
  document.body.dataset.sparkControl = 'yours';

  /** @param {number} seat @param {() => Promise<any>} job */
  function queue(seat, job) {
    const p = (chain[seat] ?? Promise.resolve()).then(job).catch(e => console.error('ready', e));
    chain[seat] = p;
    return p;
  }

  /** @param {number} seat @param {boolean} instant */
  function goReady(seat, instant) {
    const mine = seat === stage.layout().you;
    shown[seat] = true;
    emit('b1:ready', { seat, on: true });
    const chalice = /** @type {any} */ (stage).chaliceMode;
    // WP-02: your spark already went in through your door (chalice mode owns the ride)
    if (mine && chalice?.owns?.()) return Promise.resolve();
    // WP-06 item 1 (check 3 #2, Q): nothing ever puts YOU in the chalice. Your server `ready` (set by Ante up) is
    // bookkeeping; your spark stays in your hand until you move it through your door yourself.
    if (mine && chalice) return Promise.resolve();
    // WP-02 item 62: every seat's spark is received by its arch (yours with the beat), then climbs
    if (chalice) return queue(seat, async () => { if (mine) busyMine++; await chalice.entry(seat); if (mine) busyMine--; });
    return queue(seat, async () => {
      if (mine) { busyMine++; fade(0, 160); }
      const ride = pot.spark.in(seat);
      if (!instant) await wait(260);
      const shut = Promise.all([pot.doors.set(seat, false), pot.beams.set(seat, false)]);
      await Promise.all([ride, shut]);
      if (mine) busyMine--;
    });
  }
  /** @param {number} seat */
  function goUnready(seat) {
    const mine = seat === stage.layout().you;
    shown[seat] = false;
    emit('b1:ready', { seat, on: false });
    const chalice = /** @type {any} */ (stage).chaliceMode;
    // WP-02 item 63: your spark leaves the chalice down the path and out of your door
    if (mine && chalice && (chalice.mode === 'on' || chalice.mode === 'entering')) return queue(seat, async () => { busyMine++; setControl(false); await chalice.leave('server'); busyMine--; setControl(true); });
    if (mine && chalice?.mode === 'leaving') return Promise.resolve();
    // WP-06 item 1: your spark never went in by itself, so there is nothing to bring out
    if (mine && chalice) return Promise.resolve();
    return queue(seat, async () => {
      if (mine) { busyMine++; setControl(false); }
      await Promise.all([pot.doors.set(seat, true), pot.beams.set(seat, true)]);
      await pot.spark.out(seat);
      if (mine) {
        // the kit's catch: the spark comes back to your gauntlet; control returns when it is caught
        fade(1, 260);
        await wait(reducedMotion() ? 120 : R.catchMs);
        busyMine--; setControl(true);
      }
    });
  }

  function reconcile() {
    const s = store.snap;
    if (!s) return;
    const seats = s.seats.map((/** @type {any} */ x) => (x && x.ready ? x : x ? { ...x, ready: false } : null));
    // a new table (another seat count): the Pot was rebuilt, so show what it should again
    if (s.n !== lastSeats) { lastSeats = s.n; for (let i = 0; i < 8; i++) shown[i] = false; chain.length = 0; }
    const live = s.state === 'waiting' || s.state === 'countdown' || (s.state === 'anteUp' && !!s.between); // pass 3: the ante step takes sparks too
    for (const d of readyDiff(shown, seats)) {
      if (!live && d.on) continue; // a hand is on: the sparks stay where the hand put them
      if (d.on) void goReady(d.seat, false); else void goUnready(d.seat);
    }
    // a hand began or ended: ready flags clear on the server, doors open for the next hand
    syncProxy();
  }

  // ── asking to ready or pull out ───────────────────────────────────────────────────────
  const eligible = () => {
    const s = store.snap, me = store.me();
    return !!(s && me && (s.state === 'waiting' || s.state === 'countdown' || (s.state === 'anteUp' && s.between && !me.ready)) && me.anted && me.picked && !me.sittingOut);
  };
  /** @returns {boolean} whether a request went out */
  function toggle() {
    const me = store.me();
    if (!eligible() || !control || busyMine > 0) return false;
    if (!me.ready && KNUT_VALUE(me.towers) <= 0) { announce('You have no coins left. Rebuy first.'); return false; }
    store.send(me.ready ? 'unready' : 'ready', {});
    return true;
  }

  const proxy = document.createElement('button');
  proxy.type = 'button'; proxy.className = 'sp-visually-hidden'; proxy.textContent = 'Ready';
  proxy.setAttribute('aria-pressed', 'false'); proxy.dataset.proxy = 'ready';
  proxy.setAttribute('aria-describedby', 'sp-ready-hint');
  const hint = document.createElement('span'); hint.id = 'sp-ready-hint'; hint.className = 'sp-visually-hidden'; hint.textContent = 'Press R, or this button, to ready up or pull out.';
  document.body.append(proxy, hint);
  proxy.addEventListener('click', () => toggle());
  function syncProxy() {
    const me = store.me();
    proxy.setAttribute('aria-pressed', String(!!me?.ready));
    proxy.disabled = !eligible();
    proxy.textContent = me?.ready ? 'Ready (pull out)' : 'Ready';
  }

  // ── the door and its beam as a click target ───────────────────────────────────────────
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3();
  /** @param {number} cx @param {number} cy @returns {'door'|'beam'|null} */
  function hitAt(cx, cy) {
    const L = stage.layout(), A = L.seats[L.you];
    if (!A) return null;
    const door = pot.anchors.door(L.you);
    if (door) {
      const p = stage.project(door.x, door.y, door.z);
      if (Math.hypot(p.x - cx, p.y - cy) <= R.doorHitPx) return 'door';
    }
    if (!shown[L.you] || !control) {
      const cam = stage.three.camera;
      ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      if (ray.ray.intersectPlane(plane, hit)) {
        const q = fromTable(A.axis, hit.x, hit.y);
        if (!shown[L.you] && q.d > TABLE.potR && q.d <= R.beamToCm && Math.abs(Math.atan2(q.lat, q.d)) <= R.beamHalfDeg * Math.PI / 180) return 'beam';
      }
    }
    return null;
  }
  let down = /** @type {{x: number, y: number}|null} */ (null);
  /** @param {PointerEvent} e */
  const onDown = e => { down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
  /** @param {PointerEvent} e */
  const onUp = e => {
    const d = down; down = null;
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
    if (/** @type {HTMLElement} */ (e.target)?.closest?.('.sp-paper, .sp-card, .vc-howto-layer, .vc-tour, button, input, select, summary')) return;
    if (document.body.classList.contains('vc-modal-open')) return;
    if (!eligible()) return;
    // WP-02 item 44: clicking the door no longer applies (the spark moves in); only without lane P's chalice mode
    if (!(/** @type {any} */ (stage).chaliceMode) && hitAt(e.clientX, e.clientY)) toggle();
  };
  /** @param {KeyboardEvent} e */
  const onKey = e => {
    if (e.key.toLowerCase() !== R.key || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = /** @type {HTMLElement|null} */ (e.target);
    if (t && (t.matches?.('input, textarea, select') || t.isContentEditable)) return;
    if (document.body.classList.contains('vc-modal-open')) return;
    if (toggle()) e.preventDefault();
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('keydown', onKey);

  const offs = [on('net:snap', reconcile)];
  // the Pot is rebuilt when the seat count changes: show every ready seat again
  const realSetSeats = stage.setSeats;
  stage.setSeats = (/** @type {number} */ n, /** @type {number} */ you) => {
    const r = realSetSeats(n, you);
    queueMicrotask(() => { lastSeats = -1; reconcile(); });
    return r;
  };
  reconcile();

  const api = {
    toggle, hitAt, shown: () => shown.slice(0, 8), control: () => control, busy: () => busyMine > 0,
    proxy,
    dispose() { for (const o of offs) o(); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('pointerup', onUp, true); window.removeEventListener('keydown', onKey); proxy.remove(); hint.remove(); stage.setSeats = realSetSeats; },
  };
  /** WP-02 lane P: chalice mode reads eligibility from here */
  /** @type {any} */ (stage).readyUp = api;
  return api;
}
