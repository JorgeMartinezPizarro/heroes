'use strict';
/* Arranque */
window.addEventListener('DOMContentLoaded', () => {
  Net.init();
  R.init();
  UI.init();
  // partida en línea: ?partida=ID&asiento=CÓDIGO (enlace personal) o ?partida=ID (con el jugador que recuerda este navegador)
  const q = new URLSearchParams(location.search);
  if (q.get('partida')) {
    Net.ready.then(() => q.get('asiento') ? Online.join(q.get('partida'), q.get('asiento')) : Online.open(q.get('partida'))).catch(e => {
      try { history.replaceState(null, '', location.pathname); } catch (er) { /* file:// */ }
      UI.msg('Partida en línea', `No se pudo entrar en la partida: ${U.esc(e.message)}`);
    });
  }
  // en línea: al ocultar o cerrar la pestaña se sube lo pendiente del turno.
  // (una partida local se autoguarda solo al pulsar «Fin de turno»: ver UI.endTurn)
  const quiet = () => G && !UI.inMenu && !Game.aiTurn && !Game.busy && !UI.combatOpen();
  const flush = () => { if (quiet() && Online.id) Online.push(true); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else Online.seen(); });
  // sala de una partida por empezar: sus ajustes, aunque falte medio segundo para guardarlos solos
  window.addEventListener('pagehide', () => { flush(); Online.pageHide(); if (Room.id) Room.flush(true); });
  window.addEventListener('pageshow', e => { if (e.persisted) Online.pageShow(); });
});
