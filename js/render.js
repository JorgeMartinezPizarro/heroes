'use strict';
/* Dibujo del mapa de aventura (pixel art) y del minimapa */
const R = {
  PX: 4,          // tamaño en pantalla de un píxel de arte original (16 por casilla)
  AT: 16,         // píxeles de arte original por casilla
  TS: 64,         // casilla en pantalla
  HQ: 2,          // el arte se dibuja a doble resolución: cada píxel original son 2×2
  ZOOMS: [2, 4, 6],
  cam: { x: 0, y: 0 },
  vw: 800, vh: 600, dpr: 1,
  dirty: true, fogDirty: true, animUntil: 0, lastAnim: 0,
  heroAnim: null, follow: null, floats: [],
  hover: null, layer: null, fogCv: null, miniBase: null,

  init() {
    this.cv = document.getElementById('map');
    this.ctx = this.cv.getContext('2d');
    this.mini = document.getElementById('minimap');
    this.mctx = this.mini.getContext('2d');
    new ResizeObserver(() => this.resize()).observe(this.cv.parentElement);
    this.resize();
    const loop = () => {
      const now = performance.now();
      if (G && this.layer && Art.animOn && !UI.inMenu && !UI.combatOpen() && now - this.lastAnim > 120) { this.lastAnim = now; this.dirty = true; }
      if (G && this.layer && (this.dirty || this.heroAnim || this.floats.length || now < this.animUntil)) {
        this.dirty = false;
        this.draw();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  },
  resize() {
    const r = this.cv.parentElement.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.vw = Math.max(100, r.width); this.vh = Math.max(100, r.height);
    this.cv.width = Math.round(this.vw * this.dpr); this.cv.height = Math.round(this.vh * this.dpr);
    this.cv.style.width = this.vw + 'px'; this.cv.style.height = this.vh + 'px';
    this.clampCam();
    this.dirty = true;
  },
  clampCam() {
    if (!G) return;
    const mw = G.w * this.TS, mh = G.h * this.TS;
    this.cam.x = mw <= this.vw ? (mw - this.vw) / 2 : U.clamp(this.cam.x, 0, mw - this.vw);
    this.cam.y = mh <= this.vh ? (mh - this.vh) / 2 : U.clamp(this.cam.y, 0, mh - this.vh);
  },
  centerOn(x, y) {
    this.cam.x = (x + 0.5) * this.TS - this.vw / 2;
    this.cam.y = (y + 0.5) * this.TS - this.vh / 2;
    this.clampCam(); this.dirty = true;
  },
  ensureVisible(x, y, m) {
    m = m === undefined ? 2 : m;
    const px = (x + 0.5) * this.TS - this.cam.x, py = (y + 0.5) * this.TS - this.cam.y;
    const mx = Math.min(m * this.TS, this.vw / 3), my = Math.min(m * this.TS, this.vh / 3);
    if (px < mx || py < my || px > this.vw - mx || py > this.vh - my) this.centerOn(x, y);
  },
  pan(dx, dy) { this.cam.x += dx; this.cam.y += dy; this.clampCam(); this.dirty = true; },
  /* Zoom entre los niveles de ZOOMS manteniendo fijo el punto de pantalla (ax, ay) */
  setZoom(px, ax, ay) {
    px = U.clamp(px, this.ZOOMS[0], this.ZOOMS[this.ZOOMS.length - 1]);
    if (px === this.PX) return;
    if (ax == null) { ax = this.vw / 2; ay = this.vh / 2; }
    const wx = (this.cam.x + ax) / this.TS, wy = (this.cam.y + ay) / this.TS;
    this.PX = px; this.TS = this.AT * px;
    this.cam.x = wx * this.TS - ax; this.cam.y = wy * this.TS - ay;
    this.clampCam(); this.dirty = true;
  },
  zoomStep(dir, ax, ay) {
    const i = this.ZOOMS.indexOf(this.PX);
    const j = U.clamp((i < 0 ? 1 : i) + dir, 0, this.ZOOMS.length - 1);
    this.setZoom(this.ZOOMS[j], ax, ay);
    return this.PX;
  },
  /* Píxeles de pantalla por píxel de arte de doble resolución */
  get HP() { return this.PX / this.HQ; },
  /* Dibuja un sprite con su versión de doble resolución */
  d(ctx, cv, x, y, o) {
    const hi = Art.hi(cv);
    Art.draw(ctx, hi, x, y, this.HP, o);
    if (this.rec) {
      // se guarda dónde quedó cada sprite para saber qué hay bajo el ratón (prueba de transparencia)
      const s = this.HP, w = hi.width * s, h = hi.height * s;
      this.picks.push({ t: this.rec, cv: hi, s, w, h, flip: !!(o && o.flip),
        x: Math.round(x - w / 2), y: Math.round(o && o.center ? y - h / 2 : y - h) });
    }
  },
  picks: [], rec: null, alphaCache: new WeakMap(),
  /* Héroe u objeto dibujado bajo un punto de la pantalla (coordenadas del lienzo), el de delante primero */
  pick(mx, my) {
    const HP = this.HP;
    const wx = mx + Math.round(this.cam.x / HP) * HP, wy = my + Math.round(this.cam.y / HP) * HP;
    for (let i = this.picks.length - 1; i >= 0; i--) {
      const p = this.picks[i];
      if (wx < p.x || wy < p.y || wx >= p.x + p.w || wy >= p.y + p.h) continue;
      let px = Math.floor((wx - p.x) / p.s);
      const py = Math.floor((wy - p.y) / p.s);
      if (p.flip) px = p.cv.width - 1 - px;
      let a = this.alphaCache.get(p.cv);
      if (!a) { a = p.cv.getContext('2d').getImageData(0, 0, p.cv.width, p.cv.height).data; this.alphaCache.set(p.cv, a); }
      if (a[(py * p.cv.width + px) * 4 + 3] > 140) return p.t;
    }
    return null;
  },
  screenToTile(mx, my) { return { x: Math.floor((mx + this.cam.x) / this.TS), y: Math.floor((my + this.cam.y) / this.TS) }; },

  /* Compatibilidad: emoji como sprite pixelado */
  emoji(ctx, ch, cx, cy, size) { this.d(ctx, Art.fromEmoji(ch, Math.max(8, Math.round(size / 3))), cx, cy, { center: true }); },
  shadow(ctx, cx, cy, w, h) { this.d(ctx, Art.shadow(w, h), cx, cy, { center: true }); },

  /* ---------- Sprites de vegetación y relieve por terreno ---------- */
  vegSprite(t, r) {
    switch (t) {
      case 0: return r < 0.55 ? Art.spr('tree') : Art.spr('pine');
      case 1: return r < 0.5 ? Art.spr('tree', { e: '#c0702a', E: '#8a4a1e', l: '#e8a040' }, 'otono') : Art.spr('pine', { e: '#2a6a3a', E: '#1c4a2a' }, 'oscuro');
      case 2: return r < 0.6 ? Art.spr('cactus') : Art.spr('palm');
      case 3: return Art.spr('pine', { e: '#3a6e5a', E: '#e4edf5' }, 'nevado');
      case 4: return r < 0.4 ? Art.spr('deadtree') : r < 0.7 ? Art.spr('mushroom') : Art.spr('tree', { e: '#3a5a32', E: '#26401f', l: '#5e7e48' }, 'pantano');
      case 5: return Art.spr('deadtree', { B: '#2a1e1e' }, 'ceniza');
    }
    return Art.spr('tree');
  },
  rockSprite(t) {
    switch (t) {
      case 1: return Art.spr('mountain', { g: '#8a7058', G: '#5e4a3a', W: '#c9b49a' }, 'tierra');
      case 2: return Art.spr('mountain', { g: '#c49a5a', G: '#8e6a3a', W: '#e6cd88' }, 'arena');
      case 3: return Art.spr('mountain', { g: '#d2dce8', G: '#8ea0b8', W: '#ffffff' }, 'nieve');
      case 4: return Art.spr('mountain', { g: '#5e6e52', G: '#3e4a36', W: '#7c9a4e' }, 'pantano');
      case 5: return Art.spr('volcano');
    }
    return Art.spr('mountain');
  },

  /* ---------- Capa de terreno pre-renderizada (resolución de arte) ---------- */
  prerender() {
    const AT = this.AT * this.HQ, W = G.w, H = G.h, LW = W * AT, LH = H * AT, M = AT - 1, B = this.HQ;
    const T = G.terrain;
    const PRIO = [3, 2, 4, 5, 1, 2.5, 0];
    const c = document.createElement('canvas'); c.width = LW; c.height = LH;
    const x = c.getContext('2d');
    const img = x.createImageData(LW, LH);
    const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    const tAt = (px, py) => {
      const tx = (px / AT) | 0, ty = (py / AT) | 0, lx = px - tx * AT, ly = py - ty * AT;
      const t = T[ty * W + tx];
      let best = t, bp = PRIO[t];
      for (const [dx, dy] of N8) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nt = T[ny * W + nx];
        if (PRIO[nt] <= bp) continue;
        const ddx = dx === 1 ? M - lx : dx === -1 ? lx : 0, ddy = dy === 1 ? M - ly : dy === -1 ? ly : 0;
        const d = Math.max(ddx, ddy) / B;
        if (d >= 6) continue;
        const th = (6 - d) / 7 * (0.3 + Art.vnoise(px, py, 3 * B, 17) * 1.05);
        if (Art.hash(px, py, 23 + nt) < th) { best = nt; bp = PRIO[nt]; }
      }
      return best;
    };
    const tb = Art.paintTerrain(img, LW, LH, tAt, (G.seed || 1) % 997, B);
    // caminos
    const mask = new Uint8Array(LW * LH);
    const stamp = (cx, cy) => {
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
        if (dx * dx + dy * dy > 7 * B * B) continue;
        const px = Math.round(cx + dx), py = Math.round(cy + dy);
        if (px >= 0 && py >= 0 && px < LW && py < LH) mask[py * LW + px] = 1;
      }
    };
    for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) {
      if (!G.road[ty * W + tx]) continue;
      const ax = tx * AT + AT / 2, ay = ty * AT + AT / 2;
      stamp(ax, ay);
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !G.road[ny * W + nx]) continue;
        if (dx && dy && (G.road[ty * W + nx] || G.road[ny * W + tx])) continue;
        const steps = AT * 2;
        for (let s = 0; s <= steps; s++) {
          const f = s / steps;
          const wob = Math.sin((tx * 13 + ty * 7 + s / B) * 0.35) * 0.8 * B;
          stamp(ax + dx * AT * f + (dy ? wob : 0), ay + dy * AT * f + (dx ? wob : 0));
        }
      }
    }
    const RC = ['#b59362', '#c19f6c', '#a8875a'].map(Art.rgb), RE = Art.rgb('#6e5232'), RP = Art.rgb('#8a6c48'), RD = Art.rgb('#9c7d50');
    const d = img.data;
    for (let py = 0; py < LH; py++) for (let px = 0; px < LW; px++) {
      const i = py * LW + px;
      if (!mask[i]) continue;
      const edge = !mask[i - 1] || !mask[i + 1] || !mask[i - LW] || !mask[i + LW];
      const h = Art.hash(px, py, 41);
      // borde oscuro, guijarros sueltos y el arcén algo más oscuro que el centro
      const inner = mask[i - 2] && mask[i + 2] && mask[i - 2 * LW] && mask[i + 2 * LW];
      const col = edge ? RE : h < 0.05 ? RP : !inner && h < 0.5 ? RD : RC[Math.floor(Art.hash(px >> 1, py >> 1, 42) * 3)];
      d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2];
    }
    x.putImageData(img, 0, 0);
    // obstáculos
    const rnd = U.seeded((G.seed || 1) + 99);
    for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) {
      const o = G.obst[ty * W + tx];
      if (!o) continue;
      const t = T[ty * W + tx];
      const bx = tx * AT, by = ty * AT;
      if (o === 2 || t === D.WATER) {
        const s = Art.hi(this.rockSprite(t));
        x.drawImage(Art.hi(Art.shadow(20, 5)), bx - 2 * B, by + 12 * B);
        x.drawImage(s, bx + AT / 2 - Math.floor(s.width / 2) + Math.floor(rnd() * 3 - 1) * B, by + AT - s.height + B);
      } else {
        const pts = [[4, 9], [12, 10], [8, 16]];
        for (const [ox, oy] of pts) {
          const s = Art.hi(this.vegSprite(t, rnd()));
          const cx = bx + ox * B + Math.floor(rnd() * 3 - 1) * B, cy = by + oy * B;
          x.drawImage(Art.hi(Art.shadow(10, 3)), cx - 5 * B, cy - 2 * B);
          x.drawImage(s, cx - Math.floor(s.width / 2), cy - s.height + B);
        }
      }
    }
    this.layer = c;
    this.terrainMask = tb;
    this.buildMiniBase();
    this.fogDirty = true;
    this.dirty = true;
  },
  buildMiniBase() {
    const W = G.w, H = G.h;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    const img = x.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      let [r, g, b] = U.rgb(D.TERRAIN[G.terrain[i]].color);
      if (G.obst[i]) { r *= 0.55; g *= 0.55; b *= 0.55; }
      if (G.road[i]) { r = 200; g = 170; b = 120; }
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    this.miniBase = c;
  },
  /* Niebla con tramado ordenado: 8 subpíxeles por casilla */
  updateFog() {
    const W = G.w, H = G.h, S = 16;
    if (!this.fogCv || this.fogCv.width !== W * S) {
      this.fogCv = document.createElement('canvas'); this.fogCv.width = W * S; this.fogCv.height = H * S;
      this.fogMini = document.createElement('canvas'); this.fogMini.width = W; this.fogMini.height = H;
    }
    const p = G.players[Game.viewer];
    const ex = p ? p.explored : null;
    const isEx = (x, y) => x < 0 || y < 0 || x >= W || y >= H || !ex || ex[y * W + x];
    const x = this.fogCv.getContext('2d');
    const img = x.createImageData(W * S, H * S);
    const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
    const d = img.data;
    const mimg = this.fogMini.getContext('2d').createImageData(W, H);
    for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) {
      const e = isEx(tx, ty);
      mimg.data[(ty * W + tx) * 4 + 3] = e ? 0 : 255;
      const nb = [];
      if (e) for (const [dx, dy] of U.DIRS8) if (!isEx(tx + dx, ty + dy)) nb.push([dx, dy]);
      if (e && !nb.length) continue;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        let dark = 1;
        if (e) {
          const fx = (sx + 0.5) / S, fy = (sy + 0.5) / S;
          dark = 0;
          for (const [dx, dy] of nb) {
            const ddx = dx === 1 ? 1 - fx : dx === -1 ? fx : 0, ddy = dy === 1 ? 1 - fy : dy === -1 ? fy : 0;
            dark = Math.max(dark, 1 - Math.hypot(ddx, ddy) / 0.62);
          }
        }
        const gx = tx * S + sx, gy = ty * S + sy;
        if (dark > BAYER[(gx & 3) + (gy & 3) * 4]) d[(gy * W * S + gx) * 4 + 3] = 255;
      }
    }
    x.putImageData(img, 0, 0);
    this.fogMini.getContext('2d').putImageData(mimg, 0, 0);
    this.fogDirty = false;
  },

  /* ---------- Animación ---------- */
  async animateHero(h, fx, fy, ms) {
    this.heroAnim = { id: h.id, fx, fy, t0: performance.now(), ms };
    this.follow = h;
    this.dirty = true;
    await U.sleep(ms);
    this.heroAnim = null;
    this.dirty = true;
  },
  float(x, y, text, color, icon) {
    this.floats.push({ x, y, text, icon, color: color || '#fff3c0', t0: performance.now() });
    this.dirty = true;
  },
  heroPos(h) {
    const TS = this.TS, a = this.heroAnim;
    if (a && a.id === h.id) {
      const t = U.clamp((performance.now() - a.t0) / a.ms, 0, 1);
      const snap = v => Math.round(v / this.HP) * this.HP;
      return { x: snap((a.fx + (h.x - a.fx) * t) * TS), y: snap((a.fy + (h.y - a.fy) * t) * TS) };
    }
    return { x: h.x * TS, y: h.y * TS };
  },

  /* ---------- Dibujo principal ---------- */
  draw() {
    const ctx = this.ctx, TS = this.TS, PX = this.PX;
    if (this.fogDirty) this.updateFog();
    if (this.heroAnim && this.follow && G.heroes.includes(this.follow)) {
      const hp = this.heroPos(this.follow);
      const mx = this.vw * 0.28, my = this.vh * 0.28;
      if (hp.x - this.cam.x < mx) this.cam.x = hp.x - mx;
      if (hp.x + TS - this.cam.x > this.vw - mx) this.cam.x = hp.x + TS - this.vw + mx;
      if (hp.y - this.cam.y < my) this.cam.y = hp.y - my;
      if (hp.y + TS - this.cam.y > this.vh - my) this.cam.y = hp.y + TS - this.vh + my;
      this.clampCam();
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#07080b'; ctx.fillRect(0, 0, this.vw, this.vh);
    const HP = this.HP;
    const cx = Math.round(this.cam.x / HP) * HP, cy = Math.round(this.cam.y / HP) * HP;
    const sx = Math.max(0, cx / HP), sy = Math.max(0, cy / HP);
    const sw = Math.min(this.layer.width - sx, Math.ceil(this.vw / HP) + 2), sh = Math.min(this.layer.height - sy, Math.ceil(this.vh / HP) + 2);
    if (sw > 0 && sh > 0) ctx.drawImage(this.layer, sx, sy, sw, sh, sx * HP - cx, sy * HP - cy, sw * HP, sh * HP);
    ctx.save();
    ctx.translate(-cx, -cy);

    const x0 = Math.max(0, Math.floor(cx / TS) - 2), x1 = Math.min(G.w - 1, Math.floor((cx + this.vw) / TS) + 2);
    const y0 = Math.max(0, Math.floor(cy / TS) - 1), y1 = Math.min(G.h - 1, Math.floor((cy + this.vh) / TS) + 3);
    const p = G.players[Game.viewer];
    const ex = p ? p.explored : null;
    const vis = (x, y) => !ex || ex[y * G.w + x];

    if (Art.animOn) this.drawWater(ctx, x0, x1, y0, y1, vis);
    if (UI.prefs.grid) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      for (let x = x0; x <= x1 + 1; x++) for (let y = y0; y <= y1; y++) for (let k = 0; k < TS; k += 2 * HP) ctx.fillRect(x * TS, y * TS + k, HP, HP);
      for (let y = y0; y <= y1 + 1; y++) for (let x = x0; x <= x1; x++) for (let k = 0; k < TS; k += 2 * HP) ctx.fillRect(x * TS + k, y * TS, HP, HP);
    }
    const hv = this.hover;
    if (hv && Game.inb(hv.x, hv.y)) this.drawBrackets(ctx, hv.x, hv.y, hv.col || '#fff2b8', hv.w, hv.h);
    const path = UI.path, selH = UI.selHero();
    if (path && selH) this.drawPath(ctx, path);

    const items = [];
    for (const o of G.objects) if (o.x >= x0 && o.x <= x1 && o.y >= y0 && o.y <= y1 && vis(o.x, o.y)) items.push({ y: o.y, k: 0, o });
    for (const h of G.heroes) if (!h.garrison && h.x >= x0 - 1 && h.x <= x1 + 1 && h.y >= y0 - 1 && h.y <= y1 + 1 && vis(h.x, h.y)) items.push({ y: h.y, k: 1, h });
    items.sort((a, b) => a.y - b.y || a.k - b.k);
    this.picks = [];
    for (const it of items) {
      this.rec = it.k === 0 ? { o: it.o, x: it.o.x, y: it.o.y } : { h: it.h, x: it.h.x, y: it.h.y };
      if (it.k === 0) this.drawObj(ctx, it.o);
      else this.drawHero(ctx, it.h, it.h === selH);
    }
    this.rec = null;

    // niebla con tramado
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.scale(TS / 16, TS / 16);
    ctx.drawImage(this.fogCv, 0, 0);
    ctx.restore();
    ctx.restore();

    // textos flotantes
    const now = performance.now();
    this.floats = this.floats.filter(f => now - f.t0 < 1600);
    ctx.font = '20px "Tiny5", "Segoe UI", sans-serif'; ctx.textAlign = 'center';
    for (const f of this.floats) {
      const t = (now - f.t0) / 1600;
      ctx.globalAlpha = 1 - t * t;
      const fx = (f.x + 0.5) * TS - cx, fy = f.y * TS - cy - Math.round(t * 10) * PX;
      const tw = ctx.measureText(f.text).width, iw = f.icon ? f.icon.width * 2 + 4 : 0;
      const sx = Math.round(fx - (tw + iw) / 2);
      ctx.textAlign = 'left';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,14,28,.95)'; ctx.strokeText(f.text, sx, fy);
      ctx.fillStyle = f.color; ctx.fillText(f.text, sx, fy);
      if (f.icon) Art.draw(ctx, Art.hi(f.icon), sx + tw + 4 + f.icon.width, fy + 2, 1);
    }
    ctx.globalAlpha = 1;
    this.drawMinimap();
  },
  /* Destellos que aparecen y desaparecen sobre el agua visible */
  drawWater(ctx, x0, x1, y0, y1, vis) {
    const TS = this.TS, HP = this.HP, tick = Math.floor(performance.now() / 420);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * G.w + x;
      if (G.terrain[i] !== D.WATER || !vis(x, y)) continue;
      for (let k = 0; k < 2; k++) {
        const t = tick + k * 3 + ((x * 7 + y * 13) % 5);
        const hsh = Art.hash(x * 3 + k, y * 5 + Math.floor(t / 5), 41);
        if (hsh > 0.22) continue;
        const ph = t % 5;
        if (ph > 2) continue;
        const sx = x * TS + Math.floor(Art.hash(x, y + k, 7) * (TS / HP - 6)) * HP, sy = y * TS + Math.floor(Art.hash(y, x + k, 9) * (TS / HP - 4)) * HP;
        ctx.fillStyle = ph === 1 ? 'rgba(235,250,255,.85)' : 'rgba(200,235,255,.45)';
        ctx.fillRect(sx, sy, (ph === 1 ? 4 : 2) * HP, HP);
      }
    }
  },
  drawBrackets(ctx, tx, ty, col, tw, th) {
    const TS = this.TS, PX = this.HP, x = tx * TS, y = ty * TS, L = 6 * PX;
    const W = (tw || 1) * TS, H = (th || 1) * TS;
    ctx.fillStyle = col;
    for (const [ox, oy, sx, sy] of [[0, 0, 1, 1], [W - PX, 0, -1, 1], [0, H - PX, 1, -1], [W - PX, H - PX, -1, -1]]) {
      ctx.fillRect(x + ox + (sx < 0 ? -L + PX : 0), y + oy, L, PX);
      ctx.fillRect(x + ox, y + oy + (sy < 0 ? -L + PX : 0), PX, L);
    }
  },
  drawPath(ctx, path) {
    const TS = this.TS, PX = this.PX;
    const green = '#9cff8a', red = '#ff8a6a';
    for (let i = 0; i < path.length; i++) {
      const s = path[i];
      const mx = s.x * TS + TS / 2, my = s.y * TS + TS / 2;
      const col = s.day === 0 ? green : red;
      if (i === path.length - 1) {
        if (s.combat) this.d(ctx, Art.spr('mk_fight'), mx, my, { center: true });
        else if (s.interact) this.d(ctx, Art.spr('mk_hand'), mx, my, { center: true });
        else this.d(ctx, Art.spr('mk_x', { x: col }, col), mx, my, { center: true });
        if (s.day > 0) {
          const t = String(s.day + 1), fs = Math.max(2, Math.round(PX * 0.75));
          Art.text(ctx, t, Math.round(mx - Art.textWidth(t, fs) / 2), my + 7 * PX, fs, '#ffd7b0', '#1b1426');
        }
      } else {
        this.d(ctx, Art.spr('mk_dot', { x: col }, col), mx, my, { center: true });
      }
    }
  },
  drawObj(ctx, o) {
    const TS = this.TS, PX = this.PX, mx = o.x * TS + TS / 2, by = o.y * TS + TS;
    switch (o.type) {
      case 'castle': {
        this.d(ctx, Art.castle(o.fac, o.owner, o.owner >= 0 ? Art.phase(o.id, 520) : 0), mx, by + 2 * PX);
        // un héroe en la guarnición: escudo junto a la puerta
        if (o.owner >= 0 && Game.garrisonHero(o)) this.d(ctx, Art.stat('def'), mx + 11 * PX, by - 2 * PX);
        break;
      }
      case 'mine': this.d(ctx, Art.mine(o.kind, o.owner, o.owner >= 0 ? Art.phase(o.id, 520) : 0), mx, by + PX); break;
      case 'campfire':
        this.shadow(ctx, mx, by - 3 * PX, 14, 4);
        this.d(ctx, Art.spr(Art.phase(o.id, 170) ? 'obj_campfire2' : 'obj_campfire'), mx, by - PX);
        break;
      case 'wagon': this.shadow(ctx, mx, by - 3 * PX, 20, 4); this.d(ctx, Art.spr('obj_wagon'), mx, by - PX); break;
      case 'remains': this.d(ctx, Art.spr('obj_remains'), mx, by - 2 * PX); break;
      case 'sign': this.shadow(ctx, mx, by - 3 * PX, 12, 3); this.d(ctx, Art.spr('obj_sign'), mx, by - 2 * PX); break;
      case 'bank': this.d(ctx, Art.spr(D.BANKS[o.kind].spr), mx, by); break;
      case 'res':
        this.shadow(ctx, mx, by - 4 * PX, 14, 4);
        this.d(ctx, Art.spr('res_' + o.res), mx, by - PX);
        break;
      case 'urn': this.shadow(ctx, mx, by - 4 * PX, 10, 3); this.d(ctx, Art.spr('urn'), mx, by - 2 * PX); break;
      case 'chest': this.shadow(ctx, mx, by - 4 * PX, 14, 4); this.d(ctx, Art.spr('chest'), mx, by - PX); break;
      case 'art':
        this.d(ctx, Art.ring(14, 5, '#ffe27a'), mx, by - 5 * PX, { center: true });
        this.d(ctx, Art.ring(10, 3, '#fff6c8'), mx, by - 5 * PX, { center: true });
        this.d(ctx, Art.artifact(o.art), mx, by - 5 * PX);
        break;
      case 'monster': {
        const s = Art.creature(o.cid);
        this.shadow(ctx, mx, by - 4 * PX, Math.min(20, s.width - 2), 4);
        this.d(ctx, Art.breath(s, o.id, D.CR[o.cid].fly ? 1 : 0.6), mx, by - 2 * PX, { flip: true });
        break;
      }
      case 'site': {
        const st = D.SITES[o.kind];
        const name = o.kind === 'windmill' ? (Art.phase(o.id, 330) ? 'obj_windmill2' : 'obj_windmill') : st.spr || 'site_' + o.kind;
        this.d(ctx, Art.spr(name), mx, by - PX);
        break;
      }
      case 'dwelling':
        this.d(ctx, Art.spr('tent', o.owner >= 0 ? { F: Game.ownerColor(o.owner) } : null, 'o' + o.owner), mx - 2 * PX, by - PX);
        Art.draw(ctx, Art.hi(Art.breath(Art.creature(o.cid), o.id)), mx + 9 * PX, by, Math.max(1, Math.round(PX / 3)), { flip: true });
        break;
    }
  },
  drawHero(ctx, h, sel) {
    const TS = this.TS, PX = this.PX;
    const p = this.heroPos(h);
    const mx = p.x + TS / 2, by = p.y + TS;
    this.shadow(ctx, mx, by - 4 * PX, 16, 5);
    if (sel) this.d(ctx, Art.ring(20, 7, '#ffe27a'), mx, by - 4 * PX, { center: true });
    this.d(ctx, this.heroAnim && this.heroAnim.id === h.id ? Art.heroMap(h) : Art.breath(Art.heroMap(h), h.id, 0.5, 800), mx, by - PX, { flip: h.face === -1 });
  },

  drawMinimap() {
    const m = this.mctx, W = G.w, H = G.h;
    const size = this.mini.width;
    const s = size / Math.max(W, H);
    m.imageSmoothingEnabled = false;
    m.fillStyle = '#000'; m.fillRect(0, 0, size, size);
    m.drawImage(this.miniBase, 0, 0, W * s, H * s);
    const p = G.players[Game.viewer];
    const vis = (x, y) => !p || p.explored[y * W + x];
    for (const o of G.objects) {
      if (!vis(o.x, o.y)) continue;
      if (o.type === 'castle') { m.fillStyle = Game.ownerColor(o.owner); m.fillRect((o.x - 1) * s, (o.y - 1) * s, s * 3, s * 3); m.strokeStyle = '#000'; m.lineWidth = 1; m.strokeRect((o.x - 1) * s, (o.y - 1) * s, s * 3, s * 3); }
      else if (o.type === 'mine') { m.fillStyle = o.owner >= 0 ? Game.ownerColor(o.owner) : '#c8c8c8'; m.fillRect(o.x * s, o.y * s, s * 1.5, s * 1.5); }
    }
    for (const h of G.heroes) {
      if (h.garrison || !vis(h.x, h.y)) continue;
      m.fillStyle = '#fff'; m.fillRect(h.x * s - 1, h.y * s - 1, s + 2, s + 2);
      m.fillStyle = Game.ownerColor(h.owner); m.fillRect(h.x * s, h.y * s, s, s);
    }
    m.drawImage(this.fogMini, 0, 0, W * s, H * s);
    m.strokeStyle = '#ffe27a'; m.lineWidth = 1.5;
    m.strokeRect(this.cam.x / this.TS * s, this.cam.y / this.TS * s, this.vw / this.TS * s, this.vh / this.TS * s);
  },
};
