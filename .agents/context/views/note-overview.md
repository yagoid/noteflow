# Vista de nota y previsualización de sección

## Vista de nota (note overview)
`notesStore` tiene `noteViewId: string | null` + `setNoteView(id)`. Es una de las **vistas full-area
mutuamente excluyentes** (contenido / nota / cerebro): los setters (`setContentView`, `setNoteView`,
`setBrainView`) y `setActiveNote` se limpian entre sí, así que abrir una cierra las otras y seleccionar una
nota devuelve el editor. `App.tsx` la renderiza (`NoteOverview`) con la prioridad de routing (contenido →
cerebro → nota → editor) y `onClose = closeFullView()`. **Back inteligente:** si `setNoteView` se llama con la
vista de contenido abierta (menú contextual → "Note overview"), guarda su lugar en `contentReturnPlace` (y lo
conserva si se salta a la vista de otra nota); `closeFullView()` vuelve entonces a la vista de contenido en
ese lugar, y si no, al editor. Crear/seleccionar una nota, abrir el cerebro o la vista de contenido lo limpian. **Entradas:** el botón `LayoutGrid` de las acciones del mapa de
secciones de `NoteEditor` (junto a la estrella) y el ítem "Note overview" del menú contextual de nota y de
sección (`NoteContextMenu`: último del bloque de abrir, tras "Open in New Window"; oculto en una ventana de
sección y si la vista de esa nota ya está abierta). El clic en la
fila de la nota en el sidebar **solo** es una entrada con el ajuste Settings → Editor → "Clicking a note
opens" = `Note overview` (`editorSettingsStore.noteClickOpens`, sincronizado en `ui-settings.json` como
`editor.noteClickOpens: 'editor' | 'overview'`, ausente = `'editor'`) y si la nota tiene **más de una
sección**: `openInOverviewIfPreferred` de `Sidebar.tsx` hace `setOpenNoteIds([id])` + `setActiveNote(id)`
+ `setNoteView(id)` — la nota queda activa, así que el "back" va a **su** editor (y `contentReturnPlace`
queda vacío porque `setActiveNote` ya cerró la vista de contenido). Lo usan `rowHandlers.click` (fila del
sidebar y del `GroupPeek`, también con Enter) y `openSelectedSearchResult` (Enter en la búsqueda). El ajuste
se lee con `getState()` en el clic (no suscribe el sidebar). No afecta a `sectionClick` (celdas/pestañas),
Ctrl/Cmd+clic (split), notas de una sección ni bloqueadas (`sections: []`). Por defecto (`'editor'`) el
clic abre el editor en la primera sección. Sin IPC nuevo.

**Es el mapa de secciones con la vista previa dentro** (`NoteOverview/NoteOverview.tsx`, lógica pura en
`src/lib/noteOverviewGrid.ts` con test en `tests/lib/noteOverviewGrid.test.ts`, estilos `.note-grid*` en
`index.css`). Las previsualizaciones de sección (hover y cerebro) usan `SectionHoverCard`, una celda de
esta vista en tarjeta flotante — ver abajo (el antiguo mini-mock con `zoom`, `SectionPreviewCard`, se eliminó).
Decisiones a respetar si se toca:
- **Un bloque reticulado**, como el mapa: juntas de 4 px sobre `--bg-editor`, radio 8 px fuera
  (`overflow: hidden` en `.note-grid`) y 4 px en las celdas, fondo `--text / 0.06` (hover 0.09, sin bordes
  ni sombras). Las tarjetas van en el **orden de las pestañas**.
- **Filas explícitas, no `flex-wrap`:** `planNoteGrid(ids, openId, columns, wideIds?)` reparte en filas de
  `columns` unidades; cada slot es `flex: <unidades> 1 0px` (filas justificadas, alto fijo 196 px). La
  sección **abierta en el editor** cuenta 2 unidades (solo si hay > 2 columnas). Una sección que no cabe
  cierra la fila antes (sus celdas se estiran). El hueco final de la última fila es la celda **"New
  section"** (añade una sección y la abre en el editor) si mide ≥ 1 unidad; si no (fila llena o a media
  unidad de estarlo, o no hay secciones) va en una **franja de 40 px** propia.
- **Mosaico: tarjetas anchas por contenido.** No todas las tarjetas son el cuadrado base: una sección con
  contenido largo cuenta **1,5 unidades** (`NOTE_GRID_WIDE_SPAN`, solo si hay > 2 columnas), un rectángulo
  intermedio entre el cuadrado y la abierta. La regla es `sectionCardIsWide(md)`: ≥ 12 líneas de preview
  (`WIDE_CARD_MIN_LINES`; las líneas en blanco no cuentan y una línea larga cuenta lo que ocuparía
  partida a ~36 caracteres, `PREVIEW_LINE_CHARS`) — determinista y derivada del contenido, con el umbral
  bien por encima de las ~8 líneas que enseña un cuadrado para que rara vez salte al teclear (no hay histéresis: cruzar el umbral sí la cambia). `NoteOverview`
  pasa los ids anchos a `planNoteGrid(ids, openId, columns, wideIds)` vía una clave memoizada (el plan solo
  cambia cuando una sección cruza el umbral). **Ancha es una preferencia, nunca deja huecos:** si una ancha
  solo cabe como cuadrado entra como cuadrado, y las anchas de una fila vuelven a cuadrado (desde el final,
  las justas) si así cabe la abierta. Por eso una fila con anchas queda como mucho a media unidad de
  llenarse, lo que garantiza que **una ancha siempre es más estrecha que la abierta** aunque la fila se
  estire (hay un test de propiedad). La abierta sigue en 2 unidades aunque sea larga. Solo varía el ancho:
  el alto de fila es fijo (tarjetas más altas exigirían abandonar las filas explícitas, de las que dependen
  las juntas de drop y el foco por flechas).
- **Remontado:** las celdas pueden remontarse al cambiar de fila (reordenar, redimensionar, o una sección
  que cruza el umbral de ancha): aquí da igual porque la sección abierta no cambia mientras la vista está abierta (abrir
  otra cierra la vista), al contrario que en el mapa del editor.
- **Columnas adaptativas:** `gridColumnCount(ancho)` = tantas de ≥ 220 px como quepan (mín. 1), medido con
  un `ResizeObserver` sobre el contenedor en un `useLayoutEffect` (sin parpadeo).
- **"Abierta"** = la sección que el editor tiene en un pane de esta nota (`primaryPaneForNote` →
  `pane.sectionId`, si no `activeSectionByNote`, si no la primera). Si ningún pane muestra la nota (vista
  abierta desde un tag de otra nota) **no hay** celda abierta: no se marca una sección que el editor no
  enseña. La abierta lleva cabecera sólida del color con tinta en contraste (`resolveSectionInk`, ver
  abajo) y etiqueta "OPEN".
- **Cabecera neutra + esquina doblada:** la cabecera de cada celda (`.note-grid-head`) es una franja
  neutra algo más clara (`rgb(var(--text) / 0.05)`; 0.03 si está oculta a la IA) para que el nombre se lea
  como título de la tarjeta; la abierta la tiene sólida (ver arriba). El color de la sección va **solo**
  en la esquina doblada del mapa (`.section-map-corner`), aquí más grande: 14 px en reposo y 20 px en
  hover, con su misma transición; gris apagada si está oculta a la IA y ausente en la abierta. Se probó
  la cabecera tintada al 14 % con el color y se descartó (no convencía). La casilla de selección va a
  26 px del borde derecho, a la izquierda de la esquina (la cabecera reserva 50 px). El contenido arranca
  8 px por debajo de la cabecera (`.note-grid-body` padding-top).
- **Compartido con el mapa** (no duplicar): la junta de destino al arrastrar es `.section-map-drop`
  (`data-side`/`data-inside`), el lado de caída es `reorderDropSide()` de `lib/sectionMap.ts` y el
  reordenado `moveSectionInList` vía `mutateSections` (la misma acción que el mapa). La tinta del sólido es
  `resolveSectionInk()` de `lib/sectionInk.ts` (antes privada del mapa; mezcla al 72 % con `--bg-editor` si
  está oculta a la IA); con `--accent` da también `--ng-accent-ink`, la tinta de las casillas marcadas.
- **Borde del bloque en el drop:** como las filas son explícitas, "junta = borde del bloque" se sabe por
  la posición en la fila (primera/última celda), sin medir rects (el mapa sí mide).
- **Soltar sobre "New section"** lleva la tarjeta **al final** (`moveSectionToEnd` de
  `lib/sectionUtils.ts`; no-op si ya es la última). La barra va en la junta antes de esa celda, o —si es
  una franja propia porque la última fila estaba llena— dentro del borde derecho de la última tarjeta.
- **Vista previa** (`SectionCell`, `memo`; cuerpo + pie en `NoteOverview/SectionCardContent.tsx`, compartido
  con la tarjeta de preview de hover y cerebro): el HTML de `htmlFromMarkdown` (el mismo renderizado que el
  editor) dentro de `.note-grid-body.note-preview > .prose-editor > .ProseMirror`,
  restilado **a tamaño real** (11 px, títulos 12 px seminegrita en color de texto, código 10 px mono), sin
  título de nota, fecha ni toolbar falsa, con `mask-image` que lo desvanece abajo. **Fuente = la del
  editor:** `.note-grid` define `--prose-font-family` con `proseFontStack(fontFamily)` (de
  `stores/editorSettingsStore.ts`, la misma función que usan `Editor.tsx` y el textarea raw de
  `NoteEditor`), porque la vista se pinta fuera del contenedor del editor que la define y si no caería al
  fallback mono de `.prose-editor .ProseMirror`. Tamaños enteros a propósito (los fraccionarios
  emborronan la mono en Chromium, como en `.chat-md`, y la fuente del editor puede ser la mono), por eso
  no los 11,5 px del boceto. Secciones raw → texto crudo (`.note-grid-raw`, con la misma
  `--prose-font-family` que el textarea raw; `rawPreviewText` muestra las imágenes pegadas como
  `![alt]([image])`, como el textarea). Solo se renderiza el principio de una sección larga
  (`sectionPreviewHtml` → `clipHoldingImages`, 4000 chars, corta en límite de bloque y cierra un fence
  abierto; `clipPreviewMarkdown` es el mismo recorte devuelto como markdown) y el HTML/las
  estadísticas se memoizan por contenido; los handlers llegan a las celdas por una fachada estable (ref),
  así que teclear en una sección (otra ventana/pane) solo re-renderiza su tarjeta.
- **Imágenes en la preview** (`noteOverviewGrid.ts`): las imágenes pegadas guardan su data URI en el
  markdown (decenas de miles de chars). Antes el recorte de 4000 chars caía **dentro** del base64 y la
  tarjeta pintaba el markdown crudo. Ahora, para recortar, cada fuente `data:` se sustituye por un
  marcador de `PREVIEW_IMAGE_CHARS` (400) chars (`IMAGE_HOLD` + índice + `IMAGE_PAD`* + `IMAGE_HOLD`, privados U+E010/U+E011 —en el código
  siempre como escape `\uE010`, nunca el carácter invisible—, distintos de los U+E000/U+E001 de
  `inlineToHtml`; los U+E010/U+E011 que ya traiga el texto del usuario se apartan antes igual, como
  marcador sin relleno, para que nunca se lean como una imagen), así una imagen cuesta "unas líneas" de presupuesto (≤ ~10 por
  tarjeta) y el corte nunca la parte (una imagen sin su `)` se descarta). `sectionPreviewHtml` (lo que
  usan `SectionCardContent` y el panel de la vista de contenido) pasa además el **markdown con los
  marcadores** por `htmlFromMarkdown` y repone las fuentes (escapadas como atributo) en el HTML final:
  el hover remonta la tarjeta en cada apertura y no debe correr las regex del parser sobre megas de
  base64. En las tarjetas (`.note-grid-body.note-preview`) la imagen es miniatura: `max-height: 120px`
  + `object-fit: contain` a la izquierda (respeta el `width` redimensionado sin deformarla); el panel
  de la vista de contenido la deja a su tamaño. Imágenes por URL (`https://…`) no se tocan (su fuente
  es corta). En el formato v2 no hay imágenes como ficheros aparte: todas van inline en el `.md`.
- **Pie:** `sectionCardStats(md)` → "Empty" / `hechas/total tasks` con ≥ 3 tareas (`- [ ]`/`- [x]` como
  `markdownHtml`, fuera de fences; las tarjetas de kanban cuentan) / nº de palabras (sin sintaxis, URLs de
  links, anotaciones 📅⏰🔺 ni comentarios HTML); el conteo en una pasada es `markdownTextStats(md)`, que
  reutilizan los totales de Ajustes → General → Activity (`lib/activitySummary.ts`). A la derecha, "Text" (modo texto, `isRawMode`) y "Hidden from AI".
- **Clic, doble clic y nombre:** un `<button class="note-grid-open">` cubre la celda (clic, foco, Intro);
  la cabecera es `pointer-events: none` salvo el `<span>` del nombre. **Doble clic en el nombre = renombrar
  inline** (input con anillo del color de la sección, Enter/blur guarda, Esc cancela, `F2` desde el
  teclado). Para que el clic simple no abra antes, un clic simple **en el nombre** abre con 250 ms de
  retraso y el segundo clic (`detail === 2`) lo cancela y renombra; en el resto de la celda el clic abre al
  instante. Un doble clic más lento que el retraso solo abre la sección (fallo inocuo). Cualquier otra
  interacción en esos 250 ms (casilla, Ctrl/Cmd/Mayús+clic, clic derecho, Ctrl+A, arrastre, F2) cancela el
  temporizador, y al vencer no abre si ya hay selección o renombrado en curso. Con selección activa el
  nombre no recibe clics (todo togglea).
- **Selección múltiple:** estado local `selectedIds: Set<string>` (por id, nunca índice); `App.tsx` keya la
  vista por `noteViewId`, así que cambiar de nota remonta y resetea sin effects. Casilla `role="checkbox"`
  a la izquierda de la esquina doblada (visible en hover y siempre con selección); marcada → anillo de acento de 1,5 px (un
  `::after` por encima de la cabecera sólida). Ctrl/Cmd-click togglea, Shift-click selecciona el rango
  (orden `note.sections`) desde el ancla, y con selección activa basta un clic. La barra flotante (sticky
  abajo) es otro bloque reticulado (`.note-grid-sbar`): contador en acento, **Hide/Show to AI** (solo
  `!note.encryption`), **Text mode / Markdown mode**, **Delete** (deshabilitado con tooltip si están todas; confirma
  con `ConfirmModal`) y limpiar. Los derivados se calculan filtrando `selectedIds` contra `note.sections`.
- **Teclado:** flechas mueven el foco entre celdas (`gridNeighbor`: ←→ en orden de pestañas, ↑↓ a la
  celda de la fila vecina bajo el centro, en fracciones de fila); Intro abre. `Esc` (listener de `window`
  en burbuja): limpia la selección y si no hay, cierra la vista. No hace nada con un input propio, la
  confirmación propia, un menú o **cualquier overlay** abiertos (`hasOpenOverlay()` de `lib/overlays.ts`:
  `ConfirmModal`, `EncryptionModal` — p. ej. la confirmación de borrar nota o el desbloqueo que abre el
  menú `⋯` —, y también **Ajustes o la paleta** abiertos encima de la vista; antes solo se miraba
  `[aria-modal="true"]`, y Esc cerraba la vista de debajo dejando el panel abierto). La vista de
  contenido hace lo mismo, salvo con su propio menú `⋯` (`except` de `hasOpenOverlay`), que cierra su
  Esc. Menú/modal se miran en un listener de **captura** de `window` que guarda el estado al empezar la
  pulsación: corre antes que todos los de burbuja, así que no importa si el listener del modal (que lo
  cierra con ese mismo Escape) va antes o después del nuestro. Ese listener del modal se suscribe una
  vez y lee su `onClose` por ref (`SettingsModal`): re-suscribirlo en cada render del dueño (onClose
  inline) lo quitaba a mitad de la pulsación — React re-renderiza entre dos listeners de `window` y un
  listener quitado durante el dispatch ya no se ejecuta. `Ctrl/Cmd+A` = seleccionar todo (no en
  campos de texto, ni con un menú o modal abiertos).
- **Cabecera** en el mismo plano (sin banda ni borde): título editable inline (click/lápiz → input con
  commit debounced en blur/Enter, Esc revierte; no editable con `locked`), "N sections · edited …",
  Select all, y a la derecha el **botón de cuadrícula activo** (`aria-pressed`, cierra la vista), favorito
  y **`⋯`** = `NoteContextMenu` de **nota** (`sectionId: null`) con `onRenameNote` (prop opcional que añade
  "Rename note" arriba y enfoca el título); **Delete note** vive ahí (con su confirmación y el desbloqueo
  previo si la nota está bloqueada). Notas cifradas bloqueadas: estado "encrypted" sin rejilla.
- El reset global `button { border: none }` obliga a dar `border` con estilo explícito (la casilla usa
  `border: 1.5px solid …`).

## Previsualización de sección (hover + cerebro)
Dos interacciones sin IPC nuevo (el contenido de toda sección ya está en memoria en `notesStore`) con
**la misma tarjeta**: `SectionPreview/SectionHoverCard.tsx` = **una celda de la vista de nota en
apaisado**, siempre al tamaño fijo **360×190** de `SectionPreview/previewSize.ts` (fuente única:
`PREVIEW_CARD_WIDTH`/`PREVIEW_CARD_HEIGHT`, margen de viewport y `previewCardWidth()`, que capa el ancho a
`innerWidth - 2·margen` en ventanas estrechas), así todas las previews son el mismo rectángulo. La
tarjeta es presentación pura y rellena la caja que su anfitrión posiciona y dimensiona.
- **Hover** (`SectionPreview/HoverPreviewProvider.tsx`, montado en `App.tsx`): un **único** popover en
  portal a `document.body` con la tarjeta.
  Reutiliza las clases de la celda (`.note-grid-head`, y cuerpo + pie vía `SectionCardContent`: contenido
  a tamaño de lectura con su fade, raw → `.note-grid-raw`, vacía → `.note-grid-empty`, pie con
  estadísticas y badges "Text"/"Hidden from AI") y la esquina doblada (`.section-map-corner`, 14 px); en
  `.section-hover-*` solo lo distinto: superficie **opaca** (`--bg-editor` + el tinte 0.06 de la celda,
  borde `--text / 0.12`, radio 8 px, sombra más suave en tema claro), el **nombre en el color de la
  sección** (prioridad: hasta el 60 % de la cabecera) y a la derecha el **título de la nota** atenuado
  a 11 px (contexto en Chat/Related; fallback "Untitled"); la cabecera reserva 24 px a la derecha para
  la esquina. Oculta a la IA: `EyeOff`, nombre al 60 %, tinte/cabecera más tenues y esquina gris. Como
  vive en un portal, la propia tarjeta define `--prose-font-family` (`proseFontStack`) y
  `--ng-accent-ink` (`resolveSectionInk('--accent')`, recalculado al cambiar tema/acento). El hook `useSectionHoverPreview()` (en `hoverPreviewContext.ts`, archivo
  aparte por la regla `react-refresh/only-export-components`) expone `previewProps(noteId, sectionId, opts)`
  que devuelve handlers de ratón para escupir sobre cualquier disparador. Disparadores cableados:
  `SectionCell` (celdas de las filas de nota del sidebar —mapa abierto, peek, búsqueda y fila con
  scroll—, peek de grupo colapsado y la fila desplegada de la vista de contenido; omite la abierta), pestañas del
  editor (omite la activa), `RelatedView`/`ChatView`.
  `placement: 'cursor-below'` ancla la esquina sup-izq junto al cursor (sidebar/grupos/editor);
  `'element-right'` (default) al lado del elemento (IA); `'panel-right'` a la derecha del panel flotante
  que contiene al disparador (ancestro `data-preview-panel`, `PREVIEW_PANEL_ATTR`), a la altura del
  disparador (celdas del despliegue del sidebar). `dismissNote(noteId)` quita la preview (abierta o
  pendiente) de una nota: para disparadores que se desmontan bajo el puntero sin `mouseleave`. Retardo ~380 ms; el popover es `pointer-events-none`
  y se cierra con **cualquier click** (listener `pointerdown` global en el provider — esto evita que se quede
  pegado al pasar una pestaña del editor a "activa" y perder sus handlers). `title:''` en los handlers
  suprime el tooltip nativo del ancestro. Posición flash-free: primera pintura con altura estimada +
  `opacity:0`, se mide en `useLayoutEffect` y se revela con `.section-hover-pop` (`index.css`): fade +
  `translateX(-6px → 0)` en 140 ms ease-out, solo `opacity`/`transform` (barato en GPUs lentas) y
  `animation-fill-mode: backwards` (sin transform residual). Con `prefers-reduced-motion`, solo el fade.
  Cada apertura remonta el popover (al salir del disparador `target` pasa a `null`), así que la
  entrada se reproduce en cada preview.
- **Cerebro** (`Brain/BrainNodePreview.tsx`, con la misma `SectionHoverCard`): NO es hover. Click
  en un nodo nota/sección llama `onNodeActivate(noteId, sectionId, clientX, clientY)` (en vez de
  navegar) → `BrainView` fija la tarjeta **clicable** (un `<button>` en portal, `title`/`aria-label` =
  `overview.openSection`) bajo el click, centrada, volteada encima si desborda y acotada al viewport
  con el ancho capado; como el tamaño es fijo se coloca sin pasada de medida. Pulsarla navega
  (`openNote`), click fuera (`pointerdown`) o `Esc` la cierra. Estado interactivo en
  `.section-preview-button` (`index.css`): el botón es una caja desnuda que la tarjeta rellena (sin
  borde/fondo/padding propios), el borde de la tarjeta pasa de `--text / 0.12` a `0.3` en hover y el
  foco de teclado muestra un anillo `--accent`. Los hijos de la tarjeta son `pointer-events: none`, así
  que el click cae en la tarjeta y burbujea al botón. Sustituyó al antiguo "fly-in" de cámara (eliminado).
