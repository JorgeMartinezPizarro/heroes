'use strict';
/* Servidor de Reinos y Héroes.
   Un solo proceso de Node sin dependencias: sirve el juego (index.html, css/ y js/), guarda las partidas
   de cada navegador y coordina las partidas en línea entre amigos.

   Variables de entorno:
     PORT           puerto HTTP (8080; también vale como argumento: node server/server.js 5500)
     DATA_DIR       carpeta de datos (./data; en el contenedor, /data)
     ACCESS_KEY     clave opcional. Si se define, guardar partidas y crear partidas en línea la piden.
                    Los enlaces de invitación funcionan sin ella: llevan su propio código secreto.
     GAME_TTL_DAYS  días sin actividad tras los que se borra una partida en línea (120)
     ROOM_TTL_DAYS  días sin tocar tras los que se borra una partida que nunca llegó a empezar (30)

   Datos:
     DATA_DIR/saves/<navegador>/<id>.json   ficha de la partida guardada
     DATA_DIR/saves/<navegador>/<id>.gz     estado del juego comprimido
     DATA_DIR/games/<id>/meta.json          partida en línea: asientos, versión y a quién le toca
                                            (o, si aún no ha empezado, lobby: true con sus ajustes e invitaciones)
     DATA_DIR/games/<id>/state.gz           estado del juego comprimido */
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const PORT = +process.env.PORT || +process.argv[2] || 8080;
const ROOT = path.resolve(__dirname, '..');
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const ACCESS_KEY = process.env.ACCESS_KEY || '';
const TTL_DAYS = +process.env.GAME_TTL_DAYS || 120;
const MAX_BODY = 24 << 20;           // tamaño máximo de una partida sin comprimir
const MAX_AUTO = 12, MAX_MANUAL = 60, MAX_GAMES = 500;
const STATIC_DIRS = new Set(['css', 'js']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.woff2': 'font/woff2',
};
const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

/* ---------- Utilidades ---------- */
class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const fail = (status, msg, extra) => { throw new HttpError(status, msg, extra); };
const gzip = buf => new Promise((ok, ko) => zlib.gzip(buf, { level: 6 }, (e, r) => e ? ko(e) : ok(r)));
const gunzip = buf => new Promise((ok, ko) => zlib.gunzip(buf, { maxOutputLength: MAX_BODY }, (e, r) => e ? ko(e) : ok(r)));
const compressible = type => /^(text\/|application\/json|image\/svg)/.test(type || '');
const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
const rid = n => { const b = crypto.randomBytes(n); let s = ''; for (let i = 0; i < n; i++) s += ALNUM[b[i] % 36]; return s; };
const token = () => crypto.randomBytes(18).toString('base64url');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
/* Escribe primero en un temporal y lo renombra: un corte a mitad nunca deja un fichero a medias */
async function writeAtomic(file, data) {
  const tmp = `${file}.${rid(6)}.tmp`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}
/* Cola por clave: las escrituras de una misma partida o de un mismo navegador van de una en una */
const locks = new Map();
function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const run = prev.then(() => fn());
  const tail = run.catch(() => {});
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, tooBig = false;
    req.on('data', c => { size += c.length; if (size > MAX_BODY) tooBig = true; else chunks.push(c); });
    req.on('error', reject);
    req.on('end', async () => {
      if (tooBig) return reject(new HttpError(413, 'La partida es demasiado grande.'));
      let buf = Buffer.concat(chunks);
      if (/gzip/.test(req.headers['content-encoding'] || '')) {
        try { buf = await gunzip(buf); } catch (e) { return reject(new HttpError(400, 'Datos comprimidos no válidos.')); }
      }
      resolve(buf);
    });
  });
}
async function readJsonBody(req) {
  const buf = await readBody(req);
  try { return JSON.parse(buf.toString('utf8')); } catch (e) { return fail(400, 'JSON no válido.'); }
}
async function send(req, res, status, body, type, headers) {
  type = type || 'application/json; charset=utf-8';
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const h = Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, SEC, headers);
  if (buf.length > 1024 && compressible(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    buf = await gzip(buf);
    h['Content-Encoding'] = 'gzip';
    h.Vary = 'Accept-Encoding';
  }
  h['Content-Length'] = buf.length;
  res.writeHead(status, h);
  res.end(req.method === 'HEAD' ? undefined : buf);
}
const json = (req, res, status, obj, headers) => send(req, res, status, JSON.stringify(obj), null, headers);

/* ---------- Ficheros del juego ---------- */
const staticCache = new Map();
async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Método no permitido.');
  let rel;
  try { rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, ''); } catch (e) { fail(400, 'Ruta no válida.'); }
  const parts = rel.split('/');
  const ok = parts.every(p => p && p !== '.' && p !== '..' && !/[\\\0:]/.test(p))
    && ((parts.length === 1 && rel === 'index.html') || (parts.length >= 2 && STATIC_DIRS.has(parts[0])));
  if (!ok) fail(404, 'No encontrado.');
  const file = path.join(ROOT, ...parts);
  if (!file.startsWith(ROOT + path.sep)) fail(404, 'No encontrado.');
  let st;
  try { st = await fsp.stat(file); } catch (e) { st = null; }
  if (!st || !st.isFile()) fail(404, 'No encontrado.');
  const etag = `W/"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  // sin caché larga: al actualizar el contenedor los navegadores cogen el código nuevo (y un 304 si no ha cambiado)
  const h = Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' }, SEC);
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
  let ent = staticCache.get(file);
  if (!ent || ent.etag !== etag) {
    const raw = await fsp.readFile(file);
    ent = { etag, raw, gz: compressible(type) && raw.length > 1024 ? await gzip(raw) : null };
    staticCache.set(file, ent);
  }
  let buf = ent.raw;
  if (ent.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { buf = ent.gz; h['Content-Encoding'] = 'gzip'; }
  h['Content-Length'] = buf.length;
  res.writeHead(200, h);
  res.end(req.method === 'HEAD' ? undefined : buf);
}

/* ---------- Clave de acceso ---------- */
const KEY_HASH = ACCESS_KEY ? crypto.createHash('sha256').update('ryh:' + ACCESS_KEY).digest('hex') : '';
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { /* ignorar */ } }
  }
  return out;
}
function authorized(req) {
  if (!ACCESS_KEY) return true;
  const hk = req.headers['x-access-key'];
  if (hk && safeEq(hk, ACCESS_KEY)) return true;
  const c = cookies(req).ryh_key;
  return !!c && safeEq(c, KEY_HASH);
}
const needAuth = req => { if (!authorized(req)) fail(401, 'Hace falta la clave del servidor.'); };
async function login(req, res) {
  const b = await readJsonBody(req);
  if (!ACCESS_KEY) return json(req, res, 200, { ok: true });
  if (!b || !safeEq(String(b.key || ''), ACCESS_KEY)) {
    await new Promise(r => setTimeout(r, 600));   // frena los intentos a ciegas
    fail(403, 'Clave incorrecta.');
  }
  const secure = req.socket.encrypted || /https/.test(req.headers['x-forwarded-proto'] || '');
  return json(req, res, 200, { ok: true }, {
    'Set-Cookie': `ryh_key=${KEY_HASH}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
  });
}

/* ---------- Partidas guardadas (por navegador) ---------- */
function clientId(req) {
  const id = String(req.headers['x-client-id'] || '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) fail(400, 'Falta el identificador del navegador.');
  return id;
}
const savesDir = cid => path.join(DATA, 'saves', cid);
const SAVE_ID = /^(auto|save)-[a-z0-9]{4,40}$/;
async function listSaves(cid) {
  let names = [];
  try { names = await fsp.readdir(savesDir(cid)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const out = [];
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    const m = await readJson(path.join(savesDir(cid), n)).catch(() => null);
    if (m && m.id) out.push(m);
  }
  return out.sort((a, b) => b.when - a.when);
}
async function removeSave(cid, id) {
  for (const ext of ['.json', '.gz']) await fsp.rm(path.join(savesDir(cid), id + ext), { force: true });
}
async function postSave(req, res) {
  needAuth(req);
  const cid = clientId(req);
  const b = await readJsonBody(req);
  if (!b || !b.state || typeof b.state !== 'object' || !Array.isArray(b.state.players)) fail(400, 'Falta el estado de la partida.');
  const kind = b.kind === 'auto' ? 'auto' : 'manual';
  const gid = String(b.gid || '').toLowerCase();
  if (!/^[a-z0-9]{4,40}$/.test(gid)) fail(400, 'Identificador de partida no válido.');
  const turnNo = Math.max(0, Math.floor(+b.turnNo || 0));
  const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || (kind === 'auto' ? 'Autoguardado' : 'Partida');
  const info = b.info && typeof b.info === 'object' && JSON.stringify(b.info).length < 6000 ? b.info : {};
  const data = await gzip(Buffer.from(JSON.stringify(b.state)));
  return withLock('saves:' + cid, async () => {
    await fsp.mkdir(savesDir(cid), { recursive: true });
    const all = await listSaves(cid);
    let id;
    if (kind === 'auto') {
      // un autoguardado por partida; una pestaña antigua no puede pisar uno más avanzado
      id = 'auto-' + gid;
      const prev = all.find(m => m.id === id);
      if (prev && !b.force && prev.turnNo > turnNo) return json(req, res, 409, { error: 'stale', turnNo: prev.turnNo, save: prev });
    } else {
      // mismo nombre: se sobrescribe
      const prev = all.find(m => m.kind === 'manual' && m.name.toLowerCase() === name.toLowerCase());
      if (!prev && all.filter(m => m.kind === 'manual').length >= MAX_MANUAL) fail(409, `Ya tienes ${MAX_MANUAL} partidas guardadas: borra alguna antes.`);
      id = prev ? prev.id : 'save-' + rid(10);
    }
    const meta = { id, kind, name, gid, turnNo, info, when: Date.now(), size: data.length };
    await writeAtomic(path.join(savesDir(cid), id + '.gz'), data);
    await writeAtomic(path.join(savesDir(cid), id + '.json'), JSON.stringify(meta));
    if (kind === 'auto') {
      const autos = all.filter(m => m.kind === 'auto' && m.id !== id);
      for (const m of autos.slice(MAX_AUTO - 1)) await removeSave(cid, m.id);
    }
    return json(req, res, 200, { ok: true, save: meta });
  });
}
async function getSave(req, res, id) {
  needAuth(req);
  const cid = clientId(req);
  if (!SAVE_ID.test(id)) fail(404, 'Partida no encontrada.');
  const meta = await readJson(path.join(savesDir(cid), id + '.json'));
  if (!meta) fail(404, 'Partida no encontrada.');
  const state = (await gunzip(await fsp.readFile(path.join(savesDir(cid), id + '.gz')))).toString('utf8');
  return send(req, res, 200, `{"save":${JSON.stringify(meta)},"state":${state}}`);
}
async function deleteSave(req, res, id) {
  needAuth(req);
  const cid = clientId(req);
  if (!SAVE_ID.test(id)) fail(404, 'Partida no encontrada.');
  await withLock('saves:' + cid, () => removeSave(cid, id));
  return json(req, res, 200, { ok: true });
}

/* ---------- Partidas en línea ---------- */
const gameDir = id => path.join(DATA, 'games', id);
const GAME_ID = /^[a-z0-9]{8,32}$/;
async function gameMeta(id) {
  if (!GAME_ID.test(id)) fail(404, 'Partida no encontrada.');
  const m = await readJson(path.join(gameDir(id), 'meta.json'));
  if (!m) fail(404, 'Partida no encontrada: puede que se haya borrado.');
  return m;
}
async function countGames() {
  try { return (await fsp.readdir(path.join(DATA, 'games'))).length; } catch (e) { return 0; }
}
/* El asiento de un enlace personal (por su código secreto) */
function seatByTok(meta, tok) {
  const s = tok && meta.seats.find(x => safeEq(x.token, tok));
  if (!s) fail(403, 'Este enlace no es válido para esta partida.');
  return s;
}
const seatOf = (meta, tok) => seatByTok(meta, tok).idx;
/* Lo que se guarda en la ficha de la partida (para listados y para decidir a quién le toca) */
function summary(st) {
  return {
    cur: st.cur, day: st.day, turnNo: st.turnNo || 0, phase: st.phase || 'play', over: !!st.over, w: st.w, h: st.h,
    players: (st.players || []).map(p => ({ idx: p.idx, name: p.name, color: p.color, fac: p.fac, type: p.type, alive: p.alive })),
  };
}
/* Nombre de jugador (igual que U.cleanName en el juego) */
const cleanName = s => String(s == null ? '' : s).normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim();
/* La partida fija quién es quién: el identificador interno de la partida y qué asientos son de jugadores */
function sameIdentity(m, st) {
  if (m.gid && st.gid !== m.gid) return false;
  if (m.players && st.players.length !== m.players.length) return false;
  return m.seats.every(s => st.players[s.idx] && st.players[s.idx].type === 'human');
}
/* Los nombres de los jugadores los guarda el servidor (cada invitado elige el suyo al aceptar): se imponen al estado */
function fixNames(m, st) {
  let changed = false;
  for (const s of m.seats) {
    if (typeof s.name === 'string' && s.name && st.players[s.idx].name !== s.name) { st.players[s.idx].name = s.name; changed = true; }
  }
  return changed;
}
/* Invitación sin aceptar: el asiento aún no tiene nombre (el anfitrión no cuenta: puede no haberlo escrito aún) */
const pending = s => s.name === null && !s.host;
function validState(st) {
  return st && typeof st === 'object' && Array.isArray(st.players) && st.players.length >= 2 && st.players.length <= 8
    && Number.isInteger(st.cur) && st.cur >= 0 && st.cur < st.players.length;
}
function publicMeta(m, seat) {
  const on = online(m.id);
  if (m.lobby) {
    const me = m.seats.find(s => s.idx === seat);
    const out = {
      id: m.id, title: m.title, created: m.created, updated: m.updated, version: m.version, seat, host: m.host, lobby: true,
      setup: m.setup, seats: m.seats.map(s => ({ idx: s.idx, name: s.name, online: on.has(s.idx), host: !!s.host })),
    };
    // quien la creó ve las invitaciones (sus enlaces), para mandarlas
    if (me && me.host) { out.tokens = {}; for (const s of m.seats) if (!s.host) out.tokens[s.idx] = s.token; }
    return out;
  }
  return {
    id: m.id, title: m.title, created: m.created, updated: m.updated, version: m.version, actor: m.actor, seat,
    cur: m.cur, day: m.day, turnNo: m.turnNo, phase: m.phase, over: m.over, w: m.w, h: m.h, players: m.players,
    host: m.host, seats: m.seats.map(s => ({ idx: s.idx, name: s.name, online: on.has(s.idx) })),
  };
}
/* Quién tiene que mover: si le toca a un humano, él; si le toca a la IA, el navegador que acaba de jugar (la ejecuta él) */
function nextActor(m, st, pusher) {
  if (st.over) return -1;
  const p = st.players[st.cur];
  return m.seats.some(s => s.idx === st.cur) && p && p.alive !== false ? st.cur : pusher;
}
/* Crear una partida ya empezada (sin sala previa) */
async function createGame(req, res) {
  needAuth(req);
  const b = await readJsonBody(req);
  const st = b && b.state;
  if (!validState(st)) fail(400, 'Estado de partida no válido.');
  const seats = [...new Set((b.seats || []).map(Number))];
  if (!seats.length || seats.some(i => !Number.isInteger(i) || !st.players[i] || st.players[i].type !== 'human')) fail(400, 'Asientos no válidos.');
  const host = Number(b.host);
  if (!seats.includes(host)) fail(400, 'El anfitrión tiene que tener asiento.');
  // el anfitrión llega con su nombre; cada invitado lo elige al abrir su enlace
  const hostName = cleanName(st.players[host].name);
  if (!hostName || hostName !== st.players[host].name) fail(400, 'Escribe tu nombre: letras, números, espacios y . _ - (hasta 16).');
  if (st.players.some(p => p.idx !== host && !seats.includes(p.idx) && String(p.name).toLowerCase() === hostName.toLowerCase())) fail(400, 'Dos jugadores no pueden llamarse igual.');
  if (await countGames() >= MAX_GAMES) fail(503, 'El servidor ya tiene demasiadas partidas en línea.');
  const id = rid(10), now = Date.now();
  const meta = Object.assign({
    id, title: String(b.title || 'Partida').slice(0, 80), created: now, updated: now, version: 1, actor: host, host,
    gid: typeof st.gid === 'string' ? st.gid.slice(0, 40) : null,
    seats: seats.map(idx => ({ idx, name: idx === host ? hostName : null, token: token() })),
  }, summary(st));
  await fsp.mkdir(gameDir(id), { recursive: true });
  await writeAtomic(path.join(gameDir(id), 'state.gz'), await gzip(Buffer.from(JSON.stringify(st))));
  await writeAtomic(path.join(gameDir(id), 'meta.json'), JSON.stringify(meta));
  const tokens = {};
  for (const s of meta.seats) tokens[s.idx] = s.token;
  console.log(`partida en línea ${id} creada (${seats.length} asientos humanos)`);
  return json(req, res, 200, { id, tokens, meta: publicMeta(meta, host) });
}

/* ---------- Salas: la partida existe desde que se pulsa «Nueva partida» ----------
   Desde el primer momento tiene su identificador y guarda sus ajustes (jugadores, mapa) y sus invitaciones.
   Mientras no empieza, cada invitado acepta en ella (elige su nombre) y espera; se puede dejar a medias y seguir
   otro día. Al empezar, la misma partida (mismo identificador, mismos enlaces) pasa a jugarse. */
const SLOT_TYPES = ['human', 'friend', 'ai', 'none'], MAP_SIZES = [36, 48, 64, 96, 128];
const COLOR_NAMES = ['Rojo', 'Azul', 'Verde', 'Morado'];
const ROOM_DAYS = +process.env.ROOM_TTL_DAYS || 30;
function cleanSetup(s) {
  s = s && typeof s === 'object' ? s : {};
  const slots = [0, 1, 2, 3].map(i => {
    const x = (Array.isArray(s.slots) && s.slots[i]) || {};
    const type = SLOT_TYPES.includes(x.type) ? x.type : ['human', 'ai', 'none', 'none'][i];
    return { type, fac: Number.isInteger(x.fac) && x.fac >= -1 && x.fac <= 5 ? x.fac : -1, name: type === 'human' ? cleanName(x.name) : '' };
  });
  const gen = {};
  if (s.gen && typeof s.gen === 'object') for (const [k, v] of Object.entries(s.gen)) if (/^[a-z]{1,12}$/i.test(k) && Number.isInteger(v) && v >= 0 && v <= 3) gen[k] = v;
  return {
    slots, size: MAP_SIZES.includes(s.size) ? s.size : 48, difficulty: [0, 1, 2, 3].includes(s.difficulty) ? s.difficulty : 1,
    seed: Number.isInteger(s.seed) && s.seed > 0 && s.seed < 2 ** 32 ? s.seed : 1 + crypto.randomInt(1e9),
    seedTxt: String(s.seedTxt || '').slice(0, 40), gen,
    map: typeof s.map === 'string' && /^[a-z0-9_-]{1,24}$/.test(s.map) ? s.map : '',
  };
}
/* Los asientos siguen a las tarjetas: el del anfitrión, en su tarjeta «Humano»; uno por invitado, con su enlace,
   que se conserva mientras su tarjeta siga siendo de invitado */
function roomSeats(m) {
  const host = m.seats.find(s => s.host);
  const hs = m.setup.slots.findIndex(x => x.type === 'human');
  host.idx = hs;
  host.name = hs >= 0 ? m.setup.slots[hs].name : '';
  const seats = [host];
  m.setup.slots.forEach((x, i) => {
    if (x.type === 'friend') seats.push(m.seats.find(s => !s.host && s.idx === i) || { idx: i, name: null, token: token() });
  });
  m.seats = seats;
  m.host = hs;
  m.title = host.name ? `Partida de ${host.name}` : 'Partida nueva';
}
/* Nombres ya usados en la sala, salvo el de una tarjeta: los que han elegido los demás y los que tendrán la IA */
function lobbyNames(m, except) {
  const out = [];
  let k = 0;
  m.setup.slots.forEach((x, i) => {
    if (x.type === 'none') return;
    if (i !== except) {
      if (x.type === 'friend') { const s = m.seats.find(y => !y.host && y.idx === i); if (s && s.name) out.push(s.name); }
      else out.push(x.type === 'human' && x.name ? x.name : COLOR_NAMES[k]);
    }
    k++;
  });
  return out.map(n => n.toLowerCase());
}
async function createRoom(req, res) {
  needAuth(req);
  const b = await readJsonBody(req);
  if (await countGames() >= MAX_GAMES) fail(503, 'El servidor ya tiene demasiadas partidas.');
  const now = Date.now();
  const m = { id: rid(10), lobby: true, created: now, updated: now, version: 1, setup: cleanSetup(b && b.setup), seats: [{ idx: -1, host: true, name: '', token: token() }] };
  roomSeats(m);
  await fsp.mkdir(path.join(DATA, 'games'), { recursive: true });
  await fsp.mkdir(gameDir(m.id));
  await writeAtomic(path.join(gameDir(m.id), 'meta.json'), JSON.stringify(m));
  console.log(`partida ${m.id} creada (aún sin empezar)`);
  return json(req, res, 200, { id: m.id, token: m.seats[0].token, meta: publicMeta(m, m.host) });
}
/* Quien la creó cambia los ajustes de la sala */
async function putRoom(req, res, id, tok) {
  const b = await readJsonBody(req);
  return withLock('game:' + id, async () => {
    const m = await gameMeta(id);
    const me = seatByTok(m, tok);
    if (!m.lobby) fail(409, 'La partida ya ha empezado.', { code: 'started' });
    if (!me.host) fail(403, 'Solo quien creó la partida puede cambiarla.');
    const setup = cleanSetup(b && b.setup);
    // el anfitrión no puede llamarse como un invitado que ya ha aceptado
    const hs = setup.slots.findIndex(x => x.type === 'human'), hn = hs >= 0 ? setup.slots[hs].name : '';
    if (hn && m.seats.some(s => !s.host && s.name && s.name.toLowerCase() === hn.toLowerCase() && setup.slots[s.idx].type === 'friend')) fail(409, `Ya hay un invitado que se llama ${hn}: elige otro nombre.`, { code: 'name' });
    m.setup = setup;
    roomSeats(m);
    m.version++; m.updated = Date.now();
    await writeAtomic(path.join(gameDir(id), 'meta.json'), JSON.stringify(m));
    reseat(id, m);
    broadcast(id, 'room', { version: m.version, by: String((b && b.tab) || '').slice(0, 20) });
    return json(req, res, 200, { meta: publicMeta(m, me.idx) });
  });
}
/* Empezar: la sala pasa a ser la partida en línea (mismo identificador, mismos enlaces) */
async function startRoom(req, res, id, tok) {
  const b = await readJsonBody(req);
  const st = b && b.state;
  if (!validState(st)) fail(400, 'Estado de partida no válido.');
  return withLock('game:' + id, async () => {
    const m = await gameMeta(id);
    const me = seatByTok(m, tok);
    if (!m.lobby) fail(409, 'La partida ya ha empezado.', { code: 'started' });
    if (!me.host) fail(403, 'Solo quien creó la partida puede empezarla.');
    if (!m.seats.some(s => !s.host)) fail(400, 'Sin invitados, la partida no es en línea: se juega en este navegador.', { code: 'local' });
    if (me.idx < 0 || m.setup.slots.filter(x => x.type === 'human').length !== 1) fail(400, 'En una partida en línea, «Humano» eres solo tú: tus amigos van como «Invitado (en línea)».');
    if (!me.name) fail(400, 'Escribe tu nombre: así te verán los jugadores que invites.');
    // de tarjeta a jugador: los puestos vacíos no cuentan
    const idx = {};
    let k = 0;
    m.setup.slots.forEach((x, i) => { if (x.type !== 'none') idx[i] = k++; });
    if (st.players.length !== k || m.setup.slots.some((x, i) => x.type !== 'none' && st.players[idx[i]].type !== (x.type === 'ai' ? 'ai' : 'human'))) fail(409, 'La partida no coincide con los ajustes guardados: vuelve a intentarlo.', { code: 'setup' });
    const seats = m.seats.map(s => ({ idx: idx[s.idx], name: s.name, token: s.token }));
    const host = idx[me.idx];
    const meta = {
      id, title: String(b.title || m.title).slice(0, 80), created: m.created, updated: Date.now(), version: m.version + 1, actor: host, host,
      gid: typeof st.gid === 'string' ? st.gid.slice(0, 40) : null, seats,
    };
    fixNames(meta, st);
    Object.assign(meta, summary(st));
    await writeAtomic(path.join(gameDir(id), 'state.gz'), await gzip(Buffer.from(JSON.stringify(st))));
    await writeAtomic(path.join(gameDir(id), 'meta.json'), JSON.stringify(meta));
    reseat(id, meta);
    broadcast(id, 'start', { version: meta.version });
    const tokens = {};
    for (const s of seats) tokens[s.idx] = s.token;
    console.log(`partida ${id} empieza (${seats.length} jugadores en línea)`);
    return json(req, res, 200, { id, tokens, meta: publicMeta(meta, host) });
  });
}
/* Descartar una partida que aún no ha empezado */
async function deleteRoom(req, res, id, tok) {
  return withLock('game:' + id, async () => {
    const m = await gameMeta(id);
    const me = seatByTok(m, tok);
    if (!m.lobby) fail(409, 'La partida ya ha empezado: no se puede descartar.', { code: 'started' });
    if (!me.host) fail(403, 'Solo quien creó la partida puede descartarla.');
    await fsp.rm(gameDir(id), { recursive: true, force: true });
    broadcast(id, 'gone', {});
    const set = subs.get(id);
    subs.delete(id);
    if (set) for (const x of [...set]) x.res.end();
    console.log(`partida ${id} descartada antes de empezar`);
    return json(req, res, 200, { ok: true });
  });
}
async function getGame(req, res, id, tok) {
  const m = await gameMeta(id);
  const seat = seatOf(m, tok);
  if (m.lobby) return json(req, res, 200, { meta: publicMeta(m, seat), room: true });
  const state = (await gunzip(await fsp.readFile(path.join(gameDir(id), 'state.gz')))).toString('utf8');
  return send(req, res, 200, `{"meta":${JSON.stringify(publicMeta(m, seat))},"state":${state}}`);
}
/* Aceptar una invitación: quien abre el enlace elige su nombre (una vez; luego queda fijo) */
async function claimSeat(req, res, id, tok) {
  const b = await readJsonBody(req);
  return withLock('game:' + id, async () => {
    const m = await gameMeta(id);
    const s = seatByTok(m, tok), seat = s.idx;
    if (!pending(s)) fail(409, 'Esta invitación ya está aceptada.', { code: 'claimed' });
    const name = cleanName(b && b.name);
    if (!name) fail(400, 'Escribe un nombre: letras, números, espacios y . _ - (hasta 16).');
    // no puede repetir el de otro jugador (las invitaciones sin aceptar aún no tienen nombre)
    const taken = m.lobby ? lobbyNames(m, seat).includes(name.toLowerCase())
      : m.players.some(p => p.idx !== seat && !m.seats.some(x => x.idx === p.idx && pending(x)) && String(p.name).toLowerCase() === name.toLowerCase());
    if (taken) fail(409, `Ya hay un jugador que se llama ${name}: elige otro nombre.`, { code: 'name' });
    s.name = name;
    if (m.lobby) m.updated = Date.now();
    const p = !m.lobby && m.players.find(x => x.idx === seat);
    if (p) p.name = name;
    await writeAtomic(path.join(gameDir(id), 'meta.json'), JSON.stringify(m));
    broadcast(id, 'seat', { idx: seat, name });
    console.log(`partida en línea ${id}: invitación del asiento ${seat} aceptada`);
    return json(req, res, 200, { meta: publicMeta(m, seat) });
  });
}
async function gameInfo(req, res, id, tok) {
  const m = await gameMeta(id);
  return json(req, res, 200, { meta: publicMeta(m, seatOf(m, tok)) });
}
async function putGame(req, res, id, tok, base) {
  const buf = await readBody(req);
  let st;
  try { st = JSON.parse(buf.toString('utf8')); } catch (e) { fail(400, 'JSON no válido.'); }
  if (!validState(st)) fail(400, 'Estado de partida no válido.');
  return withLock('game:' + id, async () => {
    const m = await gameMeta(id);
    const seat = seatOf(m, tok);
    if (m.lobby) fail(409, 'La partida aún no ha empezado.', { code: 'lobby', version: m.version });
    if (m.over) fail(409, 'La partida ya ha terminado.', { code: 'over', version: m.version, actor: m.actor });
    if (seat !== m.actor) fail(409, 'No es tu turno.', { code: 'actor', version: m.version, actor: m.actor });
    if (Number(base) !== m.version) fail(409, 'La partida ha cambiado.', { code: 'version', version: m.version, actor: m.actor });
    if (!sameIdentity(m, st)) fail(409, 'Lo enviado no es esta partida o cambia sus jugadores: se recarga la del servidor.', { code: 'identity', version: m.version, actor: m.actor });
    await writeAtomic(path.join(gameDir(id), 'state.gz'), await gzip(fixNames(m, st) ? Buffer.from(JSON.stringify(st)) : buf));
    Object.assign(m, summary(st), { version: m.version + 1, updated: Date.now(), actor: nextActor(m, st, seat) });
    await writeAtomic(path.join(gameDir(id), 'meta.json'), JSON.stringify(m));
    broadcast(id, 'update', { version: m.version, actor: m.actor, cur: m.cur, day: m.day, over: m.over, by: seat });
    return json(req, res, 200, { version: m.version, actor: m.actor });
  });
}

/* Combate en directo: la lista numerada de órdenes de un combate entre dos jugadores.
   La primera orden que llega con cada número es la que vale. Se reparte al momento a todos los navegadores
   de la partida y queda guardada, así quien vuelve a abrir la partida retoma el combate donde estaba. */
const battleFile = id => path.join(gameDir(id), 'battle.json');
const BID = /^[a-z0-9]{4,40}$/;
async function openBattle(req, res, id, tok) {
  const b = await readJsonBody(req);
  return withLock('battle:' + id, async () => {
    const m = await gameMeta(id);
    const seat = seatOf(m, tok);
    if (seat !== m.actor) fail(409, 'No es tu turno.', { code: 'actor' });
    const bid = String((b && b.bid) || '');
    const seats = [...new Set(((b && b.seats) || []).map(Number))];
    if (!BID.test(bid) || seats[0] !== seat || seats.length !== 2 || seats.some(i => !m.seats.some(x => x.idx === i))) fail(400, 'Combate no válido.');
    await writeAtomic(battleFile(id), JSON.stringify({ bid, seats, acts: [], created: Date.now() }));
    return json(req, res, 200, { ok: true });
  });
}
async function getBattle(req, res, id, tok, from) {
  const m = await gameMeta(id);
  seatOf(m, tok);
  const B = await readJson(battleFile(id));
  if (!B) return json(req, res, 200, { bid: null, from: 1, acts: [] });
  const f = Math.max(1, Math.floor(Number(from)) || 1);
  return json(req, res, 200, { bid: B.bid, from: f, acts: B.acts.slice(f - 1) });
}
async function postAct(req, res, id, tok) {
  const buf = await readBody(req);
  if (buf.length > 64 << 10) fail(413, 'Orden demasiado grande.');
  let b;
  try { b = JSON.parse(buf.toString('utf8')); } catch (e) { fail(400, 'JSON no válido.'); }
  if (!b || typeof b.a !== 'object' || b.a === null) fail(400, 'Orden no válida.');
  return withLock('battle:' + id, async () => {
    const m = await gameMeta(id);
    const seat = seatOf(m, tok);
    const B = await readJson(battleFile(id));
    if (!B || B.bid !== b.bid) fail(409, 'Ese combate ya no está en marcha.', { code: 'nobattle' });
    if (!B.seats.includes(seat)) fail(403, 'No participas en este combate.');
    const seq = Number(b.seq);
    if (!Number.isInteger(seq) || seq < 1 || seq > B.acts.length + 1) fail(409, 'Orden fuera de turno.', { code: 'seq', have: B.acts.length });
    if (seq === B.acts.length + 1) {
      B.acts.push(b.a);
      await writeAtomic(battleFile(id), JSON.stringify(B));
      broadcast(id, 'bact', { bid: B.bid, seq, a: b.a });
    }
    // la orden que vale para ese número: la mía o la que llegó antes desde otra pestaña
    return json(req, res, 200, { act: B.acts[seq - 1] });
  });
}
async function closeBattle(req, res, id, tok, bid) {
  return withLock('battle:' + id, async () => {
    const m = await gameMeta(id);
    const seat = seatOf(m, tok);
    const B = await readJson(battleFile(id));
    if (B && B.bid === bid && B.seats[0] === seat) await fsp.unlink(battleFile(id)).catch(() => {});
    return json(req, res, 200, { ok: true });
  });
}

/* Avisos en directo (Server-Sent Events): cambios de la partida y quién está conectado */
const subs = new Map();
function online(id) { const s = subs.get(id); return new Set(s ? [...s].map(x => x.seat) : []); }
/* Los turnos de la IA los juega el navegador de quien acaba de terminar. Si ese jugador se va a mitad (cierra
   el navegador al pasar turno), los sigue otro jugador conectado, el primero que juegue después: así la partida
   puede quedarse días esperando, pero siempre a quien de verdad le toca mover. */
const GRACE_MS = +process.env.AI_ADOPT_MS || 15000;   // margen para recargar la página sin perder el turno de la IA
const leftAt = new Map();                              // 'partida:asiento' → cuándo se fue
async function adoptAiTurn(id) {
  return withLock('game:' + id, async () => {
    let m;
    try { m = await gameMeta(id); } catch (e) { return; }
    if (m.lobby || m.over || m.seats.some(s => s.idx === m.cur)) return;   // le toca a un jugador: se le espera a él
    const on = online(id);
    if (on.has(m.actor)) return;                                         // quien juega la IA sigue ahí
    const gone = leftAt.get(id + ':' + m.actor);
    if (gone && Date.now() - gone < GRACE_MS) { setTimeout(() => adoptAiTurn(id), GRACE_MS - (Date.now() - gone) + 50).unref(); return; }
    if (await readJson(battleFile(id))) return;                          // combate en directo a medias: se espera a quien lo lleva
    const n = m.players.length;
    let next = -1;
    for (let k = 1; k <= n && next < 0; k++) { const i = (m.cur + k) % n; if (on.has(i)) next = i; }
    if (next < 0) return;
    m.actor = next; m.version++; m.updated = Date.now();
    await writeAtomic(path.join(gameDir(id), 'meta.json'), JSON.stringify(m));
    broadcast(id, 'update', { version: m.version, actor: m.actor, cur: m.cur, day: m.day, over: m.over, by: -1 });
    console.log(`partida en línea ${id}: el turno de la IA lo sigue el asiento ${next}`);
  }).catch(e => console.error('adoptAiTurn', e));
}
/* Tras cambiar los asientos (sala editada, partida empezada): cada conexión, con su asiento de ahora;
   a quien se ha quedado sin él, se le corta */
function reseat(id, m) {
  const set = subs.get(id);
  if (!set) return;
  for (const x of [...set]) {
    const s = m.seats.find(y => safeEq(y.token, x.tok));
    if (s) x.seat = s.idx; else { set.delete(x); x.res.end(); }
  }
  if (!set.size) subs.delete(id);
  broadcast(id, 'presence', { online: [...online(id)] });
}
function broadcast(id, event, data) {
  const s = subs.get(id);
  if (!s) return;
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const x of s) x.res.write(msg);
}
async function events(req, res, id, tok) {
  const m = await gameMeta(id);
  const seat = seatOf(m, tok);
  res.writeHead(200, Object.assign({
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',   // que un proxy inverso no retenga los avisos
  }, SEC));
  res.write('retry: 3000\n\n');
  let set = subs.get(id);
  if (!set) subs.set(id, set = new Set());
  const sub = { res, seat, tok };
  set.add(sub);
  res.write(`event: hello\ndata: ${JSON.stringify({ version: m.version, actor: m.actor })}\n\n`);
  broadcast(id, 'presence', { online: [...online(id)] });
  leftAt.delete(id + ':' + seat);
  adoptAiTurn(id);
  const ka = setInterval(() => res.write(': sigo aquí\n\n'), 25000);
  req.on('close', () => {
    clearInterval(ka);
    set.delete(sub);
    if (!set.size) subs.delete(id);
    else broadcast(id, 'presence', { online: [...online(id)] });
    if (!online(id).has(sub.seat)) { leftAt.set(id + ':' + sub.seat, Date.now()); setTimeout(() => adoptAiTurn(id), GRACE_MS + 50).unref(); }
  });
}
/* Borra las partidas en línea abandonadas */
async function cleanup() {
  const dir = path.join(DATA, 'games');
  let names = [];
  try { names = await fsp.readdir(dir); } catch (e) { return; }
  // las que no llegaron a empezar caducan antes
  const limit = Date.now() - TTL_DAYS * 864e5, roomLimit = Date.now() - ROOM_DAYS * 864e5;
  for (const n of names) {
    const m = await readJson(path.join(dir, n, 'meta.json')).catch(() => null);
    if (m && m.updated < (m.lobby ? roomLimit : limit) && !subs.has(n)) {
      await fsp.rm(path.join(dir, n), { recursive: true, force: true });
      console.log(`partida ${n} borrada por inactividad`);
    }
  }
}

/* ---------- Rutas ---------- */
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1);
  const m = req.method, t = url.searchParams.get('t') || '';
  const [a, b, c] = parts;
  if (a === 'ping' && parts.length === 1) return json(req, res, 200, { ok: true, app: 'ryh', locked: !authorized(req) });
  if (a === 'login' && parts.length === 1 && m === 'POST') return login(req, res);
  if (a === 'rooms' && parts.length === 1 && m === 'POST') return createRoom(req, res);
  if (a === 'saves') {
    if (parts.length === 1 && m === 'GET') { needAuth(req); return json(req, res, 200, { saves: await listSaves(clientId(req)) }); }
    if (parts.length === 1 && m === 'POST') return postSave(req, res);
    if (parts.length === 2 && m === 'GET') return getSave(req, res, b);
    if (parts.length === 2 && m === 'DELETE') return deleteSave(req, res, b);
  }
  if (a === 'games') {
    if (parts.length === 1 && m === 'POST') return createGame(req, res);
    if (parts.length === 2 && m === 'GET') return getGame(req, res, b, t);
    if (parts.length === 2 && m === 'PUT') return putGame(req, res, b, t, url.searchParams.get('v'));
    if (parts.length === 2 && m === 'DELETE') return deleteRoom(req, res, b, t);
    if (parts.length === 3 && c === 'room' && m === 'PUT') return putRoom(req, res, b, t);
    if (parts.length === 3 && c === 'start' && m === 'POST') return startRoom(req, res, b, t);
    if (parts.length === 3 && c === 'info' && m === 'GET') return gameInfo(req, res, b, t);
    if (parts.length === 3 && c === 'claim' && m === 'POST') return claimSeat(req, res, b, t);
    if (parts.length === 3 && c === 'events' && m === 'GET') return events(req, res, b, t);
    if (parts.length === 3 && c === 'battle' && m === 'GET') return getBattle(req, res, b, t, url.searchParams.get('from'));
    if (parts.length === 3 && c === 'battle' && m === 'POST') return openBattle(req, res, b, t);
    if (parts.length === 3 && c === 'battle' && m === 'DELETE') return closeBattle(req, res, b, t, url.searchParams.get('bid') || '');
    if (parts.length === 4 && c === 'battle' && parts[3] === 'act' && m === 'POST') return postAct(req, res, b, t);
  }
  fail(404, 'No encontrado.');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else await serveStatic(req, res, url.pathname);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(e);
    if (!res.headersSent) await json(req, res, status, Object.assign({ error: status >= 500 ? 'Error del servidor.' : e.message }, e.extra)).catch(() => {});
    else res.end();
  }
});

async function main() {
  await fsp.mkdir(path.join(DATA, 'saves'), { recursive: true });
  await fsp.mkdir(path.join(DATA, 'games'), { recursive: true });
  await cleanup();
  setInterval(() => cleanup().catch(e => console.error(e)), 864e5).unref();
  server.listen(PORT, () => {
    console.log(`Reinos y Héroes en http://localhost:${PORT} · datos en ${DATA}${ACCESS_KEY ? ' · con clave de acceso' : ''}`);
  });
}
/* Parada limpia (docker stop envía SIGTERM) */
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    for (const set of subs.values()) for (const x of set) x.res.end();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
main().catch(e => { console.error(e); process.exit(1); });
