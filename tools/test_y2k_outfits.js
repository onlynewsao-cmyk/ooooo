'use strict';

// Regression tests for the Y2K avatar wardrobe and its 3D flared-jeans cut.
// Run with: node tools/test_y2k_outfits.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const logic = fs.readFileSync(path.join(root, 'logic.js'), 'utf8');
const world = fs.readFileSync(path.join(root, 'world.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'ui.js'), 'utf8');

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

const y2kStart = logic.indexOf('const Y2K_PALETTES = [');
const y2kEnd = logic.indexOf('\nfunction avatarCfg(', y2kStart);
assert.notEqual(y2kStart, -1, 'Could not find the Y2K catalogue');
assert.notEqual(y2kEnd, -1, 'Could not find the end of the Y2K catalogue');
const sandbox = {
  OUTFITS: { y2k_denim: {}, y2k_cargo: {}, y2k_luanda: {} },
  SHOP_OUTFITS: { y2k_denim: 65000, y2k_cargo: 78000, y2k_luanda: 92000 },
};
vm.createContext(sandbox);
vm.runInContext(logic.slice(y2kStart, y2kEnd), sandbox);
const capsuleCount = vm.runInContext('Y2K_CAPSULE_COUNT', sandbox);
const palettes = vm.runInContext('Y2K_PALETTES', sandbox);
const cuts = vm.runInContext('Y2K_CUTS', sandbox);
const generatedIds = Object.keys(sandbox.OUTFITS).filter(id => /^y2k_\d{3}$/.test(id));
const shopY2K = Object.keys(sandbox.SHOP_OUTFITS).filter(id => id.startsWith('y2k'));

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

test('expands the buyable capsule to 160 looks plus its three curated outfits', () => {
  assert.equal(cuts.length, 16);
  assert.equal(palettes.length, 10);
  assert.equal(capsuleCount, 160);
  assert.equal(generatedIds.length, 160);
  assert.equal(shopY2K.length, 163);
  assert.ok(generatedIds.every(id => typeof sandbox.SHOP_OUTFITS[id] === 'number' && sandbox.SHOP_OUTFITS[id] > 0));
});

test('preserves existing generated outfit IDs and adds the new cuts after them', () => {
  assert.equal(sandbox.OUTFITS.y2k_001.t, 'Y2K · Denim & Chrome · Fuchsia');
  assert.equal(sandbox.OUTFITS.y2k_010.t, 'Y2K · Denim & Chrome · Púrpura');
  assert.equal(sandbox.OUTFITS.y2k_011.t, 'Y2K · Cargo Tech · Fuchsia');
  assert.equal(sandbox.OUTFITS.y2k_120.t, 'Y2K · Chrome Angel · Púrpura');
  assert.equal(sandbox.OUTFITS.y2k_121.t, 'Y2K · Disco Flare · Fuchsia');
  assert.equal(sandbox.OUTFITS.y2k_160.t, 'Y2K · Bucket Hat Rave · Púrpura');
});

test('adds a flared-jeans silhouette without changing older capsule looks', () => {
  const old = sandbox.OUTFITS.y2k_120.spec('#fff', { genero: 'F' });
  const flare = sandbox.OUTFITS.y2k_121.spec('#fff', { genero: 'F' });
  assert.equal(old.skirtLong, true);
  assert.equal(old.flare, undefined);
  assert.equal(flare.flare, true);
  assert.equal(flare.pantsStripe.length, 2);
});

test('adds a gender-aware mini-skirt, jersey shorts with socks, and bucket-hat set', () => {
  const miniF = sandbox.OUTFITS.y2k_131.spec('#fff', { genero: 'F' });
  const miniM = sandbox.OUTFITS.y2k_131.spec('#fff', { genero: 'M' });
  const jersey = sandbox.OUTFITS.y2k_141.spec('#fff', { genero: 'M' });
  const bucket = sandbox.OUTFITS.y2k_151.spec('#fff', { genero: 'F' });
  assert.ok(Array.isArray(miniF.skirt));
  assert.equal(miniF.shorts, true);
  assert.equal(miniF.skirtLong, false);
  assert.equal(miniM.skirt, undefined);
  assert.equal(jersey.shorts, true);
  assert.equal(jersey.socks, palettes[0][3]);
  assert.ok(jersey.pantsStripe);
  assert.ok(bucket.extras.includes('chapeu'));
});

test('wearable flares are passed through to the avatar leg geometry and widen the hem', () => {
  assert.match(world, /const LG = \(a, b, grow = 0, bag = false, flare = false\) => legGeo\(fem, B, M01, a, b, grow, bag, flare\)/);
  assert.match(world, /!!cfg\.baggy, !!cfg\.flare/);
  class Vector2 { constructor(x, y) { this.x = x; this.y = y; } }
  class LatheGeometry {
    constructor(points) {
      this.points = points;
      this.attributes = { position: { count: points.length, getZ: () => 0, setZ: () => {} } };
      this.userData = {};
    }
    computeVertexNormals() {}
  }
  const geometry = { T: { Vector2, LatheGeometry }, _lg: {}, profSample: points => points };
  vm.createContext(geometry);
  vm.runInContext(extractFunction(world, 'legGeo'), geometry);
  const straight = geometry.legGeo(false, 1, 1, -.86, .05, .01, true, false);
  const flared = geometry.legGeo(false, 1, 1, -.86, .05, .01, true, true);
  const radiusAt = (shape, y) => shape.points.reduce((best, p) => Math.abs(p.y - y) < Math.abs(best.y - y) ? p : best).x;
  assert.ok(radiusAt(flared, -.8) > radiusAt(straight, -.8) + .02);
});

test('wardrobe and boutique copy use the live capsule count instead of a stale hard-coded total', () => {
  assert.match(ui, /Y2K_CAPSULE_COUNT/);
  assert.match(ui, /Y2K_CUTS\.length/);
  assert.match(ui, /Y2K_PALETTES\.length/);
  assert.doesNotMatch(ui, /120 looks Y2K/);
  assert.doesNotMatch(ui, /y2k\.length - 120/);
});

console.log(`\n${passed} Y2K outfit checks passed.`);
