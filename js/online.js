'use strict';
/* Partidas en línea: cada jugador humano juega desde su navegador con un enlace personal.
   - Al crear la partida, el anfitrión obtiene una invitación (un enlace) por cada otro jugador, para copiarla
     o compartirla. Quien la abre elige su nombre: la invitación queda aceptada y el nombre, fijo.
   - Cada enlace lleva un código secreto que entra siempre como ese jugador. En la barra de direcciones queda
     solo ?partida=ID (sin el código): copiarla no da la identidad de nadie.
   - Cada navegador recuerda sus partidas: las que creó (con todas sus invitaciones) y aquellas en las que entró,
     aunque aún no haya aceptado la invitación. Una partida dura los días que haga falta: se guarda sola.
   El servidor guarda la partida y avisa a todos cuando cambia (Server-Sent Events).
   - Solo sube cambios el jugador al que le toca (el «actor»). Los turnos de la IA los juega el navegador
     de quien acaba de terminar, que sube la partida al llegar al turno del siguiente humano.
   - Cada navegador empieza su propio turno (ingresos, movimiento...) al recibir la partida.
   - Un combate contra otro jugador se juega en directo en los dos navegadores (ver combat.js), y solo si
     el otro tiene la partida abierta. Queda guardado: si alguien se va, se le espera y al volver sigue. */
const Online = {
  id: null, token: null, seat: -1, version: 0, actor: -1, gid: null,
  es: null, timer: null, retryT: null, chain: Promise.resolve(), last: null, pushing: 0,
  fetching: false, again: null, presence: [], status: 'ok', links: null, lastJoin: null,
  seats: [],   // asientos de jugadores: { idx, name } (name null = invitación sin aceptar)
  shownOver: false, shownDead: false,
  bnet: null, inBattle: null, battleDone: null,

  /* Enlace personal (invitación): entra como ese jugador desde cualquier navegador */
  url(id, tok) { return `${location.origin}${location.pathname}?partida=${id}&asiento=${encodeURIComponent(tok)}`; },
  /* Lo que se ve en la barra de direcciones: la partida, sin el código de nadie */
  here(id) { return `${location.pathname}?partida=${id}`; },
  q() { return `t=${encodeURIComponent(this.token)}`; },

  /* ---------- Partidas en línea recordadas en este navegador ---------- */
  list() {
    try { const a = JSON.parse(localStorage.getItem('ryh_online') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  },
  /* Una entrada por partida y jugador (su enlace): si en este navegador se abren dos enlaces de la misma partida,
     quedan los dos. El enlace no cambia al empezar la partida, aunque cambie el número de jugador */
  remember(e) {
    const same = x => x.id === e.id && (e.token && x.token ? x.token === e.token : x.seat === e.seat);
    const all = this.list(), prev = all.find(same);
    const list = [Object.assign({}, prev, e, { when: Date.now() })].concat(all.filter(x => !same(x))).slice(0, 30);
    try { localStorage.setItem('ryh_online', JSON.stringify(list)); } catch (er) { /* ignorar */ }
  },
  /* Corrige una entrada sin cambiar su orden ni su fecha */
  touch(id, seat, patch) {
    const list = this.list().map(x => x.id === id && x.seat === seat ? Object.assign({}, x, patch) : x);
    try { localStorage.setItem('ryh_online', JSON.stringify(list)); } catch (er) { /* ignorar */ }
  },
  forget(id, seat) {
    try { localStorage.setItem('ryh_online', JSON.stringify(this.list().filter(x => !(x.id === id && x.seat === seat)))); } catch (e) { /* ignorar */ }
  },
  /* Con qué jugador está esta pestaña en cada partida (para recargar sin el código en la dirección) */
  tabToken(id, tok) {
    const k = 'ryh_tab_' + id;
    try { if (tok) sessionStorage.setItem(k, tok); else return sessionStorage.getItem(k); } catch (e) { /* ignorar */ }
    return null;
  },

  pendingSeat(idx) { const s = this.seats.find(x => x.idx === idx); return !!s && s.name === null; },
  /* Copiar o compartir (en el móvil, el menú de compartir del sistema) */
  canShare() { return typeof navigator.share === 'function'; },
  async share(url, text) {
    try { await navigator.share({ title: 'Reinos y Héroes', text, url }); return true; } catch (e) { return e && e.name === 'AbortError'; }
  },

  /* ---------- Entrar y salir ---------- */
  /* Aceptar con un nombre: devuelve la ficha de la partida ya aceptada */
  async claim(id, tok, name) {
    try {
      return (await Net.req('POST', `api/games/${encodeURIComponent(id)}/claim?t=${encodeURIComponent(tok)}`, { name })).meta;
    } catch (e) {
      // ya aceptada (desde otra pestaña o dispositivo con este mismo enlace): se entra como quedó
      if (e.status === 409 && e.data && e.data.code === 'claimed') return (await Net.req('GET', `api/games/${encodeURIComponent(id)}/info?t=${encodeURIComponent(tok)}`)).meta;
      throw e;
    }
  },
  /* Entra con un enlace personal (o con el que este navegador recuerda). Si es una invitación sin aceptar,
     lo primero es elegir el nombre; sin él no se entra (queda en el menú, para aceptarla más tarde) */
  async join(id, tok) {
    const r = await Net.req('GET', `api/games/${encodeURIComponent(id)}?t=${encodeURIComponent(tok)}`);
    // aún sin empezar: a la sala (quien la creó, a prepararla; un invitado, a aceptar y esperar)
    if (r.room) return Room.enter(id, tok, r.meta);
    const known = this.list().find(x => x.id === id && x.token === tok && !x.room);
    const mine = r.meta.seats.find(s => s.idx === r.meta.seat);
    this.remember({ id, token: tok, seat: r.meta.seat, name: mine ? mine.name : (r.state.players[r.meta.seat] || {}).name, title: r.meta.title, room: false });
    let accepted = false;
    if (mine && mine.name === null) {
      const meta = await this.accept(id, tok, this.inviteInfo(r.meta, r.state));
      if (!meta) return this.backToMenu();
      r.meta = meta; accepted = true;
      this.remember({ id, token: tok, seat: meta.seat, name: (meta.seats.find(s => s.idx === meta.seat) || {}).name });
    }
    this.attach(id, tok, r.meta);
    this.links = (known && known.links) || null;
    UI.closeModals();
    this.apply(r.state, r.meta, true);
    UI.showGame();
    const hs = Game.heroesOf(this.seat), cs = Game.castlesOf(this.seat);
    if (hs.length) R.centerOn(hs[0].x, hs[0].y); else if (cs.length) R.centerOn(cs[0].x, cs[0].y);
    UI.refresh();
    // la primera vez que este navegador abre un enlace ya aceptado: quién eres y cómo volver
    if (!known && !accepted) await this.welcome(r.meta);
    if (this.id === id) await this.resume();
  },
  backToMenu() {
    if (!this.id && !Room.id) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* file:// */ } }
    // el menú, al día: la invitación queda en «Cargar partida» (y su aviso, en el menú principal)
    if (UI.inMenu && UI.menuScreen === 'title') UI.menuNet();
    else if (UI.inMenu) this.menuList(document.getElementById('mOnline'));
  },
  /* Lo que ve quien abre una invitación de una partida ya empezada */
  inviteInfo(meta, state) {
    const p = state.players[meta.seat] || {}, hostSeat = meta.seats.find(s => s.idx === meta.host);
    const hostName = hostSeat && hostSeat.name ? hostSeat.name : meta.host != null && state.players[meta.host] ? state.players[meta.host].name : '';
    const others = state.players.filter(x => x.idx !== meta.seat).map(x => {
      const s = meta.seats.find(y => y.idx === x.idx);
      const who = s ? (s.name === null ? '<i>invitación pendiente</i>' : U.esc(s.name)) : `IA (${U.esc(x.name)})`;
      return `<span class="pdot" style="background:${x.color}"></span>${who}`;
    }).join(' · ');
    return { hostName, color: p.color, colorName: (D.PLAYER_COLORS[meta.seat] || {}).name || '', facName: D.FACTIONS[p.fac] ? D.FACTIONS[p.fac].name : '', map: state.scen && Scen.def(state.scen.id) ? Scen.def(state.scen.id).name : `${state.w}×${state.h}`, others, started: true };
  },
  rules() {
    return `<li>Este navegador recuerda la partida: la tienes en el menú, en «Cargar partida». Desde otro dispositivo, abre otra vez tu enlace.</li>
      <li>Nada se juega por ti: tus turnos te esperan, y contra ti solo se combate cuando tienes la partida abierta.</li>
      <li>La partida se guarda sola en el servidor: se puede dejar y seguir otro día.</li>`;
  },
  welcome(meta) {
    const p = G.players[this.seat], host = meta.host != null && meta.host !== this.seat ? G.players[meta.host] : null;
    return UI.msg('Partida en línea', `<div class="center"><span class="pdot big" style="background:${p.color}"></span> Entras como <b>${U.esc(p.name)}</b> (${D.PLAYER_COLORS[p.idx].name})${host ? `, invitado por <b>${U.esc(host.name)}</b>` : ''}.</div>
      <ul class="news"><li>Tu enlace es personal: siempre entra como ${U.esc(p.name)}, desde cualquier navegador. No lo compartas.</li>${this.rules()}</ul>`, null, true, { keep: true });
  },
  /* Aceptar una invitación: lo primero, el nombre. d: lo que se sabe de la partida (inviteInfo o Room.inviteInfo).
     Devuelve la ficha de la partida ya aceptada, o null */
  accept(id, tok, d, error) {
    return new Promise(res => {
      const m = UI.modal(`<h2>Invitación</h2><div class="msgBody">
        <div class="center">${d.hostName ? `<b>${U.esc(d.hostName)}</b> te invita` : 'Te invitan'} a una partida de Reinos y Héroes.</div>
        <div class="center">Jugarás con <span class="pdot big" style="background:${d.color}"></span><b>${U.esc(d.colorName)}</b>${d.facName ? ' · ' + U.esc(d.facName) : ''} · mapa ${d.map}</div>
        <div class="center small muted">Con ${d.others}</div>
        <div class="pRow center"><label for="invName">¿Cómo te llamas?</label><input id="invName" maxlength="16" autocomplete="off" spellcheck="false" value="${U.esc(UI.prefs.myName || '')}"></div>
        <div class="small muted">Tu nombre queda fijo en esta partida, y este enlace entrará siempre como tú.${d.started ? '' : ' La partida aún no ha empezado: esperarás en ella a que empiece.'}</div>
        <div class="small errTxt" id="invErr">${U.esc(error || '')}</div></div>
        <div class="btnRow"><button class="primary" data-i="ok">${d.started ? 'Entrar en la partida' : 'Aceptar la invitación'}</button><button data-i="no">Ahora no</button></div>`,
      { cls: 'small invModal', onClose: v => res(v || null) });
      const inp = m.box.querySelector('#invName'), err = m.box.querySelector('#invErr'), ok = m.box.querySelector('[data-i=ok]');
      const go = async () => {
        const name = U.cleanName(inp.value);
        inp.value = name;
        if (!name) { err.textContent = 'Escribe tu nombre: letras, números, espacios y . _ - (hasta 16).'; inp.focus(); return; }
        ok.disabled = true; err.textContent = '';
        try {
          const meta = await this.claim(id, tok, name);
          if (name !== UI.prefs.myName) { UI.prefs.myName = name; UI.savePrefs(); }
          m.close(meta);
        } catch (e) { ok.disabled = false; err.textContent = e.message; }
      };
      ok.onclick = go;
      inp.onkeydown = e => { if (e.key === 'Enter') go(); };
      m.box.querySelector('[data-i=no]').onclick = () => m.close(null);
      setTimeout(() => { inp.focus(); inp.select(); }, 0);
    });
  },
  /* Dirección sin código (?partida=ID): se entra con el jugador que esta pestaña o este navegador recuerdan */
  async open(id) {
    const tab = this.tabToken(id);
    if (tab) return this.join(id, tab);
    const mine = this.list().filter(x => x.id === id && x.token);
    if (!mine.length) {
      try { history.replaceState(null, '', location.pathname); } catch (e) { /* file:// */ }
      return UI.msg('Partida en línea', 'Para entrar en esta partida necesitas tu enlace personal, el que te envió quien la creó.<br><span class="muted small">La dirección de la partida sin ese enlace solo sirve en el navegador donde ya entraste.</span>');
    }
    let pick = mine[0];
    if (mine.length > 1) {
      const i = await UI.msg('Partida en línea', 'Este navegador tiene varios jugadores de esta partida. ¿Con cuál entras?',
        mine.map(e => e.name ? `Como ${U.esc(e.name)}` : e.host ? 'La que creaste' : `Invitación de ${(D.PLAYER_COLORS[e.seat] || {}).name || 'un jugador'}`).concat('Cancelar'));
      if (!(i < mine.length)) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* file:// */ } return; }
      pick = mine[i];
    }
    return this.join(id, pick.token);
  },
  rejoin() {
    const j = this.lastJoin;
    if (!j) return;
    this.join(j.id, j.token).catch(e => UI.msg('Partida en línea', `No se pudo volver a la partida: ${U.esc(e.message)}`));
  },
  attach(id, tok, meta) {
    this.detach(true);
    Object.assign(this, {
      id, token: tok, seat: meta.seat, version: meta.version, actor: meta.actor, last: null, status: 'ok',
      presence: meta.seats.filter(s => s.online).map(s => s.idx), shownOver: false, shownDead: false, gid: G && G.gid,
      seats: meta.seats.map(s => ({ idx: s.idx, name: s.name === undefined ? undefined : s.name })),
    });
    this.lastJoin = { id, token: tok };
    this.tabToken(id, tok);
    try { history.replaceState(null, '', this.here(id)); } catch (e) { /* file:// */ }
    this.connect();
    this.timer = setInterval(() => this.tick(), 15000);
    UI.netMode(true);
  },
  detach(quiet) {
    if (this.es) { this.es.close(); this.es = null; }
    clearInterval(this.timer); clearTimeout(this.retryT); clearTimeout(this.esT);
    this.timer = null;
    if (this.id && !quiet) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* file:// */ } }
    this.id = null; this.token = null; this.seat = -1; this.links = null;
    UI.netMode(false);
  },
  /* Al menú: sube lo que falte y se desconecta (desde el menú se puede volver) */
  leave() {
    if (!this.id) return;
    this.remember({ id: this.id, seat: this.seat, token: this.token });   // para «Continuar»
    const p = this.push();
    p.then(() => { if (!UI.inMenu) return; this.detach(); });
    this.renderChip();
  },

  /* ---------- Sincronización ---------- */
  /* Cada 15 s, durante mi turno, se sube la partida si ha cambiado (por si se cierra el navegador) */
  tick() {
    if (this.actor === this.seat && G && G.online && G.cur === this.seat && !Game.busy && !Game.aiTurn && !UI.combatOpen()) this.push();
  },
  push(keepalive) {
    this.chain = this.chain.then(() => this.doPush(keepalive)).catch(e => console.warn('En línea', e));
    return this.chain;
  },
  async doPush(keepalive) {
    if (!this.id || !G || !G.online || G.gid !== this.gid || this.actor !== this.seat) return;
    const json = JSON.stringify(G);
    if (json === this.last) return;
    this.pushing++;
    try {
      const r = await Net.req('PUT', `api/games/${this.id}?${this.q()}&v=${this.version}`, json, { keepalive, timeout: 30000 });
      this.version = r.version; this.actor = r.actor; this.last = json;
      this.setStatus('ok');
    } catch (e) {
      if (e.status === 409 && e.data && e.data.code) {
        // otro navegador (o pestaña) ha cambiado la partida: se recarga la del servidor
        this.setStatus('ok');
        setTimeout(() => this.refetch('conflict'), 0);
      } else if (e.status === 403 || e.status === 404) {
        this.setStatus('lost');
        UI.msg('Partida en línea', U.esc(e.message));
      } else {
        this.setStatus('offline');
        clearTimeout(this.retryT);
        this.retryT = setTimeout(() => this.push(), 5000);
      }
    } finally { this.pushing--; }
  },
  async refetch(reason) {
    if (!this.id) return;
    // nunca a mitad de un movimiento, un combate o un turno de la IA
    if (Game.busy || Game.aiTurn || UI.combatOpen() || this.pushing) { clearTimeout(this.waitT); this.waitT = setTimeout(() => this.refetch(reason), 700); return; }
    if (this.fetching) { this.again = reason; return; }
    this.fetching = true;
    let r;
    try {
      r = await Net.req('GET', `api/games/${this.id}?${this.q()}`);
    } catch (e) {
      this.setStatus(e.status ? 'lost' : 'offline');
      return;
    } finally { this.fetching = false; }
    if (!this.id) return;
    if (this.again) { const a = this.again; this.again = null; return this.refetch(a); }
    if (Game.busy || Game.aiTurn || UI.combatOpen()) { clearTimeout(this.waitT); this.waitT = setTimeout(() => this.refetch(reason), 700); return; }
    if (r.meta.version < this.version) return;
    this.apply(r.state, r.meta);
    if (reason === 'conflict') UI.feed('La partida ha cambiado desde otra ventana o dispositivo: se ha recargado.');
    if (!UI.inMenu) await this.resume();
  },
  apply(state, meta, first) {
    const prev = G;
    UI.closeModals(true);   // las ventanas de la versión anterior (castillo, héroe...); los avisos, no
    G = state;
    Game.rebuildIndex();
    Game.migrate();
    G.online = true;
    Game.busy = 0; Game.aiTurn = false;
    Game.viewer = this.seat;
    this.version = meta.version; this.actor = meta.actor; this.gid = G.gid;
    if (meta.seats) {
      this.presence = meta.seats.filter(s => s.online).map(s => s.idx);
      this.seats = meta.seats.map(s => ({ idx: s.idx, name: s.name }));
    }
    // los nombres los fija el servidor (cada invitado elige el suyo al aceptar)
    for (const s of this.seats) if (typeof s.name === 'string' && G.players[s.idx]) G.players[s.idx].name = s.name;
    this.last = JSON.stringify(G);
    // otro jugador eliminado en la jugada que llega (la propia derrota la cuenta resume)
    if (prev && prev.gid === G.gid && !G.over) {
      for (const p of G.players) if (!p.alive && prev.players[p.idx] && prev.players[p.idx].alive && p.idx !== this.seat) UI.eliminated(p);
    }
    if (UI.sel && UI.sel.type === 'hero' && !Game.heroesOf(this.seat).some(h => h.id === UI.sel.id)) UI.sel = null;
    UI.path = null; UI.pathKey = null;
    R.fogDirty = true; R.dirty = true;
    // también cuando un suceso del mapa ha cambiado el terreno (un paso que se abre)
    if (first || !prev || prev.gid !== G.gid || (prev.terrainRev || 0) !== (G.terrainRev || 0)) R.prerender();
    this.renderChip();
    UI.refresh();
  },
  /* Decide qué hacer con la partida recibida: jugar mi turno, esperar o ver el final */
  async resume() {
    if (!this.id || !G) return;
    const me = G.players[this.seat];
    if (G.over) {
      this.banner(null);
      if (!this.shownOver) {
        this.shownOver = true;
        const alive = G.players.filter(p => p.alive);
        UI.gameOver(alive.length === 1 && alive[0].idx === this.seat, alive.length === 1 ? alive[0] : null);
      }
      return;
    }
    if (!me || !me.alive) {
      this.banner('dead');
      if (!this.shownDead) { this.shownDead = true; UI.gameOver(false); }
      return;
    }
    if (this.actor === this.seat) {
      this.banner(null);
      // un combate en directo a medias: se retoma y, al acabar, sigue el turno
      if (G.battle) { await Game.runLive(); if (!this.id || !G || G.over) return; }
      // turno sin empezar (el mío, o el de una IA que quedó pendiente): se empieza aquí
      if (G.phase === 'start' || G.cur !== this.seat) return Game.startTurn();
      return UI.humanTurn(me);
    }
    this.banner('wait');
    if (G.battle) this.joinBattle();
  },
  /* Le toca a otro jugador en línea: se sube la partida y se espera */
  async handoff() {
    this.banner('wait');
    await this.push();
  },
  /* Empieza mi turno: resumen de lo que ha pasado mientras esperaba y aviso en la pestaña */
  async myTurn(p) {
    const news = G.news && G.news[p.idx];
    if (news && news.length) {
      delete G.news[p.idx];
      await UI.msg('Mientras esperabas', `<ul class="news">${news.map(t => `<li>${U.esc(t)}</li>`).join('')}</ul>`);
    }
    if (document.hidden) document.title = '¡Te toca! · Reinos y Héroes';
    this.push();
  },
  seen() { if (document.title !== 'Reinos y Héroes') document.title = 'Reinos y Héroes'; },

  /* ---------- Avisos del servidor ---------- */
  connect() {
    if (this.es) this.es.close();
    const es = new EventSource(`api/games/${this.id}/events?${this.q()}`);
    this.es = es;
    const parse = e => { try { return JSON.parse(e.data); } catch (er) { return {}; } };
    es.addEventListener('hello', e => {
      this.setStatus('ok');
      if (this.bnet) this.battleSync(this.bnet);
      const d = parse(e);
      if (d.version > this.version && !this.pushing) this.refetch('update');
    });
    es.addEventListener('update', e => {
      const d = parse(e);
      // lo que subo yo ya lo tengo; lo de otra pestaña mía, solo si no estoy jugando aquí
      if (d.version > this.version && (d.by !== this.seat || (this.actor !== this.seat && !this.pushing))) this.refetch('update');
    });
    es.addEventListener('presence', e => {
      this.presence = parse(e).online || [];
      this.renderChip();
      this.refreshInvites();
      if (this.actor !== this.seat && G && !G.over && !UI.el.ai.classList.contains('hidden')) this.banner('wait');
    });
    // un invitado acepta su invitación: su nombre ya es el de la partida
    es.addEventListener('seat', e => {
      const d = parse(e);
      if (!Number.isInteger(d.idx) || typeof d.name !== 'string') return;
      const s = this.seats.find(x => x.idx === d.idx);
      if (s) s.name = d.name; else this.seats.push({ idx: d.idx, name: d.name });
      if (G && G.online && G.players[d.idx]) {
        G.players[d.idx].name = d.name;
        if (d.idx !== this.seat) UI.feed(`${d.name} ha aceptado la invitación: juega con ${D.PLAYER_COLORS[d.idx].name}.`);
      }
      this.renderChip();
      if (this.actor !== this.seat && G && !G.over && !UI.el.ai.classList.contains('hidden')) this.banner('wait');
      UI.refresh();
      this.refreshInvites();
    });
    es.addEventListener('bact', e => { const d = parse(e); if (this.bnet && d.bid === this.bnet.bid) this.gotAct(this.bnet, d.seq, d.a); });
    es.onerror = () => {
      this.setStatus('offline');
      if (es.readyState === EventSource.CLOSED && this.es === es) {
        clearTimeout(this.esT);
        this.esT = setTimeout(() => { if (this.es === es) this.connect(); }, 8000);
      }
    };
  },
  setStatus(s) { if (this.status !== s) { this.status = s; this.renderChip(); } },

  /* ---------- Combates en directo ----------
     G.battle guarda el combate en marcha (estado inicial) y el servidor, sus órdenes numeradas. */
  present(pid) { return pid === this.seat || this.presence.includes(pid); },
  battleOpen(B) { return Net.req('POST', `api/games/${this.id}/battle?${this.q()}`, { bid: B.bid, seats: B.seats }, { timeout: 15000 }); },
  battleClose(bid) { return Net.req('DELETE', `api/games/${this.id}/battle?${this.q()}&bid=${encodeURIComponent(bid)}`).catch(() => {}); },
  gotAct(N, seq, a) {
    if (!a || N.log.has(seq)) return;
    N.log.set(seq, a);
    if (N.cancel && N.cancel.seq === seq) N.cancel.fn();
    if (N.wake) N.wake();
  },
  /* Trae del servidor las órdenes que falten */
  async battleSync(N) {
    if (!this.id || N.syncing) return;
    N.syncing = true;
    try {
      let from = 1;
      while (N.log.has(from)) from++;
      const r = await Net.req('GET', `api/games/${this.id}/battle?${this.q()}&from=${from}`, null, { timeout: 15000 });
      if (r.bid === N.bid) r.acts.forEach((a, i) => this.gotAct(N, r.from + i, a));
      else if (!N.dead) N.dead = Object.assign(new Error('Este combate ya no está en marcha.'), { code: 'nobattle' });
      if (N.wake) N.wake();
    } catch (e) { /* sin conexión: se reintenta al esperar */ } finally { N.syncing = false; }
  },
  /* Registra una orden en el servidor y devuelve la que vale para ese número (si otra pestaña se adelantó, la suya) */
  async battleAct(N, seq, a) {
    for (let i = 0; !N.log.has(seq); i++) {
      try {
        const r = await Net.req('POST', `api/games/${this.id}/battle/act?${this.q()}`, { bid: N.bid, seq, a }, { timeout: 15000 });
        this.gotAct(N, seq, r.act);
      } catch (e) {
        if (e.status === 409 && e.data && e.data.code === 'nobattle') throw Object.assign(new Error(e.message), { code: 'nobattle' });
        if (e.status === 409 && e.data && e.data.code === 'seq') await this.battleSync(N);
        else await U.sleep(Math.min(5000, 1000 + i * 500));   // sin conexión: se reintenta hasta que llegue
      }
    }
    return N.log.get(seq);
  },
  /* Defensor (o quien mira): entra en el combate en marcha */
  async joinBattle() {
    const B = G && G.battle;
    if (!B || this.inBattle || B.bid === this.battleDone || !B.seats.includes(this.seat)) return;
    this.inBattle = B.bid;
    Game.busy++;
    UI.closeModals();
    this.banner(null);
    if (document.hidden) document.title = '¡Te atacan! · Reinos y Héroes';
    try {
      await Combat.live(B, null);
      this.battleDone = B.bid;
    } catch (e) {
      if (e && e.code === 'nobattle') { this.battleDone = B.bid; UI.msg('Combate en directo', U.esc(e.message)); } else console.error('Combate en directo', e);
    } finally {
      Game.busy--;
      this.inBattle = null;
      if (this.id && G && !G.over && this.actor !== this.seat) this.banner('wait');
    }
  },
  /* Al cerrar o salir de la página se corta el canal de avisos: los demás lo ven enseguida */
  pageHide() { if (this.es) { this.es.close(); this.es = null; } },
  pageShow() { if (this.id && !this.es) this.connect(); },

  /* ---------- Interfaz ---------- */
  banner(kind) {
    const el = UI.el.ai;
    if (!kind) { el.classList.add('hidden'); return; }
    if (kind === 'dead') el.innerHTML = 'Has sido eliminado: puedes seguir mirando la partida.';
    else {
      const p = G.players[G.cur];
      const on = this.presence.includes(p.idx), runner = G.players[this.actor];
      el.innerHTML = p.type !== 'human'
        ? `<span class="pdot" style="background:${p.color}"></span>Turno de ${U.esc(p.name)} (IA)${runner && runner.idx !== this.seat ? `: lo juega el navegador de ${U.esc(runner.name)}` : ''}${runner && !this.presence.includes(runner.idx) && runner.idx !== this.seat ? ' (desconectado: lo seguirá quien entre)' : ''}…`
        : this.pendingSeat(p.idx)
        ? `<span class="pdot" style="background:${p.color}"></span>Turno de ${U.esc(p.name)}: su invitación aún no está aceptada. Esperando a que entre…`
        : `<span class="pdot" style="background:${p.color}"></span>Turno de ${U.esc(p.name)} (en línea)${on ? '' : ' · desconectado'}: esperando…`;
    }
    el.classList.remove('hidden');
    UI.refresh();
  },
  /* Estado de un jugador humano: tú, conectado, sin conectar o invitación sin aceptar */
  seatState(idx, presence, seats, mySeat) {
    const s = seats.find(x => x.idx === idx);
    if (s && s.name === null) return { pend: true, txt: '○ invitación sin aceptar', cls: 'muted' };
    const on = idx === mySeat || presence.includes(idx);
    return { pend: false, txt: on ? '● conectado' : '○ sin conectar', cls: on ? 'okTxt' : 'muted' };
  },
  renderChip() {
    const el = document.getElementById('netChip');
    if (!el) return;
    if (!this.id || !G || !G.online) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const humans = G.players.filter(p => p.type === 'human');
    const on = p => p.idx === this.seat ? this.status === 'ok' : this.presence.includes(p.idx);
    const lbl = { ok: 'En línea', offline: 'Sin conexión', lost: 'Desconectado' }[this.status] || 'En línea';
    el.className = 'st-' + this.status;
    el.innerHTML = `<span class="ncLbl">${lbl}</span>${humans.map(p => `<span class="pdot ${on(p) ? '' : 'off'}" style="background:${p.color}"></span>`).join('')}`;
    el.dataset.tip = `<b>Partida en línea</b><br>${humans.map(p => `${U.esc(p.name)}${p.idx === this.seat ? ' (tú)' : ''}: ${this.pendingSeat(p.idx) ? 'invitación sin aceptar' : on(p) ? 'conectado' : 'sin conectar'}`).join('<br>')}<br><span class=muted>Clic: jugadores e invitaciones</span>`;
    el.onclick = () => this.dialog(false);
  },
  /* En una partida en línea, «Guardar» no hace falta: se guarda sola. Se sube lo pendiente y se explica */
  async saveNow() {
    if (this.actor === this.seat && G && G.cur === this.seat && !Game.busy && !Game.aiTurn) await this.push();
    await UI.msg('Partida en línea', this.status === 'ok'
      ? 'La partida está guardada en el servidor: se guarda sola con cada cambio.<br>Podéis dejarla y seguirla otro día: está en el menú, en «Cargar partida» (y cada jugador vuelve también con su enlace).'
      : 'Ahora mismo no hay conexión con el servidor: la partida se guardará en cuanto vuelva.');
  },
  /* Jugadores e invitaciones de la partida en curso */
  dialog(first) {
    const mine = this.list().find(e => e.id === this.id && e.seat === this.seat);
    return this.invites({
      first, players: G.players, seats: this.seats, presence: this.presence, mySeat: this.seat, here: true,
      myLink: this.url(this.id, this.token), links: this.links || (mine && mine.links) || null,
    });
  },
  /* Invitaciones de una partida que creé, desde el menú (sin entrar en ella) */
  async invitesFor(e) {
    const { meta } = await Net.req('GET', `api/games/${encodeURIComponent(e.id)}/info?t=${encodeURIComponent(e.token)}`);
    return this.invites({
      first: false, players: meta.players, seats: meta.seats, presence: meta.seats.filter(s => s.online).map(s => s.idx),
      mySeat: meta.seat, myLink: this.url(e.id, e.token), links: e.links || null, title: e.title,
    });
  },
  acceptedLbl(name) { return `Enlace de <b>${U.esc(name)}</b>: entra siempre como ${U.esc(name)} (por si lo necesita en otro dispositivo).`; },
  /* Con la ventana de invitaciones de esta partida abierta: al aceptar alguien o conectarse, se ve al momento */
  refreshInvites() {
    const box = document.querySelector('[data-inv-here]');
    if (!box) return;
    box.querySelectorAll('[data-row]').forEach(row => {
      const idx = +row.dataset.row, st = this.seatState(idx, this.presence, this.seats, this.seat), s = this.seats.find(x => x.idx === idx);
      const el = row.querySelector('[data-st]');
      el.className = 'small ' + st.cls;
      el.textContent = st.txt;
      if (!st.pend && s && s.name) {
        row.querySelector('[data-nm]').textContent = s.name;
        const lbl = row.querySelector('[data-lbl]');
        if (lbl && idx !== this.seat) lbl.innerHTML = this.acceptedLbl(s.name);
      }
    });
  },
  /* Ventana de invitaciones: una por jugador, para copiar o compartir. El anfitrión las guarda todas */
  invites(o) {
    const humans = o.players.filter(p => o.seats.some(s => s.idx === p.idx) || p.type === 'human');
    humans.sort((a, b) => (a.idx === o.mySeat) - (b.idx === o.mySeat));   // primero los invitados, al final tú
    const hostName = (o.players[o.mySeat] || {}).name || '';
    const share = this.canShare();
    const texts = {};
    const rows = humans.map(p => {
      const me = p.idx === o.mySeat, st = this.seatState(p.idx, o.presence, o.seats, o.here ? o.mySeat : -1);
      const link = me ? o.myLink : o.links && o.links[p.idx];
      const color = D.PLAYER_COLORS[p.idx].name;
      const lbl = me ? 'Tu enlace: con él vuelves a la partida desde cualquier dispositivo. No lo compartas: quien lo abra juega como tú.'
        : st.pend ? `Invitación para jugar con ${color}: quien la abra elegirá su nombre y será ${color} toda la partida.`
          : this.acceptedLbl(p.name);
      texts[p.idx] = me ? `Mi enlace a la partida de Reinos y Héroes` : `${hostName} te invita a una partida de Reinos y Héroes: jugarás con ${color}.`;
      return `<div class="invRow" data-row="${p.idx}"><div><span class="pdot big" style="background:${p.color}"></span><b data-nm>${st.pend ? 'Invitación' : U.esc(p.name)}</b> <span class="muted small">${color}${me ? ' · tú' : ''}</span>
        <span class="small ${st.cls}" data-st>${st.txt}</span></div>
        ${link ? `<div class="muted small" data-lbl>${lbl}</div><div class="pRow"><input readonly class="wide" value="${U.esc(link)}" data-link="${p.idx}"><button class="mini" data-copy="${p.idx}">Copiar</button>${share && !me ? `<button class="mini primary" data-share="${p.idx}">Compartir</button>` : ''}</div>` : ''}</div>`;
    }).join('');
    const intro = o.first
      ? 'La partida ya está en marcha, pero hay invitaciones sin aceptar. Si aún no has enviado alguna, hazlo ahora: cópiala o compártela (WhatsApp, correo...). Quien la abra elige su nombre y entra como ese jugador para toda la partida. Las tienes también en el menú, en «Cargar partida», y pulsando «En línea», arriba.'
      : o.links ? 'Jugadores de la partida y sus invitaciones.' : 'Jugadores de la partida.';
    return new Promise(res => {
      const m = UI.modal(`<h2>${o.title ? U.esc(o.title) : 'Partida en línea'}</h2><div class="msgBody"${o.here ? ' data-inv-here' : ''}><div class="small">${intro}</div>${rows}
        <div class="muted small">Nada se juega por nadie: la partida espera el turno de cada jugador, y dos jugadores solo combaten si los dos la tienen abierta. Se guarda sola en el servidor: se puede dejar y seguir otro día.</div></div>
        <div class="btnRow"><button class="primary" data-i="ok">${o.first ? 'Empezar' : 'Cerrar'}</button></div>`, { cls: 'small invModal', onClose: () => res() });
      m.box.querySelector('[data-i=ok]').onclick = () => m.close();
      m.box.querySelectorAll('[data-copy]').forEach(b => {
        b.onclick = async () => {
          const inp = m.box.querySelector(`[data-link="${b.dataset.copy}"]`);
          const ok = await Net.copy(inp.value, inp);
          b.textContent = ok ? '¡Copiado!' : 'Cópialo a mano';
          inp.select();
        };
      });
      m.box.querySelectorAll('[data-share]').forEach(b => {
        b.onclick = async () => {
          const inp = m.box.querySelector(`[data-link="${b.dataset.share}"]`);
          if (!(await this.share(inp.value, texts[b.dataset.share]))) b.textContent = 'Usa «Copiar»';
        };
      });
      m.box.querySelectorAll('input[data-link]').forEach(inp => { inp.onclick = () => inp.select(); });
    });
  },
  /* Lista de «Cargar partida»: partidas en línea de este navegador (por empezar, en marcha, invitaciones) y a quién le toca */
  menuList(box) {
    if (!box) return;
    const list = this.list();
    if (!Net.server) { box.innerHTML = '<div class="muted small">Sin servidor no hay partidas en línea: abre el juego desde su servidor para invitar a tus amigos.</div>'; return; }
    if (!list.length) {
      box.innerHTML = `<div class="muted small">Aquí aparecerán las partidas en línea que crees (con sus invitaciones), también las que aún no has empezado, y las invitaciones que abras. Para invitar a alguien: «Nueva partida» y pon a un jugador como «Invitado (en línea)».</div>`;
      return;
    }
    const who = e => e.name ? `como <strong>${U.esc(e.name)}</strong>` : e.host ? 'la creaste tú' : '<strong class="turnTxt">Invitación sin aceptar</strong>';
    box.innerHTML = list.map((e, i) => `<div class="saveRow" data-i="${i}">
      ${e.room ? '<span class="tag room">Por empezar</span>' : ''}
      <div class="sMain"><b data-ti>${U.esc(e.title || e.id)}</b><div class="small" data-who>${who(e)}</div><div class="muted small" data-st>Consultando…</div></div><div class="sPls" data-pl></div>
      ${e.links && !e.room ? `<button class="mini" data-act="inv" data-tip="Invitaciones de la partida, para copiarlas o compartirlas">Invitaciones</button>` : ''}
      <button class="mini primary" data-act="go">${e.room && e.host ? 'Abrir' : e.name || e.host ? 'Entrar' : 'Aceptar'}</button><button class="mini" data-act="forget" data-tip="${e.room && e.host ? 'Descartar esta partida sin empezar' : 'Quitar de esta lista (la partida sigue en el servidor y el enlace sigue valiendo)'}">✕</button></div>`).join('');
    box.onclick = async e => {
      const b = e.target.closest('[data-act]'), row = e.target.closest('[data-i]');
      if (!b || !row) return;
      const it = list[+row.dataset.i];
      if (b.dataset.act === 'forget') {
        if (it.room && it.host) {
          if (await UI.msg('Descartar partida', `¿Descartar <b>${U.esc(it.title || it.id)}</b>? Aún no ha empezado: se borra del servidor y sus invitaciones dejan de valer.`, ['Descartar', 'Cancelar']) !== 0) return;
          try { await Room.discardId(it.id, it.token); } catch (er) { if (er.status !== 404) return UI.msg('Partida en línea', U.esc(er.message)); }
        }
        this.forget(it.id, it.seat);
        this.menuList(box);
        return;
      }
      if (b.dataset.act === 'inv') { this.invitesFor(it).catch(er => UI.msg('Partida en línea', U.esc(er.message))); return; }
      b.disabled = true;
      this.join(it.id, it.token).then(() => { b.disabled = false; }, er => { b.disabled = false; UI.msg('Partida en línea', `No se pudo entrar: ${U.esc(er.message)}`); });
    };
    list.forEach(async (it, i) => {
      const row = box.querySelector(`[data-i="${i}"]`);
      try {
        const { meta } = await Net.req('GET', `api/games/${encodeURIComponent(it.id)}/info?t=${encodeURIComponent(it.token)}`);
        if (meta.title && meta.title !== it.title) { row.querySelector('[data-ti]').textContent = meta.title; this.touch(it.id, it.seat, { title: meta.title }); }
        if (meta.lobby) return this.roomRow(it, meta, row);
        if (it.room) { this.touch(it.id, it.seat, { room: false, seat: meta.seat }); row.querySelector('.tag.room') && row.querySelector('.tag.room').remove(); }
        const me = meta.players[meta.seat], cur = meta.players[meta.cur];
        const seat = meta.seats.find(s => s.idx === meta.seat), pend = !!seat && seat.name === null;
        // nombres al día (un invitado puede haber aceptado desde que se guardó la entrada)
        for (const s of meta.seats) if (typeof s.name === 'string' && s.name && meta.players[s.idx]) meta.players[s.idx].name = s.name;
        if (!pend && me) {
          row.querySelector('[data-who]').innerHTML = `como <span class="pdot" style="background:${me.color}"></span><strong>${U.esc(me.name)}</strong>`;
          if (it.name !== me.name) this.touch(it.id, it.seat, { name: me.name });
        }
        const waiting = meta.seats.filter(s => s.name === null && s.idx !== meta.seat).length;
        let st;
        if (meta.over) {
          const w = meta.players.filter(p => p.alive);
          st = w.length === 1 ? (w[0].idx === meta.seat ? '<strong class="okTxt">¡Has ganado!</strong>' : `Terminada: gana ${U.esc(w[0].name)}`) : 'Terminada';
        } else if (pend) st = `Te invita ${U.esc((meta.players[meta.host] || {}).name || '')}: acéptala para jugar`;
        else if (me && me.alive === false) st = 'Has sido eliminado';
        else if (meta.actor === meta.seat) st = '<strong class="turnTxt">¡Te toca!</strong>';
        else st = `Turno de ${U.esc(cur.name)}`;
        if (waiting && !meta.over && it.links) st += ` · ${waiting === 1 ? '1 invitación sin aceptar' : waiting + ' invitaciones sin aceptar'}`;
        row.querySelector('[data-st]').innerHTML = `${st} · día ${meta.day} · ${U.esc(Saves.whenText({ when: meta.updated }))}`;
        row.querySelector('[data-pl]').innerHTML = Saves.playersHtml({ players: meta.players, viewer: meta.seat });
      } catch (er) {
        row.querySelector('[data-st]').textContent = er.status === 404 ? (it.room ? 'Se descartó antes de empezar.' : 'Ya no existe en el servidor.')
          : er.status === 403 ? 'Este enlace ya no vale: te quitaron de la partida.' : er.message;
      }
    });
  },
  /* Fila de una partida que aún no ha empezado */
  roomRow(it, meta, row) {
    const ps = Room.players(meta.setup, meta.seats);
    const mine = meta.seats.find(s => s.idx === meta.seat) || {};
    const friends = meta.seats.filter(s => !s.host), ok = friends.filter(s => s.name).length;
    const host = meta.seats.find(s => s.host) || {};
    let st;
    if (mine.host) st = !friends.length ? 'Sin invitados: lista para empezar' : ok === friends.length ? '<strong class="okTxt">Todos han aceptado: lista para empezar</strong>' : `${ok} de ${friends.length} ${friends.length === 1 ? 'invitado ha aceptado' : 'invitados han aceptado'}`;
    else if (mine.name === null) st = `Te invita ${U.esc(host.name || '')}: acéptala y espera a que empiece`;
    else st = `Esperando a que ${U.esc(host.name || 'quien la creó')} la empiece`;
    if (!mine.host && mine.name && it.name !== mine.name) this.touch(it.id, it.seat, { name: mine.name });
    if (!mine.host && mine.name) row.querySelector('[data-who]').innerHTML = `como <strong>${U.esc(mine.name)}</strong>`;
    const md = Scen.def(meta.setup.map);
    row.querySelector('[data-st]').innerHTML = `${st} · ${md ? U.esc(md.name) : `mapa ${meta.setup.size}×${meta.setup.size}`} · ${U.esc(Saves.whenText({ when: meta.updated }))}`;
    row.querySelector('[data-pl]').innerHTML = Saves.playersHtml({ players: ps.map(p => ({ name: p.name || 'Invitación', color: p.color, fac: p.fac, type: p.type === 'ai' ? 'ai' : 'human' })), viewer: (ps.find(p => p.slot === meta.seat) || {}).idx });
  },
};
