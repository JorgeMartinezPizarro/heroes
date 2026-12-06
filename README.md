# Reinos y Héroes

Juego de estrategia por turnos para el navegador, al estilo de los clásicos de héroes y castillos. Está hecho en HTML, CSS y JavaScript, sin dependencias ni paso de compilación.

## Cómo jugar

Abre `index.html` con doble clic y juega contra la IA o con varios jugadores en la misma pantalla. Así abierto, las partidas se guardan en el navegador.

Con el servidor del juego (abajo) se añaden dos cosas:

- **Partidas guardadas en el servidor.** «Guardar» pide un nombre; con un nombre que ya existe, se sobrescribe. Cada partida tiene además su propio autoguardado, que se pone al día durante el turno y al cerrar la pestaña. Una pestaña antigua no puede pisar el autoguardado de una partida más avanzada.
- **Partidas en línea con amigos.** En el menú, pon a tus amigos como «Amigo (en línea)» y envía a cada uno el enlace que aparece al crear la partida. Cada enlace es personal: quien lo abre juega con ese color, desde su navegador. La partida se guarda sola en el servidor y aparece en el menú, en «Partidas en línea».

Las partidas del servidor van unidas a cada navegador, mediante un código que se ve en «Partidas guardadas». Para ver las mismas partidas en otro navegador, escribe allí ese código.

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

Para hacer una copia de seguridad, copia el volumen `/data`. Contiene una carpeta por navegador, con sus partidas guardadas, y una carpeta por partida en línea.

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

  Suben de nivel con la experiencia, y en cada nivel eliges entre dos mejoras.
- **Castillos** con 17 edificios. Se construye uno al día en cada castillo:
  - ayuntamientos, fortificaciones y torres de flechas;
  - taberna, mercado y gremio de magos de tres niveles;
  - viviendas de criaturas.
- **Mapa procedural** en tres tamaños, con niebla y minimapa. Contiene:
  - minas y recursos sueltos;
  - cofres, urnas y artefactos;
  - lugares que mejoran a los héroes, como altares, academias, fuentes, establos y torres de vigía;
  - campamentos donde reclutar criaturas;
  - monstruos que vigilan las casillas de alrededor.
- **Combate táctico** en una cuadrícula de 12×8:
  - las tropas actúan por orden de iniciativa;
  - hay criaturas voladoras, tiradores y habilidades especiales;
  - el héroe lanza un hechizo por ronda;
  - puedes elegir esperar, defender, dejar el combate en automático o huir.
- **12 hechizos**: 11 de combate y uno de aventura (Regreso).
- **18 artefactos**.
- **IA rival** que construye, recluta, explora, conquista y defiende. Puedes jugar contra hasta 3 IA, con varios humanos en la misma pantalla o en línea con amigos.

## Estructura

| Archivo | Contenido |
|---|---|
| `js/data.js` | Todos los datos: criaturas, facciones, edificios, hechizos y artefactos. Es el sitio para equilibrar o añadir contenido. |
| `js/sprites.js` | Sprites en pixel art dibujados como cuadrículas de letras: criaturas, héroes, retratos, vegetación, recursos y lugares. |
| `js/icons.js` | Iconos en pixel art: artefactos, hechizos, atributos, edificios y recursos en línea. |
| `js/art.js` | Motor gráfico: convierte las cuadrículas en imágenes con contorno y sombreado, genera castillos y minas por facción y pinta el terreno píxel a píxel. |
| `js/mapgen.js` | Generador de mapas: terreno, caminos y colocación de objetos. |
| `js/game.js` | Reglas: movimiento, economía, interacciones, turnos y experiencia. |
| `js/combat.js` | Motor de combate, IA de combate y su dibujo. |
| `js/ai.js` | IA del mapa de aventura. |
| `js/render.js` | Dibujo del mapa y del minimapa con canvas. |
| `js/ui.js` | Paneles, ventanas de castillo y héroe, menús y controles. |
| `js/net.js` | Conexión con el servidor y partidas guardadas, en el servidor o en el navegador. |
| `js/online.js` | Partidas en línea: invitaciones, turnos y sincronización. |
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
