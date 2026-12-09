'use strict';
/* Salas: una partida existe desde que se pulsa «Nueva partida».
   - Desde ese momento tiene su identificador (el de la dirección, ?partida=ID) y, con servidor, queda guardada
     en él con sus ajustes (jugadores, mapa) y sus invitaciones: aunque se cierre el navegador, sigue en
     «Cargar partida» hasta que se empieza o se descarta. Así puede haber varias a la vez.
   - Cada invitado abre su enlace, acepta (elige su nombre) y espera en la sala viendo cómo se prepara.
   - Al empezar, la misma partida (mismo identificador, mismos enlaces) pasa a jugarse: quien esté esperando
     entra solo. Sin invitados, se juega en este navegador como siempre y la sala desaparece del servidor.
   Sin servidor, la sala vive solo en esta pantalla. */
const Room = {
  id: null, token: null, seat: -1, host: false, local: false, meta: null, setup: null,
  es: null, saveT: null, retryT: null, saving: null, dirty: false, starting: false,
  tab: Math.random().toString(36).slice(2, 10),   // para no recargar lo que acaba de guardar esta misma pestaña

  /* Jugadores de la sala tal como quedarán en la partida: los puestos vacíos no cuentan para los colores */
  players(setup, seats) {
    let k = 0;
    const out = [];
    setup.slots.forEach((x, i) => {
      if (x.type === 'none') return;
      const c = D.PLAYER_COLORS[k], s = (seats || []).find(y => y.idx === i);
      out.push({
        slot: i, idx: k, color: c.c, colorName: c.name, fac: x.fac, type: x.type,
        name: x.type === 'friend' ? (s && s.name) || null : x.type === 'human' ? x.name || c.name : c.name,
        pending: x.type === 'friend' && !(s && s.name), online: !!(s && s.online), host: !!(s && s.host),
      });
      k++;
    });
    return out;
  },
  /* Ajustes de una partida nueva: los de la última que se preparó, con otro mapa */
  defaults() {
    const p = UI.prefs, last = p.setup && Array.isArray(p.setup.slots) ? p.setup : null;
    let named = false;
    const slots = last ? last.slots.map(x => {
      const s = { type: x.type, fac: x.fac, name: '' };
      if (s.type === 'friend' && !Net.server) s.type = 'ai';
      if (s.type === 'human') { s.name = named ? x.name || '' : p.myName || ''; named = true; }
      return s;
    }) : [{ type: 'human', fac: -1, name: p.myName || '' }, { type: 'ai', fac: -1, name: '' }, { type: 'none', fac: -1, name: '' }, { type: 'none', fac: -1, name: '' }];
    return {
      slots, size: (last && last.size) || p.mSize || 48, difficulty: last ? last.difficulty : (p.mDiff ?? 1),
      seed: 1 + Math.floor(Math.random() * 1e9), seedTxt: '', gen: UI.genOpts(), map: (last && Scen.def(last.map) && last.map) || '',
    };
  },
  link(slot) { const t = this.meta && this.meta.tokens && this.meta.tokens[slot]; return t ? Online.url(this.id, t) : null; },
  myLink() { return this.token ? Online.url(this.id, this.token) : null; },

  /* ---------- Crear, entrar, salir ---------- */
  async create() {
    // recién abierta la página, aún se está preguntando al servidor: sin esperar, saldría una partida solo local
    if (Net.ready) await Net.ready.catch(() => {});
    const setup = this.defaults();
    if (!Net.server) return this.open({ id: Game.newId(), local: true, setup });
    if (Net.locked && !(await Net.askKey())) return;
    const r = await Net.req('POST', 'api/rooms', { setup });
    Online.remember({ id: r.id, token: r.token, seat: r.meta.seat, room: true, host: true, title: r.meta.title, name: '' });
    this.open({ id: r.id, token: r.token, meta: r.meta });
  },
  /* Desde un enlace o desde «Cargar partida» (Online.join la manda aquí si aún no ha empezado) */
  async enter(id, tok, meta) {
    const mine = meta.seats.find(s => s.idx === meta.seat) || {};
    Online.remember({ id, token: tok, seat: meta.seat, room: true, host: !!mine.host, title: meta.title, name: mine.host ? '' : mine.name });
    if (!mine.host && mine.name === null) {
      // invitación sin aceptar: lo primero, el nombre
      const m2 = await Online.accept(id, tok, this.inviteInfo(meta));
      if (!m2) return Online.backToMenu();
      if (!m2.lobby) return Online.join(id, tok);   // ha empezado mientras tanto
      meta = m2;
      Online.remember({ id, token: tok, seat: meta.seat, room: true, name: (meta.seats.find(s => s.idx === meta.seat) || {}).name });
    }
    UI.closeModals();
    this.open({ id, token: tok, meta });
  },
  /* Lo que ve quien abre una invitación de una partida que aún no ha empezado */
  inviteInfo(meta) {
    const ps = this.players(meta.setup, meta.seats), me = ps.find(p => p.slot === meta.seat) || {};
    const host = meta.seats.find(s => s.host) || {};
    const others = ps.filter(p => p.slot !== meta.seat).map(p => `<span class="pdot" style="background:${p.color}"></span>${p.type === 'ai' ? `IA (${U.esc(p.name)})` : p.pending ? '<i>invitación pendiente</i>' : U.esc(p.name)}`).join(' · ');
    return {
      hostName: host.name || '', color: me.color, colorName: me.colorName || '', facName: me.fac >= 0 ? D.FACTIONS[me.fac].name : 'facción aleatoria',
      map: Scen.def(meta.setup.map) ? Scen.def(meta.setup.map).name : `${meta.setup.size}×${meta.setup.size}`, others, started: false,
    };
  },
  open(o) {
    if (Online.id) Online.detach(true);
    this.close();
    const mine = o.meta ? o.meta.seats.find(s => s.idx === o.meta.seat) : null;
    Object.assign(this, {
      id: o.id, token: o.token || null, local: !!o.local, meta: o.meta || null, setup: o.meta ? o.meta.setup : o.setup,
      host: o.local ? true : !!(mine && mine.host), seat: o.meta ? o.meta.seat : 0, starting: false, dirty: false,
    });
    if (!this.local) {
      Online.tabToken(this.id, this.token);
      try { history.replaceState(null, '', Online.here(this.id)); } catch (e) { /* file:// */ }
      this.connect();
    }
    UI.showSetup();
  },
  close() {
    if (this.es) { this.es.close(); this.es = null; }
    clearTimeout(this.saveT); clearTimeout(this.retryT);
    if (this.id && !Online.id) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* file:// */ } }
    Object.assign(this, { id: null, token: null, seat: -1, host: false, local: false, meta: null, setup: null, dirty: false, starting: false });
  },
  /* Al menú: lo que falte por guardar se guarda igualmente */
  leave() {
    const left = this.dirty && this.host && !this.local ? { id: this.id, tok: this.token, setup: this.setup } : null;
    this.close();
    if (left) Net.req('PUT', `api/games/${left.id}/room?t=${encodeURIComponent(left.tok)}`, { setup: left.setup, tab: this.tab }).catch(() => {});
  },
  forgetMe(id, tok) { Online.list().filter(x => x.id === id && x.token === tok).forEach(x => Online.forget(x.id, x.seat)); },

  /* ---------- Ajustes (quien la creó): se guardan solos ---------- */
  changed(setup) {
    this.setup = setup;
    UI.prefs.setup = { slots: setup.slots.map(x => ({ type: x.type, fac: x.fac, name: x.type === 'human' ? x.name : '' })), size: setup.size, difficulty: setup.difficulty, map: setup.map || '' };
    UI.savePrefs();
    if (this.local || !this.host) return;
    this.dirty = true;
    UI.roomSaved('saving');
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => this.flush(), 400);
  },
  async flush(keepalive) {
    clearTimeout(this.saveT);
    if (this.saving) await this.saving.catch(() => {});
    if (!this.dirty || !this.id || this.local || !this.host) return;
    this.dirty = false;
    const id = this.id;
    this.saving = Net.req('PUT', `api/games/${id}/room?t=${encodeURIComponent(this.token)}`, { setup: this.setup, tab: this.tab }, { keepalive: !!keepalive });
    try {
      const r = await this.saving;
      if (this.id !== id) return;
      this.meta = r.meta;
      this.seat = r.meta.seat;
      Online.remember({ id, token: this.token, seat: r.meta.seat, room: true, host: true, title: r.meta.title, name: '' });
      UI.roomUpdate();
      UI.roomSaved(this.dirty ? 'saving' : 'ok');
    } catch (e) {
      if (this.id !== id) return;
      if (e.data && e.data.code === 'started') return this.started();
      if (e.status === 404) return this.gone();
      this.dirty = true;
      UI.roomSaved('error', e.message);
      // un nombre repetido se arregla cambiándolo; lo demás (sin conexión...), se reintenta
      if (!(e.data && e.data.code === 'name')) this.saveT = setTimeout(() => this.flush(), 5000);
    } finally { this.saving = null; }
  },

  /* ---------- Avisos en directo: invitados que aceptan o se conectan, cambios, comienzo ---------- */
  connect() {
    if (this.es || !this.id || this.local) return;
    const es = new EventSource(`api/games/${encodeURIComponent(this.id)}/events?t=${encodeURIComponent(this.token)}`);
    this.es = es;
    const parse = e => { try { return JSON.parse(e.data); } catch (er) { return {}; } };
    es.addEventListener('hello', e => { if (this.meta && parse(e).version !== this.meta.version) this.refetch(); });
    es.addEventListener('presence', e => {
      const on = parse(e).online || [];
      if (this.meta) for (const s of this.meta.seats) s.online = on.includes(s.idx);
      UI.roomUpdate();
    });
    es.addEventListener('seat', e => {
      const d = parse(e), s = this.meta && this.meta.seats.find(x => x.idx === d.idx);
      if (s) s.name = d.name;
      UI.roomUpdate();
      if (this.host && s) UI.roomToast(`${d.name} ha aceptado la invitación.`);
    });
    es.addEventListener('room', e => { if (parse(e).by !== this.tab) this.refetch(); });
    es.addEventListener('start', () => { if (!this.starting) this.started(); });
    es.addEventListener('gone', () => this.gone());
    es.onerror = () => {
      if (this.es !== es || es.readyState !== EventSource.CLOSED) return;
      this.es = null;
      this.refetch();
      this.retryT = setTimeout(() => this.connect(), 4000);
    };
  },
  async refetch() {
    if (!this.id || this.local) return;
    const id = this.id;
    try {
      const r = await Net.req('GET', `api/games/${encodeURIComponent(id)}?t=${encodeURIComponent(this.token)}`);
      if (this.id !== id) return;
      if (!r.room) return this.started();
      this.meta = r.meta;
      this.seat = r.meta.seat;
      if (this.host && this.dirty) return UI.roomUpdate();
      this.setup = r.meta.setup;
      UI.showSetup();
    } catch (e) {
      if (this.id !== id) return;
      if (e.status === 404) this.gone();
      else if (e.status === 403) this.gone(true);
    }
  },
  /* Ha empezado (en este navegador o en otro): se entra en la partida */
  async started() {
    const id = this.id, tok = this.token;
    this.close();
    if (!id) return;
    try { await Online.join(id, tok); } catch (e) { UI.showMenu(); UI.msg('Partida en línea', `No se pudo entrar en la partida: ${U.esc(e.message)}`); }
  },
  gone(kicked) {
    const id = this.id, tok = this.token, host = this.host;
    if (!id) return;
    this.close();
    this.forgetMe(id, tok);
    UI.showMenu();
    UI.msg('Partida', kicked ? 'Ya no estás en esta partida: quien la creó ha cambiado los jugadores.'
      : host ? 'Esta partida se ha descartado.' : 'Quien la creó ha descartado esta partida antes de empezarla.');
  },

  /* ---------- Empezar o descartar (quien la creó) ---------- */
  /* Con invitados: la sala pasa a ser la partida en línea. G ya está generada (UI.startGame) */
  async start() {
    await this.flush();
    if (this.dirty) throw new Error('No se pudieron guardar los ajustes de la partida.');
    this.starting = true;
    const id = this.id, host = Game.viewer;
    G.online = true;
    const title = `Partida de ${G.players[host].name} · ${G.w}×${G.h}`;
    const head = JSON.stringify({ title });
    let r;
    try {
      r = await Net.req('POST', `api/games/${id}/start?t=${encodeURIComponent(this.token)}`, head.slice(0, -1) + ',"state":' + JSON.stringify(G) + '}');
    } catch (e) { this.starting = false; throw e; }
    this.close();
    const links = {};
    for (const s in r.tokens) links[s] = Online.url(id, r.tokens[s]);
    Online.attach(id, r.tokens[host], r.meta);
    Online.links = links;
    Online.remember({ id, token: r.tokens[host], seat: host, name: G.players[host].name, title, links, host: true, room: false });
  },
  /* Sin invitados: se juega en este navegador. La partida conserva su identificador; la sala del servidor sobra */
  finishLocal() {
    const id = this.id, tok = this.token, local = this.local;
    G.gid = id;
    this.close();
    if (local) return;
    this.forgetMe(id, tok);
    this.discardId(id, tok).catch(() => {});
  },
  discardId(id, tok) { return Net.req('DELETE', `api/games/${encodeURIComponent(id)}?t=${encodeURIComponent(tok)}`); },
  async discard() {
    if (await UI.msg('Descartar partida', `¿Descartar esta partida? Aún no ha empezado${this.local ? '' : ': se borra del servidor y sus invitaciones dejan de valer'}.`, ['Descartar', 'Cancelar']) !== 0) return;
    const id = this.id, tok = this.token, local = this.local;
    this.close();
    if (!local) {
      try { await this.discardId(id, tok); } catch (e) { if (e.status !== 404) { UI.showMenu(); return UI.msg('Partida', `No se pudo descartar: ${U.esc(e.message)}`); } }
      this.forgetMe(id, tok);
    }
    UI.showMenu();
  },
};
