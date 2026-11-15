'use strict';
/* Arranque */
window.addEventListener('DOMContentLoaded', () => {
  R.init();
  UI.init();
  window.addEventListener('beforeunload', () => {
    if (G && !G.over && !UI.inMenu && !Game.aiTurn && !Game.busy) UI.save('auto', true);
  });
});
