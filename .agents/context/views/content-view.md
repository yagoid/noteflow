# Vista de contenido

## Vista de contenido unificada (`ContentView/`, `lib/contentView.ts`)
Sustituye a la antigua vista de grupo (`GroupOverview`) y a "All content" (`AllContentOverview`), y con
ellas a `OverviewNoteCard` (borrados). Una sola vista full-area con cabecera y tres columnas: **lugares**
(`PlacesRail`), **notas** (`NoteTimeline`; por fecha o "In order", el orden del sidebar) y **vista previa editable** (`SectionPreviewPane` + `SectionPaneEditor`), montadas por
`ContentView.tsx`; estilos `.cv-*` al final de `index.css`. Lógica pura en `src/lib/contentView.ts` con
tests en `tests/lib/contentView.test.ts`. Sin IPC nuevo.
- **Estado (`notesStore`):** `contentPlace: ContentPlace | null` (null = cerrada) + `setContentView(place)`,
  que también cambia de lugar con la vista abierta. `ContentPlace` es un string tipado: `'all' | 'fav' |
  'none' | 'g:<groupId>' | 'f:<folderId>'` (helpers `groupPlace`/`folderPlace`/`parsePlace`). Sustituye a
  `groupViewId`/`setGroupView` y `allViewOpen`/`setAllView`; `openGroupFromAll`/`openNoteFromAll`
  desaparecen y `cameFromAllView` pasa a `contentReturnPlace` (ver "Vista de nota"). `filterDate` (el
  filtro de fecha que vivía en "All content") se eliminó del store: los bloques por fecha hacen ese papel.
- **Entradas:** botón `LayoutGrid` del sidebar → `'all'`; nombre del grupo en el sidebar
  (`NoteGroupHeader.onOpenGroupView`), "View group" del menú del grupo y clic en un grupo del cerebro
  (`BrainView.openGroup`) → `groupPlace(id)`. `App.tsx` la monta **sin `key`** (al revés que la vista de
  nota): cambiar de lugar conserva la nota elegida si sigue en la lista. Es la primera en la prioridad
  de routing (contenido → cerebro → nota → editor).
- **Lugares y filtrado:** `noteLocation` resuelve grupo/carpeta efectivos con la misma guarda que
  `useSidebarGroups` (grupo inexistente → sin grupo; carpeta de otro grupo → raíz). `noteShown` aplica
  el toggle local **"Show archived"** (menú ⋯ de la cabecera, apagado al abrir; ya no se usa el
  `showArchived` del sidebar): sin él se ocultan las notas archivadas y las de grupos archivados, salvo
  las del grupo archivado en el que está la vista (para que abrirlo desde el cerebro no salga vacío).
  `noteInPlace` filtra por lugar. Los contadores de la columna 1 salen del conjunto mostrado (sin la
  búsqueda). Si el grupo/carpeta del lugar desaparece (borrado o sync) → `'all'` (`placeExists`).
- **Anchos de columna (tiradores):** `ColumnHandle` (en `ContentView.tsx`, `role=separator`) entre lugares y
  notas y entre notas y vista previa (este solo con la vista previa visible); aspecto del tirador del sidebar
  (`w-1 cursor-col-resize hover:bg-text/30`) y `.cv-rsz` lo centra sobre el borde sin ocupar sitio (margen
  −2 px). Estado `columnWidths: { rail, preview | null }` persistido en `localStorage`
  **`noteflow:content-view-widths`** (JSON; lectura y escritura en try/catch; `parseColumnWidths` valida y
  recorta). Límites en `COLUMN_LIMITS` (`lib/contentView.ts`, con tests): lugares 180–360 (260 por defecto),
  vista previa 280–1200 y ≤ 70 % de la vista (en pantalla completa el tope real suele ser dejar 320 a la
  lista), lista 320. `preview: null` = el ancho responsive de siempre
  (`clamp(300px, 34cqw, 440px)`). Los anchos guardados llegan como `--cv-rail-w` / `--cv-pv-w` inline en
  `.cv-body` y **el CSS pinta con los mismos topes que los clamps de JS** (sin `ResizeObserver`):
  - `--cv-rail-real = clamp(180px, rail, 100cqw − 320px − suelo de la vista previa − reserva) + reserva`. La
    reserva (`--cv-rail-extra`) es la de la mini-vista del sidebar flotante (`.sidebar-floating .cv-body`); el
    suelo de la vista previa (`--cv-pv-floor = min(280px, 50cqw)`) solo cuenta con `.cv-body.has-preview`.
  - `--cv-pv-real = min(ancho, 70cqw, max(min(280px, 50cqw), 100cqw − rail real − 320px))` (suelo:
    `previewFloor`, con `previewFloorShare` 0,5; techo: `previewMaxShare` 0,7 y `previewMax` 1200).
  - Resultado: la lista conserva 320 px; si falta sitio cede **primero la vista previa** hasta su suelo y
    **después la columna de lugares** hasta 180; por debajo de eso (p. ej. ventana mínima con sidebar ancho)
    solo encoge la lista. El 50 % gana al mínimo de 280: en una vista de menos de 560 px la vista previa se
    pinta a la mitad (y ahí su tirador no tiene recorrido). Lo guardado no se toca al estrechar la ventana:
    al volver a ensancharla cada columna recupera su ancho.
  Arrastre: se mide al empezar el ancho del `.cv-body`, el **ancho pintado** de la columna (punto de partida,
  así no salta) y la reserva (`padding-left` del rail − `railPadding`); se clampa con `clampRailWidth` /
  `clampPreviewWidth` (misma aritmética que el CSS, `previewFloor`). Cada movimiento escribe la variable CSS
  **directamente en el DOM** (sin re-render) y al soltar se guarda en estado + `localStorage` (un clic sin
  mover no guarda nada, para que el primer clic del doble clic no fije el ancho; soltar fuera de la ventana
  termina el arrastre por `buttons === 0`). Mientras se arrastra, `.cv-body.is-resizing` quita la transición
  de `width` de `.cv-pv` (la animación es solo de abrir/cerrar). Doble clic → ancho por defecto.
- **Columna 1:** All, Favorites, "Places", cada grupo (pestaña `.sbg-tab` del sidebar + contador) con
  sus carpetas (`FolderGlyph`) bajo una guía vertical del color (`.cv-rg.has-kids::before`, como
  `.sbg-in::before`) que baja hasta la última carpeta (o el input de carpeta nueva). `.has-kids` = el grupo
  tiene carpetas o el input abierto: un grupo sin carpetas no pinta guía. Luego "+ Group" y Ungrouped. **No
  hay botón "+ Folder"**: crear carpeta es "New folder" del menú contextual del grupo. Grupos
  archivados al final y atenuados (solo con el toggle o si son el lugar). Lugar elegido = fondo neutro + barra
  de 3 px del color (`::before`). "+ Group" va más apagado que los lugares (`.cv-ri.cv-add`: `text-muted` al
  45 %, `text` al hover; dos clases para ganar al color de `.cv-ri`). **Edición inline (`InlineName`)**:
  estado `railEdit` de `ContentView` (`RailEdit`: add-folder / add-group / rename-group / rename-folder; vive
  en la vista porque los menús contextuales también la abren; add-folder solo llega desde el menú del grupo
  y pinta el input tras sus carpetas). Carpeta nueva / "+ Group": Enter o blur con texto crea (`createFolder`
  / `createGroup(name, NEW_GROUP_COLOR)` — constante de `lib/tagColors.ts` que usa también el "+ grupo" del
  sidebar, `'--accent'`) y selecciona el lugar nuevo; Esc o blur vacío cancela; un `doneRef` evita el doble
  alta por el blur tardío. Rename: el mismo input en el sitio del nombre, con el nombre seleccionado; guarda
  solo si cambia.
- **Menús contextuales de grupo y carpeta (compartidos con el sidebar):** `components/GroupContextMenu.tsx` y
  `components/FolderContextMenu.tsx` (clases en `components/contextMenuStyles.ts`), extraídos del `Sidebar`
  y usados en los dos sitios con las mismas acciones. Patrón de `NoteContextMenu`: siempre montados con
  `request | null`, se cierran con clic fuera o Esc, y el `ConfirmModal` de borrar vive en el componente (sobrevive
  al cierre del menú). Grupo: View group (prop opcional `onOpenGroupView`; la columna 1 no la pasa porque ya
  está en la vista), new note, new folder, rename, color (8 del tema + `CustomColorSwatch`), archive y delete
  (quita el grupo de sus notas y `deleteGroup`). Carpeta: new note, rename y delete. Las acciones que dependen
  de la lista (new folder, rename) son callbacks: el sidebar abre sus inputs y la vista, `railEdit`. Borrar el
  grupo o la carpeta que es el lugar actual cae a `'all'` por el efecto de `placeExists`. El snapshot del Esc
  cuenta también estos menús.
  Grupos, carpetas y Ungrouped son destino de soltar (`placeMovePatch` → `updateNote({group, folder})`,
  no-op con `alreadyInPlace`); aceptan también notas arrastradas desde el sidebar (`application/x-noteflow-note-id`).
  **Reordenar carpetas:** cada carpeta es `draggable` (`application/x-noteflow-folder-id`); estado local de
  `PlacesRail` (`folderDrag`/`folderDrop`). Solo sus hermanas del mismo grupo aceptan el drop (antes/después
  por mitades, línea `.cv-ri.is-drop-before/after::after`; la arrastrada `.is-dragging`), y mientras se
  arrastra una carpeta los lugares no actúan como destino de notas. Al soltar: `moveIdNextTo` sobre las
  carpetas del grupo (`RailGroup.folders`, ya por `order`) → `onReorderFolders` → `groupsStore.reorderFolders`
  (reescribe `order` 0..n de las carpetas del grupo en `folders.json`, sincronizado; igual que el sidebar).
  Con el sidebar flotante la columna reserva `--mini-sidebar-reserve` a la izquierda (mini-vista).
- **Orden de la columna 2 (`ContentSort`: `'date'` | `'sidebar'`):** control segmentado `.cv-seg` en la
  cabecera, en `.cv-tools` entre el buscador y "+ Note" (`role=radiogroup`, "By date" / "In order"; ES "Por
  fecha" / "En orden"; el identificador interno y el valor guardado siguen siendo `'sidebar'`).
  Persistido en `localStorage` **`noteflow:content-view-sort`** (try/catch; `parseContentSort`, por defecto
  `'date'`); se lee en el inicializador de `useState` en cada montaje y `App` monta la vista sin `key` y la
  desmonta al cerrarla, así que el último orden vuelve al reabrirla y tras reiniciar. `buildNoteList(listadas, {sort, place, groups, folders, noteOrder, now})` devuelve las secciones
  (`NoteListSection`: `heading` | null, `items`, `folders` = subsecciones, `count`, `route`) y
  `noteListOrder` las aplana: **ese orden plano** alimenta ↑/↓, el rango de Shift+clic, Ctrl/Cmd+A y la
  selección con ↓/↑ sin nota elegida (`stepNote`). Las búsquedas filtran antes (`listed`), así que una cabecera
  sin notas visibles no se pinta.
  - **"In order" reutiliza el modelo del sidebar**, no lo reimplementa: `lib/sidebarGroups.ts`
    (`buildSidebarItems`, extraído de `useSidebarGroups`, que ahora es solo su `useMemo`; lo usan el sidebar,
    el cerebro y esta vista) sobre el orden base del sidebar `compareSidebarNotes` (`created` desc, el mismo
    `.sort` de `Sidebar.tsx`) con el orden manual `noteOrder` de `groupsStore` (`group:<id>`,
    `folder:<id>`, `ungrouped`); favoritas con `orderFavorites` (`lib/miniSidebar.ts`, clave `favorites`).
    Por lugar: **grupo** → sueltas sin cabecera (ruta `folder`: "In the group") y luego cada carpeta con
    cabecera (icono + nombre + contador; ruta `none`), como el sidebar (sueltas antes que carpetas);
    **carpeta / favoritas / sin grupo** → una sección sin cabecera con la ruta de `routeMode`; **todo** → una
    sección por grupo (cabecera `.cv-bh.is-group`: pestaña `.sbg-tab` del color + nombre + contador, icono de
    archivo si está archivado; los archivados al final y solo con "Show archived", porque `noteShown` ya
    deja fuera sus notas) con sus carpetas como subcabeceras `.cv-bh.is-sub` (más pequeñas, sangradas y
    sticky justo debajo: la del grupo mide 42 px fijos y la sub va en `top: 42px`; `.cv-sub .cv-row` sube el
    `scroll-margin-top`), y al final "Ungrouped" (con cabecera solo si hay algún grupo encima, como la
    etiqueta "notes" del sidebar). En "todo" las filas no repiten grupo ni carpeta (ruta `none`). Todo no
    lista las favoritas aparte (no se duplican filas).
  - **Columna de la hora** en este modo: `timeKind: 'relative'` → `formatNoteDate` (`Sidebar/rowText`, la
    fecha del item del sidebar: `HH:mm` hoy, "Yesterday", `MMM d`), y `.cv-list.is-sort-sidebar` ensancha
    la columna a 62 px para que quepa "Yesterday". Como en el sidebar, esa etiqueta no se refresca sola al
    cambiar de día (la fila es `memo`).
  - Al cambiar de orden la nota elegida (si hay) se mantiene y se trae a la vista (`scrollIntoView nearest`);
    sin ella, la lista vuelve arriba.
  - **Reordenar notas** (solo en este modo): al empezar el arrastre de **una** nota (no la multiselección)
    se guarda su contexto de orden manual en `dragOrderKeyRef` (`noteOrderContext`: `favorites` en el lugar
    Favoritas; si no, `noteOrderKey` de su ubicación efectiva → `folder:`/`group:`/`ungrouped`). Las filas
    (`TimelineHandlers.dragOver/dragLeave/drop`) solo aceptan el drop si son de ese mismo contexto; la marca
    (`rowDrop`, prop primitiva `dropPosition` → `.cv-row.is-drop-before/after::after`) solo re-renderiza las
    filas que cambian. Al soltar se reescribe el contexto **completo** — `contextNoteIds` sobre todas las
    notas del store (archivadas y ocultas por búsqueda incluidas, así conservan su sitio) — con
    `moveIdNextTo` y `setContextNoteOrder` (`note-order.json`, el mismo orden que el sidebar). El pie añade
    `contentView.hintReorder`. Arrastrar a un lugar de la columna 1 sigue funcionando igual.
- **Columna 2:** por fecha, notas por `updated` desc (`sortByUpdatedDesc`) en bloques `dateBlock`: today, yesterday,
  week (el resto de los últimos 7 días naturales: desde las 00:00 de hace 6 días), month
  (últimos 30 días desde ahora) y older; aritmética de calendario (DST) y una hora futura (reloj de otro
  dispositivo) cuenta como hoy. Cabecera de bloque sticky con contador. `now` es estado que solo cambia
  cuando cambia el día (intervalo de 60 s), así las filas no se re-renderizan cada minuto. Fila = grid
  `50px | 1fr` (tarjeta: fondo `--text` al 3 %, 6 px entre filas; hover 5 %, marcada 6,5 %, elegida 9,5 %
  — tintes neutros de `--text`, válidos en temas claros y oscuros): hora (`timeLabelKind`: HH:mm hoy y ayer, `EEE` esta semana,
  `d MMM` antes; formateada **en la fila** con `formatDate` para seguir el idioma), título (+ candado,
  + icono de archivo si archivada), ruta según `routeMode` (full / folder / none: se omite lo que dice el
  lugar) y la línea de segmentos (`.nsm-spine`/`.nsm-seg` + `sectionLineWeights`) **decorativa**: la fila
  no lleva `data-note-row`, así que no engorda al hover ni despliega. La línea va **dentro de `.cv-title`**,
  tras el texto: `flex: 1 1 0` hasta 140 px (+ 9 px de separación) y `margin-left: auto`, así solo ocupa lo
  que el título deja libre (el título nunca queda tapado ni se corta mientras quede línea); un container
  query (`cv-line`) la oculta por debajo de ~30 px. **Acordeón (igual en los dos órdenes):** las filas no
  llevan celdas; **solo la fila elegida** (con la vista previa abierta) monta `SectionStack` (`.cv-secs`, en
  `grid-column: 2`, bajo título y ruta): sus secciones **en columna**, cada una un `SectionCell`
  (`focusable={false}`) a todo el ancho (30 px de alto, 3 px de separación) con el recuento de palabras a la
  derecha (prop `trailing` de `SectionCell`; `markdownTextStats(...).words`, solo de esa nota) y la esquina
  doblada; la elegida `active` con la tinta de `useSectionInk`. Las no elegidas llevan fondo `--text` al 8 %
  y texto al 72 % (no `text-muted`: sobre el 9,5 % de la fila parecerían deshabilitadas); los selectores
  excluyen `.is-active` / `.is-match` / `.is-ai-hidden` para no pisar sus fondos. Guía de 1,5 px del color del
  grupo (`--g` al 45 %) a la izquierda con 12 px de sangría; entrada `cv-secs-in` (opacity + translateY 4 px,
  `backwards`; apagada con `prefers-reduced-motion`). Con búsqueda, `sectionSearchMatch` (calculado solo en la
  fila desplegada) tiñe las que coinciden y atenúa el resto; con búsqueda también se despliega solo la
  elegida. El hover preview de `SectionCell` se mantiene. La barra de 3 px de la fila elegida
  (`.cv-row.is-sel::before`) mide 20 px junto al título (no baja por el bloque desplegado). `TimelineRow` es
  `memo` con props planas (nota + primitivas: la vista rehace sus entradas cuando cambia la lista; la sección
  activa solo llega a la fila elegida, así cambiar de sección no re-renderiza las demás) y handlers por
  fachada estable (ref en `useLayoutEffect`, como `Sidebar.rowHandlers`). `--nsm-ease` se define en
  `.cv-root` (las transiciones de `.nsm-cell` lo necesitan y aquí no hay `.nsm`).
  **Scroll del acordeón:** al hacer clic en otra nota, la desplegada se pliega y lo de debajo subiría; el
  `rowClick` guarda el `top` de la fila clicada (`clickAnchorRef`) y el `useLayoutEffect` de la selección
  corrige `scrollTop` para dejarla bajo el puntero (si no, el segundo clic de un doble clic caería en otra
  fila). Si la lista no puede subir tanto (sin scroll o cerca del principio: `scrollTop` quedaría
  negativo), la diferencia la absorbe un hueco vacío antes del primer bloque (`.cv-anchor-gap`,
  `anchorGapRef` de `NoteTimeline`, alto por DOM sin re-render); se cierra deslizándose (220 ms, sin
  animación con `prefers-reduced-motion`) al `pointerleave` de esa fila o, si el puntero se queda quieto, al
  pasar la ventana de doble clic (`ANCHOR_GAP_HOLD_MS` = 500 ms; antes solo se cerraba al salir y el hueco
  vacío arriba se quedaba hasta mover el ratón). Un clic en una celda de esa misma fila no lo cierra antes;
  se cierra al instante al cambiar de lugar, con una flecha o en el siguiente clic en otra fila (que lo
  recalcula entero). Por eso `.cv-list` lleva `overflow-anchor: none` (el anclaje nativo corregiría a la vez). Con
  flechas, `scrollIntoView({block:'nearest'})` tras el commit trae la fila ya desplegada
  (`scroll-margin-bottom: 12px`).
- **Selección (una nota + sección), sin autoselección:** estado `selection`, pero lo que se pinta es
  `reconcileSelection(lista, selection)` (derivado, sin effect): se mantiene la nota si sigue listada (la
  sección si existe, si no la primera) y si no, **null** — nunca elige una nota sola. **Al abrir** no hay
  selección y `previewOpen` empieza en `false`: ninguna fila desplegada y la vista previa cerrada (la lista
  ocupa el ancho). Si la nota elegida sale de la lista (búsqueda, borrado, sync, cambio de lugar) se limpia
  `selection` en render (no vuelve aunque reaparezca) y la vista previa se cierra (`previewVisible =
  previewOpen && current`). Al cambiar de lugar se ajusta en render (patrón `prevPlace`) y se limpian la
  multiselección y el menú. Sin nota elegida: ↓ elige la primera y ↑ la última (`stepNote`), ←/→ y Enter
  no hacen nada, y el ancla de Mayús+clic queda en la propia nota clicada. Fila elegida = fondo neutro
  9,5 % + barra de 3 px del color del grupo, **solo con la vista previa abierta** (como el prototipo). Clic
  en celda → esa sección; clic en la fila → primera sección (repetir sobre la elegida no cambia la sección);
  doble clic / Enter → editor; clic derecho → `NoteContextMenu` de nota o de sección. Los clics devuelven el foco a la lista
  (`tabIndex=0`, `role=listbox`) para que las flechas sigan funcionando.
- **Multiselección:** `checkedIds` local; la casilla sustituye a la hora al hover y queda visible mientras
  haya selección (`.cv-list.is-selecting`). Ctrl/Cmd+clic alterna, Shift+clic marca el rango visible
  (`selectionRange` desde el ancla = la última alternada o la nota elegida; si no hay ninguna visible, la
  clicada pasa a ser el ancla y el siguiente Mayús+clic marca el rango), Ctrl/Cmd+A alterna todas las
  listadas (guarda de INPUT/TEXTAREA/contentEditable, sin Alt/Shift); con selección, el clic normal
  alterna. Las acciones solo actúan sobre las **marcadas que siguen listadas** (`checkedNotes`: una búsqueda
  que estrecha la lista no toca notas ocultas). Barra al pie de la columna 2: `components/SelectionBar.tsx`
  (la de la antigua vista de grupo, ahora compartida; "Move to folder" solo si el lugar es un grupo o una
  carpeta) con las mismas acciones (favorite/archive como toggle, move to group/folder, delete con
  `ConfirmModal`) y sus claves i18n de `overview.*`. Arrastrar una fila marcada arrastra todas las marcadas
  (`dragIdsRef`); la opacidad del arrastre se pone en el siguiente frame (si no, también la coge la imagen
  del drag). Red de seguridad `dragend`/`drop` en `window` (la fila de origen puede desmontarse al moverse).
  El root hace `stopPropagation` de `dragover`/`drop` para que un drop fallido no llegue al "soltar en el
  editor → split" de `<main>`; `App` tampoco pinta su overlay de drop con la vista abierta.
- **Columna 3:** ancho `--cv-pv-real` (ver "Anchos de columna"; por defecto `clamp(300px, 34cqw, 440px)`,
  `.cv-body` es `container-type: inline-size`), que pasa a 0 al cerrar con transición de `width`; el interior
  (`.cv-pv-in`, mismo `--cv-pv-real`) mantiene su ancho y se desvanece. Ruta + nombre con
  cuadradito de color + `Section n of m · stats · edited …` (`sectionCardStats`, `formatNoteDate`; la hora
  es la de la **sección** — `sectionEditedDate`: su `updated` o, si no tiene, `note.updated`; ver
  `note-format.md` "`updated` por sección"; sin fecha válida se omite "· edited …") + el
  contenido de la sección, **editable** (ver "Edición en la columna 3" abajo). Solo lectura queda donde el
  editor tampoco podría escribir —nota vinculada cuyo archivo no se puede escribir (`isLinkedReadOnly`),
  nota cifrada sin su contraseña en esta sesión— y mientras la columna se cierra (`open=false`): ahí
  `sectionPreviewHtml(md, 40 000)` (ver "Vista previa" de la vista de nota) dentro de `.note-preview >
  .prose-editor > .ProseMirror` con `--prose-font-family = proseFontStack(...)` (como la vista de nota); raw →
  `<pre>` con `rawPreviewText` (imágenes pegadas como `[image]`); cifrada bloqueada → el aviso de la vista de nota (`overview.noteEncrypted`). Solo se
  renderiza el markdown de esta sección (memo por contenido). "Open in the editor" usa el baile
  `pendingInitialSectionId` + `noteflow:request-section` diferido (`setTimeout(0)`) tras `setOpenNoteIds([id])`
  + `setActiveNote(id)`. La X la cierra (`previewOpen=false`) y **no** se reabre al cambiar de lugar ni con la
  lista; sí al elegir nota o sección (clic o flechas).
- **Edición en la columna 3 (`SectionPaneEditor.tsx`):** se edita la sección en su sitio con las **mismas
  piezas y guardados que el editor**, sin API nueva. Modo markdown = el `Editor` real (TipTap: mismo esquema,
  round-trip, extensiones, controles de tabla, `/`, dibujos, kanban, autocompletado de IA con las mismas
  condiciones que el editor), con `hideToolbar`, `autoFocus={false}` (elegir con flechas no le quita el foco
  a la lista), `persistHistory` (el Ctrl+Z de la sección sigue en el editor y vuelve aquí) y un
  `caretScrollGap` pequeño; guarda con `updateSection(..., { ...save, section })` como `NoteEditor`
  (debounce 400 ms registrado en `pendingEdits`, `updated` por sección, sync, re-cifrado). Modo texto
  (`sectionShowsRaw`) = textarea que guarda como el de `NoteEditor` (600 ms, `needsSave`/`recordSave`,
  `resolveExternalContent` con el caret mapeado, versión restaurada con `pendingForcedRestore`, aplazado
  durante una composición IME); muestra las imágenes como `[image]` (`rawSectionDisplayText`) y al editar
  les devuelve su data URI con `rawContentFromDisplay` (`lib/sectionClipboard.ts`, extraído de `NoteEditor`,
  que lo usa también; tests en `sectionClipboard.test.ts`); un archivo vinculado de texto plano va byte a
  byte. Ctrl+Z del textarea = el nativo (como en las sticky; no comparte `rawUndoHistory`). No acepta
  archivos ni una nota arrastrada (pegaría su ruta / su id); las imágenes se pegan en el editor.
  - **Montaje:** solo con la columna abierta, `key` = nota + sección + modo: cambiar de sección o nota,
    cerrar la columna (X/Esc), cerrar la vista, "Open in the editor" o cambiar de modo desde otra ventana
    **desmonta** el editor y su `flush` escribe lo pendiente en la sección a la que pertenece. El editor
    principal no está montado mientras la vista está abierta (`App` la renderiza en su lugar), así que no hay
    un editor oculto que reescriba texto viejo; los demás (ventanas de sección, stickies, sync, CLI) llegan
    como contenido externo y se aplican o se fusionan como en el editor.
  - **Búsqueda activa:** si la edición hace que la nota deje de coincidir, no sale de la lista (y la
    columna no se cierra a mitad de escribir): `onEdit` (justo antes de cada guardado) apunta
    `editKeep = { noteId, query }` y `listed` la mantiene mientras sea la elegida y la búsqueda no cambie.
  - **Estilo:** `.cv-pv-body` sin `.note-preview` (el caret del preview es transparente); `.cv-pv-edit` /
    `.cv-pv-text` sangran 14 px fuera del padding de la columna (el texto sigue alineado con el título y los
    asas de tarea tienen su hueco), padding propio que gana a la reserva del sidebar flotante, tinte del 3 %
    con el foco dentro; el textarea crece con su texto (`field-sizing: content`) y la columna hace scroll
    entera.
- **Teclado:** en la lista (`onKeyDown`), ↑/↓ nota (`stepNote`, conserva la sección si es la misma nota), ←/→
  sección (`stepSection`), Enter abre (con la vista previa visible); las flechas hacen `scrollIntoView
  ({block:'nearest'})` de la fila (`scroll-margin-top` libra la cabecera sticky). `Esc` (listener de `window`
  en burbuja): menú ⋯ → multiselección → vista previa → cerrar la vista. No actúa con cualquier overlay
  abierto al empezar la pulsación (`hasOpenOverlay(except = su menú ⋯)`: Ajustes, la paleta, menús
  contextuales, modales; snapshot en captura, igual que la vista de nota; el snapshot cuenta además
  `.slash-menu`, cualquier `[role="dialog"]` —selector de fecha de una tarea, informe de agente— y una
  sugerencia de IA en el editor de la columna 3, cuyo Esc es suyo), con el
  `ConfirmModal` propio ni en campos `data-own-keys` (los inputs inline paran su Esc). **Esc dentro del
  editor de la columna 3** (la raíz `.ProseMirror` o el textarea) solo devuelve el foco a la lista (el
  siguiente sigue la cascada); desde un campo de un bloque (tarjeta de kanban…) no hace nada aquí. No se
  puede usar `defaultPrevented`: ProseMirror hace `preventDefault` de **todo** Esc (`captureKeyDown`).
  Ctrl/Cmd+A y las flechas no le afectan (guarda de contentEditable/TEXTAREA; las flechas son de la lista). En el buscador, el
  primer Esc lo vacía y ↓ baja a la lista. La lista recibe el foco al abrir. Con ratón, el botón ✕
  (`X`, `.cv-btn is-square`, `contentView.closeView`) a la derecha del ⋯ de la cabecera llama al mismo
  `onClose` que el último Esc (en cualquier lugar, no solo "All content").
- **Animaciones:** entrada de cabecera/cuerpo, tarjeta de la vista previa y menú con `animation-fill-mode:
  backwards` (nunca `both`/`forwards`: un `transform` que se queda aplicado haría del contenedor el
  *containing block* de los `fixed`). Todo se apaga con `prefers-reduced-motion`.
- `.cv-body` es el **ancla de contenido** del sidebar flotante (`data-sidebar-anchor` + `sidebarAnchorRef`).
