# El interruptor de las tareas con agentes se sincroniza; el resto de sus ajustes es de cada equipo

Fecha: 2026-12-06 · Ámbito: `electron/uiSettings.ts`, `electron/main.ts` (`agentTasksStoredView`)

## Decisión

`agentTasks.enabled` vive en `ui-settings.json` (sincronizado) con tres estados sin `null`: ausente = se usa
la copia local de `settings.json`; `true`/`false` = el sincronizado, que gana. `settings.json` conserva una
copia que sigue al valor sincronizado. Un equipo con la copia local en `true` siembra `true` en el fichero
sincronizado una vez por arranque, tras el primer pull correcto, y nunca pisa un booleano ya sincronizado.
Contrato acordado con el móvil, que lo porta en paralelo.

## Motivo

El usuario activa la función en un equipo y espera verla en los demás (también en el móvil). Las demás
opciones (*Run with*, modelo, carpetas, *Other computers*) dependen de lo instalado en cada máquina y no
tienen sentido en otra.

## Descartado

- Sincronizar todo `agentTasks`: rutas, agentes y aprobaciones son de la máquina.
- Sembrar también `false`: ausente y `false` se leen igual, y un `false` sembrado a la vez podía ganar al
  `true` que otro equipo sembraba.
- Sembrar antes del primer pull: el valor remoto aún no estaría en disco y la siembra no sería una edición
  local normal encima de él.

Riesgo aceptado: un equipo cerrado mientras otro apaga la función, si luego un móvil antiguo borra la
clave, vuelve a sembrar `true` para todos. Lo cierra que el móvil porte el campo.
