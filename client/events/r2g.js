// @ts-check
// Lane R2G (WP-02 lane G: gauntlet, arm, spark, inkwell) bus event names, merged by client/events/index.js.
export default /** @type {string[]} */ ([
  'spark:phase',   // {seat, phase: 'hand'|'out'|'door'|'inside', x, y}  your spark changed phase (x, y: view cm)
  'spark:door',    // {seat, x, y}  your spark reached your door (it moves in; the door is never clicked)
  'release:play',  // {seat, anim: 0–7, t}  a release animation started on a hand (t: clock ms)
  'gauntlet:pose', // {seat, wrist: {yaw, pitch, …}, palm, curl}  your hand's extras changed (sent with the cursor)
  'gauntlet:palm', // {on}  your palm turned up (true) or back down
  'ink:palm',      // {on}  the palm was flipped by a double-click on your hand at the inkwell
]);
