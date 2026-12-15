// @ts-check
/**
 * The table stage's tunables (lane F, stage 1). Every value says who asked for it. Shared numbers
 * (geometry, camera angles, timings) are in shared/config.js; the kit's own values stay in
 * client/kit/config/ (copied from the Valheim build, read by the kit modules).
 */
export default {
  /** Render on demand (global-rules.md "Render on demand"): the scene idles at 5 redraws a second. */
  idleRedrawMs: 200,
  /** …once nothing has moved for this long (the build's value, kit/config/render.js stage.idleAfterMs). */
  idleAfterMs: 600,
  /** Film grain 4% (decisions.md "Look and speed"). */
  grainOpacity: 0.04,
  /** Clear colour behind everything (a dark tavern), linear sRGB hex. */
  clearColor: '#0b0806',
  /**
   * Lights (herder kit f-foundation.md step 3): a warm key from above and behind your seat (your
   * seat is at −y), a hemisphere fill and a cool rim from the far side. Vectors point toward the light.
   */
  lights: {
    keyFrom: [-30, -70, 120],
    rimFrom: [60, 90, 40],
    keyIntensity: 2.6,
    fillIntensity: 0.32,
    rimIntensity: 0.6,
    /** half-size of the area the key's shadow covers (the star plus the slider boxes), cm */
    shadowExtent: { x: 95, y: 95 },
    /** WP-03 pass 3 (lane P, requests/wp03-g.md 1): the key's shadow camera is fitted to the layout's star
     *  (border + podium, up to `heightCm` for arms and the chalice) plus `padCm`, on every seat change;
     *  shadowExtent stays as the start-up value. Bias: −0.0005 (acne-free at the 55° view), normal bias 0.03. */
    shadowFit: { padCm: 12, heightCm: 45, podiumCm: 6, bias: -0.0005, normalBias: 0.03 },
  },
  /** Bloom only on the gauntlet (the build's BLOOM layer; global-rules.md via f-foundation.md step 3). */
  bloomOnlyGauntlet: true,
  /** Context loss: the table must be back within this (f-foundation.md acceptance). */
  restoreBudgetMs: 2000,
  /** The gauntlet's hover height over the mat, cm (the build hovers 4 cm over the board). */
  handTop: 0,
  /** The spark ring the gauntlet freezes at (shared TABLE.sparkRingR), with this much hysteresis, cm. */
  zoneGrowCm: 0,
  /** Performance budgets (global-rules.md "Performance"), checked by tools/perf.mjs. */
  budgets: { jsAvgMs: 6, jsWorstMs: 12, drawCalls: 180, gpuMB: 260, bodies: 60 },
};
