/* =========================================================
   VIDA 8 — "CICLO DA VIDA"
   O bloco que fecha a história de uma vida:
   · Filhos que crescem A SÉRIO: desempenho escolar, adolescência,
     universidade/trabalho, saem de casa, dão-te netos e ajudam-te
     na velhice
   · Velhice jogável: reforma, domingos com os netos, respeito
   · Testamento: regista a tua preferência de legado
   · Reencarnação: preserva integralmente o património e o percurso;
     o legado de caridade acrescenta karma
   ========================================================= */

/* ---------- estado ---------- */
function v8G() { G.v8 = G.v8 || { test: null, testAno: 0, netosVistos: 0, velho: false }; return G.v8; }
const V8_JOVEM = ['biscateiro(a)', 'vendedor(a) ambulante', 'ajudante de obras', 'estafeta de mota'];
const V8_MEDIO = ['caixa de loja', 'cabeleireiro(a)', 'mecânico(a)', 'copeiro(a)', 'segurança', 'costureiro(a)'];
const V8_BOM = ['professor(a)', 'enfermeiro(a)', 'técnico(a) de informática', 'contabilista', 'funcionário(a) público'];
const V8_UNI = ['engenheiro(a)', 'advogado(a)', 'médico(a)', 'programador(a)', 'gestor(a)'];
function v8KidInit(f) {
  if (f.desemp === undefined) f.desemp = f.escola === 'privada' ? R(50, 75) : R(25, 55);
  if (f.saude === undefined) f.saude = R(55, 90);
  return f;
}
function v8Netos() { return G.filhos.reduce((s, f) => s + (f.netos || 0), 0); }

/* ---------- tick anual: os filhos vivem a própria vida ---------- */
function v8KidTick() {
  const v8 = v8G();
  G.filhos.forEach(f => {
    v8KidInit(f);
    const n1 = f.nome.split(' ')[0];
    /* --- infância: desempenho escolar --- */
    if (f.idade >= 6 && f.idade <= 12) {
      f.desemp = Math.max(0, Math.min(100, f.desemp + (f.escola === 'privada' ? R(4, 9) : R(0, 5)) + (f.expl ? R(3, 6) : 0) - (f.rel < 30 ? 4 : 0)));
      if (chance(.06)) addLog(`📚 ${n1} ${f.desemp >= 60 ? 'passou com distinção! A professora elogiou-o(a) na reunião' : 'teve dificuldades este ano'}.`, f.desemp >= 60 ? 'good' : '');
    }
    /* --- adolescência: a fase difícil --- */
    if (f.idade >= 13 && f.idade <= 17) {
      f.desemp = Math.max(0, Math.min(100, f.desemp + (f.escola === 'privada' ? R(2, 7) : R(-1, 4)) + (f.expl ? R(2, 5) : 0)));
      if (f.rel < 35 && chance(.12)) {
        const p = pick(['chegou a casa de madrugada sem dizer nada', 'faltou às aulas uma semana inteira', 'andou em más companhias no bairro']);
        f.desemp = Math.max(0, f.desemp - 8);
        addLog(`😤 Adolescência difícil: ${n1} ${p}. A relação precisa de atenção. ` + fx({ felicidade: -5 }), 'bad');
      } else if (f.rel > 75 && chance(.1)) {
        addLog(`🌟 ${n1} ${pick(['ganhou um prémio na escola', 'ajudou nos afazeres de casa sem ninguém pedir', 'disse que quer ser como tu quando crescer'])}. ` + fx({ felicidade: 6 }), 'good');
      }
    }
    /* --- maioridade: o futuro decide-se pelo desempenho --- */
    if (f.idade === 18 && !f.trabalho) {
      if (f.desemp >= 65) {
        f.uni = true; f.uniAno = 1;
        addLog(`🎓 ${n1} entrou na universidade! ${f.escola === 'privada' ? 'Os anos de colégio valeram a pena.' : 'Um orgulho para a família!'} ` + fx({ felicidade: 10, fama: 2 }), 'gold');
      } else if (f.desemp >= 40) {
        f.trabalho = pick(V8_MEDIO); f.sal = R(900000, 2200000);
        addLog(`💼 ${n1} começou a trabalhar como ${f.trabalho}.`, 'good');
      } else {
        f.trabalho = pick(V8_JOVEM); f.sal = R(300000, 800000);
        addLog(`🧢 ${n1} deixou a escola e virou ${f.trabalho} para se orientar na vida.`);
      }
    }
    /* --- universidade do filho/a --- */
    if (f.uni) {
      f.uniAno = (f.uniAno || 1) + 1;
      if (f.uniAno <= 4) { const p = Math.round(1800000 * (cid().custo || 1)); G.dinheiro -= Math.min(G.dinheiro, p); }
      else { f.uni = false; f.trabalho = pick(V8_UNI); f.sal = R(3500000, 9000000); addLog(`🎓 ${n1} formou-se e arranjou emprego como ${f.trabalho}! A família inteira celebrou. ` + fx({ felicidade: 14, fama: 3 }), 'gold'); }
    }
    /* --- sair de casa --- */
    if (!f.casa && f.idade >= 21 && f.trabalho && chance(.3)) {
      f.casa = true;
      addLog(`🏠 ${n1} saiu de casa: arrendou um quarto e começou a vida própria. ` + fx({ felicidade: 4, karma: 1 }), 'gold');
    }
    /* --- netos! --- */
    if (f.casa && f.idade >= 24 && f.idade <= 42 && chance(.14)) {
      f.netos = (f.netos || 0) + 1;
      addLog(`👶 ${n1} deu-te ${f.netos > 1 ? 'mais um neto' : 'o teu primeiro neto'}! ${pick(['O choro do bebé encheu a casa de alegria.', 'A família cresceu.', 'Já és avô/avó!'])} ` + fx({ felicidade: 12 }), 'gold');
    }
    /* --- filhos adultos ajudam na tua velhice --- */
    if (G.idade >= 60 && f.trabalho && f.rel > 55 && chance(.7)) {
      const aj = Math.round((f.sal || 800000) * R(8, 18) / 100);
      if (aj > 0) { G.dinheiro += aj; addLog(`💸 ${n1} mandou ${kz(aj)} para ajudar em casa. ${f.rel > 80 ? '"Pai/Mãe, cuidaste de mim, agora cuido eu de ti."' : ''} ` + fx({ felicidade: 6 }), 'good'); }
    }
    f.rel = clamp(f.rel);
  });
  /* --- chegada à velhice --- */
  if (G.idade === 60 && !v8.velho) {
    v8.velho = true;
    addLog(`🎖️ Chegaste aos 60! O bairro já te trata com respeito de mais velho. ${G.filhos.length ? 'Os teus filhos olham por ti.' : ''} ` + fx({ karma: 2, felicidade: 5 }), 'gold');
    if (typeof newsPub === 'function') newsPub(`🎖️ ${G.nome} completou 60 anos em ${G.cidade.prov}, rodeado(a) pela família.`);
  }
  /* --- domingo com os netos --- */
  if (G.idade >= 60 && v8Netos() > 0 && chance(.35)) {
    addLog(`🧒 Domingo com ${v8Netos() > 1 ? 'os netos' : 'o neto'}: almoço em família, risadas e histórias do teu tempo. ` + fx({ felicidade: 8, saude: 2 }), 'good');
  }
}
(function () { const _age = ageUpLogic; ageUpLogic = function () { const r = _age.apply(this, arguments); try { if (G && G.vivo) v8KidTick(); } catch (e) { console.error(e); } return r; }; })();

/* ---------- interações novas no painel da família ---------- */
function v8Explicador(i) {
  const f = G.filhos[i]; if (!f) return;
  const p = Math.round(350000 * (cid().custo || 1));
  doAct(p, () => { f.expl = G.ano; v8KidInit(f); f.desemp = Math.min(100, f.desemp + R(4, 8)); return `📖 Pagaste um explicador para ${f.nome.split(' ')[0]} (${kz(p)}/ano). As notas já estão a subir! ` + fx({ karma: 1 }); }, 'love');
}
function v8DarDinheiro(i) {
  const f = G.filhos[i]; if (!f) return;
  const v = Math.round(100000 * (cid().custo || 1));
  doAct(v, () => { f.rel = clamp(f.rel + 6); return `💸 Deste ${kz(v)} a ${f.nome.split(' ')[0]}${f.casa ? ' para a casa dele(a)' : ''}. ` + fx({ felicidade: 3, karma: 2 }); }, 'love');
}
function v8NetosUI() {
  const n = v8Netos(); if (!n) return '';
  const v8 = v8G();
  return sec(`👶 Netos (${n})`) + list([btnItem('🧒', 'Passar o domingo com ' + (n > 1 ? 'os netos' : 'o neto'), 'Alegria garantida', 'Grátis', 'v8VerNetos()', v8.netosVistos === G.ano)]);
}
function v8VerNetos() {
  const v8 = v8G(); if (v8.netosVistos === G.ano) return;
  v8.netosVistos = G.ano; playerEmote('cheer');
  addLog(`🧒 Um domingo inteiro com ${v8Netos() > 1 ? 'os netos' : 'o neto'}: contaste histórias, deste doces e ouviste "conta outra vez!". ` + fx({ felicidade: 10, saude: 1 }), 'good');
  save(); refresh();
}
/* testamento + enriquecer as linhas dos filhos no painel */
(function () {
  const _fam = familiaUI;
  familiaUI = function () {
    let h = _fam.apply(this, arguments);
    if (G.idade >= 18) h += sec('📜 Testamento') + list([btnItem('📜', G.v8 && G.v8.test ? 'Testamento feito ✅' : 'Fazer o testamento', v8TestDesc(), G.v8 && G.v8.test ? 'Rever' : 'Grátis', 'v8TestUI()')]);
    if (G.idade >= 18) h += v8NetosUI();
    return h;
  };
})();
function v8TestDesc() {
  const t = G.v8 && G.v8.test;
  return { conjuge: 'Preferência de legado: cônjuge', filhos: 'Preferência de legado: filhos', caridade: 'Legado de caridade (+karma)' }[t] || 'Regista a tua vontade de legado; o património acompanha-te na próxima encarnação';
}
function v8TestUI() {
  if (G.idade < 18) return toast('Só a partir dos 18 anos.');
  const pat = patrimonio();
  openModal(`<div class="mico">📜</div><h3>Testamento</h3>
    <p class="center">Património atual: <b>${kzShort(pat)}</b><br><span class="dim">Regista a tua preferência de legado. Na próxima encarnação, o património, os bens e os negócios continuam contigo; a opção de caridade acrescenta karma, sem apagar o que construíste.</span></p>
    <div class="choices">
      ${G.parceiro && G.parceiro.casado ? `<button class="choice" onclick="v8Test('conjuge')">💍 Preferência: cônjuge<small>${esc(G.parceiro.nome.split(' ')[0])} como beneficiário do teu legado</small></button>` : ''}
      ${G.filhos.length ? `<button class="choice" onclick="v8Test('filhos')">👶 Preferência: filhos<small>divisão do legado em partes iguais (${G.filhos.length})</small></button>` : ''}
      <button class="choice" onclick="v8Test('caridade')">🕊️ Legado de caridade<small>+karma · o património continua contigo</small></button>
      ${!G.parceiro && !G.filhos.length ? '<p class="dim center">Sem cônjuge nem filhos: podes registar caridade como legado; o património continua contigo na próxima encarnação.</p>' : ''}
      <button class="choice" onclick="closeModal()">Fechar</button>
    </div>`);
}
function v8Test(t) {
  const v8 = v8G(); v8.test = t; v8.testAno = G.ano;
  closeModal();
  addLog(`📜 Testamentо assinado no notário: ${v8TestDesc()}.`, 'good');
  toast('📜 Testamento registado.');
  save(); refresh();
}

/* ---------- morte completa: funeral + herança entre encarnações ---------- */
(function () {
  const _dd = deathData;
  deathData = function (causa) {
    const d = _dd.apply(this, arguments);
    try {
      const v8 = G.v8 || {};
      const fam = (G.parceiro ? 1 : 0) + G.filhos.length + G.amigos.filter(a => a.rel > 40).length;
      const netos = G.filhos.reduce((s, f) => s + (f.netos || 0), 0);
      /* funeral */
      const presentes = Math.min(200, fam * 3 + netos * 2 + (G.stats.fama > 30 ? 40 : 0) + (G.stats.karma > 60 ? 15 : 0));
      const funeral = fam === 0 ? 'O funeral foi simples e silencioso — não havia ninguém para te chorar. 😔'
        : `O funeral juntou ${presentes} pessoas${netos ? `, incluindo ${netos} neto(s)` : ''}. ${G.stats.karma > 60 ? 'O bairro inteiro veio dar o último adeus.' : 'A família chorou-te com saudade.'}`;
      /* O património integral acompanha o jogador na nova personagem. O testamento fica como preferência de legado. */
      const her = Math.max(0, Math.round(Number(d.patrimonio) || 0));
      let herTxt = '';
      if (v8.test === 'caridade') {
        meta.karmaBonus = Math.min(12, (meta.karmaBonus || 0) + 6);
        d.kb = meta.karmaBonus;
        herTxt = `🕊️ Registaste um legado de caridade e ganhaste karma. O património integral (${kzShort(her)}) acompanha-te na próxima encarnação.`;
      } else if (v8.test) {
        const quem = v8.test === 'conjuge' ? 'o cônjuge' : 'os filhos';
        herTxt = `📜 O testamento registou ${quem} como preferência de legado. Todo o património (${kzShort(her)}) continua contigo na próxima encarnação.`;
      } else {
        herTxt = `☯ Todo o património construído (${kzShort(her)}) acompanha-te na próxima encarnação, juntamente com os teus bens, negócios e relações.`;
      }
      meta.heranca = 0; meta.herancaDe = null;
      d.destino += `<br><span style="opacity:.85">${funeral}</span><br>${herTxt}`;
      const vid = meta.vidas[meta.vidas.length - 1];
      if (vid) { vid.heranca = her; vid.testamento = v8.test || null; vid.netos = netos; }
      Acc.persist(null, meta);
      if (typeof newsPub === 'function' && presentes > 30) newsPub(`🕯️ O funeral de ${G.nome} juntou ${presentes} pessoas em ${G.cidade.prov}.`);
    } catch (e) { console.error(e); }
    return d;
  };
  /* compatibilidade com saves antigos que guardavam apenas uma herança parcial */
  const _nl = newLife;
  newLife = function () {
    const g = _nl.apply(this, arguments);
    try {
      if (meta.heranca && meta.heranca > 0) {
        G.dinheiro += meta.heranca;
        addLog(`📜 <b>Herança de outra vida!</b> A família de ${esc(meta.herancaDe || 'um antepassado')} guardou ${kz(meta.heranca)} que chegou até ti nesta encarnação.`, 'gold');
        toast(`📜 Recebeste ${kzShort(meta.heranca)} de herança da tua vida passada!`);
        meta.heranca = 0; meta.herancaDe = null;
        // newLife() já guardou o estado inicial; volta a persistir o jogo com a herança aplicada.
        Acc.persist(G, meta);
      }
    } catch (e) { console.error(e); }
    return g;
  };
})();
