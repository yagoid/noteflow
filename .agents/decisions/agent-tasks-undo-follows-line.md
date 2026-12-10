# El bloque de `agent.md` sigue a la línea de la tarea en cada transacción, también al deshacer

Fecha: 2026-11-22 · Ámbito: `src/components/Editor/DeadlineTaskItem.ts`, `src/stores/agentTasksStore.ts`

## Decisión

`DeadlineTaskItem.onTransaction` detecta en cada transacción local los marcadores que cambian de estado o
vuelven (`agentMarkerChanges`) y llama a `agentTasksStore.followLines`, que pide a main reconciliar el
bloque con el estado que la línea tiene en disco. Main guarda en memoria los bloques descartados para
devolverlos si el marcador vuelve. Las acciones de tareas con agentes siguen en el historial de deshacer.

## Motivo

La línea manda sobre el bloque: cualquier forma de cambiarla (una acción, la casilla, `Ctrl+Z`, `Ctrl+Y`)
tiene que acabar con `agent.md` igual que la línea. Así un `Ctrl+Z` de *Discard* devuelve la tarea con su
informe y uno de *Back to the queue* recupera el motivo del fallo.

## Descartado

- Sacar las acciones del historial (`addToHistory: false`): la casilla de una tarea `review` y *Queue all*
  deben seguir deshaciéndose con un `Ctrl+Z`.
- Borrar del bloque el intento anterior al re-encolar: el deshacer perdería el motivo y la hora.
