'use strict';

// Regression checks for demand-driven 3D road traffic.
// Run with: node tools/test_traffic_demand.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const city = fs.readFileSync(path.join(root, 'city.js'), 'utf8');
const extraCity = fs.readFileSync(path.join(root, 'mundo.js'), 'utf8');
const taxi = fs.readFileSync(path.join(root, 'vida2.js'), 'utf8');

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

test('Luanda no longer creates autonomous traffic loops', () => {
  assert.doesNotMatch(city, /\bvans\.push\s*\(/, 'city.js must not populate ambient traffic');
  assert.doesNotMatch(city, /const nV = LITE \? 5/, 'graphics settings must not spawn background cars');
  assert.doesNotMatch(extraCity, /\bvans\.push\s*\(/, 'mundo.js must not add a second ambient traffic loop');
});

test('a taxi vehicle is spawned only by an active ride request', () => {
  const start = taxi.indexOf('function v2Taxi(id, clsId, socialOpts)');
  assert.notEqual(start, -1, 'v2Taxi must exist');
  const end = taxi.indexOf('\nfunction v2RideUI()', start);
  assert.notEqual(end, -1, 'v2Taxi boundary must exist');
  const request = taxi.slice(start, end);
  assert.match(request, /if \(!G \|\| !LOC_POS\[id\] \|\| mode !== 'game'\) return/);
  assert.match(request, /if \(V2\.ride\) return toast/);
  assert.match(request, /const g = v2TaxiModel\(C\.id\); g\.visible = true; worldScene\.add\(g\)/);
  assert.match(taxi, /V2\.leaving = \{ g: R_\.g, driver: R_\.driver/);
  assert.match(taxi, /if \(Lv\.t > 3\.2\) \{ worldScene\.remove\(Lv\.g\)/, 'the taxi clears from the scene after the ride');
});

console.log(`\n${passed} demand-driven traffic tests passed.`);
