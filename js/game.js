'use strict';
/* Estado y reglas del juego */
let G = null;

const Game = {
  objMap: new Map(),
  busy: 0,
  aiTurn: false,
  viewer: 0,

  /* ---------- Acceso al estado ---------- */
  idx(x, y) { return y * G.w + x; },
  inb(x, y) { return x >= 0 && y >= 0 && x < G.w && y < G.h; },
  rebuildIndex() { this.objMap = new Map(); for (const o of G.objects) this.objMap.set(this.idx(o.x, o.y), o); },
  objAt(x, y) { return this.objMap.get(this.idx(x, y)); },
  heroAt(x, y) { return G.heroes.find(h => !h.garrison && h.x === x && h.y === y); },
  obj(id) { return G.objects.find(o => o.id === id); },
  hero(id) { return G.heroes.find(h => h.id === id); },
  castles() { return G.objects.filter(o => o.type === 'castle'); },
  castlesOf(pid) { return G.objects.filter(o => o.type === 'castle' && o.owner === pid); },
  heroesOf(pid) { return G.heroes.filter(h => h.owner === pid); },
  cur() { return G.players[G.cur]; },
  addObj(o) { o.id = G.nextId++; G.objects.push(o); this.objMap.set(this.idx(o.x, o.y), o); return o; },
  removeObj(o) {
    const i = G.objects.indexOf(o);
    if (i >= 0) G.objects.splice(i, 1);
    if (this.objMap.get(this.idx(o.x, o.y)) === o) this.objMap.delete(this.idx(o.x, o.y));
  },
  passable(x, y) { const i = this.idx(x, y); return G.terrain[i] !== D.WATER && !G.obst[i] && !this.castleFoot().has(i); },
  /* El edificio del castillo ocupa 3×2 casillas: solo se entra por la puerta (la casilla del castillo) */
  CASTLE_FOOT: [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0]],
  castleFoot() {
    if (this._footG !== G) {
      const m = new Map();
      for (const o of G.objects) if (o.type === 'castle') for (const [dx, dy] of this.CASTLE_FOOT) {
        const x = o.x + dx, y = o.y + dy;
        if (this.inb(x, y)) m.set(this.idx(x, y), o);
      }
      this._footG = G; this._foot = m;
    }
    return this._foot;
  },
  /* Castillo cuyo edificio ocupa la casilla (puerta incluida) */
  castleAt(x, y) {
    const o = this.objAt(x, y);
    return o && o.type === 'castle' ? o : this.castleFoot().get(this.idx(x, y)) || null;
  },
  tileCost(x, y) { const i = this.idx(x, y); return G.road[i] ? D.ROAD_COST : D.TERRAIN[G.terrain[i]].cost; },
  /* Humano que juega en esta pantalla (en una partida en línea, solo el de este navegador) */
  isHuman(pid) { return pid >= 0 && !!G.players[pid] && G.players[pid].type === 'human' && (!G.online || pid === Online.seat); },
  newId() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); },
  /* Aviso para un jugador en línea que no está delante: lo ve al empezar su turno */
  tell(pid, text) {
    if (!G.online || pid < 0 || !G.players[pid] || G.players[pid].type !== 'human' || this.isHuman(pid)) return;
    G.news = G.news || {};
    G.news[pid] = (G.news[pid] || []).concat(text).slice(-20);
  },
  ownerName(pid) { return pid < 0 ? 'Neutral' : G.players[pid].name; },
  // sin partida (en el menú) vale el color del asiento, que es el mismo que tendrá el jugador
  ownerColor(pid) { return pid < 0 ? D.NEUTRAL_COLOR : G && G.players[pid] ? G.players[pid].color : (D.PLAYER_COLORS[pid] || {}).c || D.NEUTRAL_COLOR; },
  dateStr() {
    const d = G.day - 1;
    return `Mes ${Math.floor(d / 28) + 1} · Semana ${Math.floor(d / 7) % 4 + 1} · Día ${d % 7 + 1}`;
  },

  /* ---------- Héroes ---------- */
  bonus(h) {
    const b = { att: 0, def: 0, int: 0, pow: 0, move: 0, vision: 0, gold: 0, hp: 0, speed: 0 };
    for (const a of h.arts) for (const [k, v] of Object.entries(D.ARTIFACTS[a].b)) b[k] += v;
    return b;
  },
  stat(h, k) { return h[k] + this.bonus(h)[k]; },
  maxMana(h) { return 10 * this.stat(h, 'int'); },
  manaRegen(h) { return 2 + this.stat(h, 'int') + this.skillVal(h, 'misticismo'); },
  maxMove(h) {
    let slow = 99;
    for (const s of h.army) if (s) slow = Math.min(slow, D.CR[s.cid].spd);
    if (slow === 99) slow = 4;
    const b = this.bonus(h);
    return Math.round((1300 + 50 * Math.min(slow + b.speed, 10) + b.move) * (1 + this.skillVal(h, 'logistica') / 100));
  },
  vision(h) { return 5 + this.bonus(h).vision + this.skillVal(h, 'exploracion'); },

  /* ---------- Habilidades ---------- */
  skill(h, k) { const s = h && h.skills ? h.skills.find(x => x.k === k) : null; return s ? s.lv : 0; },
  skillVal(h, k) { return D.skillVal(k, this.skill(h, k)); },
  startSkills(h) { return [{ k: D.START_SKILL[D.FACTIONS[h.fac].id][h.cls], lv: 1 }]; },
  learnSkill(h, k) {
    if (!k || !D.SKILLS[k]) return;
    if (!h.skills) h.skills = [];
    const s = h.skills.find(x => x.k === k);
    if (s) s.lv = Math.min(3, s.lv + 1);
    else if (h.skills.length < D.SKILL_MAX) h.skills.push({ k, lv: 1 });
  },
  /* Las dos habilidades que se ofrecen al subir de nivel: si puede, un nivel más de una que ya conoce y una nueva.
     rng: los dados (los del combate en directo, para que los dos navegadores ofrezcan lo mismo) */
  skillOptions(h, rng) {
    const known = h.skills || [], w = k => D.SKILLS[k].w[h.cls] || 1;
    const up = known.filter(s => s.lv < 3).map(s => s.k);
    const fresh = known.length < D.SKILL_MAX ? Object.keys(D.SKILLS).filter(k => !known.some(s => s.k === k)) : [];
    const out = [];
    const take = list => {
      list = list.filter(k => !out.includes(k));
      if (list.length) out.push(list[U.weighted(list.map(w), rng)]);
    };
    take(up); take(fresh);
    if (out.length < 2) { take(up); take(fresh); }
    return out.slice(0, 2);
  },
  /* Mejora de un nivel: un atributo y una habilidad (en partidas antiguas, solo el nombre del atributo) */
  applyLevel(h, pk) {
    if (typeof pk === 'string') pk = { st: pk };
    if (!pk) return;
    if (['att', 'def', 'int', 'pow'].includes(pk.st)) h[pk.st]++;
    if (pk.sk) this.learnSkill(h, pk.sk);
  },

  createHero(fac, cls) {
    if (cls === undefined) cls = U.ri(0, 1);
    const F = D.FACTIONS[fac];
    const used = new Set(G.heroes.map(h => h.name));
    for (const p of G.players) for (const t of (p.tavern || [])) if (t) used.add(t.name);
    const cand = F.names.filter(n => !used.has(n[0]));
    const [name, fem] = cand.length ? U.pick(cand) : [U.pick(F.names)[0] + ' II', 0];
    const st = cls === 0 ? { att: 2, def: 2, int: 1, pow: 1 } : { att: 1, def: 0, int: 2, pow: 2 };
    const h = Object.assign({
      id: G.nextId++, name, fem, fac, cls, portrait: cls === 0 ? (fem ? '👸' : '🤴') : (fem ? '🧝' : '🧙'),
      owner: -1, x: -1, y: -1, level: 1, xp: 0, mana: 0, move: 0,
      army: new Array(7).fill(null), arts: [], spells: cls === 1 ? ['flecha'] : [], dest: null,
    }, st);
    h.skills = this.startSkills(h);
    h.mana = this.maxMana(h);
    this.starterArmy(h, false);
    return h;
  },
  starterArmy(h, small) {
    const cr = D.FACTIONS[h.fac].creatures;
    h.army[0] = { cid: cr[0], n: small ? U.ri(6, 10) : U.ri(12, 20) };
    if (!small) h.army[1] = { cid: cr[1], n: U.ri(3, 6) };
  },
  heroClass(h) { return D.FACTIONS[h.fac].classes[h.cls][h.fem ? 1 : 0]; },
  refreshTavern(p) { p.tavern = [null, null]; p.tavern = [this.createHero(p.fac), this.createHero(U.ri(0, 5))]; },

  killHero(h, retreated) {
    const i = G.heroes.indexOf(h);
    if (i < 0) return;
    G.heroes.splice(i, 1);
    const p = G.players[h.owner];
    h.army = new Array(7).fill(null); h.x = -1; h.y = -1; h.dest = null;
    if (retreated && p) { h.owner = -1; h.mana = 0; p.tavern[0] = h; }
    UI.onHeroGone(h);
  },

  /* ---------- Ejércitos ---------- */
  armyAdd(army, cid, n) {
    for (const s of army) if (s && s.cid === cid) { s.n += n; return true; }
    const i = army.indexOf(null);
    if (i < 0) return false;
    army[i] = { cid, n };
    return true;
  },
  /* ---------- Héroe en la guarnición ----------
     Como en los clásicos del género: el héroe sube a la fila de la guarnición, sale del mapa (la puerta
     queda libre para otro héroe o para contratar uno) y su ejército pasa a ser la guarnición del castillo. */
  garrisonHero(c) { return G.heroes.find(h => h.garrison === c.id) || null; },
  garArmy(c) { const gh = this.garrisonHero(c); return gh ? gh.army : c.garrison; },
  /* Sube a la guarnición al héroe que está de visita; si ya hay uno, se intercambian. Devuelve el motivo si no se puede */
  enterGarrison(h, c) {
    if (h.garrison === c.id) return null;
    if (h.garrison || c.owner !== h.owner || h.x !== c.x || h.y !== c.y) return 'El héroe tiene que estar de visita en el castillo.';
    const gh = this.garrisonHero(c);
    if (gh) { gh.garrison = null; gh.x = c.x; gh.y = c.y; }
    else {
      // las tropas que ya guardaban el castillo se unen al ejército del héroe
      const army = h.army.map(s => s && { cid: s.cid, n: s.n });
      for (const s of c.garrison) if (s && !this.armyAdd(army, s.cid, s.n)) return `Las tropas de la guarnición no caben en el ejército de ${h.name} (máximo 7 tipos de criatura): junta o deja libre algún hueco antes.`;
      for (let i = 0; i < 7; i++) h.army[i] = army[i] || null;
      c.garrison = new Array(7).fill(null);
    }
    h.garrison = c.id; h.dest = null;
    return null;
  },
  /* Baja al héroe de la guarnición a la puerta; si hay otro héroe de visita, se intercambian */
  leaveGarrison(h) {
    if (!h.garrison) return null;
    const c = this.obj(h.garrison);
    const v = this.heroAt(c.x, c.y);
    if (v && v.owner !== h.owner) return 'Hay un enemigo en la puerta.';
    h.garrison = null; h.x = c.x; h.y = c.y;
    if (v) { v.garrison = c.id; v.dest = null; }
    return null;
  },
  armyCount(army) { return army.filter(Boolean).length; },
  armyValue(army) { return army.reduce((t, s) => t + (s ? s.n * D.unitValue(s.cid) : 0), 0); },
  heroStr(h) {
    const mag = h.spells.some(s => !D.SPELLS[s].adventure) ? 0.025 * this.stat(h, 'pow') : 0;
    return this.armyValue(h.army) * (1 + 0.05 * (this.stat(h, 'att') + this.stat(h, 'def')) + mag);
  },
  castleStr(c) {
    const gh = this.garrisonHero(c);
    const wall = this.wallFactor(c);
    let v = (gh ? this.heroStr(gh) : this.armyValue(c.garrison)) * wall;
    const h = this.heroAt(c.x, c.y);
    if (h && h.owner === c.owner) v += this.heroStr(h) * (1 + (wall - 1) / 2);
    return v;
  },
  /* Muralla, foso y torres: lo que valen de más los defensores de un castillo (con la Ciudadela y el Castillo, algo más) */
  wallFactor(c) { return c && c.built && c.built.fort ? 1.3 * (c.built.moat ? 1.1 : 1) * (c.built.citadel ? 1.05 : 1) * (c.built.castle ? 1.1 : 1) : 1; },
  monsterStr(o) { return o.n * D.unitValue(o.cid); },
  threat(myStr, theirStr) {
    const r = myStr / Math.max(1, theirStr);
    if (r > 2.5) return ['Trivial', '#7fd17f'];
    if (r > 1.4) return ['Fácil', '#b5d96a'];
    if (r > 0.9) return ['Equilibrada', '#e8c95a'];
    if (r > 0.55) return ['Difícil', '#e8904a'];
    return ['Mortal', '#e05050'];
  },

  /* ---------- Niebla ---------- */
  reveal(pid, x, y, r) {
    if (pid < 0) return;
    const ex = G.players[pid].explored;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + r) continue;
      const xx = x + dx, yy = y + dy;
      if (this.inb(xx, yy)) ex[this.idx(xx, yy)] = 1;
    }
    if (pid === this.viewer) R.fogDirty = true;
  },
  explored(pid, x, y) { return G.players[pid].explored[this.idx(x, y)] === 1; },

  /* ---------- Movimiento ---------- */
  guardMap() {
    const m = new Map();
    for (const o of G.objects) {
      if (o.type !== 'monster') continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = o.x + dx, y = o.y + dy;
        if (!this.inb(x, y) || !this.passable(x, y)) continue;
        const k = this.idx(x, y);
        if (this.objMap.has(k)) continue;
        if (!m.has(k)) m.set(k, o);
      }
    }
    return m;
  },
  /* Monstruo que vigila un objeto (está en una casilla vecina): hay que vencerlo antes de cogerlo */
  guardOf(o) {
    if (!o || o.type === 'monster' || o.type === 'castle') return null;
    let best = null;
    for (const m of G.objects) {
      if (m.type !== 'monster' || U.cheb(m.x, m.y, o.x, o.y) !== 1) continue;
      if (!best || this.monsterStr(m) > this.monsterStr(best)) best = m;
    }
    return best;
  },
  dijkstra(h) {
    const W = G.w, N = G.w * G.h;
    const dist = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const guard = this.guardMap();
    const heroIdx = new Set(G.heroes.filter(o => o !== h && !o.garrison).map(o => this.idx(o.x, o.y)));
    const s = this.idx(h.x, h.y);
    dist[s] = 0;
    const heap = new Heap(); heap.push(s, 0);
    while (heap.size) {
      const [u, du] = heap.pop();
      if (du > dist[u]) continue;
      if (u !== s && (this.objMap.has(u) || heroIdx.has(u) || guard.has(u))) continue;
      const ux = u % W, uy = (u / W) | 0;
      for (const [dx, dy] of U.DIRS8) {
        const vx = ux + dx, vy = uy + dy;
        if (vx < 0 || vy < 0 || vx >= W || vy >= G.h) continue;
        if (!this.passable(vx, vy)) continue;
        const v = vy * W + vx;
        const nd = du + this.tileCost(vx, vy) * (dx && dy ? 1.414 : 1);
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; heap.push(v, nd); }
      }
    }
    return { dist, prev, s, guard };
  },
  monsterApproach(dj, m) {
    let best = -1, bd = Infinity;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = m.x + dx, y = m.y + dy;
      if (!this.inb(x, y)) continue;
      const k = this.idx(x, y);
      if (k === dj.s && (dx || dy)) return { k, d: 0, adjacent: true };
      if (dj.guard.get(k) === m && dj.dist[k] < bd) { bd = dj.dist[k]; best = k; }
    }
    return best >= 0 ? { k: best, d: bd } : null;
  },
  pathTo(h, tx, ty, dj) {
    dj = dj || this.dijkstra(h);
    let t = this.idx(tx, ty);
    if (t === dj.s) return null;
    const o = this.objMap.get(t);
    if (!isFinite(dj.dist[t])) {
      if (o && o.type === 'monster') {
        const a = this.monsterApproach(dj, o);
        if (!a) return null;
        if (!a.adjacent) t = a.k;
      } else return null;
    }
    if (t === dj.s) return null;
    const tiles = [];
    let u = t;
    while (u !== dj.s) {
      tiles.push(u);
      u = dj.prev[u];
      if (u < 0) { if (tiles.length === 1 && o && o.type === 'monster') break; return null; }
    }
    tiles.reverse();
    const steps = [];
    let rem = h.move, day = 0, px = h.x, py = h.y;
    const max = this.maxMove(h);
    for (const k of tiles) {
      const x = k % G.w, y = (k / G.w) | 0;
      const ob = this.objMap.get(k), hh = G.heroes.find(e => e !== h && !e.garrison && e.x === x && e.y === y);
      const interact = !!(ob || hh);
      const diag = x !== px && y !== py;
      const cost = (interact && !(ob && ob.type === 'castle')) ? 0 : Math.round(this.tileCost(x, y) * (diag ? 1.414 : 1));
      if (rem < cost || (cost === 0 && rem <= 0)) { day++; rem = max; }
      rem -= cost;
      const combat = (ob && ob.type === 'monster') || (hh && hh.owner !== h.owner) ||
        (ob && ob.type === 'castle' && ob.owner !== h.owner) || (!interact && dj.guard.has(k)) || (!hh && !!this.guardOf(ob));
      steps.push({ x, y, cost, day, interact, combat });
      px = x; py = y;
    }
    return steps;
  },

  async moveHero(h, steps, opts) {
    opts = opts || {};
    if (!steps || !steps.length) return false;
    this.busy++;
    let progress = false, completed = false;
    try {
      for (let i = 0; i < steps.length; i++) {
        if (G.over || !G.heroes.includes(h)) break;
        const st = steps[i];
        const o = this.objAt(st.x, st.y), other = this.heroAt(st.x, st.y);
        if (o || other) {
          if (o && o.type === 'castle' && !other) { if (h.move < st.cost) break; }
          else if (h.move <= 0) break;
          progress = true; completed = true;
          // los monstruos que vigilan el objeto atacan primero
          let gm, n = 0;
          while (!other && (gm = this.guardOf(o)) && n++ < 3) {
            await this.fightMonster(h, gm);
            if (G.over || !G.heroes.includes(h) || G.objects.includes(gm)) break;
          }
          if (G.over || !G.heroes.includes(h) || (gm && G.objects.includes(gm))) break;
          await this.interact(h, o, other, st);
          break;
        }
        if (U.cheb(h.x, h.y, st.x, st.y) !== 1) break;
        if (h.move < st.cost) break;
        h.move -= st.cost;
        const fx = h.x, fy = h.y;
        if (st.x !== fx) h.face = st.x < fx ? -1 : 1;
        h.x = st.x; h.y = st.y; progress = true;
        this.reveal(h.owner, h.x, h.y, this.vision(h));
        if (!opts.ai || this.seenByViewer(fx, fy) || this.seenByViewer(h.x, h.y)) {
          await R.animateHero(h, fx, fy, opts.ai ? 70 : 105);
        }
        if (i === steps.length - 1) completed = true;
        const gm = this.guardMap().get(this.idx(h.x, h.y));
        if (gm) { completed = true; await this.fightMonster(h, gm); break; }
      }
    } finally {
      this.busy--;
    }
    if (completed) h.dest = null;
    UI.refresh();
    return progress;
  },
  seenByViewer(x, y) { return G.players[this.viewer] && this.explored(this.viewer, x, y); },

  /* ---------- Interacciones ---------- */
  async note(h, title, html) {
    if (this.isHuman(h.owner)) await UI.msg(title, html);
  },
  async interact(h, o, other, st) {
    const p = G.players[h.owner];
    const human = p.type === 'human';
    if (other) {
      if (other.owner === h.owner) {
        if (human) await UI.exchange(h, other);
        return;
      }
      const castle = (o && o.type === 'castle') ? o : null;
      const res = await this.battle(h, { hero: other, army: other.army, owner: other.owner, castle }, castle ? { kind: 'enter', castle: castle.id, cost: st ? st.cost : 0 } : null);
      if (res.handled || !res.attackerWon || !castle) return;
    }
    if (!o) return;
    switch (o.type) {
      case 'castle': return this.enterCastle(h, o, st);
      case 'monster': return this.fightMonster(h, o);
      case 'mine': {
        const m = D.MINES[o.kind];
        if (o.owner !== h.owner) {
          o.owner = h.owner;
          this.reveal(h.owner, o.x, o.y, 3);
          if (human || this.seenByViewer(o.x, o.y)) UI.feed(`${p.name} toma ${m.name.toLowerCase()} (+${m.amt} ${D.RES_NAME[m.res].toLowerCase()}/día)`);
          await this.note(h, m.name, `<div class="bigIcon">${Art.img(Art.mine(o.kind, o.owner), 4)}</div>La ${m.name.toLowerCase()} ahora es tuya.<br>Producirá <b>${m.amt} de ${D.RES_NAME[m.res].toLowerCase()}</b> cada día.`);
        }
        return;
      }
      case 'res': {
        p.res[o.res] += o.amt;
        this.removeObj(o);
        R.float(o.x, o.y, `+${o.amt}`, null, Art.trim(Art.spr('ri_' + o.res)));
        if (human) UI.feed(`Recoges ${o.amt} de ${D.RES_NAME[o.res].toLowerCase()}`);
        return;
      }
      case 'urn': {
        const gold = U.ri(3, 7) * 100;
        const res = D.pickRes();
        const amt = D.isRare(res) ? U.ri(1, 3) : U.ri(3, 6);
        p.res.gold += gold; p.res[res] += amt;
        this.removeObj(o);
        R.float(o.x, o.y, `+${gold}`, null, Art.trim(Art.spr('ri_gold')));
        R.float(o.x, o.y + 0.45, `+${amt}`, null, Art.trim(Art.spr('ri_' + res)));
        if (human) UI.feed(`Urna antigua: ${gold} de oro y ${amt} de ${D.RES_NAME[res].toLowerCase()}`);
        return;
      }
      case 'chest': {
        const lvl = U.ri(1, 3), gold = 500 + 500 * lvl, xp = gold - 500 + (lvl === 1 ? 250 : 0);
        this.removeObj(o);
        let choice;
        if (human) choice = await UI.msg('Cofre del tesoro', `<div class="bigIcon">${Art.img(Art.spr('chest'), 5)}</div>Has encontrado un cofre lleno de monedas. Puedes quedarte el oro o repartirlo entre los campesinos a cambio de su sabiduría.`, [`${Art.resIcon('gold')} ${gold} de oro`, `${Art.uiImg('ui_star', 2)} ${xp} de experiencia`]);
        else choice = p.res.gold < 6000 ? 0 : 1;
        if (choice === 0) { p.res.gold += gold; R.float(o.x, o.y, `+${gold}`, null, Art.trim(Art.spr('ri_gold'))); }
        else await this.gainXp(h, xp);
        return;
      }
      case 'art': {
        const a = D.ARTIFACTS[o.art];
        h.arts.push(o.art);
        this.removeObj(o);
        // los hallazgos de la IA solo se anuncian si ocurren en terreno que el jugador ya ha explorado
        if (human || this.seenByViewer(o.x, o.y)) UI.feed(`${h.name} encuentra: ${a.name}`);
        await this.note(h, 'Artefacto', `<div class="bigIcon">${Art.artImg(o.art, 5)}</div>${D.artTip(o.art)}`);
        return;
      }
      case 'site': return this.visitSite(h, o);
      case 'bank': return this.visitBank(h, o);
      case 'campfire': {
        const gold = U.ri(4, 6) * 100, res = D.pickRes(), amt = D.isRare(res) ? U.ri(2, 4) : U.ri(4, 6);
        p.res.gold += gold; p.res[res] += amt;
        this.removeObj(o);
        R.float(o.x, o.y, `+${gold}`, null, Art.trim(Art.spr('ri_gold')));
        R.float(o.x, o.y + 0.45, `+${amt}`, null, Art.trim(Art.spr('ri_' + res)));
        if (human) UI.feed(`Hoguera abandonada: ${gold} de oro y ${amt} de ${D.RES_NAME[res].toLowerCase()}`);
        return;
      }
      case 'wagon': case 'remains': {
        this.removeObj(o);
        const roll = Math.random(), P = D.PICKUPS[o.type];
        if (roll < (o.type === 'wagon' ? 0.4 : 0.5)) {
          const art = U.pick(D.ART_BY_TIER[roll < 0.08 ? 2 : 1]);
          h.arts.push(art);
          if (human || this.seenByViewer(o.x, o.y)) UI.feed(`${h.name} encuentra: ${D.ARTIFACTS[art].name}`);
          return this.note(h, P.name, `<div class="bigIcon">${Art.artImg(art, 5)}</div>Entre los restos hay un artefacto.<br>${D.artTip(art)}`);
        }
        if (o.type === 'wagon' && roll < 0.85) {
          const res = D.pickRes(), amt = D.isRare(res) ? U.ri(2, 4) : U.ri(3, 6);
          p.res[res] += amt;
          R.float(o.x, o.y, `+${amt}`, null, Art.trim(Art.spr('ri_' + res)));
          if (human) UI.feed(`Carro abandonado: ${amt} de ${D.RES_NAME[res].toLowerCase()}`);
          return;
        }
        if (o.type === 'remains') {
          const gold = U.ri(3, 5) * 100;
          p.res.gold += gold;
          R.float(o.x, o.y, `+${gold}`, null, Art.trim(Art.spr('ri_gold')));
          if (human) UI.feed(`Restos de un aventurero: ${gold} de oro`);
          return;
        }
        return this.note(h, P.name, 'Alguien llegó antes: el carro está vacío.');
      }
      case 'sign':
        if (human) await UI.msg(U.esc(o.title), `<div class="bigIcon">${Art.img(Art.spr('obj_sign'), 4)}</div><div class="story">${Scen.html(o.text)}</div>`);
        return;
      case 'dwelling': {
        if (human) await UI.dwelling(h, o);
        else {
          const c = D.CR[o.cid];
          const n = Math.min(o.avail, Math.floor(p.res.gold / c.gold));
          if (n > 0 && this.armyAdd(h.army, o.cid, n)) { p.res.gold -= n * c.gold; o.avail -= n; }
          o.owner = h.owner;
        }
        return;
      }
    }
  },
  async visitSite(h, o) {
    const s = D.SITES[o.kind];
    const human = this.isHuman(h.owner);
    if (s.stat) {
      if (o.visited[h.id]) return this.note(h, s.name, 'Ya has aprendido todo lo que este lugar puede enseñarte.');
      o.visited[h.id] = 1; h[s.stat]++;
      R.float(o.x, o.y, '+1', null, Art.trim(Art.stat(s.stat)));
      return this.note(h, s.name, `<div class="bigIcon">${Art.img(Art.spr('site_' + o.kind), 5)}</div>${U.esc(h.name)} gana <b>+1 ${D.STAT_NAME[s.stat]}</b>.`);
    }
    switch (o.kind) {
      case 'fountain':
        if (o.visited[h.id] === G.day) return this.note(h, s.name, 'El agua aún no ha recuperado su poder. Vuelve mañana.');
        o.visited[h.id] = G.day;
        h.mana = Math.max(h.mana, this.maxMana(h));
        return this.note(h, s.name, `<div class="bigIcon">${Art.img(Art.spr('site_fountain'), 5)}</div>El maná de ${U.esc(h.name)} se restaura por completo.`);
      case 'stable':
        if (o.visited[h.id] === G.day) return this.note(h, s.name, 'Tus monturas ya descansaron aquí hoy.');
        o.visited[h.id] = G.day; h.move += 500;
        R.float(o.x, o.y, '+500', null, Art.trim(Art.spr('art_botas')));
        return this.note(h, s.name, `<div class="bigIcon">${Art.img(Art.spr('site_stable'), 5)}</div>Monturas frescas: <b>+500 de movimiento</b> hoy.`);
      case 'tower':
        o.visited['p' + h.owner] = 1;
        this.reveal(h.owner, o.x, o.y, 13);
        return this.note(h, s.name, `<div class="bigIcon">${Art.img(Art.spr('site_tower'), 4)}</div>Desde lo alto de la torre divisas las tierras de alrededor.`);
      case 'academy':
        if (o.visited[h.id]) return this.note(h, s.name, 'Ya has estudiado aquí.');
        o.visited[h.id] = 1;
        if (human) await UI.msg(s.name, `<div class="bigIcon">${Art.img(Art.spr('site_academy'), 5)}</div>Los viejos maestros te enseñan sus secretos: <b>+1000 de experiencia</b>.`);
        return this.gainXp(h, 1000);
      case 'windmill': {
        const week = Math.floor((G.day - 1) / 7);
        if (o.week === week) return this.note(h, s.name, 'El molinero ya ha repartido la cosecha de esta semana. Vuelve la semana que viene.');
        o.week = week;
        const res = D.pickRes(null, true);
        const amt = res === 'gold' ? U.ri(5, 10) * 100 : D.isRare(res) ? U.ri(2, 4) : U.ri(4, 7);
        G.players[h.owner].res[res] += amt;
        R.float(o.x, o.y, `+${amt}`, null, Art.trim(Art.spr('ri_' + res)));
        return this.note(h, s.name, `<div class="bigIcon">${Art.img(Art.spr('obj_windmill'), 4)}</div>El molinero te entrega <b>${amt} de ${D.RES_NAME[res].toLowerCase()}</b>.`);
      }
      case 'tree': {
        if (o.visited[h.id]) return this.note(h, s.name, 'El árbol ya te ha enseñado todo lo que sabe.');
        o.visited[h.id] = 1;
        if (human) await UI.msg(s.name, `<div class="bigIcon">${Art.img(Art.spr('obj_tree'), 4)}</div>Las hojas doradas susurran saberes antiguos: <b>${U.esc(h.name)} sube de nivel</b>.`);
        return this.gainXp(h, D.xpForLevel(h.level + 1) - h.xp, true);
      }
      case 'shrine': {
        const sp = D.SPELLS[o.spell];
        if (h.spells.includes(o.spell)) return this.note(h, s.name, `Ya conoces el hechizo ${Art.spellImg(o.spell, 2)} ${sp.name}.`);
        h.spells.push(o.spell);
        return this.note(h, s.name, `<div class="bigIcon">${Art.img(Art.spr('site_shrine'), 5)}</div>${U.esc(h.name)} aprende <b>${sp.name}</b>.<br><span class="muted">${D.spellDesc(o.spell, this.stat(h, 'pow'))}</span>`);
      }
    }
  },
  /* Lugares custodiados (cripta): se lucha contra sus guardianes y se cobra el botín */
  async visitBank(h, o) {
    const B = D.BANKS[o.kind], human = this.isHuman(h.owner), p = G.players[h.owner];
    if (o.looted) return this.note(h, B.name, 'Ya la saquearon: no queda nada de valor.');
    if (human) {
      const army = o.army.filter(Boolean).map(s => `${Art.crImg(s.cid, 1)} ${D.countWord(s.n).toLowerCase()} · ${D.CR[s.cid].name}`).join('<br>');
      const r = await UI.msg(B.name, `<div class="bigIcon">${Art.img(Art.spr(B.spr), 4)}</div>${B.desc}<br><br><b>Guardianes</b><br>${army}<br>${UI.threatHtml(this.armyValue(o.army))}`, [`${Art.uiImg('stat_att', 2)} Entrar y luchar`, 'Marcharse']);
      if (r !== 0) return;
    }
    const res = await this.battle(h, { hero: null, army: o.army, owner: -1 });
    if (!res.attackerWon || !G.heroes.includes(h)) return;
    o.looted = true;
    p.res.gold += o.gold;
    R.float(o.x, o.y, `+${o.gold}`, null, Art.trim(Art.spr('ri_gold')));
    let got = `<b>${o.gold} de oro</b>`;
    if (o.art) { h.arts.push(o.art); got += ` y <b>${D.ARTIFACTS[o.art].name}</b>`; }
    if (human || this.seenByViewer(o.x, o.y)) UI.feed(`${h.name} saquea ${B.name.toLowerCase()}: ${o.gold} de oro${o.art ? ' y ' + D.ARTIFACTS[o.art].name : ''}`);
    if (human) await UI.msg(B.name, `<div class="bigIcon">${o.art ? Art.artImg(o.art, 5) : Art.img(Art.spr(B.spr), 4)}</div>Entre el polvo encuentras ${got}.`);
  },
  async enterCastle(h, c, st) {
    const p = G.players[h.owner];
    if (c.owner === h.owner) {
      if (h.move < st.cost) return;
      h.move -= st.cost;
      const fx = h.x, fy = h.y;
      h.x = c.x; h.y = c.y;
      if (p.type === 'human' || this.seenByViewer(c.x, c.y)) await R.animateHero(h, fx, fy, 90);
      const msgs = this.visitCastle(h, c);
      if (p.type === 'human') {
        if (msgs.length) UI.feed(msgs.join(' · '));
        await UI.openCastle(c);
      } else AI.atCastle(h);
      return;
    }
    const gh = this.garrisonHero(c), then = { kind: 'capture', castle: c.id, cost: st ? st.cost : 0 };
    if (gh) {
      const res = await this.battle(h, { hero: gh, army: gh.army, owner: c.owner, castle: c }, then);
      if (res.handled || !res.attackerWon) return;
    } else if (this.armyCount(c.garrison) > 0) {
      const res = await this.battle(h, { hero: null, army: c.garrison, owner: c.owner, castle: c }, then);
      if (res.handled || !res.attackerWon) return;
    }
    return this.captureCastle(h, c, st);
  },
  async captureCastle(h, c, st) {
    if (!G.heroes.includes(h)) return;
    const p = G.players[h.owner];
    const prev = c.owner;
    c.owner = h.owner;
    c.garrison = new Array(7).fill(null);
    h.move = Math.max(0, h.move - st.cost);
    h.x = c.x; h.y = c.y;
    this.reveal(h.owner, c.x, c.y, 8);
    this.visitCastle(h, c);
    if (p.type === 'human' || this.isHuman(prev) || this.seenByViewer(c.x, c.y)) UI.feed(`${p.name} conquista ${c.name}${prev >= 0 ? ' a ' + G.players[prev].name : ''}.`);
    if (p.type === 'human') await UI.msg('¡Castillo conquistado!', `<div class="bigIcon">${Art.img(Art.castle(c.fac, c.owner), 4)}</div><b>${U.esc(c.name)}</b> (${D.FACTIONS[c.fac].name}) ahora te pertenece.`);
    else if (this.isHuman(prev)) await UI.msg('Castillo perdido', `<div class="bigIcon">${Art.img(Art.castle(c.fac, c.owner), 4)}</div>${p.name} ha conquistado <b>${U.esc(c.name)}</b>.`);
    this.tell(prev, `${p.name} te ha conquistado ${c.name}.`);
    await this.checkElimination();
  },
  visitCastle(h, c) {
    const msgs = [];
    const learned = [];
    for (let l = 1; l <= 3; l++) {
      if (!c.built['mage' + l]) continue;
      for (const s of c.guild[l]) if (!h.spells.includes(s)) { h.spells.push(s); learned.push(s); }
    }
    if (learned.length) msgs.push(`${h.name} aprende: ${learned.map(s => D.SPELLS[s].name).join(', ')}`);
    if (c.built.mage1 && h.mana < this.maxMana(h)) { h.mana = this.maxMana(h); msgs.push('maná restaurado'); }
    const sp = D.FACTIONS[c.fac].special;
    if (c.built.special && sp.visit && !c.visited[h.id]) {
      c.visited[h.id] = 1; h[sp.visit]++;
      msgs.push(`+1 ${D.STAT_NAME[sp.visit]} (${sp.name})`);
    }
    return msgs;
  },

  /* ---------- Combate ---------- */
  splitMonster(m) {
    const army = new Array(7).fill(null);
    const k = m.n <= 3 ? 1 : Math.min(m.n, U.ri(2, m.n > 40 ? 5 : 4));
    const base = Math.floor(m.n / k);
    let rest = m.n - base * k;
    for (let i = 0; i < k; i++) { army[i] = { cid: m.cid, n: base + (rest > 0 ? 1 : 0) }; rest--; }
    return army;
  },
  /* El botín de un guardián con nombre (mapas diseñados) */
  async lootOf(h, m) {
    const p = G.players[h.owner], L = m.loot;
    if (L.gold) { p.res.gold += L.gold; R.float(m.x, m.y, `+${L.gold}`, null, Art.trim(Art.spr('ri_gold'))); }
    if (L.art) h.arts.push(L.art);
    const nm = U.esc(m.name || D.CR[m.cid].name);
    if (this.isHuman(h.owner) || this.seenByViewer(m.x, m.y)) UI.feed(`${G.players[h.owner].name} vence a ${m.name || D.CR[m.cid].name}.`);
    await this.note(h, nm, `<div class="bigIcon">${L.art ? Art.artImg(L.art, 5) : Art.uiImg('ui_skull', 4)}</div><b>${nm}</b> ha caído.${L.gold ? `<br>Entre sus restos encuentras <b>${L.gold}</b> ${Art.resIcon('gold')}.` : ''}${L.art ? `<br>${D.artTip(L.art)}` : ''}`);
  },
  async fightMonster(h, m) {
    return this.battle(h, { hero: null, army: this.splitMonster(m), owner: -1, monster: m });
  },
  /* En línea, contra un jugador de otro navegador el combate es en directo: solo si tiene la partida abierta */
  liveFoe(pid) { return !!G.online && pid >= 0 && !!G.players[pid] && G.players[pid].type === 'human' && pid !== Online.seat; },
  canEngage(pid) { return !this.liveFoe(pid) || Online.present(pid); },
  /* then: lo que sigue si gana el atacante (entrar en el castillo o conquistarlo), para poder retomarlo */
  async battle(h, def, then) {
    if (!def.monster && this.liveFoe(def.owner)) return this.startLive(h, def, then);
    const att = { hero: h, army: h.army, owner: h.owner };
    const terrain = G.terrain[this.idx(h.x, h.y)];
    this.busy++;
    let res;
    try {
      res = await Combat.run({ att, def, terrain, castle: def.castle || null });
    } finally { this.busy--; }
    if (res.winner === 0) {
      if (def.hero) this.killHero(def.hero, res.retreat === 1);
      if (def.monster) this.removeObj(def.monster);
      if (def.monster && def.monster.loot && G.heroes.includes(h)) await this.lootOf(h, def.monster);
      if (G.heroes.includes(h)) await this.gainXp(h, res.xp[0]);
    } else {
      if (def.monster) {
        const n = def.army.reduce((t, s) => t + (s ? s.n : 0), 0);
        def.monster.n = n;
        if (n <= 0) this.removeObj(def.monster);
      }
      this.killHero(h, res.retreat === 0);
      if (def.hero && G.heroes.includes(def.hero)) await this.gainXp(def.hero, res.xp[1]);
    }
    if (def.owner >= 0 && !def.monster) {
      // en línea, el defensor no estaba delante: se le cuenta al empezar su turno
      const who = `${G.players[h.owner].name} (${h.name})`;
      const what = def.hero ? `tu héroe ${def.hero.name}${def.castle ? ' en ' + def.castle.name : ''}` : def.castle ? `la guarnición de ${def.castle.name}` : 'tus tropas';
      this.tell(def.owner, res.winner === 0 ? `${who} venció a ${what}.` : `${what[0].toUpperCase() + what.slice(1)} resistió el ataque de ${who}.`);
    }
    await this.checkElimination();
    UI.refresh();
    return { attackerWon: res.winner === 0 };
  },
  /* Empieza un combate en directo: queda guardado en la partida (G.battle) y en el servidor */
  async startLive(h, def, then) {
    const foe = G.players[def.owner];
    if (!Online.present(def.owner)) {
      const why = Online.pendingSeat(def.owner) ? 'aún no ha aceptado su invitación' : 'no tiene la partida abierta';
      if (this.isHuman(h.owner)) await UI.msg('Combate en línea', `<div class="center"><b style="color:${foe.color}">${U.esc(foe.name)}</b> ${why}.<br>Contra otro jugador solo se lucha con los dos conectados: inténtalo cuando entre.</div>`);
      return { attackerWon: false, handled: true };
    }
    const terrain = G.terrain[this.idx(h.x, h.y)];
    this.busy++;
    let init;
    try {
      init = await Combat.prepareLive({ att: { hero: h, army: h.army, owner: h.owner }, def, terrain, castle: def.castle || null });
    } finally { this.busy--; }
    const B = {
      bid: this.newId(), seats: [Online.seat, def.owner], att: h.id,
      def: { hero: def.hero ? def.hero.id : null, castle: def.castle ? def.castle.id : null, owner: def.owner },
      then: then || null, init,
    };
    try {
      await Online.battleOpen(B);
    } catch (e) {
      if (this.isHuman(h.owner)) await UI.msg('Combate en línea', `No se ha podido empezar el combate: ${U.esc(e.message)}`);
      return { attackerWon: false, handled: true };
    }
    G.battle = B;
    Online.push();
    return this.runLive();
  },
  /* Juega o retoma (al volver a abrir la partida) el combate en directo de G.battle y aplica su resultado */
  async runLive() {
    const B = G.battle;
    const h = G.heroes.find(x => x.id === B.att);
    const dh = B.def.hero != null ? G.heroes.find(x => x.id === B.def.hero) : null;
    const c = B.def.castle != null ? this.obj(B.def.castle) : null;
    if (!h || (B.def.hero != null && !dh) || (B.def.castle != null && !c)) {
      delete G.battle;
      Online.battleClose(B.bid);
      Online.push();
      return { attackerWon: false, handled: true };
    }
    this.busy++;
    let out;
    try {
      out = await Combat.live(B, { heroes: [h, dh], armies: [h.army, dh ? dh.army : c.garrison], castle: c });
    } finally { this.busy--; }
    const { res, xp, picks } = out;
    let win;
    if (res.winner === 0) { if (dh) this.killHero(dh, res.retreat === 1); win = h; } else { this.killHero(h, res.retreat === 0); win = dh; }
    if (win && G.heroes.includes(win) && xp > 0) {
      win.xp += xp;
      if (this.isHuman(win.owner)) R.float(win.x, win.y, `+${xp}`, null, Art.trim(Art.spr('ui_star')));
      // las mejoras de nivel las ha elegido el dueño del héroe en su navegador
      for (const pk of picks) { win.level++; this.applyLevel(win, pk); }
    }
    delete G.battle;
    await this.checkElimination();
    UI.refresh();
    const then = B.then, tc = then && this.obj(then.castle);
    if (res.winner === 0 && tc && G.heroes.includes(h) && !G.over) {
      if (then.kind === 'enter') await this.enterCastle(h, tc, { cost: then.cost });
      else await this.captureCastle(h, tc, { cost: then.cost });
    }
    if (G.heroes.includes(h)) h.dest = null;
    // primero la partida con el resultado; después se borran las órdenes del combate
    Online.push().then(() => Online.battleClose(B.bid));
    return { attackerWon: res.winner === 0, handled: true };
  },
  /* raw: sin el extra de Aprendizaje (el Árbol del conocimiento da justo un nivel) */
  async gainXp(h, amt, raw) {
    amt = Math.round((amt || 0) * (raw ? 1 : 1 + this.skillVal(h, 'aprendizaje') / 100));
    if (amt <= 0) return;
    h.xp += amt;
    if (this.isHuman(h.owner)) R.float(h.x, h.y, `+${amt}`, null, Art.trim(Art.spr('ui_star')));
    while (h.xp >= D.xpForLevel(h.level + 1)) {
      h.level++;
      const opts = this.levelOptions(h), sk = this.skillOptions(h);
      let pk = { st: opts[0], sk: AI.pickSkill(h, sk) };
      // si el diálogo se cierra sin elegir (otra pantalla lo cerró), se queda con la mejora por defecto
      if (this.isHuman(h.owner)) pk = (await UI.levelUp(h, opts, sk)) || pk;
      this.applyLevel(h, pk);
    }
  },
  levelOptions(h) {
    const w = D.LEVEL_WEIGHTS[h.cls], keys = ['att', 'def', 'int', 'pow'];
    const a = keys[U.weighted(keys.map(k => w[k]))];
    let b = a;
    while (b === a) b = keys[U.weighted(keys.map(k => w[k]))];
    return [a, b];
  },

  /* ---------- Economía ---------- */
  hallGold(c) { return c.built.hall3 ? 2000 : c.built.hall2 ? 1000 : 500; },
  income(pid) {
    const r = {};
    for (const k of D.RES) r[k] = 0;
    for (const c of this.castlesOf(pid)) {
      r.gold += this.hallGold(c);
      const sp = D.FACTIONS[c.fac].special;
      if (c.built.special && sp.income) for (const [k, v] of Object.entries(sp.income)) r[k] += v;
    }
    for (const o of G.objects) if (o.type === 'mine' && o.owner === pid) r[D.MINES[o.kind].res] += D.MINES[o.kind].amt;
    for (const h of this.heroesOf(pid)) r.gold += this.bonus(h).gold + this.skillVal(h, 'finanzas');
    const p = G.players[pid];
    if (p.type === 'ai') {
      const f = this.aiLevel().income;
      for (const k of D.RES) r[k] = Math.round(r[k] * f);
    }
    return r;
  },
  growth(c, tier) {
    if (!c.built['dw' + tier]) return 0;
    const cr = D.CR[D.FACTIONS[c.fac].creatures[tier - 1]];
    let g = Math.floor(cr.gr * (1 + (c.built.citadel ? 0.5 : 0) + (c.built.castle ? 0.5 : 0)));
    const sp = D.FACTIONS[c.fac].special;
    if (c.built.special && sp.growth && sp.growth[tier]) g += sp.growth[tier];
    if (c.owner >= 0 && G.players[c.owner] && G.players[c.owner].type === 'ai') g = Math.round(g * this.aiLevel().growth);
    return g;
  },
  afford(p, cost, mult) {
    mult = mult || 1;
    return D.RES.every(k => (p.res[k] || 0) >= (cost[k] || 0) * mult);
  },
  pay(p, cost, mult) { mult = mult || 1; for (const k of D.RES) p.res[k] -= (cost[k] || 0) * mult; },
  canBuild(c, bid) {
    if (c.built[bid]) return { ok: false, reason: 'Construido' };
    const b = D.BUILDINGS[bid];
    const miss = b.req.filter(r => !c.built[r]);
    if (miss.length) return { ok: false, lock: true, reason: 'Requiere: ' + miss.map(r => D.bName(r, c.fac)).join(', ') };
    if (c.builtToday) return { ok: false, reason: 'Ya has construido hoy en este castillo' };
    if (!this.afford(G.players[c.owner], D.bCost(bid, c.fac))) return { ok: false, reason: 'Recursos insuficientes' };
    return { ok: true };
  },
  build(c, bid) {
    const chk = this.canBuild(c, bid);
    if (!chk.ok) return false;
    const b = D.BUILDINGS[bid];
    this.pay(G.players[c.owner], D.bCost(bid, c.fac));
    c.built[bid] = 1; c.builtToday = true;
    if (b.tier) c.avail[b.tier - 1] += this.growth(c, b.tier);
    const h = this.heroAt(c.x, c.y);
    if (h && h.owner === c.owner) this.visitCastle(h, c);
    return true;
  },
  creatureCost(cid) { const c = D.CR[cid], out = { gold: c.gold }; if (c.rare) out[D.crRare(cid)] = c.rare; return out; },
  maxAfford(p, cid) {
    const c = D.CR[cid];
    let n = Math.floor(p.res.gold / c.gold);
    if (c.rare) n = Math.min(n, Math.floor((p.res[D.crRare(cid)] || 0) / c.rare));
    return n;
  },
  recruit(c, tier, n, army) {
    const p = G.players[c.owner];
    const cid = D.FACTIONS[c.fac].creatures[tier - 1];
    n = Math.min(n, c.avail[tier - 1], this.maxAfford(p, cid));
    if (n <= 0) return 0;
    if (!this.armyAdd(army, cid, n)) return 0;
    this.pay(p, this.creatureCost(cid), n);
    c.avail[tier - 1] -= n;
    return n;
  },
  canHire(c, p) {
    if (!c.built.tavern) return 'Necesitas una taberna';
    if (this.heroAt(c.x, c.y)) return 'Ya hay un héroe en el castillo';
    if (p.res.gold < D.HERO_COST) return 'Oro insuficiente';
    if (this.heroesOf(p.idx).length >= 8) return 'Máximo de 8 héroes';
    return null;
  },
  hire(c, k) {
    const p = G.players[c.owner];
    const h = p.tavern[k];
    if (!h || this.canHire(c, p)) return null;
    p.res.gold -= D.HERO_COST;
    h.owner = p.idx; h.x = c.x; h.y = c.y; h.dest = null; h.garrison = null;
    if (!this.armyCount(h.army)) this.starterArmy(h, true);
    h.move = this.maxMove(h);
    G.heroes.push(h);
    p.tavern[k] = this.createHero(U.ri(0, 1) ? p.fac : U.ri(0, 5));
    this.reveal(p.idx, h.x, h.y, this.vision(h));
    this.visitCastle(h, c);
    return h;
  },
  trade(p, res, qty, buy) {
    if (buy) {
      const cost = D.MARKET.buy[res] * qty;
      if (p.res.gold < cost) return false;
      p.res.gold -= cost; p.res[res] += qty;
    } else {
      if (p.res[res] < qty) return false;
      p.res[res] -= qty; p.res.gold += D.MARKET.sell[res] * qty;
    }
    return true;
  },
  castReturn(h) {
    const sp = D.SPELLS.regreso;
    if (h.mana < sp.cost) return 'Maná insuficiente';
    if (h.garrison) return 'Está en la guarnición de un castillo';
    const cs = this.castlesOf(h.owner).filter(c => !this.heroAt(c.x, c.y));
    if (!cs.length) return 'No tienes ningún castillo libre';
    cs.sort((a, b) => U.dist(a.x, a.y, h.x, h.y) - U.dist(b.x, b.y, h.x, h.y));
    const c = cs[0];
    h.mana -= sp.cost; h.x = c.x; h.y = c.y; h.dest = null;
    h.move = Math.floor(h.move / 2);
    this.reveal(h.owner, h.x, h.y, this.vision(h));
    this.visitCastle(h, c);
    return null;
  },

  /* ---------- Turnos ---------- */
  newGame(setup) {
    G = MapGen.generate(setup);
    this.rebuildIndex();
    const diff = setup.difficulty;
    G.players = setup.players.map((s, i) => ({
      idx: i, name: U.cleanName(s.name) || D.PLAYER_COLORS[i].name, color: D.PLAYER_COLORS[i].c, fac: s.fac, type: s.type,
      res: D.startRes(s.type === 'human' ? diff : (D.AI_LEVEL[diff] || D.AI_LEVEL[1]).start, s.fac),
      alive: true, explored: new Array(G.w * G.h).fill(0), tavern: [],
    }));
    for (const c of this.castles()) for (let t = 1; t <= D.TIERS; t++) c.avail[t - 1] = this.growth(c, t);
    for (const p of G.players) {
      const c = this.castlesOf(p.idx)[0];
      c.garrison[0] = { cid: D.FACTIONS[c.fac].creatures[0], n: U.ri(8, 12) };
      const h = this.createHero(p.fac);
      h.owner = p.idx; h.x = c.x; h.y = c.y;
      G.heroes.push(h);
      h.move = this.maxMove(h);
      this.visitCastle(h, c);
      this.refreshTavern(p);
      this.reveal(p.idx, c.x, c.y, 9);
    }
    G.cur = 0; G.day = 1;
    // identificador de la partida (un autoguardado por partida) y contador de turnos
    G.gid = this.newId(); G.turnNo = 0; G.phase = 'start';
    this.viewer = G.players.findIndex(p => p.type === 'human');
  },
  async startTurn() {
    if (G.over) return;
    const p = this.cur();
    // en línea, el turno de otro jugador lo empieza su propio navegador
    if (p.type === 'human' && !this.isHuman(p.idx)) { G.phase = 'start'; await Online.handoff(p); return; }
    // un turno de la IA que quedó a medias por un combate en directo: sigue donde estaba
    if (G.phase !== 'play' || p.type === 'human') {
      G.turnNo = (G.turnNo || 0) + 1;
      G.phase = 'play';
      const inc = this.income(p.idx);
      for (const k of D.RES) p.res[k] += inc[k];
      for (const h of this.heroesOf(p.idx)) {
        h.move = this.maxMove(h);
        const mx = this.maxMana(h);
        if (h.mana < mx) h.mana = Math.min(mx, h.mana + this.manaRegen(h));
      }
      for (const c of this.castlesOf(p.idx)) c.builtToday = false;
      for (const c of this.castlesOf(p.idx)) this.reveal(p.idx, c.x, c.y, 6);
    }
    if (p.type === 'human') {
      await UI.humanTurn(p);
    } else {
      // en línea, el turno de la IA queda guardado al empezar: si este navegador se cierra a mitad, lo sigue otro jugador
      if (G.online && Online.id) await Online.push();
      this.aiTurn = true;
      UI.aiTurn(p);
      try { await AI.turn(p); } catch (e) { console.error('Error en la IA', e); }
      this.aiTurn = false;
      if (!G.over) await this.endTurn();
    }
  },
  async endTurn() {
    if (G.over) return;
    let n = G.cur, guard = 0;
    do {
      n = (n + 1) % G.players.length;
      if (n === 0) this.newDay();
    } while (!G.players[n].alive && guard++ < 10);
    G.cur = n; G.phase = 'start';
    await this.startTurn();
  },
  DWELL: { 1: 12, 2: 7, 3: 4, 4: 3 },
  aiLevel() { return D.AI_LEVEL[G.settings.difficulty] || D.AI_LEVEL[1]; },
  /* Partidas guardadas con versiones anteriores */
  migrate() {
    if ((G.version || 1) < 2) {
      // de 5 a 6 niveles de criaturas: el nuevo nivel 4 se inserta y los niveles 4 y 5 pasan a 5 y 6
      for (const c of this.castles()) {
        while (c.avail.length < 5) c.avail.push(0);
        c.avail.splice(3, 0, 0);
        const b = c.built, o4 = b.dw4, o5 = b.dw5;
        delete b.dw4; delete b.dw5; delete b.dw6;
        if (o4) { b.dw4 = 1; b.dw5 = 1; }
        if (o5) b.dw6 = 1;
      }
      G.version = 2;
    }
    if (!G.gid) G.gid = this.newId();
    if (G.turnNo === undefined) G.turnNo = 0;
    // azufre, gemas y mercurio (antes solo había cristal); el foso, antes parte de la Ciudadela, es ahora un edificio
    for (const p of G.players) for (const k of D.RES) if (p.res[k] === undefined) p.res[k] = 0;
    if ((G.version || 1) < 3) {
      for (const c of this.castles()) if (c.built.citadel) c.built.moat = 1;
      // antes el único recurso raro era el cristal: cada jugador lo tiene ahora en el raro de su facción, y las minas y
      // montones de cristal se reparten entre los cuatro (la mina más cercana a cada castillo, para el recurso de su facción).
      // Sin azar: en línea, todos los navegadores convierten la partida igual.
      for (const p of G.players) {
        const own = D.FACTIONS[p.fac].rare;
        if (own !== 'crystal') { p.res[own] = (p.res[own] || 0) + (p.res.crystal || 0); p.res.crystal = 0; }
      }
      const mines = G.objects.filter(o => o.type === 'mine' && o.kind === 'crystal'), used = new Set();
      for (const c of this.castles().filter(c => c.owner >= 0)) {
        const m = mines.filter(q => !used.has(q)).sort((a, b) => U.dist(a.x, a.y, c.x, c.y) - U.dist(b.x, b.y, c.x, c.y))[0];
        if (m) { m.kind = D.FACTIONS[c.fac].rare; used.add(m); }
      }
      for (const m of mines) if (!used.has(m)) m.kind = D.RARE[(m.x * 7 + m.y * 13) % 4];
      for (const o of G.objects) if (o.type === 'res' && o.res === 'crystal') o.res = D.RARE[(o.x * 7 + o.y * 13) % 4];
      G.version = 3;
    }
    // habilidades (desde la versión 3): cada héroe empieza con la de su clase
    for (const h of G.heroes.concat(...G.players.map(p => p.tavern || []))) if (h && !h.skills) h.skills = this.startSkills(h);
    for (const h of G.heroes) {
      if (h.garrison === undefined) h.garrison = null;
      if (h.guard) { const c = this.objAt(h.x, h.y); if (c && c.type === 'castle' && c.owner === h.owner) this.enterGarrison(h, c); }
      delete h.guard;
    }
  },
  newDay() {
    G.day++;
    if ((G.day - 1) % 7 === 0) this.newWeek();
    // mapas diseñados: los sucesos del día (se anuncian a cada jugador al empezar su turno)
    if (G.scen) Scen.onDay();
  },
  newWeek() {
    for (const c of this.castles()) for (let t = 1; t <= D.TIERS; t++) c.avail[t - 1] += this.growth(c, t);
    for (const o of G.objects) if (o.type === 'dwelling') o.avail += this.DWELL[D.CR[o.cid].tier] || 3;
    for (const p of G.players) if (p.alive) this.refreshTavern(p);
    G.newWeek = true;
  },
  async checkElimination() {
    if (G.over) return;
    let meOut = false;
    const out = [];
    for (const p of G.players) {
      if (!p.alive) continue;
      if (this.castlesOf(p.idx).length === 0 && this.heroesOf(p.idx).length === 0) {
        p.alive = false;
        out.push(p);
        UI.feed(`${p.name} ha sido eliminado.`);
        if (G.online && this.isHuman(p.idx)) meOut = true;
      }
    }
    const alive = G.players.filter(p => p.alive);
    const humans = alive.filter(p => p.type === 'human');
    if (humans.length === 0) { G.over = true; UI.gameOver(false); }
    else if (alive.length === 1) { G.over = true; UI.gameOver(true, alive[0]); }
    else if (meOut) UI.gameOver(false);   // en línea: los demás siguen jugando
    if (G.over && G.online) Online.push();
    // si la partida sigue, cada eliminación se anuncia en el centro de la pantalla y se espera a que se lea
    // (la propia derrota en línea ya la cuenta gameOver)
    if (!G.over) for (const p of out) if (!(G.online && this.isHuman(p.idx))) await UI.eliminated(p);
  },
};
