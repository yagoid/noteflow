# El mapa de secciones calcula sus filas y fuerza los cortes en vez de dejar envolver al navegador

Fecha: 2026-11 · Ámbito: `src/components/Editor/SectionMap.tsx`, `src/lib/sectionMap.ts`

## Decisión

Tras medir, el componente reparte las pestañas en filas con los anchos finales (`wrapRows()`) e inserta un
`.section-map-break` tras el último elemento de cada fila, en el mismo contenedor que las pestañas. El
reparto es voraz, igual que el del navegador.

## Motivo

`flex-wrap` decide el salto de línea con el tamaño base, que cambia mientras anima el paso de una pestaña a
activa: dejando envolver al navegador, una pestaña o el `+` subían de fila un instante y volvían a bajar.
Los cortes solo se añaden o quitan, así que las pestañas nunca cambian de padre ni se remontan (conservan
transición, foco y el nodo bajo un doble clic).

## Descartado

- Dejar envolver al navegador: saltos de fila de un frame durante la animación.
- Cada fila como contenedor propio: remontaría las pestañas al cambiar de fila.
- Equilibrar la última fila (que no quede con 1–2 pestañas estiradas): bastaría con cambiar el reparto de
  `wrapRows`, pero movería pestañas de fila al cambiar de activa más a menudo.
