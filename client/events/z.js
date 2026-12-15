// @ts-check
// Lane Z's bus event names, merged by client/events/index.js. Owned by lane Z.
// Add 'area:verb' names, each with a one-line comment giving its data shape.
export default /** @type {string[]} */ ([
  'z:lost',   // {on: boolean}  the "connection lost, reconnecting" paper shows / goes
  'z:broke',  // {}             the "Something broke" paper shows (an uncaught error)
]);
