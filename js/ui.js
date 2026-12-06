'use strict';
/* Interfaz de usuario: paneles, ventanas modales, menús y entrada */
const UI = {
  sel: null,
  path: null,
  pathKey: null,
  prefs: { grid: false, cbFast: false, cbConfirm: true, anim: true },
  modalStack: [],
  inMenu: true,

  init() {
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem('ryh_prefs') || '{}')); } catch (e) { /* sin preferencias */ }
    if (R.ZOOMS.includes(this.prefs.zoom)) { R.PX = this.prefs.zoom; R.TS = R.AT * R.PX; }
    Art.setAnim(this.prefs.anim !== false);
    const $ = id => document.getElementById(id);
    this.el = {
      app: $('app'), menu: $('menu'), res: $('resBar'), date: $('dateBar'), sel: $('selPanel'),
      heroList: $('heroList'), castleList: $('castleList'), feed: $('feed'), ai: $('aiBanner'),
      tip: $('tooltip'), modals: $('modals'), map: $('map'), mini: $('minimap'), combat: $('combat'),
    };
    $('btnEnd').onclick = () => this.endTurn();
    $('btnNext').onclick = () => this.nextHero();
    $('btnHero').onclick = () => { const h = this.selHero(); if (h && this.canAct()) this.openHero(h); };
    $('btnSpells').onclick = () => { const h = this.selHero(); if (h && this.canAct()) this.spellbook(h); };
    $('btnMove').onclick = () => this.doMove();
    $('btnSave').onclick = () => { if (G && G.online && Online.id) Online.saveNow(); else if (this.canAct()) Saves.saveDialog(); };
    $('btnLoad').onclick = () => { if (G && !Game.aiTurn && !Game.busy && !this.modalOpen() && !this.combatOpen()) Saves.dialog(true); };
    $('btnMenu').onclick = () => this.showMenu();
    this.el.heroList.onclick = e => {
      const r = e.target.closest('[data-hero]');
      if (!r) return;
      const h = Game.hero(+r.dataset.hero);
      if (!h) return;
      if (this.selHero() === h && this.canAct()) { this.openHero(h); return; }
      this.select('hero', h.id); R.centerOn(h.x, h.y);
    };
    this.el.castleList.onclick = e => {
      const r = e.target.closest('[data-castle]');
      if (!r) return;
      const c = Game.obj(+r.dataset.castle);
      if (!c) return;
      R.centerOn(c.x, c.y);
      if (this.canAct()) this.openCastle(c);
    };
    this.el.sel.onclick = e => {
      const a = e.target.closest('[data-act]');
      if (!a || !this.canAct()) return;
      const h = this.selHero();
      if (a.dataset.act === 'hero' && h) this.openHero(h);
    };
    this.icons(document);
    this.bindMap();
    this.bindTooltips();
    this.bindKeys();
    this.showMenu();
  },
  /* Sustituye los marcadores <i data-icon> por sprites pixel art */
  icons(root) {
    root.querySelectorAll('i[data-icon]').forEach(el => { el.outerHTML = Art.uiImg(el.dataset.icon, 2); });
  },
  savePrefs() { try { localStorage.setItem('ryh_prefs', JSON.stringify(this.prefs)); } catch (e) { /* ignorar */ } },

  /* ---------- Estado ---------- */
  modalOpen() { return this.modalStack.length > 0; },
  closeModals() { while (this.modalStack.length) this.modalStack[0].close(); },
  /* En una partida en línea, «Guardar» explica que se guarda sola en el servidor (y sube lo pendiente) */
  netMode(on) {
    const b = document.getElementById('btnSave');
    if (b) b.dataset.tip = on ? 'La partida en línea se guarda sola en el servidor: se puede dejar y seguir otro día' : 'Guardar la partida con un nombre';
    Online.renderChip();
  },
  combatOpen() { return !this.el.combat.classList.contains('hidden'); },
  canAct() {
    return G && !G.over && !this.inMenu && !Game.busy && !Game.aiTurn && Game.isHuman(G.cur) && !this.modalOpen() && !this.combatOpen();
  },
  viewerP() { return G && G.players[Game.viewer]; },
  selHero() {
    if (!G || !this.sel || this.sel.type !== 'hero') return null;
    const h = Game.hero(this.sel.id);
    return h && h.owner === Game.viewer ? h : null;
  },
  select(type, id) {
    this.sel = { type, id };
    this.path = null; this.pathKey = null;
    const h = this.selHero();
    if (h && h.dest) {
      this.path = Game.pathTo(h, h.dest.x, h.dest.y);
      this.pathKey = h.dest.key || (h.dest.x + ',' + h.dest.y);
      if (!this.path) h.dest = null;
    }
    this.refresh();
  },
  clearPath() {
    const h = this.selHero();
    if (h) h.dest = null;
    this.path = null; this.pathKey = null; R.dirty = true; this.renderSide();
  },
  onHeroGone(h) {
    if (this.sel && this.sel.type === 'hero' && this.sel.id === h.id) { this.sel = null; this.path = null; }
  },

  /* ---------- Paneles ---------- */
  refresh() {
    if (!G || this.inMenu) return;
    this.renderTop();
    this.renderSide();
    R.dirty = true;
    this.refreshHover();
  },
  renderTop() {
    const p = this.viewerP();
    if (!p) return;
    const inc = Game.income(p.idx);
    this.el.res.innerHTML = D.RES.map(k =>
      `<span class="res" data-tip="${D.RES_NAME[k]}: +${U.fmt(inc[k])} al día">${Art.resImg(k, 2)}${U.fmt(p.res[k])}</span>`).join('');
    this.el.date.innerHTML = `<span class="pdot" style="background:${p.color}"></span>${U.esc(p.name)} · ${Game.dateStr()}`;
  },
  heroCard(h) {
    const max = Game.maxMove(h), mm = Game.maxMana(h);
    const stats = ['att', 'def', 'int', 'pow'].map(k => {
      const b = Game.bonus(h)[k];
      return `<span data-tip="<b>${D.STAT_NAME[k]}</b>: ${h[k]}${b ? ` (+${b} artefactos)` : ''}<br>${D.STAT_DESC[k]}">${Art.statImg(k, 2)} ${Game.stat(h, k)}</span>`;
    }).join('');
    return `<div class="heroCard">
      <div class="hcTop"><div class="portrait" style="border-color:${Game.ownerColor(h.owner)}">${Art.ptImg(h, 3)}</div>
        <div class="hcName"><div class="hName">${U.esc(h.name)}</div><div class="muted">${Game.heroClass(h)} · Nivel ${h.level}</div>${h.garrison ? `<div class="small" style="color:var(--gold2)">${Art.statImg('def', 1)} En la guarnición de ${U.esc(Game.obj(h.garrison).name)}</div>` : ''}</div>
        <button class="mini" data-act="hero" data-tip="Ficha del héroe">${Art.uiImg('art_pergamino', 2)}</button></div>
      <div class="stats4">${stats}</div>
      <div class="bar mana"><div style="width:${mm ? Math.min(100, h.mana / mm * 100) : 0}%"></div><span>Maná ${h.mana}/${mm}</span></div>
      <div class="bar move"><div style="width:${Math.min(100, h.move / max * 100)}%"></div><span>Movimiento ${h.move}/${max}</span></div>
      <div class="miniArmy">${h.army.map(s => s ? `<div class="mslot" data-tip="${U.esc(D.creatureTip(s.cid))}">${Art.crImg(s.cid, 2)}<span class="n">${s.n}</span></div>` : '<div class="mslot empty"></div>').join('')}</div>
    </div>`;
  },
  renderSide() {
    if (!G) return;
    const p = this.viewerP();
    const h = this.selHero();
    if (h) this.el.sel.innerHTML = this.heroCard(h);
    else this.el.sel.innerHTML = '<div class="muted center">Selecciona un héroe o un castillo.</div>';
    const heroes = Game.heroesOf(p.idx);
    this.el.heroList.innerHTML = heroes.map(x => `<div class="hRow ${h === x ? 'sel' : ''}" data-hero="${x.id}">${Art.ptImg(x, 1, "rowPt")}<span class="nm">${U.esc(x.name)} <small class="muted">Nv ${x.level}</small>${x.garrison ? ` <span data-tip="En la guarnición de ${U.esc(Game.obj(x.garrison).name)}">${Art.statImg('def', 1)}</span>` : ''}</span><span class="mv"><i style="width:${Math.min(100, x.move / Game.maxMove(x) * 100)}%"></i></span></div>`).join('') || '<div class="muted">Sin héroes</div>';
    const cs = Game.castlesOf(p.idx);
    this.el.castleList.innerHTML = cs.map(c => {
      const av = c.avail.reduce((a, b) => a + b, 0);
      return `<div class="cRow" data-castle="${c.id}">${Art.img(Art.castle(c.fac, c.owner), 1, "cIcon")}<span class="nm">${U.esc(c.name)}</span>${!c.builtToday ? `<span data-tip="Puedes construir hoy">${Art.uiImg('ui_hammer', 2)}</span>` : ''}${av ? `<span class="muted" data-tip="Criaturas disponibles para reclutar">${Art.uiImg('ui_people', 1)}${av}</span>` : ''}</div>`;
    }).join('') || '<div class="muted">Sin castillos</div>';
    const act = this.canAct();
    document.getElementById('btnMove').disabled = !act || !this.path || !h;
    document.getElementById('btnEnd').disabled = !act;
    document.getElementById('btnHero').disabled = !act || !h;
    document.getElementById('btnSpells').disabled = !act || !h;
    document.getElementById('btnNext').disabled = !act;
  },
  feed(text) {
    if (!this.el) return;
    const d = document.createElement('div');
    d.className = 'feedItem';
    d.textContent = text;
    this.el.feed.appendChild(d);
    while (this.el.feed.children.length > 6) this.el.feed.firstChild.remove();
    setTimeout(() => d.classList.add('fade'), 6000);
    setTimeout(() => d.remove(), 7000);
  },

  /* ---------- Entrada en el mapa ---------- */
  bindMap() {
    const cv = this.el.map;
    let down = null;
    cv.addEventListener('mousedown', e => {
      if (e.button === 0 || e.button === 1) down = { x: e.clientX, y: e.clientY, cx: R.cam.x, cy: R.cam.y, drag: false, button: e.button };
    });
    window.addEventListener('mousemove', e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.drag && Math.hypot(dx, dy) > 6) down.drag = true;
      if (down.drag) { R.cam.x = down.cx - dx; R.cam.y = down.cy - dy; R.clampCam(); R.dirty = true; }
    });
    window.addEventListener('mouseup', e => {
      if (down && !down.drag && down.button === 0 && e.target === cv && G) {
        const r = cv.getBoundingClientRect();
        const t = this.targetAt(e.clientX - r.left, e.clientY - r.top);
        this.onMapClick(t.x, t.y, t.part);
      }
      const dragged = down && down.drag;
      down = null;
      if (dragged && e.target === cv) this.updateHover(e.clientX, e.clientY);
    });
    cv.addEventListener('mousemove', e => {
      if (!G || this.inMenu) return;
      this.updateHover(e.clientX, e.clientY, down && down.drag);
    });
    cv.addEventListener('mouseleave', () => { R.hover = null; R.dirty = true; this.hov = null; this.hideTip('map'); });
    cv.addEventListener('contextmenu', e => { e.preventDefault(); this.clearPath(); this.refreshHover(); });
    // Rueda: zoom alrededor del ratón (acumulando para que un panel táctil no salte niveles); horizontal o Mayús: desplazar
    let wheelAcc = 0, wheelAt = 0;
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      if (!G || this.inMenu) return;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { R.pan(e.deltaX || e.deltaY, 0); return; }
      const now = performance.now();
      if (now - wheelAt > 400) wheelAcc = 0;
      wheelAt = now;
      wheelAcc += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      if (Math.abs(wheelAcc) < 60) return;
      const r = cv.getBoundingClientRect();
      this.zoom(wheelAcc < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top);
      wheelAcc = 0;
    }, { passive: false });
    document.getElementById('btnZoomIn').onclick = () => this.zoom(1);
    document.getElementById('btnZoomOut').onclick = () => this.zoom(-1);
    const mini = this.el.mini;
    let mdown = false;
    const miniGo = e => {
      if (!G) return;
      const r = mini.getBoundingClientRect();
      const s = r.width / Math.max(G.w, G.h);
      R.centerOn(Math.floor((e.clientX - r.left) / s), Math.floor((e.clientY - r.top) / s));
    };
    mini.addEventListener('mousedown', e => { mdown = true; miniGo(e); });
    window.addEventListener('mousemove', e => { if (mdown) miniGo(e); });
    window.addEventListener('mouseup', () => { mdown = false; });

    /* Desplazamiento suave: ratón en el borde de la ventana o flechas mantenidas */
    const sc = this.scroll = { mx: -1, my: -1, inside: false, target: null, keys: {}, ramp: 0, last: 0 };
    window.addEventListener('mousemove', e => { sc.mx = e.clientX; sc.my = e.clientY; sc.inside = true; sc.target = e.target; });
    window.addEventListener('mouseout', e => { if (!e.relatedTarget) sc.inside = false; });
    window.addEventListener('blur', () => { sc.inside = false; sc.keys = {}; });
    const EDGE = 26, VMAX = 950;
    const tick = now => {
      requestAnimationFrame(tick);
      const dt = Math.min(0.05, sc.last ? (now - sc.last) / 1000 : 0);
      sc.last = now;
      let vx = 0, vy = 0;
      if (G && !this.inMenu && !this.modalOpen() && !this.combatOpen() && !R.heroAnim && !(down && down.drag) && !mdown) {
        const t = sc.target;
        const overUi = t && t.closest && t.closest('button, input, select, #minimap');
        if (sc.inside && !overUi && document.hasFocus()) {
          // 0 fuera de la franja, de 0,35 a 1 según se acerca al borde
          const f = d => d < EDGE ? 0.35 + 0.65 * (1 - Math.max(0, d) / EDGE) : 0;
          vx = f(window.innerWidth - 1 - sc.mx) - f(sc.mx);
          vy = f(window.innerHeight - 1 - sc.my) - f(sc.my);
        }
        const k = sc.keys;
        if (k.ArrowLeft) vx = -1; if (k.ArrowRight) vx = 1;
        if (k.ArrowUp) vy = -1; if (k.ArrowDown) vy = 1;
      }
      if (!vx && !vy) { sc.ramp = 0; return; }
      sc.ramp = Math.min(1, sc.ramp + dt / 0.28);
      const v = VMAX * (0.2 + 0.8 * sc.ramp * sc.ramp) * dt;
      const ox = R.cam.x, oy = R.cam.y;
      R.cam.x += vx * v; R.cam.y += vy * v;
      R.clampCam();
      if (R.cam.x === ox && R.cam.y === oy) return;
      R.dirty = true;
      this.hideTip('map');
      if (sc.target === cv) this.updateHover(sc.mx, sc.my, true);
    };
    requestAnimationFrame(tick);
  },
  zoom(dir, ax, ay) {
    if (!G || this.inMenu) return;
    const before = R.PX;
    if (R.zoomStep(dir, ax, ay) === before) return;
    this.prefs.zoom = R.PX; this.savePrefs();
    this.hideTip('map');
    const sc = this.scroll;
    if (sc && sc.target === this.el.map) this.updateHover(sc.mx, sc.my, true);
  },

  /* ---------- Qué hay bajo el ratón y qué pasará al hacer clic ---------- */
  /* Casilla objetivo de un punto del lienzo: el sprite visible (héroe u objeto) manda sobre la casilla;
     las casillas del edificio de un castillo apuntan a su puerta */
  targetAt(mx, my) {
    const p = R.pick(mx, my);
    if (p) return { x: p.x, y: p.y, part: p.h ? 'hero' : 'obj' };
    const t = R.screenToTile(mx, my);
    if (G && Game.inb(t.x, t.y)) {
      const c = Game.castleAt(t.x, t.y);
      if (c && (c.x !== t.x || c.y !== t.y) && Game.explored(Game.viewer, t.x, t.y)) return { x: c.x, y: c.y, part: 'obj' };
    }
    return t;
  },
  /* Ruta del héroe con el mapa de distancias en caché (se recalcula si algo cambia) */
  pathFor(h, x, y) {
    const key = `${h.id}|${h.x},${h.y}|${h.move}|${G.objects.length}|${G.heroes.map(e => e.x + ',' + e.y).join(';')}`;
    if (!this.djc || this.djc.key !== key || this.djc.G !== G) this.djc = { key, G, dj: Game.dijkstra(h) };
    return Game.pathTo(h, x, y, this.djc.dj);
  },
  /* Acción de un clic izquierdo en (x, y): { kind, label, path?, h?, c? } */
  mapAction(x, y, part) {
    if (!G || !Game.inb(x, y) || !Game.explored(Game.viewer, x, y)) return null;
    const me = Game.viewer, sel0 = this.selHero(), sel = sel0 && !sel0.garrison ? sel0 : null;
    const hh = Game.heroAt(x, y), o = Game.objAt(x, y);
    const castle = o && o.type === 'castle' && o.owner === me ? o : null;
    // castillo propio: el edificio abre el castillo si ya hay un héroe tuyo en la puerta
    if (castle && hh && hh.owner === me && (hh === sel || part === 'obj')) return { kind: 'castle', c: castle, label: `Entrar en ${castle.name}` };
    if (hh && hh.owner === me) {
      if (hh === sel) return { kind: 'sheet', h: hh, label: `Ficha de ${hh.name}` };
      if (!sel) return { kind: 'select', h: hh, label: `Seleccionar a ${hh.name}` };
      if (U.cheb(sel.x, sel.y, x, y) === 1) return { kind: 'exchange', h: hh, label: `Reunirte con ${hh.name}` };
      const path = this.pathFor(sel, x, y);
      return path ? { kind: 'meet', h: hh, path, label: `Ir a reunirte con ${hh.name}` } : { kind: 'select', h: hh, label: `Seleccionar a ${hh.name}` };
    }
    if (castle && !hh) {
      const path = sel && this.pathFor(sel, x, y);
      return path ? { kind: 'goCastle', c: castle, path, label: `Ir a ${castle.name}` } : { kind: 'castle', c: castle, label: `Entrar en ${castle.name}` };
    }
    if (!sel) return null;
    const path = this.pathFor(sel, x, y);
    if (!path) return { kind: 'blocked', label: 'No hay camino hasta allí' };
    const last = path[path.length - 1];
    if (last.combat) {
      let what = '';
      if (hh) what = hh.name;
      else if (o && o.type === 'monster') what = D.CR[o.cid].name;
      else if (o && o.type === 'castle') what = o.name;
      else if (o && Game.guardOf(o)) return { kind: 'attack', path, label: `Atacar: ${D.CR[Game.guardOf(o).cid].name} y después ${this.visitLabel(o).toLowerCase()}` };
      else { const gm = Game.guardMap().get(Game.idx(last.x, last.y)); if (gm) what = D.CR[gm.cid].name; }
      return { kind: 'attack', path, label: o && o.type === 'castle' ? `Asediar ${what}` : `Atacar${what ? ': ' + what : ''}` };
    }
    if (last.interact) return { kind: 'visit', path, label: this.visitLabel(o) };
    return { kind: 'move', path, label: 'Mover aquí' };
  },
  visitLabel(o) {
    if (!o) return 'Visitar';
    switch (o.type) {
      case 'res': return `Recoger ${D.RES_NAME[o.res].toLowerCase()}`;
      case 'urn': return 'Abrir la urna';
      case 'chest': return 'Abrir el cofre';
      case 'art': return `Recoger: ${D.ARTIFACTS[o.art].name}`;
      case 'mine': return `${o.owner === Game.viewer ? 'Visitar' : 'Conquistar'}: ${D.MINES[o.kind].name}`;
      case 'site': return `Visitar: ${D.SITES[o.kind].name}`;
      case 'dwelling': return 'Reclutar en el campamento';
      case 'campfire': return 'Registrar la hoguera';
      case 'wagon': return 'Registrar el carro';
      case 'remains': return 'Registrar los restos';
      case 'bank': return o.looted ? `Visitar: ${D.BANKS[o.kind].name}` : `Saquear: ${D.BANKS[o.kind].name}`;
      default: return 'Visitar';
    }
  },
  DBL: 340,
  CURSOR: { move: 'cur_boot', meet: 'cur_swap', exchange: 'cur_swap', select: 'cur_crown', sheet: 'cur_info', castle: 'cur_tower', goCastle: 'cur_tower', visit: 'mk_hand', attack: 'cur_sword' },
  actionHtml(a, key) {
    const planned = this.path && this.pathKey === key;
    let s = `<div class="tipAct"><b>${U.esc(a.label)}</b>`;
    if (a.path) {
      const d = a.path[a.path.length - 1].day;
      s += ` <span class="muted">· ${d === 0 ? 'llega hoy' : d === 1 ? 'llega mañana' : `llega en ${d} días`}</span>`;
    }
    let how = '';
    switch (a.kind) {
      case 'sheet': how = 'Clic: ver su ficha'; break;
      case 'select': how = 'Clic: seleccionarlo · doble clic: su ficha'; break;
      case 'castle': how = 'Clic: abrir el castillo'; break;
      case 'exchange': how = 'Clic: intercambiar tropas y artefactos · doble clic: su ficha'; break;
      case 'blocked': break;
      default:
        if (planned) how = 'Clic: ¡en marcha!';
        else if (a.kind === 'goCastle' && a.path.length === 1 && a.path[0].day === 0) how = 'Clic: entrar';
        else how = 'Clic: ver la ruta · otro clic: ir';
        if (!planned && a.kind === 'meet') how += ' · doble clic: su ficha';
        if (!planned && a.kind === 'goCastle') how += ' · doble clic: abrir el castillo';
    }
    return s + (how ? `<div class="tipHow">${how}</div>` : '') + '</div>';
  },
  /* Actualiza el recuadro, el cursor y la información del punto (clientX, clientY) */
  updateHover(cx, cy, noTip) {
    if (!G || this.inMenu) return;
    const cv = this.el.map, r = cv.getBoundingClientRect();
    this.mouse = { x: cx, y: cy };
    const t = this.targetAt(cx - r.left, cy - r.top);
    const key = t.x + ',' + t.y;
    const stamp = `${key}|${t.part || ''}|${this.hovStamp || 0}|${this.canAct()}`;
    let hv = this.hov;
    if (!hv || hv.stamp !== stamp) {
      const a = this.canAct() ? this.mapAction(t.x, t.y, t.part) : null;
      const info = this.mapTip(t.x, t.y);
      hv = this.hov = { stamp, a, html: info ? info + (a ? this.actionHtml(a, key) : '') : null };
      const c = a && (a.kind === 'castle' || a.kind === 'goCastle') ? a.c : null;
      const col = !a ? '#fff2b8' : a.kind === 'attack' ? '#ff7a6a' : a.kind === 'blocked' ? '#a09cb0' : a.kind === 'move' ? '#fff2b8' : '#ffd84a';
      R.hover = c ? { x: c.x - 1, y: c.y - 1, w: 3, h: 2, col } : { x: t.x, y: t.y, col };
      R.dirty = true;
      const cur = !a ? 'default' : a.kind === 'blocked' ? 'not-allowed' : Art.cursor(this.CURSOR[a.kind]);
      if (cv.style.cursor !== cur) cv.style.cursor = cur;
    }
    if (hv.html && !noTip) this.showTip(hv.html, cx, cy, 'map'); else this.hideTip('map');
  },
  refreshHover() {
    this.hovStamp = (this.hovStamp || 0) + 1;
    const sc = this.scroll;
    if (this.mouse && sc && sc.target === this.el.map && sc.inside) this.updateHover(this.mouse.x, this.mouse.y, this.tipSrc !== 'map');
  },
  async onMapClick(tx, ty, part) {
    if (!this.canAct()) return;
    const a = this.mapAction(tx, ty, part);
    if (!a) return;
    const sel = this.selHero(), key = tx + ',' + ty, now = performance.now();
    const lc = this.lastClick;
    this.lastClick = { key, t: now, dbl: null };
    // doble clic sobre un héroe propio: su ficha; sobre un castillo propio: abrirlo (se deshace la ruta del primer clic)
    if (lc && lc.key === key && now - lc.t < this.DBL && lc.dbl) {
      this.lastClick = null;
      if (this.pendingEx) { clearTimeout(this.pendingEx); this.pendingEx = null; }
      if (lc.path !== undefined) {
        if (lc.sel && G.heroes.includes(lc.sel)) lc.sel.dest = lc.dest;
        this.path = lc.path; this.pathKey = lc.pathKey;
      }
      const hh = Game.heroAt(tx, ty), c = Game.objAt(tx, ty);
      if (lc.dbl === 'hero' && hh) { this.select('hero', hh.id); this.openHero(hh); }
      else if (lc.dbl === 'castle' && c && c.type === 'castle') { this.refresh(); this.openCastle(c); }
      else this.refresh();
      return;
    }
    switch (a.kind) {
      case 'sheet': this.openHero(a.h); return;
      case 'castle': this.openCastle(a.c); return;
      case 'select': this.select('hero', a.h.id); this.lastClick.dbl = 'hero'; return;
      case 'exchange':
        // se espera un instante por si es un doble clic (que abre su ficha)
        this.lastClick.dbl = 'hero';
        this.pendingEx = setTimeout(async () => {
          this.pendingEx = null;
          if (!this.canAct() || !G.heroes.includes(sel) || !G.heroes.includes(a.h)) return;
          await this.exchange(sel, a.h); this.refresh();
        }, this.DBL);
        return;
      case 'blocked':
        this.path = null; this.pathKey = null; if (sel) sel.dest = null;
        this.feed('No hay camino hasta allí.'); this.refresh(); return;
    }
    if (this.path && this.pathKey === key) { this.doMove(); return; }
    const prev = { path: this.path, pathKey: this.pathKey, sel, dest: sel.dest };
    this.path = a.path; this.pathKey = key;
    sel.dest = { x: tx, y: ty };
    // el castillo propio de al lado se abre con un solo clic, como el intercambio con un héroe vecino
    if (a.kind === 'goCastle' && a.path.length === 1 && a.path[0].day === 0) { this.doMove(); return; }
    if (a.kind === 'meet' || a.kind === 'goCastle') Object.assign(this.lastClick, prev, { dbl: a.kind === 'meet' ? 'hero' : 'castle' });
    this.refresh();
  },
  async doMove() {
    const h = this.selHero();
    if (!h || !this.path || !this.canAct()) return;
    const steps = this.path;
    this.path = null;
    if (!steps.length || (steps[0].cost > h.move && !(steps[0].cost === 0 && h.move > 0))) {
      this.path = steps;
      this.feed('No te queda movimiento suficiente hoy.');
      return;
    }
    await Game.moveHero(h, steps);
    if (G.heroes.includes(h) && h.dest) {
      this.path = Game.pathTo(h, h.dest.x, h.dest.y);
      if (!this.path) h.dest = null;
    } else this.pathKey = null;
    this.refresh();
  },
  nextHero() {
    if (!G) return;
    const hs = Game.heroesOf(Game.viewer);
    if (!hs.length) return;
    const cur = this.selHero();
    const i = cur ? hs.indexOf(cur) : -1;
    for (let k = 1; k <= hs.length; k++) {
      const h = hs[(i + k) % hs.length];
      if ((h.move > 0 && !h.garrison) || k === hs.length) { this.select('hero', h.id); R.centerOn(h.x, h.y); return; }
    }
  },
  async endTurn() {
    if (!this.canAct()) return;
    this.path = null; this.pathKey = null;
    this.hideTip('map');
    await Game.endTurn();
  },
  bindKeys() {
    document.addEventListener('keyup', e => { if (this.scroll) delete this.scroll.keys[e.key]; });
    document.addEventListener('keydown', e => {
      if (this.inMenu || !G) return;
      if (this.modalOpen()) {
        const m = this.modalStack[this.modalStack.length - 1];
        if (e.key === 'Escape') { if (m.closable) m.close(); }
        else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && m.nav && e.target.tagName !== 'INPUT') { e.preventDefault(); this.hideTip(); m.nav(e.key === 'ArrowLeft' ? -1 : 1); }
        return;
      }
      if (this.combatOpen()) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      const k = e.key;
      if (k.startsWith('Arrow')) { e.preventDefault(); if (this.scroll) this.scroll.keys[k] = true; }
      else if (k === '+' || k === '=') this.zoom(1);
      else if (k === '-' || k === '_') this.zoom(-1);
      else if (!this.canAct()) return;
      else if (k === 'e' || k === 'E') this.endTurn();
      else if (k === 'n' || k === 'N') this.nextHero();
      else if (k === 'h' || k === 'H') { const h = this.selHero(); if (h) this.openHero(h); }
      else if (k === 'b' || k === 'B') { const h = this.selHero(); if (h) this.spellbook(h); }
      else if (k === ' ' || k === 'Enter') { e.preventDefault(); this.doMove(); }
      else if (k === 'Escape') { this.clearPath(); this.refreshHover(); }
      else if (k === 'c' || k === 'C') {
        // el castillo donde está el héroe; si no, los castillos por turnos
        const cs = Game.castlesOf(Game.viewer);
        if (!cs.length) return;
        const h = this.selHero();
        let c = h && cs.find(o => o.x === h.x && o.y === h.y);
        if (!c) { this.castleIdx = ((this.castleIdx ?? -1) + 1) % cs.length; c = cs[this.castleIdx]; }
        R.centerOn(c.x, c.y); this.openCastle(c);
      }
      else if (k === 'g' || k === 'G') { this.prefs.grid = !this.prefs.grid; this.savePrefs(); R.dirty = true; }
    });
  },

  /* ---------- Información emergente ---------- */
  bindTooltips() {
    document.addEventListener('mouseover', e => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t) this.showTip(t.dataset.tip, e.clientX, e.clientY, 'dom');
      else this.hideTip('dom');
    });
    document.addEventListener('mousemove', e => {
      if (this.tipSrc && !this.tipFixed) this.placeTip(e.clientX, e.clientY);
    });
  },
  showTip(html, x, y, src) {
    const t = this.el.tip;
    if (this.tipHtml !== html) { t.innerHTML = html; this.tipHtml = html; }
    this.tipSrc = src; this.tipFixed = false;
    t.classList.remove('hidden');
    this.placeTip(x, y);
  },
  /* Información fija junto a un rectángulo de pantalla (a la derecha si cabe, si no a la izquierda) */
  showTipAt(html, r, src, preferLeft) {
    const t = this.el.tip;
    if (this.tipHtml !== html) { t.innerHTML = html; this.tipHtml = html; }
    this.tipSrc = src; this.tipFixed = true;
    t.classList.remove('hidden');
    const w = t.offsetWidth, h = t.offsetHeight;
    const right = r.x + r.w + 10, left0 = r.x - w - 10;
    let left = preferLeft ? left0 : right;
    if (left + w > window.innerWidth - 6) left = left0;
    if (left < 4) left = right;
    t.style.left = Math.max(4, left) + 'px';
    t.style.top = U.clamp(r.y, 4, Math.max(4, window.innerHeight - h - 4)) + 'px';
  },
  placeTip(x, y) {
    const t = this.el.tip;
    const w = t.offsetWidth, h = t.offsetHeight;
    const off = this.tipSrc === 'map' ? 24 : 0;
    let left = x + 16 + off, top = y + 18 + off;
    if (left + w > window.innerWidth - 6) left = x - w - 12;
    if (top + h > window.innerHeight - 6) top = y - h - 12;
    t.style.left = Math.max(4, left) + 'px'; t.style.top = Math.max(4, top) + 'px';
  },
  hideTip(src) {
    if (src && this.tipSrc !== src) return;
    this.tipSrc = null; this.tipHtml = null; this.tipFixed = false;
    this.el.tip.classList.add('hidden');
  },
  myStrength() {
    const h = this.selHero();
    if (h) return Game.heroStr(h);
    const hs = Game.heroesOf(Game.viewer);
    return hs.length ? Math.max(...hs.map(x => Game.heroStr(x))) : 0;
  },
  threatHtml(str) {
    const [t, c] = Game.threat(this.myStrength(), str);
    return `Amenaza: <b style="color:${c}">${t}</b>`;
  },
  mapTip(x, y) {
    if (!Game.inb(x, y)) return null;
    const p = this.viewerP();
    if (!p || !Game.explored(p.idx, x, y)) return null;
    const i = Game.idx(x, y);
    const t = D.TERRAIN[G.terrain[i]];
    const o = Game.objAt(x, y), h = Game.heroAt(x, y);
    let s = '';
    if (h) {
      s = `<div class="tipHead">${Art.ptImg(h, 2)}<b>${U.esc(h.name)}</b></div> <span class="muted">(${Game.ownerName(h.owner)})</span><br>${Game.heroClass(h)} · Nivel ${h.level}`;
      if (h.owner === p.idx) s += `<br>${h.army.filter(Boolean).map(a => `<span class="aChip">${Art.crImg(a.cid, 1)}<b>${a.n}</b></span>`).join('')}`;
      else s += `<br>${this.threatHtml(Game.heroStr(h))}`;
      if (!o) return s;
      s += '<hr>';
    }
    if (o) {
      switch (o.type) {
        case 'castle':
          s += `<div class="tipHead">${Art.img(Art.castle(o.fac, o.owner), 1)}<b>${U.esc(o.name)}</b></div>${D.FACTIONS[o.fac].name} · <span style="color:${Game.ownerColor(o.owner)}">${Game.ownerName(o.owner)}</span>`;
          { const gh = Game.garrisonHero(o); if (gh) s += `<br>${Art.statImg('def', 1)} Guarnición: <b>${U.esc(gh.name)}</b> <span class="muted">(Nv ${gh.level})</span>`; }
          if (o.owner !== p.idx) s += `<br>${this.threatHtml(Game.castleStr(o))}`;
          break;
        case 'mine': {
          const m = D.MINES[o.kind];
          s += `<div class="tipHead">${Art.img(Art.mine(o.kind, o.owner), 2)}<b>${m.name}</b></div> <span class="muted">(${Game.ownerName(o.owner)})</span><br>+${m.amt} de ${D.RES_NAME[m.res].toLowerCase()} al día`;
          break;
        }
        case 'res': s += `<div class="tipHead">${Art.resImg(o.res, 2)}<b>${D.RES_NAME[o.res]}</b></div><br>Cantidad: ${o.amt}`; break;
        case 'urn': s += `<div class="tipHead">${Art.img(Art.spr('urn'), 2)}<b>Urna antigua</b></div>Contiene oro y algún recurso.`; break;
        case 'chest': s += `<div class="tipHead">${Art.img(Art.spr('chest'), 2)}<b>Cofre del tesoro</b></div>Oro o experiencia, tú eliges.`; break;
        case 'art': s += D.artTip(o.art); break;
        case 'monster': {
          const c = D.CR[o.cid];
          s += `<div class="tipHead">${Art.crImg(o.cid, 2)}<b>${c.name}</b></div>${D.countWord(o.n)}<br>${this.threatHtml(Game.monsterStr(o))}<br><span class="muted">${D.creatureTip(o.cid).split('<br>').slice(1).join('<br>')}</span>`;
          break;
        }
        case 'site': {
          const st = D.SITES[o.kind];
          s += `<div class="tipHead">${Art.img(Art.spr(st.spr || 'site_' + o.kind), 2)}<b>${st.name}</b></div>${st.desc}`;
          if (o.kind === 'shrine') s += `<br>Hechizo: ${Art.spellImg(o.spell, 1)} ${D.SPELLS[o.spell].name}`;
          const sh = this.selHero();
          if (sh && (st.stat || o.kind === 'tree' || o.kind === 'academy') && o.visited[sh.id]) s += '<br><i class="muted">Ya visitado por este héroe</i>';
          if (o.kind === 'windmill' && o.week === Math.floor((G.day - 1) / 7)) s += '<br><i class="muted">Ya ha repartido esta semana</i>';
          break;
        }
        case 'campfire': case 'wagon': case 'remains': {
          const P = D.PICKUPS[o.type];
          s += `<div class="tipHead">${Art.img(Art.spr(P.spr), 2)}<b>${P.name}</b></div>${P.desc}`;
          break;
        }
        case 'bank': {
          const B = D.BANKS[o.kind];
          s += `<div class="tipHead">${Art.img(Art.spr(B.spr), 2)}<b>${B.name}</b></div>${B.desc}`;
          if (o.looted) s += '<br><i class="muted">Saqueada: ya no queda nada</i>';
          else s += `<br>Guardianes: ${o.army.filter(Boolean).map(a => `<span class="aChip">${Art.crImg(a.cid, 1)}${D.countWord(a.n).toLowerCase()}</span>`).join('')}<br>${this.threatHtml(Game.armyValue(o.army))}`;
          break;
        }
        case 'dwelling': s += `<div class="tipHead">${Art.img(Art.spr('tent'), 2)}<b>Campamento</b></div><br>Recluta: ${D.CR[o.cid].name}<br>Disponibles: ${o.avail} · ${D.CR[o.cid].gold}${Art.resIcon('gold')} c/u`; break;
      }
      const gd = Game.guardOf(o);
      if (gd) s += `<br><span style="color:#ff8a7a">${Art.uiImg('ui_warn', 1)} Vigilado por ${D.CR[gd.cid].name} · ${D.countWord(gd.n).toLowerCase()}</span>`;
      return s;
    }
    s = `${t.name}${G.road[i] ? ' · camino' : ''}`;
    if (G.obst[i]) s += ' · <span class="muted">infranqueable</span>';
    else if (t.cost) s += ` <span class="muted">(coste ${G.road[i] ? D.ROAD_COST : t.cost})</span>`;
    const gm = Game.guardMap().get(i);
    if (gm) s += `<br><span style="color:#ff8a7a">${Art.uiImg('ui_warn', 1)} Vigilado por ${D.CR[gm.cid].name}</span>`;
    return s;
  },

  /* ---------- Ventanas modales ---------- */
  modal(html, opts) {
    opts = opts || {};
    const back = document.createElement('div');
    back.className = 'modalBack';
    const box = document.createElement('div');
    box.className = 'modal ' + (opts.cls || '');
    box.innerHTML = html;
    back.appendChild(box);
    this.el.modals.appendChild(back);
    this.hideTip();
    const m = {
      back, box, closable: opts.closable !== false,
      close: v => {
        if (!back.isConnected) return;
        back.remove();
        this.modalStack = this.modalStack.filter(x => x !== m);
        this.hideTip();
        if (opts.onClose) opts.onClose(v);
        this.refresh();
      },
    };
    this.modalStack.push(m);
    return m;
  },
  msg(title, html, buttons, closable) {
    buttons = buttons || ['Aceptar'];
    return new Promise(res => {
      const m = this.modal(`<h2>${title}</h2><div class="msgBody">${html}</div><div class="btnRow">${buttons.map((b, i) => `<button data-i="${i}" class="${i === 0 ? 'primary' : ''}">${b}</button>`).join('')}</div>`,
        { cls: 'small', closable: closable !== false, onClose: v => res(v === undefined ? buttons.length - 1 : v) });
      m.box.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => m.close(+b.dataset.i); });
      const first = m.box.querySelector('button.primary');
      if (first) first.focus();
    });
  },
  askNumber(title, max, initial) {
    return new Promise(res => {
      const m = this.modal(`<h2>${title}</h2><div class="msgBody center"><input type="range" min="1" max="${max}" value="${initial}" id="askR" class="wide"><div class="bigNum" id="askV">${initial}</div></div><div class="btnRow"><button class="primary" data-i="ok">Aceptar</button><button data-i="no">Cancelar</button></div>`,
        { cls: 'small', onClose: v => res(v) });
      const r = m.box.querySelector('#askR'), v = m.box.querySelector('#askV');
      r.oninput = () => { v.textContent = r.value; };
      m.box.querySelector('[data-i=ok]').onclick = () => m.close(+r.value);
      m.box.querySelector('[data-i=no]').onclick = () => m.close(null);
    });
  },

  /* ---------- Gestión de ejércitos ---------- */
  slotHtml(s, ri, i, sel) {
    const isSel = sel && sel.r === ri && sel.i === i;
    if (!s) return `<div class="slot empty ${isSel ? 'sel' : ''}" data-slot="${ri}:${i}"></div>`;
    return `<div class="slot ${isSel ? 'sel' : ''}" data-slot="${ri}:${i}" data-tip="${U.esc(D.creatureTip(s.cid, '<span class=muted>Clic: seleccionar/mover · Mayús+clic: dividir</span>'))}">${Art.crImg(s.cid, 2)}<span class="n">${s.n}</span></div>`;
  },
  armyRowsHtml(rows, state) {
    return rows.map((r, ri) => `<div class="armyRow">${r.port || `<div class="rowLabel">${r.label}</div>`}<div class="slots">${r.army ? r.army.map((s, i) => this.slotHtml(s, ri, i, state.sel)).join('') : '<div class="slot empty off"></div>'.repeat(7)}</div></div>`).join('');
  },
  async armyClick(rows, state, ri, i, shift) {
    const A = rows[ri].army, s = A[i];
    if (!state.sel) { if (s) state.sel = { r: ri, i }; return; }
    const sr = state.sel.r, si = state.sel.i;
    const src = rows[sr].army, S = src[si];
    state.sel = null;
    if (!S || (sr === ri && si === i)) return;
    const leavesEmpty = rows[sr].hero && A !== src && Game.armyCount(src) === 1;
    if (shift && (!s || s.cid === S.cid)) {
      const maxMove = leavesEmpty ? S.n - 1 : S.n;
      if (maxMove < 1) { this.feed('Un héroe necesita al menos una criatura.'); return; }
      const n = await this.askNumber(`Dividir ${D.CR[S.cid].name}`, maxMove, Math.max(1, Math.floor(S.n / 2)));
      if (!n || src[si] !== S) return;
      if (s) s.n += n; else A[i] = { cid: S.cid, n };
      S.n -= n;
      if (S.n <= 0) src[si] = null;
      return;
    }
    if (!s) {
      if (leavesEmpty) { this.feed('Un héroe necesita al menos una tropa.'); return; }
      A[i] = S; src[si] = null;
    } else if (s.cid === S.cid) {
      if (leavesEmpty) { this.feed('Un héroe necesita al menos una tropa.'); return; }
      s.n += S.n; src[si] = null;
    } else {
      A[i] = S; src[si] = s;
    }
  },
  bindArmy(box, rows, state, rerender) {
    box.querySelectorAll('[data-slot]').forEach(el => {
      el.onclick = async e => {
        const [ri, i] = el.dataset.slot.split(':').map(Number);
        await this.armyClick(rows, state, ri, i, e.shiftKey);
        rerender();
      };
    });
  },

  /* ---------- Castillo ---------- */
  /* Botones anterior/siguiente de las fichas de castillo y de héroe */
  navHtml(list, cur, what) {
    if (list.length < 2) return '';
    const i = list.indexOf(cur);
    return `<span class="navBtns"><button class="mini nav prev" data-act="prev" data-tip="${what} anterior (←)">${Art.uiImg('ui_move', 2)}</button><span class="muted">${i + 1}/${list.length}</span><button class="mini nav" data-act="next" data-tip="${what} siguiente (→)">${Art.uiImg('ui_move', 2)}</button></span>`;
  },
  openCastle(c) {
    return new Promise(resolve => {
      const state = { sel: null, dest: 'hero', port: null };
      const m = this.modal('', { cls: 'wide castleModal', onClose: () => resolve() });
      m.nav = dir => {
        const cs = Game.castlesOf(Game.viewer);
        if (cs.length < 2) return;
        const i = cs.indexOf(c);
        c = cs[(i + dir + cs.length) % cs.length];
        state.sel = null; state.dest = 'hero'; state.port = null;
        R.centerOn(c.x, c.y);
        render();
      };
      const render = () => {
        const p = G.players[c.owner];
        const own = c.owner === Game.viewer && Game.cur().idx === c.owner;
        const F = D.FACTIONS[c.fac];
        const hero = Game.heroAt(c.x, c.y);
        const vh = hero && hero.owner === c.owner ? hero : null;
        const inc = Game.hallGold(c);
        const costStr = cost => D.RES.filter(k => cost[k]).map(k => `${U.fmt(cost[k])}${Art.resIcon(k)}`).join(' ') || 'Gratis';
        const builds = D.BUILD_ORDER.map(bid => {
          const b = D.BUILDINGS[bid];
          const chk = Game.canBuild(c, bid);
          const built = !!c.built[bid];
          const cls = built ? 'built' : chk.ok ? 'avail' : chk.lock ? 'locked' : 'nores';
          const tip = `<b>${D.bName(bid, c.fac)}</b><br>${D.bDesc(bid, c.fac)}${built ? '' : `<br>Coste: ${costStr(b.cost)}`}${!built && !chk.ok ? `<br><span style=color:#f99>${U.esc(chk.reason)}</span>` : ''}`;
          return `<div class="bCard ${cls}" data-tip="${U.esc(tip)}"><div class="bIcon">${b.tier ? Art.crImg(F.creatures[b.tier - 1], 2) : Art.bldImg(bid, 3)}</div><div class="bName">${D.bName(bid, c.fac)}</div>${built ? `<div class="bState">${Art.uiImg('ui_check', 2)} Construido</div>` : `<div class="bCost">${costStr(b.cost)}</div>${own ? `<button class="mini" data-act="build" data-b="${bid}" ${chk.ok ? '' : 'disabled'}>Construir</button>` : ''}`}</div>`;
        }).join('');
        const recruitRows = F.creatures.map((cid, k) => {
          const t = k + 1, cr = D.CR[cid];
          if (!c.built['dw' + t]) return '';
          const av = c.avail[k];
          const mx = own ? Math.min(av, Game.maxAfford(p, cid)) : 0;
          return `<div class="rRow"><div class="rEm" data-tip="${U.esc(D.creatureTip(cid))}">${Art.crImg(cid, 2)}</div>
            <div class="rInfo"><b>${cr.name}</b><br><small class="muted">Disp. ${av} · ${cr.gold}${Art.resIcon('gold')}${cr.crystal ? ` ${cr.crystal}${Art.resIcon('crystal')}` : ''} · +${Game.growth(c, t)}/sem</small></div>
            ${own ? `<input type="range" min="0" max="${mx}" value="${mx}" data-t="${t}" ${mx ? '' : 'disabled'}><span class="rN" data-n="${t}">${mx}</span><button class="mini" data-act="recruit" data-t="${t}" ${mx ? '' : 'disabled'}>Reclutar</button>` : ''}</div>`;
        }).join('') || '<div class="muted">Construye viviendas para reclutar criaturas.</div>';
        let tavern = '';
        if (c.built.tavern && own) {
          const why = Game.canHire(c, p);
          tavern = `<h3>${Art.bldImg('tavern', 2)} Taberna</h3>` + p.tavern.map((t, k) => t ? `<div class="tHero"><span class="portrait sm">${Art.ptImg(t, 2)}</span><div class="tInfo"><b>${U.esc(t.name)}</b> <small class="muted">Nv ${t.level}</small><br><small>${Game.heroClass(t)} · ${D.FACTIONS[t.fac].name}</small><br><small>${Art.statImg('att', 1)}${t.att} ${Art.statImg('def', 1)}${t.def} ${Art.statImg('int', 1)}${t.int} ${Art.statImg('pow', 1)}${t.pow}</small></div><button class="mini" data-act="hire" data-k="${k}" ${why ? `disabled data-tip="${U.esc(why)}"` : ''}>Contratar<br>${D.HERO_COST}${Art.resIcon('gold')}</button></div>` : '').join('');
        }
        let market = '';
        if (c.built.market && own) {
          market = `<h3>${Art.bldImg('market', 2)} Mercado</h3><div class="market">` + ['wood', 'ore', 'crystal'].map(r => `<div class="mRow"><span>${Art.resImg(r, 2)} ${D.RES_NAME[r]}</span>
            <button class="mini" data-act="buy" data-r="${r}" data-q="1" data-tip="Comprar 1 por ${D.MARKET.buy[r]} de oro">+1</button>
            <button class="mini" data-act="buy" data-r="${r}" data-q="5" data-tip="Comprar 5 por ${D.MARKET.buy[r] * 5} de oro">+5</button>
            <button class="mini" data-act="sell" data-r="${r}" data-q="1" data-tip="Vender 1 por ${D.MARKET.sell[r]} de oro">−1</button>
            <button class="mini" data-act="sell" data-r="${r}" data-q="5" data-tip="Vender 5 por ${D.MARKET.sell[r] * 5} de oro">−5</button></div>`).join('') + '</div>';
        }
        let guild = '';
        if (c.built.mage1) {
          guild = `<h3>${Art.bldImg('mage1', 2)} Gremio de magos</h3><div class="guild">`;
          for (let l = 1; l <= 3; l++) {
            if (!c.built['mage' + l]) continue;
            guild += c.guild[l].map(sp => `<span class="spellChip" data-tip="<b>${D.SPELLS[sp].name}</b> (nivel ${l}, ${D.SPELLS[sp].cost} maná)<br>${D.spellDesc(sp, vh ? Game.stat(vh, 'pow') : 1)}">${Art.spellImg(sp, 1)} ${D.SPELLS[sp].name}</span>`).join('');
          }
          guild += '</div>';
        }
        // fila de arriba: la guarnición (con su héroe, si lo hay); fila de abajo: el héroe de visita en la puerta
        const gh = Game.garrisonHero(c);
        const portHtml = (k, h) => {
          const other = k === 'g' ? 'v' : 'g';
          const tip = k === 'g'
            ? (h ? `<b>${U.esc(h.name)}</b> defiende el castillo desde la guarnición, tras las murallas.<br><span class=muted>Clic en su retrato y luego en el de la puerta para bajarlo (o intercambiarlo con el héroe de visita). Dos clics: su ficha.</span>`
              : `<b>Guarnición</b><br>Sube aquí a un héroe para que defienda el castillo: sale del mapa, las tropas de la guarnición se unen a su ejército y la puerta queda libre para otro héroe.`)
            : (h ? `<b>${U.esc(h.name)}</b> está de visita en la puerta.<br><span class=muted>Clic en su retrato y luego en el de la guarnición para subirlo. Dos clics: su ficha.</span>`
              : `<b>Puerta del castillo</b><br>Aquí esperan los héroes de visita. Con la puerta libre puedes contratar un héroe en la taberna.`);
          const cls = [h ? '' : 'empty', state.port === k ? 'sel' : '', state.port === other ? 'target' : ''].join(' ');
          return `<div class="gPort ${cls}" data-act="port" data-port="${k}" data-tip="${U.esc(tip)}">${h ? Art.ptImg(h, 2) : k === 'g' ? Art.img(Art.castle(c.fac, c.owner), 1) : Art.uiImg('cur_tower', 2)}<span class="gpName"><small>${k === 'g' ? 'Guarnición' : 'Puerta'}</small>${h ? U.esc(h.name) : '<i>libre</i>'}</span></div>`;
        };
        const rows = [{ port: portHtml('g', gh), army: Game.garArmy(c), hero: !!gh }, { port: portHtml('v', vh), army: vh ? vh.army : null, hero: true }];
        m.box.innerHTML = `
          <div class="cHead" style="--fc:${F.color}">
            <div class="cTitle"><span class="facDot" style="background:${F.color}"></span><h2>${U.esc(c.name)}</h2><span class="muted">${F.name} · <span style="color:${Game.ownerColor(c.owner)}">${Game.ownerName(c.owner)}</span> · +${inc}${Art.resIcon('gold')}/día</span></div>
            ${c.owner === Game.viewer ? this.navHtml(Game.castlesOf(Game.viewer), c, 'Castillo') : ''}
            <button class="close" data-act="close">${Art.uiImg('ui_close', 2)}</button>
          </div>
          <div class="cBody">
            <div class="cCol"><h3>${Art.uiImg('ui_hammer', 2)} Edificios ${c.builtToday ? '<small class="muted">(ya has construido hoy)</small>' : ''}</h3><div class="bGrid">${builds}</div></div>
            <div class="cCol side">
              <h3>${Art.crImg(F.creatures[0], 1)} Reclutar ${vh && own ? `<span class="destSel">→ <button class="mini ${state.dest === 'hero' ? 'on' : ''}" data-act="dest" data-d="hero">Héroe</button><button class="mini ${state.dest === 'garrison' ? 'on' : ''}" data-act="dest" data-d="garrison">Guarnición</button></span>` : ''}</h3>
              ${recruitRows}
              ${own ? `<div class="btnRow left"><button class="mini" data-act="recruitAll">Reclutar todo lo posible</button></div>` : ''}
              ${tavern}${market}${guild}
            </div>
          </div>
          <div class="cArmies">${this.armyRowsHtml(rows, state)}<div class="muted small">Clic en una tropa o en un retrato y luego en otro hueco para moverlo (el héroe sube a la guarnición o baja a la puerta) · Mayús+clic: dividir tropas</div></div>`;
        if (own) this.bindArmy(m.box, rows, state, () => { state.port = null; render(); });
        m.box.querySelectorAll('input[type=range][data-t]').forEach(inp => {
          inp.oninput = () => {
            const t = +inp.dataset.t, cr = D.CR[F.creatures[t - 1]], n = +inp.value;
            m.box.querySelector(`[data-n="${t}"]`).textContent = `${n} (${U.fmt(n * cr.gold)} oro)`;
          };
          inp.oninput();
        });
        this.renderTop();
      };
      m.box.addEventListener('click', e => {
        const a = e.target.closest('[data-act]');
        if (!a || a.disabled) return;
        const p = G.players[c.owner];
        const hero = Game.heroAt(c.x, c.y);
        const vh = hero && hero.owner === c.owner ? hero : null;
        const target = () => (vh && state.dest === 'hero') ? vh.army : Game.garArmy(c);
        switch (a.dataset.act) {
          case 'close': m.close(); return;
          case 'prev': m.nav(-1); return;
          case 'next': m.nav(1); return;
          case 'build':
            if (Game.build(c, a.dataset.b)) this.feed(`Construido: ${D.bName(a.dataset.b, c.fac)}`);
            break;
          case 'recruit': {
            const t = +a.dataset.t;
            const inp = m.box.querySelector(`input[data-t="${t}"]`);
            const n = +inp.value;
            if (n > 0 && !Game.recruit(c, t, n, target())) this.feed('No hay espacio en el ejército para otro tipo de criatura.');
            break;
          }
          case 'recruitAll':
            for (let t = D.TIERS; t >= 1; t--) if (c.built['dw' + t]) Game.recruit(c, t, c.avail[t - 1], target());
            break;
          case 'dest': state.dest = a.dataset.d; break;
          case 'port': {
            // retrato de la guarnición (g) o de la puerta (v): primer clic elige, segundo clic en el otro hueco mueve
            const k = a.dataset.port, gh = Game.garrisonHero(c), hk = k === 'g' ? gh : vh;
            state.sel = null;
            if (c.owner !== Game.viewer || Game.cur().idx !== c.owner) break;
            if (!state.port) { if (hk) state.port = k; break; }
            if (state.port === k) { state.port = null; if (hk) { this.openHero(hk).then(render); return; } break; }
            const mover = state.port === 'g' ? gh : vh;
            state.port = null;
            if (!mover) break;
            const why = k === 'v' ? Game.leaveGarrison(mover) : Game.enterGarrison(mover, c);
            if (why) { this.msg('Guarnición', U.esc(why)); break; }
            if (hk) this.feed(`${mover.name} y ${hk.name} se intercambian en ${c.name}.`);
            else this.feed(k === 'g' ? `${mover.name} sube a la guarnición de ${c.name}.` : `${mover.name} baja a la puerta de ${c.name}.`);
            // el héroe que queda en la puerta pasa a ser el seleccionado
            const out = Game.heroAt(c.x, c.y);
            this.sel = out ? { type: 'hero', id: out.id } : null;
            this.path = null; this.pathKey = null; R.dirty = true; this.renderSide();
            break;
          }
          case 'hire': {
            const h = Game.hire(c, +a.dataset.k);
            if (h) { this.feed(`${h.name} se une a tu causa.`); this.sel = { type: 'hero', id: h.id }; this.path = null; }
            break;
          }
          case 'buy': if (!Game.trade(p, a.dataset.r, +a.dataset.q, true)) this.feed('Oro insuficiente.'); break;
          case 'sell': if (!Game.trade(p, a.dataset.r, +a.dataset.q, false)) this.feed('No tienes suficiente.'); break;
        }
        render();
      });
      render();
    });
  },

  /* ---------- Héroe ---------- */
  openHero(h) {
    return new Promise(resolve => {
      const state = { sel: null };
      const m = this.modal('', { cls: 'heroModal', onClose: () => resolve() });
      if (h.owner === Game.viewer) m.nav = dir => {
        const hs = Game.heroesOf(Game.viewer);
        if (hs.length < 2) return;
        const i = hs.indexOf(h);
        h = hs[(i + dir + hs.length) % hs.length];
        state.sel = null;
        this.select('hero', h.id); R.centerOn(h.x, h.y);
        render();
      };
      const render = () => {
        const b = Game.bonus(h);
        const next = D.xpForLevel(h.level + 1), prev = D.xpForLevel(h.level);
        const pow = Game.stat(h, 'pow');
        const statBox = k => {
          const v = Game.stat(h, k);
          let eff = '';
          if (k === 'att') eff = `+${v} ataque a tus criaturas`;
          if (k === 'def') eff = `+${v} defensa a tus criaturas`;
          if (k === 'int') eff = `${v * 10} de maná máximo, +${Game.manaRegen(h)}/día`;
          if (k === 'pow') eff = `Daño de Flecha mágica: ${D.spellAmount('flecha', v)} · duración ${D.spellDuration(v)} rondas`;
          return `<div class="statBox" data-tip="${U.esc(D.STAT_DESC[k])}"><div class="sIcon">${Art.statImg(k, 3)}</div><div class="sName">${D.STAT_NAME[k]}</div><div class="sVal">${v}${b[k] ? ` <small>(${h[k]}+${b[k]})</small>` : ''}</div><div class="sEff">${eff}</div></div>`;
        };
        const extra = [];
        if (b.move) extra.push(`+${b.move} movimiento`);
        if (b.speed) extra.push(`+${b.speed} velocidad de criaturas`);
        if (b.hp) extra.push(`+${b.hp} vida de criaturas`);
        if (b.gold) extra.push(`+${b.gold} oro/día`);
        if (b.vision) extra.push(`+${b.vision} visión`);
        const rows = [{ label: 'Ejército', army: h.army, hero: true }];
        m.box.innerHTML = `
          <div class="hHead"><div class="portrait big" style="border-color:${Game.ownerColor(h.owner)}">${Art.ptImg(h, 5)}</div>
            <div><h2>${U.esc(h.name)}</h2><div class="muted">${Game.heroClass(h)} · ${D.FACTIONS[h.fac].name}</div>
            <div>Nivel <b>${h.level}</b> · Experiencia ${U.fmt(h.xp)} / ${U.fmt(next)}</div>
            <div class="bar xp"><div style="width:${Math.min(100, (h.xp - prev) / Math.max(1, next - prev) * 100)}%"></div></div></div>
            ${h.owner === Game.viewer ? this.navHtml(Game.heroesOf(Game.viewer), h, 'Héroe') : ''}
            <button class="close" data-act="close">${Art.uiImg('ui_close', 2)}</button></div>
          <div class="stats4big">${['att', 'def', 'int', 'pow'].map(statBox).join('')}</div>
          <div class="hInfo">${Art.uiImg('art_orbe', 1)} Maná ${h.mana}/${Game.maxMana(h)} · ${Art.uiImg('art_botas', 1)} Movimiento ${h.move}/${Game.maxMove(h)}${extra.length ? ' · ' + extra.join(' · ') : ''}</div>
          ${this.armyRowsHtml(rows, state)}
          <div class="btnRow left"><button class="mini" data-act="dismissStack" ${state.sel && Game.armyCount(h.army) > 1 ? '' : 'disabled'}>Licenciar tropa seleccionada</button></div>
          <h3>Artefactos</h3><div class="arts">${h.arts.map(a => `<span class="artChip" data-tip="${U.esc(D.artTip(a))}">${Art.artImg(a, 1)} ${D.ARTIFACTS[a].name}</span>`).join('') || '<span class="muted">Ninguno. Búscalos por el mapa.</span>'}</div>
          <h3>Hechizos</h3><div class="arts">${h.spells.map(sp => `<span class="spellChip" data-tip="<b>${D.SPELLS[sp].name}</b> (nivel ${D.SPELLS[sp].lvl}, ${D.SPELLS[sp].cost} maná)<br>${U.esc(D.spellDesc(sp, pow))}">${Art.spellImg(sp, 1)} ${D.SPELLS[sp].name}</span>`).join('') || '<span class="muted">Ninguno. Visita un gremio de magos o un santuario.</span>'}</div>
          <div class="btnRow"><button data-act="fire" class="danger">Despedir héroe</button><button class="primary" data-act="close">Cerrar</button></div>`;
        this.bindArmy(m.box, rows, state, render);
      };
      m.box.addEventListener('click', async e => {
        const a = e.target.closest('[data-act]');
        if (!a || a.disabled) return;
        if (a.dataset.act === 'close') { m.close(); return; }
        if (a.dataset.act === 'prev' || a.dataset.act === 'next') { m.nav(a.dataset.act === 'prev' ? -1 : 1); return; }
        if (a.dataset.act === 'dismissStack' && state.sel) {
          h.army[state.sel.i] = null; state.sel = null; render();
        }
        if (a.dataset.act === 'fire') {
          const r = await this.msg('Despedir héroe', `¿Seguro que quieres despedir a ${U.esc(h.name)}? Perderás su ejército y sus artefactos.`, ['Despedir', 'Cancelar']);
          if (r === 0) {
            Game.killHero(h, false);
            m.close();
            Game.checkElimination();
          }
        }
      });
      render();
    });
  },
  exchange(h1, h2) {
    return new Promise(resolve => {
      const state = { sel: null };
      const m = this.modal('', { cls: 'heroModal', onClose: () => resolve() });
      const render = () => {
        const rows = [{ label: `${Art.ptImg(h1, 1)} ${U.esc(h1.name)}`, army: h1.army, hero: true }, { label: `${Art.ptImg(h2, 1)} ${U.esc(h2.name)}`, army: h2.army, hero: true }];
        const arts = (h, k) => h.arts.map((a, i) => `<span class="artChip click" data-art="${k}:${i}" data-tip="${U.esc(D.artTip(a))}<br><i>Clic para dárselo al otro héroe</i>">${Art.artImg(a, 1)} ${D.ARTIFACTS[a].name}</span>`).join('') || '<span class="muted">—</span>';
        m.box.innerHTML = `<div class="hHead"><h2>${Art.uiImg('ui_swap', 2)} Encuentro de héroes</h2><button class="close" data-act="close">${Art.uiImg('ui_close', 2)}</button></div>
          ${this.armyRowsHtml(rows, state)}
          <div class="exArts"><div><h3>${U.esc(h1.name)}</h3><div class="arts">${arts(h1, 0)}</div></div><div><h3>${U.esc(h2.name)}</h3><div class="arts">${arts(h2, 1)}</div></div></div>
          <div class="btnRow"><button class="primary" data-act="close">Cerrar</button></div>`;
        this.bindArmy(m.box, rows, state, render);
        m.box.querySelectorAll('[data-art]').forEach(el => el.onclick = () => {
          const [k, i] = el.dataset.art.split(':').map(Number);
          const from = k === 0 ? h1 : h2, to = k === 0 ? h2 : h1;
          to.arts.push(from.arts.splice(i, 1)[0]);
          render();
        });
      };
      m.box.addEventListener('click', e => { const a = e.target.closest('[data-act=close]'); if (a) m.close(); });
      render();
    });
  },
  levelUp(h, opts) {
    return new Promise(resolve => {
      const m = this.modal(`<h2>${Art.uiImg('ui_star', 2)} ¡${U.esc(h.name)} sube al nivel ${h.level}!</h2><div class="msgBody">Elige qué atributo mejorar:</div>
        <div class="lvlOpts">${opts.map(k => `<button class="lvlBtn" data-k="${k}"><span class="sIcon">${Art.statImg(k, 4)}</span><b>+1 ${D.STAT_NAME[k]}</b><small>${D.STAT_DESC[k]}</small><small class="muted">Ahora: ${h[k]}</small></button>`).join('')}</div>`,
        { cls: 'small', closable: false, onClose: v => resolve(v) });
      m.box.querySelectorAll('[data-k]').forEach(b => { b.onclick = () => m.close(b.dataset.k); });
    });
  },
  dwelling(h, o) {
    return new Promise(resolve => {
      const p = G.players[h.owner], c = D.CR[o.cid];
      o.owner = h.owner;
      const mx = Math.min(o.avail, Math.floor(p.res.gold / c.gold));
      const m = this.modal(`<h2>${Art.uiImg('tent', 2)} Campamento</h2><div class="msgBody center"><div class="bigIcon">${Art.crImg(o.cid, 5)}</div>${D.creatureTip(o.cid)}<br><br>Disponibles: <b>${o.avail}</b> · Coste: ${c.gold}${Art.resIcon('gold')} cada uno</div>
        ${mx ? `<div class="center"><input type="range" class="wide" min="0" max="${mx}" value="${mx}" id="dwR"><div id="dwV" class="bigNum">${mx}</div></div>` : '<div class="center muted">No puedes reclutar ninguno ahora mismo.</div>'}
        <div class="btnRow"><button class="primary" data-a="ok" ${mx ? '' : 'disabled'}>Reclutar</button><button data-a="no">Salir</button></div>`,
        { cls: 'small', onClose: () => resolve() });
      const r = m.box.querySelector('#dwR'), v = m.box.querySelector('#dwV');
      if (r) { r.oninput = () => { v.textContent = `${r.value} (${U.fmt(r.value * c.gold)} oro)`; }; r.oninput(); }
      m.box.querySelector('[data-a=ok]').onclick = () => {
        const n = r ? +r.value : 0;
        if (n > 0) {
          if (Game.armyAdd(h.army, o.cid, n)) { p.res.gold -= n * c.gold; o.avail -= n; this.feed(`Reclutas ${n} ${c.name}.`); }
          else this.feed('No hay espacio en el ejército.');
        }
        m.close();
      };
      m.box.querySelector('[data-a=no]').onclick = () => m.close();
    });
  },
  spellbook(h) {
    const pow = Game.stat(h, 'pow');
    const m = this.modal(`<div class="hHead"><h2>${Art.uiImg('ui_book', 2)} Libro de hechizos de ${U.esc(h.name)}</h2><button class="close" data-act="close">${Art.uiImg('ui_close', 2)}</button></div>
      <div class="muted">Maná ${h.mana}/${Game.maxMana(h)} · Potencia ${pow}. Los hechizos de combate se lanzan durante la batalla (una vez por ronda).</div>
      <div class="spellList">${h.spells.map(sp => {
        const S = D.SPELLS[sp];
        return `<div class="spRow"><span class="em">${Art.spellImg(sp, 3)}</span><div><b>${S.name}</b> <span class="muted">· nivel ${S.lvl} · ${S.cost} maná${S.adventure ? ' · aventura' : ''}</span><br><small>${D.spellDesc(sp, pow)}</small></div>${S.adventure ? `<button class="mini" data-cast="${sp}" ${h.mana >= S.cost ? '' : 'disabled'}>Lanzar</button>` : ''}</div>`;
      }).join('') || '<div class="muted">No conoces ningún hechizo.</div>'}</div>`, { cls: 'small' });
    m.box.addEventListener('click', e => {
      if (e.target.closest('[data-act=close]')) { m.close(); return; }
      const b = e.target.closest('[data-cast]');
      if (!b) return;
      if (b.dataset.cast === 'regreso') {
        const err = Game.castReturn(h);
        m.close();
        if (err) this.msg('Regreso', err);
        else { this.path = null; R.centerOn(h.x, h.y); this.feed(`${h.name} regresa a su castillo.`); }
      }
    });
  },

  /* ---------- Combate (diálogos) ---------- */
  armyLine(army) {
    return army.filter(Boolean).map(s => `<span class="aChip" data-tip="${U.esc(D.creatureTip(s.cid))}">${Art.crImg(s.cid, 1)}<b>${s.n}</b></span>`).join('') || '<span class="muted">—</span>';
  },
  preCombat(cb, o) {
    const side = (i, x) => {
      const h = x.hero;
      const title = h ? `${Art.ptImg(h, 2)} ${U.esc(h.name)} <small class="muted">Nv ${h.level}</small>` : (x.castle && i === 1 ? `${Art.img(Art.castle(x.castle.fac, x.castle.owner), 1)} ${U.esc(x.castle.name)}` : 'Criaturas neutrales');
      const str = h ? Game.heroStr(h) : Game.armyValue(x.army) * (i === 1 && cb.fort ? 1.3 : 1);
      return { html: `<div class="pcSide" style="border-color:${Game.ownerColor(cb.owners[i])}"><div class="pcTitle">${title}</div><div class="muted">${Game.ownerName(cb.owners[i])}</div><div class="aLine">${this.armyLine(x.army)}</div></div>`, str };
    };
    const a = side(0, o.att), d = side(1, o.def);
    const hs = cb.local >= 0 ? cb.local : cb.human[0] ? 0 : 1;
    const [t, col] = Game.threat(hs === 0 ? a.str : d.str, hs === 0 ? d.str : a.str);
    // en línea, con el defensor conectado, el combate se juega en directo
    const live = cb.peer >= 0 ? `<div class="center small">${Art.uiImg('ui_people', 1)} <b>${U.esc(G.players[cb.peer].name)}</b> defenderá en directo desde su navegador, orden a orden. Si alguien se desconecta, el combate le espera.</div>` : '';
    return this.msg(`${Art.uiImg('stat_att', 2)} ¡Combate!`, `<div class="pcWrap">${a.html}<div class="vs">VS</div>${d.html}</div><div class="center">Valoración: <b style="color:${col}">${t}</b></div>${live}`,
      [`${Art.uiImg('stat_att', 2)} Luchar`, `${Art.uiImg('sp_rayo', 2)} ${cb.peer >= 0 ? 'Mis tropas en automático' : 'Resolución rápida'}`], false).then(r => r === 1 ? 'auto' : 'fight');
  },
  combatResult(res, cb) {
    const hs = cb.local >= 0 ? cb.local : cb.human[0] ? 0 : 1;
    const won = res.winner === hs;
    const loss = l => l.map(x => `<span class="aChip">${Art.crImg(x.cid, 1)}<b>${x.n}</b></span>`).join('') || '<span class="muted">Ninguna</span>';
    const wh = res.heroes[res.winner];
    let txt = `<div class="bigIcon">${won ? Art.uiImg('art_caliz', 5) : Art.uiImg('ui_skull', 5)}</div>`;
    if (res.retreat >= 0) txt += `<div class="center">${res.retreat === hs ? 'Has huido del combate.' : 'El enemigo ha huido.'}</div>`;
    txt += `<div class="resGrid"><div><b>Tus bajas</b><div class="aLine">${loss(res.losses[hs])}</div></div><div><b>Bajas enemigas</b><div class="aLine">${loss(res.losses[1 - hs])}</div></div></div>`;
    if (wh && res.xp[res.winner]) txt += `<div class="center">${Art.ptImg(wh, 2)} ${U.esc(wh.name)} gana <b>${U.fmt(res.xp[res.winner])}</b> de experiencia.</div>`;
    return this.msg(won ? '¡Victoria!' : 'Derrota', txt);
  },

  /* ---------- Turnos ---------- */
  async humanTurn(p) {
    Game.viewer = p.idx;
    R.fogDirty = true;
    this.el.ai.classList.add('hidden');
    this.sel = null; this.path = null; this.pathKey = null;
    const humans = G.players.filter(q => q.type === 'human' && q.alive).length;
    const hs = Game.heroesOf(p.idx), cs = Game.castlesOf(p.idx);
    if (hs.length) R.centerOn(hs[0].x, hs[0].y); else if (cs.length) R.centerOn(cs[0].x, cs[0].y);
    if (humans > 1 && !G.online) await this.msg(`Turno de ${p.name}`, `<div class="bigIcon">${Art.img(Art.spr('art_estandarte', { r: p.color }, p.color), 6)}</div><div class="center">Pasa el control a <b style="color:${p.color}">${p.name}</b>.</div>`, ['Comenzar']);
    if (hs.length) this.select('hero', hs[0].id);
    this.refresh();
    if (G.day > 1 && (G.day - 1) % 7 === 0 && G.weekMsgFor !== G.day + ':' + p.idx) {
      G.weekMsgFor = G.day + ':' + p.idx;
      this.feed(`Comienza la semana ${Math.floor((G.day - 1) / 7) + 1}: tus castillos tienen nuevas criaturas y la taberna, nuevos héroes.`);
    }
    if (!cs.length && hs.length) this.feed('¡No te queda ningún castillo! Conquista uno.');
    if (G.online) await Online.myTurn(p); else Saves.auto();
  },
  aiTurn(p) {
    this.path = null;
    this.el.ai.innerHTML = `<span class="pdot" style="background:${p.color}"></span>Turno de ${p.name} (IA)…`;
    this.el.ai.classList.remove('hidden');
    this.refresh();
  },
  gameOver(win, p) {
    this.el.ai.classList.add('hidden');
    // en línea, cada jugador ve su propio resultado
    if (G.online) { const me = this.viewerP(); win = !!(win && p && me && p.idx === me.idx); }
    const title = win ? (!G.online && G.players.filter(q => q.type === 'human').length > 1 ? `¡${p.name} gana!` : '¡Victoria!') : 'Derrota';
    const lost = G.online && p ? `${U.esc(p.name)} se ha hecho con el reino tras ${G.day} días.` : 'Has perdido todos tus castillos y héroes.';
    const body = win ? `<div class="bigIcon">${Art.uiImg('art_corona', 6)}</div><div class="center">Todos tus rivales han caído. El reino es tuyo tras ${G.day} días.</div>`
      : `<div class="bigIcon">${Art.uiImg('ui_skull', 6)}</div><div class="center">${lost}${G.online && !G.over ? '<br>Puedes seguir mirando cómo acaba la partida.' : ''}</div>`;
    if (G.online && !G.over && Game.isHuman(G.cur) && !G.players[G.cur].alive) {
      // eliminado en mi propio turno: se pasa el turno para que la partida siga
      const go = () => { if (!G.online || G.over || !Game.isHuman(G.cur)) return; if (Game.busy) setTimeout(go, 300); else Game.endTurn(); };
      setTimeout(go, 300);
    }
    setTimeout(async () => {
      const r = await this.msg(title, body, ['Menú principal', 'Ver el mapa']);
      if (r === 0) this.showMenu();
    }, 50);
  },

  /* ---------- Cargar una partida guardada (ver Saves en net.js) ---------- */
  loadState(st) {
    if (Online.id) Online.detach();
    this.closeModals();
    G = st;
    Game.rebuildIndex();
    Game.migrate();
    delete G.online;
    Game.busy = 0; Game.aiTurn = false;
    const cur = G.players[G.cur];
    Game.viewer = cur.type === 'human' ? cur.idx : Math.max(0, G.players.findIndex(p => p.type === 'human'));
    Saves.begin();
    this.showGame();
    R.prerender();
    R.fogDirty = true;
    if (G.phase !== 'start' && cur.type === 'human') this.humanTurn(cur);
    else Game.startTurn();
  },

  /* ---------- Menú principal ---------- */
  showGame() {
    this.inMenu = false;
    this.el.menu.classList.add('hidden');
    this.el.app.classList.remove('hidden');
    R.resize();
  },
  showMenu() {
    // al salir al menú: autoguardado; en línea, se sube lo pendiente y se desconecta
    if (Online.id) Online.leave();
    else if (!this.inMenu && G && !G.over && !Game.aiTurn && !Game.busy) Saves.auto();
    this.inMenu = true;
    this.hideTip();
    this.el.app.classList.add('hidden');
    this.el.menu.classList.remove('hidden');
    const facOpts = `<option value="-1">Aleatoria</option>` + D.FACTIONS.map((f, i) => `<option value="${i}">${f.name}</option>`).join('');
    const defaults = ['human', 'ai', 'none', 'none'];
    const canResume = G && !G.over && (!G.online || Online.lastJoin);
    // pantalla ancha: jugadores · mapa · partidas (en pantallas estrechas, las columnas se apilan)
    this.el.menu.innerHTML = `<div class="menuBox">
      <header class="menuHead">
        <div class="menuBanner">${D.FACTIONS.map((f, i) => Art.img(Art.castle(i, -1), 2)).join('')}</div><h1>Reinos y Héroes</h1>
        <div class="sub">Estrategia fantástica por turnos</div>
        ${canResume ? `<button class="primary big" id="mResume">${Art.uiImg('ui_move', 2)} Volver a la partida</button>` : ''}
      </header>
      <div class="menuGrid">
        <section class="mCard mPlayers">
          <h3>Jugadores</h3>
          ${D.PLAYER_COLORS.map((c, i) => `<div class="pCard" id="pc${i}" style="--pc:${c.c}">
            <div class="pcArt" id="pa${i}"></div>
            <div class="pcHead"><span class="pcColor">${c.name}</span>
              <select id="pt${i}"><option value="human">Humano</option><option value="friend" disabled>Invitado (en línea)</option><option value="ai">IA</option><option value="none">—</option></select></div>
            <div class="pcBody"><select id="pf${i}">${facOpts}</select>
              <input id="pn${i}" class="pName" maxlength="16" autocomplete="off" spellcheck="false"><span id="pq${i}" class="pNote muted small hidden">elegirá su nombre al abrir su invitación</span></div>
            <div class="pcLink hidden" id="pl${i}" data-tip="Mándale este enlace: no necesita tener el juego abierto. Al abrirlo elige su nombre; si aún no has creado la partida, espera y entra solo en cuanto pulses «Nueva partida»."><span class="pcLinkLbl">Invitación</span><input readonly id="pli${i}" aria-label="Enlace de invitación"><button class="mini primary" data-copy="${i}">Copiar</button><button class="mini primary hidden" data-share="${i}">Compartir</button></div>
          </div>`).join('')}
          <div class="mOpts">
            <label><input type="checkbox" id="mFast" ${this.prefs.cbFast ? 'checked' : ''}> Animaciones de combate rápidas</label>
            <label><input type="checkbox" id="mAnim" ${this.prefs.anim !== false ? 'checked' : ''}> Animaciones del mapa</label>
            <label><input type="checkbox" id="mConfirm" ${this.prefs.cbConfirm ? 'checked' : ''}> Confirmar ataques en combate con un segundo clic</label>
          </div>
        </section>
        <section class="mCard mMap">
          <h3>Mapa</h3>
          <div class="mapTop"><label>Tamaño<select id="mSize">${[[36, 'Pequeño'], [48, 'Mediano'], [64, 'Grande'], [96, 'Enorme'], [128, 'Gigante']].map(([n, t]) => `<option value="${n}" ${n === (this.prefs.mSize || 48) ? 'selected' : ''}>${t} (${n}×${n})</option>`).join('')}</select></label>
            <label>Dificultad<select id="mDiff">${D.DIFFICULTY.map((t, i) => `<option value="${i}" ${i === (this.prefs.mDiff ?? 1) ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
          <div class="genBox">
            <div class="genPrev"><canvas id="mPrev"></canvas><div class="muted small" id="mPrevInfo"></div></div>
            <div class="genOpts">
              ${Object.entries(MapGen.OPTS).map(([k, o]) => `<label>${o.name}<select data-gen="${k}">${o.labels.map((t, i) => `<option value="${i}" ${i === this.genOpts()[k] ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}
              <label>Semilla<input id="mSeed" placeholder="aleatoria" size="10"></label>
              <button id="mReroll" class="mini" data-tip="Genera otro mapa con las mismas opciones">${Art.uiImg('ui_end', 1)} Otro mapa</button>
            </div>
          </div>
          <div class="btnRow"><button class="primary big" id="mStart">${Art.uiImg('stat_att', 2)} Nueva partida</button></div>
        </section>
        <section class="mCard mSide">
          <h3>Partidas</h3>
          <div class="mSideBtns">
            <button id="mContinue" class="hidden"></button>
            <button id="mSaves">${Art.uiImg('ui_load', 2)} Partidas guardadas</button>
          </div>
          <div id="mOnline" class="onlineBox"></div>
          <div id="mNet" class="muted small"></div>
        </section>
      </div>
      <details class="howto"><summary>Cómo se juega</summary>
        <ul>
          <li><b>Héroes:</b> clic en un destino para ver la ruta (verde = hoy, rojo = días siguientes) y otro clic (o Espacio) para ir; clic derecho o Esc la borra. El cursor y la información emergente te dicen qué pasará: mover, atacar, recoger, entrar...</li>
          <li><b>Reunir héroes:</b> clic sobre otro de tus héroes para ir a su encuentro e intercambiar tropas y artefactos. Para seleccionarlo, doble clic sobre él, clic en la lista de héroes o la tecla N.</li>
          <li><b>Castillos:</b> clic en el edificio para llevar allí al héroe (entra al llegar) o, si no hay héroe seleccionado, para abrirlo; doble clic lo abre directamente, igual que la lista de castillos o la tecla C.</li>
          <li><b>Castillos:</b> construye un edificio al día, recluta criaturas de seis niveles, contrata héroes en la taberna y aprende hechizos en el gremio de magos. Las flechas ◀ ▶ de la ficha (o las teclas ← →) pasan al castillo o héroe siguiente.</li>
          <li><b>Guarnición:</b> en la ficha del castillo, clic en el retrato del héroe de visita y luego en el hueco de la guarnición para subirlo: defiende el castillo tras las murallas, las tropas de la guarnición se unen a su ejército y la puerta queda libre para otro héroe o para contratar uno. Para sacarlo, lo mismo al revés.</li>
          <li><b>Mapa:</b> recoge recursos, conquista minas (producen cada día), busca artefactos, cofres, hogueras, carros, molinos, criptas y lugares que mejoran a tus héroes. Los monstruos vigilan las casillas de alrededor: para coger un tesoro vigilado hay que vencer antes a su guardián.</li>
          <li><b>Generador de mapas:</b> elige tamaño (hasta 128×128), agua, bosques, tesoros, monstruos y castillos neutrales; la vista previa muestra la forma del terreno del mapa que se jugará (los castillos, las minas y los monstruos se descubren jugando). «Otro mapa» cambia la semilla.</li>
          <li><b>Atributos:</b> ${Art.statImg('att', 1)} Fuerza suma ataque a tus criaturas, ${Art.statImg('def', 1)} Defensa suma defensa, ${Art.statImg('int', 1)} Inteligencia da maná y ${Art.statImg('pow', 1)} Potencia hace más fuertes tus hechizos.</li>
          <li><b>Combate:</b> cada tropa actúa según su velocidad. Mueve, ataca (elige el lado del ataque con la posición del ratón), dispara, espera o defiéndete. Tu héroe puede lanzar un hechizo por ronda.</li>
          <li><b>Información en combate:</b> pasa el ratón sobre una tropa para ver su vida, velocidad y atributos; clic derecho la deja fija. Al apuntar a un enemigo verás el daño estimado; con la confirmación activada, el primer clic marca el objetivo y el segundo ataca.</li>
          <li><b>Victoria:</b> elimina a todos los rivales (sin castillos ni héroes).</li>
          <li><b>Partidas guardadas:</b> «Guardar» pide un nombre (con un nombre que ya existe, se sobrescribe). Cada partida tiene además su propio autoguardado, que se pone al día durante el turno. Todas están en «Partidas guardadas»; con el servidor del juego, se guardan en él.</li>
          <li><b>En línea:</b> con el juego abierto desde su servidor, pon a cada amigo como «Invitado (en línea)». Su tarjeta muestra al momento su invitación (un enlace): cópiala o compártela, sin esperar a crear la partida. Si la abre antes, elige su nombre y entra solo en cuanto pulses «Nueva partida». Quien la abre elige su nombre y queda como ese jugador para toda la partida. Las invitaciones quedan en el menú, en «Partidas en línea». Cada cual juega su turno desde su navegador; la partida espera a cada uno y se guarda sola en el servidor: se puede seguir otro día.</li>
          <li><b>Atajos:</b> E fin de turno · N siguiente héroe · H ficha · B hechizos · C castillos · Esc borrar ruta · G rejilla · flechas, arrastrar o llevar el ratón al borde de la pantalla para desplazar el mapa · rueda del ratón o + y − para acercar o alejar.</li>
        </ul>
      </details>
    </div>`;
    defaults.forEach((d, i) => { document.getElementById('pt' + i).value = d; });
    const $ = id => document.getElementById(id);
    $('pn0').value = this.prefs.myName || '';
    // tarjeta de cada jugador: el castillo de su facción con su color (o «?» si es aleatoria); apagada si no juega.
    // Los jugadores se numeran sin huecos al crear la partida, así que cada tarjeta lleva el color que tendrá de verdad.
    const paintCards = () => {
      let k = 0;
      for (let i = 0; i < 4; i++) {
        const t = $('pt' + i).value, f = +$('pf' + i).value, on = t !== 'none', c = on ? D.PLAYER_COLORS[k] : null;
        $('pc' + i).classList.toggle('off', !on);
        $('pc' + i).style.setProperty('--pc', on ? c.c : '#4a4658');
        $('pc' + i).querySelector('.pcColor').textContent = on ? c.name : 'Libre';
        $('pa' + i).innerHTML = f >= 0 ? Art.img(Art.castle(f, on ? k : -1), 2) : '<span class="pcQ">?</span>';
        $('pa' + i).dataset.tip = f >= 0 ? D.FACTIONS[f].name : 'Facción aleatoria';
        if (on) k++;
      }
    };
    // nombre: el tuyo (y el de otros humanos en esta pantalla); cada invitado elige el suyo al abrir su invitación
    const hostName = () => { const h = [0, 1, 2, 3].find(i => $('pt' + i).value === 'human'); return h === undefined ? '' : U.cleanName($('pn' + h).value); };
    const names = () => {
      const online = [0, 1, 2, 3].some(i => $('pt' + i).value === 'friend');
      for (let i = 0; i < 4; i++) {
        const t = $('pt' + i).value, inp = $('pn' + i);
        inp.classList.toggle('hidden', t !== 'human');
        $('pq' + i).classList.toggle('hidden', t !== 'friend');
        inp.placeholder = online ? 'Tu nombre' : 'Nombre (opcional)';
        // cada invitado tiene ya su enlace: se puede mandar antes de crear la partida
        $('pl' + i).classList.toggle('hidden', t !== 'friend');
        if (t === 'friend') $('pli' + i).value = Online.draftLink(i);
        $('pl' + i).querySelector('[data-share]').classList.toggle('hidden', !Online.canShare());
      }
      paintCards();
      if (online && Net.server) Online.reserve(hostName(), false).catch(() => {});
    };
    // mandar una invitación desde la tarjeta: copiar el enlace o compartirlo (en el móvil, WhatsApp, correo...)
    const sendInvite = async (i, how, b) => {
      const inp = $('pli' + i), color = $('pc' + i).querySelector('.pcColor').textContent;
      if (how === 'copy') {
        const ok = await Net.copy(inp.value, inp);
        b.textContent = ok ? '¡Copiado!' : 'Cópialo a mano';
        inp.select();
      } else if (!(await Online.share(inp.value, `${hostName() || 'Un amigo'} te invita a una partida de Reinos y Héroes: jugarás con ${color}.`))) b.textContent = 'Usa «Copiar»';
      setTimeout(() => { b.textContent = how === 'copy' ? 'Copiar' : 'Compartir'; }, 2500);
      Online.reserve(hostName(), true).catch(e => this.msg('Partida en línea', `No se pudo apuntar la partida en el servidor: ${U.esc(e.message)}`));
    };
    for (let i = 0; i < 4; i++) {
      $('pli' + i).onclick = e => e.target.select();
      $('pl' + i).querySelector('[data-copy]').onclick = e => sendInvite(i, 'copy', e.currentTarget);
      $('pl' + i).querySelector('[data-share]').onclick = e => sendInvite(i, 'share', e.currentTarget);
    }
    for (let i = 0; i < 4; i++) $('pn' + i).onchange = e => { e.target.value = U.cleanName(e.target.value); };
    names();
    if (canResume) $('mResume').onclick = () => { if (G.online) return Online.rejoin(); this.showGame(); this.refresh(); };
    $('mFast').onchange = e => { this.prefs.cbFast = e.target.checked; this.savePrefs(); };
    $('mAnim').onchange = e => { this.prefs.anim = e.target.checked; Art.setAnim(this.prefs.anim); this.savePrefs(); };
    // ---- generador: la vista previa usa la misma semilla y las mismas facciones que la partida
    let rollSeed = (Math.random() * 1e9) >>> 0, pvTimer = null;
    const readPlayers = () => {
      const ps = [];
      for (let i = 0; i < 4; i++) {
        const t = $('pt' + i).value;
        if (t !== 'none') ps.push({ type: t, fac: +$('pf' + i).value, name: t === 'human' ? U.cleanName($('pn' + i).value) : '' });
      }
      return ps;
    };
    const curSeed = () => {
      const txt = $('mSeed').value.trim();
      if (!txt) return rollSeed;
      let sd = 0;
      for (const ch of txt) sd = (sd * 31 + ch.charCodeAt(0)) >>> 0;
      return sd || 1;
    };
    // las facciones aleatorias salen de la semilla para que la vista previa coincida con la partida
    const resolve = (ps, seed) => {
      const rr = U.seeded((seed ^ 0x5bd1e995) >>> 0);
      const used = new Set(ps.filter(p => p.fac >= 0).map(p => p.fac));
      for (const p of ps) if (p.fac < 0) {
        const free = D.FACTIONS.map((_, i) => i).filter(i => !used.has(i));
        p.fac = free.length ? U.pick(free, rr) : U.ri(0, 5, rr);
        used.add(p.fac);
      }
      return ps;
    };
    const setupNow = () => {
      const seed = curSeed();
      return { players: resolve(readPlayers(), seed), size: +$('mSize').value, difficulty: +$('mDiff').value, seed, gen: this.genOpts() };
    };
    const preview = () => {
      clearTimeout(pvTimer);
      pvTimer = setTimeout(() => {
        const st = setupNow();
        if (st.players.length < 2) { $('mPrevInfo').textContent = 'Elige al menos dos jugadores.'; return; }
        const t0 = performance.now();
        const g = MapGen.generate(st);
        MapGen.preview(g, $('mPrev'), Math.max(1, Math.floor(384 / g.w)));
        const n = t => g.objects.filter(o => o.type === t).length;
        $('mPrevInfo').innerHTML = `${g.w}×${g.h} · ${n('castle')} castillos · ${n('mine')} minas · ${n('monster')} monstruos<br>${st.players.map((p, i) => `<span class="pdot" style="background:${D.PLAYER_COLORS[i].c}"></span>${D.FACTIONS[p.fac].name}`).join(' ')}<br><small>semilla ${st.seed} · ${Math.round(performance.now() - t0)} ms</small>`;
      }, 120);
    };
    this.el.menu.querySelectorAll('[data-gen]').forEach(sel => sel.onchange = () => {
      this.prefs.gen = Object.assign(this.genOpts(), { [sel.dataset.gen]: +sel.value }); this.savePrefs(); preview();
    });
    $('mSize').onchange = () => { this.prefs.mSize = +$('mSize').value; this.savePrefs(); preview(); };
    $('mDiff').onchange = () => { this.prefs.mDiff = +$('mDiff').value; this.savePrefs(); };
    $('mSeed').oninput = preview;
    $('mReroll').onclick = () => { $('mSeed').value = ''; rollSeed = (Math.random() * 1e9) >>> 0; preview(); };
    for (let i = 0; i < 4; i++) { $('pt' + i).onchange = () => { names(); preview(); }; $('pf' + i).onchange = () => { paintCards(); preview(); }; }
    preview();
    $('mConfirm').onchange = e => { this.prefs.cbConfirm = e.target.checked; this.savePrefs(); };
    $('mSaves').onclick = () => Saves.dialog(false);
    $('mStart').onclick = async () => {
      const st = setupNow();
      if (st.players.length < 2) return this.msg('Jugadores', 'Necesitas al menos dos jugadores.');
      if (!st.players.some(p => p.type === 'human')) return this.msg('Jugadores', 'Necesitas al menos un jugador humano.');
      // los invitados aún no tienen nombre: lo eligen al aceptar (el servidor evita que se repita)
      const finalNames = st.players.map((p, i) => p.type === 'friend' ? null : (p.name || D.PLAYER_COLORS[i].name).toLowerCase()).filter(Boolean);
      if (new Set(finalNames).size !== finalNames.length) return this.msg('Jugadores', 'Dos jugadores no pueden llamarse igual.');
      const first = st.players.find(p => p.type === 'human');
      if (first.name !== (this.prefs.myName || '')) { this.prefs.myName = first.name; this.savePrefs(); }
      if (st.players.some(p => p.type === 'friend')) {
        // partida en línea: «Humano» es solo el anfitrión; cada amigo juega desde su navegador
        if (!Net.server) return this.msg('Partida en línea', 'Para jugar en línea hay que abrir el juego desde su servidor (el contenedor). Así abierto solo se puede jugar en esta pantalla.');
        if (st.players.filter(p => p.type === 'human').length !== 1) return this.msg('Partida en línea', 'En una partida en línea, «Humano» eres solo tú: tus amigos van como «Invitado (en línea)» y cada uno juega desde su navegador.');
        if (!first.name) { $('pn' + [0, 1, 2, 3].find(i => $('pt' + i).value === 'human')).focus(); return this.msg('Partida en línea', 'Escribe tu nombre: así te verán los jugadores que invites.'); }
        if (Net.locked && !(await Net.askKey())) return;
        st.online = true;
        st.host = st.players.findIndex(p => p.type === 'human');
        // las invitaciones de las tarjetas (puede que ya enviadas): cada una, para el jugador que sale de su tarjeta
        const tokens = {};
        for (let i = 0, k = 0; i < 4; i++) {
          const t = $('pt' + i).value;
          if (t === 'none') continue;
          if (t === 'friend') tokens[k] = Online.draftToken(i);
          k++;
        }
        st.invite = { id: Online.draft().id, tokens };
        for (const p of st.players) if (p.type === 'friend') p.type = 'human';
      }
      this.startGame(st);
    };
    if (Net.ready) Net.ready.then(() => this.menuNet());
  },
  /* Lo que depende del servidor: amigos en línea, «Continuar», partidas en línea y estado */
  async menuNet() {
    const $ = id => document.getElementById(id);
    if (!this.inMenu || !$('mNet')) return;
    for (let i = 0; i < 4; i++) {
      const o = $('pt' + i) && $('pt' + i).querySelector('option[value=friend]');
      if (o) { o.disabled = !Net.server; o.title = Net.server ? '' : 'Necesita el servidor del juego'; }
    }
    $('mNet').innerHTML = !Net.server ? 'Sin servidor: las partidas se guardan en este navegador. Para jugar en línea con amigos, abre el juego desde su servidor (ver README).'
      : Net.locked ? 'Este servidor pide una clave para guardar y crear partidas en línea. <button class="mini" id="mKey">Introducir la clave</button>'
        : 'Conectado al servidor: las partidas se guardan en él y puedes jugar en línea con amigos.';
    if ($('mKey')) $('mKey').onclick = async () => { if (await Net.askKey()) this.menuNet(); };
    Online.menuList($('mOnline'));
    // «Continuar»: la partida más reciente, guardada o en línea
    const { saves } = await Saves.list();
    const b = $('mContinue'), s = saves[0], on = Net.server ? Online.list().find(e => e.name) : null;
    if (!b || !this.inMenu || (!s && !on)) return;
    b.classList.remove('hidden');
    if (on && (!s || (on.when || 0) > (s.when || 0))) {
      b.innerHTML = `${Art.uiImg('ui_end', 2)} Continuar<br><small>En línea · ${U.esc(on.title || on.id)} · como ${U.esc(on.name)}</small>`;
      b.onclick = () => Online.join(on.id, on.token).catch(e => this.msg('Partida en línea', `No se pudo entrar: ${U.esc(e.message)}`));
      return;
    }
    b.innerHTML = `${Art.uiImg('ui_end', 2)} Continuar<br><small>${U.esc(s.name)}${s.info && s.info.date ? ' · ' + U.esc(s.info.date) : ''}</small>`;
    b.onclick = async () => {
      try { this.loadState(await Saves.get(s)); } catch (e) { this.msg('Error', 'No se pudo cargar: ' + U.esc(e.message)); }
    };
  },
  genOpts() {
    const d = MapGen.defaults(), g = this.prefs.gen || {};
    for (const k in d) if (g[k] >= 0 && g[k] <= 2) d[k] = g[k];
    return d;
  },
  async startGame(setup) {
    while (this.modalStack.length) this.modalStack[0].close();
    Game.busy = 0; Game.aiTurn = false;
    // los mapas grandes tardan unos segundos: se avisa antes de bloquear la página
    const btn = document.getElementById('mStart');
    if (btn && setup.size >= 96) {
      btn.disabled = true; btn.textContent = 'Generando el mapa…';
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    const prevG = G;
    Game.newGame(setup);
    if (setup.online) {
      Game.viewer = setup.host;
      try { await Online.create(setup.invite); } catch (e) {
        G = prevG;
        if (G) Game.rebuildIndex();
        this.showMenu();
        return this.msg('Partida en línea', `No se pudo crear la partida en el servidor: ${U.esc(e.message)}`);
      }
    } else if (Online.id) Online.detach();
    Saves.begin();
    this.showGame();
    R.prerender();
    const p = G.players[Game.viewer];
    const c = Game.castlesOf(p.idx)[0];
    R.centerOn(c.x, c.y);
    if (G.online) { this.refresh(); await Online.dialog(true); return Online.resume(); }
    await Game.startTurn();
  },
};
