// @ts-check
// Lane A4's bus event names, merged by client/events/index.js. Owned by lane A4.
// Add 'area:verb' names, each with a one-line comment giving its data shape.
export default /** @type {string[]} */ ([
  'pot:door',        // {seat, open}  a Pot door starts opening / shutting (B1 plays door.open / door.shut)
  'pot:spark',       // {seat, dir: 'in'|'out'}  a spark starts up / down the spiral (B1 plays spark.spiral)
  'bar:unlatch',     // {category, travel, source}  a slider-box bar switched off (independent mode)
  'slider:toggle',   // {bar, on}  your slider box: a bar switched by you (the server is told by B1/A2)
  'table:towers',    // {seat, towers: [{kind, count}]}  a seat's towers were rebuilt from the snapshot
  'table:react',     // {piece: 'tower'|'token'|'wheels'|'door'|'pot'|'sign', seat, how: 'hover'|'press'|'hit', k}  a piece answered a touch (sounds may follow)
  'a4:bots',         // {seats: number[]}  the ?bots=N sandbox filled these seats
]);
