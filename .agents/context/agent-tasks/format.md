# Tareas con agentes: formato (marcador 🤖 y `agent.md`)

## Tareas para agentes: marcador 🤖 y fichero reservado `agent.md`

Una tarea de checklist (`- [ ] …`) se puede encargar a un agente de IA externo (Claude Code, Codex… en
cualquier máquina con el CLI y sync). **Fase 1 (CLI v2.17.0, 2026-11-20):** el CLI (`noteflow task …`,
sección "Agent tasks" de `cli/noteflow.js`; comandos y decisiones en `.agents/context/cli/core.md` § CLI "Tareas para
agentes"). **Fase 4a (CLI v2.18.0, 2026-11-20):** `noteflow run`, el envoltorio que lanza un agente sobre
una tanda (`.agents/context/cli/core.md` § CLI "`noteflow run`"). **Fase 4b (escritorio + CLI v2.18.1, 2026-11-20):** el botón **Run** de la app, que lanza ese envoltorio en una terminal o abre una app de escritorio (`.agents/context/agent-tasks/run.md` § "Tareas con agentes: ejecutar"), y la app toma el lock del CLI. **Sync (CLI v2.18.2, 2026-11-21; rehecho en CLI 2.27.0):** dos versiones de la **misma** línea de tarea ya no quedan entre marcas ⚠️ al fusionar. Primero con reglas aparte para la línea (`pickAgentTaskLine`, `settleAgentTaskEdit`, retiradas); desde la fusión por ítems el marcador es un atributo del ítem: de dos estados, el más avanzado; marcador frente a ninguno, el marcador salvo que la base diga que un lado lo quitó; texto en un lado y estado en el otro, los dos. Los comandos `task` rehacen su operación sobre el remoto si se movió (ciclo NoteWrite) — `.agents/context/agent-tasks/sync.md` § "La línea de una tarea de agente en la fusión". **Fase 2a (escritorio, 2026-11-20): la base** — la app conserva el marcador, no trata
`agent.md` como sección, lo protege en su sync y expone los IPC. **Fase 2b (escritorio, 2026-11-20): la
interfaz** — chip de estado junto a cada tarea, menú del informe, interruptor en Ajustes → Agent tasks y
mantenimiento automático (`.agents/context/agent-tasks/ui.md` § "Tareas con agentes: interfaz"; formato y reglas, en "En la app
de escritorio" abajo). **Fase 3:** copiar el encargo (`.agents/context/agent-tasks/send.md` § "Tareas con agentes: enviar"). El
móvil aún no lo conoce. Dos piezas, las dos sincronizadas:

- **Marcador en la línea de la tarea** — el estado viaja en la propia línea (cuerpo de sección: no toca el
  frontmatter ni los tres espejos):
  `- [ ] Arreglar X 📅2026-12-01 ⏰09:30 🔺high 🤖k3f9a:running`
  - Forma: ` 🤖<id>:<estado>`, palabra propia, **al final de la primera línea física** de la tarea, después
    de `📅 ⏰ 🔺` (en ese orden). `<id>` = 5 caracteres `[a-z0-9]`, **único entre todas las notas** del dir
    (se comprueba al generarlo contra las líneas y los bloques de todas las notas legibles; las cifradas
    no cuentan).
  - Estados que se escriben: `queued`, `running`, `waiting`, `review`, `done`, `failed`, `interrupted`.
    **`no-signal` no se escribe nunca**: es derivado (`running`/`waiting` cuyo `lastSignal` supera
    `agentTasks.staleMinutes`, por defecto 90). **`interrupted` lo escribe un único sitio:** el cierre de
    `noteflow run` (CLI v2.18.0), para una tarea de su tanda que sigue `running`/`waiting` cuando el agente
    que lanzó ha salido (sin terminal, o si el usuario lo elige al preguntarle) — `.agents/context/cli/core.md` § CLI
    "`noteflow run`". Ningún comando `task` lo escribe y la app tampoco; `task start` lo acepta como punto
    de partida. **La app escribe solo dos:** `queued` (apuntar una tarea,
    o devolverla a la cola) y `done` ("Marcar como hecha", o marcar la casilla de una tarea en `review`).
  - **Una sola regex** lo lee: `AGENT_MARKER_RE` (exportada). Se **escribe** al final, pero se **lee** en
    cualquier punto de la línea (otro editor puede añadir sus anotaciones detrás); al reescribirlo vuelve al
    final. Un estado que esta versión no conoce es texto opaco: se lista tal cual y ningún comando lo pisa
    (salvo `task dismiss`, que quita el marcador entero).
  - El texto de la tarea que se enseña (encargo, listados, `title` del bloque) va sin el marcador ni
    `📅 ⏰ 🔺` (`agentTaskText`). Las líneas dentro de un bloque de código, las citadas o
    sin casilla no son tareas sobre las que actúen los comandos (pero su marcador sigue manteniendo vivo el
    bloque: ver "Huérfanos").
  - **Tareas con saltos de línea** (CLI v2.23.3 + los dos espejos de la app): el editor escribe un salto
    dentro de una tarea (hardBreak) como el resto del texto en la línea siguiente, **sin sangría** — una
    continuación «lazy» de Markdown — y al leer mete en el ítem cualquier línea así de su bloque de lista.
    `agentTaskLines` hace lo mismo: las líneas justo debajo de la primera **con cualquier sangría** (CLI
    2.24.2; antes solo las sangradas como mucho igual que ella — dentro de un tablero kanban sigue siendo
    así, abajo) que pueden continuarla (`agentTaskContinues`: no en blanco, no un ítem de lista de ningún tipo
    ni profundidad —ni un marcador vacío—, no una valla de código, no una línea que empieza por `<!--`
    —como los marcadores de kanban/dibujo—) son texto de la tarea: `more` (su texto, como `text`, una entrada
    por línea) y `text` = la tarea **entera en una línea** (primera + continuaciones, unidas con espacio).
    De `text` salen el `title:` del bloque (una línea: la cabecera es una clave por línea), los listados,
    `queue --match` y la re-asociación de un bloque cuyo marcador se perdió (que acepta también un `title`
    de solo la primera línea, el que escribían las versiones anteriores). El encargo de `task start` usa
    `more` para enseñar cada línea en la suya (`.agents/context/cli/core.md` § CLI). El marcador sigue **solo en la
    primera línea** (`withAgentMarker`, `setAgentMarkerInContent` trabajan sobre ella
    y no cambian); un 🤖 en una continuación no lo leen los comandos (sí `agentIdsIn`).
  - Convención: **lo indentado bajo la tarea le pertenece** (`agentTaskChildren`; el encargo lo imprime
    verbatim): sus subítems y lo que cuelga de ellos. Las continuaciones de la propia tarea no se repiten
    como hijas; una continuación de una **subtarea** (salto de línea dentro de ella) sí cuenta como hija
    del padre — antes cortaba la lista de hijas.
  - **Una línea más sangrada que no es ítem es texto de la tarea, no hija** (CLI 2.24.2 + los dos espejos,
    QA yilsf 2026-11-22). `    detalle` bajo `  - [ ] subtarea` (o `  detalle` bajo `- [ ] tarea`) es lo
    que enseña el editor: `parseMdListItems` (`src/lib/markdownHtml.ts`) añade toda línea que no es ítem al
    último ítem abierto, y al guardar la reescribe en columna 0 — coincide con CommonMark (continuación de
    párrafo) y no cambia al editar. Antes estos lectores la tomaban por hija hasta que la app la
    reescribía, y entonces por texto (cambiaba el `title` del bloque). **Excepción: dentro de un tablero
    kanban** (`agentInKanbanBoard`: el marcador de tablero más cercano por encima, en columna 0, es el de
    apertura) solo continúan las líneas sangradas como mucho igual que la tarjeta: una más sangrada es su
    `extra` (`src/lib/kanban.ts`), una hija. Los tres lectores (`cli/noteflow.js` `agentTaskMoreCount`,
    `src/lib/agentTasks.ts`, `electron/agentTasks.ts`) cambian **a la vez** (paridad en
    `tests/electron/agentTasks.test.ts`).
- **`agent.md`** en la carpeta de la nota — nombre **reservado**, **no es una sección**: no figura en el
  índice `sections:` de `note.md` y ningún lector lo trata como tal. Un bloque por tarea:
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
  - Cabecera = líneas `clave: valor`, **una por línea** (la fusión de `agent.md` del sync, `mergeAgentDoc`, trabaja por
    clave), siempre en el mismo orden (`AGENT_META_KEYS`): `title`, `section`, `state`, `createdAt`,
    `startedAt`, `finishedAt`, `lastSignal`, `machine` (hostname), `agent` (`--agent` de `task start`, o el
    nombre del agente que lanzó `noteflow run`), `cwd`, `onFinish`
    (`check`|`review`), `batch` (ids de la tanda, separados por coma: lo graba `task start <ids>` con
    varios ids y de él sale el `Next:` de `finish`/`fail`; **`noteflow run --parallel` no lo graba y borra el
    que hubiera** en las tareas del run, para que el `finish` de un subagente nunca mande a otro a por la
    tarea de un tercero), `progress` (una línea, se
    sobrescribe; su porcentaje, `percent`, y el histórico de todas, `progressLog`, van aparte: abajo), `question`, `failReason`, `gitBranch`, `gitStartHead`, `gitEndHead`, `gitCommits`,
    `gitFilesChanged`, `orphanedAt`. Timestamps ISO. Las claves vacías no se escriben; las desconocidas se
    conservan (detrás de las conocidas). Fuera de esa lista (detrás, en el mismo sitio en todas las
    versiones) van `run`, `model`, `effort` y `claim` (abajo), además de `percent`, `progressLog`, `askedAt`, `usage`, `gitFiles`,
    `desktopSession` y las de una petición a otro equipo (`runOn`, `runVia`, `runAt`, `runSig`,
    `runRejected`, `runRejectedAt`, `runRejectedBy`).
  - **`claim`** (CLI 2.27.0, pasada de producción P3): el token del claim que tiene la tarea —
    `<8 hex aleatorios>.<8 hex de comprobación>`, la comprobación un FNV-1a de `aleatorio|startedAt|machine`
    (`agentClaimToken`, `electron/sectionMerge.ts`, generado en el CLI). Lo graba cada `task start`/`run`
    que reclama (un token nuevo por comando, el mismo si el comando se rehace sobre el remoto). Es la
    **identidad del claim** junto con `machine` (`agentClaimId`; en el CLI, `claimIdOf`): con ella el CLI
    confirma su claim leyendo el remoto, reconoce su línea y su bloque, y la fusión de `agent.md` decide
    qué claim queda entero cuando dos chocan (`.agents/context/cli/core.md` § CLI, `.agents/context/agent-tasks/sync.md` § `agent.md`). Un cliente que
    no conoce la clave (un CLI anterior, el móvil) la **conserva** al reescribir el bloque, también si
    reclama la tarea otra vez: entonces cambia `startedAt`/`machine` y la comprobación deja de casar, y el
    bloque se identifica como el de un cliente antiguo, por `startedAt` + `machine` (igual que un bloque sin
    token). Un token sin comprobación (`f643696`, sin publicar: 12 hex) se toma tal cual. **Fuera de
    `AGENT_META_KEYS`**, como `run`. Los clientes que escriban `agent.md` (el móvil, cuando lo haga) tienen
    que portar la regla de `mergeAgentDoc` «de dos claims, uno entero».
  - **`run`** (CLI v2.18.0): el token aleatorio (16 hex) del `noteflow run` que empezó la tarea; solo está
    mientras la tarea sigue `running`/`waiting` dentro de ese run (lo borran `finish`, `fail`, el cierre del
    run y cualquier `start` ajeno). Sirve para que el `task start` que el agente repita dentro de su run
    reimprima el encargo sin tocar el bloque (`.agents/context/cli/core.md` § CLI "`task start` dentro de un run").
    **A propósito NO está en `AGENT_META_KEYS`**: así el CLI y la app la escriben en el mismo sitio (detrás
    de las conocidas, como toda clave que la app no conoce) y una fusión por líneas (clientes viejos) no ve movimiento; el
    lector y el escritor de la app la conservan tal cual (hay test en `tests/cli/agentRun.test.ts`). Si
    algún día se añade a la lista, hay que añadirla **a la vez** en `electron/agentTasks.ts` y
    `src/lib/agentTasks.ts`.
  - **`model`** (CLI v2.20.0, opcional): el modelo con el que `noteflow run --model` lanzó al agente
    (`opus`, `gpt-5-codex`…). Lo graba el claim del run en la primera tarea y el `task start` que se haga
    **dentro** de ese run en las demás (`NOTEFLOW_RUN_MODEL`); cualquier `start` fuera del run lo borra,
    con `agent`. Se conserva tras `finish`/`fail` (la app lo enseña en la cabecera del informe junto al
    agente, ya terminada la tarea: detrás de lo gastado). Sin `--model` no se escribe: los bloques quedan como antes. **Fuera de `AGENT_META_KEYS`**
    por la misma razón que `run` (versiones anteriores lo conservan detrás de las conocidas, en el mismo
    sitio).
  - **`effort`** (CLI v2.23.0, opcional): el esfuerzo con el que `noteflow run --effort` lanzó a Claude
    Code (`low` | `medium` | `high` | `xhigh` | `max`). Igual que `model`: lo graba el claim del run y el
    `task start` de dentro del run (`NOTEFLOW_RUN_EFFORT`), lo borra cualquier `start` fuera de él, se
    conserva tras cerrar y la app lo enseña con el modelo (`claude (Opus 5.5 · high effort)`; un valor
    que no es un nivel conocido no se enseña). Sin `--effort` no se escribe. Fuera de `AGENT_META_KEYS`.
  - **`percent`** (CLI v2.22.0, opcional): la estimación del agente de cuánto lleva de la tarea entera,
    entero `0`–`100` (se escribe sin `%`). La escribe **solo `task report --percent <n>`** (acepta `40` o
    `40%`; otro valor → exit 1 sin escribir nada); un `report` sin `--percent` la deja como estaba y uno
    con `--percent` y sin texto deja `progress` como estaba. La borra cualquier `task start` que reclame
    (con `progress`; no la reimpresión del `start` dentro de un run); `ask` la conserva y `finish`/`fail`
    también, igual que `progress`. Lectura tolerante e idéntica en los dos lados (`parseAgentPercent`
    del CLI = `agentPercent` de `src/lib/agentTaskUi.ts`, hay test que los compara): entero de 1–3
    cifras con `%` y espacios opcionales, ≤ 100; decimales, signo o basura = sin valor. La app la
    enseña **solo en vivo** (`running`/`waiting` con señal) como barra en la cabecera del informe
    (`.agents/context/agent-tasks/ui.md` § "Tareas con agentes: interfaz"). **Fuera de `AGENT_META_KEYS`**, como `run`/`model`:
    la app (que no la escribe) y versiones anteriores la conservan detrás de las conocidas, en el mismo
    sitio.
  - **`usage`** (CLI v2.26.0, opcional): los tokens que la tarea lleva gastados y su coste estimado a precio
    oficial de API. **Una sola línea** (una clave: la fusión de bloques la toma entera), un grupo por modelo separado
    por `; `:
    `usage: claude-opus-5-5 in=1234 out=567 cacheRead=890 cacheWrite=12 usd=1.2345; claude-haiku-5-5 in=…`.
    `in` = entrada **no** cacheada; enteros; `usd` con hasta 4 decimales y sin exponente, **ausente** si el
    modelo no tiene precio conocido; orden por tokens totales descendente y luego por nombre. Modelo:
    `[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}` (se quitan `[1m]` y todo hasta el último `/`, y no se escriben
    `<synthetic>` ni lo que siga pareciendo un ARN o lleve 12 cifras seguidas: ningún id de cuenta llega a
    `agent.md`). La
    escriben `task report`/`ask`/`finish`/`fail` ellos solos (cómo se mide: `.agents/context/cli/core.md` § CLI "Uso y
    coste"); dentro de un intento **nunca baja** (una medida menor no pisa la grabada) y la borra el `task
    start` que reclama (no la reimpresión dentro de un run). Lectura tolerante e idéntica en los dos lados
    (`parseAgentUsage` del CLI = `agentUsage` de `src/lib/agentTaskUi.ts`, hay test que los compara): un
    grupo o un valor que no se lee se salta. La app la enseña en el informe. **Fuera de
    `AGENT_META_KEYS`**, como `percent`.
  - **`progressLog`** (CLI v2.32.0, opcional; tarea ho4ff, 2026-12-09): el **histórico** de lo que el
    agente fue informando en este intento — `progress` solo guarda el último texto, y sin hora. **Una
    sola línea** (una clave: la fusión de bloques la toma entera, del lado con la señal más reciente, como
    `progress`), una entrada por `task report`, de la más vieja a la más nueva, separadas por `; `:
    `progressLog: 2026-12-09T10:05:00.000Z 10 Leyendo el código; 2026-12-09T10:40:00.000Z - Escribiendo los tests; 2026-12-09T10:50:00.000Z 80`.
    Cada entrada: la hora ISO (la misma que el `lastSignal` que escribe ese `report`), luego su
    `--percent` (`0`–`100`) o `-` (sin `--percent`), y el texto (falta en un report con `--percent`
    solo); en el texto, `%` → `%25` y `;` → `%3B` (al leer solo se decodifican esos dos), así el
    separador nunca aparece dentro. El texto va en una línea (`agentOneLine`: los saltos, también U+2028 /
    U+2029, que el `.` de `AGENT_META_RE` no lee y harían que la clave entera se ignorase, pasan a un
    espacio) y **cortado a 280 caracteres** con `…` (`agentProgressLogText`; la app recorta igual,
    `agentProgressLogText` de `agentTaskUi.ts`, con test que los compara). **40 entradas como mucho** (las
    últimas), para que `agent.md` no crezca sin límite en cada sync.
    La escribe **solo `report`** (`appendAgentProgressLog`). **`ask` no** (a propósito): `finish`/`fail`
    borran su `question`, pero una entrada suya se quedaría, y un `finish` de este equipo que se rehace
    sobre un remoto sin el bloque del `ask` (aún sin subir) escribiría aquí un bloque distinto del que sube:
    el `ask` retenido en ese momento se rechaza con su línea ya arriba (`inv10/failed-but-applied`, caso
    `ask-up-whole-then-finished-here` de `tests/sync/fullCases.test.ts`). La hora de la pregunta va en
    `askedAt` (abajo). La borra el `task start` que reclama
    (con `progress`; no la reimpresión del `start` dentro de un run); `finish`/`fail` la conservan. Al
    añadir una entrada se quitan las anteriores al `startedAt` del bloque: un CLI anterior a 2.32 no conoce
    la clave y su claim no la borra. Lectura tolerante e idéntica en los dos lados
    (`parseAgentProgressLog` del CLI = `agentProgressLog` de `src/lib/agentTaskUi.ts`, hay test que los
    compara): una entrada que no se lee se salta. La app la enseña en la línea de tiempo del informe y de la
    ficha de la vista de agentes (`.agents/context/agent-tasks/ui.md` § "Tareas con agentes: interfaz") y `task show` la lista
    (`Progress`; en `--json`, `progressLog` ya leído). **Fuera de `AGENT_META_KEYS`**, como `percent`: la
    app (que no la escribe) y versiones anteriores la conservan detrás de las conocidas.
  - **`askedAt`** (CLI v2.32.0, opcional; tarea ho4ff): la hora ISO del `task ask` que puso la pregunta
    (`question`). No sirve `lastSignal`: el latido de `noteflow run` (`startRunHeartbeat` → `withSignal`)
    lo mueve en los bloques `running` **y `waiting`**. La borran, con `question`, `report`, `finish`,
    `fail`, el cierre `interrupted` de un run y el `task start` que reclama: como `question`, nunca
    sobrevive al cierre de la tarea, así que no reabre la carrera de `ask-up-whole-then-finished-here`
    (comprobado con `tests/sync/fullCases.test.ts` completo). La app la usa como hora de la pregunta en
    `waiting` si no es anterior al `startedAt` (un CLI anterior no la borra al reclamar); sin ella, la
    pregunta sale sin hora. **Fuera de `AGENT_META_KEYS`**, como `percent`.
  - **`gitFiles`** (CLI v2.28.0, opcional): los ficheros que cambió la tarea, con sus líneas. La escribe
    **solo `task finish`** ejecutado en el mismo repo git que el `start` (junto a `gitFilesChanged`, del
    mismo conjunto de ficheros; cómo se calcula: `.agents/context/cli/core.md` § CLI "Hechos git"); la borran el `task
    start` que reclama y el propio `finish` antes de escribir la suya. **Una sola línea**, una entrada por
    fichero separadas por `; `:
    `gitFiles: M 24 7 src/components/view.ts; A 38 0 tests/view.test.ts; D 0 12 old.ts; A - - logo.png`.
    Estado `A` (nuevo) | `M` (modificado) | `D` (borrado); líneas añadidas y quitadas del commit inicial al
    árbol de trabajo, o `- -` en un binario; la ruta desde la raíz del repo, con `%`, `;`, los caracteres de
    control, U+2028/U+2029 y el espacio en blanco del principio o del final (todo lo que quitaría un `trim`:
    espacio, NBSP, U+3000, U+FEFF…) escritos como el `%XX` de sus bytes UTF-8 (al leer, cada tramo de `%XX`
    se decodifica como UTF-8 y, si no lo es, se deja tal cual). Ordenadas por ruta y **50 como mucho**
    (`gitFilesChanged` conserva el recuento entero). Lectura tolerante e idéntica en los dos lados
    (`parseAgentGitFiles` del CLI = `agentChangedFiles` de `src/lib/agentTaskUi.ts`, hay test que los
    compara): una entrada que no se lee se salta. La app la enseña después del informe (`patterns.md` §
    "Tareas con agentes: interfaz"), **solo si el bloque tiene `finishedAt`**. **Fuera de
    `AGENT_META_KEYS`**, como `usage`: versiones anteriores la conservan detrás de las conocidas.
    **Límite con un CLI anterior a 2.28:** no conoce la clave, así que ni su `start` ni su `finish` la
    borran. Mientras la tarea corre no se ve (ese `start` sí borra `finishedAt`), pero si la cierra un
    `finish` viejo, el bloque se queda con la `gitFiles` del intento anterior junto a un
    `gitFilesChanged` nuevo, y la app enseña esa lista obsoleta. Se arregla con el siguiente `finish` de
    un CLI 2.28+ o descartando el informe.
  - **`desktopSession`** (CLI v2.21.0, opcional): la sesión de **Claude Desktop** en la que trabaja el
    agente que empezó la tarea, `local_<uuid>` — la `CLAUDE_CODE_HOST_SESSION_ID` que Claude Desktop da al
    Claude Code que lanza y que heredan los procesos de este (o sea, el `noteflow task start` del agente;
    también sus subagentes). Lo graba **`task start`** solo si `CLAUDE_CODE_ENTRYPOINT === 'claude-desktop'`
    y el id cumple `AGENT_DESKTOP_SESSION_RE` = `^local_[A-Za-z0-9-]{1,64}$` (la misma validación que hace
    Claude Desktop con su enlace); cualquier otro `start` la borra (con `agent`/`model`), así que una
    tarea retomada con `--force` desde otra sesión o desde una terminal queda con la suya o sin ninguna.
    **Nunca dentro de un `noteflow run`** (token de run en el entorno): su agente corre en una terminal,
    aunque el envoltorio se lanzara desde una shell de Claude Desktop y heredara sus variables. `report` /
    `ask` no la tocan; se conserva tras `finish`/`fail` (para releer la conversación) y en la reimpresión
    del `start` de un run. La app la usa para *Open in Claude* del informe (`patterns.md` § "Tareas con
    agentes: interfaz"): solo en el equipo de `machine`. **Fuera de `AGENT_META_KEYS`**, como `run` y
    `model`. Es contenido de disco/sync: main la vuelve a validar antes de construir ningún enlace.
  - **Petición de «Run en otro equipo»** (CLI 2.29.0 + escritorio, 2026-12-02; `patterns.md` § "Tareas con
    agentes: ejecutar desde otro dispositivo"): `runOn` (el `hostId` del anfitrión, 10 hex), `runVia` (el id
    del par con el que se firmó, 8 hex), `runAt` (ISO de la petición) y `runSig` (HMAC-SHA256 en hex). Las
    escriben `noteflow task request` y *Run on <equipo>* de la app (la línea queda `queued`); el anfitrión
    las borra al lanzar o al rechazar, y cualquier `task start`/`run` que reclame la tarea también. Si el
    anfitrión no puede: **`runRejected`** (un código: `bad_signature`, `unknown_device`, `expired`,
    `replayed`, `not_queued`, `encrypted`, `linked`, `no_folder`, `unattended_unsupported`,
    `node_not_found`, `agent_not_found`, `launch_failed`, `disabled`) + **`runRejectedAt`** (ISO) +
    **`runRejectedBy`** (su `hostId`); una petición nueva los borra. **Algoritmo de la firma** (el móvil lo
    portará tal cual): clave = el secreto del par (64 hex) **decodificado a 32 bytes**; mensaje = el texto
    UTF-8 `noteflow-run-request/1`, `hostId`, `pairId`, `noteId` (el `id` del frontmatter), `taskId`,
    `runAt` y el **digest**, unidos con `\n` (sin `\n` final). Digest = sha256 en hex (UTF-8) de
    `agentRequestBody` = `<título de la nota>\n<nombre de la sección>\n<texto de la tarea>`: título y
    nombre en una línea (cada tramo de blancos → un espacio, sin blancos en los extremos) y el texto de la
    tarea (`agentRequestText`) = `agentTaskText` de su primera línea, sus continuaciones (`more`) y sus
    hijos (`agentTaskChildren`, verbatim, sin `\r`), unidos con `\n`. Es **todo** lo de la nota que entra en
    el prompt de un run desatendido. Fixture con valores literales en `tests/electron/agentRemote.test.ts`. **Fuera de `AGENT_META_KEYS`**, como `run`: versiones anteriores y
    la fusión por claves las conservan detrás de las conocidas.
  - **Escritura:** el CLI escribe `agent.md` (y la línea de la tarea, y `note.md`) de forma **atómica** y
    bajo un **lock por carpeta de nota** que vive fuera del directorio de notas — contrato en `patterns.md`
    § CLI "Lock entre procesos". La app toma **el mismo lock** y escribe `agent.md` igual de atómico desde
    la fase 4b (`electron/agentLock.ts`).
  - **Una línea `---` separa la cabecera del informe** y se escribe siempre, aunque no haya informe: sin
    ella, las marcas `> ⚠️ Sync conflict…` (que llevan líneas en blanco) de un conflicto dentro de la
    cabecera habrían mandado las claves al informe. Una línea del informe que parezca un delimitador de
    bloque se escapa con `\`.
  - **Imágenes y dibujos en el informe** (CLI 2.31.0, 2026-12-03). El informe es markdown libre, y
    `task finish` incrusta en él las imágenes y los dibujos que apuntan a ficheros locales:
    - una captura como `![alt](data:image/png;base64,…)`, igual que una imagen pegada en una sección;
    - un dibujo como el **bloque de dibujo** de arriba (`<!-- drawing -->` + fence `excalidraw` con el
      documento en una línea, o `mermaid`).

    No hay clave nueva ni ningún fichero aparte, y los tres espejos no cambian. Un cliente que no los
    conoce los ve como texto: el bloque como un comentario y un bloque de código, y la imagen como un
    enlace `data:` largo. La app los pinta (`.agents/context/agent-tasks/ui.md` § "Tareas con agentes: interfaz"). Tope de 1 MB
    de ficheros entre todos por informe (en base64, unos 1,4 MB en `agent.md`), porque `agent.md` viaja
    entero en cada sync de la nota. Detalle en
    `.agents/context/cli/core.md` § CLI.
  - Lectura tolerante (`parseAgentDoc`): CRLF, texto fuera de los bloques (se ignora), bloque sin cerrar
    (acaba en el siguiente), id repetido (gana el primero), líneas de la cabecera que no son `clave: valor`
    (se saltan) y clave repetida (gana la última). El fichero se escribe en LF; **sin bloques se borra**.
  - **La línea manda sobre el bloque:** el `state:` (y `title`/`section`) del bloque es un espejo de la
    línea y se repara en la siguiente escritura de un comando `task` sobre esa nota
    (`reconcileAgentBlocks`); un marcador sin bloque crea el suyo.
  - **Huérfanos:** un bloque cuyo id ya no está en ninguna sección de la nota recibe `orphanedAt` la primera
    vez que lo ve **una escritura del CLI sobre esa nota** (cualquiera: `noteTransaction` → `landNoteTexts`
    con `maintainedAgentText` → `maintainAgentBlocks`, y los comandos `task` con `reconcileAgentBlocks`) y se borra a los 7 días; si el id reaparece, se quita.
    "Estar en la nota" es **conservador** (`agentIdsIn`): basta con que el texto `🤖<id>:` aparezca en
    cualquier punto de cualquier sección — una línea sin casilla, una cita, dentro de un bloque de código —,
    aunque esa línea ya no se lea como tarea. Borrar un informe exige que el id haya desaparecido de verdad.
  - **Notas cifradas:** fuera, como en todo el CLI.
- **Ajustes** (locales, `settings.json` → `agentTasks`, no se sincronizan; en Windows ese fichero es
  también el del CLI): `enabled` (`false` por defecto: la interfaz de la feature no se enseña — solo lo
  usa la app; **desde 2026-12-06 la fuente es `ui-settings.json` → `agentTasks.enabled`, que sí se
  sincroniza**, y esta es la copia local de respaldo — `.agents/context/agent-tasks/ui.md` § "Tareas con agentes", interruptor
  sincronizado), `onFinish` (`review` por defecto | `check`; desde 2026-11-23 — antes `check` —: ausente o
  basura se lee `review` y solo un `check` escrito lo cambia; solo se escribe cuando el usuario lo elige, así
  que un fichero viejo que ya tenga `"onFinish": "check"` lo conserva), `staleMinutes` (90) y `discardAfterDays`
  (30; `0` = nunca — solo la app), `commit` (`false` por defecto; solo un `true` explícito lo activa y
  solo se escribe cuando el usuario lo cambia). El CLI lee `onFinish`, `commit` (la regla de commit del
  briefing de `task start` en un repo git — `.agents/context/cli/core.md` § CLI "Tareas para agentes") y `staleMinutes`, y además dos claves que usa
  `noteflow run` (CLI v2.18.0) y que la app escribe desde Ajustes → Agent tasks → **Run with** (fase 4b): **`agent`** — qué agente lanza: un preset (`claude`,
  `codex`, `gemini`, `opencode`), `custom`, o un comando / plantilla; sin ella, `claude` — y
  **`agentCommand`** — la plantilla del comando cuando `agent` es `custom`, con los marcadores `{prompt}`
  (el prompt, un argumento) y `{promptFile}` (ruta de un fichero temporal con el prompt). `--agent` gana a
  las dos. Solo de la app (fase 4b, `architecture.md`): `launch` (terminal o qué app de escritorio),
  `agentUrl` (plantilla del enlace personalizado), `batchMode` (le llega al CLI como `run --parallel`),
  `models` (el modelo de cada agente; le llega como `run --model`), `efforts` (el esfuerzo de Claude Code; le
  llega como `run --effort`), `folders` (carpeta del proyecto por nota) y `approved`
  (aprobaciones de comandos/enlaces personalizados; estas dos últimas solo las escribe main tras un
  diálogo nativo). La app
  sanea `agent` a un preset o `custom` **al enseñarlo**, pero solo lo reescribe en el fichero si el
  usuario lo cambia: `patchAgentTaskSettings` conserva las claves que no conoce y un `agent` escrito a
  mano. Saneador único:
  `sanitizeAgentTaskSettings` (mismas reglas que `agentTaskSettings` del CLI para las claves comunes).
  En la app se cambian en Ajustes → **Agent tasks** (`enabled`, `onFinish`, `batchMode`, `commit` y
  `discardAfterDays`, más los de **Run with**; `staleMinutes` no tiene control: se edita en el fichero).
- **Sync en el CLI:** `agent.md` sube y baja como un fichero de sección más (todos los caminos enumeran
  `<dir>/*.md`), con las excepciones que hacen falta por no estar en el índice — detalle y límites en
  `.agents/context/cli/core.md` § CLI "Tareas para agentes". **Sync en la app:** `.agents/context/agent-tasks/sync.md` § "`agent.md` en el sync".

### En la app de escritorio (fase 2a: la base; la interfaz, fase 2b, está en `patterns.md`)

Lógica pura en **`electron/agentTasks.ts`** y su espejo **`src/lib/agentTasks.ts`** (`electron/` y `src/`
no se importan entre sí: los dos ficheros son **el mismo texto** bajo la línea `── mirrored below this
line ──`, y `tests/electron/agentTasks.test.ts` falla si difieren o si alguna función deja de dar **lo
mismo que la del CLI** con la misma entrada — `parseAgentDoc`/`serializeAgentDoc` byte a byte,
`parseAgentTaskLine`, `withAgentMarker`, `agentTaskLines` (con sus continuaciones), `agentIdsIn`, `maintainAgentBlocks`,
`agentDisplayState`). Al tocar el formato hay que tocar los **tres** (CLI + los dos espejos).

- **El marcador es un atributo de la tarea, nunca texto.** `extractDeadlineAnnotations`
  (`src/lib/markdownInline.ts`) lo saca de la línea junto a `📅 ⏰ 🔺` (`agentId` + `agentState`: los dos o
  ninguno) y `taskAnnotationsToMd` lo escribe **siempre el último**. Viaja como `data-agent-id` /
  `data-agent-state` en el HTML (`markdownHtml.ts`), como atributos `agentId`/`agentState` del nodo
  `taskItem` (`DeadlineTaskItem.ts`) y como campos opcionales de `KanbanCard` (`kanban.ts`/`kanbanOps.ts`:
  solo existen en la tarjeta que tiene marcador). Reglas:
  - Se **lee en cualquier punto** de la línea y vuelve al final al guardar. En una tarea de varias líneas,
    un marcador en una línea posterior se recupera si la tarea no tiene ninguno (y vuelve a la primera
    línea, donde lo lee el CLI); si ya tiene uno, es texto del usuario y se queda donde está.
  - **Una tarea = un marcador:** el primero es el de la tarea; otro en la misma línea se **descarta** al
    guardar (lo mismo que hace `withAgentMarker` del CLI al reescribir la línea). Es el único caso en que
    el editor quita un marcador por sí solo; solo se da en líneas hechas a mano.
  - Estado desconocido (`[A-Za-z][A-Za-z0-9_-]*`): se conserva tal cual. Fuera de una tarea (viñeta,
    párrafo, lista numerada) o en una nota vinculada en Markdown plano, `🤖…` es texto normal.
  - "Limpiar" fecha/alarma/importancia (los pickers) **no** quita el marcador: solo lo tocan las
    acciones de tareas con agentes (el chip y el menú del informe: `patterns.md` § "Tareas con agentes:
    interfaz").
  - **Un id no se duplica dentro de un documento por editar:** los atributos llevan `keepOnSplit: false`
    (Enter en una tarea marcada → la tarea nueva nace sin marcador; Enter al principio de la línea → el
    marcador **baja con el texto**, igual que la casilla, la fecha, la alarma y la importancia: el
    `Enter` de `DeadlineTaskItem`), y un plugin de `DeadlineTaskItem` quita el marcador de la **copia** en
    un pegar / soltar-copia (`lib/agentTaskNodes.ts` → `dedupeAgentMarkers`: se queda el ítem que ya
    estaba; cortar y pegar es mover y no cambia nada). Solo reacciona a transacciones de pegar/soltar: el
    contenido que llega de disco con un id en dos líneas (una fusión del sync) **no se toca**.
  - **Copias:** duplicar una sección (`duplicateSectionInList`) o una nota (`notesStore.duplicateNote`)
    deja la copia **sin marcadores** (`clearAgentMarkersInContent`) y no copia `agent.md`: las tareas se
    quedan en el original. ⚠️ No cubierto: pegar una tarea marcada en **otra** sección o nota (el id queda
    en dos sitios → el CLI lo detecta y lo dice, ver `patterns.md` "Id repetido"), exportar/importar
    (las secciones viajan con sus marcadores, `agent.md` no) y las plantillas creadas a partir de una nota.
  - **Una tarea que deja de ser tarea pierde el marcador sin avisar** (el atributo vive en el nodo
    `taskItem` y se va con él). Dos caminos: **convertir la lista de tareas** en viñetas o numerada
    (botones de lista de la toolbar, `EditorToolbar.tsx` → `toggleBulletList` / `toggleOrderedList`, y
    volver a pulsar el de tareas) y **unir una tarea marcada con la anterior** (`Backspace` al principio:
    su texto pasa a la tarea de arriba y su marcador se pierde). Es deliberado: conservarlo
    no tiene sentido (una viñeta no es una tarea, y dos tareas fundidas no pueden llevar dos ids) y
    **el bloque no se descarta en ese momento**: `Ctrl+Z` devuelve el marcador y el informe debe seguir
    ahí. Queda huérfano y lo recoge la regla de siempre (`orphanedAt` + 7 días) en el siguiente
    mantenimiento de la app (con la función activada) o escritura del CLI sobre la nota.
- **Nunca se ve ni cuenta como texto** fuera del editor: previews y tarjetas (van por `htmlFromMarkdown`),
  recuento de palabras (`noteOverviewGrid.ts` → `lineWords`), búsqueda (`searchUtils.ts`: «running» no
  encuentra una tarea por su estado), texto de las alarmas/notificaciones (`alarmUtils.ts`), y embeddings,
  FTS y snippets de la IA (`aiWorker.ts` → `stripNoise`). Todos con `stripAgentMarkers`. **Excepciones a
  propósito:** el Modo texto de una sección (enseña el fichero tal cual, como `📅`) y lo que **lee el
  agente del chat** (`get_note`, contexto): ve el marcador para poder reescribir la sección sin perderlo
  (⚠️ un `update_section` del LLM que omita el marcador lo quita, como cualquier edición del texto).
- **`agent.md` no es una sección en ningún lector:** `readNoteDirRecord` (`electron/noteFormat.ts`) no lo
  entrega al renderer y el fallback tolerante de `parseNoteFolder` (`src/lib/noteUtils.ts`) lo excluye
  aunque le llegue. Un guardado de la app no lo toca (solo borra los ficheros de `deleteFiles`); mover la
  nota de grupo o renombrarla no cambia la carpeta (el slug se fija al crearla), y borrar la nota —o
  moverla al archivo local de un cambio de origen— se lo lleva con la carpeta.
- **IPC** (`agent-tasks:*`, contrato en `architecture.md`): leer los bloques, quitar uno (`dismiss`),
  mantenimiento de huérfanos (`maintain`), id nuevo, ajustes, y los eventos `agent-tasks:changed` (el
  fichero cambió en disco; el watcher **no** recarga la nota por un cambio de `agent.md`) y
  `agent-tasks:settings-changed`. **Main nunca toca `note.md` ni una sección** desde ahí: el marcador de
  la línea es del renderer. La lógica de los handlers vive en **`electron/agentTasksFile.ts`** con el
  disco, el sync y las ventanas **inyectados** (`AgentNoteDeps`; `main.ts` pone los reales) y está
  cubierta con una carpeta en memoria (`tests/electron/agentTasksFile.test.ts`): `writeAgentFile` (marca
  la escritura interna **antes** de tocar el disco, sube o borra en el remoto, avisa a las ventanas; no
  hace nada si el disco ya dice eso), `readAgentTasks`, `dismissAgentTask`, `maintainAgentTasks`,
  `reconcileAgentBlock` (el bloque toma el estado de su línea en disco, y `finishedAt` al pasar a
  `done`/`failed`: `agent-tasks:reconcile`, tras un cambio de estado hecho desde la app o al deshacerlo;
  sin bloque, devuelve el que la app descartó si su marcador ha vuelto —un `Ctrl+Z` de *Discard*—),
  `takenAgentIds`, `planAgentSettingsUpdate`, y el predicado `noteMdLooksEncrypted` (clave `encryption:`
  de primer nivel **del frontmatter**, no la palabra en el título ni en el cuerpo).
- **Mantenimiento** (lo dispara el renderer al leer los bloques de una nota abierta, solo con la función
  activada — `agentTasksStore`, ver `.agents/context/agent-tasks/ui.md` § "Tareas con agentes: interfaz"):
  - **Huérfanos:** `agent-tasks:maintain` aplica la misma regla conservadora que el CLI
    (`maintainAgentDoc` → `agentIdsIn` + `maintainAgentBlocks`: `orphanedAt` + 7 días) con las secciones
    **de disco** más los ids que el renderer le pase (los que aún tiene en memoria sin guardar: nunca se
    marcan). También reescribe un fichero con marcas `> ⚠` de una fusión.
  - **Descarte por antigüedad** (`agentTasks.discardAfterDays`): `discardableAgentIds` da los bloques
    `done`/`failed` más viejos que el plazo (desde `finishedAt`, si no `lastSignal`, si no `createdAt`;
    sin fecha no se descarta). "Terminado" lo decide **la línea**: `agent-tasks:read` pasa a
    `discardableAgentIds` los estados de las líneas de la nota **en disco** (`agentLineStates` de
    `agentTasksFile.ts`) y solo cae al estado del bloque para un id que no está en ninguna línea de tarea
    — una tarea cerrada desde la app (`done` en la línea, bloque aún en `review`) sí caduca.
    **Coordinación sin carreras:** main solo **informa** (`discardable`); el renderer comprueba la línea
    que tiene en memoria
    (`confirmedAgentDiscards`, `src/lib/agentTaskUi.ts`: solo descarta si la línea **está en la nota** y
    también dice `done`/`failed` — una tarea reabierta en su línea se queda, y un id que no está en
    ninguna línea de tarea se deja a la regla de huérfanos), **quita primero el marcador** de la línea
    (`withoutAgentMarkers` → `setAgentMarkerInContent(content, id, null)`, por la escritura en cola del
    store: `mutateSections`) y **después**, solo para los ids que de verdad ya no están en la nota, pide
    `agent-tasks:dismiss`. Si se corta en medio queda un bloque sin marcador (huérfano, se va a los
    7 días), nunca un marcador cuyo bloque se borró sin querer (el CLI recrearía el bloque).
- **Notas cifradas: las tareas con agentes no aplican.** Al guardar una nota con contraseña (el `note.md`
  escrito lleva `encryption:`), main **borra su `agent.md`** (`purgeAgentFileIfEncrypted`, desde
  `applyNoteWrite`) y propaga el borrado al sync como el de cualquier fichero: los informes en claro
  (títulos, `cwd`, `machine`, el informe) no se quedan junto a una nota cifrada. Ese borrado remoto,
  como el de las secciones en claro, **espera a que el `note.md` cifrado esté arriba** (GitHub y Cloud,
  `sectionDeleteWaitsForAnchor`): si el cifrado pierde y la nota queda en claro, `agent.md` sigue con
  ella (antes se borraba igual y se perdían los informes de la nota que quedaba). **Los informes de esa
  nota se pierden** (no hay copia). Si un pull lo trae de vuelta (otra máquina lo cambió antes de recibir
  el cifrado: el borrado remoto de `agent.md` es condicionado), se borra otra vez tras el pull
  (`broadcastPulledNotes`). `agent-tasks:read` de una nota cifrada devuelve vacío. Los marcadores van
  dentro del texto cifrado y reaparecen al quitar la contraseña, ya sin bloque (el CLI crea uno nuevo si
  se usa la tarea). **El usuario lo confirma antes:** si la nota lleva algún marcador
  (`noteHasAgentMarkers`, prop `agentTasksWarning`) **o su `agent.md` tiene algún bloque** aunque ya no
  quede marcador (bloques huérfanos: el modal lo pregunta al abrirse con `agent-tasks:read`, prop
  `noteDir`), el modal de cifrado (`EncryptionModal`, desde el editor y desde el menú contextual de la
  nota) añade un aviso en rojo y una casilla **obligatoria** ("Delete the agent reports"): sin marcarla
  no se puede cifrar, y tampoco mientras main no haya contestado (si la lectura falla, no bloquea).
