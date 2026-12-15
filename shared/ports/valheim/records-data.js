// @ts-check
// Copied unchanged from vendor/insights/records.js (that file touches the DOM, so the adapter can't import it).
/** The bosses, in the game's order. Kills: lifetime `enemy[0]` of the token (the Master Hunter's tokens). */
export const BOSSES = [
  { name: 'Eikthyr', token: '$enemy_eikthyr', trophy: '$item_trophy_eikthyr' },
  { name: 'The Elder', token: '$enemy_gdking', trophy: '$item_trophy_elder' },
  { name: 'Bonemass', token: '$enemy_bonemass', trophy: '$item_trophy_bonemass' },
  { name: 'Moder', token: '$enemy_dragon', trophy: '$item_trophy_dragonqueen' },
  { name: 'Yagluth', token: '$enemy_goblinking', trophy: '$item_trophy_goblinking' },
  { name: 'The Queen', token: '$enemy_seekerqueen', trophy: '$item_trophy_seekerqueen' },
  { name: 'Fader', token: '$enemy_fader', trophy: '$item_trophy_fader' },
  { name: 'Brenna', token: '$enemy_skeletonfire', trophy: '$item_trophy_skeleton_hildir', hildir: true },
  { name: 'Geirrhafa', token: '$enemy_fenringcultist_hildir', trophy: '$item_trophy_cultist_hildir', hildir: true },
  { name: 'Zil & Thungr', token: '$enemy_goblinbrute_hildircombined', trophy: '$item_trophy_brutebro', hildir: true },
];

/** Lifetime boss totals (stat name → label). These count the seven main bosses, not Hildir's. */
const BOSS_TOTALS = [
  ['BossKills', 'boss kills'],
  ['BossLastHits', 'bosses you landed the last hit on'],
  ['BossKillSolo', 'boss kills alone'],
  ['BossKillMultiplayer', 'boss kills with others'],
];

/**
 * Viking records: stat → label, by group. Only stats not shown anywhere else (Skills & travel has
 * deaths, builds, crafts, upgrades and the distances), only plain meanings, only non-zero values.
 * `h`: seconds shown as hours.
 * @type {[string, [string, string, ('h')?][]][]}
 */
export const RECORD_GROUPS = [
  ['Combat', [
    ['EnemyHits', 'enemy hits'], ['EnemyKills', 'enemies killed'], ['EnemyKillsLastHits', 'kills where you landed the last hit'],
    ['HitsTakenEnemies', 'hits taken from enemies'], ['PlayerHits', 'hits on other players'], ['PlayerKills', 'players killed'],
    ['HitsTakenPlayers', 'hits taken from players'], ['ArrowsShot', 'arrows shot'], ['SkeletonSummons', 'skeletons summoned'],
    ['UseGuardianPower', 'guardian powers used'], ['SetGuardianPower', 'guardian powers chosen'],
    ['UsePowerEikthyr', "Eikthyr's power used"], ['UsePowerElder', "The Elder's power used"], ['UsePowerBonemass', "Bonemass's power used"],
    ['UsePowerModer', "Moder's power used"], ['UsePowerYagluth', "Yagluth's power used"], ['UsePowerQueen', "The Queen's power used"],
    ['UsePowerAshlands', "Fader's power used"],
    ['TrapArmed', 'traps armed'], ['TrapTriggered', 'traps triggered'], ['TurretAmmoAdded', 'times ammo was loaded into a turret'],
    ['TurretTrophySet', 'trophies set in a turret'], ['LeviathanSink', 'Leviathans sunk'], ['LavaLeviathanSink', 'lava Leviathans sunk'],
  ]],
  ['Travel & world', [
    ['Jumps', 'jumps'], ['PortalsUsed', 'portals used'], ['PortalDungeonIn', 'dungeons entered'], ['PortalDungeonOut', 'dungeons left'],
    ['TimeInBase', 'hours in base', 'h'], ['TimeOutOfBase', 'hours out of base', 'h'], ['Sleep', 'sleeps'],
    ['WorldLoads', 'world loads'], ['PlayerSpawn', 'times you spawned'], ['DoorsOpened', 'doors opened'], ['DoorsClosed', 'doors closed'],
    ['RavenAppear', 'Raven appearances'], ['RavenTalk', 'times the Raven talked'], ['RavenHits', 'times you hit the Raven'],
    ['ConsecutiveDaysSurvivedMax', 'most days survived in a row'], ['ConsecutiveDaysSurvived', 'days survived in a row now'],
    ['TreasureBuriedFound', 'buried treasures found'], ['TreasureDungeonFound', 'dungeon treasures found'], ['TreasureLocationFound', 'treasure locations found'],
    ['CreatureTamed', 'creatures tamed'], ['TamedPetting', 'tamed animals petted'], ['TamedCommand', 'commands given to tamed animals'],
    ['ItemStandUses', 'item stand uses'], ['ArmorStandUses', 'armour stand uses'],
  ]],
  ['Building', [
    ['BuiltPieces', 'pieces built'], ['BuildPiecesRemoved', 'pieces removed'], ['MaxBuildingHeight', 'maximum building height'],
    ['MaxComfort', 'highest comfort level'], ['PlaceStacks', 'stacks placed'],
    ['BuildClusterBuilding', 'building pieces'], ['BuildClusterFloor', 'floors'], ['BuildClusterWall', 'walls'], ['BuildClusterRoof', 'roof pieces'],
    ['BuildClusterStairs', 'stairs'], ['BuildClusterDoors', 'doors'], ['BuildClusterArchitecture', 'architecture pieces'],
    ['BuildClusterFurniture', 'furniture'], ['BuildClusterLighting', 'lights'], ['BuildClusterDecor', 'decorations'],
    ['BuildClusterStorage', 'storage'], ['BuildClusterCrafting', 'crafting stations'], ['BuildClusterTransport', 'transport pieces'],
    ['BuildClusterFood', 'food pieces'], ['BuildClusterMeads', 'mead pieces'], ['BuildClusterFeasts', 'feast pieces'],
    ['BuildClusterDefense', 'defences'], ['BuildClusterStacks', 'stacks'], ['BuildClusterSeasonal', 'seasonal pieces'], ['BuildClusterMisc', 'other pieces'],
  ]],
  ['Harvest & crafting', [
    ['ItemsPickedUp', 'items picked up'], ['TreeChops', 'tree chops'], ['Tree', 'trees felled'], ['LogChops', 'log chops'], ['Logs', 'logs split'],
    ['TreeBeech', 'beech felled'], ['TreeBirch', 'birch felled'], ['TreeOak', 'oak felled'], ['TreeFir', 'fir felled'], ['TreePine', 'pine felled'],
    ['TreeSwamp', 'swamp trees felled'], ['TreeSnowFir', 'snowy fir felled'], ['TreeSnowPine', 'snowy pine felled'], ['TreeAshlands', 'Ashlands trees felled'],
    ['TreeYggdrasilShoot', 'Yggdrasil shoots felled'],
    ['MineHits', 'mining hits'], ['Mines', 'rocks and deposits mined'], ['FoodEaten', 'foods eaten'],
    ['CraftFood', 'food cooked'], ['CraftGrill', 'grilled'], ['CraftGrillBurnt', 'burnt on the grill'], ['CraftWeapon', 'weapons crafted'],
    ['CraftArmor', 'armour crafted'], ['CraftTrinket', 'trinkets crafted'], ['CraftAmmo', 'ammo crafted'], ['CraftMaterial', 'materials crafted'],
    ['CraftTool', 'tools crafted'], ['CraftTorch', 'torches crafted'], ['CraftBait', 'bait crafted'], ['CraftOther', 'other things crafted'],
    ['HarvestCrop', 'crops harvested'], ['HarvestBerry', 'berries picked'], ['HarvestMushroom', 'mushrooms picked'], ['HarvestVine', 'vines harvested'],
    ['BeesHarvested', 'beehives harvested'], ['SapHarvested', 'sap harvested'],
    ['FishHooked', 'fish hooked'], ['FishCaught', 'fish caught'], ['FishLost', 'fish lost'],
  ]],
  ['Deaths & oddities', [
    ['DeathByEnemyHit', 'deaths by enemies'], ['DeathByPlayerHit', 'deaths by other players'], ['DeathByFall', 'deaths by falling'],
    ['DeathByDrowning', 'drownings'], ['DeathByBurning', 'deaths by burning'], ['DeathByFreezing', 'deaths by freezing'],
    ['DeathByPoisoned', 'deaths by poison'], ['DeathBySmoke', 'deaths by smoke'], ['DeathByWater', 'deaths by water'],
    ['DeathByEdgeOfWorld', 'deaths at the edge of the world'], ['DeathByImpact', 'deaths by impact'], ['DeathByCart', 'deaths by cart'],
    ['DeathByTree', 'deaths by falling trees'], ['DeathBySelf', 'deaths by your own hand'], ['DeathByStructural', 'deaths by collapsing buildings'],
    ['DeathByTurret', 'deaths by turrets'], ['DeathByBoat', 'deaths by boat'], ['DeathByStalagtite', 'deaths by stalactite'],
    ['DeathByCatapult', 'deaths by catapult'], ['DeathByCinderFire', 'deaths by cinder fire'], ['DeathByAshlandsOcean', 'deaths in the Ashlands ocean'],
    ['DeathByIncinerator', 'deaths by obliterator'], ['DeathByDrawBridge', 'deaths by drawbridge'], ['DeathByAshlandsLava', 'deaths by lava'],
    ['DeathByUndefined', 'deaths of unknown cause'],
    ['TombstonesOpenedOwn', 'own tombstones opened'], ['TombstonesOpenedOther', "other Vikings' tombstones opened"],
    ['Cheats', 'console cheats used'],
  ]],
];

