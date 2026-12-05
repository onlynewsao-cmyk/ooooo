/* =========================================================
   VIDA 9 — "VIDA PRÁTICA" (realismo do dia a dia)
   · Estações de Angola: época das chuvas (out–abr) e cacimbo
     (mai–set) mudam o tempo, os preços e a saúde
   · Micro-negócios: zungueira, banca de recargas, cantina
   · Carro a sério: combustível, revisão, seguro, multas
   · Higiene: banho, roupa, casa — o bairro repara em ti
   · Saúde mental: stress, burnout, psicólogo, férias
   Abre com Menu ☰ → 🧺 Vida prática
   ========================================================= */

/* ================= 1. ESTAÇÕES DE ANGOLA ================= */
function v9Estacao() {
  const mes = new Date().getMonth();   // 0=jan … 11=dez
  const chuvas = mes >= 9 || mes <= 3; // outubro a abril
  return chuvas
    ? { id: 'chuvas', ico: '🌧️', nome: 'Época das chuvas', desc: 'Chove forte, a comida sobe ~12%, o paludismo anda à solta e as estradas alagam.' }
    : { id: 'cacimbo', ico: '🌤️', nome: 'Cacimbo', desc: 'Seco e fresco. Menos paludismo, preços normais e festas no bairro.' };
}
/* o céu segue a estação (mais chuva de out–abr, quase nenhuma no cacimbo) */
setInterval(() => {
  try {
    if (document.hidden || typeof WTH === 'undefined') return;
    const e = v9Estacao();
    if (e.id === 'chuvas' && WTH.alvo === 0 && chance(.35)) { WTH.alvo = .55 + Math.random() * .45; if (WTH.proxT > 60) WTH.proxT = 20; }
    if (e.id === 'cacimbo' && WTH.alvo > 0 && chance(.5)) WTH.alvo = 0;
  } catch (e) { }
}, 25000);
/* preços sobem na época das chuvas */
(function () {
  const _cv = custoVida;
  custoVida = function () {
    const r = _cv.apply(this, arguments);
    if (v9Estacao().id === 'chuvas' && r.c > 0) { r.c = Math.round(r.c * 1.12); (r.det = r.det || []).push('🌧️ época das chuvas: comida mais cara'); }
    return r;
  };
})();

/* ================= 2. MICRO-NEGÓCIO PRÓPRIO ================= */
const V9_NEG = {
  zungueira: { ico: '🧺', t: 'Zungueira (venda na rua)', p: 150000, rend: [600000, 1400000], d: 'Vendes fruta, pão e doces na rua. Pouco investimento, lucro certo, mas a fiscalização chateia.' },
  recargas: { ico: '📱', t: 'Banca de recargas', p: 400000, rend: [1200000, 2600000], d: 'Vendes recargas e movimentos de dinheiro numa esquina movimentada.' },
  cantina: { ico: '🍲', t: 'Cantina caseira', p: 1500000, rend: [2500000, 6000000], d: 'Cozinhas muamba e funje para o bairro inteiro. Dá trabalho, mas enche.' },
};
function v9AbrirNeg(tipo) {
  const N = V9_NEG[tipo], v9 = v9G();
  if (v9.neg) return toast('Já tens um micro-negócio. Fecha-o primeiro se quiseres mudar.');
  doAct(N.p, () => {
    v9.neg = { tipo, desde: G.ano, licenca: false };
    return `${N.ico} Abriste a tua <b>${N.t}</b>! O bairro já sabe. ` + fx({ felicidade: 8, fama: 2 });
  }, 'cheer');
}
function v9Licenca() {
  const v9 = v9G(); if (!v9.neg || v9.neg.licenca) return;
  doAct(120000, () => { v9.neg.licenca = true; return '🪪 Licença de venda ambulante tirada no SIAC! A fiscalização já não te chateia. ' + fx({ karma: 1 }); });
}
function v9FecharNeg() {
  const v9 = v9G(); if (!v9.neg) return;
  const N = V9_NEG[v9.neg.tipo];
  if (!confirm(`Fechar a ${N.t}? Recebes de volta metade do investimento.`)) return;
  G.dinheiro += Math.round(N.p / 2); v9.neg = null;
  addLog(`📦 Fechaste a ${N.t}.`, ''); save(); refresh(); renderPanel(false);
}
function v9NegTick() {   // rendimento anual do micro-negócio
  const v9 = v9G(); if (!v9.neg) return;
  const N = V9_NEG[v9.neg.tipo];
  let v = Math.round(R(N.rend[0], N.rend[1]) * (cid().custo || 1));
  if (v9Estacao().id === 'cacimbo') v = Math.round(v * 1.1);   // cacimbo: mais gente na rua
  if (v9.neg.tipo === 'zungueira' && !v9.neg.licenca && chance(.18)) {
    const multa = Math.min(G.dinheiro, 80000);
    G.dinheiro -= multa;
    addLog(`🚨 A fiscalização apreendeu a tua mercadoria! Multa de ${kz(multa)}. Tira a licença no SIAC para trabalhares descansado(a). ` + fx({ felicidade: -6 }), 'bad');
    return;
  }
  G.dinheiro += v;
  addLog(`${N.ico} A tua ${N.t} rendeu ${kzShort(v)} este ano${v9.neg.licenca ? '' : ' (sem licença)'}.`, 'good');
}

/* ================= 3. CARRO A SÉRIO ================= */
const V9_CARROS = ['moto', 'carro', 'carronovo', 'jeep', 'hiace'];   // carroel é elétrico: sem combustível
function v9TemCarro() { return G.bens.some(b => V9_CARROS.includes(b)); }
function v9Carro() { const v9 = v9G(); v9.carro = v9.carro || { comb: 55, rev: G.ano, seguro: false }; return v9.carro; }
function v9Abastecer() {
  const c = v9Carro(), falta = 100 - c.comb, preco = Math.round(falta * 900 * (cid().custo || 1));
  if (falta < 5) return toast('⛽ O depósito está quase cheio.');
  doAct(preco, () => { c.comb = 100; return `⛽ Depósito cheio por ${kz(preco)}. A bomba estava ${v9Estacao().id === 'chuvas' ? 'cheia por causa das cheias' : 'vazia'}.`; });
}
function v9Revisao() {
  const c = v9Carro();
  doAct(150000, () => { c.rev = G.ano; return '🔧 Revisão feita: travões, óleo e pneus em dia. O carro anda seguro. ' + fx({ felicidade: 2 }); });
}
function v9Seguro() {
  const c = v9Carro();
  doAct(250000, () => { c.seguro = true; c.seguroAno = G.ano; return '📄 Seguro contra todos os riscos ativado por 1 ano. Agora andas descansado(a).'; });
}
function v9CarroTick() {
  if (!v9TemCarro()) return;
  const c = v9Carro();
  c.comb = Math.max(0, c.comb - R(18, 30));
  if (c.seguro && G.ano - (c.seguroAno || 0) >= 1) { c.seguro = false; addLog('📄 O seguro do carro expirou. Renova no painel Vida Prática.'); }
  if (c.comb <= 0) {
    addLog('⛽ <b>Ficaste sem combustível!</b> O carro está parado até abasteceres.', 'bad');
    if (G.emprego && G.emprego.id === 'yango') { addLog('🚕 Sem combustível não fizeste corridas de Kandonga este ano.', 'bad'); return; }
  }
  if (c.comb > 0 && chance(.07)) {   // acidente
    const semRev = G.ano - c.rev >= 2;
    if (chance(semRev ? .3 : .1)) {
      const rep = R(200000, 900000);
      if (c.seguro) { const fr = Math.round(rep * .15); G.dinheiro = Math.max(0, G.dinheiro - fr); addLog(`💥 Bateste o carro! O seguro cobriu quase tudo — pagaste só a franquia de ${kz(fr)}. ` + fx({ felicidade: -4 }), 'bad'); }
      else { G.dinheiro = Math.max(0, G.dinheiro - rep); addLog(`💥 Bateste o carro${semRev ? ' (a revisão estava atrasada!)' : ''}! Sem seguro pagaste a reparação toda: ${kz(rep)}. ` + fx({ felicidade: -8, saude: -3 }), 'bad'); }
    }
  }
  if (c.comb > 0 && chance(.05)) { const m = 25000; G.dinheiro = Math.max(0, G.dinheiro - m); addLog(`🚓 Operação stop: multa de ${kz(m)} por ${pick(['excesso de velocidade', 'falta de triângulo', 'estacionamento proibido'])}.`, 'bad'); }
}

/* ================= 4. HIGIENE E ROTINA ================= */
function v9Hig() { const v9 = v9G(); if (v9.hig === undefined) v9.hig = 80; return v9.hig; }
function v9Banho() {
  const rua = G.casa.tipo === 'rua';
  doAct(rua ? 0 : 3000, () => { v9G().hig = clamp(v9Hig() + (rua ? 18 : 35)); return rua ? '🚿 Banho no rio. Não é a mesma coisa, mas refresca. ' + fx({ aparencia: 2 }) : '🚿 Banho demorado com água quente e sabonete bom. Cheiras a novo(a)! ' + fx({ aparencia: 3, felicidade: 3 }); });
}
function v9Roupa() { doAct(8000, () => { v9G().hig = clamp(v9Hig() + 12); return '🧺 Roupa lavada e estendida ao sol. A vizinha até elogiou o cheiro. ' + fx({ aparencia: 2, karma: 1 }); }); }
function v9Limpar() {
  if (G.casa.tipo === 'rua') return toast('Não tens casa para limpar.');
  doAct(0, () => '🧹 Limpaste a casa toda: varrer, esfregar, arrumar. O lar agradece. ' + fx({ felicidade: 3, karma: 1 }));
}
function v9HigTick() {
  const v9 = v9G(); v9.hig = clamp(v9Hig() - R(9, 15));
  if (v9.hig < 30) {
    fx({ aparencia: -3, felicidade: -2 });
    if (chance(.5)) addLog(`🫢 ${pick(['As pessoas afastaram-se de ti no candongueiro', 'Um amigo disse baixinho: "mano, toma um banho"', 'As moscas andam atrás de ti'])}. A higiene está em baixo — toma banho!`, 'bad');
  }
}

/* ================= 5. SAÚDE MENTAL ================= */
function v9Stress() { const v9 = v9G(); if (v9.stress === undefined) v9.stress = 25; return v9.stress; }
function v9Psicologo() {
  doAct(80000, () => { v9G().stress = clamp(v9Stress() - 35); return '🧠 Uma hora de terapia: falaste de tudo e saíste mais leve. ' + fx({ felicidade: 6 }); }, 'think');
}
function v9Ferias() {
  if (!G.emprego) return toast('Precisas de emprego para gozar férias.');
  const p = Math.round(300000 * (cid().custo || 1));
  doAct(p, () => { v9G().stress = clamp(v9Stress() - 50); return `🏖️ Uma semana de férias na Ilha: praia, peixe grelhado e zero despertador. ` + fx({ felicidade: 12, saude: 3 }); }, 'cheer');
}
function v9StressTick() {
  const v9 = v9G(); let s = v9Stress();
  if (G.emprego) s += 7;
  if (G.part) s += 4;
  if (G.emprestimo && G.emprestimo.divida > 0) s += 6;
  if (G.preso > 0) s += 15;
  if (G.parceiro) s -= 4;
  if (typeof v8Netos === 'function' && G.idade >= 60 && v8Netos() > 0) s -= 3;   // os netos alegram a velhice
  s -= 3;   // recuperação natural
  v9.stress = clamp(s);
  if (v9.stress >= 80 && !v9.burnout) {
    v9.burnout = true;
    fx({ saude: -8, felicidade: -10 });
    addLog('🧠⚠️ <b>Burnout!</b> Acordaste sem forças nem vontade de sair da cama. O corpo parou por ti — tira férias ou fala com um psicólogo.', 'bad');
    if (typeof newsPub === 'function' && G.stats.fama > 40) newsPub(`🧠 ${G.nome} afastou-se do trabalho por esgotamento. Saúde mental importa!`);
  } else if (v9.stress < 50 && v9.burnout) {
    v9.burnout = false;
    addLog('🧠 Recuperaste do esgotamento. Estás de volta, com mais calma. ' + fx({ felicidade: 5 }), 'good');
  }
}

/* ================= estado + tick anual ================= */
function v9G() { G.v9 = G.v9 || {}; return G.v9; }
(function () {
  const _age = ageUpLogic;
  ageUpLogic = function () {
    const r = _age.apply(this, arguments);
    try {
      if (G && G.vivo) {
        const e = v9Estacao(), e0 = v9G().est;
        if (e0 !== e.id) { v9G().est = e.id; addLog(`${e.ico} Começou <b>${e.nome === 'Época das chuvas' ? 'a época das chuvas' : 'o cacimbo'}</b>. ${e.desc}`); }
        if (e.id === 'chuvas' && chance(.2)) addLog(`🌧️ Choveu torrencialmente: ${pick(['a estrada alagou e o candongueiro atrasou-se', 'a baixa ficou cheia de água', 'o telhado pingou a noite toda'])}.`);
        if (e.id === 'chuvas' && chance(.12)) addLog('🦟 Com as chuvas veio o paludismo ao bairro — cuida da tua saúde no Hospital.', 'bad');
        if (e.id === 'cacimbo' && chance(.25)) addLog(`🌤️ No cacimbo: ${pick(['festa de bairro com kizomba até tarde', 'pesca boa na Ilha', 'tardes frescas perfeitas para o pelouro'])}. ` + fx({ felicidade: 3 }), 'good');
        v9NegTick(); v9CarroTick(); v9HigTick(); v9StressTick();
      }
    } catch (err) { console.error(err); }
    return r;
  };
})();

/* ================= PAINEL "🧺 VIDA PRÁTICA" ================= */
function v9TabNeg() {
  const v9 = v9G(), n = v9.neg;
  if (n) {
    const N = V9_NEG[n.tipo];
    return `<div class="card"><b>${N.ico} ${N.t}</b><br><span class="dim">${N.d}</span><br><span class="dim">Desde o ano ${n.desde} · ${n.licenca ? '🪪 licenciado ✅' : '⚠️ sem licença'}</span></div>`
      + list([
        !n.licenca ? btnItem('🪪', 'Tirar licença no SIAC', 'A fiscalização deixa-te em paz', '120 mil', 'v9Licenca()') : '',
        btnItem('📦', 'Fechar o negócio', 'Recebes metade do investimento', '', 'v9FecharNeg()'),
      ].filter(Boolean));
  }
  return '<p class="dim" style="padding:4px 2px">O teu próprio negócio: rende todos os anos, sem patrão.</p>'
    + list(Object.keys(V9_NEG).map(k => { const N = V9_NEG[k]; return btnItem(N.ico, N.t, `${N.d} Rende ~${kzShort(N.rend[0])}–${kzShort(N.rend[1])}/ano`, kzShort(N.p), `v9AbrirNeg('${k}')`, G.idade < 16); }));
}
function v9TabCarro() {
  if (!v9TemCarro()) return '<p class="dim center" style="padding:24px">🚗 Ainda não tens carro nem motorizada.<br>Compra um em <b>Banco → Bens</b> (o elétrico não gasta combustível!).</p>';
  const c = v9Carro();
  return `<div class="card"><b>🚗 O teu veículo</b><br>⛽ Combustível: <b>${Math.round(c.comb)}%</b> · 🔧 Revisão: ${G.ano - c.rev === 0 ? 'em dia ✅' : `há ${G.ano - c.rev} ano(s) ⚠️`} · 📄 Seguro: ${c.seguro ? 'ativo ✅' : 'não tens ⚠️'}</div>`
    + list([
      btnItem('⛽', 'Abastecer', 'Bomba de gasolina', `~${kzShort(Math.round((100 - c.comb) * 900))}`, 'v9Abastecer()', c.comb > 95),
      btnItem('🔧', 'Revisão anual', 'Menos acidentes, motor saudável', '150 mil', 'v9Revisao()', G.ano - c.rev < 1),
      btnItem('📄', 'Seguro (1 ano)', 'Acidente? Pagas só 15%', '250 mil', 'v9Seguro()', c.seguro),
    ]);
}
function v9TabRotina() {
  const h = v9Hig(), bar = v => `<div style="height:8px;border-radius:4px;background:rgba(255,255,255,.1);margin:6px 0"><div style="height:8px;border-radius:4px;background:${v > 60 ? '#2ecc71' : v > 30 ? '#ffcb00' : '#e74c3c'};width:${v}%"></div></div>`;
  return `<div class="card"><b>🧼 Higiene</b>${bar(h)}<span class="dim">${h > 60 ? 'Estás limpinho(a) e cheiroso(a).' : h > 30 ? 'Já era hora de um banho…' : '⚠️ As pessoas afastam-se de ti!'}</span></div>`
    + list([
      btnItem('🚿', G.casa.tipo === 'rua' ? 'Banho no rio' : 'Tomar banho', G.casa.tipo === 'rua' ? 'Água fria mas refresca' : 'Água quente e sabonete', G.casa.tipo === 'rua' ? 'Grátis' : '3 mil', 'v9Banho()'),
      btnItem('🧺', 'Lavar a roupa', 'Roupa cheirosa ao sol', '8 mil', 'v9Roupa()'),
      btnItem('🧹', 'Limpar a casa', 'O lar agradece', 'Grátis', 'v9Limpar()', G.casa.tipo === 'rua'),
    ]);
}
function v9TabMente() {
  const s = v9Stress(), bar = v => `<div style="height:8px;border-radius:4px;background:rgba(255,255,255,.1);margin:6px 0"><div style="height:8px;border-radius:4px;background:${v < 50 ? '#2ecc71' : v < 80 ? '#ffcb00' : '#e74c3c'};width:${v}%"></div></div>`;
  return `<div class="card"><b>🧠 Stress</b>${bar(s)}<span class="dim">${s < 50 ? 'Mente tranquila.' : s < 80 ? 'A pressão está a subir. Descansa!' : '⚠️ À beira do esgotamento!'}</span></div>`
    + list([
      btnItem('🏖️', 'Férias na Ilha', 'Uma semana sem despertador', '300 mil', 'v9Ferias()', !G.emprego),
      btnItem('🧠', 'Psicólogo', 'Uma hora para falar de tudo', '80 mil', 'v9Psicologo()'),
    ])
    + '<p class="dim" style="padding:4px">Dormir bem, a família e o descanso baixam o stress; trabalho a dobrar, dívidas e a cadeia sobem-no.</p>';
}
if (typeof PANELS !== 'undefined') PANELS.v9 = {
  ico: '🧺', t: 'Vida Prática', sub: 'Negócio, carro, rotina e mente',
  tabs: [['neg', '💼 Negócio', v9TabNeg], ['carro', '🚗 Carro', v9TabCarro], ['rotina', '🧺 Rotina', v9TabRotina], ['mente', '🧠 Mente', v9TabMente]],
};
/* entrada no menu do jogo + a estação aparece no menu */
(function () {
  const _gm = gameMenu;
  gameMenu = function () {
    _gm.apply(this, arguments);
    try {
      const e = v9Estacao();
      const el = document.querySelector('#modal .choices');
      if (el) el.insertAdjacentHTML('afterbegin', `<button class="btn btn-ghost" onclick="closeModal();openPanel('v9')">🧺 Vida prática <small style="opacity:.7">${e.ico} ${e.nome}</small></button>`);
    } catch (e2) { }
  };
})();
