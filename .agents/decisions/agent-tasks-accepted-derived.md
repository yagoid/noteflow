# «Aceptada» es un estado derivado de una clave del bloque, no un estado de la línea

Fecha: 2026-12-15 · Ámbito: `src/lib/agentTasks.ts`, `electron/agentTasks.ts`, `cli/noteflow.js` (`agentAcceptance`)

## Decisión

Cuando un agente recibe varias tareas, las que no ha empezado siguen `queued` en su línea y su bloque de
`agent.md` lleva la clave `accepted` (quién, cuándo y con qué otras). El estado *Accepted* se calcula al
enseñarlo y caduca si no hay noticias de ninguna tarea del grupo. Reglas en
`.agents/context/agent-tasks/format.md` § "`accepted`".

## Motivo

Sin la marca eran iguales que una tarea libre: *Run* las daba a otro agente y un clic las sacaba de la cola.
Un agente que muere sin empezar no deja la tarea bloqueada (caduca sola), y un cliente que no conoce la clave
la conserva y ve una tarea en cola, que es lo que es.

## Descartado

- **Un estado nuevo en la línea:** un CLI anterior rechaza los estados que no conoce
  (`requireKnownAgentState`) y la fusión les da rango infinito (`furtherState`): pisaría un `done`.
- **Deducirlo de `batch`:** en paralelo no hay `batch` a propósito, que es donde más falta hace, y una tarea
  re-encolada puede conservar el de una tanda vieja.
- **Marcar «enviada» al pulsar *Run* o copiar el prompt:** no prueba que un agente la tenga (el prompt puede
  no pegarse nunca, la app de escritorio pide un Enter).
- **Que `task start` la reserve para quien la aceptó:** nada distingue con fiabilidad a un subagente de ese
  agente de otro agente cualquiera.
