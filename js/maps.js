'use strict';
/* Mapas diseñados: trazado fijo, con nombre, historia, carteles, guardianes con nombre y sucesos.
   Cada mapa es una cuadrícula de texto: cada carácter es una casilla y su significado está en la leyenda
   (MAP_KEY, más la del propio mapa, que puede añadir o cambiar caracteres). La semilla de la partida solo
   decide los detalles: qué monstruo, qué artefacto, cuántos recursos.

   Leyenda común:
     .  pradera     ,  tierra     :  arena     *  nieve     "  pantano     ;  páramo ígneo     ~  agua
     T  bosque (infranqueable)    ^  montaña o roca    #  camino    =  puente o calzada (camino sobre tierra)
     1-4  castillos de salida de los jugadores (los que sobran quedan neutrales)
     w  aserradero   o  cantera   g  mina de oro (vigilada)   r  mina del recurso raro del castillo más cercano
     q  mina de un recurso raro al azar (vigilada)   $  montón de recursos   c  cofre   u  urna   f  hoguera
     v  carro   x  restos   a  artefacto menor   A  artefacto mayor (vigilado)   !  reliquia (vigilada)
     m  monstruo (según la distancia a los jugadores)   M  monstruo más fuerte
     F  fuente   E  establo   W  molino   Y  árbol del conocimiento   L  torre de vigía   K  academia
     S  santuario   @  altar (un atributo al azar)   D  campamento de criaturas   C  cripta
   En la leyenda de cada mapa:
     { type: 'castle', name, fac, garrison: nivel 1-6, built: [...] }  castillo neutral
     { type: 'monster', cid, n: [mín, máx], name, loot: { gold, art: nivel } }  guardián con nombre (y botín)
     { type: 'sign', title, text }  cartel: se lee al visitarlo
     { spot: 'x' }  punto donde aparecen los monstruos de un suceso
     { barrier: 'nombre', t, obst, to }  casillas que cambian con un suceso (obst: cerradas; to: terreno al abrirse)
     guard: nivel | 'auto' | 'auto2' | 'auto3' | 'half' (la mitad de las veces) | 0 (sin guardián) | { cid, n, name }
   Sucesos (events): el día indicado, si se cumple la condición (if: { alive: etiqueta } o { neutral: etiqueta }),
   se anuncian a todos y pueden abrir una barrera (open) o hacer aparecer monstruos (spawn); si no, else. */
const MAP_KEY = {
  '.': { t: 0 }, ',': { t: 1 }, ':': { t: 2 }, '*': { t: 3 }, '"': { t: 4 }, ';': { t: 5 }, '~': { t: 6 },
  T: { obst: 1 }, '^': { obst: 2 }, '#': { road: 1 }, '=': { road: 1, t: 1 },
  w: { type: 'mine', kind: 'wood' }, o: { type: 'mine', kind: 'ore' },
  g: { type: 'mine', kind: 'gold', guard: 'auto2' }, r: { type: 'mine', kind: 'own', guard: 1 }, q: { type: 'mine', kind: 'rare', guard: 'auto2' },
  $: { type: 'res' }, c: { type: 'chest', guard: 'half' }, u: { type: 'urn' }, f: { type: 'campfire' }, v: { type: 'wagon' }, x: { type: 'remains' },
  a: { type: 'art', tier: 1, guard: 'half' }, A: { type: 'art', tier: 2, guard: 'auto2' }, '!': { type: 'art', tier: 3, guard: 4 },
  m: { type: 'monster' }, M: { type: 'monster', plus: 1 },
  F: { type: 'site', kind: 'fountain' }, E: { type: 'site', kind: 'stable' }, W: { type: 'site', kind: 'windmill' },
  Y: { type: 'site', kind: 'tree', guard: 'auto3' }, L: { type: 'site', kind: 'tower' }, K: { type: 'site', kind: 'academy', guard: 'auto2' },
  S: { type: 'site', kind: 'shrine' }, '@': { type: 'site', kind: 'altar', guard: 'half' }, D: { type: 'dwelling' }, C: { type: 'bank' },
};

const MAPS = [
  {
    id: 'vado', name: 'El Vado de los Reyes', players: [2, 2],
    desc: 'Dos reinos hermanos separados por un río. Un duelo en un mapa pequeño.',
    intro: 'Cuando murió el viejo rey Aldric, sus dos hijos se repartieron el reino con el río como frontera. Ninguno de los dos se conformó nunca con su mitad.\n\nLa corona de Aldric se perdió en la isla del río, donde anida la Madre del Vado, una hidra tan vieja como el reino. Quien se atreva a cruzar y recuperarla será rey de las dos orillas.',
    starts: [{ name: 'Roca del Oeste', fac: 'alba' }, { name: 'Torre del Este', fac: 'necro' }],
    key: {
      H: { type: 'monster', cid: 'hidra', n: [10, 13], name: 'La Madre del Vado', tag: 'H', loot: { gold: 2000 } },
      G: { type: 'monster', cid: 'trol', n: [4, 6], name: 'Los trols del vado' },
      '!': { type: 'art', tier: 3, guard: 0 }, Y: { type: 'site', kind: 'tree', guard: 0 },
      s: { spot: 's' },
      b: { type: 'sign', title: 'Camino del Puente del Rey', text: 'El puente lleva a la isla de la Madre del Vado. Nadie lo cruza desde que la hidra hizo allí su nido.' },
      d: { type: 'sign', title: 'El vado de los trols', text: 'Aquí el río se cruza a pie... si los trols lo permiten. Cobran el paso en carne.' },
    },
    events: [
      { day: 10, if: { alive: 'H' }, title: 'Las crías de la Madre', text: 'Los huevos de la Madre del Vado han eclosionado. Sus crías bajan por el río y se instalan en los otros dos pasos: el vado de los trols y la ciénaga del sur.', spawn: [{ at: 's', cid: 'hidra', n: [3, 4], name: 'Cría de la Madre' }] },
    ],
    rows: [
      '^^^^^^^^^^^^^^^~~~~~~^^^^^^^^^^^^^^^',
      '^^^^^^^^^^^^^^^~~~~~~^^^^^^^^^^^^^^^',
      'T.^^^^^^^^^^^..~~~~~~,,^^^^^^^^^^^,T',
      'T.a...S....T...~~~~~~,,,T,,,,S,,,a,T',
      'T.TTT....T.d...~~~~~~,,,d,T,,,,TTT,T',
      'TTTTTT.m...u...""G""",,,u,,,m,TTTTTT',
      'TTTTTT......#.."""s"",,#,,,,,,TTTTTT',
      'TTTTTT...T.#f..~~~~~~,,f#,T,,,TTTTTT',
      'T..TT..T..#.....~~~~,,,,,#,,T,,TT,,T',
      'T.T......#.TTTT.~~~~,TTTT,#,,,,,,T,T',
      'T...$.T.v#TTTTT.~~~~,TTTTT#v,T,$,,,T',
      'T.......#.TTTT..~~~~,,TTTT,#,,,,,,,T',
      'TTT...c.#...T..~~~~~~,,T,,,#,c,,,TTT',
      'TTT.w...#.....~~~~~~~~,,,,,#,,,w,TTT',
      'TTT....D#$.r.~~~~^^~~~~,r,$#D,,,,TTT',
      'TTT..m..#....~~~^^^^~~~,,,,#,,m,,TTT',
      'TTT.....#.L.~~~.^^^^,~~~,L,#,,,,,TTT',
      'TTT...1.#...~~~...!,,~~~,,,#,2,,,TTT',
      'TTT.@.######===##H###===######,@,TTT',
      'TT....#.....~~~.^Y^^,~~~,,,,,#,,,,TT',
      'T...$..#.b$..~~~^^^^~~~,,$b,#,,$,,,T',
      'T.....m#.....~~~~^^~~~~,,,,,#m,,,,,T',
      'TTTTT..#o.^^..~~~~~~~~,,^^,o#,,TTTTT',
      'T.TTTT..#.^^^...~~~~,,,^^^,#,,TTTT,T',
      'TTTTT...#.^^....~~~~,,,,^^,#,,,TTTTT',
      'TTTTT.T.c#......~~~~,,,,,,#c,T,TTTTT',
      'T.TTT.....#W.x..~~~~,,x,W#,,,,,TTT,T',
      'T.TTT.a....#.""""TT"""",#,,,,a,TTT,T',
      'T..T....TTT#""""T""T""""#TTT,,,,T,,T',
      'T.....TTTTTT"m""~~s~""m"TTTTTT,,,,,T',
      'T.....TTTTTT."""~~~~""",TTTTTT,,,,,T',
      'T..g...TTTTT.C.T"TT"T,C,TTTTT,,,g,,T',
      'T........TT.....~~~~,,,,,TT,,,,,,,,T',
      'T^^^^^^^...T...~~~~~~,,,T,,,^^^^^^^T',
      '^^^^^^^^^^^^^^.~~~~~~,^^^^^^^^^^^^^^',
      '^^^^^^^^^^^^^^T~~~~~~T^^^^^^^^^^^^^^',
    ],
  },
  {
    id: 'corona', name: 'La Corona de Escarcha', players: [2, 4], order: { 2: [1, 3], 3: [1, 2, 3] },
    desc: 'Cuatro valles al pie de una montaña helada. En la cumbre, una ciudadela.',
    intro: 'Hace siglos, el archimago Velmor subió a la cumbre con la Corona de Escarcha y heló los pasos entre los valles para que nadie lo molestara.\n\nDe Velmor no se sabe nada desde hace años, pero su ciudadela sigue en pie y su guardia, en sus puestos. Desde tu valle, el único camino sube a la cumbre. Dicen que el hielo de los pasos no durará para siempre.',
    starts: [{ name: 'Valle del Alba', fac: 'alba' }, { name: 'Hondonada Gris', fac: 'necro' }, { name: 'Prado Alto', fac: 'bosque' }, { name: 'Paso del Oso', fac: 'clanes' }],
    key: {
      '%': { barrier: 'deshielo', t: 3, obst: 2, to: 3 },
      Z: { type: 'castle', name: 'Ciudadela de Escarcha', fac: 'torre', garrison: 5, built: ['citadel', 'moat', 'dw4', 'mage1', 'mage2'] },
      B: { type: 'monster', cid: 'tormenta', n: [3, 4], name: 'Los centinelas de Velmor', loot: { gold: 1500 } },
      '!': { type: 'art', tier: 3, guard: 0 },
      b: { type: 'sign', title: 'Hielo viejo', text: 'La pared de hielo cruje. Los ancianos del valle dicen que, cuando sople el viento del sur, el paso volverá a abrirse.' },
      e: { type: 'sign', title: 'Diario de Velmor', text: '«Día 3.012. La Corona ya no me obedece: soy yo quien la obedece a ella, y solo quiere frío. Si alguien lee esto, que se la lleve antes de que se hiele la montaña entera.»' },
    },
    events: [
      { day: 15, title: 'El deshielo', text: 'Un viento cálido sopla desde el sur. Las paredes de hielo entre los valles se derrumban: los pasos vuelven a estar abiertos y tus vecinos pueden llegar hasta ti sin subir a la cumbre.', open: 'deshielo' },
    ],
    rows: [
      '^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
      '^^^^^....T....TTTTTT*^^^^^*TTTTTT,,,,,T,u,,^^^^^',
      '^^^^^^......TTTTTTTTT^^^^^TTTTTTT,,,,,,,,,,^^^^^',
      '^^^^^^...f...TTTTTTTT^^^^^TTTTTTT,$,,,,L,T,^^^^^',
      '^^^^^......o.TTTTTTTT^^^^^TTTTTTT,,,w,,,,,,^^^^^',
      '^............T.TTTT**^^^^^^TTTTT,,,,,,,,,$,,^^,^',
      '^..T.$.......T..T.****^^^^^*****,m,,,,,,,,,,,,,^',
      '^u.........W...T..*q**^^^^**g*c,,,,D,,,,,,,,,,,^',
      '^..L....1........$****%%%%*****,$,,,,##2,,,,,,,^',
      '^T......#..m.r.T..*T**%%%%%***,,,,,m#,,,,,,,f,T^',
      '^.......#........@*b**^^^^^*bT,F,T,#,,,,,,,,,,,^',
      '^...w....#.$.....*****^^^^^***,,,##,$,m,W,,o,,,^',
      '^......D.m#..TTT.*c***^^^^^T*a,a#,T,,,,,,,,,,T,^',
      '^..$.......#TTTTT***^^^^^^^^***#,TTT,,r,,TTTTT,^',
      '^.....m...T#.TTTT**^^^^^^^^^^^*#TTTT,,,,,,,TTTT^',
      '^TTTT...$...#.TT*^^^^^^^^^^^^^^#TTTT,,T,T,TTTTT^',
      '^TTTTT*...F.a####*^^********^^*#*TT,,,,,,TTTTTT^',
      '^TTTTT*c*....**^*M***m********M*^****@,$,,TTTTT^',
      '^TTTTT****T*a*^^^*#**********#*^^**c******TTTTT^',
      '^TTTTT*g**b***^^^**#****!***#**^^^***bT*q**TTTT^',
      '^TTTTT******T^^^***A#***B***#***^^^********TTT*^',
      '^*TTT^^**%^^^^^^*****#*****#c*m*^^^*******^^^^^^',
      '^^^^^^^^%%^^^^^^*****#****#*****^^^^^^%%^^^^^^^^',
      '^^^^^^^^%%^^^^^^******#***#*****^^^^^^%%^^^^^^^^',
      '^^^^^^^^%%^^^^^^******#*Z#**Y***^^^^^^%%^^^^^^^^',
      '^^^^^^^^%%^^^^^^****K**###******^^^^^^%%^^^^^^^^',
      '^^^^^^*******^^^*m****#***#*****^^^^^^%**^^TTT*^',
      '^*TTT********^^^*****#*****#****^^^T******TTTTT^',
      '^TTTT**q*Tb***^^^**##******e#**^^^***b**g*TTTTT^',
      '^TTTTT******c**^^*#*****S****#*^^^*a*T****TTTTT^',
      '^TTTTT,,$,@****^*M********m***M*^**....*c*TTTTT^',
      '^TTTTTT,,,,,,TT*#*^^********^^*####a.F...*TTTTT^',
      '^TTTTT,T,T,,TTTT#^^^^^^^^^^^^^^*TT.#...$...TTTT^',
      '^TTTT,,,,,,,TTTT#*^^^^^^^^^^^**TTTT.#T...m.....^',
      '^,TTTTT,,r,,TTT,#***^^^^^^^^***TTTTT#.......$..^',
      '^,T,,,,,,,,,,T,#a,a*T^^^^^***c*.TTT..#m.D......^',
      '^,,,o,,W,m,$,##,,,***^^^^^*****.....$.#....w...^',
      '^,,,,,,,,,,,#,T,F,Tb*^^^^^**b*@........#.......^',
      '^T,f,,,,,,,#m,,,,,***%%%%%**T*..T.r.m..#......T^',
      '^,,,,,,,4##,,,,$,*****%%%%****$........3....L..^',
      '^,,,,,,,,,,,D,,,,c*g**^^^^**q*..T...W.........u^',
      '^,,,,,,,,,,,,,m,*****^^^^^****.T..T.......$.T..^',
      '^,^^,,$,,,,,,,,,TTTTT^^^^^^**TTTT.T............^',
      '^^^^^,,,,,,w,,,TTTTTTT^^^^^TTTTTTTT.o......^^^^^',
      '^^^^^,T,L,,,,$,TTTTTTT^^^^^TTTTTTTT...f...^^^^^^',
      '^^^^^,,,,,,,,,,TTTTTTT^^^^^TTTTTTTTT......^^^^^^',
      '^^^^^,,u,T,,,,,TTTTTT*^^^^^*TTTTTT....T....^^^^^',
      '^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
    ],
  },
  {
    id: 'kesh', name: 'Las Arenas de Kesh', players: [2, 3], order: { 2: [2, 3] },
    desc: 'Tres oasis en el desierto y, entre ellos, la ciudad que se tragó la arena.',
    intro: 'Kesh fue la ciudad más rica del desierto hasta que una tormenta de arena la sepultó en una sola noche. Desde entonces las dunas guardan sus tesoros, sus criptas y a su última reina.\n\nLos viejos caravaneros dicen que lo que entierra una tormenta lo desentierra otra. Mientras tanto, los oasis viven de las caravanas que cruzan el desierto... de las que llegan.',
    starts: [{ name: 'Oasis de Amar', fac: 'clanes' }, { name: 'Pozo de Sadri', fac: 'abismo' }, { name: 'Palmeral de Lun', fac: 'bosque' }],
    key: {
      '%': { barrier: 'tormenta', t: 2, obst: 2, to: 2 },
      Q: { type: 'monster', cid: 'escorpion', n: [36, 44], name: 'La Reina de Kesh', tag: 'Q', loot: { gold: 3000 } },
      '!': { type: 'art', tier: 3, guard: 0 },
      s: { spot: 's' },
      b: { type: 'sign', title: 'Piedra de las caravanas', text: 'La ruta de las caravanas une los tres oasis. En el centro, las dunas cubren lo que queda de Kesh. Ningún camino entra en la ciudad... todavía.' },
      e: { type: 'sign', title: 'Puerta de Kesh', text: 'Grabado en la piedra: «Aquí reina Ishara, señora de los escorpiones. Quien despierte a la ciudad, que pague su tributo».' },
    },
    events: [
      { day: 10, title: 'La tormenta de arena', text: 'El viento ruge toda la noche. Al amanecer, las dunas que rodeaban la ciudad han desaparecido: Kesh vuelve a ver el sol, con sus criptas abiertas y su reina despierta.', open: 'tormenta' },
      { day: 20, if: { alive: 'Q' }, title: 'El enjambre de la Reina', text: 'La Reina de Kesh ha despertado a su enjambre. Los escorpiones salen de la ciudad y se apostan en sus puertas.', spawn: [{ at: 's', cid: 'escorpion', n: [9, 13] }] },
    ],
    rows: [
      '^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
      '^::::::::::::::::::::T..TTTT:::::::::::T:::::::^',
      '^::::::T::::::::::::....b....$::::::::::^^^::::^',
      '^::^^^^^^::^::::T:.~TT.....T..::^:::::^^^^^^^:T^',
      '^:^^^^^^^^^^^:::::~~~.....T.T.o::::::^^^^^^^^^:^',
      '^:^^^^^^^^^^^:::u:T~...........:::^:^^^^^^^^^^^^',
      '^:^^^^^^^^^^^:::::.T....1.....T::::^^^^^^^^^^^^^',
      '^:^^^^^^^^^^^::::w...T..###..TT:c::^^^^^^^^^^^^^',
      '^:^^^^^^^^^^^:::::..T..F#..##T.::::^^^^^^^^^^^^^',
      '^:^^^^^^^^^^^::::^.T.T.#.TTT##.::::^^^^^^^^^^^^^',
      '^::^^^^^^^^^:::::T:...#.T...T:#r::::^^^^^^^^^^^^',
      '^:::^^^^^^^:::::::####$..TT::::#:::::^^^^^^^^^:^',
      '^::::^^^^:::::$::#m:::::T::::T:m#:$:::^^^::::::^',
      '^:::::::::::::::#:::^::::::T:::::#::::::::::^::^',
      '^::::::::::^:::#:q::::x::::::L:q::#::^:::::::::^',
      '^::::::::$::::#:::::M:::T::::::::^#::::$:::::::^',
      '^:::g:::::::##:^::::::%%%%%%:::::^:#::::::::g::^',
      '^::::::^::@#:T::::::%%%%%%%%%::v::::#@:::::::::^',
      '^:::::::::#:::::v::%%%,,,,%%%%::::^^:#:::::::::^',
      '^::::::::#::^^^:::%%,,,,,^,,,%%%:^^^^:#T^:T::::^',
      '^::::::T:#:^^^^^:%%,,sg,^,,s,,%%%^^^^^#::::::::^',
      '^T::::::#::^^^^^%%,,C,,,,,,^,,^%%^^^^^#m:T:::::^',
      '^:T::$:m#^:^^^^^%,,,,,,,,^,,,,,%%%^^^^:#::::^::^',
      '^:::::::#::^^^^^%,,,^,,,,,,,C,,,%%^^^::#:$:::::^',
      '^:^^^T::#:::^^^%%,f,^,,,!,,,,,^%%%:^:::#:::^^^:^',
      '^:^^^:::#::::::%%,,,,,,,Q,,c,,,%%%:::::#:a:^^^:^',
      '^:^^^:a:#:x::::%%,^,,c,,,,,,,f,%%%:::::#:::^^^^^',
      '^:^^^:::#::::T:%%,,^,,,,e,^,,,,%%::M::x:#:^^^^^^',
      '^:^^^:::#T:M:::%%%s^,K,,,,,,A,,%%:::::::#::^^^^^',
      '^:^^^::W#:::::::%%^,,,,,C,,,,,s%%::::::W#::^^^:^',
      '^::^::::#:::::q::%%,,,$,,,$,,,,%::q:::::#m::^^:^',
      '^:::::m:#:S::::::%%%,,,,,,,,^%%%::::S:^:#::T:::^',
      '^:::::::#:::T:v:::%%%%%%%%%%%%::::v:::::#^:::T:^',
      '^:::::u:#::::::::::%%%%%%%%%%::::::::m::#::u:::^',
      '^::T~...#.TT:m:::D:::%:%%%%%:::T::::::.T#T..:::^',
      '^:^~~~..#.T.:::::::::::^:::::::::::r....#T..~::^',
      '^:.~~~.F#...r::::::x::^^^^^::x:D::......#..~~~:^',
      '^.......#.....:::::::^^^^^^^::::::T.T...#F.~~..^',
      '^.T.$...#..T..:::::f::^^^^^:::::::.....#.......^',
      '^......2#....::::::::::::T::m:::::.....#3...$...',
      '^..T....#$.T.c::a::m:g:v::::::^:a:c....#.......^',
      '^:.......##############################........^',
      '^:w.T..T..T...:::^:$::::::::::$::::.$......w..:^',
      '^:::.T.Tb.TTT:::::::::^^^^^^^:::::::..T......::^',
      '^::::::TT.TT::::::^^^^^^^^^^^^^:::::o.^b..:::::^',
      '^:::T::::::::o:::^^^^^^^^^^^^^^^::::::::::::TT:^',
      '^:T:::::::::::::T:^^^^^^^^^^^^^::::T:^:::::::::^',
      '^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
    ],
  },
  {
    id: 'bruma', name: 'El Archipiélago de la Bruma', players: [2, 4], order: { 2: [1, 3], 3: [1, 2, 3] },
    desc: 'Islas unidas por lenguas de arena, en un mar cubierto de niebla.',
    intro: 'En el Archipiélago de la Bruma no hay barcos: solo estrechas lenguas de arena unen las islas, y quien domina las pasarelas domina el mar.\n\nEn la isla del centro brilla el Faro de Bruma. Los pescadores juran que, con la gran bajamar, el mar se retira y deja al descubierto caminos que nadie ha pisado en años.',
    starts: [{ name: 'Isla del Cardo', fac: 'alba' }, { name: 'Isla Gaviota', fac: 'torre' }, { name: 'Isla del Coral', fac: 'bosque' }, { name: 'Isla Negra', fac: 'necro' }],
    key: {
      '&': { barrier: 'bajamar', t: 6, to: 2 },
      Z: { type: 'castle', name: 'Faro de Bruma', fac: 'torre', garrison: 4, built: ['citadel', 'moat'] },
      H: { type: 'monster', cid: 'hidra', n: [7, 9], name: 'La Hidra de la Bruma', loot: { gold: 1500 } },
      '!': { type: 'art', tier: 3, guard: 0 },
      s: { spot: 's' },
      b: { type: 'sign', title: 'Marca de la marea', text: 'Una estaca con muescas: aquí el agua sube y baja. Hoy el mar cubre la arena, pero los pescadores dicen que con la gran bajamar se llega a pie a los islotes.' },
      e: { type: 'sign', title: 'Faro de Bruma', text: 'La luz del faro no se ha apagado en trescientos años. Quien lo gobierne verá venir a sus enemigos desde muy lejos.' },
    },
    events: [
      { day: 12, title: 'La gran bajamar', text: 'El mar se retira como nunca. Aparecen bancos de arena que llevan a los islotes del tesoro y, desde los islotes de las pasarelas, directamente a la isla del faro.', open: 'bajamar' },
      { day: 18, title: 'Los ahogados', text: 'Con la niebla llegan los ahogados: espectros que salen del agua y se quedan en las pasarelas, esperando a quien quiera cruzar.', spawn: [{ at: 's', cid: 'espectro', n: [10, 14] }] },
    ],
    rows: [
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
      '~~~~~~:::~:::~~~~~~~~~~~~~~~~~~~~~~::::::~~~~~~~',
      '~~~~~::::::TTT~~~~~~~~~~~~~~~~~~~~:T....:::~~~~~',
      '~~~~^:a...TTTTT~~~~~~~::::~~~~~~~:TTTT.f.L:^~~~~',
      '~~~^:......TTTTT~~~~~:g,,,:~~~~~:TTTTT.....:^~~~',
      '~~::..$........:::~~~:,,,,:~~~~::TTTT..w....::~~',
      '~~:L.....m.o.v.####s##,,,,:###::.TTT......$.a::~',
      '~::...........#c:x:::~::::::::#####..$.@.....::~',
      '~:.f.w.@....$#..:::~~~~&~~~~~::u...#.........::~',
      '~:.......1..#..T.::~~~~&~~~~~::..$.m##2..m...:~~',
      '~:.TT..$.###.....::~~~~&~~~~~::......#......T::~',
      '~:.TTT...#..#....:~~~~~&~~~~~:::F....#...o.TTT:~',
      '~:TTTTT.#m..r#.b:&&~::~&~~~~~~:::..r#.#$...TTT:~',
      '~~:TTTT#......#T:~&:A.:&~~~~~~~::T.#...#.v.TTT~~',
      '~~~:TTT#.$...T#:~~~:.c:&~~~~~~~~:##.....#..TT~~~',
      '~~~~::.#...F:::#:~~~::~&~~~~~~~:#:Tb..T.c#:T~~~~',
      '~~~~~::#u..:::~:M:~~~~~&~~~~~~:M:~::...::#:~~~~~',
      '~~~~~~:#:::::~~~:::~~~::::~~~:::~~~&::::x#:~~~~~',
      '~~~~~~#:::::~~~~~::::::,,,:~:::~~~&&~::::#~~~~~~',
      '~~~~~~#:~~~~~~~~~~:::,,,L,,:::~~~::~~~~~:s~~~~~~',
      '~~~~~~#:~~~~~~~~~~::,,,,,,,,::~~:.A:~~~~:#~~~~~~',
      '~~~~::::~~~~~~~~~~:,S,,,,,eT,::~:c.:~~~~~#::~~~~',
      '~~~:,,,:~~~~~~~~~::,,,,,,,,,,,:~~::~~~~~:,,g:~~~',
      '~~~:,,,:~~~~~~~~~:,,,,,,,,,,,,:&&&&&&&&&:,,T:~~~',
      '~~~:,,,:&&&&&&&&&:,,,,,,Z,,,Y::~~~~~~~~~:,,,:~~~',
      '~~~:g,T:~~~~~::~~:T,,,,,,,,,,::~~~~~~~~~:,,,:~~~',
      '~~~~::#~~~~~:.c:~::,K,,,,,,,T::~~~~~~~~~::::~~~~',
      '~~~~~~#:~~~~:A.:~:::,,T,H,,,::~~~~~~~~~~:#~~~~~~',
      '~~~~~~s:~~~~~::~~~:::,,,!,,:::~~~~~~~~~~:#~~~~~~',
      '~~~~~~#::::~&&~~~::::::,,::::::~~~~~:::::#~~~~~~',
      '~~~~~:#x::::&~~~:::~~~:::::~~:::~~~:::::#:~~~~~~',
      '~~~~~:#::...::~:M:~~~~~~&~~~~~:M:~:::..u#::~~~~~',
      '~~~~T:#c.T..bT:#:~~~~~~~&~::~~~:#:::F...#.::~~~~',
      '~~~TT..#.....##:~~~~~~~~&:c.:~~~:#T...$.#TTT:~~~',
      '~~TTT.v.#...#.T::~~~~~~~&:.A:&~:T#......#TTTT:~~',
      '~:TTT...$#.#r..:::~~~~~~&~::~&&:b.#r..m#.TTTTT:~',
      '~:TTT.o...#....F:::~~~~~&~~~~~:....#..#...TTT.:~',
      '~::T......#......::~~~~~&~~~~::.....###.$..TT.:~',
      '~~:...m..4##m.$..::~~~~~&~~~~::.T..#..3.......:~',
      '~::.........#...u::~~~~~&~~~~:::..#$....@.w.f.:~',
      '~::.....@.$..#####::::::::~:::x:c#...........::~',
      '~::a.$......TTT.::###:,,,T##s####.v.o.m.....L:~~',
      '~~::....w..TTTT::~~~~:,,,,:~~~:::........$..::~~',
      '~~~^:.....TTTTT:~~~~~:,,Tg:~~~~~TTTTT......:^~~~',
      '~~~~^:L.f.TTTT:~~~~~~~::::~~~~~~~TTTTT...a:^~~~~',
      '~~~~~:::....T:~~~~~~~~~~~~~~~~~~~~TTT::::::~~~~~',
      '~~~~~~~::::::~~~~~~~~~~~~~~~~~~~~~~:::~:::~~~~~~',
      '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~',
    ],
  },
  {
    id: 'grieta', name: 'La Grieta del Abismo', players: [2, 4], order: { 2: [1, 3], 3: [1, 2, 3] },
    desc: 'Una grieta de fuego parte la tierra en dos. Algo empuja desde abajo.',
    intro: 'La tierra se abrió una noche de verano y ya no volvió a cerrarse. De la Grieta sale humo, sale fuego... y cada semana sale algo peor.\n\nEn su corazón se alza Bocadeinfierno, la fortaleza que los demonios levantaron para mantenerla abierta. Mientras siga en sus manos, la Grieta escupirá demonios sobre los puentes de obsidiana. Si alguien la conquista, quizá se cierre.',
    starts: [{ name: 'Atalaya Roja', fac: 'abismo' }, { name: 'Fuerte Ceniza', fac: 'clanes' }, { name: 'Vado Verde', fac: 'bosque' }, { name: 'Torre Brasa', fac: 'alba' }],
    key: {
      Z: { type: 'castle', name: 'Bocadeinfierno', fac: 'abismo', garrison: 5, built: ['citadel', 'moat', 'dw4', 'dw5'], tag: 'Z' },
      s: { spot: 's' },
      b: { type: 'sign', title: 'Advertencia', text: '«No crucéis los puentes cuando ruja la Grieta.» Alguien lo escribió con ceniza y, debajo, con otra letra: «Ruge cada siete días».' },
      e: { type: 'sign', title: 'Corazón de la Grieta', text: 'El suelo late bajo tus pies. Bocadeinfierno mantiene la Grieta abierta: mientras siga en manos de los demonios, seguirán saliendo.' },
    },
    events: [
      { day: 8, if: { neutral: 'Z' }, title: 'La Grieta ruge', text: 'La tierra tiembla y la Grieta escupe una horda de diablillos y canes infernales sobre los puentes.', spawn: [{ at: 's', cid: ['diablillo', 'can'], value: 2600 }], else: { title: 'La Grieta, sellada', text: 'La Grieta ruge, pero Bocadeinfierno ya no es de los demonios: esta semana no sale nada.' } },
      { day: 15, if: { neutral: 'Z' }, title: 'La segunda horda', text: 'Esta vez salen demonios y súcubos. Cada semana que pasa, lo que sale de la Grieta es peor.', spawn: [{ at: 's', cid: ['demonio', 'sucubo'], value: 6500 }], else: { title: 'La Grieta, sellada', text: 'La Grieta ruge, pero Bocadeinfierno ya no es de los demonios: esta semana no sale nada.' } },
      { day: 22, if: { neutral: 'Z' }, title: 'La tercera horda', text: 'Efrits envueltos en llamas se posan sobre los puentes de obsidiana.', spawn: [{ at: 's', cid: 'efrit', value: 12000 }], else: { title: 'La Grieta, sellada', text: 'La Grieta ruge, pero Bocadeinfierno ya no es de los demonios: esta semana no sale nada.' } },
      { day: 29, if: { neutral: 'Z' }, title: 'Los Señores de la Grieta', text: 'Del fondo de la Grieta suben los Señores del Abismo. Se quedan en los puentes, esperando.', spawn: [{ at: 's', cid: 'senor_abismo', value: 18000, name: 'Señor de la Grieta' }], else: { title: 'La Grieta se cierra', text: 'Un último temblor y la Grieta se queda en silencio. Bocadeinfierno ya no es de los demonios: no volverá a salir nada.' } },
    ],
    rows: [
      '^^^^^;;;;^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
      '^^^^^^^;;;,,T,T,,,,,T,,,,,,,,,,,,,,,,TT,,,,,,,,^',
      '^^^^^^^^;$,T,,T,,,TTTTT,,,,,,,,,,,,,,,^^^^,,,,,^',
      '^^^^^^^^;;,,,,,,,,TTTTT,,,w,T,,,,,o,,^^^^^^^^^,^',
      '^^^^^^^^^;;,,,,,,,,TTTT,,,,,,,,,,,,,^^^^^^^^^^,^',
      ';^^^^^^^^^;;;,,,,q,,,,,,,,,,,,,,,,,,^^^^^^^^^,,^',
      ';;^^^^^^^^^^;######,m,,c,,,,,,1,,,,,,^^^^^,,,,,^',
      ';;;^^^^^^^^;;;,,T,,###############,$,,,,,,,,,u,^',
      '^;;;^^^^^^;;;^;;,,,,,,,,,$,,,,,,,,#,,m,W,,,,,,,^',
      '^.;;;^^^^;;;^^^;;L,,,,,,,,,,,,,b,r,#,,,,,$,^^^,^',
      '^..g;;;^;s;^^^^^;;,,,,a,,,,,,,,,,,,g#,T,,,,^^^,^',
      '^....;;;;;^^^^^^^;;;,,,,,,,,f,,,,,,,,##T,,T^^^,^',
      '^.T...m;;^^^^^^^^^^;;,,,,,,,,,,$,,,,,T#,,,T^^^,^',
      '^....;;;;^^^^^^^^^^^;;,,,,,,m,,,,TTTT,#o,,,^^^,^',
      '^.c..;;.;;^^^^^^^^^^;^;;,,T,,,,,TTTTT,#,,,T^^^,^',
      '^....T...;;^^^^^^^^^^^^;;,,,,a,,,TTT,,#,r,,^^^,^',
      '^........v;;^^^^^^^^^^^^;;,,,,,D,,,,###,,,,,^,,^',
      '^.S....C...;^^^^^^^^^^^^^;T,,;;#####,,,#,2,,,,,^',
      '^.........x;;^^^^^^^^^^^^^;,;;#,,T,,$,T,##,,,,,^',
      '^..TTT......;;^^^^^^^^^^^^;;;#,,,,T,,,T,,,,,,T,^',
      '^.TTTTT..^^^.;;^^^^^^^^^^^;;#,,,,,,,,,,,,T,,,,,^',
      '^.TTTTT..^^^.m;^^^^^^^;;;;;;s;,,,@,T,,,,,,,,w,,^',
      '^.TTTTT...^^..;;^^^^^;;;;;;^^;;,,,,,,,T,c,T,,,,^',
      '^.TTTTT........;;^^^^;;;;;;^^^;;;m,,,,,,,,,,,,,^',
      '^.............m;;;^^^;;;Z;;^^^^;;,,,,,,,,TTTTT,^',
      '^....T.c.T.......;;^^;;;;;;^^^^^;;,,^^,,,TTTTT,^',
      '^..w........T.@...;;;;;;;e^^^^^^^;m,^^^,,TTTTT,^',
      '^.....T............#s;^^^^^^^^^^^;;,^^^,,TTTTT,^',
      '^.T......T...T....#;;;^^^^^^^^^^^^;;,,,,,,TTT,,^',
      '^.....##.T.$..T..#;;.;^^^^^^^^^^^^^;;x,,,,,,,,,^',
      '^.....4.#...#####;;..T;^^^^^^^^^^^^^;,,,C,,,,S,^',
      '^..^.....###....D.....;;^^^^^^^^^^^^;;v,,,,,,,,^',
      '^.^^^..r.#..TTT...a....;;^^^^^^^^^^^^;;,,,T,,,,^',
      '^.^^^T...#.TTTTT.....T..;;^;^^^^^^^^^^;;,;;,,c,^',
      '^.^^^...o#.TTTT....m......;;^^^^^^^^^^^;;;;,,,,^',
      '^.^^^T...#T.....$..........;;^^^^^^^^^^;;m,,,T,^',
      '^.^^^T..T##........f........;;;^^^^^^^;;;;;,,,,^',
      '^.^^^....T.#g............a....;;^^^^^;s;^;;;g,,^',
      '^.^^^.$.....#.r.b.............L;;^^^;;;^^^^;;;,^',
      '^.......W.m..#........$.........;;^;;;^^^^^^;;;^',
      '^.u.........$.###############..T..;;;^^^^^^^^;;;',
      '^.....^^^^^......3......c..m.######;^^^^^^^^^^;;',
      '^..^^^^^^^^^..................q....;;;^^^^^^^^^;',
      '^.^^^^^^^^^^.............TTTT........;;^^^^^^^^^',
      '^.^^^^^^^^^..o.....T.w...TTTTT........;;^^^^^^^^',
      '^.....^^^^...............TTTTT...T..T.$;^^^^^^^^',
      '^........TT................T.....T.T..;;;^^^^^^^',
      '^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^;;;;^^^^^',
    ],
  },
];

/* ---------- Sucesos de los mapas diseñados durante la partida ---------- */
const Scen = {
  def(id) { return MAPS.find(m => m.id === id) || null; },
  /* Qué salida (1-4) le toca a cada jugador según cuántos sean */
  order(def, np) { return (def.order && def.order[np]) || [1, 2, 3, 4].slice(0, np); },
  /* Facción sugerida de la salida del jugador k (para las facciones aleatorias) */
  suggested(def, np, k) { const st = def.starts[this.order(def, np)[k] - 1]; return st && D.FAC_IDX[st.fac] !== undefined ? D.FAC_IDX[st.fac] : -1; },
  /* Cada día nuevo: los sucesos de ese día (todos los navegadores calculan lo mismo: sin Math.random) */
  onDay() {
    const sc = G.scen, d = sc && this.def(sc.id);
    if (!d) return;
    (d.events || []).forEach((e, k) => {
      if (e.day !== G.day || sc.done.includes(k)) return;
      sc.done.push(k);
      const ok = this.cond(e.if);
      const out = ok ? e : e.else;
      if (ok) {
        if (e.open) this.open(e.open);
        if (e.spawn) this.spawn(e.spawn, k);
      }
      if (out) {
        sc.news.push({ day: G.day, title: out.title, text: out.text });
        UI.feed(`${out.title}.`);
      }
    });
  },
  cond(c) {
    if (!c) return true;
    const o = id => G.objects.find(q => q.id === id);
    if (c.alive) return !!o(G.scen.tags[c.alive]);
    if (c.neutral) { const q = o(G.scen.tags[c.neutral]); return !!q && q.owner < 0; }
    return true;
  },
  open(name) {
    const list = G.scen.barriers[name] || [];
    for (const [i, t] of list) { G.obst[i] = 0; if (t !== undefined) G.terrain[i] = t; }
    G.terrainRev = (G.terrainRev || 0) + 1;
    if (typeof R !== 'undefined' && R.layer) R.prerender();
  },
  spawn(list, k) {
    const r = U.seeded(((G.seed || 1) * 31 + G.day * 977 + k) >>> 0);
    const mult = [0.8, 1, 1.15, 1.3][G.settings.difficulty] || 1;
    for (const sp of list) {
      for (const i of G.scen.spots[sp.at] || []) {
        // en su punto o en la casilla libre más cercana (un monstruo de la vez anterior puede seguir allí)
        const at = this.freeNear(i % G.w, (i / G.w) | 0);
        if (!at) continue;
        const cid = Array.isArray(sp.cid) ? U.pick(sp.cid, r) : sp.cid;
        const n0 = sp.value ? sp.value / D.unitValue(cid) * (0.85 + r() * 0.3) : U.ri(sp.n[0], sp.n[1], r);
        const o = Game.addObj({ type: 'monster', x: at.x, y: at.y, cid, n: Math.max(1, Math.round(n0 * mult)) });
        if (sp.name) o.name = sp.name;
      }
    }
  },
  freeNear(x0, y0) {
    for (let d = 0; d <= 2; d++) for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
      const x = x0 + dx, y = y0 + dy;
      if (!Game.inb(x, y) || !Game.passable(x, y) || Game.objAt(x, y) || Game.castleAt(x, y) || G.heroes.some(h => h.x === x && h.y === y)) continue;
      return { x, y };
    }
    return null;
  },
  /* Texto de la historia o de un cartel: párrafos separados por una línea en blanco */
  html(text) { return String(text || '').split(/\n\n+/).map(p => `<p>${U.esc(p)}</p>`).join(''); },
  /* Al empezar su turno, cada jugador lee lo que ha pasado desde la última vez (la historia, el primer día) */
  async news(p) {
    const sc = G.scen;
    if (!sc || !sc.news) return;
    const from = p.news || 0;
    if (from >= sc.news.length) return;
    p.news = sc.news.length;
    for (const n of sc.news.slice(from)) {
      if (n.intro) {
        const d = this.def(sc.id);
        await UI.msg(U.esc(n.title), `<div class="story">${this.html(n.text)}<p class="storyGoal">${Art.uiImg('art_corona', 2)} Vence a todos tus rivales: que no les quede ni castillo ni héroe.</p></div>`, ['A la aventura']);
        if (!d) continue;
      } else {
        await UI.msg(U.esc(n.title), `<div class="story"><p class="storyDay">Día ${n.day}</p>${this.html(n.text)}</div>`);
      }
    }
  },
};
