# Vista de contenido

- [Estructura y estado](#estructura-y-estado)
- [Lugares y filtrado](#lugares-y-filtrado)
- [Anchos de columna](#anchos-de-columna)
- [Columna de lugares](#columna-de-lugares)
- [Orden de la lista](#orden-de-la-lista)
- [Lista por fecha y acordeón](#lista-por-fecha-y-acordeón)
- [Selección y multiselección](#selección-y-multiselección)
- [Vista previa editable](#vista-previa-editable)
- [Teclado y Esc](#teclado-y-esc)

## Estructura y estado

Una sola vista a pantalla completa con cabecera y tres columnas: **lugares** (`PlacesRail`), **notas**
(`NoteTimeline`) y **vista previa editable** (`SectionPreviewPane` + `SectionPaneEditor`), montadas por
`src/components/ContentView/ContentView.tsx`. Lógica pura en `src/lib/contentView.ts` (testeada). Sin IPC
propio.

- **Estado:** `notesStore.contentPlace: ContentPlace | null` (null = cerrada) + `setContentView(place)`.
  `ContentPlace` es un string tipado: `'all' | 'fav' | 'none' | 'g:<groupId>' | 'f:<folderId>'` (helpers
  `groupPlace`/`folderPlace`/`parsePlace`).
- **Entradas:** botón de cuadrícula del sidebar → `'all'`; nombre del grupo en el sidebar, "View group" del
  menú del grupo y clic en un grupo del cerebro → `groupPlace(id)`.
- `App.tsx` la monta **sin `key`** (al revés que la vista de nota): cambiar de lugar conserva la nota elegida
  si sigue en la lista. Es la primera en la prioridad de routing (contenido → cerebro → nota → editor).
- Al abrirla el sidebar pasa a flotante (`.agents/context/views/sidebar.md` § "Modos y persistencia"); `.cv-body`
  es el ancla de contenido del sidebar flotante.

## Lugares y filtrado

- `noteLocation` resuelve grupo/carpeta efectivos con **la misma guarda que `useSidebarGroups`** (grupo
  inexistente → sin grupo; carpeta de otro grupo → raíz).
- `noteShown` aplica un toggle **local** "Show archived" (menú ⋯ de la cabecera, apagado al abrir; no usa el del
  sidebar): sin él se ocultan las notas archivadas y las de grupos archivados, salvo las del grupo archivado
  que es el lugar actual (para que abrirlo desde el cerebro no salga vacío).
- Los contadores de lugares salen del conjunto mostrado, sin la búsqueda. Si el grupo o la carpeta del lugar
  desaparece (borrado o sync) → `'all'` (`placeExists`).

## Anchos de columna

Tiradores (`ColumnHandle`) entre lugares y notas y entre notas y vista previa. Estado
`columnWidths: { rail, preview | null }` en `localStorage` `noteflow:content-view-widths` (`parseColumnWidths`
valida y recorta); `preview: null` = ancho responsive por defecto. Límites en `COLUMN_LIMITS`
(`lib/contentView.ts`): la lista conserva siempre 320 px.

- **El CSS pinta con los mismos topes que los clamps de JS**, sin `ResizeObserver`: los anchos guardados
  llegan como `--cv-rail-w` / `--cv-pv-w` y `index.css` calcula el ancho real con `clamp()`/`min()` sobre
  `cqw` (`.cv-body` es `container-type: inline-size`), incluida la reserva de la mini-vista del sidebar
  flotante. Si cambias un límite, cámbialo en los dos sitios.
- Si falta sitio cede **primero la vista previa** hasta su suelo y **después la columna de lugares**; por
  debajo de eso solo encoge la lista. Lo guardado no se toca al estrechar la ventana: al ensancharla cada
  columna recupera su ancho.
- Arrastre: parte del **ancho pintado** (así no salta), escribe la variable CSS **directamente en el DOM** (sin
  re-render) y guarda al soltar. Un clic sin mover no guarda nada, para que el primer clic de un doble clic no
  fije el ancho; soltar fuera de la ventana termina por `buttons === 0`. Doble clic → ancho por defecto.

## Columna de lugares

All, Favorites, cada grupo con sus carpetas, "+ Group" y Ungrouped; grupos archivados al final (solo con el
toggle o si son el lugar). **No hay botón "+ Folder"**: crear carpeta es "New folder" del menú contextual del
grupo.

- **Edición inline** (`InlineName`): estado `railEdit` de `ContentView` (vive en la vista porque los menús
  contextuales también la abren). Enter o blur con texto crea y selecciona el lugar nuevo; Esc o blur vacío
  cancela; un `doneRef` evita el doble alta por el blur tardío. Grupos nuevos con `NEW_GROUP_COLOR`
  (`lib/tagColors.ts`), el mismo que el sidebar.
- **Menús contextuales compartidos con el sidebar:** `components/GroupContextMenu.tsx` y
  `components/FolderContextMenu.tsx`. Siempre montados con `request | null` y con su `ConfirmModal` de borrar
  dentro (sobrevive al cierre del menú). Las acciones que dependen de la lista (new folder, rename) son
  callbacks: el sidebar abre sus inputs y la vista, `railEdit`. Borrar el lugar actual cae a `'all'`.
- **Destino de soltar:** grupos, carpetas y Ungrouped (`placeMovePatch`; no-op con `alreadyInPlace`), también
  para notas arrastradas desde el sidebar.
- **Reordenar carpetas:** solo entre hermanas del mismo grupo; mientras se arrastra una carpeta los lugares no
  actúan como destino de notas. Al soltar, `moveIdNextTo` → `groupsStore.reorderFolders`, igual que el
  sidebar.

## Orden de la lista

`ContentSort`: `'date'` | `'sidebar'` ("By date" / "In order"; el valor guardado sigue siendo `'sidebar'`), en
`localStorage` `noteflow:content-view-sort`. Se lee en el inicializador de `useState` en cada montaje (la vista
se monta sin `key` y se desmonta al cerrar), así el último orden vuelve al reabrir y tras reiniciar.

- `buildNoteList` devuelve las secciones de la lista y `noteListOrder` las aplana: **ese orden plano** alimenta
  ↑/↓, el rango de Mayús+clic, Ctrl/Cmd+A y `stepNote`. Las búsquedas filtran antes, así una cabecera sin notas
  visibles no se pinta.
- **"In order" reutiliza el modelo del sidebar, no lo reimplementa:** `buildSidebarItems`
  (`lib/sidebarGroups.ts`, el mismo que usan el sidebar y el cerebro) sobre `compareSidebarNotes` con el orden
  manual `noteOrder`; favoritas con `orderFavorites`. En un grupo, sueltas antes que carpetas (como el
  sidebar); en "todo", una sección por grupo con sus carpetas como subcabeceras y "Ungrouped" al final; no lista
  las favoritas aparte.
- La hora en "In order" es la del item del sidebar (`formatNoteDate`), con el día de `useCurrentDay` (ver
  `.agents/context/views/sidebar-note-item.md` § "Rendimiento").
- Al cambiar de orden la nota elegida se mantiene y se trae a la vista; sin ella, la lista vuelve arriba.
- **Reordenar notas** (solo "In order", solo una nota, no la multiselección): al empezar se guarda su contexto
  de orden manual (`noteOrderContext`: `favorites` en Favoritas; si no, `folder:`/`group:`/`ungrouped`) y solo
  aceptan el drop las filas de ese contexto. Al soltar se reescribe el contexto **completo**
  (`contextNoteIds` sobre todas las notas del store, archivadas y ocultas por búsqueda incluidas, así
  conservan su sitio) con `setContextNoteOrder` (`note-order.json`, el mismo orden que el sidebar).

## Lista por fecha y acordeón

- **Por fecha:** `updated` desc en bloques `dateBlock` (today, yesterday, week = desde las 00:00 de hace 6
  días, month = últimos 30 días, older), con aritmética de calendario (DST); una hora futura (reloj de otro
  dispositivo) cuenta como hoy. La hora se formatea en la fila con `formatDate` para seguir el idioma. `now` sale de
  `useCurrentDay` y solo cambia cuando cambia el día, así las filas no se re-renderizan cada minuto.
- La línea de segmentos de la fila es **decorativa**: la fila no lleva `data-note-row`, así que no engorda al
  hover ni despliega. Va tras el título y solo ocupa lo que este deja libre.
- **Acordeón (en los dos órdenes):** **solo la fila elegida** (con la vista previa abierta) monta
  `SectionStack`, sus secciones en columna con el recuento de palabras (solo de esa nota). Con búsqueda,
  `sectionSearchMatch` se calcula solo en la fila desplegada.
- `TimelineRow` es `memo` con props planas; la sección activa solo llega a la fila elegida y los handlers van
  por fachada estable, como `Sidebar.rowHandlers`. `--nsm-ease` se define en `.cv-root` porque las
  transiciones de `.nsm-cell` lo necesitan y aquí no hay `.nsm`.
- **Scroll del acordeón:** al hacer clic en otra nota, la desplegada se pliega y lo de debajo subiría. El clic
  guarda el `top` de la fila clicada y un `useLayoutEffect` corrige `scrollTop` para dejarla bajo el puntero
  (si no, el segundo clic de un doble clic caería en otra fila). Si la lista no puede subir tanto, la
  diferencia la absorbe un hueco vacío antes del primer bloque (`.cv-anchor-gap`, alto por DOM), que se cierra
  al salir de la fila o al pasar la ventana de doble clic (`ANCHOR_GAP_HOLD_MS`). Por eso `.cv-list` lleva
  `overflow-anchor: none`: el anclaje nativo corregiría a la vez.

## Selección y multiselección

- **Una nota + sección, sin autoselección:** lo que se pinta es `reconcileSelection(lista, selection)`
  (derivado, sin effect): se mantiene la nota si sigue listada y si no, **null**; nunca elige una nota sola. Al
  abrir no hay selección y la vista previa está cerrada. Si la nota elegida sale de la lista (búsqueda,
  borrado, sync, cambio de lugar) la selección se limpia y no vuelve aunque reaparezca. Al cambiar de lugar se
  limpian también la multiselección y el menú (ajuste en render, patrón `prevPlace`).
- Clic en celda → esa sección; clic en la fila → primera sección (repetir sobre la elegida no la cambia); doble
  clic / Enter → editor; clic derecho → `NoteContextMenu`. Los clics devuelven el foco a la lista para que las
  flechas sigan funcionando.
- **Multiselección** (`checkedIds` local): Ctrl/Cmd+clic alterna, Mayús+clic marca el rango visible desde el
  ancla, Ctrl/Cmd+A alterna todas las listadas. Las acciones solo actúan sobre las **marcadas que siguen
  listadas** (`checkedNotes`): una búsqueda que estrecha la lista no toca notas ocultas. Barra compartida
  `components/SelectionBar.tsx`. Arrastrar una fila marcada arrastra todas.
- **Trampas del arrastre:** la opacidad se pone en el siguiente frame (si no, también la coge la imagen del
  drag); red de seguridad `dragend`/`drop` en `window` porque la fila de origen puede desmontarse; el root hace
  `stopPropagation` de `dragover`/`drop` para que un drop fallido no llegue al "soltar en el editor → split" de
  `<main>`.

## Vista previa editable

Ruta + sección + `Section n of m · stats · edited …`, con la hora de la **sección** (`sectionEditedDate`, ver
`.agents/context/note-format.md` § "`updated` por sección") + el contenido editable.

- **Solo lectura** donde el editor tampoco podría escribir (nota vinculada no escribible, nota cifrada sin su
  contraseña en esta sesión) y mientras la columna se cierra: `sectionPreviewHtml(md, 40 000)` (ver
  `.agents/context/views/note-overview.md` § "Vista previa") o `<pre>` en Modo texto.
- **Edición** (`SectionPaneEditor.tsx`) con las **mismas piezas y guardados que el editor**, sin API nueva.
  Modo markdown = el `Editor` real con `hideToolbar`, `autoFocus={false}` (elegir con flechas no le quita el
  foco a la lista) y `persistHistory` (el Ctrl+Z de la sección sigue en el editor), guardando con
  `updateSection` como `NoteEditor` (debounce registrado en `pendingEdits`). Modo texto = textarea que guarda
  como el de `NoteEditor` (`resolveExternalContent`, aplazado durante IME), con las imágenes como `[image]`
  (`rawSectionDisplayText` / `rawContentFromDisplay` de `lib/sectionClipboard.ts`); una vinculada de texto
  plano va byte a byte. No acepta archivos ni notas arrastradas (pegaría su ruta o su id).
- **Montaje:** solo con la columna abierta, `key` = nota + sección + modo, así cambiar de sección, cerrar la
  columna o la vista, "Open in the editor" o cambiar de modo **desmonta** el editor y su `flush` escribe lo
  pendiente en la sección a la que pertenece. El editor principal no está montado mientras la vista está
  abierta, así que no hay un editor oculto que reescriba texto viejo.
- **Búsqueda activa:** si la edición hace que la nota deje de coincidir, no sale de la lista: `onEdit` apunta
  `editKeep = { noteId, query }` y `listed` la mantiene mientras sea la elegida y la búsqueda no cambie.
- "Open in the editor" hace `setOpenNoteIds([id])` + `setActiveNote(id)` + `pendingInitialSectionId` y
  `noteflow:request-section` diferido (`setTimeout(0)`). La X cierra la columna y **no** se reabre al cambiar de
  lugar; sí al elegir nota o sección.

## Teclado y Esc

- En la lista: ↑/↓ nota (conserva la sección si es la misma nota), ←/→ sección, Enter abre. Sin nota elegida, ↓
  elige la primera y ↑ la última. En el buscador, el primer Esc lo vacía y ↓ baja a la lista.
- `Esc` (listener de `window` en burbuja) en cascada: menú ⋯ → multiselección → vista previa → cerrar la vista.
  No actúa si al empezar la pulsación había un overlay abierto (`hasOpenOverlay(except = su menú ⋯)`, snapshot
  en captura, como la vista de nota); el snapshot cuenta además `.slash-menu`, cualquier `[role="dialog"]` y una
  sugerencia de IA en el editor de la columna 3, cuyo Esc es suyo.
- **Esc dentro del editor de la columna 3** solo devuelve el foco a la lista. **Trampa:** no se puede usar
  `defaultPrevented`, porque ProseMirror hace `preventDefault` de **todo** Esc (`captureKeyDown`).
- **Animaciones** con `animation-fill-mode: backwards`, nunca `both`/`forwards`: un `transform` que se queda
  aplicado haría del contenedor el *containing block* de los `fixed`. Todo se apaga con
  `prefers-reduced-motion`.
