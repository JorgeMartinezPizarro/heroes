'use strict';
/* Motor de pixel art: construye sprites a partir de cuadrículas, genera castillos, minas y terreno */
const Art = (() => {
  const BASE = {
    k: '#1b1426', w: '#ffffff', W: '#d6dee6', g: '#8b93a1', G: '#5a6170', s: '#f2c79c', S: '#c98b5e',
    r: '#d0393e', R: '#8c1f2b', o: '#ef7d2a', y: '#f5d442', Y: '#c79a26', b: '#8a5a34', B: '#5b3a22', n: '#3b2a1f',
    e: '#4fae3c', E: '#2f6e2a', l: '#9be06a', u: '#4f7fe0', U: '#2a4795', c: '#7fd4f0', p: '#9b5fd0', P: '#5d3592',
    m: '#e07ab8', t: '#d9b27c', T: '#a8804e', a: '#c6ccd6', A: '#7d8796', z: '#4a5263', d: '#4fae3c', D: '#2f6e2a',
    L: '#c9e8a0', h: '#8a5a34', H: '#5b3a22', x: '#7a7a7a', X: '#555555', v: '#8a6a52', V: '#5e4636',
    M: '#c6ccd6', F: '#d0393e', C: '#4f7fe0', i: '#ffffff',
  };
  const OUT = [24, 16, 30];
  const cache = new Map();
  const urls = new WeakMap();
  const rgbMemo = {};
  const rgb = hex => rgbMemo[hex] || (rgbMemo[hex] = U.rgb(hex));
  const mul = (c, f) => [Math.min(255, Math.round(c[0] * f)), Math.min(255, Math.round(c[1] * f)), Math.min(255, Math.round(c[2] * f))];
  const darker = (hex, f) => { const c = mul(rgb(hex), f); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); };

  /* ---------- Construcción de sprites ---------- */
  function gridPixels(rows, pal) {
    const h = rows.length, w = Math.max(...rows.map(r => r.length));
    const px = new Array(w * h).fill(null);
    for (let y = 0; y < h; y++) for (let x = 0; x < rows[y].length; x++) {
      const ch = rows[y][x];
      if (ch === '.' || ch === ' ') continue;
      const col = pal[ch];
      if (col) px[y * w + x] = rgb(col);
    }
    return { w, h, px };
  }
  /* Píxeles originales de cada sprite, para generar su versión de doble resolución */
  const rawMap = new WeakMap();
  const genMap = new WeakMap();
  const hiCache = new WeakMap();
  const colKey = c => c ? (c[0] << 16 | c[1] << 8 | c[2]) : -1;
  const keyCol = k => [k >> 16 & 255, k >> 8 & 255, k & 255];
  /* Doble resolución: Scale2x (EPX) suaviza siluetas y diagonales, luego sombreado con luz
     desde arriba a la izquierda y contorno fino coloreado según el borde */
  function hiBuild(r) {
    const { w, h, opts } = r;
    const src = new Int32Array(w * h);
    for (let i = 0; i < w * h; i++) src[i] = colKey(r.px[i]);
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? -1 : src[y * w + x];
    const W2 = w * 2, H2 = h * 2, dst = new Int32Array(W2 * H2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const P = at(x, y), A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), E = at(x, y + 1);
      const o = y * 2 * W2 + x * 2;
      dst[o] = C === A && C !== E && A !== B ? A : P;
      dst[o + 1] = A === B && A !== C && B !== E ? B : P;
      dst[o + W2] = E === C && E !== B && C !== A ? C : P;
      dst[o + W2 + 1] = B === E && B !== A && E !== C ? E : P;
    }
    const OW = W2 + 2, OH = H2 + 2;
    const cv = document.createElement('canvas'); cv.width = OW; cv.height = OH;
    const x2 = cv.getContext('2d');
    const img = x2.createImageData(OW, OH), d = img.data;
    const a = Math.round(255 * (opts.alpha == null ? 1 : opts.alpha));
    const op = (x, y) => x >= 0 && y >= 0 && x < W2 && y < H2 && dst[y * W2 + x] >= 0;
    const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const put = (x, y, c) => { const o = ((y + 1) * OW + x + 1) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = a; };
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      const k = dst[y * W2 + x];
      if (k < 0) continue;
      let f = 1;
      if (opts.shade !== false) {
        const up = op(x, y - 1), dn = op(x, y + 1), lf = op(x - 1, y), rt = op(x + 1, y);
        if (!up) f = 1.17;
        else if (!dn) f = 0.7;
        else if (!lf) f = 1.07;
        else if (!rt) f = 0.84;
        else if (!op(x, y + 2)) f = 0.86;
        else if (!op(x, y - 2)) f = 1.06;
        // volumen: un poco más oscuro hacia abajo, con tramado ordenado
        else if ((y / H2) * 16 > 9 + BAY[(x & 3) + (y & 3) * 4] * 0.45) f = 0.94;
      }
      put(x, y, f === 1 ? keyCol(k) : mul(keyCol(k), f));
    }
    if (opts.outline !== false) {
      for (let y = -1; y <= H2; y++) for (let x = -1; x <= W2; x++) {
        if (op(x, y)) continue;
        let nb = -1, below = false;
        if (op(x, y - 1)) { nb = dst[(y - 1) * W2 + x]; below = true; }
        else if (op(x - 1, y)) nb = dst[y * W2 + x - 1];
        else if (op(x + 1, y)) nb = dst[y * W2 + x + 1];
        else if (op(x, y + 1)) nb = dst[(y + 1) * W2 + x];
        if (nb < 0) continue;
        const c = keyCol(nb), m = below ? 0.18 : 0.34;
        put(x, y, [Math.round(OUT[0] * (1 - m) + c[0] * m * 0.5), Math.round(OUT[1] * (1 - m) + c[1] * m * 0.5), Math.round(OUT[2] * (1 - m) + c[2] * m * 0.5)]);
      }
    }
    x2.putImageData(img, 0, 0);
    return cv;
  }
  /* Versión de doble resolución de cualquier lienzo de sprite */
  function hi(cv) {
    let h = hiCache.get(cv);
    if (h) return h;
    const r = rawMap.get(cv), g = genMap.get(cv);
    if (r) h = hiBuild(r);
    else if (g) h = g();
    else {
      h = document.createElement('canvas'); h.width = cv.width * 2; h.height = cv.height * 2;
      const x = h.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(cv, 0, 0, h.width, h.height);
    }
    hiCache.set(cv, h);
    return h;
  }
  function finish(px, w, h, opts) {
    opts = opts || {};
    const raw = { px: px.slice(), w, h, opts };
    if (opts.shade !== false) {
      const op = px.map(Boolean);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!op[i]) continue;
        const above = y > 0 && op[i - w], below = y < h - 1 && op[i + w];
        if (!below) px[i] = mul(px[i], 0.76);
        else if (!above) px[i] = mul(px[i], 1.13);
      }
    }
    const W2 = w + 2, H2 = h + 2;
    const cv = document.createElement('canvas'); cv.width = W2; cv.height = H2;
    const x = cv.getContext('2d');
    const img = x.createImageData(W2, H2);
    const a = Math.round(255 * (opts.alpha == null ? 1 : opts.alpha));
    const at = (xx, yy) => xx >= 0 && yy >= 0 && xx < w && yy < h && px[yy * w + xx];
    for (let yy = 0; yy < H2; yy++) for (let xx = 0; xx < W2; xx++) {
      const sx = xx - 1, sy = yy - 1, o = (yy * W2 + xx) * 4;
      const c = at(sx, sy);
      if (c) { img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = a; }
      else if (opts.outline !== false && (at(sx - 1, sy) || at(sx + 1, sy) || at(sx, sy - 1) || at(sx, sy + 1))) {
        img.data[o] = OUT[0]; img.data[o + 1] = OUT[1]; img.data[o + 2] = OUT[2]; img.data[o + 3] = a;
      }
    }
    x.putImageData(img, 0, 0);
    rawMap.set(cv, raw);
    return cv;
  }
  function memo(key, fn) {
    let c = cache.get(key);
    if (!c) { c = fn(); cache.set(key, c); }
    return c;
  }
  function spr(name, over, key) {
    return memo('s|' + name + '|' + (key || ''), () => {
      const def = SPR[name];
      if (!def) return fromEmoji('❓', 16);
      const g = gridPixels(def.rows, Object.assign({}, BASE, def.pal || {}, over || {}));
      return finish(g.px, g.w, g.h, def);
    });
  }
  function fromEmoji(ch, size) {
    return memo('e|' + ch + '|' + size, () => {
      const S = size * 4;
      const c = document.createElement('canvas'); c.width = c.height = S;
      const x = c.getContext('2d');
      x.font = `${Math.round(S * 0.86)}px ${U.EMOJI_FONT}`;
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(ch, S / 2, S / 2 + S * 0.06);
      const c2 = document.createElement('canvas'); c2.width = c2.height = size;
      const x2 = c2.getContext('2d');
      x2.imageSmoothingEnabled = true; x2.imageSmoothingQuality = 'high';
      x2.drawImage(c, 0, 0, size, size);
      const d = x2.getImageData(0, 0, size, size).data;
      const q = v => Math.min(255, Math.round(v / 20) * 20);
      const px = new Array(size * size).fill(null);
      for (let i = 0; i < size * size; i++) {
        if (d[i * 4 + 3] < 120) continue;
        const al = d[i * 4 + 3] / 255;
        px[i] = [q(d[i * 4] / al), q(d[i * 4 + 1] / al), q(d[i * 4 + 2] / al)];
      }
      return finish(px, size, size, { shade: false });
    });
  }

  /* ---------- Sprites concretos ---------- */
  const CR_MAP = {
    dragon_verde: ['dragon', {}],
    dragon_rojo: ['dragon', { d: '#cf3b3b', D: '#74202a', L: '#f5c27a', y: '#ffd76a' }],
  };
  function creature(cid) {
    const m = CR_MAP[cid];
    if (m) return spr(m[0], m[1], cid);
    if (SPR[cid]) return spr(cid);
    return fromEmoji(D.CR[cid].emoji, 16);
  }
  const HORSE = ['#e8e2d6', '#8a5a34', '#d9d0c0', '#3a3440', '#5a2626', '#9a6a3c'];
  const HAIR = ['#5b3a22', '#f5d442', '#c4772e', '#2a2030', '#d8d8d8', '#8c1f2b'];
  function heroMap(h) {
    const fc = D.FACTIONS[h.fac].color, own = Game.ownerColor(h.owner), hc = HORSE[h.fac];
    const over = {
      F: own, C: fc, D: darker(fc, 0.7), h: hc, H: darker(hc, 0.7),
      M: h.cls === 0 ? '#c6ccd6' : darker(fc, 0.55),
    };
    return spr(h.cls === 0 ? 'hero_might' : 'hero_magic', over, h.fac + '|' + h.owner);
  }
  function portrait(h) {
    let hs = 0;
    for (const ch of h.name) hs = (hs * 31 + ch.charCodeAt(0)) >>> 0;
    const name = 'pt_' + (h.cls === 0 ? 'might' : 'magic') + '_' + (h.fem ? 'f' : 'm');
    return spr(name, { C: D.FACTIONS[h.fac].color, H: HAIR[hs % HAIR.length], B: HAIR[hs % HAIR.length] }, h.fac + '|' + hs);
  }
  function artifact(id) { return SPR['art_' + id] ? spr('art_' + id) : fromEmoji(D.ARTIFACTS[id].icon, 14); }
  function spell(sp) { return SPR['sp_' + sp] ? spr('sp_' + sp) : fromEmoji(D.SPELLS[sp].icon, 12); }
  function stat(k) { return spr('stat_' + k); }
  function building(bid) { return SPR['bld_' + bid] ? spr('bld_' + bid) : fromEmoji(D.BUILDINGS[bid].icon || '⭐', 14); }
  function shadow(w, h) {
    return memo('sh|' + w + '|' + h, () => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      genMap.set(c, () => shadow(w * 2, h * 2));
      const x = c.getContext('2d'); const img = x.createImageData(w, h);
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        const dx = (xx + 0.5 - w / 2) / (w / 2), dy = (yy + 0.5 - h / 2) / (h / 2);
        if (dx * dx + dy * dy <= 1) img.data[(yy * w + xx) * 4 + 3] = 80;
      }
      x.putImageData(img, 0, 0);
      return c;
    });
  }
  function ring(w, h, color) {
    return memo('ri|' + w + '|' + h + '|' + color, () => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      genMap.set(c, () => ring(w * 2, h * 2, color));
      const x = c.getContext('2d'); const img = x.createImageData(w, h);
      const [r, g, b] = rgb(color);
      const inside = (xx, yy) => { const dx = (xx + 0.5 - w / 2) / (w / 2), dy = (yy + 0.5 - h / 2) / (h / 2); return dx * dx + dy * dy <= 1; };
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        if (!inside(xx, yy)) continue;
        if (!inside(xx - 1, yy) || !inside(xx + 1, yy) || !inside(xx, yy - 1) || !inside(xx, yy + 1)) {
          const o = (yy * w + xx) * 4; img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
        }
      }
      x.putImageData(img, 0, 0);
      return c;
    });
  }
  /* Variante con un halo de color alrededor de la silueta (selección, objetivo) */
  const glowCache = new WeakMap();
  function glow(cv, color) {
    let m = glowCache.get(cv);
    if (!m) { m = {}; glowCache.set(cv, m); }
    if (m[color]) return m[color];
    const w = cv.width, h = cv.height;
    const src = cv.getContext('2d').getImageData(0, 0, w, h).data;
    const c = document.createElement('canvas'); c.width = w + 2; c.height = h + 2;
    const x = c.getContext('2d'); const img = x.createImageData(w + 2, h + 2);
    const [r, g, b] = rgb(color);
    const op = (xx, yy) => xx >= 0 && yy >= 0 && xx < w && yy < h && src[(yy * w + xx) * 4 + 3] > 0;
    for (let yy = 0; yy < h + 2; yy++) for (let xx = 0; xx < w + 2; xx++) {
      const sx = xx - 1, sy = yy - 1;
      if (!op(sx, sy) && (op(sx - 1, sy) || op(sx + 1, sy) || op(sx, sy - 1) || op(sx, sy + 1))) {
        const o = (yy * (w + 2) + xx) * 4; img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
      }
    }
    x.putImageData(img, 0, 0);
    x.drawImage(cv, 1, 1);
    m[color] = c;
    return c;
  }

  /* Variante teñida de un color (objetivo de un ataque) */
  const tintCache = new WeakMap();
  function tint(cv, color, a) {
    let m = tintCache.get(cv);
    if (!m) { m = {}; tintCache.set(cv, m); }
    const key = color + a;
    if (m[key]) return m[key];
    const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
    const x = c.getContext('2d');
    x.drawImage(cv, 0, 0);
    x.globalCompositeOperation = 'source-atop'; x.globalAlpha = a; x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    m[key] = c;
    return c;
  }

  /* ---------- Dibujo ---------- */
  function draw(ctx, cv, x, y, s, o) {
    o = o || {};
    const w = cv.width * s, h = cv.height * s;
    const dx = Math.round(x - w / 2), dy = Math.round(o.center ? y - h / 2 : y - h);
    ctx.imageSmoothingEnabled = false;
    if (o.alpha != null) ctx.globalAlpha = o.alpha;
    if (o.flip) { ctx.save(); ctx.translate(dx + w, dy); ctx.scale(-1, 1); ctx.drawImage(cv, 0, 0, w, h); ctx.restore(); }
    else ctx.drawImage(cv, dx, dy, w, h);
    if (o.alpha != null) ctx.globalAlpha = 1;
  }
  function url(cv) {
    let u = urls.get(cv);
    if (!u) { u = cv.toDataURL(); urls.set(cv, u); }
    return u;
  }
  /* Recorta los bordes transparentes (para iconos de interfaz) */
  const trimCache = new WeakMap();
  function trim(cv) {
    let t = trimCache.get(cv);
    if (t) return t;
    const w = cv.width, h = cv.height, d = cv.getContext('2d').getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x1 < 0) { trimCache.set(cv, cv); return cv; }
    t = document.createElement('canvas'); t.width = x1 - x0 + 1; t.height = y1 - y0 + 1;
    t.getContext('2d').drawImage(cv, -x0, -y0);
    if (rawMap.has(cv) || genMap.has(cv)) genMap.set(t, () => trim(hi(cv)));
    trimCache.set(cv, t);
    return t;
  }
  /* En la interfaz, las escalas pares usan la versión de doble resolución */
  function img(cv, s, cls) {
    if (s >= 2 && s % 2 === 0) { cv = hi(cv); s /= 2; }
    return `<img class="px ${cls || ''}" src="${url(cv)}" width="${cv.width * s}" height="${cv.height * s}" alt="">`;
  }

  /* ---------- Fuente de números en píxeles (3×5) ---------- */
  const FONT = {
    '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['111', '001', '111', '100', '111'],
    '3': ['111', '001', '011', '001', '111'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
    '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'], '8': ['111', '101', '111', '101', '111'],
    '9': ['111', '101', '111', '001', '111'], '+': ['000', '010', '111', '010', '000'], '-': ['000', '000', '111', '000', '000'],
    '(': ['01', '10', '10', '10', '01'], ')': ['10', '01', '01', '01', '10'], ' ': ['0', '0', '0', '0', '0'],
    '/': ['001', '001', '010', '100', '100'], '†': ['010', '111', '010', '010', '010'], '.': ['0', '0', '0', '0', '1'],
  };
  function textWidth(str, s) {
    let w = 0;
    for (const ch of str) w += ((FONT[ch] || FONT[' '])[0].length + 1) * s;
    return Math.max(0, w - s);
  }
  function text(ctx, str, x, y, s, color, outline) {
    const pass = (ox, oy, col) => {
      ctx.fillStyle = col;
      let cx = x;
      for (const ch of str) {
        const g = FONT[ch] || FONT[' '];
        for (let r = 0; r < 5; r++) for (let c = 0; c < g[r].length; c++) if (g[r][c] === '1') ctx.fillRect(cx + c * s + ox, y + r * s + oy, s, s);
        cx += (g[0].length + 1) * s;
      }
    };
    if (outline) for (const [ox, oy] of [[-s, 0], [s, 0], [0, -s], [0, s], [-s, -s], [s, s], [-s, s], [s, -s]]) pass(ox, oy, outline);
    pass(0, 0, color);
  }

  /* ---------- Terreno ---------- */
  function hash(x, y, s) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, y, sc, s) {
    const gx = x / sc, gy = y / sc, x0 = Math.floor(gx), y0 = Math.floor(gy);
    let fx = gx - x0, fy = gy - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  const TPAL = [
    ['#3c7a2c', '#468a32', '#509b39', '#5cab41'],
    ['#5e432b', '#6b4d31', '#795a3a', '#876645'],
    ['#c4a55c', '#d0b36a', '#dbc078', '#e5cc88'],
    ['#c0cfdd', '#d2dde8', '#e1eaf2', '#edf3f8'],
    ['#2a4428', '#33502f', '#3b5b36', '#45663e'],
    ['#2e1d1b', '#392421', '#452e29', '#513730'],
    ['#24507e', '#29598b', '#2e6499', '#3470a8'],
  ].map(a => a.map(rgb));
  const ACC = {
    0: { light: rgb('#78c450'), flowers: ['#f5e05a', '#ffffff', '#e886c0'].map(rgb) },
    1: { light: rgb('#a8906a'), dark: rgb('#4a3422') },
    2: { light: rgb('#efdba0'), dark: rgb('#b0924e') },
    3: { light: rgb('#ffffff'), dark: rgb('#a9bed3') },
    4: { light: rgb('#7c9a4e'), dark: rgb('#1f3836'), water: rgb('#2e5450') },
    5: { light: rgb('#f5a83a'), dark: rgb('#e0642a') },
    6: { light: rgb('#7fb2e2'), dark: rgb('#b9d8f2') },
  };
  function tcolor(t, x, y, res) {
    let n;
    const X = x / (res || 1), Y = y / (res || 1);
    if (t === 6) n = vnoise(X / 2.5, Y, 5, 61) * 0.6 + vnoise(X, Y, 11, 62) * 0.3 + hash(x, y, 63) * 0.1;
    else n = vnoise(X, Y, 9, t * 7 + 1) * 0.5 + vnoise(X, Y, 4, t * 7 + 2) * 0.28 + vnoise(x, y, 2.2, t * 7 + 3) * 0.1 + hash(x, y, t) * 0.12;
    const i = n < 0.4 ? 0 : n < 0.5 ? 1 : n < 0.6 ? 2 : 3;
    return TPAL[t][i];
  }
  /* Pinta en un ImageData el terreno dado por tAt(x,y) con detalles; devuelve la máscara de terrenos */
  function paintTerrain(img, w, h, tAt, seed, res) {
    res = res || 1;
    const d = img.data;
    const tb = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) tb[y * w + x] = tAt(x, y);
    const put = (x, y, c) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const o = (y * w + x) * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, tcolor(tb[y * w + x], x, y, res));
    const same = (x, y, t) => x >= 0 && y >= 0 && x < w && y < h && tb[y * w + x] === t;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tb[y * w + x], r = hash(x, y, seed + 5) * res, r2 = hash(x, y, seed + 6);
      const A = ACC[t];
      switch (t) {
        case 0:
          if (r < 0.014 && same(x - 1, y + 1, t) && same(x + 1, y + 1, t)) { put(x, y, A.light); put(x - 1, y + 1, A.light); put(x + 1, y + 1, A.light); }
          else if (r < 0.017) { put(x, y, A.flowers[Math.floor(r2 * 3)]); }
          // briznas de hierba que aprovechan la resolución doble
          else if (res > 1 && r < 0.05 && same(x, y - 1, t)) { put(x, y, A.light); if (r2 < 0.5) put(x, y - 1, A.light); }
          break;
        case 1:
          if (r < 0.012 && same(x + 1, y, t)) { put(x, y, A.light); put(x + 1, y, A.light); put(x, y + 1, A.dark); put(x + 1, y + 1, A.dark); }
          break;
        case 2:
          if (r < 0.006) for (let k = 0; k < 4; k++) if (same(x + k, y, t)) put(x + k, y - (k === 1 || k === 2 ? 1 : 0), A.light);
          if (r2 < 0.004) put(x, y, A.dark);
          break;
        case 3:
          if (r < 0.006) put(x, y, A.light);
          else if (r < 0.012 && same(x + 1, y, t)) { put(x, y, A.dark); put(x + 1, y, A.dark); }
          break;
        case 4:
          if (r < 0.004) for (let dy = 0; dy < 2; dy++) for (let dx = -2; dx <= 2; dx++) if (same(x + dx, y + dy, t) && !(dy === 1 && Math.abs(dx) === 2)) put(x + dx, y + dy, dx === -1 && dy === 0 ? A.water : A.dark);
          else if (r < 0.012 && same(x, y - 2, t)) { put(x, y, A.light); put(x, y - 1, A.light); put(x, y - 2, A.light); }
          break;
        case 5:
          if (r < 0.006) {
            let cx = x, cy = y;
            for (let k = 0; k < 6; k++) { if (same(cx, cy, t)) put(cx, cy, k % 2 ? A.dark : A.light); cx += hash(cx, cy, k) < 0.5 ? 1 : 0; cy += hash(cy, cx, k + 3) < 0.5 ? 1 : -1; }
          } else if (r < 0.009) put(x, y, A.dark);
          break;
        case 6:
          if (r < 0.01 && same(x + 2, y, t)) { put(x, y, A.light); put(x + 1, y, A.light); put(x + 2, y, A.light); }
          else if (r < 0.012) put(x, y, A.dark);
          break;
      }
    }
    // orillas: espuma en el agua y tierra mojada junto a ella
    const foam = rgb('#cfe6f5');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tb[y * w + x];
      let near = false;
      for (const [dx, dy] of U.DIRS4) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        if ((tb[yy * w + xx] === 6) !== (t === 6)) { near = true; break; }
      }
      if (!near) continue;
      if (t === 6) put(x, y, foam);
      else { const o = (y * w + x) * 4; d[o] *= 0.72; d[o + 1] *= 0.72; d[o + 2] *= 0.72; }
    }
    return tb;
  }

  /* ---------- Castillos procedurales ---------- */
  function grid(w, h) {
    const g = { w, h, px: new Array(w * h).fill(null) };
    g.set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < w && y < h) g.px[y * w + x] = typeof c === 'string' ? rgb(c) : c; };
    g.rect = (x, y, ww, hh, c) => { for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) g.set(x + i, y + j, c); };
    g.roof = (x, base, ww, hh, c, c2) => {
      for (let j = 0; j < hh; j++) {
        const half = (ww / 2) * (j + 1) / hh;
        const cx = x + ww / 2;
        for (let i = Math.floor(cx - half); i < Math.ceil(cx + half); i++) g.set(i, base - hh + j, i < cx ? c : (c2 || c));
      }
    };
    g.dome = (x, base, ww, c, c2) => {
      const r = ww / 2, cx = x + r;
      for (let j = 0; j < r; j++) for (let i = 0; i < ww; i++) {
        const dx = i + 0.5 - r, dy = r - j - 0.5;
        if (dx * dx + dy * dy <= r * r) g.set(x + i, base - r + j, dx < 0 ? c : (c2 || c));
      }
    };
    g.bricks = (x, y, ww, hh, c, c2) => {
      g.rect(x, y, ww, hh, c);
      for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) {
        if (j % 3 === 2 || ((i + (Math.floor(j / 3) % 2) * 2) % 4 === 0 && j % 3 !== 2)) { if (hash(x + i, y + j, 9) < 0.55) g.set(x + i, y + j, c2); }
      }
      for (let j = 0; j < hh; j++) g.set(x + ww - 1, y + j, c2);
    };
    g.crenels = (x, y, ww, c) => { for (let i = 0; i < ww; i += 3) { g.set(x + i, y, c); g.set(x + i + 1, y, c); } };
    g.flag = (x, y, c) => {
      for (let j = 0; j < 7; j++) g.set(x, y - j, '#3b2a1f');
      // segunda fase de la animación: la bandera ondea
      if (flagPhase) { g.rect(x + 1, y - 6, 2, 2, c); g.rect(x + 3, y - 5, 2, 2, c); g.set(x + 5, y - 5, c); g.set(x + 1, y - 4, c); }
      else { g.rect(x + 1, y - 6, 4, 2, c); g.rect(x + 1, y - 4, 2, 1, c); g.set(x + 5, y - 6, c); }
    };
    g.door = (cx, base, ww, hh, c, frame) => {
      for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) {
        const top = j < ww / 2 && Math.hypot(i + 0.5 - ww / 2, ww / 2 - j - 0.5) > ww / 2;
        if (!top) g.set(cx - ww / 2 + i, base - hh + j, c);
      }
      if (frame) for (let j = 0; j < hh; j++) { g.set(cx - ww / 2 - 1, base - hh + j, frame); g.set(cx + ww / 2, base - hh + j, frame); }
    };
    g.win = (x, y, c) => { g.set(x, y, c); g.set(x, y + 1, c); };
    g.blit = (name, ox, oy, over) => {
      const def = SPR[name];
      const gg = gridPixels(def.rows, Object.assign({}, BASE, def.pal || {}, over || {}));
      for (let j = 0; j < gg.h; j++) for (let i = 0; i < gg.w; i++) { const c = gg.px[j * gg.w + i]; if (c) g.set(ox + i, oy + j, c); }
    };
    return g;
  }
  const CASTLES = [
    // Alianza del Alba: piedra clara y tejados azules
    (g, own) => {
      const st = '#bdb8ae', sd = '#8f8a82', rf = '#3d62c4', rd = '#28449a';
      g.bricks(5, 20, 30, 13, st, sd); g.crenels(5, 19, 30, st);
      g.bricks(1, 12, 8, 21, st, sd); g.bricks(31, 12, 8, 21, st, sd);
      g.roof(0, 12, 10, 8, rf, rd); g.roof(30, 12, 10, 8, rf, rd);
      g.bricks(14, 7, 12, 26, st, sd); g.roof(13, 7, 14, 9, rf, rd);
      g.win(4, 16, '#2b2620'); g.win(34, 16, '#2b2620'); g.win(17, 12, '#ffe08a'); g.win(22, 12, '#ffe08a');
      g.door(20, 33, 6, 8, '#2b2014', '#6b4a2a');
      g.rect(18, 20, 4, 3, '#e2bd4f');
      g.flag(20, 0, own); g.flag(5, 4, own); g.flag(35, 4, own);
    },
    // Bosque Esmeralda: madera y copas de árbol
    (g, own) => {
      const wd = '#8a5a34', wdd = '#64401f', lf = '#3e8a3a', lfd = '#2a6a2a';
      g.rect(17, 6, 6, 27, '#6b4a2a');
      for (let j = 0; j < 14; j++) for (let i = 0; i < 34; i++) {
        const dx = (i - 17) / 17, dy = (j - 7) / 7.5;
        if (dx * dx + dy * dy < 1 - hash(i, j, 3) * 0.25) g.set(3 + i, j, hash(i, j, 4) < 0.25 ? '#5cab41' : (dx > 0.2 ? lfd : lf));
      }
      g.rect(4, 20, 32, 13, wd);
      for (let i = 0; i < 32; i += 3) for (let j = 0; j < 13; j++) g.set(4 + i, 20 + j, wdd);
      g.rect(2, 14, 8, 19, wd); g.rect(30, 14, 8, 19, wd);
      g.dome(1, 15, 10, lf, lfd); g.dome(29, 15, 10, lf, lfd);
      g.win(5, 18, '#ffe08a'); g.win(33, 18, '#ffe08a');
      g.door(20, 33, 6, 9, '#2b2014', '#4fb35a');
      g.flag(20, 0, own); g.flag(5, 8, own); g.flag(34, 8, own);
    },
    // Torre Arcana: mármol, cúpulas y cristal
    (g, own) => {
      const mb = '#e4e7ee', md = '#b4bac8', dm = '#4f7fe0', dd = '#2f58b0';
      g.bricks(6, 24, 28, 9, mb, md); g.crenels(6, 23, 28, mb);
      g.bricks(5, 16, 7, 17, mb, md); g.bricks(28, 16, 7, 17, mb, md);
      g.dome(4, 16, 9, dm, dd); g.dome(27, 16, 9, dm, dd);
      g.bricks(16, 6, 8, 27, mb, md); g.dome(15, 7, 10, dm, dd);
      g.set(20, 0, '#e6fbff'); g.rect(19, 1, 3, 2, '#7fd4f0');
      g.win(19, 10, '#7fd4f0'); g.win(19, 15, '#7fd4f0'); g.win(19, 20, '#7fd4f0'); g.win(8, 19, '#7fd4f0'); g.win(31, 19, '#7fd4f0');
      g.door(20, 33, 6, 7, '#22283a', '#7fd4f0');
      g.flag(8, 9, own); g.flag(31, 9, own);
    },
    // Necrópolis: piedra oscura y agujas
    (g, own) => {
      const st = '#4f4860', sd = '#363044', rf = '#3a2550', rd = '#271838', gw = '#7dff8a';
      g.bricks(4, 20, 32, 13, st, sd); g.crenels(4, 19, 32, st);
      g.bricks(2, 11, 7, 22, st, sd); g.bricks(31, 11, 7, 22, st, sd);
      g.roof(2, 11, 7, 11, rf, rd); g.roof(31, 11, 7, 11, rf, rd);
      g.bricks(15, 9, 10, 24, st, sd); g.roof(15, 9, 10, 9, rf, rd);
      g.win(5, 15, gw); g.win(34, 15, gw); g.win(18, 13, gw); g.win(21, 13, gw);
      g.door(20, 33, 6, 8, '#120e18', '#6d6680');
      g.rect(19, 21, 3, 2, '#e8e2cf'); g.set(19, 21, '#120e18'); g.set(21, 21, '#120e18');
      g.flag(20, 0, own); g.flag(5, 0, own); g.flag(34, 0, own);
    },
    // Abismo: obsidiana y lava
    (g, own) => {
      const st = '#2f2529', sd = '#1d1619', hr = '#7a1f1f', lv = '#ef7d2a';
      g.bricks(4, 19, 32, 13, st, sd);
      g.bricks(2, 12, 7, 20, st, sd); g.bricks(31, 12, 7, 20, st, sd);
      g.roof(2, 12, 7, 9, hr, '#4e1414'); g.roof(31, 12, 7, 9, hr, '#4e1414');
      g.bricks(15, 8, 10, 24, st, sd);
      for (let j = 0; j < 7; j++) { g.set(14 - Math.floor(j / 2), 8 - j, hr); g.set(25 + Math.floor(j / 2), 8 - j, hr); }
      g.win(5, 16, lv); g.win(34, 16, lv); g.win(18, 12, '#ff5a2a'); g.win(21, 12, '#ff5a2a'); g.win(18, 22, lv); g.win(21, 22, lv);
      g.door(20, 32, 6, 8, '#3a0d08', '#ff5a2a');
      g.rect(0, 32, 40, 2, lv);
      for (let i = 0; i < 40; i += 5) g.set(i + 2, 32, '#ffd23a');
      g.flag(20, 1, own); g.flag(5, 3, own); g.flag(34, 3, own);
    },
    // Clanes Salvajes: empalizada y cabañas
    (g, own) => {
      const wd = '#9a6a3c', wdd = '#704a26', st = '#d6b45a', sd = '#a8853a';
      g.roof(5, 18, 14, 10, st, sd); g.rect(7, 18, 10, 6, '#7a5230');
      g.roof(21, 16, 16, 12, st, sd); g.rect(23, 16, 12, 8, '#7a5230');
      for (let i = 1; i < 39; i += 2) {
        const top = 19 + (i % 4 === 1 ? 0 : 1);
        g.rect(i, top, 2, 34 - top, i % 4 === 1 ? wd : wdd);
        g.set(i, top - 1, wd);
      }
      g.rect(16, 24, 8, 10, '#2b2014');
      for (let j = 0; j < 8; j++) { g.set(16 + j, 26 + j / 2, '#8a5a34'); g.set(23 - j, 26 + j / 2, '#8a5a34'); }
      g.rect(36, 11, 2, 12, '#5b3a22'); g.rect(35, 9, 4, 3, '#e8e2cf'); g.set(36, 10, '#1b1426'); g.set(37, 10, '#1b1426');
      g.flag(12, 6, own); g.flag(29, 2, own);
    },
  ];
  function castle(fac, owner, ph) {
    return memo('c|' + fac + '|' + owner + '|' + (ph || 0), () => {
      flagPhase = ph || 0;
      const g = grid(40, 34);
      CASTLES[fac](g, Game.ownerColor(owner));
      return finish(g.px, g.w, g.h, { shade: false });
    });
  }
  function mine(kind, owner, ph) {
    return memo('m|' + kind + '|' + owner + '|' + (ph || 0), () => {
      flagPhase = ph || 0;
      const g = grid(30, 22);
      const own = owner >= 0 ? Game.ownerColor(owner) : null;
      if (kind === 'wood') {
        g.rect(3, 9, 16, 12, '#8a5a34');
        for (let j = 9; j < 21; j += 2) g.rect(3, j, 16, 1, '#6e4626');
        g.roof(1, 9, 20, 7, '#6b3a22', '#4e2a18');
        g.door(11, 21, 4, 6, '#2b2014');
        for (let a = 0; a < 6.28; a += 0.4) g.set(22 + Math.cos(a) * 3, 6 + Math.sin(a) * 3, '#c6ccd6');
        g.rect(21, 5, 3, 3, '#7d8796');
        g.blit('res_wood', 14, 6);
      } else {
        const rock = { crystal: ['#6a5a7a', '#4e4260'], sulfur: ['#8a7a42', '#665a2c'], gems: ['#5e6e5c', '#435242'], mercury: ['#6c7282', '#4c5262'] }[kind] || ['#7e7266', '#5a5048'];
        for (let j = 0; j < 16; j++) for (let i = 0; i < 26; i++) {
          const dx = (i - 13) / 13, dy = (j - 16) / 15;
          if (dx * dx + dy * dy <= 1) g.set(2 + i, 5 + j, i > 14 + j * 0.2 ? rock[1] : rock[0]);
        }
        g.door(15, 21, 7, 9, '#120c08');
        for (let j = 12; j < 21; j++) { g.set(11, j, '#8a5a34'); g.set(18, j, '#8a5a34'); }
        g.rect(11, 12, 8, 1, '#8a5a34');
        g.blit('res_' + kind, 16, 6);
      }
      if (own) g.flag(24, 7, own);
      return finish(g.px, g.w, g.h, { shade: false });
    });
  }

  /* ---------- Animación ligera ----------
     Cada sprite tiene un segundo fotograma de "respiración": la parte de arriba baja un píxel
     (en los voladores, todo el cuerpo). Las banderas ondean con una segunda fase. */
  let animOn = true, flagPhase = 0;
  const frameCache = new WeakMap();
  function frameOf(cv, split) {
    let m = frameCache.get(cv);
    if (!m) { m = {}; frameCache.set(cv, m); }
    if (m[split]) return m[split];
    const r = rawMap.get(cv);
    if (!r) return (m[split] = cv);
    const { w, h } = r, px = r.px.slice();
    const sp = Math.max(2, Math.min(h, Math.round(h * split)));
    for (let y = sp - 1; y >= 1; y--) for (let x = 0; x < w; x++) px[y * w + x] = r.px[(y - 1) * w + x];
    for (let x = 0; x < w; x++) px[x] = null;
    return (m[split] = finish(px, w, h, r.opts));
  }
  /* Fotograma que toca ahora; seed desfasa cada elemento para que no se muevan todos a la vez */
  function phase(seed, period) {
    if (!animOn) return 0;
    return (Math.floor(performance.now() / period) + ((seed * 7) >>> 0)) & 1;
  }
  function breath(cv, seed, split, period) {
    return phase(seed, period || 650) ? frameOf(cv, split || 0.6) : cv;
  }
  function setAnim(v) { animOn = !!v; }

  /* Cursor del mapa: flecha dorada con un distintivo de la acción en la esquina (CSS cursor) */
  const curMemo = {};
  function cursor(badge, fallback) {
    const key = badge || '-';
    if (curMemo[key]) return curMemo[key];
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
    const ar = spr('cur_arrow');
    x.drawImage(ar, 0, 0, ar.width * 2, ar.height * 2);
    if (badge) {
      const b = trim(spr(badge)), s = Math.max(b.width, b.height) * 2 <= 18 ? 2 : 1;
      x.drawImage(b, 32 - b.width * s, 32 - b.height * s, b.width * s, b.height * s);
    }
    return (curMemo[key] = `url(${c.toDataURL()}) 2 2, ${fallback || 'pointer'}`);
  }

  return {
    cursor, breath, phase, setAnim, get animOn() { return animOn; },
    BASE, rgb, hash, vnoise, tcolor, paintTerrain, spr, fromEmoji, creature, heroMap, portrait, artifact,
    castle, mine, shadow, ring, glow, tint, hi, draw, url, img, text, textWidth, darker,
    crImg: (cid, s, cls) => img(creature(cid), s || 2, cls),
    resImg: (r, s) => img(trim(spr('res_' + r)), s || 2, 'res'),
    resIcon: r => img(trim(spr('ri_' + r)), 2, 'ri'),
    artImg: (id, s) => img(trim(artifact(id)), s || 2),
    spell, stat, building,
    spellImg: (sp, s) => img(trim(spell(sp)), s || 2, 'ic'),
    statImg: (k, s) => img(trim(stat(k)), s || 2, 'ic'),
    bldImg: (bid, s) => img(trim(building(bid)), s || 3),
    uiImg: (name, s) => img(trim(spr(name)), s || 2, 'ic'),
    trim,
    ptImg: (h, s, cls) => img(portrait(h), s || 3, cls),
    clear() { cache.clear(); },
  };
})();
