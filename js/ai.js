'use strict';
/* IA del mapa de aventura */
const AI = {
  BUILD_PRIO: ['dw2', 'fort', 'dw3', 'hall2', 'mage1', 'dw4', 'citadel', 'hall3', 'dw5', 'castle', 'special', 'mage2', 'market', 'mage3'],

  async turn(p) {
    const pid = p.idx;
    for (const c of Game.castlesOf(pid)) this.buildIn(c, p);
    this.hire(p);
    for (const c of Game.castlesOf(pid)) this.recruitIn(c, p);
    for (const h of Game.heroesOf(pid)) if (Game.objAt(h.x, h.y) && Game.objAt(h.x, h.y).type === 'castle') this.atCastle(h);

    const heroes = Game.heroesOf(pid).slice().sort((a, b) => Game.heroStr(b) - Game.heroStr(a));
    for (const h of heroes) {
      if (G.over) return;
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
    let tried = 0;
    for (const bid of this.BUILD_PRIO) {
      if (c.built[bid]) continue;
      const b = D.BUILDINGS[bid];
      if (b.req.some(r => !c.built[r])) continue;
      if (Game.canBuild(c, bid).ok) { Game.build(c, bid); return; }
      if (++tried >= 2) return;
    }
  },
  recruitIn(c, p) {
    const h = Game.heroAt(c.x, c.y);
    const target = h && h.owner === c.owner && !this.threatTo(c) ? h.army : c.garrison;
    for (let t = 5; t >= 1; t--) {
      if (!c.avail[t - 1]) continue;
      const got = Game.recruit(c, t, c.avail[t - 1], t === 1 ? c.garrison : target);
      if (!got && target !== c.garrison) Game.recruit(c, t, c.avail[t - 1], c.garrison);
    }
  },
  hire(p) {
    const n = Game.heroesOf(p.idx).length;
    const want = Math.min(3, 1 + Math.floor(G.day / 9));
    if (n >= want || p.res.gold < D.HERO_COST + 1500) return;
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
  atCastle(h) {
    const c = Game.objAt(h.x, h.y);
    if (!c || c.type !== 'castle' || c.owner !== h.owner) return;
    // con un enemigo cerca, la guarnición se queda a defender
    if (this.threatTo(c) > 0) { this.recruitIn(c, G.players[h.owner]); return; }
    // se lleva las tropas de nivel 2+; las de nivel 1 defienden el castillo
    for (let i = 0; i < 7; i++) {
      const s = c.garrison[i];
      if (s && D.CR[s.cid].tier >= 2 && Game.armyAdd(h.army, s.cid, s.n)) c.garrison[i] = null;
    }
    // recluta directamente en el héroe
    this.recruitIn(c, G.players[h.owner]);
  },

  valueOf(o, h, myStr) {
    const pid = h.owner, p = G.players[pid];
    switch (o.type) {
      case 'res': return o.amt * D.RES_VALUE[o.res] * (o.res !== 'gold' && p.res[o.res] < 10 ? 1.5 : 1);
      case 'urn': return 900;
      case 'chest': return 1400;
      case 'art': return 1800 * D.ARTIFACTS[o.art].tier;
      case 'mine': return o.owner === pid ? 0 : { gold: 5000, wood: 1800, ore: 1800, crystal: 2600 }[o.kind] * (o.owner >= 0 ? 1.3 : 1);
      case 'monster': {
        const ms = Game.monsterStr(o);
        if (myStr < ms * 1.5) return 0;
        let v = ms * 0.35;
        for (const q of G.objects) {
          if (q === o || q.type === 'monster' || q.type === 'castle') continue;
          if (U.cheb(q.x, q.y, o.x, o.y) <= 2) v += this.valueOf(q, h, myStr) * 0.6;
        }
        return v;
      }
      case 'castle': {
        if (o.owner === pid) {
          if (Game.heroAt(o.x, o.y)) return 0;
          const th = this.threatTo(o, 10);
          if (th > Game.castleStr(o) && myStr > th * 0.7) return 8000;
          const g = Game.armyValue(o.garrison);
          const canBuy = o.avail.some((n, i) => n > 0 && p.res.gold >= D.CR[D.FACTIONS[o.fac].creatures[i]].gold);
          return g * 0.6 + (canBuy ? 1200 : 0);
        }
        const ds = Game.castleStr(o);
        if (myStr < ds * 1.3) return 0;
        // tregua inicial con los jugadores según la dificultad
        if (o.owner >= 0 && G.day < [10, 6, 3][G.settings.difficulty]) return 0;
        return 9000 + (o.owner >= 0 ? 6000 : 0);
      }
      case 'site': {
        const s = D.SITES[o.kind];
        if (s.stat) return o.visited[h.id] ? 0 : 1500;
        if (o.kind === 'academy') return o.visited[h.id] ? 0 : 2200;
        if (o.kind === 'shrine') return h.spells.includes(o.spell) ? 0 : 900 * D.SPELLS[o.spell].lvl;
        if (o.kind === 'fountain') return (o.visited[h.id] !== G.day && h.mana < Game.maxMana(h) / 2 && h.spells.length) ? 400 : 0;
        if (o.kind === 'stable') return o.visited[h.id] === G.day ? 0 : 250;
        if (o.kind === 'tower') return o.visited['p' + pid] ? 0 : 300;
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

  plan(h) {
    const dj = Game.dijkstra(h);
    const myStr = Game.heroStr(h);
    const mm = Game.maxMove(h);
    let best = null;
    const consider = (tx, ty, val, dist) => {
      if (val <= 0 || !isFinite(dist)) return;
      if (dist > mm * 5) return;
      const days = dist / mm;
      const score = val / (1 + days * 1.4);
      if (!best || score > best.score) best = { tx, ty, score };
    };
    for (const o of G.objects) {
      let d = dj.dist[Game.idx(o.x, o.y)];
      if (o.type === 'monster' && !isFinite(d)) { const a = Game.monsterApproach(dj, o); d = a ? a.d : Infinity; }
      if (!isFinite(d)) continue;
      consider(o.x, o.y, this.valueOf(o, h, myStr), d);
    }
    for (const e of G.heroes) {
      if (e.owner === h.owner) continue;
      const d = dj.dist[Game.idx(e.x, e.y)];
      if (!isFinite(d)) continue;
      let es = Game.heroStr(e);
      const c = Game.objAt(e.x, e.y);
      if (c && c.type === 'castle') es = Game.castleStr(c);
      if (myStr > es * 1.35) consider(e.x, e.y, 4000 + es * 0.5, d);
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
