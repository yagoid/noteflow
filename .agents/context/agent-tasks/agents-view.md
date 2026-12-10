# Tareas con agentes: la vista de agentes del cerebro

## Tareas con agentes: la vista de agentes del cerebro

Diseño aprobado en prototipo (v7 «Actual revisada», 2026-12-01; el SPEC y el prototipo viven en la rama
del worktree `agents-view`, `prototypes/agents-view/`). Implementada en tres fases (2026-12-01/02): una
vista **dentro de la vista cerebro** para gestionar las tareas con agentes sin ir a la nota — verlas,
crearlas, editarlas, encolarlas, ordenarlas, ejecutarlas, leer su informe y configurar cómo se ejecutan.
**No guarda nada propio**: lee y escribe las mismas líneas de checklist con marcador `🤖<id>:<estado>` y los
mismos `agent.md` que el editor (`.agents/context/agent-tasks/format.md` § «Tareas para agentes»), con las mismas reglas.

- **Solo con las tareas con agentes activadas** (Ajustes → Agent tasks). Apagadas, no existe nada: ni el
  conmutador, ni la vista, ni el borde del botón *brain*.
- **Dos modos de la vista cerebro: Agentes y Cerebro** (`brainSettingsStore.viewMode`, `localStorage
  'noteflow:brain-view-mode'`, por equipo; la primera vez, Agentes). En Agentes la cabecera de la vista
  lleva **«View only the brain»** (vuelve al cerebro de siempre, centrado, sin columnas); en Cerebro hay un
  botón **«Agents»** junto a *Local AI*. Un solo conmutador: no hay un «volver a las tareas» aparte.
- **Qué nota es un proyecto** (`lib/agentsView.ts` → `isAgentProject`/`agentProjects`; **sin campo en el
  frontmatter**: se descartó el `project: true` del SPEC para no tocar el formato ni sus espejos): una
  nota con **alguna tarea con marcador 🤖**, o con **carpeta de proyecto de Run** en este equipo
  (`agentTasks.folders` de `settings.json`, leídas todas de una vez con el IPC de solo lectura
  `agent-run:list-folders` → `agentTasksStore.loadAllFolders`), o creada con **«+ Project»** en esta sesión
  (`agentsViewStore.pinnedNoteIds`: deja de contar al salir de la vista si no tiene ni tarea ni carpeta; la
  nota no se borra). Nunca una nota vinculada, cifrada o archivada (`agentViewNoteEligible`).
  Los proyectos van **ordenados por título** (los cambios de estado no los mueven).
- **«+ Project»** (`agents/AgentNewProject.tsx`, al final de los ganglios y en el estado vacío) se abre
  **en sitio** (la columna de ganglios hace scroll y cortaría un menú flotante) con dos caminos:
  **«New note»** (campo del nombre; crea la nota con «Tasks» y «Notes», la fija, la enfoca y abre el alta;
  bajo el campo se avisa de que la carpeta se elige después, en la cabecera de la columna 2) y
  **«Existing note…»** (buscador sobre las notas que aún no son proyecto y que la vista puede mostrar —sin
  cifradas, vinculadas ni archivadas—, las más recientes primero, 8 como mucho; ↑/↓ y Enter). Elegir una
  abre el **diálogo de carpeta de Run** (`agentTasksStore.pickFolder`): guardar la carpeta la hace
  proyecto (regla «tiene carpeta») y se enfoca; cancelarlo **no añade nada** (lo dice bajo el buscador).
  Escape retrocede un paso (campo → los dos caminos → cerrado); pulsar fuera lo cierra.
- **Secciones y tareas** (`agentSectionTasks`, `agentProjects`): «tarea» = una línea de checklist de la
  sección, con o sin marcador, en el orden de la nota (una anidada solo si lleva marcador propio; las
  anidadas cuentan como subtareas). **Una sección solo aparece si tiene al menos una tarea con agente**
  (una línea con marcador 🤖, en cualquier estado, también `done`): una con checklists normales y ninguna
  con agente no se enseña (ni en el ganglio ni en la columna) **ni cuenta** (sus tareas no entran en
  `project.tasks`, así que tampoco en recuentos, señales, sinapsis ni Run). Dentro de una sección que sí
  aparece, las tareas sin marcador salen como «Not handed over» (se pueden encolar). Con las hechas
  ocultas, una sección con tareas con agente **todas hechas sigue saliendo** (2026-12-09, petición del
  usuario: ya se usó para agentes y debe poder recibir más): en la columna, su cabecera sin tareas, su
  «N done» y su «+ task in <sección>»; en el ganglio, su fila con «+». Solo una sección **revelada** que
  se queda sin nada visible no sale (la muestra su alta abierta). `allSections` lista todas las
  secciones de la nota con `hasAgentTasks`.
- **Secciones sin tareas con agente** (las que no aparecen): al final de las secciones del ganglio
  enfocado, la fila discreta **«+ task in another section»** («+ task in a section» si no se ve ninguna)
  abre en sitio la lista de esas secciones (sin la que tiene el alta abierta); elegir una la **revela**
  (`agentsViewStore.reveal` → `revealed`, una a la vez, y abre su alta): sale en la columna con sus
  checklists normales como tareas sin encargar. Deja de estar revelada al enfocar otro proyecto o al salir
  de la vista: si para entonces tiene una tarea con agente, sigue saliendo por la regla; si no, vuelve a
  ocultarse (una vacía, además, solo se ve mientras su alta está abierta). Un proyecto sin ninguna sección
  visible (solo carpeta, o recién creado y sin tareas) muestra en la columna 2 «No tasks for agents here
  yet» con un «+ task in <sección>» por cada sección de la nota (cada uno la revela); si todas sus tareas
  están hechas y ocultas (ya solo pasa con una sección revelada sin tareas con agente: las que sí las
  tienen salen aunque estén todas hechas), lo dice y ofrece «N done». El destino del prompt (`en [Proyecto ▾] / [Sección
  ▾]`) sigue listando todas las secciones.
- **Estados** (`agentViewTaskState`): `open` (sin marcador, «Not handed over»), los del editor y
  `no-signal` derivado del bloque. `interrupted` y `no-signal` (sin diseño en el SPEC): la casilla y el
  color del editor; las dos con la acción de fallida (**volver a la cola**, como el informe del editor).
  **«Sin señal» no es «en curso»**: solo cuenta y se muestra como en curso lo que de verdad está `running`
  (estado mostrado) — los carriles y la cabecera de la consola, la sinapsis del núcleo, las notas
  encendidas del cerebro y el recuento del botón *brain*; `no-signal` va aparte en la píldora y las señales
  del ganglio (su anillo punteado gris), su sinapsis es gris quieta y la ficha explica que no se sabe nada
  del agente desde hace X (los textos del informe del editor), sin «X so far». Lo hecho por un agente va en
  **verde** aquí (en el editor, cian).
- **Composición** (apartados 2–8 del SPEC): cabecera (título, píldora de recuentos que abre la lista de todas las
  tareas encargadas, «N done», «View only the brain»); **ganglios** (`AgentGanglia`: un chip por proyecto
  con su pestaña del color del grupo y hasta dos señales; el enfocado se abre en sus secciones colgando de
  una guía —pasar por una atenúa las demás, pulsarla abre el alta en sitio—; «+ Project» al final);
  **columna de tareas** del enfocado (`AgentProjectColumn`: cabecera con nombre, carpeta —«Choose a project
  folder…» con el diálogo de Run— y el **«▶ Run N ▾»** partido, el único Run de la vista: solo la cola del
  proyecto; la ▾ ejecuta todos y lleva los ajustes de ejecución, `AgentRunMenu` con las filas de
  `Editor/AgentRunSettingsRows.tsx` que comparte con la ▾ del editor. **Copiar el prompt** (2026-12-02,
  petición del usuario: «integrado, no un botón suelto pegado»): la fila «▶ Only <proyecto> N» de esa ▾
  acaba en un icono de copiar (`.av-rr-copy`, apagado; tooltip/aria con el recuento y el proyecto,
  `brain.agents.copyOnly`) que copia el prompt de **las mismas tareas** que esa fila ejecutaría
  (`copyAgentPromptFor` con la cola del proyecto, sin tocar la nota); al copiar, el icono pasa a ✓ en
  `--accent-2` 1,6 s, la nota de la columna dice *Prompt copied* y la ▾ **no se cierra**. «All projects» no
  lo lleva (un prompt es de una nota); su recuento se alinea con el de arriba con un margen. Sin Run
  posible —Microsoft Store, Windows sin Node— el botón principal ya es *Copy prompt* y la ▾ no tiene
  esas filas); **tarjetas** (`AgentTaskCard`: la
  casilla `AgentTaskBoxGlyph` a caballo del borde, título, «Today»/«Overdue»/%, la pregunta o el motivo,
  acciones por estado, barra de progreso, estado en palabras a la derecha); **ficha** (`AgentTaskDetail`:
  título y encargo editables, proyecto/sección que **mueven** la tarea, línea de tiempo, informe, ficheros
  cambiados —la misma `AgentChangedFiles` del informe del editor—; la
  cierran su ✕, pulsar de nuevo la tarjeta o **un clic en el fondo** —el cerebro/velo o el hueco entre
  columnas; no tarjetas, ganglios, cabecera, consola/prompt, menús ni la propia ficha (`NOT_BACKGROUND` en
  `AgentsView`)—: escucha `pointerdown`/`pointerup` en captura sobre el área del cerebro y solo cuenta un
  clic de < 4 px, así que **arrastrar para girar el cerebro no la cierra**; con un menú abierto
  (`[role="dialog"]`/`[data-av-popover]`) el clic solo cierra el menú; Escape no la cierra); **consola** abajo a la izquierda (`AgentsConsole`: quién
  trabaja ahora + el prompt, que `/` enfoca). Reordenar: asa ⋮⋮ (`useTaskDrag`) o `Alt+↑/↓`, dentro de la
  sección o a otra del proyecto; Run sigue ese orden. Las ediciones se escriben con `agentsViewActions.ts`
  (texto puro en `lib/agentsViewEdit.ts`) por el `notesStore`, como un cambio externo para el editor.
- **Mover una tarea** se lleva su bloque entero (línea, encargo y lo que cuelga: subtareas anidadas,
  `agentCutTask`). **A otra nota** solo puede ir un bloque en el que **todo** marcador —el de la tarea y
  los de sus anidadas— esté `queued` o no exista (`agentBlockTravels`, comprobado sobre las líneas del
  corte en `moveAgentViewTask`; la ficha deshabilita el selector de proyecto con el tooltip que lo
  explica): un `agent.md` vive en la carpeta de su nota y no viaja, y una anidada en `review`/`running`
  dejaría su bloque huérfano en la de origen. Al moverse, se descartan los bloques viejos de **todos** los
  ids del bloque (todos en cola) en la nota de origen (`dismissTask`, que solo actúa cuando el id ya no
  está allí). La nota de destino recibe la tarea primero y solo después se quita de la de origen (si
  falla a medias, queda dos veces, nunca en ningún sitio).
- **Las tarjetas de kanban no se mueven desde la vista** (decisión: bloquear; una tarjeta es una línea en
  la columna de su tablero, y sacarla la dejaría con la sangría de la columna en una lista suelta): sin asa
  ⋮⋮, `Alt+↑/↓` no hace nada, no son destino de un arrastre (la línea de soltar salta a la siguiente tarea
  que no es tarjeta o al final; `data-kanban` en la tarjeta) ni vecinas de `Alt+↑/↓`, y la ficha
  deshabilita sección y proyecto con un tooltip que manda a moverla en su tablero. La lógica pura lo
  rechaza también: `agentCutTask` y `agentMoveTaskWithin` devuelven `null` para una tarjeta, y ninguna
  tarea se inserta delante/detrás de una (`placeOf`). Tampoco tienen encargo (una línea).
- **Selección y escritura seguras**: la clave de una tarea sin marcador es `s:<sección>:<n>:<título>`
  (n = qué aparición de ese título es). Si otra ventana o el CLI mete encima una tarea sin marcador con
  el mismo título, la clave pasa a nombrar a esa. La ficha guarda al abrirse una **marca** de la tarea
  (`agentViewTaskPin`: clave, línea, índice y cuántas tareas sin marcador de la sección comparten título)
  y, antes de cada acción que escribe —también título y encargo—, comprueba que la tarea mostrada sigue
  siendo esa (`agentViewTaskPinHolds`: con marcador siempre; sin él, mismo nº de gemelas y, si hay más de
  una, misma línea en el mismo índice). Si no, **no escribe**, avisa («This task changed in the note…») y
  toma la mostrada como la elegida (la siguiente pulsación actúa sobre ella). Tras cada escritura propia
  la marca se renueva. Las tarjetas actúan sobre la línea que pintan (se re-renderizan con cada cambio
  del store); al terminar una acción, la selección sigue a la tarea solo si **sigue elegida en ese
  momento** (`getState()` tras el `await`, no el `selected` del render).
- **Abrir la vista vigila los informes de sus proyectos**: `useAgentReportsWatch` (en
  `useAgentsViewData.ts`; también la lista de la barra de título, `AgentsHoverList`) vigila cada proyecto
  **con marcadores** mientras la vista está abierta (para leer sus bloques), con el mismo `watch` del
  editor pero **pasivo** (`watchMany(…, { passive: true })`): el mantenimiento de `agent.md` (huérfanos y
  descarte por antigüedad, que quita marcadores de las líneas de tareas terminadas antiguas) **sí corre
  sobre notas que el usuario no ha abierto**, pero solo cuando le toca por intervalo, **no forzado** como al
  abrir la nota en el editor. Las primeras lecturas de los N proyectos entran al store **en una sola
  actualización** (la lista y la barra de título se re-renderizan una vez, los grupos no se reordenan
  proyecto a proyecto), y al cerrar la vista o la lista sus vigilancias se mantienen un minuto (ver
  `.agents/context/agent-tasks/ui.md` § «Tareas con agentes: interfaz», *gracia al soltar*): reabrir dentro de ese minuto no relee nada.
- **El chat del cerebro se pliega** mientras la vista está activa (el mismo plegado del panel de IA de
  `BrainView`); al volver a Cerebro queda como estaba. El cerebro se desplaza a la izquierda
  (`setViewOffset`), **sigue girando como siempre** (la autorrotación continua de la vista cerebro; un
  arrastre la para, como allí) y baja al 78 % de opacidad; con ficha abierta, el velo lo oscurece, el
  cerebro se desenfoca/desatura y **se queda quieto** (ritmo `still`: sin autorrotación hasta cerrar la
  ficha). **Sin `backdrop-filter` con la ficha abierta** (rendimiento, 2026-12-04, mismo aspecto): el
  velo (`.av-veil`) solo pone el tinte; el desenfoque y la desaturación son un `filter: blur(9px)
  saturate(0.45)` sobre el envoltorio del cerebro en `BrainView` (`AGENTS_BRAIN_VEILED`, misma
  transición de 0,6 s; no en estrecho, que no tiene velo), porque bajo el velo solo está el cerebro y un
  `filter` sobre un canvas quieto se cachea, mientras que un `backdrop-filter` se recalcula en cada
  fotograma en que algo cambia en pantalla (un glifo de una tarea en curso). El desenfoque funde los
  bordes del canvas con el fondo del contenedor, que es `--bg-editor`, el mismo color con el que se
  borra el canvas: no se nota. Las tarjetas y los ganglios, opacos con la ficha abierta, pierden su
  desenfoque (no se veía), y la ficha también (encima del velo; en estrecho lo conserva). Con esto y los
  glifos en `steps()` (`.agents/context/agent-tasks/ui.md` § Glifos; medido con todos a ~12 fps), con la ficha abierta y una tarea en curso el banco de medida (app
  compilada, Windows) pasó de ~27 % a ~9 % de CPU del proceso GPU en reposo (motor 3D ~9 % → ~4 %) y de
  ~27 % a ~23 % pasando de tarea en tarea (motor 3D ~9 % → ~5 %, picos 12,6 → 8); lo que queda al
  navegar son las transiciones de la ficha y los `backdrop-filter` que siguen en pie (la píldora de
  la cabecera, `.av-pill`, y la lista que despliega). Bajo la vista dibuja a ~30 fps y a pixel ratio 1 (ritmo `calm`): ver `ai.md` §
  "Rendimiento" del cerebro 3D. Las notas con un agente en curso quedan encendidas (`highlightedNoteIds`,
  el efecto de las citas del chat). Se probó un **balanceo** de ±0,2 rad y un **giro hacia el proyecto
  enfocado**: se quitaron (2026-12-02) porque daban sensación de pararse y cambiar de sentido; girando,
  todos los proyectos pasan por delante.
- **Botón *brain* de la barra de título «cargando»**: con el cerebro cerrado y alguna tarea `running` en cualquier nota (de los
  marcadores de las líneas, `agentRunningCount`; no hace falta tenerla abierta) su borde lleva un trazo
  cian que lo recorre (`.titlebar-brain-busy`; con movimiento reducido, borde cian fijo) y el tooltip
  dice «N agent tasks running» (el tooltip sale siempre; el borde, no con el cerebro abierto). Descuenta las
  **sin señal** de las notas cuyo `agent.md` ya leyó esta ventana (`agentTasksStore.byDir`: notas abiertas
  en un editor y, con la vista abierta, sus proyectos), con la misma regla que el editor
  (`resolveAgentDisplayState`); la de una nota no leída cuenta como dice su línea (leerla costaría un
  `watch` por nota).
- **El botón dice adónde lleva** (2026-12-02): con las tareas con agentes activadas **y** el modo Agentes
  (`brainSettingsStore.viewMode === 'agents'`), el botón de la barra de título muestra **`Bot` + «agents»**
  (`titleBar.agentsLabel`: «agents»/«agentes», en minúscula como el «brain» literal) y sus tooltips son
  *Open/Close agents view* (`titleBar.openAgents`/`closeAgents`). Con el modo Cerebro (p. ej. tras «View
  only the brain») o la función apagada vuelve a `Brain` + «brain». Cambia en vivo con el modo, también con
  la vista abierta. El borde «cargando» y el recuento del tooltip no cambian.
- **Botón abierto en gris** (2026-12-03, petición del usuario): con la vista cerebro abierta (Cerebro o
  Agentes) el botón ya no va en acento (`bg-accent/15 text-accent`) sino en un **gris neutro**
  (`bg-text/[0.08] text-text` + aro interior `ring-text/[0.06]`): la vista abierta ya es la señal; el color
  queda para lo que pide atención (el borde cian «cargando»).
- **La lista de tareas al pasar por el botón** (2026-12-03, petición del usuario): con el botón en
  **«agents»** y el **editor en pantalla** (cerebro cerrado), dejar el puntero ~280 ms sobre él muestra
  la **lista de todas las tareas encargadas de todos los proyectos** — la misma de la píldora de la
  cabecera de la vista (`AgentsTaskGroups.tsx`, agrupada por estado en `AGENT_VIEW_PILL_ORDER` con
  `lib/agentsView.ts → agentViewListGroups`, filas `AgentTaskListRow` con el proyecto debajo) sobre la
  superficie de la lista de la sección del editor (`.agent-tasklist`), colgando del botón con
  `taskMenuPosition` (`Brain/agents/AgentsHoverList.tsx`). Se decidió listar **todas las notas**, no la
  sección abierta: la barra de título es global y la de la sección ya está junto al título de la nota.
  Solo se monta mientras se ve: entonces calcula los proyectos (`useAgentProjects(true)`) y sigue sus
  informes (`useAgentReportsWatch`, la parte de `useAgentProjectsWatch` sin cargar las carpetas). Se
  cierra al salir el puntero del botón y de la lista (~180 ms de gracia para cruzar el hueco), al pulsar
  el botón (abre la vista como siempre), con `Esc`, un clic fuera, al cambiar el tamaño o perder el foco
  la ventana. **No toma el foco** (un hover no debe sacarlo de la nota) y no se abre con teclado: el
  cableado de flechas (`stepAgentsListRows`) es el compartido con la cabecera, pero aquí no llega a usarse
  porque pulsar una fila cierra la lista y navega. Una fila abre la vista de agentes en su proyecto con la ficha de la
  tarea (`openInAgentsView({ noteId, taskKey })`). Sin nada encargado no aparece nada (`onEmpty`) y
  vuelve el tooltip del botón; mientras se ve la lista el botón no lleva `title` (taparía la lista).
- **Ir a la vista de agentes desde la nota** (2026-12-02; `agents/openInAgentsView.ts`):
  `openInAgentsView({ noteId, taskKey? })` deja la vista lista y la abre — `focusProject(noteId)`,
  `selectTask` de la tarea (o **ninguna** sin `taskKey`: una ficha abierta de otro proyecto taparía el
  pedido), cierra la lista de la cabecera y el *Run ▾*, pone `viewMode` en `'agents'` (se recuerda, como el
  conmutador de la vista) y `setBrainView(true)`. Se fija **antes** de montar la vista: al abrirse nada lo
  resetea (solo su cierre olvida las notas fijadas y la sección revelada). La clave de una tarea con
  marcador es el **id del marcador** (`AgentViewTask.key`); una `done` con las hechas ocultas se ve igual
  (la elegida es el `keepKey` de `agentProjects` y la ficha lee todas las tareas del proyecto), así que no
  toca `showDone`. Si la nota aún no está al día en el store (escritura pendiente), la selección espera: la
  vista la encuentra cuando llega. `useCanOpenInAgentsView(noteId)` decide si se ofrece: **solo en la
  ventana principal** (`getWindowRole() === 'main'`: las stickies y las ventanas de sección no tienen vista
  cerebro y no hay IPC para pedírselo a la principal), con la función activada y para una nota que la vista
  lista (`agentViewNoteEligible`: ni vinculada, ni cifrada, ni archivada). Dos entradas, ambas con el icono
  **`Bot`** (el de la vista: barra de título y botón *Agents* de la vista cerebro), con test
  (`tests/components/openInAgentsView.test.ts`):
  - **Barra de cola**: un icono tras los recuentos (*Open this note in the agents view*), sin tarea
    elegida; en el popover de la píldora, una fila discreta bajo los recuentos con sus palabras (*Open in
    agents view*), a su mismo borde izquierdo (`.agent-queue-view`).
  - **Informe** (`AgentReportPopover`, prop `noteId` = `agentNoteId(editor)` desde
    `DeadlineTaskItemView` y `KanbanBoardView`): un icono junto a la ✕ de la cabecera (*View this task in
    the agents view*, `.agent-report-view`: el mismo cuadrado discreto que la ✕, pegados) que cierra el
    informe y abre la ficha de la tarea en la vista.
- **Run en otro equipo desde la vista** (2026-12-03; petición del usuario: solo existía en el editor). Con
  equipos emparejados (`useAgentRemoteHosts`; `[]` con la función apagada), sin diálogo propio y también sin
  Run posible aquí (Microsoft Store): pedir no lanza nada en este equipo. Test:
  `tests/components/agentsViewRemote.test.ts`.
  - **▾ de Run del proyecto** (`AgentRunMenu`, prop `onRequestProject`): tras las filas de qué ejecutar, un
    bloque propio (`.av-runrows--remote`) con una fila `.av-rr` por equipo — icono `Monitor`, *Run on
    <equipo>* (`editor.agentTask.remote.runOn`) y el recuento de la cola del proyecto **aún no pedida**
    (prop `remote` = `useAgentRemoteRunPlan`, ver «Pedir una cola no pide dos veces»); tooltip
    `brain.agents.runOnHint`. Deshabilitada sin nada que pedir, sin `agent.md` leído aún, con un Run
    arrancando o con otra petición en curso (la fila pedida dice *Asking…*); con todo pedido dice *Requested
    on <equipo>*. Pide **esa parte de la cola en el orden de Run** (`requestAgentProject(project, hostId,
    ids)` en `agentsViewActions.ts`; sin `ids`, `agentQueuedIds`; vacío, `not_queued` sin preguntar a main). Al acabar, la ▾ se cierra y la nota de la columna (`av-runnote`) dice
    el resultado con los textos del editor (`agentRemoteFeedback`: *Requested on <equipo>* o el error); con
    éxito, onda en la nota. *All projects* no tiene versión remota (una petición es de una nota).
  - **El último equipo se recuerda por proyecto** (2026-12-03, petición del usuario):
    `agentRemoteStore.lastHost` (noteId → hostId, en `localStorage` `noteflow:agents-last-run-host`: es de
    este equipo, como los emparejamientos). Una petición con éxito desde la columna lo guarda; un *Run* aquí
    que arranca (`terminal`/`app`, desde *Only <proyecto>* de la ▾) lo borra; *All projects* no lo toca.
    Mientras apunte a un equipo **aún emparejado**, el botón principal de la cabecera es *Run N* con icono
    `Monitor` y pide la cola a ese equipo (también sin Run posible aquí), y la línea bajo el nombre
    (`.av-folder.is-remote`, en lugar de la carpeta) dice *Runs on <equipo>* (`brain.agents.runsOn`);
    pulsarla vuelve a *ejecutar aquí* (borra el recuerdo) y reaparece la carpeta. Un equipo desemparejado se
    ignora sin borrar la entrada.
  - **Ficha** (`AgentTaskDetail`): un icono `Monitor` en el pie, junto a copiar el prompt, si hay equipos y
    la tarea se puede encargar (`agentCanSend`, como el informe del editor; las notas de la vista nunca son
    cifradas ni vinculadas). Con **un** equipo lo pide directamente (tooltip *Run on <equipo>. <runOnHint>*);
    con **dos o más**, el pie pasa a elegir (el mismo cambio de pie que la confirmación de *Discard*:
    *Run it on another computer:*, *Cancel* y un botón `.av-d-host` por equipo). Una tarea que no está en
    cola (fallida, sin señal, hecha desmarcada, sin encargar) **vuelve antes a la cola**
    (`ensureQueued`, lo mismo que hace *Copy prompt* de la ficha; el tooltip lo dice: *Puts it back in the
    queue first*). Pasa por `stillChosen` como toda acción de la ficha; el resultado, en la nota de la columna.
    **Una tarea para revisar no ofrece ni este icono ni *Copy prompt*** (2026-12-03, `agentCanSend`). En su
    lugar, el pie lleva **Back to the queue** como icono (`RotateCcw`, `requeueAgentViewTask`, como el
    botón principal de una fallida), junto a *Mark as done*, que es el principal. Ya en cola, se puede
    volver a mandar desde ahí (test en `tests/components/agentsViewReviewDetail.test.ts`).
  - **Estado de la petición** (`useAgentRemoteMark(task.id, task.state)`, solo `queued`): en la **tarjeta**,
    la línea bajo el título (`.av-cs--remote`, con el icono) dice *Requested on <equipo> · <hora>* o, en rojo,
    *<equipo> couldn't run it: <motivo>* (`agentRemoteLine`); rechazada, la **casilla se dibuja como la de
    una fallida** y pulsarla abre la ficha en vez de sacarla de la cola (`agentRemoteBoxOpensReport`, la regla
    del editor). La etiqueta de estado de la derecha sigue diciendo *Queued* (sigue en cola; no cabría el
    nombre del equipo). En la **ficha**, en lugar de la línea «In the queue…»: *Requested on <equipo> ·
    <hora>* (`.av-d-remote`) o, rechazada, el bloque de fallo (`av-d-say` en tono `failed`) con *Didn't run
    on <equipo>* y el motivo.
- **API de la escena** (`Brain/brainSceneHandle.ts`, la rellena `BrainScene` —3D— o `BrainCanvas` —2D—
  en un ref de `BrainView` que la vista lee por contexto, `agents/sceneContext.ts`; `null` mientras no hay
  ninguno montado o la escena 3D se rehace): `element`, `projectNote(id, out)` / `projectCore(out)`
  (posición en pantalla del último fotograma y si mira a la cámara, sin reservar memoria con `out`),
  `setViewOffset` y `fireWave(id)`. Nada de esto re-renderiza React. En 2D, `front` es `false` si el nodo
  queda fuera del hueco del cerebro tras mover la cámara, y `setViewOffset` no hace nada (ver § «El
  cerebro 2D: Constelación»).
- **Sinapsis** (`agents/AgentSynapses.tsx`, geometría pura en `lib/agentsSynapse.ts`): un canvas 2D entre
  el velo y las columnas, en el lenguaje del alambre (polilínea angular de una Bézier con tangentes
  horizontales muestreada cada ~36 px, 3–13 tramos, ruido lateral **fijo por línea** —sale de un hash de
  su clave—, punto en cada vértice, resplandor aditivo en oscuro, todo al 72 %): nodo → ganglio (color del
  grupo; atenuada si el nodo mira atrás), núcleo → proyectos con agente en curso (cian con impulsos),
  sección del ganglio enfocado → cada tarea según su estado (punteada gris sin encargar, discontinua del
  color del grupo en cola, cian con impulsos en curso, ámbar que late con impulsos de vuelta si te
  necesita, morada para revisar, roja **cortada al 70 % con anillo** si falló —naranja si se
  interrumpió—, gris quieta sin señal —no está en curso—, verde tenue hecha), sección → «+ task» (punteada gris;
  ámbar discontinua mientras se escribe) y tarjeta elegida → ficha (gris). Con ficha abierta bajan de
  intensidad, y **las del cerebro** (nodo → ganglio, núcleo → proyecto en curso, el anillo del núcleo y
  el de un proyecto que te necesita) **se apagan del todo** al ritmo del velo (no en estrecho, que no
  tiene velo): el cerebro queda desenfocado y quieto detrás, y una línea animada hacia él solo era ruido
  (2026-12-09); las de las tareas no elegidas, al 45 %; al pasar por una sección, las ajenas al 25 %. (Las
  **tarjetas** no elegidas, con `.av-fan.has-sel`, solo bajan al 78 % —al 50 % se leían mal, 2026-12-03—
  y vuelven al 100 % al pasar el puntero; la elegida se distingue por su borde ámbar con brillo; las de
  una sección ajena a la señalada, al 30 %.) Una
  línea nueva **crece desde la sección** (0,5 s; 45 ms entre una y otra al cambiar de proyecto). **En 2D
  salen igual** de los nodos del canvas 2D (mismo handle; desde 2026-12-09).
  - **Un solo bucle `requestAnimationFrame`** que también escribe el **arco** de las tarjetas: radio
    1500 px, las del centro vertical de la columna hasta ~35–43 px más a la derecha en una columna de
    600–720 px de alto (`translate` por
    tarjeta, más los nombres de sección y el «+ task»; `--dx` en cada tarjeta y `--dxm` en la columna, que
    lee el trazo punteado de la etiqueta de estado para que todas queden en la misma vertical). El arco
    crece con la altura (~150 px con una columna de 1300 px, ventana maximizada) y la columna recorta en
    horizontal lo que sobresale (`overflow-y: auto`): por eso se **aplana al hueco** que la columna deja a
    la derecha de una tarjeta (`arcScale(slack, ancho interior − ancho de tarjeta)`, puro en
    `lib/agentsSynapse.ts`, con tests); sin él, con la ficha abierta (hueco ~64 px) las tarjetas se
    cortaban a media anchura (2026-12-03). Las
    etiquetas se ocultan con ficha abierta, en estrecho y con la columna < 400 px (container query
    `av-fan`); cuando se ven, las tarjetas ceden hasta 96 px.
  - **El DOM se lee solo cuando algo cambió**: scroll (captura en la vista), `ResizeObserver`,
    `MutationObserver` (hijos, texto y `class`; **no** `style`, que es donde el bucle escribe el arco) y
    transiciones/animaciones en curso (mientras duran, 700 ms); además, una lectura cada 30 fotogramas
    como red. Entre medias usa los rects cacheados; los nodos del cerebro sí se proyectan en cada
    fotograma (el cerebro gira). **No dibuja** si nada se mueve (movimiento reducido, escena quieta) y **para**
    con la ventana oculta (`visibilitychange` + `onWindowVisibility`, como `BrainScene`). Un fotograma en el
    que algo se movió (el cerebro —que bajo la vista ya dibuja a ~30 fps, ritmo `calm`—, el DOM) se dibuja
    al momento, para que las líneas no se separen de los nodos; la animación propia de las líneas
    (impulsos, crecer, latir) solo a **~30 fps** (`ANIM_MIN_GAP_MS`, 29 ms), y con la ficha
    abierta, una vez que sus líneas han bajado de intensidad, **al paso del giro del glifo «En curso»**
    (`DETAIL_ANIM_STEP_MS` = 900/22 ms, el `steps(22)` de 0,9 s de `.agent-g-spin`, ~24 fps; mientras
    bajan, al ritmo normal: esa transición avanza por dibujo). Va por reloj (un dibujo por cada paso de
    `floor(ms / paso)`), no por hueco mínimo, para dar los mismos ~24 cambios por segundo que el CSS en
    una pantalla de 60 Hz (un hueco de 41 ms se redondearía a 3 fotogramas = 20 fps). Hasta 2026-12-09
    era ~15 fps y los impulsos se veían a tirones junto al glifo.
- **Animaciones** (apartado 10 del SPEC, todas apagadas con `prefers-reduced-motion`): FLIP al cambiar de sitio
  (`agents/useFlip.ts`, 0,38 s: tarjetas, nombres de sección y ganglios; lee `offsetTop`, así que ni el
  scroll, ni un FLIP en curso, ni el `translate` del arco cuentan; un resize relee sin animar); tarjetas
  que entran **38 ms escalonadas** al enfocar un proyecto (`--av-i`, solo las que se ven al montar la
  columna); **cambio de estado** = la casilla salta (1,7 → 1, 0,46 s) y la tarjeta destella el color nuevo
  (`.av-flash`, 0,7 s) **sin moverse**; etiqueta de estado con fundido (0,25 s, la etiqueta va con `key`
  del estado); barra de progreso con transición de 0,6 s. **El cerebro reacciona**: onda (`fireWave`) en
  la nota al encolar, al ejecutar y **al terminar** una tarea (paso a *review*/*done*, de cualquier
  proyecto: `AgentsView` compara estados entre renders).
- **Ancho estrecho** (área del cerebro < 820 px, `agents/layout.ts`; lo decide `BrainView` y pasa
  `narrow`, que pone `.is-narrow`): el cerebro en una **franja de 250 px** arriba (centrado, un poco
  arriba), sin velo; debajo, en una sola columna que hace scroll (`.av-layout`): la cabecera (se parte),
  los ganglios en una **tira con scroll lateral** (150 px mínimo, 200 el enfocado), la ficha a todo el
  ancho y las tareas como **filas** dentro de un panel. Sin consola (ni prompt ni `/`), sin etiquetas y
  sin sinapsis de sección: solo las del cerebro a los ganglios.
- **Vacío**: con la opción activada y ningún proyecto, un panel explica qué es un proyecto y ofrece
  «+ Project» (nota nueva o existente).
- **Anchos de las columnas** (`agentsView.css`, unidades del contenedor de la vista): los ganglios ocupan 250 px sin ficha. Con la ficha abierta, ganglios
  `clamp(168px, 19cqw, 242px)`, tareas `clamp(236px, 25cqw, 350px)`, ficha `clamp(346px, 40cqw, 620px)` (la
  ficha se lleva lo más: el informe se lee ahí) y cuatro huecos iguales `max(22px, (100cqw − las tres +
  18px) / 4)`. Los mínimos suman 750 px: con huecos de 22 px caben justo en los 820 px del umbral del
  estrecho.
- **Hechas ocultas por defecto, y la elección se recuerda** (2026-12-03, petición del usuario: cada
  arranque volvía a mostrarlas). `agentsViewStore.showDone` se lee al cargar de `localStorage`
  (`noteflow:agents-show-done`, `'1'`/`'0'`, por equipo; sin clave → ocultas) y `setShowDone` la escribe;
  el interruptor «N done» de la cabecera y el «N done» de una sección la cambian.
- **Ganglios plegados con borde** fino (`inset 0 0 0 1px`, `--av-hair` + 0,06; más al pasar) para que se
  lean como pulsables, también en la tira del estrecho; el enfocado lleva su aro del color del grupo.
- **Estructura**: `components/Brain/agents/` (`AgentsView` raíz; `AgentsHeader`, `AgentGanglia`, `AgentNewProject`,
  `AgentProjectColumn`, `AgentTaskCard`, `AgentTaskDetail`, `AgentsConsole`, `AgentRunMenu`,
  `AgentTaskField`, `AgentSynapses`, `AgentsTaskGroups` (la lista de tareas encargadas, también en
  `AgentsHoverList`, la del botón de la barra de título); hooks `useAgentsViewData` —proyectos y vigilancia
  de los informes, `useRunningAgentTaskCount`—, `useAddAgentTask`, `useTaskDrag`, `useFlip`, `useDismiss`; `agentsViewActions`,
  `viewStates`, `projectColor`, `sceneContext`, `layout`; estilos en `agentsView.css`, todo con prefijo
  `av-`), `stores/agentsViewStore.ts` (estado de UI de la sesión), `lib/agentsView.ts`,
  `lib/agentsViewEdit.ts` y `lib/agentsSynapse.ts` (puros, con tests en `tests/lib/`).
- **Pendiente / límites**: **deshacer** (las ediciones se escriben como cualquier cambio de la nota; el
  `Ctrl+Z` del editor no las ve), y reordenar arrastrando **entre proyectos** (se mueve desde la ficha). **Sin verificar**: fluidez con GPU real y
  con muchos proyectos/tareas en un vault real, lectores de pantalla.
