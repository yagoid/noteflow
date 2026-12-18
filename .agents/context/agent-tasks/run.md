# Tareas con agentes: ejecutar (botón Run, terminal o app de escritorio)

- [Piezas](#piezas)
- [Qué lanza](#qué-lanza)
- [Modelo y esfuerzo](#modelo-y-esfuerzo)
- [Carpeta del proyecto por nota](#carpeta-del-proyecto-por-nota)
- [Lo que el renderer puede conseguir de main](#lo-que-el-renderer-puede-conseguir-de-main)
- [Validar antes de encolar](#validar-antes-de-encolar)
- [Modo terminal](#modo-terminal)
- [Con qué se ejecuta el CLI en la terminal](#con-qué-se-ejecuta-el-cli-en-la-terminal)
- [Script lanzador](#script-lanzador)
- [Qué terminal se abre](#qué-terminal-se-abre)
- [Modo app de escritorio](#modo-app-de-escritorio)
- [Microsoft Store](#microsoft-store)
- [Run en cada sitio de la interfaz](#run-en-cada-sitio-de-la-interfaz)
- [Límites conocidos](#límites-conocidos)

En la barra de cola y junto a cada *Copy prompt* (gota de selección, menú del informe, vista de agentes) hay
**Run**, que lanza un agente sobre esas tareas: abre una terminal con `noteflow run` o una app de escritorio
con el prompt. Mismas reglas que copiar: solo con la función activada, nunca en notas cifradas ni
vinculadas, y `agentCanSend` decide qué tarea se puede enviar
(`.agents/context/agent-tasks/send.md` § "Qué se puede enviar"). El lado del CLI (`noteflow run`, sus
flags, el lock, el latido y el cierre): `.agents/context/agent-tasks/cli-run.md`.

## Piezas

- `electron/agentRun.ts`: lógica pura de main (validar lo que manda el renderer, argumentos de
  `noteflow run`, script lanzador, elección de terminal, enlaces). Su cabecera resume la garantía de
  seguridad.
- `electron/agentRunIo.ts`: disco, procesos, portapapeles y diálogos; lo llaman los handlers `agent-run:*` de
  `main.ts` (IPC en `.agents/context/architecture.md`).
- `electron/systemNode.ts`: localizar el Node.js del equipo.
- Renderer: `src/lib/agentRun.ts` (reglas puras), `useAgentTask.ts` (`prepareAgentRun`, `runAgentTasks`,
  `agentRunFeedback`, `useAgentRunVisible`) y `agentTasksStore` (`runNode`, `folders`).

## Qué lanza

Ajustes → Agent tasks → **Run with**, guardado en `settings.json` → `agentTasks`:

- `launch`: `terminal` | `claude-desktop` | `codex-app` | `opencode-app` | `custom-url`.
- `agent`: `claude` | `codex` | `gemini` | `opencode` | `custom`. Es **la clave que ya lee `noteflow run`**,
  igual que `agentCommand` (plantilla con `{prompt}` / `{promptFile}`). `agentUrl` lleva la plantilla del
  enlace propio (`{prompt}` / `{folder}`). Por defecto, terminal + `claude`.
- El saneador `sanitizeAgentTaskSettings` tiene dos espejos (`electron/agentTasks.ts`, `src/lib/agentTasks.ts`):
  `launch` desconocido → `terminal`; `agent` acepta los alias del CLI (`claude-code`…); un `agent` que no es
  preset (el CLI admite ahí un comando escrito a mano) se enseña como `custom`, con ese texto como comando si
  `agentCommand` está vacío; las plantillas quedan en una línea, sin caracteres de control y ≤ 2000.
- **`patchAgentTaskSettings` solo escribe las claves de lanzamiento que el patch nombra.** Motivo: reescribir
  el objeto saneado entero convertiría en `custom` un `agent` escrito a mano al cambiar cualquier otra
  opción. Las demás claves (`folders`, las de un build más nuevo) se conservan.
- El enlace propio se comprueba al escribirlo (`agent-run:check-url`, la misma función que valida antes de
  abrir).

## Modelo y esfuerzo

`agentTasks.models: { claude?, codex?, gemini? }` y `agentTasks.efforts: { claude? }`, **uno por agente**
porque los nombres de modelo no son intercambiables; ausente = el predeterminado del agente.

- Las sugerencias de modelo salen de `AGENT_MODEL_CHOICES` (`src/lib/agentRun.ts`), la única lista. Hay que
  revisarla cuando salen modelos nuevos (paso 0 de `.agents/context/release.md` § "Checklist completo"). Para Claude
  Code incluye los alias `opus`/`sonnet`/`haiku`, que Claude Code resuelve al arrancar y así siguen solos al
  modelo más nuevo. Codex y Gemini CLI no llevan lista: nombran sus modelos por versión y cambian demasiado.
- **El modelo solo aplica a Run en terminal con un preset que lo admite** (`agentModelPreset` /
  `agentRunModel`): no con una app de escritorio (los enlaces no lo llevan); no con *Custom command* (la
  plantilla ya lleva los argumentos que el usuario quiera, un `{model}` vacío dejaría un `--model` colgando y
  lo aprobado es el texto exacto del comando); no con OpenCode (su sesión interactiva no tiene flag de
  modelo).
- **El esfuerzo solo aplica a Claude Code en terminal** (`agentEffortPreset` / `agentRunEffort`): es el único
  agente con un flag comprobado (`--effort low|medium|high|xhigh|max`). De Codex no se usa nada sin verificar.
- Saneador (`sanitizeAgentModels`, `sanitizeAgentEfforts`, en los dos espejos): modelo recortado que cumpla
  `AGENT_MODEL_RE` (sin espacios, comillas, `%`, `!`, `^`), para que cruce un `.cmd` sin cambiar; esfuerzo
  exactamente de `AGENT_EFFORT_LEVELS`. Lo demás se descarta, y un nombre inválido en la UI **nunca se
  escribe** (`agentModelInput`). El patch fusiona por agente, `''` vuelve al predeterminado, y solo se
  escribe `models`/`efforts` si el patch los nombra.
- Main pasa `--model` / `--effort` a `noteflow run`; el CLI los convierte en el flag de cada agente y los
  graba en el bloque de cada tarea (`model`, `effort`). El informe enseña una versión fija por su nombre
  legible y un alias tal cual (`claude (opus)`): el alias nombra lo que resolvió aquel día, no se «traduce».

## Carpeta del proyecto por nota

`agentTasks.folders: { [noteId]: ruta }`, local a este equipo. Al pulsar Run sin carpeta, o con una que ya
no existe, el preflight abre el diálogo nativo, la recuerda y sigue. **Si se cancela, no pasa nada**: por eso
`prepareAgentRun` va antes de encolar o devolver a la cola ninguna tarea. Se ve y se cambia en el ▾ de Run
(`AgentFolderRow`, `abbreviatePathMiddle`).

## Lo que el renderer puede conseguir de main

La garantía real, en la cabecera de `electron/agentRun.ts`:

- Una petición de lanzamiento lleva `noteId`, ids de tarea y texto (`parseAgentTerminalRequest` /
  `parseAgentAppRequest`: ids `[a-z0-9]{5}` sin repetir, ≤ 100; textos ≤ 1 M de caracteres). **Nunca un
  comando, una ruta ni un enlace.**
- Los presets son fijos (`claude`, `codex`, `gemini`, `opencode`; `claude://`, `codex://`, `opencode://`) y
  no piden aprobación.
- Un **comando o enlace propio** es texto de `settings.json` que el renderer sí puede escribir (Ajustes es
  una página). Por eso solo se lanza tras la aprobación del usuario en un **diálogo nativo**
  (`dialog.showMessageBox` de main) que enseña el texto literal completo, con *Cancelar* por defecto y en
  `Esc`. La aprobación es `sha256(tipo + "\n" + texto exacto)` en `agentTasks.approved` (máx. 50): cambiar la
  plantilla la invalida; volver al texto aprobado no vuelve a preguntar.
  Decisión: `.agents/decisions/agent-tasks-custom-launch-approval.md`.
- `approved` y `folders` no son escribibles desde el renderer: `patchAgentTaskSettings` solo copia las claves
  que conoce y no hay IPC genérico de escritura de `settings.json` (cada handler escribe su propia clave). La
  carpeta solo la fija el diálogo nativo de carpetas.
- **Se lanza el texto que se juzgó:** `authorizeAgentLaunch` decide antes de abrir ningún diálogo y lo
  devuelve en el `grant`; un cambio de `settings.json` con el diálogo abierto, o entre la aprobación y el
  arranque del CLI, no se cuela.
- Un comando o enlace propio vacío no es «no válido» sino que falta (`agent_missing` / `url_missing`), antes
  de cualquier diálogo.
- Main se niega a lanzar con la función apagada o para una nota cifrada (`disabled`; mira el disco con
  `isNoteDirEncrypted`): la puerta no está solo en el renderer.
- Límite: la aprobación protege de un renderer comprometido, no de otro proceso del usuario que escriba
  `settings.json` (ese ya puede ejecutar lo que quiera).

## Validar antes de encolar

`agent-run:preflight` (en el renderer, `prepareAgentRun`) es lo primero que hace Run en todos los sitios,
**antes de encolar o mover ninguna tarea**. Pasa la puerta (`authorizeAgentLaunch`, en este orden: función
activa, nota no cifrada, modo posible en esta build, algo con qué ejecutar el CLI —en Windows, Node.js 18+;
si no, `node_not_found` antes de abrir ningún diálogo—, carpeta, comando o enlace propio bien formado y
aprobado). En modo terminal comprueba además que el script se puede escribir y que el agente está instalado,
con un `noteflow run --prompt-file <tmp> --agent … --dry-run --json` sin tareas.

- Si algo falla o se cancela un diálogo, **la nota no se toca**: una tarea `failed` / `review` sigue
  siéndolo.
- Lo que no se puede saber antes (que la terminal se abra, que el SO acepte el enlace, que la escritura de la
  nota llegue a tiempo) puede fallar ya con las tareas en cola. No se deshace (deshacer una edición del
  editor desde fuera es peor): **se dice**, con *The tasks stay queued* (`withTasksQueued`).

## Modo terminal

`agent-run:terminal` → `runInTerminal`, que vuelve a pasar la puerta (sin diálogo de carpeta). En este orden:

1. El renderer espera a que la nota esté escrita (`settleNoteWrites`, tope 10 s): el CLI lee las tareas de
   disco.
2. Main escribe el contexto (o el prompt de solo texto) en `userData/tmp/agent-run-<hex>.{context,prompt}.md`
   con modo `0600`: **nunca va en una línea de comandos**. Se borra a los 10 min y, si la app se cerró antes,
   al siguiente arranque (`sweepTmp`); el script lanzador, que `cmd` sigue leyendo mientras dura la sesión, a
   la semana.
3. Validación en seco: `noteflow run <lo mismo> --dry-run --json` con `runCliCapture` (tope 30 s), ejecutado
   por **el mismo programa que usará el script lanzador**, para que el agente se resuelva igual en la
   validación y en la ejecución. Un error con `code` vuelve a la UI sin abrir nada
   (`interpretAgentDryRun`). Fuera de Windows `agent_not_found` **no bloquea**: el `PATH` de una app gráfica
   es más pobre que el de la shell del usuario, así que se abre la terminal y es el CLI quien lo dice allí.
4. Se escribe el script lanzador y se abre una terminal externa que lo ejecuta.

**Argumentos** (`agentRunCliArgs`): con tareas,
`run <ids> [--context-file <tmp>] --on-finish <ajuste> [--parallel] [--model <m>] [--effort <e>] --agent <…>`;
sin tareas, `run --prompt-file <tmp> [--model <m>] [--effort <e>] --agent <…>` (el prompt lo construye la
app con `buildAgentPrompt`; sin seguimiento).

- `--parallel` (2+ tareas y `batchMode: 'parallel'`), `--model` y `--effort` salen de los ajustes que main
  leyó en la puerta (`grant.settings`); el renderer no manda ningún argumento. `agentRunCliArgs` vuelve a
  comprobar `AGENT_MODEL_RE` e `isAgentEffort` antes de escribirlos. El preflight no lleva ninguno.
- **`--agent`** (`agentRunAgentArgs`): un preset va por su nombre; un comando propio va **siempre como valor
  del flag** (`agentCustomLaunch`), nunca `--agent custom`, que haría al CLI releer el fichero. Así el texto
  queda fijado al aprobado y da igual que el CLI comparta o no `settings.json` con la app. Si la plantilla no
  trae marcador se le añade `{prompt}`, para que signifique lo mismo que en el fichero.

## Con qué se ejecuta el CLI en la terminal

`cliRunnerFor` (`agentRunIo.ts`).

- **Windows: con el `node.exe` del equipo, no con el binario de la app.** `NoteFlow.exe` / `electron.exe` es
  de subsistema GUI: lanzado desde una consola no recibe la consola como stdio, ni lo que él lance con
  `stdio: 'inherit'`. El agente arrancaba sin terminal interactiva y `noteflow run`, al no ver TTY, marcaba
  las tareas `interrupted`. Decisión y medición: `.agents/decisions/agent-tasks-windows-system-node.md`.
- **Requisito: Node.js 18+ en el `PATH` de la app.** `resolveSystemNode` (`electron/systemNode.ts`, pura e
  inyectable) recorre el `PATH` buscando **`node.exe`** (nunca un shim `.cmd`/`.bat`), solo en entradas
  absolutas de unidad local (ni el directorio actual, ni relativas, ni de red) y **nunca dentro de una
  carpeta de proyecto** (las de todas las notas, `agentKnownFolders`, en todas las búsquedas): al `node.exe`
  de un repositorio ni se le pide la versión, porque pedirla es ejecutarlo. A cada candidato (máx. 8) le pide
  `--version` sin shell y sin `ELECTRON_RUN_AS_NODE`, y se queda con el primero ≥ 18. El script lleva su
  ruta absoluta.
- Sin Node no se lanza una sesión rota: `node_not_found` en la puerta y otra vez al lanzar, y Run no se
  ofrece (`agent-run:info` → `node`; `runNode` en el store; `agentRunVisible`). Un `PATH` cambiado por un
  instalador no llega a la app hasta reiniciarla. Un Node que solo existe en la shell del usuario (fnm, nvs
  activado en el perfil) cuenta como «sin Node».
- **Función apagada: cero coste.** Buscar Node ejecuta `node --version`, así que `agent-run:info` solo busca
  si main lee la función activada (el `enabled` efectivo,
  `.agents/context/agent-tasks/ui.md` § "Interruptor sincronizado") y `launch === 'terminal'`, y solo en
  Windows (`agentRunInfo`, pura; no se fía del renderer). Si no, responde `node: true` sin lanzar nada. Como
  la respuesta depende de esos ajustes, el store vuelve a preguntar cuando cambian (`applySettings`).
- **macOS / Linux: `process.execPath` + `ELECTRON_RUN_AS_NODE=1`.** Ahí no existe la distinción de
  subsistemas: un proceso lanzado por la shell de la terminal hereda el pty. No se prefiere un `node` del
  sistema: el `PATH` de una app gráfica es pobre (en macOS no incluye Homebrew ni nvm) y habría dos caminos
  según cómo se abrió NoteFlow.
- Los demás usos del CLI desde la app (`runCli` de *Connect the CLI too*, `runCliCapture` sin `node`) siguen
  con el binario de la app: no tienen consola ni la necesitan.

## Script lanzador

`buildAgentLauncherScript` (pura). Sus tests además **lo ejecutan** con el intérprete real (`cmd.exe`, `sh`
y bash por la rama `"$SHELL" -l -i -c`).

- **Windows** (`.cmd`, CRLF, UTF-8 sin BOM): `@echo off` · `chcp 65001 >nul` solo si hay texto no ASCII ·
  `cd /d "<carpeta>" || exit /b 1` · `setlocal DisableDelayedExpansion` · `set "ELECTRON_RUN_AS_NODE="` ·
  `set "NOTEFLOW_NO_APP_CHECK=1"` · `"<node.exe>" "<cli.js>" run …` · `endlocal`.
  - El `cd` va antes del `setlocal` (que al acabar restaura también el directorio): el prompt que queda está
    en la carpeta del proyecto y sin las variables del CLI.
  - `ELECTRON_RUN_AS_NODE` **se limpia** por si el entorno heredado la trae; nunca se pone.
  - Escape: entre comillas dobles `& | < > ( ) ^` son literales y, con `/v:off` + `setlocal`, `!` también;
    `%` se dobla; un argumento que acaba en `\` la dobla.
  - Un argumento que contiene `"` (el comando propio: `"C:\Program Files\x.exe" {prompt}`) no puede ir entre
    comillas de `cmd`: se escribe sin ninguna comilla que `cmd` vea, primero con las reglas del runtime de C
    y luego con `^` delante de cada carácter que `cmd` interpreta (el esquema de `cross-spawn`).
  - Se rechaza (`unsafe_path`) un carácter de control o una `"` en una ruta. Una carpeta de red
    (`\\servidor\recurso`) se rechaza con `unc_folder`: `cmd` no admite una ruta UNC como directorio actual y
    `pushd` no se pudo verificar. Con una app de escritorio sí vale.
- **macOS** (`.command`) / **Linux** (`.sh`): `sh`, todo entre comillas simples, las variables solo para el
  comando del CLI (`env NOMBRE=valor …`) y `exec "$SHELL"` al final. Si la shell es zsh o bash, el comando va
  por ella como login + interactiva (`"$SHELL" -l -i -c '…'`): el `PATH` del agente (npm, nvm,
  `~/.local/bin`, Homebrew) suele ponerse en sus ficheros rc, que un script `sh` no lee.
- El script del CLI es siempre el empaquetado (`cliScriptPath()`): no depende de que `noteflow` esté en el
  `PATH`. `NOTEFLOW_NOTES_DIR` solo si la app arrancó con él.

## Qué terminal se abre

`agentTerminalPlans` (pura): se prueban en orden y gana la primera que arranca (`startTerminal`: `spawn`
**sin shell**; un lanzador que sale con código ≠ 0 en 400 ms cuenta como fallo).

- **Windows:** Windows Terminal (`wt.exe -d <dir> <cmd.exe> /d /v:off /k .\<script>`; `wt.exe` es un alias de
  ejecución y se detecta con `lstat`) y si no `<cmd.exe> /d /s /c "start "NoteFlow" <cmd.exe> /d /v:off /k
  .\<script>"`.
  - `<cmd.exe>` es siempre una ruta absoluta (`safeComspec`): el directorio de trabajo es `userData/tmp`, y
    tanto `CreateProcess` como `start` buscan primero ahí un `cmd.exe` a secas.
  - El script se nombra solo por su nombre de fichero (`[a-z0-9.-]`), con su carpeta como directorio de
    trabajo: ninguna ruta pasa por el análisis de `cmd`. Va con `.\` delante porque con
    `NoDefaultCurrentDirectoryInExePath` en el entorno `cmd` no busca en el directorio actual.
  - Windows Terminal se salta si esa carpeta tiene `;` (su separador de comandos).
- **macOS:** `open -a Terminal <script.command>`.
- **Linux:** `x-terminal-emulator -e`, `gnome-terminal --`, `konsole -e`, `xfce4-terminal -x`, `xterm -e`, con
  el script como un argumento. Ninguna → `no_terminal`, y el aviso remite a *Copy prompt*. En la barra
  de cola ese botón cuelga de *Run*: los errores que dejan el equipo sin *Run* (Store, sin Node.js) remiten a
  la vista de agentes (`run.errorsInBar`, con `agentRunFeedback(…, { inBar: true })`).
- `/k` y el `exec $SHELL` final dejan la ventana abierta para leer el resumen del run.

## Modo app de escritorio

`agent-run:open-app` → `openApp`. El prompt es **el mismo** que da *Copy prompt*: con tareas, el agente
arranca con `noteflow task start`; no hay envoltorio y el seguimiento depende del agente. Enlaces
(`buildAgentAppUrl`, pura):

- Claude Desktop: `claude://code/new?q=<prompt>&folder=<ruta>`.
- Codex: `codex://new?prompt=<prompt>&path=<ruta>`.
- OpenCode: `opencode://new-session?directory=<ruta>&prompt=<prompt>`. Requisito: **OpenCode desktop 2.4.0 o
  posterior**; la 2.3.x recibe el enlace y lo descarta sin abrir nada. Exige una carpeta absoluta local, y
  desde 2.4.3 pide confirmar la carpeta en un diálogo propio. Ajustes lo avisa (`agentRunOpenCodeApp`).
- Propio: la plantilla con `{prompt}` y `{folder}` sustituidos en una sola pasada con `encodeURIComponent`.

Seguridad:

- Canal propio: `app:open-url` sigue abriendo solo https. La URL la construye main; el renderer no puede
  pasar una.
- La plantilla propia (`agentUrlTemplateScheme`) exige `^[a-z][a-z0-9+.-]*://`, sin espacios ni caracteres de
  control, ≤ 2000, y rechaza `AGENT_URL_DENIED_SCHEMES` (contenido local y script, internos del navegador,
  ficheros en red y shells remotas, manejadores con historial de ejecución de código) y todo esquema que
  empiece por `ms-`. La URL final se vuelve a analizar y debe conservar ese esquema. Como todo lo propio, no
  se abre sin la aprobación nativa de su texto exacto.
- `http(s)` se permite (un agente web), pero el prompt, contenido de las notas, viaja en la dirección hasta
  ese servidor. Lo dicen Ajustes (`agentRunUrlPrivacy`) y el diálogo de aprobación.

Límites: un prompt > 12 000 caracteres o una URL > 30 000 **no se trunca**: el prompt va al portapapeles y el
enlace se abre solo con la carpeta (lo mismo si el SO rechaza el enlace largo). El prompt llega prellenado,
no enviado; el tooltip de Run lo dice y, la primera vez, el aviso (*Press Enter there to start*).

## Microsoft Store

Run en modo terminal no se ofrece (`agent-run:info` → `terminal` = `cliConnect.cliAvailable()`, falso ahí):
el exe del paquete no se puede arrancar desde una terminal de fuera, y los ajustes y los locks del CLI
caerían en el AppData virtualizado del paquete. Con una app de escritorio, Run sí funciona. Trampa: en esa
build el lock de `agent.md` de la app también cae en el AppData virtualizado y no coordina con un CLI
instalado fuera.

## Run en cada sitio de la interfaz

Es la acción principal, detrás de *Copy prompt* (en la barra de cola, dentro del ▾).

- **Barra de cola:** las `queued` sin marcar de la sección, en orden; no toca la nota.
- **Gota de selección** (`send('copy' | 'run')`): lo mismo que copiar, pero la carpeta se pide **antes** de
  encolar; si la nota cambió bajo el diálogo, no se envía nada. Mientras envía y enseña el aviso no se
  esconde al perder el foco (el diálogo y la terminal nueva se lo quitan).
- **Menú del informe:** acción `run` de `agentReportActions`; devuelve la tarea a la cola si no lo estaba.
  Con Run presente, *Copy prompt* se pliega a su icono.
- **Vista de agentes:** `.agents/context/agent-tasks/agents-view.md` § "Composición".
- Avisos con el patrón de *Copy prompt* (el control cambia su texto). Un error no cabe en un botón y sale al
  lado. Un mensaje por código (`agentRunErrorKey` → `editor.agentTask.run.errors`); un código que esta
  versión no conoce usa el genérico. La lista de códigos está en la fila `agent-run:terminal` de
  `.agents/context/architecture.md`.

## Límites conocidos

- **El agente necesita su propio `noteflow` en el `PATH`, de versión ≥ 2.18** (lock compartido y token de
  run). El envoltorio corre con el CLI empaquetado, pero los `noteflow task …` que ejecuta el agente
  resuelven por el `PATH` de su shell: en Windows y Linux el instalador lo pone ahí; en macOS hay que
  instalarlo. Para el `report --percent` de los prompts hace falta ≥ 2.22; con 2.18–2.21 falla con `Unknown
  flag` y, si el agente no lo repite sin el flag, la tarea acaba en *No signal*. No se antepone la carpeta del
  CLI al `PATH` del hijo: allí solo está el `.js` y haría falta generar un shim por plataforma.
- Con la validación superada, la app no sabe si el agente arrancó de verdad dentro de la terminal.
- AppImage (Linux): `process.execPath` está dentro del montaje FUSE; si se cierra NoteFlow con el run en
  marcha, el CLI de esa terminal muere.
- Una shell con un rc que hace `exec tmux` (o similar) al ser interactiva se come el comando en macOS/Linux.
- La app no espera a que el sync suba la nota (el CLI hace su pull al empezar).
- Sin verificar: una sesión completa con un agente real lanzada desde la app tras el cambio a `node.exe`, la
  variante con Windows Terminal (lo medido es con `cmd start`), todo macOS y Linux (también que
  Electron-como-Node reciba el TTY dentro de un `.app`: se razona que sí), y los enlaces `claude://`,
  `codex://` y `opencode://` contra las apps reales (el de OpenCode solo contra su código).
- Tests: `tests/electron/agentRun.test.ts` (peticiones, argumentos, aprobación, la puerta con diálogos
  inyectados, script por plataforma ejecutado de verdad, terminales, enlaces, `agentRunInfo`),
  `tests/electron/systemNode.test.ts`, `tests/lib/agentRun.test.ts`, `tests/components/agentRun.test.ts`,
  `tests/stores/agentTasksStore.test.ts` (refresco de `runNode`) y `tests/electron/agentTasks.test.ts`.
