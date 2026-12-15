// @ts-check
/**
 * The showdown's verdict over the chalice (WP-05 item 96; lane P). the owner: "the chalice dramatically
 * reveals the highest number".
 *
 * A DOM layer over the bowl (no draw calls): the stat's name small, then the highest number slams in
 * big and gold out of a white flash (scale 2.6 → 1, blur off), a light burst behind it, the winner's name
 * under it. It holds, then rises and fades. The scene gives a short exposure / bloom kick at the slam
 * (`kick`, from the caller). Each number read during the strikes can float up from its seat too (`read`).
 */

const CSS = `
.r2p-verdict { position: fixed; z-index: 31; pointer-events: none; transform: translate(-50%, -100%); text-align: center; white-space: nowrap; }
.r2p-verdict .v-stat { font: italic 600 18px/1.1 'IM Fell English', Georgia, serif; color: #f3dfb8; text-shadow: 0 1px 2px #000, 0 0 10px #000; opacity: 0; transition: opacity 260ms ease; }
.r2p-verdict .v-num { font: 700 92px/0.95 'Grenze Gotisch', Georgia, serif; letter-spacing: 0.02em;
  background: linear-gradient(180deg, #fffbe6 0%, #ffe08a 38%, #e0a43a 70%, #9a6216 100%); -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 0 14px rgba(255, 196, 90, 0.85)) drop-shadow(0 3px 2px rgba(0, 0, 0, 0.8)); opacity: 0; transform: scale(2.6); }
.r2p-verdict .v-who { font: 600 20px/1.2 'IM Fell English', Georgia, serif; color: #ffe7b8; text-shadow: 0 1px 2px #000, 0 0 12px #000; opacity: 0; transition: opacity 320ms ease 260ms; }
.r2p-verdict .v-burst { position: absolute; left: 50%; top: 58%; width: 420px; height: 420px; margin: -210px 0 0 -210px; border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 250, 225, 0.95) 0%, rgba(255, 205, 110, 0.55) 22%, rgba(255, 150, 40, 0.18) 45%, rgba(255, 140, 30, 0) 68%); opacity: 0; transform: scale(0.2); z-index: -1; }
.r2p-verdict.v-on .v-stat { opacity: 1; }
.r2p-verdict.v-slam .v-num { animation: r2p-slam 620ms cubic-bezier(.2,.9,.25,1) forwards; }
.r2p-verdict.v-slam .v-burst { animation: r2p-burst 900ms ease-out forwards; }
.r2p-verdict.v-slam .v-who { opacity: 1; }
.r2p-verdict.v-out { transition: opacity 600ms ease, transform 600ms ease; opacity: 0; transform: translate(-50%, calc(-100% - 40px)); }
@keyframes r2p-slam { 0% { opacity: 0; transform: scale(2.6); filter: blur(10px) brightness(3); } 35% { opacity: 1; } 70% { transform: scale(0.94); filter: blur(0) brightness(1.4) drop-shadow(0 0 22px rgba(255,196,90,1)); } 100% { opacity: 1; transform: scale(1); } }
@keyframes r2p-burst { 0% { opacity: 0; transform: scale(0.2); } 25% { opacity: 1; } 100% { opacity: 0; transform: scale(1.6); } }
.r2p-read { position: fixed; z-index: 31; pointer-events: none; transform: translate(-50%, -50%); font: 700 40px/1 'Grenze Gotisch', Georgia, serif; color: #fff0c8;
  text-shadow: 0 0 10px rgba(255, 170, 60, 0.95), 0 0 24px rgba(255, 120, 20, 0.6), 0 2px 2px #000; animation: r2p-read 1500ms ease-out forwards; white-space: nowrap; }
@keyframes r2p-read { 0% { opacity: 0; transform: translate(-50%, -30%) scale(0.6); } 15% { opacity: 1; transform: translate(-50%, -50%) scale(1.15); } 30% { transform: translate(-50%, -50%) scale(1); } 75% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -110%) scale(1); } }
`;

/**
 * @param {{parent?: HTMLElement, at: () => {x: number, y: number}, reduced?: boolean}} o  at: the chalice's top on screen (px)
 */
export function createVerdict(o) {
  if (!document.querySelector('style[data-r2p="verdict"]')) {
    const st = document.createElement('style'); st.dataset.r2p = 'verdict'; st.textContent = CSS; document.head.append(st);
  }
  const host = o.parent ?? document.body;
  /** @type {HTMLElement|null} */ let el = null;
  /** @type {{at: number, what: string, text?: string}[]} */ const log = [];
  const note = (/** @type {string} */ what, /** @type {string} */ text = '') => { log.push({ at: Math.round(performance.now()), what, text }); if (log.length > 30) log.shift(); };
  const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));
  return {
    /**
     * A value read off a seat by its strike: it pops up there and floats off.
     * @param {{x: number, y: number}} px @param {string} text
     */
    read(px, text) {
      const r = document.createElement('div');
      r.className = 'r2p-read'; r.textContent = text;
      Object.assign(r.style, { left: `${Math.round(px.x)}px`, top: `${Math.round(px.y)}px` });
      if (o.reduced) r.style.animationDuration = '1ms';
      host.append(r);
      note('read', text);
      setTimeout(() => r.remove(), 1600);
    },
    /**
     * The verdict: the stat, then the number slams in over the chalice with the winner under it.
     * @param {{stat: string, number: string, who: string, holdMs?: number}} d
     * @param {() => void} [onSlam]  the moment the number lands (the scene's kick, the sound)
     */
    async show(d, onSlam) {
      this.clear();
      const v = document.createElement('div');
      v.className = 'r2p-verdict';
      v.setAttribute('role', 'status');
      const burst = document.createElement('div'); burst.className = 'v-burst';
      const st = document.createElement('div'); st.className = 'v-stat'; st.textContent = d.stat;
      const num = document.createElement('div'); num.className = 'v-num'; num.textContent = d.number;
      const who = document.createElement('div'); who.className = 'v-who'; who.textContent = d.who;
      v.append(burst, st, num, who);
      const p = o.at();
      // above the chalice's top, never off the top of the screen
      Object.assign(v.style, { left: `${Math.round(p.x)}px`, top: `${Math.round(Math.max(170, p.y - 44))}px` });
      if (d.number.length > 6) num.style.fontSize = '70px';
      host.append(v); el = v;
      note('show', d.number);
      void v.offsetWidth;
      v.classList.add('v-on');
      await wait(o.reduced ? 0 : 380);
      v.classList.add('v-slam');
      note('slam', d.number);
      onSlam?.();
      await wait(d.holdMs ?? 1900);
      v.classList.add('v-out');
      await wait(o.reduced ? 0 : 620);
      if (el === v) { v.remove(); el = null; }
    },
    clear() { el?.remove(); el = null; },
    get el() { return el; },
    state: () => ({ shown: !!el, text: el?.querySelector('.v-num')?.textContent ?? null, log: log.slice(-12) }),
    dispose() { el?.remove(); },
  };
}
