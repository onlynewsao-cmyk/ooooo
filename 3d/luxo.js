/* =========================================================
   LUXO — "VIDA DE RICO"
   · Staff doméstico: empregada, cozinheiro, motorista
     particular e guarda-costas — com salários anuais,
     requisitos e benefícios reais no dia a dia
   · Embarcações próprias: lancha, iate e superiate
     (passeios ao Mussulo, festas e renda de charter)
   · Aviação privada: jato ligeiro e jato executivo
     (voos para o país inteiro e para o estrangeiro)
   A vida de rico custa: quem não paga os salários fica
   sem staff, e a manutenção dos bens pesa no orçamento.
   ========================================================= */

const LUX_STAFF = {
  empregada: {
    ico: '🧹', t: 'Empregada Doméstica', sal: 240000, art: 'a',
    req: () => ['vivenda', 'mansao'].includes(G.casa.id),
    reqTxt: 'Precisa de vivenda ou mansão',
    papel: 'mantém a casa sempre limpa e a roupa tratada — a higiene deixa de ser problema teu',
    efeito: 'Higiene estável · casa impecável'
  },
  cozinheiro: {
    ico: '👨‍🍳', t: 'Cozinheiro', sal: 360000, art: 'o',
    req: () => ['vivenda', 'mansao'].includes(G.casa.id),
    reqTxt: 'Precisa de vivenda ou mansão',
    papel: 'cozinha todos os dias: mufete, funge de bombó, muamba de galinha — nunca mais passas fome',
    efeito: 'Comes bem todo o ano · fome sempre saciada'
  },
  motorista: {
    ico: '🚗', t: 'Motorista Particular', sal: 400000, art: 'o',
    req: () => G.bens.some(b => { const B = bemT(b); return B && (B.carta || /carro|moto|jeep|hiace/.test(b)); }),
    reqTxt: 'Precisa de ter um carro',
    papel: 'leva-te a todo o lado no teu próprio carro: combustível tratado por ele, multas resolvidas na hora',
    efeito: 'Combustível incluído · sem multas de trânsito · vais na cadeira de trás'
  },
  guarda: {
    ico: '💂', t: 'Guarda-Costas', sal: 480000, art: 'o',
    req: () => true,
    reqTxt: '',
    papel: 'anda contigo dia e noite: ladrões e assaltantes pensam duas vezes antes de te tocar',
    efeito: 'Proteção contra roubos e assaltos · presença que impressiona'
  }
};
const LUX_STAFF_IDS = Object.keys(LUX_STAFF);

const LUX_BARCOS = {
  lancha:    { id: 'lancha',    ico: '🚤', t: 'Lancha Rápida 28 pés',    p: 55000000,   manut: 2400000,  renda: 3600000,  ef: { felicidade: 8, fama: 4 },   sub: 'Fibra, 2 motores — para escapadinhas ao Mussulo' },
  iate:      { id: 'iate',      ico: '🛥️', t: 'Iate de Cruzeiro 52 pés', p: 350000000,  manut: 9000000,  renda: 18000000, ef: { felicidade: 14, fama: 12 }, sub: 'Cabines, cozinha e convés de sol — a vida do Bahia' },
  superiate: { id: 'superiate', ico: '🛳️', t: 'Superiate Kianda 85 pés', p: 1500000000, manut: 36000000, renda: 72000000, ef: { felicidade: 22, fama: 30 }, sub: 'Heliporto, jacuzzi e tripulação própria' }
};
const LUX_AVIOES = {
  cessna: { id: 'cessna', ico: '🛩️', t: 'Jato Ligeiro Cessna',      p: 900000000,  manut: 48000000,  ef: { felicidade: 18, fama: 18 }, sub: '6 lugares — perfeito para o Lubango ou Benguela' },
  gulf:   { id: 'gulf',   ico: '✈️', t: 'Jato Executivo Gulfstream', p: 2800000000, manut: 120000000, ef: { felicidade: 26, fama: 40 }, sub: 'Alcance intercontinental: Dubai, Lisboa, Rio — quando quiseres' }
};

function luxG() { G.lux = G.lux || { staff: [] }; return G.lux; }
function luxTem(id) { return !!(G.lux && G.lux.staff && G.lux.staff.includes(id)); }
function luxBensAgua() { return (G.bens || []).filter(b => LUX_BARCOS[b]); }
function luxBensAr() { return (G.bens || []).filter(b => LUX_AVIOES[b]); }

/* ---------------- compra de bens de luxo ---------------- */
function luxBuy(id) {
  const B = LUX_BARCOS[id] || LUX_AVIOES[id]; if (!B) return;
  if (G.bens.includes(id)) return toast('Já tens isto.');
  if (!G.tel) return toast('📵 Precisas de telemóvel para tratar da papelada.');
  const naLojaReal = typeof naLoja === 'function' ? naLoja : () => false;
  const taxa = naLojaReal(LUX_BARCOS[id] ? 'marina' : 'aviacao') ? 0 : taxaDist('bem', B.p);
  if (!pay(B.p + taxa)) return;
  G.bens.push(id);
  after(`${B.ico} <b>${B.t}</b> é teu(a)! ${taxa ? `<i>(compra à distância: +${kzShort(taxa)} — no local é ao preço de tabela)</i> ` : ''}` + fx(B.ef || {}), 'good', 'cheer');
}

/* ---------------- staff ---------------- */
function luxStaffList() {
  return LUX_STAFF_IDS.map(id => {
    const S = LUX_STAFF[id], tem = luxTem(id), ok = S.req();
    return `<div class="card">
      <b>${S.ico} ${S.t}</b> ${tem ? '<span style="color:var(--ok)">✅ contratado(a)</span>' : ''}
      <p class="dim">${S.papel}.</p>
      <p>💼 ${S.efeito} · Salário: <b>${kzShort(S.sal)}/ano</b>${S.reqTxt ? ` · <i class="dim">${S.reqTxt}</i>` : ''}</p>
      ${tem
        ? `<button class="btn btn-r" onclick="luxDespedir('${id}')">Despedir</button>`
        : `<button class="btn btn-g" onclick="luxContratar('${id}')" ${ok ? '' : 'disabled'}>${ok ? 'Contratar' : S.reqTxt}</button>`}
    </div>`;
  }).join('');
}
function luxContratar(id) {
  const S = LUX_STAFF[id]; if (!S || luxTem(id)) return;
  if (!S.req()) return toast('❌ ' + (S.reqTxt || 'Não podes contratar agora.'));
  const caucao = Math.round(S.sal / 2);
  if (!pay(caucao)) return;
  luxG().staff.push(id);
  G.acoes--;
  const msgs = {
    empregada: '🧹 A <b>empregada doméstica</b> chegou de uniforme e já começou: a casa nunca mais vai ter pó.',
    cozinheiro: '👨‍🍳 O <b>cozinheiro</b> provou-te um mufete de peixe com feijão de óleo de palma. Contratado na hora.',
    motorista: '🚗 O <b>motorista particular</b> estacionou o carro alinhado ao milímetro: "Patrão, quando quiser sair é só dizer."',
    guarda: '💂 O <b>guarda-costas</b> mediu o perímetro e fez um relatório de segurança. Anda contigo para todo o lado.'
  };
  addLog(msgs[id] + ` (caução ${kzShort(caucao)} + salário ${kzShort(S.sal)}/ano)`, 'good');
  save(); refresh();
}
function luxDespedir(id) {
  const S = LUX_STAFF[id]; if (!S || !luxTem(id)) return;
  luxG().staff = luxG().staff.filter(x => x !== id);
  addLog(`📄 Despediste ${S.art} <b>${S.t}</b> com a compensação da lei. A casa ficou mais silenciosa.`, '');
  save(); refresh();
}

/* ---------------- painéis ---------------- */
function luxStaffUI() {
  const custo = LUX_STAFF_IDS.reduce((s, id) => s + (luxTem(id) ? LUX_STAFF[id].sal : 0), 0);
  return `<div class="card"><b>👥 Staff doméstico</b>
    <p class="dim">Gente a trabalhar para ti em casa. Cada um tem o seu papel — e o seu salário, pago uma vez por ano. Se o kumbu faltar, vão-se embora e o bairro fica a saber.</p>
    ${custo ? `<p>💸 Custo anual do staff: <b>${kzShort(custo)}</b></p>` : ''}</div>
    ${luxStaffList()}`;
}
function luxMarinaUI() {
  const meus = luxBensAgua();
  const acoes = meus.length ? `<div class="card"><b>⛵ A minha frota</b>
      ${meus.map(id => `<p>${LUX_BARCOS[id].ico} ${LUX_BARCOS[id].t}</p>`).join('')}
      <button class="btn" onclick="luxPasseio()">🌊 Passeio de barco (Mussulo)</button>
      ${G.bens.includes('iate') || G.bens.includes('superiate') ? `<button class="btn btn-y" onclick="luxFesta()">🎉 Festa no ${G.bens.includes('superiate') ? 'superiate' : 'iate'} (${kzShort(2500000)})</button>` : ''}
    </div>` : '';
  const loja = Object.values(LUX_BARCOS).map(B => `
    <div class="card"><b>${B.ico} ${B.t}</b><p class="dim">${B.sub}.</p>
    <p>💰 ${kzShort(B.p)} · manutenção ${kzShort(B.manut)}/ano · fretamento rende ~${kzShort(B.renda)}/ano</p>
    ${G.bens.includes(B.id) ? '<span style="color:var(--ok)">✅ É teu</span>'
      : `<button class="btn btn-g" onclick="luxBuy('${B.id}')">Comprar</button>`}</div>`).join('');
  return acoes + loja;
}
function luxAviacaoUI() {
  const meus = luxBensAr();
  const acoes = meus.length ? `<div class="card"><b>🛩️ Voar no meu avião</b>
      ${meus.map(id => `<p>${LUX_AVIOES[id].ico} ${LUX_AVIOES[id].t}</p>`).join('')}
      <button class="btn" onclick="luxVoarNac()">🇦🇴 Voo nacional (${kzShort(1500000)})</button>
      ${G.bens.includes('gulf') ? `<button class="btn btn-y" onclick="luxVoarInt()">🌍 Voo internacional (${kzShort(8000000)})</button>` : ''}
    </div>` : '';
  const loja = Object.values(LUX_AVIOES).map(B => `
    <div class="card"><b>${B.ico} ${B.t}</b><p class="dim">${B.sub}.</p>
    <p>💰 ${kzShort(B.p)} · manutenção ${kzShort(B.manut)}/ano</p>
    ${G.bens.includes(B.id) ? '<span style="color:var(--ok)">✅ É teu</span>'
      : `<button class="btn btn-g" onclick="luxBuy('${B.id}')">Comprar</button>`}</div>`).join('');
  return acoes + loja;
}
Object.assign(PANELS, {
  staff:   { ico: '👥', t: 'Staff Doméstico', sub: 'Empregada, cozinheiro, motorista e guarda-costas', body: luxStaffUI },
  marina:  { ico: '🛥️', t: 'Marina da Ilha', sub: 'Lanchas, iates e a vida no mar', body: luxMarinaUI },
  aviacao: { ico: '🛩️', t: 'Terminal Privado', sub: 'Jatos particulares — Angola aos teus pés', body: luxAviacaoUI }
});

/* ---------------- experiências ---------------- */
function luxPasseio() {
  const meus = luxBensAgua(); if (!meus.length) return toast('🚤 Não tens barco.');
  doAct(0, () => {
    const B = LUX_BARCOS[meus[meus.length - 1]];
    const texto = pick([
      'navegaste até ao Mussulo e almoçaste peixe grelhado na areia',
      'fizeste um cruzeiro ao pôr-do-sol ao longo da Marginal',
      'levaste a família a ver os golfinhos junto ao farol',
      'fundeado na baía, viste Luanda a acender-se ao anoitecer'
    ]);
    return `${B.ico} <b>Passeio no teu ${B.t.toLowerCase()}</b>: ${texto}. ` + fx({ felicidade: 10, fama: 3 });
  }, 'cheer');
}
function luxFesta() {
  const b = G.bens.includes('superiate') ? 'superiate' : 'iate';
  const B = LUX_BARCOS[b];
  doAct(2500000, () => {
    const vip = pick(['um ministro', 'a cantora mais ouvida do país', 'o presidente de um banco', 'uma estrela da bola']);
    return `🎉 <b>Festa no ${B.t}!</b> DJ, camarão tigre grelhado e champanhe francês. Até ${vip} apareceu — as fotos correram as redes sociais. ` + fx({ felicidade: 16, fama: 10, karma: -1 });
  }, 'cheer');
}
function luxVoarNac() {
  if (!luxBensAr().length) return toast('🛩️ Não tens avião.');
  doAct(1500000, () => {
    const d = pick(['o Lubango e a Fenda da Tundavala', 'Benguela e as praias do Restinga', 'as Quedas de Kalandula, em Malanje', 'o Namibe, onde o deserto encontra o mar', 'o Huambo, para um fim de semana fresco']);
    return `🛩️ <b>Descolaste no teu jato</b> para ${d}. Sem filas, sem horários: Angola vista de cima é outra coisa. ` + fx({ felicidade: 12, fama: 4 });
  }, 'cheer');
}
function luxVoarInt() {
  if (!G.bens.includes('gulf')) return toast('✈️ Precisas do jato executivo.');
  doAct(8000000, () => {
    const d = pick(['Dubai, para uma semana de compras', 'Lisboa, entre família e bons restaurantes', 'o Rio de Janeiro, para fugir do cacimbo', 'Paris, só para jantar e voltar']);
    return `✈️ <b>Voo intercontinental no teu Gulfstream</b> para ${d}. O piloto já te trata pelo nome. ` + fx({ felicidade: 18, fama: 8 });
  }, 'cheer');
}

/* ---------------- tick anual ---------------- */
function luxTick() {
  const g = luxG();
  /* salários do staff */
  g.staff.slice().forEach(id => {
    const S = LUX_STAFF[id]; if (!S) return;
    if (G.dinheiro >= S.sal) {
      G.dinheiro -= S.sal;
      const extra = pick({
        empregada: ['a casa está impecável', 'passou a roupa toda a ferro', 'deixou o frigorífico arrumado'],
        cozinheiro: ['o funge de bombó saiu perfeito', 'fez muamba de galinha ao domingo', 'a feijoada de sábado juntou a família'],
        motorista: ['levou-te a todo o lado sem reclamar', 'lavou o carro duas vezes por semana', 'esperou-te horas à porta sem bufar'],
        guarda: ['nunca tirou os olhos de ti', 'dissuadiu dois espertos no trânsito', 'montou perímetro na festa de família']
      }[id]);
      addLog(`${S.ico} Pagaste o salário d${S.art} <b>${S.t}</b> (${kzShort(S.sal)}/ano) — ${extra}.`);
    } else {
      g.staff = g.staff.filter(x => x !== id);
      addLog(`📉 Não tinhas ${kzShort(S.sal)} para o salário d${S.art} <b>${S.t}</b> — foi-se embora e contou no bairro. ` + fx({ felicidade: -6, fama: -2 }), 'bad');
    }
  });
  /* benefícios silenciosos do staff */
  if (typeof v9G === 'function') {
    if (luxTem('empregada')) { const v9 = v9G(); v9.hig = Math.max(v9.hig === undefined ? 80 : v9.hig, 70); }
    if (luxTem('motorista') && v9G().carro) { const v9 = v9G(); v9.carro.comb = Math.max(v9.carro.comb === undefined ? 55 : v9.carro.comb, 40); }
  }
  if (luxTem('cozinheiro')) {
    if (G.vr) G.vr.fome = Math.min(100, (G.vr.fome === undefined ? 70 : G.vr.fome) + 40);
    fx({ saude: 1 });
  }
  /* fretamento dos barcos */
  luxBensAgua().forEach(id => {
    const B = LUX_BARCOS[id];
    const v = Math.round(B.renda * R(70, 130) / 100);
    G.dinheiro += v;
    addLog(`${B.ico} O teu ${B.t.toLowerCase()} fez fretamentos para festas e passeios: rendeu ${kzShort(v)} este ano.`, 'good');
  });
}

/* ---------------- integrações ---------------- */
(function () {
  /* o staff entra no custo de vida anual (detalhamento) */
  const _cv = custoVida;
  custoVida = function () {
    const r = _cv.apply(this, arguments);
    if (G && G.lux && G.lux.staff && G.lux.staff.length) {
      const s = G.lux.staff.reduce((acc, id) => acc + (LUX_STAFF[id] ? LUX_STAFF[id].sal : 0), 0);
      if (s > 0) { r.c += s; (r.det = r.det || []).push('salários do staff'); }
    }
    return r;
  };
  /* manutenção dos bens de luxo soma-se à dos outros bens */
  const _cv2 = custoVida;
  custoVida = function () {
    const r = _cv2.apply(this, arguments);
    if (G && G.bens) {
      const m = G.bens.reduce((acc, id) => acc + ((LUX_BARCOS[id] || LUX_AVIOES[id] || {}).manut || 0), 0);
      if (m > 0) { r.c += m; (r.det = r.det || []).push('manutenção de luxo'); }
    }
    return r;
  };
})();

/* ================= REGISTO DOS BENS DE LUXO =================
   O jogo base (logic.js) itera G.bens com bemT() e assume que o id
   existe em BENS — por isso os barcos e aviões são registados aqui. */
(function () {
  const reg = (B, cat) => BENS.push(Object.assign({ cat }, B));
  Object.values(LUX_BARCOS).forEach(B => reg(B, 'Água'));
  Object.values(LUX_AVIOES).forEach(B => reg(B, 'Ar'));
})();

/* gancho anual */
(function () {
  const _au = ageUpLogic;
  ageUpLogic = function () {
    const naRuaComGuarda = G && G.vivo && G.casa && G.casa.tipo === 'rua' && luxTem('guarda');
    const dAntes = naRuaComGuarda ? G.dinheiro : null;
    const r = _au.apply(this, arguments);
    if (r !== 'dead' && G && G.vivo) {
      /* se o roubo de rua aconteceu (dinheiro caiu ~30%), o guarda recupera quase tudo */
      if (naRuaComGuarda && dAntes !== null && G.dinheiro < dAntes * 0.72) {
        const devolvido = Math.round((dAntes - G.dinheiro) * 0.8);
        G.dinheiro += devolvido;
        addLog(`💂 O teu <b>guarda-costas</b> apanhou o ladrão a meio do golpe e recuperou ${kzShort(devolvido)}. Sem ele tinhas perdido tudo.`, 'good');
      }
      try { luxTick(); } catch (e) { console.error(e); }
    }
    return r;
  };
})();
