'use strict';

// Geometry regression checks for the Luanda street scene.
// Run with: node tools/test_city_layout.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const city = fs.readFileSync(path.join(__dirname, '..', 'city.js'), 'utf8');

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

const sandbox = { ROAD_W: 10 };
vm.createContext(sandbox);
vm.runInContext(extractFunction(city, 'crosswalkMarks'), sandbox);
const center = { x: 0, z: 10 }, marks = sandbox.crosswalkMarks(center.x, center.z);
assert.equal(marks.length, 28, 'each intersection should have four pedestrian crossings');
for (const [x, z, width, depth] of marks) {
  assert.ok(x - width / 2 >= center.x - sandbox.ROAD_W / 2 - 1e-9, 'stripe begins within the asphalt width');
  assert.ok(x + width / 2 <= center.x + sandbox.ROAD_W / 2 + 1e-9, 'stripe ends within the asphalt width');
  assert.ok(z - depth / 2 >= center.z - sandbox.ROAD_W / 2 - 1e-9, 'stripe begins within the asphalt length');
  assert.ok(z + depth / 2 <= center.z + sandbox.ROAD_W / 2 + 1e-9, 'stripe ends within the asphalt length');
}
console.log('✓ all 28 crosswalk marks sit on the road surface, not the sidewalk');
