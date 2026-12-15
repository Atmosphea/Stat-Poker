// @ts-check
// Lane B1's bus event names, merged by client/events/index.js. Owned by lane B1.
export default /** @type {string[]} */ ([
  'b1:view',      // {view}  which paper prompt is up now ('landing', 'join', 'lobby', 'anteUp', 'load', 'sheet', 'none')
  'b1:load',      // {ok, count?, error?}  a save was read (or refused) by the worker
  'b1:picked',    // {count}  the stat sheet's Done sent stats then picks
  'b1:ready',     // {seat, on}  a seat's ready change started playing
  'b1:control',   // {on}  your control after a pull-out: false until the spark is caught
  'b1:tour',      // {step, of, reason?}  the tour moved on ('start' | step | 'end')
  'b1:drop',      // {seat, towers}  a seat's towers dropping onto its installation
  'b1:slider',    // {bar, on}  one of your slider bars was switched (Sound and Reflections stay in this browser)
  'b1:copy',      // {ok}  the table link was copied
]);
