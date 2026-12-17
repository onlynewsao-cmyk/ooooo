'use strict';

// Geometry regression checks for the Luanda street scene.
// Run with: node tools/test_city_layout.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const city = fs.readFileSync(path.join(root, 'city.js'), 'utf8');
const mp = fs.readFileSync(path.join(root, 'mp.js'), 'utf8');
const vida = fs.readFileSync(path.join(root, 'vida.js'), 'utf8');
const extra = fs.readFileSync(path.join(root, 'extra.js'), 'utf8');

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

const sandbox = { ROAD_W: 10, CITY_XS: [-120, -60, 0, 60, 120], CITY_ZS: [-88, -40, 10, 60, 110] };
vm.createContext(sandbox);
const siteMatch = city.match(/const WELCOME_SITE = Object\.freeze\((\{[^}]+\})\);/);
assert.ok(siteMatch, 'the Welcome must use a single, explicit building parcel');
sandbox.WELCOME_SITE = vm.runInNewContext(`(${siteMatch[1]})`);
vm.runInContext([
  extractFunction(city, 'crosswalkStyle'),
  extractFunction(city, 'crosswalkMarks'),
].join('\n'), sandbox);
const overlap = (a, b) => Math.min(a[0] + a[2] / 2, b[0] + b[2] / 2) - Math.max(a[0] - a[2] / 2, b[0] - b[2] / 2) > 1e-6
  && Math.min(a[1] + a[3] / 2, b[1] + b[3] / 2) - Math.max(a[1] - a[3] / 2, b[1] - b[3] / 2) > 1e-6;
const stylesSeen = new Set();
for (const x of sandbox.CITY_XS) for (const z of sandbox.CITY_ZS) {
  const style = sandbox.crosswalkStyle(x, z), marks = sandbox.crosswalkMarks(x, z, style);
  stylesSeen.add(`${style.stripes}:${style.stripe}:${style.length}`);
  assert.equal(marks.length, style.stripes * (z === sandbox.CITY_ZS[0] ? 3 : 4), 'each intersection has a full set of non-edge crossings');
  for (const [mx, mz, width, depth] of marks) {
    const onVerticalStreet = mx - width / 2 >= x - sandbox.ROAD_W / 2 - 1e-9 && mx + width / 2 <= x + sandbox.ROAD_W / 2 + 1e-9;
    const onHorizontalStreet = mz - depth / 2 >= z - sandbox.ROAD_W / 2 - 1e-9 && mz + depth / 2 <= z + sandbox.ROAD_W / 2 + 1e-9;
    assert.ok(onVerticalStreet || onHorizontalStreet, 'every stripe stays inside one of the intersecting asphalt strips');
    assert.ok(width > 0 && depth > 0, 'crosswalk bars have positive dimensions');
  }
  for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
    assert.equal(overlap(marks[i], marks[j]), false, `crosswalk bars must not overlap at (${x}, ${z})`);
  }
}
assert.equal(stylesSeen.size, 3, 'all three redesigned crosswalk patterns are used across the city');
for (const [x, z] of [[-940, 900], [-940, 822], [-940, 978], [-1064, 900], [-816, 900]]) {
  const style = sandbox.crosswalkStyle(x, z), marks = sandbox.crosswalkMarks(x, z, style);
  assert.equal(marks.length, style.stripes * 4, 'province intersections also get four separate crossings');
  for (const [mx, mz, width, depth] of marks) {
    const onVerticalStreet = mx - width / 2 >= x - sandbox.ROAD_W / 2 - 1e-9 && mx + width / 2 <= x + sandbox.ROAD_W / 2 + 1e-9;
    const onHorizontalStreet = mz - depth / 2 >= z - sandbox.ROAD_W / 2 - 1e-9 && mz + depth / 2 <= z + sandbox.ROAD_W / 2 + 1e-9;
    assert.ok(onVerticalStreet || onHorizontalStreet, 'province crosswalk bars also stay on asphalt');
  }
  for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
    assert.equal(overlap(marks[i], marks[j]), false, `province crossing bars must not overlap at (${x}, ${z})`);
  }
}
const center = { x: 0, z: 60 }, centerStyle = sandbox.crosswalkStyle(center.x, center.z);
const centerMarks = sandbox.crosswalkMarks(center.x, center.z, centerStyle);
assert.equal(Object.hasOwn(centerStyle, 'central'), false, 'the central crossing follows the same clean geometry as the grid');
const site = sandbox.WELCOME_SITE, sidewalkHalf = sandbox.ROAD_W / 2 + 3;
for (const roadX of sandbox.CITY_XS) {
  assert.ok(site.x - site.w / 2 > roadX + sidewalkHalf || site.x + site.w / 2 < roadX - sidewalkHalf, 'the Welcome building parcel clears every road and sidewalk in x');
}
for (const roadZ of sandbox.CITY_ZS) {
  assert.ok(site.z - site.d / 2 > roadZ + sidewalkHalf || site.z + site.d / 2 < roadZ - sidewalkHalf, 'the Welcome building parcel clears every road and sidewalk in z');
}
assert.ok(site.entranceZ + .45 < 60 - sandbox.ROAD_W / 2, 'the Welcome entrance and player radius stay out of the z=60 carriageway');
const front = site.z + site.d / 2;
const canopy = [site.x, front + 1.5, 7, 2.4];
const apron = [site.x, (front + site.entranceZ + .8) / 2, site.w, site.entranceZ + .8 - front];
for (const mark of centerMarks) {
  assert.equal(overlap(mark, canopy), false, 'the central crossing must stay clear of the Welcome canopy');
  assert.equal(overlap(mark, apron), false, 'the central crossing must stay clear of the Welcome entrance apron');
}
console.log('✓ redesigned crosswalks stay on asphalt without overlap; Welcome sits inside a clear building parcel');

vm.runInContext([
  extractFunction(city, 'minimapMarkerVisible'),
  extractFunction(city, 'minimapMarkerColor'),
].join('\n'), sandbox);
assert.equal(sandbox.minimapMarkerVisible(75, 70, 150, 141, 12), true, 'visible location icons stay within the canvas');
assert.equal(sandbox.minimapMarkerVisible(2, 70, 150, 141, 12), false, 'offscreen icons are not pinned to the map edge');
assert.equal(sandbox.minimapMarkerVisible(NaN, 70, 150, 141, 12), false, 'invalid coordinates do not create a marker');
assert.equal(sandbox.minimapMarkerColor('welcome'), '#12805c', 'Welcome has a distinct high-contrast marker color');
const drawMinimapSource = city.slice(city.indexOf('function drawMinimap()'));
assert.match(drawMinimapSource, /minimapMarkerVisible\(X, Z, W, H, 12\)/);
assert.doesNotMatch(drawMinimapSource, /Math\.max\(9, Math\.min\(W - 9/);
const zoomMatch = city.match(/const MINIMAP_ZOOM_LEVELS = Object\.freeze\((\[[^\]]+\])\)/);
assert.ok(zoomMatch, 'the minimap exposes bounded zoom levels');
sandbox.MINIMAP_ZOOM_LEVELS = vm.runInNewContext(zoomMatch[1]);
sandbox.MINIMAP_ZOOM_INDEX = 1;
vm.runInContext(extractFunction(city, 'minimapScale'), sandbox);
assert.equal(sandbox.minimapScale(), 1.05, 'default zoom preserves the previous minimap scale');
sandbox.MINIMAP_ZOOM_INDEX = 0;
assert.equal(sandbox.minimapScale(), 0.66, 'zoom-out reveals more of the surrounding city');
sandbox.MINIMAP_ZOOM_INDEX = 3;
assert.equal(sandbox.minimapScale(), 2, 'zoom-in focuses on nearby streets');
assert.match(drawMinimapSource, /S = minimapScale\(\)/, 'the basemap uses the selected zoom');
for (const [label, source] of [['multiplayer', mp], ['wanted players and alerts', vida], ['missions', extra]]) {
  assert.match(source, /S = minimapScale\(\)/, `${label} markers stay aligned with the selected zoom`);
}
const mundo = fs.readFileSync(path.join(root, 'mundo.js'), 'utf8');
assert.match(mundo, /S = minimapScale\(\)/, 'world events use the same selected zoom');
assert.match(mp, /minimapMarkerVisible\(X, Z, W, H, 6\)/, 'multiplayer markers disappear beyond the map viewport');
assert.doesNotMatch(mp, /Math\.max\(5, Math\.min\(W - 5/);
assert.match(vida, /minimapMarkerVisible\(X, Z, W, H, 12\)/, 'wanted-player markers stay on-screen');
assert.match(vida, /minimapMarkerVisible\(X, Z, W, H, 22\)/, 'security-alert pulses stay on-screen');
assert.doesNotMatch(vida, /Math\.max\(6, Math\.min\(W - 6/);
assert.match(extra, /minimapMarkerVisible\(X, Z, W, H, 8\)/, 'mission marker is not pinned to an edge');
assert.doesNotMatch(extra, /Math\.max\(7, Math\.min\(W - 7/);
console.log('✓ minimap uses visible-only POI, player, security and mission markers instead of stacking out-of-range icons');
