# Tareas con agentes: la vista de agentes del cerebro

- [Activación y modos](#activación-y-modos)
- [Qué nota es un proyecto](#qué-nota-es-un-proyecto)
- [Secciones y tareas visibles](#secciones-y-tareas-visibles)
- [Estados](#estados)
- [Composición](#composición)
- [Mover y editar tareas](#mover-y-editar-tareas)
- [Vigilancia de los informes](#vigilancia-de-los-informes)
- [El cerebro detrás de la vista](#el-cerebro-detrás-de-la-vista)
- [Botón de la barra de título](#botón-de-la-barra-de-título)
- [Ir a la vista de agentes desde la nota](#ir-a-la-vista-de-agentes-desde-la-nota)
- [Run en otro equipo desde la vista](#run-en-otro-equipo-desde-la-vista)
- [Sinapsis](#sinapsis)
- [Animaciones y anchos](#animaciones-y-anchos)
- [Límites](#límites)

Una vista **dentro de la vista cerebro** para gestionar las tareas con agentes sin ir a la nota: verlas,
crearlas, editarlas, encolarlas, ordenarlas, ejecutarlas, leer su informe y configurar cómo se ejecutan.
**No guarda nada propio**: lee y escribe las mismas líneas con marcador `🤖<id>:<estado>` y los mismos
`agent.md` que el editor (`.agents/context/agent-tasks/format.md`), con las mismas reglas. Lo que ve el
usuario: `.agents/context/agent-tasks/product.md` § "Vista de agentes". El código vive en
`src/components/Brain/agents/` (prefijo CSS `av-`), `src/stores/agentsViewStore.ts` (estado de UI de la
sesión) y `src/lib/agentsView.ts`, `agentsViewEdit.ts` y `agentsSynapse.ts` (puros, con tests en
`tests/lib/`).

## Activación y modos

- Solo con las tareas con agentes activadas. Apagadas, no existe nada: ni el conmutador, ni la vista, ni el
  borde del botón *brain*.
- Dos modos de la vista cerebro, Agentes y Cerebro (`brainSettingsStore.viewMode`, `localStorage`
  `noteflow:brain-view-mode`, por equipo; la primera vez, Agentes). Un solo conmutador: «View only the brain»
  en la cabecera de la vista y «Agents» en el cerebro; no hay un «volver a las tareas» aparte.

## Qué nota es un proyecto

`isAgentProject` / `agentProjects` (`lib/agentsView.ts`). Un proyecto es una nota con:

- alguna tarea con marcador 🤖, o
- carpeta de proyecto de Run en este equipo (`agentTasks.folders`, leídas todas de una vez con el IPC de solo
  lectura `agent-run:list-folders` → `agentTasksStore.loadAllFolders`), o
- creada con «+ Project» en esta sesión (`agentsViewStore.pinnedNoteIds`; deja de contar al salir de la vista
  si no tiene ni tarea ni carpeta, y la nota no se borra).

No hay campo en el frontmatter: se descartó un `project: true` para no tocar el formato de nota ni sus tres
espejos. Nunca una nota vinculada, cifrada o archivada (`agentViewNoteEligible`). Los proyectos van
ordenados por título, para que los cambios de estado no los muevan.

«+ Project» (`AgentNewProject.tsx`) se abre **en sitio** porque la columna de ganglios hace scroll y
cortaría un menú flotante. Con «Existing note…», elegir una nota abre el diálogo de carpeta de Run
(`agentTasksStore.pickFolder`): guardarla la hace proyecto (regla «tiene carpeta»); cancelarlo no añade
nada.

## Secciones y tareas visibles

`agentSectionTasks`, `agentProjects`. «Tarea» = una línea de checklist de la sección, con o sin marcador, en
el orden de la nota; una anidada solo si lleva marcador propio.

- **Una sección solo aparece si tiene al menos una tarea con marcador 🤖** (en cualquier estado, también
  `done`). Una con checklists normales y ninguna con agente no se enseña **ni cuenta**: sus tareas no entran
  en `project.tasks`, así que tampoco en recuentos, señales, sinapsis ni Run.
- Dentro de una sección que aparece, las tareas sin marcador salen como «Not handed over» y se pueden
  encolar.
- Con las hechas ocultas, una sección con tareas con agente todas hechas **sigue saliendo** (cabecera, «N
  done» y su «+ task»). Motivo: ya se usó para agentes y debe poder recibir más.
- Las demás secciones se pueden **revelar** con «+ task in another section» (`agentsViewStore.reveal`, una a
  la vez): salen con sus checklists normales como tareas sin encargar. Dejan de estar reveladas al enfocar
  otro proyecto o al salir de la vista; si para entonces tienen una tarea con agente, siguen saliendo por la
  regla.
- El destino del prompt (`en [Proyecto ▾] / [Sección ▾]`) lista todas las secciones.
- Hechas ocultas por defecto; la elección se recuerda por equipo (`agentsViewStore.showDone`, `localStorage`
  `noteflow:agents-show-done`).

## Estados

`agentViewTaskState`: `open` (sin marcador), los del editor y `no-signal` derivado del bloque.

- `interrupted` y `no-signal` usan la casilla y el color del editor, con la acción de fallida (volver a la
  cola).
- **«Sin señal» no es «en curso».** Solo cuenta como en curso lo que de verdad está `running` (estado
  mostrado): los carriles y la cabecera de la consola, la sinapsis del núcleo, las notas encendidas del
  cerebro y el recuento del botón *brain*. `no-signal` va aparte (píldora, señales del ganglio, sinapsis gris
  quieta) y la ficha usa los textos del informe del editor, sin «X so far».
- `accepted` se deriva como en el editor y tiene píldora, señal del ganglio y sinapsis propias (cian continua,
  tenue y quieta). No cuenta como en curso ni entra en *Run N*.
- Lo hecho por un agente va en verde aquí (en el editor, cian).

## Composición

Cabecera (`AgentsHeader`), ganglios (`AgentGanglia`, un chip por proyecto), columna de tareas del proyecto
enfocado (`AgentProjectColumn`), tarjetas (`AgentTaskCard`), ficha (`AgentTaskDetail`) y consola abajo a la
izquierda (`AgentsConsole`, el prompt que `/` enfoca).

- **El «▶ Run N ▾» de la columna es el único Run de la vista** y ejecuta solo la cola del proyecto; la ▾
  ejecuta todos y lleva los ajustes de ejecución (`AgentRunMenu`, con las filas de
  `Editor/AgentRunSettingsRows.tsx` que comparte con el editor). Sin Run posible (Microsoft Store, Windows
  sin Node) el botón principal ya es *Copy prompt*.
- **Copiar el prompt** va integrado en la fila «▶ Only <proyecto> N» de la ▾ (un icono al final, no un botón
  suelto: lo pidió así el usuario) y copia **las mismas tareas** que esa fila ejecutaría, sin tocar la nota
  y sin cerrar la ▾. «All projects» no lo lleva: un prompt es de una nota.
- **La ficha se cierra** con su ✕, pulsando de nuevo la tarjeta o con un clic en el fondo (el cerebro o el
  hueco entre columnas; no tarjetas, ganglios, cabecera, consola ni menús: `NOT_BACKGROUND` en
  `AgentsView`). Escucha `pointerdown`/`pointerup` en captura y solo cuenta un clic de < 4 px, para que
  **arrastrar para girar el cerebro no la cierre**. Con un menú abierto, el clic solo cierra el menú. Escape
  no la cierra.
- Reordenar: asa ⋮⋮ (`useTaskDrag`) o `Alt+↑/↓`, dentro de la sección o a otra del proyecto; Run sigue ese
  orden.
- Las ediciones se escriben con `agentsViewActions.ts` (texto puro en `lib/agentsViewEdit.ts`) por el
  `notesStore`, como un cambio externo para el editor.
- Sin ningún proyecto, un panel explica qué es un proyecto y ofrece «+ Project».

## Mover y editar tareas

### Mover una tarea

- Se lleva su bloque entero: línea, encargo y subtareas anidadas (`agentCutTask`).
- **A otra nota** solo puede ir un bloque en el que **todo** marcador (el de la tarea y los de sus anidadas)
  esté `queued` o no exista, y ninguno aceptado (`agentBlockTravels`, comprobado en `moveAgentViewTask`; la ficha deshabilita el
  selector de proyecto). Motivo: un `agent.md` vive en la carpeta de su nota y no viaja, y una anidada en
  `review`/`running` dejaría su bloque huérfano en la de origen. A una aceptada la buscaría allí su agente.
- Al moverse, se descartan en la nota de origen los bloques viejos de todos los ids del bloque
  (`dismissTask`, que solo actúa cuando el id ya no está allí).
- **La nota de destino recibe la tarea primero** y solo después se quita de la de origen: si falla a medias,
  queda dos veces, nunca en ningún sitio.

### Las tarjetas kanban no se mueven desde la vista

Una tarjeta es una línea en la columna de su tablero, y sacarla la dejaría con la sangría de la columna en
una lista suelta. Sin asa, `Alt+↑/↓` no hace nada, no son destino ni vecinas de un movimiento, y la ficha
deshabilita sección y proyecto con un tooltip que manda a moverla en su tablero. La lógica pura lo rechaza
también: `agentCutTask` y `agentMoveTaskWithin` devuelven `null` para una tarjeta, y ninguna tarea se inserta
junto a una (`placeOf`).

### Selección y escritura seguras

La clave de una tarea sin marcador es `s:<sección>:<n>:<título>` (n = qué aparición de ese título es); la de
una con marcador, el id del marcador. Si otra ventana o el CLI mete encima una tarea sin marcador con el mismo
título, la clave pasa a nombrar a esa.

- La ficha guarda al abrirse una **marca** de la tarea (`agentViewTaskPin`) y, antes de cada acción que
  escribe (también título y encargo), comprueba que la tarea mostrada sigue siendo esa
  (`agentViewTaskPinHolds`). Si no, **no escribe**, avisa («This task changed in the note…») y toma la
  mostrada como la elegida. Tras cada escritura propia la marca se renueva.
- Al terminar una acción, la selección sigue a la tarea solo si sigue elegida en ese momento (`getState()`
  tras el `await`, no el `selected` del render).

## Vigilancia de los informes

`useAgentReportsWatch` (`useAgentsViewData.ts`; también la lista del botón de la barra de título) vigila cada
proyecto con marcadores mientras la vista está abierta, con el mismo `watch` del editor pero **pasivo**
(`watchMany(…, { passive: true })`).

- El mantenimiento de `agent.md` (huérfanos y descarte por antigüedad, que quita marcadores de tareas
  terminadas antiguas) sí corre sobre notas que el usuario no ha abierto, pero solo cuando le toca por
  intervalo, **no forzado** como al abrir la nota en el editor.
- Las primeras lecturas de los N proyectos entran al store en **una sola actualización**, para no
  re-renderizar ni reordenar grupos proyecto a proyecto.
- Al cerrar la vista, las vigilancias se mantienen un minuto (la gracia al soltar de
  `.agents/context/agent-tasks/ui.md` § "Estados en vivo: `agentTasksStore`").

## El cerebro detrás de la vista

- El chat del cerebro se pliega mientras la vista está activa y vuelve como estaba.
- El cerebro se desplaza a la izquierda (`setViewOffset`), **sigue girando** (un arrastre lo para, como en la
  vista cerebro) y baja de opacidad. Se descartaron un balanceo y un giro hacia el proyecto enfocado: daban
  sensación de pararse y cambiar de sentido; girando, todos los proyectos pasan por delante.
- Con la ficha abierta, el velo lo oscurece, el cerebro se desenfoca y **se queda quieto** (ritmo `still`).
- **Sin `backdrop-filter` con la ficha abierta**: el velo solo tiñe, y el desenfoque es un `filter` sobre el
  envoltorio del cerebro en `BrainView` (`AGENTS_BRAIN_VEILED`). Decisión y medida:
  `.agents/decisions/agent-tasks-view-veil-filter.md`.
- Bajo la vista el cerebro dibuja a ~30 fps y pixel ratio 1 (ritmo `calm`; `.agents/context/ai.md` §
  "Rendimiento"). Las notas con un agente en curso quedan encendidas (`highlightedNoteIds`).

### API de la escena

`Brain/brainSceneHandle.ts`, rellenada por `BrainScene` (3D) o `BrainCanvas` (2D) en un ref de `BrainView`
que la vista lee por contexto (`agents/sceneContext.ts`); `null` mientras no hay escena montada o la 3D se
rehace. Da `projectNote(id, out)` / `projectCore(out)` (posición del último fotograma y si mira a la cámara,
sin reservar memoria), `setViewOffset` y `fireWave(id)`. **Nada de esto re-renderiza React.** En 2D, `front`
es `false` si el nodo queda fuera del hueco del cerebro y `setViewOffset` no hace nada
(`.agents/context/ai/brain-2d.md` § "El cerebro 2D").

## Botón de la barra de título

- **Borde «cargando»:** con el cerebro cerrado y alguna tarea `running` en cualquier nota (de los marcadores
  de las líneas, `agentRunningCount`), el borde lleva un trazo cian y el tooltip dice «N agent tasks
  running». Descuenta las sin señal de las notas cuyo `agent.md` ya leyó esta ventana
  (`agentTasksStore.byDir`); la de una nota no leída cuenta como dice su línea, porque leerla costaría un
  `watch` por nota.
- **El botón dice adónde lleva:** con la función activada y el modo Agentes muestra `Bot` + «agents»; si no,
  `Brain` + «brain». Cambia en vivo con el modo.
- Con la vista cerebro abierta, el botón va en gris neutro, no en acento: la vista abierta ya es la señal y
  el color queda para lo que pide atención (el borde cian).
- **Lista al pasar el puntero** (`Brain/agents/AgentsHoverList.tsx`): con el botón en «agents» y el editor en
  pantalla, ~280 ms de hover muestran la lista de **todas las tareas encargadas de todos los proyectos**
  (`AgentsTaskGroups`, la misma de la píldora de la cabecera de la vista). Se decidió listar todas las notas
  porque la barra de título es global y la de la sección ya está junto al título de la nota. Solo se monta
  mientras se ve. **No toma el foco** (un hover no debe sacarlo de la nota) y no se abre con teclado. Una fila
  abre la vista en su proyecto con la ficha de la tarea.

## Ir a la vista de agentes desde la nota

`openInAgentsView({ noteId, taskKey? })` (`agents/openInAgentsView.ts`): `focusProject`, `selectTask` de la
tarea (o ninguna sin `taskKey`: una ficha abierta de otro proyecto taparía el pedido), cierra la lista de la
cabecera y el *Run ▾*, pone `viewMode` en `'agents'` y abre la vista.

- Se fija **antes** de montar la vista: al abrirse nada lo resetea (solo su cierre olvida las notas fijadas y
  la sección revelada).
- Una `done` con las hechas ocultas se ve igual (la elegida es el `keepKey` de `agentProjects`), así que no
  toca `showDone`. Si la nota aún no está al día en el store, la vista la encuentra cuando llega.
- `useCanOpenInAgentsView(noteId)` lo ofrece **solo en la ventana principal**: las stickies y las ventanas de
  sección no tienen vista cerebro y no hay IPC para pedírselo a la principal. Además, función activada y nota
  que la vista lista (`agentViewNoteEligible`).
- Entrada desde la nota: el icono `Bot` del informe (`AgentReportPopover`, prop `noteId`), que cierra el
  informe y abre la ficha; la lista del botón de la cabecera también. Test: `tests/components/openInAgentsView.test.ts`.

## Run en otro equipo desde la vista

Con equipos emparejados (`useAgentRemoteHosts`; `[]` con la función apagada), también sin Run posible aquí:
pedir no lanza nada en este equipo. Las reglas de la petición:
`.agents/context/agent-tasks/remote.md` § "Pedir una cola no pide dos veces". Mismas funciones que el editor
(`requestAgentTasksFor`, `useAgentRemoteMark`, `agentRemoteFeedback`, `agentRemoteLine`). Test:
`tests/components/agentsViewRemote.test.ts`.

- **▾ de Run del proyecto** (`AgentRunMenu`, prop `onRequestProject`): una fila *Run on <equipo>* por equipo
  con el recuento de la cola del proyecto **aún no pedida** (`useAgentRemoteRunPlan`). Pide esa parte de la
  cola en el orden de Run (`requestAgentProject(project, hostId, ids)` en `agentsViewActions.ts`). *All
  projects* no tiene versión remota: una petición es de una nota.
- **El último equipo se recuerda por proyecto** (`agentRemoteStore.lastHost`, `localStorage`
  `noteflow:agents-last-run-host`, de este equipo como los emparejamientos). Una petición con éxito desde la
  columna lo guarda; un Run local desde *Only <proyecto>* lo borra; *All projects* no lo toca. Mientras apunte
  a un equipo aún emparejado, el botón principal pide la cola a ese equipo y la línea bajo el nombre dice
  *Runs on <equipo>* en lugar de la carpeta; pulsarla vuelve a ejecutar aquí. Un equipo desemparejado se
  ignora sin borrar la entrada.
- **Ficha:** un icono `Monitor` en el pie si hay equipos y la tarea se puede encargar (`agentCanSend`). Con
  un equipo lo pide directamente; con varios, el pie pasa a elegir. Una tarea que no está en cola vuelve
  antes a la cola (`ensureQueued`, como *Copy prompt* de la ficha). Pasa por `stillChosen` como toda acción
  de la ficha.
- Una tarea para revisar no ofrece ni este icono ni *Copy prompt* (`agentCanSend`): su pie lleva *Mark as
  done* como principal y *Back to the queue* (`requeueAgentViewTask`). Test:
  `tests/components/agentsViewReviewDetail.test.ts`.
- **Estado de la petición** (`useAgentRemoteMark`, solo `queued`): la tarjeta y la ficha dicen *Requested on
  <equipo>* o, rechazada, el motivo. Rechazada, la casilla se dibuja como fallida y pulsarla abre la ficha en
  vez de sacarla de la cola (`agentRemoteBoxOpensReport`, la regla del editor). La etiqueta de estado sigue
  diciendo *Queued*: sigue en cola y no cabría el nombre del equipo.

## Sinapsis

`agents/AgentSynapses.tsx` (geometría pura en `lib/agentsSynapse.ts`): un canvas 2D entre el velo y las
columnas con las líneas nodo → ganglio, núcleo → proyectos con agente en curso, sección → cada tarea según su
estado y tarjeta elegida → ficha. En 2D salen igual de los nodos del canvas 2D (mismo handle).

- Con la ficha abierta, **las líneas del cerebro se apagan del todo** al ritmo del velo (no en estrecho, que
  no tiene velo): el cerebro queda desenfocado y quieto detrás, y una línea animada hacia él solo era ruido.
  Las de las tareas no elegidas bajan de intensidad.
- **Un solo bucle `requestAnimationFrame`**, que también escribe el **arco** de las tarjetas (`translate` por
  tarjeta, `--dx`/`--dxm`). El arco se **aplana al hueco** que la columna deja a la derecha de una tarjeta
  (`arcScale`, puro, con tests): la columna recorta en horizontal, y sin él, con la ficha abierta, las
  tarjetas se cortaban a media anchura.
- **El DOM se lee solo cuando algo cambió:** scroll, `ResizeObserver`, `MutationObserver` (hijos, texto y
  `class`; **no `style`**, que es donde el bucle escribe el arco y se realimentaría) y transiciones en curso;
  además, una lectura cada 30 fotogramas como red. Los nodos del cerebro sí se proyectan en cada fotograma
  (el cerebro gira).
- No dibuja si nada se mueve y para con la ventana oculta (`visibilitychange` + `onWindowVisibility`). Un
  fotograma en el que algo se movió se dibuja al momento, para que las líneas no se separen de los nodos; la
  animación propia de las líneas va a ~30 fps (`ANIM_MIN_GAP_MS`) y, con la ficha abierta, al paso del giro
  del glifo «En curso» (`DETAIL_ANIM_STEP_MS`, el `steps(22)` de 0,9 s de `.agent-g-spin`). Va por reloj
  (`floor(ms / paso)`), no por hueco mínimo, para dar los mismos ~24 cambios por segundo que el CSS en una
  pantalla de 60 Hz.

## Animaciones y anchos

- Todas apagadas con `prefers-reduced-motion`. FLIP al cambiar de sitio (`agents/useFlip.ts`) lee
  `offsetTop`, así que ni el scroll, ni un FLIP en curso, ni el `translate` del arco cuentan; un resize relee
  sin animar.
- Un cambio de estado destella la tarjeta **sin moverla**. El cerebro reacciona con una onda (`fireWave`) al
  encolar, al ejecutar y al terminar una tarea de cualquier proyecto (`AgentsView` compara estados entre
  renders).
- **Ancho estrecho:** área del cerebro < 820 px (`agents/layout.ts`; lo decide `BrainView`): el cerebro en
  una franja arriba sin velo, todo en una columna con scroll, ganglios en una tira lateral. Sin consola, sin
  etiquetas y sin sinapsis de sección.
- Los anchos mínimos de las tres columnas con ficha (750 px entre las tres, `agentsView.css`) y los huecos
  mínimos de 22 px están calculados para caber justo en los 820 px del umbral del estrecho: si cambias unos,
  revisa el otro.

## Límites

- **Deshacer:** las ediciones se escriben como cualquier cambio de la nota y el `Ctrl+Z` del editor no las
  ve.
- Reordenar arrastrando entre proyectos no existe (se mueve desde la ficha).
- Sin verificar: fluidez con GPU real y con muchos proyectos y tareas, y lectores de pantalla.
