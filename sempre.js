/* =========================================================
   PAUSA DE JOGO QUANDO A ABA SAI DE PRIMEIRO PLANO
   Em segundo plano não simulamos o mundo, necessidades, progresso nem
   presença online. Ao regressar, deslocamos os prazos de jogo para que
   timers de trabalho, fila, prisão e cooldowns não contem o tempo ausente.
   ========================================================= */
const GAME_PAUSE = { hiddenAt: document.hidden ? Date.now() : 0 };

function gamePauseShift(obj, key, elapsed) {
  if (!obj || typeof obj[key] !== 'number' || !Number.isFinite(obj[key]) || obj[key] <= 0) return;
  obj[key] += elapsed;
}

function gameShiftDeadlines(elapsed) {
  if (!elapsed || elapsed < 0) return;
  try {
    if (typeof G !== 'undefined' && G) {
      const vr = G.vr;
      if (vr) ['cadAte', 'wlT', 'sestaT', 'dormT', 'crT'].forEach(k => gamePauseShift(vr, k, elapsed));
      const v3 = G.v3;
      if (v3) {
        gamePauseShift(v3, 'buff', elapsed);
        if (v3.act) gamePauseShift(v3.act, 't0', elapsed);
      }
      const v6 = G.v6;
      if (v6) {
        (v6.proc || []).forEach(p => gamePauseShift(p, 'pronto', elapsed));
        Object.values(v6.fila || {}).forEach(q => ['chama', 'ate'].forEach(k => gamePauseShift(q, k, elapsed)));
      }
      const v2 = G.v2;
      if (v2 && v2.cd) Object.keys(v2.cd).forEach(k => gamePauseShift(v2.cd, k, elapsed));
    }
    if (typeof V6 !== 'undefined' && V6) {
      gamePauseShift(V6, 'nextRT', elapsed);
      gamePauseShift(V6, 't0', elapsed);
      if (V6.jogo) gamePauseShift(V6.jogo, 't0', elapsed);
    }
    if (typeof A9 !== 'undefined' && A9) A9.lastIn = 0;
  } catch (e) { console.warn('Não foi possível congelar todos os prazos do jogo', e); }
}

function gamePauseInput() {
  try {
    if (typeof keys !== 'undefined' && keys) Object.keys(keys).forEach(k => { keys[k] = false; });
    if (typeof joy !== 'undefined' && joy) { joy.active = false; joy.x = 0; joy.y = 0; }
    if (typeof autoGo !== 'undefined') autoGo = null;
    if (typeof MP !== 'undefined' && MP) {
      MP.gen = (MP.gen || 0) + 1; // invalida timers antigos de presença
      MP.last = null;
      MP.lastT = 0;
    }
  } catch (e) { }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    GAME_PAUSE.hiddenAt = Date.now();
    gamePauseInput();
    try { if (typeof SND !== 'undefined' && SND.pauseForHidden) SND.pauseForHidden(); } catch (e) { }
    return;
  }
  if (GAME_PAUSE.hiddenAt) gameShiftDeadlines(Date.now() - GAME_PAUSE.hiddenAt);
  GAME_PAUSE.hiddenAt = 0;
  try { if (typeof SND !== 'undefined' && SND.resumeAfterHidden) SND.resumeAfterHidden(); } catch (e) { }
  window.dispatchEvent(new Event('gameforeground'));
});
