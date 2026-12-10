# Tareas con agentes: ejecutar desde otro dispositivo («Run en otro equipo»)

- [Piezas](#piezas)
- [Identidades y ajustes](#identidades-y-ajustes)
- [Código de emparejamiento](#código-de-emparejamiento)
- [La petición y su firma](#la-petición-y-su-firma)
- [Doble comprobación con --expect](#doble-comprobación-con---expect)
- [Pedir](#pedir)
- [agent.md nunca se escribe desde la página](#agentmd-nunca-se-escribe-desde-la-página)
- [Confirmaciones en una ventana de main](#confirmaciones-en-una-ventana-de-main)
- [El anfitrión](#el-anfitrión)
- [noteflow run --unattended](#noteflow-run---unattended)
- [Interfaz en la app](#interfaz-en-la-app)
- [Comprobado y sin verificar](#comprobado-y-sin-verificar)

Desde otro dispositivo (el CLI de otro equipo, esta app en un portátil o el móvil) se pide que **un PC con
NoteFlow abierto** (el **anfitrión**) ejecute una o varias tareas. El anfitrión ve la petición al
sincronizar y lanza `noteflow run --unattended` en una terminal **sin ningún diálogo**: no hay nadie
delante. Decisiones de base: GitHub y Cloud a la par (la petición viaja en `agent.md`, como todo), peticiones
**firmadas** con un secreto de emparejamiento, y todos los agentes preset (Claude Code con Remote Control;
los demás en su modo no interactivo). El formato de las claves del bloque:
`.agents/context/agent-tasks/format.md`.

## Piezas

- `electron/agentRemote.ts` (pura): emparejamiento, firma, comprobaciones del anfitrión, argumentos.
- `electron/agentRemoteHost.ts`: la ronda del anfitrión y la petición del solicitante de la app, con disco,
  lock, lanzamiento y diálogos inyectados.
- `agentRunIo.prepareUnattended`: Node, script, dry-run y terminal, sin diálogos.
- Handlers `agent-remote:*` de `main.ts` (IPC en `.agents/context/architecture.md`).
- Renderer: `src/lib/agentRemote.ts`, `src/stores/agentRemoteStore.ts`.
- CLI: `task request`, `devices`, `run --unattended` (sección «Run on another computer» de `cli/noteflow.js`).

## Identidades y ajustes

Todo local, nunca sincronizado.

- **Anfitrión**, `settings.json` → `agentTasks.remote`: `enabled`, `hostId` (10 hex, se crea una vez),
  `name` (por defecto `os.hostname()`, ≤ 40), `permissions`, `agent`, `pairs` (**un par por dispositivo**,
  para poder revocar uno: `{id: 8 hex, label, secret: 64 hex, createdAt}`) y `consumed` (firmas ya
  ejecutadas, FIFO de 500).
- `permissions` (`edits` | `all`): **`all` para un anfitrión nuevo** (`agentRemotePermissionsOf`). Lo
  guardado se respeta (main siempre escribe el valor), y un anfitrión ya encendido sin valor válido sigue en
  `edits`: los permisos nunca se amplían en silencio.
- `agent`: `same` (por defecto y para cualquier valor ausente o inválido) | `claude` | `codex` | `gemini` |
  `opencode`. Nunca un comando o enlace propio ni una app (§ "Con qué agente").
- **Solicitante**, `settings.json` → `remoteHosts`: `[{hostId, name, pairId, secret, pairedAt}]`. Es la
  misma clave para `noteflow devices pair` y para *Add a computer* de la app, así que en un mismo equipo
  comparten los emparejamientos (en Windows es el mismo fichero; con `npm run dev` o en macOS/Linux, no).

**La página no ve los secretos:** `patchAgentTaskSettings` no copia `remote` (como `approved`/`folders`),
`agent-tasks:get-settings` no lo devuelve, `agent-remote:get` da `pairs` sin secreto y sin `consumed`, y
`agent-remote:hosts` da `remoteHosts` sin `pairId` ni secreto. El único secreto que llega a la página es el
código de un par recién creado, una vez (`agent-remote:pair`), para enseñarlo en el modal. Los secretos viven
en claro en `settings.json` (como el token de GitHub del CLI): la protección es el modo `0600`, no un cifrado.

## Código de emparejamiento

`nfrun1.<hostId>.<pairId>.<secretHex>.<base64url(nombre UTF-8)>`. `parseAgentPairingCode` (app y CLI, test
de paridad): exactamente 5 partes, el prefijo, los tres campos hex en minúscula con su longitud, un nombre en
base64url canónico sin relleno de UTF-8 válido que, limpio (una línea, sin caracteres de control ni
U+2028/2029, ≤ 40), no queda vacío; ≤ 400 caracteres.

## La petición y su firma

Claves del bloque: `runOn` (hostId), `runVia` (pairId), `runAt` (ISO), `runSig`.

Firma = **HMAC-SHA256 con clave = el secreto como 32 bytes (hex decodificado)** sobre el texto UTF-8:

```
noteflow-run-request/1\n<hostId>\n<pairId>\n<noteId>\n<taskId>\n<runAt>\n<digest>
```

- `noteId` es el `id` del frontmatter. `digest` = sha256 hex de `agentRequestBody` =
  `<título de la nota>\n<nombre de la sección>\n<texto de la tarea>` (título y sección en una línea: blancos
  colapsados, sin extremos).
- El texto de la tarea (`agentRequestText`, mismo código en `electron/agentRemote.ts` y en el CLI): la
  primera línea como texto (`agentTaskText`: sin 🤖 ni 📅/⏰/🔺), sus continuaciones y las líneas sangradas
  bajo ella **tal cual** (`agentTaskChildren`, el «Details» del encargo de `task start`; sin `\r`), unidas con
  `\n`.
- **Es todo lo de la nota que entra en el prompt de un run desatendido**, y el agente lo ve igual que se
  firmó (el encargo de `task start` y la línea `Note: … · Section: …` del prompt usan el mismo colapso,
  `agentRequestOneLine`). El resto del prompt son reglas fijas, ids y ajustes locales; `run --unattended` no
  admite `--prompt-file` ni `--context-file`.
- Cambiar el texto, lo que cuelga, el título o el nombre de la sección cambia la firma; el estado de la línea,
  no. Así, quien pueda escribir el repo sin el secreto no puede pedir ni alterar una tarea ya pedida. No cubre
  otras tareas ni secciones (no van al prompt).
- Fixture con valores literales en `tests/electron/agentRemote.test.ts`: el móvil lo porta y debe dar lo
  mismo.

## Doble comprobación con --expect

El anfitrión verifica la firma con lo que tiene en disco y pasa el digest verificado de cada tarea al run con
`--expect <id>=<digest>` (repetible; hex, seguro en el `.cmd`). Motivo: entre la ronda y el pull del CLI hay
una ventana en la que la nota puede cambiar.

- `run --unattended` **exige** un `--expect` por cada id y ninguno de más, y bajo el lock, tras su pull,
  recalcula el digest al reclamar: la tarea que no casa no se ejecuta, se cierra `failed` («The task changed
  after it was requested from another device…») y el run sigue con las demás; si no queda ninguna, sale 1 sin
  lanzar nada. El dry-run del anfitrión hace la misma comprobación (`task_changed`).
- El run pasa los esperados a su agente (`NOTEFLOW_RUN_EXPECT`, como `NOTEFLOW_RUN_TASKS`) y **cada `task
  start` dentro del run** vuelve a comprobar su tarea bajo el lock: las siguientes de un lote secuencial y las
  de los subagentes arrancan minutos después tras su propio pull. Si cambió, la cierra `failed` y sale 1 sin
  imprimir el encargo; un id que no es del run se rechaza.
- Trampa: los hijos van verbatim. Si el editor reescribe su sangría (p. ej. al guardar una nota editada en
  otro sitio) entre la petición y la ronda, la firma deja de casar (`bad_signature`).

## Pedir

- **CLI:** `noteflow task request <ids…> --on <nombre|hostId>`, con el ciclo NoteWrite de los demás `task`
  (pull antes, push después, rehecho sobre el remoto con el mismo `runAt`). Solo tareas que
  `agentCanSendTask` permitiría; el CLI sigue aceptando `review` porque no tiene otro modo de devolverla a la
  cola. Las que no estaban en cola vuelven a `queued` y se borra un rechazo anterior. Sin par para ese nombre,
  error que remite a `noteflow devices pair`.
- **App:** el renderer encola las tareas en el editor como Run, espera `settleNoteWrites` y manda
  `{noteId, ids, hostId}`. **Main firma** sobre las líneas que lee de disco (`requestRemoteRun`) y escribe
  `agent.md` bajo el lock (crea el bloque si falta; la carpeta encontrada por nombre tiene que tener ese `id`
  en su frontmatter). Mismas puertas que Run (función activa, nota ni cifrada ni vinculada); no necesita
  carpeta local.
- **Nunca a este mismo equipo** (`own_computer`, en `add-host`, en la petición y en `noteflow devices pair`).

## agent.md nunca se escribe desde la página

Las rutas por las que la página manda nombres de fichero de una nota (`fs:write-note` con `files`,
`deleteFiles`, `expectFiles`, y `notes:write-imported`) pasan por `ensurePageNoteFile` (`main.ts`) =
`ensureSafeNoteFile` + `agentTasksFile.refuseAgentFileFromPage`, que rechaza `agent.md` sin distinguir
mayúsculas (en Windows `Agent.md` es el mismo fichero) y cualquier nombre con `:` (un stream NTFS
`agent.md:x.md` escribiría dentro).

- Motivo: `agent.md` lleva las peticiones firmadas; una página comprometida que vio un secreto (el QR del
  emparejamiento) podría escribir en crudo una petición para este mismo equipo y saltarse `own_computer` y
  las confirmaciones.
- Solo lo escriben main (`agentTasksFile`, bajo el lock) y el CLI. Ningún código de `src/` lo manda por esos
  canales (la carpeta de una nota se reconstruye sin él en `noteUtils.ts`).
- Límite: una sección cuyo id fuera exactamente `agent` ya no se podría guardar; los ids de la app son nanoid.

## Confirmaciones en una ventana de main

Lo que deja a otro dispositivo lanzar agentes aquí se confirma fuera de la página: **activar el
anfitrión**, **elegir `all`** y **crear un emparejamiento** (antes de generar el secreto). La página puede
pedirlo pero no hacerlo sola: sin esto, una página comprometida podía activar el anfitrión con `all`,
emparejar, añadir su propio código como solicitante y lanzar un agente aquí. Cancelar no cambia nada
(`setAgentRemoteHost`, `pairAgentRemoteDevice`).

- Como un anfitrión nuevo arranca en `all`, activarlo con `all` es **una sola** pregunta (`enableAll`), con
  un párrafo que avisa de que los agentes ejecutarán comandos sin preguntar. Activar nunca se salta ese
  aviso.
- La aprobación del comando o enlace propio de Run sigue en `dialog.showMessageBox`
  (`.agents/context/agent-tasks/run.md` § "Lo que el renderer puede conseguir de main").

Decisión: `.agents/decisions/agent-tasks-remote-confirm-window.md`.

### La ventana de confirmación

`confirmInAppWindow` (`electron/confirmWindow.ts`) → `true` solo si se pulsó confirmar. Invariantes de
seguridad:

- `BrowserWindow` hija modal, `sandbox: true`, `contextIsolation: true`, sin Node ni DevTools; navegación y
  `window.open` denegados.
- La página es un `data:text/html` generado en main (`confirmWindowHtml`), **sin ningún script** (CSP
  `default-src 'none'; style-src 'unsafe-inline'`) y con los textos escapados. Su preload
  (`confirmPreload.ts`) no expone nada a la página.
- **La respuesta solo vale de esa ventana** (`event.sender.id` y `event.senderFrame` = su marco principal;
  canales que el preload de la app no expone).
- Un «sí» solo vale pasados 300 ms desde que se ve, para que un clic dirigido a la página de detrás no caiga
  en él. Trampa: a un «sí» temprano main contesta `confirm-window:not-armed` y el preload vuelve a activar los
  botones; sin eso, la ventana modal se quedaba bloqueada con ellos desactivados.
- *Cancel* tiene el foco (Enter = cancelar); `Esc`, cerrarla, o que el padre se oculte o cierre = cancelar.
  Una a la vez: pedir otra con una abierta la enfoca y responde que no.
- Colores: los del tema de la ventana padre, leídos con `executeJavaScript` y comprobados por
  `sanitizeConfirmLook` (contraste mínimo, esquema acorde al fondo); si no pasan, NoteFlow Dark/Light según
  `nativeTheme`. Así una página no puede dejar el aviso ilegible.
- Tests: `tests/electron/confirmWindowLook.test.ts`. Probado en Windows con un driver de Electron; sin probar
  en macOS (hoja) ni Linux.

## El anfitrión

`runRemoteRound`, single-flight en main (`checkRemoteRunRequests`). Solo mira con `remote.enabled` y en una
build con Run en terminal (no Microsoft Store); con el anfitrión apagado **no escribe nada**. Se llama tras
cada `broadcastPullResult` (GitHub y Cloud, también el primer pull), cuando el watcher ve cambiar un
`agent.md` (debounce 2 s), 15 s después de arrancar y cada 60 s. Recorre las notas cuyo `agent.md` contiene
`runOn: <hostId>`.

**Códigos de rechazo**, en este orden (el primero que falla, `judgeRemoteRequests`): `unknown_device`
(`runVia` no es un par de aquí) · `encrypted` / `linked` · `not_queued` si ninguna línea lleva el id ·
`bad_signature` (`timingSafeEqual`) · `expired` (> 24 h, > 5 min en el futuro o `runAt` ilegible) · `replayed`
(en `consumed`) · `disabled` (la función apagada aquí) · `not_queued` (la línea no está `queued` o está
marcada) · `no_folder` (sin carpeta o ya no existe; **no se abre ningún diálogo**) · `unattended_unsupported`.
Luego, por nota: `node_not_found`, `agent_not_found` o `launch_failed` según `prepareUnattended`, cuyo dry-run
es el de **ese mismo run** con los ids y el mismo `--agent`.

### Con qué agente

`agentRemoteAgentOf(settings, remote.agent)` / `agentRemoteRunner` es la única fuente (ronda, argumentos y
Ajustes).

- Con un agente elegido en `remote.agent`, ese decide, sea cual sea *Run with*.
- Con `same`, sale de *Run with* (`agentTasks.launch`): `terminal` → `agentTasks.agent`. Una **app de
  escritorio nunca se abre** para una petición (nadie pulsaría su botón): se usa el CLI de su agente en una
  terminal (`claude-desktop` → `claude`, `codex-app` → `codex`, `opencode-app` → `opencode`); `custom-url` →
  ninguno.
- **Nunca `agentTasks.agent` a secas:** con una app elegida guarda, sin verse, el último agente de terminal
  (con la app de OpenCode elegida, una petición desde el móvil lanzó `codex exec`).
- Luego `agentUnattendedSupported(agente, permisos)`: un comando propio nunca; OpenCode solo con `all`.
- main manda `agent-remote:changed` también al cambiar los ajustes de tareas, para que la fila *Agent* de
  Ajustes siga a *Run with*.

### Orden de llegada

`agent.md` y la sección que re-encoló la tarea son ficheros distintos y un sync puede traer antes el primero.
Con un `runAt` de menos de 10 min (`AGENT_REQUEST_ARRIVAL_GRACE_MS`), `not_queued` y `bad_signature` **no se
escriben**: la petición espera a la ronda siguiente. Los demás códigos no esperan.

### Rechazo y aceptación

- **Rechazo:** `runRejected: <código>` + `runRejectedAt` + `runRejectedBy: <hostId>` (sin él el solicitante no
  sabría qué equipo lo rechazó); se borran las cuatro claves de la petición y la tarea sigue en `queued`. Main
  solo escribe códigos; el texto lo ponen el renderer (`editor.agentTask.remote.reasons`) o el CLI
  (`AGENT_REMOTE_REJECT_TEXT`).
- **Aceptadas:** las de una misma nota van en **un** `noteflow run <ids>`, en el orden de sus líneas. Antes de
  lanzar, sus firmas pasan a `consumed` (un sync que devuelva la petición nunca la ejecuta dos veces) y se
  borran las claves, solo si el bloque sigue con **esa** firma (una petición más nueva espera a la ronda
  siguiente). Se abre la terminal con el mismo script lanzador que Run; si no abre, `launch_failed`.
- Argumentos (`agentRemoteRunArgs`): `run <ids> --unattended --permissions <p> --expect <id>=<digest>…
  --on-finish <ajuste> [--parallel] [--model m] [--effort e] --agent <preset>`. Modelo y esfuerzo son los
  guardados para **ese** agente en `models`/`efforts` (siempre es terminal, aunque *Run with* sea una app).
- La ronda escribe solo `agent.md` (con el lock del CLI, `agentTasksFile.writeAgentFile`, que lo sube); nunca
  `note.md` ni una sección.

### GitHub con anfitrión

El autosync de GitHub sin foco baja de 5 min a 60 s (`githubAutoSyncDelayMs(focused, remoteHost)`; anfitrión
= `remote.enabled` + función activa). Con Cloud no cambia nada: Realtime ya lo trae.

## noteflow run --unattended

`--permissions edits|all` (por defecto `edits`). Solo con tareas y con un preset; un comando propio, u
OpenCode con `edits`, → `unattended_unsupported` (exit 1, también en el JSON del dry-run). Los flags de cada
preset están en `AGENT_RUN_UNATTENDED` (`cli/noteflow.js`):

- Claude Code: `--remote-control=<nombre>` + `--permission-mode acceptEdits` (`edits`) o `auto` (`all`).
  `<nombre>` = `NoteFlow · <título de la primera tarea>`, ≤ 60 caracteres y sin `% ! ^ "`.
- Gemini CLI: `-p` con `--approval-mode auto_edit` / `yolo`.
- Codex: `codex exec` con `--sandbox workspace-write` / `--approve-for-me` (según su documentación, sin
  probar).
- OpenCode: solo `all`, `opencode run --auto`. Motivo: sin `--auto`, su comportamiento ante un permiso «ask»
  no está verificado.
- **Nunca `bypassPermissions` ni `dontAsk`** (hay test).
- El prompt lleva una regla más, en el idioma de la app: con Claude, «el usuario te sigue desde la app de
  Claude: si necesitas algo, `task ask` y pregúntalo en esta sesión»; con los demás, «nadie puede contestar:
  no preguntes; si no puedes seguir, `task fail`».
- Sin el diálogo final: lo que quede `running`/`waiting` se cierra como `interrupted`.
- Cualquier `task start`/`run` que reclame una tarea borra una petición pendiente y su rechazo.

## Interfaz en la app

Ajustes → Agent tasks, grupo *Other computers* (con la función encendida):

- **Requests from other devices** (solo con Run en terminal posible en esta build): interruptor y, encendido,
  *This computer's name*, *Agent* (cambiarlo no pide confirmación: son presets que *Run with* ya puede
  elegir), *Permissions* y *Paired devices*. Bajo *Agent* se avisa de por qué no se ejecutarán (enlace o
  comando propio, OpenCode con *Edits only*) o de que una app en *Run with* se sustituye por su CLI en una
  terminal; el dato viene de main (`agent-remote:get` → `runner`, `runWith`).
- **Pair a device** abre un modal: etiqueta, confirmación en la ventana de main, y luego el QR y el código.
  El QR (`qrcode`, devDependency exacta) se dibuja negro sobre blanco, a propósito fuera de los colores del
  tema, para que se escanee. Con el código a la vista **solo se cierra con *Done* o la ×**: cerrarlo lo
  olvida (`AgentRemoteRows.tsx`).
- Trampa: **el modal coge `Esc` en `window`, fase de captura**, y no lo deja pasar. Si no, con el foco en
  `<body>` tras un clic fuera, el `Esc` llegaba a Ajustes, que se cerraba con el modal y el código. Test:
  `tests/components/agentRemotePair.test.ts`.
- **Computers you can run on**: también en Microsoft Store (pedir no lanza nada aquí). *Add a computer* pega
  un código que valida main.
- **Run on <equipo>**: en el menú del informe (visible si `agentCanSend`), en el ▾ de Run de la barra de
  cola (que existe también sin Run si hay equipos emparejados) y en el popover de la píldora. No está en la
  gota de selección. En la vista de agentes:
  `.agents/context/agent-tasks/agents-view.md` § "Run en otro equipo desde la vista".

### Pedir una cola no pide dos veces

La petición escribe `runOn/runVia/runAt/runSig` en `agent.md`, pero la línea sigue `queued` hasta que el
anfitrión la reclama y sincroniza (un minuto o dos). Por eso los controles que piden **varias tareas** (la
barra de cola, la ▾ de Run del proyecto en la vista de agentes y su botón principal cuando el proyecto *Runs
on <equipo>*) mandan y cuentan solo las tareas en cola **sin petición pendiente**:

- Regla pura `agentRemoteRunPlan` (`src/lib/agentRemote.ts`): pendiente = `agentRemoteStatus` dice
  `requested` o el id está en el conjunto «recién enviadas» de ese control. `agentRemoteSentPending` olvida
  lo que `agent.md` ya muestra pedido o lo que salió de la cola. Una rechazada vuelve a ser enviable.
- `useAgentRemoteRunPlan(noteId, queued, active)` (`useAgentTask.ts`) da `ready` cuando el `agent.md` de la
  nota ya se leyó; antes, los controles esperan deshabilitados.
- **Pedir una sola tarea** (informe, ficha de la vista) no se filtra: es la forma explícita de volver a
  pedirla.
- El Run local no necesita esto: `task start` rechaza la tarea que ya reclamó otro, así que un segundo Run
  puede repartir el lote pero no ejecutar dos veces la misma tarea.
- El móvil tiene la misma regla (`agentProjectRunPlan`).

### La línea de la tarea

- Con una petición pendiente (`runOn`), el chip dice *Requested on <equipo>* en vez de *Queued* y **pulsarlo
  abre el informe** en vez de quitarla de la cola. La casilla sigue siendo la de *Queued* (pulsarla la saca
  de la cola).
- Con un rechazo (`runRejected`), el chip dice *Didn't run on <equipo>* en el tono de *failed* y la casilla
  se dibuja como la de una fallida: casilla y chip abren el informe, que da el motivo. Motivo: una tarea
  `queued` no abre el informe, y una rechazada parecía solo «En cola».
- Reglas puras `agentRemoteChipAction` y `agentRemoteBoxOpensReport`; el estado sale de `useAgentRemoteMark`
  (solo mientras el estado mostrado es `queued`), y lo comparten las tareas de lista y las tarjetas kanban.
  Nombres de equipo: `remoteHosts` y el propio (`agent-remote:get` → `hosts`); si no, los 6 primeros
  caracteres del `hostId`.

## Comprobado y sin verificar

- Comprobado en Windows: `claude --remote-control=<nombre> "<prompt>"` en una terminal nueva arranca la
  sesión, envía el prompt y la sesión aparece en la app de Claude del móvil, desde donde se puede escribir;
  también lanzado como lo hace la app y con la sesión de Windows bloqueada. `--permission-mode` admite
  `acceptEdits, auto, bypassPermissions, manual, dontAsk, plan`. Gemini CLI: `-p` = headless,
  `--approval-mode default|auto_edit|yolo|plan`. OpenCode: `opencode run [--auto] [--model] <mensaje…>`.
- Sin verificar: Codex, OpenCode `run` sin `--auto`, todo macOS y Linux, y una ronda real de punta a punta con
  la app (lo probado es la ronda como función contra un dir temporal con el lanzamiento simulado).
- Tests: `tests/electron/agentRemote.test.ts` (firma con valores literales y paridad con el CLI, código de
  emparejamiento, ajustes no parcheables, cada código de rechazo, espera de 10 min, replay, `--expect`, la
  ronda con disco en memoria, el solicitante y los diálogos inyectados), `tests/cli/agentRemote.test.ts`
  (presets, `--expect`, tarea cambiada entre verificación y claim, punta a punta con `run --dry-run`),
  `tests/lib/agentRemote.test.ts`, `tests/components/agentsViewRemote.test.ts` y el intervalo en
  `tests/electron/githubAutoPull.test.ts`.
