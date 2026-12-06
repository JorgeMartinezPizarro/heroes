'use strict';
/* Partidas en línea: cada jugador humano juega desde su navegador con un enlace personal.
   - Al crear la partida, el anfitrión escribe el nombre de cada invitado y le envía su enlace. La partida fija
     su identificador y quién es quién: cada enlace lleva un código secreto que entra siempre como ese jugador.
   - En la barra de direcciones queda solo ?partida=ID (sin el código): copiarla no da la identidad de nadie.
     Este navegador recuerda con qué jugador entró en cada partida.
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
  /* Una entrada por partida y jugador: si en este navegador se abren dos enlaces de la misma partida, quedan los dos */
  remember(e) {
    const same = x => x.id === e.id && x.seat === e.seat;
    const all = this.list(), prev = all.find(same);
    const list = [Object.assign({}, prev, e, { when: Date.now() })].concat(all.filter(x => !same(x))).slice(0, 30);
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

  /* ---------- Crear, entrar y salir ---------- */
  async create() {
    G.online = true;
    const host = Game.viewer;
    const seats = G.players.filter(p => p.type === 'human').map(p => p.idx);
    const title = `${G.players.map(p => p.name).join(', ')} · ${G.w}×${G.h}`;
    const head = JSON.stringify({ title, seats, host });
    const r = await Net.req('POST', 'api/games', head.slice(0, -1) + ',"state":' + JSON.stringify(G) + '}');
    const links = {};
    for (const s of seats) links[s] = this.url(r.id, r.tokens[s]);
    this.attach(r.id, r.tokens[host], r.meta);
    this.links = links;
    this.remember({ id: r.id, token: r.tokens[host], seat: host, name: G.players[host].name, title, links });
  },
  /* Entra con un enlace personal (o con el que este navegador recuerda) */
  async join(id, tok) {
    const r = await Net.req('GET', `api/games/${encodeURIComponent(id)}?t=${encodeURIComponent(tok)}`);
    const known = this.list().find(x => x.id === id && x.token === tok);
    this.attach(id, tok, r.meta);
    this.links = (known && known.links) || null;
    const me = r.state.players[r.meta.seat] || {};
    this.remember({ id, token: tok, seat: r.meta.seat, name: me.name, title: r.meta.title });
    UI.closeModals();
    this.apply(r.state, r.meta, true);
    UI.showGame();
    const hs = Game.heroesOf(this.seat), cs = Game.castlesOf(this.seat);
    if (hs.length) R.centerOn(hs[0].x, hs[0].y); else if (cs.length) R.centerOn(cs[0].x, cs[0].y);
    UI.refresh();
    // la primera vez que este navegador abre el enlace: quién eres y cómo volver
    if (!known) await this.welcome(r.meta);
    if (this.id === id) await this.resume();
  },
  welcome(meta) {
    const p = G.players[this.seat], host = meta.host != null && meta.host !== this.seat ? G.players[meta.host] : null;
    return UI.msg('Partida en línea', `<div class="center"><span class="pdot big" style="background:${p.color}"></span> Entras como <b>${U.esc(p.name)}</b> (${D.PLAYER_COLORS[p.idx].name})${host ? `, invitado por <b>${U.esc(host.name)}</b>` : ''}.</div>
      <ul class="news"><li>Tu enlace es personal: siempre entra como ${U.esc(p.name)}, desde cualquier navegador. No lo compartas.</li>
      <li>Este navegador recuerda la partida: la tienes en el menú, en «Partidas en línea».</li>
      <li>Nada se juega por ti: tus turnos te esperan, y contra ti solo se combate cuando tienes la partida abierta.</li></ul>`);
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
      const i = await UI.msg('Partida en línea', 'Este navegador ha entrado en esta partida como varios jugadores. ¿Con cuál entras?',
        mine.map(e => `Como ${U.esc(e.name || D.PLAYER_COLORS[e.seat].name)}`).concat('Cancelar'));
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
    UI.closeModals();
    G = state;
    Game.rebuildIndex();
    Game.migrate();
    G.online = true;
    Game.busy = 0; Game.aiTurn = false;
    Game.viewer = this.seat;
    this.version = meta.version; this.actor = meta.actor; this.gid = G.gid;
    if (meta.seats) this.presence = meta.seats.filter(s => s.online).map(s => s.idx);
    this.last = JSON.stringify(G);
    if (UI.sel && UI.sel.type === 'hero' && !Game.heroesOf(this.seat).some(h => h.id === UI.sel.id)) UI.sel = null;
    UI.path = null; UI.pathKey = null;
    R.fogDirty = true; R.dirty = true;
    if (first || !prev || prev.gid !== G.gid) R.prerender();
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
      if (this.actor !== this.seat && G && !G.over && !UI.el.ai.classList.contains('hidden')) this.banner('wait');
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
      const on = this.presence.includes(p.idx);
      el.innerHTML = `<span class="pdot" style="background:${p.color}"></span>Turno de ${U.esc(p.name)} (en línea)${on ? '' : ' · desconectado'}: esperando…`;
    }
    el.classList.remove('hidden');
    UI.refresh();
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
    el.dataset.tip = `<b>Partida en línea</b><br>${humans.map(p => `${U.esc(p.name)}${p.idx === this.seat ? ' (tú)' : ''}: ${on(p) ? 'conectado' : 'sin conectar'}`).join('<br>')}<br><span class=muted>Clic: enlaces de la partida</span>`;
    el.onclick = () => this.dialog(false);
  },
  /* Invitaciones (el anfitrión ve el enlace de cada invitado), tu enlace y quién está conectado */
  dialog(first) {
    const humans = G.players.filter(p => p.type === 'human');
    // primero los invitados, al final tú
    humans.sort((a, b) => (a.idx === this.seat) - (b.idx === this.seat));
    const rows = humans.map(p => {
      const me = p.idx === this.seat;
      const link = me ? this.url(this.id, this.token) : this.links && this.links[p.idx];
      const on = me || this.presence.includes(p.idx);
      const lbl = me ? 'Tu enlace: con él vuelves a la partida desde cualquier navegador. No lo compartas: quien lo abra juega como tú.'
        : `Envía este enlace a <b>${U.esc(p.name)}</b>: entrará siempre como ${U.esc(p.name)}.`;
      return `<div class="invRow"><div><span class="pdot big" style="background:${p.color}"></span><b>${U.esc(p.name)}</b> <span class="muted small">${D.PLAYER_COLORS[p.idx].name}${me ? ' · tú' : ''}</span>
        <span class="small ${on ? 'okTxt' : 'muted'}">${on ? '● conectado' : '○ sin conectar'}</span></div>
        ${link ? `<div class="muted small">${lbl}</div><div class="pRow"><input readonly class="wide" value="${U.esc(link)}" data-link="${p.idx}"><button class="mini" data-copy="${p.idx}">Copiar</button></div>` : ''}</div>`;
    }).join('');
    const intro = first
      ? 'Invita a cada jugador con su enlace (por chat, correo...). Cada enlace es personal y fijo: quien lo abre entra siempre como ese jugador, con su nombre y su color.'
      : this.links ? 'Jugadores de la partida y sus enlaces personales.' : 'Jugadores de la partida.';
    return new Promise(res => {
      const m = UI.modal(`<h2>Partida en línea</h2><div class="msgBody"><div class="small">${intro}</div>${rows}
        <div class="muted small">Nada se juega por nadie: la partida espera el turno de cada jugador, y dos jugadores solo combaten si los dos la tienen abierta. Los turnos de la IA los juega el navegador de quien acaba de terminar.</div></div>
        <div class="btnRow"><button class="primary" data-i="ok">${first ? 'Empezar' : 'Cerrar'}</button></div>`, { cls: 'small invModal', onClose: () => res() });
      m.box.querySelector('[data-i=ok]').onclick = () => m.close();
      m.box.querySelectorAll('[data-copy]').forEach(b => {
        b.onclick = async () => {
          const inp = m.box.querySelector(`[data-link="${b.dataset.copy}"]`);
          const ok = await Net.copy(inp.value, inp);
          b.textContent = ok ? '¡Copiado!' : 'Cópialo a mano';
          inp.select();
        };
      });
      m.box.querySelectorAll('input[data-link]').forEach(inp => { inp.onclick = () => inp.select(); });
    });
  },
  /* Lista del menú principal: partidas en línea de este navegador y a quién le toca */
  menuList(box) {
    if (!box) return;
    const list = this.list();
    if (!list.length || !Net.server) { box.innerHTML = ''; return; }
    box.innerHTML = `<h3>Partidas en línea</h3>` + list.map((e, i) => `<div class="saveRow" data-i="${i}">
      <div class="sMain"><b>${U.esc(e.title || e.id)}</b><div class="small">como <span data-who>${U.esc(e.name || (D.PLAYER_COLORS[e.seat] || {}).name || '?')}</span></div><div class="muted small" data-st>Consultando…</div></div><div class="sPls" data-pl></div>
      <button class="mini primary" data-act="go">Entrar</button><button class="mini" data-act="forget" data-tip="Quitar de esta lista (la partida sigue en el servidor y el enlace sigue valiendo)">✕</button></div>`).join('');
    box.onclick = e => {
      const b = e.target.closest('[data-act]'), row = e.target.closest('[data-i]');
      if (!b || !row) return;
      const it = list[+row.dataset.i];
      if (b.dataset.act === 'forget') { this.forget(it.id, it.seat); this.menuList(box); return; }
      b.disabled = true;
      this.join(it.id, it.token).catch(er => { b.disabled = false; UI.msg('Partida en línea', `No se pudo entrar: ${U.esc(er.message)}`); });
    };
    list.forEach(async (it, i) => {
      const row = box.querySelector(`[data-i="${i}"]`);
      try {
        const { meta } = await Net.req('GET', `api/games/${encodeURIComponent(it.id)}/info?t=${encodeURIComponent(it.token)}`);
        const me = meta.players[meta.seat], cur = meta.players[meta.cur];
        if (me) row.querySelector('[data-who]').innerHTML = `<span class="pdot" style="background:${me.color}"></span><b>${U.esc(me.name)}</b>`;
        let st;
        if (meta.over) {
          const w = meta.players.filter(p => p.alive);
          st = w.length === 1 ? (w[0].idx === meta.seat ? '<b class="okTxt">¡Has ganado!</b>' : `Terminada: gana ${U.esc(w[0].name)}`) : 'Terminada';
        } else if (me && me.alive === false) st = 'Has sido eliminado';
        else if (meta.actor === meta.seat) st = '<b class="turnTxt">¡Te toca!</b>';
        else st = `Turno de ${U.esc(cur.name)}`;
        row.querySelector('[data-st]').innerHTML = `${st} · día ${meta.day} · ${U.esc(Saves.whenText({ when: meta.updated }))}`;
        row.querySelector('[data-pl]').innerHTML = Saves.playersHtml({ players: meta.players, viewer: meta.seat });
      } catch (er) {
        row.querySelector('[data-st]').textContent = er.status === 404 ? 'Ya no existe en el servidor.' : er.message;
      }
    });
  },
};
