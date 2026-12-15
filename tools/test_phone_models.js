'use strict';

// Regression checks for the centered handset and per-model phone systems.
// Run with: node tools/test_phone_models.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const phone = fs.readFileSync(path.join(root, 'phone.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

test('the phone stays centered and returns to the 372×770 responsive reference', () => {
  assert.match(html, /#phone\{[^}]*align-items:center;justify-content:center/);
  assert.match(html, /\.ph\{[^}]*width:min\(372px,calc\(100vw - 16px\)\)/);
  assert.match(html, /\.ph\{[^}]*aspect-ratio:372\/770;max-height:min\(770px,/);
  assert.match(html, /@media \(max-height:800px\)\{\.ph\{height:calc\(100dvh/);
  assert.doesNotMatch(html, /body\.phone-open #phone>\.ph\{[^}]*width:100%;height:100%/);
  assert.match(html, /\.ph\.m1\{[^}]*width:min\(292px/);
});

test('all five in-game models have distinct system identities', () => {
  const models = [
    ['Tijolinho 105', 'DarkCell 105', 'tijolinho'],
    ['Faísca 30', 'Faísca UI', 'faisca'],
    ['Nova S25 Ultra', 'Nova One UI', 'nova-s25'],
    ['Lumi 17 Pro Max', 'Lumi OS', 'lumi-17'],
    ['Nova Dobra 7', 'Dobra UI', 'nova-dobra'],
  ];
  for (const [name, system, slug] of models) {
    assert.ok(phone.includes(`name: '${name}', system: '${system}'`), `missing identity for ${name}`);
    assert.ok(html.includes(`.ph.os-${slug}`), `missing hardware/system styling for ${name}`);
  }
});

test('each touchscreen phone gets its own launcher and app ordering', () => {
  for (const launcher of ['launcher-faisca', 'launcher-nova', 'launcher-lumi', 'launcher-fold']) {
    assert.ok(phone.includes(launcher), `missing ${launcher}`);
  }
  assert.match(phone, /const PHONE_MODEL_APP_ORDER = Object\.freeze\(/);
  assert.match(phone, /model === 3 \? 15 : \(model === 4 \|\| model === 5 \? 16 : 12\)/);
  assert.match(html, /\.ph\.os-nova-s25 \.phhome\{grid-template-columns:repeat\(5/);
  assert.match(html, /\.ph\.os-nova-dobra \.phhome\{grid-template-columns:repeat\(4/);
});

test('navigation differs by handset: classic keys, Faísca recents, modern edge/back gestures', () => {
  assert.match(html, /class="ph-back"/);
  assert.match(html, /class="ph-recents"/);
  assert.match(html, /onclick="nokiaDigit\('1'\)"/);
  assert.match(phone, /function phoneShowRecents\(\)/);
  assert.match(phone, /verticalHome && model === 2\) phoneShowRecents\(\)/);
  assert.match(phone, /verticalHome && model >= 3\) phoneHome\(\)/);
  assert.match(phone, /model === 5 && dx < 0 && g\.localX > g\.width - 54/);
});

console.log(`\n${passed} phone-model checks passed.`);
