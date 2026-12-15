// @ts-check
// Lane B3's bus event names, merged by client/events/index.js. Owned by lane B3.
// Add 'area:verb' names, each with a one-line comment giving its data shape.
export default /** @type {string[]} */ ([
  'show:draw',      // {stat: {id, label}, mode: 'reveal'|'seek', reduced}  the draw cinematic started
  'show:void',      // {stat}                      the signs burn and the debosses lift
  'show:showdown',  // {seats: seat[]}             the Pot spins; the remaining numbers press for everyone
  'show:pot',       // {i, amount, winners: seat[]} one pot pours (last side pot first, main pot last)
  'show:payout',    // {pots}                      every pot has poured; towers match the server
  'show:tally',     // {remaining, button}         the tally marks, the crown, the lift
  'show:idle',      // {phase}                     a cinematic ended and nothing is queued
  'show:replay',    // {beats, state: 'start'|'skip'|'end'}  the whiteboard replay
  'settle:shown',   // {lines, tab}                the settle-up screen is up
  'settle:tab',     // {tab}                       a paper tab was opened
  'settle:copy',    // {what: 'line'|'all', text}  copied to the clipboard
  'settle:new-game', // {}                         the host asked for a new game at the same table
  'cashout:force',  // {state: 'shown'|'hold'|'sent'|'hidden'}  the host's Force hold
]);
