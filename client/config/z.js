// @ts-check
// Lane Z's tunable numbers, merged by client/config/index.js as `config.lanes.z`. Owned by lane Z.
// Every value gets a comment saying who asked for it (global-rules.md "Config for numbers").
export default {
  /** z-ship.md item 3 ("connection lost, reconnecting"): wait this long before the paper shows, so a quick reconnect stays silent */
  lostAfterMs: 1500,
};
