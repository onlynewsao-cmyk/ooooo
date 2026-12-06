/*
 * O chat de voz e as notas de voz estão desactivados.
 * Não pedir permissões de microfone nem enviar/receber áudio de jogadores.
 * A gravação da câmara virtual do jogo é vídeo silencioso e usa outro módulo.
 */
function vzDisabled() {
  if (typeof toast === 'function') toast('A voz está desactivada. Usa o chat de texto.');
  return false;
}
function vzStart() { return vzDisabled(); }
function vzSend() { return vzDisabled(); }
function vzPlay() { return vzDisabled(); }
