'use strict';

// Geometry regression checks: static street furniture/vegetation must not occupy asphalt.
// Run with: node tools/test_road_objects.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const city = fs.readFileSync(path.join(root, 'city.js'), 'utf8');
const extraCity = fs.readFileSync(path.join(root, 'mundo.js'), 'utf8');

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

const gridMatch = city.match(/const CITY_XS = (\[[^\]]+\]), CITY_ZS = (\[[^\]]+\]);/);
const roadWidthMatch = city.match(/const ROAD_W = (\d+(?:\.\d+)?), SIDE =/);
assert.ok(gridMatch, 'Could not read the city road grid');
assert.ok(roadWidthMatch, 'Could not read the asphalt width');
const grid = vm.runInNewContext(`({ xs: ${gridMatch[1]}, zs: ${gridMatch[2]} })`);
const roadHalf = Number(roadWidthMatch[1]) / 2;

// Keep these bounds in sync with the road() calls in city.js and mundo.js.
assert.match(city, /road\(-178, -88, 178, -88\)/);
assert.match(city, /CITY_ZS\.slice\(1\)\.forEach\(z => road\(-178, z, 178, z\)\)/);
assert.match(city, /CITY_XS\.forEach\(x => road\(x, -88, x, 148\)\)/);
assert.match(city, /road\(-176, -118, -14, -118\)/);
assert.match(extraCity, /road\(-178, Z, 178, Z\); X\.forEach\(x => \{ road\(x, 148, x, Z\)/);
const avenueMatch = extraCity.match(/const MU_AV = (\d+(?:\.\d+)?);/);
assert.ok(avenueMatch, 'Could not read the transport avenue location');
const avenueZ = Number(avenueMatch[1]);

const roads = [
  ...grid.zs.map(z => ({ x0: -178, x1: 178, z0: z - roadHalf, z1: z + roadHalf, name: `horizontal z=${z}` })),
  ...grid.xs.map(x => ({ x0: x - roadHalf, x1: x + roadHalf, z0: -88, z1: avenueZ, name: `vertical x=${x}` })),
  { x0: -176, x1: -14, z0: -118 - roadHalf, z1: -118 + roadHalf, name: 'Ilha z=-118' },
  { x0: -178, x1: 178, z0: avenueZ - roadHalf, z1: avenueZ + roadHalf, name: `avenue z=${avenueZ}` },
];

function intersects(a, b) {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
}
function centeredBox(x, z, halfX, halfZ) {
  return { x0: x - halfX, x1: x + halfX, z0: z - halfZ, z1: z + halfZ };
}
function roadHits(box) {
  return roads.filter(road => intersects(box, road)).map(road => road.name);
}

// Capture the actual placements emitted by streetProps(), rather than maintaining a duplicate list.
const props = [];
const capture = kind => (x, z, third) => props.push({
  kind, x: Number(x), z: Number(z), angle: typeof third === 'number' ? Number(third) : 0,
});
const context = {
  ROAD_W: Number(roadWidthMatch[1]),
  paragem: capture('paragem'),
  banca: capture('banca'),
  mupi: capture('mupi'),
  caixote: capture('caixote'),
};
vm.createContext(context);
vm.runInContext(`${extractFunction(city, 'streetProps')}\nstreetProps();`, context);

const propConflicts = [];
for (const p of props) {
  let halfX, halfZ;
  if (p.kind === 'paragem') {
    // Roof/shelter dimensions 4.2 x 1.7, with a little margin for its bench and supports.
    const c = Math.abs(Math.cos(p.angle)), s = Math.abs(Math.sin(p.angle));
    halfX = c * 2.1 + s * 1.2;
    halfZ = s * 2.1 + c * 1.2;
  } else if (p.kind === 'banca') {
    // Includes the offset umbrella canopy as well as the table and boxes.
    halfX = 2.1; halfZ = 1.7;
  } else if (p.kind === 'caixote') {
    // Worst-case axis-aligned footprint for the randomly rotated 1.66 x 1.06 bin.
    halfX = halfZ = Math.hypot(1.66 / 2, 1.06 / 2);
  } else {
    // The mupi's mast occupies the ground; its panel is above vehicle height.
    halfX = halfZ = .12;
  }
  for (const road of roadHits(centeredBox(p.x, p.z, halfX, halfZ))) {
    propConflicts.push(`${p.kind} at (${p.x}, ${p.z}) overlaps ${road}`);
  }
}

// Also inspect fixed world-space trees and lamps written as literal coordinates.
// Sizes reflect their actual ground colliders in palm(), treeA(), baobab(), and lamp().
const plantFiles = ['city.js', 'mundo.js', 'vida2.js', 'vida3.js', 'vida5.js', 'vida6ev.js'];
const literalPlacement = /\b(palm|treeA|baobab|lamp)\(\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(-?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*,\s*(-?(?:\d+(?:\.\d+)?|\.\d+)))?\s*\)/g;
let plantCount = 0;
const plantConflicts = [];
for (const file of plantFiles) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  for (const match of source.matchAll(literalPlacement)) {
    const kind = match[1], x = Number(match[2]), z = Number(match[3]);
    const scale = match[4] === undefined ? 1 : Number(match[4]);
    const size = kind === 'baobab' ? 2.6 * scale : kind === 'palm' ? .6 : kind === 'treeA' ? .5 : .2;
    plantCount++;
    const hits = roadHits(centeredBox(x, z, size / 2, size / 2));
    if (hits.length) {
      const line = source.slice(0, match.index).split('\n').length;
      plantConflicts.push(`${file}:${line} ${kind} at (${x}, ${z}) overlaps ${hits.join(', ')}`);
    }
  }
}
assert.ok(props.length > 0, 'streetProps scan found no objects');
assert.ok(plantCount > 0, 'static vegetation scan found no placements');
assert.deepEqual([...propConflicts, ...plantConflicts], [], 'street furniture or fixed vegetation is on an asphalt road');
console.log(`✓ ${props.length} street props and ${plantCount} literal tree/lamp placements stay off the asphalt`);
