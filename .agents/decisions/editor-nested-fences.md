# Los bloques de código anidados se escriben con fences de 3 backticks

Fecha: 2026-10 · Ámbito: `src/lib/markdownHtml.ts` (`isolateCodeFences`, `blockElToMd`)

## Decisión

`blockElToMd` siempre escribe fences de 3 backticks, también si el código contiene líneas ```` ``` ````
(un snippet de README). Al leer, un bloque de código llega hasta el último cierre de su bloque `\n\n`,
y las líneas ```` ``` ```` sueltas pegadas tras un cierre, si la racha acaba en línea vacía o fin de
texto, son parte de ese cierre y no abren par.

## Motivo

El formato en disco lo comparten el escritorio, el CLI y la app móvil, y cambiar cómo se escribe un
fence exige cambiar los tres. Cerrar en el primer cierre perdería las líneas del snippet anidado y el
editor guardaría la estructura rota en la siguiente edición. Sin la regla de la racha, la última
```` ``` ```` de un bloque que termina en snippet se emparejaba con el siguiente fence de la sección
aunque hubiera líneas en blanco entre medias, y fusionaba todo lo de en medio en un código.

Coste aceptado: anidamiento de 3 niveles, o un snippet que empieza por línea en blanco pegado tras
otro, se confunde con la racha de cierre. La lista de ambigüedades está en
`.agents/context/editor/markdown.md` § "Ambigüedades de los fences anidados".

## Descartado

- Fence más largo que la racha de backticks del contenido (como CommonMark): cambia el formato en
  disco para los tres espejos y los fences de 4 backticks hoy no se leen como fence.
- Cerrar en el primer cierre: pierde contenido de los snippets anidados.
