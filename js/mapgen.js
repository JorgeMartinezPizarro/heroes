'use strict';
/* Generador procedural de mapas */
const MapGen = {
  /* Opciones del generador: cada una es un índice 0..2 (poco, normal, mucho) */
  OPTS: {
    water: { name: 'Agua', labels: ['Sin lagos', 'Lagos', 'Mucha agua'] },
    obst: { name: 'Bosques y montañas', labels: ['Pocos', 'Normal', 'Muchos'] },
    treasure: { name: 'Tesoros', labels: ['Escasos', 'Normal', 'Abundantes'] },
    monsters: { name: 'Monstruos', labels: ['Pocos y débiles', 'Normal', 'Muchos y fuertes'] },
    neutral: { name: 'Castillos neutrales', labels: ['Ninguno', 'Normal', 'Muchos'] },
  },
  defaults() { return { water: 1, obst: 1, treasure: 1, monsters: 1, neutral: 1 }; },
  /* Valor de los monstruos de cada nivel de peligro y niveles de criatura que pueden salir */
  LV: { 1: [600, 1200], 2: [1800, 3200], 3: [4500, 7500], 4: [10000, 16000], 5: [20000, 30000], 6: [36000, 52000] },
  TIERS: { 1: [1, 1, 2], 2: [1, 2, 2, 3], 3: [2, 3, 3, 4], 4: [3, 4, 4, 5], 5: [4, 5, 5, 6], 6: [5, 6, 6] },
  generate(setup) {
    // un mapa diseñado (maps.js) en lugar del generador
    const def = setup.map && typeof Scen !== 'undefined' ? Scen.def(setup.map) : null;
    if (def) return this.design(setup, def);
    const seed = (setup.seed >>> 0) || ((Math.random() * 1e9) | 0);
    const r = U.seeded(seed);
    const W = setup.size, H = setup.size, N = W * H;
    const gen = Object.assign(this.defaults(), setup.gen || {});
    const TM = [0.6, 1, 1.5][gen.treasure], MM = [0.6, 1, 1.4][gen.monsters], MS = [0.8, 1, 1.25][gen.monsters];
    const g = {
      version: 3, seed, w: W, h: H, gen,
      terrain: new Array(N).fill(0), obst: new Array(N).fill(0), road: new Array(N).fill(0),
      objects: [], heroes: [], players: [], day: 1, cur: 0, nextId: 1,
      settings: { difficulty: setup.difficulty }, over: false,
    };
    const I = (x, y) => y * W + x;
    const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const np = setup.players.length;

    /* 1. Posiciones de castillos */
    const cs = [];
    const cx = (W - 1) / 2, cy = (H - 1) / 2, rad = W * 0.36;
    const a0 = r() * Math.PI * 2;
    for (let i = 0; i < np; i++) {
      const ang = a0 + i * Math.PI * 2 / np + (r() - 0.5) * 0.25;
      cs.push({
        x: Math.round(U.clamp(cx + Math.cos(ang) * rad, 4, W - 5)),
        y: Math.round(U.clamp(cy + Math.sin(ang) * rad, 4, H - 5)),
        fac: setup.players[i].fac, owner: i,
      });
    }
    const baseNeutral = W <= 36 ? 1 : W <= 48 ? 2 : W <= 64 ? 3 : W <= 96 ? 5 : 8;
    const nNeutral = Math.round(baseNeutral * [0, 1, 1.6][gen.neutral]);
    const spread = W <= 64 ? 0.29 : 0.4;
    const gap = Math.max(11, W * 0.5 / Math.sqrt(np + nNeutral));
    for (let t = 0; t < 1500 && cs.length < np + nNeutral; t++) {
      const ang = r() * Math.PI * 2, rr = W * (0.05 + r() * (spread - 0.05));
      const x = Math.round(U.clamp(cx + Math.cos(ang) * rr, 5, W - 6));
      const y = Math.round(U.clamp(cy + Math.sin(ang) * rr, 5, H - 6));
      if (cs.every(c => U.dist(c.x, c.y, x, y) >= gap)) cs.push({ x, y, fac: U.ri(0, 5, r), owner: -1 });
    }
    const castleDist = (x, y) => Math.min(...cs.map(c => U.cheb(c.x, c.y, x, y)));
    const playerDist = (x, y) => Math.min(...cs.filter(c => c.owner >= 0).map(c => U.dist(c.x, c.y, x, y)));

    /* 2. Terreno: Voronoi deformado con ruido */
    const seeds = cs.map(c => ({ x: c.x, y: c.y, t: D.FACTIONS[c.fac].terrain, w: 0.8 }));
    const nExtra = Math.round(N / 150);
    for (let i = 0; i < nExtra; i++) seeds.push({ x: r() * W, y: r() * H, t: U.weighted([3, 3, 2, 1.5, 3, 1.5], r), w: 1 });
    const nx = U.noise(W, H, 7, r), ny = U.noise(W, H, 7, r);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = I(x, y);
      const wx = x + (nx[i] - 0.5) * 10, wy = y + (ny[i] - 0.5) * 10;
      let best = 1e9, bt = 0;
      for (const s of seeds) {
        const d = Math.hypot(s.x - wx, s.y - wy) * s.w;
        if (d < best) { best = d; bt = s.t; }
      }
      g.terrain[i] = bt;
    }
    for (const c of cs) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = c.x + dx, y = c.y + dy;
      if (inb(x, y) && dx * dx + dy * dy <= 16) g.terrain[I(x, y)] = D.FACTIONS[c.fac].terrain;
    }

    /* 3. Lagos */
    const wn = U.noise(W, H, 8, r);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (gen.water && wn[I(x, y)] > [1, 0.69, 0.6][gen.water] && castleDist(x, y) > 7) g.terrain[I(x, y)] = D.WATER;
    }

    /* 4. Obstáculos: bosques y montañas */
    const on = U.noise(W, H, 3.5, r), on2 = U.noise(W, H, 6, r), rn = U.noise(W, H, 5, r);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = I(x, y);
      if (g.terrain[i] === D.WATER) continue;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { g.obst[i] = 2; continue; }
      if (castleDist(x, y) <= 3) continue;
      const v = on[i] * 0.7 + on2[i] * 0.3 + (r() - 0.5) * 0.14;
      if (v > [0.62, 0.56, 0.5][gen.obst]) g.obst[i] = rn[i] > 0.6 ? 2 : 1;
    }

    /* 5. Caminos entre castillos */
    const roadPath = (a, b) => {
      const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
      const hp = new Heap(); const s = I(a.x, a.y), t = I(b.x, b.y);
      dist[s] = 0; hp.push(s, 0);
      while (hp.size) {
        const [u, du] = hp.pop();
        if (u === t) break;
        if (du > dist[u]) continue;
        const ux = u % W, uy = (u / W) | 0;
        for (const [dx, dy] of U.DIRS8) {
          const vx = ux + dx, vy = uy + dy;
          if (vx < 1 || vy < 1 || vx > W - 2 || vy > H - 2) continue;
          const v = I(vx, vy);
          let c = g.road[v] ? 0.4 : 1 + (D.TERRAIN[g.terrain[v]].cost - 100) / 100;
          if (g.terrain[v] === D.WATER) c = 25; else if (g.obst[v]) c += 5;
          c *= (dx && dy) ? 1.45 : 1;
          c += r() * 0.3;
          if (du + c < dist[v]) { dist[v] = du + c; prev[v] = u; hp.push(v, du + c); }
        }
      }
      let u = t;
      while (u >= 0) {
        g.road[u] = 1; g.obst[u] = 0;
        if (g.terrain[u] === D.WATER) g.terrain[u] = 1;
        u = prev[u];
      }
    };
    // Árbol de expansión mínima + conexiones extra
    const inTree = [0], edges = [];
    while (inTree.length < cs.length) {
      let best = null;
      for (const a of inTree) for (let b = 0; b < cs.length; b++) {
        if (inTree.includes(b)) continue;
        const d = U.dist(cs[a].x, cs[a].y, cs[b].x, cs[b].y);
        if (!best || d < best.d) best = { a, b, d };
      }
      inTree.push(best.b); edges.push([best.a, best.b]);
    }
    if (cs.length >= 4) {
      const extra = U.ri(1, 2, r) + Math.floor(cs.length / 5);
      for (let k = 0; k < extra; k++) {
        const a = U.ri(0, cs.length - 1, r), b = U.ri(0, cs.length - 1, r);
        if (a !== b && !edges.some(e => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a))) edges.push([a, b]);
      }
    }
    for (const [a, b] of edges) roadPath(cs[a], cs[b]);

    for (const c of cs) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = c.x + dx, y = c.y + dy;
      if (inb(x, y)) { g.obst[I(x, y)] = 0; if (g.terrain[I(x, y)] === D.WATER) g.terrain[I(x, y)] = D.FACTIONS[c.fac].terrain; }
    }

    /* 6. Conectividad: se rellenan las bolsas inaccesibles */
    const pass = i => g.terrain[i] !== D.WATER && !g.obst[i];
    const seen = new Uint8Array(N);
    const q = [I(cs[0].x, cs[0].y)]; seen[q[0]] = 1;
    while (q.length) {
      const u = q.pop(); const ux = u % W, uy = (u / W) | 0;
      for (const [dx, dy] of U.DIRS8) {
        const vx = ux + dx, vy = uy + dy; if (!inb(vx, vy)) continue;
        const v = I(vx, vy);
        if (!seen[v] && pass(v)) { seen[v] = 1; q.push(v); }
      }
    }
    for (let i = 0; i < N; i++) if (pass(i) && !seen[i]) g.obst[i] = 1;

    /* 7. Objetos */
    const occ = new Uint8Array(N);
    const add = o => { o.id = g.nextId++; g.objects.push(o); occ[I(o.x, o.y)] = 1; return o; };
    const names = U.shuffle(D.CASTLE_NAMES.slice(), r);
    const guildSpells = () => {
      const by = l => Object.keys(D.SPELLS).filter(s => D.SPELLS[s].lvl === l);
      return { 1: U.shuffle(by(1), r).slice(0, 3), 2: U.shuffle(by(2), r).slice(0, 2), 3: U.shuffle(by(3), r).slice(0, 2) };
    };
    cs.forEach((c, k) => {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (inb(c.x + dx, c.y + dy)) occ[I(c.x + dx, c.y + dy)] = 2;
      g.road[I(c.x, c.y)] = 1;
      const o = add({
        type: 'castle', x: c.x, y: c.y, fac: c.fac, owner: c.owner, name: names[k % names.length],
        built: { hall1: 1, tavern: 1, dw1: 1, dw2: 1 }, avail: new Array(D.TIERS).fill(0),
        garrison: new Array(7).fill(null), guild: guildSpells(), builtToday: false, visited: {},
      });
      if (c.owner < 0) {
        o.built.fort = 1; o.built.dw3 = 1;
        const cr = D.FACTIONS[c.fac].creatures;
        o.garrison[0] = { cid: cr[0], n: U.ri(16, 28, r) };
        o.garrison[1] = { cid: cr[1], n: U.ri(8, 14, r) };
        o.garrison[2] = { cid: cr[2], n: U.ri(4, 7, r) };
        if (W >= 48) o.garrison[3] = { cid: cr[0], n: U.ri(10, 20, r) };
      }
    });

    const freeAt = (x, y) => {
      if (x < 1 || y < 1 || x > W - 2 || y > H - 2) return false;
      const i = I(x, y);
      if (!pass(i) || occ[i] || g.road[i]) return false;
      for (const [dx, dy] of U.DIRS8) { const j = I(x + dx, y + dy); if (pass(j) && !occ[j]) return true; }
      return false;
    };
    const spot = (x0, y0, rmin, rmax, extra) => {
      for (let t = 0; t < 100; t++) {
        const ang = r() * Math.PI * 2, d = rmin + r() * (rmax - rmin);
        const x = Math.round(x0 + Math.cos(ang) * d), y = Math.round(y0 + Math.sin(ang) * d);
        if (freeAt(x, y) && (!extra || extra(x, y))) return { x, y };
      }
      return null;
    };
    const anySpot = extra => {
      for (let t = 0; t < 500; t++) {
        const x = U.ri(1, W - 2, r), y = U.ri(1, H - 2, r);
        if (freeAt(x, y) && (!extra || extra(x, y))) return { x, y };
      }
      return null;
    };
    const LV = this.LV, TIERS = this.TIERS;
    const monster = (x, y, level) => {
      level = U.clamp(level, 1, 6);
      const tier = U.pick(TIERS[level], r);
      const cid = U.pick(D.CR_BY_TIER[tier], r);
      const [a, b] = LV[level];
      const n = Math.max(1, Math.round((a + r() * (b - a)) * MS / D.unitValue(cid)));
      return add({ type: 'monster', x, y, cid, n });
    };
    // en mapas grandes las zonas de dificultad se estiran y el centro guarda lo más fuerte
    const LK = Math.max(1, W / 56);
    const levelAt = (x, y) => {
      const d = playerDist(x, y) / LK;
      return d < 9 ? 1 : d < 14 ? 2 : d < 20 ? 3 : W >= 72 && d >= 27 ? 5 : 4;
    };
    const guard = (o, level) => {
      for (const [dx, dy] of U.shuffle(U.DIRS8.slice(), r)) {
        const x = o.x + dx, y = o.y + dy;
        if (freeAt(x, y) && castleDist(x, y) >= 4) return monster(x, y, level);
      }
      return null;
    };
    const resAmt = res => res === 'gold' ? U.ri(5, 10, r) * 100 : D.isRare(res) ? U.ri(2, 4, r) : U.ri(4, 8, r);
    const A = N / 2304;
    const far = (x, y) => castleDist(x, y) >= 4;
    const place = (count, mk, extra) => { for (let i = 0; i < count; i++) { const s = anySpot(extra || far); if (s) mk(s.x, s.y); } };
    const T = n => Math.round(n * A * TM);

    // Alrededor de cada castillo de jugador
    for (const c of cs.filter(c => c.owner >= 0)) {
      for (const kind of ['wood', 'ore']) {
        const s = spot(c.x, c.y, 4, 7) || spot(c.x, c.y, 3, 10);
        if (s) add({ type: 'mine', kind, owner: -1, x: s.x, y: s.y });
      }
      // la mina del recurso raro de su facción, algo más lejos y vigilada
      const rs = spot(c.x, c.y, 7, 11, far) || spot(c.x, c.y, 5, 13, far);
      if (rs) guard(add({ type: 'mine', kind: D.FACTIONS[c.fac].rare, owner: -1, x: rs.x, y: rs.y }), 1);
      for (let k = 0; k < 4; k++) {
        const s = spot(c.x, c.y, 3, 8);
        if (s) { const res = r() < 0.2 ? 'gold' : D.pickRes(r); add({ type: 'res', res, amt: resAmt(res), x: s.x, y: s.y }); }
      }
      const s = spot(c.x, c.y, 6, 10, (x, y) => castleDist(x, y) >= 5);
      if (s) guard(add({ type: 'chest', x: s.x, y: s.y }), 1);
    }
    // Repartidos por el mapa
    place(np, (x, y) => guard(add({ type: 'mine', kind: 'gold', owner: -1, x, y }), Math.max(2, levelAt(x, y))), (x, y) => playerDist(x, y) >= 9 && far(x, y));
    // minas de los cuatro recursos raros repartidas (todas aparecen al menos una vez)
    const rareKinds = U.shuffle(D.RARE.slice(), r);
    let rk = 0;
    place(Math.max(4, np + 2), (x, y) => guard(add({ type: 'mine', kind: rareKinds[rk++ % 4], owner: -1, x, y }), Math.max(2, levelAt(x, y))), (x, y) => playerDist(x, y) >= 8 && far(x, y));
    place(Math.round(2 * A), (x, y) => guard(add({ type: 'mine', kind: U.pick(['wood', 'ore'], r), owner: -1, x, y }), levelAt(x, y)));
    place(T(28), (x, y) => { const res = r() < 0.4 ? 'gold' : D.pickRes(r); add({ type: 'res', res, amt: resAmt(res), x, y }); });
    place(T(6), (x, y) => add({ type: 'urn', x, y }));
    place(T(8), (x, y) => { const o = add({ type: 'chest', x, y }); if (r() < 0.5) guard(o, levelAt(x, y)); });
    place(T(5), (x, y) => add({ type: 'campfire', x, y }));
    place(T(3), (x, y) => { const o = add({ type: 'wagon', x, y }); if (r() < 0.3) guard(o, levelAt(x, y)); });
    place(T(3), (x, y) => add({ type: 'remains', x, y }));
    place(T(5), (x, y) => { const o = add({ type: 'art', art: U.pick(D.ART_BY_TIER[1], r), x, y }); if (r() < 0.5) guard(o, Math.max(1, levelAt(x, y))); });
    place(T(4), (x, y) => guard(add({ type: 'art', art: U.pick(D.ART_BY_TIER[2], r), x, y }), Math.max(2, levelAt(x, y)) + (r() < 0.3 ? 1 : 0)));
    place(Math.max(1, T(2)), (x, y) => guard(add({ type: 'art', art: U.pick(D.ART_BY_TIER[3], r), x, y }), U.ri(4, 5, r)), (x, y) => playerDist(x, y) >= 10 && far(x, y));
    // Criptas: sus guardianes son muertos vivientes y el botín crece con el peligro
    place(Math.max(1, T(2)), (x, y) => {
      const lvl = U.clamp(levelAt(x, y) + (r() < 0.4 ? 1 : 0), 2, 5);
      const und = D.FACTIONS.find(f => f.id === 'necro') || D.FACTIONS[3];
      const pool = und.creatures.filter(cid => D.CR[cid].tier <= Math.min(5, lvl + 1));
      const [a, b] = LV[lvl], total = (a + r() * (b - a)) * 1.4 * MS;
      const army = new Array(7).fill(null), k = Math.min(4, pool.length);
      for (let j = 0; j < k; j++) {
        const cid = pool[pool.length - 1 - j];
        army[j] = { cid, n: Math.max(1, Math.round(total / k / D.unitValue(cid))) };
      }
      add({ type: 'bank', kind: 'crypt', x, y, army, gold: lvl * 600 + U.ri(2, 6, r) * 100, art: r() < 0.35 + lvl * 0.1 ? U.pick(D.ART_BY_TIER[lvl >= 4 ? 2 : 1], r) : null, looted: false });
    }, (x, y) => playerDist(x, y) >= 8 && far(x, y));
    for (const st of ['att', 'def', 'int', 'pow']) {
      place(Math.max(1, Math.round(A)), (x, y) => { const o = add({ type: 'site', kind: 'altar_' + st, x, y, visited: {} }); if (r() < 0.5) guard(o, Math.max(2, levelAt(x, y))); });
    }
    place(Math.round(2 * A), (x, y) => add({ type: 'site', kind: 'fountain', x, y, visited: {} }));
    place(Math.round(3 * A), (x, y) => {
      const lvl = 1 + U.weighted([5, 3, 2], r);
      const spells = Object.keys(D.SPELLS).filter(s => D.SPELLS[s].lvl === lvl);
      const o = add({ type: 'site', kind: 'shrine', spell: U.pick(spells, r), x, y, visited: {} });
      if (lvl > 1 || r() < 0.4) guard(o, lvl + 1);
    });
    place(Math.round(2 * A), (x, y) => add({ type: 'site', kind: 'stable', x, y, visited: {} }));
    place(Math.max(1, Math.round(1.5 * A)), (x, y) => add({ type: 'site', kind: 'windmill', x, y, visited: {}, week: -1 }));
    place(Math.max(1, Math.round(A)), (x, y) => guard(add({ type: 'site', kind: 'tree', x, y, visited: {} }), Math.max(3, levelAt(x, y))), (x, y) => playerDist(x, y) >= 10 && far(x, y));
    place(Math.round(2 * A), (x, y) => add({ type: 'site', kind: 'tower', x, y, visited: {} }));
    place(Math.max(1, Math.round(2 * A)), (x, y) => guard(add({ type: 'site', kind: 'academy', x, y, visited: {} }), Math.max(2, levelAt(x, y))));
    place(Math.round(3 * A), (x, y) => {
      const tier = 1 + U.weighted([4, 3, 2, 1], r);
      const cid = U.pick(D.CR_BY_TIER[tier], r);
      const o = add({ type: 'dwelling', cid, avail: { 1: 12, 2: 7, 3: 4, 4: 3 }[tier], x, y });
      guard(o, tier);
    });
    // Monstruos errantes sobre los caminos
    const roadTiles = [];
    for (let i = 0; i < N; i++) {
      const x = i % W, y = (i / W) | 0;
      if (g.road[i] && !occ[i] && castleDist(x, y) >= 6) roadTiles.push(i);
    }
    U.shuffle(roadTiles, r);
    const placedRoad = [];
    const nRoad = Math.round(7 * A * MM);
    for (const i of roadTiles) {
      if (placedRoad.length >= nRoad) break;
      const x = i % W, y = (i / W) | 0;
      if (placedRoad.some(p => U.cheb(p.x, p.y, x, y) < 6)) continue;
      placedRoad.push(monster(x, y, levelAt(x, y) + (r() < 0.3 ? 1 : 0)));
    }
    place(Math.round(9 * A * MM), (x, y) => monster(x, y, levelAt(x, y)), (x, y) => castleDist(x, y) >= 5);

    g.castlePos = cs;
    return g;
  },

  /* ---------- Mapas diseñados (maps.js) ----------
     Cada casilla de la cuadrícula es un carácter de la leyenda (MAP_KEY y la propia del mapa): terreno, obstáculo,
     camino u objeto. El trazado es siempre el mismo; la semilla solo decide los detalles (qué monstruo, qué
     artefacto, cuántos recursos). Los objetos y obstáculos toman el terreno de la casilla de terreno más cercana. */
  design(setup, def) {
    const seed = (setup.seed >>> 0) || ((Math.random() * 1e9) | 0);
    const r = U.seeded(seed);
    const rows = def.rows, H = rows.length, W = rows[0].length, N = W * H;
    const key = Object.assign({}, MAP_KEY, def.key || {});
    const g = {
      version: 3, seed, w: W, h: H, gen: null,
      terrain: new Array(N).fill(-1), obst: new Array(N).fill(0), road: new Array(N).fill(0),
      objects: [], heroes: [], players: [], day: 1, cur: 0, nextId: 1,
      settings: { difficulty: setup.difficulty }, over: false,
      scen: { id: def.id, done: [], news: [{ day: 1, title: def.name, text: def.intro, intro: true }], barriers: {}, spots: {}, tags: {} },
    };
    const I = (x, y) => y * W + x;
    const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const np = setup.players.length;
    const order = Scen.order(def, np);
    // 1. casillas: terreno, obstáculos, caminos, barreras, puntos de aparición y objetos
    const marks = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const ch = rows[y][x], i = I(x, y);
      if (ch >= '1' && ch <= '4') { marks.push({ x, y, k: { type: 'start', n: +ch } }); continue; }
      const k = key[ch];
      if (!k) throw new Error(`Mapa ${def.id}: el carácter «${ch}» (${x},${y}) no está en la leyenda`);
      if (k.t !== undefined) g.terrain[i] = k.t;
      if (k.obst) g.obst[i] = k.obst;
      if (k.road) g.road[i] = 1;
      if (k.barrier) (g.scen.barriers[k.barrier] = g.scen.barriers[k.barrier] || []).push([i, k.to]);
      if (k.spot) (g.scen.spots[k.spot] = g.scen.spots[k.spot] || []).push(i);
      if (k.type) marks.push({ x, y, k });
    }
    // lo que no dice su terreno toma el de la casilla de tierra más cercana (el agua no se contagia)
    const q = [];
    for (let i = 0; i < N; i++) if (g.terrain[i] >= 0 && g.terrain[i] !== D.WATER) q.push(i);
    for (let h = 0; h < q.length; h++) {
      const u = q[h], ux = u % W, uy = (u / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const vx = ux + dx, vy = uy + dy;
        if (!inb(vx, vy) || g.terrain[I(vx, vy)] >= 0) continue;
        g.terrain[I(vx, vy)] = g.terrain[u]; q.push(I(vx, vy));
      }
    }
    for (let i = 0; i < N; i++) if (g.terrain[i] < 0) g.terrain[i] = 0;

    // 2. castillos: las salidas de los jugadores y los neutrales
    const LV = this.LV, TIERS = this.TIERS;
    const occ = new Uint8Array(N);
    const add = o => { o.id = g.nextId++; g.objects.push(o); occ[I(o.x, o.y)] = 1; return o; };
    const guildSpells = () => {
      const by = l => Object.keys(D.SPELLS).filter(s => D.SPELLS[s].lvl === l);
      return { 1: U.shuffle(by(1), r).slice(0, 3), 2: U.shuffle(by(2), r).slice(0, 2), 3: U.shuffle(by(3), r).slice(0, 2) };
    };
    const facOf = id => (id !== undefined && D.FAC_IDX[id] !== undefined ? D.FAC_IDX[id] : U.ri(0, D.FACTIONS.length - 1, r));
    // guarnición neutral: cuatro tropas de su facción con el valor del nivel de peligro
    const garrisonOf = (fac, lvl) => {
      const cr = D.FACTIONS[fac].creatures, tiers = lvl <= 2 ? [1, 2, 3] : lvl === 3 ? [1, 2, 3, 4] : lvl === 4 ? [2, 3, 4, 5] : [3, 4, 5, 6];
      const [a, b] = LV[U.clamp(lvl, 1, 6)], each = (a + r() * (b - a)) * 1.3 / tiers.length;
      const gar = new Array(7).fill(null);
      tiers.forEach((t, j) => { gar[j] = { cid: cr[t - 1], n: Math.max(1, Math.round(each / D.unitValue(cr[t - 1]))) }; });
      return gar;
    };
    const cs = [];
    for (const m of marks) {
      const k = m.k;
      if (k.type !== 'start' && k.type !== 'castle') continue;
      const st = k.type === 'start' ? (def.starts[k.n - 1] || {}) : k;
      const pi = k.type === 'start' ? order.indexOf(k.n) : -1;
      const fac = pi >= 0 ? setup.players[pi].fac : facOf(st.fac);
      const o = add({
        type: 'castle', x: m.x, y: m.y, fac, owner: pi, name: st.name || D.CASTLE_NAMES[cs.length % D.CASTLE_NAMES.length],
        built: { hall1: 1, tavern: 1, dw1: 1, dw2: 1 }, avail: new Array(D.TIERS).fill(0),
        garrison: new Array(7).fill(null), guild: guildSpells(), builtToday: false, visited: {},
      });
      if (pi < 0) {
        o.built.fort = 1; o.built.dw3 = 1;
        for (const b of k.built || []) o.built[b] = 1;
        o.garrison = garrisonOf(fac, k.garrison || 3);
      }
      if (k.tag) g.scen.tags[k.tag] = o.id;
      cs.push({ x: m.x, y: m.y, fac, owner: pi, start: k.type === 'start' });
      // las salidas toman el terreno de su facción alrededor del castillo
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const x = m.x + dx, y = m.y + dy;
        if (!inb(x, y)) continue;
        const i = I(x, y);
        if (k.type === 'start' && dx * dx + dy * dy <= 6 && g.terrain[i] !== D.WATER && !g.obst[i]) g.terrain[i] = D.FACTIONS[fac].terrain;
        if (Math.abs(dx) <= 1 && dy >= -1 && dy <= 1) { g.obst[i] = 0; occ[i] = Math.max(occ[i], 2); }
      }
      g.road[I(m.x, m.y)] = 1;
    }
    const players = cs.filter(c => c.owner >= 0);
    const near = (list, x, y) => list.reduce((b, c) => (!b || U.dist(c.x, c.y, x, y) < U.dist(b.x, b.y, x, y) ? c : b), null);

    // 3. objetos
    const pass = i => g.terrain[i] !== D.WATER && !g.obst[i];
    const freeAt = (x, y) => x > 0 && y > 0 && x < W - 1 && y < H - 1 && pass(I(x, y)) && !occ[I(x, y)];
    const LK = Math.max(1, W / 56);
    const levelAt = (x, y) => {
      const c = near(players, x, y), d = (c ? U.dist(c.x, c.y, x, y) : 30) / LK;
      return d < 9 ? 1 : d < 14 ? 2 : d < 20 ? 3 : W >= 72 && d >= 27 ? 5 : 4;
    };
    const monster = (x, y, level) => {
      level = U.clamp(level, 1, 6);
      const cid = U.pick(D.CR_BY_TIER[U.pick(TIERS[level], r)], r);
      const [a, b] = LV[level];
      return add({ type: 'monster', x, y, cid, n: Math.max(1, Math.round((a + r() * (b - a)) / D.unitValue(cid))) });
    };
    const nOf = n => (Array.isArray(n) ? U.ri(n[0], n[1], r) : n);
    const named = (x, y, k) => {
      const o = add({ type: 'monster', x, y, cid: k.cid, n: nOf(k.n) });
      if (k.name) o.name = k.name;
      if (k.loot) o.loot = { gold: k.loot.gold || 0, art: k.loot.art ? U.pick(D.ART_BY_TIER[k.loot.art], r) : null };
      return o;
    };
    // guardián en una casilla vecina libre (mejor fuera del camino)
    const guard = (o, spec) => {
      if (!spec) return null;
      if (spec === 'half') { if (r() < 0.5) return null; spec = 'auto'; }
      const lvl = typeof spec === 'number' ? spec : spec === 'auto2' ? Math.max(2, levelAt(o.x, o.y)) : spec === 'auto3' ? Math.max(3, levelAt(o.x, o.y)) : levelAt(o.x, o.y);
      const cand = U.shuffle(U.DIRS8.slice(), r).map(([dx, dy]) => [o.x + dx, o.y + dy]).filter(([x, y]) => freeAt(x, y));
      cand.sort((a, b) => g.road[I(a[0], a[1])] - g.road[I(b[0], b[1])]);
      if (!cand.length) return null;
      const [x, y] = cand[0];
      return typeof spec === 'object' ? named(x, y, spec) : monster(x, y, lvl);
    };
    const resAmt = res => res === 'gold' ? U.ri(5, 10, r) * 100 : D.isRare(res) ? U.ri(2, 4, r) : U.ri(4, 8, r);
    const pend = [];
    for (const m of marks) {
      const k = m.k, { x, y } = m;
      let o = null;
      switch (k.type) {
        case 'start': case 'castle': continue;
        case 'mine': {
          const kind = k.kind === 'own' ? D.FACTIONS[near(cs, x, y).fac].rare : k.kind === 'rare' ? U.pick(D.RARE, r) : k.kind;
          o = add({ type: 'mine', kind, owner: -1, x, y });
          break;
        }
        case 'res': { const res = k.res || (r() < 0.35 ? 'gold' : D.pickRes(r)); o = add({ type: 'res', res, amt: k.amt || resAmt(res), x, y }); break; }
        case 'art': o = add({ type: 'art', art: k.art || U.pick(D.ART_BY_TIER[k.tier || 1], r), x, y }); break;
        case 'monster':
          o = k.cid ? named(x, y, k) : monster(x, y, k.level || levelAt(x, y) + (k.plus || 0));
          break;
        case 'site': {
          const kind = k.kind === 'altar' ? 'altar_' + U.pick(['att', 'def', 'int', 'pow'], r) : k.kind;
          o = add({ type: 'site', kind, x, y, visited: {} });
          if (kind === 'windmill') o.week = -1;
          if (kind === 'shrine') {
            const lvl = k.lvl || 1 + U.weighted([5, 3, 2], r);
            o.spell = U.pick(Object.keys(D.SPELLS).filter(s => D.SPELLS[s].lvl === lvl), r);
            if (k.guard === undefined && lvl > 1) pend.push([o, lvl + 1]);
          }
          break;
        }
        case 'dwelling': {
          const tier = k.tier || 1 + U.weighted([4, 3, 2, 1], r);
          const cid = k.cid || U.pick(D.CR_BY_TIER[tier], r);
          o = add({ type: 'dwelling', cid, avail: { 1: 12, 2: 7, 3: 4, 4: 3 }[D.CR[cid].tier] || 2, x, y });
          if (k.guard === undefined) pend.push([o, D.CR[cid].tier]);
          break;
        }
        case 'bank': {
          const lvl = U.clamp(k.level || levelAt(x, y) + (r() < 0.4 ? 1 : 0), 2, 5);
          const und = D.FACTIONS[D.FAC_IDX.necro];
          const pool = und.creatures.filter(cid => D.CR[cid].tier <= Math.min(5, lvl + 1));
          const [a, b] = LV[lvl], total = (a + r() * (b - a)) * 1.4;
          const army = new Array(7).fill(null), n = Math.min(4, pool.length);
          for (let j = 0; j < n; j++) { const cid = pool[pool.length - 1 - j]; army[j] = { cid, n: Math.max(1, Math.round(total / n / D.unitValue(cid))) }; }
          o = add({ type: 'bank', kind: 'crypt', x, y, army, gold: lvl * 600 + U.ri(2, 6, r) * 100, art: r() < 0.35 + lvl * 0.1 ? U.pick(D.ART_BY_TIER[lvl >= 4 ? 2 : 1], r) : null, looted: false });
          break;
        }
        case 'sign': o = add({ type: 'sign', x, y, title: k.title, text: k.text }); break;
        default: o = add({ type: k.type, x, y });
      }
      if (k.tag) g.scen.tags[k.tag] = o.id;
      if (k.guard) pend.push([o, k.guard]);
    }
    // los guardianes, cuando ya está todo colocado (no ocupan la casilla de otro objeto)
    for (const [o, spec] of pend) guard(o, spec);
    return g;
  },

  /* Miniatura del mapa generado (para el menú): un píxel por casilla, escalado */
  /* Vista previa del generador: solo la forma del terreno (agua, bosques, montañas). Ni castillos ni caminos
     (que llevan a ellos), ni minas ni monstruos: dónde está cada cosa se descubre jugando */
  preview(g, cv, scale) {
    const k = scale || Math.max(1, Math.floor(192 / g.w));
    cv.width = g.w * k; cv.height = g.h * k;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(g.w, g.h);
    for (let i = 0; i < g.w * g.h; i++) {
      let [rr, gg, bb] = U.rgb(D.TERRAIN[g.terrain[i]].color);
      if (g.obst[i] === 1) { rr *= 0.55; gg *= 0.7; bb *= 0.55; }
      else if (g.obst[i] === 2) { rr = rr * 0.5 + 60; gg = gg * 0.5 + 52; bb = bb * 0.5 + 48; }
      img.data[i * 4] = rr; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = bb; img.data[i * 4 + 3] = 255;
    }
    const tmp = document.createElement('canvas'); tmp.width = g.w; tmp.height = g.h;
    tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, cv.width, cv.height);
  },
};
