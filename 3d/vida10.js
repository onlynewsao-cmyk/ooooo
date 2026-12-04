/* =========================================================
   PRÓXIMA ENCARNAÇÃO — vida10.js · BLOCO 🟢 "MUNDO & FÉ"
   1. 🌍 Emigrar (Portugal, Brasil, África do Sul, Namíbia):
      visto+viagem caros, salários lá fora, saudade, remessas, regresso
   2. 🙏 Fé a sério: stat Fé (0–100) alimentado pelo culto/dízimo/coro
      (vida6), milagres raros, funeral abençoado
   3. 🎣 Hobbies: pesca na Ilha, futebol de domingo, kizomba, ginásio
   4. 📈 Inflação real: o índice ipc (vida6) passa a pesar no custo de vida
   Tudo por wrappers — zero alterações destrutivas nos sistemas.
   ========================================================= */
function v10G() { G.v10 = G.v10 || {}; return G.v10; }
function v10Fe() { const v = v10G(); if (v.fe === undefined) v.fe = 20; return v.fe; }
function v10Emig() { const v = v10G(); return v.emig || null; }

/* ---------- 🌍 EMIGRAR ---------- */
const V10_DEST = {
  portugal: { t: 'Portugal', ico: '🇵🇹', custo: 8000000, sal: [14, 30], saud: 6, nota: 'visto Schengen caro, salário em euros' },
  brasil: { t: 'Brasil', ico: '🇧🇷', custo: 5500000, sal: [9, 20], saud: 5, nota: 'mesma língua, kizomba até em São Paulo' },
  afsul: { t: 'África do Sul', ico: '🇿🇦', custo: 3500000, sal: [7, 16], saud: 4, nota: 'perto, muitos angolanos em Joanesburgo' },
  namibia: { t: 'Namíbia', ico: '🇳🇦', custo: 2200000, sal: [6, 13], saud: 3, nota: 'mesmo fuso, vento do deserto' },
};
function v10Emigrar(dest) {
  const D = V10_DEST[dest]; if (!D) return;
  if (v10Emig()) return toast('Já estás emigrado(a)!');
  if (G.idade < 18 || G.idade > 48) return toast('A emigração pede entre 18 e 48 anos.');
  if (G.preso > 0) return toast('🔒 Preso não emigra.');
  const custo = Math.round(D.custo * (cid().custo || 1));
  doAct(custo, () => {
    if (G.emprego) { G.historico.push(job(G.emprego.id).t); G.emprego = null; }
    v10G().emig = { dest, desde: G.ano, anos: 0, rem: 0 };
    return `✈️ EMIGRASTE para <b>${D.t}</b>! Voo do 4 de Fevereiro com lágrimas no embarque (${D.nota}). Pagaste visto, viagem e os primeiros meses: ${kzShort(custo)}. ` + fx({ felicidade: -6, fama: 2 });
  });
}
function v10Voltar() {
  const e = v10Emig(); if (!e) return;
  const D = V10_DEST[e.dest];
  doAct(0, () => {
    G.v10.emig = null;
    return `🛬 REGRESSASTE a Angola depois de ${e.anos} ano(s) em ${D.t}! O abraço da família no desembarque, o cheiro a muamba... Não há lugar como casa. ` + fx({ felicidade: 18, saude: 2 });
  }, 'cheer');
}
function v10Remessa() {
  const e = v10Emig(); if (!e) return;
  const val = 1000000;
  if (G.dinheiro < val) return toast('💸 Precisas de ' + kz(val) + ' para enviar.');
  if (!canAct()) return; G.acoes--;
  G.dinheiro -= val; e.rem += val;
  let t = `💸 Enviaste ${kzShort(val)} à família por agência de transferências. ` + fx({ karma: 3, felicidade: 3 });
  if (G.pai.vivo) { G.pai.rel = clamp(G.pai.rel + 6); }
  if (G.mae.vivo) { G.mae.rel = clamp(G.mae.rel + 6); }
  if (G.parceiro) { G.parceiro.rel = clamp(G.parceiro.rel + 5); }
  G.filhos.forEach(f => { f.rel = clamp(f.rel + 5); });
  after(t, 'good');
}
function v10EmigTick() {
  const e = v10Emig(); if (!e) return;
  const D = V10_DEST[e.dest]; e.anos++;
  const bruto = Math.round(R(D.sal[0], D.sal[1]) * 1000000 * (cid().custo || 1) / 1000) * 1000;
  const custo = Math.round(bruto * .55);
  const limpo = bruto - custo;
  G.dinheiro += limpo;
  addLog(`🌍 Ano ${e.anos} em ${D.t}: trabalho de sol a sol rendeu ${kzShort(bruto)}, a vida lá custou ${kzShort(custo)} — puseste <b>${kzShort(limpo)}</b> de parte.`, limpo > 5000000 ? 'good' : '');
  fx({ felicidade: -D.saud / 2 });
  if (typeof v9Stress === 'function') { const v9 = v9G(); v9.stress = clamp((v9.stress === undefined ? 25 : v9.stress) + 5); } // saudade pesa
  if (chance(.07)) { const m = Math.round(R(1, 4) * 1000000); G.dinheiro = Math.max(0, G.dinheiro - m); addLog(`📄 Problemas com os papéis da imigração: advogado e multas custaram ${kzShort(m)}.`, 'bad'); }
  if (chance(.05)) addLog(`🥘 Fizeste muamba de funje no fim de semana e os vizinhos estrangeiros adoraram. A saudade aligeirou. ` + fx({ felicidade: 5 }), 'good');
}

/* ---------- 🙏 FÉ A SÉRIO ---------- */
(function () {
  /* cada ato de fé (vida6) alimenta o stat Fé */
  const wrapFe = (nome, pts) => {
    if (typeof globalThis[nome] !== 'function') return;
    const _f = globalThis[nome];
    globalThis[nome] = function () { const r = _f.apply(this, arguments); try { const v = v10G(); v.fe = clamp(v10Fe() + pts); } catch (e) { } return r; };
  };
  wrapFe('v6Culto', 4); wrapFe('v6Dizimo', 3); wrapFe('v6Coro', 2);
  /* funeral: fé alta enche a igreja */
  const _dd = deathData;
  deathData = function (causa) {
    const fe = (G && G.v10 && G.v10.fe) || 0;
    const r = _dd.apply(this, arguments);
    if (fe >= 70) addLog('⛪ A igreja encheu-se para o teu funeral: o coro cantou a tua alma até ao céu. Uma vida de fé não se esquece.', 'gold');
    return r;
  };
})();
function v10FeTick() {
  const v = v10G(), fe = v10Fe();
  v.fe = clamp(fe - 1); // a fé esfria sem prática
  if (fe >= 70) fx({ karma: 1 });
  /* milagre: fé forte às vezes cura o impossível */
  if (G.doente && fe >= 60 && chance(.12)) {
    G.doente = false;
    addLog('🙏 Rezaste com fé e amanheceste sem a doença. O médico não soube explicar — a igreja chama-lhe milagre.', 'gold');
    fx({ felicidade: 12, karma: 2 });
  }
}

/* ---------- 🎣 HOBBIES ---------- */
function v10HobOnce(k) { const v = v10G(); v.hob = v.hob || {}; if (v.hob[k] === G.ano) return true; v.hob[k] = G.ano; return false; }
function v10Relax(pts) { try { if (typeof v9Stress === 'function') { const v9 = v9G(); v9.stress = clamp((v9.stress === undefined ? 25 : v9.stress) - pts); } } catch (e) { } }
function v10Pesca() {
  if (v10HobOnce('pesca')) return toast('🎣 Já pescaste este ano.');
  doAct(15000, () => {
    v10Relax(8);
    if (chance(.25)) { const peixe = R(60, 220) * 1000; G.dinheiro += peixe; return `🎣 Pesca na Ilha ao nascer do sol: apanhaste um <b>garoupa enorme</b>! Vendeste-a no mercado por ${kzShort(peixe)}. ` + fx({ felicidade: 8 }); }
    return pick(['🎣 Um dia inteiro de pesca na Ilha: mar calmo, dois carapaus e a cabeça lavada.', '🎣 Apanhaste mais conversa do que peixe, mas voltaste leve.', '🎣 Pescaria boa! O jantar de hoje é teu.']) + ' ' + fx({ felicidade: 6, saude: 1 });
  });
}
function v10Futebol() {
  if (v10HobOnce('fut')) return toast('⚽ A pelada deste ano já foi.');
  doAct(0, () => {
    v10Relax(6);
    if (chance(.05)) return '⚽ Domingo de pelada com os kambas: marcaste um golaço mas torceste o tornozelo. ' + fx({ saude: -6, felicidade: 5 });
    return pick(['⚽ Pelada de domingo no campinho de terra batida: suor, risadas e cerveja no fim.', '⚽ O teu passe de calcanhar fez o bairro gritar!', '⚽ Futebol de domingo: perderam, mas o churrasco ganhou-se.']) + ' ' + fx({ saude: 3, felicidade: 4 });
  }, 'dance');
}
function v10Kizomba() {
  if (v10HobOnce('kiz')) return toast('💃 Esta temporada de kizomba já deu o que tinha a dar.');
  doAct(10000, () => {
    v10Relax(7);
    let t = pick(['💃 Noite de kizomba: tarraxinha até às 3h, ninguém te tira o passo.', '💃 Aula e baile de kizomba: o corpo lembrou-se de que está vivo.', '💃 Semba, kizomba e um bocadinho de tarraxo. Noite perfeita.']) + ' ' + fx({ felicidade: 6, aparencia: 1 });
    if (G.idade >= 16 && !G.parceiro && chance(.15) && typeof meetSomeone === 'function') t += ' ' + meetSomeone('na pista de kizomba');
    return t;
  }, 'dance');
}
function v10Ginasio() {
  if (v10HobOnce('gym')) return toast('🏋️ O treino deste ano já está pago e feito.');
  doAct(30000, () => {
    v10Relax(4);
    return pick(['🏋️ Plano anual no ginásio: ferro, esteira e aquela dor boa no dia seguinte.', '🏋️ Treinos de força o ano inteiro: o espelho agradece.', '🏋️ Ginásio + corrida na marginal: corpo de atleta, mente sã.']) + ' ' + fx({ saude: 3, aparencia: 3, felicidade: 2 });
  });
}

/* ---------- 📈 INFLAÇÃO REAL: o ipc (vida6) passa a pesar no custo de vida ---------- */
(function () {
  const _cv = custoVida;
  custoVida = function () {
    const r = _cv.apply(this, arguments);
    try {
      const ipc = (typeof v6G === 'function' && G.v6 && typeof G.v6.ipc === 'number') ? G.v6.ipc : 1;
      const mult = Math.min(1.8, Math.max(1, ipc));
      if (mult > 1.01) {
        const extra = Math.round(r.c * (mult - 1));
        r.c += extra;
        r.det.push(`📈 inflação acumulada ×${mult.toFixed(2)} (+${kzShort(extra)})`);
      }
    } catch (e) { }
    return r;
  };
})();

/* ---------- tick anual ---------- */
(function () {
  const _au = ageUpLogic;
  ageUpLogic = function () {
    const r = _au.apply(this, arguments);
    if (r !== 'dead' && G && G.vivo) {
      try { v10EmigTick(); } catch (e) { console.error(e); }
      try { v10FeTick(); } catch (e) { console.error(e); }
      try {
        const ipc = (G.v6 && typeof G.v6.ipc === 'number') ? G.v6.ipc : 1;
        if (ipc > 1.45 && chance(.5)) addLog(`📈 A inflação aperta em Angola: os preços já estão ${Math.round((Math.min(1.8, ipc) - 1) * 100)}% acima do que eram quando nasceste. O kumbu estica cada vez menos.`, 'bad');
      } catch (e) { console.error(e); }
    }
    return r;
  };
})();

/* ---------- painel ---------- */
function v10TabMundo() {
  const e = v10Emig();
  if (e) {
    const D = V10_DEST[e.dest];
    return `<div class="card"><b>${D.ico} Emigrado(a) em ${D.t}</b><p class="dim">Desde ${e.desde} (${e.anos} ano(s)) · já enviaste ${kzShort(e.rem || 0)} à família. O trabalho lá rende muito mais, mas a saudade morde (−felicidade, +stress por ano).</p></div>`
      + list([
        btnItem('💸', 'Enviar remessa à família', 'O mambembe chega sempre a casa', '1M', 'v10Remessa()'),
        btnItem('🛬', 'Regressar a Angola', 'Não há lugar como casa', 'Grátis', 'v10Voltar()'),
      ]);
  }
  if (G.idade < 18 || G.idade > 48) return `<div class="card"><b>✈️ Emigrar</b><p class="dim">A emigração pede entre 18 e 48 anos (tens ${G.idade}).</p></div>`;
  return `<div class="card"><b>✈️ Emigrar</b><p class="dim">Visto + viagem + primeiros meses. Lá fora o salário é outro, mas a família fica… Podes voltar quando quiseres.</p></div>`
    + list(Object.keys(V10_DEST).map(k => {
      const D = V10_DEST[k];
      return btnItem(D.ico, `Emigrar: ${D.t}`, D.nota, kzShort(D.custo), `v10Emigrar('${k}')`, G.dinheiro < D.custo);
    }));
}
function v10TabFe() {
  const fe = v10Fe(), bar = `<div style="height:8px;border-radius:4px;background:rgba(255,255,255,.1);margin:6px 0"><div style="height:8px;border-radius:4px;background:${fe >= 70 ? '#ffd76a' : fe >= 40 ? '#2ecc71' : '#8fa3b8'};width:${fe}%"></div></div>`;
  return `<div class="card"><b>🙏 Fé</b>${bar}<span class="dim">${fe >= 70 ? 'Fé profunda: a comunidade é tua família e a paz mora contigo.' : fe >= 40 ? 'Vais mantendo a chama acesa.' : 'A fé esfria sem prática: culto, dízimo e coro alimentam-na.'}</span></div>`
    + list([
      btnItem('⛪', 'Assistir ao culto', 'Rezar e encontrar a comunidade', '2 mil', 'v6Culto()'),
      btnItem('🙏', 'Dar o dízimo', '10% de um mês de salário', '', 'v6Dizimo()', (G.v6 || {}).dizimo === G.ano),
      btnItem('🎶', 'Ensaiar com o coro', 'A tua voz na igreja', 'Grátis', 'v6Coro()', (G.v6 || {}).coro === (G.v6 || {}).dia),
    ])
    + '<p class="dim" style="padding:4px">Com fé alta, a vida ganha sentido: mais karma, paz na doença — e dizem que milagres acontecem.</p>';
}
function v10TabHob() {
  const v = v10G(), h = v.hob || {};
  return `<div class="card"><b>🎣 Hobbies</b><p class="dim">Um por ano de cada — baixam o stress e levantam o ânimo (e às vezes rendem!).</p></div>`
    + list([
      btnItem('🎣', 'Pesca na Ilha', 'Pode sair uma garoupa valiosa', '15 mil', 'v10Pesca()', h.pesca === G.ano),
      btnItem('⚽', 'Pelada de domingo', 'Futebol com os kambas', 'Grátis', 'v10Futebol()', h.fut === G.ano),
      btnItem('💃', 'Noite de kizomba', 'Tarraxinha até de madrugada', '10 mil', 'v10Kizomba()', h.kiz === G.ano),
      btnItem('🏋️', 'Ginásio', 'Corpo são, mente sã', '30 mil', 'v10Ginasio()', h.gym === G.ano),
    ]);
}
if (typeof PANELS !== 'undefined') PANELS.v10 = {
  ico: '🌍', t: 'Mundo & Fé', sub: 'Emigrar, igreja e hobbies',
  tabs: [['mundo', '🌍 Emigrar', v10TabMundo], ['fe', '🙏 Fé', v10TabFe], ['hob', '🎣 Hobbies', v10TabHob]],
};
/* entrada no menu do jogo, com o índice de inflação */
(function () {
  const _gm = gameMenu;
  gameMenu = function () {
    _gm.apply(this, arguments);
    try {
      const ipc = (G && G.v6 && typeof G.v6.ipc === 'number') ? G.v6.ipc : 1;
      const el = document.querySelector('#modal .choices');
      if (el) el.insertAdjacentHTML('afterbegin', `<button class="btn btn-ghost" onclick="closeModal();openPanel('v10')">🌍 Mundo &amp; Fé <small style="opacity:.7">📈 ×${Math.min(1.8, Math.max(1, ipc)).toFixed(2)}</small></button>`);
    } catch (e2) { }
  };
})();
