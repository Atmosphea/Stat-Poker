// @ts-check
/** Lane R2C (WP-02 lane C, round 3 too) bus event names: 'name', // {shape} */
export default [
  // coins:lift and coins:hold exist already (lane B2); what is new in WP-02 is that they also fire for coins lifted out of turn and for another player's tower
  'coins:drop',   // {n, kind, mode: 'stack'|'momentum', bet: boolean}  lifted coins were let go: a stack falls, or they fly on with the hand's speed
  'coins:reach',  // {seat, kind, n}  you took coins off another player's tower (item 29); they only ever move up and down
  // ── round 3 contract (spec/wp-01-round3-lanes.md) ──
  'bank:hover',   // {on}  your pointer is over your own bank mat (item 102: lane G keeps the spark in the gauntlet)
  'coins:staged', // {amount}  Knuts of yours on your mat right now (item 95), live while coins move
  'mat:button',   // {seat, kind}  a mat button was pressed (ante, raise, call, check, fold, allIn)
  'antes:fly',    // {seats, amount}  the ante step ended: every ante flies a little way in at once (item 89)
  'settings:block', // {open}  the settings block is open (item 98)
  'coins:magnet', // {seat, from, kind}  one coin the payout magnet pulled has reached the winner's bank (item 96)
  'coins:slide-home', // {seat, from, to}  a staged coin outside your mat slides back onto it (item 95)
  'coins:refused', // {seat, msg, need, more}  fix wave 3 item 1: the main button's amount would be refused; said in the ribbon
  // ── WP-08 round 4 (lane C) ──
  'slider:set',   // {bar, on, value?}  a switch on lane G's wooden settings box moved (sound | reflections | spotlight | sitOut | cashOut)
  'settings:box', // {action: 'host'}  the box's engraved Game settings plate: the host's dialogue opens
  'settings:host', // {open}  the host's game settings dialogue opened / closed
  'picks:fly',    // {seat, n}  item 106: a seat's picks leave its place for the chalice (every viewer sees every seat's)
  'picks:landed', // {seat, n}  item 106: they have dropped into the chalice
  'show:stat', 'show:spark', 'show:calc', 'show:value', 'show:winner', // the round 4 show bus (lane P emits; C's ribbon listens)
  'ui:paper',     // {open}  fix wave 3 items 6–7: a paper (pick sheet, save loader, join paper, settle) is open: the settings block and the table's figures hide
];
