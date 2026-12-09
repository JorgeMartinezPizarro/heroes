'use strict';
/* Pantallas del menú (amplían UI, ver ui.js):
   - Menú principal, al estilo clásico: Continuar, Nueva partida, Cargar partida, Opciones, Cómo se juega, Salir.
   - Preparar una partida: su sala (ver room.js), que existe y se guarda desde que se pulsa «Nueva partida».
     Quien la crea elige jugadores y mapa; cada invitado ve la misma pantalla, sin poder cambiarla, y espera.
   - Cargar partida: las partidas en línea (también las que aún no han empezado) y las guardadas.
   Todas a pantalla completa y aprovechando el ancho: pensadas para jugar en una pantalla grande. */
Object.assign(UI, {
  menuScreen: null,
  enterMenu(screen) {
    this.inMenu = true;
    this.menuScreen = screen;
    this.hideTip();
    this.el.app.classList.add('hidden');
    this.el.menu.classList.remove('hidden');
    this.el.menu.dataset.screen = screen;
  },
  castlesBanner(scale) { return `<div class="menuBanner">${D.FACTIONS.map((f, i) => Art.img(Art.castle(i, -1), scale || 2)).join('')}</div>`; },
  /* Fondo: el terreno de un mapa cualquiera, apagado (se genera una vez por sesión) */
  titleBg() {
    const cv = document.getElementById('mBg');
    if (!cv) return;
    try {
      if (!this.bgMap) this.bgMap = MapGen.generate({ players: [{ type: 'ai', fac: 0 }, { type: 'ai', fac: 3 }], size: 64, difficulty: 1, seed: 1 + Math.floor(Math.random() * 1e9), gen: MapGen.defaults() });
      MapGen.preview(this.bgMap, cv, 4);
    } catch (e) { /* sin fondo */ }
  },
  netLine() {
    return !Net.server ? 'Sin servidor: las partidas se guardan en este navegador. Para jugar en línea con amigos, abre el juego desde su servidor.'
      : Net.locked ? 'Este servidor pide una clave para guardar y crear partidas en línea. <button class="mini" data-key>Introducir la clave</button>'
        : 'Conectado al servidor: las partidas se guardan en él y puedes jugar en línea con amigos.';
  },
  fillNet(el) {
    if (!el) return;
    el.innerHTML = this.netLine();
    const k = el.querySelector('[data-key]');
    if (k) k.onclick = async () => { if (await Net.askKey()) this.fillNet(el); };
  },

  /* ---------- Menú principal ---------- */
  showMenu() {
    // al salir al menú, en línea, se sube lo pendiente y se desconecta. Una partida local no se autoguarda
    // aquí (solo al pulsar «Fin de turno»), pero sigue en memoria: «Volver a la partida»
    if (Online.id) Online.leave();
    if (Room.id) Room.leave();
    this.enterMenu('title');
    const canResume = G && !G.over && (!G.online || Online.lastJoin);
    this.el.menu.innerHTML = `<canvas id="mBg" class="titleBg"></canvas><div class="titleBox">
      ${this.castlesBanner(2)}<h1>Reinos y Héroes</h1><div class="sub">Estrategia fantástica por turnos</div>
      <nav class="titleMenu" id="mNav">
        ${canResume ? `<button class="tBtn gold" id="mResume">Volver a la partida</button>` : ''}
        <button class="tBtn gold hidden" id="mContinue"></button>
        <button class="tBtn" id="mNew">Nueva partida</button>
        <button class="tBtn" id="mLoad">Cargar partida <span class="tBadge hidden" id="mLoadBadge"></span></button>
        <button class="tBtn" id="mOptions">Opciones</button>
        <button class="tBtn" id="mHelp">Cómo se juega</button>
        <button class="tBtn" id="mExit">Salir</button>
      </nav>
      <div class="titleFoot muted small" id="mNet"></div>
    </div>`;
    this.titleBg();
    const $ = id => document.getElementById(id);
    if (canResume) $('mResume').onclick = () => { if (G.online) return Online.rejoin(); this.showGame(); this.refresh(); };
    $('mNew').onclick = async e => {
      const b = e.currentTarget;
      b.disabled = true;
      try { await Room.create(); } catch (er) { b.disabled = false; this.msg('Nueva partida', `No se pudo crear la partida en el servidor: ${U.esc(er.message)}`); }
    };
    $('mLoad').onclick = () => this.showLoad();
    $('mOptions').onclick = () => this.optionsDialog();
    $('mHelp').onclick = () => this.helpDialog();
    $('mExit').onclick = () => this.exitGame();
    this.navKeys($('mNav'));
    if (Net.ready) Net.ready.then(() => this.menuNet());
  },
  /* Flechas arriba y abajo para moverse por el menú, Intro para elegir */
  navKeys(nav) {
    const items = () => [...nav.querySelectorAll('.tBtn')].filter(b => !b.classList.contains('hidden') && !b.disabled);
    nav.onkeydown = e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const l = items(), i = l.indexOf(document.activeElement);
      l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus();
      e.preventDefault();
    };
    setTimeout(() => { const l = items(); if (l[0] && !this.modalOpen()) l[0].focus({ preventScroll: true }); }, 0);
  },
  /* Lo que depende del servidor: su estado, «Continuar» y el aviso de «Cargar partida» */
  async menuNet() {
    const $ = id => document.getElementById(id);
    if (!this.inMenu || this.menuScreen !== 'title' || !$('mNet')) return;
    this.fillNet($('mNet'));
    // «Continuar»: lo más reciente, guardado o en línea (también una partida aún por empezar)
    const { saves } = await Saves.list();
    const b = $('mContinue');
    if (!b || this.menuScreen !== 'title') return;
    const s = saves[0], on = Net.server ? Online.list().find(e => e.name || e.host) : null;
    if (s || on) {
      b.classList.remove('hidden');
      if (on && (!s || (on.when || 0) > (s.when || 0))) {
        b.innerHTML = `Continuar<small>${on.room ? 'Por empezar' : 'En línea'} · ${U.esc(on.title || on.id)}${on.name ? ' · como ' + U.esc(on.name) : ''}</small>`;
        b.onclick = () => Online.join(on.id, on.token).catch(e => this.msg('Partida en línea', `No se pudo entrar: ${U.esc(e.message)}`));
      } else {
        b.innerHTML = `Continuar<small>${U.esc(s.name)}${s.info && s.info.date ? ' · ' + U.esc(s.info.date) : ''}</small>`;
        b.onclick = async () => { try { this.loadState(await Saves.get(s)); } catch (e) { this.msg('Error', 'No se pudo cargar: ' + U.esc(e.message)); } };
      }
      if (!$('mResume') && document.activeElement === $('mNew')) b.focus({ preventScroll: true });
    }
    // aviso en «Cargar partida»: dónde te toca, o cuántas esperan
    if (!Net.server) return;
    const list = Online.list();
    let turn = 0, invites = 0, rooms = 0;
    await Promise.all(list.map(e => Net.req('GET', `api/games/${encodeURIComponent(e.id)}/info?t=${encodeURIComponent(e.token)}`).then(({ meta }) => {
      const me = meta.seats.find(x => x.idx === meta.seat);
      if (me && me.name === null && !me.host) invites++;
      else if (meta.lobby) rooms++;
      else if (!meta.over && meta.actor === meta.seat) turn++;
    }).catch(() => {})));
    const badge = $('mLoadBadge');
    if (!badge || this.menuScreen !== 'title') return;
    badge.textContent = turn ? `¡Te toca en ${turn}!` : invites ? `${invites} ${invites === 1 ? 'invitación' : 'invitaciones'}` : rooms ? `${rooms} por empezar` : '';
    badge.classList.toggle('hidden', !turn && !invites && !rooms);
    badge.classList.toggle('hot', !!turn);
  },

  /* ---------- Cargar partida ---------- */
  showLoad() {
    if (Room.id) Room.leave();
    this.enterMenu('load');
    this.el.menu.innerHTML = `<div class="menuBox loadBox">
      <header class="setupHead"><button class="mini" id="mBack">◀ Menú</button><h1>Cargar partida</h1><span></span></header>
      <div class="loadGrid">
        <section class="mCard"><h3>En línea</h3><div class="muted small">Las partidas con amigos, también las que aún no han empezado, y tus invitaciones. Se guardan solas en el servidor.</div><div id="mOnline" class="onlineBox"></div></section>
        <section class="mCard" id="mSavesBox"><h3>Guardadas</h3>${Saves.listHtml()}</section>
      </div>
    </div>`;
    const $ = id => document.getElementById(id);
    $('mBack').onclick = () => this.showMenu();
    Online.menuList($('mOnline'));
    Saves.mount($('mSavesBox'), false, null);
  },

  /* ---------- Opciones, ayuda y salir ---------- */
  fullscreen(on) {
    try {
      if (on && !document.fullscreenElement) return document.documentElement.requestFullscreen();
      if (!on && document.fullscreenElement) return document.exitFullscreen();
    } catch (e) { /* sin pantalla completa */ }
    return Promise.resolve();
  },
  optionsDialog() {
    const p = this.prefs;
    const m = this.modal(`<h2>Opciones</h2><div class="msgBody optBody">
      <div class="pRow"><label for="oName">Tu nombre</label><input id="oName" maxlength="16" autocomplete="off" spellcheck="false" value="${U.esc(p.myName || '')}" placeholder="como te verán los demás"></div>
      <label><input type="checkbox" id="oFull" ${document.fullscreenElement ? 'checked' : ''}> Pantalla completa</label>
      <label><input type="checkbox" id="mFast" ${p.cbFast ? 'checked' : ''}> Animaciones de combate rápidas</label>
      <label><input type="checkbox" id="mAnim" ${p.anim !== false ? 'checked' : ''}> Animaciones del mapa</label>
      <label><input type="checkbox" id="mConfirm" ${p.cbConfirm ? 'checked' : ''}> Confirmar ataques en combate con un segundo clic</label>
      <div class="muted small" id="oNet"></div>
      </div><div class="btnRow"><button class="primary" data-i="ok">Hecho</button></div>`, { cls: 'small' });
    const q = s => m.box.querySelector(s);
    this.fillNet(q('#oNet'));
    q('#oName').onchange = e => { e.target.value = U.cleanName(e.target.value); p.myName = e.target.value; this.savePrefs(); };
    q('#oFull').onchange = e => this.fullscreen(e.target.checked);
    q('#mFast').onchange = e => { p.cbFast = e.target.checked; this.savePrefs(); };
    q('#mAnim').onchange = e => { p.anim = e.target.checked; Art.setAnim(p.anim); this.savePrefs(); };
    q('#mConfirm').onchange = e => { p.cbConfirm = e.target.checked; this.savePrefs(); };
    q('[data-i=ok]').onclick = () => { q('#oName').onchange({ target: q('#oName') }); m.close(); };
  },
  helpDialog() {
    const m = this.modal(`<h2>Cómo se juega</h2><div class="msgBody howto">${this.howtoHtml()}</div>
      <div class="btnRow"><button class="primary" data-i="ok">Entendido</button></div>`, { cls: 'wide' });
    m.box.querySelector('[data-i=ok]').onclick = () => m.close();
  },
  /* Salir: un navegador solo deja cerrar las pestañas que abrió un script; si no, una despedida */
  async exitGame() {
    await this.fullscreen(false);
    window.close();
    setTimeout(() => {
      this.enterMenu('bye');
      this.el.menu.innerHTML = `<canvas id="mBg" class="titleBg"></canvas><div class="titleBox bye">${this.castlesBanner(2)}<h1>¡Hasta pronto!</h1>
        <div class="sub">Tus partidas quedan guardadas${Net.server ? ' en el servidor' : ' en este navegador'}. Ya puedes cerrar esta pestaña.</div>
        <nav class="titleMenu" id="mNav"><button class="tBtn" id="mAgain">Volver al menú</button></nav></div>`;
      this.titleBg();
      document.getElementById('mAgain').onclick = () => this.showMenu();
      this.navKeys(document.getElementById('mNav'));
    }, 150);
  },
  howtoHtml() {
    return `
      <ul>
      <li><b>Héroes:</b> clic en un destino para ver la ruta (verde = hoy, rojo = días siguientes) y otro clic (o Espacio) para ir; clic derecho o Esc la borra. El cursor y la información emergente te dicen qué pasará: mover, atacar, recoger, entrar...</li>
      <li><b>Reunir héroes:</b> clic sobre otro de tus héroes para ir a su encuentro e intercambiar tropas y artefactos. Para seleccionarlo, doble clic sobre él, clic en la lista de héroes o la tecla N.</li>
      <li><b>Castillos:</b> clic en el edificio para llevar allí al héroe (entra al llegar) o, si no hay héroe seleccionado, para abrirlo; doble clic lo abre directamente, igual que la lista de castillos o la tecla C.</li>
      <li><b>Castillos:</b> construye un edificio al día, recluta criaturas de seis niveles, contrata héroes en la taberna y aprende hechizos en el gremio de magos. Las flechas ◀ ▶ de la ficha (o las teclas ← →) pasan al castillo o héroe siguiente.</li>
      <li><b>Guarnición:</b> en la ficha del castillo, clic en el retrato del héroe de visita y luego en el hueco de la guarnición para subirlo: defiende el castillo tras las murallas, las tropas de la guarnición se unen a su ejército y la puerta queda libre para otro héroe o para contratar uno. Para sacarlo, lo mismo al revés.</li>
      <li><b>Mapas:</b> en «Nueva partida» eliges un mapa aleatorio (con sus opciones) o uno de los cinco mapas diseñados: El Vado de los Reyes (un duelo), La Corona de Escarcha, Las Arenas de Kesh, El Archipiélago de la Bruma y La Grieta del Abismo. Cada uno tiene su historia, que se cuenta al empezar, carteles que se leen al visitarlos, guardianes con nombre que guardan un botín y sucesos que cambian la partida a mitad: se anuncian a todos el día que ocurren. Su trazado es siempre el mismo; lo que hay en cada sitio cambia de una partida a otra. Si dejas la facción en «Aleatoria», te toca la de la historia.</li>
      <li><b>Mapa:</b> recoge recursos, conquista minas (producen cada día), busca artefactos, cofres, hogueras, carros, molinos, criptas y lugares que mejoran a tus héroes. Los monstruos vigilan las casillas de alrededor: para coger un tesoro vigilado hay que vencer antes a su guardián.</li>
      <li><b>Generador de mapas:</b> elige tamaño (hasta 128×128), agua, bosques, tesoros, monstruos y castillos neutrales; la vista previa muestra la forma del terreno del mapa que se jugará (los castillos, las minas y los monstruos se descubren jugando). «Otro mapa» cambia la semilla.</li>
      <li><b>Atributos:</b> ${Art.statImg('att', 1)} Fuerza suma ataque a tus criaturas, ${Art.statImg('def', 1)} Defensa suma defensa, ${Art.statImg('int', 1)} Inteligencia da maná y ${Art.statImg('pow', 1)} Potencia hace más fuertes tus hechizos.</li>
      <li><b>Habilidades:</b> cada héroe aprende hasta 4, con tres niveles (básico, avanzado y experto), y empieza con una propia de su clase. Al subir de nivel eliges un atributo (de dos) y una habilidad (de dos): una nueva si te queda hueco o un nivel más de una que ya tienes. Las hay de mapa (Logística, Exploración, Finanzas, Aprendizaje), de combate (Ataque, Tiro con arco, Armadura, Primeros auxilios, Balística) y de magia (Hechicería, Misticismo, Resistencia). Pasa el ratón sobre una para ver qué hace en cada nivel.</li>
      <li><b>Recursos:</b> oro, madera y mineral, y cuatro raros: azufre, gemas, cristal y mercurio. Cada facción necesita sobre todo el suyo para sus edificios avanzados y su criatura de nivel 6 (Alba y Clanes, cristal; Bosque, gemas; Torre y Necrópolis, mercurio; Abismo, azufre); el gremio de magos pide un poco de todos. Cerca de tu castillo hay una mina del tuyo, vigilada; lo que te falte lo compras en el mercado.</li>
      <li><b>Asedios:</b> el Fuerte levanta una muralla con puerta, la Ciudadela añade una torre central y el Castillo dos torres más en los extremos de la muralla. Ante la muralla puedes construir el foso de tu facción: foso de agua (Alba: detiene y resta 3 de defensa), zarzal (Bosque: detiene y quita un 10% de la vida), runas explosivas (Torre: no detienen, pero cada una estalla una vez y quita un 25%), ciénaga maldita (Necrópolis: detiene y resta 3 de ataque y 3 de defensa), foso de lava (Abismo: detiene y quita un 15%) o estacas (Clanes: no detienen, quitan un 12% al cruzarlas y 2 de defensa a quien se queda entre ellas). Al mover verás qué le hará a tu tropa. Las tropas que vuelan pasan por encima; las demás necesitan una brecha. Los defensores salen por su puerta y los disparos contra quien está tras la muralla en pie hacen la mitad de daño. El héroe atacante trae una catapulta que dispara al empezar cada ronda: sin Balística apunta al azar y falla a menudo; con ella eliges el blanco haciendo clic en la muralla, la puerta o una torre (avanzado: dos disparos; experto: nunca falla). Cada tramo aguanta dos impactos.</li>
      <li><b>Combate:</b> cada tropa actúa según su velocidad. Mueve, ataca (elige el lado del ataque con la posición del ratón), dispara, espera o defiéndete. Tu héroe puede lanzar un hechizo por ronda.</li>
      <li><b>Información en combate:</b> pasa el ratón sobre una tropa para ver su vida, velocidad y atributos; clic derecho la deja fija. Al apuntar a un enemigo verás el daño estimado; con la confirmación activada, el primer clic marca el objetivo y el segundo ataca.</li>
      <li><b>Victoria:</b> elimina a todos los rivales (sin castillos ni héroes). Cuando un jugador queda fuera, un aviso en el centro de la pantalla lo anuncia y la partida sigue al confirmarlo.</li>
      <li><b>Partidas guardadas:</b> «Guardar» pide un nombre (con un nombre que ya existe, se sobrescribe). Cada partida tiene además su propio autoguardado, que se hace al pulsar «Fin de turno»: si algo sale mal durante el turno, al cargarlo vuelves al final del turno anterior. Todas están en «Cargar partida»; con el servidor del juego, se guardan en él.</li>
      <li><b>En línea:</b> con el juego abierto desde su servidor, «Nueva partida» y pon a cada amigo como «Invitado (en línea)». La partida existe desde ese momento y se guarda sola: su tarjeta tiene su invitación (un enlace) para copiarla o compartirla. Quien la abre elige su nombre y espera en la partida hasta que la empieces; si no estáis, la tenéis en «Cargar partida». Cada cual juega su turno desde su navegador; la partida espera a cada uno, durante días si hace falta.</li>
      <li><b>Atajos:</b> E fin de turno · N siguiente héroe · H ficha · B hechizos · C castillos · Esc borrar ruta · G rejilla · flechas, arrastrar o llevar el ratón al borde de la pantalla para desplazar el mapa · rueda del ratón o + y − para acercar o alejar.</li>
      </ul>`;
  },

  /* ---------- Preparar una partida: su sala ---------- */
  showSetup() {
    if (!Room.id) return this.showMenu();
    this.enterMenu('setup');
    const host = Room.host, online = !Room.local, setup = Room.setup;
    const dis = host ? '' : ' disabled';
    const seats0 = Room.meta ? Room.meta.seats : [];
    const hostSeat = seats0.find(s => s.host) || {};
    const facOpts = `<option value="-1">Aleatoria</option>` + D.FACTIONS.map((f, i) => `<option value="${i}">${f.name}</option>`).join('');
    const sizes = [[36, 'Pequeño'], [48, 'Mediano'], [64, 'Grande'], [96, 'Enorme'], [128, 'Gigante']].map(([n, t]) => `<option value="${n}">${t} (${n}×${n})</option>`).join('');
    this.el.menu.innerHTML = `<div class="menuBox setupBox${host ? '' : ' guest'}">
      <header class="setupHead"><button class="mini" id="mBack">◀ Menú</button>
        <h1>${host ? 'Nueva partida' : `Partida de ${U.esc(hostSeat.name || '…')}`}</h1>
        <span class="roomTag" data-tip="Identificador de la partida: el de la dirección y el de sus invitaciones">Partida <code>${Room.id}</code></span></header>
      <div class="menuGrid">
        <section class="mCard mPlayers">
          <h3>Jugadores</h3>
          ${[0, 1, 2, 3].map(i => `<div class="pCard" id="pc${i}">
            <div class="pcArt" id="pa${i}"></div>
            <div class="pcHead"><span class="pcColor"></span>
              <select id="pt${i}"${dis}><option value="human">Humano</option><option value="friend"${Net.server && online ? '' : ' disabled'}>Invitado (en línea)</option><option value="ai">IA</option><option value="none">—</option></select></div>
            <div class="pcBody"><select id="pf${i}"${dis}>${facOpts}</select>
              <input id="pn${i}" class="pName hidden" maxlength="16" autocomplete="off" spellcheck="false"><span id="pq${i}" class="pNote small hidden"></span></div>
            <div class="pcLink hidden" id="pl${i}" data-tip="Mándale este enlace: no necesita tener el juego abierto. Al abrirlo elige su nombre y espera aquí, en la partida, hasta que la empieces."><span class="pcLinkLbl">Invitación</span><input readonly id="pli${i}" aria-label="Enlace de invitación"><button class="mini primary" data-copy="${i}">Copiar</button><button class="mini primary hidden" data-share="${i}">Compartir</button></div>
          </div>`).join('')}
        </section>
        <section class="mCard mMap">
          <h3>Mapa</h3>
          <div class="mapTop"><label id="mSizeL">Tamaño<select id="mSize"${dis}>${sizes}</select></label>
            <label>Dificultad<select id="mDiff"${dis}>${D.DIFFICULTY.map((t, i) => `<option value="${i}">${t}</option>`).join('')}</select></label></div>
          <div class="genBox">
            <div class="genPrev"><canvas id="mPrev"></canvas><div class="muted small" id="mPrevInfo"></div></div>
            <div class="genOpts">
              <label class="mapPick">Mapa<select id="mMap"${dis}><option value="">Aleatorio</option>${MAPS.map(m => `<option value="${m.id}">${U.esc(m.name)}</option>`).join('')}</select></label>
              <div id="mMapInfo" class="mapInfo hidden"></div>
              ${Object.entries(MapGen.OPTS).map(([k, o]) => `<label class="genOnly">${o.name}<select data-gen="${k}"${dis}>${o.labels.map((t, i) => `<option value="${i}">${t}</option>`).join('')}</select></label>`).join('')}
              ${host ? `<label class="genOnly">Semilla<input id="mSeed" placeholder="aleatoria" size="10"></label>
              <button id="mReroll" class="mini genOnly" data-tip="Genera otro mapa con las mismas opciones">${Art.uiImg('ui_end', 1)} Otro mapa</button>` : ''}
            </div>
          </div>
          <div class="btnRow">${host ? `<button class="primary big" id="mStart">${Art.uiImg('stat_att', 2)} Empezar partida</button>`
            : `<div class="roomWait" id="mWait">${Art.uiImg('ui_end', 2)} Esperando a que <b>${U.esc(hostSeat.name || 'quien la creó')}</b> empiece la partida…</div>`}</div>
        </section>
        <section class="mCard mSide" id="mRoom">${this.roomPanelHtml()}</section>
      </div>
    </div>`;
    const $ = id => document.getElementById(id);
    // los ajustes de la sala, en la pantalla
    const gen0 = Object.assign(MapGen.defaults(), setup.gen || {});
    setup.slots.forEach((x, i) => { $('pt' + i).value = x.type; $('pf' + i).value = String(x.fac); $('pn' + i).value = x.name || ''; });
    $('mSize').value = String(setup.size);
    $('mMap').value = Scen.def(setup.map) ? setup.map : '';
    // mapa diseñado: su tamaño y su trazado son fijos (sin opciones del generador); su ficha, sin desvelar lo que hay
    const plTxt = d => (d.players[0] === d.players[1] ? `${d.players[0]} jugadores` : `de ${d.players[0]} a ${d.players[1]} jugadores`);
    const mapMode = () => {
      const d = Scen.def($('mMap').value);
      this.el.menu.querySelectorAll('.genOnly').forEach(e => e.classList.toggle('hidden', !!d));
      $('mSizeL').classList.toggle('hidden', !!d);
      $('mMapInfo').classList.toggle('hidden', !d);
      if (d) $('mMapInfo').innerHTML = `<b>${U.esc(d.name)}</b><span>${U.esc(d.desc)}</span><span class="muted small">${plTxt(d)} · ${d.rows[0].length}×${d.rows.length}</span>`;
    };
    mapMode();
    $('mDiff').value = String(setup.difficulty);
    this.el.menu.querySelectorAll('[data-gen]').forEach(s => { s.value = String(gen0[s.dataset.gen] ?? 1); });
    if (host) $('mSeed').value = setup.seedTxt || '';
    let seed = setup.seed;
    const readGen = () => { const g = {}; this.el.menu.querySelectorAll('[data-gen]').forEach(s => { g[s.dataset.gen] = +s.value; }); return g; };
    const readSetup = () => ({
      slots: [0, 1, 2, 3].map(i => { const t = $('pt' + i).value; return { type: t, fac: +$('pf' + i).value, name: t === 'human' ? U.cleanName($('pn' + i).value) : '' }; }),
      size: +$('mSize').value, difficulty: +$('mDiff').value, seed, seedTxt: host ? $('mSeed').value.trim() : setup.seedTxt || '', gen: readGen(),
      map: $('mMap').value,
    });
    const seats = () => (Room.meta ? Room.meta.seats : []);
    // ---- la partida que saldrá: la vista previa usa la misma semilla y las mismas facciones
    const curSeed = s => {
      if (!s.seedTxt) return s.seed;
      let sd = 0;
      for (const ch of s.seedTxt) sd = (sd * 31 + ch.charCodeAt(0)) >>> 0;
      return sd || 1;
    };
    // las facciones aleatorias salen de la semilla para que la vista previa coincida con la partida;
    // en un mapa diseñado, cada salida sugiere la suya (la de su historia)
    const resolve = (ps, sd, def) => {
      const rr = U.seeded((sd ^ 0x5bd1e995) >>> 0);
      const used = new Set(ps.filter(p => p.fac >= 0).map(p => p.fac));
      ps.forEach((p, k) => {
        if (p.fac >= 0) return;
        const pref = def ? Scen.suggested(def, ps.length, k) : -1;
        const free = D.FACTIONS.map((_, i) => i).filter(i => !used.has(i));
        p.fac = pref >= 0 && !used.has(pref) ? pref : free.length ? U.pick(free, rr) : U.ri(0, 5, rr);
        used.add(p.fac);
      });
      return ps;
    };
    const gameSetup = s => {
      const sd = curSeed(s), ps = Room.players(s, seats());
      // los invitados que ya han aceptado llegan con su nombre
      const players = s.slots.map((x, i) => x.type === 'none' ? null : { type: x.type, fac: x.fac, name: x.type === 'human' ? x.name : x.type === 'friend' ? (ps.find(p => p.slot === i).name || '') : '' }).filter(Boolean);
      const def = Scen.def(s.map);
      return { players: resolve(players, sd, def), size: def ? def.rows[0].length : s.size, difficulty: s.difficulty, seed: sd, gen: Object.assign(MapGen.defaults(), s.gen), map: def ? def.id : '' };
    };
    let pvTimer = null;
    const preview = () => {
      clearTimeout(pvTimer);
      pvTimer = setTimeout(() => {
        if (!$('mPrev')) return;
        const st = gameSetup(readSetup());
        if (st.players.length < 2) { $('mPrevInfo').textContent = 'Elige al menos dos jugadores.'; return; }
        const def = Scen.def(st.map);
        if (def && (st.players.length < def.players[0] || st.players.length > def.players[1])) { $('mPrevInfo').textContent = `${def.name} es para ${plTxt(def)}.`; return; }
        const t0 = performance.now();
        const g = MapGen.generate(st);
        MapGen.preview(g, $('mPrev'), Math.max(1, Math.floor(384 / g.w)));
        const n = t => g.objects.filter(o => o.type === t).length;
        $('mPrevInfo').innerHTML = `${def ? `<b>${U.esc(def.name)}</b> · ${g.w}×${g.h}` : `${g.w}×${g.h} · ${n('castle')} castillos · ${n('mine')} minas · ${n('monster')} monstruos`}<br>${st.players.map((p, i) => `<span class="pdot" style="background:${D.PLAYER_COLORS[i].c}"></span>${D.FACTIONS[p.fac].name}`).join(' ')}<br><small>semilla ${st.seed} · ${Math.round(performance.now() - t0)} ms</small>`;
      }, 120);
    };
    // ---- tarjetas: castillo de su facción con el color que tendrá (o «?»), nombre o estado del invitado y su enlace
    const dot = on => `<span class="${on ? 'okTxt' : 'muted'}">${on ? '● conectado' : '○ sin conectar'}</span>`;
    const paint = () => {
      const s = readSetup(), sts = seats(), ps = Room.players(s, sts), anyFriend = s.slots.some(x => x.type === 'friend');
      for (let i = 0; i < 4; i++) {
        const x = s.slots[i], p = ps.find(q => q.slot === i), seat = sts.find(y => y.idx === i), card = $('pc' + i);
        card.classList.toggle('off', !p);
        card.classList.toggle('me', !host && i === Room.seat);
        card.style.setProperty('--pc', p ? p.color : '#4a4658');
        card.querySelector('.pcColor').textContent = p ? p.colorName : 'Libre';
        $('pa' + i).innerHTML = x.fac >= 0 ? Art.img(Art.castle(x.fac, p ? p.idx : -1), 2) : '<span class="pcQ">?</span>';
        $('pa' + i).dataset.tip = x.fac >= 0 ? D.FACTIONS[x.fac].name : 'Facción aleatoria';
        const inp = $('pn' + i);
        inp.classList.toggle('hidden', !host || x.type !== 'human');
        inp.placeholder = anyFriend ? 'Tu nombre' : 'Nombre (opcional)';
        let note = '';
        if (x.type === 'friend') {
          note = !online ? '' : !seat ? '<span class="muted">preparando su invitación…</span>'
            : seat.name ? `<span class="okTxt">✓ <b>${U.esc(seat.name)}</b></span> ${dot(seat.online)}` : '<span class="muted">○ sin aceptar: elegirá su nombre al abrir su invitación</span>';
        } else if (!host && x.type === 'human') note = `<b>${U.esc(p.name)}</b> ${dot(seat && seat.online)}`;
        if (!host && i === Room.seat) note += ' <span class="tag me">tú</span>';
        $('pq' + i).innerHTML = note;
        $('pq' + i).classList.toggle('hidden', !note);
        const pl = $('pl' + i), mine = host && online && x.type === 'friend';
        pl.classList.toggle('hidden', !mine);
        if (mine) {
          const link = Room.link(i);
          $('pli' + i).value = link || 'Preparando su invitación…';
          pl.querySelectorAll('button').forEach(b => { b.disabled = !link; });
          pl.querySelector('[data-share]').classList.toggle('hidden', !Online.canShare());
        }
      }
    };
    // ---- panel de la sala: quién ha aceptado y quién está conectado
    const list = () => {
      const box = $('rList');
      if (!box) return;
      const ps = Room.players(readSetup(), seats()), sts = seats();
      const show = host ? ps.filter(p => p.type === 'friend') : ps;
      box.innerHTML = show.length ? show.map(p => {
        const seat = sts.find(y => y.idx === p.slot);
        const st = p.type === 'ai' ? '<span class="muted">IA</span>' : p.pending ? '<span class="muted">○ sin aceptar</span>' : dot(seat && seat.online);
        return `<div class="rRow"><span class="pdot" style="background:${p.color}"></span><b>${p.type === 'ai' ? U.esc(p.name) : p.pending ? 'Invitación' : U.esc(p.name)}</b> <span class="muted small">${p.colorName}${!host && p.slot === Room.seat ? ' · tú' : ''}${p.host ? ' · la creó' : ''}</span> <span class="small">${st}</span></div>`;
      }).join('') : '<div class="muted small">Ninguno todavía. Para invitar a alguien, pon a un jugador como «Invitado (en línea)»: su tarjeta tendrá su invitación, para copiarla o compartirla.</div>';
    };
    this.roomUpd = () => { if (this.menuScreen === 'setup' && $('pc0')) { paint(); list(); } };
    paint();
    list();
    preview();
    this.fillNet($('mNet'));
    this.roomSaved(Room.dirty ? 'saving' : 'ok');
    $('mBack').onclick = () => this.showMenu();
    const copyBtn = async (b, inp) => {
      const ok = await Net.copy(inp.value, inp);
      b.textContent = ok ? '¡Copiado!' : 'Cópialo a mano';
      inp.select();
      setTimeout(() => { b.textContent = 'Copiar'; }, 2500);
    };
    if ($('rMyCopy')) $('rMyCopy').onclick = e => copyBtn(e.currentTarget, $('rMy'));
    if ($('rMy')) $('rMy').onclick = e => e.target.select();
    if (!host) return;

    // ---- quien la creó: cada cambio se guarda solo (en el servidor, con la partida)
    const changed = () => { Room.changed(readSetup()); paint(); list(); preview(); };
    for (let i = 0; i < 4; i++) {
      $('pt' + i).onchange = async e => {
        const seat = seats().find(s => !s.host && s.idx === i);
        // quitar a un invitado que ya ha aceptado: se avisa (sale de la partida)
        if (Room.setup.slots[i].type === 'friend' && seat && seat.name && e.target.value !== 'friend'
          && await this.msg('Jugadores', `<b>${U.esc(seat.name)}</b> ya ha aceptado su invitación. Si cambias su puesto, saldrá de la partida y su enlace dejará de valer.`, ['Cambiar', 'Cancelar']) !== 0) {
          e.target.value = 'friend';
          return;
        }
        changed();
      };
      $('pf' + i).onchange = changed;
      $('pn' + i).onchange = e => { e.target.value = U.cleanName(e.target.value); changed(); };
      $('pli' + i).onclick = e => e.target.select();
      $('pl' + i).querySelector('[data-copy]').onclick = e => copyBtn(e.currentTarget, $('pli' + i));
      $('pl' + i).querySelector('[data-share]').onclick = async e => {
        const b = e.currentTarget, hn = U.cleanName($('pn' + Math.max(0, Room.setup.slots.findIndex(x => x.type === 'human'))).value);
        if (!(await Online.share($('pli' + i).value, `${hn || 'Un amigo'} te invita a una partida de Reinos y Héroes: jugarás con ${$('pc' + i).querySelector('.pcColor').textContent}.`))) b.textContent = 'Usa «Copiar»';
        setTimeout(() => { b.textContent = 'Compartir'; }, 2500);
      };
    }
    $('mSize').onchange = changed;
    $('mMap').onchange = () => { mapMode(); changed(); };
    $('mDiff').onchange = changed;
    this.el.menu.querySelectorAll('[data-gen]').forEach(s => { s.onchange = changed; });
    $('mSeed').oninput = changed;
    $('mReroll').onclick = () => { $('mSeed').value = ''; seed = 1 + Math.floor(Math.random() * 1e9); changed(); };
    if ($('rDiscard')) $('rDiscard').onclick = () => Room.discard();
    $('mStart').onclick = async () => {
      const s = readSetup();
      Room.changed(s);
      const st = gameSetup(s), ps = Room.players(s, seats());
      if (st.players.length < 2) return this.msg('Jugadores', 'Necesitas al menos dos jugadores.');
      const def = Scen.def(st.map);
      if (def && (st.players.length < def.players[0] || st.players.length > def.players[1])) return this.msg('Mapa', `<b>${U.esc(def.name)}</b> es para ${plTxt(def)}. Cambia los jugadores o elige otro mapa.`);
      if (!st.players.some(p => p.type === 'human')) return this.msg('Jugadores', 'Necesitas al menos un jugador humano.');
      // los invitados que aún no han aceptado no tienen nombre: lo eligen al aceptar (el servidor evita que se repita)
      const finalNames = ps.filter(p => !p.pending).map(p => p.name.toLowerCase());
      if (new Set(finalNames).size !== finalNames.length) return this.msg('Jugadores', 'Dos jugadores no pueden llamarse igual.');
      const first = st.players.find(p => p.type === 'human');
      if (first.name && first.name !== (this.prefs.myName || '')) { this.prefs.myName = first.name; this.savePrefs(); }
      const friends = ps.filter(p => p.type === 'friend');
      if (friends.length) {
        // partida en línea: «Humano» es solo quien la crea; cada amigo juega desde su navegador
        if (!online) return this.msg('Partida en línea', 'Para jugar en línea hay que abrir el juego desde su servidor. Así abierto solo se puede jugar en esta pantalla.');
        if (st.players.filter(p => p.type === 'human').length !== 1) return this.msg('Partida en línea', 'En una partida en línea, «Humano» eres solo tú: tus amigos van como «Invitado (en línea)» y cada uno juega desde su navegador.');
        if (!first.name) { $('pn' + s.slots.findIndex(x => x.type === 'human')).focus(); return this.msg('Partida en línea', 'Escribe tu nombre: así te verán los jugadores que invites.'); }
        const pend = friends.filter(p => p.pending).length;
        if (pend && await this.msg('Empezar partida', `${pend === 1 ? 'Una invitación aún no está aceptada' : `${pend} invitaciones aún no están aceptadas`}. Puedes empezar ya (la partida esperará a ${pend === 1 ? 'ese jugador' : 'esos jugadores'} cuando le${pend === 1 ? '' : 's'} toque) o esperar aquí a que acepten.`, ['Empezar ya', 'Esperar']) !== 0) return;
        if (Net.locked && !(await Net.askKey())) return;
        st.online = true;
        st.host = st.players.findIndex(p => p.type === 'human');
        for (const p of st.players) if (p.type === 'friend') p.type = 'human';
      }
      this.startGame(st);
    };
  },
  roomPanelHtml() {
    const host = Room.host;
    const hostSeat = (Room.meta ? Room.meta.seats : []).find(s => s.host) || {};
    const myLink = `<div class="pRow"><input readonly id="rMy" class="wide" value="${U.esc(Room.myLink() || '')}"><button class="mini" id="rMyCopy">Copiar</button></div>`;
    if (Room.local) return `<h3>Partida</h3><div class="muted small">Sin servidor, la partida se juega en este navegador (también con varios jugadores en esta pantalla). Para invitar a amigos que juegan desde su casa, abre el juego desde su servidor.</div><div id="mNet" class="muted small"></div>`;
    if (host) return `<h3>Partida</h3>
      <div id="rSaved" class="small"></div>
      <div class="muted small">Se guarda sola en el servidor: puedes cerrar el navegador y seguir otro día desde «Cargar partida». Tus invitados aceptan y esperan aquí hasta que la empieces.</div>
      <h4>Invitados</h4><div class="rList" id="rList"></div>
      <h4>Tu enlace</h4><div class="muted small">Para abrir esta partida desde otro dispositivo. No lo compartas: entra como tú.</div>${myLink}
      <div class="mSideBtns"><button id="rDiscard">Descartar partida</button></div>
      <div id="mNet" class="muted small"></div>`;
    return `<h3>Sala de espera</h3>
      <div class="rWait">Ya estás dentro. Cuando <b>${U.esc(hostSeat.name || 'quien la creó')}</b> empiece la partida, entrarás en ella.</div>
      <h4>Jugadores</h4><div class="rList" id="rList"></div>
      <h4>Tu enlace</h4><div class="muted small">Es personal: con él vuelves a esta partida desde cualquier dispositivo. No lo compartas.</div>${myLink}
      <div class="muted small">Puedes cerrar esta página: la partida queda en «Cargar partida» y, cuando empiece, te esperará en tu turno.</div>
      <div id="mNet" class="muted small"></div>`;
  },
  /* Lo que cambia en la sala sin rehacer la pantalla (invitados que aceptan o se conectan, enlaces nuevos) */
  roomUpdate() { if (this.roomUpd) this.roomUpd(); },
  roomSaved(state, msg) {
    const el = document.getElementById('rSaved');
    if (!el) return;
    el.innerHTML = state === 'saving' ? '<span class="muted">Guardando…</span>'
      : state === 'error' ? `<span class="errTxt">No se pudo guardar: ${U.esc(msg || '')}</span>` : '<span class="okTxt">✓ Guardada en el servidor</span>';
  },
  roomToast(text) {
    const t = document.createElement('div');
    t.className = 'mToast';
    t.textContent = text;
    this.el.menu.appendChild(t);
    setTimeout(() => t.remove(), 4000);
  },
});

/* Esc: de una pantalla del menú, al menú principal */
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !UI.inMenu || UI.modalOpen() || (UI.menuScreen !== 'setup' && UI.menuScreen !== 'load')) return;
  e.preventDefault();
  UI.showMenu();
});
