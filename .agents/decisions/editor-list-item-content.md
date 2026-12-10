# Los ítems de lista solo admiten `paragraph+ list*`

Fecha: 2026-10 · Ámbito: `src/components/Editor/editorExtensions.ts`

## Decisión

`listItem` y `taskItem` usan `LIST_ITEM_CONTENT` = `paragraph+ list*`: texto (uno o más párrafos) y
luego sublistas, que es lo que una lista markdown sabe escribir. Los párrafos de más se guardan como
breaks del primero.

## Motivo

Con el `paragraph block*` de TipTap había pérdida de datos real: Backspace al inicio de un ítem lo unía
al de encima como segundo párrafo, y escribir ahí `> `, un fence, `# ` o `---` creaba una cita, código,
heading o HR dentro del ítem, que `listElToMd` descarta; el texto desaparecía al guardar. Igual al pegar
HTML con un `<pre>` dentro de un `<li>`. Y Backspace al inicio del ítem que sigue a uno con subítems
dejaba su texto detrás de la sublista, que al reabrir volvía encima (reordenado).

Con la restricción, las input rules de bloque no saltan en la segunda línea del ítem, ProseMirror saca
de la lista los bloques pegados o insertados (partiéndola) y ese Backspace anida el ítem tras los
subítems del anterior. No afecta a la carga: el parser nunca produce otra cosa en un ítem. El esquema
del editor web móvil lleva la misma restricción.

## Descartado

- `paragraph block*` (el de TipTap) y serializar los bloques del ítem: una lista markdown no puede
  representarlos sin ambigüedad con el formato compartido con el CLI y el móvil.
