'use strict';

// Regression tests for the Luanda start migration, residence cleanup and shelter marker.
// Run with: node tools/test_spawn_housing.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const logic = fs.readFileSync(path.join(root, 'logic.js'), 'utf8');
const city = fs.readFileSync(path.join(root, 'city.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'ui.js'), 'utf8');
const world = fs.readFileSync(path.join(root, 'world.js'), 'utf8');
const interiors = fs.readFileSync(path.join(root, 'interiors.js'), 'utf8');
const mapa = fs.readFileSync(path.join(root, 'mapa.js'), 'utf8');
const prov = fs.readFileSync(path.join(root, 'prov.js'), 'utf8');
const vida2 = fs.readFileSync(path.join(root, 'vida2.js'), 'utf8');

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

function extractAssignedFunction(source, name) {
  const start = source.indexOf(`${name} = function ()`);
  assert.notEqual(start, -1, `Could not find assigned function ${name}`);
  const body = source.indexOf('{', start);
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1) + ';';
  }
  throw new Error(`Unclosed assigned function ${name}`);
}

function migrationHarness(game) {
  const calls = { saves: 0, logs: [] };
  const sandbox = {
    G: game,
    ACTIVE_PROVINCE: 'Luanda',
    START_MUNICIPALITY: 'Luanda',
    START_STATE_VERSION: 1,
    save: () => { calls.saves++; },
    addLog: (text, colour) => calls.logs.push({ text, colour }),
  };
  vm.createContext(sandbox);
  vm.runInContext([
    extractFunction(logic, 'normalizeStartingState'),
    extractFunction(logic, 'migrateStartingState'),
  ].join('\n'), sandbox);
  return { sandbox, calls };
}

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

test('Luanda municipality is available and new lives use the exact capital label', () => {
  assert.match(logic, /n: 'Luanda',[^\n]*m: \['Luanda'/);
  assert.match(logic, /cidade:\s*\{\s*prov:\s*prov\.n,\s*mun:\s*START_MUNICIPALITY\s*\}/);
  assert.match(logic, /normalizeStartingState\(true\)/);
});

test('next-login migration moves legacy location to Luanda and clears only active residence', () => {
  const game = {
    v: 2, vivo: true,
    cidade: { prov: 'Benguela', mun: 'Lobito', extra: 'kept' },
    visitando: { prov: 'Huambo', mun: 'Caála' },
    casa: { tipo: 'propria', idx: 0 },
    imoveis: [
      { id: 'vivenda', valor: 987654, mora: true, inq: false, cred: { divida: 1234 } },
      { id: 'quarto', valor: 45678, mora: false, inq: true },
    ],
    dinheiro: 123456, stats: { saude: 81 }, log: [],
  };
  const { sandbox, calls } = migrationHarness(game);
  assert.equal(sandbox.migrateStartingState(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(game.cidade)), { prov: 'Luanda', mun: 'Luanda', extra: 'kept' });
  assert.equal(game.visitando, null);
  assert.deepEqual(JSON.parse(JSON.stringify(game.casa)), { tipo: 'rua' });
  assert.equal(game.imoveis[0].mora, false);
  assert.equal(game.imoveis[0].valor, 987654);
  assert.deepEqual(JSON.parse(JSON.stringify(game.imoveis[0].cred)), { divida: 1234 });
  assert.equal(game.imoveis[1].inq, true);
  assert.equal(game.imoveis[1].mora, false);
  assert.equal(game.dinheiro, 123456);
  assert.deepEqual(JSON.parse(JSON.stringify(game.stats)), { saude: 81 });
  assert.equal(game.startStateVersion, 1);
  assert.equal(calls.saves, 1);
  assert.equal(calls.logs.length, 2);
  assert.equal(sandbox.migrateStartingState(), false);
  assert.equal(calls.saves, 1);
});

test('migration is one-time so later purchased homes survive future logins', () => {
  const game = {
    v: 2, vivo: true, startStateVersion: 1,
    cidade: { prov: 'Luanda', mun: 'Luanda' }, visitando: null,
    casa: { tipo: 'propria', idx: 0 }, imoveis: [{ id: 'vivenda', valor: 700000, mora: true }], log: [],
  };
  const { sandbox, calls } = migrationHarness(game);
  assert.equal(sandbox.migrateStartingState(), false);
  assert.deepEqual(JSON.parse(JSON.stringify(game.casa)), { tipo: 'propria', idx: 0 });
  assert.equal(game.imoveis[0].mora, true);
  assert.equal(calls.saves, 0);
});

test('forced new-life normalization clears a carried-over home but keeps owned assets', () => {
  const game = {
    v: 2, vivo: true, startStateVersion: 1,
    cidade: { prov: 'Benguela', mun: 'Benguela' },
    casa: { tipo: 'arrendada', id: 'quarto' },
    imoveis: [{ id: 'mansao', valor: 9900000, mora: true, inq: false }],
    dinheiro: 8000000,
  };
  const { sandbox } = migrationHarness(game);
  const result = sandbox.normalizeStartingState(true);
  assert.equal(result.homeChanged, true);
  assert.deepEqual(JSON.parse(JSON.stringify(game.cidade)), { prov: 'Luanda', mun: 'Luanda' });
  assert.deepEqual(JSON.parse(JSON.stringify(game.casa)), { tipo: 'rua' });
  assert.equal(game.imoveis[0].mora, false);
  assert.equal(game.imoveis[0].id, 'mansao');
  assert.equal(game.imoveis[0].valor, 9900000);
  assert.equal(game.dinheiro, 8000000);
});

test('homeless saves expose the mission shelter, not a personal-home marker', () => {
  const sandbox = { G: { casa: { tipo: 'rua' } } };
  vm.createContext(sandbox);
  vm.runInContext([extractFunction(city, 'hasActiveResidence'), extractFunction(city, 'locationAvailable')].join('\n'), sandbox);
  assert.equal(sandbox.locationAvailable('casa'), false);
  assert.equal(sandbox.locationAvailable('abrigo'), true);
  sandbox.G.casa = { tipo: 'propria', idx: 0 };
  assert.equal(sandbox.locationAvailable('casa'), true);
  assert.equal(sandbox.locationAvailable('abrigo'), false);
});

test('the no-home world shows the shelter marker and hides the personal-home marker', () => {
  const marker = () => ({
    g: { visible: true, position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } } },
  });
  const sandbox = {
    G: { casa: { tipo: 'rua' } },
    CASA_SPOTS: { musseque: [-150, 66.8], bairro: [-30, 66.8] },
    LOC_POS: { casa: {}, abrigo: {} }, HIT_BOXES: {},
    markers: { casa: marker(), abrigo: marker() }, HITS: [], casaZ: null,
    hasActiveResidence: () => false,
    casaZona: () => 'bairro', zonaCasa: () => ({ t: 'Centro', nivel: 'Bairro' }),
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction(city, 'placeCasa'), sandbox);
  sandbox.placeCasa();
  assert.equal(sandbox.markers.casa.g.visible, false);
  assert.equal(sandbox.markers.abrigo.g.visible, true);
  assert.equal(sandbox.LOC_POS.abrigo.x, -150);
  assert.equal(sandbox.LOC_POS.casa.x, -30);
});

test('province-mode home placement also hides both home and shelter when no residence exists', () => {
  let fallbackCalls = 0;
  const marker = () => ({ g: { visible: true, position: { set() {} } } });
  const sandbox = {
    PROV: { at: 'Benguela', built: { Benguela: { pos: { casa: { x: 10, z: 20 } }, hits: { casa: [10, 20, 2, 2, 2] } } } },
    markers: { casa: marker(), abrigo: marker() }, LOC_POS: { casa: {} }, HIT_BOXES: {},
    hasActiveResidence: () => false, _placeCasaProv: () => { fallbackCalls++; },
  };
  vm.createContext(sandbox);
  vm.runInContext(extractAssignedFunction(prov, 'placeCasa'), sandbox);
  sandbox.placeCasa();
  assert.equal(sandbox.markers.casa.g.visible, false);
  assert.equal(sandbox.markers.abrigo.g.visible, false);
  assert.equal(fallbackCalls, 0);
});

test('direct navigation from an obsolete casa target redirects homeless players to the shelter', () => {
  let opened = null;
  const sandbox = {
    G: { casa: { tipo: 'rua' }, idade: 24, preso: 0 },
    LOC_POS: { casa: { x: -30, z: 66.8 }, abrigo: { x: -150, z: 66.8 } },
    playerPos: { x: -150, z: 66.8 }, mode: 'game', uiBlocked: false, dying: 0, busy: false,
    toast: () => {}, openLocation: id => { opened = id; },
  };
  vm.createContext(sandbox);
  vm.runInContext([
    extractFunction(city, 'hasActiveResidence'),
    extractFunction(city, 'locationAvailable'),
    extractFunction(world, 'tapEnter'),
  ].join('\n'), sandbox);
  sandbox.tapEnter('casa');
  assert.equal(opened, 'abrigo');
  assert.match(interiors, /locationAvailable\(id\)/);
  assert.match(vida2, /function v2Taxi\(id, clsId, socialOpts\)[\s\S]*locationAvailable\(id\)/);
  assert.match(mapa, /locationAvailable\(id\)/);
});

test('automatic street trees stay clear of road crossings and the Welcome entrance', () => {
  const planted = [];
  const sandbox = {
    ROAD_W: 10, CITY_ZS: [-88, -40, 10, 60, 110],
    HIT_BOXES: { welcome: [15, 42, 13, 12, 10] },
    LOC_POS: { welcome: { x: 15, z: 51.2 } },
    treeA: (x, z, scale) => planted.push([x, z, scale]),
  };
  vm.createContext(sandbox);
  vm.runInContext([
    extractFunction(city, 'streetTreeSpotClear'),
    extractFunction(city, 'streetTree'),
  ].join('\n'), sandbox);

  assert.equal(sandbox.streetTree(6.8, 60, .8), false, 'tree should not land in the z=60 crossing');
  assert.equal(sandbox.streetTree(-6.8, 52, .8), false, 'tree should not sit at the edge of that crossing');
  assert.equal(sandbox.streetTree(6.8, 44, .8), false, 'tree should not obstruct the Welcome approach');
  assert.equal(planted.length, 0, 'blocked locations must not create a tree');
  assert.equal(sandbox.streetTree(-126.8, 36, .8), true, 'a clear sidewalk location should remain populated');
  assert.deepEqual(planted, [[-126.8, 36, .8]]);
  assert.match(city, /streetTree\(x - ROAD_W \/ 2 - 1\.8, z, \.8\); streetTree\(x \+ ROAD_W \/ 2 \+ 1\.8, z \+ 8, \.8\);/);
});

test('Welcome building and spawn use a clear building parcel, not the carriageway', () => {
  const sandbox = {
    HIT_BOXES: { welcome: [15, 42, 13, 12, 10] },
    LOC_POS: { welcome: { x: 15, z: 51.2 } },
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction(city, 'safeSpawnForLocation'), sandbox);
  const p = sandbox.safeSpawnForLocation('welcome'), h = sandbox.HIT_BOXES.welcome;
  assert.equal(p.x, 15);
  assert.equal(p.z, 51.2);
  assert.equal(p.yaw, Math.PI);
  // The whole building footprint is between the x=0/60 and z=10/60 roads,
  // outside their 3 m sidewalks as well as the asphalt.
  assert.ok(h[0] - h[2] / 2 > 8 && h[0] + h[2] / 2 < 52, 'building footprint clears road and sidewalk in x');
  assert.ok(h[1] - h[3] / 2 > 18 && h[1] + h[3] / 2 < 52, 'building footprint clears road and sidewalk in z');
  assert.ok(p.x - .45 > 5 && p.x + .45 < 55, 'player radius clears both vertical carriageways');
  assert.ok(p.z - .45 > h[1] + h[3] / 2, 'player radius clears the Welcome facade');
  assert.ok(p.z + .45 < 60 - 10 / 2, 'player radius remains outside the z=60 carriageway');
  assert.match(city, /const WELCOME_SITE = Object\.freeze\(\{ x: 15, z: 42, w: 13, d: 12, entranceZ: 51\.2 \}\)/);
  assert.match(city, /welcome: \[WELCOME_SITE\.x, WELCOME_SITE\.z, WELCOME_SITE\.w, WELCOME_SITE\.d, 10\]/);
  assert.match(city, /bldg\(WX, WZ, WW, WD, 10,/);
  assert.match(city, /groundPatch\(WX - WW \/ 2, welcomeFront, WX \+ WW \/ 2, WELCOME_SITE\.entranceZ \+ \.8,/);
  assert.equal(sandbox.safeSpawnForLocation('bank'), null);
  assert.match(world, /safeSpawnForLocation\(at\)/);
});

test('world entry uses Welcome normally, preserves admin dev-map spawn, and keeps jailed players in cells', () => {
  const sandbox = { G: { preso: 0, cidade: { prov: 'Luanda' } }, ACTIVE_PROVINCE: 'Luanda', isProvincePlayable: () => false };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction(ui, 'entrySpawnLocation'), sandbox);
  assert.equal(sandbox.entrySpawnLocation(), 'welcome');
  sandbox.G.cidade.prov = 'Benguela';
  assert.equal(sandbox.entrySpawnLocation(), 'welcome');
  sandbox.isProvincePlayable = province => province === 'Benguela';
  assert.equal(sandbox.entrySpawnLocation(), 'casa');
  sandbox.G.preso = 2;
  assert.equal(sandbox.entrySpawnLocation(), 'cela');
  assert.match(ui, /if \(G && G\.vivo && typeof migrateStartingState === 'function'\) migrateStartingState\(\)/);
  assert.match(ui, /const spawnAt = entrySpawnLocation\(\)/);
  assert.match(city, /welcome: \{ x: WELCOME_SITE\.x, z: WELCOME_SITE\.entranceZ, ico: '👋', n: 'Welcome · Centro da Comunidade'/);
  assert.match(ui, /PANELS\.abrigo = \{ ico: '⛪', t: 'Abrigo da Missão'/);
  assert.match(interiors, /sceneId = id === 'abrigo' \? 'casa' : id/);
  assert.match(interiors, /const IV_IDS = \['casa', 'abrigo'/);
});

console.log(`\n${passed} spawn-and-housing regression tests passed.`);
