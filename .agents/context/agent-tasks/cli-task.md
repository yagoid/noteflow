# Tareas con agentes: `noteflow task`

- [Tareas para agentes (`noteflow task …`)](#tareas-para-agentes-noteflow-task-)
- [Escritura y estados](#escritura-y-estados)
- [Progreso y uso](#progreso-y-uso)
- [Pull previo de `start` y `next`](#pull-previo-de-start-y-next)
- [Tanda, `onFinish` y briefing](#tanda-onfinish-y-briefing)
- [Hechos git](#hechos-git)
- [Ids, reparación y huérfanos](#ids-reparación-y-huérfanos)
- [Informe de `task finish`](#informe-de-task-finish)
- [`agent.md` en el sync del CLI](#agentmd-en-el-sync-del-cli)
- [Web, README y tests](#web-readme-y-tests)

## Tareas para agentes (`noteflow task …`)

Una tarea de checklist la ejecuta un agente externo; el estado va en un marcador de su línea
(`🤖<id>:<estado>`) y el detalle en el fichero reservado `agent.md` de la carpeta de la nota. Formato
(marcador, bloques, claves, huérfanos) en `.agents/context/agent-tasks/format.md`; lanzar un agente es
`noteflow run` (`.agents/context/agent-tasks/cli-run.md`); el lock entre procesos,
en `.agents/context/agent-tasks/cli-run.md` § "Lock entre procesos y escritura atómica". Aquí,
el lado del CLI: `cmdTask`, sección "Agent tasks" de `cli/noteflow.js`; subcomandos y flags en
`noteflow help task`.

**Objetivo: que el estado no mienta y que el agente no edite la nota a mano.** `start` imprime el
**encargo** (nota, sección, texto sin marcadores, líneas hijas verbatim, y las continuaciones de una tarea
con saltos de línea) y las **reglas literales** con el id sustituido (`agentBriefing`): el agente no
necesita saber el protocolo de antemano. `finish` sin informe sale con exit 1 sin cambiar nada, y solo lee
de `--file`/`--stdin`/`--summary` explícitos (no lee stdin por ser no-TTY, como `set`: un agente casi
nunca tiene TTY).

## Escritura y estados

### Tubería de escritura (`applyAgentWrite`)

Un comando `task` relee el `.md` de la sección, **cambia solo la línea de la tarea** (conserva el fin de
línea de cada línea y un BOM inicial), comprueba que la línea sigue siendo la que leyó (si no, error sin
escribir) y reescribe `note.md`:

- `updated` de la nota **siempre**, también en `report`, que solo cambia `agent.md`. Motivo: el pull de
  GitHub sin bases decide la carpeta por `updated` y no bajaría el `agent.md` nuevo.
- `updated` de la sección solo si cambió su línea.
- Luego `syncAgentWrite`: el ciclo NoteWrite (`.agents/context/cli/core.md` § "Escrituras del CLI:
  NoteWrite"), que sube solo eso y, si el remoto se movió, rehace la operación de la tarea sobre él.
- **`finish` lee el informe antes de la transacción** (`resolveAgentReport` → `agentTransaction`):
  `--stdin` puede esperar minutos y la escritura debe partir del disco de ese momento. **Dentro de
  `agentTransaction` no puede haber ningún `await`** (corre con el lock de la nota tomado).
- **Tarjeta de kanban marcada por el CLI → a la columna de hechas** (`withCheckedCardsMoved` dentro de
  `applyAgentWrite`): un `finish` con *on-finish check* sobre una tarjeta de un tablero con columna `done`
  la mueve, con sus líneas de detalle, al final de esa columna, la regla de `toggleCard`
  (`src/lib/kanbanOps.ts`). Tablero mal formado, sin columna `done` o ya en ella → no se mueve.
- **`section rename` renombra la sección en los bloques de `agent.md`** en la misma transacción
  (`renameAgentBlocksSection`).

### Estados y transiciones

- `start` vale desde `queued`, `interrupted`, `failed`, `review` y desde `running`/`waiting` sin señal;
  con señal reciente falla diciendo quién la tiene (`machine`, `agent`, desde cuándo) salvo `--force`.
  Una tarea `done` o con la casilla marcada no se empieza.
- `report`, `ask`, `finish` y `fail` exigen `running`/`waiting` (el estado **escrito**: una tarea «sin
  señal» se reanuda con un `report`). Sobre una tarea hecha o marcada dicen «is already done/checked off —
  nothing to …». `report` devuelve `waiting` a `running` y borra `question`.
- La reclamación es atómica en local (leer-comprobar-escribir bajo el lock de la nota) y, con sync, **se
  confirma leyendo el remoto**: § "La línea y el bloque, una sola operación".
- **`accept <ids>`** marca como aceptadas (`.agents/context/agent-tasks/format.md` § "`accepted`") las
  `queued`, `interrupted`, `failed` y sin señal, sin empezarlas. Salta, diciéndolo y sin fallar, las que ya
  van, las hechas y las `review` (su trabajo está hecho: las devuelve a la cola quien lo lea, o un `start`);
  exit 1 solo si no queda ninguna aceptada ni en curso. `ids` incluye las que ya van: son del mismo agente y
  su señal mantiene vivas a las demás. `start` no mira la marca.
- `next` y `run "<nota>"` pasan por alto las aceptadas vigentes y, si no queda otra, dicen cuántas hay; los ids
  explícitos (`start`, `run <ids>`, `request`) no. `queue --match` sobre una aceptada la libera.
- `next` sin nada en cola sale con exit 0 y `--json` da `{ id: null }`.
- **`next --any` solo da id a las tareas más externas** (`agentTaskUnderOpenTask`, la regla de
  `openAgentTasksOfDoc` de la app): una subtarea bajo una tarea abierta (sin marcar, con texto) es detalle
  de su encargo; bajo una marcada o vacía cuenta por sí misma.
- **Quién escribe `interrupted`:** solo el cierre de `noteflow run`; ningún comando `task`.

## Progreso y uso

### `report --percent` y `progressLog`

- `--percent <0-100>` es la estimación del agente de cuánto lleva de la tarea entera (clave `percent`). Se
  valida **antes** de la transacción (`parseAgentPercent`: entero, `40` o `40%`). Texto y `--percent` van
  juntos o cada uno solo (el que falta conserva su valor; un `--percent` solo también es señal de vida).
  Lo pide la regla de progreso del encargo y la del prompt (`ruleReport`, mismo texto en la app y en
  `noteflow run`; el literal `--percent <0-100>` no se traduce).
- Cada `report` añade una entrada (hora de su `lastSignal`, `percent`, texto) a `progressLog`, para que la
  línea de tiempo de la app sea completa (`appendAgentProgressLog`; límites y por qué `ask` no, en
  `.agents/context/agent-tasks/format.md`). `ask` graba `askedAt`. El `start` que reclama borra
  `progress`, `percent` y `progressLog`.
- `agentOneLine` pasa también U+2028/U+2029 a espacio: con uno de ellos la línea de la clave no se leía y
  se perdía entera.

### Uso y coste (`usage`)

`report`, `ask`, `finish` y `fail` miden solos los tokens del agente en **esa** tarea y los guardan en la
clave `usage` (`agentUsageFor` / `applyAgentUsage`); el agente no hace nada. Se mide **antes** del lock (en
el `pickDirs` de la transacción) y solo si la tarea está viva; bajo el lock se descarta si `startedAt` ya
no es el de la medición, y nunca baja dentro de un intento. Cualquier fallo, o más de
`AGENT_USAGE_BUDGET_MS`, es «sin medida»: ni rompe el comando ni imprime nada. **Privacidad:** de los
registros locales de sesión solo se leen recuentos de tokens, modelos, horas y los comandos `noteflow
task …`; solo se guardan los recuentos.

- **Claude Code** (`CLAUDE_CODE_SESSION_ID`, que los subagentes heredan): `<CLAUDE_CONFIG_DIR |
  ~/.claude>/projects/*/<sesión>.jsonl` y `<sesión>/subagents/**/agent-*.jsonl`. Una respuesta ocupa
  varias líneas con el mismo `message.id`: se cuenta una vez, también entre ficheros (una bifurcación
  copia la conversación).
  - **Dueño** de la tarea (`agentStartRank`): el fichero con su `task start` en un `input.command` (nunca
    en el prompt del tool Agent) a ±120 s de `startedAt`; a igualdad, el más próximo. **Sin dueño no se
    mide**: otra sesión puede cerrar la tarea con su propio trabajo detrás. Solo dentro del `noteflow run`
    que la tiene vale el principal. Cuentan el dueño y sus descendientes, menos los que empezaron otra
    tarea.
  - **Ventana:** desde el último mensaje humano o el último `task finish|fail` anteriores a `startedAt`
    (en un subagente, solo lo segundo), sin la respuesta del `finish`.
  - Los comandos se reconocen por texto como los leería la shell (`agentTaskIdsInCommand`): para otras
    tareas y para los límites tiene que ser el CLI en ejecución, no un mensaje de commit que diga «task
    start …».
- **Codex** (`CODEX_THREAD_ID`): `<CODEX_HOME | ~/.codex>/sessions/AAAA/MM/DD/rollout-*-<hilo>.jsonl`.
  Cada `token_count` cuenta por lo que **añade** al total (un hilo bifurcado hereda el total del padre).
  Misma exigencia de `task start` y misma ventana. El `token_count` de una respuesta se escribe **después**
  de ejecutar su comando: el que sigue a un `finish` es aún de la tarea anterior. Un subagente de Codex es
  otro hilo.
- **Qué sesión:** dentro de un `noteflow run` (token + `NOTEFLOW_RUN_AGENT`) solo la de su agente (la otra
  variable puede venir heredada de la shell); fuera, la que contiene el `start`.
- **Precios** (`AGENT_CLAUDE_PRICES`, `AGENT_OPENAI_PRICES`; fecha y URLs en el comentario: al revisarlos,
  actualiza las dos cosas): coincidencia **exacta** del nombre normalizado (un modelo futuro sale sin
  precio, no con el del vecino), aplicados **por respuesta**. Una respuesta sin precio deja a su modelo
  sin `usd` (importe parcial).
- **Límites:** si la tarea cambia de sesión a mitad no se suma (un `start` nuevo empieza de cero); un
  permiso de `task start` aprobado más de 2 min después de pedirse no se reconoce; el `service_tier`
  priority de Codex se estima a precio estándar; con subagentes en paralelo, lo que gasta el principal
  repartiendo no se atribuye a ninguna tarea; dos tareas abiertas a la vez en el mismo fichero se cuentan
  en las dos; Gemini, OpenCode y los comandos propios no se miden; hace falta un CLI con medición en el
  `PATH` **del agente**.
- Tests: `tests/cli/agentUsage.test.ts`. `tests/helpers/agentSession.setup.ts` quita las dos variables
  del entorno: los tests pueden correr dentro de un agente.

## Pull previo de `start` y `next`

Con un backend que el CLI pueda usar (Cloud activo, o GitHub con token **legible**: con el cifrado de la
app el CLI no sube nada y no se intenta), `start` y `next` hacen el pull de siempre antes de
`loadAgentContext` (`agentPullFirst`). Motivo: un agente en otra máquina necesita la tarea recién apuntada
y no debe depender de acordarse de `noteflow pull`.

1. **Nunca aborta:** sin red, sesión caducada, origen en espera o un `CliExit` dentro del pull (se
   restaura `process.exitCode`) → una línea `Warning: could not pull before looking for the task (…)` en
   stderr y sigue con lo local (pero un `start` cuya reclamación no llega al remoto se deshace: § "La
   línea y el bloque, una sola operación").
2. **Lo que imprime el pull va a stderr** (`infoToStderr`): stdout es del encargo o del JSON.
3. `--no-pull` lo salta; sin sync no cambia nada. Va **antes** de la transacción: dentro del lock no se
   espera nada.

`report`/`ask`/`finish`/`fail` no hacen pull (ya suben por la tubería de escritura; un pull a mitad solo
añade latencia y un punto de fallo), salvo **uno** cuando el id está en dos líneas de una nota
(`agentPullIfRepeated`, `.agents/context/agent-tasks/sync.md` § "La línea de una tarea de agente en la
fusión"). `queue` tampoco.

Con GitHub, el pull decide fichero a fichero contra las bases (`.agents/context/sync/cli-github.md`
§ "`noteflow pull` decide fichero a fichero"); sin bases (primera conexión al repo), si el `updated` del
`note.md` remoto es mayor, la nota remota entera pisa la local. Con Cloud el pull es de tres vías.

## Tanda, `onFinish` y briefing

- **Tanda:** `start a b c` guarda `batch: a,b,c` en los tres bloques, empieza solo `a` y pone el resto
  `queued` con la marca `accepted`; `finish`/`fail` anuncian `Next: noteflow task start <id>` o `Queue complete`. Todo se valida
  antes de escribir.
- **`onFinish`:** flag de `start` > lo que ya tenga el bloque (lo puso el `start` de la tanda, así la
  tanda entera lo conserva) > `agentTasks.onFinish` de `settings.json` > `review`. `check` → `done` +
  casilla `[x]`; `review` → `review` sin marcar.
- **Idioma:** el encargo va siempre en inglés (es protocolo), pero pide escribir informe, progreso y
  preguntas **en el idioma de la app** (`uiLanguage()`: `language` de `settings.json` o el locale del
  sistema). Por eso las reglas del encargo no tienen espejo ES.
- **Commit:** si el cwd de `start` es un repo git con al menos un commit (`agentGitStart`), añade una regla
  según `agentTasks.commit` (Ajustes → Agent tasks → *Git commit*), leído en cada `start`: `true` →
  commitear antes de cerrar, solo sus ficheros; ausente/`false` → no commitear y dejar los cambios para que
  los revise el usuario. Como el prompt de la app y el de `run` mandan ejecutar `start`, la regla llega por
  los dos caminos y a cada subagente.
- **Excepción, tarea de una tanda en paralelo** con `commit: true`: la regla dice no commitear (lo hace el
  principal al acabar) y listar los ficheros en el informe; la línea del principal (`parallelCommit`) va
  en el prompt. `claimAgentTasks` decide «en paralelo» (calculado **antes** de que el claim reescriba
  `batch`) por cualquiera de:
  - **`task start <id> --parallel`** (un solo id; con varios → exit 1): es la única señal fiable en el
    camino del **prompt copiado**, donde no hay run ni nada en el bloque. Además borra siempre el `batch`
    del bloque.
  - **Dentro de un `noteflow run`** sin el flag: token válido en `NOTEFLOW_RUN_ID`, 2+ ids en
    `NOTEFLOW_RUN_TASKS`, el id entre ellos y **sin** ese id en el `batch` de su bloque. Funciona porque
    el claim de `run --parallel` borra `batch` y el de un run secuencial siempre lo graba.

  No se graba nada nuevo en `agent.md`. Tests: `tests/cli/agentTasks.test.ts`, `tests/cli/agentRun.test.ts`.

## Hechos git

`agentGitStart`/`agentGitEnd` (`git` por `execFileSync`, sin fallar si no hay git), calculados **antes**
de tomar el lock de la nota: rama y HEAD al empezar; al terminar, commits (`rev-list --count`) y ficheros
entre el HEAD inicial y el actual, **solo si el repo del cwd contiene ese commit**.

- `gitFilesChanged` es la **unión** de los ficheros commiteados (`diff --name-only -z --no-renames`: un
  renombrado cuenta como sus dos rutas; `-z` para que una ruta no ASCII case con la de `status -z`) y de
  los cambios **sin commitear** (`agentGitDirtySince`: modificados, staged y nuevos no ignorados) con
  `mtime` ≥ `startedAt` − 2 s. Motivo: el defecto es no commitear, y contar solo lo commiteado daba «0
  ficheros».
- **Cota superior en árbol compartido:** lo que ya estaba sucio al empezar y no se tocó no cuenta; lo que
  otro escribió **mientras** la tarea corría sí (no se puede distinguir sin instrumentar al agente). Los
  borrados sin commitear no cuentan (no tienen `mtime`).
- `finish` guarda además **la lista** `gitFiles` (formato en `.agents/context/agent-tasks/format.md`): por
  fichero, su estado y sus líneas del commit inicial al árbol de trabajo (`git diff --numstat -z` y
  `--name-status -z` con `--no-renames --no-ext-diff --no-textconv`; uno sin seguimiento es `A` y sus
  líneas se cuentan leyéndolo). **Tope de trabajo:** se para a las 50 entradas, y qué ficheros no tienen
  seguimiento sale del `status -z` ya leído (sin una llamada a git por fichero).
- `finishAgentTask` solo aplica los hechos si el bloque sigue apuntando al mismo `gitStartHead` (si alguien
  reinició la tarea en medio, se omiten). `task show` enseña la lista tras el informe
  (`agentChangedFilesLines`).

## Ids, reparación y huérfanos

- **Reparación tolerante** (`resolveAgentTask`): marcador sin bloque → el bloque se crea en la siguiente
  escritura; bloque sin marcador → se busca una única tarea sin marcar con el mismo texto (primero en su
  sección) y se vuelve a marcar; si no aparece, `report`/`ask`/`finish`/`fail` actualizan solo el bloque
  con un aviso y `start` falla. Id desconocido → `Did you mean` (con `--json`, `code: "task_not_found"`).
- **Id en dos líneas de la misma nota** (de un cliente anterior, del móvil o de una edición a mano; la
  fusión por ítems ya no lo produce): todos los comandos por id fallan sin escribir, listando las líneas, y
  dicen la salida: dejar una sola (`path` + editar + `touch`) o **`task dismiss <id>`, que aquí sí
  funciona** (quita el marcador de todas y borra el bloque). `--title` no se ofrece (no las distingue).
- **Id en notas distintas** (una copia de conflicto de carpeta entera copia secciones y `agent.md`) →
  error que las lista; `--title <carpeta>` elige la nota.
- **Vida de un bloque ≠ lectura de tareas.** Los comandos actúan sobre líneas leídas de forma estricta
  (`agentTaskLines`: casilla, fuera de bloque de código con las reglas de fences de CommonMark). Pero si un
  bloque es huérfano lo decide **`agentIdsIn`, conservador a propósito**: el id vive mientras `🤖<id>:`
  aparezca en cualquier punto de cualquier sección (sin casilla, en una cita, dentro de un fence, tras un
  fence sin cerrar). Motivo: con la lectura estricta, quitar la casilla, citar la tarea o dejar un fence
  abierto encima marcaba su informe como huérfano y se borraba a los 7 días. Los ids nuevos tampoco
  reutilizan uno mencionado así.

## Informe de `task finish`

### Imágenes y dibujos

`task finish` incrusta los ficheros **locales** a los que apunta el markdown del informe, antes del lock y
de cualquier escritura (`embedAgentReportFiles`; ruta relativa al fichero de `--file`, o al cwd con
`--stdin`/`--summary`; también absoluta o `file:`). Test: `tests/cli/agentReportFiles.test.ts`.

- `![alt](x.png|jpg|jpeg|gif|webp|svg)` → `data:<tipo>;base64,…`; el tipo sale de los primeros bytes.
- `![](x.excalidraw)` o `![](x.mmd|.mermaid)`, **solos en su línea**, pasan a un bloque de dibujo en
  columna 0 (la app no lee un marcador sangrado). Excalidraw va en una línea dentro del fence, la forma de
  «documento entero» que acepta `parseSceneBody` de la app, y se rechaza si no lo aceptaría
  `sceneFromDocument` (`agentReportExcalidrawBody`). Mermaid, tal cual con un fence más largo que cualquier
  línea de backticks que contenga.
- No se tocan URLs, anclas ni nada dentro de código.
- **Errores (exit 1, nada escrito):** fichero inexistente, que no es la imagen que dice su extensión,
  dibujo metido en una línea de texto, o más de `AGENT_REPORT_FILES_MAX` (1 MB) entre todos.
- `task show` en texto acorta cada `data:` y cada escena (`agentReportForTerminal`); `--json` da el informe
  entero.
- El prompt de la app (`agentPrompt.ts` y su espejo en el CLI) no lo menciona: todo agente pasa por
  `task start`, cuyo encargo lo propone.

Decisión: `.agents/decisions/cli-report-files-inline.md`.

### Informes conservados

Un `task finish` rechazado (la tarea se cerró, se devolvió o se borró, aquí o en otra máquina) no pierde su
informe (`keepRefusedReport`): se guarda en el bloque de su tarea (`> Report of a refused finish · …`, sin
tocar línea ni estado; hasta 3 por bloque) o, si no cabe, en `<dir de ajustes del CLI>/agent-reports/`
(0600), y lo dice.

## `agent.md` en el sync del CLI

Sube y baja como un fichero de sección: todos los caminos enumeran `<dir>/*.md` y los planificadores
trabajan por fichero, no por índice. El lado de la app: `.agents/context/agent-tasks/sync.md` § "`agent.md`
en el sync".

- Ninguna escritura del CLI lo borra por no estar en el índice (`landNoteTexts` solo toca lo que cambia).
  El mantenimiento de huérfanos (`maintainedAgentText`) va dentro del NoteWrite del comando: sube con él, o
  se borra en el remoto si se quedó sin bloques.
- **`noteflow push` deja lo que otro comando está enviando** (`sayInFlightElsewhere`, GitHub y Cloud): los
  ficheros con `.sending` de un comando vivo de este equipo no los sube, lo dice y siguen pendientes.
  Motivo: si el push los subía, el cambio llegaba antes de que su comando lo juzgara y, si este lo
  rechazaba, salía con error con su efecto ya arriba.

### Borrado remoto condicionado

El borrado remoto de `agent.md` (y de cualquier fichero de nota) es **siempre condicionado a la versión que
esta máquina vio**: otra máquina puede haber subido un `agent.md` con más bloques.

- **Cloud:** `PATCH files?path_key=eq.<k>&seq=eq.<seq de la base>` con `Prefer: return=representation`
  (compare-and-swap: el trigger da un `seq` nuevo a cada escritura). Ninguna fila → no se envía tombstone,
  aviso `… a newer version is there — 'noteflow pull' brings it back`, y el pull de tres vías lo restaura.
  **Sin base** → no se envía nada. El fallback 403 → DELETE físico lleva la misma condición.
- **GitHub:** `removeRemoteFile` con bases; si cambió allí devuelve `conflict` y no borra. El siguiente
  `noteflow pull` lo vuelve a bajar.

### La línea y el bloque, una sola operación

- **En un claim, el bloque sube antes que la línea** (`takeToRemote`: `claimFirst`) y la línea **nunca**
  sube sin él: si `agent.md` falla o se mueve, la línea queda pendiente. Así una línea `running` allí
  siempre tiene el bloque que dice quién la tiene. Los demás comandos suben la línea primero (el estado es
  de la línea). Límite: un `ask`/`report` cuya línea sube y cuyo bloque espera, mientras otra máquina
  cierra la tarea, sale con error sin poder deshacer la línea (caso fijo
  `ask-half-up-then-finished-elsewhere`).
- **La identidad de un claim es su bloque: su token y su máquina** (`claimIdOf`), nunca los bytes de la
  línea ni el `startedAt` solo. Cada claim graba `claim: <aleatorio>.<comprobación>` (`agentClaimToken`;
  lo aleatorio se decide una vez por comando: rehacer el claim no cambia ni el token ni `startedAt`). La
  comprobación ata el token a `startedAt` y `machine`: un cliente que no conoce la clave reescribe esos dos
  y deja el token, que ya no casa, y el bloque se identifica entonces por `startedAt` + `machine`
  (`agentClaimId`, `electron/sectionMerge.ts`). Decisión: `.agents/decisions/cli-claim-identity.md`.
- **Un claim se juzga sobre el remoto tal como está** (`claimRefusedThere`, en `planNoteWrite`), no solo
  sobre su base: otro comando de este equipo puede haber movido la base a la versión con el claim de otra
  máquina y la regla de tres vías lo tomaría por un no-cambio. Se rechaza si allí hay un claim vivo de
  otro, o el bloque de un claim **en camino** (`claimInFlight`: bloque `running`/`waiting` sin
  `finishedAt` posterior, con señal de hace menos de `CLAIM_IN_FLIGHT_MS`; no `queued`, que también es una
  tarea devuelta a la cola), o si allí la línea está viva y no lo estaba al leerla. El claim que el comando
  leyó (un `--force`) no cuenta. Una señal más de `CLAIM_CLOCK_SLACK_MS` por delante del reloj local no
  cuenta (un reloj adelantado retendría la tarea).
- **Una línea viva sin claim en su bloque** (un CLI anterior subió su línea y no su bloque) no se da por
  abandonada mientras su sección se editó hace menos de `staleMinutes` (`claimAgentTasks`).
- **Dos claims del mismo id fusionados: gana uno entero** (`mergeAgentDoc`, `CLAIM_KEYS`): todas las
  claves del claim salen del mismo lado (el `startedAt` mayor y, a igualdad, el token mayor), igual en
  todos los dispositivos. El perdedor se entera al confirmar.
- **Un claim se confirma leyendo el remoto** (`claimStateThere`; decide `syncAgentClaim`): confirmado si
  allí su línea está `running` (o `waiting`) en la sección que sea y su bloque lleva su identidad. Si no,
  `start`/`run` salen con error y no ponen a trabajar a nadie:
  - `taken`: allí hay el claim vivo de otro. Esa tarea ni se toca, y se excluye por su id: en el disco aún
    lleva nuestro claim, así que por identidad pasaría por propia. Las demás de la tanda que conserven nuestra
    marca `accepted` vuelven a como estaban (`unclaimRunBatch`, juzgado sobre el remoto): ningún agente va a
    ir a por ellas y la señal de la primera las mantendría aceptadas. Si queda algo de la nota por subir no se
    escribe entonces, porque arrastraría nuestro claim: se apunta como en `unknown` y lo termina el siguiente
    `pull`/`push`.
  - `absent`: allí no está o nada suyo llegó; se deshace aquí como un claim rechazado y, si su bloque
    llegó, `unclaimRunBatch` lo devuelve también allí.
  - `unknown`: no se pudo leer el remoto. Se deshace aquí **ya**, sin dejar nada por subir
    (`takeBackUnknownClaim`): lo que no llegó vuelve a como estaba; lo que llegó se queda. Motivo: dejarlo
    pendiente lo fusionaría más tarde con el claim de otra máquina o subiría a medias (una tarea `running`
    sin claim de nadie). Se apunta en `<carpeta>.<token>.claim` junto a los locks
    (`keepUnconfirmedClaim`) y el siguiente `pull`/`push` de este equipo lo termina
    (`retireUnconfirmedClaims`): solo devuelve una tarea con **este** token, o en cola con la marca
    `accepted` de este claim (guardada en el registro; uno sin ella es de un CLI anterior y no libera una
    tarea marcada), nunca una `running` sin bloque. Peor caso: la tarea queda `running` sin agente hasta `staleMinutes`.
  - Una escritura que **deshace** un claim (`unclaimRunBatch`, `takesBack`), si sobre el remoto no hay nada
    que deshacer, deja lo de allí: nunca su propio «deshacer».
  - **Con sync configurado, `task start`/`run` sin red no arrancan**; `report`/`ask`/`finish` sí funcionan
    sin red y quedan pendientes. Sin sync (o nota local) el claim es local y vale. Decisión:
    `.agents/decisions/cli-claim-confirm-remote.md`.
- **Lo que ya subió entero no se deshace ni da error** (`doneWhole`): si cada fichero de un comando de
  tarea rechazado al rejuzgarse ya está arriba (subido por él o por otro comando de este equipo que leyó
  su cambio bajo el lock), el comando se hizo y solo sube su `note.md`. **Salvo un claim**: tiene que seguir
  siendo suyo al acabar, o su agente trabajaría en una tarea de otro.
- **Un `agent.md` sin base en Cloud solo sube donde no hay ninguno** (`cloudPushFile` del CLI y
  `uploadFileRow` de la app: `baseSeq` 0, no `null`). Con `null`, la regla de fechas del servidor dejaba
  que un `agent.md` local más reciente pisara entero el de allí, con el claim de otra máquina dentro. Sobre
  una **lápida** sube encima de ella con su `seq` (`settleAgentOverTombstone` en la app, lo mismo en
  `cloudPushFile`; el plan de tres vías le da esa `seq` como base).
- Al subir (`planNoteWrite`), un bloque toma el estado de la línea de su tarea cuando **solo el remoto**
  cambió esa línea desde la base; si la cambió este lado, se queda el del bloque.

### Fusión, pull y copias de conflicto

- **La fusión de `agent.md` es por bloques, sin marcas** (`mergeAgentDoc`, igual en `electron/sectionMerge.ts`
  y en el CLI): bloque a bloque por id, clave a clave, y el informe por líneas con todas las de los dos.
  **Nunca escribe marcas `> ⚠`** dentro de `agent.md`.
- **Marcas `> ⚠` heredadas** (de un cliente anterior o del móvil viejo): no se anuncian
  (`userFacingSectionFiles`); el lector las resuelve (`parseAgentDoc`: de una clave repetida gana la
  última, de un id repetido el primer bloque) y la siguiente escritura del CLI deja el fichero canónico.
  El paso 3b de las fusiones **no** reescribe un fichero así (perdería el otro gemelo).
- **Pull de GitHub** (`cmdPull`) y la vía de `githubResolveConflictDir`: no borran un `agent.md` local que
  GitHub no tiene salvo que se borrara allí (`agentFileDeletedOnGithub`: tenía base y el local no cambió).
  La fusión (`githubMergeConflictDir`) conserva un `agent.md` borrado allí y cambiado aquí.
- **Copia de conflicto con GitHub:** solo la crea `noteflow push` cuando una carpeta no se puede fusionar
  (las escrituras de comandos rehacen su cambio, no copian) y la sube al momento. El pull nunca crea copia.
- **Pull de Cloud** (`cloudReconcileDirThreeWay`): `agent.md` nunca va a una copia de conflicto «solo de
  estas secciones» (sería una nota-copia sin secciones). Si la fusión lanzara una excepción, el local se
  pisa con el del servidor sin copia (se pierde el informe local no subido; sin test).
- **Límites conocidos:** sin bases (primera conexión a un repo de GitHub), si el `note.md` remoto es más
  nuevo, su `agent.md` pisa el local entero; si el **texto** de la línea choca en una fusión, las dos
  versiones van entre marcas con el id solo en la primera; una copia de conflicto de carpeta entera
  duplica los ids. El **móvil** aún no conoce `agent.md`.

## Web, README y tests

**Si cambian `noteflow help task`/`help run`, las etiquetas de la app o la lista de agentes de «Run
with», actualiza la web**: `/cli` (grupo «Agent tasks» de `docs/src/data/cli.ts` y la prosa
`#agent-tasks`), `/features#agent-tasks` y la entrada del `README.md`. Inventario en
`.agents/context/web/inventory.md` § "`/cli`".

Tests: `tests/cli/agentTasks.test.ts` (helpers puros; comandos reales aislados, también `APPDATA`/
`XDG_CONFIG_HOME`; `agent.md` contra un GitHub en memoria) y `tests/cli/agentTasksCloud.test.ts` (Cloud
en memoria con el PATCH condicionado). **Sin test:** el fallback 403 → DELETE del borrado condicionado y
la excepción en la fusión de `agent.md`.
