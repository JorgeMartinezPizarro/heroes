'use strict';
/* IA del mapa de aventura */
const AI = {
  // primero la economía y las viviendas; la Ciudadela y el Castillo pronto, que multiplican el crecimiento
  // el mercado pronto: con él cambia oro por el recurso raro de su facción si no tiene la mina
  BUILD_PRIO: ['dw2', 'hall2', 'fort', 'dw3', 'dw4', 'market', 'citadel', 'moat', 'mage1', 'dw5', 'hall3', 'castle', 'dw6', 'special', 'mage2', 'mage3'],
  /* Con las murallas del Fuerte, las tropas de nivel 1 y 2 se quedan de guarnición; sin ellas, solo las de nivel 1 */
  keepTier(c) { return c.built.fort ? 2 : 1; },
  /* El héroe principal (el más fuerte) lleva el ejército; los demás exploran y recogen */
  mainHero(pid) {
    let best = null;
    for (const h of Game.heroesOf(pid)) if (!best || Game.heroStr(h) > Game.heroStr(best)) best = h;
    return best;
  },
  /* Nivel de la IA: 0 fácil … 3 experto */
  lvl() { return G.settings.difficulty || 0; },
  /* Habilidad al subir de nivel: las de combate primero, y mejor subir una que ya conoce */
  SKILL_PRIO: [
    { ataque: 10, armadura: 10, logistica: 8, arqueria: 7, balistica: 6, primeros: 5, resistencia: 5, aprendizaje: 4, finanzas: 4, exploracion: 3, hechiceria: 3, misticismo: 2 },
    { hechiceria: 10, armadura: 8, misticismo: 7, logistica: 7, resistencia: 6, ataque: 6, arqueria: 5, aprendizaje: 5, primeros: 5, balistica: 4, finanzas: 4, exploracion: 3 },
  ],
  pickSkill(h, opts) {
    if (!opts || !opts.length) return null;
    const pr = this.SKILL_PRIO[h.cls] || this.SKILL_PRIO[0];
    const shooters = h.army.some(s => s && D.CR[s.cid].shots);
    const sc = k => (pr[k] || 1) + (Game.skill(h, k) ? 3 : 0) + (k === 'arqueria' && shooters ? 3 : 0) + (k === 'hechiceria' && !h.spells.length ? -4 : 0);
    return opts.slice().sort((a, b) => sc(b) - sc(a))[0];
  },

  async turn(p) {
    const pid = p.idx;
    this.trade(p);
    for (const c of Game.castlesOf(pid)) this.buildIn(c, p);
    this.hire(p);
    for (const c of Game.castlesOf(pid)) this.recruitIn(c, p);
    for (const h of Game.heroesOf(pid)) if (Game.objAt(h.x, h.y) && Game.objAt(h.x, h.y).type === 'castle') this.atCastle(h);

    const heroes = Game.heroesOf(pid).slice().sort((a, b) => Game.heroStr(b) - Game.heroStr(a));
    for (const h of heroes) {
      if (G.over) return;
      // un héroe en su castillo amenazado se guarece y espera al atacante tras las murallas
      if (this.defend(h)) continue;
      let guard = 0;
      while (G.heroes.includes(h) && h.move > 0 && guard++ < 14 && !G.over) {
        const plan = this.plan(h);
        if (!plan || !plan.path || !plan.path.length) break;
        const moved = await Game.moveHero(h, plan.path, { ai: true });
        if (!moved) break;
      }
      if (G.heroes.includes(h)) this.atCastle(h);
    }
    for (const c of Game.castlesOf(pid)) this.recruitIn(c, p);
  },

  buildIn(c, p) {
    if (c.builtToday) return;
    // sin taberna en ningún castillo no se pueden contratar héroes
    if (!c.built.tavern && !Game.castlesOf(p.idx).some(q => q.built.tavern) && Game.canBuild(c, 'tavern').ok) { Game.build(c, 'tavern'); return; }
    let tried = 0;
    for (const bid of this.BUILD_PRIO) {
      if (c.built[bid]) continue;
      const b = D.BUILDINGS[bid];
      if (b.req.some(r => !c.built[r])) continue;
      if (Game.canBuild(c, bid).ok) { Game.build(c, bid); return; }
      if (++tried >= (this.lvl() >= 2 ? 3 : 2)) return;
    }
  },
  /* Mercado: vende lo que sobra de los recursos raros que no usa y compra lo que le falta para el próximo edificio */
  trade(p) {
    const cs = Game.castlesOf(p.idx);
    if (!cs.some(c => c.built.market)) return;
    const need = new Set(cs.map(c => D.FACTIONS[c.fac].rare));
    for (const r of D.RARE) if (!need.has(r) && p.res[r] > 6) Game.trade(p, r, p.res[r] - 6, false);
    for (const c of cs) {
      const bid = this.BUILD_PRIO.find(b => !c.built[b] && !D.BUILDINGS[b].req.some(r => !c.built[r]));
      if (!bid) continue;
      const cost = D.bCost(bid, c.fac), buys = [];
      let gold = cost.gold || 0;
      for (const [r, v] of Object.entries(cost)) if (r !== 'gold' && (p.res[r] || 0) < v) { buys.push([r, v - (p.res[r] || 0)]); gold += D.MARKET.buy[r] * (v - (p.res[r] || 0)); }
      if (buys.length && p.res.gold >= gold + 1000) for (const [r, q] of buys) Game.trade(p, r, q, true);
      return;
    }
  },
  recruitIn(c, p) {
    const h = Game.heroAt(c.x, c.y), gar = Game.garArmy(c);
    // lo reclutado va al héroe principal; si es otro, se queda en la guarnición para cuando vuelva el principal
    const target = h && h.owner === c.owner && !this.threatTo(c) && h === this.mainHero(c.owner) ? h.army : gar;
    // sin ningún héroe, se guarda el oro para contratar uno
    const keep = Game.heroesOf(p.idx).length ? 0 : D.HERO_COST;
    for (let t = D.TIERS; t >= 1; t--) {
      if (!c.avail[t - 1]) continue;
      const cr = D.CR[D.FACTIONS[c.fac].creatures[t - 1]];
      const n = Math.min(c.avail[t - 1], Math.floor(Math.max(0, p.res.gold - keep) / cr.gold));
      if (n <= 0) continue;
      const got = Game.recruit(c, t, n, t <= this.keepTier(c) ? gar : target);
      if (!got && target !== gar) Game.recruit(c, t, n, gar);
    }
  },
  hire(p) {
    const n = Game.heroesOf(p.idx).length, L = this.lvl();
    // pronto un segundo héroe que recoja recursos y tome minas mientras el principal lucha
    const want = Math.min(L >= 2 ? 4 : 3, 1 + (G.day >= 3 ? 1 : 0) + Math.floor(G.day / (L >= 2 ? 8 : 12)));
    if (n >= want || p.res.gold < D.HERO_COST + (n === 0 ? 0 : L >= 2 ? 1000 : 1500)) return;
    for (const c of Game.castlesOf(p.idx)) {
      if (Game.canHire(c, p)) continue;
      const k = p.tavern[0] && p.tavern[0].fac === p.fac ? 0 : 1;
      const h = Game.hire(c, p.tavern[k] ? k : 0);
      if (h) { this.atCastle(h); return; }
    }
  },
  /* Fuerza del héroe enemigo más peligroso cerca de un castillo */
  threatTo(c, radius) {
    let t = 0;
    for (const e of G.heroes) {
      if (e.owner === c.owner) continue;
      if (U.cheb(e.x, e.y, c.x, c.y) <= (radius || 12)) t = Math.max(t, Game.heroStr(e));
    }
    return t;
  },
  /* Defensa: si un enemigo peligroso ronda el castillo y el héroe no puede vencerlo en campo abierto,
     se guarece y defiende junto a la guarnición. Devuelve true si se queda quieto. */
  defend(h) {
    const fight = Game.aiLevel().fight;
    if (h.garrison) {
      // en la guarnición: sale cuando ya no hay peligro y la puerta está libre
      const c = Game.obj(h.garrison), th = this.threatTo(c, 9);
      if ((th && Game.heroStr(h) <= th * fight) || Game.heroAt(c.x, c.y)) { this.recruitIn(c, G.players[h.owner]); return true; }
      Game.leaveGarrison(h);
      return false;
    }
    const c = Game.objAt(h.x, h.y);
    if (!c || c.type !== 'castle' || c.owner !== h.owner) return false;
    const th = this.threatTo(c, 9);
    if (!th || Game.heroStr(h) > th * fight) return false;
    // sube a la guarnición (si ya hay otro héroe allí, defiende desde la puerta)
    if (!Game.garrisonHero(c) && !Game.enterGarrison(h, c) && Game.seenByViewer(c.x, c.y)) UI.feed(`${h.name} se guarece en ${c.name}.`);
    this.recruitIn(c, G.players[h.owner]);
    return true;
  },
  atCastle(h) {
    if (h.garrison) return;
    const c = Game.objAt(h.x, h.y);
    if (!c || c.type !== 'castle' || c.owner !== h.owner) return;
    // con un enemigo cerca, la guarnición se queda a defender
    if (this.threatTo(c) > 0) { this.recruitIn(c, G.players[h.owner]); return; }
    const main = this.mainHero(h.owner);
    if (main && main !== h) {
      // un héroe secundario deja sus mejores tropas en la guarnición para el principal y sigue con lo justo
      for (let i = 0; i < 7; i++) {
        const s = h.army[i];
        if (s && D.CR[s.cid].tier >= 3 && Game.armyCount(h.army) > 1 && Game.armyAdd(Game.garArmy(c), s.cid, s.n)) h.army[i] = null;
      }
      this.recruitIn(c, G.players[h.owner]);
      return;
    }
    // se lleva las tropas mejores; las de nivel bajo defienden el castillo (con murallas, también las de nivel 2)
    const kt = this.keepTier(c);
    for (let i = 0; i < 7; i++) {
      const s = c.garrison[i];
      if (s && D.CR[s.cid].tier > kt && Game.armyAdd(h.army, s.cid, s.n)) c.garrison[i] = null;
    }
    // recluta directamente en el héroe
    this.recruitIn(c, G.players[h.owner]);
  },

  valueOf(o, h, myStr, main) {
    const pid = h.owner, p = G.players[pid];
    switch (o.type) {
      // los montones de recursos valen algo más que su precio: además de los recursos, no dejárselos al rival
      case 'res': return o.amt * D.RES_VALUE[o.res] * 1.5 * (o.res !== 'gold' && p.res[o.res] < 10 ? 1.5 : 1);
      case 'urn': return 900;
      case 'chest': return 1400;
      case 'campfire': return 1000;
      case 'wagon': return 800;
      case 'remains': return 650;
      case 'bank': {
        if (o.looted) return 0;
        const bs = Game.armyValue(o.army);
        if (myStr < bs * Game.aiLevel().fight) return 0;
        return o.gold + (o.art ? 1800 * D.ARTIFACTS[o.art].tier : 0);
      }
      case 'art': return 1800 * D.ARTIFACTS[o.art].tier;
      case 'mine': {
        if (o.owner === pid) return 0;
        // el recurso raro que piden sus castillos vale más que los otros
        const rare = D.isRare(o.kind) ? (Game.castlesOf(pid).some(c => D.FACTIONS[c.fac].rare === o.kind) ? 3400 : 2000) : 0;
        return (rare || { gold: 5000, wood: 1800, ore: 1800 }[o.kind]) * (o.owner >= 0 ? 1.3 : 1);
      }
      case 'monster': {
        const ms = Game.monsterStr(o);
        if (myStr < ms * Game.aiLevel().fight) return 0;
        let v = ms * 0.35 + (o.loot ? o.loot.gold + (o.loot.art ? 1800 * D.ARTIFACTS[o.loot.art].tier : 0) : 0);
        for (const q of G.objects) {
          if (q === o || q.type === 'monster' || q.type === 'castle') continue;
          if (U.cheb(q.x, q.y, o.x, o.y) <= 2) v += this.valueOf(q, h, myStr, main) * 0.6;
        }
        return v;
      }
      case 'castle': {
        if (o.owner === pid) {
          if (Game.heroAt(o.x, o.y)) return 0;
          const th = this.threatTo(o, 10);
          if (th > Game.castleStr(o) && myStr > th * 0.7) return 8000;
          // a recoger tropas vuelve el principal; los demás, solo a dejar las suyas si llevan muchas
          if (!main) return Game.armyValue(h.army.map(s => s && D.CR[s.cid].tier >= 3 ? s : null)) > 3000 ? 1500 : 0;
          const g = Game.armyValue(Game.garArmy(o).map(s => s && D.CR[s.cid].tier > this.keepTier(o) ? s : null));
          const canBuy = o.avail.some((n, i) => n > 0 && p.res.gold >= D.CR[D.FACTIONS[o.fac].creatures[i]].gold);
          return g * 0.6 + (canBuy ? 1200 : 0);
        }
        const ds = Game.castleStr(o), L = Game.aiLevel();
        if (myStr < ds * L.attack) return 0;
        if (!Game.canEngage(o.owner) && (ds > 0 || Game.heroAt(o.x, o.y))) return 0;
        // tregua inicial con los jugadores según la dificultad
        if (o.owner >= 0 && G.day < L.truce) return 0;
        // en difícil y experto, la IA va antes a por los castillos de los jugadores humanos
        const human = o.owner >= 0 && G.players[o.owner].type === 'human' && this.lvl() >= 2;
        return 9000 + (o.owner >= 0 ? 6000 : 0) + (human ? 3000 : 0);
      }
      case 'site': {
        const s = D.SITES[o.kind];
        if (s.stat) return o.visited[h.id] ? 0 : 1500;
        if (o.kind === 'academy') return o.visited[h.id] ? 0 : 2200;
        if (o.kind === 'shrine') return h.spells.includes(o.spell) ? 0 : 900 * D.SPELLS[o.spell].lvl;
        if (o.kind === 'fountain') return (o.visited[h.id] !== G.day && h.mana < Game.maxMana(h) / 2 && h.spells.length) ? 400 : 0;
        if (o.kind === 'stable') return o.visited[h.id] === G.day ? 0 : 250;
        if (o.kind === 'tower') return o.visited['p' + pid] ? 0 : 300;
        if (o.kind === 'windmill') return o.week === Math.floor((G.day - 1) / 7) ? 0 : 700;
        if (o.kind === 'tree') return o.visited[h.id] ? 0 : 2600;
        return 0;
      }
      case 'dwelling': {
        if (!o.avail) return 0;
        const n = Math.min(o.avail, Math.floor(p.res.gold / D.CR[o.cid].gold));
        return n > 0 ? n * D.unitValue(o.cid) * 0.4 : 0;
      }
    }
    return 0;
  },

  PICKUP: { res: 1, urn: 1, chest: 1, campfire: 1, wagon: 1, remains: 1, art: 1, mine: 1 },
  plan(h) {
    const dj = Game.dijkstra(h);
    const myStr = Game.heroStr(h);
    const mm = Game.maxMove(h);
    const main = this.mainHero(h.owner) === h;
    let best = null;
    const consider = (tx, ty, val, dist, pickup) => {
      if (val <= 0 || !isFinite(dist)) return;
      if (dist > mm * 5) return;
      const days = dist / mm;
      let score = val / (1 + days * 1.4);
      // lo que se puede recoger hoy mismo, mejor no dejarlo para luego
      if (pickup && dist <= h.move) score *= 1.6;
      if (!best || score > best.score) best = { tx, ty, score };
    };
    for (const o of G.objects) {
      let d = dj.dist[Game.idx(o.x, o.y)];
      if (o.type === 'monster' && !isFinite(d)) { const a = Game.monsterApproach(dj, o); d = a ? a.d : Infinity; }
      if (!isFinite(d)) continue;
      let v = this.valueOf(o, h, myStr, main);
      const pickup = !!this.PICKUP[o.type];
      // los héroes secundarios se dedican sobre todo a recoger
      if (!main && pickup) v *= 1.5;
      // un tesoro vigilado solo interesa si puede con el guardián
      if (v > 0 && o.type !== 'monster' && o.type !== 'castle') {
        const gd = Game.guardOf(o);
        if (gd) { const ms = Game.monsterStr(gd); v = myStr < ms * Game.aiLevel().fight ? 0 : v + ms * 0.3; }
      }
      consider(o.x, o.y, v, d, pickup);
    }
    for (const e of G.heroes) {
      // en línea, a un jugador que no tiene la partida abierta no se le ataca
      if (e.owner === h.owner || e.garrison || !Game.canEngage(e.owner)) continue;
      const d = dj.dist[Game.idx(e.x, e.y)];
      if (!isFinite(d)) continue;
      let es = Game.heroStr(e);
      const c = Game.objAt(e.x, e.y);
      if (c && c.type === 'castle') es = Game.castleStr(c);
      if (myStr > es * Game.aiLevel().attack) consider(e.x, e.y, 4000 + es * 0.5 + (G.players[e.owner].type === 'human' && this.lvl() >= 2 ? 2000 : 0), d);
    }
    if (!best) {
      // explorar: casillas conocidas junto a zonas sin explorar
      const ex = G.players[h.owner].explored;
      let bx = null;
      for (let i = 0; i < dj.dist.length; i++) {
        const d = dj.dist[i];
        if (!isFinite(d) || d === 0 || dj.guard.has(i) || Game.objMap.has(i)) continue;
        const x = i % G.w, y = (i / G.w) | 0;
        let unk = 0;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const xx = x + dx, yy = y + dy;
          if (Game.inb(xx, yy) && !ex[Game.idx(xx, yy)]) unk++;
        }
        if (!unk) continue;
        const sc = unk / (1 + d / mm);
        if (!bx || sc > bx.sc) bx = { x, y, sc };
      }
      if (bx) best = { tx: bx.x, ty: bx.y, score: 1 };
    }
    if (!best) return null;
    return { path: Game.pathTo(h, best.tx, best.ty, dj) };
  },
};
