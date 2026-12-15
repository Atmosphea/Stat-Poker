import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Ports, { PortError } from '../../shared/ports/index.js';
import { parseXml } from '../../shared/ports/xml.js';
import { parseLua } from '../../shared/ports/balatro/lua.js';
import { readBlocks } from '../../shared/ports/enshrouded/index.js';
import { FIXTURES, hasPrivateValheim, PRIVATE_FCH, PRIVATE_EXPECTED } from './fixtures.mjs';
import { make as mcMake } from '../../tests/fixtures/minecraft-java/gen.mjs';
import { make as ror2Make } from '../../tests/fixtures/ror2/gen.mjs';
import { make as sdvMake } from '../../tests/fixtures/stardew/gen.mjs';
import { make as terrariaMake } from '../../tests/fixtures/terraria/gen.mjs';
import { make as hkMake } from '../../tests/fixtures/hollow-knight/gen.mjs';
import { make as balatroMake } from '../../tests/fixtures/balatro/gen.mjs';
import { make as enMake } from '../../tests/fixtures/enshrouded/gen.mjs';

const byId = (r, id) => r.stats.find(s => s.id === id);
const ALL = ['valheim', 'minecraft-java', 'ror2', 'stardew', 'terraria', 'celeste', 'hollow-knight', 'balatro', 'enshrouded'];

test('all nine adapters are registered and meet the contract', () => {
  assert.deepEqual(Ports.list().map(a => a.id).sort(), [...ALL].sort());
  for (const a of Ports.list()) { assert.deepEqual(Ports.checkAdapter(a), [], a.id); assert.ok(a.howToFind.windows && a.howToFind.mac && a.howToFind.linux); }
  const ready = Ports.list().filter(a => a.status === 'ready').map(a => a.id).sort();
  assert.deepEqual(ready, ['celeste', 'minecraft-java', 'ror2', 'stardew', 'terraria', 'valheim']);
});

for (const id of ALL.filter(i => i !== 'enshrouded')) {
  test(`${id}: fixture parses, follows the rules, sniffs as itself, and is deterministic`, async () => {
    const a = Ports.get(id);
    const f = await FIXTURES[id]();
    const r = await a.parse(f.bytes, f.fileName);
    assert.deepEqual(Ports.checkResult(id, r), []);
    assert.ok(r.stats.length >= (id === 'terraria' ? 5 : 20), `${id}: ${r.stats.length} stats`);
    const s = Ports.sniffAll(f.bytes, f.fileName);
    assert.equal(s[0].id, id, JSON.stringify(s));
    assert.equal(JSON.stringify(await a.parse(f.bytes, f.fileName)), JSON.stringify(r));
    for (const other of Ports.list()) if (other.id !== id) assert.ok(other.sniff(f.bytes, f.fileName) < s[0].score, `${other.id} sniffs ${id}'s file too high`);
  });
}

test('valheim: golden test against the private fixture (when present)', { skip: !hasPrivateValheim && 'private fixture absent' }, async () => {
  const exp = JSON.parse(fs.readFileSync(PRIVATE_EXPECTED, 'utf8'));
  const r = await Ports.get('valheim').parse(new Uint8Array(fs.readFileSync(PRIVATE_FCH)), 'x.fch');
  assert.equal(r.playerName, exp.playerName);
  const v = id => byId(r, id)?.value;
  assert.equal(v('vh.collection.done'), exp.collection.done);
  assert.equal(r.stats.filter(s => s.group.startsWith('col-')).length, exp.collection.total);
  assert.equal(r.stats.filter(s => s.group === 'skills').length, exp.skills);
  assert.equal(v('vh.harvest-crafting.foodeaten'), exp.lifetime.eaten);
  // lifetime numbers: crafted/builds/kills/deaths are core stats; check them through the same core the adapter wraps
  const core = globalThis.ValheimCore;
  const save = await core.parseSave(new Uint8Array(fs.readFileSync(PRIVATE_FCH)));
  const names = JSON.parse(fs.readFileSync(new URL('../../shared/ports/valheim/vendor/catalog.json', import.meta.url))).statNames;
  const st = n => save.buckets[0].stats[names.indexOf(n)];
  assert.equal(st('Crafts'), exp.lifetime.crafted); assert.equal(st('FoodEaten'), exp.lifetime.eaten);
  assert.equal(st('Builds'), exp.lifetime.builds); assert.equal(st('EnemyKills'), exp.lifetime.kills); assert.equal(st('Deaths'), exp.lifetime.deaths);
  assert.equal(save.version, exp.profileVersion); assert.equal(save.discovered.version, exp.playerDataVersion);
  assert.equal(v('vh.combat.enemykills'), exp.lifetime.kills);
  assert.ok(v('vh.deaths-oddities.deathbyenemyhit') >= 0);
});

test('minecraft: units and labels', async () => {
  const f = mcMake(3); const r = await Ports.get('minecraft-java').parse(f.bytes, f.fileName);
  const walk = byId(r, 'mc.custom.minecraft:walk_one_cm');
  assert.equal(walk.unit, 'm'); assert.equal(walk.value, f.stats['minecraft:custom']['minecraft:walk_one_cm'] / 100);
  const pt = byId(r, 'mc.custom.minecraft:play_time');
  assert.equal(pt.unit, 'hours'); assert.ok(Math.abs(pt.value - f.stats['minecraft:custom']['minecraft:play_time'] / 72000) < 1e-5);
  assert.equal(byId(r, 'mc.mined.minecraft:stone').label, 'Stone mined');
  assert.equal(byId(r, 'mc.killed_by.minecraft:zombie').label, 'Killed by Zombie');
  // the older name
  const old = new TextEncoder().encode(JSON.stringify({ stats: { 'minecraft:custom': { 'minecraft:play_one_minute': 144000 } } }));
  assert.equal(byId(await Ports.get('minecraft-java').parse(old, 'a.json'), 'mc.custom.minecraft:play_one_minute').value, 2);
});

test('ror2: three XML shapes give the same stats', async () => {
  const a = await Ports.get('ror2').parse(...Object.values((({ bytes, fileName }) => ({ bytes, fileName }))(ror2Make(5, 'attr'))));
  const b = await Ports.get('ror2').parse(ror2Make(5, 'pair').bytes, 'p.xml');
  assert.deepEqual(a.stats.map(s => s.id), b.stats.map(s => s.id));
  assert.deepEqual(a.stats.map(s => s.value), b.stats.map(s => s.value));
  assert.equal(a.playerName, 'Tester');
  const el = await Ports.get('ror2').parse(ror2Make(5, 'element').bytes, 'e.xml');
  assert.ok(el.stats.length >= 20);
});

test('stardew: 1.6 dictionary and older direct elements agree', async () => {
  const n = await Ports.get('stardew').parse(sdvMake(2, '1.6').bytes, 'Farm_1');
  const o = await Ports.get('stardew').parse(sdvMake(2, '1.5').bytes, 'Farm_1');
  const f = sdvMake(2, '1.6').fields;
  assert.equal(byId(n, 'sdv.stats.stepstaken').value, f.stepsTaken);
  assert.equal(byId(o, 'sdv.stats.stepstaken').value, f.stepsTaken);
  assert.equal(byId(n, 'sdv.skills.farminglevel').value, 7);
  assert.equal(n.playerName, 'Tester');
  await assert.rejects(Ports.get('stardew').parse(new TextEncoder().encode('<SaveGameInfo><name>x</name></SaveGameInfo>'), 'SaveGameInfo'), PortError);
});

test('celeste: totals, hours and per-chapter deaths; best times skipped', async () => {
  const f = await FIXTURES.celeste(); const r = await Ports.get('celeste').parse(f.bytes, f.fileName);
  assert.ok(byId(r, 'celeste.chapters.deaths-03'));
  assert.ok(!r.stats.some(s => /best/i.test(s.id)));
  const t = byId(r, 'celeste.totals.time'); assert.equal(t.unit, 'hours');
  const xml = parseXml(new TextDecoder().decode(f.bytes));
  assert.ok(Math.abs(t.value - Number(xml.children.find(c => c.name === 'Time').text) / 1e7 / 3600) < 1e-5);
});

test('terraria: decrypts and reads the leading fields; old saves give a clear error', async () => {
  const f = terrariaMake(4); const r = await Ports.get('terraria').parse(f.bytes, f.fileName);
  assert.equal(byId(r, 'terraria.player.max-life').value, f.expect.life);
  assert.equal(byId(r, 'terraria.player.max-mana').value, f.expect.mana);
  assert.ok(Math.abs(byId(r, 'terraria.player.play-time').value - f.expect.hours) < 1e-6);
  await assert.rejects(Ports.get('terraria').parse(terrariaMake(4, 194).bytes, 'old.plr'), e => e instanceof PortError && /older Terraria/.test(e.message));
});

test('hollow knight: numbers become stats, booleans do not, playTime is hours', async () => {
  const f = hkMake(6); const r = await Ports.get('hollow-knight').parse(f.bytes, f.fileName);
  assert.ok(Math.abs(byId(r, 'hk.player.playtime').value - f.pd.playTime / 3600) < 1e-6);
  assert.equal(byId(r, 'hk.player.geo').value, f.pd.geo);
  assert.ok(!r.stats.some(s => /hasdash|bossdoor/.test(s.id)));
  assert.equal(r.stats.length, Object.values(f.pd).filter(v => typeof v === 'number').length);
});

test('balatro: lua parser and stats; plain text accepted; inf/nan dropped', async () => {
  assert.deepEqual({ ...parseLua('return {["a"]=1,[2]="x",b={true,false,nil},["c"]={["d"]=-1.5e2}}') }.a, 1);
  const t = parseLua('return {1,2,["k"]={x=3}}'); assert.equal(t['1'], 1); assert.equal(t.k.x, 3);
  const f = await balatroMake(8); const r = await Ports.get('balatro').parse(f.bytes, f.fileName);
  assert.ok(byId(r, 'balatro.career.rounds'));
  assert.ok(!byId(r, 'balatro.career.ratio'));
  assert.equal(byId(r, 'balatro.jokers.j_joker').label, 'Joker');
  const plain = await Ports.get('balatro').parse(new TextEncoder().encode(f.lua), 'profile.jkr');
  assert.equal(JSON.stringify(plain), JSON.stringify(r));
});

test('enshrouded: container opens; no stats are claimed, with a clear message', async () => {
  const f = enMake(1);
  const blocks = readBlocks(f.bytes);
  assert.equal(blocks.length, 2); assert.deepEqual([...blocks[0]], [...f.payload]);
  await assert.rejects(Ports.get('enshrouded').parse(f.bytes, f.fileName), e => e instanceof PortError && /cannot yet find/.test(e.message));
  assert.ok(Ports.get('enshrouded').sniff(f.bytes, 'character1.ksd') > 0.5);
});

test('sniffAll never throws and ignores nonsense', () => {
  assert.deepEqual(Ports.sniffAll(new Uint8Array(0), ''), []);
  assert.deepEqual(Ports.sniffAll(new Uint8Array(64).fill(7), 'x.bin'), []);
});
