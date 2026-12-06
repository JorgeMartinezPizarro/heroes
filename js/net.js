'use strict';
/* Servidor y partidas guardadas.
   Con el servidor del contenedor, las partidas se guardan en él. Abierto como fichero (o con un servidor
   estático cualquiera) se guardan en el localStorage del navegador, con la misma interfaz. */
const Net = {
  mode: 'local',    // 'server' | 'local'
  locked: false,    // el servidor pide clave y aún no se ha dado
  ready: null,
  cid: null,

  init() {
    this.cid = this.clientId();
    this.ready = this.detect();
    return this.ready;
  },
  get server() { return this.mode === 'server'; },
  get usable() { return this.mode === 'server' && !this.locked; },
  /* Identificador de este navegador: separa sus partidas guardadas de las de otros */
  clientId(set) {
    const ok = s => /^[A-Za-z0-9_-]{8,64}$/.test(s || '');
    let id = null;
    try { id = localStorage.getItem('ryh_client'); } catch (e) { /* sin localStorage */ }
    if (set !== undefined && ok(set)) id = set;
    if (!ok(id)) id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
    try { localStorage.setItem('ryh_client', id); } catch (e) { /* ignorar */ }
    return id;
  },
  async detect() {
    if (!/^https?:$/.test(location.protocol)) return this.mode;
    try {
      const r = await this.req('GET', 'api/ping', null, { timeout: 5000 });
      if (r && r.app === 'ryh') { this.mode = 'server'; this.locked = !!r.locked; }
    } catch (e) { this.mode = 'local'; }
    return this.mode;
  },
  async gzip(text) {
    if (typeof CompressionStream === 'undefined') return null;
    return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  },
  /* Petición JSON. Los cuerpos grandes viajan comprimidos. Lanza un Error con .status y .data si falla */
  async req(method, url, body, opts) {
    opts = opts || {};
    const headers = { 'X-Client-Id': this.cid };
    let data;
    if (body !== undefined && body !== null) {
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      data = text;
      if (text.length > 4096) {
        const gz = await this.gzip(text).catch(() => null);
        if (gz) { data = gz; headers['Content-Encoding'] = 'gzip'; }
      }
    }
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), opts.timeout || 60000);
    let r;
    try {
      r = await fetch(url, { method, headers, body: data, signal: ctl.signal, keepalive: !!opts.keepalive && (!data || (data.size || data.length) < 60000), credentials: 'same-origin', cache: 'no-store' });
    } catch (e) {
      const err = new Error(e.name === 'AbortError' ? 'El servidor no responde.' : 'No hay conexión con el servidor.');
      err.status = 0;
      throw err;
    } finally { clearTimeout(tm); }
    let j = null;
    try { j = await r.json(); } catch (e) { /* sin cuerpo JSON */ }
    if (!r.ok) {
      const err = new Error((j && j.error) || `Error ${r.status} del servidor.`);
      err.status = r.status; err.data = j;
      if (r.status === 401) this.locked = true;
      throw err;
    }
    return j;
  },
  async login(key) {
    await this.req('POST', 'api/login', { key });
    this.locked = false;
  },
  /* Pide la clave del servidor. Devuelve true si ha entrado */
  askKey() {
    return new Promise(res => {
      const m = UI.modal(`<h2>Clave del servidor</h2><div class="msgBody">Este servidor pide una clave para guardar partidas y crear partidas en línea. Pídesela a quien lo gestiona.
        <div class="pRow"><input type="password" id="nkKey" class="wide" autocomplete="current-password" placeholder="clave"></div><div class="muted small" id="nkErr"></div></div>
        <div class="btnRow"><button class="primary" data-i="ok">Entrar</button><button data-i="no">Ahora no</button></div>`,
      { cls: 'small', onClose: v => res(!!v) });
      const inp = m.box.querySelector('#nkKey'), err = m.box.querySelector('#nkErr');
      const go = async () => {
        try { await this.login(inp.value); m.close(true); } catch (e) { err.textContent = e.message; inp.select(); }
      };
      m.box.querySelector('[data-i=ok]').onclick = go;
      m.box.querySelector('[data-i=no]').onclick = () => m.close(false);
      inp.onkeydown = e => { if (e.key === 'Enter') go(); };
      inp.focus();
    });
  },
  copy(text, input) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => false);
    if (input) { input.select(); try { return Promise.resolve(document.execCommand('copy')); } catch (e) { /* nada */ } }
    return Promise.resolve(false);
  },
};

const Saves = {
  MAX_LOCAL_AUTO: 3,
  last: null,          // última partida autoguardada (texto), para no repetir
  force: false,        // el primer autoguardado tras cargar o empezar puede «retroceder» el de esa partida
  fresh: false,        // partida recién empezada: se autoguarda ya, sin esperar al primer «Fin de turno»
  staleWarned: false,

  /* Ficha que acompaña a cada partida guardada (para los listados) */
  info() {
    return {
      date: Game.dateStr(), day: G.day, w: G.w, h: G.h, cur: G.cur, diff: G.settings && G.settings.difficulty,
      viewer: Game.viewer,
      players: G.players.map(p => ({ name: p.name, color: p.color, fac: p.fac, type: p.type, alive: p.alive })),
    };
  },
  body(kind, name, json, extra) {
    const head = JSON.stringify(Object.assign({ kind, name, gid: G.gid, turnNo: G.turnNo || 0, info: this.info() }, extra));
    return head.slice(0, -1) + ',"state":' + json + '}';
  },
  /* Partida nueva o cargada: el siguiente autoguardado manda */
  begin(fresh) { this.last = null; this.force = true; this.staleWarned = false; this.fresh = !!fresh; },

  /* ---- copia local (localStorage) ---- */
  localIndex() {
    try { const a = JSON.parse(localStorage.getItem('ryh_saves') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  },
  localPut(kind, name, json, force) {
    const idx = this.localIndex();
    let id;
    if (kind === 'auto') {
      id = 'auto-' + G.gid;
      const prev = idx.find(m => m.id === id);
      if (prev && !force && prev.turnNo > (G.turnNo || 0)) { const e = new Error('stale'); e.status = 409; e.data = { error: 'stale' }; throw e; }
    } else {
      const prev = idx.find(m => m.kind === 'manual' && m.name.toLowerCase() === name.toLowerCase());
      id = prev ? prev.id : 'save-' + Game.newId();
    }
    const meta = { id, kind, name, gid: G.gid, turnNo: G.turnNo || 0, info: this.info(), when: Date.now(), size: json.length, src: 'local' };
    let list = [meta].concat(idx.filter(m => m.id !== id));
    // pocos autoguardados en el navegador: el espacio es limitado (unos 5 MB)
    const autos = list.filter(m => m.kind === 'auto');
    for (const m of autos.slice(this.MAX_LOCAL_AUTO)) { localStorage.removeItem('ryh_s_' + m.id); list = list.filter(x => x !== m); }
    const write = () => { localStorage.setItem('ryh_s_' + id, json); localStorage.setItem('ryh_saves', JSON.stringify(list)); };
    try { write(); } catch (e) {
      // sin espacio: se sacrifican los autoguardados de otras partidas
      for (const m of list.filter(x => x.kind === 'auto' && x.id !== id)) { localStorage.removeItem('ryh_s_' + m.id); list = list.filter(x => x !== m); }
      try { write(); } catch (e2) { throw new Error('No queda espacio en el navegador: borra alguna partida guardada.'); }
    }
    return meta;
  },
  localList() {
    const out = this.localIndex().map(m => Object.assign({}, m, { src: 'local' }));
    // las dos ranuras de la versión anterior del juego
    for (const k of ['manual', 'auto']) {
      let meta = null;
      try { meta = localStorage.getItem('ryh_' + k) && JSON.parse(localStorage.getItem('ryh_' + k + '_meta') || '{}'); } catch (e) { meta = null; }
      if (meta) out.push({ id: 'legacy-' + k, kind: k, name: k === 'auto' ? 'Autoguardado (versión anterior)' : 'Partida guardada (versión anterior)', info: { date: meta.day, w: meta.w }, whenText: meta.when, when: 0, src: 'legacy' });
    }
    return out;
  },
  localGet(m) {
    const s = localStorage.getItem(m.src === 'legacy' ? 'ryh_' + m.id.slice(7) : 'ryh_s_' + m.id);
    if (!s) throw new Error('La partida guardada ya no está.');
    return JSON.parse(s);
  },
  localDel(m) {
    if (m.src === 'legacy') { const k = 'ryh_' + m.id.slice(7); localStorage.removeItem(k); localStorage.removeItem(k + '_meta'); return; }
    localStorage.removeItem('ryh_s_' + m.id);
    localStorage.setItem('ryh_saves', JSON.stringify(this.localIndex().filter(x => x.id !== m.id)));
  },

  /* ---- interfaz común ---- */
  async list() {
    let server = [], err = null;
    if (Net.usable) {
      try { server = (await Net.req('GET', 'api/saves')).saves.map(m => Object.assign(m, { src: 'server' })); } catch (e) { err = e; }
    }
    const all = server.concat(this.localList()).sort((a, b) => b.when - a.when);
    return { saves: all, error: err };
  },
  async get(m) {
    if (m.src === 'server') return (await Net.req('GET', 'api/saves/' + m.id)).state;
    return this.localGet(m);
  },
  async del(m) {
    if (m.src === 'server') return Net.req('DELETE', 'api/saves/' + m.id);
    return this.localDel(m);
  },
  async save(name) {
    const json = JSON.stringify(G);
    if (Net.usable) return (await Net.req('POST', 'api/saves', this.body('manual', name, json))).save;
    return this.localPut('manual', name, json);
  },
  /* Autoguardado de la partida en curso, uno por partida: al pulsar «Fin de turno» (y al empezarla).
     Guarda siempre el último final de turno, nunca lo que pasa a mitad de turno: si un combate sale mal,
     cargarlo devuelve al final del turno anterior */
  async auto(opts) {
    opts = opts || {};
    if (!G || G.over || G.online || UI.inMenu || !G.gid) return;
    this.fresh = false;
    const json = JSON.stringify(G);
    if (json === this.last) return;
    const force = this.force;
    try {
      if (Net.usable) await Net.req('POST', 'api/saves', this.body('auto', 'Autoguardado', json, force ? { force: true } : null), { keepalive: opts.keepalive, timeout: 20000 });
      else this.localPut('auto', 'Autoguardado', json, force);
      this.last = json; this.force = false;
    } catch (e) {
      if (e.status === 409 && e.data && e.data.error === 'stale') {
        // otra pestaña ha seguido jugando esta misma partida: esta no pisa su autoguardado
        if (!this.staleWarned) { this.staleWarned = true; UI.feed('Esta partida va más adelantada en otra ventana: su autoguardado no se sobrescribe desde aquí.'); }
        this.last = json;
      } else if (!opts.keepalive) console.warn('Autoguardado', e.message);
    }
  },

  /* ---- ventanas ---- */
  whenText(m) {
    if (m.whenText) return m.whenText;
    if (!m.when) return '';
    const d = new Date(m.when), now = new Date();
    const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return 'hoy, ' + hm;
    if (d.toDateString() === new Date(now - 864e5).toDateString()) return 'ayer, ' + hm;
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }) + ', ' + hm;
  },
  playersHtml(info) {
    if (!info || !info.players) return '';
    return info.players.map((p, i) => `<span class="sPl ${p.alive === false ? 'dead' : ''}" data-tip="${U.esc(p.name)} · ${U.esc(D.FACTIONS[p.fac] ? D.FACTIONS[p.fac].name : '')} · ${p.type === 'human' ? 'humano' : 'IA'}${i === info.viewer ? ' (tú)' : ''}"><span class="pdot" style="background:${p.color}"></span>${p.type === 'human' ? '<b>H</b>' : 'IA'}</span>`).join('');
  },
  rowHtml(m, i) {
    const inf = m.info || {};
    const where = m.src === 'server' ? '' : `<span class="tag" data-tip="Guardada en este navegador, no en el servidor">navegador</span>`;
    return `<div class="saveRow" data-i="${i}">
      <span class="tag ${m.kind === 'auto' ? 'auto' : ''}"${m.kind === 'auto' ? ' data-tip="Se guarda al pulsar «Fin de turno»: es el final de tu último turno"' : ''}>${m.kind === 'auto' ? 'Auto' : 'Guardada'}</span>${where}
      <div class="sMain"><b>${U.esc(m.name)}</b><div class="muted small">${U.esc(inf.date || '')}${inf.w ? ` · mapa ${inf.w}×${inf.h || inf.w}` : ''} · ${U.esc(this.whenText(m))}</div></div>
      <div class="sPls">${this.playersHtml(inf)}</div>
      <button class="mini primary" data-act="load">Cargar</button><button class="mini" data-act="del" data-tip="Borrar">✕</button></div>`;
  },
  /* Lista de partidas guardadas, en una ventana. inGame: avisa de que se deja la partida actual */
  dialog(inGame) {
    const m = UI.modal(`<h2>Partidas guardadas</h2><div class="msgBody">${this.listHtml()}</div>
      <div class="btnRow"><button data-i="close">Cerrar</button></div>`, { cls: 'wide savesModal' });
    m.box.querySelector('[data-i=close]').onclick = () => m.close();
    this.mount(m.box, inGame, () => m.close());
  },
  listHtml() {
    return `<div id="svWhere" class="muted small"></div><div id="svList" class="saveList"><div class="muted">Cargando…</div></div>
      <details class="svCode"><summary>Usar estas partidas en otro navegador</summary><div id="svCodeBox"></div></details>`;
  },
  /* La lista dentro de root (una ventana o la pantalla «Cargar partida»). done: se llama al cargar una */
  mount(root, inGame, done) {
    const m = { box: root, close: () => { if (done) done(); } };
    const render = async () => {
      if (Net.server && Net.locked) {
        m.box.querySelector('#svWhere').innerHTML = `El servidor pide una clave para ver sus partidas guardadas. <button class="mini" id="svKey">Introducir la clave</button>`;
        m.box.querySelector('#svKey').onclick = async () => { if (await Net.askKey()) render(); };
      } else m.box.querySelector('#svWhere').textContent = Net.server ? 'Guardadas en el servidor (las de este navegador también aparecen aquí).' : 'Guardadas en este navegador. Con el servidor del juego se guardarían en él.';
      const { saves, error } = await this.list();
      const box = m.box.querySelector('#svList');
      if (!box.isConnected) return;
      box.innerHTML = (error ? `<div class="warn">No se pudo leer el servidor: ${U.esc(error.message)}</div>` : '')
        + (saves.length ? saves.map((s, i) => this.rowHtml(s, i)).join('') : '<div class="muted">No hay partidas guardadas.</div>');
      box.onclick = async e => {
        const b = e.target.closest('[data-act]'), row = e.target.closest('[data-i]');
        if (!b || !row) return;
        const s = saves[+row.dataset.i];
        if (b.dataset.act === 'del') {
          if (await UI.msg('Borrar', `¿Borrar <b>${U.esc(s.name)}</b> (${U.esc((s.info && s.info.date) || '')})? No se puede deshacer.`, ['Borrar', 'Cancelar']) !== 0) return;
          try { await this.del(s); } catch (er) { UI.msg('Error', U.esc(er.message)); }
          render();
        } else if (b.dataset.act === 'load') {
          if (inGame && G && !G.over && await UI.msg('Cargar partida', G.online ? 'Saldrás de la partida en línea (puedes volver desde el menú). ¿Continuar?' : 'Se perderá lo que no esté guardado de la partida actual. ¿Continuar?', ['Cargar', 'Cancelar']) !== 0) return;
          let st;
          try { st = await this.get(s); } catch (er) { return UI.msg('Error', 'No se pudo cargar: ' + U.esc(er.message)); }
          m.close();
          UI.loadState(st);
        }
      };
      const code = m.box.querySelector('#svCodeBox');
      code.innerHTML = Net.server
        ? `<div class="small">Las partidas del servidor van unidas a este código. Escríbelo en otro navegador (o en otro dispositivo) para ver allí las mismas partidas.</div>
           <div class="pRow"><input id="svCode" value="${U.esc(Net.cid)}" readonly size="20"><button class="mini" id="svCopy">Copiar</button><input id="svNew" placeholder="código de otro navegador" size="20"><button class="mini" id="svUse">Usar</button></div>`
        : '<div class="small muted">Sin servidor, cada navegador guarda sus propias partidas.</div>';
      if (Net.server) {
        code.querySelector('#svCopy').onclick = () => Net.copy(Net.cid, code.querySelector('#svCode')).then(ok => UI.feed(ok ? 'Código copiado.' : 'Selecciónalo y cópialo a mano.'));
        code.querySelector('#svUse').onclick = () => {
          const v = code.querySelector('#svNew').value.trim();
          if (!/^[A-Za-z0-9_-]{8,64}$/.test(v)) return UI.msg('Código', 'Ese código no es válido.');
          Net.cid = Net.clientId(v);
          render();
        };
      }
    };
    render();
  },
  /* Guardar con nombre */
  saveDialog() {
    const me = G.players[Game.viewer] || G.players[G.cur];
    const def = `${D.FACTIONS[me.fac].name} · ${Game.dateStr()}`;
    const m = UI.modal(`<h2>Guardar partida</h2><div class="msgBody"><div class="pRow"><input id="svName" class="wide" maxlength="60" value="${U.esc(def)}"></div>
      <div class="muted small">${Net.usable ? 'Se guarda en el servidor.' : Net.server ? 'El servidor pide clave: se guarda en este navegador.' : 'Se guarda en este navegador.'} Con un nombre que ya existe, se sobrescribe.</div>
      <div id="svNames" class="svNames"></div></div>
      <div class="btnRow"><button class="primary" data-i="ok">Guardar</button><button data-i="no">Cancelar</button></div>`, { cls: 'small' });
    const inp = m.box.querySelector('#svName');
    const go = async () => {
      const name = inp.value.replace(/\s+/g, ' ').trim();
      if (!name) return inp.focus();
      m.box.querySelector('[data-i=ok]').disabled = true;
      try { await this.save(name); m.close(); UI.feed(`Partida guardada: ${name}.`); } catch (e) { m.box.querySelector('[data-i=ok]').disabled = false; UI.msg('Error', 'No se pudo guardar: ' + U.esc(e.message)); }
    };
    m.box.querySelector('[data-i=ok]').onclick = go;
    m.box.querySelector('[data-i=no]').onclick = () => m.close();
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
    inp.select();
    // nombres ya usados por esta misma partida: un clic para sobrescribir
    this.list().then(({ saves }) => {
      const mine = saves.filter(s => s.kind === 'manual' && s.gid === G.gid).slice(0, 6);
      const box = m.box.querySelector('#svNames');
      if (!box || !mine.length) return;
      box.innerHTML = '<div class="muted small">Sobrescribir:</div>' + mine.map(s => `<button class="mini" data-n="${U.esc(s.name)}">${U.esc(s.name)}</button>`).join('');
      box.onclick = e => { const b = e.target.closest('[data-n]'); if (b) { inp.value = b.dataset.n; inp.focus(); } };
    });
  },
};
