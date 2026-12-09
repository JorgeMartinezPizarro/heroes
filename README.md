# Reinos y Héroes

Juego de estrategia por turnos para el navegador, al estilo de los clásicos de héroes y castillos. Está hecho en HTML, CSS y JavaScript, sin dependencias ni paso de compilación.

## Cómo jugar

Abre `index.html` con doble clic y juega contra la IA o con varios jugadores en la misma pantalla. Así abierto, las partidas se guardan en el navegador.

El menú principal es el de siempre: «Continuar» (la partida más reciente), «Nueva partida», «Cargar partida», «Opciones», «Cómo se juega» y «Salir». Se maneja también con las flechas e Intro, y Esc vuelve a él.

Con el servidor del juego (abajo) se añaden dos cosas:

- **Partidas guardadas en el servidor.** «Guardar» pide un nombre; con un nombre que ya existe, se sobrescribe. Cada partida tiene además su propio autoguardado, que se hace al pulsar «Fin de turno» (y al empezar la partida). Guarda siempre el último final de turno, nunca lo que pasa a mitad: si un combate sale mal, al cargarlo vuelves al final del turno anterior. Lo que hagas a mitad de un turno no se autoguarda. Una pestaña antigua no puede pisar el autoguardado de una partida más avanzada.
- **Partidas en línea con amigos, por invitación.** Pulsa «Nueva partida»: la partida existe desde ese momento, con su identificador (`?partida=ID`), y se guarda sola en el servidor con todos sus ajustes. Escribe tu nombre y pon a cada amigo como «Invitado (en línea)». Su tarjeta muestra su invitación (un enlace), con «Copiar» y, en el móvil, «Compartir» (WhatsApp, correo...). Tu amigo no necesita tener el juego abierto: le basta con el enlace. Cuando estéis listos, «Empezar partida».
- **Varias partidas a la vez.** Las partidas por empezar y las que están en marcha quedan en «Cargar partida», junto a las guardadas. Puedes cerrar el navegador con una partida a medio preparar y seguir con ella otro día. «Descartar partida» borra una que ya no quieres.

### Invitaciones e identidad

- Nadie se une al azar: solo se entra con una invitación.
- Al abrir la invitación, lo primero es elegir el nombre. Con eso la invitación queda aceptada y el nombre, fijo para toda la partida. El navegador lo recuerda para la próxima invitación.
- Si tu amigo abre la invitación antes de que empiece la partida, elige su nombre y espera dentro de ella: ve a los jugadores y el mapa mientras los preparas, sin poder cambiarlos, y en cuanto pulses «Empezar partida», entra él solo. También puede cerrar la página: la partida queda en su «Cargar partida» y vuelve con el mismo enlace.
- Quien la crea ve al momento quién ha aceptado y quién está conectado. La invitación de cada puesto no cambia mientras siga siendo «Invitado»; al cambiar ese puesto, su enlace deja de valer (y si ya la había aceptado, se avisa antes).
- Al empezar, la partida conserva su identificador y sus invitaciones. Sin invitados, se juega en este navegador y deja de estar en el servidor como partida por empezar.
- Mientras una invitación no se acepta, la partida puede empezar, pero cuando le toca a ese jugador, se le espera.
- Cada enlace lleva un código secreto propio y entra siempre como ese jugador, desde cualquier navegador. No compartas el tuyo: quien lo abre juega como tú.
- En la barra de direcciones solo queda `?partida=ID`, sin el código. Si alguien la copia, no entra como nadie: sin la invitación no se entra.
- Cada navegador recuerda sus partidas en línea, en «Cargar partida»:
  - Las que creó: las por empezar («Abrir», para seguir preparándolas) y las que están en marcha, con todas sus invitaciones («Invitaciones», para copiarlas o compartirlas otra vez y ver quién las ha aceptado).
  - Aquellas en las que entró, también las invitaciones que abrió y aún no aceptó («Aceptar»).
  - En el menú principal, «Cargar partida» avisa si te toca en alguna, si tienes invitaciones o partidas por empezar. «Continuar» lleva a la más reciente, guardada o en línea.
- La partida fija su identificador y quién es quién. El servidor guarda los nombres y rechaza que se cambie un jugador por la IA o se suba otra partida en su lugar.
- La partida espera siempre a cada jugador: nada se juega por él. Se guarda sola en el servidor («Guardar» lo recuerda), así que se puede dejar y seguir otro día.

Las partidas guardadas del servidor van unidas a cada navegador, mediante un código que se ve en «Cargar partida». Para ver las mismas partidas en otro navegador, escribe allí ese código.

### Reglas de las partidas en línea

- Solo puede mover el jugador al que le toca. Los demás ven el mapa y un aviso de a quién esperan.
- Los turnos de la IA los juega el navegador del jugador que acaba de terminar. Al llegar al siguiente humano, la partida pasa a su navegador.
- **Combates en directo.** Un combate contra otro jugador se juega en los dos navegadores a la vez. Cada uno da las órdenes de sus tropas, por turnos, y el otro ve cada movimiento en su pantalla. Los dos navegadores tiran los mismos dados, así que el combate es idéntico en ambos.
  - Solo se puede atacar a un jugador que tiene la partida abierta. Si no está conectado, no hay combate: ni contra un jugador ni contra la IA.
  - No hay límite de tiempo ni decisiones automáticas: se espera a que cada uno dé su orden. Quien quiera puede pulsar «Auto» para que la IA dirija sus tropas.
  - Si alguien cierra el navegador o pierde la conexión, el otro ve que se le espera. El combate queda guardado en el servidor: al volver a abrir la partida, sigue exactamente donde estaba. Si no coincidís, podéis cerrar el juego y seguir el combate otro día.
  - Si el héroe que defiende sube de nivel, su dueño elige la mejora en su navegador.
  - Cuando una IA ataca a un jugador conectado, también es en directo: ese jugador defiende y el navegador que juega a la IA ve el combate.

## Servidor y contenedor

El juego y su servidor van en un solo contenedor. El servidor es Node sin dependencias (`server/server.js`) y sirve el juego y la API en el mismo dominio. Los datos se guardan en `/data`.

```sh
docker compose up -d --build
```

El juego queda en `http://localhost:8080`. Las partidas se guardan en el volumen `heroes-data`.

Sin Docker:

```sh
node server/server.js 8080
```

En este caso, los datos van a la carpeta `data/`.

Variables de entorno:

| Variable | Por defecto | Para qué sirve |
|---|---|---|
| `PORT` | `8080` | Puerto HTTP. |
| `DATA_DIR` | `/data` en el contenedor, `./data` fuera | Dónde se guardan las partidas. |
| `ACCESS_KEY` | vacía | Clave para guardar partidas y crear partidas en línea. Los enlaces de invitación funcionan sin ella. Conviene ponerla si la URL es pública. |
| `GAME_TTL_DAYS` | `120` | Días sin jugar tras los que se borra una partida en línea. |
| `ROOM_TTL_DAYS` | `30` | Días sin tocar tras los que se borra una partida que nunca llegó a empezar. |

Con `docker compose`, la clave se pasa así: `ACCESS_KEY=mi-clave docker compose up -d`.

### Publicarlo en una URL

Pon delante un proxy inverso con HTTPS, como Caddy, nginx o Traefik, que apunte al puerto 8080. También puede ir en una subruta, como `https://ejemplo.com/heroes/` (con la barra final), si el proxy quita ese prefijo antes de pasar la petición.

Los avisos en directo usan Server-Sent Events. El servidor ya envía `X-Accel-Buffering: no`. Si tu proxy guarda en búfer las respuestas, desactívalo para `/api/games/*/events`.

Con Caddy basta con esto:

```
juego.ejemplo.com {
  reverse_proxy localhost:8080
}
```

Para hacer una copia de seguridad, copia el volumen `/data`. Contiene una carpeta por navegador, con sus partidas guardadas, y una carpeta por partida en línea (también las que aún no han empezado).

## Qué incluye

- **6 facciones**, cada una con 5 criaturas, un terreno propio y un edificio especial:
  - Alianza del Alba
  - Bosque Esmeralda
  - Torre Arcana
  - Necrópolis
  - Abismo
  - Clanes Salvajes
- **Héroes** con cuatro atributos:
  - 💪 Fuerza: suma ataque a tus criaturas.
  - 🛡️ Defensa: suma defensa a tus criaturas.
  - 🧠 Inteligencia: da maná.
  - ✨ Potencia: aumenta el daño y la duración de los hechizos.

  Suben de nivel con la experiencia, y en cada nivel eligen un atributo (de dos) y una habilidad (de dos).
- **12 habilidades** de tres niveles (básico, avanzado, experto); cada héroe aprende como mucho cuatro y empieza con la de su clase:
  - de mapa: Logística, Exploración, Finanzas y Aprendizaje;
  - de combate: Ataque, Tiro con arco, Armadura, Primeros auxilios y Balística;
  - de magia: Hechicería, Misticismo y Resistencia.
- **Siete recursos**: oro, madera, mineral y cuatro raros (azufre, gemas, cristal y mercurio). Cada facción necesita sobre todo uno de los raros para sus edificios avanzados y su criatura de nivel 6:

  | Facción | Recurso raro | Foso |
  |---|---|---|
  | Alianza del Alba | Cristal | Foso de agua: detiene y resta 3 de defensa |
  | Bosque Esmeralda | Gemas | Zarzal: detiene y quita un 10% de la vida |
  | Torre Arcana | Mercurio | Runas explosivas: no detienen; cada una estalla una vez y quita un 25% |
  | Necrópolis | Mercurio | Ciénaga maldita: detiene y resta 3 de ataque y 3 de defensa |
  | Abismo | Azufre | Foso de lava: detiene y quita un 15% |
  | Clanes Salvajes | Cristal | Estacas: no detienen; quitan un 12% y 2 de defensa |

- **Castillos** con 18 edificios. Se construye uno al día en cada castillo:
  - ayuntamientos y fortificaciones: el Fuerte levanta la muralla con su puerta, el foso es distinto en cada facción, la Ciudadela añade la torre central y el Castillo dos torres laterales;
  - taberna, mercado y gremio de magos de tres niveles;
  - viviendas de criaturas.
- **Mapa procedural** en tres tamaños, con niebla y minimapa. Contiene:
  - minas y recursos sueltos (cerca de cada castillo, una mina vigilada de su recurso raro);
  - cofres, urnas y artefactos;
  - lugares que mejoran a los héroes, como altares, academias, fuentes, establos y torres de vigía;
  - campamentos donde reclutar criaturas;
  - monstruos que vigilan las casillas de alrededor.
- **Combate táctico** en un tablero de casillas hexagonales de 13×9:
  - las tropas actúan por orden de iniciativa;
  - hay criaturas voladoras, tiradores y habilidades especiales;
  - el héroe lanza un hechizo por ronda;
  - puedes elegir esperar, defender, dejar el combate en automático o huir;
  - en los asedios hay muralla, puerta, foso y torres según lo que haya construido el castillo. La catapulta del atacante las derriba en varias rondas: sin Balística apunta al azar; con ella eliges el blanco.
- **12 hechizos**: 11 de combate y uno de aventura (Regreso).
- **18 artefactos**.
- **Cinco mapas diseñados**, además del generador de mapas aleatorios. Cada uno tiene su historia, carteles, guardianes con nombre que guardan un botín y sucesos que cambian la partida a mitad:

  | Mapa | Jugadores | De qué va |
  |---|---|---|
  | El Vado de los Reyes | 2 | Dos reinos separados por un río. En la isla del centro, una hidra vieja guarda la corona del rey. |
  | La Corona de Escarcha | 2–4 | Cuatro valles helados que solo se comunican por la cumbre, donde está la ciudadela de un archimago, hasta que llega el deshielo. |
  | Las Arenas de Kesh | 2–3 | Tres oasis y una ciudad sepultada por las dunas que una tormenta deja al descubierto. |
  | El Archipiélago de la Bruma | 2–4 | Islas unidas por lenguas de arena; con la gran bajamar aparecen caminos nuevos. |
  | La Grieta del Abismo | 2–4 | Una grieta de fuego que escupe hordas cada semana mientras su fortaleza siga en manos de los demonios. |

- **IA rival** que construye, recluta, explora, conquista y defiende. Recoge los recursos del mapa con héroes secundarios, concentra el ejército en su héroe principal, deja guarnición tras sus murallas y compra en el mercado el recurso raro que le falta; en Difícil y Experto produce bastantes más criaturas. Puedes jugar contra hasta 3 IA, con varios humanos en la misma pantalla o en línea con amigos.

## Estructura

| Archivo | Contenido |
|---|---|
| `js/data.js` | Todos los datos: criaturas, facciones, edificios, hechizos y artefactos. Es el sitio para equilibrar o añadir contenido. |
| `js/sprites.js` | Sprites en pixel art dibujados como cuadrículas de letras: criaturas, héroes, retratos, vegetación, recursos y lugares. |
| `js/icons.js` | Iconos en pixel art: artefactos, hechizos, atributos, edificios y recursos en línea. |
| `js/art.js` | Motor gráfico: convierte las cuadrículas en imágenes con contorno y sombreado, genera castillos y minas por facción y pinta el terreno píxel a píxel. |
| `js/mapgen.js` | Generador de mapas aleatorios (terreno, caminos y colocación de objetos) y constructor de los mapas diseñados. |
| `js/maps.js` | Mapas diseñados: cada uno es una cuadrícula de texto (un carácter por casilla, con su leyenda al principio del archivo), con su historia, carteles, guardianes y sucesos. Para hacer un mapa nuevo, basta con añadir otro a la lista. |
| `js/game.js` | Reglas: movimiento, economía, interacciones, turnos y experiencia. |
| `js/combat.js` | Motor de combate, IA de combate y su dibujo. |
| `js/ai.js` | IA del mapa de aventura. |
| `js/render.js` | Dibujo del mapa y del minimapa con canvas. |
| `js/ui.js` | Paneles, ventanas de castillo y héroe, y controles. |
| `js/menu.js` | Menú principal, «Nueva partida» (la preparación de la partida), «Cargar partida», opciones y ayuda. |
| `js/net.js` | Conexión con el servidor y partidas guardadas, en el servidor o en el navegador. |
| `js/online.js` | Partidas en línea: invitaciones, turnos y sincronización. |
| `js/room.js` | Partidas por empezar: existen y se guardan desde «Nueva partida»; los invitados esperan en ellas. |
| `server/server.js` | Servidor: sirve el juego, guarda las partidas y coordina las partidas en línea. |

## Atajos

| Tecla | Acción |
|---|---|
| E | Fin de turno |
| N | Siguiente héroe |
| H | Ficha del héroe |
| B | Hechizos |
| C | Castillo |
| G | Rejilla |
| Espacio | Mover |
| Flechas o arrastrar | Desplazar el mapa |

En combate:

| Tecla | Acción |
|---|---|
| W | Esperar |
| D | Defender |
| A | Automático |
| S | Hechizo |
