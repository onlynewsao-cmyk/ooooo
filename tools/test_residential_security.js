'use strict';

// Regression tests for the residential burglary event and home-security upgrades.
// Run with: node tools/test_residential_security.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const vida6 = fs.readFileSync(path.join(root, 'vida6.js'), 'utf8');
const vida6ev = fs.readFileSync(path.join(root, 'vida6ev.js'), 'utf8');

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

function extractFromTo(source, startToken, endToken) {
  const start = source.indexOf(startToken);
  assert.notEqual(start, -1, `Could not find ${startToken}`);
  const end = source.indexOf(endToken, start);
  assert.ok(end > start, `Could not find ${endToken} after ${startToken}`);
  return source.slice(start, end);
}

const securityTables = extractFromTo(vida6, 'const V6_LUZ =', 'const v6Indep =');
const securityFunctions = [
  'v6SegurancaPrevencao', 'v6SegurancaComprar', 'v6SegurancaUI',
  'v6ArrombamentoResolver', 'v6ArrombamentoEvent',
].map(name => extractFunction(vida6, name)).join('\n');

function makeSandbox({ home = 'arrendada', money = 1000000, multiplier = 1, roll = 250000, outcomes = [] } = {}) {
  const G = {
    casa: { tipo: home }, dinheiro: money,
    v6: { casa: { fechadura: 0, alarme: 0, cctv: 0 } },
  };
  const paymentCalls = [], toasts = [], completions = [], chanceCalls = [];
  const results = outcomes.slice();
  const sandbox = {
    G,
    v6G: () => G.v6,
    v6Indep: () => ['arrendada', 'propria'].includes(G.casa.tipo),
    v6K: () => multiplier,
    pay: amount => {
      paymentCalls.push(amount);
      if (G.dinheiro < amount) return false;
      G.dinheiro -= amount;
      return true;
    },
    toast: text => toasts.push(String(text)),
    v6Done: (text, cls) => completions.push([String(text), cls]),
    renderPanel() {},
    chance: p => { chanceCalls.push(p); return results.length ? results.shift() : false; },
    R: (a, b) => Math.max(a, Math.min(b, roll)),
    kzShort: amount => `${Math.round(amount).toLocaleString('en-US')} Kz`,
    sec: text => `<section>${text}</section>`,
    list: items => `<list>${items.join('')}</list>`,
    v6Card: (title, body) => `<card>${title}${body}</card>`,
    v6Muted: text => `<muted>${text}</muted>`,
    noteBox: text => `<note>${text}</note>`,
    infoItem: (...args) => `<info>${args.join('|')}</info>`,
    btnItem: (...args) => `<button>${args.join('|')}</button>`,
  };
  vm.createContext(sandbox);
  vm.runInContext(`${securityTables}\n${securityFunctions}`, sandbox);
  return { sandbox, G, paymentCalls, toasts, completions, chanceCalls };
}

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

test('the rare burglary event is enabled only for rented or owned residences and is registered once', () => {
  const { sandbox, G } = makeSandbox({ home: 'arrendada' });
  const event = sandbox.v6ArrombamentoEvent();
  assert.equal(event.t, 'Arrombamento em casa');
  assert.equal(event.cond(), true);
  G.casa.tipo = 'propria';
  assert.equal(event.cond(), true);
  G.casa.tipo = 'pais';
  assert.equal(event.cond(), false);
  G.casa.tipo = 'rua';
  assert.equal(event.cond(), false);
  assert.equal((vida6ev.match(/v6ArrombamentoEvent\(\)/g) || []).length, 1);
});

test('new saves initialize the three residential-security slots without touching personal goods', () => {
  const v6G = extractFunction(vida6, 'v6G');
  const G = { idade: 30, casa: { tipo: 'arrendada' }, v6: { casa: {} } };
  const sandbox = { G };
  vm.createContext(sandbox);
  vm.runInContext(`${v6G}\nv6G()`, sandbox);
  assert.equal(G.v6.casa.fechadura, 0);
  assert.equal(G.v6.casa.alarme, 0);
  assert.equal(G.v6.casa.cctv, 0);
  assert.equal(G.bens, undefined, 'security initialization must not create or migrate personal goods');
});

test('the three upgrades use their approved base prices, install once, and accumulate to the 80% cap', () => {
  const { sandbox, G, paymentCalls, toasts } = makeSandbox();
  const entries = Array.from(vm.runInContext('V6_HOME_SECURITY.map(x => [x.id, x.price, x.pp])', sandbox), row => Array.from(row));
  assert.deepEqual(entries, [['fechadura', 80000, 25], ['alarme', 180000, 35], ['cctv', 350000, 20]]);

  sandbox.v6SegurancaComprar('fechadura');
  assert.equal(G.v6.casa.fechadura, 1);
  assert.equal(G.dinheiro, 920000);
  assert.equal(sandbox.v6SegurancaPrevencao(), 25);
  sandbox.v6SegurancaComprar('fechadura');
  assert.deepEqual(paymentCalls, [80000], 'a duplicate purchase must not charge twice');
  assert.ok(toasts.some(text => /já está instalado/i.test(text)));

  sandbox.v6SegurancaComprar('alarme');
  sandbox.v6SegurancaComprar('cctv');
  assert.deepEqual(paymentCalls, [80000, 180000, 350000]);
  assert.equal(sandbox.v6SegurancaPrevencao(), 80);
  assert.equal(G.v6.casa.cctv, 1, 'installed security remains in the home save data');
});

test('equipment purchases are blocked outside a rented or owned home and respect the city price factor', () => {
  const away = makeSandbox({ home: 'pais' });
  away.sandbox.v6SegurancaComprar('fechadura');
  assert.deepEqual(away.paymentCalls, []);
  assert.equal(away.G.v6.casa.fechadura, 0);
  assert.ok(away.toasts.some(text => /casa própria ou arrendada/i.test(text)));

  const scaled = makeSandbox({ multiplier: 1.5 });
  scaled.sandbox.v6SegurancaComprar('fechadura');
  assert.deepEqual(scaled.paymentCalls, [120000]);
  assert.equal(scaled.G.v6.casa.fechadura, 1);
});

test('the security screen explains the cap and confirms there is no annual maintenance', () => {
  const { sandbox, G } = makeSandbox();
  G.v6.casa.fechadura = 1;
  G.v6.casa.alarme = 1;
  G.v6.casa.cctv = 1;
  const html = sandbox.v6SegurancaUI();
  assert.match(html, /80% de prevenção/);
  assert.match(html, /máximo de 80%/);
  assert.match(html, /Não há manutenção anual/);
  assert.match(html, /50% de hipótese de recuperar metade do dinheiro/);

  G.casa.tipo = 'pais';
  const away = sandbox.v6SegurancaUI();
  assert.match(away, /só está disponível quando vives numa casa própria ou arrendada/i);
  assert.doesNotMatch(away, /Instalar fechadura/);
});

test('security hardware adds no annual household bill or maintenance charge', () => {
  const contas = extractFunction(vida6, 'v6Contas');
  const { sandbox, G } = makeSandbox();
  Object.assign(G.v6.casa, { luz: 'ende', agua: 'epal', coz: 'gas', tv: 0, net: 0, ger: 0, filtro: 0 });
  vm.runInContext(contas, sandbox);
  const before = sandbox.v6Contas();
  G.v6.casa.fechadura = 1;
  G.v6.casa.alarme = 1;
  G.v6.casa.cctv = 1;
  const after = sandbox.v6Contas();
  assert.equal(after.total, before.total);
  assert.deepEqual(Array.from(after.linhas, row => row[1]), Array.from(before.linhas, row => row[1]));
  assert.doesNotMatch(JSON.stringify(after.linhas), /segurança|fechadura|alarme|CCTV/i);
});

test('prevention rolls its combined probability and stops the robbery without taking money', () => {
  const { sandbox, G, chanceCalls } = makeSandbox({ outcomes: [true] });
  G.v6.casa.fechadura = 1;
  G.v6.casa.alarme = 1;
  G.v6.casa.cctv = 1;
  const result = sandbox.v6ArrombamentoResolver();
  assert.deepEqual(chanceCalls, [0.8]);
  assert.equal(G.dinheiro, 1000000);
  assert.match(result, /travou o arrombamento/);
  assert.match(result, /80% de prevenção/);
});

test('a robbery loss is capped at 250,000 Kz and cannot exceed cash in hand', () => {
  const full = makeSandbox({ money: 900000, roll: 300000 });
  const result = full.sandbox.v6ArrombamentoResolver();
  assert.equal(full.G.dinheiro, 650000);
  assert.match(result, /250,000 Kz/);

  const limited = makeSandbox({ money: 18000, roll: 250000 });
  const resultLimited = limited.sandbox.v6ArrombamentoResolver();
  assert.equal(limited.G.dinheiro, 0);
  assert.match(resultLimited, /18,000 Kz/);
});

test('CCTV has a 50% recovery roll and returns half of the stolen cash only on success', () => {
  const { sandbox, G, chanceCalls } = makeSandbox({ money: 300000, roll: 100000, outcomes: [false, true] });
  G.v6.casa.cctv = 1;
  const result = sandbox.v6ArrombamentoResolver();
  assert.deepEqual(chanceCalls, [0.2, 0.5]);
  assert.equal(G.dinheiro, 250000);
  assert.match(result, /recuperar metade|recuperar metade/i);
  assert.match(result, /50,000 Kz/);

  const miss = makeSandbox({ money: 300000, roll: 100000, outcomes: [false, false] });
  miss.G.v6.casa.cctv = 1;
  const missResult = miss.sandbox.v6ArrombamentoResolver();
  assert.equal(miss.G.dinheiro, 200000);
  assert.match(missResult, /não conseguiu recuperar dinheiro/i);
});

console.log(`\n${passed} residential-security checks passed.`);
