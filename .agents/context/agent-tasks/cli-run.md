# Tareas con agentes: `noteflow run`

## `noteflow run` — el envoltorio que lanza el agente

**`noteflow run` — el envoltorio que lanza el agente (v2.18.0, fase 4a: solo CLI).** Sección "noteflow run"
de `cli/noteflow.js` (`cmdRun`). Lo ejecuta **el usuario** —o la app, que abre una terminal con él (fase
4b: `.agents/context/agent-tasks/run.md` § "Tareas con agentes: ejecutar")—
**dentro de la carpeta del proyecto**; no es un comando para que un agente se lance a sí mismo. Ayuda:
`noteflow help run`. Con `--unattended` (CLI 2.29.0) es lo que lanza un anfitrión para otro dispositivo, sin
diálogo final; eso, `task request` y `devices`: `.agents/context/agent-tasks/remote.md` § "Tareas con agentes: ejecutar desde otro dispositivo".
- **Contrato.** `noteflow run <id> [<id>…]` o `noteflow run "<nota>" ["<sección>"]` (las tareas `queued`
  sin marcar de la nota/sección, en orden de documento; ninguna → exit 1, `no_queued_tasks`), o **sin
  tareas**: `noteflow run --prompt-file <ruta>`. Palabras que parecen ids (5 `[a-z0-9]`) son ids si la
  primera es una tarea conocida, si hay más de dos o si ninguna nota se llama así: una nota puede llamarse
  `ideas`. Flags: `--agent <preset|comando>`, `--context-file <ruta>`, `--prompt-file <ruta>`,
  `--on-finish check|review`, `--parallel` (v2.19.0, abajo), `--model <nombre>` (v2.20.0, abajo), `--effort <nivel>` (v2.23.0, abajo), `--no-pull`, `--dry-run`, y `--json` **solo con `--dry-run`**. No hay
  `--force`: una tarea que otro lleva con señal reciente hace fallar el run como a `task start`.
- **Tres modos de prompt — y cuál usa la app.**

  | Modo | Invocación | Qué recibe el agente | Seguimiento |
  |---|---|---|---|
  | **Plantilla del CLI** (lo que usa la app: **ids + `--context-file`**) | `run <ids o nota [sección]> [--context-file f]` | Intro, nota/sección, aviso de «ya empezada» + encargo, cómo empezar las siguientes, las reglas y, con `--context-file`, el contexto citado al final | Sí: reclama, latido, cierre |
  | **`--prompt-file` con tareas** | `run <ids o nota [sección]> --prompt-file f` | El texto del fichero tal cual (CRLF normalizado, final recortado) + el aviso de «ya empezada» + el encargo. **Sin reglas**: las trae el fichero | Sí |
  | **`--prompt-file` sin tareas** | `run --prompt-file f` | El texto del fichero **y nada más** (verbatim: ni aviso, ni encargo, ni reglas) | **No**: no reclama, no hace pull, sin latido, sin diálogo de cierre, sin `NOTEFLOW_RUN_TASKS` en el hijo. Exit code del hijo |

  Errores de uso (exit 1, nada hecho): `--prompt-file` **y** `--context-file` juntos; `--context-file` sin
  tareas; `--on-finish` sin tareas; nada de nada. El modo sin tareas es el «Ejecutar» de la app sobre una
  selección que no contiene tareas.
- **`--context-file`** (el texto que el usuario seleccionó y no es tarea). Va **al final** del prompt de la
  plantilla, citado **exactamente como en el prompt de la app**: la frase `contextLabel` (misma cadena que
  `src/i18n/{en,es}/editor.ts`), la línea `<noteflow-context-XXXXXX>`, el texto (LF, sin líneas en blanco
  alrededor, indentación intacta) y `</noteflow-context-XXXXXX>`. `XXXXXX` = 6 caracteres `[a-z0-9]`
  **aleatorios por prompt** (`randomBytes` de `node:crypto`), re-sorteados mientras el texto los contenga
  (sin distinguir mayúsculas) y con un contador si el generador se atasca: `agentContextDelimiters` del CLI
  es un **espejo** del de `src/lib/agentPrompt.ts` — mismo algoritmo, sorteo a sorteo, y el test lo compara
  con el mismo generador. **Nunca un delimitador fijo o predecible**: un texto escrito de antemano no puede
  contener su línea de cierre ni hacerse pasar por instrucciones. Un contexto en blanco es error
  (`file_empty`).
- **`--parallel`** (v2.19.0; la app lo pasa con *Several tasks* → *In parallel* y 2+ tareas): varias tareas
  **a la vez, un subagente por tarea**. Con **una** tarea se ignora (el run es idéntico, `parallel: false`
  en el JSON del dry-run: con `run "<nota>"` el número de tareas no se sabe de antemano y fallar sería un
  estorbo); **sin tareas** es error de uso, como `--on-finish`. Qué cambia:
  - **El claim no graba `batch`** (`claimAgentTasks` con `opts.parallel`) y **borra el que hubiera** de una
    tanda anterior en las tareas del run: ningún `finish` de un subagente dice `Next:` con la tarea de
    otro. Lo demás igual: la primera queda `running` por el envoltorio (con el token `run`), las demás
    `queued`, todas en `NOTEFLOW_RUN_TASKS`.
  - **Cada subagente empieza la suya con `task start <id>`** (un id): el de la primera entra por la rama
    `ownRun` y solo reimprime el encargo; los de las demás las reclaman desde `queued` y, al estar su id
    en `session.ids` y heredar `NOTEFLOW_RUN_ID` del agente, se llevan el token del run y su `agent`.
    Hay test real con el agente de pega (`subagents`): tres `start` sueltos, tres `finish` con `Queue
    complete`, y ninguna `batch`.
  - **El latido y el cierre cubren todas las ids del run** (ya lo hacían: `batch` del latido y
    `closeRunBatch` reciben `claim.ids`, no la `batch` del bloque): una tarea que un subagente deje
    abierta se pregunta / queda `interrupted` como cualquier otra (test).
  - **El prompt** (`buildRunPrompt` con `parallel` y el `onFinish` del claim → `buildParallelRunPrompt`)
    es **línea a línea el de la app en paralelo** (claves `introParallel`, `startParallel`,
    `startParallelHint`, `parallelGroup`, `parallelFallback`, `parallelRelay`, `parallelCommit`,
    `rulesParallelLabel`, `ruleOwnTask`, `ruleAskParallel` en `AGENT_RUN_PROMPT_TEXT`, mismo texto que la app; el test lo
    compara): **sin** aviso de «ya empezada» ni encargo. Con `--prompt-file`: el fichero + el bloque de
    arranque (sin reglas). El texto del dry-run dice `in parallel, one subagent per task` y el arranque
    `Launching … on N tasks (…), in parallel…`. Con `agentTasks.commit` activo (`commit: settings.commit`
    → `buildRunPrompt`), el comando de arranque lleva `--parallel` y el bloque de arranque acaba con
    `parallelCommit`, igual que la app (`.agents/context/agent-tasks/send.md` § "Tareas con agentes: enviar" → *Commit en paralelo*).
- **`--model <nombre>`** (v2.20.0; la app lo pasa desde Ajustes → Agent tasks → *Model*, solo en terminal con un
  preset que lo admite): el modelo con el que arranca el agente, con o sin tareas. `withRunModel` mete el
  flag del preset y el modelo **justo detrás del comando, como dos argumentos propios** (nunca dentro de
  una línea; por un `.cmd` pasan por `winCmdArg` como cualquier otro): `claude --model opus "<prompt>"`,
  `codex --model m "<prompt>"`, `gemini --model m -i "<prompt>"` (`AGENT_RUN_MODEL_FLAGS`, cada flag
  comprobado contra la referencia de su CLI — comentario junto a los presets: `claude --help` y
  `gemini --help` (v0.43.0) verificados en local el 2026-11-21; Codex por `codex-rs/tui/src/cli.rs`,
  `--model, -m`). **OpenCode no lo admite** (su sesión interactiva no tiene flag de modelo en v2.3.2;
  `opencode run` sí, pero no es interactivo) **ni un comando propio** (lleva sus argumentos en la
  plantilla): ambos son error de uso, como un nombre que no cumpla `AGENT_MODEL_RE` (la misma regla que
  la app). Sin `--model`, el comando del agente es idéntico al de antes (test); el JSON del dry-run lleva
  `model` (null sin él) y el texto una línea `Model:`; el arranque dice `Launching claude with opus …`.
  - **Se graba en las tareas del run**: `run.model` del claim → `model` en el bloque de la primera, y
    `NOTEFLOW_RUN_MODEL` en el entorno del agente → `agentRunSession().model` → el `task start` que el
    agente (o un subagente) haga **dentro del run** lo graba también. Cualquier `start` fuera del run lo
    borra con `agent` y `run`. Es una clave opcional de la cabecera, fuera de `AGENT_META_KEYS` como `run`
    (`note-format.md`). El CLI **no** lee `agentTasks.models` de `settings.json`: es de la app, como
    `batchMode`.
- **`--effort <nivel>`** (v2.23.0; la app lo pasa desde Ajustes → Agent tasks → *Effort*, solo en terminal con
  Claude Code): cuánto piensa Claude Code, con o sin tareas. Lista cerrada `AGENT_EFFORT_LEVELS` =
  `low, medium, high, xhigh, max` (la misma que la app; recortado, sin mayúsculas): cualquier otra cosa es
  error de uso. `withRunEffort` mete `AGENT_RUN_EFFORT_FLAGS[agente]` y el nivel como dos argumentos
  propios **detrás del `--model`** si lo hay, si no justo detrás del comando:
  `claude --model claude-opus-5-5 --effort high "<prompt>"` (comentario de la fuente junto a
  `AGENT_RUN_MODEL_FLAGS`: `claude --help`). **Solo el preset `claude`**: con `codex`, `gemini`, `opencode`
  o un comando propio es error de uso. Sin `--effort` el comando del agente es idéntico (test); el JSON
  del dry-run lleva `effort` (null sin él), el texto una línea `Effort:` y el arranque
  `Launching claude with claude-opus-5-5, effort high …` (`runWith`). Se graba como `model`: `run.effort`
  del claim y `NOTEFLOW_RUN_EFFORT` → clave opcional `effort` del bloque, borrada por cualquier `start`
  fuera del run. El CLI no lee `agentTasks.efforts`.
- **Prompt que empieza por guion** (`dashSafePrompt`). Un prompt cuyo primer carácter no blanco es `-`
  podría leerse como una opción del CLI del agente — como posicional (`claude`, `codex`) y como valor de un
  flag (`gemini -i`, `opencode --prompt`). Se le antepone **una línea neutra** («Your instructions follow.» /
  «Estas son tus instrucciones.») y una línea en blanco; `promptGuarded: true` en el JSON. **Por qué no
  `--`:** no se pudo verificar para los cuatro sin lanzarlos. La referencia de `claude` no documenta `--` y
  no es de código abierto; `codex` usa `clap` (que lo admite de serie, pero ni su referencia ni su
  `cli.rs` lo dicen); de `gemini` y `opencode` no se pudo comprobar que acepten un valor de flag que
  empiece por `-` sin ejecutarlos. Una sola regla para todos, que no depende de ningún parser. En la
  práctica solo afecta a `--prompt-file` (la plantilla del CLI nunca empieza por guion); es la **única**
  excepción al «verbatim» del modo sin tareas.
- **Pasos con tareas** (en este orden): validar flags y leer `--prompt-file` / `--context-file` → resolver
  el agente → pull
  (`agentPullFirst`; no en `--dry-run`) → resolver ids → **comprobar que el ejecutable existe** → reclamar
  (`claimAgentTasks`, la lógica de `task start` extraída: la primera `running`, el resto `queued`, `batch`,
  `machine`, `cwd`, hechos git, y `agent` = nombre del agente) → construir el prompt → escribir y subir la
  reclamación → lanzar → latido → cierre.
- **`--dry-run`** hace todo hasta el prompt **en memoria** (`claimAgentTasks` solo toca `ctx`; nunca se
  llama a `applyAgentWrite`) y no hace pull: no cambia nada, tampoco el directorio de notas. Falla igual
  que el real. `--json` → `{ dryRun, ids, tasks: [{ id, state, note, dirname, section, text }], onFinish,
  cwd, agent: { name, source: flag|settings|default, preset, command, executable, via, argv, promptInFile },
  promptSource: template|file, contextSource: "file"|null, promptGuarded, language, prompt }`, más
  `tracked` (¿hay tareas?) junto a `dryRun`. **Sin tareas:** `tracked: false`, `ids: []`, `tasks: []`,
  `onFinish: null`. En `argv` el prompt aparece como el marcador `{prompt}` (o la línea que apunta a
  `{promptFile}`), no repetido. Errores con `--json`: `{ error, code }` con `code` = `agent_not_found`
  (+ `agent`, `command`), `agent_invalid` (también el rechazo de la vía `cmd`), `no_queued_tasks`
  (+ `note`, `dirname`), `file_unreadable` / `file_empty` (+ `flag`: `--prompt-file` o
  `--context-file`), y los de siempre (`task_not_found`, `note_not_found`, `section_not_found`). Los
  errores de **uso** (combinación de flags) van solo a stderr, sin JSON.
- **Qué agente** (`resolveRunAgent`, pura): `--agent` > `agentTasks.agent` de `settings.json` > `claude`. El
  valor es un **preset**, `custom` (la plantilla de `agentTasks.agentCommand`), una **plantilla** propia (si
  contiene `{prompt}` o `{promptFile}`: se parte en palabras, con `"comillas dobles"` para las que llevan
  espacios; nada más es especial, las `\` de Windows se conservan) o un **comando a secas** (una sola
  palabra aunque tenga espacios —una ruta de `Program Files`—, con el prompt como único argumento). Una
  plantilla sin marcador recibe el prompt al final. La sustitución se hace **después** de partir, así que
  el texto del prompt nunca se vuelve a trocear. `name` (lo que se guarda en `agent`) = el preset, o el
  nombre del ejecutable sin extensión.
- **Presets** (`AGENT_RUN_PRESETS`), cada uno comprobado el 2026-11-20 contra la referencia del propio CLI
  — **vuelve a comprobarla antes de añadir o cambiar uno, no de memoria**:

  | Preset | Se lanza | Fuente |
  |---|---|---|
  | `claude` (alias `claude-code`) | `claude "<prompt>"` | `code.claude.com/docs/en/cli-reference`: «`claude "query"` — Start interactive session with initial prompt» |
  | `codex` (alias `codex-cli`) | `codex "<prompt>"` | repo `openai/codex`, `codex-rs/tui/src/cli.rs`: posicional `PROMPT`, «Optional user prompt to start the session». La página `developers.openai.com/codex/cli/reference` pinta sus tablas de flags con un componente y **no** trae ese dato en texto |
  | `gemini` (alias `gemini-cli`) | `gemini -i "<prompt>"` | repo `google-gemini/gemini-cli`, `google-gemini/gemini-cli/docs/cli/cli-reference.md`: «`--prompt-interactive`, `-i` — Execute prompt and continue in interactive mode» (`-p` es el no interactivo; el posicional también vale en TTY, pero `-i` es explícito) |
  | `opencode` | `opencode --prompt "<prompt>"` | `opencode --help` de la v2.3.2 instalada: «`--prompt string` — Prompt to use». La página `opencode.ai/docs/cli` no lo recoge en texto |

  Ninguno descartado. Lo que **no** se ha podido comprobar: que lancen bien en una sesión real (no se
  ejecutó ningún agente; solo se verificó la sintaxis).
- **El prompt** (`buildRunPrompt`, pura). Dos orígenes: (a) **plantilla del CLI** en inglés y español
  (`AGENT_RUN_PROMPT_TEXT`, idioma con `uiLanguage()`): la intro y la línea de nota/sección, el aviso de
  que **la primera tarea ya está empezada** con su encargo (el texto de `task start`, `agentBriefing`),
  cómo empezar las siguientes (`noteflow task start <id>`) con la línea de recuperación de `noteflow pull`
  —solo con varias tareas: con una no hay ningún `start` que pueda no encontrarla—, y **nada más**: desde
  CLI 2.24.2 no lleva el bloque `Rules:`/`Reglas:` del prompt de la app detrás, porque el encargo ya trae
  las `RULES` con el id puesto (salían dos veces; la regla de cierre del encargo pide ahora un informe con
  «what you did, how, how it ended up, what is left and how to verify it», lo que decía la de la app); (b) **`--prompt-file`**: ese texto tal cual (solo se normaliza CRLF y se recorta el
  final), seguido del mismo aviso + encargo. (Con `--parallel`, otra forma: arriba.) **Paridad con la app:** las claves que la app también tiene
  (`intro`, `taskTitled`, `source`, `startRecover`, `rulesLabel`, `ruleReport`, `ruleAsk`, `ruleFinish`, `ruleFail`,
  `ruleNoEdit`, los cuatro `ph*`, `contextLabel` y las diez del modo paralelo) llevan **el mismo texto** que `src/i18n/{en,es}/editor.ts` →
  `agentTask.prompt`; `tests/cli/agentRun.test.ts` falla si divergen (compara las cadenas y, línea a línea,
  el prompt de `buildAgentPrompt` con el del CLI: las dos primeras líneas, la recuperación y el final con
  el contexto; el bloque de reglas de la app no tiene espejo aquí). Al tocar una, toca las dos. **La
  primera línea nombra las tareas por su texto abreviado** (`agentPromptTitle` / `agentPromptTaskList`,
  espejo de las de `src/lib/agentPrompt.ts`, con el `text` de las tareas reclamadas; desde la 2.28.0): la
  regla y el porqué en `.agents/context/agent-tasks/send.md` § "Tareas con agentes: enviar".
- **`task start` dentro de un run: reimprime el encargo y no toca nada.** El prompt que copia la app (si
  alguien lo pasa por `--prompt-file`; el botón de la app usará ids + `--context-file` y no pasa por aquí)
  dice «Empieza con: `noteflow task start <ids>`», pero el envoltorio ya reclamó la tanda: ese `start`
  fallaría con «already running». Lo que identifica un run es un **token aleatorio** (16 hex,
  `randomBytes(8)`) que genera `cmdRun`, se guarda en el bloque de cada tarea que el run empieza (clave
  **`run`**) y baja al hijo en `NOTEFLOW_RUN_ID` (junto a `NOTEFLOW_RUN_TASKS` y `NOTEFLOW_RUN_AGENT`).
  `claimAgentTasks` solo entra en la rama «es de mi run» si la tarea está `running`/`waiting` **y el token
  del entorno coincide con el del bloque** — y entonces **reimprime el encargo sin escribir nada**: ni
  `startedAt`, ni `gitStartHead` (se perderían los commits del informe), ni `progress`, ni `agent`; el
  `agent.md` queda byte a byte igual (hay test). Solo vale para la **primera** tarea del comando. Las
  **siguientes** de la tanda, aún `queued`, se reclaman con el `start` normal y heredan el token y el
  `agent` del entorno. **Las variables de entorno solas no abren nada:** con `NOTEFLOW_RUN_TASKS` heredadas
  de otro run (o un token que no es el del bloque) el `start` falla como siempre. Un `start` ajeno al run
  borra `run`; `finish`, `fail` y el cierre también. La primera versión de esto (sin token, comparando
  `machine`, y volviendo a reclamar) permitía robar una tarea con el entorno heredado y reiniciaba
  `startedAt`/`gitStartHead`: no la recuperes.
- **`task start` desde Claude Desktop graba su sesión** (v2.21.0, `agentDesktopSession`, pura): con
  `CLAUDE_CODE_ENTRYPOINT=claude-desktop` y una `CLAUDE_CODE_HOST_SESSION_ID` que cumpla
  `AGENT_DESKTOP_SESSION_RE` (`local_<uuid>`, la misma regla que valida Claude Desktop en su enlace),
  `claimAgentTasks` escribe `desktopSession` en el bloque de la tarea que empieza; en cualquier otro
  `start` la borra (está en la lista de claves que un start nuevo limpia). **Nunca con un token de run
  en el entorno** (`session.token`): el agente de `noteflow run` corre en una terminal aunque el envoltorio
  heredara las variables de una shell de Claude Desktop. Comprobado en Claude Desktop 6.6395: esas
  variables las tiene el agente y las heredan sus procesos (y sus subagentes, con la misma sesión, que es
  donde el usuario ve la conversación); la CLI de Claude Code en terminal trae otro `ENTRYPOINT` y ninguna
  `HOST_SESSION_ID`. `report`/`ask` no la tocan (basta con el `start`: retomar con `--force` pasa por él).
  Formato: `.agents/context/agent-tasks/format.md` § "Tareas para agentes"; uso en la app: § "Tareas con agentes: interfaz".
- **Windows y los shims** (`findExecutable` → `planAgentLaunch`). Un `.cmd`/`.bat` **corta un argumento en
  su primer salto de línea** (le pasa al propio `noteflow.cmd`), y el prompt tiene muchas líneas. Se resuelve
  el ejecutable real en `PATH` con `PATHEXT` —solo `.com`/`.exe`/`.bat`/`.cmd`; nunca el script `sh` sin
  extensión que npm deja junto al `.cmd`, ni el directorio actual— y según lo que sea (`via`):
  - **`direct`** — un programa de verdad (`claude.exe`): `spawn` **sin shell**, el prompt como **un**
    argumento.
  - **`node-shim` / `exe-shim`** — un shim de npm (`unwrapNpmShim`): si el `.cmd` es **exactamente** una de
    las dos formas que escribe `cmd-shim` (`"%_prog%"  "%dp0%\…\x.js" %*` con `SET "_prog=node"`, o
    `"%dp0%\…\x.exe"   %*`) y el destino existe, se lanza el destino directamente (`node` + script, o el
    `.exe`) y el prompt llega entero. Comprobado contra los shims reales de `gemini` (node + script) y
    `opencode` (`.exe`) instalados con npm; `codex` no estaba instalado y no se ha mirado el suyo. Cualquier
    variante (flags de node, un script a mano) **no** se desenvuelve y va por la vía `cmd`.
  - **`cmd`** — cualquier otro `.cmd`/`.bat`: hay que pasar por `cmd.exe`, así que el prompt se escribe en
    un **fichero temporal** y el agente recibe **una sola línea** que le dice que lo lea y lo siga (en el
    idioma del prompt, **en ASCII** a propósito). Los argumentos se escapan con el algoritmo de `cross-spawn`
    para shims (`winCmdArg`: comillas para el runtime de C y `^` doble delante de cada metacarácter de
    `cmd`, porque el batch vuelve a analizar la línea con `%*`) y se lanza `cmd.exe /d /s /c "…"` con
    `windowsVerbatimArguments`. **Es el único sitio donde se construye una línea de shell**, y solo con
    texto escapado; un salto de línea no llega nunca ahí.
    **`%`, `!` y `^` se rechazan en esta vía** (`cmdRouteProblem`, antes de reclamar: exit 1,
    `agent_invalid`, diciendo dónde están y que se apunte al `.exe`): si aparecen en un argumento de la
    plantilla, en la ruta del `.cmd` o en la ruta del temporal. No es que el escape falle siempre — medido
    el 2026-11-20 con un batch real: `& | < > ( ) " \ , ; = * ?`, espacios y no ASCII llegan intactos, y
    también `%PATH%`, `50%` y `x^y` con un batch simple; pero **`a!b!c` llega como `ac`** en cuanto el batch
    hace `setlocal enabledelayedexpansion`, y lo que haga con `%` y `^` un batch que reenvíe sus argumentos
    de otra forma (un `call`, por ejemplo) no se ha medido. Lo que les pasa **depende del contenido del
    batch**, que no se puede conocer: no hay escape fiable, así que se rechazan. Con un programa de verdad
    (vía `direct`) no hay shell y pasan sin más.
  - La misma vía de fichero se usa en cualquier sistema si el prompt supera `AGENT_RUN_MAX_ARG`, medido en
    **bytes UTF-8** (`Buffer.byteLength`, no caracteres: 24 000 en Windows —`CreateProcess` admite 32 767
    caracteres—, 100 000 fuera). Límite de la vía de fichero: un
    agente que solo pueda leer dentro de su carpeta de trabajo tendrá que pedir permiso para ese fichero.
  - En macOS/Linux, `spawn` sin shell con el argumento tal cual.
  - **Fichero temporal** (`runPromptFile`): `mkdtemp` en `os.tmpdir()` —o en el dir de ajustes si el
    temporal cayera dentro del directorio de notas—, modo `0600`, creado solo si hace falta (vía `cmd`,
    prompt largo o `{promptFile}` en la plantilla) y **borrado al salir el hijo** (y en `process.on('exit')`).
    **Puede quedarse en `%TEMP%`** (`noteflow-run-XXXXXX/prompt.md`, con el texto del prompt) si el
    envoltorio muere sin pasar por ahí: un `kill -9`, el Administrador de tareas o el cierre de la consola.
- **Ejecutable inexistente.** Se comprueba **antes de reclamar**: exit 1 diciendo qué buscó y cómo elegir
  otro (`--agent`, `agentTasks.agent`), sin haber escrito nada. Si aun así el lanzamiento falla después de
  reclamar (el fichero existe pero no es un programa, permisos…), `unclaimRunBatch` **deshace la
  reclamación de TODA la tanda dejándola exactamente como estaba**: `snapshotRunBatch` guarda, bajo los
  locks y justo antes de reclamar, el estado y el bloque entero de cada tarea, y al deshacer se restauran
  la línea (su estado: una tarea `failed`/`interrupted`/`review` vuelve a serlo, no a `queued`) y el
  bloque (su `failReason`, `finishedAt`, hechos git, informe, `onFinish`…; sin `batch` ni `run` de este
  run). Una tarea que alguien haya cambiado desde la reclamación (la primera ya no está `running` con el
  token del run, o una de las otras ya no está `queued`) se deja como esté. Lo único que no vuelve atrás es
  `updated` de la nota (se sella otra vez, para que el sync lleve la restauración).
- **Lock entre procesos + escritura atómica (toda escritura de tareas de agente).** El agente (sus
  comandos `noteflow task`) y el latido del `noteflow run` que lo lanzó escriben **los mismos ficheros a
  la vez**, igual que dos agentes sobre dos tareas de una misma nota. Sin lock, el más lento reescribía
  `agent.md` desde una foto que el otro ya había cambiado: reproducido con un latido de 5 ms, 25 de 150
  `report` pisados y un `finish` (exit 0, «report saved», línea `[x] … :done`) cuyo bloque quedó en
  `running`, sin `finishedAt` y **sin informe**. Desde entonces:
  - **Lock por carpeta de nota** (`withAgentTaskLock`), alrededor de leer → modificar → escribir.
    **Contrato** (el que tiene que adoptar la app, ver «Deuda» abajo):
    - **Ruta:** `<dir de ajustes del CLI>/agent-locks/<encodeURIComponent(nombre de la carpeta de la
      nota)>.lock`. El dir de ajustes es `getSettingsDir()`: `%APPDATA%\noteflow` en Windows,
      `$XDG_CONFIG_HOME/noteflow` o `~/.config/noteflow` en el resto (**también en macOS**: es el del CLI,
      no el `userData` de la app). **Fuera del directorio de notas** a propósito: ningún sync, watcher ni
      escritura de nota lo ve, no se sube ni se borra por error.
    - **Tomarlo:** crear el fichero en exclusiva (`open` con `wx`; `mkdir -p` del directorio antes). Si
      ya existe, está ocupado.
    - **Contenido:** una línea JSON `{ "pid": <n>, "host": "<os.hostname()>", "at": "<ISO>", "token":
      "<aleatorio>" }`.
    - **Caducidad (lock huérfano):** `at` de hace más de **60 s** (`AGENT_LOCK_STALE_MS`; si el JSON aún
      no se lee —recién creado—, se usa el `mtime`), **o** mismo `host` y ningún proceso con ese `pid`
      (`process.kill(pid, 0)` → `ESRCH`; `EPERM` cuenta como vivo). Un lock caducado se borra —solo si su
      contenido sigue siendo el que se juzgó— y se vuelve a intentar.
    - **Reintentos:** cada **25 ms** hasta **10 s** (`AGENT_LOCK_WAIT_MS`); pasado ese tope el comando
      **falla sin escribir nada** (`Another noteflow command is writing the agent tasks of "<carpeta>"
      (held by pid N)… run this command again`, con la ruta del lock). El **latido no espera**: si está
      ocupado, se salta ese latido. El mantenimiento de huérfanos espera 2 s y, si no, deja el fichero
      como estaba. **Si `agent-locks/` no se puede crear** (v2.18.1) nadie tiene ningún lock: el comando
      falla **al momento**, sin esperar los 10 s, y lo dice (`Cannot create the folder of the agent-task
      locks (<ruta>): <motivo> — nothing was written…`) en vez de culpar a otro comando.
    - **Soltarlo:** borrar el fichero, **solo si su `token` sigue siendo el propio** (si otro lo tomó por
      caducado, no es nuestro).
    - **Varias carpetas:** en orden alfabético (sin interbloqueos). Reentrante dentro del proceso.
    - **Nada de `await` con el lock tomado, ni nada lento**: toda la sección crítica es síncrona
      (lectura, cambio, escritura). El sync de la escritura va **después** de soltarlo, y el **`git`** de
      `start` / `finish` / el cierre de `run` va **antes** de tomarlo (v2.18.1; antes corría dentro:
      varios `git` con 10 s de tope cada uno): `agentGitStart` se calcula y se pasa a
      `claimAgentTasks` (`opts.gitStart`), y `agentGitEndFor` lee el `gitStartHead` del bloque en la
      primera lectura **sin lock** de `agentTransaction` (`pickDirs`) y calcula los hechos; ya con el
      lock, `finishAgentTask` solo los aplica si el bloque sigue apuntando a ese mismo commit (si alguien
      reinició la tarea en medio, se omiten). El resultado observable no cambia.
  - **Quién lo toma:** todos los comandos que escriben —`queue`, `next --any`, `start`, `report`, `ask`,
    `finish`, `fail`, `dismiss`, la reclamación de `run`, su cierre y su deshacer— por
    **`agentTransaction(pickDirs, work)`**: una primera lectura sin lock dice qué carpetas se van a
    escribir, se toman sus locks, **esas carpetas se releen** (`refreshAgentContext`) y el cambio se hace
    sobre esa foto fresca; `applyAgentWrite` escribe antes de soltar. Si el cambio acabara tocando una
    carpeta que no se bloqueó, error sin escribir. También el **latido** y el **mantenimiento de huérfanos**
    (`maintainedAgentText`, dentro de la escritura de la nota). `list`/`show` solo leen: sin lock.
  - **Escritura atómica** (`writeFileAtomic`): `agent.md`, la sección de la tarea y `note.md` se escriben
    en un temporal **en la misma carpeta** y se renombran encima, así que un lector ve el fichero viejo o
    el nuevo, nunca vacío ni a medias. El temporal se llama `.<fichero>.<pid>.<aleatorio>.tmp`: **no acaba
    en `.md`**, así que ningún enumerador de `<carpeta>/*.md` (push/pull de GitHub y Cloud,
    `readLocalNoteFiles`, `cmdDelete`) lo toma por sección ni lo sube. En Windows el
    `rename` se reintenta (hasta ~2 s) mientras un lector tenga el fichero abierto, y `readAgentBlocks`
    reintenta una lectura que choque con ese instante en vez de devolver «sin bloques». Todas las escrituras de
    nota del CLI van ya por aquí (`landNoteTexts`). Un temporal huérfano de un proceso que murió entre
    escribir y renombrar lo quita la siguiente escritura de esa carpeta (`removeLeftTemps`: de más de 10 min,
    o de un proceso muerto de este equipo).
  - **Desde CLI 2.27.0 lo toman también** los demás comandos que escriben (`noteTransaction`: `set`,
    `add`, `touch`, `section …`…), la lectura de una nota para subirla (`snapNote`), el asiento del disco
    tras subir (`settleNoteWrite`) y los pulls (cada carpeta se planifica y escribe bajo su lock; la app,
    igual en sus pulls, sin esperar: si está ocupado deja la carpeta para el siguiente ciclo — `sync.md` §
    "Coordinación de la app y el CLI"). **Lo que no cubre:** (1) las **secciones** que guarda el editor de
    la app (la protege su guardado condicionado, `patterns.md` § "Guardado condicionado de notas sin
    cifrar": un `task` lo detecta porque comprueba que la línea sigue siendo la que leyó, y falla sin
    escribir); (2) dos máquinas distintas: eso es del sync.
  - **La app de escritorio toma el mismo lock** (fase 4b; `electron/agentLock.ts`, lógica inyectable con
    tests, incluido uno de interoperabilidad contra las funciones del CLI en disco real: un lock del CLI
    deja fuera a la app y al revés, y cada uno roba el del otro si su dueño murió). Alrededor de **todas**
    sus escrituras de `agent.md` — `agent-tasks:dismiss`, `:reconcile`, `:maintain` y la purga al cifrar
    (`withAgentNoteLock` en `main.ts`) — y con **escritura atómica** (`writeFileAtomic`: mismo temporal
    `.<fichero>.<pid>.<aleatorio>.tmp` + rename). Diferencias con el CLI, a propósito:
    - **La ruta es la del CLI, no `userData`** (`agentLockDirFor` = carpeta de `cliSettingsPath`): también
      con `npm run dev` (`.electron-dev`) y en macOS (`~/.config/noteflow`).
    - **La espera es asíncrona y corta**: 25 ms entre intentos con `setTimeout`, tope **2 s**
      (`AGENT_LOCK_APP_WAIT_MS`); main nunca se bloquea esperando. La sección crítica sí es síncrona.
      El rename atómico reintenta como mucho 8 × 15 ms.
    - **Lock ocupado = error recuperable**, no excepción: el handler responde `{ ok: false, busy: true }`
      sin haber escrito nada, y `agentTasksStore` repite una vez a los 1,5 s (`retryWhenBusy`:
      `dismissTask`, `reconcileTask`). El mantenimiento no reintenta (vuelve con la siguiente lectura); la
      purga al cifrar reintenta una vez a los 5 s y, si no, en el siguiente guardado o pull.
    - No es reentrante ni bloquea varias carpetas (no lo necesita: cada handler toca una).
- **Latido** (`startRunHeartbeat`). Mientras el hijo vive, las tareas `running`/`waiting` de la tanda
  reciben un `lastSignal` nuevo. **Garantía:** un latido **nunca trabaja con una foto propia**. Para cada
  nota de la tanda toma su lock (sin esperar: ocupado → se salta el latido), **lee `agent.md` como está en
  ese instante** y cambia **únicamente `lastSignal`** de los bloques de la tanda que **ahí** siguen
  `running`/`waiting`; no usa `loadAgentContext`, no toca `state`, `progress`, el informe ni la línea de
  la tarea, y no reescribe `note.md` desde nada anterior. Cada **5 min** eso es todo (solo `agent.md`, en
  local). Cada **10 min** el latido además se sincroniza, como una escritura del CLI (`syncNoteWrite`,
  ya sin lock): sube el `agent.md` con la señal y un `note.md` con **solo la línea `updated:`** sellada
  (releído en ese momento; el pull de GitHub del móvil aún decide alguna carpeta por `updated`), que en
  disco solo se cambia una vez arriba (`virtual`) — salvo que el CLI no tenga sync propio, y entonces lo
  sube la app —; ninguno de los dos queda pendiente (el siguiente latido dice lo mismo) y, si el remoto se
  movió, la señal se rehace sobre su `agent.md`. Así los otros dispositivos no ven «sin señal» sin llenar el sync de escrituras ni
  el historial de versiones. Los dos intervalos se recortan por debajo de `staleMinutes` (sync ≤ la mitad;
  local ≤ la mitad del de sync). **No imprime nada mientras el agente tiene la pantalla**, pero tampoco
  se traga lo que diga el push: sus líneas (un conflicto, una copia de conflicto, `Sync failed`) se
  recogen —sin repetir, sin los `Synced to …`— y salen en el **resumen final** del run («While the agent
  was running, the sync reported:»). Nunca lanza, y si un push llegara a `exit()` restaura
  `process.exitCode` (como `agentPullFirst`). `NOTEFLOW_RUN_HEARTBEAT_MS` y
  `NOTEFLOW_RUN_HEARTBEAT_SYNC_MS` existen **solo para los tests**.
- **Señales** (`superviseAgent`, `stopAgent`). El envoltorio no muere antes que el hijo: con terminal,
  Ctrl+C llega al hijo por la propia terminal (mismo grupo de procesos / consola) y el envoltorio solo lo
  ignora — **reenviarlo lo duplicaría**, y dos Ctrl+C seguidos cierran Claude Code—; sin terminal se
  reenvía. `SIGTERM` y `SIGHUP` se pasan al hijo. Los manejadores se quitan al salir el hijo, para que
  Ctrl+C en las preguntas del cierre funcione como siempre. **Vía `cmd` en Windows:** el hijo es
  `cmd.exe` y el agente su nieto, así que `child.kill` mataría `cmd.exe` y dejaría vivo al agente; ahí se
  usa `taskkill /pid <pid> /t` (el árbol entero, sin `/f`) y, si a los 2 s sigue vivo, `taskkill … /t /f`.
  **Límite:** `taskkill` sin `/f` rara vez cierra un programa de consola, así que en la práctica acaba en
  el `/f`; y en Windows estas señales casi no llegan (`SIGTERM` no existe, `SIGHUP` es el cierre de la
  consola, que ya mata a todos sus procesos). **Sin test** (no se puede enviar una señal a un proceso en
  Windows sin matarlo).
- **Cierre al salir el hijo** (`closeRunBatch`). Se relee el disco (sin pull: lo que hizo el agente está en
  local). Para cada tarea de la tanda que siga `running`/`waiting`: **con TTY** (stdin y stdout) pregunta,
  tarea por tarea, `[d]one / [i]nterrupted / [f]ailed` (Enter = interrumpida). `done` exige un resumen de
  una línea —sin él queda `interrupted`— y se guarda como informe seguido de una línea en cursiva que dice
  que la cerró el usuario desde `noteflow run` (en el idioma de la app), aplicando el `onFinish` de la tarea
  (`finishAgentTask`, lo mismo que `task finish`: `done` + casilla, o `review`). `failed` pide un motivo
  (por defecto, «el agente salió sin cerrar la tarea»). **Sin TTY → `interrupted`.** Las que siguen `queued`
  sin empezar se quedan `queued`. Tras las preguntas se **vuelve a leer** el disco antes de escribir (pueden
  haber pasado minutos). Imprime el resumen (id, estado, texto) y la línea de sync. Las preguntas usan **un
  solo `readline`** para todo el diálogo (`openLineAsker`): uno nuevo por pregunta pierde las líneas que un
  pipe ya entregó. `NOTEFLOW_RUN_ASSUME_TTY=1` fuerza el diálogo sin TTY, **solo para los tests**.
- **Quién escribe `interrupted`: solo este cierre.** Ningún comando `task` lo escribe; la app tampoco.
- **Código de salida:** el del hijo (128 + nº de señal si murió por una; 1 si no se pudo lanzar o por
  cualquier error previo).
- **Ajustes** (`settings.json` → `agentTasks`, locales): `agent` y `agentCommand`, ver `note-format.md`.
  La app los escribe desde Ajustes → Agent tasks → **Run with** (`.agents/context/agent-tasks/run.md` § "Tareas con agentes: ejecutar").
- **El agente no hereda `ELECTRON_RUN_AS_NODE`** (v2.18.1, `agentChildEnv`): cuando la app lanza este
  CLI lo hace con su propio binario de Electron y esa variable; un agente que la heredara arrancaría como
  Node a secas todo programa Electron que lance (un `npm run dev` de este mismo repo, un editor).
- **Decisiones donde el encargo era ambiguo:** `task next` también hace pull (era «valóralo»); `--dry-run`
  no hace pull; el ejecutable se comprueba antes de reclamar además de deshacer la reclamación si el
  lanzamiento falla; la línea de `noteflow pull` solo sale con varias tareas; el cierre relee el disco y no
  hace pull; `--prompt-file` y `--context-file` son excluyentes en todos los casos (el contexto se añade a
  la plantilla del CLI; un `--prompt-file` ya trae lo que quiera).
- **El `CliExit` dentro del pull previo es defensivo.** Hoy ningún pull llega a `exit()`: fallan con
  `throw` — también el caso «cuenta E2EE sin terminal» (`getCliDek` lanza `This account uses private
  (e2ee) encryption…`), que acaba en el aviso de una línea. `agentPullFirst` restaura `process.exitCode`
  por si alguno llegara a hacerlo; se prueba con el segundo parámetro de `agentPullFirst` (un pull
  inyectado, **solo para tests**) y `cliExit`.
- **Sin probar:** un agente real, y por tanto el paso de Ctrl+C, el diálogo en una TTY de verdad (se prueba
  por pipe con el gancho de test) y los latidos contra un backend real.
- Tests: `tests/cli/agentRun.test.ts` con el agente falso `tests/cli/fixtures/fake-agent.cjs` (un script
  Node que registra lo que recibe y, a petición, hace de agente con `noteflow task`): paridad del prompt,
  presets y resolución del agente, `unwrapNpmShim`, `findExecutable`, `--dry-run` en sus variantes, tanda
  completa, agente que sale sin cerrar, diálogo de cierre, ejecutable inexistente y lanzamiento fallido
  (reclamación deshecha), `--prompt-file` con el `task start` del prompt de la app, `--context-file`
  (paridad del marcador con `agentContextDelimiters` de la app sorteo a sorteo, aleatoriedad, el final del
  prompt línea a línea contra `buildAgentPrompt`, en seco y real), el modo sin tareas (verbatim, sin
  reclamar, sin latido ni preguntas, código de salida), el prompt que empieza por guion, latido local y
  sincronizado, shim de npm y `.cmd` genérico en Windows (en una carpeta con espacios, paréntesis y `&`),
  los metacaracteres de `cmd` en argumentos de plantilla y el rechazo de `%` `!` `^`, `{promptFile}`,
  código de salida, **concurrencia** (latido de 5 ms contra 60 `report` y un `finish`
  del agente falso: ninguno pisado, bloque final `done` con `finishedAt` e informe — el mismo escenario
  contra el código anterior pisaba reports; y dos procesos `report`/`finish` simultáneos sobre dos tareas
  de la misma nota), el lock (ocupado por un proceso vivo → falla sin escribir; caducado por antigüedad o
  por pid muerto → se toma; no quedan locks ni temporales), el token del run (entorno heredado → falla;
  re-`start` legítimo → `agent.md` idéntico; la clave `run` pasa por el lector/escritor de la app),
  deshacer la reclamación de una tanda mixta, el límite en bytes, las líneas del push de un latido que van
  al resumen, y el pull previo de `start`/`next` contra un GitHub en memoria (el pull que falla, el
  que acaba en `exit()`) y contra una cuenta de Cloud E2EE sin terminal.
