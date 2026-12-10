# Vista de nota y previsualización de sección

- [Vista de nota (note overview)](#vista-de-nota-note-overview)
  - [Estado y vuelta atrás](#estado-y-vuelta-atrás) · [Entradas](#entradas) · [Rejilla](#rejilla) ·
    [Vista previa](#vista-previa) · [Clic, doble clic y renombrado](#clic-doble-clic-y-renombrado) ·
    [Selección múltiple](#selección-múltiple) · [Teclado y Esc](#teclado-y-esc) · [Cabecera](#cabecera)
- [Previsualización de sección (hover + cerebro)](#previsualización-de-sección-hover--cerebro)
  - [Hover](#hover) · [Cerebro](#cerebro)

## Vista de nota (note overview)

Es el mapa de secciones con la vista previa dentro: `src/components/NoteOverview/NoteOverview.tsx`, lógica pura
en `src/lib/noteOverviewGrid.ts` (testeada), estilos `.note-grid*`.

### Estado y vuelta atrás

`notesStore.noteViewId` + `setNoteView(id)`. Es una de las **vistas a pantalla completa mutuamente
excluyentes** (contenido / nota / cerebro): sus setters y `setActiveNote` se limpian entre sí, así que abrir una
cierra las otras y seleccionar una nota devuelve el editor. `App.tsx` la monta con `key = noteViewId` y
`onClose = closeFullView()`. **Vuelta inteligente:** si se abre con la vista de contenido abierta, guarda su
lugar en `contentReturnPlace` (y lo conserva al saltar a la vista de otra nota); `closeFullView()` vuelve a ese
lugar y, si no hay, al editor. Crear o seleccionar una nota, abrir el cerebro o la vista de contenido lo limpian.

### Entradas

- El botón de cuadrícula de las acciones del mapa de secciones de `NoteEditor`.
- "Note overview" del menú contextual de nota y de sección (oculto en una ventana de sección y si esa vista ya
  está abierta).
- El clic en la fila del sidebar **solo** con Ajustes → Editor → "Clicking a note opens" = Note overview
  (`editorSettingsStore.noteClickOpens`, sincronizado en `ui-settings.json` como `editor.noteClickOpens`,
  ausente = `'editor'`) y si la nota tiene **más de una sección**: `openInOverviewIfPreferred` hace
  `setOpenNoteIds([id])` + `setActiveNote(id)` + `setNoteView(id)`, así la vuelta atrás va a **su** editor. Lo
  usan la fila del sidebar y del peek de grupo (también con Enter) y Enter en la búsqueda. El ajuste se lee con
  `getState()` en el clic (no suscribe el sidebar). No afecta a los clics en celdas, Ctrl/Cmd+clic, notas de una
  sección ni bloqueadas.

### Rejilla

- **Filas explícitas, no `flex-wrap`:** `planNoteGrid(ids, openId, columns, wideIds)` reparte en filas de
  `columns` unidades, con filas justificadas de alto fijo, en el **orden de las pestañas**. La sección abierta
  en el editor cuenta 2 unidades (solo con > 2 columnas). El hueco final de la última fila es la celda "New
  section" si mide ≥ 1 unidad; si no, va en una franja propia.
- **Tarjetas anchas por contenido:** una sección larga (`sectionCardIsWide`: ≥ 12 líneas de preview) cuenta
  1,5 unidades. Ancha es una preferencia que nunca deja huecos y siempre queda más estrecha que la abierta (hay
  un test de propiedad). Decisión: `.agents/decisions/views-note-overview-wide-cards.md`
- **Remontado:** las celdas pueden remontarse al cambiar de fila; aquí da igual porque la sección abierta no
  cambia mientras la vista está abierta (abrir otra cierra la vista), al contrario que en el mapa del editor.
- **Columnas adaptativas:** `gridColumnCount(ancho)`, medido con `ResizeObserver` en un `useLayoutEffect` (sin
  parpadeo).
- **"Abierta"** = la sección que el editor tiene en un pane de esta nota (`primaryPaneForNote` →
  `pane.sectionId`, si no `activeSectionByNote`, si no la primera). Si ningún pane muestra la nota **no hay**
  celda abierta: no se marca una sección que el editor no enseña.
- El color de la sección va **solo** en la esquina doblada, no en la cabecera (se probó la cabecera tintada y no
  convencía).
- **Compartido con el mapa del editor, no duplicar:** la junta de destino al arrastrar (`.section-map-drop`),
  el lado de caída (`reorderDropSide()` de `lib/sectionMap.ts`), el reordenado (`moveSectionInList` vía
  `mutateSections`) y la tinta del sólido (`resolveSectionInk()` de `lib/sectionInk.ts`). Como las filas son
  explícitas, "junta = borde del bloque" se sabe por la posición en la fila, sin medir rects.
- Soltar sobre "New section" lleva la tarjeta **al final** (`moveSectionToEnd`).

### Vista previa

Cuerpo y pie en `NoteOverview/SectionCardContent.tsx`, compartido con la tarjeta de hover y cerebro.

- El HTML es el de `htmlFromMarkdown` (el mismo renderizado que el editor) dentro de
  `.note-preview > .prose-editor > .ProseMirror`, restilado a tamaño de tarjeta.
- **Fuente = la del editor:** la vista define `--prose-font-family` con `proseFontStack(fontFamily)`
  (`stores/editorSettingsStore.ts`), porque se pinta fuera del contenedor del editor que la define y si no caería
  al fallback mono. Tamaños **enteros** a propósito: los fraccionarios emborronan la mono en Chromium.
- Secciones en Modo texto → texto crudo (`rawPreviewText`, imágenes pegadas como `[image]`).
- **Solo se renderiza el principio:** `sectionPreviewHtml` → `clipHoldingImages` (4000 caracteres, corta en
  límite de bloque y cierra un fence abierto); HTML y estadísticas se memoizan por contenido y los handlers
  llegan por una fachada estable, así teclear en una sección solo re-renderiza su tarjeta.
- **Imágenes pegadas:** guardan su data URI en el markdown (decenas de miles de caracteres) y un recorte que
  cayera dentro del base64 pintaría markdown crudo. Para recortar, cada fuente `data:` se sustituye por un
  marcador de longitud fija (`PREVIEW_IMAGE_CHARS`) delimitado por los privados U+E010/U+E011 (en el código
  siempre como escape ``, nunca el carácter invisible; distintos de los U+E000/U+E001 de
  `inlineToHtml`). Los U+E010/U+E011 que ya traiga el texto del usuario se apartan antes, para que nunca se lean
  como imagen. Así una imagen cuesta unas líneas de presupuesto y el corte nunca la parte (una sin su `)` se
  descarta). `sectionPreviewHtml` pasa además el **markdown con marcadores** por `htmlFromMarkdown` y repone
  las fuentes en el HTML final: el hover remonta la tarjeta en cada apertura y no debe correr las regex del
  parser sobre megas de base64. Las imágenes por URL no se tocan.
- **Pie** (`sectionCardStats`): "Empty", `hechas/total tasks` con ≥ 3 tareas (fuera de fences; las de kanban
  cuentan) o nº de palabras sin sintaxis, URLs, anotaciones ni comentarios. El conteo es `markdownTextStats`,
  que reutiliza Ajustes → General → Activity.

### Clic, doble clic y renombrado

Un `<button>` cubre la celda (clic, foco, Intro); la cabecera es `pointer-events: none` salvo el nombre.
**Doble clic en el nombre = renombrar inline** (también `F2`). Para que el clic simple no abra antes, un clic en
el nombre abre con 250 ms de retraso y el segundo clic (`detail === 2`) lo cancela; en el resto de la celda abre
al instante. Cualquier otra interacción en esos 250 ms cancela el temporizador, y al vencer no abre si ya hay
selección o renombrado. Con selección activa el nombre no recibe clics.

### Selección múltiple

`selectedIds: Set<string>` local, **por id, nunca índice**; como `App` monta la vista con `key = noteViewId`,
cambiar de nota la resetea sin effects. Ctrl/Cmd+clic alterna, Mayús+clic selecciona el rango (orden
`note.sections`) y con selección activa basta un clic. La barra ofrece Hide/Show to AI (solo sin cifrado),
Text mode / Markdown mode y Delete (deshabilitado si están todas; con `ConfirmModal`). Los derivados se calculan
filtrando `selectedIds` contra `note.sections`.

### Teclado y Esc

- Flechas mueven el foco entre celdas (`gridNeighbor`: ←→ en orden de pestañas, ↑↓ a la celda de la fila vecina
  bajo el centro); Intro abre; `Ctrl/Cmd+A` selecciona todo (no en campos de texto ni con menú o modal).
- `Esc` (listener de `window` en burbuja): limpia la selección y, si no hay, cierra la vista. No hace nada con un
  input o confirmación propios, un menú o **cualquier overlay** (`hasOpenOverlay()` de `lib/overlays.ts`: modales,
  Ajustes, la paleta). Motivo: mirando solo `[aria-modal="true"]`, Esc cerraba la vista de debajo y dejaba
  Ajustes abierto.
- El estado de menús y modales se guarda en un listener de **captura** de `window` al empezar la pulsación:
  corre antes que todos los de burbuja, así no importa si el listener del modal (que se cierra con ese mismo
  Escape) va antes o después.
- **Trampa:** un listener de `window` de un modal debe suscribirse una vez y leer su `onClose` por ref (como
  `SettingsModal`). Re-suscribirlo en cada render del dueño lo quitaba a mitad de la pulsación: React
  re-renderiza entre dos listeners de `window` y un listener quitado durante el dispatch ya no se ejecuta.

### Cabecera

Título editable inline (no con `locked`), "N sections · edited …", Select all, el botón de cuadrícula activo
(cierra la vista), favorito y `⋯` = `NoteContextMenu` de nota con `onRenameNote`; "Delete note" vive ahí (con
el desbloqueo previo si la nota está bloqueada). Nota cifrada bloqueada: estado "encrypted" sin rejilla. El
reset global `button { border: none }` obliga a dar `border` con estilo explícito.

## Previsualización de sección (hover + cerebro)

Dos interacciones sin IPC (el contenido de toda sección ya está en memoria) con **la misma tarjeta**:
`SectionPreview/SectionHoverCard.tsx`, una celda de la vista de nota en apaisado, siempre al tamaño fijo de
`SectionPreview/previewSize.ts` (fuente única de ancho, alto y margen; `previewCardWidth()` capa el ancho en
ventanas estrechas). La tarjeta es presentación pura y rellena la caja que su anfitrión posiciona.

### Hover

`SectionPreview/HoverPreviewProvider.tsx`, montado en `App.tsx`: un **único** popover en portal a
`document.body`.

- Reutiliza las clases de la celda y añade superficie **opaca**, el nombre en el color de la sección y el título
  de la nota (contexto en Chat/Related). Como vive en un portal, la propia tarjeta define `--prose-font-family`
  y `--ng-accent-ink` (recalculado al cambiar tema o acento).
- `useSectionHoverPreview()` (en `hoverPreviewContext.ts`, fichero aparte por la regla
  `react-refresh/only-export-components`) expone `previewProps(noteId, sectionId, opts)`, handlers de ratón para
  cualquier disparador: `SectionCell` (sidebar, peek de grupo, vista de contenido; omite la abierta), pestañas
  del editor (omite la activa), `RelatedView`/`ChatView`.
- `placement`: `'cursor-below'` (sidebar, grupos, editor), `'element-right'` (por defecto, IA) y
  `'panel-right'` (a la derecha del ancestro `data-preview-panel`, para las celdas del despliegue del sidebar).
- `dismissNote(noteId)` quita la preview abierta o pendiente de una nota, para disparadores que se desmontan
  bajo el puntero sin `mouseleave`.
- Retardo ~380 ms; el popover es `pointer-events-none` y se cierra con **cualquier clic** (`pointerdown`
  global): evita que se quede pegado cuando una pestaña del editor pasa a activa y pierde sus handlers.
  `title: ''` en los handlers suprime el tooltip nativo del ancestro.
- Posición sin parpadeo: primera pintura con altura estimada y `opacity: 0`, medida en `useLayoutEffect` y
  revelado con una animación de solo `opacity`/`transform` (barata en GPUs lentas) y `fill-mode: backwards`
  (sin transform residual). Cada apertura remonta el popover, así la entrada se reproduce siempre.

### Cerebro

`Brain/BrainNodePreview.tsx`, con la misma tarjeta, **no es hover**: el clic en un nodo nota o sección llama a
`onNodeActivate(noteId, sectionId, x, y)` en vez de navegar y `BrainView` fija la tarjeta **clicable** (un
`<button>` en portal) bajo el clic, volteada encima si desborda; como el tamaño es fijo se coloca sin pasada de
medida. Pulsarla navega; clic fuera o `Esc` la cierra. Los hijos de la tarjeta son `pointer-events: none`, así
el clic cae en la tarjeta y burbujea al botón.
