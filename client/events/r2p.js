// @ts-check
/** Lane R2P bus event names: 'name', // {shape} */
export default [
  'pot:chalice',     // {seat, on}  your spark is in the chalice (chalice mode) / has left it (items 62, 63); lane G fades / catches the spark
  'camera:zoom',     // {z, raw, hyper, target: {x, y}}  the scroll zoom (0 your section … 100 one coin) and hyper zoom (items 53–59)
  'scene:blue',      // {phase: 'opening'|'open'|'closing'|'shut'}  the blue light's door (item 67)
  'table:cloth',     // {phase: 'start'|'end', mat}  the table material's animated change (item 68)
  'surface:draw',    // {on, kind: 'marble'|'wood'}  drawing / carving on the background (items 69–75)
  'show:lightning', // {seat}  WP-05 item 96: the chalice strikes a seat at the showdown (its value is read)
  'show:reveal',    // {seat, seats, value}  the chalice reveals the highest number (seat = the first winner)
  'show:magnet',    // {seat, seats}  every coin on the table is pulled to the winner(s): the payout starts
];
