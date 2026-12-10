# Tareas con agentes: interfaz en el editor

## Tareas con agentes: interfaz (chip, menú del informe, estados en vivo)

Fase 2b (2026-11-20). Formato, marcador e IPC: `.agents/context/agent-tasks/format.md` § "Tareas para agentes". Aquí, las
decisiones de la interfaz; enviar tareas a un agente (prompt copiado, barra de cola, botón sobre la
selección) está en la sección siguiente. Piezas: `AgentTaskChip.tsx` (chip de texto y casilla dibujada),
`AgentGlyphs.tsx` (glifos SVG), `AgentReportPopover.tsx` (informe), `useAgentTask.ts` (hooks y helpers del
editor), `agentTasks.css`, `src/lib/agentTaskUi.ts` (reglas puras) y `src/stores/agentTasksStore.ts`
(estado en vivo). **Rediseño visual 2026-11-21** (prototipo elegido por el usuario: glifos "Órbita", variante
"E · Mixta" para la tarea, fecha "Texto"/"Taco", informe "R1 · Ficha" con la línea de tiempo de "R2", barra
"Q1 · Recuento", selección "S2 · Gota"): lo que sigue describe ese diseño.

- **Opt-in total.** `agentTasks.enabled` (Ajustes → **Agent tasks**, entrada propia del grupo *Your notes*
  de la barra de Ajustes (encima de *Data*), icono `Bot`; apagado por defecto, independiente de que la IA
  de la app esté configurada). **El interruptor se sincroniza** (desde 2026-12-06; antes era local de cada
  dispositivo) — ver «Interruptor sincronizado» justo debajo; el resto de opciones de la función siguen
  siendo de cada equipo. Hasta 2026-12-02 colgaba de Ajustes → IA → "Your
  notes and AI"; se sacó a su panel (`Settings/AgentsPanel.tsx`, textos en `settings.agents` de i18n).
  **El panel** sigue el prototipo **«A2 · Circuito + listas»**, elegido el **2026-12-03** (el HTML vive
  fuera de git, en `docs-ai/prototipos/ajustes-agentes/`): el esquema de Ajustes → Sync —tarjeta de estado con
  mapa tipo `SyncMap` + listas `SettingsListSection`— pero **sin iconos en las filas** (requisito del usuario).
  - **Tarjeta de estado** (`AgentsPanel.tsx`): el **interruptor** de la función (`SettingsToggle`, el usuario
    pidió conservarlo frente a un botón *Turn on*/*Turn off*; por eso no hay pie con *Turn off* como en Sync),
    el título y un `StatusBadge` — *Ready* (ok), *Run unavailable* (warn: agente de terminal con
    `runTerminal === false` —Store— o `runNode === false` —Windows sin Node—, la misma condición que las notas
    `runStore` / `runNoNode` bajo *Run with*), *Off* (neutral) —, una línea de datos (*Run opens <agente> in a
    terminal* / *…with the prompt written* · *set up on each device* —la configuración de *Run* es de cada
    equipo; el interruptor se sincroniza—; el motivo si no está disponible; apagada,
    `intro`) y, activa y en la ventana principal, **Open agents view** (`PRIMARY_BUTTON`; `openAgentsView()`
    de `Brain/agents/openInAgentsView.ts`: modo *Agents* + `setBrainView(true)`, y cierra Ajustes).
  - **El esquema** (`Settings/AgentsMap.tsx`, solo tokens del tema y los tonos de `statusTone.ts`): *Your
    task* (`AgentStateGlyph` queued) → conector con chip *▶ Run* → nodo del agente (borde acento + anillo;
    debajo *Terminal*/*App* · modelo con `agentModelShown` si no es el por defecto · esfuerzo en minúsculas) →
    conector con *in parallel*/*one after another* → *When finished* (glifo review/done; *To review*/*Checked
    off* · *commit*/*no commit*); debajo, una rama a *Other computers* (*receives from N devices* si es host
    activo, con *· without asking* en ámbar con *Everything*; *asks <equipos>*; si no, *none* y nodo
    discontinuo atenuado). Conectores sólidos en acento cuando aplica, discontinuos en gris apagada; el de *Run*
    discontinuo en ámbar con el motivo corto (*needs Node.js* / *no terminal*) si no está disponible, y con un
    punto que lo recorre si está listo (`.agents-map-live` en `index.css`, oculto con reduced motion). Los
    nodos son `<button>` con `aria-label` que llevan a su lista (`scrollIntoView` + `.agents-flash`, sin
    animación con reduced motion); apagada la función el esquema entero va a `opacity .55`, es un `role="img"`
    con una frase y sus nodos no son pulsables. Por debajo de 540 px de ancho (ResizeObserver) se apila en
    vertical. Apagada: bajo la tarjeta, `whatTurnsOn` + `scope`, y nada más.
  - **Listas** (activa): `SettingsRow` sin `icon` (en `ui.tsx` el icono es opcional; sin él no se reserva su
    caja ni la sangría de `children`, y la acción baja bajo el texto en ancho estrecho). Cada fila: título,
    una descripción que **dice lo que hace el valor elegido** y el control a la derecha; notas y avisos
    (`AgentNote` de `agentRows.tsx`) dentro de la fila.
    - **Run** (summary: el agente): **Run with** (+ los avisos de Microsoft Store / sin Node.js —color de
      aviso, impiden *Run*—, el de OpenCode y, si se eligen, los campos *Command* / *Link* propios con sus
      notas de privacidad y confirmación), **Model** y **Effort** (`.agents/context/agent-tasks/run.md` § "Tareas con agentes: ejecutar") y
      **Several tasks** (`batchMode`: *One after another* / *In parallel*, por defecto *In parallel* —
      `.agents/context/agent-tasks/send.md` § "Tareas con agentes: enviar").
    - **When finished:** **The task** (`onFinish`: *Leave for review* / *Check it off*, por defecto *Leave
      for review* — lo lee el CLI; en el ▾ de Run se llama *When finished*), **Git commit** (`commit`: *Leave
      uncommitted* / *Commit*, por defecto *Leave uncommitted* — lo lee el CLI: `.agents/context/cli/core.md` § CLI "Tareas para agentes",
      briefing) y **Reports** (`discardAfterDays`, campo numérico; `0` = *never*).
    - **Other computers** (`.agents/context/agent-tasks/remote.md` § "Tareas con agentes: ejecutar desde otro dispositivo"): *Requests from other
      devices* y, encendido, sus opciones como filas de la misma lista; luego *Computers you can run on*
      (`AgentRemoteRows.tsx`).
  - **Interruptor sincronizado** (2026-12-06, contrato acordado con el móvil, que lo porta en paralelo):
    vive en `ui-settings.json` → `agentTasks: { enabled }` (solo esa clave; saneado/merge por clave en
    `electron/uiSettings.ts`), no en `settings.json`. Tri-estado sin `null`: **ausente** = se usa la copia
    local (`settings.json` → `agentTasks.enabled === true`); `true`/`false` = el sincronizado, que gana
    (`effectiveAgentTasksEnabled`, pura). **Una sola fuente en main:** todo lo que mira `enabled`
    (`agentTaskSettings`, `agent-run:info`, la puerta de *Run*, el anfitrión y el solicitante de «Run en
    otro equipo», `remoteHostActive` y la cadencia de GitHub) recibe `agentTasksStoredView()` = el objeto
    de `settings.json` con `enabled` sustituido por el efectivo (inyectado: `readAgentTasks` de los deps,
    `AgentRunHost.readAgentTasks`); nada lee `readSettings().agentTasks.enabled` directamente, y las
    escrituras siguen leyendo `settings.json` crudo. **Escribir** (`agent-tasks:set-settings` con
    `enabled`): `ui-settings.json` vía `writeUiSettingsPatch` (lo mismo que `ui-settings:set`: merge,
    escritura, `schedulePush`; sin `notes-updated`, que nada del renderer necesita para esto) **y** la copia
    de `settings.json`. **La copia local** sigue al valor sincronizado siempre que el fichero tenga uno y
    difiera (`planAgentTasksLocalCopy`, pura): al arrancar (antes de la siembra; recoge lo que trajo el pull
    del CLI con la app cerrada) y en cada `agentTasksEnabledMaybeChanged`; sin valor sincronizado no se toca. **Llegar por sync:** `broadcastPulledNotes` (todos los pulls, GitHub y Cloud, auto y
    manuales) y el watcher del dir de notas (rama de `ui-settings.json`: el pull del CLI, otro proceso)
    llaman a `agentTasksEnabledMaybeChanged`, que lee el fichero en modo estricto (si no se puede leer o
    parsear —pillado a medio escribir— no hace nada: ni copia, ni aviso, ni último visto; el siguiente evento
    lo resuelve), pone la copia local al día y, si el efectivo cambió respecto al último visto, hace lo mismo
    que un cambio local (`agentTaskSettingsChanged`):
    `agent-tasks:settings-changed` con los ajustes efectivos (el store aplica y, si cambia `enabled`, vuelve a
    pedir `agent-run:info`), `agentRemoteBroadcast()` y, si cambia si este equipo es anfitrión,
    `scheduleAutoSyncTick()` + `scheduleRemoteRunCheck`. **Siembra** (`planAgentTasksEnabledSeed`, pura):
    si el fichero no tiene la clave y la local es `true`, una vez por arranque — sin sync configurado, al
    arrancar; con sync, tras el primer pull del arranque que va bien (`initialPullStatus === 'ok'`, sin
    errores ni `incomplete`), cuando el valor remoto, si lo hay, ya está en disco y la siembra es una edición
    local normal encima. Solo `true`: ausente y `false` se leen igual, y sembrar `false` podía ganar a un
    `true` que otro equipo sembrase a la vez. Nunca pisa un booleano sincronizado. En el sync,
    `ui-settings.json` no es fusionable por `id`: sin base gana el remoto entero (copia de lo local en los
    backups); con base, `mergeMetadata` fusiona por clave (así un `enabled` de un lado y un
    `editor.fontSize` del otro se conservan los dos; de un choque real gana el remoto) — tests en
    `githubMetadata.test.ts`. El CLI no lee `enabled` (no cambia).
    **Riesgo residual:** un equipo que esté cerrado mientras B lo apaga y después un móvil antiguo borra la
    clave nunca ve el `false`: conserva `true` en su copia local y, al arrancar, vuelve a sembrar `true` para
    todos. Solo lo cierra el port del campo al móvil.
  **Apagado y sin marcadores en las notas, la
  app no cambia en nada**: lo único que hace es leer el ajuste una vez por ventana (`ensureLoaded`).
  **Apagado pero con una tarea que trae marcador** (llegó por sync): el estado se pinta igual (casilla o
  chip) — nunca el texto crudo `🤖…` — y abre el informe; lo que no aparece es el icono de "apuntar" en las tareas sin
  marcador, y **no corre ningún mantenimiento** (la app solo lee).
- **Un único control de estado por tarea, en uno de dos sitios** (variante "E · Mixta"):
  - **En la propia casilla** (`AgentTaskBox`) los dos estados que se entienden sin palabras
    (`agentBoxGlyph`, puro): **`running` con la casilla sin marcar** — el borde de la caja "corre" (rect con
    `pathLength=40`, `stroke-dasharray 9 31`, `dashoffset` animado, `--cyan`) — y **`done` con la casilla
    marcada** — caja, tick y una chispa grande en la esquina, todo en `--cyan` (azul, para no confundirse
    con una casilla marcada a mano, que es verde). Esa caja es un `<button>` que **abre el
    informe y nunca marca/desmarca** (por eso el informe de una `done` marcada ofrece *Reopen*, abajo), con
    `title`/`aria-label` = *Agent task: <estado>. Open the report*. Se dibuja en SVG a 14 px con las mismas
    medidas que la casilla CSS (borde 1,5, radio 3) para que alinee con sus vecinas. Lo decide el estado
    **mostrado** (`useAgentDisplayState`): un `running` sin señal pasa a la casilla
    *sin señal* (abajo) + chip *No signal*. Cualquier otra mezcla (`done` desmarcada, `running` marcada) = casilla normal + chip.
    Solo se monta para tareas **con** marcador (sin marcador, la casilla de siempre: sin suscripciones).
    Los estados que piden atención (`agentBoxTint`, puro: `waiting`, `review`, `failed`, `interrupted`, `no-signal`,
    solo **sin marcar**) también se **dibujan en la casilla** como el «Satélite» (D) del prototipo, en el
    color de su chip y **además** del chip de texto: `review` y `failed` = caja con un **punto en la
    esquina** superior derecha (anillo del color del fondo, como la chispa); `waiting` = la caja **brilla**
    (`drop-shadow` animado) y su punto **late**; `interrupted` = **barras de pausa** dentro de la caja;
    `no-signal` = borde de **puntos que se desvanece** (`.agent-g-fade`)
    (mismo `<button>` `agent-box agent-box--<tono>`; 2026-11-23, sustituye a la caja solo teñida).
    La casilla dibujada hace **lo mismo que el chip**: su clic **abre el mismo informe** y no marca
    (`agentBoxOpensReport`, puro: `blocked` o dibujada, sin marcar; petición del usuario, 2026-11-23;
    `no-signal`, que antes se cerraba con un clic, desde 2026-11-25), anclado por su borde
    izquierdo (`data-agent-anchor="start"`). Cerrarla es *Mark as done* del informe (lo ofrecen todos esos
    estados). `queued` sin marcar sigue siendo la **casilla normal** (un clic: sale de la cola sin
    marcarse), pero `AgentTaskBox` la clona con la clase `agent-box-queued`: borde discontinuo + chispa
    en `--accent` en la esquina (`AgentQueuedSpark`). El estado desconocido no se dibuja y se marca con
    un clic.
  - **A la derecha** (`AgentTaskTrigger`, en `.task-actions` tras el botón de fecha/importancia,
    reutilizando `.task-meta-trigger`): sin marcador = icono `Bot` de 17 px solo en la franja de su fila
    (con la función activada, editable y sin marcar; ver "Editor: menú de tarea"), siempre en
    **`--cyan`** (opacidad .8 en reposo, 1 al apuntarlo o con foco de teclado); en la lista (`hint`) se explica con la
    tarjeta `TaskHint`: *Hand to {agent}* con el agente de Ajustes → Agent tasks → Run with (`agentNamedKey` en
    `lib/agentRun.ts`, null para comando o enlace propios → *Hand to an agent*) y una frase que menciona
    ▶ Run solo si `useAgentRunVisible` (la misma regla que la barra de cola) lo ofrece; si no, solo copiar
    el prompt. La tarjeta se monta al mostrarse: ninguna tarea se suscribe a esos ajustes en reposo
    (el nombre sí, un selector por robot, para el `aria-label`). En el kanban, sin tarjeta; con marcador y estado que no va en la casilla = **chip de texto**
    (`AgentBadge`, `.agent-chip.agent-tone--<tono>`): glifo Órbita de 11 px + nombre del estado, sin
    borde, fondo tenue `rgb(c / .1)` (`queued`/`no-signal` sobre `rgb(text / .05)`, `waiting` a `.15`),
    radio 5 px, 19 px de alto, mono 11 px. Si el estado va en la casilla, el trigger no pinta nada.
    **Editor estrecho (≤ 600 px):** el chip se queda en el glifo, sin el nombre (sticky, panel dividido,
    ventana pequeña); el nombre sigue en el `title`/`aria-label` del botón. En una sticky, además, la
    fecha pasa a su hoja de calendario (`.sticky-editor` en `index.css`). Lo decide una container
    query con nombre (`@container agent-pane`, `agentTasks.css`) sobre la caja del editor: `.agent-pane`
    en el panel de `NoteEditor` y en el scroller de `StickyApp`. Con nombre a propósito: las queries sin
    nombre de Legible (`index.css`) siguen midiendo `.editor-readable`, que es el mismo elemento.
    **En Legible, en el margen:** desde 58em los botones de la tarea salen al margen derecho y, si no
    caben, se desplazan sobre el texto: a 58em el margen es de ~3em y tapaba el texto en una franja de
    anchos con cualquier fila (iconos sueltos ~50 px, fecha ~9em, chip ~135 px). Por eso, en `index.css`
    (tras el bloque de 58em), para **todas** las tareas: mientras el margen no da para las formas anchas
    (`W < 52em + 240px`, `+ 328px` con TOC; bajado a mano tras probarlo: un bloque ancho puede invadir
    unos 30 px del final de la columna), la fecha pasa a su hoja de calendario y el chip a su glifo; y
    mientras ni siquiera da para las compactas (`W < 52em + 152px` / `+ 240px`), los botones vuelven al
    flujo, junto al texto (con el `margin-right` de las sublistas restaurado), como por debajo de 58em. La
    compactación no tiene límite inferior: sigue en el flujo y por debajo de 58em, para
    que al estrechar solo se compacte (nunca entera → compacta → entera otra vez).
    52em = `--readable-col` a mano (una query no lee variables); `em` = la fuente del contenedor.
  - Qué hace el clic del trigger lo decide `agentChipAction` (puro): **sin marcador → apunta** la tarea (id
    nuevo + atributos `agentId` + `agentState: 'queued'`, sin menú intermedio); **`queued` → la quita**
    (limpia atributos y descarta el bloque si lo hubiera); **cualquier otro estado → abre el informe**.
    Una tarea ya marcada no ofrece "apuntar". No se pinta en `plain` (notas vinculadas). En solo lectura
    el estado se ve y abre el informe, pero no apunta ni quita.
  - **El id se genera en el renderer** (`newAgentTaskIdFor`, `useAgentTask.ts`), síncrono, **sin pasar por
    main**: `agent-tasks:new-id` lee y parsea todas las notas del directorio en cada llamada, demasiado
    para un clic. **Garantía:** distinto de todo id que la ventana conoce — el documento del editor
    (`agentIdsInDoc`: ítems y tarjetas kanban, guardados o no), los marcadores de **todas las notas del
    store** (todas las legibles del dir; una sección sin `🤖` ni se recorre) y los bloques de los informes
    cargados. **No comprueba** los marcadores dentro de notas cifradas y bloqueadas (tampoco los cuenta el
    CLI) ni los bloques de un `agent.md` de una nota no abierta cuya línea ya no existe (un huérfano de
    salida). Con 5 caracteres de 36, un id al azar coincide con uno desconocido dado 1 vez de cada
    60 millones; el CLI avisa si encuentra un id repetido. El IPC sigue existiendo (contrato de 2a).
  - **Coste con la función apagada:** las vistas **no montan** `AgentTaskTrigger` en una tarea sin marcador
    (ni sus suscripciones al store); cada tarea solo lee el interruptor (`useAgentTasksEnabled`), y en un
    tablero lo lee el tablero, no cada tarjeta. `useAgentTasksWatch` no recorre el texto de la nota en cada
    cambio del `notesStore`: su selector entrega el array `sections` de la nota (el mismo objeto hasta que
    esa nota se escribe) y el texto se mira con `useMemo` solo cuando cambia.
  - **Tarjetas kanban** (`KanbanParts.tsx` / `KanbanBoardView.tsx`): mismos componentes y mismo
    comportamiento — las tarjetas tienen casilla, así que `running`/`done` se dibujan en ella
    (`AgentTaskBox`) igual que en la lista; el chip de texto va en la fila de metadatos de la tarjeta (que
    se oculta con `:empty` si se queda sin nada) y el icono de "apuntar" entre los botones de hover. Las tarjetas se direccionan por posición y cualquier edición las mueve, así que el
    menú abierto y sus acciones localizan la tarjeta **por id de tarea** (`agentCardRef`).
  - **Marcar la casilla a mano depende del estado mostrado** (`agentCheckEffect`, puro, con test;
    `agentCheckEffectNow` en `useAgentTask.ts` lo evalúa con el estado **mostrado**, así que un `running`
    callado cuenta como `no-signal`; regla del usuario, 2026-11-22): `queued` → **sale de la cola** (se van
    los atributos del marcador y `dismissAgentReport` retira su bloque si lo hubiera, como el chip
    *Queued*); con un clic en **su propia casilla** solo eso, **sin marcarse** (hace lo mismo que el chip
    *Queued*; petición del usuario, 2026-11-23, lista y kanban), y marcada con el padre sí queda marcada; `review` / `failed` / `interrupted` / `no-signal` → **`done`** conservando
    el bloque (como *Mark as done*; luego su casilla abre el informe y ofrece *Reopen*); `running` /
    `waiting` → **`blocked`**: un agente sigue con ella, **no se marca** — su casilla
    dibujada abre el informe; `done`, sin marcador
    o estado desconocido → solo se marca. **Desde 2026-11-23 el clic en la casilla** de `review` /
    `failed` / `interrupted` (y desde 2026-11-25 `no-signal`) sin marcar **ya no llega a esta regla**: abre el informe, como `waiting`
    (`agentBoxOpensReport`, arriba). La regla `done` sigue valiendo para los demás caminos: marcar el
    padre y **soltar la tarjeta en la columna de hechas** (gesto deliberado de cerrar, equivalente a
    *Mark as done*; se mantiene a propósito). Lista (`DeadlineTaskItemView.toggleChecked`), kanban
    (`KanbanBoardView` → `onToggle`; y **soltar una tarjeta en la columna de hechas**, que es marcarla:
    `kanbanOps.moveCard` → `checkedCard`, donde una `blocked` no se mueve —el tablero vuelve tal cual— y
    `endDrag` descarta el bloque de una sacada de la cola) y subtareas al marcar el padre
    (`listItemMove.ts` → `checkSubtasks`). La regla es inyectable (`AgentCheckRule`, en `agentTaskUi.ts`;
    por defecto `agentCheckByLine`, el estado de la línea; el editor pasa `agentCheckRuleOf(editor)`:
    `agentCheckEffectNow`, o `agentCheckByLine` en una nota cifrada). Una
    subtarea `blocked`
    **no se marca, ni su subárbol** (lo que cuelga de ella es el detalle de su encargo); `toggleTask`
    devuelve `closed` (ids pasados a `done`) y `unqueued` (ids sacados de la cola, cuyo bloque descarta
    el llamador).
  - **Estado y casilla van siempre en UNA transacción** (un `Ctrl+Z` deshace los dos; nunca queda una
    tarea `done` sin marcar por deshacer a medias): en la lista, `setTaskChecked` / `toggleTask`
    (`lib/listItemMove.ts`) aceptan `extraAttrs` y los escriben en la misma transacción que la casilla y
    el movimiento de "marcadas al final"; en el kanban, un solo `apply` (un `updateAttributes`).
  - **El bloque sigue a la línea, también al deshacer** (2026-11-22): `DeadlineTaskItem.onTransaction`
    mira cada transacción **local** que cambia el documento (no las de `preventUpdate`: contenido de
    disco) con `agentMarkerChanges(antes, después)` (`lib/agentTaskNodes.ts`, puro, con test: solo lee
    los nodos alrededor del rango cambiado —`findDiffStart`/`findDiffEnd`—, así que escribir cuesta casi
    nada; ítems y tarjetas kanban) y, tras el dispatch (microtarea: el guardado ya está programado),
    llama a `agentTasksStore.followLines(noteId, {changed, appeared})`: los ids con estado cambiado o que
    **vuelven** se reconcilian, si hay bloque cargado o los descartó esta ventana — comprobado **antes**
    de `settleNoteWrites`, así un id recién encolado no cuesta IPC ni vacía el guardado pendiente. Un id
    repetido en varias líneas (lo puede dejar una fusión del sync) cuenta con **todos** sus estados: un
    cambio en cualquiera se sigue (cuál vale lo decide main, `agentLineStates`). Los ids que **se van** no
    hacen nada aquí, los quite lo que los quite (escribir, cortar para pegar en otra nota, rehacer un
    *Discard*): su bloque queda huérfano y lo recoge la regla de siempre (7 días). Así un `Ctrl+Z`/`Ctrl+Y`
    tras *Mark as done*, *Back to the queue*,
    *Copy prompt*, la casilla o *Queue all* deja `agent.md` igual que la línea. Las llamadas explícitas a
    `reconcileAgentReport` de las acciones siguen (cubren un bloque que aún no está en `byId`; la segunda
    es un no-op en main). Las operaciones de `agent.md` de **una nota** (`dismissTask`, `reconcileTask`,
    `followLines`) van **en serie** (`serial` en el store), en el orden pedido. Se eligió esto y no sacar
    las acciones del historial (`addToHistory: false`) porque la casilla de una tarea `review` y *Queue
    all* deben seguir deshaciéndose con un `Ctrl+Z`, y porque la línea manda: cualquier forma de cambiarla
    (también rehacer) acaba igual.
  - **El bloque sigue a la línea** (`agentTasksStore.reconcileTask` → `agent-tasks:reconcile`): cuando la
    app cambia el estado de una línea (*Mark as done*, *Back to the queue*, la casilla; y cualquier
    deshacer/rehacer, arriba), espera a que la edición esté escrita y pide a main que el bloque tome **el estado que la
    línea tiene en disco** (main lo lee; no se fía del que le digan) y, si pasa a `done`/`failed` sin
    `finishedAt`, se lo pone. Sin esto el bloque se quedaba en `review` para siempre.
- **Glifos "Órbita"** (`AgentGlyphs.tsx` → `AgentStateGlyph`, rejilla de 16): un anillo que se va
  llenando — `queued` anillo discontinuo con tick, `running` arco que gira sobre el anillo tenue,
  `waiting` anillo con punto que late, `review` anillo con tres cuartos rellenos, `done` disco relleno
  con el tick recortado (en el color del fondo: `--agent-cut`, que el informe pone a `--bg-2`), `failed`
  anillo con aspa, `interrupted` anillo con pausa, `no-signal` anillo de puntos que se desvanece, y un
  estado desconocido = anillo punteado vacío. Se usan en el chip (11 px), la cabecera del informe (20 px)
  y la barra de cola (14 px). Además `AgentTaskBoxGlyph` (la casilla en curso / hecha) y
  `AgentHandOverGlyph` (tick discontinuo con chispa: "encargar", en la píldora de selección).
- **Colores**: uno por estado, siempre de las variables del tema, por la clase `.agent-tone--<tono>` (que
  fija `--c`) — `queued`, `no-signal` y desconocido `--text-muted`, `running` `--cyan`, `waiting`
  `--accent-3`, `review` `--purple`, `done` `--accent-2`, `failed` `--red`, `interrupted` `--orange`. Un
  estado que esta versión no conoce se enseña **tal cual está escrito**, en neutro. **Todas las
  animaciones** (giro, latido, desvanecido, borde que corre, cursor del progreso) se apagan con
  `prefers-reduced-motion`. Las de los glifos (`.agent-g-spin`/`-pulse`/`-fade`/`-march`,
  `.agent-box-g-pulse`, `.agent-box-g-glow`) van con `steps()`: las lentas (latido, desvanecido,
  brillo) a **~12 fps** —por tramo entre fotogramas clave: 0,8 s/10, 1,2 s/14, 0,9 s/11— y las de
  «En curso» (giro del círculo y borde que recorre la caja) a **~24 fps** (0,9 s/22, 1,1 s/26),
  porque a 12 fps el giro salta ~33° por fotograma y se ve a tirones (a 24 fps el motor 3D queda
  igual y la CPU del proceso GPU sube unos 6 puntos con la ficha abierta); y el trazo del botón de la barra
  de título (`.titlebar-brain-busy`, `index.css`) a ~15 fps (2,4 s/36): cada cambio de un glifo es un
  fotograma que la GPU vuelve a componer, y bajo el cristal desenfocado de la vista de agentes cada uno
  recalcula el desenfoque (medido 2026-12-04: con una tarea en curso, ~27 % de CPU del proceso GPU).
  En un glifo de 11–20 px se lee igual; la curva pasa a lineal escalonada.
- **Los estilos están en `src/components/Editor/agentTasks.css`**, importado por los componentes. Reutiliza
  de `index.css` `.task-meta-trigger`, `.task-deadline-trigger` y, para el cuerpo del informe,
  `.chat-md.prose-editor` (la escala compacta del chat, un punto mayor). La fecha límite
  (`TaskDueBadge`, `.task-due` en `index.css`) cambia sola a su forma compacta junto a un chip de texto:
  ver "Fecha límite de una tarea" abajo.
- **Fecha límite de una tarea** (`TaskDueBadge.tsx`, en la lista, sticky y kanban; reglas puras
  `dueUrgency` / `dueLabelKind` en `taskBadge.ts`, con test): **"Texto"** por defecto — sin pastilla ni
  emojis: icono `Calendar` (12 px) + `today` / `tomorrow` / día de la semana y día si faltan menos de 7
  días (`Fri 21`) / la fecha (`Nov 21`) si no o si ya venció (patrones date-fns en
  `editor.task.due*`, con el locale de la app); la alarma, icono `Bell` (11 px) + hora en gris (la sticky
  la oculta, como antes). Color solo cuando la fecha pide algo: hoy `--accent-3`, vencida `--red`; el
  resto en texto apagado con el icono en `--accent-2`. Tooltip = fecha completa (+ alarma), también en el
  botón que la contiene. **"Taco"** cuando en la misma fila hay un chip de agente **con texto**: una hoja
  de calendario de 16 px (franja superior en el color de urgencia, número del día, punto si hay alarma).
  El componente pinta las dos formas y el CSS elige con `:has()` (`.task-actions:has(.agent-chip)`,
  `.kanban-card-meta:has(.agent-chip)`): así sigue al chip sin suscribirse a nada. La urgencia se mide
  contra la fecha **local** (`todayISO`); el antiguo `badgeColorClass` usaba la fecha UTC. El punto de
  importancia no cambia.
- **Informe** (`AgentReportPopover`, "R1 · Ficha" con la línea de tiempo de "R2"; `role="dialog"`,
  portal a `<body>`, **360 px al abrir**, alto máximo 600 px con el centro en scroll, se encoge en ventanas
  pequeñas):
  - **Ancho durante la visita.** Los tiradores laterales permiten mover un borde conservando el
    opuesto. Con foco, las flechas mueven ese borde e Inicio/Fin llevan al ancho mínimo/máximo
    disponible. El mínimo es de 280 px cuando cabe, y el máximo deja 8 px hasta el borde de la
    ventana. El cambio conserva el anclaje vertical, recalcula si el informe cabe en la vista previa
    y se descarta al cerrar la ficha.
  - **Cabecera**: glifo Órbita del estado a 20 px + nombre del estado en su color (600, 13 px) y debajo,
    en mono 11 px apagado, `máquina · duración` (mientras el agente trabaja, `12m so far` /
    `lleva 12m`) y una segunda línea con lo gastado y, ya terminada, el agente (abajo, "Tokens y coste");
    botón de cerrar (y, a su izquierda, el de *ver la tarea en la vista de agentes*: § «la vista de agentes
    del cerebro» → «Ir a la vista de agentes desde la nota»). Sin kicker. Luego el **texto de la tarea**
    (15 px, 500, hasta 3 líneas; el de la **línea**, con un salto de línea dentro de la tarea leído como espacio —
    `taskLineText`, `lib/agentTaskList.ts`—; si está vacío, el `title` del bloque).
  - **Barra de progreso en la cabecera** (2026-11-21; `.agent-report-meter`): en la **fila del nombre
    del estado** (`.agent-report-line`), pegada a la derecha, la estimación del agente (`percent` del bloque, `agentPercent`, puro, con
    test) — pista fina de 64 × 4 px en `rgb(var(--text) / 0.1)`, relleno en el color del estado
    (`--c`) que se anima al cambiar (sin animación con `prefers-reduced-motion`) y el número al lado
    (`editor.agentTask.progressValue`, 11 px, `tabular-nums`, apagado). **Solo en vivo**
    (`agentIsLive`: `running` y `waiting` con señal; en *No signal*, `review`, `done`… no sale, aunque el
    bloque conserve el valor). Ancho fijo (`flex: none`). Va en esa fila y no como hermana de todo el
    bloque a propósito: así la línea `máquina · duración` de debajo conserva el ancho entero (al
    lado del bloque, la barra le comía el `lleva 14m`, que es lo que más importa). `role="progressbar"` con `aria-valuenow`/`min`/`max` y `aria-label` = `title` =
    `progressLabel` (*Progress: 40%*).
  - **Tokens y coste en la cabecera** (2026-11-24; `.agent-report-usage`): segunda línea bajo el estado, tras
    `máquina · duración`, con lo que la tarea ha gastado (`usage` del bloque, `agentUsage`, puro, con test):
    `1,2 M tokens · ≈ 3,40 US$`. **El agente con su modelo y esfuerzo** (`agentRanWith`) no sale mientras
    trabaja (`running` / `waiting` / *No signal*); cuando termina (`review`, `done`, `failed`,
    `interrupted`) va **detrás del importe**: `1,2 M tokens · ≈ 0,84 US$ · claude (Opus 5.5 · esfuerzo
    alto)` (y encabeza el tooltip); sin `usage`, va él solo en esa línea. Decisión del usuario (2026-11-24;
    antes abría la primera línea). Misma letra apagada de 11 px con `tabular-nums`; solo el importe va en el
    color del texto (sin pastilla, color de señal ni icono). Sale en **todos** los estados con dato menos
    `queued` (usa `meta`, que en cola no existe). Números de `Intl` según el idioma (`formatAgentTokens`,
    `formatAgentUsd`): `≈` normal, `<` por debajo de un céntimo, `≥` si algún modelo no tiene precio;
    sin ningún precio (o «al menos menos de un céntimo»), solo los tokens. El detalle va en el `title` y en
    un `sr-only` con el mismo texto (sin el agente, que ya se lee en la línea): una línea por modelo (nombre de `agentModelShown`, entrada / salida /
    caché leída / caché escrita e importe), que es una **estimación a precio oficial de API** (con una
    suscripción no se paga aparte) y, mientras el agente no ha cerrado (en vivo o sin señal), que está
    medido en su último aviso. Una línea que no se parte: se recorta con puntos suspensivos si no cabe.
  - **Línea de tiempo** (`agentThread`, puro, con test): **solo lo que dice el bloque**, sin inventar
    eventos ni horas — *Started* (`startedAt`, con la rama), **todo lo que el agente fue informando en
    este intento**, cada `report` **a su hora** (`progressLog`, CLI 2.32.0, tarea ho4ff 2026-12-09;
    mientras trabaja, sin señal o ya cerrada —`review`/`done`/`failed`/`interrupted`—, pero **no** en
    `queued` ni en un estado desconocido: reencolada, el bloque conserva el intento anterior, que no es
    trabajo en curso; un report con `--percent` solo no es evento; un report solo es «ahora» mientras
    corre), lo que hace ahora si el histórico no lo dice (un `progress` que no es el último texto del
    histórico, comparados con el mismo recorte que hace el CLI —`agentProgressLogText`—: lo escribió un
    CLI anterior a 2.32; sin hora y solo si está vivo; **no** se deduce de `lastSignal`, que el latido de
    `noteflow run` mueve), la pregunta de `waiting` (en `--accent-3`, con *Reply in its terminal.*, a la
    hora de `askedAt`, la del `ask` que la puso —sin esa clave, sin hora—; sin texto, *The agent is
    asking something*; las preguntas ya contestadas no quedan: `ask` no escribe en el histórico, ver
    `note-format.md`), el motivo de `failed` (en rojo, a la hora de
    `finishedAt`), *Finished* (`finishedAt` + commits y ficheros), *Interrupted* y *No signal* (cuánto
    hace de la última señal). Las entradas anteriores al `startedAt` son de otro intento y no salen.
    **Pliegue** (`foldAgentThread`, puro, con test): con más de 8 avisos, se ven los 5 últimos y, justo bajo
    *Started*, un botón de texto discreto (`.agent-thread-more` en `agentTasks.css`, sin punto en la
    línea) *Show N earlier updates* / *Show fewer updates* que despliega y pliega en su sitio; igual en
    el informe del editor y en la ficha de la vista de agentes. **No hay evento "encargada"**: el bloque no tiene esa hora (`createdAt` es
    cuando el CLI escribió el bloque por primera vez, a menudo al empezar). El evento actual lleva el punto
    relleno del color del estado (el inicio solo es "ahora" mientras corre sin nada más que decir). Hora
    `HH:mm` si es de hoy, día (`Nov 19`) si no; la fecha completa en el tooltip.
  - **Ficheros cambiados** (2026-12-02; `AgentChangedFiles.tsx`, `.agent-files*` en `agentTasks.css`):
    después del informe, la lista de `gitFiles` (`agentChangedFiles`, puro, con test;
    formato en `note-format.md`) — en cualquier estado menos `queued`, **solo si el bloque tiene
    `finishedAt`** (la escribe `finish`; un CLI anterior a 2.28 no la borra al reclamar, pero sí
    `finishedAt`: así una tarea que vuelve a correr no enseña la lista del intento anterior). Rótulo discreto *Changes* (11 px apagado) con los totales a la derecha
    (`+62 −7`, solo si están todos los ficheros listados), y una fila por fichero: ruta en mono 12 px,
    acortada a su primera carpeta y su nombre si es profunda (`agentShortPaths`: `src/…/view.ts`; si dos
    se leerían igual, conservan la carpeta padre y, si aun así chocan, la ruta entera; la completa y el
    estado —*Added*/*Modified*/*Deleted*— en el `title` y para lectores de pantalla) y sus líneas a la
    derecha, `+24` en `--accent-2` y `−7` en `--red`, **un cero apagado** (el color solo donde hay
    líneas); un borrado, tachado y apagado; un binario, *binary* en cursiva. Sin cajas ni fondo. Más de
    6 ficheros → se ven 5 y *Show all N files* despliega el resto; si la tarea cambió más de los 50 que se
    guardan, una línea apagada *N more files not listed*. Se eligió así (petición del usuario con
    captura de referencia, 2026-12-02: «Cambios», rutas acortadas y `+N −N` en verde/rojo) y la misma
    pieza va en la ficha de la vista de agentes con el rótulo de esa ficha (`av-d-lbl`).
  - **Informe del agente**: plegado bajo la línea de tiempo (vista previa de 132 px con degradado);
    *Read the full report* lo despliega dentro de la ficha (y *Show less* lo vuelve a plegar). El botón
    solo sale si el informe no cabe en la vista previa. Renderizado con `htmlFromMarkdown` (el renderer de
    las vistas de solo lectura; los enlaces se abren en el navegador). Sin informe, un texto discreto:
    aún trabajando, terminó sin informe, el bloque **no ha llegado a este dispositivo** (el marcador
    viaja en la sección y puede llegar antes que `agent.md`), **en cola** (*In the queue. No agent has
    started it yet.*) o **nota cifrada** (abajo).
  - **Imágenes y dibujos del informe** (2026-12-03, tarea 998tg; `agentReportFigures.ts` +
    `AgentFigureViewer.tsx`, `.agent-report-drawing` / `.agent-figure-viewer*` en `agentTasks.css`): un
    informe puede traer capturas (`![…](data:…)`) y bloques de dibujo (Excalidraw o Mermaid) que
    `task finish` incrusta (CLI, abajo; formato en `note-format.md`). Las imágenes salen tal cual del
    `htmlFromMarkdown`, a lo ancho del informe y con un filete de 1 px (`--border`): suelen ser capturas
    de la propia app y se perderían en la ficha. Un dibujo, en HTML estático, solo sería su texto
    (`pre[data-drawing-fallback]`, sin node view). `useAgentReportFigures(ref, html, onLayout)` lo pinta
    con la misma vista previa estática del editor (`drawingPreview`, el SVG del exportador de Excalidraw,
    tema claro u oscuro). Se carga perezoso y **nunca en una sticky**, que no carga Excalidraw y deja el
    texto. Una vez pintado, el bloque pierde la tarjeta discontinua y el texto. Cada imagen o dibujo es
    enfocable (*View larger*). Un **clic o Enter** lo abre en grande en `AgentFigureViewer`: un portal en
    `body` que cubre la ventana con `--bg-editor` al 90 % y desenfoque. La imagen se ve a su tamaño hasta
    donde quepa, con el `alt` del agente como pie. Lo cierran **cualquier clic, Escape o la ✕**, y el foco
    vuelve a la imagen. Lo usan el menú del informe y la ficha de la vista de agentes. En el menú, el
    Escape del visor no cierra el informe (`agentFigureViewerOpen()`), un clic dentro del visor no cuenta
    como «fuera» (`AGENT_FIGURE_VIEWER_CLASS`) y `onLayout` vuelve a medir el pliegue cuando carga una
    imagen o se pinta un dibujo.
  - **En cola no se enseña nada del intento anterior** (2026-11-22): una tarea devuelta a la cola
    (*Back to the queue*, *Copy prompt* / *Run* desde el informe, el CLI) conserva en su bloque
    `startedAt`, `finishedAt`, `failReason`, el agente, el informe… hasta que un agente la empieza
    (`task start` borra esas claves). Con el estado mostrado `queued` el informe no pinta ni la línea
    `máquina · duración`, ni lo gastado ni el agente, ni la línea de tiempo, ni la tira, ni el cuerpo: solo el título y el
    texto de *en cola*. **`agent.md` no se toca al re-encolar** a propósito: un `Ctrl+Z` de *Back to the
    queue* devuelve la línea a `failed` y `followLines` reconcilia el bloque, que así recupera su motivo y
    su hora (si se hubieran borrado, el deshacer los perdería).
  - **Nota cifrada** (también desbloqueada; 2026-11-22): no guarda informes (main borra su `agent.md`
    al cifrar, `note-format.md`), así que el estado que se enseña es **el de la línea tal cual** —
    `useAgentDisplayState(id, estado, encrypted)` no deduce *No signal* de un bloque que nunca va a
    estar— en el chip, la casilla y el informe, y el informe lo explica (*This note is encrypted, and
    encrypted notes don't keep agent reports…*) en vez de «aún no ha llegado». El editor lo sabe por el
    `storage` de `taskItem` (`useAgentEditorEncrypted`, abajo); lista y kanban se lo pasan a
    `AgentTaskTrigger` / `AgentTaskBox` / `AgentReportPopover` (`encrypted`). **La regla de la casilla
    sigue al mismo estado**: lista y kanban usan `agentCheckRuleOf(editor)` (`useAgentTask.ts`), que en
    una nota cifrada aplica `agentCheckByLine` (el estado de la línea) y si no `agentCheckEffectNow`; lo
    lee al aplicarse, del `storage`. Así marcar un padre con una subtarea `running`, o soltar esa
    tarjeta en *Done*, hace lo mismo que su propia casilla (`blocked`), sin depender de si hay informes
    cargados de otras notas (`settled` es global).
  - **Tira de datos** sobrante en una fila mono (`rama · N commits · N files`): lo que ningún evento
    lleva (la rama sin *Started*, los recuentos sin *Finished*).
  - **Pie** (`agentFootLayout`, puro, con test): a la izquierda *Copy id* y *Discard* como iconos con
    tooltip; a la derecha la acción que el estado espera (`agentPrimaryAction`; si no hay, *Run* si se
    ofrece) como botón sólido en `--accent`, la siguiente que importa (orden abajo) como secundaria, y
    el resto plegadas a su icono (el nombre queda en el tooltip y para lectores de pantalla). **Si el pie no cabe en una línea** (otro
    idioma, nombres largos) la secundaria también se pliega a icono (se mide al pintarse y se recuerda por
    estado + acciones). Si **aun así** no cabe (p. ej. en español, *Marcar como hecha* con cuatro
    iconos), lo que pasa a la segunda línea va **a la derecha** (`justify-content: flex-end` en
    `.agent-report-foot`), bajo las acciones, nunca suelto a la izquierda. Lo que el estado espera (`PRIMARY_BY_STATE`, primera ofrecida): `running` /
    `waiting` → *Open in Claude*; `no-signal` → *Open in Claude*, si no *Back to the queue*; `review` →
    *Mark as done*; `failed` / `interrupted` → *Back to the queue*. La secundaria, por orden: *Open in
    Claude*, *Back to the queue*, *Run*, *Copy prompt*, *Reopen*, *Mark as done*.
  - ***Open in Claude*** (2026-11-21; acción `openSession`, icono `MessageSquareShare`): abre en Claude
    Desktop la conversación del agente — para contestarle, ver qué hace o releerla. Sale cuando el bloque
    trae un `desktopSession` válido (`note-format.md`: lo graba `task start` desde Claude Desktop) **y**
    la tarea se empezó **en este equipo** (`agentDesktopSessionHere(meta, host)`, espejo puro;
    `host` = el `os.hostname()` que main devuelve con cada `agent-tasks:read` y el store guarda): la
    sesión vive en el Claude Desktop de esa máquina. **En otro equipo no se enseña** (ni deshabilitado:
    la cabecera ya dice en qué máquina corrió, y un botón muerto no lleva a ningún sitio). En todos los
    estados menos `queued`, también en solo lectura (no cambia la nota). Es la **principal** mientras un
    agente tiene la tarea (`running`, `waiting` —la pregunta se contesta allí—, `no-signal` —un agente de
    escritorio callado suele estar parado en algo que solo enseña esa ventana, p. ej. un permiso—) y la
    **secundaria** en el resto (`review`, `failed`, `interrupted`, `done`: lo que hay que leer antes de
    decidir; *Run*, si estaba, pasa a icono). El menú no se cierra: el botón dice *Opened* 1,6 s; si no
    se abre, la línea de aviso del pie (la de los errores de *Run*) dice por qué —`open_failed`: *Claude
    Desktop didn't open. Is it installed?*; `no_session`: *This conversation can't be opened from here*—.
    El clic va por `agentTasksStore.openSession(id)` → `agent-tasks:open-session(dirPath, id)`: **el
    renderer solo nombra la nota y la tarea**; main relee el bloque en disco, valida el id y la máquina y
    construye él `claude://code/continue?session=<id>` (`architecture.md`). Requisitos de Claude Desktop
    (no los comprueba la app): sesión iniciada y enlaces profundos activados; una sesión borrada o archivada
    abre su vista por defecto. Con un agente de Claude Desktop (en cualquier equipo) los textos de
    `waiting` y `no-signal` dicen *Reply in Claude Desktop.* / *check it in Claude Desktop* en vez de
    «su terminal». **Terminal (`noteflow run`) sin equivalente:** traer al frente la ventana de una
    terminal no es fiable sin dependencias nativas — Windows Terminal agrupa pestañas en un proceso
    `WindowsTerminal.exe` que no es el del CLI (del PID no se llega a la pestaña), y desde un proceso en
    segundo plano Windows limita `SetForegroundWindow`; no se ha hecho, ni «reanudar con `claude
    --resume`».
  - **Abierto desde la casilla** (izquierda del texto) el informe alinea su borde **izquierdo** con la
    caja (`data-agent-anchor="start"` en el disparador); desde el chip, el derecho, como siempre.
  - **Acciones** (`agentReportActions`, puro): *Mark as done* (pone `done` y marca la casilla — con
    "marcadas al final" también la mueve; siempre salvo que ya esté `done` y marcada), *Back to the queue*
    (`queued` y desmarca; desde `failed` / `interrupted` / `no-signal` / `review`, **y desde `done` con la
    casilla desmarcada a mano**: la tarea vuelve a estar abierta y la cola es adonde vuelve), ***Reopen***
    (solo `done` con la casilla marcada: esa casilla abre el informe en vez de desmarcar, así que aquí se
    desmarca; el estado sigue `done` y queda como "reabierta"; la pinta solo si el llamador pasa
    `onReopen` — lista y kanban), *Discard* (quita el marcador y el bloque) y *Copy id*. En solo lectura,
    solo *Copy id* (y *Open in Claude*, arriba, que no cambia la nota). ***Copy prompt*** (fase 3, sección siguiente) y *Run* (sección "ejecutar") entran en
    el mismo reparto del pie.
  - ***Discard* pide confirmación en el propio menú** (el pie cambia a pregunta + Cancel/Discard, foco en
    Cancel; los dos botones van juntos en `.agent-report-confirm-actions`: al lado de la pregunta o, si no
    caben, los dos en la línea de abajo a la derecha) solo si un agente puede seguir trabajando: `running`, `waiting`, `no-signal` o un estado
    desconocido (`agentDismissNeedsConfirm`). En `done`/`failed`/`review`/`interrupted` descarta directo.
  - Mecánica igual que el menú de tarea: se coloca con `taskMenuPosition` al abrir y luego solo sigue a
    su chip (`followTaskMenu`); `Esc`, clic fuera o volver a pulsar el chip lo cierran; `Tab` no sale;
    sus teclas no llegan al editor (`OWN_KEYS_PROPS`).
  - **Sigue al control VIVO de la tarea** (2026-11-23): un cambio de estado en vivo con el informe abierto
    cambia el control del que cuelga (la caja dibujada de `running` → la caja con punto + chip de `review`, el
    chip de `waiting` → la caja dibujada de `running`…) y React sustituye ese elemento; el desconectado mide
    0 × 0 y el informe saltaba arriba de la ventana. Por eso los tres controles que lo abren (las dos
    variantes de `AgentTaskBox` y el chip de `AgentTaskTrigger`) llevan `data-agent-report-for=<id>`, y
    `liveAnchor` (`AgentReportPopover.tsx`), si el disparador ya no está en la página, busca el control de
    ese id en la misma tarea (su `li[data-type="taskItem"]` o `[data-kanban-card]`, si sigue conectado;
    si no, en la página), primero del mismo lado (caja ↔ caja), y lo adopta. Sin ninguno, el informe se queda
    donde está. Su `left` no cambia (`followTaskMenu`): solo sigue en vertical.
- **Descartar se deshace con su informe** (2026-11-22): main guarda en memoria el bloque que borra cada
  `agent-tasks:dismiss` (`dismissedBlocks` en `electron/agentTasksFile.ts`, por carpeta + id, los 200 más
  recientes, mientras dure el proceso; se olvidan los de una nota al cifrarla —también si ya no tenía
  `agent.md` porque el descarte borró su último bloque: `purgeAgentFileIfEncrypted` en `agentTasksFile.ts`
  y su envoltorio de `main.ts`, con `hasDismissedAgentBlocks`—) y `reconcileAgentBlock`, si
  no hay bloque para el id pero sí su marcador en una línea **en disco**, lo **devuelve** con el estado de
  la línea y sin `orphanedAt` (un bloque nuevo en disco para ese id —un agente lo volvió a empezar— gana y
  el guardado se olvida). El renderer solo recuerda qué ids descartó y aún no han vuelto (`discardedIds`:
  se olvida el id en cuanto un reconcile lo devuelve, y desde ahí es una tarea más); el `Ctrl+Z` que
  devuelve el marcador acaba en `followLines` → reconcile → bloque de vuelta. Un informe solo se pierde
  si se deshace tras reiniciar la app (tampoco queda historial de deshacer entonces).
- **Descartar sin carreras** (`agentTasksStore.dismissTask`): el componente quita **primero** los atributos
  del nodo; el store espera a que esa edición esté escrita (`settleNoteWrites`) y solo entonces pide
  `agent-tasks:dismiss` — **y solo si ninguna línea de la nota lleva ya el id** (un `Ctrl+Z` en medio
  conserva el informe).
- **Estados en vivo** (`agentTasksStore`, Zustand): guarda los ajustes y los bloques de `agent.md` de las
  notas **vigiladas** — una nota normal (ni vinculada ni cifrada) que algún editor de la ventana muestra
  **y** que lleva algún marcador o tiene la función activada (`useAgentTasksWatch`, desde `Editor.tsx`;
  con recuento de referencias: dos paneles de la misma nota leen una vez) y, **pasivamente**, las de los
  proyectos que muestran la vista de agentes o la lista de la barra de título (`useAgentReportsWatch`).
  Lee al abrir y con cada `agent-tasks:changed` de su carpeta (las notas se identifican por **nombre de
  carpeta**, `agentDirKey`: main y el store pueden escribir la misma ruta con separadores distintos). Los
  bloques se indexan por id de tarea (`byId`: un id es único en todo el dir), así el chip no necesita
  saber de qué nota es.
  - **Gracia al soltar** (`AGENT_WATCH_RELEASE_GRACE_MS`, 60 s): cuando el último que vigila una nota la
    suelta, la vigilancia y sus bloques **se quedan** un minuto (y siguen al día: main emite
    `agent-tasks:changed` para cualquier carpeta y el store relee toda vigilancia que siga en `watches`).
    Volver a vigilarla dentro de ese minuto cancela el temporizador; una vigilancia pasiva **no relee**
    (cerrar y volver a pasar por la lista de la barra de título) y un editor que vuelve a la nota ve sus
    bloques al momento, aunque relee (ver abajo). Pasado el minuto se borra y sus bloques salen del store.
    (Una vigilancia cuya lectura falló, sin respuesta y sin otra en curso, sí se relee.)
  - **Vigilancias pasivas** (`watch(…, { passive: true })` / `watchMany`): la vista de agentes y la lista
    de la barra de título solo **muestran** tareas, así que su primera lectura corre el mantenimiento solo
    si le toca por intervalo, sin forzarlo. El **editor** (vigilancia normal) lo sigue forzando al abrir la
    nota: lo fuerza el **primer editor** de la nota (`openers` pasa de 0 a 1), aunque la nota ya estuviera
    vigilada por una superficie pasiva o retenida en su gracia; un segundo panel de la misma nota no. La
    ronda forzada **siempre corre sobre una lectura pedida en ese momento** (`forceMaintain`; una lectura
    que ya estuviera en camino pierde por `seq`), nunca sobre una respuesta anterior: lo que main llama
    `discardable` depende de `discardAfterDays` tal como estaba en esa lectura, y cambiar el ajuste ni
    relee ni emite `agent-tasks:changed` — una respuesta vieja descartaría informes con un plazo que ya
    no rige. La hora de la última ronda (`maintainedAt`) y la marca de ronda en curso (`maintaining`) se
    guardan **por nota, fuera de la vigilancia**: una vigilancia pasiva nueva sabe que el intervalo no ha
    pasado, y una vigilancia soltada a media ronda y vuelta a crear no lanza otra a la vez.
  - **Cargas en lote** (`watchMany`): las vigilancias que empiezan juntas (la vista o la lista al montarse
    con N proyectos) leen a la vez y sus respuestas entran al store en **un solo `set`** (con
    `pendingLoads` y `host`): un único re-render, sin que los grupos se reordenen proyecto a proyecto.
  - **`no-signal`**: `useAgentDisplayState` lo deriva con `agentDisplayState(estado de la LÍNEA,
    lastSignal del bloque, staleMinutes, now)`. `now` es un reloj del store que solo avanza (cada minuto)
    **mientras algún bloque vigilado está `running`/`waiting`** (`hasLiveAgentBlocks`); sin ellos no hay
    temporizador. Una tarea en curso **sin bloque** se enseña como "sin señal" solo cuando las lecturas
    han terminado (antes, tal cual), para que no parpadee al abrir.
  - El editor le dice a sus tareas y tableros de qué nota son por el `storage` de la extensión `taskItem`
    (`setAgentNoteId` / `agentNoteId`, como el `target` del nodo de dibujo).
- **Mantenimiento** (tras cada lectura, en el store): `agent-tasks:maintain` con los ids que la nota
  conserva en memoria, y después el descarte por plazo (`confirmedAgentDiscards` → quitar marcadores con
  `mutateSections` → `dismiss`; el editor abierto recibe el cambio como cualquier edición externa). Tres
  frenos (`agentMaintenanceDue`, puro): **nunca dos rondas a la vez**, **nunca con una edición de la nota
  esperando en su debounce** (`hasPendingEdits`: el contenido del store no sería el del editor) y **como
  mucho una ronda por minuto y nota** salvo la de abrir la nota en un editor (las vigilancias pasivas no
  la fuerzan, ver arriba) — así el `agent-tasks:changed` que provoca su propia escritura no arranca otra. Solo con la función activada, y nada si la nota no tiene bloques.
  El plazo no se reevalúa con la nota abierta sin cambios: se aplica al abrirla o al siguiente cambio.
- **Aviso al cifrar**: `.agents/context/agent-tasks/format.md` § "Notas cifradas".
- **El informe es contenido de terceros pintado con `innerHTML`** (lo escribe un agente externo). El HTML
  sale de `htmlFromMarkdown`, que escapa el texto y **todo valor que interpola en un atributo**
  (`escapeAttr` en `markdownHtml.ts`: el lenguaje de un fence — ```` ```html"><script> ```` ya no sale del
  `class` —, anotaciones de tarea, anchos de tabla; `markdownInline.ts`, `kanban.ts` y `drawingBlock.ts` ya
  lo hacían). El lenguaje se **escapa, no se recorta**: `className` lo decodifica y el round-trip a
  markdown no cambia para ningún lenguaje. Al añadir una interpolación nueva en un atributo, escaparla.
- Tests: `tests/lib/agentTaskUi.test.ts` (reglas, `agentBoxGlyph`, `agentFootLayout`, `agentThread`, en qué
  estados y dónde sale *Open in Claude*, `agentPercent` y su paridad con el CLI), `tests/electron/agentTasksFile.test.ts` (`agentSessionLink`: el
  enlace, otra máquina, ids maliciosos), `tests/electron/agentTasks.test.ts` (`agentDesktopSessionHere`,
  regex igual a la del CLI), `tests/cli/agentTasks.test.ts` / `agentRun.test.ts` (`task start` graba o borra
  `desktopSession`; nunca dentro de un run),
  `tests/components/taskBadge.test.ts` (urgencia y palabras de la fecha),
  `tests/stores/agentTasksStore.test.ts` (vigilancia, gracia al soltar, `watchMany` en un solo update,
  vigilancias pasivas frente al editor, reloj, mantenimiento sin bucle, orden marcador → bloque,
  `reconcileTask`),
  `tests/components/agentTaskChip.test.ts` (happy-dom: chip y casilla por estado, informe, barra de
  progreso solo en vivo),
  `tests/components/agentTaskEncryptAndIds.test.ts` (aviso al cifrar, `newAgentTaskIdFor`),
  `tests/lib/agentTaskNodes.test.ts` (`agentIdsInDoc`, `agentMarkerChanges` y el `onTransaction` que
  llama a `followLines` en acciones, `Ctrl+Z` y `Ctrl+Y`), `tests/stores/agentTasksStore.test.ts`
  (`followLines`, orden en serie), `tests/electron/agentTasksFile.test.ts` (descartar + deshacer devuelve
  el bloque), `tests/lib/listItemMove.test.ts` (regla de la casilla en las subtareas, estado + casilla,
  un solo deshacer) y `tests/lib/markdownHtml.test.ts` / `editorRoundTrip.test.ts` (atributos escapados).
- **Verificado en pantalla** (rediseño 2026-11-21, capturas con `scripts/lib/capture-kit.cjs` en NoteFlow
  Dark y Light): casillas en curso / hecha, chips, fecha "Texto"/"Taco" en el margen de `Readable`,
  informes de cada estado, barra con su menú ▾, gota de selección y kanban. **Sin verificar:** el informe
  en una sticky pequeña, la píldora plegada de la barra (< 640 px) y el resto de temas.
