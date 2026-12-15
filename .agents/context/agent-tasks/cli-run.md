# Tareas con agentes: `noteflow run`

- [`noteflow run` — el envoltorio que lanza el agente](#noteflow-run--el-envoltorio-que-lanza-el-agente)
- [Contrato y modos de prompt](#contrato-y-modos-de-prompt)
- [Flags que cambian el lanzamiento](#flags-que-cambian-el-lanzamiento)
- [Pasos, `--dry-run` y agente](#pasos---dry-run-y-agente)
- [El prompt y su paridad con la app](#el-prompt-y-su-paridad-con-la-app)
- [`task start` dentro de un run](#task-start-dentro-de-un-run)
- [Windows y los shims](#windows-y-los-shims)
- [Ejecutable inexistente y deshacer la reclamación](#ejecutable-inexistente-y-deshacer-la-reclamación)
- [Lock entre procesos y escritura atómica](#lock-entre-procesos-y-escritura-atómica)
- [Latido, señales y cierre](#latido-señales-y-cierre)
- [Otras reglas y tests](#otras-reglas-y-tests)

## `noteflow run` — el envoltorio que lanza el agente

Sección "noteflow run" de `cli/noteflow.js` (`cmdRun`; ayuda: `noteflow help run`). Lo ejecuta **el
usuario**, o la app abriendo una terminal con él (`.agents/context/agent-tasks/run.md` § "Modo
terminal"), **dentro de la carpeta del proyecto**; no es un comando para que un agente se lance a
sí mismo. Con `--unattended` es lo que lanza un anfitrión para otro dispositivo, sin diálogo final; eso,
`task request` y `devices` están en `.agents/context/agent-tasks/remote.md`. Los comandos `task` que usa
el agente: `.agents/context/agent-tasks/cli-task.md`.

## Contrato y modos de prompt

`noteflow run <id> [<id>…]`, `noteflow run "<nota>" ["<sección>"]` (las tareas `queued` sin marcar ni
aceptadas, en orden de documento; ninguna → exit 1, `no_queued_tasks`) o, **sin tareas**, `noteflow run --prompt-file
<ruta>`. Palabras con forma de id (5 `[a-z0-9]`) son ids si la primera es una tarea conocida, si hay más
de dos o si ninguna nota se llama así (una nota puede llamarse `ideas`). `--json` solo con `--dry-run`.
**No hay `--force`**: una tarea que otro lleva con señal reciente hace fallar el run como a `task start`.

| Modo | Invocación | Qué recibe el agente | Seguimiento |
|---|---|---|---|
| **Plantilla del CLI** (el que usa la app: ids + `--context-file`) | `run <ids o nota> [--context-file f]` | Intro, nota/sección, aviso de «ya empezada» + encargo, cómo empezar las siguientes y, con `--context-file`, el contexto citado al final | Reclama, latido, cierre |
| **`--prompt-file` con tareas** | `run <ids o nota> --prompt-file f` | El fichero tal cual (CRLF normalizado, final recortado) + aviso + encargo. Sin reglas: las trae el fichero | Sí |
| **`--prompt-file` sin tareas** | `run --prompt-file f` | El fichero y nada más (verbatim) | **No**: no reclama, no hace pull, sin latido, sin cierre, sin `NOTEFLOW_RUN_TASKS`. Exit code del hijo |

Errores de uso (exit 1, nada hecho): `--prompt-file` y `--context-file` juntos (excluyentes siempre: un
`--prompt-file` ya trae lo que quiera); `--context-file` u `--on-finish` sin tareas; nada de nada. El modo
sin tareas es el «Ejecutar» de la app sobre una selección sin tareas.

## Flags que cambian el lanzamiento

### `--context-file`

El texto que el usuario seleccionó y no es tarea. Va **al final** del prompt de la plantilla, citado
**exactamente como en el prompt de la app**: la frase `contextLabel`, `<noteflow-context-XXXXXX>`, el texto
(LF, indentación intacta) y el cierre. `XXXXXX` son 6 caracteres **aleatorios por prompt**
(`randomBytes`), re-sorteados mientras el texto los contenga: `agentContextDelimiters` del CLI es espejo
del de `src/lib/agentPrompt.ts`, sorteo a sorteo (el test lo compara con el mismo generador). **Nunca un
delimitador fijo o predecible**: un texto escrito de antemano no puede contener su cierre ni hacerse pasar
por instrucciones. Un contexto en blanco es `file_empty`.

### `--parallel`

Varias tareas a la vez, un subagente por tarea (la app lo pasa con *In parallel* y 2+ tareas). Con una
tarea se ignora (con `run "<nota>"` el número no se sabe de antemano); sin tareas es error de uso.

- **El claim no graba `batch` y borra el que hubiera**: ningún `finish` de un subagente dice `Next:` con la
  tarea de otro. La primera queda `running` por el envoltorio, las demás `queued` con la marca
  `accepted`, todas en `NOTEFLOW_RUN_TASKS`. El `task accept` del prompt es inocuo aquí: la reescribe igual.
- **Cada subagente empieza la suya con `task start <id>`**: la primera entra por la rama `ownRun` y solo
  reimprime; las demás se reclaman desde `queued` y se llevan el token del run y su `agent`.
- El latido y el cierre cubren **todas** las ids del run (`claim.ids`, no la `batch` del bloque).
- El prompt (`buildParallelRunPrompt`) es línea a línea el de la app en paralelo (claves del modo paralelo
  en `AGENT_RUN_PROMPT_TEXT`), sin aviso de «ya empezada» ni encargo. Con `agentTasks.commit` activo, el
  comando de arranque lleva `--parallel` y el bloque acaba con `parallelCommit`, como la app
  (`.agents/context/agent-tasks/send.md` § "Commit en paralelo"; la regla del encargo, en
  `.agents/context/agent-tasks/cli-task.md` § "Tanda, `onFinish` y briefing").

### `--model` y `--effort`

La app los pasa desde Ajustes → Agent tasks (*Model* con un preset que lo admite; *Effort* solo con Claude
Code), con o sin tareas.

- `withRunModel` / `withRunEffort` meten el flag y el valor **justo detrás del comando, como argumentos
  propios** (nunca dentro de una línea; por un `.cmd` pasan por `winCmdArg`); `--effort` va detrás de
  `--model` si lo hay. Flags por preset en `AGENT_RUN_MODEL_FLAGS` / `AGENT_RUN_EFFORT_FLAGS`, cada uno
  comprobado contra la referencia de su CLI (comentario junto a los presets).
- `--model`: OpenCode no lo admite (su sesión interactiva no tiene flag de modelo) ni un comando propio
  (lleva sus argumentos en la plantilla): error de uso, como un nombre que no cumpla `AGENT_MODEL_RE` (la
  regla de la app). `--effort`: lista cerrada `AGENT_EFFORT_LEVELS` (la de la app), solo preset `claude`.
- Sin ellos, el comando del agente es idéntico al de siempre (test).
- **Se graban en las tareas del run**: `model`/`effort` del bloque de la primera, y `NOTEFLOW_RUN_MODEL` /
  `NOTEFLOW_RUN_EFFORT` en el entorno del agente para que el `task start` que haga dentro del run los grabe
  también. Cualquier `start` fuera del run los borra con `agent` y `run`. El CLI **no** lee
  `agentTasks.models` ni `agentTasks.efforts` de `settings.json`: son de la app, como `batchMode`.

### Prompt que empieza por guion

Un prompt cuyo primer carácter no blanco es `-` podría leerse como opción del CLI del agente. `dashSafePrompt`
antepone una línea neutra («Your instructions follow.» / «Estas son tus instrucciones.») y una línea en
blanco; `promptGuarded: true` en el JSON. En la práctica solo afecta a `--prompt-file` y es la **única**
excepción al verbatim del modo sin tareas. Decisión: `.agents/decisions/cli-run-dash-prompt.md`.

## Pasos, `--dry-run` y agente

**Pasos con tareas, en este orden:** validar flags y leer los ficheros → resolver el agente → pull
(`agentPullFirst`) → resolver ids → **comprobar que el ejecutable existe** → reclamar (`claimAgentTasks`,
la lógica de `task start`: la primera `running`, el resto `queued`, hechos git, `agent` = nombre del
agente) → construir el prompt → escribir y subir la reclamación → lanzar → latido → cierre. La reclamación
se confirma contra el remoto como la de `task start` (`.agents/context/agent-tasks/cli-task.md` § "La línea
y el bloque, una sola operación").

**`--dry-run`** hace todo hasta el prompt **en memoria** (`claimAgentTasks` solo toca `ctx`; nunca
`applyAgentWrite`) y **no hace pull**: no cambia nada. Falla igual que el real. El JSON (`--json`) lleva
`tracked`, ids, tareas, agente resuelto (`source`, `via`, `argv` con `{prompt}` como marcador),
`promptSource`, `contextSource`, `promptGuarded`, `model`, `effort`, `parallel` y el prompt; los errores,
`{ error, code }` (`agent_not_found`, `agent_invalid`, `no_queued_tasks`, `file_unreadable`,
`file_empty`, los de siempre y `usage`).

**Qué agente** (`resolveRunAgent`, pura): `--agent` > `agentTasks.agent` de `settings.json` > `claude`. El
valor es un **preset**, `custom` (la plantilla de `agentTasks.agentCommand`), una **plantilla** propia (si
contiene `{prompt}` o `{promptFile}`; se parte en palabras con `"comillas dobles"`, las `\` de Windows se
conservan) o un **comando a secas** (una sola palabra aunque tenga espacios, con el prompt como único
argumento). Una plantilla sin marcador recibe el prompt al final. **La sustitución se hace después de
partir**: el texto del prompt nunca se vuelve a trocear. Los ajustes `agent`/`agentCommand` los escribe la
app desde Ajustes → Agent tasks → *Run with*.

**Presets** (`AGENT_RUN_PRESETS`), cada uno comprobado contra la referencia del propio CLI. **Vuelve a
comprobarla antes de añadir o cambiar uno, no de memoria**:

| Preset | Se lanza | Fuente |
|---|---|---|
| `claude` (alias `claude-code`) | `claude "<prompt>"` | `code.claude.com/docs/en/cli-reference` (sesión interactiva con prompt inicial) |
| `codex` (alias `codex-cli`) | `codex "<prompt>"` | repo `openai/codex`, `codex-rs/tui/src/cli.rs` (posicional `PROMPT`); la página de referencia web no trae ese dato en texto |
| `gemini` (alias `gemini-cli`) | `gemini -i "<prompt>"` | `google-gemini/gemini-cli/docs/cli/cli-reference.md` (`--prompt-interactive`; `-p` es el no interactivo) |
| `opencode` | `opencode --prompt "<prompt>"` | `opencode --help` instalado (la web no lo recoge en texto) |

Solo se verificó la sintaxis: ningún preset se ha lanzado en una sesión real.

## El prompt y su paridad con la app

`buildRunPrompt`, pura. Dos orígenes:

- **Plantilla del CLI** en inglés y español (`AGENT_RUN_PROMPT_TEXT`, idioma con `uiLanguage()`): intro y
  nota/sección, el aviso de que **la primera tarea ya está empezada** con su encargo (`agentBriefing`),
  cómo empezar las siguientes y la línea de recuperación con `noteflow pull` (solo con varias tareas: con
  una no hay ningún `start` que pueda no encontrarla). **No lleva el bloque de reglas del prompt de la
  app**: el encargo ya trae las reglas con el id puesto (salían dos veces).
- **`--prompt-file`**: ese texto tal cual, seguido del mismo aviso + encargo.

**Paridad:** las claves que la app también tiene (`intro`, `taskTitled`, `source`, `startRecover`, las
`rule*`, los `ph*`, `contextLabel` y las del modo paralelo) llevan **el mismo texto** que
`src/i18n/{en,es}/editor.ts` → `agentTask.prompt`; `tests/cli/agentRun.test.ts` compara las cadenas y,
línea a línea, el prompt de `buildAgentPrompt` con el del CLI. **Al tocar una, toca las dos.** La primera
línea nombra las tareas por su texto abreviado (`agentPromptTitle` / `agentPromptTaskList`, espejo de
`src/lib/agentPrompt.ts`; regla en `.agents/context/agent-tasks/send.md` § "Título: la primera línea
nombra las tareas").

## `task start` dentro de un run

El prompt de la app dice «Empieza con: `noteflow task start <ids>`», pero el envoltorio ya reclamó la
tanda: ese `start` fallaría con «already running». Lo que identifica un run es un **token aleatorio** que
genera `cmdRun`, se guarda en el bloque de cada tarea que el run empieza (clave **`run`**) y baja al hijo en
`NOTEFLOW_RUN_ID` (junto a `NOTEFLOW_RUN_TASKS` y `NOTEFLOW_RUN_AGENT`).

- `claimAgentTasks` solo entra en la rama «es de mi run» si la tarea está `running`/`waiting` **y el token
  del entorno coincide con el del bloque**; entonces **reimprime el encargo sin escribir nada** (ni
  `startedAt`, ni `gitStartHead`, que perdería los commits del informe, ni `progress`, ni `agent`; el
  `agent.md` queda byte a byte igual, hay test). Solo para la primera tarea del comando; las siguientes de
  la tanda, aún `queued`, se reclaman con el `start` normal y heredan token y `agent`.
- **Las variables de entorno solas no abren nada:** con `NOTEFLOW_RUN_TASKS` heredadas de otro run o un
  token que no es el del bloque, el `start` falla como siempre.
- Un `start` ajeno al run borra `run`; `finish`, `fail` y el cierre también.

Decisión: `.agents/decisions/cli-run-token.md`.

### `task start` desde Claude Desktop

Con `CLAUDE_CODE_ENTRYPOINT=claude-desktop` y una `CLAUDE_CODE_HOST_SESSION_ID` que cumpla
`AGENT_DESKTOP_SESSION_RE` (la regla con la que Claude Desktop valida su enlace), `claimAgentTasks` graba
`desktopSession` en el bloque (`agentDesktopSession`, pura); cualquier otro `start` la borra. **Nunca con un
token de run en el entorno**: el agente de `noteflow run` corre en una terminal aunque el envoltorio
heredara las variables de una shell de Claude Desktop. Las variables las tiene el agente de Claude Desktop
y las heredan sus procesos y subagentes; la CLI de Claude Code en terminal no las trae. `report`/`ask` no
la tocan. Uso en la app: `.agents/context/agent-tasks/ui.md` § "Open in Claude".

## Windows y los shims

`findExecutable` → `planAgentLaunch`. Un `.cmd`/`.bat` **corta un argumento en su primer salto de línea**,
y el prompt tiene muchas líneas. Se resuelve el ejecutable real en `PATH` con `PATHEXT` (solo
`.com`/`.exe`/`.bat`/`.cmd`; nunca el script `sh` sin extensión que npm deja junto al `.cmd`, ni el
directorio actual) y según lo que sea (`via`):

- **`direct`**: un programa de verdad; `spawn` sin shell, el prompt como **un** argumento.
- **`node-shim` / `exe-shim`** (`unwrapNpmShim`): si el `.cmd` es **exactamente** una de las dos formas que
  escribe `cmd-shim` y el destino existe, se lanza el destino (`node` + script, o el `.exe`) y el prompt
  llega entero. Cualquier variante (flags de node, un script a mano) va por la vía `cmd`.
- **`cmd`**: cualquier otro `.cmd`/`.bat` pasa por `cmd.exe`, así que el prompt se escribe en un **fichero
  temporal** y el agente recibe **una sola línea** (en ASCII a propósito) que le dice que lo lea. Los
  argumentos se escapan con el algoritmo de `cross-spawn` para shims (`winCmdArg`) y se lanza `cmd.exe /d
  /s /c "…"` con `windowsVerbatimArguments`. **Es el único sitio donde se construye una línea de shell**,
  solo con texto escapado y sin saltos de línea. **`%`, `!` y `^` se rechazan en esta vía**
  (`cmdRouteProblem`, antes de reclamar: exit 1, `agent_invalid`, pidiendo apuntar al `.exe`). Decisión:
  `.agents/decisions/cli-run-cmd-metachars.md`.
- La misma vía de fichero se usa en cualquier sistema si el prompt supera `AGENT_RUN_MAX_ARG`, medido en
  **bytes UTF-8** (`CreateProcess` admite 32 767 caracteres en Windows). Un agente que solo pueda leer
  dentro de su carpeta de trabajo tendrá que pedir permiso para ese fichero.
- En macOS/Linux, `spawn` sin shell con el argumento tal cual.
- **Fichero temporal** (`runPromptFile`): `mkdtemp` en `os.tmpdir()` (o en el dir de ajustes si cayera
  dentro del directorio de notas), modo `0600`, solo si hace falta, y borrado al salir el hijo. **Puede
  quedarse en `%TEMP%`** (`noteflow-run-XXXXXX/prompt.md`) si el envoltorio muere sin pasar por ahí (un
  `kill -9`, el cierre de la consola).

## Ejecutable inexistente y deshacer la reclamación

El ejecutable se comprueba **antes de reclamar**: exit 1 diciendo qué buscó y cómo elegir otro, sin haber
escrito nada. Si aun así el lanzamiento falla después (no es un programa, permisos…), `unclaimRunBatch`
**deshace la reclamación de toda la tanda dejándola exactamente como estaba**: `snapshotRunBatch` guarda,
bajo los locks y justo antes de reclamar, el estado y el bloque entero de cada tarea, y se restauran la
línea (una tarea `failed`/`interrupted`/`review` vuelve a serlo, no a `queued`) y el bloque (sin `batch`
ni `run` de este run). Una tarea que alguien cambió desde la reclamación se deja como esté. **Para las que
solo aceptó, la línea no basta:** la de una que otro agente aceptó entretanto también dice `queued`. Solo se
restauran si su clave `accepted` es, al pie de la letra, la que puso este claim o la que tenían antes (o
ninguna, si el usuario la quitó); con otra marca la tarea es de ese otro agente y se queda entera. Solo `updated`
de la nota no vuelve atrás (se sella otra vez para que el sync lleve la restauración).

## Lock entre procesos y escritura atómica

El agente (sus comandos `noteflow task`), el latido del run que lo lanzó y otros agentes sobre la misma
nota escriben **los mismos ficheros a la vez**. Sin lock, el más lento reescribía `agent.md` desde una foto
vieja: se reprodujeron `report` pisados y un `finish` con exit 0 cuyo bloque quedó `running` y sin informe.

### Contrato del lock (CLI y app)

`withAgentTaskLock`; la app lo implementa en `electron/agentLock.ts`, con un test de interoperabilidad
contra las funciones del CLI en disco real.

- **Ruta:** `<dir de ajustes del CLI>/agent-locks/<encodeURIComponent(carpeta de la nota)>.lock`, con
  `getSettingsDir()`: `%APPDATA%\noteflow` en Windows, `$XDG_CONFIG_HOME/noteflow` o `~/.config/noteflow`
  en el resto, **también en macOS**. **Fuera del directorio de notas** a propósito: ningún sync, watcher ni
  escritura de nota lo ve. La app usa esa misma ruta (`agentLockDirFor`), no su `userData`, también con
  `npm run dev`.
- **Tomarlo:** crear el fichero en exclusiva (`wx`, con `mkdir -p` antes). Contenido: una línea JSON
  `{ pid, host, at, token }`.
- **Caducidad:** `at` de hace más de `AGENT_LOCK_STALE_MS` (60 s; si el JSON aún no se lee, el `mtime`), o
  mismo `host` y ningún proceso con ese `pid` (`ESRCH`; `EPERM` cuenta como vivo). Uno caducado se borra
  solo si su contenido sigue siendo el que se juzgó.
- **Esperar:** CLI, cada 25 ms hasta `AGENT_LOCK_WAIT_MS` (10 s) y luego falla sin escribir, nombrando el
  pid y la ruta. Si `agent-locks/` no se puede crear, falla **al momento** diciéndolo, en vez de culpar a
  otro comando. El **latido no espera** (se salta); el mantenimiento de huérfanos espera 2 s y si no deja el
  fichero como estaba.
- **Soltarlo:** borrar el fichero solo si su `token` sigue siendo el propio.
- **Varias carpetas:** en orden alfabético (sin interbloqueos). Reentrante dentro del proceso del CLI.
- **Nada de `await` con el lock tomado, ni nada lento:** la sección crítica es síncrona. El sync va
  **después** de soltarlo y el `git` de `start`/`finish`/cierre **antes** de tomarlo (los hechos se
  aplican bajo el lock solo si el bloque sigue apuntando al mismo `gitStartHead`).

**Diferencias de la app, a propósito:** espera asíncrona y corta (`AGENT_LOCK_APP_WAIT_MS`, 2 s; main nunca
se bloquea); lock ocupado = `{ ok: false, busy: true }` sin escribir, y `agentTasksStore` reintenta una vez
(`retryWhenBusy`); no es reentrante ni bloquea varias carpetas. La toma alrededor de todas sus escrituras
de `agent.md` (`withAgentNoteLock` en `main.ts`) y en sus pulls (si está ocupado, deja la carpeta para el
siguiente ciclo).

### Quién lo toma

- Todos los comandos `task` que escriben y la reclamación, cierre y deshacer de `run`, por
  **`agentTransaction(pickDirs, work)`**: una lectura sin lock dice qué carpetas se van a escribir, se
  toman sus locks, **esas carpetas se releen** y el cambio se hace sobre esa foto fresca. Si el cambio
  tocara una carpeta no bloqueada, error sin escribir. También el latido y el mantenimiento de huérfanos.
  `list`/`show` solo leen.
- Los demás comandos que escriben (`noteTransaction`), la lectura para subir (`snapNote`), el asiento tras
  subir (`settleNoteWrite`) y los pulls (`.agents/context/sync.md` § "Coordinación de la app y el CLI en el
  mismo equipo").
- **Lo que no cubre:** las secciones que guarda el editor de la app (las protege su guardado condicionado,
  `.agents/context/desktop/navigation.md` § "Guardado condicionado de notas sin cifrar"; un `task` lo
  detecta al comprobar que la línea sigue igual) y dos máquinas distintas (eso es del sync).

### Escritura atómica

`writeFileAtomic`: temporal **en la misma carpeta** y rename encima, así que un lector ve el fichero viejo o
el nuevo, nunca vacío. El temporal se llama `.<fichero>.<pid>.<aleatorio>.tmp` y **no acaba en `.md`**:
ningún enumerador de `<carpeta>/*.md` lo toma por sección ni lo sube. En Windows el `rename` se reintenta
mientras un lector tenga el fichero abierto, y `readAgentBlocks` reintenta una lectura que choque con ese
instante en vez de devolver «sin bloques». Todas las escrituras de nota del CLI van por aquí
(`landNoteTexts`); un temporal huérfano lo quita la siguiente escritura de esa carpeta (`removeLeftTemps`).

## Latido, señales y cierre

### Latido

`startRunHeartbeat`: mientras el hijo vive, las tareas `running`/`waiting` de la tanda reciben un
`lastSignal` nuevo. **Un latido nunca trabaja con una foto propia**: para cada nota toma su lock (sin
esperar), lee `agent.md` como está en ese instante y cambia **solo `lastSignal`** de los bloques que ahí
siguen `running`/`waiting`; no toca estado, progreso, informe ni la línea.

- Cada intervalo local, solo `agent.md` en local. Cada intervalo de sync (el doble), además se sincroniza
  como una escritura del CLI: sube `agent.md` y un `note.md` con **solo la línea `updated:`** sellada (el
  pull de GitHub del móvil aún decide alguna carpeta por `updated`), que en disco solo cambia una vez
  arriba; ninguno queda pendiente. Sin sync propio del CLI, lo sube la app. Motivo de los dos ritmos: que
  los otros dispositivos no vean «sin señal» sin llenar el sync ni el historial de versiones. Los
  intervalos se recortan por debajo de `staleMinutes`.
- **No imprime nada mientras el agente tiene la pantalla**, pero no se traga lo que diga el push: sus
  líneas (sin repetir y sin los `Synced to …`) salen en el resumen final del run. Nunca lanza, y si un
  push llegara a `exit()` restaura `process.exitCode`.
- `NOTEFLOW_RUN_HEARTBEAT_MS` y `NOTEFLOW_RUN_HEARTBEAT_SYNC_MS` existen solo para los tests.

### Señales

`superviseAgent`, `stopAgent`. El envoltorio no muere antes que el hijo. Con terminal, Ctrl+C llega al
hijo por la propia terminal y el envoltorio solo lo ignora: **reenviarlo lo duplicaría**, y dos Ctrl+C
seguidos cierran Claude Code. Sin terminal se reenvía. `SIGTERM` y `SIGHUP` se pasan al hijo. Los
manejadores se quitan al salir el hijo. **Vía `cmd` en Windows:** el agente es nieto de `cmd.exe`, así que
`child.kill` lo dejaría vivo; se usa `taskkill /pid <pid> /t` y, a los 2 s, `/t /f`. Sin test (en Windows
no se puede enviar una señal sin matar el proceso).

### Cierre al salir el hijo

`closeRunBatch`: relee el disco (sin pull: lo que hizo el agente está en local). Para cada tarea que siga
`running`/`waiting`, **con TTY** pregunta `[d]one / [i]nterrupted / [f]ailed` (Enter = interrumpida);
`done` exige un resumen de una línea y aplica el `onFinish` de la tarea (`finishAgentTask`, lo mismo que
`task finish`); `failed` pide un motivo. **Sin TTY → `interrupted`.** Las que siguen `queued` se quedan, sin
la marca `accepted` que lleve el token **de este run** (también si no quedó ninguna abierta): nadie las tiene.
Tras las preguntas se **vuelve a leer** el disco antes de escribir. Las preguntas usan **un solo
`readline`** para todo el diálogo (`openLineAsker`): uno por pregunta pierde lo que un pipe ya entregó.
`NOTEFLOW_RUN_ASSUME_TTY=1` fuerza el diálogo, solo para tests. **Solo este cierre escribe `interrupted`.**

## Otras reglas y tests

- **Código de salida:** el del hijo (128 + nº de señal si murió por una; 1 si no se pudo lanzar o por un
  error previo).
- **El agente no hereda `ELECTRON_RUN_AS_NODE`** (`agentChildEnv`): la app lanza este CLI con su binario de
  Electron y esa variable; un agente que la heredara arrancaría como Node a secas todo programa Electron que
  lance (un `npm run dev` de este repo, un editor).
- **Decisiones donde el encargo original era ambiguo:** `task next` también hace pull; `--dry-run` no hace
  pull; el ejecutable se comprueba antes de reclamar y además se deshace la reclamación si el lanzamiento
  falla; el cierre relee el disco y no hace pull.
- **El `CliExit` dentro del pull previo es defensivo:** hoy ningún pull llega a `exit()` (también la cuenta
  E2EE sin terminal lanza y acaba en el aviso de una línea). Se prueba con el pull inyectado de
  `agentPullFirst`, solo para tests.
- **Sin probar:** un agente real, y por tanto el paso de Ctrl+C, el diálogo en una TTY de verdad (se prueba
  por pipe) y los latidos contra un backend real.

Tests: `tests/cli/agentRun.test.ts` con el agente falso `tests/cli/fixtures/fake-agent.cjs` (registra lo
que recibe y, a petición, hace de agente con `noteflow task`): paridad del prompt y del contexto con la
app, presets, shims y `.cmd` en Windows (en una carpeta con espacios, paréntesis y `&`), rechazo de `%`
`!` `^`, modo sin tareas, latido, cierre, reclamación deshecha, token del run, límite en bytes, pull previo
contra GitHub en memoria y Cloud E2EE, y **concurrencia** (latido de 5 ms contra `report`/`finish` del
agente falso, y dos procesos sobre dos tareas de la misma nota) con el lock (ocupado, caducado por
antigüedad o por pid muerto).
