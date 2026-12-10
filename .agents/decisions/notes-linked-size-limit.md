# Las notas vinculadas mantienen el límite de 2 MB también para texto plano y logs

Fecha: 2026-11-15 · Ámbito: `electron/linkedNotesLogic.ts` (`MAX_LINKED_FILE_BYTES`)

## Decisión

Un archivo vinculado de más de 2 MB se vincula igualmente, pero en solo lectura (estado `error`
`tooLarge`). Una escritura cuyo resultado pasaría de 2 MB se rechaza y la salida es "Discard my
changes": no se deja editar para recortar.

## Motivo

El store guarda varias copias del cuerpo (contenido, `diskBody`, `syncedContent`, borrador), el
buscador lo indexa y el índice semántico local lo trocea y lo embebe entero en cada cambio. Con logs
de varios MB que crecen sin parar eso se dispara. Dejar editar un `tooLarge` para recortarlo sería
seguir escribiendo contra un límite que la escritura rechazaría igualmente.

## Descartado

- Subir el límite al admitir texto plano (logs de 5 MB): coste de memoria e indexado en cada cambio.
- Rechazar el vínculo de un archivo grande: verlo en solo lectura sigue siendo útil.
