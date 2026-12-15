// @ts-check
/**
 * The HTML side of lane B2 (global-rules.md Accessibility: every 3D control has an HTML proxy):
 *
 *   live region      "Your turn: call 1 S 4 K or more", actions and the pot, read out politely
 *   proxies          focusable buttons laid over your towers, the check button, fold and all in; Tab
 *                    moves through them, Space or Enter acts, Up / Down set a tower's count
 *   rebuy paper      the prompt between hands when you are out of coins (Sit out is a slider bar)
 *
 * Nothing here knows the rules: play.js hands it labels and handlers.
 */
import { burnAway } from '../kit/surfaces/burn-away.js';

const CSS = `
.b2-live{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.b2-proxies{position:absolute;inset:0;pointer-events:none}
.b2-proxy{position:absolute;transform:translate(-50%,-50%);min-width:34px;min-height:34px;padding:0;margin:0;border:0;border-radius:50%;background:transparent;color:transparent;font:0/0 serif;opacity:.01;pointer-events:none;outline:none}
.b2-proxy:focus-visible{opacity:1;box-shadow:0 0 0 2px #ffcf7a,0 0 14px 4px rgba(255,170,60,.7);background:rgba(255,200,100,.12)}
.b2-proxy[data-kind=tower]{border-radius:8px;min-width:30px;min-height:46px}
.b2-proxy .b2-tip{position:absolute;left:50%;bottom:calc(100% + 6px);transform:translateX(-50%);white-space:nowrap;font:16px/1.2 "IM Fell English",Georgia,serif;color:#fff2d0;background:rgba(30,18,8,.9);padding:3px 9px;border-radius:5px;opacity:0}
.b2-proxy:focus-visible .b2-tip{opacity:1}
.b2-paper{position:absolute;left:50%;bottom:19%;transform:translateX(-50%) rotate(-.6deg);width:min(420px,86vw);padding:22px 26px 20px;pointer-events:auto;color:#3a2410;text-align:center;
  font:18px/1.35 "IM Fell English",Georgia,serif;background:radial-gradient(120% 140% at 30% 20%,#f4e6c4,#e5cf9d 70%,#d4b97f);box-shadow:0 14px 40px rgba(0,0,0,.55),inset 0 0 40px rgba(120,80,30,.35);border-radius:3px}
.b2-paper h2{margin:0 0 6px;font:26px/1.1 "Grenze Gotisch","IM Fell English",serif;color:#5a2410}
.b2-paper p{margin:4px 0 14px}
.b2-paper button{font:18px "IM Fell English SC","IM Fell English",serif;margin:0 6px;padding:7px 18px;border:2px solid #6b3a14;background:#f0dba8;color:#4a2208;border-radius:3px;cursor:pointer}
.b2-paper button:hover,.b2-paper button:focus-visible{background:#ffe9b0;outline:2px solid #ff8a2a}
.b2-hold{position:absolute;pointer-events:none;transform:translate(-50%,-50%)}
`;

/** @param {HTMLElement} host #float */
export function createUi(host) {
  if (!document.getElementById('b2-style')) {
    const st = document.createElement('style'); st.id = 'b2-style'; st.textContent = CSS; document.head.append(st);
  }
  const live = document.createElement('div');
  live.className = 'b2-live'; live.id = 'b2-live';
  live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true');
  const proxies = document.createElement('div');
  proxies.className = 'b2-proxies'; proxies.id = 'b2-proxies';
  proxies.setAttribute('role', 'group'); proxies.setAttribute('aria-label', 'Your coins and betting buttons');
  host.append(live, proxies);
  /** @type {Map<string, HTMLButtonElement>} */ const byId = new Map();
  let lastText = '', lastAt = 0;

  return {
    live, proxies,
    /** Say something (an identical line within a second is dropped). @param {string} text */
    say(text) {
      const now = performance.now();
      if (text === lastText && now - lastAt < 1000) return;
      lastText = text; lastAt = now;
      live.textContent = '';
      // a fresh text node each time so a screen reader repeats a repeated line
      setTimeout(() => { live.textContent = text; }, 30);
    },
    /**
     * A proxy button. `id` is stable (`tower:0`, `check`, `fold`, `allIn`, `rebuy`); update its label and place.
     * @param {string} id @param {'tower'|'check'|'fold'|'allIn'} kind
     */
    proxy(id, kind) {
      let b = byId.get(id);
      if (!b) {
        b = document.createElement('button'); b.type = 'button'; b.className = 'b2-proxy'; b.dataset.kind = kind; b.dataset.id = id;
        const tip = document.createElement('span'); tip.className = 'b2-tip'; tip.setAttribute('aria-hidden', 'true');
        b.append(tip);
        proxies.append(b); byId.set(id, b);
      }
      return b;
    },
    /** @param {string} id @param {string} label @param {{x: number, y: number} | null} at client px */
    setProxy(id, label, at) {
      const b = byId.get(id); if (!b) return;
      b.setAttribute('aria-label', label);
      const tip = b.querySelector('.b2-tip'); if (tip && tip.textContent !== label) tip.textContent = label;
      if (at) { b.style.left = at.x + 'px'; b.style.top = at.y + 'px'; b.hidden = false; } else b.hidden = true;
    },
    /** @param {string} id */
    dropProxy(id) { const b = byId.get(id); if (b) { b.remove(); byId.delete(id); } },
    proxyIds: () => [...byId.keys()],
    /** keep the DOM order = Tab order @param {string[]} order */
    order(order) {
      // moving a focused button in the DOM drops its focus, so only touch the DOM when the order really differs
      const want = order.map(id => byId.get(id)).filter(Boolean);
      const have = [...proxies.children].filter(c => want.includes(/** @type {any} */ (c)));
      if (want.length === have.length && want.every((b, i) => b === have[i])) return;
      for (const b of want) if (b) proxies.append(b);
    },
    /**
     * The rebuy paper. Returns {close(burn)}; `onRebuy` and `onSitOut` are called by its buttons.
     * @param {{title: string, text: string, rebuy: string, onRebuy: () => void, onSitOut: () => void, reduced?: boolean}} o
     */
    rebuyPaper(o) {
      const el = document.createElement('div');
      el.className = 'b2-paper'; el.id = 'b2-rebuy'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', o.title);
      el.innerHTML = '<h2></h2><p></p><div class="b2-row"><button type="button" data-a="rebuy"></button><button type="button" data-a="sit">Sit out</button></div>';
      /** @type {HTMLElement} */ (el.querySelector('h2')).textContent = o.title;
      /** @type {HTMLElement} */ (el.querySelector('p')).textContent = o.text;
      /** @type {HTMLElement} */ (el.querySelector('[data-a=rebuy]')).textContent = o.rebuy;
      el.querySelector('[data-a=rebuy]')?.addEventListener('click', () => o.onRebuy());
      el.querySelector('[data-a=sit]')?.addEventListener('click', () => o.onSitOut());
      host.append(el);
      let closed = false;
      return {
        el,
        /** @param {boolean} burn burn away like the ante-up prompt */
        close(burn = true) {
          if (closed) return; closed = true;
          if (!burn) { el.remove(); return; }
          try {
            const { done } = burnAway({ host, sheet: el, face: (src) => { const c = /** @type {HTMLElement} */ (src.cloneNode(true)); c.inert = true; c.setAttribute('aria-hidden', 'true'); c.style.left = '0'; c.style.top = '0'; c.style.bottom = 'auto'; c.style.transform = 'none'; return c; }, reduced: o.reduced, seed: 'b2-rebuy' });
            el.style.visibility = 'hidden';
            done.then(() => el.remove(), () => el.remove());
          } catch { el.remove(); }
        },
      };
    },
    dispose() { live.remove(); proxies.remove(); document.getElementById('b2-rebuy')?.remove(); },
  };
}
