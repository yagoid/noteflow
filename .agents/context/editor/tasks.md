# Editor: tareas y checklists

- [Editor: mover tareas (arrastrar, Alt+↑/↓) y "marcadas al final"](#editor-mover-tareas-arrastrar-alt-y-marcadas-al-final)
- [Editor: menú de tarea (importancia + deadline en un solo botón)](#editor-menú-de-tarea-importancia--deadline-en-un-solo-botón)
- [Editor: progreso de las checklists (riel en el margen izquierdo)](#editor-progreso-de-las-checklists-riel-en-el-margen-izquierdo)

## Editor: mover tareas (arrastrar, Alt+↑/↓) y "marcadas al final"

Solo modo markdown (el modo texto no se toca). Toda la lógica de documento está en
**`src/lib/listItemMove.ts`** (ProseMirror puro: estado/doc → transacción; tests con el esquema real y
round-trip markdown en `tests/lib/listItemMove.test.ts`). Las alarmas se leen por regex por línea
(`alarmUtils`), así que mover ítems no las afecta; las anotaciones 📅⏰🔺 van en los atributos del nodo
y viajan con él.

- **Primitiva `moveListItem(tr, itemPos, slot, replacement?)`:** borra el ítem (con su subárbol) y lo
  inserta en un hueco `{listPos, index}` de una lista → **una transacción, un Ctrl+Z**. Reglas
  (`checkItemMove` → `'ok' | 'noop' | 'invalid'`): solo en una lista de su tipo (`taskItem` →
  `taskList`; nunca en viñetas/numeradas, ver "tareas, viñetas y numeradas nunca son hermanas"),
  nunca dentro de su propio subárbol, y el hueco justo antes/después de sí mismo es `noop`. Si el
  ítem era el **único** de su lista, la lista se borra con él (un `taskList` vacío no es válido);
  si esa lista era lo único de una cita/celda, el movimiento se rechaza. Una selección dentro del
  ítem viaja con él (mismo offset).
- **Arrastrar (`components/Editor/taskDrag.ts`):** asa `⋮⋮` (`GripVertical`) en cada tarea
  (`DeadlineTaskItemView`), **fuera del flujo** (`position: absolute; right: 100%` del `<li>`, que
  ahora es `position: relative`): en el padding izquierdo del editor para las de primer nivel y en la
  columna de la casilla del padre para las subtareas, así **no empuja el texto** en Full, Readable ni
  sticky (en el sticky ocupa justo sus 0.75rem). Visible solo en hover de **su propia fila**
  (`:hover:not(:has(li:hover))`); no se pinta en editores de solo lectura ni existe en las vistas
  estáticas (`htmlFromMarkdown`). Es un `<button>` para que el `stopEvent` del NodeView de TipTap deje
  el press fuera de ProseMirror (por eso su `svg` lleva `pointer-events: none`: con el icono como
  target, ProseMirror procesaría el mousedown antes que React); `onMouseDown` hace `preventDefault`
  (el foco y la selección del editor no se mueven). Mecánica **idéntica al kanban** (helpers comunes
  en **`pointerDrag.ts`**: umbral, auto-scroll vertical, `verticalScroller`, `swallowNextClick`):
  ghost portalado a `<body>` (copia del `<li>` con subtareas en una tarjeta `.kanban-ghost.task-ghost`
  de `width: max-content` con tope el ancho de la fila —mismos saltos de línea— y `.task-content` sin
  crecer, para que las etiquetas vayan tras el texto: con la tarjeta tan ancha como la fila y girada
  1°, en Readable quedaban al otro extremo una línea más abajo;
  el `checked` de las casillas copiado a mano porque es propiedad, no atributo), origen atenuado
  (`data-drag-source`), línea neón `.kanban-drop-line.task-drop-line` (`position: fixed`), bucle rAF
  con hit-test + auto-scroll, `Esc` cancela, el click tras el drop se traga (si no, soltar encima de
  una casilla la alternaría). No es estado React: los destinos son todas las tareas del documento,
  así que el controlador es de módulo (un drag a la vez) y recoge al empezar las tareas
  (`doc.descendants` + `view.nodeDOM`) salvo el subárbol arrastrado.
  - **Destinos (cualquier nivel):** la tarea más cercana en vertical a su **propia fila** (del `<li>`
    hasta su primera sublista; desempate por distancia horizontal, p. ej. tablas). Mitad superior →
    **antes** de ella; mitad inferior → si tiene subtareas, **primera subtarea**; si no, **después**
    de ella, y si es la última de su sublista y el puntero está a la izquierda de su `<li>` (sobre la
    casilla del padre), sube de nivel: después del padre. A más de 48 px de toda fila no hay destino.
    Funciona entre task lists distintas de la nota (el ítem que deja vacía su lista se la lleva).
  - Si el documento cambia durante el drag (sync externo), el drop se cancela (posiciones viejas).
  - El wrapper de `Editor.tsx` no interfiere: el drag no usa HTML5 DnD (sus `onDrop`/`onPaste` de
    imágenes no se disparan) y el asa nunca recibe el foco; `Esc` se captura en `window` (fase de
    captura) solo mientras hay drag.
- **Alt+↑ / Alt+↓ (`ListItemMove.ts`, extensión de comportamiento registrada en `Editor.tsx`):** el
  ítem **más interno** alrededor del caret — tarea, viñeta o numerado — se intercambia con su hermano
  anterior/siguiente, con su subárbol; en los extremos, fuera de listas, con la selección saliéndose
  del ítem o en solo lectura no hace nada (la tecla sigue su curso). No chocaba con ningún atajo
  (ni de la app ni de TipTap). En macOS pisa ⌥↑/⌥↓ (ir al inicio/fin del párrafo) solo dentro de
  listas. Listado en Ajustes → Atajos. Ojo en tests: `editor.commands.keyboardShortcut` de TipTap
  reaplica solo los *steps* y pierde la selección que fija el keymap; los tests llaman a
  `handleKeyDown` como hace la vista.
- **"Move checked items to the bottom"** (Ajustes → Editor, switch, **desactivado por defecto**;
  `editorSettingsStore.moveCheckedToBottom`, **sincronizado** en `ui-settings.json` como
  `editor.moveCheckedToBottom`, igual que `showToc`; ausente = off). Solo actúa al **marcar/desmarcar
  con la casilla** (`toggleTask` en la misma transacción que el `checked` → un Ctrl+Z); nunca reordena
  al abrir. Marcar → final de sus hermanas (mismo nivel: una subtarea baja dentro de su sublista, un
  padre baja con sus hijos). Desmarcar → justo encima de la **primera hermana marcada** (final del
  bloque de pendientes); sin marcadas, se queda (`sortedIndexOnToggle`). El ajuste se lee al hacer
  click (`getState()`), no se suscribe cada tarea.
  - **También desde la vista de agentes** (2026-12-03): *Mark as done* y *Reopen* de la tarjeta/ficha
    (`markAgentViewTaskDone` / `reopenAgentViewTask` → `writeTask(…, sort)` en `agentsViewActions.ts`)
    aplican la misma regla sobre el markdown, en la misma escritura que la casilla, con el ajuste leído
    en ese momento y solo si la casilla cambia (una `done` ya marcada no se mueve, como en el editor).
    Sin editor no hay `toggleTask`: el equivalente en texto es `agentSortCheckedTask`
    (`lib/agentsViewEdit.ts`, con tests), que reusa `agentTaskBlock` + `agentMoveTaskWithin`. Hermanas =
    tareas a la misma sangría encadenadas bloque tras bloque; una línea en blanco o de otro tipo corta la
    lista (en el editor una sola línea en blanco entre tareas de nivel superior puede seguir siendo la
    misma lista: ahí la vista se queda corta, nunca mueve de más). Las tarjetas de kanban no se tocan.
    *Back to the queue* / *Queue* no mueven (en el editor tampoco).
  - **Animación FLIP solo visual (`taskToggle.ts`):** antes del dispatch se miden los `top` de los
    `<li>` hermanos; tras él se releen **por índice** desde `view.nodeDOM` (ProseMirror puede recrear
    el NodeView movido o reutilizar el de un hermano para él: casar por elemento fallaría) con el mapa
    `movedOrder` (índice nuevo → viejo), se pone a cada uno un `translateY` a su sitio viejo, se
    mantiene **400 ms** (se ve el check) y desliza 280 ms a su sitio. El NodeView nuevo existe ya tras
    el dispatch porque `ReactRenderer` lo monta con `flushSync`. Un segundo click a mitad mide las
    posiciones visibles (con transform) y reinicia. `prefers-reduced-motion` → sin animación.
  - **Marcar un padre marca su subárbol** (independiente del ajuste): `toggleTask` con `checked`
    pone `checked: true` en todo `taskItem` descendiente sin marcar (`checkSubtasks`, misma
    transacción, antes del movimiento: `setNodeMarkup` no cambia tamaños y el nodo movido se rehace
    con el contenido de `tr.doc`). Regla de la casilla también para ellos: subtarea de agente en
    `review` → `done`; sus ids vuelven en `TaskToggle.reviewed` / el retorno de `setTaskChecked` y el
    NodeView llama a `reconcileAgentReport` por cada uno. Desmarcar no toca las subtareas.
  - **Slash `/` "Move checked to bottom"** dentro de cualquier task list (también en notas
    vinculadas): reordena a mano esa lista (solo sus ítems directos) con las marcadas al final,
    estable (`sortCheckedToBottom`).
- **Pendiente/no hecho:** mover con teclado entre niveles (Alt+↑ no sale de la sublista), soltar una
  tarea como **primera** subtarea de una que aún no tiene ninguna, ni animar el drag/Alt+↑. La clave
  `moveCheckedToBottom` ya está en el espejo móvil de `uiSettings` (`9345c7d`, 2026-11-16) pero aún sin
  publicar: hasta entonces el móvil instalado la borra al escribir su apariencia (ver `architecture.md`).

## Editor: menú de tarea (importancia + deadline en un solo botón)

Cada tarea (`DeadlineTaskItemView`, salvo `plain`) tiene **un único botón** (`.task-meta-trigger`) dentro
de `.task-actions` (el bloque que el modo Readable saca al margen): sin valores, un icono `CalendarClock`
visible solo en la **franja de su fila** (abajo); con valores, el punto `task-importance-dot` y la **fecha**
(`TaskDueBadge`) siempre visibles. Abre/cierra `TaskMenuPopover` (`TaskPickers.tsx`). Cerrar pulsando el trigger
también pasa por el `close()` del menú: `useDismiss(..., closeOnTrigger)` trata el `mousedown` en el
trigger como un cierre más, y el NodeView anota en ese `mousedown` si el menú estaba abierto
(`openOnPress`) para que el `click` siguiente no lo reabra. El NodeView guarda el elemento
trigger en estado (no un ref leído en render). El formato markdown no cambia (`📅`/`⏰`/`🔺` del nodo).

- **Franja de la fila (`components/Editor/TaskRowHover.ts`, elección pura en `lib/taskRowHover.ts`,
  testeada):** los botones vacíos de una tarea (fecha y robot) no dependen de `:hover` (con
  `.group:hover` fallaban en el hueco a la derecha del texto, en el margen de Readable —donde
  `.task-actions` está fuera de la columna— y se encendían los del padre al pasar por una subtarea, que
  vive dentro de su cuerpo). Una extensión TipTap (registrada en `Editor.tsx`, salvo `plain`) pone **un
  solo** `mousemove`/`mouseleave` por editor en `view.dom` (todo el ancho: márgenes de Readable y columna
  del asa incluidos) y, en un `requestAnimationFrame`, busca la tarea cuyas **líneas propias** (del top
  de su `<li>` a su primera sublista) contienen la Y del puntero: la más interior, una sola. Recorre
  `li[data-type="taskItem"]` en orden de documento (= de arriba abajo: corta en cuanto un `top` pasa de
  la Y, salvo si hay alguna tarea dentro de una tabla, cuyas celdas van lado a lado) y mide la sublista
  solo de las que la contienen. El fantasma del arrastre (`taskDrag.ts`) clona el `<li>`: se le quitan
  `data-row-hover`/`data-task-open` y el CSS además excluye `.task-ghost`. Marca su `<li>` con el **atributo**
  `data-row-hover` (no clase: React reescribe el `className` del `<li>` en sus renders; ProseMirror
  ignora la mutación porque el `<li>` está fuera del content DOM del NodeView). En los pocos px de
  margen bajo una sublista (`'between'`) conserva la fila que tenía, para que no parpadee — salvo tras
  un cambio del documento: ProseMirror reutiliza el `<li>` de una tarea para otra (soltar un arrastre,
  borrar), así que el marcado podía quedar en otra fila; entonces se apaga. Se recalcula
  también en scroll (con captura) y en cada `update` de la vista mientras el puntero está dentro;
  `mouseleave` la quita. El NodeView añade `data-task-open` al `<li>` con su menú o informe abierto.
  El CSS muestra los botones con `li[data-row-hover|data-task-open] > .task-item-body > .task-actions >
  .task-meta-trigger` (con `>` para no encender los de las subtareas), además de `.has-value`,
  `.is-open` y `:focus-visible`.
- **Altura propia y línea de la fila:** `observeTaskOwnHeight` (mismo fichero) usa **un** `ResizeObserver`
  de módulo sobre el `.task-content` de cada tarea (su tamaño cambia si cambia cualquiera de sus partes)
  y escribe la altura de sus líneas propias (hasta la primera `ul`/`ol` dentro del content DOM de
  TipTap) como `--task-own-h` **en su `.task-actions`** (no en el `<li>`: la variable se hereda y la
  subtarea vive dentro del `<li>` del padre); lee todo y luego escribe, y solo si cambia. Hasta la
  primera medida el CSS cae a `1lh`. `.task-actions` mide exactamente `--task-own-h` con
  `align-items: center`: botones y chips van **centrados en las líneas propias** (en una tarea de una
  línea, como antes; en una de tres, en la del medio), sin hover también, y nunca hacen crecer la fila.
  En Readable su `top` es `0.15rem` (el padding del `<li>`), para empezar donde el texto. Su `::before`
  es la **línea vertical** de 1 px a la izquierda de los botones (`--text-muted / .35`, puntas que se
  desvanecen con un degradado, fundido de 0,15 s, sin transición con reduced motion), visible con
  `data-row-hover` o `data-task-open`; en Readable queda en el margen junto al borde de la columna.
- **Bloque de acciones en el flujo (ventanas estrechas, ancho completo):** mientras `.task-actions` va
  dentro de la fila (todo salvo Readable ancho, donde sale al margen) ocupa su ancho en todo el cuerpo de
  la tarea, también en sus sublistas, que acababan un bloque de acciones más a la izquierda: los chips de
  las subtareas quedaban desalineados con el del padre. `observeTaskActionsWidth`
  (`Editor/taskActionsWidth.ts`, un `ResizeObserver` de módulo como el de la altura) escribe su ancho como
  `--task-actions-w` en el `.task-item-body`, y las listas de tareas dentro de `.task-content` llevan
  `margin-right: calc(-1 * (var(--task-actions-w) + 0.4rem))`: pasan por debajo de la columna de acciones
  (vacía bajo las líneas propias) y todos los niveles acaban en el mismo borde. En Readable ancho el
  margen vuelve a 0. Además, el **tachado** de una tarea marcada va en sus párrafos (`.task-content p`), no
  en todo el cuerpo: un ítem flex hereda la decoración de su contenedor, y en el flujo la fecha y el chip
  salían tachados (el color apagado sí sigue en todo el cuerpo).
- **Botones vacíos y tarjeta de ayuda:** sin valor, el botón es un área de 25×25 con el icono a 17 px y
  `margin-block: -4.5px` (ocupa 16 px de alto: la fila no crece); sin borde ni fondo en reposo, fondo
  `--text / .07` y opacidad 1 del icono al apuntar. En vez del `title` nativo, una **tarjeta**
  (`TaskHint.tsx`, `.task-hint` en `index.css`; cuándo sale lo decide `useTaskHint.ts`): 150 ms tras
  apuntar o al instante con foco de teclado (`:focus-visible`); se va al salir, al pulsar (también
  `Enter`/espacio), con `Esc` (escucha en captura sin cortar la tecla), con scroll, al perder la ventana
  el foco y mientras el menú/informe está abierto. Portal al `<body>` de su ventana, `position: fixed`,
  colocada con `taskMenuPosition` (debajo, borde derecho alineado, encima si no cabe, siempre dentro), medida
  en `useLayoutEffect` antes de pintar; `pointer-events: none`; fondo `--bg-3`, borde `--border`, radio
  8 px, máx. 236 px; título 12,5 px seminegrita y frase 12 px `--text-muted`; entra con fundido y 3 px de
  desplazamiento (sin animación con reduced motion). El botón conserva el título como `aria-label` y,
  con la tarjeta abierta, `aria-describedby` a su frase. Los chips con valor siguen con su `title`.

- **En vivo, salvo los campos nativos:** importancia, atajos de fecha y los "Clear" llaman a
  `updateAttributes` al momento (los chips se actualizan detrás). Los inputs `type=date`/`type=time`
  llevan un **borrador** que solo se escribe en `blur`, `Enter` y **al cerrar** (Done, Esc, clic fuera
  y también **volver a pulsar el trigger**: `close()` confirma explícitamente, no se confía en el blur
  al desmontar). Excepción: un `change` con el input **sin foco** viene del selector nativo (abierto con
  `showPicker()` desde el icono, `tabIndex=-1`) y es un valor final → se escribe al momento (mismas
  validaciones), así los chips se actualizan al elegir en el calendario. Motivo del borrador: Chromium emite
  `input` por segmento tecleado — años parciales (`0002-…`, `0202-…`) y horas intermedias (cambiar
  la alarma de 18:00 a 14:30 pasa por 14:00, 14:03…) —; cada escritura guarda la nota y
  `applyNoteUpdate` → `scheduleAlarms` → `checkAlarms()` (main) dispararía al instante una alarma
  "vencida" falsa con una hora intermedia ya pasada, además de writes/undo/sync de más. Solo se
  escribe lo válido (`isCommittableDue`: año ≥ 1900; hora no vacía y con fecha); un borrador inválido
  vuelve al valor de la tarea en el blur. Vaciar un campo no borra nada: quitar es explícito ("Clear"
  del deadline → `due`+`alarm` a null; `×` de la alarma; "Clear all"). La alarma se habilita en cuanto
  hay fecha (la de la tarea o una válida en el borrador). Un ref `written` (lo que tiene la tarea,
  actualizado al confirmar) y `closed` evitan escribir dos veces cuando blur y cierre coinciden. Los
  borradores se re-sincronizan cuando cambian los atributos (patrón "ajustar estado en render", no un
  effect).
- **Atajos de fecha** (`quickDueDate` en `taskBadge.ts`, testeado): today, tomorrow y "next week" =
  el lunes siguiente (desde un lunes, +7; desde un domingo, el lunes de la semana siguiente, +8, para no
  coincidir con "tomorrow"). Fechas **locales** (`localISO`).
  El día de referencia se fija al abrir el menú.
- **Posición:** se decide **una vez al abrir** con `taskMenuPosition` (puro, testeado) y el tamaño
  **medido** en `useLayoutEffect` (antes del pintado): bordes derechos alineados con el botón (que suele
  estar en el margen derecho), debajo o encima si no cabe y hay más sitio arriba, siempre dentro de la
  ventana con 8 px de margen. Devuelve también el lado (`side`), que se guarda en un ref. Después, en
  cada render y en scroll (con captura), `followTaskMenu` (puro, testeado) **no re-alinea en
  horizontal** (mantiene el `left`): al elegir un valor el botón pasa de icono a chips y cambia de
  ancho, y en Legible `.task-actions` está anclado por la izquierda, así que su borde derecho se mueve
  y el menú saltaba. En vertical solo sigue al botón: debajo, el top va a `trigger.bottom + 6`;
  encima, el **borde inferior** queda fijo sobre `trigger.top` (si el menú crece, p. ej. aparece
  "Clear all", crece hacia arriba). Solo se clampa si se saldría de la ventana. En resize de la ventana
  se recalcula entero con `taskMenuPosition`. Nunca mayor que la ventana: `max-width`/`max-height:
  calc(100v* - 16px)` con scroll vertical (un sticky puede medir 200×200) y `container-type: inline-size` — por debajo de ~230 px de contenido la fila de
  importancia queda en solo puntos (la etiqueta sigue en `title`/`aria-label`) y fecha/alarma se apilan.
- **Teclado y foco:** al abrir, foco en la opción de importancia seleccionada (radiogroup con
  *roving tabindex*; `←/→/↑/↓` mueven y eligen). `Tab` queda atrapado en el menú. `Esc` (listener en
  captura de `window`, `useDismiss`, con callback estable vía ref para no re-suscribirse en cada
  render), `Enter` en un campo o *Done* cierran y devuelven el foco al editor (`editor.view.focus()`);
  el clic fuera cierra sin mover el foco. El foco no cae nunca en `<body>` con el menú abierto: la raíz
  es enfocable (`tabIndex=-1`, un clic en su fondo lo deja dentro) y los botones que desaparecen al
  usarse ("Clear", `×`, "Clear all") pasan el foco a *Done*. El menú **es dueño de sus
  teclas**: `stopPropagation` de todo keydown (si no, p. ej. `Delete` con un botón enfocado llegaría al
  listener de `window` de `NoteEditor` que ofrece borrar la nota) + `OWN_KEYS_PROPS` (los
  aceleradores en captura se apartan). `.task-menu` está en `EDITOR_WIDGET_SELECTOR`
  (`lib/editorFocus.ts`): sus eventos, que burbujean por el árbol React hasta `Editor.tsx`, no deben
  disparar los handlers del wrapper del editor (pegar o soltar imágenes).
- **Estilo** (`.task-menu*` en `index.css`; describe este menú, no es la plantilla de los menús nuevos): superficie como `.cv-menu` (`--bg-2`, anillo `--border`,
  sombra más suave en tema claro), etiquetas de sección en versalitas `--text-muted`, fila segmentada
  como `.cv-seg` donde la opción elegida se tiñe con su color (`--c`: accent-2/accent-3/red). Los
  inputs heredan el `color-scheme` del tema (no se fuerza `dark`) y ocultan el indicador nativo: el
  icono del campo llama a `showPicker()`.
- Las **tarjetas kanban** siguen con sus dos triggers y pickers separados (`DeadlinePopover`,
  `ImportancePopover`); `useDismiss` es común (informa del motivo: `'outside' | 'escape' | 'trigger'`;
  sin `closeOnTrigger`, como en esos pickers, el `mousedown` en el trigger se deja al propio trigger).
- Tests: `tests/components/taskBadge.test.ts` (atajos, `isCommittableDue`, posición) y
  `tests/components/taskMenuPopover.test.ts` (happy-dom: importancia, atajo, borradores de fecha/hora
  que solo se escriben en blur/Enter/cierre, quitar y foco, cierre por Esc/clic fuera/trigger).

## Editor: progreso de las checklists (riel en el margen izquierdo)

Variante «D · Riel» del prototipo (lado izquierdo, color `--accent-2` de las casillas). Lógica pura en
**`src/lib/taskProgress.ts`** (tests en `tests/lib/taskProgress.test.ts`, incluidos 3 sobre un `Editor`
real); el plugin en **`src/components/Editor/TaskProgress.ts`**; estilos en `src/index.css` §
«Checklist progress rail».

- **Qué cuenta:** `taskProgressBlocks(doc)` → cada `taskList` **hijo directo del doc** con ≥ 2 tareas
  (`TASK_PROGRESS_MIN_TASKS`); total y hechas incluyen las subtareas anidadas. Un párrafo o heading entre
  dos listas las separa (son nodos distintos); las listas dentro de citas, tablas, kanban u otras listas
  no son bloques.
- **Por qué widget decoration (y no overlay React ni CSS puro):** los contadores CSS no pueden dividir
  (no hay altura de relleno proporcional) y un overlay tipo `TableControls` tendría que medir la
  posición vertical de cada lista en cada cambio y seguir el scroll. El widget va en `listPos + 1`
  (**primer hijo del `ul`**, `side: -1`, `ignoreSelection`, `stopEvent`, `contenteditable=false`,
  `aria-hidden`), así el `ul` (`position: relative`) lo ancla: la vertical sale **solo con CSS**
  (`top`/`bottom` respecto al ul) y el scroll es nativo. Nada lo serializa (el markdown sale del modelo)
  y la lógica de tareas (`taskDrag`, `taskToggle`, `listItemMove`) localiza los ítems por posición, no
  por los hijos del `ul`.
- **Animación sin recrear DOM:** `spec.key = task-progress-<índice del bloque>` estable → ProseMirror
  reutiliza el nodo del widget; el estado del plugin solo se recalcula con `docChanged` y la plugin view
  repinta en sitio `--h`, la etiqueta («3/8» o «✓»), `is-done` y el tooltip. El rebote (`is-pop`) solo
  si la fracción guardada en `dataset.p` era < 1 y pasa a 1 (no al montar una lista ya completa).
  Transiciones de 0,55 s; `prefers-reduced-motion` las quita.
- **«Cabe» = una medición por editor:** gutter = borde izquierdo del primer `ul` de bloque − content-box
  del `.ProseMirror` (todas las listas de primer nivel comparten columna). `fitsTaskProgressRail` exige
  24 (sitio para el asa ⋮⋮) + 44 (riel + etiqueta) + 10 = **78 px**. Se mide en un
  `requestAnimationFrame`, disparado por un `ResizeObserver` sobre `view.dom` (ventana, sidebar flotante,
  padding del índice) y sobre cada `ul` de bloque (Legible/Completo, tamaño de fuente). El resultado va
  como clase `is-fit` en cada widget (no en `view.dom`, cuyo `class` reescribe ProseMirror). Sin
  `is-fit` se desvanece (opacity/visibility); nunca empuja texto ni crea scroll horizontal.
- **Dónde sale:** la extensión solo se instala en el `<Editor>` principal de `NoteEditor` (prop
  `taskProgress`); sticky, `.note-preview` y el chat de IA no la llevan. Además el CSS solo la muestra
  bajo `.editor-readable.task-progress-on` (clase que `NoteEditor` pone si `readableWidth &&
  showTaskProgress`), así el ajuste y el ancho no necesitan reconfigurar el plugin.
- **Ajuste `showTaskProgress`** (por defecto `true`: es aditivo, vive en el margen y solo en Legible) en
  `editorSettingsStore`, sincronizado en `ui-settings.json` como `showToc`/`moveCheckedToBottom`
  (saneador en `electron/uiSettings.ts`). En Ajustes → Editor el interruptor queda deshabilitado con
  ancho Completo (pista «Solo disponible con el ancho Legible») sin tocar el valor guardado, y lo
  sigue pintando (atenuado): dibujado apagado parecía que el ancho lo había desactivado.
- **Tooltip:** textos de `editor.task.progress*` vía `useLanguageStore.getState().dict` + `tf` (el
  plugin vive fuera de React); suscrito al idioma para refrescarse al cambiarlo. Sale encima de la
  etiqueta, anclado a la **derecha** del bloque (crece hacia la izquierda, en el margen: nunca tapa el
  texto) con `max-width: var(--task-progress-room)`: el sitio desde el borde izquierdo de `view.dom`
  (su padding se ve) hasta el borde izquierdo de la lista, menos 24 (la separación del riel) y menos
  10 (el margen) (`taskProgressTipRoom`, testeado), medido con el gutter y
  puesto en cada widget; si no cabe en una línea, parte.
