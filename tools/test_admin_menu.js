'use strict';

// Regression tests: the admin-only menu entry must never appear for regular players.
// Run with: node tools/test_admin_menu.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'ui.js'), 'utf8');
const start = source.indexOf('function gameMenu(');
assert.notEqual(start, -1, 'Could not find gameMenu in ui.js');
const body = source.indexOf('{', start);
let depth = 0, functionSource = '';
for (let i = body; i < source.length; i++) {
  if (source[i] === '{') depth++;
  else if (source[i] === '}' && --depth === 0) {
    functionSource = source.slice(start, i + 1);
    break;
  }
}
assert.ok(functionSource, 'Could not extract gameMenu');

function renderMenu(user) {
  const sandbox = { openModal: html => { sandbox.html = html; } };
  if (arguments.length) sandbox.USER = user;
  vm.createContext(sandbox);
  vm.runInContext(functionSource, sandbox);
  sandbox.gameMenu();
  return sandbox.html;
}

let passed = 0;
function test(name, run) {
  run();
  passed++;
  console.log(`✓ ${name}`);
}

const adminButton = '🛡️ Administração 👑';
test('shows the official game-links entry for every player', () => {
  for (const html of [renderMenu(), renderMenu({ id: 12, adm: false }), renderMenu({ id: 1, adm: true })]) {
    assert.ok(html.includes('Links oficiais do jogo'));
    assert.ok(html.includes("openPanel('welcome','links')"));
  }
});

test('hides the administration entry when there is no logged-in user', () => {
  assert.equal(renderMenu().includes('admAbrir()'), false);
  assert.equal(renderMenu().includes('Administração'), false);
});

test('hides the administration entry from regular players', () => {
  for (const user of [{ id: 12, adm: false }, { id: 13 }, null]) {
    const html = renderMenu(user);
    assert.equal(html.includes('admAbrir()'), false);
    assert.equal(html.includes('Administração'), false);
  }
});

test('shows the administration entry only for an admin account', () => {
  const html = renderMenu({ id: 1, adm: true });
  assert.ok(html.includes('admAbrir()'));
  assert.ok(html.includes(adminButton));
});

console.log(`\n${passed} admin-menu regression tests passed.`);
