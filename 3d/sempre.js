/* =========================================================
   SEMPRE — "O JOGO NÃO PARA" (100% online)
   · A vida continua a ser processada mesmo com a página
     fechada: ao voltar, o jogo calcula o que aconteceu
     enquanto estavas fora (salário, negócios, rendas,
     custos de vida, staff, juros, anos que passaram)
     ancorado no RELÓGIO DO SERVIDOR (anti-batota).
   · Com a aba em segundo plano, o mundo continua a viver
     (o mundo 3D já tem tick próprio; aqui garantimos as
     necessidades e a gravação).
   · O carimbo `G.ultimoAcesso` viaja em cada gravação —
     é ele que diz há quanto tempo a vida ficou suspensa.
   ========================================================= */

const SEMPRE = { last: null };   // último resumo offline (para testes e painel)

/* relógio ancorado no servidor: Acc.init() guarda globalThis.SRV0 = {t, l} */
function srvNow() {
  try {
    const S = globalThis.SRV0;
    if (S && isFinite(S.t)) return S.t + (Date.now() - S.l) / 1000;
  } catch (e) { }
  return Date.now() / 1000;
}
/* o cliente de contas chama isto quando /api/ping responde */
function sempreAnchor(agora) {
  if (!isFinite(agora)) return;
  globalThis.SRV0 = { t: Number(agora), l: Date.now() };
}

/* carimbo fresco em cada gravação (a save envia o próprio G) */
setInterval(() => { try { if (G && G.vivo) G.ultimoAcesso = srvNow(); } catch (e) { } }, 10000);
document.addEventListener('visibilitychange', () => { try { if (document.hidden && G && G.vivo) G.ultimoAcesso = srvNow(); } catch (e) { } });
addEventListener('pagehide', () => { try { if (G && G.vivo) G.ultimoAcesso = srvNow(); } catch (e) { } });

/* ---------- contas anuais da vida (só leitura das regras do jogo) ---------- */
function sempreRendimentosAnuais() {
  let r = 0; const det = [];
  if (G.emprego && typeof salario === 'function') { const v = salario(G.emprego); r += v; det.push(['💼 Salário de ' + job(G.emprego.id).t, v]); }
  if (G.reformado && G.pensao) { r += G.pensao; det.push(['🧓 Pensão', G.pensao]); }
  (G.imoveis || []).forEach(im => { if (im.inq) { const v = Math.round(casaT(im.id).renda * .9 * cid().custo); r += v; det.push(['🏘️ Renda de inquilino', v]); } });
  (G.bens || []).forEach(b => { const B = bemT(b); if (B && B.renda) { r += B.renda; det.push([B.ico + ' ' + B.t, B.renda]); } });
  if (G.poupanca > 0) { const j = Math.round(G.poupanca * .05); r += j; det.push(['🏦 Juros da poupança', j]); }
  return { r, det };
}
function sempreCustosAnuais() {
  const cv = custoVida(); const det = [['🧾 Custo de vida' + (cv.det && cv.det.length ? ' (' + cv.det.join(', ') + ')' : ''), -cv.c]];
  let c = cv.c;
  if (G.emprestimo) { const v = Math.min(G.emprestimo.prest, G.emprestimo.divida); c += v; det.push(['🏦 Prestação do empréstimo', -v]); }
  return { c, det };
}

/* ---------- o resumo do tempo ausente ---------- */
function sempreOffline() {
  if (!G || !G.vivo) return;
  const agora = srvNow();
  if (!G.ultimoAcesso) { G.ultimoAcesso = agora; return; }        // saves antigas: começa a contar daqui
  const elapsed = Math.max(0, agora - G.ultimoAcesso);
  G.ultimoAcesso = agora;
  if (elapsed < 12 * 3600) return;                                // menos de 12 h: nada a reportar

  const dias = Math.min(30, elapsed / 86400);
  const anosEco = dias / 4;                                       // 4 dias reais ≈ 1 ano de contas
  const R = sempreRendimentosAnuais(), C = sempreCustosAnuais();
  const liquido = Math.round((R.r - C.c) * anosEco);
  const antes = G.dinheiro;
  G.dinheiro = Math.max(0, G.dinheiro + liquido);
  let ficouSemNada = false;
  if (liquido < 0 && G.dinheiro === 0 && G.poupanca > 0) {        // a poupança cobre o que faltar
    const falta = Math.min(G.poupanca, -liquido - antes > 0 ? -liquido - antes : 0);
    if (falta > 0) { G.poupanca -= falta; }
    ficouSemNada = G.poupanca <= 0;
  }

  /* anos que passam (1 por semana real, máx 3) — sem morte nem eventos: a vida espera por ti */
  let anos = 0;
  if (dias >= 7) {
    anos = Math.min(3, Math.floor(dias / 7));
    for (let i = 0; i < anos; i++) { G.idade++; G.ano++; }
    if (G.preso > 0) { G.preso = Math.max(0, G.preso - anos); if (G.preso === 0) addLog('🔓 Cumpriste a pena enquanto estavas fora — estás livre!', 'good'); }
    if (G.grav) { G.grav = null; }                                // a gravidez resolve-se no próximo ano jogado
  }

  /* necessidades: dormiste e comeste como toda a gente */
  if (G.vr) { G.vr.fome = 80; G.vr.energia = 90; }
  if (typeof v9G === 'function') { const v9 = v9G(); if (v9.hig !== undefined) v9.hig = Math.max(v9.hig, 70); if (v9.stress !== undefined) v9.stress = Math.max(0, v9.stress - 15); }
  if (G.stats) { G.stats.saude = Math.max(G.stats.saude, 20); }

  const linhas = [
    `⏳ Estiveste fora <b>${dias >= 1 ? Math.round(dias) + ' dia(s)' : Math.round(elapsed / 3600) + ' h'}</b> — a vida não parou.`,
    anos ? `📅 Passou${anos > 1 ? 'ram' : ''} <b>${anos} ano(s)</b>: tens agora <b>${G.idade} anos</b>.` : '',
    R.r ? `📈 Rendimentos: <b>+${kzShort(Math.round(R.r * anosEco))}</b>` : '',
    `📉 Custos: <b>−${kzShort(Math.round(C.c * anosEco))}</b>`,
    `<b>${liquido >= 0 ? '✅ Saldo: +' : '⚠️ Saldo: −'}${kzShort(Math.abs(liquido))}</b>${ficouSemNada ? ' <i>(ficaste sem dinheiro — a poupança acabou)</i>' : ''}`
  ].filter(Boolean);

  SEMPRE.last = { elapsed, dias, anos, liquido, rendimentos: R.r * anosEco, custos: C.c * anosEco };
  linhas.forEach(l => addLog(l.replace(/<[^>]+>/g, ''), liquido >= 0 ? 'good' : 'bad'));

  try {
    openModal(`<div class="mico">🌍</div><h3 style="margin:0 0 6px">Enquanto estavas fora…</h3>
      <div style="text-align:left;line-height:1.7;font-size:14px">${linhas.map(l => `<p style="margin:3px 0">${l}</p>`).join('')}</div>
      <div class="choices"><button class="btn btn-yel" onclick="closeModal()">Continuar a viver</button></div>`);
  } catch (e) { }
  try { save(); } catch (e) { }
}

/* corre quando o jogador carrega em "Continuar vida" */
(function () {
  const _cg = continueGame;
  continueGame = function () {
    try { if (G && G.vivo) sempreOffline(); } catch (e) { console.error(e); }
    return _cg.apply(this, arguments);
  };
})();

/* se a sessão entra direto no mundo (sem título), aplica na mesma */
(function () {
  if (typeof enterWorld === 'function') {
    const _ew = enterWorld;
    enterWorld = function (nova) {
      try { if (!nova && G && G.vivo && !SEMPRE.last) sempreOffline(); } catch (e) { console.error(e); }
      return _ew.apply(this, arguments);
    };
  }
})();
