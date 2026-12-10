# Una sección cambiada en los dos lados se fusiona por ítems, no por líneas

Fecha: 2026-11 · Ámbito: `electron/sectionMerge.ts` (generado en `cli/noteflow.js`, usado por el renderer)

## Decisión

La fusión a tres vías de una sección trabaja sobre bloques (ítem de lista con sus continuaciones, tabla,
valla de código, dibujo, bloque ⚠️…) y fusiona por separado pertenencia, atributos de cada ítem (casilla,
marcador 🤖, fecha, alarma, texto…) y orden. Una sola fuente para el proceso main, el renderer, el CLI y,
portada, el móvil.

## Motivo

Con la fusión por líneas, marcar una tarea en un lado y editar su texto en el otro era un conflicto, y una
línea movida en un lado y editada en el otro podía quedar duplicada sin aviso. Las líneas de tarea de
agente necesitaban reglas aparte. Con ítems, solo el mismo texto escrito distinto en los dos lados es
conflicto, y el estado 🤖 es un atributo más.

## Descartado

- diff3 por líneas (`mergeSectionText` antiguo en main y CLI, `merge3` en el renderer): conflictos de más
  y duplicados silenciosos.
- Reglas propias para la línea de una tarea (`pickAgentTaskLine`, `settleAgentTaskHunk`,
  `settleAgentTaskEdit`): parches sobre la fusión por líneas; quedan solo en el modelo viejo del arnés
  (`tests/sync/lib/legacyLineMerge.ts`).
