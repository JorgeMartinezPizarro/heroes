'use strict';
/* Datos del juego: recursos, terrenos, facciones, criaturas, edificios, hechizos y artefactos */
const D = {};

D.RES = ['gold', 'wood', 'ore', 'sulfur', 'gems', 'crystal', 'mercury'];
/* Recursos raros: cada facción necesita sobre todo el suyo (ver D.FACTIONS[].rare) y el gremio de magos, un poco de todos */
D.RARE = ['sulfur', 'gems', 'crystal', 'mercury'];
D.isRare = r => D.RARE.includes(r);
D.RES_NAME = { gold: 'Oro', wood: 'Madera', ore: 'Mineral', sulfur: 'Azufre', gems: 'Gemas', crystal: 'Cristal', mercury: 'Mercurio' };
D.RES_VALUE = { gold: 1, wood: 125, ore: 125, sulfur: 400, gems: 400, crystal: 400, mercury: 400 };
/* Un recurso al azar para montones, cofres y carros: madera, mineral o uno de los raros (a partes iguales) */
D.pickRes = (r, gold) => { const k = U.pick(gold ? ['gold', 'wood', 'ore', 'rare'] : ['wood', 'ore', 'rare'], r); return k === 'rare' ? U.pick(D.RARE, r) : k; };

D.TERRAIN = [
  { id: 'grass', name: 'Pradera', cost: 100, color: '#4f8f34', c2: '#63a845', veg: ['🌳', '🌲', '🌳'], rock: ['⛰️'] },
  { id: 'dirt', name: 'Tierra', cost: 100, color: '#7d6040', c2: '#937451', veg: ['🌲', '🌳'], rock: ['⛰️'] },
  { id: 'sand', name: 'Arena', cost: 150, color: '#d4b96e', c2: '#e6cf8d', veg: ['🌵', '🌴'], rock: ['⛰️'] },
  { id: 'snow', name: 'Nieve', cost: 150, color: '#d9e3ec', c2: '#f2f6f9', veg: ['🌲'], rock: ['🏔️'] },
  { id: 'swamp', name: 'Pantano', cost: 175, color: '#3d5638', c2: '#4f6b44', veg: ['🌿', '🍄', '🌳'], rock: ['⛰️'] },
  { id: 'lava', name: 'Páramo ígneo', cost: 125, color: '#5a3830', c2: '#73463a', veg: ['🌋'], rock: ['⛰️'] },
  { id: 'water', name: 'Agua', cost: 0, color: '#2b5c8f', c2: '#3a74ad', veg: [], rock: [], water: true },
];
D.WATER = 6;
D.ROAD_COST = 75;

D.PLAYER_COLORS = [
  { name: 'Rojo', c: '#d63c3c' },
  { name: 'Azul', c: '#3a6fd8' },
  { name: 'Verde', c: '#36a548' },
  { name: 'Morado', c: '#9a4fd0' },
];
D.NEUTRAL_COLOR = '#8f8f8f';

D.STAT_NAME = { att: 'Fuerza', def: 'Defensa', int: 'Inteligencia', pow: 'Potencia' };
D.STAT_ICON = { att: '💪', def: '🛡️', int: '🧠', pow: '✨' };
D.STAT_DESC = {
  att: 'Suma su valor al ataque de todas tus criaturas.',
  def: 'Suma su valor a la defensa de todas tus criaturas.',
  int: 'Cada punto da 10 de maná máximo y acelera su recuperación.',
  pow: 'Aumenta el daño, la curación y la duración de los hechizos.',
};

/* ---------- Criaturas ---------- */
D.CR = {};
/* rare: unidades del recurso raro de su facción (el dragón rojo, neutral, pide azufre) */
function cr(id, name, fac, tier, att, def, min, max, hp, spd, gr, gold, emoji, ab, rare) {
  D.CR[id] = Object.assign({ id, name, fac, tier, att, def, min, max, hp, spd, gr, gold, rare: rare || 0, emoji }, ab || {});
}
// Alianza del Alba
cr('lancero', 'Lancero', 'alba', 1, 4, 5, 1, 3, 10, 4, 14, 60, '💂');
cr('ballestero', 'Ballestero', 'alba', 2, 6, 3, 2, 3, 10, 4, 9, 140, '🏹', { shots: 10 });
cr('grifo', 'Grifo', 'alba', 3, 8, 8, 3, 6, 25, 6, 6, 260, '🦅', { fly: 1, retal2: 1 });
cr('monje', 'Monje', 'alba', 4, 11, 9, 5, 9, 32, 5, 4, 550, '🙏', { shots: 12 });
cr('caballero', 'Caballero', 'alba', 5, 14, 12, 8, 14, 70, 7, 3, 1000, '🏇', { charge: 1 });
cr('serafin', 'Serafín', 'alba', 6, 20, 20, 30, 45, 200, 9, 1, 3200, '👼', { fly: 1 }, 2);
// Bosque Esmeralda
cr('hada', 'Hada', 'bosque', 1, 3, 2, 1, 2, 5, 7, 16, 45, '🧚', { fly: 1 });
cr('arquero', 'Arquero élfico', 'bosque', 2, 8, 5, 2, 4, 14, 6, 8, 180, '🧝', { shots: 12, double: 1 });
cr('lobo', 'Lobo gris', 'bosque', 3, 9, 6, 4, 7, 28, 8, 6, 290, '🐺');
cr('ent', 'Guardián arbóreo', 'bosque', 4, 9, 14, 5, 9, 55, 3, 4, 520, '🌳', { retal2: 1 });
cr('unicornio', 'Unicornio', 'bosque', 5, 14, 12, 12, 18, 90, 7, 3, 1050, '🦄', { resist: 1 });
cr('dragon_verde', 'Dragón esmeralda', 'bosque', 6, 20, 18, 30, 50, 200, 10, 1, 3300, '🐉', { fly: 1 }, 2);
// Torre Arcana
cr('buho', 'Búho arcano', 'torre', 1, 4, 3, 1, 3, 6, 7, 14, 55, '🦉', { fly: 1 });
cr('golem', 'Gólem de piedra', 'torre', 2, 6, 9, 3, 5, 24, 3, 7, 170, '🗿', { resist: 1 });
cr('mago', 'Mago', 'torre', 3, 10, 7, 6, 9, 25, 5, 5, 350, '🧙', { shots: 16, noPenalty: 1 });
cr('naga', 'Naga', 'torre', 4, 12, 11, 7, 11, 42, 5, 4, 600, '🐍', { noRetal: 1 });
cr('genio', 'Genio', 'torre', 5, 13, 12, 12, 16, 55, 9, 3, 950, '🧞', { fly: 1 });
cr('tormenta', 'Señor de la tormenta', 'torre', 6, 20, 20, 30, 40, 220, 7, 1, 3300, '⛈️', { shots: 12 }, 2);
// Necrópolis
cr('esqueleto', 'Esqueleto', 'necro', 1, 5, 4, 1, 3, 6, 4, 15, 55, '💀');
cr('zombi', 'Zombi', 'necro', 2, 5, 5, 2, 3, 20, 3, 9, 120, '🧟');
cr('espectro', 'Espectro', 'necro', 3, 8, 7, 3, 6, 22, 7, 6, 270, '👻', { fly: 1 });
cr('jinete', 'Jinete oscuro', 'necro', 4, 12, 10, 7, 12, 45, 7, 4, 600, '🐴', { charge: 1 });
cr('vampiro', 'Vampiro', 'necro', 5, 12, 10, 6, 10, 45, 8, 3, 950, '🧛', { fly: 1, drain: 1, noRetal: 1 });
cr('liche', 'Liche', 'necro', 6, 19, 17, 25, 40, 180, 6, 1, 3000, '☠️', { shots: 12 }, 2);
// Abismo
cr('diablillo', 'Diablillo', 'abismo', 1, 4, 3, 1, 3, 5, 6, 15, 50, '👿');
cr('can', 'Can infernal', 'abismo', 2, 7, 5, 2, 4, 15, 7, 8, 160, '🐕', { double: 1 });
cr('demonio', 'Demonio', 'abismo', 3, 10, 10, 5, 8, 35, 5, 5, 320, '😈');
cr('sucubo', 'Súcubo', 'abismo', 4, 11, 8, 6, 10, 36, 6, 4, 580, '💋', { shots: 10 });
cr('efrit', 'Efrit', 'abismo', 5, 14, 11, 12, 16, 55, 9, 3, 1000, '🔥', { fly: 1 });
cr('senor_abismo', 'Señor del Abismo', 'abismo', 6, 22, 18, 30, 45, 220, 8, 1, 3200, '👹', { pierce: 1 }, 2);
// Clanes Salvajes
cr('goblin', 'Goblin', 'clanes', 1, 4, 2, 1, 3, 5, 6, 16, 40, '👺');
cr('jabali', 'Jabalí de guerra', 'clanes', 2, 7, 4, 2, 5, 14, 7, 9, 130, '🐗', { charge: 1 });
cr('orco', 'Orco hachero', 'clanes', 3, 8, 5, 4, 7, 22, 4, 6, 280, '🪓', { shots: 10 });
cr('ogro', 'Ogro', 'clanes', 4, 13, 9, 7, 13, 50, 4, 4, 520, '🍖');
cr('trol', 'Trol', 'clanes', 5, 13, 8, 8, 14, 75, 5, 3, 900, '🧌', { regen: 1 });
cr('behemot', 'Behemot', 'clanes', 6, 20, 16, 35, 50, 240, 7, 1, 3000, '🦏', { pierce: 1 }, 2);
// Neutrales
cr('rata', 'Rata gigante', 'neutral', 1, 3, 2, 1, 2, 4, 6, 0, 30, '🐀');
cr('arana', 'Araña gigante', 'neutral', 2, 6, 6, 2, 4, 15, 5, 0, 130, '🕷️');
cr('serpiente', 'Serpiente', 'neutral', 2, 7, 5, 2, 5, 16, 6, 0, 140, '🐍');
cr('oso', 'Oso pardo', 'neutral', 3, 9, 9, 4, 8, 35, 5, 0, 300, '🐻');
cr('escorpion', 'Escorpión gigante', 'neutral', 3, 10, 9, 4, 7, 30, 6, 0, 320, '🦂', { pierce: 1 });
cr('manticora', 'Mantícora', 'neutral', 5, 14, 12, 10, 16, 70, 8, 0, 1000, '🦁', { fly: 1 });
cr('dragon_rojo', 'Dragón rojo', 'neutral', 6, 24, 22, 40, 55, 280, 10, 0, 4000, '🐲', { fly: 1 }, 3);
cr('murcielago', 'Murciélago gigante', 'neutral', 1, 3, 2, 1, 3, 5, 9, 0, 40, '🦇', { fly: 1 });
cr('bandido', 'Bandido', 'neutral', 2, 6, 4, 2, 4, 12, 6, 0, 110, '🗡️', { double: 1 });
cr('harpia', 'Arpía', 'neutral', 3, 9, 6, 3, 7, 25, 8, 0, 280, '🪶', { fly: 1, noRetal: 1 });
cr('minotauro', 'Minotauro', 'neutral', 4, 13, 11, 8, 12, 50, 6, 0, 650, '🐂');
cr('hidra', 'Hidra', 'neutral', 5, 16, 15, 15, 22, 110, 5, 0, 1300, '🐉', { retal2: 1, regen: 1 });
cr('fenix', 'Fénix', 'neutral', 6, 22, 18, 30, 45, 220, 11, 0, 3800, '🐦', { fly: 1, resist: 1 }, 2);

D.ABIL = {
  fly: 'Vuela', shots: 'Ataque a distancia', double: 'Ataca dos veces', noRetal: 'El enemigo no responde',
  drain: 'Drena vida', regen: 'Regeneración', resist: 'Resiste 50% de la magia', pierce: 'Ignora 50% de la defensa',
  retal2: 'Responde dos veces por ronda', charge: 'Carga: +5% daño por casilla recorrida', noPenalty: 'Sin penalización cuerpo a cuerpo',
};
D.unitValue = cid => D.CR[cid].gold + 500 * (D.CR[cid].rare || 0);
D.crRare = cid => { const f = D.FACTIONS[D.FAC_IDX[D.CR[cid].fac]]; return f ? f.rare : 'sulfur'; };
D.TIERS = 6;
D.CR_BY_TIER = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
for (const c of Object.values(D.CR)) D.CR_BY_TIER[c.tier].push(c.id);

D.creatureTip = function (cid, extra) {
  const c = D.CR[cid];
  const ab = Object.keys(D.ABIL).filter(k => c[k]).map(k => k === 'shots' ? `${D.ABIL[k]} (${c.shots} disparos)` : D.ABIL[k]);
  return `<div class="tipHead">${typeof Art !== 'undefined' ? Art.crImg(cid, 2) : c.emoji}<b>${U.esc(c.name)}</b></div> <span class="muted">Nivel ${c.tier}</span><br>` +
    `Ataque ${c.att} · Defensa ${c.def} · Daño ${c.min}-${c.max}<br>Vida ${c.hp} · Velocidad ${c.spd}` +
    (ab.length ? `<br><i>${ab.join(' · ')}</i>` : '') + (extra ? `<br>${extra}` : '');
};

/* ---------- Facciones ---------- */
D.FACTIONS = [
  {
    id: 'alba', name: 'Alianza del Alba', terrain: 0, color: '#e2bd4f', classes: [['Caballero', 'Caballera'], ['Clérigo', 'Clériga']], rare: 'crystal',
    moat: { name: 'Foso', look: 'water', stop: 1, def: 3, desc: 'Foso de agua ante la muralla: detiene a quien entra y le resta 3 de defensa.' },
    creatures: ['lancero', 'ballestero', 'grifo', 'monje', 'caballero', 'serafin'],
    special: { name: 'Catedral', desc: 'Los héroes que la visiten ganan +1 Defensa (una vez).', visit: 'def' },
    names: [['Aldric', 0], ['Isolde', 1], ['Gareth', 0], ['Elena', 1], ['Rowan', 0], ['Brenna', 1], ['Tristán', 0], ['Leonor', 1]],
  },
  {
    id: 'bosque', name: 'Bosque Esmeralda', terrain: 0, color: '#4fb35a', classes: [['Guardabosques', 'Guardabosques'], ['Druida', 'Druida']], rare: 'gems',
    moat: { name: 'Zarzal', look: 'thorns', stop: 1, dmg: 0.1, hurt: 'Las zarzas hieren', desc: 'Zarzas espinosas ante la muralla: detienen a quien entra y le quitan un 10% de la vida.' },
    creatures: ['hada', 'arquero', 'lobo', 'ent', 'unicornio', 'dragon_verde'],
    special: { name: 'Arboleda sagrada', desc: 'Produce +2 de madera y +1 de gemas al día.', income: { wood: 2, gems: 1 } },
    names: [['Sylvan', 0], ['Aerin', 1], ['Thalion', 0], ['Lirael', 1], ['Fenwick', 0], ['Nimue', 1], ['Eldrin', 0], ['Yara', 1]],
  },
  {
    id: 'torre', name: 'Torre Arcana', terrain: 3, color: '#6fb7e8', classes: [['Alquimista', 'Alquimista'], ['Mago', 'Maga']], rare: 'mercury',
    moat: { name: 'Runas explosivas', look: 'runes', mines: 1, dmg: 0.25, hurt: 'Estalla una runa bajo', desc: 'Runas ante la muralla que estallan al pisarlas y le quitan un 25% de la vida a quien pasa (cada una, una sola vez). No detienen.' },
    creatures: ['buho', 'golem', 'mago', 'naga', 'genio', 'tormenta'],
    special: { name: 'Biblioteca arcana', desc: 'Los héroes que la visiten ganan +1 Inteligencia (una vez).', visit: 'int' },
    names: [['Merrow', 0], ['Cassia', 1], ['Thorne', 0], ['Vesna', 1], ['Orrin', 0], ['Selene', 1], ['Dorian', 0], ['Ilsa', 1]],
  },
  {
    id: 'necro', name: 'Necrópolis', terrain: 1, color: '#9b7bc8', classes: [['Caballero oscuro', 'Caballera oscura'], ['Nigromante', 'Nigromante']], rare: 'mercury',
    moat: { name: 'Ciénaga maldita', look: 'bog', stop: 1, def: 3, att: 3, desc: 'Barro maldito ante la muralla: detiene a quien entra y le resta 3 de ataque y 3 de defensa.' },
    creatures: ['esqueleto', 'zombi', 'espectro', 'jinete', 'vampiro', 'liche'],
    special: { name: 'Cripta profunda', desc: '+8 esqueletos cada semana.', growth: { 1: 8 } },
    names: [['Mordak', 0], ['Morwen', 1], ['Kael', 0], ['Sorrah', 1], ['Draven', 0], ['Nyx', 1], ['Vex', 0], ['Lilith', 1]],
  },
  {
    id: 'abismo', name: 'Abismo', terrain: 5, color: '#e0603a', classes: [['Demonólogo', 'Demonóloga'], ['Brujo', 'Bruja']], rare: 'sulfur',
    moat: { name: 'Foso de lava', look: 'lava', stop: 1, dmg: 0.15, hurt: 'La lava abrasa', desc: 'Lava ante la muralla: detiene a quien entra y le quita un 15% de la vida.' },
    creatures: ['diablillo', 'can', 'demonio', 'sucubo', 'efrit', 'senor_abismo'],
    special: { name: 'Portal del abismo', desc: 'Los héroes que lo visiten ganan +1 Potencia (una vez).', visit: 'pow' },
    names: [['Azrok', 0], ['Zyra', 1], ['Malek', 0], ['Vorna', 1], ['Kragg', 0], ['Belith', 1], ['Xul', 0], ['Ashara', 1]],
  },
  {
    id: 'clanes', name: 'Clanes Salvajes', terrain: 2, color: '#c98a3e', classes: [['Bárbaro', 'Bárbara'], ['Chamán', 'Chamana']], rare: 'crystal',
    moat: { name: 'Estacas', look: 'spikes', def: 2, dmg: 0.12, hurt: 'Las estacas hieren', desc: 'Estacas afiladas ante la muralla: no detienen, pero quitan un 12% de la vida a quien las cruza y 2 de defensa a quien se queda entre ellas.' },
    creatures: ['goblin', 'jabali', 'orco', 'ogro', 'trol', 'behemot'],
    special: { name: 'Arena de sangre', desc: 'Los héroes que la visiten ganan +1 Fuerza (una vez).', visit: 'att' },
    names: [['Grom', 0], ['Ursa', 1], ['Thrak', 0], ['Kira', 1], ['Brug', 0], ['Sheva', 1], ['Magnus', 0], ['Rokka', 1]],
  },
];
D.FAC_IDX = {};
D.FACTIONS.forEach((f, i) => { D.FAC_IDX[f.id] = i; });
/* Fosos por su aspecto (water, thorns, runes, bog, lava, spikes); los combates guardan el aspecto (true: el foso de agua de antes) */
D.MOATS = {};
D.FACTIONS.forEach(f => { D.MOATS[f.moat.look] = f.moat; });
D.moatOf = k => (k ? D.MOATS[k === true ? 'water' : k] || null : null);

D.CASTLE_NAMES = ['Roca Alba', 'Valfrío', 'Puertaluz', 'Hondonada', 'Torreón Gris', 'Piedraluna', 'Vado Real', 'Cumbre Ceniza',
  'Mirador', 'Bastión Rojo', 'Robledal', 'Fuenteclara', 'Peñaoscura', 'Altozano', 'Sombravieja', 'Aguamansa'];

/* ---------- Edificios ---------- */
D.BUILDINGS = {
  hall1: { name: 'Salón del pueblo', icon: '🏠', cost: {}, req: [], desc: 'Produce 500 de oro al día.' },
  hall2: { name: 'Ayuntamiento', icon: '🏛️', cost: { gold: 2500 }, req: ['hall1'], desc: 'Produce 1000 de oro al día.' },
  hall3: { name: 'Capitolio', icon: '👑', cost: { gold: 5000, rare: 5 }, req: ['hall2', 'citadel'], desc: 'Produce 2000 de oro al día.' },
  fort: { name: 'Fuerte', icon: '🧱', cost: { gold: 2000, wood: 10, ore: 10 }, req: [], desc: 'Muralla con puerta: en un asedio los atacantes deben derribarla con la catapulta o pasar volando.' },
  moat: { name: 'Foso', icon: '🌊', cost: { gold: 1500, ore: 5, rare: 2 }, req: ['fort'], desc: '' },
  citadel: { name: 'Ciudadela', icon: '🗼', cost: { gold: 2500, ore: 10 }, req: ['fort'], desc: '+50% de crecimiento semanal. Torre central de flechas tras la muralla.' },
  castle: { name: 'Castillo', icon: '🏯', cost: { gold: 5000, wood: 10, ore: 10 }, req: ['citadel'], desc: '+100% de crecimiento semanal. Dos torres de flechas más en los extremos de la muralla.' },
  tavern: { name: 'Taberna', icon: '🍺', cost: { gold: 500, wood: 5 }, req: [], desc: 'Permite contratar héroes.' },
  market: { name: 'Mercado', icon: '⚖️', cost: { gold: 500, wood: 5 }, req: [], desc: 'Permite comprar y vender recursos.' },
  mage1: { name: 'Gremio de magos I', icon: '📖', cost: { gold: 1500, wood: 5, ore: 5 }, req: [], desc: 'Enseña hechizos de nivel 1 y recarga el maná de los héroes.' },
  mage2: { name: 'Gremio de magos II', icon: '📗', cost: { gold: 2500, wood: 5, ore: 5, sulfur: 1, gems: 1, crystal: 1, mercury: 1 }, req: ['mage1'], desc: 'Enseña hechizos de nivel 2.' },
  mage3: { name: 'Gremio de magos III', icon: '📕', cost: { gold: 4000, wood: 5, ore: 5, sulfur: 2, gems: 2, crystal: 2, mercury: 2 }, req: ['mage2'], desc: 'Enseña hechizos de nivel 3.' },
  dw1: { tier: 1, cost: { gold: 400, wood: 5 }, req: [] },
  dw2: { tier: 2, cost: { gold: 1000, wood: 5, ore: 5 }, req: ['dw1'] },
  dw3: { tier: 3, cost: { gold: 1500, wood: 5, ore: 10 }, req: ['dw2', 'fort'] },
  dw4: { tier: 4, cost: { gold: 2000, wood: 5, ore: 5 }, req: ['dw3'] },
  dw5: { tier: 5, cost: { gold: 3000, wood: 10, ore: 10, rare: 3 }, req: ['dw4', 'mage1'] },
  dw6: { tier: 6, cost: { gold: 6000, wood: 15, ore: 15, rare: 10 }, req: ['dw5', 'citadel'] },
  special: { special: true, cost: { gold: 2500, wood: 5, ore: 5 }, req: ['fort'] },
};
D.BUILD_ORDER = ['hall1', 'hall2', 'hall3', 'fort', 'moat', 'citadel', 'castle', 'tavern', 'market', 'mage1', 'mage2', 'mage3', 'special', 'dw1', 'dw2', 'dw3', 'dw4', 'dw5', 'dw6'];
D.bName = function (bid, fac) {
  const b = D.BUILDINGS[bid];
  if (b.tier) return 'Vivienda: ' + D.CR[D.FACTIONS[fac].creatures[b.tier - 1]].name;
  if (b.special) return D.FACTIONS[fac].special.name;
  if (bid === 'moat') return D.FACTIONS[fac].moat.name;
  return b.name;
};
/* Coste de un edificio en un castillo: «rare» es el recurso raro de su facción */
D.bCost = function (bid, fac) {
  const out = {};
  for (const [k, v] of Object.entries(D.BUILDINGS[bid].cost)) { const r = k === 'rare' ? D.FACTIONS[fac].rare : k; out[r] = (out[r] || 0) + v; }
  return out;
};
D.bIcon = function (bid, fac) {
  const b = D.BUILDINGS[bid];
  if (b.tier) return D.CR[D.FACTIONS[fac].creatures[b.tier - 1]].emoji;
  if (b.special) return '⭐';
  return b.icon;
};
D.bDesc = function (bid, fac) {
  const b = D.BUILDINGS[bid];
  if (b.tier) { const c = D.CR[D.FACTIONS[fac].creatures[b.tier - 1]]; return `Permite reclutar ${c.name.toLowerCase()} (+${c.gr}/semana).`; }
  if (b.special) return D.FACTIONS[fac].special.desc;
  if (bid === 'moat') return D.FACTIONS[fac].moat.desc;
  return b.desc;
};
D.HERO_COST = 2500;
D.MARKET = { buy: { wood: 250, ore: 250, sulfur: 500, gems: 500, crystal: 500, mercury: 500 }, sell: { wood: 75, ore: 75, sulfur: 180, gems: 180, crystal: 180, mercury: 180 } };

/* ---------- Hechizos ---------- */
D.SPELLS = {
  flecha: { name: 'Flecha mágica', lvl: 1, cost: 5, icon: '✨', target: 'enemy', kind: 'dmg', base: 10, per: 10 },
  furia: { name: 'Furia', lvl: 1, cost: 5, icon: '💢', target: 'ally', kind: 'buff', stat: 'att', amt: 3 },
  piedra: { name: 'Piel de piedra', lvl: 1, cost: 5, icon: '🧱', target: 'ally', kind: 'buff', stat: 'def', amt: 3 },
  celeridad: { name: 'Celeridad', lvl: 1, cost: 6, icon: '💨', target: 'ally', kind: 'buff', stat: 'spd', amt: 2 },
  lentitud: { name: 'Lentitud', lvl: 1, cost: 6, icon: '🐌', target: 'enemy', kind: 'buff', stat: 'spd', amt: -3 },
  curar: { name: 'Curación', lvl: 2, cost: 7, icon: '💚', target: 'ally', kind: 'heal', base: 15, per: 10 },
  debilidad: { name: 'Debilidad', lvl: 2, cost: 8, icon: '🥀', target: 'enemy', kind: 'buff', stat: 'att', amt: -4 },
  rayo: { name: 'Rayo', lvl: 2, cost: 10, icon: '⚡', target: 'enemy', kind: 'dmg', base: 25, per: 20 },
  bola: { name: 'Bola de fuego', lvl: 2, cost: 12, icon: '🔥', target: 'cell', kind: 'area', base: 15, per: 10 },
  resurreccion: { name: 'Resurrección', lvl: 3, cost: 15, icon: '🕊️', target: 'ally', kind: 'raise', base: 40, per: 25 },
  meteoros: { name: 'Lluvia de meteoros', lvl: 3, cost: 16, icon: '☄️', target: 'cell', kind: 'area', base: 25, per: 20 },
  regreso: { name: 'Regreso', lvl: 3, cost: 15, icon: '🌀', adventure: true },
};
D.spellDuration = pow => 1 + Math.max(1, pow);
D.spellAmount = (sp, pow) => {
  const s = D.SPELLS[sp];
  if (s.kind === 'buff') return s.amt + Math.sign(s.amt) * Math.floor(pow / 4);
  return s.base + s.per * pow;
};
D.spellDesc = function (sp, pow, mul) {
  const s = D.SPELLS[sp];
  const v = s.kind === 'buff' ? D.spellAmount(sp, pow) : Math.round(D.spellAmount(sp, pow) * (mul || 1));
  const dur = D.spellDuration(pow);
  switch (s.kind) {
    case 'dmg': return `Inflige ${v} de daño a una tropa enemiga.`;
    case 'area': return `Inflige ${v} de daño a todas las tropas en un área de 3×3 (¡también a las tuyas!).`;
    case 'heal': return `Cura ${v} de vida a la primera criatura de una tropa aliada y elimina efectos negativos.`;
    case 'raise': return `Devuelve a la vida ${v} puntos de vida de criaturas caídas de una tropa aliada.`;
    case 'buff': {
      const nm = { att: 'ataque', def: 'defensa', spd: 'velocidad' }[s.stat];
      return `${v > 0 ? '+' : ''}${v} de ${nm} a una tropa ${s.target === 'ally' ? 'aliada' : 'enemiga'} durante ${dur} rondas.`;
    }
  }
  if (sp === 'regreso') return 'Teletransporta al héroe a su castillo libre más cercano. Gasta la mitad del movimiento restante.';
  return '';
};

/* ---------- Artefactos ---------- */
D.ARTIFACTS = {
  espada: { name: 'Espada de centurión', tier: 1, icon: '🗡️', b: { att: 2 } },
  escudo: { name: 'Escudo de roble', tier: 1, icon: '🛡️', b: { def: 2 } },
  pergamino: { name: 'Pergamino del erudito', tier: 1, icon: '📜', b: { int: 2 } },
  varita: { name: 'Varita de saúco', tier: 1, icon: '🪄', b: { pow: 2 } },
  botas: { name: 'Botas de viajero', tier: 1, icon: '👢', b: { move: 300 } },
  catalejo: { name: 'Catalejo', tier: 1, icon: '🔭', b: { vision: 3 } },
  hacha: { name: 'Hacha del titán', tier: 2, icon: '⚔️', b: { att: 4 } },
  yelmo: { name: 'Yelmo de acero', tier: 2, icon: '⛑️', b: { def: 4 } },
  tomo: { name: 'Tomo arcano', tier: 2, icon: '📘', b: { int: 4 } },
  orbe: { name: 'Orbe de tormentas', tier: 2, icon: '🔮', b: { pow: 4 } },
  bolsa: { name: 'Bolsa sin fondo', tier: 2, icon: '👛', b: { gold: 500 } },
  anillo: { name: 'Anillo de vitalidad', tier: 2, icon: '💍', b: { hp: 3 } },
  brujula: { name: 'Brújula del explorador', tier: 2, icon: '🧭', b: { move: 600, vision: 2 } },
  capa: { name: 'Capa real', tier: 3, icon: '🧥', b: { att: 2, def: 2, int: 2, pow: 2 } },
  corona: { name: 'Corona del conquistador', tier: 3, icon: '👑', b: { att: 3, def: 3, gold: 1000 } },
  amuleto: { name: 'Amuleto de celeridad', tier: 3, icon: '📿', b: { speed: 1, move: 300 } },
  caliz: { name: 'Cáliz eterno', tier: 3, icon: '🏆', b: { int: 3, pow: 3 } },
  estandarte: { name: 'Estandarte del león', tier: 3, icon: '🚩', b: { hp: 5, def: 2 } },
  guantes: { name: 'Guanteletes de hierro', tier: 1, icon: '🧤', b: { att: 1, def: 1 } },
  herradura: { name: 'Herradura de la suerte', tier: 1, icon: '🍀', b: { move: 400 } },
  gema: { name: 'Gema de la fortuna', tier: 1, icon: '💎', b: { gold: 250 } },
  lanza: { name: 'Lanza del dragón', tier: 2, icon: '🔱', b: { att: 3, def: 1 } },
  armadura: { name: 'Coraza de mithril', tier: 2, icon: '🛡️', b: { def: 4, hp: 1 } },
  tiara: { name: 'Diadema de la sabiduría', tier: 2, icon: '💠', b: { int: 3, pow: 1 } },
  cuerno: { name: 'Cuerno de guerra', tier: 2, icon: '📯', b: { speed: 1 } },
  cetro: { name: 'Cetro del archimago', tier: 3, icon: '✴️', b: { pow: 4, int: 2 } },
  cinturon: { name: 'Cinturón del gigante', tier: 3, icon: '🎗️', b: { hp: 6, att: 2 } },
};
D.BONUS_NAME = { att: 'Fuerza', def: 'Defensa', int: 'Inteligencia', pow: 'Potencia', move: 'Movimiento', vision: 'Visión', gold: 'Oro al día', hp: 'Vida de las criaturas', speed: 'Velocidad de las criaturas' };
D.ART_BY_TIER = { 1: [], 2: [], 3: [] };
for (const [k, a] of Object.entries(D.ARTIFACTS)) D.ART_BY_TIER[a.tier].push(k);
D.artTip = function (id) {
  const a = D.ARTIFACTS[id];
  const tierName = ['', 'Menor', 'Mayor', 'Reliquia'][a.tier];
  const bonus = Object.entries(a.b).map(([k, v]) => `+${v} ${D.BONUS_NAME[k]}`).join(', ');
  return `<div class="tipHead">${typeof Art !== 'undefined' ? Art.artImg(id, 2) : a.icon}<b>${U.esc(a.name)}</b></div> <span class="muted">· ${tierName}</span><br>${bonus}`;
};

/* ---------- Objetos del mapa ---------- */
D.MINES = {
  wood: { name: 'Aserradero', res: 'wood', amt: 2 },
  ore: { name: 'Cantera', res: 'ore', amt: 2 },
  sulfur: { name: 'Mina de azufre', res: 'sulfur', amt: 1 },
  gems: { name: 'Mina de gemas', res: 'gems', amt: 1 },
  crystal: { name: 'Mina de cristal', res: 'crystal', amt: 1 },
  mercury: { name: 'Pozo de mercurio', res: 'mercury', amt: 1 },
  gold: { name: 'Mina de oro', res: 'gold', amt: 1000 },
};
D.SITES = {
  altar_att: { name: 'Campo de entrenamiento', icon: '⚔️', desc: '+1 Fuerza (una vez por héroe).', stat: 'att' },
  altar_def: { name: 'Bastión del vigía', icon: '🛡️', desc: '+1 Defensa (una vez por héroe).', stat: 'def' },
  altar_int: { name: 'Biblioteca perdida', icon: '📚', desc: '+1 Inteligencia (una vez por héroe).', stat: 'int' },
  altar_pow: { name: 'Círculo de piedras', icon: '🕯️', desc: '+1 Potencia (una vez por héroe).', stat: 'pow' },
  fountain: { name: 'Fuente mágica', icon: '⛲', desc: 'Restaura todo el maná (una vez al día).' },
  shrine: { name: 'Santuario', icon: '🏛️', desc: 'Enseña un hechizo.' },
  stable: { name: 'Establo', icon: '🐎', desc: '+500 de movimiento hoy (una vez al día).' },
  tower: { name: 'Torre de vigía', icon: '🗼', desc: 'Revela el terreno en un gran radio.' },
  academy: { name: 'Academia en ruinas', icon: '🎓', desc: '+1000 de experiencia (una vez por héroe).' },
  windmill: { name: 'Molino', icon: '🌾', desc: 'Cada semana guarda unos recursos para el primero que lo visite.', spr: 'obj_windmill' },
  tree: { name: 'Árbol del conocimiento', icon: '🌳', desc: 'El héroe sube un nivel (una vez por héroe).', spr: 'obj_tree' },
};
D.PICKUPS = {
  campfire: { name: 'Hoguera abandonada', desc: 'Oro y algún recurso olvidados junto al fuego.', spr: 'obj_campfire' },
  wagon: { name: 'Carro abandonado', desc: 'Puede llevar un artefacto o recursos... o nada.', spr: 'obj_wagon' },
  remains: { name: 'Restos de un aventurero', desc: 'Quizá conserve algo de valor.', spr: 'obj_remains' },
};
D.BANKS = {
  crypt: { name: 'Cripta', desc: 'Custodiada por muertos vivientes. Guarda oro y, a veces, un artefacto.', spr: 'obj_crypt' },
};

/* ---------- Experiencia ---------- */
D.XP_TABLE = [0, 0, 1000, 2000, 3200, 4600, 6200, 8000, 10000, 12200, 14700, 17500, 20600];
D.xpForLevel = function (L) {
  if (L < D.XP_TABLE.length) return D.XP_TABLE[L];
  let v = D.XP_TABLE[D.XP_TABLE.length - 1];
  for (let i = D.XP_TABLE.length; i <= L; i++) v = Math.round(v * 1.2);
  return v;
};
D.LEVEL_WEIGHTS = [{ att: 35, def: 35, int: 15, pow: 15 }, { att: 15, def: 15, int: 35, pow: 35 }];

/* ---------- Habilidades ----------
   Cada héroe aprende como mucho 4, con tres niveles (básico, avanzado, experto). Al subir de nivel elige
   un atributo y una habilidad: una nueva si le queda hueco o un nivel más de una que ya conoce.
   v: valor de cada nivel · w: peso al ofrecerla a un héroe de fuerza y a uno de magia */
D.SKILL_MAX = 4;
D.SKILL_LV = ['', 'Básico', 'Avanzado', 'Experto'];
D.SKILLS = {
  logistica: { name: 'Logística', icon: 'art_botas', v: [10, 20, 30], w: [5, 3], desc: v => `+${v}% de movimiento en el mapa.` },
  exploracion: { name: 'Exploración', icon: 'art_catalejo', v: [1, 2, 3], w: [3, 3], desc: v => `+${v} de radio de visión en el mapa.` },
  finanzas: { name: 'Finanzas', icon: 'art_bolsa', v: [100, 200, 350], w: [3, 3], desc: v => `+${v} de oro al día.` },
  aprendizaje: { name: 'Aprendizaje', icon: 'art_tomo', v: [10, 20, 30], w: [3, 4], desc: v => `+${v}% de experiencia.` },
  ataque: { name: 'Ataque', icon: 'art_hacha', v: [10, 20, 30], w: [6, 2], desc: v => `+${v}% de daño cuerpo a cuerpo de sus tropas.` },
  arqueria: { name: 'Tiro con arco', icon: 'sk_arco', v: [10, 25, 50], w: [5, 2], desc: v => `+${v}% de daño a distancia de sus tropas.` },
  armadura: { name: 'Armadura', icon: 'art_yelmo', v: [5, 10, 15], w: [6, 3], desc: v => `−${v}% de daño recibido por sus tropas.` },
  primeros: { name: 'Primeros auxilios', icon: 'sk_cruz', v: [10, 20, 30], w: [3, 4], desc: v => `Tras ganar un combate recupera el ${v}% de sus criaturas caídas.` },
  balistica: {
    name: 'Balística', icon: 'sk_catapulta', v: [1, 2, 3], w: [4, 2],
    desc: v => ['', 'En un asedio eliges el blanco de la catapulta.', 'Eliges el blanco y la catapulta dispara dos veces por ronda.', 'Eliges el blanco, dos disparos por ronda y la catapulta nunca falla.'][v],
  },
  hechiceria: { name: 'Hechicería', icon: 'art_varita', v: [15, 30, 50], w: [1, 6], desc: v => `+${v}% al daño y la curación de sus hechizos.` },
  misticismo: { name: 'Misticismo', icon: 'art_orbe', v: [2, 4, 6], w: [1, 5], desc: v => `+${v} de maná recuperado cada día.` },
  resistencia: { name: 'Resistencia', icon: 'sk_resist', v: [15, 30, 50], w: [3, 4], desc: v => `−${v}% de daño de los hechizos enemigos a sus tropas.` },
};
/* Habilidad con la que empieza cada clase (de fuerza, de magia) de cada facción */
D.START_SKILL = {
  alba: ['armadura', 'primeros'], bosque: ['arqueria', 'exploracion'], torre: ['finanzas', 'hechiceria'],
  necro: ['ataque', 'aprendizaje'], abismo: ['logistica', 'misticismo'], clanes: ['balistica', 'resistencia'],
};
D.skillVal = (k, lv) => (lv > 0 ? D.SKILLS[k].v[Math.min(3, lv) - 1] : 0);
D.skillTip = function (k, lv) {
  const S = D.SKILLS[k];
  let h = `<div class="tipHead">${typeof Art !== 'undefined' ? Art.uiImg(S.icon, 2) : ''}<b>${S.name}</b></div>`;
  if (lv) h += ` <span class="muted">· ${D.SKILL_LV[lv]}</span><br>${S.desc(D.skillVal(k, lv))}`;
  for (let l = 1; l <= 3; l++) if (l !== lv) h += `<br><span class="muted">${D.SKILL_LV[l]}: ${S.desc(D.skillVal(k, l))}</span>`;
  if (k === 'balistica' && !lv) h += '<br><span class="muted">Sin ella, la catapulta apunta al azar y falla a menudo.</span>';
  return h;
};

D.countWord = n => n < 5 ? 'Unos pocos (1-4)' : n < 10 ? 'Varios (5-9)' : n < 20 ? 'Un grupo (10-19)' : n < 50 ? 'Muchos (20-49)' : n < 100 ? 'Una horda (50-99)' : 'Una legión (100+)';
D.DIFFICULTY = ['Fácil', 'Normal', 'Difícil', 'Experto'];
/* rare: lo que se tiene del recurso raro de la facción; de los otros tres, la mitad */
D.START_RES = [
  { gold: 10000, wood: 20, ore: 20, rare: 8 },
  { gold: 7500, wood: 15, ore: 15, rare: 5 },
  { gold: 5000, wood: 10, ore: 10, rare: 3 },
  { gold: 3500, wood: 6, ore: 6, rare: 2 },
];
D.startRes = function (i, fac) {
  const s = D.START_RES[i] || D.START_RES[1], own = D.FACTIONS[fac] ? D.FACTIONS[fac].rare : 'crystal';
  const out = { gold: s.gold, wood: s.wood, ore: s.ore };
  for (const r of D.RARE) out[r] = r === own ? s.rare : Math.floor(s.rare / 2);
  return out;
};
/* Ventajas de la IA según la dificultad: ingresos, crecimiento de criaturas, recursos iniciales, días de tregua
   y lo segura que quiere estar antes de atacar (relación de fuerzas) */
D.AI_LEVEL = [
  { income: 0.85, growth: 1, start: 1, truce: 10, attack: 1.6, fight: 1.6 },
  { income: 1.1, growth: 1.1, start: 1, truce: 6, attack: 1.35, fight: 1.5 },
  { income: 1.35, growth: 1.3, start: 0, truce: 3, attack: 1.2, fight: 1.35 },
  { income: 1.6, growth: 1.5, start: 0, truce: 1, attack: 1.1, fight: 1.25 },
];
