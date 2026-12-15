'use strict';

// Regression tests for the bodyguard and annual luxury-staff accounting.
// Run with: node tools/test_luxury_security.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const logic = fs.readFileSync(path.join(root, 'logic.js'), 'utf8');
const vida = fs.readFileSync(path.join(root, 'vida.js'), 'utf8');
const luxo = fs.readFileSync(path.join(root, 'luxo.js'), 'utf8');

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

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

const robberyFunctions = [
  extractFunction(luxo, 'luxRobberyRecovered'),
  extractFunction(luxo, 'luxRecoverStreetRobbery'),
].join('\n');

test('the guard recovers exactly 80% of the recorded street theft, not unrelated yearly expenses', () => {
  const logs = [];
  const G = { dinheiro: 70000, lux: { staff: ['guarda'] } };
  const sandbox = {
    G,
    luxTem: id => G.lux.staff.includes(id),
    addLog: (text, cls) => logs.push([String(text), cls]),
    kzShort: n => `${n} Kz`,
  };
  vm.createContext(sandbox);
  vm.runInContext(robberyFunctions, sandbox);
  G.dinheiro -= 30000; // the exact robbery is recorded by the game event
  assert.equal(sandbox.luxRecoverStreetRobbery(30000), 24000);
  assert.equal(G.dinheiro, 64000);
  assert.match(logs[0][0], /recuperou 24000 Kz/);
  assert.equal(sandbox.luxRobberyRecovered(30000), 24000);
  G.lux.staff = [];
  assert.equal(sandbox.luxRobberyRecovered(30000), 0);
});

test('a bodyguard reduces a real multiplayer robbery before the wallet and theft counter are updated', () => {
  const logs = [], flashes = [];
  const G = { dinheiro: 100000, vr: { roubado: 0 } };
  const sandbox = {
    G, vrG: () => G.vr,
    luxRobberyRecovered: amount => Math.round(amount * .8),
    esc: String, kz: n => `${n} Kz`, fx: () => '',
    addLog: (text, cls) => logs.push([String(text), cls]),
    flash: text => flashes.push(String(text)), save() {}, refresh() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction(vida, 'vrEvent'), sandbox);
  sandbox.vrEvent({ t: 'roubado', v: 30000, tipo: 'assalto', de: 'Ladrão' });
  assert.equal(G.dinheiro, 94000);
  assert.equal(G.vr.roubado, 6000);
  assert.equal(logs[0][1], 'good');
  assert.match(logs[0][0], /recuperou 24000 Kz/);
  assert.match(flashes[0], /guarda-costas/);
});

test('luxury staff wages are in annual living costs and are not deducted a second time by luxTick', () => {
  const logs = [];
  const G = { dinheiro: 12000, lux: { staff: ['guarda'] }, bens: [] };
  const sandbox = {
    G,
    LUX_STAFF: { guarda: { ico: '💂', t: 'Guarda-Costas', sal: 480000, art: 'o' } },
    luxG: () => G.lux,
    luxTem: id => G.lux.staff.includes(id),
    luxBensAgua: () => [], LUX_BARCOS: {},
    pick: choices => choices[0], R: () => 0,
    addLog: text => logs.push(String(text)), fx: () => '',
    kzShort: n => `${n} Kz`,
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction(luxo, 'luxTick'), sandbox);
  assert.match(luxo, /r\.c \+= s; \(r\.det = r\.det \|\| \[\]\)\.push\('salários do staff'\)/);
  sandbox.luxTick();
  assert.equal(G.dinheiro, 12000, 'cost-of-life already charged the annual salary');
  assert.deepEqual(G.lux.staff, ['guarda']);
  assert.match(logs[0], /já está incluído no custo de vida/);

  G.dinheiro = -1;
  sandbox.luxTick();
  assert.equal(G.dinheiro, -1, 'luxTick must not charge the same salary again');
  assert.deepEqual(G.lux.staff, []);
});

test('guard protection is tied to an actual theft event, not a large unrelated annual balance drop', () => {
  assert.match(logic, /const recuperado = typeof luxRecoverStreetRobbery === 'function' \? luxRecoverStreetRobbery\(v\) : 0/);
  assert.doesNotMatch(luxo, /G\.dinheiro < dAntes \* \.72/);
  assert.match(vida, /const recuperado = typeof luxRobberyRecovered === 'function'/);
});

console.log(`\n${passed} luxury-security checks passed.`);
