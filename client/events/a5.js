// @ts-check
// Lane A5's bus event names, merged by client/events/index.js. Owned by lane A5.
// Add 'area:verb' names, each with a one-line comment giving its data shape.
// (mat:deboss, mat:wash and mat:fold-fill are already in the stage-1 list; the kit's
// wood:burn-start / wood:burn-end come with the kit's wood burning.)
export default /** @type {string[]} */ ([
  'wood:burn-start',   // {on: 'desk'}  wood burning on the Wood background (kit woodburn.js)
  'wood:burn-end',     // {points}
]);
