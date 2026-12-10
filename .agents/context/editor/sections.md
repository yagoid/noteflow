# Editor: secciones (mapa, pestañas, índice, deshacer, relaciones)

- [Editor: mapa de secciones (pestañas que bajan de fila)](#editor-mapa-de-secciones-pestañas-que-bajan-de-fila)
- [Editor: menú contextual de los tabs de sección](#editor-menú-contextual-de-los-tabs-de-sección)
- [Editor: índice flotante (table of contents)](#editor-índice-flotante-table-of-contents)
- [Editor: historial de deshacer por sección (sobrevive a remontajes)](#editor-historial-de-deshacer-por-sección-sobrevive-a-remontajes)
- [Historial de versiones: restaurar una sección (`lib/sectionRestore.ts`)](#historial-de-versiones-restaurar-una-sección-libsectionrestorets)
- [Relaciones sección↔sección (slash command + cerebro)](#relaciones-secciónsección-slash-command--cerebro)

## Editor: mapa de secciones (pestañas que bajan de fila)
Las pestañas de sección del editor no son una tira con scroll horizontal: son un **mapa de secciones**
(`Editor/SectionMap.tsx`, lógica pura en `src/lib/sectionMap.ts` con test en `tests/lib/sectionMap.test.ts`,
estilos `.section-map*` en `index.css`). Un único bloque `flex-wrap` (juntas de 4 px, `border-radius: 8px` +
`overflow: hidden`, así que solo se redondean las esquinas exteriores) que baja de fila como los
salientes de un archivador; las juntas dejan ver `--bg-editor` (la fila ya no tiene banda de fondo
propia). Lo usan los paneles del editor y la ventana de sección (`SectionWindowApp` monta
`NoteEditor`); **no** es `Sidebar/SectionTabsRow.tsx` (la fila con scroll de celdas `SectionCell` del
sidebar, del peek de grupo y de las tarjetas de las vistas generales, con su propia `.section-tabs-scroll`) ni el mapa de las filas de nota del sidebar
(`Sidebar/NoteSectionMap.tsx`, que imita su aspecto en pequeño y reutiliza `.section-map-corner` y
`resolveSectionInk`; ver "Sidebar: item de nota"). La **vista de nota** es el mismo bloque con la vista
previa dentro y comparte piezas con él (`.section-map-corner`, más grande allí, `.section-map-drop`,
`reorderDropSide`, `resolveSectionInk`): si cambias una, revisa también "Vista de nota (note overview)". Decisiones a
respetar si se toca:
- **Filas justificadas:** inactivas `flex: 1 1 auto`, activa `flex-grow: 2.6` → cada fila llena el
  ancho y el mapa es un rectángulo. Al cambiar de sección `flex-grow` transiciona 450 ms (color/fondo
  250 ms, `max-width` de la etiqueta 450 ms, el chevron entra con retraso); con
  `prefers-reduced-motion` no hay transiciones. El `+` es la última celda (`flex: 0 0 32px`, una sola
  instancia); las acciones (vista general, favorito, `⋯`) van fuera del bloque alineadas con la
  primera fila.
- **Filas forzadas, no decididas por el navegador a mitad de animación.** El salto de línea de
  `flex-wrap` se decide con el tamaño *base* (no con `flex-grow`), y la base de una pestaña cambia al
  ganar/perder la activa (`max-width` del sizer 150→340, del chevron 0→24, `padding-right` 12→2). Si
  el navegador repartiera las filas con los anchos a medio animar, una pestaña o el `+` subirían de
  fila un instante y volverían a bajar. Por eso, una vez medido, el componente calcula las filas con
  los **anchos finales** de la capa de medida (`wrapRows()`, el mismo voraz con holgura que
  `countRows`) sobre los elementos visibles en orden (pestañas mostradas + pill `+N more`/`Show less` +
  `+`) y **fuerza los cortes**: tras el último elemento de cada fila un `.section-map-break`
  (`flex: 0 0 100%`, 4 px de alto: es la junta entre filas, por eso el bloque `.has-rows` lleva
  `row-gap: 0`). Los cortes van **en el mismo contenedor** y solo se añaden/quitan (clave = el
  elemento al que siguen): las pestañas nunca cambian de padre ni se mueven en el DOM, así que no
  se remontan al cambiar de fila (conservan su transición, el foco y el nodo bajo un doble clic);
  filas como contenedores separados sí las remontarían. Sin medida (ancho 0, o una lista de
  secciones que aún no se ha re-medido) no hay cortes y el bloque envuelve solo con `gap` 4 px.
  **Invariante CSS:** dentro de una fila forzada el navegador aún podría partir si la suma de bases
  a mitad de transición superase la final, así que todo lo que alimenta la base solo puede estar
  **por debajo** de su valor final mientras anima: `max-width` del sizer y del chevron animan al
  *pasar a* activa y caen de golpe al dejar de serlo; el `padding-right` vuelve a 12 px animado al
  perderla y, al ganarla, baja a 2 px con la misma curva/duración/retraso que el chevron (−10 px
  frente a +24 px: la suma solo crece). Coste: una antigua activa con título >150 px estrecha su
  base de golpe (el reparto de `flex-grow` sí sigue animado). Si se añade otra propiedad animada que
  cambie la base, respetar esto.
- **Ancho de la etiqueta por un "sizer" invisible**, no por el texto: un `<span>` oculto con
  `max-width` 150 px (340 px la activa) fija la base flex y el texto visible va `absolute` encima de
  toda la caja con elipsis. Así el texto usa todo el sitio que le da la fila justificada y el **hover
  no cambia la base** (si ensanchara la pestaña, la fila se re-partiría bajo el cursor y podría
  oscilar). El hover solo aclara el fondo y agranda la "esquina doblada".
- **Color:** `resolveGroupColor(nombre)` → `--sm-color` por pestaña (var del tema o hex). Inactivas:
  fondo `--text / 0.06` y un triángulo de 7 px (11 px en hover) en la esquina sup-dcha con el color;
  activa: fondo sólido del color. Su **tinta** (`--sm-ink`) la elige `resolveSectionInk()`
  (`lib/sectionInk.ts`, compartida con la vista de nota): lee del
  `getComputedStyle` de `<html>` el RGB del color (o parsea el hex) y de `--bg-0`/`--text`, y se queda
  con el de más contraste WCAG (`pickReadableInk`, empate → `--bg-0`). En temas oscuros sale `--bg-0`
  (tinta oscura) salvo colores muy oscuros; en claros depende del color (p. ej. ámbar de NoteFlow Light
  → `--text`). Se recalcula al cambiar tema/acento (suscripción a `themeStore`). Secciones
  ocultas a la IA: `EyeOff`, fondo más tenue y esquina gris (en la activa, color mezclado al 72 % con
  `--bg-editor`, también en el cálculo de contraste).
- **Tope de 3 filas** (`SECTION_MAP_MAX_ROWS`): el resto se pliega en una celda `+N more`; pulsarla
  despliega el bloque entero, con `Show less` al final para replegar. Estado `expanded` por instancia
  (el editor monta el mapa con `key={note.id}`, así que se repliega al cambiar de nota) y sin
  persistir. **Medición sin bucles:** una **capa invisible** (`.section-map-measure`, `width:0` +
  `overflow:hidden` con un hijo `width: max-content` sin wrap ni transiciones) pinta todas las pestañas a su ancho
  natural en su estado final, más `+N more` (con N = total, el más ancho posible), `Show less` y `+`.
  En un `useLayoutEffect` (antes de pintar: sin parpadeo, y una activa nueva nunca se pinta con las
  filas de la anterior) se guardan sus anchos y el del bloque (estado `metrics`), y en el render
  `planSectionMap()` **simula** el salto de línea de `flex-wrap` (voraz, con 0.5 px de holgura para
  errar hacia "no cabe": a lo sumo se pliega una pestaña de más, nunca sale una 4.ª fila) y
  `wrapRows()` da los cortes forzados (ver arriba). La capa no
  depende del plan y el ancho del bloque viene del padre, así que medir no realimenta. Un
  `ResizeObserver` re-mide al redimensionar, **también síncrono** (`flushSync` en su callback, que
  corre antes de pintar): una actualización diferida pintaría un frame con los cortes del ancho
  anterior y, al estrechar el panel, una fila forzada que ya no cabe mandaría su último elemento a
  una línea propia (fila extra de un frame). Observa la capa (fuentes que cargan tarde) y una
  **sonda de ancho** (`.section-map-width-probe`, absoluta `left:0; right:0; height:0`), no el
  bloque: el re-render síncrono cambia la altura del bloque (los cortes) y observarlo provocaría el
  aviso "ResizeObserver loop". El `useLayoutEffect` re-mide solo con cambios que afectan al ancho
  (firma id+nombre+`aiHidden`, sección activa, renombrado, idioma), no al teclear. El mismo plan (con `maxRows: 2` y **sin** `addWidth`:
  opcional, sin pestaña `+` no se añade ningún elemento, ni siquiera de ancho 0, que costaría una junta)
  lo usa el mapa abierto de la fila del sidebar (ver "Sidebar: item de nota" → `open`).
- **Secciones fijadas:** la activa y la que se está renombrando nunca quedan plegadas
  (`visibleSectionIndices(total, pinned, count)`): si caen entre las ocultas ocupan los últimos huecos
  visibles — **solo visualmente**, el orden de los datos no cambia. Sin esto, renombrar desde el menú
  una pestaña cerca del tope (el input es más ancho) la plegaría y desmontaría el input.
- **Equilibrado de la última fila: no implementado.** Los cortes forzados replican el reparto voraz
  del navegador; la última fila puede quedar con 1–2 pestañas estiradas. Equilibrarla bastaría con
  cambiar el reparto de `wrapRows` (los cortes ya existen), pero movería pestañas de fila al cambiar
  de activa más a menudo.
- **Arrastrar para reordenar** (estado local del mapa): el id va en una ref y el "hueco" visual
  (`is-dragging`: fondo muy tenue, contenido invisible) se pone un frame después, para que la imagen
  de arrastre se capture de la pestaña tal cual. El destino es una barra `--accent` de 4 px **en la
  junta** del lado donde caerá (`moveSectionInList` deja la arrastrada *después* del destino si viene
  de la izquierda y *antes* si viene de la derecha); si esa junta es el borde del bloque (que
  `overflow:hidden` recortaría) la barra va dentro de la pestaña. El bloque entero acepta el `dragover`
  (juntas, `+` y pills incluidas: el cursor no parpadea a "no soltar") y el `drop` confirma el último
  destino. **Un mapa plegado se despliega al empezar el arrastre** (un frame después del `dragstart`,
como el hueco): así el orden visual coincide con el de los datos (no hay activa adelantada cuya
junta no corresponda a su posición real), toda sección es destino y soltar no puede mandar la
pestaña a la zona plegada sin verse. Tras una soltada que reordena se queda desplegado (se ve dónde
cayó); si el arrastre se cancela se vuelve a plegar. El test de borde usa `getBoundingClientRect`
con 1.5 px de tolerancia (`offset*` redondean). Red de seguridad: `dragend` (capture) y
  `drop` (**bubble**: en capture correría antes del `onDrop` del bloque y borraría el arrastre que va
  a confirmar) en `window` limpian un arrastre que acabe fuera o cuyo tab origen se desmonte.
- **Chevron de la activa** (`margin-left:auto`): abre el mismo `NoteContextMenu` del click derecho,
  anclado bajo la pestaña; si ya está abierto para esa sección lo cierra (hace `stopPropagation`: el
  listener de `click` en `window` del menú lo cerraría y el propio click lo reabriría).
- **Renombrar inline** (doble clic): el input vive dentro de la pestaña, con fondo del color al 18 % y
  anillo interior de 1.5 px (`color-mix` con `--sm-color`, vale para var o hex); la pestaña deja de ser
  `draggable` mientras tanto (seleccionar texto con el ratón no debe arrastrarla).

## Editor: menú contextual de los tabs de sección
El click derecho en un tab (`NoteEditor.tsx`, estado `tabMenu`) abre el **`NoteContextMenu`
compartido** en modo sección (`sectionId` del tab, en `e.clientX/Y`) — el mismo del sidebar y las
vistas —, no un menú propio. (Antes era una franja desplegable bajo la tira con el nombre editable;
se eliminó junto con `SectionNameField`.) Decisiones:
- **`sectionActions`** (prop opcional de `NoteContextMenu`): el editor resuelve él mismo las acciones
  que dependen de su estado vivo — `rename` (activa el **renombrado inline del tab**, `renamingId`; solo
  se ofrece `Rename section` cuando hay `sectionActions`), `duplicate` (`handleDuplicateSection`:
  hace `flush` del buffer raw antes de duplicar y deja la copia activa **en ese panel**) y `delete`
  (`handleDeleteSection`: confirmación + toast de **Undo**). Sin la prop, el menú usa sus defaults
  (`duplicateSection` + `navigateToSection`, borrado sin undo). `standalone` (ventana de sección)
  oculta `Note overview` y `Open (section) alongside`, que necesitan el shell principal.
- **Escape:** el contenedor del panel hace `stopPropagation` en `onKeyDown` (salvo los atajos de
  atrás/adelante y Esc con otro overlay abierto: ver "Historial de navegación" → «Desde el editor»;
  con el menú de pestaña abierto, Esc nunca sale), así que el listener de
  `window` del menú no ve el Escape con el foco aún dentro del panel (el tab clicado o el editor): el
  `onKeyDown` del contenedor cierra `tabMenu` él mismo. Por lo mismo el menú se renderiza **fuera**
  del contenedor (junto a los modales).
- **Foco al cerrar** (`closeTabMenu`): en el siguiente frame, si el foco quedó "varado" (en `body` —
  la opción clicada se desmonta — o en una pestaña del mapa, p. ej. su chevron) vuelve al editor (TipTap o textarea raw); si
  algo se lo llevó (un modal, el título…) se respeta.
- **`Rename section` y el foco:** mientras el **input de renombrado** está montado (`renameRef.current`),
  `closeTabMenu` no devuelve el foco. El input se enfoca a sí mismo en un `setTimeout(0)`, así que en
  el frame de `closeTabMenu` el foco aún está en `body` (parece "varado"); y el `commands.focus()` de
  TipTap se difiere a su vez un frame, de modo que le robaría el foco al input ya enfocado → su
  `onBlur` guardaría y cerraría el renombrado (y lo tecleado iría al cuerpo de la nota).
- **Fin del renombrado inline:** Enter / ✓ / blur guardan y Esc cancela; todos devuelven el foco al
  cuerpo (`focusEditorBody`: TipTap o textarea raw). `renameOpenRef` hace que solo el primero cuente:
  el `onBlur` del input aún puede dispararse con el borrador al desmontarse o al irse el foco al editor,
  y no debe guardar tras un Esc ni guardar dos veces. Toda entrada al renombrado (doble clic, menú,
  `+`, `Ctrl+T`) pasa por `openRename` y toda salida (guardar, cancelar, cambio de nota, sección
  activa borrada) por `closeRename`, que mantienen la ref en sintonía con `renamingId`: no usar
  `setRenamingId` a pelo (una sección nueva no podría guardar su nombre). Cambio de nota o sección
  activa borrada con el input abierto **descartan** el borrador (con ratón no pasa: el click fuera
  hace blur y guarda antes del cambio).
- No se abre sobre el **input de renombrado** de un tab: el nombre aún no está guardado y los colores
  van por nombre de sección.
- El input de renombrado inline lleva `OWN_KEYS_PROPS` (`data-own-keys`, `src/lib/keyScope.ts`): los
  atajos globales de `App.tsx`/`SectionWindowApp.tsx` y el `Ctrl+Tab` de `NoteEditor` son listeners de
  `window` en **capture** (ven la tecla antes que el campo) y salen con `ownsKeys(e.target)`.
  Reutilizable para cualquier campo que deba "quedarse" sus teclas.
- **`F2` = renombrar lo seleccionado** (sin listener central: cada elemento renombrable atiende su
  propio `onKeyDown` y reutiliza su flujo de renombrado inline existente). Quién lo atiende, de dentro
  afuera: la **pestaña** del mapa con el foco (`SectionMap`, esa sección), luego el `onKeyDown` del
  contenedor del panel (`NoteEditor`: la **sección activa**, también desde TipTap o el textarea raw —F2 no
  escribe nada—; no desde el título u otro input del panel ni con `ownsKeys`), y un listener de `window`
  en burbuja del panel activo solo para el foco en `<body>`. Todos pasan por `renameSectionNow` (no con
  un renombrado ya abierto, nota vinculada ni nota cifrada bloqueada) y solo hacen `preventDefault` si
  abrieron algo; los internos lo hacen y el de fuera mira `e.defaultPrevented`, así no hay doble disparo
  (tampoco con el `F2` de las tarjetas de la vista de nota). Fuera del editor: **tag de sección del
  sidebar** (`SectionCell` `onRename` → `openAtSection(…, rename: true)`: el `noteflow:request-section`
  lleva `rename` y el editor abre el renombrado al llegar, o en cuanto monta la otra nota vía
  `pendingRenameRef`); **fila de nota** (solo la fila, no sus celdas: marca `newlyCreatedNoteId` —el flag
  que enfoca y selecciona el título— y la abre en el editor si no es la que está en pantalla);
  **cabeceras de grupo/carpeta** del sidebar y del raíl de la vista de contenido; **plantillas**
  (Ajustes → Plantillas). Listado en Ajustes → Atajos (`renameSelected`).

## Editor: índice flotante (table of contents)
Índice estilo Notion de los **H1–H3** de la sección abierta, en el borde derecho del área de scroll
del editor rich. Piezas: `lib/tocUtils.ts` (lógica pura con tests en `tests/lib/tocUtils.test.ts`:
`buildTocItems`, `pickActiveHeading`, `pickIndicatorDashes`, `activeDashIndex`, constantes de tamaño),
`Editor/useEditorToc.ts` (`readTocItems(doc)` + hook `useTocItems`) y `Editor/EditorToc.tsx` (UI).
- **Dos estados.** En reposo solo se ve un **indicador**: una columna de rayitas (una por encabezado,
  16/11/7 px según el nivel relativo; la del activo en `bg-text`, el resto `text-muted/50`). Hover
  (retardo de apertura 90 ms para no saltar al ir hacia el scrollbar) o foco de teclado
  (`focus-within`) despliega un **panel de 272 px que se superpone al texto** (`bg-surface-1`,
  borde y sombra; transición de opacidad + desplazamiento); se recoge al salir con 160 ms de retardo
  (sin parpadeo al pasar del indicador al panel, que lo tapa). Escape devuelve el foco al editor. El
  indicador es un `button` con `aria-expanded`/`aria-controls`; el `nav` lleva `aria-label`.
- **Panel:** entradas con jerarquía tipográfica por nivel absoluto (14/13/12 px, H1 `font-medium`) y
  sangría por nivel relativo; el **activo va en negrita** (`text-text`), no con el color de acento;
  truncado con elipsis + `title`. Scroll interno propio si es largo.
- **Muchos encabezados:** como máximo `TOC_MAX_DASHES` (40) rayitas — se descartan primero H3, luego
  H2, y si los de nivel superior aún no caben se muestrean uniformemente; la rayita activa es la del
  encabezado activo o la anterior más cercana mostrada. El hueco entre rayitas se compacta (7→4 px)
  a partir de 20.
- **Opt-in por prop** `showToc` de `Editor` (default `false`): solo `NoteEditor` lo pasa (desde el
  ajuste), así sale en el editor principal, en cada panel del split y en la ventana de sección
  (`SectionWindowApp` monta `NoteEditor`), y **no** en stickies (`StickyApp` usa `Editor` sin la prop).
  En modo texto (`isRawMode`) no existe (`NoteEditor` renderiza el textarea en vez de `Editor`).
- **Ajuste** Settings → Editor → "Table of contents" (switch), **activado por defecto**. Vive en
  `editorSettingsStore.showToc` y se **sincroniza** en `ui-settings.json` (`editor.showToc`, saneado en
  `electron/uiSettings.ts` **y en su espejo de noteflow-mobile**) como sus vecinos; sin clave legacy
  en localStorage (nació con el fichero sincronizado): ausente = mostrado.
- **Extracción:** `doc.descendants` sin bajar a textblocks (barato en notas grandes); vacíos y
  niveles fuera de 1–3 se descartan; la sangría es relativa al nivel más alto presente (una sección
  solo con H2/H3 empieza sin sangría). Se recalcula en cualquier transacción con `docChanged`
  (debounce 200 ms) — no en el evento `update`, que la transacción del sync externo (`preventUpdate`) no emite —
  y solo re-renderiza si cambia la firma (`tocSignature`).
- **Reserva de espacio solo para el indicador:** el scroller recibe `.editor-has-toc` y
  `--toc-reserve` (`TOC_RESERVE` = 44 px) e `index.css` lo convierte en `padding-right` del
  `.ProseMirror` vía la var `--pm-pad-r` (y `--pm-bleed-r: 0`, para que los tableros kanban a sangre
  tampoco pasen por debajo) — en reposo nada pasa bajo las rayitas; el panel desplegado sí tapa, a
  propósito. En **Readable** el `padding-left` (`--pm-pad-l`) crece hasta el mismo valor (`clamp(1.5rem, 100cqw - reserve - col,
  reserve)`) para que la columna siga centrada; las acciones de tarea siguen saliendo al margen
  derecho pero su borde derecho se acota contra `--toc-reserve` en vez del borde del editor. Bajo
  **420 px** de ancho del scroller (`TOC_MIN_EDITOR_WIDTH`, `ResizeObserver`; paneles muy estrechos)
  se oculta: el panel taparía casi todo. Sin encabezados tampoco se muestra.
- **Posición:** `absolute` dentro de un wrapper `relative` que envuelve al scroller (hermano, no hijo:
  no se mueve con el scroll), a 10 px del borde (libra el scrollbar). Solo tokens del tema.
- **Activo y salto:** en cada scroll (rAF) se miden los `view.nodeDOM(pos)` de los encabezados y
  `pickActiveHeading` elige el último cuyo top cruzó 64 px desde arriba (al fondo del scroll, el
  último visible). Click → `scroller.scrollTo({ behavior: 'smooth' })` dejando el heading a 16 px del
  borde; durante ese scroll programático la medición se congela hasta `scrollend` (sin parpadeo del
  resaltado). El panel sigue abierto mientras el ratón esté encima. `mousedown` hace
  `preventDefault` (entradas e indicador) para no robar el foco/caret al editor ni dejar el panel
  abierto por `focus-within` tras un click. El auto-scroll del panel hacia la entrada activa se hace a
  mano (`scrollIntoView` scrollearía también los ancestros `overflow-hidden` del editor).

## Editor: historial de deshacer por sección (sobrevive a remontajes)
`Ctrl+Z`/`Ctrl+Shift+Z` conservan el historial **de cada sección** (nunca uno global que salte entre
secciones) al cambiar de sección, de nota o de vista (contenido, cerebro, overview…), aunque el editor
se desmonte. Cachés a nivel de módulo, una por renderer (la ventana de sección tiene la suya), clave
`noteId/sectionId`, LRU de 30 (`UNDO_HISTORY_LIMIT`): `src/lib/undoHistoryCache.ts` (puro, tests en
`tests/lib/undoHistoryCache.test.ts`) + singletons y poda en `components/Editor/undoHistory.ts`.
- **Modo markdown:** el `<Editor key={nota-sección}>` se recrea a propósito en cada cambio (estado
  limpio), así que el historial se **saca por fuera**: prop opt-in `persistHistory` (solo `NoteEditor`;
  sticky no). Al desmontar (tras el `contentSave.flush()`) `snapshotEditorHistory` lo guarda; al montar,
  `restoreEditorHistory` lo repone con `view.updateState` (no emite `update` → no guarda) y solo si el
  editor nuevo no tiene historial propio (StrictMode). `src/lib/editorHistory.ts`, tests en
  `tests/lib/editorHistory.test.ts` (ProseMirror pelado) y `editorHistoryTiptap.test.ts` (TipTap real).
  - **No se guarda el `EditorState`:** cada instancia TipTap crea **su propio `Schema`** y ProseMirror
    compara tipos de nodo/marca por identidad (`doc.eq` entre esquemas siempre es falso, y los pasos del
    historial viejo meterían nodos del esquema viejo); además el esquema retiene el editor destruido. El
    snapshot es JSON sin esquema: doc final, doc anterior al nivel de undo más antiguo (`base`) y los
    pasos de cada nivel de undo (los pasos de cada `undo` invertidos) y de redo. Restaurar = reproducir
    sobre `base` con el esquema nuevo (un estado con **solo** el plugin de history, cada nivel con
    `closeHistory`), reproducir los redo y deshacerlos, comprobar que el doc resultante es **exactamente**
    el del snapshot y `reconfigure` con los plugins del editor nuevo (el campo de history se conserva:
    su `PluginKey` es de módulo; el resto se inicializa limpio).
  - **Validación por contenido:** solo se restaura si el doc del snapshot es igual al que el editor
    nuevo parseó del store, o si el `content` del store es el markdown que el editor serializó al
    desmontarse (mismo guardado → nada que guardar). Si no (sync, CLI, agente, otra ventana o el Modo
    texto lo cambiaron mientras tanto) se **descarta**: Ctrl+Z no debe revertir (y guardar) un cambio
    externo — misma regla que `replaceDocKeepingSelection`. La selección es la del editor nuevo
    (inicio), no la del snapshot.
- **Modo texto:** las pilas (`RawUndoHistory`: undo/redo/`lastPush`/`content`) viven en la caché en
  vez de en refs de `NoteEditor` (`recordRawEdit`/`undoRaw`/`redoRaw`). `content` = el buffer en el que
  acaban: **solo aplican mientras el buffer sigue siéndolo** (lo comprueban las tres funciones), así que
  una sección cambiada mientras no estabas deja su historial inerte (no se borra al volver: otro panel
  puede estar usándolo). Una actualización externa aplicada o fusionada en un panel solo lo borra si es
  **el de ese buffer** (`isRawHistoryOf(historial, rawContent)`). Insertar imágenes también es un nivel
  de undo; tras un undo/redo la siguiente edición abre nivel nuevo y vacía el redo.
- **Invalidación (texto en claro):** una suscripción al store poda las entradas de notas o secciones
  borradas y de notas cifradas sin contraseña de sesión (bloquear/cifrar dejan `sections: []`). Va
  síncrona con el `set`, **antes** de que React desmonte los editores, por eso el snapshot al desmontar
  comprueba `canKeepUndoHistory` (si no, una nota recién bloqueada o borrada volvería a la caché).
- **Paneles con la misma sección:**
  - *Markdown:* cada `Editor` tiene su historial vivo; la caché solo lo guarda entre montajes. El primero
    en montar se lleva la entrada (`take`); al desmontarse, gana el último.
  - *Modo texto:* el historial de la sección es **uno solo, compartido en vivo** por los paneles que la
    tengan abierta (misma entrada de la caché). Lo que escribe el panel 1 llega al panel 2 como
    actualización externa (`apply`): el panel 2 **no** lo borra (el historial acaba en el buffer del
    panel 1, no en el suyo) y Ctrl+Z sigue funcionando en el panel 1. Cuando el panel 2 ya muestra ese
    mismo texto, también puede deshacer con él (y su edición pasa a ser la del historial).

## Historial de versiones: restaurar una sección (`lib/sectionRestore.ts`)
Panel `src/components/VersionHistory/` (NoteFlow Cloud; servidor y modelo de datos en
`.agents/context/cloud/overview.md` § 4 "Historial de versiones", UX en la skill `noteflow-features`). Se abre desde el
`⋯` del editor (sección activa) y desde el menú contextual del tab (`sectionActions.history` de
`NoteContextMenu`), solo si `canShowHistory` (`NoteEditor.tsx`): ventana **principal** y no
`standalone`, y nota no vinculada, sin contraseña y no `localOnly`. Lógica pura en
`src/lib/versionHistory.ts` (días, diff por líneas, `decideHistoryPanelState`,
`planRestoreAfterSnapshot`; tests en `tests/lib/versionHistory.test.ts`).
- **"Restore this version"** escribe por el camino **normal** (`updateSection` del store → disco → la
  subida condicionada del motor de sync, como cualquier edición), nunca por un IPC propio. Pasos:
  1. vuelca lo pendiente (`flushPendingEdits` + `settleNoteWrites(noteId)`) y lee el texto de la
     sección del store;
  2. lo guarda en el historial (`cloudSnapshotVersion` → `cloud:versions-snapshot`, ver `sync.md`);
  3. vuelve a volcar y compara con lo leído: si cambió (otra ventana, el CLI, el agente, un pull),
     captura **una vez más**; si sigue cambiando, o si la captura falló, **no sustituye en silencio**:
     diálogo "The current text couldn't be saved to the history" con *Restore as new section* o
     *Replace anyway* (`planRestoreAfterSnapshot`);
  4. `markForcedRestore` + `updateSection`, **sin ningún `await`** entre la comparación y la escritura.
- **Marca de restauración forzada** (`sectionRestore.ts`, por ventana, estado de módulo): sin ella el
  editor abierto trataría la escritura como un **cambio externo** (`lib/externalContentSync`), que se
  aplica sin paso de undo o se fusiona en tres vías (`mergeContent`, `lib/contentMerge.ts`) con una edición en vuelo. Con la marca,
  el editor de esa sección (modo markdown: `Editor.tsx`; modo texto: `NoteEditor.tsx`) la toma como
  **sustitución exacta**: descarta su guardado pendiente y su outbox, la adopta como base nueva, la
  aplica como **un paso propio de Ctrl+Z** y **no** reescribe encima el markdown normalizado (no la
  vuelve a guardar). Cada editor la aplica como mucho una vez (token por editor) y la marca caduca
  10 s después de la escritura (`FORCED_RESTORE_TTL_MS`): una actualización posterior que traiga el
  mismo texto vuelve a ser externa normal. Tests en `tests/lib/sectionRestore.test.ts`.
- **Limitación de las ventanas sticky / de sección:** la marca no cruza ventanas; las demás reciben la
  restauración como actualización externa normal por la recarga de notas, así que si en ese momento
  tienen una edición en vuelo de esa sección **se fusiona** con ella en vez de sustituirse. Por eso el
  panel solo existe en la ventana principal.
- **"Restore as new section"**: `duplicateSection(noteId, sectionId, name, content)` → sección nueva
  justo detrás de la original, mismo `isRawMode`, nombre "X (version from Nov 15, 13:50)" / "X (versión del 15 nov 13:50)"
  (`restoredSectionName`). No toca la original, así que no hace captura.
- Tras restaurar, aviso breve en el editor (`restoreNotice`). El historial va atado al relPath: al
  renombrar la nota (su carpeta) el panel deja de ver las versiones anteriores.

## Relaciones sección↔sección (slash command + cerebro)
Enlaces explícitos que el usuario crea **inline mientras escribe**: en el editor rich teclea `/` →
menú de comandos → "Link section" → buscador de secciones → inserta una **pill** que enlaza a otra
sección (de cualquier nota/grupo). Click navega; hover muestra el preview estándar; aparece como
arista en el cerebro **aunque la IA esté apagada**.
- **Fuente única de verdad = inline en el markdown** de la sección:
  `[Nombre](noteflow://<noteId>/<sectionId>)`. NO toca el frontmatter ni los tres espejos del
  formato (`noteUtils`/`noteFormat`/`cli`) — es texto plano en el `.md`, así sincroniza, hace
  round-trip y se degrada a un link inocuo en editores externos/CLI/móvil. Helpers en
  `src/lib/sectionRelations.ts` (`buildRelationUrl`, `parseRelationUrl`, `extractSectionRelations`).
- **Round-trip md↔html** (`src/lib/markdownHtml.ts`): `inlineToHtml` convierte el link `noteflow://`
  en `<span data-type="section-relation" data-note-id data-section-id>` **antes** del regex genérico
  de links; `inlineElToMd` lo revierte. Por eso los previews (que usan `htmlFromMarkdown`)
  pinta la pill en los previews sin código extra (estilo por atributo en `index.css`).
- **Editor (`src/components/Editor/`):** `SectionRelation.ts` (nodo inline atom + comando
  `insertSectionRelation`, NodeView React `SectionRelationView.tsx`: nombre en vivo desde el store,
  estado "roto" si el destino no existe, hover vía `previewProps`, click vía
  `notesStore.navigateToSection`). El slash usa **`@tiptap/suggestion`** (dep nueva, JS puro):
  `SlashCommands.ts` (Suggestion `char:'/'`, off en code blocks) + `SlashCommandMenu.tsx` (popup
  comandos) + `SectionLinkPicker.tsx` (overlay buscador). `Editor.tsx` registra ambas extensiones y
  abre el picker con estado local. Solo en modo markdown; en modo texto se ve el markdown literal.
- **Navegación:** `notesStore.navigateToSection(noteId, sectionId)` encapsula el patrón
  pending+`request-section` (reutilizable; mismo que overviews/cerebro).
- **Cerebro (capa de relaciones):** `useBrainGraph` añade `relationEdges` derivado de escanear el
  contenido de las secciones visibles (`extractSectionRelations`) → independiente del índice IA.
  Render con el **mismo estilo tenue** que las aristas de contenido pero **siempre visible**: en 3D
  (`BrainScene`) comparten malla con las de contenido y se distinguen por un flag por segmento
  (`FLAG_CONTENT` de `brainBuffers.ts`): el uniform `uShowContent` apaga solo las de contenido, así
  que no se ocultan con el toggle `showContentEdges`; en
  2D (`BrainCanvas`/`brainCanvasDraw.ts`) van en el mismo trazado punteado que las de contenido, pero sin
  depender de `showContentEdges`; `useForceLayout` las incluye como links de contenido (a la nota de la
  sección: las secciones no se simulan). Endpoints resueltos a `s:<sectionId>` (o `n:<noteId>` si la nota colapsa/sección no
  existe). 100% renderer — sin IPC, sin cambios en `electron/`/`dist-electron/`.
