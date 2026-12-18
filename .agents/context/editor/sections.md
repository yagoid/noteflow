# Editor: secciones (mapa, pestañas, índice, deshacer, relaciones)

- [Editor: mapa de secciones (pestañas que bajan de fila)](#editor-mapa-de-secciones-pestañas-que-bajan-de-fila)
- [Editor: menú contextual de los tabs de sección](#editor-menú-contextual-de-los-tabs-de-sección)
- [Editor: transición al cambiar de sección](#editor-transición-al-cambiar-de-sección)
- [Editor: índice flotante (table of contents)](#editor-índice-flotante-table-of-contents)
- [Editor: historial de deshacer por sección (sobrevive a remontajes)](#editor-historial-de-deshacer-por-sección-sobrevive-a-remontajes)
- [Historial de versiones: restaurar una sección (`lib/sectionRestore.ts`)](#historial-de-versiones-restaurar-una-sección-libsectionrestorets)
- [Relaciones sección↔sección (slash command + cerebro)](#relaciones-secciónsección-slash-command--cerebro)

## Editor: mapa de secciones (pestañas que bajan de fila)

Las pestañas de sección del editor son un **mapa de secciones** (`Editor/SectionMap.tsx`, lógica pura en
`src/lib/sectionMap.ts` con tests): un bloque `flex-wrap` que baja de fila, no una tira con scroll. Lo
usan los paneles del editor y la ventana de sección. No confundir con `Sidebar/SectionTabsRow.tsx` (la fila
con scroll del sidebar, del peek de grupo y de las vistas generales) ni con `Sidebar/NoteSectionMap.tsx`
(el mapa en pequeño de las filas de nota).

La vista de nota es el mismo bloque con la vista previa dentro y comparte piezas (`.section-map-corner`,
`.section-map-drop`, `reorderDropSide`, `resolveSectionInk`): si cambias una, revisa también
`.agents/context/views/note-overview.md` § "Vista de nota (note overview)". El mapa abierto de la fila del sidebar usa el
mismo plan con `maxRows: 2` y sin `addWidth` (ver `.agents/context/views/sidebar-note-item.md` §
"Mapa abierto y tope de 2 filas").

Decisión: `.agents/decisions/editor-section-map-forced-rows.md`.

### Filas justificadas

Inactivas `flex: 1 1 auto`, activa con más `flex-grow`: cada fila llena el ancho y el mapa es un
rectángulo. El cambio de activa se anima; con `prefers-reduced-motion`, sin transiciones. El `+` es la
última celda; las acciones (vista general, favorito, `⋯`) van fuera del bloque.

### Filas forzadas, no decididas por el navegador a mitad de animación

El salto de línea de `flex-wrap` se decide con el tamaño *base*, y la base de una pestaña cambia al ganar o
perder la activa. Si el navegador repartiera las filas con anchos a medio animar, una pestaña o el `+`
subirían de fila un instante. Por eso, una vez medido, el componente calcula las filas con los **anchos
finales** (`wrapRows()`) y **fuerza los cortes** con un `.section-map-break` tras el último elemento de cada
fila. Los cortes van en el mismo contenedor y solo se añaden o quitan: las pestañas nunca cambian de padre
ni se mueven en el DOM, así que no se remontan al cambiar de fila (conservan transición, foco y el nodo bajo
un doble clic). Sin medida no hay cortes y el bloque envuelve solo.

**Invariante CSS:** dentro de una fila forzada el navegador aún podría partir si la suma de bases a mitad de
transición superase la final, así que todo lo que alimenta la base solo puede estar **por debajo** de su
valor final mientras anima: `max-width` del sizer y del chevron animan al pasar a activa y caen de golpe al
dejar de serlo; el `padding-right` baja al ganarla con la misma curva que el chevron (la suma solo crece).
Una propiedad animada nueva que cambie la base debe respetarlo.

### Ancho de la etiqueta por un sizer invisible

Un `<span>` oculto con `max-width` fija la base flex y el texto visible va encima, con elipsis. Así el
**hover no cambia la base**: si ensanchara la pestaña, la fila se re-partiría bajo el cursor y podría
oscilar. El hover solo aclara el fondo y agranda la esquina doblada.

### Color y tinta

`resolveGroupColor(nombre)` da el color de cada pestaña. La tinta de la activa la elige
`resolveSectionInk()` (`lib/sectionInk.ts`, compartida con la vista de nota) por contraste WCAG entre
`--bg-0` y `--text`, y se recalcula al cambiar tema o acento. Las secciones ocultas a la IA llevan `EyeOff`
y su color mezclado con el fondo, también en el cálculo de contraste.

### Tope de filas y medición sin bucles

- Tope de 3 filas (`SECTION_MAP_MAX_ROWS`); el resto se pliega en `+N more`, que despliega el bloque con
  `Show less` al final. El estado plegado es por instancia y no se persiste (el mapa se monta con
  `key={note.id}`).
- Una **capa invisible** de medida pinta todas las pestañas a su ancho natural en su estado final, más
  `+N more` con N = total, `Show less` y `+`. En un `useLayoutEffect` (antes de pintar: una activa nueva
  nunca se pinta con las filas de la anterior) se guardan los anchos, y en el render `planSectionMap()`
  simula el salto de línea con holgura hacia «no cabe»: a lo sumo se pliega una pestaña de más, nunca sale
  una 4.ª fila. La capa no depende del plan, así que medir no realimenta.
- El `ResizeObserver` re-mide **síncrono** (`flushSync`): una actualización diferida pintaría un frame con
  los cortes del ancho anterior y una fila extra. Observa la capa y una sonda de ancho, no el bloque: el
  re-render cambia la altura del bloque y observarlo provocaría el aviso «ResizeObserver loop».
- Se re-mide solo con cambios que afectan al ancho (ids, nombres, `aiHidden`, activa, renombrado,
  idioma), no al teclear.

### Secciones fijadas

La activa y la que se está renombrando nunca quedan plegadas (`visibleSectionIndices`): si caen entre las
ocultas ocupan los últimos huecos visibles, solo visualmente. Sin esto, renombrar una pestaña cerca del
tope (el input es más ancho) la plegaría y desmontaría el input.

### Arrastrar para reordenar

- El hueco visual se pone un frame después del `dragstart`, para que la imagen de arrastre se capture de la
  pestaña tal cual.
- `moveSectionInList` deja la arrastrada después del destino si viene de la izquierda y antes si viene de
  la derecha; la barra de destino va en la junta de ese lado.
- Todo el bloque acepta el `dragover` (sin parpadeo a «no soltar») y el `drop` confirma el último destino.
- **Un mapa plegado se despliega al empezar el arrastre**: así el orden visual coincide con el de los datos,
  toda sección es destino y no se puede soltar en la zona plegada sin verlo. Tras reordenar se queda
  desplegado; si se cancela, se repliega.
- Red de seguridad en `window`: `dragend` en captura y `drop` en **burbuja** (en captura correría antes del
  `onDrop` del bloque y borraría el arrastre que va a confirmar).

### Chevron y renombrado inline

El chevron de la activa abre el mismo `NoteContextMenu` del click derecho, o lo cierra si ya está abierto
para esa sección; hace `stopPropagation` porque el listener de `click` en `window` del menú lo cerraría y el
propio click lo reabriría. Durante el renombrado inline (doble clic) la pestaña deja de ser `draggable`:
seleccionar texto con el ratón no debe arrastrarla.

## Editor: menú contextual de los tabs de sección

El click derecho en un tab abre el **`NoteContextMenu` compartido** en modo sección (el mismo del sidebar y
las vistas), no un menú propio.

### Acciones de la sección (`sectionActions`)

El editor resuelve las acciones que dependen de su estado vivo: `rename` (renombrado inline del tab; solo
se ofrece con `sectionActions`), `duplicate` (vuelca el buffer raw antes y deja la copia activa en ese
panel) y `delete` (confirmación + toast de Undo). Sin la prop, el menú usa sus defaults (sin undo).
`standalone` (ventana de sección) oculta las acciones que necesitan el shell principal.

### Escape y foco al cerrar

- El contenedor del panel hace `stopPropagation` en `onKeyDown` (salvo atrás/adelante y Esc con otro
  overlay abierto, ver `.agents/context/desktop/navigation.md` § "Historial de navegación"), así que el
  listener de `window` del menú no ve el Escape con el foco en el panel: lo cierra el propio contenedor. Por
  lo mismo el menú se renderiza fuera del contenedor.
- `closeTabMenu`: en el siguiente frame, si el foco quedó varado (en `body` o en una pestaña del mapa)
  vuelve al editor; si algo se lo llevó (un modal, el título) se respeta.
- Mientras el input de renombrado está montado, `closeTabMenu` **no** devuelve el foco: el input se enfoca
  en un `setTimeout(0)` y el `commands.focus()` de TipTap se difiere otro frame, así que le robaría el foco y
  su `onBlur` guardaría y cerraría el renombrado (y lo tecleado iría al cuerpo de la nota).
- No se abre sobre el input de renombrado: el nombre aún no está guardado y los colores van por nombre.

### Fin del renombrado inline

Enter, ✓ o blur guardan; Esc cancela; todos devuelven el foco al cuerpo. `renameOpenRef` hace que solo el
primero cuente: el `onBlur` puede dispararse al desmontar y no debe guardar tras un Esc ni dos veces. Toda
entrada pasa por `openRename` y toda salida por `closeRename`, que mantienen la ref en sintonía con
`renamingId`: no usar `setRenamingId` a pelo (una sección nueva no podría guardar su nombre). Cambio de nota
o sección activa borrada con el input abierto descartan el borrador.

El input lleva `OWN_KEYS_PROPS` (`src/lib/keyScope.ts`): los atajos globales y el `Ctrl+Tab` de `NoteEditor`
son listeners de `window` en captura y se apartan con `ownsKeys(e.target)`. Reutilizable para cualquier
campo que deba quedarse sus teclas.

### F2 = renombrar lo seleccionado

Sin listener central: cada elemento renombrable atiende su `onKeyDown` y reutiliza su renombrado inline. En
el editor, de dentro afuera: la pestaña con el foco, luego el contenedor del panel (la sección activa,
también desde TipTap o el textarea raw; no desde otro input ni con `ownsKeys`), y un listener de `window`
del panel activo solo para el foco en `<body>`. Todos pasan por `renameSectionNow` (no con un renombrado
abierto, nota vinculada ni nota cifrada bloqueada) y solo hacen `preventDefault` si abrieron algo; el de
fuera mira `e.defaultPrevented`, así no hay doble disparo. Fuera del editor lo atienden el tag de sección
del sidebar (`noteflow:request-section` con `rename`, o `pendingRenameRef` si la nota aún no está montada),
la fila de nota (marca `newlyCreatedNoteId`), las cabeceras de grupo y carpeta y las plantillas.

## Editor: transición al cambiar de sección

Como la de las notas publicadas en la web (`showTop` en `docs/src/notes/post.ts`), pero más rápida: la
sección nueva aparece de golpe **al scroll que tenía la anterior** y sube al principio en 0,1-0,2 s.
Si ya se estaba arriba no se mueve nada. `Editor/SectionGlide.tsx`, en `NoteEditor` (paneles y ventana de
sección) y en los stickies, en Modo markdown y Modo texto.

- **No uses el scroll suave del navegador** (lo hace la web): tarda hasta 0,7 s, no deja elegir la duración y
  el usuario lo encontró lento. Tampoco un `transform` animado: descolocaría las píldoras sticky y la
  animación ligada al scroll de la cabecera.
- **El autofocus lo cortaría:** TipTap enfoca al montar y pide scroll instantáneo al caret. Mientras sube,
  `leaveScrollToGlide` ignora esa petición, solo si el caret está al principio.
- **Cualquier otro scroll la para:** cada paso comprueba que el scroll sigue donde lo dejó el anterior; si no,
  lo ha movido otro (búsqueda, índice, barra) y lo suelta. Por eso quita el `overflow-anchor` mientras sube:
  una imagen que carga arriba pasaría por un scroll ajeno y la dejaría a medias.
- **Un clic, una tecla o la rueda la paran** (`onUserTakesOver`), también durante la espera: ProseMirror no toca
  el scroll si el caret ya está a la vista, así que sin eso la subida seguiría y dejaría atrás lo que se
  escribe. No cuentan los modificadores solos: el Ctrl de `Ctrl+Tab` se repite sobre el editor nuevo.
- **Tareas, tableros y dibujos llegan tarde:** React rellena sus node views después de montar el editor, y
  hasta entonces el texto no tiene altura y el scroll se recortaría a 0. Por eso espera unos frames.
- Con `prefers-reduced-motion` salta al principio. La web no lo respeta en las notas (su regla está en
  `global.css`, que esas páginas no cargan).

## Editor: índice flotante (table of contents)

Índice de los **H1–H3** de la sección abierta, en el borde derecho del área de scroll del editor rich.
Lógica pura en `lib/tocUtils.ts` (tests en `tests/lib/tocUtils.test.ts`), extracción en
`Editor/useEditorToc.ts` y UI en `Editor/EditorToc.tsx`.

- **Dos estados:** en reposo, una columna de rayitas (una por encabezado); hover o foco de teclado
  despliegan un panel que **se superpone al texto**, a propósito. Retardos de apertura y cierre para no
  saltar al ir hacia el scrollbar ni parpadear entre indicador y panel. Escape devuelve el foco al editor.
- **Muchos encabezados:** como máximo `TOC_MAX_DASHES` rayitas; se descartan primero H3, luego H2, y si aún
  no caben se muestrean; la rayita activa es la del encabezado activo o la anterior mostrada.
- **Opt-in por prop** `showToc` de `Editor`: solo `NoteEditor` la pasa, así sale en el editor principal, el
  split y la ventana de sección, y no en stickies. En modo texto no existe.
- **Ajuste** «Table of contents», activado por defecto, en `editorSettingsStore.showToc`, sincronizado en
  `ui-settings.json` (saneado en `electron/uiSettings.ts` y en su espejo de noteflow-mobile); ausente =
  mostrado.
- **Extracción:** se recalcula en cualquier transacción con `docChanged` (con debounce), **no** en el
  evento `update`, que la transacción del sync externo (`preventUpdate`) no emite. Solo re-renderiza si
  cambia la firma (`tocSignature`). La sangría es relativa al nivel más alto presente.
- **Reserva de espacio solo para el indicador:** el scroller recibe `--toc-reserve` y el `.ProseMirror` lo
  convierte en padding derecho (los kanban a sangre tampoco pasan por debajo); en Readable el padding
  izquierdo crece igual para que la columna siga centrada, y las acciones de tarea se acotan contra la
  reserva. Bajo `TOC_MIN_EDITOR_WIDTH` de ancho o sin encabezados no se muestra.
- **Posición:** dentro de un wrapper que envuelve al scroller (hermano, no hijo: no se mueve con el scroll).
- **Activo y salto:** en cada scroll se miden los encabezados y `pickActiveHeading` elige el último que
  cruzó el umbral. Durante el scroll suave de un click la medición se congela hasta `scrollend` (sin
  parpadeo del resaltado). `mousedown` hace `preventDefault` para no robar el caret al editor ni dejar el
  panel abierto por `focus-within`. El auto-scroll del panel hacia la entrada activa es a mano:
  `scrollIntoView` movería también los ancestros `overflow-hidden` del editor.

## Editor: historial de deshacer por sección (sobrevive a remontajes)

`Ctrl+Z`/`Ctrl+Shift+Z` conservan el historial **de cada sección** (nunca uno global que salte entre
secciones) al cambiar de sección, de nota o de vista, aunque el editor se desmonte. Cachés de módulo, una
por renderer, clave `noteId/sectionId`, LRU (`UNDO_HISTORY_LIMIT`): `src/lib/undoHistoryCache.ts` +
`components/Editor/undoHistory.ts`.

Decisión: `.agents/decisions/editor-undo-history-snapshot.md`.

### Modo markdown

- El `<Editor key={nota-sección}>` se recrea a propósito en cada cambio, así que el historial se saca por
  fuera: prop opt-in `persistHistory` (solo `NoteEditor`). Al desmontar, tras el `contentSave.flush()`,
  `snapshotEditorHistory` lo guarda; al montar, `restoreEditorHistory` lo repone con `view.updateState`
  (no emite `update`, no guarda) y solo si el editor nuevo no tiene historial propio (StrictMode). Código en
  `src/lib/editorHistory.ts`, tests en `tests/lib/editorHistory.test.ts` y `editorHistoryTiptap.test.ts`.
- **No se guarda el `EditorState`:** cada instancia TipTap crea su propio `Schema` y ProseMirror compara
  tipos por identidad. El snapshot es JSON sin esquema (doc, base y pasos de undo/redo) y se reproduce con
  el esquema nuevo, comprobando que el doc resultante es exactamente el del snapshot.
- **Validación por contenido:** solo se restaura si el doc del snapshot es igual al que el editor nuevo
  parseó del store, o si el `content` del store es el markdown que el editor serializó al desmontarse. Si
  algo lo cambió mientras tanto (sync, CLI, agente, otra ventana, Modo texto) se **descarta**: Ctrl+Z no debe
  revertir (y guardar) un cambio externo, misma regla que `replaceDocKeepingSelection`. La selección es la
  del editor nuevo.

### Modo texto

Las pilas (`RawUndoHistory`) viven en la caché, no en refs de `NoteEditor`. Cada historial guarda el buffer
en el que acaba y **solo aplica mientras el buffer sigue siéndolo**: una sección cambiada mientras no
estabas deja su historial inerte (no se borra: otro panel puede estar usándolo). Una actualización externa
solo lo borra si es la de ese buffer (`isRawHistoryOf`). Insertar imágenes también es un nivel de undo.

### Invalidación

Una suscripción al store poda las entradas de notas o secciones borradas y de notas cifradas sin contraseña
de sesión. Va síncrona con el `set`, **antes** de que React desmonte los editores; por eso el snapshot al
desmontar comprueba `canKeepUndoHistory` (si no, una nota recién bloqueada o borrada volvería a la caché).

### Paneles con la misma sección

- *Markdown:* cada `Editor` tiene su historial vivo; la caché solo lo guarda entre montajes. El primero en
  montar se lleva la entrada; al desmontarse, gana el último.
- *Modo texto:* el historial es **uno solo, compartido en vivo** por los paneles. Lo que escribe el panel 1
  llega al 2 como actualización externa, que no lo borra (el historial acaba en el buffer del panel 1), y
  Ctrl+Z sigue funcionando en el 1. Cuando el 2 muestra ese mismo texto, también puede deshacer con él.

## Historial de versiones: restaurar una sección (`lib/sectionRestore.ts`)

Panel `src/components/VersionHistory/` (NoteFlow Cloud; servidor y modelo de datos en
`.agents/context/cloud/versions.md` § "Historial de versiones", UX en la skill `noteflow-features`). Se abre
desde el `⋯` del editor y el menú del tab, solo si `canShowHistory`: ventana principal, no `standalone`, y
nota no vinculada, sin contraseña y no `localOnly`. Lógica pura en `src/lib/versionHistory.ts` (tests en
`tests/lib/versionHistory.test.ts`).

### Restore this version

Escribe por el camino **normal** (`updateSection` → disco → subida del motor de sync), nunca por un IPC
propio. Pasos:

1. Vuelca lo pendiente (`flushPendingEdits` + `settleNoteWrites`) y lee el texto de la sección.
2. Lo guarda en el historial (`cloudSnapshotVersion`).
3. Vuelve a volcar y compara: si cambió, captura una vez más; si sigue cambiando o la captura falló, **no
   sustituye en silencio**: diálogo con *Restore as new section* o *Replace anyway* (`planRestoreAfterSnapshot`).
4. `markForcedRestore` + `updateSection`, **sin ningún `await`** entre la comparación y la escritura.

### Marca de restauración forzada

Sin ella el editor abierto trataría la escritura como un cambio externo (`lib/externalContentSync`), que se
aplica sin paso de undo o se fusiona en tres vías con una edición en vuelo. Con la marca, el editor de esa
sección (`Editor.tsx` o `NoteEditor.tsx` en modo texto) la toma como **sustitución exacta**: descarta su
guardado pendiente y su outbox, la adopta como base, la aplica como un paso propio de Ctrl+Z y no la vuelve
a guardar normalizada. Cada editor la aplica como mucho una vez y caduca a los `FORCED_RESTORE_TTL_MS`.
Tests en `tests/lib/sectionRestore.test.ts`.

La marca es por ventana y no cruza: un sticky o una ventana de sección con una edición en vuelo de esa
sección la **fusionarían**. Por eso el panel solo existe en la ventana principal.

### Restore as new section

`duplicateSection` crea una sección nueva justo detrás de la original con el texto de la versión
(`restoredSectionName`); no toca la original, así que no captura. El historial va atado al relPath: al
renombrar la nota (su carpeta) el panel deja de ver las versiones anteriores.

## Relaciones sección↔sección (slash command + cerebro)

Enlaces que el usuario crea inline con `/` → «Link section» → buscador: un enlace a otra sección de
cualquier nota. Click navega y aparece como arista en el cerebro **aunque la IA esté apagada**.

- **Fuente única de verdad = inline en el markdown:** `[Nombre](noteflow://<noteId>/<sectionId>)`. No toca
  el frontmatter ni los tres espejos del formato: es texto plano, sincroniza y se degrada a un link inocuo
  en editores externos, CLI y móvil. Helpers en `src/lib/sectionRelations.ts`.
- **Dos aspectos por enlace, en su título Markdown:** sin título = discreto (texto subrayado en el color de
  la pestaña destino, con flechita; el de los enlaces nuevos); `"card"` = tarjeta (barra con el avance de
  las tareas, «Nota › Sección», extracto y estadísticas). Otro título se conserva y se pinta discreto.
  Motivo y descartes: `.agents/decisions/editor-section-link-view-title.md`. Todo lector de la relación
  (`RELATION_LINK_RE`, `RELATION_RE` de `markdownInline.ts`, `docs/scripts/publish-note.mjs`) lee el título
  aparte: el id de sección es perezoso. Una versión sin esto mete ` "card"` en el id (enlace roto) pero lo
  reescribe igual, así que no se pierde.
- **Round-trip md↔html** (`src/lib/markdownHtml.ts`): el link `noteflow://` se convierte en
  `<span data-type="section-relation">` (título en `data-view`) **antes** del regex genérico de links, y
  vuelve en `inlineElToMd`. Las vistas previas estáticas (vista de nota, hover card, kanban…) pintan ese
  span siempre discreto y en el acento: allí no se resuelve el color de la sección ni existe la tarjeta.
- **Editor:** nodo inline atom `SectionRelation.ts` (atributo `view`) con NodeView que lee nombre y color
  en vivo y marca el enlace roto si el destino no existe. La tarjeta sigue siendo un nodo inline: se pinta
  como bloque y, a mitad de frase, parte el párrafo visualmente. Su extracto quita `data-type="taskItem"` a
  las tareas estáticas, porque vive dentro del DOM del editor y `TaskRowHover` las tomaría por tareas del
  documento. El discreto muestra la vista previa al pasar el ratón; la tarjeta no (ya lo es). El slash usa
  `@tiptap/suggestion` (`SlashCommands.ts`, desactivado en bloques de código). Solo en modo markdown.
- **Menú del clic derecho** (`SectionRelationMenu.tsx`): abrir, «Ver como» discreto/tarjeta, copiar el
  markdown del enlace y quitarlo (queda su nombre como texto). Funciona como el de las tablas: el foco se
  queda en el editor y las teclas se leen en captura. Cambiar de aspecto es un paso normal de deshacer.
- **Navegación:** `notesStore.navigateToSection(noteId, sectionId)` encapsula el patrón
  pending + `request-section` (el mismo de vistas generales y cerebro).
- **Cerebro:** `useBrainGraph` deriva `relationEdges` del contenido de las secciones visibles, sin depender
  del índice IA. Se pintan con el estilo tenue de las aristas de contenido pero **siempre visibles**: no se
  ocultan con `showContentEdges` (en 3D, un flag por segmento en `brainBuffers.ts`; en 2D, mismo trazado sin
  mirar el toggle). Endpoints `s:<sectionId>`, o `n:<noteId>` si la nota colapsa o la sección no existe. Todo
  en el renderer, sin IPC.
