# Editor: tareas y checklists

- [Editor: mover tareas (arrastrar, Alt+↑/↓) y "marcadas al final"](#editor-mover-tareas-arrastrar-alt-y-marcadas-al-final)
- [Editor: menú de tarea (importancia + deadline en un solo botón)](#editor-menú-de-tarea-importancia--deadline-en-un-solo-botón)
- [Editor: progreso de las checklists (riel en el margen izquierdo)](#editor-progreso-de-las-checklists-riel-en-el-margen-izquierdo)

## Editor: mover tareas (arrastrar, Alt+↑/↓) y "marcadas al final"

Solo en modo markdown (el modo texto no se toca). La lógica de documento está en `src/lib/listItemMove.ts`
(ProseMirror puro, tests con el esquema real y round-trip markdown en `tests/lib/listItemMove.test.ts`).
Mover ítems no afecta a las alarmas (se leen por regex por línea) y las anotaciones 📅⏰🔺 viajan con el
nodo porque van en sus atributos.

### Primitiva de movimiento

`moveListItem` borra el ítem con su subárbol y lo inserta en un hueco de una lista en **una transacción**
(un Ctrl+Z). Reglas de `checkItemMove`:

- Solo a una lista de su tipo (`taskItem` → `taskList`, nunca a viñetas o numeradas; ver
  `.agents/context/editor/markdown.md` § "tareas, viñetas y numeradas nunca son hermanas") y nunca dentro de
  su propio subárbol; el hueco justo antes o después de sí mismo es `noop`.
- Si el ítem era el único de su lista, la lista se borra con él (un `taskList` vacío no es válido); si esa
  lista era lo único de una cita o una celda, el movimiento se rechaza.
- Una selección dentro del ítem viaja con él.

### Arrastrar (`components/Editor/taskDrag.ts`)

- El asa `⋮⋮` está **fuera del flujo** (a la izquierda del `<li>`): no empuja el texto en ningún ancho ni en
  el sticky. No existe en solo lectura ni en las vistas estáticas (`htmlFromMarkdown`).
- Es un `<button>` para que el `stopEvent` del NodeView deje el press fuera de ProseMirror; su `svg` lleva
  `pointer-events: none` porque, con el icono como target, ProseMirror procesaría el mousedown antes que
  React. `onMouseDown` hace `preventDefault`: el foco y la selección del editor no se mueven.
- Misma mecánica que el kanban (helpers comunes en `components/Editor/pointerDrag.ts`: umbral,
  auto-scroll, tragar el click siguiente). El click tras soltar se traga: si no, soltar encima de una casilla
  la alternaría. En el fantasma, el `checked` de las casillas se copia a mano (es propiedad, no atributo).
- No es estado React: los destinos son todas las tareas del documento, así que el controlador es de módulo
  (un arrastre a la vez) y recoge las tareas al empezar, salvo el subárbol arrastrado.
- **Destinos:** la tarea más cercana en vertical a su propia fila (del `<li>` a su primera sublista).
  Mitad superior → antes de ella; mitad inferior → primera subtarea si tiene, si no después de ella; si es
  la última de su sublista y el puntero está sobre la casilla del padre, sube de nivel (después del
  padre). Lejos de toda fila no hay destino. Funciona entre listas distintas de la nota.
- Si el documento cambia durante el arrastre (sync externo), el drop se cancela: las posiciones son viejas.
- No usa HTML5 DnD, así que los `onDrop`/`onPaste` de imágenes del wrapper de `Editor.tsx` no se disparan;
  `Esc` se captura en `window` solo mientras hay arrastre.

### Alt+↑ / Alt+↓ (`ListItemMove.ts`)

Intercambia el ítem **más interno** alrededor del caret (tarea, viñeta o numerado) con su hermano, con su
subárbol. En los extremos, fuera de listas, con la selección saliéndose del ítem o en solo lectura no hace
nada y la tecla sigue su curso. En macOS pisa ⌥↑/⌥↓ (inicio/fin de párrafo) solo dentro de listas.

Trampa en tests: `editor.commands.keyboardShortcut` de TipTap reaplica solo los *steps* y pierde la
selección que fija el keymap; los tests llaman a `handleKeyDown` como hace la vista.

### Marcadas al final (`moveCheckedToBottom`)

- Ajuste de Ajustes → Editor, desactivado por defecto, sincronizado en `ui-settings.json` como
  `editor.moveCheckedToBottom` (ausente = off). Se lee al hacer click (`getState()`), no se suscribe cada tarea.
- Solo actúa al **marcar o desmarcar con la casilla**, en la misma transacción que el `checked` (un
  Ctrl+Z); nunca reordena al abrir. Marcar → final de sus hermanas (mismo nivel; un padre baja con sus
  hijos). Desmarcar → justo encima de la primera hermana marcada; sin marcadas, se queda
  (`sortedIndexOnToggle`).
- **Desde la vista de agentes**, *Mark as done* y *Reopen* aplican la misma regla sobre el markdown
  (`agentSortCheckedTask` en `lib/agentsViewEdit.ts`), en la misma escritura y solo si la casilla cambia.
  En texto, hermanas = tareas a la misma sangría encadenadas; una línea en blanco corta la lista, así que
  la vista puede quedarse corta respecto al editor pero nunca mueve de más. Las tarjetas kanban y
  *Back to the queue* / *Queue* no mueven.
- **Animación FLIP (`taskToggle.ts`), solo visual:** tras el dispatch los `<li>` se releen **por índice**
  desde `view.nodeDOM` (con el mapa índice nuevo → viejo), porque ProseMirror puede recrear el NodeView
  movido o reutilizar el de un hermano: casar por elemento fallaría. El NodeView nuevo ya existe tras el
  dispatch porque `ReactRenderer` monta con `flushSync`. Sin animación con `prefers-reduced-motion`.
- **Marcar un padre marca su subárbol** (independiente del ajuste), en la misma transacción y antes del
  movimiento. Una subtarea de agente en `review` pasa a `done` y el NodeView llama a `reconcileAgentReport`
  por cada una. Desmarcar no toca las subtareas.
- El slash `/` "Move checked to bottom" reordena a mano una lista (solo sus ítems directos), estable.

### Límites conocidos

Alt+↑/↓ no cambia de nivel, no se puede soltar una tarea como primera subtarea de una que aún no tiene
ninguna, y el arrastre y Alt+↑/↓ no se animan.

## Editor: menú de tarea (importancia + deadline en un solo botón)

Cada tarea (`DeadlineTaskItemView`, salvo esquema `plain`) tiene **un único botón** en `.task-actions`: sin
valores, un icono visible solo en la franja de su fila; con valores, el punto de importancia y la fecha,
siempre visibles. Abre `TaskMenuPopover` (`TaskPickers.tsx`). El formato markdown no cambia (`📅`/`⏰`/`🔺`).

Volver a pulsar el trigger también cierra por el `close()` del menú (`useDismiss(..., closeOnTrigger)`), y
el NodeView anota en ese `mousedown` si el menú estaba abierto para que el `click` siguiente no lo reabra.

### Franja de la fila (`components/Editor/TaskRowHover.ts`, `lib/taskRowHover.ts`)

- No se usa `:hover`: fallaba en el hueco a la derecha del texto y en el margen de Readable (donde
  `.task-actions` está fuera de la columna), y encendía los botones del padre al pasar por una subtarea, que
  vive dentro de su cuerpo.
- Un solo `mousemove`/`mouseleave` por editor en `view.dom` elige, en un rAF, la tarea más interior cuyas
  **líneas propias** (del `<li>` a su primera sublista) contienen la Y del puntero. Se recalcula también en
  scroll y en cada `update` de la vista.
- Se marca con el **atributo** `data-row-hover`, no con una clase: React reescribe el `className` del `<li>`
  en sus renders, y ProseMirror ignora la mutación porque el `<li>` está fuera del content DOM del NodeView.
- En los pocos px bajo una sublista conserva la fila anterior (sin parpadeo), salvo tras un cambio del
  documento: ProseMirror reutiliza el `<li>` de una tarea para otra, así que la marca podía quedar en otra fila.
- El NodeView pone `data-task-open` con su menú o informe abierto. El fantasma del arrastre clona el `<li>`:
  se le quitan ambos atributos. El CSS usa `>` para no encender los botones de las subtareas.

### Altura propia y columna de acciones

- `observeTaskOwnHeight` (un `ResizeObserver` de módulo) escribe la altura de las líneas propias como
  `--task-own-h` **en `.task-actions`**, no en el `<li>`: la variable se heredaría a las subtareas, que viven
  dentro del `<li>` del padre. Botones y chips van centrados en las líneas propias y nunca hacen crecer la fila.
- Con `.task-actions` dentro de la fila (todo salvo Readable ancho), `observeTaskActionsWidth`
  (`Editor/taskActionsWidth.ts`) publica su ancho y las sublistas pasan por debajo de la columna de
  acciones: así los chips de todos los niveles acaban en el mismo borde.
- El tachado de una tarea marcada va en sus párrafos, no en todo el cuerpo: un ítem flex hereda la
  decoración de su contenedor y la fecha y el chip salían tachados.

### Botones vacíos y tarjeta de ayuda

Sin valor, el botón no hace crecer la fila. En vez del `title` nativo hay una tarjeta (`TaskHint.tsx`, cuándo
sale lo decide `useTaskHint.ts`): tras un breve retardo al apuntar o al instante con foco de teclado; se va
al salir, al pulsar, con `Esc` (sin cortar la tecla), con scroll, al perder la ventana el foco y mientras el
menú está abierto. Es un portal con `pointer-events: none`. El botón conserva el título como `aria-label`
y, con la tarjeta abierta, `aria-describedby`. Los chips con valor siguen con su `title`.

### Fecha y hora: en vivo salvo los campos nativos

- Importancia, atajos de fecha y los «Clear» escriben al momento. Los inputs `date`/`time` llevan un
  **borrador** que solo se escribe en `blur`, `Enter` y al cerrar (Done, Esc, clic fuera y volver a pulsar
  el trigger: `close()` confirma explícitamente, no se confía en el blur al desmontar).
- Motivo: Chromium emite `input` por segmento tecleado (años parciales, horas intermedias al pasar de
  18:00 a 14:30). Cada escritura guarda la nota y reprograma las alarmas, y `checkAlarms()` en main
  dispararía al instante una alarma «vencida» falsa con una hora intermedia ya pasada.
- Excepción: un `change` con el input sin foco viene del selector nativo (`showPicker()` desde el icono) y
  es un valor final: se escribe al momento.
- Solo se escribe lo válido (`isCommittableDue`: año ≥ 1900; hora con fecha); un borrador inválido vuelve
  al valor de la tarea. Vaciar un campo no borra: quitar es explícito («Clear», `×`, «Clear all»). Un ref
  `written` y `closed` evitan escribir dos veces cuando blur y cierre coinciden.

### Atajos de fecha (`quickDueDate` en `taskBadge.ts`)

today, tomorrow y «next week» = el lunes siguiente (desde un lunes, +7; desde un domingo, +8, para no
coincidir con tomorrow). Fechas locales; el día de referencia se fija al abrir el menú.

### Posición

Se decide una vez al abrir (`taskMenuPosition`, con el tamaño medido antes de pintar): borde derecho
alineado con el botón, debajo o encima si no cabe, siempre dentro de la ventana. Después,
`followTaskMenu` **no realinea en horizontal**: al elegir un valor el botón cambia de ancho y, en Readable,
`.task-actions` está anclado por la izquierda, así que el menú saltaba. En vertical sigue al botón; encima,
el borde inferior queda fijo (el menú crece hacia arriba). En resize se recalcula entero. Nunca mayor que
la ventana (un sticky puede medir 200×200): con poco ancho la importancia queda en solo puntos.

### Teclado y foco

- Al abrir, foco en la importancia seleccionada (radiogroup con roving tabindex). `Tab` queda atrapado.
  `Esc`, `Enter` en un campo o *Done* cierran y devuelven el foco al editor; el clic fuera cierra sin
  mover el foco.
- El foco nunca cae en `<body>` con el menú abierto: la raíz es enfocable y los botones que desaparecen al
  usarse pasan el foco a *Done*.
- El menú es dueño de sus teclas: `stopPropagation` de todo keydown (si no, `Delete` con un botón enfocado
  llegaría al listener de `window` de `NoteEditor` que ofrece borrar la nota) y `OWN_KEYS_PROPS`.
- `.task-menu` está en `EDITOR_WIDGET_SELECTOR` (`lib/editorFocus.ts`): sus eventos burbujean por React
  hasta `Editor.tsx` y no deben disparar los handlers de pegar o soltar imágenes.
- Los inputs heredan el `color-scheme` del tema (no se fuerza `dark`).

### Tarjetas kanban

Siguen con dos triggers y pickers separados (`DeadlinePopover`, `ImportancePopover`). `useDismiss` es común
e informa del motivo (`'outside' | 'escape' | 'trigger'`); sin `closeOnTrigger`, el `mousedown` en el
trigger se deja al propio trigger.

Tests: `tests/components/taskBadge.test.ts` y `tests/components/taskMenuPopover.test.ts`.

## Editor: progreso de las checklists (riel en el margen izquierdo)

Lógica pura en `src/lib/taskProgress.ts` (tests en `tests/lib/taskProgress.test.ts`), plugin en
`src/components/Editor/TaskProgress.ts`.

- **Qué cuenta:** cada `taskList` hijo directo del documento con ≥ 2 tareas; total y hechas incluyen las
  subtareas. Las listas dentro de citas, tablas, kanban u otras listas no son bloques.
- **Widget decoration en el primer hijo del `ul`.** Motivo: los contadores CSS no pueden dividir y un
  overlay React tendría que medir cada lista en cada cambio y seguir el scroll; anclado al `ul`, la
  vertical sale solo con CSS y el scroll es nativo. Nada lo serializa, y la lógica de tareas (`taskDrag`,
  `taskToggle`, `listItemMove`) localiza los ítems por posición, no por los hijos del `ul`: un hijo DOM de
  más no la rompe.
- **Sin recrear DOM:** `spec.key` estable por índice de bloque, así ProseMirror reutiliza el nodo y la
  plugin view repinta en sitio (transiciones). El rebote solo al pasar a completa, no al montar una lista
  ya completa.
- **«Cabe»:** una medición por editor del hueco a la izquierda de las listas (sitio para el asa ⋮⋮ más el
  riel), con `ResizeObserver`. El resultado va como clase `is-fit` **en cada widget**, no en `view.dom`,
  cuyo `class` reescribe ProseMirror. Sin sitio se desvanece; nunca empuja texto ni crea scroll horizontal.
- **Dónde sale:** solo en el `<Editor>` principal de `NoteEditor` (prop `taskProgress`), no en sticky,
  `.note-preview` ni el chat. El CSS solo lo muestra en ancho Legible con el ajuste activo
  (`.editor-readable.task-progress-on`), así el ajuste y el ancho no reconfiguran el plugin.
- **Ajuste `showTaskProgress`:** activado por defecto, sincronizado en `ui-settings.json` (saneador en
  `electron/uiSettings.ts`). Con ancho Completo el interruptor queda deshabilitado pero sigue pintando su
  valor (atenuado): dibujado apagado parecía que el ancho lo había desactivado.
- **Tooltip:** el plugin vive fuera de React, así que lee los textos con
  `useLanguageStore.getState().dict` + `tf` y se suscribe al idioma. Crece hacia la izquierda, en el
  margen (`taskProgressTipRoom`): nunca tapa el texto.
