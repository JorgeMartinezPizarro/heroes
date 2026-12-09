'use strict';
/* Combate táctico por turnos en un tablero hexagonal de 13×9 (filas impares desplazadas media casilla) */
const Combat = (() => {
  const W = 13, H = 9;
  // Geometría en píxeles de arte de doble resolución: hexágono de punta arriba, lados oblicuos 2:1
  const HXW = 32, HXH = 36, SL = 8, RSTEP = HXH - SL, TOPA = 40;
  const BW = W * HXW + HXW / 2, BH = TOPA + (H - 1) * RSTEP + HXH;
  const RANGE = 7;                  // más allá, los disparos hacen la mitad de daño
  /* Asedio: muralla en la columna 9 con la puerta en la fila central, foso delante (Ciudadela)
     y dos torres detrás de los extremos de la muralla (Castillo) */
  const WALL_X = 9, MOAT_X = 8, GATE_Y = 4;
  let S = 2;                        // píxeles de pantalla por píxel de arte
  let cb = null;
  let view = null;
  let uidc = 1;
  /* Azar del combate con estado visible: en un combate en directo los dos navegadores tiran los mismos dados */
  function makeRng(seed) {
    const r = () => {
      const a = r.s = (r.s + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    r.s = seed | 0;
    return r;
  }

  /* ---------- Geometría hexagonal ---------- */
  const hx0 = (x, y) => x * HXW + (y & 1) * (HXW / 2);      // esquina del rectángulo que contiene el hexágono
  const hy0 = y => TOPA + y * RSTEP;
  const hcx = (x, y) => hx0(x, y) + HXW / 2;                  // centro
  const hcy = y => hy0(y) + HXH / 2;
  const NB = [[[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]], [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]];
  const nbrs = (x, y) => NB[y & 1].map(([dx, dy]) => [x + dx, y + dy]);
  const cube = (x, y) => x - ((y - (y & 1)) >> 1);
  const hdist = (x1, y1, x2, y2) => { const dq = cube(x1, y1) - cube(x2, y2), dr = y1 - y2; return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2; };
  /* Máscara de un hexágono y mapa de qué casilla ocupa cada píxel del tablero */
  const HMASK = (() => {
    const m = new Uint8Array(HXW * HXH);
    for (let r = 0; r < HXH; r++) {
      const rr = r < SL ? r : r >= HXH - SL ? HXH - 1 - r : SL;
      const half = rr >= SL ? HXW / 2 : 2 * (rr + 1);
      for (let c = HXW / 2 - half; c < HXW / 2 + half; c++) m[r * HXW + c] = 1;
    }
    return m;
  })();
  const IDMAP = (() => {
    const m = new Int16Array(BW * BH).fill(-1);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ox = hx0(x, y), oy = hy0(y);
      for (let r = 0; r < HXH; r++) for (let c = 0; c < HXW; c++) {
        if (!HMASK[r * HXW + c]) continue;
        const i = (oy + r) * BW + ox + c;
        if (m[i] < 0) m[i] = y * W + x;
      }
    }
    return m;
  })();
  const hexAt = (px, py) => {
    px = Math.floor(px); py = Math.floor(py);
    if (px < 0 || py < 0 || px >= BW || py >= BH) return null;
    const id = IDMAP[py * BW + px];
    return id < 0 ? null : { x: id % W, y: Math.floor(id / W) };
  };
  /* Lienzos de relleno y de contorno de un hexágono (cacheados por color) */
  const hexCv = {};
  function hexShape(col, outline) {
    const key = col + (outline ? '|o' : '|f');
    if (hexCv[key]) return hexCv[key];
    const c = document.createElement('canvas'); c.width = HXW; c.height = HXH;
    const x = c.getContext('2d'), img = x.createImageData(HXW, HXH);
    const rgba = Art.rgb(col.slice(0, 7)), al = col.length > 7 ? parseInt(col.slice(7), 16) : 255;
    const inM = (cx, cy) => cx >= 0 && cy >= 0 && cx < HXW && cy < HXH && HMASK[cy * HXW + cx];
    for (let r = 0; r < HXH; r++) for (let cc = 0; cc < HXW; cc++) {
      if (!inM(cc, r)) continue;
      const edge = !inM(cc - 1, r) || !inM(cc + 1, r) || !inM(cc, r - 1) || !inM(cc, r + 1);
      const edge2 = edge || !inM(cc - 2, r) || !inM(cc + 2, r) || !inM(cc, r - 2) || !inM(cc, r + 2);
      if (outline ? !edge2 : edge2) continue;
      const o = (r * HXW + cc) * 4;
      img.data[o] = rgba[0]; img.data[o + 1] = rgba[1]; img.data[o + 2] = rgba[2]; img.data[o + 3] = al;
    }
    x.putImageData(img, 0, 0);
    hexCv[key] = c;
    return c;
  }

  /* ---------- Consultas ---------- */
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const alive = side => cb.stacks.filter(s => s.alive && (side === undefined || s.side === side));
  const at = (x, y) => cb.stacks.find(s => s.alive && s.x === x && s.y === y);
  const pieceAt = (x, y) => (cb.siege && cb.siege.pieces.find(p => p.cells.some(c => c[0] === x && c[1] === y))) || null;
  // el foso del castillo (cada facción el suyo: ver D.FACTIONS[].moat) ocupa la columna ante la muralla, salvo el paso
  // ante la puerta; las runas explosivas, solo donde quedan sin estallar
  const moatDef = () => (cb.siege ? D.moatOf(cb.siege.moat) : null);
  const isMoat = (x, y) => { const M = moatDef(); return !!M && x === MOAT_X && y !== GATE_Y && (!M.mines || cb.siege.runes.includes(x + ',' + y)); };
  const moatPen = (s, k) => (!s.d.fly && isMoat(s.x, s.y) ? moatDef()[k] || 0 : 0);
  // la muralla y las torres en pie cortan el paso; la puerta, solo a los atacantes
  const wallBlocks = (x, y, side) => { const p = pieceAt(x, y); return !!p && p.hp > 0 && !(p.kind === 'gate' && side === 1); };
  const blocked = (x, y, self) => !inb(x, y) || cb.obst.has(x + ',' + y) || (!!cb.siege && wallBlocks(x, y, self ? self.side : 0))
    || cb.stacks.some(s => s.alive && s !== self && s.x === x && s.y === y);
  // disparo desde fuera contra una tropa tras la muralla, con el tramo de su fila en pie
  const behindWall = (a, t) => { if (!cb.siege || a.x >= WALL_X || t.x <= WALL_X) return false; const p = pieceAt(WALL_X, t.y); return !!p && p.hp > 0; };
  const cap = t => t[0].toUpperCase() + t.slice(1);
  const toName = p => (p.name.startsWith('el ') ? 'al ' + p.name.slice(3) : 'a ' + p.name);   // «disparar al tramo…», «a la puerta»
  const effSum = (s, stat) => s.effects.reduce((t, e) => t + (e.stat === stat ? e.amt : 0), 0);
  // el foso (agua, ciénaga, estacas) resta ataque o defensa a quien está dentro (los que vuelan no lo notan)
  const sAtt = s => Math.max(0, s.d.att + cb.hstat[s.side].att + effSum(s, 'att') - moatPen(s, 'att'));
  const sDef = s => {
    let d = s.d.def + cb.hstat[s.side].def + effSum(s, 'def') + (s.side === 1 && cb.fort && !cb.siege ? 3 : 0) - moatPen(s, 'def');
    if (s.defending) d *= 1.3;
    return Math.max(0, d);
  };
  const sSpd = s => Math.max(1, s.d.spd + cb.hstat[s.side].speed + effSum(s, 'spd'));
  const totalHp = s => s.alive ? (s.n - 1) * s.maxHp + s.hpTop : 0;
  const value = s => D.unitValue(s.cid);
  const name = s => `${s.d.name} (${s.n})`;
  const sideName = side => {
    const h = cb.heroes[side];
    if (h) return h.name;
    if (cb.owners[side] < 0) return side === 1 && cb.castle ? 'la guarnición' : 'los monstruos';
    return 'la guarnición de ' + G.players[cb.owners[side]].name;
  };
  const speedMul = () => (UI.prefs.cbFast ? 0.45 : 1);
  const wait = ms => U.sleep(ms * speedMul());

  function log(t) {
    cb.log.push(t);
    if (cb.log.length > 200) cb.log.shift();
    if (view && cb.visible) renderLog();
  }

  /* ---------- Preparación ---------- */
  function spreadRows(k) {
    const out = [];
    for (let i = 0; i < k; i++) out.push(Math.round((i + 0.5) * H / k - 0.5));
    return out;
  }
  function setup(o) {
    cb = {
      round: 0, stacks: [], obst: new Set(), log: [], over: false, winner: -1, retreat: -1,
      heroes: [o.att.hero || null, o.def.hero || null],
      owners: [o.att.owner, o.def.owner],
      armies: [o.att.army, o.def.army],
      castle: o.castle || null,
      fort: !!(o.castle && o.castle.built.fort),
      towers: o.castle ? (o.castle.built.citadel ? 1 : 0) + (o.castle.built.castle ? 1 : 0) : 0,
      siege: o.castle && o.castle.built.fort ? makeSiege(o.castle.built, o.castle.fac) : null,
      terrain: o.terrain || 0, cast: [0, 0], auto: [false, false], hstat: [], human: [],
      pending: [], waitList: [], active: null, visible: false, monster: !!o.def.monster,
      day: G.day, bgSeed: U.ri(1, 999), rng: makeRng((Math.random() * 2147483647) | 0), net: null, local: -1, peer: -1,
    };
    for (let side = 0; side < 2; side++) {
      const h = cb.heroes[side];
      // habilidades: % de daño cuerpo a cuerpo y a distancia, % menos de daño recibido, % de efecto de los hechizos,
      // % menos de daño de hechizos enemigos, % de criaturas recuperadas al ganar y nivel de Balística
      cb.hstat[side] = h ? {
        att: Game.stat(h, 'att'), def: Game.stat(h, 'def'), pow: Game.stat(h, 'pow'),
        speed: Game.bonus(h).speed, hp: Game.bonus(h).hp,
        melee: Game.skillVal(h, 'ataque'), ranged: Game.skillVal(h, 'arqueria'), armor: Game.skillVal(h, 'armadura'),
        sorc: Game.skillVal(h, 'hechiceria'), resist: Game.skillVal(h, 'resistencia'), heal: Game.skillVal(h, 'primeros'),
        ballis: Game.skill(h, 'balistica'),
      } : { att: 0, def: 0, pow: 0, speed: 0, hp: 0 };
      cb.human[side] = Game.isHuman(cb.owners[side]);
      const list = [];
      cb.armies[side].forEach((st, i) => { if (st && st.n > 0) list.push(i); });
      const rows = spreadRows(list.length);
      list.forEach((slot, k) => {
        const st = cb.armies[side][slot], d = D.CR[st.cid];
        const maxHp = d.hp + cb.hstat[side].hp;
        cb.stacks.push({
          uid: uidc++, side, slot, cid: st.cid, d, n: st.n, n0: st.n, maxHp, hpTop: maxHp,
          x: side === 0 ? 0 : W - 1, y: rows[k], shots: d.shots || 0, retals: d.retal2 ? 2 : 1,
          effects: [], defending: false, alive: true, anim: null,
        });
      });
    }
    const nObs = U.ri(2, 5);
    for (let i = 0; i < nObs * 3 && cb.obst.size < nObs; i++) {
      const x = U.ri(2, cb.siege ? MOAT_X - 2 : W - 3), y = U.ri(0, H - 1);
      cb.obst.add(x + ',' + y);
    }
  }

  /* Defensas del castillo según su nivel. hp: 2 en pie, 1 dañada, 0 derribada (escombros: se pasa por encima) */
  function makeSiege(b, fac) {
    const M = b.moat && D.FACTIONS[fac] ? D.FACTIONS[fac].moat : null;
    const S = { moat: M ? M.look : null, keep: !!b.citadel, pieces: [] };
    if (M && M.mines) S.runes = [...Array(H).keys()].filter(y => y !== GATE_Y).map(y => MOAT_X + ',' + y);
    const add = (kind, nm, fem, cells) => S.pieces.push({ id: S.pieces.length + 1, kind, name: nm, fem, cells, hp: 2 });
    add('wall', 'el tramo norte de la muralla', 0, [[WALL_X, 0], [WALL_X, 1]]);
    add('wall', 'el tramo centro-norte de la muralla', 0, [[WALL_X, 2], [WALL_X, 3]]);
    add('gate', 'la puerta', 1, [[WALL_X, GATE_Y]]);
    add('wall', 'el tramo centro-sur de la muralla', 0, [[WALL_X, 5], [WALL_X, 6]]);
    add('wall', 'el tramo sur de la muralla', 0, [[WALL_X, 7], [WALL_X, 8]]);
    if (b.castle) { add('tower', 'la torre norte', 1, [[WALL_X + 1, 0]]); add('tower', 'la torre sur', 1, [[WALL_X + 1, H - 1]]); }
    return S;
  }

  /* ---------- Bucle principal ---------- */
  async function run(o) {
    setup(o);
    // el lado que se juega en esta pantalla (-1: ninguno)
    cb.local = cb.human[0] ? 0 : cb.human[1] ? 1 : -1;
    let interactive = cb.local >= 0;
    if (interactive) {
      const choice = await UI.preCombat(cb, o);
      if (choice === 'auto') { cb.auto = [true, true]; interactive = false; }
    }
    cb.visible = interactive;
    if (cb.visible) openView();
    try {
      await loop();
    } finally {
      if (cb.visible) closeView();
    }
    const res = finish();
    if (cb.local >= 0) await UI.combatResult(res, cb);
    return res;
  }

  /* ---------- Combate en directo entre dos jugadores en línea ----------
     El estado inicial va en la partida (G.battle) y el servidor guarda la lista numerada de órdenes.
     Los dos navegadores juegan el mismo combate con los mismos dados. Cada orden la da un solo navegador:
     el del dueño de la tropa (las de la IA, el del jugador que tiene el turno). Nada se decide solo:
     si falta alguien, se le espera, sin límite de tiempo. Al volver a abrir la partida se repiten deprisa
     las órdenes ya dadas y el combate sigue donde estaba. */
  const stackData = s => ({
    uid: s.uid, side: s.side, slot: s.slot, cid: s.cid, n: s.n, n0: s.n0, maxHp: s.maxHp, hpTop: s.hpTop,
    x: s.x, y: s.y, shots: s.shots, retals: s.retals, effects: s.effects, defending: s.defending, alive: s.alive,
  });
  function snapFull() {
    return JSON.parse(JSON.stringify({
      round: cb.round, day: cb.day, bgSeed: cb.bgSeed, rs: cb.rng.s, terrain: cb.terrain, fort: cb.fort, towers: cb.towers, siege: cb.siege,
      monster: cb.monster, owners: cb.owners, human: cb.human, auto: cb.auto, cast: cb.cast, hstat: cb.hstat, heroes: cb.heroes,
      castle: cb.castle && { id: cb.castle.id, name: cb.castle.name, fac: cb.castle.fac, owner: cb.castle.owner },
      armies: cb.armies, obst: [...cb.obst], log: cb.log.slice(-6), stacks: cb.stacks.map(stackData),
    }));
  }
  function fromSnap(sn) {
    sn = JSON.parse(JSON.stringify(sn));   // el estado inicial guardado no se toca
    cb = {
      round: sn.round, stacks: sn.stacks.map(s => Object.assign(s, { d: D.CR[s.cid], anim: null })), obst: new Set(sn.obst),
      log: sn.log, over: false, winner: -1, retreat: -1, heroes: sn.heroes, owners: sn.owners, armies: sn.armies,
      castle: sn.castle, fort: sn.fort, towers: sn.towers, siege: sn.siege || null, terrain: sn.terrain, cast: sn.cast, auto: sn.auto, hstat: sn.hstat,
      human: sn.human, pending: [], waitList: [], active: null, visible: false, monster: sn.monster,
      day: sn.day, bgSeed: sn.bgSeed, rng: makeRng(sn.rs), net: null, local: -1, peer: -1,
    };
  }
  /* Todo lo que cambia durante el combate: con cada orden va su huella, para detectar si los dos navegadores difieren */
  const syncKey = () => JSON.stringify([cb.round, cb.cast, cb.auto, cb.rng.s, cb.active ? cb.active.uid : 0, cb.heroes.map(h => h ? h.mana : 0),
    cb.pending.map(s => s.uid), cb.waitList.map(s => s.uid),
    cb.stacks.map(s => [s.uid, s.n, s.hpTop, s.x, s.y, s.alive ? 1 : 0, s.shots, s.retals, s.defending ? 1 : 0, s.effects]),
    cb.siege ? cb.siege.pieces.map(p => p.hp).concat(cb.siege.runes ? [cb.siege.runes.length] : []) : 0]);
  const hashKey = k => { let h = 7; for (let i = 0; i < k.length; i++) h = (Math.imul(h, 31) + k.charCodeAt(i)) | 0; return h; };
  const encAct = a => Object.assign({}, a, a.target && a.target.uid ? { target: { uid: a.target.uid } } : {});
  const decAct = a => {
    if (!a || !a.target || !a.target.uid) return a;
    const t = cb.stacks.find(s => s.uid === a.target.uid);
    return t ? Object.assign({}, a, { target: t }) : { type: 'defend' };
  };
  /* El navegador que tiene el turno prepara el combate: devuelve su estado inicial */
  async function prepareLive(o) {
    setup(o);
    cb.human = cb.owners.map(ow => ow >= 0 && G.players[ow].type === 'human');
    cb.local = cb.owners[0] === Online.seat ? 0 : -1;
    cb.peer = cb.owners[1];
    if (cb.local === 0 && await UI.preCombat(cb, o) === 'auto') cb.auto[0] = true;
    return snapFull();
  }
  /* Juega (o retoma) un combate en directo. real: en el navegador que tiene el turno, los héroes, ejércitos y
     castillo de la partida, que reciben el resultado. Devuelve el resultado y las mejoras de nivel elegidas. */
  async function live(B, real) {
    fromSnap(B.init);
    if (real) { cb.heroes = real.heroes; cb.armies = real.armies; if (real.castle) cb.castle = real.castle; }
    const seat = Online.seat;
    cb.local = cb.owners[0] === seat ? 0 : cb.owners[1] === seat ? 1 : -1;
    const N = cb.net = {
      bid: B.bid, ai: !!real, actor: B.seats[0], mine: [cb.owners[0] === seat, cb.owners[1] === seat],
      seq: 0, log: new Map(), wake: null, cancel: null, dead: null,
    };
    Online.bnet = N;
    openView();   // sin animaciones hasta alcanzar la última orden dada
    try {
      await Online.battleSync(N);
      await loop();
      goLive();
      const res = finish();
      res.live = true;
      if (cb.local >= 0) await UI.combatResult(res, cb);
      const lv = await levelPicks(res);
      return { res, xp: lv.xp, picks: lv.picks };
    } finally {
      closeView();
      if (Online.bnet === N) Online.bnet = null;
    }
  }
  function goLive() {
    if (cb.visible) return;
    cb.visible = true;
    if (view && view.running) { renderSides(); renderLog(); renderQueue(); updateButtons(); updateHint(); }
  }
  const ownerName = side => cb.owners[side] >= 0 && G.players[cb.owners[side]] ? G.players[cb.owners[side]].name : sideName(side);
  const seatName = seat => (G.players[seat] ? G.players[seat].name : '?');
  function setWaitHint(who, html) {
    if (!view) return;
    let w = null;
    if (html) {
      const off = who !== Online.seat && !Online.presence.includes(who);
      w = html + '…' + (off ? ` <span class="hintKey">${U.esc(seatName(who))} no está conectado: se le espera. Podéis cerrar el juego y seguir el combate más tarde.</span>` : '');
    }
    if (view.waitHtml !== w) { view.waitHtml = w; updateHint(); }
  }
  /* Espera la orden número seq, que da otro navegador */
  async function waitLog(seq, who, html) {
    const N = cb.net;
    for (let t = 1; !N.log.has(seq); t++) {
      if (N.dead) throw N.dead;
      setWaitHint(who, html);
      await new Promise(res => { N.wake = res; setTimeout(res, 1000); });
      N.wake = null;
      if (t % 6 === 0) Online.battleSync(N);   // por si se ha perdido algún aviso
    }
    setWaitHint(who, null);
    return N.log.get(seq);
  }
  /* Una decisión numerada. La toma esta pantalla (mine: el jugador; ai: la IA, en el navegador que tiene el turno)
     o llega del servidor. manual: la decide el dueño del lado; si no, la IA. */
  async function netDecision(side, manual, mineFn, aiFn, html, k) {
    const N = cb.net, seq = ++N.seq;
    let a = N.log.get(seq);
    if (!a) {
      goLive();
      if (manual && N.mine[side]) {
        // si otra pestaña de este mismo jugador da antes la orden, vale aquella y esta se cancela
        const inp = mineFn();
        N.cancel = { seq, fn: inp.cancel };
        let mine;
        try { mine = await inp.p; } finally { N.cancel = null; }
        a = N.log.get(seq) || await Online.battleAct(N, seq, Object.assign(mine, { k }));
      } else if (!manual && N.ai) a = await Online.battleAct(N, seq, Object.assign(aiFn(), { k }));
      else a = await waitLog(seq, manual ? cb.owners[side] : N.actor, html);
    }
    if (k !== undefined && a.k !== undefined && a.k !== k) console.warn('Combate en directo: los dos navegadores difieren en la orden', seq);
    return a;
  }
  async function netDecide(s, canWait) {
    const side = s.side, manual = cb.human[side] && !cb.auto[side];
    const a = await netDecision(side, manual,
      () => ({ p: humanInput(s, canWait).then(encAct), cancel: () => submit({ type: '_server' }) }),
      () => encAct(aiDecide(s, canWait)),
      `Turno de ${Art.crImg(s.cid, 2, side === 1 ? 'flip' : '')} ${U.esc(name(s))}: ${manual ? `esperando la orden de ${U.esc(ownerName(side))}` : 'decide la IA'}`,
      hashKey(syncKey()));
    return decAct(a);
  }
  /* Tras el combate, el héroe ganador sube de nivel: elige la mejora su dueño, en su navegador */
  async function levelPicks(res) {
    const w = res.winner, h = w >= 0 ? cb.heroes[w] : null;
    const xp = h ? Math.round((res.xp[w] || 0) * (1 + Game.skillVal(h, 'aprendizaje') / 100)) : 0, picks = [];
    if (!h || xp <= 0) return { xp, picks };
    const wt = D.LEVEL_WEIGHTS[h.cls], keys = ['att', 'def', 'int', 'pow'];
    const roll = () => keys[U.weighted(keys.map(k => wt[k]), cb.rng)];
    const disp = Object.assign({}, h, { skills: (h.skills || []).map(s => Object.assign({}, s)) });
    let lvl = h.level;
    while (h.xp + xp >= D.xpForLevel(lvl + 1)) {
      lvl++;
      disp.level = lvl;
      // las opciones salen de los dados del combate: son las mismas en los dos navegadores
      const a = roll();
      let b = a;
      while (b === a) b = roll();
      const opts = [a, b], sk = Game.skillOptions(disp, cb.rng);
      const r = await netDecision(w, cb.human[w],
        () => ({ p: UI.levelUp(Object.assign({}, disp), opts, sk).then(pk => Object.assign({ type: 'lvl' }, pk)), cancel: () => UI.closeModals() }),
        () => ({ type: 'lvl', st: opts[0], sk: AI.pickSkill(disp, sk) }),
        `${U.esc(ownerName(w))} elige la mejora de nivel de ${U.esc(h.name)}`);
      const pk = { st: opts.includes(r.st) ? r.st : opts[0], sk: sk.includes(r.sk) ? r.sk : sk[0] || null };
      picks.push(pk);
      Game.applyLevel(disp, pk);
    }
    return { xp, picks };
  }
  function aiDecide(s, canWait) {
    const c = aiChooseCast(s.side);
    if (c) return { type: 'cast', spell: c.spell, target: c.target };
    return aiAction(s, canWait);
  }
  function decide(s, canWait) {
    if (cb.net) return netDecide(s, canWait);
    if (cb.human[s.side] && !cb.auto[s.side] && cb.visible) return humanInput(s, canWait);
    return aiDecide(s, canWait);
  }
  const byInit = (a, b) => sSpd(b) - sSpd(a) || a.side - b.side || a.slot - b.slot;
  function checkEnd() {
    if (cb.over) return true;
    if (!alive(0).length) { cb.over = true; cb.winner = 1; }
    else if (!alive(1).length) { cb.over = true; cb.winner = 0; }
    return cb.over;
  }
  async function loop() {
    while (!cb.over && cb.round < 60) {
      cb.round++;
      log(`— Ronda ${cb.round} —`);
      await catapultFire();
      if (checkEnd()) break;
      await towersFire();
      if (checkEnd()) break;
      cb.pending = alive().sort(byInit);
      cb.waitList = [];
      while (cb.pending.length && !cb.over) {
        const s = cb.pending.shift();
        if (!s.alive) continue;
        const r = await takeTurn(s, true);
        if (r === 'wait') cb.waitList.push(s);
        if (checkEnd()) break;
      }
      while (cb.waitList.length && !cb.over) {
        const s = cb.waitList.pop();
        if (!s.alive) continue;
        await takeTurn(s, false);
        if (checkEnd()) break;
      }
      for (const s of cb.stacks) {
        s.retals = s.d.retal2 ? 2 : 1;
        s.effects = s.effects.filter(e => --e.rounds > 0);
      }
    }
    if (!cb.over) { cb.over = true; cb.winner = 1; log('El combate se prolonga demasiado: el atacante se retira.'); }
  }
  async function takeTurn(s, canWait) {
    s.defending = false;
    cb.active = s;
    if (cb.visible && view) renderQueue();
    if (s.d.regen && s.hpTop < s.maxHp) {
      s.hpTop = s.maxHp;
      if (cb.visible) fxText(s, '+regeneración', '#7dff8a');
    }
    let act;
    for (;;) {
      act = await decide(s, canWait);
      if (act.type === 'cast') {
        await castSpell(s.side, act.spell, act.target);
        if (checkEnd() || !s.alive) { cb.active = null; return 'cast'; }
        continue;
      }
      if (act.type === 'auto') { cb.auto[s.side] = true; continue; }
      break;
    }
    await execute(s, act);
    cb.active = null;
    return act.type;
  }
  async function execute(s, a) {
    switch (a.type) {
      case 'move': await moveTo(s, a.x, a.y); break;
      case 'attack': await melee(s, a.target, a.from); break;
      case 'shoot': await shoot(s, a.target); break;
      case 'defend': s.defending = true; log(`${name(s)} se defiende.`); break;
      case 'wait': log(`${name(s)} espera.`); break;
      case 'retreat':
        cb.over = true; cb.retreat = s.side; cb.winner = 1 - s.side;
        log(`${sideName(s.side)} huye del combate.`);
        break;
    }
  }

  /* ---------- Movimiento ---------- */
  function reach(s) {
    const map = new Map();
    map.set(s.x + ',' + s.y, { d: 0, prev: null, x: s.x, y: s.y });
    const spd = sSpd(s);
    if (s.d.fly) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const d = hdist(x, y, s.x, s.y);
        if (d > 0 && d <= spd && !blocked(x, y, s)) map.set(x + ',' + y, { d, prev: null, x, y });
      }
      return map;
    }
    const q = [[s.x, s.y]];
    while (q.length) {
      const [x, y] = q.shift();
      const cur = map.get(x + ',' + y);
      if (cur.d >= spd) continue;
      if (cur.d > 0 && isMoat(x, y) && moatDef().stop) continue;   // el foso (agua, zarzas, ciénaga, lava) detiene la marcha
      for (const [nx, ny] of nbrs(x, y)) {
        const k = nx + ',' + ny;
        if (map.has(k) || blocked(nx, ny, s)) continue;
        map.set(k, { d: cur.d + 1, prev: x + ',' + y, x: nx, y: ny });
        q.push([nx, ny]);
      }
    }
    return map;
  }
  function pathFrom(map, x, y) {
    const out = [];
    let k = x + ',' + y;
    while (k) { const e = map.get(k); if (!e) break; out.push({ x: e.x, y: e.y }); k = e.prev; }
    out.reverse();
    return out.slice(1);
  }
  async function moveTo(s, x, y) {
    if (s.x === x && s.y === y) return 0;
    const rm = reach(s);
    const e = rm.get(x + ',' + y);
    if (!e) return 0;
    const path = s.d.fly ? [{ x, y }] : pathFrom(rm, x, y);
    if (cb.visible) await animMove(s, path);
    s.x = x; s.y = y;
    if (!s.d.fly && s.side === 0) await moatTrap(s, path);
    return e.d;
  }
  /* Zarzas, lava, estacas y runas hieren al atacante que entra o cruza (un % de la vida de la tropa; las runas, una vez cada una) */
  async function moatTrap(s, path) {
    const M = moatDef();
    if (!M || !M.dmg) return;
    const cells = path.filter(p => isMoat(p.x, p.y));
    if (!cells.length) return;
    let frac = M.dmg;
    if (M.mines) {
      frac = M.dmg * cells.length;
      cb.siege.runes = cb.siege.runes.filter(k => !cells.some(p => p.x + ',' + p.y === k));
      if (view && cb.visible) view.bg = buildBackground();
    }
    const dmg = Math.max(1, Math.round(totalHp(s) * Math.min(0.9, frac) * (1 - (cb.hstat[0].armor || 0) / 100)));
    const nm = name(s);
    const killed = applyDmg(s, dmg);
    log(`${M.hurt} ${M.mines ? '' : 'a '}${nm}: ${dmg} de daño${killed ? `, mueren ${killed}` : ''}.`);
    if (cb.visible) {
      if (M.mines) for (const p of cells) cb.fx.push({ kind: 'dust', x: hcx(p.x, p.y), y: hcy(p.y) - 6, big: true, t0: performance.now(), ms: 650 });
      fxText(s, `-${dmg}${killed ? ` (${killed}†)` : ''}`, '#ff7b6b'); fxFlash(s);
      await wait(450);
    }
  }

  /* ---------- Daño ---------- */
  function dmgRange(a, t, o) {
    const A = sAtt(a);
    let Dd = sDef(t);
    if (a.d.pierce) Dd *= 0.5;
    let m = A >= Dd ? Math.min(4, 1 + 0.05 * (A - Dd)) : Math.max(0.3, 1 - 0.025 * (Dd - A));
    if (o.ranged && hdist(a.x, a.y, t.x, t.y) > RANGE) m *= 0.5;
    if (o.ranged && behindWall(a, t)) m *= 0.5;
    if (o.melee && a.d.shots && !a.d.noPenalty) m *= 0.5;
    if (o.charge && a.d.charge) m *= 1 + 0.05 * o.charge;
    const ha = cb.hstat[a.side] || {}, ht = cb.hstat[t.side] || {};
    m *= 1 + ((o.ranged ? ha.ranged : ha.melee) || 0) / 100;
    m *= 1 - (ht.armor || 0) / 100;
    return { min: Math.max(1, Math.floor(a.n * a.d.min * m)), max: Math.max(1, Math.floor(a.n * a.d.max * m)), m };
  }
  function rollDmg(a, t, o) {
    const r = dmgRange(a, t, o);
    const k = Math.min(a.n, 10);
    let sum = 0;
    for (let i = 0; i < k; i++) sum += U.ri(a.d.min, a.d.max, cb.rng);
    return Math.max(1, Math.floor(sum * a.n / k * r.m));
  }
  function killsFor(t, dmg) {
    const tot = totalHp(t) - dmg;
    if (tot <= 0) return t.n;
    return t.n - Math.ceil(tot / t.maxHp);
  }
  function applyDmg(t, dmg) {
    const before = t.n;
    const tot = totalHp(t) - dmg;
    if (tot <= 0) { t.n = 0; t.hpTop = 0; t.alive = false; return before; }
    t.n = Math.ceil(tot / t.maxHp);
    t.hpTop = tot - (t.n - 1) * t.maxHp;
    return before - t.n;
  }
  function addHp(t, amt) {
    const cap = t.n0 * t.maxHp;
    const tot = Math.min(cap, totalHp(t) + amt);
    if (tot <= 0) return 0;
    const before = t.alive ? t.n : 0;
    t.alive = true;
    t.n = Math.ceil(tot / t.maxHp);
    t.hpTop = tot - (t.n - 1) * t.maxHp;
    return t.n - before;
  }
  async function strike(a, t, o) {
    const dmg = rollDmg(a, t, o);
    const nm = name(t);
    const killed = applyDmg(t, dmg);
    const verb = o.retal ? 'responde a' : o.ranged ? 'dispara a' : 'ataca a';
    log(`${name(a)} ${verb} ${nm}: ${dmg} de daño${killed ? `, mueren ${killed}` : ''}.`);
    if (a.d.drain && a.alive) {
      const raised = addHp(a, Math.round(dmg * 0.5));
      if (raised > 0) { log(`${a.d.name} drena vida: +${raised}.`); if (cb.visible) fxText(a, `+${raised}`, '#7dff8a'); }
    }
    if (cb.visible) {
      fxText(t, `-${dmg}${killed ? ` (${killed}†)` : ''}`, '#ff7b6b');
      fxFlash(t);
      await wait(320);
    }
    if (!t.alive) log(`${t.d.name} de ${sideName(t.side)} cae.`);
  }
  const enemyAdjacent = s => alive(1 - s.side).some(e => hdist(e.x, e.y, s.x, s.y) === 1);
  const canShoot = s => !!s.d.shots && s.shots > 0 && !enemyAdjacent(s);
  async function melee(s, t, from) {
    let moved = 0;
    if (from && (from.x !== s.x || from.y !== s.y)) moved = await moveTo(s, from.x, from.y);
    if (!s.alive || hdist(s.x, s.y, t.x, t.y) !== 1) return;   // el foso puede acabar con la tropa antes de atacar
    if (cb.visible) await animLunge(s, t);
    await strike(s, t, { melee: true, charge: moved });
    if (t.alive && s.alive && t.retals > 0 && !s.d.noRetal) {
      t.retals--;
      if (cb.visible) await animLunge(t, s);
      await strike(t, s, { melee: true, retal: true });
    }
    if (s.d.double && s.alive && t.alive) {
      if (cb.visible) await animLunge(s, t);
      await strike(s, t, { melee: true });
    }
  }
  async function shoot(s, t) {
    if (cb.visible) await animShot(s, t);
    await strike(s, t, { ranged: true });
    s.shots--;
    if (s.d.double && t.alive && s.alive && s.shots > 0) {
      if (cb.visible) await animShot(s, t);
      await strike(s, t, { ranged: true });
      s.shots--;
    }
  }
  /* Torres que disparan: la central (Ciudadela, no se puede derribar) y las laterales en pie (Castillo) */
  function towerList() {
    if (!cb.siege) return new Array(cb.towers || 0).fill(null);
    const out = cb.siege.keep ? [null] : [];
    for (const p of cb.siege.pieces) if (p.kind === 'tower' && p.hp > 0) out.push(p);
    return out;
  }
  async function towersFire() {
    for (const tw of towerList()) {
      const ts = alive(0);
      if (!ts.length) return;
      const t = U.pick(ts, cb.rng);
      let dmg = U.ri(15, 25, cb.rng) + Math.floor(cb.day / 7) * 3;
      dmg = Math.max(1, Math.round(dmg * (1 - (cb.hstat[0].armor || 0) / 100)));
      const nm = name(t);
      const killed = applyDmg(t, dmg);
      log(`${tw ? cap(tw.name) : cb.siege ? 'La torre central' : 'Una torre de flechas'} dispara a ${nm}: ${dmg} de daño${killed ? `, mueren ${killed}` : ''}.`);
      if (cb.visible) {
        const x0 = tw ? hcx(tw.cells[0][0], tw.cells[0][1]) : BW - 20, y0 = tw ? hcy(tw.cells[0][1]) - 34 : TOPA - 30;
        cb.fx.push({ kind: 'shot', x0, y0, x1: hcx(t.x, t.y), y1: hcy(t.y) - 8, t0: performance.now(), ms: 260 * speedMul() });
        await wait(260);
        fxText(t, `-${dmg}`, '#ff7b6b'); fxFlash(t);
        await wait(250);
      }
    }
  }

  /* ---------- Catapulta del atacante ----------
     Dispara al empezar cada ronda contra la muralla, la puerta o las torres laterales. Sin Balística apunta al azar
     y acierta la mitad de las veces; con ella el blanco lo elige su dueño (avanzado: dos disparos; experto: no falla). */
  const hasCatapult = () => !!(cb.siege && cb.heroes[0]);
  const catTargets = () => (cb.siege ? cb.siege.pieces.filter(p => p.hp > 0) : []);
  const pieceCenter = p => {
    let x = 0, y = 0;
    for (const [cx, cy] of p.cells) { x += hcx(cx, cy); y += hcy(cy); }
    return [x / p.cells.length, y / p.cells.length - 10];
  };
  /* Blanco que elige la IA: primero abrir brecha (rematar lo dañado); con la brecha abierta, las torres */
  function aiCatTarget() {
    const ps = catTargets();
    const breach = cb.siege.pieces.some(p => p.kind !== 'tower' && p.hp <= 0);
    const sc = p => p.kind === 'tower' ? (breach ? 8 : 1) : breach ? 0 : (p.hp === 1 ? 6 : 3) + (p.kind === 'gate' ? 1 : 0);
    let best = ps[0];
    for (const p of ps) if (sc(p) > sc(best)) best = p;
    return best ? best.id : 0;
  }
  function catDecide() {
    const manual = cb.human[0] && !cb.auto[0];
    if (cb.net) {
      return netDecision(0, manual,
        () => ({ p: catInput().then(a => ({ type: 'cat', id: a.id })), cancel: () => submit({ type: '_server' }) }),
        () => ({ type: 'cat', id: aiCatTarget() }),
        `${Art.uiImg('sk_catapulta', 2)} Catapulta: ${manual ? `esperando a que ${U.esc(ownerName(0))} elija el blanco` : 'apunta la IA'}`,
        hashKey(syncKey())).then(a => a.id);
    }
    if (manual && cb.visible) return catInput().then(a => a.id);
    return Promise.resolve(aiCatTarget());
  }
  async function catapultFire() {
    if (!hasCatapult()) return;
    const lv = cb.hstat[0].ballis || 0;
    for (let shot = 0; shot < (lv >= 2 ? 2 : 1); shot++) {
      const ps = catTargets();
      if (!ps.length || cb.over) return;
      let p;
      if (lv >= 1) {
        const id = await catDecide();
        p = ps.find(q => q.id === id) || ps.find(q => q.id === aiCatTarget()) || ps[0];
      } else p = U.pick(ps, cb.rng);
      const hit = lv >= 3 || cb.rng() < (lv ? 0.75 : 0.5);
      const [px, py] = pieceCenter(p);
      if (cb.visible) {
        cb.fx.push({ kind: 'rock', x0: 30, y0: TOPA - 16, x1: px, y1: py, t0: performance.now(), ms: 560 * speedMul() });
        await wait(560);
      }
      if (hit) {
        p.hp--;
        log(`La catapulta alcanza ${p.name}: ${p.hp > 0 ? `queda dañad${p.fem ? 'a' : 'o'}` : p.kind === 'gate' ? 'se viene abajo' : 'se derrumba'}.`);
      } else log(`La catapulta falla el disparo contra ${p.name}.`);
      if (cb.visible) {
        cb.fx.push({ kind: 'dust', x: px, y: py, big: hit && p.hp <= 0, t0: performance.now(), ms: 650 });
        cb.fx.push({ kind: 'text', x: px, y: py - 18, text: hit ? (p.hp > 0 ? '¡Impacto!' : '¡Derribada!') : 'Fallo', color: hit ? '#ffb070' : '#c8c8c8', t0: performance.now(), ms: 1100 });
        if (view) renderSides();
        await wait(450);
      }
    }
  }
  /* El jugador elige el blanco haciendo clic sobre la muralla, la puerta o una torre */
  function catInput() {
    return new Promise(resolve => {
      view.turn = { s: null, mode: 'cat', canWait: false, resolve, reach: new Map(), spell: null, armed: null };
      if (view.hover) view.intent = intent(view.hover.cx, view.hover.cy, view.hover.mx, view.hover.my);
      updateButtons(); updateHint(); renderQueue();
    });
  }

  /* ---------- Hechizos ---------- */
  function heroCanCast(side) {
    const h = cb.heroes[side];
    return !!h && cb.cast[side] !== cb.round && h.spells.some(sp => !D.SPELLS[sp].adventure && D.SPELLS[sp].cost <= h.mana);
  }
  function deadAt(side, x, y) { return cb.stacks.find(s => !s.alive && s.side === side && s.x === x && s.y === y && !at(x, y)); }
  function validTarget(side, sp, t) {
    const S = D.SPELLS[sp];
    if (S.target === 'cell') return inb(t.x, t.y);
    if (!t || !t.d) return false;
    if (S.target === 'enemy') return t.alive && t.side !== side;
    if (S.kind === 'raise') return t.side === side && (t.alive ? totalHp(t) < t.n0 * t.maxHp : !at(t.x, t.y));
    return t.alive && t.side === side;
  }
  /* Efecto de un hechizo con la Hechicería del héroe; daño que recibe una tropa (criaturas y Resistencia de su héroe) */
  function spellAmt(side, sp) {
    const S = D.SPELLS[sp], v = D.spellAmount(sp, cb.hstat[side].pow);
    return S.kind === 'buff' ? v : Math.round(v * (1 + (cb.hstat[side].sorc || 0) / 100));
  }
  function spellHit(side, t, amt) {
    let d = t.d.resist ? amt / 2 : amt;
    if (t.side !== side) d *= 1 - (cb.hstat[t.side].resist || 0) / 100;
    return Math.max(1, Math.round(d));
  }
  async function castSpell(side, sp, tgt) {
    const h = cb.heroes[side], S = D.SPELLS[sp], pow = cb.hstat[side].pow;
    h.mana -= S.cost;
    cb.cast[side] = cb.round;
    const amt = spellAmt(side, sp);
    log(`${h.name} lanza ${S.name}.`);
    if (view && cb.visible) renderSides();
    if (cb.visible) {
      fxBurst(tgt.x, tgt.y, sp, S.target === 'cell');
      await wait(420);
    }
    switch (S.kind) {
      case 'dmg': {
        const d = spellHit(side, tgt, amt);
        const nm = name(tgt);
        const k = applyDmg(tgt, d);
        log(`${nm} recibe ${d} de daño${k ? `, mueren ${k}` : ''}.`);
        if (cb.visible) { fxText(tgt, `-${d}`, '#ff9b5b'); fxFlash(tgt); }
        if (!tgt.alive) log(`${tgt.d.name} de ${sideName(tgt.side)} cae.`);
        break;
      }
      case 'area': {
        for (const s of alive()) {
          if (hdist(s.x, s.y, tgt.x, tgt.y) > 1) continue;
          const d = spellHit(side, s, amt);
          const nm = name(s);
          const k = applyDmg(s, d);
          log(`${nm} recibe ${d} de daño${k ? `, mueren ${k}` : ''}.`);
          if (cb.visible) { fxText(s, `-${d}`, '#ff9b5b'); fxFlash(s); }
          if (!s.alive) log(`${s.d.name} de ${sideName(s.side)} cae.`);
        }
        break;
      }
      case 'buff': {
        tgt.effects = tgt.effects.filter(e => e.sp !== sp);
        tgt.effects.push({ sp, stat: S.stat, amt, rounds: D.spellDuration(pow) });
        if (cb.visible) fxText(tgt, `${amt > 0 ? '+' : ''}${amt}`, amt > 0 ? '#9fe3ff' : '#d9a0ff');
        break;
      }
      case 'heal': {
        const before = tgt.hpTop;
        tgt.hpTop = Math.min(tgt.maxHp, tgt.hpTop + amt);
        tgt.effects = tgt.effects.filter(e => e.amt > 0);
        if (cb.visible) fxText(tgt, `+${tgt.hpTop - before}`, '#7dff8a');
        break;
      }
      case 'raise': {
        const k = addHp(tgt, amt);
        log(`${tgt.d.name}: ${k} criaturas vuelven a la vida.`);
        if (cb.visible) fxText(tgt, `+${k}`, '#7dff8a');
        break;
      }
    }
    if (cb.visible) await wait(350);
  }
  function aiChooseCast(side) {
    const h = cb.heroes[side];
    if (!h || cb.cast[side] === cb.round) return null;
    const pow = cb.hstat[side].pow;
    const foes = alive(1 - side), mine = alive(side);
    if (!foes.length) return null;
    const kv = (t, d) => Math.min(d, totalHp(t)) / t.maxHp * value(t);
    let best = null;
    const consider = (sp, target, v) => { if (v > 0 && (!best || v > best.v)) best = { spell: sp, target, v }; };
    for (const sp of h.spells) {
      const S = D.SPELLS[sp];
      if (S.adventure || S.cost > h.mana) continue;
      const amt = spellAmt(side, sp);
      switch (S.kind) {
        case 'dmg': for (const t of foes) consider(sp, t, kv(t, spellHit(side, t, amt))); break;
        case 'area':
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let v = 0;
            for (const s of alive()) if (hdist(s.x, s.y, x, y) <= 1) v += (s.side === side ? -1.3 : 1) * kv(s, spellHit(side, s, amt));
            consider(sp, { x, y }, v);
          }
          break;
        case 'buff': {
          const targets = S.target === 'ally' ? mine : foes;
          for (const t of targets) {
            if (t.effects.some(e => e.sp === sp)) continue;
            let f = S.stat === 'spd' ? 0.07 : 0.12;
            if (S.stat === 'spd' && S.target === 'enemy' && t.d.shots) f = 0.02;
            consider(sp, t, totalHp(t) / t.maxHp * value(t) * f);
          }
          break;
        }
        case 'heal': for (const t of mine) consider(sp, t, Math.min(t.maxHp - t.hpTop, amt) / t.maxHp * value(t)); break;
        case 'raise':
          for (const t of cb.stacks) {
            if (t.side !== side || (!t.alive && at(t.x, t.y))) continue;
            consider(sp, t, Math.min(t.n0 * t.maxHp - totalHp(t), amt) / t.maxHp * value(t));
          }
          break;
      }
    }
    return best && best.v >= 60 ? best : null;
  }

  /* ---------- IA de combate ---------- */
  function distField(s, foes) {
    const df = new Map(), q = [];
    for (const f of foes) for (const [x, y] of nbrs(f.x, f.y)) {
      const k = x + ',' + y;
      if (!inb(x, y) || df.has(k) || (blocked(x, y, s))) continue;
      df.set(k, 0); q.push([x, y]);
    }
    while (q.length) {
      const [x, y] = q.shift();
      const d = df.get(x + ',' + y);
      for (const [nx, ny] of nbrs(x, y)) {
        const k = nx + ',' + ny;
        if (df.has(k) || blocked(nx, ny, s)) continue;
        df.set(k, d + 1); q.push([nx, ny]);
      }
    }
    return df;
  }
  function aiAction(s) {
    const foes = alive(1 - s.side);
    if (!foes.length) return { type: 'defend' };
    const ev = (a, t, o) => { const r = dmgRange(a, t, o); return (r.min + r.max) / 2; };
    const kv = (t, d) => Math.min(d, totalHp(t)) / t.maxHp * value(t);
    if (canShoot(s)) {
      let best = null;
      for (const t of foes) {
        let v = kv(t, ev(s, t, { ranged: true }));
        if (t.d.shots) v *= 1.3;
        if (!best || v > best.v) best = { t, v };
      }
      return { type: 'shoot', target: best.t };
    }
    const rm = reach(s);
    let best = null;
    for (const t of foes) {
      for (const [cx, cy] of nbrs(t.x, t.y)) {
        const e = rm.get(cx + ',' + cy);
        if (!e) continue;
        const d = ev(s, t, { melee: true, charge: e.d });
        let v = kv(t, d);
        if (t.d.shots) v *= 1.4;
        if (!s.d.noRetal && t.retals > 0 && d < totalHp(t)) {
          const left = Math.ceil((totalHp(t) - d) / t.maxHp);
          const rr = dmgRange(Object.assign({}, t, { n: left }), s, { melee: true });
          v -= kv(s, (rr.min + rr.max) / 2) * 0.6;
        }
        v -= e.d * 0.5;
        if (!best || v > best.v) best = { t, from: { x: cx, y: cy }, v };
      }
    }
    if (best) return { type: 'attack', target: best.t, from: best.from };
    // asedio: los defensores esperan tras la muralla a que el enemigo llegue
    if (cb.siege && s.side === 1 && !s.d.fly) return { type: 'defend' };
    const df = s.d.fly ? null : distField(s, foes);
    let bc = null;
    for (const e of rm.values()) {
      let d;
      if (df) d = df.has(e.x + ',' + e.y) ? df.get(e.x + ',' + e.y) : 100 + Math.min(...foes.map(f => hdist(f.x, f.y, e.x, e.y))) + (isMoat(e.x, e.y) ? 5 : 0);
      else d = Math.min(...foes.map(f => hdist(f.x, f.y, e.x, e.y)));
      const sc = d * 10 + e.d * 0.1;
      if (!bc || sc < bc.sc) bc = { e, sc };
    }
    if (bc && (bc.e.x !== s.x || bc.e.y !== s.y)) return { type: 'move', x: bc.e.x, y: bc.e.y };
    return { type: 'defend' };
  }

  /* ---------- Resultado ---------- */
  function finish() {
    const res = { winner: cb.winner, retreat: cb.retreat, xp: [0, 0], losses: [[], []], healed: [[], []], heroes: cb.heroes.slice() };
    for (let side = 0; side < 2; side++) {
      const army = cb.armies[side];
      // Primeros auxilios: el ganador recupera parte de sus criaturas caídas
      const heal = cb.winner === side && cb.retreat !== side ? (cb.hstat[side].heal || 0) : 0;
      for (const st of cb.stacks.filter(x => x.side === side)) {
        const dead = Math.max(0, st.n0 - (st.alive ? st.n : 0));
        const back = heal ? Math.floor(dead * heal / 100) : 0;
        const n = st.n0 - dead + back;
        army[st.slot] = n > 0 ? { cid: st.cid, n } : null;
        if (dead - back > 0) res.losses[side].push({ cid: st.cid, n: dead - back });
        if (back > 0) res.healed[side].push({ cid: st.cid, n: back });
        res.xp[1 - side] += dead * st.d.hp;
      }
      if (cb.retreat === side) for (let i = 0; i < army.length; i++) army[i] = null;
    }
    if (cb.heroes[1] && cb.winner === 0) res.xp[0] += 500;
    if (cb.heroes[0] && cb.winner === 1) res.xp[1] += 500;
    return res;
  }

  /* ---------- Interfaz visual ---------- */
  function initView() {
    const v = {
      root: document.getElementById('combat'),
      cv: document.getElementById('cbCanvas'),
      left: document.getElementById('cbLeft'), right: document.getElementById('cbRight'),
      queue: document.getElementById('cbQueue'), logEl: document.getElementById('cbLog'),
      title: document.getElementById('cbTitle'), hint: document.getElementById('cbHint'),
      spellList: document.getElementById('cbSpellList'),
      btn: {
        spell: document.getElementById('cbSpell'), wait: document.getElementById('cbWait'),
        defend: document.getElementById('cbDefend'), auto: document.getElementById('cbAuto'),
        retreat: document.getElementById('cbRetreat'),
      },
      card: document.getElementById('cbCard'),
      turn: null, hover: null, intent: null, running: false, mouse: null, pin: null, qHover: null, tipAt: 0,
    };
    v.ctx = v.cv.getContext('2d');
    const cellFromEvent = e => {
      const r = v.cv.getBoundingClientRect();
      const bx = r.left + v.cv.clientLeft, by = r.top + v.cv.clientTop;
      const mx = (e.clientX - bx) * v.cv.width / v.cv.clientWidth / S, my = (e.clientY - by) * v.cv.height / v.cv.clientHeight / S;
      const h = hexAt(mx, my);
      return { cx: h ? h.x : -1, cy: h ? h.y : -1, mx, my };
    };
    window.addEventListener('resize', () => { if (v.running) layout(); });
    v.cv.addEventListener('mousemove', e => {
      const c = cellFromEvent(e);
      v.hover = c;
      v.mouse = { x: e.clientX, y: e.clientY };
      v.intent = v.turn ? intent(c.cx, c.cy, c.mx, c.my) : null;
      updateHint();
      updateTip();
      v.cv.style.cursor = cursorFor(v.intent);
    });
    v.cv.addEventListener('mouseleave', () => { v.hover = null; v.intent = null; v.mouse = null; updateHint(); UI.hideTip('combat'); });
    v.cv.addEventListener('click', e => {
      if (!v.turn) return;
      const c = cellFromEvent(e);
      const it = intent(c.cx, c.cy, c.mx, c.my);
      if (!it) return;
      // Con confirmación: el primer clic sobre un enemigo lo marca y muestra el daño; el segundo ataca
      if ((it.type === 'attack' || it.type === 'shoot') && UI.prefs.cbConfirm) {
        const A = v.turn.armed;
        if (!A || A.target !== it.target) { v.turn.armed = it; updateHint(); updateTip(); return; }
      }
      submit(it);
    });
    v.cv.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (v.turn && v.turn.mode === 'spell') { v.turn.mode = 'normal'; v.turn.spell = null; updateHint(); return; }
      const c = cellFromEvent(e);
      const s = inb(c.cx, c.cy) ? at(c.cx, c.cy) : null;
      if (s) { if (v.pin === s.uid) unpin(); else pinCard(s); return; }
      unpin();
      if (v.turn && v.turn.armed) { v.turn.armed = null; updateHint(); }
    });
    v.root.addEventListener('mousedown', e => { if (e.button === 0) unpin(); });
    v.queue.addEventListener('mousemove', e => {
      const q = e.target.closest('[data-uid]');
      const s = q && cb.stacks.find(x => x.uid === +q.dataset.uid && x.alive);
      v.qHover = s ? s.uid : null;
      if (s) UI.showTip(unitTip(s), e.clientX, e.clientY, 'cbq'); else UI.hideTip('cbq');
    });
    v.queue.addEventListener('mouseleave', () => { v.qHover = null; UI.hideTip('cbq'); });
    v.btn.wait.onclick = () => v.turn && v.turn.canWait && submit({ type: 'wait' });
    v.btn.defend.onclick = () => v.turn && submit({ type: 'defend' });
    v.btn.auto.onclick = () => v.turn && submit({ type: 'auto' });
    v.btn.retreat.onclick = async () => {
      if (!v.turn) return;
      const t = v.turn;
      const ok = await UI.msg('Huir', '¿Seguro que quieres huir? Perderás todo el ejército y el héroe volverá a la taberna.', ['Huir', 'Seguir luchando']);
      if (ok === 0 && v.turn === t) submit({ type: 'retreat' });
    };
    v.btn.spell.onclick = () => { if (v.turn) toggleSpellList(); };
    document.addEventListener('keydown', e => {
      if (!v.turn || v.root.classList.contains('hidden') || document.querySelector('.modalBack')) return;
      const k = e.key.toLowerCase();
      if (k === 'w') v.btn.wait.click();
      else if (k === 'd') v.btn.defend.click();
      else if (k === 'a') v.btn.auto.click();
      else if (k === 's') v.btn.spell.click();
      else if (k === 'escape') { v.spellList.classList.add('hidden'); if (v.turn.mode !== 'cat') v.turn.mode = 'normal'; v.turn.armed = null; unpin(); updateHint(); }
    });
    return v;
  }

  /* ---------- Ficha de tropa y vista previa del ataque ---------- */
  const EFF_STAT = { att: 'ataque', def: 'defensa', spd: 'velocidad' };
  /* Daño estimado, bajas y respuesta del rival para una intención de ataque */
  function attackInfo(a, it) {
    const t = it.target, ranged = it.type === 'shoot';
    const r = dmgRange(a, t, ranged ? { ranged: true } : { melee: true, charge: it.moved });
    const k1 = killsFor(t, r.min), k2 = killsFor(t, r.max);
    let ret = null;
    if (!ranged && !a.d.noRetal && t.retals > 0) {
      const left = dmg => { const tot = totalHp(t) - dmg; return tot > 0 ? Math.ceil(tot / t.maxHp) : 0; };
      const nHi = left(r.min), nLo = left(r.max);
      if (nHi > 0) {
        const hi = dmgRange(Object.assign({}, t, { n: nHi }), a, { melee: true }).max;
        const lo = nLo > 0 ? dmgRange(Object.assign({}, t, { n: nLo }), a, { melee: true }).min : 0;
        ret = { min: lo, max: hi };
      }
    }
    const notes = [];
    if (ranged && hdist(a.x, a.y, t.x, t.y) > RANGE) notes.push(`a más de ${RANGE} casillas: daño a la mitad`);
    if (ranged && behindWall(a, t)) notes.push('tras la muralla: daño a la mitad');
    const tm = moatDef();
    if (tm && (tm.att || tm.def) && isMoat(t.x, t.y) && !t.d.fly) notes.push(`en ${tm.name.toLowerCase()}: ${[tm.att && `−${tm.att} ataque`, tm.def && `−${tm.def} defensa`].filter(Boolean).join(', ')}`);
    if (!ranged && a.d.shots && !a.d.noPenalty) notes.push('tirador cuerpo a cuerpo: daño a la mitad');
    if (!ranged && a.d.charge && it.moved) notes.push(`carga: +${it.moved * 5}% de daño`);
    if (a.d.double) notes.push('ataca dos veces');
    if (!ranged && a.d.noRetal) notes.push('el enemigo no responde');
    return { r, k1, k2, ret, notes };
  }
  /* Ataque que se está apuntando: el del ratón o el marcado con el primer clic */
  function preview() {
    const T = view && view.turn;
    if (!T || T.mode !== 'normal') return null;
    const it = view.intent;
    if (it && (it.type === 'attack' || it.type === 'shoot')) return it;
    if (T.armed && T.armed.target.alive) return T.armed;
    return null;
  }
  function unitTip(s, full) {
    const d = s.d, col = Game.ownerColor(cb.owners[s.side]);
    const owner = cb.heroes[s.side] ? cb.heroes[s.side].name : Game.ownerName(cb.owners[s.side]);
    const A = sAtt(s), Df = Math.round(sDef(s)), Sp = sSpd(s);
    const mod = (v, b) => v !== b ? ` <span class="muted">(${b}${v > b ? '+' : '−'}${Math.abs(v - b)})</span>` : '';
    const ab = Object.keys(D.ABIL).filter(k => d[k]).map(k => D.ABIL[k]);
    let h = `<div class="tipHead">${Art.crImg(s.cid, 2, s.side === 1 ? 'flip' : '')}<b>${U.esc(d.name)} × ${s.n}</b></div>`;
    h += `<div class="muted"><span class="pdot" style="background:${col}"></span>${U.esc(owner)} · nivel ${d.tier}${s === cb.active ? ' · <span style="color:#ffe27a">actúa ahora</span>' : ''}</div>`;
    h += `<div class="bar hp"><div style="width:${Math.round(s.hpTop / s.maxHp * 100)}%"></div><span>Vida ${s.hpTop}/${s.maxHp} · total ${totalHp(s)}</span></div>`;
    h += `<div class="uStats">
      <span>${Art.statImg('att', 1)} Ataque <b>${A}</b>${mod(A, d.att)}</span>
      <span>${Art.statImg('def', 1)} Defensa <b>${Df}</b>${mod(Df, d.def)}</span>
      <span>${Art.uiImg('stat_att', 1)} Daño <b>${d.min}-${d.max}</b></span>
      <span>${Art.uiImg('art_botas', 1)} Velocidad <b>${Sp}</b>${mod(Sp, d.spd)}</span>
      ${d.shots ? `<span>${Art.spellImg('flecha', 1)} Disparos <b>${s.shots}/${d.shots}</b></span>` : ''}
      <span>${Art.statImg('def', 1)} Respuestas <b>${s.retals}</b></span>
    </div>`;
    if (ab.length) h += `<div><i>${ab.join(' · ')}</i></div>`;
    for (const e of s.effects) h += `<div style="color:${e.amt > 0 ? '#9fe3ff' : '#d9a0ff'}">${Art.spellImg(e.sp, 1)} ${D.SPELLS[e.sp].name}: ${e.amt > 0 ? '+' : ''}${e.amt} ${EFF_STAT[e.stat] || ''} · ${e.rounds} ronda${e.rounds === 1 ? '' : 's'}</div>`;
    if (s.defending) h += `<div style="color:#9fe3ff">${Art.statImg('def', 1)} Defendiéndose: +30% defensa</div>`;
    const pv = preview();
    if (pv && pv.target === s && view.turn) {
      const a = view.turn.s, I = attackInfo(a, pv);
      h += `<hr><div style="color:#ff8a7a"><b>${pv.type === 'shoot' ? 'Disparo' : 'Ataque'} de ${U.esc(a.d.name)} × ${a.n}</b></div>`;
      h += `<div>Daño estimado <b>${I.r.min}-${I.r.max}</b> · mueren <b>${I.k1 === I.k2 ? I.k1 : I.k1 + '-' + I.k2}</b></div>`;
      if (I.ret) h += `<div>Responderá con ${I.ret.min}-${I.ret.max} de daño</div>`;
      if (I.notes.length) h += `<div class="muted">${I.notes.join(' · ')}</div>`;
      if (UI.prefs.cbConfirm) h += `<div class="muted">${view.turn.armed && view.turn.armed.target === s ? 'Clic otra vez para confirmar' : 'Clic para apuntar'}</div>`;
    }
    if (full) h += `<div class="muted small">Clic derecho o Esc para cerrar</div>`;
    return h;
  }
  /* Ficha que sigue al ratón al pasar sobre una tropa */
  function updateTip() {
    if (!view) return;
    view.tipAt = performance.now();
    const H = view.hover;
    const s = H && view.mouse && inb(H.cx, H.cy) ? at(H.cx, H.cy) : null;
    if (!s || view.pin === s.uid) { UI.hideTip('combat'); return; }
    // la ficha va al lado contrario del ataque para no tapar la casilla desde la que se ataca
    const pv = preview();
    let left = false;
    if (pv && pv.target === s && view.turn) {
      const src = pv.type === 'attack' ? pv.from : view.turn.s;
      left = hcx(src.x, src.y) > hcx(s.x, s.y);
    }
    UI.showTipAt(unitTip(s), cellRect(s), 'combat', left);
  }
  /* Rectángulo en pantalla de la casilla de una tropa */
  function cellRect(s) {
    const r = view.cv.getBoundingClientRect(), k = view.cv.clientWidth / view.cv.width;
    return { x: r.left + view.cv.clientLeft + hx0(s.x, s.y) * S * k, y: r.top + view.cv.clientTop + hy0(s.y) * S * k, w: HXW * S * k, h: HXH * S * k };
  }
  /* Ficha fija junto a la tropa (clic derecho) */
  function pinCard(s) {
    view.pin = s.uid;
    UI.hideTip('combat');
    refreshCard();
  }
  function unpin() {
    if (!view || view.pin == null) return;
    view.pin = null;
    view.card.classList.add('hidden');
    view.cardHtml = null;
  }
  function refreshCard() {
    const s = cb.stacks.find(x => x.uid === view.pin);
    if (!s || !s.alive) { unpin(); return; }
    const html = unitTip(s, true);
    const c = view.card;
    if (view.cardHtml !== html) { c.innerHTML = html; view.cardHtml = html; }
    c.classList.remove('hidden');
    const R0 = cellRect(s);
    let left = R0.x + R0.w + 10;
    if (left + c.offsetWidth > window.innerWidth - 6) left = R0.x - c.offsetWidth - 10;
    const top = U.clamp(R0.y, 4, Math.max(4, window.innerHeight - c.offsetHeight - 4));
    c.style.left = Math.max(4, left) + 'px'; c.style.top = top + 'px';
  }
  /* Cursor de espada o de arco al apuntar a un enemigo */
  const cursors = {};
  function cursorFor(it) {
    if (!it) return 'default';
    const key = it.type === 'shoot' ? 'shoot' : it.type === 'attack' ? 'attack' : null;
    if (!key) return 'pointer';
    if (!cursors[key]) {
      const src = Art.trim(key === 'shoot' ? Art.spell('flecha') : Art.stat('att'));
      const s = Math.max(1, Math.floor(30 / Math.max(src.width, src.height)));
      const c = document.createElement('canvas'); c.width = src.width * s + 2; c.height = src.height * s + 2;
      const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
      // contorno oscuro para que se vea sobre cualquier terreno
      for (const [ox, oy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) x.drawImage(src, ox, oy, src.width * s, src.height * s);
      x.globalCompositeOperation = 'source-in'; x.fillStyle = '#1b1426'; x.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'source-over'; x.drawImage(src, 1, 1, src.width * s, src.height * s);
      cursors[key] = `url(${c.toDataURL()}) ${Math.round(c.width / 2)} ${Math.round(c.height / 2)}, crosshair`;
    }
    return cursors[key];
  }
  function submit(a) {
    const t = view.turn;
    if (!t) return;
    view.turn = null; view.intent = null;
    view.spellList.classList.add('hidden');
    updateButtons(); updateHint();
    t.resolve(a);
  }
  function humanInput(s, canWait) {
    return new Promise(resolve => {
      view.turn = { s, canWait, resolve, reach: reach(s), mode: 'normal', spell: null, armed: null };
      if (view.hover) view.intent = intent(view.hover.cx, view.hover.cy, view.hover.mx, view.hover.my);
      updateButtons(); updateHint(); renderQueue(); renderSides();
    });
  }
  function intent(cx, cy, mx, my) {
    const T = view.turn;
    if (!T || !inb(cx, cy)) return null;
    if (T.mode === 'cat') { const p = pieceAt(cx, cy); return p && p.hp > 0 ? { type: 'cat', id: p.id, p } : null; }
    const s = T.s;
    if (T.mode === 'spell') {
      const S = D.SPELLS[T.spell];
      if (S.target === 'cell') return { type: 'cast', spell: T.spell, target: { x: cx, y: cy } };
      let t = at(cx, cy);
      if (!t && S.kind === 'raise') t = deadAt(s.side, cx, cy);
      if (t && validTarget(s.side, T.spell, t)) return { type: 'cast', spell: T.spell, target: t };
      return null;
    }
    const t = at(cx, cy);
    if (t && t.side !== s.side) {
      if (canShoot(s)) return { type: 'shoot', target: t };
      const cands = [];
      for (const [x, y] of nbrs(t.x, t.y)) {
        if (x === s.x && y === s.y) cands.push({ x, y, d: 0 });
        else { const e = T.reach.get(x + ',' + y); if (e) cands.push({ x, y, d: e.d }); }
      }
      if (!cands.length) return null;
      // el lado del ataque es el vecino en la dirección en que apunta el ratón desde el centro del objetivo
      const vx = mx - hcx(t.x, t.y), vy = my - hcy(t.y), vl = Math.hypot(vx, vy);
      let pick;
      if (vl < 4) pick = cands.slice().sort((a, b) => a.d - b.d)[0];
      else {
        const sc = c => ((hcx(c.x, c.y) - hcx(t.x, t.y)) * vx + (hcy(c.y) - hcy(t.y)) * vy) / Math.hypot(hcx(c.x, c.y) - hcx(t.x, t.y), hcy(c.y) - hcy(t.y));
        pick = cands.slice().sort((a, b) => sc(b) - sc(a))[0];
      }
      return { type: 'attack', target: t, from: { x: pick.x, y: pick.y }, moved: pick.d };
    }
    if (!t && !(cx === s.x && cy === s.y) && T.reach.has(cx + ',' + cy)) return { type: 'move', x: cx, y: cy };
    return null;
  }
  /* Aviso al mover por el foso: qué le hará a la tropa */
  function moatWarn(T, it) {
    const M = moatDef();
    if (!M || T.s.d.fly || !pathFrom(T.reach, it.x, it.y).some(p => isMoat(p.x, p.y))) return '';
    const stay = isMoat(it.x, it.y);
    const fx = [M.stop && 'se detiene', M.dmg && T.s.side === 0 && `pierde un ${Math.round(M.dmg * 100)}% de la vida`, stay && M.att && `−${M.att} ataque`, stay && M.def && `−${M.def} defensa`].filter(Boolean);
    return fx.length ? ` <span class="hintKey">${M.name}: ${fx.join(', ')}</span>` : '';
  }
  function updateHint() {
    if (!view) return;
    const it = view.intent, T = view.turn;
    const cr = (st, side) => Art.crImg(st.cid, 2, side === 1 ? 'flip' : '');
    let html = '';
    if (T && T.mode === 'cat') {
      const p = it && it.type === 'cat' ? it.p : null;
      html = `${Art.uiImg('sk_catapulta', 2)} ` + (p ? `Catapulta: disparar ${toName(p)} (${p.hp > 1 ? 'en pie' : `dañad${p.fem ? 'a' : 'o'}`})`
        : 'Elige el blanco de la catapulta: un tramo de muralla, la puerta o una torre');
    } else if (T && it) {
      if (it.type === 'move') html = `${Art.uiImg('ui_move', 2)} Mover ${cr(T.s, T.s.side)} ${U.esc(T.s.d.name)} aquí` + moatWarn(T, it);
      else if (it.type === 'shoot' || it.type === 'attack') {
        const I = attackInfo(T.s, it);
        const armed = T.armed && T.armed.target === it.target;
        html = `${Art.uiImg(it.type === 'shoot' ? 'sp_flecha' : 'stat_att', 2)} ${it.type === 'shoot' ? 'Disparar a' : 'Atacar a'} ${cr(it.target, it.target.side)} ${U.esc(it.target.d.name)}: ${I.r.min}-${I.r.max} de daño (mueren ${I.k1 === I.k2 ? I.k1 : I.k1 + '-' + I.k2})${I.ret ? ` · responde ${I.ret.min}-${I.ret.max}` : ''}`
          + (UI.prefs.cbConfirm ? ` <span class="hintKey">${armed ? 'clic otra vez para confirmar' : 'clic para apuntar'}</span>` : '');
      } else if (it.type === 'cast') {
        const S = D.SPELLS[it.spell];
        html = `${Art.spellImg(it.spell, 2)} Lanzar ${S.name}` + (it.target.d ? ` sobre ${cr(it.target, it.target.side)} ${U.esc(it.target.d.name)}` : '');
      }
    } else if (T && T.mode === 'spell') html = `${Art.spellImg(T.spell, 2)} Elige el objetivo de ${D.SPELLS[T.spell].name} (clic derecho para cancelar)`;
    else if (T && T.armed && T.armed.target.alive) {
      const I = attackInfo(T.s, T.armed);
      html = `${Art.uiImg('stat_att', 2)} Objetivo: ${cr(T.armed.target, T.armed.target.side)} ${U.esc(T.armed.target.d.name)} · ${I.r.min}-${I.r.max} de daño <span class="hintKey">clic sobre él para atacar · clic derecho para cancelar</span>`;
    }
    else if (T) html = `Turno de ${cr(T.s, T.s.side)} ${U.esc(name(T.s))}: mueve, ataca o elige una acción`;
    else if (view.waitHtml) html = view.waitHtml;   // combate en directo: a quién se espera
    else if (view.hover && inb(view.hover.cx, view.hover.cy)) {
      const s = at(view.hover.cx, view.hover.cy);
      if (s) html = `${cr(s, s.side)} ${U.esc(name(s))} · ${Art.statImg('att', 1)} ${sAtt(s)} · ${Art.statImg('def', 1)} ${Math.round(sDef(s))} · Vida ${s.hpTop}/${s.maxHp} · Vel ${sSpd(s)}${s.d.shots ? ` · Disparos ${s.shots}` : ''}`;
    }
    if (view.hintHtml !== html) { view.hint.innerHTML = html; view.hintHtml = html; }
  }
  function updateButtons() {
    const T = view.turn && view.turn.s ? view.turn : null;
    const b = view.btn;
    b.wait.disabled = !T || !T.canWait;
    b.defend.disabled = !T;
    b.auto.disabled = !T;
    b.spell.disabled = !T || !heroCanCast(T.s.side);
    b.retreat.disabled = !T || !cb.heroes[T.s.side];
  }
  function toggleSpellList() {
    const el = view.spellList;
    if (!el.classList.contains('hidden')) { el.classList.add('hidden'); return; }
    const T = view.turn, side = T.s.side, h = cb.heroes[side];
    if (!heroCanCast(side)) return;
    const pow = cb.hstat[side].pow;
    const items = h.spells.filter(sp => !D.SPELLS[sp].adventure).map(sp => {
      const S = D.SPELLS[sp];
      const ok = S.cost <= h.mana;
      return `<button class="spellBtn" data-sp="${sp}" ${ok ? '' : 'disabled'}><span class="em">${Art.spellImg(sp, 3)}</span><span><b>${S.name}</b> <span class="muted">· ${S.cost} maná</span><br><small>${D.spellDesc(sp, pow, 1 + (cb.hstat[side].sorc || 0) / 100)}</small></span></button>`;
    }).join('');
    el.innerHTML = `<div class="spTitle">Libro de hechizos · Maná ${h.mana}</div>${items || '<i>No conoces hechizos de combate.</i>'}`;
    el.classList.remove('hidden');
    el.querySelectorAll('.spellBtn').forEach(btn => btn.onclick = () => {
      el.classList.add('hidden');
      T.mode = 'spell'; T.spell = btn.dataset.sp;
      updateHint();
    });
  }
  function heroCard(side) {
    const h = cb.heroes[side];
    const col = Game.ownerColor(cb.owners[side]);
    if (!h) {
      const label = cb.owners[side] < 0 ? (cb.castle ? 'Guarnición' : 'Criaturas neutrales') : 'Guarnición';
      const pic = cb.castle && side === 1 ? Art.img(Art.castle(cb.castle.fac, cb.owners[side]), 3)
        : (() => { const s = cb.stacks.find(x => x.side === side); return s ? Art.crImg(s.cid, 4) : ''; })();
      return `<div class="cbHero" style="border-color:${col}"><div class="cbPortrait">${pic}</div><div class="cbName">${label}</div>${cb.castle && side === 1 ? `<div class="muted">${U.esc(cb.castle.name)}</div>${siegeHtml(1)}` : ''}</div>`;
    }
    const st = cb.hstat[side];
    return `<div class="cbHero" style="border-color:${col}"><div class="cbPortrait">${Art.ptImg(h, 4)}</div>
      <div class="cbName">${U.esc(h.name)}</div><div class="muted">${Game.heroClass(h)} · Nv ${h.level}</div>
      <div class="cbStats"><span>${Art.statImg('att', 2)} ${st.att}</span><span>${Art.statImg('def', 2)} ${st.def}</span><span>${Art.statImg('int', 2)} ${Game.stat(h, 'int')}</span><span>${Art.statImg('pow', 2)} ${st.pow}</span></div>
      <div class="bar mana"><div style="width:${Math.min(100, h.mana / Math.max(1, Game.maxMana(h)) * 100)}%"></div><span>Maná ${h.mana}/${Game.maxMana(h)}</span></div>
      <div class="skRow">${UI.skillIcons(h)}</div>
      ${siegeHtml(side)}
    </div>`;
  }
  /* Estado de las defensas (defensor) o de la catapulta (atacante) */
  function siegeHtml(side) {
    const S = cb.siege;
    if (side === 1 && S) {
      const up = S.pieces.filter(p => p.kind !== 'tower' && p.hp > 0).length, tw = S.pieces.filter(p => p.kind === 'tower');
      const M = D.moatOf(S.moat);
      return `<div class="muted">Muralla: ${up} de 5 en pie${M ? ` · ${M.name.toLowerCase()}${M.mines ? ` (${S.runes.length})` : ''}` : ''}${S.keep ? '<br>Torre central' : ''}${tw.length ? ` · ${tw.filter(p => p.hp > 0).length} de 2 torres` : ''}</div>`;
    }
    if (side === 0 && hasCatapult()) {
      const lv = cb.hstat[0].ballis || 0;
      return `<div class="muted">${Art.uiImg('sk_catapulta', 1)} Catapulta${lv ? ` · Balística (${D.SKILL_LV[lv].toLowerCase()})` : ' (apunta al azar)'}</div>`;
    }
    if (side === 1 && !S && cb.fort) return `<div class="muted">Murallas: +3 defensa${cb.towers ? `<br>${cb.towers} torre(s) de flechas` : ''}</div>`;
    return '';
  }
  function renderSides() { view.left.innerHTML = heroCard(0); view.right.innerHTML = heroCard(1); }
  function renderQueue() {
    const list = [];
    if (cb.active) list.push(cb.active);
    for (const s of cb.pending) if (s.alive && s !== cb.active) list.push(s);
    for (const s of cb.waitList.slice().reverse()) if (s.alive && s !== cb.active) list.push(s);
    view.queue.innerHTML = list.slice(0, 14).map((s, i) => `<div class="qItem ${i === 0 ? 'act' : ''}" style="border-color:${Game.ownerColor(cb.owners[s.side])}" data-uid="${s.uid}">${Art.crImg(s.cid, 2, s.side === 1 ? 'flip' : '')}<small>${s.n}</small></div>`).join('');
  }
  function renderLog() { view.logEl.innerHTML = cb.log.slice(-6).map(l => `<div>${U.esc(l)}</div>`).join(''); view.logEl.scrollTop = 1e6; }
  /* Escala entera del pixel art según el espacio disponible */
  function layout() {
    const availW = window.innerWidth - (window.innerWidth > 900 ? 420 : 24), availH = window.innerHeight - 240;
    S = U.clamp(Math.floor(Math.min(availW / BW, availH / BH)), 1, 4);
    view.cv.width = BW * S; view.cv.height = BH * S;
    view.cv.style.width = view.cv.width + 'px'; view.cv.style.height = view.cv.height + 'px';
  }
  const SKY = [
    ['#7fb8e8', '#9ccaf0', '#bcdcf6', '#86a9a6', '#5d8f5a'],
    ['#9fb4c8', '#b4c6d6', '#cbd8e3', '#a09080', '#7d6a4e'],
    ['#f0b878', '#f5cc94', '#f8e0b4', '#dcb98a', '#c49a5a'],
    ['#a9bcd8', '#bfcfe5', '#d6e2f0', '#b8c8dc', '#e6eef6'],
    ['#6f8a7c', '#849e90', '#9ab2a4', '#5e7a6a', '#3d5638'],
    ['#2a1214', '#4a1c1a', '#7a2c1e', '#4a2420', '#2a1a18'],
  ];
  /* Fondo a doble resolución: cielo con tramado, colinas, terreno y la rejilla hexagonal */
  function buildBackground() {
    const t = cb.terrain === D.WATER ? 0 : cb.terrain;
    const AW = BW, AH = BH;
    const c = document.createElement('canvas'); c.width = AW; c.height = AH;
    const x = c.getContext('2d');
    const img = x.createImageData(AW, AH);
    const seed = cb.bgSeed || U.ri(1, 999);
    Art.paintTerrain(img, AW, AH, () => t, seed, 2);
    const d = img.data;
    const set = (px, py, col) => { const o = (py * AW + px) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255; };
    const SK = SKY[t].map(Art.rgb);
    const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let py = 0; py < TOPA; py++) for (let px = 0; px < AW; px++) {
      const v = py / TOPA * 3 + (BAY[(px & 3) + (py & 3) * 4] / 16 - 0.5);
      set(px, py, SK[U.clamp(Math.floor(v), 0, 2)]);
    }
    for (let px = 0; px < AW; px++) {
      const far = Math.round(16 + Art.vnoise(px, 0, 36, seed) * 16), near = Math.round(5 + Art.vnoise(px, 3, 17, seed + 1) * 11);
      for (let py = TOPA - far; py < TOPA; py++) set(px, py, SK[3]);
      if (TOPA - far >= 0) set(px, TOPA - far, Art.rgb(Art.darker(SKY[t][3], 1.12)));
      for (let py = TOPA - near; py < TOPA; py++) set(px, py, SK[4]);
    }
    // tablero: fuera de los hexágonos más oscuro, bordes de casilla y un sombreado de tres tonos
    const TONE = [1, 0.975, 0.95];
    for (let py = TOPA; py < AH; py++) for (let px = 0; px < AW; px++) {
      const i = py * AW + px, o = i * 4, id = IDMAP[i];
      let f;
      if (id < 0) f = 0.62;
      else {
        const r = px + 1 < AW ? IDMAP[i + 1] : -1, b = py + 1 < AH ? IDMAP[i + AW] : -1;
        const l = px > 0 ? IDMAP[i - 1] : -1, tp = IDMAP[i - AW];
        const hx = id % W, hy = (id / W) | 0;
        f = TONE[((cube(hx, hy) - hy) % 3 + 3) % 3];
        if (r !== id || b !== id || l < 0 || tp < 0) f *= 0.8;
      }
      if (py < TOPA + 2) f *= 0.72;
      d[o] *= f; d[o + 1] *= f; d[o + 2] *= f;
    }
    x.putImageData(img, 0, 0);
    const MD = moatDef();
    if (MD) drawMoat(x, MD.look);
    if (cb.siege && cb.heroes[0]) {
      const cs = Art.hi(Art.spr('sk_catapulta'));
      x.drawImage(cs, 14, TOPA - cs.height + 8);
    }
    if (cb.castle) {
      const cs = Art.hi(Art.castle(cb.castle.fac, cb.owners[1]));
      x.drawImage(cs, AW - cs.width - 8, TOPA - cs.height + 16);
    }
    return c;
  }
  /* El foso de cada facción en la columna ante la muralla: agua, lava o ciénaga (con puente ante la puerta), zarzas,
     estacas o runas (solo las que no han estallado) */
  function drawMoat(x, lk) {
    const liquid = { water: ['#2b5c8f', '#1f466e', '#7fb6e6'], lava: ['#b0381a', '#6e1c0c', '#ffb040'], bog: ['#4a5232', '#2e3420', '#7c8c52'] }[lk];
    const px = (ox, oy, pts, col) => { x.fillStyle = col; for (const [a, b, w, h] of pts) x.fillRect(ox + a, oy + b, w || 1, h || 1); };
    for (let y = 0; y < H; y++) {
      const ox = hx0(MOAT_X, y), oy = hy0(y);
      if (y === GATE_Y) {
        if (!liquid) continue;
        // puente levadizo ante la puerta
        x.drawImage(hexShape('#7a5030'), ox, oy);
        x.fillStyle = '#5b3a22';
        for (let k = 6; k < HXH - 4; k += 5) x.fillRect(ox + 4, oy + k, HXW - 8, 1);
        continue;
      }
      if (liquid) {
        x.drawImage(hexShape(liquid[0]), ox, oy);
        x.drawImage(hexShape(liquid[1], true), ox, oy);
        if (lk === 'bog') px(ox, oy, [[9, 12, 2, 2], [19, 17, 3, 2], [12, 25, 2, 2], [22, 27, 2, 1], [15, 9, 1, 1]], liquid[2]);
        else px(ox, oy, [[8, 12, 6], [17, 20, 7], [10, 27, 5]].concat(lk === 'lava' ? [[20, 11, 3], [13, 19, 2], [22, 28, 3]] : []), liquid[2]);
      } else if (lk === 'thorns') {
        x.drawImage(hexShape('#5e5a2e'), ox, oy);
        x.drawImage(hexShape('#34341a', true), ox, oy);
        for (const [a, b] of [[5, 10], [16, 7], [20, 17], [7, 20], [16, 26], [9, 30]]) {
          px(ox, oy, [[a, b, 7, 2], [a + 1, b - 3, 2, 3], [a + 5, b + 2, 2, 3], [a + 3, b + 2, 2, 2]], '#7a4e2a');
          px(ox, oy, [[a + 1, b - 4, 1, 1], [a + 6, b + 5, 1, 1], [a - 1, b, 1, 1], [a + 7, b - 1, 1, 1]], '#eadca4');
          px(ox, oy, [[a + 5, b - 3, 2, 2]], '#e04040');
        }
      } else if (lk === 'spikes') {
        // estacas clavadas en el suelo, con la punta hacia el atacante
        x.drawImage(hexShape('#6e5a3e'), ox, oy);
        x.drawImage(hexShape('#4a3a26', true), ox, oy);
        for (const [a, b] of [[13, 17], [24, 23], [14, 31], [25, 13]]) {
          for (let i = 0; i < 9; i++) px(ox, oy, [[a - i, b - i, 3, 2]], i < 6 ? '#9a6434' : '#f0e4c4');
          px(ox, oy, [[a - 1, b + 1, 5, 2]], '#3a2816');
        }
      } else if (lk === 'runes') {
        if (!cb.siege.runes.includes(MOAT_X + ',' + y)) continue;
        const cx = ox + HXW / 2, cy = oy + HXH / 2;
        x.fillStyle = '#b070ff';
        for (let a = 0; a < 6.28; a += 0.3) x.fillRect(Math.round(cx + Math.cos(a) * 8) - 1, Math.round(cy + Math.sin(a) * 6), 2, 1);
        x.fillRect(cx - 5, cy, 10, 1); x.fillRect(cx, cy - 4, 1, 9);
        x.fillStyle = '#f0d8ff'; x.fillRect(cx - 1, cy - 1, 3, 3);
      }
    }
  }
  function obstSprite(k) {
    const t = cb.terrain === D.WATER ? 0 : cb.terrain;
    const [ox, oy] = k.split(',').map(Number);
    return (ox + oy) % 2 ? Art.spr('boulder') : R.vegSprite(t, ((ox * 7 + oy * 3) % 10) / 10);
  }
  function openView() {
    if (!view) view = initView();
    layout();
    view.bg = buildBackground();
    cb.fx = [];
    view.turn = null; view.hover = null; view.intent = null; view.waitHtml = null;
    const L = cb.heroes[0] ? cb.heroes[0].name : sideName(0), Rr = cb.heroes[1] ? cb.heroes[1].name : (cb.castle ? cb.castle.name : 'Criaturas neutrales');
    view.title.innerHTML = `${Art.uiImg('stat_att', 2)} ${U.esc(L)} contra ${U.esc(Rr)}`;
    view.root.classList.remove('hidden');
    renderSides(); renderLog(); renderQueue(); updateButtons(); updateHint();
    view.running = true;
    const frame = () => {
      if (!view.running) return;
      drawCombat();
      // las tropas cambian aunque el ratón no se mueva: refrescar fichas de vez en cuando
      const now = performance.now();
      if (now - view.tipAt > 150) {
        if (view.mouse) updateTip(); else view.tipAt = now;
        if (view.pin != null) refreshCard();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  function closeView() {
    view.running = false;
    view.turn = null;
    view.waitHtml = null;
    view.mouse = null; view.qHover = null;
    unpin();
    UI.hideTip('combat'); UI.hideTip('cbq');
    view.spellList.classList.add('hidden');
    view.root.classList.add('hidden');
  }

  /* ---------- Animaciones (en píxeles de arte del tablero) ---------- */
  const ctr = (x, y) => ({ x: hcx(x, y), y: hcy(y) });
  function tween(s, a, b, ms) {
    s.anim = { x0: a.x, y0: a.y, x1: b.x, y1: b.y, t0: performance.now(), ms };
    return U.sleep(ms).then(() => { s.anim = null; });
  }
  async function animMove(s, path) {
    renderQueue();
    let cur = ctr(s.x, s.y);
    if (s.d.fly) {
      const p = path[path.length - 1];
      await tween(s, cur, ctr(p.x, p.y), (180 + 40 * hdist(s.x, s.y, p.x, p.y)) * speedMul());
      return;
    }
    for (const p of path) { const nx = ctr(p.x, p.y); await tween(s, cur, nx, 120 * speedMul()); cur = nx; }
  }
  async function animLunge(a, t) {
    renderQueue();
    const A = ctr(a.x, a.y), B = ctr(t.x, t.y), M = { x: A.x + (B.x - A.x) * 0.35, y: A.y + (B.y - A.y) * 0.35 };
    await tween(a, A, M, 110 * speedMul());
    await tween(a, M, A, 110 * speedMul());
  }
  async function animShot(a, t) {
    renderQueue();
    cb.fx.push({ kind: 'shot', x0: hcx(a.x, a.y), y0: hcy(a.y) - 8, x1: hcx(t.x, t.y), y1: hcy(t.y) - 8, t0: performance.now(), ms: 260 * speedMul() });
    await wait(260);
  }
  function fxText(s, text, color) { if (cb.fx) cb.fx.push({ kind: 'text', x: hcx(s.x, s.y), y: hcy(s.y) - 24, text, color, t0: performance.now(), ms: 1100 }); }
  function fxFlash(s) { if (cb.fx) cb.fx.push({ kind: 'flash', uid: s.uid, t0: performance.now(), ms: 280 }); }
  function fxBurst(x, y, icon, area) { if (cb.fx) cb.fx.push({ kind: 'burst', x: hcx(x, y), y: hcy(y), icon, area, t0: performance.now(), ms: 700 }); }

  /* ---------- Dibujo (pixel art) ---------- */
  function hexDraw(ctx, x, y, col, outline) {
    ctx.drawImage(hexShape(col, outline), hx0(x, y) * S, hy0(y) * S, HXW * S, HXH * S);
  }
  /* Flecha pixel art (en píxeles de arte) desde la casilla de ataque hasta el objetivo */
  const arrowCache = new Map();
  function arrowShape(x0, y0, x1, y1, dashed) {
    const key = [x0, y0, x1, y1, dashed ? 1 : 0].join(',');
    let sh = arrowCache.get(key);
    if (sh) return sh;
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const HEAD = 12, HWD = 8, SW = 2.3;
    const inside = (px, py) => {
      const rx = px + 0.5 - x0, ry = py + 0.5 - y0;
      const al = rx * ux + ry * uy, pe = Math.abs(rx * uy - ry * ux);
      if (al < 0 || al > L) return false;
      if (al > L - HEAD) return pe <= HWD * (L - al) / HEAD + 0.5;
      return pe <= SW && (!dashed || (L - HEAD - al) % 12 < 7);
    };
    const x_0 = Math.floor(Math.min(x0, x1)) - 12, x_1 = Math.ceil(Math.max(x0, x1)) + 12;
    const y_0 = Math.floor(Math.min(y0, y1)) - 12, y_1 = Math.ceil(Math.max(y0, y1)) + 12;
    const fill = new Set();
    for (let py = y_0; py <= y_1; py++) for (let px = x_0; px <= x_1; px++) if (inside(px, py)) fill.add(px + ',' + py);
    const pts = [...fill].map(p => p.split(',').map(Number)), out = [], hl = [];
    for (let py = y_0; py <= y_1; py++) for (let px = x_0; px <= x_1; px++) {
      if (fill.has(px + ',' + py)) { if (!fill.has(px + ',' + (py - 1))) hl.push([px, py]); continue; }
      if (U.DIRS8.some(([ox, oy]) => fill.has((px + ox) + ',' + (py + oy)))) out.push([px, py]);
    }
    sh = { fill: pts, out, hl };
    if (arrowCache.size > 300) arrowCache.clear();
    arrowCache.set(key, sh);
    return sh;
  }
  function drawArrow(ctx, fx, fy, tx, ty, ranged, now) {
    const x0c = hcx(fx, fy), y0c = hcy(fy), x1c = hcx(tx, ty), y1c = hcy(ty);
    const L = Math.hypot(x1c - x0c, y1c - y0c) || 1, ux = (x1c - x0c) / L, uy = (y1c - y0c) / L;
    const bob = (Math.floor(now / 280) % 2) * 2;   // vaivén hacia el objetivo
    const a = ranged ? 16 : 3, b = (ranged ? 12 : 6) - bob;
    const sh = arrowShape(Math.round(x0c + ux * (a + bob)), Math.round(y0c + uy * (a + bob)), Math.round(x1c - ux * b), Math.round(y1c - uy * b), ranged);
    ctx.fillStyle = '#1b1426';
    for (const [px, py] of sh.out) ctx.fillRect(px * S, py * S, S, S);
    ctx.fillStyle = '#e8402e';
    for (const [px, py] of sh.fill) ctx.fillRect(px * S, py * S, S, S);
    ctx.fillStyle = '#ff9a7a';
    for (const [px, py] of sh.hl) ctx.fillRect(px * S, py * S, S, S);
  }
  /* Cartel con el daño estimado y las bajas sobre el objetivo */
  function drawDmgLabel(ctx, a, it) {
    const I = attackInfo(a, it), t = it.target;
    const fs = Math.max(2, Math.round(S * 1.5));
    const l1 = `${I.r.min}-${I.r.max}`, l2 = `†${I.k1 === I.k2 ? I.k1 : I.k1 + '-' + I.k2}`;
    const ic = Art.hi(Art.trim(Art.stat('att'))), is = S;
    const iw = ic.width * is;
    const tw = Math.max(Art.textWidth(l1, fs), Art.textWidth(l2, fs));
    const pad = 2 * fs, bw = pad * 3 + iw + tw, bh = pad * 2 + 12 * fs;
    const sprH = Art.hi(Art.creature(t.cid)).height * S, bottom = Math.round(hcy(t.y) + 11) * S;
    const from = it.type === 'attack' ? it.from : null;
    let by = bottom - sprH - bh - 2 * S;
    // si el ataque llega desde arriba, el cartel va debajo para no tapar la flecha
    if ((from && from.y < t.y) || by < S) {
      const below = (hy0(t.y) + HXH + 2) * S;
      by = below + bh + S <= view.cv.height ? below : Math.max(S, by);
    }
    const bx = U.clamp(Math.round(hcx(t.x, t.y) * S - bw / 2), 2 * S, view.cv.width - bw - 2 * S);
    ctx.fillStyle = '#1b1426'; ctx.fillRect(bx - S, by - S, bw + 2 * S, bh + 2 * S);
    ctx.fillStyle = '#ff5a4a'; ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#2a1820'; ctx.fillRect(bx + S, by + S, bw - 2 * S, bh - 2 * S);
    Art.draw(ctx, ic, bx + pad + iw / 2, by + bh / 2, is, { center: true });
    const tx = bx + pad * 2 + iw;
    Art.text(ctx, l1, tx, by + pad, fs, '#fff4c0');
    Art.text(ctx, l2, tx, by + pad + 7 * fs, fs, '#ff9b8a');
  }
  function drawCombat() {
    const ctx = view.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view.bg, 0, 0, view.cv.width, view.cv.height);
    const T2 = view.turn;
    if (T2 && T2.mode === 'normal') for (const e of T2.reach.values()) if (e.d > 0) hexDraw(ctx, e.x, e.y, '#fff8c82e');
    const it = view.intent, pv = preview();
    let targetUid = null, targetCol = null;
    if (it) {
      if (it.type === 'move') { hexDraw(ctx, it.x, it.y, '#8cff8c48'); hexDraw(ctx, it.x, it.y, '#9cff8a', true); }
      if (it.type === 'cast') {
        if (D.SPELLS[it.spell].target === 'cell') {
          hexDraw(ctx, it.target.x, it.target.y, '#aa78ff50');
          for (const [x, y] of nbrs(it.target.x, it.target.y)) if (inb(x, y)) hexDraw(ctx, x, y, '#aa78ff50');
        } else if (it.target.uid) { targetUid = it.target.uid; targetCol = '#c58cff'; }
      }
    }
    if (pv) {
      if (pv.type === 'attack') { hexDraw(ctx, pv.from.x, pv.from.y, '#8cff8c4d'); hexDraw(ctx, pv.from.x, pv.from.y, '#9cff8a', true); }
      hexDraw(ctx, pv.target.x, pv.target.y, '#ff321e5a');
      hexDraw(ctx, pv.target.x, pv.target.y, '#ff5a4a', true);
      targetUid = pv.target.uid; targetCol = '#ff5a4a';
    }
    if (cb.active) hexDraw(ctx, cb.active.x, cb.active.y, '#ffe27a', true);
    const catMode = !!(T2 && T2.mode === 'cat'), hot = it && it.type === 'cat' ? it.p : null;
    if (catMode) for (const p of catTargets()) for (const [px, py] of p.cells) {
      if (p === hot) { hexDraw(ctx, px, py, '#ff321e5a'); hexDraw(ctx, px, py, '#ff5a4a', true); } else hexDraw(ctx, px, py, '#ffe27a', true);
    }
    if (view.qHover != null) { const q = cb.stacks.find(x => x.uid === view.qHover && x.alive); if (q) hexDraw(ctx, q.x, q.y, '#ffffff', true); }
    const now = performance.now();
    const items = [];
    for (const key of cb.obst) { const [ox, oy] = key.split(',').map(Number); items.push({ y: hcy(oy), kind: 'o', key, x: ox, cy: oy }); }
    if (cb.siege) for (const p of cb.siege.pieces) for (const [px, py] of p.cells) items.push({ y: hcy(py) - 0.05, kind: 'w', p, x: px, cy: py });
    for (const s of cb.stacks) if (!s.alive && !at(s.x, s.y)) items.push({ y: hcy(s.y) - 0.1, kind: 'g', s });
    for (const s of alive()) {
      let px = hcx(s.x, s.y), py = hcy(s.y);
      if (s.anim) {
        const t = U.clamp((now - s.anim.t0) / s.anim.ms, 0, 1);
        px = s.anim.x0 + (s.anim.x1 - s.anim.x0) * t; py = s.anim.y0 + (s.anim.y1 - s.anim.y0) * t;
      }
      items.push({ y: py, kind: 's', s, px, py });
    }
    items.sort((a, b) => a.y - b.y);
    const sc = v => Math.round(v) * S;   // de píxeles de arte a pantalla, alineado a la rejilla de arte
    const shadowHi = Art.hi(Art.shadow(14, 4));
    for (const itm of items) {
      if (itm.kind === 'o') {
        const X = sc(hcx(itm.x, itm.cy)), Y = sc(hcy(itm.cy) + 12);
        Art.draw(ctx, shadowHi, X, Y - 4 * S, S, { center: true });
        Art.draw(ctx, Art.hi(obstSprite(itm.key)), X, Y, S);
        continue;
      }
      if (itm.kind === 'w') {
        const p = itm.p;
        const nm = p.hp <= 0 ? 'sg_ruin' : (p.kind === 'gate' ? 'sg_gate' : p.kind === 'tower' ? 'sg_tower' : 'sg_wall') + (p.hp > 1 ? '' : '2');
        let spr = Art.hi(Art.spr(nm));
        if (p === hot) spr = Art.tint(Art.glow(spr, '#ff5a4a'), '#ff2a1a', 0.3);
        else if (catMode && p.hp > 0) spr = Art.glow(spr, '#ffe27a');
        Art.draw(ctx, spr, sc(hcx(itm.x, itm.cy)), sc(hcy(itm.cy) + 14), S);
        continue;
      }
      if (itm.kind === 'g') {
        Art.draw(ctx, Art.hi(Art.spr('grave')), sc(hcx(itm.s.x, itm.s.y)), sc(hcy(itm.s.y) + 9), S, { alpha: 0.6 });
        continue;
      }
      const { s, px, py } = itm;
      const cx = sc(px), bottom = sc(py + 11);
      const col = Game.ownerColor(cb.owners[s.side]);
      Art.draw(ctx, shadowHi, cx, bottom - 3 * S, S, { center: true });
      Art.draw(ctx, Art.hi(Art.ring(14, 4, col)), cx, bottom - 3 * S, S, { center: true });
      const base = Art.hi(Art.breath(Art.creature(s.cid), s.uid, s.d.fly ? 1 : 0.6));
      let spr = base;
      if (s.uid === targetUid) spr = targetCol === '#ff5a4a' ? Art.tint(Art.glow(base, targetCol), '#ff2a1a', 0.42) : Art.glow(base, targetCol);
      else if (s === cb.active) spr = Art.glow(base, '#ffe27a');
      const fl = cb.fx.find(f => f.kind === 'flash' && f.uid === s.uid && now - f.t0 < f.ms);
      const alpha = fl ? (Math.floor((now - fl.t0) / 60) % 2 ? 0.35 : 1) : null;
      Art.draw(ctx, spr, cx, bottom + (spr !== base ? S : 0), S, { flip: s.side === 1, alpha });
      // contador y vida, en el lado inferior derecho del hexágono
      const hx = px - HXW / 2, hy = py - HXH / 2;
      const txt = String(s.n), fs = S;
      const tw = Art.textWidth(txt, fs);
      const bw = tw + 4 * fs, bh = 9 * fs;
      const bx = sc(hx + HXW - 2) - bw, by = sc(hy + 28) - bh;
      ctx.fillStyle = '#1b1426'; ctx.fillRect(bx - S, by - S, bw + 2 * S, bh + 2 * S);
      ctx.fillStyle = Art.darker(col, 0.6); ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = Art.darker(col, 0.85); ctx.fillRect(bx, by, bw, S);
      Art.text(ctx, txt, bx + 2 * fs, by + 2 * fs, fs, '#ffffff');
      const hw = 12 * S, hb = sc(hx + 4);
      ctx.fillStyle = '#1b1426'; ctx.fillRect(hb - S, by + bh - 3 * S, hw + 2 * S, 3 * S);
      ctx.fillStyle = '#4a2a2a'; ctx.fillRect(hb, by + bh - 2 * S, hw, S);
      ctx.fillStyle = '#7dde6a'; ctx.fillRect(hb, by + bh - 2 * S, Math.max(S, Math.round(hw * s.hpTop / s.maxHp / S) * S), S);
      // efectos activos (iconos de hechizo) arriba a la izquierda
      let ex = sc(hx + 3);
      const ey = sc(hy + 6);
      for (const e of s.effects) {
        const ic = Art.trim(Art.spell(e.sp)), bwi = ic.width + 4;
        ctx.fillStyle = '#1b1426'; ctx.fillRect(ex, ey, bwi, ic.height + 4);
        ctx.fillStyle = e.amt > 0 ? '#2c4a3a' : '#4a2c4a'; ctx.fillRect(ex + 1, ey + 1, bwi - 2, ic.height + 2);
        Art.draw(ctx, ic, ex + bwi / 2, ey + (ic.height + 4) / 2, 1, { center: true });
        ex += bwi + 2;
      }
      if (s.defending) Art.draw(ctx, Art.hi(Art.trim(Art.stat('def'))), sc(hx + HXW - 7), sc(hy + 11), Math.max(1, S - 1), { center: true });
    }
    // ruta, flecha de ataque y daño estimado
    const T3 = view.turn;
    if (T3 && T3.mode === 'normal') {
      const dest = pv && pv.type === 'attack' ? pv.from : it && it.type === 'move' ? it : null;
      if (dest && !T3.s.d.fly && (dest.x !== T3.s.x || dest.y !== T3.s.y)) {
        const path = pathFrom(T3.reach, dest.x, dest.y);
        for (let i = 0; i < path.length - 1; i++) {
          const p = path[i], x = sc(hcx(p.x, p.y)), y = sc(hcy(p.y));
          ctx.fillStyle = '#1b1426'; ctx.fillRect(x - 3 * S, y - 3 * S, 6 * S, 6 * S);
          ctx.fillStyle = '#9cff8a'; ctx.fillRect(x - 2 * S, y - 2 * S, 4 * S, 4 * S);
          ctx.fillStyle = '#d8ffc8'; ctx.fillRect(x - 2 * S, y - 2 * S, 4 * S, S);
        }
      }
      if (pv) {
        const a = T3.s, src = pv.type === 'attack' ? pv.from : a;
        drawArrow(ctx, src.x, src.y, pv.target.x, pv.target.y, pv.type === 'shoot', now);
        drawDmgLabel(ctx, a, pv);
      }
    }
    // efectos visuales
    cb.fx = cb.fx.filter(f => now - f.t0 < f.ms);
    for (const f of cb.fx) {
      const t = (now - f.t0) / f.ms;
      if (f.kind === 'text') {
        const x = sc(f.x), y = sc(f.y - t * 14);
        ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
        if (/^[0-9+\-() †.\/]+$/.test(f.text)) {
          const fs = Math.max(2, Math.round(S * 1.5));
          Art.text(ctx, f.text, Math.round(x - Art.textWidth(f.text, fs) / 2), y, fs, f.color, '#1b1426');
        } else {
          ctx.font = `${12 * S}px "Tiny5", "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
          ctx.lineWidth = 2 * S; ctx.strokeStyle = '#1b1426'; ctx.strokeText(f.text, x, y);
          ctx.fillStyle = f.color; ctx.fillText(f.text, x, y);
          ctx.textBaseline = 'alphabetic';
        }
        ctx.globalAlpha = 1;
      } else if (f.kind === 'shot') {
        for (let i = 0; i < 4; i++) {
          const tt = Math.max(0, t - i * 0.045);
          const x = sc(f.x0 + (f.x1 - f.x0) * tt), y = sc(f.y0 + (f.y1 - f.y0) * tt - Math.sin(tt * Math.PI) * 16);
          ctx.fillStyle = i === 0 ? '#fff4c0' : i === 1 ? '#e8b850' : i === 2 ? '#b07a30' : '#6a4a20';
          ctx.fillRect(x - S, y - S, 2 * S, 2 * S);
        }
      } else if (f.kind === 'rock') {
        // piedra de la catapulta: parábola alta
        const x = sc(f.x0 + (f.x1 - f.x0) * t), y = sc(f.y0 + (f.y1 - f.y0) * t - Math.sin(t * Math.PI) * 46);
        ctx.fillStyle = '#1b1426'; ctx.fillRect(x - 3 * S, y - 3 * S, 6 * S, 6 * S);
        ctx.fillStyle = '#8b93a1'; ctx.fillRect(x - 2 * S, y - 2 * S, 4 * S, 4 * S);
        ctx.fillStyle = '#c6ccd6'; ctx.fillRect(x - 2 * S, y - 2 * S, 2 * S, S);
      } else if (f.kind === 'dust') {
        ctx.globalAlpha = 1 - t;
        const n = f.big ? 22 : 12, rad = (f.big ? 26 : 16) * (0.3 + t);
        for (let i = 0; i < n; i++) {
          const a = i / n * Math.PI * 2 + i * 0.7, rr = rad * (0.5 + 0.5 * ((i * 5) % 7) / 7);
          ctx.fillStyle = i % 3 ? '#9a8f80' : '#d6cfc2';
          ctx.fillRect(sc(f.x + Math.cos(a) * rr), sc(f.y + Math.sin(a) * rr * 0.6 - t * 8), 2 * S, 2 * S);
        }
        ctx.globalAlpha = 1;
      } else if (f.kind === 'burst') {
        const cx = f.x * S, cy = f.y * S;
        const rad = (f.area ? 1.5 : 0.6) * HXW * S * (0.3 + t * 0.9);
        ctx.globalAlpha = 1 - t;
        for (let i = 0; i < 18; i++) {
          const a = i / 18 * Math.PI * 2 + i * 0.3;
          const rr = rad * (0.6 + 0.4 * ((i * 7) % 5) / 5);
          ctx.fillStyle = i % 3 ? '#fff0b0' : '#c58cff';
          ctx.fillRect(sc((cx + Math.cos(a) * rr) / S), sc((cy + Math.sin(a) * rr) / S), 2 * S, 2 * S);
        }
        Art.draw(ctx, Art.hi(Art.spell(f.icon)), cx, sc(f.y - t * 10), S, { center: true });
        ctx.globalAlpha = 1;
      }
    }
  }

  return {
    run,
    prepareLive,
    live,
    get state() { return cb; },
  };
})();
