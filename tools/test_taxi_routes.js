'use strict';

// Regression tests for the safety boundary between taxi boarding and normal auto-walking.
// Run with: node tools/test_taxi_routes.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'vida2.js'), 'utf8');

function extractFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Could not find ${name} in vida2.js`);
  const body = source.indexOf('{', start);
  assert.notEqual(body, -1, `Could not find body of ${name}`);
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Unclosed function ${name}`);
}

const BANK = Object.freeze({ x: 30, z: -46.8 });
function harness({ route = null, clear = () => true } = {}) {
  const calls = { route: [], clear: [] };
  const sandbox = {
    PLAYER_RADIUS: 0.45,
    LOC_POS: { bank: BANK },
    v2RouteTo(...args) {
      calls.route.push(args);
      return route;
    },
    v2Clear(...args) {
      calls.clear.push(args);
      return clear(...args);
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(`${extractFunction('v2TaxiWalkPath')}\n${extractFunction('v2Route')}`, sandbox);
  return { api: sandbox, calls };
}

function resultIs(result, expected) {
  assert.equal(JSON.stringify(result), JSON.stringify(expected));
}

let passed = 0;
function test(name, run) {
  run();
  passed++;
  console.log(`✓ ${name}`);
}

// Endpoints are clear, but a wall/building blocks the direct segment between them.
function blockedCenterline(x0, z0, x1, z1) {
  const crossesBlock = Math.abs(z0) < 0.001 && Math.abs(z1) < 0.001 &&
    Math.min(x0, x1) < 6 && Math.max(x0, x1) > 4;
  return !crossesBlock;
}

test('rejects direct fallback when no route exists and the segment is blocked', () => {
  const h = harness({ route: null, clear: blockedCenterline });
  const result = h.api.v2TaxiWalkPath({ x: 0, z: 0 }, { x: 10, z: 0 });
  assert.equal(result, null);
  assert.equal(h.calls.clear.length, 1, 'checks the complete from-to segment');
  resultIs(h.calls.clear[0].slice(0, 4), [0, 0, 10, 0]);
});

test('rejects direct fallback when a returned waypoint segment is blocked', () => {
  const h = harness({ route: [[5, 0], [10, 0]], clear: blockedCenterline });
  const result = h.api.v2TaxiWalkPath({ x: 0, z: 0 }, { x: 10, z: 0 });
  assert.equal(result, null);
  assert.ok(h.calls.clear.some(args => args[0] === 0 && args[1] === 0 && args[2] === 10 && args[3] === 0),
    'fallback must validate the full segment, not only the target point');
});

test('allows a direct fallback only when its complete segment is clear', () => {
  const h = harness({ route: null });
  resultIs(h.api.v2TaxiWalkPath({ x: 0, z: 0 }, { x: 10, z: 0 }), [[10, 0]]);
});

test('keeps a valid multi-waypoint taxi approach', () => {
  const path = [[5, 2], [10, 2]];
  const h = harness({ route: path });
  resultIs(h.api.v2TaxiWalkPath({ x: 0, z: 0 }, { x: 10, z: 2 }), path);
});

test('requests validated taxi routing without changing general auto-walking mode', () => {
  const h = harness({ route: [[1, 1]] });
  h.api.v2TaxiWalkPath({ x: 0, z: 0 }, { x: 1, z: 1 });
  assert.equal(h.calls.route[0][2], false, 'taxi approach stays pedestrian');
  assert.equal(h.calls.route[0][3], true, 'taxi approach requests strict safe-route mode');

  h.api.v2Route({ x: 0, z: 0 }, 'bank', false);
  assert.equal(h.calls.route[1][2], false, 'general auto-walking keeps the legacy route mode');
  assert.equal(h.calls.route[1][3], false, 'general auto-walking does not inherit taxi strict mode');
  assert.equal(h.calls.route[1][1], BANK);
});

console.log(`\n${passed} taxi-route regression tests passed.`);
