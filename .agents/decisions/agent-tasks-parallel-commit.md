# Con tareas en paralelo y Git commit, commitea el agente principal, no cada subagente

Fecha: 2026-12-03 · Ámbito: `src/lib/agentPrompt.ts` (`parallelCommit`), `cli/noteflow.js` (`task start --parallel`)

## Decisión

Con *Git commit* activo y 2+ tareas en paralelo, cada subagente arranca con `task start <id> --parallel`,
cuyo encargo le dice que no commitee y que liste los ficheros que cambió. Cuando acaban todos (y tras sus
revisiones), el agente principal commitea solo los ficheros de esas tareas: uno por tarea si se pueden
separar, uno común si no. Con el commit desactivado, en serie o con una tarea, el prompt no cambia.

## Motivo

Los subagentes trabajan en el mismo árbol y a menudo tocan los mismos ficheros (i18n, documentación): un
commit se llevaba hunks a medias de otro, commits simultáneos chocaban en `index.lock` y las correcciones
tras revisar acababan en commits aparte.

## Descartado

- Que cada subagente commitee lo suyo: los problemas de § "Motivo".
