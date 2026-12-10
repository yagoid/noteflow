# Tareas con agentes: ejecutar en otro equipo

## Tareas con agentes: ejecutar desde otro dispositivo («Run en otro equipo»)

Fase 1 (escritorio + CLI 2.29.0, 2026-12-02). Desde otro dispositivo —el CLI de otro equipo, o esta misma
app en un portátil; el móvil en la fase 2, otro repo— se pide que **un PC con NoteFlow abierto** (el
**anfitrión**) ejecute una o varias tareas. El anfitrión ve la petición al sincronizar y lanza
`noteflow run --unattended` en una terminal **sin ningún diálogo**: no hay nadie delante. Decisiones del
usuario: Cloud y GitHub a la par (la petición viaja en `agent.md`, como todo), peticiones **firmadas** con un
secreto de emparejamiento, y todos los agentes preset (Claude Code con Remote Control; los demás en su modo
no interactivo). Piezas: **`electron/agentRemote.ts`** (pura: emparejamiento, firma, comprobaciones del
anfitrión, argumentos), **`electron/agentRemoteHost.ts`** (la ronda del anfitrión y la petición del
solicitante de la app, con disco/lock/lanzamiento inyectados), `agentRunIo.prepareUnattended` (Node, script,
dry-run y terminal, sin diálogos), los handlers `agent-remote:*` de `main.ts` (IPC en `architecture.md`),
`src/lib/agentRemote.ts` + `src/stores/agentRemoteStore.ts` (renderer) y, en el CLI, la sección «Run on
another computer» (`task request`, `devices`, `run --unattended`).

- **Identidades (todo local, nunca sincronizado).** El anfitrión guarda `settings.json` →
  `agentTasks.remote`: `enabled`, `hostId` (10 hex, se crea una vez, al activarlo o emparejar), `name` (por
  defecto `os.hostname()`, una línea, ≤ 40), `permissions` (`edits` | `all`; **`all` para un anfitrión nuevo** desde 2026-12-03 —
  `agentRemotePermissionsOf`—: lo guardado se respeta —main siempre escribe el valor, así que quien se quedó
  con `edits` cuando ese era el valor por defecto lo conserva— y un anfitrión **ya encendido** sin valor
  válido (solo a mano) sigue en `edits`: nunca se amplía en silencio), `agent` (con qué agente se ejecutan
  las peticiones: `same` —por defecto, y para cualquier valor ausente o inválido: el de *Run with*— |
  `claude` | `codex` | `gemini` | `opencode`; nunca un comando o enlace propio ni una app; ver «Con qué
  agente»), `pairs` (un par
  **por dispositivo**, para poder revocar uno: `{id: 8 hex, label, secret: 64 hex, createdAt}`) y
  `consumed` (firmas ya ejecutadas, FIFO de 500). El solicitante guarda `settings.json` → `remoteHosts`:
  `[{hostId, name, pairId, secret, pairedAt}]` — **la misma clave** la escriben `noteflow devices pair` y el
  *Add a computer* de la app, así que en un mismo equipo comparten los emparejamientos (en Windows es el mismo
  fichero; con `npm run dev` o en macOS/Linux, no).
- **Nada de esto lo escribe ni lo lee la página:** `patchAgentTaskSettings` no copia `remote` (como
  `approved`/`folders`), `agent-tasks:get-settings` no lo devuelve, `agent-remote:get` da `pairs` sin secreto
  y sin `consumed`, `agent-remote:hosts` da `remoteHosts` sin `pairId` ni secreto. El único secreto que llega
  a la página es el **código de un par recién creado**, una vez (`agent-remote:pair`), para enseñarlo en el
  modal de emparejar. Los secretos viven en claro en `settings.json` (como el token de GitHub del CLI): la
  protección es el modo `0600` del fichero, no un cifrado.
- **Código de emparejamiento:** `nfrun1.<hostId>.<pairId>.<secretHex>.<base64url(nombre UTF-8)>`.
  `parseAgentPairingCode` (los dos lados, test de paridad): exactamente 5 partes, el prefijo, los tres campos
  hex en minúscula con su longitud, un nombre en base64url **canónico sin relleno** de UTF-8 válido que,
  limpio (una línea, sin caracteres de control ni U+2028/2029, ≤ 40), no queda vacío; ≤ 400 caracteres.
- **La petición** (claves del bloque, formato en `note-format.md`): `runOn` (hostId), `runVia` (pairId),
  `runAt` (ISO), `runSig`. Firma = **HMAC-SHA256 con la clave = el secreto como 32 bytes (hex
  decodificado)** sobre el texto UTF-8 `noteflow-run-request/1\n<hostId>\n<pairId>\n<noteId>\n<taskId>\n<runAt>\n<digest>`.
  **Qué cubre la firma:** el equipo, el par, la nota (`id` del frontmatter), la tarea, la hora y el
  **digest** = sha256 hex de `agentRequestBody` = `<título de la nota>\n<nombre de la sección>\n<texto de la
  tarea>` (título y sección en una línea: blancos colapsados, sin extremos). El **texto de la tarea**
  (`agentRequestText`, mismo código en `electron/agentRemote.ts` y en el CLI): la primera línea como texto
  (`agentTaskText`: sin 🤖 ni 📅/⏰/🔺), sus continuaciones (`more`) y las líneas sangradas bajo ella **tal
  cual** (`agentTaskChildren`, el «Details» del encargo de `task start`; sin `\r`), unidas con `\n`. Es
  **todo** lo de la nota que entra en el prompt de un run desatendido, y el agente lo ve **igual** que se firmó
  (el encargo de `task start` y la línea `Note: … · Section: …` del prompt imprimen título y sección con el
  mismo colapso de blancos, `agentRequestOneLine`) (el resto del prompt son reglas fijas,
  ids y ajustes locales; `run --unattended` no admite `--prompt-file` ni `--context-file`). Cambiar el estado
  de la línea no cambia la firma; cambiar el texto, lo que cuelga, el título o el nombre de la sección, sí:
  quien pueda escribir el repo sin el secreto no puede pedir ni alterar una tarea ya pedida. No cubre el
  texto de **otras** tareas ni secciones (no van al prompt), ni el estado de la línea. Fixture con valores
  literales en `tests/electron/agentRemote.test.ts` (el móvil lo portará: que dé lo mismo).
- **Se comprueba dos veces** (revisión 2026-12-02: había una ventana entre la ronda y el pull del CLI). El
  anfitrión verifica la firma con lo que tiene en disco y pasa el digest verificado de cada tarea al run:
  `--expect <id>=<digest>` (repetible; hex, seguro en el `.cmd`). `run --unattended` **exige** un `--expect`
  por cada id (y ninguno de más), y **bajo el lock, tras su pull**, recalcula el digest de cada tarea al
  reclamar: la que no casa no se ejecuta, se cierra `failed` con «The task changed after it was requested
  from another device…» y el run sigue con las demás (si no queda ninguna, sale 1 sin lanzar nada). El dry-run
  del anfitrión hace la misma comprobación (`task_changed`). El run pasa los esperados a su agente
  (`NOTEFLOW_RUN_EXPECT`, como `NOTEFLOW_RUN_TASKS`) y **cada `task start` dentro del run** vuelve a
  comprobar su tarea bajo el lock (las siguientes de un lote secuencial y las de los subagentes, que
  arrancan minutos después tras su propio pull): si cambió, la cierra `failed` y sale 1 sin imprimir el
  encargo; y un id que no es del run se rechaza (un run desatendido no arranca nada más).
  ⚠️ Los hijos van **verbatim**: si el editor reescribe su sangría (p. ej. al guardar una nota editada en
  otro sitio) entre la petición y la ronda, la firma deja de casar (`bad_signature`).
- **Pedir.** CLI: `noteflow task request <ids…> --on <nombre|hostId>` (ciclo NoteWrite de los demás
  `task`: pull antes, push después, rehecho sobre el remoto con el mismo `runAt`); solo tareas que
  `agentCanSendTask` permitiría (no marcadas; `queued`, `failed`, `interrupted`, `review`, sin señal o `done`
  desmarcada — el CLI **sigue aceptando `review`**, que la app ya no ofrece: el CLI no tiene otro modo de
  devolver a la cola una tarea para revisar); las que no estaban en cola vuelven a `queued`; borra un rechazo anterior. Sin par para ese
  nombre → error que remite a `noteflow devices pair`. App: *Run on <equipo>* (abajo); el renderer encola
  las tareas en el editor como Run, espera `settleNoteWrites` y manda `{noteId, ids, hostId}`; **main firma**
  sobre las líneas que lee de disco (`requestRemoteRun`) y escribe `agent.md` bajo el lock (crea el bloque si
  falta; la carpeta encontrada por nombre tiene que tener ese `id` en su frontmatter). Mismas puertas que Run
  (función activa, nota ni cifrada ni vinculada); no necesita carpeta local. **Nunca a este mismo equipo**
  (`own_computer`, en `add-host`, en la petición y en `noteflow devices pair`).
- **`agent.md` nunca se escribe desde la página.** Las rutas por las que la página manda nombres de fichero de
  una nota —`fs:write-note` (`files`, `deleteFiles`, `expectFiles`) y `notes:write-imported`— pasan por
  `ensurePageNoteFile` (`main.ts`) = `ensureSafeNoteFile` + `agentTasksFile.refuseAgentFileFromPage`, que
  rechaza `agent.md` **sin distinguir mayúsculas** (en Windows `Agent.md` es el mismo fichero) y cualquier
  nombre con `:` (un stream NTFS `agent.md:x.md` escribiría dentro). Por qué: `agent.md` lleva las peticiones
  firmadas; una página comprometida que vio un secreto (el QR del emparejamiento) podría escribir en crudo
  una petición firmada para este mismo equipo y saltarse `own_computer` y los diálogos nativos. Solo lo
  escriben main (`agentTasksFile`, bajo el lock) y el CLI; ningún código de `src/` lo manda por esos canales
  (la carpeta de una nota se reconstruye sin él: `noteUtils.ts`). Test: `tests/electron/agentRemote.test.ts`
  (la función, y que esos caminos de `main.ts` la usan). Límite: una sección cuyo id fuera exactamente
  `agent` (`agent.md`) ya no se podría guardar; los ids de la app son nanoid y no lo son.
- **Lo que deja a otro dispositivo lanzar agentes aquí se confirma en una ventana de main**, fuera de la
  página (`confirmInAppWindow`, abajo «Confirmaciones en una ventana de main»; hasta 2026-12-03 era un
  `dialog.showMessageBox`): **activar el anfitrión**, **elegir `all`** y **crear un emparejamiento** (antes
  de generar el secreto). La página puede pedirlo (Ajustes es una página) pero no hacerlo sola: sin esto,
  una página comprometida podía activar el anfitrión con `all`, emparejar, añadir su propio código como
  solicitante y lanzar un agente aquí sin que nadie lo aprobara. Cancelar no cambia nada
  (`setAgentRemoteHost`, `pairAgentRemoteDevice` en `agentRemoteHost.ts`, con el diálogo inyectado en los
  tests). Como un anfitrión nuevo arranca en `all`, **activarlo con `all`** (guardado o en el mismo patch)
  es **una sola** pregunta, `enableAll`: la de activar más un párrafo marcado que avisa de que los agentes
  ejecutarán comandos sin preguntar (`agentRemoteEnableAllNote`) y tono de aviso; activar nunca se salta el
  aviso de `all`. Con `edits` es la de activar a secas; pasar a `all` con el anfitrión ya encendido, la de
  `all`.
- **Confirmaciones en una ventana de main** (`electron/confirmWindow.ts`, 2026-12-03). El «¿seguro?» con
  diseño propio para lo que la página **no** debe poder confirmar sola (por eso no es un modal React: la
  página lo dibujaría y lo pulsaría). Mecanismo reutilizable `confirmInAppWindow(parent, {title, detail[],
  note?, confirm, cancel, tone: 'default'|'warn', lang?})` → `true` solo si se pulsó confirmar. Hoy solo lo
  usan estos tres avisos (la aprobación del comando/enlace propio de Run sigue en `dialog.showMessageBox`,
  `agentRunIo.ts`).
  - **Ventana:** `BrowserWindow` hija **modal** de la que pidió (en macOS sale como hoja), sin marco, sin
    redimensionar ni barra de tareas, 420 px de ancho y **alto el del contenido** (lo mide su preload y main
    hace `setContentSize`, 120–640), centrada algo por encima del medio del padre y dentro de su pantalla.
    `sandbox: true`, `contextIsolation: true`, sin Node ni DevTools; navegación y `window.open` denegados.
  - **Página:** un `data:text/html` generado en main (`confirmWindowLook.confirmWindowHtml`, nada que
    empaquetar: vale igual en dev y empaquetado), **sin ningún script** (CSP `default-src 'none';
    style-src 'unsafe-inline'`) y con los textos escapados. Su preload (`confirmPreload.ts`) no expone nada:
    desde su mundo aislado engancha los dos botones, da el foco a *Cancel* y manda el alto.
  - **La respuesta solo vale de ESA ventana** (`event.sender.id` = su webContents y `event.senderFrame` =
    su marco principal; canales `confirm-window:ready` / `confirm-window:answer`, que el preload de la app
    no expone), y un «sí» solo pasados 300 ms desde que se ve (un clic dirigido a la página de detrás no
    cae en él): uno antes no se toma; main contesta `confirm-window:not-armed` y el preload vuelve a
    activar los botones (si no, la ventana modal se quedaba bloqueada con ellos desactivados). *Cancel* tiene el
    foco (Enter = cancelar); `Esc` (lo coge main con `before-input-event`), cerrarla, o que el padre se
    oculte o cierre = cancelar. **Una a la vez:** pedir otra con una abierta la enfoca y responde que no.
  - **Colores:** los del tema de la ventana que pidió (lee sus CSS vars `--bg-1`, `--border`, `--text`,
    `--text-muted` y `data-color-scheme` con `executeJavaScript`, 500 ms como mucho) y
    `sanitizeConfirmLook` los comprueba: tripletes válidos, texto ≥ 4.5:1 y gris ≥ 3:1 sobre el fondo y
    esquema acorde con el fondo; si no, NoteFlow Dark/Light según `nativeTheme` (así una página no puede
    dejar el aviso ilegible). Fuente del sistema (la del tema va empaquetada con el renderer).
  - **Diseño:** título (14,5 px, seminegrita; con `warn`, un triángulo pequeño en amarillo delante), el
    detalle en `--text-muted`, la nota opcional en `--text` tras un filete amarillo de 2 px, y abajo a la
    derecha *Cancel* (contorno neutro) y la acción en relleno sólido: color del texto en tono normal,
    amarillo de aviso (yellow-500 en oscuro / yellow-700 en claro, como los tonos de estado) en `warn`.
    Anillo de foco neutro (no el acento: *Cancel* tiene el foco al abrir y no debe parecer la acción).
    Aparece con un fundido corto, apagado con `prefers-reduced-motion`.
  - Tests: `tests/electron/confirmWindowLook.test.ts` (colores, escape, sin script, que la respuesta se
    compara con el sender). Probado de verdad en Windows con un driver de Electron (capturas en claro y
    oscuro, EN/ES; la respuesta de la página de detrás se ignora; Enter con el foco inicial y `Esc`
    cancelan; Tab + Enter confirma; cerrar cancela; un clic en confirmar antes de 300 ms no confirma y deja
    los botones activos, y el siguiente sí). **Sin probar:** macOS (hoja) y Linux.
- **El anfitrión** (`runRemoteRound`, single-flight en main: `checkRemoteRunRequests`). Mira **solo con
  `remote.enabled`** y en una build con Run en terminal (no Microsoft Store): con el anfitrión apagado **no
  escribe nada** (el solicitante sigue viendo «pedida»). Se llama tras cada `broadcastPullResult` (GitHub y
  Cloud; también el primer pull del arranque), cuando el watcher ve cambiar un `agent.md` (debounce de 2 s),
  15 s después de arrancar y cada 60 s. Recorre las notas con `agent.md` cuyo texto contiene
  `runOn: <hostId>`. Por cada bloque para este equipo, en este orden (el primero que falla es el código,
  `judgeRemoteRequests`): `unknown_device` (`runVia` no es un par de aquí) · `encrypted` / `linked` ·
  `not_queued` si ninguna línea lleva el id · `bad_signature` (`timingSafeEqual`) · `expired` (> 24 h o > 5 min
  en el futuro, o `runAt` ilegible) · `replayed` (en `consumed`) · `disabled` (la función de tareas está
  apagada aquí aunque el anfitrión siga activado) · `not_queued` (la línea no está `queued` o está marcada) ·
  `no_folder` (sin carpeta en `agentTasks.folders` o ya no existe; **no se abre ningún diálogo**) ·
  `unattended_unsupported` (el agente que usaría el anfitrión — ver abajo — no tiene modo desatendido con esos
  permisos, o con `same` es un comando propio o *Run with* es un enlace propio). Luego, por nota: `node_not_found`,
  `agent_not_found` o `launch_failed` según `prepareUnattended` (Node, script, y un dry-run de **ese mismo
  run** con los ids: comprueba que está instalado el agente de `--agent`, el mismo que se lanzará).
  - **Con qué agente** (`agentRemoteAgentOf(settings, remote.agent)` / `agentRemoteRunner(settings, remote)`,
    la única fuente: la usan la ronda, los argumentos y la vista de Ajustes). Si `agentTasks.remote.agent` es
    un agente (`claude`/`codex`/`gemini`/`opencode`, elegido en el desplegable **Agent** del anfitrión), ese
    decide solo, sea cual sea *Run with* (también un enlace o comando propio). Con **`same`** (por defecto)
    sale de **«Run with»** (`agentTasks.launch`): `terminal` → el agente de
    terminal elegido (`agentTasks.agent`); una **app de escritorio nunca se abre** para una petición (nadie
    pulsaría su botón), así que se usa el CLI de **su** agente en una terminal — `claude-desktop` → `claude`,
    `codex-app` → `codex`, `opencode-app` → `opencode`; `custom-url` → ninguno (`unattended_unsupported`).
    **Nunca `agentTasks.agent` a secas:** con una app elegida guarda, sin verse, el último agente de terminal
    (bug real: con la app de OpenCode elegida, una petición desde el móvil lanzó `codex exec`). Luego
    `agentUnattendedSupported(agente, permisos)`: un comando propio nunca, OpenCode solo con `all` (también
    elegido en el desplegable). `runner.fromApp` solo con `same` y una app en *Run with*.
    Ajustes → Tareas con agentes, con el anfitrión encendido: fila **Agent** (`<select>` entre *This
    computer's name* y *Permissions*; cambiarlo no pide confirmación: son presets que *Run with* ya puede
    elegir) con «Same as Run with (<lo que eso ejecuta>)» —`runWith` de la vista: el agente de `same`, o
    *Custom link*— y los cuatro agentes de terminal desatendidos (etiquetas de `runChoices['terminal:…']`).
    Bajo ella, en amarillo, por qué no se ejecutarán (enlace propio, comando propio, OpenCode con *Edits
    only*) o, con `same` y una app en *Run with*, «Runs them with Claude Code in a terminal: a desktop app
    needs someone at the keyboard». Viene de main (`agent-remote:get` → `agent`, `runner`, `runWith`); main
    manda `agent-remote:changed` también al cambiar los ajustes de tareas (`agent-tasks:set-settings`), así
    la fila sigue a *Run with*.
  - **Orden de llegada:** `agent.md` y la sección que re-encoló la tarea son ficheros distintos y un sync puede
    traer antes el primero. Con un `runAt` de **menos de 10 min** (`AGENT_REQUEST_ARRIVAL_GRACE_MS`),
    `not_queued` y `bad_signature` **no se escriben**: la petición espera a la ronda siguiente. Pasado ese
    margen, sí. Los demás códigos no esperan.
  - **Rechazo:** `runRejected: <código>` + `runRejectedAt` + **`runRejectedBy: <hostId>`** (añadida a la spec:
    sin ella el solicitante no sabría qué equipo lo rechazó), se borran las cuatro claves de la petición y la
    tarea **sigue en `queued`**. El texto legible lo pone el renderer (`editor.agentTask.remote.reasons`) o el
    CLI (`AGENT_REMOTE_REJECT_TEXT`): main solo escribe códigos.
  - **Aceptadas:** las de una misma nota van en **un** `noteflow run <ids>`, en el orden de sus líneas. Antes
    de lanzar: sus firmas a `consumed` (así un sync que devuelva la petición nunca la ejecuta dos veces), se
    borran las claves (solo si el bloque sigue con **esa** firma: una petición más nueva espera a la
    siguiente ronda) y se abre la terminal (la misma `openTerminal`/script lanzador que Run). Si no abre →
    `launch_failed`.
  - Argumentos (`agentRemoteRunArgs`): `run <ids> --unattended --permissions <p> --expect <id>=<digest>…
    --on-finish <ajuste> [--parallel] [--model m] [--effort e] --agent <preset>` — `--parallel` con 2+ y `batchMode: parallel`;
    `--agent` = `agentRemoteAgentOf`, y modelo/esfuerzo los que los ajustes guardan para **ese** agente
    (`models`/`efforts` por agente), como Run en terminal (aunque *Run with* sea una app de escritorio: aquí
    siempre es terminal). Con un agente elegido distinto del de *Run with*, su modelo/esfuerzo son los
    guardados para él en `models`/`efforts` (solo se editan mientras ese agente está en *Run with*: Ajustes
    enseña *Model*/*Effort* del de *Run with*); sin valor, el predeterminado del agente.
  - Escribe solo `agent.md` (con el lock del CLI, `agentTasksFile.writeAgentFile`, que lo sube); **nunca
    `note.md` ni una sección**.
- **GitHub con anfitrión:** el autosync **sin foco** baja de 5 min a **60 s** (`githubAutoSyncDelayMs(focused,
  remoteHost)`; anfitrión = `remote.enabled` + función activa). Con Cloud no cambia nada: Realtime ya lo trae.
- **`noteflow run --unattended [--permissions edits|all]`** (por defecto `edits`): solo con tareas y con un
  preset; un comando propio, u OpenCode con `edits` → `unattended_unsupported` (exit 1, también en el JSON del
  dry-run). Presets (`AGENT_RUN_UNATTENDED` / `unattendedRunTemplate`):

  | Preset | `edits` | `all` |
  |---|---|---|
  | claude | `claude --remote-control=<nombre> --permission-mode acceptEdits [--model] [--effort] {prompt}` | igual con `--permission-mode auto` |
  | gemini | `gemini --approval-mode auto_edit [--model] -p {prompt}` | `--approval-mode yolo` |
  | codex | `codex exec --sandbox workspace-write [-m] {prompt}` *(según docs, sin probar)* | `codex exec --approve-for-me [-m] {prompt}` *(según docs, sin probar)* |
  | opencode | no admitido | `opencode run --auto {prompt}` |

  `<nombre>` = `NoteFlow · <título de la primera tarea>`, ≤ 60 caracteres y sin `% ! ^ "` (un argumento
  directo al proceso; si el agente pasara por un `.cmd` no npm, `cmdRouteProblem` lo seguiría vigilando).
  Nunca `bypassPermissions` ni `dontAsk` (test). El prompt lleva una regla más, en el idioma de la app
  (`unattendedRemote` / `unattendedAlone`, solo del CLI): con Claude, «el usuario te sigue desde la app de
  Claude: si necesitas algo, `task ask` y pregúntalo en esta sesión»; con los demás, «nadie puede contestar:
  no preguntes; si no puedes seguir, `task fail` con el motivo». **Sin el diálogo final**: lo que quede
  `running`/`waiting` se cierra como `interrupted`. Cualquier `task start`/`run` que reclame una tarea borra
  una petición pendiente y su rechazo (ya no aplican).
- **Hechos comprobados en el PC del usuario (2026-12-02):** `claude --remote-control=<nombre> "<prompt>"` en
  una terminal nueva arranca la sesión, envía el prompt y la sesión aparece en la app de Claude del móvil,
  desde donde se puede escribir — también lanzado como lo hace la app (`.cmd` + `cmd start` + `node.exe
  cli/noteflow.js run --prompt-file … --agent "claude --remote-control=x {prompt}"`) y con la sesión de
  Windows **bloqueada**. Claude Code 2.1.330: `--permission-mode` admite `acceptEdits, auto,
  bypassPermissions, manual, dontAsk, plan`. Gemini CLI: `-p` = headless, `--approval-mode
  default|auto_edit|yolo|plan`. OpenCode: `opencode run [--auto] [--model] <mensaje…>`.
- **Sin verificar:** Codex (no instalado: escrito según su documentación), **OpenCode `run` sin `--auto`**
  ante un permiso «ask» (por eso solo se admite con `all`), todo macOS y Linux, una ronda real de punta a punta
  con la app (lo probado es la ronda como función contra un dir temporal con el lanzamiento simulado:
  `tests/cli/agentRemote.test.ts`), y el encaje visual de la UI en todos los temas.
- **UI (app).** Ajustes → Agent tasks, grupo *Other computers* (con la función encendida):
  - **Requests from other devices** (solo con Run en terminal posible en esta build): interruptor (con la
    etiqueta *On* encendido; su descripción dice entonces que solo se ejecutan notas con carpeta aquí y que hay
    que dejar NoteFlow abierto); con él encendido, filas propias en la misma lista: *This computer's name*, *Agent*, *Permissions* (*Edits only* — «Claude asks the rest in the Claude app;
    other agents can't run commands» / *Everything* — «Agents run commands without asking»; la descripción de
    la fila es la de la opción elegida, en ámbar con *Everything*) y *Paired devices* (la lista con *Remove* en
    su descripción y el botón *Pair a device*). *Pair a device* abre un modal: primero la etiqueta (por defecto *Phone*), luego el
    **QR** (`qrcode` 1.5.4, devDependency exacta: lo empaqueta Vite; dibujado como un `<path>` SVG negro sobre
    blanco con zona de silencio, a propósito fuera de los colores del tema para que se escanee), el código
    con *Copy* y el aviso de que solo se ve una vez. Antes de crearlo, main pide confirmación en su ventana (si se
    cancela, el modal sigue en el primer paso). Con el código a la vista **solo se cierra con *Done* o la ×**
    (ni con clic fuera ni con `Esc`): cerrarlo lo olvida (`AgentRemoteRows.tsx`). **El `Esc` lo coge el propio
    modal en `window`, fase de captura**, mientras está abierto, y no lo deja pasar: si no, con el foco en
    `<body>` (tras un clic fuera) llegaba al `Esc` de Ajustes, que cerraba Ajustes y el modal con el código
    (encontrado probándolo a mano). Un clic en el fondo además no le quita el foco. Test:
    `tests/components/agentRemotePair.test.ts`. Activar el interruptor y
    elegir *Everything* también pasan por la ventana de confirmación de main. *Permissions* arranca en
    *Everything* en un equipo nuevo.
  - **Computers you can run on** (con la función activa, **también en Microsoft Store**: pedir no lanza nada
    aquí): lista de `remoteHosts` con *Remove* y *Add a computer* (campo para pegar el código; main lo valida).
  - **Run on <equipo>**: en el menú del informe de una tarea (una fila propia sobre el pie, un botón por equipo
    emparejado, visible si `agentCanSend`) y en la barra de cola (en el popover del **▾** de Run —que ahora
    existe también sin Run, como botón discreto, si hay equipos emparejados— y en el de la píldora). Feedback
    en el propio botón (*Requested on <equipo>*) y, en error, el aviso al lado como Run. **No** está en la
    píldora de selección (no encajaba sin forzar su fila de acciones; queda pendiente).
  - **Pedir una cola no pide dos veces** (2026-12-05; bug: la petición escribe `runOn/runVia/runAt/runSig`
    en `agent.md` pero la línea sigue `queued` hasta que el anfitrión la reclama y sincroniza —un minuto o
    dos—, y los *Run on <equipo>* de varias tareas seguían contando toda la cola y habilitados: una segunda
    pulsación la ejecutaba dos veces; arreglado antes en el móvil, `agentProjectRunPlan`). Los controles que
    piden **varias tareas** —los botones de la barra de cola (▾ y píldora: la cola de la sección), las filas
    de la ▾ de Run del proyecto en la vista de agentes y su botón principal cuando el proyecto *Runs on
    <equipo>*— mandan y cuentan solo las tareas en cola **sin petición pendiente**: regla pura
    `agentRemoteRunPlan` (`src/lib/agentRemote.ts`): pendiente = `agentRemoteStatus` dice `requested` o el
    id está en el conjunto «recién enviadas» de ese control (id → nombre del equipo); una rechazada, o sin
    petición, vuelve a ser enviable. `agentRemoteSentPending` olvida del conjunto lo que `agent.md` ya
    muestra pedido o lo que salió de la cola (puente entre una petición con éxito y la relectura de
    `agent.md`). El hook `useAgentRemoteRunPlan(noteId, queued, active)` (`useAgentTask.ts`) lo junta con
    el store (bloques de `byId`, que siguen `agent.md` en vivo) y da `ready`: el `agent.md` de la nota ya se
    leyó (`byDir[agentDirKey(filePath)]`; una nota cifrada o vinculada no lo espera) — antes, los controles
    esperan deshabilitados. Con todas pedidas, deshabilitado y dice *Requested on <equipo>* (un equipo;
    `remote.allRequested`, singular/plural en ES) o *Requested* (varios; `allRequestedSeveral`), tooltip
    `allRequestedHint` (`agentRemoteAllRequested`). El conjunto es **por control** (barra de cola de cada
    editor, columna de la vista): otra superficie lo ve en cuanto main reescribe `agent.md`. **Pedir una
    sola tarea** (informe del editor, ficha de la vista) **no** se filtra: es la forma explícita de volver a
    pedirla. El **Run local** no cambia: `noteflow run` reclama la primera tarea al arrancar y el agente las
    demás con `task start`, cuyo claim rechaza la tarea que ya reclamó otro, así que un segundo Run puede
    repartir el lote pero no ejecutar dos veces la misma tarea. Tests: `tests/lib/agentRemote.test.ts`,
    `tests/components/agentsViewRemote.test.ts`.
  - **La línea de la tarea** (2026-12-02, tras probarlo a mano: una tarea `queued` no abre el informe, y una
    rechazada parecía solo «En cola»). Con una petición pendiente (`runOn`), el chip dice *Requested on
    <equipo>* (tooltip con la hora) en vez de *Queued*, con el motivo del monitor de *Run on …*, y **pulsarlo
    abre el informe** en vez de quitarla de la cola (el informe sigue ofreciendo *Discard*). Con un rechazo
    (`runRejected`), el chip dice *Didn't run on <equipo>* en el tono de *failed* y **la casilla se dibuja
    como la de una fallida** (el punto en la esquina): casilla y chip abren el informe, que da el motivo y
    deja volver a pedir o ejecutar. La casilla de una pendiente sigue siendo la de *Queued* (pulsarla la saca
    de la cola). Reglas puras en `src/lib/agentRemote.ts` (`agentRemoteChipAction`, `agentRemoteBoxOpensReport`),
    el estado con `useAgentRemoteMark` (lee el bloque del store, que sigue `agent.md` en vivo; solo mientras
    el estado mostrado es `queued`; los nombres solo se piden para una tarea que tiene petición) y el chip en
    `AgentRemoteBadge` (`AgentTaskChip.tsx`): lo comparten las tareas de lista y las tarjetas kanban. En la
    **lista del contador** de la barra de cola, una línea bajo la tarea: *Requested on <equipo>* o, en rojo,
    *<equipo> couldn't run it: <motivo>*.
  - **El informe** de una tarea en cola dice *Requested on <equipo> · <hora>* o, en naranja, *<equipo>
    couldn't run it: <motivo>*. Nombres: los de `remoteHosts` y el propio de este equipo (`agent-remote:get`
    → `hosts`); si no, los 6 primeros caracteres del `hostId`. Solo mientras la tarea está `queued`.
  - **En la vista de agentes del cerebro** (2026-12-03): *Run on <equipo>* en la ▾ de Run del proyecto (su
    cola) y en el pie de la ficha (una tarea), y el estado de la petición en la tarjeta y en la ficha — detalle
    en `.agents/context/agent-tasks/agents-view.md` § «la vista de agentes del cerebro» → «Run en otro equipo desde la vista». Mismas funciones que el
    editor (`requestAgentTasksFor`, `useAgentRemoteMark`, `agentRemoteFeedback`, `agentRemoteLine`).
- Tests: `tests/electron/agentRemote.test.ts` (firma con valores literales —título y sección incluidos— y
  paridad con el CLI, código de emparejamiento —ida y vuelta, no ASCII, rechazos, el propio equipo—, ajustes
  no parcheables y saneador, cada código de rechazo, la espera de 10 min, ventana de tiempo, replay, orden de
  las líneas, el digest de `--expect`, la ronda con disco en memoria, el solicitante de la app —propio equipo,
  carpeta con otro `id`— y los **diálogos nativos inyectados**: cancelar no cambia nada ni genera secreto),
  `tests/cli/agentRemote.test.ts` (tabla de presets, errores, `--expect` obligatorio, prompt en EN/ES,
  ejecución real sin diálogo final, **una tarea —o el título— cambiada entre la verificación y el claim se
  cierra `failed` sin ejecutarse**, el `task start` dentro del run que vuelve a comprobar y rechaza ids
  ajenos, `devices`, `task request` y la prueba de punta a punta: emparejar → `task request` → ronda del
  anfitrión como función sobre el dir temporal → argumentos (con `--expect`) aceptados por `run --dry-run`,
  claves limpias, y el replay),
  `tests/lib/agentRemote.test.ts` y el intervalo en `tests/electron/githubAutoPull.test.ts`.
