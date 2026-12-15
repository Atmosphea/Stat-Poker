// @ts-check
// Lane B4's bus event names, merged by client/events/index.js. Owned by lane B4.
// Add 'area:verb' names, each with a one-line comment giving its data shape.
export default /** @type {string[]} */ ([
  'ink:dip',     // {}  you opened the inkwell: the quill dips (ink.dip plays)
  'ink:open',    // {}  the hand is out flat, ready to colour
  'ink:close',   // {why: 'click'|'turn'|'key'|'seat'}  the inkwell closed; the hand returns and catches the spark
  'ink:hover',   // {piece|null}  the piece under the spark while colouring
  'ink:colour',  // {piece, h, b, final}  a piece changed colour (final = the drag ended)
  'ink:sent',    // {n}  your colours went to the server (throttled while dragging)
]);
