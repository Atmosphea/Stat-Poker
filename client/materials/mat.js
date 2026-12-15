// @ts-check
/**
 * The mat shader (the owner, table.md "Mats and backgrounds": one shader, shared channels; switching
 * mats swaps its base maps and response values). Lane A5.
 *
 * It is three's MeshPhysicalMaterial (lights, shadows, sheen, the environment) with these
 * chunks replaced in onBeforeCompile:
 *
 *   map / roughness / normal   the base maps, read at table cm / tileCm (so every mat tiles at its
 *                              own scale whatever the geometry's uv); `uMirror` reads a
 *                              non-tiling sheet (the kit's paper) mirrored, so it tiles with no seam
 *   channels                   the cloth tucked under the gilded border, dipping beside the brass
 *                              dividers, the check and fold ring emboss (gilded at 3 %; off when
 *                              A4's ring geometry draws it), the fold ring's ink fill
 *   deboss                     one 512 × 160 height layer per seat (client/deboss/), or the
 *                              hidden swirl, pressed from the centre out; per-mat response
 *   wash                       per seat: the kit's watercolour wash mask sweeping out from the
 *                              spark ring, glowing smoke in the wash colour
 *
 * The geometry is the flat star in table cm (z up) and A4's ring ridges; `position` is read as
 * table cm, so the same material works on both. Seat data are uniform arrays shared by every
 * mat (state survives a mat swap).
 */
import * as THREE from 'three';
import A5 from '../config/a5.js';
import { TABLE } from '../../shared/config.js';
import R2P from '../config/r2p.js';

export const MAX_SEATS = 8;

/** Uniforms shared by every mat material (the table's state). */
export const shared = {
  uDebTex: { value: /** @type {THREE.Texture | null} */ (null) },
  uDebOn: { value: 0 },
  uDebRect: { value: Array.from({ length: MAX_SEATS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uDebAnim: { value: Array.from({ length: MAX_SEATS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uDebSize: { value: new THREE.Vector2(TABLE.anchors.deboss.w, TABLE.anchors.deboss.h) },
  uHidden: { value: new THREE.Vector4(A5.panel.hiddenInset, A5.panel.hiddenRadius, A5.panel.hiddenScale, A5.panel.hiddenDepth) },
  uWashCol: { value: Array.from({ length: MAX_SEATS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uWashFront: { value: new Array(MAX_SEATS).fill(0) },
  uWashMask: { value: /** @type {THREE.Texture | null} */ (null) },
  uWashHasMask: { value: 0 },
  uWashLook: { value: new THREE.Vector4(A5.wash.glow, A5.wash.tint, A5.wash.smokeScale, A5.wash.smokeSpeed) },
  uFold: { value: Array.from({ length: MAX_SEATS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uCheck: { value: Array.from({ length: MAX_SEATS }, () => new THREE.Vector3(0, 0, 0)) },
  uFoldInk: { value: new THREE.Vector4(0, 0, 0, A5.foldInk.band) },
  uSeatAxis: { value: new Array(MAX_SEATS).fill(0) },
  uStar: { value: new THREE.Vector4(0, TABLE.pointR, TABLE.valleyR, TABLE.borderCm) },
  uChan: { value: new THREE.Vector4(A5.channels.borderCm, A5.channels.borderShade, A5.channels.dividerCm, A5.channels.dividerShade) },
  uChan2: { value: new THREE.Vector4(A5.channels.ringEmboss, A5.channels.ringGild, TABLE.sparkRingR, A5.foldInk.wet) },
  uTime: { value: 0 },
  /** WP-01 item 15 (lane R1-S): the drawn stat's name carved big around the chalice, layer 8 of uDebTex.
   *  x = press front 0–1, y = depth 0–1, z = band r0 (cm), w = band r1 (cm) */
  uNameAnim: { value: new THREE.Vector4(0, 0, 16.5, 30.5) },
  /** x = share of each section's arc used, y = normal strength, z = press softness */
  uNameLook: { value: new THREE.Vector4(0.86, 0.55, 0.25, 0) },
  /** WP-03 (lane P, I-12): the name's own height map (R8) and its box: x = width cm, y = height cm, z/w = used share of the map */
  uNameTex: { value: /** @type {THREE.Texture | null} */ (null) },
  uNameBox: { value: new THREE.Vector4(30, 12, 1, 1) },
  /** WP-03 (lane P, I-10): washes are a rim tint round each section: x = rim width cm, y = inner fill */
  // z = your seat; w = your own section's rim width share (it is nearest the camera, so a 4.5 cm rim there
  // reads twice as wide on screen and its glow blooms over the whole section: WP-04 item 5)
  uWashRim: { value: new THREE.Vector4(R2P.washRim.widthCm, R2P.washRim.fill, 0, R2P.washRim.ownWidth) },
};
{
  const ink = new THREE.Color(A5.foldInk.color);
  shared.uFoldInk.value.set(ink.r, ink.g, ink.b, A5.foldInk.band);
}

const VERT_HEAD = /* glsl */ `
varying vec3 vMatPos;
varying vec3 vMatT;
varying vec3 vMatB;
`;
const VERT_BODY = /* glsl */ `
vMatPos = position;
vMatT = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
vMatB = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
`;

const FRAG_HEAD = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uDebTex;
uniform float uDebOn;
uniform vec4 uDebRect[${MAX_SEATS}];
uniform vec4 uDebAnim[${MAX_SEATS}];
uniform vec2 uDebSize;
uniform vec4 uDebLook;
uniform vec4 uDebLook2;
uniform vec4 uHidden;
uniform vec4 uWashCol[${MAX_SEATS}];
uniform float uWashFront[${MAX_SEATS}];
uniform sampler2D uWashMask;
uniform float uWashHasMask;
uniform vec4 uWashLook;
uniform vec4 uFold[${MAX_SEATS}];
uniform vec3 uCheck[${MAX_SEATS}];
uniform vec4 uFoldInk;
uniform float uSeatAxis[${MAX_SEATS}];
uniform vec4 uStar;
uniform vec4 uChan;
uniform vec4 uChan2;
uniform float uTime;
uniform vec4 uNameAnim;
uniform vec4 uNameLook;
uniform sampler2D uNameTex;
uniform vec4 uNameBox;
uniform vec4 uWashRim;
uniform vec4 uMatTile;   // cm per repeat x, y; mirror (0/1); mirror crop
uniform vec4 uMatLook;   // pile, creases, hair strength, hair cm
uniform vec4 uMatLook2;  // tint rgb, -
varying vec3 vMatPos;
varying vec3 vMatT;
varying vec3 vMatB;

float aHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float aNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(aHash(i), aHash(i + vec2(1.0, 0.0)), u.x), mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float aFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * aNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }
vec2 aCurl(vec2 p) {
  float e = 0.08;
  float n1 = aFbm(p + vec2(0.0, e)), n2 = aFbm(p - vec2(0.0, e)), n3 = aFbm(p + vec2(e, 0.0)), n4 = aFbm(p - vec2(e, 0.0));
  return vec2(n1 - n2, n4 - n3) / (2.0 * e);
}

// the base maps at table cm: plain repeat, or a mirrored crop of a sheet that does not tile
vec2 aMirrorSign;
vec2 aBaseUv(vec2 p) {
  vec2 uv = p / uMatTile.xy;
  aMirrorSign = vec2(1.0);
  if (uMatTile.z > 0.5) {
    vec2 cell = floor(uv);
    vec2 f = uv - cell;
    vec2 odd = mod(cell, 2.0);
    f = mix(f, 1.0 - f, odd);
    aMirrorSign = 1.0 - 2.0 * odd;
    uv = uMatTile.w + (1.0 - 2.0 * uMatTile.w) * f;
  }
  return uv;
}

// which seat's wedge a table point is in, and the point in that seat's frame
int aSeat;
float aD, aLat, aPhi;
vec2 aAxis, aLatV;
void aFindSeat(vec2 p) {
  float th = atan(p.y, p.x);
  int n = int(uStar.x + 0.5);
  float best = 10.0; aSeat = 0;
  for (int i = 0; i < ${MAX_SEATS}; i++) {
    if (i >= n) break;
    float d = th - uSeatAxis[i];
    d = abs(atan(sin(d), cos(d)));
    if (d < best) { best = d; aSeat = i; }
  }
  float a = uSeatAxis[aSeat];
  aAxis = vec2(cos(a), sin(a)); aLatV = vec2(-aAxis.y, aAxis.x);
  aD = dot(p, aAxis); aLat = dot(p, aLatV); aPhi = atan(aLat, aD);
}

// the shared state each chunk reads
float aDebH;        // pressed amount 0-1 (deboss)
vec2 aDebG;         // its gradient, table cm (height in cm)
float aDebEdge;     // edge strength (for blind deboss)
float aChanH;       // channel height (cm), turned into normals with screen derivatives
float aShade;       // multiplier on albedo from the channels
float aInk;         // fold ink cover 0-1
vec4 aWash;         // rgb, strength (already masked)
float aGild;        // ring gilding 0-1
float aNameRim;     // WP-03: the carved name's lit rim 0-1
float aEdge;        // WP-03: distance (cm) to this section's nearest edge (outline, divider, spark ring)

void aComputeShared() {
  aDebH = 0.0; aDebG = vec2(0.0); aDebEdge = 0.0; aChanH = 0.0; aShade = 1.0; aInk = 0.0; aWash = vec4(0.0); aGild = 0.0; aNameRim = 0.0; aEdge = 1e3;
  vec2 p = vMatPos.xy;
  if (uStar.x < 1.5) return;
  aFindSeat(p);
  float r = length(p);
  float h = 3.14159265 / uStar.x;

  // ── border: distance inside the star's outline (seat frame, folded to one side) ──
  vec2 q = vec2(aD, abs(aLat));
  vec2 P = vec2(uStar.y, 0.0), V = vec2(uStar.z * cos(h), uStar.z * sin(h));
  vec2 e = normalize(V - P);
  float inside = (q - P).x * e.y - (q - P).y * e.x; // > 0 inside (towards the centre)
  inside = -inside;
  float tuck = 1.0 - smoothstep(0.0, uChan.x, inside - uStar.w);
  aShade *= 1.0 - uChan.y * tuck * tuck;
  aChanH -= 0.25 * tuck * tuck;

  // ── dividers: from the spark ring to the valleys at ±h ──
  float dDiv = r * sin(max(0.0, h - abs(aPhi)));
  float onDiv = step(uChan2.z, r) * (1.0 - smoothstep(uStar.z * 0.98, uStar.z * 1.02, r));
  float dip = (1.0 - smoothstep(0.1, 0.1 + uChan.z, dDiv)) * onDiv;
  aEdge = min(max(0.0, inside - uStar.w), min(dDiv, max(0.0, r - uChan2.z)));
  aShade *= 1.0 - uChan.w * dip;
  aChanH -= 0.12 * dip;

  // ── check and fold ring emboss (off when A4's geometry draws the rings) ──
  if (uChan2.x > 0.0) {
    vec3 c = uCheck[aSeat];
    float rc = length(p - c.xy);
    float ringsC = (0.5 + 0.5 * cos(rc / c.z * 7.0 * 6.2831853)) * (1.0 - smoothstep(c.z - 0.2, c.z, rc));
    vec4 f = uFold[aSeat];
    float rf = length(p - f.xy);
    float ringF = exp(-((rf - f.z) / 0.18) * ((rf - f.z) / 0.18));
    aChanH += uChan2.x * 0.08 * (ringsC + ringF);
    aGild = uChan2.y * max(ringsC, ringF);
  }

  // ── fold ring ink fill: a band inside the ring, sweeping clockwise from the top ──
  {
    vec4 f = uFold[aSeat];
    if (f.w > 0.0) {
      vec2 rel = p - f.xy;
      float rr = length(rel);
      float inner = f.z - uFoldInk.w;
      float band = smoothstep(inner - 0.06, inner + 0.06, rr) * (1.0 - smoothstep(f.z - 0.16, f.z - 0.04, rr));
      // angle from "up" (towards the Pot, -axis), clockwise as the seat's player sees it
      vec2 up = -aAxis, right = aLatV;
      float ang = atan(dot(rel, right), dot(rel, up));
      float frac = fract(ang / 6.2831853 + 1.0);
      float filled = 1.0 - smoothstep(f.w - 0.01, f.w + 0.01, frac);
      if (f.w >= 0.999) filled = 1.0;
      aInk = band * filled;
    }
  }

  // ── deboss ──
  vec4 R = uDebRect[aSeat];
  vec4 A = uDebAnim[aSeat];
  if (R.w > 0.5 && A.y > 0.0) {
    vec2 rel = p - R.xy;
    float lat = dot(rel, aLatV), dd = dot(rel, aAxis);
    vec2 pu = vec2(0.5 + lat / uDebSize.x, 0.5 - dd / uDebSize.y);
    if (pu.x > -0.02 && pu.x < 1.02 && pu.y > -0.02 && pu.y < 1.02) {
      // the press spreads from the centre out
      vec2 cq = (pu - 0.5) * 2.0;
      float qd = length(cq * vec2(1.0, uDebSize.y / uDebSize.x)) / length(vec2(1.0, uDebSize.y / uDebSize.x));
      float soft = uDebLook2.w;
      float front = A.x * (1.0 + soft);
      float spread = 1.0 - smoothstep(front - soft, front, qd);
      float k = spread * A.y;
      float H = 0.0; vec2 G = vec2(0.0);
      if (R.w < 1.5 && uDebOn > 0.5) {
        // text: the height layer (R = pressed, G = the raised shoulder pushed out beside it)
        vec2 px = 1.0 / vec2(512.0, 160.0);
        float layer = float(aSeat);
        vec4 c0 = texture(uDebTex, vec3(pu, layer));
        float hx1 = dot(texture(uDebTex, vec3(pu + vec2(px.x, 0.0), layer)).rg, vec2(1.0, -0.18));
        float hx0 = dot(texture(uDebTex, vec3(pu - vec2(px.x, 0.0), layer)).rg, vec2(1.0, -0.18));
        float hy1 = dot(texture(uDebTex, vec3(pu + vec2(0.0, px.y), layer)).rg, vec2(1.0, -0.18));
        float hy0 = dot(texture(uDebTex, vec3(pu - vec2(0.0, px.y), layer)).rg, vec2(1.0, -0.18));
        H = c0.r;
        // d(height)/d(cm): u runs along +lat, v runs along -axis
        float gu = (hx1 - hx0) / (2.0 * px.x * uDebSize.x);
        float gv = (hy1 - hy0) / (2.0 * px.y * uDebSize.y);
        G = aLatV * gu - aAxis * gv;
      } else if (R.w > 1.5) {
        // hidden: the same fixed-size panel filled with swirling curl noise
        // a rounded rectangle in cm, inset from the panel edge: the same for every number
        vec2 b = vec2(abs(lat), abs(dd));
        float rad = uHidden.y * uDebSize.y;
        vec2 hs = uDebSize * 0.5 - uHidden.x * uDebSize.y - rad;
        vec2 o = b - hs;
        float dbox = length(max(o, 0.0)) + min(max(o.x, o.y), 0.0) - rad;
        // WP-04 item 7: a soft shoulder (cm), not a 2.5 mm step: the step's slope caught the light as a thin
        // pale outline round each hidden panel ("lines by the slip frame")
        float panel = 1.0 - smoothstep(-${R2P.hiddenPanel.edgeCm.toFixed(2)}, 0.15, dbox);
        vec2 sp = vec2(pu.x * uDebSize.x / uDebSize.y, pu.y) * uHidden.z + A.z * 13.0;
        float t = uTime * ${A5.panel.hiddenSpeed};
        vec2 w = aCurl(sp * 0.6 + vec2(t, -t * 0.7));
        float swirl = aFbm(sp + w * 0.9 + vec2(-t * 0.5, t));
        H = panel * uHidden.w * (0.55 + 0.45 * smoothstep(0.3, 0.7, swirl));
        // the swirl's slopes come from screen derivatives (aChanH), in cm of depth
        aChanH -= H * k * uDebLook2.z;
      }
      aDebH = H * k;
      aDebG = G * k * uDebLook2.z;
      aDebEdge = clamp(length(G) * 0.08, 0.0, 1.0) * k;
    }
  }

  // ── WP-01 item 15: the drawn stat's name, carved big into every section around the chalice ──
  // WP-03 (lane P, I-12): its own map, laid out for this slice (one to three lines), deeper, with a lit rim
  if (uNameAnim.y > 0.0 && uDebOn > 0.5 && r > uNameAnim.z - 0.5 && r < uNameAnim.w + 0.5) {
    float rc = 0.5 * (uNameAnim.z + uNameAnim.w);
    float W = uNameBox.x, Hh = uNameBox.y;
    float sArc = aPhi * rc, tRad = r - rc;
    vec2 pu = vec2(0.5 + sArc / W, 0.5 - tRad / Hh);
    if (pu.x > 0.0 && pu.x < 1.0 && pu.y > 0.0 && pu.y < 1.0) {
      vec2 cq = (pu - 0.5) * 2.0;
      float qd = length(cq * vec2(1.0, Hh / W)) / length(vec2(1.0, Hh / W));
      float soft = uNameLook.z;
      float front = uNameAnim.x * (1.0 + soft);
      float k = (1.0 - smoothstep(front - soft, front, qd)) * uNameAnim.y;
      vec2 sc = uNameBox.zw;
      vec2 px = 1.0 / vec2(1024.0, 512.0);
      vec2 tu = pu * sc;
      float c0 = texture2D(uNameTex, tu).r;
      float hx1 = texture2D(uNameTex, tu + vec2(px.x, 0.0)).r;
      float hx0 = texture2D(uNameTex, tu - vec2(px.x, 0.0)).r;
      float hy1 = texture2D(uNameTex, tu + vec2(0.0, px.y)).r;
      float hy0 = texture2D(uNameTex, tu - vec2(0.0, px.y)).r;
      vec2 radial = p / max(r, 1e-3);
      vec2 tang = vec2(-radial.y, radial.x);
      float gu = (hx1 - hx0) / (2.0 * px.x / sc.x * W) * (rc / max(r, 1e-3));
      float gv = (hy1 - hy0) / (2.0 * px.y / sc.y * Hh);
      vec2 G = (tang * gu - radial * gv) * k * uNameLook.y;
      float Hn = c0 * k;
      if (Hn > aDebH) aDebH = Hn;
      aDebG += G;
      float edge = clamp(length(vec2(gu, gv)) * 0.35, 0.0, 1.0);
      aDebEdge = max(aDebEdge, edge * k);
      // the lit rim: the cut's walls catch the light (strongest on the wall facing the chalice's glow)
      aNameRim = edge * k * (0.55 + 0.45 * clamp(dot(normalize(vec2(gu, gv) + 1e-5), vec2(0.0, 1.0)) * 0.5 + 0.5, 0.0, 1.0));
    }
  }

  // ── wash: the watercolour front sweeps out from the spark ring ──
  vec4 W = uWashCol[aSeat];
  if (W.a > 0.002) {
    float dn = clamp((aD - uChan2.z) / (uStar.y - uChan2.z), 0.0, 1.0);
    float front = uWashFront[aSeat] * 1.35;
    float m;
    if (uWashHasMask > 0.5) {
      vec2 mu = vec2(0.5 + (dn - front) * 0.42, fract(aLat / 46.0 + 0.5 + float(aSeat) * 0.137));
      m = texture2D(uWashMask, mu).a;
    } else {
      m = 1.0 - smoothstep(front - 0.12, front, dn + (aFbm(p * 0.2) - 0.5) * 0.18);
    }
    m *= step(uChan2.z, r);
    // WP-03 (lane P, I-10): a rim tint round the section's edges, not a wash over the whole section
    float own = abs(float(aSeat) - uWashRim.z) < 0.5 ? 1.0 : 0.0;
    float rimW = uWashRim.x * mix(1.0, uWashRim.w, own);
    float rimK = 1.0 - smoothstep(rimW * 0.35, rimW, aEdge);
    m *= max(rimK, uWashRim.y) * mix(1.0, ${R2P.washRim.ownStrength.toFixed(2)}, own);
    float t = uTime * uWashLook.w;
    vec2 sp = p * uWashLook.z;
    float smoke = aFbm(sp + aCurl(sp * 0.7 + t) * 0.8 + vec2(t, -t));
    // luminous ink with dark churning gaps (the reference's green wash), never a flat fill
    float body = smoothstep(0.3, 0.75, smoke);
    aWash = vec4(W.rgb, W.a * m * (0.6 + 0.4 * body));
  }
}
`;

const MAP = /* glsl */ `
aComputeShared();
vec2 aUv = aBaseUv(vMatPos.xy);
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, aUv);
  diffuseColor *= sampledDiffuseColor;
#endif
diffuseColor.rgb *= uMatLook2.rgb;
{
  // hair-scale streaks along the pile (the lox's small source texture), as height and colour
  if (uMatLook.z > 0.0) {
    vec2 hp = vMatPos.xy / uMatLook.w;
    float st = aNoise(vec2(hp.x * 0.25, hp.y * 3.0)) * 0.6 + aNoise(vec2(hp.x * 0.5, hp.y * 7.0)) * 0.4;
    diffuseColor.rgb *= 1.0 + uMatLook.z * (st - 0.5);
    aChanH += uMatLook.z * 0.03 * st;
  }
  diffuseColor.rgb *= aShade;
  // the press darkens (blind deboss: only its edges)
  float darkK = mix(aDebH, aDebEdge, uDebLook.w);
  diffuseColor.rgb *= 1.0 - uDebLook.x * darkK;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.78, 0.36) * 0.6, aGild);
  diffuseColor.rgb = mix(diffuseColor.rgb, uFoldInk.rgb, aInk * 0.92);
  // the cloth takes the wash's hue (saturated, darker), the glow comes from the emissive below
  vec3 dyed = aWash.rgb * dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) * 1.6;
  diffuseColor.rgb = mix(diffuseColor.rgb, dyed, clamp(aWash.a * uWashLook.y, 0.0, 1.0));
}
`;

const ROUGH = /* glsl */ `
float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  roughnessFactor *= texture2D(roughnessMap, aUv).g;
#endif
// pressed areas are smoother; the lox's press leaves a glossy streak; wet ink is glossy
roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.75, uDebLook2.y * aDebH);
roughnessFactor -= uDebLook2.x * aDebH * (0.35 + 0.25 * aNoise(vMatPos.xy * vec2(0.8, 6.0)));
roughnessFactor = mix(roughnessFactor, 0.3, aInk * uChan2.w * 2.0);
roughnessFactor = clamp(roughnessFactor, 0.04, 1.0);
`;

const NORMAL = /* glsl */ `
{
  vec3 aN = normal;
  vec3 aT = normalize(vMatT - aN * dot(vMatT, aN));
  vec3 aB = normalize(cross(aN, aT)) * sign(dot(cross(aN, aT), vMatB) + 1e-6);
  vec3 mapN = vec3(0.0, 0.0, 1.0);
  #ifdef USE_NORMALMAP
    mapN = texture2D(normalMap, aUv).xyz * 2.0 - 1.0;
    mapN.xy *= normalScale * aMirrorSign;
  #endif
  // the press flattens the cloth's own relief
  mapN.xy *= 1.0 - uDebLook2.y * aDebH;
  // deboss slopes (table cm), the channels' and the swirl's through screen derivatives
  mapN.xy -= aDebG * uDebLook.z;
  {
    vec3 dpdx = dFdx(vMatPos), dpdy = dFdy(vMatPos);
    float hx = dFdx(aChanH), hy = dFdy(aChanH);
    // solve the 2x2 for the height's table gradient
    float det = dpdx.x * dpdy.y - dpdx.y * dpdy.x;
    if (abs(det) > 1e-9) {
      vec2 g = vec2(hx * dpdy.y - hy * dpdx.y, hy * dpdx.x - hx * dpdy.x) / det;
      mapN.xy -= g;
    }
  }
  normal = normalize(mapN.x * aT + mapN.y * aB + mapN.z * aN);
}
`;

const SHEEN = /* glsl */ `
#ifdef USE_SHEEN
{
  // pile direction: brighter looking along the brushed pile (out towards the seat's point)
  vec3 v = normalize(vViewPosition);
  vec2 vt = vec2(dot(v, vMatT), dot(v, vMatB));
  float along = uStar.x > 1.5 ? dot(normalize(vt + 1e-5), aAxis) : vt.y;
  float k = 1.0 + uMatLook.x * along * 0.8;
  k *= 1.0 - uDebLook.y * aDebH;
  k += uDebLook2.x * aDebH * 1.2;
  material.sheenColor *= max(0.0, k);
}
#endif
`;

const EMISSIVE = /* glsl */ `
totalEmissiveRadiance += aWash.rgb * aWash.rgb * aWash.a * uWashLook.x;
totalEmissiveRadiance += vec3(1.0, 0.74, 0.38) * aNameRim * uNameLook.w;
`;

/**
 * One mat's material. Its own uniforms: base-map tiling and response values.
 * @param {string} name
 * @param {{albedo: THREE.Texture, normal: THREE.Texture, rough: THREE.Texture}} maps
 * @param {any} look  config.mats[name]
 * @param {any} deb   config.deboss[name]
 */
export function createMatMaterial(name, maps, look, deb) {
  const m = new THREE.MeshPhysicalMaterial({
    name: `mat:${name}`,
    map: maps.albedo,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(look.normalScale, look.normalScale),
    roughnessMap: maps.rough,
    roughness: look.roughness,
    metalness: 0,
    sheen: look.sheen,
    sheenRoughness: look.sheenRoughness,
    sheenColor: new THREE.Color(look.sheenColor ?? '#ffffff'),
  });
  const tint = new THREE.Color(look.tint ?? '#ffffff');
  const own = {
    uMatTile: { value: new THREE.Vector4(look.tileCm, look.tileCm, 0, 0) },
    uMatLook: { value: new THREE.Vector4(look.pile ?? 0, look.creases ?? 0, look.hairStrength ?? 0, look.hairCm ?? 1) },
    uMatLook2: { value: new THREE.Vector4(tint.r, tint.g, tint.b, 0) },
    uDebLook: { value: new THREE.Vector4(deb.darken, deb.sheenDown, deb.normalGain, deb.edgeOnly) },
    uDebLook2: { value: new THREE.Vector4(deb.gloss, deb.smooth, A5.panel.depth, A5.panel.pressSoft) },
  };
  m.userData.a5 = own;
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BODY}`);
    let fs = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace('#include <map_fragment>', MAP)
      .replace('#include <roughnessmap_fragment>', ROUGH)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${EMISSIVE}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${SHEEN}`);
    shader.fragmentShader = fs;
  };
  // every mat compiles to the same program (only uniforms and maps differ)
  m.customProgramCacheKey = () => 'a5-mat';
  return m;
}

/** Point a mat at new base maps (e.g. the kit paper once it is drawn). @param {THREE.MeshPhysicalMaterial} m @param {{albedo: THREE.Texture, normal: THREE.Texture, rough: THREE.Texture}} maps @param {{mirror?: number, tileX?: number, tileY?: number}} [o] */
export function setMaps(m, maps, o = {}) {
  m.map = maps.albedo; m.normalMap = maps.normal; m.roughnessMap = maps.rough;
  const own = m.userData.a5;
  if (o.tileX) own.uMatTile.value.x = o.tileX;
  if (o.tileY) own.uMatTile.value.y = o.tileY;
  if (o.mirror !== undefined) { own.uMatTile.value.z = o.mirror > 0 ? 1 : 0; own.uMatTile.value.w = o.mirror; }
  m.needsUpdate = true;
}
