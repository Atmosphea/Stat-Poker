// @ts-check
// Lane B2's bus event names, merged by client/events/index.js. Owned by lane B2.
// Add 'area:verb' names, each with a one-line comment giving its data shape.
export default /** @type {string[]} */ ([
  'coins:select',    // {seat, kind, n}  a coin joined or left your selection on a tower (coin.select plays per coin)
  'coins:hold',      // {seat, n, gapCm, dipDeg}  the stack you carry changed (the gauntlet's pinch and wrist follow)
  'coins:throw',     // {seat, n, speed}  you released the stack: it flew with the pointer's momentum
  'coins:rest',      // {seat, n}  your thrown coins came to rest and were sent (1 mm, 1°)
  'coins:take-back', // {seat, n}  a staged coin went back onto a tower
  'coins:glide',     // {seat, n, band}  paid coins glided (centre) or blended out of the towers
  'coins:fling',     // {seat, n}  paid coins were flung from the towers (edge click)
  'coins:token',     // {seat, state: 'held'|'thrown'|'back'}  the all-in token
  'coins:fold-hold', // {seat, k}  the fold ring's fill, 0–1
  'coins:change',    // {seat, n}  change coins arced back from the pot to the towers
  'coins:denied',    // {seat, why}  a click or throw was refused (not your turn, too few coins)
  'coins:land',      // {seat, kind, contact}  a thrown coin hit the mat (soft landing)
  'coins:turn',      // {seat|null}  whose gilded border pulses
  'coins:rebuy',     // {seat, state: 'prompt'|'done'}  the rebuy paper
  'lightning',       // {seat}  a raise's strike (the `lightning` sound)
]);
