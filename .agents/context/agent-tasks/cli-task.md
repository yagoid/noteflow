# Tareas con agentes: `noteflow task`

## Tareas para agentes (`noteflow task …`)

**Tareas para agentes (`noteflow task …`, desde v2.17.0).** Una tarea de checklist la ejecuta
un agente externo; el estado va en un marcador de su línea (`🤖<id>:<estado>`) y el detalle en el fichero
reservado `agent.md` de la carpeta de la nota. **Formato** (marcador, bloques, claves, huérfanos, qué
hace hoy la app) en `.agents/context/agent-tasks/format.md` § "Tareas para agentes"; aquí, los comandos y las decisiones.
- **Comandos** (`cmdTask`): `list`, `queue <nota> <sección> --match`, `next <nota> [sección] [--any]
  [--no-pull]`, `start <id>… [--on-finish check|review] [--agent n] [--force] [--no-pull] [--parallel]`, `report`, `ask`,
  `finish (--file | --stdin | --summary)`, `fail`, `show`, `dismiss`. `--json` en
  `list`/`show`/`next`/`queue`. Flags nuevos: `--match`, `--state`, `--on-finish`, `--agent`, `--summary`,
  `--percent` (valor) y `--any`. Lanzar un agente sobre las tareas es otro comando, `noteflow run` (más abajo).
- **Objetivo: que el estado no mienta y que el agente no edite la nota a mano.** `start` imprime el
  **encargo** (nota, sección, texto sin marcadores, líneas hijas verbatim) y las **reglas literales** con
  el id sustituido (`agentBriefing`): el agente no necesita saber el protocolo de antemano. Una tarea con
  **saltos de línea** (líneas de continuación, `.agents/context/agent-tasks/format.md` § "Tareas para agentes") sale entera:
  `Task: <primera línea>` y cada continuación debajo, en su línea, sangrada 6 espacios (CLI v2.23.3;
  antes el agente solo veía la primera). `finish` sin
  informe (o vacío) sale con exit 1 sin cambiar nada; solo `--file`/`--stdin`/`--summary` explícitos (no
  lee stdin por ser no-TTY, como `set`: un agente casi nunca tiene TTY).
- **Tubería de escritura propia** (`applyAgentWrite`): un comando `task` relee el `.md` de la
  sección, **cambia solo la línea de la tarea** (conserva el fin de línea de cada línea y un BOM inicial),
  comprueba que la línea sigue siendo la que leyó (si no, error sin escribir nada) y reescribe `note.md`
  (`updated` de la nota siempre —también en `report`, que solo cambia `agent.md`: sin eso el pull de
  GitHub, que decide la carpeta por `updated`, no bajaría el `agent.md` nuevo— y `updated` de la sección
  solo si cambió su línea); una sección cuyo índice apuntaba a un fichero distinto de `<id>.md` pasa a
  `<id>.md`. Luego `syncAgentWrite` (el ciclo NoteWrite, arriba: sube solo eso y, si el remoto se movió,
  rehace la operación de la tarea sobre él).
- **Estados y transiciones:** `start` vale desde `queued`, `interrupted`, `failed`, `review` y desde
  `running`/`waiting` sin señal; con señal reciente falla diciendo quién la tiene (`machine`, `agent`,
  desde cuándo) salvo `--force`; una tarea `done` o con la casilla marcada no se empieza. `report`, `ask`,
  `finish` y `fail` exigen `running`/`waiting` (el estado **escrito**: una tarea "sin señal" se reanuda con
  un `report`). `report` devuelve `waiting` a `running` y borra `question`. La reclamación es atómica en
  local (leer-comprobar-escribir bajo el lock de la nota, también entre procesos) y, con sync, **se confirma
  leyendo el remoto** (desde CLI 2.27.0): si no está allí con su identidad, `start`/`run` salen con `Not
  started: …` y no ponen a trabajar a nadie (ver "La línea y el bloque, una sola operación").
- **`report --percent <0-100>` (v2.22.0): cuánto lleva.** La estimación del agente de cuánto lleva de la
  tarea entera, en la clave `percent` del bloque (`note-format.md`). Se valida **antes** de la
  transacción (`parseAgentPercent`: entero 0–100, `40` o `40%`; otro valor → exit 1 con
  `--percent takes a whole number from 0 to 100 …`, nada escrito). El texto y `--percent` van juntos o
  cada uno solo: el que falta conserva su último valor (un `--percent` solo también es señal de vida y
  devuelve `waiting` a `running`, como cualquier `report`); sin ninguno, el error de uso
  (`AGENT_REPORT_USAGE`). Lo pide la regla de «Progreso» del encargo (`agentBriefing`) y la del prompt
  (`ruleReport`, mismo texto en la app y en `noteflow run`; el comando lleva el literal
  `--percent <0-100>`, sin placeholder traducido). `task list` lo enseña en la línea de progreso
  (`… 40% · texto`) y `list`/`show --json` traen `percent` (número o `null`). Lo borra el `start` que
  reclama, con `progress`.
- **Histórico de avisos (v2.32.0, `appendAgentProgressLog`; tarea ho4ff):** cada `report` añade además
  una entrada con su hora (la de su `lastSignal`), su `--percent` y su texto a la clave `progressLog` del
  bloque (formato y límites en `note-format.md`; `ask` no, por una carrera con `finish` que explica ahí).
  Así la línea de tiempo de la app es completa, no solo el último `progress`. `task show` la lista bajo
  *Progress* (en vez de la clave en crudo) y `show --json` trae `progressLog` ya leído (`[{ at, percent,
  text }]`). La borra el `start` que reclama, con `progress`. `ask` graba aparte la hora de su pregunta
  (`askedAt`, que se borra con `question`; `note-format.md`). `agentOneLine` pasa también U+2028 / U+2029
  a un espacio: con uno de ellos, la línea de la clave no se leía y se perdía entera (`progress`,
  `question`, `progressLog`…).
- **Uso y coste (v2.26.0, `agentUsageFor` / `applyAgentUsage`): cuánto ha gastado la tarea.** `report`,
  `ask`, `finish` y `fail` miden solos los tokens del agente en **esa** tarea y los guardan en la clave
  `usage` (`note-format.md`); el agente no hace nada. Se mide **antes** del lock (en el `pickDirs` de la
  transacción, como git en `finish`) y solo si la tarea está viva; bajo el lock se descarta si
  `startedAt` ya no es el de la medición y nunca baja dentro de un intento. Cualquier fallo, o más de
  `AGENT_USAGE_BUDGET_MS` (3 s; ~0,3 s en una sesión real de 130 MB), es «sin medida»: ni rompe el comando
  ni imprime nada. **Qué lee:** los registros locales de sesión — de ellos, solo recuentos de tokens,
  modelos, horas y los comandos `noteflow task …`; lo único que se guarda son los recuentos. `list`/`show
  --json` traen `usage` ya leído (`tokens`, `usd`, `partial`, `models`…), solo si lo hay.
  - **Claude Code** (`CLAUDE_CODE_SESSION_ID`, que los subagentes heredan: es la del padre):
    `<CLAUDE_CONFIG_DIR | ~/.claude>/projects/*/<sesión>.jsonl` (la más reciente) y
    `<sesión>/subagents/**/agent-*.jsonl`, con `toolUseId` de su `agent-*.meta.json` como padre. Una
    respuesta ocupa varias líneas con el mismo `message.id`: se cuenta una vez (la de más `output_tokens`),
    también entre ficheros (una bifurcación copia la conversación: es del principal). **Dueño** de la
    tarea (`agentStartRank`): el fichero con su `task start` en un `input.command` (nunca en el prompt del
    tool Agent) a ±120 s de `startedAt`; gana el CLI arrancando ese id, luego un texto que lo diga, luego el
    CLI arrancando una `$variable` (un bucle), y a igualdad el **más próximo** a `startedAt` (un `start`
    rechazado o un grep posteriores no cambian al dueño). **Sin ninguno no se mide**: otra sesión puede
    cerrar la tarea con su propio trabajo detrás. Solo dentro del `noteflow run` que la tiene (el
    `run` del bloque es su token: otro `start` se la quita) vale el principal, y el `start` del agente puede llegar mucho después (reimprime el
    encargo). Cuentan el dueño y sus descendientes,
    menos los que empezaron **otra** tarea (y los suyos). **Ventana**: después del último mensaje humano o
    del último `task finish|fail` anteriores a `startedAt` (lo más tardío; en un subagente, solo lo
    segundo; sin ninguno, desde el principio), con la respuesta del `finish` fuera. Los comandos se
    reconocen por texto (`agentTaskIdsInCommand`): para el dueño basta `task start <id>`; para otras tareas y
    para los límites tiene que ser el CLI en ejecución (`noteflow…`, un script, `$VAR`), no un mensaje de
    commit que diga «task start …». Se leen como la shell: hasta `#`, `;`, la comilla que cierra…, con los
    valores de los flags (entrecomillados o no) fuera. La caché escrita que el desglose no explica (vacío o
    una duración nueva) cuenta como la de 5 min.
  - **Codex** (`CODEX_THREAD_ID`): `<CODEX_HOME | ~/.codex>/sessions/AAAA/MM/DD/rollout-*-<hilo>.jsonl`.
    Cada evento `token_count` cuenta por lo que **añade** al total (repetido → 0; el primero, o si el total
    baja, su `last_token_usage`: un hilo bifurcado hereda el total del padre), con el modelo del último
    `turn_context`. Misma exigencia de `task start` en el hilo y misma ventana: el mensaje del usuario es `user_message` o, en las versiones de 2026-11,
    `item_completed` con `item.type: UserMessage`; el `token_count` de una respuesta se escribe **después**
    de ejecutar su comando, así que el que sigue a un `finish` es aún de la tarea anterior. Solo el propio
    hilo: un subagente de Codex es otro hilo (con su `CODEX_THREAD_ID`).
  - **Qué sesión:** dentro de un `noteflow run` (token + `NOTEFLOW_RUN_AGENT`) solo la de su agente (la otra
    variable puede venir heredada de la shell); fuera, la que contiene el `start` (Claude Code y, si no, Codex).
  - **Precios** (`AGENT_CLAUDE_PRICES`, `AGENT_OPENAI_PRICES`; fecha y URLs en el comentario: al revisarlos,
    actualizar las dos cosas): coincidencia **exacta** del nombre tras quitar `claude-`, la fecha y `[1m]`
    (un modelo futuro sale sin precio, no con el del vecino). Se aplican **por respuesta**: tramo largo,
    fast, US-only (×1,1) y búsquedas web son de cada petición. Una respuesta sin precio deja a su modelo
    sin `usd` (importe parcial).
  - **Límites:** si la tarea cambia de sesión a mitad (otra la reempieza o la sigue) no se **suma**: otra que
    no la arrancó no mide (tampoco un `claude --resume` de la sesión de un run, ya fuera de él), y un `start`
    nuevo empieza de cero; un `task start` cuyo permiso se aprueba más de
    2 min después de pedirse (el registro guarda cuándo se pidió) no se reconoce; el `service_tier`
    priority / fast de Codex se estima a precio estándar; lo posterior al `finish` (el mensaje final del agente) no cuenta, ni en Codex la respuesta
    del propio comando que mide; con subagentes en paralelo, lo que gasta el agente principal repartiendo
    no se atribuye a ninguna tarea; dos tareas abiertas a la vez en el mismo fichero se cuentan en las dos;
    Gemini, OpenCode y los comandos propios (`noteflow run` con un nombre sin «claude»/«codex») no se miden;
    en Codex, una petición sin `token_count` (compactaciones, la última interrumpida) no se ve (~1 % de
    menos en rollouts reales); una tarea sin comandos tras empezar (interrumpida) se queda sin dato. Hace
    falta un CLI ≥ 2.26 en el `PATH` **del agente**, y el `task start` de uno anterior no borra `usage`:
    una tarea reempezada con él enseña el gasto del intento anterior hasta que otro lo supere.
  - Tests: `tests/cli/agentUsage.test.ts` (registros sintéticos). `tests/helpers/agentSession.setup.ts`
    (setup de Vitest) quita las dos variables del entorno: los tests pueden correr dentro de un agente.
- **`start` y `next` hacen el pull ellos solos (v2.18.0, `agentPullFirst`).** Con un backend que el CLI
  pueda usar (Cloud activo, o GitHub conectado **con token legible**: si el token es el cifrado de la app,
  el CLI tampoco sube nada y no se intenta), antes de `loadAgentContext` se ejecuta el pull de siempre
  (`cloudPullNow` / `cmdPull`): un agente en otra máquina necesita la tarea recién apuntada y no debe
  depender de acordarse de `noteflow pull`. Reglas: (1) **nunca aborta** — sin red, sesión caducada, origen
  del directorio en espera (`evaluateCloudOrigin` ≠ `clear`, o el `throw` de `cmdPull`) o un `CliExit` de
  dentro del pull (se restaura `process.exitCode`) → **una línea** en stderr (`Warning: could not pull
  before looking for the task (<motivo>) — going on with the local notes`) y el comando sigue con lo local
  (pero un `start` cuya reclamación tampoco llega al remoto se deshace y sale con error: ver "La línea y el
  bloque, una sola operación");
  (2) **lo que imprime el pull va a stderr** (`infoToStderr`, el mismo desvío que `--json`): stdout es del
  encargo o del JSON; (3) `--no-pull` lo salta; (4) sin sync no cambia nada. `report`/`ask`/`finish`/`fail`
  **no** hacen pull (salvo con su id en dos líneas de una nota, ver abajo): ya suben por la tubería de
  escritura, y un pull en mitad del trabajo solo añadiría latencia y un punto de fallo. `queue` tampoco (no se pidió; escribe sobre una nota que el usuario acaba
  de nombrar). El pull va **antes** de la transacción, así que dentro del lock no se espera nada.
  **Qué pull es, con GitHub:** el de siempre (`cmdPull`), que desde CLI 2.24.1 decide **fichero a
  fichero** contra las bases del CLI (`planGithubPullDir`, `sync.md` § GitHub "`noteflow pull` decide
  fichero a fichero"): lo que cambió solo en GitHub baja, lo cambiado en los dos lados se fusiona (sin
  subir: lo sube la escritura del comando o el siguiente `push`). Sin bases (primera conexión al repo, o
  Cloud activo en la app) sigue la regla histórica: si el `updated` del `note.md` remoto es mayor, **gana
  la nota remota entera** y pisa lo local sin subir. Con Cloud el pull es de tres vías. Además
  `report`/`ask`/`finish`/`fail` hacen **un** pull cuando el id está en dos líneas de una nota
  (`agentPullIfRepeated`, `.agents/context/agent-tasks/sync.md` § "La línea de una tarea de agente en la fusión").
- **Tanda:** `start a b c` guarda `batch: a,b,c` en los tres bloques, empieza solo `a` y pone el resto en
  `queued`; `finish`/`fail` anuncian `Next: noteflow task start <id>` (el primero de la tanda que siga
  `queued`) o `Queue complete`. Todo se valida antes de escribir nada.
- **`onFinish`:** flag de `start` > lo que ya tenga el bloque (lo puso el `start` de la tanda: así la tanda
  entera conserva el suyo aunque los siguientes `start` vayan sin flag) > `agentTasks.onFinish` de
  `settings.json` > `review` (el defecto desde CLI 2.25.0 / 2026-11-23; antes `check`). `check` → `done` +
  casilla `[x]`; `review` → `review` sin marcar.
- **Briefing — idioma y commit** (CLI v2.24.0, `agentBriefing`): el encargo que imprime `start` va
  siempre en inglés (es el protocolo para el agente), pero sus reglas le piden escribir **el informe, las
  líneas de progreso y las preguntas en el idioma de la app** (`uiLanguage()`: `language` de
  `settings.json`, o el locale del sistema con `system`) — lo que lee el usuario. Si el cwd de `start` es un
  **repo git con al menos un commit** (lo que ve `agentGitStart`: el `gitStartHead` del claim o, al
  reimprimir dentro de un `noteflow run`, el del `start` actual o el del bloque), añade una regla más según
  `agentTasks.commit` (Ajustes → Agent tasks → *Git commit*): `true` → commitear antes de cerrar, solo
  sus ficheros y con un mensaje que diga qué hace; ausente/`false` → **no** commitear y dejar los cambios
  para que los revise el usuario. Fuera de un repo (o en uno sin commits) no se dice nada. Se lee de los
  ajustes en cada `start` (el prompt de la app y el de `run` ya mandan ejecutar `start`, así que la regla
  llega en los dos caminos, también a cada subagente en paralelo). **Excepción, una tarea de una tanda en
  paralelo** (CLI 2.30.0): con `commit: true` la regla dice *do not commit — the main agent commits when
  all the tasks are done. Leave your changes uncommitted and list the files you changed in your report*
  (con `commit` desactivado, la de siempre). El encargo va siempre en inglés, así que esta regla no tiene
  espejo ES; la línea del principal (`parallelCommit`) sí, en el prompt. `claimAgentTasks` decide que es
  «en paralelo» (`parallel`, calculado **antes** de que el claim reescriba `batch`) por cualquiera de:
  - **`task start <id> --parallel`** (flag nuevo, un solo id; con varios → exit 1 sin tocar nada): lo
    lleva el comando de arranque del prompt en paralelo de la app y de `run --parallel` cuando el commit
    está activo. Es la única señal fiable en el camino del **prompt copiado**: ahí no hay run, ni
    variables de entorno, ni nada en el bloque que diga que la tarea va en una tanda paralela. Como
    `opts.parallel` llega a `claimAgentTasks`, además **borra siempre** el `batch` del bloque (útil: una
    tarea re-encolada con el `batch` de una tanda secuencial vieja ya no dirá `Next:`).
  - **Dentro de un `noteflow run`** sin el flag: `task start` de **un** id cuyo token de run (`NOTEFLOW_RUN_ID`)
    es válido, con **2+ ids** en `NOTEFLOW_RUN_TASKS`, el id entre ellos y **sin** ese id en el `batch` de
    su bloque → paralelo. Funciona porque el claim de `run --parallel` **borra** `batch` de todas sus
    tareas y el de un run secuencial lo **graba** siempre en todas (con 2+ ids). Cubre también la
    reimpresión de la primera (rama `ownRun`). No aplica al claim del propio envoltorio (`opts.run`: allí
    manda su `opts.parallel`).
  No se graba nada nuevo en `agent.md` (ni clave ni formato): todo sale del flag o de lo que el run ya
  dejaba. Tests: `tests/cli/agentTasks.test.ts` (briefing con `--parallel`, con y sin commit; varios ids →
  error) y `tests/cli/agentRun.test.ts` (run `--parallel` real en un repo git: los dos `start` de los
  subagentes —sin flag— dicen no commitear; un run en serie, que sí; paridad del prompt con la app con
  `commit`).
- **Hechos git** (`agentGitStart`/`agentGitEnd`, `git` por `execFileSync`, sin fallar si no hay git;
  desde v2.18.1 se calculan **antes** de tomar el lock de la nota — ver "Lock entre procesos"): rama y
  HEAD al empezar; al terminar, commits (`rev-list --count`) y ficheros (`diff --name-only`) entre el HEAD
  inicial y el actual, **solo si el repo del cwd contiene ese commit** (`cat-file -e`); si no, se omiten.
  Desde CLI v2.25.1, `gitFilesChanged` es la **unión** de esos ficheros commiteados y de los cambios **sin
  commitear** (`agentGitDirtySince`: `git status --porcelain=v1 -z --untracked-files=all`, modificados,
  staged y nuevos no ignorados) cuyo `mtime` es ≥ `startedAt` − 2 s. Antes solo contaba lo commiteado y
  una tarea que deja sus cambios sin commitear (el defecto, `agentTasks.commit` ausente) salía «0 commits
  · 0 ficheros». **Atribución en árbol compartido:** el árbol puede tener trabajo ajeno (otros agentes en
  paralelo, el usuario). Lo que ya estaba sucio al empezar y no se tocó después no cuenta; lo que otro
  escribió **mientras** la tarea corría sí (no hay forma de distinguirlo sin instrumentar al agente): es una
  cota superior. Los borrados sin commitear no cuentan (no tienen `mtime`). `gitCommits` sigue siendo solo
  `rev-list --count`.
  **Desde CLI v2.28.0** los ficheros commiteados salen de `diff --name-only -z --no-renames` (antes sin
  `-z`: una ruta no ASCII llegaba entrecomillada y no casaba con la de `status -z`; y un renombrado
  commiteado cuenta ahora como sus **dos** rutas, la borrada y la nueva, igual que en la lista) y
  `finish` guarda además **la lista**, `gitFiles` (`agentGitFileStats` → `serializeAgentGitFiles`;
  formato en `note-format.md`): para cada fichero de ese mismo conjunto, su estado y sus líneas
  **del commit inicial al árbol de trabajo** (`git diff --numstat -z` y `--name-status -z`, con
  `--no-renames --no-ext-diff --no-textconv`, del repo entero y filtrado al conjunto; un fichero sin
  seguimiento no sale en el diff: es `A` y sus líneas se cuentan leyéndolo —binario si lleva un NUL en
  los primeros 8000 bytes o pasa de 8 MB—; uno con seguimiento que volvió a como estaba, `M 0 0`; uno que
  ya no existe y git no ve —creado y borrado durante la tarea— se queda fuera de la lista, no del
  recuento). **El trabajo por fichero tiene tope** (revisión de 2026-12-02): las rutas se recorren en el
  orden de `gitFiles` y se para al llegar a 50 entradas; qué ficheros no tienen seguimiento lo dice el
  `??` del `status -z` que ya lee `agentGitDirtySince` (sin una llamada a git por fichero), así que como
  mucho se leen 50 ficheros y el resto son las dos llamadas a `git diff` del repo entero. Misma cota superior que el recuento: en un árbol compartido, las líneas de un fichero que
  otro tocó también entran. `task show` la enseña después del informe (`agentChangedFilesLines`:
  `Changes — 3 files  +62 -7` y una fila por fichero; `--json` añade `files`), no como clave suelta.
- **Reparación tolerante** (`resolveAgentTask`): marcador sin bloque → el bloque se crea en la siguiente
  escritura; bloque sin marcador (lo quitaron a mano) → se busca una única tarea sin marcar con el mismo
  texto (primero en su sección) y se vuelve a marcar; si no aparece, `report`/`ask`/`finish`/`fail`
  actualizan solo el bloque con un aviso y `start` falla. Id desconocido → `No task found … Did you mean`
  (`editDistance` ≤ 2; con `--json`, `{ error, code: "task_not_found", id, suggestions }`).
- **Id repetido — dos casos distintos, dos mensajes:**
  - **En dos líneas de la MISMA nota**: lo dejaba la fusión por líneas cuando los dos lados cambiaban la
    línea de la tarea (las dos versiones entre marcas `> ⚠️ Sync conflict`); desde la fusión por ítems ya no
    (el marcador es un atributo del ítem), pero puede llegar de un cliente anterior (el móvil, un CLI viejo) o
    de una edición a mano. Todos los comandos por id
    fallan sin escribir (`Task id X is on 2 lines of "<nota>"`, con las líneas y su número) y dicen la
    salida: dejar una sola de esas líneas (`path` + editar + `touch`) y repetir, o **`task dismiss <id>`,
    que en este caso sí funciona**: quita el marcador de todas esas líneas y borra el bloque. `--title` no
    se ofrece (no las distingue).
  - **En notas distintas** (una copia de conflicto de carpeta entera copia secciones y `agent.md`) → error
    que las lista; `--title <carpeta>` elige la nota.
- **Vida de un bloque ≠ lectura de tareas.** Los comandos actúan sobre líneas leídas de forma estricta
  (`agentTaskLines`: casilla, fuera de bloque de código — fences con las reglas de CommonMark: cierra solo
  una línea del mismo carácter, al menos igual de larga y sin nada detrás; un `` ```x``` `` en línea no abre
  nada). Pero **si un bloque es huérfano lo decide `agentIdsIn`, conservador a propósito**: el id vive
  mientras el texto `🤖<id>:` aparezca en cualquier punto de cualquier sección (línea sin casilla, cita,
  dentro de un fence, tras un fence sin cerrar). Antes las dos cosas usaban la lectura estricta y quitar la
  casilla a una tarea, citarla o dejar un fence abierto encima marcaba su informe como huérfano (borrado a
  los 7 días). Un marcador en una línea que no es tarea no sale en `task list` ni se puede `start`, pero
  `show` enseña su informe y nada se pierde. Los ids nuevos tampoco reutilizan uno mencionado así.
- **`finish` lee el informe ANTES de la transacción** (`resolveAgentReport` → `agentTransaction`):
  `--stdin` puede esperar minutos y la escritura debe partir de lo que hay en disco en ese momento. Es el
  único comando `task` con un `await` antes de escribir; **dentro de `agentTransaction` no puede haber
  ninguno** (se ejecuta con el lock de la nota tomado — ver "Lock entre procesos" más abajo).
- **`next` sin nada en cola sale con exit 0** (no es un error) y `--json` da `{ id: null }`.
- **`next --any` solo da id a tareas de las más externas** (CLI 2.24.2, `agentTaskUnderOpenTask`, la
  regla de `openAgentTasksOfDoc` de la app): una subtarea bajo una tarea abierta (sin marcar, con texto,
  con o sin marcador) es detalle de su encargo; bajo una marcada o vacía cuenta por sí misma. Antes daba
  id a la subtarea de una tarea en marcha y, tras el `finish` de la madre, la app la pintaba tachada «En cola».
- **`report`/`ask`/`finish`/`fail` sobre una tarea hecha o marcada** dicen «is already done/checked off —
  nothing to …» (antes «Start it first», que `start` rechaza).
- **`section rename` renombra la sección en los bloques de `agent.md`** de sus tareas en el acto
  (`renameAgentBlocksSection`, dentro de la misma transacción de la nota; sube con el `note.md` en la misma escritura). Antes
  conservaban el nombre viejo hasta la siguiente escritura de tareas.
- **Tarjeta de kanban marcada por el CLI → a la columna de hechas** (CLI 2.24.2, `kanbanCheckedCardMove` /
  `withCheckedCardsMoved` dentro de `applyAgentWrite`): un `finish` con *on-finish check* que marca una
  tarjeta de un tablero con columna `done` la mueve, con sus líneas de detalle, al final de esa columna —
  la regla de `toggleCard` (`src/lib/kanbanOps.ts`). Se aplica sobre las líneas ya validadas contra el
  disco (conserva CRLF) y en memoria para las notas no canónicas. Tablero mal formado, sin columna `done`
  o la tarjeta ya en ella → no se mueve. *Leave for review* no marca, no mueve.
- **`agent.md` y el sync del CLI.** Sube y baja como un fichero de sección porque todos los caminos
  enumeran `<dir>/*.md` (`cmdPush`, `cmdCloudPush`, `readLocalNoteFiles`, re-subida de carpetas
  conservadas, `cmdDelete`) y los planificadores trabajan por fichero, no por índice. Lo específico:
  - Ninguna escritura del CLI lo borra por no estar en el índice (las escrituras solo tocan los ficheros que
    cambian, `landNoteTexts`). El mantenimiento de sus huérfanos (`maintainedAgentText`) va dentro del mismo
    NoteWrite del comando que reescribe la nota: sube con él, o se borra en el remoto si se quedó sin bloques.
  - **El borrado remoto es siempre CONDICIONADO a la versión que esta máquina vio** — otra máquina puede
    haber subido un `agent.md` con más bloques, y un borrado a ciegas se llevaría sus informes:
    - **Cloud** (el borrado condicionado de cualquier fichero de nota): `PATCH files?path_key=eq.<k>&seq=eq.<seq de la base>` con
      `Prefer: return=representation` — el trigger da un `seq` nuevo a cada escritura, así que es un
      compare-and-swap. Fila cambiada → `deleted` (y se olvida la base: el nombre puede volver y un fichero
      nuevo subiría `stale` contra la base del borrado). Ninguna fila → `changed`: **no se envía tombstone**,
      aviso `agent.md not deleted on NoteFlow Cloud: a newer version is there — 'noteflow pull' brings it
      back`, y el siguiente pull de tres vías lo restaura (local borrado + remoto editado = gana el remoto).
      **Sin base** (el CLI nunca reconcilió ese fichero: normalmente una subida que no llegó) → no se envía
      nada. Mismo fallback 403 → DELETE físico, con la misma condición. Desde la etapa 1 y P2 vale igual
      para las secciones (`section delete`, el borrado que va antes del `note.md`): ya no hay tombstone sin
      condición.
    - **GitHub**: `removeRemoteFile` con bases; si cambió allí devuelve `conflict` y no borra (aviso
      `agent.md not deleted on GitHub: it changed there since your last pull — left as it is there`).
      Queda en GitHub y no aquí hasta el siguiente `noteflow pull`, que lo vuelve a bajar (desde CLI
      2.24.1 el pull decide fichero a fichero: cambió en GitHub desde su base); antes había que esperar a
      que el `note.md` remoto fuera más nuevo. Sus bloques, si sus tareas ya no existen, caducan como
      huérfanos en la máquina que lo tenga.
  - **La línea y el bloque, una sola operación** (pasada de producción P3, 2026-11-26, y sus dos revisiones):
    - **En un claim, el bloque sube antes que la línea** (`takeToRemote`: `claimFirst`, `isClaimWrite`), y
      la línea **nunca** sube sin él: si `agent.md` falla o se mueve, la línea se queda pendiente. Así una
      línea `running` allí siempre tiene el bloque que dice **quién** la tiene (su identidad, abajo). Los
      demás comandos siguen subiendo la línea primero (el estado es de la línea, y una tarea que otro movió
      de sección allí se trae aquí con ella). Límite que queda: un `ask`/`report` cuya línea sube y cuyo
      bloque espera, mientras otra máquina cierra la tarea sobre esa línea, sale con error sin poder
      deshacer la línea ya pisada (caso fijo `ask-half-up-then-finished-elsewhere`).
    - **La identidad de un claim es su bloque: su token y su máquina** (`claimIdOf`), nunca los bytes de la
      línea ni el `startedAt` solo (dos máquinas pueden dar el mismo, o una ir con el reloj adelantado).
      Cada claim graba en su bloque `claim: <aleatorio>.<comprobación>` (`agentClaimToken`; lo aleatorio,
      `claimStamp`, decidido **una vez por comando**: rehacer el claim sobre la versión del remoto no cambia
      ni el token ni el `startedAt`). La comprobación ata el token a su `startedAt` y su `machine`: un cliente
      que no conoce la clave y vuelve a reclamar la tarea los reescribe y deja el token, que ya no casa, y el
      bloque se identifica entonces como uno de cliente anterior, por `startedAt` + `machine`, igual que un
      bloque sin token (`agentClaimId`, `electron/sectionMerge.ts`, generado en el CLI; formato en
      `note-format.md`). `ownLineAt`, `ownClaimThere` y `unclaimRunBatch` exigen esa identidad. (Una primera versión, `upOnce`, aceptaba la
      línea por sus bytes: otra máquina que la hubiera empezado igual pasaba por ella; la segunda, el
      `startedAt` solo: con un reloj 10 min adelantado, dos agentes en una tarea.)
    - **Un claim se juzga sobre el remoto tal como está** (`claimRefusedThere`, en `planNoteWrite`), no solo
      sobre su base: otro comando de este equipo (un `report`) puede haber movido la base de la nota a la
      versión con el claim de otra máquina, y entonces la regla de tres vías tomaba ese claim por un no-cambio
      y lo pisaba. Si allí hay un claim vivo de otro (línea `running`/`waiting` con un bloque que no es el que
      el comando leyó) — o el bloque de un claim **en camino** (`claimInFlight`: su bloque subió, su línea aún
      no; `lastSignal` de hace menos de `CLAIM_IN_FLIGHT_MS`, 2 min) — se rechaza («already running on …»).
      El claim que el comando leyó (un `--force`, uno sin señal) no cuenta: tomarlo era su intención.
      También se rechaza si allí la línea está viva y no lo estaba cuando el comando la leyó, sin el bloque de
      este claim: otro la empezó entretanto — quizá un CLI anterior, que sube la línea antes que el bloque.
      La misma comprobación de «en camino» la hace `claimAgentTasks` sobre el disco. «En camino» es un
      bloque `running`/`waiting` sin `finishedAt` posterior a su `startedAt`, con señal de hace menos de
      2 min. (No `queued`: también lo es una tarea que el usuario devolvió a la cola, y otra máquina puede
      empezarla ya. Por eso en Cloud, cuyo pull da al bloque el estado de su línea, un claim en camino no se
      retiene tras un pull: su línea se juzga al llegar y su máquina ve entonces de quién es la tarea.) Una
      señal más de `CLAIM_CLOCK_SLACK_MS` (5 min) por delante del reloj local no cuenta (un reloj una hora
      adelantado retendría la tarea una hora; si ese claim sigue en marcha, su línea se juzga allí cuando
      llegue).
    - **Una línea viva sin claim en su bloque** (sin `startedAt`: un CLI anterior subió su línea y su bloque
      se cortó, con su agente trabajando) **no se da por abandonada** mientras su sección se editó hace menos
      de `staleMinutes`: esa fecha hace de señal (`claimAgentTasks`). Antes no tenía señal y cualquiera la
      podía empezar al momento: dos agentes.
    - **Dos claims del mismo id fusionados: gana uno entero** (`mergeAgentDoc`, `CLAIM_KEYS`): si los dos lados
      cambiaron el claim desde la base, las claves del claim (`startedAt`, `machine`, `cwd`, `claim`, `agent`,
      `model`, `effort`, `run`, `desktopSession`, `gitBranch`, `gitStartHead`) salen todas del mismo lado — el
      `startedAt` mayor y, a igualdad, el token mayor —, igual en todos los dispositivos. Antes se fusionaban
      clave a clave (el `startedAt` de uno con la `machine` del otro). El perdedor se entera al confirmar.
    - **Un claim se confirma leyendo el remoto, no contando lo que subió** (`claimStateThere`, al acabar la
      subida; `syncAgentClaim` decide). Está confirmado si allí su línea está `running` **en la sección que
      sea** (otra máquina pudo moverla; o `waiting`: su propio agente ya preguntó, sobre este mismo claim) y su
      bloque lleva su identidad. Si no, el `start` (o `run`) sale con
      error y no pone a trabajar a nadie:
      - `taken` — allí hay el claim vivo de otro: es suyo, no se toca nada («… was started on X at the same
        time … it is theirs»).
      - `absent` — allí no está (o nada suyo llegó a subir: ni una petición propia, `w.claim.tried`, ni un
        fichero que otro comando de este equipo subiera por él): se deshace aquí, **como un claim rechazado**
        (lo que hizo aquí, fusionado con lo que hay allí: si la tarea se movió de sección allí, aquí queda
        donde allí) y, si su bloque llegó, `unclaimRunBatch` lo devuelve también allí. Si allí la tarea ya no
        está (borrada o cerrada entretanto) lo dice así («is no longer on …»).
      - `unknown` — no se pudo leer el remoto (sin red, respuestas perdidas): no se puede saber si llegó.
        Se deshace aquí **ya**, sin dejar nada de él por subir (`takeBackUnknownClaim`): cada fichero suyo
        cuya base no es la versión que envió vuelve a como estaba (lo que otros cambiaron entretanto se
        queda) y deja de estar pendiente; uno cuya base **es** su versión llegó, respuesta incluida, y se
        queda, con la identidad del claim dentro. Un `agent.md` que creó el claim se queda sin los bloques del
        claim (vacío si no tenía otros): borrado aquí, el pull de GitHub no lo volvería a traer (un fichero sin
        base que falta aquí se toma por no sincronizado nunca) y lo que llegó no se retiraría. (Pendiente, subiría más tarde como un cambio cualquiera:
        se fusionaría con el claim que otra máquina hiciera entretanto — con su agente trabajando — o subiría
        a medias, la línea cuya respuesta se perdió sin moverse y el bloque sí: una tarea `running` sin el
        claim de nadie.) Se apunta en `<carpeta>.<token>.claim` junto a los locks (`keepUnconfirmedClaim`), y
        el siguiente `pull` (o `push`, que entonces también hace un pull) de este equipo, con la nota sin
        pendientes, trae lo que llegó y lo **termina** (`retireUnconfirmedClaims`): una escritura de la tarea
        juzgada sobre el remoto que solo devuelve una tarea con **este** claim (su token) — nunca una `running`
        sin bloque, que puede ser el claim de un CLI anterior (línea primero) con su agente trabajando. Peor
        caso, si este equipo no vuelve a sincronizar: la tarea queda `running` con su bloque y sin agente, y
        otra máquina la puede empezar en cuanto pasa `staleMinutes` sin señal (o con `--force`).
      - Escrituras que **deshacen** un claim (`unclaimRunBatch`, `takesBack`): si sobre el remoto no hay
        nada que deshacer, queda lo de allí — nunca su propio «deshacer», que volvería a poner el claim aquí.
      Sin sync configurado (o nota local), el claim es local y vale. **Cambio de comportamiento** (revisión de
      P3, aprobado por el usuario): con sync configurado, `task start`/`run` sin red ya no arranca; antes
      reclamaba en local y ponía al agente a trabajar («Sync failed — run 'noteflow push'»). Lo demás
      (report, ask, finish…) sigue funcionando sin red y queda pendiente.
    - **Un `agent.md` sin base en Cloud solo sube donde no hay ninguno** (`cloudPushFile` del CLI y
      `uploadFileRow` de la app: `baseSeq` 0 en vez de `null`). Con `null` el servidor aplica la regla de
      fechas de la 0011 y un `agent.md` de aquí más reciente pisaba entero el de allí — con el claim de otra
      máquina dentro —; así queda `stale` y el pull lo fusiona bloque a bloque. Si lo que hay es una
      **lápida** (la última tarea de la nota se descartó), sube encima de ella, sobre su `seq`
      (`settleAgentOverTombstone` en la app; lo mismo en `cloudPushFile`), y el plan de tres vías
      (`keep-local` sobre una lápida) le da esa `seq` como base aunque no tuviera ninguna: si no, la subida
      con 0 se rechazaba en cada pull, porque un pull sin nada nuevo de esa nota nunca le daba base.
    - Al subir una escritura (`planNoteWrite`), un bloque toma el estado de la línea de su tarea cuando
      **solo el remoto** cambió esa línea desde la base (otra máquina la empezó o la cerró): un bloque de
      aquí hecho desde una línea vieja no vota. Si la cambió este lado (el comando, o la app sin subir),
      se queda el del bloque — la regla de tres vías de la línea (66041). En las fusiones de carpeta
      (`planThreeWayDir`) todo bloque acaba con el estado de su línea (`.agents/context/agent-tasks/sync.md` § "`agent.md` en el sync").
    - **Lo que ya subió entero no se deshace ni da error** (`doneWhole`), salvo un claim. Un comando de
      tarea cuyo `note.md` choca y que vuelve a juzgarse sobre lo que hay (los ficheros ya subidos y
      cambiados después se rehacen) puede quedar rechazado allí (la tarea ya se cerró, se descartó…). Si cada
      fichero suyo está arriba —subido por él, o por otro comando de **este** equipo que lo leyó (la base del
      disco es la versión de allí y el disco la tiene, escrita después que la suya: bajo el lock de la nota,
      así que ese otro leyó su cambio)—, el comando **se hizo**: lo que vino después es de otro, sobre su
      versión. Solo sube su `note.md`. Un **claim** no: tiene que seguir siendo suyo al acabar, o su agente
      trabajaría en una tarea que ya es de otro (el usuario la devolvió a la cola y otra máquina la empezó).
  - **`noteflow push` deja lo que otro comando está enviando** (`sayInFlightElsewhere`, GitHub y Cloud):
    los ficheros que un comando vivo de este equipo tiene en camino (sus `.sending`, `filesBeingSent`)
    no los sube el push — lo dice («left to another noteflow command…») y siguen pendientes. Antes los
    subía: el cambio del otro llegaba antes de que él lo juzgara y, si luego lo rechazaba (tarea cerrada
    entretanto), salía con error con su efecto ya arriba. Misma regla que `withPendingFiles`.
  - **Copia de conflicto con GitHub en el CLI:** solo la crea `noteflow push` (`githubResolveConflictDir`; las escrituras de los
    comandos rehacen su cambio sobre GitHub, no copian) cuando una carpeta no se puede fusionar, y la sube al momento (secciones primero, `note.md` al
    final). El `noteflow pull` de GitHub nunca crea copia: lo que no puede fusionar lo decide por el
    `updated:` del `note.md` (P3 hizo que el pull la subiera; desde `b8d681c` el pull ya no la crea).
  - **Nota borrada aquí mientras subía una edición** (`restoreDeletedNote`): si el disco ya no tiene la
    nota, no hay nada que reponer — se limpian sus pendientes y lo dice («deleted meanwhile, here and
    on …: nothing left to upload»); antes decía «uploaded again, whole» y «Synced» sin subir nada.
  - **Pull de GitHub** (`cmdPull`) y la vía histórica de `githubResolveConflictDir` (el remoto gana la
    carpeta): no borran un `agent.md` local que GitHub no tiene **salvo** que se hubiera borrado allí
    (`agentFileDeletedOnGithub`: tenía base y el local no ha cambiado desde ella).
  - **Fusión de GitHub** (`githubMergeConflictDir`): un `agent.md` borrado en GitHub y cambiado aquí se
    queda y vuelve a subir (la edición gana al borrado, como con una sección).
  - **Pull de Cloud** (`cloudReconcileDirThreeWay`): `agent.md` nunca va a una copia de conflicto "solo de
    estas secciones" (se filtra de `copySections`: sería una nota-copia sin secciones). Se fusiona por bloques
    (`mergeAgentDoc`), que no falla con un texto cualquiera; si aun así la fusión lanzara una excepción, la
    versión local de `agent.md` se pisa con la del servidor, sin copia (se pierde el informe local no subido).
  - **La fusión de `agent.md` es por bloques, sin marcas** (`mergeAgentDoc`, `electron/sectionMerge.ts`, igual
    en el CLI): bloque a bloque por id, clave a clave (de dos cambios de una clave, la fecha más tardía, el
    estado más avanzado o lo que dice el lado de `lastSignal` más reciente), y el informe por líneas con
    todas las de los dos. **Nunca escribe marcas `> ⚠`** dentro de `agent.md`.
  - **Marcas `> ⚠` en un `agent.md`** solo las hay de antes (una fusión por líneas de un cliente anterior, o
    del móvil viejo). No se anuncian (el aviso `Merged with conflicts` se suprime cuando el único fichero con
    marcas es `agent.md`: `userFacingSectionFiles`). El lector las resuelve solo (`parseAgentDoc`: las líneas
    que no son `clave: valor` se saltan, de una clave repetida gana la **última**, de un id repetido el
    **primer** bloque). La siguiente escritura del CLI (`maintainedAgentText` al reescribir la nota, cualquier comando `task`) deja el
    fichero canónico. El paso 3b de las fusiones **no** reescribe un fichero así (perdería el otro gemelo).
  - **Límites conocidos:** (1) el pull de GitHub decide fichero a fichero con bases (desde CLI 2.24.1); sin
    bases (primera conexión al repo) sigue la regla histórica de la carpeta: si el `note.md` remoto es más
    nuevo, su `agent.md` pisa el local entero. (2) Si el **texto** de la línea de la tarea choca en una fusión
    (los dos lados lo editaron distinto), las dos versiones van entre marcas y el id 🤖 solo en la primera:
    ya no queda en dos líneas (eso solo llega de un cliente anterior, ver "Id repetido"). (3) Una copia de conflicto de carpeta entera duplica
    los ids (ídem). (4) El escritorio conoce y protege el fichero desde la fase 2a (`note-format.md` § "En la
    app de escritorio", `.agents/context/agent-tasks/sync.md` § "`agent.md` en el sync"); el **móvil** todavía no.
- **Web y README: documentados (2026-11-20, al cerrar la feature completa).** Se esperó a propósito a
  tener las fases 3 y 4 (copiar el encargo y ejecutar el agente desde la app): antes el flujo de cara al
  usuario estaba a medias y anunciarlo habría obligado a reescribirlo. Dónde está:
  - **`/cli`** (EN/ES): grupo "Agent tasks" de `docs/src/data/cli.ts` (`task queue|next|start|report|ask|
    finish|fail|list|show|dismiss` y `run`, con sus flags), filas de `globalFlags`, sección de prosa
    `#agent-tasks` (`docs/src/i18n/docs/cli.{en,es}.ts` → `agentTasks`) y un bullet de `#format` sobre
    `agent.md`; versión 2.18.1 en la meta description.
  - **`/features#agent-tasks`** (EN/ES): la feature desde el usuario, con sus límites
    (`docs/src/i18n/docs/features.{en,es}.ts` → `agentTasks`, mock en `FeaturesPage.astro`).
  - **`README.md`**: entrada "Agent tasks" en Features y los comandos en el bloque de uso del CLI.
  - El inventario contenido↔fuente de verdad está en `web.md` (§ `/cli` y fila `#agent-tasks` de
    `/features`): **si cambian `noteflow help task`/`help run`, las etiquetas de la app o la lista de
    agentes de "Run with", hay que actualizar esas páginas.** La landing no se tocó (no lista features;
    no hay clip de esta función).
  La skill del CLI la describe para el agente que ejecuta la tarea, y la skill `noteflow-features`
  describe la interfaz de la app.
- Tests: `tests/cli/agentTasks.test.ts` (helpers puros; comandos reales aislados —también `APPDATA`/
  `XDG_CONFIG_HOME`—, incluidos marcador en línea que no es tarea, id repetido en una nota y `finish --stdin`
  con escrituras concurrentes; y `agent.md` contra un GitHub en memoria: subida, bajada, pull que no lo
  borra, borrado remoto y su `conflict`, fusión con base, sin base y con marcas) y
  `tests/cli/agentTasksCloud.test.ts` (Cloud en memoria, copia reducida del servidor de
  `cloudThreeWayPull.test.ts` con el PATCH condicionado: subida, tombstone y sus casos "versión más nueva" y
  "sin base", pull de tres vías con tombstone, fusión de bloques añadidos en paralelo, y el planificador
  puro). **Sin test:** el fallback 403 → DELETE del borrado condicionado y el caso "la fusión por líneas de
  `agent.md` falla".
