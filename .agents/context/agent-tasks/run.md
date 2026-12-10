# Tareas con agentes: ejecutar desde la app

## Tareas con agentes: ejecutar (botón Run, terminal o app de escritorio)

Fase 4b (2026-11-20), la última de código. Junto a cada *Copy prompt* (barra de cola, píldora de
selección, menú del informe) hay **Run**, que lanza un agente sobre esas tareas. Mismas reglas que copiar:
solo con la función activada, nunca en notas cifradas ni vinculadas, y `agentCanSend` decide qué tarea se
puede enviar. Piezas: **`electron/agentRun.ts`** (lógica pura de main: validación de lo que manda el
renderer, argumentos de `noteflow run`, script lanzador, elección de terminal, enlace), **`electron/agentRunIo.ts`**
(disco, procesos, portapapeles, diálogo; lo llaman los handlers `agent-run:*` de `main.ts`),
**`electron/systemNode.ts`** (pura: localizar el Node.js del equipo — abajo, "Con qué se ejecuta el CLI"),
**`src/lib/agentRun.ts`** (reglas puras del renderer), `useAgentTask.ts` (`prepareAgentRun`,
`runAgentTasks`, `agentRunFeedback`, `useAgentRunVisible`) y `agentTasksStore` (`runTerminal`,
`folders`). IPC y claves de `settings.json`: `architecture.md`.

- **Qué lanza** (Ajustes → Agent tasks → **Run with**, un `<select>` con dos grupos; `RunRows`
  en `Settings/AgentsPanel.tsx`): *Terminal* — Claude Code, Codex, Gemini CLI, OpenCode, *Custom command*
  (campo con `{prompt}` / `{promptFile}`) — o *Desktop app* — Claude Desktop, Codex, OpenCode, *Custom link*
  (campo con `{prompt}` / `{folder}`). Se guarda en `agentTasks`: `launch` (`terminal` |
  `claude-desktop` | `codex-app` | `opencode-app` | `custom-url`), `agent` (`claude` | `codex` | `gemini` | `opencode` |
  `custom`: **la clave que ya lee `noteflow run`**), `agentCommand` (también la lee el CLI) y `agentUrl`.
  Por defecto: terminal + `claude`.
  - **Saneador** (`sanitizeAgentTaskSettings`, los dos espejos): `launch` desconocido → `terminal`; `agent`
    acepta los alias del CLI (`claude-code`…); un `agent` que no es preset (el CLI admite ahí un comando o
    plantilla escritos a mano) se enseña como `custom`, con ese texto como comando si `agentCommand` está
    vacío; las plantillas quedan en una línea, sin caracteres de control y ≤ 2000.
  - **`patchAgentTaskSettings` solo escribe las claves de lanzamiento que el patch nombra.** Antes
    reescribía el objeto saneado entero: cambiar cualquier otra opción habría convertido un `agent`
    escrito a mano en `custom`. Las demás claves (`folders`, las de un build más nuevo) se conservan.
  - El enlace personalizado se comprueba al escribirlo (`agent-run:check-url`: la misma función que valida
    antes de abrir) y el campo avisa si no se puede abrir.
- **Modelo con el que arranca el agente** (2026-11-21; `agentTasks.models: { claude?, codex?, gemini? }`,
  uno **por agente** porque los nombres no son intercambiables; ausente = el predeterminado del propio
  agente). Fila **Model** bajo *Run with* (`ModelRow` en `Settings/AgentsPanel.tsx`): campo de texto con
  sugerencias (`<datalist>` con `value` = id y `label` legible) de **`AGENT_MODEL_CHOICES`** en
  `src/lib/agentRun.ts` — el único sitio de la lista, con un aviso de revisarla cuando salgan modelos
  nuevos (y un paso del checklist de release que lo recuerda: `release.md`, paso 0). Para Claude Code, en este orden: los alias `opus` / `sonnet` / `haiku` (*Opus (latest)*…:
  Claude Code los resuelve al arrancar, así que siguen solos al modelo más nuevo) y las versiones fijas
  `claude-opus-5-5` / `claude-sonnet-5-5` / `claude-haiku-5-5` / `claude-fable-5-2` (*Opus 5.5*…, ids
  actuales de la familia Claude 5). Codex y Gemini CLI ninguna — nombran sus modelos por versión y
  cambian demasiado. Placeholder *Agent's default*, se escribe al salir / Enter. Un nombre que `--model`
  rechazaría se queda en el campo con aviso y **nunca se escribe** (`agentModelInput`).
  - **Solo aplica a Run en terminal con un preset que admite modelo** (`agentModelPreset` /
    `agentRunModel`): con app de escritorio la fila no sale (los enlaces `claude://` / `codex://` / `opencode://` no llevan
    modelo); **con *Custom command* tampoco** — la plantilla del comando ya lleva los argumentos que el
    usuario quiera, y un marcador `{model}` no encaja limpio (vacío dejaría un `--model` colgando; la app no
    tiene dónde guardar el modelo de un comando propio, y lo aprobado es el texto exacto del comando); **ni
    con OpenCode**: su sesión interactiva no tiene flag de modelo (`opencode --help`, v2.3.2: solo
    `opencode run` / `opencode mini` lo admiten).
  - **Saneador** (`sanitizeAgentModels` dentro de `sanitizeAgentTaskSettings`, los dos espejos): solo las
    claves `claude` / `codex` / `gemini` (propias, no heredadas), valor recortado que cumpla
    `AGENT_MODEL_RE` = `^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,99}$` (sin espacios, comillas, `%`, `!`, `^`:
    un argumento que cruza un `.cmd` sin cambiar); lo demás se descarta. `patchAgentTaskSettings` **fusiona
    por agente** (`{ models: { claude: 'opus' } }` no toca los otros; `''` vuelve al predeterminado) y solo
    escribe `models` cuando el patch lo nombra, como `batchMode`.
  - Main lo pasa como `--model <m>` (abajo, "Argumentos"); el CLI lo convierte en el flag de cada agente
    y lo graba en el bloque de cada tarea del run (`model`, opcional: `note-format.md`). La cabecera del
    informe lo enseña con su agente (`agentRanWith`): una versión fija por su nombre legible
    (`… tokens · ≈ … · claude (Opus 5.5)`, solo ya terminada; `agentModelShown`); un alias u otro texto tal cual
    (`claude (opus)`: el alias nombra lo que resolvió aquel día, no se «traduce»).
- **Esfuerzo de Claude Code** (2026-11-21; `agentTasks.efforts: { claude? }`, por agente como `models`
  por si mañana otro agente lo admite; ausente = el predeterminado del agente). Fila **Effort** bajo
  *Model* (`EffortRow` en `Settings/AgentsPanel.tsx`): un `<select>` (*Default* + los cinco niveles), escrito al
  cambiar. **Solo con Claude Code en terminal** (`agentEffortPreset` / `agentRunEffort`): es el único
  agente con un flag comprobado (`claude --help`: «`--effort <level>` Effort level for the current
  session (low, medium, high, xhigh, max)»); Codex, Gemini CLI y OpenCode no (de Codex no se usa nada sin
  verificar).
  - **Saneador** (`sanitizeAgentEfforts`, los dos espejos): solo la clave `claude` (propia), y solo un
    valor **exactamente** de `AGENT_EFFORT_LEVELS` = `low | medium | high | xhigh | max` (`isAgentEffort`;
    ni mayúsculas ni espacios); lo demás se descarta. El patch **fusiona por agente** y `''` lo quita
    (`agentEffortPatch` en `src/lib/agentRun.ts` construye ese patch); solo se escribe en `settings.json`
    si el patch nombra `efforts`.
  - Main lo pasa como `--effort <nivel>` detrás de `--model` (abajo, "Argumentos"); el CLI lo pone detrás
    del `--model` de Claude Code y lo graba en el bloque (`effort`, opcional). El informe:
    `claude (Opus 5.5 · high effort)`, solo ya terminada (*esfuerzo alto* en español; `agentFacts.effort`,
    solo un nivel conocido). Sin esfuerzo configurado, todo es idéntico a antes (test).
- **Carpeta del proyecto por nota**, local a este equipo: `agentTasks.folders: { [noteId]: ruta }`. Al
  pulsar Run sin carpeta —o con una que ya no existe— el preflight abre el diálogo nativo, se recuerda y
  la ejecución sigue; **si se cancela, no pasa nada** — por eso `prepareAgentRun` va **antes** de encolar
  o devolver a la cola ninguna tarea (píldora y menú del informe). Se ve y se
  cambia/quita en el popover de la barra: plegada, la píldora lo abre con recuentos + acciones + carpeta;
  desplegada, el **▾** del botón *Run* abre el mismo popover con los ajustes de *Run* (qué abre, …), la
  fila de la carpeta (`AgentFolderRow`) y *Copy prompt*. La ruta se abrevia por el medio (`abbreviatePathMiddle`: el
  principio y las últimas carpetas que quepan) con la ruta completa en el tooltip; una carpeta
  desaparecida sale tachada y en aviso. Solo se pinta donde Run es posible.
- **Qué puede conseguir el renderer de main — la garantía real** (cabecera de `electron/agentRun.ts`):
  - Una petición de lanzamiento lleva `noteId`, ids de tarea y texto (`parseAgentTerminalRequest` /
    `parseAgentAppRequest`: ids contra `[a-z0-9]{5}`, sin repetir, ≤ 100; textos ≤ 1 M de caracteres).
    **Nunca un comando, una ruta ni un enlace.**
  - Los **presets son fijos** (`claude`, `codex`, `gemini`, `opencode`; `claude://`, `codex://`, `opencode://`) y no
    piden nada.
  - Un **comando o enlace personalizado** es texto de `settings.json`, y **el renderer sí puede escribir
    ese texto** (`agent-tasks:set-settings`: Ajustes es una página). Por eso **solo se lanza tras la
    aprobación del usuario en un diálogo NATIVO** (`dialog.showMessageBox` de main: la página no lo
    pinta, no lo pulsa ni lo salta) que enseña **el texto literal completo**; botón por defecto y `Esc` =
    *Cancelar*. La aprobación es `sha256(tipo + "\n" + texto exacto)` en **`agentTasks.approved`**
    (lista, máx. 50). **Cambiar la plantilla invalida la aprobación** (otro hash); volver al texto
    aprobado no vuelve a preguntar.
  - **`approved` y `folders` no son escribibles desde el renderer:** `patchAgentTaskSettings` solo copia
    del patch las claves que conoce, y no hay ningún IPC genérico de escritura de `settings.json`
    (revisado: cada handler `settings:*` / `*:set-*` escribe su propia clave). La carpeta de una nota
    solo la fija el diálogo nativo de carpetas.
  - **Lo que se lanza es el texto que se juzgó** (`authorizeAgentLaunch` lo decide antes de abrir ningún
    diálogo y lo devuelve en el `grant`): un cambio de `settings.json` con el diálogo abierto, o entre
    la aprobación y el arranque del CLI, no se cuela. Para eso el comando personalizado viaja **siempre**
    como valor de `--agent` (nunca `--agent custom`, que haría al CLI releer el fichero).
  - Un comando o enlace personalizado **vacío** no es «no válido» sino que **falta**: `agent_missing` /
    `url_missing` (*The agent command is missing. Write it in Settings → Agent tasks*), antes de cualquier diálogo.
  - Main **se niega a lanzar con la función apagada o para una nota cifrada** (`disabled`; la nota se
    mira en disco con `isNoteDirEncrypted`). La puerta ya no está solo en el renderer.
  - **Límite:** la aprobación protege de un renderer comprometido, no de otro proceso del usuario que
    escriba `settings.json` (ese ya puede ejecutar lo que quiera).
- **Validar → encolar** (`agent-run:preflight` → `preflight`; en el renderer, `prepareAgentRun`, lo
  primero que hace Run en los tres sitios, **antes de encolar o mover ninguna tarea**): la puerta
  (`authorizeAgentLaunch`: función activada, nota no cifrada, modo posible en esta build, **algo con qué
  ejecutar el CLI en la terminal** —en Windows, Node.js 18+; si no, `node_not_found` **antes de abrir
  ningún diálogo**—, carpeta —se pide aquí si falta—, comando/enlace personalizado bien formado y
  aprobado) y, en modo terminal, que el script lanzador se puede escribir para esas rutas y que **el agente está instalado**: un
  `noteflow run --prompt-file <tmp> --agent … --dry-run --json` **sin tareas** (un temporal que se borra
  al momento). Si algo falla o se cierra un diálogo (`canceled`), **la nota no se toca**: una tarea
  `failed` / `review` sigue siéndolo. Lo que no se puede saber antes —que la terminal se abra, que el SO
  acepte el enlace, que la escritura de la nota llegue a tiempo— puede fallar ya con las tareas en cola:
  no se deshace (deshacer una edición del editor desde fuera es peor), **se dice**: el aviso añade *The
  tasks stay queued* / *Las tareas quedan en cola* (`withTasksQueued`, en la píldora y en el informe; la
  barra no mueve tareas).
- **Modo terminal** (`agent-run:terminal` → `runInTerminal`; vuelve a pasar la puerta, sin diálogo de
  carpeta), en este orden:
  1. El renderer espera a que la nota esté escrita (`settleNoteWrites`, tope 10 s): el CLI lee las tareas
     de disco.
  2. Main escribe el contexto (o el prompt de solo texto) en `userData/tmp/agent-run-<hex>.{context,prompt}.md`
     (modo `0600`) — **nunca va en una línea de comandos**. Se borra a los 10 min (el CLI lo lee al
     arrancar) y, si la app se cerró antes, al siguiente arranque (`sweepTmp`; el script lanzador, que solo
     lleva rutas e ids y que `cmd` sigue leyendo hasta que acaba la sesión, a la semana).
  3. **Validación en seco**: `noteflow run <lo mismo> --dry-run --json` con `runCliCapture`
     (`cliConnect.ts`: el CLI empaquetado, cwd = la carpeta, tope 30 s), ejecutado por **el mismo
     programa que usará el script lanzador** (en Windows el `node.exe` del equipo, opción `node`; fuera,
     este Electron como Node): así el agente se resuelve igual en la validación y en la ejecución. No
     cambia nada. Un error con `code` (`agent_not_found`, `agent_invalid`, `no_queued_tasks`,
     `task_not_found`, `file_unreadable`…) vuelve a la UI **sin abrir nada** (`interpretAgentDryRun`).
     ⚠️ **Fuera de Windows `agent_not_found` no bloquea**: el `PATH` de una app gráfica es más pobre que
     el de la shell del usuario, así que se abre la terminal igualmente y es el CLI quien lo dice allí.
  4. Se escribe el **script lanzador** y se abre una **terminal externa** que lo ejecuta.
  - **Argumentos**: con tareas, `run <ids> [--context-file <tmp>] --on-finish <ajuste> [--parallel] [--model <m>] [--effort <e>] --agent <…>`
    (plantilla del CLI: seguimiento completo); sin tareas, `run --prompt-file <tmp> [--model <m>] [--effort <e>] --agent <…>` (el
    prompt de solo texto lo construye la app con `buildAgentPrompt`; sin seguimiento). **`--parallel`**
    (`agentRunCliArgs`) solo con **2+ tareas** y `batchMode: 'parallel'` **de los ajustes que main leyó en
    la puerta** (`grant.settings`): el renderer no lo manda, como no manda ningún argumento. **`--model`**,
    igual: `agentRunModel(grant.settings)` (terminal + preset que lo admite + modelo saneado para él) y
    `agentRunCliArgs` vuelve a comprobar `AGENT_MODEL_RE` antes de escribirlo. No pide aprobación nativa
    (no es un comando: el saneador es la garantía). Sin modelo, los argumentos son exactamente los de antes
    (test). **`--effort`** igual: `agentRunEffort(grant.settings)` (terminal + Claude Code + nivel saneado)
    y `agentRunCliArgs` vuelve a comprobarlo (`isAgentEffort`). El preflight (dry-run sin tareas para ver
    si el agente está instalado) no lleva ninguno de los dos.
  - **`--agent`** (`agentRunAgentArgs`): un preset va por su nombre; el comando personalizado va
    **siempre como valor del flag** (`agentCustomLaunch`: `agent: 'custom'` → `agentCommand`, con
    `{prompt}` añadido si no trae marcador para que signifique lo mismo que en el fichero; un `agent`
    escrito a mano que no es preset → ese texto tal cual, que es como lo lee el CLI). Así da igual que el
    CLI comparta o no `settings.json` con la app, y el texto queda fijado al aprobado.
  - **Con qué se ejecuta el CLI dentro de la terminal** (`cliRunnerFor` en `agentRunIo.ts`):
    - **Windows: con el `node.exe` del equipo, NO con el binario de la app.** `electron.exe` /
      `NoteFlow.exe` es un ejecutable de **subsistema GUI**: lanzado desde una consola no recibe la
      consola como stdio, y tampoco lo que él lance con `stdio: 'inherit'`. **Medido** (2026-11-20) en
      una ventana de consola real abierta como la abre la app (`cmd /d /s /c "start "NoteFlow" cmd /d
      /v:off /k .\script.cmd"`), con un padre que lanza un hijo con `stdio: 'inherit'` como hace
      `noteflow run`: padre = `node` del sistema → padre e hijo `{stdin: TTY, stdout: TTY}`; padre =
      `electron.exe` con `ELECTRON_RUN_AS_NODE=1` → padre e hijo `{stdin: false, stdout: false}`. Con
      el binario de la app (como se hizo al principio) la ventana se veía y el prompt llegaba, pero el
      agente arrancaba **sin terminal interactiva** y `noteflow run`, al no ver TTY, marcaba las tareas
      `interrupted` sin preguntar.
    - **Requisito: Node.js 18 o posterior en el `PATH`** (lo que ya pide el CLI). Lo busca
      `resolveSystemNode` (`electron/systemNode.ts`, pura e inyectable): recorre el `PATH` en orden
      buscando **`node.exe`** (nunca un shim `.cmd`/`.bat`, diga lo que diga `PATHEXT`), solo en
      entradas **absolutas de unidad local** (ni el directorio actual, ni entradas relativas tipo `.` o
      `node_modules\.bin`, ni rutas de red) y **nunca dentro de una carpeta de proyecto** — la de la nota
      en curso y las de **todas** las notas (`agentKnownFolders`: `agentTasks.folders`), que se pasan
      como `exclude` a **todas** las búsquedas (la de `agent-run:info`, la de la puerta y la del
      lanzamiento): al `node.exe` de un repositorio ni se le pide la versión; a cada candidato (máx. 8) le pide
      `--version` (`execFile` sin shell, tope 5 s, sin `ELECTRON_RUN_AS_NODE`) y se queda con el
      primero ≥ 18 — uno viejo por delante se salta. El script lleva su **ruta absoluta**.
    - **Sin Node no se lanza una sesión rota**: `node_not_found`, comprobado en la puerta (antes de
      pedir carpeta o aprobación, y antes de tocar la nota) y otra vez al lanzar; mensaje propio
      (*Run in a terminal needs Node.js 18 or later installed on this computer. Use Copy prompt, or
      choose a desktop app…*). Además **Run no se ofrece**: `agent-run:info` devuelve `node`
      (`agentRunIo.info`: la última búsqueda si tiene < 5 min; un lanzamiento siempre vuelve a
      mirar), el store lo guarda en `runNode` y `agentRunVisible` lo oculta como en Microsoft Store;
      Ajustes lo explica bajo el selector (`agentRunNoNode`). Un `PATH` cambiado por un instalador
      no llega a la app hasta reiniciarla (el mensaje de Ajustes lo dice).
    - **Función apagada: cero coste — no se ejecuta ningún binario del `PATH`.** Buscar Node *ejecuta*
      `node --version`, así que `agent-run:info` solo busca si **main** lee la función activada (el
      `enabled` efectivo, ver «Interruptor sincronizado») y `launch === 'terminal'` (`agentRunInfo`, pura, en
      `agentRun.ts`; no se fía del renderer) y solo en Windows; si no, responde `node: true` ("nada en
      contra") sin lanzar nada. La puerta de un lanzamiento ya exigía la función activada antes de
      mirar. Como la respuesta depende de esos dos ajustes, el store **vuelve a preguntar cuando
      cambian** (`applySettings` en `agentTasksStore`: al cargar, con `agent-tasks:settings-changed`
      y tras `setSettings`; gana la última respuesta): activar la función o pasar a terminal deja
      Run visible u oculto con el dato correcto sin reiniciar. ⚠️ Un Node que solo existe en la shell del usuario (fnm, o nvs
      activado en el perfil) no está en el `PATH` de la app: cuenta como "sin Node".
    - **macOS / Linux: sin cambios** — `process.execPath` + `ELECTRON_RUN_AS_NODE=1`. Ahí no existe
      la distinción de subsistemas: un proceso lanzado por la shell de la terminal hereda el pty como
      stdio sea cual sea el binario (también dentro de un bundle `.app`). **No se prefiere un `node`
      del sistema** aunque exista: el `PATH` de una app gráfica es pobre (en macOS no incluye
      Homebrew ni nvm), así que rara vez se encontraría y habría dos caminos distintos según cómo se
      abrió NoteFlow, sin un fallo que arreglar. **No verificado en una máquina real** (ver abajo).
    - El resto de usos del CLI desde la app (`runCli` de *Connect the CLI too*, y `runCliCapture` sin
      `node`) siguen con el binario de la app: no tienen consola ni la necesitan.
  - **Script lanzador** (`buildAgentLauncherScript`, pura, con tests que además **lo ejecutan** con el
    intérprete real: en Windows con `node.exe`, tal como lo escribe la app):
    - *Windows* (`.cmd`, CRLF, UTF-8 sin BOM): `@echo off` · `chcp 65001 >nul` **solo si hay texto no
      ASCII** · `cd /d "<carpeta>" || exit /b 1` · `setlocal DisableDelayedExpansion` · `set
      "ELECTRON_RUN_AS_NODE="` (**se limpia**, por si el entorno heredado la trae; nunca se pone) ·
      `set "NOTEFLOW_NO_APP_CHECK=1"` · `"<node.exe>" "<cli.js>" run …` · `endlocal`. El `cd` va **antes** del `setlocal` (que al acabar restaura también el directorio):
      el prompt que queda está en la carpeta del proyecto y sin las variables del CLI. Escape: dentro de
      comillas dobles `& | < > ( ) ^` son literales y, con la expansión retardada apagada (`/v:off` +
      `setlocal`), `!` también; `%` se dobla. Un argumento que acaba en `\` la dobla. **Un argumento
      que contiene `"`** (el comando personalizado: `"C:\Program Files\x.exe" {prompt}`) no puede ir
      entre comillas de `cmd`: se escribe **sin ninguna comilla que `cmd` vea** — primero como argumento
      del programa (reglas del runtime de C: `\"`, barras dobladas delante) y luego con `^` delante de
      cada carácter que `cmd` interpreta, comillas incluidas (el esquema de `cross-spawn`); probado con
      `cmd.exe` real. **Se rechaza** (`unsafe_path`, no se lanza nada) un carácter de control, o una
      `"` en una ruta. **Una carpeta de red** (`\\servidor\recurso`) se rechaza con su propio código
      (`unc_folder`, mensaje propio: «elige una carpeta local o una unidad asignada»): `cmd` no admite
      una ruta UNC como directorio actual y `pushd` (que asigna una letra temporal) no se pudo verificar
      aquí; con una app de escritorio sí vale.
    - *macOS* (`.command`) / *Linux* (`.sh`): `sh`, todo entre comillas simples (`'` → `'\''`), las
      variables solo para el comando del CLI (`env NOMBRE=valor …`) y `exec "$SHELL"` al final. Si la
      shell del usuario es zsh o bash, el comando va por ella como login + interactiva (`"$SHELL" -l -i
      -c '…'`): el `PATH` donde está el agente (npm, nvm, `~/.local/bin`, Homebrew) suele ponerse en
      sus ficheros rc, que un script `sh` no lee. Se rechaza un carácter de control.
    - El script del CLI es siempre `cliScriptPath()` (el empaquetado): no depende de que `noteflow`
      esté en el `PATH`. `NOTEFLOW_NOTES_DIR` solo si la app arrancó con él. Las variables a limpiar
      van en `unsetEnv` (`set "NOMBRE="`; en `sh`, `env -u NOMBRE`, que hoy la app no usa).
  - **Qué terminal** (`agentTerminalPlans`, pura; se prueban en orden y gana la primera que arranca —
    `startTerminal`: `spawn` **sin shell**, y un lanzador que sale con código ≠ 0 en 400 ms cuenta como
    fallo): *Windows* — Windows Terminal (`wt.exe -d <dir> <cmd.exe> /d /v:off /k .\<script>`; `wt.exe`
    es un alias de ejecución, se detecta con `lstat`), y si no `<cmd.exe> /d /s /c "start "NoteFlow"
    <cmd.exe> /d /v:off /k .\<script>"`. **`<cmd.exe>` es siempre su ruta absoluta** (`safeComspec`:
    `%ComSpec%` si es una ruta absoluta simple a un `cmd.exe`, si no `%SystemRoot%\System32\cmd.exe`):
    el directorio de trabajo es `userData/tmp` y tanto `CreateProcess` como `start` buscan primero ahí
    un `cmd.exe` a secas. **El script se nombra solo por su nombre de fichero** (que
    genera main: `[a-z0-9.-]`), con su carpeta como directorio de trabajo del `spawn`: ninguna ruta
    pasa por el análisis de `cmd`. Va con `.\` delante porque con `NoDefaultCurrentDirectoryInExePath`
    en el entorno `cmd` no busca en el directorio actual (descubierto en los tests). Windows Terminal se
    salta si esa carpeta tiene `;` (su separador de comandos). *macOS* — `open -a Terminal
    <script.command>`. *Linux* — `x-terminal-emulator -e`, `gnome-terminal --`, `konsole -e`,
    `xfce4-terminal -x`, `xterm -e`: las instaladas, con el script como **un** argumento. Ninguna →
    `no_terminal` y el aviso remite a *Copy prompt*.
  - `/k` (Windows) y el `exec $SHELL` final dejan la ventana abierta para leer el resumen del run.
- **Modo app de escritorio** (`agent-run:open-app` → `openApp`). El prompt es **el mismo** que da *Copy
  prompt* (con tareas: reglas + ids, y el agente arranca con `noteflow task start`; sin tareas: el
  texto). No hay envoltorio: el seguimiento depende del agente. Enlaces (`buildAgentAppUrl`, pura):
  Claude Desktop `claude://code/new?q=<prompt>&folder=<ruta>`, Codex `codex://new?prompt=<prompt>&path=<ruta>`,
  OpenCode `opencode://new-session?directory=<ruta>&prompt=<prompt>`,
  personalizado = la plantilla con `{prompt}` y `{folder}` sustituidos (una sola pasada,
  `encodeURIComponent`).
  - **OpenCode desktop** (app Electron, `ai.opencode.desktop`; añadida el 2026-12-02): registra
    `opencode://` al arrancar (`setAsDefaultProtocolClient`; en Windows, `HKCU\Software\Classes\opencode`
    → `OpenCode.exe "%1"`). Su código (`packages/app/src/shell/deep-links/machine.ts` de
    `anomalyco/opencode`) entiende `open-project?directory=` y `new-session?directory=&prompt=` («the
    prompt typed in, not sent») y exige una **carpeta absoluta local** (ni relativa ni UNC: igual que
    pide NoteFlow). **Requisito: 2.4.0 o posterior** — la reescritura a Electron (2.3.x) recibe el
    enlace y lo descarta sin abrir nada (comprobado en el `app.asar` de la 2.3.2: nadie escucha el
    evento `opencode:deep-link`); lo arregló #65332 (2.4.0). **Desde 2.4.3** pide confirmar la
    carpeta en un diálogo propio (con *Cancel* enfocado y un extracto del prompt) antes de abrirla.
    Ajustes lo dice bajo el selector (`agentRunOpenCodeApp`). Sin modelo ni esfuerzo (el enlace no los
    lleva), como Claude Desktop y Codex.
  - **Seguridad.** Canal propio: `app:open-url` sigue abriendo solo https. La URL la construye main; el
    renderer no puede pasar una. Presets: esquema fijo. Plantilla (`agentUrlTemplateScheme`): exige
    `^[a-z][a-z0-9+.-]*://`, sin espacios ni caracteres de control, ≤ 2000, y rechaza la lista
    `AGENT_URL_DENIED_SCHEMES` (contenido local y script: `file`, `javascript`, `data`, `vbscript`,
    `blob`, `about`…; internos de navegador: `chrome`, `devtools`…; ficheros en red y shells remotas:
    `smb`, `cifs`, `ftp`, `ssh`, `vnc`, `rdp`…; instaladores y manejadores con historial de ejecución
    de código: `search-ms`, `ms-msdt`, `ms-officecmd`, `ms-appinstaller`…; visores de ayuda y
    automatización: `help`, `x-man-page`, `applescript`, `shortcuts`…) **y todo esquema que empiece por
    `ms-`**. La URL final se vuelve a analizar y debe conservar ese esquema. Y, como todo personalizado,
    **no se abre sin la aprobación nativa** de su texto exacto.
  - **Privacidad de `http(s)`** (se permite: un agente web): el prompt —contenido de las notas— viaja
    en la dirección hasta ese servidor. Lo dice una línea bajo el campo en Ajustes
    (`agentRunUrlPrivacy`) y el diálogo de aprobación cuando el esquema es http/https.
  - **Límites.** Prompt > 12 000 caracteres o URL > 30 000: **no se trunca** — el prompt va al portapapeles
    (`clipboard` de main) y el enlace se abre solo con la carpeta; el aviso dice *Prompt copied: paste it
    in <app>*. Lo mismo si el SO rechaza el enlace largo (se reintenta sin prompt).
  - El prompt llega **prellenado, no enviado**: lo dice el tooltip de Run siempre y, la primera vez
    (`localStorage` `noteflow.agentRun.enterHintSeen`), el aviso (*Opened in Claude Desktop. Press Enter
    there to start*).
- **Microsoft Store**: Run en modo terminal **no se ofrece** (`agent-run:info` → `{terminal, node}`;
  `terminal` = `cliConnect.cliAvailable()`, que ya era falso ahí; `agentRunVisible`). El exe del paquete no se puede
  arrancar desde una terminal de fuera, y los ajustes y los locks del CLI caerían en el AppData
  virtualizado del paquete. Ajustes lo explica bajo el selector. Con una app de escritorio elegida, Run
  sí funciona (es un enlace). ⚠️ En esa build el lock de `agent.md` (abajo) también cae en el AppData
  virtualizado: no coordina con un CLI instalado fuera.
- **Dónde está Run y qué hace en cada sitio** — siempre detrás de *Copy prompt*, como acción principal
  (icono `Play`, acento del tema):
  - *Barra de cola*: las `queued` sin marcar de la sección, en orden; no toca la nota.
  - *Píldora de selección* (`send('copy' | 'run')`): lo mismo que copiar — encola las tareas tocadas en
    una transacción y manda el resto como contexto; sin tareas, el texto. La carpeta se pide **antes** de
    encolar; si la nota cambió bajo el diálogo, no se envía nada. Mientras envía y mientras enseña el
    aviso no se esconde al perder el foco (el diálogo y la terminal nueva se lo quitan).
  - *Menú del informe*: acción `run` de `agentReportActions` (junto a `copyPrompt`; la pinta solo si el
    llamador pasa `onRun` y Run es posible). Devuelve la tarea a la cola si no lo estaba. Con Run
    presente, *Copy prompt* se pliega a su icono; Run va resaltado salvo que el estado ya resalte otra
    acción (`review` → *Mark as done*…).
- **Avisos**: el patrón de *Copy prompt* (el control cambia su texto, `aria-live`): *Starting…*, *Opening
  terminal…*, *Opened in Claude Desktop*. Un **error** no cabe en un botón: sale al lado (barra:
  `.agent-run-note`, con el texto entero en el tooltip; informe: una línea propia sobre las acciones;
  píldora: sustituye a los botones 5 s y luego vuelven, para poder usar *Copy prompt*). Un mensaje por
  código (`agentRunErrorKey` → `editor.agentTask.run.errors`); un código que esta versión no conoce es
  el genérico. `agent_not_found` nombra al agente (*No se encuentra Claude Code en este equipo*).
- **Límites conocidos:** (0) **el agente necesita su propio `noteflow` en el `PATH`, de versión ≥ 2.18**
  (lock compartido y token de run): el envoltorio corre con el CLI empaquetado
  (`resources/cli/noteflow.js`, con el `node.exe` del equipo en Windows y con `process.execPath`
  fuera), pero los `noteflow task …` que ejecuta el agente resuelven por el
  `PATH` de su shell — en Windows y Linux el instalador ya pone el CLI ahí; en macOS hay que instalarlo.
  Con un CLI anterior a 2.18 en el `PATH`, sus escrituras no toman el lock y su `task start` no
  reconoce el run. **No se ha hecho** que `noteflow run` anteponga su carpeta al `PATH` del hijo: en
  esa carpeta no hay un ejecutable `noteflow`, solo el `.js`, así que haría falta generar un shim por
  plataforma — no es un cambio pequeño. **Para que `report` funcione tal como lo piden los prompts hace
  falta ≥ 2.22** (`--percent`): un CLI 2.18–2.21 lo rechaza con `Unknown flag` (exit 1, sin escribir), y
  si el agente no lo repite sin el flag la tarea acaba en *No signal*. Además, el `task start` de un CLI
  anterior a 2.22 no borra `percent`: una tarea reempezada con él enseña en el informe el porcentaje de la
  ejecución anterior hasta el primer `report --percent`. (0b) **En Windows, Run en terminal exige Node.js 18+ en el
  `PATH` de la app** (arriba, "Con qué se ejecuta el CLI"). (1) con la validación superada, la app no
  sabe si el agente arrancó de verdad dentro de la terminal (lo dice la terminal). (2) AppImage (Linux): `process.execPath` está dentro del montaje
  FUSE de la app; si se cierra NoteFlow con el run en marcha, el CLI de esa terminal muere. (3) Una
  shell con un rc que hace `exec tmux` (o similar) al ser interactiva se come el comando en
  macOS/Linux. (4) El `agent_not_found` del preflight solo es fiable en Windows (fuera no bloquea). (5) Lo
  mismo que al copiar: la app no espera a que el
  sync suba la nota (el CLI hace su pull al empezar).
- Tests: `tests/electron/agentRun.test.ts` (peticiones, argumentos, **aprobación** —hash, invalidación
  al cambiar el texto, presets exentos, `approved`/`folders` no parcheables— y **la puerta con los
  diálogos inyectados** —cancelar no lanza ni guarda nada, cambio de ajustes con el diálogo abierto,
  función apagada, nota cifrada, UNC—, veredicto del dry-run, script por plataforma con rutas con
  espacios, `%`, `&`, `^`, `!`, comillas y no ASCII —texto exacto **y ejecución real** con `cmd.exe`,
  con `sh` y con **bash por la rama `"$SHELL" -l -i -c`** (Git Bash en Windows)—, rechazos,
  `safeComspec`, elección de terminal, enlaces y su denylist, límites, temporales; el script de Windows
  con `node.exe` y `ELECTRON_RUN_AS_NODE` **heredada y limpiada**, y la puerta sin Node: frena antes de
  cualquier diálogo y no guarda nada), `tests/electron/systemNode.test.ts` (versión, candidatos del
  `PATH` —orden, `Path`, comillas, relativos/red/carpeta excluida nunca mirados, solo `node.exe`—,
  resolución saltando Nodes viejos o rotos, tope de candidatos, y una pasada real con el Node de los
  tests), `agentRunInfo` (apagada / app de escritorio / fuera de Windows → no se sondea; encendida + terminal →
  sí, excluyendo las carpetas de todas las notas) en `tests/electron/agentRun.test.ts`, el refresco de
  `runNode` al cambiar los ajustes en `tests/stores/agentTasksStore.test.ts`, `tests/lib/agentRun.test.ts` (visibilidad —también sin Node—, selector, mapeo de errores EN/ES, ruta
  abreviada), `tests/components/agentRun.test.ts` (los tres sitios con main simulado: orden carpeta →
  guardado → IPC, cancelación, errores, primera vez) y los casos de ajustes de `tests/electron/agentTasks.test.ts`.
- **Verificado en Windows** (2026-11-20, probando en la app): la ventana se abre y el prompt llega; el
  fallo de stdio de arriba salió de esa prueba.
  Tras el cambio a `node.exe` se repitió la medición con **el script que genera
  `buildAgentLauncherScript`** y la línea de `agentTerminalPlans` (`cmd start`, ventana real, un CLI de
  pega que lanza un hijo con `stdio: 'inherit'`): CLI e hijo con stdin y stdout TTY y sin
  `ELECTRON_RUN_AS_NODE` aunque el entorno la traía; el mismo montaje con `electron.exe` reproduce el fallo.
- **Sin verificar**: tras el cambio a `node.exe`, una sesión completa con un agente real lanzada desde
  la app (botón → ventana → agente interactivo → pregunta al salir) y la variante con Windows Terminal
  (lo medido es con `cmd start`), todo macOS y Linux —incluido
  que Electron-como-Node reciba el TTY dentro de un `.app`: se razona que sí, no se ha medido—, los enlaces `claude://` / `codex://` / `opencode://` contra las apps reales —el de OpenCode
  solo se comprobó contra su código, no con una 2.4.x instalada— (y si Windows acepta enlaces
  de ese tamaño), y el encaje visual de Run, la nota de error y la fila de la carpeta en todos los temas.
