'use strict';

// Regression tests for DarkCell expiry, metered apps, and out-of-data navigation.
// Run with: node tools/test_darkcell_data.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const phone2 = fs.readFileSync(path.join(root, 'phone2.js'), 'utf8');
const phone = fs.readFileSync(path.join(root, 'phone.js'), 'utf8');
const bwe = fs.readFileSync(path.join(root, 'bwe.js'), 'utf8');
const trends = fs.readFileSync(path.join(root, 'trends.js'), 'utf8');
const live = fs.readFileSync(path.join(root, 'live.js'), 'utf8');
const news = fs.readFileSync(path.join(root, 'news.js'), 'utf8');
const vida5 = fs.readFileSync(path.join(root, 'vida5.js'), 'utf8');
const mp = fs.readFileSync(path.join(root, 'mp.js'), 'utf8');
const logic = fs.readFileSync(path.join(root, 'logic.js'), 'utf8');
const account = fs.readFileSync(path.join(root, 'account.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'ui.js'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.py'), 'utf8');

function extractFunction(source, name) {
  let start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Could not find ${name}`);
  if (source.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
  const body = source.indexOf('{', start);
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Unclosed function ${name}`);
}

const dayMs = 24 * 60 * 60 * 1000;
const constants = phone2.match(/const P2_DATA_DAY_MS =[\s\S]*?const P2_FILTROS =/);
assert.ok(constants, 'Could not locate DarkCell data constants');
const metered = phone2.match(/const P2_DATA_METERED_APPS = new Set\([\s\S]*?\);/);
assert.ok(metered, 'Could not locate the metered app catalogue');
const packagesDeclaration = phone2.match(/const P2_PAC = \[[\s\S]*?\n\];/);
assert.ok(packagesDeclaration, 'Could not locate the DarkCell package catalogue');
const functions = [
  'p2AnnualLegacyActive', 'p2DataRemaining', 'p2DataSyncCap', 'p2DataEnsure',
  'p2DataAvailable', 'p2DataCost', 'p2DataConsume', 'p2BeforePhoneOpen',
  'p2DataExpiryText', 'p2DataPackTitle', 'p2RetryPendingApp', 'p2OpenApp',
].map(name => extractFunction(phone2, name));
const phoneLauncher = extractFunction(phone, 'phoneOpenViaLauncher');
const v5SendPhoto = extractFunction(vida5, 'v5EnviarFoto');
const newsRefresh = extractFunction(news, 'newsRefresh');
const newsPublish = extractFunction(news, 'newsPub');

function makeSandbox(game, now = 1_800_000_000_000) {
  const calls = { saves: 0, renders: 0, opens: [], toasts: [] };
  const sandbox = {
    G: game,
    P2: { pendingApp: null, pendingNeed: 0, smsSearchAuthorized: false },
    APPS: [
      { id: 'bwe', t: 'Bwé Social' }, { id: 'mensagens', t: 'Fala Já' },
      { id: 'darkcell', t: 'DarkCell' },
    ],
    phoneApp: 'home', chatKey: null, phoneNavDir: 1,
    Date: Object.assign(function DateProxy() {}, { now: () => now }),
    phHash: text => { let hash = 2166136261; for (const ch of String(text)) { hash ^= ch.charCodeAt(0); hash = Math.imul(hash, 16777619) >>> 0; } return hash; },
    save: () => { calls.saves++; },
    toast: text => calls.toasts.push(String(text)),
    renderPhone: () => { calls.renders++; },
    phoneHome: () => { sandbox.phoneApp = 'home'; },
    openPhone: () => { sandbox.phoneApp = 'lock'; },
    phoneOpen: id => {
      calls.opens.push(id);
      if (typeof sandbox.p2BeforePhoneOpen === 'function' && sandbox.p2BeforePhoneOpen(id) === false) return false;
      sandbox.phoneApp = id; return true;
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(`${constants[0].replace(/const P2_FILTROS =[\s\S]*$/, '')}\n${packagesDeclaration[0]}\n${phoneLauncher}\n${functions.join('\n')}`, sandbox);
  return { sandbox, calls };
}

let passed = 0;
function test(name, run) { run(); passed++; console.log(`✓ ${name}`); }

const t0 = 1_800_000_000_000;

test('the starter 2 GB is created as a pending offer and starts its 30 real days on DarkCell opening', () => {
  const { sandbox, calls } = makeSandbox({ tel: 2, ano: 10, dadosMB: 0 });
  let state = sandbox.p2DataEnsure(t0, false);
  assert.equal(state.available, 2048);
  assert.equal(state.packages[0].pendingStart, true);
  assert.equal(state.packages[0].expiresAt, 0);
  assert.equal(calls.saves, 1);
  state = sandbox.p2DataEnsure(t0, true);
  assert.equal(state.packages[0].pendingStart, false);
  assert.equal(state.packages[0].expiresAt, t0 + 30 * dayMs);
  assert.equal(sandbox.p2DataAvailable(t0 + 30 * dayMs), 0);
  assert.equal(sandbox.G.dadosPacotes.length, 0);
});

test('an active legacy annual pass converts once to 25 GB / 30 real days and no longer bypasses metering', () => {
  const { sandbox } = makeSandbox({ tel: 2, ano: 12, pacoteAno: 12, dadosCap: 2048, dadosMB: 2048 });
  assert.equal(sandbox.p2AnnualLegacyActive(), true);
  const cost = sandbox.p2DataCost('bwe', t0);
  assert.equal(sandbox.p2BeforePhoneOpen('bwe'), true);
  assert.equal(sandbox.p2AnnualLegacyActive(), false);
  assert.equal(sandbox.G.dadosMB, 2048 + cost, 'legacy annual users are metered after conversion');
  let bundles = sandbox.G.dadosPacotes.filter(p => p.source === 'annual-conversion');
  assert.equal(sandbox.G.pacoteAnoMigrado, sandbox.G.ano, 'the conversion marker must be saved on the game state');
  assert.equal(bundles.length, 1);
  assert.equal(bundles[0].mb, 25600);
  assert.equal(bundles[0].used, cost);
  assert.equal(bundles[0].pendingStart, true);
  assert.equal(bundles[0].expiresAt, 0);
  sandbox.p2DataEnsure(t0, false);
  bundles = sandbox.G.dadosPacotes.filter(p => p.source === 'annual-conversion');
  assert.equal(bundles.length, 1, 'restoring/rechecking a save must not grant a second conversion');
  sandbox.p2DataEnsure(t0, true);
  bundles = sandbox.G.dadosPacotes.filter(p => p.source === 'annual-conversion');
  assert.equal(bundles[0].pendingStart, false);
  assert.equal(bundles[0].expiresAt, t0 + 30 * dayMs);
});

test('legacy capacity and past usage migrate to only the remaining balance', () => {
  const { sandbox } = makeSandbox({ tel: 2, ano: 4, dadosCap: 8192, dadosMB: 2048 });
  const state = sandbox.p2DataEnsure(t0, false);
  assert.equal(state.available, 6144);
  assert.equal(state.packages[0].source, 'legacy');
  assert.equal(state.packages[0].pendingStart, true);
});

test('daily, weekly, and monthly packages have the advertised real-time durations; annual is not on sale', () => {
  const { sandbox } = makeSandbox({ tel: 2, ano: 1 });
  const packages = vm.runInContext('P2_PAC', sandbox);
  assert.equal(packages.length, 3);
  assert.deepEqual(Array.from(packages, p => [p.id, p.mb, p.validMs]), [
    ['dia', 1024, dayMs], ['sem', 6144, 7 * dayMs], ['mes', 25600, 30 * dayMs],
  ]);
});

test('purchased packages stack independently and expire without removing newer bundles', () => {
  const { sandbox } = makeSandbox({
    tel: 2, ano: 1, dadosMB: 0, dadosCap: 0,
    dadosPacotes: [
      { id: 'dia', source: 'purchase', mb: 1024, used: 100, boughtAt: t0 - 1000, expiresAt: t0 + dayMs },
      { id: 'mes', source: 'purchase', mb: 25600, used: 0, boughtAt: t0, expiresAt: t0 + 30 * dayMs },
    ],
  });
  assert.equal(sandbox.p2DataAvailable(t0), 26524);
  assert.equal(sandbox.p2DataAvailable(t0 + dayMs), 25600);
  assert.deepEqual(Array.from(sandbox.G.dadosPacotes, p => p.id), ['mes']);
});

test('metered use consumes the soonest-expiring data first and records total MB used', () => {
  const { sandbox } = makeSandbox({
    tel: 2, ano: 1, dadosMB: 12, dadosCap: 100,
    dadosPacotes: [
      { id: 'dia', source: 'purchase', mb: 30, used: 5, boughtAt: t0, expiresAt: t0 + dayMs },
      { id: 'mes', source: 'purchase', mb: 100, used: 0, boughtAt: t0, expiresAt: t0 + 30 * dayMs },
    ],
  });
  assert.equal(sandbox.p2DataConsume(20, t0), true);
  assert.equal(sandbox.G.dadosPacotes[0].used, 25);
  assert.equal(sandbox.G.dadosPacotes[1].used, 0);
  assert.equal(sandbox.G.dadosMB, 32);
  assert.equal(sandbox.p2DataAvailable(t0), 105);
});

test('the SMS lookup subview reuses Fala Já authorization instead of charging the app twice', () => {
  const { sandbox } = makeSandbox({
    tel: 2, ano: 1,
    dadosPacotes: [{ id: 'dia', source: 'purchase', mb: 1024, used: 0, boughtAt: t0, expiresAt: t0 + dayMs }],
  });
  const before = sandbox.p2DataAvailable(t0);
  sandbox.P2.smsSearchAuthorized = true;
  assert.equal(sandbox.p2BeforePhoneOpen('mensagens'), true);
  assert.equal(sandbox.P2.smsSearchAuthorized, false);
  assert.equal(sandbox.p2DataAvailable(t0), before);
  assert.equal(sandbox.G.dadosMB || 0, 0);
});

test('the local Contacts list is free while real player messaging remains metered', () => {
  const { sandbox } = makeSandbox({
    tel: 2, ano: 2,
    dadosPacotes: [{ id: 'dia', source: 'purchase', mb: 1024, used: 0, boughtAt: t0, expiresAt: t0 + dayMs }],
  });
  assert.equal(vm.runInContext("P2_DATA_METERED_APPS.has('telefone')", sandbox), false);
  assert.equal(vm.runInContext("P2_DATA_METERED_APPS.has('mensagens')", sandbox), true);
  assert.equal(sandbox.p2BeforePhoneOpen('telefone'), true);
  assert.equal(sandbox.G.dadosMB || 0, 0);
  assert.equal(sandbox.p2BeforePhoneOpen('mensagens'), true);
  assert.ok(sandbox.G.dadosMB > 0);
});

test('offline utilities and DarkCell remain available without consuming data', () => {
  const { sandbox } = makeSandbox({ tel: 2, ano: 2, dadosCap: 0, dadosMB: 0, dadosPacotes: [] });
  for (const id of ['calc', 'relogio', 'notas', 'lanterna', 'camara', 'galeria', 'jogos', 'tempo', 'saude', 'ia', 'diaadia', 'darkcell']) {
    assert.equal(sandbox.p2BeforePhoneOpen(id), true, `${id} should remain available`);
  }
  assert.equal(sandbox.G.dadosMB, 0);
  assert.equal(sandbox.phoneApp, 'home');
});

test('a metered app opens with quota and is blocked on a no-data screen when empty', () => {
  const { sandbox, calls } = makeSandbox({
    tel: 2, ano: 2, dadosCap: 0, dadosMB: 0,
    dadosPacotes: [{ id: 'dia', source: 'purchase', mb: 100, used: 0, boughtAt: t0, expiresAt: t0 + dayMs }],
  });
  const cost = sandbox.p2DataCost('bwe', t0);
  assert.equal(sandbox.p2BeforePhoneOpen('bwe'), true);
  assert.equal(sandbox.G.dadosMB, cost);
  sandbox.G.dadosPacotes[0].used = 100;
  assert.equal(sandbox.p2BeforePhoneOpen('bwe'), false);
  assert.equal(sandbox.phoneApp, 'semDados');
  assert.equal(sandbox.P2.pendingApp, 'bwe');
  assert.ok(calls.renders > 0);
});

test('p2OpenApp delegates to normal phoneOpen validation instead of assigning phoneApp directly', () => {
  const { sandbox, calls } = makeSandbox({ tel: 2, ano: 1 });
  assert.equal(sandbox.p2OpenApp('bwe', 'p123'), true);
  assert.deepEqual(calls.opens, ['bwe']);
  assert.equal(sandbox.phoneApp, 'bwe');
  assert.equal(sandbox.chatKey, 'p123');
  sandbox.phoneOpen = () => false;
  assert.equal(sandbox.p2OpenApp('kuia'), false);
  assert.equal(sandbox.phoneApp, 'bwe');
});

test('phoneOpen runs its data gate after device/age checks, and message shortcuts use the shared launcher', () => {
  assert.match(phone, /if \(A\.adult && !\(plus18\(\) && adulto\(\)\)\)[\s\S]*?p2BeforePhoneOpen\(id\)/);
  assert.match(phone, /function phoneOpenViaLauncher\(id, ck\)/);
  assert.match(phone, /phoneOpenViaLauncher\('mensagens','\$\{c\.key\}'\)/);
  assert.doesNotMatch(phone, /phoneApp='mensagens';chatKey=/);
  assert.match(bwe, /opened !== false && id === 'bwe'/);
  assert.match(trends, /opened !== false && id === 'kuia'/);
  assert.match(live, /phoneOpen\('musica'\)/);
  assert.doesNotMatch(live, /phoneApp = 'musica'; renderPhone\(\)/);
});

test('the no-data screen explicitly offers a DarkCell reload route and keeps offline tools available', () => {
  assert.match(phone2, /PHONE_VIEWS\.semDados =/);
  assert.match(phone2, /p2OpenApp\(\\'darkcell\\'\)/);
  assert.match(phone2, /Calculadora, Relógio, Notas, Lanterna, Câmara, Galeria, Jogos locais/);
  assert.match(phone2, /primeira abertura da DarkCell/);
});

test('the optional /api/mp all-player payload is limited to the metered Dá um Pulo app or its social ride', () => {
  assert.equal((mp.match(/body\.all\s*=\s*1/g) || []).length, 1);
  assert.match(mp, /phoneApp === 'dapulop'/);
  assert.match(mp, /V2\.ride && V2\.ride\.social/);
  assert.match(phone2, /P2_DATA_METERED_APPS = new Set\([\s\S]*?'dapulop'/);
});

test('DarkCell package state is persisted and restored as part of the whole game save', () => {
  assert.match(logic, /Acc\.persist\(G, meta\)/);
  assert.match(account, /pending = \{ save: save \|\| null, meta \}/);
  assert.match(server, /json\.dumps\(d\.get\('save'\) or \{\}, separators=\('\,', ':'\)\)/);
  assert.match(server, /'save': json\.loads\(u\['save'\]\) if u\['save'\] else None/);
  assert.match(ui, /G = r\.save && r\.save\.v === 2 \? r\.save : null/);
  const saved = { v: 2, dadosPacotes: [{ id: 'mes', mb: 25600, used: 123, boughtAt: t0, expiresAt: t0 + 10 * dayMs }] };
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), saved);
});

async function testAsync(name, run) {
  await run();
  passed++;
  console.log(`✓ ${name}`);
}

(async () => {
  await testAsync('live news requests only run inside a gated news, radio, or TV app session', async () => {
    let requests = 0, renders = 0;
    const sandbox = {
      Acc: { online: true }, phoneApp: 'home',
      NEWS: { on: 0, items: [], top: [], fam: [], deds: [], ts: 0 },
      fetch: async () => { requests++; return { ok: true, json: async () => ({ on: 1, items: [], top: [], fam: [], deds: [] }) }; },
      renderPhone: () => { renders++; },
    };
    vm.createContext(sandbox);
    vm.runInContext(newsRefresh, sandbox);
    await sandbox.newsRefresh(true);
    assert.equal(requests, 0, 'opening the game or home screen must not poll /api/news');
    sandbox.phoneApp = 'bwe';
    await sandbox.newsRefresh(true);
    assert.equal(requests, 0, 'a different metered app must not poll the news feed');
    sandbox.phoneApp = 'noticias';
    await sandbox.newsRefresh(true);
    assert.equal(requests, 1);
    assert.equal(renders, 1);
    sandbox.phoneApp = 'tv';
    await sandbox.newsRefresh(true);
    assert.equal(requests, 2);
    assert.match(phone, /if \(\['noticias', 'tv', 'musica'\]\.includes\(id\)[\s\S]*?newsRefresh\(true\)/);
  });

  await testAsync('automatic news milestones use the approved cloud exception and do not debit DarkCell', async () => {
    const posts = [];
    let dataCharges = 0, timers = 0;
    const sandbox = {
      Acc: { online: true, token: 'session-token' }, phoneApp: 'home',
      Date: Object.assign(function DateProxy() {}, { now: () => t0 }),
      p2DataAvailable: () => 0,
      p2DataConsume: () => { dataCharges++; return true; },
      fetch: async (url, options) => { posts.push([url, options]); return { ok: true }; },
      setTimeout: () => ++timers,
    };
    vm.createContext(sandbox);
    vm.runInContext(`let NEWS = { ts: 0 }; let newsLastPub = 0;\n${newsPublish}`, sandbox);
    sandbox.newsPub('🎂 Marco da vida');
    await Promise.resolve();
    assert.equal(posts.length, 1);
    assert.equal(posts[0][0], '/api/news/pub');
    assert.equal(JSON.parse(posts[0][1].body).txt, '🎂 Marco da vida');
    assert.equal(dataCharges, 0);
    assert.equal(timers, 1, 'publication may schedule a gated refresh; it must not pull while the phone is on home');
  });

  await testAsync('photo publication is stopped by the real data gate when quota is empty', async () => {
    const { sandbox, calls } = makeSandbox({ tel: 2, ano: 3, dadosCap: 0, dadosMB: 0, dadosPacotes: [] });
    Object.assign(sandbox, {
      phoneApp: null,
      V5: { shot: { url: 'data:image/jpeg;base64,AA==' }, publishIndex: null, ph: { active: true } },
      document: { getElementById: id => id === 'v5BweCaption' ? { value: 'Foto no bairro' } : null },
      bwePublicar: async () => { calls.posts = (calls.posts || 0) + 1; return true; },
      closeModal: () => { calls.modalCloses = (calls.modalCloses || 0) + 1; },
      v5Foto: on => { if (!on) { calls.photoCloses = (calls.photoCloses || 0) + 1; sandbox.V5.ph = null; } },
      toast: text => calls.toasts.push(String(text)),
    });
    await vm.runInContext(`(${v5SendPhoto})()`, sandbox);
    assert.deepEqual(calls.opens, ['bwe']);
    assert.equal(calls.posts || 0, 0, 'no request may be sent without quota');
    assert.equal(sandbox.phoneApp, 'semDados');
    assert.equal(calls.modalCloses, 1);
    assert.equal(calls.photoCloses, 1);
  });

  await testAsync('photo publication opens gated Bwé once, then posts without a second opening charge', async () => {
    const { sandbox, calls } = makeSandbox({ tel: 2, ano: 3 });
    Object.assign(sandbox, {
      phoneApp: null,
      V5: { shot: { url: 'data:image/jpeg;base64,AA==' }, publishIndex: null, ph: { active: true } },
      document: { getElementById: id => id === 'v5BweCaption' ? { value: 'Foto no bairro' } : null },
      bwePublicar: async () => { calls.posts = (calls.posts || 0) + 1; return true; },
      closeModal: () => { calls.modalCloses = (calls.modalCloses || 0) + 1; },
      v5Foto: on => { if (!on) { calls.photoCloses = (calls.photoCloses || 0) + 1; sandbox.V5.ph = null; } },
      toast: text => calls.toasts.push(String(text)),
    });
    await vm.runInContext(`(${v5SendPhoto})()`, sandbox);
    assert.deepEqual(calls.opens, ['bwe'], 'the app data gate is charged exactly once');
    assert.equal(calls.posts, 1);
    assert.equal(sandbox.phoneApp, 'bwe');
    assert.equal(sandbox.V5.shot, null);
    assert.equal(calls.modalCloses, 1);
    assert.equal(calls.photoCloses, 1);
  });

  console.log(`\n${passed} DarkCell data checks passed.`);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
