'use strict';
/* Combate táctico por turnos en una cuadrícula de 12×8 */
const Combat = (() => {
  const W = 12, H = 8, TOPA = 24;   // cuadrícula y franja de paisaje (en píxeles de arte)
  let AS = 4, CS = 64, OY = 96;     // escala de arte, casilla y desplazamiento vertical en el lienzo
  let cb = null;
  let view = null;
  let uidc = 1;

  /* ---------- Consultas ---------- */
  const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const alive = side => cb.stacks.filter(s => s.alive && (side === undefined || s.side === side));
  const at = (x, y) => cb.stacks.find(s => s.alive && s.x === x && s.y === y);
  const blocked = (x, y, self) => !inb(x, y) || cb.obst.has(x + ',' + y) || cb.stacks.some(s => s.alive && s !== self && s.x === x && s.y === y);
  const effSum = (s, stat) => s.effects.reduce((t, e) => t + (e.stat === stat ? e.amt : 0), 0);
  const sAtt = s => Math.max(0, s.d.att + cb.hstat[s.side].att + effSum(s, 'att'));
  const sDef = s => {
    let d = s.d.def + cb.hstat[s.side].def + effSum(s, 'def') + (s.side === 1 && cb.fort ? 3 : 0);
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
      terrain: o.terrain || 0, cast: [0, 0], auto: [false, false], hstat: [], human: [],
      pending: [], waitList: [], active: null, visible: false, monster: !!o.def.monster,
    };
    for (let side = 0; side < 2; side++) {
      const h = cb.heroes[side];
      cb.hstat[side] = h ? {
        att: Game.stat(h, 'att'), def: Game.stat(h, 'def'), pow: Game.stat(h, 'pow'),
        speed: Game.bonus(h).speed, hp: Game.bonus(h).hp,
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
      const x = U.ri(2, W - 3), y = U.ri(0, H - 1);
      cb.obst.add(x + ',' + y);
    }
  }

  /* ---------- Bucle principal ---------- */
  async function run(o) {
    setup(o);
    let interactive = cb.human[0] || cb.human[1];
    const humanInvolved = interactive;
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
    if (humanInvolved) await UI.combatResult(res, cb);
    return res;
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
    if (s.d.regen && s.hpTop < s.maxHp) {
      s.hpTop = s.maxHp;
      if (cb.visible) fxText(s, '+regeneración', '#7dff8a');
    }
    let act = null;
    if (cb.human[s.side] && !cb.auto[s.side] && cb.visible) {
      for (;;) {
        act = await humanInput(s, canWait);
        if (act.type === 'cast') {
          await castSpell(s.side, act.spell, act.target);
          act = null;
          if (checkEnd() || !s.alive) { cb.active = null; return 'cast'; }
          continue;
        }
        if (act.type === 'auto') { cb.auto[s.side] = true; act = null; }
        break;
      }
    }
    if (!act) {
      const c = aiChooseCast(s.side);
      if (c) {
        await castSpell(s.side, c.spell, c.target);
        if (checkEnd() || !s.alive) { cb.active = null; return 'cast'; }
      }
      act = aiAction(s, canWait);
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
        const d = U.cheb(x, y, s.x, s.y);
        if (d > 0 && d <= spd && !blocked(x, y, s)) map.set(x + ',' + y, { d, prev: null, x, y });
      }
      return map;
    }
    const q = [[s.x, s.y]];
    while (q.length) {
      const [x, y] = q.shift();
      const cur = map.get(x + ',' + y);
      if (cur.d >= spd) continue;
      for (const [dx, dy] of U.DIRS8) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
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
    return e.d;
  }

  /* ---------- Daño ---------- */
  function dmgRange(a, t, o) {
    const A = sAtt(a);
    let Dd = sDef(t);
    if (a.d.pierce) Dd *= 0.5;
    let m = A >= Dd ? Math.min(4, 1 + 0.05 * (A - Dd)) : Math.max(0.3, 1 - 0.025 * (Dd - A));
    if (o.ranged && U.cheb(a.x, a.y, t.x, t.y) > 6) m *= 0.5;
    if (o.melee && a.d.shots && !a.d.noPenalty) m *= 0.5;
    if (o.charge && a.d.charge) m *= 1 + 0.05 * o.charge;
    return { min: Math.max(1, Math.floor(a.n * a.d.min * m)), max: Math.max(1, Math.floor(a.n * a.d.max * m)), m };
  }
  function rollDmg(a, t, o) {
    const r = dmgRange(a, t, o);
    const k = Math.min(a.n, 10);
    let sum = 0;
    for (let i = 0; i < k; i++) sum += U.ri(a.d.min, a.d.max);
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
  const enemyAdjacent = s => alive(1 - s.side).some(e => U.cheb(e.x, e.y, s.x, s.y) === 1);
  const canShoot = s => !!s.d.shots && s.shots > 0 && !enemyAdjacent(s);
  async function melee(s, t, from) {
    let moved = 0;
    if (from && (from.x !== s.x || from.y !== s.y)) moved = await moveTo(s, from.x, from.y);
    if (U.cheb(s.x, s.y, t.x, t.y) !== 1) return;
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
  async function towersFire() {
    for (let i = 0; i < cb.towers; i++) {
      const ts = alive(0);
      if (!ts.length) return;
      const t = U.pick(ts);
      const dmg = U.ri(15, 25) + Math.floor(G.day / 7) * 3;
      const nm = name(t);
      const killed = applyDmg(t, dmg);
      log(`Una torre de flechas dispara a ${nm}: ${dmg} de daño${killed ? `, mueren ${killed}` : ''}.`);
      if (cb.visible) {
        cb.fx.push({ kind: 'shot', x0: W - 0.2, y0: -0.6, x1: t.x + 0.5, y1: t.y + 0.5, t0: performance.now(), ms: 260 * speedMul() });
        await wait(260);
        fxText(t, `-${dmg}`, '#ff7b6b'); fxFlash(t);
        await wait(250);
      }
    }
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
  async function castSpell(side, sp, tgt) {
    const h = cb.heroes[side], S = D.SPELLS[sp], pow = cb.hstat[side].pow;
    h.mana -= S.cost;
    cb.cast[side] = cb.round;
    const amt = D.spellAmount(sp, pow);
    log(`${h.name} lanza ${S.name}.`);
    if (view && cb.visible) renderSides();
    if (cb.visible) {
      fxBurst(tgt.x, tgt.y, sp, S.target === 'cell');
      await wait(420);
    }
    switch (S.kind) {
      case 'dmg': {
        const d = tgt.d.resist ? Math.round(amt / 2) : amt;
        const nm = name(tgt);
        const k = applyDmg(tgt, d);
        log(`${nm} recibe ${d} de daño${k ? `, mueren ${k}` : ''}.`);
        if (cb.visible) { fxText(tgt, `-${d}`, '#ff9b5b'); fxFlash(tgt); }
        if (!tgt.alive) log(`${tgt.d.name} de ${sideName(tgt.side)} cae.`);
        break;
      }
      case 'area': {
        for (const s of alive()) {
          if (U.cheb(s.x, s.y, tgt.x, tgt.y) > 1) continue;
          const d = s.d.resist ? Math.round(amt / 2) : amt;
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
      const amt = D.spellAmount(sp, pow);
      switch (S.kind) {
        case 'dmg': for (const t of foes) consider(sp, t, kv(t, t.d.resist ? amt / 2 : amt)); break;
        case 'area':
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            let v = 0;
            for (const s of alive()) if (U.cheb(s.x, s.y, x, y) <= 1) v += (s.side === side ? -1.3 : 1) * kv(s, s.d.resist ? amt / 2 : amt);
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
    for (const f of foes) for (const [dx, dy] of U.DIRS8) {
      const x = f.x + dx, y = f.y + dy, k = x + ',' + y;
      if (!inb(x, y) || df.has(k) || (blocked(x, y, s))) continue;
      df.set(k, 0); q.push([x, y]);
    }
    while (q.length) {
      const [x, y] = q.shift();
      const d = df.get(x + ',' + y);
      for (const [dx, dy] of U.DIRS8) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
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
      for (const [dx, dy] of U.DIRS8) {
        const cx = t.x + dx, cy = t.y + dy;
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
    const df = s.d.fly ? null : distField(s, foes);
    let bc = null;
    for (const e of rm.values()) {
      let d;
      if (df) d = df.has(e.x + ',' + e.y) ? df.get(e.x + ',' + e.y) : 100 + Math.min(...foes.map(f => U.cheb(f.x, f.y, e.x, e.y)));
      else d = Math.min(...foes.map(f => U.cheb(f.x, f.y, e.x, e.y)));
      const sc = d * 10 + e.d * 0.1;
      if (!bc || sc < bc.sc) bc = { e, sc };
    }
    if (bc && (bc.e.x !== s.x || bc.e.y !== s.y)) return { type: 'move', x: bc.e.x, y: bc.e.y };
    return { type: 'defend' };
  }

  /* ---------- Resultado ---------- */
  function finish() {
    const res = { winner: cb.winner, retreat: cb.retreat, xp: [0, 0], losses: [[], []], heroes: cb.heroes.slice() };
    for (let side = 0; side < 2; side++) {
      const army = cb.armies[side];
      for (const st of cb.stacks.filter(x => x.side === side)) {
        const n = st.alive ? st.n : 0;
        army[st.slot] = n > 0 ? { cid: st.cid, n } : null;
        if (st.n0 - n > 0) res.losses[side].push({ cid: st.cid, n: st.n0 - n });
        res.xp[1 - side] += Math.max(0, st.n0 - n) * st.d.hp;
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
      turn: null, hover: null, intent: null, running: false,
    };
    v.ctx = v.cv.getContext('2d');
    const cellFromEvent = e => {
      const r = v.cv.getBoundingClientRect();
      const mx = (e.clientX - r.left) * v.cv.width / r.width, my = (e.clientY - r.top) * v.cv.height / r.height - OY;
      return { cx: Math.floor(mx / CS), cy: Math.floor(my / CS), mx, my };
    };
    window.addEventListener('resize', () => { if (v.running) layout(); });
    v.cv.addEventListener('mousemove', e => {
      const c = cellFromEvent(e);
      v.hover = c;
      v.intent = v.turn ? intent(c.cx, c.cy, c.mx, c.my) : null;
      updateHint();
      v.cv.style.cursor = v.intent ? 'pointer' : 'default';
    });
    v.cv.addEventListener('mouseleave', () => { v.hover = null; v.intent = null; updateHint(); });
    v.cv.addEventListener('click', e => {
      if (!v.turn) return;
      const c = cellFromEvent(e);
      const it = intent(c.cx, c.cy, c.mx, c.my);
      if (it) submit(it);
    });
    v.cv.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (v.turn && v.turn.mode === 'spell') { v.turn.mode = 'normal'; v.turn.spell = null; updateHint(); }
    });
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
      else if (k === 'escape') { v.spellList.classList.add('hidden'); v.turn.mode = 'normal'; updateHint(); }
    });
    return v;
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
      view.turn = { s, canWait, resolve, reach: reach(s), mode: 'normal', spell: null };
      if (view.hover) view.intent = intent(view.hover.cx, view.hover.cy, view.hover.mx, view.hover.my);
      updateButtons(); updateHint(); renderQueue(); renderSides();
    });
  }
  function intent(cx, cy, mx, my) {
    const T = view.turn;
    if (!T || !inb(cx, cy)) return null;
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
      for (const [dx, dy] of U.DIRS8) {
        const x = t.x + dx, y = t.y + dy;
        if (x === s.x && y === s.y) cands.push({ x, y, d: 0 });
        else { const e = T.reach.get(x + ',' + y); if (e) cands.push({ x, y, d: e.d }); }
      }
      if (!cands.length) return null;
      const ox = mx / CS - (cx + 0.5), oy = my / CS - (cy + 0.5);
      const pdx = ox > 0.17 ? 1 : ox < -0.17 ? -1 : 0, pdy = oy > 0.17 ? 1 : oy < -0.17 ? -1 : 0;
      let pick = cands.find(c => c.x === cx + pdx && c.y === cy + pdy);
      if (!pick) {
        const d2 = c => ((c.x + 0.5) * CS - mx) ** 2 + ((c.y + 0.5) * CS - my) ** 2;
        pick = cands.sort((a, b) => d2(a) - d2(b))[0];
      }
      return { type: 'attack', target: t, from: { x: pick.x, y: pick.y }, moved: pick.d };
    }
    if (!t && !(cx === s.x && cy === s.y) && T.reach.has(cx + ',' + cy)) return { type: 'move', x: cx, y: cy };
    return null;
  }
  function updateHint() {
    if (!view) return;
    const it = view.intent, T = view.turn;
    const cr = (st, side) => Art.crImg(st.cid, 2, side === 1 ? 'flip' : '');
    let html = '';
    if (T && it) {
      if (it.type === 'move') html = `${Art.uiImg('ui_move', 2)} Mover ${cr(T.s, T.s.side)} ${U.esc(T.s.d.name)} aquí`;
      else if (it.type === 'shoot' || it.type === 'attack') {
        const r = dmgRange(T.s, it.target, it.type === 'shoot' ? { ranged: true } : { melee: true, charge: it.moved });
        const k1 = killsFor(it.target, r.min), k2 = killsFor(it.target, r.max);
        html = `${Art.uiImg(it.type === 'shoot' ? 'sp_flecha' : 'stat_att', 2)} ${it.type === 'shoot' ? 'Disparar a' : 'Atacar a'} ${cr(it.target, it.target.side)} ${U.esc(it.target.d.name)}: ${r.min}-${r.max} de daño (mueren ${k1 === k2 ? k1 : k1 + '-' + k2})`;
      } else if (it.type === 'cast') {
        const S = D.SPELLS[it.spell];
        html = `${Art.spellImg(it.spell, 2)} Lanzar ${S.name}` + (it.target.d ? ` sobre ${cr(it.target, it.target.side)} ${U.esc(it.target.d.name)}` : '');
      }
    } else if (T && T.mode === 'spell') html = `${Art.spellImg(T.spell, 2)} Elige el objetivo de ${D.SPELLS[T.spell].name} (clic derecho para cancelar)`;
    else if (T) html = `Turno de ${cr(T.s, T.s.side)} ${U.esc(name(T.s))}: mueve, ataca o elige una acción`;
    else if (view.hover && inb(view.hover.cx, view.hover.cy)) {
      const s = at(view.hover.cx, view.hover.cy);
      if (s) html = `${cr(s, s.side)} ${U.esc(name(s))} · ${Art.statImg('att', 1)} ${sAtt(s)} · ${Art.statImg('def', 1)} ${Math.round(sDef(s))} · Vida ${s.hpTop}/${s.maxHp} · Vel ${sSpd(s)}${s.d.shots ? ` · Disparos ${s.shots}` : ''}`;
    }
    if (view.hintHtml !== html) { view.hint.innerHTML = html; view.hintHtml = html; }
  }
  function updateButtons() {
    const T = view.turn;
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
      return `<button class="spellBtn" data-sp="${sp}" ${ok ? '' : 'disabled'}><span class="em">${Art.spellImg(sp, 3)}</span><span><b>${S.name}</b> <span class="muted">· ${S.cost} maná</span><br><small>${D.spellDesc(sp, pow)}</small></span></button>`;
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
      return `<div class="cbHero" style="border-color:${col}"><div class="cbPortrait">${pic}</div><div class="cbName">${label}</div>${cb.castle && side === 1 ? `<div class="muted">${U.esc(cb.castle.name)}${cb.fort ? '<br>Murallas +3 def' : ''}${cb.towers ? `<br>${cb.towers} torre(s) de flechas` : ''}</div>` : ''}</div>`;
    }
    const st = cb.hstat[side];
    return `<div class="cbHero" style="border-color:${col}"><div class="cbPortrait">${Art.ptImg(h, 4)}</div>
      <div class="cbName">${U.esc(h.name)}</div><div class="muted">${Game.heroClass(h)} · Nv ${h.level}</div>
      <div class="cbStats"><span>${Art.statImg('att', 2)} ${st.att}</span><span>${Art.statImg('def', 2)} ${st.def}</span><span>${Art.statImg('int', 2)} ${Game.stat(h, 'int')}</span><span>${Art.statImg('pow', 2)} ${st.pow}</span></div>
      <div class="bar mana"><div style="width:${Math.min(100, h.mana / Math.max(1, Game.maxMana(h)) * 100)}%"></div><span>Maná ${h.mana}/${Game.maxMana(h)}</span></div>
      ${side === 1 && cb.fort ? '<div class="muted">Murallas: +3 defensa</div>' : ''}
      ${side === 1 && cb.towers ? `<div class="muted">${cb.towers} torre(s) de flechas</div>` : ''}
    </div>`;
  }
  function renderSides() { view.left.innerHTML = heroCard(0); view.right.innerHTML = heroCard(1); }
  function renderQueue() {
    const list = [];
    if (cb.active) list.push(cb.active);
    for (const s of cb.pending) if (s.alive && s !== cb.active) list.push(s);
    for (const s of cb.waitList.slice().reverse()) if (s.alive && s !== cb.active) list.push(s);
    view.queue.innerHTML = list.slice(0, 14).map((s, i) => `<div class="qItem ${i === 0 ? 'act' : ''}" style="border-color:${Game.ownerColor(cb.owners[s.side])}" data-tip="${U.esc(name(s))}">${Art.crImg(s.cid, 2, s.side === 1 ? 'flip' : '')}<small>${s.n}</small></div>`).join('');
  }
  function renderLog() { view.logEl.innerHTML = cb.log.slice(-6).map(l => `<div>${U.esc(l)}</div>`).join(''); view.logEl.scrollTop = 1e6; }
  /* Escala entera del pixel art según el espacio disponible */
  function layout() {
    const k = U.clamp(Math.floor(Math.min((window.innerWidth - (window.innerWidth > 900 ? 420 : 24)) / (W * 16), (window.innerHeight - 250) / (H * 16 + TOPA))), 2, 6);
    AS = k; CS = 16 * k; OY = TOPA * k;
    view.cv.width = W * CS; view.cv.height = H * CS + OY;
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
  function buildBackground() {
    const t = cb.terrain === D.WATER ? 0 : cb.terrain;
    const AW = W * 16, AH = H * 16 + TOPA;
    const c = document.createElement('canvas'); c.width = AW; c.height = AH;
    const x = c.getContext('2d');
    const img = x.createImageData(AW, AH);
    const seed = U.ri(1, 999);
    Art.paintTerrain(img, AW, AH, () => t, seed);
    const d = img.data;
    const set = (px, py, col, f) => { const o = (py * AW + px) * 4; d[o] = col[0] * (f || 1); d[o + 1] = col[1] * (f || 1); d[o + 2] = col[2] * (f || 1); d[o + 3] = 255; };
    const S = SKY[t].map(Art.rgb);
    const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let py = 0; py < TOPA; py++) for (let px = 0; px < AW; px++) {
      const v = py / TOPA * 3 + (BAY[(px & 3) + (py & 3) * 4] / 16 - 0.5);
      set(px, py, S[U.clamp(Math.floor(v), 0, 2)]);
    }
    for (let px = 0; px < AW; px++) {
      const far = Math.round(9 + Art.vnoise(px, 0, 18, seed) * 9), near = Math.round(3 + Art.vnoise(px, 3, 9, seed + 1) * 6);
      for (let py = TOPA - far; py < TOPA; py++) set(px, py, S[3]);
      for (let py = TOPA - near; py < TOPA; py++) set(px, py, S[4]);
    }
    // casillas: damero suave y bordes punteados
    for (let py = TOPA; py < AH; py++) for (let px = 0; px < AW; px++) {
      const cx = px >> 4, cy = (py - TOPA) >> 4, lx = px & 15, ly = (py - TOPA) & 15;
      const o = (py * AW + px) * 4;
      let f = (cx + cy) % 2 ? 0.95 : 1;
      if ((lx === 0 || ly === 0) && ((px + py) & 1)) f *= 0.82;
      if (py < TOPA + 2) f *= 0.7;
      d[o] *= f; d[o + 1] *= f; d[o + 2] *= f;
    }
    x.putImageData(img, 0, 0);
    if (cb.castle) {
      const cs = Art.castle(cb.castle.fac, cb.owners[1]);
      x.drawImage(cs, AW - cs.width - 4, TOPA - cs.height + 8);
    }
    return c;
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
    view.turn = null; view.hover = null; view.intent = null;
    for (const s of cb.stacks) { s.px = s.x; s.py = s.y; }
    const L = cb.heroes[0] ? cb.heroes[0].name : sideName(0), Rr = cb.heroes[1] ? cb.heroes[1].name : (cb.castle ? cb.castle.name : 'Criaturas neutrales');
    view.title.innerHTML = `${Art.uiImg('stat_att', 2)} ${U.esc(L)} contra ${U.esc(Rr)}`;
    view.root.classList.remove('hidden');
    renderSides(); renderLog(); renderQueue(); updateButtons(); updateHint();
    view.running = true;
    const frame = () => { if (!view.running) return; drawCombat(); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  }
  function closeView() {
    view.running = false;
    view.turn = null;
    view.spellList.classList.add('hidden');
    view.root.classList.add('hidden');
  }

  /* ---------- Animaciones ---------- */
  function tween(s, x0, y0, x1, y1, ms) {
    s.anim = { x0, y0, x1, y1, t0: performance.now(), ms };
    return U.sleep(ms).then(() => { s.anim = null; });
  }
  async function animMove(s, path) {
    renderQueue();
    let px = s.x, py = s.y;
    if (s.d.fly) {
      const p = path[path.length - 1];
      await tween(s, px, py, p.x, p.y, (180 + 40 * U.cheb(px, py, p.x, p.y)) * speedMul());
      return;
    }
    for (const p of path) { await tween(s, px, py, p.x, p.y, 120 * speedMul()); px = p.x; py = p.y; }
  }
  async function animLunge(a, t) {
    renderQueue();
    const dx = (t.x - a.x) * 0.35, dy = (t.y - a.y) * 0.35;
    await tween(a, a.x, a.y, a.x + dx, a.y + dy, 110 * speedMul());
    await tween(a, a.x + dx, a.y + dy, a.x, a.y, 110 * speedMul());
  }
  async function animShot(a, t) {
    renderQueue();
    cb.fx.push({ kind: 'shot', x0: a.x + 0.5, y0: a.y + 0.5, x1: t.x + 0.5, y1: t.y + 0.5, t0: performance.now(), ms: 260 * speedMul() });
    await wait(260);
  }
  function fxText(s, text, color) { if (cb.fx) cb.fx.push({ kind: 'text', x: s.x + 0.5, y: s.y, text, color, t0: performance.now(), ms: 1100 }); }
  function fxFlash(s) { if (cb.fx) cb.fx.push({ kind: 'flash', uid: s.uid, t0: performance.now(), ms: 280 }); }
  function fxBurst(x, y, icon, area) { if (cb.fx) cb.fx.push({ kind: 'burst', x: x + 0.5, y: y + 0.5, icon, area, t0: performance.now(), ms: 700 }); }

  /* ---------- Dibujo (pixel art) ---------- */
  function cellBrackets(ctx, cx, cy, col) {
    const k = AS, x = cx * CS, y = OY + cy * CS, L = 4 * k;
    ctx.fillStyle = col;
    ctx.fillRect(x + k, y + k, L, k); ctx.fillRect(x + k, y + k, k, L);
    ctx.fillRect(x + CS - k - L, y + k, L, k); ctx.fillRect(x + CS - 2 * k, y + k, k, L);
    ctx.fillRect(x + k, y + CS - 2 * k, L, k); ctx.fillRect(x + k, y + CS - k - L, k, L);
    ctx.fillRect(x + CS - k - L, y + CS - 2 * k, L, k); ctx.fillRect(x + CS - 2 * k, y + CS - k - L, k, L);
  }
  function cellFill(ctx, cx, cy, col) { ctx.fillStyle = col; ctx.fillRect(cx * CS + AS, OY + cy * CS + AS, CS - 2 * AS, CS - 2 * AS); }
  function drawCombat() {
    const ctx = view.ctx, k = AS;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view.bg, 0, 0, view.cv.width, view.cv.height);
    const T2 = view.turn;
    if (T2 && T2.mode === 'normal') for (const e of T2.reach.values()) if (e.d > 0) cellFill(ctx, e.x, e.y, 'rgba(255,248,200,0.17)');
    const it = view.intent;
    let targetUid = null, targetCol = null;
    if (it) {
      if (it.type === 'move') { cellFill(ctx, it.x, it.y, 'rgba(140,255,140,0.28)'); cellBrackets(ctx, it.x, it.y, '#9cff8a'); }
      if (it.type === 'attack') { cellFill(ctx, it.from.x, it.from.y, 'rgba(140,255,140,0.3)'); cellBrackets(ctx, it.from.x, it.from.y, '#9cff8a'); targetUid = it.target.uid; targetCol = '#ff5a4a'; }
      if (it.type === 'shoot') { targetUid = it.target.uid; targetCol = '#ff5a4a'; }
      if (it.type === 'cast') {
        if (D.SPELLS[it.spell].target === 'cell') { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inb(it.target.x + dx, it.target.y + dy)) cellFill(ctx, it.target.x + dx, it.target.y + dy, 'rgba(170,120,255,0.3)'); }
        else if (it.target.uid) { targetUid = it.target.uid; targetCol = '#c58cff'; }
      }
    }
    if (cb.active) cellBrackets(ctx, cb.active.x, cb.active.y, '#ffe27a');
    const now = performance.now();
    const items = [];
    for (const key of cb.obst) { const [ox, oy] = key.split(',').map(Number); items.push({ y: oy, kind: 'o', key, x: ox }); }
    for (const s of cb.stacks) if (!s.alive && !at(s.x, s.y)) items.push({ y: s.y - 0.01, kind: 'g', s });
    for (const s of alive()) {
      let px = s.x, py = s.y;
      if (s.anim) {
        const t = U.clamp((now - s.anim.t0) / s.anim.ms, 0, 1);
        px = s.anim.x0 + (s.anim.x1 - s.anim.x0) * t; py = s.anim.y0 + (s.anim.y1 - s.anim.y0) * t;
      }
      items.push({ y: py, kind: 's', s, px, py });
    }
    items.sort((a, b) => a.y - b.y);
    const snap = v => Math.round(v / k) * k;
    for (const itm of items) {
      if (itm.kind === 'o') {
        const sp = obstSprite(itm.key);
        Art.draw(ctx, Art.shadow(14, 4), (itm.x + 0.5) * CS, OY + (itm.y + 1) * CS - 4 * k, k, { center: true });
        Art.draw(ctx, sp, (itm.x + 0.5) * CS, OY + (itm.y + 1) * CS - 2 * k, k);
        continue;
      }
      if (itm.kind === 'g') {
        Art.draw(ctx, Art.spr('grave'), (itm.s.x + 0.5) * CS, OY + (itm.s.y + 1) * CS - 5 * k, k, { alpha: 0.6 });
        continue;
      }
      const { s, px, py } = itm;
      const cx = snap((px + 0.5) * CS), bottom = snap(OY + (py + 1) * CS - 3 * k);
      const col = Game.ownerColor(cb.owners[s.side]);
      Art.draw(ctx, Art.shadow(14, 4), cx, bottom - k, k, { center: true });
      Art.draw(ctx, Art.ring(14, 4, col), cx, bottom - k, k, { center: true });
      let spr = Art.creature(s.cid);
      if (s.uid === targetUid) spr = Art.glow(spr, targetCol);
      else if (s === cb.active) spr = Art.glow(spr, '#ffe27a');
      const fl = cb.fx.find(f => f.kind === 'flash' && f.uid === s.uid && now - f.t0 < f.ms);
      const alpha = fl ? (Math.floor((now - fl.t0) / 60) % 2 ? 0.35 : 1) : null;
      Art.draw(ctx, spr, cx, bottom + (spr !== Art.creature(s.cid) ? k : 0), k, { flip: s.side === 1, alpha });
      // contador
      const txt = String(s.n), fs = Math.max(2, Math.round(k / 2));
      const tw = Art.textWidth(txt, fs);
      const bw = tw + 4 * fs, bh = 9 * fs;
      const bx = snap((px + 1) * CS - bw - k), by = snap(OY + (py + 1) * CS - bh - k);
      ctx.fillStyle = '#1b1426'; ctx.fillRect(bx - fs, by - fs, bw + 2 * fs, bh + 2 * fs);
      ctx.fillStyle = Art.darker(col, 0.6); ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = Art.darker(col, 0.85); ctx.fillRect(bx, by, bw, fs);
      Art.text(ctx, txt, bx + 2 * fs, by + 2 * fs, fs, '#ffffff');
      // vida de la primera criatura
      const hw = Math.round(CS * 0.4 / k) * k;
      ctx.fillStyle = '#1b1426'; ctx.fillRect(snap(px * CS) + k, by + bh - 2 * k, hw + 2 * k, 3 * k);
      ctx.fillStyle = '#4a2a2a'; ctx.fillRect(snap(px * CS) + 2 * k, by + bh - k, hw, k);
      ctx.fillStyle = '#7dde6a'; ctx.fillRect(snap(px * CS) + 2 * k, by + bh - k, Math.max(k, Math.round(hw * s.hpTop / s.maxHp / k) * k), k);
      // efectos
      let ex = snap(px * CS) + 2 * k;
      const isc = Math.max(1, Math.round(k * 0.75));
      const es = Math.max(1, Math.floor(k / 3));
      for (const e of s.effects) {
        const ic = Art.trim(Art.spell(e.sp)), bw = 15 * es + 2 * es;
        ctx.fillStyle = '#1b1426'; ctx.fillRect(ex, snap(OY + py * CS) + k, bw, bw);
        ctx.fillStyle = e.amt > 0 ? '#2c4a3a' : '#4a2c4a'; ctx.fillRect(ex + es, snap(OY + py * CS) + k + es, bw - 2 * es, bw - 2 * es);
        Art.draw(ctx, ic, ex + bw / 2, snap(OY + py * CS) + k + bw / 2, es, { center: true });
        ex += bw + es;
      }
      if (s.defending) Art.draw(ctx, Art.trim(Art.stat('def')), snap((px + 1) * CS) - 5 * k, snap(OY + py * CS + 5 * k), isc, { center: true });
    }
    // efectos visuales
    cb.fx = cb.fx.filter(f => now - f.t0 < f.ms);
    for (const f of cb.fx) {
      const t = (now - f.t0) / f.ms;
      if (f.kind === 'text') {
        const x = f.x * CS, y = snap(OY + f.y * CS + 2 * k - t * 7 * k);
        ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
        if (/^[0-9+\-() †.\/]+$/.test(f.text)) {
          const fs = Math.max(2, Math.round(k * 0.75));
          Art.text(ctx, f.text, snap(x - Art.textWidth(f.text, fs) / 2), y, fs, f.color, '#1b1426');
        } else {
          ctx.font = `${6 * k}px "Tiny5", "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
          ctx.lineWidth = k; ctx.strokeStyle = '#1b1426'; ctx.strokeText(f.text, x, y);
          ctx.fillStyle = f.color; ctx.fillText(f.text, x, y);
          ctx.textBaseline = 'alphabetic';
        }
        ctx.globalAlpha = 1;
      } else if (f.kind === 'shot') {
        for (let i = 0; i < 3; i++) {
          const tt = Math.max(0, t - i * 0.06);
          const x = snap((f.x0 + (f.x1 - f.x0) * tt) * CS), y = snap(OY + (f.y0 + (f.y1 - f.y0) * tt) * CS - Math.sin(tt * Math.PI) * 8 * k);
          ctx.fillStyle = i === 0 ? '#fff4c0' : i === 1 ? '#e8b850' : '#8a5a20';
          ctx.fillRect(x - k, y - k, 2 * k, 2 * k);
        }
      } else if (f.kind === 'burst') {
        const cx = f.x * CS, cy = OY + f.y * CS;
        const rad = (f.area ? 1.4 : 0.6) * CS * (0.3 + t * 0.9);
        ctx.globalAlpha = 1 - t;
        for (let i = 0; i < 14; i++) {
          const a = i / 14 * Math.PI * 2 + i * 0.3;
          const rr = rad * (0.6 + 0.4 * ((i * 7) % 5) / 5);
          ctx.fillStyle = i % 3 ? '#fff0b0' : '#c58cff';
          ctx.fillRect(snap(cx + Math.cos(a) * rr), snap(cy + Math.sin(a) * rr), 2 * k, 2 * k);
        }
        Art.draw(ctx, Art.spell(f.icon), cx, snap(cy - t * 5 * k), k, { center: true });
        ctx.globalAlpha = 1;
      }
    }
  }

  return {
    run,
    get state() { return cb; },
  };
})();
