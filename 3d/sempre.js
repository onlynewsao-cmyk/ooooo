/* =========================================================
   SEMPRE — O JOGO NÃO PARA ENQUANTO A ABA ESTIVER ABERTA
   Os browsers estrangulam os temporizadores de abas escondidas
   (passado uns minutos passam a 1/minuto) e o rAF morre — o
   mundo, as necessidades e a presença online congelavam, e o
   jogador desaparecia da cidade para os outros (timeout 25 s).
   Aqui um Web Worker (imune a esse estrangulamento) bate
   1×/segundo e, só com a aba escondida, mantém tudo vivo:
     · mundo 3D + NPCs (updateWorld)
     · fome/energia/dia de jogo (v6Tick)
     · presença online e chat (mpTick, com guarda de geração)
   Browser fechado ou ecrã desligado ⇒ o jogo para. Como deve ser:
   é um jogo online — a vida acontece enquanto estás ligado.
   ========================================================= */

function sempreBeat() {
  if (!document.hidden) return;              // aba visível: o rAF manda
  const agora = Date.now();
  /* mundo 3D e NPCs (o world.js também tenta; quem chegar primeiro carimba) */
  try {
    if (agora - (globalThis.__bgWorld || 0) > 1500) {
      if ((typeof mode !== 'undefined') && (mode === 'title' || mode === 'select') && typeof updateShowroom === 'function') updateShowroom(1);
      else if (typeof worldScene !== 'undefined' && worldScene && typeof updateWorld === 'function') updateWorld(1);
      globalThis.__bgWorld = agora;
    }
  } catch (e) { }
  /* necessidades (fome, energia, higiene, dia de jogo…) */
  try {
    if (typeof v6Tick === 'function' && agora - (globalThis.__v6last || 0) > 3000) v6Tick();
  } catch (e) { }
  /* presença online + chat: o servidor expira quem cala 25 s */
  try {
    if (typeof MP !== 'undefined' && MP && typeof mpTick === 'function' && agora - (MP.lastRun || 0) > 10000) {
      MP.gen = (MP.gen || 0) + 1;            // órfã a cadeia antiga de timers — só esta continua
      mpTick();
    }
  } catch (e) { }
}

/* regista quando a necessidade correu por via normal (para não duplicar) */
if (typeof v6Tick === 'function') {
  const _v6 = v6Tick;
  v6Tick = function () { globalThis.__v6last = Date.now(); return _v6.apply(this, arguments); };
}

/* o coração: Web Worker se possível (imune ao estrangulamento); senão, intervalo */
(function () {
  let ok = false;
  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
      const w = new Worker(URL.createObjectURL(new Blob(['setInterval(function(){postMessage(1)},1000);'], { type: 'text/javascript' })));
      w.onmessage = sempreBeat;
      ok = true;
    }
  } catch (e) { }
  if (!ok) setInterval(sempreBeat, 1000);    // fallback para browsers antigos
})();
