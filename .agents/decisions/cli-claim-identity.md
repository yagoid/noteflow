# La identidad de un claim de tarea es su bloque: token aleatorio y máquina

Fecha: 2026-11-26 · Ámbito: `cli/noteflow.js`

## Decisión

Cada `task start` graba en el bloque de `agent.md` `claim: <aleatorio>.<comprobación>`; la comprobación
ata el token a `startedAt` y `machine`. Decidir si un claim es el propio (`claimIdOf`, `ownLineAt`,
`ownClaimThere`, `unclaimRunBatch`) exige esa identidad. Un bloque sin token, o con uno que ya no casa
porque un cliente anterior reescribió `startedAt`/`machine`, se identifica por `startedAt` + `machine`
(`agentClaimId`).

## Motivo

Dos máquinas pueden empezar la misma tarea a la vez y escribir líneas idénticas, o el mismo `startedAt`,
o una ir con el reloj adelantado. El claim tiene que distinguirse sin depender de ninguno de esos datos.

## Descartado

- Aceptar la línea por sus bytes: otra máquina que la hubiera empezado igual pasaba por propia.
- El `startedAt` solo: con un reloj 10 min adelantado, dos agentes trabajaban en una tarea.
