---
paths:
  - "cli/**"
---

# CLI companion (`cli/`)

Se carga al leer o editar bajo `cli/`. Codex y otras herramientas sin reglas por ruta llegan aquí desde
la tabla de zonas de `AGENTS.md`.

## Versión

El CLI y su skill llevan la misma versión, independiente de la del escritorio. Si tocas
`cli/noteflow.js` o `cli/noteflow-cli/SKILL.md`, sube juntos `CLI_VERSION`, la cabecera `// v` de
`cli/noteflow.js` y el `version:` del frontmatter de la skill: minor o major si cambia el
comportamiento, patch si solo cambia la redacción de la skill. Motivo: es el número que ve el usuario y el
que dice a qué CLI corresponde una copia instalada de la skill (`noteflow self-update` y la app comparan el
contenido entero, no la versión). `npm test` comprueba que las tres coinciden.

## La skill se distribuye

`cli/noteflow-cli/SKILL.md` se copia tal cual a los directorios de skills del usuario (lo hacen la app y
`noteflow self-update`): es un solo fichero, sin enlaces a rutas del repo, y su público es un agente que
usa el CLI, no quien lo desarrolla. Presupuesto propio: ≤ 500 líneas y ≤ 40.000 bytes. Lo que el CLI ya
dice en `noteflow help <comando>` no se repite en ella.

Los mensajes que la skill cita literalmente (`Synced to …`, `run 'noteflow push' to retry`,
`Merged with conflicts`, `Cancelled`…) son el contrato con los agentes que la leen: si cambias uno en
`cli/noteflow.js`, actualiza la skill en el mismo commit. Un fallo de sync en una escritura no cambia el
exit code (el cambio local ya está escrito): el único aviso es esa línea, así que no la silencies.

## Probar sin tocar datos reales

El CLI está conectado a la cuenta real de NoteFlow Cloud: un comando que escribe (`add`, `set`, `touch`,
`delete`, `push`) sincroniza contra producción. Antes de ejecutarlo, aísla `APPDATA` y
`NOTEFLOW_NOTES_DIR` en directorios temporales y comprueba con `noteflow status --json` que no hay
sesión. Detalle en `.agents/context/environment.md` § "CLI y servicios reales".

## Trampas del código

- Nunca `process.exit()`: todo error pasa por `exit(code)` (lanza `CliExit`), y `exit()` no va dentro
  de un `try` que se lo trague. En Windows, con un socket keep-alive abierto, `process.exit()` aborta
  con exit 127. La única excepción es la red de seguridad del final, con `.unref()`.
- Un flag nuevo de un comando va también en `COMMAND_FLAGS`, o se rechaza. Un fallo silencioso (exit 0
  con un resultado equivocado) se arregla con un error antes de escribir, no con un aviso en la skill.

## Contratos

- El formato de nota en disco tiene tres espejos (`cli/noteflow.js`, `src/lib/noteUtils.ts`,
  `electron/noteFormat.ts`): ver `.agents/rules/note-format.md`.
- Varias funciones puras de `electron/cloudSyncLogic.ts` tienen un espejo escrito a mano en el CLI
  (comentario «Pure mirror of …»): si cambias una, cambia su espejo; no todas tienen test que las compare.
- Un cambio en el sync del CLI (GitHub o NoteFlow Cloud) se valora también en la app y en el otro backend
  (regla de paridad de `AGENTS.md`). El modelo común está en `.agents/context/sync.md`.
- Las escrituras del CLI y sus invariantes (locks, qué se sube y cuándo): `.agents/context/cli/core.md`.
  Los comandos `task` y `run`: `.agents/context/agent-tasks/cli-task.md` y
  `.agents/context/agent-tasks/cli-run.md`.
