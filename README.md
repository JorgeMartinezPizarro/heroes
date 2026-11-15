# Reinos y Héroes

Juego de estrategia por turnos para el navegador, al estilo de los clásicos de héroes y castillos. Está hecho en HTML, CSS y JavaScript, sin dependencias ni paso de compilación.

## Cómo jugar

Abre `index.html` con doble clic. También puedes servir la carpeta con cualquier servidor estático, por ejemplo `python -m http.server 5500`.

Las partidas se guardan en el `localStorage` del navegador: hay una ranura manual y un autoguardado al empezar cada turno.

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
- **IA rival** que construye, recluta, explora, conquista y defiende. Puedes jugar contra hasta 3 IA o en partida compartida con varios humanos.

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
