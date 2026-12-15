'use strict';

// Regression tests for taxi stage skips and the boarding-cancel safety boundary.
// Run with: node tools/test_taxi_skips.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'vida2.js'), 'utf8');

function extractFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Could not find ${name} in vida2.js`);
  const body = source.indexOf('{', start);
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Unclosed function ${name}`);
}

function vector(x = 0, z = 0, y = 0) {
  return {
    x, y, z,
    clone() { return vector(this.x, this.z, this.y); },
    copy(v) { this.x = v.x; this.y = v.y || 0; this.z = v.z; return this; },
    set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; return this; },
  };
}

function baseRide(phase = 'board') {
  return {
    id: 'bank', phase, C: { id: 'eco', ico: '🚕' }, cost: 1400, social: null,
    mot: 'Mateus', car: 'Kandonga', plate: 'LD-12-34-AB',
    g: { position: vector(20, 30), rotation: { y: 0.4 } },
    driver: { g: {} }, pts: [[20, 30], [25, 30], [80, 40]], i: 0, len: 60, done: 0,
    boardStep: 'enter', boardT: 0, boardPathReady: false,
    boardSafe: vector(3, 4), boardSafeYaw: 1.1,
    cam0: { camDist: 10, camPitch: .4, camYaw: .2 },
  };
}

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

function uiHarness(ride) {
  const el = { innerHTML: '', classList: { add() {}, remove() {} } };
  const sandbox = {
    V2: { ride },
    LOC_POS: { bank: { n: 'Banco Palanca' } },
    document: { getElementById: () => el, body: { insertAdjacentHTML() {} } },
    esc: value => String(value), kzShort: value => `${value} Kz`,
    v2RideFinish() {}, v2RideCancel() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction('v2RideUI'), sandbox);
  sandbox.v2RideUI();
  return { html: el.innerHTML, sandbox };
}

test('ride UI offers separate arrival, boarding and destination skips', () => {
  const ride = baseRide('arrive');
  assert.match(uiHarness(ride).html, /Saltar espera/);
  ride.phase = 'board'; ride.boardStep = 'enter';
  let html = uiHarness(ride).html;
  assert.match(html, /Saltar embarque/);
  assert.match(html, /onclick="v2RideSkip\(\)"/);
  ride.phase = 'drive';
  html = uiHarness(ride).html;
  assert.match(html, /Saltar até Banco Palanca/);
  ride.phase = 'alight';
  html = uiHarness(ride).html;
  assert.match(html, /Concluir/);
  assert.doesNotMatch(html, /onclick="v2RideSkip\(\)"/);
});

test('skipping the wait moves the taxi to pickup and still leaves boarding as a separate stage', () => {
  const ride = baseRide('arrive');
  ride.g.position = vector(-6, -7);
  ride.pts = [[0, 0], [5, 0], [20, 30]];
  const playerPos = vector(1, 2);
  const sandbox = {
    V2: { ride }, playerPos, playerYaw: .7,
    camera: null, v2RideUI() {}, v2RideFinish() {},
    v2TaxiDoor() {}, v2TaxiDriverPose() {},
  };
  vm.createContext(sandbox);
  vm.runInContext([extractFunction('v2RideStartDrive'), extractFunction('v2RideSkip')].join('\n'), sandbox);
  sandbox.v2RideSkip();
  assert.equal(ride.phase, 'board');
  assert.equal(ride.boardStep, 'approach');
  assert.equal(ride.g.position.x, 0);
  assert.equal(ride.g.position.z, 0);
  assert.equal(ride.boardPathReady, false, 'safe boarding route is recalculated after arrival skip');
  assert.equal(playerPos.x, 1, 'the arrival skip must not teleport the passenger to the destination');
  assert.equal(ride.i, 0, 'the actual trip has not begun');
});

test('skipping boarding starts the drive without teleporting to the destination', () => {
  const ride = baseRide('board');
  const playerPos = vector(3, 4);
  const player = { g: { visible: true, position: vector(3, 4) } };
  const calls = { door: [], sound: 0 };
  const sandbox = {
    V2: { ride }, playerPos, playerYaw: 1.1, player,
    SND: { play: () => { calls.sound++; } },
    v2TaxiDoor: (_ride, amount) => calls.door.push(amount),
    v2RideUI() {}, v2RideFinish() {}, v2TaxiDriverPose() {}, camera: null,
  };
  vm.createContext(sandbox);
  vm.runInContext([extractFunction('v2RideStartDrive'), extractFunction('v2RideSkip')].join('\n'), sandbox);
  sandbox.v2RideSkip();
  assert.equal(ride.phase, 'drive');
  assert.equal(ride.done, 0);
  assert.equal(ride.g.position.x, 20);
  assert.equal(ride.g.position.z, 30);
  assert.equal(playerPos.x, 3, 'keep the safe sidewalk position until the first moving drive tick');
  assert.equal(player.g.visible, false);
  assert.deepEqual(calls.door, [0]);
  assert.equal(calls.sound, 1);
  assert.equal(ride.skipBoardSafe.pos.x, 3);
  assert.equal(ride.skipBoardSafe.pos.z, 4);
});

test('cancel immediately after skipping boarding restores the safe position and full fare', () => {
  const ride = baseRide('board');
  const safe = vector(3, 4);
  ride.boardSafe = safe.clone(); ride.boardSafeYaw = 1.1;
  const playerPos = vector(99, 99);
  const player = {
    sitSpot: {}, sitSeat: {},
    g: {
      visible: false, position: vector(),
      rotation: { y: 0, set() {} },
    },
  };
  const sandbox = {
    V2: { ride }, playerPos, playerYaw: -1, player,
    SND: { play() {} }, v2TaxiDoor() {},
    v2RideUI() {}, v2RideFinish() {}, v2TaxiDriverPose() {}, camera: null,
    v2RideNotDeparted: null, v2RideBoardSafe: null, v2RideBoardSafeYaw: null,
    v2RideAbort: null,
    worldScene: { remove() {} },
    G: { dinheiro: 0 }, camDist: 14, camPitch: .6, camYaw: 2,
    panelId: null, modalOpen: false, phoneApp: null, uiBlocked: true,
    collide() {}, collideTraffic() {}, PLAYER_RADIUS: .45,
    save() {}, refresh() {}, toast() {}, kzShort: value => `${value} Kz`,
  };
  vm.createContext(sandbox);
  vm.runInContext([
    extractFunction('v2RideStartDrive'), extractFunction('v2RideSkip'),
    extractFunction('v2RideNotDeparted'), extractFunction('v2RideBoardSafe'),
    extractFunction('v2RideBoardSafeYaw'), extractFunction('v2RideAbort'),
    extractFunction('v2RideCancel'),
  ].join('\n'), sandbox);
  sandbox.v2RideSkip();
  sandbox.v2RideCancel();
  assert.equal(sandbox.V2.ride, null);
  assert.equal(sandbox.G.dinheiro, 1400, 'no fare is retained before the trip moves');
  assert.equal(playerPos.x, 3);
  assert.equal(playerPos.z, 4);
  assert.equal(sandbox.playerYaw, 1.1);
  assert.equal(player.g.visible, true);
});

test('skipping a drive ends at the final stop and begins the alighting stage', () => {
  const ride = baseRide('drive');
  const playerPos = vector();
  const cameraPosition = vector();
  const sandbox = {
    V2: { ride }, playerPos, playerYaw: 0, camera: { position: cameraPosition }, camYaw: 0, camDist: 11,
    v2RideUI() {}, v2RideFinish() {}, v2TaxiDoor() {}, v2TaxiDriverPose() {},
  };
  vm.createContext(sandbox);
  vm.runInContext([extractFunction('v2RideStartDrive'), extractFunction('v2RideSkip')].join('\n'), sandbox);
  sandbox.v2RideSkip();
  assert.equal(ride.phase, 'alight');
  assert.equal(ride.done, ride.len);
  assert.equal(ride.i, ride.pts.length);
  assert.equal(ride.g.position.x, 80);
  assert.equal(ride.g.position.z, 40);
  assert.equal(playerPos.x, 80);
  assert.equal(playerPos.z, 40);
});

test('immediate completion uses a clear taxi exit instead of leaving the player inside the car', () => {
  const ride = baseRide('alight');
  const playerPos = vector(20, 30);
  const safeExit = vector(22, 31);
  const calls = { end: 0, clear: 0 };
  const sandbox = {
    V2: { ride }, playerPos, PLAYER_RADIUS: .45,
    v2TaxiSeatPoint: () => vector(20, 30),
    v2TaxiSafeExitPoint: () => safeExit,
    collide() {}, collideTraffic() {},
    v2RideEnd() { calls.end++; },
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction('v2RideFinish'), sandbox);
  sandbox.v2RideFinish();
  assert.equal(playerPos.x, 22);
  assert.equal(playerPos.z, 31);
  assert.equal(calls.end, 1);
});

console.log(`\n${passed} taxi-skip regression tests passed.`);
