// @ts-check
// Lane A5's tunable numbers, merged by client/config/index.js as `config.lanes.a5`. Owned by lane A5.
// Every value gets a comment saying who asked for it (global-rules.md "Config for numbers").
// "the owner" = table.md / assets.md; "A5" = this lane's own tuning, recorded in decisions/a5.md.

export default {
  /** the owner (2026-11-20): "code recreations, not real photos". false = every mat and background is
   * drawn in code; the Assetz pictures are reference only. true = the processed photos in
   * assets/build/ (lox, marble) for comparison. */
  photoTextures: false,
  /** procedural texture size (px, square, tiling). A5: 512 over an 18 cm repeat is ~28 px/cm, past
   * what the default camera resolves (~7 px/cm); a set is ~4 MB (budget 48 MB, assets.md) and draws
   * in ~0.2 s on the main thread (1,024 took 0.3–0.9 s) */
  texPx: 512,
  /** A5: in Node (unit tests) the procedural maps are drawn small; the browser draws `texPx` */
  texPxHeadless: 64,

  /** Per-mat look (the owner, table.md "Mats and backgrounds"; numbers A5) */
  mats: {
    velvet: {
      /** cm of mat per texture repeat */
      tileCm: 18,
      /** HSL of the host's hue: saturation and lightness (the owner: hue from the host) */
      sat: 0.62, light: 0.16,
      /** the owner: sheen 1.0, sheen roughness 0.45 */
      sheen: 1.0, sheenRoughness: 0.45,
      roughness: 0.92,
      normalScale: 0.55,
      /** A5: pile direction: how much the sheen follows the brushed pile (0–1) */
      pile: 0.35,
      /** A5: low-frequency crease and pile-shading strength */
      creases: 0.5,
    },
    lox: {
      tileCm: 22,
      /** A5: the Assetz crop is 128 px, so a fine hair-scale noise is added at this many cm per repeat */
      hairCm: 1.6,
      hairStrength: 0.35,
      tint: '#ffffff',
      /** the owner: hair-direction sheen, slightly glossy tips */
      sheen: 0.55, sheenRoughness: 0.35, sheenColor: '#d9a070',
      roughness: 0.8,
      normalScale: 0.9,
      pile: 0.6,
      creases: 0.25,
    },
    jute: {
      tileCm: 9,
      /** the owner: woven normal, matte (no Assetz file: procedural weave, questions/a5.md) */
      tint: '#8c2a20',
      sheen: 0.12, sheenRoughness: 0.8, sheenColor: '#c06050',
      roughness: 0.96,
      normalScale: 1.1,
      pile: 0,
      creases: 0.2,
    },
    paper: {
      /** the kit paper's texture covers 48 cm */
      tileCm: 48,
      /** the owner: fibres and creases (the build's paper) */
      tint: '#ffffff',
      sheen: 0, sheenRoughness: 1, sheenColor: '#000000',
      roughness: 0.85,
      normalScale: 0.9,
      pile: 0,
      creases: 0.6,
    },
  },

  /**
   * The pressed area per mat (the owner, table.md Deboss table):
   * darken: albedo darker; sheenDown: sheen reduced; normalGain: normal from the height edges ×;
   * edgeOnly: shading only at the edges (blind deboss); gloss: a glossy streak along the press;
   * smooth: roughness/normal-map flattened (0–1).
   */
  deboss: {
    velvet: { darken: 0.18, sheenDown: 0.6, normalGain: 1.2, edgeOnly: 0, gloss: 0, smooth: 0.5 },
    lox: { darken: 0.15, sheenDown: 0.3, normalGain: 1.0, edgeOnly: 0, gloss: 0.55, smooth: 0.6 },
    jute: { darken: 0.12, sheenDown: 0.3, normalGain: 0.9, edgeOnly: 0, gloss: 0, smooth: 0.75 },
    paper: { darken: 0.06, sheenDown: 0, normalGain: 0.8, edgeOnly: 1, gloss: 0, smooth: 0.3 },
  },

  /** Deboss panels (the owner, table.md Deboss: 512 × 160 per installation; press 600 ms, lift 500 ms) */
  panel: {
    /** A5: the stat name's and the number's share of the panel height */
    nameFrac: 0.3,
    numberFrac: 0.56,
    /** A5: text fonts (the owner: IM Fell English SC for numbers, Grenze Gotisch for the stat name) */
    numberFont: '"IM Fell English SC", Georgia, serif',
    nameFont: '700 {px}px "Grenze Gotisch", serif',
    /** A5: the pressed shoulder's width in panel px (the SDF shapes a soft fabric edge) */
    shoulderPx: 7,
    /** lane Z (perf, draw calls): the jump flood starts at this step (px). The shape reads distances up to
     *  1.5 × shoulderPx (10.5 px); a 16 px start reaches 31 px, so 5 passes instead of 9, same pixels */
    floodStartPx: 16,
    /** lane Z (perf, draw calls): deboss layers drawn per frame (7 draw calls each); 8 presses take 8 frames */
    perFrame: 1,
    /** A5: depth of the press in cm-ish normal units (how strongly the edges bend the normal) */
    depth: 0.35,
    /** A5: the press wave's soft front (0–1 of the panel's half-diagonal) */
    pressSoft: 0.25,
    /** A5: hidden panels: inset from the panel edge (0–1), corner radius, curl noise scale and speed */
    hiddenInset: 0.06,
    hiddenRadius: 0.22,
    hiddenScale: 3.2,
    hiddenSpeed: 0.00018,
    /** A5: the hidden panel's swirl fills this much of the depth */
    hiddenDepth: 0.75,
  },

  /** Washes (the owner, table.md: green rises 600, holds 1,200, fades 800; raise: orange 250 → green over 900; fold: red 300, fades 1,400) */
  wash: {
    greenRiseMs: 600, greenHoldMs: 1200, greenFadeMs: 800,
    orangeFlashMs: 250, orangeBleedMs: 900,
    redFlashMs: 300, redFadeMs: 1400,
    /** A5: colours (linear-ish sRGB hex) and glow strength */
    green: '#2cff7a', orange: '#ff7a1a', red: '#ff2a1e', gold: '#ffc94a',
    glow: 0.55,
    /** A5: how much the wash also tints the cloth itself */
    tint: 0.85,
    /** A5: the smoke inside the wash (noise scale per cm, speed) */
    smokeScale: 0.09, smokeSpeed: 0.00025,
  },

  /** The fold ring's ink fill (the owner, table.md Fold: an ink ring fills while held 0.6 s) */
  foldInk: { color: '#120a14', band: 0.75, wet: 0.35 },

  /** Shared channels (the owner, table.md "one mat shader with shared channels") */
  channels: {
    /** A5: the cloth tucks under the gilded border: shade and pile compression within this many cm */
    borderCm: 1.2, borderShade: 0.35,
    /** A5: the cloth dips beside the brass dividers */
    dividerCm: 0.7, dividerShade: 0.25,
    /** A5: ring emboss in the mat shader. A4's buttons.js already draws the check/fold rings as
     * geometry (raised, gilt at 3% opacity), so the shader's own ring channel is off (0). */
    ringEmboss: 0, ringGild: 0.03,
  },

  /** Backgrounds (the owner, table.md) */
  backgrounds: {
    marble: {
      /** cm per repeat of the procedural stone */
      tileCm: 70,
      roughness: 0.42, normalScale: 0.6,
      /** the owner (2026-11-20): stone with slight chips, a soft churning of white in the black, waving
       * slowly. Churn: noise scale per cm, strength, speed (per ms), and the stone's sway in cm (A5) */
      churnScale: 0.016, churnStrength: 0.55, churnSpeed: 0.00004, waveCm: 0.35, veinColor: '#eef0f2',
    },
    wood: {
      /** the kit desk plank shader over the whole background plane */
      plankLengthCm: 420, plankWidthCm: 320,
    },
  },

  /** Checker stage 3, item 22 (GPU 272.6 MB vs 260): the Paper mat reads its own copy of the kit
   * paper sheet at this scale (2048 × 1152 → 1024 × 576: ~12 px/cm on the mat, the default camera
   * resolves ~7), and the full-size kit sheet (27 MB with mips) is released once nothing else in
   * the scene draws it (the veil and the HTML sheets already read it back at startup). A5. */
  paperCopy: { enabled: true, scale: 0.5, releaseKit: true },

  /** Budgets (assets.md "GPU memory budget") */
  budget: { matMB: 48, backgroundMB: 24, matPlusBackgroundMB: 72, debossMB: 8 },
};
