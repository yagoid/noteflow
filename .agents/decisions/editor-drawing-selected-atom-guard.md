# Un dibujo o divider seleccionado se protege moviendo la selección a un párrafo real debajo

Fecha: 2026-11 · Ámbito: `src/components/Editor/selectedAtom.ts`, `src/components/Editor/DrawingBlock.ts`

## Decisión

Con un átomo (dibujo, divider) seleccionado como nodo, el guard crea un párrafo justo debajo (o reutiliza
uno vacío) y mueve ahí la selección antes de que siga la entrada: en `handleKeyPress`, en un `paste` con
texto no vacío y en `compositionstart`. El párrafo es una edición normal dentro del historial, con grupo
propio al que se une la entrada siguiente (un Ctrl+Z quita ambos), y nada lo retira después.

## Motivo

ProseMirror sustituye el nodo seleccionado por lo que se escribe o se pega: con un dibujo al final de la
sección, escribir lo borraba. El párrafo tiene que ser una transacción raíz con `docChanged` para que TipTap
emita `update` y lo guardado sea siempre lo que muestra el editor.

## Descartado

- Interceptar solo `handleTextInput`: el plugin de input rules de TipTap va siempre antes y, con una
  selección de nodo, una tecla que completa una regla sustituía el rango de arriba y el dibujo con él.
- Párrafo temporal retirado con un `setTimeout`: restauraba la selección de nodo antes de que llegara una
  imagen leída de forma asíncrona, que entonces sustituía al dibujo.
- Párrafo temporal retirado por `appendTransaction` tras una transacción de solo selección: TipTap no emite
  `update` y el markdown guardado se quedaba con un párrafo que el editor ya no tenía.
- Excluir `Alt` de la condición de `handleKeyPress`: Option y AltGr escriben `[ ] { } # @ | ~`, y la tecla
  que completaba una input rule volvía a llevarse el dibujo.
