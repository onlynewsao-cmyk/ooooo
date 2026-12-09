'use strict';

// Regression tests for the in-game phone launcher search.
// Run with: node tools/test_phone_search.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const phone = fs.readFileSync(path.join(root, 'phone.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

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

const appsStart = phone.indexOf('const APPS = [');
assert.notEqual(appsStart, -1, 'Could not find the phone app catalogue');
const arrayStart = phone.indexOf('[', appsStart);
const arrayEnd = phone.indexOf('\n];', arrayStart);
assert.notEqual(arrayEnd, -1, 'Could not find the end of the phone app catalogue');
const baseApps = vm.runInNewContext(phone.slice(arrayStart, arrayEnd + 2));
const searchTermsDeclaration = phone.match(/const PHONE_APP_SEARCH_TERMS = Object\.freeze\(\{[\s\S]*?\n\}\);/);
assert.ok(searchTermsDeclaration, 'Could not find the app search terms');
const extensionApps = [
  { id: 'darkcell', t: 'DarkCell', tel: 2 },
  { id: 'calc', t: 'Calculadora', tel: 2 },
  { id: 'relogio', t: 'Relógio', tel: 2 },
  { id: 'notas', t: 'Notas', tel: 2 },
  { id: 'lanterna', t: 'Lanterna', tel: 2 },
  { id: 'comunidade', t: 'Comunidade', tel: 2 },
  { id: 'diaadia', t: 'Dia a Dia', tel: 2 },
  { id: 'unis', t: 'Uni Angola', tel: 2 },
  { id: 'turnos', t: 'Turno Já', tel: 2 },
  { id: 'tv', t: 'Kalemba TV', tel: 2 },
  { id: 'dapulop', t: 'Dá um Pulo', tel: 2 },
  ...Array.from({ length: 13 }, (_, i) => ({ id: `fixture${i}`, t: `Explorar ${i}`, tel: 2 })),
];
const ui = {
  '#phoneAppSearch': { value: '', focus() { this.focused = true; } },
  '#phoneSearchClear': { classList: { hidden: true, toggle(name, force) { this.hidden = !!force; } } },
  '#phoneHomeResults': { innerHTML: '' },
};
const sandbox = {
  APPS: [...baseApps, ...extensionApps],
  PHONE_APP_ORDER: [],
  phonePage: 0,
  phoneSearchQuery: '',
  G: { tel: 2 },
  $: selector => ui[selector] || null,
  appOk: app => sandbox.G.tel >= app.tel,
  appIcon: app => `<button class="app ${sandbox.G.tel >= app.tel ? '' : 'off'}" data-app="${app.id}">${app.t}</button>`,
};
vm.createContext(sandbox);
vm.runInContext([
  searchTermsDeclaration[0],
  extractFunction(phone, 'phoneNormalizeSearch'),
  extractFunction(phone, 'phoneFilterApps'),
  extractFunction(phone, 'phoneHomeResults'),
  extractFunction(phone, 'phoneSearchInput'),
  extractFunction(phone, 'phoneClearSearch'),
].join('\n'), sandbox);

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }
function ids(query) { return Array.from(sandbox.phoneFilterApps(query), app => app.id); }

test('normalises accents, case, and surrounding whitespace', () => {
  assert.equal(sandbox.phoneNormalizeSearch('  CÂMARA  Saúde '), 'camara  saude');
});

test('finds apps by name, abbreviation, and category aliases', () => {
  assert.ok(ids('CÂMARA').includes('camara'));
  assert.ok(ids('sms').includes('mensagens'));
  assert.ok(ids('somar').includes('calc'));
  assert.ok(ids('universidade').includes('unis'));
  assert.ok(ids('internet pacote').includes('darkcell'));
});

test('requires every search word and keeps dock apps discoverable', () => {
  assert.deepEqual(ids('internet luanda'), []);
  assert.ok(ids('Fala Já').includes('mensagens'));
});

test('an empty query returns a fresh copy of the full app list', () => {
  const first = sandbox.phoneFilterApps('   ');
  const second = sandbox.phoneFilterApps('');
  assert.equal(first.length, sandbox.APPS.length);
  assert.notEqual(first, sandbox.APPS);
  assert.notEqual(first, second);
});

test('launcher shows the regular home grid, dock, and live result counts', () => {
  sandbox.phoneSearchQuery = '';
  const home = sandbox.phoneHomeResults();
  assert.match(home, /class="dock"/);
  assert.doesNotMatch(home.slice(0, home.indexOf('<div class="dock">')), /data-app="mensagens"/);
  sandbox.phoneSearchQuery = 'Fala Já';
  const results = sandbox.phoneHomeResults();
  assert.match(results, /1 app encontrado/);
  assert.match(results, /data-app="mensagens"/);
  assert.doesNotMatch(results, /class="dock"/);
});

test('shows an accessible empty state and paginates larger result sets', () => {
  sandbox.phoneSearchQuery = 'nao existe';
  assert.match(sandbox.phoneHomeResults(), /role="status"/);
  assert.match(sandbox.phoneHomeResults(), /Nenhum app encontrado/);
  sandbox.phoneSearchQuery = 'explorar';
  sandbox.phonePage = 99;
  const pages = sandbox.phoneHomeResults();
  assert.equal((pages.match(/class="phpage"/g) || []).length, 2);
  assert.equal(sandbox.phonePage, 1);
});

test('typing refreshes results without replacing the search field; clear restores the launcher', () => {
  sandbox.phoneSearchInput('   ');
  assert.equal(ui['#phoneSearchClear'].classList.hidden, false);
  assert.match(ui['#phoneHomeResults'].innerHTML, /class="dock"/);
  sandbox.phoneSearchInput('calculadora');
  assert.equal(sandbox.phoneSearchQuery, 'calculadora');
  assert.equal(ui['#phoneSearchClear'].classList.hidden, false);
  assert.match(ui['#phoneHomeResults'].innerHTML, /data-app="calc"/);
  sandbox.phoneClearSearch();
  assert.equal(sandbox.phoneSearchQuery, '');
  assert.equal(ui['#phoneAppSearch'].value, '');
  assert.equal(ui['#phoneAppSearch'].focused, true);
  assert.equal(ui['#phoneSearchClear'].classList.hidden, true);
  assert.match(ui['#phoneHomeResults'].innerHTML, /class="dock"/);
});

test('search is labelled and available in the launcher markup', () => {
  assert.match(phone, /id="phoneAppSearch" type="search"/);
  assert.match(phone, /aria-label="Procurar aplicações"/);
  assert.match(phone, /oninput="phoneSearchInput\(this\.value\)"/);
  assert.match(html, /\.phsearch:focus-within/);
  assert.match(html, /\.phsearch-empty/);
});

console.log(`\n${passed} phone-search checks passed.`);
