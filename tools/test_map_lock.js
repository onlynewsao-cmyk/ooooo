'use strict';

// Regression tests: Luanda is the only public 3D map; other provinces stay dev-only.
// Run with: node tools/test_map_lock.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const logic = fs.readFileSync(path.join(root, 'logic.js'), 'utf8');
const prov = fs.readFileSync(path.join(root, 'prov.js'), 'utf8');
const angola = fs.readFileSync(path.join(root, 'angola.js'), 'utf8');
const city = fs.readFileSync(path.join(root, 'city.js'), 'utf8');
const world = fs.readFileSync(path.join(root, 'world.js'), 'utf8');
const mpClient = fs.readFileSync(path.join(root, 'mp.js'), 'utf8');
const vida = fs.readFileSync(path.join(root, 'vida.js'), 'utf8');

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Could not find ${name}`);
  const body = source.indexOf('{', start);
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Unclosed function ${name}`);
}

const LUANDA = { n: 'Luanda', m: ['Ingombota', 'Viana'] };
const BENGUELA = { n: 'Benguela', m: ['Benguela', 'Catumbela'] };
function harness(city = { prov: 'Luanda', mun: 'Ingombota' }, creator = false) {
  const calls = { toast: [], save: 0, logs: [], doAct: 0, provApply: 0, provRestore: 0, provTP: 0, after: 0 };
  const sandbox = {
    ACTIVE_PROVINCE: 'Luanda',
    PROVINCIAS: [LUANDA, BENGUELA],
    ANG_KM: { Luanda: 0, Benguela: 540 },
    G: { vivo: true, idade: 20, criador: creator, cidade: city, visitando: null, log: [] },
    USER: { adm: creator },
    adulto: () => true,
    pick: list => list[0],
    viajarPreco: () => 100,
    viajarHoras: () => 1,
    addLog: text => calls.logs.push(text),
    save: () => { calls.save++; },
    toast: text => calls.toast.push(text),
    doAct: () => { calls.doAct++; },
    after: () => { calls.after++; },
    SND: { play: () => {} },
    worldScene: {}, mode: 'game', PROV: { at: null },
    provApply: () => { calls.provApply++; },
    provRestore: () => { calls.provRestore++; },
    provTP: () => { calls.provTP++; },
  };
  vm.createContext(sandbox);
  vm.runInContext([
    extractFunction(logic, 'hasCreatorMapAccess'),
    extractFunction(logic, 'isProvincePlayable'),
    extractFunction(logic, 'normalizePlayableProvince'),
    extractFunction(logic, 'viajarPara'),
    extractFunction(logic, 'moveCity'),
    extractFunction(prov, 'provSync'),
  ].join('\n'), sandbox);
  return { sandbox, calls };
}

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

test('only Luanda is open to regular players; Creator can inspect dev maps', () => {
  const { sandbox } = harness();
  assert.equal(sandbox.isProvincePlayable('Luanda'), true);
  assert.equal(sandbox.isProvincePlayable('Benguela'), false);
  sandbox.USER.adm = true;
  assert.equal(sandbox.isProvincePlayable('Benguela'), true);
});

test('migrates an old visit back to its Luanda home and saves once', () => {
  const { sandbox, calls } = harness({ prov: 'Benguela', mun: 'Catumbela' });
  sandbox.G.visitando = { prov: 'Luanda', mun: 'Viana' };
  assert.equal(sandbox.normalizePlayableProvince(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.G.cidade)), { prov: 'Luanda', mun: 'Viana' });
  assert.equal(sandbox.G.visitando, null);
  assert.equal(calls.save, 1);
  assert.equal(calls.logs.length, 1);
  assert.equal(sandbox.normalizePlayableProvince(), false);
  assert.equal(calls.save, 1);
});

test('moves settled legacy characters to Luanda without resetting their game state', () => {
  const { sandbox } = harness({ prov: 'Benguela', mun: 'Catumbela' });
  sandbox.G.dinheiro = 123456;
  sandbox.G.stats = { felicidade: 84 };
  assert.equal(sandbox.normalizePlayableProvince(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.G.cidade)), { prov: 'Luanda', mun: 'Ingombota' });
  assert.equal(sandbox.G.dinheiro, 123456);
  assert.equal(sandbox.G.stats.felicidade, 84);
});

test('does not trust a stale saved Creator flag after admin access is removed', () => {
  const { sandbox } = harness({ prov: 'Benguela', mun: 'Catumbela' });
  sandbox.G.criador = true; // legacy save flag is not authorization
  sandbox.USER.adm = false;
  assert.equal(sandbox.isProvincePlayable('Benguela'), false);
  assert.equal(sandbox.normalizePlayableProvince(), true);
  assert.equal(sandbox.G.cidade.prov, 'Luanda');
});

test('blocks travel and permanent moves to provinces under development for regular players', () => {
  const { sandbox, calls } = harness();
  sandbox.viajarPara('Benguela', 'aviao');
  sandbox.moveCity('Benguela');
  assert.equal(calls.toast.length, 2);
  assert.equal(calls.doAct, 0);
  assert.ok(calls.toast.every(text => text.includes('em desenvolvimento')));
});

test('Creator retains direct travel and relocation access to development maps', () => {
  const { sandbox, calls } = harness(undefined, true);
  sandbox.viajarPara('Benguela', 'aviao');
  assert.equal(sandbox.G.cidade.prov, 'Benguela');
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.G.visitando)), { prov: 'Luanda', mun: 'Ingombota' });
  assert.equal(calls.provApply, 1);
  sandbox.G.visitando = null;
  sandbox.moveCity('Luanda');
  assert.equal(sandbox.G.cidade.prov, 'Luanda');
});

test('normalizes legacy location before the 3D map is switched', () => {
  const { sandbox, calls } = harness({ prov: 'Benguela', mun: 'Catumbela' });
  sandbox.provSync('casa');
  assert.equal(sandbox.G.cidade.prov, 'Luanda');
  assert.equal(calls.provApply, 0);
  assert.equal(calls.provTP, 0);
});

test('province switching removes the old dev bound and restores Luanda bounds', () => {
  const luandaWalk = [
    { x0: -178, x1: 178, z0: -100, z1: 148 },
    { x0: -154, x1: -146, z0: -116, z1: -99 },
    { x0: -172, x1: -18, z0: -141, z1: -114 },
  ];
  const sandbox = {
    PROV: { at: null, saved: null, built: {}, walkBase: luandaWalk.length },
    WALK: luandaWalk.map(r => ({ ...r })),
    PROV_IDS: [], LOC_POS: {}, HIT_BOXES: {}, markers: {}, worldScene: {},
    provBuild: P => ({ walk: P.walk }), provNomes: () => ({}),
    buildHits: () => {}, placeCasa: () => {}, casaZ: null,
  };
  vm.createContext(sandbox);
  vm.runInContext([extractFunction(prov, 'provRestore'), extractFunction(prov, 'provApply')].join('\n'), sandbox);
  const benguellaWalk = { x0: -165, x1: 165, z0: 775, z1: 1025 };
  const bengoWalk = { x0: 305, x1: 635, z0: 775, z1: 1025 };
  sandbox.provApply({ n: 'Benguela', walk: benguellaWalk });
  assert.equal(sandbox.PROV.at, 'Benguela');
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.WALK)), [...luandaWalk, benguellaWalk]);
  sandbox.provApply({ n: 'Bengo', walk: bengoWalk });
  assert.equal(sandbox.PROV.at, 'Bengo');
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.WALK)), [...luandaWalk, bengoWalk]);
  sandbox.provRestore();
  assert.equal(sandbox.PROV.at, null);
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.WALK)), luandaWalk);
});

test('actual movement collision path clamps players in Luanda and provincial bounds', () => {
  const clamp = extractFunction(city, 'clampLand');
  const collide = extractFunction(world, 'collide');
  const move = extractFunction(world, 'movePlayerWithCollisions');
  const luandaWalk = [
    { x0: -178, x1: 178, z0: -100, z1: 148 },
    { x0: -154, x1: -146, z0: -116, z1: -99 },
    { x0: -172, x1: -18, z0: -141, z1: -114 },
  ];
  const devWalk = { x0: -165, x1: 165, z0: 775, z1: 1025 };
  const sandbox = { WALK: luandaWalk, colliders: [], PLAYER_RADIUS: 0.45, collideTraffic: () => {} };
  vm.createContext(sandbox);
  vm.runInContext([clamp, collide, move].join('\n'), sandbox);
  const luandaPlayer = { x: 0, z: 0 };
  sandbox.movePlayerWithCollisions(luandaPlayer, 300, 0);
  assert.equal(luandaPlayer.x, 178);
  const islandPlayer = { x: -100, z: -125 };
  sandbox.movePlayerWithCollisions(islandPlayer, 0, -100);
  assert.equal(islandPlayer.z, -141);
  sandbox.WALK = [...luandaWalk, devWalk]; // province apply keeps Luanda's base bounds and adds one active dev region
  const devPlayer = { x: 0, z: 900 };
  sandbox.movePlayerWithCollisions(devPlayer, 300, 0);
  assert.equal(devPlayer.x, 165);
  const devNorthPlayer = { x: 0, z: 900 };
  sandbox.movePlayerWithCollisions(devNorthPlayer, 0, 200);
  assert.equal(devNorthPlayer.z, 1025);
});

test('development province UI is non-selectable for ordinary players', () => {
  assert.match(angola, /isProvincePlayable\(P\)/);
  assert.match(angola, /disabled title="Em desenvolvimento"/);
  assert.match(angola, /Luanda é o único mapa jogável nesta fase/);
  assert.match(logic, /const prov = PROVINCIAS\.find\(p => p\.n === ACTIVE_PROVINCE\)/);
});

test('multiplayer street checks account for province room suffixes', () => {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext([extractFunction(mpClient, 'mpRoomBase'), extractFunction(mpClient, 'mpIsStreet')].join('\n'), sandbox);
  assert.equal(sandbox.mpIsStreet('rua@Luanda'), true);
  assert.equal(sandbox.mpIsStreet('rua@Benguela'), true);
  assert.equal(sandbox.mpIsStreet('iv:banco@Luanda'), false);
  assert.match(vida, /mpIsStreet\(MP\.room\)/);
  assert.match(vida, /mpIsStreet\(a\.room\)/);
  assert.match(mpClient, /if \(!mpIsStreet\(MP\.room\) \|\| !MP\.others\.size/);
});

console.log(`\n${passed} map-lock regression tests passed.`);
