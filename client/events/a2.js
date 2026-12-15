// @ts-check
// Lane A2's bus event names, merged by client/events/index.js. Owned by lane A2.
export default /** @type {string[]} */ ([
  'presence:move',   // {x, y, z?, pose, mode}  the table's input reports your pointer; presence.js sends it (≤ 15 a second)
  'presence:quiet',  // {seat}                  a remote seat sent no cursor for 2 s
  'bots:changed',    // {bots: number[]}        the DEV bot list changed (__vc.bots)
]);
