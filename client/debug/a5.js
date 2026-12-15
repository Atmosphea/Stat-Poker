// @ts-check
// Lane A5's debug hooks, put on window.__vc.lanes.a5 by client/main.js. Owned by lane A5.
//   materials        the module (mat, background, deboss, wash, foldFill, restore)
//   memory()         GPU bytes of the current mat and background (the images actually uploaded)
//   freeze(t)        hold the materials' clock at t ms (null = live), for pixel comparisons
//   state(), notes   per-seat deboss/wash/fold state; where each texture set came from
import materials, { memory, debug } from '../materials/index.js';
import { vc } from '../kit/debug.js';

export default {
  materials,
  memory,
  freeze: debug.freeze,
  state: debug.state,
  notes: debug.notes,
  sets: debug.sets,
  debossStats: () => debug.deboss()?.stats ?? null,
  /**
   * Draw a frame and read a screen rect (client px) in the same task: [r, g, b] per pixel, row by
   * row from the top. @param {{x: number, y: number, w: number, h: number}} r
   */
  readRect(r) {
    const st = /** @type {any} */ (vc).stage;
    const gl = st.three.renderer.getContext(), pr = st.three.renderer.getPixelRatio();
    st.renderNow();
    const x = Math.round(r.x * pr), w = Math.round(r.w * pr), h = Math.round(r.h * pr);
    const y = Math.round(st.three.renderer.domElement.height - (r.y * pr) - h);
    const buf = new Uint8Array(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const out = [];
    for (let row = h - 1; row >= 0; row--) for (let col = 0; col < w; col++) { const i = (row * w + col) * 4; out.push([buf[i], buf[i + 1], buf[i + 2]]); }
    return { w, h, px: out };
  },
};
