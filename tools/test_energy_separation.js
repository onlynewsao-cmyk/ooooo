'use strict';

// Verify that personal generator/solar assets remain separate from house installations.
// Run with: node tools/test_energy_separation.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const logic = fs.readFileSync(path.join(root, 'logic.js'), 'utf8');
const vida6 = fs.readFileSync(path.join(root, 'vida6.js'), 'utf8');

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

function v6Tables(source) {
  const start = source.indexOf('const V6_LUZ =');
  const end = source.indexOf('const v6Indep =', start);
  assert.ok(start >= 0 && end > start, 'Could not locate home-service tables');
  return source.slice(start, end);
}

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

test('buying personal generator/solar goods does not install household equipment', () => {
  const goods = {
    gerador: { id: 'gerador', t: 'Gerador de reserva', p: 400000, ef: {} },
    solar: { id: 'solar', t: 'Kit solar', p: 2500000, ef: {} },
  };
  const G = { bens: [], idade: 30, tel: 0, v6: { casa: { ger: 0, solar: 0, luz: 'ende' } } };
  const sandbox = {
    G, bemT: id => goods[id], naLoja: () => true, taxaDist: () => 0,
    pay: () => true, after() {}, fx: () => '', kzShort: value => String(value),
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction(logic, 'buyBem'), sandbox);
  sandbox.buyBem('gerador');
  sandbox.buyBem('solar');
  assert.deepEqual(Array.from(G.bens), ['gerador', 'solar']);
  assert.equal(G.v6.casa.ger, 0);
  assert.equal(G.v6.casa.solar, 0);
  assert.equal(G.v6.casa.luz, 'ende');
});

test('house generator and solar installations do not add personal goods', () => {
  const G = { bens: [], casa: { tipo: 'arrendada' }, v6: { casa: { ger: 0, solar: 0, luz: 'ende' } } };
  const sandbox = {
    G, v6G: () => G.v6, v6K: () => 1, v6Indep: () => true,
    pay: () => true, addLog() {}, v6Done() {}, renderPanel() {},
    kzShort: value => String(value),
  };
  vm.createContext(sandbox);
  vm.runInContext(`${v6Tables(vida6)}\n${extractFunction(vida6, 'v6Comprar')}\n${extractFunction(vida6, 'v6SetCasa')}`, sandbox);
  sandbox.v6Comprar('ger');
  sandbox.v6SetCasa('luz', 'solar');
  assert.equal(G.v6.casa.ger, 1);
  assert.equal(G.v6.casa.solar, 1);
  assert.equal(G.v6.casa.luz, 'solar');
  assert.deepEqual(Array.from(G.bens), []);
});

test('house bills use only household installation flags, while general blackout protection uses personal goods', () => {
  const G = {
    bens: ['gerador', 'solar'], casa: { tipo: 'arrendada' },
    v6: { casa: { luz: 'ende', agua: 'epal', coz: 'gas', tv: 0, net: 0, ger: 0, filtro: 0 } },
  };
  const sandbox = { G, v6G: () => G.v6, v6Indep: () => true, v6K: () => 1 };
  vm.createContext(sandbox);
  vm.runInContext(`${v6Tables(vida6)}\n${extractFunction(vida6, 'v6Contas')}`, sandbox);
  let bill = sandbox.v6Contas();
  assert.ok(bill.linhas.some(line => line[1] === 'ENDE pós-pago (estimativa)'));
  assert.ok(!bill.linhas.some(line => line[1] === 'Gasóleo do gerador'), 'a personal generator does not start a household fuel bill');
  G.v6.casa.ger = 1;
  bill = sandbox.v6Contas();
  assert.ok(bill.linhas.some(line => line[1] === 'Gasóleo do gerador'), 'only the installed household generator adds fuel cost');
  assert.match(logic, /cond: \(\) => !G\.bens\.includes\('gerador'\) && !G\.bens\.includes\('solar'\)/);
  assert.match(logic, /Protege contra eventos gerais de apagão/);
  assert.match(vida6, /Painéis solares domésticos/);
  assert.match(vida6, /separado do gerador de reserva dos teus bens pessoais/);
});

console.log(`\n${passed} household-energy separation tests passed.`);
