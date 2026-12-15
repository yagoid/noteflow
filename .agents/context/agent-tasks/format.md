# Tareas para agentes: formato en disco (marcador 🤖 y `agent.md`)

Una tarea de checklist (`- [ ] …`) se puede encargar a un agente de IA externo (Claude Code, Codex…) que
informa con el CLI `noteflow task …`. El estado viaja en dos piezas, las dos sincronizadas: un marcador al
final de la línea de la tarea y un bloque en el fichero reservado `agent.md` de la carpeta de la nota.

Este formato es **contrato entre la app, el CLI y el móvil**. Los tres lectores del escritorio
(`cli/noteflow.js`, sección "Agent tasks"; `electron/agentTasks.ts`; `src/lib/agentTasks.ts`) cambian a la
vez, y el cambio se porta al móvil (`noteflow-mobile`: src/core/agentTasks.ts, src/core/sectionMerge.ts).
El marcador vive en el cuerpo de la sección: no toca el frontmatter ni los tres espejos del formato de nota.

Otras facetas: producto en `.agents/context/agent-tasks/product.md`, interfaz en
`.agents/context/agent-tasks/ui.md`, sync en `.agents/context/agent-tasks/sync.md`, comandos del CLI en
`.agents/context/agent-tasks/cli-task.md` y `.agents/context/agent-tasks/cli-run.md`.

- [Marcador en la línea de la tarea](#marcador-en-la-línea-de-la-tarea)
- [El fichero `agent.md`](#el-fichero-agentmd)
- [Claves fuera de `AGENT_META_KEYS`](#claves-fuera-de-agent_meta_keys)
- [Ajustes de la función](#ajustes-de-la-función)
- [En la app de escritorio](#en-la-app-de-escritorio)

## Marcador en la línea de la tarea

`- [ ] Arreglar X 📅2026-12-01 ⏰09:30 🔺high 🤖k3f9a:running`

- Forma: ` 🤖<id>:<estado>`, palabra propia, **al final de la primera línea física** de la tarea, después
  de `📅 ⏰ 🔺` (en ese orden). `<id>` = 5 caracteres `[a-z0-9]`, **único entre todas las notas** del dir
  (se comprueba al generarlo contra las líneas y los bloques de las notas legibles; las cifradas no cuentan).
- Una sola regex lo lee: `AGENT_MARKER_RE`. Se **escribe** al final pero se **lee** en cualquier punto de la
  línea (otro editor puede añadir anotaciones detrás); al reescribirlo vuelve al final.
- El texto que se enseña de la tarea (encargo, listados, `title` del bloque) va sin el marcador ni
  `📅 ⏰ 🔺` (`agentTaskText`). Las líneas dentro de un bloque de código, las citadas o sin casilla no son
  tareas para los comandos, pero su marcador sigue manteniendo vivo el bloque (§ "Huérfanos").

### Estados

- Se escriben: `queued`, `running`, `waiting`, `review`, `done`, `failed`, `interrupted`.
- **`no-signal` no se escribe nunca**: es derivado (`running`/`waiting` cuyo `lastSignal` supera
  `agentTasks.staleMinutes`, 90 por defecto; `agentDisplayState`).
- **`accepted` tampoco:** es una tarea `queued` que un agente tiene y no ha empezado; sale de la clave
  `accepted` de su bloque (§ "`accepted`").
- **`interrupted` lo escribe un único sitio:** el cierre de `noteflow run`, para una tarea de su tanda que
  sigue `running`/`waiting` cuando el agente ha salido. Ningún comando `task` lo escribe; `task start` lo
  acepta como punto de partida.
- **La app escribe solo dos:** `queued` (encargar, devolver a la cola, pedir a otro equipo) y `done`
  (*Mark as done*, o marcar la casilla de una tarea en `review`). El resto lo escribe el CLI.
- Un estado que esta versión no conoce (`[A-Za-z][A-Za-z0-9_-]*`) es texto opaco: se lista y se conserva
  tal cual; solo `task dismiss` lo quita (quita el marcador entero).

### Tareas de varias líneas y sus hijos

- El editor escribe un salto de línea dentro de una tarea (hardBreak) como el resto del texto en la línea
  siguiente, **sin sangría** (continuación «lazy» de Markdown). `agentTaskLines` toma como texto de la
  tarea las líneas justo debajo de la primera, **con cualquier sangría**, que pueden continuarla
  (`agentTaskContinues`: no en blanco, no un ítem de lista de ningún tipo ni un marcador vacío, no una valla
  de código, no una línea que empieza por `<!--` como los marcadores de kanban o de dibujo).
- `text` = la tarea entera en una línea (primera + continuaciones unidas con espacio); de él salen el
  `title:` del bloque, los listados, `queue --match` y la re-asociación de un bloque cuyo marcador se
  perdió (que acepta también un `title` de solo la primera línea). `more` = las continuaciones, una por
  línea, para el encargo.
- El marcador vive **solo en la primera línea** (`withAgentMarker`, `setAgentMarkerInContent`); un 🤖 en
  una continuación no lo leen los comandos (sí `agentIdsIn`).
- **Lo indentado bajo la tarea le pertenece** (`agentTaskChildren`; el encargo lo imprime verbatim): sus
  subítems y lo que cuelga de ellos. Las continuaciones de la propia tarea no se repiten como hijas; la
  continuación de una **subtarea** sí cuenta como hija del padre.
- **Una línea más sangrada que no es ítem es texto de la tarea, no hija.** Motivo: es lo que enseña el
  editor (`parseMdListItems` de `src/lib/markdownHtml.ts` la añade al último ítem abierto y al guardar la
  reescribe en columna 0, como CommonMark); si los lectores la tomaran por hija, el `title` del bloque
  cambiaría en cuanto la app reescribiera la línea.
- **Excepción: dentro de un tablero kanban** (`agentInKanbanBoard`: el marcador de tablero más cercano por
  encima, en columna 0, es el de apertura) solo continúan las líneas sangradas como mucho igual que la
  tarjeta; una más sangrada es su `extra` (`src/lib/kanban.ts`), una hija.
- Los tres lectores (`agentTaskMoreCount` del CLI y los dos espejos) cambian a la vez; la paridad la
  comprueba `tests/electron/agentTasks.test.ts`.

## El fichero `agent.md`

Nombre **reservado** en la carpeta de la nota. **No es una sección**: no figura en `sections:` de
`note.md` y ningún lector lo trata como tal. Un bloque por tarea:

```
<!-- task:k3f9a -->
title: Arreglar X
section: Tasks
state: done
createdAt: 2026-11-20T10:00:00.000Z
…
---
## Informe
(markdown libre)
<!-- /task:k3f9a -->
```

### Cabecera

- Líneas `clave: valor`, **una por línea** (la fusión de `agent.md`, `mergeAgentDoc`, trabaja por clave),
  siempre en el orden de `AGENT_META_KEYS`: `title`, `section`, `state`, `createdAt`, `startedAt`,
  `finishedAt`, `lastSignal`, `machine` (hostname), `agent`, `cwd`, `onFinish` (`check`|`review`), `batch`,
  `progress`, `question`, `failReason`, `gitBranch`, `gitStartHead`, `gitEndHead`, `gitCommits`,
  `gitFilesChanged`, `orphanedAt`. Timestamps ISO. Las claves vacías no se escriben; las desconocidas se
  conservan detrás de las conocidas.
- `batch`: ids de la tanda separados por coma; lo graba `task start <ids>` con varios ids y de él sale el
  `Next:` de `finish`/`fail`. **`noteflow run --parallel` no lo graba y borra el que hubiera**, para que el
  `finish` de un subagente nunca mande a otro a por la tarea de un tercero.
- `progress`: una línea que se sobrescribe; el porcentaje y el histórico van en claves aparte
  (§ "Claves fuera de `AGENT_META_KEYS`").
- **Una línea `---` separa la cabecera del informe** y se escribe siempre, aunque no haya informe. Motivo:
  sin ella, las marcas `> ⚠️ Sync conflict…` (con líneas en blanco) de un conflicto dentro de la cabecera
  mandarían las claves al informe. Una línea del informe que parezca un delimitador de bloque se escapa
  con `\`.

### Lectura, escritura y reglas del fichero

- **Lectura tolerante** (`parseAgentDoc`): CRLF, texto fuera de los bloques (se ignora), bloque sin cerrar
  (acaba en el siguiente), id repetido (gana el primero), líneas de cabecera que no son `clave: valor` (se
  saltan) y clave repetida (gana la última). Se escribe en LF; **sin bloques, el fichero se borra**.
- **Escritura:** el CLI y la app escriben `agent.md` (y la línea y `note.md`) de forma **atómica** y bajo
  el mismo **lock por carpeta de nota**, que vive fuera del directorio de notas (`electron/agentLock.ts`;
  contrato en `.agents/context/agent-tasks/cli-run.md` § "Lock entre procesos").
- **La línea manda sobre el bloque:** `state`, `title` y `section` del bloque son un espejo de la línea y
  se reparan en la siguiente escritura de un comando `task` sobre la nota (`reconcileAgentBlocks`); un
  marcador sin bloque crea el suyo. En la fusión del sync rige lo mismo
  (`.agents/context/agent-tasks/sync.md` § "El estado de un bloque es el de su línea").
- **Notas cifradas:** fuera, en el CLI y en la app (§ "Notas cifradas").

### Huérfanos

Un bloque cuyo id ya no está en ninguna sección de la nota recibe `orphanedAt` la primera vez que lo ve
una escritura sobre esa nota (cualquier escritura del CLI: `noteTransaction` → `landNoteTexts` →
`maintainAgentBlocks`; los comandos `task` con `reconcileAgentBlocks`; en la app, el mantenimiento) y se
borra a los 7 días; si el id reaparece, se le quita. "Estar en la nota" es **conservador** (`agentIdsIn`):
basta con que `🤖<id>:` aparezca en cualquier punto de cualquier sección (línea sin casilla, cita, bloque
de código). Motivo: borrar un informe exige que el id haya desaparecido de verdad.

### Imágenes y dibujos en el informe

`task finish` incrusta en el informe las imágenes y dibujos que apuntan a ficheros locales: una captura
como `![alt](data:image/png;base64,…)` y un dibujo como el bloque de dibujo de las secciones
(`.agents/context/editor/drawing.md`). Sin clave nueva ni fichero aparte; un cliente que no los conoce los
ve como texto. Tope de 1 MB de ficheros por informe (≈1,4 MB en base64). Motivo: `agent.md` viaja entero
en cada sync de la nota. Detalle en `.agents/context/agent-tasks/cli-task.md` § "Imágenes y dibujos".

## Claves fuera de `AGENT_META_KEYS`

Van detrás de las conocidas, en el mismo sitio en todas las versiones: `run`, `model`, `effort`, `claim`,
`percent`, `progressLog`, `askedAt`, `usage`, `gitFiles`, `desktopSession`, `accepted` y las de una petición
a otro equipo. Motivo común: un cliente que no las conoce (un CLI anterior, la app, que no escribe la mayoría) las
conserva al reescribir el bloque **en el mismo sitio**, así que una fusión por líneas de un cliente viejo no
ve movimiento. Si alguna se añade algún día a `AGENT_META_KEYS`, hay que hacerlo a la vez en
`electron/agentTasks.ts` y `src/lib/agentTasks.ts` (test en `tests/cli/agentRun.test.ts`).

Las claves de una línea con varios valores (`usage`, `progressLog`, `gitFiles`) se leen de forma tolerante
e **idéntica** en el CLI y en `src/lib/agentTaskUi.ts` (una entrada que no se lee se salta), con un test que
compara las dos lecturas. Son **una sola línea** porque la fusión de bloques toma una clave entera.

Quién las borra: el `task start` que **reclama** la tarea borra `percent`, `progressLog`, `askedAt`,
`usage` y `gitFiles` (con `progress`); la reimpresión del `start` dentro de un run no toca nada.

### `run`

Token aleatorio (16 hex) del `noteflow run` que empezó la tarea; solo existe mientras la tarea sigue
`running`/`waiting` dentro de ese run (lo borran `finish`, `fail`, el cierre del run y cualquier `start`
ajeno). Sirve para que el `task start` que repita el agente dentro de su run reimprima el encargo sin tocar
el bloque (`.agents/context/agent-tasks/cli-run.md` § "`task start` dentro de un run").

### `model` y `effort`

El modelo (`noteflow run --model`) y el esfuerzo de Claude Code (`--effort`: `low`|`medium`|`high`|`xhigh`|
`max`) con que se lanzó al agente. Los graba el claim del run y el `task start` de dentro del run
(`NOTEFLOW_RUN_MODEL`, `NOTEFLOW_RUN_EFFORT`); cualquier `start` fuera del run los borra, con `agent`. Se
conservan tras `finish`/`fail` (la app los enseña con el agente cuando la tarea ha terminado). Sin la opción
no se escriben. Un esfuerzo que no es un nivel conocido no se enseña.

### `claim`

Token del claim que tiene la tarea: `<8 hex aleatorios>.<8 hex de comprobación>`, la comprobación un FNV-1a
de `aleatorio|startedAt|machine` (`agentClaimToken`, `electron/sectionMerge.ts`; lo genera el CLI). Cada
`task start`/`run` que reclama graba uno nuevo (el mismo si el comando se rehace sobre el remoto).

- Es la **identidad del claim** junto con `machine` (`agentClaimId`; en el CLI, `claimIdOf`): con ella el
  CLI confirma su claim leyendo el remoto y la fusión decide qué claim queda entero cuando dos chocan
  (`.agents/context/agent-tasks/sync.md` § "Dos claims de una tarea en una fusión").
- Un cliente que no conoce la clave la **conserva**, también si reclama la tarea otra vez: entonces cambian
  `startedAt`/`machine`, la comprobación deja de casar y el bloque se identifica como el de un cliente
  antiguo, por `startedAt` + `machine` (igual que un bloque sin token). Un token sin comprobación (12 hex)
  se toma tal cual.
- Decisión: `.agents/decisions/cli-claim-identity.md`.
- Todo cliente que escriba `agent.md` tiene que portar la regla de `mergeAgentDoc` «de dos claims, uno
  entero» (el móvil la tiene en src/core/sectionMerge.ts).

### `percent`

Estimación del agente de cuánto lleva de la tarea, entero `0`–`100` escrito sin `%`. La escribe **solo
`task report --percent <n>`** (acepta `40` o `40%`; otro valor → exit 1 sin escribir); un `report` sin
`--percent` la deja como estaba. `ask`, `finish` y `fail` la conservan. Lectura (`parseAgentPercent` del CLI
= `agentPercent`): entero de 1–3 cifras con `%` y espacios opcionales, ≤ 100; decimales, signo o basura =
sin valor.

### `progressLog`

Histórico de lo que el agente informó en este intento (`progress` solo guarda el último texto, sin hora).
Una entrada por `task report`, de la más vieja a la más nueva, separadas por `; `:

`progressLog: 2026-12-09T10:05:00.000Z 10 Leyendo el código; 2026-12-09T10:40:00.000Z - Escribiendo los tests`

- Cada entrada: hora ISO (la del `lastSignal` de ese `report`), su `--percent` o `-`, y el texto (falta en
  un report con `--percent` solo). En el texto, `%` → `%25` y `;` → `%3B` (al leer solo se decodifican esos
  dos).
- El texto va en una línea (`agentOneLine`: los saltos, también U+2028/U+2029, pasan a espacio; si no, el
  `.` de `AGENT_META_RE` no los lee y la clave entera se ignoraría) y cortado a 280 caracteres con `…`
  (`agentProgressLogText`, igual en el CLI y en `agentTaskUi.ts`, con test). **40 entradas como mucho**:
  `agent.md` viaja en cada sync.
- La escribe **solo `report`** (`appendAgentProgressLog`). **`ask` no, a propósito:** `finish`/`fail`
  borran su `question`, pero una entrada suya se quedaría, y un `finish` que se rehace sobre un remoto sin
  el bloque del `ask` escribiría un bloque distinto del que sube (caso `ask-up-whole-then-finished-here` de
  `tests/sync/fullCases.test.ts`).
- `finish`/`fail` la conservan. Al añadir una entrada se quitan las anteriores al `startedAt` del bloque,
  porque un CLI anterior no conoce la clave y su claim no la borra.

### `askedAt`

Hora ISO del `task ask` que puso la `question`. No sirve `lastSignal`: el latido de `noteflow run`
(`startRunHeartbeat`) lo mueve también en `waiting`. La borran, con `question`, `report`, `finish`, `fail`,
el cierre `interrupted` de un run y el `task start` que reclama: nunca sobrevive al cierre de la tarea, así
que no reabre la carrera de `ask-up-whole-then-finished-here`. La app solo la usa si no es anterior a
`startedAt`; sin ella, la pregunta sale sin hora.

### `usage`

Tokens gastados y coste estimado a precio oficial de API, un grupo por modelo separado por `; `:

`usage: claude-opus-5-5 in=1234 out=567 cacheRead=890 cacheWrite=12 usd=1.2345; claude-haiku-5-5 in=…`

- `in` = entrada **no** cacheada; enteros; `usd` con hasta 4 decimales y sin exponente, **ausente** si el
  modelo no tiene precio conocido; orden por tokens totales descendente y luego por nombre.
- Modelo: `[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}`; se quitan `[1m]` y todo hasta el último `/`, y no se
  escriben `<synthetic>` ni lo que parezca un ARN o lleve 12 cifras seguidas: **ningún id de cuenta llega a
  `agent.md`**.
- La escriben `task report`/`ask`/`finish`/`fail` ellos solos (cómo se mide:
  `.agents/context/agent-tasks/cli-task.md` § "Uso y coste"); dentro de un intento **nunca baja** (una
  medida menor no pisa la grabada).

### `gitFiles`

Ficheros que cambió la tarea, con sus líneas. La escribe **solo `task finish`** ejecutado en el mismo repo
git que el `start` (con `gitFilesChanged`, del mismo conjunto); la borra el propio `finish` antes de
escribir la suya.

`gitFiles: M 24 7 src/components/view.ts; A 38 0 tests/view.test.ts; D 0 12 old.ts; A - - logo.png`

- Estado `A`|`M`|`D`; líneas añadidas y quitadas del commit inicial al árbol de trabajo, o `- -` en un
  binario; ruta desde la raíz del repo, con `%`, `;`, los caracteres de control, U+2028/U+2029 y el blanco
  de los extremos (todo lo que quitaría un `trim`) escritos como `%XX` de sus bytes UTF-8 (al leer, un tramo
  `%XX` que no es UTF-8 se deja tal cual). Ordenadas por ruta, **50 como mucho** (`gitFilesChanged`
  conserva el recuento entero).
- La app la enseña **solo si el bloque tiene `finishedAt`**. Límite con un CLI anterior a 2.28: no conoce
  la clave y ni su `start` ni su `finish` la borran; si cierra la tarea un `finish` viejo, el bloque queda
  con la lista del intento anterior junto a un `gitFilesChanged` nuevo. Se arregla con el siguiente
  `finish` de un CLI 2.28+ o descartando el informe.

### `desktopSession`

La sesión de **Claude Desktop** del agente que empezó la tarea, `local_<uuid>` (la
`CLAUDE_CODE_HOST_SESSION_ID` que heredan los procesos del Claude Code lanzado por Claude Desktop).

- La graba **`task start`** solo si `CLAUDE_CODE_ENTRYPOINT === 'claude-desktop'` y el id cumple
  `AGENT_DESKTOP_SESSION_RE` = `^local_[A-Za-z0-9-]{1,64}$` (la misma validación que Claude Desktop hace
  con su enlace); cualquier otro `start` la borra, con `agent`/`model`.
- **Nunca dentro de un `noteflow run`**: su agente corre en una terminal aunque el envoltorio heredara las
  variables de una shell de Claude Desktop.
- `report`/`ask` no la tocan; se conserva tras `finish`/`fail` (para releer la conversación).
- Es contenido de disco y de sync: main la vuelve a validar antes de construir ningún enlace
  (`.agents/context/agent-tasks/ui.md` § "Open in Claude").

### `accepted`

`<ISO> ids=<id>,<id>,… [machine=…] [agent=…] [session=local_…] [run=<token>]`: un agente tiene la tarea
junto con las de `ids` (todas las del grupo, también la que empieza) y no la ha empezado. La línea sigue
diciendo `queued`. Valores con los blancos y `%` en %XX; lectura tolerante e idéntica en el CLI y los dos
espejos (`parseAgentAccepted`); `session`, con la validación de `desktopSession`.

- **La escriben** `task start` / `run` con varios ids, en las que no empiezan, y `task accept <ids>`. **La
  borran** el claim de la tarea, cualquier paso a otro estado, `task queue`, una petición a otro equipo, el
  cierre del run que la puso (por su token) y *Back to the queue* de la app.
- **Se enseña** (`agentTaskDisplayState`) con la línea `queued` sin marcar y sin una petición a otro equipo
  pendiente o rechazada, que mandan. **Caduca**: la última noticia del grupo (la hora de la marca, o el
  `lastSignal`/`finishedAt` de un bloque de `ids`) tiene que tener menos de `staleMinutes`.
- **Una marca anterior al `startedAt` de su bloque no vale:** un CLI que no conoce la clave no la borra al
  empezar la tarea. Una hora más de 5 min en el futuro tampoco (`AGENT_CLOCK_SLACK_MS`): no caducaría.
- Las tareas del grupo que viven en otra nota solo cuentan si ese `agent.md` está a la vista: el CLI lee
  todos; una ventana, los de las notas que vigila.
- No bloquea nada: `task start` la empieza quien sea, porque nada distingue a un subagente de otro agente.

Decisión: `.agents/decisions/agent-tasks-accepted-derived.md`.

### Petición de «Run en otro equipo»

`runOn` (el `hostId` del anfitrión, 10 hex), `runVia` (el id del par con que se firmó, 8 hex), `runAt` (ISO
de la petición) y `runSig` (HMAC-SHA256 en hex). Las escriben `noteflow task request` y *Run on <equipo>*
de la app (la línea queda `queued`); el anfitrión las borra al lanzar o al rechazar, y cualquier `task
start`/`run` que reclame la tarea también. Si el anfitrión no puede: `runRejected` (un código de
`electron/agentRemote.ts`: `bad_signature`, `expired`, `no_folder`…) + `runRejectedAt` + `runRejectedBy`
(su `hostId`); una petición nueva los borra. Flujo completo: `.agents/context/agent-tasks/remote.md`.

**Algoritmo de la firma** (el móvil lo porta tal cual):

- Clave = el secreto del par (64 hex) **decodificado a 32 bytes**.
- Mensaje = UTF-8 de `noteflow-run-request/1`, `hostId`, `pairId`, `noteId` (el `id` del frontmatter),
  `taskId`, `runAt` y el digest, unidos con `\n` (sin `\n` final).
- Digest = sha256 en hex (UTF-8) de `agentRequestBody` = `<título de la nota>\n<nombre de la
  sección>\n<texto de la tarea>`: título y nombre en una línea (cada tramo de blancos → un espacio, sin
  blancos en los extremos); el texto (`agentRequestText`) = `agentTaskText` de su primera línea, sus
  continuaciones y sus hijos (verbatim, sin `\r`), unidos con `\n`. Es **todo** lo de la nota que entra en
  el prompt de un run desatendido.
- Fixture con valores literales en `tests/electron/agentRemote.test.ts`.

## Ajustes de la función

Locales, en `settings.json` → `agentTasks` (no se sincronizan; en Windows ese fichero es también el del
CLI). Saneador único en la app: `sanitizeAgentTaskSettings` (mismas reglas que `agentTaskSettings` del CLI
para las claves comunes).

- `enabled` (`false` por defecto): la fuente es `ui-settings.json` → `agentTasks.enabled`, que **sí se
  sincroniza**; la de `settings.json` es la copia local de respaldo
  (`.agents/context/agent-tasks/ui.md` § "Interruptor sincronizado"). El CLI no lo lee.
- `onFinish`: `review` por defecto | `check`. Ausente o basura se lee `review`; solo un `check` escrito lo
  cambia, y solo se escribe cuando el usuario lo elige (un fichero viejo con `"onFinish": "check"` lo
  conserva).
- `staleMinutes` (90; sin control en la app: se edita en el fichero), `discardAfterDays` (30; `0` = nunca;
  solo la app), `commit` (`false`; solo un `true` explícito lo activa, y solo se escribe cuando el usuario
  lo cambia).
- Para `noteflow run`: `agent` (un preset —`claude`, `codex`, `gemini`, `opencode`—, `custom` o un
  comando/plantilla; sin ella, `claude`) y `agentCommand` (plantilla cuando `agent` es `custom`, con
  `{prompt}` como un argumento y `{promptFile}` como ruta de un fichero temporal). `--agent` gana a las dos.
- El CLI lee `onFinish`, `commit` (regla de commit del briefing de `task start`), `staleMinutes`, `agent` y
  `agentCommand`.
- Solo de la app: `launch` (terminal o qué app de escritorio), `agentUrl` (plantilla del enlace propio),
  `batchMode` (le llega al CLI como `run --parallel`), `models` (por agente; `run --model`), `efforts`
  (`run --effort`), `folders` (carpeta del proyecto por nota) y `approved` (aprobaciones de comandos y
  enlaces propios). `folders` y `approved` solo las escribe main tras un diálogo nativo.
- La app sanea `agent` a un preset o `custom` **al enseñarlo**, pero solo lo reescribe si el usuario lo
  cambia: `patchAgentTaskSettings` conserva las claves que no conoce y un `agent` escrito a mano.

## En la app de escritorio

La lógica pura vive en `electron/agentTasks.ts` y su espejo `src/lib/agentTasks.ts` (`electron/` y `src/`
no se importan entre sí): los dos son **el mismo texto** bajo la línea `── mirrored below this line ──`, y
`tests/electron/agentTasks.test.ts` falla si difieren o si alguna función deja de dar lo mismo que la del
CLI con la misma entrada (`parseAgentDoc`/`serializeAgentDoc` byte a byte, `parseAgentTaskLine`,
`withAgentMarker`, `agentTaskLines`, `agentIdsIn`, `maintainAgentBlocks`, `agentDisplayState`).

### El marcador en el editor

El marcador es un **atributo de la tarea, nunca texto**: `extractDeadlineAnnotations`
(`src/lib/markdownInline.ts`) lo saca de la línea con `📅 ⏰ 🔺` (`agentId` + `agentState`, los dos o
ninguno) y `taskAnnotationsToMd` lo escribe **siempre el último**. Viaja como `data-agent-*` en el HTML,
como atributos del nodo `taskItem` (`DeadlineTaskItem.ts`) y como campos opcionales de `KanbanCard`.

- Se lee en cualquier punto de la línea y vuelve al final al guardar. En una tarea de varias líneas, un
  marcador en una línea posterior se recupera si la tarea no tiene ninguno (y vuelve a la primera línea);
  si ya tiene uno, es texto del usuario.
- **Una tarea = un marcador:** otro en la misma línea se descarta al guardar (lo mismo que `withAgentMarker`
  del CLI). Es el único caso en que el editor quita un marcador por sí solo.
- Fuera de una tarea (viñeta, párrafo, lista numerada) o en una nota vinculada, `🤖…` es texto normal.
- "Limpiar" fecha, alarma o importancia **no** quita el marcador: solo lo tocan las acciones de tareas con
  agentes.
- **Un id no se duplica dentro de un documento por editar:** los atributos llevan `keepOnSplit: false`
  (Enter en una tarea marcada → la nueva nace sin marcador; Enter al principio de la línea → el marcador
  baja con el texto, como la casilla y la fecha), y `dedupeAgentMarkers` (`lib/agentTaskNodes.ts`) quita el
  marcador de la **copia** en un pegar o soltar-copia (cortar y pegar es mover). Solo reacciona a esas
  transacciones: un id en dos líneas que llega de disco (una fusión) no se toca.
- **Copias:** duplicar una sección o una nota, guardarla como plantilla y crear una nota desde una plantilla
  dejan la copia **sin marcadores** (`clearAgentMarkersInContent`) y no copian `agent.md`; la plantilla los
  quita al guardarse y otra vez al usarse, porque las ya guardadas pueden llevarlos. No cubierto: pegar
  una tarea marcada en **otra** sección o nota (el CLI detecta el id repetido, `.agents/context/agent-tasks/cli-task.md` § "Ids, reparación y huérfanos")
  y exportar/importar (las secciones viajan con marcadores, `agent.md` no).
- **Una tarea que deja de ser tarea pierde el marcador sin avisar**: convertir la lista de tareas en
  viñetas o numerada, o unir con `Backspace` una tarea marcada con la anterior. Es deliberado (una viñeta no
  es una tarea y dos tareas fundidas no pueden llevar dos ids) y **el bloque no se descarta en ese
  momento**: `Ctrl+Z` devuelve el marcador y el informe sigue ahí; si no, queda huérfano (§ "Huérfanos").

### Dónde no cuenta como texto

Fuera del editor, el marcador nunca se ve ni cuenta (todos con `stripAgentMarkers`): previews y tarjetas
(`htmlFromMarkdown`), recuento de palabras (`noteOverviewGrid.ts`), búsqueda (`searchUtils.ts`: «running»
no encuentra una tarea por su estado), texto de alarmas (`alarmUtils.ts`) y embeddings, FTS y snippets de la
IA (`aiWorker.ts` → `stripNoise`). **Excepciones a propósito:** el Modo texto (enseña el fichero tal cual) y
lo que **lee el agente del chat** (`get_note`, contexto), que ve el marcador para poder reescribir la
sección sin perderlo; un `update_section` del LLM que lo omita lo quita, como cualquier edición.

### `agent.md` en los lectores de la app

`readNoteDirRecord` (`electron/noteFormat.ts`) no lo entrega al renderer y el fallback de `parseNoteFolder`
(`src/lib/noteUtils.ts`) lo excluye aunque le llegue. Un guardado de la app no lo toca; mover o renombrar
la nota no cambia la carpeta (el slug se fija al crearla), y borrar la nota se lo lleva con la carpeta.

### IPC y main

Canales `agent-tasks:*` (contrato en `.agents/context/architecture.md` § "Canales IPC"): leer los bloques,
`dismiss`, `maintain`, `reconcile`, id nuevo, ajustes, `open-session`, y los eventos `agent-tasks:changed`
(el fichero cambió en disco; el watcher **no** recarga la nota por un cambio de `agent.md`) y
`agent-tasks:settings-changed`.

- **Main nunca toca `note.md` ni una sección** desde estos canales: el marcador de la línea es del
  renderer.
- La lógica vive en `electron/agentTasksFile.ts` con disco, sync y ventanas **inyectados** (`AgentNoteDeps`;
  `main.ts` pone los reales), cubierta con una carpeta en memoria (`tests/electron/agentTasksFile.test.ts`).
- `writeAgentFile` marca la escritura interna **antes** de tocar el disco,
  sube o borra en el remoto y avisa a las ventanas; no hace nada si el disco ya dice eso.
- `reconcileAgentBlock`: el bloque toma el estado de su línea **en disco** (main lo lee; no se fía del que le
  digan) y `finishedAt` al pasar a `done`/`failed`; sin bloque, devuelve el que la app descartó si su
  marcador ha vuelto (`.agents/context/agent-tasks/ui.md` § "Descartar y deshacer").
- `agent-tasks:reconcile` lleva un tercer argumento, `release`: quita la marca `accepted` de una tarea cuya
  línea ya dice `queued` (*Back to the queue* de una aceptada, donde la línea no cambia).
- `noteMdLooksEncrypted` mira la clave `encryption:` de primer nivel **del frontmatter**, no la palabra en
  el título ni en el cuerpo.

### Mantenimiento

Lo dispara el renderer al leer los bloques de una nota, solo con la función activada (frenos y cadencia:
`.agents/context/agent-tasks/ui.md` § "Mantenimiento desde el store").

- **Huérfanos:** `agent-tasks:maintain` aplica la misma regla conservadora que el CLI (`maintainAgentDoc`)
  con las secciones **de disco** más los ids que el renderer tiene en memoria sin guardar (nunca se
  marcan). También reescribe un fichero con marcas `> ⚠` de una fusión.
- **Descarte por antigüedad** (`discardAfterDays`): `discardableAgentIds` da los bloques `done`/`failed`
  más viejos que el plazo (desde `finishedAt`, si no `lastSignal`, si no `createdAt`; sin fecha no se
  descarta). "Terminado" lo decide **la línea en disco** (`agentLineStates`); solo para un id que no está en
  ninguna línea de tarea cae al estado del bloque.
- **Orden sin carreras:** main solo **informa** (`discardable`); el renderer confirma con la línea que tiene
  en memoria (`confirmedAgentDiscards`: la línea está en la nota y dice `done`/`failed`), **quita primero el
  marcador** (`mutateSections`) y **después**, solo para los ids que ya no están en la nota, pide `dismiss`.
  Motivo: si se corta en medio queda un bloque sin marcador (huérfano, se va a los 7 días), nunca un
  marcador cuyo bloque se borró (el CLI recrearía el bloque).

### Notas cifradas

Las tareas con agentes no aplican a notas cifradas.

- Al guardar una nota con contraseña (el `note.md` escrito lleva `encryption:`), main **borra su
  `agent.md`** (`purgeAgentFileIfEncrypted`, desde `applyNoteWrite`) y propaga el borrado al sync. Motivo:
  los informes en claro (títulos, `cwd`, `machine`, el informe) no pueden quedarse junto a una nota cifrada.
  Los informes se pierden (no hay copia).
- Ese borrado remoto **espera a que el `note.md` cifrado esté arriba** (`sectionDeleteWaitsForAnchor`, GitHub
  y Cloud): si el cifrado pierde y la nota queda en claro, `agent.md` sigue con ella.
- Si un pull lo trae de vuelta (otra máquina lo cambió antes de recibir el cifrado), se borra otra vez tras
  el pull (`broadcastPulledNotes`). `agent-tasks:read` de una nota cifrada devuelve vacío.
- Los marcadores van dentro del texto cifrado y reaparecen al quitar la contraseña, sin bloque (el CLI crea
  uno si se usa la tarea).
- **El usuario lo confirma antes:** si la nota lleva algún marcador (`noteHasAgentMarkers`) **o su
  `agent.md` tiene algún bloque** (huérfanos incluidos: `EncryptionModal` lo pregunta al abrirse), el modal
  de cifrado exige marcar una casilla para continuar, y no deja cifrar mientras main no haya contestado (si
  la lectura falla, no bloquea).
