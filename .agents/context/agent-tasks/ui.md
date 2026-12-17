# Tareas con agentes: interfaz en el editor

Decisiones e invariantes de la interfaz de las tareas con agentes en el editor (casilla, chip, informe,
estado en vivo) y del panel de Ajustes. Qué ve y hace el usuario está en
`.agents/context/agent-tasks/product.md`; el formato, el IPC y el mantenimiento en main, en
`.agents/context/agent-tasks/format.md`. Enviar (prompt, barra de cola, selección):
`.agents/context/agent-tasks/send.md`; *Run*: `.agents/context/agent-tasks/run.md`; vista de agentes:
`.agents/context/agent-tasks/agents-view.md`.

Piezas: `AgentTaskChip.tsx` (chip y casilla dibujada), `AgentGlyphs.tsx`, `AgentReportPopover.tsx`,
`useAgentTask.ts`, `agentTasks.css` (en `src/components/Editor/`), `src/lib/agentTaskUi.ts` (reglas puras,
casi todas con test en `tests/lib/agentTaskUi.test.ts`) y `src/stores/agentTasksStore.ts`. El diseño visual
es el listón de la app: sus principios están en la skill `noteflow-features` § «El listón».

- [Activación y coste](#activación-y-coste)
- [El control de estado de una tarea](#el-control-de-estado-de-una-tarea)
- [Glifos, colores y animación](#glifos-colores-y-animación)
- [Fecha límite junto al chip](#fecha-límite-junto-al-chip)
- [Informe](#informe)
- [Descartar y deshacer](#descartar-y-deshacer)
- [Estados en vivo: `agentTasksStore`](#estados-en-vivo-agenttasksstore)
- [Mantenimiento desde el store](#mantenimiento-desde-el-store)
- [Tests](#tests)

## Activación y coste

- **Opt-in total.** Con la función apagada y sin marcadores en las notas, la app no cambia en nada: solo lee
  el ajuste una vez por ventana (`ensureLoaded`).
- **Apagada pero con una tarea que trae marcador** (llegó por sync): el estado se pinta igual (casilla o
  chip), nunca el texto crudo `🤖…`, y abre el informe; no aparece el icono de encargar y **no corre ningún
  mantenimiento** (la app solo lee).
- **Coste en reposo:** las vistas no montan `AgentTaskTrigger` en una tarea sin marcador con la función
  apagada; cada tarea solo lee el interruptor (`useAgentTasksEnabled`), y en un tablero lo lee el tablero, no
  cada tarjeta. `useAgentTasksWatch` no recorre el texto de la nota en cada cambio del `notesStore`: su
  selector entrega el array `sections` (el mismo objeto hasta que la nota se escribe) y el texto se mira con
  `useMemo` solo cuando cambia.

### Panel de Ajustes → Agent tasks

`Settings/AgentsPanel.tsx` (tarjeta de estado y listas), `Settings/AgentsMap.tsx` (el esquema),
`agentRows.tsx` y `AgentRemoteRows.tsx`; textos en `settings.agents`. Sigue el esquema de Ajustes → Sync
(tarjeta con mapa + `SettingsListSection`) con dos decisiones del usuario:

- **Sin iconos en las filas** (`SettingsRow` sin `icon`: sin él no se reserva su caja ni la sangría).
- **El interruptor se queda** en la tarjeta en vez de un botón *Turn on*/*Turn off*; por eso no hay pie con
  *Turn off* como en Sync.

Invariantes:

- *Run unavailable* usa la misma condición que las notas bajo *Run with*: agente de terminal con
  `runTerminal === false` (Microsoft Store) o `runNode === false` (Windows sin Node).
- El esquema usa solo tokens del tema y los tonos de `statusTone.ts`. Sus nodos son botones que llevan a su
  lista; apagada la función, es un `role="img"` con una frase y sus nodos no son pulsables.
- *Open agents view* solo en la ventana principal (`openAgentsView()` de
  `Brain/agents/openInAgentsView.ts`).
- Lo que leen el CLI (`onFinish`, `commit`) y el resto de claves: `.agents/context/agent-tasks/format.md` §
  "Ajustes de la función".

### Interruptor sincronizado

`enabled` vive en `ui-settings.json` → `agentTasks: { enabled }` (solo esa clave; saneado y fusión por clave
en `electron/uiSettings.ts`); el resto de ajustes sigue siendo de cada equipo. Contrato acordado con el
móvil. Decisión: `.agents/decisions/agent-tasks-synced-switch.md`.

- **Tri-estado sin `null`:** ausente = se usa la copia local (`settings.json` → `agentTasks.enabled ===
  true`); `true`/`false` = el sincronizado, que gana (`effectiveAgentTasksEnabled`).
- **Una sola fuente en main:** todo lo que mira `enabled` (`agentTaskSettings`, `agent-run:info`, la puerta
  de *Run*, anfitrión y solicitante de «Run en otro equipo», `remoteHostActive`, la cadencia de GitHub)
  recibe `agentTasksStoredView()` (inyectado como `readAgentTasks`). Nada lee
  `readSettings().agentTasks.enabled` directamente; las escrituras siguen leyendo `settings.json` crudo.
- **Escribir** (`agent-tasks:set-settings` con `enabled`): `ui-settings.json` vía `writeUiSettingsPatch`
  (merge, escritura, `schedulePush`) **y** la copia de `settings.json`.
- **La copia local** sigue al valor sincronizado si el fichero tiene uno y difiere
  (`planAgentTasksLocalCopy`): al arrancar (antes de la siembra) y en cada `agentTasksEnabledMaybeChanged`.
- **Llegar por sync:** `broadcastPulledNotes` (todo pull) y el watcher del dir de notas (rama de
  `ui-settings.json`: el pull del CLI) llaman a `agentTasksEnabledMaybeChanged`, que lee el fichero en modo
  **estricto**: si no se puede parsear (pillado a medio escribir) no hace nada y lo resuelve el siguiente
  evento. Si el efectivo cambió, hace lo mismo que un cambio local (`agentTaskSettingsChanged`: evento
  `agent-tasks:settings-changed`, `agentRemoteBroadcast()` y, si cambia ser anfitrión,
  `scheduleAutoSyncTick()` + `scheduleRemoteRunCheck`).
- **Siembra** (`planAgentTasksEnabledSeed`): si el fichero no tiene la clave y la local es `true`, una vez
  por arranque; sin sync, al arrancar; con sync, tras el primer pull del arranque que va bien
  (`initialPullStatus === 'ok'`), para que el valor remoto ya esté en disco. Solo siembra `true` y nunca
  pisa un booleano sincronizado.
- En el sync, `ui-settings.json` no es fusionable por `id`: sin base gana el remoto entero; con base,
  `mergeMetadata` fusiona por clave (tests en `githubMetadata.test.ts`).
- **Riesgo residual:** un equipo cerrado mientras otro apaga la función, si después un móvil antiguo borra la
  clave, nunca ve el `false`: conserva `true` en su copia local y al arrancar vuelve a sembrar `true` para
  todos. Solo lo cierra que el móvil porte el campo.

## El control de estado de una tarea

Un único control por tarea, en uno de dos sitios: en la casilla los estados que se entienden sin palabras,
a la derecha del texto un chip con el resto. Comportamiento visible: `.agents/context/agent-tasks/product.md`
§ "El estado de cada tarea".

### Casilla dibujada (`AgentTaskBox`)

- Solo se monta para tareas **con** marcador (sin marcador, la casilla de siempre, sin suscripciones).
- Lo decide el estado **mostrado** (`useAgentDisplayState`; un `running` sin señal es `no-signal`):
  `agentBoxGlyph` dibuja `running` sin marcar y `done` marcada; `agentBoxTint` dibuja los que piden atención
  (`waiting`, `review`, `failed`, `interrupted`, `no-signal`) y `accepted`, solo sin marcar, **además** del
  chip. Cualquier otra mezcla (`done` desmarcada, `running` marcada) = casilla normal + chip.
- `done` va en `--cyan`, no en verde, para no confundirse con una casilla marcada a mano.
- La casilla dibujada es un `<button>` que **abre el informe y nunca marca ni desmarca**
  (`agentBoxOpensReport`); por eso el informe de una `done` marcada ofrece *Reopen*. Se dibuja en SVG con
  las medidas de la casilla CSS para alinear con sus vecinas.
- `queued` sin marcar es la casilla **normal** (su clic la saca de la cola), clonada con la clase
  `agent-box-queued`. Un estado desconocido no se dibuja y se marca con un clic.

### Chip y trigger (`AgentTaskTrigger`)

- Va en `.task-actions` tras el botón de fecha. Sin marcador es el icono de encargar (con la función activa,
  editable y sin marcar); si el estado va en la casilla, no pinta nada; si no, el chip de texto
  (`AgentBadge`).
- La tarjeta de ayuda del icono (`TaskHint`) se monta al mostrarse: ninguna tarea se suscribe en reposo a los
  ajustes de *Run* (el nombre del agente sí, un selector por robot, para el `aria-label`). Menciona ▶ Run
  solo si `useAgentRunVisible` (la regla de la barra de cola) lo ofrece. En el kanban, sin tarjeta.
- El clic lo decide `agentChipAction`, con el estado **mostrado** (la línea de una aceptada dice
  `queued`): sin marcador → encarga (id nuevo + `queued`, sin menú intermedio); `queued` → la quita (y descarta el bloque si lo hubiera); cualquier otro → abre el informe. No se pinta en
  notas vinculadas (`plain`). En solo lectura el estado se ve y abre el informe, pero no encarga ni quita.

### El id se genera en el renderer

`newAgentTaskIdFor` (`useAgentTask.ts`), síncrono, sin pasar por main. Motivo: `agent-tasks:new-id` lee y
parsea todas las notas del directorio en cada llamada, demasiado para un clic (el IPC sigue existiendo).

- **Garantía:** distinto de todo id que la ventana conoce: el documento del editor (`agentIdsInDoc`: ítems y
  tarjetas, guardados o no), los marcadores de todas las notas del store y los bloques cargados.
- **No comprueba** marcadores dentro de notas cifradas y bloqueadas (tampoco el CLI) ni bloques de un
  `agent.md` de una nota no abierta cuya línea ya no existe. Con 5 caracteres de 36, chocar con un id
  desconocido es 1 de cada 60 millones; el CLI avisa si encuentra uno repetido.

### Editor estrecho y modo Legible

- Con el editor estrecho el chip se queda en su glifo (el nombre sigue en `title`/`aria-label`). Lo decide una
  container query **con nombre** (`@container agent-pane`) sobre `.agent-pane` (panel de `NoteEditor` y
  scroller de `StickyApp`). Con nombre a propósito: las queries sin nombre de Legible (`index.css`) miden
  `.editor-readable`, que es el mismo elemento.
- **En Legible, en el margen:** desde 58em los botones de la tarea salen al margen derecho, que a esa anchura
  es de ~3em y tapaba el texto. Por eso, en `index.css` (tras el bloque de 58em), para **todas** las tareas:
  mientras el margen no da para las formas anchas, la fecha pasa a su hoja de calendario y el chip a su
  glifo; mientras ni siquiera da para las compactas, los botones vuelven al flujo junto al texto. Los
  umbrales se bajaron a mano tras probarlos (un bloque ancho puede invadir unos 30 px del final de la
  columna). La compactación **no tiene límite inferior**, para que al estrechar solo se compacte (nunca
  entera → compacta → entera). `52em` es `--readable-col` escrito a mano: una query no lee variables.

### Marcar la casilla a mano

La regla es `agentCheckEffect` (pura, con test), evaluada con el estado **mostrado** por
`agentCheckEffectNow`: `queued` / `accepted` → sale de la cola (`unqueued`; el llamador descarta su bloque); `review` /
`failed` / `interrupted` / `no-signal` → `done` conservando el bloque; `running` / `waiting` → `blocked`, no
se marca; `done`, sin marcador o desconocido → solo se marca.

- El clic en la **propia casilla** de los estados dibujados ya no llega a esta regla (abre el informe), y el
  de una `queued` solo la saca de la cola sin marcarla. La regla vale para los demás caminos: marcar el
  padre (`listItemMove.ts` → `checkSubtasks`) y **soltar una tarjeta en la columna de hechas**
  (`kanbanOps.moveCard` → `checkedCard`), que es un gesto deliberado de cerrar y se mantiene a propósito.
- Una subtarea `blocked` no se marca, **ni su subárbol** (lo que cuelga de ella es el detalle de su
  encargo); una tarjeta `blocked` no se mueve (el tablero vuelve tal cual). `toggleTask` devuelve `closed` y
  `unqueued`.
- La regla es inyectable (`AgentCheckRule`; por defecto `agentCheckByLine`). El editor pasa
  `agentCheckRuleOf(editor)`, que en una nota cifrada usa el estado de la línea y si no
  `agentCheckEffectNow`, leído del `storage` al aplicarse. Así marcar un padre con una subtarea `running` hace
  lo mismo que su propia casilla, sin depender de si hay informes cargados de otras notas (`settled` es
  global).

### Estado y casilla en una transacción

Estado y casilla van siempre en **una** transacción, para que un `Ctrl+Z` deshaga los dos y nunca quede una
tarea `done` sin marcar: en la lista, `setTaskChecked` / `toggleTask` (`lib/listItemMove.ts`) aceptan
`extraAttrs`; en el kanban, un solo `updateAttributes`.

### El bloque sigue a la línea, también al deshacer

`DeadlineTaskItem.onTransaction` mira cada transacción **local** que cambia el documento (no las de
`preventUpdate`, que es contenido de disco) con `agentMarkerChanges` (`lib/agentTaskNodes.ts`: solo lee los
nodos alrededor del rango cambiado, así que escribir cuesta casi nada) y, tras el dispatch (microtarea),
llama a `agentTasksStore.followLines(noteId, {changed, appeared})`. Decisión:
`.agents/decisions/agent-tasks-undo-follows-line.md`.

- Se reconcilian los ids con estado cambiado o que **vuelven**, solo si hay bloque cargado o los descartó
  esta ventana; se comprueba **antes** de `settleNoteWrites`, así un id recién encolado no cuesta IPC ni
  vacía el guardado pendiente.
- Un id repetido en varias líneas cuenta con todos sus estados (cuál vale lo decide main,
  `agentLineStates`).
- Los ids que **se van** no hacen nada aquí: su bloque queda huérfano y lo recoge la regla de 7 días.
- `reconcileTask` espera a que la edición esté escrita y pide `agent-tasks:reconcile`: main lee el estado de
  la línea **en disco**, no el que le dicen. Las acciones siguen llamando a `reconcileAgentReport`
  explícitamente (cubre un bloque que aún no está en `byId`; la segunda llamada es un no-op).
- Las operaciones de `agent.md` de una nota (`dismissTask`, `reconcileTask`, `followLines`) van **en serie**
  (`serial` en el store), en el orden pedido.

### Tarjetas kanban

Mismos componentes y comportamiento que en la lista (`KanbanParts.tsx`, `KanbanBoardView.tsx`). Las
tarjetas se direccionan por posición y cualquier edición las mueve, así que el menú abierto y sus acciones
localizan la tarjeta **por id de tarea** (`agentCardRef`).

## Glifos, colores y animación

- **Glifos "Órbita"** (`AgentStateGlyph`): un anillo que se va llenando según el estado; un estado
  desconocido es un anillo punteado vacío. `AgentTaskBoxGlyph` dibuja la casilla en curso / hecha y
  `AgentHandOverGlyph` el gesto de encargar (píldora de selección).
- **Colores:** uno por estado, siempre de variables del tema, por la clase `.agent-tone--<tono>` (fija
  `--c`). Un estado que esta versión no conoce se enseña **tal cual está escrito**, en neutro.
- **Todas las animaciones** se apagan con `prefers-reduced-motion`.
- Las animaciones de glifos van con `steps()`: las lentas (latido, desvanecido, brillo) a ~12 fps, las de
  *en curso* (giro, borde que corre) a ~24 fps, y el trazo del botón de la barra de título
  (`.titlebar-brain-busy`) a ~15 fps. Decisión: `.agents/decisions/agent-tasks-glyph-fps.md`.
- Estilos en `src/components/Editor/agentTasks.css`; el cuerpo del informe reutiliza `.chat-md.prose-editor`.

## Fecha límite junto al chip

`TaskDueBadge.tsx` (reglas `dueUrgency` / `dueLabelKind` en `taskBadge.ts`, con test) pinta dos formas: en
texto por defecto, y como hoja de calendario cuando en la misma fila hay un chip de agente **con texto**. El
componente pinta las dos y el CSS elige con `:has()` (`.task-actions:has(.agent-chip)`,
`.kanban-card-meta:has(.agent-chip)`): así sigue al chip sin suscribirse a nada. La urgencia se mide contra la
fecha **local** (`todayISO`), no la UTC.

## Informe

`AgentReportPopover`: `role="dialog"` en un portal a `<body>`. Lo mismo vale para la ficha de la vista de
agentes cuando reutiliza piezas (`AgentChangedFiles`, figuras, pliegue de la línea de tiempo).

### Colocación y ancho

- Mecánica igual que el menú de tarea: `taskMenuPosition` al abrir y luego solo sigue a su control
  (`followTaskMenu`, solo en vertical); `Esc`, clic fuera o volver a pulsar el control lo cierran; `Tab` no
  sale; sus teclas no llegan al editor (`OWN_KEYS_PROPS`).
- Abierto desde la casilla alinea su borde **izquierdo** con ella (`data-agent-anchor="start"`); desde el
  chip, el derecho.
- El ancho que el usuario arrastra dura la visita: se descarta al cerrar.
- **Sigue al control vivo:** un cambio de estado con el informe abierto cambia el control del que cuelga
  (caja dibujada ↔ chip) y React sustituye el elemento; el desconectado mide 0 × 0 y el informe saltaba
  arriba de la ventana. Por eso los controles que lo abren llevan `data-agent-report-for=<id>`, y
  `liveAnchor` busca, si el disparador ya no está en la página, el control de ese id en la misma tarea
  (primero del mismo lado) y lo adopta; sin ninguno, el informe se queda donde está.

### Cabecera: progreso, tokens y coste

- **Barra de progreso** (`percent`, `agentPercent`): **solo en vivo** (`agentIsLive`: `running` y
  `waiting` con señal), aunque el bloque conserve el valor. Va en la fila del nombre del estado, no al lado
  de todo el bloque, a propósito: así la línea `máquina · duración` conserva el ancho entero (al lado, la
  barra le comía la duración, que es lo que más importa). Es un `role="progressbar"`.
- **Tokens y coste** (`usage`, `agentUsage`): en todos los estados con dato menos `queued`. El agente con su
  modelo y esfuerzo (`agentRanWith`) **no** sale mientras trabaja; terminada, va **detrás del importe**
  (decisión del usuario). Números con `Intl` según el idioma: `≈` normal, `<` por debajo de un céntimo, `≥`
  si algún modelo no tiene precio; sin ningún precio, solo los tokens. El tooltip desglosa por modelo y dice
  que es una estimación a precio oficial de API y, si el agente no ha cerrado, que está medido en su último
  aviso.
- El texto de la tarea es el de la **línea** (`taskLineText`, con un salto dentro de la tarea leído como
  espacio); si está vacío, el `title` del bloque.

### Línea de tiempo

`agentThread` (puro): **solo lo que dice el bloque**, sin inventar eventos ni horas.

- Cada `report` a su hora (`progressLog`) mientras trabaja, sin señal o ya cerrada, pero **no** en `queued`
  ni en un estado desconocido (reencolada, el bloque conserva el intento anterior). Un report solo con
  `--percent` no es evento. Las entradas anteriores al `startedAt` son de otro intento y no salen.
- `progress` sale como "ahora" solo si no es el último texto del histórico (lo escribió un CLI anterior a
  2.32), comparado con el mismo recorte que el CLI (`agentProgressLogText`). **No** se deduce de
  `lastSignal`, que el latido de `noteflow run` mueve.
- La pregunta de `waiting` va a la hora de `askedAt` (sin ella, sin hora); las preguntas ya contestadas no
  quedan, porque `ask` no escribe en el histórico.
- **No hay evento "encargada"**: `createdAt` es cuando el CLI escribió el bloque, a menudo al empezar.
- Cada evento enseña **fecha y hora siempre**, también los de hoy (petición del usuario), aquí y en la ficha de
  la vista de agentes. Con el informe estrecho, la hora baja bajo la fecha en vez de quitarle ancho al texto.
- Pliegue (`foldAgentThread`): con más de 8 avisos se ven los 5 últimos y un botón para el resto.
- Una tira de datos recoge lo que ningún evento lleva (la rama sin *Started*, los recuentos sin
  *Finished*).

### Ficheros cambiados, informe del agente e imágenes

- **Ficheros cambiados** (`AgentChangedFiles.tsx`, `agentChangedFiles`, `agentShortPaths`): solo si el
  bloque tiene `finishedAt`. Motivo: un CLI anterior a 2.28 no borra `gitFiles` al reclamar, pero sí
  `finishedAt`, así que una tarea que vuelve a correr no enseña la lista del intento anterior. Si dos rutas
  acortadas se leerían igual, conservan la carpeta padre y, si aun así chocan, la ruta entera.
- **Informe del agente:** plegado bajo la línea de tiempo; el botón de desplegar solo sale si no cabe.
  Renderizado con `htmlFromMarkdown`. Sin informe, un texto que distingue: aún trabajando, terminó sin
  informe, el bloque **no ha llegado a este dispositivo** (el marcador viaja en la sección y puede llegar
  antes que `agent.md`), en cola o nota cifrada.
- **Imágenes y dibujos** (`agentReportFigures.ts`, `AgentFigureViewer.tsx`): las imágenes salen de
  `htmlFromMarkdown`; un dibujo, en HTML estático, sería solo su texto, así que `useAgentReportFigures` lo
  pinta con la vista previa estática del editor (`drawingPreview`). Se carga perezoso y **nunca en una
  sticky**, que no carga Excalidraw. En el informe, el `Escape` del visor no cierra el informe
  (`agentFigureViewerOpen()`), un clic dentro del visor no cuenta como «fuera» (`AGENT_FIGURE_VIEWER_CLASS`)
  y `onLayout` vuelve a medir el pliegue cuando carga una imagen o se pinta un dibujo.

### En cola y nota cifrada

- **En cola no se enseña nada del intento anterior.** Una tarea devuelta a la cola conserva en su bloque
  `startedAt`, `failReason`, el informe… hasta que un agente la empieza. Con el estado mostrado `queued` el
  informe solo pinta el título y el texto de *en cola*. **`agent.md` no se toca al re-encolar**, a
  propósito: un `Ctrl+Z` de *Back to the queue* devuelve la línea a `failed` y `followLines` reconcilia el
  bloque, que recupera su motivo y su hora (si se hubieran borrado, el deshacer los perdería).
- **Aceptada, lo mismo:** el sitio del bloque con el intento anterior lo ocupa quién la tiene
  (`useAgentAccepted`), leído de la clave `accepted`, no de `machine`/`agent`. *Back to the queue* no cambia
  la línea, así que no la sigue `followLines`: pide `releaseTask` al store, y un `Ctrl+Z` no la devuelve.
- **Nota cifrada** (también desbloqueada): no guarda informes, así que el estado que se enseña es **el de la
  línea tal cual** (`useAgentDisplayState(id, estado, encrypted)` no deduce *No signal* de un bloque que
  nunca va a estar, ni *Accepted*), en el chip, la casilla y el informe, que lo explica. El editor lo sabe por
  el `storage` de `taskItem` (`useAgentEditorEncrypted`); lista y kanban lo pasan como `encrypted`. La regla de la casilla
  sigue al mismo estado (§ "Marcar la casilla a mano").

### Pie y acciones

- `agentFootLayout` (puro): *Copy id* y *Discard* como iconos a la izquierda; a la derecha la acción que el
  estado espera (`agentPrimaryAction`, `PRIMARY_BY_STATE`; si no hay, *Run* si se ofrece), la siguiente
  como secundaria y el resto plegadas a icono (nombre en tooltip y para lectores de pantalla).
- Si el pie no cabe en una línea, la secundaria también se pliega (se mide al pintarse y se recuerda por
  estado + acciones); si aun así no cabe, lo que baja de línea va **a la derecha**, nunca suelto a la
  izquierda.
- Las acciones las decide `agentReportActions` (puro); *Copy prompt* y *Run* entran en el mismo reparto. En
  solo lectura, solo *Copy id* y *Open in Claude* (no cambian la nota). *Reopen* solo la pinta un llamador
  que pasa `onReopen` (lista y kanban).
- *Discard* pide confirmación en el propio pie solo si un agente puede seguir trabajando (`running`,
  `waiting`, `no-signal`, `accepted` o desconocido: `agentDismissNeedsConfirm`).

### Open in Claude

Abre en Claude Desktop la conversación del agente (acción `openSession`). Decisión, con lo descartado para
la terminal: `.agents/decisions/agent-tasks-open-in-claude.md`.

- Sale si el bloque trae un `desktopSession` válido **y** la tarea se empezó **en este equipo**
  (`agentDesktopSessionHere(meta, host)`; `host` = el `os.hostname()` que main devuelve con cada
  `agent-tasks:read`). En otro equipo **no se enseña**, ni deshabilitado: la cabecera ya dice dónde corrió.
- En una aceptada, la sesión y la máquina salen de `accepted`, nunca del intento anterior (también en main).
- Principal mientras un agente tiene la tarea (`accepted`, `running`, `waiting`, `no-signal`: un agente de
  escritorio callado suele estar parado en algo que solo enseña esa ventana, como un permiso); secundaria después.
- **El renderer solo nombra la nota y la tarea** (`agent-tasks:open-session(dirPath, id)`): main relee el
  bloque en disco, valida id y máquina y construye él `claude://code/continue?session=<id>`
  (`agentSessionLink`). Si no se abre, la línea de aviso del pie dice por qué (`open_failed`, `no_session`).

### El informe es contenido de terceros

Lo escribe un agente externo y se pinta con `innerHTML`. `htmlFromMarkdown` escapa el texto y **todo valor
que interpola en un atributo** (`escapeAttr` en `markdownHtml.ts`: el lenguaje de un fence, anotaciones de
tarea, anchos de tabla). El lenguaje se escapa, no se recorta, para que el round-trip a markdown no cambie.
Al añadir una interpolación nueva en un atributo, escaparla.

## Descartar y deshacer

- **Sin carreras** (`agentTasksStore.dismissTask`): el componente quita **primero** los atributos del nodo;
  el store espera a que esa edición esté escrita (`settleNoteWrites`) y solo entonces pide
  `agent-tasks:dismiss`, y **solo si ninguna línea de la nota lleva ya el id** (un `Ctrl+Z` en medio
  conserva el informe).
- **Se deshace con su informe:** main guarda en memoria el bloque que borra cada `dismiss` (`dismissedBlocks`
  en `electron/agentTasksFile.ts`: por carpeta + id, los 200 más recientes, mientras dure el proceso).
  `reconcileAgentBlock`, si no hay bloque pero sí el marcador en una línea en disco, lo **devuelve** con el
  estado de la línea y sin `orphanedAt`; un bloque nuevo en disco para ese id (un agente lo volvió a empezar)
  gana y el guardado se olvida. El renderer solo recuerda qué ids descartó y aún no han vuelto
  (`discardedIds`).
- Al cifrar una nota se olvidan sus bloques guardados, también si ya no tenía `agent.md` porque el descarte
  borró su último bloque (`hasDismissedAgentBlocks`).
- Un informe solo se pierde si se deshace tras reiniciar la app (entonces tampoco hay historial de deshacer).

## Estados en vivo: `agentTasksStore`

Guarda los ajustes y los bloques de `agent.md` de las notas **vigiladas**: una nota normal (ni vinculada ni
cifrada) que algún editor de la ventana muestra **y** que lleva algún marcador o tiene la función activada
(`useAgentTasksWatch`, con recuento de referencias) y, de forma **pasiva**, las de los proyectos que muestran
la vista de agentes o la lista de la barra de título (`useAgentReportsWatch`).

- Lee al abrir y con cada `agent-tasks:changed` de su carpeta. Las notas se identifican por **nombre de
  carpeta** (`agentDirKey`): main y el store pueden escribir la misma ruta con separadores distintos.
- Los bloques se indexan por id (`byId`; un id es único en todo el dir), así el chip no necesita saber de qué
  nota es. El editor dice a sus tareas de qué nota son por el `storage` de `taskItem` (`setAgentNoteId`).
- **Gracia al soltar** (`AGENT_WATCH_RELEASE_GRACE_MS`, 60 s): la vigilancia y sus bloques se quedan un
  minuto tras soltarla, al día; volver a vigilarla cancela el temporizador. Una vigilancia pasiva que vuelve
  dentro de la gracia no relee (sí lo hace si su lectura había fallado).
- **Vigilancias pasivas** (`passive: true`, `watchMany`): solo muestran tareas, así que su primera lectura
  corre el mantenimiento solo si le toca por intervalo. El **primer editor** de la nota (`openers` de 0 a 1)
  lo fuerza aunque la nota ya estuviera vigilada; un segundo panel no.
- La ronda forzada **siempre corre sobre una lectura pedida en ese momento** (`forceMaintain`; una lectura
  en camino pierde por `seq`). Motivo: `discardable` depende de `discardAfterDays` tal como estaba en esa
  lectura, y cambiar el ajuste no relee ni emite `agent-tasks:changed`; una respuesta vieja descartaría
  informes con un plazo que ya no rige.
- `maintainedAt` y `maintaining` se guardan **por nota, fuera de la vigilancia**: una vigilancia nueva sabe
  que el intervalo no ha pasado, y una soltada a media ronda y vuelta a crear no lanza otra a la vez.
- **Cargas en lote** (`watchMany`): las respuestas de las vigilancias que empiezan juntas entran en **un solo
  `set`**, para un único re-render sin que los grupos se reordenen proyecto a proyecto.
- **`accepted`** se deriva con `agentTaskDisplayState`, en el mismo sitio que `no-signal`.
- **`no-signal`** se deriva con `agentDisplayState(estado de la línea, lastSignal del bloque, staleMinutes,
  now)`. `now` es un reloj del store que avanza cada minuto **solo mientras algún bloque vigilado está
  `running`/`waiting` o tiene una marca `accepted`** (`hasLiveAgentBlocks`), que también caduca. Una tarea en
  curso **sin bloque** se enseña como sin señal solo cuando las lecturas han terminado, para que no parpadee al abrir.

## Mantenimiento desde el store

Tras cada lectura: `agent-tasks:maintain` con los ids que la nota conserva en memoria y después el descarte
por plazo (reglas y orden en `.agents/context/agent-tasks/format.md` § "Mantenimiento"). Solo con la función
activada y si la nota tiene bloques. Frenos (`agentMaintenanceDue`, puro):

- nunca dos rondas a la vez;
- nunca con una edición de la nota esperando en su debounce (`hasPendingEdits`: el contenido del store no
  sería el del editor);
- como mucho una ronda por minuto y nota, salvo la de abrir la nota en un editor; así el
  `agent-tasks:changed` que provoca su propia escritura no arranca otra.

El plazo no se reevalúa con la nota abierta sin cambios: se aplica al abrirla o al siguiente cambio.

## Tests

`tests/lib/agentTaskUi.test.ts` (reglas puras y paridad de lecturas con el CLI),
`tests/lib/agentTaskNodes.test.ts` (`agentIdsInDoc`, `agentMarkerChanges`, `followLines` tras acciones,
`Ctrl+Z` y `Ctrl+Y`), `tests/stores/agentTasksStore.test.ts` (vigilancia, gracia, `watchMany`, pasivas,
reloj, mantenimiento sin bucle, orden marcador → bloque, serie), `tests/components/agentTaskChip.test.ts`
(chip y casilla por estado, informe, barra solo en vivo), `tests/components/agentTaskEncryptAndIds.test.ts`,
`tests/components/taskBadge.test.ts`, `tests/lib/listItemMove.test.ts` (casilla en subtareas, un solo
deshacer), `tests/electron/agentTasksFile.test.ts` (`agentSessionLink`, descartar + deshacer) y
`tests/lib/markdownHtml.test.ts` / `editorRoundTrip.test.ts` (atributos escapados).
